FIO.page('de', 'tut-input', {
  title: 'Eingabe mit io::scan',
  lead: 'Lesen Sie Ganzzahlen, Gleitkommazahlen, Wörter, ganze Zeilen, komplette Ströme und beliebige Zahlenbasen mit io::scan, fangen Sie fast_io::error ab oder parsen Sie nicht-werfend mit io::parse_by_scan.',
  badges: [
    { text: 'Benutzerhandbuch', kind: 'ok' },
    { text: 'Typsicheres Parsen', kind: 'info' }
  ],
  html: String.raw`
<h2 id="stream-scan">1. Felder einlesen mit <code>io::scan</code></h2>
<p><code>fast_io::io::scan</code> liest Werte der Reihe nach aus einem expliziten Eingabestrom (wie <code>ibuf_file</code>, <code>ibuffer_view</code>, <code>fast_io::in()</code> oder <code>fast_io::c_stdin()</code>) — oder von der Standardeingabe, wenn das erste Argument entfällt. Führender Leerraum wird vor jedem Feld übersprungen; ein normales <code>std::string</code>-Ziel endet am nächsten Leerzeichen.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::io::scan(Targets &&...targets);
void fast_io::io::scan(InStream &&in, Targets &&...targets);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>in</code></td><td>Eingabestrom / Datei</td><td>Optionales erstes Argument: <code>ibuf_file</code>, <code>ibuffer_view</code>, <code>native_file</code>, <code>fast_io::in()</code> oder <code>fast_io::c_stdin()</code>.</td><td><code>fast_io::in()</code> liest ungepuffert vom nativen Stdin; ohne Angabe gilt <code>c_stdin()</code>.</td></tr>
      <tr><td><code>targets...</code></td><td>Veränderbare Variablen oder Helfer</td><td>Lvalue-Variablen (<code>int</code>, <code>double</code>, <code>std::string</code>) oder Scan-Helfer (<code>mnp::line_get(s)</code>, <code>mnp::whole_get(s)</code>, <code>mnp::hex_get(x)</code>).</td><td>Felder werden von links nach rechts befüllt; schlägt ein späteres Feld fehl, behalten frühere ihren Wert.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Synchron <code>void</code>. Anders als bei <code>scanf</code> bleiben Fehler niemals unbemerkt.</div>
  <div class="throws"><strong>Wirft:</strong> <code>fast_io::error</code> passend zu <code>parse_code::end_of_file</code>, <code>invalid</code> oder <code>overflow</code>.</div>
</div>
</div>

<h2 id="lines-and-whole">2. Ganze Zeilen &amp; komplette Ströme lesen (<code>mnp::line_get</code>, <code>mnp::whole_get</code>)</h2>
<p>Da ein gewöhnlicher <code>std::string</code> bei jedem Leerzeichen stoppt, binden Sie <code>&lt;string&gt;</code> vor <code>&lt;fast_io.h&gt;</code> ein und nutzen <code>mnp::line_get(str)</code> für eine komplette Zeile oder <code>mnp::whole_get(str)</code> für den gesamten verbleibenden Eingabetext bis EOF:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto fast_io::mnp::line_get(std::basic_string<Char, Traits, Alloc> &line_str) noexcept;
auto fast_io::mnp::whole_get(std::basic_string<Char, Traits, Alloc> &whole_str) noexcept;
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>line_str</code></td><td><code>std::basic_string&lt;...&gt;&amp;</code></td><td>Zielstring für alle Zeichen bis zum nächsten <code>'\n'</code> (Leerzeichen und Tabs bleiben erhalten).</td><td>Verbraucht das <code>'\n'</code>, speichert es aber nicht. Direkt nach einem Zahlen-Scan steht oft noch der alte Zeilenumbruch aus der Vorzeile an.</td></tr>
      <tr><td><code>whole_str</code></td><td><code>std::basic_string&lt;...&gt;&amp;</code></td><td>Zielstring für alle restlichen Bytes/Zeichen bis zum Eingabeende.</td><td>Bewahrt sämtliche Leerzeichen und Zeilenumbrüche.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Schlanker Proxy auf Ihre String-Referenz zur direkten Übergabe an <code>io::scan</code> oder <code>io::pscan</code>.</div>
  <div class="throws"><strong>Wirft:</strong> Der Helfer selbst ist <code>noexcept</code>; das Einlesen wirft <code>fast_io::error</code> bei E/A-Fehlern oder EOF vor Beginn von <code>line_get</code>.</div>
</div>
</div>

<h2 id="base-scanners">3. Hex-, Binär-, Oktal- &amp; Basis-Scanner</h2>
<p>Für nicht-dezimale Ganzzahlen sowie präzise Regeln zu führenden Nullen und Präfixen nutzen Sie <code>mnp::*_get</code> um eine veränderbare Variablenreferenz:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <bool noskipws = false, bool skipzero = false, bool prefix = false,
          bool allow_leading_plus = false, typename Scalar>
auto fast_io::mnp::hex_get(Scalar &t) noexcept;

template <bool noskipws = false, bool skipzero = false,
          bool allow_leading_plus = false, typename Scalar>
auto fast_io::mnp::hex0x_get(Scalar &t) noexcept;

// Analoge Helfer: dec_get, bin_get, bin0b_get, oct_get, oct0_get, oct0o_get,
// base_get<bs, noskipws, skipzero, prefix, oct_c2y, allow_leading_plus>(t),
// hexfloat_get(f), hexfloat0x_get(f)
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art / Typ</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>bs</code></td><td><code>std::size_t</code></td><td>Compilezeit-Zahlenbasis in <code>[2, 36]</code> für <code>mnp::base_get&lt;bs&gt;</code>.</td><td>Erkennt <code>0-9</code> und <code>a-z</code> / <code>A-Z</code> passend zur Basis.</td></tr>
      <tr><td><code>noskipws</code></td><td><code>bool</code></td><td>Unterbindet bei <code>true</code> das Überspringen führender Leerzeichen vor der Zahl.</td><td>Standard ist <code>false</code>.</td></tr>
      <tr><td><code>skipzero</code></td><td><code>bool</code></td><td>Erlaubt und überliest zusätzliche führende Nullen (z. B. <code>00042</code>).</td><td>Standard ist <code>false</code>.</td></tr>
      <tr><td><code>prefix</code></td><td><code>bool</code></td><td>Erzwingt ein Basis-Präfix wie <code>0x</code> (Hex), <code>0b</code> (Binär) oder <code>0</code>/<code>0o</code> (Oktal).</td><td>Bei <code>hex0x_get</code>, <code>bin0b_get</code>, <code>oct0_get</code> und <code>oct0o_get</code> fest <code>true</code>.</td></tr>
      <tr><td><code>oct_c2y</code></td><td><code>bool</code></td><td>Wählt das moderne <code>0o</code>-Oktalpräfix statt einer führenden <code>0</code>.</td><td>Für <code>oct_get</code> / <code>base_get&lt;8&gt;</code>; bei <code>oct0o_get</code> fest <code>true</code>.</td></tr>
      <tr><td><code>allow_leading_plus</code></td><td><code>bool</code></td><td>Erlaubt ein explizites führendes Pluszeichen <code>'+'</code>.</td><td>Standard ist <code>false</code>.</td></tr>
      <tr><td><code>t</code></td><td><code>Scalar&amp;</code></td><td>Veränderbare Referenz auf die Zielvariable (bei <code>hexfloat*_get</code> eine Gleitkommavariable).</td><td>Nimmt den dekodierten Zahlenwert auf.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Leichtgewichtiger Scan-Proxy für <code>io::scan</code>, <code>io::pscan</code> oder <code>io::parse_by_scan</code>.</div>
  <div class="throws"><strong>Wirft:</strong> Erzeugung ist <code>noexcept</code>; Syntaxfehler oder Überlauf melden sich beim <code>io::scan</code> als <code>fast_io::error</code>.</div>
</div>
</div>

<h2 id="exceptions-vs-parse">4. Ausnahmen vs. nicht-werfendes <code>io::parse_by_scan</code></h2>
<p>Für Dateien ist die Ausnahme-Semantik von <code>io::scan</code> bequem. Wenn Sie dagegen einen kompletten Speicherbereich parsen und ungültige Eingaben direkt per Rückgabecode verzweigen möchten, nutzen Sie <code>io::parse_by_scan</code>:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename Char, typename T>
fast_io::parse_result<Char const *>
fast_io::io::parse_by_scan(Char const *first, Char const *last, T &&target);

// Auswertung über Structured Binding:
// auto [it, code] = fast_io::io::parse_by_scan(first, last, target);
// Werte für code: parse_code::ok, parse_code::end_of_file, parse_code::invalid, parse_code::overflow
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>first, last</code></td><td><code>Char const*</code></td><td>Halboffener Zeigerbereich <code>[first, last)</code> über den gesamten Speichertext.</td><td><code>Char</code> wird automatisch abgeleitet (<code>char</code>, <code>char8_t</code>, <code>wchar_t</code> usw.).</td></tr>
      <tr><td><code>target</code></td><td>Variable oder Scan-Helfer</td><td>Zielvariable (z. B. <code>int</code>, <code>std::uint64_t</code>) oder Helfer (<code>mnp::hex0x_get(v)</code>).</td><td>Wirft bei EOF, Syntaxfehler oder Überlauf niemals eine Ausnahme.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>fast_io::parse_result&lt;Char const *&gt;</code> mit Restzeiger <code>it</code> und Statuscode <code>code</code> (<code>fast_io::parse_code</code>), markiert als <code>[[nodiscard]]</code>.</div>
  <div class="throws"><strong>Wirft:</strong> Wirft bei Parse-Fehlern nicht, sondern liefert <code>end_of_file</code>, <code>invalid</code> oder <code>overflow</code> über <code>code</code>.</div>
</div>
</div>

<div class="callout tip">
  <p class="callout-title">Gefangene fast_io::error-Fehler aus io::scan prüfen</p>
  <p>Vergleichen Sie eine bei <code>io::scan</code> gefangene Ausnahme direkt mit <code>fast_io::parse_code::end_of_file</code>, <code>fast_io::parse_code::invalid</code> oder <code>fast_io::parse_code::overflow</code>, statt auf den formatierten Fehlertext zu testen.</p>
</div>

<h2 id="positioned-scan">5. Gezieltes Lesen ab festen Offsets (<code>io::pscan</code> &amp; <code>io::rscan</code>)</h2>
<p>Gegenstücke zu <code>pprint</code> und <code>rprint</code>: <code>io::pscan</code> liest ab einem exakten Datei-Offset ohne den Stream-Cursor zu verändern, und <code>io::rscan</code> liest aus einer begrenzten Speicherregion:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::intfpos_t io::pscan(Dev &&dev, Pos pos, Targets &&...targets);
fast_io::intfpos_t io::pscan(Dev &&dev, Off off, Anchor anchor, Targets &&...targets);

std::size_t        io::rscan(Reg &&reg, RegPos pos, Targets &&...targets);
std::size_t        io::rscan(Reg &&reg, Off off, RegAnchor anchor, Targets &&...targets);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>dev</code> / <code>reg</code></td><td>Positionierbare Datei / Region</td><td>Datei-Handle (<code>native_file</code>) für <code>pscan</code> oder Speicher-View (<code>iregion_view</code>) für <code>rscan</code>.</td><td>Lässt sequenzielle Stream-Cursor völlig unberührt.</td></tr>
      <tr><td><code>pos</code> / <code>off, anchor</code></td><td>Byte-Koordinate</td><td>Nicht-negative Ganzzahl, <code>fast_io::fpos(off, anchor)</code>, <code>mnp::beg(n)</code>, <code>mnp::cur(n)</code> oder <code>mnp::end(n)</code> (bzw. <code>off, seek_beg/seek_cur/seek_end</code>).</td><td><code>rscan</code> erlaubt nur <code>beg</code> und <code>end</code> (lehnt <code>cur</code> sowie positives <code>end(+n)</code> ab).</td></tr>
      <tr><td><code>targets...</code></td><td>Scan-Ziele</td><td>Variablen oder <code>mnp::*_get</code>-Helfer, die ab dem Ziel-Offset eingelesen werden.</td><td>Stoppt exakt hinter dem letzten gelesenen Token.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Absoluter Byte-Offset unmittelbar hinter dem letzten verbrauchten Token.</div>
  <div class="throws"><strong>Wirft:</strong> <code>fast_io::error</code> bei ungültigem Offset, EOF, Syntaxfehler oder Überlauf.</div>
</div>
</div>

<h2 id="compiled-example">6. Kompiliertes &amp; verifiziertes Eingabe-Programm</h2>
<p>Übersetzt und ausgeführt mit <code>g++ -std=c++26 -O2 -Wall -Wextra -I include -pthread</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_input_demo.cc">
#include <array>
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

int main()
{
	// 1. Dezimal-, Hex-, Binärzahlen und eine ganze Zeile lesen
	std::string_view src{"42 ff 0x2A 1011\nsecond line with spaces\n"};
	fast_io::ibuffer_view in_stream{src};

	int dec_val{};
	unsigned hex_val{};
	unsigned hex0x_val{};
	std::uint_least32_t bin_val{};
	std::string line;

	io::scan(in_stream, dec_val, mnp::hex_get(hex_val), mnp::hex0x_get(hex0x_val), mnp::bin_get(bin_val));
	io::scan(in_stream, mnp::line_get(line)); // verbraucht das '\n' direkt hinter 1011
	if (line.empty())
	{
		io::scan(in_stream, mnp::line_get(line));
	}
	io::println("tokens=", dec_val, ",", hex_val, ",", hex0x_val, ",", bin_val);
	io::println("line=[", line, "]");

	// 2. fast_io::error bei Dateiende abfangen
	try
	{
		int extra{};
		io::scan(in_stream, extra);
	}
	catch (fast_io::error e)
	{
		io::println("caught_eof=", (e == fast_io::parse_code::end_of_file), " msg=", e);
	}

	// 3. Restlichen Text vollständig mit mnp::whole_get lesen
	std::string_view blob_src{"line A\nline B"};
	fast_io::ibuffer_view blob_in{blob_src};
	std::string all_text;
	io::scan(blob_in, mnp::whole_get(all_text));
	io::println("whole_size=", all_text.size());

	// 4. Nicht-werfendes io::parse_by_scan
	constexpr char const raw[]{"  12345 tail"};
	std::uint_least64_t parsed{};
	auto [it, code] = io::parse_by_scan(raw, raw + sizeof(raw) - 1, parsed);
	io::println("parse_by_scan: val=", parsed, " code=", code, " rest=[", std::string_view{it, raw + sizeof(raw) - 1}, "]");

	// 5. Positioniertes pscan und Regions-rscan
	fast_io::native_file nf{fast_io::io_temp};
	io::print(nf, "12 34 56");
	int a{}, b{};
	auto p1 = io::pscan(nf, mnp::beg(0), a);
	auto p2 = io::pscan(nf, 3, fast_io::seek_beg, b);
	std::array<char, 12> rbuf{"   77 88 99"};
	fast_io::iregion_view ireg{rbuf.data(), 11};
	int r1{}, r2{};
	auto r_end = io::rscan(ireg, -8, fast_io::seek_end, r1, r2);
	io::println("pscan: a=", a, " p1=", p1, " b=", b, " p2=", p2, " | rscan: ", r1, ",", r2, " end=", r_end);
}
</script>
<script type="text/x-code" data-lang="text" data-title="Beobachtete Ausgabe">
tokens=42,255,42,11
line=[second line with spaces]
caught_eof=1 msg=Invalid argument
whole_size=13
parse_by_scan: val=12345 code=ok rest=[ tail]
pscan: a=12 p1=2 b=34 p2=5 | rscan: 77,88 end=8
</script>

<div class="callout note">
  <p class="callout-title">Wie funktioniert das intern?</p>
  <p>Weiter im Benutzerhandbuch geht es mit <a href="#/tut-format">Formatierung mit mnp::*</a> und <a href="#/tut-strings">Strings, Verkettung &amp; to</a>. Wie die wiederaufsetzbaren Zustandsautomaten und SWAR-Ziffernscanner von <code>scan</code> arbeiten, beschreibt <a href="#/scan">Scan-Zustandsautomaten &amp; Kategorien</a>.</p>
</div>
`
});
