FIO.page('de', 'legacy', {
  title: 'Interop mit FILE* / iostream',
  lead: 'Integrieren Sie fast_io schrittweise neben bestehenden C-FILE*-APIs und C++-iostream-/std::filebuf-Codebasen mithilfe von c_file, c_io_observer, c_stdin/c_stdout/c_stderr, filebuf_file und filebuf_io_observer.',
  badges: [
    { text: 'Benutzerhandbuch', kind: 'ok' },
    { text: 'C- / C++-Interop', kind: 'info' }
  ],
  html: String.raw`
<h2 id="c-file-interop">1. C-<code>FILE*</code>-Ströme gemeinsam nutzen: <code>c_file</code> &amp; <code>c_io_observer</code></h2>
<p>Wenn eine bestehende Anwendung Schritt für Schritt umgestellt wird oder C-Bibliotheken ein <code>std::FILE*</code> erwarten, binden Sie <code>&lt;fast_io.h&gt;</code> (für <code>c_file</code> / <code>c_io_observer</code>) oder <code>&lt;fast_io_legacy.h&gt;</code> ein (enthält sowohl C- als auch C++-<code>filebuf</code>-Unterstützung). <code>fast_io::c_file</code> besitzt ein <code>std::FILE*</code> (abrufbar über <code>.fp</code>), während <code>fast_io::c_io_observer</code> ein bereits offenes <code>std::FILE*</code> ohne Besitzübernahme beobachtet.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::c_file cf(path_or_temp, open_mode...);
fast_io::c_io_observer obs{existing_fp};

// Standard-C-Strom-Observer (gepuffertes C-stdin / stdout / stderr):
auto in_obs  = fast_io::c_stdin();
auto out_obs = fast_io::c_stdout();
auto err_obs = fast_io::c_stderr();
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>path_or_temp</code></td><td>Pfad oder <code>fast_io::io_temp</code></td><td>Dateipfad, verzeichnisrelativer Pfad über <code>at(dir)</code> oder <code>fast_io::io_temp</code>.</td><td>Greifen Sie direkt auf <code>cf.fp</code> zu, um es an <code>std::fprintf</code> oder <code>std::fflush</code> zu übergeben.</td></tr>
      <tr><td><code>open_mode...</code></td><td>Optionaler Modus &amp; Rechte</td><td><code>fast_io::open_mode</code>-Bitmaske sowie optionales <code>fast_io::perms</code>.</td><td>Öffnet standardmäßig binärkompatibel; übergeben Sie <code>open_mode::text</code>, falls C-Textübersetzung gewünscht ist.</td></tr>
      <tr><td><code>existing_fp</code></td><td><code>std::FILE*</code></td><td>Jeder gültige offene C-Strom (z. B. aus einer C-Bibliothek oder <code>cf.fp</code>).</td><td><code>c_io_observer</code> ruft beim Verlassen des Scopes niemals <code>std::fclose</code> auf.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Besitzendes <code>c_file</code> oder nicht-besitzender <code>c_io_observer</code> — direkt verwendbar mit <code>io::print</code>, <code>io::println</code>, <code>io::scan</code> und <code>io::transmit</code>.</div>
  <div class="throws"><strong>Wirft:</strong> Öffnen von <code>c_file</code> wirft bei Fehlern <code>fast_io::error</code>; Observer-Erstellung ist <code>noexcept</code>.</div>
</div>
</div>

<div class="callout tip">
  <p class="callout-title">Vor dem Wechsel zwischen C-stdio und <code>fast_io</code> flushen</p>
  <p><code>fast_io::c_io_observer</code> arbeitet für maximalen Durchsatz direkt auf den internen Pufferzeigern von <code>FILE*</code>. Wenn Sie auf demselben Handle <code>io::println(cf, ...)</code> und <code>std::fprintf(cf.fp, ...)</code> mischen oder vor <code>std::rewind(cf.fp)</code> zurückspulen, rufen Sie zuvor stets <code>std::fflush(cf.fp)</code> auf, damit beide Schnittstellen synchron bleiben.</p>
</div>

<h2 id="filebuf-interop">2. C++-<code>std::filebuf</code> &amp; <code>std::fstream</code> einbinden: <code>filebuf_file</code> &amp; <code>filebuf_io_observer</code></h2>
<p>Binden Sie <code>&lt;fast_io_legacy.h&gt;</code> ein (und falls verwendet, stellen Sie <code>&lt;fstream&gt;</code> / <code>&lt;iostream&gt;</code> davor), um reibungslos mit C++-Standardströmen zu arbeiten. <code>fast_io::filebuf_file</code> verwaltet ein <code>std::filebuf*</code> unter <code>.fb</code>, das Sie direkt an ein <code>std::iostream</code> koppeln oder in ein bestehendes <code>std::fstream</code> verschieben können.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::filebuf_file fbf(path_or_temp, open_mode...);

// Muster A: std::iostream direkt an fbf.fb binden
std::iostream bound_stream(fbf.fb);

// Muster B: Geöffnetes filebuf_file in std::fstream verschieben und per filebuf_io_observer nutzen
std::fstream fs;
*fs.rdbuf() = std::move(*fbf.fb);
fast_io::filebuf_io_observer obs{fs.rdbuf()};
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>path_or_temp</code></td><td>Pfad oder <code>fast_io::io_temp</code></td><td>Dateipfad, <code>at(dir)</code>-Pfad oder <code>fast_io::io_temp</code>.</td><td>Ermöglicht sauberes Öffnen per <code>fast_io</code> (inkl. <code>io_temp</code> und POSIX/Win32-Flags) vor der Übergabe an <code>std::iostream</code>.</td></tr>
      <tr><td><code>open_mode...</code></td><td>Optionaler Modus &amp; Rechte</td><td><code>fast_io::open_mode</code>-Bitmaske sowie optionales <code>fast_io::perms</code>.</td><td>Folgt der einheitlichen Datei-Öffnungssemantik von <code>fast_io</code>.</td></tr>
      <tr><td><code>fbf.fb</code> / <code>fs.rdbuf()</code></td><td><code>std::filebuf*</code></td><td>Konkreter <code>std::filebuf*</code>-Zeiger für <code>filebuf_io_observer</code>.</td><td>Hinweis: Übergeben Sie einen konkreten <code>std::filebuf*</code> (<code>fbf.fb</code> oder <code>std::fstream::rdbuf()</code>), keinen generischen <code>std::streambuf*</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Besitzendes <code>filebuf_file</code> oder nicht-besitzender <code>filebuf_io_observer</code> für <code>io::print</code>, <code>io::println</code>, <code>io::scan</code> und <code>io::transmit</code>.</div>
  <div class="throws"><strong>Wirft:</strong> Öffnen von <code>filebuf_file</code> wirft <code>fast_io::error</code> bei Fehlern; <code>filebuf_io_observer</code> ist <code>noexcept</code>.</div>
</div>
</div>

<h2 id="layer-conversion">3. Welcher Interop-Wrapper passt zu Ihrer Migration?</h2>
<p>Wenn Sie heiße Ein-/Ausgabepfade in gewachsenen C/C++-Codebasen schrittweise beschleunigen wollen, können Sie für jede vorhandene Schnittstelle gezielt den passenden Brückentyp wählen:</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Bestehende API in Ihrer Codebasis</th><th>Empfohlener Wrapper</th><th>Regeln beim Mischen &amp; Synchronisieren</th></tr></thead>
  <tbody>
    <tr><td>Funktionen mit <code>FILE*</code> (<code>fprintf</code>, C-Plugins)</td><td><code>fast_io::c_file</code> / <code>c_io_observer</code></td><td><code>cf.fp</code> übergeben; vor Positionswechseln oder API-Übergängen <code>std::fflush(cf.fp)</code> aufrufen.</td></tr>
    <tr><td>Konsole <code>stdout</code> / <code>stderr</code> / <code>stdin</code></td><td><code>c_stdout()</code> / <code>c_stderr()</code> / <code>c_stdin()</code></td><td>Teilt sich bereits den C-Puffer mit <code>printf</code>; kein weiterer Wrapper nötig.</td></tr>
    <tr><td>Funktionen mit <code>std::istream&amp;</code> / <code>std::ostream&amp;</code></td><td><code>filebuf_file</code> + <code>std::iostream(fbf.fb)</code></td><td>Vor dem Seeken oder dem Wechsel zwischen <code>stream &lt;&lt;</code> und <code>io::scan</code> stets <code>stream.flush()</code> ausführen.</td></tr>
    <tr><td>Vorhandenes <code>std::fstream</code> / <code>std::ifstream</code> / <code>std::ofstream</code></td><td><code>filebuf_io_observer{fs.rdbuf()}</code></td><td>Lässt heiße Schleifen über <code>fast_io</code> laufen, während Altcode unverändert <code>fs</code> nutzt.</td></tr>
  </tbody>
</table>
</div>

<h2 id="compiled-example">4. Vollständiges kompiliertes Beispiel</h2>
<p>Kompiliert und ausgeführt mit <code>g++ -std=c++26 -O2 -I include -pthread</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_legacy_demo.cc">
#include <cstdio>
#include <fstream>
#include <iostream>
#include <string>
#include <fast_io_legacy.h>

namespace io = fast_io::io;

int main()
{
	// 1. C FILE* interoperability: c_file, c_io_observer & c_stdout()
	{
		fast_io::c_file cf(fast_io::io_temp);
		io::println(cf, "from_c_file ", 11);
		std::fflush(cf.fp);
		std::fprintf(cf.fp, "from_fprintf %d\n", 22);
		std::fflush(cf.fp);

		std::rewind(cf.fp);
		fast_io::c_io_observer obs{cf.fp};
		std::string s1, s2;
		int n1{}, n2{};
		io::scan(obs, s1, n1, s2, n2);
		io::println(fast_io::c_stdout(), "c_file: ", s1, "=", n1, ", ", s2, "=", n2);
	}

	// 2. C++ std::filebuf / iostream interop: bind std::iostream to filebuf_file
	{
		fast_io::filebuf_file fbf(fast_io::io_temp);
		std::iostream stream(fbf.fb);
		io::println(fbf, "fast_io_line ", 101);
		stream << "iostream_line " << 202 << '\n';
		stream.flush();

		stream.seekg(0);
		fast_io::filebuf_io_observer fb_obs{fbf.fb};
		std::string k1, k2;
		int v1{}, v2{};
		io::scan(fb_obs, k1, v1, k2, v2);
		io::println("filebuf_bound: ", k1, "=", v1, ", ", k2, "=", v2);
	}

	// 3. Moving an opened filebuf_file into std::fstream + using filebuf_io_observer
	{
		fast_io::filebuf_file fbf(fast_io::io_temp);
		std::fstream fs;
		*fs.rdbuf() = std::move(*fbf.fb);
		fast_io::filebuf_io_observer obs{fs.rdbuf()};
		io::println(obs, "moved_ok ", 303);
		fs << "stream_tail " << 404 << '\n';
		fs.flush();

		fs.seekg(0);
		std::string a, b;
		int x{}, y{};
		io::scan(obs, a, x, b, y);
		io::println("filebuf_moved: ", a, "=", x, ", ", b, "=", y);
	}
}
</script>
<script type="text/x-code" data-lang="text" data-title="Beobachtete Ausgabe (stdout)">
c_file: from_c_file=11, from_fprintf=22
filebuf_bound: fast_io_line=101, iostream_line=202
filebuf_moved: moved_ok=303, stream_tail=404
</script>

<div class="callout note">
  <p class="callout-title">Wie funktioniert das intern?</p>
  <p>Wie die sechs Dateischichten von <code>fast_io</code> — <code>wine_file</code>, <code>nt_file</code>, <code>win32_file</code>, <code>posix_file</code>, <code>c_file</code> und <code>filebuf_file</code> — direkt über Pufferzeiger miteinander zusammenspielen, lesen Sie in <a href="#/device-layers">Sechs Dateischichten &amp; Handle-Cast</a>.</p>
</div>
`
});
