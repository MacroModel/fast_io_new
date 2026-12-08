FIO.page('en', 'quickstart', {
  title: 'Quick Start: First Program',
  lead: 'Build your first complete fast_io application step by step: set the right header order, print to terminal, scan user input cleanly, write and read buffered or temporary files, and handle fast_io::error exceptions.',
  badges: [
    { text: 'Step-by-Step', kind: 'ok' },
    { text: 'Files & Console', kind: 'info' }
  ],
  html: String.raw`
<h2 id="include-order">1. Start with the Right Header Order</h2>
<p>Before writing your first <code>main()</code>, remember one rule: always place standard library headers you want to use with <code>fast_io</code> — especially <code>&lt;string&gt;</code> and <code>&lt;string_view&gt;</code> — <strong>above</strong> <code>&lt;fast_io.h&gt;</code>. Include <code>&lt;fast_io_device.h&gt;</code> as well whenever you open buffered files such as <code>obuf_file</code> or <code>ibuf_file</code>.</p>
<script type="text/x-code" data-lang="cpp" data-title="Standard include block">
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
</script>

<div class="callout warn">
  <p class="callout-title">Put &lt;string&gt; before &lt;fast_io.h&gt;</p>
  <p>If <code>&lt;fast_io.h&gt;</code> appears before <code>&lt;string&gt;</code>, <code>fast_io</code> will not see <code>std::string</code> yet, so printing or scanning a <code>std::string</code> will fail to compile. Putting <code>&lt;string&gt;</code> first enables full support automatically.</p>
</div>

<h2 id="hello-io">2. Step 1: Terminal Output (<code>io::print</code>, <code>io::println</code>, <code>io::perrln</code>)</h2>
<p>Call <code>fast_io::io::println(...)</code> to write any mix of text literals, numbers, and strings to standard output followed by a newline, or <code>fast_io::io::perrln(...)</code> to write diagnostics directly to standard error.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::io::print(Args &&...args);
void fast_io::io::println(Args &&...args);
void fast_io::io::perrln(Args &&...args);

// Explicit-stream form: pass any output stream or file as the first argument
void fast_io::io::println(OutStream &&out, Args &&...args);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td><code>out</code></td><td>Output stream / file</td><td>Optional leading destination such as <code>obuf_file</code>, <code>native_file</code>, <code>fast_io::out()</code>, or <code>fast_io::err()</code>.</td><td>When omitted, <code>print</code>/<code>println</code> write to standard output and <code>perrln</code> writes to standard error.</td></tr>
      <tr><td><code>args...</code></td><td>Printable values</td><td>Zero or more values (integers, floats, <code>std::string</code>, string literals, or <code>mnp::*</code> formatters).</td><td>Evaluated left to right; <code>println</code> and <code>perrln</code> append a single <code>'\n'</code> at the end.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>void</code>. Output is buffered when targeting a buffered stream such as <code>obuf_file</code>, and unbuffered when targeting <code>fast_io::out()</code> or <code>perrln</code>.</div>
  <div class="throws"><strong>Throws:</strong> Throws <code>fast_io::error</code> if the underlying OS write or stream flush fails.</div>
</div>
</div>

<h2 id="scan-input">3. Step 2: Reading User Input with <code>io::scan</code></h2>
<p><code>fast_io::io::scan</code> reads whitespace-separated fields from standard input (or from an explicit input stream) directly into your variables. Unlike C <code>scanf</code>, you never write <code>%d</code> or <code>%lf</code> format strings, and failed reads never go unnoticed.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::io::scan(Targets &&...targets);
void fast_io::io::scan(InStream &&in, Targets &&...targets);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td><code>in</code></td><td>Input stream / file</td><td>Optional leading input device such as <code>ibuf_file</code>, <code>ibuffer_view</code>, <code>fast_io::in()</code>, or <code>fast_io::c_stdin()</code>.</td><td>When omitted, reads from standard input.</td></tr>
      <tr><td><code>targets...</code></td><td>Mutable lvalues or scan helpers</td><td>Variables to populate (such as <code>int</code>, <code>double</code>, <code>std::string</code>) or helpers like <code>mnp::line_get(s)</code> and <code>mnp::hex_get(x)</code>.</td><td>Skips leading whitespace for each token; <code>std::string</code> stops at the next whitespace character.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>void</code>. All parsed values are stored directly in the passed variables.</div>
  <div class="throws"><strong>Throws:</strong> Throws <code>fast_io::error</code> on end-of-file (<code>parse_code::end_of_file</code>), malformed text (<code>parse_code::invalid</code>), or numeric overflow (<code>parse_code::overflow</code>).</div>
</div>
</div>

<script type="text/x-code" data-lang="cpp" data-title="Reading from standard input (echo 'Bob 3' | ./app)">
#include <string>
#include <fast_io.h>

int main()
{
	using namespace fast_io::io;
	std::string name;
	int count{};
	scan(name, count);
	println("Hello, ", name, "! items=", count);
}
</script>
<script type="text/x-code" data-lang="text" data-title="Observed output (stdin = 'Bob 3\n')">
Hello, Bob! items=3
</script>

<h2 id="files-temp">4. Step 3: Writing &amp; Reading Files (<code>obuf_file</code>, <code>ibuf_file</code>, <code>native_file</code>, <code>io_temp</code>)</h2>
<p>For everyday file I/O, prefer <code>fast_io::obuf_file</code> (buffered writing) and <code>fast_io::ibuf_file</code> (buffered reading). When you need unbuffered handle control or an OS-managed anonymous temporary file that vanishes automatically on close, use <code>fast_io::native_file</code> with <code>fast_io::io_temp</code>.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Common file constructors (RAII: automatically flushed and closed at scope exit):
fast_io::obuf_file out_file(filename, fast_io::open_mode om = fast_io::open_mode::out,
                            fast_io::perms pm = static_cast<fast_io::perms>(436));
fast_io::ibuf_file in_file(filename, fast_io::open_mode om = fast_io::open_mode::in,
                           fast_io::perms pm = static_cast<fast_io::perms>(436));
fast_io::native_file temp_file(fast_io::io_temp);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Values</th><th>Meaning</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>filename</code></td><td>String literal, <code>std::string</code>, <code>u8string</code>, or <code>mnp::os_c_str(ptr)</code></td><td>Path to the file to open or create.</td><td>Raw <code>char const*</code> variables must be wrapped in <code>mnp::os_c_str(ptr)</code>.</td></tr>
      <tr><td><code>om</code></td><td><code>fast_io::open_mode</code> bitmask</td><td>Flags combined with <code>|</code>: <code>in</code>, <code>out</code>, <code>app</code> (append), <code>trunc</code> (clear existing), <code>creat</code> (create if missing), <code>excl</code> (fail if exists), <code>text</code>.</td><td><code>obuf_file</code> adds <code>open_mode::out</code> automatically; <code>ibuf_file</code> adds <code>open_mode::in</code>.</td></tr>
      <tr><td><code>pm</code></td><td><code>fast_io::perms</code></td><td>POSIX file permissions when creating a new file.</td><td>Defaults to <code>0644</code> (<code>436</code>).</td></tr>
      <tr><td><code>io_temp</code></td><td><code>fast_io::io_temp_t</code> tag</td><td>Creates an anonymous temporary file owned by the OS.</td><td>Automatically deleted when the file object goes out of scope.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Owning RAII file object; buffered writers automatically flush pending bytes in their destructor.</div>
  <div class="throws"><strong>Throws:</strong> Throws <code>fast_io::error</code> if the file cannot be opened, created, or read.</div>
</div>
</div>

<h2 id="error-handling">5. Step 4: Handling Errors Cleanly with <code>try</code> / <code>catch (fast_io::error)</code></h2>
<p><code>fast_io</code> reports all runtime failures via one lightweight exception type: <code>fast_io::error</code>. Wrap file opening or user input parsing in a <code>try</code> / <code>catch</code> block:</p>
<ol class="steps">
  <li><strong>Print OS error messages directly:</strong> pass the caught <code>fast_io::error</code> object to <code>io::perrln(e)</code> to print the platform error description (for example, <code>No such file or directory</code>).</li>
  <li><strong>Inspect input scan failures:</strong> compare <code>e == fast_io::parse_code::end_of_file</code>, <code>fast_io::parse_code::invalid</code>, or <code>fast_io::parse_code::overflow</code> when handling <code>io::scan</code> exceptions.</li>
  <li><strong>Need non-throwing input parsing on memory buffers?</strong> Use <a href="#/tut-input"><code>io::parse_by_scan</code></a> to inspect a status code without throwing.</li>
</ol>

<h2 id="walkthrough">6. Complete Quickstart Program (Compiled &amp; Verified)</h2>
<p>This complete program exercises buffered writing, buffered reading, EOF exception handling, an anonymous <code>io_temp</code> file, and missing-file error reporting. Compiled and executed with <code>g++ -std=c++26 -O2 -Wall -Wextra -I include -pthread</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="quickstart_demo.cc">
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

int main()
{
	// 1. Write structured text to a buffered file (RAII flushes & closes on scope exit)
	{
		fast_io::obuf_file out_file{"scores.txt", fast_io::open_mode::out | fast_io::open_mode::trunc};
		io::println(out_file, "Alice ", 98.5, " ", 7);
	}

	// 2. Read values back from the buffered file using io::scan
	{
		fast_io::ibuf_file in_file{"scores.txt"};
		std::string name;
		double score{};
		int rank{};
		io::scan(in_file, name, score, rank);
		io::println("Loaded -> name=", name, " score=", score, " rank=", rank);

		// Reading past EOF throws fast_io::error matching parse_code::end_of_file
		try
		{
			int extra{};
			io::scan(in_file, extra);
		}
		catch (fast_io::error e)
		{
			io::println("EOF caught: ", mnp::boolalpha(e == fast_io::parse_code::end_of_file));
		}
	}

	// 3. Create an anonymous OS-managed temporary file with io_temp
	fast_io::native_file scratch{fast_io::io_temp};
	io::println(scratch, "session=", 2026);
	std::string dumped;
	io::pscan(scratch, 0, mnp::whole_get(dumped));
	io::print("io_temp read back: ", dumped);

	// 4. Catch an OS open failure cleanly
	try
	{
		fast_io::ibuf_file missing{"missing_config.txt"};
	}
	catch (fast_io::error e)
	{
		io::perrln("Open failed: ", e);
	}
}
</script>
<script type="text/x-code" data-lang="text" data-title="Observed output (stdout + stderr)">
Loaded -> name=Alice score=98.5 rank=7
EOF caught: true
io_temp read back: session=2026
Open failed: No such file or directory
</script>

<div class="callout note">
  <p class="callout-title">Want to know how it works?</p>
  <p>Next in the User Guide: explore all output functions on <a href="#/tut-output">Printing Output</a> or jump to <a href="#/tut-input">Reading Input</a>. Curious why <code>fast_io</code> avoids virtual base classes and how it picks optimal I/O paths at compile time? See <a href="#/cdp-intro">Concept-Driven Programming (CDP)</a>.</p>
</div>
`
});
