FIO.page('de', 'tut-output', {
  title: 'Ausgabe mit io::print',
  lead: 'Schreiben Sie typsicher auf Standardausgabe, Standardfehler, Debug-Kanäle, Dateien und genaue Byte-Offsets mit io::print, io::println, io::perr, debug_print, panic, Standard-Handles und Compilezeit-fast_io::fmt.',
  badges: [
    { text: 'Benutzerhandbuch', kind: 'ok' },
    { text: 'Interaktive Spielwiese', kind: 'info' }
  ],
  html: String.raw`
<h2 id="print-println">1. Standardausgabe: <code>io::print</code> &amp; <code>io::println</code></h2>
<p><code>fast_io::io::print</code> formatiert Argumente von links nach rechts ohne Zwischen-Strings und ohne globale Locale-Sperren. <code>fast_io::io::println</code> hängt im selben Vorgang genau einen Zeilenumbruch (<code>'\n'</code> in der Zeichenbreite des Stroms) an. Übergeben Sie optional ein Ziel als erstes Argument oder lassen Sie es für die Standardausgabe (<code>c_stdout()</code>) weg.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::io::print(Args &&...args);
void fast_io::io::println(Args &&...args);

void fast_io::io::print(OutStream &&out, Args &&...args);
void fast_io::io::println(OutStream &&out, Args &&...args);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>out</code></td><td>Ausgabestrom / Datei</td><td>Optionales erstes Argument: <code>obuf_file</code>, <code>native_file</code>, <code>obuffer_view</code>, <code>fast_io::out()</code>, <code>fast_io::c_stdout()</code> usw.</td><td>Wird es in Hosted-Programmen weggelassen, nutzt der Aufruf <code>fast_io::c_stdout()</code>.</td></tr>
      <tr><td><code>args...</code></td><td>Druckbare Werte</td><td>Null oder mehr Zahlen, Strings, Views oder <code>mnp::*</code>-Formatierer passend zur Zeichenbreite von <code>out</code>.</td><td>Rohe Zeiger und einzelne <code>char</code>-Werte müssen mit <code>mnp::pointervw</code>, <code>mnp::os_c_str</code> oder <code>mnp::chvw</code> umschlossen werden.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Synchron <code>void</code> (bei Kombination mit <code>mnp::async</code> ein awaitable Task).</div>
  <div class="throws"><strong>Wirft:</strong> <code>fast_io::error</code>, wenn das Schreiben ins Ziel auf OS-Ebene scheitert.</div>
</div>
</div>

<h2 id="perr-panic">2. Fehler- &amp; Abbruchausgaben: <code>io::perr</code>, <code>perrln</code>, <code>panic</code>, <code>panicln</code></h2>
<p>Diagnosemeldungen gehören auf den Standardfehlerkanal. <code>io::perr</code> und <code>io::perrln</code> schreiben direkt in den nativen Fehler-Handle (oder einen expliziten Fehlerstrom), sodass Meldungen auch bei umgeleiteter Standardausgabe oder unmittelbar vor einem Absturz erhalten bleiben. Bei nicht behebbaren Programmfehlern drucken <code>io::panic</code> / <code>io::panicln</code> eine Meldung und beenden den Prozess sofort.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::io::perr(Args &&...args);
void fast_io::io::perrln(Args &&...args);
void fast_io::io::perr(OutStream &&out, Args &&...args);
void fast_io::io::perrln(OutStream &&out, Args &&...args);

[[noreturn]] void fast_io::io::panic(Args &&...args) noexcept;
[[noreturn]] void fast_io::io::panicln(Args &&...args) noexcept; // mindestens 1 Argument
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>out</code></td><td>Fehlerstrom</td><td>Optionales erstes Ausgabegerät für <code>perr</code> / <code>perrln</code>.</td><td>Ohne Angabe erfolgt die Ausgabe direkt in den nativen Standardfehler (<code>fast_io::err()</code>).</td></tr>
      <tr><td><code>args...</code></td><td>Diagnoseargumente</td><td>Auszugebende Werte oder <code>mnp::*</code>-Formatierer.</td><td><code>panic()</code> erlaubt null Argumente; <code>panicln(...)</code> verlangt mindestens eines und hängt <code>'\n'</code> an.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>perr</code>/<code>perrln</code> liefern <code>void</code>; <code>panic</code>/<code>panicln</code> sind <code>[[noreturn]]</code> und beenden den Prozess sofort.</div>
  <div class="throws"><strong>Wirft:</strong> <code>perr</code>/<code>perrln</code> werfen <code>fast_io::error</code> bei Schreibfehlern; <code>panic</code>/<code>panicln</code> sind <code>noexcept</code> (Schreibfehler vor dem Abbruch werden verworfen).</div>
</div>
</div>

<h2 id="debug-output">3. Debug-Ausgaben &amp; <code>FAST_IO_DISABLE_DEBUG_PRINT</code></h2>
<p><code>io::debug_print</code>, <code>io::debug_println</code>, <code>io::debug_perr</code> und <code>io::debug_perrln</code> schreiben ungepuffert direkt an das OS-Handle (ohne C-<code>stdout</code>-Pufferung), sodass Traces sofort erscheinen. Wird <code>FAST_IO_DISABLE_DEBUG_PRINT</code> vor <code>#include &lt;fast_io.h&gt;</code> definiert, entfallen diese Debug-Funktionen im Release-Build vollständig.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::io::debug_print(Args &&...args);
void fast_io::io::debug_println(Args &&...args);
void fast_io::io::debug_perr(Args &&...args);    // >= 1 Argument
void fast_io::io::debug_perrln(Args &&...args);  // >= 1 Argument
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>args...</code></td><td>Trace-Werte (oder Zielstrom)</td><td>Optional ein führender Ausgabestrom, gefolgt von druckbaren Trace-Werten.</td><td><code>debug_perr</code>/<code>debug_perrln</code> leiten an <code>perr</code>/<code>perrln</code> weiter und erlauben keine leere Argumentliste.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>void</code>. Bei gesetztem <code>FAST_IO_DISABLE_DEBUG_PRINT</code> komplett aus den Headern entfernt.</div>
  <div class="throws"><strong>Wirft:</strong> <code>fast_io::error</code>, falls das Schreiben ans Ziel-Handle fehlschlägt.</div>
</div>
</div>

<h2 id="standard-streams">4. Standard-Ströme &amp; Zeichenbreiten</h2>
<p>Mit den folgenden Fabrikfunktionen als erstem Argument wählen Sie gezielt zwischen gepufferten C-Strömen und ungepufferten OS-Handles oder wechseln die Zeichenkodierung:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Direkte OS-Handles (ungepuffert):
auto fast_io::out() noexcept;                     // char
auto fast_io::err() noexcept;                     // char
auto fast_io::u8out() noexcept;                   // char8_t
auto fast_io::u8err() noexcept;                   // char8_t
template <typename Char> auto fast_io::native_stdout() noexcept;

// C-stdio-Observer (gepuffert):
auto fast_io::c_stdout() noexcept;                // char (Standardziel für io::println)
auto fast_io::wc_stdout() noexcept;               // wchar_t
auto fast_io::u8c_stdout() noexcept;              // char8_t
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter / Funktion</th><th>Zeichentyp</th><th>Verhalten</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>Char</code> (bei <code>native_stdout&lt;Char&gt;()</code>)</td><td><code>char</code>, <code>wchar_t</code>, <code>char8_t</code>, <code>char16_t</code>, <code>char32_t</code></td><td>Wählt den Code-Unit-Typ für ungepufferte Konsolenausgabe.</td><td>Für breite Konsolenausgaben nutzen Sie <code>wc_stdout()</code> oder <code>native_stdout&lt;wchar_t&gt;()</code>.</td></tr>
      <tr><td><code>fast_io::out()</code> / <code>err()</code></td><td><code>char</code></td><td>Direkter POSIX-fd bzw. Win32/NT-Handle ohne C-Zwischenpuffer.</td><td>Ideal für sofort sichtbare Statuszeilen.</td></tr>
      <tr><td><code>fast_io::u8out()</code> / <code>u8err()</code></td><td><code>char8_t</code></td><td>Native Ausgabe passend zu <code>u8"..."</code>-Literalen und <code>std::u8string</code>.</td><td>Kein Zeiger-Cast erforderlich.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Schlanker, nicht-besitzender Stream-Observer als erstes Argument für <code>io::print</code> / <code>io::println</code>.</div>
  <div class="throws"><strong>Wirft:</strong> Die Hilfsfunktionen selbst sind alle <code>noexcept</code>.</div>
</div>
</div>

<h2 id="fmt-compile-time">5. Compilezeit-Formatstrings: <code>fast_io::fmt::print</code></h2>
<p>Wer <code>{}</code>-Platzhalter oder <code>%d</code>/<code>%s</code>-Muster mit Compilezeit-Prüfung nutzen möchte, bindet <code>&lt;fast_io_format/format.h&gt;</code> ein und schreibt das Format-Literal in spitze Template-Klammern:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <basic_fixed_string Fmt, typename... Args>
void fast_io::fmt::print(Args &&...arguments);
// Varianten für andere Zeichenbreiten: wprint<L"...">, u8print<u8"...">, u16print<u"...">, u32print<U"...">
// Prozent-Syntax: printf<"..." >, wprintf, u8printf, u16printf, u32printf
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>Fmt</code></td><td>Compilezeit-Format-Literal</td><td>Geschweifte Klammern (<code>"{} {:#x}\n"</code>, <code>"{:?}"</code>) oder Prozent-Syntax (<code>"%s %04d\n"</code>).</td><td><code>\n</code> direkt in <code>Fmt</code> aufnehmen; Laufzeit-Aufrufe wie <code>fmt::print("{}", x)</code> sind gelöscht.</td></tr>
      <tr><td><code>arguments...</code></td><td>Optionaler Strom + Werte</td><td>Optional ein Ausgabestrom mit passender Zeichenbreite, gefolgt von den Werten.</td><td>Fehlende oder überzählige Argumente erzeugen sofort einen Compilefehler.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>void</code>.</div>
  <div class="throws"><strong>Wirft:</strong> Laufzeitfehler treten nur als <code>fast_io::error</code> beim Geräteschreiben auf; Syntaxfehler verhindert der Compiler.</div>
</div>
</div>

<h2 id="positioned-preview">6. Kurze Vorschau: Gezieltes Schreiben an Offsets (<code>io::pprint</code> &amp; <code>io::rprint</code>)</h2>
<p>Um Bytes gezielt an einen Datei-Offset oder in einen festen Speicherpuffer (<code>oregion_view</code>) zu schreiben, ohne den sequenziellen Schreibcursor zu verändern, nutzen Sie <code>io::pprint</code> und <code>io::rprint</code>:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::intfpos_t io::pprint(Dev &&dev, Pos pos, Args &&...args);
fast_io::intfpos_t io::pprint(Dev &&dev, Off off, Anchor anchor, Args &&...args);

std::size_t        io::rprint(Reg &&reg, RegPos pos, Args &&...args);
std::size_t        io::rprint(Reg &&reg, Off off, RegAnchor anchor, Args &&...args);
// io::pprintln(...) und io::rprintln(...) ergänzen zusätzlich '\n'
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>dev</code> / <code>reg</code></td><td>Datei oder Speicherregion</td><td>Positionierbares Gerät (<code>native_file</code>) für <code>pprint</code> bzw. begrenzte Region (<code>oregion_view</code>) für <code>rprint</code>.</td><td>Keiner von beiden verschiebt einen sequenziellen Stream-Cursor.</td></tr>
      <tr><td><code>pos</code> / <code>off, anchor</code></td><td>Byte-Koordinate</td><td>Nicht-negative Ganzzahl, <code>fast_io::fpos(off, anchor)</code>, <code>mnp::beg(n)</code>, <code>mnp::cur(n)</code>, <code>mnp::end(n)</code> (oder <code>off, fast_io::seek_beg/seek_cur/seek_end</code>).</td><td><code>mnp::cur(n)</code> bei <code>pprint</code> adressiert relativ zum aktuellen Stream-Cursor ohne ihn zu bewegen. <code>rprint</code> akzeptiert nur <code>beg</code> und <code>end</code> (weder <code>cur</code> noch positives <code>end(+n)</code>).</td></tr>
      <tr><td><code>args...</code></td><td>Druckbare Werte</td><td>Werte oder <code>mnp::*</code>-Formatierer ab der berechneten Position.</td><td><code>pprintln</code> / <code>rprintln</code> zählen das abschließende <code>'\n'</code> im Rückgabe-Offset mit.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Absoluter Byte-Endoffset direkt hinter dem letzten geschriebenen Byte.</div>
  <div class="throws"><strong>Wirft:</strong> <code>fast_io::error</code> bei ungültigen Offsets (negativ oder Regionsüberlauf). Mehr dazu unter <a href="#/tut-positioned">Positionierter Zugriff &amp; Anker</a>.</div>
</div>
</div>

<h2 id="interactive-sandbox">7. Interaktive Ausgabe-Spielwiese</h2>
<p>Wechseln Sie unten spielerisch zwischen <code>obuf_file</code>, <code>native_file</code> und <code>oregion_view</code> oder passen Sie Formatierer und Zeilenumbrüche an:</p>
<div class="fio-widget" data-widget="playground" data-config='{"preset":"stream-print"}'></div>

<h2 id="compiled-example">8. Kompiliertes &amp; verifiziertes Ausgabe-Programm</h2>
<p>Übersetzt und ausgeführt mit <code>g++ -std=c++26 -O2 -Wall -Wextra -I include -pthread</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_output_demo.cc">
#include <array>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_format/format.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace fmt = fast_io::fmt;

int main()
{
	io::print("hello ");
	io::println("world ", 2026);
	io::println(fast_io::out(), "direct native stdout (out)");
	io::println(fast_io::u8out(), u8"utf8 stdout (u8out)");
	io::perr("warn: ");
	io::perrln("code=", 404);
	io::debug_println("debug trace line");

	// Compilezeit-Formatstrings
	fmt::print<"fmt:{} hex={:#x}\n">("ready", 255);
	fmt::printf<"printf:%s=%04d\n">("id", 7);

	// Vorschau: Positioniert (P) & Region (R)
	fast_io::native_file tmp{fast_io::io_temp};
	io::print(tmp, "0123456789");
	auto end1 = io::pprint(tmp, mnp::cur(-4), "ABCD");
	io::print(tmp, "Z");
	std::string content;
	io::pscan(tmp, 0, mnp::whole_get(content));
	io::println("pprint end1=", end1, " file=", content);

	std::array<char, 16> regbuf{};
	regbuf.fill('.');
	fast_io::oregion_view reg{regbuf.data(), regbuf.size()};
	auto end2 = io::rprint(reg, mnp::end(-4), "TAIL");
	io::println("rprint end2=", end2, " region=", std::string_view{regbuf.data(), regbuf.size()});
}
</script>
<script type="text/x-code" data-lang="text" data-title="Beobachtete Ausgabe (stdout + stderr)">
hello world 2026
direct native stdout (out)
utf8 stdout (u8out)
warn: code=404
debug trace line
fmt:ready hex=0xff
printf:id=0007
pprint end1=10 file=012345ABCDZ
rprint end2=16 region=............TAIL
</script>

<div class="callout note">
  <p class="callout-title">Wie funktioniert das intern?</p>
  <p>Weiter geht es im Benutzerhandbuch mit <a href="#/tut-input">Eingabe mit io::scan</a> und <a href="#/tut-format">Formatierung mit mnp::*</a>. Technische Details zu Pufferpfaden, Scatter-Optimierung und Compilezeit-Format-Lowering lesen Sie in <a href="#/print">Print-Dispatch &amp; Scatter-Formatierung</a>.</p>
</div>
`
});
