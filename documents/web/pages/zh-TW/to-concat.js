FIO.page('zh-TW', 'to-concat', {
  title: 'to / inplace_to / concat',
  lead: '無須 S/P/R 裝置端點的純值域轉換 (V_out* → V_in / V_str)：以 io::to 建構目標值，以 io::inplace_to 重複利用既有目標緩衝，並以 concat_std 與 concat_fast_io（及其編譯期 fast_io::fmt 前端）無歧義地具體化完整字串。',
  badges: [
    { kind: 'info', text: '純值域態射 V_out* → V_in' },
    { kind: 'ok', text: '支援 constexpr 與精確預留' }
  ],
  html: String.raw`
<div class="callout note"><strong>在應用程式中使用 fast_io？</strong>請參閱使用者指南：<a href="#/tut-strings">字串串接與文字轉換</a></div>
<h2 id="overview">1. 純值域態射：<code>to</code> 與 <code>concat</code></h2>
<p>與 <code>print</code> 和 <code>scan</code> 不同，<code>to</code> 與 <code>concat</code> 皆不接收串流/定位/區域裝置端點，而是在記憶體中直接將可列印產生者（<code>V_out(Char)</code>）與目標消費者組合（<a class="src" data-src="include/fast_io_core_impl/to.h" data-line="1">to.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/semantic_composition.h" data-line="36">semantic_composition.h</a>）：</p>
<ul>
  <li><strong><code>io::to&lt;T&gt;</code> 與 <code>io::inplace_to</code></strong>：將來源片段格式化為有界字元序列，再依 <code>T</code> 的掃描協定剖析出目標值（例如整數剖析、<code>mnp::hex_get</code> 或字串依空白切分的單一詞法權杖）。</li>
  <li><strong><code>fast_io::concat_std</code> 與 <code>fast_io::concat_fast_io</code></strong>：透過 <code>strlike</code> 協定（<a class="src" data-src="include/fast_io_core_impl/concepts/strlike.h" data-line="101">strlike.h</a>）把<em>完整</em>輸出序列（保留全部空白與換行）直接具體化進 <code>std::basic_string&lt;Char&gt;</code> 或 <code>fast_io::basic_string&lt;Char&gt;</code>。</li>
</ul>

<div class="callout warn">
  <p class="callout-title">關鍵區別：<code>io::to&lt;std::string&gt;</code> vs. <code>fast_io::concat_std</code></p>
  <p>由於 <code>io::to&lt;std::string&gt;("port=", 8080, " ok=", true)</code> 會將拼接字元交給 <code>std::string</code> 的預設掃描器，掃描會在首個 C 空白字元處停止，只會得到 <code>"port=8080"</code>！若要保留空白進行完整字串串接，請務必使用 <code>fast_io::concat_std(...)</code> 或 <code>fast_io::concat_fast_io(...)</code>（見第 6 節實測輸出）。</p>
</div>

<h2 id="to-api">2. 值建構與原地覆寫：<code>io::to</code> 與 <code>io::inplace_to</code></h2>

<h3 id="api-to"><code>io::to</code>、<code>basic_to</code>、<code>wto</code>、<code>u8to</code>、<code>u16to</code>、<code>u32to</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type, typename T, typename... Args>
    requires(!annotated_operand<Args> && ...)
inline constexpr T basic_to(Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <typename T, typename... Args> [[nodiscard]] inline constexpr T to(Args &&...args);
template <typename T, typename... Args> [[nodiscard]] inline constexpr T wto(Args &&...args);
template <typename T, typename... Args> [[nodiscard]] inline constexpr T u8to(Args &&...args);
template <typename T, typename... Args> [[nodiscard]] inline constexpr T u16to(Args &&...args);
template <typename T, typename... Args> [[nodiscard]] inline constexpr T u32to(Args &&...args);
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::io</code>（並於 <code>fast_io</code> 匯出）。原始碼：<a class="src" data-src="include/fast_io_core_impl/to.h" data-line="2837">to.h</a>（L2837–2912）與 <a class="src" data-src="share/fast_io/fast_io_inc/io.inc" data-line="16">io.inc</a>。完整支援 <code>constexpr</code> 編譯期求值。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>char_type</td><td><code>std::integral</code></td><td><code>basic_to</code> 的中介字元域；各別名固定對應寬度：<code>to</code>=<code>char</code>、<code>wto</code>=<code>wchar_t</code>、<code>u8to</code>=<code>char8_t</code>、<code>u16to</code>=<code>char16_t</code>、<code>u32to</code>=<code>char32_t</code>。</td><td><code>basic_to</code> 須顯式指定。</td></tr>
      <tr><td>T</td><td><code>convertible_to&lt;char_type, T, Args...&gt;</code></td><td>建構並回傳的目標型別。空參數包時直接回傳預設建構的 <code>T()</code>。</td><td>純量目標在掃描前會先值初始化。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>零個或多個可列印值/操縱器（如 <code>mnp::left</code>、<code>mnp::hex</code>、語義 <code>pack</code>/<code>cond</code>/<code>io_null</code>）。受禁止的原始指標等型別會觸發 <code>static_assert</code>。</td><td>由左至右串接為邏輯輸入 <em>S<sub>1</sub> &middot; &hellip; &middot; S<sub>k</sub></em>，末尾觸發終端 EOF。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>新建構的 <code>T</code> 物件（<code>to</code>/<code>wto</code>/<code>u8to</code>/<code>u16to</code>/<code>u32to</code> 皆標註 <code>[[nodiscard]]</code>）。</div>
  <div class="throws"><strong>例外：</strong>剖析 <code>T</code> 失敗時拋出 <code>fast_io::error</code>（<code>parse_code::end_of_file</code> / <code>invalid</code> / <code>overflow</code>）或 <code>std::parse_errc</code>。</div>
</div>
</div>

<h3 id="api-inplace-to"><code>io::inplace_to</code>、<code>basic_inplace_to</code>、<code>winplace_to</code>、<code>u8inplace_to</code>、<code>u16inplace_to</code>、<code>u32inplace_to</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type, typename T, typename... Args>
    requires(!annotated_operand<T>) && (!annotated_operand<Args> && ...)
inline constexpr void basic_inplace_to(T &&t, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <typename T, typename... Args> inline constexpr void inplace_to(T &&t, Args &&...args);
template <typename T, typename... Args> inline constexpr void winplace_to(T &&t, Args &&...args);
template <typename T, typename... Args> inline constexpr void u8inplace_to(T &&t, Args &&...args);
template <typename T, typename... Args> inline constexpr void u16inplace_to(T &&t, Args &&...args);
template <typename T, typename... Args> inline constexpr void u32inplace_to(T &&t, Args &&...args);
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::io</code>。原始碼：<a class="src" data-src="include/fast_io_core_impl/to.h" data-line="2559">to.h</a>（L2559–2633）。將可列印引數直接轉換並寫入既有的掃描目標（例如重用字串容量或經由 <code>mnp::hex_get(x)</code> 寫入）。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>char_type</td><td><code>std::integral</code></td><td><code>basic_inplace_to</code> 的中介字元域；前綴版分別固定為 <code>char</code>/<code>w</code>/<code>u8</code>/<code>u16</code>/<code>u32</code>。</td><td>所有來源引數須於對應字元域可列印。</td></tr>
      <tr><td>t</td><td><code>T&amp;&amp;</code></td><td>既有的可變掃描目標（如 <code>std::string&amp;</code>、<code>int&amp;</code>）或右值掃描代理（<code>mnp::hex_get(x)</code>、<code>mnp::scan_pack(...)</code>）。</td><td>會覆寫目標現有內容而非向尾端附加。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>構成待剖析輸入文字的可列印引數序列。</td><td>當來源證明不含空白且目標允許直接建構時，走單趟零掃描快路徑。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong><code>void</code>。</div>
  <div class="throws"><strong>例外：</strong>掃描或目標記憶體配置失敗時拋出例外。</div>
</div>
</div>

<h2 id="concat-api">3. 字串具體化：<code>concat_std</code> 與 <code>concat_fast_io</code></h2>

<h3 id="api-concat-std"><code>fast_io::concat_std</code>（<code>w</code> / <code>u8</code> / <code>u16</code> / <code>u32</code> 與 <code>concatln_std</code>）</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename... Args> [[nodiscard]] inline constexpr auto concat_std(Args &&...args);
template <typename... Args> [[nodiscard]] inline constexpr auto wconcat_std(Args &&...args);
template <typename... Args> [[nodiscard]] inline constexpr auto u8concat_std(Args &&...args);
template <typename... Args> [[nodiscard]] inline constexpr auto u16concat_std(Args &&...args);
template <typename... Args> [[nodiscard]] inline constexpr auto u32concat_std(Args &&...args);

// 行尾附加 '\n' 的變體：
template <typename... Args> [[nodiscard]] inline constexpr auto concatln_std(Args &&...args);
// 以及 wconcatln_std, u8concatln_std, u16concatln_std, u32concatln_std
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io</code>。原始碼：<a class="src" data-src="include/fast_io_unit/string_impl/concat_std.h" data-line="12">string_impl/concat_std.h</a>（L12–158）。將所有引數格式化並具體化為標準字串 <code>std::basic_string&lt;Char&gt;</code>（<code>std::string</code>、<code>std::wstring</code>、<code>std::u8string</code>、<code>std::u16string</code>、<code>std::u32string</code>）。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>零個或多個符合字元域的可列印值或操縱器。</td><td>一次性計算總容量上限並直接寫入目標 SSO 或堆積緩衝區（透過 <code>strlike</code>）。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>包含完整格式化文字的 <code>std::basic_string&lt;Char&gt;</code>（支援 C++20 <code>constexpr</code>）。</div>
  <div class="throws"><strong>例外：</strong>記憶體配置或列印客製化點失敗時拋出例外（Herbceptions 下附帶精確 <code>throws(...)</code>）。</div>
</div>
</div>

<h3 id="api-concat-fast-io"><code>fast_io::concat_fast_io</code>、<code>basic_concat_fast_io</code> 與 <code>tlc</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type, typename... Args>
constexpr inline auto basic_concat_fast_io(Args &&...args);

template <typename... Args> constexpr inline auto concat_fast_io(Args &&...args);
template <typename... Args> constexpr inline auto wconcat_fast_io(Args &&...args);
template <typename... Args> constexpr inline auto u8concat_fast_io(Args &&...args);
template <typename... Args> constexpr inline auto u16concat_fast_io(Args &&...args);
template <typename... Args> constexpr inline auto u32concat_fast_io(Args &&...args);
// + concatln_fast_io, wconcatln_fast_io, u8concatln_fast_io, u16concatln_fast_io, u32concatln_fast_io
// + fast_io::tlc::{basic_concat_fast_io_tlc, concat_fast_io_tlc, ...}
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io</code>（以及執行緒區域配置器版本 <code>fast_io::tlc</code>）。標頭檔：<code>&lt;fast_io_dsal/string.h&gt;</code>（<a class="src" data-src="include/fast_io_dsal/string.h" data-line="78">fast_io_dsal/string.h</a>，L78–256）。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>char_type</td><td><code>std::integral</code></td><td><code>basic_concat_fast_io</code> / <code>basic_concat_fast_io_tlc</code> 的目標字元型別。</td><td>便捷別名透過 <code>w</code>/<code>u8</code>/<code>u16</code>/<code>u32</code> 前綴固定。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>對應字元域中的可列印參數包。</td><td>不依賴 <code>&lt;string&gt;</code>，直接利用 <code>fast_io::basic_string</code> 可寫 put 區，無 <code>std::string</code> 過度零初始化開銷。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong><code>fast_io::basic_string&lt;Char&gt;</code>（<code>fast_io::string</code> / <code>wstring</code> / <code>u8string</code> / <code>u16string</code> / <code>u32string</code>），或 <code>*_tlc</code> 對應的 <code>fast_io::tlc::basic_string&lt;Char&gt;</code>。</div>
  <div class="throws"><strong>例外：</strong>記憶體配置或格式化例外。</div>
</div>
</div>

<h3 id="deprecated-concat">為何 <code>fast_io::concat</code> 已被標記為 <code>[[deprecated]]</code></h3>
<div class="callout warn">
  <p class="callout-title">已棄用：請一律使用 <code>concat_std</code> 或 <code>concat_fast_io</code></p>
  <p>在 <a class="src" data-src="include/fast_io_unit/string_impl/concat.h" data-line="7">string_impl/concat.h</a>（L7–158）中，<code>fast_io::concat</code>、<code>wconcat</code>、<code>u8concat</code>、<code>u16concat</code>、<code>u32concat</code> 與 <code>*concatln</code> 全部標有 <code>[[deprecated("use ::fast_io::concat_std instead")]]</code>。顯式區分 <code>concat_std</code>（建構 <code>std::basic_string</code>）與 <code>concat_fast_io</code>（建構 DSAL <code>fast_io::basic_string</code>），可消除容器歸屬歧義，並防止純 DSAL 或 freestanding 程式碼意外引入標準函式庫 <code>&lt;string&gt;</code>。</p>
</div>

<h2 id="fmt-to-concat">4. 編譯期格式字串前端（<code>fast_io::fmt</code>）</h2>
<p>引入標頭檔 <code>&lt;fast_io_format/format.h&gt;</code>（或依需求引入 <code>&lt;fast_io_format/to.h&gt;</code>、<code>&lt;fast_io_format/concat_std.h&gt;</code>、<code>&lt;fast_io_format/concat_fast_io.h&gt;</code>）。</p>

<h3 id="api-fmt-to"><code>fmt::to</code>、<code>fmt::printf_to</code> 與 <code>fmt::inplace_to</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 大括號語法同時支援兩種範本參數順序：
template <basic_fixed_string format_literal, typename result_type, typename... Args>
[[nodiscard]] inline constexpr result_type to(Args &&...arguments);

template <typename result_type, basic_fixed_string format_literal, typename... Args>
[[nodiscard]] inline constexpr result_type to(Args &&...arguments);
// + wto, u8to, u16to, u32to; 以及 printf_to, wprintf_to, u8printf_to, u16printf_to, u32printf_to

template <basic_fixed_string format_literal, typename target_type, typename... Args>
inline constexpr void inplace_to(target_type &&target, Args &&...arguments);
// + winplace_to, u8inplace_to, u16inplace_to, u32inplace_to, inplace_printf_to
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::fmt</code>。原始碼：<a class="src" data-src="include/fast_io_format/to.h" data-line="22">fast_io_format/to.h</a>（L22–248）與 <a class="src" data-src="include/fast_io_format/async_to.h" data-line="44">async_to.h</a>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>format_literal</td><td><code>basic_fixed_string</code>（NTTP）</td><td>匹配寬度的編譯期大括號（<code>{}</code>）或百分比（<code>%</code>）格式範本。</td><td>支援 <code>fmt::to&lt;"{}", int&gt;(v)</code> 與目標在前的 <code>fmt::to&lt;int, "{}"&gt;(v)</code>。</td></tr>
      <tr><td>result_type / target</td><td><code>convertible_to</code> / 可掃描目標</td><td>待建構回傳的結果型別，或就地覆寫的可變目標。</td><td>透過 <code>async_to.h</code> 支援 <code>mnp::async</code> 修飾運算元。</td></tr>
      <tr><td>arguments...</td><td><code>Args&amp;&amp;...</code></td><td>供編譯後格式程式取用的引數。</td><td>於編譯期檢查引數數量與可列印性。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong><code>result_type</code>（<code>fmt::to</code>/<code>printf_to</code>）或 <code>void</code>（<code>fmt::inplace_to</code>）；含 <code>mnp::async</code> 時回傳 <code>async::task&lt;...&gt;</code>。</div>
  <div class="throws"><strong>例外：</strong>傳播掃描與配置錯誤；格式語法錯誤於編譯期拒絕。</div>
</div>
</div>

<h3 id="api-fmt-concat"><code>fmt::concat_std</code>、<code>fmt::concat_fast_io</code> 與已刪除的執行期陣列多載</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <basic_fixed_string format_literal, typename... Args>
[[nodiscard]] inline constexpr auto concat_std(Args &&...arguments);
// + wconcat_std, u8concat_std, u16concat_std, u32concat_std
// + concatf_std, wconcatf_std, u8concatf_std, u16concatf_std, u32concatf_std

template <basic_fixed_string format_literal, typename... Args>
[[nodiscard]] inline constexpr auto concat_fast_io(Args &&...arguments);
// + wconcat_fast_io, u8concat_fast_io, u16concat_fast_io, u32concat_fast_io
// + concatf_fast_io, wconcatf_fast_io, u8concatf_fast_io, u16concatf_fast_io, u32concatf_fast_io
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::fmt</code>。原始碼：<a class="src" data-src="include/fast_io_format/concat_std.h" data-line="32">concat_std.h</a>（L32–134）與 <a class="src" data-src="include/fast_io_format/concat_fast_io.h" data-line="44">concat_fast_io.h</a>（L44–144）。一切執行期陣列呼叫形式——如 <code>fmt::concat_std("...", x)</code>、<code>fmt::concat_fast_io("...", x)</code> 與 <code>fmt::inplace_to("...", x)</code>——皆已顯式 <code>= delete</code>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>format_literal</td><td><code>basic_fixed_string</code>（NTTP）</td><td>匹配編碼寬度的編譯期格式範本。</td><td>將格式字面量作為函式引數傳遞已被 <code>= delete</code>。</td></tr>
      <tr><td>arguments...</td><td><code>Args&amp;&amp;...</code></td><td>待格式化進降級元件的值。</td><td>直接交由 IO concat 引擎具體化，無任何執行期格式剖析。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong><code>fmt::concat*_std</code> 回傳 <code>std::basic_string&lt;Char&gt;</code>；<code>fmt::concat*_fast_io</code> 回傳 <code>fast_io::basic_string&lt;Char&gt;</code>。</div>
  <div class="throws"><strong>例外：</strong>配置或格式化例外。</div>
</div>
</div>

<h2 id="bounded-strlike">5. 底層原理：<code>strlike</code>、<code>bounded_to_scannable</code> 與精確容量規劃</h2>
<ul>
  <li><strong><code>strlike&lt;Char, T&gt;</code></strong>（<a class="src" data-src="include/fast_io_core_impl/concepts/strlike.h" data-line="101">strlike.h</a>）：任何自訂字串類別只需提供 <code>strlike_construct_define</code> 或游標介面（<code>strlike_begin</code>/<code>curr</code>/<code>end</code>/<code>set_curr</code>/<code>reserve</code>，以及針對 <code>std::string</code> 的 <code>runtime_buffer_strlike</code>），即可無縫成為 <code>concat</code> 目標。</li>
  <li><strong><code>bounded_to_scannable&lt;Char, T, Max&gt;</code></strong>（<a class="src" data-src="include/fast_io_core_impl/concepts/to.h" data-line="63">concepts/to.h</a>）：當所有來源片段皆提供靜態長度上界 &Sigma; <em>B<sub>i</sub></em> 時，<code>to</code> 會透過 <code>to_scan_bounded_define</code> 將編譯期總長度上界傳遞給目標剖析器，從而省去逐位溢位檢查等冗餘邏輯。</li>
</ul>

<h2 id="examples">6. 編譯並實測驗證的範例</h2>
<p>參見儲存庫範例 <a class="src" data-src="examples/0023.to/to.cc" data-line="1">examples/0023.to/to.cc</a> 與 <a class="src" data-src="examples/0031.concat/concat.cc" data-line="1">examples/0031.concat/concat.cc</a>。以下完整測試經 <code>g++ -std=c++26 -O2 -I include -pthread</code> 編譯執行驗證：</p>
<script type="text/x-code" data-lang="cpp" data-title="to_concat_verified.cc">
#include <cstdint>
#include <string>
#include <fast_io.h>
#include <fast_io_dsal/string.h>
#include <fast_io_format/format.h>

int main()
{
    namespace io = fast_io::io;
    namespace mnp = fast_io::mnp;
    namespace fmt = fast_io::fmt;

    // 1. io::to<T> 與 constexpr 求值（注意 std::string 掃描在空白處停止！）
    constexpr auto parsed = io::to<std::uint_least64_t>("   429", mnp::left(0, 4, '0'));
    auto s_token = io::to<std::string>("port=", 8080, " ok=", true); // 空白分隔權杖："port=8080"
    auto w_to = io::wto<std::wstring>(L"w=", 123);
    auto u8_to = io::u8to<std::uint_least32_t>(u8"9876");

    // 2. io::inplace_to（重用既有目標 + hex_get）
    int hex_i{};
    io::inplace_to(mnp::hex_get(hex_i), mnp::hex(0x2a)); // 格式化 "2a"，十六進位剖析 -> 42
    std::string target_s{"old"};
    io::inplace_to(target_s, "val=", 42);

    // 3. concat_std 與 concat_fast_io（多字元寬度完整拼接）
    std::string c_std = fast_io::concat_std("port=", 8080, " hex=", mnp::hexupper(255u));
    fast_io::string c_fio = fast_io::concat_fast_io("dsal:", 3.5, " ", mnp::boolalpha(true));
    fast_io::u8string c_u8 = fast_io::u8concat_fast_io(u8"u8=", 2026);
    fast_io::basic_string<char> c_basic = fast_io::basic_concat_fast_io<char>("basic:", 99);

    // 4. fast_io::fmt::{to, inplace_to, concat_std, concat_fast_io}
    auto fmt_i = fmt::to<int, "{}0">(42);
    std::string fmt_in{"old"};
    fmt::inplace_to<"new:{}">(fmt_in, 77);
    auto fmt_cstd = fmt::concat_std<"fmt_std[{}, {:#x}]">("ok", 42);
    auto fmt_cfio = fmt::concat_fast_io<"fmt_fio[{:04d}]">(7);

    io::println("constexpr_to=", parsed);
    io::println("s_token=", s_token, " u8_to=", u8_to, " w_to_size=", w_to.size());
    io::println("hex_i=", hex_i, " target_s=", target_s);
    io::println("c_std=", c_std);
    io::println("c_fio=", c_fio);
    io::println("u8_len=", c_u8.size(), " c_basic=", c_basic);
    io::println("fmt_i=", fmt_i, " fmt_in=", fmt_in);
    io::println("fmt_cstd=", fmt_cstd);
    io::println("fmt_cfio=", fmt_cfio);
}
</script>
<script type="text/x-code" data-lang="text" data-title="實測輸出">
constexpr_to=4290000
s_token=port=8080 u8_to=9876 w_to_size=5
hex_i=42 target_s=val=42
c_std=port=8080 hex=FF
c_fio=dsal:3.5 true
u8_len=7 c_basic=basic:99
fmt_i=420 fmt_in=new:77
fmt_cstd=fmt_std[ok, 0x2a]
fmt_cfio=fmt_fio[0007]
</script>
`
});
