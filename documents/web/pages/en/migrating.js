FIO.page('en', 'migrating', {
  title: 'Migrating from iostream / stdio / fmt',
  lead: 'Practical side-by-side patterns to move from std::cout/std::cin, printf/scanf/fopen, and {fmt}/std::format to io::println, io::scan, mnp::*, fast_io::concat_std, and compile-time fast_io::fmt.',
  badges: [
    { text: 'Side-by-Side', kind: 'info' },
    { text: 'Zero Sticky Flags', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="cheatsheet">1. Quick Side-by-Side Translation Table</h2>
<p>Whether you come from C++ iostreams, C <code>&lt;cstdio&gt;</code>, or <code>{fmt}</code> / <code>std::format</code>, nearly every daily operation maps one-to-one to a safer, faster call in <code>fast_io</code>:</p>
<div class="table-wrap">
  <table>
    <thead><tr><th>Task</th><th>Legacy (iostream / stdio / fmt)</th><th>Idiomatic fast_io Equivalent</th></tr></thead>
    <tbody>
      <tr><td>Print a line to stdout</td><td><code>std::cout &lt;&lt; x &lt;&lt; '\n';</code><br><code>printf("%d\n", x);</code><br><code>fmt::println("{}", x);</code></td><td><code>io::println(x);</code><br>or <code>fmt::print&lt;"{}\n"&gt;(x);</code></td></tr>
      <tr><td>Print to stderr</td><td><code>std::cerr &lt;&lt; msg &lt;&lt; '\n';</code><br><code>fprintf(stderr, "%s\n", msg);</code></td><td><code>io::perrln(msg);</code></td></tr>
      <tr><td>Hex &amp; fixed precision</td><td><code>std::cout &lt;&lt; std::hex &lt;&lt; n;</code> (sticky!)<br><code>printf("0x%x %.2f", n, d);</code></td><td><code>io::print(mnp::hex0x(n), " ", mnp::fixed(d, 2));</code><br>or <code>fmt::printf&lt;"0x%x %.2f"&gt;(n, d);</code></td></tr>
      <tr><td>Build a <code>std::string</code></td><td><code>std::ostringstream</code> / <code>fmt::format</code> / <code>std::format</code></td><td><code>fast_io::concat_std(a, b, c)</code><br>or <code>fmt::concat_std&lt;"{}-{}"&gt;(a, b)</code></td></tr>
      <tr><td>Read tokens &amp; lines</td><td><code>std::cin &gt;&gt; a &gt;&gt; s;</code> / <code>std::getline(in, line);</code><br><code>scanf("%d %s", &amp;a, buf);</code></td><td><code>io::scan(a, s);</code><br><code>io::scan(in, mnp::line_get(line));</code></td></tr>
      <tr><td>Open files (RAII)</td><td><code>std::ofstream f("a.txt");</code><br><code>FILE *f = fopen("a.txt", "wb");</code></td><td><code>fast_io::obuf_file f("a.txt");</code><br><code>fast_io::ibuf_file f("a.txt");</code></td></tr>
    </tbody>
  </table>
</div>

<h2 id="from-iostream">2. Migrating from <code>std::cout</code> / <code>std::cin</code> / <code>std::fstream</code></h2>
<p>Moving off C++ streams eliminates hidden global locale locks, sticky formatting flags, and accidental flushes from <code>std::endl</code>:</p>
<div class="grid-2">
  <div class="card">
    <h4>Before: iostream</h4>
<script type="text/x-code" data-lang="cpp">
#include <fstream>
#include <iomanip>
#include <iostream>
#include <string>

int main()
{
	std::cout << std::hex << 42 << " ";
	std::cout << 10 << std::endl; // still hex! + flushes!
	std::ofstream fout("log.txt", std::ios::app);
	fout << std::fixed << std::setprecision(2) << 3.14159 << '\n';
}
</script>
  </div>
  <div class="card">
    <h4>After: fast_io</h4>
<script type="text/x-code" data-lang="cpp">
#include <string>
#include <fast_io.h>
#include <fast_io_device.h>

int main()
{
	using namespace fast_io::io;
	namespace mnp = fast_io::mnp;
	print(mnp::hex(42), " ");
	println(10); // automatically decimal again, no extra flush
	fast_io::obuf_file fout("log.txt", fast_io::open_mode::app);
	println(fout, mnp::fixed(3.14159, 2));
}
</script>
  </div>
</div>

<h2 id="from-stdio">3. Migrating from <code>printf</code> / <code>scanf</code> / <code>fopen</code></h2>
<p>In C stdio, mismatched format specifiers such as <code>%d</code> with <code>std::size_t</code> trigger undefined behavior, and forgetting <code>fclose</code> leaks descriptors. In <code>fast_io</code>, types are checked automatically at compile time and file handles close via RAII:</p>
<ul>
  <li><strong>No format-type mismatches:</strong> pass <code>int</code>, <code>std::uint64_t</code>, <code>double</code>, or <code>std::string_view</code> directly to <code>io::println</code> or <code>io::scan</code>.</li>
  <li><strong>Explicit pointer vs. C-string intent:</strong> raw <code>char const*</code> variables are refused unless you clarify whether you want text (<code>mnp::os_c_str(ptr)</code>) or a hex address (<code>mnp::pointervw(ptr)</code>).</li>
  <li><strong>Explicit file open flags:</strong> replace <code>"rb"</code>, <code>"wb"</code>, <code>"ab"</code>, and <code>"r+"</code> with type-safe <code>fast_io::open_mode::in</code>, <code>out | trunc</code>, <code>app</code>, and <code>in | out</code>.</li>
</ul>

<div class="callout tip">
  <p class="callout-title">Prefer fast_io::concat_std over legacy fast_io::concat</p>
  <p>Older snippets sometimes called <code>fast_io::concat(...)</code>. That older name is now deprecated; always use <code>fast_io::concat_std(...)</code> for <code>std::string</code> or <code>fast_io::concat_fast_io(...)</code> for <code>fast_io::string</code>. Also remember to include <code>&lt;string&gt;</code> before <code>&lt;fast_io.h&gt;</code>.</p>
</div>

<h2 id="from-fmt">4. Migrating from <code>{fmt}</code> / <code>std::format</code> (Using <code>&lt;fast_io_format/format.h&gt;</code>)</h2>
<p>For most code, passing typed values and <code>mnp::*</code> directly to <code>io::println</code> or <code>fast_io::concat_std</code> is shortest and cleanest. However, when you prefer <code>{}</code> or <code>%</code> layout notation, include <code>&lt;fast_io_format/format.h&gt;</code> to unlock compile-time <code>fast_io::fmt</code>:</p>
<ul>
  <li><strong>Brace grammar:</strong> <code>fast_io::fmt::print&lt;"{}:{:#x}\n"&gt;(host, code)</code> and <code>fast_io::fmt::concat_std&lt;"{}-{}"&gt;(a, b)</code>.</li>
  <li><strong>Type-safe percent grammar:</strong> <code>fast_io::fmt::printf&lt;"%s:%04d\n"&gt;(name, id)</code> validates every conversion specifier at compile time without varargs bugs.</li>
  <li><strong>Compile-time check:</strong> pass the format string as a template argument inside <code>&lt;...&gt;</code>. Passing a runtime format string like <code>fmt::print("{}", x)</code> is intentionally rejected at compile time.</li>
</ul>

<h2 id="api-migration">5. Core Replacement Functions &amp; Parameters</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Typed I/O and string concatenation (<string> + <fast_io.h>):
void        fast_io::io::println(Args &&...args);
void        fast_io::io::scan(Targets &&...targets);
std::string fast_io::concat_std(Args &&...args);

// Optional compile-time format frontend (<fast_io_format/format.h>):
template <basic_fixed_string Fmt, typename... Args>
void        fast_io::fmt::print(Args &&...args);

template <basic_fixed_string Fmt, typename... Args>
void        fast_io::fmt::printf(Args &&...args);

template <basic_fixed_string Fmt, typename... Args>
std::string fast_io::fmt::concat_std(Args &&...args);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>Fmt</code></td><td>Compile-time format literal</td><td>String literal passed as a template argument: <code>{}</code>/<code>{:#x}</code>/<code>{:d}</code> for <code>fmt::print</code> and <code>fmt::concat_std</code>; <code>%s</code>/<code>%d</code>/<code>%#X</code> for <code>fmt::printf</code>.</td><td>Validated at compile time; runtime string arguments do not compile.</td></tr>
      <tr><td><code>args...</code></td><td>Output / format arguments</td><td>Optional leading output stream (matching character width) followed by printable values or <code>mnp::*</code> wrappers.</td><td><code>io::println</code> appends <code>'\n'</code>; <code>fmt::print</code>/<code>printf</code> require explicit <code>\n</code> in <code>Fmt</code>.</td></tr>
      <tr><td><code>targets...</code></td><td>Mutable scan destinations</td><td>Optional leading input stream (such as <code>ibuf_file</code> or <code>ibuffer_view</code>) followed by mutable variables or helpers like <code>mnp::line_get(s)</code>.</td><td>Throws <code>fast_io::error</code> on EOF or invalid syntax.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>void</code> for <code>print</code>/<code>println</code>/<code>printf</code>/<code>scan</code>; <code>std::string</code> for <code>fast_io::concat_std</code> and <code>fast_io::fmt::concat_std</code>.</div>
  <div class="throws"><strong>Throws:</strong> <code>fast_io::error</code> on OS I/O errors or <code>io::scan</code> parse failures; allocator errors on <code>std::string</code> growth.</div>
</div>
</div>

<h2 id="compiled-migration">6. Compiled &amp; Verified Side-by-Side Example</h2>
<p>The program below combines direct <code>io::println</code>, <code>mnp::*</code> manipulators, <code>fast_io::concat_std</code>, compile-time <code>fmt::print</code>, <code>fmt::printf</code>, <code>fmt::concat_std</code>, and <code>io::scan</code>. Compiled and run with <code>g++ -std=c++26 -O2 -Wall -Wextra -I include -pthread</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="migrating_demo.cc">
#include <array>
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_dsal/string.h>
#include <fast_io_format/format.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace fmt = fast_io::fmt;

int main()
{
	int port{8080};
	double ratio{0.875};
	std::string host{"localhost"};

	io::println("connect ", host, ":", port, " ratio=", mnp::fixed(ratio, 2), " flags=", mnp::hex0x(0x2a));
	auto s1 = fast_io::concat_std(host, ":", port, " flags=", mnp::hex0xupper(0x2a));
	io::println("concat_std: ", s1);

	fmt::print<"fmt::print -> {}:{:d} hex={:#x}\n">(host, port, 42);
	fmt::printf<"fmt::printf -> %s:%d hex=%#X\n">(host, port, 42);
	auto s2 = fmt::concat_std<"{}:{}">("127.0.0.1", port);
	io::println("fmt::concat_std: ", s2);

	std::string_view input_sv{"  1024 3.25 ready"};
	fast_io::ibuffer_view ibv{input_sv};
	int a{};
	double b{};
	std::string status;
	io::scan(ibv, a, b, status);
	io::println("scanned: a=", a, " b=", b, " status=", status);
}
</script>
<script type="text/x-code" data-lang="text" data-title="Observed output">
connect localhost:8080 ratio=0.88 flags=0x2a
concat_std: localhost:8080 flags=0X2A
fmt::print -> localhost:8080 hex=0x2a
fmt::printf -> localhost:8080 hex=0X2A
fmt::concat_std: 127.0.0.1:8080
scanned: a=1024 b=3.25 status=ready
</script>

<div class="callout note">
  <p class="callout-title">Want to know how it works?</p>
  <p>Read <a href="#/tut-output">Printing Output</a> and <a href="#/tut-format">Formatting with mnp::*</a> next for full daily usage, or see <a href="#/print">Print Dispatch &amp; Format Lowering</a> and <a href="#/legacy">Interop with FILE* / iostream</a> if you need to bridge existing C/C++ stream handles.</p>
</div>
`
});
