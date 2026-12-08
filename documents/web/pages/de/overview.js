FIO.page('de', 'overview', {
  title: 'fast_io Dokumentation',
  lead: 'Klar getrenntes Handbuch für Anwender der Bibliothek und Entwickler eigener Erweiterungen.',
  badges: [
    { text: 'C++20', kind: 'info' },
    { text: 'Header-only', kind: 'ok' }
  ],
  html: String.raw`
<div class="hero">
  <h1 class="hero-title">Direkte, schnelle, klare <span class="grad">fast_io</span> Doku</h1>
  <p>Eine reine Header-Bibliothek für C++20-E/A: direkte Betriebssystemaufrufe für Konsole, Dateien, Anker-Positionierung, Speicherregionen, Async, Threads und transaktionales Schreiben.</p>
  <div class="hero-actions">
    <a class="btn primary" href="#/quickstart">Zum Benutzerhandbuch →</a>
    <a class="btn" href="#/cdp-intro">Zur Entwicklerdoku →</a>
  </div>
</div>

<div class="stats">
  <div class="stat"><b>Header-only</b><span>Keine statische Bibliothek bauen — einfach einbinden</span></div>
  <div class="stat"><b>Direkte Syscalls</b><span>Ohne unnötige globale Locks oder Doppelpufferung</span></div>
  <div class="stat"><b>Einheitlicher Aufruf</b><span>Ein Interface für Konsole, Dateien, Speicher &amp; Strings</span></div>
</div>

<h2 id="entry">Passenden Einstieg wählen</h2>
<p>Diese Dokumentation ist bewusst zweigeteilt: Im <strong>Benutzerhandbuch</strong> lernen Sie alltägliche Aufgaben wie Ausgaben, Dateien und Nebenläufigkeit ohne internen Template-Ballast. Die <strong>Entwicklerdoku</strong> erklärt Architektur, eigene Erweiterungen und Algorithmen.</p>

<div class="entry-grid">
  <a class="entry-card" href="#/quickstart">
    <div class="ec-top"><span class="ec-badge">Benutzerhandbuch · Für Anwender</span></div>
    <div class="ec-title">Programme mit fast_io schreiben</div>
    <p>Aufgabenorientierte Anleitungen rund um alltägliche Funktionen, ganz ohne Vorkenntnisse über interne Bibliothekskonzepte:</p>
    <ul>
      <li>Text und Zahlen einfach mit <code>io::println</code> und <code>io::scan</code> ein- und ausgeben</li>
      <li>Zahlenbasis, Genauigkeit und Spalten mit <code>mnp::*</code> sowie Strings mit <code>concat_std</code> bauen</li>
      <li>Dateien öffnen, mit verankertem <code>pprint</code> gezielt schreiben und Speicherregionen nutzen</li>
      <li>Nach Bedarf asynchrone, parallele und ausfallsichere transaktionale E/A zuschalten</li>
    </ul>
    <span class="ec-cta">Benutzerhandbuch öffnen (#/quickstart) →</span>
  </a>

  <a class="entry-card dev" href="#/cdp-intro">
    <div class="ec-top"><span class="ec-badge">Entwicklerdoku · Für Erweiterer &amp; Mitwirkende</span></div>
    <div class="ec-title">Design &amp; Erweiterungsmechanik</div>
    <p>Tiefe Einblicke für alle, die eigene Typen druckbar machen, neue Geräte anbinden oder die Algorithmen im Detail verstehen möchten:</p>
    <ul>
      <li>Warum konzeptgetriebene Instanziierung virtuelle Basisklassen ersetzt und wie Header schichten</li>
      <li>Konzepthierarchie, statische Dispatch-Graphen und schnelle Formatierungspfade</li>
      <li>Schritt-für-Schritt-Anbindung eigener Strukturen und benutzerdefinierter Geräte</li>
      <li>S·P·R-Modelle, sechs Dateischichten, numerische Algorithmen, Lean-4-Beweise &amp; Benchmarks</li>
    </ul>
    <span class="ec-cta">Entwicklerdoku öffnen (#/cdp-intro) →</span>
  </a>
</div>

<h2 id="hello">Ausgabe &amp; String-Verkettung in 15 Zeilen</h2>
<p>Binden Sie in gehosteten Programmen Standard-String-Header vor <code>&lt;fast_io.h&gt;</code> ein. Das folgende Programm wurde mit <code>g++ -std=c++26 -O2 -pthread</code> kompiliert und getestet:</p>

<script type="text/x-code" data-lang="cpp" data-title="hello.cc">
#include <string>
#include <string_view>
#include <fast_io.h>

int main()
{
	using namespace fast_io::io;
	std::string name{"fast_io"};
	int year{2026};
	println("Hello, ", name, "! (", year, ")");
	auto text = fast_io::concat_std("lines=", 3, ", ready=true");
	println(text);
}
</script>

<script type="text/x-code" data-lang="text" data-title="Ausgabe">
Hello, fast_io! (2026)
lines=3, ready=true
</script>

<h2 id="choose-path">Direkt nach Aufgabe springen</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>Was möchten Sie tun?</th><th>Empfohlene Seite</th><th>Bereich</th></tr></thead>
  <tbody>
    <tr><td>C++20-Compiler, CMake oder Include-Pfad einrichten</td><td><a href="#/install">Installation &amp; CMake</a></td><td>Benutzerhandbuch</td></tr>
    <tr><td>Zahlen, Hex-Werte, Gleitkommazahlen und Tabellen formatieren</td><td><a href="#/tut-output">Ausgabe (io::print)</a> · <a href="#/tut-format">Formatierung mit mnp::*</a></td><td>Benutzerhandbuch</td></tr>
    <tr><td>Gezielt relativ zu Dateianfang, Cursor oder Dateiende schreiben</td><td><a href="#/tut-positioned">Positionierter Zugriff &amp; Anker</a> · <a href="#/memory-file-anim">Animation</a></td><td>Benutzerhandbuch</td></tr>
    <tr><td>Manipulatoren interaktiv testen und Aufrufe prüfen</td><td><a href="#/playground">Interaktive E/A-Spielwiese</a></td><td>Benutzerhandbuch</td></tr>
    <tr><td>Compilezeit-Dispatch verstehen oder eigene Typen erweitern</td><td><a href="#/cdp-intro">Konzeptgetriebenes Design</a> · <a href="#/custom-types">Eigene Typen</a></td><td>Entwicklerdoku</td></tr>
  </tbody>
</table>
</div>

<h2 id="basics">Vier Dinge vor dem ersten Kompilieren</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>Häufige Frage</th><th>So funktioniert es in fast_io</th><th>Weiterlesen</th></tr></thead>
  <tbody>
    <tr><td>Muss ich eine Bibliothek linken?</td><td>Nein. <code>fast_io</code> ist header-only — es reicht, <code>include/</code> als Include-Pfad ab C++20 einzubinden.</td><td><a href="#/install">Installation &amp; CMake</a></td></tr>
    <tr><td>Warum <code>&lt;string&gt;</code> vor <code>&lt;fast_io.h&gt;</code> einbinden?</td><td>Dadurch erkennt <code>fast_io</code> gezielt die von Ihnen genutzten Standard-String-Typen ohne Zwangs-Includes.</td><td><a href="#/quickstart">Schnellstart</a></td></tr>
    <tr><td>Warum <code>fast_io::concat_std</code> statt <code>concat</code>?</td><td>Das ältere <code>fast_io::concat</code> ist veraltet; nutzen Sie <code>concat_std</code> oder <code>concat_fast_io</code>.</td><td><a href="#/tut-strings">Strings &amp; Verkettung</a></td></tr>
    <tr><td>Wie werden Fehler gemeldet?</td><td>E/A-Fehler werfen <code>fast_io::error</code>; bei <code>io::scan</code> lässt sich Erfolg direkt per Rückgabewert prüfen.</td><td><a href="#/tut-input">Eingabe mit io::scan</a></td></tr>
  </tbody>
</table>
</div>

<h2 id="platforms">Unterstützte Compiler &amp; Zielplattformen</h2>
<p><code>fast_io</code> setzt mindestens C++20 voraus und läuft sowohl in regulären Desktop-/Server-Umgebungen unter Linux und Windows als auch freestanding ohne Betriebssystem-Laufzeit.</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Anforderung</th><th>Unterstützter Stand</th><th>Hinweis</th></tr></thead>
  <tbody>
    <tr><td>C++-Standard</td><td>C++20 oder neuer</td><td>Ausgelegt für GCC <code>&ge; 15</code>, Clang <code>&ge; 21</code> und MSVC</td></tr>
    <tr><td>Zielumgebungen</td><td>Linux, Windows (hosted) sowie Freestanding</td><td>Kernformatierung und Speicherregionen kommen ohne Heap aus</td></tr>
    <tr><td>Build-System</td><td>CMake <code>&ge; 3.15</code> oder direktes Include-Verzeichnis</td><td>Reine Header-Bibliothek unter <code>include/</code></td></tr>
  </tbody>
</table>
</div>

<h2 id="next-steps">Empfohlene Lesereihenfolge</h2>
<div class="grid-3">
  <a class="card link" href="#/tut-output">
    <h4>1. Konsole &amp; Formatierung</h4>
    <p>Nutzen Sie <code>println</code>, <code>scan</code> und <code>mnp::hex</code> / <code>fixed</code> / <code>width</code> ohne klebrige Format-Flags.</p>
  </a>
  <a class="card link" href="#/tut-files">
    <h4>2. Dateien, Anker &amp; Speicher</h4>
    <p>Öffnen Sie Dateien, schreiben Sie ab <code>mnp::beg</code>/<code>cur</code>/<code>end</code> gezielt oder arbeiten Sie auf Speicher-Views.</p>
  </a>
  <a class="card link" href="#/tut-async">
    <h4>3. Async, Parallel &amp; Tx</h4>
    <p>Fügen Sie bei Bedarf einfach <code>mnp::async</code>, <code>mnp::parallel</code> oder <code>mnp::tx::durable</code> in den Aufruf ein.</p>
  </a>
</div>
<ol class="steps">
  <li><strong>Toolchain prüfen:</strong> <a href="#/install">Installation &amp; CMake</a> ansehen und <a href="#/quickstart">Schnellstart</a> ausführen (oder <a href="#/migrating">Migration</a> für Umsteiger).</li>
  <li><strong>Tägliche Text-E/A beherrschen:</strong> Nacheinander <a href="#/tut-output">Ausgabe</a>, <a href="#/tut-input">Eingabe</a>, <a href="#/tut-format">mnp::*-Formatierung</a> und <a href="#/tut-strings">Strings &amp; Verkettung</a> lesen.</li>
  <li><strong>Dateien, Speicher &amp; Fortgeschrittenes:</strong> Über <a href="#/tut-files">Dateien</a> und <a href="#/tut-positioned">Anker-Zugriff</a> weiter zu <a href="#/tut-async">Async</a>, <a href="#/tut-parallel">Parallel</a> und <a href="#/tut-transactions">Transaktionen</a>.</li>
  <li><strong>Jederzeit zur Entwicklerdoku wechseln:</strong> Der Umschalter oben in der Seitenleiste wechselt nahtlos zwischen <em>Benutzerhandbuch</em> und <em>Entwicklerdoku</em>.</li>
</ol>
`
});
