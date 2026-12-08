FIO.page('de', 'parallel-algorithms', {
  title: 'Scheduler-Verband, Work Stealing & NUMA',
  lead: 'Wie fast_io parallele Ausführung in einem 4-stufigen CDP-Scheduler-Verband mit dreistufigem CCX/NUMA-Work-Stealing, SMT-begrenzten NUMA-Slabs, reinen CPU-Algorithmen und Zwei-Pass-Präfixsummen-SRP-Sharding organisiert.',
  badges: [
    { kind: 'info', text: '4-Stufen-Scheduler-Verband' },
    { kind: 'ok', text: 'Null-Overhead-Seriell-Bypass' }
  ],
  html: String.raw`
<div class="callout note"><strong>Sie nutzen fast_io in Ihrer Anwendung?</strong> Siehe Anwender-Leitfaden: <a href="#/tut-parallel">Parallele E/A &amp; Threads</a></div>
<h2 id="scheduler-lattice">1. Vierstufiger orthogonaler Scheduler-Konzeptverband</h2>
<p>Während <a href="#/parallel">Multithreading-Indikatoren (<code>mnp::parallel*</code>)</a> Endpunkt-Wrapper und Nutzlast-Deskriptoren behandelt, beschreibt diese Seite die zugrunde liegende Scheduler-Hierarchie in <code>fast_io::parallel</code>, alle Vokabulartypen, sämtliche parallelen CPU-Algorithmen und deren SRP-E/A-Sharding (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="700">parallel_io.h</a>).</p>
<p>Jeder Scheduler in <code>fast_io::parallel</code> ordnet sich in einen 4-stufigen CDP-Konzeptverband ein. Algorithmen fordern nur die minimal nötige Stufe, während das zweizeigrige <code>executor_ref</code> die Template-Instanziierung von <code>Kernels &times; Schedulers</code> auf <code>Kernels + Schedulers</code> reduziert:</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Verbandsstufe</th><th>Konzept &amp; Quelle</th><th>Geforderte CPOs</th><th>Konkrete Typen &amp; Aufgabe</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>Level 0</strong></td>
      <td><code>parallel::scheduler&lt;S&gt;</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="710">parallel_io.h</a>)</td>
      <td><code>scheduler_concurrency_define(cs)</code>, <code>scheduler_worker_index_define(cs)</code>, <code>parallel_for_range_define(s, first, last, grain, kind, fn, ctx)</code></td>
      <td>Zeigerkonvergente Datenparallel-Basis über <code>range_leaf_fn</code> (<code>void (*)(void*, size_t, size_t, size_t) noexcept</code>). Umfasst native Pools, <code>executor_ref</code>, <code>omp_parallel</code>, <code>tbb_parallel</code>.</td>
    </tr>
    <tr>
      <td><strong>Level 1a</strong></td>
      <td><code>parallel::deterministic_serial_scheduler&lt;S&gt;</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="721">parallel_io.h</a>)</td>
      <td>Verfeinert <code>scheduler&lt;S&gt;</code> + <code>scheduler_serial_execution_define(cs) -&gt; std::true_type</code></td>
      <td><code>inline_serial_scheduler</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="753">parallel_io.h</a>). Statischer Zeuge für Theorem 18: 0 Atomics, 0 Threads, 0 Slabs, 1-Pass-Inline-Ausführung.</td>
    </tr>
    <tr>
      <td><strong>Level 1b</strong></td>
      <td><code>parallel::work_stealing_scheduler&lt;S&gt;</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="729">parallel_io.h</a>)</td>
      <td>Verfeinert <code>scheduler&lt;S&gt;</code> + <code>parallel_submit_define(s, fn, ctx, kind)</code>, <code>parallel_wait_define(s, tok)</code></td>
      <td><code>work_stealing_pool</code> / <code>basic_work_stealing_pool</code> (<a class="src" data-src="include/fast_io_hosted/threads/scheduler/work_stealing_pool.h" data-line="1342">work_stealing_pool.h</a>), <code>global_scheduler()</code>, <code>basic_task_group&lt;S&gt;</code> (<code>task_group</code>).</td>
    </tr>
    <tr>
      <td><strong>Level 2</strong></td>
      <td><code>parallel::locality_affinity_scheduler&lt;S&gt;</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="738">parallel_io.h</a>)</td>
      <td>Verfeinert <code>work_stealing_scheduler&lt;S&gt; &amp;&amp; cache_topology_provider&lt;S&gt;</code> + <code>scheduler_worker_l3_cluster_define</code>, <code>scheduler_worker_numa_node_define</code>, <code>parallel_for_affinity_define</code></td>
      <td>Vollständige CCX/L3-Cluster- und NUMA-Topologie sowie Cache-Affinitäts-Replay über <code>affinity_partitioner</code>.</td>
    </tr>
  </tbody>
</table>
</div>
<p>Weitere Strukturhilfen in <code>fast_io::parallel</code>: <code>executor_ref</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="890">parallel_io.h</a>, erzeugt per <code>make_executor_ref(sched)</code>) stellt eine typgelöschte 2-Zeiger-Sicht für alle Scheduler-CPOs bereit; <code>basic_task_group&lt;S&gt;</code> / <code>task_group</code> (<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="7503">parallel/impl.h</a>) alloziert Closures bis 192 Bytes aus einem sperrfreien 4096-Slot-Slab (<code>global_task_node_slab</code>) und hilft bei <code>.wait()</code> aktiv mit.</p>

<h2 id="vocabulary-types">2. Kern-Vokabulartypen &amp; Topologie-Deskriptoren</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>Typ / Enum</th><th>Namespace &amp; Quelle</th><th>Member / Enumeratoren</th><th>Semantik &amp; Garantien</th></tr></thead>
  <tbody>
    <tr>
      <td><code>schedule_kind</code></td>
      <td><code>fast_io::parallel</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="557">parallel_io.h</a>)</td>
      <td><code>static_balanced = 0</code>, <code>work_stealing = 1</code>, <code>guided = 2</code>, <code>numa_affinity = 3</code></td>
      <td><code>static_balanced</code> teilt deterministisch; <code>work_stealing</code> nutzt hierarchische Chase-Lev-Deques; <code>guided</code> verkleinert Blöcke als <code>max(grain, rem / (2 * P))</code>; <code>numa_affinity</code> pinnt lokal auf NUMA/L3.</td>
    </tr>
    <tr>
      <td><code>blocked_range&lt;Index&gt;</code></td>
      <td><code>fast_io::parallel</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="571">parallel_io.h</a>)</td>
      <td><code>Index first{}</code>, <code>Index last{}</code>, <code>Index grain_size{1u}</code> (<code>Index</code> erfüllt <code>std::unsigned_integral</code>, Standard <code>std::size_t</code>)</td>
      <td>Konstruktor <code>blocked_range(f, l, g = 1u)</code> klemmt <code>g == 0</code> auf <code>1</code>. Bietet <code>begin()</code>, <code>end()</code>, <code>size()</code>, <code>grain()</code>, <code>empty()</code>, <code>is_divisible()</code> (<code>size() &gt; grain_size</code>) und <code>split()</code> (behält <code>[first, mid)</code>, liefert <code>[mid, last)</code>). Erfüllt <code>splittable_range</code>.</td>
    </tr>
    <tr>
      <td><code>task_kind</code></td>
      <td><code>fast_io::parallel</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="626">parallel_io.h</a>)</td>
      <td><code>compute = 0</code>, <code>detached = 1</code>, <code>blocking_io = 2</code></td>
      <td>Hint für <code>parallel_submit</code>: <code>compute</code> läuft seriell inline, <code>detached</code> für asynchrone Freigaben, <code>blocking_io</code> aktiviert elastische Blockade-Kompensation.</td>
    </tr>
    <tr>
      <td><code>wait_token</code></td>
      <td><code>fast_io::parallel</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="634">parallel_io.h</a>)</td>
      <td><code>alignas(hardware_destructive_interference_align) std::atomic&lt;std::size_t&gt; pending{0u}</code></td>
      <td>Cacheline-isolierter intrusiver Zähler für <code>parallel_wait(sched, tok)</code> ohne Heap-Allokation bei Fork-Join-Barrieren.</td>
    </tr>
    <tr>
      <td><code>affinity_partitioner</code></td>
      <td><code>fast_io::parallel</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="645">parallel_io.h</a>)</td>
      <td><code>max_slots = 128u</code>, <code>recorded_span</code>, <code>recorded_workers</code>, <code>boundaries[129]</code>, <code>reset()</code></td>
      <td>Zeichnet Worker-zu-Subrange-Grenzen in Durchlauf 1 auf und wiederholt dieselbe Kernbindung in Folgedurchläufen für heiße L2/L3-Caches.</td>
    </tr>
    <tr>
      <td><code>cache_numa_topology_info</code></td>
      <td><code>fast_io</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="202">parallel_io.h</a>)</td>
      <td><code>isa</code>, <code>memory_model</code>, <code>logical_cpus</code>, <code>physical_cores</code>, <code>smt_degree</code>, <code>l3_clusters</code>, <code>numa_nodes</code>, <code>l1d_bytes</code>, <code>l2_bytes</code>, <code>l3_bytes</code>, <code>non_temporal_threshold_bytes</code>, <code>optimal_slab_bytes</code>, <code>adaptive_spin_iterations</code></td>
      <td>Kalibriert über <code>recompute_derived_thresholds()</code> und <code>isa_topology_presets</code>. <code>hardware_destructive_interference_align</code> beträgt <code>256</code> auf s390x, <code>128</code> auf x86_64/AArch64/PPC64/LoongArch64/SPARC64, sonst <code>64</code>.</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="work-stealing-numa">3. Work Stealing, Spin-Futex-Lebendigkeit &amp; Interaktive Visualisierung</h2>
<p><code>basic_work_stealing_pool</code> erzwingt drei hardwarekalibrierte Invarianten (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="16">parallel_io.h</a>):</p>
<ul>
  <li><strong>Dekker-Spin-Futex-Lebendigkeit (Theorem 15)</strong>: Sequentiell konsistenter Dekker-Handshake zwischen <code>wake_epoch</code> und <code>parked_workers</code> eliminiert <code>futex_wake</code>-Syscalls im Spin-Hot-Path ohne verlorene Aufwecksignale. Auf 1-vCPU-Systemen wird <code>adaptive_spin_iterations = 0</code> gesetzt.</li>
  <li><strong>Dreistufiges hierarchisches Stealing (Theorem 19)</strong>: Worker poppen LIFO vom eigenen Chase-Lev-Deque-Boden und stehlen FIFO strikt nach Interconnect-Kosten: <em>Lokales Deque &rarr; Gleicher L3/CCX-Cluster &rarr; Gleicher NUMA-Knoten &rarr; Entfernter NUMA-Socket</em>.</li>
  <li><strong>SMT-L2-begrenzte NUMA-Slabs (Theorem 20)</strong>: Pro-Worker-Slabs sind auf <code>clamp(L2 / (2 &times; smt_degree), 32 KiB, 512 KiB)</code> gedeckelt, sodass SMT-Geschwisterthreads sich nicht gegenseitig aus dem L2 verdrängen; oberhalb <code>max(effective_llc / 2, 2 MiB)</code> greifen Non-Temporal-Stores.</li>
</ul>
<div class="fio-widget" data-widget="parallel-anim" data-config='{"pool":8,"hint":"parallel"}'></div>

<h2 id="cpu-algorithms">4. Reine CPU-Parallelalgorithmen (Alle Überladungen &amp; Parameter)</h2>
<p>Alle nachstehenden Algorithmen sind in <code>fast_io::operations</code> definiert und per <code>using</code> samt <code>*_cpo</code>-Funktoren identisch in <code>fast_io::parallel</code> exportiert (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="2238">parallel_io.h</a>, <a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="12389">parallel/impl.h</a>). Überladungen ohne führendes <code>S &amp;sched</code> binden automatisch <code>fast_io::parallel::global_scheduler()</code>.</p>

<h3 id="api-parallel-for">4.1 <code>parallel_for</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 1–4. Überladungen mit explizitem Scheduler S
template <parallel::scheduler S, typename Body>
inline constexpr void parallel_for(
    S &sched, parallel::blocked_range<std::size_t> range, Body &&body,
    parallel::schedule_kind kind = parallel::schedule_kind::work_stealing);

template <parallel::locality_affinity_scheduler S, typename Body>
inline void parallel_for(
    S &sched, parallel::blocked_range<std::size_t> range, Body &&body,
    parallel::affinity_partitioner &aff);

template <parallel::scheduler S, std::integral Index, typename Body>
    requires(std::invocable<Body &, Index>)
inline constexpr void parallel_for(S &sched, Index first, Index last, Body &&body);

template <parallel::locality_affinity_scheduler S, std::integral Index, typename Body>
    requires(std::invocable<Body &, Index>)
inline void parallel_for(
    S &sched, Index first, Index last, Body &&body, parallel::affinity_partitioner &aff);

// 5–8. Globale Scheduler-Überladungen (ohne sched)
template <typename Body>
inline void parallel_for(parallel::blocked_range<std::size_t> range, Body &&body,
                         parallel::schedule_kind kind = parallel::schedule_kind::work_stealing) noexcept;
template <typename Body>
inline void parallel_for(parallel::blocked_range<std::size_t> range, Body &&body,
                         parallel::affinity_partitioner &aff) noexcept;
template <std::integral Index, typename Body>
inline void parallel_for(Index first, Index last, Body &&body) noexcept;
template <std::integral Index, typename Body>
inline void parallel_for(Index first, Index last, Body &&body,
                         parallel::affinity_partitioner &aff) noexcept;

// 9. Generische splittable_range-Domäne
template <parallel::scheduler S, parallel::splittable_range Rng, typename Body>
inline void parallel_for(S &sched, Rng range, Body &&body) noexcept;
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::operations</code> und <code>fast_io::parallel</code> (sowie <code>parallel_for_cpo</code>). Quellen: <a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="1530">parallel_io.h</a>, <a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8078">parallel/impl.h</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code> (<code>scheduler</code> / <code>locality_affinity_scheduler</code>)</td><td>Explizite Scheduler-/Pool-Instanz (<code>work_stealing_pool</code>, <code>inline_serial_scheduler</code>, <code>executor_ref</code>).</td><td>Ohne Angabe gilt <code>global_scheduler()</code>.</td></tr>
      <tr><td>range</td><td><code>blocked_range&lt;size_t&gt;</code> oder <code>splittable_range</code></td><td>Halboffenes Intervall <code>[first, last)</code> mit minimaler Blatt-Granularität <code>grain_size</code>.</td><td>Leer oder <code>size &lt;= grain</code> läuft inline ohne Task-Start.</td></tr>
      <tr><td>first, last</td><td><code>Index</code> (<code>std::integral</code>)</td><td>Halboffener Ganzzahlbereich <code>[first, last)</code>.</td><td>Granularität automatisch <code>max(1, n / (P * 4))</code>.</td></tr>
      <tr><td>body</td><td><code>Body&amp;&amp;</code></td><td>Bei <code>blocked_range</code>: <code>(size_t b, size_t e, size_t wid)</code>, <code>(blocked_range&lt;size_t&gt;)</code> oder <code>(size_t i)</code>; bei Ganzzahlbereich: <code>(Index i)</code>; bei <code>splittable_range</code>: <code>(Rng const&amp;)</code>.</td><td>Wird an der Grenze auf <code>range_leaf_fn</code> reduziert.</td></tr>
      <tr><td>kind</td><td><code>schedule_kind</code></td><td>Partitionierungsstrategie (<code>static_balanced</code>, <code>work_stealing</code>, <code>guided</code>, <code>numa_affinity</code>).</td><td>Standard: <code>schedule_kind::work_stealing</code>.</td></tr>
      <tr><td>aff</td><td><code>affinity_partitioner&amp;</code></td><td>Zustandsbehafteter Partitioner zum Wiederholen der Kern-zu-Shard-Bindung.</td><td>Erfordert <code>locality_affinity_scheduler&lt;S&gt;</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>void</code>. Alle gestarteten Shards sind bei Rückkehr abgeschlossen.</div>
  <div class="throws"><strong>Ausnahmen:</strong> Garantiert <code>noexcept</code>, wenn <code>body</code> nicht wirft; sonst fängt <code>parallel_error_latch</code> den ersten Worker-Fehler (C++-Ausnahme oder Herbception) und wirft ihn im joinenden Thread erneut.</div>
</div>
</div>

<h3 id="api-parallel-reduce">4.2 <code>parallel_reduce</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <parallel::scheduler S, typename Value, typename MapRangeFn, typename CombineFn>
[[nodiscard]] inline constexpr Value parallel_reduce(
    S &sched, parallel::blocked_range<std::size_t> range, Value identity,
    MapRangeFn &&map_fn, CombineFn &&combine_fn,
    parallel::schedule_kind kind = parallel::schedule_kind::work_stealing) noexcept;

template <typename Value, typename MapRangeFn, typename CombineFn>
[[nodiscard]] inline Value parallel_reduce(
    parallel::blocked_range<std::size_t> range, Value identity,
    MapRangeFn &&map_fn, CombineFn &&combine_fn,
    parallel::schedule_kind kind = parallel::schedule_kind::work_stealing) noexcept;
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::operations</code> und <code>fast_io::parallel</code> (plus <code>parallel_reduce_cpo</code>). Quellen: <a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="1819">parallel_io.h</a>, <a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8376">parallel/impl.h</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code> (<code>scheduler</code>)</td><td>Optionaler Scheduler/Pool.</td><td>Sonst <code>global_scheduler()</code>.</td></tr>
      <tr><td>range</td><td><code>blocked_range&lt;size_t&gt;</code></td><td>Indexintervall <code>[begin, end)</code> mit Granularität.</td><td>Leerer Bereich gibt sofort <code>identity</code> zurück.</td></tr>
      <tr><td>identity</td><td><code>Value</code></td><td>Neutrales Monoid-Element für lokale Akkumulatoren.</td><td>Bei leerem Bereich unverändert zurückgegeben.</td></tr>
      <tr><td>map_fn</td><td><code>MapRangeFn&amp;&amp;</code></td><td>Signatur <code>Value(size_t b, size_t e, Value acc)</code>; faltet Teilbereich <code>[b, e)</code> in <code>acc</code>.</td><td>Slots auf <code>hardware_destructive_interference_align</code> gepaddet (kein False Sharing).</td></tr>
      <tr><td>combine_fn</td><td><code>CombineFn&amp;&amp;</code></td><td>Assoziativer Kombinator <code>Value(Value a, Value b)</code> über berührte Slots in deterministischer Reihenfolge.</td><td>Bei <code>P &lt;= 1</code> oder <code>size &lt;= grain</code> direkter Durchlauf.</td></tr>
      <tr><td>kind</td><td><code>schedule_kind</code></td><td>Verteilungsstrategie.</td><td>Standard: <code>schedule_kind::work_stealing</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Reduzierter Wert vom Typ <code>Value</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> <code>noexcept</code>.</div>
</div>
</div>

<h3 id="api-parallel-transform-reduce">4.3 <code>parallel_transform_reduce</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <parallel::scheduler S, std::random_access_iterator RandomIt, typename T,
          typename ReduceOp, typename TransformOp>
[[nodiscard]] inline constexpr T parallel_transform_reduce(
    S &sched, RandomIt first, RandomIt last, T init,
    ReduceOp reduce_op, TransformOp transform_op) noexcept;

template <std::random_access_iterator RandomIt, typename T,
          typename ReduceOp, typename TransformOp>
[[nodiscard]] inline T parallel_transform_reduce(
    RandomIt first, RandomIt last, T init,
    ReduceOp reduce_op, TransformOp transform_op) noexcept;
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::operations</code> und <code>fast_io::parallel</code> (plus <code>parallel_transform_reduce_cpo</code>). Quelle: <a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8389">parallel/impl.h</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code> (<code>scheduler</code>)</td><td>Optionaler Scheduler.</td><td>Sonst <code>global_scheduler()</code>.</td></tr>
      <tr><td>first, last</td><td><code>RandomIt</code> (<code>std::random_access_iterator</code>)</td><td>Halboffener Eingabebereich <code>[first, last)</code>.</td><td>Einpass-Bypass bei <code>if consteval</code>, Single-Thread oder <code>n &lt; 8192</code>.</td></tr>
      <tr><td>init</td><td><code>T</code></td><td>Startwert der Reduktion.</td><td>Unverändert zurück bei <code>first == last</code>.</td></tr>
      <tr><td>reduce_op</td><td><code>ReduceOp</code></td><td>Assoziative binäre Reduktionsfunktion <code>T(T, T)</code>.</td><td>Gilt sowohl innerhalb 4096er-Kacheln als auch für Teilergebnisse.</td></tr>
      <tr><td>transform_op</td><td><code>TransformOp</code></td><td>Unäre Abbildung auf jedes Element <code>*it</code>.</td><td>Reihenfolge wie C++17 <code>std::transform_reduce</code>: <code>reduce_op</code> vor <code>transform_op</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>reduce_op(init, par_res)</code> vom Typ <code>T</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> <code>noexcept</code>.</div>
</div>
</div>

<h3 id="api-parallel-sort">4.4 <code>parallel_sort</code> (sowie <code>parallel_timsort</code> &amp; <code>parallel_qsort</code>)</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <parallel::scheduler S, std::random_access_iterator RandomIt, typename Compare = std::less<>>
inline constexpr void parallel_sort(S &sched, RandomIt first, RandomIt last, Compare comp = {}) noexcept;

template <std::random_access_iterator RandomIt, typename Compare = std::less<>>
inline void parallel_sort(RandomIt first, RandomIt last, Compare comp = {}) noexcept;

template <parallel::scheduler S, std::ranges::random_access_range Rng, typename Compare = std::less<>>
    requires(!std::random_access_iterator<std::remove_cvref_t<Rng>>)
inline constexpr void parallel_sort(S &sched, Rng &&rng, Compare comp = {}) noexcept;

template <std::ranges::random_access_range Rng, typename Compare = std::less<>>
    requires(!std::random_access_iterator<std::remove_cvref_t<Rng>> && !parallel::scheduler<std::remove_cvref_t<Rng>>)
inline void parallel_sort(Rng &&rng, Compare comp = {}) noexcept;
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::operations</code> und <code>fast_io::parallel</code> (plus <code>parallel_sort_cpo</code>; <code>parallel_timsort</code> und <code>parallel_qsort</code> besitzen exakt dieselben 4 Überladungen). Quelle: <a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="7684">parallel/impl.h</a>, <a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8011">L8011</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code> (<code>scheduler</code>)</td><td>Optionaler Scheduler/Pool.</td><td>Sonst <code>global_scheduler()</code>.</td></tr>
      <tr><td>first, last</td><td><code>RandomIt</code> (<code>std::random_access_iterator</code>)</td><td>In-place zu sortierender Bereich <code>[first, last)</code>.</td><td>Bei zusammenhängenden <code>simd_sortable_value</code> (&ge; 4B, auf-/absteigend, <code>N &ge; 256</code>) prüft ein O(1)-64-Paar-Stichprobentest die Vorsortiertheit: fast sortiert/umgekehrt (<code>inv &le; 10 || inv &ge; 54</code>) geht an <code>parallel_timsort</code>, sonst <code>parallel_qsort</code> (Radix + Multi-ISA-<code>simd_vqsort</code> + 128-Bucket-Superscalar-Sample-Sort + PDQ).</td></tr>
      <tr><td>rng</td><td><code>Rng&amp;&amp;</code> (<code>std::ranges::random_access_range</code>)</td><td>Container oder View, sortiert über <code>ranges::begin</code>/<code>end</code>.</td><td>Concepts verhindern Mehrdeutigkeiten mit Iteratoren/Schedulern.</td></tr>
      <tr><td>comp</td><td><code>Compare</code></td><td>Strikte schwache Ordnungsrelation <code>comp(a, b)</code>.</td><td>Standard: <code>std::less&lt;&gt;{}</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>void</code>. Der Bereich ist gemäß <code>comp</code> vor Ort sortiert.</div>
  <div class="throws"><strong>Ausnahmen:</strong> <code>noexcept</code>.</div>
</div>
</div>

<h3 id="api-parallel-invoke">4.5 <code>parallel_invoke</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <parallel::scheduler S, typename... Fns>
    requires((std::invocable<Fns &> && ...))
inline constexpr void parallel_invoke(S &sched, Fns &&...fns) noexcept;

template <typename FirstFn, typename... RestFns>
    requires(!parallel::scheduler<std::remove_cvref_t<FirstFn>> &&
             std::invocable<FirstFn &> && (std::invocable<RestFns &> && ...))
inline void parallel_invoke(FirstFn &&first_fn, RestFns &&...rest_fns) noexcept;
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::operations</code> und <code>fast_io::parallel</code> (plus <code>parallel_invoke_cpo</code>). Quellen: <a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="7653">parallel/impl.h</a>, <a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8367">L8367</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code> (<code>scheduler</code>)</td><td>Optionaler Scheduler/Pool.</td><td>Sonst <code>global_scheduler()</code>.</td></tr>
      <tr><td>fns... (first_fn, rest_fns...)</td><td><code>std::invocable&lt;Fn&amp;&gt;</code> Pack</td><td>Null oder mehr nullstellige Aufrufe für parallele Fork-Join-Ausführung.</td><td>Nutzt C++26 Pack-Indexing (<code>fns...[I]</code>) als Binärbaum über Chase-Lev-Deques; 0 Argumente = No-Op; seriell bei <code>if consteval</code> oder <code>concurrency &lt;= 1</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>void</code> nach Abschluss aller Aufrufe.</div>
  <div class="throws"><strong>Ausnahmen:</strong> <code>noexcept</code>.</div>
</div>
</div>

<h3 id="api-parallel-scan">4.6 <code>parallel_inclusive_scan</code> &amp; <code>parallel_exclusive_scan</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <parallel::scheduler S, std::random_access_iterator InIt,
          std::random_access_iterator OutIt, typename BinaryOp = std::plus<>>
inline constexpr OutIt parallel_inclusive_scan(
    S &sched, InIt first, InIt last, OutIt d_first, BinaryOp binary_op = {}) noexcept;

template <std::random_access_iterator InIt, std::random_access_iterator OutIt, typename BinaryOp = std::plus<>>
inline OutIt parallel_inclusive_scan(
    InIt first, InIt last, OutIt d_first, BinaryOp binary_op = {}) noexcept;

template <parallel::scheduler S, std::random_access_iterator InIt,
          std::random_access_iterator OutIt, typename T, typename BinaryOp = std::plus<>>
inline constexpr OutIt parallel_exclusive_scan(
    S &sched, InIt first, InIt last, OutIt d_first, T init, BinaryOp binary_op = {}) noexcept;

template <std::random_access_iterator InIt, std::random_access_iterator OutIt, typename T, typename BinaryOp = std::plus<>>
inline OutIt parallel_exclusive_scan(
    InIt first, InIt last, OutIt d_first, T init, BinaryOp binary_op = {}) noexcept;
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::operations</code> und <code>fast_io::parallel</code>. Quellen: <a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8450">parallel/impl.h</a> (exklusiv), <a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8546">L8546</a> (inklusiv). Beide nutzen cacheline-isolierte Zwei-Pass-Kachelscans (bis 64 Kacheln) und sind sowohl in-place (<code>d_first == first</code>) als auch out-of-place sicher.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code> (<code>scheduler</code>)</td><td>Optionaler Scheduler/Pool.</td><td>Sonst <code>global_scheduler()</code>.</td></tr>
      <tr><td>first, last</td><td><code>InIt</code> (<code>std::random_access_iterator</code>)</td><td>Eingabeintervall <code>[first, last)</code>.</td><td>Serieller 1-Pass-Fallback bei <code>if consteval</code>, <code>P &lt;= 1</code> oder <code>n &lt; 16384</code>.</td></tr>
      <tr><td>d_first</td><td><code>OutIt</code> (<code>std::random_access_iterator</code>)</td><td>Ausgabe-Startiterator; darf für In-place-Scan gleich <code>first</code> sein.</td><td>Benötigt Platz für <code>last - first</code> Elemente.</td></tr>
      <tr><td>init</td><td><code>T</code> (nur exclusive scan)</td><td>Startwert an <code>*d_first</code> für den exklusiven Präfixscan.</td><td>Muss zur Akkumulationsdomäne passen.</td></tr>
      <tr><td>binary_op</td><td><code>BinaryOp</code></td><td>Assoziativer Operator <code>op(acc, elem)</code>.</td><td>Standard: <code>std::plus&lt;&gt;{}</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>OutIt</code> hinter dem letzten geschriebenen Element (<code>d_first + (last - first)</code>).</div>
  <div class="throws"><strong>Ausnahmen:</strong> <code>noexcept</code>.</div>
</div>
</div>

<h3 id="api-parallel-find-first">4.7 <code>parallel_find_first</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <parallel::scheduler S, std::random_access_iterator RandomIt, typename Pred>
[[nodiscard]] inline constexpr RandomIt parallel_find_first(
    S &sched, RandomIt first, RandomIt last, Pred pred) noexcept;

template <std::random_access_iterator RandomIt, typename Pred>
[[nodiscard]] inline RandomIt parallel_find_first(
    RandomIt first, RandomIt last, Pred pred) noexcept;
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::operations</code> und <code>fast_io::parallel</code>. Quelle: <a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8653">parallel/impl.h</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code> (<code>scheduler</code>)</td><td>Optionaler Scheduler/Pool.</td><td>Sonst <code>global_scheduler()</code>.</td></tr>
      <tr><td>first, last</td><td><code>RandomIt</code> (<code>std::random_access_iterator</code>)</td><td>Zu durchsuchender Bereich <code>[first, last)</code>.</td><td>Seriell bei <code>if consteval</code>, 1 Thread oder <code>n &lt; 4096</code>.</td></tr>
      <tr><td>pred</td><td><code>Pred</code></td><td>Unäres Prädikat <code>bool(elem)</code>.</td><td>Worker brechen Teilbereiche &ge; atomarem <code>best_idx</code> spekulativ früh ab und minimieren per CAS, sodass stets der kleinste Treffer-Iterator ermittelt wird.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> Iterator auf das erste Element mit <code>pred(*it) == true</code>, sonst <code>last</code>.</div>
  <div class="throws"><strong>Ausnahmen:</strong> <code>noexcept</code>.</div>
</div>
</div>

<h3 id="api-parallel-others">4.8 Begleitende Algorithmen in <code>fast_io::parallel</code></h3>
<div class="table-wrap">
<table>
  <thead><tr><th>Funktion</th><th>Signaturübersicht</th><th>Kernmechanismus &amp; Quelle</th></tr></thead>
  <tbody>
    <tr>
      <td><code>parallel_for_each</code></td>
      <td><code>([sched,] rng, body)</code> mit <code>body(elem)</code> oder <code>body(item, feeder&lt;Item&gt;&amp;)</code></td>
      <td>Random-Access per Granularität, Input-Ranges über <code>basic_task_group</code>, dynamische BFS/Worklists über 64er-Stack-LIFO-Puffer mit 4er-Batch-Export (<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8141">parallel/impl.h</a>).</td>
    </tr>
    <tr>
      <td><code>parallel_merge</code></td>
      <td><code>([sched,] first1, last1, first2, last2, d_first, comp = {})</code></td>
      <td>Exaktes diagonales Co-Rank-Verfahren über bis zu <code>min(4 * P, 64)</code> disjunkte Kacheln (<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8731">parallel/impl.h</a>).</td>
    </tr>
    <tr>
      <td><code>parallel_pipeline</code></td>
      <td><code>([sched,] max_in_flight, input_stage, transform_stage, output_stage)</code></td>
      <td>Doppelt gepufferte Ping-Pong-Pipeline: überlappt serielle Ein-/Ausgabe mit paralleler Transformation unter strikter FIFO-Reihenfolge (<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8835">parallel/impl.h</a>).</td>
    </tr>
    <tr>
      <td><code>parallel_prefix_sum</code></td>
      <td><code>(sched, counts, offsets_out, n)</code></td>
      <td>Exklusive <code>size_t</code>-Byte-Offset-Präfixsumme inklusive Gesamtsumme für das Zwei-Pass-SRP-Sharding (<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="183">parallel/impl.h</a>).</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="srp-io-sharding">5. Paralleles SRP-E/A-Sharding &amp; Formatierung mit <code>mnp::parallel*</code></h2>
<p>Sobald Endpunkt oder Argumente <code>mnp::parallel*</code> tragen (<a href="#/parallel"><code>mnp::parallel*</code>-Leitfaden</a>), leitet <code>has_parallel_intent</code> die Stream- (S), Positioned- (P) und Region-Operationen (R) durch spezialisierte Sharding-Kernel (<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="1600">parallel/impl.h</a>):</p>
<ul>
  <li><strong>Zwei-Pass-Präfixsummen für Region (<code>rprint</code>) &amp; Positioned (<code>pprint</code>) (Theorem 16)</strong>: Bei variabler Formatierung (<code>parallel_range</code>, <code>parallel_records</code>) schreiben Worker bis zu <code>min(P &times; 4, 128)</code> Shards parallel in NUMA-gebundene Slabs (begrenzt durch <code>optimal_slab_bytes</code>); <code>parallel_prefix_sum</code> berechnet exakte disjunkte Zieloffsets <code>O_k = &Sigma;_{j &lt; k} L_j</code>, und Pass 2 kopiert alle Slabs nebenläufig nach <code>[dst_offset + O_k, dst_offset + O_k + L_k)</code> (bei <code>mnp::parallel_streaming</code> auf <code>contiguous_output_region</code> mittels Non-Temporal-Stores). Die Bytefolge ist bitgenau identisch zum Einthread-Lauf.</li>
  <li><strong>Stream (<code>print</code>) Fenster- &amp; Direktpuffer-Fastpath (Theorem 17)</strong>: Bei ausreichend großem zusammenhängenden Zielpuffer (<code>obuffer_view</code>) delegiert <code>stream_print_records</code> direkt an den Zwei-Pass-Regionspfad; andernfalls garantiert eine begrenzte Fenster-Pipeline strikte Cursorreihenfolge.</li>
  <li><strong>Zeilengrenzen- &amp; Codepoint-Synchronisation</strong>: <code>parallel_lines</code> / <code>parallel_lines_ordered</code> richten Schnitte mittels <code>snap_after_delim</code> (<code>__builtin_memchr</code>) exakt hinter <code>delim</code> aus; <code>parallel_transcode</code> / <code>rtranscode</code> nutzen <code>align_to_codepoint_boundary</code> auf UTF-8/UTF-16 oder bijektive Block-Offsets bei <code>region_block_transcoder</code>.</li>
  <li><strong>Schwellwerte &amp; 9-Wege-Transmit</strong>: <code>rwrite_all_bytes</code> / <code>rwrite_all</code> aktivieren Mehrkern-Kopierkernel ab <code>&ge; 262144</code> Bytes (<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="11696">parallel/impl.h</a>), und alle 9 modellübergreifenden <code>*transmit*</code>-Funktionen verteilen disjunkte Chunks. Bei <code>P &le; 1</code> oder <code>inline_serial_scheduler</code> (Theorem 18) entfallen Pass-1-Slabs und Präfixsummen vollständig.</li>
</ul>

<h2 id="verified-examples">6. Kompilierte &amp; verifizierte C++26-Beispiele</h2>
<p>Zunächst das Repository-Beispiel <a class="src" data-src="examples/0045.parallel/reduce.cc" data-line="1">examples/0045.parallel/reduce.cc</a>:</p>
<script type="text/x-code" data-lang="cpp" data-title="examples/0045.parallel/reduce.cc">
#include <fast_io.h>
#include <cstddef>
#include <cstdint>

namespace par = fast_io::parallel;

std::uint_least64_t sum_on_workers(par::work_stealing_pool &pool, std::size_t count)
{
    return par::parallel_reduce(
        pool, par::blocked_range<std::size_t>{0, count, 2048}, std::uint_least64_t{},
        [](std::size_t first, std::size_t last, std::uint_least64_t sum) noexcept {
            for (auto i{first}; i != last; ++i)
            {
                sum += i;
            }
            return sum;
        },
        [](std::uint_least64_t a, std::uint_least64_t b) noexcept { return a + b; });
}

int main()
{
    par::work_stealing_pool pool{4};
    auto const sum{sum_on_workers(pool, 100000)};
    fast_io::io::println(sum);
    return sum != 4999950000ull;
}
</script>

<p>Das folgende eigenständige Programm kombiniert alle acht Kernalgorithmen samt <code>affinity_partitioner</code> und Zwei-Pass-SRP-<code>rprint</code>, kompiliert und getestet mit GCC 15.2 (<code>g++ -std=c++26 -O2 -I include -pthread</code>):</p>
<script type="text/x-code" data-lang="cpp" data-title="parallel_algorithms_all.cc">
#include <fast_io.h>
#include <array>
#include <cstdint>
#include <vector>

namespace par = fast_io::parallel;
namespace mnp = fast_io::mnp;
namespace io = fast_io::io;

int main()
{
    par::work_stealing_pool pool{4};

    // 1. parallel_for + affinity_partitioner + parallel_reduce + parallel_transform_reduce
    std::vector<std::uint_least64_t> data(100000);
    par::affinity_partitioner aff{};
    par::parallel_for(pool, std::size_t{0}, data.size(), [&](std::size_t i) noexcept {
        data[i] = static_cast<std::uint_least64_t>(i + 1u);
    }, aff);

    auto const sum = par::parallel_reduce(
        pool, par::blocked_range<std::size_t>{0, data.size(), 2048}, std::uint_least64_t{0},
        [&](std::size_t b, std::size_t e, std::uint_least64_t acc) noexcept {
            for (std::size_t i{b}; i != e; ++i)
                acc += data[i];
            return acc;
        },
        [](std::uint_least64_t a, std::uint_least64_t b) noexcept { return a + b; });

    auto const sq_sum = par::parallel_transform_reduce(
        pool, data.begin(), data.begin() + 10000, std::uint_least64_t{0},
        [](std::uint_least64_t a, std::uint_least64_t b) noexcept { return a + b; },
        [](std::uint_least64_t x) noexcept { return x * x; });

    // 2. parallel_inclusive_scan & parallel_exclusive_scan
    std::vector<std::uint_least64_t> small_in(20000, 1u), inc_out(20000), exc_out(20000);
    par::parallel_inclusive_scan(pool, small_in.begin(), small_in.end(), inc_out.begin());
    par::parallel_exclusive_scan(pool, small_in.begin(), small_in.end(), exc_out.begin(), std::uint_least64_t{100});

    // 3. parallel_sort + parallel_find_first + parallel_invoke
    std::vector<std::int_least32_t> vals(32768);
    for (std::size_t i{}; i != vals.size(); ++i)
        vals[i] = static_cast<std::int_least32_t>((vals.size() - i) * 3u);

    std::uint_least64_t left_min{}, right_max{};
    par::parallel_sort(pool, vals);
    par::parallel_invoke(
        pool,
        [&]() noexcept { left_min = static_cast<std::uint_least64_t>(vals.front()); },
        [&]() noexcept { right_max = static_cast<std::uint_least64_t>(vals.back()); });

    auto it = par::parallel_find_first(pool, vals.begin(), vals.end(),
                                       [](std::int_least32_t v) noexcept { return v >= 90000; });

    // 4. Parallele formatierte SRP-Regionsausgabe per mnp::parallel + mnp::parallel_range
    std::array<int, 6> items{3, 1, 4, 1, 5, 9};
    char reg_buf[64]{};
    fast_io::oregion_view reg{reg_buf, sizeof(reg_buf)};
    auto const end_off = io::rprint(
        mnp::parallel(pool, reg), 0u,
        mnp::parallel_range(items, 8u, [](auto &sink, int v) {
            io::print(sink, v, ",");
        }));

    io::println("sum=", sum,
                " sq_sum_10k=", sq_sum,
                " inc_last=", inc_out.back(),
                " exc_first=", exc_out.front(),
                " exc_last=", exc_out.back(),
                " min=", left_min,
                " max=", right_max,
                " find_idx=", (it - vals.begin()),
                " rprint=", mnp::strvw(reg_buf, reg_buf + end_off));
    return 0;
}
</script>
<script type="text/x-code" data-lang="text" data-title="Gemessene Ausgabe (g++ -std=c++26 -O2 -I include -pthread)">
sum=5000050000 sq_sum_10k=333383335000 inc_last=20000 exc_first=100 exc_last=20099 min=3 max=98304 find_idx=29999 rprint=3,1,4,1,5,9,
</script>
`
});
