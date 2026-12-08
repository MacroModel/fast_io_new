FIO.page('en', 'scan', {
  title: 'scan & parse_by_scan',
  lead: 'Type-driven, format-string-free input parsing across Stream (S), Positioned (P), and Region (R) endpoints, paired with non-throwing terminal contiguous parsing via io::parse_by_scan and Kleisli semantic composition (mnp::scan_pack, mnp::scan_cond, mnp::io_null).',
  badges: [
    { kind: 'info', text: 'State Machine D → V_in*' },
    { kind: 'ok', text: 'Zero-Copy Contiguous Fast Path' }
  ],
  html: String.raw`
<div class="callout note"><strong>Using fast_io in an app?</strong> See the User Guide: <a href="#/tut-input">Reading Input (io::scan)</a></div>
<h2 id="overview">1. Typed Input Parsing vs. Format-String Scanning</h2>
<p>Unlike output formatting, scanning is an input-driven state machine that may pause at refill boundaries, inspect delimiters, branch dynamically, and report EOF or malformed tokens. <code>fast_io</code> intentionally provides no runtime or compile-time <code>scanf</code> format-string parser; instead, every target type or scan manipulator defines compile-time scanner CPOs (<a class="src" data-src="include/fast_io_format/readme.md" data-line="166">fast_io_format/readme.md</a>, <a class="src" data-src="include/fast_io_core_impl/operations/scan_freestanding.h" data-line="1">scan_freestanding.h</a>):</p>
<ul>
  <li><strong>Stream / Positioned / Region facades (<code>io::scan</code>, <code>io::pscan</code>, <code>io::rscan</code>)</strong>: throw <code>fast_io::error</code> (or Herbceptions <code>std::parse_errc</code>) on EOF, invalid syntax, or numeric overflow; return <code>void</code> (S), <code>intfpos_t</code> (P), or <code>std::size_t</code> (R).</li>
  <li><strong>Non-throwing terminal parser (<code>io::parse_by_scan</code>)</strong>: operates over a complete contiguous memory span <code>[first, last)</code> and returns <code>fast_io::parse_result&lt;char_type const *&gt;</code> containing the exact next cursor and <code>fast_io::parse_code</code>.</li>
</ul>

<h2 id="stream-spr-scan">2. Stream, Positioned &amp; Region Scanning (<code>io::scan</code>, <code>pscan</code>, <code>rscan</code>)</h2>

<h3 id="api-scan"><code>io::scan</code> (Stream <code>S</code>)</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename input, typename... Args>
    requires(!marked_device<input> && !contains_annotation<input>() &&
             (!annotated_operand<Args> && ...) &&
             !has_async_intent<input, Args...> && !has_parallel_intent<input, Args...>)
inline constexpr void scan(input &&in, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::io</code>. Source: <a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="792">io.h</a> (L792–845) and <a class="src" data-src="include/fast_io_core_impl/operations/scan_freestanding.h" data-line="2796">scan_freestanding.h</a> (<code>operations::scan_explicit</code>).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>in</td><td><code>input&amp;&amp;</code></td><td>If <code>has_input_or_io_stream_ref_define&lt;remove_reference_t&lt;input&gt;&amp;&gt;</code> holds, the input stream (e.g., <code>ibuf_file</code>, <code>ibuffer_view</code>, <code>c_stdin()</code>). Otherwise (in hosted builds) treated as the first scan target read from <code>c_stdin()</code>.</td><td>Freestanding builds require an explicit input device (<code>static_assert</code> otherwise).</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>Mutable lvalue targets or scan proxies (e.g., <code>mnp::hex_get(x)</code>, <code>mnp::line_get(s)</code>, <code>mnp::scan_pack(...)</code>, <code>mnp::scan_cond(...)</code>). Non-const lvalue required for plain arithmetic targets.</td><td>Multi-integer packs on buffered streams enter register-cursor / resident-window fast paths (<a class="src" data-src="include/fast_io_core_impl/operations/semantic_composition.h" data-line="80">semantic_composition.h</a>).</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>void</code> synchronously (note: unlike legacy C <code>scanf</code>, failure is never silently ignored). Under <code>mnp::async</code>, returns <code>fast_io::async::task&lt;void&gt;</code> (<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2265">operations.h</a>).</div>
  <div class="throws"><strong>Throws:</strong> Throws <code>fast_io::error</code> (matching <code>parse_code::end_of_file</code>, <code>invalid</code>, or <code>overflow</code>) or <code>std::parse_errc</code> under Herbceptions. Earlier fields scanned before the failing target retain their parsed values.</div>
</div>
</div>

<h3 id="api-pscan-rscan"><code>io::pscan</code> (Positioned <code>P</code>) and <code>io::rscan</code> (Region <code>R</code>)</h3>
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
  <p>Namespace: <code>fast_io::io</code>. Source: <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="4523">region/impl.h</a> (<code>pscan</code> at L4523, <code>rscan</code> at L5416). <code>rscan</code> also employs an 8-byte SWAR decimal accelerator for unsigned integer packs.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>DefaultChar</td><td><code>std::integral</code></td><td>Character domain used to interpret bytes from byte-oriented <code>P</code>/<code>R</code> endpoints.</td><td>Defaults to <code>char</code>. Transcoders use their <code>input_char_type</code>.</td></tr>
      <tr><td>dev / reg</td><td><code>Dev&amp;&amp;</code> / <code>Reg&amp;&amp;</code></td><td>Positioned input device (<code>positioned_byte_input_device</code> / transcoder) or bounded region (<code>region_input_device</code> / <code>iregion_view</code>).</td><td>Supports <code>mnp::async</code> and <code>mnp::parallel*</code> endpoint wrappers.</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> or <code>(Off, seekdir/Anchor)</code></td><td>Starting coordinate: <code>beg</code>/<code>cur</code>/<code>end</code> on <code>P</code> (resolved &ge; 0); <code>beg</code>/<code>end</code> only on <code>R</code> (resolved &le; <code>region_size_define(reg)</code>; <code>cur</code> ill-formed).</td><td>Does not modify any stream seek cursor.</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>Mutable scan targets / manipulators scanned sequentially from the resolved coordinate.</td><td><code>rscan</code> dispatches padded views through <code>basic_padded_ibuffer_view</code> when padding &gt; 0.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Resolved byte offset immediately after the last consumed token (<code>intfpos_t</code> for <code>pscan</code>, <code>std::size_t</code> for <code>rscan</code>), or <code>async::task&lt;...&gt;</code> under <code>mnp::async</code>.</div>
  <div class="throws"><strong>Throws:</strong> Throws on invalid resolved coordinate, out-of-bounds offset, EOF, invalid syntax, or device read errors.</div>
</div>
</div>

<h3 id="char-widths">Five Character Widths (<code>char</code>, <code>wchar_t</code>, <code>char8_t</code>, <code>char16_t</code>, <code>char32_t</code>)</h3>
<div class="callout note">
  <p class="callout-title">Why there are no separate <code>wscan</code> / <code>u8scan</code> / <code>u16scan</code> / <code>u32scan</code> names</p>
  <p>Unlike <code>fast_io::fmt::wprint</code> or <code>io::wto</code>, <code>fast_io::io::scan</code> has a single uniform name across all five character widths: it automatically deduces <code>char_type</code> from the explicit input stream's <code>input_char_type</code>—such as <code>wibuf_file</code> / <code>wc_stdin()</code> (<code>wchar_t</code>), <code>u8ibuf_file</code> / <code>u8c_stdin()</code> (<code>char8_t</code>), <code>u16ibuf_file</code> (<code>char16_t</code>), <code>u32ibuf_file</code> (<code>char32_t</code>), or <code>basic_ibuffer_view&lt;Char&gt;</code>. On byte-oriented <code>P</code>/<code>R</code> devices use <code>io::pscan&lt;Char&gt;</code> and <code>io::rscan&lt;Char&gt;</code>, and on contiguous memory pointers use <code>io::parse_by_scan(Char const *first, Char const *last, ...)</code>.</p>
</div>

<h2 id="parse-by-scan">3. Non-Throwing Terminal Parsing: <code>io::parse_by_scan</code>, <code>parse_result</code>, <code>parse_code</code></h2>

<h3 id="api-parse-by-scan"><code>io::parse_by_scan</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type, typename T>
[[nodiscard("NEVER discard return pointer and parse code from parse_by_scan")]]
inline constexpr fast_io::parse_result<char_type const *>
parse_by_scan(char_type const *first, char_type const *last, T &&t);
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::io</code> (exported via <code>inline namespace io</code>). Source: <a class="src" data-src="include/fast_io_core_impl/pr_rsv.h" data-line="421">pr_rsv.h</a> (L412–454). Parses a single target or semantic scan tree from the complete contiguous range <code>[first, last)</code> without throwing on parse failures.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>char_type</td><td><code>std::integral</code></td><td>Code-unit type deduced from <code>first</code> and <code>last</code> (<code>char</code>, <code>wchar_t</code>, <code>char8_t</code>, <code>char16_t</code>, <code>char32_t</code>).</td><td>Deduced automatically.</td></tr>
      <tr><td>first, last</td><td><code>char_type const*</code></td><td>Half-open contiguous range <code>[first, last)</code> representing the complete terminal input (<code>{nullptr, nullptr}</code> is valid as empty input).</td><td>Reaching <code>last</code> triggers terminal EOF logic directly.</td></tr>
      <tr><td>t</td><td><code>T&amp;&amp;</code></td><td>Single scannable target/proxy (via <code>io_scan_forward&lt;char_type&gt;(io_scan_alias(t))</code>) OR a composite semantic scan node (<code>mnp::scan_pack</code>, <code>mnp::scan_cond</code>, <code>mnp::io_null</code>).</td><td>Dispatches by priority: <code>precise_reserve_scannable</code> &rarr; <code>contiguous_scannable</code> &rarr; <code>context_scannable</code> (+ EOF).</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>fast_io::parse_result&lt;char_type const *&gt;</code> holding <code>{iter, code}</code>. Tagged <code>[[nodiscard]]</code>: always inspect <code>code</code> before reading <code>t</code>.</div>
  <div class="throws"><strong>Throws:</strong> Does not throw on EOF, invalid input, or overflow (reports via <code>parse_code</code>); only throws if a user target/allocator itself throws.</div>
</div>
</div>

<h3 id="api-parse-types"><code>parse_code</code>, <code>parse_result&lt;Iter&gt;</code>, and Error Matching</h3>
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
  <p>Namespace: <code>fast_io</code>. Source: <a class="src" data-src="include/fast_io_core_impl/concepts/parse_code.h" data-line="16">concepts/parse_code.h</a> (L16–31) and <a class="src" data-src="include/fast_io_core_impl/parse_code.h" data-line="88">parse_code.h</a> (L88–159). <code>parse_code</code> is printable via <code>io::println</code> and comparable directly with caught <code>fast_io::error</code> values (<code>e == fast_io::parse_code::end_of_file</code>).</p>
  <table class="params">
    <thead><tr><th>Enumerator / Field</th><th>Value / Type</th><th>Meaning &amp; Contract</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>ok</code></td><td><code>0</code></td><td>Token parsed cleanly; <code>iter</code> points immediately past the last consumed character.</td><td>Target holds the decoded value.</td></tr>
      <tr><td><code>end_of_file</code></td><td><code>1</code></td><td>Input exhausted before the required token (or only leading whitespace existed).</td><td>Returned at EOF in <code>parse_by_scan</code>; triggers exception in <code>io::scan</code>.</td></tr>
      <tr><td><code>partial</code></td><td><code>2</code></td><td>Buffered stream chunk ended mid-token; dispatcher refills and continues with the context state.</td><td>Never returned as a terminal result from <code>parse_by_scan</code> (resolved via <code>scan_context_eof_define</code>).</td></tr>
      <tr><td><code>invalid</code></td><td><code>3</code></td><td>Input violates lexical grammar (e.g., non-digit when integer expected, or malformed UTF).</td><td><code>iter</code> points at the offending character or failure site.</td></tr>
      <tr><td><code>overflow</code></td><td><code>4</code></td><td>Lexically valid value exceeds the numeric range of target type <code>T</code>.</td><td>Target value is unspecified on overflow unless scanner guarantees non-modification.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>parse_result&lt;Iter&gt;</code> supports structured bindings: <code>auto [pos, code] = io::parse_by_scan(...);</code>.</div>
  <div class="throws"><strong>Throws:</strong> POD/trivial enum &amp; aggregate; never throws.</div>
</div>
</div>

<h2 id="scanner-protocols">4. Scanner CPO Protocols (<code>precise_reserve</code>, <code>scan_contiguous</code>, <code>context</code>)</h2>
<p>To make a custom type scannable across <code>io::scan</code>, <code>pscan</code>, <code>rscan</code>, <code>parse_by_scan</code>, and <code>io::to</code>, implement one or more ADL customization points from <a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="131">operation.h</a>:</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Concept</th><th>Required ADL CPOs (tag = <code>io_reserve_type&lt;Char, T&gt;</code>)</th><th>Return Type &amp; Role</th></tr></thead>
  <tbody>
    <tr>
      <td><code>precise_reserve_scannable</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="3996">L3996</a>)</td>
      <td><code>scan_precise_reserve_size(tag)</code><br><code>scan_precise_reserve_define(tag, Char const *first, T &amp;t)</code></td>
      <td>Returns fixed code-unit count <code>N</code>; parser returns <code>parse_code</code> or <code>void</code> (fixed-width binary/record fields).</td>
    </tr>
    <tr>
      <td><code>contiguous_scannable</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="131">L131</a>)</td>
      <td><code>scan_contiguous_define(tag, Char const *first, Char const *last, T &amp;t)</code></td>
      <td>Returns <code>parse_result&lt;Char const *&gt;</code> for zero-FSM whole-span parsing in <code>parse_by_scan</code>, <code>rscan</code>, and terminal <code>ibuffer_view</code>.</td>
    </tr>
    <tr>
      <td><code>terminal_contiguous_padding_scannable</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="215">L215</a>)</td>
      <td><code>scan_contiguous_padding_define(tag, Char const *first, Char const *last, size_t pad, T &amp;t)</code></td>
      <td>Returns <code>parse_result&lt;Char const *&gt;</code>; allows safe SIMD overreads into <code>[last, last + pad)</code> without changing semantic output.</td>
    </tr>
    <tr>
      <td><code>context_scannable</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="340">L340</a>)</td>
      <td><code>scan_context_type(tag)</code> &rarr; <code>io_type&lt;State&gt;</code><br><code>scan_context_define(tag, State &amp;, Char const *first, Char const *last, T &amp;t)</code><br><code>scan_context_eof_define(tag, State &amp;, T &amp;t)</code></td>
      <td>Supports arbitrary cross-refill chunk boundaries in files/pipes/sockets; returns <code>parse_result</code> and <code>parse_code</code> at EOF.</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="semantic-composition">5. Semantic Composition: <code>mnp::scan_pack</code>, <code>mnp::scan_cond</code>, <code>mnp::io_null</code></h2>
<p>In <a class="src" data-src="include/fast_io_core_impl/operations/semantic_composition.h" data-line="39">semantic_composition.h</a> (Theorem 3), <code>(ScanTargets, mnp::scan_pack, mnp::io_null)</code> forms a strict Kleisli monoid over <code>parse_result</code>, while <code>mnp::scan_cond</code> distributes runtime branching across target subtrees—working identically in <code>io::scan</code>, <code>io::parse_by_scan</code>, and <code>io::inplace_to</code>.</p>

<h3 id="api-scan-pack-cond"><code>mnp::scan_pack</code>, <code>mnp::scan_cond</code>, and <code>mnp::io_null</code></h3>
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
  <p>Namespace: <code>fast_io::manipulators</code> (<code>fast_io::mnp</code>; <code>io_null</code> also in <code>fast_io</code>). Sources: <a class="src" data-src="include/fast_io_core_impl/manipulators/pack.h" data-line="311">pack.h</a> (L311), <a class="src" data-src="include/fast_io_core_impl/manipulators/cond.h" data-line="246">cond.h</a> (L246–269), <a class="src" data-src="include/fast_io_core_impl/operations/semantic_composition.h" data-line="168">semantic_composition.h</a> (L168).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>args...</td><td><code>scan_pack_alias_storable</code></td><td>Zero or more scan targets (lvalue references kept by mutable reference) or rvalue scan proxies (<code>mnp::hex_get(x)</code>, nested <code>scan_pack</code>/<code>scan_cond</code>, <code>mnp::io_null</code>).</td><td>Stops at the first non-<code>ok</code> child in <code>parse_by_scan</code> and returns that exact failing <code>{curr, code}</code>.</td></tr>
      <tr><td>pred</td><td><code>bool</code></td><td>Runtime condition choosing between branch <code>t1</code> (<code>true</code>) and branch <code>t2</code> or <code>io_null</code> (<code>false</code>).</td><td>Unselected branch consumes 0 input and leaves its target untouched.</td></tr>
      <tr><td>t1, t2</td><td><code>scan_pack_alias_storable</code></td><td>Alternative scan targets or composite trees for the <code>true</code> and <code>false</code> branches.</td><td>2-arg <code>scan_cond(pred, t1)</code> uses <code>mnp::io_null</code> as the <code>false</code> branch (identity <code>{curr, parse_code::ok}</code>).</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>scan_pack_t&lt;...&gt;</code> or <code>scan_condition&lt;...&gt;</code> semantic target node.</div>
  <div class="throws"><strong>Throws:</strong> Construction is <code>noexcept</code> when proxy storage is nothrow; scanning errors follow the enclosing <code>scan</code> or <code>parse_by_scan</code> contract.</div>
</div>
</div>

<h2 id="indicators">6. Async &amp; Parallel Dispatch (<code>mnp::async</code>, <code>mnp::parallel*</code>)</h2>
<ul>
  <li><strong><code>mnp::async(in)</code></strong>: lifts <code>io::scan</code>, <code>io::pscan</code>, and <code>io::rscan</code> into awaitable coroutine tasks (<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2265">async/operations.h</a>, <a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="3884">positioned_region.h</a>). Asynchronous scan has no boolean mode: EOF and parse errors propagate via <code>co_await</code> or <code>.get()</code>.</li>
  <li><strong><code>mnp::parallel(pool, ep)</code></strong>: pairs with descriptors like <code>mnp::parallel_lines</code> to scan partitioned lines across worker threads (<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="11350">parallel/impl.h</a>), or composes with <code>mnp::async</code> in <a class="src" data-src="include/fast_io_hosted/async/parallel_coro.h" data-line="1776">parallel_coro.h</a>.</li>
</ul>

<h2 id="examples">7. Compiled &amp; Verified Examples</h2>
<p>Original repo sample (<a class="src" data-src="examples/0032.parse_by_scan/parse_by_scan.cc" data-line="1">examples/0032.parse_by_scan/parse_by_scan.cc</a>) plus a full S/P/R + semantic composition test compiled and run with <code>g++ -std=c++26 -O2 -I include -pthread</code>:</p>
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

    // 1. Stream (S) scan: ibuffer_view & u8ibuffer_view (char8_t inferred from stream)
    char const sdata[]{"42 3.5 hello\n"};
    fast_io::ibuffer_view iv{sdata, sdata + sizeof(sdata) - 1};
    int i{};
    double d{};
    std::string word;
    io::scan(iv, i, d, word);
    io::println("S: i=", i, " d=", d, " word=", word);

    // EOF exception handling on stream scan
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

    // u8 stream scan
    char8_t const u8data[]{u8"128"};
    fast_io::u8ibuffer_view u8iv{u8data, u8data + sizeof(u8data) - 1};
    std::uint_least32_t u8v{};
    io::scan(u8iv, u8v);
    io::println("u8_scan=", u8v);

    // 2. Positioned (P) & Region (R) scan
    fast_io::native_file pfile{fast_io::io_temp};
    (void)io::pprintln(pfile, 8, "777 888");
    std::uint_least32_t pa{}, pb{};
    auto pend = io::pscan(pfile, 8, pa, pb);
    std::array<char, 16> rbuf{"  901 902"};
    fast_io::iregion_view ireg{rbuf.data(), 9};
    std::uint_least32_t ra{}, rb{};
    auto rend = io::rscan(ireg, 0u, ra, rb);
    io::println("P: pend=", pend, " ", pa, ",", pb, " | R: rend=", rend, " ", ra, ",", rb);

    // 3. Non-throwing terminal-range parse_by_scan + parse_result + parse_code
    constexpr char8_t const raw[]{u8"412741298414 next"};
    std::uint_least64_t val{};
    auto [ptr, code] = io::parse_by_scan(raw, raw + sizeof(raw) - 1, val);
    io::println("parse_by_scan: val=", val, " code=", code, " consumed=", ptr - raw);

    // 4. Semantic scan composition: mnp::scan_pack + mnp::scan_cond + mnp::io_null
    constexpr char const sem_buf[]{"100 200"};
    int s1{}, s2{}, s3{99};
    bool has_second = true;
    auto [sp, sc] = io::parse_by_scan(
        sem_buf, sem_buf + sizeof(sem_buf) - 1,
        mnp::scan_pack(s1, mnp::scan_cond(has_second, s2, mnp::io_null), mnp::scan_cond(false, s3)));
    io::println("semantic: s1=", s1, " s2=", s2, " s3=", s3, " code=", sc, " consumed=", sp - sem_buf);
}
</script>
<script type="text/x-code" data-lang="text" data-title="Observed output">
S: i=42 d=3.5 word=hello
EOF_error_caught=1 code_eq_eof=1
u8_scan=128
P: pend=15 777,888 | R: rend=9 901,902
parse_by_scan: val=412741298414 code=ok consumed=12
semantic: s1=100 s2=200 s3=99 code=ok consumed=7
</script>
`
});
