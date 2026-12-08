FIO.page('de', 'to-concat', {
  title: 'to / inplace_to / concat',
  lead: 'Reine Wert-Morphismen (V_out* → V_in / V_str) ohne S/P/R-Endpunkt: Zielwerte mit io::to erzeugen, vorhandenen Speicher mit io::inplace_to überschreiben und Strings eindeutig mit concat_std sowie concat_fast_io (samt consteval-Frontend fast_io::fmt) materialisieren.',
  badges: [
    { kind: 'info', text: 'Wert-Morphismus V_out* → V_in' },
    { kind: 'ok', text: 'constexpr & exakte Kapazitätsplanung' }
  ],
  html: String.raw`
<div class="callout note"><strong>Sie nutzen fast_io in Ihrer Anwendung?</strong> Siehe Anwender-Leitfaden: <a href="#/tut-strings">Strings, Verkettung &amp; to</a></div>
<h2 id="overview">1. Reine Wert-Morphismen: <code>to</code> vs. <code>concat</code></h2>
<p>Im Gegensatz zu <code>print</code> und <code>scan</code> benötigen <code>to</code> und <code>concat</code> keinen Stream-, Positioned- oder Region-Endpunkt. Beide verknüpfen druckbare Quellen (<code>V_out(Char)</code>) direkt im Speicher mit Zielkonsumenten (<a class="src" data-src="include/fast_io_core_impl/to.h" data-line="1">to.h</a>, <a class="src" data-src="include/fast_io_core_impl/operations/semantic_composition.h" data-line="36">semantic_composition.h</a>):</p>
<ul>
  <li><strong><code>io::to&lt;T&gt;</code> &amp; <code>io::inplace_to</code></strong>: formatieren Quellfragmente in eine begrenzte Zeichenfolge und parsen das Ziel <code>T</code> gemäß dessen Scanner-Protokoll (z. B. Ganzzahl-Parsing, <code>mnp::hex_get</code> oder whitespace-begrenztes Token-Lesen für Strings).</li>
  <li><strong><code>fast_io::concat_std</code> &amp; <code>fast_io::concat_fast_io</code></strong>: materialisieren die <em>gesamte</em> formatierte Ausgabe (inklusive Leerzeichen und Zeilenumbrüchen) über <code>strlike</code>-Protokolle (<a class="src" data-src="include/fast_io_core_impl/concepts/strlike.h" data-line="101">strlike.h</a>) in <code>std::basic_string&lt;Char&gt;</code> bzw. <code>fast_io::basic_string&lt;Char&gt;</code>.</li>
</ul>

<div class="callout warn">
  <p class="callout-title">Wichtiger Unterschied: <code>io::to&lt;std::string&gt;</code> vs. <code>fast_io::concat_std</code></p>
  <p>Da <code>io::to&lt;std::string&gt;("port=", 8080, " ok=", true)</code> die erzeugten Zeichen durch den Standard-Scanner von <code>std::string</code> schickt, bricht das Scannen am ersten C-Leerzeichen ab und liefert nur <code>"port=8080"</code>! Für vollständige String-Verkettung mit Leerzeichen stets <code>fast_io::concat_std(...)</code> oder <code>fast_io::concat_fast_io(...)</code> verwenden (siehe Abschnitt 6).</p>
</div>

<h2 id="to-api">2. Wertkonstruktion &amp; In-Place-Konvertierung: <code>io::to</code> &amp; <code>io::inplace_to</code></h2>

<h3 id="api-to"><code>io::to</code>, <code>basic_to</code>, <code>wto</code>, <code>u8to</code>, <code>u16to</code>, <code>u32to</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type, typename T, typename... Args>
    requires(!annotated_operand<Args> && ...)
inline constexpr T basic_to(Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <typename T, typename... Args> [[nodiscard]] inline constexpr T to(Args &&...args);
template <typename T, typename... Args> [[nodiscard]] inline constexpr T wto(Args &&...args);
template <typename T, typename... Args> [[nodiscard]] inline constexpr T u8to(Args &&...args);
template <typename T, typename... Args> [[nodiscard]] inline constexpr T u16to(Args &&...args);
template <typename T, typename... Args> [[nodiscard]] inline constexpr T u32to(Args &&...args);
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::io</code> (re-exportiert in <code>fast_io</code>). Quelle: <a class="src" data-src="include/fast_io_core_impl/to.h" data-line="2837">to.h</a> (Z. 2837–2912) und Modul <a class="src" data-src="share/fast_io/fast_io_inc/io.inc" data-line="16">io.inc</a>. Vollständig <code>constexpr</code>-fähig.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>char_type</td><td><code>std::integral</code></td><td>Zeichendomäne bei <code>basic_to</code>; bei Präfixvarianten fest: <code>to</code>=<code>char</code>, <code>wto</code>=<code>wchar_t</code>, <code>u8to</code>=<code>char8_t</code>, <code>u16to</code>=<code>char16_t</code>, <code>u32to</code>=<code>char32_t</code>.</td><td>Kein Standardwert bei <code>basic_to</code>.</td></tr>
      <tr><td>T</td><td><code>convertible_to&lt;char_type, T, Args...&gt;</code></td><td>Zu konstruierender Zieltyp. Leeres <code>args...</code> ruft <code>T()</code> auf.</td><td>Skalare werden vor dem Scannen wertinitialisiert.</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>Null oder mehr druckbare Werte/Manipulatoren (<code>mnp::left</code>, <code>mnp::hex</code>, <code>pack</code>/<code>cond</code>/<code>io_null</code>). Verbotene Rohargumente lösen <code>static_assert</code> aus.</td><td>Logisch von links nach rechts als <em>S<sub>1</sub> &middot; &hellip; &middot; S<sub>k</sub></em> verkettet mit terminalem EOF.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Neu erzeugtes <code>T</code> (<code>[[nodiscard]]</code> auf <code>to</code>/<code>wto</code>/<code>u8to</code>/<code>u16to</code>/<code>u32to</code>).</div>
  <div class="throws"><strong>Ausnahmen:</strong> Wirft <code>fast_io::error</code> (<code>parse_code::end_of_file</code> / <code>invalid</code> / <code>overflow</code>) bzw. <code>std::parse_errc</code> bei Scan-Fehlern.</div>
</div>
</div>

<h3 id="api-inplace-to"><code>io::inplace_to</code>, <code>basic_inplace_to</code>, <code>winplace_to</code>, <code>u8inplace_to</code>, <code>u16inplace_to</code>, <code>u32inplace_to</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type, typename T, typename... Args>
    requires(!annotated_operand<T>) && (!annotated_operand<Args> && ...)
inline constexpr void basic_inplace_to(T &&t, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <typename T, typename... Args> inline constexpr void inplace_to(T &&t, Args &&...args);
template <typename T, typename... Args> inline constexpr void winplace_to(T &&t, Args &&...args);
template <typename T, typename... Args> inline constexpr void u8inplace_to(T &&t, Args &&...args);
template <typename T, typename... Args> inline constexpr void u16inplace_to(T &&t, Args &&...args);
template <typename T, typename... Args> inline constexpr void u32inplace_to(T &&t, Args &&...args);
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::io</code>. Quelle: <a class="src" data-src="include/fast_io_core_impl/to.h" data-line="2559">to.h</a> (Z. 2559–2633). Parst formatierte Argumente in ein vorhandenes Scanziel (z. B. Kapazitätswiederverwendung bei Strings oder via <code>mnp::hex_get(x)</code>).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>char_type</td><td><code>std::integral</code></td><td>Zeichenbreite bei <code>basic_inplace_to</code>; Präfixe legen <code>char</code>/<code>w</code>/<code>u8</code>/<code>u16</code>/<code>u32</code> fest.</td><td>Alle Quellargumente müssen darin druckbar sein.</td></tr>
      <tr><td>t</td><td><code>T&amp;&amp;</code></td><td>Bestehendes veränderliches Scanziel (<code>std::string&amp;</code>, <code>int&amp;</code>) oder Rvalue-Proxy (<code>mnp::hex_get(x)</code>, <code>mnp::scan_pack(...)</code>).</td><td>Überschreibt den bisherigen Zielinhalt (kein Anhängen).</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>Druckbare Werte/Manipulatoren als Eingabe für das Scannen von <code>t</code>.</td><td>Nachweislich whitespace-freie Quellen aktivieren einen Single-Pass-Fastpath für Stringziele.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>void</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> Wirft bei Scan- oder Allokationsfehlern.</div>
</div>
</div>

<h2 id="concat-api">3. String-Materialisierung: <code>concat_std</code> &amp; <code>concat_fast_io</code></h2>

<h3 id="api-concat-std"><code>fast_io::concat_std</code> (<code>w</code> / <code>u8</code> / <code>u16</code> / <code>u32</code> &amp; <code>concatln_std</code>)</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename... Args> [[nodiscard]] inline constexpr auto concat_std(Args &&...args);
template <typename... Args> [[nodiscard]] inline constexpr auto wconcat_std(Args &&...args);
template <typename... Args> [[nodiscard]] inline constexpr auto u8concat_std(Args &&...args);
template <typename... Args> [[nodiscard]] inline constexpr auto u16concat_std(Args &&...args);
template <typename... Args> [[nodiscard]] inline constexpr auto u32concat_std(Args &&...args);

// Varianten mit abschließendem '\n':
template <typename... Args> [[nodiscard]] inline constexpr auto concatln_std(Args &&...args);
// + wconcatln_std, u8concatln_std, u16concatln_std, u32concatln_std
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io</code>. Quelle: <a class="src" data-src="include/fast_io_unit/string_impl/concat_std.h" data-line="12">string_impl/concat_std.h</a> (Z. 12–158). Materialisiert alle formatierten Argumente in <code>std::basic_string&lt;Char&gt;</code> (<code>std::string</code>, <code>std::wstring</code>, <code>std::u8string</code>, <code>std::u16string</code>, <code>std::u32string</code>).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>Null oder mehr druckbare Werte/Manipulatoren in der gewählten Zeichenbreite.</td><td>Berechnet die Kapazität vorab und schreibt via <code>strlike</code> direkt in SSO-/Heap-Puffer.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>std::basic_string&lt;Char&gt;</code> mit der kompletten formatierten Zeichenfolge (C++20 <code>constexpr</code>).</div>
  <div class="throws"><strong>Ausnahmen:</strong> Allokator- oder CPO-Fehler (<code>throws(...)</code> unter Herbceptions).</div>
</div>
</div>

<h3 id="api-concat-fast-io"><code>fast_io::concat_fast_io</code>, <code>basic_concat_fast_io</code> &amp; <code>tlc</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type, typename... Args>
constexpr inline auto basic_concat_fast_io(Args &&...args);

template <typename... Args> constexpr inline auto concat_fast_io(Args &&...args);
template <typename... Args> constexpr inline auto wconcat_fast_io(Args &&...args);
template <typename... Args> constexpr inline auto u8concat_fast_io(Args &&...args);
template <typename... Args> constexpr inline auto u16concat_fast_io(Args &&...args);
template <typename... Args> constexpr inline auto u32concat_fast_io(Args &&...args);
// + concatln_fast_io, wconcatln_fast_io, u8concatln_fast_io, u16concatln_fast_io, u32concatln_fast_io
// + fast_io::tlc::{basic_concat_fast_io_tlc, concat_fast_io_tlc, ...}
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io</code> (sowie <code>fast_io::tlc</code> für Thread-Local-Allokatoren). Header: <code>&lt;fast_io_dsal/string.h&gt;</code> (<a class="src" data-src="include/fast_io_dsal/string.h" data-line="78">fast_io_dsal/string.h</a>, Z. 78–256).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>char_type</td><td><code>std::integral</code></td><td>Ziel-Code-Unit bei <code>basic_concat_fast_io</code> / <code>basic_concat_fast_io_tlc</code>.</td><td>Durch <code>w</code>/<code>u8</code>/<code>u16</code>/<code>u32</code> bei den Komfortfunktionen festgelegt.</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>Druckbare Werte/Manipulatoren in <code>char_type</code>.</td><td>Zieht <code>&lt;string&gt;</code> nicht hinein und nutzt die direkten Put-Bereiche von <code>fast_io::basic_string</code> ohne <code>std::string</code>-Nullinitialisierung.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>fast_io::basic_string&lt;Char&gt;</code> (<code>fast_io::string</code> / <code>wstring</code> / <code>u8string</code> / <code>u16string</code> / <code>u32string</code>) bzw. <code>fast_io::tlc::basic_string&lt;Char&gt;</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> Allokator- oder Formatierungsfehler.</div>
</div>
</div>

<h3 id="deprecated-concat">Warum <code>fast_io::concat</code> als <code>[[deprecated]]</code> markiert ist</h3>
<div class="callout warn">
  <p class="callout-title">Veraltet: Stets <code>concat_std</code> oder <code>concat_fast_io</code> nutzen</p>
  <p>In <a class="src" data-src="include/fast_io_unit/string_impl/concat.h" data-line="7">string_impl/concat.h</a> (Z. 7–158) sind <code>fast_io::concat</code>, <code>wconcat</code>, <code>u8concat</code>, <code>u16concat</code>, <code>u32concat</code> und <code>*concatln</code> mit <code>[[deprecated("use ::fast_io::concat_std instead")]]</code> versehen. Die explizite Trennung zwischen <code>std::basic_string</code> (<code>concat_std</code>) und DSAL <code>fast_io::basic_string</code> (<code>concat_fast_io</code>) verhindert Container-Mehrdeutigkeiten und schützt Freestanding- oder reine DSAL-Builds vor unbeabsichtigten <code>&lt;string&gt;</code>-Abhängigkeiten.</p>
</div>

<h2 id="fmt-to-concat">4. Compile-Zeit-Format-Frontend (<code>fast_io::fmt</code>)</h2>
<p>Header: <code>&lt;fast_io_format/format.h&gt;</code> (oder gezielt <code>&lt;fast_io_format/to.h&gt;</code>, <code>&lt;fast_io_format/concat_std.h&gt;</code>, <code>&lt;fast_io_format/concat_fast_io.h&gt;</code>).</p>

<h3 id="api-fmt-to"><code>fmt::to</code>, <code>fmt::printf_to</code> und <code>fmt::inplace_to</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Beide Template-Argument-Reihenfolgen unterstützt:
template <basic_fixed_string format_literal, typename result_type, typename... Args>
[[nodiscard]] inline constexpr result_type to(Args &&...arguments);

template <typename result_type, basic_fixed_string format_literal, typename... Args>
[[nodiscard]] inline constexpr result_type to(Args &&...arguments);
// + wto, u8to, u16to, u32to; sowie printf_to, wprintf_to, u8printf_to, u16printf_to, u32printf_to

template <basic_fixed_string format_literal, typename target_type, typename... Args>
inline constexpr void inplace_to(target_type &&target, Args &&...arguments);
// + winplace_to, u8inplace_to, u16inplace_to, u32inplace_to, inplace_printf_to
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::fmt</code>. Quellen: <a class="src" data-src="include/fast_io_format/to.h" data-line="22">fast_io_format/to.h</a> (Z. 22–248) und <a class="src" data-src="include/fast_io_format/async_to.h" data-line="44">async_to.h</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>format_literal</td><td><code>basic_fixed_string</code> (NTTP)</td><td>Compile-Zeit-Formatvorlage (<code>{}</code> oder <code>%</code>) passend zum Breitenpräfix.</td><td>Sowohl <code>fmt::to&lt;"{}", int&gt;(v)</code> als auch <code>fmt::to&lt;int, "{}"&gt;(v)</code> sind gültig.</td></tr>
      <tr><td>result_type / target</td><td><code>convertible_to</code> / scannable</td><td>Zu erzeugender Rückgabetyp oder bestehendes veränderliches Ziel.</td><td>Unterstützt <code>mnp::async</code> über <code>async_to.h</code>.</td></tr>
      <tr><td>arguments...</td><td><code>Args&amp;&amp;...</code></td><td>Werte für die Formatfelder.</td><td>Compile-Zeit-Prüfung auf Arität und Druckbarkeit.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>result_type</code> (<code>fmt::to</code>/<code>printf_to</code>) bzw. <code>void</code> (<code>fmt::inplace_to</code>); <code>async::task&lt;...&gt;</code> bei <code>mnp::async</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> Reicht Scan-/Allokationsfehler weiter; Syntaxfehler scheitern zur Compile-Zeit.</div>
</div>
</div>

<h3 id="api-fmt-concat"><code>fmt::concat_std</code>, <code>fmt::concat_fast_io</code> &amp; gelöschte Laufzeit-Arrays</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <basic_fixed_string format_literal, typename... Args>
[[nodiscard]] inline constexpr auto concat_std(Args &&...arguments);
// + wconcat_std, u8concat_std, u16concat_std, u32concat_std
// + concatf_std, wconcatf_std, u8concatf_std, u16concatf_std, u32concatf_std

template <basic_fixed_string format_literal, typename... Args>
[[nodiscard]] inline constexpr auto concat_fast_io(Args &&...arguments);
// + wconcat_fast_io, u8concat_fast_io, u16concat_fast_io, u32concat_fast_io
// + concatf_fast_io, wconcatf_fast_io, u8concatf_fast_io, u16concatf_fast_io, u32concatf_fast_io
</script>
<div class="api-body">
  <p>Namensraum: <code>fast_io::fmt</code>. Quellen: <a class="src" data-src="include/fast_io_format/concat_std.h" data-line="32">concat_std.h</a> (Z. 32–134) und <a class="src" data-src="include/fast_io_format/concat_fast_io.h" data-line="44">concat_fast_io.h</a> (Z. 44–144). Alle Laufzeit-Array-Aufrufe wie <code>fmt::concat_std("...", x)</code>, <code>fmt::concat_fast_io("...", x)</code> und <code>fmt::inplace_to("...", x)</code> sind explizit <code>= delete</code>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>format_literal</td><td><code>basic_fixed_string</code> (NTTP)</td><td>Compile-Zeit-Formatstring in passender Zeichenbreite.</td><td>Laufzeit-Zeichenarrays als Funktionsargument sind <code>= delete</code>.</td></tr>
      <tr><td>arguments...</td><td><code>Args&amp;&amp;...</code></td><td>Werte für die abgesenkten Concat-Komponenten.</td><td>Materialisierung direkt durch die IO-Concat-Engine ohne Laufzeit-Parser.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>std::basic_string&lt;Char&gt;</code> bei <code>fmt::concat*_std</code>; <code>fast_io::basic_string&lt;Char&gt;</code> bei <code>fmt::concat*_fast_io</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> Allokator- oder Formatierungsfehler.</div>
</div>
</div>

<h2 id="bounded-strlike">5. Internes Modell: <code>strlike</code>, <code>bounded_to_scannable</code> &amp; Größenschranken</h2>
<ul>
  <li><strong><code>strlike&lt;Char, T&gt;</code></strong> (<a class="src" data-src="include/fast_io_core_impl/concepts/strlike.h" data-line="101">strlike.h</a>): macht jede eigene Stringklasse per <code>strlike_construct_define</code> oder Cursor-Hooks (<code>strlike_begin</code>/<code>curr</code>/<code>end</code>/<code>set_curr</code>/<code>reserve</code> bzw. <code>runtime_buffer_strlike</code> für <code>std::string</code>) direkt zum <code>concat</code>-Ziel.</li>
  <li><strong><code>bounded_to_scannable&lt;Char, T, Max&gt;</code></strong> (<a class="src" data-src="include/fast_io_core_impl/concepts/to.h" data-line="63">concepts/to.h</a>): beweisen alle Quellfragmente eine statische Gesamtschranke &Sigma; <em>B<sub>i</sub></em>, reicht <code>to</code> diese über <code>to_scan_bounded_define</code> weiter, um redundante Überlaufprüfungen pro Ziffer einzusparen.</li>
</ul>

<h2 id="examples">6. Kompilierte &amp; verifizierte Beispiele</h2>
<p>Siehe auch <a class="src" data-src="examples/0023.to/to.cc" data-line="1">examples/0023.to/to.cc</a> und <a class="src" data-src="examples/0031.concat/concat.cc" data-line="1">examples/0031.concat/concat.cc</a>. Kompilierter Testlauf mit <code>g++ -std=c++26 -O2 -I include -pthread</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="to_concat_verified.cc">
#include <cstdint>
#include <string>
#include <fast_io.h>
#include <fast_io_dsal/string.h>
#include <fast_io_format/format.h>

int main()
{
    namespace io = fast_io::io;
    namespace mnp = fast_io::mnp;
    namespace fmt = fast_io::fmt;

    // 1. io::to<T> & constexpr-Auswertung (std::string stoppt an Whitespace!)
    constexpr auto parsed = io::to<std::uint_least64_t>("   429", mnp::left(0, 4, '0'));
    auto s_token = io::to<std::string>("port=", 8080, " ok=", true); // Whitespace-begrenztes Token: "port=8080"
    auto w_to = io::wto<std::wstring>(L"w=", 123);
    auto u8_to = io::u8to<std::uint_least32_t>(u8"9876");

    // 2. io::inplace_to (Wiederverwendung des Ziels + hex_get)
    int hex_i{};
    io::inplace_to(mnp::hex_get(hex_i), mnp::hex(0x2a)); // formatiert "2a", parst Hex -> 42
    std::string target_s{"old"};
    io::inplace_to(target_s, "val=", 42);

    // 3. concat_std & concat_fast_io (vollständige Verkettung über alle Breiten)
    std::string c_std = fast_io::concat_std("port=", 8080, " hex=", mnp::hexupper(255u));
    fast_io::string c_fio = fast_io::concat_fast_io("dsal:", 3.5, " ", mnp::boolalpha(true));
    fast_io::u8string c_u8 = fast_io::u8concat_fast_io(u8"u8=", 2026);
    fast_io::basic_string<char> c_basic = fast_io::basic_concat_fast_io<char>("basic:", 99);

    // 4. fast_io::fmt::{to, inplace_to, concat_std, concat_fast_io}
    auto fmt_i = fmt::to<int, "{}0">(42);
    std::string fmt_in{"old"};
    fmt::inplace_to<"new:{}">(fmt_in, 77);
    auto fmt_cstd = fmt::concat_std<"fmt_std[{}, {:#x}]">("ok", 42);
    auto fmt_cfio = fmt::concat_fast_io<"fmt_fio[{:04d}]">(7);

    io::println("constexpr_to=", parsed);
    io::println("s_token=", s_token, " u8_to=", u8_to, " w_to_size=", w_to.size());
    io::println("hex_i=", hex_i, " target_s=", target_s);
    io::println("c_std=", c_std);
    io::println("c_fio=", c_fio);
    io::println("u8_len=", c_u8.size(), " c_basic=", c_basic);
    io::println("fmt_i=", fmt_i, " fmt_in=", fmt_in);
    io::println("fmt_cstd=", fmt_cstd);
    io::println("fmt_cfio=", fmt_cfio);
}
</script>
<script type="text/x-code" data-lang="text" data-title="Beobachtete Ausgabe">
constexpr_to=4290000
s_token=port=8080 u8_to=9876 w_to_size=5
hex_i=42 target_s=val=42
c_std=port=8080 hex=FF
c_fio=dsal:3.5 true
u8_len=7 c_basic=basic:99
fmt_i=420 fmt_in=new:77
fmt_cstd=fmt_std[ok, 0x2a]
fmt_cfio=fmt_fio[0007]
</script>
`
});
