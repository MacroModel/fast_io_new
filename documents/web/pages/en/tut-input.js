FIO.page('en', 'tut-input', {
  title: 'Reading Input (io::scan)',
  lead: 'Parse integers, floats, words, full lines, and custom-base values from files, memory views, and standard input with io::scan, handle fast_io::error cleanly, or parse non-throwingly with io::parse_by_scan.',
  badges: [
    { text: 'User Guide', kind: 'ok' },
    { text: 'Type-Safe Parsing', kind: 'info' }
  ],
  html: String.raw`
<h2 id="stream-scan">1. Reading Tokens with <code>io::scan</code></h2>
<p><code>fast_io::io::scan</code> reads values sequentially from an explicit input stream (such as <code>ibuf_file</code>, <code>ibuffer_view</code>, <code>fast_io::in()</code>, or <code>fast_io::c_stdin()</code>) or from default standard input when the stream argument is omitted. Every target skips leading whitespace automatically, and plain <code>std::string</code> targets stop at the next whitespace character.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::io::scan(Targets &&...targets);
void fast_io::io::scan(InStream &&in, Targets &&...targets);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>in</code></td><td>Input stream / file</td><td>Optional first argument: <code>ibuf_file</code>, <code>ibuffer_view</code>, <code>native_file</code>, <code>fast_io::in()</code>, or <code>fast_io::c_stdin()</code>.</td><td><code>fast_io::in()</code> reads unbuffered from native stdin; omitted defaults to <code>c_stdin()</code>.</td></tr>
      <tr><td><code>targets...</code></td><td>Mutable variables or scan helpers</td><td>Lvalue variables (<code>int</code>, <code>double</code>, <code>std::string</code>) or scan helpers (<code>mnp::line_get(s)</code>, <code>mnp::whole_get(s)</code>, <code>mnp::hex_get(x)</code>).</td><td>Targets are filled left to right; if a later target fails, earlier fields keep their parsed values.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>void</code> synchronously. Unlike <code>scanf</code>, failures are never silently ignored.</div>
  <div class="throws"><strong>Throws:</strong> Throws <code>fast_io::error</code> matching <code>parse_code::end_of_file</code>, <code>invalid</code>, or <code>overflow</code>.</div>
</div>
</div>

<h2 id="lines-and-whole">2. Reading Full Lines &amp; Whole Streams (<code>mnp::line_get</code>, <code>mnp::whole_get</code>)</h2>
<p>Because plain <code>std::string</code> stops at any space or tab, include <code>&lt;string&gt;</code> before <code>&lt;fast_io.h&gt;</code> and wrap your destination string in <code>mnp::line_get(str)</code> to read an entire line, or <code>mnp::whole_get(str)</code> to read everything remaining until EOF:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto fast_io::mnp::line_get(std::basic_string<Char, Traits, Alloc> &line_str) noexcept;
auto fast_io::mnp::whole_get(std::basic_string<Char, Traits, Alloc> &whole_str) noexcept;
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>line_str</code></td><td><code>std::basic_string&lt;...&gt;&amp;</code></td><td>Destination string receiving characters up to the next <code>'\n'</code> (preserving spaces and tabs).</td><td>Consumes <code>'\n'</code> without storing it; if <code>'\n'</code> sits right after an integer you just scanned, read past that empty line first.</td></tr>
      <tr><td><code>whole_str</code></td><td><code>std::basic_string&lt;...&gt;&amp;</code></td><td>Destination string receiving all remaining bytes/characters through end-of-input.</td><td>Preserves all whitespace and newlines cleanly across the remaining stream.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Lightweight helper proxy bound to your string reference, passed directly to <code>io::scan</code> or <code>io::pscan</code>.</div>
  <div class="throws"><strong>Throws:</strong> Helper construction is <code>noexcept</code>; scanning throws <code>fast_io::error</code> on I/O failure or EOF before starting <code>line_get</code>.</div>
</div>
</div>

<h2 id="base-scanners">3. Hex, Binary, Octal &amp; Custom-Base Scanners</h2>
<p>To parse non-decimal integers or control leading-zero and prefix rules, wrap a mutable integer reference in a <code>mnp::*_get</code> helper:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <bool noskipws = false, bool skipzero = false, bool prefix = false,
          bool allow_leading_plus = false, typename Scalar>
auto fast_io::mnp::hex_get(Scalar &t) noexcept;

template <bool noskipws = false, bool skipzero = false,
          bool allow_leading_plus = false, typename Scalar>
auto fast_io::mnp::hex0x_get(Scalar &t) noexcept;

// Analogous helpers: dec_get, bin_get, bin0b_get, oct_get, oct0_get, oct0o_get,
// base_get<bs, noskipws, skipzero, prefix, oct_c2y, allow_leading_plus>(t),
// hexfloat_get(f), hexfloat0x_get(f)
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind / Type</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td><code>bs</code></td><td><code>std::size_t</code></td><td>Compile-time radix in <code>[2, 36]</code> for <code>mnp::base_get&lt;bs&gt;</code>.</td><td>Accepts <code>0-9</code> and <code>a-z</code> / <code>A-Z</code> up to base <code>bs</code>.</td></tr>
      <tr><td><code>noskipws</code></td><td><code>bool</code></td><td>When <code>true</code>, disables skipping leading whitespace before the number.</td><td>Defaults to <code>false</code> (skips leading spaces/tabs/newlines).</td></tr>
      <tr><td><code>skipzero</code></td><td><code>bool</code></td><td>Allows and discards redundant leading zeroes (for example <code>00042</code>).</td><td>Defaults to <code>false</code>.</td></tr>
      <tr><td><code>prefix</code></td><td><code>bool</code></td><td>Requires a base prefix such as <code>0x</code> (hex), <code>0b</code> (bin), or <code>0</code>/<code>0o</code> (octal).</td><td>Fixed to <code>true</code> on <code>hex0x_get</code>, <code>bin0b_get</code>, <code>oct0_get</code>, and <code>oct0o_get</code>.</td></tr>
      <tr><td><code>oct_c2y</code></td><td><code>bool</code></td><td>Selects modern <code>0o</code> octal prefix instead of legacy leading <code>0</code>.</td><td>Used with <code>oct_get</code> / <code>base_get&lt;8&gt;</code>; always <code>true</code> on <code>oct0o_get</code>.</td></tr>
      <tr><td><code>allow_leading_plus</code></td><td><code>bool</code></td><td>Allows an explicit leading <code>'+'</code> sign.</td><td>Defaults to <code>false</code>.</td></tr>
      <tr><td><code>t</code></td><td><code>Scalar&amp;</code></td><td>Mutable reference to an integer (or floating-point variable for <code>hexfloat*_get</code>).</td><td>Receives the decoded numeric value.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Lightweight scan proxy passed directly inside <code>io::scan</code>, <code>io::pscan</code>, or <code>io::parse_by_scan</code>.</div>
  <div class="throws"><strong>Throws:</strong> Proxy construction is <code>noexcept</code>; invalid syntax or overflow raises <code>fast_io::error</code> during <code>io::scan</code>.</div>
</div>
</div>

<h2 id="exceptions-vs-parse">4. Exception Handling vs. Non-Throwing <code>io::parse_by_scan</code></h2>
<p>Choose exception-based <code>io::scan</code> for clean control flow on files, or non-throwing <code>io::parse_by_scan</code> when parsing user-supplied strings in memory (such as command-line flags or network headers) where invalid input is expected:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename Char, typename T>
fast_io::parse_result<Char const *>
fast_io::io::parse_by_scan(Char const *first, Char const *last, T &&target);

// Inspecting result:
// auto [it, code] = fast_io::io::parse_by_scan(first, last, target);
// code values: parse_code::ok, parse_code::end_of_file, parse_code::invalid, parse_code::overflow
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>first, last</code></td><td><code>Char const*</code></td><td>Half-open contiguous range <code>[first, last)</code> spanning the complete input text in memory.</td><td><code>Char</code> is deduced automatically (<code>char</code>, <code>char8_t</code>, <code>wchar_t</code>, etc.).</td></tr>
      <tr><td><code>target</code></td><td>Mutable variable or scan helper</td><td>Target variable (e.g. <code>int</code>, <code>std::uint64_t</code>) or helper (<code>mnp::hex0x_get(v)</code>).</td><td>Never throws on EOF, invalid syntax, or overflow.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>fast_io::parse_result&lt;Char const *&gt;</code> with <code>it</code> (pointer immediately past consumed characters) and <code>code</code> (<code>fast_io::parse_code</code>). Marked <code>[[nodiscard]]</code>.</div>
  <div class="throws"><strong>Throws:</strong> Does not throw on parse errors; reports <code>end_of_file</code>, <code>invalid</code>, or <code>overflow</code> via <code>code</code>.</div>
</div>
</div>

<div class="callout tip">
  <p class="callout-title">How to inspect a caught fast_io::error from io::scan</p>
  <p>When <code>io::scan</code> throws on EOF or bad syntax, compare the caught exception directly with <code>fast_io::parse_code::end_of_file</code>, <code>fast_io::parse_code::invalid</code>, or <code>fast_io::parse_code::overflow</code> instead of relying on POSIX error text.</p>
</div>

<h2 id="positioned-scan">5. Reading at Fixed Offsets (<code>io::pscan</code> &amp; <code>io::rscan</code>)</h2>
<p>Just like <code>pprint</code> and <code>rprint</code>, <code>io::pscan</code> reads from a file at an explicit byte coordinate (leaving any sequential stream cursor untouched), and <code>io::rscan</code> reads from a fixed memory region:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::intfpos_t io::pscan(Dev &&dev, Pos pos, Targets &&...targets);
fast_io::intfpos_t io::pscan(Dev &&dev, Off off, Anchor anchor, Targets &&...targets);

std::size_t        io::rscan(Reg &&reg, RegPos pos, Targets &&...targets);
std::size_t        io::rscan(Reg &&reg, Off off, RegAnchor anchor, Targets &&...targets);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>dev</code> / <code>reg</code></td><td>Seekable file / region</td><td>File device (<code>native_file</code>) for <code>pscan</code>, or bounded memory view (<code>iregion_view</code>) for <code>rscan</code>.</td><td>Sequential stream cursors are never moved.</td></tr>
      <tr><td><code>pos</code> / <code>off, anchor</code></td><td>Byte coordinate</td><td>Integer (&ge; 0), <code>fast_io::fpos(off, anchor)</code>, <code>mnp::beg(n)</code>, <code>mnp::cur(n)</code>, or <code>mnp::end(n)</code> (or <code>off, seek_beg/seek_cur/seek_end</code>).</td><td><code>rscan</code> accepts only <code>beg</code> or <code>end</code> (<code>cur</code> and positive <code>end(+n)</code> are rejected).</td></tr>
      <tr><td><code>targets...</code></td><td>Scan targets</td><td>Mutable variables or <code>mnp::*_get</code> helpers parsed sequentially starting at the resolved offset.</td><td>Parsing stops right after the last consumed token.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> The exact absolute byte offset immediately past the last consumed token.</div>
  <div class="throws"><strong>Throws:</strong> Throws <code>fast_io::error</code> on invalid offset, EOF, invalid syntax, or overflow.</div>
</div>
</div>

<h2 id="compiled-example">6. Compiled &amp; Verified Input Program</h2>
<p>Compiled and executed with <code>g++ -std=c++26 -O2 -Wall -Wextra -I include -pthread</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_input_demo.cc">
#include <array>
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

int main()
{
	// 1. Token, hex, binary, and full-line reading
	std::string_view src{"42 ff 0x2A 1011\nsecond line with spaces\n"};
	fast_io::ibuffer_view in_stream{src};

	int dec_val{};
	unsigned hex_val{};
	unsigned hex0x_val{};
	std::uint_least32_t bin_val{};
	std::string line;

	io::scan(in_stream, dec_val, mnp::hex_get(hex_val), mnp::hex0x_get(hex0x_val), mnp::bin_get(bin_val));
	io::scan(in_stream, mnp::line_get(line)); // consumes trailing '\n' after 1011
	if (line.empty())
	{
		io::scan(in_stream, mnp::line_get(line));
	}
	io::println("tokens=", dec_val, ",", hex_val, ",", hex0x_val, ",", bin_val);
	io::println("line=[", line, "]");

	// 2. Catching fast_io::error on EOF / invalid input
	try
	{
		int extra{};
		io::scan(in_stream, extra);
	}
	catch (fast_io::error e)
	{
		io::println("caught_eof=", (e == fast_io::parse_code::end_of_file), " msg=", e);
	}

	// 3. Whole-stream read with mnp::whole_get
	std::string_view blob_src{"line A\nline B"};
	fast_io::ibuffer_view blob_in{blob_src};
	std::string all_text;
	io::scan(blob_in, mnp::whole_get(all_text));
	io::println("whole_size=", all_text.size());

	// 4. Non-throwing io::parse_by_scan
	constexpr char const raw[]{"  12345 tail"};
	std::uint_least64_t parsed{};
	auto [it, code] = io::parse_by_scan(raw, raw + sizeof(raw) - 1, parsed);
	io::println("parse_by_scan: val=", parsed, " code=", code, " rest=[", std::string_view{it, raw + sizeof(raw) - 1}, "]");

	// 5. Positioned & Region scanning
	fast_io::native_file nf{fast_io::io_temp};
	io::print(nf, "12 34 56");
	int a{}, b{};
	auto p1 = io::pscan(nf, mnp::beg(0), a);
	auto p2 = io::pscan(nf, 3, fast_io::seek_beg, b);
	std::array<char, 12> rbuf{"   77 88 99"};
	fast_io::iregion_view ireg{rbuf.data(), 11};
	int r1{}, r2{};
	auto r_end = io::rscan(ireg, -8, fast_io::seek_end, r1, r2);
	io::println("pscan: a=", a, " p1=", p1, " b=", b, " p2=", p2, " | rscan: ", r1, ",", r2, " end=", r_end);
}
</script>
<script type="text/x-code" data-lang="text" data-title="Observed output">
tokens=42,255,42,11
line=[second line with spaces]
caught_eof=1 msg=Invalid argument
whole_size=13
parse_by_scan: val=12345 code=ok rest=[ tail]
pscan: a=12 p1=2 b=34 p2=5 | rscan: 77,88 end=8
</script>

<div class="callout note">
  <p class="callout-title">Want to know how it works?</p>
  <p>Next in the User Guide: <a href="#/tut-format">Formatting with mnp::*</a> and <a href="#/tut-strings">Strings, Concatenation &amp; to</a>. To study the resumable state machines and SWAR parsers powering <code>scan</code>, read <a href="#/scan">Scan State Machines &amp; Categories</a>.</p>
</div>
`
});
