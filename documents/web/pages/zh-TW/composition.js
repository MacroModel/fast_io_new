FIO.page('zh-TW', 'composition', {
  title: '非同步 × 多執行緒 × 交易式組合指示器',
  lead: '說明 fast_io 如何將 mnp::async、mnp::parallel* 與 mnp::tx::* 三個正交執行軸自由疊加於 Stream、Positioned 與 Region 端點之上，並於派發期正規化為單一執行計畫。',
  badges: [
    { kind: 'accent', text: 'async × parallel × tx' },
    { kind: 'info', text: '規範化正規處理' },
    { kind: 'ok', text: '正交無衝突組合' }
  ],
  html: String.raw`
<div class="callout note"><strong>在應用程式中使用 fast_io？</strong>請參閱使用者指南：<a href="#/tut-combining">組合非同步、平行與交易</a></div>
<h2 id="overview">1. SRP 端點之上的三個正交執行維度</h2>
<p>在 <code>fast_io</code> 中，I/O 端點模型（Stream、Positioned、Region）決定位元組寫往<em>何處</em>，而 <code>fast_io::mnp</code> 命名空間內的指示器（Indicator）則獨立配置三個正交執行維度：</p>
<ul>
  <li><strong>時間維度（<code>mnp::async</code>）</strong>：將阻塞等待提升為延遲求值的協程工作，使其觀察點構成滿足因果偏序 <code>(P, &lt;)</code>（<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2106">operations.h</a>）。</li>
  <li><strong>並行維度（<code>mnp::parallel*</code>）</strong>：繫結工作竊取執行緒池（如 <code>work_stealing_pool</code>）與分片/粒度原則，對格式化運算、化簡（Reduce）、轉碼與無游標分片寫入進行並行化（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="1958">parallel_io.h</a>）。</li>
  <li><strong>安全與持久維度（<code>mnp::tx::*</code>）</strong>：合成 <code>tx_spec</code> 規格旗標，提供預檢越界全額回滾（<code>atomic_record</code>）、防撕裂保證（<code>torn_safe</code>）與寫入刷盤屏障（<code>dsync</code>、<code>fsync</code>、<code>fullfsync</code>、<code>persist</code>）（<a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="232">transactional_io.h</a>）。</li>
</ul>

<h2 id="combo-region-anim">2. 深度互動動畫：有界 Region × 並行 × 非同步 × 原子記錄</h2>
<p>觀察向受 <code>mnp::tx::atomic_record</code> 保護的有界 <code>oregion_view</code> 寫入格式化項目、經執行緒池並行分片並由 <code>mnp::async</code> 掛起等待的完整 6 階段管線。您可自由切換各指示器開關、重排包裝順序或注入容量溢位：</p>
<div class="fio-widget" data-widget="combo-anim" data-config='{"mode":"region","async":true,"parallel":true,"tx":true}'></div>

<h2 id="commutativity">3. 包裝可交換性與規範化形式</h2>
<p>在統一操作派發器內部，不論呼叫端在程式碼中以何種順序巢狀包裹指示器，皆會抽取各軸設定並正規化為統一的邏輯階層：</p>
<div class="callout info">
  <div class="callout-title">規範執行包裝階層</div>
  <code>basic_async&lt;point_selection&lt;...&gt;, basic_parallel_hint&lt;Scheduler, basic_tx_endpoint&lt;tx_spec{...}, Device&gt;&gt;&gt;</code>
</div>
<p>其中同軸內的多個 <code>mnp::tx::*</code> 裝飾器會於建構期透過位元 <code>tx_spec::operator|</code> 立即折疊合併，因此對調 <code>dsync</code> 與 <code>atomic_record</code> 的順序將產生完全相同的 C++ 型別（可用 <code>static_assert(std::same_as&lt;...&gt;)</code> 編譯期驗證）。跨執行軸（<code>async</code>、<code>parallel</code>、<code>tx</code>）組合時，外層包裹型別保留呼叫語法，但在 <code>io::rprint</code> / <code>io::pprint</code> 派發期都會正規化為一致的執行期行為、位元組輸出與溢位回滾保證。</p>

<h2 id="combo-positioned-anim">4. 深度互動動畫：Positioned 檔案非同步 × 持久化</h2>
<p>當向磁碟定位端點（Positioned <code>P</code> 模型）追加寫入預寫日誌（WAL）頁框或稽核記錄而無需多執行緒計算分片時，可將 <code>mnp::async</code> 與 <code>mnp::tx::dsync</code> 組合搭配：</p>
<div class="fio-widget" data-widget="combo-anim" data-config='{"mode":"positioned","async":true,"parallel":false,"tx":true}'></div>

<h2 id="api-reference">5. 組合指示器簽名與完整參數表</h2>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <auto... Indices, typename T>
[[nodiscard]] inline constexpr auto mnp::async(T &&value);
</script>
<div class="api-body">
  <p>將任意裸端點或已包裹並行/交易指示器的端點提升為可 <code>co_await</code> 的非同步操作，並依 <code>Indices...</code> 選定暴露觀察點。來源標頭檔：<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2106">operations.h</a>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 備註</th></tr></thead>
    <tbody>
      <tr><td>Indices...</td><td><code>auto...</code>（非型別樣板參數）</td><td>於 <code>point_selection&lt;Indices...&gt;</code> 中選定欲公開的中間觀察點索引或列舉標籤。</td><td>留空代表涵蓋該端點預設的所有觀察點。</td></tr>
      <tr><td>value</td><td><code>T&amp;&amp;</code>（符合 <code>capturable</code>）</td><td>目標端點（含 <code>basic_parallel_hint</code> / <code>basic_tx_endpoint</code>）或運算元；左值借用參考，右值移動進操作框。</td><td>請勿對同一軸重複包覆兩層 <code>mnp::async</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>傳回值：</strong><code>basic_async&lt;point_selection&lt;Indices...&gt;, T&gt;</code>。</div>
  <div class="throws"><strong>例外狀況：</strong>建構期僅反映 <code>T</code> 移動或複製例外；實際 I/O 或越界錯誤於 <code>co_await</code> 或呼叫 <code>.get()</code> 時拋出。</div>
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
  <p>為並行分片格式化、前綴和偏移規劃或區間化簡繫結執行緒池排程器與親和分塊策略（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="1958">parallel_io.h</a>）。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 備註</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>Sched&amp;</code>（<code>fast_io::parallel::scheduler</code>）</td><td>排程器物件（如 <code>work_stealing_pool</code>），提供背景工作執行緒與竊取佇列。</td><td>與 <code>mnp::async</code> 合用時其生命週期須覆蓋工作完成。</td></tr>
      <tr><td>part</td><td><code>Partitioner&amp;</code>（<code>affinity_partitioner</code>）</td><td>快取重用結構，記憶各分片上次執行的執行緒/CCX 位置，提升重複執行局部性。</td><td>僅 <code>parallel_affinity</code> 需傳入。</td></tr>
      <tr><td>ep</td><td><code>Ep&amp;&amp;</code></td><td>底層端點或已包裹之 <code>basic_tx_endpoint</code> / <code>basic_async</code> 配接器。</td><td>完美轉發存入 <code>basic_parallel_hint</code>。</td></tr>
      <tr><td>chunk_size</td><td><code>::std::size_t</code></td><td>每個任務的最小項目或位元組粒度下限，避免過細竊取引發排程負擔。</td><td><code>0u</code> 啟用工作竊取自適應切分。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>傳回值：</strong><code>basic_parallel_hint&lt;Sched*, Ep&gt;</code>（或親和策略包裝型別）。</div>
  <div class="throws"><strong>例外狀況：</strong>包裝建構期嚴格 <code>noexcept</code>；工作執行緒例外於匯合或等待點重新拋出。</div>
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
  <p>施加交易式邊界檢查（<code>atomic_record</code>）與持久落盤屏障（<code>dsync</code> 為 <code>data_only</code>、<code>fsync</code> 為 <code>full_metadata</code>、<code>fullfsync</code> 為 <code>full_physical</code>、<code>persist</code> 為持久記憶體）。標頭檔：<a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="344">transactional_io.h</a>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 備註</th></tr></thead>
    <tbody>
      <tr><td>Mode</td><td><code>fast_io::tx::durability_mode</code></td><td>樣板列舉參數：<code>none</code>、<code>data_only</code>、<code>full_metadata</code>、<code>full_physical</code>、<code>pmem_persist</code>。</td><td><code>dsync</code> 固定採用 <code>data_only</code>。</td></tr>
      <tr><td>ep</td><td><code>Ep&amp;&amp;</code></td><td>端點或現存包裝；若已是 <code>basic_tx_endpoint</code> 則直接透過 <code>tx_spec::operator|</code> 原地合併旗標。</td><td>所有 <code>mnp::tx::*</code> 之間滿足嚴格交換律。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>傳回值：</strong><code>basic_tx_endpoint&lt;Spec, UnwrappedEp&gt;</code>。</div>
  <div class="throws"><strong>例外狀況：</strong>建構期 <code>noexcept</code>；超出區域容量的原子記錄於寫入任何位元組前直接拋出例外中止。</div>
</div>
</div>

<h2 id="decision-matrix">6. 組合與順序選擇決策表</h2>
<table>
  <thead><tr><th>工作負載</th><th>SRP 模型</th><th>建議組合方式</th><th>原因說明</th></tr></thead>
  <tbody>
    <tr><td>記憶體 / mmap 緩衝區之多項目並行寫入與邊界保護</td><td>Region（<code>R</code>）</td><td><code>mnp::async(mnp::parallel(pool, mnp::tx::atomic_record(reg)))</code></td><td>無游標競爭，依前綴和偏移多核並發寫入；容量不足維持 0 位元組寫入；支援非同步等待。</td></tr>
    <tr><td>資料庫 WAL 日誌框架或稽核記錄寫入落盤</td><td>Positioned（<code>P</code>）</td><td><code>tx_ops::pcommit_batch(wb, pf, off, durability_mode::data_only)</code> 或 <code>mnp::async(mnp::tx::dsync(pf))</code></td><td>顯式偏移定位、CRC32C 遮罩校驗與純資料刷盤屏障，免除不必要之中繼資料同步。</td></tr>
    <tr><td>泛型函式庫跨層疊加包裝</td><td>任意 <code>P</code> / <code>R</code></td><td><code>async</code> / <code>parallel</code> / <code>tx</code> 任意巢狀順序</td><td>派發端於執行前統一正規化，各層函式只需關心自身職責即可安全組合。</td></tr>
    <tr><td>單純標量寫入或極熱窄串流</td><td>Stream（<code>S</code>）</td><td>裸呼叫 <code>io::print(obf, val)</code>（不加指示器）</td><td>維持零協程框架、零執行緒池調度負擔。</td></tr>
  </tbody>
</table>

<h2 id="verified-combo">7. 已編譯執行的完整三軸組合範例（Region + Parallel + Async + WAL）</h2>
<p>以下獨立 C++26 程式已在 HEAD <code>8eb2fcdc</code> 上實測編譯與執行通過：同時展示（1）<code>mnp::tx::*</code> 折疊以 <code>static_assert(std::same_as&lt;...&gt;)</code> 驗證型別不變性；（2）三種跨軸包裝順序呼叫 <code>io::rprint</code> 輸出一致且溢位零污染；（3）串聯 <code>par::parallel_reduce</code>、非同步 <code>mnp::tx::dsync</code> 寫檔與 CRC32C WAL <code>tx::write_batch</code> 驗證。</p>
<script type="text/x-code" data-lang="cpp" data-title="三軸組合 + WAL 批次提交驗證程式 (C++26)">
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

    // 多個 mnp::tx::* 裝飾器於建構期即摺疊為同一 tx_spec 型別
    auto t1 = mnp::tx::dsync(mnp::tx::atomic_record(reg));
    auto t2 = mnp::tx::atomic_record(mnp::tx::dsync(reg));
    static_assert(std::same_as<decltype(t1), decltype(t2)>, "tx_spec 滿足型別級別交換律");

    // 跨軸包裝順序雖不同，派發執行結果完全一致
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

    // 原子記錄溢位中止測試：零位元組毀損
    bool overflow_caught = false;
    alignas(16) char small_buf[8]{'#','#','#','#','#','#','#','#'};
    fast_io::oregion_view small_reg{small_buf, sizeof(small_buf)};
    try
    {
        io::rprint(mnp::async(mnp::parallel(pool, mnp::tx::atomic_record(small_reg))), 0u, "[10]", "[20]", "[30]").get();
    }
    catch (...) { overflow_caught = true; }
    io::println("overflow_caught=", overflow_caught, " untouched=", std::string_view(small_buf, sizeof(small_buf)));

    // 並行化簡 + 非同步 dsync 定位寫 + CRC32C WAL write_batch 提交與校驗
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
<script type="text/x-code" data-lang="sh" data-title="實測標準輸出 (g++ 15.2 -std=c++26 -O2)">
same_tx_type=1
o1=[10][20][30][40] bytes=16
o2=[10][20][30][40] bytes=16
o3=[10][20][30][40] bytes=16
overflow_caught=1 untouched=########
pend=16 wal_len=53 rec=2 crc_ok=1 byte_sum=1130
</script>
`
});
