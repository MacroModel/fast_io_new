FIO.page('en', 'composition', {
  title: 'Combining Async, Parallel & Transactional Indicators',
  lead: 'How fast_io composes mnp::async, mnp::parallel*, and mnp::tx::* orthogonally over any Stream, Positioned, or Region device—normalizing nested wrappers into one canonical execution plan.',
  badges: [
    { kind: 'accent', text: 'async × parallel × tx' },
    { kind: 'info', text: 'Canonical Normalization' },
    { kind: 'ok', text: 'Zero Semantic Conflict' }
  ],
  html: String.raw`
<div class="callout note"><strong>Using fast_io in an app?</strong> See the User Guide: <a href="#/tut-combining">Combining Async, Parallel &amp; Tx</a></div>
<h2 id="overview">1. Orthogonal Execution Axes Over SRP Endpoints</h2>
<p>In <code>fast_io</code>, an I/O endpoint (Stream, Positioned, or Region) specifies <em>where</em> bytes go, while indicator wrappers in <code>fast_io::mnp</code> independently configure three orthogonal execution axes:</p>
<ul>
  <li><strong>Temporal axis (<code>mnp::async</code>)</strong>: lifts blocking completion into a lazily executed coroutine task whose observation points satisfy a causal partial order <code>(P, &lt;)</code> (<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2106">operations.h</a>).</li>
  <li><strong>Concurrency axis (<code>mnp::parallel*</code>)</strong>: attaches a scheduler (such as <code>work_stealing_pool</code>) and partitioner/grain policy to parallelize formatting, transcoding, reduction, or independent offset shards (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="1958">parallel_io.h</a>).</li>
  <li><strong>Safety &amp; Durability axis (<code>mnp::tx::*</code>)</strong>: merges <code>tx_spec</code> flags for pre-write overflow rejection (<code>atomic_record</code>), hardware/sector framing (<code>torn_safe</code>), and commit flush barriers (<code>dsync</code>, <code>fsync</code>, <code>fullfsync</code>, <code>persist</code>) (<a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="232">transactional_io.h</a>).</li>
</ul>

<h2 id="combo-region-anim">2. Live Animation: Bounded Region + Parallel + Async + Atomic Record</h2>
<p>Watch the full 6-stage pipeline when writing formatted items into a bounded <code>oregion_view</code> guarded by <code>mnp::tx::atomic_record</code>, scheduled across worker threads, and awaited via <code>mnp::async</code>. Toggle indicators, permute wrapping order, or inject a capacity overflow to verify zero partial writes:</p>
<div class="fio-widget" data-widget="combo-anim" data-config='{"mode":"region","async":true,"parallel":true,"tx":true}'></div>

<h2 id="commutativity">3. Wrapper Commutativity &amp; Canonical Form</h2>
<p>Inside the unified operation dispatcher, any nested wrapper stack is unpacked into a canonical hierarchy regardless of the source nesting order:</p>
<div class="callout info">
  <div class="callout-title">Canonical Execution Hierarchy</div>
  <code>basic_async&lt;point_selection&lt;...&gt;, basic_parallel_hint&lt;Scheduler, basic_tx_endpoint&lt;tx_spec{...}, Device&gt;&gt;&gt;</code>
</div>
<p>Specifically, multiple <code>mnp::tx::*</code> decorators collapse eagerly at construction time via bitwise <code>tx_spec::operator|</code>, so permuting inner transactional wrappers yields the exact same C++ wrapper type (verifiable with <code>static_assert(std::same_as&lt;...&gt;)</code>). Across distinct axes (<code>async</code>, <code>parallel</code>, <code>tx</code>), outer wrapper types reflect the call syntax, while normalization inside <code>io::rprint</code> / <code>io::pprint</code> produces identical runtime behavior, byte output, and overflow semantics.</p>

<h2 id="combo-positioned-anim">4. Live Animation: Positioned File Async + Durability</h2>
<p>When persisting WAL batches or log records to a disk file (Positioned <code>P</code> model) without multi-threaded shard formatting, combine <code>mnp::async</code> with <code>mnp::tx::dsync</code> (and optional parallel workers on another stage):</p>
<div class="fio-widget" data-widget="combo-anim" data-config='{"mode":"positioned","async":true,"parallel":false,"tx":true}'></div>

<h2 id="api-reference">5. Indicator Signatures &amp; Complete Parameter Reference</h2>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <auto... Indices, typename T>
[[nodiscard]] inline constexpr auto mnp::async(T &&value);
</script>
<div class="api-body">
  <p>Lifts an endpoint (already wrapped or bare) into a coroutine-awaitable operation targeting observation points <code>Indices...</code>. Source: <a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2106">operations.h</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>Indices...</td><td><code>auto...</code> (non-type template args)</td><td>Selects which observation points to surface as start handles in <code>point_selection&lt;Indices...&gt;</code>.</td><td>Empty pack targets all default observation points.</td></tr>
      <tr><td>value</td><td><code>T&amp;&amp;</code> (<code>capturable</code>)</td><td>Endpoint (including <code>basic_parallel_hint</code> / <code>basic_tx_endpoint</code>) or operand. Lvalues are referenced; rvalues are moved.</td><td>Do not wrap the same axis twice.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>basic_async&lt;point_selection&lt;Indices...&gt;, T&gt;</code>.</div>
  <div class="throws"><strong>Throws:</strong> Construction propagates move of <code>value</code> only; I/O errors surface on <code>co_await</code> or <code>.get()</code>.</div>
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
  <p>Attaches thread-pool execution hints for shard computation, prefix-sum offset planning, and concurrent region formatting (<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="1958">parallel_io.h</a>).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>Sched&amp;</code> (<code>fast_io::parallel::scheduler</code>)</td><td>Scheduler instance (e.g., <code>work_stealing_pool</code>) providing worker threads and stealing deques.</td><td>Must outlive asynchronous operation completion when paired with <code>mnp::async</code>.</td></tr>
      <tr><td>part</td><td><code>Partitioner&amp;</code> (<code>affinity_partitioner</code>)</td><td>Reusable cache/NUMA locality vector storing prior shard-to-worker assignments across calls.</td><td>Required for <code>parallel_affinity</code> only.</td></tr>
      <tr><td>ep</td><td><code>Ep&amp;&amp;</code></td><td>Underlying endpoint or already-wrapped <code>basic_tx_endpoint</code> / <code>basic_async</code> adapter.</td><td>Perfect-forwarded into <code>basic_parallel_hint</code>.</td></tr>
      <tr><td>chunk_size</td><td><code>::std::size_t</code></td><td>Optional minimum items/bytes per task grain to amortize scheduling overhead.</td><td><code>0u</code> enables adaptive work-stealing splitting.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>basic_parallel_hint&lt;Sched*, Ep&gt;</code> (or affinity policy wrapper).</div>
  <div class="throws"><strong>Throws:</strong> <code>noexcept</code> on wrapper creation; worker exceptions propagate when joined/awaited.</div>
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
  <p>Applies transactional bounds checking (<code>atomic_record</code>) and durability barriers (<code>dsync</code> = <code>data_only</code>, <code>fsync</code> = <code>full_metadata</code>, <code>fullfsync</code> = <code>full_physical</code>, <code>persist</code> = <code>pmem_persist</code>). Source: <a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="344">transactional_io.h</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>Mode</td><td><code>fast_io::tx::durability_mode</code></td><td>Template enum for <code>durable&lt;Mode&gt;</code>: <code>none</code>, <code>data_only</code>, <code>full_metadata</code>, <code>full_physical</code>, <code>pmem_persist</code>.</td><td><code>dsync</code> fixes <code>data_only</code>.</td></tr>
      <tr><td>ep</td><td><code>Ep&amp;&amp;</code></td><td>Endpoint or nested indicator wrapper. If already a <code>basic_tx_endpoint</code>, merges specs via <code>tx_spec::operator|</code> instead of nesting.</td><td>Order-invariant across all <code>mnp::tx::*</code> wrappers.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>basic_tx_endpoint&lt;Spec, UnwrappedEp&gt;</code>.</div>
  <div class="throws"><strong>Throws:</strong> <code>noexcept</code> to construct; overflowing atomic records throw before writing any byte.</div>
</div>
</div>

<h2 id="decision-matrix">6. Decision Matrix: Which Order &amp; Combination to Choose</h2>
<table>
  <thead><tr><th>Workload</th><th>Model</th><th>Recommended Composition</th><th>Why</th></tr></thead>
  <tbody>
    <tr><td>Parallel batch serialization into shared RAM / mmap buffer</td><td>Region (<code>R</code>)</td><td><code>mnp::async(mnp::parallel(pool, mnp::tx::atomic_record(reg)))</code></td><td>Zero-cursor lockless offset sharding, all-or-nothing overflow guard, suspendable wait.</td></tr>
    <tr><td>WAL frame append / database redo log flush</td><td>Positioned (<code>P</code>)</td><td><code>tx_ops::pcommit_batch(wb, pf, off, durability_mode::data_only)</code> or <code>mnp::async(mnp::tx::dsync(pf))</code></td><td>Single explicit offset, CRC32C-masked header, data durability without unnecessary metadata flushes.</td></tr>
    <tr><td>Mixed-order generic template helper</td><td>Any <code>P</code> / <code>R</code></td><td>Any permutation of <code>async</code>, <code>parallel</code>, <code>tx</code></td><td>Dispatch normalizes before execution; pick whichever outermost wrapper clarifies caller intent.</td></tr>
    <tr><td>Tiny single-scalar print</td><td>Stream (<code>S</code>)</td><td>Bare <code>io::print(obf, val)</code> (no indicators)</td><td>Zero coroutine frame or pool dispatch overhead on the fast path.</td></tr>
  </tbody>
</table>

<h2 id="verified-combo">7. Compiled &amp; Verified Three-Axis Program (Region + Parallel + Async + WAL)</h2>
<p>The standalone C++26 program below verifies three properties on HEAD <code>8eb2fcdc</code>: (1) inner <code>mnp::tx::*</code> wrappers collapse to an identical type under <code>static_assert(std::same_as&lt;...&gt;)</code>; (2) permuting <code>async</code> / <code>parallel</code> / <code>tx::atomic_record</code> wrappers on <code>io::rprint</code> yields identical bytes and all-or-nothing overflow preservation; and (3) combining <code>par::parallel_reduce</code>, asynchronous <code>mnp::tx::dsync</code> positioned printing, and CRC32C-sealed <code>tx::write_batch</code> WAL commit passes verification end to end.</p>
<script type="text/x-code" data-lang="cpp" data-title="Verified three-axis composition + WAL batch commit (C++26)">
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

    // Inner tx indicators merge into one canonical tx_spec type regardless of order
    auto t1 = mnp::tx::dsync(mnp::tx::atomic_record(reg));
    auto t2 = mnp::tx::atomic_record(mnp::tx::dsync(reg));
    static_assert(std::same_as<decltype(t1), decltype(t2)>, "tx_spec collapses identically");

    // Any permutation of async / parallel / tx yields identical output at dispatch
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

    // Atomic overflow aborts with zero bytes modified
    bool overflow_caught = false;
    alignas(16) char small_buf[8]{'#','#','#','#','#','#','#','#'};
    fast_io::oregion_view small_reg{small_buf, sizeof(small_buf)};
    try
    {
        io::rprint(mnp::async(mnp::parallel(pool, mnp::tx::atomic_record(small_reg))), 0u, "[10]", "[20]", "[30]").get();
    }
    catch (...) { overflow_caught = true; }
    io::println("overflow_caught=", overflow_caught, " untouched=", std::string_view(small_buf, sizeof(small_buf)));

    // Parallel reduce + async dsync pprint + CRC32C WAL write_batch commit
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
<script type="text/x-code" data-lang="sh" data-title="Observed stdout (g++ 15.2 -std=c++26 -O2)">
same_tx_type=1
o1=[10][20][30][40] bytes=16
o2=[10][20][30][40] bytes=16
o3=[10][20][30][40] bytes=16
overflow_caught=1 untouched=########
pend=16 wal_len=53 rec=2 crc_ok=1 byte_sum=1130
</script>
`
});
