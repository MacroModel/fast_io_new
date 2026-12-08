FIO.page('en', 'device-layers', {
  title: 'The Six File Layers & Cross-Layer Interop',
  lead: 'How fast_io stacks six OS and library file abstractions from raw Unix-host descriptors up to std::basic_filebuf, moving ownership strictly bottom-to-top while borrowing downward with zero-overhead static_cast to io_observer.',
  badges: [
    { kind: 'info', text: '6 File Layers' },
    { kind: 'accent', text: 'Bottom-Up Move · Top-Down Cast' },
    { kind: 'ok', text: 'Zero-Overhead Observer Borrow' }
  ],
  html: String.raw`
<div class="callout note">
  <p class="callout-title">Looking for day-to-day file opening, reading, and writing?</p>
  <p>This developer guide documents the six-layer file hierarchy and handle/ownership interoperability. For normal application file I/O with <code>native_file</code>, <code>obuf_file</code>, and <code>ibuf_file</code>, start with <a href="#/tut-files">Files &amp; Paths</a> in the User Guide.</p>
</div>

<h2 id="layer-hierarchy">1. The Six-Layer File Hierarchy</h2>
<p>Every hosted file wrapper in <code>fast_io</code> sits at a well-defined rank in a six-layer stack spanning raw host descriptors to standard C++ stream buffers. On each platform, <a class="src" data-src="include/fast_io_hosted/platforms/native_base.h" data-line="40">native_base.h</a> aliases <code>fast_io::native_file</code> directly to the lowest general-purpose kernel layer available on that target (<code>basic_posix_file&lt;char&gt;</code> on POSIX/Linux/macOS, <code>basic_nt_file&lt;char&gt;</code> on NT/Windows, or <code>basic_win32_file&lt;char&gt;</code> on Win9x):</p>

<div class="table-wrap">
<table>
  <thead><tr><th>Rank (Bottom &rarr; Top)</th><th>Owning File / Non-Owning Observer</th><th>Native Handle</th><th>Header Source</th><th>Role &amp; Buffering Layer</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>1 (Lowest) · Wine</strong></td>
      <td><code>wine_file</code> / <code>wine_io_observer</code><br/>(<code>basic_wine_family_*</code>)</td>
      <td><code>wine_host_fd_t</code></td>
      <td><a class="src" data-src="include/fast_io_hosted/platforms/wine/wine.h" data-line="14">wine/wine.h</a></td>
      <td>Host-side descriptor inside Wine Unix-call escape hatch (<code>host_fd</code> with +1 Unix bias on Unix-like hosts).</td>
    </tr>
    <tr>
      <td><strong>2 · NT Native</strong></td>
      <td><code>nt_file</code>, <code>zw_file</code> / <code>nt_io_observer</code><br/>(<code>basic_nt_family_*</code>)</td>
      <td><code>void *</code> (NT <code>HANDLE</code>)</td>
      <td><a class="src" data-src="include/fast_io_hosted/platforms/nt.h" data-line="661">platforms/nt.h</a></td>
      <td>Direct <code>NtReadFile</code> / <code>NtWriteFile</code> / <code>Zw*</code> syscalls; supports case-sensitive <code>io_kernel</code> namespaces and handles below Win32.</td>
    </tr>
    <tr>
      <td><strong>3 · Win32 API</strong></td>
      <td><code>win32_file</code> / <code>win32_io_observer</code><br/>(<code>basic_win32_family_*</code>)</td>
      <td><code>void *</code> (<code>HANDLE</code>)</td>
      <td><a class="src" data-src="include/fast_io_hosted/platforms/win32.h" data-line="573">platforms/win32.h</a></td>
      <td>Kernel32 <code>ReadFile</code> / <code>WriteFile</code> / <code>CreateFileW</code> wrappers; shares <code>HANDLE</code> representation with NT layer.</td>
    </tr>
    <tr>
      <td><strong>4 · POSIX</strong></td>
      <td><code>posix_file</code>, <code>dos_file</code> / <code>posix_io_observer</code><br/>(<code>basic_posix_family_*</code>)</td>
      <td><code>int</code> (<code>fd</code>)</td>
      <td><a class="src" data-src="include/fast_io_hosted/platforms/posix.h" data-line="483">platforms/posix.h</a></td>
      <td>Unbuffered <code>read</code>/<code>write</code>/<code>pread</code>/<code>pwrite</code> syscalls on OS file descriptors (and CRT <code>fd</code> bridging on Windows/Cygwin).</td>
    </tr>
    <tr>
      <td><strong>5 · C stdio</strong></td>
      <td><code>c_file</code>, <code>c_file_unlocked</code> / <code>c_io_observer</code><br/>(<code>basic_c_family_*</code>)</td>
      <td><code>std::FILE *</code></td>
      <td><a class="src" data-src="include/fast_io_legacy_impl/c/impl.h" data-line="679">c/impl.h</a></td>
      <td>Direct libc internal buffer hacks (<code>FILE*</code> unlocked/locked put/get pointers for glibc, MSVCRT, UCRT, musl, BSD).</td>
    </tr>
    <tr>
      <td><strong>6 (Top) · C++ iostream</strong></td>
      <td><code>filebuf_file</code> / <code>filebuf_io_observer</code><br/>(<code>basic_filebuf_file</code>, <code>basic_general_streambuf_io_observer</code>)</td>
      <td><code>std::basic_filebuf&lt;CharT&gt; *</code></td>
      <td><a class="src" data-src="include/fast_io_legacy_impl/filebuf/filebuf_file.h" data-line="7">filebuf_file.h</a><br/><a class="src" data-src="include/fast_io_legacy_impl/filebuf/streambuf_io_observer.h" data-line="13">streambuf_io_observer.h</a></td>
      <td>Constructs and adapts <code>std::basic_filebuf</code> (libstdc++, libc++, MSVC STL) atop <code>c_file</code> for C++ stream API interop.</td>
    </tr>
  </tbody>
</table>
</div>

<div class="callout info">
  <p class="callout-title">The Fundamental Layer Rule: Move Up, Cast Down</p>
  <p>Ownership in <code>fast_io</code> is strictly monotonic: <strong>from bottom to top we do a move</strong> (consuming the lower owning file so only the upper owner runs cleanup/<code>fclose</code>/<code>delete</code>); <strong>from top to bottom we do a <code>static_cast</code> to the lower-level <code>io_observer</code></strong> (borrowing the kernel descriptor or <code>FILE*</code> non-owningly with zero allocation or syscalls).</p>
</div>

<h2 id="upward-move">2. Bottom-to-Top Ownership Transfer (<code>std::move</code> &amp; <code>io_construct_t</code>)</h2>
<p>Higher layers add userspace state (CRT file tables, <code>FILE*</code> locks/buffers, or C++ <code>std::basic_filebuf</code> vtables) around lower kernel handles. Converting upward transfers unique ownership via rvalue move construction so there is never a double close:</p>
<ul>
  <li><strong>POSIX &rarr; C stdio</strong> (<a class="src" data-src="include/fast_io_legacy_impl/c/impl.h" data-line="1018">c/impl.h:1018</a>): <code>c_file cf{std::move(pf), open_mode::in | open_mode::out}</code> calls <code>my_c_file_open_impl(phd.fd, om)</code> (<code>fdopen</code> / <code>_fdopen</code>) and immediately resets <code>phd.fd = -1</code>.</li>
  <li><strong>C stdio / POSIX &rarr; <code>filebuf_file</code></strong> (<a class="src" data-src="include/fast_io_legacy_impl/filebuf/filebuf_file.h" data-line="34">filebuf_file.h:34–56</a>): moving a <code>basic_c_family_file</code> opens the STL <code>std::basic_filebuf</code> around <code>chd.fp</code> and zeroes <code>chd.fp = nullptr</code>; moving a <code>basic_posix_family_file</code> chains through <code>basic_c_file_unlocked</code> first.</li>
  <li><strong>NT / Win32 &rarr; POSIX / C / filebuf (Windows &amp; Cygwin)</strong> (<a class="src" data-src="include/fast_io_hosted/platforms/posix.h" data-line="1783">posix.h:1783</a>, <a class="src" data-src="include/fast_io_legacy_impl/c/impl.h" data-line="1031">c/impl.h:1031</a>): moving a Win32 or NT handle creates the owning CRT/Cygwin descriptor and empties the moved-from Windows handle via <code>release()</code>.</li>
  <li><strong>Non-owning bridge via <code>io_construct_t</code></strong>: When the lower handle belongs to external code (for example stdin or a caller-owned handle), constructors tagged with <code>fast_io::io_construct</code> wrap an <code>*_io_observer</code> into a new upper resource handle, while <code>fast_io::io_dup</code> duplicates the underlying kernel descriptor (<code>dup</code> / <code>DuplicateHandle</code>) into an independent owning handle.</li>
</ul>

<h2 id="downward-cast">3. Top-to-Bottom Borrowing via <code>static_cast</code> to <code>io_observer</code></h2>
<p>Every upper observer defines <code>explicit operator basic_&lt;lower&gt;_io_observer&lt;...&gt;() const noexcept</code> along the downward chain, letting you reach zero-overhead kernel I/O, positioned <code>io::pprint</code>/<code>io::pscan</code>, memory mapping, or process redirection from any C++ <code>std::ostream</code>, <code>filebuf_file</code>, or C <code>FILE*</code>:</p>
<ul>
  <li><strong><code>basic_general_streambuf_io_observer</code></strong> (<a class="src" data-src="include/fast_io_legacy_impl/filebuf/streambuf_io_observer.h" data-line="39">streambuf_io_observer.h:39–60</a>) casts down via <code>static_cast&lt;c_io_observer&gt;(fb)</code> (using <code>fp_hack</code>) and chains to <code>posix_io_observer</code>, <code>win32_io_observer</code>, and <code>nt_io_observer</code>.</li>
  <li><strong><code>basic_c_family_io_observer</code></strong> (<a class="src" data-src="include/fast_io_legacy_impl/c/impl.h" data-line="703">c/impl.h:703–717</a>) casts down to <code>posix_io_observer</code> (via <code>my_fileno_impl</code>), <code>win32_io_observer</code>, and <code>nt_io_observer</code>, and also exposes non-locking <code>unlocked_handle()</code>.</li>
  <li><strong><code>basic_posix_family_io_observer</code></strong> (<a class="src" data-src="include/fast_io_hosted/platforms/posix.h" data-line="501">posix.h:501–509</a>) casts down on Windows/Cygwin to <code>win32_io_observer</code> and <code>nt_io_observer</code> (<code>my_get_osfile_handle(fd)</code>).</li>
  <li><strong><code>basic_win32_family_io_observer</code></strong> (<a class="src" data-src="include/fast_io_hosted/platforms/win32.h" data-line="590">win32.h:590</a>) casts to <code>nt_io_observer</code> simply by wrapping the same <code>HANDLE</code>.</li>
</ul>

<div class="callout warn">
  <p class="callout-title">Flush Upper Buffers Before Calling Lower Observers Directly</p>
  <p>A downward <code>static_cast</code> to <code>posix_io_observer</code> or <code>nt_io_observer</code> bypasses userspace buffers held by <code>FILE*</code> or <code>std::basic_filebuf</code>. Always flush the upper layer (e.g., <code>fb.fb-&gt;pubsync()</code>, <code>fflush</code> / <code>io_stream_buffer_flush</code>) before issuing unbuffered writes or positioned reads through a borrowed lower observer, and never store a borrowed observer past the owner&rsquo;s lifetime.</p>
</div>

<h2 id="observer-api">4. Cross-Layer Move &amp; Cast API Reference</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 1. Move bottom -> top (transfers ownership; source handle becomes empty)
basic_c_family_file(basic_posix_family_file<pfamily, ch_type> &&phd, open_mode om);
basic_filebuf_file(basic_c_family_file<family, char_type> &&chd, open_mode mode);
basic_filebuf_file(basic_posix_family_file<family, char_type> &&piohd, open_mode mode);

// 2. Non-owning borrow up via io_construct_t or independent dup via io_dup_t
explicit constexpr basic_c_family_file(io_construct_t, basic_posix_family_io_observer<pfamily, ch_type> piob, open_mode om) noexcept;
basic_filebuf_file(io_construct_t, basic_c_family_io_observer<family, char_type> ciob, open_mode mode);
basic_posix_family_file(io_dup_t, basic_posix_family_io_observer<family, ch_type> piob);

// 3. Cast top -> bottom via explicit io_observer conversion operators (no ownership transfer)
explicit operator basic_c_family_io_observer<family, char_type>() const noexcept;
explicit operator basic_posix_family_io_observer<fam, char_type>() const noexcept;
explicit operator basic_win32_family_io_observer<fam, char_type>() const noexcept;
explicit operator basic_nt_family_io_observer<fam, char_type>() const noexcept;
</script>
<div class="api-body">
  <p>Namespaces: <code>fast_io</code>. Sources: <a class="src" data-src="include/fast_io_hosted/platforms/posix.h" data-line="501">posix.h</a>, <a class="src" data-src="include/fast_io_legacy_impl/c/impl.h" data-line="703">c/impl.h</a>, <a class="src" data-src="include/fast_io_legacy_impl/filebuf/filebuf_file.h" data-line="27">filebuf_file.h</a>, <a class="src" data-src="include/fast_io_legacy_impl/filebuf/streambuf_io_observer.h" data-line="39">streambuf_io_observer.h</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Ownership &amp; Notes</th></tr></thead>
    <tbody>
      <tr><td>phd / chd / piohd</td><td>Rvalue owning file handle (<code>&&</code>)</td><td>Lower-layer owning file (<code>posix_file</code>, <code>c_file</code>, or Windows/NT handle) to consume.</td><td>Source handle is cleared (<code>fd = -1</code>, <code>fp = nullptr</code>, <code>handle = nullptr</code>) on move.</td></tr>
      <tr><td>om / mode</td><td><code>fast_io::open_mode</code></td><td>Access flags passed when constructing upper CRT/<code>FILE*</code>/<code>streambuf</code> wrappers around an OS handle.</td><td>Must be compatible with the underlying descriptor&rsquo;s open flags (e.g., <code>in | out</code> for R/W temp files).</td></tr>
      <tr><td>io_construct / io_dup</td><td>Tag constants (<code>io_construct_t</code>, <code>io_dup_t</code>)</td><td><code>io_construct</code> steals/wraps a lower observer; <code>io_dup</code> duplicates via OS <code>dup</code> / <code>DuplicateHandle</code>.</td><td>Prefer <code>std::move</code> when transferring full ownership up the stack.</td></tr>
      <tr><td>static_cast&lt;*observer&gt;</td><td>Non-owning <code>*_io_observer</code></td><td>Zero-cost projection exposing lower syscalls, positioned I/O, mmap, or <code>native_handle()</code>.</td><td>Observer copies safely by value (<code>stream_ref_value_transport_safe_define</code>) without transferring close responsibility.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Upward moves construct owning higher-layer file objects; downward <code>static_cast</code> returns trivial non-owning observers (<code>noexcept</code>).</div>
  <div class="throws"><strong>Throws:</strong> Upward <code>fdopen</code> / streambuf construction or <code>io_dup</code> throws <code>fast_io::error</code> on failure; downward observer casts and <code>release()</code> are strictly <code>noexcept</code>.</div>
</div>
</div>

<h2 id="verified-example">5. Compiled &amp; Verified C++26 Cross-Layer Example</h2>
<p>Compiled and executed on Linux x86-64 with <code>g++ -std=c++26 -O2 -I include -pthread</code>. It opens a raw <code>posix_file(io_temp)</code>, moves ownership bottom-to-top through <code>c_file</code> to <code>filebuf_file</code>, casts top-to-bottom back to non-owning <code>c_io_observer</code> and <code>posix_io_observer</code>, writes from the top layer, flushes, and performs positioned syscalls directly on the bottom observer:</p>

<script type="text/x-code" data-lang="cpp" data-title="Verified bottom-up move & top-down observer cast (C++26)">
#include <string>
#include <utility>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_legacy.h>

int main()
{
    using namespace fast_io;
    namespace mnp = fast_io::mnp;

    // 1. Open bottom layer (on Linux, native_file == posix_file)
    posix_file pf{io_temp};
    int const orig_fd{pf.fd};

    // 2. Move bottom -> top: posix_file -> c_file -> filebuf_file
    c_file cf{std::move(pf), open_mode::in | open_mode::out};
    bool const pf_moved_empty{!static_cast<bool>(pf)};

    filebuf_file fb{std::move(cf), open_mode::in | open_mode::out};
    bool const cf_moved_empty{!static_cast<bool>(cf)};

    // 3. Cast top -> bottom via non-owning io_observer (no ownership duplication)
    auto c_obs = static_cast<c_io_observer>(fb);
    auto p_obs = static_cast<posix_io_observer>(fb);
    bool const same_fd{p_obs.fd == orig_fd};

    // 4. Write via high-level filebuf_file, flush streambuf, then append via lower posix_io_observer
    io::print(fb, "LAYER=6 ");
    fb.fb->pubsync();
    auto end_off = io::pprint(p_obs, 8, "FD=", p_obs.fd);

    std::string tok1, tok2;
    auto scan_end = io::pscan(p_obs, 0, tok1, tok2);
    io::println("orig_fd=", orig_fd,
                " pf_empty=", pf_moved_empty,
                " cf_empty=", cf_moved_empty,
                " same_fd=", same_fd,
                " c_nonnull=", static_cast<bool>(c_obs),
                " end_off=", end_off,
                " tok1=", tok1,
                " tok2=", tok2,
                " scan_end=", scan_end);
}
</script>
<script type="text/x-code" data-lang="text" data-title="Actual Program Output (GCC 15.2 -std=c++26)">
orig_fd=10 pf_empty=1 cf_empty=1 same_fd=1 c_nonnull=1 end_off=13 tok1=LAYER=6 tok2=FD=10 scan_end=13
</script>
`
});
