FIO.page('de', 'print', {
  title: 'print / println / fmt',
  lead: 'Typsichere, allokationsfreie Ausgabe über Stream- (S), Positioned- (P) und Region-Endpunkte (R) mit fast_io::io sowie das consteval-Format-Frontend fast_io::fmt, das Format-Literale zur Compile-Zeit in typisierte E/A übersetzt.',
  badges: [
    { kind: 'info', text: 'Typisiert V_out* → D' },
    { kind: 'ok', text: 'Kein Laufzeit-Formatparser' }
  ],
  html: String.raw`
<div class="callout note"><strong>Sie nutzen fast_io in Ihrer Anwendung?</strong> Siehe Anwender-Leitfaden: <a href="#/tut-output">Ausgabe mit io::print</a> &middot; <a href="#/tut-format">Formatierung mit mnp::*</a></div>
<h2 id="overview">1. Zwei Ausgabeschichten: <code>fast_io::io</code> vs. <code>fast_io::fmt</code></h2>
<p>In <code>fast_io</code> ist die formatierte Ausgabe klar in zwei Schichten getrennt:</p>
<ul>
  <li><strong>Typisierter E/A-Kern (<code>fast_io::io</code>)</strong>: variadische Operationen (<code>print</code>, <code>println</code>, <code>perr</code>, <code>perrln</code>, <code>panic</code>, <code>panicln</code>, <code>debug_*</code>, <code>pprint</code>, <code>rprint</code>) aus <a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="30">io.h</a>, <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="4496">region/impl.h</a> und Modul <a class="src" data-src="share/fast_io/fast_io_inc/io.inc" data-line="4">io.inc</a>. Argumente werden einmalig über <code>io_print_alias</code> / <code>io_print_forward</code> normalisiert und direkt über <code>operations::print_freestanding</code> (<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="26789">print_freestanding.h</a>) ohne Formatstring-Parsing ausgegeben.</li>
  <li><strong>Compile-Zeit-Format-Frontend (<code>fast_io::fmt</code>)</strong>: ein <code>consteval</code>-Syntaxcompiler in <a class="src" data-src="include/fast_io_format/print.h" data-line="589">fast_io_format/print.h</a> (Header <code>&lt;fast_io_format/format.h&gt;</code>) für geschweifte Klammern (<code>fmt::print</code>) und Prozent-Grammatik (<code>fmt::printf</code>). Das strukturelle NTTP-Formatliteral wird in typisierte Komponenten zerlegt und unmittelbar an <code>fast_io::io::print</code> / <code>pprint</code> / <code>rprint</code> delegiert.</li>
</ul>

<div class="callout note">
  <p class="callout-title">Stream-Zeichenbreite vs. explizite Breitenpräfixe</p>
  <p>Die Stream-Funktionen in <code>fast_io::io</code> leiten die Zeichendomäne direkt aus <code>output_char_type</code> des übergebenen Streams ab (<code>u8obuf_file</code> schreibt <code>char8_t</code>, <code>wobuf_file</code> schreibt <code>wchar_t</code>, ohne Stream wird <code>c_stdout()</code> in <code>char</code> verwendet). Byteorientierte <code>P</code>- und <code>R</code>-Geräte nutzen den Template-Parameter <code>DefaultChar</code> (Standard <code>char</code>). In <code>fast_io::fmt</code> existieren dagegen explizite Präfixe (<code>w</code>, <code>u8</code>, <code>u16</code>, <code>u32</code>), sodass auch Aufrufe ohne expliziten Stream eindeutig auf <code>wc_stdout()</code> / <code>u8c_stdout()</code> abgebildet werden.</p>
</div>

<h2 id="stream-api">2. Stream-Ausgabe-APIs (<code>fast_io::io</code>)</h2>
<p>Jeder explizite Stream-Ausgabeaufruf schützt das Ziel mit <code>basic_output_operation_guard</code>: Lvalue-Streams bleiben über Aufrufe hinweg geöffnet, während opt-in Temporaries (etwa Transcoder oder Protokollstreams) <code>output_stream_finish_define</code> erst nach erfolgreicher Ausgabe ausführen.</p>

<h3 id="api-print-println"><code>io::print</code> und <code>io::println</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T, typename... Args>
    requires(!has_async_intent<T, Args...> && !has_parallel_intent<T, Args...>)
inline constexpr void print(T &&t, Args &&...args);

template <typename T, typename... Args>
    requires(!has_async_intent<T, Args...> && !has_parallel_intent<T, Args...>)
inline constexpr void println(T &&t, Args &&...args);
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::io</code>. Quelle: <a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="81">io.h</a> (<code>print</code> Z. 81, <code>println</code> Z. 201). Unter <code>__HERBCEPTIONS__</code> werden passende <code>throws</code>-Überladungen aktiviert.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>t</td><td><code>T&amp;&amp;</code></td><td>Expliziter Ausgabestream (sofern <code>has_output_or_io_stream_ref_define&lt;remove_reference_t&lt;T&gt;&amp;&gt;</code> erfüllt ist) oder in Hosted-Builds (<code>&lt;stdio.h&gt;</code>) der erste auszugebende Wert für <code>c_stdout()</code>.</td><td>Im Freestanding-Modus ist ein explizites Gerät Pflicht (<code>static_assert</code>).</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>Null oder mehr ausgabefähige Werte/Manipulatoren gemäß <code>printable&lt;char_type, ...&gt;</code>. Verbotene Rohargumente lösen gezielte Diagnosemeldungen aus.</td><td><code>println</code> hängt ein einzelnes <code>'\n'</code> im Zeichentyp des Streams an denselben Datensatz an.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>void</code> bei synchronem Aufruf, bzw. <code>fast_io::async::task&lt;void&gt;</code> bei aktiviertem <code>mnp::async</code> (<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2241">operations.h</a>).</div>
  <div class="throws"><strong>Ausnahmen:</strong> System- oder Abschlussfehler des Zielgeräts werfen <code>fast_io::error</code> (bzw. Herbceptions <code>std::error</code>).</div>
</div>
</div>

<h3 id="api-perr"><code>io::perr</code> und <code>io::perrln</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T, typename... Args>
inline constexpr void perr(T &&t, Args &&...args);

template <typename T, typename... Args>
inline constexpr void perrln(T &&t, Args &&...args);
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::io</code>. Quelle: <a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="287">io.h</a> (<code>perr</code> Z. 287, <code>perrln</code> Z. 364). Nutzt Cold-Path-Fortsetzungen (<code>print_freestanding_compiler_constant_pre_normalization_cold</code>), um Hot-Paths schlank zu halten.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>t</td><td><code>T&amp;&amp;</code></td><td>Explizites Diagnosegerät oder im Hosted-Build das erste Argument für den nativen Fehlerkanal (<code>err()</code> / <code>native_stderr()</code>).</td><td>Umgeht C-<code>stderr</code>-Pufferung beim nativen Fehlerkanal.</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>Ausgabefähige Argumente.</td><td><code>perrln</code> fügt <code>'\n'</code> hinzu.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>void</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> Wirft bei Schreibfehlern auf dem Fehlerkanal.</div>
</div>
</div>

<h3 id="api-panic"><code>io::panic</code> und <code>io::panicln</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename... Args>
[[noreturn]] inline constexpr void panic(Args &&...args) noexcept;

template <typename... Args>
    requires(sizeof...(Args) != 0)
[[noreturn]] inline constexpr void panicln(Args &&...args) noexcept;
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::io</code>. Quelle: <a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="500">io.h</a> (<code>panic</code> Z. 500, <code>panicln</code> Z. 541). Schreibt optional eine Diagnose via <code>perr</code>/<code>perrln</code> (Compile-Zeit-Konstantenpfad oder <code>panic_details::fallback</code>) und terminiert den Prozess bedingungslos.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>Optionale Diagnoseargumente vor der Terminierung.</td><td><code>panic()</code> akzeptiert 0 Argumente; <code>panicln(...)</code> erfordert mindestens 1 Argument.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Kehrt niemals zurück (<code>[[noreturn]]</code>, ruft <code>fast_io::fast_terminate()</code> auf).</div>
  <div class="throws"><strong>Ausnahmen:</strong> <code>noexcept</code>. Diagnosefehler werden abgefangen, danach wird terminiert.</div>
</div>
</div>

<h3 id="api-debug"><code>io::debug_print</code>, <code>debug_println</code>, <code>debug_perr</code>, <code>debug_perrln</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Aktiv unter #ifndef FAST_IO_DISABLE_DEBUG_PRINT
template <typename T, typename... Args>
inline constexpr void debug_print(T &&t, Args &&...args);

template <typename T, typename... Args>
inline constexpr void debug_println(T &&t, Args &&...args);

template <typename... Args> requires(sizeof...(Args) != 0)
inline constexpr void debug_perr(Args &&...args);

template <typename... Args> requires(sizeof...(Args) != 0)
inline constexpr void debug_perrln(Args &&...args);
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::io</code>. Quelle: <a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="575">io.h</a> (Z. 575–752). Schreibt direkt in die native Plattform-Debug-Senke (POSIX-FD / Win32-Handle statt gepuffertem <code>c_stdout()</code>), sofern kein explizites Gerät übergeben wird; <code>debug_perr</code>/<code>debug_perrln</code> delegieren an <code>perr</code>/<code>perrln</code>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>t</td><td><code>T&amp;&amp;</code></td><td>Expliziter Ausgabestream oder erstes Nutzdatenargument für die native Debug-Senke.</td><td>Durch <code>FAST_IO_DISABLE_DEBUG_PRINT</code> vollständig deaktivierbar.</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>Ausgabefähige Werte; <code>debug_perr</code>/<code>debug_perrln</code> erfordern nicht-leere Packs.</td><td><code>*ln</code>-Varianten hängen <code>'\n'</code> an.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>void</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> Wirft bei Schreibfehlern des Zielgeräts.</div>
</div>
</div>

<h2 id="spr-char-width">3. SRP-Erweiterungen (<code>pprint</code> / <code>rprint</code>) &amp; Scatter-Pläne</h2>

<h3 id="api-pprint-rprint"><code>io::pprint</code>, <code>io::pprintln</code>, <code>io::rprint</code>, <code>io::rprintln</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral DefaultChar = char, typename Dev, fast_io::positioned_coordinate Pos, typename... Args>
    requires(sync_only_intent<Dev, Args...> && sync_pprint_endpoint<Dev>)
inline fast_io::intfpos_t pprint(Dev &&dev, Pos pos, Args &&...args);

template <std::integral DefaultChar = char, typename Dev,
          typename Off, typename Anchor, typename... Args>
    requires(sync_only_intent<Dev, Args...> && sync_pprint_endpoint<Dev> &&
             fast_io::positioned_seekdir_anchor<Off, Anchor>)
inline fast_io::intfpos_t pprint(Dev &&dev, Off off, Anchor sdir, Args &&...args);

template <std::integral DefaultChar = char, typename Dev, fast_io::positioned_coordinate Pos, typename... Args>
    requires(sync_only_intent<Dev, Args...> && sync_pprint_endpoint<Dev>)
inline fast_io::intfpos_t pprintln(Dev &&dev, Pos pos, Args &&...args);

template <std::integral DefaultChar = char, typename Dev,
          typename Off, typename Anchor, typename... Args>
    requires(sync_only_intent<Dev, Args...> && sync_pprint_endpoint<Dev> &&
             fast_io::positioned_seekdir_anchor<Off, Anchor>)
inline fast_io::intfpos_t pprintln(Dev &&dev, Off off, Anchor sdir, Args &&...args);

template <std::integral DefaultChar = char, typename Reg, fast_io::region_coordinate Pos, typename... Args>
    requires(sync_only_intent<Reg, Args...> && sync_rprint_endpoint<Reg>)
inline constexpr std::size_t rprint(Reg &&reg, Pos pos, Args &&...args);

template <std::integral DefaultChar = char, typename Reg,
          typename Off, typename Anchor, typename... Args>
    requires(sync_only_intent<Reg, Args...> && sync_rprint_endpoint<Reg> &&
             fast_io::region_seekdir_anchor<Off, Anchor>)
inline constexpr std::size_t rprint(Reg &&reg, Off off, Anchor sdir, Args &&...args);

template <std::integral DefaultChar = char, typename Reg, fast_io::region_coordinate Pos, typename... Args>
    requires(sync_only_intent<Reg, Args...> && sync_rprint_endpoint<Reg>)
inline constexpr std::size_t rprintln(Reg &&reg, Pos pos, Args &&...args);

template <std::integral DefaultChar = char, typename Reg,
          typename Off, typename Anchor, typename... Args>
    requires(sync_only_intent<Reg, Args...> && sync_rprint_endpoint<Reg> &&
             fast_io::region_seekdir_anchor<Off, Anchor>)
inline constexpr std::size_t rprintln(Reg &&reg, Off off, Anchor sdir, Args &&...args);
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::io</code>. Quelle: <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="4505">region/impl.h</a> (Positioned Z. 4505–4519; Region Z. 5139–5153). Verändern niemals den impliziten Seek-Cursor.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>DefaultChar</td><td><code>std::integral</code></td><td>Code-Unit-Typ für die Formatierung auf byteorientierten <code>P</code>-/<code>R</code>-Geräten.</td><td>Standard <code>char</code>. Transcoder nutzen ihren <code>output_char_type</code>.</td></tr>
      <tr><td>dev / reg</td><td><code>Dev&amp;&amp;</code> / <code>Reg&amp;&amp;</code></td><td>Positioniertes Ausgabegerät (<code>positioned_output_device</code> / Transcoder) oder begrenzte Region (<code>region_output_device</code> / <code>oregion_view</code>).</td><td>Akzeptiert auch <code>mnp::async</code>, <code>mnp::parallel*</code> und <code>mnp::tx::*</code>.</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> oder <code>(Off, Anchor)</code></td><td>Startkoordinate: Ganzzahl, <code>mnp::fpos</code>, <code>mnp::beg</code>/<code>cur</code>/<code>end</code> für <code>P</code> (aufgelöst &ge; 0); nur <code>beg</code>/<code>end</code> für <code>R</code> (<code>cur</code> abgelehnt).</td><td>Kein impliziter Cursor; bei <code>R</code> muss alles in <code>[0, region_size_define(reg))</code> bleiben.</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>Ausgabefähige Werte und Manipulatoren.</td><td><code>*println</code> hängt vor Berechnung des Rückgabeoffsets <code>'\n'</code> an.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Aufgelöster Endoffset direkt hinter den geschriebenen Daten (<code>intfpos_t</code> für <code>P</code>, <code>std::size_t</code> für <code>R</code>), bzw. <code>async::task&lt;...&gt;</code> unter <code>mnp::async</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> Ungültiger aufgelöster Offset, ungültiger dynamischer Anker (z. B. <code>R end(+n)</code>), Regionsüberlauf (<code>parse_code::overflow</code>) oder E/A-Fehler werfen <code>fast_io::error</code>.</div>
</div>
</div>

<h3 id="api-scatter-plan">Compile-Zeit-Scatter-Pläne (<code>fast_io::make_scatter_plan</code>)</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type, typename... component_types>
consteval auto make_scatter_plan(component_types...) noexcept;

// Auf basic_compiled_scatter_plan<char_type, component_types...>:
template <typename output, typename... Args>
inline constexpr void print(output &&outstm, Args &&...args) const;

template <typename... Args>
[[nodiscard]] inline constexpr auto operator()(Args &&...args) const;
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io</code> (Bausteine <code>mnp::scatter_literal&lt;Lit&gt;</code> und <code>mnp::scatter_dynamic&lt;Idx&gt;</code>). Quelle: <a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="27803">print_freestanding.h</a> (Z. 27803–28288).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>char_type</td><td><code>std::integral</code></td><td>Ziel-Zeichentyp passend zu den Literalkomponenten.</td><td>Erforderlicher Template-Parameter.</td></tr>
      <tr><td>component_types...</td><td><code>compiled_scatter_component</code></td><td>Compile-Zeit-Folge aus <code>mnp::scatter_literal&lt;"..."&gt;</code> und <code>mnp::scatter_dynamic&lt;index&gt;</code>.</td><td>Rein statische Pläne emittieren den zusammengeführten Puffer in einer einzigen Schreiboperation.</td></tr>
      <tr><td>outstm, args...</td><td><code>output&amp;&amp;</code>, <code>Args&amp;&amp;...</code></td><td>Zielstream sowie dynamische Scatter-Quellen entsprechend <code>runtime_argument_count</code>.</td><td><code>plan(args...)</code> erzeugt ein gebundenes druckbares Objekt für <code>io::print</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>make_scatter_plan</code> liefert einen zustandslosen <code>basic_compiled_scatter_plan</code>; <code>.print(...)</code> liefert <code>void</code>; <code>.operator()(...)</code> ein gebundenes Ausgabemuster.</div>
  <div class="throws"><strong>Ausnahmen:</strong> Erstellung ist <code>consteval noexcept</code>; Ausgabe wirft nur bei Schreibfehlern.</div>
</div>
</div>

<h2 id="fmt-frontend">4. Compile-Zeit-Format-Frontend (<code>fast_io::fmt</code>)</h2>
<p>Header: <code>&lt;fast_io_format/format.h&gt;</code>. Jede Funktion in <code>fast_io::fmt</code> analysiert das Formatliteral als strukturelles NTTP (<code>basic_fixed_string</code>) zur Compile-Zeit und delegiert die erzeugte Komponentenliste an <code>fast_io::io</code>.</p>

<h3 id="api-fmt-print"><code>fmt::print</code> / <code>printf</code> &amp; Breitenpräfixe (<code>w</code> / <code>u8</code> / <code>u16</code> / <code>u32</code>)</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Geschweifte Klammern ({}):
template <basic_fixed_string format_literal, typename... Args>
inline constexpr void print(Args &&...arguments);
// + wprint, u8print, u16print, u32print

// Prozent-Grammatik (%):
template <basic_fixed_string format_literal, typename... Args>
inline constexpr void printf(Args &&...arguments);
// + wprintf, u8printf, u16printf, u32printf
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::fmt</code>. Quelle: <a class="src" data-src="include/fast_io_format/print.h" data-line="605">fast_io_format/print.h</a> (Z. 605–684).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>format_literal</td><td><code>basic_fixed_string</code> (NTTP)</td><td>Compile-Zeit-Formatliteral (<code>{}</code>/<code>{:spec}</code> bzw. <code>%d</code>/<code>%s</code>/<code>%#x</code>).</td><td>Muss zum Präfix passen (<code>u8print&lt;u8"..."&gt;</code>). Es gibt kein <code>fmt::println</code>; Zeilenumbrüche stehen direkt als <code>\n</code> im Literal.</td></tr>
      <tr><td>arguments...</td><td><code>Args&amp;&amp;...</code></td><td>Optionaler führender Ausgabestream (passende Zeichenbreite), gefolgt von den formatierten Argumenten.</td><td>Ohne Stream zielen <code>print</code>/<code>printf</code> auf <code>c_stdout()</code>, <code>w*</code> auf <code>wc_stdout()</code>, <code>u8*</code> auf <code>u8c_stdout()</code>; <code>u16</code>/<code>u32</code> verlangen einen expliziten Stream.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Synchron <code>void</code>, mit <code>mnp::async</code> ein <code>fast_io::async::task&lt;void&gt;</code> (<a class="src" data-src="include/fast_io_format/async_print.h" data-line="440">async_print.h</a>).</div>
  <div class="throws"><strong>Ausnahmen:</strong> E/A-Fehler zur Laufzeit; Syntax- oder Aritätsfehler schlagen zur Compile-Zeit fehl.</div>
</div>
</div>

<h3 id="api-fmt-srp"><code>fmt::pprint</code> / <code>pprintf</code> und <code>fmt::rprint</code> / <code>rprintf</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <basic_fixed_string format_literal, typename dev_type, fast_io::positioned_coordinate pos_type, typename... Args>
inline constexpr fast_io::intfpos_t pprint(dev_type &&dev, pos_type pos, Args &&...arguments);
template <basic_fixed_string format_literal, typename dev_type, typename off_type, typename anchor_type, typename... Args>
    requires(fast_io::positioned_seekdir_anchor<off_type, anchor_type>)
inline constexpr fast_io::intfpos_t pprint(dev_type &&dev, off_type off, anchor_type sdir, Args &&...arguments);
// + wpprint, u8pprint, u16pprint, u32pprint, pprintf, wpprintf, u8pprintf, u16pprintf, u32pprintf

template <basic_fixed_string format_literal, typename reg_type, fast_io::region_coordinate pos_type, typename... Args>
inline constexpr std::size_t rprint(reg_type &&reg, pos_type pos, Args &&...arguments);
template <basic_fixed_string format_literal, typename reg_type, typename off_type, typename anchor_type, typename... Args>
    requires(fast_io::region_seekdir_anchor<off_type, anchor_type>)
inline constexpr std::size_t rprint(reg_type &&reg, off_type off, anchor_type sdir, Args &&...arguments);
// + wrprint, u8rprint, u16rprint, u32rprint, rprintf, wrprintf, u8rprintf, u16rprintf, u32rprintf
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::fmt</code>. Quelle: <a class="src" data-src="include/fast_io_format/print.h" data-line="690">fast_io_format/print.h</a> (Z. 690–908). Senkt Formatkomponenten auf <code>fast_io::io::pprint</code> bzw. <code>fast_io::io::rprint</code> ab.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>format_literal</td><td><code>basic_fixed_string</code></td><td>Compile-Zeit-Formatvorlage in der passenden Zeichenbreite.</td><td><code>%</code> und <code>{}</code> teilen identische Absenkung und Grenzprüfung.</td></tr>
      <tr><td>dev / reg</td><td><code>dev_type&amp;&amp;</code> / <code>reg_type&amp;&amp;</code></td><td>Positioniertes oder begrenztes Ausgabegerät.</td><td>Kombinierbar mit <code>mnp::async</code> und <code>mnp::tx::*</code>.</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> oder <code>(Off, Anchor)</code></td><td>Startkoordinate &amp; Anker (<code>beg</code>/<code>cur</code>/<code>end</code> auf <code>P</code>; nur <code>beg</code>/<code>end</code> auf <code>R</code>, <code>cur</code> abgelehnt).</td><td>Liefert den aufgelösten Endoffset zurück.</td></tr>
      <tr><td>arguments...</td><td><code>Args&amp;&amp;...</code></td><td>Werte für die Ersetzungsfelder.</td><td>Falsche Argumentanzahl wird zur Compile-Zeit abgelehnt.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>intfpos_t</code> (<code>pprint</code>/<code>pprintf</code>) bzw. <code>std::size_t</code> (<code>rprint</code>/<code>rprintf</code>), oder <code>async::task&lt;...&gt;</code> unter <code>mnp::async</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> Ungültige aufgelöste Koordinate, <code>R end(+n)</code>, Regionsüberlauf oder Schreibfehler.</div>
</div>
</div>

<h3 id="deleted-array-overloads">Gelöschte Laufzeit-Array-Überladungen (<code>= delete</code>)</h3>
<div class="callout warn">
  <p class="callout-title">Kein stiller Rückfall auf Laufzeit-Formatparsing</p>
  <p>In <a class="src" data-src="include/fast_io_format/print.h" data-line="917">fast_io_format/print.h</a> (Z. 917–1045) sind alle Formen, bei denen ein Zeichenarray als Funktionsargument übergeben wird (z. B. <code>fmt::print("x={}", x)</code>, <code>fmt::printf(out, "%d", x)</code>, <code>fmt::pprint(dev, off, "{}", x)</code>, <code>fmt::rprint(reg, off, "{}", x)</code> für alle 5 Zeichenbreiten), explizit mit <code>= delete</code> versehen. Übergeben Sie den Formatstring stets als Template-Argument: <code>fmt::print&lt;"x={}"&gt;(x)</code>.</p>
</div>

<h2 id="indicators">5. Orthogonale Kombination mit <code>mnp::async</code> und <code>mnp::parallel*</code></h2>
<p>Alle synchronen Überladungen von <code>io::print</code> / <code>pprint</code> / <code>rprint</code> fordern <code>!has_async_intent && !has_parallel_intent</code>. Indikator-Wrapper schalten das Ausführungsmodell ohne Umbenennung um:</p>
<ul>
  <li><strong><code>mnp::async(ep)</code></strong>: leitet an <a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2241">async/operations.h</a>, <a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="3859">positioned_region.h</a> oder <a class="src" data-src="include/fast_io_format/async_print.h" data-line="440">async_print.h</a> weiter und liefert <code>fast_io::async::task&lt;R&gt;</code> (siehe <a href="#/sync-async">Sync &amp; Async-Indikator</a>).</li>
  <li><strong><code>mnp::parallel(pool, ep)</code></strong>: verteilt Formatierungen via <code>mnp::parallel_range</code> / <code>mnp::parallel_records</code> mittels zweistufiger Präfixsummen-Platzierung auf den Pool (<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="11310">parallel/impl.h</a>, siehe <a href="#/parallel">Multithreading-Indikatoren</a>).</li>
  <li><strong><code>mnp::async</code> &times; <code>mnp::parallel</code></strong>: lagert die parallele Zweipass-Formatierung als Koroutinen-<code>task</code> auf den Pool aus (<a class="src" data-src="include/fast_io_hosted/async/parallel_coro.h" data-line="1754">parallel_coro.h</a>).</li>
</ul>

<h2 id="examples">6. Kompiliertes &amp; verifiziertes Beispiel</h2>
<p>Kompiliert und ausgeführt mit <code>g++ -std=c++26 -O2 -I include -pthread</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="print_verified.cc">
#include <array>
#include <cstdint>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_format/format.h>

int main()
{
    namespace io = fast_io::io;
    namespace mnp = fast_io::mnp;
    namespace fmt = fast_io::fmt;

    // 1. Stream (S): expliziter obuffer_view + Standard-stdout
    char sbuf[64]{};
    fast_io::obuffer_view ob{sbuf, sbuf + sizeof(sbuf)};
    io::println(ob, "stream:", mnp::hexupper(255u));
    io::print("S=", std::string_view{sbuf, static_cast<std::size_t>(ob.curr_ptr - ob.begin_ptr)});

    // 2. Cold-Path-Diagnoseausgabe (perrln)
    io::perrln("diag:code=", 0);

    // 3. Positioned (P) & Region (R) Ausgabe
    fast_io::native_file pfile{fast_io::io_temp};
    auto p_end = io::pprintln(pfile, 10, "P=", 42);
    std::array<char, 32> rbuf{};
    fast_io::oregion_view reg{rbuf.data(), rbuf.size()};
    auto r_end = io::rprint(reg, 4u, "R=", 99u);
    io::println("P_end=", p_end, " R_end=", r_end, " R_slice=", std::string_view{rbuf.data() + 4, r_end - 4});

    // 4. Compile-Zeit-Format-Frontend (Brace & printf + u8print)
    fmt::print<"fmt:{} hex={:#x}\n">("ok", 42);
    fmt::printf<"printf:%s=%04d\n">("id", 7);
    std::array<char8_t, 32> u8buf{};
    fast_io::u8obuffer_view u8ob{u8buf.data(), u8buf.data() + u8buf.size()};
    fmt::u8print<u8"u8:{}">(u8ob, 2026);
    io::println("u8_len=", static_cast<std::size_t>(u8ob.curr_ptr - u8ob.begin_ptr));

    // 5. Kompilierter Scatter-Plan (make_scatter_plan)
    constexpr auto plan = fast_io::make_scatter_plan<char>(
        mnp::scatter_literal<"plan[">, mnp::scatter_dynamic<0>, mnp::scatter_literal<"]\n">);
    char pbuf[32]{};
    fast_io::obuffer_view pob{pbuf, pbuf + sizeof(pbuf)};
    std::string_view dyn{"2026"};
    plan.print(pob, dyn);
    io::print(std::string_view{pbuf, static_cast<std::size_t>(pob.curr_ptr - pob.begin_ptr)});

    // 6. Async- & Parallel-Indikatoren
    std::array<char, 32> abuf{};
    fast_io::oregion_view areg{abuf.data(), abuf.size()};
    auto a_end = io::rprint(mnp::async(areg), 0u, "async=", 123).get();
    fast_io::parallel::work_stealing_pool pool{2u};
    std::array<std::uint_least32_t, 4> items{10u, 20u, 30u, 40u};
    std::array<char, 64> parbuf{};
    fast_io::oregion_view parreg{parbuf.data(), parbuf.size()};
    auto par_end = io::rprint(mnp::parallel(pool, parreg), 0u,
        mnp::parallel_range(items, 8u, [](auto &sink, std::uint_least32_t v) {
            io::print(sink, v, ",");
        }));
    io::println("async_end=", a_end, " async_slice=", std::string_view{abuf.data(), a_end});
    io::println("par_end=", par_end, " par_slice=", std::string_view{parbuf.data(), par_end});
}
</script>
<script type="text/x-code" data-lang="text" data-title="Beobachtete Ausgabe (stdout + stderr)">
S=stream:FF
diag:code=0
P_end=15 R_end=8 R_slice=R=99
fmt:ok hex=0x2a
printf:id=0007
u8_len=7
plan[2026]
async_end=9 async_slice=async=123
par_end=12 par_slice=10,20,30,40,
</script>
`
});
