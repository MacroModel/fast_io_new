FIO.page('zh-TW', 'scan', {
  title: 'scan 與 parse_by_scan',
  lead: '涵蓋串流 (S)、定位 (P) 與區域 (R) 三種存取語義的無格式字串型別安全剖析，搭配不拋出例外的終端連續區間剖析器 io::parse_by_scan 與 Kleisli 語義組合子（mnp::scan_pack、mnp::scan_cond、mnp::io_null）。',
  badges: [
    { kind: 'info', text: '狀態機 D → V_in*' },
    { kind: 'ok', text: '零拷貝連續區間快路徑' }
  ],
  html: String.raw`
<div class="callout note"><strong>在應用程式中使用 fast_io？</strong>請參閱使用者指南：<a href="#/tut-input">使用 io::scan 讀取輸入</a></div>
<h2 id="overview">1. 強型別輸入剖析 vs. 格式字串掃描</h2>
<p>與輸出格式化不同，掃描本質上是一個輸入驅動的狀態機：必須在緩衝區重填邊界處暫停、窺探分隔字元、動態分支並向呼叫端回報 EOF 或語法錯誤。因此 <code>fast_io</code> 刻意不提供任何執行期或編譯期 <code>scanf</code> 格式字串剖析器，而是由目標型別或掃描操縱器直接實作編譯期掃描客製化點 CPO（<a class="src" data-src="include/fast_io_format/readme.md" data-line="166">fast_io_format/readme.md</a>、<a class="src" data-src="include/fast_io_core_impl/operations/scan_freestanding.h" data-line="1">scan_freestanding.h</a>）：</p>
<ul>
  <li><strong>串流 / 定位 / 區域入口（<code>io::scan</code>、<code>io::pscan</code>、<code>io::rscan</code>）</strong>：遇到 EOF、無效語法或數值溢位時拋出 <code>fast_io::error</code>（或在 Herbceptions 模式下拋出 <code>std::parse_errc</code>）；分別回傳 <code>void</code> (S)、<code>intfpos_t</code> (P) 或 <code>std::size_t</code> (R)。</li>
  <li><strong>不拋出例外的終端剖析器（<code>io::parse_by_scan</code>）</strong>：在完整連續記憶體區間 <code>[first, last)</code> 上剖析，直接回傳包含最新游標與 <code>fast_io::parse_code</code> 的 <code>fast_io::parse_result&lt;char_type const *&gt;</code>。</li>
</ul>

<h2 id="stream-spr-scan">2. 串流、定位與區域掃描（<code>io::scan</code>、<code>pscan</code>、<code>rscan</code>）</h2>

<h3 id="api-scan"><code>io::scan</code>（串流 <code>S</code>）</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename input, typename... Args>
    requires(!marked_device<input> && !contains_annotation<input>() &&
             (!annotated_operand<Args> && ...) &&
             !has_async_intent<input, Args...> && !has_parallel_intent<input, Args...>)
inline constexpr void scan(input &&in, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::io</code>。原始碼：<a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="792">io.h</a>（L792–845）及 <a class="src" data-src="include/fast_io_core_impl/operations/scan_freestanding.h" data-line="2796">scan_freestanding.h</a>（<code>operations::scan_explicit</code>）。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>in</td><td><code>input&amp;&amp;</code></td><td>若滿足 <code>has_input_or_io_stream_ref_define&lt;remove_reference_t&lt;input&gt;&amp;&gt;</code>，則為顯式輸入串流（如 <code>ibuf_file</code>、<code>ibuffer_view</code>、<code>c_stdin()</code>）；否則在宿主環境作為從 <code>c_stdin()</code> 讀取的首個目標。</td><td>獨立（freestanding）環境必須提供顯式輸入裝置（否則觸發 <code>static_assert</code>）。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>可變左值目標或掃描代理操縱器（如 <code>mnp::hex_get(x)</code>、<code>mnp::line_get(s)</code>、<code>mnp::scan_pack(...)</code>、<code>mnp::scan_cond(...)</code>）。一般算術目標須為非常數左值。</td><td>緩衝串流上的多整數參數包可進入暫存器游標 / 常駐視窗快路徑（<a class="src" data-src="include/fast_io_core_impl/operations/semantic_composition.h" data-line="80">semantic_composition.h</a>）。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>同步呼叫回傳 <code>void</code>（與 C <code>scanf</code> 不同，錯誤絕不會被靜默忽略）。帶有 <code>mnp::async</code> 時回傳 <code>fast_io::async::task&lt;void&gt;</code>（<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2265">operations.h</a>）。</div>
  <div class="throws"><strong>例外：</strong>失敗時拋出匹配 <code>parse_code::end_of_file</code> / <code>invalid</code> / <code>overflow</code> 的 <code>fast_io::error</code>（或 Herbceptions <code>std::parse_errc</code>）。失敗前已完成掃描的欄位保留其值。</div>
</div>
</div>

<h3 id="api-pscan-rscan"><code>io::pscan</code>（定位 <code>P</code>）與 <code>io::rscan</code>（區域 <code>R</code>）</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral DefaultChar = char, typename Dev, fast_io::positioned_coordinate Pos, typename... Args>
    requires(sync_only_intent<Dev, Args...> && sync_pscan_endpoint<Dev>)
inline fast_io::intfpos_t pscan(Dev &&dev, Pos pos, Args &&...args);

template <std::integral DefaultChar = char, typename Dev,
          typename Off, typename Anchor, typename... Args>
    requires(sync_only_intent<Dev, Args...> && sync_pscan_endpoint<Dev> &&
             fast_io::positioned_seekdir_anchor<Off, Anchor>)
inline fast_io::intfpos_t pscan(Dev &&dev, Off off, Anchor sdir, Args &&...args);

template <std::integral DefaultChar = char, sync_only_reg_in Reg, fast_io::region_coordinate Pos, typename... Args>
    requires(sync_only_intent<Args...>)
inline constexpr std::size_t rscan(Reg &&reg, Pos pos, Args &&...args);

template <std::integral DefaultChar = char, sync_only_reg_in Reg,
          typename Off, typename Anchor, typename... Args>
    requires(sync_only_intent<Args...> &&
             fast_io::region_seekdir_anchor<Off, Anchor>)
inline constexpr std::size_t rscan(Reg &&reg, Off off, Anchor sdir, Args &&...args);
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::io</code>。原始碼：<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="4523">region/impl.h</a>（<code>pscan</code> 位於 L4523，<code>rscan</code> 位於 L5416）。<code>rscan</code> 對無號整數參數包亦啟用 8 位元組 SWAR 十進位加速路徑。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>DefaultChar</td><td><code>std::integral</code></td><td>從位元組級 <code>P</code>/<code>R</code> 端點讀取並剖析時的字元編碼單元型別。</td><td>預設為 <code>char</code>；轉碼器端點採用其 <code>input_char_type</code>。</td></tr>
      <tr><td>dev / reg</td><td><code>Dev&amp;&amp;</code> / <code>Reg&amp;&amp;</code></td><td>定位輸入裝置（<code>positioned_byte_input_device</code> / 轉碼器）或有界區域（<code>region_input_device</code> / <code>iregion_view</code>）。</td><td>支援 <code>mnp::async</code> 與 <code>mnp::parallel*</code> 修飾器。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> 或 <code>(Off, Anchor)</code></td><td>起始座標：<code>P</code> 支援 <code>beg</code>/<code>cur</code>/<code>end</code>（解析後 &ge; 0）；<code>R</code> 僅支援 <code>beg</code>/<code>end</code>（解析後 &le; <code>region_size_define(reg)</code>，<code>cur</code> 禁編）。</td><td>不改動任何底層檔案游標。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>自解析座標起依序剖析的可變目標或操縱器。</td><td>當區域具備尾端填充（padding &gt; 0）時，<code>rscan</code> 會透過 <code>basic_padded_ibuffer_view</code> 啟用 SIMD 越界安全快路徑。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>緊接最後一個已消耗位元組之後的新位移量（<code>pscan</code> 回傳 <code>intfpos_t</code>，<code>rscan</code> 回傳 <code>std::size_t</code>），<code>mnp::async</code> 下回傳 <code>async::task&lt;...&gt;</code>。</div>
  <div class="throws"><strong>例外：</strong>解析座標無效、區域越界、EOF、語法錯誤或讀取失敗時拋出例外。</div>
</div>
</div>

<h3 id="char-widths">五種字元寬度（<code>char</code>、<code>wchar_t</code>、<code>char8_t</code>、<code>char16_t</code>、<code>char32_t</code>）</h3>
<div class="callout note">
  <p class="callout-title">為何不另設 <code>wscan</code> / <code>u8scan</code> / <code>u16scan</code> / <code>u32scan</code> 函式名</p>
  <p>與 <code>fast_io::fmt::wprint</code> 或 <code>io::wto</code> 不同，<code>fast_io::io::scan</code> 在所有五種字元寬度下統一共用同一個名稱：它直接從顯式輸入串流的 <code>input_char_type</code> 推導字元域——例如 <code>wibuf_file</code> / <code>wc_stdin()</code>（<code>wchar_t</code>）、<code>u8ibuf_file</code> / <code>u8c_stdin()</code>（<code>char8_t</code>）、<code>u16ibuf_file</code>（<code>char16_t</code>）、<code>u32ibuf_file</code>（<code>char32_t</code>）或 <code>basic_ibuffer_view&lt;Char&gt;</code>。位元組導向的 <code>P</code>/<code>R</code> 裝置可使用 <code>io::pscan&lt;Char&gt;</code> / <code>io::rscan&lt;Char&gt;</code>，而連續記憶體指標區間則使用自動推導字元寬度的 <code>io::parse_by_scan(Char const *first, Char const *last, ...)</code>。</p>
</div>

<h2 id="parse-by-scan">3. 不拋出例外的終端剖析：<code>io::parse_by_scan</code>、<code>parse_result</code>、<code>parse_code</code></h2>

<h3 id="api-parse-by-scan"><code>io::parse_by_scan</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type, typename T>
[[nodiscard("NEVER discard return pointer and parse code from parse_by_scan")]]
inline constexpr fast_io::parse_result<char_type const *>
parse_by_scan(char_type const *first, char_type const *last, T &&t);
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::io</code>（透過 <code>inline namespace io</code> 匯出）。原始碼：<a class="src" data-src="include/fast_io_core_impl/pr_rsv.h" data-line="421">pr_rsv.h</a>（L412–454）。在完整連續記憶體區間 <code>[first, last)</code> 上剖析單一目標或語義掃描目標樹，剖析失敗時不拋出例外。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>char_type</td><td><code>std::integral</code></td><td>由指標引數推導的編碼單元型別（<code>char</code>、<code>wchar_t</code>、<code>char8_t</code>、<code>char16_t</code>、<code>char32_t</code>）。</td><td>自動推導。</td></tr>
      <tr><td>first, last</td><td><code>char_type const*</code></td><td>表示完整終端輸入的半開連續區間 <code>[first, last)</code>（<code>{nullptr, nullptr}</code> 作為空輸入亦合法）。</td><td>抵達 <code>last</code> 時直接觸發終端 EOF 語義。</td></tr>
      <tr><td>t</td><td><code>T&amp;&amp;</code></td><td>單一可掃描目標/代理（經 <code>io_scan_forward&lt;char_type&gt;(io_scan_alias(t))</code> 正規化）或複合語義節點（<code>mnp::scan_pack</code>、<code>mnp::scan_cond</code>、<code>mnp::io_null</code>）。</td><td>依能力優先順序分派：<code>precise_reserve_scannable</code> &rarr; <code>contiguous_scannable</code> &rarr; <code>context_scannable</code>（+ EOF）。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>標註 <code>[[nodiscard]]</code> 的 <code>fast_io::parse_result&lt;char_type const *&gt;</code>（包含 <code>{iter, code}</code>）；讀取 <code>t</code> 前務必檢查 <code>code</code>。</div>
  <div class="throws"><strong>例外：</strong>EOF、無效格式或溢位皆透過 <code>parse_code</code> 回傳而不拋例外；僅於使用者目標建構或配置器本身拋例外時傳播。</div>
</div>
</div>

<h3 id="api-parse-types"><code>parse_code</code>、<code>parse_result&lt;Iter&gt;</code> 與錯誤等價比對</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
enum class parse_code : char unsigned
{
    ok = 0,
    end_of_file = 1,
    partial = 2,
    invalid = 3,
    overflow = 4
};

template <typename Iter>
struct parse_result
{
    using iterator = Iter;
    iterator iter;
    parse_code code;
};
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io</code>。原始碼：<a class="src" data-src="include/fast_io_core_impl/concepts/parse_code.h" data-line="16">concepts/parse_code.h</a>（L16–31）與 <a class="src" data-src="include/fast_io_core_impl/parse_code.h" data-line="88">parse_code.h</a>（L88–159）。<code>parse_code</code> 本身可直接由 <code>io::println</code> 列印，並支援與捕獲的 <code>fast_io::error</code> 直接比較（<code>e == fast_io::parse_code::end_of_file</code>）。</p>
  <table class="params">
    <thead><tr><th>列舉 / 成員</th><th>值 / 型別</th><th>含義與契約</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>ok</code></td><td><code>0</code></td><td>剖析成功；<code>iter</code> 指向最後一個已消耗字元的下一位置。</td><td>目標物件已寫入解碼結果。</td></tr>
      <tr><td><code>end_of_file</code></td><td><code>1</code></td><td>在所需欄位尚未開始或僅有前導空白時即耗盡輸入。</td><td><code>parse_by_scan</code> 直接回傳該狀態碼；<code>io::scan</code> 轉為拋出例外。</td></tr>
      <tr><td><code>partial</code></td><td><code>2</code></td><td>串流緩衝區切片在權杖中途結束，排程器將重填緩衝區並攜帶上下文狀態繼續。</td><td><code>parse_by_scan</code> 絕不會向外回傳 <code>partial</code>（會直接呼叫 <code>scan_context_eof_define</code> 結算）。</td></tr>
      <tr><td><code>invalid</code></td><td><code>3</code></td><td>輸入不符合詞法（如預期數字卻遇到字母或無效 UTF 序列）。</td><td><code>iter</code> 指示出錯字元或失敗位置。</td></tr>
      <tr><td><code>overflow</code></td><td><code>4</code></td><td>詞法合法但數值超出目標型別 <code>T</code> 的表示範圍。</td><td>溢位時目標值未定義，除非掃描器顯式承諾不修改目標。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong><code>parse_result&lt;Iter&gt;</code> 支援 C++ 結構化繫結：<code>auto [pos, code] = io::parse_by_scan(...);</code>。</div>
  <div class="throws"><strong>例外：</strong>平凡列舉與聚合結構，絕不拋例外。</div>
</div>
</div>

<h2 id="scanner-protocols">4. 掃描器 CPO 協定（<code>precise_reserve</code>、<code>scan_contiguous</code>、<code>context</code>）</h2>
<p>若要讓自訂型別同時接入 <code>io::scan</code>、<code>pscan</code>、<code>rscan</code>、<code>parse_by_scan</code> 與 <code>io::to</code>，可在型別所屬命名空間實作 <a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="131">operation.h</a> 中的以下 ADL 客製化點之一：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>概念</th><th>所需 ADL CPO（tag = <code>io_reserve_type&lt;Char, T&gt;</code>）</th><th>回傳型別與職責</th></tr></thead>
  <tbody>
    <tr>
      <td><code>precise_reserve_scannable</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="3996">L3996</a>)</td>
      <td><code>scan_precise_reserve_size(tag)</code><br><code>scan_precise_reserve_define(tag, Char const *first, T &amp;t)</code></td>
      <td>回傳定長碼元數 <code>N</code>；掃描函式回傳 <code>parse_code</code> 或 <code>void</code>（適合定長二進位或固定記錄欄位）。</td>
    </tr>
    <tr>
      <td><code>contiguous_scannable</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="131">L131</a>)</td>
      <td><code>scan_contiguous_define(tag, Char const *first, Char const *last, T &amp;t)</code></td>
      <td>回傳 <code>parse_result&lt;Char const *&gt;</code>，供 <code>parse_by_scan</code>、<code>rscan</code> 與終端 <code>ibuffer_view</code> 走零狀態機快路徑。</td>
    </tr>
    <tr>
      <td><code>terminal_contiguous_padding_scannable</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="215">L215</a>)</td>
      <td><code>scan_contiguous_padding_define(tag, Char const *first, Char const *last, size_t pad, T &amp;t)</code></td>
      <td>回傳 <code>parse_result&lt;Char const *&gt;</code>；允許在保證語義遮罩隔離的前提下安全向 <code>[last, last + pad)</code> 執行 SIMD 寬讀。</td>
    </tr>
    <tr>
      <td><code>context_scannable</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="340">L340</a>)</td>
      <td><code>scan_context_type(tag)</code> &rarr; <code>io_type&lt;State&gt;</code><br><code>scan_context_define(tag, State &amp;, Char const *first, Char const *last, T &amp;t)</code><br><code>scan_context_eof_define(tag, State &amp;, T &amp;t)</code></td>
      <td>處理檔案/管道/Socket 跨重填邊界的不完整權杖；切片時回傳 <code>parse_result</code>，EOF 結算時回傳 <code>parse_code</code>。</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="semantic-composition">5. 語義組合：<code>mnp::scan_pack</code>、<code>mnp::scan_cond</code>、<code>mnp::io_null</code></h2>
<p>在 <a class="src" data-src="include/fast_io_core_impl/operations/semantic_composition.h" data-line="39">semantic_composition.h</a>（Theorem 3）中，<code>(ScanTargets, mnp::scan_pack, mnp::io_null)</code> 構成基於 <code>parse_result</code> 的嚴格 Kleisli 么半群，而 <code>mnp::scan_cond</code> 將執行期條件分支分配到子目標樹上——這套代數在 <code>io::scan</code>、<code>io::parse_by_scan</code> 與 <code>io::inplace_to</code> 中行為完全一致。</p>

<h3 id="api-scan-pack-cond"><code>mnp::scan_pack</code>、<code>mnp::scan_cond</code> 與 <code>mnp::io_null</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
inline constexpr io_null_t io_null{};

template <typename... Args>
inline constexpr auto scan_pack(Args &&...args) noexcept(...);

template <typename T1, typename T2>
inline constexpr auto scan_cond(bool pred, T1 &&t1, T2 &&t2) noexcept(...);

template <typename T1>
inline constexpr auto scan_cond(bool pred, T1 &&t1) noexcept(...);
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::manipulators</code>（<code>fast_io::mnp</code>；<code>io_null</code> 亦位於 <code>fast_io</code>）。原始碼：<a class="src" data-src="include/fast_io_core_impl/manipulators/pack.h" data-line="311">pack.h</a>（L311）、<a class="src" data-src="include/fast_io_core_impl/manipulators/cond.h" data-line="246">cond.h</a>（L246–269）、<a class="src" data-src="include/fast_io_core_impl/operations/semantic_composition.h" data-line="168">semantic_composition.h</a>（L168）。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>args...</td><td><code>scan_pack_alias_storable</code></td><td>零個或多個掃描目標（左值以可變參考保留）或右值掃描代理（<code>mnp::hex_get(x)</code>、巢狀 <code>scan_pack</code>/<code>scan_cond</code>、<code>mnp::io_null</code>）。</td><td>在 <code>parse_by_scan</code> 中遇到首個非 <code>ok</code> 子節點即短路停止，並回傳該精確游標 <code>{curr, code}</code>。</td></tr>
      <tr><td>pred</td><td><code>bool</code></td><td>執行期述詞，在 <code>t1</code>（<code>true</code>）與 <code>t2</code> 或 <code>io_null</code>（<code>false</code>）之間選擇分支。</td><td>未選中的分支消耗 0 位元組且絕不觸碰其目標物件。</td></tr>
      <tr><td>t1, t2</td><td><code>scan_pack_alias_storable</code></td><td>分別對應 <code>true</code> 與 <code>false</code> 分支的掃描目標或複合目標樹。</td><td>雙參數 <code>scan_cond(pred, t1)</code> 自動以 <code>mnp::io_null</code> 作為 <code>false</code> 分支（么半群單位元 <code>{curr, parse_code::ok}</code>）。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong><code>scan_pack_t&lt;...&gt;</code> 或 <code>scan_condition&lt;...&gt;</code> 語義目標節點。</div>
  <div class="throws"><strong>例外：</strong>當代理可無例外儲存時建構為 <code>noexcept</code>；剖析期錯誤遵循外層 <code>scan</code> 或 <code>parse_by_scan</code> 規則。</div>
</div>
</div>

<h2 id="indicators">6. 非同步與多執行緒分派（<code>mnp::async</code>、<code>mnp::parallel*</code>）</h2>
<ul>
  <li><strong><code>mnp::async(in)</code></strong>：將 <code>io::scan</code>、<code>io::pscan</code> 與 <code>io::rscan</code> 提升為可等待協程任務（<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2265">async/operations.h</a>、<a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="3884">positioned_region.h</a>）。非同步掃描不存在布林回傳模式：EOF 與剖析錯誤透過 <code>co_await</code> 或 <code>.get()</code> 傳播。</li>
  <li><strong><code>mnp::parallel(pool, ep)</code></strong>：搭配 <code>mnp::parallel_lines</code> 等描述子在工作執行緒池中平行剖析分割行（<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="11350">parallel/impl.h</a>），或與 <code>mnp::async</code> 正交組合（<a class="src" data-src="include/fast_io_hosted/async/parallel_coro.h" data-line="1776">parallel_coro.h</a>）。</li>
</ul>

<h2 id="examples">7. 編譯並實測驗證的範例</h2>
<p>參考儲存庫內建範例 <a class="src" data-src="examples/0032.parse_by_scan/parse_by_scan.cc" data-line="1">examples/0032.parse_by_scan/parse_by_scan.cc</a>，以下完整 S/P/R 與語義組合程式已透過 <code>g++ -std=c++26 -O2 -I include -pthread</code> 實測驗證：</p>
<script type="text/x-code" data-lang="cpp" data-title="scan_verified.cc">
#include <array>
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

int main()
{
    namespace io = fast_io::io;
    namespace mnp = fast_io::mnp;

    // 1. 串流式 (S) 掃描：ibuffer_view 與 u8ibuffer_view（由串流推導 char8_t）
    char const sdata[]{"42 3.5 hello\n"};
    fast_io::ibuffer_view iv{sdata, sdata + sizeof(sdata) - 1};
    int i{};
    double d{};
    std::string word;
    io::scan(iv, i, d, word);
    io::println("S: i=", i, " d=", d, " word=", word);

    // 串流掃描的 EOF 例外處理
    bool caught_eof{};
    try
    {
        int extra{};
        io::scan(iv, extra);
    }
    catch (fast_io::error e)
    {
        caught_eof = (e == fast_io::parse_code::end_of_file);
        io::println("EOF_error_caught=", caught_eof, " code_eq_eof=", (e == fast_io::parse_code::end_of_file));
    }

    // u8 串流掃描
    char8_t const u8data[]{u8"128"};
    fast_io::u8ibuffer_view u8iv{u8data, u8data + sizeof(u8data) - 1};
    std::uint_least32_t u8v{};
    io::scan(u8iv, u8v);
    io::println("u8_scan=", u8v);

    // 2. 定位 (P) 與區域 (R) 掃描
    fast_io::native_file pfile{fast_io::io_temp};
    (void)io::pprintln(pfile, 8, "777 888");
    std::uint_least32_t pa{}, pb{};
    auto pend = io::pscan(pfile, 8, pa, pb);
    std::array<char, 16> rbuf{"  901 902"};
    fast_io::iregion_view ireg{rbuf.data(), 9};
    std::uint_least32_t ra{}, rb{};
    auto rend = io::rscan(ireg, 0u, ra, rb);
    io::println("P: pend=", pend, " ", pa, ",", pb, " | R: rend=", rend, " ", ra, ",", rb);

    // 3. 不拋出例外的終端區間 parse_by_scan + parse_result + parse_code
    constexpr char8_t const raw[]{u8"412741298414 next"};
    std::uint_least64_t val{};
    auto [ptr, code] = io::parse_by_scan(raw, raw + sizeof(raw) - 1, val);
    io::println("parse_by_scan: val=", val, " code=", code, " consumed=", ptr - raw);

    // 4. 語義掃描組合：mnp::scan_pack + mnp::scan_cond + mnp::io_null
    constexpr char const sem_buf[]{"100 200"};
    int s1{}, s2{}, s3{99};
    bool has_second = true;
    auto [sp, sc] = io::parse_by_scan(
        sem_buf, sem_buf + sizeof(sem_buf) - 1,
        mnp::scan_pack(s1, mnp::scan_cond(has_second, s2, mnp::io_null), mnp::scan_cond(false, s3)));
    io::println("semantic: s1=", s1, " s2=", s2, " s3=", s3, " code=", sc, " consumed=", sp - sem_buf);
}
</script>
<script type="text/x-code" data-lang="text" data-title="實測輸出">
S: i=42 d=3.5 word=hello
EOF_error_caught=1 code_eq_eof=1
u8_scan=128
P: pend=15 777,888 | R: rend=9 901,902
parse_by_scan: val=412741298414 code=ok consumed=12
semantic: s1=100 s2=200 s3=99 code=ok consumed=7
</script>
`
});
