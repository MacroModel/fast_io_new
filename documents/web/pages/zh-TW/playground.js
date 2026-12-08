FIO.page('zh-TW', 'playground', {
  title: 'SRP 與概念互動沙盒',
  lead: '自由組合 fast_io 運算元、格式操縱器（mnp::hex、mnp::fixed、mnp::left）、Stream/Positioned/Region 端點與非同步/平行/交易指示器，即時檢視 CDP 概念判定、C++26 程式碼產生、執行軌跡、位元組網格與精確回傳值。',
  badges: [
    { kind: 'info', text: '全棧 CDP + SRP' },
    { kind: 'ok', text: '5 面板即時連動' }
  ],
  html: String.raw`
<h2 id="interactive-sandbox">1. 全棧 CDP 與 SRP 互動式沙盒</h2>
<p>本沙盒完整串聯了 <a href="#/architecture">概念導向實例化程式設計 (CDP)</a> 與 <strong>S &middot; P &middot; R</strong> 三種存取語義的編譯期與執行期管線。您可以點選頂部的預設場景，或自行編輯參數值、格式操縱器、目標裝置、緩衝區/區域容量、位移量與正交 <a href="#/composition">執行指示器</a>（<code>mnp::async</code>、<code>mnp::parallel</code>、<code>mnp::tx::*</code>），即時觀察以下五個同步面板：</p>
<ul>
  <li><strong>面板 1 &mdash; CDP 概念分類</strong>：判定每個運算元的概念（<code>reserve_printable</code>、<code>dynamic_reserve_printable</code>、<code>scatter_printable</code>、<code>contiguous_scannable</code>）、端點裝置概念（<code>stream_output_device</code>、<code>positioned_byte_output_device</code>、<code>region_byte_output_device</code>）與規範化後的包裝器型別；若裝置與模型不相符，立即給出靜態約束診斷。</li>
  <li><strong>面板 2 &mdash; 即時 C++26 程式碼產生</strong>：使用精確的 <code>fast_io::io</code>、<code>fast_io::mnp</code>、<code>fast_io::parallel</code> 與 <code>fast_io::async</code> 介面產生完整程式並高亮度標示目前執行行。</li>
  <li><strong>面板 3 &mdash; 分步執行追蹤</strong>：依序展示編譯期概念規範化、工作竊取執行緒池分片與前綴和、越界與對齊前置檢查、非同步觀察點 <span class="math">(P, &lt;)</span> 與持久化屏障。</li>
  <li><strong>面板 4 &mdash; 記憶體與檔案位元組網格</strong>：直觀呈現實際格式化的 UTF-8/ASCII 位元組與精確位移，對比 <code>mnp::tx::atomic_record</code> 的零髒位元組回滾與無保護邊界截斷。</li>
  <li><strong>面板 5 &mdash; 精確 C++ 回傳值</strong>：展示靜態回傳型別（<code>void</code>、<code>intfpos_t</code>、<code>std::size_t</code>、<code>std::string</code>、<code>fast_io::transmit_result</code> 或 <code>async::task&lt;R&gt;</code>）以及執行期回傳值或拋出的例外。</li>
</ul>
<div class="fio-widget" data-widget="playground" data-config='{"preset":"region-parallel-atomic"}'></div>

<h2 id="guided-scenarios">2. 典型組合導覽（SRP × 四大操作 × 三指示器）</h2>
<p>使用沙盒頂部的預設按鈕，或手動調整下方參數，逐一驗證 <code>fast_io</code> 設計矩陣的關鍵性質：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>預設識別</th><th>模型與操作</th><th>端點與格式操縱器</th><th>執行指示器</th><th>核心驗證結論</th></tr></thead>
  <tbody>
    <tr><td><code>stream-print</code></td><td><code>S</code> &middot; <code>print</code></td><td><code>obuf_file</code>，<code>"id="</code> + <code>mnp::hex(255)</code></td><td>無（同步零開銷快路徑）</td><td><code>reserve_printable</code> 直接寫入記憶體 <code>obuffer</code>（<code>"id=ff"</code>），游標 <span class="math">σ = 5</span>，回傳 <code>void</code>。</td></tr>
    <tr><td><code>positioned-async-dsync</code></td><td><code>P</code> &middot; <code>print</code></td><td><code>native_file</code>，<code>offset = 4</code>，<code>"WAL="</code> + <code>mnp::hexupper(4096)</code></td><td><code>mnp::async</code> + <code>mnp::tx::dsync</code></td><td>回傳 <code>async::task&lt;intfpos_t&gt;</code>；經 <span class="math">(P, &lt;)</span> 非同步環攜帶 <code>RWF_DSYNC</code> 落盤後 <code>.get()</code> 回傳 <code>12</code>，底層檔案游標 <span class="math">σ</span> 不變。</td></tr>
    <tr><td><code>region-parallel-atomic</code></td><td><code>R</code> &middot; <code>print</code></td><td><code>oregion_view</code> (24 B)，<code>mnp::left("NODE=", 8, '_')</code> + <code>mnp::fixed(3.14159, 2)</code></td><td><code>mnp::parallel(pool)</code> + <code>mnp::tx::atomic_record</code></td><td><code>dynamic_reserve_printable</code> 運算元由執行緒池分片並依前綴和寫入 <code>[0..12)</code>；容量不足時原子回滾（0 髒位元組）。</td></tr>
    <tr><td><code>scan-parse</code></td><td><code>P</code> &middot; <code>scan</code></td><td><code>native_file</code>，<code>offset = 2</code>，<code>mnp::hex0x_get(val)</code> 解析 <code>"  0x2a next"</code></td><td>同步 <code>positioned_scan_stream</code></td><td>內部滑窗預讀後依精確消費位元組回傳 <code>6</code>（<code>val = 42</code>），絕不消耗後續空白且 <span class="math">σ</span> 不變。</td></tr>
    <tr><td><code>to-string</code></td><td>值域 &middot; <code>to</code></td><td><code>std::string</code> 目標，<code>"0x"</code> + <code>mnp::hexupper(255)</code></td><td>無（純值域轉換）</td><td>純記憶體建構 <code>"0xFF"</code>；若輸入含空白，對比可見 <code>io::to&lt;std::string&gt;</code> 依空白分詞而 <code>concat_std</code> 保留完整字串。</td></tr>
    <tr><td><code>transmit-sr</code></td><td><code>S &rarr; R</code> &middot; <code>transmit</code></td><td><code>ibuffer_view</code> &rarr; <code>oregion_view</code> (24 B)，<code>offset = 4</code></td><td><code>mnp::tx::atomic_record</code></td><td><code>io::srtransmit</code> 直接將 16 位元組傳入 <code>[4, 20)</code> 並回傳 <code>transmit_result{16}</code>；若區域不足 20 B 則原子中止。</td></tr>
  </tbody>
</table>
</div>

<h2 id="concept-manipulators">3. 參數概念分類與操縱器派發</h2>
<p>傳給 <code>io::print</code>、<code>io::pprint</code>、<code>io::rprint</code>、<code>io::to</code> 或 <code>concat_std</code> 的每個實參都會在編譯期透過 <a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="511">operation.h</a> 中的概念網路完成精確派發：</p>
<ul>
  <li><strong><code>reserve_printable&lt;Char, T&gt;</code></strong>：透過單參 <code>print_reserve_size(io_reserve_type&lt;Char, T&gt;)</code> 提供編譯期靜態上界（整數、<code>mnp::hex</code>、<code>mnp::hexupper</code>、單參 <code>mnp::fixed(x)</code>），支援 <code>pprint</code> 堆疊快路徑與 <code>rprint</code> 零拷貝直寫。</li>
  <li><strong><code>dynamic_reserve_printable&lt;Char, T&gt;</code></strong>：透過雙參 <code>print_reserve_size(tag, val)</code> 在執行期依據欄位參數計算精確上界（如帶寬度 <code>mnp::left(s, width, fill)</code> <a class="src" data-src="include/fast_io_core_impl/manipulators/width.h" data-line="1548">width.h</a> 與帶精度 <code>mnp::fixed(x, prec)</code> <a class="src" data-src="include/fast_io_unit/floating/impl.h" data-line="3340">floating/impl.h</a>）。</li>
  <li><strong><code>scatter_printable&lt;Char, T&gt;</code> 與 <code>compiler_constant_printable</code></strong>：直接暴露唯讀指標與長度（如 <code>std::string_view</code> 與字串字面常數），免去格式化中繼拷貝。</li>
  <li><strong><code>contiguous_scannable</code> 與 <code>context_scannable</code></strong>：支撐 <code>io::scan</code>、<code>io::pscan</code>、<code>io::rscan</code> 與 <code>io::to&lt;T&gt;</code>，涵蓋 <code>int</code>、<code>mnp::hex_get</code>、<code>mnp::hex0x_get</code>（<a class="src" data-src="include/fast_io_core_impl/integers/sto/sto_contiguous.h" data-line="6155">sto_contiguous.h</a>）及依空白分詞的 <code>std::string</code>。</li>
</ul>

<h2 id="api-reference">4. API、參數與沙盒組態參考</h2>

<h3 id="api-facade-matrix">4.1 核心 SRP 門面介面（<code>print</code> / <code>scan</code> / <code>to</code> / <code>transmit</code>）</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Stream (S), Positioned (P), Region (R), Value (V), and Cross-Model Transfer
void               fast_io::io::print(OutS &&out, Args &&...args);
fast_io::intfpos_t fast_io::io::pprint(OutP &&out, Pos pos /* or Off off, Anchor sdir */, Args &&...args);
std::size_t        fast_io::io::rprint(OutR &&out, Pos pos /* or Off off, Anchor sdir */, Args &&...args);

void               fast_io::io::scan(InS &&in, Targets &&...targets);
fast_io::intfpos_t fast_io::io::pscan(InP &&in, Pos pos /* or Off off, Anchor sdir */, Targets &&...targets);
std::size_t        fast_io::io::rscan(InR &&in, Pos pos /* or Off off, Anchor sdir */, Targets &&...targets);

T                  fast_io::io::to<T>(Args &&...args);
std::string        fast_io::concat_std(Args &&...args);
transmit_result    fast_io::io::srtransmit(InS &&in, OutR &&out, Pos out_pos = 0u /* or Off, Anchor */);
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::io</code>（<code>concat_std</code> 位於 <code>fast_io</code>）。標頭檔與原始碼：<a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="81">io.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="4505">region/impl.h</a>、<a class="src" data-src="include/fast_io_core_impl/to.h" data-line="2837">to.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="939">models.h</a>。若任一端點包裹了 <code>mnp::async</code>，回傳型別將自動提升為 <code>fast_io::async::task&lt;R&gt;</code>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念</th><th>含義與合法取值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td>out / in</td><td><code>stream_*</code> / <code>positioned_byte_*</code> / <code>region_byte_*</code></td><td>符合對應 S/P/R 模型概念的端點，可正交疊加 <code>mnp::async</code>、<code>mnp::parallel</code> 與 <code>mnp::tx::*</code>。</td><td>裝置與模型不相符時在編譯期由概念約束攔截。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> 或 <code>(Off, Anchor)</code></td><td>顯式座標：定位模型支援 <code>beg</code>/<code>cur</code>/<code>end</code>（解析後 &ge; 0）；區域模型僅支援 <code>beg</code>/<code>end</code>（<code>mnp::cur</code> 編譯期拒絕）。</td><td>絕不會修改底層串流控制代碼的尋址游標 <span class="math">σ</span>。</td></tr>
      <tr><td>args... / targets...</td><td><code>printable</code> / <code>scannable</code></td><td>運算元或格式操縱器（<code>mnp::hex</code>、<code>mnp::hexupper</code>、<code>mnp::fixed</code>、<code>mnp::left</code>、<code>mnp::hex_get</code>、<code>mnp::hex0x_get</code>）。</td><td>所有模型均保持嚴格由左至右的處理順序。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong> <code>void</code>（S）、<code>fast_io::intfpos_t</code>（P）、<code>std::size_t</code>（R）、<code>T</code> / <code>std::string</code>（<code>to</code>/<code>concat_std</code>）或 <code>fast_io::transmit_result</code>（<code>*transmit</code>）。</div>
  <div class="throws"><strong>例外：</strong> <code>parse_code::invalid</code>（負解析座標或解析格式錯誤）、<code>parse_code::overflow</code>（R 區域溢位或數值溢位）、<code>parse_code::end_of_file</code>（掃描提前遇 EOF）或系統級 <code>fast_io::error</code>（如 <code>R end(+n)</code>）。</div>
</div>
</div>

<h3 id="api-widget-config">4.2 沙盒控制項 <code>data-config</code> 與預設組態參考</h3>
<div class="api">
<script type="text/x-code" data-lang="json">
{
  "preset": "region-parallel-atomic",
  "model": "region",
  "op": "print",
  "device": "oregion_view",
  "bufCap": 24,
  "offset": 0,
  "anchor": "beg",
  "parallel": true,
  "poolSize": 4,
  "txAtomic": true
}
</script>
<div class="api-body">
  <p>控制項名稱：<code>playground</code>（<a class="src" data-src="documents/web/assets/js/widgets/playground.js" data-line="1">playground.js</a>）。純邏輯函式匯出於 <code>window.FIO_PLAYGROUND_PURE</code>（<code>classify</code>、<code>codegen</code>、<code>simulate</code>、<code>formatArgValue</code>）。</p>
  <table class="params">
    <thead><tr><th>組態鍵</th><th>可選值</th><th>作用說明</th><th>預設值</th></tr></thead>
    <tbody>
      <tr><td>preset</td><td><code>stream-print</code>、<code>positioned-async-dsync</code>、<code>region-parallel-atomic</code>、<code>scan-parse</code>、<code>to-string</code>、<code>transmit-sr</code></td><td>一鍵載入完整的端對端預設組態並同步更新 5 個面板。</td><td><code>"region-parallel-atomic"</code></td></tr>
      <tr><td>model / dstModel</td><td><code>"stream"</code> | <code>"positioned"</code> | <code>"region"</code></td><td>主操作存取語義（<code>transmit</code> 模式下 <code>dstModel</code> 指定目標端模型）。</td><td><code>"region"</code></td></tr>
      <tr><td>op</td><td><code>"print"</code> | <code>"scan"</code> | <code>"to"</code> | <code>"transmit"</code></td><td>選擇四大基礎操作之一。</td><td><code>"print"</code></td></tr>
      <tr><td>device</td><td><code>"obuf_file"</code> | <code>"native_file"</code> | <code>"oregion_view"</code> | <code>"std::string"</code></td><td>供 CDP 分類器校驗的具體裝置或值容器型別。</td><td><code>"oregion_view"</code></td></tr>
      <tr><td>offset / anchor</td><td>有符號整數 + <code>"beg"</code> | <code>"cur"</code> | <code>"end"</code></td><td>透過 <code>mnp::beg</code>/<code>cur</code>/<code>end</code> 傳遞的偏移與基準（<code>region</code> 停用 <code>cur</code>）。</td><td><code>0</code> / <code>"beg"</code></td></tr>
      <tr><td>async / parallel / tx*</td><td>布林值 + <code>poolSize</code> (1..16) + <code>txDurability</code></td><td>控制 <code>mnp::async</code>、<code>mnp::parallel</code>、<code>tx::atomic_record</code>、<code>tx::torn_safe</code> 與持久化屏障。</td><td>隨預設而定</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>純函式匯出：</strong> <code>FIO_PLAYGROUND_PURE.classify(cfg)</code>、<code>codegen(cfg)</code> 與 <code>simulate(cfg)</code> 可於無瀏覽器 Node VM 中獨立執行測試。</div>
  <div class="throws"><strong>約束提示：</strong> 選擇不相容的裝置/模型或為 <code>hex</code>/<code>fixed</code> 傳入非法文字時，將回傳 <code>compatible = false</code> 的明確概念診斷。</div>
</div>
</div>

<h2 id="verified-cpp26">5. 實測編譯的 C++26 全場景驗證程式</h2>
<p>以下程式整合了沙盒中的多組預設，已透過 <code>g++ 15.2 -std=c++26 -O2 -I include -pthread</code> 編譯執行，實際輸出與沙盒模擬完全吻合：</p>
<script type="text/x-code" data-lang="cpp" data-title="實測驗證多場景預設 (g++ 15.2 -std=c++26)">
#include <cstddef>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace par = fast_io::parallel;

int main()
{
    fast_io::native_file nf{fast_io::io_temp};
    auto p2 = io::pprint(mnp::async(mnp::tx::dsync(nf)), 4, "WAL=", mnp::hexupper(4096)).get();
    io::println("p2 end_off=", p2);

    par::work_stealing_pool pool{4};
    char buf[24]{};
    fast_io::oregion_view reg{buf, sizeof(buf)};
    auto p3 = io::rprint(mnp::parallel(pool, mnp::tx::atomic_record(reg)), 0u,
                         mnp::left("NODE=", 8, '_'), mnp::fixed(3.14159, 2));
    io::println("p3 end_off=", p3, " data=", std::string_view{buf, p3});

    fast_io::native_file sf{fast_io::io_temp};
    io::print(sf, "  0x2a next");
    std::uint_least32_t x{};
    auto p4 = io::pscan(sf, 2, mnp::hex0x_get(x));
    io::println("p4 x=", x, " next_off=", p4);

    auto p5 = io::to<std::string>("0x", mnp::hexupper(255));
    io::println("p5 s=", p5);

    char const src[] = "STREAM_TO_REGION";
    fast_io::ibuffer_view in_s{src, src + 16};
    char dst[24]{};
    fast_io::oregion_view out_r{dst, sizeof(dst)};
    auto p6 = io::srtransmit(in_s, mnp::tx::atomic_record(out_r), 4u);
    io::println("p6 transmitted=", p6.transmitted);
}
</script>
<script type="text/x-code" data-lang="sh" data-title="實測輸出 stdout (g++ 15.2 -std=c++26 -O2)">
p2 end_off=12
p3 end_off=12 data=NODE=___3.14
p4 x=42 next_off=6
p5 s=0xFF
p6 transmitted=16
</script>
<p>繼續前往 <a href="#/memory-file-anim">記憶體、檔案與緩衝區動畫實驗室</a>，逐位元組單步追蹤 RAM 指標與磁碟/區域內容的變化過程。</p>
`
});
