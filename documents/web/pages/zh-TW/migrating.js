FIO.page('zh-TW', 'migrating', {
  title: '從 iostream / stdio / fmtlib 遷移',
  lead: '對照日常開發情境，從 std::cout/std::cin、printf/scanf/fopen 與 {fmt}/std::format 平順遷移至 io::println、io::scan、mnp::*、fast_io::concat_std 與編譯期 fast_io::fmt。',
  badges: [
    { text: '並排對照', kind: 'info' },
    { text: '無黏滯狀態旗標', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="cheatsheet">1. 常見寫法並排對照表</h2>
<p>無論原本習慣 C++ iostream、C <code>&lt;cstdio&gt;</code>，或是 <code>{fmt}</code> / <code>std::format</code>，幾乎所有日常 I/O 任務都能一對一換成更安全快速的 <code>fast_io</code> 寫法：</p>
<div class="table-wrap">
  <table>
    <thead><tr><th>常見任務</th><th>傳統寫法（iostream / stdio / fmt）</th><th>fast_io 建議寫法</th></tr></thead>
    <tbody>
      <tr><td>列印一行到標準輸出</td><td><code>std::cout &lt;&lt; x &lt;&lt; '\n';</code><br><code>printf("%d\n", x);</code><br><code>fmt::println("{}", x);</code></td><td><code>io::println(x);</code><br>或 <code>fmt::print&lt;"{}\n"&gt;(x);</code></td></tr>
      <tr><td>輸出到標準錯誤</td><td><code>std::cerr &lt;&lt; msg &lt;&lt; '\n';</code><br><code>fprintf(stderr, "%s\n", msg);</code></td><td><code>io::perrln(msg);</code></td></tr>
      <tr><td>十六進位與小數精度</td><td><code>std::cout &lt;&lt; std::hex &lt;&lt; n;</code>（狀態黏滯）<br><code>printf("0x%x %.2f", n, d);</code></td><td><code>io::print(mnp::hex0x(n), " ", mnp::fixed(d, 2));</code><br>或 <code>fmt::printf&lt;"0x%x %.2f"&gt;(n, d);</code></td></tr>
      <tr><td>串接產生 <code>std::string</code></td><td><code>std::ostringstream</code> / <code>fmt::format</code> / <code>std::format</code></td><td><code>fast_io::concat_std(a, b, c)</code><br>或 <code>fmt::concat_std&lt;"{}-{}"&gt;(a, b)</code></td></tr>
      <tr><td>讀取欄位與整行</td><td><code>std::cin &gt;&gt; a &gt;&gt; s;</code> / <code>std::getline(in, line);</code><br><code>scanf("%d %s", &amp;a, buf);</code></td><td><code>io::scan(a, s);</code><br><code>io::scan(in, mnp::line_get(line));</code></td></tr>
      <tr><td>開啟檔案（RAII 自動關閉）</td><td><code>std::ofstream f("a.txt");</code><br><code>FILE *f = fopen("a.txt", "wb");</code></td><td><code>fast_io::obuf_file f("a.txt");</code><br><code>fast_io::ibuf_file f("a.txt");</code></td></tr>
    </tbody>
  </table>
</div>

<h2 id="from-iostream">2. 從 <code>std::cout</code> / <code>std::cin</code> / <code>std::fstream</code> 遷移</h2>
<p>改用 <code>fast_io</code> 可免除全域地區設定鎖、會殘留影響後續輸出的黏滯旗標，以及 <code>std::endl</code> 造成的非必要緩衝刷新：</p>
<div class="grid-2">
  <div class="card">
    <h4>遷移前：iostream</h4>
<script type="text/x-code" data-lang="cpp">
#include <fstream>
#include <iomanip>
#include <iostream>
#include <string>

int main()
{
	std::cout << std::hex << 42 << " ";
	std::cout << 10 << std::endl; // 仍是十六進位，且強迫刷新！
	std::ofstream fout("log.txt", std::ios::app);
	fout << std::fixed << std::setprecision(2) << 3.14159 << '\n';
}
</script>
  </div>
  <div class="card">
    <h4>遷移後：fast_io</h4>
<script type="text/x-code" data-lang="cpp">
#include <string>
#include <fast_io.h>
#include <fast_io_device.h>

int main()
{
	using namespace fast_io::io;
	namespace mnp = fast_io::mnp;
	print(mnp::hex(42), " ");
	println(10); // 自動恢復十進位，不會額外強迫刷新
	fast_io::obuf_file fout("log.txt", fast_io::open_mode::app);
	println(fout, mnp::fixed(3.14159, 2));
}
</script>
  </div>
</div>

<h2 id="from-stdio">3. 從 <code>printf</code> / <code>scanf</code> / <code>fopen</code> 遷移</h2>
<p>在傳統 C stdio 中，一旦 <code>%d</code> 與 <code>std::size_t</code> 不相符便會產生未定義行為，漏寫 <code>fclose</code> 更會造成控制碼洩漏；在 <code>fast_io</code> 中，型別會在編譯期檢查，檔案離開作用域即透過 RAII 自動刷新並關閉：</p>
<ul>
  <li><strong>杜絕格式符與型別錯配：</strong>直接將 <code>int</code>、<code>std::uint64_t</code>、<code>double</code> 或 <code>std::string_view</code> 傳給 <code>io::println</code> 或 <code>io::scan</code>。</li>
  <li><strong>明確區分文字指標與記憶體位址：</strong>裸 <code>char const*</code> 指標變數必須用 <code>mnp::os_c_str(ptr)</code> 表明當成 C 字串輸出，或用 <code>mnp::pointervw(ptr)</code> 表明印出位址。</li>
  <li><strong>型別安全的開檔旗標：</strong>以 <code>fast_io::open_mode::in</code>、<code>out | trunc</code>、<code>app</code> 與 <code>in | out</code> 取代易混淆的 <code>"rb"</code>、<code>"wb"</code>、<code>"ab"</code> 與 <code>"r+"</code>。</li>
</ul>

<div class="callout tip">
  <p class="callout-title">請使用 fast_io::concat_std 取代舊版 fast_io::concat</p>
  <p>舊範例中的 <code>fast_io::concat(...)</code> 已經棄用。串接 <code>std::string</code> 請改用 <code>fast_io::concat_std(...)</code>，串接 <code>fast_io::string</code> 則使用 <code>fast_io::concat_fast_io(...)</code>。並請記得把 <code>&lt;string&gt;</code> 放在 <code>&lt;fast_io.h&gt;</code> 前面。</p>
</div>

<h2 id="from-fmt">4. 從 <code>{fmt}</code> / <code>std::format</code> 遷移（搭配 <code>&lt;fast_io_format/format.h&gt;</code>）</h2>
<p>多數情況下直接把數值與 <code>mnp::*</code> 傳入 <code>io::println</code> 或 <code>fast_io::concat_std</code> 最簡潔；但若你偏好 <code>{}</code> 或 <code>%</code> 版面配置語法，只要含入 <code>&lt;fast_io_format/format.h&gt;</code> 即可啟用編譯期 <code>fast_io::fmt</code> 前端：</p>
<ul>
  <li><strong>大括號語法：</strong><code>fast_io::fmt::print&lt;"{}:{:#x}\n"&gt;(host, code)</code> 與 <code>fast_io::fmt::concat_std&lt;"{}-{}"&gt;(a, b)</code>。</li>
  <li><strong>型別安全百分號語法：</strong><code>fast_io::fmt::printf&lt;"%s:%04d\n"&gt;(name, id)</code> 於編譯期驗證每個轉換規格，完全避開 C 可變參數風險。</li>
  <li><strong>僅接受編譯期格式字面量：</strong>格式字串須寫在樣板角括號 <code>&lt;...&gt;</code> 內；若像 <code>fmt::print("{}", x)</code> 當作執行期函式參數傳遞，編譯器會直接拒絕編譯。</li>
</ul>

<h2 id="api-migration">5. 核心替換函式與參數說明</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 型別化輸出、掃描與字串串接（<string> + <fast_io.h>）：
void        fast_io::io::println(Args &&...args);
void        fast_io::io::scan(Targets &&...targets);
std::string fast_io::concat_std(Args &&...args);

// 可選編譯期格式字串前端（<fast_io_format/format.h>）：
template <basic_fixed_string Fmt, typename... Args>
void        fast_io::fmt::print(Args &&...args);

template <basic_fixed_string Fmt, typename... Args>
void        fast_io::fmt::printf(Args &&...args);

template <basic_fixed_string Fmt, typename... Args>
std::string fast_io::fmt::concat_std(Args &&...args);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>Fmt</code></td><td>編譯期格式樣板參數</td><td>寫在 <code>&lt;...&gt;</code> 內的格式字串字面量：<code>fmt::print</code> / <code>fmt::concat_std</code> 用 <code>{}</code>/<code>{:#x}</code>/<code>{:d}</code>，<code>fmt::printf</code> 用 <code>%s</code>/<code>%d</code>/<code>%#X</code>。</td><td>於編譯期靜態剖析與檢查；傳入執行期函式引數將無法編譯。</td></tr>
      <tr><td><code>args...</code></td><td>輸出 / 格式化引數</td><td>可選的首個輸出串流（字元寬度須匹配），以及後續待輸出數值或 <code>mnp::*</code> 修飾器。</td><td><code>io::println</code> 自動補上 <code>'\n'</code>；<code>fmt::print</code>/<code>printf</code> 需自行在 <code>Fmt</code> 中寫入 <code>\n</code>。</td></tr>
      <tr><td><code>targets...</code></td><td>可變掃描目標</td><td>可選的首個輸入串流（如 <code>ibuf_file</code>、<code>ibuffer_view</code>）與接收結果之變數或 <code>mnp::line_get(s)</code> 等輔助器。</td><td>遇 EOF 或語法錯誤時拋出 <code>fast_io::error</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong><code>print</code>/<code>println</code>/<code>printf</code>/<code>scan</code> 回傳 <code>void</code>；<code>fast_io::concat_std</code> 與 <code>fast_io::fmt::concat_std</code> 回傳完整 <code>std::string</code>。</div>
  <div class="throws"><strong>例外：</strong>作業系統 I/O 失敗或 <code>io::scan</code> 剖析失敗時拋出 <code>fast_io::error</code>；字串擴容失敗時拋出配置例外。</div>
</div>
</div>

<h2 id="compiled-migration">6. 已編譯驗證的對照遷移範例</h2>
<p>下方範例同時整合 <code>io::println</code>、<code>mnp::*</code>、<code>fast_io::concat_std</code>、編譯期 <code>fmt::print</code>、<code>fmt::printf</code>、<code>fmt::concat_std</code> 與 <code>io::scan</code>，已透過 <code>g++ -std=c++26 -O2 -Wall -Wextra -I include -pthread</code> 實測驗證：</p>
<script type="text/x-code" data-lang="cpp" data-title="migrating_demo.cc">
#include <array>
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_dsal/string.h>
#include <fast_io_format/format.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace fmt = fast_io::fmt;

int main()
{
	int port{8080};
	double ratio{0.875};
	std::string host{"localhost"};

	io::println("connect ", host, ":", port, " ratio=", mnp::fixed(ratio, 2), " flags=", mnp::hex0x(0x2a));
	auto s1 = fast_io::concat_std(host, ":", port, " flags=", mnp::hex0xupper(0x2a));
	io::println("concat_std: ", s1);

	fmt::print<"fmt::print -> {}:{:d} hex={:#x}\n">(host, port, 42);
	fmt::printf<"fmt::printf -> %s:%d hex=%#X\n">(host, port, 42);
	auto s2 = fmt::concat_std<"{}:{}">("127.0.0.1", port);
	io::println("fmt::concat_std: ", s2);

	std::string_view input_sv{"  1024 3.25 ready"};
	fast_io::ibuffer_view ibv{input_sv};
	int a{};
	double b{};
	std::string status;
	io::scan(ibv, a, b, status);
	io::println("scanned: a=", a, " b=", b, " status=", status);
}
</script>
<script type="text/x-code" data-lang="text" data-title="實際輸出">
connect localhost:8080 ratio=0.88 flags=0x2a
concat_std: localhost:8080 flags=0X2A
fmt::print -> localhost:8080 hex=0x2a
fmt::printf -> localhost:8080 hex=0X2A
fmt::concat_std: 127.0.0.1:8080
scanned: a=1024 b=3.25 status=ready
</script>

<div class="callout note">
  <p class="callout-title">想了解底層原理？</p>
  <p>接下來可閱讀 <a href="#/tut-output">使用 io::print 輸出</a> 與 <a href="#/tut-format">格式修飾器 (mnp::*)</a>；若想了解編譯期格式字串如何降級為零額外負擔的輸出呼叫，或與既有 <code>FILE*</code> / <code>std::streambuf</code> 互通，請見 <a href="#/print">Print 分派與格式降級</a> 與 <a href="#/legacy">與 FILE* / iostream 互通</a>。</p>
</div>
`
});
