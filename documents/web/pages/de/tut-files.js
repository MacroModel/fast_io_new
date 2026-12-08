FIO.page('de', 'tut-files', {
  title: 'Dateien öffnen & verwalten',
  lead: 'Öffnen Sie gepufferte oder direkte OS-Dateien mit obuf_file, ibuf_file, iobuf_file und native_file, kombinieren Sie fast_io::open_mode-Flags, erstellen Sie automatisch gelöschte fast_io::io_temp-Dateien, verwalten Sie Größen und Rechte und durchlaufen Sie Verzeichnisse sicher per at().',
  badges: [
    { text: 'Benutzerhandbuch', kind: 'ok' },
    { text: 'Dateien & Verzeichnisse', kind: 'info' }
  ],
  html: String.raw`
<h2 id="opening-files">1. Den passenden Dateityp wählen</h2>
<p><code>fast_io</code> trennt gepufferte Dateiströme strikt von ungepufferten OS-Handles. Binden Sie <code>&lt;fast_io.h&gt;</code> und <code>&lt;fast_io_device.h&gt;</code> ein (wenn Sie <code>std::string</code> oder <code>std::string_view</code> verwenden, stehen <code>&lt;string&gt;</code> und <code>&lt;string_view&gt;</code> immer <em>vor</em> <code>&lt;fast_io.h&gt;</code>) und wählen Sie je nach Einsatzzweck den richtigen Wrapper:</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Typ</th><th>Pufferung</th><th>Ideal geeignet für</th><th>Cursor &amp; Besitz</th></tr></thead>
  <tbody>
    <tr><td><code>fast_io::obuf_file</code></td><td>Ausgabepuffer im RAM</td><td>Sequentielles Logging, Berichte, formatierte Text- und Massenausgaben</td><td>Besitzt das OS-Handle; leert automatisch bei vollem Puffer, <code>.close()</code> oder beim Verlassen des Gültigkeitsbereichs.</td></tr>
    <tr><td><code>fast_io::ibuf_file</code></td><td>Eingabepuffer (Read-Ahead im RAM)</td><td>Zeilenweises Parsen, Token-Scanning mit <code>io::scan</code>, sequentielles Lesen großer Dateien</td><td>Besitzt das OS-Handle; liest Blöcke vorab in den RAM, um Systemaufrufe einzusparen.</td></tr>
    <tr><td><code>fast_io::iobuf_file</code></td><td>Ein- und Ausgabepuffer</td><td>Lese-/Schreib-Arbeitsdateien und <code>io_temp</code>-Zwischenspeicher</td><td>Beim Wechsel vom Schreiben zum Lesen zuerst Puffer leeren und inneres <code>.handle</code> zurückspulen.</td></tr>
    <tr><td><code>fast_io::native_file</code></td><td>Ungepuffert (direkte Syscalls)</td><td>Direktzugriff (<code>pprint</code> / <code>pscan</code>), feste Dateibereiche, minimale Latenz</td><td>Hält POSIX-fd oder Win32/NT-Handle direkt ohne Zwischenpuffer.</td></tr>
  </tbody>
</table>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
// Nach Pfad öffnen (Vorgaben: ibuf_file -> open_mode::in, obuf_file -> open_mode::out)
fast_io::obuf_file out(Path const &path, fast_io::open_mode om = fast_io::open_mode::out,
                       fast_io::perms pm = static_cast<fast_io::perms>(436));
fast_io::ibuf_file in(Path const &path, fast_io::open_mode om = fast_io::open_mode::in,
                      fast_io::perms pm = static_cast<fast_io::perms>(436));
fast_io::native_file raw(Path const &path, fast_io::open_mode om,
                         fast_io::perms pm = static_cast<fast_io::perms>(436));

// Verzeichnisrelatives Öffnen & automatisch gelöschte Temporärdateien
fast_io::obuf_file at_out(fast_io::at(dir), Path const &rel, fast_io::open_mode om = fast_io::open_mode::out,
                          fast_io::perms pm = static_cast<fast_io::perms>(436));
fast_io::iobuf_file tmp(fast_io::io_temp);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>path</code> / <code>rel</code></td><td>Pfadstring / View</td><td>Dateisystempfad (<code>char const *</code>, <code>std::string_view</code>, <code>u8</code>/<code>u16</code>/<code>u32</code>-Strings oder <code>mnp::os_c_str</code>).</td><td>Zusammen mit <code>fast_io::at(dir)</code> wird <code>rel</code> per <code>*at</code>-Syscall relativ zu diesem offenen Ordner aufgelöst.</td></tr>
      <tr><td><code>om</code></td><td><code>fast_io::open_mode</code></td><td>Per <code>|</code> kombinierte Bitmaske aus Flags wie <code>in</code>, <code>out</code>, <code>app</code>, <code>trunc</code>, <code>excl</code>, <code>creat</code>.</td><td><code>obuf_file</code> nutzt standardmäßig <code>out</code>, <code>ibuf_file</code> nutzt <code>in</code>; bei <code>native_file</code> explizit angeben.</td></tr>
      <tr><td><code>pm</code></td><td><code>fast_io::perms</code></td><td>POSIX-Rechte beim Anlegen neuer Dateien (z. B. <code>perms::owner_read | perms::owner_write</code>).</td><td>Vorgabe <code>436</code> (oktal <code>0664</code>), gefiltert durch die Prozess-<code>umask</code>.</td></tr>
      <tr><td><code>fast_io::at(dir)</code></td><td>Verzeichnisanker</td><td>Umschließt ein offenes <code>fast_io::dir_file</code> (oder <code>fast_io::at_fdcwd()</code> für das Arbeitsverzeichnis).</td><td>Vermeidet Race-Conditions und Fehler beim manuellen Pfadzusammensetzen.</td></tr>
      <tr><td><code>fast_io::io_temp</code></td><td>Tag-Konstante</td><td>Erstellt eine anonyme OS-Temporärdatei, die beim Schließen automatisch verschwindet.</td><td>Verfügbar auf <code>native_file</code>, <code>iobuf_file</code>, <code>obuf_file</code> und <code>c_file</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Besitzt die Datei per RAII; rufen Sie <code>.close()</code> explizit auf, um Schreibfehler beim Schließen früh zu fangen, oder überlassen Sie das Schließen dem Destruktor.</div>
  <div class="throws"><strong>Wirft:</strong> <code>fast_io::error</code> bei OS-Fehlern (etwa fehlende Datei oder <code>File exists</code> bei <code>open_mode::excl</code>).</div>
</div>
</div>

<h2 id="open-mode-flags">2. Flags von <code>fast_io::open_mode</code> kombinieren</h2>
<p><code>fast_io::open_mode</code> bietet eine plattformübergreifende Bitmaske für POSIX und Windows. Jede native Datei öffnet standardmäßig binär (es gibt kein separates <code>binary</code>-Flag; übergeben Sie <code>open_mode::text</code> nur dort, wo explizite Zeilenende-Übersetzung gewünscht wird).</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Flag</th><th>Bedeutung</th><th>Typische Kombination &amp; Verhalten</th></tr></thead>
  <tbody>
    <tr><td><code>open_mode::in</code></td><td>Zum Lesen öffnen</td><td>Standard bei <code>ibuf_file</code>; mit <code>out</code> kombinierbar für Lese-/Schreibzugriff ohne Kürzen.</td></tr>
    <tr><td><code>open_mode::out</code></td><td>Zum Schreiben öffnen</td><td>Legt die Datei bei Bedarf an; für Überschreiben mit <code>trunc</code> kombinieren.</td></tr>
    <tr><td><code>open_mode::app</code></td><td>Anfüge-Modus (Append)</td><td>Positioniert vor Schreibvorgängen ans Dateiende, sodass bestehende Logs erhalten bleiben.</td></tr>
    <tr><td><code>open_mode::trunc</code></td><td>Inhalt kürzen</td><td>Kürzt eine bestehende Datei beim Öffnen mit <code>out</code> auf 0 Bytes.</td></tr>
    <tr><td><code>open_mode::excl</code> / <code>noreplace</code></td><td>Fehler, falls Datei existiert</td><td>Ideal mit <code>out</code> (und/oder <code>creat</code>) für sichere Lock-/Ausgabedateien. Wirft <code>File exists</code> bei Kollision.</td></tr>
    <tr><td><code>open_mode::creat</code></td><td>Erstellen, falls fehlend</td><td>Explizites POSIX-<code>O_CREAT</code> für eigene Flag-Kombinationen.</td></tr>
    <tr><td><code>open_mode::directory</code></td><td>Nur Verzeichnisse öffnen</td><td>Schlägt fehl, wenn das Ziel kein Ordner ist (intern von <code>dir_file</code> genutzt).</td></tr>
    <tr><td><code>open_mode::direct</code> / <code>sync</code> / <code>dsync</code></td><td>Cache- &amp; Persistenz-Hinweise</td><td>Fordert direktes OS-I/O (<code>O_DIRECT</code>) oder synchrone Datenträger-Flushes (<code>O_SYNC</code> / <code>O_DSYNC</code>) an.</td></tr>
    <tr><td><code>open_mode::follow</code> / <code>inherit</code></td><td>Symlinks &amp; Vererbung</td><td><code>follow</code> erlaubt das Folgen symbolischer Links; <code>inherit</code> vererbt Handles an Kindprozesse.</td></tr>
    <tr><td><code>open_mode::temporary</code> / <code>text</code></td><td>Temp- oder Textmodus</td><td><code>temporary</code> fordert OS-Temp-Speicher an; <code>text</code> deaktiviert die binäre Standardeinstellung bei Text-Wrappern.</td></tr>
  </tbody>
</table>
</div>

<h2 id="size-truncate-temp">3. Dateigröße, Kürzen, Status &amp; <code>io_temp</code></h2>
<p>Fragen Sie Metadaten direkt am offenen Handle ab, ohne den Pfad erneut zu öffnen, passen Sie Dateigrößen sauber mit <code>fast_io::truncate</code> an und nutzen Sie <code>fast_io::io_temp</code> für Arbeitsdateien, die selbst im Fehlerfall rückstandsfrei aufgeräumt werden.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto sz = fast_io::file_size(nf);
auto st = fast_io::status(nf);           // st.size, st.perm, ...
fast_io::truncate(nf, new_size);         // Datei auf exakt new_size Bytes kürzen oder erweitern
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>nf</code></td><td>Offenes Datei-Handle / Observer</td><td>Ein Handle wie <code>native_file</code> oder <code>posix_io_observer</code>.</td><td>Nach Schreibvorgängen auf ein gepuffertes <code>obuf_file</code> zuerst leeren oder schließen, bevor die Größe abgefragt wird.</td></tr>
      <tr><td><code>new_size</code></td><td>Byteanzahl (vorzeichenlos)</td><td>Gewünschte Zielgröße in Bytes (z. B. <code>9</code> oder <code>4096</code>).</td><td>Entfernt überzählige Bytes oder erweitert mit Null-Bytes.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>file_size</code> liefert die Dateigröße in Bytes; <code>status</code> liefert eine Statusstruktur mit Feldern wie <code>st.size</code> und <code>st.perm</code>; <code>truncate</code> liefert <code>void</code>.</div>
  <div class="throws"><strong>Wirft:</strong> <code>fast_io::error</code> bei Fehlern im Metadaten- oder Größenänderungs-Syscall.</div>
</div>
</div>

<div class="callout tip">
  <p class="callout-title">Gepufferte Schreibvorgänge &amp; Metadaten</p>
  <p>Ausgaben in <code>obuf_file</code> oder <code>iobuf_file</code> bleiben im RAM, bis der Puffer voll ist, geleert oder geschlossen wird. Wenn Sie bei einem <code>iobuf_file(fast_io::io_temp)</code> vom Schreiben zum Lesen per <code>io::scan</code> wechseln, leeren Sie den Puffer mit <code>fast_io::operations::output_stream_buffer_flush(tmp)</code> und spulen Sie <code>tmp.handle</code> an den Anfang zurück.</p>
</div>

<h2 id="directories-at">4. Sichere Verzeichnisoperationen &amp; Traversierung (<code>dir_file</code>, <code>at()</code>)</h2>
<p>Statt Pfade fehleranfällig per Hand zusammenzubauen, öffnen Sie den Zielordner einmal mit <code>fast_io::dir_file</code> und übergeben <code>fast_io::at(df)</code> an <code>native_mkdirat</code>, <code>native_fchmodat</code>, <code>native_fstatat</code>, <code>native_unlinkat</code> sowie die Bereichs-Iteratoren <code>current(at(df))</code> (eine Ebene) und <code>recursive(at(df))</code> (inklusive Unterordner).</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::dir_file df(dir_path);

fast_io::native_mkdirat(dir_at, name);
fast_io::native_fchmodat(dir_at, name, new_perms);
auto fst = fast_io::native_fstatat(dir_at, name);
fast_io::native_unlinkat(dir_at, name, flags); // für Dateien flags weglassen; für leere Ordner posix_at_flags::removedir

for (auto const &ent : current(fast_io::at(df))) { /* is_dot(ent), type(ent), u8filename(ent) */ }
for (auto const &ent : recursive(fast_io::at(df))) { /* durchläuft Unterordner automatisch */ }
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>dir_path</code></td><td>Pfadstring / View</td><td>Pfad zu einem bestehenden Verzeichnis für <code>dir_file</code>.</td><td>Lässt sich auch relativ zu einem anderen Ordner per <code>dir_file sub(at(df), "sub")</code> öffnen.</td></tr>
      <tr><td><code>dir_at</code></td><td>Verzeichnisanker</td><td><code>fast_io::at(df)</code> für ein <code>dir_file</code> oder <code>fast_io::at_fdcwd()</code> für das Arbeitsverzeichnis.</td><td>Alle relativen Namen in <code>*at</code>-Aufrufen werden relativ zu diesem Handle aufgelöst.</td></tr>
      <tr><td><code>name</code></td><td>Relativer Eintragsname</td><td>Unterdatei, Unterordner oder relativer Pfad innerhalb von <code>dir_at</code>.</td><td>Geben Sie UTF-8-Dateinamen sauber per <code>mnp::code_cvt(u8filename(ent))</code> aus.</td></tr>
      <tr><td><code>new_perms</code></td><td><code>fast_io::perms</code></td><td>Rechtemaske wie <code>perms::owner_read | perms::owner_write | perms::group_read</code>.</td><td>Wirkt atomar ohne Wettlaufbedingungen durch Umbennungen von Elternordnern.</td></tr>
      <tr><td><code>flags</code></td><td><code>fast_io::posix_at_flags</code></td><td>Optionale Flags für <code>native_unlinkat</code>; zum Löschen leerer Verzeichnisse <code>fast_io::posix_at_flags::removedir</code> angeben.</td><td>Bei regulären Dateien und Symlinks weglassen.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>native_fstatat</code> liefert eine Statusstruktur (<code>fst.perm</code>, <code>fst.size</code>); <code>current</code> / <code>recursive</code> liefern iterierbare Verzeichniseinträge mit <code>is_dot(ent)</code> (<code>.</code> / <code>..</code>), <code>type(ent)</code> (z. B. <code>file_type::directory</code>) und <code>u8filename(ent)</code>.</div>
  <div class="throws"><strong>Wirft:</strong> <code>fast_io::error</code> bei Fehlern beim Anlegen, Ändern, Abfragen, Öffnen oder Löschen.</div>
</div>
</div>

<h2 id="compiled-example">5. Vollständiges kompiliertes Beispiel</h2>
<p>Kompiliert und ausgeführt mit <code>g++ -std=c++26 -O2 -I include -pthread</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_files_demo.cc">
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace ops = fast_io::operations;

int main()
{
	// 1. Write & append with obuf_file, then read back with ibuf_file
	{
		fast_io::obuf_file out("notes.txt", fast_io::open_mode::out | fast_io::open_mode::trunc);
		io::println(out, "alpha ", 100);
		io::println(out, "beta ", 200);
	}
	{
		fast_io::obuf_file app("notes.txt", fast_io::open_mode::app);
		io::println(app, "gamma ", 300);
	}
	{
		fast_io::ibuf_file in("notes.txt");
		std::string k1, k2, k3;
		int v1{}, v2{}, v3{};
		io::scan(in, k1, v1, k2, v2, k3, v3);
		io::println("read_back: ", k1, "=", v1, " ", k2, "=", v2, " ", k3, "=", v3);
	}

	// 2. Exclusive create fails when file already exists
	bool excl_failed{};
	try
	{
		fast_io::native_file dup("notes.txt", fast_io::open_mode::out | fast_io::open_mode::excl);
	}
	catch (fast_io::error const &e)
	{
		excl_failed = true;
		io::println("excl_error: ", e);
	}

	// 3. Size, truncate, status, permissions
	{
		fast_io::native_file nf("notes.txt", fast_io::open_mode::in | fast_io::open_mode::out);
		auto sz0 = fast_io::file_size(nf);
		fast_io::truncate(nf, 9);
		auto st = fast_io::status(nf);
		io::println("size_before=", sz0, " size_after=", st.size, " perm=", st.perm);
	}

	// 4. Temporary file via fast_io::io_temp (automatically deleted on close)
	{
		fast_io::iobuf_file tmp(fast_io::io_temp);
		io::println(tmp, "temp-record ", 42);
		ops::output_stream_buffer_flush(tmp);
		ops::io_stream_rewind_bytes(tmp.handle);
		std::string tag;
		int id{};
		io::scan(tmp, tag, id);
		io::println("io_temp: ", tag, " -> ", id);
	}

	// 5. Directories, at(), permissions, and traversal
	fast_io::native_mkdirat(fast_io::at_fdcwd(), "sub_dir");
	{
		fast_io::dir_file df("sub_dir");
		{
			fast_io::obuf_file f1(at(df), "a.txt", fast_io::open_mode::out);
			io::println(f1, "hello");
			fast_io::native_mkdirat(at(df), "nested");
			fast_io::obuf_file f2(at(df), "nested/b.log", fast_io::open_mode::out);
			io::println(f2, "world");
		}
		fast_io::native_fchmodat(at(df), "a.txt",
			fast_io::perms::owner_read | fast_io::perms::owner_write | fast_io::perms::group_read);
		auto fst = fast_io::native_fstatat(at(df), "a.txt");
		io::println("a.txt perm=", fst.perm, " size=", fst.size);

		for (auto const &ent : current(at(df)))
		{
			if (is_dot(ent))
			{
				continue;
			}
			io::println("current: ", type(ent) == fast_io::file_type::directory ? "[D] " : "[F] ",
				mnp::code_cvt(u8filename(ent)));
		}
		for (auto const &ent : recursive(at(df)))
		{
			io::println("recursive: ", type(ent) == fast_io::file_type::directory ? "[D] " : "[F] ",
				mnp::code_cvt(u8filename(ent)));
		}
		fast_io::native_unlinkat(at(df), "nested/b.log");
		fast_io::native_unlinkat(at(df), "nested", fast_io::posix_at_flags::removedir);
		fast_io::native_unlinkat(at(df), "a.txt");
	}
	fast_io::native_unlinkat(fast_io::at_fdcwd(), "sub_dir", fast_io::posix_at_flags::removedir);
	fast_io::native_unlinkat(fast_io::at_fdcwd(), "notes.txt");
	io::println("excl_failed=", excl_failed);
}
</script>
<script type="text/x-code" data-lang="text" data-title="Beobachtete Ausgabe (stdout)">
read_back: alpha=100 beta=200 gamma=300
excl_error: File exists
size_before=29 size_after=9 perm=rw-rw-r--
io_temp: temp-record -> 42
a.txt perm=rw-r----- size=6
current: [D] nested
current: [F] a.txt
recursive: [D] nested
recursive: [F] b.log
recursive: [F] a.txt
excl_failed=1
</script>

<div class="callout note">
  <p class="callout-title">Wie funktioniert das intern?</p>
  <p>Als Nächstes im Benutzerhandbuch: <a href="#/tut-positioned">Positionierter Zugriff &amp; Anker</a> und <a href="#/buffers">Gepufferte Dateien &amp; Ströme</a>. Wie sich <code>obuf_file</code> intern auf <code>native_file</code>, POSIX-Deskriptoren und Win32/NT-Handles schichtet, lesen Sie in <a href="#/device-layers">Sechs Dateischichten &amp; Handle-Cast</a>.</p>
</div>
`
});
