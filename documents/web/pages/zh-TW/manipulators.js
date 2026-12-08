FIO.page('zh-TW', 'manipulators', {
  title: '操縱器代數 (fast_io::mnp)',
  lead: '完整解析 fast_io::manipulators（別名 fast_io::mnp）中的無狀態格式化包裝、掃描代理、範圍與轉碼檢視、語意組合子，以及三大執行指示器整合。',
  badges: [
    { kind: 'accent', text: '純值代數包裝' },
    { kind: 'info', text: '無黏著串流狀態' },
    { kind: 'ok', text: '標頭檔權威目錄' }
  ],
  html: String.raw`
<div class="callout note"><strong>只想快速查閱日常格式化用法？</strong>請先閱讀使用者指南 <a href="#/tut-format">格式與操縱器教學</a>。本頁為面向開發者與進階查詢的完整內部代數與底層代理目錄。</div>

<p><strong>傳統串流的常見陷阱：</strong>執行 <code>std::cout &lt;&lt; std::hex &lt;&lt; x;</code> 會靜默修改串流隱藏狀態旗標，導致後續無關函式乃至不同執行緒輸出的整數意外維持十六進位。在 <code>fast_io</code> 中，格式僅套用於該單一引數，絕不污染下一個引數：</p>
<script type="text/x-code" data-lang="cpp">
// x 以大寫 0X 十六進位輸出，相鄰的 y 仍保持十進位：
fast_io::io::println("hex=", fast_io::mnp::hex0xupper(255u), " dec=", 42);
// 輸出：hex=0XFF dec=42
</script>
<p>每個 <code>fast_io::mnp</code> 輕量值包裝都在編譯期型別（<code>scalar_manip_t</code>）內攜帶格式旗標而不更動執行期狀態，實現零分支派發。</p>

<h2 id="overview">1. 為何採用純函式式操縱器取代黏著旗標</h2>
<p>與會持久修改隱藏狀態並破壞執行緒安全的 <code>std::ios_base::fmtflags</code> 截然不同，<code>fast_io::manipulators</code>（簡稱 <code>fast_io::mnp</code>；匯出清冊見 <a class="src" data-src="share/fast_io/fast_io_inc/core.inc" data-line="252">core.inc</a>）內的每個操縱器皆是輕量純值包裝，作用範圍嚴格限制在單一引數運算式內。撰寫 <code>mnp::hex(x)</code> 絕不會污染同一列緊接著輸出的其他整數格式。</p>

<h2 id="numeric">2. 進位制轉換、浮點格式與變長整數編解碼</h2>
<p>進位制與浮點格式操縱器會將編譯期 <code>scalar_flags</code> 編碼至 <code>scalar_manip_t&lt;Flags, Value&gt;</code>，直接派發至查表或向量化數字產生器，免除執行期旗標分支（<a class="src" data-src="include/fast_io_core_impl/integers/impl.h" data-line="1659">integers/impl.h</a>）。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::size_t bs, bool uppercase = false, bool showbase = false, scalar_type T>
inline constexpr auto mnp::base(T t) noexcept;

// 常用進位簡寫：dec(t), bin(t), bin0b(t), oct(t), oct0(t), oct0o(t),
//               hex(t), hexupper(t), hex0x(t), hex0xupper(t)
// 布林與浮點：  boolalpha<upper = false>(b), decimal(f), general(f[, prec]),
//               fixed(f[, prec]), scientific(f[, prec]), hexfloat(f[, prec]), hexfloat0x(f[, prec])
</script>
<div class="api-body">
  <p>小數逗號系列（<code>comma_decimal</code>、<code>comma_fixed</code>、<code>comma_scientific</code>、<code>comma_general</code>、<code>comma_hexfloat</code>、<code>comma_hexfloat0x</code>）與 LEB128 編解碼（<code>leb128_put</code>、<code>leb128_get</code>）遵循一致的 <code>scalar_manip_t</code> 協定；掃描代理則提供 <code>dec_get</code>、<code>hex_get</code>、<code>hex0x_get</code>、<code>oct_get</code>、<code>oct0_get</code>、<code>oct0o_get</code>、<code>bin_get</code>、<code>bin0b_get</code>、<code>base_get&lt;B&gt;</code>（<a class="src" data-src="include/fast_io_core_impl/integers/sto/sto_contiguous.h" data-line="6066">sto_contiguous.h</a>）及 <code>hexfloat_get</code> / <code>hexfloat0x_get</code>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 備註</th></tr></thead>
    <tbody>
      <tr><td>bs</td><td><code>std::size_t</code></td><td><code>mnp::base&lt;bs&gt;</code> 與 <code>mnp::base_get&lt;bs&gt;</code> 的進位基數，範圍 <code>[2, 36]</code>。</td><td>編譯期檢查；字元集為 <code>0-9a-z</code> / <code>A-Z</code>。</td></tr>
      <tr><td>uppercase</td><td><code>bool</code></td><td>決定十六進位字元、<code>0X</code> 前綴或 <code>boolalpha</code>（<code>TRUE</code>/<code>FALSE</code>）是否大寫。</td><td>預設為 <code>false</code>。</td></tr>
      <tr><td>showbase</td><td><code>bool</code></td><td>是否加上標準前綴（<code>0x</code>、<code>0b</code>、<code>0o</code>、<code>0</code>）。</td><td><code>false</code>；<code>hex0x</code>/<code>bin0b</code>/<code>oct0o</code> 已預設開啟。</td></tr>
      <tr><td>t / f / b</td><td>純量值或左值參考</td><td>輸出時按值傳遞；<code>*_get</code> 掃描時綁定可變左值參考 <code>Scalar&amp;</code>。</td><td>列印全程零堆積記憶體配置。</td></tr>
      <tr><td>prec</td><td><code>std::size_t</code></td><td><code>fixed</code>、<code>scientific</code>、<code>general</code>、<code>hexfloat</code> 之小數或有效位數。</td><td>省略則採用最短往返精確格式（Ryu 演算法）。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>傳回值：</strong><code>scalar_manip_t&lt;Flags, T&gt;</code>（輸出滿足 <code>reserve_printable</code>；<code>*_get</code> 滿足 <code>context_scannable</code>）。</div>
  <div class="throws"><strong>例外狀況：</strong><code>noexcept</code>。</div>
</div>
</div>

<h2 id="width">3. 欄位寬度、填補字元與對齊配置</h2>
<p>寬度操縱器（<a class="src" data-src="include/fast_io_core_impl/manipulators/width.h" data-line="147">width.h</a>）會在內容小於 <code>n</code> 個碼元時自動補齊填滿字元，超出寬度時則完整輸出絕不截斷。對齊列舉 <code>scalar_placement</code> 包含 <code>left</code>、<code>middle</code>、<code>right</code>、<code>internal</code> 與 <code>none</code>。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T>
inline constexpr auto mnp::left(T &&t, std::size_t n);
template <typename T, std::integral char_type>
inline constexpr auto mnp::left(T &&t, std::size_t n, char_type ch);
// 對稱多載：middle(...), right(...), internal(...), 以及通用 width(scalar_placement, t, n[, ch])
</script>
<div class="api-body">
  <p><code>middle</code> 於左側補入 <code>floor(padding/2)</code> 個碼元、其餘補於右側；<code>internal</code> 則將填補字元安插於正負號/進位前綴與數值之間。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 備註</th></tr></thead>
    <tbody>
      <tr><td>placement</td><td><code>mnp::scalar_placement</code></td><td>呼叫通用 <code>mnp::width(placement, ...)</code> 時使用的執行期對齊策略列舉。</td><td><code>none</code> 表示不執行填補。</td></tr>
      <tr><td>t</td><td><code>T&amp;&amp;</code>（<code>width_storable</code>）</td><td>透過 <code>width_store</code> 正規化儲存的可列印純量或複合運算式。</td><td>可自由巢狀包覆進位操縱器如 <code>mnp::right(mnp::hex(v), 8, '0')</code>。</td></tr>
      <tr><td>n</td><td><code>std::size_t</code></td><td>最小欄位寬度（以碼元計）；實際內容更長時完整保留。</td><td>必填參數。</td></tr>
      <tr><td>ch</td><td><code>char_type</code></td><td>自訂填補碼元，需符合目的端字元寬度。</td><td>預設為空白字元 <code>' '</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>傳回值：</strong><code>width_t&lt;Placement, Storage&gt;</code>、<code>width_runtime_t</code> 或 <code>width_runtime_ch_t</code>。</div>
  <div class="throws"><strong>例外狀況：</strong>條件式 <code>noexcept</code>，僅繼承子物件 <code>t</code> 移動或複製之例外性。</div>
</div>
</div>

<h2 id="views">4. 消歧字元、指標、字串與範圍檢視</h2>
<p>為防止意外將原始指標或位元組數值混淆輸出，直接把裸 <code>char const*</code> 或裸有號/無號 <code>char</code> 傳入 <code>io::print</code> 會觸發明確的 <code>static_assert</code> 編譯阻擋（<a class="src" data-src="include/fast_io_core_impl/io_print_source.h" data-line="81">io_print_source.h</a>），必須使用明確語意的檢視包裝：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T> inline constexpr chvw_t<T> mnp::chvw(T ch) noexcept;
template <std::integral char_type>
inline constexpr basic_os_str<char_type> mnp::os_c_str(char_type const *cstr) noexcept;
template <std::integral char_type>
inline constexpr auto mnp::os_c_str_with_known_size(char_type const *cstr, std::size_t n) noexcept;
template <typename scalar_type> inline constexpr auto mnp::pointervw(scalar_type p) noexcept;
template <typename rg, typename Sep> inline constexpr auto mnp::rgvw(rg &&r, Sep &&sep);
</script>
<div class="api-body">
  <p>同系列輔助檢視定義於 <a class="src" data-src="include/fast_io_core_impl/integers/pointer.h" data-line="109">pointer.h</a>、<a class="src" data-src="include/fast_io_core_impl/range_view.h" data-line="1343">range_view.h</a> 與 <a class="src" data-src="include/fast_io_core_impl/integers/impl.h" data-line="1815">integers/impl.h</a>：另有 <code>os_c_str_or_nullptr</code>、<code>os_c_str_null_terminated</code>、<code>os_c_str_carr</code>、<code>strvw</code>、<code>addrvw</code>、<code>handlevw</code>、<code>fieldptrvw</code>、<code>methodvw</code>、<code>bitfieldvw</code>、<code>cur_src_loc</code>、<code>line_get</code>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 備註</th></tr></thead>
    <tbody>
      <tr><td>ch</td><td>字元編碼單元</td><td>明確標示將數值作為文字字元輸出而非十進位數字。</td><td>零額外負擔按值傳遞。</td></tr>
      <tr><td>cstr / n</td><td><code>char_type const*</code>，<code>std::size_t</code></td><td><code>os_c_str</code> 僅接受非空 NUL 結尾 C 字串指標（傳入 <code>nullptr</code> 已 <code>= delete</code>，可空請改用 <code>os_c_str_or_nullptr</code>）；<code>os_c_str_with_known_size</code> 限制最多讀取 <code>n</code> 個碼元。</td><td>兼顧安全邊界與零拷貝。</td></tr>
      <tr><td>p</td><td>物件/函式指標或作業系統控制代碼</td><td>透過 <code>pointervw</code> / <code>addrvw</code> 確定性地輸出目標平台寬度之十六進位位址。</td><td>未包裝的裸指標無法通過編譯。</td></tr>
      <tr><td>r, sep</td><td><code>std::ranges::input_range</code> 與分隔符號</td><td>依序將範圍 <code>r</code> 的所有元素以分隔符 <code>sep</code> 串接輸出，完全無需配置中介字串。</td><td>元素可自由搭配其他操縱器。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>傳回值：</strong>直接銜接散射與預留寫入路徑之輕量檢視物件。</div>
  <div class="throws"><strong>例外狀況：</strong>檢視建構皆為 <code>noexcept</code>（<code>rgvw</code> 依元素迭代器而定）。</div>
</div>
</div>

<h2 id="combinators">5. 條件分支與打包語意組合子</h2>
<p>當輸出結構或掃描目標依執行期布林值切換時，<code>cond</code>、<code>scan_pack</code> 與 <code>scan_cond</code> 能避免呼叫端分裂產生重複的 <code>io::print</code> / <code>io::scan</code> 樣板實例（<a class="src" data-src="include/fast_io_core_impl/manipulators/cond.h" data-line="192">cond.h</a>、<a class="src" data-src="include/fast_io_core_impl/manipulators/pack.h" data-line="311">pack.h</a>）。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T1, typename T2>
inline constexpr auto mnp::cond(bool pred, T1 &&t1, T2 &&t2) noexcept(...);
template <typename T1>
inline constexpr auto mnp::cond(bool pred, T1 &&t1) noexcept(...);

template <typename... Args>
inline constexpr auto mnp::scan_pack(Args &&...args) noexcept(...);
template <typename T1, typename T2>
inline constexpr auto mnp::scan_cond(bool pred, T1 &&t1, T2 &&t2) noexcept(...);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 備註</th></tr></thead>
    <tbody>
      <tr><td>pred</td><td><code>bool</code></td><td>執行期選擇旗標（<code>pred ? t1 : t2</code>；單分支多載於 <code>false</code> 時自動切換為 <code>fast_io::io_null</code>）。</td><td>雙分支皆會先正規化保存於單一型別配置中。</td></tr>
      <tr><td>t1, t2</td><td><code>cond_alias_storable</code> / <code>scan_pack_alias_storable</code></td><td>條件啟用的列印來源或可變掃描目標。</td><td>搭配 <code>io_null</code> 時藉由 <code>[[no_unique_address]]</code> 達成零位元組額外開銷。</td></tr>
      <tr><td>args...</td><td><code>scan_pack_alias_storable...</code></td><td>將零或多個掃描目標依 Kleisli 序列順序解析；一旦發生錯誤立即停止。</td><td>支援巢狀 <code>scan_pack</code>、<code>scan_cond</code> 與 <code>io_null</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>傳回值：</strong><code>condition&lt;...&gt;</code>、<code>scan_condition&lt;...&gt;</code> 或 <code>scan_pack_t&lt;...&gt;</code>。</div>
  <div class="throws"><strong>例外狀況：</strong>當內部物件正規化不拋例外時即為 <code>noexcept</code>。</div>
</div>
</div>

<h2 id="codecvt">6. 碼元即時轉碼檢視 (<code>code_cvt</code>)</h2>
<p>於 <code>print</code>、<code>concat_std</code> 或 <code>to</code> 期間即時進行 UTF-8 / UTF-16 / UTF-32 / UTF-EBCDIC / GB18030 / 執行字元集轉碼，完全免除配置暫存字串（<a class="src" data-src="include/fast_io_core_impl/codecvt/general.h" data-line="671">general.h</a>）。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <encoding_scheme src_scheme = encoding_scheme::execution_charset,
          encoding_scheme dst_scheme = encoding_scheme::execution_charset,
          typename T>
inline constexpr auto mnp::code_cvt(T const &t) noexcept;

template <encoding_scheme src_scheme = encoding_scheme::execution_charset,
          encoding_scheme dst_scheme = encoding_scheme::execution_charset,
          std::integral char_type>
inline constexpr auto mnp::code_cvt_os_c_str(char_type const *cstr) noexcept;
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 備註</th></tr></thead>
    <tbody>
      <tr><td>src_scheme, dst_scheme</td><td><code>fast_io::encoding_scheme</code></td><td>可選 <code>execution_charset</code>、<code>utf_le</code>、<code>utf_be</code>、<code>utf</code>、<code>utf_ebcdic</code>、<code>gb18030</code>。</td><td>預設皆為 <code>execution_charset</code>，依字元型別寬度自動對應。</td></tr>
      <tr><td>t / cstr</td><td><code>T const&amp;</code> / <code>char_type const*</code></td><td>來源字元序列或 C 字串，直接串流轉碼為目的端字元型別。</td><td>遭遇無效碼元序列時輸出 U+FFFD 替代字元。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>傳回值：</strong>延遲求值之轉碼檢視包裝物件。</div>
  <div class="throws"><strong>例外狀況：</strong>檢視建構過程為 <code>noexcept</code>。</div>
</div>
</div>

<h2 id="indicators-link">7. 位於 <code>fast_io::mnp</code> 的三大執行指示器家族</h2>
<p>除了值格式化操縱器外，<code>fast_io::mnp</code> 同時容納了 Phase 1 詳解的三大正交執行指示器：非同步時間軸（<code>mnp::async</code> &rarr; <a href="#/sync-async">同步與非同步機制</a>）、執行緒池並行提示與管線描述子（<code>mnp::parallel</code>、<code>parallel_static</code>、<code>parallel_affinity</code>、<code>parallel_numa</code>、<code>parallel_streaming</code>、<code>parallel_grained</code>、<code>parallel_range</code>、<code>parallel_lines</code>、<code>parallel_pipeline</code> &rarr; <a href="#/parallel">多執行緒排程架構</a> 與 <a href="#/parallel-algorithms">並行演算法</a>），以及交易式安全與落盤屏障（<code>mnp::tx::{atomic_record, torn_safe, durable, dsync, fsync, fullfsync, persist}</code> &rarr; <a href="#/transactional">交易式 I/O</a> 與 <a href="#/composition">指示器組合</a>）。</p>

<h2 id="compiled-example">8. 實測編譯與執行的 15+ 操縱器綜合範例</h2>
<p>以下程式已於 HEAD <code>8eb2fcdc</code> 上以 <code>g++ -std=c++26 -O2 -I include -pthread</code> 實際編譯執行並取得真實輸出：</p>
<script type="text/x-code" data-lang="cpp" data-title="15+ 常用操縱器綜合輸出與掃描展示 (C++26)">
#include <array>
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

int main()
{
    int x{42};
    double pi{3.14159265};
    std::array<int, 3> arr{10, 20, 30};
    char const *raw_ptr = "fast_io";

    auto line1 = fast_io::concat_std(
        "dec=", mnp::dec(x), " hex=", mnp::hex(x),
        " HEX0X=", mnp::hex0xupper(x), " bin=", mnp::bin0b(x),
        " b36=", mnp::base<36>(1295), " flag=", mnp::boolalpha(true));

    auto line2 = fast_io::concat_std(
        "ch=", mnp::chvw('Z'), " cstr=", mnp::os_c_str(raw_ptr),
        " known=", mnp::os_c_str_with_known_size(raw_ptr, 4),
        " strvw=", mnp::strvw(std::string_view{"view"}),
        " fix=", mnp::fixed(pi, 3), " sci=", mnp::scientific(pi, 2),
        " hflt=", mnp::hexfloat0x(0.5));

    auto line3 = fast_io::concat_std(
        "left=[", mnp::left(42, 5, '.'), "]",
        " mid=[", mnp::middle(42, 5, '_'), "]",
        " right=[", mnp::right(42, 5, '0'), "]",
        " cond=", mnp::cond(false, "NO", "YES"),
        " arr=", mnp::rgvw(arr, ", "));

    auto u8_text = fast_io::u8concat_std(mnp::code_cvt(std::string_view{"UTF"}));

    int a{}, b{}, opt{99};
    unsigned h{};
    std::uint_least32_t b5{};
    std::string_view in_sv{"10 ff 244 -7"};
    fast_io::ibuffer_view ibv{in_sv};
    io::scan(ibv, mnp::scan_pack(a, mnp::hex_get(h), mnp::base_get<5>(b5), mnp::scan_cond(true, b, opt)));

    io::println(line1);
    io::println(line2);
    io::println(line3);
    io::println("code_cvt_bytes=", u8_text.size(), " scan=", a, ",", h, ",", b5, ",", b);
}
</script>
<script type="text/x-code" data-lang="sh" data-title="實測輸出 (g++ 15.2 -std=c++26 -O2)">
dec=42 hex=2a HEX0X=0X2A bin=0b101010 b36=zz flag=true
ch=Z cstr=fast_io known=fast strvw=view fix=3.142 sci=3.14e+00 hflt=0x1p-1
left=[42...] mid=[_42__] right=[00042] cond=YES arr=10, 20, 30
code_cvt_bytes=3 scan=10,255,74,-7
</script>
`
});
