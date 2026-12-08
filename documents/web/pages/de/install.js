FIO.page('de', 'install', {
  title: 'Installation, Compiler & CMake',
  lead: 'Binden Sie fast_io ohne vorherigen Bibliotheks-Build in jedes C++20-Projekt ein: Compiler-Mindestanforderungen prüfen, -I include oder CMake einrichten, Hosted- vs. Freestanding-Header wählen und Toolchain testen.',
  badges: [
    { text: 'Header-only', kind: 'ok' },
    { text: 'C++20+', kind: 'info' },
    { text: 'CMake >= 3.15', kind: 'info' }
  ],
  html: String.raw`
<h2 id="requirements">1. Unterstützte Compiler &amp; Plattform-Mindeststände</h2>
<p><code>fast_io</code> ist eine reine Header-Bibliothek für C++20 und neuer. Sie müssen weder eine statische <code>.a</code>/<code>.lib</code> noch eine dynamische <code>.so</code>/<code>.dll</code> bauen — legen Sie einfach das Verzeichnis <code>include/</code> auf Ihren Include-Pfad und kompilieren Sie mit C++20 oder neuer.</p>
<div class="table-wrap">
  <table>
    <thead><tr><th>Komponente</th><th>Mindestversion</th><th>Empfohlene Flags &amp; Hinweise</th></tr></thead>
    <tbody>
      <tr><td>GCC</td><td>GCC 15 oder neuer</td><td><code>-std=c++20</code> / <code>-std=c++23</code> / <code>-std=c++26</code>; für Threads/Parallelität <code>-pthread</code> ergänzen</td></tr>
      <tr><td>Clang</td><td>Clang 21 oder neuer</td><td>Funktioniert mit libstdc++ und libc++; unter POSIX für parallele Pools <code>-pthread</code> angeben</td></tr>
      <tr><td>MSVC</td><td>Visual Studio mit C++20</td><td><code>/std:c++20</code> (oder <code>/std:c++latest</code>), <code>/EHsc</code> und <code>/utf-8</code> empfohlen</td></tr>
      <tr><td>CMake</td><td>CMake 3.15 oder neuer</td><td>Einbindung per <code>INTERFACE</code>-Target oder Header-Installation über <code>cmake --install</code></td></tr>
      <tr><td>Zielsysteme</td><td>Linux, Windows, macOS, BSD, WASI, Bare-Metal</td><td>Saubere Trennung zwischen vollwertigen Hosted-Headern und Freestanding-Headern</td></tr>
    </tbody>
  </table>
</div>

<h2 id="direct-compile">2. Direkt kompilieren mit <code>-I include</code></h2>
<p>Wenn Sie <code>fast_io</code> heruntergeladen haben, geben Sie dem Compiler einfach den Pfad zu <code>include/</code> mit. Nutzen Sie Thread-Pools oder parallele E/A unter Linux/POSIX, fügen Sie immer <code>-pthread</code> hinzu.</p>
<div class="tabs">
  <div class="tab" data-label="GCC / Clang (Linux &amp; macOS)">
<script type="text/x-code" data-lang="sh" data-title="Direkter Aufruf mit g++ oder clang++">
# C++26 mit Warnungen und Thread-Unterstützung
g++ -std=c++26 -O2 -Wall -Wextra -I /path/to/fast_io/include -pthread main.cc -o app

# Oder mit Clang 21+
clang++ -std=c++26 -O2 -Wall -Wextra -I /path/to/fast_io/include -pthread main.cc -o app
</script>
  </div>
  <div class="tab" data-label="MSVC (Windows)">
<script type="text/x-code" data-lang="sh" data-title="Direkter Aufruf mit cl.exe">
cl /std:c++20 /O2 /EHsc /utf-8 /I C:\path\to\fast_io\include main.cc /Fe:app.exe
</script>
  </div>
</div>

<h2 id="cmake-setup">3. Einbindung über CMake (<code>&ge; 3.15</code>)</h2>
<p>Die Wurzeldatei <code>CMakeLists.txt</code> setzt C++20 und installiert das Verzeichnis <code>include/</code>. Definieren Sie in Ihrem eigenen Projekt ein <code>INTERFACE</code>-Target auf <code>include/</code> und linken Sie <code>Threads::Threads</code>, sobald Threads oder <code>fast_io::parallel</code> verwendet werden.</p>
<script type="text/x-code" data-lang="cmake" data-title="CMakeLists.txt für Ihr Projekt">
cmake_minimum_required(VERSION 3.15)
project(my_fast_io_app LANGUAGES CXX)

find_package(Threads REQUIRED)

add_library(fast_io INTERFACE)
target_include_directories(fast_io INTERFACE third_party/fast_io/include)
target_compile_features(fast_io INTERFACE cxx_std_20)

add_executable(my_app main.cc)
target_link_libraries(my_app PRIVATE fast_io Threads::Threads)
</script>
<p>Alternativ lassen sich die Header systemweit oder in ein Präfix installieren:</p>
<script type="text/x-code" data-lang="sh" data-title="Header mit CMake installieren">
cmake -B build -S /path/to/fast_io -DCMAKE_INSTALL_PREFIX=/usr/local
cmake --install build
</script>

<h2 id="headers-freestanding">4. Hosted- vs. Freestanding-Header &amp; Makro-Schalter</h2>
<p><code>fast_io</code> schichtet seine Einstiegs-Header sauber nach Abhängigkeiten. Reguläre Anwendungen nutzen <code>&lt;fast_io.h&gt;</code>, während Kernel oder Embedded-Ziele ohne Heap und Betriebssystem-Laufzeit direkt auf die Kernschicht zugreifen können:</p>
<div class="table-wrap">
  <table>
    <thead><tr><th>Header</th><th>Umgebung</th><th>Enthaltene Funktionen</th></tr></thead>
    <tbody>
      <tr><td><code>&lt;fast_io.h&gt;</code></td><td>Hosted OS (Standard)</td><td>Konsolen-E/A (<code>io::print</code>, <code>io::println</code>, <code>io::scan</code>, <code>io::perr</code>), Dateien, Speicher-Views, Threads sowie <code>concat_std</code> (wenn <code>&lt;string&gt;</code> davor eingebunden wird).</td></tr>
      <tr><td><code>&lt;fast_io_device.h&gt;</code></td><td>Hosted OS</td><td>Gepufferte und sperrbare Dateitypen: <code>obuf_file</code>, <code>ibuf_file</code>, <code>iobuf_file</code>, <code>dir_file</code>, Pipes und Sockets.</td></tr>
      <tr><td><code>&lt;fast_io_format/format.h&gt;</code></td><td>Hosted &amp; Freestanding</td><td>Optionales Compilezeit-Format-Frontend (<code>fast_io::fmt::print&lt;"{}"&gt;</code>, <code>fmt::printf</code>, <code>fmt::concat_std</code>).</td></tr>
      <tr><td><code>&lt;fast_io_freestanding.h&gt;</code></td><td>Freestanding mit Allokator/Exceptions</td><td>Gepufferte Ströme, Gleitkommaformatierung, Kodierungsfilter und Coroutine-Helfer ohne Dateisystemaufrufe.</td></tr>
      <tr><td><code>&lt;fast_io_core.h&gt;</code></td><td>Striktes Freestanding</td><td>Ganzzahl-/Textformatierung, <code>io::parse_by_scan</code> und Speicherregionen (<code>oregion_view</code>, <code>io::rprint</code>) ganz ohne Heap oder Ausnahmen.</td></tr>
    </tbody>
  </table>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp" data-title="Präprozessor-Schalter &amp; Verifikationsfunktionen">
// Schalter VOR #include <fast_io.h> definieren (oder per -D übergeben):
#define FAST_IO_DISABLE_DEBUG_PRINT      // Entfernt io::debug_print*-Ausgaben
// #define FAST_IO_DISABLE_FLOATING_POINT // Spart Gleitkomma-Code auf reinen Integer-Zielen

#include <string>
#include <fast_io.h>

// Funktionen aus den beiden Testprogrammen unten:
void        fast_io::io::println(Args &&...args);
std::string fast_io::concat_std(Args &&...args);
std::size_t fast_io::io::rprint(Reg &&reg, Pos pos, Args &&...args);
std::size_t fast_io::io::rprint(Reg &&reg, Off off, SeekDir sdir, Args &&...args);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Makro / Parameter</th><th>Typ / Art</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>FAST_IO_DISABLE_DEBUG_PRINT</code></td><td>Makro-Schalter</td><td>Deaktiviert <code>io::debug_print</code>, <code>debug_println</code>, <code>debug_perr</code> und <code>debug_perrln</code>, sofern vor <code>&lt;fast_io.h&gt;</code> definiert.</td><td>Ideal für Release-Builds, um Diagnoseausgaben komplett abzuschalten.</td></tr>
      <tr><td><code>FAST_IO_DISABLE_FLOATING_POINT</code></td><td>Makro-Schalter</td><td>Blendet Gleitkomma-Formatierung und -Parsing für extrem kompakte Integer-Targets aus.</td><td>Standardmäßig nicht gesetzt (volle IEEE-754-Unterstützung aktiv).</td></tr>
      <tr><td><code>FAST_IO_ENABLE_HOSTED_FEATURES</code></td><td>Makro-Schalter</td><td>Erzwingt Hosted-Funktionen, auch wenn die Standardbibliothek als freestanding markiert ist.</td><td>Nur für spezielle Cross-Compiler-Toolchains nötig.</td></tr>
      <tr><td><code>args...</code></td><td>Druckbare Werte</td><td>Zahlen, Strings, Views oder <code>mnp::*</code>-Formatierer für <code>println</code> / <code>concat_std</code> / <code>rprint</code>.</td><td>Verarbeitung von links nach rechts; <code>println</code> hängt einen Zeilenumbruch an.</td></tr>
      <tr><td><code>reg, pos / off, sdir</code></td><td>Speicherregion, Koordinate</td><td>Zielregion (z. B. <code>fast_io::oregion_view</code>) und Koordinate (nicht-negativer Versatz, <code>mnp::beg</code>/<code>mnp::end</code> oder <code>(off, seek_beg/seek_end)</code>; <code>cur</code> ist bei Region unzulässig).</td><td>Läuft freestanding mit <code>&lt;fast_io_core.h&gt;</code>; gibt das absolute Endoffset zurück.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Build-Ergebnis:</strong> Freestanding-Objekte kompilieren sauber mit <code>-ffreestanding -fno-exceptions -fno-rtti</code>; Hosted-Programme linken regulär gegen C++-Laufzeit und optional <code>-pthread</code>.</div>
  <div class="throws"><strong>Compiler-Diagnose:</strong> Bei Standards älter als C++20 bricht das Einbinden sofort mit einer klaren Fehlermeldung ab.</div>
</div>
</div>

<div class="callout tip">
  <p class="callout-title">&lt;string&gt; immer vor &lt;fast_io.h&gt; einbinden</p>
  <p><code>fast_io</code> prüft, ob Sie zuvor <code>&lt;string&gt;</code> oder <code>&lt;string_view&gt;</code> eingebunden haben, damit schlanke Programme keine unnötigen Standard-Header mitziehen. Steht <code>#include &lt;string&gt;</code> über <code>#include &lt;fast_io.h&gt;</code>, stehen <code>std::string</code>-Ein-/Ausgabe und <code>concat_std</code> sofort bereit.</p>
</div>

<h2 id="verify-toolchain">5. Toolchain direkt überprüfen</h2>
<p>Testen Sie Ihren Compiler mit einem der folgenden Beispiele. Beide Programme wurden mit GCC 15.2 übersetzt und geprüft:</p>

<script type="text/x-code" data-lang="cpp" data-title="verify_hosted.cc (Hosted C++26 Test)">
#include <string>
#include <string_view>
#include <fast_io.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

int main()
{
	std::string label{"fast_io"};
	auto msg = fast_io::concat_std("Toolchain OK: ", label, " C++", 20, "+ hex=", mnp::hex0xupper(2026));
	io::println(msg);
}
</script>
<script type="text/x-code" data-lang="text" data-title="Ausgabe (g++ -std=c++26 -O2 -I include -pthread)">
Toolchain OK: fast_io C++20+ hex=0X7EA
</script>

<script type="text/x-code" data-lang="cpp" data-title="verify_freestanding.cc (ohne Exceptions, RTTI und Heap)">
#include <fast_io_core.h>
#include <array>

int main()
{
	std::array<char, 32> buf{};
	fast_io::oregion_view reg{buf.data(), buf.size()};
	auto end = fast_io::io::rprint(reg, 0u, "fs=", fast_io::mnp::hex0x(42u));
	return end == 7u ? 0 : 1;
}
</script>
<script type="text/x-code" data-lang="sh" data-title="Beobachteter Freestanding-Check">
g++ -std=c++20 -O2 -ffreestanding -fno-exceptions -fno-rtti -Wall -Wextra -I include -c verify_freestanding.cc -o verify_freestanding.o
# Exit-Code: 0
</script>

<div class="callout note">
  <p class="callout-title">Wie funktioniert das intern?</p>
  <p>Wie die fünf Header-Schichten ohne Laufzeit-Overhead aufeinander aufbauen, erfahren Sie in <a href="#/architecture">Schichtarchitektur der Header</a> sowie in der <a href="#/header-map">Header-Übersicht</a>. Für Ihr erstes vollständiges Programm geht es weiter zum <a href="#/quickstart">Schnellstart</a>.</p>
</div>
`
});
