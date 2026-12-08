FIO.page('en', 'legacy', {
  title: 'Interop with FILE* / iostream',
  lead: 'Adopt fast_io incrementally alongside existing C FILE* APIs and C++ iostream / std::filebuf codebases using c_file, c_io_observer, c_stdin/c_stdout/c_stderr, filebuf_file, and filebuf_io_observer.',
  badges: [
    { text: 'User Guide', kind: 'ok' },
    { text: 'C / C++ Interop', kind: 'info' }
  ],
  html: String.raw`
<h2 id="c-file-interop">1. Sharing C <code>FILE*</code> Streams: <code>c_file</code> &amp; <code>c_io_observer</code></h2>
<p>When migrating an application step by step or calling third-party C libraries that accept a <code>std::FILE*</code>, include <code>&lt;fast_io.h&gt;</code> (for <code>c_file</code> / <code>c_io_observer</code>) or <code>&lt;fast_io_legacy.h&gt;</code> (which includes both C and C++ <code>filebuf</code> support). <code>fast_io::c_file</code> owns a <code>std::FILE*</code> accessible via <code>.fp</code>, while <code>fast_io::c_io_observer</code> wraps an already-open <code>std::FILE*</code> without taking ownership.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::c_file cf(path_or_temp, open_mode...);
fast_io::c_io_observer obs{existing_fp};

// Standard C stream observers (buffered C stdin / stdout / stderr):
auto in_obs  = fast_io::c_stdin();
auto out_obs = fast_io::c_stdout();
auto err_obs = fast_io::c_stderr();
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>path_or_temp</code></td><td>Path or <code>fast_io::io_temp</code></td><td>File path, directory-relative path via <code>at(dir)</code>, or <code>fast_io::io_temp</code>.</td><td>Access the underlying pointer directly as <code>cf.fp</code> to pass to <code>std::fprintf</code> / <code>std::fflush</code>.</td></tr>
      <tr><td><code>open_mode...</code></td><td>Optional mode &amp; perms</td><td><code>fast_io::open_mode</code> bitmask and optional <code>fast_io::perms</code>.</td><td>Defaults to binary-compatible mode; pass <code>open_mode::text</code> if C text translation is desired.</td></tr>
      <tr><td><code>existing_fp</code></td><td><code>std::FILE*</code></td><td>Any non-null open C stream (for example returned by a legacy C library or <code>cf.fp</code>).</td><td><code>c_io_observer</code> never calls <code>std::fclose</code> on destruction.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Owning <code>c_file</code> or non-owning <code>c_io_observer</code> compatible with <code>io::print</code>, <code>io::println</code>, <code>io::scan</code>, and <code>io::transmit</code>.</div>
  <div class="throws"><strong>Throws:</strong> Opening <code>c_file</code> throws <code>fast_io::error</code> on failure; creating observers is <code>noexcept</code>.</div>
</div>
</div>

<div class="callout tip">
  <p class="callout-title">Flush before switching between C stdio and <code>fast_io</code></p>
  <p><code>fast_io::c_io_observer</code> reads and writes straight through the underlying <code>FILE*</code> buffer pointers cleanly, and when interleaving <code>io::println(cf, ...)</code> with <code>std::fprintf(cf.fp, ...)</code> or seeking back via <code>std::rewind(cf.fp)</code>, flush with <code>std::fflush(cf.fp)</code> first so C stdio state stays synchronized.</p>
</div>

<h2 id="filebuf-interop">2. Sharing C++ <code>std::filebuf</code> &amp; <code>std::fstream</code>: <code>filebuf_file</code> &amp; <code>filebuf_io_observer</code></h2>
<p>Include <code>&lt;fast_io_legacy.h&gt;</code> (along with <code>&lt;fstream&gt;</code> / <code>&lt;iostream&gt;</code> before it if used) to interoperate seamlessly with standard C++ streams. <code>fast_io::filebuf_file</code> owns a heap-allocated <code>std::filebuf*</code> exposed through <code>.fb</code>, which you can bind directly to a <code>std::iostream</code> or move into an existing <code>std::fstream</code>.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::filebuf_file fbf(path_or_temp, open_mode...);

// Pattern A: Bind std::iostream directly to fbf.fb
std::iostream bound_stream(fbf.fb);

// Pattern B: Move an opened filebuf_file into std::fstream, then observe fs.rdbuf()
std::fstream fs;
*fs.rdbuf() = std::move(*fbf.fb);
fast_io::filebuf_io_observer obs{fs.rdbuf()};
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>path_or_temp</code></td><td>Path or <code>fast_io::io_temp</code></td><td>File path, <code>at(dir)</code> path, or <code>fast_io::io_temp</code>.</td><td>Allows opening temporary files or setting POSIX/Win32 modes/permissions cleanly before attaching <code>std::iostream</code>.</td></tr>
      <tr><td><code>open_mode...</code></td><td>Optional mode &amp; perms</td><td><code>fast_io::open_mode</code> bitmask and optional <code>fast_io::perms</code>.</td><td>Matches standard <code>fast_io</code> file open semantics.</td></tr>
      <tr><td><code>fbf.fb</code> / <code>fs.rdbuf()</code></td><td><code>std::filebuf*</code></td><td>Concrete <code>std::filebuf*</code> pointer wrapped by <code>filebuf_io_observer</code>.</td><td>Note: pass a concrete <code>std::filebuf*</code> (<code>fbf.fb</code> or <code>std::fstream::rdbuf()</code>), not a generic <code>std::streambuf*</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Owning <code>filebuf_file</code> or non-owning <code>filebuf_io_observer</code> usable with <code>io::print</code>, <code>io::println</code>, <code>io::scan</code>, and <code>io::transmit</code>.</div>
  <div class="throws"><strong>Throws:</strong> Opening <code>filebuf_file</code> throws <code>fast_io::error</code> on failure; constructing <code>filebuf_io_observer</code> is <code>noexcept</code>.</div>
</div>
</div>

<h2 id="layer-conversion">3. Which Legacy Wrapper Fits Your Migration?</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>Existing Codebase API</th><th>Recommended Wrapper</th><th>Interleaving Rule</th></tr></thead>
  <tbody>
    <tr><td>Functions taking <code>FILE*</code> (<code>fprintf</code>, legacy C plugins)</td><td><code>fast_io::c_file</code> / <code>c_io_observer</code></td><td>Pass <code>cf.fp</code>; call <code>std::fflush</code> before seeking or handing across boundaries.</td></tr>
    <tr><td>Console <code>stdout</code> / <code>stderr</code> / <code>stdin</code></td><td><code>c_stdout()</code> / <code>c_stderr()</code> / <code>c_stdin()</code></td><td>Already synchronized with C <code>printf</code>; zero extra wrapper needed.</td></tr>
    <tr><td>Functions taking <code>std::istream&amp;</code> / <code>std::ostream&amp;</code></td><td><code>filebuf_file</code> + <code>std::iostream(fbf.fb)</code></td><td>Call <code>stream.flush()</code> before seeking or switching between <code>stream &lt;&lt;</code> and <code>io::scan</code>.</td></tr>
    <tr><td>Existing <code>std::fstream</code> / <code>std::ifstream</code> / <code>std::ofstream</code></td><td><code>filebuf_io_observer{fs.rdbuf()}</code></td><td>Lets hot loops print/scan through <code>fast_io</code> while older code keeps using <code>fs</code>.</td></tr>
  </tbody>
</table>
</div>

<h2 id="compiled-example">4. Complete Compiled Example</h2>
<p>Compiled and executed with <code>g++ -std=c++26 -O2 -I include -pthread</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_legacy_demo.cc">
#include <cstdio>
#include <fstream>
#include <iostream>
#include <string>
#include <fast_io_legacy.h>

namespace io = fast_io::io;

int main()
{
	// 1. C FILE* interoperability: c_file, c_io_observer & c_stdout()
	{
		fast_io::c_file cf(fast_io::io_temp);
		io::println(cf, "from_c_file ", 11);
		std::fflush(cf.fp);
		std::fprintf(cf.fp, "from_fprintf %d\n", 22);
		std::fflush(cf.fp);

		std::rewind(cf.fp);
		fast_io::c_io_observer obs{cf.fp};
		std::string s1, s2;
		int n1{}, n2{};
		io::scan(obs, s1, n1, s2, n2);
		io::println(fast_io::c_stdout(), "c_file: ", s1, "=", n1, ", ", s2, "=", n2);
	}

	// 2. C++ std::filebuf / iostream interop: bind std::iostream to filebuf_file
	{
		fast_io::filebuf_file fbf(fast_io::io_temp);
		std::iostream stream(fbf.fb);
		io::println(fbf, "fast_io_line ", 101);
		stream << "iostream_line " << 202 << '\n';
		stream.flush();

		stream.seekg(0);
		fast_io::filebuf_io_observer fb_obs{fbf.fb};
		std::string k1, k2;
		int v1{}, v2{};
		io::scan(fb_obs, k1, v1, k2, v2);
		io::println("filebuf_bound: ", k1, "=", v1, ", ", k2, "=", v2);
	}

	// 3. Moving an opened filebuf_file into std::fstream + using filebuf_io_observer
	{
		fast_io::filebuf_file fbf(fast_io::io_temp);
		std::fstream fs;
		*fs.rdbuf() = std::move(*fbf.fb);
		fast_io::filebuf_io_observer obs{fs.rdbuf()};
		io::println(obs, "moved_ok ", 303);
		fs << "stream_tail " << 404 << '\n';
		fs.flush();

		fs.seekg(0);
		std::string a, b;
		int x{}, y{};
		io::scan(obs, a, x, b, y);
		io::println("filebuf_moved: ", a, "=", x, ", ", b, "=", y);
	}
}
</script>
<script type="text/x-code" data-lang="text" data-title="Observed output (stdout)">
c_file: from_c_file=11, from_fprintf=22
filebuf_bound: fast_io_line=101, iostream_line=202
filebuf_moved: moved_ok=303, stream_tail=404
</script>

<div class="callout note">
  <p class="callout-title">Want to know how it works?</p>
  <p>Curious how <code>fast_io</code>'s six file layers connect <code>wine_file</code>, <code>nt_file</code>, <code>win32_file</code>, <code>posix_file</code>, <code>c_file</code>, and <code>filebuf_file</code> cleanly with direct buffer-pointer access? See <a href="#/device-layers">File &amp; Device Stack Layers</a>.</p>
</div>
`
});
