FIO.page('de', 'composition', {
  title: 'Kombination von Async-, Parallel- & Transaktions-Indikatoren',
  lead: 'Wie fast_io mnp::async, mnp::parallel* und mnp::tx::* orthogonal auf Stream-, Positioned- und Region-Geräten kombiniert und verschachtelte Wrapper auf einen kanonischen Ausführungsplan normalisiert.',
  badges: [
    { kind: 'accent', text: 'async × parallel × tx' },
    { kind: 'info', text: 'Kanonische Normalisierung' },
    { kind: 'ok', text: 'Konfliktfreie Komposition' }
  ],
  html: String.raw`
<div class="callout note"><strong>Sie nutzen fast_io in Ihrer Anwendung?</strong> Siehe Anwender-Leitfaden: <a href="#/tut-combining">Async, Parallel &amp; Tx kombinieren</a></div>
<h2 id="overview">1. Orthogonale Ausführungsachsen über SRP-Endpunkten</h2>
<p>In <code>fast_io</code> bestimmt das I/O-Endpunktmodell (Stream, Positioned oder Region), <em>wohin</em> Bytes gelangen, während Indikator-Wrapper in <code>fast_io::mnp</code> unabhängig drei orthogonale Ausführungsachsen steuern:</p>
<ul>
  <li><strong>Zeitachse (<code>mnp::async</code>)</strong>: hebt blockierenden Abschluss in eine träge ausgeführte Coroutine-Task, deren Beobachtungspunkte eine kausale Halbordnung <code>(P, &lt;)</code> erfüllen (<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2106">operations.h</a>).</li>
  <li><strong>Parallelitätsachse (<code>mnp::parallel*</code>)</strong>: bindet einen Scheduler (wie <code>work_stealing_pool</code>) sowie Partitionierer/Granularität, um Formatierung, Reduktion, Transcodierung oder unabhängige Offset-Shards parallel auszuführen (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="1958">parallel_io.h</a>).</li>
  <li><strong>Sicherheits- &amp; Persistenzachse (<code>mnp::tx::*</code>)</strong>: führt <code>tx_spec</code>-Flags für Vorab-Überlaufprüfung (<code>atomic_record</code>), Torn-Safe-Ausrichtung (<code>torn_safe</code>) und Flush-Barrieren (<code>dsync</code>, <code>fsync</code>, <code>fullfsync</code>, <code>persist</code>) zusammen (<a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="232">transactional_io.h</a>).</li>
</ul>

<h2 id="combo-region-anim">2. Live-Animation: Begrenzte Region × Parallel × Async × Atomic Record</h2>
<p>Beobachten Sie die vollständige 6-stufige Pipeline beim parallelen Formatieren in eine begrenzte <code>oregion_view</code> unter <code>mnp::tx::atomic_record</code> und <code>mnp::async</code>. Schalten Sie Indikatoren um, permutieren Sie die Verschachtelungsreihenfolge oder injizieren Sie einen Überlauf:</p>
<div class="fio-widget" data-widget="combo-anim" data-config='{"mode":"region","async":true,"parallel":true,"tx":true}'></div>

<h2 id="commutativity">3. Kommutativität &amp; Kanonische Form</h2>
<p>Im einheitlichen Operations-Dispatcher wird jeder beliebig verschachtelte Wrapper-Stack vor der Planung in die kanonische Hierarchie zerlegt:</p>
<div class="callout info">
  <div class="callout-title">Kanonische Ausführungshierarchie</div>
  <code>basic_async&lt;point_selection&lt;...&gt;, basic_parallel_hint&lt;Scheduler, basic_tx_endpoint&lt;tx_spec{...}, Device&gt;&gt;&gt;</code>
</div>
<p>Mehrere <code>mnp::tx::*</code>-Indikatoren derselben Achse verschmelzen bereits bei der Konstruktion via bitweisem <code>tx_spec::operator|</code>, sodass permutierte <code>dsync</code>/<code>atomic_record</code>-Wrapper exakt denselben C++-Typ ergeben (nachweisbar per <code>static_assert(std::same_as&lt;...&gt;)</code>). Über verschiedene Achsen hinweg (<code>async</code>, <code>parallel</code>, <code>tx</code>) spiegeln die äußeren Wrapper-Typen zwar die Aufrufreihenfolge wider, werden aber in <code>io::rprint</code> / <code>io::pprint</code> auf identisches Laufzeitverhalten, Byte-Ausgabe und Überlauf-Rollback normalisiert.</p>

<h2 id="combo-positioned-anim">4. Live-Animation: Positioned Datei-Async × Persistenz</h2>
<p>Für das Anfügen von WAL-Frames oder Audit-Logs auf Datenträger (Positioned <code>P</code>-Modell) ohne mehrthreadiges Shard-Formatieren kombinieren Sie <code>mnp::async</code> direkt mit <code>mnp::tx::dsync</code>:</p>
<div class="fio-widget" data-widget="combo-anim" data-config='{"mode":"positioned","async":true,"parallel":false,"tx":true}'></div>

<h2 id="api-reference">5. Indikator-Signaturen &amp; Vollständige Parameterreferenz</h2>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <auto... Indices, typename T>
[[nodiscard]] inline constexpr auto mnp::async(T &&value);
</script>
<div class="api-body">
  <p>Hebt einen (bereits umhüllten oder rohen) Endpunkt in eine Coroutine-fähige Operation mit selektierten Beobachtungspunkten <code>Indices...</code>. Quelle: <a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2106">operations.h</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td>Indices...</td><td><code>auto...</code> (Nicht-Typ-Template-Parameter)</td><td>Wählt Beobachtungspunkte als Start-Handles in <code>point_selection&lt;Indices...&gt;</code> aus.</td><td>Leeres Pack wählt alle Standard-Beobachtungspunkte.</td></tr>
      <tr><td>value</td><td><code>T&amp;&amp;</code> (<code>capturable</code>)</td><td>Endpunkt (inkl. <code>basic_parallel_hint</code> / <code>basic_tx_endpoint</code>) oder Operand; Lvalues werden referenziert, Rvalues verschoben.</td><td>Dieselbe Achse nicht doppelt einwickeln.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>basic_async&lt;point_selection&lt;Indices...&gt;, T&gt;</code>.</div>
  <div class="throws"><strong>Exceptions:</strong> Konstruktion propagiert nur den Move von <code>value</code>; I/O- und Bereichsfehler werden bei <code>co_await</code> oder <code>.get()</code> geworfen.</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <scheduler Sched, typename Ep>
[[nodiscard]] inline constexpr auto mnp::parallel(Sched &sched, Ep &&ep) noexcept;

template <scheduler Sched, typename Partitioner, typename Ep>
[[nodiscard]] inline constexpr auto mnp::parallel_affinity(
    Sched &sched, Partitioner &part, Ep &&ep, ::std::size_t chunk_size = 0u) noexcept;
</script>
<div class="api-body">
  <p>Bindet Thread-Pool-Ausführungshinweise für Shard-Formatierung, Präfixsummen-Offsetplanung und parallele Bereichsoperationen (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="1958">parallel_io.h</a>).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>Sched&amp;</code> (<code>fast_io::parallel::scheduler</code>)</td><td>Scheduler-Instanz (z. B. <code>work_stealing_pool</code>) mit Worker-Threads und Stealing-Deques.</td><td>Muss bei Kombination mit <code>mnp::async</code> bis zum Operationsende gültig bleiben.</td></tr>
      <tr><td>part</td><td><code>Partitioner&amp;</code> (<code>affinity_partitioner</code>)</td><td>Lokalitätsvektor, der frühere Shard-zu-Worker-Zuordnungen zwischen wiederholten Aufrufen speichert.</td><td>Nur für <code>parallel_affinity</code> erforderlich.</td></tr>
      <tr><td>ep</td><td><code>Ep&amp;&amp;</code></td><td>Basis-Endpunkt oder bereits umhüllter <code>basic_tx_endpoint</code> / <code>basic_async</code>-Adapter.</td><td>Perfekt weitergeleitet in <code>basic_parallel_hint</code>.</td></tr>
      <tr><td>chunk_size</td><td><code>::std::size_t</code></td><td>Minimale Anzahl Elemente/Bytes pro Task-Granulat zur Reduktion von Stealing-Overhead.</td><td><code>0u</code> aktiviert adaptive Work-Stealing-Aufteilung.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>basic_parallel_hint&lt;Sched*, Ep&gt;</code> (bzw. Affinitäts-Policy-Wrapper).</div>
  <div class="throws"><strong>Exceptions:</strong> Konstruktion streng <code>noexcept</code>; Worker-Exceptions werden beim Join/Await weitergeleitet.</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename Ep>
[[nodiscard]] inline constexpr auto mnp::tx::atomic_record(Ep &&ep) noexcept;

template <typename Ep>
[[nodiscard]] inline constexpr auto mnp::tx::dsync(Ep &&ep) noexcept;

template <fast_io::tx::durability_mode Mode, typename Ep>
[[nodiscard]] inline constexpr auto mnp::tx::durable(Ep &&ep) noexcept;
</script>
<div class="api-body">
  <p>Aktiviert transaktionale Bereichsprüfung (<code>atomic_record</code>) und Persistenzbarrieren (<code>dsync</code> = <code>data_only</code>, <code>fsync</code> = <code>full_metadata</code>, <code>fullfsync</code> = <code>full_physical</code>, <code>persist</code> = <code>pmem_persist</code>). Quelle: <a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="344">transactional_io.h</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td>Mode</td><td><code>fast_io::tx::durability_mode</code></td><td>Template-Enum für <code>durable&lt;Mode&gt;</code>: <code>none</code>, <code>data_only</code>, <code>full_metadata</code>, <code>full_physical</code>, <code>pmem_persist</code>.</td><td><code>dsync</code> legt <code>data_only</code> fest.</td></tr>
      <tr><td>ep</td><td><code>Ep&amp;&amp;</code></td><td>Endpunkt oder verschachtelter Wrapper. Ist <code>ep</code> schon ein <code>basic_tx_endpoint</code>, wird via <code>tx_spec::operator|</code> zusammengeführt.</td><td>Unter allen <code>mnp::tx::*</code> strikt kommutativ.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>basic_tx_endpoint&lt;Spec, UnwrappedEp&gt;</code>.</div>
  <div class="throws"><strong>Exceptions:</strong> Konstruktion ist <code>noexcept</code>; überlaufende atomare Records werfen vor dem ersten geschriebenen Byte.</div>
</div>
</div>

<h2 id="decision-matrix">6. Entscheidungsmatrix: Kombination &amp; Reihenfolge</h2>
<table>
  <thead><tr><th>Anwendungsfall</th><th>Modell</th><th>Empfohlene Komposition</th><th>Begründung</th></tr></thead>
  <tbody>
    <tr><td>Parallele Batch-Serialisierung in RAM-/mmap-Puffer</td><td>Region (<code>R</code>)</td><td><code>mnp::async(mnp::parallel(pool, mnp::tx::atomic_record(reg)))</code></td><td>Cursorfreie Offset-Shards, Alles-oder-nichts-Überlaufschutz, unterbrechbares Warten.</td></tr>
    <tr><td>WAL-Frame-Append / Redo-Log-Persistierung</td><td>Positioned (<code>P</code>)</td><td><code>tx_ops::pcommit_batch(wb, pf, off, durability_mode::data_only)</code> oder <code>mnp::async(mnp::tx::dsync(pf))</code></td><td>Expliziter Offset, CRC32C-maskierter Frame-Header, Daten-Sync ohne Metadaten-Overhead.</td></tr>
    <tr><td>Generische Middleware-Schichten</td><td>Beliebiges <code>P</code> / <code>R</code></td><td>Beliebige Permutation von <code>async</code>, <code>parallel</code>, <code>tx</code></td><td>Dispatch normalisiert vor Ausführung; äußerer Wrapper drückt lokale Aufrufer-Intention aus.</td></tr>
    <tr><td>Kleine Skalar-Ausgabe</td><td>Stream (<code>S</code>)</td><td>Direktes <code>io::print(obf, val)</code> ohne Indikatoren</td><td>Kein Coroutine-Frame- oder Thread-Pool-Overhead auf dem schnellen Pfad.</td></tr>
  </tbody>
</table>

<h2 id="verified-combo">7. Kompiliertes &amp; verifiziertes Drei-Achsen-Programm (Region + Parallel + Async + WAL)</h2>
<p>Dieses eigenständige C++26-Programm wurde auf HEAD <code>8eb2fcdc</code> kompiliert und ausgeführt: Es prüft (1) die Typidentität von <code>mnp::tx::*</code> mittels <code>static_assert(std::same_as&lt;...&gt;)</code>, (2) identische Byte-Ausgabe und 0-Byte-Schmutz-Rollback bei drei Permutationen auf <code>io::rprint</code> sowie (3) die Kombination aus <code>par::parallel_reduce</code>, asynchronem <code>mnp::tx::dsync</code>-Schreiben und CRC32C-versiegeltem <code>tx::write_batch</code> WAL-Commit.</p>
<script type="text/x-code" data-lang="cpp" data-title="Verifizierte Drei-Achsen-Komposition + WAL-Commit (C++26)">
#include <concepts>
#include <cstddef>
#include <functional>
#include <string_view>
#include <type_traits>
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
    alignas(16) char reg_buf[64]{};
    fast_io::oregion_view reg{reg_buf, sizeof(reg_buf)};

    // Gleichachsige mnp::tx::*-Wrapper kollabieren zu demselben tx_spec-Typ
    auto t1 = mnp::tx::dsync(mnp::tx::atomic_record(reg));
    auto t2 = mnp::tx::atomic_record(mnp::tx::dsync(reg));
    static_assert(std::same_as<decltype(t1), decltype(t2)>, "tx_spec collapses identically");

    // Alle Permutationen von async / parallel / tx erzeugen im Dispatch identische Ausgabe
    auto o1 = io::rprint(mnp::async(mnp::parallel(pool, mnp::tx::atomic_record(reg))), 0u, "[10]", "[20]", "[30]", "[40]").get();

    alignas(16) char buf2[64]{};
    fast_io::oregion_view reg2{buf2, sizeof(buf2)};
    auto o2 = io::rprint(mnp::tx::atomic_record(mnp::parallel(pool, mnp::async(reg2))), 0u, "[10]", "[20]", "[30]", "[40]").get();

    alignas(16) char buf3[64]{};
    fast_io::oregion_view reg3{buf3, sizeof(buf3)};
    auto o3 = io::rprint(mnp::parallel(pool, mnp::async(mnp::tx::atomic_record(reg3))), 0u, "[10]", "[20]", "[30]", "[40]").get();

    io::println("same_tx_type=", std::same_as<decltype(t1), decltype(t2)>);
    io::println("o1=", std::string_view(reg_buf, o1), " bytes=", o1);
    io::println("o2=", std::string_view(buf2, o2), " bytes=", o2);
    io::println("o3=", std::string_view(buf3, o3), " bytes=", o3);

    // Atomarer Überlaufschutz bricht ab, ohne Bytes zu verändern
    bool overflow_caught = false;
    alignas(16) char small_buf[8]{'#','#','#','#','#','#','#','#'};
    fast_io::oregion_view small_reg{small_buf, sizeof(small_buf)};
    try
    {
        io::rprint(mnp::async(mnp::parallel(pool, mnp::tx::atomic_record(small_reg))), 0u, "[10]", "[20]", "[30]").get();
    }
    catch (...) { overflow_caught = true; }
    io::println("overflow_caught=", overflow_caught, " untouched=", std::string_view(small_buf, sizeof(small_buf)));

    // Parallel Reduce + Async dsync pprint + CRC32C WAL write_batch Commit
    std::uint_least64_t sum = par::parallel_reduce(
        pool, par::blocked_range<std::size_t>{std::size_t{}, o1}, std::uint_least64_t{0},
        [&](std::size_t b, std::size_t e, std::uint_least64_t init) {
            for (std::size_t i = b; i != e; ++i) init += static_cast<unsigned char>(reg_buf[i]);
            return init;
        },
        std::plus<>{});

    fast_io::native_file pf{fast_io::io_temp};
    auto pend = io::pprint(mnp::async(mnp::tx::dsync(pf)), 0, std::string_view(reg_buf, o1)).get();

    tx::write_batch wb;
    wb.put(std::string_view{"r1"}, std::string_view{reg_buf, o1});
    wb.put("seq", "42");
    wb.seal();
    auto wal_end = tx_ops::pcommit_batch(wb, pf, pend, tx::durability_mode::data_only);

    std::byte frame_buf[256]{};
    auto const wal_len = static_cast<std::size_t>(wal_end - pend);
    fast_io::operations::pread_all(pf, pend, frame_buf, wal_len);
    bool const crc_ok = tx_ops::verify_batch_frame(frame_buf, wal_len);

    io::println("pend=", pend, " wal_len=", wal_len, " rec=", wb.record_count(), " crc_ok=", crc_ok, " byte_sum=", sum);
    return crc_ok ? 0 : 1;
}
</script>
<script type="text/x-code" data-lang="sh" data-title="Beobachtetes stdout (g++ 15.2 -std=c++26 -O2)">
same_tx_type=1
o1=[10][20][30][40] bytes=16
o2=[10][20][30][40] bytes=16
o3=[10][20][30][40] bytes=16
overflow_caught=1 untouched=########
pend=16 wal_len=53 rec=2 crc_ok=1 byte_sum=1130
</script>
`
});
