FIO.page('de', 'region', {
  title: 'R · Regionssemantik (rprint / rscan / region)',
  lead: 'Strikt begrenzte [0, region_size)-E/A für Speicher, gemappte Dateien und Dateifenster: kein implizites Wachstum, überlaufgeprüfte Offset-Arithmetik, Zero-Copy-Pfade und sperrfreie disjunkte Subregionen.',
  badges: [
    { kind: 'layer-region', text: 'R · Region' },
    { kind: 'ok', text: 'Begrenzt [0, size)' }
  ],
  html: String.raw`
<div class="callout note"><strong>Sie nutzen fast_io in Ihrer Anwendung?</strong> Siehe Anwender-Leitfaden: <a href="#/tut-memory">Speicherpuffer &amp; Regionen</a></div>
<h2 id="bounded-extent">1. Strikt begrenzte Fenster <code>[0, region_size)</code> &amp; Überlaufsemantik</h2>
<p>Im Gegensatz zu Stream (implizites <span class="math">σ</span>) und Positioned (unbegrenzte Dateiverlängerung) bezeichnet ein <strong>Region (R)</strong>-Endpunkt eine endliche Bytespanne <code>[0, region_size)</code>, deren Größe in <code>noexcept</code>-Zeit per <code>region_size_define(r)</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="464">region_io.h</a>) abgefragt wird. Regionsansichten besitzen <strong>keinen</strong> <code>curr_ptr</code> und erzwingen über <a class="src" data-src="include/fast_io_core_impl/region_view.h" data-line="63">region_view.h</a> und <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="14">operations/region/impl.h</a> hinweg drei Invarianten:</p>
<ul>
  <li><strong>Überlaufgeprüfte Arithmetik</strong>: Jeder Offset sowie <code>offset + len</code>, <code>count * sizeof(Elem)</code> (<code>region_checked_mul</code>), Scatter-Summen (<code>region_checked_scatter_total</code>) und Zeigeradditionen (<code>region_pointer_add_valid</code>) werden vor jedem Zugriff oder Syscall geprüft.</li>
  <li><strong>Kein implizites Wachstum</strong>: <code>rprint</code>, <code>rwrite_all</code>, <code>rfill</code> und <code>srtransmit</code> schreiben niemals über <code>region_size()</code> hinaus und verlängern niemals die zugrundeliegende Datei.</li>
  <li><strong>Synchroner Überlauf vs. <code>mnp::tx::atomic_record</code></strong>:
    <ul>
      <li>Ungewrapptes <code>io::rprint</code> versucht zunächst den Zero-Copy-Direktpfad (<code>try_rprint_direct_contiguous</code>), sofern die semantische Obergrenze passt; fällt es auf <code>bounded_region_output_sink</code> (<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="2909">impl.h</a>) zurück, können Präfixbytes bis <code>region_size</code> abgeschnitten in den Puffer gelangen, bevor <code>parse_code::overflow</code> (unter <code>-fherbceptions</code> <code>std::parse_errc::overflow</code>) geworfen wird.</li>
      <li>Die Umhüllung mit <code>mnp::tx::atomic_record(reg)</code> leitet über <code>rprint_tx_endpoint_impl</code> (<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="1683">transactional/impl.h</a>), die vorab das Passen beweist oder dynamische Ausgaben außerhalb zwischenpuffert — ein Überlauf wirft <code>parse_code::overflow</code> mit <strong>null verschmutzten Bytes</strong> im Ziel.</li>
      <li><code>rread_some</code> und <code>rwrite_some</code> klemmen am Ende sicher auf <code>region_size - offset</code> ohne Ausnahme, während <code>rread_all</code>, <code>rwrite_all</code>, <code>rfill</code> und <code>subregion</code> Bereichsüberschreitungen sofort zurückweisen und kein Wächterbyte berühren.</li>
    </ul>
  </li>
</ul>

<h2 id="region-concepts">2. Regionskonzepte, Cache-Richtlinie &amp; Tail-Padding</h2>
<p>In <a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="463">region_io.h</a> entkoppeln Region-Geräte endliche Grenzen vom Eigentum an zusammenhängendem Speicher und modellieren SIMD-Padding, Non-Temporal-Schwellenwerte, Slicing und Commit über orthogonale Konzepte:</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Konzept / Struktur</th><th>Header</th><th>Anforderung &amp; Fähigkeit</th></tr></thead>
  <tbody>
    <tr><td><code>region_size_measurable</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="464">region_io.h</a></td><td><code>region_size_define(r)</code> liefert <code>std::size_t</code> <code>noexcept</code> (und <code>throws(false)</code> unter Herbceptions).</td></tr>
    <tr><td><code>contiguous_input_region</code> / <code>contiguous_output_region</code> / <code>contiguous_io_region</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="470">region_io.h</a></td><td>Stellt <code>region_input_data_define</code> / <code>region_output_data_define</code> bereit und aktiviert Zero-Copy-<code>rprint</code>, SWAR-<code>rscan</code> sowie <code>direct_transcodable_region_pair</code>.</td></tr>
    <tr><td><code>region_input_device</code> / <code>region_output_device</code> / <code>region_io_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="487">region_io.h</a></td><td>Entweder zusammenhängende Region oder nicht-zusammenhängende ADL-Byte-Regionsoperationen (<code>region_read_*</code> / <code>region_write_*</code>, z. B. <code>basic_file_region</code>).</td></tr>
    <tr><td><code>padded_input_region</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="502">region_io.h</a></td><td>Meldet lesbare End-Polsterung (<code>region_input_padding_define</code> / <code>contiguous_range_padding_size</code>) für spekulative SIMD/SWAR-Ladevorgänge ohne Verschiebung des logischen EOF.</td></tr>
    <tr><td><code>cache_temporal_output_region</code> &amp; <code>region_cache_policy</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="30">region_io.h</a></td><td>Konfiguriert <code>non_temporal_store_threshold</code> (Standard 16 MiB), <code>parallel_grain_alignment</code> (2 MiB) und <code>shared_file_mapping</code> für <code>rfill</code> / <code>mnp::parallel_streaming</code>.</td></tr>
    <tr><td><code>sliceable_input_region</code> / <code>sliceable_output_region</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="530">region_io.h</a></td><td>Ermöglicht geprüfte Teilfenster-Ableitung mittels <code>region_subregion_define(r, off, len)</code>.</td></tr>
    <tr><td><code>commit_capable_region</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="524">region_io.h</a></td><td>Stellt <code>region_commit_define(r, committed_bytes)</code> zum Veröffentlichen der Endlänge bereit (z. B. <code>region_file_writer</code>-Klassen).</td></tr>
    <tr><td><code>direct_transcodable_region_pair</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="634">region_io.h</a></td><td>Zusammenhängender Eingang + Ausgang + <code>bounded_transcoder</code>; ermöglicht Staging-freie Zeiger-zu-Zeiger-Transcodierung in <code>rtranscode</code>.</td></tr>
    <tr><td><code>region_transcode_result</code></td><td><a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="26">impl.h</a></td><td>Struktur <code>{ size_t in_consumed; size_t out_written; size_t new_in_offset; size_t new_out_offset; }</code>.</td></tr>
  </tbody>
</table>
</div>

<h2 id="views-and-files">3. Speicheransichten &amp; dateigestützte Host-Regionsadapter</h2>
<p><code>fast_io</code> bietet schlanke Speicher-Regionsansichten in den Kernheadern sowie echte dateigestützte Host-Regionsadapter in <a class="src" data-src="include/fast_io_hosted/file_loaders/file_region.h" data-line="227">file_region.h</a> und <a class="src" data-src="include/fast_io_hosted/file_loaders/region_file_writer.h" data-line="21">region_file_writer.h</a>:</p>
<ul>
  <li><strong>Speicheransichten</strong> (<a class="src" data-src="include/fast_io_core_impl/region_view.h" data-line="82">region_view.h</a>): <code>basic_iregion_view&lt;Val&gt;</code>, <code>basic_padded_iregion_view&lt;Val&gt;</code>, <code>basic_oregion_view&lt;Val&gt;</code> und <code>basic_ioregion_view&lt;Val&gt;</code> (mit Aliasen <code>iregion_view</code>, <code>oregion_view</code>, <code>ioregion_view</code>, <code>padded_iregion_view</code>, <code>byte_*region_view</code> sowie <code>w</code>/<code>u8</code>/<code>u16</code>/<code>u32</code>-Varianten).</li>
  <li><strong>Nicht-zusammenhängende Dateifenster</strong> (<a class="src" data-src="include/fast_io_hosted/file_loaders/file_region.h" data-line="227">file_region.h</a>): <code>basic_file_region&lt;Obs, Readable, Writable&gt;</code> (Aliase <code>basic_file_iregion</code>, <code>basic_file_oregion</code>, <code>basic_file_ioregion</code>) kapselt <code>{obs, base_offset, length_bytes}</code>. Es erfüllt bewusst <em>weder</em> <code>contiguous_*_region</code> noch <code>stream_*_device</code>; jedes <code>rread</code>/<code>rwrite</code> übersetzt Offsets sicher innerhalb <code>[0, length_bytes)</code> ohne Dateivergrößerung.
    <ul>
      <li><code>operations::iregion/oregion/ioregion(dev, base_offset, length_bytes)</code> prüft, dass <code>[base_offset, base_offset + length_bytes)</code> innerhalb der bestehenden Dateigröße liegt (sonst <code>parse_code::overflow</code>).</li>
      <li><code>operations::establish_file_region(dev, base_offset, length_bytes)</code> erweitert die Datei bei Bedarf explizit per <code>truncate</code> und liefert danach eine begrenzte <code>basic_file_ioregion</code> bzw. <code>basic_file_oregion</code> (<a class="src" data-src="include/fast_io_hosted/file_loaders/file_region.h" data-line="413">file_region.h</a>).</li>
    </ul>
  </li>
  <li><strong>Gemappte Loader &amp; Commit-fähige Writer</strong>: <code>posix_file_loader</code> / <code>win32_family_file_loader</code> / <code>nt_family_file_loader</code> / <code>allocation_file_loader</code> erfüllen <code>padded_input_region</code> + <code>sliceable_input_region</code> (<a class="src" data-src="include/fast_io_hosted/file_loaders/posix_file_loader.h" data-line="612">posix_file_loader.h</a>); <code>allocation_region_file_writer</code>, <code>posix_region_file_writer</code>, <code>nt_region_file_writer</code> und <code>zw_region_file_writer</code> erfüllen <code>contiguous_io_region</code> + <code>commit_capable_region</code> (<a class="src" data-src="include/fast_io_hosted/file_loaders/region_file_writer.h" data-line="1268">region_file_writer.h</a>).</li>
</ul>

<h2 id="interactive-spr">4. Interaktiver S · P · R-Explorer</h2>
<p>Testen Sie das Überschreiten von <code>regCap</code> mit aktiviertem und deaktiviertem <code>tx::atomic_record</code>, um geklemmten Teilfehlschlag und vollständiges Zurückrollen ohne schmutzige Bytes zu vergleichen:</p>
<div class="fio-widget" data-widget="spr-matrix" data-config='{"model":"region","op":"print","offset":4,"regCap":24}'></div>

<h2 id="api-reference">5. Vollständige Region-API &amp; Parameterreferenz</h2>

<h3 id="api-views-factories">5.1 Ansichten, Dateiregionen &amp; Subregion-Fabriken</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
// Speicherregion-Fabriken (include/fast_io_core_impl/region_view.h)
auto iregion(Ptr first, Ptr last);
auto iregion(Ptr data, std::size_t count);
auto iregion(Range const &range);
auto padded_iregion(Ptr data, std::size_t count, std::size_t tail_padding_elems);
auto oregion(Ptr first_or_data, Ptr_or_count);
auto oregion(Range &range);
auto ioregion(Ptr first_or_data, Ptr_or_count);
auto ioregion(Range &range);

// Hosted-Dateiregion-Fabriken (include/fast_io_hosted/file_loaders/file_region.h)
auto iregion(Dev &&dev, std::uint_least64_t base_offset, std::size_t length_bytes);
auto oregion(Dev &&dev, std::uint_least64_t base_offset, std::size_t length_bytes);
auto ioregion(Dev &&dev, std::uint_least64_t base_offset, std::size_t length_bytes);
auto establish_file_region(Dev &&dev, std::uint_least64_t base_offset, std::size_t length_bytes);

// Geprüfte Teilbereichsbildung (Memberfunktionen erlauben Pos, (Off, Anchor, len) und (Off, len, Anchor))
decltype(auto) subregion(Reg &&reg, Pos byte_pos, std::size_t byte_length);
auto reg.subregion(Off byte_off, Anchor sdir, std::size_t byte_length) const; // nur seek_beg oder seek_end
auto reg.subregion(Off byte_off, std::size_t byte_length, Anchor sdir) const;
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::operations</code> (Ansichten bieten zusätzlich die Memberfunktionen <code>.subregion(pos, len)</code>, <code>.subregion(off, sdir, len)</code>, <code>.subregion(off, len, sdir)</code>, <code>.subregion_unchecked(off, len)</code> und <code>.as_bytes()</code>). Quellen: <a class="src" data-src="include/fast_io_core_impl/region_view.h" data-line="122">region_view.h</a>, <a class="src" data-src="include/fast_io_hosted/file_loaders/file_region.h" data-line="385">file_region.h</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td>first, last / data, count / range</td><td><code>region_ctor_pointer</code> oder zusammenhängender Bereich</td><td>Träger-Array oder Container (<code>std::vector</code>, <code>std::span</code>, C-Array). Bei <code>count != 0</code> ist Nullzeiger unzulässig; <code>last &lt; first</code> wird abgelehnt.</td><td><code>basic_*region_view</code> leitet <code>Val</code> per CTAD ab.</td></tr>
      <tr><td>tail_padding_elems</td><td><code>std::size_t</code></td><td>Garantierte lesbare Padding-Elemente hinter <code>data + count</code>.</td><td>Aktiviert <code>padded_input_region</code>; schrumpft bei <code>.subregion()</code> sicher mit.</td></tr>
      <tr><td>dev, base_offset, length_bytes</td><td><code>positioned_byte_*_device</code> + <code>uint_least64_t</code> + <code>size_t</code></td><td>Dateigerät und Fenster <code>[base_offset, base_offset + length_bytes)</code>. Summe muss in <code>intfpos_t</code> darstellbar sein.</td><td><code>establish_file_region</code> ruft bei Bedarf <code>truncate</code>; <code>iregion/oregion/ioregion</code> setzen bestehende Dateigröße voraus.</td></tr>
      <tr><td>reg, byte_pos / byte_off, sdir, byte_length</td><td><code>region_*_device</code>, <code>region_coordinate</code> oder <code>(io_offset_value, region_seekdir_anchor)</code>, <code>size_t</code></td><td>Halboffener Ausschnitt in <code>[0, reg.size_bytes())</code> mit <code>beg</code>/<code>end</code> (kein <code>cur</code>). Bei <code>sizeof(Val) &gt; 1</code> müssen Offsets und Längen Vielfache von <code>sizeof(Val)</code> sein.</td><td><code>.subregion_unchecked</code> spart in engen Schleifen mit vorab bewiesenen Grenzen die Prüfung.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Begrenztes Fenster vom Typ <code>basic_*region_view&lt;Val&gt;</code> oder <code>basic_file_*region&lt;Obs&gt;</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> <code>parse_code::invalid</code> / <code>fast_io::error</code> bei Nullzeiger, <code>last &lt; first</code>, unzulässigem Anker, negativem Offset oder unausgerichteten Mehrbyte-Schnitten; <code>parse_code::overflow</code> bei Überschreitung der Grenzen.</div>
</div>
</div>

<h3 id="api-rprint-rscan">5.2 Formatierte Regions-E/A (<code>io::rprint</code>, <code>io::rprintln</code>, <code>io::rscan</code>)</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
// Jede Operation bietet Einzelkoordinate Pos (region_coordinate) sowie (Off off, Anchor sdir) mit beg/end:
template <std::integral DefaultChar = char, typename Reg, fast_io::region_coordinate Pos, typename... Args>
inline constexpr std::size_t rprint(Reg &&reg, Pos pos, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Reg, fast_io::io_offset_value Off,
          fast_io::region_seekdir_anchor Anchor, typename... Args>
inline constexpr std::size_t rprint(Reg &&reg, Off off, Anchor sdir, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Reg, fast_io::region_coordinate Pos, typename... Args>
inline constexpr std::size_t rprintln(Reg &&reg, Pos pos, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Reg, fast_io::io_offset_value Off,
          fast_io::region_seekdir_anchor Anchor, typename... Args>
inline constexpr std::size_t rprintln(Reg &&reg, Off off, Anchor sdir, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Reg, fast_io::region_coordinate Pos, typename... Args>
inline constexpr std::size_t rscan(Reg &&reg, Pos pos, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Reg, fast_io::io_offset_value Off,
          fast_io::region_seekdir_anchor Anchor, typename... Args>
inline constexpr std::size_t rscan(Reg &&reg, Off off, Anchor sdir, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::io</code>. Quellen: <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="6313">rprint / rprintln</a>, <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="6516">rscan</a>. Sowohl <code>rprint</code> als auch <code>rscan</code> sind auf Speicherregionen <code>constexpr</code>-fähig und nutzen auf zusammenhängenden Byte-/Zeichenregionen Zero-Copy-Direktausgabe sowie SWAR-Dezimalscanning (<code>details::region_swar_scan::step_swar_u10</code>).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td>DefaultChar</td><td><code>std::integral</code></td><td>Für Formatierung bzw. Scanning verwendete Zeicheneinheit.</td><td>Standard ist <code>char</code>.</td></tr>
      <tr><td>reg</td><td><code>region_output_device</code> / <code>region_input_device</code> (oder <code>mnp::tx</code>/<code>mnp::async</code>/<code>mnp::parallel</code>/Transcoder)</td><td>Ziel- oder Quellregion. Disjunkte Subregionen lassen sich ohne Sperren parallel an <code>rprint</code>/<code>rscan</code> übergeben.</td><td><code>mnp::tx::atomic_record(reg)</code> garantiert null schmutzige Bytes beim Überlauf.</td></tr>
      <tr><td>pos / off, sdir</td><td><code>region_coordinate</code> oder <code>(io_offset_value, region_seekdir_anchor)</code></td><td>Nicht-negative Ganzzahl, <code>fpos</code>, <code>mnp::beg(n&ge;0)</code>, <code>mnp::end(n&le;0)</code> oder <code>(off, seek_beg|seek_end)</code>. Statisches <code>cur</code>, negative Konstanten und <code>end(+const)</code> werden zur Compilezeit abgelehnt.</td><td>Der aufgelöste Startoffset muss in <code>[0, region_size_define(reg)]</code> liegen; Rückgabe ist stets der absolute Endoffset.</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>Druckbare Werte für <code>rprint</code>/<code>rprintln</code>; veränderliche Zielreferenzen für <code>rscan</code>.</td><td><code>rprintln</code> berücksichtigt abschließendes <code>'\n'</code> in der Grenzenprüfung.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>std::size_t</code> gleich <code>resolved_offset + bytes_written</code> (bzw. <code>+ bytes_consumed</code>), oder <code>async::task&lt;std::size_t&gt;</code> unter <code>mnp::async</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> Laufzeit-Negative oder dynamisches <code>seekdir::cur</code> werfen <code>fast_io::error</code> (gleich <code>parse_code::invalid</code>); Laufzeit-<code>mnp::end(+n)</code> wirft <code>fast_io::error</code> (<code>Invalid argument</code>); Grenzüberschreitung wirft <code>parse_code::overflow</code>; <code>rscan</code> wirft bei Parsefehler <code>end_of_file</code> / <code>invalid</code> / <code>overflow</code>.</div>
</div>
</div>

<h3 id="api-rfill-commit">5.3 Massenoperationen auf Regionen, Primitive &amp; Commit</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
// Quellen: include/fast_io_core_impl/operations/region/impl.h (L6841-7124)
// rfill / rtranscode / rread_* / rwrite_* / scatter_r* bieten jeweils (reg, Pos, ...) und (reg, Off, Anchor, ...):
constexpr std::size_t rfill(Reg &&reg, Pos pos, std::size_t byte_count, std::byte value = std::byte{});
constexpr std::size_t rfill(Reg &&reg, Off off, Anchor sdir, std::size_t byte_count, std::byte value = std::byte{});

region_transcode_result rtranscode(InReg &&in_reg, InPos in_pos, std::size_t in_bytes,
                                   OutReg &&out_reg, OutPos out_pos, Engine &&engine);

template <commit_capable_region Reg>
void commit(Reg &reg, std::size_t final_bytes) FAST_IO_HERBCEPTIONS_THROWS;

std::byte *rread_some_bytes(Reg &&reg, Pos pos, std::byte *first, std::byte *last);
void rread_all_bytes(Reg &&reg, Off off, Anchor sdir, std::byte *first, std::byte *last);
std::byte const *rwrite_some_bytes(Reg &&reg, Pos pos, std::byte const *first, std::byte const *last);
void rwrite_all_bytes(Reg &&reg, Off off, Anchor sdir, std::byte const *first, std::byte const *last);
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::operations</code>. Quellen: <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="6841">rfill</a>, <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="6941">rtranscode</a>, <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="7135">commit</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td>reg / in_reg / out_reg</td><td><code>region_*_device</code> / <code>commit_capable_region</code></td><td>Quell-/Zielregion; <code>rfill</code> wertet <code>region_policy(reg)</code> aus und nutzt <code>isa_non_temporal_fill</code> bei <code>!shared_file_mapping &amp;&amp; byte_count &gt;= non_temporal_store_threshold</code> (16 MiB).</td><td><code>rtranscode</code> nutzt den Staging-freien Direktpfad, sobald <code>direct_transcodable_region_pair</code> gilt und Puffer disjunkt sowie ausgerichtet sind.</td></tr>
      <tr><td>pos / in_pos / out_pos / off, sdir</td><td><code>region_coordinate</code> oder <code>(io_offset_value, region_seekdir_anchor)</code></td><td>Gültige Startkoordinate nur mit <code>beg</code> oder <code>end</code> (<code>0 &le; abs &le; region_size</code>).</td><td><code>cur</code> und positives <code>end</code> werden statisch wie zur Laufzeit abgelehnt.</td></tr>
      <tr><td>byte_count / in_bytes / final_bytes</td><td><code>std::size_t</code></td><td>Exakte Byteanzahl zum Füllen, Verbrauchen oder Festschreiben eines <code>region_file_writer</code>.</td><td><code>commit</code> kürzt bzw. flusht die dahinterliegende Datei auf <code>final_bytes</code>.</td></tr>
      <tr><td>value / engine</td><td><code>std::byte</code> / <code>bounded_transcoder</code></td><td>Füllbyte (Standard <code>0x00</code>) oder Transcoder-Zustandsautomat.</td><td>Jede Expansion über das Ende von <code>out_reg</code> hinaus wirft <code>parse_code::overflow</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>rfill</code> liefert <code>resolved_offset + byte_count</code>; <code>rtranscode</code> liefert <code>region_transcode_result</code>; <code>r*_some*</code> liefert den geklemmten Zeiger/Zähler; <code>commit</code> &amp; <code>r*_all*</code> liefern <code>void</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> <code>parse_code::overflow</code> bei Grenz- oder Arithmetiküberlauf; <code>parse_code::end_of_file</code> bei Überschreitung der Eingabegrenze in <code>rread_all*</code> oder <code>rtranscode</code>; <code>parse_code::invalid</code> / <code>fast_io::error</code> bei unausgerichteten Codeeinheiten, Nullzeigern oder verbotenen Ankern.</div>
</div>
</div>

<h2 id="anchors">6. Regions-Ankerregeln (nur <code>beg</code> / <code>end</code> — kein <code>cur</code> oder positives <code>end</code>)</h2>
<p>Da eine <strong>Region (R)</strong> keinen veränderlichen Stream-Cursor <span class="math">σ</span> besitzt und ihre feste Größe nicht überschreiten darf, erzwingen <code>region_coordinate</code> und <code>region_seekdir_anchor</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/type.h" data-line="251">concepts/type.h</a>) folgende Regeln:</p>
<ul>
  <li><strong>Erlaubte Formen</strong>: nicht-negative Ganzzahlen, <code>mnp::beg(n &ge; 0)</code> / <code>seek_beg</code> sowie rückwärts vom Regionsende gemessenes <code>mnp::end(n &le; 0)</code> / <code>seek_end</code>.</li>
  <li><strong>Compilezeit-Ablehnung</strong>: <code>mnp::cur(...)</code> / <code>seek_cur</code>, negative Ganzzahlkonstanten sowie positives konstantes <code>mnp::end(1_c)</code> erfüllen die Regionskonzepte nicht.</li>
  <li><strong>Laufzeit-Ablehnung</strong>: Laufzeit-Negative und dynamisches <code>seekdir::cur</code> werfen <code>fast_io::error</code> (gleich <code>parse_code::invalid</code>); dynamisches positives <code>mnp::end(+n)</code> wirft <code>fast_io::error</code> (<code>Invalid argument</code>).</li>
</ul>
<script type="text/x-code" data-lang="cpp" data-title="Alle Regions-Ankerformen &amp; statische/dynamische Prüfungen (g++ -std=c++26)">
#include <array>
#include <cstdint>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

template <typename Reg>
concept reg_allows_cur = requires(Reg &r) { io::rprint(r, mnp::cur(0), "x"); };
template <typename Reg>
concept reg_allows_end_pos = requires(Reg &r) {
	io::rprint(r, mnp::end(std::integral_constant<fast_io::intfpos_t, 1>{}), "x");
};

int main()
{
	std::array<char, 16> rb{};
	rb.fill('.');
	fast_io::ioregion_view reg{rb.data(), rb.size()};

	auto r1 = io::rprint(reg, 0u, "HDR");
	auto r2 = io::rprint(reg, mnp::beg(4), "123 ");
	auto r3 = io::rprint(reg, -4, fast_io::seek_end, "TAIL");
	auto r4 = io::rprint(reg, mnp::end(-6), "!");
	auto tail_slice = reg.subregion(-4, fast_io::seek_end, 4u);

	std::uint_least32_t rnum{};
	auto rs = io::rscan(reg, fast_io::fpos(4, fast_io::seek_beg), rnum);

	bool r_end_pos_threw{};
	fast_io::intfpos_t dyn_p1{1};
	try { (void)io::rprint(reg, mnp::end(dyn_p1), "x"); }
	catch (fast_io::error const &) { r_end_pos_threw = true; }

	io::println("R static_cur=", reg_allows_cur<decltype(reg)>,
		" static_end_pos=", reg_allows_end_pos<decltype(reg)>,
		" r=", r1, ",", r2, ",", r3, ",", r4,
		" mem=", std::string_view(rb.data(), rb.size()),
		" sub=", std::string_view(tail_slice.data(), tail_slice.size()),
		" rscan=", rnum, "@", rs,
		" dyn_end_pos=", r_end_pos_threw);
}
</script>
<script type="text/x-code" data-lang="text" data-title="Beobachtete Ausgabe">
R static_cur=0 static_end_pos=0 r=3,8,16,11 mem=HDR.123 ..!.TAIL sub=TAIL rscan=123@7 dyn_end_pos=1
</script>

<h2 id="verified-example">7. Kompilierte &amp; verifizierte C++26-Beispiele</h2>
<p>Kompiliert und ausgeführt mit <code>g++ -std=c++26 -O2 -I include -pthread</code>; überprüft werden Subregionen, <code>rprint</code>/<code>rscan</code>, <code>rfill</code>/<code>rtranscode</code>, roher Überlauf vs. <code>mnp::tx::atomic_record</code>-Rollback ohne schmutzige Bytes, nicht-zusammenhängendes <code>establish_file_region</code> sowie <code>operations::commit</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="region_verified.cc">
#include <array>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_unit/base64.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace ops = fast_io::operations;

static_assert(fast_io::contiguous_io_region<fast_io::ioregion_view>);
static_assert(fast_io::padded_input_region<fast_io::padded_iregion_view>);
static_assert(fast_io::sliceable_input_region<fast_io::iregion_view>);
static_assert(fast_io::sliceable_output_region<fast_io::oregion_view>);
static_assert(fast_io::region_io_device<fast_io::basic_file_ioregion<fast_io::native_io_observer>>);
static_assert(!fast_io::contiguous_output_region<fast_io::basic_file_oregion<fast_io::native_io_observer>>);
static_assert(fast_io::commit_capable_region<fast_io::allocation_region_file_writer>);

int main()
{
    /* 1. Begrenzte oregion_view / iregion_view / subregion */
    std::array<char, 64> buf{};
    fast_io::ioregion_view reg{buf.data(), buf.size()};
    auto hdr{ops::subregion(reg, 0u, 16u)};
    auto body{reg.subregion(16u, 48u)};

    auto const hdr_end{io::rprint(hdr, 0u, "HDR=01")};
    auto const body_end{io::rprint(body, 0u, 100u, " ", 200u, " ", 300u)};

    std::uint_least64_t x{}, y{}, z{};
    auto const scan_end{io::rscan(fast_io::iregion_view{body}, 0u, x, y, z)};

    /* 2. rfill + rtranscode */
    std::array<std::byte, 16> raw_src{};
    fast_io::byte_ioregion_view src_reg{raw_src.data(), raw_src.size()};
    auto const fill_end{ops::rfill(src_reg, 0u, 5u, std::byte{'A'})};

    std::array<std::byte, 16> b64_dst{};
    fast_io::byte_oregion_view dst_reg{b64_dst.data(), b64_dst.size()};
    auto const tr{ops::rtranscode(src_reg, 0u, 5u, dst_reg, 0u, fast_io::transcoders::base64_encode{})};

    /* 3. Überlaufverhalten: rohes rprint vs. mnp::tx::atomic_record */
    std::array<char, 4> tiny_raw{'_', '_', '_', '_'};
    fast_io::oregion_view tiny_raw_view{tiny_raw.data(), tiny_raw.size()};
    bool raw_overflow{};
    try
    {
        (void)io::rprint(tiny_raw_view, 0u, "ABCDEF");
    }
    catch (fast_io::error e)
    {
        raw_overflow = (e == fast_io::parse_code::overflow);
    }

    std::array<char, 4> tiny_tx{'_', '_', '_', '_'};
    fast_io::oregion_view tiny_tx_view{tiny_tx.data(), tiny_tx.size()};
    bool tx_overflow{};
    try
    {
        (void)io::rprint(mnp::tx::atomic_record(tiny_tx_view), 0u, "ABCDEF");
    }
    catch (fast_io::error e)
    {
        tx_overflow = (e == fast_io::parse_code::overflow);
    }

    /* 4. Nicht-zusammenhängende Dateiregion + Commit-fähiger allocation_region_file_writer */
    fast_io::native_file f{fast_io::io_temp};
    auto freg{ops::establish_file_region(f, 0u, 16u)};
    auto const f_end{io::rprint(freg, 0u, "FILE_OK")};
    bool f_overflow{};
    try
    {
        (void)io::rprint(freg, 12u, "TOO_LONG");
    }
    catch (fast_io::error e)
    {
        f_overflow = (e == fast_io::parse_code::overflow);
    }

    char const *tmp_path{"/tmp/fio_region_writer_demo.bin"};
    std::size_t committed_sz{};
    {
        fast_io::allocation_region_file_writer writer{fast_io::mnp::os_c_str(tmp_path), 32u};
        auto const w_end{io::rprint(writer, 0u, "COMMITTED=", 777u)};
        ops::commit(writer, w_end);
        committed_sz = writer.size();
    }
    std::remove(tmp_path);

    io::println("hdr_end=", hdr_end, " hdr=", std::string_view(hdr.data(), hdr_end),
                " body_end=", body_end, " rscan=", x, ",", y, ",", z, " scan_end=", scan_end);
    io::println("rfill_end=", fill_end, " rtranscode: in=", tr.in_consumed,
                " out=", tr.out_written, " b64=",
                std::string_view(reinterpret_cast<char const *>(b64_dst.data()), tr.out_written));
    io::println("raw_overflow=", raw_overflow, " raw_buf=", std::string_view(tiny_raw.data(), 4),
                " tx_overflow=", tx_overflow, " tx_buf=", std::string_view(tiny_tx.data(), 4));
    io::println("file_reg_end=", f_end, " file_overflow=", f_overflow,
                " writer_committed=", committed_sz);
    return 0;
}
</script>
<script type="text/x-code" data-lang="text" data-title="Beobachtete Ausgabe (g++ 15.2.0 -std=c++26 -O2)">
hdr_end=6 hdr=HDR=01 body_end=11 rscan=100,200,300 scan_end=11
rfill_end=5 rtranscode: in=5 out=8 b64=QUFBQUE=
raw_overflow=1 raw_buf=ABCD tx_overflow=1 tx_buf=____
file_reg_end=7 file_overflow=1 writer_committed=13
</script>
<p>Siehe auch <a class="src" data-src="examples/0045.parallel/positioned_io.cc" data-line="1">positioned_io.cc</a> zur Kombination von <code>rwrite_all</code> mit <code>mnp::async</code> und <code>mnp::parallel</code> auf <code>byte_oregion_view</code>.</p>
`
});
