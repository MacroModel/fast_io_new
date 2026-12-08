FIO.page('zh-TW', 'dsal', {
  title: '內建零相依容器 (DSAL)',
  lead: '在獨立（freestanding）與宿主建置環境中直接使用 fast_io::vector、string、array、deque、list、span 與 index_span，無需引入肥大的 STL 標頭檔。',
  badges: [
    { text: '<fast_io_dsal/*.h>', kind: 'info' },
    { text: '支援獨立環境 (Freestanding)', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="overview">1. 可用的 DSAL 容器標頭檔</h2>
<p><code>fast_io</code> 的資料結構抽象層（DSAL）於 <code>&lt;fast_io_dsal/*.h&gt;</code> 提供了一系列編譯極快且輕量的容器與檢視，在獨立核心程式、嵌入式目標與宿主 C++20/26 應用中行為完全一致。不同於標準函式庫容器會間接拉入數千行語系、迭代器除錯與例外處理管線，每個 DSAL 標頭檔只包含該單一容器真正需要的最小程式碼：</p>
<ul>
  <li><strong>字串與檢視</strong>：<code>&lt;fast_io_dsal/string.h&gt;</code>（<code>fast_io::string</code>、<code>u8string</code>、<code>u16string</code>、<code>u32string</code>、<code>wstring</code>）與 <code>&lt;fast_io_dsal/string_view.h&gt;</code>（<code>fast_io::string_view</code>、<code>fast_io::cstring_view</code>）。</li>
  <li><strong>序列容器</strong>：<code>&lt;fast_io_dsal/vector.h&gt;</code>（<code>fast_io::vector&lt;T&gt;</code>）、<code>&lt;fast_io_dsal/array.h&gt;</code>（<code>fast_io::array&lt;T, N&gt;</code>）、<code>&lt;fast_io_dsal/deque.h&gt;</code>（<code>fast_io::deque&lt;T&gt;</code>）、<code>&lt;fast_io_dsal/list.h&gt;</code>（<code>fast_io::list&lt;T&gt;</code>）與 <code>&lt;fast_io_dsal/forward_list.h&gt;</code>。</li>
  <li><strong>無所有權切片檢視</strong>：<code>&lt;fast_io_dsal/span.h&gt;</code>（<code>fast_io::span&lt;T&gt;</code>）以及提供定長邊界檢查的 <code>&lt;fast_io_dsal/index_span.h&gt;</code>（<code>fast_io::index_span&lt;T, N&gt;</code>）。</li>
  <li><strong>配接器與工具</strong>：<code>&lt;fast_io_dsal/stack.h&gt;</code>、<code>&lt;fast_io_dsal/queue.h&gt;</code>、<code>&lt;fast_io_dsal/priority_queue.h&gt;</code>、<code>&lt;fast_io_dsal/bitvec.h&gt;</code>、<code>&lt;fast_io_dsal/tuple.h&gt;</code> 與 <code>&lt;fast_io_dsal/str_btree_set.h&gt;</code>。</li>
</ul>
<p>每個動態配置記憶體的容器亦在 <code>fast_io::tlc::*</code> 命名空間下附帶執行緒區域快取配置器版本（例如 <code>fast_io::tlc::vector</code> 或 <code>fast_io::tlc::string</code>），可在多執行緒競爭負載下降低配置瓶頸。</p>

<h2 id="construction-printing">2. 建構與直接搭配 fast_io 輸出</h2>
<p><code>fast_io::string</code>、<code>fast_io::string_view</code> 與 <code>fast_io::cstring_view</code> 可直接傳入 <code>fast_io::io::print</code> / <code>io::println</code> 進行輸出；使用 <code>fast_io::concat_fast_io(args...)</code> 更能在完全不引入 <code>&lt;string&gt;</code> 的前提下，依精確預估長度一次配置記憶體並串接為 <code>fast_io::string</code>。</p>
<p>針對序列容器與切片（<code>vector</code>、<code>array</code>、<code>deque</code>、<code>list</code>、<code>span</code>、<code>index_span</code>），透過範圍檢視操控子 <code>fast_io::mnp::rgvw(container, separator)</code> 即可單趟完成所有元素的分隔輸出。</p>

<h3 id="api-dsal">主要型別與參數說明</h3>
<table class="params">
  <thead><tr><th>型別 / 輔助函式</th><th>參數</th><th>意義與呼叫規則</th></tr></thead>
  <tbody>
    <tr>
      <td><code>fast_io::concat_fast_io(args...)</code></td>
      <td><code>args...</code></td>
      <td>將任意可印出引數單次配置並串接為 <code>fast_io::string</code>；請以 <code>concat_fast_io</code> 或 <code>concat_std</code> 取代已棄用的 <code>concat</code>。</td>
    </tr>
    <tr>
      <td><code>fast_io::string_view(ptr, len)</code></td>
      <td><code>ptr, len</code></td>
      <td>字元指標與長度（從 <code>fast_io::string</code> 建立檢視時請明確傳入 <code>str.data(), str.size()</code>）。</td>
    </tr>
    <tr>
      <td><code>fast_io::span&lt;T&gt;(ptr, count)</code></td>
      <td><code>ptr, count</code></td>
      <td>指向連續記憶體元素的指標與個數，支援 <code>.subspan(offset, count)</code> 切片。</td>
    </tr>
    <tr>
      <td><code>fast_io::index_span&lt;T, N&gt;(from_range, rng)</code></td>
      <td><code>fast_io::freestanding::from_range, rng</code></td>
      <td>來源連續範圍，建構時檢查元素數量不得少於 <code>N</code>；長度不足時將擲出例外或中止。</td>
    </tr>
    <tr>
      <td><code>fast_io::mnp::rgvw(rng, sep)</code></td>
      <td><code>rng, sep</code></td>
      <td>任意可疊代容器或 span 及其元素間之分隔字串（結尾不附帶多餘分隔符號）。</td>
    </tr>
  </tbody>
</table>

<h2 id="verified-example">3. 完整可編譯範例（C++26）</h2>
<p>此範例示範利用 <code>concat_fast_io</code> 建立字串、操作 <code>vector</code>、<code>array</code>、<code>deque</code> 與 <code>list</code>、透過 <code>span</code> 與 <code>index_span</code> 切割子範圍，並以 <code>io::println</code> 直接印出全部結果：</p>
<script type="text/x-code">
#include <string_view>
#include <fast_io.h>
#include <fast_io_dsal/array.h>
#include <fast_io_dsal/deque.h>
#include <fast_io_dsal/index_span.h>
#include <fast_io_dsal/list.h>
#include <fast_io_dsal/span.h>
#include <fast_io_dsal/string.h>
#include <fast_io_dsal/string_view.h>
#include <fast_io_dsal/vector.h>

int main() {
    fast_io::string title = fast_io::concat_fast_io("DSAL-", 2026);
    fast_io::string_view vw(title.data(), title.size());

    fast_io::vector<int> vec{10, 20, 30};
    vec.push_back(40);

    fast_io::array<int, 3> arr{7, 8, 9};
    fast_io::deque<int> deq;
    deq.push_back(2);
    deq.push_front(1);
    deq.push_back(3);

    fast_io::list<int> lst;
    lst.push_back(100);
    lst.push_back(200);

    fast_io::span<int> sp(vec.data(), vec.size());
    auto sub = sp.subspan(1, 2);
    fast_io::index_span<int, 2> isp(fast_io::freestanding::from_range, sub);

    fast_io::io::println(
        "title=", title, " vw=", vw, "\n",
        "vec=", fast_io::mnp::rgvw(vec, ", "), "\n",
        "arr=", fast_io::mnp::rgvw(arr, ", "), "\n",
        "deq=", fast_io::mnp::rgvw(deq, ", "), "\n",
        "lst=", fast_io::mnp::rgvw(lst, ", "), "\n",
        "span=", fast_io::mnp::rgvw(sp, "|"),
        " idx_span=", fast_io::mnp::rgvw(isp, "|"));
}
</script>
<p>使用 <code>g++ -std=c++26 -O2 -I include -pthread dsal_demo.cc</code> 編譯並於本地執行輸出：</p>
<pre><code>title=DSAL-2026 vw=DSAL-2026
vec=10, 20, 30, 40
arr=7, 8, 9
deq=1, 2, 3
lst=100, 200
span=10|20|30|40 idx_span=20|30</code></pre>

<h2 id="pitfalls">4. 常見陷阱</h2>
<ul>
  <li><strong>由 <code>fast_io::string</code> 建構 <code>fast_io::string_view</code></strong>：請顯式傳入 <code>(str.data(), str.size())</code> 或搭配 <code>fast_io::freestanding::from_range</code>，避免直接寫成 <code>{str}</code>。</li>
  <li><strong>混用 STL 字串標頭檔時的引入順序</strong>：若同一編譯單元同時引入 <code>&lt;string&gt;</code> / <code>&lt;string_view&gt;</code> 與 <code>&lt;fast_io.h&gt;</code>，請務必先引入 STL 字串標頭檔。</li>
  <li><strong><code>index_span</code> 必須指定標記建構</strong>：與 <code>std::span</code> 不同，<code>fast_io::index_span&lt;T, N&gt;</code> 接受 <code>(fast_io::freestanding::from_range, rng)</code>（會執行長度檢查）或 <code>(fast_io::index_unchecked, ptr)</code>（無檢查版本）。</li>
  <li><strong>依執行緒模型選用預設容器或 <code>fast_io::tlc::*</code></strong>：單執行緒或低頻率配置情境可直接使用 <code>fast_io::vector</code> / <code>fast_io::string</code>；若有多條背景工作執行緒頻繁配置與釋放暫存字串或陣列，請切換為 <code>fast_io::tlc::vector</code> 與 <code>fast_io::tlc::string</code>——其成員函式介面完全相同，但會優先透過執行緒區域快取重用記憶體區塊。</li>
</ul>

<div class="callout note">
  <strong>想了解底層運作原理？</strong> 請閱讀 <a href="#/to-concat">字串轉換與串接</a> 與 <a href="#/architecture">架構總覽</a>，深入認識 DSAL 如何避免拉入龐大的標準程式庫相依性。
</div>
`
});
