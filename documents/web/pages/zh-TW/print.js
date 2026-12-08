FIO.page('zh-TW', 'print', {
  title: 'print / println / fmt',
  lead: '透過 fast_io::io 在串流 (S)、定位 (P) 與區域 (R) 三種存取語義下實現零配置型別安全格式化輸出，並由 fast_io::fmt 提供編譯期 consteval 格式字串前端，直接降級為強型別 I/O。',
  badges: [
    { kind: 'info', text: '強型別 V_out* → D' },
    { kind: 'ok', text: '零執行期格式剖析' }
  ],
  html: String.raw`
<div class="callout note"><strong>在應用程式中使用 fast_io？</strong>請參閱使用者指南：<a href="#/tut-output">使用 io::print 輸出</a> &middot; <a href="#/tut-format">格式修飾器 (mnp::*)</a></div>
<h2 id="overview">1. 輸出的雙層結構：<code>fast_io::io</code> 與 <code>fast_io::fmt</code></h2>
<p>在 <code>fast_io</code> 中，格式化輸出清楚劃分為兩個協作層次：</p>
<ul>
  <li><strong>強型別核心 I/O 層（<code>fast_io::io</code>）</strong>：包含可變參數介面（<code>print</code>、<code>println</code>、<code>perr</code>、<code>perrln</code>、<code>panic</code>、<code>panicln</code>、<code>debug_*</code>、<code>pprint</code>、<code>rprint</code>），定義於 <a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="30">io.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="4496">region/impl.h</a> 及 C++20 模組匯出檔 <a class="src" data-src="share/fast_io/fast_io_inc/io.inc" data-line="4">io.inc</a>。引數經 <code>io_print_alias</code> / <code>io_print_forward</code> 一次正規化後，直接由 <code>operations::print_freestanding</code>（<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="26789">print_freestanding.h</a>）輸出，完全不涉及格式字串剖析。</li>
  <li><strong>編譯期格式前端（<code>fast_io::fmt</code>）</strong>：位於 <a class="src" data-src="include/fast_io_format/print.h" data-line="589">fast_io_format/print.h</a>（需引入標頭檔 <code>&lt;fast_io_format/format.h&gt;</code>），以 <code>consteval</code> 編譯器同時支援大括號語法（<code>fmt::print</code>）與百分比語法（<code>fmt::printf</code>）。它將作為非型別範本參數（NTTP）傳入的結構化格式字面量降級為一般型別化元件序列，並立即轉交給 <code>fast_io::io::print</code> / <code>pprint</code> / <code>rprint</code>。</li>
</ul>

<div class="callout note">
  <p class="callout-title">串流字元寬度推導 vs. 顯式寬字元前綴</p>
  <p><code>fast_io::io</code> 的串流輸出函式直接由顯式串流物件的 <code>output_char_type</code> 推導字元域（例如寫入 <code>u8obuf_file</code> 時為 <code>char8_t</code>，寫入 <code>wobuf_file</code> 時為 <code>wchar_t</code>；省略串流參數時預設輸出至窄字元 <code>c_stdout()</code>）。位元組導向的 <code>P</code> 與 <code>R</code> 裝置則透過範本參數 <code>DefaultChar</code>（預設 <code>char</code>）指定格式化的編碼單元型別。相對地，<code>fast_io::fmt</code> 額外提供 <code>w</code>、<code>u8</code>、<code>u16</code>、<code>u32</code> 前綴多載，使省略顯式串流時也能無歧義地導向 <code>wc_stdout()</code> / <code>u8c_stdout()</code>。</p>
</div>

<h2 id="stream-api">2. 串流輸出 API（<code>fast_io::io</code>）</h2>
<p>所有顯式串流輸出入口皆透過 <code>basic_output_operation_guard</code> 管理目標端點的生命週期：左值串流在多次呼叫間維持開啟狀態，而選擇加入暫時物件結束協定的右值串流（如轉碼器或協定串流）僅在整筆記錄成功輸出後才執行 <code>output_stream_finish_define</code>。</p>

<h3 id="api-print-println"><code>io::print</code> 與 <code>io::println</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T, typename... Args>
    requires(!has_async_intent<T, Args...> && !has_parallel_intent<T, Args...>)
inline constexpr void print(T &&t, Args &&...args);

template <typename T, typename... Args>
    requires(!has_async_intent<T, Args...> && !has_parallel_intent<T, Args...>)
inline constexpr void println(T &&t, Args &&...args);
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::io</code>。原始碼：<a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="81">io.h</a>（<code>print</code> 位於第 81 行，<code>println</code> 位於第 201 行）。啟用 <code>__HERBCEPTIONS__</code> 時提供對應的 <code>throws</code> 多載。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>t</td><td><code>T&amp;&amp;</code></td><td>若滿足 <code>has_output_or_io_stream_ref_define&lt;remove_reference_t&lt;T&gt;&amp;&gt;</code>，則作為顯式輸出串流；否則在附帶 <code>&lt;stdio.h&gt;</code> 的宿主環境中作為首個列印載荷輸出至 <code>c_stdout()</code>。</td><td>獨立（freestanding）環境中若未提供顯式裝置將觸發 <code>static_assert</code>。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>零個或多個滿足目標串流字元域 <code>printable&lt;char_type, ...&gt;</code> 的可列印物件或操縱器。傳入受禁止的原始指標等型別會觸發專用編譯診斷。</td><td><code>println</code> 會在同一筆輸出記錄末尾原子性地附加一個對應 <code>char_type</code> 的 <code>'\n'</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>同步呼叫回傳 <code>void</code>；若引數帶有 <code>mnp::async</code> 修飾，則回傳 <code>fast_io::async::task&lt;void&gt;</code>（<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2241">operations.h</a>）。</div>
  <div class="throws"><strong>例外：</strong>底層裝置寫入或暫時串流收尾失敗時拋出 <code>fast_io::error</code>（或 Herbceptions <code>std::error</code>）。</div>
</div>
</div>

<h3 id="api-perr"><code>io::perr</code> 與 <code>io::perrln</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T, typename... Args>
inline constexpr void perr(T &&t, Args &&...args);

template <typename T, typename... Args>
inline constexpr void perrln(T &&t, Args &&...args);
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::io</code>。原始碼：<a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="287">io.h</a>（<code>perr</code> 位於第 287 行，<code>perrln</code> 位於第 364 行）。內部經由冷路徑接續（<code>print_freestanding_compiler_constant_pre_normalization_cold</code>）分派，避免錯誤診斷膨脹熱路徑程式碼體積。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>t</td><td><code>T&amp;&amp;</code></td><td>顯式診斷輸出裝置，或在宿主環境作為首個列印載荷寫入原生標準錯誤輸出（<code>err()</code> / <code>native_stderr()</code>）。</td><td>寫入原生 stderr 時略過 C <code>stderr</code> 緩衝區。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>可列印物件或操縱器。</td><td><code>perrln</code> 會在末尾附加換行字元 <code>'\n'</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong><code>void</code>。</div>
  <div class="throws"><strong>例外：</strong>顯式裝置或原生錯誤裝置寫入失敗時拋出底層 I/O 例外。</div>
</div>
</div>

<h3 id="api-panic"><code>io::panic</code> 與 <code>io::panicln</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename... Args>
[[noreturn]] inline constexpr void panic(Args &&...args) noexcept;

template <typename... Args>
    requires(sizeof...(Args) != 0)
[[noreturn]] inline constexpr void panicln(Args &&...args) noexcept;
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::io</code>。原始碼：<a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="500">io.h</a>（<code>panic</code> 位於第 500 行，<code>panicln</code> 位於第 541 行）。嘗試透過 <code>perr</code>/<code>perrln</code>（優先嘗試編譯期常數路徑，否則進入 <code>panic_details::fallback</code>）列印診斷訊息後無條件終止行程。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>終止前列印的選用診斷引數。</td><td><code>panic()</code> 允許 0 個引數；<code>panicln(...)</code> 要求至少 1 個引數。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>永不返回（<code>[[noreturn]]</code>，最終呼叫 <code>fast_io::fast_terminate()</code>）。</div>
  <div class="throws"><strong>例外：</strong>嚴格 <code>noexcept</code>；診斷輸出過程中拋出的任何例外皆會被捕獲並忽略，隨後立即終止。</div>
</div>
</div>

<h3 id="api-debug"><code>io::debug_print</code>、<code>debug_println</code>、<code>debug_perr</code>、<code>debug_perrln</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 受 #ifndef FAST_IO_DISABLE_DEBUG_PRINT 控制
template <typename T, typename... Args>
inline constexpr void debug_print(T &&t, Args &&...args);

template <typename T, typename... Args>
inline constexpr void debug_println(T &&t, Args &&...args);

template <typename... Args> requires(sizeof...(Args) != 0)
inline constexpr void debug_perr(Args &&...args);

template <typename... Args> requires(sizeof...(Args) != 0)
inline constexpr void debug_perrln(Args &&...args);
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::io</code>。原始碼：<a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="575">io.h</a>（L575–752）。未指定顯式裝置時直接寫入作業系統原生除錯控制代碼（POSIX fd 或 Win32 HANDLE，而非緩衝的 <code>c_stdout()</code>）；<code>debug_perr</code>/<code>debug_perrln</code> 轉交至 <code>perr</code>/<code>perrln</code>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>t</td><td><code>T&amp;&amp;</code></td><td>顯式輸出串流，或直接送往平台原生除錯輸出的首個載荷引數。</td><td>定義 <code>FAST_IO_DISABLE_DEBUG_PRINT</code> 時完全停用。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>可列印引數；<code>debug_perr</code>/<code>debug_perrln</code> 要求參數包非空。</td><td><code>*ln</code> 變體附加 <code>'\n'</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong><code>void</code>。</div>
  <div class="throws"><strong>例外：</strong>底層寫入失敗時拋出例外。</div>
</div>
</div>

<h2 id="spr-char-width">3. SRP 擴展（<code>pprint</code> / <code>rprint</code>）與編譯期 Scatter 計畫</h2>

<h3 id="api-pprint-rprint"><code>io::pprint</code>、<code>io::pprintln</code>、<code>io::rprint</code>、<code>io::rprintln</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral DefaultChar = char, typename Dev, fast_io::positioned_coordinate Pos, typename... Args>
    requires(sync_only_intent<Dev, Args...> && sync_pprint_endpoint<Dev>)
inline fast_io::intfpos_t pprint(Dev &&dev, Pos pos, Args &&...args);

template <std::integral DefaultChar = char, typename Dev,
          typename Off, typename Anchor, typename... Args>
    requires(sync_only_intent<Dev, Args...> && sync_pprint_endpoint<Dev> &&
             fast_io::positioned_seekdir_anchor<Off, Anchor>)
inline fast_io::intfpos_t pprint(Dev &&dev, Off off, Anchor sdir, Args &&...args);

template <std::integral DefaultChar = char, typename Dev, fast_io::positioned_coordinate Pos, typename... Args>
    requires(sync_only_intent<Dev, Args...> && sync_pprint_endpoint<Dev>)
inline fast_io::intfpos_t pprintln(Dev &&dev, Pos pos, Args &&...args);

template <std::integral DefaultChar = char, typename Dev,
          typename Off, typename Anchor, typename... Args>
    requires(sync_only_intent<Dev, Args...> && sync_pprint_endpoint<Dev> &&
             fast_io::positioned_seekdir_anchor<Off, Anchor>)
inline fast_io::intfpos_t pprintln(Dev &&dev, Off off, Anchor sdir, Args &&...args);

template <std::integral DefaultChar = char, typename Reg, fast_io::region_coordinate Pos, typename... Args>
    requires(sync_only_intent<Reg, Args...> && sync_rprint_endpoint<Reg>)
inline constexpr std::size_t rprint(Reg &&reg, Pos pos, Args &&...args);

template <std::integral DefaultChar = char, typename Reg,
          typename Off, typename Anchor, typename... Args>
    requires(sync_only_intent<Reg, Args...> && sync_rprint_endpoint<Reg> &&
             fast_io::region_seekdir_anchor<Off, Anchor>)
inline constexpr std::size_t rprint(Reg &&reg, Off off, Anchor sdir, Args &&...args);

template <std::integral DefaultChar = char, typename Reg, fast_io::region_coordinate Pos, typename... Args>
    requires(sync_only_intent<Reg, Args...> && sync_rprint_endpoint<Reg>)
inline constexpr std::size_t rprintln(Reg &&reg, Pos pos, Args &&...args);

template <std::integral DefaultChar = char, typename Reg,
          typename Off, typename Anchor, typename... Args>
    requires(sync_only_intent<Reg, Args...> && sync_rprint_endpoint<Reg> &&
             fast_io::region_seekdir_anchor<Off, Anchor>)
inline constexpr std::size_t rprintln(Reg &&reg, Off off, Anchor sdir, Args &&...args);
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::io</code>。原始碼：<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="4505">region/impl.h</a>（定位語義 L4505–4519；區域語義 L5139–5153）。絕不改動底層檔案的隱式讀寫游標。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>DefaultChar</td><td><code>std::integral</code></td><td>針對位元組導向 <code>P</code>/<code>R</code> 裝置格式化時採用的編碼單元型別（<code>char</code>、<code>char8_t</code>、<code>wchar_t</code> 等）。</td><td>預設為 <code>char</code>；轉碼器端點採用其 <code>output_char_type</code>。</td></tr>
      <tr><td>dev / reg</td><td><code>Dev&amp;&amp;</code> / <code>Reg&amp;&amp;</code></td><td>定位輸出裝置（<code>positioned_output_device</code> / 轉碼器）或有界區域（<code>region_output_device</code> / <code>oregion_view</code>）。</td><td>支援 <code>mnp::async</code>、<code>mnp::parallel*</code> 與 <code>mnp::tx::*</code> 修飾。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> 或 <code>(Off, Anchor)</code></td><td>起始座標：支援整數、<code>mnp::fpos</code> 及 <code>mnp::beg</code>/<code>cur</code>/<code>end</code>（<code>P</code> 需解析後 &ge; 0；<code>R</code> 僅支援 <code>beg</code>/<code>end</code>，<code>cur</code> 編譯期拒絕）。</td><td>兩類語義皆無隱式游標；<code>R</code> 須落在 <code>[0, region_size_define(reg))</code> 內。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>可列印值與操縱器。</td><td><code>*println</code> 變體在計算回傳位移前附加 <code>'\n'</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>寫入結束後的新位元組位移（<code>P</code> 回傳 <code>intfpos_t</code>，<code>R</code> 回傳 <code>std::size_t</code>），搭配 <code>mnp::async</code> 時回傳 <code>async::task&lt;...&gt;</code>。</div>
  <div class="throws"><strong>例外：</strong>解析後位移無效、動態基準越界（如 <code>R end(+n)</code>）、區域溢位（<code>parse_code::overflow</code>）或底層寫入失敗時拋出 <code>fast_io::error</code>。</div>
</div>
</div>

<h3 id="api-scatter-plan">編譯期 Scatter 計畫（<code>fast_io::make_scatter_plan</code>）</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type, typename... component_types>
consteval auto make_scatter_plan(component_types...) noexcept;

// basic_compiled_scatter_plan<char_type, component_types...> 成員：
template <typename output, typename... Args>
inline constexpr void print(output &&outstm, Args &&...args) const;

template <typename... Args>
[[nodiscard]] inline constexpr auto operator()(Args &&...args) const;
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io</code>（元件工廠 <code>mnp::scatter_literal&lt;Lit&gt;</code> 與 <code>mnp::scatter_dynamic&lt;Idx&gt;</code>）。原始碼：<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="27803">print_freestanding.h</a>（L27803–28288）。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>char_type</td><td><code>std::integral</code></td><td>目標字元型別，必須與所有靜態字面量元件一致。</td><td><code>make_scatter_plan</code> 的必填範本參數。</td></tr>
      <tr><td>component_types...</td><td><code>compiled_scatter_component</code></td><td>由 <code>mnp::scatter_literal&lt;"..."&gt;</code> 和 <code>mnp::scatter_dynamic&lt;index&gt;</code> 組成的編譯期骨架。</td><td>全靜態計畫（<code>dynamic_count == 0</code>）直接輸出合併後的靜態緩衝區，無須組裝描述子陣列。</td></tr>
      <tr><td>outstm, args...</td><td><code>output&amp;&amp;</code>, <code>Args&amp;&amp;...</code></td><td>目標輸出串流及與 <code>runtime_argument_count</code> 相符的執行期散列資料來源。</td><td><code>plan(args...)</code> 回傳可組合的綁定物件，可直接傳給一般 <code>io::print</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong><code>make_scatter_plan</code> 回傳無狀態的 <code>basic_compiled_scatter_plan</code>；<code>.print(...)</code> 回傳 <code>void</code>；<code>.operator()(...)</code> 回傳可列印綁定包裝器。</div>
  <div class="throws"><strong>例外：</strong>計畫建構期為 <code>consteval noexcept</code>；輸出階段僅於裝置寫入失敗時拋出例外。</div>
</div>
</div>

<h2 id="fmt-frontend">4. 編譯期格式字串前端（<code>fast_io::fmt</code>）</h2>
<p>引入標頭檔 <code>&lt;fast_io_format/format.h&gt;</code>。<code>fast_io::fmt</code> 中的所有介面皆將格式字面量作為結構化 NTTP（<code>basic_fixed_string</code>）於編譯期完成驗證與降級，隨後直接交由 <code>fast_io::io</code> 執行。</p>

<h3 id="api-fmt-print"><code>fmt::print</code> / <code>printf</code> 與五種字元寬度變體（<code>w</code> / <code>u8</code> / <code>u16</code> / <code>u32</code>）</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 大括號語法 ({})：
template <basic_fixed_string format_literal, typename... Args>
inline constexpr void print(Args &&...arguments);
// 以及 wprint, u8print, u16print, u32print

// 百分比語法 (%)：
template <basic_fixed_string format_literal, typename... Args>
inline constexpr void printf(Args &&...arguments);
// 以及 wprintf, u8printf, u16printf, u32printf
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::fmt</code>。原始碼：<a class="src" data-src="include/fast_io_format/print.h" data-line="605">fast_io_format/print.h</a>（L605–684）。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>format_literal</td><td><code>basic_fixed_string</code>（NTTP）</td><td>編譯期格式字面量。大括號語法使用 <code>{}</code>/<code>{:spec}</code>；百分比語法使用 <code>%d</code>/<code>%s</code>/<code>%#x</code> 等。</td><td>字元型別須與函式前綴一致（如 <code>u8print&lt;u8"..."&gt;</code>）。不設 <code>fmt::println</code>，換行請直接寫入字面量 <code>\n</code>。</td></tr>
      <tr><td>arguments...</td><td><code>Args&amp;&amp;...</code></td><td>選用的首個顯式輸出串流（字元型別須符合 <code>format_literal</code>），其後為佔位符引用的參數。</td><td>省略串流時，<code>print</code>/<code>printf</code> 導向 <code>c_stdout()</code>，<code>w*</code> 導向 <code>wc_stdout()</code>，<code>u8*</code> 導向 <code>u8c_stdout()</code>；<code>u16</code>/<code>u32</code> 必須提供顯式匹配串流。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>同步回傳 <code>void</code>；若含 <code>mnp::async</code> 則回傳 <code>fast_io::async::task&lt;void&gt;</code>（<a class="src" data-src="include/fast_io_format/async_print.h" data-line="440">async_print.h</a>）。</div>
  <div class="throws"><strong>例外：</strong>底層 I/O 失敗時拋出例外；格式語法或參數數量錯誤於編譯期拒絕。</div>
</div>
</div>

<h3 id="api-fmt-srp"><code>fmt::pprint</code> / <code>pprintf</code> 與 <code>fmt::rprint</code> / <code>rprintf</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <basic_fixed_string format_literal, typename dev_type, fast_io::positioned_coordinate pos_type, typename... Args>
inline constexpr fast_io::intfpos_t pprint(dev_type &&dev, pos_type pos, Args &&...arguments);
template <basic_fixed_string format_literal, typename dev_type, typename off_type, typename anchor_type, typename... Args>
    requires(fast_io::positioned_seekdir_anchor<off_type, anchor_type>)
inline constexpr fast_io::intfpos_t pprint(dev_type &&dev, off_type off, anchor_type sdir, Args &&...arguments);
// + wpprint, u8pprint, u16pprint, u32pprint, pprintf, wpprintf, u8pprintf, u16pprintf, u32pprintf

template <basic_fixed_string format_literal, typename reg_type, fast_io::region_coordinate pos_type, typename... Args>
inline constexpr std::size_t rprint(reg_type &&reg, pos_type pos, Args &&...arguments);
template <basic_fixed_string format_literal, typename reg_type, typename off_type, typename anchor_type, typename... Args>
    requires(fast_io::region_seekdir_anchor<off_type, anchor_type>)
inline constexpr std::size_t rprint(reg_type &&reg, off_type off, anchor_type sdir, Args &&...arguments);
// + wrprint, u8rprint, u16rprint, u32rprint, rprintf, wrprintf, u8rprintf, u16rprintf, u32rprintf
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::fmt</code>。原始碼：<a class="src" data-src="include/fast_io_format/print.h" data-line="690">fast_io_format/print.h</a>（L690–908）。將格式元件直接降級至 <code>fast_io::io::pprint</code> 與 <code>fast_io::io::rprint</code>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>format_literal</td><td><code>basic_fixed_string</code></td><td>符合字元寬度的編譯期格式範本。</td><td><code>%</code> 與 <code>{}</code> 語法共用相同的降級與邊界檢查機制。</td></tr>
      <tr><td>dev / reg</td><td><code>dev_type&amp;&amp;</code> / <code>reg_type&amp;&amp;</code></td><td>定位輸出裝置或區域輸出裝置。</td><td>可組合 <code>mnp::async</code> 或 <code>mnp::tx::*</code>。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> 或 <code>(Off, Anchor)</code></td><td>起始座標：<code>P</code> 支援 <code>beg</code>/<code>cur</code>/<code>end</code>；<code>R</code> 僅支援 <code>beg</code>/<code>end</code>（<code>cur</code> 編譯期拒絕）。</td><td>回傳解析後寫入結束的位元組位移。</td></tr>
      <tr><td>arguments...</td><td><code>Args&amp;&amp;...</code></td><td>供替換欄位取用的引數序列。</td><td>引數多寡不符將在編譯期報錯。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong><code>intfpos_t</code>（<code>pprint</code>/<code>pprintf</code>）或 <code>std::size_t</code>（<code>rprint</code>/<code>rprintf</code>）；非同步模式下回傳 <code>async::task&lt;...&gt;</code>。</div>
  <div class="throws"><strong>例外：</strong>解析座標無效、越界、<code>R end(+n)</code> 或寫入失敗時拋出例外。</div>
</div>
</div>

<h3 id="deleted-array-overloads">已刪除的執行期陣列多載（<code>= delete</code>）</h3>
<div class="callout warn">
  <p class="callout-title">絕不靜默退化為執行期格式字串剖析</p>
  <p>在 <a class="src" data-src="include/fast_io_format/print.h" data-line="917">fast_io_format/print.h</a>（L917–1045）中，所有將字元陣列作為函式引數傳入的寫法——例如 <code>fmt::print("x={}", x)</code>、<code>fmt::printf(out, "%d", x)</code>、<code>fmt::pprint(dev, off, "{}", x)</code>、<code>fmt::rprint(reg, off, "{}", x)</code>（涵蓋全部 5 種字元寬度）——皆被顯式標記為 <code>= delete</code>。請一律將格式字串置於角括號範本參數內：<code>fmt::print&lt;"x={}"&gt;(x)</code>。</p>
</div>

<h2 id="indicators">5. 配合 <code>mnp::async</code> 與 <code>mnp::parallel*</code> 的正交分派</h2>
<p>全部同步 <code>io::print</code> / <code>pprint</code> / <code>rprint</code> 多載皆帶有 <code>!has_async_intent && !has_parallel_intent</code> 約束。為端點或運算元包裹執行指示器後，無須更改函式名稱即可切換分派路徑：</p>
<ul>
  <li><strong><code>mnp::async(ep)</code></strong>：分派至 <a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2241">async/operations.h</a>、<a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="3859">positioned_region.h</a> 或 <a class="src" data-src="include/fast_io_format/async_print.h" data-line="440">async_print.h</a>，回傳 <code>fast_io::async::task&lt;R&gt;</code>（參見 <a href="#/sync-async">同步與非同步指示器</a>）。</li>
  <li><strong><code>mnp::parallel(pool, ep)</code></strong>：透過兩趟前綴和落位（two-pass prefix sum）將 <code>mnp::parallel_range</code> / <code>mnp::parallel_records</code> 的格式化任務拆分至工作執行緒池執行（<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="11310">parallel/impl.h</a>，參見 <a href="#/parallel">多執行緒指示器</a>）。</li>
  <li><strong><code>mnp::async</code> &times; <code>mnp::parallel</code></strong>：將多執行緒兩趟格式化卸載到執行緒池上作為協程 <code>task</code> 非同步執行（<a class="src" data-src="include/fast_io_hosted/async/parallel_coro.h" data-line="1754">parallel_coro.h</a>）。</li>
</ul>

<h2 id="examples">6. 編譯並實測驗證的範例</h2>
<p>使用 <code>g++ -std=c++26 -O2 -I include -pthread</code> 編譯並執行：</p>
<script type="text/x-code" data-lang="cpp" data-title="print_verified.cc">
#include <array>
#include <cstdint>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_format/format.h>

int main()
{
    namespace io = fast_io::io;
    namespace mnp = fast_io::mnp;
    namespace fmt = fast_io::fmt;

    // 1. 串流式 (S)：顯式 obuffer_view + 預設 stdout
    char sbuf[64]{};
    fast_io::obuffer_view ob{sbuf, sbuf + sizeof(sbuf)};
    io::println(ob, "stream:", mnp::hexupper(255u));
    io::print("S=", std::string_view{sbuf, static_cast<std::size_t>(ob.curr_ptr - ob.begin_ptr)});

    // 2. 冷路徑診斷錯誤輸出 (perrln)
    io::perrln("diag:code=", 0);

    // 3. 定位 (P) 與區域 (R) 輸出
    fast_io::native_file pfile{fast_io::io_temp};
    auto p_end = io::pprintln(pfile, 10, "P=", 42);
    std::array<char, 32> rbuf{};
    fast_io::oregion_view reg{rbuf.data(), rbuf.size()};
    auto r_end = io::rprint(reg, 4u, "R=", 99u);
    io::println("P_end=", p_end, " R_end=", r_end, " R_slice=", std::string_view{rbuf.data() + 4, r_end - 4});

    // 4. 編譯期格式前端（大括號語法 & printf 語法 + u8print）
    fmt::print<"fmt:{} hex={:#x}\n">("ok", 42);
    fmt::printf<"printf:%s=%04d\n">("id", 7);
    std::array<char8_t, 32> u8buf{};
    fast_io::u8obuffer_view u8ob{u8buf.data(), u8buf.data() + u8buf.size()};
    fmt::u8print<u8"u8:{}">(u8ob, 2026);
    io::println("u8_len=", static_cast<std::size_t>(u8ob.curr_ptr - u8ob.begin_ptr));

    // 5. 編譯期 Scatter 計畫 (make_scatter_plan)
    constexpr auto plan = fast_io::make_scatter_plan<char>(
        mnp::scatter_literal<"plan[">, mnp::scatter_dynamic<0>, mnp::scatter_literal<"]\n">);
    char pbuf[32]{};
    fast_io::obuffer_view pob{pbuf, pbuf + sizeof(pbuf)};
    std::string_view dyn{"2026"};
    plan.print(pob, dyn);
    io::print(std::string_view{pbuf, static_cast<std::size_t>(pob.curr_ptr - pob.begin_ptr)});

    // 6. 非同步與多執行緒指示器分派
    std::array<char, 32> abuf{};
    fast_io::oregion_view areg{abuf.data(), abuf.size()};
    auto a_end = io::rprint(mnp::async(areg), 0u, "async=", 123).get();
    fast_io::parallel::work_stealing_pool pool{2u};
    std::array<std::uint_least32_t, 4> items{10u, 20u, 30u, 40u};
    std::array<char, 64> parbuf{};
    fast_io::oregion_view parreg{parbuf.data(), parbuf.size()};
    auto par_end = io::rprint(mnp::parallel(pool, parreg), 0u,
        mnp::parallel_range(items, 8u, [](auto &sink, std::uint_least32_t v) {
            io::print(sink, v, ",");
        }));
    io::println("async_end=", a_end, " async_slice=", std::string_view{abuf.data(), a_end});
    io::println("par_end=", par_end, " par_slice=", std::string_view{parbuf.data(), par_end});
}
</script>
<script type="text/x-code" data-lang="text" data-title="實測輸出 (stdout + stderr)">
S=stream:FF
diag:code=0
P_end=15 R_end=8 R_slice=R=99
fmt:ok hex=0x2a
printf:id=0007
u8_len=7
plan[2026]
async_end=9 async_slice=async=123
par_end=12 par_slice=10,20,30,40,
</script>
`
});
