FIO.page('de', 'tut-positioned', {
  title: 'Positionierter Zugriff & Anker',
  lead: 'Führen Sie Direktzugriffe mit io::pprint, io::pprintln, io::pscan, operations::pfill, pread_all_bytes und pwrite_all_bytes an exakten Dateioffsets aus, ohne den sequentiellen Strom-Cursor zu verschieben.',
  badges: [
    { text: 'Benutzerhandbuch', kind: 'ok' },
    { text: 'Interaktive Animation', kind: 'info' }
  ],
  html: String.raw`
<h2 id="why-positioned">1. Direktzugriff ohne Verschieben des Strom-Cursors</h2>
<p>Sequentielle Funktionen wie <code>io::print</code> und <code>io::scan</code> nutzen und verschieben den aktuellen Lese-/Schreibzeiger der geöffneten Datei. Wenn Sie Header-Felder patchen, Trailer anhängen oder Datensätze an mehreren Offsets gleichzeitig einlesen möchten, übergeben positionierte (P-)Operationen pro Aufruf eine explizite Byte-Koordinate und landen direkt auf positionierten OS-Syscalls (wie <code>pread</code> und <code>pwrite</code>).</p>
<p>Für jede positionierte Operation auf <code>fast_io::native_file</code> gelten drei verlässliche Regeln:</p>
<ul>
  <li><strong>Strom-Cursor bleibt unberührt</strong>: Ein Aufruf von <code>io::pprint</code>, <code>io::pscan</code> oder <code>operations::pfill</code> verändert niemals die Position des nächsten sequentiellen <code>io::print</code> — selbst bei Verwendung von <code>mnp::cur(n)</code>.</li>
  <li><strong>Erweitern über EOF hinaus möglich</strong>: Schreiben am oder hinter dem aktuellen Dateiende vergrößert reguläre Dateien automatisch.</li>
  <li><strong>Exaktes End-Offset als Rückgabewert</strong>: Formatierte und binäre P-Helfer geben das absolute Byte-Offset direkt hinter dem letzten geschriebenen oder gelesenen Byte zurück.</li>
</ul>

<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::intfpos_t fast_io::io::pprint(Dev &&dev, Pos pos, Args &&...args);
fast_io::intfpos_t fast_io::io::pprint(Dev &&dev, Off off, Anchor anchor, Args &&...args);

fast_io::intfpos_t fast_io::io::pprintln(Dev &&dev, Pos pos, Args &&...args);
fast_io::intfpos_t fast_io::io::pprintln(Dev &&dev, Off off, Anchor anchor, Args &&...args);

fast_io::intfpos_t fast_io::io::pscan(Dev &&dev, Pos pos, Targets &&...targets);
fast_io::intfpos_t fast_io::io::pscan(Dev &&dev, Off off, Anchor anchor, Targets &&...targets);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>dev</code></td><td>Suchfähiges Gerät</td><td>Positionierbare Datei oder Observer wie <code>fast_io::native_file</code> oder <code>posix_io_observer</code>.</td><td>Der sequentielle Dateicursor bleibt bei jedem Aufruf unverändert.</td></tr>
      <tr><td><code>pos</code></td><td>Einzelne Koordinate</td><td>Nichtnegative Ganzzahl (<code>0</code>, <code>12</code>), <code>fast_io::fpos(off, anchor)</code>, <code>mnp::beg(n)</code>, <code>mnp::cur(n)</code> oder <code>mnp::end(n)</code>.</td><td>Statische negative Konstanten schlagen zur Compilezeit fehl; negative Laufzeitwerte werfen <code>fast_io::error</code>.</td></tr>
      <tr><td><code>off, anchor</code></td><td>Anker-Offset-Paar</td><td>Vorzeichenbehaftetes Offset <code>off</code> zusammen mit <code>fast_io::seek_beg</code>, <code>seek_cur</code>, <code>seek_end</code> oder einem Laufzeit-<code>fast_io::seekdir</code>.</td><td>Wird beim Aufruf einmalig aufgelöst (z. B. adressiert <code>-3, fast_io::seek_end</code> drei Bytes vor EOF).</td></tr>
      <tr><td><code>args...</code> / <code>targets...</code></td><td>Werte / Scan-Ziele</td><td>Formatierbare Werte für <code>pprint</code>/<code>pprintln</code> bzw. veränderliche Zielvariablen oder <code>mnp::*_get</code>-Helfer für <code>pscan</code>.</td><td><code>pprintln</code> hängt ein abschließendes <code>'\n'</code> an; <code>pscan</code> rückt exakt um die tatsächlich geparsten Bytes vor.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>fast_io::intfpos_t</code> mit dem aufgelösten absoluten End-Offset (<code>Startoffset + übertragene Bytes</code>) zum bequemen Verketten weiterer Aufrufe.</div>
  <div class="throws"><strong>Wirft:</strong> <code>fast_io::error</code> gleichbedeutend mit <code>fast_io::parse_code::invalid</code> (<code>"Invalid argument"</code>) bei negativem aufgelöstem Offset, <code>parse_code::end_of_file</code> / <code>invalid</code> bei Scan-Fehlern sowie bei OS-Fehlern.</div>
</div>
</div>

<h2 id="anchors">2. Anker- &amp; Koordinatenregeln für positionierte Aufrufe</h2>
<p>Jede positionierte Funktion (<code>pprint</code>, <code>pprintln</code>, <code>pscan</code>, <code>pfill</code>, <code>pread_all_bytes</code>, <code>pwrite_all_bytes</code> sowie die P-Transmit-Varianten) akzeptiert entweder ein einzelnes Koordinatenobjekt <code>pos</code> oder ein explizites Paar <code>(off, anchor)</code>:</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Koordinatenform</th><th>Bezugspunkt (Anker)</th><th>Wirkung auf Strom-Cursor</th><th>Negative Offsets erlaubt?</th></tr></thead>
  <tbody>
    <tr><td><code>12</code> (einfache Ganzzahl)</td><td>Dateianfang (<code>beg</code>)</td><td>Bewegt den Cursor nicht</td><td>Statisch negativ scheitert beim Kompilieren; Laufzeit-Negativ wirft <code>Invalid argument</code> (<code>parse_code::invalid</code>).</td></tr>
    <tr><td><code>mnp::beg(n)</code></td><td>Dateianfang (<code>n</code> Bytes ab <code>0</code>)</td><td>Bewegt den Cursor nicht</td><td><code>n &ge; 0</code>; negative Konstante zur Compilezeit verboten, negativer Laufzeitwert wirft <code>parse_code::invalid</code>.</td></tr>
    <tr><td><code>mnp::cur(n)</code></td><td>Aktueller Strom-Zeiger <code>&plusmn; n</code></td><td><strong>Liest den Cursor, verschiebt ihn nie</strong></td><td>Ja! Negatives <code>n</code> geht relativ zum aktuellen Strom-Cursor zurück, ohne ihn zu bewegen (sofern <code>cursor + n &ge; 0</code>).</td></tr>
    <tr><td><code>mnp::end(n)</code></td><td>Aktuelles EOF <code>&plusmn; n</code></td><td>Bewegt den Cursor nicht</td><td>Ja: <code>mnp::end(-4)</code> überschreibt 4 Bytes vor EOF; <code>mnp::end(0)</code> hängt am EOF an; <code>mnp::end(+n)</code> erweitert über EOF hinaus.</td></tr>
    <tr><td><code>fast_io::fpos(off, anchor)</code> / <code>mnp::fpos</code></td><td>Beliebiger Anker (Vorgabe <code>seek_beg</code>)</td><td>Bewegt den Cursor nicht</td><td>Folgt den Regeln des gewählten Ankers (<code>seek_beg</code>, <code>seek_cur</code>, <code>seek_end</code> oder Laufzeit-<code>seekdir</code>).</td></tr>
    <tr><td><code>(off, fast_io::seek_beg | seek_cur | seek_end)</code></td><td>Explizite Zwei-Argument-Form</td><td>Bewegt den Cursor nicht</td><td>Gleiche Prüfung: das endgültig aufgelöste Dateioffset muss <code>&ge; 0</code> sein.</td></tr>
  </tbody>
</table>
</div>

<div class="callout tip">
  <p class="callout-title">Wichtiges Detail zu <code>mnp::cur(n)</code> bei positionierten Schreibvorgängen</p>
  <p>Steht der sequentielle Cursor nach <code>io::print(f, "0123456789")</code> auf Byte <code>10</code>, löst <code>io::pprint(f, mnp::cur(-4), "ABCD")</code> die Position als <code>10 - 4 = 6</code> auf, überschreibt Bytes <code>[6, 10)</code> mit <code>"ABCD"</code> und liefert <code>10</code> — doch der Strom-Cursor <strong>bleibt auf 10 stehen</strong>. Das nächste <code>io::print(f, "Z")</code> schreibt <code>'Z'</code> an Position <code>10</code> und ergibt <code>012345ABCDZ</code>.</p>
</div>

<h2 id="raw-positioned">3. Binäres Füllen &amp; unformatiertes Lesen/Schreiben</h2>
<p>Für Binärheader, Null-Padding oder das Einlesen fester Byte-Blöcke stehen <code>operations::pfill</code>, <code>operations::pread_all_bytes</code> und <code>operations::pwrite_all_bytes</code> bereit:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::intfpos_t fast_io::operations::pfill(Dev &&dev, Pos pos, std::size_t count, std::byte fill_byte);
fast_io::intfpos_t fast_io::operations::pfill(Dev &&dev, Off off, Anchor anchor, std::size_t count, std::byte fill_byte);

fast_io::intfpos_t fast_io::operations::pread_all_bytes(Dev &&dev, Pos pos, std::byte *dest, std::size_t len);
fast_io::intfpos_t fast_io::operations::pwrite_all_bytes(Dev &&dev, Pos pos, std::byte const *src, std::size_t len);
// Jede Funktion besitzt zudem die Überladung (dev, off, anchor, ptr, len)
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>dev</code></td><td>Positioniertes Gerät</td><td>Suchfähiges Datei-Handle wie <code>fast_io::native_file</code>.</td><td>Unterstützt sowohl <code>Pos</code> als auch <code>(off, anchor)</code>.</td></tr>
      <tr><td><code>pos</code> / <code>off, anchor</code></td><td>Byte-Koordinate</td><td>Dieselben Ankerregeln (<code>beg</code>, <code>cur</code>, <code>end</code>, nichtnegative Ganzzahl oder <code>fpos</code>).</td><td>Wird vor jedem Systemaufruf validiert.</td></tr>
      <tr><td><code>count</code> / <code>len</code></td><td><code>std::size_t</code></td><td>Exakte Anzahl zu füllender, lesender oder schreibender Bytes.</td><td>Sind beim <code>pread_all_bytes</code> weniger als <code>len</code> Bytes bis EOF vorhanden, wirft der Aufruf <code>fast_io::error</code>.</td></tr>
      <tr><td><code>fill_byte</code></td><td><code>std::byte</code></td><td>Einzelnes Byte-Muster, das <code>count</code>-mal wiederholt wird (z. B. <code>std::byte{'!'}</code> oder <code>std::byte{0}</code>).</td><td>Ideal zum Null-Initialisieren fester Binär-Slots.</td></tr>
      <tr><td><code>dest</code> / <code>src</code></td><td>Byte- / Char-Zeiger</td><td>Zielpuffer beim Lesen bzw. Quellpuffer beim Schreiben (<code>char*</code> und <code>std::byte*</code> werden akzeptiert).</td><td>Überträgt stets die vollständigen <code>len</code> Bytes.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Absolutes End-Byte-Offset (<code>Startoffset + übertragene Bytes</code>) als <code>fast_io::intfpos_t</code>.</div>
  <div class="throws"><strong>Wirft:</strong> <code>fast_io::error</code> bei negativem aufgelöstem Offset, vorzeitigem EOF in <code>pread_all_bytes</code> oder OS-Fehlern.</div>
</div>
</div>

<h2 id="visual-anim">4. Interaktive Anker-Visualisierung</h2>
<p>Beobachten Sie, wie <code>io::pprint</code> den Ausdruck <code>mnp::end(-4)</code> auf einem 16-Byte-Puffer auflöst, und schalten Sie zwischen <code>beg</code>, <code>cur</code> und <code>end</code> um:</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"pprint","value":"TAIL","offset":-4,"anchor":"end","bufSize":16}'></div>

<h2 id="compiled-example">5. Vollständiges kompiliertes Beispiel</h2>
<p>Kompiliert und ausgeführt mit <code>g++ -std=c++26 -O2 -I include -pthread</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_positioned_demo.cc">
#include <cstddef>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace ops = fast_io::operations;

static std::string read_all_temp(fast_io::native_file &f)
{
	auto const sz = fast_io::file_size(f);
	std::string out(sz, '\0');
	ops::pread_all_bytes(f, 0, out.data(), out.size());
	return out;
}

int main()
{
	fast_io::native_file f(fast_io::io_temp);

	// 1. Sequential write places stream cursor at 10
	io::print(f, "0123456789");

	// 2. mnp::cur(-4) reads current stream cursor (10 - 4 = 6) WITHOUT moving it
	auto end1 = io::pprint(f, mnp::cur(-4), "ABCD");
	io::print(f, "Z"); // Still appends at cursor 10 -> "012345ABCDZ"
	io::println("after mnp::cur(-4) + print(\"Z\"): end1=", end1,
		" cursor=", ops::io_stream_seek_bytes(f, 0, fast_io::seekdir::cur),
		" content=", read_all_temp(f));

	// 3. All anchor coordinate forms on pprint / pprintln
	auto e_end_seek = io::pprint(f, -3, fast_io::seek_end, "XYZ"); // 11 - 3 = 8 -> [8, 11)
	auto e_end_zero = io::pprint(f, mnp::end(0), "+tail");          // 11 -> [11, 16)
	auto e_fpos     = io::pprint(f, fast_io::fpos(2), "ab");        // beg(2) -> [2, 4)
	auto e_beg_seek = io::pprint(f, 0, fast_io::seek_beg, "HI");    // [0, 2)
	io::println("offsets: end(-3)=", e_end_seek, " end(0)=", e_end_zero,
		" fpos(2)=", e_fpos, " beg(0)=", e_beg_seek);
	io::println("file_now=", read_all_temp(f));

	// 4. Positioned raw fill, write, and read
	ops::pfill(f, mnp::end(0), 3u, std::byte{'!'});
	char const patch[] = "OK";
	ops::pwrite_all_bytes(f, 6, fast_io::seek_beg, patch, 2u);
	io::println("after pfill+pwrite: ", read_all_temp(f));

	// 5. Positioned scanning with pscan across anchors
	fast_io::native_file sf(fast_io::io_temp);
	io::pprintln(sf, mnp::beg(0), "12 34 56");
	int a{}, b{}, c{};
	auto n1 = io::pscan(sf, mnp::beg(0), a);
	auto n2 = io::pscan(sf, 3, fast_io::seek_beg, b);
	auto n3 = io::pscan(sf, mnp::end(-3), c);
	io::println("pscan: a=", a, " (next=", n1, "), b=", b, " (next=", n2, "), c=", c, " (next=", n3, ")");

	// 6. Runtime negative offset throws parse_code::invalid ("Invalid argument")
	try
	{
		int runtime_neg = -1;
		(void)io::pprint(f, runtime_neg, "bad");
	}
	catch (fast_io::error const &e)
	{
		io::println("runtime_neg: err=", e, " is_invalid=", (e == fast_io::parse_code::invalid));
	}
}
</script>
<script type="text/x-code" data-lang="text" data-title="Beobachtete Ausgabe (stdout)">
after mnp::cur(-4) + print("Z"): end1=10 cursor=11 content=012345ABCDZ
offsets: end(-3)=11 end(0)=16 fpos(2)=4 beg(0)=2
file_now=HIab45ABXYZ+tail
after pfill+pwrite: HIab45OKXYZ+tail!!!
pscan: a=12 (next=2), b=34 (next=5), c=56 (next=8)
runtime_neg: err=Invalid argument is_invalid=1
</script>

<div class="callout note">
  <p class="callout-title">Wie funktioniert das intern?</p>
  <p>Als Nächstes im Benutzerhandbuch: <a href="#/tut-memory">Speicherpuffer &amp; Regionen</a> für begrenzte Speicherbereiche und feste Dateifenster. Details zu internen Normalisierungspfaden, <code>pread</code>/<code>pwrite</code>-Syscalls und dem 4-KiB-Schiebefenster von <code>pscan</code> finden Sie in <a href="#/positioned">P · Positionierte Semantik &amp; Anker</a>.</p>
</div>
`
});
