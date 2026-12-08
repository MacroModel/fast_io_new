FIO.page('en', 'overview', {
  title: 'fast_io Documentation',
  lead: 'Cleanly separated documentation for everyday library users and library extenders.',
  badges: [
    { text: 'C++20', kind: 'info' },
    { text: 'Header-only', kind: 'ok' }
  ],
  html: String.raw`
<div class="hero">
  <h1 class="hero-title">Direct, Fast, Clear <span class="grad">fast_io</span> Docs</h1>
  <p>A header-only C++20 I/O library talking directly to OS handles across consoles, files, positioned anchors, memory regions, async rings, thread pools, and durable writes.</p>
  <div class="hero-actions">
    <a class="btn primary" href="#/quickstart">Start with the User Guide →</a>
    <a class="btn" href="#/cdp-intro">Explore Developer Docs →</a>
  </div>
</div>

<div class="stats">
  <div class="stat"><b>Header-only</b><span>No library binary to build — include and compile</span></div>
  <div class="stat"><b>Direct Syscalls</b><span>No redundant global locks or extra stream buffers</span></div>
  <div class="stat"><b>One Call Style</b><span>Same print/scan helpers for terminals, files &amp; memory</span></div>
</div>

<h2 id="entry">Choose Your Entry Point</h2>
<p>This site splits documentation into two focused parts. Start with the <strong>User Guide</strong> to read files, format output, and run tasks in your app; open <strong>Developer Docs</strong> when you want to add support for custom types or inspect the library internals.</p>

<div class="entry-grid">
  <a class="entry-card" href="#/quickstart">
    <div class="ec-top"><span class="ec-badge">User Guide · For Application Authors</span></div>
    <div class="ec-title">Build Apps with fast_io</div>
    <p>Task-focused tutorials starting from the functions you call every day, with zero internal template machinery in the way:</p>
    <ul>
      <li>Write and read values cleanly with <code>io::println</code> and <code>io::scan</code></li>
      <li>Format numbers, width, alignment with <code>mnp::*</code> and build strings via <code>concat_std</code></li>
      <li>Open files, seek safely using anchored <code>pprint</code>, and slice memory views</li>
      <li>Opt into async I/O, parallel chunks, and crash-safe transactional writes</li>
    </ul>
    <span class="ec-cta">Open User Guide (#/quickstart) →</span>
  </a>

  <a class="entry-card dev" href="#/cdp-intro">
    <div class="ec-top"><span class="ec-badge">Developer Docs · For Library &amp; Type Extenders</span></div>
    <div class="ec-title">Design &amp; Extension Internals</div>
    <p>Architecture deep dives for contributors who want to support custom types, add new I/O devices, or study the core algorithms:</p>
    <ul>
      <li>Why concept-driven dispatch replaces virtual streams and how headers layer</li>
      <li>Concept hierarchy, compile-time dispatch graphs, and fast formatting paths</li>
      <li>Extending your own structs and custom devices step by step</li>
      <li>S·P·R device models, six file layers, numeric algorithms, Lean 4 proofs &amp; benchmarks</li>
    </ul>
    <span class="ec-cta">Open Developer Docs (#/cdp-intro) →</span>
  </a>
</div>

<h2 id="hello">Hello World &amp; String Concatenation in 15 Lines</h2>
<p>Include standard string headers before <code>&lt;fast_io.h&gt;</code> in hosted applications. The snippet below was compiled and executed with <code>g++ -std=c++26 -O2 -pthread</code>:</p>

<script type="text/x-code" data-lang="cpp" data-title="hello.cc">
#include <string>
#include <string_view>
#include <fast_io.h>

int main()
{
	using namespace fast_io::io;
	std::string name{"fast_io"};
	int year{2026};
	println("Hello, ", name, "! (", year, ")");
	auto text = fast_io::concat_std("lines=", 3, ", ready=true");
	println(text);
}
</script>

<script type="text/x-code" data-lang="text" data-title="Observed output">
Hello, fast_io! (2026)
lines=3, ready=true
</script>

<h2 id="choose-path">Jump Directly by Task</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>What You Want to Do</th><th>Recommended Page</th><th>Section</th></tr></thead>
  <tbody>
    <tr><td>Set up a C++20 compiler, CMake, or single include path</td><td><a href="#/install">Install, Compilers &amp; CMake</a></td><td>User Guide</td></tr>
    <tr><td>Print numbers, hex values, floats, or padded columns</td><td><a href="#/tut-output">Printing Output</a> · <a href="#/tut-format">Formatting with mnp::*</a></td><td>User Guide</td></tr>
    <tr><td>Patch specific file offsets relative to begin, cursor, or end</td><td><a href="#/tut-positioned">Positioned Access &amp; Anchors</a> · <a href="#/memory-file-anim">Animation</a></td><td>User Guide</td></tr>
    <tr><td>Try manipulators live and inspect generated C++ calls</td><td><a href="#/playground">Interactive I/O Playground</a></td><td>User Guide</td></tr>
    <tr><td>Understand compile-time dispatch or extend custom structs</td><td><a href="#/cdp-intro">Concept-Driven Programming</a> · <a href="#/custom-types">Custom Types</a></td><td>Developer Docs</td></tr>
  </tbody>
</table>
</div>

<h2 id="basics">Four Things Worth Knowing Up Front</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>Common Question</th><th>How It Works in fast_io</th><th>Where to Read</th></tr></thead>
  <tbody>
    <tr><td>Do I need to link a library?</td><td>No. <code>fast_io</code> is header-only — add <code>include/</code> to your include path and compile with C++20 or newer.</td><td><a href="#/install">Install &amp; CMake</a></td></tr>
    <tr><td>Why include <code>&lt;string&gt;</code> before <code>&lt;fast_io.h&gt;</code>?</td><td>So <code>fast_io</code> detects standard string headers you chose to opt into without forcing heavy includes on everyone.</td><td><a href="#/quickstart">Quick Start</a></td></tr>
    <tr><td>Why use <code>fast_io::concat_std</code>?</td><td>The older <code>fast_io::concat</code> helper is deprecated; use <code>concat_std</code> or <code>concat_fast_io</code> for full strings.</td><td><a href="#/tut-strings">Strings &amp; Concatenation</a></td></tr>
    <tr><td>How are runtime errors reported?</td><td>I/O errors throw <code>fast_io::error</code>, while <code>io::scan</code> returns a boolean result for end-of-input / parse failures.</td><td><a href="#/tut-input">Reading Input</a></td></tr>
  </tbody>
</table>
</div>

<h2 id="platforms">Supported Compilers &amp; Targets</h2>
<p><code>fast_io</code> targets C++20 and newer and runs across hosted desktop/server toolchains as well as minimal freestanding environments without an OS runtime.</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Requirement</th><th>Supported Baseline</th><th>Notes</th></tr></thead>
  <tbody>
    <tr><td>C++ Standard</td><td>C++20 or newer</td><td>Tested with GCC <code>&ge; 15</code>, Clang <code>&ge; 21</code>, and MSVC</td></tr>
    <tr><td>Environments</td><td>Linux, Windows (hosted), and freestanding</td><td>Core formatting and memory regions require no heap or C runtime</td></tr>
    <tr><td>Build System</td><td>CMake <code>&ge; 3.15</code> or direct include path</td><td>Header-only library under <code>include/</code></td></tr>
  </tbody>
</table>
</div>

<h2 id="next-steps">Suggested Reading Order</h2>
<div class="grid-3">
  <a class="card link" href="#/tut-output">
    <h4>1. Terminal &amp; Formatting</h4>
    <p>Use <code>println</code>, <code>scan</code>, and <code>mnp::hex</code> / <code>fixed</code> / <code>width</code> without sticky stream state flags.</p>
  </a>
  <a class="card link" href="#/tut-files">
    <h4>2. Files, Anchors &amp; Regions</h4>
    <p>Open native files, patch exact offsets using <code>mnp::beg</code>/<code>cur</code>/<code>end</code>, or work directly on memory views.</p>
  </a>
  <a class="card link" href="#/tut-async">
    <h4>3. Async, Parallel &amp; Tx</h4>
    <p>Drop <code>mnp::async</code>, <code>mnp::parallel</code>, or <code>mnp::tx::durable</code> right into your call arguments when you need them.</p>
  </a>
</div>
<ol class="steps">
  <li><strong>Verify your toolchain:</strong> check compiler requirements on <a href="#/install">Install &amp; CMake</a>, run <a href="#/quickstart">Quick Start</a>, or skim <a href="#/migrating">Migrating from iostream / stdio / fmt</a>.</li>
  <li><strong>Master daily text I/O:</strong> read <a href="#/tut-output">Printing Output</a>, <a href="#/tut-input">Reading Input</a>, <a href="#/tut-format">Formatting with mnp::*</a>, and <a href="#/tut-strings">Strings &amp; Concatenation</a>.</li>
  <li><strong>Work with files &amp; memory:</strong> follow <a href="#/tut-files">Opening &amp; Managing Files</a> and <a href="#/tut-positioned">Positioned Access &amp; Anchors</a>, then explore <a href="#/tut-async">Async</a>, <a href="#/tut-parallel">Parallel</a>, and <a href="#/tut-transactions">Transactions</a> as needed.</li>
  <li><strong>Switch to internals anytime:</strong> use the top toggle in the sidebar to switch between <em>User Guide</em> and <em>Developer Docs</em>.</li>
</ol>
`
});
