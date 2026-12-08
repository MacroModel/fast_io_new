FIO.page('en', 'to-concat', {
  title: 'to / inplace_to / concat',
  lead: 'Pure value-domain conversions (V_out* → V_in / V_str) requiring no S/P/R endpoint: construct typed values with io::to, reuse existing storage with io::inplace_to, and materialize strings unambiguously with concat_std and concat_fast_io (plus their consteval fast_io::fmt frontends).',
  badges: [
    { kind: 'info', text: 'Value Morphism V_out* → V_in' },
    { kind: 'ok', text: 'constexpr & Two-Pass Exact Sizing' }
  ],
  html: String.raw`
<div class="callout note"><strong>Using fast_io in an app?</strong> See the User Guide: <a href="#/tut-strings">Strings, Concatenation &amp; to</a></div>
<h2 id="overview">1. Pure Value Domain Morphisms: <code>to</code> vs. <code>concat</code></h2>
<p>Unlike <code>print</code> and <code>scan</code>, neither <code>to</code> nor <code>concat</code> takes an external Stream/Positioned/Region endpoint. Instead, both compose existing printable producers (<code>V_out(Char)</code>) directly with target consumers in memory (<a class="src" data-src="include/fast_io_core_impl/to.h" data-line="1">to.h</a>, <a class="src" data-src="include/fast_io_core_impl/operations/semantic_composition.h" data-line="36">semantic_composition.h</a>):</p>
<ul>
  <li><strong><code>io::to&lt;T&gt;</code> &amp; <code>io::inplace_to</code></strong>: format source fragments into a bounded character representation and parse the target <code>T</code> using <code>T</code>'s scanner protocol (for example, integer parsing, <code>mnp::hex_get</code>, or whitespace-delimited token extraction for strings).</li>
  <li><strong><code>fast_io::concat_std</code> &amp; <code>fast_io::concat_fast_io</code></strong>: materialize the <em>entire</em> formatted output sequence (including spaces and newlines) into a fresh <code>std::basic_string&lt;Char&gt;</code> or <code>fast_io::basic_string&lt;Char&gt;</code> using <code>strlike</code> buffer protocols (<a class="src" data-src="include/fast_io_core_impl/concepts/strlike.h" data-line="101">strlike.h</a>).</li>
</ul>

<div class="callout warn">
  <p class="callout-title">Critical Distinction: <code>io::to&lt;std::string&gt;</code> vs. <code>fast_io::concat_std</code></p>
  <p>Because <code>io::to&lt;std::string&gt;("port=", 8080, " ok=", true)</code> feeds the concatenated characters through <code>std::string</code>'s default scanner, scanning stops at the first C-whitespace character and yields <code>"port=8080"</code>! Whenever you want full string concatenation preserving spaces, always use <code>fast_io::concat_std(...)</code> or <code>fast_io::concat_fast_io(...)</code> (verified in Section 6).</p>
</div>

<h2 id="to-api">2. Constructing &amp; Mutating Values: <code>io::to</code> and <code>io::inplace_to</code></h2>

<h3 id="api-to"><code>io::to</code>, <code>basic_to</code>, <code>wto</code>, <code>u8to</code>, <code>u16to</code>, <code>u32to</code></h3>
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
  <p>Namespace: <code>fast_io::io</code> (re-exported in <code>fast_io</code>). Source: <a class="src" data-src="include/fast_io_core_impl/to.h" data-line="2837">to.h</a> (L2837–2912) and module <a class="src" data-src="share/fast_io/fast_io_inc/io.inc" data-line="16">io.inc</a>. Fully <code>constexpr</code>-capable for compile-time conversions.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>char_type</td><td><code>std::integral</code></td><td>Intermediate character domain on <code>basic_to</code>. Fixed by wrapper: <code>to</code>=<code>char</code>, <code>wto</code>=<code>wchar_t</code>, <code>u8to</code>=<code>char8_t</code>, <code>u16to</code>=<code>char16_t</code>, <code>u32to</code>=<code>char32_t</code>.</td><td>No default on <code>basic_to</code>.</td></tr>
      <tr><td>T</td><td><code>convertible_to&lt;char_type, T, Args...&gt;</code></td><td>Destination type to construct and populate via its scan protocol. Empty <code>args...</code> default-constructs <code>T()</code>.</td><td>Scalars are value-initialized before scanning.</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>Zero or more printable values/manipulators (e.g., <code>mnp::left</code>, <code>mnp::hex</code>, semantic <code>pack</code>/<code>cond</code>/<code>io_null</code>). Forbidden raw output args fail via <code>static_assert</code>.</td><td>Logically concatenated left-to-right as <em>S<sub>1</sub> &middot; &hellip; &middot; S<sub>k</sub></em> with terminal EOF after <em>S<sub>k</sub></em>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Newly constructed <code>T</code> (<code>[[nodiscard]]</code> on <code>to</code>/<code>wto</code>/<code>u8to</code>/<code>u16to</code>/<code>u32to</code>).</div>
  <div class="throws"><strong>Throws:</strong> Throws <code>fast_io::error</code> (<code>parse_code::end_of_file</code> / <code>invalid</code> / <code>overflow</code>) or <code>std::parse_errc</code> if scanning <code>T</code> fails.</div>
</div>
</div>

<h3 id="api-inplace-to"><code>io::inplace_to</code>, <code>basic_inplace_to</code>, <code>winplace_to</code>, <code>u8inplace_to</code>, <code>u16inplace_to</code>, <code>u32inplace_to</code></h3>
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
  <p>Namespace: <code>fast_io::io</code>. Source: <a class="src" data-src="include/fast_io_core_impl/to.h" data-line="2559">to.h</a> (L2559–2633). Converts printable arguments into an existing scan target (overwriting/reusing string capacity or writing through a scan proxy such as <code>mnp::hex_get(x)</code>).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>char_type</td><td><code>std::integral</code></td><td>Intermediate character domain on <code>basic_inplace_to</code>; fixed by <code>inplace_to</code> (<code>char</code>), <code>w</code>, <code>u8</code>, <code>u16</code>, <code>u32</code> prefixes.</td><td>All arguments must be printable in this domain.</td></tr>
      <tr><td>t</td><td><code>T&amp;&amp;</code></td><td>Existing mutable scan target (e.g., <code>std::string&amp;</code>, <code>int&amp;</code>) or rvalue scan proxy (<code>mnp::hex_get(x)</code>, <code>mnp::scan_pack(...)</code>).</td><td>Replaces target contents rather than appending to old contents.</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>Printable values/manipulators forming the logical input for scanning <code>t</code>.</td><td>Supports whitespace-free single-pass optimization for string targets when proven safe.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>void</code>.</div>
  <div class="throws"><strong>Throws:</strong> Throws parse or allocation errors if scanning <code>t</code> fails.</div>
</div>
</div>

<h2 id="concat-api">3. String Materialization: <code>concat_std</code> &amp; <code>concat_fast_io</code></h2>

<h3 id="api-concat-std"><code>fast_io::concat_std</code> (<code>w</code> / <code>u8</code> / <code>u16</code> / <code>u32</code> &amp; <code>concatln_std</code>)</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename... Args> [[nodiscard]] inline constexpr auto concat_std(Args &&...args);
template <typename... Args> [[nodiscard]] inline constexpr auto wconcat_std(Args &&...args);
template <typename... Args> [[nodiscard]] inline constexpr auto u8concat_std(Args &&...args);
template <typename... Args> [[nodiscard]] inline constexpr auto u16concat_std(Args &&...args);
template <typename... Args> [[nodiscard]] inline constexpr auto u32concat_std(Args &&...args);

// Line-appending counterparts (append trailing '\n'):
template <typename... Args> [[nodiscard]] inline constexpr auto concatln_std(Args &&...args);
// + wconcatln_std, u8concatln_std, u16concatln_std, u32concatln_std
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io</code>. Source: <a class="src" data-src="include/fast_io_unit/string_impl/concat_std.h" data-line="12">string_impl/concat_std.h</a> (L12–158). Materializes all formatted arguments into <code>std::basic_string&lt;Char&gt;</code> (<code>std::string</code>, <code>std::wstring</code>, <code>std::u8string</code>, <code>std::u16string</code>, <code>std::u32string</code>).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>Zero or more printable values/manipulators in the matching character domain.</td><td>Computes exact/upper-bound capacity once (and writes directly into SSO/heap buffer via <code>strlike</code>).</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>std::basic_string&lt;Char&gt;</code> containing the full formatted sequence (<code>constexpr</code> since C++20 <code>__cpp_lib_constexpr_string</code>).</div>
  <div class="throws"><strong>Throws:</strong> Allocator or printable-CPO exceptions (<code>throws(...)</code> under Herbceptions).</div>
</div>
</div>

<h3 id="api-concat-fast-io"><code>fast_io::concat_fast_io</code>, <code>basic_concat_fast_io</code>, and <code>tlc</code></h3>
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
  <p>Namespace: <code>fast_io</code> (and <code>fast_io::tlc</code> for thread-local allocator strings). Header: <code>&lt;fast_io_dsal/string.h&gt;</code> (<a class="src" data-src="include/fast_io_dsal/string.h" data-line="78">fast_io_dsal/string.h</a>, L78–256).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>char_type</td><td><code>std::integral</code></td><td>Target code-unit type on <code>basic_concat_fast_io</code> / <code>basic_concat_fast_io_tlc</code>.</td><td>Fixed by <code>w</code>/<code>u8</code>/<code>u16</code>/<code>u32</code> prefixes on convenience aliases.</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>Printable values/manipulators in <code>char_type</code>.</td><td>Avoids pulling in <code>&lt;string&gt;</code> and leverages <code>fast_io::basic_string</code> direct put-area buffers without <code>std::string</code> over-initialization.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>fast_io::basic_string&lt;Char&gt;</code> (<code>fast_io::string</code> / <code>wstring</code> / <code>u8string</code> / <code>u16string</code> / <code>u32string</code>), or <code>fast_io::tlc::basic_string&lt;Char&gt;</code> for <code>*_tlc</code>.</div>
  <div class="throws"><strong>Throws:</strong> Allocator or formatting exceptions (<code>throws(...)</code> under Herbceptions).</div>
</div>
</div>

<h3 id="deprecated-concat">Why <code>fast_io::concat</code> Is <code>[[deprecated]]</code></h3>
<div class="callout warn">
  <p class="callout-title">Deprecated: Always Prefer <code>concat_std</code> or <code>concat_fast_io</code></p>
  <p>In <a class="src" data-src="include/fast_io_unit/string_impl/concat.h" data-line="7">string_impl/concat.h</a> (L7–158), <code>fast_io::concat</code>, <code>wconcat</code>, <code>u8concat</code>, <code>u16concat</code>, <code>u32concat</code>, and <code>*concatln</code> are all marked <code>[[deprecated("use ::fast_io::concat_std instead")]]</code>. Naming the target container family explicitly prevents ambiguity between <code>std::basic_string</code> (<code>concat_std</code>) and DSAL <code>fast_io::basic_string</code> (<code>concat_fast_io</code>) and avoids pulling <code>&lt;string&gt;</code> into freestanding or DSAL-only code.</p>
</div>

<h2 id="fmt-to-concat">4. Compile-Time Format Frontend (<code>fast_io::fmt</code>)</h2>
<p>Include <code>&lt;fast_io_format/format.h&gt;</code> (or individually <code>&lt;fast_io_format/to.h&gt;</code>, <code>&lt;fast_io_format/concat_std.h&gt;</code>, <code>&lt;fast_io_format/concat_fast_io.h&gt;</code>).</p>

<h3 id="api-fmt-to"><code>fmt::to</code>, <code>fmt::printf_to</code>, and <code>fmt::inplace_to</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Both template argument orders supported on brace grammar:
template <basic_fixed_string format_literal, typename result_type, typename... Args>
[[nodiscard]] inline constexpr result_type to(Args &&...arguments);

template <typename result_type, basic_fixed_string format_literal, typename... Args>
[[nodiscard]] inline constexpr result_type to(Args &&...arguments);
// + wto, u8to, u16to, u32to; and printf_to, wprintf_to, u8printf_to, u16printf_to, u32printf_to

template <basic_fixed_string format_literal, typename target_type, typename... Args>
inline constexpr void inplace_to(target_type &&target, Args &&...arguments);
// + winplace_to, u8inplace_to, u16inplace_to, u32inplace_to, inplace_printf_to
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::fmt</code>. Source: <a class="src" data-src="include/fast_io_format/to.h" data-line="22">fast_io_format/to.h</a> (L22–248) and <a class="src" data-src="include/fast_io_format/async_to.h" data-line="44">async_to.h</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>format_literal</td><td><code>basic_fixed_string</code> (NTTP)</td><td>Compile-time brace (<code>{}</code>) or percent (<code>%</code>) format template matching width prefix.</td><td>Supports either <code>fmt::to&lt;"{}", int&gt;(v)</code> or target-first <code>fmt::to&lt;int, "{}"&gt;(v)</code>.</td></tr>
      <tr><td>result_type / target</td><td><code>convertible_to</code> / scannable</td><td>Result type to return or existing mutable target to scan into.</td><td>Also supports <code>mnp::async</code> annotated operands via <code>async_to.h</code>.</td></tr>
      <tr><td>arguments...</td><td><code>Args&amp;&amp;...</code></td><td>Arguments consumed by the compiled format program.</td><td>Checked at compile time for arity and printability.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>result_type</code> (<code>fmt::to</code>/<code>printf_to</code>) or <code>void</code> (<code>fmt::inplace_to</code>); <code>async::task&lt;...&gt;</code> when <code>mnp::async</code> is used.</div>
  <div class="throws"><strong>Throws:</strong> Propagates scan/allocation errors; syntax errors fail at compile time.</div>
</div>
</div>

<h3 id="api-fmt-concat"><code>fmt::concat_std</code>, <code>fmt::concat_fast_io</code>, and Deleted Runtime Arrays</h3>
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
  <p>Namespace: <code>fast_io::fmt</code>. Sources: <a class="src" data-src="include/fast_io_format/concat_std.h" data-line="32">concat_std.h</a> (L32–134) and <a class="src" data-src="include/fast_io_format/concat_fast_io.h" data-line="44">concat_fast_io.h</a> (L44–144). All runtime array forms such as <code>fmt::concat_std("...", x)</code>, <code>fmt::concat_fast_io("...", x)</code>, and <code>fmt::inplace_to("...", x)</code> are explicitly <code>= delete</code>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>format_literal</td><td><code>basic_fixed_string</code> (NTTP)</td><td>Compile-time brace or printf format string in matching code-unit width.</td><td>Passing a runtime array literal as function arg is <code>= delete</code>.</td></tr>
      <tr><td>arguments...</td><td><code>Args&amp;&amp;...</code></td><td>Values formatted into the lowered concat components.</td><td>Materializes directly via the IO concat engine without runtime format parsing.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>std::basic_string&lt;Char&gt;</code> for <code>fmt::concat*_std</code>; <code>fast_io::basic_string&lt;Char&gt;</code> for <code>fmt::concat*_fast_io</code>.</div>
  <div class="throws"><strong>Throws:</strong> Allocator/formatting exceptions.</div>
</div>
</div>

<h2 id="bounded-strlike">5. Under the Hood: <code>strlike</code>, <code>bounded_to_scannable</code> &amp; Exact Sizing</h2>
<ul>
  <li><strong><code>strlike&lt;Char, T&gt;</code></strong> (<a class="src" data-src="include/fast_io_core_impl/concepts/strlike.h" data-line="101">strlike.h</a>): allows any custom string class to become a <code>concat</code> target via either <code>strlike_construct_define</code> or buffer cursor hooks (<code>strlike_begin</code>, <code>curr</code>, <code>end</code>, <code>set_curr</code>, <code>reserve</code>, or <code>runtime_buffer_strlike</code> for <code>std::string</code>).</li>
  <li><strong><code>bounded_to_scannable&lt;Char, T, Max&gt;</code></strong> (<a class="src" data-src="include/fast_io_core_impl/concepts/to.h" data-line="63">concepts/to.h</a>): when all source fragments prove a static aggregate bound &Sigma; <em>B<sub>i</sub></em>, <code>to</code> forwards that bound via <code>to_scan_bounded_define</code> so targets (e.g., 3-digit decimal parsers) can eliminate redundant per-digit overflow loops.</li>
</ul>

<h2 id="examples">6. Compiled &amp; Verified Examples</h2>
<p>See repo examples <a class="src" data-src="examples/0023.to/to.cc" data-line="1">examples/0023.to/to.cc</a> and <a class="src" data-src="examples/0031.concat/concat.cc" data-line="1">examples/0031.concat/concat.cc</a>. Full verified test compiled with <code>g++ -std=c++26 -O2 -I include -pthread</code>:</p>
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

    // 1. io::to<T> & constexpr evaluation (note std::string stops at whitespace!)
    constexpr auto parsed = io::to<std::uint_least64_t>("   429", mnp::left(0, 4, '0'));
    auto s_token = io::to<std::string>("port=", 8080, " ok=", true); // whitespace-delimited token: "port=8080"
    auto w_to = io::wto<std::wstring>(L"w=", 123);
    auto u8_to = io::u8to<std::uint_least32_t>(u8"9876");

    // 2. io::inplace_to (reusing target + hex_get)
    int hex_i{};
    io::inplace_to(mnp::hex_get(hex_i), mnp::hex(0x2a)); // formats "2a", parses hex -> 42
    std::string target_s{"old"};
    io::inplace_to(target_s, "val=", 42);

    // 3. concat_std & concat_fast_io (full concatenation across char widths)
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
<script type="text/x-code" data-lang="text" data-title="Observed output">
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
