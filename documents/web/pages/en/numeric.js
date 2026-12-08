FIO.page('en', 'numeric', {
  title: 'Numeric Formatting & Parsing Algorithms',
  lead: 'How fast_io implements allocation-free integer and IEEE/extended floating-point formatting and parsing using JEAIII, Champagne-Lemire AVX-512, uprsv, DA, Dragonbox, Ryu fixed tables, Clinger fast paths, and SWAR digit scanning.',
  badges: [
    { kind: 'accent', text: 'Zero-Allocation Numeric Engine' },
    { kind: 'info', text: 'JEAIII · DA · Dragonbox · Ryu' },
    { kind: 'ok', text: 'binary16 .. binary128 + x87' }
  ],
  html: String.raw`
<div class="callout note">
  <p class="callout-title">Just want to format numbers, hex, or fixed decimals in your app?</p>
  <p>This developer page explains the internal integer and floating-point conversion algorithms. For practical formatting and alignment recipes with <code>mnp::hex</code>, <code>mnp::fixed</code>, and <code>mnp::right</code>, see <a href="#/tut-format">Format Numbers &amp; Alignment</a> in the User Guide.</p>
</div>

<h2 id="int-formatting">1. Integer Formatting: JEAIII, Champagne-Lemire SIMD, <code>uprsv</code>, and Exact Length</h2>
<p>Integer emission in <a class="src" data-src="include/fast_io_core_impl/integers/impl.h" data-line="5000">integers/impl.h</a> operates inside compile-time reserved bounds with zero heap allocations and selects the fastest representation for the base, character set, and ISA:</p>
<ul>
  <li><strong>Power-of-two bases (2, 4, 8, 16, 32)</strong> (<a class="src" data-src="include/fast_io_core_impl/integers/impl.h" data-line="5000">impl.h:5000</a>, <a class="src" data-src="include/fast_io_core_impl/integers/uprsv/hex.h" data-line="12">uprsv/hex.h</a>): emit digits directly via bit masking and lookup tables with zero integer divisions.</li>
  <li><strong>Scalar base-10 engine (JEAIII)</strong> (<a class="src" data-src="include/fast_io_core_impl/integers/jeaiii_method.h" data-line="11">jeaiii_method.h</a>): splits multi-word integers at <code>10^8</code> boundaries and converts two digits at a time from a 100-entry compile-time pair table (<code>jeaiii_tables_cache</code>) using reciprocal fixed-point multiplies instead of hardware <code>div</code> instructions.</li>
  <li><strong>AVX-512 decimal vector engine (Champagne-Lemire)</strong> (<a class="src" data-src="include/fast_io_core_impl/integers/champagne_lemire.h" data-line="13">champagne_lemire.h</a>): when compiled with AVX-512 <code>IFMA</code> + <code>VBMI</code> + <code>BW</code> + <code>VL</code> targeting 64-bit ASCII/UTF-8 destinations, it computes exact decimal lengths via <code>(bit_width * 1233) &gt;&gt; 12</code> (plus one power-of-ten threshold comparison) and emits 16 digits in parallel with <code>vpmadd52*</code> and <code>vpermi2varqi512</code>; constant evaluation cleanly stays on JEAIII.</li>
  <li><strong><code>uprsv</code> &amp; exact layout calculation</strong> (<a class="src" data-src="include/fast_io_core_impl/integers/uprsv/impl.h" data-line="12">uprsv/impl.h</a>, <a class="src" data-src="include/fast_io_core_impl/integers/itoa_precise_length.h" data-line="24">itoa_precise_length.h</a>): <code>uprsv</code> unrolls 8-digit blocks without branches, while <code>itoa_precise_layout</code> calculates exact <code>sign_size + prefix_size + digits_size</code> upfront (e.g., <code>itoa_jeaiii_decimal_digits_u32</code>) so <code>concat_std</code> and bounded regions allocate/check exact byte counts before formatting.</li>
</ul>

<h2 id="int-parsing">2. Integer Parsing (<code>sto</code> SWAR &amp; Non-Throwing <code>parse_by_scan</code>)</h2>
<p>Numeric scanning lives in <a class="src" data-src="include/fast_io_core_impl/integers/sto/sto_contiguous.h" data-line="10">sto_contiguous.h</a> and exposes two frontends over identical parsing kernels:</p>
<ul>
  <li><strong><code>io::parse_by_scan(first, last, args...)</code></strong>: parses contiguous memory spans with zero exceptions and returns <code>parse_result{iter, parse_code}</code> directly (<code>parse_code::ok</code> = 0, <code>overflow</code> = 4 on integer range exceedance).</li>
  <li><strong><code>io::scan</code> / <code>pscan</code> / <code>rscan</code></strong>: runs resumable context state machines across arbitrary buffer refills and translates failures into <code>fast_io::error</code>.</li>
  <li><strong>SWAR &amp; base tables</strong>: ASCII bases convert digits through a 256-entry compile-time lookup table (<code>sto_ascii_digit_table</code>), accumulate multi-digit SWAR chunks on contiguous decimal/hex spans, detect multiplication/addition overflow per digit in <code>sto_mul_base_add</code> (<a class="src" data-src="include/fast_io_core_impl/integers/sto/sto_contiguous.h" data-line="666">L666</a>), and support non-ASCII execution charsets via <code>sto_other_execution_digit_lookup</code>.</li>
</ul>

<h2 id="float-formatting">3. Floating-Point Formatting: DA, Dragonbox, Ryu Fixed &amp; Wide Layouts</h2>
<p>Floating-point formatting in <a class="src" data-src="include/fast_io_unit/floating/impl.h" data-line="17">floating/impl.h</a> dispatches statically across exact IEEE and extended formats without runtime <code>snprintf</code> or heap buffers:</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Mode / Format</th><th>Internal Engine</th><th>Header Source</th><th>Guarantee &amp; Representation Coverage</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>Shortest round-trip</strong><br/>(default / <code>mnp::general</code>)</td>
      <td><strong>DA</strong> + <strong>Dragonbox</strong> + <code>da::ascii</code></td>
      <td><a class="src" data-src="include/fast_io_unit/floating/da/compute.h" data-line="1">da/compute.h</a><br/><a class="src" data-src="include/fast_io_unit/floating/dragonbox/impl.h" data-line="1">dragonbox/impl.h</a></td>
      <td>Guarantees shortest decimal string inside exact rounding cell <code>R(x)</code> / <code>R2(x)</code> (proving only coarse <code>J*10^(d+1)</code> or fine <code>(10*I+D)*10^d</code> grids exist); <code>da/ascii.h</code> converts 8/16 digits division-free using reciprocal constants.</td>
    </tr>
    <tr>
      <td><strong>Fixed &amp; Precision</strong><br/>(<code>mnp::fixed</code>, <code>scientific</code>)</td>
      <td><strong>Ryu Print</strong> + precision prefix tables</td>
      <td><a class="src" data-src="include/fast_io_unit/floating/ryu/float64fixed_full_table.h" data-line="1">ryu/float64fixed_full_table.h</a><br/><a class="src" data-src="include/fast_io_unit/floating/dragonbox/precision_pow5_prefix.h" data-line="1">precision_pow5_prefix.h</a></td>
      <td>Exact arbitrary-precision decimal digit blocks for requested trailing digit counts with correct round-to-even carries.</td>
    </tr>
    <tr>
      <td><strong>Wide &amp; Special FP</strong><br/>(x87 80-bit, 128-bit, IBM dd)</td>
      <td>Exact decimal expansion &amp; dyadic reduction</td>
      <td><a class="src" data-src="include/fast_io_unit/floating/impl.h" data-line="72">floating/impl.h:72</a></td>
      <td>Covers <code>binary16</code>, <code>bfloat16</code>, <code>binary32</code>, <code>binary64</code>, little-endian x87 <code>binary80</code>, IEEE <code>binary128</code>, and PowerPC IBM double-double (reducing two <code>binary64</code> lanes to one exact dyadic first).</td>
    </tr>
    <tr>
      <td><strong>Hexfloat &amp; Localized</strong><br/>(<code>mnp::hexfloat</code>, <code>comma_*</code>)</td>
      <td>Exact bit-punning nibble emitter</td>
      <td><a class="src" data-src="include/fast_io_unit/floating/hexfloat.h" data-line="1">hexfloat.h</a><br/><a class="src" data-src="include/fast_io_unit/floating/lc_impl.h" data-line="1">lc_impl.h</a></td>
      <td>Lossless hexadecimal exponent output (e.g., <code>1p-1</code>) plus localized/comma-grouped digit formatting.</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="float-parsing">4. Floating-Point Parsing (<code>decfloat.h</code> &amp; <code>hexfloat.h</code>)</h2>
<p>Floating-point parsing in <a class="src" data-src="include/fast_io_unit/floating/decfloat.h" data-line="14">decfloat.h</a> guarantees exact round-to-nearest-even decoding back into every supported IEEE and extended carrier layout (<code>binary16</code>, <code>bfloat16</code>, <code>binary32</code>, <code>binary64</code>, x87 <code>binary80</code>, <code>binary128</code>, IBM double-double):</p>
<ul>
  <li><strong>Clinger fast path</strong> (<a class="src" data-src="include/fast_io_unit/floating/decfloat.h" data-line="33">decfloat.h:33–50</a>): small exact decimal significands and exponents below the compiled <code>scan_decfloat_clinger_max_mantissa_table</code> threshold resolve with a single floating multiply/divide.</li>
  <li><strong>Eisel-Lemire &amp; exact fallback</strong> (<a class="src" data-src="include/fast_io_unit/floating/decfloat.h" data-line="4">decfloat.h</a>): wide 128-bit power-of-10 approximations (<code>wide_ryu_cache.h</code>) resolve virtually all 64/80/128-bit inputs without allocation, falling back to exact integer comparison only at exact half-way ties.</li>
  <li><strong>Special values &amp; hexfloats</strong> (<a class="src" data-src="include/fast_io_unit/floating/hexfloat.h" data-line="142">hexfloat.h:142–260</a>): parses case-insensitive <code>inf</code>/<code>infinity</code>, <code>nan</code>, quiet/signaling <code>nan(ind)</code>/<code>nan(snan)</code>, and arbitrary <code>0x1.fp-1</code> literals.</li>
</ul>

<h2 id="numeric-api">5. Core Numeric Manipulator &amp; Parse API Reference</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 1. Radix & integer manipulators (namespace fast_io::mnp)
template <std::size_t bs, bool uppercase = false, bool showbase = false, scalar_type T>
inline constexpr auto base(T t) noexcept;
// Concrete aliases: dec(t), hex(t), hexupper(t), hex0x(t), hex0xupper(t), bin(t), oct(t)

// 2. Floating-point manipulators (namespace fast_io::mnp)
// decimal(f), general(f[, prec]), fixed(f[, prec]), scientific(f[, prec]), hexfloat(f[, prec])

// 3. Non-throwing contiguous parsing (namespace fast_io::io)
template <typename CharT, typename... Args>
inline constexpr parse_result<CharT const *> parse_by_scan(CharT const *first, CharT const *last, Args &&...args) noexcept;
// Paired with scan proxies: dec_get, hex_get, hex0x_get, base_get<B>, hexfloat_get
</script>
<div class="api-body">
  <p>Namespaces: <code>fast_io::mnp</code>, <code>fast_io::io</code>. Sources: <a class="src" data-src="include/fast_io_core_impl/integers/impl.h" data-line="6127">integers/impl.h</a>, <a class="src" data-src="include/fast_io_core_impl/integers/sto/sto_contiguous.h" data-line="6066">sto_contiguous.h</a>, <a class="src" data-src="include/fast_io_unit/floating/impl.h" data-line="2512">floating/impl.h</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>bs</td><td><code>std::size_t</code></td><td>Compile-time radix in <code>[2, 36]</code> for <code>mnp::base&lt;bs&gt;</code> and <code>mnp::base_get&lt;bs&gt;</code>.</td><td>Emits prefix bracket notation such as <code>0[36]...</code> when <code>showbase = true</code> or generic prefix applies.</td></tr>
      <tr><td>prec</td><td><code>std::size_t</code></td><td>Optional precision digits for <code>fixed</code>, <code>scientific</code>, <code>general</code>, and <code>hexfloat</code>.</td><td>Omitting precision yields the exact shortest round-trip representation.</td></tr>
      <tr><td>first, last</td><td><code>CharT const *</code></td><td>Contiguous half-open source character range for <code>io::parse_by_scan</code>.</td><td>Never reads past <code>last</code>; handles EOF/overflow cleanly via <code>parse_code</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Manipulators return lightweight value wrappers satisfying <code>reserve_printable</code> / <code>scannable</code>; <code>parse_by_scan</code> returns <code>{iter, code}</code>.</div>
  <div class="throws"><strong>Throws:</strong> Manipulator builders and <code>parse_by_scan</code> are strictly <code>noexcept</code>; <code>io::scan</code> and <code>io::to&lt;T&gt;</code> throw <code>fast_io::error</code> on overflow or invalid syntax.</div>
</div>
</div>

<h2 id="verified-example">6. Compiled &amp; Verified C++26 Numeric Example</h2>
<p>Compiled and executed on Linux x86-64 with <code>g++ -std=c++26 -O2 -I include -pthread</code>, verifying compile-time JEAIII digit counting (<code>static_assert</code>), base-10/16/2/36 formatting, non-throwing <code>parse_by_scan</code> overflow detection (<code>parse_code::overflow == 4</code>), DA/Dragonbox shortest round-trip equivalence (<code>0.1 + 0.2</code>), Ryu fixed/scientific output, hexfloat, and 80-bit <code>long double</code>:</p>

<script type="text/x-code" data-lang="cpp" data-title="Verified integer/float formatting & parsing (C++26)">
#include <string>
#include <string_view>
#include <cstdint>
#include <fast_io.h>
#include <fast_io_core_impl/integers/itoa_precise_length.h>

constexpr auto consteval_len_check() noexcept
{
    return fast_io::details::itoa_jeaiii_decimal_digits_u32(123456789u);
}
static_assert(consteval_len_check() == 9u);

int main()
{
    using namespace fast_io;
    namespace mnp = fast_io::mnp;

    std::uint64_t big{18446744073709551615ull};
    auto s_dec = fast_io::concat_std(big);
    auto s_hex = fast_io::concat_std(mnp::hex0xupper(0xdeadbeefu));
    auto s_bin = fast_io::concat_std(mnp::bin(0b101101u));
    auto s_b36 = fast_io::concat_std(mnp::base<36, true>(123456789u));

    std::uint32_t parsed_hex{};
    std::string_view hx{"0xCAFE42"};
    auto [end1, code1] = io::parse_by_scan(hx.data(), hx.data() + hx.size(), mnp::hex0x_get(parsed_hex));

    std::uint8_t tiny{};
    std::string_view ov{"999"};
    auto [end2, code2] = io::parse_by_scan(ov.data(), ov.data() + ov.size(), tiny);

    double pi_val{3.141592653589793};
    double sub_val{0.1 + 0.2};
    auto fp_short = fast_io::concat_std(sub_val);
    auto fp_rt = io::to<double>(fp_short);
    auto fp_fixed = fast_io::concat_std(mnp::fixed(pi_val, 4));
    auto fp_sci = fast_io::concat_std(mnp::scientific(1234.5, 3));
    auto fp_hex = fast_io::concat_std(mnp::hexfloat(0.5));
    long double ld{0.3L};
    auto ld_short = fast_io::concat_std(ld);

    io::println("dec=", s_dec, " hex=", s_hex, " bin=", s_bin, " b36=", s_b36);
    io::println("hex_val=", parsed_hex, " code1=", static_cast<unsigned>(code1),
                " ov_code=", static_cast<unsigned>(code2));
    io::println("short=", fp_short, " exact_rt=", (fp_rt == sub_val),
                " fixed=", fp_fixed, " sci=", fp_sci,
                " hexfloat=", fp_hex, " ld=", ld_short);
}
</script>
<script type="text/x-code" data-lang="text" data-title="Actual Program Output (GCC 15.2 -std=c++26)">
dec=18446744073709551615 hex=0XDEADBEEF bin=101101 b36=0[36]21i3v9
hex_val=13303362 code1=0 ov_code=4
short=0.30000000000000004 exact_rt=1 fixed=3.1416 sci=1.234e+03 hexfloat=1p-1 ld=0.3
</script>
`
});
