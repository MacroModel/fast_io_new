FIO.page('de', 'transmit', {
  title: 'transmit: 9-Wege-Transfer zwischen Modellen',
  lead: 'Direkter Datentransfer ohne Zwischenpuffer im Userspace über jede Kombination von Stream- (S), Positioned- (P) und Region-Endpunkten (R) hinweg – mit einheitlicher Eingabe-zuerst-Signatur, begrenzten _some- / _all-Überladungen sowie transparentem Async- / Parallel-Dispatch.',
  badges: [
    { kind: 'info', text: '3 × 3 = 9 Modelle' },
    { kind: 'ok', text: 'transmit / _some / _all' }
  ],
  html: String.raw`
<div class="callout note"><strong>Sie nutzen fast_io in Ihrer Anwendung?</strong> Siehe Anwender-Leitfaden: <a href="#/tut-copy">Schnelles Kopieren (transmit)</a></div>
<h2 id="overview">1. Architektur des modellübergreifenden Datentransfers</h2>
<p>Statt jede Kopie durch gepufferte Streams oder temporäre Container im Userspace zu zwingen, bietet <code>fast_io::io</code> eine vollständige <strong>3 × 3-Transfermatrix</strong> zwischen allen drei I/O-Modellen (<a href="#/architecture">Architektur</a>):</p>
<ul>
  <li><strong>Stream (<code>S</code>)</strong>: sequenzieller Vorwärtszeiger (<code>stream_input_device</code> / <code>stream_output_device</code>). Unterstützt allokationsfreies <code>transmit</code> bis EOF, begrenztes <code>transmit_some</code> und exaktzählendes <code>transmit_all</code>.</li>
  <li><strong>Positioned (<code>P</code>)</strong>: expliziter vorzeichenbehafteter Dateiversatz <code>intfpos_t</code> (<code>positioned_byte_input_device</code> / <code>positioned_byte_output_device</code>) über positionierte Systemaufrufe, ohne den Kernel-Dateizeiger zu verändern.</li>
  <li><strong>Region (<code>R</code>)</strong>: expliziter <code>std::size_t</code>-Versatz innerhalb eines begrenzten Speicher- oder mmap-Fensters (<code>region_byte_input_device</code> / <code>region_byte_output_device</code>).</li>
</ul>

<div class="callout warn">
  <p class="callout-title">Parameterreihenfolge: Öffentliches <code>io::*transmit*</code> vs. internes <code>operations::transmit_*</code></p>
  <p>Jede öffentliche Transferfunktion in <code>fast_io::io</code> (und im C++20-Modul <a class="src" data-src="share/fast_io/fast_io_inc/io.inc" data-line="30">io.inc</a>) erwartet <strong>Eingabe zuerst, Ausgabe danach</strong> (entsprechend dem Funktionspräfix, z. B. kopiert <code>sptransmit(in_s, out_p, out_offset)</code> von <code>S</code> nach <code>P</code>). Im Gegensatz dazu nehmen die internen Implementierungs-Hooks in <code>fast_io::operations</code> (<code>transmit_until_eof(out, in)</code>, <code>transmit_some(out, in, count)</code>, <code>transmit_all(out, in, count)</code>) wie üblich <strong>Ausgabe zuerst, Eingabe danach</strong>.</p>
</div>

<h2 id="interactive-matrix">2. Interaktiver 9-Wege-Transfer-Explorer</h2>
<p>Wählen Sie ein beliebiges Quellmodell (<code>S</code>, <code>P</code> oder <code>R</code>) und Zielmodell (<code>S</code>, <code>P</code> oder <code>R</code>) oder schalten Sie <code>mnp::async</code> und <code>mnp::parallel</code> um, um die exakte <code>fast_io::io</code>-Aufrufsignatur und den Rückgabetyp für diese Matrixkante zu untersuchen.</p>
<div class="fio-widget" data-widget="spr-matrix" data-config='{"model":"stream","op":"transmit","dstModel":"region"}'></div>

<h2 id="transmit-result">3. Ergebnisrückgabe: <code>transmit_result</code></h2>
<p>Jeder synchrone <code>transmit*</code>-Aufruf (ebenso wie jede asynchrone <code>task&lt;transmit_result&gt;</code>) meldet die Anzahl übertragener Einheiten über einen kompakten Wrapper mit Überlauferkennung aus <a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/common.h" data-line="1118">common.h</a>.</p>

<h3 id="api-transmit-result"><code>fast_io::transmit_result</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
struct transmit_result
{
    ::fast_io::uintfpos_t transmitted{};

    inline constexpr bool is_overflowed() noexcept
    {
        constexpr auto mxval{::std::numeric_limits<::fast_io::uintfpos_t>::max()};
        return transmitted == mxval;
    }
};
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io</code>. Quelle: <a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/common.h" data-line="1118">common.h</a> (Formatierer für die Ausgabe in L1360).</p>
  <table class="params">
    <thead><tr><th>Mitglied</th><th>Typ</th><th>Bedeutung &amp; Semantik</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>transmitted</code></td><td><code>::fast_io::uintfpos_t</code></td><td>Gesamtanzahl erfolgreich übertragener Elemente (Stream-Einheiten) bzw. Bytes (<code>P</code>/<code>R</code>-Modelle sowie <code>*_some</code>/<code>*_all</code>).</td><td>Sättigt bei <code>std::numeric_limits&lt;uintfpos_t&gt;::max()</code>, falls ein unbegrenzter Transfer den Wertebereich überschreitet.</td></tr>
      <tr><td><code>is_overflowed()</code></td><td><code>constexpr bool noexcept</code></td><td>Liefert genau dann <code>true</code>, wenn <code>transmitted</code> den Sättigungswert erreicht hat.</td><td>Bei direkter Ausgabe von <code>transmit_result</code> wird im Überlauffall ein <code>'+'</code> an die Dezimalzahl angehängt.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Hinweis:</strong> Die synchrone <code>mnp::parallel</code>-Spezialisierung von Stream-<code>io::transmit</code> in <a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="12014">parallel/impl.h</a> liefert direkt <code>std::uintmax_t</code> zurück, während modellübergreifende parallele Transfers und asynchrone Tasks <code>transmit_result</code> zurückgeben.</div>
</div>
</div>

<h2 id="stream-transmit">4. Stream-zu-Stream-Transfers (<code>S → S</code>)</h2>
<p>Stream-zu-Stream-Transfers verbinden beliebige kompatible sequenzielle Gerätepaare (<code>transfer_pair&lt;I, O&gt;</code>) direkt per Puffer-zu-Puffer-Weiterleitung, Kernel-Kopierpfaden (sofern verfügbar) oder automatischer Transcoder-Fusion. Unbegrenztes <code>io::transmit</code> überträgt gleichbreite Elemente bis zum EOF der Eingabe; begrenztes <code>io::transmit_some</code> und <code>io::transmit_all</code> arbeiten über <code>operations::transmit_bytes_some</code> / <code>transmit_bytes_all</code> byteweise.</p>

<h3 id="api-stream-transmit"><code>io::transmit</code>, <code>io::transmit_some</code> und <code>io::transmit_all</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Unbegrenztes S -> S bis EOF (include/fast_io_freestanding_impl/async/operations.h L2220)
template <typename I, typename O>
    requires(!contains_annotation<I>() && !contains_annotation<O>() &&
             !async::details::has_async_intent<I, O> && !details::has_parallel_intent<I, O> &&
             transfer_pair<I, O>)
inline constexpr transmit_result transmit(I &&in, O &&out);

// Begrenztes S -> S bis maximal 'bytes' (include/fast_io_core_impl/operations/transmitimpl/models.h L894, L917)
template <::fast_io::stream_input_device InS, ::fast_io::stream_output_device OutS>
    requires(!async::details::has_async_intent<InS, OutS> && !details::has_parallel_intent<InS, OutS>)
inline constexpr ::fast_io::transmit_result transmit_some(InS &&in_s, OutS &&out_s,
                                                          ::std::uint_least64_t bytes);

template <::fast_io::stream_input_device InS, ::fast_io::stream_output_device OutS>
    requires(!async::details::has_async_intent<InS, OutS> && !details::has_parallel_intent<InS, OutS>)
inline constexpr ::fast_io::transmit_result transmit_all(InS &&in_s, OutS &&out_s,
                                                         ::std::uint_least64_t bytes);
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::io</code>. Quellen: <code>transmit</code> in <a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2220">operations.h</a> (delegiert an <a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/until_eof.h" data-line="342">until_eof.h</a>); <code>transmit_some</code> / <code>transmit_all</code> in <a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="894">models.h</a> (<a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/bytes_some.h" data-line="189">bytes_some.h</a>, <a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/bytes_all.h" data-line="104">bytes_all.h</a>).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Concept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>in</code> / <code>in_s</code></td><td><code>I&amp;&amp;</code> / <code>stream_input_device</code></td><td>Sequenzieller Eingabestream (Quelle).</td><td><code>transmit</code> erfordert gleiche Elementbreite oder fusionierbare Transcoder; <code>transmit_some</code>/<code>_all</code> zählen in Bytes.</td></tr>
      <tr><td><code>out</code> / <code>out_s</code></td><td><code>O&amp;&amp;</code> / <code>stream_output_device</code></td><td>Sequenzieller Ausgabestream (Ziel).</td><td><code>io::transmit</code> schützt <code>out</code> mit <code>basic_output_operation_guard</code>, sodass besitzende Temporaries nur bei Erfolg abgeschlossen werden.</td></tr>
      <tr><td><code>bytes</code></td><td><code>std::uint_least64_t</code></td><td>Obergrenze (<code>transmit_some</code>) oder exakt erforderliche Bytezahl (<code>transmit_all</code>).</td><td><code>transmit_some</code> endet regulär bei EOF; <code>transmit_all</code> schlägt fehl, wenn weniger als <code>bytes</code> verfügbar sind.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabewert:</strong> <code>fast_io::transmit_result</code> mit der Anzahl übertragener Einheiten bzw. Bytes.</div>
  <div class="throws"><strong>Ausnahmen:</strong> <code>fast_io::error</code> (oder Herbceptions <code>std::error</code>) bei I/O-Fehlern; <code>transmit_all</code> wirft zusätzlich <code>parse_code::end_of_file</code> bei vorzeitigem EOF vor <code>bytes</code> Bytes.</div>
</div>
</div>

<h2 id="nine-way-matrix">5. Vollständige 9-Wege-Matrix (<code>S</code> / <code>P</code> / <code>R</code>)</h2>
<p>Jede Nicht-<code>S→S</code>-Kante in <a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="939">models.h</a> kodiert Quell- und Zielmodell über ein zweibuchstabiges Präfix (<code>sp</code>, <code>sr</code>, <code>ps</code>, <code>pp</code>, <code>pr</code>, <code>rs</code>, <code>rp</code>, <code>rr</code>). Alle synchronen Überladungen erzwingen <code>!has_async_intent&lt;In, Out&gt; &amp;&amp; !has_parallel_intent&lt;In, Out&gt;</code> zur eindeutigen Trennung von Async- und Parallel-Pfaden:</p>

<div class="table-wrap">
  <table>
    <thead><tr><th>Paar</th><th>Unbegrenzt / bis Limit</th><th>2-Arg- / 3-Arg-Kurzformen</th><th>Begrenztes <code>_some</code> &amp; <code>_all</code></th><th>Zähltyp</th></tr></thead>
    <tbody>
      <tr><td><code>S → S</code></td><td><code>transmit(in, out)</code></td><td>—</td><td><code>transmit_some</code> / <code>transmit_all</code></td><td><code>uint_least64_t</code></td></tr>
      <tr><td><code>S → P</code></td><td><code>sptransmit(in_s, out_p, out_pos = 0)</code></td><td>Auch <code>(in_s, out_p, out_off, out_sdir)</code></td><td><code>sptransmit_some</code> / <code>sptransmit_all</code></td><td><code>uint_least64_t</code></td></tr>
      <tr><td><code>S → R</code></td><td><code>srtransmit(in_s, out_r, out_pos = 0u)</code></td><td>Auch <code>(in_s, out_r, out_off, out_sdir)</code></td><td><code>srtransmit_some</code> / <code>srtransmit_all</code></td><td><code>std::size_t</code></td></tr>
      <tr><td><code>P → S</code></td><td><code>pstransmit(in_p, in_pos, out_s)</code></td><td>2-Arg (<code>0</code>) &amp; <code>(in_p, in_off, in_sdir, out_s)</code></td><td><code>pstransmit_some</code> / <code>pstransmit_all</code></td><td><code>uint_least64_t</code></td></tr>
      <tr><td><code>P → P</code></td><td><code>pptransmit(in_p, in_pos, out_p, out_pos = 0)</code></td><td>2-/3-Arg + <code>(Off, Anchor)</code> ein-/beidseitig</td><td><code>pptransmit_some</code> / <code>pptransmit_all</code></td><td><code>uint_least64_t</code></td></tr>
      <tr><td><code>P → R</code></td><td><code>prtransmit(in_p, in_pos, out_r, out_pos = 0u)</code></td><td>2-/3-Arg + <code>(Off, Anchor)</code> ein-/beidseitig</td><td><code>prtransmit_some</code> / <code>prtransmit_all</code></td><td><code>std::size_t</code></td></tr>
      <tr><td><code>R → S</code></td><td><code>rstransmit(in_r, in_pos, out_s)</code></td><td>2-Arg (<code>0u</code>) &amp; <code>(in_r, in_off, in_sdir, out_s)</code></td><td><code>rstransmit_some</code> / <code>rstransmit_all</code></td><td><code>std::size_t</code></td></tr>
      <tr><td><code>R → P</code></td><td><code>rptransmit(in_r, in_pos, out_p, out_pos = 0)</code></td><td>2-/3-Arg + <code>(Off, Anchor)</code> ein-/beidseitig</td><td><code>rptransmit_some</code> / <code>rptransmit_all</code></td><td><code>std::size_t</code></td></tr>
      <tr><td><code>R → R</code></td><td><code>rrtransmit(in_r, in_pos, out_r, out_pos = 0u)</code></td><td>2-Arg, <code>(in_r, out_r, out_pos)</code> + <code>(Off, Anchor)</code></td><td><code>rrtransmit_some</code> / <code>rrtransmit_all</code> (+ 3-Arg)</td><td><code>std::size_t</code></td></tr>
    </tbody>
  </table>
</div>

<h3 id="api-s-to-pr">Von Stream: <code>sptransmit*</code> und <code>srtransmit*</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// S -> P (models.h: Ganzzahl / fpos / mnp::{beg,cur,end} oder (out_off, out_sdir))
template <stream_input_device InS, positioned_byte_output_device OutP, fast_io::positioned_coordinate OutPos>
inline constexpr transmit_result sptransmit(InS &&in_s, OutP &&out_p, OutPos out_pos);
template <stream_input_device InS, positioned_byte_output_device OutP>
inline constexpr transmit_result sptransmit(InS &&in_s, OutP &&out_p); // out_offset = 0
template <stream_input_device InS, positioned_byte_output_device OutP, typename OutOff, typename OutAnchor>
    requires(fast_io::positioned_seekdir_anchor<OutOff, OutAnchor>)
inline constexpr transmit_result sptransmit(InS &&in_s, OutP &&out_p, OutOff out_off, OutAnchor out_sdir);

template <stream_input_device InS, positioned_byte_output_device OutP, fast_io::positioned_coordinate OutPos>
inline constexpr transmit_result sptransmit_some(InS &&in_s, OutP &&out_p, OutPos out_pos, std::uint_least64_t bytes);
template <stream_input_device InS, positioned_byte_output_device OutP, typename OutOff, typename OutAnchor>
    requires(fast_io::positioned_seekdir_anchor<OutOff, OutAnchor>)
inline constexpr transmit_result sptransmit_some(InS &&in_s, OutP &&out_p, OutOff out_off, OutAnchor out_sdir, std::uint_least64_t bytes);

template <stream_input_device InS, positioned_byte_output_device OutP, fast_io::positioned_coordinate OutPos>
inline constexpr transmit_result sptransmit_all(InS &&in_s, OutP &&out_p, OutPos out_pos, std::uint_least64_t bytes);
template <stream_input_device InS, positioned_byte_output_device OutP, typename OutOff, typename OutAnchor>
    requires(fast_io::positioned_seekdir_anchor<OutOff, OutAnchor>)
inline constexpr transmit_result sptransmit_all(InS &&in_s, OutP &&out_p, OutOff out_off, OutAnchor out_sdir, std::uint_least64_t bytes);

// S -> R (models.h: Ganzzahl / fpos / mnp::{beg,end} oder (out_off, out_sdir); cur zur Compile-Zeit abgelehnt)
template <stream_input_device InS, region_byte_output_device OutR, fast_io::region_coordinate OutPos>
inline constexpr transmit_result srtransmit(InS &&in_s, OutR &&out_r, OutPos out_pos);
template <stream_input_device InS, region_byte_output_device OutR>
inline constexpr transmit_result srtransmit(InS &&in_s, OutR &&out_r); // out_offset = 0u
template <stream_input_device InS, region_byte_output_device OutR, typename OutOff, typename OutAnchor>
    requires(fast_io::region_seekdir_anchor<OutOff, OutAnchor>)
inline constexpr transmit_result srtransmit(InS &&in_s, OutR &&out_r, OutOff out_off, OutAnchor out_sdir);

template <stream_input_device InS, region_byte_output_device OutR, fast_io::region_coordinate OutPos>
inline constexpr transmit_result srtransmit_some(InS &&in_s, OutR &&out_r, OutPos out_pos, std::size_t bytes);
template <stream_input_device InS, region_byte_output_device OutR, typename OutOff, typename OutAnchor>
    requires(fast_io::region_seekdir_anchor<OutOff, OutAnchor>)
inline constexpr transmit_result srtransmit_some(InS &&in_s, OutR &&out_r, OutOff out_off, OutAnchor out_sdir, std::size_t bytes);

template <stream_input_device InS, region_byte_output_device OutR, fast_io::region_coordinate OutPos>
inline constexpr transmit_result srtransmit_all(InS &&in_s, OutR &&out_r, OutPos out_pos, std::size_t bytes);
template <stream_input_device InS, region_byte_output_device OutR, typename OutOff, typename OutAnchor>
    requires(fast_io::region_seekdir_anchor<OutOff, OutAnchor>)
inline constexpr transmit_result srtransmit_all(InS &&in_s, OutR &&out_r, OutOff out_off, OutAnchor out_sdir, std::size_t bytes);
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::io</code>. Quelle: <a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="999">models.h</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Concept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>in_s</code></td><td><code>stream_input_device</code></td><td>Sequenziell zu lesender Quellstream.</td><td>Bei <code>srtransmit</code> endet das Lesen bei EOF oder sobald der Zielbereich <code>[resolved_out_offset, size)</code> gefüllt ist.</td></tr>
      <tr><td><code>out_p</code> / <code>out_r</code></td><td><code>positioned_byte_output_device</code> / <code>region_byte_output_device</code></td><td>Positionierte Datei oder begrenzter Speicher-/mmap-Zielbereich.</td><td>Muss rohe Byte-Ausgaben unterstützen.</td></tr>
      <tr><td><code>out_pos / out_off, out_sdir</code></td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> oder <code>(Off, Anchor)</code></td><td>Zielkoordinate &amp; Anker (<code>beg</code>/<code>cur</code>/<code>end</code> für <code>P</code>; nur <code>beg</code>/<code>end</code> für <code>R</code>, <code>cur</code> abgelehnt).</td><td>Bei 2-Arg unbegrenzten Überladungen standardmäßig <code>0</code> / <code>0u</code>; bei <code>_some</code> und <code>_all</code> erforderlich.</td></tr>
      <tr><td><code>bytes</code></td><td><code>std::uint_least64_t</code> (<code>S→P</code>) / <code>std::size_t</code> (<code>S→R</code>)</td><td>Obergrenze für <code>_some</code> bzw. exakte Byteanzahl für <code>_all</code>.</td><td><code>srtransmit_all</code> prüft zudem, ob aufgelöstes <code>out_offset + bytes</code> die Ziel-Region-Kapazität nicht überschreitet.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabewert:</strong> <code>fast_io::transmit_result</code> mit der Gesamtzahl geschriebener Bytes.</div>
  <div class="throws"><strong>Ausnahmen:</strong> <code>fast_io::error</code> bei Stream-/Gerätefehler, ungültiger aufgelöster Koordinate, <code>R end(+n)</code>, Region-Überlauf oder vorzeitigem EOF in <code>_all</code>.</div>
</div>
</div>

<h3 id="api-p-to-spr">Von Positioned: <code>pstransmit*</code>, <code>pptransmit*</code> und <code>prtransmit*</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// P -> S (models.h: Pos oder (in_off, in_sdir); 2-Arg setzt in_pos = 0)
template <positioned_byte_input_device InP, fast_io::positioned_coordinate InPos, stream_output_device OutS>
inline constexpr transmit_result pstransmit(InP &&in_p, InPos in_pos, OutS &&out_s);
template <positioned_byte_input_device InP, stream_output_device OutS>
inline constexpr transmit_result pstransmit(InP &&in_p, OutS &&out_s);
template <positioned_byte_input_device InP, typename InOff, typename InAnchor, stream_output_device OutS>
    requires(fast_io::positioned_seekdir_anchor<InOff, InAnchor>)
inline constexpr transmit_result pstransmit(InP &&in_p, InOff in_off, InAnchor in_sdir, OutS &&out_s);
// _some / _all akzeptieren (in_p, in_pos, out_s, bytes) oder (in_p, in_off, in_sdir, out_s, bytes)

// P -> P (models.h: ein- oder beidseitige Endpunkte akzeptieren Pos oder (Off, Anchor))
template <positioned_byte_input_device InP, fast_io::positioned_coordinate InPos,
          positioned_byte_output_device OutP, fast_io::positioned_coordinate OutPos>
inline constexpr transmit_result pptransmit(InP &&in_p, InPos in_pos, OutP &&out_p, OutPos out_pos);
template <positioned_byte_input_device InP, positioned_byte_output_device OutP>
inline constexpr transmit_result pptransmit(InP &&in_p, OutP &&out_p); // 0 -> 0 (+ 3-Arg-Defaults)
// Plus (Off, Anchor) an in_p, out_p oder beiden für pptransmit / _some / _all

// P -> R (models.h: P akzeptiert beg/cur/end; R nur beg/end)
template <positioned_byte_input_device InP, fast_io::positioned_coordinate InPos,
          region_byte_output_device OutR, fast_io::region_coordinate OutPos>
inline constexpr transmit_result prtransmit(InP &&in_p, InPos in_pos, OutR &&out_r, OutPos out_pos);
template <positioned_byte_input_device InP, region_byte_output_device OutR>
inline constexpr transmit_result prtransmit(InP &&in_p, OutR &&out_r); // 0 -> 0u (+ 3-Arg-Defaults)
// Plus (Off, Anchor) an in_p, out_r oder beiden für prtransmit / _some / _all
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::io</code>. Quelle: <a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="1148">models.h</a>. Positionierte Lesevorgänge verändern niemals den sequenziellen Dateizeiger der zugrunde liegenden Datei.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Concept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>in_p</code></td><td><code>positioned_byte_input_device</code></td><td>Quellgerät mit positioniertem Lesezugriff.</td><td>2-Arg- und <code>(in_p, out, out_pos)</code>-3-Arg-Kurzformen setzen standardmäßig <code>in_pos = 0</code>.</td></tr>
      <tr><td><code>in_pos / in_off, in_sdir</code></td><td><code>positioned_coordinate</code> oder <code>(Off, Anchor)</code></td><td>Quellkoordinate &amp; Anker in <code>in_p</code> (<code>beg</code>/<code>cur</code>/<code>end</code>).</td><td>Erforderlich bei expliziter Quelle, <code>_some</code> und <code>_all</code>.</td></tr>
      <tr><td><code>out_s</code> / <code>out_p</code> / <code>out_r</code></td><td><code>stream</code>- / <code>positioned</code>- / <code>region</code>-Byteausgabe</td><td>Zielendpunkt.</td><td>Bei Weglassen von <code>out_pos</code> in <code>P→P</code> / <code>P→R</code> standardmäßig <code>0</code> / <code>0u</code>.</td></tr>
      <tr><td><code>out_pos / out_off, out_sdir</code></td><td><code>positioned_coordinate</code> (<code>P</code>) / <code>region_coordinate</code> (<code>R</code>) oder <code>(Off, Anchor)</code></td><td>Zielkoordinate &amp; Anker (<code>cur</code> auf <code>P</code> erlaubt, auf <code>R</code> abgelehnt).</td><td>Explizit bei 4+-Arg unbegrenzt sowie allen <code>_some</code>/<code>_all</code>-Varianten.</td></tr>
      <tr><td><code>bytes</code></td><td><code>std::uint_least64_t</code> / <code>std::size_t</code></td><td>Maximal- (<code>_some</code>) oder exakte (<code>_all</code>) Byteanzahl.</td><td><code>prtransmit_all</code> prüft sowohl Quellverfügbarkeit als auch aufgelöste Zielbereichsgrenzen.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabewert:</strong> <code>fast_io::transmit_result</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> <code>fast_io::error</code> bei OS-I/O-Fehlern, ungültiger Koordinate, Regionsüberlauf oder vorzeitigem EOF in <code>_all</code>.</div>
</div>
</div>

<h3 id="api-r-to-spr">Von Region: <code>rstransmit*</code>, <code>rptransmit*</code> und <code>rrtransmit*</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// R -> S (models.h: Pos oder (in_off, in_sdir) mit beg/end; cur ungültig)
template <region_byte_input_device InR, fast_io::region_coordinate InPos, stream_output_device OutS>
inline constexpr transmit_result rstransmit(InR &&in_r, InPos in_pos, OutS &&out_s);
template <region_byte_input_device InR, stream_output_device OutS>
inline constexpr transmit_result rstransmit(InR &&in_r, OutS &&out_s); // in_offset = 0u
template <region_byte_input_device InR, typename InOff, typename InAnchor, stream_output_device OutS>
    requires(fast_io::region_seekdir_anchor<InOff, InAnchor>)
inline constexpr transmit_result rstransmit(InR &&in_r, InOff in_off, InAnchor in_sdir, OutS &&out_s);
// _some / _all akzeptieren (in_r, in_pos, out_s, bytes) oder (in_r, in_off, in_sdir, out_s, bytes)

// R -> P (models.h: R mit beg/end; P mit beg/cur/end)
template <region_byte_input_device InR, fast_io::region_coordinate InPos,
          positioned_byte_output_device OutP, fast_io::positioned_coordinate OutPos>
inline constexpr transmit_result rptransmit(InR &&in_r, InPos in_pos, OutP &&out_p, OutPos out_pos);
template <region_byte_input_device InR, positioned_byte_output_device OutP>
inline constexpr transmit_result rptransmit(InR &&in_r, OutP &&out_p); // 0u -> 0 (+ 3-Arg-Defaults)
// Plus (Off, Anchor) an in_r, out_p oder beiden für rptransmit / _some / _all

// R -> R (models.h: beide Seiten mit Pos oder (Off, Anchor) für beg/end; behält 2-/3-Arg-Kurzformen)
template <region_byte_input_device InR, fast_io::region_coordinate InPos,
          region_byte_output_device OutR, fast_io::region_coordinate OutPos>
inline constexpr transmit_result rrtransmit(InR &&in_r, InPos in_pos, OutR &&out_r, OutPos out_pos);
template <region_byte_input_device InR, region_byte_output_device OutR>
inline constexpr transmit_result rrtransmit(InR &&in_r, OutR &&out_r); // 0u -> 0u
template <region_byte_input_device InR, region_byte_output_device OutR, fast_io::region_coordinate OutPos>
inline constexpr transmit_result rrtransmit(InR &&in_r, OutR &&out_r, OutPos out_pos); // in_offset = 0u
// Plus _some / _all 3-Arg (in_r, out_r, bytes), 4-/5-Arg explizites Pos und (Off, Anchor)-Varianten
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::io</code>. Quelle: <a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="1657">models.h</a>. Beachten Sie die zusätzlichen 3-Argument-Kurzformen bei <code>rrtransmit*</code> (<code>(in_r, out_r, out_pos)</code> / <code>(in_r, out_r, out_off, out_sdir)</code> / <code>(in_r, out_r, bytes)</code>), mit denen vollständige Region-Kopien ohne wiederholtes <code>0u, 0u</code> aufgerufen werden können.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Concept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>in_r</code></td><td><code>region_byte_input_device</code></td><td>Begrenzte Speicher- oder mmap-Quellregion.</td><td>Lesbarer Bereich ist <code>[resolved_in_offset, region_size)</code>.</td></tr>
      <tr><td><code>in_pos / in_off, in_sdir</code></td><td><code>region_coordinate</code> oder <code>(Off, Anchor)</code></td><td>Startkoordinate &amp; Anker in <code>in_r</code> (<code>beg</code> oder nicht-positives <code>end</code>; <code>cur</code> ungültig).</td><td>Entfällt bei 2-/3-Argument-Kurzformen (Standard <code>0u</code>).</td></tr>
      <tr><td><code>out_s</code> / <code>out_p</code> / <code>out_r</code></td><td><code>stream</code>- / <code>positioned</code>- / <code>region</code>-Byteausgabe</td><td>Zielendpunkt.</td><td><code>rrtransmit</code> überträgt <code>min(Rest_Quelle, Rest_Ziel)</code> Bytes, ohne <code>out_r</code> zu überschreiten.</td></tr>
      <tr><td><code>out_pos / out_off, out_sdir</code></td><td><code>positioned_coordinate</code> (<code>P</code>) / <code>region_coordinate</code> (<code>R</code>) oder <code>(Off, Anchor)</code></td><td>Zielkoordinate &amp; Anker (<code>cur</code> auf <code>P</code> erlaubt, auf <code>R</code> ungültig).</td><td>Bei weggelassenen 2-/3-Argument-Formen standardmäßig <code>0</code> / <code>0u</code>.</td></tr>
      <tr><td><code>bytes</code></td><td><code>std::size_t</code></td><td>Byte-Limit (<code>_some</code>) oder exakt geforderte Byteanzahl (<code>_all</code>).</td><td><code>_all</code> schlägt fehl, falls verbleibende Quellbytes (oder Zielkapazität bei <code>R→R</code>) kleiner als <code>bytes</code> sind.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabewert:</strong> <code>fast_io::transmit_result</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> <code>fast_io::error</code> bei Schreibfehler oder nicht erfüllbarem <code>bytes</code> in <code>_all</code>.</div>
</div>
</div>

<h2 id="indicators">6. Async, Parallel &amp; Transcoder-Fusion</h2>
<p>Durch Umhüllen eines oder beider Endpunkte mit <code>mnp::async</code> (<a href="#/sync-async">Sync &amp; Async</a>) oder <code>mnp::parallel</code> (<a href="#/parallel">Parallel</a>) skalieren alle 9 Transferkanten einheitlich auf das gewünschte Ausführungsmodell:</p>
<ul>
  <li><strong>Asynchrones <code>io::transmit</code> &amp; 9-Wege-Coroutinen</strong>: Endpunkte mit <code>mnp::async</code> werden an <a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2277">operations.h</a> (<code>S→S</code>) und <a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="4400">positioned_region.h</a> geleitet (alle 9 Kombinationen liefern <code>task&lt;transmit_result&gt;</code>; <code>rrtransmit*</code> nutzt <code>auto</code>-Coroutine-Deduktion).</li>
  <li><strong>Transcoder-Fusion</strong>: Wie in <a class="src" data-src="examples/0044.async/transmit.cc" data-line="1">examples/0044.async/transmit.cc</a> gezeigt, verschmilzt die Kombination aus <code>make_itranscoder</code> und <code>make_otranscoder</code> in <code>io::transmit(mnp::async(in), mnp::async(std::move(out)))</code> die Umkodierung direkt in die Transferscheife.</li>
  <li><strong>Parallel &amp; Hybrid Async × Parallel</strong>: <code>mnp::parallel(pool, dev)</code> ruft <a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="12014">parallel/impl.h</a> auf; die Kombination aus <code>mnp::async</code> auf einer Seite und <code>mnp::parallel</code> auf der anderen nutzt <a class="src" data-src="include/fast_io_hosted/async/parallel_coro.h" data-line="1910">parallel_coro.h</a> (Rückgabe <code>task&lt;transmit_result&gt;</code>).</li>
</ul>

<h2 id="examples">7. Kompilierte Beispiele</h2>
<p>Referenzbeispiele im Repository: <a class="src" data-src="examples/0012.transmit/transmit.cc" data-line="1">0012.transmit/transmit.cc</a> (einfacher Stream-Transfer) und <a class="src" data-src="examples/0044.async/transmit.cc" data-line="1">0044.async/transmit.cc</a> (asynchroner Stream mit Transcoder-Fusion). Unten folgt ein eigenständiges, mit GCC 15.2.0 (C++26) kompiliertes und ausgeführtes Beispiel über alle 9 Modelle inklusive hybrider <code>async × parallel</code>-Nutzung von <code>rrtransmit</code>:</p>

<script type="text/x-code" data-lang="cpp" data-title="9-Wege-Transfer zwischen Modellen + async×parallel-Nachweis (C++26)">
#include <array>
#include <cstddef>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

int main()
{
    namespace io = fast_io::io;
    namespace mnp = fast_io::mnp;

    char const src_txt[]{"0123456789ABCDEF"};
    // 1. S -> S: transmit_some, transmit_all, transmit (bis EOF)
    {
        fast_io::ibuffer_view in_s{src_txt, src_txt + 16};
        char out_buf[32]{};
        fast_io::obuffer_view out_s{out_buf, out_buf + sizeof(out_buf)};
        auto r_some = io::transmit_some(in_s, out_s, 4);
        auto r_all  = io::transmit_all(in_s, out_s, 6);
        auto r_eof  = io::transmit(in_s, out_s);
        io::println("SS: some=", r_some, " all=", r_all, " eof=", r_eof,
                    " out=", std::string_view{out_buf, 16});
    }

    // 2-9. Modellübergreifende Matrix (S->P, S->R, P->S, P->P, P->R, R->S, R->P, R->R)
    fast_io::native_file p1{fast_io::io_temp};
    fast_io::native_file p2{fast_io::io_temp};
    std::array<char, 16> r1{}, r2{};
    fast_io::ioregion_view reg1{r1.data(), r1.size()};
    fast_io::ioregion_view reg2{r2.data(), r2.size()};

    fast_io::ibuffer_view in_sp{src_txt, src_txt + 16};
    auto sp = io::sptransmit(in_sp, p1, 0);

    fast_io::ibuffer_view in_sr{src_txt, src_txt + 16};
    auto sr = io::srtransmit_all(in_sr, reg1, 0u, 16u);

    char ps_buf[16]{};
    fast_io::obuffer_view out_ps{ps_buf, ps_buf + 16};
    auto ps = io::pstransmit_some(p1, 4, out_ps, 8);

    auto pp = io::pptransmit_all(p1, 0, p2, 0, 16);
    auto pr = io::prtransmit_all(p2, 2, reg2, 0u, 8u);

    char rs_buf[16]{};
    fast_io::obuffer_view out_rs{rs_buf, rs_buf + 16};
    auto rs = io::rstransmit(reg1, 8u, out_rs);

    auto rp = io::rptransmit_some(reg1, 0u, p2, 32, 6);

    std::array<std::byte, 4096> big_src{}, big_dst{};
    big_src.fill(std::byte{0x5Au});
    fast_io::byte_iregion_view bsrc{big_src.data(), big_src.size()};
    fast_io::byte_ioregion_view bdst{big_dst.data(), big_dst.size()};
    fast_io::parallel::work_stealing_pool pool{2u};
    auto rr_sync = io::rrtransmit_all(reg1, 0u, reg2, 8u, 8u);
    auto rr_ap   = io::rrtransmit(mnp::async(bsrc), mnp::parallel(pool, bdst)).get();

    io::println("SP=", sp, " SR=", sr, " PS=", ps, " PP=", pp);
    io::println("PR=", pr, " RS=", rs, " RP=", rp, " RR_sync=", rr_sync, " RR_ap=", rr_ap);
    io::println("overflowed=", rr_ap.is_overflowed(), " rs_out=", std::string_view{rs_buf, 8});
}
</script>
<script type="text/x-code" data-lang="text" data-title="Beobachtete Ausgabe (g++ 15.2.0 -std=c++26 -O2)">
SS: some=4 all=6 eof=6 out=0123456789ABCDEF
SP=16 SR=16 PS=8 PP=16
PR=8 RS=8 RP=6 RR_sync=8 RR_ap=4096
overflowed=0 rs_out=89ABCDEF
</script>
`
});
