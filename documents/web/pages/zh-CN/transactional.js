FIO.page('zh-CN', 'transactional', {
  title: '事务性 I/O 指示器 (mnp::tx::*)',
  lead: 'fast_io 如何通过编译期 mnp::tx::* 端点指示器、RAII rollback_guard 游标保护、硬件 RWF_ATOMIC 粒度检查及零污染 fast_io::operations::tx 持久化原语组合四层事务与持久性保证。',
  badges: [
    { kind: 'info', text: '全有或全无记录' },
    { kind: 'ok', text: '与异步 / 并行可交换' }
  ],
  html: String.raw`
<div class="callout note"><strong>在业务代码中使用 fast_io？</strong>请先查阅用户指南：<a href="#/tut-transactions">事务性 I/O 与持久化</a></div>
<h2 id="four-layer-architecture">1. 四层事务存储架构与 CDP 概念体系</h2>
<p>在 <code>fast_io</code> 中，事务性与持久化存储语义在 <a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="1">transactional_io.h</a> 与 <a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="1">transactional/impl.h</a> 中被清晰划分为四个正交层次。高层策略装饰器位于 <code>fast_io::manipulators::transactional</code>（别名 <code>fast_io::mnp::tx</code>），能力概念与规格类型位于 <code>fast_io::transactional</code>（别名 <code>fast_io::tx</code>），显式刷盘与屏障原语严格置于 <code>fast_io::operations::tx</code>（绝不污染 <code>fast_io::io</code>，参见 <a class="src" data-src="tests/0042.async/transactional_storage_full_matrix.cc" data-line="50">transactional_storage_full_matrix.cc</a>）：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>层次</th><th>语义保证</th><th>CDP 概念（<code>fast_io::tx</code>）</th><th>主要入口</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>Layer 1</strong></td>
      <td>逻辑记录全有或全无（溢出或异常时目标零脏前缀）</td>
      <td><code>rollbackable_output_device&lt;D&gt;</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="159">transactional_io.h</a>）</td>
      <td><code>mnp::tx::atomic_record</code>、<code>tx::rollback_guard</code>、<code>operations::tx::checkpoint</code> / <code>rollback</code></td>
    </tr>
    <tr>
      <td><strong>Layer 2</strong></td>
      <td>防撕裂物理块写（单次不可分割硬件写入）</td>
      <td><code>atomic_positioned_output_device</code>、<code>vectored_atomic_positioned_output_device</code>、<code>atomic_region_output_device</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="165">transactional_io.h</a>）</td>
      <td><code>mnp::tx::torn_safe</code>、<code>atomic_write_granularity</code>、<code>operations::tx::atomic_write_limits</code>、<code>atomic_pwrite_all_bytes</code>、<code>atomic_rwrite_all_bytes</code></td>
    </tr>
    <tr>
      <td><strong>Layer 3</strong></td>
      <td>持久化屏障与 PMEM 缓存行落盘</td>
      <td><code>durable_sync_device</code>、<code>range_durable_device</code>、<code>persistent_memory_region</code>、<code>fused_durable_positioned_output_device</code>、<code>vectored_fused_durable_positioned_output_device</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="190">transactional_io.h</a>）</td>
      <td><code>mnp::tx::durable</code>、<code>dsync</code>、<code>fsync</code>、<code>fullfsync</code>、<code>persist</code>、<code>operations::tx::sync*</code>、<code>persist_memory</code>、<code>persist_region</code></td>
    </tr>
    <tr>
      <td><strong>Layer 4</strong></td>
      <td>CRC32C 帧校验 WAL 批提交与保存点</td>
      <td><code>basic_write_batch&lt;Alloc&gt;</code>（同时满足 <code>stream_output_device</code> 与 <code>rollbackable_output_device</code>）</td>
      <td><code>tx::write_batch</code>、<code>operations::tx::*commit_batch*</code>（见 <a href="#/tx-batch">WAL 批提交专题</a>）</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="tx-enums-specs">2. 枚举、标志映射与规格组合器</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>类型 / 工具函数</th><th>源码位置</th><th>成员 / 取值 / 公式</th><th>作用说明</th></tr></thead>
  <tbody>
    <tr>
      <td><code>durability_mode</code></td>
      <td><a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="16">transactional_io.h</a></td>
      <td><code>none = 0</code>（易失页缓存）、<code>pmem_persist = 1</code>（CPU 缓存行刷出+栅栏）、<code>data_only = 2</code>（数据+大小元数据）、<code>full_metadata = 3</code>（数据+全部 inode 元数据）、<code>full_physical = 4</code>（物理介质写缓存刷盘）</td>
      <td>严格单调持久性阶梯；<code>tx_spec::stronger_durability</code> 取数值更大者。</td>
    </tr>
    <tr>
      <td><code>sync_op_kind</code> 与<br><code>durability_to_sync_op</code></td>
      <td><a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="31">transactional_io.h</a></td>
      <td><code>none = 0</code>、<code>fsync = 1</code>、<code>fdatasync = 2</code>、<code>sync_file_range = 3</code>、<code>fullfsync = 4</code></td>
      <td><code>durability_to_sync_op(dm, is_range = false)</code> 将 <code>data_only</code> 映射为 <code>sync_file_range</code>（区间同步）或 <code>fdatasync</code>，<code>full_metadata</code> 映射为 <code>fsync</code>，<code>full_physical</code> 映射为 <code>fullfsync</code>。</td>
    </tr>
    <tr>
      <td><code>tx_to_rwf_flags</code></td>
      <td><a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="57">transactional_io.h</a></td>
      <td><code>tx_to_rwf_flags(durability_mode dm, bool torn_safe = false) noexcept -&gt; unsigned</code></td>
      <td>生成 Linux <code>pwritev2</code> / <code>io_uring</code> 标志：若 <code>torn_safe</code> 则置 <code>RWF_ATOMIC</code>（<code>0x40</code>），并对 <code>data_only</code> 置 <code>RWF_DSYNC</code>（<code>0x02</code>）、对 <code>full_metadata</code>/<code>full_physical</code> 置 <code>RWF_SYNC</code>（<code>0x04</code>）。</td>
    </tr>
    <tr>
      <td><code>persist_isa_kind</code></td>
      <td><a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="75">transactional_io.h</a></td>
      <td><code>generic_fence = 0</code>、<code>x86_clflush = 1</code>、<code>x86_clflushopt = 2</code>、<code>x86_clwb = 3</code>、<code>arm64_dc_cvac = 4</code>、<code>arm64_dc_cvap = 5</code>、<code>arm64_dc_cvadp = 6</code>、<code>riscv_zicbom = 7</code>、<code>ppc_dcbst = 8</code></td>
      <td>由 <code>operations::tx::active_persist_isa()</code> 通过 CPUID / <code>AT_HWCAP</code> / 编译期 ISA 检测返回。</td>
    </tr>
    <tr>
      <td><code>atomic_write_granularity</code></td>
      <td><a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="89">transactional_io.h</a></td>
      <td><code>size_t unit_min</code>、<code>unit_max</code>、<code>unit_max_opt</code>、<code>alignment</code>、<code>segments_max</code>；<code>bool hardware_guaranteed</code>；方法 <code>supports_range(uint_least64_t file_offset, size_t byte_len, uintptr_t mem_addr = 0u) const noexcept</code></td>
      <td>由 Linux <code>statx(STATX_WRITE_ATOMIC | STATX_DIOALIGN)</code> 填充。<code>supports_range</code> 校验 <code>hardware_guaranteed</code>、<code>unit_min &le; byte_len &le; unit_max</code>、2 的幂长度、文件偏移自然对齐 <code>(file_offset &amp; (byte_len - 1)) == 0</code> 以及内存对齐。</td>
    </tr>
    <tr>
      <td><code>tx_spec</code> 与 <code>operator|</code></td>
      <td><a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="131">transactional_io.h</a></td>
      <td><code>bool atomic_record{}</code>、<code>bool torn_safe{}</code>、<code>durability_mode durability{durability_mode::none}</code>；<code>operator|(tx_spec a, tx_spec b)</code></td>
      <td>构成幂等可交换幺半群：<code>a.atomic_record || b.atomic_record</code>、<code>a.torn_safe || b.torn_safe</code> 与 <code>stronger_durability</code>。</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="mnp-tx-indicators">3. 端点指示器（<code>mnp::tx::*</code>）与可交换类型代数</h2>
<p><code>fast_io::manipulators::transactional</code>（别名 <code>fast_io::mnp::tx</code>）中的每个指示器都将端点包装为 <code>fast_io::details::basic_tx_endpoint&lt;Spec, Ep&gt;</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="232">transactional_io.h</a>）。嵌套多个 <code>mnp::tx::*</code> 时按 <code>Spec | InnerSpec</code> 自动合并；此外 <code>tx_endpoint_wrap_traits</code> 在 C++ 类型层面规范化包装顺序，使得 <code>mnp::tx::*(mnp::async(ep))</code> 与 <code>mnp::async(mnp::tx::*(ep))</code>、<code>mnp::tx::*(mnp::parallel(pool, ep))</code> 与 <code>mnp::parallel(pool, mnp::tx::*(ep))</code> 严格同型（<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="1109">transactional/impl.h</a>）。</p>

<div class="api">
<script type="text/x-code" data-lang="cpp">
namespace fast_io::manipulators::transactional { // 别名为 fast_io::mnp::tx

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
  <p>命名空间：<code>fast_io::manipulators::transactional</code>（别名 <code>fast_io::mnp::tx</code>）。源码：<a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="343">transactional_io.h</a>。</p>
  <table class="params">
    <thead><tr><th>指示器 / 参数</th><th>类型 / 模板实参</th><th>含义与生成的 <code>tx_spec</code></th><th>默认值 / 分派路径说明</th></tr></thead>
    <tbody>
      <tr><td><code>ep</code>（全部 7 个包装器）</td><td><code>Ep&amp;&amp;</code></td><td>目标 Stream、Positioned 或 Region 端点，或已包装的 <code>basic_tx_endpoint</code> / <code>basic_async</code> / <code>basic_parallel_hint</code>。</td><td>左值按引用借用，右值按移动保有。</td></tr>
      <tr><td><code>atomic_record(ep)</code></td><td>—</td><td><code>tx_spec{true, false, durability_mode::none}</code>。保证逻辑记录全有或全无，失败或溢出时目标字节零污染。</td><td>Region：Tier-1 编译期 <code>.rodata</code> 零草稿路径、无脏前缀直写路径或 64B SSO 暂存；Stream：在 <code>rollbackable_output_device</code> 上零拷贝 RAII 回滚，否则 64B SSO 暂存。</td></tr>
      <tr><td><code>torn_safe&lt;Mode&gt;(ep)</code></td><td><code>durability_mode Mode</code></td><td><code>tx_spec{false, true, Mode}</code>。强制单次不可撕裂物理写入（Linux <code>RWF_ATOMIC</code> 或对齐的 2 的幂连续内存/PMEM）。</td><td><code>Mode</code> 默认 <code>durability_mode::none</code>。设备不支持硬件原子写时确定性报错，绝不静默撕裂。</td></tr>
      <tr><td><code>durable&lt;Mode&gt;(ep)</code></td><td><code>durability_mode Mode</code></td><td><code>tx_spec{false, false, Mode}</code>。写入后附加指定等级的持久化屏障。</td><td><code>Mode</code> 无默认值；支持时将 <code>RWF_DSYNC</code>/<code>RWF_SYNC</code> 直接熔合进 <code>pwritev2</code> / <code>io_uring</code> 系统调用。</td></tr>
      <tr><td><code>dsync(ep)</code></td><td>—</td><td><code>tx_spec{false, false, durability_mode::data_only}</code>。</td><td><code>durable&lt;durability_mode::data_only&gt;(ep)</code> 的简写。</td></tr>
      <tr><td><code>fsync(ep)</code></td><td>—</td><td><code>tx_spec{false, false, durability_mode::full_metadata}</code>。</td><td><code>durable&lt;durability_mode::full_metadata&gt;(ep)</code> 的简写。</td></tr>
      <tr><td><code>fullfsync(ep)</code></td><td>—</td><td><code>tx_spec{false, false, durability_mode::full_physical}</code>。</td><td><code>durable&lt;durability_mode::full_physical&gt;(ep)</code> 的简写。</td></tr>
      <tr><td><code>persist(ep)</code></td><td>—</td><td><code>tx_spec{false, false, durability_mode::pmem_persist}</code>。</td><td>针对写入字节范围执行 ISA 缓存行刷出与持久化存储栅栏。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> <code>basic_tx_endpoint&lt;Spec, Ep&gt;</code>（或携带合并后 <code>tx_spec</code> 的规范化 <code>basic_async</code> / <code>basic_parallel_hint</code>），可通过 <code>.get()</code> 取回内部句柄。</div>
  <div class="throws"><strong>异常：</strong> 包装器构造保证 <code>noexcept</code>；I/O、越界溢出或不支持的 <code>RWF_ATOMIC</code> 检查在实际执行 I/O 时抛出。</div>
</div>
</div>

<h2 id="anim-atomic-record">4. 深度动画：<code>atomic_record</code> 零脏前缀与暂存路径</h2>
<p>单步跟踪预检直通路径与 64B SSO 暂存路径（含 1 字节区域溢出与动态 <code>context_printable</code> 中途抛错），直观观察目标区域为何 0 字节被污染：</p>
<div class="fio-widget" data-widget="tx-anim" data-config='{"tab":"atomic_record"}'></div>

<h2 id="rollback-guard">5. RAII 游标保护：<code>tx::rollback_guard&lt;Dev&gt;</code></h2>
<p><code>fast_io::tx::rollback_guard&lt;Dev&gt;</code>（<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="84">transactional/impl.h</a>）为任意 <code>rollbackable_output_device</code>（内建支持 <code>obuffer_view</code>、<code>basic_obuffer_view_ref</code>、<code>basic_generic_dynamic_output_buffer</code> 与 <code>tx::basic_write_batch</code>）提供多语句作用域回滚：</p>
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
  <p>命名空间：<code>fast_io::transactional</code>（别名 <code>fast_io::tx</code>）。源码：<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="84">transactional/impl.h</a>。</p>
  <table class="params">
    <thead><tr><th>成员 / 参数</th><th>类型</th><th>行为与生命周期契约</th></tr></thead>
    <tbody>
      <tr><td><code>rollback_guard(Dev &amp;d)</code></td><td><code>Dev&amp;</code>（不可拷贝 RAII 守卫）</td><td>保存 <code>dev_ptr = addressof(d)</code> 并捕获 <code>saved = output_checkpoint_define(d)</code>（<code>committed = false</code>）。<code>d</code> 生命周期必须长于守卫。</td></tr>
      <tr><td><code>.commit()</code></td><td><code>void noexcept</code></td><td>将 <code>committed</code> 置为 <code>true</code>，使析构函数及后续 <code>.rollback()</code> 不再回滚游标。</td></tr>
      <tr><td><code>.rollback()</code></td><td><code>void noexcept</code></td><td>若尚未提交，以 O(1) 调用 <code>output_rollback_define(*dev_ptr, saved)</code> 并标记为已处理（可显式提前回滚且幂等）。</td></tr>
      <tr><td><code>~rollback_guard()</code></td><td><code>noexcept</code></td><td>在正常退出或异常栈展开时若 <code>!committed</code> 自动调用 <code>output_rollback_define(*dev_ptr, saved)</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> 构造函数初始化守卫；成员函数均返回 <code>void</code>。</div>
  <div class="throws"><strong>异常：</strong> 所有操作均无条件 <code>noexcept</code>。</div>
</div>
</div>

<h2 id="anim-durability">6. 持久性阶梯与跨操作系统刷盘语义</h2>
<p>在下图中切换 <code>durability_mode</code> 与操作系统视图，分步推进缓存层级并点击“断电”，验证掉电后各层数据存活边界（<a class="src" data-src="include/fast_io_hosted/platforms/transactional_os.h" data-line="28">transactional_os.h</a>）：</p>
<div class="fio-widget" data-widget="tx-anim" data-config='{"tab":"durability"}'></div>

<h2 id="tx-operations">7. 底层事务存储原语（<code>fast_io::operations::tx</code>）</h2>
<p>全部显式屏障、检查点辅助、PMEM 刷出与防撕裂块写原语均位于 <code>fast_io::operations::transactional</code>（别名 <code>fast_io::operations::tx</code> 与 <code>fast_io::tx::operations</code>；<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="513">transactional/impl.h</a>）。针对 <code>mnp::async(dev)</code> 的异步重载定义在 <a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="5119">positioned_region.h</a>。</p>

<div class="api">
<script type="text/x-code" data-lang="cpp">
namespace fast_io::operations::tx { // fast_io::operations::transactional

// 1. 检查点与硬件原子写限制查询
template <typename Dev>
    requires fast_io::tx::rollbackable_output_device<std::remove_cvref_t<Dev>>
[[nodiscard]] inline constexpr auto checkpoint(Dev &dev) noexcept;

template <typename Dev, typename Cp>
    requires fast_io::tx::rollbackable_output_device<std::remove_cvref_t<Dev>>
inline constexpr void rollback(Dev &dev, Cp cp) noexcept;

template <typename Dev>
[[nodiscard]] inline constexpr fast_io::tx::atomic_write_granularity
atomic_write_limits(Dev const &dev) noexcept;

// 2. OS 持久化屏障（同样支持传入 mnp::async(dev) 返回 awaiter / task）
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

// 3. 持久内存（PMEM / CXL / ADR）缓存行原语
inline constexpr void persist_memory(void const *ptr, std::size_t bytes) noexcept;
inline constexpr void flush_cachelines_nofence(void const *ptr, std::size_t bytes) noexcept;
inline constexpr void memory_persist_fence() noexcept;

template <typename Reg, fast_io::region_coordinate Pos>
inline constexpr void persist_region(Reg &&reg, Pos pos, std::size_t bytes);

template <typename Reg, typename Off, typename Anchor>
    requires(fast_io::region_seekdir_anchor<Off, Anchor>)
inline constexpr void persist_region(Reg &&reg, Off off, Anchor sdir, std::size_t bytes);

// 4. 防撕裂物理块写（含同步及 mnp::async 重载）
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
  <p>命名空间：<code>fast_io::operations::tx</code>（<code>fast_io::operations::transactional</code> 与 <code>fast_io::tx::operations</code> 的别名）。源码：<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="521">transactional/impl.h</a>、<a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="5119">positioned_region.h</a>。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>dev</td><td><code>Dev&amp;&amp;</code> / <code>Dev const&amp;</code></td><td>目标文件、观察者、缓冲区或 <code>mnp::async(dev)</code>。执行 <code>sync</code> 前会自动刷新用户态 <code>obuf_file</code> 缓冲。</td><td>传入 <code>mnp::async</code> 时将 <code>sync*</code> 与 <code>atomic_*write_all_bytes</code> 分派到 <code>io_uring</code> 或工作池并返回可等待体/<code>task&lt;void&gt;</code>。</td></tr>
      <tr><td>cp</td><td><code>Cp</code>（由 <code>checkpoint(dev)</code> 返回）</td><td>传给 <code>rollback(dev, cp)</code> 的已保存游标或偏移检查点。</td><td>O(1) 恢复游标。</td></tr>
      <tr><td>reg</td><td><code>Reg&amp;&amp;</code>（<code>persistent_memory_region</code> / <code>region_byte_output_device</code>）</td><td>目标区域（如 <code>oregion_view</code>、<code>byte_oregion_view</code>、<code>file_oregion</code>）。</td><td><code>persist_region</code> 与 <code>atomic_rwrite_all_bytes</code> 先校验 <code>[offset, offset + bytes)</code> 边界。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> 或 <code>(Off, Anchor)</code></td><td>区间同步、PMEM 持久化或防撕裂块写的目标坐标：<code>P</code> 支持整数、<code>mnp::fpos</code>、<code>beg</code>/<code>cur</code>/<code>end</code>（<code>R</code> 仅支持 <code>beg</code>/<code>end</code>）。</td><td>解析后的字节起点在连续区域与硬件 <code>RWF_ATOMIC</code> 文件上须与写入长度自然对齐。</td></tr>
      <tr><td>first, last / src, bytes</td><td><code>std::byte const*</code> / <code>void const*</code>、<code>size_t</code></td><td>要不可分割写入的源字节范围。</td><td>连续区域要求非零 2 的幂长度；0 字节原子写抛出 <code>EINVAL</code>。</td></tr>
      <tr><td>scs, n</td><td><code>io_scatter_t const*</code>、<code>size_t</code></td><td>传给 <code>pwritev2(..., RWF_ATOMIC)</code> 的分散聚合向量数组。</td><td>须满足 <code>segments_max</code> 与总对齐约束。</td></tr>
      <tr><td>ptr, bytes</td><td><code>void const*</code>、<code>size_t</code></td><td>待刷出的虚拟地址区间（经 x86 <code>CLWB</code>/<code>CLFLUSHOPT</code>/<code>CLFLUSH</code>、ARM64 <code>DC CVAP</code>/<code>CVAC</code>、RISC-V <code>cbo.clean</code> 或 PPC64 <code>dcbst</code>）。</td><td><code>flush_cachelines_nofence</code> 省略末尾存储栅栏，便于批量刷出多个区间后再统一调用一次 <code>memory_persist_fence()</code>。</td></tr>
      <tr><td>mode</td><td><code>durability_mode</code></td><td>随写入熔合或紧随其后执行的持久性屏障强度。</td><td>写入原语默认 <code>durability_mode::none</code>；<code>sync_range</code> 默认 <code>data_only</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> <code>checkpoint</code> 返回检查点令牌；<code>atomic_write_limits</code> 返回 <code>atomic_write_granularity</code>；屏障与写操作在同步模式下返回 <code>void</code>，传入 <code>mnp::async</code> 时返回可等待对象或 <code>task&lt;void&gt;</code>。</div>
  <div class="throws"><strong>异常：</strong> <code>checkpoint</code>、<code>rollback</code>、<code>atomic_write_limits</code>、<code>persist_memory</code>、<code>flush_cachelines_nofence</code> 与 <code>memory_persist_fence</code> 均为 <code>noexcept</code>；越界或硬件不支持将确定性抛出。</div>
</div>
</div>

<h2 id="verified-examples">8. 已编译验证的 C++26 示例</h2>
<p>下方示例在 GCC 15.2 下实测验证了 <code>mnp::tx::atomic_record</code> 溢出保护、<code>tx::rollback_guard</code> O(1) 回滚、<code>atomic_write_granularity::supports_range</code>、带 <code>pmem_persist</code> 的 <code>atomic_rwrite_all_bytes</code>、<code>mnp::tx::dsync</code>、<code>sync_range</code>/<code>sync_data</code>/<code>sync_all</code>、<code>tx_to_rwf_flags</code> 及 <code>active_persist_isa</code>：</p>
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
    // 1. oregion_view 上的 atomic_record：溢出前即抛出异常，不修改任何字节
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

    // 2. obuffer_view 上的 rollback_guard：未提交离域自动 O(1) 回滚游标
    char obuf[32]{};
    fast_io::obuffer_view obv{obuf, obuf + sizeof(obuf)};
    io::print(obv, "HDR|");
    {
        tx::rollback_guard guard{obv};
        io::print(obv, "UNCOMMITTED");
    } // 未调用 .commit() -> 游标回滚至 4
    auto const after_rb = obv.size();
    {
        tx::rollback_guard guard{obv};
        io::print(obv, "SEQ=42");
        guard.commit();
    }

    // 3. atomic_write_granularity + atomic_rwrite_all_bytes + 持久化辅助原语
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
<script type="text/x-code" data-lang="text" data-title="实测输出 (g++ -std=c++26 -O2 -I include -pthread)">
ovf_caught=true untouched=true reg=TX=2026 after_rb=4 obv=HDR|SEQ=42 ok_8k=true bad_straddle=false pmem64=0x7b pprint_end=12 rwf_flags=0x42 persist_isa=3
</script>
`
});
