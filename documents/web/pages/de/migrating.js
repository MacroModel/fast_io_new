FIO.page('de', 'migrating', {
  title: 'Migration von iostream / stdio / fmt',
  lead: 'Praxisnahe Gegenüberstellungen für den Umstieg von std::cout/std::cin, printf/scanf/fopen und {fmt}/std::format auf io::println, io::scan, mnp::*, fast_io::concat_std und Compilezeit-fast_io::fmt.',
  badges: [
    { text: 'Direktvergleich', kind: 'info' },
    { text: 'Keine klebrigen Flags', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="cheatsheet">1. Schnelle Umstiegs-Tabelle</h2>
<p>Egal ob Sie von C++-Streams, C-<code>&lt;cstdio&gt;</code> oder <code>{fmt}</code> / <code>std::format</code> kommen — fast jede alltägliche Operation hat ein klares, typsicheres Pendant in <code>fast_io</code>:</p>
<div class="table-wrap">
  <table>
    <thead><tr><th>Aufgabe</th><th>Bisher (iostream / stdio / fmt)</th><th>Idiomatisches fast_io</th></tr></thead>
    <tbody>
      <tr><td>Zeile auf stdout ausgeben</td><td><code>std::cout &lt;&lt; x &lt;&lt; '\n';</code><br><code>printf("%d\n", x);</code><br><code>fmt::println("{}", x);</code></td><td><code>io::println(x);</code><br>oder <code>fmt::print&lt;"{}\n"&gt;(x);</code></td></tr>
      <tr><td>Auf stderr ausgeben</td><td><code>std::cerr &lt;&lt; msg &lt;&lt; '\n';</code><br><code>fprintf(stderr, "%s\n", msg);</code></td><td><code>io::perrln(msg);</code></td></tr>
      <tr><td>Hex &amp; feste Nachkommastellen</td><td><code>std::cout &lt;&lt; std::hex &lt;&lt; n;</code> (bleibt aktiv!)<br><code>printf("0x%x %.2f", n, d);</code></td><td><code>io::print(mnp::hex0x(n), " ", mnp::fixed(d, 2));</code><br>oder <code>fmt::printf&lt;"0x%x %.2f"&gt;(n, d);</code></td></tr>
      <tr><td><code>std::string</code> erzeugen</td><td><code>std::ostringstream</code> / <code>fmt::format</code> / <code>std::format</code></td><td><code>fast_io::concat_std(a, b, c)</code><br>oder <code>fmt::concat_std&lt;"{}-{}"&gt;(a, b)</code></td></tr>
      <tr><td>Wörter &amp; Zeilen lesen</td><td><code>std::cin &gt;&gt; a &gt;&gt; s;</code> / <code>std::getline(in, line);</code><br><code>scanf("%d %s", &amp;a, buf);</code></td><td><code>io::scan(a, s);</code><br><code>io::scan(in, mnp::line_get(line));</code></td></tr>
      <tr><td>Dateien öffnen (RAII)</td><td><code>std::ofstream f("a.txt");</code><br><code>FILE *f = fopen("a.txt", "wb");</code></td><td><code>fast_io::obuf_file f("a.txt");</code><br><code>fast_io::ibuf_file f("a.txt");</code></td></tr>
    </tbody>
  </table>
</div>

<h2 id="from-iostream">2. Umstieg von <code>std::cout</code> / <code>std::cin</code> / <code>std::fstream</code></h2>
<p>Ohne globale Locale-Sperren, klebrige Format-Flags oder versehentliche Flushes durch <code>std::endl</code> wird E/A-Code deutlich kürzer und sicherer:</p>
<div class="grid-2">
  <div class="card">
    <h4>Vorher: iostream</h4>
<script type="text/x-code" data-lang="cpp">
#include <fstream>
#include <iomanip>
#include <iostream>
#include <string>

int main()
{
	std::cout << std::hex << 42 << " ";
	std::cout << 10 << std::endl; // weiterhin hex! + extra Flush!
	std::ofstream fout("log.txt", std::ios::app);
	fout << std::fixed << std::setprecision(2) << 3.14159 << '\n';
}
</script>
  </div>
  <div class="card">
    <h4>Nachher: fast_io</h4>
<script type="text/x-code" data-lang="cpp">
#include <string>
#include <fast_io.h>
#include <fast_io_device.h>

int main()
{
	using namespace fast_io::io;
	namespace mnp = fast_io::mnp;
	print(mnp::hex(42), " ");
	println(10); // automatisch wieder dezimal, kein Zwangs-Flush
	fast_io::obuf_file fout("log.txt", fast_io::open_mode::app);
	println(fout, mnp::fixed(3.14159, 2));
}
</script>
  </div>
</div>

<h2 id="from-stdio">3. Umstieg von <code>printf</code> / <code>scanf</code> / <code>fopen</code></h2>
<p>Bei C-stdio führen falsche Spezifizierer wie <code>%d</code> für <code>std::size_t</code> zu undefiniertem Verhalten, und ein vergessenes <code>fclose</code> leckt Deskriptoren. <code>fast_io</code> prüft Typen zur Compilezeit und schließt per RAII:</p>
<ul>
  <li><strong>Keine Typfehler im Formatstring:</strong> Übergeben Sie <code>int</code>, <code>std::uint64_t</code>, <code>double</code> oder <code>std::string_view</code> direkt an <code>io::println</code> oder <code>io::scan</code>.</li>
  <li><strong>Klare Zeiger-Unterscheidung:</strong> Bei rohen <code>char const*</code>-Variablen wählen Sie explizit zwischen Text (<code>mnp::os_c_str(ptr)</code>) und Hex-Adresse (<code>mnp::pointervw(ptr)</code>).</li>
  <li><strong>Typsichere Öffnungsmodi:</strong> Ersetzen Sie <code>"rb"</code>, <code>"wb"</code>, <code>"ab"</code> und <code>"r+"</code> durch <code>fast_io::open_mode::in</code>, <code>out | trunc</code>, <code>app</code> und <code>in | out</code>.</li>
</ul>

<div class="callout tip">
  <p class="callout-title">Immer fast_io::concat_std statt des veralteten fast_io::concat nutzen</p>
  <p>Ältere Beispiele verwendeten teils <code>fast_io::concat(...)</code>. Diese Schreibweise ist veraltet — verwenden Sie stets <code>fast_io::concat_std(...)</code> für <code>std::string</code> oder <code>fast_io::concat_fast_io(...)</code> für <code>fast_io::string</code>. Und denken Sie daran, <code>&lt;string&gt;</code> vor <code>&lt;fast_io.h&gt;</code> einzubinden.</p>
</div>

<h2 id="from-fmt">4. Umstieg von <code>{fmt}</code> / <code>std::format</code> (mit <code>&lt;fast_io_format/format.h&gt;</code>)</h2>
<p>Für die meisten Fälle ist das direkte Übergeben von Werten und <code>mnp::*</code> an <code>io::println</code> oder <code>fast_io::concat_std</code> am kompaktesten. Wenn Sie jedoch <code>{}</code>- oder <code>%</code>-Muster bevorzugen, binden Sie <code>&lt;fast_io_format/format.h&gt;</code> für das Compilezeit-Frontend <code>fast_io::fmt</code> ein:</p>
<ul>
  <li><strong>Geschweifte-Klammern-Syntax:</strong> <code>fast_io::fmt::print&lt;"{}:{:#x}\n"&gt;(host, code)</code> und <code>fast_io::fmt::concat_std&lt;"{}-{}"&gt;(a, b)</code>.</li>
  <li><strong>Typsichere Prozent-Syntax:</strong> <code>fast_io::fmt::printf&lt;"%s:%04d\n"&gt;(name, id)</code> prüft alle Platzhalter zur Compilezeit ohne unsichere Varargs.</li>
  <li><strong>Nur Compilezeit-Literale:</strong> Der Formatstring steht immer als Template-Argument in <code>&lt;...&gt;</code>. Ein Laufzeit-Aufruf wie <code>fmt::print("{}", x)</code> wird bewusst vom Compiler abgelehnt.</li>
</ul>

<h2 id="api-migration">5. Wichtige Ersatzfunktionen &amp; Parameter</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Typsichere Ausgabe, Eingabe und Verkettung (<string> + <fast_io.h>):
void        fast_io::io::println(Args &&...args);
void        fast_io::io::scan(Targets &&...targets);
std::string fast_io::concat_std(Args &&...args);

// Optionales Compilezeit-Format-Frontend (<fast_io_format/format.h>):
template <basic_fixed_string Fmt, typename... Args>
void        fast_io::fmt::print(Args &&...args);

template <basic_fixed_string Fmt, typename... Args>
void        fast_io::fmt::printf(Args &&...args);

template <basic_fixed_string Fmt, typename... Args>
std::string fast_io::fmt::concat_std(Args &&...args);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>Fmt</code></td><td>Compilezeit-Format-Template</td><td>Formatstring-Literal in <code>&lt;...&gt;</code>: <code>{}</code>/<code>{:#x}</code>/<code>{:d}</code> bei <code>fmt::print</code>/<code>concat_std</code>; <code>%s</code>/<code>%d</code>/<code>%#X</code> bei <code>fmt::printf</code>.</td><td>Wird zur Compilezeit geprüft; Laufzeit-Strings als Funktionsargument scheitern beim Übersetzen.</td></tr>
      <tr><td><code>args...</code></td><td>Ausgabe- / Formatargumente</td><td>Optionaler führender Ausgabestrom (passende Zeichenbreite), gefolgt von Werten oder <code>mnp::*</code>-Wrappern.</td><td><code>io::println</code> hängt <code>'\n'</code> an; bei <code>fmt::print</code>/<code>printf</code> gehört <code>\n</code> direkt in <code>Fmt</code>.</td></tr>
      <tr><td><code>targets...</code></td><td>Veränderbare Scan-Ziele</td><td>Optionaler führender Eingabestrom (z. B. <code>ibuf_file</code>, <code>ibuffer_view</code>), gefolgt von Variablen oder Helfern wie <code>mnp::line_get(s)</code>.</td><td>Wirft <code>fast_io::error</code> bei Dateiende oder Syntaxfehler.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>void</code> bei <code>print</code>/<code>println</code>/<code>printf</code>/<code>scan</code>; vollständiger <code>std::string</code> bei <code>fast_io::concat_std</code> und <code>fast_io::fmt::concat_std</code>.</div>
  <div class="throws"><strong>Wirft:</strong> <code>fast_io::error</code> bei System-E/A- oder Scan-Fehlern sowie Allokator-Ausnahmen bei String-Wachstum.</div>
</div>
</div>

<h2 id="compiled-migration">6. Kompiliertes &amp; verifiziertes Migrationsbeispiel</h2>
<p>Dieses Programm kombiniert <code>io::println</code>, <code>mnp::*</code>, <code>fast_io::concat_std</code>, Compilezeit-<code>fmt::print</code>, <code>fmt::printf</code>, <code>fmt::concat_std</code> und <code>io::scan</code>. Übersetzt und ausgeführt mit <code>g++ -std=c++26 -O2 -Wall -Wextra -I include -pthread</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="migrating_demo.cc">
#include <array>
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_dsal/string.h>
#include <fast_io_format/format.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace fmt = fast_io::fmt;

int main()
{
	int port{8080};
	double ratio{0.875};
	std::string host{"localhost"};

	io::println("connect ", host, ":", port, " ratio=", mnp::fixed(ratio, 2), " flags=", mnp::hex0x(0x2a));
	auto s1 = fast_io::concat_std(host, ":", port, " flags=", mnp::hex0xupper(0x2a));
	io::println("concat_std: ", s1);

	fmt::print<"fmt::print -> {}:{:d} hex={:#x}\n">(host, port, 42);
	fmt::printf<"fmt::printf -> %s:%d hex=%#X\n">(host, port, 42);
	auto s2 = fmt::concat_std<"{}:{}">("127.0.0.1", port);
	io::println("fmt::concat_std: ", s2);

	std::string_view input_sv{"  1024 3.25 ready"};
	fast_io::ibuffer_view ibv{input_sv};
	int a{};
	double b{};
	std::string status;
	io::scan(ibv, a, b, status);
	io::println("scanned: a=", a, " b=", b, " status=", status);
}
</script>
<script type="text/x-code" data-lang="text" data-title="Beobachtete Ausgabe">
connect localhost:8080 ratio=0.88 flags=0x2a
concat_std: localhost:8080 flags=0X2A
fmt::print -> localhost:8080 hex=0x2a
fmt::printf -> localhost:8080 hex=0X2A
fmt::concat_std: 127.0.0.1:8080
scanned: a=1024 b=3.25 status=ready
</script>

<div class="callout note">
  <p class="callout-title">Wie funktioniert das intern?</p>
  <p>Lesen Sie als Nächstes <a href="#/tut-output">Ausgabe mit io::print</a> und <a href="#/tut-format">Formatierung mit mnp::*</a>. Details dazu, wie Compilezeit-Formatstrings auf direkte E/A abgebildet werden oder wie bestehende <code>FILE*</code>-/<code>std::streambuf</code>-Handles angebunden werden, finden Sie in <a href="#/print">Print-Dispatch</a> und <a href="#/legacy">Interop mit FILE* / iostream</a>.</p>
</div>
`
});
