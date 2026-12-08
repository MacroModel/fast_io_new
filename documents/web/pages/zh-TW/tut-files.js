FIO.page('zh-TW', 'tut-files', {
  title: '開啟、讀寫與管理檔案',
  lead: '使用 obuf_file、ibuf_file、iobuf_file 與 native_file 開啟帶緩衝或直通系統控制碼的檔案，組合 fast_io::open_mode 開啟旗標，建立結束後自動清理的 fast_io::io_temp 暫存檔，管理檔案大小與權限，並透過 at() 安全遍歷目錄。',
  badges: [
    { text: '日常指南', kind: 'ok' },
    { text: '檔案與目錄管理', kind: 'info' }
  ],
  html: String.raw`
<h2 id="opening-files">1. 選擇合適的檔案控制碼型別</h2>
<p><code>fast_io</code> 將具備記憶體緩衝的串流包裝器與無緩衝的原生系統檔案控制碼清楚區隔。日常開發請引入 <code>&lt;fast_io.h&gt;</code> 與 <code>&lt;fast_io_device.h&gt;</code>（若程式用到標準字串，務必將 <code>&lt;string&gt;</code> 與 <code>&lt;string_view&gt;</code> 放在 <code>&lt;fast_io.h&gt;</code> 之前），再依讀寫需求挑選對應的檔案型別：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>型別</th><th>緩衝機制</th><th>適用情境</th><th>游標與所有權管理</th></tr></thead>
  <tbody>
    <tr><td><code>fast_io::obuf_file</code></td><td>帶輸出緩衝（使用者態記憶體區塊）</td><td>循序寫入日誌、產生報表、大量格式化輸出</td><td>獨佔底層系統控制碼；在緩衝區寫滿、呼叫 <code>.close()</code> 或離開作用域解構時自動刷寫落盤。</td></tr>
    <tr><td><code>fast_io::ibuf_file</code></td><td>帶輸入緩衝（使用者態預讀區塊）</td><td>逐行剖析、<code>io::scan</code> 分詞讀取、大型檔案循序掃描</td><td>獨佔底層系統控制碼；批次預讀資料至記憶體以大幅降低系統呼叫次數。</td></tr>
    <tr><td><code>fast_io::iobuf_file</code></td><td>同時具備輸入與輸出緩衝</td><td>暫存工作檔（如 <code>io_temp</code>）及循序讀寫工作流程</td><td>從寫入階段切換為讀取階段前，請先刷出輸出緩衝並將內層 <code>.handle</code> 倒回起點。</td></tr>
    <tr><td><code>fast_io::native_file</code></td><td>無緩衝（直通系統呼叫）</td><td>隨機位移讀寫（<code>pprint</code> / <code>pscan</code>）、受限檔案視窗或極低延遲寫入</td><td>直接持有 POSIX fd 或 Win32/NT 原生控制碼，沒有任何中間緩衝層。</td></tr>
  </tbody>
</table>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
// 依路徑開啟（預設模式：ibuf_file -> open_mode::in，obuf_file -> open_mode::out）
fast_io::obuf_file out(Path const &path, fast_io::open_mode om = fast_io::open_mode::out,
                       fast_io::perms pm = static_cast<fast_io::perms>(436));
fast_io::ibuf_file in(Path const &path, fast_io::open_mode om = fast_io::open_mode::in,
                      fast_io::perms pm = static_cast<fast_io::perms>(436));
fast_io::native_file raw(Path const &path, fast_io::open_mode om,
                         fast_io::perms pm = static_cast<fast_io::perms>(436));

// 基於目錄控制碼的相對開啟與自動暫存檔
fast_io::obuf_file at_out(fast_io::at(dir), Path const &rel, fast_io::open_mode om = fast_io::open_mode::out,
                          fast_io::perms pm = static_cast<fast_io::perms>(436));
fast_io::iobuf_file tmp(fast_io::io_temp);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>path</code> / <code>rel</code></td><td>路徑字串 / 檢視</td><td>檔案系統路徑（支援 <code>char const *</code>、<code>std::string_view</code>、<code>u8</code>/<code>u16</code>/<code>u32</code> 字串或 <code>mnp::os_c_str</code>）。</td><td>傳入 <code>fast_io::at(dir)</code> 後，<code>rel</code> 會透過系統 <code>*at</code> 呼叫相對於該已開啟目錄解析。</td></tr>
      <tr><td><code>om</code></td><td><code>fast_io::open_mode</code></td><td>以位元 OR <code>|</code> 組合的開啟旗標遮罩（如 <code>in</code>、<code>out</code>、<code>app</code>、<code>trunc</code>、<code>excl</code>、<code>creat</code>）。</td><td><code>obuf_file</code> 預設為 <code>out</code>；<code>ibuf_file</code> 預設為 <code>in</code>；<code>native_file</code> 請依讀寫需求明確傳入。</td></tr>
      <tr><td><code>pm</code></td><td><code>fast_io::perms</code></td><td>建立新檔案時套用的 POSIX 權限遮罩（例如 <code>perms::owner_read | perms::owner_write</code>）。</td><td>預設值 <code>436</code>（八進位 <code>0664</code>）會在核心中依目前行程的 <code>umask</code> 遮罩過濾。</td></tr>
      <tr><td><code>fast_io::at(dir)</code></td><td>目錄錨點物件</td><td>包裝已開啟的 <code>fast_io::dir_file</code>（亦可傳入 <code>fast_io::at_fdcwd()</code> 代表目前工作目錄）。</td><td>避免手動串接路徑字串引起的目錄遍歷與競態問題。</td></tr>
      <tr><td><code>fast_io::io_temp</code></td><td>暫存檔標籤</td><td>向作業系統申請匿名暫存檔，關閉或解構時自動從檔案系統清除。</td><td>適用於 <code>native_file</code>、<code>iobuf_file</code>、<code>obuf_file</code> 與 <code>c_file</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>建構持有所有權的 RAII 檔案物件；若需提前捕捉關閉時的刷盤錯誤，請明確呼叫 <code>.close()</code>，否則解構時會自動關閉。</div>
  <div class="throws"><strong>例外：</strong>作業系統開檔失敗時拋出 <code>fast_io::error</code>（例如檔案不存在，或在 <code>open_mode::excl</code> 下因檔案已存在而拋出 <code>File exists</code>）。</div>
</div>
</div>

<h2 id="open-mode-flags">2. 組合使用 <code>fast_io::open_mode</code> 開啟旗標</h2>
<p><code>fast_io::open_mode</code> 在 POSIX 與 Windows 上提供一致的位元遮罩組合。所有原生檔案預設皆以二進位模式開啟（因此列舉型別中沒有獨立的 <code>binary</code> 旗標；僅當底層支援文字換行轉換且確實有此需求時才傳入 <code>open_mode::text</code>）。</p>
<div class="table-wrap">
<table>
  <thead><tr><th>旗標名稱</th><th>語義說明</th><th>常見搭配與執行期行為</th></tr></thead>
  <tbody>
    <tr><td><code>open_mode::in</code></td><td>以唯讀方式開啟</td><td><code>ibuf_file</code> 的預設模式；與 <code>out</code> 搭配可在不清空內容的前提下同時讀寫。</td></tr>
    <tr><td><code>open_mode::out</code></td><td>以可寫方式開啟</td><td>寫入模式下若檔案不存在會自動建立；常搭配 <code>trunc</code> 以覆寫舊資料。</td></tr>
    <tr><td><code>open_mode::app</code></td><td>附加寫入模式</td><td>每次寫入前定位至檔案結尾，確保多段日誌附加不會覆蓋既有內容。</td></tr>
    <tr><td><code>open_mode::trunc</code></td><td>截斷清空現有內容</td><td>搭配 <code>out</code> 開啟既有檔案時立即將長度截為 0 位元組。</td></tr>
    <tr><td><code>open_mode::excl</code> / <code>noreplace</code></td><td>若檔案已存在則失敗</td><td>與 <code>out</code>（及/或 <code>creat</code>）組合用於原子建立鎖檔或獨佔輸出；發生衝突時拋出 <code>File exists</code>。</td></tr>
    <tr><td><code>open_mode::creat</code></td><td>不存在時建立檔案</td><td>於自訂旗標組合中明確請求 POSIX <code>O_CREAT</code> 語義。</td></tr>
    <tr><td><code>open_mode::directory</code></td><td>僅允許開啟目錄</td><td>當目標路徑不是目錄時立即失敗（<code>dir_file</code> 內部已自動包含此語義）。</td></tr>
    <tr><td><code>open_mode::direct</code> / <code>sync</code> / <code>dsync</code></td><td>快取旁路與落盤保證</td><td>分別請求直通磁碟 I/O（<code>O_DIRECT</code>）或同步資料/中繼資料落盤（<code>O_SYNC</code> / <code>O_DSYNC</code>）。</td></tr>
    <tr><td><code>open_mode::follow</code> / <code>inherit</code></td><td>符號連結與子行程繼承</td><td><code>follow</code> 允許跟隨符號連結；<code>inherit</code> 允許子行程繼承檔案描述符。</td></tr>
    <tr><td><code>open_mode::temporary</code> / <code>text</code></td><td>暫存檔或文字模式</td><td><code>temporary</code> 請求系統級匿名暫存檔；<code>text</code> 於支援文字模式的層級停用預設二進位行為。</td></tr>
  </tbody>
</table>
</div>

<h2 id="size-truncate-temp">3. 查詢檔案大小、截斷調整與 <code>io_temp</code> 暫存檔</h2>
<p>無須重新傳入路徑開檔，直接透過已開啟的檔案控制碼即可讀取檔案長度、完整狀態與權限位元，或使用 <code>fast_io::truncate</code> 調整位元組大小。搭配 <code>fast_io::io_temp</code> 時，即使途中拋出例外，作業系統亦會安全清理工作暫存檔。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto sz = fast_io::file_size(nf);
auto st = fast_io::status(nf);           // 包含 st.size、st.perm 等中繼資料欄位
fast_io::truncate(nf, new_size);         // 將檔案縮小或延伸至精確的 new_size 位元組
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>nf</code></td><td>已開啟檔案控制碼或觀察器</td><td>如 <code>native_file</code> 或 <code>posix_io_observer</code> 等可查詢控制碼。</td><td>若剛寫入帶緩衝的 <code>obuf_file</code>，請先刷寫或關閉再查詢大小。</td></tr>
      <tr><td><code>new_size</code></td><td>無符號位元組長度</td><td>目標檔案的新位元組大小（例如 <code>9</code> 或 <code>4096</code>）。</td><td>小於原長時截斷尾部資料；大於原長時以零位元組補齊延伸。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong><code>file_size</code> 回傳檔案目前位元組數；<code>status</code> 回傳含 <code>st.size</code>、<code>st.perm</code> 的狀態結構；<code>truncate</code> 回傳 <code>void</code>。</div>
  <div class="throws"><strong>例外：</strong>作業系統查詢中繼資料或調整長度失敗時拋出 <code>fast_io::error</code>。</div>
</div>
</div>

<div class="callout tip">
  <p class="callout-title">提示：帶緩衝寫入後切換讀取或查詢大小</p>
  <p>寫入 <code>obuf_file</code> 或 <code>iobuf_file</code> 的內容在緩衝區未滿前會留在使用者態記憶體緩衝中。當使用 <code>iobuf_file(fast_io::io_temp)</code> 先寫後讀時，務必先呼叫 <code>fast_io::operations::output_stream_buffer_flush(tmp)</code> 將緩衝寫入底層控制碼，再將 <code>tmp.handle</code> 倒回檔案起點，接著才呼叫 <code>io::scan</code>。</p>
</div>

<h2 id="directories-at">4. 安全目錄操作與遍歷 (<code>dir_file</code> 與 <code>at()</code>)</h2>
<p>先以 <code>fast_io::dir_file</code> 開啟目標目錄，再將 <code>fast_io::at(df)</code> 傳給 <code>native_mkdirat</code>、<code>native_fchmodat</code>、<code>native_fstatat</code> 與 <code>native_unlinkat</code>，即可避免手動串接路徑字串的風險。遍歷目錄項目時可使用單層的 <code>current(at(df))</code> 或遞迴走訪子目錄的 <code>recursive(at(df))</code>。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::dir_file df(dir_path);

fast_io::native_mkdirat(dir_at, name);
fast_io::native_fchmodat(dir_at, name, new_perms);
auto fst = fast_io::native_fstatat(dir_at, name);
fast_io::native_unlinkat(dir_at, name, flags); // 刪檔案省略 flags；刪空目錄傳 posix_at_flags::removedir

for (auto const &ent : current(fast_io::at(df))) { /* is_dot(ent), type(ent), u8filename(ent) */ }
for (auto const &ent : recursive(fast_io::at(df))) { /* 自動走訪所有巢狀子目錄 */ }
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>dir_path</code></td><td>目錄路徑</td><td>供 <code>dir_file</code> 開啟的既有目錄路徑。</td><td>亦可透過 <code>dir_file sub(at(df), "sub")</code> 開啟下層子目錄控制碼。</td></tr>
      <tr><td><code>dir_at</code></td><td>目錄錨點包裝</td><td><code>fast_io::at(df)</code>，或傳入 <code>fast_io::at_fdcwd()</code> 代表目前工作目錄。</td><td>所有 <code>*at</code> 函式的相對路徑皆以該目錄控制碼為起點解析。</td></tr>
      <tr><td><code>name</code></td><td>相對項目名稱</td><td>相對於 <code>dir_at</code> 的子檔案、目錄名稱或相對路徑。</td><td>列印目錄項目的 UTF-8 檔名時請搭配 <code>mnp::code_cvt(u8filename(ent))</code>。</td></tr>
      <tr><td><code>new_perms</code></td><td><code>fast_io::perms</code></td><td>權限遮罩，例如 <code>perms::owner_read | perms::owner_write | perms::group_read</code>。</td><td>就地更新權限，不受上層目錄改名影響。</td></tr>
      <tr><td><code>flags</code></td><td><code>fast_io::posix_at_flags</code></td><td><code>native_unlinkat</code> 的選用旗標；移除空目錄時請傳入 <code>fast_io::posix_at_flags::removedir</code>。</td><td>刪除一般檔案或符號連結時省略此參數即可。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong><code>native_fstatat</code> 回傳狀態物件（含 <code>fst.perm</code>、<code>fst.size</code>）；<code>current</code> / <code>recursive</code> 回傳可迭代的目錄項目範圍，可透過 <code>is_dot(ent)</code> 略過 <code>.</code>/<code>..</code>、以 <code>type(ent)</code> 比對 <code>file_type::directory</code>，並用 <code>u8filename(ent)</code> 取得 UTF-8 檔名檢視。</div>
  <div class="throws"><strong>例外：</strong>建立、更改權限、查詢狀態、開啟或刪除目錄項目失敗時拋出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="compiled-example">5. 完整可執行範例</h2>
<p>以下程式已透過 <code>g++ -std=c++26 -O2 -I include -pthread</code> 編譯並實際執行驗證：</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_files_demo.cc">
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace ops = fast_io::operations;

int main()
{
	// 1. Write & append with obuf_file, then read back with ibuf_file
	{
		fast_io::obuf_file out("notes.txt", fast_io::open_mode::out | fast_io::open_mode::trunc);
		io::println(out, "alpha ", 100);
		io::println(out, "beta ", 200);
	}
	{
		fast_io::obuf_file app("notes.txt", fast_io::open_mode::app);
		io::println(app, "gamma ", 300);
	}
	{
		fast_io::ibuf_file in("notes.txt");
		std::string k1, k2, k3;
		int v1{}, v2{}, v3{};
		io::scan(in, k1, v1, k2, v2, k3, v3);
		io::println("read_back: ", k1, "=", v1, " ", k2, "=", v2, " ", k3, "=", v3);
	}

	// 2. Exclusive create fails when file already exists
	bool excl_failed{};
	try
	{
		fast_io::native_file dup("notes.txt", fast_io::open_mode::out | fast_io::open_mode::excl);
	}
	catch (fast_io::error const &e)
	{
		excl_failed = true;
		io::println("excl_error: ", e);
	}

	// 3. Size, truncate, status, permissions
	{
		fast_io::native_file nf("notes.txt", fast_io::open_mode::in | fast_io::open_mode::out);
		auto sz0 = fast_io::file_size(nf);
		fast_io::truncate(nf, 9);
		auto st = fast_io::status(nf);
		io::println("size_before=", sz0, " size_after=", st.size, " perm=", st.perm);
	}

	// 4. Temporary file via fast_io::io_temp (automatically deleted on close)
	{
		fast_io::iobuf_file tmp(fast_io::io_temp);
		io::println(tmp, "temp-record ", 42);
		ops::output_stream_buffer_flush(tmp);
		ops::io_stream_rewind_bytes(tmp.handle);
		std::string tag;
		int id{};
		io::scan(tmp, tag, id);
		io::println("io_temp: ", tag, " -> ", id);
	}

	// 5. Directories, at(), permissions, and traversal
	fast_io::native_mkdirat(fast_io::at_fdcwd(), "sub_dir");
	{
		fast_io::dir_file df("sub_dir");
		{
			fast_io::obuf_file f1(at(df), "a.txt", fast_io::open_mode::out);
			io::println(f1, "hello");
			fast_io::native_mkdirat(at(df), "nested");
			fast_io::obuf_file f2(at(df), "nested/b.log", fast_io::open_mode::out);
			io::println(f2, "world");
		}
		fast_io::native_fchmodat(at(df), "a.txt",
			fast_io::perms::owner_read | fast_io::perms::owner_write | fast_io::perms::group_read);
		auto fst = fast_io::native_fstatat(at(df), "a.txt");
		io::println("a.txt perm=", fst.perm, " size=", fst.size);

		for (auto const &ent : current(at(df)))
		{
			if (is_dot(ent))
			{
				continue;
			}
			io::println("current: ", type(ent) == fast_io::file_type::directory ? "[D] " : "[F] ",
				mnp::code_cvt(u8filename(ent)));
		}
		for (auto const &ent : recursive(at(df)))
		{
			io::println("recursive: ", type(ent) == fast_io::file_type::directory ? "[D] " : "[F] ",
				mnp::code_cvt(u8filename(ent)));
		}
		fast_io::native_unlinkat(at(df), "nested/b.log");
		fast_io::native_unlinkat(at(df), "nested", fast_io::posix_at_flags::removedir);
		fast_io::native_unlinkat(at(df), "a.txt");
	}
	fast_io::native_unlinkat(fast_io::at_fdcwd(), "sub_dir", fast_io::posix_at_flags::removedir);
	fast_io::native_unlinkat(fast_io::at_fdcwd(), "notes.txt");
	io::println("excl_failed=", excl_failed);
}
</script>
<script type="text/x-code" data-lang="text" data-title="實際輸出（標準輸出）">
read_back: alpha=100 beta=200 gamma=300
excl_error: File exists
size_before=29 size_after=9 perm=rw-rw-r--
io_temp: temp-record -> 42
a.txt perm=rw-r----- size=6
current: [D] nested
current: [F] a.txt
recursive: [D] nested
recursive: [F] b.log
recursive: [F] a.txt
excl_failed=1
</script>

<div class="callout note">
  <p class="callout-title">想了解底層原理？</p>
  <p>下一篇日常指南推薦：<a href="#/tut-positioned">隨機讀寫與基準位置</a> 與 <a href="#/buffers">使用帶緩衝的檔案與串流</a>。想了解 <code>obuf_file</code> 如何逐層建構在 <code>native_file</code>、POSIX 描述符與 Win32/NT 控制碼之上，請參閱 <a href="#/device-layers">六層檔案棧：Win32 / NT / POSIX / FILE*</a>。</p>
</div>
`
});
