FIO.page('zh-TW', 'cdp-intro', {
  title: '什麼是概念導向實例化程式設計 (CDP)',
  lead: '說明 fast_io 如何將整個 I/O 系統建構為值域 (V) 與裝置域 (D) 兩大正交概念域，於編譯期經 ADL 客製化點物件（CPO）完成最佳派發決議，並直接收斂至原始緩衝區指標與系統呼叫。',
  badges: [
    { kind: 'accent', text: 'CDP != COP/OOP' },
    { kind: 'info', text: '雙概念域：V × D' },
    { kind: 'ok', text: '零虛擬函式派發' }
  ],
  html: String.raw`
<div class="callout note"><strong>剛接觸 fast_io、只想讀寫檔案或字串？</strong>請先閱讀面向使用者的 <a href="#/quickstart">快速開始</a>、<a href="#/tut-output">基礎輸出</a> 與 <a href="#/tut-files">檔案操作教學</a>。日常開發完全無須了解概念網路或 CDP 理論；本頁專為函式庫貢獻者與想深入底層設計的開發者撰寫。</div>

<p><strong>為何單一標頭檔就能將任意型別以接近 <code>memcpy</code> 的速度寫入檔案、緩衝區、記憶體區域與字串？</strong>先看兩行最日常的程式呼叫：</p>
<script type="text/x-code" data-lang="cpp">
fast_io::obuf_file log("run.log");
fast_io::native_file data("data.bin", fast_io::open_mode::out);
fast_io::io::println(log, "id=", 42, " hex=", fast_io::mnp::hex(0xffu)); // 串流輸出 (S)
fast_io::io::pprint(data, 128, "hdr=", 1);                               // 定位寫入 (P)
</script>
<p>在編譯期，<code>fast_io</code> 會透過 ADL 檢查兩件事——值能以何種協定輸出（定長預留或零拷貝切片），目標裝置能公開何種原語（裸指標放區或 OS 控制代碼）——進而只實例化最有效率的單一分支，免除虛擬函式額外開銷。</p>

<h2 id="cdp-vs-cop">1. 為何選擇 CDP（而非 COP 或虛擬串流基底類別）</h2>
<p>傳統 C++ <code>&lt;iostream&gt;</code>（虛擬繼承 <code>std::basic_streambuf</code> 與全域可變 <code>fmtflags</code>）或物件導向介面包裝（COP）於每次呼叫皆承受虛擬函式表間接跳轉、逐欄位狀態鎖競爭與繁瑣的格式旗標檢查。與之相反，<code>fast_io</code> 採用<strong>概念導向實例化程式設計（Concept-Driven Instantiation Programming，CDP）</strong>（<a class="src" data-src="include/fast_io_concept.h" data-line="1">fast_io_concept.h</a>）：</p>
<ul>
  <li><strong>概念述詞 &rarr; CPO 解析 &rarr; 最佳樣板實例化</strong>：C++20/26 概念純粹根據型別關聯命名空間中存在哪些合法的 ADL 客製化運算式（如 <code>print_reserve_define</code>、<code>write_all_overflow_define</code>、<code>pread_all_bytes_define</code>）進行編譯期分類，並只實例化最高效能的單一策略路徑。</li>
  <li><strong>朝指標收斂的樣板設計（Pointer Convergence）</strong>：裝置裝飾器皆經 <code>*_ref_define</code> 與層級 <code>static_cast</code> 收斂為裸三指標 <code>[begin, curr, end)</code> 或系統原始控制代碼（fd / <code>HANDLE</code>），徹底消除熱迴圈中的多餘包裝邊界。</li>
  <li><strong>純值傳遞的無狀態格式化</strong>：進位、寬度與精度設定全部封裝在 <code>fast_io::mnp</code> 純值包裝內，毫無黏著串流狀態負擔。</li>
</ul>

<h2 id="two-domains">2. 兩大正交概念域：值域 (V) 與裝置域 (D)</h2>
<p>每次 <code>fast_io</code> 高階呼叫均是將來自<strong>值域（V）</strong>的引數元組對應至<strong>裝置域（D）</strong>的端點協定（或透過 <code>io::to</code> / <code>concat_std</code> 直接建構目標字串/容器）：</p>
<table>
  <thead><tr><th>概念域</th><th>核心子域</th><th>代表概念</th><th>職責定位</th></tr></thead>
  <tbody>
    <tr><td><strong>值域（<code>V</code>）</strong></td><td><code>V_out</code>、<code>V_in</code>、<code>V_str</code></td><td><code>reserve_printable</code>、<code>scatter_printable</code>、<code>context_scannable</code>、<code>strlike</code></td><td>描述使用者值如何免配置寫入字元區段、零拷貝暴露切片或可恢復狀態機掃描。</td></tr>
    <tr><td><strong>裝置域（<code>D</code>）</strong></td><td><code>S</code>（串流）、<code>P</code>（定位）、<code>R</code>（區域）</td><td><code>stream_output_device</code>、<code>positioned_byte_output_device</code>、<code>region_byte_output_device</code></td><td>規範游標語意（隱式狀態游標 vs 顯式位元組偏移 vs 有界範圍）與底層傳輸原語。</td></tr>
  </tbody>
</table>

<h2 id="srp-four-ops">3. 整體架構：SRP &times; 四大基礎操作 &times; 三大指示器</h2>
<p>三大正交維度自由疊加，避免 <code>O(N&sup2;)</code> 配接器膨脹（<a href="#/architecture">整體架構總覽</a>）：</p>
<ol>
  <li><strong>SRP 三層裝置語意</strong>：<a href="#/stream">Stream（<code>S</code>）</a>持有可變共用游標；<a href="#/positioned">Positioned（<code>P</code>）</a>以顯式 <code>intfpos_t</code> 偏移讀寫而不干擾串流游標；<a href="#/region">Region（<code>R</code>）</a>限定於嚴格閉區間 <code>[0, size)</code> 並於存取前進行邊界溢位攔截。</li>
  <li><strong>四大基礎操作</strong>：<a href="#/print">print</a>（<code>print</code>/<code>pprint</code>/<code>rprint</code>）、<a href="#/scan">scan</a>（<code>scan</code>/<code>pscan</code>/<code>rscan</code>）、<a href="#/to-concat">to 與 concat</a>（<code>io::to</code>、<code>concat_std</code>、<code>concat_fast_io</code>）、<a href="#/transmit">transmit</a>（9 路跨模型 <code>xytransmit</code>）。</li>
  <li><strong>三大執行指示器</strong>：<a href="#/sync-async"><code>mnp::async</code></a>（觀察點因果偏序環與協程任務）、<a href="#/parallel"><code>mnp::parallel*</code></a>（工作竊取執行緒池與親和分片）及 <a href="#/transactional"><code>mnp::tx::*</code></a>（邊界原子性、防撕裂寫入與落盤屏障），可於 <a href="#/composition">指示器組合</a> 中正交混搭。</li>
</ol>

<h2 id="interactive-concept-tree">4. 互動瀏覽器：概念繼承森林</h2>
<p>展開下方從核心樞紐（<code>hub:V</code>、<code>hub:S</code>、<code>hub:P</code>、<code>hub:R</code>）延伸的概念樹狀結構，點選任一節點即可檢視樣板參數、<code>requires</code> 條件、標頭檔行號與實際 C++ 型別滿足矩陣：</p>
<div class="fio-widget" data-widget="concept-tree" data-config='{"root":"hub:V","expandDepth":1,"publicOnly":true}'></div>

<h2 id="interactive-network-slice">5. 以 <code>print</code> 為中心的 CPO 概念相依鄰域</h2>
<p>為維持本導覽頁輕巧流暢，涵蓋 1500+ 節點的互動式力導向圖譜已整合於 <a href="#/cpo-network">概念 CPO 網路與指標收斂</a> 專頁，可完整追蹤 <code>print</code> 如何銜接值域概念、SRP 輸出裝置與底層 <code>*_define</code> 客製化掛勾。</p>

<h2 id="interactive-print-dispatch">6. 互動模擬：編譯期如何決定最佳 <code>print</code> 策略</h2>
<p>增減或調換下列引數順序，觀察 CDP 如何把定長上界的 <code>reserve_printable</code> 引數折疊進單次緩衝剩餘容量檢查（詳見 <a href="#/print-dispatch">最佳 print 派發決策</a>）：</p>
<div class="fio-widget" data-widget="print-dispatch" data-config='{"args":["str_lit","int","mnp_hex","reserve_custom"],"device":"obuf","free":32}'></div>

<h2 id="entry-api">7. CDP 核心入口簽名與完整參數契約</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 實際公開入口：
// fast_io::io::print(dev, args...) -> void | task<void>
// fast_io::io::pprint(pos_dev, pos /* or off, sdir */, args...) -> intfpos_t | task<intfpos_t>
// fast_io::io::rprint(reg_dev, pos /* or off, sdir */, args...) -> std::size_t | task<std::size_t>
// fast_io::io::to<T>(args...) -> T
</script>
<div class="api-body">
  <p>統一入口會先正規化指示器包裝，接著以 <code>io_print_alias</code> / <code>io_print_forward</code>（<a class="src" data-src="include/fast_io_core_impl/alias.h" data-line="742">alias.h</a>）正規化值運算元，最後依概念滿足等級選取對應策略。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 備註</th></tr></thead>
    <tbody>
      <tr><td>dev</td><td><code>OutDev&amp;&amp;</code>（<code>stream_output_device</code> / <code>positioned_*</code> / <code>region_*</code>）</td><td>來自裝置域 D 的目的端點，可選配包覆 <code>mnp::async</code> / <code>mnp::parallel*</code> / <code>mnp::tx::*</code>。</td><td>純值建構 <code>io::to&lt;T&gt;</code> 不傳裝置引數。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> 或 <code>(Off, Anchor)</code></td><td>起始座標（支援整數、<code>mnp::fpos</code>、<code>beg</code>/<code>cur</code>/<code>end</code>；<code>R</code> 僅支援 <code>beg</code>/<code>end</code>）；解析後無效座標直接擲錯。</td><td>有狀態串流 <code>io::print</code> 無此參數。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code>（符合值域 V 可列印概念）</td><td>字面量、純量、<code>mnp::*</code> 檢視或實作 <code>reserve_printable</code> / <code>scatter_printable</code> / <code>printable</code> 的自訂結構。</td><td>空參數包不寫入位元組（<code>println</code> 仍輸出換行）。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>傳回值：</strong>串流列印傳回 <code>void</code>；<code>pprint</code> / <code>rprint</code> 傳回更新後結束偏移；<code>io::to&lt;T&gt;</code> 傳回建構值 <code>T</code>；加上 <code>mnp::async</code> 時統一提升為 <code>task&lt;R&gt;</code>。</div>
  <div class="throws"><strong>例外狀況：</strong>OS I/O 錯誤、負偏移或區域越界皆統一拋出 <code>fast_io::error</code>；<code>io::to</code> 容器擴容失敗拋出配置例外。</div>
</div>
</div>

<h2 id="compiled-example">8. 實測編譯與執行的雙域貫通範例</h2>
<p>位於值域 <code>V</code> 的同一自訂型別 <code>demo::vec2i</code> 無需修改，即可同時輸入 <code>fast_io::concat_std</code>（值域回傳目標）、Region <code>io::rprint</code> 與 Positioned <code>io::pprint</code>，並經 <code>static_assert</code> 編譯期驗證。範例中的 <code>io::to&lt;int&gt;(mnp::dec(-42))</code> 呈現了 <code>to&lt;T&gt;</code>「先格式化、再<em>掃描</em>成目標型別 <code>T</code>」的運作本質（由於 <code>io::to&lt;std::string&gt;</code> 會在首個空白字元處停掃，欲組裝含空白完整字串請改用 <code>concat_std</code> / <code>concat_fast_io</code>，詳參 <a href="#/to-concat">to 與 concat</a>）：</p>
<script type="text/x-code" data-lang="cpp" data-title="同一值域 V 型別貫通 V->T、R 與 P 三種端點 (C++26)">
#include <concepts>
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace demo
{
struct vec2i
{
    int x{};
    int y{};
};

template <std::integral CharT>
inline constexpr std::size_t print_reserve_size(fast_io::io_reserve_type_t<CharT, vec2i>) noexcept
{
    return 4 + 2 * fast_io::print_reserve_size(fast_io::io_reserve_type<CharT, int>);
}

template <std::integral CharT>
inline constexpr CharT *print_reserve_define(fast_io::io_reserve_type_t<CharT, vec2i>,
                                             CharT *p, vec2i v) noexcept
{
    *p++ = '[';
    p = fast_io::print_reserve_define(fast_io::io_reserve_type<CharT, int>, p, v.x);
    *p++ = ':';
    p = fast_io::print_reserve_define(fast_io::io_reserve_type<CharT, int>, p, v.y);
    *p++ = ']';
    return p;
}

using sv_forwarded_t = decltype(fast_io::io_print_forward<char>(
    fast_io::io_print_alias(std::declval<std::string_view>())));

static_assert(fast_io::reserve_printable<char, vec2i>);
static_assert(fast_io::reserve_printable<char, std::uint_least32_t>);
static_assert(fast_io::scatter_printable<char, sv_forwarded_t>);
static_assert(fast_io::stream_output_device<fast_io::obuf_file>);
static_assert(fast_io::positioned_byte_output_device<fast_io::native_file>);
static_assert(fast_io::region_byte_output_device<fast_io::oregion_view>);
} // namespace demo

int main()
{
    namespace io = fast_io::io;
    namespace mnp = fast_io::mnp;

    demo::vec2i pos{3, -9};
    std::uint_least32_t tag{0xCAFEu};

    auto str_out = fast_io::concat_std("V=", pos, " hex=", mnp::hex0x(tag));
    auto parsed = io::to<int>(mnp::dec(-42));

    alignas(16) char reg_buf[48]{};
    fast_io::oregion_view reg{reg_buf, sizeof(reg_buf)};
    auto reg_end = io::rprint(reg, 0u, "R=", pos, " hex=", mnp::hex0x(tag));

    fast_io::native_file pf{fast_io::io_temp};
    auto p_end = io::pprint(pf, 0, "P=", pos, " hex=", mnp::hex0x(tag));

    io::println("str_out=", str_out, " parsed=", parsed, " reg_end=", reg_end, " p_end=", p_end);
}
</script>
<script type="text/x-code" data-lang="sh" data-title="實測輸出 (g++ 15.2 -std=c++26 -O2)">
str_out=V=[3:-9] hex=0xcafe parsed=-42 reg_end=19 p_end=19
</script>
`
});
