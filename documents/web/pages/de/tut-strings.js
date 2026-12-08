FIO.page('de', 'tut-strings', {
  title: 'Strings, Verkettung & to',
  lead: 'Erstellen Sie std::string- und fast_io::string-Werte direkt mit concat_std und concat_fast_io, wandeln Sie Zahlen und Texte mit io::to<T> sowie Wide/UTF-Varianten um und nutzen Sie vorhandene Puffer ohne Heap-Allokationslast über io::inplace_to.',
  badges: [
    { text: 'Benutzerhandbuch', kind: 'ok' },
    { text: 'Interaktive Spielwiese', kind: 'info' }
  ],
  html: String.raw`
<h2 id="concat-vs-to">1. Ganze Strings bauen vs. Werte parsen (<code>concat_std</code> vs. <code>io::to</code>)</h2>
<p>Wenn Sie Zahlen und Textbausteine im Speicher zusammenführen, unterscheiden sich zwei Aufgaben grundlegend:</p>
<ul>
  <li><strong>Ganzen Text samt Leerzeichen und Zeilenumbrüchen zusammensetzen?</strong> Nutzen Sie <code>fast_io::concat_std(...)</code> (für <code>std::string</code>) oder <code>fast_io::concat_fast_io(...)</code> (für <code>fast_io::string</code>).</li>
  <li><strong>Formatierte Teile in eine Zahl, Hex-Zahl oder ein durch Leerraum begrenztes Wort umwandeln?</strong> Nutzen Sie <code>fast_io::io::to&lt;T&gt;(...)</code> (oder <code>io::inplace_to</code> zur Wiederverwendung eines bestehenden Ziels).</li>
</ul>

<div class="callout warn">
  <p class="callout-title">Wichtige Falle: io::to&lt;std::string&gt; stoppt am Leerzeichen (und veraltetes fast_io::concat meiden)</p>
  <p><code>io::to&lt;std::string&gt;("user=", "alice", " score=", 99)</code> formatiert die Argumente und parst dann ein <code>std::string</code>-Token — es stoppt am Leerzeichen und liefert nur <code>"user=alice"</code>! Für vollständige Zeichenketten immer <code>fast_io::concat_std(...)</code> oder <code>fast_io::concat_fast_io(...)</code> verwenden. Das ältere <code>fast_io::concat(...)</code> ist veraltet und sollte nicht mehr verwendet werden.</p>
</div>

<h2 id="concat-std-fast-io">2. Strings verketten: <code>concat_std</code>, <code>concatln_std</code> &amp; <code>concat_fast_io</code></h2>
<p>Binden Sie <code>&lt;string&gt;</code> vor <code>&lt;fast_io.h&gt;</code> ein, um <code>fast_io::concat_std</code> freizuschalten (oder <code>&lt;fast_io_dsal/string.h&gt;</code> für <code>fast_io::concat_fast_io</code>). Beide berechnen die benötigte Größe vorab und vermeiden wiederholte Reallokationen:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// std::basic_string<Char> erzeugen (<string> vor <fast_io.h>):
auto fast_io::concat_std(Args &&...args);     // std::string
auto fast_io::wconcat_std(Args &&...args);    // std::wstring
auto fast_io::u8concat_std(Args &&...args);   // std::u8string
auto fast_io::u16concat_std(Args &&...args);  // std::u16string
auto fast_io::u32concat_std(Args &&...args);  // std::u32string
// Mit abschließendem '\n': concatln_std, wconcatln_std, u8concatln_std, u16concatln_std, u32concatln_std

// fast_io::basic_string<Char> erzeugen (<fast_io_dsal/string.h>):
template <typename Char, typename... Args>
auto fast_io::basic_concat_fast_io(Args &&...args);
auto fast_io::concat_fast_io(Args &&...args); // + w/u8/u16/u32 sowie concatln_fast_io

// Compilezeit-Formatstring-Variante (<fast_io_format/format.h>):
template <basic_fixed_string Fmt, typename... Args>
auto fast_io::fmt::concat_std(Args &&...arguments);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>Char</code></td><td>Zeichentyp</td><td>Ziel-Code-Unit-Typ bei <code>basic_concat_fast_io&lt;Char&gt;</code> (<code>char</code>, <code>wchar_t</code>, <code>char8_t</code>, <code>char16_t</code>, <code>char32_t</code>).</td><td>Bei den Präfix-Varianten <code>w</code>/<code>u8</code>/<code>u16</code>/<code>u32</code> fest vorgegeben.</td></tr>
      <tr><td><code>Fmt</code></td><td>Compilezeit-Format-Literal</td><td>Template-String-Literal mit <code>{}</code> bzw. <code>{:spec}</code> bei <code>fmt::concat_std&lt;Fmt&gt;</code> (oder <code>%</code> bei <code>fmt::concatf_std&lt;Fmt&gt;</code>).</td><td>Laufzeit-String-Arrays sind zur Compilezeit gelöscht.</td></tr>
      <tr><td><code>args...</code> / <code>arguments...</code></td><td>Druckbare Werte</td><td>Null oder mehr Werte, Strings oder <code>mnp::*</code>-Formatierer passend zur Zeichenbreite.</td><td>Bewahrt alle Leerzeichen, Tabs und Zeilenumbrüche; <code>concatln_*</code> hängt <code>'\n'</code> an.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Fertiger <code>std::basic_string&lt;Char&gt;</code> (<code>*_std</code>) bzw. <code>fast_io::basic_string&lt;Char&gt;</code> (<code>*_fast_io</code>); auch in <code>constexpr</code> nutzbar.</div>
  <div class="throws"><strong>Wirft:</strong> Allokator- oder Formatierungsfehler, falls Speicherbeschaffung fehlschlägt.</div>
</div>
</div>

<h2 id="to-conversion">3. Werte konvertieren: <code>io::to&lt;T&gt;</code> &amp; Wide/UTF-Varianten</h2>
<p><code>fast_io::io::to&lt;T&gt;(args...)</code> formatiert seine Argumente und parst das Ergebnis unmittelbar als Zieltyp <code>T</code> — sowohl zur Laufzeit als auch in <code>constexpr</code>-Ausdrücken:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename Char, typename T, typename... Args>
constexpr T fast_io::io::basic_to(Args &&...args);

template <typename T, typename... Args> constexpr T fast_io::io::to(Args &&...args);    // char
template <typename T, typename... Args> constexpr T fast_io::io::wto(Args &&...args);   // wchar_t
template <typename T, typename... Args> constexpr T fast_io::io::u8to(Args &&...args);  // char8_t
template <typename T, typename... Args> constexpr T fast_io::io::u16to(Args &&...args); // char16_t
template <typename T, typename... Args> constexpr T fast_io::io::u32to(Args &&...args); // char32_t
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>Char</code></td><td>Zwischen-Zeichentyp</td><td>Zeichenkodierung zwischen Formatierung und Parsen bei <code>basic_to</code>.</td><td>Festgelegt durch <code>to</code> (<code>char</code>), <code>wto</code> (<code>wchar_t</code>), <code>u8to</code> (<code>char8_t</code>), <code>u16to</code> und <code>u32to</code>.</td></tr>
      <tr><td><code>T</code></td><td>Ziel-Werttyp</td><td>Zu erzeugender und zu parsender Typ (z. B. <code>int</code>, <code>std::uint64_t</code>, <code>double</code> oder Token-<code>std::string</code>).</td><td>Leeres <code>args...</code> liefert standardkonstruiertes <code>T{}</code>.</td></tr>
      <tr><td><code>args...</code></td><td>Druckbare Eingaben</td><td>Strings, Zahlen oder <code>mnp::*</code>-Formatierer, die von links nach rechts zusammengesetzt werden.</td><td>In <code>constexpr</code>-Variablen und <code>static_assert</code> nutzbar.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Neu erzeugter Wert vom Typ <code>T</code> (mit <code>[[nodiscard]]</code>).</div>
  <div class="throws"><strong>Wirft:</strong> <code>fast_io::error</code> passend zu <code>parse_code::end_of_file</code>, <code>invalid</code> oder <code>overflow</code> bei ungültigem Format.</div>
</div>
</div>

<h2 id="inplace-to">4. Bestehende Puffer ohne Heap-Last wiederverwenden: <code>io::inplace_to</code></h2>
<p>In engen Schleifen verursacht jeder neu angelegte <code>std::string</code> unnötige Heap-Allokationen. <code>fast_io::io::inplace_to(target, args...)</code> überschreibt ein bestehendes Objekt an Ort und Stelle — behält also reservierte String-Kapazität bei — und funktioniert auch mit Scan-Helfern wie <code>mnp::hex_get(x)</code> oder <code>mnp::whole_get(str)</code>:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename Char, typename Target, typename... Args>
constexpr void fast_io::io::basic_inplace_to(Target &&target, Args &&...args);

template <typename Target, typename... Args> constexpr void fast_io::io::inplace_to(Target &&target, Args &&...args);
// Wide/UTF-Varianten: winplace_to, u8inplace_to, u16inplace_to, u32inplace_to
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>Char</code></td><td>Zwischen-Zeichentyp</td><td>Verwendeter Code-Unit-Typ bei <code>basic_inplace_to</code>.</td><td>Durch <code>inplace_to</code> (<code>char</code>) sowie <code>w</code>/<code>u8</code>/<code>u16</code>/<code>u32</code>-Präfixe vorgegeben.</td></tr>
      <tr><td><code>target</code></td><td>Bestehendes Ziel oder Proxy</td><td>Vorhandene Variable (z. B. vorallokierter <code>std::string&amp;</code>, <code>int&amp;</code>) oder Helfer (<code>mnp::hex_get(x)</code>, <code>mnp::whole_get(s)</code>).</td><td>Ersetzt den bisherigen Inhalt statt anzuhängen und nutzt bestehende Pufferkapazität wieder.</td></tr>
      <tr><td><code>args...</code></td><td>Druckbare Quellwerte</td><td>Werte oder Formatierer, die in <code>target</code> umgewandelt werden.</td><td>Leerzeichenfreie Eingaben in <code>std::string</code> schreiben direkt in einem Durchlauf.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>void</code>.</div>
  <div class="throws"><strong>Wirft:</strong> <code>fast_io::error</code> bei Parse-Fehlern oder Allokator-Ausnahmen beim Vergrößern von <code>target</code>.</div>
</div>
</div>

<h2 id="interactive-to">5. Interaktive String- &amp; Konvertierungs-Spielwiese</h2>
<p>Fügen Sie unten Leerzeichen hinzu und schalten Sie zwischen <code>io::to&lt;std::string&gt;</code> und <code>concat_std</code> um, um den Unterschied live zu beobachten:</p>
<div class="fio-widget" data-widget="playground" data-config='{"preset":"to-string"}'></div>

<h2 id="compiled-example">6. Kompiliertes &amp; verifiziertes String- &amp; Konvertierungsbeispiel</h2>
<p>Übersetzt und ausgeführt mit <code>g++ -std=c++26 -O2 -Wall -Wextra -I include -pthread</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_strings_demo.cc">
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_dsal/string.h>
#include <fast_io_format/format.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

int main()
{
	// 1. concat_std vs io::to<std::string>
	std::string full_str = fast_io::concat_std("user=", "alice", " score=", 99, " ok=", mnp::boolalpha(true));
	std::string token_only = io::to<std::string>("user=", "alice", " score=", 99);
	io::println("concat_std=[", full_str, "]");
	io::println("to<string>=[", token_only, "]");

	// 2. DSAL concat_fast_io + constexpr io::to + Wide/UTF-Varianten
	fast_io::string fast_s = fast_io::concat_fast_io("id=", mnp::hex0x(42));
	constexpr auto compiled_num = io::to<std::uint_least64_t>("  42", mnp::left(0, 3, '0'));
	auto u8_num = io::u8to<std::uint_least32_t>(u8"2026");
	auto w_str = io::wto<std::wstring>(L"wide_token rest");
	auto u16_num = io::u16to<int>(u"-15");
	auto u32_num = io::u32to<unsigned>(U"900");
	io::println("concat_fast_io=[", fast_s, "] constexpr_to=", compiled_num,
				" u8to=", u8_num, " wto_len=", w_str.size(), " u16to=", u16_num, " u32to=", u32_num);

	// 3. inplace_to nutzt denselben String-Puffer erneut
	std::string reuse;
	reuse.reserve(64);
	for (int i{1}; i <= 3; ++i)
	{
		io::inplace_to(reuse, "row_", i);
		io::println("reused=", reuse);
	}
	int hex_parsed{};
	io::inplace_to(mnp::hex_get(hex_parsed), mnp::hex(0x1f4));
	io::println("inplace_hex=", hex_parsed);

	// 4. fmt::concat_std
	auto formatted = fast_io::fmt::concat_std<"item={} hex={:#X}">("core", 255);
	io::println("fmt::concat_std=[", formatted, "]");
}
</script>
<script type="text/x-code" data-lang="text" data-title="Beobachtete Ausgabe">
concat_std=[user=alice score=99 ok=true]
to<string>=[user=alice]
concat_fast_io=[id=0x2a] constexpr_to=42000 u8to=2026 wto_len=10 u16to=-15 u32to=900
reused=row_1
reused=row_2
reused=row_3
inplace_hex=500
fmt::concat_std=[item=core hex=0XFF]
</script>

<div class="callout note">
  <p class="callout-title">Wie funktioniert das intern?</p>
  <p>Lesen Sie als Nächstes im Benutzerhandbuch <a href="#/tut-files">Dateien öffnen &amp; verwalten</a> oder <a href="#/tut-positioned">Positionierter Zugriff &amp; Anker</a>. Wie <code>concat_std</code> vorab die genaue Länge ermittelt und warum <code>io::to</code> in <code>constexpr</code> funktioniert, erläutert <a href="#/to-concat">To / Concat Längenberechnung &amp; Inplace</a>.</p>
</div>
`
});
