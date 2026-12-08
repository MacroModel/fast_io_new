FIO.page('zh-CN', 'stream', {
  title: 'S · 流式语义 (Stream I/O)',
  lead: '带隐式游标状态 σ 的顺序 I/O：每次读写都会推进共享的顺序位置，在公共入口处完成一次归一化后分派到缓冲视图、连续范围、分散描述符或互斥锁保护的观察者。',
  badges: [
    { kind: 'layer-stream', text: 'S · 流式' },
    { kind: 'info', text: '隐式游标 σ' }
  ],
  html: String.raw`
<div class="callout note"><strong>在业务代码中使用 fast_io？</strong>请先查阅用户指南：<a href="#/tut-output">用 io::print 输出</a> &middot; <a href="#/tut-files">打开、读写与管理文件</a></div>
<h2 id="cursor-state">1. 隐式游标状态 (σ) 与非交换律</h2>
<p>在 <strong>Stream 流式（S）</strong> 访问模型中，调用方从不显式传入字节偏移量；每个端点内部或操作系统内核都维护着一个隐式顺序位置状态 <span class="math">σ</span>——在用户态内存视图中是显式指针三元组（<a class="src" data-src="include/fast_io_core_impl/buffer_view.h" data-line="7">buffer_view.h</a> 中的 <code>begin_ptr</code> / <code>curr_ptr</code> / <code>end_ptr</code>），在 OS 句柄中则是内核文件偏移量或管道/套接字队列头。</p>
<ul>
  <li><strong>状态转移律</strong>：每次流式调用都会执行状态转移 <span class="math">(device, σ) → (result, σ + Δ)</span>，后续读写自动从 <span class="math">σ + Δ</span> 继续。</li>
  <li><strong>非交换律与并发竞争</strong>：由于每次操作都会改写 <span class="math">σ</span>，两个未同步的线程同时读写同一条流必然在 <span class="math">σ</span> 上发生数据竞争，导致输出交错撕裂或游标损坏；相比之下，<a href="#/positioned">Positioned 定位（P）</a> 与互不相交的 <a href="#/region">Region 区域（R）</a> 不依赖游标，天然无竞争。</li>
  <li><strong>互斥锁序列化</strong>：若多个线程必须共享同一顺序流（如共享日志），应使用 <code>fast_io::basic_general_io_lockable_nonmovable</code> / <code>fast_io::basic_io_lockable</code>（如 <code>obuf_file_lockable</code>，<a class="src" data-src="include/fast_io_hosted/threads/mutex/impl.h" data-line="51">mutex/impl.h</a>）包裹。每次 <code>io::print</code>、<code>io::scan</code> 与 <code>io::transmit</code> 都会在整个记录边界内持有 <code>stream_ref_decay_lock_guard</code>。</li>
  <li><strong>缓冲封装减少系统调用</strong>：使用 <code>fast_io::basic_io_buffer</code>（如 <a class="src" data-src="include/fast_io_device.h" data-line="62">fast_io_device.h</a> 中的 <code>ibuf_file</code>、<code>obuf_file</code>、<code>iobuf_file</code>）包装底层句柄后，端点满足 <code>has_obuffer_basic_operations</code> / <code>has_ibuffer_basic_operations</code>，小粒度格式化写入与扫描直接在 <code>curr_ptr</code> 与 <code>end_ptr</code> 之间的用户态缓冲区完成，仅在溢出或刷新时发起批量系统调用。</li>
</ul>

<h2 id="stream-concepts">2. 流式概念层次与一次归一化</h2>
<p>所有流式操作都在公共入口通过 <code>operations::input_stream_ref</code>、<code>output_stream_ref</code> 或 <code>io_stream_ref</code>（<a class="src" data-src="include/fast_io_core_impl/operations/refs/base.h" data-line="390">refs/base.h</a>）对设备执行<strong>恰好一次</strong>归一化（可变左值直接借用，纯右值代理一次性物化），随后按概念能力格分派：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>概念</th><th>头文件</th><th>要求与语义</th></tr></thead>
  <tbody>
    <tr><td><code>io::input_device</code> / <code>output_device</code> / <code>device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="35">operation.h</a></td><td>提供 <code>input_stream_ref_define(v)</code>、<code>output_stream_ref_define(v)</code> 或 <code>io_stream_ref_define(v)</code>，产出带 <code>input_char_type</code> / <code>output_char_type</code> 的观察者。</td></tr>
    <tr><td><code>io::stream_input_device</code> / <code>stream_output_device</code> / <code>stream_io_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="446">region_io.h</a></td><td>严格的 S 域设备谓词，确认归一化后的观察者暴露了 ADL 流读写或 ibuffer/obuffer 原语。</td></tr>
    <tr><td><code>io::buffered_stream_input_device</code> / <code>buffered_stream_output_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="570">region_io.h</a></td><td>验证完整 ADL 游标及下溢/溢出钩子（<code>ibuffer_begin/curr/end/set_curr/underflow</code> 或 <code>obuffer_* + obuffer_overflow</code>，如 <code>ibuffer_view</code>、<code>obuffer_view</code>）。</td></tr>
    <tr><td><code>borrowed_terminal_input</code> / <code>terminal_put_area</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="57">operation.h</a></td><td>证明底层是无隐藏重填或无界扩容的固定终端内存窗口（如 <code>basic_ibuffer_view_ref</code>、<code>basic_obuffer_view_ref</code>）。</td></tr>
    <tr><td><code>has_ibuffer_basic_operations</code> / <code>has_obuffer_basic_operations</code></td><td><a class="src" data-src="include/fast_io_core_impl/operations/refs/input_stream.h" data-line="27">input_stream.h</a></td><td>由 <code>print_freestanding</code>、<code>scan_explicit</code> 与 <code>basic_io_buffer</code>（<code>obuf_file</code>、<code>ibuf_file</code>）消费的 CPO 级读写指针区。</td></tr>
    <tr><td><code>readable</code> / <code>writable</code> / scatter CPO</td><td><a class="src" data-src="include/fast_io_core_impl/operations/refs/output_stream.h" data-line="240">output_stream.h</a></td><td>覆盖字符与字节级顺序原语（<code>read_some_*</code>、<code>write_all_*</code>、<code>scatter_read_some_bytes_*</code>、<code>scatter_write_some_bytes_*</code>）。</td></tr>
    <tr><td><code>has_complete_*_stream_mutex_protocol</code></td><td><a class="src" data-src="include/fast_io_core_impl/operations/refs/mutex.h" data-line="437">mutex.h</a></td><td>无环性编译期证明：<code>*_stream_mutex_ref_define</code> 与 <code>*_stream_unlocked_ref_define</code> 配对，在保持字符域一致的前提下解包至无锁终端。</td></tr>
  </tbody>
</table>
</div>
<div class="callout note">
  <p class="callout-title">关于 <code>basic_io_buffer</code> 与 <code>buffered_stream_output_device</code> 的区别</p>
  <p><code>basic_io_buffer_ref</code>（<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/output.h" data-line="266">io_buffer/output.h</a>）提供 <code>obuffer_begin</code>/<code>curr</code>/<code>end</code>/<code>set_curr</code> 以及 <code>obuffer_minimum_size_flush_prepare_define</code> 和 <code>write_all_overflow_define</code>，而非逐字符的 <code>obuffer_overflow(o, ch)</code>。因此 <code>obuf_file</code> 满足 <code>stream_output_device</code> 与 <code>has_obuffer_basic_operations</code>，而 <code>obuffer_view</code> 同时满足 <code>stream_output_device</code> 与 <code>buffered_stream_output_device</code>。</p>
</div>

<h2 id="interactive-spr">3. 交互式 S · P · R 探索器</h2>
<p>切换不同操作并叠加 <code>mnp::async</code> 或 <code>mnp::tx::*</code> 指示器，观察连续流式调用如何推进游标 <span class="math">σ</span>：</p>
<div class="fio-widget" data-widget="spr-matrix" data-config='{"model":"stream","op":"println"}'></div>

<h2 id="api-reference">4. 完整流式 API 与逐参数参考</h2>

<h3 id="api-print-scan">4.1 高层流式门面（<code>io::print</code>、<code>io::println</code>、<code>io::perr</code>、<code>io::perrln</code>、<code>io::scan</code>）</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T, typename... Args>
inline constexpr void print(T &&t, Args &&...args);

template <typename T, typename... Args>
inline constexpr void println(T &&t, Args &&...args);

template <typename T, typename... Args>
inline constexpr void perr(T &&t, Args &&...args);

template <typename T, typename... Args>
inline constexpr void perrln(T &&t, Args &&...args);
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::io</code>。源码：<a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="81">io.h</a>。按顺序格式化并写出所有参数，推进输出游标 <span class="math">σ</span>；<code>println</code> / <code>perrln</code> 在同一记录与锁作用域内原子追加换行符。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>t</td><td><code>T&amp;&amp;</code>（<code>output_device</code> 或可打印值）</td><td>显式输出流（如 <code>obuf_file&amp;</code>、<code>obuffer_view&amp;</code>、<code>obuf_file_lockable&amp;</code>）。在宿主环境中若 <code>t</code> 不是设备，<code>print</code>/<code>println</code> 默认输出至 <code>c_stdout()</code>，<code>perr</code>/<code>perrln</code> 默认输出至原生 stderr。</td><td>受 <code>basic_output_operation_guard</code> 保护，仅在成功时提交结束边界。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code>（<code>printable</code>）</td><td>零个或多个可打印对象与操纵器（如 <code>mnp::hex</code>、<code>mnp::width</code>）。未包裹 <code>mnp::os_c_str</code> 的原始指针或 C 字符数组将在编译期被拒绝。</td><td><code>println</code> 传入空包时仅输出 <code>'\n'</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> 同步调用返回 <code>void</code>；用 <code>mnp::async</code> 包裹端点时返回 <code>fast_io::async::task&lt;void&gt;</code>（<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2241">async/operations.h</a>）。</div>
  <div class="throws"><strong>异常：</strong> 写入失败时抛出设备错误（<code>fast_io::error</code> 或 <code>-fherbceptions</code> 下的 <code>std::error</code>）；<code>terminal_put_area</code>（如 <code>obuffer_view</code>）容量溢出将直接终止。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename input, typename... Args>
inline constexpr void scan(input &&in, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::io</code>。源码：<a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="792">io.h</a>。从当前输入游标 <span class="math">σ</span> 依次解析各字段，并将 <span class="math">σ</span> 精确推进至已消耗字符之后。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>in</td><td><code>input&amp;&amp;</code>（<code>input_device</code> 或可扫描目标）</td><td>输入流对象（<code>ibuffer_view&amp;</code>、<code>ibuf_file&amp;</code>、<code>iobuf_file&amp;</code>、<code>basic_itranscoder</code>）。在宿主环境中若省略设备，默认从 <code>c_stdin()</code> 读取。</td><td>游标 <span class="math">σ</span> 严格只前进扫描器实际消费的字符数。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code>（可扫描左值目标）</td><td>可变左值引用或扫描操纵器（整数、浮点数、字符串、<code>mnp::line_get</code>、<code>mnp::skip</code> 等）。</td><td>按从左到右顺序依次解析。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> <code>void</code>（并非 <code>bool</code>）。结合 <code>mnp::async</code> 时返回 <code>fast_io::async::task&lt;void&gt;</code>。</div>
  <div class="throws"><strong>异常：</strong> 在必需字段前遇到 EOF 抛出 <code>fast_io::parse_code::end_of_file</code>，语法不匹配抛出 <code>parse_code::invalid</code>，数值溢出抛出 <code>parse_code::overflow</code>（开启 <code>-fherbceptions</code> 时映射为 <code>std::parse_errc</code>）。</div>
</div>
</div>

<h3 id="api-primitives">4.2 底层原语、传输与游标控制操作</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename instmtype, std::integral char_type>
inline constexpr char_type *read_some(instmtype &&instm, char_type *first, char_type *last);
template <typename instmtype, std::integral char_type>
inline constexpr void read_all(instmtype &&instm, char_type *first, char_type *last);

template <typename outstmtype, std::integral char_type>
inline constexpr char_type const *write_some(outstmtype &&outstm, char_type const *first, char_type const *last);
template <typename outstmtype, std::integral char_type>
inline constexpr void write_all(outstmtype &&outstm, char_type const *first, char_type const *last);
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::operations</code>。源码：<a class="src" data-src="include/fast_io_core_impl/operations/readimpl/ptrops.h" data-line="31">readimpl/ptrops.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/writeimpl/ptrops.h" data-line="31">writeimpl/ptrops.h</a>。无格式化的字符/字节/分散顺序读写原语（另有 <code>*_bytes</code> 与 <code>scatter_*</code> 变体）。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>instm / outstm</td><td><code>input_device</code> / <code>output_device</code></td><td>流句柄，每次调用仅归一化一次；互斥包装器会在整个传输期持锁。</td><td>同时提供 <code>read_*_span</code> / <code>write_*_span</code> 视图重载。</td></tr>
      <tr><td>first, last</td><td><code>char_type*</code> / <code>char_type const*</code>（或 <code>std::byte</code>）</td><td>半开内存区间 <code>[first, last)</code>，从当前游标 <span class="math">σ</span> 顺序读入或写出。</td><td>空区间 <code>first == last</code> 立即返回。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> <code>*_some</code> 返回指向最后传输元素之后的指针（读取返回 <code>first</code> 表示遇到 EOF）；<code>*_all</code> 返回 <code>void</code>。</div>
  <div class="throws"><strong>异常：</strong> <code>read_all</code> 在提前到达 EOF 或 I/O 错误时抛出异常；<code>write_all</code> 在写入失败时抛出异常。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
// fast_io::io 中的 S -> S 传输
template <typename I, typename O>
inline constexpr auto transmit(I &&in, O &&out);

template <stream_input_device InS, stream_output_device OutS>
inline fast_io::transmit_result transmit_some(InS &&in_s, OutS &&out_s, std::uint_least64_t bytes);

template <stream_input_device InS, stream_output_device OutS>
inline fast_io::transmit_result transmit_all(InS &&in_s, OutS &&out_s, std::uint_least64_t bytes);
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::io</code>。源码：<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2220">async/operations.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="894">models.h</a>。在无需解析与格式化的情况下将字节或等宽字符从输入流直传至输出流，支持内核零拷贝（<code>sendfile</code>、<code>splice</code>、<code>copy_file_range</code>）。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>in / in_s</td><td><code>stream_input_device</code></td><td>源输入流，其游标 <span class="math">σ_in</span> 随传输字节数前进。</td><td><code>fast_io::io</code> 中始终遵循<strong>输入在前、输出在后</strong>。</td></tr>
      <tr><td>out / out_s</td><td><code>stream_output_device</code></td><td>目标输出流，其游标 <span class="math">σ_out</span> 随传输字节数前进。</td><td>可与 <code>mnp::async</code>、<code>mnp::parallel</code> 组合。</td></tr>
      <tr><td>bytes</td><td><code>std::uint_least64_t</code></td><td>上限字节数（<code>transmit_some</code>）或精确要求字节数（<code>transmit_all</code>）。</td><td><code>transmit</code> 持续排空至逻辑 EOF。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> <code>fast_io::transmit_result{ .transmitted = count }</code>（异步模式下为 <code>task&lt;transmit_result&gt;</code>）。</div>
  <div class="throws"><strong>异常：</strong> <code>transmit_all</code> 在到达 <code>bytes</code> 前遇到 EOF 时抛出异常；底层 I/O 失败传播 <code>fast_io::error</code>。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T>
inline constexpr void output_stream_buffer_flush(T &&t);

template <typename T>
inline constexpr fast_io::intfpos_t io_stream_seek_bytes(T &&t, fast_io::intfpos_t off, fast_io::seekdir skd);

template <typename T>
inline constexpr void io_stream_rewind_bytes(T &&t);
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::operations</code>。源码：<a class="src" data-src="include/fast_io_core_impl/operations/seek.h" data-line="850">seek.h</a>。将用户态输出缓冲区刷入底层设备，或显式重定位流游标 <span class="math">σ</span>。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>t</td><td><code>output_stream_buffer_flush_dispatchable</code> / <code>io_stream_seek_bytes_dispatchable</code></td><td>刷新操作接受带缓冲流（如 <code>obuf_file</code>、<code>iobuf_file</code>、可加锁流）；字节定位接受底层 OS 文件句柄或观察者。</td><td>从缓冲写切换为读之前需先刷新输出再对 <code>bf.handle</code> 调用 <code>rewind</code>。</td></tr>
      <tr><td>off</td><td><code>fast_io::intfpos_t</code></td><td>相对于基准 <code>skd</code> 的有符号字节偏移量。</td><td>传入 <code>0</code> 与 <code>seekdir::cur</code> 可查询当前 <span class="math">σ</span>。</td></tr>
      <tr><td>skd</td><td><code>fast_io::seekdir</code></td><td>定位基准：<code>seekdir::beg</code>、<code>seekdir::cur</code> 或 <code>seekdir::end</code>。</td><td><code>io_stream_rewind_bytes(t)</code> 等价于回绕至 <code>0, seekdir::beg</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> 刷新与回绕返回 <code>void</code>；<code>io_stream_seek_bytes</code> 返回更新后的绝对字节位置 <code>intfpos_t</code>。</div>
  <div class="throws"><strong>异常：</strong> 刷新失败或底层 <code>lseek</code> / <code>SetFilePointerEx</code> 失败（如不可寻址的管道）时抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<h3 id="api-wrappers">4.3 内存视图、缓冲封装、装饰器与互斥包装</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral ch_type> struct basic_ibuffer_view;
template <std::integral ch_type> struct basic_obuffer_view;
template <typename handletype, typename iobuffertraits> class basic_io_buffer;
template <typename handletype, typename iobuffertraits, typename decoratorstp> class basic_io_deco_filter;
template <typename T, typename Mutex> struct basic_general_io_lockable_nonmovable; // 别名: basic_io_lockable<T>
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io</code>。源码：<a class="src" data-src="include/fast_io_core_impl/buffer_view.h" data-line="7">buffer_view.h</a>、<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/io_buffer.h" data-line="25">io_buffer.h</a>、<a class="src" data-src="include/fast_io_freestanding_impl/io_deco_filter/io_deco_filter.h" data-line="7">io_deco_filter.h</a>、<a class="src" data-src="include/fast_io_core_impl/io_lockable.h" data-line="11">io_lockable.h</a>。</p>
  <table class="params">
    <thead><tr><th>类型 / 参数</th><th>类型 / 概念约束</th><th>职责与生命周期契约</th><th>常用别名</th></tr></thead>
    <tbody>
      <tr><td><code>basic_ibuffer_view</code> / <code>basic_obuffer_view</code></td><td><code>{begin_ptr, curr_ptr, end_ptr}</code></td><td>调用方内存上的非拥有型游标，零分配零系统调用。<code>obuffer_view::size()</code> 返回已写入元素数 <code>curr_ptr - begin_ptr</code>。</td><td><code>ibuffer_view</code>、<code>obuffer_view</code>、<code>u8obuffer_view</code>、<code>padded_ibuffer_view</code>。</td></tr>
      <tr><td><code>basic_io_buffer</code></td><td>持有 <code>handle</code> 与堆缓冲区</td><td>为底层设备提供用户态读写缓冲区（默认 128 KiB），合并高频小读写并于析构时自动刷新。</td><td><code>ibuf_file</code>、<code>obuf_file</code>、<code>iobuf_file</code>、<code>iobuf_pipe</code>。</td></tr>
      <tr><td><code>basic_io_deco_filter</code></td><td>缓冲区 + <code>decorators</code></td><td>在填充与刷写路径中内联应用流式装饰器（如换行转换或编码转换）。</td><td>可直接构造，或通过 <code>make_itranscoder</code> / <code>make_otranscoder</code> 构造。</td></tr>
      <tr><td><code>basic_io_lockable&lt;T&gt;</code></td><td><code>T handle</code> + <code>native_mutex_movable mutex</code></td><td>不可移动的互斥流包装器；暴露 <code>io_stream_mutex_ref_define</code> 与 <code>io_stream_unlocked_ref_define</code>，确保整条记录原子执行。</td><td><code>obuf_file_lockable</code>、<code>ibuf_file_lockable</code>、<code>iobuf_file_lockable</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> 满足 <code>input_device</code> / <code>output_device</code> 的值或 RAII 句柄。</div>
  <div class="throws"><strong>异常：</strong> 缓冲区分配失败或底层句柄构造/刷新失败时抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="verified-example">5. 编译并实测验证的 C++26 示例</h2>
<p>以下完整程序使用 <code>g++ -std=c++26 -O2 -I include -pthread</code> 实际编译运行，验证内存视图游标 <span class="math">σ</span> 推进、<code>io::scan</code> 在 EOF 处抛出 <code>parse_code::end_of_file</code>、缓冲文件 S&rarr;S <code>transmit</code> 以及 <code>obuf_file_lockable</code> 多线程无交错写入：</p>
<script type="text/x-code" data-lang="cpp" data-title="stream_verified.cc">
#include <array>
#include <cstddef>
#include <cstdint>
#include <string>
#include <string_view>
#include <thread>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace ops = fast_io::operations;

static_assert(fast_io::stream_input_device<fast_io::ibuffer_view>);
static_assert(fast_io::stream_output_device<fast_io::obuffer_view>);
static_assert(fast_io::stream_io_device<fast_io::native_file>);
static_assert(fast_io::buffered_stream_input_device<fast_io::ibuffer_view>);
static_assert(fast_io::buffered_stream_output_device<fast_io::obuffer_view>);
static_assert(fast_io::stream_output_device<fast_io::obuf_file>);
static_assert(fast_io::io::input_device<fast_io::iobuf_file_lockable>);
static_assert(fast_io::io::output_device<fast_io::iobuf_file_lockable>);
static_assert(!fast_io::positioned_output_device<fast_io::obuffer_view>);
static_assert(!fast_io::region_output_device<fast_io::obuffer_view>);

int main()
{
    /* 1. 带游标状态的 obuffer_view 与 ibuffer_view */
    char mem[64]{};
    fast_io::obuffer_view ob{mem, mem + sizeof(mem)};
    io::print(ob, "id=", 101);
    auto const sigma_after_1{ob.size()};
    io::println(ob, " ok=", 1);
    auto const sigma_after_2{ob.size()};

    char scan_buf[]{"101 202"};
    fast_io::ibuffer_view ib_nums{scan_buf, scan_buf + 7};
    std::uint_least64_t v1{}, v2{};
    io::scan(ib_nums, v1);
    auto const cursor_after_first{static_cast<std::size_t>(ib_nums.curr_ptr - ib_nums.begin_ptr)};
    io::scan(ib_nums, v2);
    auto const cursor_after_second{static_cast<std::size_t>(ib_nums.curr_ptr - ib_nums.begin_ptr)};

    bool caught_eof{};
    try
    {
        std::uint_least64_t extra{};
        io::scan(ib_nums, extra);
    }
    catch (fast_io::error e)
    {
        caught_eof = (e == fast_io::parse_code::end_of_file);
    }

    /* 2. 缓冲流 (iobuf_file) + S->S transmit */
    fast_io::iobuf_file bf{fast_io::io_temp};
    io::print(bf, "alpha ");
    io::println(bf, 42);
    ops::output_stream_buffer_flush(bf);
    ops::io_stream_rewind_bytes(bf.handle);

    char out_mem[32]{};
    fast_io::obuffer_view tx_out{out_mem, out_mem + sizeof(out_mem)};
    auto const tx_res{io::transmit(bf, tx_out)};

    /* 3. 互斥锁包装的并发写日志流 */
    fast_io::obuf_file_lockable locked_log{fast_io::io_temp};
    {
        std::jthread t1([&] { io::println(locked_log, "worker:", 111); });
        std::jthread t2([&] { io::println(locked_log, "worker:", 222); });
    }
    ops::output_stream_buffer_flush(locked_log);
    ops::io_stream_rewind_bytes(locked_log.handle.handle);
    char log_buf[64]{};
    fast_io::obuffer_view log_view{log_buf, log_buf + sizeof(log_buf)};
    auto const log_tx{io::transmit(locked_log.handle.handle, log_view)};

    io::println("sigma_1=", sigma_after_1, " sigma_2=", sigma_after_2,
                " text=", std::string_view(ob.cbegin(), ob.size() - 1));
    io::println("scan_v1=", v1, " cur1=", cursor_after_first,
                " scan_v2=", v2, " cur2=", cursor_after_second,
                " eof_thrown=", caught_eof);
    io::println("transmit_bytes=", tx_res.transmitted,
                " payload=", std::string_view(tx_out.cbegin(), tx_out.size() - 1));
    io::println("lockable_bytes=", log_tx.transmitted,
                " first_prefix=", std::string_view(log_view.cbegin(), 7));
    return 0;
}
</script>
<script type="text/x-code" data-lang="text" data-title="实测输出 (g++ 15.2.0 -std=c++26 -O2)">
sigma_1=6 sigma_2=12 text=id=101 ok=1
scan_v1=101 cur1=3 scan_v2=202 cur2=7 eof_thrown=1
transmit_bytes=9 payload=alpha 42
lockable_bytes=22 first_prefix=worker:
</script>
`
});
