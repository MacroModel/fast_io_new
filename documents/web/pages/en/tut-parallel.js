FIO.page('en', 'tut-parallel', {
  title: 'Parallel I/O & Multithreading',
  lead: 'Scale formatting, bulk copies, reductions, and sorting across CPU cores using work_stealing_pool, mnp::parallel(pool, target), parallel_for, parallel_reduce, and vectorized sorting.',
  badges: [
    { text: 'User Guide', kind: 'info' },
    { text: 'mnp::parallel', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="overview">1. Two Ways to Use Parallelism in fast_io</h2>
<p><code>fast_io</code> gives you multithreaded scaling in two clean ways backed by one reusable thread pool (<code>fast_io::parallel::work_stealing_pool</code>):</p>
<ul>
  <li><strong>Parallel I/O wrappers (<code>mnp::parallel*</code>):</strong> Wrap a memory region, file, or payload with <code>mnp::parallel(pool, target)</code> or <code>mnp::parallel_streaming(pool, target)</code> inside <code>io::rprint</code>, <code>io::pprint</code>, or <code>io::rrtransmit</code>. Workers format chunks concurrently and place them at exact deterministic offsets with zero interleaving.</li>
  <li><strong>Parallel CPU algorithms (<code>fast_io::parallel::*</code> &amp; SIMD sorts):</strong> Run <code>parallel_for</code>, <code>parallel_reduce</code>, <code>parallel_sort</code>, <code>simd_timsort</code>, and <code>simd_vqsort</code> directly on ranges and pools without building a second threading framework.</li>
</ul>

<h2 id="interactive-demo">2. Interactive Work-Stealing &amp; Output Layout Demo</h2>
<p>Adjust thread pool count, scheduling hints, and chunk grain size below to see how worker queues balance work and keep output identical to single-threaded execution:</p>
<div class="fio-widget" data-widget="parallel-anim" data-config='{"pool":8,"hint":"parallel","grain":2}'></div>

<h2 id="pool-and-hints">3. Thread Pool &amp; Endpoint Wrappers</h2>

<h3 id="api-pool-wrappers">3.1 <code>work_stealing_pool</code> &amp; <code>mnp::parallel*</code> Wrappers</h3>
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
    <thead><tr><th>Parameter</th><th>Type</th><th>What to Pass</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td><code>requested_threads</code></td><td><code>std::size_t</code></td><td>Worker count for <code>work_stealing_pool</code>. Pass <code>1</code> for single-thread execution.</td><td><code>0u</code> auto-detects hardware CPU cores.</td></tr>
      <tr><td><code>pool</code> / <code>sched</code></td><td><code>work_stealing_pool&amp;</code></td><td>Optional scheduler/pool reference. Omit the first argument to use the shared global pool.</td><td>Must stay alive until the wrapped call finishes.</td></tr>
      <tr><td><code>target</code></td><td>Region, file, or inner wrapper</td><td>Destination or source passed to <code>mnp::parallel*</code>.</td><td>In <code>parallel_grained</code>, <code>grain</code> comes before <code>target</code>.</td></tr>
      <tr><td><code>grain</code></td><td><code>std::size_t</code></td><td>Minimum items or bytes per task shard before splitting stops.</td><td><code>0u</code> lets <code>fast_io</code> choose a cache-friendly grain automatically.</td></tr>
      <tr><td><code>part</code></td><td><code>affinity_partitioner&amp;</code></td><td>Remembers previous shard-to-worker assignments to keep L1/L2 cache lines warm across repeated passes.</td><td>Reuse the same <code>part</code> object across loop iterations.</td></tr>
      <tr><td><code>numa_node</code></td><td><code>std::size_t</code></td><td>Zero-based NUMA socket index for <code>parallel_numa</code>.</td><td>Falls back safely on single-socket machines.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Return value:</strong> Each <code>mnp::parallel*</code> helper returns a lightweight wrapper consumed directly by <code>io::rprint</code>, <code>io::pprint</code>, <code>io::print</code>, <code>io::scan</code>, or <code>io::*transmit*</code>. <code>mnp::parallel_streaming</code> uses cache-bypassing non-temporal stores on contiguous output regions for large bulk writes.</div>
</div>
</div>

<h3 id="api-descriptors">3.2 Parallel Range, Record &amp; Fill Descriptors</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Format every element of a random-access range concurrently:
// IMPORTANT: pass auto &sink by reference so writes update the shard buffer!
auto d1 = fast_io::mnp::parallel_range(items, 16u, [](auto &sink, auto const &elem) {
	fast_io::io::print(sink, elem, '\n');
});

// Format N items by index [0, count):
auto d2 = fast_io::mnp::parallel_records(1000u, 16u, [](auto &sink, std::size_t idx) {
	fast_io::io::print(sink, "id=", idx, '\n');
});

// Fill count bytes in parallel:
auto d3 = fast_io::mnp::parallel_fill(std::byte{'#'}, 4096u);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type</th><th>What to Pass</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>items</code> / <code>first, last</code></td><td>Random-access range or iterator pair</td><td>Elements to format across worker threads in <code>parallel_range</code>.</td><td>Output order always matches <code>[begin, end)</code> order.</td></tr>
      <tr><td><code>item_count</code></td><td><code>std::size_t</code></td><td>Number of logical records (indices <code>0 .. item_count - 1</code>) for <code>parallel_records</code>.</td><td>Pass <code>0u</code> for an empty no-op.</td></tr>
      <tr><td><code>max_bytes_per_item</code></td><td><code>std::size_t</code></td><td>Upper-bound byte estimate for one formatted element/record.</td><td>Choose a safe ceiling (for example <code>16u</code> or <code>64u</code>) so per-worker staging buffers fit without overflow.</td></tr>
      <tr><td><code>fn</code></td><td>Callable</td><td><code>[](auto &amp;sink, elem)</code> or <code>[](auto &amp;sink, std::size_t idx)</code>. Always take <code>sink</code> by reference (<code>auto &amp;sink</code>).</td><td>Taking <code>sink</code> by value writes into a copy and leaves zero output!</td></tr>
      <tr><td><code>byte_val, count</code></td><td><code>std::byte</code>, <code>std::size_t</code></td><td>Byte pattern and total byte count for <code>parallel_fill</code>.</td><td>Pairs well with <code>mnp::parallel_streaming</code> for huge buffers.</td></tr>
    </tbody>
  </table>
</div>
</div>

<h2 id="algorithms">4. <code>parallel_for</code>, <code>parallel_reduce</code> &amp; Vectorized Sorting</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
namespace par = fast_io::parallel;

// 1. Index loop or blocked_range loop:
par::parallel_for(pool, std::size_t{0}, n, [&](std::size_t i) noexcept { /* ... */ });
par::parallel_for(pool, par::blocked_range<std::size_t>{0, n, 1024},
				  [&](std::size_t b, std::size_t e, std::size_t worker_id) noexcept { /* ... */ });

// 2. Parallel map-reduce over blocked_range:
auto total = par::parallel_reduce(
	pool, par::blocked_range<std::size_t>{0, n, 2048}, std::uint_least64_t{0},
	[](std::size_t b, std::size_t e, std::uint_least64_t acc) noexcept { /* fold [b, e) */ return acc; },
	[](std::uint_least64_t x, std::uint_least64_t y) noexcept { return x + y; });

// 3. Multi-ISA vectorized sorting (single-threaded & parallel):
fast_io::operations::simd_vqsort(vec);          // best for random / unsorted arrays
fast_io::operations::simd_timsort(vec);         // best for nearly-sorted / multi-run arrays
par::parallel_sort(pool, vec);                  // auto-picks parallel_timsort vs parallel_qsort
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type</th><th>What to Pass</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td><code>pool</code></td><td><code>work_stealing_pool&amp;</code></td><td>Optional leading pool argument; omit to use the global scheduler.</td><td>All algorithms finish before returning.</td></tr>
      <tr><td><code>first, last</code> / <code>range</code></td><td>Integral pair or <code>blocked_range&lt;size_t&gt;{first, last, grain}</code></td><td>Half-open interval <code>[first, last)</code> to split across workers.</td><td><code>grain</code> defaults to <code>1u</code> in <code>blocked_range</code>.</td></tr>
      <tr><td><code>body</code></td><td>Callable</td><td><code>(Index i)</code> for index form, or <code>(size_t b, size_t e, size_t wid)</code> / <code>(blocked_range)</code> for range form.</td><td>Keep bodies thread-safe on disjoint indices.</td></tr>
      <tr><td><code>identity</code></td><td>Value type <code>V</code></td><td>Starting identity value (e.g. <code>0</code>) for <code>parallel_reduce</code>.</td><td>Returned unchanged if the range is empty.</td></tr>
      <tr><td><code>map_fn, combine_fn</code></td><td>Callables</td><td><code>map_fn(b, e, acc)</code> folds one slice; <code>combine_fn(a, b)</code> merges partial worker totals.</td><td><code>combine_fn</code> must be associative.</td></tr>
      <tr><td><code>rng</code> / <code>first, last</code>, <code>comp</code></td><td>Random-access range/iterators, comparator</td><td>Data to sort in place for <code>simd_vqsort</code>, <code>simd_timsort</code>, or <code>parallel_sort</code>.</td><td><code>comp</code> defaults to <code>std::less&lt;&gt;{}</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Return value:</strong> <code>parallel_for</code> and all sort routines return <code>void</code>; <code>parallel_reduce</code> returns the combined value of type <code>V</code>.</div>
</div>
</div>

<h2 id="verified-example">5. Complete Compiled Example</h2>
<p>Compiled and executed with <code>g++ -std=c++26 -O2 -I include -pthread</code>:</p>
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

	// 1. parallel_for over [0, 8)
	std::array<std::uint_least32_t, 8> squares{};
	par::parallel_for(pool, std::size_t{0}, squares.size(), [&](std::size_t i) noexcept {
		squares[i] = static_cast<std::uint_least32_t>((i + 1u) * (i + 1u));
	});

	// 2. parallel_reduce over blocked_range
	auto sum_sq = par::parallel_reduce(
		pool, par::blocked_range<std::size_t>{0, squares.size(), 2}, std::uint_least64_t{0},
		[&](std::size_t b, std::size_t e, std::uint_least64_t acc) noexcept {
			for (std::size_t i{b}; i != e; ++i)
				acc += squares[i];
			return acc;
		},
		[](std::uint_least64_t a, std::uint_least64_t b) noexcept { return a + b; });

	// 3. mnp::parallel(pool, region) with mnp::parallel_range (pass auto &sink!)
	char out_buf[64]{};
	fast_io::oregion_view out_reg{out_buf, sizeof(out_buf)};
	auto n_written = io::rprint(
		mnp::parallel(pool, out_reg), 0u,
		mnp::parallel_range(squares, 8u, [](auto &sink, std::uint_least32_t v) {
			io::print(sink, "[", v, "]");
		}));

	// 4. mnp::parallel_streaming with mnp::parallel_fill
	std::array<char, 16> fill_buf{};
	fast_io::oregion_view fill_reg{fill_buf.data(), fill_buf.size()};
	auto n_fill = io::rprint(mnp::parallel_streaming(pool, fill_reg), 0u,
							 mnp::parallel_fill(std::byte{'#'}, 16u));

	// 5. simd_vqsort, simd_timsort, and parallel_sort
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
<script type="text/x-code" data-lang="text" data-title="Observed output (g++ -std=c++26 -O2 -pthread)">
sum_sq=204 n_written=29 out=[1][4][9][16][25][36][49][64] fill=################ vq0=1 tim=1,2,3,4,5,6,7,8 ps=10,20,30,40,50
</script>

<h2 id="pitfalls">6. Common Pitfalls</h2>
<ul>
  <li><strong>Taking <code>sink</code> by value in <code>parallel_range</code>:</strong> Writing <code>[](auto sink, T v)</code> mutates a local copy of the buffer view and leaves 0 bytes in your output. Always write <code>[](auto &amp;sink, T v)</code>.</li>
  <li><strong>Pool lifetime:</strong> When combining <code>mnp::parallel(pool, target)</code> with <code>mnp::async</code>, keep <code>pool</code> alive until <code>.get()</code> or <code>co_await</code> finishes.</li>
  <li><strong>Tiny loops:</strong> Very small workloads (&lt; a few thousand operations) run faster inline without spawning pool tasks; <code>fast_io</code> automatically bypasses threading overhead when <code>pool</code> has 1 thread or the range is small.</li>
</ul>

<div class="callout note">
  <p class="callout-title">Want to know how it works?</p>
  <p>Explore <a href="#/parallel">Multithreading Indicators (mnp::parallel*)</a> and <a href="#/parallel-algorithms">Scheduler Lattice, Work Stealing &amp; NUMA</a> in the Developer Docs for two-pass prefix-sum layout, Chase-Lev deques, and cache-budgeted slabs.</p>
</div>
`
});
