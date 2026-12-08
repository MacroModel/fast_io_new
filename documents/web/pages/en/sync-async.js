FIO.page('en', 'sync-async', {
  title: 'Sync & Async Indicator (mnp::async)',
  lead: 'Synchronous execution is the mandatory baseline of every fast_io protocol; mnp::async lifts any supported endpoint or operand into a lazily executed coroutine task whose intermediate observation points form a causal partial order.',
  badges: [
    { kind: 'info', text: 'Observation DAG' },
    { kind: 'ok', text: 'Zero-Cost Sync Base' }
  ],
  html: String.raw`
<div class="callout note"><strong>Using fast_io in an app?</strong> See the User Guide: <a href="#/tut-async">Using Async I/O</a></div>
<h2 id="sync-vs-async">1. Synchronous Baseline vs. <code>mnp::async</code></h2>
<p>In <code>fast_io</code>, synchronous I/O is always valid without coroutine overhead. Wrapping an endpoint (or operand) with <code>fast_io::mnp::async</code> changes the execution intent at compile time without changing the underlying operation name: <code>io::print</code>, <code>io::pprint</code>, <code>io::rprint</code>, <code>io::scan</code>, and <code>io::transmit</code> all inspect the arguments with <code>has_async_intent</code> (<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2106">operations.h</a>).</p>
<ul>
  <li><strong>Synchronous call</strong>: executes inline on the caller thread, returns <code>void</code> / <code>intfpos_t</code> / <code>size_t</code> / <code>bool</code> / <code>transmit_result</code> directly.</li>
  <li><strong>Asynchronous call</strong>: returns a relocatable <code>fast_io::async::task&lt;R&gt;</code> (or awaitable operation handle). Drive it synchronously at a boundary with <code>.get()</code>, suspend inside a coroutine with <code>co_await</code>, or batch multiple handles with <code>fast_io::async::wait_all</code>.</li>
</ul>

<h2 id="interactive-anim">2. Deep Animation: Async Observation Points &amp; Ring/Pool Execution</h2>
<p>Explore all four real scenarios (positioned write, coroutine compute + write, parallel <code>wait_all</code> reads, and stacked transcoder <code>transmit</code>), toggle OS kernel rings vs. user-space worker pools, edit offsets/batch size, and inject failures to watch causal soundness in action:</p>
<div class="fio-widget" data-widget="async-anim" data-config='{"scenario":"positioned"}'></div>

<h2 id="api-reference">3. Complete API &amp; Parameter Reference</h2>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <auto... Indices, typename T>
[[nodiscard]] inline constexpr auto async(T &&value);
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::manipulators</code> (aliased as <code>fast_io::mnp</code>). Source: <a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2106">operations.h</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>Indices...</td><td><code>auto...</code> (<code>valid_point_selector</code>)</td><td>Optional compile-time numeric indices or provider enum tags selecting which observation points to expose as awaitable start handles.</td><td>Empty pack selects all points of the endpoint (<code>whole_endpoint</code>).</td></tr>
      <tr><td>value</td><td><code>T&amp;&amp;</code> (<code>capturable</code>)</td><td>Endpoint (e.g., <code>native_file&amp;</code>, <code>oregion_view&amp;</code>, transcoder) or value operand to execute asynchronously. Lvalues are borrowed; rvalues are moved into the operation frame.</td><td>Cannot double-wrap an already-annotated <code>annotated_operand</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>basic_async&lt;point_selection&lt;Indices...&gt;, T&gt;</code> wrapper preserving ownership category of <code>value</code>.</div>
  <div class="throws"><strong>Throws:</strong> <code>noexcept</code> on construction when <code>T</code> move/borrow is noexcept; I/O or bounds errors throw when awaited or <code>.get()</code> is called.</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename... Jobs>
inline void wait_all(Jobs &&...jobs) FAST_IO_ASYNC_THROWS;

template <typename Iter>
inline void wait_all_range(Iter first, Iter last) FAST_IO_ASYNC_THROWS;
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::async</code>. Source: <a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="3579">positioned_region.h</a>. Submits all pending jobs into one batch ring enter (or worker pool) and awaits every completion.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>jobs...</td><td><code>Jobs&amp;&amp;...</code></td><td>Zero or more async operation handles / <code>task</code> objects to drive concurrently to completion.</td><td>Nested-safe inside an active parent coroutine scheduler loop.</td></tr>
      <tr><td>first, last</td><td><code>Iter</code> (random-access/contiguous)</td><td>Half-open range <code>[first, last)</code> of homogeneous async operations (ideal for queued WAL commits or QD=N batches).</td><td>Empty range (<code>first == last</code>) returns immediately in O(1).</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>void</code>. Side effects of all operations are visible upon return.</div>
  <div class="throws"><strong>Throws:</strong> Rethrows the first error raised by any child job (via C++ exception or <code>-fherbceptions</code>).</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename Function>
[[nodiscard]] inline auto invoke(Function &&function) FAST_IO_ASYNC_THROWS;
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::async</code>. Source: <a class="src" data-src="include/fast_io_freestanding_impl/async/blocking.h" data-line="200">blocking.h</a>. Offloads a synchronous callable onto the pool as an awaitable <code>task&lt;R&gt;</code>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>function</td><td><code>Function&amp;&amp;</code> (invocable)</td><td>Callable (often invoking <code>parallel_sort</code> or blocking library code) executed asynchronously on worker threads.</td><td>Captures must remain valid until the returned task completes.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>fast_io::async::task&lt;std::invoke_result_t&lt;Function&amp;&gt;&gt;</code>.</div>
  <div class="throws"><strong>Throws:</strong> Propagates any exception thrown by <code>function()</code> upon <code>co_await</code> or <code>.get()</code>.</div>
</div>
</div>

<h2 id="point-states">4. Observation Points (<span class="math">P, &lt;</span>) &amp; <code>point_state</code> Table</h2>
<p>Every async operation partitions execution into alternating synchronous and asynchronous segments: <em>Sync Issue &rarr; start(p<sub>1</sub>) &rarr; Async Segment 1 &rarr; resume &rarr; Sync Bridge &rarr; start(p<sub>2</sub>) &rarr; … &rarr; Terminal Join</em> (<a class="src" data-src="include/fast_io_core_impl/concepts/async.h" data-line="5">async.h</a>):</p>
<table>
  <thead><tr><th><code>fast_io::async::point_state</code></th><th>Meaning</th></tr></thead>
  <tbody>
    <tr><td><code>unreached</code></td><td>Point exists in the operation DAG but execution has not reached its issue point yet.</td></tr>
    <tr><td><code>submitted</code></td><td>Request enqueued into the submission ring / worker queue, awaiting kernel or thread pickup.</td></tr>
    <tr><td><code>started</code></td><td>Point execution has begun (or observable start handle fired). Predecessors are guaranteed committed.</td></tr>
    <tr><td><code>pending</code></td><td>In-flight asynchronous segment suspended waiting for completion.</td></tr>
    <tr><td><code>complete</code></td><td>Segment finished successfully; downstream dependent points may now start.</td></tr>
    <tr><td><code>unused</code></td><td>Point skipped statically or dynamically (counts toward predecessor satisfaction for downstream points).</td></tr>
    <tr><td><code>failed</code></td><td>Terminal error occurred; downstream points remain unreached/skipped and error propagates to caller.</td></tr>
    <tr><td><code>unavailable</code></td><td>Optional observation point not supported by the chosen device or backend.</td></tr>
  </tbody>
</table>

<h2 id="examples">5. Compiled &amp; Verified Examples</h2>
<script type="text/x-code" data-lang="cpp" data-title="examples/0044.async/positioned_file.cc">
#include <fast_io.h>
#include <fast_io_device.h>
#include <string_view>

int main()
{
    namespace io = fast_io::io;
    using fast_io::mnp::async;

    fast_io::native_file file{fast_io::io_temp};
    io::pprint(async(file), 0, "left", "right").get();

    char first[4], second[5];
    fast_io::async::wait_all(
        fast_io::operations::pread_all(async(file), 0, first, sizeof first),
        fast_io::operations::pread_all(async(file), 4, second, sizeof second));
    return std::string_view(first, sizeof first) != "left" ||
           std::string_view(second, sizeof second) != "right";
}
</script>

<script type="text/x-code" data-lang="cpp" data-title="examples/0044.async/sort_and_write.cc">
#include <fast_io.h>
#include <fast_io_device.h>
#include <array>
#include <cstdint>
#include <string_view>

namespace ax = fast_io::async;
namespace par = fast_io::parallel;
namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

ax::task<void> sort_and_write(par::work_stealing_pool &pool, fast_io::native_file &out,
                              std::array<std::uint_least32_t, 65536> &values)
{
    auto largest{co_await ax::invoke([&] {
        par::parallel_sort(pool, values.begin(), values.end());
        return values.back();
    })};
    co_await io::pprint(mnp::async(out), 0, largest);
}

int main()
{
    par::work_stealing_pool pool{4};
    fast_io::native_file file{fast_io::io_temp};
    std::array<std::uint_least32_t, 65536> values;
    for (std::size_t i{}; i != values.size(); ++i)
        values[i] = static_cast<std::uint_least32_t>(values.size() - i);
    sort_and_write(pool, file, values).get();
    char text[5];
    fast_io::operations::pread_all(file, 0, text, sizeof text);
    return std::string_view(text, sizeof text) != "65536" || values.front() != 1;
}
</script>
`
});
