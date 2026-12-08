FIO.page('zh-TW', 'transactional', {
  title: '交易性 I/O 指示器 (mnp::tx::*)',
  lead: 'fast_io 如何透過編譯期 mnp::tx::* 端點指示器、RAII rollback_guard 游標保護、硬體 RWF_ATOMIC 粒度檢查及零污染 fast_io::operations::tx 持久化原語組合四層交易與持久性保證。',
  badges: [
    { kind: 'info', text: '全有或全無記錄' },
    { kind: 'ok', text: '與非同步 / 平行可交換' }
  ],
  html: String.raw`
<div class="callout note"><strong>在應用程式中使用 fast_io？</strong>請參閱使用者指南：<a href="#/tut-transactions">交易性 I/O 與持久化</a></div>
<h2 id="four-layer-architecture">1. 四層交易儲存架構與 CDP 概念體系</h2>
<p>在 <code>fast_io</code> 中，交易性與持久化儲存語義於 <a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="1">transactional_io.h</a> 與 <a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="1">transactional/impl.h</a> 被清晰切分為四個正交層次。高階策略裝飾器位於 <code>fast_io::manipulators::transactional</code>（別名 <code>fast_io::mnp::tx</code>），能力概念與規格型別位於 <code>fast_io::transactional</code>（別名 <code>fast_io::tx</code>），顯式刷盤與屏障原語嚴格置於 <code>fast_io::operations::tx</code>（絕不污染 <code>fast_io::io</code>，見 <a class="src" data-src="tests/0042.async/transactional_storage_full_matrix.cc" data-line="50">transactional_storage_full_matrix.cc</a>）：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>層次</th><th>語義保證</th><th>CDP 概念（<code>fast_io::tx</code>）</th><th>主要進入點</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>Layer 1</strong></td>
      <td>邏輯記錄全有或全無（溢位或擲出例外時目標零髒前綴）</td>
      <td><code>rollbackable_output_device&lt;D&gt;</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="159">transactional_io.h</a>）</td>
      <td><code>mnp::tx::atomic_record</code>、<code>tx::rollback_guard</code>、<code>operations::tx::checkpoint</code> / <code>rollback</code></td>
    </tr>
    <tr>
      <td><strong>Layer 2</strong></td>
      <td>防撕裂實體區塊寫入（單次不可分割硬體寫入）</td>
      <td><code>atomic_positioned_output_device</code>、<code>vectored_atomic_positioned_output_device</code>、<code>atomic_region_output_device</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="165">transactional_io.h</a>）</td>
      <td><code>mnp::tx::torn_safe</code>、<code>atomic_write_granularity</code>、<code>operations::tx::atomic_write_limits</code>、<code>atomic_pwrite_all_bytes</code>、<code>atomic_rwrite_all_bytes</code></td>
    </tr>
    <tr>
      <td><strong>Layer 3</strong></td>
      <td>持久性屏障與 PMEM 快取行落盤</td>
      <td><code>durable_sync_device</code>、<code>range_durable_device</code>、<code>persistent_memory_region</code>、<code>fused_durable_positioned_output_device</code>、<code>vectored_fused_durable_positioned_output_device</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="190">transactional_io.h</a>）</td>
      <td><code>mnp::tx::durable</code>、<code>dsync</code>、<code>fsync</code>、<code>fullfsync</code>、<code>persist</code>、<code>operations::tx::sync*</code>、<code>persist_memory</code>、<code>persist_region</code></td>
    </tr>
    <tr>
      <td><strong>Layer 4</strong></td>
      <td>CRC32C 訊框校驗 WAL 批次提交與儲存點</td>
      <td><code>basic_write_batch&lt;Alloc&gt;</code>（同時滿足 <code>stream_output_device</code> 與 <code>rollbackable_output_device</code>）</td>
      <td><code>tx::write_batch</code>、<code>operations::tx::*commit_batch*</code>（參閱 <a href="#/tx-batch">WAL 批次提交專題</a>）</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="tx-enums-specs">2. 列舉、旗標映射與規格組合器</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>型別 / 工具函式</th><th>標頭檔位置</th><th>成員 / 取值 / 公式</th><th>用途說明</th></tr></thead>
  <tbody>
    <tr>
      <td><code>durability_mode</code></td>
      <td><a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="16">transactional_io.h</a></td>
      <td><code>none = 0</code>（易失頁快取）、<code>pmem_persist = 1</code>（CPU 快取行刷出+柵欄）、<code>data_only = 2</code>（資料+大小中繼資料）、<code>full_metadata = 3</code>（資料+全部 inode 中繼資料）、<code>full_physical = 4</code>（實體媒體寫入快取刷盤）</td>
      <td>嚴格單調持久性階梯；<code>tx_spec::stronger_durability</code> 取數值較大者。</td>
    </tr>
    <tr>
      <td><code>sync_op_kind</code> 與<br><code>durability_to_sync_op</code></td>
      <td><a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="31">transactional_io.h</a></td>
      <td><code>none = 0</code>、<code>fsync = 1</code>、<code>fdatasync = 2</code>、<code>sync_file_range = 3</code>、<code>fullfsync = 4</code></td>
      <td><code>durability_to_sync_op(dm, is_range = false)</code> 將 <code>data_only</code> 映射至 <code>sync_file_range</code>（區間同步）或 <code>fdatasync</code>，<code>full_metadata</code> 映射至 <code>fsync</code>，<code>full_physical</code> 映射至 <code>fullfsync</code>。</td>
    </tr>
    <tr>
      <td><code>tx_to_rwf_flags</code></td>
      <td><a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="57">transactional_io.h</a></td>
      <td><code>tx_to_rwf_flags(durability_mode dm, bool torn_safe = false) noexcept -&gt; unsigned</code></td>
      <td>產生 Linux <code>pwritev2</code> / <code>io_uring</code> 旗標：若 <code>torn_safe</code> 則設 <code>RWF_ATOMIC</code>（<code>0x40</code>），並對 <code>data_only</code> 設 <code>RWF_DSYNC</code>（<code>0x02</code>）、對 <code>full_metadata</code>/<code>full_physical</code> 設 <code>RWF_SYNC</code>（<code>0x04</code>）。</td>
    </tr>
    <tr>
      <td><code>persist_isa_kind</code></td>
      <td><a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="75">transactional_io.h</a></td>
      <td><code>generic_fence = 0</code>、<code>x86_clflush = 1</code>、<code>x86_clflushopt = 2</code>、<code>x86_clwb = 3</code>、<code>arm64_dc_cvac = 4</code>、<code>arm64_dc_cvap = 5</code>、<code>arm64_dc_cvadp = 6</code>、<code>riscv_zicbom = 7</code>、<code>ppc_dcbst = 8</code></td>
      <td>由 <code>operations::tx::active_persist_isa()</code> 透過 CPUID / <code>AT_HWCAP</code> / 編譯期 ISA 偵測回傳。</td>
    </tr>
    <tr>
      <td><code>atomic_write_granularity</code></td>
      <td><a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="89">transactional_io.h</a></td>
      <td><code>size_t unit_min</code>、<code>unit_max</code>、<code>unit_max_opt</code>、<code>alignment</code>、<code>segments_max</code>；<code>bool hardware_guaranteed</code>；方法 <code>supports_range(uint_least64_t file_offset, size_t byte_len, uintptr_t mem_addr = 0u) const noexcept</code></td>
      <td>由 Linux <code>statx(STATX_WRITE_ATOMIC | STATX_DIOALIGN)</code> 填入。<code>supports_range</code> 檢查 <code>hardware_guaranteed</code>、<code>unit_min &le; byte_len &le; unit_max</code>、2 的冪長度、檔案位移自然對齊 <code>(file_offset &amp; (byte_len - 1)) == 0</code> 以及記憶體對齊。</td>
    </tr>
    <tr>
      <td><code>tx_spec</code> 與 <code>operator|</code></td>
      <td><a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="131">transactional_io.h</a></td>
      <td><code>bool atomic_record{}</code>、<code>bool torn_safe{}</code>、<code>durability_mode durability{durability_mode::none}</code>；<code>operator|(tx_spec a, tx_spec b)</code></td>
      <td>構成冪等可交換么半群：<code>a.atomic_record || b.atomic_record</code>、<code>a.torn_safe || b.torn_safe</code> 與 <code>stronger_durability</code>。</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="mnp-tx-indicators">3. 端點指示器（<code>mnp::tx::*</code>）與可交換型別代數</h2>
<p><code>fast_io::manipulators::transactional</code>（別名 <code>fast_io::mnp::tx</code>）中的每個指示器皆將端點包裹為 <code>fast_io::details::basic_tx_endpoint&lt;Spec, Ep&gt;</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="232">transactional_io.h</a>）。堆疊多個 <code>mnp::tx::*</code> 時依 <code>Spec | InnerSpec</code> 自動合併；此外 <code>tx_endpoint_wrap_traits</code> 於 C++ 型別層面正規化嵌套順序，使得 <code>mnp::tx::*(mnp::async(ep))</code> 與 <code>mnp::async(mnp::tx::*(ep))</code>、<code>mnp::tx::*(mnp::parallel(pool, ep))</code> 與 <code>mnp::parallel(pool, mnp::tx::*(ep))</code> 嚴格同型（<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="1109">transactional/impl.h</a>）。</p>

<div class="api">
<script type="text/x-code" data-lang="cpp">
namespace fast_io::manipulators::transactional { // 別名為 fast_io::mnp::tx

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
  <p>命名空間：<code>fast_io::manipulators::transactional</code>（別名 <code>fast_io::mnp::tx</code>）。原始碼：<a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="343">transactional_io.h</a>。</p>
  <table class="params">
    <thead><tr><th>指示器 / 參數</th><th>型別 / 模板實參</th><th>含義與產生的 <code>tx_spec</code></th><th>預設值 / 分派路徑說明</th></tr></thead>
    <tbody>
      <tr><td><code>ep</code>（全部 7 個包裹器）</td><td><code>Ep&amp;&amp;</code></td><td>目標 Stream、Positioned 或 Region 端點，或已包裹的 <code>basic_tx_endpoint</code> / <code>basic_async</code> / <code>basic_parallel_hint</code>。</td><td>左值採引用借用，右值採移動捕獲。</td></tr>
      <tr><td><code>atomic_record(ep)</code></td><td>—</td><td><code>tx_spec{true, false, durability_mode::none}</code>。保證邏輯記錄全有或全無，失敗或溢位時目標位元組零污染。</td><td>Region：Tier-1 編譯期 <code>.rodata</code> 零暫存路徑、無髒前綴直寫路徑或 64B SSO 暫存；Stream：於 <code>rollbackable_output_device</code> 零複製 RAII 回滾，否則 64B SSO 暫存。</td></tr>
      <tr><td><code>torn_safe&lt;Mode&gt;(ep)</code></td><td><code>durability_mode Mode</code></td><td><code>tx_spec{false, true, Mode}</code>。強制單次不可撕裂實體寫入（Linux <code>RWF_ATOMIC</code> 或對齊的 2 的冪連續記憶體/PMEM）。</td><td><code>Mode</code> 預設 <code>durability_mode::none</code>。裝置不支援硬體原子寫時確定性報錯，絕不靜默撕裂。</td></tr>
      <tr><td><code>durable&lt;Mode&gt;(ep)</code></td><td><code>durability_mode Mode</code></td><td><code>tx_spec{false, false, Mode}</code>。寫入後附加指定等級的持久化屏障。</td><td><code>Mode</code> 無預設值；支援時將 <code>RWF_DSYNC</code>/<code>RWF_SYNC</code> 直接熔合進 <code>pwritev2</code> / <code>io_uring</code> 系統呼叫。</td></tr>
      <tr><td><code>dsync(ep)</code></td><td>—</td><td><code>tx_spec{false, false, durability_mode::data_only}</code>。</td><td><code>durable&lt;durability_mode::data_only&gt;(ep)</code> 之簡寫。</td></tr>
      <tr><td><code>fsync(ep)</code></td><td>—</td><td><code>tx_spec{false, false, durability_mode::full_metadata}</code>。</td><td><code>durable&lt;durability_mode::full_metadata&gt;(ep)</code> 之簡寫。</td></tr>
      <tr><td><code>fullfsync(ep)</code></td><td>—</td><td><code>tx_spec{false, false, durability_mode::full_physical}</code>。</td><td><code>durable&lt;durability_mode::full_physical&gt;(ep)</code> 之簡寫。</td></tr>
      <tr><td><code>persist(ep)</code></td><td>—</td><td><code>tx_spec{false, false, durability_mode::pmem_persist}</code>。</td><td>針對寫入位元組範圍執行 ISA 快取行刷出與持久化儲存柵欄。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong> <code>basic_tx_endpoint&lt;Spec, Ep&gt;</code>（或攜帶合併後 <code>tx_spec</code> 的正規化 <code>basic_async</code> / <code>basic_parallel_hint</code>），可透過 <code>.get()</code> 取回內部控制代碼。</div>
  <div class="throws"><strong>例外：</strong> 包裹器建構保證 <code>noexcept</code>；I/O、越界溢位或不支援的 <code>RWF_ATOMIC</code> 檢查於實際執行 I/O 時擲出。</div>
</div>
</div>

<h2 id="anim-atomic-record">4. 深度動畫：<code>atomic_record</code> 零髒前綴與暫存路徑</h2>
<p>單步追蹤預檢直通路徑與 64B SSO 暫存路徑（含 1 位元組區域溢位與動態 <code>context_printable</code> 中途擲錯），直觀觀察目標區域為何 0 位元組被污染：</p>
<div class="fio-widget" data-widget="tx-anim" data-config='{"tab":"atomic_record"}'></div>

<h2 id="rollback-guard">5. RAII 游標保護：<code>tx::rollback_guard&lt;Dev&gt;</code></h2>
<p><code>fast_io::tx::rollback_guard&lt;Dev&gt;</code>（<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="84">transactional/impl.h</a>）為任意 <code>rollbackable_output_device</code>（內建支援 <code>obuffer_view</code>、<code>basic_obuffer_view_ref</code>、<code>basic_generic_dynamic_output_buffer</code> 與 <code>tx::basic_write_batch</code>）提供多語句作用域回滾：</p>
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
  <p>命名空間：<code>fast_io::transactional</code>（別名 <code>fast_io::tx</code>）。原始碼：<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="84">transactional/impl.h</a>。</p>
  <table class="params">
    <thead><tr><th>成員 / 參數</th><th>型別</th><th>行為與生命週期契約</th></tr></thead>
    <tbody>
      <tr><td><code>rollback_guard(Dev &amp;d)</code></td><td><code>Dev&amp;</code>（不可複製 RAII 守衛）</td><td>儲存 <code>dev_ptr = addressof(d)</code> 並捕獲 <code>saved = output_checkpoint_define(d)</code>（<code>committed = false</code>）。<code>d</code> 的生命週期必須覆蓋守衛。</td></tr>
      <tr><td><code>.commit()</code></td><td><code>void noexcept</code></td><td>將 <code>committed</code> 設為 <code>true</code>，使解構函式與後續 <code>.rollback()</code> 不再回滾游標。</td></tr>
      <tr><td><code>.rollback()</code></td><td><code>void noexcept</code></td><td>若尚未提交，以 O(1) 呼叫 <code>output_rollback_define(*dev_ptr, saved)</code> 並標記為已處理（可顯式提前回滾且具冪等性）。</td></tr>
      <tr><td><code>~rollback_guard()</code></td><td><code>noexcept</code></td><td>於正常離開或例外堆疊展開時若 <code>!committed</code> 自動呼叫 <code>output_rollback_define(*dev_ptr, saved)</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong> 建構函式初始化守衛；成員函式皆回傳 <code>void</code>。</div>
  <div class="throws"><strong>例外：</strong> 所有操作皆無條件 <code>noexcept</code>。</div>
</div>
</div>

<h2 id="anim-durability">6. 持久性階梯與跨作業系統刷盤語義</h2>
<p>於下圖切換 <code>durability_mode</code> 與作業系統視圖，分步推進快取層級並點擊「斷電」，驗證斷電後各層資料存活邊界（<a class="src" data-src="include/fast_io_hosted/platforms/transactional_os.h" data-line="28">transactional_os.h</a>）：</p>
<div class="fio-widget" data-widget="tx-anim" data-config='{"tab":"durability"}'></div>

<h2 id="tx-operations">7. 底層交易儲存原語（<code>fast_io::operations::tx</code>）</h2>
<p>全部顯式屏障、檢查點輔助、PMEM 刷出與防撕裂區塊寫入原語皆位於 <code>fast_io::operations::transactional</code>（別名 <code>fast_io::operations::tx</code> 與 <code>fast_io::tx::operations</code>；<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="513">transactional/impl.h</a>）。針對 <code>mnp::async(dev)</code> 之非同步多載定義於 <a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="5119">positioned_region.h</a>。</p>

<div class="api">
<script type="text/x-code" data-lang="cpp">
namespace fast_io::operations::tx { // fast_io::operations::transactional

// 1. 檢查點與硬體原子寫入限制查詢
template <typename Dev>
    requires fast_io::tx::rollbackable_output_device<std::remove_cvref_t<Dev>>
[[nodiscard]] inline constexpr auto checkpoint(Dev &dev) noexcept;

template <typename Dev, typename Cp>
    requires fast_io::tx::rollbackable_output_device<std::remove_cvref_t<Dev>>
inline constexpr void rollback(Dev &dev, Cp cp) noexcept;

template <typename Dev>
[[nodiscard]] inline constexpr fast_io::tx::atomic_write_granularity
atomic_write_limits(Dev const &dev) noexcept;

// 2. OS 持久性屏障（同樣支援傳入 mnp::async(dev) 回傳 awaiter / task）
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

// 3. 持久記憶體（PMEM / CXL / ADR）快取行原語
inline constexpr void persist_memory(void const *ptr, std::size_t bytes) noexcept;
inline constexpr void flush_cachelines_nofence(void const *ptr, std::size_t bytes) noexcept;
inline constexpr void memory_persist_fence() noexcept;

template <typename Reg, fast_io::region_coordinate Pos>
inline constexpr void persist_region(Reg &&reg, Pos pos, std::size_t bytes);

template <typename Reg, typename Off, typename Anchor>
    requires(fast_io::region_seekdir_anchor<Off, Anchor>)
inline constexpr void persist_region(Reg &&reg, Off off, Anchor sdir, std::size_t bytes);

// 4. 防撕裂實體區塊寫入（含同步及 mnp::async 多載）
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
  <p>命名空間：<code>fast_io::operations::tx</code>（<code>fast_io::operations::transactional</code> 與 <code>fast_io::tx::operations</code> 之別名）。原始碼：<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="521">transactional/impl.h</a>、<a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="5119">positioned_region.h</a>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>dev</td><td><code>Dev&amp;&amp;</code> / <code>Dev const&amp;</code></td><td>目標檔案、觀察者、緩衝區或 <code>mnp::async(dev)</code>。執行 <code>sync</code> 前會自動刷新使用者態 <code>obuf_file</code> 緩衝。</td><td>傳入 <code>mnp::async</code> 時將 <code>sync*</code> 與 <code>atomic_*write_all_bytes</code> 分派至 <code>io_uring</code> 或工作池並回傳可等待體/<code>task&lt;void&gt;</code>。</td></tr>
      <tr><td>cp</td><td><code>Cp</code>（由 <code>checkpoint(dev)</code> 回傳）</td><td>傳給 <code>rollback(dev, cp)</code> 的已儲存游標或位移檢查點。</td><td>O(1) 恢復游標。</td></tr>
      <tr><td>reg</td><td><code>Reg&amp;&amp;</code>（<code>persistent_memory_region</code> / <code>region_byte_output_device</code>）</td><td>目標區域（如 <code>oregion_view</code>、<code>byte_oregion_view</code>、<code>file_oregion</code>）。</td><td><code>persist_region</code> 與 <code>atomic_rwrite_all_bytes</code> 會先校驗 <code>[offset, offset + bytes)</code> 邊界。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> 或 <code>(Off, Anchor)</code></td><td>區間同步、PMEM 持久化或防撕裂區塊寫入之目標座標：<code>P</code> 支援整數、<code>mnp::fpos</code>、<code>beg</code>/<code>cur</code>/<code>end</code>（<code>R</code> 僅支援 <code>beg</code>/<code>end</code>）。</td><td>解析後位元組起點於連續區域與硬體 <code>RWF_ATOMIC</code> 檔案上須與寫入長度自然對齊。</td></tr>
      <tr><td>first, last / src, bytes</td><td><code>std::byte const*</code> / <code>void const*</code>、<code>size_t</code></td><td>欲不可分割寫入的來源位元組範圍。</td><td>連續區域要求非零 2 的冪長度；0 位元組原子寫入擲出 <code>EINVAL</code>。</td></tr>
      <tr><td>scs, n</td><td><code>io_scatter_t const*</code>、<code>size_t</code></td><td>傳給 <code>pwritev2(..., RWF_ATOMIC)</code> 的分散聚合向量陣列。</td><td>須滿足 <code>segments_max</code> 與總對齊約束。</td></tr>
      <tr><td>ptr, bytes</td><td><code>void const*</code>、<code>size_t</code></td><td>待刷出的虛擬位址區間（經 x86 <code>CLWB</code>/<code>CLFLUSHOPT</code>/<code>CLFLUSH</code>、ARM64 <code>DC CVAP</code>/<code>CVAC</code>、RISC-V <code>cbo.clean</code> 或 PPC64 <code>dcbst</code>）。</td><td><code>flush_cachelines_nofence</code> 省略末尾儲存柵欄，便於批次刷出多個區間後再統一呼叫一次 <code>memory_persist_fence()</code>。</td></tr>
      <tr><td>mode</td><td><code>durability_mode</code></td><td>隨寫入熔合或緊隨其後執行的持久性屏障強度。</td><td>寫入原語預設 <code>durability_mode::none</code>；<code>sync_range</code> 預設 <code>data_only</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong> <code>checkpoint</code> 回傳檢查點權杖；<code>atomic_write_limits</code> 回傳 <code>atomic_write_granularity</code>；屏障與寫入操作在同步模式下回傳 <code>void</code>，傳入 <code>mnp::async</code> 時回傳可等待物件或 <code>task&lt;void&gt;</code>。</div>
  <div class="throws"><strong>例外：</strong> <code>checkpoint</code>、<code>rollback</code>、<code>atomic_write_limits</code>、<code>persist_memory</code>、<code>flush_cachelines_nofence</code> 與 <code>memory_persist_fence</code> 皆為 <code>noexcept</code>；越界或硬體不支援將確定性擲出。</div>
</div>
</div>

<h2 id="verified-examples">8. 已編譯驗證的 C++26 範例</h2>
<p>下方範例在 GCC 15.2 下實測驗證了 <code>mnp::tx::atomic_record</code> 溢位保護、<code>tx::rollback_guard</code> O(1) 回滾、<code>atomic_write_granularity::supports_range</code>、帶 <code>pmem_persist</code> 之 <code>atomic_rwrite_all_bytes</code>、<code>mnp::tx::dsync</code>、<code>sync_range</code>/<code>sync_data</code>/<code>sync_all</code>、<code>tx_to_rwf_flags</code> 及 <code>active_persist_isa</code>：</p>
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
    // 1. oregion_view 上的 atomic_record：溢位前即擲出例外，不修改任何位元組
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

    // 2. obuffer_view 上的 rollback_guard：未提交離域自動 O(1) 回滾游標
    char obuf[32]{};
    fast_io::obuffer_view obv{obuf, obuf + sizeof(obuf)};
    io::print(obv, "HDR|");
    {
        tx::rollback_guard guard{obv};
        io::print(obv, "UNCOMMITTED");
    } // 未呼叫 .commit() -> 游標回滾至 4
    auto const after_rb = obv.size();
    {
        tx::rollback_guard guard{obv};
        io::print(obv, "SEQ=42");
        guard.commit();
    }

    // 3. atomic_write_granularity + atomic_rwrite_all_bytes + 持久化輔助原語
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
<script type="text/x-code" data-lang="text" data-title="實測輸出 (g++ -std=c++26 -O2 -I include -pthread)">
ovf_caught=true untouched=true reg=TX=2026 after_rb=4 obv=HDR|SEQ=42 ok_8k=true bad_straddle=false pmem64=0x7b pprint_end=12 rwf_flags=0x42 persist_isa=3
</script>
`
});
