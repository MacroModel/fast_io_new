FIO.page('zh-TW', 'api-index', {
  title: '完整公開 API 索引',
  lead: '收錄並支援即時檢索由 fast_io 模組介面分割檔自動擷取的 1,399 個公開函式、操縱器、執行指示器、概念、CPO 客製化點與型別定義。',
  badges: [
    { kind: 'accent', text: '1,399 個公開符號' },
    { kind: 'info', text: '23 個 .inc 匯出分區' },
    { kind: 'ok', text: '原始碼自動擷取' }
  ],
  html: String.raw`
<h2 id="interactive-explorer">1. 全量可搜尋 API 瀏覽器</h2>
<p>下方互動檢索表載入了 <a class="src" data-src="documents/web/tools/gen-api-index.mjs" data-line="1">gen-api-index.mjs</a> 從 <a class="src" data-src="share/fast_io/fast_io_inc/core.inc" data-line="1">share/fast_io/fast_io_inc/</a> 全部 C++20 模組匯出分割檔自動擷取的 <code>1,399</code> 筆公開符號。可依關鍵字、類別（<code>function</code>、<code>manip</code>、<code>concept</code>、<code>cpo</code>、<code>type</code>、<code>alias</code>）或完整命名空間即時篩選並跳轉至對應文件章節：</p>
<div class="fio-widget" data-widget="api-index" data-config='{}'></div>

<h2 id="pre-filtered-print">2. 預設篩選視圖：<code>print</code> / 定位 / 區域輸出家族</h2>
<p>亦可在嵌入 <code>api-index</code> 時透過 <code>data-config='{"q":"print"}'</code>（以及選用的 <code>kind</code> / <code>ns</code>）鎖定特定操作家族，如下方聚焦 <code>print</code>、<code>pprint</code>、<code>rprint</code>、<code>print_reserve_size</code> 與 <code>parallel_feeder_print</code>：</p>
<div class="fio-widget" data-widget="api-index" data-config='{"q":"print"}'></div>

<h2 id="generation-pipeline">3. 索引擷取與分類流程</h2>
<ol class="steps">
  <li><strong>掃描模組分割檔</strong>：<code>gen-api-index.mjs</code> 走訪 <code>share/fast_io/fast_io_inc/</code> 下全部 <code>23</code> 個 <code>.inc</code> 檔案，收集每條 <code>using ::fast_io::...</code> 匯出宣告及精確檔案行號。</li>
  <li><strong>概念與 CPO 交叉比對</strong>：腳本預先載入 <code>data/concepts.js</code>，將概念（146 項）與 ADL 客製化點（83 項）精準區隔於一般函式（247 項）、操縱器/指示器（151 項）、型別/樣板（767 項）及命名空間別名（5 項）。</li>
  <li><strong>文件路由對應</strong>：每個公開符號均對齊 48 篇文件中的權威章節，產生可完全離線載入的 <code>data/api.js</code>（無未對應符號）。</li>
</ol>

<h2 id="module-partitions">4. 模組分區 <code>.inc</code> 匯出群組總覽</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>模組分區</th><th>對應檔案</th><th>匯出功能與代表符號</th><th>文件連結</th></tr></thead>
  <tbody>
    <tr><td><code>core</code></td><td><a class="src" data-src="share/fast_io/fast_io_inc/core.inc" data-line="1">core.inc</a>, <a class="src" data-src="share/fast_io/fast_io_inc/core/allocation.inc" data-line="1">allocation.inc</a></td><td>獨立位元/位元組原語、<code>io_reserve_type</code>、<code>mnp::*</code> 格式化代數、<code>parallel::*</code>、<code>mnp::tx::*</code>、配置器與 <code>parse_code</code>。</td><td><a href="#/manipulators">操縱器代數</a>、<a href="#/custom-types">自訂型別</a>、<a href="#/parallel">多執行緒</a></td></tr>
    <tr><td><code>freestanding</code></td><td><a class="src" data-src="share/fast_io/fast_io_inc/freestanding.inc" data-line="1">freestanding.inc</a></td><td>緩衝檢視（<code>ibuffer_view</code>、<code>obuffer_view</code>）、區域檢視（<code>basic_*region_view</code>）、轉碼器、序列化與 <code>fast_io::tx::write_batch</code>。</td><td><a href="#/region">Region (R)</a>、<a href="#/tx-batch">WAL 批次</a>、<a href="#/transcode">編碼轉換</a></td></tr>
    <tr><td><code>io</code> 與 <code>io_buffer</code></td><td><a class="src" data-src="share/fast_io/fast_io_inc/io.inc" data-line="1">io.inc</a>, <a class="src" data-src="share/fast_io/fast_io_inc/io_buffer.inc" data-line="1">io_buffer.inc</a></td><td>高階外觀（<code>print</code>、<code>pprint</code>、<code>rprint</code>、<code>scan</code>、<code>to</code>、<code>concat_fast_io</code>、<code>transmit</code>）、<code>mnp::async</code>、<code>basic_io_buffer</code>、<code>ibuf_file</code>、<code>obuf_file</code>。</td><td><a href="#/print">print</a>、<a href="#/scan">scan</a>、<a href="#/to-concat">to 與 concat</a>、<a href="#/transmit">transmit</a>、<a href="#/buffers">緩衝區</a></td></tr>
    <tr><td><code>hosted</code> 與 <code>host/*</code></td><td><a class="src" data-src="share/fast_io/fast_io_inc/hosted.inc" data-line="1">hosted.inc</a>, <a class="src" data-src="share/fast_io/fast_io_inc/host/posix.inc" data-line="1">posix.inc</a>, <a class="src" data-src="share/fast_io/fast_io_inc/host/win32.inc" data-line="1">win32.inc</a>, <a class="src" data-src="share/fast_io/fast_io_inc/host/nt.inc" data-line="1">nt.inc</a></td><td>作業系統控制代碼、POSIX/Win32/NT 觀察器、目錄走訪、檔案載入器、<code>establish_file_region</code>、並行管線描述子與非同步排程器。</td><td><a href="#/device-layers">裝置分層</a>、<a href="#/tut-files">檔案系統</a>、<a href="#/async-backends">非同步後端</a></td></tr>
    <tr><td><code>device</code></td><td><a class="src" data-src="share/fast_io/fast_io_inc/device.inc" data-line="1">device.inc</a></td><td>宿主具體裝置：<code>native_file</code>、<code>native_pipe</code>、<code>native_socket_file</code>、<code>dir_file</code> 與標準主控台串流。</td><td><a href="#/tut-files">檔案</a>、<a href="#/net-ipc">網路與 IPC</a></td></tr>
    <tr><td><code>crypto</code></td><td><a class="src" data-src="share/fast_io/fast_io_inc/crypto.inc" data-line="1">crypto.inc</a></td><td><code>sha1</code>、<code>sha256</code>、<code>sha512</code>、<code>md5</code>、<code>blake3</code>、<code>hmac</code>、AES-GCM/CTR、<code>hash_digest</code> 操縱器與 <code>native_hash_file</code>。</td><td><a href="#/crypto">密碼雜湊</a></td></tr>
    <tr><td><code>dsal/*</code></td><td><code>array</code>、<code>list</code>、<code>queue</code>、<code>stack</code>、<code>string</code>、<code>string_view</code>、<code>tuple</code>、<code>vector</code> <code>.inc</code></td><td>獨立資料結構抽象層容器（<code>fast_io::vector</code>、<code>fast_io::string</code>、<code>fast_io::deque</code>）與 <code>concat_fast_io</code>。</td><td><a href="#/dsal">DSAL 容器</a></td></tr>
    <tr><td><code>legacy/*</code></td><td><a class="src" data-src="share/fast_io/fast_io_inc/legacy/c.inc" data-line="1">c.inc</a>, <a class="src" data-src="share/fast_io/fast_io_inc/legacy/filebuf.inc" data-line="1">filebuf.inc</a></td><td><code>c_file</code>、<code>c_io_observer</code>、<code>filebuf_file</code>、<code>filebuf_io_observer</code> 與舊有 <code>operator&lt;&lt;</code> 互通配接。</td><td><a href="#/legacy">舊有串流互通</a>、<a href="#/migrating">遷移指南</a></td></tr>
    <tr><td><code>detail</code> 與 <code>intrinsics</code></td><td><a class="src" data-src="share/fast_io/fast_io_inc/detail.inc" data-line="1">detail.inc</a>, <a class="src" data-src="share/fast_io/fast_io_inc/intrinsics.inc" data-line="1">intrinsics.inc</a></td><td>編譯器內建原語（<code>byte_swap</code>、位元組序助手）、系統呼叫封裝與獨立數值運算原語。</td><td><a href="#/numeric">數值演算法</a>、<a href="#/header-map">標頭檔地圖</a></td></tr>
  </tbody>
</table>
</div>

<h2 id="config-reference">5. 小工具 <code>data-config</code> 參數契約</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 頁面嵌入屬性契約：
// <div class="fio-widget" data-widget="api-index" data-config='{"q":"...","kind":"...","ns":"..."}'></div>
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>型別</th><th>含義與合法取值</th><th>預設值 / 備註</th></tr></thead>
    <tbody>
      <tr><td><code>q</code></td><td><code>string</code></td><td>初始篩選子字串，不分大小寫比對符號名稱 <code>n</code>、命名空間 <code>ns</code> 或匯出 <code>.inc</code> 檔名。</td><td><code>""</code>（預設顯示前 180 筆並提供展開全部按鈕）。</td></tr>
      <tr><td><code>kind</code></td><td><code>string</code></td><td>可選 <code>"all"</code>、<code>"function"</code>、<code>"manip"</code>、<code>"concept"</code>、<code>"cpo"</code>、<code>"type"</code>、<code>"alias"</code>。</td><td><code>"all"</code>。</td></tr>
      <tr><td><code>ns</code></td><td><code>string</code></td><td>精確篩選命名空間（如 <code>"fast_io::io"</code>、<code>"fast_io::manipulators"</code>、<code>"fast_io::parallel"</code>）或 <code>"all"</code>。</td><td><code>"all"</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>輸出：</strong>由離線 <code>data/api.js</code> 即時繪製之可篩選分頁表格（零網路請求）。</div>
  <div class="throws"><strong>維護提示：</strong>每當 <code>share/fast_io/fast_io_inc/</code> 新增匯出項目後，執行 <code>node documents/web/tools/gen-api-index.mjs</code> 即可同步更新。</div>
</div>
</div>
`
});
