FIO.page('de', 'scan', {
  title: 'scan & parse_by_scan',
  lead: 'Typgesteuertes Eingabe-Parsing ohne Formatstrings über Stream- (S), Positioned- (P) und Region-Endpunkte (R), ergänzt um das ausnahmefreie Terminal-Parsing io::parse_by_scan und Kleisli-Komposition (mnp::scan_pack, mnp::scan_cond, mnp::io_null).',
  badges: [
    { kind: 'info', text: 'Zustandsautomat D → V_in*' },
    { kind: 'ok', text: 'Zero-Copy Contiguous Fast Path' }
  ],
  html: String.raw`
<div class="callout note"><strong>Sie nutzen fast_io in Ihrer Anwendung?</strong> Siehe Anwender-Leitfaden: <a href="#/tut-input">Eingabe mit io::scan</a></div>
<h2 id="overview">1. Typisiertes Eingabe-Parsing vs. Formatstring-Scanning</h2>
<p>Anders als Format-Ausgabe ist Scanning ein eingabegesteuerter Zustandsautomat, der an Nachfüllgrenzen pausieren, Trennzeichen prüfen, dynamisch verzweigen und EOF oder Syntaxfehler melden muss. Daher verzichtet <code>fast_io</code> bewusst auf <code>scanf</code>-Formatstrings; stattdessen implementiert jeder Zieltyp oder Manipulator eigene Scanner-CPOs (<a class="src" data-src="include/fast_io_format/readme.md" data-line="166">fast_io_format/readme.md</a>, <a class="src" data-src="include/fast_io_core_impl/operations/scan_freestanding.h" data-line="1">scan_freestanding.h</a>):</p>
<ul>
  <li><strong>Stream- / Positioned- / Region-Fassaden (<code>io::scan</code>, <code>io::pscan</code>, <code>io::rscan</code>)</strong>: werfen bei EOF, ungültiger Syntax oder Überlauf <code>fast_io::error</code> (bzw. Herbceptions <code>std::parse_errc</code>) und liefern <code>void</code> (S), <code>intfpos_t</code> (P) bzw. <code>std::size_t</code> (R).</li>
  <li><strong>Nicht-werfender Terminal-Parser (<code>io::parse_by_scan</code>)</strong>: arbeitet auf einem vollständigen zusammenhängenden Speicherbereich <code>[first, last)</code> und liefert <code>fast_io::parse_result&lt;char_type const *&gt;</code> mit exaktem Folgezeiger und <code>fast_io::parse_code</code>.</li>
</ul>

<h2 id="stream-spr-scan">2. Stream-, Positioned- &amp; Region-Scanning (<code>io::scan</code>, <code>pscan</code>, <code>rscan</code>)</h2>

<h3 id="api-scan"><code>io::scan</code> (Stream <code>S</code>)</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename input, typename... Args>
    requires(!marked_device<input> && !contains_annotation<input>() &&
             (!annotated_operand<Args> && ...) &&
             !has_async_intent<input, Args...> && !has_parallel_intent<input, Args...>)
inline constexpr void scan(input &&in, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::io</code>. Quelle: <a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="792">io.h</a> (Z. 792–845) und <a class="src" data-src="include/fast_io_core_impl/operations/scan_freestanding.h" data-line="2796">scan_freestanding.h</a> (<code>operations::scan_explicit</code>).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>in</td><td><code>input&amp;&amp;</code></td><td>Expliziter Eingabestream (sofern <code>has_input_or_io_stream_ref_define&lt;remove_reference_t&lt;input&gt;&amp;&gt;</code> erfüllt ist, z. B. <code>ibuf_file</code>, <code>ibuffer_view</code>, <code>c_stdin()</code>); andernfalls in Hosted-Builds das erste Scanziel aus <code>c_stdin()</code>.</td><td>Freestanding-Builds verlangen zwingend ein explizites Eingabegerät (<code>static_assert</code>).</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>Veränderliche Lvalue-Ziele oder Scan-Proxies (<code>mnp::hex_get(x)</code>, <code>mnp::line_get(s)</code>, <code>mnp::scan_pack(...)</code>, <code>mnp::scan_cond(...)</code>). Arithmetische Typen erfordern nicht-konstante Lvalues.</td><td>Mehrere Integer-Ziele auf gepufferten Streams nutzen Register-Cursor-/Resident-Window-Fastpaths (<a class="src" data-src="include/fast_io_core_impl/operations/semantic_composition.h" data-line="80">semantic_composition.h</a>).</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Synchron <code>void</code> (Fehler werden niemals still ignoriert). Mit <code>mnp::async</code> Rückgabe von <code>fast_io::async::task&lt;void&gt;</code> (<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2265">operations.h</a>).</div>
  <div class="throws"><strong>Ausnahmen:</strong> Wirft <code>fast_io::error</code> (passend zu <code>parse_code::end_of_file</code>, <code>invalid</code> oder <code>overflow</code>) bzw. <code>std::parse_errc</code>. Vor dem Fehler gelesene Felder behalten ihre Werte.</div>
</div>
</div>

<h3 id="api-pscan-rscan"><code>io::pscan</code> (Positioned <code>P</code>) und <code>io::rscan</code> (Region <code>R</code>)</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral DefaultChar = char, typename Dev, fast_io::positioned_coordinate Pos, typename... Args>
    requires(sync_only_intent<Dev, Args...> && sync_pscan_endpoint<Dev>)
inline fast_io::intfpos_t pscan(Dev &&dev, Pos pos, Args &&...args);

template <std::integral DefaultChar = char, typename Dev,
          typename Off, typename Anchor, typename... Args>
    requires(sync_only_intent<Dev, Args...> && sync_pscan_endpoint<Dev> &&
             fast_io::positioned_seekdir_anchor<Off, Anchor>)
inline fast_io::intfpos_t pscan(Dev &&dev, Off off, Anchor sdir, Args &&...args);

template <std::integral DefaultChar = char, sync_only_reg_in Reg, fast_io::region_coordinate Pos, typename... Args>
    requires(sync_only_intent<Args...>)
inline constexpr std::size_t rscan(Reg &&reg, Pos pos, Args &&...args);

template <std::integral DefaultChar = char, sync_only_reg_in Reg,
          typename Off, typename Anchor, typename... Args>
    requires(sync_only_intent<Args...> &&
             fast_io::region_seekdir_anchor<Off, Anchor>)
inline constexpr std::size_t rscan(Reg &&reg, Off off, Anchor sdir, Args &&...args);
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::io</code>. Quelle: <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="4523">region/impl.h</a> (<code>pscan</code> Z. 4523, <code>rscan</code> Z. 5416). <code>rscan</code> besitzt zudem einen 8-Byte-SWAR-Dezimal-Fastpath für vorzeichenlose Integer-Packs.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>DefaultChar</td><td><code>std::integral</code></td><td>Code-Unit-Typ zum Interpretieren byteorientierter <code>P</code>-/<code>R</code>-Geräte.</td><td>Standard <code>char</code>; Transcoder nutzen ihren <code>input_char_type</code>.</td></tr>
      <tr><td>dev / reg</td><td><code>Dev&amp;&amp;</code> / <code>Reg&amp;&amp;</code></td><td>Positioniertes Eingabegerät (<code>positioned_byte_input_device</code> / Transcoder) oder begrenzte Region (<code>region_input_device</code> / <code>iregion_view</code>).</td><td>Unterstützt <code>mnp::async</code> und <code>mnp::parallel*</code>.</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> oder <code>(Off, Anchor)</code></td><td>Startkoordinate &amp; Anker (<code>beg</code>/<code>cur</code>/<code>end</code> auf <code>P</code> mit aufgelöst &ge; 0; nur <code>beg</code>/<code>end</code> auf <code>R</code> mit aufgelöst &le; <code>region_size_define(reg)</code>, <code>cur</code> abgelehnt).</td><td>Lässt jegliche Dateicursor unverändert.</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>Sequentiell ab aufgelöster Koordinate gelesene Ziele / Manipulatoren.</td><td>Bei Padding &gt; 0 nutzt <code>rscan</code> <code>basic_padded_ibuffer_view</code> für sichere SIMD-Overreads.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Aufgelöster Byteoffset unmittelbar nach dem letzten konsumierten Token (<code>intfpos_t</code> bzw. <code>std::size_t</code>), oder <code>async::task&lt;...&gt;</code> unter <code>mnp::async</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> Wirft bei ungültiger aufgelöster Koordinate, Regionsüberlauf, EOF, Syntax- oder Lesefehlern.</div>
</div>
</div>

<h3 id="char-widths">Fünf Zeichenbreiten (<code>char</code>, <code>wchar_t</code>, <code>char8_t</code>, <code>char16_t</code>, <code>char32_t</code>)</h3>
<div class="callout note">
  <p class="callout-title">Warum keine separaten Namen <code>wscan</code> / <code>u8scan</code> / <code>u16scan</code> / <code>u32scan</code> existieren</p>
  <p>Anders als <code>fast_io::fmt::wprint</code> oder <code>io::wto</code> trägt <code>fast_io::io::scan</code> für alle fünf Zeichenbreiten denselben Namen: Die Breite wird aus <code>input_char_type</code> des Streams abgeleitet (z. B. <code>wibuf_file</code> / <code>wc_stdin()</code> für <code>wchar_t</code>, <code>u8ibuf_file</code> / <code>u8c_stdin()</code> für <code>char8_t</code>, <code>u16ibuf_file</code>, <code>u32ibuf_file</code> oder <code>basic_ibuffer_view&lt;Char&gt;</code>). Für byteorientierte <code>P</code>-/<code>R</code>-Geräte nutzt man <code>io::pscan&lt;Char&gt;</code> / <code>io::rscan&lt;Char&gt;</code>, und auf zusammenhängenden Zeigerbereichen leitet <code>io::parse_by_scan(Char const *first, Char const *last, ...)</code> <code>Char</code> direkt aus den Zeigern ab.</p>
</div>

<h2 id="parse-by-scan">3. Nicht-werfendes Terminal-Parsing: <code>io::parse_by_scan</code>, <code>parse_result</code>, <code>parse_code</code></h2>

<h3 id="api-parse-by-scan"><code>io::parse_by_scan</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type, typename T>
[[nodiscard("NEVER discard return pointer and parse code from parse_by_scan")]]
inline constexpr fast_io::parse_result<char_type const *>
parse_by_scan(char_type const *first, char_type const *last, T &&t);
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::io</code> (über <code>inline namespace io</code>). Quelle: <a class="src" data-src="include/fast_io_core_impl/pr_rsv.h" data-line="421">pr_rsv.h</a> (Z. 412–454). Parst ein Ziel oder einen semantischen Zielbaum aus dem vollständigen Speicherbereich <code>[first, last)</code> ohne Fehlerausnahmen.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>char_type</td><td><code>std::integral</code></td><td>Aus <code>first</code>/<code>last</code> abgeleitete Code-Unit (<code>char</code>, <code>wchar_t</code>, <code>char8_t</code>, <code>char16_t</code>, <code>char32_t</code>).</td><td>Automatisch deduziert.</td></tr>
      <tr><td>first, last</td><td><code>char_type const*</code></td><td>Halboffener Bereich <code>[first, last)</code> der vollständigen Terminaleingabe (<code>{nullptr, nullptr}</code> ist als leere Eingabe gültig).</td><td>Das Erreichen von <code>last</code> löst direkt die terminale EOF-Behandlung aus.</td></tr>
      <tr><td>t</td><td><code>T&amp;&amp;</code></td><td>Einzelnes Scanziel/-Proxy (normalisiert über <code>io_scan_forward&lt;char_type&gt;(io_scan_alias(t))</code>) oder semantischer Knoten (<code>mnp::scan_pack</code>, <code>mnp::scan_cond</code>, <code>mnp::io_null</code>).</td><td>Priorität: <code>precise_reserve_scannable</code> &rarr; <code>contiguous_scannable</code> &rarr; <code>context_scannable</code> (+ EOF).</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Mit <code>[[nodiscard]]</code> markiertes <code>fast_io::parse_result&lt;char_type const *&gt;</code> (<code>{iter, code}</code>). Immer <code>code</code> prüfen, bevor <code>t</code> ausgewertet wird.</div>
  <div class="throws"><strong>Ausnahmen:</strong> Keine Ausnahme bei EOF, ungültiger Eingabe oder Überlauf (wird über <code>parse_code</code> gemeldet).</div>
</div>
</div>

<h3 id="api-parse-types"><code>parse_code</code>, <code>parse_result&lt;Iter&gt;</code> &amp; Fehlervergleich</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
enum class parse_code : char unsigned
{
    ok = 0,
    end_of_file = 1,
    partial = 2,
    invalid = 3,
    overflow = 4
};

template <typename Iter>
struct parse_result
{
    using iterator = Iter;
    iterator iter;
    parse_code code;
};
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io</code>. Quelle: <a class="src" data-src="include/fast_io_core_impl/concepts/parse_code.h" data-line="16">concepts/parse_code.h</a> (Z. 16–31) und <a class="src" data-src="include/fast_io_core_impl/parse_code.h" data-line="88">parse_code.h</a> (Z. 88–159). <code>parse_code</code> ist mit <code>io::println</code> druckbar und direkt mit abgefangenen <code>fast_io::error</code>-Werten vergleichbar (<code>e == fast_io::parse_code::end_of_file</code>).</p>
  <table class="params">
    <thead><tr><th>Enumerator / Feld</th><th>Wert / Typ</th><th>Bedeutung &amp; Vertrag</th><th>Hinweis</th></tr></thead>
    <tbody>
      <tr><td><code>ok</code></td><td><code>0</code></td><td>Token erfolgreich geparst; <code>iter</code> zeigt hinter das letzte konsumierte Zeichen.</td><td>Ziel enthält das dekodierte Ergebnis.</td></tr>
      <tr><td><code>end_of_file</code></td><td><code>1</code></td><td>Eingabe vor Beginn des benötigten Tokens erschöpft.</td><td>Rückgabewert in <code>parse_by_scan</code>; wirft Ausnahme in <code>io::scan</code>.</td></tr>
      <tr><td><code>partial</code></td><td><code>2</code></td><td>Stream-Puffer endete mitten im Token; Dispatcher füllt nach und setzt Kontextzustand fort.</td><td>Tritt bei <code>parse_by_scan</code> nie als Endergebnis auf (wird über <code>scan_context_eof_define</code> aufgelöst).</td></tr>
      <tr><td><code>invalid</code></td><td><code>3</code></td><td>Lexikalischer Verstoß (z. B. Buchstabe statt Ziffer oder ungültiges UTF).</td><td><code>iter</code> zeigt auf die Fehlerposition.</td></tr>
      <tr><td><code>overflow</code></td><td><code>4</code></td><td>Wert überschreitet den darstellbaren Bereich von Zieltyp <code>T</code>.</td><td>Zielwert nach Überlauf unspezifiziert, falls nichts anderes garantiert ist.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>parse_result&lt;Iter&gt;</code> erlaubt Structured Bindings: <code>auto [pos, code] = io::parse_by_scan(...);</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> Triviale Enum- und Aggregattypen; werfen nie.</div>
</div>
</div>

<h2 id="scanner-protocols">4. Scanner-CPO-Protokolle (<code>precise_reserve</code>, <code>scan_contiguous</code>, <code>context</code>)</h2>
<p>Um einen eigenen Typ für <code>io::scan</code>, <code>pscan</code>, <code>rscan</code>, <code>parse_by_scan</code> und <code>io::to</code> zu öffnen, implementiert man einen der ADL-Erweiterungspunkte aus <a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="131">operation.h</a>:</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Konzept</th><th>Benötigte ADL-CPOs (tag = <code>io_reserve_type&lt;Char, T&gt;</code>)</th><th>Rückgabetyp &amp; Aufgabe</th></tr></thead>
  <tbody>
    <tr>
      <td><code>precise_reserve_scannable</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="3996">L3996</a>)</td>
      <td><code>scan_precise_reserve_size(tag)</code><br><code>scan_precise_reserve_define(tag, Char const *first, T &amp;t)</code></td>
      <td>Liefert feste Länge <code>N</code>; Definition liefert <code>parse_code</code> oder <code>void</code> (z. B. feste Binärfelder).</td>
    </tr>
    <tr>
      <td><code>contiguous_scannable</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="131">L131</a>)</td>
      <td><code>scan_contiguous_define(tag, Char const *first, Char const *last, T &amp;t)</code></td>
      <td>Liefert <code>parse_result&lt;Char const *&gt;</code> für den zustandsfreien Fastpath in <code>parse_by_scan</code>, <code>rscan</code> und terminalem <code>ibuffer_view</code>.</td>
    </tr>
    <tr>
      <td><code>terminal_contiguous_padding_scannable</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="215">L215</a>)</td>
      <td><code>scan_contiguous_padding_define(tag, Char const *first, Char const *last, size_t pad, T &amp;t)</code></td>
      <td>Liefert <code>parse_result&lt;Char const *&gt;</code>; erlaubt sichere SIMD-Overreads in <code>[last, last + pad)</code> ohne Änderung der Semantik.</td>
    </tr>
    <tr>
      <td><code>context_scannable</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="340">L340</a>)</td>
      <td><code>scan_context_type(tag)</code> &rarr; <code>io_type&lt;State&gt;</code><br><code>scan_context_define(tag, State &amp;, Char const *first, Char const *last, T &amp;t)</code><br><code>scan_context_eof_define(tag, State &amp;, T &amp;t)</code></td>
      <td>Verarbeitet beliebige Nachfüllgrenzen bei Dateien, Pipes und Sockets bis zum EOF.</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="semantic-composition">5. Semantische Komposition: <code>mnp::scan_pack</code>, <code>mnp::scan_cond</code>, <code>mnp::io_null</code></h2>
<p>In <a class="src" data-src="include/fast_io_core_impl/operations/semantic_composition.h" data-line="39">semantic_composition.h</a> (Theorem 3) bildet <code>(ScanTargets, mnp::scan_pack, mnp::io_null)</code> ein striktes Kleisli-Monoid über <code>parse_result</code>, während <code>mnp::scan_cond</code> Laufzeitverzweigungen auf Teilbäume verteilt – identisch in <code>io::scan</code>, <code>io::parse_by_scan</code> und <code>io::inplace_to</code>.</p>

<h3 id="api-scan-pack-cond"><code>mnp::scan_pack</code>, <code>mnp::scan_cond</code> und <code>mnp::io_null</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
inline constexpr io_null_t io_null{};

template <typename... Args>
inline constexpr auto scan_pack(Args &&...args) noexcept(...);

template <typename T1, typename T2>
inline constexpr auto scan_cond(bool pred, T1 &&t1, T2 &&t2) noexcept(...);

template <typename T1>
inline constexpr auto scan_cond(bool pred, T1 &&t1) noexcept(...);
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::manipulators</code> (<code>fast_io::mnp</code>; <code>io_null</code> auch in <code>fast_io</code>). Quellen: <a class="src" data-src="include/fast_io_core_impl/manipulators/pack.h" data-line="311">pack.h</a> (Z. 311), <a class="src" data-src="include/fast_io_core_impl/manipulators/cond.h" data-line="246">cond.h</a> (Z. 246–269), <a class="src" data-src="include/fast_io_core_impl/operations/semantic_composition.h" data-line="168">semantic_composition.h</a> (Z. 168).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>args...</td><td><code>scan_pack_alias_storable</code></td><td>Null oder mehr Scan-Ziele (Lvalues bleiben mutable Referenzen) bzw. Rvalue-Proxies (<code>mnp::hex_get(x)</code>, verschachtelte <code>scan_pack</code>/<code>scan_cond</code>, <code>mnp::io_null</code>).</td><td>Bricht in <code>parse_by_scan</code> beim ersten Nicht-<code>ok</code>-Kind ab und liefert dessen <code>{curr, code}</code>.</td></tr>
      <tr><td>pred</td><td><code>bool</code></td><td>Laufzeitbedingung zur Wahl zwischen <code>t1</code> (<code>true</code>) und <code>t2</code> bzw. <code>io_null</code> (<code>false</code>).</td><td>Der inaktive Zweig konsumiert 0 Bytes und lässt sein Ziel unberührt.</td></tr>
      <tr><td>t1, t2</td><td><code>scan_pack_alias_storable</code></td><td>Alternativ-Ziele oder Teilbäume für den <code>true</code>- bzw. <code>false</code>-Zweig.</td><td>2-Arg-Form <code>scan_cond(pred, t1)</code> setzt <code>mnp::io_null</code> als <code>false</code>-Zweig ein.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>scan_pack_t&lt;...&gt;</code> oder <code>scan_condition&lt;...&gt;</code>-Knoten.</div>
  <div class="throws"><strong>Ausnahmen:</strong> Konstruktion ist <code>noexcept</code>, sofern die Proxy-Speicherung nicht wirft; Scan-Fehler folgen <code>scan</code> bzw. <code>parse_by_scan</code>.</div>
</div>
</div>

<h2 id="indicators">6. Async- &amp; Parallel-Dispatch (<code>mnp::async</code>, <code>mnp::parallel*</code>)</h2>
<ul>
  <li><strong><code>mnp::async(in)</code></strong>: hebt <code>io::scan</code>, <code>io::pscan</code> und <code>io::rscan</code> in awaitbare Koroutinen-Tasks (<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2265">async/operations.h</a>, <a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="3884">positioned_region.h</a>). Asynchrones Scanning hat keinen booleschen Rückgabemodus: EOF und Parse-Fehler werden bei <code>co_await</code> / <code>.get()</code> geworfen.</li>
  <li><strong><code>mnp::parallel(pool, ep)</code></strong>: parst zusammen mit Deskriptoren wie <code>mnp::parallel_lines</code> partitionierte Zeilen über den Worker-Pool (<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="11350">parallel/impl.h</a>) oder kombiniert mit <code>mnp::async</code> in <a class="src" data-src="include/fast_io_hosted/async/parallel_coro.h" data-line="1776">parallel_coro.h</a>.</li>
</ul>

<h2 id="examples">7. Kompilierte &amp; verifizierte Beispiele</h2>
<p>Repository-Beispiel (<a class="src" data-src="examples/0032.parse_by_scan/parse_by_scan.cc" data-line="1">examples/0032.parse_by_scan/parse_by_scan.cc</a>) plus vollständiges S/P/R- &amp; Kompositionsprogramm, kompiliert mit <code>g++ -std=c++26 -O2 -I include -pthread</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="scan_verified.cc">
#include <array>
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

int main()
{
    namespace io = fast_io::io;
    namespace mnp = fast_io::mnp;

    // 1. Stream (S) Scan: ibuffer_view & u8ibuffer_view (char8_t vom Stream abgeleitet)
    char const sdata[]{"42 3.5 hello\n"};
    fast_io::ibuffer_view iv{sdata, sdata + sizeof(sdata) - 1};
    int i{};
    double d{};
    std::string word;
    io::scan(iv, i, d, word);
    io::println("S: i=", i, " d=", d, " word=", word);

    // EOF-Ausnahmebehandlung beim Stream-Scan
    bool caught_eof{};
    try
    {
        int extra{};
        io::scan(iv, extra);
    }
    catch (fast_io::error e)
    {
        caught_eof = (e == fast_io::parse_code::end_of_file);
        io::println("EOF_error_caught=", caught_eof, " code_eq_eof=", (e == fast_io::parse_code::end_of_file));
    }

    // u8-Stream-Scan
    char8_t const u8data[]{u8"128"};
    fast_io::u8ibuffer_view u8iv{u8data, u8data + sizeof(u8data) - 1};
    std::uint_least32_t u8v{};
    io::scan(u8iv, u8v);
    io::println("u8_scan=", u8v);

    // 2. Positioned (P) & Region (R) Scan
    fast_io::native_file pfile{fast_io::io_temp};
    (void)io::pprintln(pfile, 8, "777 888");
    std::uint_least32_t pa{}, pb{};
    auto pend = io::pscan(pfile, 8, pa, pb);
    std::array<char, 16> rbuf{"  901 902"};
    fast_io::iregion_view ireg{rbuf.data(), 9};
    std::uint_least32_t ra{}, rb{};
    auto rend = io::rscan(ireg, 0u, ra, rb);
    io::println("P: pend=", pend, " ", pa, ",", pb, " | R: rend=", rend, " ", ra, ",", rb);

    // 3. Nicht-werfendes parse_by_scan + parse_result + parse_code
    constexpr char8_t const raw[]{u8"412741298414 next"};
    std::uint_least64_t val{};
    auto [ptr, code] = io::parse_by_scan(raw, raw + sizeof(raw) - 1, val);
    io::println("parse_by_scan: val=", val, " code=", code, " consumed=", ptr - raw);

    // 4. Semantische Komposition: mnp::scan_pack + mnp::scan_cond + mnp::io_null
    constexpr char const sem_buf[]{"100 200"};
    int s1{}, s2{}, s3{99};
    bool has_second = true;
    auto [sp, sc] = io::parse_by_scan(
        sem_buf, sem_buf + sizeof(sem_buf) - 1,
        mnp::scan_pack(s1, mnp::scan_cond(has_second, s2, mnp::io_null), mnp::scan_cond(false, s3)));
    io::println("semantic: s1=", s1, " s2=", s2, " s3=", s3, " code=", sc, " consumed=", sp - sem_buf);
}
</script>
<script type="text/x-code" data-lang="text" data-title="Beobachtete Ausgabe">
S: i=42 d=3.5 word=hello
EOF_error_caught=1 code_eq_eof=1
u8_scan=128
P: pend=15 777,888 | R: rend=9 901,902
parse_by_scan: val=412741298414 code=ok consumed=12
semantic: s1=100 s2=200 s3=99 code=ok consumed=7
</script>
`
});
