FIO.page('de', 'quickstart', {
  title: 'Schnellstart: Erstes Programm',
  lead: 'Schreiben Sie Schritt für Schritt Ihr erstes fast_io-Programm: korrekte Header-Reihenfolge wählen, auf dem Terminal ausgeben, Eingaben mit io::scan lesen, Dateien gepuffert oder temporär nutzen und fast_io::error abfangen.',
  badges: [
    { text: 'Schritt für Schritt', kind: 'ok' },
    { text: 'Dateien & Konsole', kind: 'info' }
  ],
  html: String.raw`
<h2 id="include-order">1. Die richtige Include-Reihenfolge wählen</h2>
<p>Bevor Sie Ihr erstes <code>main()</code> schreiben, merken Sie sich eine einfache Regel: Standardbibliothek-Header wie <code>&lt;string&gt;</code> und <code>&lt;string_view&gt;</code> müssen immer <strong>vor</strong> <code>&lt;fast_io.h&gt;</code> stehen. Für gepufferte Dateien (<code>obuf_file</code>, <code>ibuf_file</code>) binden Sie zusätzlich <code>&lt;fast_io_device.h&gt;</code> ein.</p>
<script type="text/x-code" data-lang="cpp" data-title="Empfohlener Include-Kopf">
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
</script>

<div class="callout warn">
  <p class="callout-title">&lt;string&gt; vor &lt;fast_io.h&gt; einbinden</p>
  <p>Steht <code>&lt;fast_io.h&gt;</code> vor <code>&lt;string&gt;</code>, erkennt die Bibliothek <code>std::string</code> beim Kompilieren noch nicht, sodass Drucken oder Einlesen von <code>std::string</code> fehlschlägt. Steht <code>&lt;string&gt;</code> zuerst, klappt alles automatisch.</p>
</div>

<h2 id="hello-io">2. Schritt 1: Terminal- und Fehlerausgabe (<code>io::print</code>, <code>io::println</code>, <code>io::perrln</code>)</h2>
<p>Rufen Sie <code>fast_io::io::println(...)</code> auf, um Literale, Zahlen und Strings mit Zeilenumbruch auf die Standardausgabe zu schreiben, oder <code>fast_io::io::perrln(...)</code> für Diagnosemeldungen auf die Standardfehlerausgabe.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::io::print(Args &&...args);
void fast_io::io::println(Args &&...args);
void fast_io::io::perrln(Args &&...args);

// Mit explizitem Ziel: Ausgabestrom oder Datei als erstes Argument übergeben
void fast_io::io::println(OutStream &&out, Args &&...args);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>out</code></td><td>Ausgabestrom / Datei</td><td>Optionales erstes Argument wie <code>obuf_file</code>, <code>native_file</code>, <code>fast_io::out()</code> oder <code>fast_io::err()</code>.</td><td>Ohne Angabe schreiben <code>print</code>/<code>println</code> auf Standardausgabe und <code>perrln</code> auf Standardfehler.</td></tr>
      <tr><td><code>args...</code></td><td>Druckbare Werte</td><td>Null oder mehr Werte (Ganzzahlen, Gleitkommazahlen, <code>std::string</code>, Literale oder <code>mnp::*</code>-Formatierer).</td><td>Ausgabe von links nach rechts; <code>println</code> und <code>perrln</code> hängen genau ein <code>'\n'</code> an.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>void</code>. Auf gepufferten Strömen wie <code>obuf_file</code> wird zunächst im RAM gepuffert; auf <code>fast_io::out()</code> oder bei <code>perrln</code> wird direkt ausgegeben.</div>
  <div class="throws"><strong>Wirft:</strong> <code>fast_io::error</code>, falls das Schreiben oder Leeren des Puffers auf Betriebssystemebene fehlschlägt.</div>
</div>
</div>

<h2 id="scan-input">3. Schritt 2: Eingaben sauber mit <code>io::scan</code> lesen</h2>
<p><code>fast_io::io::scan</code> liest durch Leerraum getrennte Felder von der Standardeingabe (oder aus einem expliziten Eingabestrom) direkt in Ihre Variablen — ganz ohne fehleranfällige <code>%d</code>-Formatstrings und ohne stilles Ignorieren von Lesefehlern.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::io::scan(Targets &&...targets);
void fast_io::io::scan(InStream &&in, Targets &&...targets);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>in</code></td><td>Eingabestrom / Datei</td><td>Optionales erstes Argument wie <code>ibuf_file</code>, <code>ibuffer_view</code>, <code>fast_io::in()</code> oder <code>fast_io::c_stdin()</code>.</td><td>Ohne Angabe wird von der Standardeingabe gelesen.</td></tr>
      <tr><td><code>targets...</code></td><td>Veränderbare Ziele oder Scan-Helfer</td><td>Variablen (<code>int</code>, <code>double</code>, <code>std::string</code>) oder Helfer wie <code>mnp::line_get(s)</code> und <code>mnp::hex_get(x)</code>.</td><td>Überspringt vor jedem Feld führenden Leerraum; <code>std::string</code> endet am nächsten Leerzeichen.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>void</code>. Alle erkannten Werte stehen direkt in den übergebenen Variablen.</div>
  <div class="throws"><strong>Wirft:</strong> <code>fast_io::error</code> bei Dateiende (<code>parse_code::end_of_file</code>), ungültiger Syntax (<code>parse_code::invalid</code>) oder Überlauf (<code>parse_code::overflow</code>).</div>
</div>
</div>

<script type="text/x-code" data-lang="cpp" data-title="Von Standardeingabe lesen (echo 'Bob 3' | ./app)">
#include <string>
#include <fast_io.h>

int main()
{
	using namespace fast_io::io;
	std::string name;
	int count{};
	scan(name, count);
	println("Hello, ", name, "! items=", count);
}
</script>
<script type="text/x-code" data-lang="text" data-title="Beobachtete Ausgabe (stdin = 'Bob 3\n')">
Hello, Bob! items=3
</script>

<h2 id="files-temp">4. Schritt 3: Dateien schreiben &amp; lesen (<code>obuf_file</code>, <code>ibuf_file</code>, <code>native_file</code>, <code>io_temp</code>)</h2>
<p>Für alltägliche Dateien greifen Sie zu <code>fast_io::obuf_file</code> (gepuffertes Schreiben) und <code>fast_io::ibuf_file</code> (gepuffertes Lesen). Wenn Sie ungepufferte Kontrolle oder eine anonyme temporäre Datei brauchen, die beim Schließen automatisch verschwindet, nutzen Sie <code>fast_io::native_file</code> mit <code>fast_io::io_temp</code>.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Häufige Datei-Konstruktoren (RAII: beim Verlassen des Scopes automatisch geleert und geschlossen):
fast_io::obuf_file out_file(filename, fast_io::open_mode om = fast_io::open_mode::out,
                            fast_io::perms pm = static_cast<fast_io::perms>(436));
fast_io::ibuf_file in_file(filename, fast_io::open_mode om = fast_io::open_mode::in,
                           fast_io::perms pm = static_cast<fast_io::perms>(436));
fast_io::native_file temp_file(fast_io::io_temp);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Werte</th><th>Bedeutung</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>filename</code></td><td>String-Literal, <code>std::string</code>, <code>u8string</code> oder <code>mnp::os_c_str(ptr)</code></td><td>Pfad zur zu öffnenden oder anzulegenden Datei.</td><td>Rohe <code>char const*</code>-Variablen müssen mit <code>mnp::os_c_str(ptr)</code> umschlossen werden.</td></tr>
      <tr><td><code>om</code></td><td><code>fast_io::open_mode</code>-Bitmaske</td><td>Mit <code>|</code> kombinierbar: <code>in</code>, <code>out</code>, <code>app</code> (Anhängen), <code>trunc</code> (Leeren), <code>creat</code> (Anlegen), <code>excl</code> (Fehler falls vorhanden), <code>text</code>.</td><td><code>obuf_file</code> ergänzt automatisch <code>out</code>, <code>ibuf_file</code> ergänzt <code>in</code>.</td></tr>
      <tr><td><code>pm</code></td><td><code>fast_io::perms</code></td><td>POSIX-Dateirechte beim Neu-Anlegen einer Datei.</td><td>Standardwert ist <code>0644</code> (<code>436</code>).</td></tr>
      <tr><td><code>io_temp</code></td><td><code>fast_io::io_temp_t</code>-Tag</td><td>Erzeugt eine anonyme temporäre Betriebssystem-Datei.</td><td>Wird beim Schließen des Objekts automatisch vom System entfernt.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Besitzendes RAII-Dateiobjekt; gepufferte Ausgabedateien schreiben im Destruktor alle offenen Bytes heraus.</div>
  <div class="throws"><strong>Wirft:</strong> <code>fast_io::error</code>, wenn das Öffnen, Erzeugen oder Lesen scheitert.</div>
</div>
</div>

<h2 id="error-handling">5. Schritt 4: Fehler sauber mit <code>try</code> / <code>catch (fast_io::error)</code> behandeln</h2>
<p><code>fast_io</code> meldet Laufzeitfehler einheitlich über den kompakten Ausnahmetyp <code>fast_io::error</code>. Umschließen Sie Datei- und Eingabezugriffe einfach mit <code>try</code> / <code>catch</code>:</p>
<ol class="steps">
  <li><strong>Systemfehler direkt ausgeben:</strong> Übergeben Sie das gefangene <code>fast_io::error</code> an <code>io::perrln(e)</code>, um die OS-Fehlermeldung (etwa <code>No such file or directory</code>) auszugeben.</li>
  <li><strong>Scan-Ursachen unterscheiden:</strong> Prüfen Sie <code>e == fast_io::parse_code::end_of_file</code>, <code>fast_io::parse_code::invalid</code> oder <code>fast_io::parse_code::overflow</code>, um Dateiende oder Syntaxfehler gezielt abzufangen.</li>
  <li><strong>Nicht-werfendes Parsen auf Speicherbereichen?</strong> Dafür steht <a href="#/tut-input"><code>io::parse_by_scan</code></a> mit direktem Rückgabecode bereit.</li>
</ol>

<h2 id="walkthrough">6. Vollständiges Schnellstart-Programm (kompiliert &amp; geprüft)</h2>
<p>Dieses Programm kombiniert gepuffertes Schreiben, Einlesen, EOF-Behandlung, eine anonyme <code>io_temp</code>-Datei und Fehlerbehandlung. Übersetzt und ausgeführt mit <code>g++ -std=c++26 -O2 -Wall -Wextra -I include -pthread</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="quickstart_demo.cc">
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

int main()
{
	// 1. Text in eine gepufferte Datei schreiben (RAII leert und schließt am Scope-Ende)
	{
		fast_io::obuf_file out_file{"scores.txt", fast_io::open_mode::out | fast_io::open_mode::trunc};
		io::println(out_file, "Alice ", 98.5, " ", 7);
	}

	// 2. Werte mit io::scan aus der gepufferten Datei einlesen
	{
		fast_io::ibuf_file in_file{"scores.txt"};
		std::string name;
		double score{};
		int rank{};
		io::scan(in_file, name, score, rank);
		io::println("Loaded -> name=", name, " score=", score, " rank=", rank);

		// Weiterlesen nach Dateiende wirft fast_io::error passend zu parse_code::end_of_file
		try
		{
			int extra{};
			io::scan(in_file, extra);
		}
		catch (fast_io::error e)
		{
			io::println("EOF caught: ", mnp::boolalpha(e == fast_io::parse_code::end_of_file));
		}
	}

	// 3. Anonyme temporäre Datei über io_temp anlegen
	fast_io::native_file scratch{fast_io::io_temp};
	io::println(scratch, "session=", 2026);
	std::string dumped;
	io::pscan(scratch, 0, mnp::whole_get(dumped));
	io::print("io_temp read back: ", dumped);

	// 4. Fehlgeschlagenes Öffnen sauber abfangen
	try
	{
		fast_io::ibuf_file missing{"missing_config.txt"};
	}
	catch (fast_io::error e)
	{
		io::perrln("Open failed: ", e);
	}
}
</script>
<script type="text/x-code" data-lang="text" data-title="Beobachtete Ausgabe (stdout + stderr)">
Loaded -> name=Alice score=98.5 rank=7
EOF caught: true
io_temp read back: session=2026
Open failed: No such file or directory
</script>

<div class="callout note">
  <p class="callout-title">Wie funktioniert das intern?</p>
  <p>Lesen Sie als Nächstes <a href="#/tut-output">Ausgabe mit io::print</a> oder <a href="#/tut-input">Eingabe mit io::scan</a>. Wenn Sie verstehen möchten, warum <code>fast_io</code> ohne virtuelle Basisklassen auskommt und wie zur Compilezeit der optimale I/O-Pfad gewählt wird, werfen Sie einen Blick in <a href="#/cdp-intro">Konzeptgetriebene Programmierung (CDP)</a>.</p>
</div>
`
});
