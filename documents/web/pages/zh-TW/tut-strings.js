FIO.page('zh-TW', 'tut-strings', {
  title: '字串串接與文字轉換',
  lead: '透過 concat_std 與 concat_fast_io 直接建立 std::string 和 fast_io::string，使用 io::to<T> 及寬/UTF 變體完成數值與文字互轉，並以 io::inplace_to 重複利用緩衝區避免堆積配置抖動。',
  badges: [
    { text: '日常指南', kind: 'ok' },
    { text: '互動沙盒', kind: 'info' }
  ],
  html: String.raw`
<h2 id="concat-vs-to">1. 完整串接字串 vs. 轉換剖析數值（<code>concat_std</code> vs. <code>io::to</code>）</h2>
<p>在記憶體裡將數字、字元與文字片段組合成結果時，請先區分你需要的是<strong>完整字串串接</strong>還是<strong>依型別剖析轉換</strong>：</p>
<ul>
  <li><strong>需要保留所有空白與換行符號拼出完整字串？</strong>請用 <code>fast_io::concat_std(...)</code>（產出 <code>std::string</code>）或 <code>fast_io::concat_fast_io(...)</code>（產出 <code>fast_io::string</code>）。</li>
  <li><strong>需要把格式化片段轉回整數、十六進位數值或單一空白分隔單字？</strong>請用 <code>fast_io::io::to&lt;T&gt;(...)</code>（或重複利用現有變數的 <code>io::inplace_to</code>）。</li>
</ul>

<div class="callout warn">
  <p class="callout-title">常見陷阱：io::to&lt;std::string&gt; 遇到空白就會停止（且勿用已棄用的 fast_io::concat）</p>
  <p><code>io::to&lt;std::string&gt;("user=", "alice", " score=", 99)</code> 會先將片段格式化，再套用 <code>std::string</code> 的掃描規則，因此遇到空格便停止並只回傳 <code>"user=alice"</code>！建立完整字串時請一律使用 <code>fast_io::concat_std(...)</code> 或 <code>fast_io::concat_fast_io(...)</code>。舊函式 <code>fast_io::concat(...)</code> 已經棄用，請務必寫出明確的目標容器後綴。</p>
</div>

<h2 id="concat-std-fast-io">2. 字串串接：<code>concat_std</code>、<code>concatln_std</code> 與 <code>concat_fast_io</code></h2>
<p>在 <code>&lt;fast_io.h&gt;</code> 前含入 <code>&lt;string&gt;</code> 即可使用 <code>fast_io::concat_std</code>；含入 <code>&lt;fast_io_dsal/string.h&gt;</code> 則可使用零相依 DSAL 字串版本的 <code>fast_io::concat_fast_io</code>。兩者皆會先估算目標長度再一次寫入，不會在串接過程中反覆重新配置記憶體：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 產生 std::basic_string<Char>（須先含入 <string>）：
auto fast_io::concat_std(Args &&...args);     // std::string
auto fast_io::wconcat_std(Args &&...args);    // std::wstring
auto fast_io::u8concat_std(Args &&...args);   // std::u8string
auto fast_io::u16concat_std(Args &&...args);  // std::u16string
auto fast_io::u32concat_std(Args &&...args);  // std::u32string
// 在結尾加上 '\n'：concatln_std, wconcatln_std, u8concatln_std, u16concatln_std, u32concatln_std

// 產生 fast_io::basic_string<Char>（須含入 <fast_io_dsal/string.h>）：
template <typename Char, typename... Args>
auto fast_io::basic_concat_fast_io(Args &&...args);
auto fast_io::concat_fast_io(Args &&...args); // 另有 w/u8/u16/u32 與 concatln_fast_io

// 編譯期格式字串前端（<fast_io_format/format.h>）：
template <basic_fixed_string Fmt, typename... Args>
auto fast_io::fmt::concat_std(Args &&...arguments);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>Char</code></td><td>字元型別</td><td><code>basic_concat_fast_io&lt;Char&gt;</code> 的目標碼元型別（<code>char</code>、<code>wchar_t</code>、<code>char8_t</code>、<code>char16_t</code>、<code>char32_t</code>）。</td><td>使用 <code>w</code>/<code>u8</code>/<code>u16</code>/<code>u32</code> 前綴別名時已自動固定。</td></tr>
      <tr><td><code>Fmt</code></td><td>編譯期格式字面量</td><td><code>fmt::concat_std&lt;Fmt&gt;</code> 採用 <code>{}</code> / <code>{:spec}</code> 語法（<code>fmt::concatf_std&lt;Fmt&gt;</code> 採用 <code>%</code> 語法）。</td><td>執行期陣列格式字串於編譯期已刪除禁止。</td></tr>
      <tr><td><code>args...</code> / <code>arguments...</code></td><td>可輸出引數</td><td>零個或多個數值、字串、檢視或 <code>mnp::*</code> 修飾器，字元寬度須與目標相符。</td><td>完整保留所有空格、Tab 與換行；<code>concatln_*</code> 會在結尾補上 <code>'\n'</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>完整串接完成的 <code>std::basic_string&lt;Char&gt;</code>（<code>*_std</code>）或 <code>fast_io::basic_string&lt;Char&gt;</code>（<code>*_fast_io</code>），亦可用於 <code>constexpr</code>。</div>
  <div class="throws"><strong>例外：</strong>記憶體配置失敗或內部格式化發生錯誤時拋出例外。</div>
</div>
</div>

<h2 id="to-conversion">3. 數值與文字轉換：<code>io::to&lt;T&gt;</code> 及寬字元/UTF 變體</h2>
<p><code>fast_io::io::to&lt;T&gt;(args...)</code> 會將引數依序格式化為字元序列，再立刻剖析成目標型別 <code>T</code>（不論執行期或 <code>constexpr</code> 編譯期求值皆可使用）：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename Char, typename T, typename... Args>
constexpr T fast_io::io::basic_to(Args &&...args);

template <typename T, typename... Args> constexpr T fast_io::io::to(Args &&...args);    // char
template <typename T, typename... Args> constexpr T fast_io::io::wto(Args &&...args);   // wchar_t
template <typename T, typename... Args> constexpr T fast_io::io::u8to(Args &&...args);  // char8_t
template <typename T, typename... Args> constexpr T fast_io::io::u16to(Args &&...args); // char16_t
template <typename T, typename... Args> constexpr T fast_io::io::u32to(Args &&...args); // char32_t
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>Char</code></td><td>中介字元型別</td><td><code>basic_to</code> 在格式化與剖析階段使用的中介字元寬度。</td><td><code>to</code>（<code>char</code>）、<code>wto</code>（<code>wchar_t</code>）、<code>u8to</code>（<code>char8_t</code>）、<code>u16to</code>、<code>u32to</code> 已固定寬度。</td></tr>
      <tr><td><code>T</code></td><td>目標型別</td><td>要建構並剖析出的型別（如 <code>int</code>、<code>std::uint64_t</code>、<code>double</code> 或讀取單一空白分隔字詞的 <code>std::string</code>）。</td><td><code>args...</code> 為空時預設建構回傳 <code>T{}</code>。</td></tr>
      <tr><td><code>args...</code></td><td>可輸出來源引數</td><td>由左至右格式化後送交 <code>T</code> 剖析的文字、數值或 <code>mnp::*</code> 修飾器。</td><td>可直接用於 <code>constexpr</code> 變數與 <code>static_assert</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>新建構的 <code>T</code> 型別值（標註 <code>[[nodiscard]]</code>）。</div>
  <div class="throws"><strong>例外：</strong>剖析失敗時拋出符合 <code>parse_code::end_of_file</code>、<code>invalid</code> 或 <code>overflow</code> 的 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="inplace-to">4. 原地重用緩衝區、避免迴圈配置堆積：<code>io::inplace_to</code></h2>
<p>在緊密迴圈中每次都建立新的 <code>std::string</code> 會不斷觸發堆積配置與釋放；使用 <code>fast_io::io::inplace_to(target, args...)</code> 可直接覆寫既有物件——預先保留容量的 <code>std::string</code> 會直接重用其內部緩衝區——亦可搭配 <code>mnp::hex_get(x)</code> 或 <code>mnp::whole_get(str)</code> 使用：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename Char, typename Target, typename... Args>
constexpr void fast_io::io::basic_inplace_to(Target &&target, Args &&...args);

template <typename Target, typename... Args> constexpr void fast_io::io::inplace_to(Target &&target, Args &&...args);
// 寬字元與 UTF 變體：winplace_to, u8inplace_to, u16inplace_to, u32inplace_to
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>Char</code></td><td>中介字元型別</td><td><code>basic_inplace_to</code> 使用的中介字元寬度。</td><td><code>inplace_to</code>（<code>char</code>）與 <code>w</code>/<code>u8</code>/<code>u16</code>/<code>u32</code> 前綴版本已自動選定。</td></tr>
      <tr><td><code>target</code></td><td>既有可變目標或掃描代理</td><td>既有物件（如預先保留過容量的 <code>std::string&amp;</code>、<code>int&amp;</code>）或輔助器（<code>mnp::hex_get(x)</code>、<code>mnp::whole_get(s)</code>）。</td><td>會取代 <code>target</code> 原有內容（而非附加），並重用 <code>std::string</code> 現有記憶體空間。</td></tr>
      <tr><td><code>args...</code></td><td>可輸出原始引數</td><td>格式化後寫入並剖析至 <code>target</code> 的數值與修飾器。</td><td>無空白字元寫入 <code>std::string</code> 時可直接單次寫入緩衝區，減少額外拷貝。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong><code>void</code>。</div>
  <div class="throws"><strong>例外：</strong>剖析失敗拋出 <code>fast_io::error</code>；若目標字串容量不足且擴容失敗則拋出配置例外。</div>
</div>
</div>

<h2 id="interactive-to">5. 線上字串與轉換沙盒</h2>
<p>試著在下方輸入帶有空白的文字並切換 <code>io::to&lt;std::string&gt;</code> 與 <code>concat_std</code>，直接觀察兩者的輸出差異與提醒警告：</p>
<div class="fio-widget" data-widget="playground" data-config='{"preset":"to-string"}'></div>

<h2 id="compiled-example">6. 已編譯驗證的字串與轉換綜合範例</h2>
<p>以下程式碼已透過 <code>g++ -std=c++26 -O2 -Wall -Wextra -I include -pthread</code> 編譯執行驗證：</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_strings_demo.cc">
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_dsal/string.h>
#include <fast_io_format/format.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

int main()
{
	// 1. concat_std vs io::to<std::string>
	std::string full_str = fast_io::concat_std("user=", "alice", " score=", 99, " ok=", mnp::boolalpha(true));
	std::string token_only = io::to<std::string>("user=", "alice", " score=", 99);
	io::println("concat_std=[", full_str, "]");
	io::println("to<string>=[", token_only, "]");

	// 2. DSAL concat_fast_io + constexpr io::to + 寬字元/UTF 變體
	fast_io::string fast_s = fast_io::concat_fast_io("id=", mnp::hex0x(42));
	constexpr auto compiled_num = io::to<std::uint_least64_t>("  42", mnp::left(0, 3, '0'));
	auto u8_num = io::u8to<std::uint_least32_t>(u8"2026");
	auto w_str = io::wto<std::wstring>(L"wide_token rest");
	auto u16_num = io::u16to<int>(u"-15");
	auto u32_num = io::u32to<unsigned>(U"900");
	io::println("concat_fast_io=[", fast_s, "] constexpr_to=", compiled_num,
				" u8to=", u8_num, " wto_len=", w_str.size(), " u16to=", u16_num, " u32to=", u32_num);

	// 3. inplace_to 原地重用同一個字串緩衝區
	std::string reuse;
	reuse.reserve(64);
	for (int i{1}; i <= 3; ++i)
	{
		io::inplace_to(reuse, "row_", i);
		io::println("reused=", reuse);
	}
	int hex_parsed{};
	io::inplace_to(mnp::hex_get(hex_parsed), mnp::hex(0x1f4));
	io::println("inplace_hex=", hex_parsed);

	// 4. fmt::concat_std
	auto formatted = fast_io::fmt::concat_std<"item={} hex={:#X}">("core", 255);
	io::println("fmt::concat_std=[", formatted, "]");
}
</script>
<script type="text/x-code" data-lang="text" data-title="實際輸出">
concat_std=[user=alice score=99 ok=true]
to<string>=[user=alice]
concat_fast_io=[id=0x2a] constexpr_to=42000 u8to=2026 wto_len=10 u16to=-15 u32to=900
reused=row_1
reused=row_2
reused=row_3
inplace_hex=500
fmt::concat_std=[item=core hex=0XFF]
</script>

<div class="callout note">
  <p class="callout-title">想了解底層原理？</p>
  <p>接下來可前往開始教學下一章：<a href="#/tut-files">開啟、讀寫與管理檔案</a> 與 <a href="#/tut-positioned">隨機讀寫與基準位置</a>。若想瞭解 <code>concat_std</code> 如何精確估算長度避免多次擴容、以及 <code>io::to</code> 如何在編譯期求值，請參閱 <a href="#/to-concat">To / Concat 零堆積測長與原地寫</a>。</p>
</div>
`
});
