FIO.page('zh-CN', 'region', {
  title: 'R · 区域语义 (rprint / rscan / subregion)',
  lead: '严格受限于 [0, region_size) 的内存视图、文件映射与有界文件窗口 I/O：禁止隐式扩容、全路径溢出校验、连续零拷贝直写以及无锁互不相交子区域切分。',
  badges: [
    { kind: 'layer-region', text: 'R · 区域' },
    { kind: 'ok', text: '严格有界 [0, size)' }
  ],
  html: String.raw`
<div class="callout note"><strong>在业务代码中使用 fast_io？</strong>请先查阅用户指南：<a href="#/tut-memory">内存缓冲区与区域视图</a></div>
<h2 id="bounded-extent">1. 严格有界 <code>[0, region_size)</code> 窗口与溢出语义</h2>
<p>与带隐式游标 <span class="math">σ</span> 的流式模型以及允许文件扩容的定位模型不同，<strong>Region 区域（R）</strong> 端点表示一个由 <code>region_size_define(r)</code> 在 <code>noexcept</code> 时间内测得的有限字节范围 <code>[0, region_size)</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="464">region_io.h</a>）。区域视图<strong>不携带</strong> <code>curr_ptr</code>，并在 <a class="src" data-src="include/fast_io_core_impl/region_view.h" data-line="63">region_view.h</a> 与 <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="14">operations/region/impl.h</a> 中坚持三条铁律：</p>
<ul>
  <li><strong>全算术溢出检查</strong>：每次偏移、<code>offset + len</code>、元素乘法 <code>count * sizeof(Elem)</code>（<code>region_checked_mul</code>）、分散总长求和（<code>region_checked_scatter_total</code>）以及指针加法（<code>region_pointer_add_valid</code>）都在触碰内存或调用系统调用前完成检查。</li>
  <li><strong>零隐式扩展</strong>：<code>rprint</code>、<code>rwrite_all</code>、<code>rfill</code> 与 <code>srtransmit</code> 绝不会写入超过 <code>region_size()</code> 的位置，也绝不会暗中拉长底层文件大小。</li>
  <li><strong>普通同步溢出 vs <code>mnp::tx::atomic_record</code></strong>：
    <ul>
      <li>未加事务包装的 <code>io::rprint</code> 会在语义上界确定可容纳时走连续直写快路径（<code>try_rprint_direct_contiguous</code>）；若回退到 <code>bounded_region_output_sink</code>（<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="2909">impl.h</a>），它会在达到 <code>region_size</code> 时截断并写入前缀字节，随后抛出 <code>parse_code::overflow</code>（<code>-fherbceptions</code> 下为 <code>std::parse_errc::overflow</code>）。</li>
      <li>用 <code>mnp::tx::atomic_record(reg)</code> 包裹后，调用进入 <code>rprint_tx_endpoint_impl</code>（<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="1683">transactional/impl.h</a>）：在写入任何字节前先证明足够容纳或在暂存区格式化并校验长度，溢出时以<strong>零脏字节</strong>回滚并抛出 <code>parse_code::overflow</code>。</li>
      <li><code>rread_some</code> 与 <code>rwrite_some</code> 在尾部安全截断至 <code>region_size - offset</code> 而不抛错；而 <code>rread_all</code>、<code>rwrite_all</code>、<code>rfill</code> 与 <code>subregion</code> 在越界时立即抛出异常，绝不破坏哨兵字节。</li>
    </ul>
  </li>
</ul>

<h2 id="region-concepts">2. 区域概念、缓存策略与尾部填充</h2>
<p>在 <a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="463">region_io.h</a> 中，Region 概念族将“有限边界”与“连续内存拥有权”解耦，并为 SIMD 尾部填充、非临时存储阈值、切片和提交提供了正交细化：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>概念 / 结构体</th><th>头文件</th><th>要求与能力</th></tr></thead>
  <tbody>
    <tr><td><code>region_size_measurable</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="464">region_io.h</a></td><td><code>region_size_define(r)</code> 返回 <code>std::size_t</code> 且为 <code>noexcept</code>（Herbceptions 下为 <code>throws(false)</code>）。</td></tr>
    <tr><td><code>contiguous_input_region</code> / <code>contiguous_output_region</code> / <code>contiguous_io_region</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="470">region_io.h</a></td><td>暴露 <code>region_input_data_define</code> / <code>region_output_data_define</code> 原始指针，解锁零拷贝 <code>rprint</code>、SWAR <code>rscan</code> 与 <code>direct_transcodable_region_pair</code>。</td></tr>
    <tr><td><code>region_input_device</code> / <code>region_output_device</code> / <code>region_io_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="487">region_io.h</a></td><td>既可以是连续区域，也可以是非连续的 ADL 字节区域设备（实现 <code>region_read_*</code> / <code>region_write_*</code>，例如 <code>basic_file_region</code>）。</td></tr>
    <tr><td><code>padded_input_region</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="502">region_io.h</a></td><td>报告尾部可读填充字节（<code>region_input_padding_define</code> / <code>contiguous_range_padding_size</code>），允许安全的投机性 SIMD/SWAR 加载而不改变逻辑 EOF。</td></tr>
    <tr><td><code>cache_temporal_output_region</code> 与 <code>region_cache_policy</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="30">region_io.h</a></td><td>配置 <code>non_temporal_store_threshold</code>（默认 16 MiB）、<code>parallel_grain_alignment</code>（2 MiB）及 <code>shared_file_mapping</code>，供 <code>rfill</code> 与 <code>mnp::parallel_streaming</code> 使用。</td></tr>
    <tr><td><code>sliceable_input_region</code> / <code>sliceable_output_region</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="530">region_io.h</a></td><td>支持通过 <code>region_subregion_define(r, off, len)</code> 派生经边界校验的子区域。</td></tr>
    <tr><td><code>commit_capable_region</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="524">region_io.h</a></td><td>暴露 <code>region_commit_define(r, committed_bytes)</code> 以提交最终有效长度（如各类 <code>region_file_writer</code>）。</td></tr>
    <tr><td><code>direct_transcodable_region_pair</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="634">region_io.h</a></td><td>连续输入 + 连续输出 + <code>bounded_transcoder</code>，使 <code>rtranscode</code> 走零暂存指针直译路径。</td></tr>
    <tr><td><code>region_transcode_result</code></td><td><a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="26">impl.h</a></td><td>结构体 <code>{ size_t in_consumed; size_t out_written; size_t new_in_offset; size_t new_out_offset; }</code>。</td></tr>
  </tbody>
</table>
</div>

<h2 id="views-and-files">3. 内存区域视图与宿主文件区域适配器</h2>
<p><code>fast_io</code> 在核心层提供了轻量级内存视图，同时在 <a class="src" data-src="include/fast_io_hosted/file_loaders/file_region.h" data-line="227">file_region.h</a> 与 <a class="src" data-src="include/fast_io_hosted/file_loaders/region_file_writer.h" data-line="21">region_file_writer.h</a> 中提供了真实的文件级区域适配器：</p>
<ul>
  <li><strong>内存区域视图</strong>（<a class="src" data-src="include/fast_io_core_impl/region_view.h" data-line="82">region_view.h</a>）：<code>basic_iregion_view&lt;Val&gt;</code>、<code>basic_padded_iregion_view&lt;Val&gt;</code>、<code>basic_oregion_view&lt;Val&gt;</code> 与 <code>basic_ioregion_view&lt;Val&gt;</code>（包含别名 <code>iregion_view</code>、<code>oregion_view</code>、<code>ioregion_view</code>、<code>padded_iregion_view</code>、<code>byte_*region_view</code> 及 <code>w</code>/<code>u8</code>/<code>u16</code>/<code>u32</code> 变体）。</li>
  <li><strong>非连续文件窗口</strong>（<a class="src" data-src="include/fast_io_hosted/file_loaders/file_region.h" data-line="227">file_region.h</a>）：<code>basic_file_region&lt;Obs, Readable, Writable&gt;</code>（别名 <code>basic_file_iregion</code>、<code>basic_file_oregion</code>、<code>basic_file_ioregion</code>）封装了 <code>{obs, base_offset, length_bytes}</code>。它刻意不满足 <code>contiguous_*_region</code> 与 <code>stream_*_device</code>，每次 <code>rread</code>/<code>rwrite</code> 都将相对偏移安全平移到 <code>[0, length_bytes)</code> 内部，绝不拉长文件。
    <ul>
      <li><code>operations::iregion/oregion/ioregion(dev, base_offset, length_bytes)</code> 校验 <code>[base_offset, base_offset + length_bytes)</code> 必须已落在当前文件长度之内（否则抛出 <code>parse_code::overflow</code>）。</li>
      <li><code>operations::establish_file_region(dev, base_offset, length_bytes)</code> 会在必要时先调用 <code>truncate</code> 扩展文件长度，再返回有界的 <code>basic_file_ioregion</code> 或 <code>basic_file_oregion</code>（<a class="src" data-src="include/fast_io_hosted/file_loaders/file_region.h" data-line="413">file_region.h</a>）。</li>
    </ul>
  </li>
  <li><strong>文件映射加载器与可提交写入器</strong>：<code>posix_file_loader</code> / <code>win32_family_file_loader</code> / <code>nt_family_file_loader</code> / <code>allocation_file_loader</code> 满足 <code>padded_input_region</code> + <code>sliceable_input_region</code>（<a class="src" data-src="include/fast_io_hosted/file_loaders/posix_file_loader.h" data-line="612">posix_file_loader.h</a>）；<code>allocation_region_file_writer</code>、<code>posix_region_file_writer</code>、<code>nt_region_file_writer</code> 与 <code>zw_region_file_writer</code> 满足 <code>contiguous_io_region</code> + <code>commit_capable_region</code>（<a class="src" data-src="include/fast_io_hosted/file_loaders/region_file_writer.h" data-line="1268">region_file_writer.h</a>）。</li>
</ul>

<h2 id="interactive-spr">4. 交互式 S · P · R 探索器</h2>
<p>尝试故意超出 <code>regCap</code> 容量，并对比关闭与开启 <code>tx::atomic_record</code> 时“截断脏前缀”与“全有或全无零污染回滚”的差异：</p>
<div class="fio-widget" data-widget="spr-matrix" data-config='{"model":"region","op":"print","offset":4,"regCap":24}'></div>

<h2 id="api-reference">5. 完整区域 API 与逐参数参考</h2>

<h3 id="api-views-factories">5.1 视图、文件区域与子区域工厂</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
// 内存区域工厂 (include/fast_io_core_impl/region_view.h)
auto iregion(Ptr first, Ptr last);
auto iregion(Ptr data, std::size_t count);
auto iregion(Range const &range);
auto padded_iregion(Ptr data, std::size_t count, std::size_t tail_padding_elems);
auto oregion(Ptr first_or_data, Ptr_or_count);
auto oregion(Range &range);
auto ioregion(Ptr first_or_data, Ptr_or_count);
auto ioregion(Range &range);

// 宿主文件区域工厂 (include/fast_io_hosted/file_loaders/file_region.h)
auto iregion(Dev &&dev, std::uint_least64_t base_offset, std::size_t length_bytes);
auto oregion(Dev &&dev, std::uint_least64_t base_offset, std::size_t length_bytes);
auto ioregion(Dev &&dev, std::uint_least64_t base_offset, std::size_t length_bytes);
auto establish_file_region(Dev &&dev, std::uint_least64_t base_offset, std::size_t length_bytes);

// 带边界检查的子区域切片（视图成员支持 Pos 与 (Off, Anchor, len) / (Off, len, Anchor)）
decltype(auto) subregion(Reg &&reg, Pos byte_pos, std::size_t byte_length);
auto reg.subregion(Off byte_off, Anchor sdir, std::size_t byte_length) const; // sdir 为 seek_beg 或 seek_end
auto reg.subregion(Off byte_off, std::size_t byte_length, Anchor sdir) const;
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::operations</code>（视图本身亦提供成员函数 <code>.subregion(pos, len)</code>、<code>.subregion(off, sdir, len)</code>、<code>.subregion(off, len, sdir)</code>、<code>.subregion_unchecked(off, len)</code> 与 <code>.as_bytes()</code>）。源码：<a class="src" data-src="include/fast_io_core_impl/region_view.h" data-line="122">region_view.h</a>、<a class="src" data-src="include/fast_io_hosted/file_loaders/file_region.h" data-line="385">file_region.h</a>。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>first, last / data, count / range</td><td><code>region_ctor_pointer</code> 或连续范围</td><td>底层数组或连续范围（<code>std::vector</code>、<code>std::span</code>、C 数组）。<code>count != 0</code> 时指针不得为空；<code>last &lt; first</code> 将被拒绝。</td><td><code>basic_*region_view</code> 支持 CTAD 自动推导元素类型 <code>Val</code>。</td></tr>
      <tr><td>tail_padding_elems</td><td><code>std::size_t</code></td><td>保证在 <code>data + count</code> 之后额外可读的填充元素数量。</td><td>启用 <code>padded_input_region</code>；调用 <code>.subregion()</code> 时会自动扣减或保留剩余安全填充。</td></tr>
      <tr><td>dev, base_offset, length_bytes</td><td><code>positioned_byte_*_device</code> + <code>uint_least64_t</code> + <code>size_t</code></td><td>文件设备与窗口区间 <code>[base_offset, base_offset + length_bytes)</code>，其上界必须能放入 <code>intfpos_t</code>。</td><td><code>establish_file_region</code> 在越界时会调用 <code>truncate</code> 扩容；<code>iregion/oregion/ioregion</code> 要求文件原本已足够大。</td></tr>
      <tr><td>reg, byte_pos / byte_off, sdir, byte_length</td><td><code>region_*_device</code>, <code>region_coordinate</code> 或 <code>(io_offset_value, region_seekdir_anchor)</code>, <code>size_t</code></td><td>落在 <code>[0, reg.size_bytes())</code> 内的半开字节切片；接受非负整数、<code>fpos</code>、<code>mnp::beg</code>/<code>end</code>（仅限 <code>seek_beg</code>/<code>seek_end</code>，拒绝 <code>cur</code>）。多字节视图须对齐 <code>sizeof(Val)</code>。</td><td>在边界已预先证明的内层循环中可使用 <code>.subregion_unchecked</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> 有界视图 <code>basic_*region_view&lt;Val&gt;</code> 或文件区域 <code>basic_file_*region&lt;Obs&gt;</code>。</div>
  <div class="throws"><strong>异常：</strong> 非空计数传空指针、<code>last &lt; first</code>、负位置/正数 <code>end</code> 或未对齐切片抛出 <code>parse_code::invalid</code> / <code>fast_io::error</code>；切片或文件范围超限抛出 <code>parse_code::overflow</code>。</div>
</div>
</div>

<h3 id="api-rprint-rscan">5.2 格式化区域 I/O（<code>io::rprint</code>、<code>io::rprintln</code>、<code>io::rscan</code>）</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
// 每个函数均支持单参数 Pos (region_coordinate) 与双参数 (Off off, Anchor sdir)（Anchor 仅限 beg/end）：
template <std::integral DefaultChar = char, typename Reg, fast_io::region_coordinate Pos, typename... Args>
inline constexpr std::size_t rprint(Reg &&reg, Pos pos, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Reg, fast_io::io_offset_value Off,
          fast_io::region_seekdir_anchor Anchor, typename... Args>
inline constexpr std::size_t rprint(Reg &&reg, Off off, Anchor sdir, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Reg, fast_io::region_coordinate Pos, typename... Args>
inline constexpr std::size_t rprintln(Reg &&reg, Pos pos, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Reg, fast_io::io_offset_value Off,
          fast_io::region_seekdir_anchor Anchor, typename... Args>
inline constexpr std::size_t rprintln(Reg &&reg, Off off, Anchor sdir, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Reg, fast_io::region_coordinate Pos, typename... Args>
inline constexpr std::size_t rscan(Reg &&reg, Pos pos, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Reg, fast_io::io_offset_value Off,
          fast_io::region_seekdir_anchor Anchor, typename... Args>
inline constexpr std::size_t rscan(Reg &&reg, Off off, Anchor sdir, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::io</code>。源码：<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="6313">rprint / rprintln</a>、<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="6516">rscan</a>。两者在内存区域上均支持 <code>constexpr</code> 求值，在连续 <code>char</code>/<code>std::byte</code> 区域上分别使用零拷贝直写和 SWAR 无符号十进制快速扫描（<code>details::region_swar_scan::step_swar_u10</code>）。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>DefaultChar</td><td><code>std::integral</code></td><td>格式化/扫描使用的字符码元类型。</td><td>默认为 <code>char</code>。</td></tr>
      <tr><td>reg</td><td><code>region_output_device</code> / <code>region_input_device</code>（支持 <code>mnp::tx</code>/<code>mnp::async</code>/<code>mnp::parallel</code>/转码器）</td><td>目标或源区域句柄。互不相交的子区域可跨线程并发调用 <code>rprint</code>/<code>rscan</code> 而无需任何锁。</td><td><code>mnp::tx::atomic_record(reg)</code> 保证溢出时零脏字节回滚。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>region_coordinate</code> 或 <code>(io_offset_value, region_seekdir_anchor)</code></td><td>起始坐标：非负整数、<code>fpos</code>、<code>mnp::beg(n&ge;0)</code>、<code>mnp::end(n&le;0)</code> 或 <code>(off, seek_beg|seek_end)</code>。编译期拒绝 <code>cur</code>、负常整数与正数常量 <code>end(+n)</code>。</td><td>解析后的绝对起始位置须满足 <code>0 &le; abs &le; region_size_define(reg)</code>，返回值始终为绝对结束索引。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td><code>rprint</code>/<code>rprintln</code> 接受可打印值；<code>rscan</code> 接受可变可扫描目标。</td><td><code>rprintln</code> 会将末尾 <code>'\n'</code> 一并纳入边界检查。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> <code>std::size_t</code>，等于解析后绝对起始位置 <code>+ bytes_written</code>（或 <code>+ bytes_consumed</code>）；配合 <code>mnp::async</code> 返回 <code>async::task&lt;std::size_t&gt;</code>。</div>
  <div class="throws"><strong>异常：</strong> 负解析坐标或运行期 <code>seekdir::cur</code> / 正数 <code>mnp::end(+n)</code> 抛出 <code>fast_io::error</code>（Invalid argument，负数与 <code>seekdir::cur</code> 亦匹配 <code>parse_code::invalid</code>）；超出区域范围抛出 <code>parse_code::overflow</code>；<code>rscan</code> 解析失败抛出 <code>end_of_file</code> / <code>invalid</code> / <code>overflow</code>。</div>
</div>
</div>

<h3 id="api-rfill-commit">5.3 批量区域操作、原语与提交</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
// 源码: include/fast_io_core_impl/operations/region/impl.h (L6841-7124)
// rfill / rtranscode / rread_* / rwrite_* / scatter_r* 同样提供 (reg, Pos pos, ...) 与 (reg, Off off, Anchor sdir, ...) 重载：
constexpr std::size_t rfill(Reg &&reg, Pos pos, std::size_t byte_count, std::byte value = std::byte{});
constexpr std::size_t rfill(Reg &&reg, Off off, Anchor sdir, std::size_t byte_count, std::byte value = std::byte{});

region_transcode_result rtranscode(InReg &&in_reg, InPos in_pos, std::size_t in_bytes,
                                   OutReg &&out_reg, OutPos out_pos, Engine &&engine);

template <commit_capable_region Reg>
void commit(Reg &reg, std::size_t final_bytes) FAST_IO_HERBCEPTIONS_THROWS;

std::byte *rread_some_bytes(Reg &&reg, Pos pos, std::byte *first, std::byte *last);
void rread_all_bytes(Reg &&reg, Off off, Anchor sdir, std::byte *first, std::byte *last);
std::byte const *rwrite_some_bytes(Reg &&reg, Pos pos, std::byte const *first, std::byte const *last);
void rwrite_all_bytes(Reg &&reg, Off off, Anchor sdir, std::byte const *first, std::byte const *last);
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::operations</code>。源码：<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="6841">rfill</a>、<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="6941">rtranscode</a>、<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="7135">commit</a>。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>reg / in_reg / out_reg</td><td><code>region_*_device</code> / <code>commit_capable_region</code></td><td>源/目标区域；<code>rfill</code> 读取 <code>region_policy(reg)</code>，当 <code>!shared_file_mapping &amp;&amp; byte_count &gt;= non_temporal_store_threshold</code>（16 MiB）时改用 <code>isa_non_temporal_fill</code>。</td><td>当满足 <code>direct_transcodable_region_pair</code> 且缓冲区对齐、互不重叠时，<code>rtranscode</code> 走零暂存指针直译快路径。</td></tr>
      <tr><td>pos / in_pos / out_pos / off, sdir</td><td><code>region_coordinate</code> 或 <code>(io_offset_value, region_seekdir_anchor)</code></td><td>支持 <code>beg</code> 与 <code>end</code> 的合法区域坐标（<code>0 &le; resolved &le; region_size</code>）。</td><td>编译期与运行期均严格拦截 <code>cur</code> 与正数 <code>end</code>。</td></tr>
      <tr><td>byte_count / in_bytes / final_bytes</td><td><code>std::size_t</code></td><td>待填充、待转码读取或向 <code>region_file_writer</code> 提交的精确字节数。</td><td><code>commit</code> 会将底层文件刷写并截断为 <code>final_bytes</code>。</td></tr>
      <tr><td>value / engine</td><td><code>std::byte</code> / <code>bounded_transcoder</code></td><td>填充字节（默认 <code>0x00</code>）或有界转码状态机。</td><td>任何扩张超出 <code>out_reg</code> 终点的情况都会抛出 <code>parse_code::overflow</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> <code>rfill</code> 返回 <code>resolved_offset + byte_count</code>；<code>rtranscode</code> 返回 <code>region_transcode_result</code>；<code>r*_some*</code> 返回截断后的指针或计数；<code>commit</code> 与 <code>r*_all*</code> 返回 <code>void</code>。</div>
  <div class="throws"><strong>异常：</strong> 边界或算术溢出抛出 <code>parse_code::overflow</code>；<code>rread_all*</code> 或 <code>rtranscode</code> 超出输入界抛出 <code>parse_code::end_of_file</code>；未对齐码元、空指针或非法锚点抛出 <code>parse_code::invalid</code> / <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="anchors">6. 区域锚点约束（仅限 <code>beg</code> / <code>end</code>，禁止 <code>cur</code> 与正数 <code>end</code>）</h2>
<p>由于 <strong>Region (R)</strong> 视图没有流式读写游标 <span class="math">σ</span>，并且绝不允许越界扩容，<code>region_coordinate</code> 与 <code>region_seekdir_anchor</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/type.h" data-line="251">concepts/type.h</a>）在编译期和运行期同时执行以下限制：</p>
<ul>
  <li><strong>合法坐标</strong>：非负整数、<code>mnp::beg(n &ge; 0)</code> / <code>seek_beg</code>，以及自区域尾部回退的 <code>mnp::end(n &le; 0)</code> / <code>seek_end</code>（例如 <code>-4, seek_end</code> 表示距区域尾端前 4 字节）。</li>
  <li><strong>编译期静态拦截</strong>：传入 <code>mnp::cur(...)</code> / <code>seek_cur</code>、编译期负常整数，或编译期正数常量 <code>mnp::end(1_c)</code> 会直接无法满足 <code>region_coordinate</code> / <code>region_seekdir_anchor</code> 概念。</li>
  <li><strong>运行期抛出 <code>fast_io::error</code> (Invalid argument)</strong>：运行期负数裸偏移、动态 <code>seekdir::cur</code>（均匹配 <code>parse_code::invalid</code>）以及运行期正数 <code>mnp::end(+n)</code> 均会抛出 <code>fast_io::error</code>，在写入或读取前立即中止。</li>
</ul>
<script type="text/x-code" data-lang="cpp" data-title="Region 锚点合法形式与静态/运行期拦截实测 (g++ -std=c++26)">
#include <array>
#include <cstdint>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

template <typename Reg>
concept reg_allows_cur = requires(Reg &r) { io::rprint(r, mnp::cur(0), "x"); };
template <typename Reg>
concept reg_allows_end_pos = requires(Reg &r) {
	io::rprint(r, mnp::end(std::integral_constant<fast_io::intfpos_t, 1>{}), "x");
};

int main()
{
	std::array<char, 16> rb{};
	rb.fill('.');
	fast_io::ioregion_view reg{rb.data(), rb.size()};

	auto r1 = io::rprint(reg, 0u, "HDR");
	auto r2 = io::rprint(reg, mnp::beg(4), "123 ");
	auto r3 = io::rprint(reg, -4, fast_io::seek_end, "TAIL");
	auto r4 = io::rprint(reg, mnp::end(-6), "!");
	auto tail_slice = reg.subregion(-4, fast_io::seek_end, 4u);

	std::uint_least32_t rnum{};
	auto rs = io::rscan(reg, fast_io::fpos(4, fast_io::seek_beg), rnum);

	bool r_end_pos_threw{};
	fast_io::intfpos_t dyn_p1{1};
	try { (void)io::rprint(reg, mnp::end(dyn_p1), "x"); }
	catch (fast_io::error const &) { r_end_pos_threw = true; }

	io::println("R static_cur=", reg_allows_cur<decltype(reg)>,
		" static_end_pos=", reg_allows_end_pos<decltype(reg)>,
		" r=", r1, ",", r2, ",", r3, ",", r4,
		" mem=", std::string_view(rb.data(), rb.size()),
		" sub=", std::string_view(tail_slice.data(), tail_slice.size()),
		" rscan=", rnum, "@", rs,
		" dyn_end_pos=", r_end_pos_threw);
}
</script>
<script type="text/x-code" data-lang="text" data-title="实测输出">
R static_cur=0 static_end_pos=0 r=3,8,16,11 mem=HDR.123 ..!.TAIL sub=TAIL rscan=123@7 dyn_end_pos=1
</script>

<h2 id="verified-example">7. 编译并实测验证的 C++26 示例</h2>
<p>以下完整示例经 <code>g++ -std=c++26 -O2 -I include -pthread</code> 实际编译运行，实测验证了子区域切片、<code>rprint</code>/<code>rscan</code>、<code>rfill</code>/<code>rtranscode</code>、普通溢出（截断前缀）与 <code>mnp::tx::atomic_record</code>（零脏字节回滚）的差异、非连续 <code>establish_file_region</code> 以及 <code>operations::commit</code>：</p>
<script type="text/x-code" data-lang="cpp" data-title="region_verified.cc">
#include <array>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_unit/base64.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace ops = fast_io::operations;

static_assert(fast_io::contiguous_io_region<fast_io::ioregion_view>);
static_assert(fast_io::padded_input_region<fast_io::padded_iregion_view>);
static_assert(fast_io::sliceable_input_region<fast_io::iregion_view>);
static_assert(fast_io::sliceable_output_region<fast_io::oregion_view>);
static_assert(fast_io::region_io_device<fast_io::basic_file_ioregion<fast_io::native_io_observer>>);
static_assert(!fast_io::contiguous_output_region<fast_io::basic_file_oregion<fast_io::native_io_observer>>);
static_assert(fast_io::commit_capable_region<fast_io::allocation_region_file_writer>);

int main()
{
    /* 1. 有界 oregion_view / iregion_view / subregion */
    std::array<char, 64> buf{};
    fast_io::ioregion_view reg{buf.data(), buf.size()};
    auto hdr{ops::subregion(reg, 0u, 16u)};
    auto body{reg.subregion(16u, 48u)};

    auto const hdr_end{io::rprint(hdr, 0u, "HDR=01")};
    auto const body_end{io::rprint(body, 0u, 100u, " ", 200u, " ", 300u)};

    std::uint_least64_t x{}, y{}, z{};
    auto const scan_end{io::rscan(fast_io::iregion_view{body}, 0u, x, y, z)};

    /* 2. rfill + rtranscode */
    std::array<std::byte, 16> raw_src{};
    fast_io::byte_ioregion_view src_reg{raw_src.data(), raw_src.size()};
    auto const fill_end{ops::rfill(src_reg, 0u, 5u, std::byte{'A'})};

    std::array<std::byte, 16> b64_dst{};
    fast_io::byte_oregion_view dst_reg{b64_dst.data(), b64_dst.size()};
    auto const tr{ops::rtranscode(src_reg, 0u, 5u, dst_reg, 0u, fast_io::transcoders::base64_encode{})};

    /* 3. 溢出行为对比：原始 rprint vs mnp::tx::atomic_record */
    std::array<char, 4> tiny_raw{'_', '_', '_', '_'};
    fast_io::oregion_view tiny_raw_view{tiny_raw.data(), tiny_raw.size()};
    bool raw_overflow{};
    try
    {
        (void)io::rprint(tiny_raw_view, 0u, "ABCDEF");
    }
    catch (fast_io::error e)
    {
        raw_overflow = (e == fast_io::parse_code::overflow);
    }

    std::array<char, 4> tiny_tx{'_', '_', '_', '_'};
    fast_io::oregion_view tiny_tx_view{tiny_tx.data(), tiny_tx.size()};
    bool tx_overflow{};
    try
    {
        (void)io::rprint(mnp::tx::atomic_record(tiny_tx_view), 0u, "ABCDEF");
    }
    catch (fast_io::error e)
    {
        tx_overflow = (e == fast_io::parse_code::overflow);
    }

    /* 4. 非连续文件区域 + 支持 commit 的 allocation_region_file_writer */
    fast_io::native_file f{fast_io::io_temp};
    auto freg{ops::establish_file_region(f, 0u, 16u)};
    auto const f_end{io::rprint(freg, 0u, "FILE_OK")};
    bool f_overflow{};
    try
    {
        (void)io::rprint(freg, 12u, "TOO_LONG");
    }
    catch (fast_io::error e)
    {
        f_overflow = (e == fast_io::parse_code::overflow);
    }

    char const *tmp_path{"/tmp/fio_region_writer_demo.bin"};
    std::size_t committed_sz{};
    {
        fast_io::allocation_region_file_writer writer{fast_io::mnp::os_c_str(tmp_path), 32u};
        auto const w_end{io::rprint(writer, 0u, "COMMITTED=", 777u)};
        ops::commit(writer, w_end);
        committed_sz = writer.size();
    }
    std::remove(tmp_path);

    io::println("hdr_end=", hdr_end, " hdr=", std::string_view(hdr.data(), hdr_end),
                " body_end=", body_end, " rscan=", x, ",", y, ",", z, " scan_end=", scan_end);
    io::println("rfill_end=", fill_end, " rtranscode: in=", tr.in_consumed,
                " out=", tr.out_written, " b64=",
                std::string_view(reinterpret_cast<char const *>(b64_dst.data()), tr.out_written));
    io::println("raw_overflow=", raw_overflow, " raw_buf=", std::string_view(tiny_raw.data(), 4),
                " tx_overflow=", tx_overflow, " tx_buf=", std::string_view(tiny_tx.data(), 4));
    io::println("file_reg_end=", f_end, " file_overflow=", f_overflow,
                " writer_committed=", committed_sz);
    return 0;
}
</script>
<script type="text/x-code" data-lang="text" data-title="实测输出 (g++ 15.2.0 -std=c++26 -O2)">
hdr_end=6 hdr=HDR=01 body_end=11 rscan=100,200,300 scan_end=11
rfill_end=5 rtranscode: in=5 out=8 b64=QUFBQUE=
raw_overflow=1 raw_buf=ABCD tx_overflow=1 tx_buf=____
file_reg_end=7 file_overflow=1 writer_committed=13
</script>
<p>另请参阅将 <code>rwrite_all</code> 与 <code>mnp::async</code> / <code>mnp::parallel</code> 组合在 <code>byte_oregion_view</code> 上的示例 <a class="src" data-src="examples/0045.parallel/positioned_io.cc" data-line="1">positioned_io.cc</a>。</p>
`
});
