FIO.page('de', 'tut-parallel', {
  title: 'Parallele E/A & Threads',
  lead: 'Skalieren Sie Formatierung, Massenkopien, Reduktionen und Sortierung mit work_stealing_pool, mnp::parallel(pool, target), parallel_for, parallel_reduce und vektorisierten Sortierverfahren über alle CPU-Kerne.',
  badges: [
    { text: 'Benutzerhandbuch', kind: 'info' },
    { text: 'mnp::parallel', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="overview">1. Zwei Wege für Parallelität in fast_io</h2>
<p><code>fast_io</code> ermöglicht Multithreading-Skalierung über einen einzigen wiederverwendbaren Thread-Pool (<code>fast_io::parallel::work_stealing_pool</code>) auf zwei klare Arten:</p>
<ul>
  <li><strong>Parallele E/A-Wrapper (<code>mnp::parallel*</code>):</strong> Umschließen Sie eine Speicherregion, Datei oder Nutzlast innerhalb von <code>io::rprint</code>, <code>io::pprint</code> oder <code>io::rrtransmit</code> mit <code>mnp::parallel(pool, target)</code> oder <code>mnp::parallel_streaming(pool, target)</code>. Worker formatieren Abschnitte gleichzeitig und schreiben ohne Vermischung an deterministische Offsets.</li>
  <li><strong>Parallele CPU-Algorithmen (<code>fast_io::parallel::*</code> &amp; SIMD-Sorts):</strong> Führen Sie <code>parallel_for</code>, <code>parallel_reduce</code>, <code>parallel_sort</code>, <code>simd_timsort</code> und <code>simd_vqsort</code> direkt auf demselben Pool aus, ohne ein zweites Thread-Framework einzubinden.</li>
</ul>

<h2 id="interactive-demo">2. Interaktive Work-Stealing- &amp; Layout-Vorschau</h2>
<p>Passen Sie Thread-Anzahl, Scheduling-Hinweis und Chunk-Größe unten an, um zu beobachten, wie Work-Stealing-Warteschlangen Last ausbalancieren und exakt die Byte-Reihenfolge der Einzelthread-Ausführung wahren:</p>
<div class="fio-widget" data-widget="parallel-anim" data-config='{"pool":8,"hint":"parallel","grain":2}'></div>

<h2 id="pool-and-hints">3. Thread-Pool &amp; Endpunkt-Wrapper</h2>

<h3 id="api-pool-wrappers">3.1 <code>work_stealing_pool</code> &amp; <code>mnp::parallel*</code>-Wrapper</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::parallel::work_stealing_pool pool{4};

auto n1 = fast_io::io::rprint(fast_io::mnp::parallel(pool, reg), 0u, payload);
auto n2 = fast_io::io::rprint(fast_io::mnp::parallel_static(pool, reg, 64u), 0u, payload);
auto n3 = fast_io::io::rprint(fast_io::mnp::parallel_grained(pool, 64u, reg), 0u, payload);
auto n4 = fast_io::io::rprint(fast_io::mnp::parallel_streaming(pool, reg), 0u, payload);

fast_io::parallel::affinity_partitioner part;
auto n5 = fast_io::io::rprint(fast_io::mnp::parallel_affinity(pool, part, reg), 0u, payload);
auto n6 = fast_io::io::rprint(fast_io::mnp::parallel_numa(pool, 0u, reg), 0u, payload);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ</th><th>Was übergeben wird</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>requested_threads</code></td><td><code>std::size_t</code></td><td>Anzahl der Worker im <code>work_stealing_pool</code>. <code>1</code> erzwingt Single-Thread-Ausführung.</td><td><code>0u</code> erkennt verfügbare CPU-Kerne automatisch.</td></tr>
      <tr><td><code>pool</code> / <code>sched</code></td><td><code>work_stealing_pool&amp;</code></td><td>Optionale Referenz auf einen Thread-Pool; lassen Sie den ersten Parameter weg, um den globalen Pool zu nutzen.</td><td>Muss bis zum Ende des umschlossenen Aufrufs gültig bleiben.</td></tr>
      <tr><td><code>target</code></td><td>Region, Datei oder innerer Wrapper</td><td>Ziel- oder Quellendpunkt für <code>mnp::parallel*</code>.</td><td>Beachten Sie, dass bei <code>parallel_grained</code> <code>grain</code> vor <code>target</code> steht.</td></tr>
      <tr><td><code>grain</code></td><td><code>std::size_t</code></td><td>Mindestanzahl an Elementen oder Bytes pro Arbeits-Shard vor Stopp der Aufteilung.</td><td><code>0u</code> lässt <code>fast_io</code> automatisch eine cache-freundliche Granularität wählen.</td></tr>
      <tr><td><code>part</code></td><td><code>affinity_partitioner&amp;</code></td><td>Speichert frühere Shard-zu-Worker-Zuordnungen für hohe L1/L2-Cache-Trefferraten bei wiederholten Durchläufen.</td><td>Dasselbe <code>part</code>-Objekt über Schleifendurchläufe hinweg wiederverwenden.</td></tr>
      <tr><td><code>numa_node</code></td><td><code>std::size_t</code></td><td>Nullbasierter NUMA-Sockel-Index für <code>parallel_numa</code>.</td><td>Fällt auf Einzel-Sockel-Systemen sicher zurück.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabewert:</strong> Jeder <code>mnp::parallel*</code>-Helfer liefert einen leichtgewichtigen Wrapper für <code>io::rprint</code>, <code>io::pprint</code>, <code>io::print</code>, <code>io::scan</code> oder <code>io::*transmit*</code>. <code>mnp::parallel_streaming</code> nutzt auf zusammenhängenden Speicherregionen nicht-temporale Schreibbefehle zur Entlastung des CPU-Caches.</div>
</div>
</div>

<h3 id="api-descriptors">3.2 Parallele Bereichs-, Datensatz- &amp; Füll-Deskriptoren</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Alle Elemente eines Random-Access-Bereichs gleichzeitig formatieren:
// WICHTIG: auto &sink per Referenz annehmen, damit Schreibvorgänge den Puffer füllen!
auto d1 = fast_io::mnp::parallel_range(items, 16u, [](auto &sink, auto const &elem) {
	fast_io::io::print(sink, elem, '\n');
});

// N Datensätze per Index [0, count) parallel erzeugen:
auto d2 = fast_io::mnp::parallel_records(1000u, 16u, [](auto &sink, std::size_t idx) {
	fast_io::io::print(sink, "id=", idx, '\n');
});

// count Bytes parallel mit konstantem Wert füllen:
auto d3 = fast_io::mnp::parallel_fill(std::byte{'#'}, 4096u);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ</th><th>Was übergeben wird</th><th>Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>items</code> / <code>first, last</code></td><td>Random-Access-Bereich oder Iteratorpaar</td><td>Elemente, die in <code>parallel_range</code> parallel formatiert werden.</td><td>Ausgabereihenfolge entspricht immer exakt <code>[begin, end)</code>.</td></tr>
      <tr><td><code>item_count</code></td><td><code>std::size_t</code></td><td>Anzahl logischer Datensätze (Indizes <code>0 .. item_count - 1</code>) in <code>parallel_records</code>.</td><td><code>0u</code> erzeugt eine leere Operation.</td></tr>
      <tr><td><code>max_bytes_per_item</code></td><td><code>std::size_t</code></td><td>Obergrenze in Bytes für einen einzelnen formatierten Datensatz.</td><td>Wählen Sie einen sicheren Pufferwert (z. B. <code>16u</code> oder <code>64u</code>), damit Staging-Puffer nicht überlaufen.</td></tr>
      <tr><td><code>fn</code></td><td>Aufrufbares Objekt</td><td><code>[](auto &amp;sink, elem)</code> oder <code>[](auto &amp;sink, std::size_t idx)</code>. <code>sink</code> stets per Referenz (<code>auto &amp;sink</code>) übernehmen.</td><td>Wer <code>sink</code> per Wert übernimmt, beschreibt nur eine Kopie und erhält 0 Bytes Ausgabe.</td></tr>
      <tr><td><code>byte_val, count</code></td><td><code>std::byte</code>, <code>std::size_t</code></td><td>Füll-Bytewert und Gesamtanzahl für <code>parallel_fill</code>.</td><td>Ideal kombinierbar mit <code>mnp::parallel_streaming</code> bei großen Puffern.</td></tr>
    </tbody>
  </table>
</div>
</div>

<h2 id="algorithms">4. <code>parallel_for</code>, <code>parallel_reduce</code> &amp; vektorisiertes Sortieren</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
namespace par = fast_io::parallel;

// 1. Index-Schleife oder blocked_range-Schleife:
par::parallel_for(pool, std::size_t{0}, n, [&](std::size_t i) noexcept { /* ... */ });
par::parallel_for(pool, par::blocked_range<std::size_t>{0, n, 1024},
				  [&](std::size_t b, std::size_t e, std::size_t worker_id) noexcept { /* ... */ });

// 2. Paralleles Map-Reduce über blocked_range:
auto total = par::parallel_reduce(
	pool, par::blocked_range<std::size_t>{0, n, 2048}, std::uint_least64_t{0},
	[](std::size_t b, std::size_t e, std::uint_least64_t acc) noexcept { /* fold [b, e) */ return acc; },
	[](std::uint_least64_t x, std::uint_least64_t y) noexcept { return x + y; });

// 3. Multi-ISA vektorisiertes Sortieren (Single-Thread & parallel):
fast_io::operations::simd_vqsort(vec);          // ideal für zufällige / unsortierte Felder
fast_io::operations::simd_timsort(vec);         // ideal für bereits fast sortierte Felder
par::parallel_sort(pool, vec);                  // wählt automatisch parallel_timsort vs. parallel_qsort
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ</th><th>Was übergeben wird</th><th>Standard / Hinweise</th></tr></thead>
    <tbody>
      <tr><td><code>pool</code></td><td><code>work_stealing_pool&amp;</code></td><td>Optionaler führender Pool-Parameter; ohne ihn wird der globale Scheduler genutzt.</td><td>Alle Algorithmen beenden ihre Arbeit, bevor sie zurückkehren.</td></tr>
      <tr><td><code>first, last</code> / <code>range</code></td><td>Ganzzahlpaar oder <code>blocked_range&lt;size_t&gt;{first, last, grain}</code></td><td>Halboffenes Intervall <code>[first, last)</code> zur Verteilung auf Worker.</td><td><code>grain</code> ist in <code>blocked_range</code> mit <code>1u</code> vorbelegt.</td></tr>
      <tr><td><code>body</code></td><td>Aufrufbares Objekt</td><td><code>(Index i)</code> für die Index-Variante oder <code>(size_t b, size_t e, size_t wid)</code> bzw. <code>(blocked_range)</code> für Bereichs-Formen.</td><td>Schreiben Sie pro Worker nur auf disjunkte Indizes.</td></tr>
      <tr><td><code>identity</code></td><td>Werttyp <code>V</code></td><td>Neutrales Startelement (z. B. <code>0</code>) für <code>parallel_reduce</code>.</td><td>Wird bei leerem Bereich unverändert zurückgegeben.</td></tr>
      <tr><td><code>map_fn, combine_fn</code></td><td>Aufrufbare Objekte</td><td><code>map_fn(b, e, acc)</code> faltet ein Segment; <code>combine_fn(a, b)</code> führt Teilergebnisse zusammen.</td><td><code>combine_fn</code> sollte assoziativ sein.</td></tr>
      <tr><td><code>rng</code> / <code>first, last</code>, <code>comp</code></td><td>Random-Access-Bereich/Iteratoren, Vergleichsobjekt</td><td>In-Place-Daten für <code>simd_vqsort</code>, <code>simd_timsort</code> oder <code>parallel_sort</code>.</td><td><code>comp</code> nutzt standardmäßig <code>std::less&lt;&gt;{}</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabewert:</strong> <code>parallel_for</code> und alle Sortierfunktionen liefern <code>void</code>; <code>parallel_reduce</code> liefert den kombinierten Wert vom Typ <code>V</code>.</div>
</div>
</div>

<h2 id="verified-example">5. Vollständiges kompiliertes Beispiel (C++26)</h2>
<p>Kompiliert und ausgeführt mit <code>g++ -std=c++26 -O2 -I include -pthread</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="parallel_guide_demo.cc">
#include <array>
#include <cstddef>
#include <cstdint>
#include <string_view>
#include <vector>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace par = fast_io::parallel;

int main()
{
	par::work_stealing_pool pool{4};

	// 1. parallel_for über [0, 8)
	std::array<std::uint_least32_t, 8> squares{};
	par::parallel_for(pool, std::size_t{0}, squares.size(), [&](std::size_t i) noexcept {
		squares[i] = static_cast<std::uint_least32_t>((i + 1u) * (i + 1u));
	});

	// 2. parallel_reduce über blocked_range
	auto sum_sq = par::parallel_reduce(
		pool, par::blocked_range<std::size_t>{0, squares.size(), 2}, std::uint_least64_t{0},
		[&](std::size_t b, std::size_t e, std::uint_least64_t acc) noexcept {
			for (std::size_t i{b}; i != e; ++i)
				acc += squares[i];
			return acc;
		},
		[](std::uint_least64_t a, std::uint_least64_t b) noexcept { return a + b; });

	// 3. mnp::parallel(pool, region) mit mnp::parallel_range (auto &sink als Referenz!)
	char out_buf[64]{};
	fast_io::oregion_view out_reg{out_buf, sizeof(out_buf)};
	auto n_written = io::rprint(
		mnp::parallel(pool, out_reg), 0u,
		mnp::parallel_range(squares, 8u, [](auto &sink, std::uint_least32_t v) {
			io::print(sink, "[", v, "]");
		}));

	// 4. mnp::parallel_streaming mit mnp::parallel_fill
	std::array<char, 16> fill_buf{};
	fast_io::oregion_view fill_reg{fill_buf.data(), fill_buf.size()};
	auto n_fill = io::rprint(mnp::parallel_streaming(pool, fill_reg), 0u,
							 mnp::parallel_fill(std::byte{'#'}, 16u));

	// 5. simd_vqsort, simd_timsort und parallel_sort
	std::vector<std::uint_least32_t> rnd{42, 7, 99, 13, 5, 81, 1, 64};
	fast_io::operations::simd_vqsort(rnd);
	std::vector<std::uint_least32_t> nearly{1, 2, 3, 5, 4, 6, 7, 8};
	fast_io::operations::simd_timsort(nearly);
	std::vector<std::uint_least32_t> big{30, 10, 50, 20, 40};
	par::parallel_sort(pool, big);

	io::println("sum_sq=", sum_sq,
				" n_written=", n_written,
				" out=", std::string_view{out_buf, n_written},
				" fill=", std::string_view{fill_buf.data(), n_fill},
				" vq0=", rnd.front(),
				" tim=", mnp::rgvw(nearly, ","),
				" ps=", mnp::rgvw(big, ","));
}
</script>
<script type="text/x-code" data-lang="text" data-title="Beobachtete Ausgabe (g++ -std=c++26 -O2 -pthread)">
sum_sq=204 n_written=29 out=[1][4][9][16][25][36][49][64] fill=################ vq0=1 tim=1,2,3,4,5,6,7,8 ps=10,20,30,40,50
</script>

<h2 id="pitfalls">6. Häufige Fallstricke</h2>
<ul>
  <li><strong><code>sink</code> in <code>parallel_range</code> per Wert übernehmen:</strong> <code>[](auto sink, T v)</code> verändert nur eine lokale Kopie und hinterlässt 0 Bytes Ausgabe. Schreiben Sie immer <code>[](auto &amp;sink, T v)</code>.</li>
  <li><strong>Lebensdauer des Thread-Pools:</strong> Bei Kombination von <code>mnp::parallel(pool, target)</code> mit <code>mnp::async</code> muss <code>pool</code> über <code>.get()</code> bzw. <code>co_await</code> hinaus bestehen bleiben.</li>
  <li><strong>Mini-Schleifen nicht unnötig verteilen:</strong> Sehr kleine Bereiche (&lt; wenige tausend Operationen) laufen inline schneller; bei 1 Thread oder winzigen Bereichen umgeht <code>fast_io</code> den Pool-Overhead selbstständig.</li>
</ul>

<div class="callout note">
  <p class="callout-title">Möchten Sie wissen, wie es intern funktioniert?</p>
  <p>Schauen Sie in der Entwicklerdokumentation unter <a href="#/parallel">Multithreading-Indikatoren (mnp::parallel*)</a> und <a href="#/parallel-algorithms">Scheduler-Gitter, Work Stealing &amp; NUMA</a> vorbei, um mehr über Zwei-Pass-Präfixsummen und Chase-Lev-Deques zu erfahren.</p>
</div>
`
});
