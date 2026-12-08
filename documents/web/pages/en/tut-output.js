FIO.page('en', 'tut-output', {
  title: 'Printing Output (io::print)',
  lead: 'Send typed output to standard output, standard error, debug sinks, files, and memory offsets with io::print, io::println, io::perr, debug_print, panic, standard stream handles, and compile-time fast_io::fmt.',
  badges: [
    { text: 'User Guide', kind: 'ok' },
    { text: 'Live Playground', kind: 'info' }
  ],
  html: String.raw`
<h2 id="print-println">1. Standard Output: <code>io::print</code> &amp; <code>io::println</code></h2>
<p><code>fast_io::io::print</code> writes arguments left to right without allocating an intermediate string or locking a global locale. <code>fast_io::io::println</code> adds a single newline character (<code>'\n'</code> in the stream's character width) in the same record. You may pass an explicit destination stream first, or omit it to write to standard output (<code>c_stdout()</code>).</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::io::print(Args &&...args);
void fast_io::io::println(Args &&...args);

void fast_io::io::print(OutStream &&out, Args &&...args);
void fast_io::io::println(OutStream &&out, Args &&...args);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>out</code></td><td>Output stream / file</td><td>Optional first argument: <code>obuf_file</code>, <code>native_file</code>, <code>obuffer_view</code>, <code>fast_io::out()</code>, <code>fast_io::c_stdout()</code>, etc.</td><td>If omitted in hosted builds, defaults to <code>fast_io::c_stdout()</code>.</td></tr>
      <tr><td><code>args...</code></td><td>Printable values</td><td>Zero or more numbers, strings, views, or <code>mnp::*</code> manipulators matching <code>out</code>'s character type.</td><td>Raw pointers and single <code>char</code> values must be wrapped in <code>mnp::pointervw</code>, <code>mnp::os_c_str</code>, or <code>mnp::chvw</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>void</code> synchronously (or an awaitable task when wrapped with <code>mnp::async</code>).</div>
  <div class="throws"><strong>Throws:</strong> Throws <code>fast_io::error</code> if the underlying OS write fails.</div>
</div>
</div>

<h2 id="perr-panic">2. Error &amp; Fatal Output: <code>io::perr</code>, <code>perrln</code>, <code>panic</code>, <code>panicln</code></h2>
<p>Diagnostic messages should go to standard error rather than standard output. <code>io::perr</code> and <code>io::perrln</code> write straight to the native standard error handle (or an explicit error stream) so messages stay visible even if stdout is redirected or the program crashes soon after. When an unrecoverable bug occurs, <code>io::panic</code> / <code>io::panicln</code> prints a diagnostic message and immediately terminates the process.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::io::perr(Args &&...args);
void fast_io::io::perrln(Args &&...args);
void fast_io::io::perr(OutStream &&out, Args &&...args);
void fast_io::io::perrln(OutStream &&out, Args &&...args);

[[noreturn]] void fast_io::io::panic(Args &&...args) noexcept;
[[noreturn]] void fast_io::io::panicln(Args &&...args) noexcept; // at least 1 argument
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>out</code></td><td>Error stream</td><td>Optional leading output device for <code>perr</code> / <code>perrln</code>.</td><td>When omitted, writes directly to native standard error (<code>fast_io::err()</code>).</td></tr>
      <tr><td><code>args...</code></td><td>Diagnostic payload</td><td>Values or <code>mnp::*</code> formatters to emit.</td><td><code>panic()</code> allows zero arguments; <code>panicln(...)</code> must receive at least one argument and adds <code>'\n'</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>perr</code>/<code>perrln</code> return <code>void</code>; <code>panic</code>/<code>panicln</code> are <code>[[noreturn]]</code> and terminate immediately.</div>
  <div class="throws"><strong>Throws:</strong> <code>perr</code>/<code>perrln</code> throw <code>fast_io::error</code> on write failure; <code>panic</code>/<code>panicln</code> are <code>noexcept</code> (any diagnostic failure is ignored before termination).</div>
</div>
</div>

<h2 id="debug-output">3. Debug Output &amp; <code>FAST_IO_DISABLE_DEBUG_PRINT</code></h2>
<p><code>io::debug_print</code>, <code>io::debug_println</code>, <code>io::debug_perr</code>, and <code>io::debug_perrln</code> emit unbuffered trace output straight to the OS handle (bypassing C <code>stdout</code> buffers so traces appear immediately). Defining <code>FAST_IO_DISABLE_DEBUG_PRINT</code> before <code>#include &lt;fast_io.h&gt;</code> removes them completely in release builds.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::io::debug_print(Args &&...args);
void fast_io::io::debug_println(Args &&...args);
void fast_io::io::debug_perr(Args &&...args);    // >= 1 argument
void fast_io::io::debug_perrln(Args &&...args);  // >= 1 argument
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>args...</code></td><td>Trace values (or leading stream)</td><td>Optional explicit output stream followed by printable trace arguments.</td><td><code>debug_perr</code>/<code>debug_perrln</code> forward to <code>perr</code>/<code>perrln</code> and disallow empty argument lists.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>void</code>. Completely omitted from headers when <code>FAST_IO_DISABLE_DEBUG_PRINT</code> is defined.</div>
  <div class="throws"><strong>Throws:</strong> Throws <code>fast_io::error</code> if the target handle fails to write.</div>
</div>
</div>

<h2 id="standard-streams">4. Standard Streams &amp; Character Widths</h2>
<p>Pass any standard stream factory function as the first argument to choose between buffered C streams and direct OS handles, or to switch character encodings:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Direct OS handles (unbuffered):
auto fast_io::out() noexcept;                     // char
auto fast_io::err() noexcept;                     // char
auto fast_io::u8out() noexcept;                   // char8_t
auto fast_io::u8err() noexcept;                   // char8_t
template <typename Char> auto fast_io::native_stdout() noexcept;

// C stdio observers (buffered):
auto fast_io::c_stdout() noexcept;                // char (default for io::println)
auto fast_io::wc_stdout() noexcept;               // wchar_t
auto fast_io::u8c_stdout() noexcept;              // char8_t
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter / Function</th><th>Character Type</th><th>Behavior</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>Char</code> (on <code>native_stdout&lt;Char&gt;()</code>)</td><td><code>char</code>, <code>wchar_t</code>, <code>char8_t</code>, <code>char16_t</code>, <code>char32_t</code></td><td>Selects the character code-unit type for unbuffered native console output.</td><td>Use <code>wc_stdout()</code> or <code>native_stdout&lt;wchar_t&gt;()</code> for wide console output.</td></tr>
      <tr><td><code>fast_io::out()</code> / <code>err()</code></td><td><code>char</code></td><td>Direct POSIX fd or Win32/NT handle with zero C buffer layer.</td><td>Ideal for immediate unbuffered logging or small status lines.</td></tr>
      <tr><td><code>fast_io::u8out()</code> / <code>u8err()</code></td><td><code>char8_t</code></td><td>Direct native output typed for UTF-8 literals (<code>u8"..."</code>) and <code>std::u8string</code>.</td><td>Matches <code>u8</code> string literals cleanly without casting.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Lightweight non-owning stream observer passed as the first argument to <code>io::print</code> / <code>io::println</code>.</div>
  <div class="throws"><strong>Throws:</strong> Calling these stream factory functions is <code>noexcept</code>.</div>
</div>
</div>

<h2 id="fmt-compile-time">5. Compile-Time Format Strings: <code>fast_io::fmt::print</code></h2>
<p>If you want Python/<code>{fmt}</code>-style braces (<code>{}</code>) or C-style placeholders (<code>%d</code>, <code>%s</code>) with compile-time checking, include <code>&lt;fast_io_format/format.h&gt;</code> and pass the format string inside template angle brackets:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <basic_fixed_string Fmt, typename... Args>
void fast_io::fmt::print(Args &&...arguments);
// Also: wprint<L"...">, u8print<u8"...">, u16print<u"...">, u32print<U"...">
// Percent grammar: printf<"..." >, wprintf, u8printf, u16printf, u32printf
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>Fmt</code></td><td>Compile-time string literal</td><td>Brace format (<code>"{} {:#x}\n"</code>, <code>"{:?}"</code>) or percent format (<code>"%s %04d\n"</code>).</td><td>Include <code>\n</code> inside <code>Fmt</code>; runtime string arguments like <code>fmt::print("{}", x)</code> are deleted.</td></tr>
      <tr><td><code>arguments...</code></td><td>Optional stream + values</td><td>Optional leading output stream matching <code>Fmt</code>'s character type, followed by formatted values.</td><td>Missing or unused arguments fail to compile immediately.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>void</code>.</div>
  <div class="throws"><strong>Throws:</strong> Throws <code>fast_io::error</code> only on device write failures; format syntax errors are caught at compile time.</div>
</div>
</div>

<h2 id="positioned-preview">6. Quick Preview: Writing at Exact Offsets (<code>io::pprint</code> &amp; <code>io::rprint</code>)</h2>
<p>To patch bytes at an exact position in a file or a fixed memory buffer without disturbing a sequential write cursor, use <code>io::pprint</code> (for files) or <code>io::rprint</code> (for bounded memory regions like <code>oregion_view</code>):</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::intfpos_t io::pprint(Dev &&dev, Pos pos, Args &&...args);
fast_io::intfpos_t io::pprint(Dev &&dev, Off off, Anchor anchor, Args &&...args);

std::size_t        io::rprint(Reg &&reg, RegPos pos, Args &&...args);
std::size_t        io::rprint(Reg &&reg, Off off, RegAnchor anchor, Args &&...args);
// Also: io::pprintln(...) and io::rprintln(...) append '\n'
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>dev</code> / <code>reg</code></td><td>File or memory region</td><td>Seekable device (<code>native_file</code>) for <code>pprint</code>, or fixed-capacity region (<code>oregion_view</code>) for <code>rprint</code>.</td><td>Neither mutates any sequential stream cursor.</td></tr>
      <tr><td><code>pos</code> / <code>off, anchor</code></td><td>Byte coordinate</td><td>Plain integer (&ge; 0), <code>fast_io::fpos(off, anchor)</code>, <code>mnp::beg(n)</code>, <code>mnp::cur(n)</code>, or <code>mnp::end(n)</code> (or <code>off, fast_io::seek_beg/seek_cur/seek_end</code>).</td><td><code>mnp::cur(n)</code> on <code>pprint</code> stays relative to the current stream cursor without moving it. <code>rprint</code> accepts only <code>beg</code> or <code>end</code> (no <code>cur</code> and no positive <code>end(+n)</code>).</td></tr>
      <tr><td><code>args...</code></td><td>Printable values</td><td>Values or <code>mnp::*</code> formatters written starting at the resolved offset.</td><td><code>pprintln</code> / <code>rprintln</code> include a trailing <code>'\n'</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> The absolute end byte offset immediately after the last written byte.</div>
  <div class="throws"><strong>Throws:</strong> Throws <code>fast_io::error</code> on invalid runtime offsets (e.g., negative offset or region overflow). See <a href="#/tut-positioned">Positioned Access &amp; Anchors</a> for full rules.</div>
</div>
</div>

<h2 id="interactive-sandbox">7. Interactive Output Playground</h2>
<p>Try toggling between <code>obuf_file</code>, <code>native_file</code>, and <code>oregion_view</code>, or adjust formatters and newline mode below:</p>
<div class="fio-widget" data-widget="playground" data-config='{"preset":"stream-print"}'></div>

<h2 id="compiled-example">8. Compiled &amp; Verified Output Showcase</h2>
<p>Compiled and executed with <code>g++ -std=c++26 -O2 -Wall -Wextra -I include -pthread</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_output_demo.cc">
#include <array>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_format/format.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace fmt = fast_io::fmt;

int main()
{
	io::print("hello ");
	io::println("world ", 2026);
	io::println(fast_io::out(), "direct native stdout (out)");
	io::println(fast_io::u8out(), u8"utf8 stdout (u8out)");
	io::perr("warn: ");
	io::perrln("code=", 404);
	io::debug_println("debug trace line");

	// Compile-time format strings
	fmt::print<"fmt:{} hex={:#x}\n">("ready", 255);
	fmt::printf<"printf:%s=%04d\n">("id", 7);

	// Positioned (P) & Region (R) preview
	fast_io::native_file tmp{fast_io::io_temp};
	io::print(tmp, "0123456789");
	auto end1 = io::pprint(tmp, mnp::cur(-4), "ABCD");
	io::print(tmp, "Z");
	std::string content;
	io::pscan(tmp, 0, mnp::whole_get(content));
	io::println("pprint end1=", end1, " file=", content);

	std::array<char, 16> regbuf{};
	regbuf.fill('.');
	fast_io::oregion_view reg{regbuf.data(), regbuf.size()};
	auto end2 = io::rprint(reg, mnp::end(-4), "TAIL");
	io::println("rprint end2=", end2, " region=", std::string_view{regbuf.data(), regbuf.size()});
}
</script>
<script type="text/x-code" data-lang="text" data-title="Observed output (stdout + stderr)">
hello world 2026
direct native stdout (out)
utf8 stdout (u8out)
warn: code=404
debug trace line
fmt:ready hex=0xff
printf:id=0007
pprint end1=10 file=012345ABCDZ
rprint end2=16 region=............TAIL
</script>

<div class="callout note">
  <p class="callout-title">Want to know how it works?</p>
  <p>Next up in the User Guide: <a href="#/tut-input">Reading Input (io::scan)</a> and <a href="#/tut-format">Formatting with mnp::*</a>. Want the technical breakdown of buffered vs. unbuffered output paths and compile-time format lowering? See <a href="#/print">Print Dispatch &amp; Scatter Formatting</a>.</p>
</div>
`
});
