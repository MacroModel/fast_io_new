FIO.page('de', 'drivers', {
  title: 'Drittanbieter-Integration',
  lead: 'Formatieren und scannen Sie Qt-, MFC/ATL-, LLVM-, Boost.Asio-, OpenSSL-BIO/SSL-, Python-, Timer-, yyjson- und Kernel-Streams direkt über einheitliche fast_io-APIs.',
  badges: [
    { text: '<fast_io_driver/*.h>', kind: 'info' },
    { text: 'Zero-Copy-Adapter', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="overview">1. Verfügbare Framework-Treiber</h2>
<p><code>include/fast_io_driver/</code> enthält opt-in-Adapter, mit denen Sie Dateihandles, Sockets, GUI-Strings und Kernel-Logs anderer Frameworks direkt an <code>fast_io::io::print</code>, <code>fast_io::io::scan</code> und <code>fast_io::concat_*</code> übergeben – ohne zusätzliche Pufferkopien. Binden Sie jeweils nur den Treiber-Header des verwendeten SDKs ein:</p>
<table class="params">
  <thead><tr><th>Header</th><th>Typen &amp; Helfer</th><th>Einsatzbereich &amp; Hinweise</th></tr></thead>
  <tbody>
    <tr>
      <td><code>&lt;fast_io_driver/openssl_driver.h&gt;</code></td>
      <td><code>fast_io::bio_file</code>, <code>fast_io::ssl_file</code>, <code>fast_io::ssl_context</code></td>
      <td>OpenSSL-<code>BIO*</code>- und TLS-<code>SSL*</code>-Handles direkt mit <code>io::print</code> und <code>basic_ibuf</code> lesen/schreiben.</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/timer.h&gt;</code></td>
      <td><code>fast_io::timer</code></td>
      <td>RAII-Bereichstimer, der beim Zerstören die verstrichenen Sekunden mit UTF-8-Label ausgibt (<code>timer(u8"label")</code>).</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/tsc_timer.h&gt;</code></td>
      <td><code>fast_io::tsc_timer</code></td>
      <td>Sehr leichtgewichtiger CPU-Timestamp-Counter-Timer für Mikrobenchmarks.</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/qt.h&gt;</code></td>
      <td><code>fast_io::qt_file</code>, <code>fast_io::u16concat_qt_qstring</code></td>
      <td>Adapter für <code>QFile*</code>-Streams sowie direkte Ausgabe/Erzeugung von <code>QString</code> und <code>QVariant</code> (hier nicht kompiliert – Qt-Header nötig).</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/llvm.h&gt;</code></td>
      <td><code>fast_io::llvm::raw_fd_ostream_file</code>, <code>basic_general_raw_ostream_io_observer</code></td>
      <td>Direkte Ausgabe auf LLVM-<code>raw_ostream</code> und <code>raw_fd_ostream</code> (hier nicht kompiliert – LLVM-Header nötig).</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/mfc.h&gt;</code></td>
      <td><code>fast_io::mfc_file</code>, <code>fast_io::atl_file</code>, <code>fast_io::concat_atl_cstring</code></td>
      <td>Windows-MFC-<code>CFile*</code>, ATL-Handles und <code>CString</code> (hier nicht kompiliert – nur Windows MFC/ATL).</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/asio_driver.h&gt;</code></td>
      <td><code>fast_io::asio_driver::ip_tcp_socket_io_observer</code></td>
      <td>Zero-Overhead-Observer für Boost.Asio- bzw. Standalone-Asio-TCP-Sockets (hier nicht kompiliert – Asio-Header nötig).</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/boost_iostreams.h&gt;</code></td>
      <td><code>fast_io::boost_iostreams</code></td>
      <td>Verbindet <code>fast_io</code>-Geräte mit Boost.Iostreams-Pipelines (hier nicht kompiliert – Boost-Header nötig).</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/python/pyobject.h&gt;</code></td>
      <td><code>fast_io::pyobject_file</code>, <code>fast_io::concat_pyobject_file</code></td>
      <td>UTF-8-Ausgabe und String-Erzeugung mit CPython-<code>PyObject*</code> (hier nicht kompiliert – <code>Python.h</code> nötig).</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/posix_iconv.h&gt;</code></td>
      <td><code>fast_io::oiconv_file</code>, <code>fast_io::iiconv_file</code></td>
      <td>Umschließt POSIX-<code>iconv_t</code>-Deskriptoren als Zeichensatz-Konvertierungsstreams.</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/yyjson.h&gt;</code></td>
      <td><code>fast_io::yyjson</code>-Helfer</td>
      <td>Zero-Copy-JSON-Brücke auf Basis von <code>yyjson</code> (hier nicht kompiliert – <code>yyjson.h</code> nötig).</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/tbb.h&gt;</code></td>
      <td><code>fast_io::parallel::tbb_parallel</code></td>
      <td>Leitet <code>fast_io</code>-Parallelaufgaben auf oneTBB-Task-Arenas weiter (hier nicht kompiliert – oneTBB nötig).</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/linux_kernel.h&gt;</code> / <code>nt_kernel.h</code></td>
      <td><code>fast_io::kpr</code>, <code>fast_io::u8kpr</code> / <code>fast_io::u8nt_dbg</code></td>
      <td>Formatierte Ausgabe direkt an Linux-<code>printk</code> oder Windows-<code>DbgPrint</code> (nur im Kernel-Build).</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/zlib_driver.h&gt;</code></td>
      <td><code>fast_io::zlib::gz_file</code>, <code>basic_gz_io_observer</code></td>
      <td>Veralteter Vor-Migrations-Wrapper zur Referenz; für neue Projekte nicht empfohlen.</td>
    </tr>
  </tbody>
</table>

<h2 id="openssl-timer">2. OpenSSL BIO &amp; Scope-Timing (hier kompiliert &amp; getestet)</h2>
<p>OpenSSL <code>libcrypto</code> und <code>fast_io_driver/timer.h</code> funktionieren unter Linux sofort ohne Zusatzkonfiguration. Übergeben Sie einen besitzenden <code>BIO*</code> (wie <code>BIO_new(BIO_s_mem())</code>) an <code>fast_io::bio_file</code>, damit RAII das Handle beim Verlassen des Gültigkeitsbereichs mit <code>BIO_free</code> freigibt; hält OpenSSL selbst das Eigentum, nutzen Sie den nicht-besitzenden <code>fast_io::bio_io_observer</code>. Für <code>fast_io::io::scan</code> auf einem <code>bio_file</code> umschließen Sie es vorher mit <code>fast_io::basic_ibuf&lt;fast_io::bio_file&gt;</code>.</p>

<h3 id="api-drivers">Treiber-Parameter</h3>
<table class="params">
  <thead><tr><th>Aufruf / Typ</th><th>Parameter</th><th>Bedeutung &amp; Regeln</th></tr></thead>
  <tbody>
    <tr>
      <td><code>fast_io::bio_file(bio_ptr)</code></td>
      <td><code>bio_ptr</code></td>
      <td>Gültiger OpenSSL-<code>BIO *</code>-Zeiger (z. B. <code>BIO_new(BIO_s_mem())</code>); <code>bio_file</code> gibt ihn im Destruktor frei.</td>
    </tr>
    <tr>
      <td><code>fast_io::timer(label)</code></td>
      <td><code>label</code></td>
      <td>UTF-8-Stringliteral (z. B. <code>u8"openssl_bio_write"</code>); Destruktor schreibt die gemessenen Sekunden nach <code>fast_io::u8err()</code>.</td>
    </tr>
    <tr>
      <td><code>fast_io::basic_ibuf&lt;fast_io::bio_file&gt;(std::move(mem))</code></td>
      <td><code>mem</code></td>
      <td>Verschiebt einen eingabefähigen Stream in einen gepufferten Adapter für effizientes Zeilen- und Token-Scanning.</td>
    </tr>
  </tbody>
</table>

<h2 id="verified-example">3. Vollständiges kompiliertes Beispiel (C++26)</h2>
<p>Dieses Programm legt ein OpenSSL-In-Memory-<code>BIO</code> an, misst gemischte Schreibvorgänge mit <code>fast_io::io::println</code> und <code>BIO_printf</code> über <code>fast_io::timer</code> und liest beide Zeilen durch <code>fast_io::basic_ibuf&lt;fast_io::bio_file&gt;</code> zurück:</p>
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
<p>Kompiliert mit <code>g++ -std=c++26 -O2 -I include -pthread drivers_demo.cc -lcrypto</code> und lokal ausgeführt:</p>
<pre><code>openssl_bio_write:0.000003035s
line1=from fast_io | line2=from BIO_printf</code></pre>

<h2 id="sdk-snippets">4. SDK-spezifische Nutzungsmuster (hier nicht kompiliert)</h2>
<p>Wenn Ihr Projekt Qt oder LLVM verlinkt, binden Sie einfach den passenden Treiber-Header ein und formatieren oder erzeugen die Framework-Typen direkt:</p>
<pre><code>// Qt-Beispiel (hier nicht kompiliert — Qt-Header &amp; Bibliotheken nötig)
// #include &lt;QString&gt;
// #include &lt;fast_io_driver/qt.h&gt;
// QString title = fast_io::u16concat_qt_qstring(u"Job-", 42);
// fast_io::io::println(fast_io::u8out(), title);

// LLVM-Beispiel (hier nicht kompiliert — LLVM-Header &amp; Bibliotheken nötig)
// #include &lt;fast_io_driver/llvm.h&gt;
// fast_io::llvm::raw_fd_ostream_file out("report.log", fast_io::open_mode::out);
// fast_io::io::println(out, "LLVM IR pass count=", 12);</code></pre>

<h2 id="pitfalls">5. Häufige Fallstricke</h2>
<ul>
  <li><strong><code>BIO*</code> statt <code>BIO_METHOD*</code> an <code>bio_file</code> übergeben</strong>: Rufen Sie zuerst <code>BIO_new(BIO_s_mem())</code> auf; die direkte Übergabe von <code>BIO_s_mem()</code> schlägt bei der Überladungsauflösung fehl.</li>
  <li><strong><code>bio_file</code> vor <code>io::scan</code> puffern</strong>: Ungepufferte OpenSSL-<code>bio_file</code>-Handles lehnen direktes <code>scan</code> ab; umschließen Sie das Objekt vorher mit <code>fast_io::basic_ibuf&lt;fast_io::bio_file&gt;</code>.</li>
  <li><strong>Legacy-Status von <code>zlib_driver.h</code></strong>: <code>zlib_driver.h</code> nutzt veraltete Vor-Migrations-Traits; greifen Sie für Kompression besser auf OS-Pipes oder externe zlib-Puffer zurück.</li>
</ul>

<div class="callout note">
  <strong>Möchten Sie wissen, wie es intern funktioniert?</strong> Lesen Sie <a href="#/device-layers">Geräte-Schichten &amp; Konvertierungen</a>, um zu sehen, wie Treiber native Framework-Handles auf die E/A-Schichten von <code>fast_io</code> abbilden.
</div>
`
});
