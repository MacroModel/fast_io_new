FIO.page('en', 'drivers', {
  title: 'Third-Party Integrations',
  lead: 'Format and scan Qt, MFC/ATL, LLVM, Boost.Asio, OpenSSL BIO/SSL, Python, timer, yyjson, and OS kernel streams directly through unified fast_io APIs.',
  badges: [
    { text: '<fast_io_driver/*.h>', kind: 'info' },
    { text: 'Zero-Copy Adapters', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="overview">1. Available Framework Drivers</h2>
<p><code>include/fast_io_driver/</code> provides opt-in adapters that let you pass third-party file handles, sockets, GUI strings, and kernel log facilities directly to <code>fast_io::io::print</code>, <code>fast_io::io::scan</code>, and <code>fast_io::concat_*</code> without paying extra wrapper allocations. Include only the specific driver header matching the SDK in your project:</p>
<table class="params">
  <thead><tr><th>Header</th><th>Exposed Types &amp; Helpers</th><th>Integration Scope</th></tr></thead>
  <tbody>
    <tr>
      <td><code>&lt;fast_io_driver/openssl_driver.h&gt;</code></td>
      <td><code>fast_io::bio_file</code>, <code>fast_io::ssl_file</code>, <code>fast_io::ssl_context</code></td>
      <td>Read/write OpenSSL <code>BIO*</code> and TLS <code>SSL*</code> handles cleanly with <code>io::print</code> / <code>basic_ibuf</code>.</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/timer.h&gt;</code></td>
      <td><code>fast_io::timer</code></td>
      <td>RAII scope timer printing elapsed seconds with a UTF-8 label via <code>timer(u8"label")</code>.</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/tsc_timer.h&gt;</code></td>
      <td><code>fast_io::tsc_timer</code></td>
      <td>Low-overhead CPU timestamp counter scope timer for microbenchmarks.</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/qt.h&gt;</code></td>
      <td><code>fast_io::qt_file</code>, <code>fast_io::u16concat_qt_qstring</code></td>
      <td>Wrap <code>QFile*</code> handles as streams and build or print <code>QString</code> / <code>QVariant</code> directly (not compiled here — needs Qt headers).</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/llvm.h&gt;</code></td>
      <td><code>fast_io::llvm::raw_fd_ostream_file</code>, <code>basic_general_raw_ostream_io_observer</code></td>
      <td>Write directly to LLVM <code>raw_ostream</code> / <code>raw_fd_ostream</code> sinks (not compiled here — needs LLVM headers).</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/mfc.h&gt;</code></td>
      <td><code>fast_io::mfc_file</code>, <code>fast_io::atl_file</code>, <code>fast_io::concat_atl_cstring</code></td>
      <td>Adapt Windows MFC <code>CFile*</code>, ATL handles, and <code>CString</code> (not compiled here — Windows MFC/ATL only).</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/asio_driver.h&gt;</code></td>
      <td><code>fast_io::asio_driver::ip_tcp_socket_io_observer</code></td>
      <td>Zero-overhead observer for Boost.Asio / standalone Asio TCP sockets (not compiled here — needs Asio headers).</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/boost_iostreams.h&gt;</code></td>
      <td><code>fast_io::boost_iostreams</code></td>
      <td>Bridge <code>fast_io</code> devices into Boost.Iostreams pipelines (not compiled here — needs Boost headers).</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/python/pyobject.h&gt;</code></td>
      <td><code>fast_io::pyobject_file</code>, <code>fast_io::concat_pyobject_file</code></td>
      <td>Print or scan UTF-8 text against CPython <code>PyObject*</code> objects (not compiled here — needs <code>Python.h</code>).</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/posix_iconv.h&gt;</code></td>
      <td><code>fast_io::oiconv_file</code>, <code>fast_io::iiconv_file</code></td>
      <td>Wrap POSIX <code>iconv_t</code> descriptors for code-page conversion streams.</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/yyjson.h&gt;</code></td>
      <td><code>fast_io::yyjson</code> helpers</td>
      <td>Zero-copy JSON read/print bridge over <code>yyjson</code> (not compiled here — needs <code>yyjson.h</code>).</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/tbb.h&gt;</code></td>
      <td><code>fast_io::parallel::tbb_parallel</code></td>
      <td>Forward <code>fast_io</code> parallel workloads onto oneTBB task arenas (not compiled here — needs oneTBB).</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/linux_kernel.h&gt;</code> / <code>nt_kernel.h</code></td>
      <td><code>fast_io::kpr</code>, <code>fast_io::u8kpr</code> / <code>fast_io::u8nt_dbg</code></td>
      <td>Emit formatted logs directly to Linux <code>printk</code> or Windows <code>DbgPrint</code> (kernel builds only).</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/zlib_driver.h&gt;</code></td>
      <td><code>fast_io::zlib::gz_file</code>, <code>basic_gz_io_observer</code></td>
      <td>Legacy pre-migration wrapper kept for reference; not recommended for new builds.</td>
    </tr>
  </tbody>
</table>

<h2 id="openssl-timer">2. OpenSSL BIO &amp; Scope Timing (Compiled Here)</h2>
<p>OpenSSL <code>libcrypto</code> and <code>fast_io_driver/timer.h</code> work out of the box on Linux. Pass an owning <code>BIO*</code> (such as <code>BIO_new(BIO_s_mem())</code>) to <code>fast_io::bio_file</code> so RAII frees it automatically, or construct a non-owning <code>fast_io::bio_io_observer</code> with <code>.bio = ptr</code> when OpenSSL already owns the lifetime. Wrap any input <code>bio_file</code> with <code>fast_io::basic_ibuf&lt;fast_io::bio_file&gt;</code> before calling <code>fast_io::io::scan</code>.</p>

<h3 id="api-drivers">Driver Parameters</h3>
<table class="params">
  <thead><tr><th>Call / Type</th><th>Parameter</th><th>Meaning &amp; Caller Rules</th></tr></thead>
  <tbody>
    <tr>
      <td><code>fast_io::bio_file(bio_ptr)</code></td>
      <td><code>bio_ptr</code></td>
      <td>Valid OpenSSL <code>BIO *</code> pointer (for example <code>BIO_new(BIO_s_mem())</code>); <code>bio_file</code> frees it with <code>BIO_free</code> on destruction.</td>
    </tr>
    <tr>
      <td><code>fast_io::timer(label)</code></td>
      <td><code>label</code></td>
      <td>UTF-8 string literal (e.g., <code>u8"openssl_bio_write"</code>); destructor writes elapsed time in seconds to <code>fast_io::u8err()</code>.</td>
    </tr>
    <tr>
      <td><code>fast_io::basic_ibuf&lt;fast_io::bio_file&gt;(std::move(mem))</code></td>
      <td><code>mem</code></td>
      <td>Moves an input-capable stream into a buffered adapter so line/token scanning works without extra system calls per byte.</td>
    </tr>
  </tbody>
</table>

<h2 id="verified-example">3. Complete Compiled Example</h2>
<p>This example allocates an in-memory OpenSSL <code>BIO</code>, times mixed <code>fast_io::io::println</code> and <code>BIO_printf</code> writes with <code>fast_io::timer</code>, then scans both lines back through <code>fast_io::basic_ibuf&lt;fast_io::bio_file&gt;</code>:</p>
<script type="text/x-code">
#include <string>
#include <string_view>
#include <openssl/bio.h>
#include <fast_io.h>
#include <fast_io_driver/openssl_driver.h>
#include <fast_io_driver/timer.h>

int main() {
    fast_io::bio_file mem(BIO_new(BIO_s_mem()));
    {
        fast_io::timer tm(u8"openssl_bio_write");
        fast_io::io::println(mem, "from fast_io");
        BIO_printf(mem.bio, "from BIO_printf\n");
    }

    fast_io::basic_ibuf<fast_io::bio_file> in(std::move(mem));
    std::string line1, line2;
    fast_io::io::scan(in, fast_io::mnp::line_get(line1), fast_io::mnp::line_get(line2));
    fast_io::io::println("line1=", line1, " | line2=", line2);
}
</script>
<p>Compiled with <code>g++ -std=c++26 -O2 -I include -pthread drivers_demo.cc -lcrypto</code> and executed locally:</p>
<pre><code>openssl_bio_write:0.000003035s
line1=from fast_io | line2=from BIO_printf</code></pre>

<h2 id="sdk-snippets">4. SDK-Specific Usage Patterns (Not Compiled Here)</h2>
<p>When your project links Qt or LLVM, include the matching driver header and print or convert values directly:</p>
<pre><code>// Qt example (not compiled here — needs Qt headers &amp; libraries)
// #include &lt;QString&gt;
// #include &lt;fast_io_driver/qt.h&gt;
// QString title = fast_io::u16concat_qt_qstring(u"Job-", 42);
// fast_io::io::println(fast_io::u8out(), title);

// LLVM example (not compiled here — needs LLVM headers &amp; libraries)
// #include &lt;fast_io_driver/llvm.h&gt;
// fast_io::llvm::raw_fd_ostream_file out("report.log", fast_io::open_mode::out);
// fast_io::io::println(out, "LLVM IR pass count=", 12);</code></pre>

<h2 id="pitfalls">5. Common Pitfalls</h2>
<ul>
  <li><strong>Pass <code>BIO*</code>, not <code>BIO_METHOD*</code>, to <code>bio_file</code></strong>: Call <code>BIO_new(BIO_s_mem())</code> first; passing <code>BIO_s_mem()</code> directly fails overload resolution.</li>
  <li><strong>Buffer before calling <code>io::scan</code> on <code>bio_file</code></strong>: Unbuffered OpenSSL <code>bio_file</code> handles reject direct formatted scanning; wrap with <code>fast_io::basic_ibuf&lt;fast_io::bio_file&gt;</code> first.</li>
  <li><strong>Check legacy status of <code>zlib_driver.h</code></strong>: <code>zlib_driver.h</code> references pre-migration stream traits; prefer OS pipes or external zlib buffers rather than building directly against it.</li>
</ul>

<div class="callout note">
  <strong>Want to know how it works?</strong> Read <a href="#/device-layers">Device Hierarchy &amp; Conversions</a> to see how adapters map native framework handles onto <code>fast_io</code>'s layered I/O stack.
</div>
`
});
