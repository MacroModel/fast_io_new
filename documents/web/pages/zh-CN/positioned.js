FIO.page('zh-CN', 'positioned', {
  title: 'P · 定位语义 (pprint / pscan / pread)',
  lead: '基于显式非负 fast_io::intfpos_t 字节偏移的无游标随机文件 I/O：永不改变共享文件寻址游标、允许写扩展文件大小，且返回扫描器精确消耗的结束偏移。',
  badges: [
    { kind: 'layer-positioned', text: 'P · 定位' },
    { kind: 'ok', text: '无游标显式偏移' }
  ],
  html: String.raw`
<div class="callout note"><strong>在业务代码中使用 fast_io？</strong>请先查阅用户指南：<a href="#/tut-positioned">随机读写与基准位置</a></div>
<h2 id="offset-invariance">1. 显式 <code>intfpos_t</code> 偏移与游标不变性</h2>
<p><strong>Positioned 定位（P）</strong> 模型用每次调用时显式传入的 <code>fast_io::intfpos_t offset</code> 字节地址取代了隐式可变的流游标 <span class="math">σ</span>，直接映射到 OS 定位系统调用（POSIX 上的 <code>pread</code>/<code>pwrite</code>/<code>preadv</code>/<code>pwritev</code>、Win32/NT 上的重叠偏移，以及 <a href="#/sync-async"><code>mnp::async</code></a> 下的内核提交环 SQE）。<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="9">operations/region/impl.h</a> 中的实现严格保证四项契约：</p>
<ul>
  <li><strong>共享游标不变性</strong>：定位读写既不读取也不推进句柄底层的流式寻址游标。在同一个 <code>native_file</code> 上同时使用流式顺序写入与多线程定位读写不会通过 <span class="math">σ</span> 相互干扰。</li>
  <li><strong>允许文件扩容</strong>：与有界 <a href="#/region">Region 区域（R）</a> 不同，<code>pprint</code>、<code>pwrite_all</code> 与 <code>pfill</code> 允许写入到当前 EOF 之后，在操作系统支持时自动扩展普通文件长度。</li>
  <li><strong>扫描器精确前移</strong>：<code>io::pscan</code> 通过 <code>positioned_scan_stream</code>（<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="950">impl.h</a>）维护一个 4 KiB 内部滑动预读窗口（<code>cap_elems = 4096u / sizeof(Char)</code>），但其返回值是 <code>exact_cursor_offset()</code>——<strong>严格只按扫描器实际消费的字节数推进</strong>，绝不会把预读块大小算作已消费偏移。</li>
  <li><strong>负偏移拒绝</strong>：任意 <code>offset &lt; 0</code> 在发起系统调用之前即抛出 <code>parse_code::invalid</code>（<code>-fherbceptions</code> 下为 <code>std::parse_errc::invalid</code>，<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="317">impl.h</a>）。</li>
</ul>

<h2 id="positioned-concepts">2. 定位设备概念与归一化级联</h2>
<p>定位端点通过标准级联函数 <code>positioned_in_normalize</code> / <code>positioned_out_normalize</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="328">region_io.h</a>）依次解析：<code>positioned_*_ref_define</code> &rarr; <code>positioned_io_ref_define</code> &rarr; 方向流引用 &rarr; <code>io_stream_ref_define</code> &rarr; 原始设备。</p>
<div class="table-wrap">
<table>
  <thead><tr><th>概念 / 结构体</th><th>头文件</th><th>约束与语义</th></tr></thead>
  <tbody>
    <tr><td><code>positioned_input_device</code> / <code>positioned_output_device</code> / <code>positioned_io_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="455">region_io.h</a></td><td>归一化后的观察者提供字节或字符级 <code>pread_*_underflow_define</code> 或 <code>pwrite_*_overflow_define</code>。</td></tr>
    <tr><td><code>positioned_byte_input_device</code> / <code>positioned_byte_output_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="542">region_io.h</a></td><td>支持显式字节偏移定位的原语，是 <code>pscan</code>、<code>pfill</code>、<code>ptranscode</code> 与跨模型传输的基础要求。</td></tr>
    <tr><td><code>positioned_char_input_device</code> / <code>positioned_char_output_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="556">region_io.h</a></td><td>提供按字符元素定位的 CPO（<code>pread_some_underflow_define</code> / <code>pwrite_some_overflow_define</code>）。</td></tr>
    <tr><td><code>vectored_positioned_input_device</code> / <code>vectored_positioned_output_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="602">region_io.h</a></td><td>支持分散/聚集 <code>scatter_pread_some_bytes_underflow_define</code> / <code>scatter_pwrite_some_bytes_overflow_define</code>（<code>preadv</code>/<code>pwritev</code>）。</td></tr>
    <tr><td><code>positioned_transcode_result</code></td><td><a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="34">impl.h</a></td><td>返回值结构体 <code>{ size_t in_consumed; size_t out_written; intfpos_t new_in_offset; intfpos_t new_out_offset; }</code>。</td></tr>
  </tbody>
</table>
</div>

<h2 id="interactive-spr">3. 交互式 S · P · R 探索器</h2>
<p>交互验证 <code>pprint</code>、<code>pprintln</code>、<code>pscan</code> 与跨模型传输在任意偏移处的行为，尝试输入负偏移即可观察校验拦截：</p>
<div class="fio-widget" data-widget="spr-matrix" data-config='{"model":"positioned","op":"print","offset":4}'></div>

<h2 id="api-reference">4. 完整定位 API 与逐参数参考</h2>

<h3 id="api-pprint-pscan">4.1 格式化定位 I/O（<code>io::pprint</code>、<code>io::pprintln</code>、<code>io::pscan</code>）</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral DefaultChar = char, typename Dev, fast_io::positioned_coordinate Pos, typename... Args>
inline fast_io::intfpos_t pprint(Dev &&dev, Pos pos, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Dev, fast_io::io_offset_value Off,
          fast_io::positioned_seekdir_anchor Anchor, typename... Args>
inline fast_io::intfpos_t pprint(Dev &&dev, Off off, Anchor sdir, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Dev, fast_io::positioned_coordinate Pos, typename... Args>
inline fast_io::intfpos_t pprintln(Dev &&dev, Pos pos, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Dev, fast_io::io_offset_value Off,
          fast_io::positioned_seekdir_anchor Anchor, typename... Args>
inline fast_io::intfpos_t pprintln(Dev &&dev, Off off, Anchor sdir, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::io</code>。源码：<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="5256">impl.h</a>。支持单坐标 <code>Pos</code>（非负整数、<code>fast_io::fpos</code>、<code>mnp::beg</code>/<code>cur</code>/<code>end</code>）以及 <code>(off, sdir)</code> 锚点双参数形式。优先走有界栈暂存路径格式化 <code>args...</code>（超大规模则走 <code>positioned_output_sink</code>），支持叠加 <code>make_otranscoder</code> 编码过滤并写入解析出的绝对位置。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>DefaultChar</td><td><code>std::integral</code></td><td>向裸字节定位设备输出时使用的字符码元类型。</td><td>默认为 <code>char</code>。</td></tr>
      <tr><td>dev</td><td><code>Dev&amp;&amp;</code>（<code>positioned_output_device</code>、转码器或 <code>mnp::tx</code>/<code>mnp::async</code>/<code>mnp::parallel</code> 包装）</td><td>目标定位设备（如 <code>native_file&amp;</code>、<code>posix_io_observer</code>）。绝不修改设备的流式游标。</td><td>允许写出至当前 EOF 之外并扩展文件。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> 或 <code>(io_offset_value, positioned_seekdir_anchor)</code></td><td>单参数 <code>pos</code> 可为非负整数、<code>fast_io::fpos(off, anc)</code>、<code>mnp::beg(n&ge;0)</code>、<code>mnp::cur(n)</code> 或 <code>mnp::end(n)</code>；双参数形式传入偏移 <code>off</code> 与锚点 <code>seek_beg</code> / <code>seek_cur</code> / <code>seek_end</code> / 运行时 <code>seekdir</code>。</td><td><code>mnp::cur(n)</code> 相对于设备当前流游标计算但不会移动游标；编译期负常量裸整数在概念约束处拒绝。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code>（<code>printable</code>）</td><td>可打印参数与操纵器。<code>pprintln</code> 在同一次格式化块内追加 <code>'\n'</code>。</td><td>当静态界 &le; 512 B 时走 <code>emit_pprint_static_stack_fast_path</code> 零堆分配路径。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> <code>fast_io::intfpos_t</code>，等于解析后绝对起始位置 <code>+ bytes_written</code>（使用 <code>mnp::async</code> 时为 <code>async::task&lt;intfpos_t&gt;</code>）。</div>
  <div class="throws"><strong>异常：</strong> 解析结果 <code>&lt; 0</code> 抛出 <code>fast_io::error</code>（匹配 <code>parse_code::invalid</code> / Invalid argument）；溢出抛出 <code>parse_code::overflow</code>；OS 写入错误抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral DefaultChar = char, typename Dev, fast_io::positioned_coordinate Pos, typename... Args>
inline fast_io::intfpos_t pscan(Dev &&dev, Pos pos, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Dev, fast_io::io_offset_value Off,
          fast_io::positioned_seekdir_anchor Anchor, typename... Args>
inline fast_io::intfpos_t pscan(Dev &&dev, Off off, Anchor sdir, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::io</code>。源码：<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="5310">impl.h</a>。借助 <code>positioned_scan_stream</code>（对 <code>make_itranscoder</code> 则用 <code>itranscoder_window_reader</code>）从解析后的定位坐标开始顺序解析。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>DefaultChar</td><td><code>std::integral</code></td><td>滑动窗口扫描使用的字符码元类型。</td><td>默认为 <code>char</code>（若为转码器则由 <code>input_char_type</code> 决定）。</td></tr>
      <tr><td>dev</td><td><code>Dev&amp;&amp;</code>（<code>positioned_byte_input_device</code> 或 <code>make_itranscoder</code>）</td><td>可读定位设备。内部按 4 KiB 分块预读，但从不修改文件流游标。</td><td>支持 <code>mnp::async</code> 返回可等待任务。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> 或 <code>(io_offset_value, positioned_seekdir_anchor)</code></td><td>起始坐标：非负整数、<code>fpos(off, sdir)</code>、<code>mnp::beg</code>/<code>cur</code>/<code>end</code> 或 <code>(off, sdir)</code>。</td><td>可通过 <code>off = io::pscan(f, off, x)</code> 链式解析连续字段。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code>（可扫描目标）</td><td>按从左到右顺序填充的可变变量或扫描操纵器。</td><td>即使预读了 4 KiB，返回值也只包含实际消费的绝对结束偏移。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> <code>fast_io::intfpos_t</code>，等于解析后绝对起始位置 <code>+ exact_consumed_bytes</code>（转码器输入为解码消费的输入字节数）。</div>
  <div class="throws"><strong>异常：</strong> 负解析坐标或格式非法抛出 <code>parse_code::invalid</code>；提前遇到 EOF 抛出 <code>parse_code::end_of_file</code>；数值或偏移溢出抛出 <code>parse_code::overflow</code>。</div>
</div>
</div>

<h3 id="api-pfill-ptranscode">4.2 批量填充与转码（<code>operations::pfill</code>、<code>operations::ptranscode</code>）</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename Dev, fast_io::positioned_coordinate Pos = fast_io::intfpos_t>
inline fast_io::intfpos_t pfill(Dev &&dev, Pos pos, std::size_t byte_count,
                                std::byte value = std::byte{}) FAST_IO_HERBCEPTIONS_THROWS;

template <typename Dev, fast_io::io_offset_value Off, fast_io::positioned_seekdir_anchor Anchor>
inline fast_io::intfpos_t pfill(Dev &&dev, Off off, Anchor sdir, std::size_t byte_count,
                                std::byte value = std::byte{}) FAST_IO_HERBCEPTIONS_THROWS;

// ptranscode 对输入与输出端各自支持单坐标 Pos 或双参数 (Off, Anchor) 形式（4 组重载）：
template <typename InDev, fast_io::positioned_coordinate InPos,
          typename OutDev, fast_io::positioned_coordinate OutPos, typename Engine>
inline fast_io::positioned_transcode_result
ptranscode(InDev &&in, InPos in_pos, std::size_t in_bytes,
           OutDev &&out, OutPos out_pos, Engine &&engine) FAST_IO_HERBCEPTIONS_THROWS;
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::operations</code>。源码：<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="5352">pfill</a>、<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="5398">ptranscode</a>。以 4 KiB 块为单位填充定位区间，或通过 <code>bounded_transcoder</code> 在两个定位端点间执行有界转码（<code>ptranscode</code> 对输入、输出分别提供 <code>Pos</code> 与 <code>(Off, Anchor)</code> 重载）。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>dev / in / out</td><td><code>positioned_byte_*_device</code></td><td>源/目标定位字节设备（<code>in</code> 与 <code>out</code> 可指向同一文件的互不重叠区域）。</td><td>完全无游标状态。</td></tr>
      <tr><td>pos / in_pos / out_pos / off, sdir</td><td><code>positioned_coordinate</code> 或 <code>(io_offset_value, positioned_seekdir_anchor)</code></td><td>起始位置，可传入非负整数、<code>fpos(off, sdir)</code>、<code>mnp::beg</code>/<code>cur</code>/<code>end</code>，或拆分写法 <code>(off, sdir)</code>。</td><td>解析结果 <code>&lt; 0</code> 时抛出 <code>parse_code::invalid</code>。</td></tr>
      <tr><td>byte_count / in_bytes</td><td><code>std::size_t</code></td><td>待填充或从 <code>in</code> 读取的精确字节数。</td><td><code>0u</code> 为无操作并直接返回解析后的起始偏移。</td></tr>
      <tr><td>value</td><td><code>std::byte</code></td><td>写入 <code>[abs_offset, abs_offset + byte_count)</code> 的填充字节。</td><td>默认为 <code>std::byte{}</code>（<code>0x00</code>）。</td></tr>
      <tr><td>engine</td><td><code>bounded_transcoder</code></td><td>转码状态机（如 <code>transcoders::base64_encode{}</code>、<code>lf_to_crlf{}</code>、<code>utf_wire</code>），结束时调用 <code>transcode_finish</code>。</td><td>尾部存在残缺输入单元时抛出 <code>parse_code::invalid</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> <code>pfill</code> 返回 <code>resolved_offset + byte_count</code>；<code>ptranscode</code> 返回 <code>positioned_transcode_result{in_consumed, out_written, new_in_offset, new_out_offset}</code>。</div>
  <div class="throws"><strong>异常：</strong> 负偏移或残缺码元抛出 <code>parse_code::invalid</code>；<code>in</code> 提前到达 EOF 抛出 <code>parse_code::end_of_file</code>；偏移算术溢出抛出 <code>parse_code::overflow</code>。</div>
</div>
</div>

<h3 id="api-primitives">4.3 底层定位读写原语（<code>pread_*</code>、<code>pwrite_*</code>、<code>scatter_p*</code>）</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
// 源码: include/fast_io_core_impl/operations/region/impl.h (L4421-5242)
// 每个函数均同时提供 (dev, Pos pos, ...) 与 (dev, Off off, Anchor sdir, ...) 两套重载：
std::byte *pread_some_bytes(Dev &&dev, Pos pos, std::byte *first, std::byte *last);
std::size_t pread_some_bytes(Dev &&dev, Pos pos, void *dst, std::size_t bytes);
void pread_all_bytes(Dev &&dev, Pos pos, std::byte *first, std::byte *last);
void pread_all_bytes(Dev &&dev, Off off, Anchor sdir, void *dst, std::size_t bytes);

std::byte const *pwrite_some_bytes(Dev &&dev, Pos pos, std::byte const *first, std::byte const *last);
std::size_t pwrite_some_bytes(Dev &&dev, Pos pos, void const *src, std::size_t bytes);
void pwrite_all_bytes(Dev &&dev, Pos pos, std::byte const *first, std::byte const *last);
void pwrite_all_bytes(Dev &&dev, Off off, Anchor sdir, void const *src, std::size_t bytes);

io_scatter_status_t scatter_pread_some_bytes(Dev &&dev, Pos pos, io_scatter_t const *scatters, std::size_t n);
void scatter_pread_all_bytes(Dev &&dev, Off off, Anchor sdir, io_scatter_t const *scatters, std::size_t n);
io_scatter_status_t scatter_pwrite_some_bytes(Dev &&dev, Pos pos, io_scatter_t const *scatters, std::size_t n);
void scatter_pwrite_all_bytes(Dev &&dev, Off off, Anchor sdir, io_scatter_t const *scatters, std::size_t n);
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::operations</code>。源码：<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="4421">impl.h</a>。所有 SRP 定位原语统一采用 <code>(dev, pos_or_off_sdir, ptr, len_or_last)</code> 参数顺序（元素重载 <code>pread_some</code>/<code>pread_all</code>/<code>pwrite_some</code>/<code>pwrite_all</code> 还会检查 <code>count * sizeof(Elem)</code> 乘法溢出）。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>dev</td><td><code>positioned_byte_input_device</code> / <code>positioned_byte_output_device</code></td><td>定位设备或观察者。</td><td>向量化设备按 <code>max_iov</code>（&le; 1024）分批并自动聚拢微小分散段。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> 或 <code>(io_offset_value, positioned_seekdir_anchor)</code></td><td>单参数定位坐标或双参数 <code>(off, anchor)</code>（解析后必须 <code>&ge; 0</code>）。</td><td><code>mnp::cur</code> / <code>seek_cur</code> 按设备当前流位置计算而不移动流指针。</td></tr>
      <tr><td>first, last / dst, src, bytes</td><td>指针区间或指针 + 字节数</td><td>目标/源内存缓冲区。<code>bytes != 0</code> 时指针不得为空。</td><td>自动检验指针加法与整数溢出。</td></tr>
      <tr><td>scatters, n</td><td><code>io_scatter_t const*</code>, <code>std::size_t</code></td><td>包含 <code>n</code> 个 <code>{base, len}</code> 分散描述符的数组，自解析后的字节位置连续读写。</td><td><code>n == 0</code> 立即返回。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> <code>*_some</code> 返回尾指针或已传输字节数；<code>scatter_*_some_*</code> 返回 <code>io_scatter_status_t{position, position_in_scatter}</code>；<code>*_all*</code> 返回 <code>void</code>。</div>
  <div class="throws"><strong>异常：</strong> 负偏移或非零长度传空指针抛出 <code>parse_code::invalid</code>；<code>pread_all*</code> 提前遇到 EOF 抛出 <code>parse_code::end_of_file</code>；算术溢出抛出 <code>parse_code::overflow</code>。</div>
</div>
</div>

<h2 id="anchors">5. 基准锚点与坐标类型（<code>mnp::beg</code> / <code>cur</code> / <code>end</code> 与 <code>seek_*</code>）</h2>
<p>除普通非负整数外，所有 <code>P</code> 模型操作还通过 <a class="src" data-src="include/fast_io_core_impl/concepts/type.h" data-line="166">concepts/type.h</a> 与 <a class="src" data-src="share/fast_io/fast_io_inc/core.inc" data-line="381">core.inc</a> 支持相对开头、当前流游标或文件末尾的基准位置坐标：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>写法（单坐标 / 拆分参数）</th><th>含义与约束</th><th>游标与错误行为</th></tr></thead>
  <tbody>
    <tr><td>非负整数 <code>n</code> 或 <code>mnp::beg(n)</code> / <code>(off, seek_beg)</code></td><td>相对于文件开头 <code>0</code>（等同于 <code>fast_io::fpos(n, seek_beg)</code>）。</td><td>编译期负常量裸整数在概念约束处拒绝；运行期负数抛出 <code>fast_io::error</code>（匹配 <code>parse_code::invalid</code>）。</td></tr>
    <tr><td><code>mnp::cur(delta)</code> 或 <code>(delta, seek_cur)</code></td><td>相对于设备当前的流式游标 <span class="math">σ</span>。</td><td>只读取当前 <span class="math">σ</span>，调用后流游标本身<strong>保持不变</strong>；<code>σ + delta &lt; 0</code> 抛出错误。</td></tr>
    <tr><td><code>mnp::end(delta)</code> 或 <code>(delta, seek_end)</code></td><td>相对于文件当前末尾（EOF）偏移 <code>delta</code>。</td><td><code>P</code> 模型允许负值贴补尾部（如 <code>-3</code>）或非负追加扩展（如 <code>0</code>），且返回写入后的<strong>绝对结束偏移</strong>。</td></tr>
    <tr><td><code>fast_io::fpos(off, anc)</code> / <code>seekdir</code></td><td>显式组合静态 <code>seek_beg</code>/<code>seek_cur</code>/<code>seek_end</code> 或运行期枚举 <code>fast_io::seekdir</code>。</td><td>所有导出符号均包含在模块 <code>core.inc</code> 中。</td></tr>
  </tbody>
</table>
</div>
<script type="text/x-code" data-lang="cpp" data-title="定位模型全形式基准位置示例 (g++ -std=c++26)">
#include <array>
#include <cstddef>
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace ops = fast_io::operations;

template <typename Pos>
concept pos_allows_neg_c = requires(Pos &p) {
	io::pprint(p, std::integral_constant<fast_io::intfpos_t, -1>{}, "x");
};

int main()
{
	fast_io::native_file pf{fast_io::io_temp};
	io::print(pf, "0123456789"); // 流游标 σ == 10
	auto e1 = io::pprint(pf, mnp::beg(2), " 99 ");                 // 绝对 [2..6) -> 6
	auto e2 = io::pprint(pf, mnp::cur(-4), "CD");                // 10-4=6 -> [6..8), σ 仍为 10
	auto e3 = io::pprint(pf, -2, fast_io::seek_end, "YZ");       // 10-2=8 -> [8..10)
	auto e4 = io::pprint(pf, fast_io::fpos(0, fast_io::seek_end), "+END"); // [10..14)
	io::print(pf, "!");                                          // 证明 σ 仍在 10
	char fbuf[32]{};
	auto fsz = static_cast<std::size_t>(ops::pread_some(pf, 0, fbuf, fbuf + 31) - fbuf);
	int scanned{};
	auto ps = io::pscan(pf, 2, fast_io::seek_beg, scanned);

	bool p_neg_threw{};
	fast_io::intfpos_t dyn_neg{-1};
	try { (void)io::pprint(pf, dyn_neg, "x"); }
	catch (fast_io::error e) { p_neg_threw = (e == fast_io::parse_code::invalid); }

	io::println("P static_neg=", pos_allows_neg_c<fast_io::native_file>,
		" e=", e1, ",", e2, ",", e3, ",", e4,
		" buf=", std::string_view(fbuf, fsz), " pscan=", scanned, "@", ps,
		" dyn_neg=", p_neg_threw);
}
</script>
<script type="text/x-code" data-lang="text" data-title="实测输出">
P static_neg=0 e=6,8,10,14 buf=01 99 CDYZ!END pscan=99@5 dyn_neg=1
</script>

<h2 id="verified-example">6. 编译并实测验证的 C++26 示例</h2>
<p>使用 <code>g++ -std=c++26 -O2 -I include -pthread</code> 编译运行，验证 <code>pprint</code>/<code>pscan</code> 保持共享游标不变、<code>pscan</code> 仅按实际消耗字节前移、负偏移异常拦截、<code>pfill</code>、<code>ptranscode</code> 与多线程无锁定位写入：</p>
<script type="text/x-code" data-lang="cpp" data-title="positioned_verified.cc">
#include <array>
#include <cstddef>
#include <cstdint>
#include <string>
#include <string_view>
#include <thread>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_unit/base64.h>

namespace io = fast_io::io;
namespace ops = fast_io::operations;

static_assert(fast_io::positioned_input_device<fast_io::native_file>);
static_assert(fast_io::positioned_output_device<fast_io::native_file>);
static_assert(fast_io::positioned_io_device<fast_io::native_io_observer>);
static_assert(fast_io::positioned_byte_input_device<fast_io::native_file>);
static_assert(fast_io::positioned_byte_output_device<fast_io::native_file>);
static_assert(fast_io::vectored_positioned_input_device<fast_io::posix_file>);
static_assert(fast_io::vectored_positioned_output_device<fast_io::posix_file>);
static_assert(!fast_io::region_output_device<fast_io::native_file>);

int main()
{
    fast_io::native_file f{fast_io::io_temp};

    /* 1. 流游标停在 5；定位操作不会修改它 */
    io::print(f, "HEAD:");
    auto const cur_before{ops::io_stream_seek_bytes(f, 0, fast_io::seekdir::cur)};

    /* 2. pprint 在偏移 32 处扩展文件，同时保持游标仍在 5 */
    auto const p_end{io::pprint(f, 32, 123, " ", 4567, " ", 89, " tail")};
    auto const cur_after{ops::io_stream_seek_bytes(f, 0, fast_io::seekdir::cur)};

    /* 3. pscan 仅按扫描器消费字节前移（绝非 4 KiB 预读块） */
    std::uint_least64_t a{}, b{}, c{};
    auto const off1{io::pscan(f, 32, a)};
    auto const off2{io::pscan(f, off1, b)};
    auto const off3{io::pscan(f, off2, c)};

    /* 4. 负偏移抛出 parse_code::invalid */
    bool neg_rejected{};
    try
    {
        (void)io::pprint(f, -1, "bad");
    }
    catch (fast_io::error e)
    {
        neg_rejected = (e == fast_io::parse_code::invalid);
    }

    /* 5. pfill + ptranscode (Base64 编码) + 底层 pread_all_bytes */
    auto const fill_end{ops::pfill(f, 16, 8u, std::byte{'*'})};
    ops::pwrite_all_bytes(f, 64, "hello", 5u);
    auto const tr{ops::ptranscode(f, 64, 5u, f, 80, fast_io::transcoders::base64_encode{})};

    char b64_read[8]{};
    ops::pread_all_bytes(f, 80, b64_read, sizeof(b64_read));
    char stars[8]{};
    ops::pread_all_bytes(f, 16, stars, sizeof(stars));

    /* 6. 多线程无锁并发定位写入不相交槽位 */
    {
        std::jthread t1([&] { (void)io::pprint(f, 128, "SLOT1=", 10); });
        std::jthread t2([&] { (void)io::pprint(f, 160, "SLOT2=", 20); });
    }
    char s1[8]{}, s2[8]{};
    ops::pread_all_bytes(f, 128, s1, 8u);
    ops::pread_all_bytes(f, 160, s2, 8u);

    io::println("cursor_before=", cur_before, " cursor_after=", cur_after, " pprint_end=", p_end);
    io::println("pscan_vals=", a, ",", b, ",", c, " offsets=", off1, ",", off2, ",", off3);
    io::println("neg_rejected=", neg_rejected, " pfill_end=", fill_end,
                " fill=", std::string_view(stars, sizeof(stars)));
    io::println("ptranscode: in=", tr.in_consumed, " out=", tr.out_written,
                " new_in=", tr.new_in_offset, " new_out=", tr.new_out_offset,
                " b64=", std::string_view(b64_read, sizeof(b64_read)));
    io::println("parallel_slots: ", std::string_view(s1, 8), " | ", std::string_view(s2, 8));
    return 0;
}
</script>
<script type="text/x-code" data-lang="text" data-title="实测输出 (g++ 15.2.0 -std=c++26 -O2)">
cursor_before=5 cursor_after=5 pprint_end=48
pscan_vals=123,4567,89 offsets=35,40,43
neg_rejected=1 pfill_end=24 fill=********
ptranscode: in=5 out=8 new_in=69 new_out=88 b64=aGVsbG8=
parallel_slots: SLOT1=10 | SLOT2=20
</script>
<p>另请参阅异步定位文件示例 <a class="src" data-src="examples/0044.async/positioned_file.cc" data-line="1">positioned_file.cc</a> 与跨模型综合示例 <a class="src" data-src="examples/0044.async/stream_positioned_region_models.cc" data-line="1">stream_positioned_region_models.cc</a>。</p>
`
});
