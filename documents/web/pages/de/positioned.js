FIO.page('de', 'positioned', {
  title: 'P · Positionierte Semantik (pprint / pscan)',
  lead: 'Explizite nicht-negative Byte-Adressierung mit fast_io::intfpos_t: cursorfreie wahlfreie Datei-E/A, die den geteilten Seek-Zustand niemals verändert, Dateierweiterung erlaubt und exakte verbrauchte End-Offsets zurückgibt.',
  badges: [
    { kind: 'layer-positioned', text: 'P · Positioniert' },
    { kind: 'ok', text: 'Cursorfreier expliziter Offset' }
  ],
  html: String.raw`
<div class="callout note"><strong>Sie nutzen fast_io in Ihrer Anwendung?</strong> Siehe Anwender-Leitfaden: <a href="#/tut-positioned">Positionierter Zugriff &amp; Anker</a></div>
<h2 id="offset-invariance">1. Explizite <code>intfpos_t</code>-Offsets &amp; Cursor-Invarianz</h2>
<p>Das Modell <strong>Positioned (P)</strong> ersetzt den impliziten veränderlichen Seek-Cursor <span class="math">σ</span> bei jedem Aufruf durch eine explizite Byteadresse <code>fast_io::intfpos_t offset</code> und senkt Operationen direkt auf positionierte OS-Systemaufrufe ab (<code>pread</code>/<code>pwrite</code>/<code>preadv</code>/<code>pwritev</code> unter POSIX, Overlapped-Offsets unter Win32/NT oder Kernel-Ring-SQEs unter <a href="#/sync-async"><code>mnp::async</code></a>). Die Implementierung in <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="9">operations/region/impl.h</a> hält vier strikte Garantien aufrecht:</p>
<ul>
  <li><strong>Invarianz des geteilten Cursors</strong>: Positionierte Lese- und Schreiboperationen lesen oder ändern niemals den darunterliegenden Stream-Seek-Zeiger des Handles. Ein Stream-Schreiber und parallele positionierte Leser/Schreiber auf derselben <code>native_file</code> stören sich niemals über <span class="math">σ</span>.</li>
  <li><strong>Dateierweiterung erlaubt</strong>: Anders als streng begrenzte <a href="#/region">Region (R)</a>-Ansichten dürfen <code>pprint</code>, <code>pwrite_all</code> und <code>pfill</code> am oder hinter dem aktuellen EOF schreiben und reguläre Dateien verlängern, sofern das OS dies unterstützt.</li>
  <li><strong>Exakter Scanner-Offset-Fortschritt</strong>: <code>io::pscan</code> liest über <code>positioned_scan_stream</code> (<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="950">impl.h</a>) mit einem internen 4-KiB-Vorauslesefenster (<code>cap_elems = 4096u / sizeof(Char)</code>), gibt jedoch <code>exact_cursor_offset()</code> zurück — der End-Offset rückt <strong>ausschließlich um die vom Scanner tatsächlich konsumierten Bytes</strong> vor, niemals um die Blockgröße des Read-Ahead-Puffers.</li>
  <li><strong>Ablehnung negativer Offsets</strong>: Jedes <code>offset &lt; 0</code> wirft noch vor dem Auslösen eines Syscalls <code>parse_code::invalid</code> (unter <code>-fherbceptions</code> entsprechend <code>std::parse_errc::invalid</code>, <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="317">impl.h</a>).</li>
</ul>

<h2 id="positioned-concepts">2. Positionierte Gerätekonzepte &amp; Normalisierungskaskade</h2>
<p>Positionierte Endpunkte durchlaufen die kanonische Normalisierungskaskade <code>positioned_in_normalize</code> / <code>positioned_out_normalize</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="328">region_io.h</a>): <code>positioned_*_ref_define</code> &rarr; <code>positioned_io_ref_define</code> &rarr; gerichtete Stream-Referenz &rarr; <code>io_stream_ref_define</code> &rarr; Rohgerät.</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Konzept / Struktur</th><th>Header</th><th>Anforderung &amp; Semantik</th></tr></thead>
  <tbody>
    <tr><td><code>positioned_input_device</code> / <code>positioned_output_device</code> / <code>positioned_io_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="455">region_io.h</a></td><td>Normalisierter Beobachter erfüllt <code>pread_*_underflow_define</code> oder <code>pwrite_*_overflow_define</code> (Byte- oder Zeicheneinheiten).</td></tr>
    <tr><td><code>positioned_byte_input_device</code> / <code>positioned_byte_output_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="542">region_io.h</a></td><td>Explizit byte-adressierbares positioniertes Gerät, vorausgesetzt von <code>pscan</code>, <code>pfill</code>, <code>ptranscode</code> und modellübergreifendem Transfer.</td></tr>
    <tr><td><code>positioned_char_input_device</code> / <code>positioned_char_output_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="556">region_io.h</a></td><td>Unterstützt zeichenbasierte positionierte CPOs (<code>pread_some_underflow_define</code> / <code>pwrite_some_overflow_define</code>).</td></tr>
    <tr><td><code>vectored_positioned_input_device</code> / <code>vectored_positioned_output_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="602">region_io.h</a></td><td>Unterstützt Scatter/Gather-Operationen <code>scatter_pread_some_bytes_underflow_define</code> / <code>scatter_pwrite_some_bytes_overflow_define</code> (<code>preadv</code>/<code>pwritev</code>).</td></tr>
    <tr><td><code>positioned_transcode_result</code></td><td><a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="34">impl.h</a></td><td>Rückgabestruktur <code>{ size_t in_consumed; size_t out_written; intfpos_t new_in_offset; intfpos_t new_out_offset; }</code>.</td></tr>
  </tbody>
</table>
</div>

<h2 id="interactive-spr">3. Interaktiver S · P · R-Explorer</h2>
<p>Erproben Sie, wie sich <code>pprint</code>, <code>pprintln</code>, <code>pscan</code> und modellübergreifendes <code>transmit</code> an beliebigen Offsets verhalten, und testen Sie einen negativen Offset zur Validierung:</p>
<div class="fio-widget" data-widget="spr-matrix" data-config='{"model":"positioned","op":"print","offset":4}'></div>

<h2 id="api-reference">4. Vollständige Positioned-API &amp; Parameterreferenz</h2>

<h3 id="api-pprint-pscan">4.1 Formatierte positionierte E/A (<code>io::pprint</code>, <code>io::pprintln</code>, <code>io::pscan</code>)</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral DefaultChar = char, typename Dev, fast_io::positioned_coordinate Pos, typename... Args>
inline fast_io::intfpos_t pprint(Dev &&dev, Pos pos, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Dev, fast_io::io_offset_value Off,
          fast_io::positioned_seekdir_anchor Anchor, typename... Args>
inline fast_io::intfpos_t pprint(Dev &&dev, Off off, Anchor sdir, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Dev, fast_io::positioned_coordinate Pos, typename... Args>
inline fast_io::intfpos_t pprintln(Dev &&dev, Pos pos, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Dev, fast_io::io_offset_value Off,
          fast_io::positioned_seekdir_anchor Anchor, typename... Args>
inline fast_io::intfpos_t pprintln(Dev &&dev, Off off, Anchor sdir, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::io</code>. Quelle: <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="5256">impl.h</a>. Akzeptiert wahlweise eine Einzelkoordinate <code>Pos</code> (nicht-negative Ganzzahl, <code>fast_io::fpos</code>, <code>mnp::beg</code>/<code>cur</code>/<code>end</code>) oder das verankerte Paar <code>(off, sdir)</code>. Formatiert <code>args...</code> möglichst über begrenztes Stack-Staging und schreibt ab dem aufgelösten absoluten Offset.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td>DefaultChar</td><td><code>std::integral</code></td><td>Codeeinheitstyp beim Formatieren auf ein reines Byte-Gerät.</td><td>Standard ist <code>char</code>.</td></tr>
      <tr><td>dev</td><td><code>Dev&amp;&amp;</code> (<code>positioned_output_device</code>, Transcoder oder Wrapper mit <code>mnp::tx</code>/<code>mnp::async</code>/<code>mnp::parallel</code>)</td><td>Zielgerät (z. B. <code>native_file&amp;</code>, <code>posix_io_observer</code>). Verändert den Stream-Seek-Cursor des Geräts nicht.</td><td>Darf reguläre Dateien über EOF hinaus verlängern.</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> oder <code>(io_offset_value, positioned_seekdir_anchor)</code></td><td>Nicht-negative Ganzzahl, <code>fpos</code>, <code>mnp::beg(n&ge;0)</code>, <code>mnp::cur(n)</code>, <code>mnp::end(n)</code> oder <code>(off, seek_beg|seek_cur|seek_end|seekdir)</code>.</td><td><code>mnp::cur(n)</code> liest den Stream-Cursor, ohne ihn zu bewegen; statisch negative Konstanten scheitern am Konzept.</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code> (<code>printable</code>)</td><td>Druckbare Argumente und Manipulatoren. <code>pprintln</code> hängt ein <code>'\n'</code> in derselben formatierten Spanne an.</td><td>Nutzt <code>emit_pprint_static_stack_fast_path</code> bis statisch maximal 512 B.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Absoluter End-Byte-Offset <code>resolved_offset + bytes_written</code> als <code>fast_io::intfpos_t</code> (oder <code>async::task&lt;intfpos_t&gt;</code> unter <code>mnp::async</code>).</div>
  <div class="throws"><strong>Ausnahmen:</strong> <code>fast_io::error</code> (entspricht <code>parse_code::invalid</code> / Invalid argument) bei aufgelöstem Offset <code>&lt; 0</code>; <code>parse_code::overflow</code> bei Überlauf von <code>intfpos_t</code>; <code>fast_io::error</code> bei OS-Schreibfehler.</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral DefaultChar = char, typename Dev, fast_io::positioned_coordinate Pos, typename... Args>
inline fast_io::intfpos_t pscan(Dev &&dev, Pos pos, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Dev, fast_io::io_offset_value Off,
          fast_io::positioned_seekdir_anchor Anchor, typename... Args>
inline fast_io::intfpos_t pscan(Dev &&dev, Off off, Anchor sdir, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::io</code>. Quelle: <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="5310">impl.h</a>. Parst Felder sequenziell ab der aufgelösten Bytekoordinate über <code>positioned_scan_stream</code> (bzw. <code>itranscoder_window_reader</code> bei <code>make_itranscoder</code>).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td>DefaultChar</td><td><code>std::integral</code></td><td>Aus dem gleitenden Pufferfenster gelesene Zeicheneinheit.</td><td>Standard ist <code>char</code> (bei Transcodern überschrieben durch <code>input_char_type</code>).</td></tr>
      <tr><td>dev</td><td><code>Dev&amp;&amp;</code> (<code>positioned_byte_input_device</code> oder <code>make_itranscoder</code>)</td><td>Lesbares positioniertes Gerät. Liest intern in 4-KiB-Blöcken, ohne den Seek-Cursor zu bewegen.</td><td>Unterstützt <code>mnp::async</code> für abwartbares Scannen.</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> oder <code>(io_offset_value, positioned_seekdir_anchor)</code></td><td>Startkoordinate: nicht-negative Ganzzahl, <code>fpos</code>, <code>mnp::beg</code>/<code>cur</code>/<code>end</code> oder <code>(off, sdir)</code>.</td><td>Verkettung per <code>off = io::pscan(f, off, x)</code> liest nahtlos weiter.</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code> (einlesbare Ziele)</td><td>Veränderliche Zielvariablen oder Scan-Manipulatoren, von links nach rechts befüllt.</td><td>Liefert den exakten absoluten End-Offset selbst bei 4-KiB-Prefetch.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>fast_io::intfpos_t</code> gleich <code>resolved_offset + exact_consumed_bytes</code> (bei Transcodern entsprechend den dekodierten Eingabebytes).</div>
  <div class="throws"><strong>Ausnahmen:</strong> <code>parse_code::invalid</code> bei negativem aufgelöstem Offset oder Syntaxfehler; <code>parse_code::end_of_file</code> bei vorzeitigem EOF; <code>parse_code::overflow</code> bei Zahlen- oder Offset-Überlauf.</div>
</div>
</div>

<h3 id="api-pfill-ptranscode">4.2 Massenfüllung &amp; Transcodierung (<code>operations::pfill</code>, <code>operations::ptranscode</code>)</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename Dev, fast_io::positioned_coordinate Pos = fast_io::intfpos_t>
inline fast_io::intfpos_t pfill(Dev &&dev, Pos pos, std::size_t byte_count,
                                std::byte value = std::byte{}) FAST_IO_HERBCEPTIONS_THROWS;

template <typename Dev, fast_io::io_offset_value Off, fast_io::positioned_seekdir_anchor Anchor>
inline fast_io::intfpos_t pfill(Dev &&dev, Off off, Anchor sdir, std::size_t byte_count,
                                std::byte value = std::byte{}) FAST_IO_HERBCEPTIONS_THROWS;

template <typename InDev, fast_io::positioned_coordinate InPos,
          typename OutDev, fast_io::positioned_coordinate OutPos, typename Engine>
inline fast_io::positioned_transcode_result
ptranscode(InDev &&in, InPos in_pos, std::size_t in_bytes,
           OutDev &&out, OutPos out_pos, Engine &&engine) FAST_IO_HERBCEPTIONS_THROWS;
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::operations</code>. Quellen: <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="5352">pfill</a>, <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="5398">ptranscode</a>. Füllt eine positionierte Bytespanne in 4-KiB-Blöcken oder führt eine <code>bounded_transcoder</code>-Engine zwischen zwei positionierten Endpunkten aus (<code>ptranscode</code> bietet vier Überladungen aus <code>Pos</code> und <code>(Off, Anchor)</code>).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td>dev / in / out</td><td><code>positioned_byte_*_device</code></td><td>Quell- und/oder Zielgerät (<code>in</code> und <code>out</code> dürfen bei disjunkten Offsets dieselbe Datei referenzieren).</td><td>Vollständig cursorfrei.</td></tr>
      <tr><td>pos / in_pos / out_pos / off, sdir</td><td><code>positioned_coordinate</code> oder <code>(io_offset_value, positioned_seekdir_anchor)</code></td><td>Startkoordinaten (nicht-negative Ganzzahl, <code>fpos</code>, <code>mnp::beg</code>/<code>cur</code>/<code>end</code> oder <code>(off, sdir)</code>).</td><td>Negative aufgelöste Offsets werfen <code>parse_code::invalid</code>.</td></tr>
      <tr><td>byte_count / in_bytes</td><td><code>std::size_t</code></td><td>Exakte Anzahl zu füllender oder aus <code>in</code> zu lesender Bytes.</td><td><code>0u</code> ist eine Nulloperation und liefert den Start-Offset.</td></tr>
      <tr><td>value</td><td><code>std::byte</code></td><td>Füllbyte für den Bereich <code>[abs_offset, abs_offset + byte_count)</code>.</td><td>Standard ist <code>std::byte{}</code> (<code>0x00</code>).</td></tr>
      <tr><td>engine</td><td><code>bounded_transcoder</code></td><td>Transcoder-Engine (z. B. <code>transcoders::base64_encode{}</code>, <code>lf_to_crlf{}</code>, <code>utf_wire</code>), abgeschlossen via <code>transcode_finish</code>.</td><td>Unvollständige Rest-Codeeinheiten werfen <code>parse_code::invalid</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>pfill</code> liefert <code>resolved_offset + byte_count</code>; <code>ptranscode</code> liefert <code>positioned_transcode_result{in_consumed, out_written, new_in_offset, new_out_offset}</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> <code>parse_code::invalid</code> bei negativem Offset oder abgeschnittener Codeeinheit; <code>parse_code::end_of_file</code> bei vorzeitigem EOF in <code>in</code>; <code>parse_code::overflow</code> bei Offset-Arithmetiküberlauf.</div>
</div>
</div>

<h3 id="api-primitives">4.3 Rohe positionierte Primitive (<code>pread_*</code>, <code>pwrite_*</code>, <code>scatter_p*</code>)</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
// Quelle: include/fast_io_core_impl/operations/region/impl.h (L4421-5242)
// Jedes Primitiv bietet sowohl (dev, Pos pos, ...) als auch (dev, Off off, Anchor sdir, ...):
std::byte *pread_some_bytes(Dev &&dev, Pos pos, std::byte *first, std::byte *last);
std::size_t pread_some_bytes(Dev &&dev, Pos pos, void *dst, std::size_t bytes);
void pread_all_bytes(Dev &&dev, Pos pos, std::byte *first, std::byte *last);
void pread_all_bytes(Dev &&dev, Off off, Anchor sdir, void *dst, std::size_t bytes);

std::byte const *pwrite_some_bytes(Dev &&dev, Pos pos, std::byte const *first, std::byte const *last);
std::size_t pwrite_some_bytes(Dev &&dev, Pos pos, void const *src, std::size_t bytes);
void pwrite_all_bytes(Dev &&dev, Pos pos, std::byte const *first, std::byte const *last);
void pwrite_all_bytes(Dev &&dev, Off off, Anchor sdir, void const *src, std::size_t bytes);

io_scatter_status_t scatter_pread_some_bytes(Dev &&dev, Pos pos, io_scatter_t const *scatters, std::size_t n);
void scatter_pread_all_bytes(Dev &&dev, Off off, Anchor sdir, io_scatter_t const *scatters, std::size_t n);
io_scatter_status_t scatter_pwrite_some_bytes(Dev &&dev, Pos pos, io_scatter_t const *scatters, std::size_t n);
void scatter_pwrite_all_bytes(Dev &&dev, Off off, Anchor sdir, io_scatter_t const *scatters, std::size_t n);
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::operations</code>. Quelle: <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="4421">impl.h</a>. Beachten Sie die einheitliche SRP-Parameterreihenfolge: <code>(dev, pos_or_off_sdir, ptr, len_or_last)</code> (typisierte <code>Elem</code>-Überladungen <code>pread_some</code>/<code>pread_all</code>/<code>pwrite_some</code>/<code>pwrite_all</code> prüfen ebenfalls <code>count * sizeof(Elem)</code> auf Überlauf).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td>dev</td><td><code>positioned_byte_input_device</code> / <code>positioned_byte_output_device</code></td><td>Positioniertes Gerät oder Beobachter.</td><td>Vektor-Geräte begrenzen Batches auf <code>max_iov</code> (&le; 1024) und fassen winzige Segmente zusammen.</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> oder <code>(io_offset_value, positioned_seekdir_anchor)</code></td><td>Positionierte Koordinate mit nicht-negativem Zieloffset (<code>abs &ge; 0</code>).</td><td>Verändert niemals den Stream-Cursor des Geräts.</td></tr>
      <tr><td>first, last / dst, src, bytes</td><td>Zeigerpaar oder Zeiger + Länge</td><td>Ziel- bzw. Quellspeicherbereich. Bei <code>bytes != 0</code> muss der Zeiger ungleich Null sein.</td><td>Gegen Adress- und Ganzzahlüberlauf geprüft.</td></tr>
      <tr><td>scatters, n</td><td><code>io_scatter_t const*</code>, <code>std::size_t</code></td><td>Array aus <code>n</code> <code>{base, len}</code>-Deskriptoren für zusammenhängende Übertragung ab der aufgelösten Position.</td><td><code>n == 0</code> kehrt sofort zurück.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>*_some</code> liefert Endzeiger oder übertragene Anzahl; <code>scatter_*_some_*</code> liefert <code>io_scatter_status_t{position, position_in_scatter}</code>; <code>*_all*</code> liefert <code>void</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> <code>parse_code::invalid</code> bei negativem aufgelöstem Offset oder Nullzeiger mit Länge &gt; 0; <code>parse_code::end_of_file</code> bei vorzeitigem EOF in <code>pread_all*</code>; <code>parse_code::overflow</code> bei Rechenüberlauf.</div>
</div>
</div>

<h2 id="anchors">5. Basis-Anker &amp; Koordinatentypen (<code>mnp::beg</code> / <code>cur</code> / <code>end</code> &amp; <code>seek_*</code>)</h2>
<p>Neben gewöhnlichen nicht-negativen Ganzzahlen akzeptieren alle <code>P</code>-Operationen auch verankerte Koordinaten aus <a class="src" data-src="include/fast_io_core_impl/concepts/type.h" data-line="166">concepts/type.h</a> und <a class="src" data-src="share/fast_io/fast_io_inc/core.inc" data-line="381">core.inc</a>:</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Koordinatenform</th><th>Anker &amp; Konzeptregeln</th><th>Cursor- &amp; Fehlerverhalten</th></tr></thead>
  <tbody>
    <tr><td>Ganzzahl <code>n</code>, <code>mnp::beg(n)</code> oder <code>(off, seek_beg)</code></td><td>Ab Dateianfang <code>0</code> (äquivalent zu <code>fast_io::fpos(n, seek_beg)</code>).</td><td>Compilezeit-negative Konstanten scheitern am Konzept; Laufzeit-Negative werfen <code>fast_io::error</code> (entspricht <code>parse_code::invalid</code>).</td></tr>
    <tr><td><code>mnp::cur(delta)</code> oder <code>(delta, seek_cur)</code></td><td>Relativ zum aktuellen Stream-Cursor <span class="math">σ</span> des Geräts.</td><td>Liest <span class="math">σ</span> nur passiv, ohne den Cursor zu verschieben; wirft bei <span class="math">σ + delta &lt; 0</span>.</td></tr>
    <tr><td><code>mnp::end(delta)</code> oder <code>(delta, seek_end)</code></td><td>Relativ zum aktuellen Dateiende (EOF).</td><td>Erlaubt negative wie nicht-negative Offsets (Patch oder Anhängen) und liefert den absoluten End-Byte-Offset zurück.</td></tr>
    <tr><td><code>fast_io::fpos(off, anc)</code> / <code>seekdir</code></td><td>Kombiniert Offset mit <code>seek_beg</code>/<code>seek_cur</code>/<code>seek_end</code> oder Laufzeit-<code>seekdir</code>.</td><td>Alle Helfer und Konstanten werden über <code>core.inc</code> exportiert.</td></tr>
  </tbody>
</table>
</div>
<script type="text/x-code" data-lang="cpp" data-title="Alle Positioned-Ankerformen kompiliert &amp; verifiziert (g++ -std=c++26)">
#include <array>
#include <cstddef>
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace ops = fast_io::operations;

template <typename Pos>
concept pos_allows_neg_c = requires(Pos &p) {
	io::pprint(p, std::integral_constant<fast_io::intfpos_t, -1>{}, "x");
};

int main()
{
	fast_io::native_file pf{fast_io::io_temp};
	io::print(pf, "0123456789"); // Stream-Cursor sigma == 10
	auto e1 = io::pprint(pf, mnp::beg(2), " 99 ");                 // [2..6) -> 6
	auto e2 = io::pprint(pf, mnp::cur(-4), "CD");                // 10-4=6 -> [6..8), sigma bleibt 10
	auto e3 = io::pprint(pf, -2, fast_io::seek_end, "YZ");       // 10-2=8 -> [8..10)
	auto e4 = io::pprint(pf, fast_io::fpos(0, fast_io::seek_end), "+END"); // [10..14)
	io::print(pf, "!");                                          // beweist sigma == 10
	char fbuf[32]{};
	auto fsz = static_cast<std::size_t>(ops::pread_some(pf, 0, fbuf, fbuf + 31) - fbuf);
	int scanned{};
	auto ps = io::pscan(pf, 2, fast_io::seek_beg, scanned);

	bool p_neg_threw{};
	fast_io::intfpos_t dyn_neg{-1};
	try { (void)io::pprint(pf, dyn_neg, "x"); }
	catch (fast_io::error e) { p_neg_threw = (e == fast_io::parse_code::invalid); }

	io::println("P static_neg=", pos_allows_neg_c<fast_io::native_file>,
		" e=", e1, ",", e2, ",", e3, ",", e4,
		" buf=", std::string_view(fbuf, fsz), " pscan=", scanned, "@", ps,
		" dyn_neg=", p_neg_threw);
}
</script>
<script type="text/x-code" data-lang="text" data-title="Beobachtete Ausgabe">
P static_neg=0 e=6,8,10,14 buf=01 99 CDYZ!END pscan=99@5 dyn_neg=1
</script>

<h2 id="verified-example">6. Kompilierte &amp; verifizierte C++26-Beispiele</h2>
<p>Kompiliert und ausgeführt mit <code>g++ -std=c++26 -O2 -I include -pthread</code>; überprüft werden Cursor-Invarianz über <code>pprint</code>/<code>pscan</code>, exakter <code>pscan</code>-Bytefortschritt, Ablehnung negativer Offsets, <code>pfill</code>, <code>ptranscode</code> sowie sperrfreie parallele Schreibzugriffe:</p>
<script type="text/x-code" data-lang="cpp" data-title="positioned_verified.cc">
#include <array>
#include <cstddef>
#include <cstdint>
#include <string>
#include <string_view>
#include <thread>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_unit/base64.h>

namespace io = fast_io::io;
namespace ops = fast_io::operations;

static_assert(fast_io::positioned_input_device<fast_io::native_file>);
static_assert(fast_io::positioned_output_device<fast_io::native_file>);
static_assert(fast_io::positioned_io_device<fast_io::native_io_observer>);
static_assert(fast_io::positioned_byte_input_device<fast_io::native_file>);
static_assert(fast_io::positioned_byte_output_device<fast_io::native_file>);
static_assert(fast_io::vectored_positioned_input_device<fast_io::posix_file>);
static_assert(fast_io::vectored_positioned_output_device<fast_io::posix_file>);
static_assert(!fast_io::region_output_device<fast_io::native_file>);

int main()
{
    fast_io::native_file f{fast_io::io_temp};

    /* 1. Stream-Cursor steht bei 5; positionierte Ops ändern ihn nicht */
    io::print(f, "HEAD:");
    auto const cur_before{ops::io_stream_seek_bytes(f, 0, fast_io::seekdir::cur)};

    /* 2. pprint erweitert Datei bei Offset 32 über EOF hinaus; Cursor bleibt 5 */
    auto const p_end{io::pprint(f, 32, 123, " ", 4567, " ", 89, " tail")};
    auto const cur_after{ops::io_stream_seek_bytes(f, 0, fast_io::seekdir::cur)};

    /* 3. pscan rückt nur um vom Scanner gelesene Bytes vor (nie 4 KiB Chunk) */
    std::uint_least64_t a{}, b{}, c{};
    auto const off1{io::pscan(f, 32, a)};
    auto const off2{io::pscan(f, off1, b)};
    auto const off3{io::pscan(f, off2, c)};

    /* 4. Negativer Offset wirft parse_code::invalid */
    bool neg_rejected{};
    try
    {
        (void)io::pprint(f, -1, "bad");
    }
    catch (fast_io::error e)
    {
        neg_rejected = (e == fast_io::parse_code::invalid);
    }

    /* 5. pfill + ptranscode (Base64-Kodierung) + primitives pread_all_bytes */
    auto const fill_end{ops::pfill(f, 16, 8u, std::byte{'*'})};
    ops::pwrite_all_bytes(f, 64, "hello", 5u);
    auto const tr{ops::ptranscode(f, 64, 5u, f, 80, fast_io::transcoders::base64_encode{})};

    char b64_read[8]{};
    ops::pread_all_bytes(f, 80, b64_read, sizeof(b64_read));
    char stars[8]{};
    ops::pread_all_bytes(f, 16, stars, sizeof(stars));

    /* 6. Disjunkte parallele positionierte Schreibzugriffe ohne Mutex */
    {
        std::jthread t1([&] { (void)io::pprint(f, 128, "SLOT1=", 10); });
        std::jthread t2([&] { (void)io::pprint(f, 160, "SLOT2=", 20); });
    }
    char s1[8]{}, s2[8]{};
    ops::pread_all_bytes(f, 128, s1, 8u);
    ops::pread_all_bytes(f, 160, s2, 8u);

    io::println("cursor_before=", cur_before, " cursor_after=", cur_after, " pprint_end=", p_end);
    io::println("pscan_vals=", a, ",", b, ",", c, " offsets=", off1, ",", off2, ",", off3);
    io::println("neg_rejected=", neg_rejected, " pfill_end=", fill_end,
                " fill=", std::string_view(stars, sizeof(stars)));
    io::println("ptranscode: in=", tr.in_consumed, " out=", tr.out_written,
                " new_in=", tr.new_in_offset, " new_out=", tr.new_out_offset,
                " b64=", std::string_view(b64_read, sizeof(b64_read)));
    io::println("parallel_slots: ", std::string_view(s1, 8), " | ", std::string_view(s2, 8));
    return 0;
}
</script>
<script type="text/x-code" data-lang="text" data-title="Beobachtete Ausgabe (g++ 15.2.0 -std=c++26 -O2)">
cursor_before=5 cursor_after=5 pprint_end=48
pscan_vals=123,4567,89 offsets=35,40,43
neg_rejected=1 pfill_end=24 fill=********
ptranscode: in=5 out=8 new_in=69 new_out=88 b64=aGVsbG8=
parallel_slots: SLOT1=10 | SLOT2=20
</script>
<p>Siehe auch das Beispiel für asynchrone positionierte Dateien in <a class="src" data-src="examples/0044.async/positioned_file.cc" data-line="1">positioned_file.cc</a> sowie den Modellvergleich in <a class="src" data-src="examples/0044.async/stream_positioned_region_models.cc" data-line="1">stream_positioned_region_models.cc</a>.</p>
`
});
