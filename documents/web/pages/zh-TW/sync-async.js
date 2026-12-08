FIO.page('zh-TW', 'sync-async', {
  title: '同步與非同步指示器 (mnp::async)',
  lead: '同步執行是 fast_io 所有協定的強制基準；mnp::async 將任意受支援的端點或運算元提升為惰性協程任務，其中間觀測點構成嚴格的因果偏序。',
  badges: [
    { kind: 'info', text: '觀測點偏序 DAG' },
    { kind: 'ok', text: '零成本同步基準' }
  ],
  html: String.raw`
<div class="callout note"><strong>在應用程式中使用 fast_io？</strong>請參閱使用者指南：<a href="#/tut-async">非同步 I/O 使用指南</a></div>
<h2 id="sync-vs-async">1. 同步基準 vs <code>mnp::async</code></h2>
<p>在 <code>fast_io</code> 中，所有操作預設為同步內聯執行，無任何協程幀配置。使用 <code>fast_io::mnp::async</code> 包裹端點或運算元後，<code>io::print</code>、<code>io::pprint</code>、<code>io::rprint</code>、<code>io::scan</code> 與 <code>io::transmit</code> 會透過 <code>has_async_intent</code> 自動切換至非同步分派（<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2106">operations.h</a>）：</p>
<ul>
  <li><strong>同步呼叫</strong>：於呼叫端執行緒內聯完成，直接回傳 <code>void</code> / <code>intfpos_t</code> / <code>size_t</code> / <code>bool</code> / <code>transmit_result</code>。</li>
  <li><strong>非同步呼叫</strong>：回傳可重定位的 <code>fast_io::async::task&lt;R&gt;</code>。可在邊界處用 <code>.get()</code> 同步匯合，在協程內用 <code>co_await</code> 暫停，或以 <code>fast_io::async::wait_all</code> / <code>wait_all_range</code> 批次執行。</li>
</ul>

<h2 id="interactive-anim">2. 深度動畫：觀測點偏序、泳道與提交環</h2>
<p>切換 4 種真實情境（定位寫入、協程計算 + 寫入、<code>wait_all</code> 平行讀取、雙層轉碼器 <code>transmit</code>），比較 OS 核心環與使用者態執行緒池，修改位移或注入錯誤以即時檢驗因果健全性：</p>
<div class="fio-widget" data-widget="async-anim" data-config='{"scenario":"positioned"}'></div>

<h2 id="api-reference">3. 完整 API 與逐參數說明</h2>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <auto... Indices, typename T>
[[nodiscard]] inline constexpr auto async(T &&value);
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::manipulators</code>（別名 <code>fast_io::mnp</code>）。原始碼：<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2106">operations.h</a>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>Indices...</td><td><code>auto...</code>（<code>valid_point_selector</code>）</td><td>選填編譯期非型別範本參數（序號或裝置列舉點標籤），指定要公開為可等待控制代碼的中間觀測點。</td><td>為空時預設選取端點的全部階段（<code>whole_endpoint</code>）。</td></tr>
      <tr><td>value</td><td><code>T&amp;&amp;</code>（<code>capturable</code>）</td><td>欲非同步化的裝置端點或運算元。左值採借用，右值則移入非同步操作幀。</td><td>不可對已經過包裹的 <code>annotated_operand</code> 重複套用 <code>mnp::async</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong> <code>basic_async&lt;point_selection&lt;Indices...&gt;, T&gt;</code>，完整保留 <code>value</code> 的擁有權類別。</div>
  <div class="throws"><strong>例外：</strong> 建構時若 <code>T</code> 可無例外移動或借用則為 <code>noexcept</code>；實際 I/O 或越界錯誤於 <code>co_await</code> 或 <code>.get()</code> 時拋出。</div>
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
  <p>命名空間：<code>fast_io::async</code>。原始碼：<a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="3579">positioned_region.h</a>。將所有非同步任務合併單次批次提交並等待全部完成。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>jobs...</td><td><code>Jobs&amp;&amp;...</code></td><td>零個或多個非同步操作控制代碼 / <code>task</code>，並行驅動至完成。</td><td>支援在父協程排程迴圈內安全巢狀呼叫。</td></tr>
      <tr><td>first, last</td><td><code>Iter</code>（連續/隨機迭代器）</td><td>同質非同步操作的半開區間 <code>[first, last)</code>，適用於批次提交或 WAL 群組提交。</td><td>若 <code>first == last</code> 則 O(1) 立即返回。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong> <code>void</code>。返回時所有子操作的寫入或讀取皆已完成。</div>
  <div class="throws"><strong>例外：</strong> 若任一子任務失敗，透過 C++ 例外或 <code>-fherbceptions</code> 向上傳播首個錯誤。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename Function>
[[nodiscard]] inline auto invoke(Function &&function) FAST_IO_ASYNC_THROWS;
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::async</code>。原始碼：<a class="src" data-src="include/fast_io_freestanding_impl/async/blocking.h" data-line="200">blocking.h</a>。將同步可呼叫物件卸載至工作池並回傳 <code>task&lt;R&gt;</code>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>function</td><td><code>Function&amp;&amp;</code>（可呼叫物件）</td><td>於背景工作執行緒執行之函式或 Lambda（常見如呼叫 <code>parallel_sort</code> 或阻塞介面）。</td><td>捕獲的參考在任務完成前必須持續有效。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong> <code>fast_io::async::task&lt;std::invoke_result_t&lt;Function&amp;&gt;&gt;</code>。</div>
  <div class="throws"><strong>例外：</strong> <code>function()</code> 所拋出的例外將於 <code>co_await</code> 或 <code>.get()</code> 時轉傳。</div>
</div>
</div>

<h2 id="point-states">4. 觀測點偏序 (<span class="math">P, &lt;</span>) 與 <code>point_state</code> 全列舉</h2>
<p>每個非同步操作皆將執行切分為交替的同步與非同步區段：<em>Sync Issue &rarr; start(p<sub>1</sub>) &rarr; Async Segment 1 &rarr; resume &rarr; Sync Bridge &rarr; start(p<sub>2</sub>) &rarr; … &rarr; Terminal Join</em>（<a class="src" data-src="include/fast_io_core_impl/concepts/async.h" data-line="5">async.h</a>）：</p>
<table>
  <thead><tr><th><code>fast_io::async::point_state</code></th><th>含義</th></tr></thead>
  <tbody>
    <tr><td><code>unreached</code></td><td>該點存在於任務 DAG 中，但執行尚未到達其發起點。</td></tr>
    <tr><td><code>submitted</code></td><td>請求已進入提交環或執行緒池佇列，等待核心或工作執行緒提取。</td></tr>
    <tr><td><code>started</code></td><td>該點已開始執行；因果保證其所有前驅點皆已提交或跳過。</td></tr>
    <tr><td><code>pending</code></td><td>非同步區段執行中，協程處於暫停等待完成狀態。</td></tr>
    <tr><td><code>complete</code></td><td>區段成功完成，下游相依點可開始執行。</td></tr>
    <tr><td><code>unused</code></td><td>靜態或動態略過該觀測點（於因果檢查中等同前驅滿足）。</td></tr>
    <tr><td><code>failed</code></td><td>發生錯誤，後續相依點保持未達/略過並將錯誤傳回呼叫端。</td></tr>
    <tr><td><code>unavailable</code></td><td>選用的端點或後端不支援此觀測點。</td></tr>
  </tbody>
</table>

<h2 id="examples">5. 編譯並實測驗證的範例</h2>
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
