FIO.page('en', 'install', {
  title: 'Install, Compilers & CMake',
  lead: 'Add fast_io to any C++20 or newer project without building a binary library: check compiler baselines, configure -I include or CMake, choose hosted vs. freestanding headers, and verify your toolchain.',
  badges: [
    { text: 'Header-only', kind: 'ok' },
    { text: 'C++20+', kind: 'info' },
    { text: 'CMake >= 3.15', kind: 'info' }
  ],
  html: String.raw`
<h2 id="requirements">1. Supported Compilers &amp; Platform Baselines</h2>
<p><code>fast_io</code> is a header-only C++20 library. There is no compiled <code>.a</code>, <code>.so</code>, or <code>.lib</code> artifact to build or link — you point your compiler at the <code>include/</code> directory and build with C++20 or newer.</p>
<div class="table-wrap">
  <table>
    <thead><tr><th>Component</th><th>Minimum Baseline</th><th>Recommended Flags &amp; Notes</th></tr></thead>
    <tbody>
      <tr><td>GCC</td><td>GCC 15 or newer</td><td><code>-std=c++20</code> / <code>-std=c++23</code> / <code>-std=c++26</code>, add <code>-pthread</code> for threads/parallel pools</td></tr>
      <tr><td>Clang</td><td>Clang 21 or newer</td><td>Works with both libstdc++ and libc++; add <code>-pthread</code> on POSIX for parallel I/O</td></tr>
      <tr><td>MSVC</td><td>Visual Studio with C++20 support</td><td><code>/std:c++20</code> (or <code>/std:c++latest</code>), <code>/EHsc</code>, and <code>/utf-8</code> recommended</td></tr>
      <tr><td>CMake</td><td>CMake 3.15 or newer</td><td>Include directory integration or <code>cmake --install</code> for system headers</td></tr>
      <tr><td>Targets</td><td>Linux, Windows, macOS, BSD, WASI, Bare-metal</td><td>Switch between hosted OS headers and freestanding headers as needed</td></tr>
    </tbody>
  </table>
</div>

<h2 id="direct-compile">2. Compiling Directly with <code>-I include</code></h2>
<p>If you cloned or copied <code>fast_io</code> into your project tree, pass its <code>include/</code> directory directly to the compiler. When using parallel thread pools or multithreaded synchronization on POSIX platforms, always include <code>-pthread</code>.</p>
<div class="tabs">
  <div class="tab" data-label="GCC / Clang (Linux &amp; macOS)">
<script type="text/x-code" data-lang="sh" data-title="Direct compilation with g++ or clang++">
# Standard C++20 / C++26 build with warning flags and thread support
g++ -std=c++26 -O2 -Wall -Wextra -I /path/to/fast_io/include -pthread main.cc -o app

# Or with Clang 21+
clang++ -std=c++26 -O2 -Wall -Wextra -I /path/to/fast_io/include -pthread main.cc -o app
</script>
  </div>
  <div class="tab" data-label="MSVC (Windows)">
<script type="text/x-code" data-lang="sh" data-title="Direct compilation with cl.exe">
cl /std:c++20 /O2 /EHsc /utf-8 /I C:\path\to\fast_io\include main.cc /Fe:app.exe
</script>
  </div>
</div>

<h2 id="cmake-setup">3. Integrating with CMake (<code>&ge; 3.15</code>)</h2>
<p>The top-level <code>CMakeLists.txt</code> sets C++20 and installs the <code>include/</code> header tree. In your own project's <code>CMakeLists.txt</code>, create an <code>INTERFACE</code> library pointing to <code>include/</code> (or add the path via <code>target_include_directories</code>) and link <code>Threads::Threads</code> whenever your app uses threads or <code>fast_io::parallel</code>.</p>
<script type="text/x-code" data-lang="cmake" data-title="CMakeLists.txt (project integration)">
cmake_minimum_required(VERSION 3.15)
project(my_fast_io_app LANGUAGES CXX)

find_package(Threads REQUIRED)

add_library(fast_io INTERFACE)
target_include_directories(fast_io INTERFACE third_party/fast_io/include)
target_compile_features(fast_io INTERFACE cxx_std_20)

add_executable(my_app main.cc)
target_link_libraries(my_app PRIVATE fast_io Threads::Threads)
</script>
<p>If you prefer installing <code>fast_io</code> headers system-wide or into a local prefix, run CMake's install step:</p>
<script type="text/x-code" data-lang="sh" data-title="Installing headers with CMake">
cmake -B build -S /path/to/fast_io -DCMAKE_INSTALL_PREFIX=/usr/local
cmake --install build
</script>

<h2 id="headers-freestanding">4. Hosted vs. Freestanding Headers &amp; Build Macros</h2>
<p><code>fast_io</code> organizes its entry headers in layers so desktop apps get everything out of the box while embedded kernels pay zero OS or runtime overhead. Choose the lowest header that fits your environment:</p>
<div class="table-wrap">
  <table>
    <thead><tr><th>Header</th><th>Environment</th><th>What You Get</th></tr></thead>
    <tbody>
      <tr><td><code>&lt;fast_io.h&gt;</code></td><td>Hosted OS (default)</td><td>Console I/O (<code>io::print</code>, <code>io::println</code>, <code>io::scan</code>, <code>io::perr</code>), OS files, memory views, threads, and <code>concat_std</code> (once <code>&lt;string&gt;</code> is included first).</td></tr>
      <tr><td><code>&lt;fast_io_device.h&gt;</code></td><td>Hosted OS</td><td>Buffered and lockable file types: <code>obuf_file</code>, <code>ibuf_file</code>, <code>iobuf_file</code>, <code>dir_file</code>, pipes, and sockets.</td></tr>
      <tr><td><code>&lt;fast_io_format/format.h&gt;</code></td><td>Hosted or Freestanding</td><td>Optional compile-time format string syntax (<code>fast_io::fmt::print&lt;"{}"&gt;</code>, <code>fmt::printf</code>, <code>fmt::concat_std</code>).</td></tr>
      <tr><td><code>&lt;fast_io_freestanding.h&gt;</code></td><td>Freestanding + allocator/exceptions</td><td>Buffered streams, floating-point formatting, encoding filters, and coroutine helpers without OS filesystem calls.</td></tr>
      <tr><td><code>&lt;fast_io_core.h&gt;</code></td><td>Strict Freestanding</td><td>Integer/string formatting, <code>io::parse_by_scan</code>, and memory region helpers (<code>oregion_view</code>, <code>io::rprint</code>) with zero heap allocation or exceptions.</td></tr>
    </tbody>
  </table>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp" data-title="Preprocessor switches &amp; core entry functions">
// Define optional switches BEFORE including <fast_io.h> (or pass -D on the command line):
#define FAST_IO_DISABLE_DEBUG_PRINT      // Compiles out io::debug_print* helpers
// #define FAST_IO_DISABLE_FLOATING_POINT // Omits floating-point printers/parsers

#include <string>
#include <fast_io.h>

// Verification functions used below:
void        fast_io::io::println(Args &&...args);
std::string fast_io::concat_std(Args &&...args);
std::size_t fast_io::io::rprint(Reg &&reg, Pos pos, Args &&...args);
std::size_t fast_io::io::rprint(Reg &&reg, Off off, SeekDir sdir, Args &&...args);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Symbol / Macro</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>FAST_IO_DISABLE_DEBUG_PRINT</code></td><td>Macro flag</td><td>Disables <code>io::debug_print</code>, <code>debug_println</code>, <code>debug_perr</code>, and <code>debug_perrln</code> declarations when defined before <code>&lt;fast_io.h&gt;</code>.</td><td>Useful in strict release builds to ensure zero debug calls remain.</td></tr>
      <tr><td><code>FAST_IO_DISABLE_FLOATING_POINT</code></td><td>Macro flag</td><td>Excludes floating-point formatting and parsing machinery for integer-only freestanding binaries.</td><td>Undefined by default (full IEEE-754 formatting active).</td></tr>
      <tr><td><code>FAST_IO_ENABLE_HOSTED_FEATURES</code></td><td>Macro flag</td><td>Enables hosted OS features even when standard library macros report a freestanding configuration.</td><td>Only needed for custom cross-compilation toolchains.</td></tr>
      <tr><td><code>args...</code></td><td>Printable values</td><td>Zero or more numbers, strings, views, or <code>mnp::*</code> formatters passed to <code>println</code> / <code>concat_std</code> / <code>rprint</code>.</td><td>Left-to-right order; <code>println</code> adds a trailing newline.</td></tr>
      <tr><td><code>reg, pos / off, sdir</code></td><td>Memory region, coordinate</td><td>Destination memory region (e.g., <code>fast_io::oregion_view</code>) and coordinate (non-negative offset, <code>mnp::beg</code>/<code>mnp::end</code>, or <code>(off, seek_beg/seek_end)</code>; <code>cur</code> is invalid on Region).</td><td>Used in freestanding environments via <code>&lt;fast_io_core.h&gt;</code>; returns absolute end byte offset.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Build Output:</strong> Freestanding targets compile cleanly with <code>-ffreestanding -fno-exceptions -fno-rtti</code>; hosted apps link with standard C++ startup runtime and optional <code>-pthread</code>.</div>
  <div class="throws"><strong>Compile Errors:</strong> Including <code>&lt;fast_io.h&gt;</code> under C++17 or older stops immediately with a clear diagnostic asking for C++20 or newer.</div>
</div>
</div>

<div class="callout tip">
  <p class="callout-title">Always include &lt;string&gt; before &lt;fast_io.h&gt;</p>
  <p><code>fast_io</code> checks whether you already included <code>&lt;string&gt;</code> or <code>&lt;string_view&gt;</code> so minimal builds do not pay for unused standard headers. Putting <code>#include &lt;string&gt;</code> above <code>#include &lt;fast_io.h&gt;</code> unlocks <code>std::string</code> printing, scanning, and <code>concat_std</code> automatically.</p>
</div>

<h2 id="verify-toolchain">5. Verify Your Toolchain</h2>
<p>Save either snippet below to test your compiler right away. Both programs were compiled and verified with GCC 15.2:</p>

<script type="text/x-code" data-lang="cpp" data-title="verify_hosted.cc (hosted C++26 verification)">
#include <string>
#include <string_view>
#include <fast_io.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

int main()
{
	std::string label{"fast_io"};
	auto msg = fast_io::concat_std("Toolchain OK: ", label, " C++", 20, "+ hex=", mnp::hex0xupper(2026));
	io::println(msg);
}
</script>
<script type="text/x-code" data-lang="text" data-title="Observed output (g++ -std=c++26 -O2 -I include -pthread)">
Toolchain OK: fast_io C++20+ hex=0X7EA
</script>

<script type="text/x-code" data-lang="cpp" data-title="verify_freestanding.cc (no exceptions, no RTTI, no heap)">
#include <fast_io_core.h>
#include <array>

int main()
{
	std::array<char, 32> buf{};
	fast_io::oregion_view reg{buf.data(), buf.size()};
	auto end = fast_io::io::rprint(reg, 0u, "fs=", fast_io::mnp::hex0x(42u));
	return end == 7u ? 0 : 1;
}
</script>
<script type="text/x-code" data-lang="sh" data-title="Observed freestanding check">
g++ -std=c++20 -O2 -ffreestanding -fno-exceptions -fno-rtti -Wall -Wextra -I include -c verify_freestanding.cc -o verify_freestanding.o
# Exit code: 0
</script>

<div class="callout note">
  <p class="callout-title">Want to know how it works?</p>
  <p>Explore how the five header layers build on each other without adding runtime overhead in <a href="#/architecture">Layered Header Architecture</a>, or look up every header entry point in the <a href="#/header-map">Header Map</a>. Ready to write your first file and input program? Continue to <a href="#/quickstart">Quick Start: First Program</a>.</p>
</div>
`
});
