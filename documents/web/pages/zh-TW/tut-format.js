FIO.page('zh-TW', 'tut-format', {
  title: '格式修飾器 (mnp::*)',
  lead: '使用無狀態的 fast_io::mnp 修飾器：自由切換各種進位、控制浮點數記號與尾隨零、對齊欄位寬度，並安全輸出 C 字串、單一字元、指標位址、容器範圍與條件分支。',
  badges: [
    { text: '無黏滯狀態', kind: 'ok' },
    { text: '互動沙盒', kind: 'info' }
  ],
  html: String.raw`
<h2 id="why-stateless">1. 單一引數作用域：徹底告別黏滯格式旗標</h2>
<p><code>fast_io</code> 絕不改動隱藏的全域或串流狀態旗標。<code>fast_io::mnp</code> 中的每個修飾器都只套用於它所包裹的那一個引數：例如印出 <code>mnp::hex(42)</code> 後緊接著印出 <code>10</code>，結果會是 <code>2a</code> 與十進位 <code>10</code>——不論跨函式或多執行緒呼叫皆安全無虞。</p>

<h2 id="integer-bases">2. 整數進位切換與布林文字</h2>
<p>用進位輔助器包裹任意整數（可選加上 <code>0x</code> / <code>0b</code> / <code>0o</code> 前綴或大寫字母），或以 <code>mnp::boolalpha</code> 將布林值印成 <code>true</code> / <code>false</code> 而非 <code>1</code> / <code>0</code>：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 常用進位輔助器（base/hex/dec/oct/bin 支援可選樣板參數 <bool shbase = false, bool full = false>）：
auto mnp::dec(t);           // 十進位
auto mnp::hex(t);           // 小寫十六進位（如 2a）
auto mnp::hexupper(t);      // 大寫十六進位（如 2A）
auto mnp::hex0x(t);         // 0x2a
auto mnp::hex0xupper(t);    // 0X2A
auto mnp::oct(t);           // 八進位（52）；oct0(t) -> 052；oct0o(t) -> 0o52
auto mnp::bin(t);           // 二進位（101010）；bin0b(t) -> 0b101010

template <std::size_t bs, bool shbase = false, bool full = false, bool oct_c2y = false, typename Scalar>
auto mnp::base(Scalar t) noexcept;       // 2..36 進位小寫數字

template <std::size_t bs, bool shbase = false, bool full = false, bool oct_c2y = false, typename Scalar>
auto mnp::baseupper(Scalar t) noexcept;  // 2..36 進位大寫數字

template <bool upper = false>
auto mnp::boolalpha(bool b) noexcept;    // "true"/"false"，upper=true 時輸出 "TRUE"/"FALSE"
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 取值</th><th>含義</th><th>預設行為與說明</th></tr></thead>
    <tbody>
      <tr><td><code>bs</code></td><td><code>std::size_t</code></td><td>輸出進位基數，範圍 <code>2..36</code>。</td><td>用於 <code>base</code> / <code>baseupper</code>，編譯期驗證合法性。</td></tr>
      <tr><td><code>shbase</code></td><td><code>bool</code></td><td>是否輸出進位前綴（<code>0x</code>、<code>0b</code>、<code>0</code>/<code>0o</code>；其他進位為 <code>0[bs]</code>）。</td><td>預設 <code>false</code>；<code>hex0x</code>、<code>bin0b</code>、<code>oct0o</code> 已預設為 <code>true</code>。</td></tr>
      <tr><td><code>full</code></td><td><code>bool</code></td><td>是否以前導零補滿該整數型別對應進位的完整位寬。</td><td>預設 <code>false</code>。</td></tr>
      <tr><td><code>oct_c2y</code></td><td><code>bool</code></td><td>開啟 <code>shbase</code> 時採用現代八進位前綴 <code>0o</code>。</td><td>預設 <code>false</code>（<code>oct0o</code> 中固定為 <code>true</code>）。</td></tr>
      <tr><td><code>upper</code></td><td><code>bool</code></td><td><code>boolalpha&lt;true&gt;</code> 輸出全大寫 <code>TRUE</code> / <code>FALSE</code>。</td><td>預設 <code>false</code>。</td></tr>
      <tr><td><code>t</code> / <code>b</code></td><td>整數 / <code>bool</code></td><td>要格式化的純量數值。</td><td>以傳值方式傳入，絕不影響同一次呼叫中的其他引數。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>輕量級格式包裝物件，可直接傳給 <code>io::print</code>、<code>io::println</code>、<code>concat_std</code> 或 <code>io::to</code>。</div>
  <div class="throws"><strong>例外：</strong><code>noexcept</code>。</div>
</div>
</div>

<h2 id="floating-point">3. 浮點數格式與精度控制</h2>
<p>直接印出 <code>double</code> 時，<code>fast_io</code> 預設產生最短的精確來回十進位表示。若需指定記號或精度，請使用 <code>fixed</code>、<code>scientific</code>、<code>general</code>、<code>decimal</code> 或 <code>hexfloat</code> / <code>hexfloat0x</code>（另有以逗號作為小數點的 <code>comma_*</code> 系列）：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 單一引數（最短來回表示）或雙引數（顯式精度）：
auto mnp::general(f);     auto mnp::general(f, prec);
auto mnp::decimal(f);     auto mnp::decimal(f, prec);
auto mnp::fixed(f);       auto mnp::fixed(f, prec);
auto mnp::scientific(f);  auto mnp::scientific(f, prec);
auto mnp::hexfloat(f);    auto mnp::hexfloat(f, prec);
auto mnp::hexfloat0x(f);  auto mnp::hexfloat0x(f, prec);

// 固定小數位數且保留尾隨零：
// mnp::fixed<mnp::floating_precision::fractional_preserve_trailing_zero>(f, prec)
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 取值</th><th>含義</th><th>預設行為與說明</th></tr></thead>
    <tbody>
      <tr><td><code>f</code></td><td><code>float</code>、<code>double</code>、<code>long double</code> 等</td><td>待格式化的浮點數值。</td><td>必填。</td></tr>
      <tr><td><code>prec</code></td><td><code>std::size_t</code></td><td>小數位數（<code>fixed</code>/<code>scientific</code>）或有效數字位數（<code>general</code>/<code>decimal</code>/<code>hexfloat</code>）。</td><td>省略時輸出最短可無損還原的拼寫。</td></tr>
      <tr><td><code>precision_mode</code>（樣板）</td><td><code>mnp::floating_precision</code></td><td>控制是否裁去無意義尾隨零；欲保留所有尾零時選擇 <code>fractional_preserve_trailing_zero</code>。</td><td>預設 <code>fixed(1.0, 2)</code> 會裁掉尾零輸出 <code>1</code>；改用保留模式後輸出 <code>1.00</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>浮點格式包裝器；另有 <code>comma_fixed</code>、<code>comma_scientific</code>、<code>comma_general</code>、<code>comma_decimal</code>、<code>comma_hexfloat</code>。</div>
  <div class="throws"><strong>例外：</strong><code>noexcept</code>。</div>
</div>
</div>

<div class="callout warn">
  <p class="callout-title">留意 mnp::fixed(x, n) 預設會省略尾隨的 0</p>
  <p>在預設模式下，<code>mnp::fixed(1.0, 2)</code> 依 2 位小數捨入後會去除尾隨零，僅輸出 <code>1</code>。若報表或對齊表格必須顯示 <code>1.00</code>，請改用 <code>mnp::fixed&lt;mnp::floating_precision::fractional_preserve_trailing_zero&gt;(1.0, 2)</code>（或使用 <code>fmt::print&lt;"{:.2f}"&gt;(1.0)</code>）。</p>
</div>

<h2 id="width-align">4. 寬度、對齊與填補字元</h2>
<p>使輸出至少佔滿 <code>n</code> 個碼元，超過 <code>n</code> 時完整保留不截斷。你可以將進位或浮點修飾器直接巢狀放進對齊輔助器中：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto mnp::left(t, std::size_t n);
auto mnp::left(t, std::size_t n, Char fill_ch);
// 亦提供：right(...), middle(...), internal(...)

auto mnp::width(mnp::scalar_placement placement, t, std::size_t n);
auto mnp::width(mnp::scalar_placement placement, t, std::size_t n, Char fill_ch);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 取值</th><th>含義</th><th>預設行為與說明</th></tr></thead>
    <tbody>
      <tr><td><code>placement</code></td><td><code>mnp::scalar_placement</code></td><td>執行期對齊原則：<code>left</code>、<code>middle</code>、<code>right</code>、<code>internal</code> 或 <code>none</code>。</td><td>僅用於通用 <code>mnp::width(...)</code>。</td></tr>
      <tr><td><code>t</code></td><td>可輸出值或 <code>mnp::*</code></td><td>要對齊的數值或內層修飾器（例如 <code>mnp::right(mnp::hex(v), 8, '0')</code>）。</td><td>當實際長度超過 <code>n</code> 時絕不裁切。</td></tr>
      <tr><td><code>n</code></td><td><code>std::size_t</code></td><td>最小輸出欄位寬度（以碼元計）。</td><td><code>middle</code> 左側填 <code>floor(pad / 2)</code> 個字元、其餘放右側；<code>internal</code> 將填補插入正負號之後。</td></tr>
      <tr><td><code>fill_ch</code></td><td>符合串流字元型別的字元</td><td>寬度不足時使用的填補字元。</td><td>預設使用 ASCII 空格 <code>' '</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>帶寬度對齊設定的格式包裝器。</div>
  <div class="throws"><strong>例外：</strong>條件性 <code>noexcept</code>（僅當內層物件 <code>t</code> 可能拋出例外時傳遞）。</div>
</div>
</div>

<h2 id="text-ptr-views">5. 字元、C 字串、容器範圍、指標與條件分支</h2>
<p>為避免誤把 <code>char const*</code> 當成位址印出，或把 <code>'A'</code> 印成 <code>65</code>，<code>fast_io</code> 要求透過明確的檢視修飾器表達意圖：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto mnp::chvw(Char ch) noexcept;                                     // 單一字元文字（如 'A'）
auto mnp::os_c_str(Char const *cstr) noexcept;                        // 非空 C 字串
auto mnp::os_c_str(Char const *cstr, std::size_t max_n) noexcept;     // 帶最大長度上限的 C 字串
auto mnp::os_c_str_or_nullptr(Char const *cstr) noexcept;             // 若為 nullptr 則輸出空字串
auto mnp::strvw(Range &&r) noexcept;                                  // 連續範圍或字串檢視
auto mnp::pointervw(Ptr p) noexcept;                                  // 十六進位指標位址
auto mnp::addrvw(Integral addr) noexcept;                             // 全寬十六進位位址
auto mnp::rgvw(InputRange &&r, Sep &&sep);                            // 以 sep 串連輸出整個容器
auto mnp::cond(bool pred, T1 &&if_true, T2 &&if_false);               // 執行期條件分支輸出
auto mnp::cond(bool pred, T1 &&if_true);                              // false 時不輸出任何內容
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>ch</code></td><td>字元值</td><td>以文字字元而非整數碼值輸出。</td><td>直接傳入裸 <code>char</code> 會於編譯期拒絕以消除歧義。</td></tr>
      <tr><td><code>cstr, max_n</code></td><td><code>Char const*</code>、<code>std::size_t</code></td><td>指向以 NUL 結尾字串的指標及可選最大掃描長度 <code>max_n</code>。</td><td>將 <code>nullptr</code> 傳給 <code>os_c_str</code> 會在編譯期失敗；可能為空請改用 <code>os_c_str_or_nullptr</code>。</td></tr>
      <tr><td><code>p / addr</code></td><td>指標 / 整數位址</td><td>印出完整位寬的十六進位位址（如 <code>0x0000...</code>），絕不解參考。</td><td>裸指標必須以 <code>pointervw</code> 或 <code>os_c_str</code> 包裝後才可輸出。</td></tr>
      <tr><td><code>r, sep</code></td><td>可疊代範圍、分隔符號</td><td>將陣列、<code>vector</code>、<code>set</code> 等容器的每個元素依序以 <code>sep</code> 隔開輸出。</td><td>直接串流輸出，無須配置暫存大字串。</td></tr>
      <tr><td><code>pred, if_true, if_false</code></td><td><code>bool</code>、可輸出分支</td><td>在單次 <code>print</code> 呼叫內依執行期條件二選一輸出。</td><td>需要帶引號與跳脫字元的除錯字串？請含入 <code>&lt;fast_io_format/format.h&gt;</code> 後使用 <code>fmt::print&lt;"{:?}"&gt;(s)</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>非持有檢視或條件包裝物件。</div>
  <div class="throws"><strong>例外：</strong>檢視建構皆為 <code>noexcept</code>（<code>rgvw</code> 走訪容器或 <code>cond</code> 正規化分支可能傳遞內部例外）。</div>
</div>
</div>

<h2 id="interactive-format">6. 線上格式修飾器沙盒</h2>
<p>在下方的互動沙盒中即時調整 <code>mnp::left</code>、<code>mnp::fixed</code>、<code>mnp::hex</code> 與 <code>mnp::hexupper</code> 的參數：</p>
<div class="fio-widget" data-widget="playground" data-config='{"preset":"stream-print","arg1":"VAL=","arg1Fmt":"left","arg1Width":8,"arg1Fill":"_","arg2":"3.14159","arg2Fmt":"fixed","arg2Prec":2}'></div>

<h2 id="compiled-example">7. 已編譯驗證的格式化綜合範例</h2>
<p>以下程式碼已透過 <code>g++ -std=c++26 -O2 -Wall -Wextra -I include -pthread</code> 編譯執行驗證：</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_format_demo.cc">
#include <array>
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_format/format.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

int main()
{
	int v{42};
	double pi{3.14159265};

	// 1. 進位與 boolalpha
	io::println("dec=", mnp::dec(v),
				" hex=", mnp::hex(v),
				" hexupper=", mnp::hexupper(v),
				" hex0x=", mnp::hex0x(v),
				" oct0o=", mnp::oct0o(v),
				" bin0b=", mnp::bin0b(v),
				" base36=", mnp::baseupper<36>(1295),
				" flag=", mnp::boolalpha(true));

	// 2. 浮點數格式與保留尾隨零
	io::println("general=", mnp::general(pi, 4),
				" fixed_trim=", mnp::fixed(1.0, 2),
				" fixed_keep=", mnp::fixed<mnp::floating_precision::fractional_preserve_trailing_zero>(1.0, 2),
				" fixed_pi=", mnp::fixed(pi, 3),
				" sci=", mnp::scientific(pi, 2),
				" hexfloat=", mnp::hexfloat0x(0.5));

	// 3. 寬度與對齊
	io::println("left=[", mnp::left(42, 6, '.'), "]",
				" mid=[", mnp::middle(42, 6, '_'), "]",
				" right=[", mnp::right(42, 6, '0'), "]",
				" internal=[", mnp::internal(-42, 6, '0'), "]");

	// 4. 文字、字元、指標、容器範圍、條件分支與 fmt 除錯跳脫
	char const *cstr = "fast_io";
	std::array<int, 3> nums{10, 20, 30};
	void const *nullp{nullptr};
	io::println("ch=", mnp::chvw('A'),
				" cstr=", mnp::os_c_str(cstr),
				" known=", mnp::os_c_str(cstr, 4),
				" sv=", mnp::strvw(std::string_view{"slice"}),
				" nullp=", mnp::pointervw(nullp),
				" addr=", mnp::addrvw(0x2aU),
				" cond=", mnp::cond(v > 0, "POS", "NEG"),
				" list=[", mnp::rgvw(nums, ", "), "]");
	fast_io::fmt::print<"debug_escape={:?}\n">(std::string_view{"line1\t\"ok\"\n"});
}
</script>
<script type="text/x-code" data-lang="text" data-title="實際輸出">
dec=42 hex=2a hexupper=2A hex0x=0x2a oct0o=0o52 bin0b=0b101010 base36=ZZ flag=true
general=3.142 fixed_trim=1 fixed_keep=1.00 fixed_pi=3.142 sci=3.14e+00 hexfloat=0x1p-1
left=[42....] mid=[__42__] right=[000042] internal=[-00042]
ch=A cstr=fast_io known=fast sv=slice nullp=0x0000000000000000 addr=0x0000002a cond=POS list=[10, 20, 30]
debug_escape="line1\t\"ok\"\n"
</script>

<div class="callout note">
  <p class="callout-title">想了解底層原理？</p>
  <p>下一篇請繼續閱讀 <a href="#/tut-strings">字串串接與文字轉換</a>。若想了解 <code>mnp::*</code> 修飾器如何在不配置堆積記憶體的前提下實現零負擔組合，以及如何撰寫自訂修飾器，請見 <a href="#/manipulators">修飾器協定與自訂擴充</a>。</p>
</div>
`
});
