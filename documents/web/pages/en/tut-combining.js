FIO.page('en', 'tut-combining', {
  title: 'Combining Async, Parallel & Tx',
  lead: 'Stack mnp::async, mnp::parallel(pool, ...), and mnp::tx::* in any wrapper order on a file or region, and connect parallel computation with durable WAL commits.',
  badges: [
    { text: 'User Guide', kind: 'info' },
    { text: 'async × parallel × tx', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="stacking">1. Stack Wrappers in Any Order</h2>
<p>In <code>fast_io</code>, execution timing (<code>mnp::async</code>), multi-core worker pools (<code>mnp::parallel</code>), and record/durability safety (<code>mnp::tx::*</code>) are independent axes. You do not need to memorize a special wrapper order:</p>
<ul>
  <li><code>mnp::async(mnp::parallel(pool, mnp::tx::atomic_record(reg)))</code></li>
  <li><code>mnp::tx::atomic_record(mnp::parallel(pool, mnp::async(reg)))</code></li>
  <li><code>mnp::parallel(pool, mnp::async(mnp::tx::atomic_record(reg)))</code></li>
</ul>
<p>All three expressions run with the exact same semantics: workers format items concurrently, check bounds before mutating target bytes, and return an awaitable task handle that resolves with <code>.get()</code> or <code>co_await</code>. Multiple inner transactional flags (such as <code>mnp::tx::dsync</code> and <code>mnp::tx::atomic_record</code>) also combine cleanly in either order.</p>

<h2 id="interactive-demo">2. Interactive Three-Axis Pipeline Demo</h2>
<p>Toggle <code>mnp::async</code>, <code>mnp::parallel(pool)</code>, and <code>mnp::tx</code> below, rotate wrapper nesting order, or inject an overflow failure to watch all stages react together:</p>
<div class="fio-widget" data-widget="combo-anim" data-config='{"mode":"region","async":true,"parallel":true,"tx":true}'></div>

<h2 id="parameters">3. Choosing &amp; Parameterizing Combined Calls</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Region pipeline: parallel + async + all-or-nothing overflow guard
auto bytes_out = fast_io::io::rprint(
	fast_io::mnp::async(fast_io::mnp::parallel(pool, fast_io::mnp::tx::atomic_record(reg))),
	0u, "[10]", "[20]", "[30]", "[40]").get();

// Positioned file pipeline: async + data-only crash durability
auto file_end = fast_io::io::pprint(
	fast_io::mnp::async(fast_io::mnp::tx::dsync(file)),
	0, std::string_view{buf, bytes_out}).get();
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter / Wrapper</th><th>Type</th><th>What to Pass</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>pool</code></td><td><code>fast_io::parallel::work_stealing_pool&amp;</code></td><td>Thread pool instance passed to <code>mnp::parallel(pool, ...)</code>.</td><td>Keep <code>pool</code> alive until <code>.get()</code> or <code>co_await</code> completes.</td></tr>
      <tr><td><code>reg</code> / <code>file</code></td><td><code>oregion_view</code>, <code>native_file</code>, etc.</td><td>Target region (for <code>rprint</code>) or positioned file (for <code>pprint</code>).</td><td>Do not wrap the same axis twice (e.g. avoid nesting two <code>mnp::async</code> calls on one target).</td></tr>
      <tr><td><code>offset</code></td><td><code>std::size_t</code> (R) / <code>intfpos_t</code> (P) or anchor</td><td>Target start position. <code>rprint</code> accepts <code>beg(&ge; 0)</code> and <code>end(&le; 0)</code>; <code>pprint</code> also accepts <code>cur(n)</code>.</td><td><code>cur</code> is rejected at compile time on regions.</td></tr>
      <tr><td><code>mode</code> (in <code>pcommit_batch</code>)</td><td><code>fast_io::tx::durability_mode</code></td><td>Durability level for WAL commits (e.g. <code>durability_mode::data_only</code>).</td><td>Defaults to <code>none</code> on <code>pcommit_batch</code> / <code>rcommit_batch</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Return value:</strong> Because <code>mnp::async</code> is present in the stack, <code>io::rprint</code> returns <code>task&lt;std::size_t&gt;</code> and <code>io::pprint</code> returns <code>task&lt;intfpos_t&gt;</code>; calling <code>.get()</code> resolves the byte offset written.</div>
</div>
</div>

<h2 id="recipes">4. Practical Combinations by Workload</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>Task</th><th>Recommended Wrapper Stack</th><th>Why It Works Well</th></tr></thead>
  <tbody>
    <tr><td>Format large records into RAM safely without blocking caller</td><td><code>mnp::async(mnp::parallel(pool, mnp::tx::atomic_record(reg)))</code></td><td>Parallel formatting across cores, zero partial bytes on overflow, async completion handle.</td></tr>
    <tr><td>Write durable log entry at explicit file offset</td><td><code>mnp::async(mnp::tx::dsync(file))</code></td><td>Fuses data flush with async positioned write without disturbing the stream cursor.</td></tr>
    <tr><td>Compute aggregate checksum then seal WAL frame</td><td><code>parallel_reduce</code> &rarr; <code>tx::write_batch</code> &rarr; <code>pcommit_batch</code></td><td>Separates CPU reduction from atomic CRC32C WAL framing and verification.</td></tr>
    <tr><td>Single tiny value to console</td><td>Plain <code>io::println(val)</code></td><td>Avoid thread pool and coroutine overhead when formatting a couple of scalars.</td></tr>
  </tbody>
</table>
</div>

<h2 id="verified-example">5. Full Worked Pipeline Example (C++26)</h2>
<p>The program below verifies wrapper order independence, overflow rollback, and a complete three-stage workflow: parallel formatting &rarr; <code>parallel_reduce</code> byte checksum &rarr; durable async positioned write &rarr; CRC32C-sealed <code>write_batch</code> WAL commit and frame verification. Compiled and run with <code>g++ -std=c++26 -O2 -I include -pthread</code>:</p>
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

	// 1. Any wrapper order produces the same bytes and atomic overflow protection
	alignas(16) char buf1[64]{};
	alignas(16) char buf2[64]{};
	fast_io::oregion_view reg1{buf1, sizeof(buf1)};
	fast_io::oregion_view reg2{buf2, sizeof(buf2)};

	auto n1 = io::rprint(mnp::async(mnp::parallel(pool, mnp::tx::atomic_record(reg1))),
						 0u, "[10]", "[20]", "[30]", "[40]").get();
	auto n2 = io::rprint(mnp::tx::atomic_record(mnp::parallel(pool, mnp::async(reg2))),
						 0u, "[10]", "[20]", "[30]", "[40]").get();

	// 2. Overflow rolls back cleanly (zero bytes dirtied)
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

	// 3. Three-stage pipeline:
	//    Stage A: parallel_reduce computes checksum over formatted record bytes
	auto byte_sum = par::parallel_reduce(
		pool, par::blocked_range<std::size_t>{0u, n1, 4u}, std::uint_least64_t{0},
		[&](std::size_t b, std::size_t e, std::uint_least64_t acc) noexcept {
			for (std::size_t i{b}; i != e; ++i)
				acc += static_cast<unsigned char>(buf1[i]);
			return acc;
		},
		std::plus<>{});

	//    Stage B: durable async positioned write to a file
	fast_io::native_file wal{fast_io::io_temp};
	auto pend = io::pprint(mnp::async(mnp::tx::dsync(wal)), 0, std::string_view{buf1, n1}).get();

	//    Stage C: CRC32C-sealed WAL batch commit + verification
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
<script type="text/x-code" data-lang="text" data-title="Observed output (g++ -std=c++26 -O2 -pthread)">
n1=16 eq=1 ovf=1 tiny=######## sum=1130 pend=16 wal_len=58 rec=2 crc_ok=1
</script>

<div class="callout note">
  <p class="callout-title">Want to know how it works?</p>
  <p>Read <a href="#/composition">Orthogonal Composition &amp; Fallback Lattice</a> in the Developer Docs to see how <code>fast_io</code> canonicalizes nested wrappers and guarantees identical behavior across wrapper permutations.</p>
</div>
`
});
