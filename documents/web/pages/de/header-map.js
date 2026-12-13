FIO.page('de', 'header-map', {
  title: 'Header-Organisation & Include-Karte',
  lead: 'Vollständige Abhängigkeitskarte aller Top-Level-Einstiegsheader unter include/, aller 11 internen Unterverzeichnisse, Freestanding- vs. Hosted-Grenzen sowie Include-Reihenfolge.',
  badges: [
    { kind: 'accent', text: '10 Root-Header' },
    { kind: 'info', text: '11 Unterbäume' },
    { kind: 'ok', text: 'Freestanding -> Hosted' }
  ],
  html: String.raw`
<h2 id="entry-headers">1. Öffentliche Einstiegsheader unter <code>include/</code></h2>
<p><code>fast_io</code> ist strikt Header-only in saubere Schichten gegliedert: Wählen Sie genau die tiefste Schicht, die zu Ihrer Zielplattform (Bare-Metal-Kernel vs. vollwertiges Hosted-System) passt (<a href="#/install">Installation &amp; Build</a>).</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Header</th><th>Transitiver Include-Stack</th><th>Umgebung</th><th>Primäre Namensräume &amp; Komponenten</th></tr></thead>
  <tbody>
    <tr><td><a class="src" data-src="include/fast_io_concept.h" data-line="1">fast_io_concept.h</a></td><td><code>fast_io_core_impl/concepts/impl.h</code> (ohne OS)</td><td>Freestanding (<code>&lt;version&gt;</code>, <code>&lt;concepts&gt;</code>, <code>&lt;type_traits&gt;</code>)</td><td>Wert- &amp; SRP-Gerätekonzepte, <code>tx</code>/<code>parallel</code>/<code>async</code>-Konzeptnetz sowie formale §1–9-Architekturspezifikation.</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_core.h" data-line="1">fast_io_core.h</a></td><td><code>fast_io_concept.h</code> + Freestanding-Algorithmen</td><td>Freestanding (ohne Heap / ohne Syscalls)</td><td><code>fast_io::{io, mnp, operations, tx, parallel}</code>: Bit-/Endian-Ops, Integer-/Codecvt-Formatierung, <code>parse_by_scan</code>, <code>to</code>, <code>concat</code>, Buffer-/Region-Views.</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_freestanding.h" data-line="1">fast_io_freestanding.h</a></td><td><code>fast_io_core.h</code> + Float-/Puffer-/Async-Kern</td><td>Freestanding + Allokator-/Exception-Basis</td><td>Gepufferte Streams (<code>basic_io_buffer</code>), Dekoratoren/Filter, Ryu/Grisu-Floats, Serialisierer, Coroutine-Async-Primitive, <code>tx::write_batch</code>.</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_hosted.h" data-line="1">fast_io_hosted.h</a></td><td><code>fast_io_freestanding.h</code> + Plattform-Syscalls</td><td>Hosted OS (Linux, BSD, macOS, Windows, WASI)</td><td><code>native_file</code>, <code>posix_file</code>, <code>win32_file</code>, <code>nt_file</code>, <code>zw_file</code>, File Loader, mmap, <code>work_stealing_pool</code>, <code>io_uring</code>/IOCP-Ringe, IPC, Prozesse.</td></tr>
    <tr><td><a class="src" data-src="include/fast_io.h" data-line="1">fast_io.h</a></td><td><code>fast_io_hosted.h</code> + <code>fast_io_legacy_impl/io.h</code></td><td>Hosted OS (Standard-Haupteinstieg)</td><td>Ergänzt den vollen Hosted-Umfang um Standard-Konsolen-Fassaden <code>io::print/println/perr/panic/scan</code>.</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_device.h" data-line="1">fast_io_device.h</a></td><td><code>fast_io_hosted.h</code> + konkrete Geräte-Aliase</td><td>Hosted OS</td><td><code>ibuf_file</code>, <code>obuf_file</code>, <code>iobuf_file</code>, <code>u8obuf_file</code>, <code>native_pipe</code>, <code>native_socket_file</code>, <code>dir_file</code>.</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_crypto.h" data-line="1">fast_io_crypto.h</a></td><td><code>fast_io_crypto/primitives.h</code> + <code>manipulators.h</code></td><td>Freestanding (reine CPU-Krypto)</td><td><code>sha1</code>, <code>sha256</code>, <code>sha512</code>, <code>md5</code>, <code>blake3</code>, <code>hmac</code>, AES/ChaCha-Primitive, <code>mnp::hash_digest*</code> (<a href="#/crypto">Kryptographie</a>).</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_hosted_crypto.h" data-line="1">fast_io_hosted_crypto.h</a></td><td><code>fast_io_hosted.h</code> + <code>fast_io_crypto.h</code></td><td>Hosted OS</td><td><code>fast_io_crypto/platforms/impl.h</code> (Hardware/OS-Zufall &amp; Krypto), <code>fast_io_crypto/secure/</code> (AEAD, HPKE, TLS 1.3), Public-Key-Manipulatoren.</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_i18n.h" data-line="1">fast_io_i18n.h</a></td><td><code>fast_io_hosted.h</code> + <code>fast_io_i18n/*</code></td><td>Hosted OS</td><td><code>native_l10n</code>, <code>basic_lc_imbue</code>, lokalisierte Zahlen-/Zeitformatierung (<a href="#/i18n">i18n</a>).</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_legacy.h" data-line="1">fast_io_legacy.h</a></td><td><code>&lt;streambuf&gt;</code>, <code>&lt;fstream&gt;</code>, <code>&lt;sstream&gt;</code> + <code>fast_io.h</code></td><td>Hosted OS mit C++-Standardströmen</td><td><code>filebuf_file</code>, <code>basic_filebuf_io_observer</code> sowie interne Puffer-Hacks für glibc/libstdc++/libc++/MSVC STL (<a href="#/legacy">Legacy-Interop</a>).</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_format/format.h" data-line="1">fast_io_format/*.h</a></td><td><code>print.h</code>, <code>to.h</code>, <code>concat_std.h</code>, <code>concat_fast_io.h</code>, <code>async_print.h</code></td><td>Freestanding / Hosted Fassaden</td><td>Formatstring-freie Fassaden <code>fast_io::fmt::{print, pprint, rprint, to, concat_std, concat_fast_io}</code> (<a href="#/to-concat">to &amp; concat</a>).</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_dsal/string.h" data-line="1">fast_io_dsal/*.h</a></td><td>Einzelne Container-Header (<code>vector.h</code>, <code>string.h</code>, <code>deque.h</code>, …)</td><td>Freestanding</td><td>DSAL-Container &amp; <code>fast_io::concat_fast_io</code> mit Rückgabetyp <code>fast_io::string</code> (<a href="#/dsal">DSAL</a>).</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_driver/yyjson.h" data-line="1">fast_io_driver/*.h</a></td><td>29 optionale Drittanbieter-Adapter</td><td>Hosted / Kernel / SDKs</td><td>Boost.Asio, OpenSSL, Qt, MFC, LLVM, zlib, yyjson, TBB, CapStone, Win32, Linux-/NT-Kernel (<a href="#/drivers">Treiber &amp; Adapter</a>).</td></tr>
  </tbody>
</table>
</div>

<h2 id="directory-tree">2. Die 11 internen Unterverzeichnisse von <code>include/</code></h2>
<div class="table-wrap">
<table>
  <thead><tr><th>Verzeichnis</th><th>Aufgabe &amp; Modul-Zuständigkeit</th></tr></thead>
  <tbody>
    <tr><td><a class="src" data-src="include/fast_io_core_impl/operations/impl.h" data-line="1">include/fast_io_core_impl/</a></td><td>Zentrale Operations-Engines (<code>printimpl</code>, <code>readimpl</code>, <code>writeimpl</code>, <code>region</code>, <code>transmitimpl</code>, <code>transcodeimpl</code>, <code>parallel</code>, <code>transactional</code>, Zeiger-Decay <code>refs</code>), Manipulatoren, Codecvt und Integer-Logik.</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="1">include/fast_io_freestanding_impl/</a></td><td>Puffer-Wrapper (<code>io_buffer/</code>), Dekoratoren/Filter, <code>auto_indent</code>, Serialisierer sowie Coroutine-Async-Logik (<code>async/</code>).</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_hosted/platforms/posix.h" data-line="1">include/fast_io_hosted/</a></td><td>Plattform-Implementierungen: POSIX, Win32, NT/Zw, Wine, Kernel-Ringe (<code>io_uring</code>, IOCP, kqueue), Threads, Sockets, Prozesse und File Loader (<code>file_loaders/</code>).</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="1">include/fast_io_legacy_impl/</a></td><td>Zero-Copy-Pufferzeiger-Brücken für C <code>FILE*</code> (glibc, musl, BSD, MSVCRT, UCRT) und C++ <code>streambuf</code> (libstdc++, libc++, MSVC STL).</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_dsal/vector.h" data-line="1">include/fast_io_dsal/</a></td><td>Eigenständige Container (<code>vector</code>, <code>string</code>, <code>deque</code>, <code>list</code>, <code>forward_list</code>, <code>array</code>, <code>span</code>, <code>tuple</code>, <code>stack</code>, <code>queue</code>, <code>priority_queue</code>, <code>bitvec</code>, <code>str_btree_set</code>) und Allokatoren.</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_driver/timer.h" data-line="1">include/fast_io_driver/</a></td><td>Optionale Integrationsheader für fremde Toolkits und Betriebssystem-Kernel; ohne explizites <code>#include</code> null Compile-Zeit-Last.</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_crypto/primitives.h" data-line="1">include/fast_io_crypto/</a></td><td>Konstantzeit- und SIMD-optimierte Hash-Funktionen, HMACs, Blockchiffren und Stream-Hashing-Wrapper.</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_crypto/secure/aead.h" data-line="1">include/fast_io_crypto/secure/</a></td><td>Höhere Sicherheitsprotokolle inkl. AEAD-Framing, Curve25519/X448, ECDSA, HPKE, RFC 8188 und TLS 1.3.</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_format/print.h" data-line="1">include/fast_io_format/</a></td><td>Typ-getriebene Format-Fassaden ohne Formatstring-Parser (<code>print</code>, <code>async_print</code>, <code>concat_std</code>, <code>concat_fast_io</code>, <code>to</code>).</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_i18n/lc.h" data-line="1">include/fast_io_i18n/</a></td><td>Kompilierte POSIX-Locale-Tabellen (<code>lc_locale</code>) und lokalisierte Zahlen-/Währungs-/Zeitformatierer.</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_unit/floating.h" data-line="1">include/fast_io_unit/</a></td><td>Spezialisierte Wert-Codecs: IEEE-754-Gleitkomma (Ryu/Grisu), Base64, Bitset, Complex, Chrono/Timespec, Pfade, GB18030, UTF und <code>std::string</code>-Adapter.</td></tr>
  </tbody>
</table>
</div>

<h2 id="architecture-layers">3. Schichtarchitektur &amp; 6 Datei-Ebenen (<code>AGENTS.md</code>)</h2>
<p><code>fast_io</code> trennt sowohl Header-Pakete als auch Betriebssystem-Dateihandles in strikt lineare Ebenen:</p>
<div class="grid-2">
  <div class="card">
    <h4>5 Header-Paketschichten</h4>
    <p>1. <code>fast_io_concept.h</code> (Konzepte) &rarr; 2. <code>fast_io_core.h</code> (Freestanding-Kern) &rarr; 3. <code>fast_io_freestanding.h</code> (Puffer/Async) &rarr; 4. <code>fast_io_hosted.h</code> (OS-Plattformen) &rarr; 5. <code>fast_io.h</code> (Voller Haupteinstieg).</p>
  </div>
  <div class="card">
    <h4>6 Datei-Abstraktionsebenen</h4>
    <p>Unten &rarr; Oben (Move): <code>wine_file</code> &rarr; <code>nt_file</code> &rarr; <code>win32_file</code> &rarr; <code>posix_file</code> &rarr; <code>c_file</code> &rarr; <code>filebuf_file</code>.<br>Oben &rarr; Unten: <code>static_cast</code> auf den tieferliegenden <code>*_io_observer</code> (<a href="#/device-layers">Geräteschichten</a>).</p>
  </div>
</div>

<h2 id="inclusion-contract">4. Include-Reihenfolge &amp; Präprozessor-Schalter</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// STL-Header mit fast_io-Hooks VOR <fast_io.h> einbinden:
#include <string>
#include <string_view>
// Optionaler Schalter vor fast_io:
// #define FAST_IO_DISABLE_FLOATING_POINT
#include <fast_io.h>
#include <fast_io_device.h>
</script>
<div class="api-body">
  <p><a class="src" data-src="include/fast_io_hosted.h" data-line="1">fast_io_hosted.h</a> und <a class="src" data-src="include/fast_io_i18n.h" data-line="14">fast_io_i18n.h</a> erkennen Standard-Include-Guards (z. B. <code>_GLIBCXX_STRING</code>, <code>_GLIBCXX_STRING_VIEW</code>, <code>_LIBCPP_STRING</code>), sodass schwere STL-Header nicht zwangsweise mitkompiliert werden müssen.</p>
  <table class="params">
    <thead><tr><th>Reihenfolge / Makro</th><th>Typ</th><th>Wirkung &amp; gültiger Kontext</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>&lt;string&gt;</code> / <code>&lt;string_view&gt;</code> zuerst</td><td>Include-Reihenfolge</td><td>Aktiviert Zero-Copy-Überladungen für <code>std::string</code> / <code>std::string_view</code> bei minimaler Kopplung.</td><td>In Hosted-STL-Programmen stets empfohlen.</td></tr>
      <tr><td><code>&lt;streambuf&gt;</code> / <code>&lt;fstream&gt;</code> vor <code>fast_io_legacy.h</code></td><td>Include-Reihenfolge</td><td>Schaltet <code>filebuf_file</code>- und Streambuf-Observer-Konvertierungen frei.</td><td>Direkt in <code>&lt;fast_io_legacy.h&gt;</code> bereits korrekt geregelt.</td></tr>
      <tr><td><code>FAST_IO_DISABLE_FLOATING_POINT</code></td><td>Präprozessor-Makro</td><td>Deaktiviert <code>fast_io_unit/floating/impl.h</code> für reine Integer-Freestanding-Ziele ohne FP-Runtime.</td><td>Standardmäßig undefiniert (volles IEEE-754 Ryu aktiv).</td></tr>
      <tr><td><code>__HERBCEPTIONS__</code> / <code>-fherbceptions</code></td><td>Compiler-Dialekt</td><td>Schaltet <code>FAST_IO_HERBCEPTIONS_THROWS</code> auf deterministische statische Exceptions um.</td><td>Standard-C++-Exceptions auf GCC/Clang/MSVC.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Build-Fußabdruck:</strong> Einstieg über <code>&lt;fast_io_core.h&gt;</code> kompiliert ohne OS- und ohne C/C++-Stream-Runtime.</div>
  <div class="throws"><strong>Diagnose:</strong> Einbinden im C-Modus oder vor C++20 wird sofort mit einem klaren <code>#error</code> abgebrochen.</div>
</div>
</div>
`
});
