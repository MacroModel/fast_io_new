FIO.page('de', 'api-index', {
  title: 'Vollständiger öffentlicher API-Index',
  lead: 'Durchsuchbares Verzeichnis aller 1.399 exportierten Funktionen, Manipulatoren, Ausführungsindikatoren, Konzepte, CPO-Hooks und Typen aus den Modul-Partitionen von fast_io.',
  badges: [
    { kind: 'accent', text: '1.399 Symbole' },
    { kind: 'info', text: '23 .inc-Partitionen' },
    { kind: 'ok', text: 'Automatisch extrahiert' }
  ],
  html: String.raw`
<h2 id="interactive-explorer">1. Interaktiver API-Explorer</h2>
<p>Die folgende Tabelle lädt sämtliche <code>1.399</code> öffentlichen Exporte, die <a class="src" data-src="documents/web/tools/gen-api-index.mjs" data-line="1">gen-api-index.mjs</a> direkt aus den C++20-Modulschnittstellen unter <a class="src" data-src="share/fast_io/fast_io_inc/core.inc" data-line="1">share/fast_io/fast_io_inc/</a> extrahiert. Filtern Sie nach Teilstring, Kategorie (<code>function</code>, <code>manip</code>, <code>concept</code>, <code>cpo</code>, <code>type</code>, <code>alias</code>) oder Namensraum und springen Sie direkt zur zugehörigen Seite:</p>
<div class="fio-widget" data-widget="api-index" data-config='{}'></div>

<h2 id="pre-filtered-print">2. Vorgefiltertes Beispiel: <code>print</code>-Ausgabefamilie</h2>
<p>Über <code>data-config='{"q":"print"}'</code> (sowie optional <code>kind</code> / <code>ns</code>) lässt sich der Index gezielt auf eine Operationsfamilie wie <code>print</code>, <code>pprint</code>, <code>rprint</code>, <code>print_reserve_size</code> oder <code>parallel_feeder_print</code> vorfiltern:</p>
<div class="fio-widget" data-widget="api-index" data-config='{"q":"print"}'></div>

<h2 id="generation-pipeline">3. Extraktions- &amp; Klassifikationspipeline</h2>
<ol class="steps">
  <li><strong>Partitionen scannen</strong>: <code>gen-api-index.mjs</code> durchläuft alle <code>23</code> <code>.inc</code>-Dateien in <code>share/fast_io/fast_io_inc/</code> und erfasst jede <code>using ::fast_io::...</code>-Deklaration mitsamt Quelldatei und Zeilennummer.</li>
  <li><strong>Konzept- &amp; CPO-Abgleich</strong>: Durch Abgleich mit <code>data/concepts.js</code> werden Konzepte (146) und ADL-Anpassungspunkte (83) sauber von freien Funktionen (247), Manipulatoren/Indikatoren (151), Typen/Templates (767) und Aliasen (5) unterschieden.</li>
  <li><strong>Dokumentationszuordnung</strong>: Jedes Symbol verweist auf die zuständige Seite der 48-teiligen Dokumentation in der rein offline ladbaren Datei <code>data/api.js</code> (0 nicht zugeordnete Symbole).</li>
</ol>

<h2 id="module-partitions">4. Übersicht der <code>.inc</code>-Modulpartitionen</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>Partition</th><th>Dateien</th><th>Exportierte Fähigkeiten &amp; Kernsymbole</th><th>Dokumentationsseiten</th></tr></thead>
  <tbody>
    <tr><td><code>core</code></td><td><a class="src" data-src="share/fast_io/fast_io_inc/core.inc" data-line="1">core.inc</a>, <a class="src" data-src="share/fast_io/fast_io_inc/core/allocation.inc" data-line="1">allocation.inc</a></td><td>Freestanding-Bit/Byte-Ops, <code>io_reserve_type</code>, <code>mnp::*</code>-Algebra, <code>parallel::*</code>, <code>mnp::tx::*</code>, Allokatoren, <code>parse_code</code>.</td><td><a href="#/manipulators">Manipulatoren</a>, <a href="#/custom-types">Eigene Typen</a>, <a href="#/parallel">Multithreading</a></td></tr>
    <tr><td><code>freestanding</code></td><td><a class="src" data-src="share/fast_io/fast_io_inc/freestanding.inc" data-line="1">freestanding.inc</a></td><td>Puffer-Views (<code>ibuffer_view</code>, <code>obuffer_view</code>), Region-Views (<code>basic_*region_view</code>), Transcoder, Serialisierung, <code>fast_io::tx::write_batch</code>.</td><td><a href="#/region">Region (R)</a>, <a href="#/tx-batch">WAL &amp; Batch</a>, <a href="#/transcode">Transkodierung</a></td></tr>
    <tr><td><code>io</code> &amp; <code>io_buffer</code></td><td><a class="src" data-src="share/fast_io/fast_io_inc/io.inc" data-line="1">io.inc</a>, <a class="src" data-src="share/fast_io/fast_io_inc/io_buffer.inc" data-line="1">io_buffer.inc</a></td><td>High-Level-Fassaden (<code>print</code>, <code>pprint</code>, <code>rprint</code>, <code>scan</code>, <code>to</code>, <code>concat_fast_io</code>, <code>transmit</code>), <code>mnp::async</code>, <code>basic_io_buffer</code>, <code>ibuf_file</code>, <code>obuf_file</code>.</td><td><a href="#/print">print</a>, <a href="#/scan">scan</a>, <a href="#/to-concat">to &amp; concat</a>, <a href="#/transmit">transmit</a>, <a href="#/buffers">Puffer</a></td></tr>
    <tr><td><code>hosted</code> &amp; <code>host/*</code></td><td><a class="src" data-src="share/fast_io/fast_io_inc/hosted.inc" data-line="1">hosted.inc</a>, <a class="src" data-src="share/fast_io/fast_io_inc/host/posix.inc" data-line="1">posix.inc</a>, <a class="src" data-src="share/fast_io/fast_io_inc/host/win32.inc" data-line="1">win32.inc</a>, <a class="src" data-src="share/fast_io/fast_io_inc/host/nt.inc" data-line="1">nt.inc</a></td><td>OS-Handles, POSIX/Win32/NT-Observer, Verzeichnis-APIs, File-Loader, <code>establish_file_region</code>, Parallel-Deskriptoren, Async-Scheduler.</td><td><a href="#/device-layers">Geräteschichten</a>, <a href="#/tut-files">Dateien</a>, <a href="#/async-backends">Async-Backends</a></td></tr>
    <tr><td><code>device</code></td><td><a class="src" data-src="share/fast_io/fast_io_inc/device.inc" data-line="1">device.inc</a></td><td>Konkrete Host-Geräte: <code>native_file</code>, <code>native_pipe</code>, <code>native_socket_file</code>, <code>dir_file</code>, Standardströme.</td><td><a href="#/tut-files">Dateien</a>, <a href="#/net-ipc">Netzwerk &amp; IPC</a></td></tr>
    <tr><td><code>crypto</code></td><td><a class="src" data-src="share/fast_io/fast_io_inc/crypto.inc" data-line="1">crypto.inc</a></td><td><code>sha1</code>, <code>sha256</code>, <code>sha512</code>, <code>md5</code>, <code>blake3</code>, <code>hmac</code>, AES-GCM/CTR, <code>hash_digest</code>-Manipulatoren, <code>native_hash_file</code>.</td><td><a href="#/crypto">Kryptographie &amp; Hashing</a></td></tr>
    <tr><td><code>dsal/*</code></td><td><code>array</code>, <code>list</code>, <code>queue</code>, <code>stack</code>, <code>string</code>, <code>string_view</code>, <code>tuple</code>, <code>vector</code> <code>.inc</code></td><td>Data-Structure-Abstraction-Layer-Container (<code>fast_io::vector</code>, <code>fast_io::string</code>, <code>fast_io::deque</code>) &amp; <code>concat_fast_io</code>.</td><td><a href="#/dsal">DSAL-Container</a></td></tr>
    <tr><td><code>legacy/*</code></td><td><a class="src" data-src="share/fast_io/fast_io_inc/legacy/c.inc" data-line="1">c.inc</a>, <a class="src" data-src="share/fast_io/fast_io_inc/legacy/filebuf.inc" data-line="1">filebuf.inc</a></td><td><code>c_file</code>, <code>c_io_observer</code>, <code>filebuf_file</code>, <code>filebuf_io_observer</code> sowie Interop mit C/C++-Streams.</td><td><a href="#/legacy">Legacy-Interop</a>, <a href="#/migrating">Migration</a></td></tr>
    <tr><td><code>detail</code> &amp; <code>intrinsics</code></td><td><a class="src" data-src="share/fast_io/fast_io_inc/detail.inc" data-line="1">detail.inc</a>, <a class="src" data-src="share/fast_io/fast_io_inc/intrinsics.inc" data-line="1">intrinsics.inc</a></td><td>Compiler-Intrinsics (<code>byte_swap</code>, Endian-Helfer), Syscall-Wrapper und numerische Grundfunktionen.</td><td><a href="#/numeric">Numerische Algorithmen</a>, <a href="#/header-map">Header-Übersicht</a></td></tr>
  </tbody>
</table>
</div>

<h2 id="config-reference">5. Widget-<code>data-config</code>-Schlüssel</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Widget-Attributformat auf Dokumentationsseiten:
// <div class="fio-widget" data-widget="api-index" data-config='{"q":"...","kind":"...","ns":"..."}'></div>
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>q</code></td><td><code>string</code></td><td>Initialer Suchstring (Groß-/Kleinschreibung ignoriert) über Symbolname <code>n</code>, Namensraum <code>ns</code> oder <code>.inc</code>-Datei.</td><td><code>""</code> (zeigt initial 180 Treffer + Schaltfläche für alle).</td></tr>
      <tr><td><code>kind</code></td><td><code>string</code></td><td><code>"all"</code>, <code>"function"</code>, <code>"manip"</code>, <code>"concept"</code>, <code>"cpo"</code>, <code>"type"</code> oder <code>"alias"</code>.</td><td><code>"all"</code>.</td></tr>
      <tr><td><code>ns</code></td><td><code>string</code></td><td>Exakter Namensraum (z. B. <code>"fast_io::io"</code>, <code>"fast_io::manipulators"</code>) oder <code>"all"</code>.</td><td><code>"all"</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Ausgabe:</strong> Rein offline aus <code>data/api.js</code> generierte Filtertabelle ohne Netzwerkzugriffe.</div>
  <div class="throws"><strong>Hinweis:</strong> Nach Änderungen unter <code>share/fast_io/fast_io_inc/</code> einfach <code>node documents/web/tools/gen-api-index.mjs</code> erneut ausführen.</div>
</div>
</div>
`
});
