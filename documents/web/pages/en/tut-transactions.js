FIO.page('en', 'tut-transactions', {
  title: 'Transactional I/O & Durability',
  lead: 'Prevent half-written records, enforce hardware torn-safe blocks and crash durability barriers, roll back buffered writes automatically, and commit CRC32C-verified WAL batches.',
  badges: [
    { text: 'User Guide', kind: 'info' },
    { text: 'mnp::tx::*', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="four-guarantees">1. Four Protection Levels You Can Opt Into</h2>
<p><code>fast_io</code> puts all transactional wrappers under <code>fast_io::mnp::tx::*</code> and low-level commit/barrier helpers under <code>fast_io::tx::*</code> and <code>fast_io::operations::tx::*</code>. Pick only the guarantees your task needs:</p>
<ol>
  <li><strong>All-or-nothing logical records (<code>mnp::tx::atomic_record</code>):</strong> Rejects overflowing writes or failed formatters <em>before</em> changing any byte of the target buffer or region.</li>
  <li><strong>Untorn physical writes (<code>mnp::tx::torn_safe</code> / <code>atomic_*write_all_bytes</code>):</strong> Issues single indivisible hardware/kernel writes (such as Linux <code>RWF_ATOMIC</code>) or naturally aligned power-of-two memory writes—and fails cleanly instead of silently splitting a block.</li>
  <li><strong>Crash durability (<code>mnp::tx::dsync</code> / <code>fsync</code> / <code>fullfsync</code> / <code>persist</code>):</strong> Flushes file data, file metadata, physical disk caches, or persistent-memory CPU cachelines.</li>
  <li><strong>WAL batches (<code>tx::write_batch</code>):</strong> Builds CRC32C-checksummed binary/text write batches with <code>savepoint()</code> / <code>rollback_to()</code> and commits them cleanly with <code>pcommit_batch</code> or <code>rcommit_batch</code>.</li>
</ol>

<h2 id="interactive-demo">2. Interactive Atomic Record &amp; Durability Walkthrough</h2>
<p>Trigger an overflow inside <code>mnp::tx::atomic_record(reg)</code> below to see why zero target bytes are dirtied on failure, then switch tabs to explore durability levels and WAL CRC32C frames:</p>
<div class="fio-widget" data-widget="tx-anim" data-config='{"tab":"atomic_record"}'></div>

<h2 id="indicators-and-guards">3. Record Protection, Rollback Guards &amp; Durability</h2>

<h3 id="api-tx-wrappers">3.1 Endpoint Wrappers (<code>mnp::tx::*</code>) &amp; <code>tx::rollback_guard</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
namespace mnp = fast_io::mnp;
namespace tx = fast_io::tx;
namespace tx_ops = fast_io::operations::tx;

// 1. All-or-nothing region or stream record:
auto n = fast_io::io::rprint(mnp::tx::atomic_record(reg), 0u, "TX=", 2026);

// 2. Durability wrappers on files or regions:
auto p1 = fast_io::io::pprint(mnp::tx::dsync(file), mnp::beg(0), "REC1\n");
auto p2 = fast_io::io::pprint(mnp::tx::fsync(file), mnp::end(0), "REC2\n");
auto p3 = fast_io::io::pprint(mnp::tx::fullfsync(file), 0, "FULL");
auto p4 = fast_io::io::rprint(mnp::tx::persist(pmem_reg), 0u, "PMEM");
auto p5 = fast_io::io::pprint(mnp::tx::torn_safe(file), 0, blk4096);

// 3. RAII rollback guard & manual checkpoint/rollback:
{
	tx::rollback_guard guard{obuf_vw};
	fast_io::io::print(obuf_vw, "HDR=", 1);
	guard.commit(); // Omit or throw before commit() -> cursor rolls back automatically
}
auto cp = tx_ops::checkpoint(obuf_vw);
tx_ops::rollback(obuf_vw, cp);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter / Wrapper</th><th>Type</th><th>What to Pass</th><th>Behavior / Notes</th></tr></thead>
    <tbody>
      <tr><td><code>ep</code></td><td>File, region, buffer view, or wrapped endpoint</td><td>Target endpoint wrapped by <code>atomic_record</code>, <code>torn_safe</code>, <code>dsync</code>, <code>fsync</code>, <code>fullfsync</code>, <code>persist</code>, or <code>durable&lt;Mode&gt;</code>.</td><td>Stack multiple <code>mnp::tx::*</code> wrappers in any order; stronger durability wins automatically.</td></tr>
      <tr><td><code>Mode</code></td><td><code>tx::durability_mode</code></td><td>Template argument for <code>mnp::tx::durable&lt;Mode&gt;(ep)</code> or <code>torn_safe&lt;Mode&gt;(ep)</code>: <code>none</code>, <code>pmem_persist</code>, <code>data_only</code>, <code>full_metadata</code>, <code>full_physical</code>.</td><td><code>dsync</code> = <code>data_only</code>, <code>fsync</code> = <code>full_metadata</code>, <code>fullfsync</code> = <code>full_physical</code>, <code>persist</code> = <code>pmem_persist</code>.</td></tr>
      <tr><td><code>dev</code> (<code>rollback_guard</code> / <code>checkpoint</code> / <code>rollback</code>)</td><td>Rollback-capable output view or <code>tx::write_batch</code></td><td>Target passed to <code>tx::rollback_guard{dev}</code>, <code>tx_ops::checkpoint(dev)</code>, or <code>tx_ops::rollback(dev, cp)</code>.</td><td>Supported on <code>obuffer_view</code>, dynamic buffers, and <code>tx::write_batch</code>. Keep <code>dev</code> alive longer than <code>guard</code>.</td></tr>
      <tr><td><code>cp</code></td><td>Checkpoint token</td><td>Value previously returned by <code>tx_ops::checkpoint(dev)</code>.</td><td>Restores the write cursor in O(1).</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Return value:</strong> Wrapper helpers return a wrapped endpoint usable with <code>io::print</code>, <code>io::pprint</code>, <code>io::rprint</code>, and <code>io::*transmit*</code>. <code>rollback_guard::commit()</code> and <code>rollback()</code> return <code>void</code>.</div>
  <div class="throws"><strong>Errors:</strong> Overflowing <code>atomic_record</code> on a bounded region throws <code>fast_io::error</code> before mutating any byte; unsupported <code>torn_safe</code> devices throw instead of tearing.</div>
</div>
</div>

<h3 id="api-tx-barriers">3.2 Explicit Durability Barriers &amp; Untorn Block Primitives</h3>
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
    <thead><tr><th>Parameter</th><th>Type</th><th>What to Pass</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>dev</code> / <code>reg</code></td><td>File, buffer, or region</td><td>Target device or persistent-memory region.</td><td>Both accept <code>mnp::async(dev)</code> for asynchronous execution.</td></tr>
      <tr><td><code>pos</code> / <code>off, anchor</code></td><td><code>intfpos_t</code>, <code>fpos</code>, or <code>mnp::beg</code>/<code>cur</code>/<code>end</code></td><td><code>sync_range</code> &amp; <code>atomic_pwrite_all_bytes</code> follow Positioned rules (<code>beg &ge; 0</code>, <code>cur</code> without moving stream cursor, <code>end</code>). <code>persist_region</code> &amp; <code>atomic_rwrite_all_bytes</code> follow Region rules (<code>beg &ge; 0</code>, <code>end &le; 0</code>; <code>cur</code> rejected).</td><td>On contiguous memory regions, <code>atomic_rwrite_all_bytes</code> checks that <code>bytes</code> is a non-zero power of two and <code>offset</code> is a multiple of <code>bytes</code>.</td></tr>
      <tr><td><code>src, bytes</code> (or <code>first, last</code>)</td><td><code>void const*</code>, <code>std::size_t</code></td><td>Input byte span to write indivisibly.</td><td>Checked against region bounds before touching destination bytes.</td></tr>
      <tr><td><code>mode</code></td><td><code>tx::durability_mode</code></td><td>Optional persistence barrier strength after or fused with the write.</td><td>Defaults to <code>data_only</code> on <code>sync_range</code> and <code>none</code> on atomic writes.</td></tr>
    </tbody>
  </table>
</div>
</div>

<h2 id="wal-batches">4. Building &amp; Committing WAL Batches (<code>tx::write_batch</code>)</h2>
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
    <thead><tr><th>Function / Parameter</th><th>Type</th><th>What to Pass</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>wb.put(key, val)</code> / <code>put_raw</code></td><td>String literals, matching <code>.data()/size()</code> ranges, or raw pointers</td><td>Appends a key-value Put record and increments <code>record_count()</code>.</td><td>When mixing a string literal key with a <code>std::string_view</code> value, wrap the literal in <code>std::string_view</code> too, or call <code>put_raw(kp, kl, vp, vl)</code>.</td></tr>
      <tr><td><code>wb.erase(key)</code> / <code>erase_raw</code></td><td>Literal, range, or pointer + length</td><td>Appends a Delete tombstone record.</td><td>Also supports streaming formatted records via <code>io::print(wb, ...)</code> followed by <code>wb.add_record()</code>.</td></tr>
      <tr><td><code>sp</code> (<code>savepoint()</code> / <code>rollback_to(sp)</code>)</td><td><code>tx::write_batch_savepoint</code></td><td>O(1) snapshot of batch byte offset and record count.</td><td><code>wb.clear()</code> resets the whole batch while keeping buffer capacity.</td></tr>
      <tr><td><code>pcommit_batch</code> / <code>pcommit_batches</code></td><td><code>wb</code> (or <code>first, last</code>), <code>out_p</code>, P anchor, <code>mode</code>, <code>require_torn_safe</code></td><td>Seals the 12-byte Castagnoli CRC32C header and writes to a positioned device at <code>pos</code> or <code>(off, anchor)</code>.</td><td>Supports <code>mnp::beg</code>, <code>mnp::cur</code>, <code>mnp::end</code>, and <code>seek_beg</code>/<code>seek_cur</code>/<code>seek_end</code>. Returns next file offset.</td></tr>
      <tr><td><code>rcommit_batch</code> / <code>rcommit_batches</code></td><td><code>wb</code> (or <code>first, last</code>), <code>out_r</code>, R anchor, <code>mode</code>, <code>require_torn_safe</code></td><td>Seals and writes into a bounded region at <code>beg &ge; 0</code> or <code>end &le; 0</code> (rejects <code>cur</code> and overflow before modifying bytes).</td><td>Returns next region offset (<code>std::size_t</code>).</td></tr>
      <tr><td><code>verify_batch_frame(first, len)</code></td><td><code>std::byte const*</code>, <code>std::size_t</code></td><td>Checks frame header length and masked CRC32C across both header record count and payload.</td><td>Returns <code>true</code> if intact, <code>false</code> on any truncation or bit flip.</td></tr>
    </tbody>
  </table>
</div>
</div>

<h2 id="verified-example">5. Complete Compiled Example</h2>
<p>Compiled and executed with <code>g++ -std=c++26 -O2 -I include -pthread</code>:</p>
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
	// 1. atomic_record: zero partial bytes on region overflow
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

	// 2. rollback_guard + explicit checkpoint / rollback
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

	// 3. torn_safe + persist on aligned contiguous memory region
	alignas(64) std::byte pmem[128]{};
	fast_io::byte_oregion_view breg{pmem, sizeof(pmem)};
	alignas(64) std::byte blk64[64];
	std::memset(blk64, 0x5A, sizeof(blk64));
	tx_ops::atomic_rwrite_all_bytes(breg, 64u, blk64, sizeof(blk64), tx::durability_mode::pmem_persist);
	tx_ops::persist_region(breg, mnp::end(-64), 64u);

	// 4. dsync + sync_range on a file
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
<script type="text/x-code" data-lang="text" data-title="Observed output (g++ -std=c++26 -O2 -pthread)">
ovf=1 arena=TX=2026######### reg_end=7 obv=HDR|OK=1 pmem64=0x5a p1=5 cnt=2 fsz=48 next_p=53 next_r=64 ok=1 corrupt=0
</script>

<h2 id="pitfalls">6. Common Pitfalls</h2>
<ul>
  <li><strong>Mixing string literal and <code>std::string_view</code> in <code>wb.put</code>:</strong> Write <code>wb.put(std::string_view{"k"}, sv)</code> or <code>wb.put_raw(...)</code> instead of mixing a literal with a <code>string_view</code>.</li>
  <li><strong>Positive <code>mnp::end(+n)</code> on regions:</strong> Passing a runtime positive <code>mnp::end(+n)</code> to <code>rcommit_batch</code> or <code>atomic_rwrite_all_bytes</code> throws <code>fast_io::error (Invalid argument)</code>; compile-time positive constants fail at compile time.</li>
</ul>

<div class="callout note">
  <p class="callout-title">Want to know how it works?</p>
  <p>See <a href="#/transactional">Tx Concepts: Atomic Write, CRC32C &amp; Persist</a> and <a href="#/tx-batch">WAL Batch State Machine &amp; Recovery</a> in the Developer Docs for hardware <code>RWF_ATOMIC</code> checks, ISA cacheline flushing, and WAL wire framing.</p>
</div>
`
});
