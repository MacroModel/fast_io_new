FIO.page('de', 'tut-memory', {
  title: 'Speicherpuffer & Regionen',
  lead: 'Formatieren und parsen Sie direkt im RAM des Aufrufers mit ibuffer_view und obuffer_view, schneiden Sie begrenzte Fenster mit iregion_view, oregion_view, ioregion_view, subregion, io::rprint, io::rscan und operations::rfill und öffnen Sie feste Dateiregionen.',
  badges: [
    { text: 'Benutzerhandbuch', kind: 'ok' },
    { text: 'RAM & Regionen ohne Allokation', kind: 'info' }
  ],
  html: String.raw`
<h2 id="stream-views">1. Direkt im RAM streamen: <code>obuffer_view</code> &amp; <code>ibuffer_view</code></h2>
<p>Wenn Ihnen bereits ein Speicherbereich gehört und Sie ganz ohne Heap-Allokation formatieren oder parsen möchten, umschließen Sie ihn als sequentiellen Strom im Speicher. <code>fast_io::obuffer_view</code> schreibt vorwärts durch einen festen Puffer bis zur Kapazitätsgrenze, während <code>fast_io::ibuffer_view</code> bestehende Daten wie ein <code>std::string_view</code> oder Array sequentiell einliest.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::obuffer_view obv(char *first, char *last);
fast_io::ibuffer_view ibv(char const *first, char const *last);
fast_io::ibuffer_view ibv_range(ContiguousRange const &r); // z. B. std::string_view

// Nützliche Beobachter auf obuffer_view: obv.data(), obv.size(), obv.capacity(), obv.cbegin(), obv.cend(), obv.clear()
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>first, last</code></td><td>Zeigerpaar</td><td>Halboffener zusammenhängender Bereich <code>[first, last)</code> im Speicher des Aufrufers.</td><td>Beachten Sie: <code>ibuffer_view</code> akzeptiert <code>(first, last)</code> oder einen zusammenhängenden Bereich — jedoch kein <code>(ptr, len)</code>.</td></tr>
      <tr><td><code>r</code></td><td>Zusammenhängende Sicht</td><td>Ein zusammenhängender Bereich wie <code>std::string_view</code> (für feste C-Arrays Zeiger übergeben).</td><td>Kopiert keine Bytes, besitzt keinen Speicher und ist extrem leichtgewichtig.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Ein Speicher-Strom, der direkt mit <code>io::print</code>, <code>io::scan</code> und <code>io::transmit</code> zusammenarbeitet.</div>
  <div class="throws"><strong>Wirft:</strong> Die Konstruktion ist <code>noexcept</code>. Überschreiten der Kapazität von <code>obuffer_view</code> oder EOF bei <code>ibuffer_view</code> wirft <code>fast_io::error</code>.</div>
</div>
</div>

<h2 id="region-views">2. Begrenzte Regionen &amp; atomare Aufzeichnung (<code>rprint</code>, <code>rscan</code>, <code>rfill</code>)</h2>
<p>Anders als sequentielle Strom-Views steht eine <strong>Region</strong> für ein fest begrenztes, frei adressierbares Byte-Fenster <code>[0, len)</code>, das niemals über das Ende hinauswächst. RAM-Regionen (<code>iregion_view</code>, <code>oregion_view</code>, <code>ioregion_view</code>) und feste Dateifenster teilen dieselben Operationen: <code>io::rprint</code>, <code>io::rprintln</code>, <code>io::rscan</code>, <code>operations::rfill</code>, <code>operations::rread_all_bytes</code> und <code>.subregion(...)</code>.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::iregion_view  ireg(char const *ptr, std::size_t len);
fast_io::oregion_view  oreg(char *ptr, std::size_t len);
fast_io::ioregion_view ioreg(char *ptr, std::size_t len);

std::size_t fast_io::io::rprint(Reg &&reg, RegPos pos, Args &&...args);
std::size_t fast_io::io::rprintln(Reg &&reg, RegPos pos, Args &&...args);
std::size_t fast_io::io::rscan(Reg &&reg, RegPos pos, Targets &&...targets);
std::size_t fast_io::operations::rfill(Reg &&reg, RegPos pos, std::size_t count, std::byte fill_byte);
// Alle vier akzeptieren auch (off, anchor) mit fast_io::seek_beg oder fast_io::seek_end

auto sub1 = reg.subregion(pos, len);
auto sub2 = reg.subregion(off, anchor, len);
auto sub3 = reg.subregion(off, len, anchor);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>ptr, len</code></td><td>Zeiger &amp; Bytelänge</td><td>Basiszeiger und feste Byte-Kapazität (unterstützt auch <code>(first, last)</code>).</td><td>Keine Speicherallokation und keine Besitzübernahme.</td></tr>
      <tr><td><code>reg</code></td><td>Region-View / -Fenster</td><td><code>oregion_view</code> / <code>ioregion_view</code> (beschreibbar), <code>iregion_view</code> (nur lesend) oder <code>mnp::tx::atomic_record(reg)</code>.</td><td>Mit <code>mnp::tx::atomic_record(reg)</code> bricht <code>rprint</code> bei Platzmangel ab, bevor auch nur ein Byte überschrieben wird.</td></tr>
      <tr><td><code>pos</code> / <code>off, anchor</code></td><td>Regionskoordinate</td><td>Nichtnegative Ganzzahl, <code>mnp::beg(n &ge; 0)</code>, <code>mnp::end(n &le; 0)</code> oder <code>fast_io::fpos</code>/<code>(off, seek_beg|seek_end)</code>.</td><td>Lehnt <code>cur</code> und positives <code>end(+n)</code> strikt ab; Details siehe Abschnitt 3.</td></tr>
      <tr><td><code>args...</code> / <code>targets...</code></td><td>Werte / Scan-Ziele</td><td>Ausgabewerte für <code>rprint</code>/<code>rprintln</code> oder veränderliche Variablen für <code>rscan</code>.</td><td><code>rprintln</code> prüft auch das abschließende <code>'\n'</code> gegen die Regionsgrenze.</td></tr>
      <tr><td><code>count</code>, <code>fill_byte</code></td><td>Bytezahl &amp; Füllmuster</td><td>Anzahl Bytes, die mit <code>fill_byte</code> (z. B. <code>std::byte{'*'}</code>) gefüllt werden.</td><td>Schlägt sicher fehl, falls <code>start + count &gt; reg.size()</code>.</td></tr>
      <tr><td><code>len</code> (bei <code>subregion</code>)</td><td><code>std::size_t</code></td><td>Länge des Teilfensters innerhalb der Elternregion.</td><td>Liefert eine schmalere nicht-besitzende Sicht auf dieselben Bytes.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Absolutes End-Byte-Offset innerhalb der Region (<code>std::size_t</code>); <code>subregion</code> liefert eine begrenzte Kind-Sicht zurück.</div>
  <div class="throws"><strong>Wirft:</strong> <code>fast_io::error</code> bei Überschreitung der Grenzen, Überlauf oder ungültigen Laufzeitkoordinaten.</div>
</div>
</div>

<h2 id="anchors">3. Koordinaten- &amp; Ankerregeln für Regionen</h2>
<p>Da eine Region eine feste Größe <code>[0, size)</code> und <strong>keinen sequentiellen Cursor</strong> besitzt, gelten strengere Regeln als bei <a href="#/tut-positioned">positionierten Dateien (P)</a>:</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Koordinatenform</th><th>Prüfung zur Compilezeit</th><th>Laufzeitprüfung &amp; Fehlerverhalten</th></tr></thead>
  <tbody>
    <tr><td><code>n</code> (Ganzzahl <code>&ge; 0</code>)</td><td>Negative Konstante wird zur Compilezeit abgelehnt</td><td>Negative Laufzeitwerte werfen <code>fast_io::error</code> gleich <code>parse_code::invalid</code> (<code>"Invalid argument"</code>).</td></tr>
    <tr><td><code>mnp::beg(n)</code> / <code>(off, seek_beg)</code></td><td>Negative Konstante in <code>mnp::beg</code> wird zur Compilezeit abgelehnt</td><td>Aufgelöste Position muss in <code>[0, size]</code> liegen; negative Offsets werfen <code>parse_code::invalid</code>.</td></tr>
    <tr><td><code>mnp::end(n)</code> / <code>(off, seek_end)</code></td><td>Positive Konstante <code>mnp::end(+n)</code> wird zur Compilezeit abgelehnt</td><td>Nur <code>n &le; 0</code> ist erlaubt (z. B. <code>mnp::end(-4)</code>). Ein positives Laufzeit-<code>mnp::end(+n)</code> wirft <code>fast_io::error</code> (<code>"Invalid argument"</code>), das <em>nicht</em> gleich <code>parse_code::invalid</code> ist (<code>is_invalid=0</code>).</td></tr>
    <tr><td><code>mnp::cur(...)</code> / <code>seek_cur</code> / <code>seekdir::cur</code></td><td><strong>Zur Compilezeit verboten</strong> (Regionen haben keinen Cursor)</td><td>Ein Laufzeitwert <code>fast_io::seekdir::cur</code> wirft <code>fast_io::error</code> gleich <code>parse_code::invalid</code> (<code>"Invalid argument"</code>).</td></tr>
    <tr><td><code>fast_io::fpos(off, anchor)</code></td><td>Statisches <code>cur</code> oder statisches <code>end(+n)</code> zur Compilezeit abgelehnt</td><td>Folgt exakt den gewählten <code>seek_beg</code>- oder <code>seek_end</code>-Grenzen.</td></tr>
  </tbody>
</table>
</div>

<div class="callout tip">
  <p class="callout-title">Puffer mit <code>mnp::tx::atomic_record</code> schützen</p>
  <p>Wenn Header oder Datensätze ganz oder gar nicht geschrieben werden sollen, umschließen Sie die Zielregion mit <code>mnp::tx::atomic_record(reg)</code>: Reicht der verbleibende Platz für die gesamte formatierte Ausgabe nicht aus, bricht <code>rprint</code> vor dem ersten überschriebenen Byte mit einer Exception ab.</p>
</div>

<h2 id="file-windows">4. Feste Byte-Fenster über Dateien (<code>establish_file_region</code>, <code>iregion</code>, <code>oregion</code>)</h2>
<p>Sie können dieselben Regionsoperationen auf einen festen Bereich <code>[base, base + len)</code> innerhalb einer <code>fast_io::native_file</code> anwenden, ohne die Datei komplett in den RAM zu laden:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto freg = fast_io::operations::establish_file_region(nf, base, len);
auto ireg = fast_io::operations::iregion(nf, base, len);
auto oreg = fast_io::operations::oregion(nf, base, len);
auto ior  = fast_io::operations::ioregion(nf, base, len);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Art</th><th>Bedeutung &amp; gültige Werte</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>nf</code></td><td>Positionierte Datei</td><td>Offenes Datei-Handle wie <code>fast_io::native_file</code>.</td><td><code>establish_file_region</code> erweitert die Datei bei Bedarf vorab auf mindestens <code>base + len</code> Bytes.</td></tr>
      <tr><td><code>base</code></td><td>Startoffset in Datei</td><td>Nichtnegativer Byte-Offset, an dem das Fenster in der Datei beginnt.</td><td>Die Koordinate <code>0</code> im zurückgegebenen Fenster entspricht genau <code>base</code> in der Datei.</td></tr>
      <tr><td><code>len</code></td><td>Fensterkapazität in Bytes</td><td>Feste Byte-Länge <code>len</code> des freigegebenen Dateiausschnitts.</td><td>Jedes <code>rprint</code>, <code>rscan</code>, <code>rfill</code> und <code>rread_all_bytes</code> bleibt streng auf <code>[base, base + len)</code> beschränkt.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Ein dateigestütztes begrenztes Regionsobjekt, verwendbar wie <code>iregion_view</code> / <code>oregion_view</code> / <code>ioregion_view</code>.</div>
  <div class="throws"><strong>Wirft:</strong> <code>fast_io::error</code> bei negativem <code>base</code>, Fehlern beim Anpassen der Dateigröße oder Zugriffen außerhalb des Fensters.</div>
</div>
</div>

<h2 id="visual-anim">5. Interaktive Animation für begrenzte Regionen</h2>
<p>Verfolgen Sie, wie <code>io::rprint</code> zusammen mit <code>mnp::tx::atomic_record</code> innerhalb einer 16-Byte-Region den Ausdruck <code>mnp::end(-4)</code> auflöst:</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"rprint","value":"TAIL","offset":-4,"anchor":"end","bufSize":16,"atomicRecord":true}'></div>

<h2 id="compiled-example">6. Vollständiges kompiliertes Beispiel</h2>
<p>Kompiliert und ausgeführt mit <code>g++ -std=c++26 -O2 -I include -pthread</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_memory_demo.cc">
#include <algorithm>
#include <cstddef>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace ops = fast_io::operations;

int main()
{
	// 1. Stream cursor views in RAM: obuffer_view & ibuffer_view
	char ram_out[32]{};
	fast_io::obuffer_view obv(ram_out, ram_out + sizeof(ram_out));
	io::print(obv, "id=", 7, " tag=mem");
	std::string_view written(obv.data(), obv.size());
	fast_io::ibuffer_view ibv(written.data(), written.data() + written.size());
	std::string tok1, tok2;
	io::scan(ibv, tok1, tok2);
	io::println("buffer_view: ", tok1, " | ", tok2);

	// 2. Bounded regions + subregion anchors + atomic_record guard
	char backing[16];
	std::fill(std::begin(backing), std::end(backing), '.');
	fast_io::ioregion_view reg16(backing, sizeof(backing));
	auto e1 = io::rprint(reg16, mnp::end(-4), "TAIL");
	auto e2 = io::rprint(reg16, -8, fast_io::seek_end, "MID");
	auto e3 = io::rprint(reg16, fast_io::fpos(0, fast_io::seek_beg), "HDR");
	io::println("rprint ends: ", e1, ",", e2, ",", e3, " buf=", std::string_view(backing, 16));

	bool atomic_blocked{};
	try
	{
		(void)io::rprintln(mnp::tx::atomic_record(reg16), mnp::end(-3), "TOOLONG");
	}
	catch (fast_io::error const &)
	{
		atomic_blocked = true;
	}
	io::println("atomic_blocked=", atomic_blocked, " untouched=", std::string_view(backing, 16));

	auto tail_slice = reg16.subregion(mnp::end(-4), 4u);
	auto mid_slice1 = reg16.subregion(8u, fast_io::seek_beg, 3u);
	auto mid_slice2 = reg16.subregion(-13, 2u, fast_io::seek_end);
	ops::rfill(mid_slice2, 0u, 2u, std::byte{'*'});
	io::println("slices: tail=", std::string_view(tail_slice.data(), tail_slice.size()),
		" mid=", std::string_view(mid_slice1.data(), mid_slice1.size()),
		" full=", std::string_view(backing, 16));

	// 3. rscan with anchored offsets
	char const nums[] = "10 20 30 40 ";
	fast_io::iregion_view ireg(nums, 12u);
	int x{}, y{};
	auto s1 = io::rscan(ireg, -12, fast_io::seek_end, x);
	auto s2 = io::rscan(ireg, mnp::beg(6), y);
	io::println("rscan: x=", x, " (off=", s1, "), y=", y, " (off=", s2, ")");

	// 4. Region error rules at runtime
	try
	{
		int runtime_neg = -2;
		(void)io::rprint(reg16, runtime_neg, "X");
	}
	catch (fast_io::error const &e)
	{
		io::println("R neg_off: ", e, " is_invalid=", (e == fast_io::parse_code::invalid));
	}
	try
	{
		fast_io::seekdir runtime_cur = fast_io::seekdir::cur;
		(void)io::rprint(reg16, 0, runtime_cur, "X");
	}
	catch (fast_io::error const &e)
	{
		io::println("R seek_cur: ", e, " is_invalid=", (e == fast_io::parse_code::invalid));
	}
	try
	{
		int runtime_pos = 1;
		(void)io::rprint(reg16, mnp::end(runtime_pos), "X");
	}
	catch (fast_io::error const &e)
	{
		io::println("R end(+n): ", e, " is_invalid=", (e == fast_io::parse_code::invalid));
	}

	// 5. File-backed bounded windows: establish_file_region, oregion, iregion
	fast_io::native_file f(fast_io::io_temp);
	auto freg = ops::establish_file_region(f, 0u, 16u);
	ops::rfill(freg, 0u, 16u, std::byte{'.'});
	io::rprint(freg, mnp::beg(0), "WIN_HEAD");
	auto oreg = ops::oregion(f, 12u, 4u);
	io::rprint(oreg, 0u, "TAIL");
	char verify[16]{};
	ops::rread_all_bytes(ops::iregion(f, 0u, 16u), 0u, verify, 16u);
	io::println("file_region: ", std::string_view(verify, 16));
}
</script>
<script type="text/x-code" data-lang="text" data-title="Beobachtete Ausgabe (stdout)">
buffer_view: id=7 | tag=mem
rprint ends: 16,11,3 buf=HDR.....MID.TAIL
atomic_blocked=1 untouched=HDR.....MID.TAIL
slices: tail=TAIL mid=MID full=HDR**...MID.TAIL
rscan: x=10 (off=2), y=30 (off=8)
R neg_off: Invalid argument is_invalid=1
R seek_cur: Invalid argument is_invalid=1
R end(+n): Invalid argument is_invalid=0
file_region: WIN_HEAD....TAIL
</script>

<div class="callout note">
  <p class="callout-title">Wie funktioniert das intern?</p>
  <p>Als Nächstes im Benutzerhandbuch: <a href="#/tut-copy">Schnelles Kopieren (transmit)</a> zum direkten Verschieben von Bytes zwischen Strömen, Dateien und Regionen. Details zur internen Grenzarithmetik, Dateifenstern und atomaren Schutzmechanismen finden Sie in <a href="#/region">R · Begrenzte Regionssemantik &amp; Compilezeit-Prüfung</a>.</p>
</div>
`
});
