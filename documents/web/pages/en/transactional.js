FIO.page('en', 'transactional', {
  title: 'Transactional I/O Indicators (mnp::tx::*)',
  lead: 'How fast_io composes four layers of transactional and durable storage guarantees via compile-time mnp::tx::* endpoint indicators, RAII rollback_guard cursors, hardware RWF_ATOMIC checks, and zero-pollution fast_io::operations::tx barriers.',
  badges: [
    { kind: 'info', text: 'All-or-Nothing Records' },
    { kind: 'ok', text: 'Commutative with Async & Parallel' }
  ],
  html: String.raw`
<div class="callout note"><strong>Using fast_io in an app?</strong> See the User Guide: <a href="#/tut-transactions">Transactional I/O &amp; Durability</a></div>
<h2 id="four-layer-architecture">1. Four-Layer Transactional Architecture &amp; CDP Concepts</h2>
<p>In <code>fast_io</code>, transactional and durable storage semantics are cleanly split into four orthogonal layers inside <a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="1">transactional_io.h</a> and <a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="1">transactional/impl.h</a>. High-level policy decorators live in <code>fast_io::manipulators::transactional</code> (aliased as <code>fast_io::mnp::tx</code>), capability concepts and specification types live in <code>fast_io::transactional</code> (aliased as <code>fast_io::tx</code>), and explicit storage barriers live strictly in <code>fast_io::operations::tx</code> (never polluting <code>fast_io::io</code>, as enforced in <a class="src" data-src="tests/0042.async/transactional_storage_full_matrix.cc" data-line="50">transactional_storage_full_matrix.cc</a>).</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Layer</th><th>Guarantee</th><th>CDP Concepts (<code>fast_io::tx</code>)</th><th>Primary Entry Points</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>Layer 1</strong></td>
      <td>All-or-nothing logical records (zero partial/dirty bytes on throw or overflow)</td>
      <td><code>rollbackable_output_device&lt;D&gt;</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="159">transactional_io.h</a>)</td>
      <td><code>mnp::tx::atomic_record</code>, <code>tx::rollback_guard</code>, <code>operations::tx::checkpoint</code> / <code>rollback</code></td>
    </tr>
    <tr>
      <td><strong>Layer 2</strong></td>
      <td>Torn-safe physical blocks (single indivisible hardware write)</td>
      <td><code>atomic_positioned_output_device</code>, <code>vectored_atomic_positioned_output_device</code>, <code>atomic_region_output_device</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="165">transactional_io.h</a>)</td>
      <td><code>mnp::tx::torn_safe</code>, <code>atomic_write_granularity</code>, <code>operations::tx::atomic_write_limits</code>, <code>atomic_pwrite_all_bytes</code>, <code>atomic_rwrite_all_bytes</code></td>
    </tr>
    <tr>
      <td><strong>Layer 3</strong></td>
      <td>Durability barriers &amp; PMEM cacheline persistence</td>
      <td><code>durable_sync_device</code>, <code>range_durable_device</code>, <code>persistent_memory_region</code>, <code>fused_durable_positioned_output_device</code>, <code>vectored_fused_durable_positioned_output_device</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="190">transactional_io.h</a>)</td>
      <td><code>mnp::tx::durable</code>, <code>dsync</code>, <code>fsync</code>, <code>fullfsync</code>, <code>persist</code>, <code>operations::tx::sync*</code>, <code>persist_memory</code>, <code>persist_region</code></td>
    </tr>
    <tr>
      <td><strong>Layer 4</strong></td>
      <td>CRC32C-framed Write-Ahead Log batches &amp; savepoints</td>
      <td><code>basic_write_batch&lt;Alloc&gt;</code> (satisfies both <code>stream_output_device</code> and <code>rollbackable_output_device</code>)</td>
      <td><code>tx::write_batch</code>, <code>operations::tx::*commit_batch*</code> (<a href="#/tx-batch">WAL Write Batches guide</a>)</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="tx-enums-specs">2. Vocabulary Enums, Flag Mappers &amp; Specifications</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>Type / Helper</th><th>Source</th><th>Exact Members / Values / Formula</th><th>Role</th></tr></thead>
  <tbody>
    <tr>
      <td><code>durability_mode</code></td>
      <td><a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="16">transactional_io.h</a></td>
      <td><code>none = 0</code> (volatile page cache), <code>pmem_persist = 1</code> (CPU cacheline clean + fence), <code>data_only = 2</code> (data + size metadata), <code>full_metadata = 3</code> (data + all inode metadata), <code>full_physical = 4</code> (physical media write-cache flush)</td>
      <td>Ordered durability ladder; stronger numeric value wins under <code>tx_spec::stronger_durability</code>.</td>
    </tr>
    <tr>
      <td><code>sync_op_kind</code> &amp;<br><code>durability_to_sync_op</code></td>
      <td><a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="31">transactional_io.h</a></td>
      <td><code>none = 0</code>, <code>fsync = 1</code>, <code>fdatasync = 2</code>, <code>sync_file_range = 3</code>, <code>fullfsync = 4</code></td>
      <td><code>durability_to_sync_op(dm, is_range = false)</code> maps <code>data_only</code> to <code>sync_file_range</code> (when ranged) or <code>fdatasync</code>, <code>full_metadata</code> to <code>fsync</code>, <code>full_physical</code> to <code>fullfsync</code>.</td>
    </tr>
    <tr>
      <td><code>tx_to_rwf_flags</code></td>
      <td><a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="57">transactional_io.h</a></td>
      <td><code>tx_to_rwf_flags(durability_mode dm, bool torn_safe = false) noexcept -&gt; unsigned</code></td>
      <td>Encodes Linux <code>pwritev2</code> / <code>io_uring</code> <code>rw_flags</code>: sets <code>RWF_ATOMIC</code> (<code>0x40</code>) if <code>torn_safe</code>, plus <code>RWF_DSYNC</code> (<code>0x02</code>) for <code>data_only</code> or <code>RWF_SYNC</code> (<code>0x04</code>) for <code>full_metadata</code>/<code>full_physical</code>.</td>
    </tr>
    <tr>
      <td><code>persist_isa_kind</code></td>
      <td><a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="75">transactional_io.h</a></td>
      <td><code>generic_fence = 0</code>, <code>x86_clflush = 1</code>, <code>x86_clflushopt = 2</code>, <code>x86_clwb = 3</code>, <code>arm64_dc_cvac = 4</code>, <code>arm64_dc_cvap = 5</code>, <code>arm64_dc_cvadp = 6</code>, <code>riscv_zicbom = 7</code>, <code>ppc_dcbst = 8</code></td>
      <td>Returned by <code>operations::tx::active_persist_isa()</code> via CPUID / <code>AT_HWCAP</code> / compile-time ISA detection.</td>
    </tr>
    <tr>
      <td><code>atomic_write_granularity</code></td>
      <td><a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="89">transactional_io.h</a></td>
      <td><code>size_t unit_min</code>, <code>unit_max</code>, <code>unit_max_opt</code>, <code>alignment</code>, <code>segments_max</code>; <code>bool hardware_guaranteed</code>; method <code>supports_range(uint_least64_t file_offset, size_t byte_len, uintptr_t mem_addr = 0u) const noexcept</code></td>
      <td>Populated from Linux <code>statx(STATX_WRITE_ATOMIC | STATX_DIOALIGN)</code>. <code>supports_range</code> verifies <code>hardware_guaranteed</code>, <code>unit_min &le; byte_len &le; unit_max</code>, power-of-two <code>byte_len</code>, natural alignment <code>(file_offset &amp; (byte_len - 1)) == 0</code>, and memory address alignment.</td>
    </tr>
    <tr>
      <td><code>tx_spec</code> &amp; <code>operator|</code></td>
      <td><a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="131">transactional_io.h</a></td>
      <td><code>bool atomic_record{}</code>, <code>bool torn_safe{}</code>, <code>durability_mode durability{durability_mode::none}</code>; <code>operator|(tx_spec a, tx_spec b)</code></td>
      <td>Forms an idempotent commutative monoid combining <code>a.atomic_record || b.atomic_record</code>, <code>a.torn_safe || b.torn_safe</code>, and <code>stronger_durability(a.durability, b.durability)</code>.</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="mnp-tx-indicators">3. Endpoint Indicators (<code>mnp::tx::*</code>) &amp; Commuting Type Algebra</h2>
<p>Every indicator in <code>fast_io::manipulators::transactional</code> (aliased as <code>fast_io::mnp::tx</code>) wraps any endpoint into <code>fast_io::details::basic_tx_endpoint&lt;Spec, Ep&gt;</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="232">transactional_io.h</a>). Stacking multiple <code>mnp::tx::*</code> wrappers merges their <code>tx_spec</code> via <code>Spec | InnerSpec</code>, and <code>tx_endpoint_wrap_traits</code> canonicalizes nesting order so <code>mnp::tx::*(mnp::async(ep))</code> and <code>mnp::tx::*(mnp::parallel(pool, ep))</code> produce the exact same C++ types as <code>mnp::async(mnp::tx::*(ep))</code> and <code>mnp::parallel(pool, mnp::tx::*(ep))</code> (<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="1109">transactional/impl.h</a>).</p>

<div class="api">
<script type="text/x-code" data-lang="cpp">
namespace fast_io::manipulators::transactional { // aliased as fast_io::mnp::tx

template <typename Ep>
[[nodiscard]] inline constexpr auto atomic_record(Ep &&ep) noexcept;

template <fast_io::tx::durability_mode Mode = fast_io::tx::durability_mode::none, typename Ep>
[[nodiscard]] inline constexpr auto torn_safe(Ep &&ep) noexcept;

template <fast_io::tx::durability_mode Mode, typename Ep>
[[nodiscard]] inline constexpr auto durable(Ep &&ep) noexcept;

template <typename Ep>
[[nodiscard]] inline constexpr auto dsync(Ep &&ep) noexcept;     // durability_mode::data_only

template <typename Ep>
[[nodiscard]] inline constexpr auto fsync(Ep &&ep) noexcept;     // durability_mode::full_metadata

template <typename Ep>
[[nodiscard]] inline constexpr auto fullfsync(Ep &&ep) noexcept; // durability_mode::full_physical

template <typename Ep>
[[nodiscard]] inline constexpr auto persist(Ep &&ep) noexcept;   // durability_mode::pmem_persist

}
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::manipulators::transactional</code> (aliased as <code>fast_io::mnp::tx</code>). Source: <a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="343">transactional_io.h</a>.</p>
  <table class="params">
    <thead><tr><th>Indicator / Parameter</th><th>Type / Template Arg</th><th>Meaning &amp; Produced <code>tx_spec</code></th><th>Default / Execution Dispatch Notes</th></tr></thead>
    <tbody>
      <tr><td><code>ep</code> (all 7 wrappers)</td><td><code>Ep&amp;&amp;</code></td><td>Target Stream, Positioned, or Region endpoint, or an already wrapped <code>basic_tx_endpoint</code> / <code>basic_async</code> / <code>basic_parallel_hint</code>.</td><td>Lvalues are stored by reference; rvalues are moved.</td></tr>
      <tr><td><code>atomic_record(ep)</code></td><td>—</td><td><code>tx_spec{true, false, durability_mode::none}</code>. Guarantees all-or-nothing record emission with zero partial output on throw or overflow.</td><td>Region: Tier-1 <code>consteval</code> <code>.rodata</code> zero-staging, zero-copy direct contiguous check, or 64B SSO staging. Stream: zero-copy RAII rollback on <code>rollbackable_output_device</code> or 64B SSO staging.</td></tr>
      <tr><td><code>torn_safe&lt;Mode&gt;(ep)</code></td><td><code>durability_mode Mode</code></td><td><code>tx_spec{false, true, Mode}</code>. Enforces single-syscall hardware untorn writes (Linux <code>RWF_ATOMIC</code> or aligned power-of-two contiguous memory/PMEM writes).</td><td><code>Mode</code> defaults to <code>durability_mode::none</code>. Fails deterministically if the device lacks hardware atomic support (never silently tears).</td></tr>
      <tr><td><code>durable&lt;Mode&gt;(ep)</code></td><td><code>durability_mode Mode</code></td><td><code>tx_spec{false, false, Mode}</code>. Attaches explicit persistence barrier <code>Mode</code> after writes.</td><td>No default on <code>Mode</code>; fuses <code>RWF_DSYNC</code>/<code>RWF_SYNC</code> into <code>pwritev2</code> / <code>io_uring</code> when supported.</td></tr>
      <tr><td><code>dsync(ep)</code></td><td>—</td><td><code>tx_spec{false, false, durability_mode::data_only}</code>.</td><td>Shorthand for <code>durable&lt;durability_mode::data_only&gt;(ep)</code>.</td></tr>
      <tr><td><code>fsync(ep)</code></td><td>—</td><td><code>tx_spec{false, false, durability_mode::full_metadata}</code>.</td><td>Shorthand for <code>durable&lt;durability_mode::full_metadata&gt;(ep)</code>.</td></tr>
      <tr><td><code>fullfsync(ep)</code></td><td>—</td><td><code>tx_spec{false, false, durability_mode::full_physical}</code>.</td><td>Shorthand for <code>durable&lt;durability_mode::full_physical&gt;(ep)</code>.</td></tr>
      <tr><td><code>persist(ep)</code></td><td>—</td><td><code>tx_spec{false, false, durability_mode::pmem_persist}</code>.</td><td>Issues ISA cacheline clean + persistence store fence on the written byte range.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>basic_tx_endpoint&lt;Spec, Ep&gt;</code> (or canonicalized <code>basic_async</code> / <code>basic_parallel_hint</code> wrapper holding the merged <code>tx_spec</code>). Access inner handle with <code>.get()</code>.</div>
  <div class="throws"><strong>Throws:</strong> Wrapper construction is guaranteed <code>noexcept</code>; I/O, bounds overflow, or unsupported <code>RWF_ATOMIC</code> checks throw when the I/O operation executes.</div>
</div>
</div>

<h2 id="anim-atomic-record">4. Deep Animation: <code>atomic_record</code> Zero-Dirty-Prefix &amp; Staging</h2>
<p>Step through both the direct pre-checked zero-copy path and the 64-byte SSO staging path (including 1-byte region overflow and mid-record <code>context_printable</code> throws) to see why zero target bytes are ever mutated on failure:</p>
<div class="fio-widget" data-widget="tx-anim" data-config='{"tab":"atomic_record"}'></div>

<h2 id="rollback-guard">5. RAII Cursor Protection: <code>tx::rollback_guard&lt;Dev&gt;</code></h2>
<p><code>fast_io::tx::rollback_guard&lt;Dev&gt;</code> (<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="84">transactional/impl.h</a>) protects multi-statement writes to any <code>rollbackable_output_device</code> (built-in for <code>obuffer_view</code>, <code>basic_obuffer_view_ref</code>, <code>basic_generic_dynamic_output_buffer</code>, and <code>tx::basic_write_batch</code>):</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <fast_io::tx::rollbackable_output_device Dev>
class rollback_guard
{
public:
    using checkpoint_type = std::remove_cvref_t<decltype(output_checkpoint_define(std::declval<Dev &>()))>;

    inline explicit constexpr rollback_guard(Dev &d) noexcept;
    rollback_guard(rollback_guard const &) = delete;
    rollback_guard &operator=(rollback_guard const &) = delete;

    inline constexpr void commit() noexcept;
    inline constexpr void rollback() noexcept;
    inline constexpr ~rollback_guard() noexcept;
};
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::transactional</code> (aliased as <code>fast_io::tx</code>). Source: <a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="84">transactional/impl.h</a>.</p>
  <table class="params">
    <thead><tr><th>Member / Parameter</th><th>Type</th><th>Behavior &amp; Lifetime Contract</th></tr></thead>
    <tbody>
      <tr><td><code>rollback_guard(Dev &amp;d)</code></td><td><code>Dev&amp;</code> (non-copyable RAII guard)</td><td>Stores <code>dev_ptr = addressof(d)</code> and captures <code>saved = output_checkpoint_define(d)</code> with <code>committed = false</code>. <code>d</code> must outlive the guard.</td></tr>
      <tr><td><code>.commit()</code></td><td><code>void noexcept</code></td><td>Marks <code>committed = true</code> so neither <code>~rollback_guard()</code> nor subsequent <code>.rollback()</code> reverts the cursor.</td></tr>
      <tr><td><code>.rollback()</code></td><td><code>void noexcept</code></td><td>If <code>!committed</code>, invokes <code>output_rollback_define(*dev_ptr, saved)</code> in O(1) and sets <code>committed = true</code> (safe to call explicitly before scope exit; idempotent).</td></tr>
      <tr><td><code>~rollback_guard()</code></td><td><code>noexcept</code></td><td>Automatically calls <code>output_rollback_define(*dev_ptr, saved)</code> on normal or exception scope exit whenever <code>!committed</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Constructor initializes guard; methods return <code>void</code>.</div>
  <div class="throws"><strong>Throws:</strong> All operations are unconditionally <code>noexcept</code>.</div>
</div>
</div>

<h2 id="anim-durability">6. Durability Ladder &amp; Cross-OS Persistence Semantics</h2>
<p>Select each <code>durability_mode</code> and OS target below, step through the cache hierarchy, and pull the plug to observe which storage layers survive power loss (<a class="src" data-src="include/fast_io_hosted/platforms/transactional_os.h" data-line="28">transactional_os.h</a>):</p>
<div class="fio-widget" data-widget="tx-anim" data-config='{"tab":"durability"}'></div>

<h2 id="tx-operations">7. Low-Level Storage Primitives (<code>fast_io::operations::tx</code>)</h2>
<p>All explicit barriers, checkpoint helpers, PMEM flushes, and torn-safe write primitives reside in <code>fast_io::operations::transactional</code> (aliased as <code>fast_io::operations::tx</code> and <code>fast_io::tx::operations</code>; <a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="513">transactional/impl.h</a>). Async variants for <code>mnp::async(dev)</code> are defined in <a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="5119">positioned_region.h</a>.</p>

<div class="api">
<script type="text/x-code" data-lang="cpp">
namespace fast_io::operations::tx { // fast_io::operations::transactional

// 1. Checkpoints & Hardware Atomic Limits
template <typename Dev>
    requires fast_io::tx::rollbackable_output_device<std::remove_cvref_t<Dev>>
[[nodiscard]] inline constexpr auto checkpoint(Dev &dev) noexcept;

template <typename Dev, typename Cp>
    requires fast_io::tx::rollbackable_output_device<std::remove_cvref_t<Dev>>
inline constexpr void rollback(Dev &dev, Cp cp) noexcept;

template <typename Dev>
[[nodiscard]] inline constexpr fast_io::tx::atomic_write_granularity
atomic_write_limits(Dev const &dev) noexcept;

// 2. OS Durability Barriers (also support mnp::async(dev) returning awaiter/task)
template <typename Dev>
inline void sync(Dev &&dev, fast_io::tx::durability_mode mode);

template <typename Dev> inline void sync_data(Dev &&dev);     // durability_mode::data_only
template <typename Dev> inline void sync_all(Dev &&dev);      // durability_mode::full_metadata
template <typename Dev> inline void sync_physical(Dev &&dev); // durability_mode::full_physical

template <typename Dev, fast_io::positioned_coordinate Pos>
inline void sync_range(Dev &&dev, Pos pos, std::size_t bytes,
                       fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::data_only);

template <typename Dev, typename Off, typename Anchor>
    requires(fast_io::positioned_seekdir_anchor<Off, Anchor>)
inline void sync_range(Dev &&dev, Off off, Anchor sdir, std::size_t bytes,
                       fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::data_only);

// 3. Persistent Memory (PMEM / CXL / ADR) Cacheline Primitives
inline constexpr void persist_memory(void const *ptr, std::size_t bytes) noexcept;
inline constexpr void flush_cachelines_nofence(void const *ptr, std::size_t bytes) noexcept;
inline constexpr void memory_persist_fence() noexcept;

template <typename Reg, fast_io::region_coordinate Pos>
inline constexpr void persist_region(Reg &&reg, Pos pos, std::size_t bytes);

template <typename Reg, typename Off, typename Anchor>
    requires(fast_io::region_seekdir_anchor<Off, Anchor>)
inline constexpr void persist_region(Reg &&reg, Off off, Anchor sdir, std::size_t bytes);

// 4. Torn-Safe Physical Block Writes (sync & mnp::async overloads)
template <typename Dev, fast_io::positioned_coordinate Pos>
inline void atomic_pwrite_all_bytes(
    Dev &&dev, Pos pos, std::byte const *first, std::byte const *last,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none);

template <typename Dev, typename Off, typename Anchor>
    requires(fast_io::positioned_seekdir_anchor<Off, Anchor>)
inline void atomic_pwrite_all_bytes(
    Dev &&dev, Off off, Anchor sdir, std::byte const *first, std::byte const *last,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none);

template <typename Dev, fast_io::positioned_coordinate Pos>
inline void atomic_pwrite_all_bytes(
    Dev &&dev, Pos pos, void const *src, std::size_t bytes,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none);

template <typename Dev, typename Off, typename Anchor>
    requires(fast_io::positioned_seekdir_anchor<Off, Anchor>)
inline void atomic_pwrite_all_bytes(
    Dev &&dev, Off off, Anchor sdir, void const *src, std::size_t bytes,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none);

template <typename Dev, fast_io::positioned_coordinate Pos>
inline void scatter_atomic_pwrite_all_bytes(
    Dev &&dev, Pos pos, fast_io::io_scatter_t const *scs, std::size_t n,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none);

template <typename Dev, typename Off, typename Anchor>
    requires(fast_io::positioned_seekdir_anchor<Off, Anchor>)
inline void scatter_atomic_pwrite_all_bytes(
    Dev &&dev, Off off, Anchor sdir, fast_io::io_scatter_t const *scs, std::size_t n,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none);

template <typename Reg, fast_io::region_coordinate Pos>
inline void atomic_rwrite_all_bytes(
    Reg &&reg, Pos pos, std::byte const *first, std::byte const *last,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none);

template <typename Reg, typename Off, typename Anchor>
    requires(fast_io::region_seekdir_anchor<Off, Anchor>)
inline void atomic_rwrite_all_bytes(
    Reg &&reg, Off off, Anchor sdir, std::byte const *first, std::byte const *last,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none);

template <typename Reg, fast_io::region_coordinate Pos>
inline void atomic_rwrite_all_bytes(
    Reg &&reg, Pos pos, void const *src, std::size_t bytes,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none);

template <typename Reg, typename Off, typename Anchor>
    requires(fast_io::region_seekdir_anchor<Off, Anchor>)
inline void atomic_rwrite_all_bytes(
    Reg &&reg, Off off, Anchor sdir, void const *src, std::size_t bytes,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none);

}
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::operations::tx</code> (alias of <code>fast_io::operations::transactional</code> / <code>fast_io::tx::operations</code>). Sources: <a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="521">transactional/impl.h</a>, <a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="5119">positioned_region.h</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>dev</td><td><code>Dev&amp;&amp;</code> / <code>Dev const&amp;</code></td><td>Target file, observer, buffer, or <code>mnp::async(dev)</code> wrapper. For <code>sync</code>, user-space <code>obuf_file</code> buffers are flushed automatically before the kernel barrier.</td><td>If <code>dev</code> wraps <code>mnp::async</code>, <code>sync*</code> and <code>atomic_*write_all_bytes</code> dispatch onto <code>io_uring</code> / worker pool and return an awaitable/<code>task&lt;void&gt;</code>.</td></tr>
      <tr><td>cp</td><td><code>Cp</code> (from <code>checkpoint(dev)</code>)</td><td>Saved cursor or offset checkpoint passed to <code>rollback(dev, cp)</code>.</td><td>Restores cursor in O(1).</td></tr>
      <tr><td>reg</td><td><code>Reg&amp;&amp;</code> (<code>persistent_memory_region</code> / <code>region_byte_output_device</code>)</td><td>Target region (e.g., <code>oregion_view</code>, <code>byte_oregion_view</code>, <code>file_oregion</code>).</td><td><code>persist_region</code> &amp; <code>atomic_rwrite_all_bytes</code> validate <code>[offset, offset + bytes)</code> bounds first.</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> or <code>(Off, seekdir/Anchor)</code></td><td>Target coordinate for ranged sync, PMEM flush, or untorn block write: supports integers, <code>mnp::fpos</code>, <code>mnp::beg</code>/<code>cur</code>/<code>end</code> on <code>P</code> (<code>beg</code>/<code>end</code> only on <code>R</code>).</td><td>Resolved byte start must be naturally aligned to write length on contiguous regions and hardware <code>RWF_ATOMIC</code> files.</td></tr>
      <tr><td>first, last / src, bytes</td><td><code>std::byte const*</code> / <code>void const*</code>, <code>size_t</code></td><td>Source byte span to write indivisibly.</td><td>Contiguous regions require non-zero power-of-two length; zero-length atomic write rejects with <code>EINVAL</code>.</td></tr>
      <tr><td>scs, n</td><td><code>io_scatter_t const*</code>, <code>size_t</code></td><td>Vectored gather array passed to <code>pwritev2(..., RWF_ATOMIC)</code>.</td><td>Must satisfy <code>segments_max</code> and total alignment constraints.</td></tr>
      <tr><td>ptr, bytes</td><td><code>void const*</code>, <code>size_t</code></td><td>Virtual address range to flush via <code>CLWB</code>/<code>CLFLUSHOPT</code>/<code>CLFLUSH</code>, ARM64 <code>DC CVAP</code>/<code>CVAC</code>, RISC-V <code>cbo.clean</code>, or PPC64 <code>dcbst</code>.</td><td><code>flush_cachelines_nofence</code> omits the trailing store fence so multiple ranges can be pipelined before one <code>memory_persist_fence()</code>.</td></tr>
      <tr><td>mode</td><td><code>durability_mode</code></td><td>Persistence barrier strength applied atomically or immediately after the write.</td><td>Defaults to <code>durability_mode::none</code> on writes; <code>data_only</code> on <code>sync_range</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>checkpoint</code> returns device checkpoint token; <code>atomic_write_limits</code> returns <code>atomic_write_granularity</code>; barrier and write functions return <code>void</code> synchronously or an awaitable/<code>task&lt;void&gt;</code> when <code>mnp::async</code> is passed.</div>
  <div class="throws"><strong>Throws:</strong> <code>checkpoint</code>, <code>rollback</code>, <code>atomic_write_limits</code>, <code>persist_memory</code>, <code>flush_cachelines_nofence</code>, and <code>memory_persist_fence</code> are <code>noexcept</code>. Bounds violations throw region invalid/overflow; unsupported OS/device barriers or torn-safe violations throw POSIX/Win32/NT errors.</div>
</div>
</div>

<h2 id="verified-examples">8. Compiled &amp; Verified C++26 Example</h2>
<p>The program below verifies <code>mnp::tx::atomic_record</code> overflow safety, <code>tx::rollback_guard</code> O(1) cursor restoration, <code>atomic_write_granularity::supports_range</code>, <code>atomic_rwrite_all_bytes</code> with <code>pmem_persist</code>, <code>mnp::tx::dsync</code>, <code>sync_range</code>/<code>sync_data</code>/<code>sync_all</code>, <code>tx_to_rwf_flags</code>, and <code>active_persist_isa</code> under GCC 15.2:</p>
<script type="text/x-code" data-lang="cpp" data-title="transactional_overview.cc">
#include <fast_io.h>
#include <fast_io_device.h>
#include <array>
#include <cstddef>
#include <cstring>
#include <string_view>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace tx = fast_io::tx;
namespace tx_ops = fast_io::operations::tx;

int main()
{
    // 1. atomic_record on oregion_view: overflow throws BEFORE mutating any byte
    char arena[16];
    std::memset(arena, '#', sizeof(arena));
    fast_io::oregion_view reg{arena, sizeof(arena)};
    bool ovf_caught{};
    try
    {
        (void)io::rprint(mnp::tx::atomic_record(reg), 0u, "0123456789ABCDEF_"); // 17B > 16B
    }
    catch (...)
    {
        ovf_caught = true;
    }
    bool untouched = std::string_view{arena, sizeof(arena)} == "################";
    auto const reg_end = io::rprint(mnp::tx::atomic_record(reg), 0u, "TX=", 2026);

    // 2. rollback_guard on obuffer_view: automatic O(1) cursor rollback on scope exit
    char obuf[32]{};
    fast_io::obuffer_view obv{obuf, obuf + sizeof(obuf)};
    io::print(obv, "HDR|");
    {
        tx::rollback_guard guard{obv};
        io::print(obv, "UNCOMMITTED");
    } // guard not committed -> rolls back cursor to 4
    auto const after_rb = obv.size();
    {
        tx::rollback_guard guard{obv};
        io::print(obv, "SEQ=42");
        guard.commit();
    }

    // 3. atomic_write_granularity + atomic_rwrite_all_bytes + durability helpers
    tx::atomic_write_granularity const lim{4096u, 65536u, 16384u, 4096u, 16u, true};
    bool ok_8k = lim.supports_range(8192u, 8192u);
    bool bad_straddle = lim.supports_range(4096u, 8192u);

    alignas(64) std::byte pmem[128]{};
    std::memset(pmem, 0x11, sizeof(pmem));
    fast_io::byte_oregion_view breg{pmem, sizeof(pmem)};
    alignas(64) std::byte blk64[64];
    std::memset(blk64, 0x7B, sizeof(blk64));
    tx_ops::atomic_rwrite_all_bytes(breg, 64u, blk64, sizeof(blk64), tx::durability_mode::pmem_persist);

    fast_io::native_file tmp{fast_io::io_temp};
    auto const p_end = io::pprint(mnp::tx::dsync(tmp), 0, "DURABLE_REC\n");
    tx_ops::sync_range(tmp, 0, static_cast<std::size_t>(p_end), tx::durability_mode::data_only);
    tx_ops::sync_data(tmp);
    tx_ops::sync_all(tmp);

    auto const rwf = tx::tx_to_rwf_flags(tx::durability_mode::data_only, true);
    auto const isa = static_cast<unsigned>(tx_ops::active_persist_isa());

    io::println("ovf_caught=", mnp::boolalpha(ovf_caught),
                " untouched=", mnp::boolalpha(untouched),
                " reg=", mnp::strvw(arena, arena + reg_end),
                " after_rb=", after_rb,
                " obv=", mnp::strvw(obv.begin(), obv.curr_ptr),
                " ok_8k=", mnp::boolalpha(ok_8k),
                " bad_straddle=", mnp::boolalpha(bad_straddle),
                " pmem64=0x", mnp::hex(static_cast<unsigned>(pmem[64])),
                " pprint_end=", p_end,
                " rwf_flags=0x", mnp::hex(rwf),
                " persist_isa=", isa);
    return 0;
}
</script>
<script type="text/x-code" data-lang="text" data-title="Observed Output (g++ -std=c++26 -O2 -I include -pthread)">
ovf_caught=true untouched=true reg=TX=2026 after_rb=4 obv=HDR|SEQ=42 ok_8k=true bad_straddle=false pmem64=0x7b pprint_end=12 rwf_flags=0x42 persist_isa=3
</script>
`
});
