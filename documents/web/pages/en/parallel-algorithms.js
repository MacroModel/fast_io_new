FIO.page('en', 'parallel-algorithms', {
  title: 'Scheduler Lattice, Work Stealing & NUMA',
  lead: 'How fast_io organizes parallel execution into a 4-level CDP scheduler lattice with 3-tier CCX/NUMA Chase-Lev work stealing, SMT-bounded NUMA slabs, pure CPU parallel algorithms, and two-pass prefix-sum SRP I/O sharding.',
  badges: [
    { kind: 'info', text: '4-Level Scheduler Lattice' },
    { kind: 'ok', text: 'Zero-Overhead Serial Bypass' }
  ],
  html: String.raw`
<div class="callout note"><strong>Using fast_io in an app?</strong> See the User Guide: <a href="#/tut-parallel">Parallel I/O &amp; Multithreading</a></div>
<h2 id="scheduler-lattice">1. Four-Level Orthogonal Scheduler Concept Lattice</h2>
<p>Whereas <a href="#/parallel">Multithreading Indicators (<code>mnp::parallel*</code>)</a> documents endpoint wrappers and parallel payload descriptors, this page covers the underlying <code>fast_io::parallel</code> scheduler hierarchy, vocabulary types, CPU algorithms, and how they drive SRP I/O sharding (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="700">parallel_io.h</a>).</p>
<p>Every scheduler in <code>fast_io::parallel</code> fits into a 4-level Concept-Driven Programming (CDP) lattice. Algorithms require only the minimal level they need, while type-erased <code>executor_ref</code> collapses template code size from <code>Kernels &times; Schedulers</code> down to <code>Kernels + Schedulers</code>:</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Lattice Level</th><th>Concept &amp; Source</th><th>Required CPOs</th><th>Concrete Types &amp; Role</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>Level 0</strong></td>
      <td><code>parallel::scheduler&lt;S&gt;</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="710">parallel_io.h</a>)</td>
      <td><code>scheduler_concurrency_define(cs)</code>, <code>scheduler_worker_index_define(cs)</code>, <code>parallel_for_range_define(s, first, last, grain, kind, fn, ctx)</code></td>
      <td>Pointer-converged data-parallel baseline via <code>range_leaf_fn</code> (<code>void (*)(void*, size_t, size_t, size_t) noexcept</code>). Covers native pools, <code>executor_ref</code>, <code>omp_parallel</code>, <code>tbb_parallel</code>.</td>
    </tr>
    <tr>
      <td><strong>Level 1a</strong></td>
      <td><code>parallel::deterministic_serial_scheduler&lt;S&gt;</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="721">parallel_io.h</a>)</td>
      <td>Refines <code>scheduler&lt;S&gt;</code> + <code>scheduler_serial_execution_define(cs) -&gt; std::true_type</code></td>
      <td><code>inline_serial_scheduler</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="753">parallel_io.h</a>). Static witness enabling Theorem 18: 0 atomics, 0 threads, 0 slabs, 1-pass inline execution.</td>
    </tr>
    <tr>
      <td><strong>Level 1b</strong></td>
      <td><code>parallel::work_stealing_scheduler&lt;S&gt;</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="729">parallel_io.h</a>)</td>
      <td>Refines <code>scheduler&lt;S&gt;</code> + <code>parallel_submit_define(s, fn, ctx, kind)</code>, <code>parallel_wait_define(s, tok)</code></td>
      <td><code>work_stealing_pool</code> / <code>basic_work_stealing_pool</code> (<a class="src" data-src="include/fast_io_hosted/threads/scheduler/work_stealing_pool.h" data-line="1342">work_stealing_pool.h</a>), <code>global_scheduler()</code>, <code>basic_task_group&lt;S&gt;</code> (<code>task_group</code>).</td>
    </tr>
    <tr>
      <td><strong>Level 2</strong></td>
      <td><code>parallel::locality_affinity_scheduler&lt;S&gt;</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="738">parallel_io.h</a>)</td>
      <td>Refines <code>work_stealing_scheduler&lt;S&gt; &amp;&amp; cache_topology_provider&lt;S&gt;</code> + <code>scheduler_worker_l3_cluster_define</code>, <code>scheduler_worker_numa_node_define</code>, <code>parallel_for_affinity_define</code></td>
      <td>Full CCX/L3 cluster + NUMA socket topology awareness and hot-cache <code>affinity_partitioner</code> subrange replay across passes.</td>
    </tr>
  </tbody>
</table>
</div>
<p>Additional structural helpers in <code>fast_io::parallel</code>: <code>executor_ref</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="890">parallel_io.h</a>, created via <code>make_executor_ref(sched)</code>) provides a 2-pointer type-erased view satisfying all scheduler CPOs, while <code>basic_task_group&lt;S&gt;</code> / <code>task_group</code> (<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="7503">parallel/impl.h</a>) allocates task closures up to 192 bytes from a lock-free 4096-slot slab (<code>global_task_node_slab</code>) with work-helping <code>.wait()</code>.</p>

<h2 id="vocabulary-types">2. Core Vocabulary Types &amp; Topology Descriptors</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>Type / Enum</th><th>Namespace &amp; Source</th><th>Members / Enumerators</th><th>Semantics &amp; Contracts</th></tr></thead>
  <tbody>
    <tr>
      <td><code>schedule_kind</code></td>
      <td><code>fast_io::parallel</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="557">parallel_io.h</a>)</td>
      <td><code>static_balanced = 0</code>, <code>work_stealing = 1</code>, <code>guided = 2</code>, <code>numa_affinity = 3</code></td>
      <td><code>static_balanced</code> partitions deterministically; <code>work_stealing</code> uses hierarchical Chase-Lev deques; <code>guided</code> decays chunk sizes as <code>max(grain, rem / (2 * P))</code>; <code>numa_affinity</code> pins shards to home NUMA/L3 nodes.</td>
    </tr>
    <tr>
      <td><code>blocked_range&lt;Index&gt;</code></td>
      <td><code>fast_io::parallel</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="571">parallel_io.h</a>)</td>
      <td><code>Index first{}</code>, <code>Index last{}</code>, <code>Index grain_size{1u}</code> (<code>Index</code> satisfies <code>std::unsigned_integral</code>, default <code>std::size_t</code>)</td>
      <td>Constructor <code>blocked_range(f, l, g = 1u)</code> clamps <code>g == 0</code> to <code>1</code>. Exposes <code>begin()</code>, <code>end()</code>, <code>size()</code>, <code>grain()</code>, <code>empty()</code>, <code>is_divisible()</code> (<code>size() &gt; grain_size</code>), and <code>split()</code> (keeps <code>[first, mid)</code>, returns <code>[mid, last)</code>). Also models <code>splittable_range</code>.</td>
    </tr>
    <tr>
      <td><code>task_kind</code></td>
      <td><code>fast_io::parallel</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="626">parallel_io.h</a>)</td>
      <td><code>compute = 0</code>, <code>detached = 1</code>, <code>blocking_io = 2</code></td>
      <td>Execution hint passed to <code>parallel_submit</code>: <code>compute</code> runs inline on serial fallback, <code>detached</code> dispatches fire-and-forget cleanup (e.g. async unmap), <code>blocking_io</code> engages elastic compensation.</td>
    </tr>
    <tr>
      <td><code>wait_token</code></td>
      <td><code>fast_io::parallel</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="634">parallel_io.h</a>)</td>
      <td><code>alignas(hardware_destructive_interference_align) std::atomic&lt;std::size_t&gt; pending{0u}</code></td>
      <td>Intrusive cacheline-isolated join counter passed to <code>parallel_wait(sched, tok)</code> for zero-allocation structured fork-join barriers.</td>
    </tr>
    <tr>
      <td><code>affinity_partitioner</code></td>
      <td><code>fast_io::parallel</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="645">parallel_io.h</a>)</td>
      <td><code>max_slots = 128u</code>, <code>recorded_span</code>, <code>recorded_workers</code>, <code>boundaries[129]</code>, <code>reset()</code></td>
      <td>Records worker-to-subrange boundaries on pass 1 and replays identical core ownership on subsequent passes to keep L2/L3 working sets hot.</td>
    </tr>
    <tr>
      <td><code>cache_numa_topology_info</code></td>
      <td><code>fast_io</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="202">parallel_io.h</a>)</td>
      <td><code>isa</code>, <code>memory_model</code>, <code>logical_cpus</code>, <code>physical_cores</code>, <code>smt_degree</code>, <code>l3_clusters</code>, <code>numa_nodes</code>, <code>l1d_bytes</code>, <code>l2_bytes</code>, <code>l3_bytes</code>, <code>non_temporal_threshold_bytes</code>, <code>optimal_slab_bytes</code>, <code>adaptive_spin_iterations</code></td>
      <td>Calibrated via <code>recompute_derived_thresholds()</code> and presets in <code>isa_topology_presets</code> (Raptor Lake, EPYC multi-CCD, Apple M4, Neoverse, RV64, POWER10 SMT-8, s390x 256B). Aligns worker atomics to <code>hardware_destructive_interference_align</code> (<code>256</code> on s390x, <code>128</code> on x86_64/AArch64/PPC64/LoongArch64/SPARC64, <code>64</code> otherwise).</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="work-stealing-numa">3. Work Stealing, Spin-Futex Liveness &amp; Interactive Visualizer</h2>
<p><code>basic_work_stealing_pool</code> enforces three hardware-calibrated invariants (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="16">parallel_io.h</a>):</p>
<ul>
  <li><strong>Dekker Spin-Futex Liveness (Theorem 15)</strong>: Sequentially consistent Dekker handshaking between <code>wake_epoch</code> and <code>parked_workers</code> ensures zero <code>futex_wake</code> syscalls on hot worker spins and zero lost wakeups across sleep transitions. On 1-vCPU targets, <code>adaptive_spin_iterations</code> drops to <code>0</code> so producers are never starved.</li>
  <li><strong>3-Tier Hierarchical Victim Probing (Theorem 19)</strong>: Workers pop LIFO from their local Chase-Lev deque bottom, then probe FIFO victims strictly in interconnect cost order: <em>Local Deque &rarr; Same L3 / CCX Cluster &rarr; Same NUMA Node &rarr; Remote NUMA Socket</em>.</li>
  <li><strong>SMT Cache-Budgeted NUMA Slabs (Theorem 20)</strong>: Per-worker scratch slabs are bounded to <code>clamp(L2 / (2 &times; smt_degree), 32 KiB, 512 KiB)</code> so SMT-2/4/8 sibling threads do not evict shared L2 cachelines, while non-temporal stores bypass cache above <code>max(effective_llc / 2, 2 MiB)</code>.</li>
</ul>
<div class="fio-widget" data-widget="parallel-anim" data-config='{"pool":8,"hint":"parallel"}'></div>

<h2 id="cpu-algorithms">4. Pure CPU Parallel Algorithms (All Overloads &amp; Parameters)</h2>
<p>All algorithms below are defined in <code>namespace fast_io::operations</code> and re-exported verbatim into <code>namespace fast_io::parallel</code> (alongside <code>*_cpo</code> static-operator functors) via <code>using</code> declarations in <a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="2238">parallel_io.h</a> and <a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="12389">parallel/impl.h</a>. Overloads without a leading <code>S &amp;sched</code> bind <code>fast_io::parallel::global_scheduler()</code> automatically.</p>

<h3 id="api-parallel-for">4.1 <code>parallel_for</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 1–4. Blocked-range & integral-index overloads with explicit scheduler S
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

// 5–8. Global-scheduler overloads (omit leading sched)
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

// 9. Generic splittable_range domain overload
template <parallel::scheduler S, parallel::splittable_range Rng, typename Body>
inline void parallel_for(S &sched, Rng range, Body &&body) noexcept;
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::operations</code> and <code>fast_io::parallel</code> (plus <code>parallel_for_cpo</code>). Sources: <a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="1530">parallel_io.h</a>, <a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8078">parallel/impl.h</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code> (<code>scheduler</code> / <code>locality_affinity_scheduler</code>)</td><td>Explicit scheduler/pool instance (<code>work_stealing_pool</code>, <code>inline_serial_scheduler</code>, <code>executor_ref</code>).</td><td>Omitted overloads use <code>global_scheduler()</code>.</td></tr>
      <tr><td>range</td><td><code>blocked_range&lt;size_t&gt;</code> or <code>splittable_range</code></td><td>Half-open range <code>[first, last)</code> and minimum leaf grain (<code>grain_size</code>).</td><td>Empty range or <code>size &lt;= grain</code> runs inline without spawning.</td></tr>
      <tr><td>first, last</td><td><code>Index</code> (<code>std::integral</code>)</td><td>Half-open integral iteration interval <code>[first, last)</code>.</td><td>Grain auto-computed as <code>max(1, n / (P * 4))</code>.</td></tr>
      <tr><td>body</td><td><code>Body&amp;&amp;</code></td><td>For <code>blocked_range</code>: callable matching <code>(size_t b, size_t e, size_t wid)</code>, <code>(blocked_range&lt;size_t&gt;)</code>, or <code>(size_t i)</code>. For integral <code>[first, last)</code>: <code>(Index i)</code>. For <code>splittable_range</code>: <code>(Rng const&amp;)</code>.</td><td>Type-erased into <code>range_leaf_fn</code> at boundary.</td></tr>
      <tr><td>kind</td><td><code>schedule_kind</code></td><td>Partitioning strategy (<code>static_balanced</code>, <code>work_stealing</code>, <code>guided</code>, <code>numa_affinity</code>).</td><td>Defaults to <code>schedule_kind::work_stealing</code>.</td></tr>
      <tr><td>aff</td><td><code>affinity_partitioner&amp;</code></td><td>Stateful partitioner replaying worker-to-slice cache affinity across passes.</td><td>Requires <code>locality_affinity_scheduler&lt;S&gt;</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>void</code>. All spawned shards complete before return.</div>
  <div class="throws"><strong>Throws:</strong> Guaranteed <code>noexcept</code> whenever <code>body</code> is non-throwing; if <code>body</code> may throw, <code>parallel_error_latch</code> captures the first worker exception or Herbception and rethrows on the joining caller thread.</div>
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
  <p>Namespace: <code>fast_io::operations</code> and <code>fast_io::parallel</code> (plus <code>parallel_reduce_cpo</code>). Sources: <a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="1819">parallel_io.h</a>, <a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8376">parallel/impl.h</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code> (<code>scheduler</code>)</td><td>Optional explicit scheduler/pool reference.</td><td>Defaults to <code>global_scheduler()</code>.</td></tr>
      <tr><td>range</td><td><code>blocked_range&lt;size_t&gt;</code></td><td>Index interval <code>[begin, end)</code> and splitting grain.</td><td>Empty range returns <code>identity</code> immediately.</td></tr>
      <tr><td>identity</td><td><code>Value</code></td><td>Monoid identity element initializing per-worker padded accumulators.</td><td>Returned unchanged when <code>range.empty()</code>.</td></tr>
      <tr><td>map_fn</td><td><code>MapRangeFn&amp;&amp;</code></td><td>Signature <code>Value(size_t b, size_t e, Value acc)</code>; folds subrange <code>[b, e)</code> onto running slot accumulator <code>acc</code>.</td><td>Isolated per-worker slots aligned to <code>hardware_destructive_interference_align</code> eliminate false sharing.</td></tr>
      <tr><td>combine_fn</td><td><code>CombineFn&amp;&amp;</code></td><td>Associative binary join <code>Value(Value a, Value b)</code> merging touched worker partials in deterministic slot order.</td><td>Bypasses partials completely if <code>P &lt;= 1</code> or <code>size &lt;= grain</code>.</td></tr>
      <tr><td>kind</td><td><code>schedule_kind</code></td><td>Work distribution policy.</td><td>Defaults to <code>schedule_kind::work_stealing</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Reduced <code>Value</code> combining <code>identity</code> and all subrange results.</div>
  <div class="throws"><strong>Throws:</strong> <code>noexcept</code>.</div>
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
  <p>Namespace: <code>fast_io::operations</code> and <code>fast_io::parallel</code> (plus <code>parallel_transform_reduce_cpo</code>). Source: <a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8389">parallel/impl.h</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code> (<code>scheduler</code>)</td><td>Optional explicit scheduler reference.</td><td>Defaults to <code>global_scheduler()</code>.</td></tr>
      <tr><td>first, last</td><td><code>RandomIt</code> (<code>std::random_access_iterator</code>)</td><td>Half-open element range <code>[first, last)</code>.</td><td>Runs 1-pass serial loop when <code>if consteval</code>, single-threaded, or <code>n &lt; 8192</code>.</td></tr>
      <tr><td>init</td><td><code>T</code></td><td>Initial accumulator value combined after parallel reduction.</td><td>Returned as-is if <code>first == last</code>.</td></tr>
      <tr><td>reduce_op</td><td><code>ReduceOp</code></td><td>Associative binary combiner <code>T(T, T)</code>.</td><td>Also used inside 4096-element grain tiles.</td></tr>
      <tr><td>transform_op</td><td><code>TransformOp</code></td><td>Unary mapper applied to each element <code>*it</code> prior to reduction.</td><td>Notice parameter order mirrors C++17 <code>std::transform_reduce</code>: <code>reduce_op</code> precedes <code>transform_op</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>reduce_op(init, par_res)</code> of type <code>T</code>.</div>
  <div class="throws"><strong>Throws:</strong> <code>noexcept</code>.</div>
</div>
</div>

<h3 id="api-parallel-sort">4.4 <code>parallel_sort</code> (plus <code>parallel_timsort</code> &amp; <code>parallel_qsort</code>)</h3>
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
  <p>Namespace: <code>fast_io::operations</code> and <code>fast_io::parallel</code> (plus <code>parallel_sort_cpo</code>; explicit <code>parallel_timsort</code> and <code>parallel_qsort</code> share the exact same 4 overload shapes). Source: <a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="7684">parallel/impl.h</a>, <a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8011">L8011</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code> (<code>scheduler</code>)</td><td>Optional explicit scheduler/pool.</td><td>Defaults to <code>global_scheduler()</code>.</td></tr>
      <tr><td>first, last</td><td><code>RandomIt</code> (<code>std::random_access_iterator</code>)</td><td>Half-open range <code>[first, last)</code> to sort in place.</td><td>For contiguous <code>simd_sortable_value</code> (&ge; 4B, ascending/descending, <code>N &ge; 256</code>), runs an O(1) 64-pair strided presortedness probe: routes mostly sorted/reversed data (<code>inv &le; 10 || inv &ge; 54</code>) to <code>parallel_timsort</code>, else <code>parallel_qsort</code> (radix + multi-ISA <code>simd_vqsort</code> + 128-bucket superscalar Eytzinger sample sort + PDQ).</td></tr>
      <tr><td>rng</td><td><code>Rng&amp;&amp;</code> (<code>std::ranges::random_access_range</code>)</td><td>Container or view sorted via <code>ranges::begin(rng)</code> .. <code>ranges::end(rng)</code>.</td><td>Constrained not to clash with iterators or schedulers.</td></tr>
      <tr><td>comp</td><td><code>Compare</code></td><td>Strict weak ordering predicate <code>comp(a, b)</code>.</td><td>Defaults to <code>std::less&lt;&gt;{}</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>void</code>. Sequence is sorted in place according to <code>comp</code>.</div>
  <div class="throws"><strong>Throws:</strong> <code>noexcept</code>.</div>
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
  <p>Namespace: <code>fast_io::operations</code> and <code>fast_io::parallel</code> (plus <code>parallel_invoke_cpo</code>). Sources: <a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="7653">parallel/impl.h</a>, <a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8367">L8367</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code> (<code>scheduler</code>)</td><td>Optional explicit scheduler/pool.</td><td>Defaults to <code>global_scheduler()</code>.</td></tr>
      <tr><td>fns... (first_fn, rest_fns...)</td><td><code>std::invocable&lt;Fn&amp;&gt;</code> pack</td><td>Zero or more nullary callables executed in parallel fork-join fashion.</td><td>Uses C++26 pack indexing (<code>fns...[I]</code>) binary fork-join tree over Chase-Lev deques when available; 0 args is a no-op; serial on <code>if consteval</code> or <code>concurrency &lt;= 1</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>void</code>. Structured barrier guarantees all callables finish before returning.</div>
  <div class="throws"><strong>Throws:</strong> <code>noexcept</code>.</div>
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
  <p>Namespace: <code>fast_io::operations</code> and <code>fast_io::parallel</code>. Sources: <a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8450">parallel/impl.h</a> (exclusive), <a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8546">L8546</a> (inclusive). Both use cacheline-isolated 2-pass tile scans (up to 64 tiles aligned to <code>hardware_destructive_interference_align</code>) and are safe both in-place (<code>d_first == first</code>) and out-of-place.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code> (<code>scheduler</code>)</td><td>Optional explicit scheduler/pool.</td><td>Defaults to <code>global_scheduler()</code>.</td></tr>
      <tr><td>first, last</td><td><code>InIt</code> (<code>std::random_access_iterator</code>)</td><td>Input interval <code>[first, last)</code>.</td><td>Serial 1-pass fallback when <code>if consteval</code>, <code>P &lt;= 1</code>, or <code>n &lt; 16384</code>.</td></tr>
      <tr><td>d_first</td><td><code>OutIt</code> (<code>std::random_access_iterator</code>)</td><td>Output destination start iterator; may equal <code>first</code> for in-place scan.</td><td>Must have capacity for <code>last - first</code> elements.</td></tr>
      <tr><td>init</td><td><code>T</code> (exclusive scan only)</td><td>Initial seed placed at <code>*d_first</code> for exclusive prefix scan.</td><td>Must match value accumulation domain.</td></tr>
      <tr><td>binary_op</td><td><code>BinaryOp</code></td><td>Associative binary operator <code>op(acc, elem)</code>.</td><td>Defaults to <code>std::plus&lt;&gt;{}</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>OutIt</code> pointing one past the last written element (<code>d_first + (last - first)</code>).</div>
  <div class="throws"><strong>Throws:</strong> <code>noexcept</code>.</div>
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
  <p>Namespace: <code>fast_io::operations</code> and <code>fast_io::parallel</code>. Source: <a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8653">parallel/impl.h</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code> (<code>scheduler</code>)</td><td>Optional explicit scheduler/pool.</td><td>Defaults to <code>global_scheduler()</code>.</td></tr>
      <tr><td>first, last</td><td><code>RandomIt</code> (<code>std::random_access_iterator</code>)</td><td>Half-open range <code>[first, last)</code> to search.</td><td>Serial scan if <code>if consteval</code>, single-threaded, or <code>n &lt; 4096</code>.</td></tr>
      <tr><td>pred</td><td><code>Pred</code></td><td>Unary predicate <code>bool(elem)</code>.</td><td>Workers speculatively prune any shard/index &ge; atomic <code>best_idx</code> so the exact lowest matching iterator is returned deterministically.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Iterator to the first element satisfying <code>pred</code>, or <code>last</code> if none matches.</div>
  <div class="throws"><strong>Throws:</strong> <code>noexcept</code>.</div>
</div>
</div>

<h3 id="api-parallel-others">4.8 Companion Algorithms in <code>fast_io::parallel</code></h3>
<div class="table-wrap">
<table>
  <thead><tr><th>Function</th><th>Signature Summary</th><th>Key Behavior &amp; Source</th></tr></thead>
  <tbody>
    <tr>
      <td><code>parallel_for_each</code></td>
      <td><code>([sched,] rng, body)</code> where <code>body(elem)</code> or <code>body(item, feeder&lt;Item&gt;&amp;)</code></td>
      <td>Random-access ranges slice by <code>grain</code>; input ranges use <code>basic_task_group</code>; dynamic BFS/worklists use 64-item stack LIFO buffers exporting 4-item batches (<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8141">parallel/impl.h</a>).</td>
    </tr>
    <tr>
      <td><code>parallel_merge</code></td>
      <td><code>([sched,] first1, last1, first2, last2, d_first, comp = {})</code></td>
      <td>Exact diagonal co-rank partitioning across up to <code>min(4 * P, 64)</code> independent merge tiles (<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8731">parallel/impl.h</a>).</td>
    </tr>
    <tr>
      <td><code>parallel_pipeline</code></td>
      <td><code>([sched,] max_in_flight, input_stage, transform_stage, output_stage)</code></td>
      <td>Double-buffered ping-pong asynchronous range pipeline overlapping serial input/output with parallel transform while preserving strict FIFO sequence order (<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8835">parallel/impl.h</a>).</td>
    </tr>
    <tr>
      <td><code>parallel_prefix_sum</code></td>
      <td><code>(sched, counts, offsets_out, n)</code></td>
      <td>Exclusive <code>size_t</code> byte-offset prefix scan returning total byte count; used internally by SRP two-pass formatting (<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="183">parallel/impl.h</a>).</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="srp-io-sharding">5. Parallel SRP I/O Sharding &amp; Formatting (<code>mnp::parallel*</code>)</h2>
<p>When any endpoint or payload carries <code>mnp::parallel*</code> (<a href="#/parallel"><code>mnp::parallel*</code> guide</a>), <code>has_parallel_intent</code> routes Stream (S), Positioned (P), and Region (R) operations through specialized sharding kernels (<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="1600">parallel/impl.h</a>):</p>
<ul>
  <li><strong>Region (<code>rprint</code>) &amp; Positioned (<code>pprint</code>) Two-Pass Prefix-Sum Output (Theorem 16)</strong>: For variable-length formatting (<code>parallel_range</code>, <code>parallel_records</code>), workers format up to <code>min(P &times; 4, 128)</code> shards concurrently into NUMA-local persistent slabs bounded by <code>optimal_slab_bytes</code>. <code>parallel_prefix_sum</code> computes exact disjoint target offsets <code>O_k = &Sigma;_{j &lt; k} L_j</code>, and Pass 2 copies every slab into <code>[dst_offset + O_k, dst_offset + O_k + L_k)</code> (switching to non-temporal stores when <code>mnp::parallel_streaming</code> targets a <code>contiguous_output_region</code>). Output is bit-for-bit identical to single-threaded execution regardless of steal order.</li>
  <li><strong>Stream (<code>print</code>) Bounded-Window &amp; Direct-Buffer Fast Path (Theorem 17)</strong>: If the stream wraps an immediate contiguous buffer (like <code>obuffer_view</code>) with sufficient space, <code>stream_print_records</code> delegates directly to two-pass region placement; otherwise a bounded-window ordered pipeline flushes completed slabs in sequence order.</li>
  <li><strong>Delimiter-Aligned Scanning &amp; Transcoding</strong>: <code>parallel_lines</code> / <code>parallel_lines_ordered</code> invoke <code>snap_after_delim</code> (<code>__builtin_memchr</code>) so splits fall cleanly after <code>delim</code>; <code>parallel_transcode</code> / <code>rtranscode</code> use <code>align_to_codepoint_boundary</code> on UTF-8/UTF-16 streams or direct bijective offsets on <code>region_block_transcoder</code>s.</li>
  <li><strong>Bulk Copy &amp; 9-Way Transmit Thresholds</strong>: <code>rwrite_all_bytes</code> and <code>rwrite_all</code> activate multi-core copy kernels at <code>&ge; 262144</code> bytes (<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="11696">parallel/impl.h</a>), and all 9 cross-model <code>*transmit*</code> functions dispatch disjoint chunks across workers. Under <code>P &le; 1</code> or <code>inline_serial_scheduler</code> (Theorem 18), Pass 1 slabs and prefix sums are completely bypassed.</li>
</ul>

<h2 id="verified-examples">6. Compiled &amp; Verified C++26 Examples</h2>
<p>First, the repository example <a class="src" data-src="examples/0045.parallel/reduce.cc" data-line="1">examples/0045.parallel/reduce.cc</a> demonstrates worker-pool reduction:</p>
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

<p>The self-contained program below exercises all eight core algorithms together with <code>affinity_partitioner</code> and two-pass SRP <code>rprint</code>, compiled and executed with GCC 15.2 (<code>g++ -std=c++26 -O2 -I include -pthread</code>):</p>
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

    // 4. Parallel SRP formatted region output via mnp::parallel + mnp::parallel_range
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
<script type="text/x-code" data-lang="text" data-title="Observed Output (g++ -std=c++26 -O2 -I include -pthread)">
sum=5000050000 sq_sum_10k=333383335000 inc_last=20000 exc_first=100 exc_last=20099 min=3 max=98304 find_idx=29999 rprint=3,1,4,1,5,9,
</script>
`
});
