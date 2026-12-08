FIO.page('en', 'tx-batch', {
  title: 'WAL Write Batches, Savepoints & Persistence',
  lead: 'Layer 4 of fast_io transactional storage: stack-resident basic_write_batch frames with 12-byte masked Castagnoli CRC32C headers, O(1) savepoints, vectored zero-copy group commits, and multi-ISA hardware acceleration.',
  badges: [
    { kind: 'info', text: '12B LE WAL Frame + Masked CRC32C' },
    { kind: 'ok', text: 'Zero-Copy Group Commit' }
  ],
  html: String.raw`
<div class="callout note"><strong>Using fast_io in an app?</strong> See the User Guide: <a href="#/tut-transactions">Transactional I/O &amp; Durability</a></div>
<h2 id="wal-frame-layout">1. WAL Frame Wire Layout &amp; Binary Record Encoding</h2>
<p><code>fast_io::tx::basic_write_batch&lt;Allocator&gt;</code> (aliased by default as <code>fast_io::tx::write_batch</code> using <code>fast_io::native_global_allocator</code>) provides a freestanding, zero-malloc-on-small-batches (<code>inline_capacity = 512</code> bytes) Write-Ahead Log frame builder (<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="157">transactional/impl.h</a>).</p>
<p>Each sealed batch produces one contiguous little-endian wire frame whose 12-byte header checksums both <code>rec_count</code> and all appended payload bytes using masked Castagnoli CRC32C (<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="129">transactional/impl.h</a>, <a class="src" data-src="include/fast_io_core_impl/operations/transactional/isa_persist_crc32c.h" data-line="307">isa_persist_crc32c.h</a>):</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Byte Range</th><th>Field</th><th>Endianness / Size</th><th>Exact Encoding &amp; Invariant</th></tr></thead>
  <tbody>
    <tr>
      <td><code>[0..4)</code></td>
      <td>Masked CRC32C</td>
      <td><code>uint32_t</code> LE (4 B)</td>
      <td><code>mask_crc32c(crc32c(bytes[8..end)))</code>, where <code>mask_crc32c(c) = ((c &gt;&gt; 15u) | (c &lt;&lt; 17u)) + 0xa282ead8u</code> (LevelDB/RocksDB masking avoids trivial all-zero or self-canceling CRC patterns inside nested frames).</td>
    </tr>
    <tr>
      <td><code>[4..8)</code></td>
      <td><code>payload_size</code></td>
      <td><code>uint32_t</code> LE (4 B)</td>
      <td>Equals <code>frame_size() - 12</code>. Checked against total frame length by <code>verify_frame</code> before computing CRC32C.</td>
    </tr>
    <tr>
      <td><code>[8..12)</code></td>
      <td><code>rec_count</code></td>
      <td><code>uint32_t</code> LE (4 B)</td>
      <td>Logical record count. Covered directly by the CRC32C span <code>bytes[8..end)</code>, so even a 1-bit header flip in byte 8 fails verification.</td>
    </tr>
    <tr>
      <td><code>[12..N)</code></td>
      <td>Records</td>
      <td>Variable</td>
      <td>Binary Put record: <code>[tag=1 (1B)][klen (LE32)][vlen (LE32)][key (klen B)][val (vlen B)]</code>.<br>Binary Erase tombstone: <code>[tag=0 (1B)][klen (LE32)][key (klen B)]</code>.<br>Custom formatted records appended via <code>io::print(wb, ...)</code> or <code>io::print(mnp::tx::atomic_record(wb), ...)</code> + <code>wb.add_record()</code>.</td>
    </tr>
  </tbody>
</table>
</div>
<p>Because <code>basic_write_batch</code> implements both <code>stream_output_device</code> (via <code>basic_write_batch_ref&lt;Alloc&gt;</code>, immediate <code>obuffer</code> protocol) and <code>rollbackable_output_device</code> (mapping <code>output_checkpoint_define</code> to <code>savepoint()</code> and <code>output_rollback_define</code> to <code>rollback_to(sp)</code>), wrapping <code>wb</code> in <code>mnp::tx::atomic_record(wb)</code> automatically rolls back any mid-format throw without touching committed records.</p>

<h2 id="interactive-wal">2. Interactive WAL Frame Inspector &amp; Bit-Flip CRC32C Verifier</h2>
<p>Append <code>put</code> and <code>erase</code> records, capture a <code>savepoint()</code> and roll back, call <code>seal()</code> or <code>pcommit_batch</code>, and click any byte (including byte 8 inside <code>rec_count</code> or the payload tail) to flip a single bit and observe <code>verify_batch_frame()</code> detect the corruption:</p>
<div class="fio-widget" data-widget="tx-anim" data-config='{"tab":"wal"}'></div>

<h2 id="write-batch-api">3. <code>basic_write_batch</code> &amp; <code>write_batch_savepoint</code> API Reference</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
namespace fast_io::transactional { // fast_io::tx

struct write_batch_savepoint
{
    std::size_t byte_offset{};
    std::uint_least32_t record_count{};
    friend inline constexpr bool operator==(write_batch_savepoint, write_batch_savepoint) noexcept = default;
};

template <typename Allocator = fast_io::native_global_allocator>
class basic_write_batch
{
public:
    using char_type = char;
    using output_char_type = char;
    using allocator_type = Allocator;
    static inline constexpr std::size_t header_bytes{12u};
    static inline constexpr std::size_t inline_capacity{512u};

    inline constexpr basic_write_batch() noexcept;
    basic_write_batch(basic_write_batch const &) = delete;
    basic_write_batch &operator=(basic_write_batch const &) = delete;
    basic_write_batch(basic_write_batch &&) noexcept = default;
    basic_write_batch &operator=(basic_write_batch &&) noexcept = default;

    inline constexpr void put_raw(char const *key_ptr, std::size_t key_len,
                                  char const *val_ptr, std::size_t val_len) noexcept;
    template <typename K, typename V>
    inline constexpr void put(K const &key, V const &val) noexcept;
    template <std::size_t NK, std::size_t NV>
    inline constexpr void put(char const (&key)[NK], char const (&val)[NV]) noexcept;

    inline constexpr void erase_raw(char const *key_ptr, std::size_t key_len) noexcept;
    template <typename K>
    inline constexpr void erase(K const &key) noexcept;
    template <std::size_t NK>
    inline constexpr void erase(char const (&key)[NK]) noexcept;

    [[nodiscard]] inline constexpr write_batch_savepoint savepoint() const noexcept;
    inline constexpr void rollback_to(write_batch_savepoint sp) noexcept;
    inline constexpr void clear() noexcept;
    inline constexpr void rollback() noexcept;
    inline constexpr void mark_dirty() noexcept;
    inline constexpr void add_record(std::uint_least32_t n = 1u) noexcept;

    [[nodiscard]] inline constexpr std::uint_least32_t record_count() const noexcept;
    [[nodiscard]] inline constexpr std::size_t payload_size() const noexcept;
    [[nodiscard]] inline constexpr std::size_t frame_size() const noexcept;
    [[nodiscard]] inline constexpr bool empty() const noexcept;

    inline constexpr std::uint_least32_t seal() noexcept;
    [[nodiscard]] inline constexpr char const *frame_data() noexcept;
    [[nodiscard]] inline std::byte const *frame_bytes() noexcept;
    [[nodiscard]] static inline constexpr bool verify_frame(std::byte const *first, std::size_t len) noexcept;
};

using write_batch = basic_write_batch<fast_io::native_global_allocator>;

}
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::transactional</code> (aliased as <code>fast_io::tx</code>). Sources: <a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="122">transactional_io.h</a>, <a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="158">transactional/impl.h</a>.</p>
  <table class="params">
    <thead><tr><th>Method / Parameter</th><th>Type</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>put_raw(key_ptr, key_len, val_ptr, val_len)</code></td><td><code>char const*</code>, <code>size_t</code></td><td>Appends binary Put record <code>[1][klen LE32][vlen LE32][key][val]</code> and increments <code>rec_count</code>.</td><td>Fast path writes directly into inline 512B buffer; marks <code>sealed = false</code>.</td></tr>
      <tr><td><code>put(key, val)</code></td><td>Range with <code>.data(), .size()</code> or <code>char const (&amp;)[N]</code></td><td>Forwards key/value bytes to <code>put_raw</code>.</td><td>String literal overload strips trailing NUL terminator automatically.</td></tr>
      <tr><td><code>erase_raw(key_ptr, key_len)</code> / <code>erase(key)</code></td><td><code>char const*</code>, <code>size_t</code> / range or literal</td><td>Appends binary Delete tombstone <code>[0][klen LE32][key]</code> and increments <code>rec_count</code>.</td><td>Strips trailing NUL on string literals; marks dirty.</td></tr>
      <tr><td><code>savepoint()</code> / <code>rollback_to(sp)</code></td><td><code>write_batch_savepoint</code></td><td>Captures <code>{byte_offset, record_count}</code> in O(1); <code>rollback_to(sp)</code> restores buffer pointer and count in O(1) whenever <code>sp.byte_offset &lt;= current_offset</code>.</td><td>Automatically powers <code>mnp::tx::atomic_record(wb)</code> and <code>tx::rollback_guard{wb}</code>.</td></tr>
      <tr><td><code>clear()</code> / <code>rollback()</code></td><td><code>void</code></td><td>Resets cursor to byte 12 (zeroed header) and <code>rec_count = 0</code> in O(1) while retaining allocated capacity for reuse.</td><td><code>rollback()</code> delegates directly to <code>clear()</code>.</td></tr>
      <tr><td><code>add_record(n = 1u)</code> / <code>mark_dirty()</code></td><td><code>uint_least32_t n</code></td><td>Manually increments <code>rec_count</code> by <code>n</code> after streaming custom formatted records via <code>io::print(wb, ...)</code>; <code>mark_dirty()</code> invalidates cached seal.</td><td>Streaming via <code>obuffer_curr</code> automatically calls <code>mark_dirty()</code>.</td></tr>
      <tr><td><code>record_count()</code>, <code>payload_size()</code>, <code>frame_size()</code>, <code>empty()</code></td><td>Accessors</td><td>Returns <code>rec_count</code>, <code>total - 12</code> payload bytes, total <code>12 + payload</code> bytes, and <code>payload_size() == 0 &amp;&amp; rec_count == 0</code>.</td><td><code>frame_size()</code> is always <code>&ge; 12</code>.</td></tr>
      <tr><td><code>seal()</code>, <code>frame_data()</code>, <code>frame_bytes()</code></td><td>Finalizers</td><td><code>seal()</code> writes LE32 <code>psize</code> + <code>rec_count</code>, computes <code>crc32c(bytes[8..end))</code>, stores <code>mask_crc32c(crc)</code> at <code>[0..4)</code>, and sets <code>sealed = true</code>. <code>frame_data()</code>/<code>frame_bytes()</code> auto-seal if dirty.</td><td>Constexpr-compatible (<code>seal()</code> and <code>frame_data()</code> run in <code>consteval</code>).</td></tr>
      <tr><td><code>verify_frame(first, len)</code></td><td><code>std::byte const*</code>, <code>size_t</code></td><td>Checks <code>first != nullptr &amp;&amp; len &ge; 12</code>, verifies <code>psize == len - 12</code>, and checks <code>unmask_crc32c(hdr_crc) == crc32c(first + 8, 4 + psize)</code>.</td><td>Static member matching <code>operations::tx::verify_batch_frame</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>seal()</code> returns masked <code>uint_least32_t</code> CRC; <code>frame_data()</code> returns <code>char const*</code>; <code>frame_bytes()</code> returns <code>std::byte const*</code>; <code>verify_frame</code> returns <code>bool</code>.</div>
  <div class="throws"><strong>Throws:</strong> All <code>basic_write_batch</code> methods are unconditionally <code>noexcept</code>.</div>
</div>
</div>

<h2 id="commit-operations">4. WAL Commit &amp; Group-Commit Operations (<code>fast_io::operations::tx</code>)</h2>
<p>Batch commit functions live in <code>fast_io::operations::tx</code> (<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="877">transactional/impl.h</a>) with matching asynchronous <code>mnp::async</code> overloads in <a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="5315">positioned_region.h</a>:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
namespace fast_io::operations::tx {

template <typename Alloc, typename OutS>
inline std::size_t commit_batch(
    fast_io::tx::basic_write_batch<Alloc> &batch, OutS &&out_s,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none);

template <typename Alloc, typename OutP, fast_io::positioned_coordinate Pos>
inline fast_io::intfpos_t pcommit_batch(
    fast_io::tx::basic_write_batch<Alloc> &batch, OutP &&out_p, Pos pos,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none,
    bool require_torn_safe = false);

template <typename Alloc, typename OutP, typename Off, typename Anchor>
    requires(fast_io::positioned_seekdir_anchor<Off, Anchor>)
inline fast_io::intfpos_t pcommit_batch(
    fast_io::tx::basic_write_batch<Alloc> &batch, OutP &&out_p, Off off, Anchor sdir,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none,
    bool require_torn_safe = false);

template <std::contiguous_iterator BatchIter, typename OutP, fast_io::positioned_coordinate Pos>
inline fast_io::intfpos_t pcommit_batches(
    BatchIter first, BatchIter last, OutP &&out_p, Pos pos,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::data_only,
    bool require_torn_safe = false);

template <std::contiguous_iterator BatchIter, typename OutP, typename Off, typename Anchor>
    requires(fast_io::positioned_seekdir_anchor<Off, Anchor>)
inline fast_io::intfpos_t pcommit_batches(
    BatchIter first, BatchIter last, OutP &&out_p, Off off, Anchor sdir,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::data_only,
    bool require_torn_safe = false);

template <typename Alloc, typename OutR, fast_io::region_coordinate Pos>
inline std::size_t rcommit_batch(
    fast_io::tx::basic_write_batch<Alloc> &batch, OutR &&out_r, Pos pos,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none,
    bool require_torn_safe = false);

template <typename Alloc, typename OutR, typename Off, typename Anchor>
    requires(fast_io::region_seekdir_anchor<Off, Anchor>)
inline std::size_t rcommit_batch(
    fast_io::tx::basic_write_batch<Alloc> &batch, OutR &&out_r, Off off, Anchor sdir,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none,
    bool require_torn_safe = false);

template <std::contiguous_iterator BatchIter, typename OutR, fast_io::region_coordinate Pos>
inline std::size_t rcommit_batches(
    BatchIter first, BatchIter last, OutR &&out_r, Pos pos,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none,
    bool require_torn_safe = false);

template <std::contiguous_iterator BatchIter, typename OutR, typename Off, typename Anchor>
    requires(fast_io::region_seekdir_anchor<Off, Anchor>)
inline std::size_t rcommit_batches(
    BatchIter first, BatchIter last, OutR &&out_r, Off off, Anchor sdir,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none,
    bool require_torn_safe = false);

[[nodiscard]] inline constexpr bool verify_batch_frame(std::byte const *first, std::size_t len) noexcept;

}
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::operations::tx</code>. Sources: <a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="880">transactional/impl.h</a>, <a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="5315">positioned_region.h</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>batch</td><td><code>basic_write_batch&lt;Alloc&gt;&amp;</code></td><td>Batch to seal (automatically via <code>frame_bytes()</code>) and write in a single contiguous frame.</td><td>Non-const ref so dirty batches seal automatically before I/O.</td></tr>
      <tr><td>first, last</td><td><code>BatchIter</code> (<code>std::contiguous_iterator</code>)</td><td>Half-open contiguous range of batches gathered via stack-resident 64-entry <code>write_batch_scatter_span</code> into one vectored <code>pwritev2</code> / <code>IORING_OP_WRITEV</code> call.</td><td>Empty range still runs <code>sync</code> if <code>mode != none</code>; 1 batch delegates to single-batch path.</td></tr>
      <tr><td>out_s / out_p / out_r</td><td><code>OutS</code> (S) / <code>OutP</code> (P) / <code>OutR</code> (R), or <code>mnp::async(...)</code></td><td>Target device or region. <code>pcommit_batch</code> fuses <code>RWF_DSYNC</code>/<code>RWF_SYNC</code>/<code>RWF_ATOMIC</code> into 1 syscall (<code>IORING_OP_WRITE</code> when async).</td><td><code>rcommit_batch*</code> checks total region bounds BEFORE mutating any target byte.</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> or <code>(Off, seekdir/Anchor)</code></td><td>Starting coordinate for the first frame: integer/<code>mnp::fpos</code>/<code>mnp::beg</code>/<code>cur</code>/<code>end</code> on <code>P</code>, or non-cur <code>Pos</code> / <code>(off, sdir)</code> on <code>R</code>.</td><td>Negative resolved coordinates or <code>seek_cur</code> / positive <code>seek_end</code> on <code>R</code> fail pre-write.</td></tr>
      <tr><td>mode</td><td><code>durability_mode</code></td><td>Persistence barrier applied atomically (via <code>RWF_*</code>) or immediately after write.</td><td>Defaults to <code>data_only</code> in <code>pcommit_batches</code>; defaults to <code>none</code> in <code>commit_batch</code>, <code>pcommit_batch</code>, <code>rcommit_batch</code>, and <code>rcommit_batches</code>.</td></tr>
      <tr><td>require_torn_safe</td><td><code>bool</code></td><td>Requires hardware/kernel <code>RWF_ATOMIC</code> (or aligned power-of-two region / <code>file_region</code> atomic write).</td><td>Defaults to <code>false</code>. Throws deterministically if unsupported.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>commit_batch</code> returns frame bytes written (<code>size_t</code>); <code>pcommit_batch*</code> returns next file offset (<code>offset + total_bytes</code> as <code>intfpos_t</code>); <code>rcommit_batch*</code> returns next region offset (<code>size_t</code>). Passing <code>mnp::async(...)</code> returns an awaitable or <code>task&lt;...&gt;</code>; <code>verify_batch_frame</code> returns <code>bool</code>.</div>
  <div class="throws"><strong>Throws:</strong> <code>verify_batch_frame</code> is <code>noexcept</code>. Commit functions throw on negative offset, region overflow (before mutating bytes), unsupported <code>require_torn_safe</code>, or OS I/O error.</div>
</div>
</div>

<h2 id="isa-crc32c-persist">5. Multi-ISA Hardware Castagnoli CRC32C &amp; PMEM Persistence</h2>
<p>Inside <a class="src" data-src="include/fast_io_core_impl/operations/transactional/isa_persist_crc32c.h" data-line="1">isa_persist_crc32c.h</a> and <a class="src" data-src="include/fast_io_core_impl/intrinsics/crc32.h" data-line="234">crc32.h</a>, Castagnoli CRC32C (polynomial <code>0x1edc6f41</code>, reflected <code>0x82f63b78</code>) and PMEM cacheline flushes dispatch automatically at compile time and runtime across architectures:</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Subsystem</th><th>Target ISA / Path</th><th>Hardware Dispatch &amp; Kernel Strategy</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>CRC32C</strong></td>
      <td><code>if consteval</code></td>
      <td>Compile-time 256-entry lookup table <code>crc32c_tb</code> (verified in <code>consteval</code> tests: <code>crc32c("123456789", 9) == 0xE3069283u</code>).</td>
    </tr>
    <tr>
      <td><strong>CRC32C</strong></td>
      <td>x86 / x86_64 (<a class="src" data-src="include/fast_io_core_impl/intrinsics/crc32.h" data-line="457">crc32.h</a>)</td>
      <td>Runtime CPUID + XCR0 probing selects: <strong>VPCLMULQDQ + AVX2</strong> (256-bit 4-lane 128B carryless folding for <code>len &ge; 256</code>) &rarr; <strong>PCLMULQDQ</strong> (128-bit 4-lane 64B folding) &rarr; <strong>SSE4.2</strong> 3-way ILP <code>CRC32Q</code> (192B stripes merged via compact 512B nibble shift matrix <code>crc32_nibble_shift_matrix</code>, then 8/4/2/1B tail) &rarr; scalar table.</td>
    </tr>
    <tr>
      <td><strong>CRC32C</strong></td>
      <td>AArch64 (<a class="src" data-src="include/fast_io_core_impl/intrinsics/crc32.h" data-line="709">crc32.h</a>)</td>
      <td><code>__ARM_FEATURE_CRC32</code> or Linux <code>getauxval(AT_HWCAP)</code> bit 7 dispatches to 3-way ILP <code>CRC32CX</code>/<code>CRC32CW</code>/<code>CRC32CB</code> (768B and 192B parallel stripes + 8/4/1B tail).</td>
    </tr>
    <tr>
      <td><strong>PMEM Flush</strong></td>
      <td>x86 / ARM64 / RV64 / PPC64 (<a class="src" data-src="include/fast_io_core_impl/operations/transactional/isa_persist_crc32c.h" data-line="169">isa_persist_crc32c.h</a>)</td>
      <td>x86 CPUID leaf 7 selects <code>CLWB</code> (EBX bit 24) &gt; <code>CLFLUSHOPT</code> (bit 23) &gt; <code>CLFLUSH</code> + <code>SFENCE</code>; ARM64 reads <code>CTR_EL0</code> line size and <code>AT_HWCAP</code> bit 16 for <code>DC CVAP</code> &gt; <code>DC CVAC</code> + <code>DSB ISH</code>; RISC-V <code>Zicbom</code> emits <code>cbo.clean</code> + <code>fence rw, rw</code>; PPC64 emits <code>dcbst</code> (128B line) + <code>sync</code>.</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="verified-examples">6. Compiled &amp; Verified C++26 Example</h2>
<p>The program below builds a batch with <code>put</code>, <code>erase</code>, <code>savepoint</code>/<code>rollback_to</code>, transactional formatted append via <code>mnp::tx::atomic_record(wb)</code>, <code>pcommit_batch</code>, 1-bit header corruption testing on byte 8 (<code>rec_count</code>), and async vectored <code>pcommit_batches</code>, compiled and executed with GCC 15.2:</p>
<script type="text/x-code" data-lang="cpp" data-title="tx_batch_wal.cc">
#include <fast_io.h>
#include <fast_io_device.h>
#include <cstddef>
#include <vector>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace tx = fast_io::tx;
namespace tx_ops = fast_io::operations::tx;

int main()
{
    tx::write_batch wb{};
    wb.put("user:1001", "Alice");
    auto const sp = wb.savepoint();
    wb.put("user:temp", "discard_me");
    wb.erase("user:0999");
    auto const before_rb_cnt = wb.record_count();
    wb.rollback_to(sp);

    io::print(mnp::tx::atomic_record(wb), "|META=", 99);
    wb.add_record();
    auto const sealed_crc = wb.seal();

    fast_io::native_file wal{fast_io::io_temp};
    auto const next_off = tx_ops::pcommit_batch(wb, wal, 0, tx::durability_mode::data_only);

    std::vector<std::byte> disk(wb.frame_size());
    fast_io::operations::pread_all_bytes(wal, 0, disk.data(), disk.size());
    bool ok_initial = tx_ops::verify_batch_frame(disk.data(), disk.size());

    // Flip 1 bit in record_count header byte 8 (covered by CRC32C)
    disk[8] ^= std::byte{0x01};
    bool ok_corrupt_hdr = tx_ops::verify_batch_frame(disk.data(), disk.size());
    disk[8] ^= std::byte{0x01};

    // Async vectored group commit of 2 batches
    tx::write_batch grp[2];
    grp[0].put("kA", "valA");
    grp[1].erase("kB");
    auto const grp_end = tx_ops::pcommit_batches(
        grp, grp + 2, mnp::async(wal), next_off, tx::durability_mode::data_only).get();

    io::println("before_rb_cnt=", before_rb_cnt,
                " final_cnt=", wb.record_count(),
                " payload_bytes=", wb.payload_size(),
                " frame_bytes=", wb.frame_size(),
                " masked_crc=0x", mnp::hex(sealed_crc),
                " next_off=", next_off,
                " verify_ok=", ok_initial,
                " verify_after_bitflip=", ok_corrupt_hdr,
                " grp_end=", grp_end);
    return 0;
}
</script>
<script type="text/x-code" data-lang="text" data-title="Observed Output (g++ -std=c++26 -O2 -I include -pthread)">
before_rb_cnt=3 final_cnt=2 payload_bytes=31 frame_bytes=43 masked_crc=0xc37dd6f5 next_off=43 verify_ok=1 verify_after_bitflip=0 grp_end=89
</script>
`
});
