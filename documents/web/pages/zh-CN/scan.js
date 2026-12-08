FIO.page('zh-CN', 'scan', {
  title: 'scan 与 parse_by_scan',
  lead: '覆盖流式 (S)、定位 (P) 与区域 (R) 三种访问语义的无格式串类型安全解析，配合不抛异常的终端连续区间解析器 io::parse_by_scan 与 Kleisli 语义组合子（mnp::scan_pack、mnp::scan_cond、mnp::io_null）。',
  badges: [
    { kind: 'info', text: '状态机 D → V_in*' },
    { kind: 'ok', text: '零拷贝连续区间快路径' }
  ],
  html: String.raw`
<div class="callout note"><strong>在业务代码中使用 fast_io？</strong>请先查阅用户指南：<a href="#/tut-input">用 io::scan 读取输入</a></div>
<h2 id="overview">1. 强类型输入解析 vs. 格式串扫描</h2>
<p>与输出格式化不同，扫描本质上是一个输入驱动的状态机：需要在缓冲区重填边界处暂停、窥探分隔符、动态分支并向调用方报告 EOF 或语法错误。因此 <code>fast_io</code> 刻意不提供任何运行时或编译期 <code>scanf</code> 格式串解析器，而是由目标类型或扫描操纵器直接实现编译期扫描定制点 CPO（<a class="src" data-src="include/fast_io_format/readme.md" data-line="166">fast_io_format/readme.md</a>、<a class="src" data-src="include/fast_io_core_impl/operations/scan_freestanding.h" data-line="1">scan_freestanding.h</a>）：</p>
<ul>
  <li><strong>流式 / 定位 / 区域入口（<code>io::scan</code>、<code>io::pscan</code>、<code>io::rscan</code>）</strong>：遇到 EOF、非法语法或数值溢出时抛出 <code>fast_io::error</code>（或在 Herbceptions 模式下抛出 <code>std::parse_errc</code>）；分别返回 <code>void</code> (S)、<code>intfpos_t</code> (P) 或 <code>std::size_t</code> (R)。</li>
  <li><strong>不抛异常的终端解析器（<code>io::parse_by_scan</code>）</strong>：在完整连续内存区间 <code>[first, last)</code> 上解析，直接返回包含最新游标与 <code>fast_io::parse_code</code> 的 <code>fast_io::parse_result&lt;char_type const *&gt;</code>。</li>
</ul>

<h2 id="stream-spr-scan">2. 流式、定位与区域扫描（<code>io::scan</code>、<code>pscan</code>、<code>rscan</code>）</h2>

<h3 id="api-scan"><code>io::scan</code>（流式 <code>S</code>）</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename input, typename... Args>
    requires(!marked_device<input> && !contains_annotation<input>() &&
             (!annotated_operand<Args> && ...) &&
             !has_async_intent<input, Args...> && !has_parallel_intent<input, Args...>)
inline constexpr void scan(input &&in, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::io</code>。源码：<a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="792">io.h</a>（L792–845）及 <a class="src" data-src="include/fast_io_core_impl/operations/scan_freestanding.h" data-line="2796">scan_freestanding.h</a>（<code>operations::scan_explicit</code>）。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>in</td><td><code>input&amp;&amp;</code></td><td>若满足 <code>has_input_or_io_stream_ref_define&lt;remove_reference_t&lt;input&gt;&amp;&gt;</code>，则为显式输入流（如 <code>ibuf_file</code>、<code>ibuffer_view</code>、<code>c_stdin()</code>）；否则在宿主环境下作为从 <code>c_stdin()</code> 读取的首个目标。</td><td>独立（freestanding）环境必须传入显式输入设备（否则 <code>static_assert</code>）。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>可变左值目标或扫描代理操纵器（如 <code>mnp::hex_get(x)</code>、<code>mnp::line_get(s)</code>、<code>mnp::scan_pack(...)</code>、<code>mnp::scan_cond(...)</code>）。普通算术目标须为非常量左值。</td><td>缓冲流上的多整数参数包可进入寄存器游标 / 常驻窗口快路径（<a class="src" data-src="include/fast_io_core_impl/operations/semantic_composition.h" data-line="80">semantic_composition.h</a>）。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>同步调用返回 <code>void</code>（与 C <code>scanf</code> 不同，错误绝不会被静默忽略）。附带 <code>mnp::async</code> 时返回 <code>fast_io::async::task&lt;void&gt;</code>（<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2265">operations.h</a>）。</div>
  <div class="throws"><strong>异常：</strong>失败时抛出匹配 <code>parse_code::end_of_file</code> / <code>invalid</code> / <code>overflow</code> 的 <code>fast_io::error</code>（或 Herbceptions <code>std::parse_errc</code>）。失败前已完成扫描的字段保留其值。</div>
</div>
</div>

<h3 id="api-pscan-rscan"><code>io::pscan</code>（定位 <code>P</code>）与 <code>io::rscan</code>（区域 <code>R</code>）</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral DefaultChar = char, typename Dev, fast_io::positioned_coordinate Pos, typename... Args>
    requires(sync_only_intent<Dev, Args...> && sync_pscan_endpoint<Dev>)
inline fast_io::intfpos_t pscan(Dev &&dev, Pos pos, Args &&...args);

template <std::integral DefaultChar = char, typename Dev,
          typename Off, typename Anchor, typename... Args>
    requires(sync_only_intent<Dev, Args...> && sync_pscan_endpoint<Dev> &&
             fast_io::positioned_seekdir_anchor<Off, Anchor>)
inline fast_io::intfpos_t pscan(Dev &&dev, Off off, Anchor sdir, Args &&...args);

template <std::integral DefaultChar = char, sync_only_reg_in Reg, fast_io::region_coordinate Pos, typename... Args>
    requires(sync_only_intent<Args...>)
inline constexpr std::size_t rscan(Reg &&reg, Pos pos, Args &&...args);

template <std::integral DefaultChar = char, sync_only_reg_in Reg,
          typename Off, typename Anchor, typename... Args>
    requires(sync_only_intent<Args...> &&
             fast_io::region_seekdir_anchor<Off, Anchor>)
inline constexpr std::size_t rscan(Reg &&reg, Off off, Anchor sdir, Args &&...args);
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::io</code>。源码：<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="4523">region/impl.h</a>（<code>pscan</code> 位于 L4523，<code>rscan</code> 位于 L5416）。<code>rscan</code> 对无符号整数参数包还启用了 8 字节 SWAR 十进制加速路径。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>DefaultChar</td><td><code>std::integral</code></td><td>从字节级 <code>P</code>/<code>R</code> 端点读取并解析时的字符编码单元类型。</td><td>默认为 <code>char</code>；转码器端点采用其 <code>input_char_type</code>。</td></tr>
      <tr><td>dev / reg</td><td><code>Dev&amp;&amp;</code> / <code>Reg&amp;&amp;</code></td><td>定位输入设备（<code>positioned_byte_input_device</code> / 转码器）或有界区域（<code>region_input_device</code> / <code>iregion_view</code>）。</td><td>支持 <code>mnp::async</code> 与 <code>mnp::parallel*</code> 装饰器。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> 或 <code>(Off, Anchor)</code></td><td>起始坐标：<code>P</code> 支持 <code>beg</code>/<code>cur</code>/<code>end</code>（解析后 &ge; 0）；<code>R</code> 仅支持 <code>beg</code>/<code>end</code>（解析后 &le; <code>region_size_define(reg)</code>，<code>cur</code> 禁编）。</td><td>不改动任何底层文件游标。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>自解析坐标起按顺序解析的可变目标或操纵器。</td><td>当区域存在后缀填充字节（padding &gt; 0）时，<code>rscan</code> 会通过 <code>basic_padded_ibuffer_view</code> 启用 SIMD 越界安全快路径。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>紧邻最后一个已消耗字节之后的新偏移量（<code>pscan</code> 返回 <code>intfpos_t</code>，<code>rscan</code> 返回 <code>std::size_t</code>），<code>mnp::async</code> 下返回 <code>async::task&lt;...&gt;</code>。</div>
  <div class="throws"><strong>异常：</strong>解析坐标无效、区域越界、EOF、语法错误或读取失败时抛出异常。</div>
</div>
</div>

<h3 id="char-widths">五种字符宽度（<code>char</code>、<code>wchar_t</code>、<code>char8_t</code>、<code>char16_t</code>、<code>char32_t</code>）</h3>
<div class="callout note">
  <p class="callout-title">为何不另设 <code>wscan</code> / <code>u8scan</code> / <code>u16scan</code> / <code>u32scan</code> 函数名</p>
  <p>与 <code>fast_io::fmt::wprint</code> 或 <code>io::wto</code> 不同，<code>fast_io::io::scan</code> 在所有五种字符宽度下统一共享同一个名字：它直接从显式输入流的 <code>input_char_type</code> 推导字符域——例如 <code>wibuf_file</code> / <code>wc_stdin()</code>（<code>wchar_t</code>）、<code>u8ibuf_file</code> / <code>u8c_stdin()</code>（<code>char8_t</code>）、<code>u16ibuf_file</code>（<code>char16_t</code>）、<code>u32ibuf_file</code>（<code>char32_t</code>）或 <code>basic_ibuffer_view&lt;Char&gt;</code>。字节级 <code>P</code>/<code>R</code> 设备可使用 <code>io::pscan&lt;Char&gt;</code> / <code>io::rscan&lt;Char&gt;</code>，而连续内存指针区间可使用自动推导字符宽度的 <code>io::parse_by_scan(Char const *first, Char const *last, ...)</code>。</p>
</div>

<h2 id="parse-by-scan">3. 不抛异常的终端解析：<code>io::parse_by_scan</code>、<code>parse_result</code>、<code>parse_code</code></h2>

<h3 id="api-parse-by-scan"><code>io::parse_by_scan</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type, typename T>
[[nodiscard("NEVER discard return pointer and parse code from parse_by_scan")]]
inline constexpr fast_io::parse_result<char_type const *>
parse_by_scan(char_type const *first, char_type const *last, T &&t);
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::io</code>（通过 <code>inline namespace io</code> 导出）。源码：<a class="src" data-src="include/fast_io_core_impl/pr_rsv.h" data-line="421">pr_rsv.h</a>（L412–454）。在完整连续内存区间 <code>[first, last)</code> 上解析单个目标或语义扫描目标树，解析失败时不抛出异常。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>char_type</td><td><code>std::integral</code></td><td>从指针实参推导的编码单元类型（<code>char</code>、<code>wchar_t</code>、<code>char8_t</code>、<code>char16_t</code>、<code>char32_t</code>）。</td><td>自动推导。</td></tr>
      <tr><td>first, last</td><td><code>char_type const*</code></td><td>表示完整终端输入的半开连续区间 <code>[first, last)</code>（<code>{nullptr, nullptr}</code> 作为空输入同样合法）。</td><td>抵达 <code>last</code> 时直接触发终端 EOF 语义。</td></tr>
      <tr><td>t</td><td><code>T&amp;&amp;</code></td><td>单个可扫描目标/代理（经 <code>io_scan_forward&lt;char_type&gt;(io_scan_alias(t))</code> 归一化）或复合语义节点（<code>mnp::scan_pack</code>、<code>mnp::scan_cond</code>、<code>mnp::io_null</code>）。</td><td>按能力优先级分派：<code>precise_reserve_scannable</code> &rarr; <code>contiguous_scannable</code> &rarr; <code>context_scannable</code>（+ EOF）。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>带有 <code>[[nodiscard]]</code> 标注的 <code>fast_io::parse_result&lt;char_type const *&gt;</code>（包含 <code>{iter, code}</code>）；读取 <code>t</code> 前务必检查 <code>code</code>。</div>
  <div class="throws"><strong>异常：</strong>EOF、非法格式或溢出均通过 <code>parse_code</code> 返回而不抛异常；仅在用户目标构造或分配器本身抛异常时传播。</div>
</div>
</div>

<h3 id="api-parse-types"><code>parse_code</code>、<code>parse_result&lt;Iter&gt;</code> 与错误等价匹配</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
enum class parse_code : char unsigned
{
    ok = 0,
    end_of_file = 1,
    partial = 2,
    invalid = 3,
    overflow = 4
};

template <typename Iter>
struct parse_result
{
    using iterator = Iter;
    iterator iter;
    parse_code code;
};
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io</code>。源码：<a class="src" data-src="include/fast_io_core_impl/concepts/parse_code.h" data-line="16">concepts/parse_code.h</a>（L16–31）与 <a class="src" data-src="include/fast_io_core_impl/parse_code.h" data-line="88">parse_code.h</a>（L88–159）。<code>parse_code</code> 本身可直接由 <code>io::println</code> 打印，并支持与捕获的 <code>fast_io::error</code> 直接比较（<code>e == fast_io::parse_code::end_of_file</code>）。</p>
  <table class="params">
    <thead><tr><th>枚举 / 成员</th><th>值 / 类型</th><th>含义与契约</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>ok</code></td><td><code>0</code></td><td>解析成功；<code>iter</code> 指向最后一个已消耗字符的下一位置。</td><td>目标对象已写入解码结果。</td></tr>
      <tr><td><code>end_of_file</code></td><td><code>1</code></td><td>在所需字段尚未开始或仅有前导空白时即耗尽输入。</td><td><code>parse_by_scan</code> 直接返回该状态码；<code>io::scan</code> 转为抛出异常。</td></tr>
      <tr><td><code>partial</code></td><td><code>2</code></td><td>流缓冲区切片在令牌中途结束，调度器将重填缓冲区并携带上下文状态继续。</td><td><code>parse_by_scan</code> 绝不会向外返回 <code>partial</code>（会直接调用 <code>scan_context_eof_define</code> 结算）。</td></tr>
      <tr><td><code>invalid</code></td><td><code>3</code></td><td>输入不符合词法（如期望数字却遇到字母或非法 UTF 序列）。</td><td><code>iter</code> 指示出错字符或失败位置。</td></tr>
      <tr><td><code>overflow</code></td><td><code>4</code></td><td>词法合法但数值超出目标类型 <code>T</code> 的表示范围。</td><td>溢出时目标值未定义，除非扫描器显式承诺不修改目标。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>parse_result&lt;Iter&gt;</code> 支持 C++ 结构化绑定：<code>auto [pos, code] = io::parse_by_scan(...);</code>。</div>
  <div class="throws"><strong>异常：</strong>平凡枚举与聚合结构，绝不抛异常。</div>
</div>
</div>

<h2 id="scanner-protocols">4. 扫描器 CPO 协议（<code>precise_reserve</code>、<code>scan_contiguous</code>、<code>context</code>）</h2>
<p>若要让自定义类型同时接入 <code>io::scan</code>、<code>pscan</code>、<code>rscan</code>、<code>parse_by_scan</code> 与 <code>io::to</code>，可在类型所属命名空间实现 <a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="131">operation.h</a> 中的以下 ADL 定制点之一：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>概念</th><th>所需 ADL CPO（tag = <code>io_reserve_type&lt;Char, T&gt;</code>）</th><th>返回类型与职责</th></tr></thead>
  <tbody>
    <tr>
      <td><code>precise_reserve_scannable</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="3996">L3996</a>)</td>
      <td><code>scan_precise_reserve_size(tag)</code><br><code>scan_precise_reserve_define(tag, Char const *first, T &amp;t)</code></td>
      <td>返回定长码元数 <code>N</code>；扫描函数返回 <code>parse_code</code> 或 <code>void</code>（适合定长二进制或固定记录字段）。</td>
    </tr>
    <tr>
      <td><code>contiguous_scannable</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="131">L131</a>)</td>
      <td><code>scan_contiguous_define(tag, Char const *first, Char const *last, T &amp;t)</code></td>
      <td>返回 <code>parse_result&lt;Char const *&gt;</code>，供 <code>parse_by_scan</code>、<code>rscan</code> 与终端 <code>ibuffer_view</code> 走零状态机快路径。</td>
    </tr>
    <tr>
      <td><code>terminal_contiguous_padding_scannable</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="215">L215</a>)</td>
      <td><code>scan_contiguous_padding_define(tag, Char const *first, Char const *last, size_t pad, T &amp;t)</code></td>
      <td>返回 <code>parse_result&lt;Char const *&gt;</code>；允许在保证语义掩码隔离的前提下安全向 <code>[last, last + pad)</code> 执行 SIMD 宽读。</td>
    </tr>
    <tr>
      <td><code>context_scannable</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="340">L340</a>)</td>
      <td><code>scan_context_type(tag)</code> &rarr; <code>io_type&lt;State&gt;</code><br><code>scan_context_define(tag, State &amp;, Char const *first, Char const *last, T &amp;t)</code><br><code>scan_context_eof_define(tag, State &amp;, T &amp;t)</code></td>
      <td>处理文件/管道/套接字跨重填边界的不完整令牌；切片时返回 <code>parse_result</code>，EOF 结算时返回 <code>parse_code</code>。</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="semantic-composition">5. 语义组合：<code>mnp::scan_pack</code>、<code>mnp::scan_cond</code>、<code>mnp::io_null</code></h2>
<p>在 <a class="src" data-src="include/fast_io_core_impl/operations/semantic_composition.h" data-line="39">semantic_composition.h</a>（Theorem 3）中，<code>(ScanTargets, mnp::scan_pack, mnp::io_null)</code> 构成了基于 <code>parse_result</code> 的严格 Kleisli 幺半群，而 <code>mnp::scan_cond</code> 将运行时条件分支分配到子目标树上——这套代数在 <code>io::scan</code>、<code>io::parse_by_scan</code> 与 <code>io::inplace_to</code> 中行为完全一致。</p>

<h3 id="api-scan-pack-cond"><code>mnp::scan_pack</code>、<code>mnp::scan_cond</code> 与 <code>mnp::io_null</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
inline constexpr io_null_t io_null{};

template <typename... Args>
inline constexpr auto scan_pack(Args &&...args) noexcept(...);

template <typename T1, typename T2>
inline constexpr auto scan_cond(bool pred, T1 &&t1, T2 &&t2) noexcept(...);

template <typename T1>
inline constexpr auto scan_cond(bool pred, T1 &&t1) noexcept(...);
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::manipulators</code>（<code>fast_io::mnp</code>；<code>io_null</code> 亦位于 <code>fast_io</code>）。源码：<a class="src" data-src="include/fast_io_core_impl/manipulators/pack.h" data-line="311">pack.h</a>（L311）、<a class="src" data-src="include/fast_io_core_impl/manipulators/cond.h" data-line="246">cond.h</a>（L246–269）、<a class="src" data-src="include/fast_io_core_impl/operations/semantic_composition.h" data-line="168">semantic_composition.h</a>（L168）。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>args...</td><td><code>scan_pack_alias_storable</code></td><td>零个或多个扫描目标（左值以可变引用保留）或右值扫描代理（<code>mnp::hex_get(x)</code>、嵌套 <code>scan_pack</code>/<code>scan_cond</code>、<code>mnp::io_null</code>）。</td><td>在 <code>parse_by_scan</code> 中遇到首个非 <code>ok</code> 子节点即短路停止，并返回该精确游标 <code>{curr, code}</code>。</td></tr>
      <tr><td>pred</td><td><code>bool</code></td><td>运行时谓词，在 <code>t1</code>（<code>true</code>）与 <code>t2</code> 或 <code>io_null</code>（<code>false</code>）之间选择分支。</td><td>未选中的分支消耗 0 字节且绝不触碰其目标对象。</td></tr>
      <tr><td>t1, t2</td><td><code>scan_pack_alias_storable</code></td><td>分别对应 <code>true</code> 与 <code>false</code> 分支的扫描目标或复合目标树。</td><td>双参数 <code>scan_cond(pred, t1)</code> 自动以 <code>mnp::io_null</code> 作为 <code>false</code> 分支（幺半群单位元 <code>{curr, parse_code::ok}</code>）。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>scan_pack_t&lt;...&gt;</code> 或 <code>scan_condition&lt;...&gt;</code> 语义目标节点。</div>
  <div class="throws"><strong>异常：</strong>当代理可无异常存储时构造为 <code>noexcept</code>；解析期错误遵循外层 <code>scan</code> 或 <code>parse_by_scan</code> 规则。</div>
</div>
</div>

<h2 id="indicators">6. 异步与多线程分派（<code>mnp::async</code>、<code>mnp::parallel*</code>）</h2>
<ul>
  <li><strong><code>mnp::async(in)</code></strong>：将 <code>io::scan</code>、<code>io::pscan</code> 与 <code>io::rscan</code> 提升为可等待协程任务（<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2265">async/operations.h</a>、<a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="3884">positioned_region.h</a>）。异步扫描不存在布尔返回模式：EOF 与解析错误通过 <code>co_await</code> 或 <code>.get()</code> 传播。</li>
  <li><strong><code>mnp::parallel(pool, ep)</code></strong>：配合 <code>mnp::parallel_lines</code> 等描述符在工作线程池中并行解析分片行（<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="11350">parallel/impl.h</a>），或与 <code>mnp::async</code> 正交组合（<a class="src" data-src="include/fast_io_hosted/async/parallel_coro.h" data-line="1776">parallel_coro.h</a>）。</li>
</ul>

<h2 id="examples">7. 编译并实测验证的示例</h2>
<p>参考仓库自带示例 <a class="src" data-src="examples/0032.parse_by_scan/parse_by_scan.cc" data-line="1">examples/0032.parse_by_scan/parse_by_scan.cc</a>，以下完整 S/P/R 与语义组合程序已通过 <code>g++ -std=c++26 -O2 -I include -pthread</code> 实测验证：</p>
<script type="text/x-code" data-lang="cpp" data-title="scan_verified.cc">
#include <array>
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

int main()
{
    namespace io = fast_io::io;
    namespace mnp = fast_io::mnp;

    // 1. 流式 (S) 扫描：ibuffer_view 与 u8ibuffer_view（从流推导 char8_t）
    char const sdata[]{"42 3.5 hello\n"};
    fast_io::ibuffer_view iv{sdata, sdata + sizeof(sdata) - 1};
    int i{};
    double d{};
    std::string word;
    io::scan(iv, i, d, word);
    io::println("S: i=", i, " d=", d, " word=", word);

    // 流式扫描的 EOF 异常处理
    bool caught_eof{};
    try
    {
        int extra{};
        io::scan(iv, extra);
    }
    catch (fast_io::error e)
    {
        caught_eof = (e == fast_io::parse_code::end_of_file);
        io::println("EOF_error_caught=", caught_eof, " code_eq_eof=", (e == fast_io::parse_code::end_of_file));
    }

    // u8 流式扫描
    char8_t const u8data[]{u8"128"};
    fast_io::u8ibuffer_view u8iv{u8data, u8data + sizeof(u8data) - 1};
    std::uint_least32_t u8v{};
    io::scan(u8iv, u8v);
    io::println("u8_scan=", u8v);

    // 2. 定位 (P) 与区域 (R) 扫描
    fast_io::native_file pfile{fast_io::io_temp};
    (void)io::pprintln(pfile, 8, "777 888");
    std::uint_least32_t pa{}, pb{};
    auto pend = io::pscan(pfile, 8, pa, pb);
    std::array<char, 16> rbuf{"  901 902"};
    fast_io::iregion_view ireg{rbuf.data(), 9};
    std::uint_least32_t ra{}, rb{};
    auto rend = io::rscan(ireg, 0u, ra, rb);
    io::println("P: pend=", pend, " ", pa, ",", pb, " | R: rend=", rend, " ", ra, ",", rb);

    // 3. 不抛异常的终端区间 parse_by_scan + parse_result + parse_code
    constexpr char8_t const raw[]{u8"412741298414 next"};
    std::uint_least64_t val{};
    auto [ptr, code] = io::parse_by_scan(raw, raw + sizeof(raw) - 1, val);
    io::println("parse_by_scan: val=", val, " code=", code, " consumed=", ptr - raw);

    // 4. 语义扫描组合：mnp::scan_pack + mnp::scan_cond + mnp::io_null
    constexpr char const sem_buf[]{"100 200"};
    int s1{}, s2{}, s3{99};
    bool has_second = true;
    auto [sp, sc] = io::parse_by_scan(
        sem_buf, sem_buf + sizeof(sem_buf) - 1,
        mnp::scan_pack(s1, mnp::scan_cond(has_second, s2, mnp::io_null), mnp::scan_cond(false, s3)));
    io::println("semantic: s1=", s1, " s2=", s2, " s3=", s3, " code=", sc, " consumed=", sp - sem_buf);
}
</script>
<script type="text/x-code" data-lang="text" data-title="实测输出">
S: i=42 d=3.5 word=hello
EOF_error_caught=1 code_eq_eof=1
u8_scan=128
P: pend=15 777,888 | R: rend=9 901,902
parse_by_scan: val=412741298414 code=ok consumed=12
semantic: s1=100 s2=200 s3=99 code=ok consumed=7
</script>
`
});
