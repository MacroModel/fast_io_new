FIO.page('zh-TW', 'overview', {
  title: 'fast_io 文件',
  lead: '面向日常使用與底層原理的現代 C++ I/O 文件。',
  badges: [
    { text: 'C++20', kind: 'info' },
    { text: '純標頭檔', kind: 'ok' }
  ],
  html: String.raw`
<div class="hero">
  <h1 class="hero-title">直接、快速、清晰的 <span class="grad">fast_io</span> 文件</h1>
  <p>純標頭檔 C++20 I/O 函式庫：直接封裝系統呼叫與原生控制碼，支援主控台、檔案、隨機定位、記憶體區域、非同步、多執行緒與交易寫入。</p>
  <div class="hero-actions">
    <a class="btn primary" href="#/quickstart">從開始教學起步 →</a>
    <a class="btn" href="#/cdp-intro">進入開發者文件 →</a>
  </div>
</div>

<div class="stats">
  <div class="stat"><b>純標頭檔</b><span>無需編譯連結靜態庫，含入即可使用</span></div>
  <div class="stat"><b>直連系統控制碼</b><span>跳過多餘全域鎖與額外緩衝拷貝</span></div>
  <div class="stat"><b>一套統一寫法</b><span>主控台、檔案、記憶體與字串共享一致呼叫方式</span></div>
</div>

<h2 id="entry">選擇適合你的文件入口</h2>
<p><code>fast_io</code> 的文件分成兩個互不混雜的板塊：如果你只想用這套函式庫完成讀寫檔案、格式化與並發任務，請走左側<strong>開始教學</strong>；如果你想了解內部架構或擴充自訂型別與裝置，請走右側<strong>開發者文件</strong>。</p>

<div class="entry-grid">
  <a class="entry-card" href="#/quickstart">
    <div class="ec-top"><span class="ec-badge">開始教學 · 面向函式庫使用者</span></div>
    <div class="ec-title">學會用 fast_io 寫程式</div>
    <p>面向日常應用開發者。不要求了解函式庫作者內部術語，直接從最常用的函式與常見任務學起：</p>
    <ul>
      <li>用 <code>io::println</code> 與 <code>io::scan</code> 讀寫標準輸入輸出</li>
      <li>用 <code>mnp::*</code> 控制進位、精度、對齊，以及用 <code>concat_std</code> 串接字串</li>
      <li>開啟檔案、使用帶基準錨點的 <code>pprint</code> 隨機讀寫與記憶體檢視</li>
      <li>依需求開啟非同步、平行與具備崩潰恢復校驗的交易寫入</li>
    </ul>
    <span class="ec-cta">進入開始教學 (#/quickstart) →</span>
  </a>

  <a class="entry-card dev" href="#/cdp-intro">
    <div class="ec-top"><span class="ec-badge">開發者文件 · 面向函式庫與擴充作者</span></div>
    <div class="ec-title">理解設計與擴充機制</div>
    <p>面向希望看懂實作原理、訂製新型別列印與剖析，或接入新硬體與底層後端的開發者：</p>
    <ul>
      <li>為何不用虛函式而採用概念導向實例化程式設計，以及五層標頭檔結構</li>
      <li>概念層級樹、靜態分派網路與編解碼路徑選擇機制</li>
      <li>如何為自訂結構與私有緩衝裝置撰寫擴充接入</li>
      <li>S·P·R 三語義協定、六層檔案棧、數值演算法與形式化驗證</li>
    </ul>
    <span class="ec-cta">進入開發者文件 (#/cdp-intro) →</span>
  </a>
</div>

<h2 id="hello">15 行完成輸出與字串串接</h2>
<p>在宿主環境中含入標準字串標頭檔與 <code>&lt;fast_io.h&gt;</code> 後即可直接執行。下方程式碼已通過 <code>g++ -std=c++26 -O2 -pthread</code> 編譯執行驗證：</p>

<script type="text/x-code" data-lang="cpp" data-title="hello.cc">
#include <string>
#include <string_view>
#include <fast_io.h>

int main()
{
	using namespace fast_io::io;
	std::string name{"fast_io"};
	int year{2026};
	println("Hello, ", name, "! (", year, ")");
	auto text = fast_io::concat_std("lines=", 3, ", ready=true");
	println(text);
}
</script>

<script type="text/x-code" data-lang="text" data-title="實際輸出">
Hello, fast_io! (2026)
lines=3, ready=true
</script>

<h2 id="choose-path">依常見需求直達</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>我想做的事</th><th>推薦閱讀頁面</th><th>所屬板塊</th></tr></thead>
  <tbody>
    <tr><td>把 C++20 編譯器、CMake 與單標頭檔設定好</td><td><a href="#/install">安裝、編譯器與 CMake</a></td><td>開始教學</td></tr>
    <tr><td>列印整數、浮點數、十六進位與表格對齊</td><td><a href="#/tut-output">使用 io::print 輸出</a> · <a href="#/tut-format">格式修飾器 (mnp::*)</a></td><td>開始教學</td></tr>
    <tr><td>在檔案指定位置覆寫內容（含開頭/目前位置/檔尾錨點）</td><td><a href="#/tut-positioned">隨機讀寫與基準位置</a> · <a href="#/memory-file-anim">讀寫動畫</a></td><td>開始教學</td></tr>
    <tr><td>線上勾選修飾器、觀察參數與程式碼效果</td><td><a href="#/playground">程式碼呼叫與效果沙盒</a></td><td>開始教學</td></tr>
    <tr><td>理解編譯期分派網路、概念約束或自訂擴充</td><td><a href="#/cdp-intro">概念導向實例化程式設計</a> · <a href="#/custom-types">自訂型別擴充</a></td><td>開發者文件</td></tr>
  </tbody>
</table>
</div>

<h2 id="basics">開始前最值得記住的四件事</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>常見疑問</th><th>在 fast_io 中的做法</th><th>參考頁面</th></tr></thead>
  <tbody>
    <tr><td>需要連結靜態庫或動態庫嗎？</td><td>不需要。<code>fast_io</code> 是純標頭檔函式庫，只需把 <code>include/</code> 加入編譯器標頭檔搜尋路徑即可。</td><td><a href="#/install">安裝與 CMake</a></td></tr>
    <tr><td>為何 <code>std::string</code> 要寫在 <code>&lt;fast_io.h&gt;</code> 前面？</td><td>這樣函式庫在編譯期就能直接支援標準函式庫字串型別，而不會強制綁定所有標準函式庫標頭檔。</td><td><a href="#/quickstart">快速上手</a></td></tr>
    <tr><td>為何文件中都寫 <code>fast_io::concat_std</code>？</td><td>舊名稱 <code>fast_io::concat</code> 已棄用，日常串接請直接使用 <code>concat_std</code> 或 <code>concat_fast_io</code>。</td><td><a href="#/tut-strings">字串串接</a></td></tr>
    <tr><td>讀寫發生錯誤時如何回報？</td><td>統一拋出 <code>fast_io::error</code> 例外，也可以透過 <code>io::scan</code> 的條件回傳值檢查是否剖析成功。</td><td><a href="#/tut-input">使用 io::scan 讀取</a></td></tr>
  </tbody>
</table>
</div>

<h2 id="platforms">支援的環境與編譯器</h2>
<p><code>fast_io</code> 基於現代 C++20 及更新標準設計，既可用於一般桌面與伺服器程式，也能在不依賴作業系統執行時期的裸機或核心環境中運作。</p>
<div class="table-wrap">
<table>
  <thead><tr><th>項目</th><th>支援範圍</th><th>說明</th></tr></thead>
  <tbody>
    <tr><td>C++ 標準</td><td>C++20 及以上</td><td>建議使用 GCC <code>&ge; 15</code>、Clang <code>&ge; 21</code> 或 MSVC 最新版</td></tr>
    <tr><td>執行環境</td><td>Linux / Windows 宿主環境及 Freestanding</td><td>核心格式化與記憶體區域操作不依賴堆積配置或標準庫執行時期</td></tr>
    <tr><td>建置系統</td><td>CMake <code>&ge; 3.15</code> 或直接加入含入目錄</td><td>純標頭檔函式庫，加入 <code>include/</code> 路徑即可編譯</td></tr>
  </tbody>
</table>
</div>

<h2 id="next-steps">建議閱讀順序</h2>
<div class="grid-3">
  <a class="card link" href="#/tut-output">
    <h4>1. 主控台與格式化</h4>
    <p>學會使用 <code>println</code>、<code>scan</code> 與 <code>mnp::hex</code> / <code>fixed</code> / <code>width</code>，告別 <code>std::cout</code> 繁瑣狀態旗標。</p>
  </a>
  <a class="card link" href="#/tut-files">
    <h4>2. 檔案、錨點與記憶體區</h4>
    <p>開啟原生檔案控制碼，用帶 <code>mnp::beg</code>/<code>cur</code>/<code>end</code> 錨點的 <code>pprint</code> 修改指定位置或檢視切片。</p>
  </a>
  <a class="card link" href="#/tut-async">
    <h4>3. 非同步、平行與交易</h4>
    <p>只需把 <code>mnp::async</code>、<code>mnp::parallel</code> 或 <code>mnp::tx::durable</code> 放進參數列表，依需求疊加進階保障。</p>
  </a>
</div>
<ol class="steps">
  <li><strong>確認環境與第一個程式：</strong>查看 <a href="#/install">安裝與編譯器要求</a>，執行 <a href="#/quickstart">快速上手</a>；若過去習慣 <code>std::cout</code> 或 <code>{fmt}</code>，可順便瀏覽 <a href="#/migrating">遷移指南</a>。</li>
  <li><strong>掌握輸入輸出、格式與字串：</strong>依序閱讀 <a href="#/tut-output">輸出</a>、<a href="#/tut-input">輸入</a>、<a href="#/tut-format">mnp::* 修飾器</a> 與 <a href="#/tut-strings">字串串接與轉換</a>。</li>
  <li><strong>處理檔案、記憶體區域與進階任務：</strong>閱讀 <a href="#/tut-files">檔案操作</a> 與 <a href="#/tut-positioned">隨機定位與基準錨點</a>，需要非同步、平行或持久交易時再開啟 <a href="#/tut-async">非同步指南</a>、<a href="#/tut-parallel">平行指南</a> 與 <a href="#/tut-transactions">交易指南</a>。</li>
  <li><strong>需要深入擴充時切換側欄：</strong>隨時點擊左上角導覽列頂端的「開發者文件」按鈕，系統性閱讀概念圖譜、協定介面與內部演算法。</li>
</ol>
`
});
