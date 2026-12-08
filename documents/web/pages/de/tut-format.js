FIO.page('de', 'tut-format', {
  title: 'Formatierung mit mnp::*',
  lead: 'Formatieren Sie Ganzzahlen in jeder Basis, steuern Sie Gleitkommadarstellung und Nachkomma-Nullen, richten Sie Spalten aus und geben Sie C-Strings, Einzelzeichen, Zeiger, Bereiche und Bedingungen mit zustandslosen fast_io::mnp-Helfern aus.',
  badges: [
    { text: 'Keine klebrigen Flags', kind: 'ok' },
    { text: 'Interaktive Spielwiese', kind: 'info' }
  ],
  html: String.raw`
<h2 id="why-stateless">1. Formatierung pro Argument statt klebriger Stream-Flags</h2>
<p>In <code>fast_io</code> ändert Formatierung niemals versteckte Stream-Zustände. Jeder Helfer in <code>fast_io::mnp</code> gilt ausschließlich für das eine Argument, das er umschließt: Auf <code>mnp::hex(42)</code> und <code>10</code> folgen <code>2a</code> und dezimales <code>10</code> — sicher über Funktionen, Schleifen und Threads hinweg.</p>

<h2 id="integer-bases">2. Zahlenbasen &amp; Wahrheitswerte</h2>
<p>Wickeln Sie Ganzzahlen in einen Basis-Helfer (optional mit Präfixen wie <code>0x</code>/<code>0b</code>/<code>0o</code> oder Großbuchstaben) oder <code>bool</code> in <code>mnp::boolalpha</code> für <code>true</code>/<code>false</code> statt <code>1</code>/<code>0</code>:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Häufige Basis-Helfer (mit optionalen <bool shbase = false, bool full = false> bei base/hex/dec/oct/bin):
auto mnp::dec(t);           // Basis 10
auto mnp::hex(t);           // Basis 16 Kleinbuchstaben (z. B. 2a)
auto mnp::hexupper(t);      // Basis 16 Großbuchstaben (z. B. 2A)
auto mnp::hex0x(t);         // 0x2a
auto mnp::hex0xupper(t);    // 0X2A
auto mnp::oct(t);           // Basis 8 (52); oct0(t) -> 052; oct0o(t) -> 0o52
auto mnp::bin(t);           // Basis 2 (101010); bin0b(t) -> 0b101010

template <std::size_t bs, bool shbase = false, bool full = false, bool oct_c2y = false, typename Scalar>
auto mnp::base(Scalar t) noexcept;       // Kleinbuchstaben zur Basis 2..36

template <std::size_t bs, bool shbase = false, bool full = false, bool oct_c2y = false, typename Scalar>
auto mnp::baseupper(Scalar t) noexcept;  // Großbuchstaben zur Basis 2..36

template <bool upper = false>
auto mnp::boolalpha(bool b) noexcept;    // "true"/"false", mit upper=true "TRUE"/"FALSE"
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Werte</th><th>Bedeutung</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>bs</code></td><td><code>std::size_t</code></td><td>Zahlenbasis zwischen <code>2</code> und <code>36</code>.</td><td>Erforderlich bei <code>base</code> / <code>baseupper</code>; compilezeitgeprüft.</td></tr>
      <tr><td><code>shbase</code></td><td><code>bool</code></td><td>Stellt ein Basis-Präfix voran (<code>0x</code>, <code>0b</code>, <code>0</code>/<code>0o</code>; sonst <code>0[bs]</code>).</td><td>Standard <code>false</code>; fest <code>true</code> bei <code>hex0x</code>, <code>bin0b</code>, <code>oct0o</code>.</td></tr>
      <tr><td><code>full</code></td><td><code>bool</code></td><td>Füllt führende Nullen bis zur vollen Typlänge auf.</td><td>Standard <code>false</code>.</td></tr>
      <tr><td><code>oct_c2y</code></td><td><code>bool</code></td><td>Nutzt modernes <code>0o</code>-Oktalpräfix bei aktivem <code>shbase</code>.</td><td>Standard <code>false</code> (<code>true</code> bei <code>oct0o</code>).</td></tr>
      <tr><td><code>upper</code></td><td><code>bool</code></td><td>Schreibt <code>TRUE</code>/<code>FALSE</code> bei <code>boolalpha&lt;true&gt;</code>.</td><td>Standard <code>false</code>.</td></tr>
      <tr><td><code>t</code> / <code>b</code></td><td>Ganzzahl / <code>bool</code></td><td>Zu formatierender Skalarwert.</td><td>Wird per Wert übergeben; beeinflusst keine Nachbarargumente.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Kompakter Format-Wrapper für <code>io::print</code>, <code>io::println</code>, <code>concat_std</code> oder <code>io::to</code>.</div>
  <div class="throws"><strong>Wirft:</strong> <code>noexcept</code>.</div>
</div>
</div>

<h2 id="floating-point">3. Gleitkommaformatierung &amp; Genauigkeit</h2>
<p>Ohne Wrapper gibt <code>fast_io</code> für <code>double</code> die kürzeste exakt umkehrbare Dezimaldarstellung aus. Mit <code>fixed</code>, <code>scientific</code>, <code>general</code>, <code>decimal</code> oder <code>hexfloat</code> / <code>hexfloat0x</code> (sowie den <code>comma_*</code>-Varianten mit Komma-Dezimaltrenner) wählen Sie Darstellung und Genauigkeit:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Kürzeste Darstellung (1 Argument) oder explizite Genauigkeit (2 Argumente):
auto mnp::general(f);     auto mnp::general(f, prec);
auto mnp::decimal(f);     auto mnp::decimal(f, prec);
auto mnp::fixed(f);       auto mnp::fixed(f, prec);
auto mnp::scientific(f);  auto mnp::scientific(f, prec);
auto mnp::hexfloat(f);    auto mnp::hexfloat(f, prec);
auto mnp::hexfloat0x(f);  auto mnp::hexfloat0x(f, prec);

// Nachkomma-Nullen im fixed-Modus explizit beibehalten:
// mnp::fixed<mnp::floating_precision::fractional_preserve_trailing_zero>(f, prec)
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Werte</th><th>Bedeutung</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>f</code></td><td><code>float</code>, <code>double</code>, <code>long double</code> usw.</td><td>Zu formatierender Gleitkommawert.</td><td>Erforderlich.</td></tr>
      <tr><td><code>prec</code></td><td><code>std::size_t</code></td><td>Nachkommastellen (<code>fixed</code>/<code>scientific</code>) bzw. signifikante Stellen (<code>general</code>/<code>decimal</code>/<code>hexfloat</code>).</td><td>Ohne Angabe: kürzeste verlustfreie Schreibweise.</td></tr>
      <tr><td><code>precision_mode</code> (Template)</td><td><code>mnp::floating_precision</code></td><td>Legt fest, ob unnötige Endnullen entfernt oder beibehalten werden (<code>fractional_preserve_trailing_zero</code>).</td><td>Standardmäßig kürzt <code>fixed(1.0, 2)</code> zu <code>1</code>; mit Erhaltungsmodus entsteht <code>1.00</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Gleitkomma-Wrapper; analog funktionieren <code>comma_fixed</code>, <code>comma_scientific</code>, <code>comma_general</code>, <code>comma_decimal</code> und <code>comma_hexfloat</code>.</div>
  <div class="throws"><strong>Wirft:</strong> <code>noexcept</code>.</div>
</div>
</div>

<div class="callout warn">
  <p class="callout-title">Hinweis zu Endnullen bei mnp::fixed(x, n)</p>
  <p>Standardmäßig schneidet <code>mnp::fixed(1.0, 2)</code> nach dem Runden auf 2 Nachkommastellen überflüssige Nullen ab und schreibt <code>1</code>. Wenn Tabellen genau <code>1.00</code> brauchen, wählen Sie <code>mnp::fixed&lt;mnp::floating_precision::fractional_preserve_trailing_zero&gt;(1.0, 2)</code> (oder <code>fmt::print&lt;"{:.2f}"&gt;(1.0)</code>).</p>
</div>

<h2 id="width-align">4. Feldbreite, Ausrichtung &amp; Füllzeichen</h2>
<p>Füllen Sie Ausgaben auf mindestens <code>n</code> Code-Units auf, ohne längere Texte abzuschneiden. Basis- und Gleitkomma-Helfer lassen sich direkt darin schachteln:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto mnp::left(t, std::size_t n);
auto mnp::left(t, std::size_t n, Char fill_ch);
// Identische Überladungen für: right(...), middle(...), internal(...)

auto mnp::width(mnp::scalar_placement placement, t, std::size_t n);
auto mnp::width(mnp::scalar_placement placement, t, std::size_t n, Char fill_ch);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Werte</th><th>Bedeutung</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>placement</code></td><td><code>mnp::scalar_placement</code></td><td>Laufzeit-Ausrichtung: <code>left</code>, <code>middle</code>, <code>right</code>, <code>internal</code> oder <code>none</code>.</td><td>Nur beim allgemeinen <code>mnp::width(...)</code>.</td></tr>
      <tr><td><code>t</code></td><td>Druckbarer Wert oder <code>mnp::*</code></td><td>Auszurichtender Wert oder innerer Formatierer (z. B. <code>mnp::right(mnp::hex(v), 8, '0')</code>).</td><td>Wird bei Überschreitung von <code>n</code> niemals abgeschnitten.</td></tr>
      <tr><td><code>n</code></td><td><code>std::size_t</code></td><td>Minimale Feldbreite in Code-Units.</td><td><code>middle</code> setzt <code>floor(pad / 2)</code> Füllzeichen links und den Rest rechts; <code>internal</code> füllt nach dem Vorzeichen auf.</td></tr>
      <tr><td><code>fill_ch</code></td><td>Passendes Zeichen</td><td>Füllzeichen zum Erreichen der Breite <code>n</code>.</td><td>Standard ist das ASCII-Leerzeichen (<code>' '</code>).</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Breiten- und Ausrichtungs-Wrapper.</div>
  <div class="throws"><strong>Wirft:</strong> Bedingt <code>noexcept</code> entsprechend dem eingewickelten Argument <code>t</code>.</div>
</div>
</div>

<h2 id="text-ptr-views">5. Zeichen, C-Strings, Bereiche, Zeiger &amp; Bedingungen</h2>
<p>Um Verwechslungen (etwa Adresse vs. Text bei <code>char const*</code> oder Zahlenwert <code>65</code> statt <code>'A'</code>) auszuschließen, verlangt <code>fast_io</code> eindeutige View-Helfer:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto mnp::chvw(Char ch) noexcept;                                     // Einzelzeichen als Text ('A')
auto mnp::os_c_str(Char const *cstr) noexcept;                        // Nicht-null C-String
auto mnp::os_c_str(Char const *cstr, std::size_t max_n) noexcept;     // C-String mit Längenlimit
auto mnp::os_c_str_or_nullptr(Char const *cstr) noexcept;             // Bei nullptr keine Ausgabe
auto mnp::strvw(Range &&r) noexcept;                                  // Zusammenhängender Bereich / String-View
auto mnp::pointervw(Ptr p) noexcept;                                  // Hexadezimale Zeigeradresse
auto mnp::addrvw(Integral addr) noexcept;                             // Vollbreite Hex-Adresse
auto mnp::rgvw(InputRange &&r, Sep &&sep);                            // Elemente getrennt durch sep
auto mnp::cond(bool pred, T1 &&if_true, T2 &&if_false);               // Bedingter Zweig
auto mnp::cond(bool pred, T1 &&if_true);                              // Bei false leere Ausgabe
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>ch</code></td><td>Zeichenwert</td><td>Code-Unit als Textzeichen statt als Dezimalzahl ausgegeben.</td><td>Rohes <code>char</code> wird zur Vermeidung von Mehrdeutigkeit vom Compiler abgewiesen.</td></tr>
      <tr><td><code>cstr, max_n</code></td><td><code>Char const*</code>, <code>std::size_t</code></td><td>Zeiger auf nullterminierten C-String plus optionales Maximum <code>max_n</code>.</td><td><code>os_c_str(nullptr)</code> kompiliert absichtlich nicht; bei möglichen Nullzeigern <code>os_c_str_or_nullptr</code> nutzen.</td></tr>
      <tr><td><code>p / addr</code></td><td>Zeiger / Ganzzahl</td><td>Zeiger- oder Ganzzahladresse als vollbreite Hex-Zahl (<code>0x0000...</code>) ohne Dereferenzierung.</td><td>Rohe Zeiger müssen in <code>pointervw</code> oder <code>os_c_str</code> gewickelt werden.</td></tr>
      <tr><td><code>r, sep</code></td><td>Bereich, Trenner</td><td>Gibt jedes Element aus Array, Vector oder Set direkt mit Trenner <code>sep</code> aus.</td><td>Schreibt direkt ohne Zwischen-String-Allokation.</td></tr>
      <tr><td><code>pred, if_true, if_false</code></td><td><code>bool</code>, Zweige</td><td>Wählt zur Laufzeit innerhalb eines einzigen <code>print</code>-Aufrufs den aktiven Zweig.</td><td>Für zitierte/maskierte Debug-Strings nutzen Sie <code>fmt::print&lt;"{:?}"&gt;(s)</code> aus <code>&lt;fast_io_format/format.h&gt;</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Nicht-besitzender View- oder Bedingungs-Wrapper.</div>
  <div class="throws"><strong>Wirft:</strong> View-Erzeugung ist <code>noexcept</code> (nur Container-Iteration in <code>rgvw</code> oder Zweigauswertung in <code>cond</code> kann werfen).</div>
</div>
</div>

<h2 id="interactive-format">6. Interaktive Formatierungs-Spielwiese</h2>
<p>Testen Sie <code>mnp::left</code>, <code>mnp::fixed</code>, <code>mnp::hex</code> und <code>mnp::hexupper</code> direkt live:</p>
<div class="fio-widget" data-widget="playground" data-config='{"preset":"stream-print","arg1":"VAL=","arg1Fmt":"left","arg1Width":8,"arg1Fill":"_","arg2":"3.14159","arg2Fmt":"fixed","arg2Prec":2}'></div>

<h2 id="compiled-example">7. Kompiliertes &amp; verifiziertes Formatierungsbeispiel</h2>
<p>Übersetzt und ausgeführt mit <code>g++ -std=c++26 -O2 -Wall -Wextra -I include -pthread</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_format_demo.cc">
#include <array>
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_format/format.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

int main()
{
	int v{42};
	double pi{3.14159265};

	// 1. Basen & boolalpha
	io::println("dec=", mnp::dec(v),
				" hex=", mnp::hex(v),
				" hexupper=", mnp::hexupper(v),
				" hex0x=", mnp::hex0x(v),
				" oct0o=", mnp::oct0o(v),
				" bin0b=", mnp::bin0b(v),
				" base36=", mnp::baseupper<36>(1295),
				" flag=", mnp::boolalpha(true));

	// 2. Gleitkomma-Modi + erhaltene Nachkomma-Nullen
	io::println("general=", mnp::general(pi, 4),
				" fixed_trim=", mnp::fixed(1.0, 2),
				" fixed_keep=", mnp::fixed<mnp::floating_precision::fractional_preserve_trailing_zero>(1.0, 2),
				" fixed_pi=", mnp::fixed(pi, 3),
				" sci=", mnp::scientific(pi, 2),
				" hexfloat=", mnp::hexfloat0x(0.5));

	// 3. Breite & Ausrichtung
	io::println("left=[", mnp::left(42, 6, '.'), "]",
				" mid=[", mnp::middle(42, 6, '_'), "]",
				" right=[", mnp::right(42, 6, '0'), "]",
				" internal=[", mnp::internal(-42, 6, '0'), "]");

	// 4. Text, Zeichen, Zeiger, Bereiche, cond + fmt-Debug-Escaping
	char const *cstr = "fast_io";
	std::array<int, 3> nums{10, 20, 30};
	void const *nullp{nullptr};
	io::println("ch=", mnp::chvw('A'),
				" cstr=", mnp::os_c_str(cstr),
				" known=", mnp::os_c_str(cstr, 4),
				" sv=", mnp::strvw(std::string_view{"slice"}),
				" nullp=", mnp::pointervw(nullp),
				" addr=", mnp::addrvw(0x2aU),
				" cond=", mnp::cond(v > 0, "POS", "NEG"),
				" list=[", mnp::rgvw(nums, ", "), "]");
	fast_io::fmt::print<"debug_escape={:?}\n">(std::string_view{"line1\t\"ok\"\n"});
}
</script>
<script type="text/x-code" data-lang="text" data-title="Beobachtete Ausgabe">
dec=42 hex=2a hexupper=2A hex0x=0x2a oct0o=0o52 bin0b=0b101010 base36=ZZ flag=true
general=3.142 fixed_trim=1 fixed_keep=1.00 fixed_pi=3.142 sci=3.14e+00 hexfloat=0x1p-1
left=[42....] mid=[__42__] right=[000042] internal=[-00042]
ch=A cstr=fast_io known=fast sv=slice nullp=0x0000000000000000 addr=0x0000002a cond=POS list=[10, 20, 30]
debug_escape="line1\t\"ok\"\n"
</script>

<div class="callout note">
  <p class="callout-title">Wie funktioniert das intern?</p>
  <p>Weiter geht es im Benutzerhandbuch mit <a href="#/tut-strings">Strings, Verkettung &amp; to</a>. Wie <code>mnp::*</code>-Wrapper ohne versteckte Heap-Allokationen arbeiten und wie Sie eigene Manipulatoren bauen, erklärt <a href="#/manipulators">Manipulator-Protokoll &amp; Erweiterung</a>.</p>
</div>
`
});
