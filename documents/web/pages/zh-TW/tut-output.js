FIO.page('zh-TW', 'tut-output', {
  title: '使用 io::print 輸出',
  lead: '掌握向標準輸出、標準錯誤、除錯通道、檔案與指定偏移位置寫入的方法：涵蓋 io::print、io::println、io::perr、debug_print、panic、標準串流控制碼以及編譯期 fast_io::fmt。',
  badges: [
    { text: '日常指南', kind: 'ok' },
    { text: '互動沙盒', kind: 'info' }
  ],
  html: String.raw`
<h2 id="print-println">1. 標準輸出：<code>io::print</code> 與 <code>io::println</code></h2>
<p><code>fast_io::io::print</code> 會由左至右直接將引數格式化至目標輸出，不配置暫存字串也不鎖定全域地區設定；<code>fast_io::io::println</code> 會在同一筆輸出結尾自動補上換行字元。你可以將顯式目標串流作為第一個參數，或省略它而輸出至預設標準輸出（<code>c_stdout()</code>）。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::io::print(Args &&...args);
void fast_io::io::println(Args &&...args);

void fast_io::io::print(OutStream &&out, Args &&...args);
void fast_io::io::println(OutStream &&out, Args &&...args);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>out</code></td><td>輸出串流 / 檔案</td><td>可選的首個參數：如 <code>obuf_file</code>、<code>native_file</code>、<code>obuffer_view</code>、<code>fast_io::out()</code>、<code>fast_io::c_stdout()</code>。</td><td>於宿主環境中省略時預設輸出至 <code>fast_io::c_stdout()</code>。</td></tr>
      <tr><td><code>args...</code></td><td>可輸出參數</td><td>零個或多個數值、字串、檢視或 <code>mnp::*</code> 修飾器，字元編碼型別須與 <code>out</code> 一致。</td><td>裸指標與單一 <code>char</code> 必須使用 <code>mnp::pointervw</code>、<code>mnp::os_c_str</code> 或 <code>mnp::chvw</code> 明確包裝。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>同步呼叫回傳 <code>void</code>（搭配 <code>mnp::async</code> 時回傳可等待任務物件）。</div>
  <div class="throws"><strong>例外：</strong>底層作業系統寫入失敗時拋出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="perr-panic">2. 錯誤輸出與致命終止：<code>io::perr</code>、<code>perrln</code>、<code>panic</code>、<code>panicln</code></h2>
<p>診斷與錯誤訊息應送往標準錯誤串流。<code>io::perr</code> 與 <code>io::perrln</code> 會直接寫入原生標準錯誤控制碼（或顯式指定的錯誤串流），即使標準輸出被重新導向或程式隨後立即中止，仍能看清楚紀錄。遇上無法復原的致命錯誤時，可呼叫 <code>io::panic</code> / <code>io::panicln</code> 印出訊息並立刻結束行程。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::io::perr(Args &&...args);
void fast_io::io::perrln(Args &&...args);
void fast_io::io::perr(OutStream &&out, Args &&...args);
void fast_io::io::perrln(OutStream &&out, Args &&...args);

[[noreturn]] void fast_io::io::panic(Args &&...args) noexcept;
[[noreturn]] void fast_io::io::panicln(Args &&...args) noexcept; // 至少需傳入 1 個參數
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>out</code></td><td>錯誤輸出串流</td><td><code>perr</code> / <code>perrln</code> 可選的首個顯式輸出串流。</td><td>省略時直接寫入原生標準錯誤（<code>fast_io::err()</code>）。</td></tr>
      <tr><td><code>args...</code></td><td>診斷訊息參數</td><td>要輸出的值或 <code>mnp::*</code> 修飾器。</td><td><code>panic()</code> 允許零個參數；<code>panicln(...)</code> 至少須有一個參數並在結尾加上 <code>'\n'</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong><code>perr</code>/<code>perrln</code> 回傳 <code>void</code>；<code>panic</code>/<code>panicln</code> 標記為 <code>[[noreturn]]</code>，永遠不會返回。</div>
  <div class="throws"><strong>例外：</strong><code>perr</code>/<code>perrln</code> 於寫入失敗時拋出 <code>fast_io::error</code>；<code>panic</code>/<code>panicln</code> 為 <code>noexcept</code>（寫出失敗會被忽略並直接終止）。</div>
</div>
</div>

<h2 id="debug-output">3. 除錯輸出與 <code>FAST_IO_DISABLE_DEBUG_PRINT</code></h2>
<p><code>io::debug_print</code>、<code>io::debug_println</code>、<code>io::debug_perr</code> 與 <code>io::debug_perrln</code> 會直接寫入作業系統原生除錯控制碼（繞過 C 標準輸出緩衝區，便於在崩潰前立刻看到追蹤訊息）。只要在 <code>#include &lt;fast_io.h&gt;</code> 前定義 <code>FAST_IO_DISABLE_DEBUG_PRINT</code>，即可於發行版本徹底移除這些除錯函式。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::io::debug_print(Args &&...args);
void fast_io::io::debug_println(Args &&...args);
void fast_io::io::debug_perr(Args &&...args);    // 至少 1 個參數
void fast_io::io::debug_perrln(Args &&...args);  // 至少 1 個參數
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>args...</code></td><td>除錯內容（或前置輸出串流）</td><td>可選的首個顯式輸出串流，接著是一個或多個待輸出的除錯變數或文字。</td><td><code>debug_perr</code>/<code>debug_perrln</code> 轉交給 <code>perr</code>/<code>perrln</code>，不允許空參數呼叫。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong><code>void</code>。定義 <code>FAST_IO_DISABLE_DEBUG_PRINT</code> 時相關宣告會從標頭檔中完全移除。</div>
  <div class="throws"><strong>例外：</strong>底層控制碼寫入失敗時拋出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="standard-streams">4. 標準串流工廠函式與字元寬度</h2>
<p>將下方標準串流函式作為第一個參數傳入，即可自由選擇「無緩衝直連作業系統控制碼」或「帶 C 緩衝的串流」，也可顯式切換 UTF-8 或寬字元輸出：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 直連系統原生控制碼（無緩衝）：
auto fast_io::out() noexcept;                     // char
auto fast_io::err() noexcept;                     // char
auto fast_io::u8out() noexcept;                   // char8_t
auto fast_io::u8err() noexcept;                   // char8_t
template <typename Char> auto fast_io::native_stdout() noexcept;

// C 標準串流觀察器（帶緩衝）：
auto fast_io::c_stdout() noexcept;                // char（io::println 預設目標）
auto fast_io::wc_stdout() noexcept;               // wchar_t
auto fast_io::u8c_stdout() noexcept;              // char8_t
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數 / 函式</th><th>字元型別</th><th>行為特性</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>Char</code>（<code>native_stdout&lt;Char&gt;()</code>）</td><td><code>char</code>、<code>wchar_t</code>、<code>char8_t</code>、<code>char16_t</code>、<code>char32_t</code></td><td>為直連系統主控台指定精確的字元碼元型別。</td><td>寬字元標準輸出請使用 <code>wc_stdout()</code> 或 <code>native_stdout&lt;wchar_t&gt;()</code>。</td></tr>
      <tr><td><code>fast_io::out()</code> / <code>err()</code></td><td><code>char</code></td><td>直連 POSIX fd 或 Win32/NT 控制碼，不經過 C 執行期緩衝層。</td><td>適合即時狀態訊息與需立即寫出的紀錄。</td></tr>
      <tr><td><code>fast_io::u8out()</code> / <code>u8err()</code></td><td><code>char8_t</code></td><td>專用於輸出 <code>u8"..."</code> 字面量與 <code>std::u8string</code> 的原生串流。</td><td>直接對應 UTF-8 字元型別，無須轉型指標。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>輕量級非持有串流觀察器，直接作為 <code>io::print</code> / <code>io::println</code> 的首個引數使用。</div>
  <div class="throws"><strong>例外：</strong>呼叫這些工廠函式本身皆為 <code>noexcept</code>。</div>
</div>
</div>

<h2 id="fmt-compile-time">5. 編譯期格式字串：<code>fast_io::fmt::print</code></h2>
<p>若偏好 <code>{}</code> 佔位符或 <code>%d</code> / <code>%s</code> 格式寫法，只要含入 <code>&lt;fast_io_format/format.h&gt;</code>，就能在尖括號樣板參數中使用編譯期驗證的格式化輸出：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <basic_fixed_string Fmt, typename... Args>
void fast_io::fmt::print(Args &&...arguments);
// 寬字元與 Unicode 變體：wprint<L"...">, u8print<u8"...">, u16print<u"...">, u32print<U"...">
// 百分號語法變體：printf<"..." >, wprintf, u8printf, u16printf, u32printf
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>Fmt</code></td><td>編譯期格式字面量</td><td>大括號語法（<code>"{} {:#x}\n"</code>、<code>"{:?}"</code>）或百分號語法（<code>"%s %04d\n"</code>）。</td><td>須直接在 <code>Fmt</code> 中寫入 <code>\n</code>；執行期格式引數（如 <code>fmt::print("{}", x)</code>）已被刪除無法編譯。</td></tr>
      <tr><td><code>arguments...</code></td><td>可選輸出串流 + 實參</td><td>可選的首個輸出串流（須符合 <code>Fmt</code> 字元寬度），接續待格式化的數值。</td><td>參數個數不相符或型別不可列印會在編譯期立即報錯。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong><code>void</code>。</div>
  <div class="throws"><strong>例外：</strong>僅於底層裝置寫入失敗時拋出 <code>fast_io::error</code>；格式語法錯誤全部在編譯期攔截。</div>
</div>
</div>

<h2 id="positioned-preview">6. 速覽：於指定位元組偏移寫入（<code>io::pprint</code> 與 <code>io::rprint</code>）</h2>
<p>如果想在檔案特定偏移覆寫補丁資料，或向定長記憶體區域（如 <code>oregion_view</code>）寫入而不影響循序讀寫游標，請使用 <code>io::pprint</code> 與 <code>io::rprint</code>：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::intfpos_t io::pprint(Dev &&dev, Pos pos, Args &&...args);
fast_io::intfpos_t io::pprint(Dev &&dev, Off off, Anchor anchor, Args &&...args);

std::size_t        io::rprint(Reg &&reg, RegPos pos, Args &&...args);
std::size_t        io::rprint(Reg &&reg, Off off, RegAnchor anchor, Args &&...args);
// 另有 io::pprintln(...) 與 io::rprintln(...) 自動補上 '\n'
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>dev</code> / <code>reg</code></td><td>檔案或記憶體區域</td><td>支援隨機定位的裝置（如 <code>native_file</code>）或有界記憶體區域（如 <code>oregion_view</code>）。</td><td>兩者都不會更動串流循序寫入游標。</td></tr>
      <tr><td><code>pos</code> / <code>off, anchor</code></td><td>定位座標</td><td>非負整數、<code>fast_io::fpos(off, anchor)</code>、<code>mnp::beg(n)</code>、<code>mnp::cur(n)</code>、<code>mnp::end(n)</code>（或 <code>off, fast_io::seek_beg/seek_cur/seek_end</code>）。</td><td><code>pprint</code> 的 <code>mnp::cur(n)</code> 相對目前串流游標定位但不會移動它；<code>rprint</code> 僅允許 <code>beg</code>/<code>end</code>，拒絕 <code>cur</code> 與正的 <code>end(+n)</code>。</td></tr>
      <tr><td><code>args...</code></td><td>可輸出參數</td><td>從目標位元組偏移開始依序寫入的數值或修飾器。</td><td><code>pprintln</code> / <code>rprintln</code> 會把結尾換行也計入回傳的結束偏移量。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>寫入完成後緊鄰尾端的絕對位元組偏移量。</div>
  <div class="throws"><strong>例外：</strong>執行期負數偏移或區域溢位時拋出 <code>fast_io::error</code>。詳見 <a href="#/tut-positioned">隨機讀寫與基準位置</a>。</div>
</div>
</div>

<h2 id="interactive-sandbox">7. 線上輸出互動沙盒</h2>
<p>在下方沙盒中切換 <code>obuf_file</code>、<code>native_file</code> 或 <code>oregion_view</code>，或修改引數與格式修飾器，即時觀察位元組格與產生的程式碼：</p>
<div class="fio-widget" data-widget="playground" data-config='{"preset":"stream-print"}'></div>

<h2 id="compiled-example">8. 已編譯驗證的完整輸出範例</h2>
<p>以下程式碼已透過 <code>g++ -std=c++26 -O2 -Wall -Wextra -I include -pthread</code> 編譯執行驗證：</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_output_demo.cc">
#include <array>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_format/format.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace fmt = fast_io::fmt;

int main()
{
	io::print("hello ");
	io::println("world ", 2026);
	io::println(fast_io::out(), "direct native stdout (out)");
	io::println(fast_io::u8out(), u8"utf8 stdout (u8out)");
	io::perr("warn: ");
	io::perrln("code=", 404);
	io::debug_println("debug trace line");

	// 編譯期格式字串
	fmt::print<"fmt:{} hex={:#x}\n">("ready", 255);
	fmt::printf<"printf:%s=%04d\n">("id", 7);

	// 隨機定位 (P) 與區域 (R) 輸出速覽
	fast_io::native_file tmp{fast_io::io_temp};
	io::print(tmp, "0123456789");
	auto end1 = io::pprint(tmp, mnp::cur(-4), "ABCD");
	io::print(tmp, "Z");
	std::string content;
	io::pscan(tmp, 0, mnp::whole_get(content));
	io::println("pprint end1=", end1, " file=", content);

	std::array<char, 16> regbuf{};
	regbuf.fill('.');
	fast_io::oregion_view reg{regbuf.data(), regbuf.size()};
	auto end2 = io::rprint(reg, mnp::end(-4), "TAIL");
	io::println("rprint end2=", end2, " region=", std::string_view{regbuf.data(), regbuf.size()});
}
</script>
<script type="text/x-code" data-lang="text" data-title="實際輸出（標準輸出 + 標準錯誤）">
hello world 2026
direct native stdout (out)
utf8 stdout (u8out)
warn: code=404
debug trace line
fmt:ready hex=0xff
printf:id=0007
pprint end1=10 file=012345ABCDZ
rprint end2=16 region=............TAIL
</script>

<div class="callout note">
  <p class="callout-title">想了解底層原理？</p>
  <p>下一篇建議繼續閱讀 <a href="#/tut-input">使用 io::scan 讀取輸入</a> 與 <a href="#/tut-format">格式修飾器 (mnp::*)</a>。若想了解緩衝路徑與零拷貝寫出在編譯器中的選擇機制，請參閱 <a href="#/print">Print 分派與散射格式化</a>。</p>
</div>
`
});
