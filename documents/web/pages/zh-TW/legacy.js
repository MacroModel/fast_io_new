FIO.page('zh-TW', 'legacy', {
  title: '與 FILE* / iostream 互通',
  lead: '利用 c_file、c_io_observer、c_stdin/c_stdout/c_stderr、filebuf_file 與 filebuf_io_observer，在保留現有 C FILE* 介面與 C++ iostream / std::filebuf 程式碼的同時漸進導入高效能 fast_io 讀寫。',
  badges: [
    { text: '日常指南', kind: 'ok' },
    { text: 'C / C++ 標準函式庫互通', kind: 'info' }
  ],
  html: String.raw`
<h2 id="c-file-interop">1. 與 C <code>FILE*</code> 互通：<code>c_file</code> 與 <code>c_io_observer</code></h2>
<p>當既有專案逐步遷移至 <code>fast_io</code>，或者仍須呼叫僅接收 <code>std::FILE*</code> 的第三方 C 語言函式庫時，可引入 <code>&lt;fast_io.h&gt;</code>（提供 <code>c_file</code> / <code>c_io_observer</code>）或直接引入 <code>&lt;fast_io_legacy.h&gt;</code>（同時包含 C 與 C++ <code>filebuf</code> 互通型別）。<code>fast_io::c_file</code> 獨佔並管理一個 <code>std::FILE*</code>（可透過成員 <code>.fp</code> 取出），而 <code>fast_io::c_io_observer</code> 則負責無所有權地觀察外部已經開啟的 <code>std::FILE*</code>。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::c_file cf(path_or_temp, open_mode...);
fast_io::c_io_observer obs{existing_fp};

// 標準 C 串流觀察器（直接關聯帶緩衝的 C stdin / stdout / stderr）：
auto in_obs  = fast_io::c_stdin();
auto out_obs = fast_io::c_stdout();
auto err_obs = fast_io::c_stderr();
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>path_or_temp</code></td><td>檔案路徑或 <code>fast_io::io_temp</code></td><td>檔案路徑字串、<code>at(dir)</code> 相對路徑或暫存檔標籤 <code>fast_io::io_temp</code>。</td><td>開啟後可直接透過 <code>cf.fp</code> 取得原生 <code>FILE*</code> 交給 <code>std::fprintf</code> 或 <code>std::fflush</code>。</td></tr>
      <tr><td><code>open_mode...</code></td><td>選用開啟模式與權限</td><td><code>fast_io::open_mode</code> 位元遮罩與選用的 <code>fast_io::perms</code> 權限參數。</td><td>預設以二進位模式相容開啟；若明確需要 C 文字模式換行轉換，請加上 <code>open_mode::text</code>。</td></tr>
      <tr><td><code>existing_fp</code></td><td><code>std::FILE*</code></td><td>任何已成功開啟且非空指標的 C 標準串流（例如第三方 C 函式庫控制碼或 <code>cf.fp</code>）。</td><td><code>c_io_observer</code> 絕不會接管所有權，離開作用域時也不會呼叫 <code>std::fclose</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>建構持有所有權的 <code>c_file</code> 或輕量非擁有觀察器 <code>c_io_observer</code>，可直接搭配 <code>io::print</code>、<code>io::println</code>、<code>io::scan</code> 與 <code>io::transmit</code> 使用。</div>
  <div class="throws"><strong>例外：</strong>開啟 <code>c_file</code> 失敗時拋出 <code>fast_io::error</code>；建構觀察器 <code>c_io_observer</code> 與取得標準串流觀察器均為 <code>noexcept</code>。</div>
</div>
</div>

<div class="callout tip">
  <p class="callout-title">提示：交替使用 C stdio 與 <code>fast_io</code> 前請先刷寫緩衝</p>
  <p><code>fast_io::c_io_observer</code> 會直接操作 <code>FILE*</code> 內部緩衝指標以達成極高吞吐量。在同一個控制碼上交替呼叫 <code>io::println(cf, ...)</code> 與 <code>std::fprintf(cf.fp, ...)</code>，或準備呼叫 <code>std::rewind(cf.fp)</code> 倒回重讀之前，務必先呼叫 <code>std::fflush(cf.fp)</code>，使兩套介面看到完全一致的檔案狀態與位元組序列。</p>
</div>

<h2 id="filebuf-interop">2. 與 C++ <code>std::filebuf</code> / <code>std::fstream</code> 互通：<code>filebuf_file</code> 與 <code>filebuf_io_observer</code></h2>
<p>若要與現有的 C++ 標準串流（<code>std::istream</code>、<code>std::ostream</code>、<code>std::iostream</code>、<code>std::fstream</code>）無縫協作，請引入 <code>&lt;fast_io_legacy.h&gt;</code>（若程式中還會直接使用 <code>std::fstream</code> 或 <code>std::iostream</code>，請將 <code>&lt;fstream&gt;</code> 與 <code>&lt;iostream&gt;</code> 放在它之前）。<code>fast_io::filebuf_file</code> 內部持有 <code>std::filebuf*</code>（成員 <code>.fb</code>），你可以直接用它建構 <code>std::iostream</code>，或將其移動指派至既有的 <code>std::fstream</code>。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::filebuf_file fbf(path_or_temp, open_mode...);

// 用法 A：將 std::iostream 直接繫結至 fbf.fb 緩衝區
std::iostream bound_stream(fbf.fb);

// 用法 B：將已開啟的 filebuf_file 移動進 std::fstream，再透過 filebuf_io_observer 高速讀寫
std::fstream fs;
*fs.rdbuf() = std::move(*fbf.fb);
fast_io::filebuf_io_observer obs{fs.rdbuf()};
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>path_or_temp</code></td><td>路徑或 <code>fast_io::io_temp</code></td><td>檔案路徑、<code>at(dir)</code> 相對路徑或 <code>fast_io::io_temp</code> 暫存檔標籤。</td><td>讓你透過 <code>fast_io</code> 開啟暫存檔、目錄錨點或精細權限後再交由 <code>std::iostream</code> 使用。</td></tr>
      <tr><td><code>open_mode...</code></td><td>選用開啟模式與權限</td><td><code>fast_io::open_mode</code> 位元遮罩與選用的 <code>fast_io::perms</code> 權限。</td><td>遵循 <code>fast_io</code> 統一開檔模式規則，並於底層繫結至 <code>std::filebuf</code>。</td></tr>
      <tr><td><code>fbf.fb</code> / <code>fs.rdbuf()</code></td><td><code>std::filebuf*</code></td><td><code>filebuf_io_observer</code> 所包裝的具體 <code>std::filebuf*</code> 指標。</td><td>注意：請傳入具體的 <code>std::filebuf*</code>（例如 <code>fbf.fb</code> 或 <code>std::fstream::rdbuf()</code>），切勿傳入泛用 <code>std::streambuf*</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>建構持有所有權的 <code>filebuf_file</code> 或輕量非擁有觀察器 <code>filebuf_io_observer</code>，完整支援 <code>io::print</code>、<code>io::println</code>、<code>io::scan</code> 與 <code>io::transmit</code>。</div>
  <div class="throws"><strong>例外：</strong>開啟 <code>filebuf_file</code> 失敗時拋出 <code>fast_io::error</code>；建構觀察器 <code>filebuf_io_observer</code> 為 <code>noexcept</code>。</div>
</div>
</div>

<h2 id="layer-conversion">3. 日常遷移對照：何時選用哪種互通包裝？</h2>
<p>在大型 C/C++ 程式碼庫中漸進汰換舊有 I/O 熱路徑時，可依介面簽章對照選型，無需一次改寫所有呼叫端：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>現有程式碼介面型別</th><th>推薦選用的互通型別</th><th>混用與同步注意事項</th></tr></thead>
  <tbody>
    <tr><td>接收 <code>FILE*</code> 的 C 函式庫（如 <code>fprintf</code>、影像/壓縮 C API）</td><td><code>fast_io::c_file</code> / <code>c_io_observer</code></td><td>傳入 <code>cf.fp</code>；在切回 <code>fast_io</code> 掃描或呼叫 <code>std::rewind</code> 之前先呼叫 <code>std::fflush(cf.fp)</code>。</td></tr>
    <tr><td>標準輸入輸出（主控台 <code>stdout</code> / <code>stderr</code> / <code>stdin</code>）</td><td><code>c_stdout()</code> / <code>c_stderr()</code> / <code>c_stdin()</code></td><td>直接共用 C 標準串流緩衝區，與既有 <code>printf</code> 輸出天然維持順序一致，不需額外封裝。</td></tr>
    <tr><td>接收 <code>std::istream&amp;</code> 或 <code>std::ostream&amp;</code> 的舊模組</td><td><code>filebuf_file</code> + <code>std::iostream(fbf.fb)</code></td><td>先以 <code>fast_io</code> 開檔，再把 <code>fbf.fb</code> 交給 <code>std::iostream</code>；切換讀寫時呼叫 <code>stream.flush()</code>。</td></tr>
    <tr><td>既有的 <code>std::fstream</code> / <code>std::ifstream</code> / <code>std::ofstream</code></td><td><code>filebuf_io_observer{fs.rdbuf()}</code></td><td>維持原有物件生命週期不變，直接把效能瓶頸迴圈內的剖析/輸出替換為 <code>fast_io</code>。</td></tr>
  </tbody>
</table>
</div>

<h2 id="compiled-example">4. 完整可執行範例</h2>
<p>以下程式已透過 <code>g++ -std=c++26 -O2 -I include -pthread</code> 編譯並實際執行驗證：</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_legacy_demo.cc">
#include <cstdio>
#include <fstream>
#include <iostream>
#include <string>
#include <fast_io_legacy.h>

namespace io = fast_io::io;

int main()
{
	// 1. C FILE* interoperability: c_file, c_io_observer & c_stdout()
	{
		fast_io::c_file cf(fast_io::io_temp);
		io::println(cf, "from_c_file ", 11);
		std::fflush(cf.fp);
		std::fprintf(cf.fp, "from_fprintf %d\n", 22);
		std::fflush(cf.fp);

		std::rewind(cf.fp);
		fast_io::c_io_observer obs{cf.fp};
		std::string s1, s2;
		int n1{}, n2{};
		io::scan(obs, s1, n1, s2, n2);
		io::println(fast_io::c_stdout(), "c_file: ", s1, "=", n1, ", ", s2, "=", n2);
	}

	// 2. C++ std::filebuf / iostream interop: bind std::iostream to filebuf_file
	{
		fast_io::filebuf_file fbf(fast_io::io_temp);
		std::iostream stream(fbf.fb);
		io::println(fbf, "fast_io_line ", 101);
		stream << "iostream_line " << 202 << '\n';
		stream.flush();

		stream.seekg(0);
		fast_io::filebuf_io_observer fb_obs{fbf.fb};
		std::string k1, k2;
		int v1{}, v2{};
		io::scan(fb_obs, k1, v1, k2, v2);
		io::println("filebuf_bound: ", k1, "=", v1, ", ", k2, "=", v2);
	}

	// 3. Moving an opened filebuf_file into std::fstream + using filebuf_io_observer
	{
		fast_io::filebuf_file fbf(fast_io::io_temp);
		std::fstream fs;
		*fs.rdbuf() = std::move(*fbf.fb);
		fast_io::filebuf_io_observer obs{fs.rdbuf()};
		io::println(obs, "moved_ok ", 303);
		fs << "stream_tail " << 404 << '\n';
		fs.flush();

		fs.seekg(0);
		std::string a, b;
		int x{}, y{};
		io::scan(obs, a, x, b, y);
		io::println("filebuf_moved: ", a, "=", x, ", ", b, "=", y);
	}
}
</script>
<script type="text/x-code" data-lang="text" data-title="實際輸出（標準輸出）">
c_file: from_c_file=11, from_fprintf=22
filebuf_bound: fast_io_line=101, iostream_line=202
filebuf_moved: moved_ok=303, stream_tail=404
</script>

<div class="callout note">
  <p class="callout-title">想了解底層原理？</p>
  <p>想進一步了解 <code>fast_io</code> 如何將 <code>wine_file</code>、<code>nt_file</code>、<code>win32_file</code>、<code>posix_file</code>、<code>c_file</code> 與 <code>filebuf_file</code> 串接於六層檔案架構中並直接存取內部緩衝指標，請參閱 <a href="#/device-layers">六層檔案棧：Win32 / NT / POSIX / FILE*</a>。</p>
</div>
`
});
