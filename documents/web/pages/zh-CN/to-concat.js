FIO.page('zh-CN', 'to-concat', {
  title: 'to / inplace_to / concat',
  lead: '无需 S/P/R 设备端点的纯值域变换 (V_out* → V_in / V_str)：用 io::to 构造目标值，用 io::inplace_to 复用已有目标缓冲，并用 concat_std 与 concat_fast_io（及编译期 fast_io::fmt 前端）无歧义地物化完整字符串。',
  badges: [
    { kind: 'info', text: '纯值域态射 V_out* → V_in' },
    { kind: 'ok', text: '支持 constexpr 与精确预留' }
  ],
  html: String.raw`
<div class="callout note"><strong>在业务代码中使用 fast_io？</strong>请先查阅用户指南：<a href="#/tut-strings">字符串拼接与文本转换</a></div>
<h2 id="overview">1. 纯值域态射：<code>to</code> 与 <code>concat</code></h2>
<p>与 <code>print</code> 和 <code>scan</code> 不同，<code>to</code> 与 <code>concat</code> 均不接收流式/定位/区域设备端点，而是在内存中直接将可打印生产者（<code>V_out(Char)</code>）与目标消费者组合（<a class="src" data-src="include/fast_io_core_impl/to.h" data-line="1">to.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/semantic_composition.h" data-line="36">semantic_composition.h</a>）：</p>
<ul>
  <li><strong><code>io::to&lt;T&gt;</code> 与 <code>io::inplace_to</code></strong>：将源片段格式化为有界字符序列，再按 <code>T</code> 的扫描协议解析出目标值（例如整数解析、<code>mnp::hex_get</code> 或字符串按空白切分的单个词法令牌）。</li>
  <li><strong><code>fast_io::concat_std</code> 与 <code>fast_io::concat_fast_io</code></strong>：通过 <code>strlike</code> 协议（<a class="src" data-src="include/fast_io_core_impl/concepts/strlike.h" data-line="101">strlike.h</a>）把<em>完整</em>输出序列（保留全部空格与换行）直接物化进 <code>std::basic_string&lt;Char&gt;</code> 或 <code>fast_io::basic_string&lt;Char&gt;</code>。</li>
</ul>

<div class="callout warn">
  <p class="callout-title">关键区别：<code>io::to&lt;std::string&gt;</code> vs. <code>fast_io::concat_std</code></p>
  <p>由于 <code>io::to&lt;std::string&gt;("port=", 8080, " ok=", true)</code> 会把拼接字符交给 <code>std::string</code> 的默认扫描器，扫描会在首个 C 空白字符处停止，只得到 <code>"port=8080"</code>！若希望保留空格进行完整字符串拼接，请务必使用 <code>fast_io::concat_std(...)</code> 或 <code>fast_io::concat_fast_io(...)</code>（见第 6 节实测输出）。</p>
</div>

<h2 id="to-api">2. 值构造与原地覆写：<code>io::to</code> 与 <code>io::inplace_to</code></h2>

<h3 id="api-to"><code>io::to</code>、<code>basic_to</code>、<code>wto</code>、<code>u8to</code>、<code>u16to</code>、<code>u32to</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type, typename T, typename... Args>
    requires(!annotated_operand<Args> && ...)
inline constexpr T basic_to(Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <typename T, typename... Args> [[nodiscard]] inline constexpr T to(Args &&...args);
template <typename T, typename... Args> [[nodiscard]] inline constexpr T wto(Args &&...args);
template <typename T, typename... Args> [[nodiscard]] inline constexpr T u8to(Args &&...args);
template <typename T, typename... Args> [[nodiscard]] inline constexpr T u16to(Args &&...args);
template <typename T, typename... Args> [[nodiscard]] inline constexpr T u32to(Args &&...args);
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::io</code>（并在 <code>fast_io</code> 中再导出）。源码：<a class="src" data-src="include/fast_io_core_impl/to.h" data-line="2837">to.h</a>（L2837–2912）与 <a class="src" data-src="share/fast_io/fast_io_inc/io.inc" data-line="16">io.inc</a>。全面支持 <code>constexpr</code> 编译期求值。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>char_type</td><td><code>std::integral</code></td><td><code>basic_to</code> 的中间字符域；各别名对应固定宽度：<code>to</code>=<code>char</code>，<code>wto</code>=<code>wchar_t</code>，<code>u8to</code>=<code>char8_t</code>，<code>u16to</code>=<code>char16_t</code>，<code>u32to</code>=<code>char32_t</code>。</td><td><code>basic_to</code> 须显式指定。</td></tr>
      <tr><td>T</td><td><code>convertible_to&lt;char_type, T, Args...&gt;</code></td><td>构造并返回的目标类型。空参数包时直接返回默认构造的 <code>T()</code>。</td><td>标量目标在扫描前先值初始化。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>零个或多个可打印值/操纵器（如 <code>mnp::left</code>、<code>mnp::hex</code>、语义 <code>pack</code>/<code>cond</code>/<code>io_null</code>）。禁止原始指针等类型会触发 <code>static_assert</code>。</td><td>按从左到右拼接为逻辑输入 <em>S<sub>1</sub> &middot; &hellip; &middot; S<sub>k</sub></em>，末尾触发终端 EOF。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>新构造的 <code>T</code> 对象（<code>to</code>/<code>wto</code>/<code>u8to</code>/<code>u16to</code>/<code>u32to</code> 均带 <code>[[nodiscard]]</code>）。</div>
  <div class="throws"><strong>异常：</strong>解析 <code>T</code> 失败时抛出 <code>fast_io::error</code>（<code>parse_code::end_of_file</code> / <code>invalid</code> / <code>overflow</code>）或 <code>std::parse_errc</code>。</div>
</div>
</div>

<h3 id="api-inplace-to"><code>io::inplace_to</code>、<code>basic_inplace_to</code>、<code>winplace_to</code>、<code>u8inplace_to</code>、<code>u16inplace_to</code>、<code>u32inplace_to</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type, typename T, typename... Args>
    requires(!annotated_operand<T>) && (!annotated_operand<Args> && ...)
inline constexpr void basic_inplace_to(T &&t, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <typename T, typename... Args> inline constexpr void inplace_to(T &&t, Args &&...args);
template <typename T, typename... Args> inline constexpr void winplace_to(T &&t, Args &&...args);
template <typename T, typename... Args> inline constexpr void u8inplace_to(T &&t, Args &&...args);
template <typename T, typename... Args> inline constexpr void u16inplace_to(T &&t, Args &&...args);
template <typename T, typename... Args> inline constexpr void u32inplace_to(T &&t, Args &&...args);
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::io</code>。源码：<a class="src" data-src="include/fast_io_core_impl/to.h" data-line="2559">to.h</a>（L2559–2633）。将可打印实参直接转换并写入已存在的扫描目标（例如复用字符串容量或经由 <code>mnp::hex_get(x)</code> 写入）。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>char_type</td><td><code>std::integral</code></td><td><code>basic_inplace_to</code> 的中间字符域；前缀版分别固定为 <code>char</code>/<code>w</code>/<code>u8</code>/<code>u16</code>/<code>u32</code>。</td><td>所有源实参须在对应字符域可打印。</td></tr>
      <tr><td>t</td><td><code>T&amp;&amp;</code></td><td>既有的可变扫描目标（如 <code>std::string&amp;</code>、<code>int&amp;</code>）或右值扫描代理（<code>mnp::hex_get(x)</code>、<code>mnp::scan_pack(...)</code>）。</td><td>会覆写目标现有内容而非向末尾追加。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>构成待解析输入文本的可打印实参序列。</td><td>当源证明不含空白且目标允许直接构造时，走单趟零扫描快路径。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>void</code>。</div>
  <div class="throws"><strong>异常：</strong>扫描或目标内存分配失败时抛出异常。</div>
</div>
</div>

<h2 id="concat-api">3. 字符串物化：<code>concat_std</code> 与 <code>concat_fast_io</code></h2>

<h3 id="api-concat-std"><code>fast_io::concat_std</code>（<code>w</code> / <code>u8</code> / <code>u16</code> / <code>u32</code> 与 <code>concatln_std</code>）</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename... Args> [[nodiscard]] inline constexpr auto concat_std(Args &&...args);
template <typename... Args> [[nodiscard]] inline constexpr auto wconcat_std(Args &&...args);
template <typename... Args> [[nodiscard]] inline constexpr auto u8concat_std(Args &&...args);
template <typename... Args> [[nodiscard]] inline constexpr auto u16concat_std(Args &&...args);
template <typename... Args> [[nodiscard]] inline constexpr auto u32concat_std(Args &&...args);

// 行尾追加 '\n' 的变体：
template <typename... Args> [[nodiscard]] inline constexpr auto concatln_std(Args &&...args);
// 以及 wconcatln_std, u8concatln_std, u16concatln_std, u32concatln_std
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io</code>。源码：<a class="src" data-src="include/fast_io_unit/string_impl/concat_std.h" data-line="12">string_impl/concat_std.h</a>（L12–158）。将所有实参格式化并物化为标准字符串 <code>std::basic_string&lt;Char&gt;</code>（<code>std::string</code>、<code>std::wstring</code>、<code>std::u8string</code>、<code>std::u16string</code>、<code>std::u32string</code>）。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>零个或多个匹配字符域的可打印值或操纵器。</td><td>一次性计算总容量上限并直接写入目标 SSO 或堆缓冲区（通过 <code>strlike</code>）。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>包含完整格式化文本的 <code>std::basic_string&lt;Char&gt;</code>（支持 C++20 <code>constexpr</code>）。</div>
  <div class="throws"><strong>异常：</strong>内存分配或打印定制点失败时抛出异常（Herbceptions 下附带精确 <code>throws(...)</code>）。</div>
</div>
</div>

<h3 id="api-concat-fast-io"><code>fast_io::concat_fast_io</code>、<code>basic_concat_fast_io</code> 与 <code>tlc</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type, typename... Args>
constexpr inline auto basic_concat_fast_io(Args &&...args);

template <typename... Args> constexpr inline auto concat_fast_io(Args &&...args);
template <typename... Args> constexpr inline auto wconcat_fast_io(Args &&...args);
template <typename... Args> constexpr inline auto u8concat_fast_io(Args &&...args);
template <typename... Args> constexpr inline auto u16concat_fast_io(Args &&...args);
template <typename... Args> constexpr inline auto u32concat_fast_io(Args &&...args);
// + concatln_fast_io, wconcatln_fast_io, u8concatln_fast_io, u16concatln_fast_io, u32concatln_fast_io
// + fast_io::tlc::{basic_concat_fast_io_tlc, concat_fast_io_tlc, ...}
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io</code>（以及线程局部分配器版本 <code>fast_io::tlc</code>）。头文件：<code>&lt;fast_io_dsal/string.h&gt;</code>（<a class="src" data-src="include/fast_io_dsal/string.h" data-line="78">fast_io_dsal/string.h</a>，L78–256）。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>char_type</td><td><code>std::integral</code></td><td><code>basic_concat_fast_io</code> / <code>basic_concat_fast_io_tlc</code> 的目标字符类型。</td><td>便捷别名通过 <code>w</code>/<code>u8</code>/<code>u16</code>/<code>u32</code> 前缀固定。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>对应字符域中的可打印参数包。</td><td>不依赖 <code>&lt;string&gt;</code>，直接利用 <code>fast_io::basic_string</code> 可写 put 区，无 <code>std::string</code> 过度零初始化开销。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>fast_io::basic_string&lt;Char&gt;</code>（<code>fast_io::string</code> / <code>wstring</code> / <code>u8string</code> / <code>u16string</code> / <code>u32string</code>），或 <code>*_tlc</code> 对应的 <code>fast_io::tlc::basic_string&lt;Char&gt;</code>。</div>
  <div class="throws"><strong>Throws / 异常：</strong>内存分配或格式化异常。</div>
</div>
</div>

<h3 id="deprecated-concat">为何 <code>fast_io::concat</code> 已被标记为 <code>[[deprecated]]</code></h3>
<div class="callout warn">
  <p class="callout-title">已弃用：请始终使用 <code>concat_std</code> 或 <code>concat_fast_io</code></p>
  <p>在 <a class="src" data-src="include/fast_io_unit/string_impl/concat.h" data-line="7">string_impl/concat.h</a>（L7–158）中，<code>fast_io::concat</code>、<code>wconcat</code>、<code>u8concat</code>、<code>u16concat</code>、<code>u32concat</code> 与 <code>*concatln</code> 全部标有 <code>[[deprecated("use ::fast_io::concat_std instead")]]</code>。显式区分 <code>concat_std</code>（构造 <code>std::basic_string</code>）与 <code>concat_fast_io</code>（构造 DSAL <code>fast_io::basic_string</code>），可以消除容器归属歧义，并防止纯 DSAL 或 freestanding 代码意外引入标准库 <code>&lt;string&gt;</code>。</p>
</div>

<h2 id="fmt-to-concat">4. 编译期格式串前端（<code>fast_io::fmt</code>）</h2>
<p>包含 <code>&lt;fast_io_format/format.h&gt;</code>（或按需包含 <code>&lt;fast_io_format/to.h&gt;</code>、<code>&lt;fast_io_format/concat_std.h&gt;</code>、<code>&lt;fast_io_format/concat_fast_io.h&gt;</code>）。</p>

<h3 id="api-fmt-to"><code>fmt::to</code>、<code>fmt::printf_to</code> 与 <code>fmt::inplace_to</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 花括号语法同时支持两种模板参数顺序：
template <basic_fixed_string format_literal, typename result_type, typename... Args>
[[nodiscard]] inline constexpr result_type to(Args &&...arguments);

template <typename result_type, basic_fixed_string format_literal, typename... Args>
[[nodiscard]] inline constexpr result_type to(Args &&...arguments);
// + wto, u8to, u16to, u32to; 以及 printf_to, wprintf_to, u8printf_to, u16printf_to, u32printf_to

template <basic_fixed_string format_literal, typename target_type, typename... Args>
inline constexpr void inplace_to(target_type &&target, Args &&...arguments);
// + winplace_to, u8inplace_to, u16inplace_to, u32inplace_to, inplace_printf_to
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::fmt</code>。源码：<a class="src" data-src="include/fast_io_format/to.h" data-line="22">fast_io_format/to.h</a>（L22–248）与 <a class="src" data-src="include/fast_io_format/async_to.h" data-line="44">async_to.h</a>。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>format_literal</td><td><code>basic_fixed_string</code>（NTTP）</td><td>匹配宽度的编译期花括号（<code>{}</code>）或百分号（<code>%</code>）格式模板。</td><td>支持 <code>fmt::to&lt;"{}", int&gt;(v)</code> 与目标在前的 <code>fmt::to&lt;int, "{}"&gt;(v)</code>。</td></tr>
      <tr><td>result_type / target</td><td><code>convertible_to</code> / 可扫描目标</td><td>待构造返回的结果类型，或就地覆盖的可变目标。</td><td>通过 <code>async_to.h</code> 支持 <code>mnp::async</code> 装饰操作数。</td></tr>
      <tr><td>arguments...</td><td><code>Args&amp;&amp;...</code></td><td>供编译后的格式程序使用的实参。</td><td>在编译期检查参数个数与可打印性。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>result_type</code>（<code>fmt::to</code>/<code>printf_to</code>）或 <code>void</code>（<code>fmt::inplace_to</code>）；带 <code>mnp::async</code> 时返回 <code>async::task&lt;...&gt;</code>。</div>
  <div class="throws"><strong>异常：</strong>传播扫描与分配错误；格式语法错误在编译期拒绝。</div>
</div>
</div>

<h3 id="api-fmt-concat"><code>fmt::concat_std</code>、<code>fmt::concat_fast_io</code> 与已删除的运行时数组重载</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <basic_fixed_string format_literal, typename... Args>
[[nodiscard]] inline constexpr auto concat_std(Args &&...arguments);
// + wconcat_std, u8concat_std, u16concat_std, u32concat_std
// + concatf_std, wconcatf_std, u8concatf_std, u16concatf_std, u32concatf_std

template <basic_fixed_string format_literal, typename... Args>
[[nodiscard]] inline constexpr auto concat_fast_io(Args &&...arguments);
// + wconcat_fast_io, u8concat_fast_io, u16concat_fast_io, u32concat_fast_io
// + concatf_fast_io, wconcatf_fast_io, u8concatf_fast_io, u16concatf_fast_io, u32concatf_fast_io
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::fmt</code>。源码：<a class="src" data-src="include/fast_io_format/concat_std.h" data-line="32">concat_std.h</a>（L32–134）与 <a class="src" data-src="include/fast_io_format/concat_fast_io.h" data-line="44">concat_fast_io.h</a>（L44–144）。一切运行时数组调用形式——如 <code>fmt::concat_std("...", x)</code>、<code>fmt::concat_fast_io("...", x)</code> 与 <code>fmt::inplace_to("...", x)</code>——均已显式 <code>= delete</code>。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>format_literal</td><td><code>basic_fixed_string</code>（NTTP）</td><td>匹配编码宽度的编译期格式模板。</td><td>将格式字面量作为函数实参传递已被 <code>= delete</code>。</td></tr>
      <tr><td>arguments...</td><td><code>Args&amp;&amp;...</code></td><td>待格式化进降级组件的值。</td><td>直接交给 IO concat 引擎物化，无任何运行时格式解析。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>fmt::concat*_std</code> 返回 <code>std::basic_string&lt;Char&gt;</code>；<code>fmt::concat*_fast_io</code> 返回 <code>fast_io::basic_string&lt;Char&gt;</code>。</div>
  <div class="throws"><strong>异常：</strong>分配或格式化异常。</div>
</div>
</div>

<h2 id="bounded-strlike">5. 底层原理：<code>strlike</code>、<code>bounded_to_scannable</code> 与精确容量规划</h2>
<ul>
  <li><strong><code>strlike&lt;Char, T&gt;</code></strong>（<a class="src" data-src="include/fast_io_core_impl/concepts/strlike.h" data-line="101">strlike.h</a>）：任何自定义字符串类只需提供 <code>strlike_construct_define</code> 或游标接口（<code>strlike_begin</code>/<code>curr</code>/<code>end</code>/<code>set_curr</code>/<code>reserve</code>，以及针对 <code>std::string</code> 的 <code>runtime_buffer_strlike</code>），即可无缝成为 <code>concat</code> 目标。</li>
  <li><strong><code>bounded_to_scannable&lt;Char, T, Max&gt;</code></strong>（<a class="src" data-src="include/fast_io_core_impl/concepts/to.h" data-line="63">concepts/to.h</a>）：当所有源片段均提供静态长度上界 &Sigma; <em>B<sub>i</sub></em> 时，<code>to</code> 会通过 <code>to_scan_bounded_define</code> 把编译期总长度上界传递给目标解析器，从而省去逐位溢出检查等冗余逻辑。</li>
</ul>

<h2 id="examples">6. 编译并实测验证的示例</h2>
<p>参见仓库示例 <a class="src" data-src="examples/0023.to/to.cc" data-line="1">examples/0023.to/to.cc</a> 与 <a class="src" data-src="examples/0031.concat/concat.cc" data-line="1">examples/0031.concat/concat.cc</a>。以下完整测试经 <code>g++ -std=c++26 -O2 -I include -pthread</code> 编译运行验证：</p>
<script type="text/x-code" data-lang="cpp" data-title="to_concat_verified.cc">
#include <cstdint>
#include <string>
#include <fast_io.h>
#include <fast_io_dsal/string.h>
#include <fast_io_format/format.h>

int main()
{
    namespace io = fast_io::io;
    namespace mnp = fast_io::mnp;
    namespace fmt = fast_io::fmt;

    // 1. io::to<T> 与 constexpr 求值（注意 std::string 扫描在空白处停止！）
    constexpr auto parsed = io::to<std::uint_least64_t>("   429", mnp::left(0, 4, '0'));
    auto s_token = io::to<std::string>("port=", 8080, " ok=", true); // 空白分隔令牌："port=8080"
    auto w_to = io::wto<std::wstring>(L"w=", 123);
    auto u8_to = io::u8to<std::uint_least32_t>(u8"9876");

    // 2. io::inplace_to（复用既有目标 + hex_get）
    int hex_i{};
    io::inplace_to(mnp::hex_get(hex_i), mnp::hex(0x2a)); // 格式化 "2a"，十六进制解析 -> 42
    std::string target_s{"old"};
    io::inplace_to(target_s, "val=", 42);

    // 3. concat_std 与 concat_fast_io（多字符宽度完整拼接）
    std::string c_std = fast_io::concat_std("port=", 8080, " hex=", mnp::hexupper(255u));
    fast_io::string c_fio = fast_io::concat_fast_io("dsal:", 3.5, " ", mnp::boolalpha(true));
    fast_io::u8string c_u8 = fast_io::u8concat_fast_io(u8"u8=", 2026);
    fast_io::basic_string<char> c_basic = fast_io::basic_concat_fast_io<char>("basic:", 99);

    // 4. fast_io::fmt::{to, inplace_to, concat_std, concat_fast_io}
    auto fmt_i = fmt::to<int, "{}0">(42);
    std::string fmt_in{"old"};
    fmt::inplace_to<"new:{}">(fmt_in, 77);
    auto fmt_cstd = fmt::concat_std<"fmt_std[{}, {:#x}]">("ok", 42);
    auto fmt_cfio = fmt::concat_fast_io<"fmt_fio[{:04d}]">(7);

    io::println("constexpr_to=", parsed);
    io::println("s_token=", s_token, " u8_to=", u8_to, " w_to_size=", w_to.size());
    io::println("hex_i=", hex_i, " target_s=", target_s);
    io::println("c_std=", c_std);
    io::println("c_fio=", c_fio);
    io::println("u8_len=", c_u8.size(), " c_basic=", c_basic);
    io::println("fmt_i=", fmt_i, " fmt_in=", fmt_in);
    io::println("fmt_cstd=", fmt_cstd);
    io::println("fmt_cfio=", fmt_cfio);
}
</script>
<script type="text/x-code" data-lang="text" data-title="实测输出">
constexpr_to=4290000
s_token=port=8080 u8_to=9876 w_to_size=5
hex_i=42 target_s=val=42
c_std=port=8080 hex=FF
c_fio=dsal:3.5 true
u8_len=7 c_basic=basic:99
fmt_i=420 fmt_in=new:77
fmt_cstd=fmt_std[ok, 0x2a]
fmt_cfio=fmt_fio[0007]
</script>
`
});
