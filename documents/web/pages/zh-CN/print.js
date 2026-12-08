FIO.page('zh-CN', 'print', {
  title: 'print / println / fmt',
  lead: '通过 fast_io::io 在流式 (S)、定位 (P) 与区域 (R) 三种访问语义下实现零分配类型安全格式化输出，并由 fast_io::fmt 提供编译期 consteval 格式串前端直接降级为强类型 I/O。',
  badges: [
    { kind: 'info', text: '强类型 V_out* → D' },
    { kind: 'ok', text: '零运行时格式解析' }
  ],
  html: String.raw`
<div class="callout note"><strong>在业务代码中使用 fast_io？</strong>请先查阅用户指南：<a href="#/tut-output">用 io::print 输出</a> &middot; <a href="#/tut-format">格式修饰器 (mnp::*)</a></div>
<h2 id="overview">1. 输出的两层结构：<code>fast_io::io</code> 与 <code>fast_io::fmt</code></h2>
<p>在 <code>fast_io</code> 中，格式化输出清晰地划分为两个协作层次：</p>
<ul>
  <li><strong>强类型核心 I/O 层（<code>fast_io::io</code>）</strong>：包含可变参数接口（<code>print</code>、<code>println</code>、<code>perr</code>、<code>perrln</code>、<code>panic</code>、<code>panicln</code>、<code>debug_*</code>、<code>pprint</code>、<code>rprint</code>），定义于 <a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="30">io.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="4496">region/impl.h</a> 及 C++20 模块导出文件 <a class="src" data-src="share/fast_io/fast_io_inc/io.inc" data-line="4">io.inc</a>。实参经 <code>io_print_alias</code> / <code>io_print_forward</code> 一次归一化后，直接由 <code>operations::print_freestanding</code>（<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="26789">print_freestanding.h</a>）发射，完全不涉及格式串解析。</li>
  <li><strong>编译期格式前端（<code>fast_io::fmt</code>）</strong>：位于 <a class="src" data-src="include/fast_io_format/print.h" data-line="589">fast_io_format/print.h</a>（需包含 <code>&lt;fast_io_format/format.h&gt;</code>），以 <code>consteval</code> 编译器同时支持花括号语法（<code>fmt::print</code>）与百分号语法（<code>fmt::printf</code>）。它将作为非类型模板参数（NTTP）传入的结构化格式字面量降级为普通类型化组件序列，并立即转发给 <code>fast_io::io::print</code> / <code>pprint</code> / <code>rprint</code>。</li>
</ul>

<div class="callout note">
  <p class="callout-title">流字符宽度推导 vs. 显式宽字符前缀</p>
  <p><code>fast_io::io</code> 的流式输出函数直接从显式流对象的 <code>output_char_type</code> 推导字符域（例如向 <code>u8obuf_file</code> 写入 <code>char8_t</code>，向 <code>wobuf_file</code> 写入 <code>wchar_t</code>；省略流参数时默认向窄字符 <code>c_stdout()</code> 输出）。面向字节的 <code>P</code> 与 <code>R</code> 设备则通过模板参数 <code>DefaultChar</code>（默认 <code>char</code>）指定格式化的编码单元类型。而 <code>fast_io::fmt</code> 额外提供 <code>w</code>、<code>u8</code>、<code>u16</code>、<code>u32</code> 前缀版本，使省略显式流时也能无歧义地定位到 <code>wc_stdout()</code> / <code>u8c_stdout()</code>。</p>
</div>

<h2 id="stream-api">2. 流式输出 API（<code>fast_io::io</code>）</h2>
<p>所有显式流输出入口都会通过 <code>basic_output_operation_guard</code> 管理目标端点的生命周期：左值流在多次调用间保持打开，而选择加入临时完成协议的右值流（如转码器或协议流）仅在整条记录发射成功后才调用 <code>output_stream_finish_define</code>。</p>

<h3 id="api-print-println"><code>io::print</code> 与 <code>io::println</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T, typename... Args>
    requires(!has_async_intent<T, Args...> && !has_parallel_intent<T, Args...>)
inline constexpr void print(T &&t, Args &&...args);

template <typename T, typename... Args>
    requires(!has_async_intent<T, Args...> && !has_parallel_intent<T, Args...>)
inline constexpr void println(T &&t, Args &&...args);
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::io</code>。源码：<a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="81">io.h</a>（<code>print</code> 位于第 81 行，<code>println</code> 位于第 201 行）。在启用 <code>__HERBCEPTIONS__</code> 时提供对应的 <code>throws</code> 重载。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>t</td><td><code>T&amp;&amp;</code></td><td>若满足 <code>has_output_or_io_stream_ref_define&lt;remove_reference_t&lt;T&gt;&amp;&gt;</code>，则作为显式输出流；否则在带 <code>&lt;stdio.h&gt;</code> 的宿主环境中作为首个打印载荷输出至 <code>c_stdout()</code>。</td><td>独立（freestanding）环境下若未提供显式设备将触发 <code>static_assert</code>。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>零个或多个满足目标流字符域 <code>printable&lt;char_type, ...&gt;</code> 的可打印对象或操纵器。传入禁止的原始指针等类型会触发专用诊断。</td><td><code>println</code> 在同一输出记录末尾追加一个对应 <code>char_type</code> 的 <code>'\n'</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>同步调用返回 <code>void</code>；若参数含 <code>mnp::async</code> 装饰，则返回 <code>fast_io::async::task&lt;void&gt;</code>（<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2241">operations.h</a>）。</div>
  <div class="throws"><strong>异常：</strong>底层设备写入或临时流收尾失败时抛出 <code>fast_io::error</code>（或 Herbceptions <code>std::error</code>）。</div>
</div>
</div>

<h3 id="api-perr"><code>io::perr</code> 与 <code>io::perrln</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T, typename... Args>
inline constexpr void perr(T &&t, Args &&...args);

template <typename T, typename... Args>
inline constexpr void perrln(T &&t, Args &&...args);
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::io</code>。源码：<a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="287">io.h</a>（<code>perr</code> 位于第 287 行，<code>perrln</code> 位于第 364 行）。内部经由冷路径续体（<code>print_freestanding_compiler_constant_pre_normalization_cold</code>）分派，避免错误诊断膨胀热路径代码体积。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>t</td><td><code>T&amp;&amp;</code></td><td>显式诊断输出设备，或在宿主环境下作为首个打印载荷写入原生标准错误输出（<code>err()</code> / <code>native_stderr()</code>）。</td><td>写入原生 stderr 时绕过 C <code>stderr</code> 缓冲。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>可打印对象或操纵器。</td><td><code>perrln</code> 会在末尾追加换行符 <code>'\n'</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>void</code>。</div>
  <div class="throws"><strong>异常：</strong>显式设备或原生错误设备写入失败时抛出底层 I/O 异常。</div>
</div>
</div>

<h3 id="api-panic"><code>io::panic</code> 与 <code>io::panicln</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename... Args>
[[noreturn]] inline constexpr void panic(Args &&...args) noexcept;

template <typename... Args>
    requires(sizeof...(Args) != 0)
[[noreturn]] inline constexpr void panicln(Args &&...args) noexcept;
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::io</code>。源码：<a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="500">io.h</a>（<code>panic</code> 位于第 500 行，<code>panicln</code> 位于第 541 行）。尝试通过 <code>perr</code>/<code>perrln</code>（优先尝试编译期常量路径，否则进入 <code>panic_details::fallback</code>）打印诊断信息后无条件终止进程。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>终止前打印的可选诊断参数。</td><td><code>panic()</code> 允许 0 个参数；<code>panicln(...)</code> 要求至少 1 个参数。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>永不返回（<code>[[noreturn]]</code>，最终调用 <code>fast_io::fast_terminate()</code>）。</div>
  <div class="throws"><strong>异常：</strong>严格 <code>noexcept</code>；诊断输出过程中抛出的任何异常都会被捕获并忽略，随后立即终止。</div>
</div>
</div>

<h3 id="api-debug"><code>io::debug_print</code>、<code>debug_println</code>、<code>debug_perr</code>、<code>debug_perrln</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 受 #ifndef FAST_IO_DISABLE_DEBUG_PRINT 控制
template <typename T, typename... Args>
inline constexpr void debug_print(T &&t, Args &&...args);

template <typename T, typename... Args>
inline constexpr void debug_println(T &&t, Args &&...args);

template <typename... Args> requires(sizeof...(Args) != 0)
inline constexpr void debug_perr(Args &&...args);

template <typename... Args> requires(sizeof...(Args) != 0)
inline constexpr void debug_perrln(Args &&...args);
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::io</code>。源码：<a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="575">io.h</a>（L575–752）。未指定显式设备时直接写入操作系统原生调试句柄（POSIX fd 或 Win32 HANDLE，而非缓冲的 <code>c_stdout()</code>）；<code>debug_perr</code>/<code>debug_perrln</code> 转发至 <code>perr</code>/<code>perrln</code>。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>t</td><td><code>T&amp;&amp;</code></td><td>显式输出流，或直接发往平台原生调试输出的首个载荷实参。</td><td>定义 <code>FAST_IO_DISABLE_DEBUG_PRINT</code> 时被完全禁用。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>可打印参数；<code>debug_perr</code>/<code>debug_perrln</code> 要求参数包非空。</td><td><code>*ln</code> 版本追加 <code>'\n'</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>void</code>。</div>
  <div class="throws"><strong>异常：</strong>底层写入失败时抛出异常。</div>
</div>
</div>

<h2 id="spr-char-width">3. SRP 扩展（<code>pprint</code> / <code>rprint</code>）与编译期 Scatter 计划</h2>

<h3 id="api-pprint-rprint"><code>io::pprint</code>、<code>io::pprintln</code>、<code>io::rprint</code>、<code>io::rprintln</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral DefaultChar = char, typename Dev, fast_io::positioned_coordinate Pos, typename... Args>
    requires(sync_only_intent<Dev, Args...> && sync_pprint_endpoint<Dev>)
inline fast_io::intfpos_t pprint(Dev &&dev, Pos pos, Args &&...args);

template <std::integral DefaultChar = char, typename Dev,
          typename Off, typename Anchor, typename... Args>
    requires(sync_only_intent<Dev, Args...> && sync_pprint_endpoint<Dev> &&
             fast_io::positioned_seekdir_anchor<Off, Anchor>)
inline fast_io::intfpos_t pprint(Dev &&dev, Off off, Anchor sdir, Args &&...args);

template <std::integral DefaultChar = char, typename Dev, fast_io::positioned_coordinate Pos, typename... Args>
    requires(sync_only_intent<Dev, Args...> && sync_pprint_endpoint<Dev>)
inline fast_io::intfpos_t pprintln(Dev &&dev, Pos pos, Args &&...args);

template <std::integral DefaultChar = char, typename Dev,
          typename Off, typename Anchor, typename... Args>
    requires(sync_only_intent<Dev, Args...> && sync_pprint_endpoint<Dev> &&
             fast_io::positioned_seekdir_anchor<Off, Anchor>)
inline fast_io::intfpos_t pprintln(Dev &&dev, Off off, Anchor sdir, Args &&...args);

template <std::integral DefaultChar = char, typename Reg, fast_io::region_coordinate Pos, typename... Args>
    requires(sync_only_intent<Reg, Args...> && sync_rprint_endpoint<Reg>)
inline constexpr std::size_t rprint(Reg &&reg, Pos pos, Args &&...args);

template <std::integral DefaultChar = char, typename Reg,
          typename Off, typename Anchor, typename... Args>
    requires(sync_only_intent<Reg, Args...> && sync_rprint_endpoint<Reg> &&
             fast_io::region_seekdir_anchor<Off, Anchor>)
inline constexpr std::size_t rprint(Reg &&reg, Off off, Anchor sdir, Args &&...args);

template <std::integral DefaultChar = char, typename Reg, fast_io::region_coordinate Pos, typename... Args>
    requires(sync_only_intent<Reg, Args...> && sync_rprint_endpoint<Reg>)
inline constexpr std::size_t rprintln(Reg &&reg, Pos pos, Args &&...args);

template <std::integral DefaultChar = char, typename Reg,
          typename Off, typename Anchor, typename... Args>
    requires(sync_only_intent<Reg, Args...> && sync_rprint_endpoint<Reg> &&
             fast_io::region_seekdir_anchor<Off, Anchor>)
inline constexpr std::size_t rprintln(Reg &&reg, Off off, Anchor sdir, Args &&...args);
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::io</code>。源码：<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="4505">region/impl.h</a>（定位语义 L4505–4519；区域语义 L5139–5153）。绝不修改底层文件隐式读写游标。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>DefaultChar</td><td><code>std::integral</code></td><td>针对字节级 <code>P</code>/<code>R</code> 设备格式化时采用的编码单元类型（<code>char</code>、<code>char8_t</code>、<code>wchar_t</code> 等）。</td><td>默认为 <code>char</code>；转码器端点采用其 <code>output_char_type</code>。</td></tr>
      <tr><td>dev / reg</td><td><code>Dev&amp;&amp;</code> / <code>Reg&amp;&amp;</code></td><td>定位输出设备（<code>positioned_output_device</code> / 转码器）或有界区域（<code>region_output_device</code> / <code>oregion_view</code>）。</td><td>支持 <code>mnp::async</code>、<code>mnp::parallel*</code> 与 <code>mnp::tx::*</code> 修饰。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> 或 <code>(Off, Anchor)</code></td><td>起始坐标：支持整数、<code>mnp::fpos</code> 及 <code>mnp::beg</code>/<code>cur</code>/<code>end</code>（<code>P</code> 需解析后 &ge; 0；<code>R</code> 仅支持 <code>beg</code>/<code>end</code>，<code>cur</code> 编译期拒绝）。</td><td>两类语义均无隐式游标；<code>R</code> 须落在 <code>[0, region_size_define(reg))</code> 内。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>可打印值与操纵器。</td><td><code>*println</code> 变体在计算返回偏移前追加 <code>'\n'</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>写入结束后的新字节偏移（<code>P</code> 返回 <code>intfpos_t</code>，<code>R</code> 返回 <code>std::size_t</code>），带 <code>mnp::async</code> 时返回 <code>async::task&lt;...&gt;</code>。</div>
  <div class="throws"><strong>Throws / 异常：</strong>解析后偏移无效、动态基准越界（如 <code>R end(+n)</code>）、区域溢出（<code>parse_code::overflow</code>）或底层写入失败时抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<h3 id="api-scatter-plan">编译期 Scatter 计划（<code>fast_io::make_scatter_plan</code>）</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type, typename... component_types>
consteval auto make_scatter_plan(component_types...) noexcept;

// basic_compiled_scatter_plan<char_type, component_types...> 成员：
template <typename output, typename... Args>
inline constexpr void print(output &&outstm, Args &&...args) const;

template <typename... Args>
[[nodiscard]] inline constexpr auto operator()(Args &&...args) const;
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io</code>（组件工厂 <code>mnp::scatter_literal&lt;Lit&gt;</code> 与 <code>mnp::scatter_dynamic&lt;Idx&gt;</code>）。源码：<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="27803">print_freestanding.h</a>（L27803–28288）。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>char_type</td><td><code>std::integral</code></td><td>目标字符类型，必须与所有静态字面量组件一致。</td><td><code>make_scatter_plan</code> 的必填模板参数。</td></tr>
      <tr><td>component_types...</td><td><code>compiled_scatter_component</code></td><td>由 <code>mnp::scatter_literal&lt;"..."&gt;</code> 和 <code>mnp::scatter_dynamic&lt;index&gt;</code> 构成的编译期骨架。</td><td>全静态计划（<code>dynamic_count == 0</code>）直接发射合并后的静态缓冲区，无需构建向量表。</td></tr>
      <tr><td>outstm, args...</td><td><code>output&amp;&amp;</code>, <code>Args&amp;&amp;...</code></td><td>目标输出流及与 <code>runtime_argument_count</code> 匹配的运行时散列数据源。</td><td><code>plan(args...)</code> 返回可组合的绑定对象，可直接传给普通 <code>io::print</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>make_scatter_plan</code> 返回无状态的 <code>basic_compiled_scatter_plan</code>；<code>.print(...)</code> 返回 <code>void</code>；<code>.operator()(...)</code> 返回可打印绑定包装器。</div>
  <div class="throws"><strong>异常：</strong>计划构建期为 <code>consteval noexcept</code>；发射阶段仅在设备写入失败时抛异常。</div>
</div>
</div>

<h2 id="fmt-frontend">4. 编译期格式串前端（<code>fast_io::fmt</code>）</h2>
<p>包含 <code>&lt;fast_io_format/format.h&gt;</code>。<code>fast_io::fmt</code> 中的所有接口均将格式字面量作为结构化 NTTP（<code>basic_fixed_string</code>）在编译期完成校验与降级，随后直接交给 <code>fast_io::io</code> 执行。</p>

<h3 id="api-fmt-print"><code>fmt::print</code> / <code>printf</code> 及五种字符宽度变体（<code>w</code> / <code>u8</code> / <code>u16</code> / <code>u32</code>）</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 花括号语法 ({})：
template <basic_fixed_string format_literal, typename... Args>
inline constexpr void print(Args &&...arguments);
// 以及 wprint, u8print, u16print, u32print

// 百分号语法 (%)：
template <basic_fixed_string format_literal, typename... Args>
inline constexpr void printf(Args &&...arguments);
// 以及 wprintf, u8printf, u16printf, u32printf
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::fmt</code>。源码：<a class="src" data-src="include/fast_io_format/print.h" data-line="605">fast_io_format/print.h</a>（L605–684）。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>format_literal</td><td><code>basic_fixed_string</code>（NTTP）</td><td>编译期格式字面量。花括号语法使用 <code>{}</code>/<code>{:spec}</code>；百分号语法使用 <code>%d</code>/<code>%s</code>/<code>%#x</code> 等。</td><td>字符类型须与函数前缀一致（如 <code>u8print&lt;u8"..."&gt;</code>）。不设 <code>fmt::println</code>，换行请直接写入字面量 <code>\n</code>。</td></tr>
      <tr><td>arguments...</td><td><code>Args&amp;&amp;...</code></td><td>可选的首个显式输出流（字符类型须匹配 <code>format_literal</code>），随后是占位符引用的参数。</td><td>省略流时，<code>print</code>/<code>printf</code> 路由至 <code>c_stdout()</code>，<code>w*</code> 路由至 <code>wc_stdout()</code>，<code>u8*</code> 路由至 <code>u8c_stdout()</code>；<code>u16</code>/<code>u32</code> 必须提供显式匹配流。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>同步返回 <code>void</code>；若含 <code>mnp::async</code> 则返回 <code>fast_io::async::task&lt;void&gt;</code>（<a class="src" data-src="include/fast_io_format/async_print.h" data-line="440">async_print.h</a>）。</div>
  <div class="throws"><strong>异常：</strong>底层 I/O 失败时抛出异常；格式语法或参数数量错误在编译期拒绝。</div>
</div>
</div>

<h3 id="api-fmt-srp"><code>fmt::pprint</code> / <code>pprintf</code> 与 <code>fmt::rprint</code> / <code>rprintf</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <basic_fixed_string format_literal, typename dev_type, fast_io::positioned_coordinate pos_type, typename... Args>
inline constexpr fast_io::intfpos_t pprint(dev_type &&dev, pos_type pos, Args &&...arguments);
template <basic_fixed_string format_literal, typename dev_type, typename off_type, typename anchor_type, typename... Args>
    requires(fast_io::positioned_seekdir_anchor<off_type, anchor_type>)
inline constexpr fast_io::intfpos_t pprint(dev_type &&dev, off_type off, anchor_type sdir, Args &&...arguments);
// + wpprint, u8pprint, u16pprint, u32pprint, pprintf, wpprintf, u8pprintf, u16pprintf, u32pprintf

template <basic_fixed_string format_literal, typename reg_type, fast_io::region_coordinate pos_type, typename... Args>
inline constexpr std::size_t rprint(reg_type &&reg, pos_type pos, Args &&...arguments);
template <basic_fixed_string format_literal, typename reg_type, typename off_type, typename anchor_type, typename... Args>
    requires(fast_io::region_seekdir_anchor<off_type, anchor_type>)
inline constexpr std::size_t rprint(reg_type &&reg, off_type off, anchor_type sdir, Args &&...arguments);
// + wrprint, u8rprint, u16rprint, u32rprint, rprintf, wrprintf, u8rprintf, u16rprintf, u32rprintf
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::fmt</code>。源码：<a class="src" data-src="include/fast_io_format/print.h" data-line="690">fast_io_format/print.h</a>（L690–908）。将格式组件直接降级至 <code>fast_io::io::pprint</code> 与 <code>fast_io::io::rprint</code>。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>format_literal</td><td><code>basic_fixed_string</code></td><td>匹配字符宽度的编译期格式模板。</td><td><code>%</code> 与 <code>{}</code> 语法共享相同的降级与边界检查机制。</td></tr>
      <tr><td>dev / reg</td><td><code>dev_type&amp;&amp;</code> / <code>reg_type&amp;&amp;</code></td><td>定位输出设备或区域输出设备。</td><td>可组合 <code>mnp::async</code> 或 <code>mnp::tx::*</code>。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> 或 <code>(Off, Anchor)</code></td><td>起始坐标：<code>P</code> 支持 <code>beg</code>/<code>cur</code>/<code>end</code>；<code>R</code> 仅支持 <code>beg</code>/<code>end</code>（<code>cur</code> 编译期拒绝）。</td><td>返回解析后写入结束的偏移量。</td></tr>
      <tr><td>arguments...</td><td><code>Args&amp;&amp;...</code></td><td>供替换字段消费的参数序列。</td><td>多余或缺失参数在编译期报错。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>intfpos_t</code>（<code>pprint</code>/<code>pprintf</code>）或 <code>std::size_t</code>（<code>rprint</code>/<code>rprintf</code>）；异步模式下返回 <code>async::task&lt;...&gt;</code>。</div>
  <div class="throws"><strong>异常：</strong>越界、负偏移或写入失败时抛出异常。</div>
</div>
</div>

<h3 id="deleted-array-overloads">已删除的运行时数组重载（<code>= delete</code>）</h3>
<div class="callout warn">
  <p class="callout-title">绝不静默退化为运行时格式串解析</p>
  <p>在 <a class="src" data-src="include/fast_io_format/print.h" data-line="917">fast_io_format/print.h</a>（L917–1045）中，所有将字符数组作为函数实参传入的写法——例如 <code>fmt::print("x={}", x)</code>、<code>fmt::printf(out, "%d", x)</code>、<code>fmt::pprint(dev, off, "{}", x)</code>、<code>fmt::rprint(reg, off, "{}", x)</code>（覆盖全部 5 种字符宽度）——均被显式标记为 <code>= delete</code>。请始终将格式串放在尖括号模板参数中：<code>fmt::print&lt;"x={}"&gt;(x)</code>。</p>
</div>

<h2 id="indicators">5. 配合 <code>mnp::async</code> 与 <code>mnp::parallel*</code> 的正交分派</h2>
<p>全部同步 <code>io::print</code> / <code>pprint</code> / <code>rprint</code> 重载均带有 <code>!has_async_intent && !has_parallel_intent</code> 约束。为端点或操作数包裹执行指示器后，无需更改函数名即可切换分派路径：</p>
<ul>
  <li><strong><code>mnp::async(ep)</code></strong>：分派至 <a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2241">async/operations.h</a>、<a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="3859">positioned_region.h</a> 或 <a class="src" data-src="include/fast_io_format/async_print.h" data-line="440">async_print.h</a>，返回 <code>fast_io::async::task&lt;R&gt;</code>（参见 <a href="#/sync-async">同步与异步指示器</a>）。</li>
  <li><strong><code>mnp::parallel(pool, ep)</code></strong>：借助两趟前缀和落位（two-pass prefix sum）将 <code>mnp::parallel_range</code> / <code>mnp::parallel_records</code> 的格式化任务拆分至工作线程池执行（<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="11310">parallel/impl.h</a>，参见 <a href="#/parallel">多线程指示器</a>）。</li>
  <li><strong><code>mnp::async</code> &times; <code>mnp::parallel</code></strong>：将多线程两趟格式化卸载到池上作为协程 <code>task</code> 异步执行（<a class="src" data-src="include/fast_io_hosted/async/parallel_coro.h" data-line="1754">parallel_coro.h</a>）。</li>
</ul>

<h2 id="examples">6. 编译并实测验证的示例</h2>
<p>使用 <code>g++ -std=c++26 -O2 -I include -pthread</code> 编译并运行：</p>
<script type="text/x-code" data-lang="cpp" data-title="print_verified.cc">
#include <array>
#include <cstdint>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_format/format.h>

int main()
{
    namespace io = fast_io::io;
    namespace mnp = fast_io::mnp;
    namespace fmt = fast_io::fmt;

    // 1. 流式 (S)：显式 obuffer_view + 默认 stdout
    char sbuf[64]{};
    fast_io::obuffer_view ob{sbuf, sbuf + sizeof(sbuf)};
    io::println(ob, "stream:", mnp::hexupper(255u));
    io::print("S=", std::string_view{sbuf, static_cast<std::size_t>(ob.curr_ptr - ob.begin_ptr)});

    // 2. 冷路径诊断错误输出 (perrln)
    io::perrln("diag:code=", 0);

    // 3. 定位 (P) 与区域 (R) 输出
    fast_io::native_file pfile{fast_io::io_temp};
    auto p_end = io::pprintln(pfile, 10, "P=", 42);
    std::array<char, 32> rbuf{};
    fast_io::oregion_view reg{rbuf.data(), rbuf.size()};
    auto r_end = io::rprint(reg, 4u, "R=", 99u);
    io::println("P_end=", p_end, " R_end=", r_end, " R_slice=", std::string_view{rbuf.data() + 4, r_end - 4});

    // 4. 编译期格式前端（花括号语法 & printf 语法 + u8print）
    fmt::print<"fmt:{} hex={:#x}\n">("ok", 42);
    fmt::printf<"printf:%s=%04d\n">("id", 7);
    std::array<char8_t, 32> u8buf{};
    fast_io::u8obuffer_view u8ob{u8buf.data(), u8buf.data() + u8buf.size()};
    fmt::u8print<u8"u8:{}">(u8ob, 2026);
    io::println("u8_len=", static_cast<std::size_t>(u8ob.curr_ptr - u8ob.begin_ptr));

    // 5. 编译期 Scatter 计划 (make_scatter_plan)
    constexpr auto plan = fast_io::make_scatter_plan<char>(
        mnp::scatter_literal<"plan[">, mnp::scatter_dynamic<0>, mnp::scatter_literal<"]\n">);
    char pbuf[32]{};
    fast_io::obuffer_view pob{pbuf, pbuf + sizeof(pbuf)};
    std::string_view dyn{"2026"};
    plan.print(pob, dyn);
    io::print(std::string_view{pbuf, static_cast<std::size_t>(pob.curr_ptr - pob.begin_ptr)});

    // 6. 异步与多线程指示器分派
    std::array<char, 32> abuf{};
    fast_io::oregion_view areg{abuf.data(), abuf.size()};
    auto a_end = io::rprint(mnp::async(areg), 0u, "async=", 123).get();
    fast_io::parallel::work_stealing_pool pool{2u};
    std::array<std::uint_least32_t, 4> items{10u, 20u, 30u, 40u};
    std::array<char, 64> parbuf{};
    fast_io::oregion_view parreg{parbuf.data(), parbuf.size()};
    auto par_end = io::rprint(mnp::parallel(pool, parreg), 0u,
        mnp::parallel_range(items, 8u, [](auto &sink, std::uint_least32_t v) {
            io::print(sink, v, ",");
        }));
    io::println("async_end=", a_end, " async_slice=", std::string_view{abuf.data(), a_end});
    io::println("par_end=", par_end, " par_slice=", std::string_view{parbuf.data(), par_end});
}
</script>
<script type="text/x-code" data-lang="text" data-title="实测输出 (stdout + stderr)">
S=stream:FF
diag:code=0
P_end=15 R_end=8 R_slice=R=99
fmt:ok hex=0x2a
printf:id=0007
u8_len=7
plan[2026]
async_end=9 async_slice=async=123
par_end=12 par_slice=10,20,30,40,
</script>
`
});
