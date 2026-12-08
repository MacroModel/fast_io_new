FIO.page('zh-TW', 'quickstart', {
  title: '快速上手：第一個程式',
  lead: '一步步寫出完整的 fast_io 程式：設定正確標頭檔順序、輸出至終端機、使用 io::scan 讀取輸入、透過 obuf_file / ibuf_file / io_temp 讀寫檔案，並妥善處理 fast_io::error 例外。',
  badges: [
    { text: '分步教學', kind: 'ok' },
    { text: '檔案與主控台', kind: 'info' }
  ],
  html: String.raw`
<h2 id="include-order">1. 先記住標頭檔含入順序</h2>
<p>在撰寫第一個 <code>main()</code> 之前，請先記住一條規則：凡是要搭配 <code>fast_io</code> 使用的標準函式庫標頭檔——特別是 <code>&lt;string&gt;</code> 與 <code>&lt;string_view&gt;</code>——都要寫在 <code>&lt;fast_io.h&gt;</code> <strong>前面</strong>。若需要使用帶緩衝的檔案型別 <code>obuf_file</code> 或 <code>ibuf_file</code>，請一併含入 <code>&lt;fast_io_device.h&gt;</code>。</p>
<script type="text/x-code" data-lang="cpp" data-title="建議的標頭檔含入順序">
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
</script>

<div class="callout warn">
  <p class="callout-title">務必將 &lt;string&gt; 放在 &lt;fast_io.h&gt; 前面</p>
  <p>若把 <code>&lt;fast_io.h&gt;</code> 放在 <code>&lt;string&gt;</code> 之前，編譯期還看不到 <code>std::string</code>，直接輸出或掃描 <code>std::string</code> 將無法通過編譯。將 <code>&lt;string&gt;</code> 放到最上方即可自動啟用完整支援。</p>
</div>

<h2 id="hello-io">2. 第一步：終端機與標準錯誤輸出（<code>io::print</code> / <code>io::println</code> / <code>io::perrln</code>）</h2>
<p>呼叫 <code>fast_io::io::println(...)</code> 即可將字串、整數、浮點數等任意組合寫入標準輸出並換行；診斷訊息則可使用 <code>fast_io::io::perrln(...)</code> 直接寫入標準錯誤。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::io::print(Args &&...args);
void fast_io::io::println(Args &&...args);
void fast_io::io::perrln(Args &&...args);

// 明確指定目標串流：將輸出串流或檔案物件作為第一個參數傳入
void fast_io::io::println(OutStream &&out, Args &&...args);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別</th><th>含義與有效值</th><th>預設行為與說明</th></tr></thead>
    <tbody>
      <tr><td><code>out</code></td><td>輸出串流 / 檔案</td><td>可選的首個參數，例如 <code>obuf_file</code>、<code>native_file</code>、<code>fast_io::out()</code> 或 <code>fast_io::err()</code>。</td><td>省略時，<code>print</code>/<code>println</code> 預設寫入標準輸出，<code>perrln</code> 寫入標準錯誤。</td></tr>
      <tr><td><code>args...</code></td><td>可輸出參數</td><td>零個或多個要列印的值（整數、浮點數、<code>std::string</code>、字串字面量或 <code>mnp::*</code> 修飾器）。</td><td>依由左至右順序處理；<code>println</code> 與 <code>perrln</code> 會在結尾自動加上一個 <code>'\n'</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong><code>void</code>。寫入 <code>obuf_file</code> 等緩衝串流時會走記憶體緩衝；寫入 <code>fast_io::out()</code> 或 <code>perrln</code> 則直接送出不經額外緩衝。</div>
  <div class="throws"><strong>例外：</strong>底層作業系統寫入或刷新失敗時拋出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="scan-input">3. 第二步：用 <code>io::scan</code> 讀取輸入</h2>
<p><code>fast_io::io::scan</code> 會從標準輸入（或明確傳入的輸入串流/檔案）依空白分隔剖析欄位並寫入變數。不需手寫容易出錯的 <code>%d</code>、<code>%lf</code> 格式字串，也不會靜默忽略讀取失敗。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::io::scan(Targets &&...targets);
void fast_io::io::scan(InStream &&in, Targets &&...targets);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別</th><th>含義與有效值</th><th>預設行為與說明</th></tr></thead>
    <tbody>
      <tr><td><code>in</code></td><td>輸入串流 / 檔案</td><td>可選的首個參數，如 <code>ibuf_file</code>、<code>ibuffer_view</code>、<code>fast_io::in()</code> 或 <code>fast_io::c_stdin()</code>。</td><td>省略時預設從標準輸入讀取。</td></tr>
      <tr><td><code>targets...</code></td><td>可變左值或掃描輔助器</td><td>接收結果的變數（如 <code>int</code>、<code>double</code>、<code>std::string</code>），或 <code>mnp::line_get(s)</code>、<code>mnp::hex_get(x)</code> 等修飾器。</td><td>讀取每個欄位前會自動跳過前導空白；<code>std::string</code> 遇到下一個空白字元便停止。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong><code>void</code>。剖析成功的結果直接存回傳入的各個變數。</div>
  <div class="throws"><strong>例外：</strong>遇到檔案結尾（<code>parse_code::end_of_file</code>）、格式錯誤（<code>parse_code::invalid</code>）或數值溢位（<code>parse_code::overflow</code>）時拋出 <code>fast_io::error</code>。</div>
</div>
</div>

<script type="text/x-code" data-lang="cpp" data-title="從標準輸入讀取資料（echo 'Bob 3' | ./app）">
#include <string>
#include <fast_io.h>

int main()
{
	using namespace fast_io::io;
	std::string name;
	int count{};
	scan(name, count);
	println("Hello, ", name, "! items=", count);
}
</script>
<script type="text/x-code" data-lang="text" data-title="實際輸出（stdin = 'Bob 3\n'）">
Hello, Bob! items=3
</script>

<h2 id="files-temp">4. 第三步：讀寫檔案（<code>obuf_file</code>、<code>ibuf_file</code>、<code>native_file</code>、<code>io_temp</code>）</h2>
<p>日常讀寫檔案建議使用帶緩衝的 <code>fast_io::obuf_file</code>（寫）與 <code>fast_io::ibuf_file</code>（讀）。若需要無緩衝原生控制碼或由作業系統管理、關閉即自動移除的匿名暫存檔，可使用 <code>fast_io::native_file</code> 搭配 <code>fast_io::io_temp</code>。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 常用檔案建構式（RAII：離開作用域時自動刷新緩衝區並關閉控制碼）：
fast_io::obuf_file out_file(filename, fast_io::open_mode om = fast_io::open_mode::out,
                            fast_io::perms pm = static_cast<fast_io::perms>(436));
fast_io::ibuf_file in_file(filename, fast_io::open_mode om = fast_io::open_mode::in,
                           fast_io::perms pm = static_cast<fast_io::perms>(436));
fast_io::native_file temp_file(fast_io::io_temp);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 取值</th><th>含義</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>filename</code></td><td>字串字面量、<code>std::string</code>、<code>u8string</code> 或 <code>mnp::os_c_str(ptr)</code></td><td>要開啟或建立的檔案路徑。</td><td>裸 <code>char const*</code> 指標變數需以 <code>mnp::os_c_str(ptr)</code> 明確包裝。</td></tr>
      <tr><td><code>om</code></td><td><code>fast_io::open_mode</code> 位元遮罩</td><td>可用 <code>|</code> 組合：<code>in</code>（讀）、<code>out</code>（寫）、<code>app</code>（附加）、<code>trunc</code>（清空原有內容）、<code>creat</code>（不存在時建立）、<code>excl</code>（已存在則失敗）、<code>text</code>。</td><td><code>obuf_file</code> 會自動加上 <code>out</code>，<code>ibuf_file</code> 會自動加上 <code>in</code>。</td></tr>
      <tr><td><code>pm</code></td><td><code>fast_io::perms</code></td><td>建立新檔案時的 POSIX 權限位元。</td><td>預設為 <code>0644</code>（十進位 <code>436</code>）。</td></tr>
      <tr><td><code>io_temp</code></td><td><code>fast_io::io_temp_t</code> 標籤</td><td>建立匿名且由作業系統託管的暫存檔案。</td><td>物件解構關閉時會自動清除，無須手動刪除路徑。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>持有控制碼所有權的 RAII 檔案物件；寫入型緩衝檔案在解構時會自動刷新尚未寫出之位元組。</div>
  <div class="throws"><strong>例外：</strong>檔案不存在、權限不足或開啟失敗時拋出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="error-handling">5. 第四步：使用 <code>try</code> / <code>catch (fast_io::error)</code> 處理錯誤</h2>
<p><code>fast_io</code> 統一以輕量級的 <code>fast_io::error</code> 例外回報所有執行期失敗。只要將開檔或讀取輸入放在 <code>try</code> / <code>catch</code> 區塊即可：</p>
<ol class="steps">
  <li><strong>直接列印系統錯誤訊息：</strong>將捕捉到的 <code>fast_io::error</code> 傳給 <code>io::perrln(e)</code>，即可輸出作業系統錯誤說明（例如 <code>No such file or directory</code>）。</li>
  <li><strong>辨別掃描失敗原因：</strong>透過 <code>e == fast_io::parse_code::end_of_file</code>、<code>fast_io::parse_code::invalid</code> 或 <code>fast_io::parse_code::overflow</code> 檢查檔案結尾或剖析失敗種類。</li>
  <li><strong>希望剖析記憶體文字時不拋出例外？</strong>請使用 <a href="#/tut-input"><code>io::parse_by_scan</code></a> 直接取得狀態碼。</li>
</ol>

<h2 id="walkthrough">6. 完整快速上手範例（已編譯執行驗證）</h2>
<p>以下程式整合了緩衝寫入、緩衝讀取、EOF 例外檢查、<code>io_temp</code> 匿名暫存檔與開檔失敗攔截，已透過 <code>g++ -std=c++26 -O2 -Wall -Wextra -I include -pthread</code> 實測通過：</p>
<script type="text/x-code" data-lang="cpp" data-title="quickstart_demo.cc">
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

int main()
{
	// 1. 寫入結構化文字到緩衝檔案（離開作用域時自動刷新並關閉）
	{
		fast_io::obuf_file out_file{"scores.txt", fast_io::open_mode::out | fast_io::open_mode::trunc};
		io::println(out_file, "Alice ", 98.5, " ", 7);
	}

	// 2. 使用 io::scan 從緩衝檔案讀回各欄位
	{
		fast_io::ibuf_file in_file{"scores.txt"};
		std::string name;
		double score{};
		int rank{};
		io::scan(in_file, name, score, rank);
		io::println("Loaded -> name=", name, " score=", score, " rank=", rank);

		// 超過檔案結尾繼續讀取會拋出符合 parse_code::end_of_file 的 fast_io::error
		try
		{
			int extra{};
			io::scan(in_file, extra);
		}
		catch (fast_io::error e)
		{
			io::println("EOF caught: ", mnp::boolalpha(e == fast_io::parse_code::end_of_file));
		}
	}

	// 3. 用 io_temp 建立系統託管的匿名暫存檔
	fast_io::native_file scratch{fast_io::io_temp};
	io::println(scratch, "session=", 2026);
	std::string dumped;
	io::pscan(scratch, 0, mnp::whole_get(dumped));
	io::print("io_temp read back: ", dumped);

	// 4. 捕捉開啟不存在檔案時的系統錯誤
	try
	{
		fast_io::ibuf_file missing{"missing_config.txt"};
	}
	catch (fast_io::error e)
	{
		io::perrln("Open failed: ", e);
	}
}
</script>
<script type="text/x-code" data-lang="text" data-title="實際輸出（標準輸出 + 標準錯誤）">
Loaded -> name=Alice score=98.5 rank=7
EOF caught: true
io_temp read back: session=2026
Open failed: No such file or directory
</script>

<div class="callout note">
  <p class="callout-title">想了解底層原理？</p>
  <p>接下來可依序閱讀開始教學的 <a href="#/tut-output">使用 io::print 輸出</a> 與 <a href="#/tut-input">使用 io::scan 讀取輸入</a>。想了解為何 <code>fast_io</code> 不使用虛函式基底類別，以及編譯器如何靜態選出最佳路徑，請前往 <a href="#/cdp-intro">概念導向實例化程式設計 (CDP)</a>。</p>
</div>
`
});
