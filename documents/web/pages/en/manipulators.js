FIO.page('en', 'manipulators', {
  title: 'Manipulator Algebra (fast_io::mnp)',
  lead: 'Zero-state formatting wrappers, scan proxies, range/codecvt views, and semantic combinators in fast_io::manipulators (aliased as fast_io::mnp), plus execution indicator links.',
  badges: [
    { kind: 'accent', text: 'Value-Only Algebra' },
    { kind: 'info', text: 'No Sticky Stream State' },
    { kind: 'ok', text: 'Header Authoritative' }
  ],
  html: String.raw`
<div class="callout note"><strong>Want recipe-style formatting examples?</strong> See the User Guide at <a href="#/tut-format">Formatting &amp; Manipulators</a> first. This reference catalogs the underlying compile-time manipulator algebra, internal proxy structs, and ADL hooks.</div>

<p><strong>The bug in traditional streams:</strong> Writing <code>std::cout &lt;&lt; std::hex &lt;&lt; x;</code> silently mutates the global stream flags, causing every later number on that stream — even inside a totally different function or thread — to print in hexadecimal by accident. In <code>fast_io</code>, formatting applies strictly to the single argument wrapped in a lightweight value view:</p>
<script type="text/x-code" data-lang="cpp">
// x prints in uppercase hex with 0X prefix; y right beside it stays base-10:
fast_io::io::println("hex=", fast_io::mnp::hex0xupper(255u), " dec=", 42);
// Output: hex=0XFF dec=42
</script>
<p>Each <code>fast_io::mnp</code> wrapper encodes flags in its C++ type (<code>scalar_manip_t</code>) rather than mutating runtime state, allowing zero-branch dispatch straight into integer/float formatting routines.</p>

<h2 id="overview">1. Why Pure Functional Manipulators Instead of Sticky Flags</h2>
<p>Unlike <code>std::ios_base::fmtflags</code> (which mutates hidden stream state persistently across unrelated calls and breaks thread safety), every manipulator in <code>fast_io::manipulators</code> (short alias <code>fast_io::mnp</code>; exported in <a class="src" data-src="share/fast_io/fast_io_inc/core.inc" data-line="252">core.inc</a>) is a lightweight pure value wrapper scoped strictly to a single argument expression. Wrapping <code>mnp::hex(x)</code> never alters subsequent integers printed in the same call.</p>

<h2 id="numeric">2. Numeric Base, Floating-Point &amp; Binary Integer Codecs</h2>
<p>Base and float format manipulators encode compile-time <code>scalar_flags</code> into <code>scalar_manip_t&lt;Flags, Value&gt;</code>, dispatching directly to vector/table digit emitters without runtime flag branching (<a class="src" data-src="include/fast_io_core_impl/integers/impl.h" data-line="1659">integers/impl.h</a>).</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::size_t bs, bool uppercase = false, bool showbase = false, scalar_type T>
inline constexpr auto mnp::base(T t) noexcept;

// Concrete base aliases: dec(t), bin(t), bin0b(t), oct(t), oct0(t), oct0o(t),
//                        hex(t), hexupper(t), hex0x(t), hex0xupper(t)
// Boolean & FP codecs:   boolalpha<upper = false>(b), decimal(f), general(f[, prec]),
//                        fixed(f[, prec]), scientific(f[, prec]), hexfloat(f[, prec]), hexfloat0x(f[, prec])
</script>
<div class="api-body">
  <p>Comma-grouped variants (<code>comma_decimal</code>, <code>comma_fixed</code>, <code>comma_scientific</code>, <code>comma_general</code>, <code>comma_hexfloat</code>, <code>comma_hexfloat0x</code>) and LEB128 codecs (<code>leb128_put</code>, <code>leb128_get</code>) follow the same <code>scalar_manip_t</code> protocol. Base-aware scan proxies include <code>dec_get</code>, <code>hex_get</code>, <code>hex0x_get</code>, <code>oct_get</code>, <code>oct0_get</code>, <code>oct0o_get</code>, <code>bin_get</code>, <code>bin0b_get</code>, <code>base_get&lt;B&gt;</code> (<a class="src" data-src="include/fast_io_core_impl/integers/sto/sto_contiguous.h" data-line="6066">sto_contiguous.h</a>), and <code>hexfloat_get</code> / <code>hexfloat0x_get</code>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>bs</td><td><code>std::size_t</code></td><td>Output radix in <code>[2, 36]</code> for <code>mnp::base&lt;bs&gt;</code> and <code>mnp::base_get&lt;bs&gt;</code>.</td><td>Compile-time verified; uses digits <code>0-9a-z</code> / <code>A-Z</code>.</td></tr>
      <tr><td>uppercase</td><td><code>bool</code></td><td>Emit uppercase hex/base digits (<code>A-F</code>, <code>0X</code>) or <code>TRUE</code>/<code>FALSE</code> for <code>boolalpha</code>.</td><td><code>false</code> by default.</td></tr>
      <tr><td>showbase</td><td><code>bool</code></td><td>Prepend canonical prefix (<code>0x</code>, <code>0b</code>, <code>0o</code>, <code>0</code>).</td><td><code>false</code>; set by <code>hex0x</code>/<code>bin0b</code>/<code>oct0o</code>.</td></tr>
      <tr><td>t / f / b</td><td>Scalar / lvalue ref</td><td>Numeric value for print, or mutable lvalue reference <code>Scalar&amp;</code> for <code>*_get</code> scan proxies.</td><td>Passed by value on print; never allocates.</td></tr>
      <tr><td>prec</td><td><code>std::size_t</code></td><td>Fractional / significant precision for floating-point formatters (<code>fixed</code>, <code>scientific</code>, <code>general</code>, <code>hexfloat</code>).</td><td>Omitted = shortest round-trip Ryu / Grisu-Exact representation.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>scalar_manip_t&lt;Flags, T&gt;</code> satisfying <code>reserve_printable</code> (or <code>context_scannable</code> for <code>*_get</code>).</div>
  <div class="throws"><strong>Throws:</strong> <code>noexcept</code>.</div>
</div>
</div>

<h2 id="width">3. Width, Padding &amp; Alignment</h2>
<p>Width manipulators (<a class="src" data-src="include/fast_io_core_impl/manipulators/width.h" data-line="147">width.h</a>) pad values shorter than <code>n</code> code units without truncating longer output. Placement constants belong to <code>scalar_placement</code> (<code>left</code>, <code>middle</code>, <code>right</code>, <code>internal</code>, <code>none</code>).</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T>
inline constexpr auto mnp::left(T &&t, std::size_t n);
template <typename T, std::integral char_type>
inline constexpr auto mnp::left(T &&t, std::size_t n, char_type ch);
// Analogous overloads: middle(...), right(...), internal(...), and width(scalar_placement, t, n[, ch])
</script>
<div class="api-body">
  <p><code>middle</code> distributes floor(padding/2) code units on the left and the ceiling on the right; <code>internal</code> inserts fill between sign/base prefix and digits.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>placement</td><td><code>mnp::scalar_placement</code></td><td>Runtime alignment policy when calling generic <code>mnp::width(placement, ...)</code>.</td><td><code>none</code> disables runtime padding.</td></tr>
      <tr><td>t</td><td><code>T&amp;&amp;</code> (<code>width_storable</code>)</td><td>Printable scalar or composite expression normalized via <code>width_store</code>.</td><td>Can nest base formatters such as <code>mnp::right(mnp::hex(v), 8, '0')</code>.</td></tr>
      <tr><td>n</td><td><code>std::size_t</code></td><td>Minimum output width in code units; values wider than <code>n</code> emit completely unclipped.</td><td>Required parameter.</td></tr>
      <tr><td>ch</td><td><code>char_type</code></td><td>Explicit fill code unit matching output character type.</td><td>Defaults to ASCII space (<code>' '</code>).</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>width_t&lt;Placement, Storage&gt;</code> or <code>width_runtime_t</code> / <code>width_runtime_ch_t</code>.</div>
  <div class="throws"><strong>Throws:</strong> Conditional <code>noexcept</code> propagating child <code>t</code> normalization only.</div>
</div>
</div>

<h2 id="views">4. Disambiguated Char, Pointer, String &amp; Range Views</h2>
<p><code>fast_io</code> intentionally triggers a <code>static_assert</code> (<a class="src" data-src="include/fast_io_core_impl/io_print_source.h" data-line="81">io_print_source.h</a>) if you pass raw <code>char const*</code> (C-string vs memory address?) or raw signed/unsigned <code>char</code> integers directly, requiring explicit disambiguating views:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T> inline constexpr chvw_t<T> mnp::chvw(T ch) noexcept;
template <std::integral char_type>
inline constexpr basic_os_str<char_type> mnp::os_c_str(char_type const *cstr) noexcept;
template <std::integral char_type>
inline constexpr auto mnp::os_c_str_with_known_size(char_type const *cstr, std::size_t n) noexcept;
template <typename scalar_type> inline constexpr auto mnp::pointervw(scalar_type p) noexcept;
template <typename rg, typename Sep> inline constexpr auto mnp::rgvw(rg &&r, Sep &&sep);
</script>
<div class="api-body">
  <p>Related pointer &amp; range helpers in <a class="src" data-src="include/fast_io_core_impl/integers/pointer.h" data-line="109">pointer.h</a>, <a class="src" data-src="include/fast_io_core_impl/range_view.h" data-line="1343">range_view.h</a>, and <a class="src" data-src="include/fast_io_core_impl/integers/impl.h" data-line="1815">integers/impl.h</a>: <code>os_c_str_or_nullptr</code>, <code>os_c_str_null_terminated</code>, <code>os_c_str_carr</code>, <code>strvw</code>, <code>addrvw</code>, <code>handlevw</code>, <code>fieldptrvw</code>, <code>methodvw</code>, <code>bitfieldvw</code>, <code>cur_src_loc</code>, <code>line_get</code>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>ch</td><td><code>char</code> / character code unit</td><td>Treated explicitly as character text rather than numeric integer value (use <code>static_cast&lt;unsigned&gt;</code> for digits).</td><td><code>nullptr</code> / zero-safe.</td></tr>
      <tr><td>cstr / n</td><td><code>char_type const*</code>, <code>std::size_t</code></td><td>Non-null NUL-terminated OS/C pointer for <code>os_c_str</code> (passing <code>nullptr</code> is <code>= delete</code>; use <code>os_c_str_or_nullptr</code> when null is valid), or explicit byte count <code>n</code>.</td><td><code>os_c_str_with_known_size</code> stops at NUL or <code>n</code>.</td></tr>
      <tr><td>p</td><td>Object / function pointer or handle</td><td>Formatted deterministically as target-width hex address via <code>pointervw</code> / <code>addrvw</code>.</td><td>Raw pointers fail to compile unless wrapped.</td></tr>
      <tr><td>r, sep</td><td><code>std::ranges::input_range</code>, separator literal/view</td><td>Prints every element of range <code>r</code> joined by <code>sep</code> without allocating an intermediate string.</td><td>Forwardable element types reuse nested dispatch.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Lightweight view wrapper forwarding directly through scatter/reserve print paths.</div>
  <div class="throws"><strong>Throws:</strong> View construction is <code>noexcept</code> (or propagates range iterator/copy exceptions in <code>rgvw</code>).</div>
</div>
</div>

<h2 id="combinators">5. Conditional &amp; Packed Semantic Combinators</h2>
<p>When output structure or scan targets depend on runtime booleans or dynamic argument sequences, semantic combinators avoid branching into separate <code>io::print</code> / <code>io::scan</code> instantiations (<a class="src" data-src="include/fast_io_core_impl/manipulators/cond.h" data-line="192">cond.h</a>, <a class="src" data-src="include/fast_io_core_impl/manipulators/pack.h" data-line="311">pack.h</a>).</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T1, typename T2>
inline constexpr auto mnp::cond(bool pred, T1 &&t1, T2 &&t2) noexcept(...);
template <typename T1>
inline constexpr auto mnp::cond(bool pred, T1 &&t1) noexcept(...);

template <typename... Args>
inline constexpr auto mnp::scan_pack(Args &&...args) noexcept(...);
template <typename T1, typename T2>
inline constexpr auto mnp::scan_cond(bool pred, T1 &&t1, T2 &&t2) noexcept(...);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>pred</td><td><code>bool</code></td><td>Selects active arm at runtime (<code>pred ? t1 : t2</code>; single-arg overload defaults false arm to <code>fast_io::io_null</code>).</td><td>Both arms normalize to one canonical value-variant type.</td></tr>
      <tr><td>t1, t2</td><td><code>cond_alias_storable</code> / <code>scan_pack_alias_storable</code></td><td>Print sources or mutable scan targets selected conditionally.</td><td>Uses <code>[[no_unique_address]]</code> when paired with <code>io_null</code>.</td></tr>
      <tr><td>args...</td><td><code>scan_pack_alias_storable...</code></td><td>Tuple of zero or more scan targets executed monotonically via Kleisli sequencing; halts cleanly on first parse error.</td><td>Supports nested <code>scan_pack</code>, <code>scan_cond</code>, and <code>io_null</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>condition&lt;...&gt;</code>, <code>scan_condition&lt;...&gt;</code>, or <code>scan_pack_t&lt;...&gt;</code>.</div>
  <div class="throws"><strong>Throws:</strong> <code>noexcept</code> when normalizing sub-objects is noexcept.</div>
</div>
</div>

<h2 id="codecvt">6. Code-Unit Transcoding Views (<code>code_cvt</code>)</h2>
<p>Convert UTF-8 / UTF-16 / UTF-32 / UTF-EBCDIC / GB18030 / execution-charset sequences lazily on the fly during <code>print</code>, <code>concat_std</code>, or <code>to</code> without allocating an intermediate string (<a class="src" data-src="include/fast_io_core_impl/codecvt/general.h" data-line="671">general.h</a>).</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <encoding_scheme src_scheme = encoding_scheme::execution_charset,
          encoding_scheme dst_scheme = encoding_scheme::execution_charset,
          typename T>
inline constexpr auto mnp::code_cvt(T const &t) noexcept;

template <encoding_scheme src_scheme = encoding_scheme::execution_charset,
          encoding_scheme dst_scheme = encoding_scheme::execution_charset,
          std::integral char_type>
inline constexpr auto mnp::code_cvt_os_c_str(char_type const *cstr) noexcept;
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>src_scheme, dst_scheme</td><td><code>fast_io::encoding_scheme</code></td><td><code>execution_charset</code>, <code>utf_le</code>, <code>utf_be</code>, <code>utf</code>, <code>utf_ebcdic</code>, <code>gb18030</code>.</td><td>Both default to <code>execution_charset</code> (UTF-8 for <code>char8_t</code>, UTF-16/UTF-32 for fixed-width Unicode).</td></tr>
      <tr><td>t / cstr</td><td><code>T const&amp;</code> / <code>char_type const*</code></td><td>Source range/string or C-string whose character code units are transcoded into the destination&rsquo;s character type.</td><td>Replacement character U+FFFD emitted on invalid sequences.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Lazily transcoded scatter/printable wrapper object.</div>
  <div class="throws"><strong>Throws:</strong> <code>noexcept</code> to construct view.</div>
</div>
</div>

<h2 id="indicators-link">7. Execution Indicators in <code>fast_io::mnp</code></h2>
<p>Beyond value formatting, <code>fast_io::mnp</code> houses all three execution indicator families covered in full in Phase 1: temporal async (<code>mnp::async</code> &rarr; <a href="#/sync-async">Sync &amp; Async</a>), thread-pool parallel hints &amp; descriptors (<code>mnp::parallel</code>, <code>parallel_static</code>, <code>parallel_affinity</code>, <code>parallel_numa</code>, <code>parallel_streaming</code>, <code>parallel_grained</code>, <code>parallel_range</code>, <code>parallel_lines</code>, <code>parallel_pipeline</code> &rarr; <a href="#/parallel">Multithreading</a> &amp; <a href="#/parallel-algorithms">Parallel Algorithms</a>), and transactional safety/durability (<code>mnp::tx::{atomic_record, torn_safe, durable, dsync, fsync, fullfsync, persist}</code> &rarr; <a href="#/transactional">Transactional I/O</a> &amp; <a href="#/composition">Composition</a>).</p>

<h2 id="compiled-example">8. Compiled &amp; Verified 15+ Manipulator Showcase</h2>
<p>Compiled and executed on HEAD <code>8eb2fcdc</code> using <code>g++ -std=c++26 -O2 -I include -pthread</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="Exercising numeric, width, views, cond, code_cvt, and scan manipulators">
#include <array>
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

int main()
{
    int x{42};
    double pi{3.14159265};
    std::array<int, 3> arr{10, 20, 30};
    char const *raw_ptr = "fast_io";

    auto line1 = fast_io::concat_std(
        "dec=", mnp::dec(x), " hex=", mnp::hex(x),
        " HEX0X=", mnp::hex0xupper(x), " bin=", mnp::bin0b(x),
        " b36=", mnp::base<36>(1295), " flag=", mnp::boolalpha(true));

    auto line2 = fast_io::concat_std(
        "ch=", mnp::chvw('Z'), " cstr=", mnp::os_c_str(raw_ptr),
        " known=", mnp::os_c_str_with_known_size(raw_ptr, 4),
        " strvw=", mnp::strvw(std::string_view{"view"}),
        " fix=", mnp::fixed(pi, 3), " sci=", mnp::scientific(pi, 2),
        " hflt=", mnp::hexfloat0x(0.5));

    auto line3 = fast_io::concat_std(
        "left=[", mnp::left(42, 5, '.'), "]",
        " mid=[", mnp::middle(42, 5, '_'), "]",
        " right=[", mnp::right(42, 5, '0'), "]",
        " cond=", mnp::cond(false, "NO", "YES"),
        " arr=", mnp::rgvw(arr, ", "));

    auto u8_text = fast_io::u8concat_std(mnp::code_cvt(std::string_view{"UTF"}));

    int a{}, b{}, opt{99};
    unsigned h{};
    std::uint_least32_t b5{};
    std::string_view in_sv{"10 ff 244 -7"};
    fast_io::ibuffer_view ibv{in_sv};
    io::scan(ibv, mnp::scan_pack(a, mnp::hex_get(h), mnp::base_get<5>(b5), mnp::scan_cond(true, b, opt)));

    io::println(line1);
    io::println(line2);
    io::println(line3);
    io::println("code_cvt_bytes=", u8_text.size(), " scan=", a, ",", h, ",", b5, ",", b);
}
</script>
<script type="text/x-code" data-lang="sh" data-title="Observed stdout (g++ 15.2 -std=c++26 -O2)">
dec=42 hex=2a HEX0X=0X2A bin=0b101010 b36=zz flag=true
ch=Z cstr=fast_io known=fast strvw=view fix=3.142 sci=3.14e+00 hflt=0x1p-1
left=[42...] mid=[_42__] right=[00042] cond=YES arr=10, 20, 30
code_cvt_bytes=3 scan=10,255,74,-7
</script>
`
});
