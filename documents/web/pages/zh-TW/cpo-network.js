FIO.page('zh-TW', 'cpo-network', {
  title: '概念 CPO 網路與指標收斂',
  lead: '深入解析 fast_io 如何將 959 個概念與 524 個 ADL 客製化點（CPO）編織為單一相依網路，以及「往指標收斂的樣板」如何將高階包裝器與 6 層檔案裝置逐級衰減為裸 char* / std::byte* 指標與單次 OS 系統呼叫。',
  badges: [
    { kind: 'info', text: '1504 節點 · 2313 條邊' },
    { kind: 'ok', text: '往指標收斂' }
  ],
  html: String.raw`
<div class="callout note"><strong>只想直接使用檔案與緩衝輸出？</strong>請先查閱使用者指南（<a href="#/quickstart">快速開始</a>、<a href="#/tut-output">基礎輸出</a>、<a href="#/buffers">緩衝與零拷貝檢視</a>）。本頁面向函式庫貢獻者，說明底層 CPO 網路與樣板收斂設計。</div>

<p><strong>問題所在：</strong>把緩衝層 <code>obuf_file</code>、觀察者檢視或六層檔案控制代碼堆疊起來時，為何執行期不會產生任何虛擬函式表跳轉負擔？看日常寫法的兩行程式：</p>
<script type="text/x-code" data-lang="cpp">
fast_io::obuf_file out("x.log");
fast_io::io::println(out, "n=", 42);
</script>
<p>編譯器順著 ADL 客製化網路一路向下剝除外層包裝，在熱路徑直接摺疊成對 <code>[curr, end)</code> 裸指標的寫入（或單次系統呼叫）。</p>

<h2 id="cpo-graph">1. 概念與 CPO 網路架構</h2>
<p>在 <code>fast_io</code> 中，高階操作（<code>print</code>、<code>scan</code>、<code>transmit</code>、<code>to</code>）不依賴虛擬函式表或單一 trait 類別特化進行分派。所有能力均表達為 C++20 <code>concept</code>，其 <code>requires</code> 子句透過引數相依查找（ADL）探測自由函式客製化點（CPO）。指令碼 <a class="src" data-src="documents/web/tools/gen-concepts.mjs" data-line="1">gen-concepts.mjs</a> 掃描全函式庫標頭檔後，擷取出 <strong>1504 個節點</strong>（來自 961 處定義的 959 個獨立概念：570 個公開、389 個內部 <code>details</code>；524 個 CPO；17 個域/分層中心 Hub；4 個核心操作）及 <strong>2313 條有向邊</strong>。</p>

<h3 id="cpo-kinds">1.1 CPO 種類（<code>ck</code>）與網路邊型別</h3>
<p>每個 CPO 節點皆帶有從標頭檔統計的種類標記 <code>ck</code> 與定義點數量 <code>nd</code>：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>CPO 種類（<code>ck</code>）</th><th>命名與查找規則</th><th>在概念網路中的角色</th><th>代表符號</th></tr></thead>
  <tbody>
    <tr>
      <td><code>define</code></td>
      <td><code>*_define</code> 字尾，非限定 ADL</td>
      <td>面向裝置與型別作者的核心擴充掛勾，直接出現在概念 <code>requires</code> 約束中</td>
      <td><code>output_stream_ref_define</code>、<code>print_reserve_define</code>、<code>write_some_bytes_overflow_define</code></td>
    </tr>
    <tr>
      <td><code>adl</code></td>
      <td>非限定且非 <code>_define</code> 字尾的 ADL 函式</td>
      <td>緩衝區指標存取原語、大小查詢與語義標記</td>
      <td><code>obuffer_begin</code>、<code>obuffer_curr</code>、<code>obuffer_end</code>、<code>obuffer_set_curr</code>、<code>print_reserve_size</code></td>
    </tr>
    <tr>
      <td><code>function</code></td>
      <td>具命名空間限定的橋接函式</td>
      <td><code>fast_io::operations</code> 中的正規化操作橋樑</td>
      <td><code>output_stream_ref</code>、<code>io_scan_alias</code></td>
    </tr>
  </tbody>
</table>
</div>
<p>全部 2313 條邊分為五種語義關係：<code>refines</code>（390 條頂層合取精化）、<code>uses</code>（853 條內部概念引用）、<code>requires_cpo</code>（679 條概念對 CPO 相依）、<code>op_domain</code>（47 條域/操作繫結）以及 <code>layer</code>（344 條分層根節點連線）。相關內容亦可參閱 <a href="#/concept-tree">概念樹與判定謂詞</a> 與 <a href="#/custom-types">讓物件滿足概念</a>。</p>

<h2 id="pointer-convergence">2. 往指標收斂的樣板（Pointer Convergence）</h2>
<p><code>fast_io</code> 零開銷效能的核心不變式為<strong>「往指標收斂的樣板」</strong>：無論上層控制代碼與待格式化物件如何包裝巢狀，樣板分派皆於編譯期透過兩級正規化剝離所有抽象外殼，使熱路徑只操縱裸指標（<code>char_type*</code> 或 <code>::std::byte const*</code>）：</p>
<ol class="steps">
  <li><strong>邊界投影（<code>output_stream_ref</code>）：</strong>在公開入口 <a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="26789">print_freestanding.h:26789</a>，<code>basic_output_operation_guard</code> 僅呼叫一次 <a class="src" data-src="include/fast_io_core_impl/operations/refs/base.h" data-line="432">operations::output_stream_ref</a>。檔案擁有者或緩衝串流經 <code>output_stream_ref_define</code> / <code>io_stream_ref_define</code> 衰減為輕量級觀察者或 <code>basic_io_buffer_ref</code>（<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/io_buffer_ref.h" data-line="112">io_buffer_ref.h:112</a>）。</li>
  <li><strong>指標三元組緩衝區（<code>has_obuffer_basic_operations</code>）：</strong>於 <a class="src" data-src="include/fast_io_core_impl/operations/refs/output_stream.h" data-line="47">operations/refs/output_stream.h:47</a> 中，緩衝串流暴露四個直接回傳裸指標的內聯 CPO：<code>obuffer_begin</code>、<code>obuffer_curr</code>、<code>obuffer_end</code> 與 <code>obuffer_set_curr</code>。</li>
  <li><strong>快路徑指標寫入與冷路徑溢位：</strong>當剩餘容量 <code>end - curr</code> 足夠容納預留長度時，<code>print_reserve_define</code> 直接向 <code>curr</code> 寫入並以 <code>obuffer_set_curr</code> 提交新指標，全程零系統呼叫（<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="4543">print_freestanding.h:4543</a>）；僅於溢位時才進入 <a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/output.h" data-line="222">write_all_overflow_define</a> 與 <a class="src" data-src="include/fast_io_core_impl/operations/writeimpl/basis.h" data-line="513">write_all_bytes_cold_impl</a>。</li>
  <li><strong>最底層位元組指標系統呼叫葉節點：</strong>所有字元區間重新詮釋為 <code>::std::byte const* [first, last)</code>，最終收斂至 <code>write_some_bytes_overflow_define</code> 觸發單次 OS 系統呼叫（<a class="src" data-src="include/fast_io_hosted/platforms/posix/common.h" data-line="31">posix/common.h:31</a>）。</li>
</ol>

<script type="text/x-code" data-lang="cpp" data-title="往指標收斂的快路徑與冷路徑溢位樣板">
// 1. 熱路徑：直接向裸指標格式化 (print_freestanding.h:4543-4582)
char_type *bcurr{obuffer_curr(outstm)};
char_type *bend{obuffer_end(outstm)};
bool fits{size <= print_obuffer_remaining_size<char_type, output>(bcurr, bend)};
if (fits) [[likely]]
{
    bcurr = print_reserve_define(io_reserve_type<char_type, value_type>, bcurr, t);
    obuffer_set_curr(outstm, bcurr); // 零系統呼叫；僅更新指標暫存器
}

// 2. 冷路徑溢位：退化為位元組指標區間迴圈寫入 (writeimpl/basis.h:526-547)
while ((first = write_some_bytes_overflow_define(outsm, first, last)) != last) { ... }
</script>

<h3 id="six-file-layers">2.1 六層檔案裝置模型與向下 <code>static_cast</code></h3>
<p><code>fast_io</code> 將所有宿主檔案抽象嚴格劃分為自頂向下的六層：<code>filebuf_file</code> &rarr; <code>c_file</code> &rarr; <code>posix_file</code> &rarr; <code>win32_file</code> &rarr; <code>nt_file</code> &rarr; <code>wine_file</code>（詳見 <a href="#/device-layers">六層檔案模型</a>）。所有權從底層向上層移動建構，而任意上層皆可透過顯式 <code>static_cast</code> 向下轉型為更底層的 <code>*_io_observer</code>（<a class="src" data-src="include/fast_io_legacy_impl/filebuf/streambuf_io_observer.h" data-line="39">streambuf_io_observer.h:39</a>、<a class="src" data-src="include/fast_io_legacy_impl/c/impl.h" data-line="633">c/impl.h:633</a>、<a class="src" data-src="include/fast_io_hosted/platforms/posix.h" data-line="501">posix.h:501</a>、<a class="src" data-src="include/fast_io_hosted/platforms/win32.h" data-line="590">win32.h:590</a>、<a class="src" data-src="include/fast_io_hosted/platforms/nt.h" data-line="678">nt.h:678</a>、<a class="src" data-src="include/fast_io_hosted/platforms/wine/wine.h" data-line="15">wine.h:15</a>）。</p>

<h3 id="fast-vs-overflow">2.2 互動式指標收斂動畫追蹤</h3>
<p>在下方動畫控制項中切換五種真實場景——<code>obuf_file</code>、無緩衝 <code>native_file</code>、零系統呼叫 <code>oregion_view</code>、<code>c_file</code>（<a class="src" data-src="include/fast_io_legacy_impl/c/glibc.h" data-line="33">glibc.h:33</a> 的 <code>FILE*</code> 指標技巧）與 <code>io::to&lt;std::string&gt;</code>，並即時調整載荷長度或緩衝剩餘空間，觀察快路徑與溢位路徑的分支切換：</p>
<div class="fio-widget" data-widget="decay-flow" data-config='{"scenario":"obuf","bufferFree":16}'></div>

<h2 id="full-explorer">3. 互動式全量概念-CPO 網路瀏覽器</h2>
<p>下方畫布利用確定性 Barnes-Hut 四元樹力導向演算法在 Canvas2D 中即時繪製<strong>全部 1504 個節點與 2313 條邊</strong>。您可依概念層、節點型別（<code>hub &gt; op &gt; concept &gt; cpo</code>）、公開/details 可見性（內部 <code>details</code> 節點以半透明淡化顯示）與邊型別進行篩選；點擊任一節點即可高亮度顯示其 k-hop 鄰域，並在右側檢視樣板參數、<code>requires</code> 約束、原始碼連結及可點擊的鄰接清單。</p>
<div class="fio-widget" data-widget="concept-network" data-config='{"height":580}'></div>

<h2 id="print-neighborhood">4. <code>op:print</code> 的 2-Hop 聚焦鄰域</h2>
<p>下圖將同一張完整網路預先聚焦於 <code>op:print</code>（<code>hops: 2</code>），直觀呈現值域概念族（<code>printable</code>、<code>reserve_printable</code>、<code>dynamic_reserve_printable</code>、<code>precise_reserve_printable</code>、<code>scatter_printable</code>、<code>context_printable</code>）如何透過 <code>op_domain</code> 與 SRP 輸出裝置概念（<code>stream_output_device</code>、<code>positioned_output_device</code>、<code>region_output_device</code>）及其底層 CPO 相連：</p>
<div class="fio-widget" data-widget="concept-network" data-config='{"focus":"print","hops":2,"height":440}'></div>

<h2 id="cpo-reference">5. 核心 CPO 與 <code>*_define</code> 完整參考</h2>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T>
    requires(::fast_io::operations::defines::has_output_or_io_stream_ref_define<T>)
inline constexpr decltype(auto) output_stream_ref(T &&t);
// ADL 客製化掛勾：output_stream_ref_define(T &&t) 或 io_stream_ref_define(T &&t)
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::operations</code>。原始碼：<a class="src" data-src="include/fast_io_core_impl/operations/refs/base.h" data-line="432">base.h:432</a>。在公開邊界一次性將任意輸出控制代碼正規化為底層觀察者。</p>
  <table class="params">
    <thead><tr><th>參數 / 掛勾</th><th>型別 / 概念</th><th>語義與契約</th><th>備註</th></tr></thead>
    <tbody>
      <tr><td>t</td><td><code>T&amp;&amp;</code>（<code>has_output_or_io_stream_ref_define</code>）</td><td>待投影為正規化輸出觀察者的串流擁有者、包裝器或觀察者控制代碼。</td><td>回傳型別必須宣告 <code>output_char_type</code>。</td></tr>
      <tr><td>output_stream_ref_define</td><td>ADL CPO（<code>ck=define</code>）</td><td>回傳非 cv 可變左值觀察者（直接借用）或純右值代理（邊界具體化一次）。</td><td>須滿足 <code>storable_output_stream_ref_result</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>正規化觀察者的左值參考（借用語義）或依值具體化的代理物件。</div>
  <div class="throws"><strong>例外：</strong>條件式 <code>noexcept(output_stream_ref_nothrow&lt;T&gt;)</code>；僅當底層 ADL 掛勾或代理移動建構拋出時傳播例外。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
char_type *obuffer_begin(T out) noexcept;
char_type *obuffer_curr(T out) noexcept;
char_type *obuffer_end(T out) noexcept;
void obuffer_set_curr(T out, char_type *ptr) noexcept;
</script>
<div class="api-body">
  <p>對應概念：<code>fast_io::operations::decay::defines::has_obuffer_basic_operations</code>（<a class="src" data-src="include/fast_io_core_impl/operations/refs/output_stream.h" data-line="47">output_stream.h:47</a>）。由 <code>basic_io_buffer_ref</code>（<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/output.h" data-line="274">output.h:274</a>）、<code>c_io_observer_unlocked</code>（<a class="src" data-src="include/fast_io_legacy_impl/c/glibc.h" data-line="33">glibc.h:33</a>）及 <code>io_strlike_reference_wrapper</code>（<a class="src" data-src="include/fast_io_core_impl/operations/strlike_reference_wrapper.h" data-line="186">strlike_reference_wrapper.h:186</a>）實作。</p>
  <table class="params">
    <thead><tr><th>參數 / CPO</th><th>型別</th><th>語義與不變式</th><th>預設 / 說明</th></tr></thead>
    <tbody>
      <tr><td>out</td><td>正規化觀察者 <code>T</code></td><td>暴露連續輸出區 <code>[begin, end)</code> 與寫入游標 <code>curr</code> 的緩衝觀察者。</td><td>必須滿足 <code>begin &lt;= curr &lt;= end</code>。</td></tr>
      <tr><td>ptr</td><td><code>output_char_type*</code></td><td>直接記憶體寫入後透過 <code>obuffer_set_curr(out, ptr)</code> 提交的新游標指標。</td><td>僅執行指標指派，絕不觸發 I/O。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong><code>begin/curr/end</code> 回傳精確的 <code>output_char_type*</code> 指標；<code>obuffer_set_curr</code> 回傳 <code>void</code>。</div>
  <div class="throws"><strong>例外：</strong>所有內建緩衝配接器與字串配接器皆為 <code>noexcept</code>。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
void write_all_overflow_define(T out, char_type const *first, char_type const *last);
std::byte const *write_some_bytes_overflow_define(T out, std::byte const *first, std::byte const *last);
</script>
<div class="api-body">
  <p>原始碼：<a class="src" data-src="include/fast_io_core_impl/operations/refs/output_stream.h" data-line="103">output_stream.h:103-110</a>、<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/output.h" data-line="222">io_buffer/output.h:222</a> 與 <a class="src" data-src="include/fast_io_hosted/platforms/posix/common.h" data-line="98">posix/common.h:98</a>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別</th><th>語義與有效範圍</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td>out</td><td>正規化觀察者 <code>T</code></td><td>緩衝串流控制代碼（對應 <code>write_all_overflow_define</code>）或 OS 描述元觀察者（對應 <code>write_some_bytes_overflow_define</code>）。</td><td>僅於快路徑空間不足或無緩衝直寫時進入。</td></tr>
      <tr><td>first, last</td><td><code>char_type const*</code> / <code>std::byte const*</code></td><td>待沖刷並寫入的半開連續區間 <code>[first, last)</code>。</td><td>當 <code>first == last</code> 時不產生寫入。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong><code>write_all_overflow_define</code> 回傳 <code>void</code>；<code>write_some_bytes_overflow_define</code> 回傳已寫入位元組末尾之後的 <code>std::byte const*</code>。</div>
  <div class="throws"><strong>例外：</strong>底層寫入失敗時拋出平台例外（如 <code>fast_io::posix_error</code> / <code>win32_error</code>）。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type>
constexpr std::size_t print_reserve_size(io_reserve_type_t<char_type, T>) noexcept;

template <std::integral char_type>
constexpr char_type *print_reserve_define(io_reserve_type_t<char_type, T>, char_type *iter, T val);
</script>
<div class="api-body">
  <p>對應概念：<code>fast_io::reserve_printable&lt;char_type, T&gt;</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="510">operation.h:510</a>）。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別</th><th>語義與契約</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td>io_reserve_type&lt;C,T&gt;</td><td><code>io_reserve_type_t&lt;char_type, T&gt;</code></td><td>用於 ADL 分派的字元型別與目標值型別標籤。</td><td><code>print_reserve_size</code> 必須為編譯期常數且滿足 <code>0 &lt; size &lt; PTRDIFF_MAX</code>。</td></tr>
      <tr><td>iter</td><td><code>char_type*</code></td><td>至少具備 <code>print_reserve_size</code> 個可寫字元的目標指標。</td><td>可直接指向 <code>obuffer</code> 或 <code>oregion_view</code> 內部記憶體。</td></tr>
      <tr><td>val</td><td><code>T</code></td><td>直接格式化至 <code>[iter, iter + size)</code> 的值物件。</td><td>回傳寫入後的末尾指標，不附加空字元。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong><code>print_reserve_size</code> 回傳靜態 <code>std::size_t</code> 上界；<code>print_reserve_define</code> 回傳推進後的 <code>char_type*</code> 指標。</div>
  <div class="throws"><strong>例外：</strong>整數、指標與多數自訂預留格式化器皆為 <code>noexcept</code>。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
constexpr std::size_t region_size_define(basic_oregion_view<Val> v) noexcept;
constexpr Val *region_output_data_define(basic_oregion_view<Val> v) noexcept;
</script>
<div class="api-body">
  <p>對應概念：<code>fast_io::io::contiguous_output_region</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="476">region_io.h:476</a>、<a class="src" data-src="include/fast_io_core_impl/region_view.h" data-line="456">region_view.h:456</a>）。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別</th><th>語義與不變式</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td>v</td><td><code>basic_oregion_view&lt;Val&gt;</code></td><td>非擁有型有界記憶體視窗 <code>[begin_ptr, end_ptr)</code>。</td><td>零緩衝、零堆積配置、零系統呼叫。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong><code>region_size_define</code> 回傳位元組容量（<code>std::size_t</code>）；<code>region_output_data_define</code> 回傳可寫基底指標 <code>Val*</code>。</div>
  <div class="throws"><strong>例外：</strong>兩個 CPO 皆為嚴格 <code>noexcept</code>；越界呼叫 <code>io::rprint</code> 會在寫入前拋出區域溢位例外。</div>
</div>
</div>

<h2 id="verified-cpp">6. 編譯驗證的 C++26 自訂 CPO 實戰範例</h2>
<p>下方獨立程式定義了自訂 <code>reserve_printable</code> 型別 <code>demo::cpo_point</code> 以及實作 <code>output_stream_ref_define</code>、<code>obuffer_begin/curr/end/set_curr</code>、<code>obuffer_overflow</code> 與 <code>write_all_overflow_define</code> 的自訂緩衝裝置 <code>demo::tiny_put_sink</code>，現場驗證了快路徑寫入、溢位沖刷、零系統呼叫 <code>oregion_view</code> 以及 <code>io::to&lt;std::string&gt;</code>：</p>
<script type="text/x-code" data-lang="cpp" data-title="cpo_pointer_convergence_demo.cc">
#include <array>
#include <cstddef>
#include <string>
#include <string_view>
#include <fast_io.h>

namespace demo
{

struct cpo_point { int x{}; int y{}; };

template <::std::integral char_type>
inline constexpr ::std::size_t print_reserve_size(
    ::fast_io::io_reserve_type_t<char_type, cpo_point>) noexcept
{
    constexpr ::std::size_t int_bound{
        ::fast_io::print_reserve_size(::fast_io::io_reserve_type<char_type, int>)};
    return 3u + 2u * int_bound;
}

template <::std::integral char_type>
inline constexpr char_type *print_reserve_define(
    ::fast_io::io_reserve_type_t<char_type, cpo_point>,
    char_type *iter, cpo_point pt) noexcept
{
    *iter++ = static_cast<char_type>('(');
    iter = ::fast_io::print_reserve_define(::fast_io::io_reserve_type<char_type, int>, iter, pt.x);
    *iter++ = static_cast<char_type>(',');
    iter = ::fast_io::print_reserve_define(::fast_io::io_reserve_type<char_type, int>, iter, pt.y);
    *iter++ = static_cast<char_type>(')');
    return iter;
}

struct tiny_put_sink
{
    ::std::array<char, 8> buf{};
    char *curr{buf.data()};
    ::std::string committed;
    ::std::size_t overflow_flushes{};
};

struct tiny_put_sink_ref
{
    using output_char_type = char;
    tiny_put_sink *sink{};
};

inline constexpr tiny_put_sink_ref output_stream_ref_define(tiny_put_sink &s) noexcept { return {&s}; }
inline constexpr tiny_put_sink_ref output_stream_ref_define(tiny_put_sink_ref r) noexcept { return r; }
inline constexpr char *obuffer_begin(tiny_put_sink_ref r) noexcept { return r.sink->buf.data(); }
inline constexpr char *obuffer_curr(tiny_put_sink_ref r) noexcept { return r.sink->curr; }
inline constexpr char *obuffer_end(tiny_put_sink_ref r) noexcept { return r.sink->buf.data() + r.sink->buf.size(); }
inline constexpr void obuffer_set_curr(tiny_put_sink_ref r, char *p) noexcept { r.sink->curr = p; }

inline void write_all_overflow_define(tiny_put_sink_ref r, char const *first, char const *last)
{
    auto *s = r.sink;
    if (s->curr != s->buf.data())
    {
        s->committed.append(s->buf.data(), static_cast<::std::size_t>(s->curr - s->buf.data()));
        s->curr = s->buf.data();
    }
    if (first != last) s->committed.append(first, static_cast<::std::size_t>(last - first));
    ++s->overflow_flushes;
}

inline void obuffer_overflow(tiny_put_sink_ref r, char ch) { write_all_overflow_define(r, &ch, &ch + 1); }

inline void output_stream_buffer_flush_define(tiny_put_sink_ref r)
{
    auto *s = r.sink;
    if (s->curr != s->buf.data())
    {
        s->committed.append(s->buf.data(), static_cast<::std::size_t>(s->curr - s->buf.data()));
        s->curr = s->buf.data();
    }
}

} // namespace demo

static_assert(::fast_io::reserve_printable<char, demo::cpo_point>);
static_assert(::fast_io::io::buffered_stream_output_device<demo::tiny_put_sink>);

int main()
{
    demo::tiny_put_sink sink;
    ::fast_io::io::print(sink, demo::cpo_point{3, 4}); // 快路徑寫入 8 位元組緩衝區
    auto const buffered_after_fast{static_cast<::std::size_t>(sink.curr - sink.buf.data())};
    auto const flushes_after_fast{sink.overflow_flushes};

    ::fast_io::io::print(sink, demo::cpo_point{100, 200}); // 觸發 write_all_overflow_define
    ::fast_io::operations::output_stream_buffer_flush(sink);

    char reg_buf[24]{};
    ::fast_io::oregion_view reg{reg_buf};
    auto const reg_end{::fast_io::io::rprint(reg, 0u, "R:", demo::cpo_point{7, 9})};
    auto const str_val{::fast_io::io::to<::std::string>("TO:", demo::cpo_point{1, 2})};

    ::fast_io::io::println(
        "fast_buffered=", buffered_after_fast,
        " fast_flushes=", flushes_after_fast,
        " total_flushes=", sink.overflow_flushes,
        " sink=\"", sink.committed, "\"",
        " region_end=", reg_end,
        " region=\"", ::std::string_view(reg_buf, reg_end), "\"",
        " to=\"", str_val, "\"");
}
</script>
<script type="text/x-code" data-lang="text" data-title="實測標準輸出 (g++ -std=c++26 -O2 -I include -pthread)">
fast_buffered=5 fast_flushes=0 total_flushes=1 sink="(3,4)(100,200)" region_end=7 region="R:(7,9)" to="TO:(1,2)"
</script>
`
});
