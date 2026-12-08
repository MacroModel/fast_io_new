FIO.page('zh-TW', 'concept-tree', {
  title: '概念樹與判定謂詞',
  lead: '互動式探索 fast_io 在值域 (V) 與裝置域 (D = S, P, R) 中的完整概念精化層級，並結合 C++26 編譯器實測矩陣驗證各型別與裝置所滿足的概念述詞。',
  badges: [
    { kind: 'info', text: 'C++20 概念格架構' },
    { kind: 'ok', text: '36×36 編譯器實測矩陣' }
  ],
  html: String.raw`
<div class="callout note"><strong>只想在業務程式中呼叫 <code>io::print</code> / <code>io::scan</code>？</strong>您無須先理解這套概念格。請先閱讀使用者指南（<a href="#/quickstart">快速開始</a>、<a href="#/tut-output">基礎輸出</a>、<a href="#/tut-files">檔案操作</a>）；本頁為面向函式庫維護者與進階擴充作者的型別分類參考。</div>

<p><strong>為何同樣寫一行 <code>fast_io::io::println(dev, 42)</code>，面對不同裝置會走出完全不同的零開銷路徑？</strong>請先看以下兩段常見呼叫：</p>
<script type="text/x-code" data-lang="cpp">
fast_io::obuf_file buffered("a.txt");
fast_io::native_file raw("b.txt");
fast_io::io::println(buffered, 42); // 命中放區直寫路徑：零系統呼叫
fast_io::io::println(raw, 42);      // 無使用者態緩衝區：堆疊格式化後一次 write 系統呼叫
</script>
<p><code>fast_io</code> 不依賴繼承或虛擬函式來決定路徑，而是以 C++20 概念（如 <code>buffered_stream_output_device</code> 與 <code>reserve_printable</code>）在編譯期完成靜態分類，只實例化最快分支。</p>

<h2 id="architecture-spec">1. <code>fast_io_concept.h</code>（§1–§9）的分層規範</h2>
<p>相較於標準程式庫以虛擬函式與多重繼承（<code>std::ios_base</code> &rarr; <code>std::basic_istream</code>）組成的封閉繼承樹，<code>fast_io</code> 於 <a class="src" data-src="include/fast_io_concept.h" data-line="1">fast_io_concept.h</a>（§1–§9）定義了兩個正交概念域：值表示域（<code>V</code>）與裝置存取域（<code>D</code>），兩者透過客製點物件（CPO）在編譯期以零執行期成本完成對接。</p>

<h3 id="v-vs-d">1.1 值域（<code>V</code>）與裝置域（<code>D</code>）</h3>
<ul>
  <li><strong>值域（<code>V</code>）</strong>：規範純量、字串、操縱器與使用者自訂型別如何序列化（<code>reserve_printable</code>、<code>dynamic_reserve_printable</code>、<code>precise_reserve_printable</code>、<code>scatter_printable</code>、<code>context_printable</code>、<code>printable</code>）、掃描剖析（<code>contiguous_scannable</code>、<code>context_scannable</code>、<code>terminal_scannable</code>）或扮演類字串容器（<code>strlike</code>）。</li>
  <li><strong>裝置域（<code>D</code>）</strong>：依據控制碼／觀察器存取語義（<code>stream_output_device</code>、<code>positioned_output_device</code>、<code>region_output_device</code>）、放區／緩衝區暴露（<code>buffered_stream_output_device</code>、<code>has_obuffer_basic_operations</code>）、互斥鎖協定（<code>has_output_or_io_stream_mutex_ref_define</code>）與正交執行指示器（<code>async</code>、<code>parallel</code>、<code>tx</code>）區分裝置能力。</li>
</ul>

<h3 id="spr-families">1.2 三大存取語義家族：串流（<code>S</code>）、定位（<code>P</code>）與區域（<code>R</code>）</h3>
<p>依據 <a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="160">region_io.h:160–720</a> 之形式化約束，裝置概念明確區隔出下列三個家族：</p>
<table>
  <thead><tr><th>樞紐</th><th>存取模型</th><th>游標模型</th><th>代表概念</th><th>實測滿足型別範例</th></tr></thead>
  <tbody>
    <tr><td><code>hub:S</code></td><td>串流（<code>S</code>）</td><td>具狀態循序串流或放區指標 <code>[curr, end)</code></td><td><code>io::stream_input_device</code>、<code>io::stream_output_device</code>、<code>io::buffered_stream_output_device</code></td><td><code>native_file</code>、<code>obuf_file</code>、<code>c_file_unlocked</code>、<code>obuffer_view</code></td></tr>
    <tr><td><code>hub:P</code></td><td>定位（<code>P</code>）</td><td>無內部游標，每次呼叫顯式指定檔案位元組位移（<code>pread</code>/<code>pwrite</code>）</td><td><code>io::positioned_input_device</code>、<code>io::positioned_output_device</code>、<code>io::vectored_positioned_output_device</code></td><td><code>native_file</code>、<code>posix_file</code>、<code>c_file</code>、<code>c_file_unlocked</code></td></tr>
    <tr><td><code>hub:R</code></td><td>區域（<code>R</code>）</td><td>無狀態有界記憶體區間，由呼叫端傳入元素位移</td><td><code>io::region_size_measurable</code>、<code>io::contiguous_output_region</code>、<code>io::sliceable_output_region</code></td><td><code>oregion_view</code>、<code>iregion_view</code>、<code>ioregion_view</code></td></tr>
  </tbody>
</table>

<h2 id="value-concepts">2. 值序列化與掃描述詞</h2>
<p><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="511">operation.h</a> 中的值概念構成一套編譯期代價模型：輸出分派器總是優先採用緩衝區保證最強、複製次數最少的協定。請注意，像 <code>double</code> 與字串字面量 <code>"hello"</code> 首先滿足 <code>alias_printable</code>，經 <code>io_print_alias</code> 衰變後才滿足 <code>reserve_printable</code>。</p>

<h3 id="api-reserve-printable"><code>reserve_printable</code> 與 <code>dynamic_reserve_printable</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename char_type, typename T>
concept reserve_printable = std::integral<char_type> && requires(T t, char_type *ptr) {
    { print_reserve_size(io_reserve_type<char_type, std::remove_cvref_t<T>>) } -> std::same_as<std::size_t>;
    typename std::integral_constant<std::size_t, print_reserve_size(io_reserve_type<char_type, std::remove_cvref_t<T>>)>;
    { print_reserve_define(io_reserve_type<char_type, std::remove_cvref_t<T>>, ptr, t) } -> std::same_as<char_type *>;
};
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io</code>。原始碼：<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="511">operation.h:511</a>（<code>reserve_printable</code>）與 <a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="552">L552</a>（<code>dynamic_reserve_printable</code>）。</p>
  <table class="params">
    <thead><tr><th>參數 / CPO</th><th>簽章 / 約束</th><th>契約語義</th><th>實測代表型別</th></tr></thead>
    <tbody>
      <tr><td>char_type</td><td><code>std::integral&lt;char_type&gt;</code></td><td>目標字元碼元型別（<code>char</code>、<code>char8_t</code>、<code>wchar_t</code>、<code>char16_t</code>、<code>char32_t</code>）。</td><td>預設窄串流使用 <code>char</code>。</td></tr>
      <tr><td>T</td><td>值或操縱器型別</td><td>上界必須大於零且小於 <code>PTRDIFF_MAX</code>；<code>reserve_printable</code> 要求常數運算式上界，<code>dynamic_reserve_printable</code> 允許依物件狀態於執行期計算。</td><td><code>int</code>（11B）、<code>mnp::hex</code>（9B）、<code>fast_io::string</code>（動態）。</td></tr>
      <tr><td>print_reserve_define</td><td><code>(tag, char_type* iter, T) -&gt; char_type*</code></td><td>自 <code>iter</code> 起寫入字元且不得超過預留上界，傳回實際寫入結尾指標。</td><td>讓 <code>obuf_file</code> 得以於放區原地格式化。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>概念判定結果：</strong>常數運算式證明（<code>integral_constant</code>）與尾指標回傳契約成立時求值為 <code>true</code>。</div>
  <div class="throws"><strong>診斷特性：</strong>若 <code>print_reserve_size</code> 非 constexpr 或回傳 <code>0</code>，概念會安全退回 <code>false</code>，不引發硬編譯錯誤。</div>
</div>
</div>

<h3 id="api-scatter-printable"><code>scatter_printable</code> 與 <code>precise_reserve_printable</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename char_type, typename T>
concept scatter_printable = scatter_printable_for<char_type, T &&>;

template <typename char_type, typename T>
concept precise_reserve_printable =
    std::integral<char_type> && (reserve_printable<char_type, T> || dynamic_reserve_printable<char_type, T>) &&
    requires(T t, char_type *ptr, std::size_t n) {
        { print_reserve_precise_size(io_reserve_type<char_type, std::remove_cvref_t<T>>, t) } -> std::same_as<std::size_t>;
        print_reserve_precise_define(io_reserve_type<char_type, std::remove_cvref_t<T>>, ptr, n, t);
    };
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io</code>。原始碼：<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="2278">operation.h:2278</a>（<code>scatter_printable</code>）與 <a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="1597">L1597</a>（<code>precise_reserve_printable</code>）。</p>
  <table class="params">
    <thead><tr><th>概念</th><th>主要 CPO</th><th>記憶體 / 生命週期保證</th><th>相關精化概念</th></tr></thead>
    <tbody>
      <tr><td><code>scatter_printable</code></td><td><code>print_scatter_define</code></td><td>直接傳回指向既有無須複製資料區之 <code>basic_io_scatter_t&lt;char_type&gt;{base, len}</code>。</td><td><code>borrowed_scatter_source</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="2292">L2292</a>）證明描述子在整個列印操作期間維持有效。</td></tr>
      <tr><td><code>precise_reserve_printable</code></td><td><code>print_reserve_precise_size</code></td><td>事先回報精確字元長度，讓 <code>concat</code> / <code>io::to&lt;std::string&gt;</code> 單次精準配置記憶體。</td><td><code>static_precise_reserve_printable</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="1738">L1738</a>）更要求精確長度亦為編譯期常數。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>概念判定結果：</strong>啟用零複製 <code>writev</code> 分散合併與單次精確 <code>concat</code> 配置。</div>
  <div class="throws"><strong>契約提醒：</strong>未標記 <code>borrowed_scatter_source</code> 的 <code>scatter_printable</code> 物件必須立即消耗，不可跨相鄰引數保留指標。</div>
</div>
</div>

<h2 id="device-concepts">3. 裝置存取述詞與精化圖譜</h2>
<p>對照上方實測矩陣可以發現控制碼型別與衰變後觀察器的細緻差異：</p>
<ul>
  <li><strong>放區基本操作</strong>：<code>fast_io::obuf_file</code> 滿足 <code>io::stream_output_device</code> 與 <code>io::positioned_output_device</code>，而透過 <code>operations::output_stream_ref(obuf)</code> 取得的 <code>obuf_file_ref</code> 及 <code>c_file_unlocked</code> 才直接滿足 <code>has_obuffer_basic_operations</code>。</li>
  <li><strong>互斥鎖協議</strong>：<code>fast_io::c_file</code> 封裝了 stdio 鎖定並滿足 <code>has_output_or_io_stream_mutex_ref_define</code>，確保多引數 <code>io::print</code> 僅鎖定一次而非每個引數重複上鎖。</li>
  <li><strong>連續區域隔離</strong>：<code>oregion_view</code> 滿足 <code>region_size_measurable</code>、<code>region_output_device</code>、<code>contiguous_output_region</code> 與 <code>sliceable_output_region</code>，並在編譯期拒絕 <code>contiguous_input_region</code>。</li>
</ul>

<h3 id="api-device-predicates"><code>io::stream_output_device</code>、<code>io::positioned_output_device</code> 與 <code>io::contiguous_output_region</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
namespace fast_io::io {
  template <typename T> concept stream_output_device = ...;
  template <typename T> concept positioned_output_device = ...;
  template <typename R> concept contiguous_output_region = region_size_measurable<R> && ...;
}
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::io</code>。原始碼：<a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="250">region_io.h</a>。</p>
  <table class="params">
    <thead><tr><th>概念</th><th>樣板參數</th><th>必要操作</th><th>非滿足對照</th></tr></thead>
    <tbody>
      <tr><td><code>stream_output_device</code></td><td><code>T</code></td><td>可經 <code>output_stream_ref</code> 衰變為具備循序寫出 CPO 的串流觀察器。</td><td><code>ibuf_file</code>、<code>oregion_view</code> 為 <code>false</code>。</td></tr>
      <tr><td><code>positioned_output_device</code></td><td><code>T</code></td><td>支援無狀態隨機位元組位移寫入（<code>pwrite_some_bytes</code> / <code>pwrite_all_bytes</code>）。</td><td><code>obuffer_view</code> 為 <code>false</code>（僅串流緩衝）。</td></tr>
      <tr><td><code>contiguous_output_region</code></td><td><code>R</code></td><td>精化自 <code>region_size_measurable&lt;R&gt;</code>，公開可寫連續基址指標與元素容量。</td><td>唯讀的 <code>iregion_view</code> 為 <code>false</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>概念判定結果：</strong>於多載解析期間明確區隔 <code>io::print</code> (<code>S</code>)、<code>io::pprint</code> (<code>P</code>) 與 <code>io::rprint</code> (<code>R</code>)。</div>
  <div class="throws"><strong>約束行為：</strong>裝置模型不符時在概念包容檢查階段即行中止，避免深層樣板展開產生冗長錯誤。</div>
</div>
</div>

<h2 id="interactive">4. 互動式概念樹與實測滿足矩陣</h2>
<p>掌握上述值域 <code>V</code> 與裝置域 <code>D = S, P, R</code> 的分類邏輯後，即可於下方互動瀏覽器探索自 <a class="src" data-src="include/fast_io_concept.h" data-line="1">fast_io_concept.h</a>、<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="1">operation.h</a> 與 <a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="160">region_io.h</a> 擷取的 955 個概念節點，切換根樞紐（<code>hub:V</code>、<code>hub:S</code>、<code>hub:P</code>、<code>hub:R</code> 與 <code>layer:tx</code>、<code>layer:async</code> 等擴充層），並在右側<strong>滿足該概念的型別</strong>分頁檢視 <code>g++ -std=c++26</code> 實測 36&times;36 矩陣：</p>

<div class="fio-widget" data-widget="concept-tree" data-config='{"root":"hub:S","expandDepth":2,"publicOnly":true}'></div>

<h2 id="compiled-asserts">5. 實測 C++26 <code>static_assert</code> 概念驗證</h2>
<p>以下獨立程式針對 <code>V</code>、<code>S</code>、<code>P</code>、<code>R</code> 四大樞紐的代表概念執行編譯期 <code>static_assert</code> 驗證，已由 <code>g++ -std=c++26 -O2 -I include -pthread</code> 實測編譯執行：</p>

<script type="text/x-code" data-lang="cpp">
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_dsal/string.h>

// V-domain (Value print/scan/string concepts)
static_assert(fast_io::reserve_printable<char, int>);
static_assert(fast_io::dynamic_reserve_printable<char, fast_io::string>);
static_assert(fast_io::precise_reserve_printable<char, decltype(fast_io::mnp::hex(0u))>);
static_assert(fast_io::scatter_printable<char, fast_io::basic_io_scatter_t<char>>);
static_assert(fast_io::borrowed_scatter_source<char, std::string_view>);
static_assert(fast_io::strlike<char, std::string>);

// S-domain (Stream & Buffered Stream devices)
static_assert(fast_io::io::stream_output_device<fast_io::native_file>);
static_assert(fast_io::io::stream_output_device<fast_io::obuf_file>);
static_assert(fast_io::io::buffered_stream_output_device<fast_io::c_file_unlocked>);
static_assert(!fast_io::io::buffered_stream_output_device<fast_io::native_file>);

// P-domain (Positioned devices)
static_assert(fast_io::io::positioned_output_device<fast_io::native_file>);
static_assert(fast_io::io::positioned_io_device<fast_io::posix_file>);
static_assert(!fast_io::io::positioned_output_device<fast_io::obuffer_view>);

// R-domain (Region views)
static_assert(fast_io::io::region_size_measurable<fast_io::oregion_view>);
static_assert(fast_io::io::contiguous_output_region<fast_io::oregion_view>);
static_assert(fast_io::io::region_io_device<fast_io::ioregion_view>);
static_assert(!fast_io::io::contiguous_input_region<fast_io::oregion_view>);

int main() {
  fast_io::io::println(
      "static_assert ok: reserve(int)=", fast_io::reserve_printable<char, int>,
      " buffered(c_unlocked)=", fast_io::io::buffered_stream_output_device<fast_io::c_file_unlocked>,
      " region(oregion)=", fast_io::io::contiguous_output_region<fast_io::oregion_view>);
  return 0;
}
</script>

<script type="text/x-code" data-lang="text">
static_assert ok: reserve(int)=1 buffered(c_unlocked)=1 region(oregion)=1
</script>

<p>下一步：前往 <a href="#/print-dispatch">CPO 如何選擇最佳 print</a> 追蹤分派邏輯，或參考 <a href="#/stream">串流語義</a>、<a href="#/positioned">定位語義</a> 與 <a href="#/region">區域語義</a>。</p>
`
});
