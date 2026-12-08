FIO.page('en', 'parallel', {
  title: 'Multithreading Indicators (mnp::parallel*)',
  lead: 'How fast_io separates execution-policy endpoint wrappers (fast_io::mnp::parallel*) from schedulers and pure CPU algorithms (fast_io::parallel), and how every parameter of every parallel indicator works.',
  badges: [
    { kind: 'info', text: 'Two-Pass Prefix-Sum Output' },
    { kind: 'ok', text: 'Zero-Overhead Serial Fallback' }
  ],
  html: String.raw`
<div class="callout note"><strong>Using fast_io in an app?</strong> See the User Guide: <a href="#/tut-parallel">Parallel I/O &amp; Multithreading</a></div>
<h2 id="role">1. Architectural Role: Supporting User-Space Async &amp; Multi-Core I/O</h2>
<p>In <code>fast_io</code>, multithreading is cleanly isolated from cursor-stateful sequential streams. It serves two complementary duties:</p>
<ol>
  <li><strong>Backing User-Space Async</strong>: When a platform or device has no kernel submission ring (regular buffered files on many systems, blocking pipes, legacy adapters), the shared <code>work_stealing_pool</code> runs async tasks and elastic blocking compensation without creating per-request threads (see <a href="#/async-backends">OS Async Rings vs. User-Space Parallel Async</a>).</li>
  <li><strong>Parallel Formatting, Transcoding &amp; Region Writes</strong>: Using <code>mnp::parallel*</code> endpoint indicators together with range descriptors (<code>mnp::parallel_range</code>, <code>parallel_fill</code>, <code>parallel_pipeline</code>, …), <code>fast_io::io::rprint</code> / <code>pprint</code> / <code>rrtransmit</code> partitions formatting and copying across cores while keeping byte output strictly identical to single-threaded execution (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="2256">parallel_io.h</a>, <a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="9325">parallel/impl.h</a>).</li>
</ol>

<h2 id="interactive-anim">2. Deep Animation: Work Stealing, Topology &amp; Two-Pass Prefix Sums</h2>
<p>Adjust worker pool size <code>P</code> (try <code>P = 1</code> to see the zero-overhead serial bypass!), switch scheduling policy hints, edit the input values and grain size, and step through recursive splitting, 3-tier hierarchical victim probing, Chase-Lev deque steals, and disjoint two-pass prefix-sum placement:</p>
<div class="fio-widget" data-widget="parallel-anim" data-config='{"pool":8,"hint":"parallel","grain":2}'></div>

<h2 id="endpoint-hints">3. Endpoint Indicators (<code>mnp::parallel*</code> &amp; Parameters)</h2>
<p>Every endpoint indicator has two overloads: one using <code>fast_io::parallel::global_scheduler()</code> and one taking an explicit <code>S &amp;sched</code> satisfying <code>fast_io::parallel::scheduler</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="2256">parallel_io.h</a>).</p>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T>
[[nodiscard]] inline constexpr auto parallel(T &&value) noexcept;

template <fast_io::parallel::scheduler S, typename T>
[[nodiscard]] inline constexpr auto parallel(S &sched, T &&value) noexcept;
</script>
<div class="api-body">
  <p>Default dynamic work-stealing policy (<code>schedule_kind::work_stealing</code>).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code> (<code>parallel::scheduler</code>)</td><td>Optional explicit pool/scheduler instance (e.g., <code>work_stealing_pool</code>).</td><td>Defaults to <code>global_scheduler()</code> if omitted.</td></tr>
      <tr><td>value</td><td><code>T&amp;&amp;</code> (not already parallel-annotated)</td><td>Target endpoint (e.g., <code>oregion_view</code>, <code>posix_file</code>) or inner wrapped endpoint (<code>mnp::async(ep)</code>, <code>mnp::tx::*(ep)</code>).</td><td>Borrows lvalues, captures rvalues by move.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>basic_parallel_hint&lt;S* | default_scheduler_tag, T&gt;</code>.</div>
  <div class="throws"><strong>Throws:</strong> Guaranteed <code>noexcept</code>.</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T>
[[nodiscard]] inline constexpr auto parallel_static(T &&value, std::size_t grain = 0u) noexcept;
template <fast_io::parallel::scheduler S, typename T>
[[nodiscard]] inline constexpr auto parallel_static(S &sched, T &&value, std::size_t grain = 0u) noexcept;

template <typename T>
[[nodiscard]] inline constexpr auto parallel_grained(std::size_t grain, T &&value) noexcept;
template <fast_io::parallel::scheduler S, typename T>
[[nodiscard]] inline constexpr auto parallel_grained(S &sched, std::size_t grain, T &&value) noexcept;

template <typename T>
[[nodiscard]] inline constexpr auto parallel_streaming(T &&value, std::size_t grain = 0u) noexcept;
template <fast_io::parallel::scheduler S, typename T>
[[nodiscard]] inline constexpr auto parallel_streaming(S &sched, T &&value, std::size_t grain = 0u) noexcept;
</script>
<div class="api-body">
  <p>Static-balanced, explicit-grain, and cache-bypassing streaming policies.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code> (<code>parallel::scheduler</code>)</td><td>Optional explicit scheduler/pool reference.</td><td>Uses <code>global_scheduler()</code> when omitted.</td></tr>
      <tr><td>value</td><td><code>T&amp;&amp;</code></td><td>Endpoint or operand to decorate.</td><td>Note argument order in <code>parallel_grained</code>: <code>grain</code> precedes <code>value</code>!</td></tr>
      <tr><td>grain</td><td><code>std::size_t</code></td><td>Minimum items/bytes per leaf shard; suppresses task splitting below this threshold (like OpenMP <code>schedule(static, grain)</code>).</td><td><code>0u</code> lets fast_io auto-size shards from L2/SMT budget.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>basic_parallel_hint</code> with <code>schedule_kind::static_balanced</code> (<code>parallel_static</code>), <code>work_stealing</code> + <code>grain</code> (<code>parallel_grained</code>), or non-temporal streaming enabled (<code>parallel_streaming</code>, sets <code>prefer_non_temporal = true</code>).</div>
  <div class="throws"><strong>Throws:</strong> <code>noexcept</code>.</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T>
[[nodiscard]] inline constexpr auto parallel_affinity(
    fast_io::parallel::affinity_partitioner &part, T &&value, std::size_t grain = 0u) noexcept;
template <fast_io::parallel::scheduler S, typename T>
[[nodiscard]] inline constexpr auto parallel_affinity(
    S &sched, fast_io::parallel::affinity_partitioner &part, T &&value, std::size_t grain = 0u) noexcept;

template <typename T>
[[nodiscard]] inline constexpr auto parallel_numa(std::size_t numa_node, T &&value) noexcept;
template <fast_io::parallel::scheduler S, typename T>
[[nodiscard]] inline constexpr auto parallel_numa(S &sched, std::size_t numa_node, T &&value) noexcept;
</script>
<div class="api-body">
  <p>Topology-aware locality policies.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>part</td><td><code>parallel::affinity_partitioner&amp;</code></td><td>Stateful partitioner recording which worker handled shard <em>k</em> so repeated loops hit warm L1/L2 cache lines.</td><td>Must outlive the operation.</td></tr>
      <tr><td>numa_node</td><td><code>std::size_t</code></td><td>Zero-based NUMA socket/domain index to steer worker selection and slab allocations.</td><td><code>-1</code> internally means unrestricted.</td></tr>
      <tr><td>grain</td><td><code>std::size_t</code></td><td>Optional shard granularity override.</td><td>Default <code>0u</code> (auto-tuned).</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>basic_parallel_hint</code> with <code>schedule_kind::numa_affinity</code>.</div>
  <div class="throws"><strong>Throws:</strong> <code>noexcept</code>.</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <fast_io::parallel::backend B>
[[nodiscard]] inline constexpr auto parallel_enter(B &backend) noexcept;

template <fast_io::parallel::backend B>
[[nodiscard]] inline constexpr auto parallel_global_enter(B &backend) noexcept;
</script>
<div class="api-body">
  <p>Backend switch markers passed inside a print argument list (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="2270">parallel_io.h</a>).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>backend</td><td><code>B&amp;</code> (<code>parallel::backend</code>)</td><td>Scheduler token (native pool, TBB backend, OpenMP backend, or custom CPO). <code>parallel_enter</code> applies to subsequent arguments in this call; <code>parallel_global_enter</code> also updates the global default backend.</td><td>Emits 0 output bytes (<code>print_reserve_size == 0</code>).</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>basic_parallel_enter_marker&lt;B*, PersistGlobal&gt;</code>.</div>
  <div class="throws"><strong>Throws:</strong> <code>noexcept</code>.</div>
</div>
</div>

<h2 id="range-descriptors">4. Parallel Payload Descriptors (<code>mnp::parallel_*</code>)</h2>
<p>Used as formatted arguments inside <code>io::rprint</code>, <code>io::pprint</code>, <code>io::print</code>, or <code>io::scan</code> (<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="9325">parallel/impl.h</a>):</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Descriptor Factory</th><th>Every Parameter &amp; Meaning</th></tr></thead>
  <tbody>
    <tr>
      <td><code>parallel_range(first, last, max_bytes_per_item, fn)</code><br><code>parallel_range(rng, max_bytes_per_item, fn)</code></td>
      <td><code>first, last</code> (random-access iterators) or <code>rng</code> (random-access range); <code>max_bytes_per_item</code> (<code>size_t</code> upper/hint bound per element, e.g. <code>16u</code>); <code>fn(sink, elem)</code> callable emitting one item into <code>sink</code>.</td>
    </tr>
    <tr>
      <td><code>parallel_records&lt;Char&gt;(item_count, max_bytes_per_item, fn)</code></td>
      <td><code>item_count</code> (total logical records <code>0..item_count-1</code>); <code>max_bytes_per_item</code> (<code>size_t</code>); <code>fn(sink, index)</code> formatting record by index.</td>
    </tr>
    <tr>
      <td><code>parallel_fill(byte_val, count)</code></td>
      <td><code>byte_val</code> (<code>std::byte</code> value to repeat); <code>count</code> (<code>size_t</code> total bytes to fill across workers using SIMD/NT kernels).</td>
    </tr>
    <tr>
      <td><code>parallel_scatter(specs, count)</code> / <code>(rng)</code></td>
      <td><code>specs</code> (<code>region_copy_spec const*</code> array of <code>{src, dst_offset, len}</code>) and <code>count</code>, or contiguous range <code>rng</code>.</td>
    </tr>
    <tr>
      <td><code>parallel_lines(scan_fn, delim = '\n')</code><br><code>parallel_lines_ordered(parse_fn, commit_fn, delim)</code></td>
      <td><code>scan_fn(shard_view)</code> or <code>parse_fn(shard_view)</code> + sequential <code>commit_fn(parsed)</code>; <code>delim</code> (<code>std::byte</code> line boundary byte; workers automatically align splits to line delimiters).</td>
    </tr>
    <tr>
      <td><code>parallel_chunks(chunk_bytes, chunk_fn)</code></td>
      <td><code>chunk_bytes</code> (target byte chunk size); <code>chunk_fn(chunk_idx, byte_span)</code> invoked per shard.</td>
    </tr>
    <tr>
      <td><code>parallel_feeder_print&lt;Item, Char&gt;(seeds, max_bytes, body_fn)</code></td>
      <td><code>seeds</code> (input range of seed items); <code>max_bytes</code> per emitted item; <code>body_fn(item, feeder, sink)</code> dynamically spawning sub-items like TBB <code>parallel_for_each</code> with feeder.</td>
    </tr>
    <tr>
      <td><code>parallel_transcode(engine, payload)</code></td>
      <td><code>engine</code> (<code>bounded_transcoder</code> e.g. <code>utf8_to_utf16</code>); <code>payload</code> (source data range transcoded in parallel with boundary code-point alignment).</td>
    </tr>
    <tr>
      <td><code>parallel_pipeline(max_in_flight, in_st, xf_st[, out_st])</code></td>
      <td><code>max_in_flight</code> (max concurrent tokens); stages wrapped in <code>serial_in_order(fn)</code>, <code>serial_out_of_order(fn)</code>, or <code>parallel_stage(fn)</code>.</td>
    </tr>
  </tbody>
</table>
</div>
`
});
