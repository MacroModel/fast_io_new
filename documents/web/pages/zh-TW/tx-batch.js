FIO.page('zh-TW', 'tx-batch', {
  title: 'WAL 批次提交、儲存點與持久化',
  lead: 'fast_io 交易儲存第 4 層：內嵌 512B 緩衝之 basic_write_batch 訊框、12 位元組小端遮罩 Castagnoli CRC32C 訊框頭、O(1) 儲存點回滾、零複製向量群組提交與多 ISA 硬體加速。',
  badges: [
    { kind: 'info', text: '12B 小端 WAL 訊框 + 遮罩 CRC32C' },
    { kind: 'ok', text: '零複製群組提交' }
  ],
  html: String.raw`
<div class="callout note"><strong>在應用程式中使用 fast_io？</strong>請參閱使用者指南：<a href="#/tut-transactions">交易性 I/O 與持久化</a></div>
<h2 id="wal-frame-layout">1. WAL 訊框線纜格式與二進位記錄編碼</h2>
<p><code>fast_io::tx::basic_write_batch&lt;Allocator&gt;</code>（預設別名為採用 <code>fast_io::native_global_allocator</code> 之 <code>fast_io::tx::write_batch</code>）實作獨立可用、小批次零堆積配置（<code>inline_capacity = 512</code> 位元組）的預寫日誌（WAL）訊框建構器（<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="157">transactional/impl.h</a>）。</p>
<p>每個封框（sealed）後的批次皆會產出一段連續的小端線纜訊框，其 12 位元組標頭同時涵蓋 <code>rec_count</code> 與所有負載位元組，並以遮罩 Castagnoli CRC32C 校驗（<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="129">transactional/impl.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/transactional/isa_persist_crc32c.h" data-line="307">isa_persist_crc32c.h</a>）：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>位元組區間</th><th>欄位</th><th>位元組序 / 長度</th><th>精確編碼與不變量</th></tr></thead>
  <tbody>
    <tr>
      <td><code>[0..4)</code></td>
      <td>遮罩 CRC32C</td>
      <td><code>uint32_t</code> LE（4 B）</td>
      <td><code>mask_crc32c(crc32c(bytes[8..end)))</code>，其中 <code>mask_crc32c(c) = ((c &gt;&gt; 15u) | (c &lt;&lt; 17u)) + 0xa282ead8u</code>（沿用 LevelDB/RocksDB 遮罩公式，避免巢狀訊框內出現自相抵銷或全零校驗碰撞）。</td>
    </tr>
    <tr>
      <td><code>[4..8)</code></td>
      <td><code>payload_size</code></td>
      <td><code>uint32_t</code> LE（4 B）</td>
      <td>等於 <code>frame_size() - 12</code>。<code>verify_frame</code> 會先驗證其是否符合總訊框長減 12，再進行 CRC32C 計算。</td>
    </tr>
    <tr>
      <td><code>[8..12)</code></td>
      <td><code>rec_count</code></td>
      <td><code>uint32_t</code> LE（4 B）</td>
      <td>邏輯記錄筆數。直接納入 CRC32C 範圍 <code>bytes[8..end)</code>，因此即便第 8 位元組僅翻轉 1 個位元亦會觸發校驗失敗。</td>
    </tr>
    <tr>
      <td><code>[12..N)</code></td>
      <td>記錄序列</td>
      <td>變長</td>
      <td>二進位 Put 記錄：<code>[tag=1 (1B)][klen (LE32)][vlen (LE32)][key (klen B)][val (vlen B)]</code>。<br>二進位 Erase 墓碑：<code>[tag=0 (1B)][klen (LE32)][key (klen B)]</code>。<br>亦可透過 <code>io::print(wb, ...)</code> 或 <code>io::print(mnp::tx::atomic_record(wb), ...)</code> + <code>wb.add_record()</code> 附加自訂格式化記錄。</td>
    </tr>
  </tbody>
</table>
</div>
<p>由於 <code>basic_write_batch</code> 同時滿足 <code>stream_output_device</code>（經由立即輸出緩衝 <code>basic_write_batch_ref&lt;Alloc&gt;</code>）與 <code>rollbackable_output_device</code>（將 <code>output_checkpoint_define</code> 映射至 <code>savepoint()</code>，<code>output_rollback_define</code> 映射至 <code>rollback_to(sp)</code>），只要以 <code>mnp::tx::atomic_record(wb)</code> 包裹 <code>wb</code>，格式化中途擲出例外時便會自動回滾至先前記錄。</p>

<h2 id="interactive-wal">2. 互動式 WAL 訊框檢視器與單位元翻轉校驗</h2>
<p>於下方工具中新增 <code>put</code> / <code>erase</code> 記錄、建立 <code>savepoint()</code> 並回滾、呼叫 <code>seal()</code> 或 <code>pcommit_batch</code>，並點擊任意位元組（包含 <code>rec_count</code> 的 Byte 8 或負載尾端）翻轉單一位元，即時觀察 <code>verify_batch_frame()</code> 偵測損毀：</p>
<div class="fio-widget" data-widget="tx-anim" data-config='{"tab":"wal"}'></div>

<h2 id="write-batch-api">3. <code>basic_write_batch</code> 與 <code>write_batch_savepoint</code> API 全表</h2>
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
  <p>命名空間：<code>fast_io::transactional</code>（別名 <code>fast_io::tx</code>）。原始碼：<a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="122">transactional_io.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="158">transactional/impl.h</a>。</p>
  <table class="params">
    <thead><tr><th>方法 / 參數</th><th>型別</th><th>含義與合法取值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>put_raw(key_ptr, key_len, val_ptr, val_len)</code></td><td><code>char const*</code>、<code>size_t</code></td><td>附加二進位 Put 記錄 <code>[1][klen LE32][vlen LE32][key][val]</code> 並遞增 <code>rec_count</code>。</td><td>空間充足時直接寫入 512B 內嵌緩衝區；設 <code>sealed = false</code>。</td></tr>
      <tr><td><code>put(key, val)</code></td><td>具 <code>.data(), .size()</code> 的範圍或 <code>char const (&amp;)[N]</code></td><td>將鍵/值位元組範圍轉送至 <code>put_raw</code>。</td><td>字串字面值多載會自動移除尾端 NUL 終止字元。</td></tr>
      <tr><td><code>erase_raw(key_ptr, key_len)</code> / <code>erase(key)</code></td><td><code>char const*</code>、<code>size_t</code> / 範圍或字面值</td><td>附加二進位刪除墓碑 <code>[0][klen LE32][key]</code> 並遞增 <code>rec_count</code>。</td><td>字面值同樣剝除尾端 NUL；標記為髒狀態。</td></tr>
      <tr><td><code>savepoint()</code> / <code>rollback_to(sp)</code></td><td><code>write_batch_savepoint</code></td><td>O(1) 擷取 <code>{byte_offset, record_count}</code>；當 <code>sp.byte_offset &lt;= current_offset</code> 時 <code>rollback_to(sp)</code> 以 O(1) 復原游標與記錄數。</td><td>自動支撐 <code>mnp::tx::atomic_record(wb)</code> 與 <code>tx::rollback_guard{wb}</code>。</td></tr>
      <tr><td><code>clear()</code> / <code>rollback()</code></td><td><code>void</code></td><td>O(1) 將游標重置回第 12 位元組（清零訊框頭）並清零 <code>rec_count</code>，保留已配置容量以便重用。</td><td><code>rollback()</code> 直接委派予 <code>clear()</code>。</td></tr>
      <tr><td><code>add_record(n = 1u)</code> / <code>mark_dirty()</code></td><td><code>uint_least32_t n</code></td><td>透過 <code>io::print(wb, ...)</code> 串流寫入自訂記錄後手動將 <code>rec_count</code> 增加 <code>n</code>；<code>mark_dirty()</code> 使封框快取失效。</td><td>經由 <code>obuffer_curr</code> 寫入時會自動觸發 <code>mark_dirty()</code>。</td></tr>
      <tr><td><code>record_count()</code>、<code>payload_size()</code>、<code>frame_size()</code>、<code>empty()</code></td><td>查詢函式</td><td>分別回傳邏輯記錄數、<code>total - 12</code> 負載位元組數、<code>12 + payload</code> 總訊框長以及 <code>payload_size() == 0 &amp;&amp; rec_count == 0</code>。</td><td><code>frame_size()</code> 恆 <code>&ge; 12</code>。</td></tr>
      <tr><td><code>seal()</code>、<code>frame_data()</code>、<code>frame_bytes()</code></td><td>封框函式</td><td><code>seal()</code> 寫入小端 <code>psize</code> 與 <code>rec_count</code>，計算 <code>crc32c(bytes[8..end))</code> 並將遮罩值寫入 <code>[0..4)</code>；<code>frame_data()</code>/<code>frame_bytes()</code> 若未封框則自動封框。</td><td><code>seal()</code> 與 <code>frame_data()</code> 支援 <code>consteval</code> 編譯期求值。</td></tr>
      <tr><td><code>verify_frame(first, len)</code></td><td><code>std::byte const*</code>、<code>size_t</code></td><td>檢查 <code>first != nullptr &amp;&amp; len &ge; 12</code>、<code>psize == len - 12</code> 以及 <code>unmask_crc32c(hdr_crc) == crc32c(first + 8, 4 + psize)</code>。</td><td>靜態成員，語義與 <code>operations::tx::verify_batch_frame</code> 一致。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong> <code>seal()</code> 回傳遮罩 <code>uint_least32_t</code> CRC；<code>frame_data()</code> 回傳 <code>char const*</code>；<code>frame_bytes()</code> 回傳 <code>std::byte const*</code>；<code>verify_frame</code> 回傳 <code>bool</code>。</div>
  <div class="throws"><strong>例外：</strong> <code>basic_write_batch</code> 的全部成員函式皆保證 <code>noexcept</code>。</div>
</div>
</div>

<h2 id="commit-operations">4. WAL 批次提交與向量群組提交原語（<code>fast_io::operations::tx</code>）</h2>
<p>批次提交操作位於 <code>fast_io::operations::tx</code>（<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="877">transactional/impl.h</a>），對應之非同步 <code>mnp::async</code> 多載定義於 <a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="5315">positioned_region.h</a>：</p>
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
  <p>命名空間：<code>fast_io::operations::tx</code>。原始碼：<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="880">transactional/impl.h</a>、<a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="5315">positioned_region.h</a>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>batch</td><td><code>basic_write_batch&lt;Alloc&gt;&amp;</code></td><td>待提交批次（經 <code>frame_bytes()</code> 自動封框）並整框寫出。</td><td>接收非常數參考，確保髒批次自動封框。</td></tr>
      <tr><td>first, last</td><td><code>BatchIter</code>（<code>std::contiguous_iterator</code>）</td><td>連續批次範圍，經 64 項堆疊上 <code>write_batch_scatter_span</code> 零複製彙聚為單次 <code>pwritev2</code> / <code>IORING_OP_WRITEV</code> 呼叫。</td><td>空範圍於 <code>mode != none</code> 時仍執行 <code>sync</code>；單批次自動走單框快速路徑。</td></tr>
      <tr><td>out_s / out_p / out_r</td><td><code>OutS</code>（S）/ <code>OutP</code>（P）/ <code>OutR</code>（R）或 <code>mnp::async(...)</code></td><td>目標端或區域。<code>pcommit_batch</code> 將 <code>RWF_DSYNC</code>/<code>RWF_SYNC</code>/<code>RWF_ATOMIC</code> 熔合進單次系統呼叫（非同步時提交單條 <code>IORING_OP_WRITE</code> SQE）。</td><td><code>rcommit_batch*</code> 先驗證整組位元組範圍，未越界才寫入，溢位一律零污染。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> 或 <code>(Off, Anchor)</code></td><td>首框起始座標：<code>P</code> 支援整數、<code>mnp::fpos</code>、<code>beg</code>/<code>cur</code>/<code>end</code>；<code>R</code> 支援非 <code>cur</code> 座標。</td><td>解析後負位移、區域上 <code>seek_cur</code> 或正 <code>seek_end</code> 均於寫入前攔截擲錯。</td></tr>
      <tr><td>mode</td><td><code>durability_mode</code></td><td>隨寫入原子生效或寫入後執行的持久性屏障等級。</td><td><code>pcommit_batches</code> 預設 <code>data_only</code>；其餘 4 個函式預設 <code>none</code>。</td></tr>
      <tr><td>require_torn_safe</td><td><code>bool</code></td><td>是否強制硬體/核心 <code>RWF_ATOMIC</code>（或對齊 2 的冪區域 / <code>file_region</code> 原子寫入）。</td><td>預設 <code>false</code>；不支援時確定性擲錯。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong> <code>commit_batch</code> 回傳寫入訊框位元組數（<code>size_t</code>）；<code>pcommit_batch*</code> 回傳下一位移（<code>intfpos_t</code>）；<code>rcommit_batch*</code> 回傳下一區域位移（<code>size_t</code>）。傳入 <code>mnp::async</code> 時回傳可等待體或 <code>task&lt;...&gt;</code>；<code>verify_batch_frame</code> 回傳 <code>bool</code>。</div>
  <div class="throws"><strong>例外：</strong> <code>verify_batch_frame</code> 為 <code>noexcept</code>；批次提交於負位移、區域溢位（寫入前攔截）、不支援 <code>require_torn_safe</code> 或底層 I/O 失敗時擲出例外。</div>
</div>
</div>

<h2 id="isa-crc32c-persist">5. 多 ISA 硬體加速 Castagnoli CRC32C 與 PMEM 持久化</h2>
<p>於 <a class="src" data-src="include/fast_io_core_impl/operations/transactional/isa_persist_crc32c.h" data-line="1">isa_persist_crc32c.h</a> 與 <a class="src" data-src="include/fast_io_core_impl/intrinsics/crc32.h" data-line="234">crc32.h</a> 中，Castagnoli CRC32C（多項式 <code>0x1edc6f41</code>，反轉值 <code>0x82f63b78</code>）及 PMEM 快取行刷出於編譯期與執行期依架構自動分派：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>子系統</th><th>目標 ISA / 路徑</th><th>硬體分派與核心策略</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>CRC32C</strong></td>
      <td><code>if consteval</code></td>
      <td>編譯期 256 項查找表 <code>crc32c_tb</code>（經 <code>consteval</code> 靜態斷言驗證：<code>crc32c("123456789", 9) == 0xE3069283u</code>）。</td>
    </tr>
    <tr>
      <td><strong>CRC32C</strong></td>
      <td>x86 / x86_64（<a class="src" data-src="include/fast_io_core_impl/intrinsics/crc32.h" data-line="457">crc32.h</a>）</td>
      <td>執行期 CPUID + XCR0 探測依序選用：<strong>VPCLMULQDQ + AVX2</strong>（<code>len &ge; 256</code> 時 256-bit 4 路 128B 無進位摺疊）&rarr; <strong>PCLMULQDQ</strong>（128-bit 4 路 64B 摺疊）&rarr; <strong>SSE4.2</strong> 3 路並行 <code>CRC32Q</code>（192B 條帶經 512B 精簡半位元組移位矩陣 <code>crc32_nibble_shift_matrix</code> 合併後處理 8/4/2/1B 尾部）&rarr; 純量查表。</td>
    </tr>
    <tr>
      <td><strong>CRC32C</strong></td>
      <td>AArch64（<a class="src" data-src="include/fast_io_core_impl/intrinsics/crc32.h" data-line="709">crc32.h</a>）</td>
      <td><code>__ARM_FEATURE_CRC32</code> 或 Linux <code>getauxval(AT_HWCAP)</code> 第 7 位元觸發 3 路 ILP <code>CRC32CX</code>/<code>CRC32CW</code>/<code>CRC32CB</code>（768B 與 192B 平行條帶 + 8/4/1B 尾部）。</td>
    </tr>
    <tr>
      <td><strong>PMEM 刷盤</strong></td>
      <td>x86 / ARM64 / RV64 / PPC64（<a class="src" data-src="include/fast_io_core_impl/operations/transactional/isa_persist_crc32c.h" data-line="169">isa_persist_crc32c.h</a>）</td>
      <td>x86 CPUID leaf 7 依序優先 <code>CLWB</code>（EBX bit 24）&gt; <code>CLFLUSHOPT</code>（bit 23）&gt; <code>CLFLUSH</code> + <code>SFENCE</code>；ARM64 讀取 <code>CTR_EL0</code> 快取行大小並偵測 <code>AT_HWCAP</code> bit 16 選用 <code>DC CVAP</code> &gt; <code>DC CVAC</code> + <code>DSB ISH</code>；RISC-V <code>Zicbom</code> 發射 <code>cbo.clean</code> + <code>fence rw, rw</code>；PPC64 發射 <code>dcbst</code>（128B）+ <code>sync</code>。</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="verified-examples">6. 已編譯驗證的 C++26 範例</h2>
<p>以下程式綜合演練 <code>put</code>、<code>erase</code>、<code>savepoint</code>/<code>rollback_to</code>、經 <code>mnp::tx::atomic_record(wb)</code> 的格式化附加、<code>pcommit_batch</code>、Byte 8（<code>rec_count</code>）單位元損毀偵測及非同步向量群組提交 <code>pcommit_batches</code>，並附 GCC 15.2 實測輸出：</p>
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

    // 翻轉訊框頭第 8 位元組（rec_count）之 1 個位元，驗證其受 CRC32C 保護
    disk[8] ^= std::byte{0x01};
    bool ok_corrupt_hdr = tx_ops::verify_batch_frame(disk.data(), disk.size());
    disk[8] ^= std::byte{0x01};

    // 非同步向量群組提交 2 個批次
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
<script type="text/x-code" data-lang="text" data-title="實測輸出 (g++ -std=c++26 -O2 -I include -pthread)">
before_rb_cnt=3 final_cnt=2 payload_bytes=31 frame_bytes=43 masked_crc=0xc37dd6f5 next_off=43 verify_ok=1 verify_after_bitflip=0 grp_end=89
</script>
`
});
