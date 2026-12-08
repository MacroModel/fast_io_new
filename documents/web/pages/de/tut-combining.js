FIO.page('de', 'tut-combining', {
  title: 'Async, Parallel & Tx kombinieren',
  lead: 'Stapeln Sie mnp::async, mnp::parallel(pool, ...) und mnp::tx::* in beliebiger Reihenfolge auf Dateien oder Regionen und verbinden Sie parallele Berechnungen mit dauerhaften WAL-Commits.',
  badges: [
    { text: 'Benutzerhandbuch', kind: 'info' },
    { text: 'async × parallel × tx', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="stacking">1. Wrapper in beliebiger Reihenfolge stapeln</h2>
<p>In <code>fast_io</code> sind Ausführungszeitpunkt (<code>mnp::async</code>), Multi-Core-Worker-Pools (<code>mnp::parallel</code>) und Datensatz-/Persistenzgarantien (<code>mnp::tx::*</code>) voneinander unabhängige Achsen. Sie müssen keine starre Schachtelungsreihenfolge auswendig lernen:</p>
<ul>
  <li><code>mnp::async(mnp::parallel(pool, mnp::tx::atomic_record(reg)))</code></li>
  <li><code>mnp::tx::atomic_record(mnp::parallel(pool, mnp::async(reg)))</code></li>
  <li><code>mnp::parallel(pool, mnp::async(mnp::tx::atomic_record(reg)))</code></li>
</ul>
<p>Alle drei Ausdrücke besitzen exakt dieselbe Semantik: Worker formatieren Teilstücke parallel, prüfen Grenzen vor der ersten Schreibänderung am Zielpuffer und geben ein über <code>.get()</code> oder <code>co_await</code> auflösbares Task-Handle zurück. Auch mehrere innere Transaktionsmerkmale wie <code>mnp::tx::dsync</code> und <code>mnp::tx::atomic_record</code> lassen sich frei kombinieren.</p>

<h2 id="interactive-demo">2. Interaktive Drei-Achsen-Pipeline</h2>
<p>Schalten Sie unten <code>mnp::async</code>, <code>mnp::parallel(pool)</code> und <code>mnp::tx</code> einzeln um, tauschen Sie die Schachtelungsreihenfolge oder lösen Sie gezielt einen Überlauf aus:</p>
<div class="fio-widget" data-widget="combo-anim" data-config='{"mode":"region","async":true,"parallel":true,"tx":true}'></div>

<h2 id="parameters">3. Kombinierte Aufrufe &amp; Parameterwahl</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Regions-Pipeline: parallel + asynchron + Alles-oder-nichts-Überlaufschutz
auto bytes_out = fast_io::io::rprint(
	fast_io::mnp::async(fast_io::mnp::parallel(pool, fast_io::mnp::tx::atomic_record(reg))),
	0u, "[10]", "[20]", "[30]", "[40]").get();

// Positionierte Datei-Pipeline: asynchron + reine Datenpersistenz
auto file_end = fast_io::io::pprint(
	fast_io::mnp::async(fast_io::mnp::tx::dsync(file)),
	0, std::string_view{buf, bytes_out}).get();
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter / Wrapper</th><th>Typ</th><th>Was übergeben wird</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>pool</code></td><td><code>fast_io::parallel::work_stealing_pool&amp;</code></td><td>Thread-Pool-Instanz für <code>mnp::parallel(pool, ...)</code>.</td><td>Muss bis zum Abschluss von <code>.get()</code> oder <code>co_await</code> gültig bleiben.</td></tr>
      <tr><td><code>reg</code> / <code>file</code></td><td><code>oregion_view</code>, <code>native_file</code> usw.</td><td>Zielregion (für <code>rprint</code>) oder positionierbare Datei (für <code>pprint</code>).</td><td>Dieselbe Achse nicht doppelt schachteln (z. B. kein zweites <code>mnp::async</code> auf demselben Ziel).</td></tr>
      <tr><td><code>offset</code></td><td><code>std::size_t</code> (R) / <code>intfpos_t</code> (P) oder Anker</td><td>Startposition. <code>rprint</code> akzeptiert <code>beg(&ge; 0)</code> und <code>end(&le; 0)</code>; <code>pprint</code> zusätzlich cursor-erhaltendes <code>cur(n)</code>.</td><td><code>cur</code> auf Regionen führt zu einem Kompilierfehler.</td></tr>
      <tr><td><code>mode</code> (in <code>pcommit_batch</code>)</td><td><code>fast_io::tx::durability_mode</code></td><td>Persistenzstufe für WAL-Commits (z. B. <code>durability_mode::data_only</code>).</td><td>Bei <code>pcommit_batch</code> und <code>rcommit_batch</code> mit <code>none</code> vorbelegt.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabewert:</strong> Weil <code>mnp::async</code> im Stapel enthalten ist, liefern <code>io::rprint</code> ein <code>task&lt;std::size_t&gt;</code> und <code>io::pprint</code> ein <code>task&lt;intfpos_t&gt;</code>; <code>.get()</code> ergibt den geschriebenen End-Offset.</div>
</div>
</div>

<h2 id="recipes">4. Bewährte Kombinationen nach Arbeitslast</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>Aufgabe</th><th>Empfohlener Wrapper-Stapel</th><th>Vorteil</th></tr></thead>
  <tbody>
    <tr><td>Große Datensätze nicht-blockierend &amp; atomar in RAM formatieren</td><td><code>mnp::async(mnp::parallel(pool, mnp::tx::atomic_record(reg)))</code></td><td>Mehrkern-Formatierung, keine Teiländerungen bei Überlauf, asynchrones Handle.</td></tr>
    <tr><td>Dauerhaften Logeintrag an explizitem Datei-Offset schreiben</td><td><code>mnp::async(mnp::tx::dsync(file))</code></td><td>Verbindet Daten-Flush mit asynchronem positioniertem Schreiben ohne Cursor-Änderung.</td></tr>
    <tr><td>Prüfsumme berechnen und dann WAL-Frame versiegeln</td><td><code>parallel_reduce</code> &rarr; <code>tx::write_batch</code> &rarr; <code>pcommit_batch</code></td><td>Trennt CPU-Reduktion sauber vom atomaren CRC32C-WAL-Commit.</td></tr>
    <tr><td>Einzelne kleine Werte auf der Konsole ausgeben</td><td>Einfaches <code>io::println(val)</code></td><td>Vermeidet Thread-Pool- und Coroutine-Overhead bei winzigen Ausgaben.</td></tr>
  </tbody>
</table>
</div>

<h2 id="verified-example">5. Durchgehendes Pipeline-Beispiel (C++26)</h2>
<p>Dieses Programm demonstriert identisches Verhalten unabhängig von der Wrapper-Reihenfolge, sauberen Überlauf-Rollback sowie eine dreistufige Pipeline: paralleles Formatieren &rarr; <code>parallel_reduce</code>-Byte-Prüfsumme &rarr; asynchrones persistentes Schreiben &rarr; CRC32C-geschützter <code>write_batch</code>-WAL-Commit mit Verifikation. Kompiliert und getestet mit <code>g++ -std=c++26 -O2 -I include -pthread</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="combining_pipeline.cc">
#include <cstddef>
#include <cstdint>
#include <functional>
#include <string_view>
#include <vector>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace par = fast_io::parallel;
namespace tx = fast_io::tx;
namespace tx_ops = fast_io::operations::tx;

int main()
{
	par::work_stealing_pool pool{4};

	// 1. Jede Wrapper-Reihenfolge liefert exakt dieselben Bytes und Überlaufschutz
	alignas(16) char buf1[64]{};
	alignas(16) char buf2[64]{};
	fast_io::oregion_view reg1{buf1, sizeof(buf1)};
	fast_io::oregion_view reg2{buf2, sizeof(buf2)};

	auto n1 = io::rprint(mnp::async(mnp::parallel(pool, mnp::tx::atomic_record(reg1))),
						 0u, "[10]", "[20]", "[30]", "[40]").get();
	auto n2 = io::rprint(mnp::tx::atomic_record(mnp::parallel(pool, mnp::async(reg2))),
						 0u, "[10]", "[20]", "[30]", "[40]").get();

	// 2. Überlauf rollt vollständig zurück (kein einziges Byte verschmutzt)
	alignas(16) char tiny_buf[8]{'#','#','#','#','#','#','#','#'};
	fast_io::oregion_view tiny_reg{tiny_buf, sizeof(tiny_buf)};
	bool overflow_caught{};
	try
	{
		(void)io::rprint(mnp::async(mnp::parallel(pool, mnp::tx::atomic_record(tiny_reg))),
						 0u, "[10]", "[20]", "[30]").get();
	}
	catch (...)
	{
		overflow_caught = true;
	}

	// 3. Dreistufige Pipeline:
	//    Stufe A: parallel_reduce summiert alle formatierten Bytes
	auto byte_sum = par::parallel_reduce(
		pool, par::blocked_range<std::size_t>{0u, n1, 4u}, std::uint_least64_t{0},
		[&](std::size_t b, std::size_t e, std::uint_least64_t acc) noexcept {
			for (std::size_t i{b}; i != e; ++i)
				acc += static_cast<unsigned char>(buf1[i]);
			return acc;
		},
		std::plus<>{});

	//    Stufe B: asynchroner, persistenter Schreibvorgang in eine Datei
	fast_io::native_file wal{fast_io::io_temp};
	auto pend = io::pprint(mnp::async(mnp::tx::dsync(wal)), 0, std::string_view{buf1, n1}).get();

	//    Stufe C: CRC32C-versiegelter WAL-Batch-Commit + Rückleseprüfung
	tx::write_batch wb;
	wb.put(std::string_view{"payload"}, std::string_view{buf1, n1});
	wb.put("seq", "42");
	auto wal_end = tx_ops::pcommit_batch(wb, wal, pend, tx::durability_mode::data_only);

	std::vector<std::byte> frame(static_cast<std::size_t>(wal_end - pend));
	fast_io::operations::pread_all_bytes(wal, pend, frame.data(), frame.size());
	bool crc_ok = tx_ops::verify_batch_frame(frame.data(), frame.size());

	io::println("n1=", n1, " eq=", (std::string_view{buf1, n1} == std::string_view{buf2, n2}),
				" ovf=", overflow_caught, " tiny=", std::string_view{tiny_buf, sizeof(tiny_buf)},
				" sum=", byte_sum, " pend=", pend, " wal_len=", frame.size(),
				" rec=", wb.record_count(), " crc_ok=", crc_ok);
}
</script>
<script type="text/x-code" data-lang="text" data-title="Beobachtete Ausgabe (g++ -std=c++26 -O2 -pthread)">
n1=16 eq=1 ovf=1 tiny=######## sum=1130 pend=16 wal_len=58 rec=2 crc_ok=1
</script>

<div class="callout note">
  <p class="callout-title">Möchten Sie wissen, wie es intern funktioniert?</p>
  <p>Lesen Sie <a href="#/composition">Orthogonale Komposition &amp; Fallback-Gitter</a> in der Entwicklerdokumentation, um zu sehen, wie <code>fast_io</code> geschachtelte Wrapper normiert und identisches Verhalten über alle Permutationen sicherstellt.</p>
</div>
`
});
