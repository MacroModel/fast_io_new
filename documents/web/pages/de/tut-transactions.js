FIO.page('de', 'tut-transactions', {
  title: 'Transaktionale E/A & Persistenz',
  lead: 'Verhindern Sie halb geschriebene Datensätze, erzwingen Sie hardwareseitig zerreißsichere Schreibvorgänge und Absturz-Barrieren, rollen Sie Puffer automatisch zurück und committen Sie CRC32C-geprüfte WAL-Batches.',
  badges: [
    { text: 'Benutzerhandbuch', kind: 'info' },
    { text: 'mnp::tx::*', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="four-guarantees">1. Vier gezielt aktivierbare Schutzstufen</h2>
<p><code>fast_io</code> bündelt transaktionale Wrapper unter <code>fast_io::mnp::tx::*</code> sowie explizite Commit- und Barrier-Funktionen unter <code>fast_io::tx::*</code> und <code>fast_io::operations::tx::*</code>. Aktivieren Sie genau die Garantien, die Ihr Anwendungsfall verlangt:</p>
<ol>
  <li><strong>Alles-oder-nichts für logische Datensätze (<code>mnp::tx::atomic_record</code>):</strong> Lehnt überlaufende Schreibvorgänge oder fehlgeschlagene Formatierer ab, <em>bevor</em> auch nur ein einziges Byte des Zielbereichs verändert wird.</li>
  <li><strong>Unteilbare physische Schreibvorgänge (<code>mnp::tx::torn_safe</code> / <code>atomic_*write_all_bytes</code>):</strong> Nutzt unteilbare Hardware-/Kernel-Schreiboperationen (wie Linux <code>RWF_ATOMIC</code>) oder natürlich ausgerichtete Zweierpotenz-Speicherzugriffe – und schlägt sauber fehl, statt stillschweigend aufzuteilen.</li>
  <li><strong>Absturz-Persistenz (<code>mnp::tx::dsync</code> / <code>fsync</code> / <code>fullfsync</code> / <code>persist</code>):</strong> Synchronisiert Dateidaten, Metadaten, physische Laufwerks-Caches oder Persistent-Memory-CPU-Cachelines (PMEM).</li>
  <li><strong>WAL-Batches (<code>tx::write_batch</code>):</strong> Erstellt per Castagnoli-CRC32C geschützte Text- oder Binär-Batches mit <code>savepoint()</code> / <code>rollback_to()</code> und committet sie über <code>pcommit_batch</code> bzw. <code>rcommit_batch</code>.</li>
</ol>

<h2 id="interactive-demo">2. Interaktive Vorschau: Atomare Datensätze &amp; Persistenz</h2>
<p>Lösen Sie im Widget unten einen Überlauf in <code>mnp::tx::atomic_record(reg)</code> aus, um zu sehen, wie die Zielbytes unangetastet bleiben, und wechseln Sie die Tabs für Persistenzstufen und WAL-CRC32C-Frames:</p>
<div class="fio-widget" data-widget="tx-anim" data-config='{"tab":"atomic_record"}'></div>

<h2 id="indicators-and-guards">3. Datensatzschutz, Rollback-Guards &amp; Barrieren</h2>

<h3 id="api-tx-wrappers">3.1 Endpunkt-Wrapper (<code>mnp::tx::*</code>) &amp; <code>tx::rollback_guard</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
namespace mnp = fast_io::mnp;
namespace tx = fast_io::tx;
namespace tx_ops = fast_io::operations::tx;

// 1. Alles-oder-nichts auf Region oder Stream:
auto n = fast_io::io::rprint(mnp::tx::atomic_record(reg), 0u, "TX=", 2026);

// 2. Persistenz-Wrapper auf Dateien oder PMEM-Regionen:
auto p1 = fast_io::io::pprint(mnp::tx::dsync(file), mnp::beg(0), "REC1\n");
auto p2 = fast_io::io::pprint(mnp::tx::fsync(file), mnp::end(0), "REC2\n");
auto p3 = fast_io::io::pprint(mnp::tx::fullfsync(file), 0, "FULL");
auto p4 = fast_io::io::rprint(mnp::tx::persist(pmem_reg), 0u, "PMEM");
auto p5 = fast_io::io::pprint(mnp::tx::torn_safe(file), 0, blk4096);

// 3. RAII-Rollback-Guard & manueller Checkpoint / Rollback:
{
	tx::rollback_guard guard{obuf_vw};
	fast_io::io::print(obuf_vw, "HDR=", 1);
	guard.commit(); // Ohne commit() oder bei Ausnahme springt der Cursor automatisch zurück
}
auto cp = tx_ops::checkpoint(obuf_vw);
tx_ops::rollback(obuf_vw, cp);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter / Wrapper</th><th>Typ</th><th>Was übergeben wird</th><th>Verhalten / Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>ep</code></td><td>Datei, Region, Pufferansicht oder umschlossener Endpunkt</td><td>Ziel für <code>atomic_record</code>, <code>torn_safe</code>, <code>dsync</code>, <code>fsync</code>, <code>fullfsync</code>, <code>persist</code> oder <code>durable&lt;Mode&gt;</code>.</td><td>Mehrere <code>mnp::tx::*</code>-Wrapper lassen sich beliebig stapeln; die stärkere Persistenzstufe gewinnt automatisch.</td></tr>
      <tr><td><code>Mode</code></td><td><code>tx::durability_mode</code></td><td>Template-Argument für <code>mnp::tx::durable&lt;Mode&gt;(ep)</code> oder <code>torn_safe&lt;Mode&gt;(ep)</code>: <code>none</code>, <code>pmem_persist</code>, <code>data_only</code>, <code>full_metadata</code>, <code>full_physical</code>.</td><td><code>dsync</code> = <code>data_only</code>, <code>fsync</code> = <code>full_metadata</code>, <code>fullfsync</code> = <code>full_physical</code>, <code>persist</code> = <code>pmem_persist</code>.</td></tr>
      <tr><td><code>dev</code> (<code>rollback_guard</code> / <code>checkpoint</code> / <code>rollback</code>)</td><td>Rollback-fähige Ausgabeansicht oder <code>tx::write_batch</code></td><td>Ziel für <code>tx::rollback_guard{dev}</code>, <code>tx_ops::checkpoint(dev)</code> oder <code>tx_ops::rollback(dev, cp)</code>.</td><td>Funktioniert auf <code>obuffer_view</code>, dynamischen Puffern und <code>tx::write_batch</code>. <code>dev</code> muss länger leben als <code>guard</code>.</td></tr>
      <tr><td><code>cp</code></td><td>Checkpoint-Token</td><td>Zuvor von <code>tx_ops::checkpoint(dev)</code> gelieferter Schnappschuss.</td><td>Stellt den Schreibzeiger in O(1) wieder her.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabewert:</strong> Die Wrapper liefern Endpunkte für <code>io::print</code>, <code>io::pprint</code>, <code>io::rprint</code> und <code>io::*transmit*</code>; <code>rollback_guard::commit()</code> und <code>rollback()</code> liefern <code>void</code>.</div>
  <div class="throws"><strong>Fehlerbehandlung:</strong> Ein Überlauf von <code>atomic_record</code> wirft <code>fast_io::error</code> ohne jede Byte-Änderung; fehlende Hardware-/OS-Unterstützung bei <code>torn_safe</code> wirft ebenfalls, statt zerstückelt zu schreiben.</div>
</div>
</div>

<h3 id="api-tx-barriers">3.2 Explizite Persistenz-Barrieren &amp; unteilbare Block-Primitive</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
tx_ops::sync_data(file);
tx_ops::sync_all(file);
tx_ops::sync_physical(file);
tx_ops::sync_range(file, fast_io::mnp::beg(0), len, tx::durability_mode::data_only);
tx_ops::persist_region(pmem_reg, fast_io::mnp::end(-64), 64u);

tx_ops::atomic_pwrite_all_bytes(file, 0, src, len, tx::durability_mode::data_only);
tx_ops::atomic_rwrite_all_bytes(pmem_reg, 64u, blk, 64u, tx::durability_mode::pmem_persist);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ</th><th>Was übergeben wird</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>dev</code> / <code>reg</code></td><td>Datei, Puffer oder Region</td><td>Zielgerät oder Persistent-Memory-Region.</td><td>Beide akzeptieren <code>mnp::async(dev)</code> für asynchrone Ausführung.</td></tr>
      <tr><td><code>pos</code> / <code>off, anchor</code></td><td><code>intfpos_t</code>, <code>fpos</code> oder <code>mnp::beg</code>/<code>cur</code>/<code>end</code></td><td><code>sync_range</code> &amp; <code>atomic_pwrite_all_bytes</code> folgen P-Regeln (<code>beg &ge; 0</code>, <code>cur</code> ohne Cursor-Verschiebung, <code>end</code>). <code>persist_region</code> &amp; <code>atomic_rwrite_all_bytes</code> folgen R-Regeln (nur <code>beg &ge; 0</code>, <code>end &le; 0</code>; statisches <code>cur</code> scheitert beim Kompilieren, positives Laufzeit-<code>mnp::end(+n)</code> wirft <code>fast_io::error (Invalid argument)</code>).</td><td>Auf zusammenhängenden Regionen prüft <code>atomic_rwrite_all_bytes</code>, dass <code>bytes</code> eine Zweierpotenz &gt; 0 und <code>offset</code> ein Vielfaches davon ist.</td></tr>
      <tr><td><code>src, bytes</code> (oder <code>first, last</code>)</td><td><code>void const*</code>, <code>std::size_t</code></td><td>Unteilbar zu schreibender Quellbereich.</td><td>Wird vor Schreibbeginn vollständig gegen Bereichsgrenzen geprüft.</td></tr>
      <tr><td><code>mode</code></td><td><code>tx::durability_mode</code></td><td>Nachgelagerte oder verschmolzene Persistenzstufe.</td><td>Standardmäßig <code>data_only</code> bei <code>sync_range</code> und <code>none</code> bei atomaren Schreibfunktionen.</td></tr>
    </tbody>
  </table>
</div>
</div>

<h2 id="wal-batches">4. WAL-Batches aufbauen &amp; committen (<code>tx::write_batch</code>)</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
tx::write_batch wb;
wb.put("acct:1", "100");
auto sp = wb.savepoint();
wb.put("acct:tmp", "999");
wb.erase("acct:old");
wb.rollback_to(sp);
wb.put(std::string_view{"acct:2"}, std::string_view{"250"});

auto next_p = tx_ops::pcommit_batch(wb, wal_file, 0, fast_io::seek_end, tx::durability_mode::data_only);
auto next_r = tx_ops::rcommit_batch(wb, mem_reg, fast_io::mnp::beg(0));
bool valid = tx_ops::verify_batch_frame(frame_bytes, frame_len);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Funktion / Parameter</th><th>Typ</th><th>Was übergeben wird</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>wb.put(key, val)</code> / <code>put_raw</code></td><td>Stringliterale, paarige <code>.data()/size()</code>-Bereiche oder Rohzeiger</td><td>Hängt einen Schlüssel-Wert-Eintrag an und erhöht <code>record_count()</code>.</td><td>Mischen Sie keinen Stringliteral-Schlüssel mit einem <code>std::string_view</code>-Wert: wandeln Sie beide in <code>std::string_view</code> um oder nutzen Sie <code>put_raw(kp, kl, vp, vl)</code>.</td></tr>
      <tr><td><code>wb.erase(key)</code> / <code>erase_raw</code></td><td>Literal, Bereich oder Zeiger + Länge</td><td>Hängt eine Lösch-Markierung an.</td><td>Auch formatierte Datensätze via <code>io::print(wb, ...)</code> gefolgt von <code>wb.add_record()</code> werden unterstützt.</td></tr>
      <tr><td><code>sp</code> (<code>savepoint()</code> / <code>rollback_to(sp)</code>)</td><td><code>tx::write_batch_savepoint</code></td><td>O(1)-Schnappschuss von Batch-Größe und Datensatzanzahl.</td><td><code>wb.clear()</code> leert den gesamten Batch und behält die Pufferkapazität bei.</td></tr>
      <tr><td><code>pcommit_batch</code> / <code>pcommit_batches</code></td><td><code>wb</code> (oder Bereich), <code>out_p</code>, P-Anker, <code>mode</code>, <code>torn_flag</code></td><td>Versiegelt den 12-Byte-Castagnoli-CRC32C-Header und schreibt an Position <code>pos</code> bzw. <code>(off, anchor)</code>.</td><td>Unterstützt <code>mnp::beg</code>/<code>cur</code>/<code>end</code> sowie <code>seek_beg</code>/<code>seek_cur</code>/<code>seek_end</code>; liefert den nächsten Datei-Offset.</td></tr>
      <tr><td><code>rcommit_batch</code> / <code>rcommit_batches</code></td><td><code>wb</code> (oder Bereich), <code>out_r</code>, R-Anker, <code>mode</code>, <code>torn_flag</code></td><td>Versiegelt und schreibt in eine begrenzte Region ab <code>beg &ge; 0</code> oder <code>end &le; 0</code> (lehnt <code>cur</code> und Überläufe spurlos ab).</td><td>Liefert den nächsten Regions-Offset (<code>std::size_t</code>).</td></tr>
      <tr><td><code>verify_batch_frame(first, len)</code></td><td><code>std::byte const*</code>, <code>std::size_t</code></td><td>Prüft Frame-Länge und maskierte CRC32C-Prüfsumme über Datensatzanzahl und Nutzdaten.</td><td>Liefert <code>true</code> bei intaktem Frame, sonst <code>false</code>.</td></tr>
    </tbody>
  </table>
</div>
</div>

<h2 id="verified-example">5. Vollständiges kompiliertes Beispiel (C++26)</h2>
<p>Kompiliert und ausgeführt mit <code>g++ -std=c++26 -O2 -I include -pthread</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="transactions_guide_demo.cc">
#include <cstddef>
#include <cstring>
#include <string_view>
#include <vector>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace tx = fast_io::tx;
namespace tx_ops = fast_io::operations::tx;

int main()
{
	// 1. atomic_record: keine Teiländerung bei Regionsüberlauf
	char arena[16];
	std::memset(arena, '#', sizeof(arena));
	fast_io::oregion_view reg{arena, sizeof(arena)};
	bool ovf_caught{};
	try
	{
		(void)io::rprint(mnp::tx::atomic_record(reg), 0u, "0123456789ABCDEF!"); // 17B > 16B
	}
	catch (...)
	{
		ovf_caught = true;
	}
	auto const reg_end = io::rprint(mnp::tx::atomic_record(reg), 0u, "TX=", 2026);

	// 2. rollback_guard + explizites checkpoint / rollback
	char obuf[32]{};
	fast_io::obuffer_view obv{obuf, obuf + sizeof(obuf)};
	io::print(obv, "HDR|");
	{
		tx::rollback_guard guard{obv};
		io::print(obv, "DISCARD");
	}
	auto const cp = tx_ops::checkpoint(obv);
	io::print(obv, "TEMP");
	tx_ops::rollback(obv, cp);
	{
		tx::rollback_guard guard{obv};
		io::print(obv, "OK=1");
		guard.commit();
	}

	// 3. torn_safe + persist auf ausgerichteter Speicherregion
	alignas(64) std::byte pmem[128]{};
	fast_io::byte_oregion_view breg{pmem, sizeof(pmem)};
	alignas(64) std::byte blk64[64];
	std::memset(blk64, 0x5A, sizeof(blk64));
	tx_ops::atomic_rwrite_all_bytes(breg, 64u, blk64, sizeof(blk64), tx::durability_mode::pmem_persist);
	tx_ops::persist_region(breg, mnp::end(-64), 64u);

	// 4. dsync + sync_range auf einer Datei
	fast_io::native_file wal{fast_io::io_temp};
	auto const p1 = io::pprint(mnp::tx::dsync(wal), mnp::beg(0), "REC1\n");
	tx_ops::sync_range(wal, mnp::beg(0), static_cast<std::size_t>(p1), tx::durability_mode::data_only);

	// 5. write_batch + savepoint + pcommit_batch(end) + rcommit_batch + verify_batch_frame
	tx::write_batch wb;
	wb.put("acct:1", "100");
	auto const sp = wb.savepoint();
	wb.put("acct:tmp", "999");
	wb.erase("acct:old");
	wb.rollback_to(sp);
	wb.put("acct:2", "250");

	auto const next_p = tx_ops::pcommit_batch(wb, wal, 0, fast_io::seek_end, tx::durability_mode::data_only);

	char rwal_buf[64]{};
	fast_io::oregion_view rwal{rwal_buf, sizeof(rwal_buf)};
	auto const next_r = tx_ops::rcommit_batch(wb, rwal, -static_cast<std::ptrdiff_t>(wb.frame_size()), fast_io::seek_end);

	std::vector<std::byte> raw(wb.frame_size());
	fast_io::operations::pread_all_bytes(wal, p1, raw.data(), raw.size());
	bool ok_valid = tx_ops::verify_batch_frame(raw.data(), raw.size());
	raw[8] ^= std::byte{0x01};
	bool ok_corrupt = tx_ops::verify_batch_frame(raw.data(), raw.size());

	io::println("ovf=", ovf_caught,
				" arena=", std::string_view{arena, sizeof(arena)},
				" reg_end=", reg_end,
				" obv=", std::string_view{obv.begin(), obv.curr_ptr},
				" pmem64=0x", mnp::hex(static_cast<unsigned>(pmem[64])),
				" p1=", p1,
				" cnt=", wb.record_count(),
				" fsz=", wb.frame_size(),
				" next_p=", next_p,
				" next_r=", next_r,
				" ok=", ok_valid,
				" corrupt=", ok_corrupt);
}
</script>
<script type="text/x-code" data-lang="text" data-title="Beobachtete Ausgabe (g++ -std=c++26 -O2 -pthread)">
ovf=1 arena=TX=2026######### reg_end=7 obv=HDR|OK=1 pmem64=0x5a p1=5 cnt=2 fsz=48 next_p=53 next_r=64 ok=1 corrupt=0
</script>

<h2 id="pitfalls">6. Häufige Fallstricke</h2>
<ul>
  <li><strong>Mischen von Stringliteral und <code>std::string_view</code> in <code>wb.put</code>:</strong> Schreiben Sie <code>wb.put(std::string_view{"k"}, sv)</code> oder <code>wb.put_raw(...)</code>, statt ein Literal mit einer <code>string_view</code> zu kombinieren.</li>
  <li><strong>Positives <code>mnp::end(+n)</code> auf Regionen:</strong> Ein zur Laufzeit positives <code>mnp::end(+n)</code> an <code>rcommit_batch</code> oder <code>atomic_rwrite_all_bytes</code> wirft <code>fast_io::error (Invalid argument)</code>; positive Konstanten werden bereits beim Kompilieren abgewiesen.</li>
</ul>

<div class="callout note">
  <p class="callout-title">Möchten Sie wissen, wie es intern funktioniert?</p>
  <p>Lesen Sie <a href="#/transactional">Tx-Konzepte: Atomares Schreiben, CRC32C &amp; Persistenz</a> und <a href="#/tx-batch">WAL-Batch-Zustandsautomat &amp; Recovery</a> in der Entwicklerdokumentation für Details zu <code>RWF_ATOMIC</code>, Cacheline-Flushes und WAL-Framing.</p>
</div>
`
});
