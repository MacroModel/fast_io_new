FIO.page('en', 'tut-format', {
  title: 'Formatting with mnp::*',
  lead: 'Format integers in any base, control floating-point notation and trailing zeroes, align padded columns, and safely print C strings, single characters, pointers, ranges, and conditional values using stateless fast_io::mnp wrappers.',
  badges: [
    { text: 'Zero Sticky Flags', kind: 'ok' },
    { text: 'Live Playground', kind: 'info' }
  ],
  html: String.raw`
<h2 id="why-stateless">1. Per-Argument Formatting Without Sticky Stream State</h2>
<p>In <code>fast_io</code>, formatting never mutates a hidden stream flag. Every wrapper in <code>fast_io::mnp</code> applies strictly to the single value wrapped inside it. Printing <code>mnp::hex(42)</code> followed by <code>10</code> prints <code>2a</code> then decimal <code>10</code> — safe across functions, loops, and threads.</p>

<h2 id="integer-bases">2. Integer Bases &amp; Booleans</h2>
<p>Wrap any integer in a base helper (optionally adding <code>0x</code>/<code>0b</code>/<code>0o</code> prefixes or uppercase digits), or wrap a <code>bool</code> in <code>mnp::boolalpha</code> to print <code>true</code>/<code>false</code> instead of <code>1</code>/<code>0</code>:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Common base helpers (with optional <bool shbase = false, bool full = false> on base/hex/dec/oct/bin):
auto mnp::dec(t);           // base 10
auto mnp::hex(t);           // base 16 lowercase (e.g. 2a)
auto mnp::hexupper(t);      // base 16 uppercase (e.g. 2A)
auto mnp::hex0x(t);         // 0x2a
auto mnp::hex0xupper(t);    // 0X2A
auto mnp::oct(t);           // base 8 (52); oct0(t) -> 052; oct0o(t) -> 0o52
auto mnp::bin(t);           // base 2 (101010); bin0b(t) -> 0b101010

template <std::size_t bs, bool shbase = false, bool full = false, bool oct_c2y = false, typename Scalar>
auto mnp::base(Scalar t) noexcept;       // lowercase digits in radix 2..36

template <std::size_t bs, bool shbase = false, bool full = false, bool oct_c2y = false, typename Scalar>
auto mnp::baseupper(Scalar t) noexcept;  // uppercase digits in radix 2..36

template <bool upper = false>
auto mnp::boolalpha(bool b) noexcept;    // "true"/"false", or "TRUE"/"FALSE" when upper=true
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Values</th><th>Meaning</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td><code>bs</code></td><td><code>std::size_t</code></td><td>Output radix between <code>2</code> and <code>36</code>.</td><td>Required on <code>base</code> / <code>baseupper</code>; checked at compile time.</td></tr>
      <tr><td><code>shbase</code></td><td><code>bool</code></td><td>Prepends radix prefix (<code>0x</code>, <code>0b</code>, <code>0</code>/<code>0o</code>; <code>0[bs]</code> for other bases).</td><td>Defaults to <code>false</code>; preset to <code>true</code> by <code>hex0x</code>, <code>bin0b</code>, <code>oct0o</code>.</td></tr>
      <tr><td><code>full</code></td><td><code>bool</code></td><td>Zero-fills output to the full width of the integer type.</td><td>Defaults to <code>false</code>.</td></tr>
      <tr><td><code>oct_c2y</code></td><td><code>bool</code></td><td>Uses modern <code>0o</code> octal prefix when <code>shbase</code> is enabled.</td><td>Defaults to <code>false</code> (<code>true</code> in <code>oct0o</code>).</td></tr>
      <tr><td><code>upper</code></td><td><code>bool</code></td><td>Emits uppercase <code>TRUE</code>/<code>FALSE</code> on <code>boolalpha&lt;true&gt;</code>.</td><td>Defaults to <code>false</code>.</td></tr>
      <tr><td><code>t</code> / <code>b</code></td><td>Integer / <code>bool</code></td><td>Scalar value to format.</td><td>Passed by value; never alters surrounding arguments.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Lightweight formatting wrapper passed directly to <code>io::print</code>, <code>io::println</code>, <code>concat_std</code>, or <code>io::to</code>.</div>
  <div class="throws"><strong>Throws:</strong> <code>noexcept</code>.</div>
</div>
</div>

<h2 id="floating-point">3. Floating-Point Formatting &amp; Precision</h2>
<p>By default, printing a <code>double</code> emits its shortest exact round-trip representation. Use <code>fixed</code>, <code>scientific</code>, <code>general</code>, <code>decimal</code>, or <code>hexfloat</code> / <code>hexfloat0x</code> (plus <code>comma_*</code> variants for comma decimal separators) to pick notation and precision:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Shortest round-trip notation (1 argument) or explicit precision (2 arguments):
auto mnp::general(f);     auto mnp::general(f, prec);
auto mnp::decimal(f);     auto mnp::decimal(f, prec);
auto mnp::fixed(f);       auto mnp::fixed(f, prec);
auto mnp::scientific(f);  auto mnp::scientific(f, prec);
auto mnp::hexfloat(f);    auto mnp::hexfloat(f, prec);
auto mnp::hexfloat0x(f);  auto mnp::hexfloat0x(f, prec);

// Preserve trailing zeroes in fixed mode:
// mnp::fixed<mnp::floating_precision::fractional_preserve_trailing_zero>(f, prec)
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Values</th><th>Meaning</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td><code>f</code></td><td><code>float</code>, <code>double</code>, <code>long double</code>, etc.</td><td>Floating-point value to format.</td><td>Required.</td></tr>
      <tr><td><code>prec</code></td><td><code>std::size_t</code></td><td>Fractional digit count (<code>fixed</code>/<code>scientific</code>) or significant digits (<code>general</code>/<code>decimal</code>/<code>hexfloat</code>).</td><td>Omitted = shortest exact round-trip spelling.</td></tr>
      <tr><td><code>precision_mode</code> (template)</td><td><code>mnp::floating_precision</code></td><td>Selects whether insignificant trailing zeroes are trimmed or kept (<code>fractional_preserve_trailing_zero</code>).</td><td>Default <code>fixed(1.0, 2)</code> trims trailing zeroes to <code>1</code>; use <code>fractional_preserve_trailing_zero</code> to get <code>1.00</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Floating-point formatting wrapper; also works with <code>comma_fixed</code>, <code>comma_scientific</code>, <code>comma_general</code>, <code>comma_decimal</code>, and <code>comma_hexfloat</code>.</div>
  <div class="throws"><strong>Throws:</strong> <code>noexcept</code>.</div>
</div>
</div>

<div class="callout warn">
  <p class="callout-title">Watch out for trailing zeroes in mnp::fixed(x, n)</p>
  <p>By default, <code>mnp::fixed(1.0, 2)</code> rounds to 2 decimal places and trims trailing zeroes, outputting <code>1</code>. Whenever you need fixed-width columns like <code>1.00</code>, pass <code>mnp::fixed&lt;mnp::floating_precision::fractional_preserve_trailing_zero&gt;(1.0, 2)</code> (or <code>fmt::print&lt;"{:.2f}"&gt;(1.0)</code>).</p>
</div>

<h2 id="width-align">4. Width, Alignment &amp; Padding</h2>
<p>Pad values to at least <code>n</code> code units without truncating longer outputs. You can nest base or float formatters directly inside alignment helpers:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto mnp::left(t, std::size_t n);
auto mnp::left(t, std::size_t n, Char fill_ch);
// Same overloads for: right(...), middle(...), internal(...)

auto mnp::width(mnp::scalar_placement placement, t, std::size_t n);
auto mnp::width(mnp::scalar_placement placement, t, std::size_t n, Char fill_ch);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Values</th><th>Meaning</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td><code>placement</code></td><td><code>mnp::scalar_placement</code></td><td>Runtime alignment choice: <code>left</code>, <code>middle</code>, <code>right</code>, <code>internal</code>, or <code>none</code>.</td><td>Only used on <code>mnp::width(...)</code>.</td></tr>
      <tr><td><code>t</code></td><td>Printable value or <code>mnp::*</code></td><td>Value or nested formatter to align (e.g., <code>mnp::right(mnp::hex(v), 8, '0')</code>).</td><td>Never clipped if formatted length exceeds <code>n</code>.</td></tr>
      <tr><td><code>n</code></td><td><code>std::size_t</code></td><td>Minimum output width in code units.</td><td><code>middle</code> puts <code>floor(pad / 2)</code> fill units on the left and the rest on the right; <code>internal</code> pads after signs.</td></tr>
      <tr><td><code>fill_ch</code></td><td>Character matching stream</td><td>Padding character inserted to reach width <code>n</code>.</td><td>Defaults to ASCII space (<code>' '</code>).</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Width-padded formatting wrapper.</div>
  <div class="throws"><strong>Throws:</strong> Conditional <code>noexcept</code> depending only on wrapping <code>t</code>.</div>
</div>
</div>

<h2 id="text-ptr-views">5. Characters, C Strings, Ranges, Pointers &amp; Conditionals</h2>
<p>To prevent accidental bugs (like printing a <code>char const*</code> pointer address when you meant text, or printing <code>'A'</code> as <code>65</code>), <code>fast_io</code> asks you to pick explicit view helpers:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto mnp::chvw(Char ch) noexcept;                                     // character text ('A')
auto mnp::os_c_str(Char const *cstr) noexcept;                        // non-null C string
auto mnp::os_c_str(Char const *cstr, std::size_t max_n) noexcept;     // bounded C string
auto mnp::os_c_str_or_nullptr(Char const *cstr) noexcept;             // prints nothing if null
auto mnp::strvw(Range &&r) noexcept;                                  // contiguous range/string view
auto mnp::pointervw(Ptr p) noexcept;                                  // hex pointer address
auto mnp::addrvw(Integral addr) noexcept;                             // full-width hex address
auto mnp::rgvw(InputRange &&r, Sep &&sep);                            // elements joined by sep
auto mnp::cond(bool pred, T1 &&if_true, T2 &&if_false);               // conditional branch
auto mnp::cond(bool pred, T1 &&if_true);                              // emits nothing if false
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>ch</code></td><td>Character value</td><td>Code unit printed as text rather than an integer.</td><td>Passing raw <code>char</code> directly fails to compile to avoid ambiguity.</td></tr>
      <tr><td><code>cstr, max_n</code></td><td><code>Char const*</code>, <code>std::size_t</code></td><td>Pointer to NUL-terminated C string; optional maximum scan bound <code>max_n</code>.</td><td>Passing <code>nullptr</code> to <code>os_c_str</code> is rejected at compile time; use <code>os_c_str_or_nullptr</code> if nullable.</td></tr>
      <tr><td><code>p / addr</code></td><td>Pointer / integer</td><td>Pointer or integer address printed as full-width hex (<code>0x0000...</code>) without dereferencing.</td><td>Raw pointers do not compile unless wrapped in <code>pointervw</code> or <code>os_c_str</code>.</td></tr>
      <tr><td><code>r, sep</code></td><td>Range, separator</td><td>Any iterable range (array, vector, set) printed element-by-element separated by <code>sep</code>.</td><td>Prints directly with zero intermediate string allocation.</td></tr>
      <tr><td><code>pred, if_true, if_false</code></td><td><code>bool</code>, printable arms</td><td>Chooses which branch to emit at runtime inside a single <code>print</code> call.</td><td>Need escaped/quoted debug strings instead? Include <code>&lt;fast_io_format/format.h&gt;</code> and use <code>fmt::print&lt;"{:?}"&gt;(s)</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Non-owning formatting helper wrapper.</div>
  <div class="throws"><strong>Throws:</strong> View construction is <code>noexcept</code> (except if iterating <code>rgvw</code> or normalizing <code>cond</code> branches throws).</div>
</div>
</div>

<h2 id="interactive-format">6. Interactive Formatting Playground</h2>
<p>Experiment live with <code>mnp::left</code>, <code>mnp::fixed</code>, <code>mnp::hex</code>, and <code>mnp::hexupper</code> below:</p>
<div class="fio-widget" data-widget="playground" data-config='{"preset":"stream-print","arg1":"VAL=","arg1Fmt":"left","arg1Width":8,"arg1Fill":"_","arg2":"3.14159","arg2Fmt":"fixed","arg2Prec":2}'></div>

<h2 id="compiled-example">7. Compiled &amp; Verified Formatting Showcase</h2>
<p>Compiled and executed with <code>g++ -std=c++26 -O2 -Wall -Wextra -I include -pthread</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_format_demo.cc">
#include <array>
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_format/format.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

int main()
{
	int v{42};
	double pi{3.14159265};

	// 1. Bases & boolalpha
	io::println("dec=", mnp::dec(v),
				" hex=", mnp::hex(v),
				" hexupper=", mnp::hexupper(v),
				" hex0x=", mnp::hex0x(v),
				" oct0o=", mnp::oct0o(v),
				" bin0b=", mnp::bin0b(v),
				" base36=", mnp::baseupper<36>(1295),
				" flag=", mnp::boolalpha(true));

	// 2. Floating-point modes + trailing-zero preservation
	io::println("general=", mnp::general(pi, 4),
				" fixed_trim=", mnp::fixed(1.0, 2),
				" fixed_keep=", mnp::fixed<mnp::floating_precision::fractional_preserve_trailing_zero>(1.0, 2),
				" fixed_pi=", mnp::fixed(pi, 3),
				" sci=", mnp::scientific(pi, 2),
				" hexfloat=", mnp::hexfloat0x(0.5));

	// 3. Width & alignment
	io::println("left=[", mnp::left(42, 6, '.'), "]",
				" mid=[", mnp::middle(42, 6, '_'), "]",
				" right=[", mnp::right(42, 6, '0'), "]",
				" internal=[", mnp::internal(-42, 6, '0'), "]");

	// 4. Text, char, pointers, ranges, cond + fmt debug escaping
	char const *cstr = "fast_io";
	std::array<int, 3> nums{10, 20, 30};
	void const *nullp{nullptr};
	io::println("ch=", mnp::chvw('A'),
				" cstr=", mnp::os_c_str(cstr),
				" known=", mnp::os_c_str(cstr, 4),
				" sv=", mnp::strvw(std::string_view{"slice"}),
				" nullp=", mnp::pointervw(nullp),
				" addr=", mnp::addrvw(0x2aU),
				" cond=", mnp::cond(v > 0, "POS", "NEG"),
				" list=[", mnp::rgvw(nums, ", "), "]");
	fast_io::fmt::print<"debug_escape={:?}\n">(std::string_view{"line1\t\"ok\"\n"});
}
</script>
<script type="text/x-code" data-lang="text" data-title="Observed output">
dec=42 hex=2a hexupper=2A hex0x=0x2a oct0o=0o52 bin0b=0b101010 base36=ZZ flag=true
general=3.142 fixed_trim=1 fixed_keep=1.00 fixed_pi=3.142 sci=3.14e+00 hexfloat=0x1p-1
left=[42....] mid=[__42__] right=[000042] internal=[-00042]
ch=A cstr=fast_io known=fast sv=slice nullp=0x0000000000000000 addr=0x0000002a cond=POS list=[10, 20, 30]
debug_escape="line1\t\"ok\"\n"
</script>

<div class="callout note">
  <p class="callout-title">Want to know how it works?</p>
  <p>Next up in the User Guide: <a href="#/tut-strings">Strings, Concatenation &amp; to</a>. To see how <code>mnp::*</code> wrappers work without hidden heap allocations or how to write your own manipulator wrappers, read <a href="#/manipulators">Manipulator Protocol &amp; Custom Wrappers</a>.</p>
</div>
`
});
