FIO.page('en', 'tut-strings', {
  title: 'Strings, Concatenation & to',
  lead: 'Build std::string and fast_io::string values directly via concat_std and concat_fast_io, convert numbers and text cleanly with io::to<T> and wide/UTF variants, and reuse buffers without heap churn via io::inplace_to.',
  badges: [
    { text: 'User Guide', kind: 'ok' },
    { text: 'Live Playground', kind: 'info' }
  ],
  html: String.raw`
<h2 id="concat-vs-to">1. Building Full Strings vs. Parsing Tokens (<code>concat_std</code> vs. <code>io::to</code>)</h2>
<p>When turning numbers and text into values in memory, choose between two distinct operations depending on whether you want <strong>full string concatenation</strong> or <strong>value conversion</strong>:</p>
<ul>
  <li><strong>Want a complete string with all spaces and newlines preserved?</strong> Call <code>fast_io::concat_std(...)</code> (for <code>std::string</code>) or <code>fast_io::concat_fast_io(...)</code> (for <code>fast_io::string</code>).</li>
  <li><strong>Want to parse a number, hex integer, or whitespace-delimited token?</strong> Call <code>fast_io::io::to&lt;T&gt;(...)</code> (or <code>io::inplace_to</code> to reuse existing storage).</li>
</ul>

<div class="callout warn">
  <p class="callout-title">Critical Pitfall: io::to&lt;std::string&gt; stops at whitespace (and avoid legacy fast_io::concat)</p>
  <p><code>io::to&lt;std::string&gt;("user=", "alice", " score=", 99)</code> formats the fragments and parses a <code>std::string</code> token, so it stops at the space and returns only <code>"user=alice"</code>! Always use <code>fast_io::concat_std(...)</code> or <code>fast_io::concat_fast_io(...)</code> when building full strings. Never use the deprecated <code>fast_io::concat(...)</code> name — always name <code>concat_std</code> or <code>concat_fast_io</code> explicitly.</p>
</div>

<h2 id="concat-std-fast-io">2. String Concatenation: <code>concat_std</code>, <code>concatln_std</code> &amp; <code>concat_fast_io</code></h2>
<p>Include <code>&lt;string&gt;</code> before <code>&lt;fast_io.h&gt;</code> to unlock <code>fast_io::concat_std</code> (and <code>&lt;fast_io_dsal/string.h&gt;</code> for <code>fast_io::concat_fast_io</code>). Both size the result upfront instead of reallocating repeatedly as you append parts:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Build std::basic_string<Char> (<string> before <fast_io.h>):
auto fast_io::concat_std(Args &&...args);     // std::string
auto fast_io::wconcat_std(Args &&...args);    // std::wstring
auto fast_io::u8concat_std(Args &&...args);   // std::u8string
auto fast_io::u16concat_std(Args &&...args);  // std::u16string
auto fast_io::u32concat_std(Args &&...args);  // std::u32string
// Append trailing '\n': concatln_std, wconcatln_std, u8concatln_std, u16concatln_std, u32concatln_std

// Build fast_io::basic_string<Char> (<fast_io_dsal/string.h>):
template <typename Char, typename... Args>
auto fast_io::basic_concat_fast_io(Args &&...args);
auto fast_io::concat_fast_io(Args &&...args); // + w/u8/u16/u32 and concatln_fast_io

// Compile-time format string version (<fast_io_format/format.h>):
template <basic_fixed_string Fmt, typename... Args>
auto fast_io::fmt::concat_std(Args &&...arguments);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>Char</code></td><td>Character type</td><td>Target code-unit type on <code>basic_concat_fast_io&lt;Char&gt;</code> (<code>char</code>, <code>wchar_t</code>, <code>char8_t</code>, <code>char16_t</code>, <code>char32_t</code>).</td><td>Fixed automatically by <code>w</code>/<code>u8</code>/<code>u16</code>/<code>u32</code> prefixes on convenience wrappers.</td></tr>
      <tr><td><code>Fmt</code></td><td>Compile-time format literal</td><td>Template string literal using <code>{}</code> or <code>{:spec}</code> on <code>fmt::concat_std&lt;Fmt&gt;</code> (or <code>fmt::concatf_std&lt;Fmt&gt;</code> for <code>%</code> syntax).</td><td>Runtime array strings are deleted at compile time.</td></tr>
      <tr><td><code>args...</code> / <code>arguments...</code></td><td>Printable values</td><td>Zero or more values, strings, or <code>mnp::*</code> manipulators matching the output character width.</td><td>Preserves every space, tab, and newline; <code>concatln_*</code> appends <code>'\n'</code> at the end.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>std::basic_string&lt;Char&gt;</code> (for <code>*_std</code>) or <code>fast_io::basic_string&lt;Char&gt;</code> (for <code>*_fast_io</code>). Works in <code>constexpr</code> contexts too.</div>
  <div class="throws"><strong>Throws:</strong> Allocator or formatting exceptions if memory allocation fails.</div>
</div>
</div>

<h2 id="to-conversion">3. Converting Values: <code>io::to&lt;T&gt;</code> &amp; Wide/UTF Variants</h2>
<p><code>fast_io::io::to&lt;T&gt;(args...)</code> formats its arguments and immediately parses the resulting character sequence into type <code>T</code> (for example, turning formatted digits into an integer at compile time or runtime):</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename Char, typename T, typename... Args>
constexpr T fast_io::io::basic_to(Args &&...args);

template <typename T, typename... Args> constexpr T fast_io::io::to(Args &&...args);    // char
template <typename T, typename... Args> constexpr T fast_io::io::wto(Args &&...args);   // wchar_t
template <typename T, typename... Args> constexpr T fast_io::io::u8to(Args &&...args);  // char8_t
template <typename T, typename... Args> constexpr T fast_io::io::u16to(Args &&...args); // char16_t
template <typename T, typename... Args> constexpr T fast_io::io::u32to(Args &&...args); // char32_t
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>Char</code></td><td>Intermediate character type</td><td>Character domain used between formatting and parsing in <code>basic_to</code>.</td><td>Fixed by <code>to</code> (<code>char</code>), <code>wto</code> (<code>wchar_t</code>), <code>u8to</code> (<code>char8_t</code>), <code>u16to</code>, and <code>u32to</code>.</td></tr>
      <tr><td><code>T</code></td><td>Destination value type</td><td>Type to construct and parse (such as <code>int</code>, <code>std::uint64_t</code>, <code>double</code>, or token <code>std::string</code>).</td><td>Empty <code>args...</code> default-constructs <code>T{}</code>.</td></tr>
      <tr><td><code>args...</code></td><td>Printable inputs</td><td>Strings, numbers, or <code>mnp::*</code> formatters concatenated left to right before parsing <code>T</code>.</td><td>Usable inside <code>constexpr</code> variables and static assertions.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Newly constructed value of type <code>T</code> (marked <code>[[nodiscard]]</code>).</div>
  <div class="throws"><strong>Throws:</strong> Throws <code>fast_io::error</code> matching <code>parse_code::end_of_file</code>, <code>invalid</code>, or <code>overflow</code> if parsing <code>T</code> fails.</div>
</div>
</div>

<h2 id="inplace-to">4. Reusing Buffers Without Heap Churn: <code>io::inplace_to</code></h2>
<p>Inside tight loops, creating a brand-new <code>std::string</code> on every iteration triggers repeated heap allocations unless you reuse an existing buffer. <code>fast_io::io::inplace_to(target, args...)</code> overwrites an existing object in place — preserving existing <code>std::string</code> capacity — and also works with scan helpers like <code>mnp::hex_get(x)</code> or <code>mnp::whole_get(str)</code>:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename Char, typename Target, typename... Args>
constexpr void fast_io::io::basic_inplace_to(Target &&target, Args &&...args);

template <typename Target, typename... Args> constexpr void fast_io::io::inplace_to(Target &&target, Args &&...args);
// Wide/UTF variants: winplace_to, u8inplace_to, u16inplace_to, u32inplace_to
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>Char</code></td><td>Intermediate character type</td><td>Code-unit domain used on <code>basic_inplace_to</code>.</td><td>Fixed by <code>inplace_to</code> (<code>char</code>), <code>w</code>, <code>u8</code>, <code>u16</code>, and <code>u32</code> prefixes.</td></tr>
      <tr><td><code>target</code></td><td>Existing mutable variable or proxy</td><td>Existing variable (e.g., pre-reserved <code>std::string&amp;</code>, <code>int&amp;</code>) or helper (<code>mnp::hex_get(x)</code>, <code>mnp::whole_get(s)</code>).</td><td>Replaces previous contents instead of appending; reuses heap buffer capacity on <code>std::string</code>.</td></tr>
      <tr><td><code>args...</code></td><td>Printable source values</td><td>Values or manipulators formatted and parsed into <code>target</code>.</td><td>Whitespace-free inputs into <code>std::string</code> write in one pass without intermediate copies.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>void</code>.</div>
  <div class="throws"><strong>Throws:</strong> Throws <code>fast_io::error</code> on parse failure or allocator errors if <code>target</code> needs more capacity.</div>
</div>
</div>

<h2 id="interactive-to">5. Interactive String &amp; Conversion Playground</h2>
<p>Notice the warning banner when switching between <code>io::to&lt;std::string&gt;</code> and <code>concat_std</code> if your text contains spaces:</p>
<div class="fio-widget" data-widget="playground" data-config='{"preset":"to-string"}'></div>

<h2 id="compiled-example">6. Compiled &amp; Verified String &amp; Conversion Program</h2>
<p>Compiled and executed with <code>g++ -std=c++26 -O2 -Wall -Wextra -I include -pthread</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_strings_demo.cc">
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_dsal/string.h>
#include <fast_io_format/format.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

int main()
{
	// 1. concat_std vs io::to<std::string>
	std::string full_str = fast_io::concat_std("user=", "alice", " score=", 99, " ok=", mnp::boolalpha(true));
	std::string token_only = io::to<std::string>("user=", "alice", " score=", 99);
	io::println("concat_std=[", full_str, "]");
	io::println("to<string>=[", token_only, "]");

	// 2. DSAL concat_fast_io + constexpr io::to + wide/UTF variants
	fast_io::string fast_s = fast_io::concat_fast_io("id=", mnp::hex0x(42));
	constexpr auto compiled_num = io::to<std::uint_least64_t>("  42", mnp::left(0, 3, '0'));
	auto u8_num = io::u8to<std::uint_least32_t>(u8"2026");
	auto w_str = io::wto<std::wstring>(L"wide_token rest");
	auto u16_num = io::u16to<int>(u"-15");
	auto u32_num = io::u32to<unsigned>(U"900");
	io::println("concat_fast_io=[", fast_s, "] constexpr_to=", compiled_num,
				" u8to=", u8_num, " wto_len=", w_str.size(), " u16to=", u16_num, " u32to=", u32_num);

	// 3. inplace_to reusing one string buffer
	std::string reuse;
	reuse.reserve(64);
	for (int i{1}; i <= 3; ++i)
	{
		io::inplace_to(reuse, "row_", i);
		io::println("reused=", reuse);
	}
	int hex_parsed{};
	io::inplace_to(mnp::hex_get(hex_parsed), mnp::hex(0x1f4));
	io::println("inplace_hex=", hex_parsed);

	// 4. fmt::concat_std
	auto formatted = fast_io::fmt::concat_std<"item={} hex={:#X}">("core", 255);
	io::println("fmt::concat_std=[", formatted, "]");
}
</script>
<script type="text/x-code" data-lang="text" data-title="Observed output">
concat_std=[user=alice score=99 ok=true]
to<string>=[user=alice]
concat_fast_io=[id=0x2a] constexpr_to=42000 u8to=2026 wto_len=10 u16to=-15 u32to=900
reused=row_1
reused=row_2
reused=row_3
inplace_hex=500
fmt::concat_std=[item=core hex=0XFF]
</script>

<div class="callout note">
  <p class="callout-title">Want to know how it works?</p>
  <p>Continue in the User Guide to <a href="#/tut-files">Opening &amp; Managing Files</a> or <a href="#/tut-positioned">Positioned Access &amp; Anchors</a>. Curious how <code>concat_std</code> calculates exact sizes without repeated allocations or how <code>io::to</code> stays <code>constexpr</code>? Read <a href="#/to-concat">To / Concat Exact Sizing &amp; Inplace</a>.</p>
</div>
`
});
