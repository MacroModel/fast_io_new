FIO.page('zh-TW', 'buffers', {
  title: '使用帶緩衝的檔案與串流',
  lead: '掌握何時選用無緩衝 native_file 與帶緩衝 obuf_file、ibuf_file、iobuf_file，理解自動刷盤與顯式 output_stream_buffer_flush 的時機，利用 lockable 串流確保多執行緒整行輸出不交錯，並以記憶體檢視零配置讀寫。',
  badges: [
    { text: '日常指南', kind: 'ok' },
    { text: '互動動畫', kind: 'info' }
  ],
  html: String.raw`
<h2 id="buffered-vs-unbuffered">1. 帶緩衝串流與無緩衝檔案：何時選用哪一種？</h2>
<p>每次在無緩衝的 <code>fast_io::native_file</code> 或 <code>fast_io::out()</code> 上發起小型寫入，都會直接觸發一次作業系統呼叫；然而在寫入數十萬個短欄位或逐詞剖析大型文字檔時，系統呼叫本身的開銷會遠高於格式轉換。使用 <code>obuf_file</code>、<code>ibuf_file</code> 或 <code>iobuf_file</code> 會在使用者態配置一塊高效記憶體緩衝區，將大量零碎讀寫合併為少數大區塊系統呼叫。</p>
<div class="table-wrap">
<table>
  <thead><tr><th>裝置型別</th><th>讀寫方向與緩衝策略</th><th>最適合的應用情境</th></tr></thead>
  <tbody>
    <tr><td><code>fast_io::native_file</code></td><td>直接操作原生 OS 控制碼（無使用者態緩衝）</td><td>隨機位移讀寫（<code>pprint</code> / <code>pscan</code>）、受限檔案區域、需要立即可見的紀錄檔輸出或單次大區塊傳輸。</td></tr>
    <tr><td><code>fast_io::obuf_file</code></td><td>帶使用者態輸出緩衝區</td><td>寫入應用程式日誌、產生 CSV/JSON 報表、大量循序 <code>io::println</code> 資料匯出。</td></tr>
    <tr><td><code>fast_io::ibuf_file</code></td><td>帶使用者態預讀輸入緩衝區</td><td>逐行掃描組態檔、逐詞剖析大型純文字紀錄與批次 <code>io::scan</code>。</td></tr>
    <tr><td><code>fast_io::iobuf_file</code></td><td>同時配備輸入與輸出緩衝區</td><td>暫存工作檔（<code>fast_io::io_temp</code>）或先寫後讀、分階段倒回重讀的串流任務。</td></tr>
  </tbody>
</table>
</div>

<h2 id="flush-lifecycle">2. 自動刷盤與顯式刷盤 (<code>output_stream_buffer_flush</code>)</h2>
<p>寫入帶緩衝輸出串流的資料不會立刻落到系統檔案描述符上，而是暫時保留在使用者態記憶體緩衝區中，直到以下三種情況之一發生時才向下寫入：</p>
<ol class="steps">
  <li><strong>記憶體緩衝區剩餘空間不足</strong>：當新的一筆輸出放不進目前剩餘緩衝空間時，<code>fast_io</code> 會先把累積的整塊緩衝刷出至底層 OS 控制碼，再繼續容納新資料。</li>
  <li><strong>顯式呼叫刷盤函式</strong>：當你在同一程式內需要立刻查詢最新檔案大小（如 <code>file_size</code>）、透過管道把資料送給子行程接收端，或打算倒回 <code>iobuf_file</code> 從頭掃描時，主動呼叫 <code>fast_io::operations::output_stream_buffer_flush(bf)</code>。</li>
  <li><strong>手動關閉或離開作用域解構</strong>：明確呼叫 <code>bf.close()</code>（適合捕捉刷盤失敗例外）或物件離開作用域解構時，都會先將剩餘緩衝資料刷出再關閉底層控制碼。</li>
</ol>

<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::operations::output_stream_buffer_flush(OutStream &&out);
void fast_io::operations::io_stream_rewind_bytes(SeekableHandle &&handle);

// 實用模式：當 iobuf_file 從寫入階段切換為讀取階段時，必須先刷盤再倒回內層控制碼
fast_io::operations::output_stream_buffer_flush(iob);
fast_io::operations::io_stream_rewind_bytes(iob.handle);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>out</code></td><td>帶緩衝輸出串流</td><td>支援 <code>obuf_file</code>、<code>iobuf_file</code>、<code>obuf_file_lockable</code> 或自訂 <code>basic_io_buffer</code>。</td><td>只負責把使用者態緩衝區裡尚未寫出的資料刷入底層控制碼，不會關閉檔案本身。</td></tr>
      <tr><td><code>handle</code></td><td>可定位底層控制碼</td><td>檔案串流內嵌的原生底層控制碼（例如 <code>iob.handle</code>）。</td><td>務必在呼叫 <code>io_stream_rewind_bytes(iob.handle)</code> 前先刷空輸出緩衝，確保讀寫切換時檔案位移精確歸零。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>兩項操作皆回傳 <code>void</code>，完成後檔案狀態立即對同一底層控制碼可見。</div>
  <div class="throws"><strong>例外：</strong>底層作業系統寫入或重新定位游標失敗時拋出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="visual-anim">3. 逐位元組動畫觀察緩衝與溢滿自動刷盤</h2>
<p>下方動畫示範一個容量為 8 位元組的輸出緩衝區如何接收 <code>"FAST_IO=12345"</code>：前 8 個位元組全部暫存在記憶體緩衝區中（系統呼叫次數為 0）；當寫入第 9 個位元組時立即觸發一次 8 位元組自動刷盤，而剩餘的 <code>"12345"</code> 繼續停留在緩衝區等待後續顯式刷盤或關閉：</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"print-buffered","value":"FAST_IO=12345","bufSize":8}'></div>

<h2 id="thread-safe-and-views">4. 多執行緒加鎖緩衝串流與零配置記憶體檢視</h2>
<p>當多個背景工作執行緒需要並發向同一份日誌檔案寫入紀錄時，請將 <code>obuf_file</code> 換成執行緒安全的 <code>fast_io::obuf_file_lockable</code>（以及對應的輸入版 <code>ibuf_file_lockable</code> 與雙向版 <code>iobuf_file_lockable</code>）。每次執行 <code>io::print</code> / <code>io::println</code> 都會在整筆紀錄寫出期間自動持有內部互斥鎖，確保多執行緒輸出絕不在行中互相交錯。</p>
<p>若完全不需要磁碟檔案，只想在自備的堆疊陣列或預先配置的緩衝區塊中直接完成高速格式化與文字剖析，請使用 <code>fast_io::obuffer_view</code> 與 <code>fast_io::ibuffer_view</code>。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 多執行緒安全緩衝檔案（需引入 <fast_io_device.h>）：
fast_io::obuf_file_lockable log(path_or_tag, open_mode...);
fast_io::ibuf_file_lockable  locked_in(path_or_tag, open_mode...);
fast_io::iobuf_file_lockable locked_io(path_or_tag, open_mode...);

// 純記憶體零配置循序串流檢視（引入 <fast_io.h> 即可）：
fast_io::obuffer_view obv(char *first, char *last);
fast_io::ibuffer_view ibv(char const *first, char const *last);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>path_or_tag</code></td><td>路徑或 <code>fast_io::io_temp</code></td><td>與一般 <code>obuf_file</code> / <code>ibuf_file</code> / <code>iobuf_file</code> 完全相同的建構來源。</td><td>每次讀取、列印與刷盤都會自動加鎖保護；可透過 <code>log.handle.handle</code> 存取內層檔案控制碼。</td></tr>
      <tr><td><code>open_mode...</code></td><td>選用開啟旗標與權限</td><td><code>fast_io::open_mode</code> 位元遮罩與選用的 <code>fast_io::perms</code> 權限。</td><td>省略時沿用各方向緩衝串流的標準預設開啟旗標。</td></tr>
      <tr><td><code>first, last</code></td><td>半開記憶體指標區間</td><td>呼叫者提供的堆疊陣列或堆積區間 <code>[first, last)</code>。</td><td>可透過 <code>obv.cbegin(), obv.cend()</code> 或 <code>obv.data(), obv.size()</code> 取出已寫入內容切片。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>建立具內建互斥鎖保護的檔案串流物件，或建立非擁有型純記憶體循序串流檢視。</div>
  <div class="throws"><strong>例外：</strong>加鎖檔案串流於開啟或 I/O 失敗時拋出 <code>fast_io::error</code>；記憶體串流檢視於寫滿溢位或讀取越界至 EOF 時拋出例外。</div>
</div>
</div>

<h2 id="compiled-example">5. 完整可執行範例</h2>
<p>以下程式已透過 <code>g++ -std=c++26 -O2 -I include -pthread</code> 編譯並實際執行驗證：</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_buffers_demo.cc">
#include <cstddef>
#include <string>
#include <string_view>
#include <thread>
#include <vector>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace ops = fast_io::operations;

using tiny_traits = fast_io::basic_io_buffer_traits<
	fast_io::buffer_mode::out, fast_io::native_global_allocator, void, char, 0u, 8u>;
using tiny_obuf = fast_io::basic_io_buffer<fast_io::native_io_observer, tiny_traits>;

int main()
{
	// 1. RAM buffering & automatic flush on overflow vs explicit flush
	fast_io::native_file raw_file(fast_io::io_temp);
	{
		tiny_obuf ob(raw_file);
		io::print(ob, "FAST_");
		io::println("after 'FAST_': buffered=",
			ob.output_buffer.buffer_curr - ob.output_buffer.buffer_begin,
			" on_disk=", fast_io::file_size(raw_file));

		io::print(ob, "IO="); // 5 + 3 = 8 B fits exactly inside 8 B buffer!
		io::println("after 'IO=': buffered=",
			ob.output_buffer.buffer_curr - ob.output_buffer.buffer_begin,
			" on_disk=", fast_io::file_size(raw_file));

		io::print(ob, "12345"); // triggers auto-flush of 8 B, buffers 5 B
		io::println("after '12345': buffered=",
			ob.output_buffer.buffer_curr - ob.output_buffer.buffer_begin,
			" on_disk=", fast_io::file_size(raw_file));

		ops::output_stream_buffer_flush(ob); // explicit flush of remainder
		io::println("after flush: buffered=",
			ob.output_buffer.buffer_curr - ob.output_buffer.buffer_begin,
			" on_disk=", fast_io::file_size(raw_file));
	}

	// 2. Switching iobuf_file from write to read: flush + rewind underlying handle
	{
		fast_io::iobuf_file iob(fast_io::io_temp);
		io::println(iob, "port ", 8080);
		ops::output_stream_buffer_flush(iob);
		ops::io_stream_rewind_bytes(iob.handle);
		std::string key;
		int port{};
		io::scan(iob, key, port);
		io::println("iobuf_file scan: ", key, "=", port);
	}

	// 3. Thread-safe locked stream across 4 threads (zero interleaved lines)
	{
		fast_io::obuf_file_lockable log(fast_io::io_temp);
		{
			std::vector<std::jthread> workers;
			for (int tid = 0; tid < 4; ++tid)
			{
				workers.emplace_back([&log, tid] {
					io::println(log, "worker=", tid, " status=ok");
				});
			}
		}
		ops::output_stream_buffer_flush(log);
		io::println("locked_bytes=", fast_io::file_size(log.handle.handle));
	}

	// 4. Zero-allocation RAM buffer views
	char ram[32]{};
	fast_io::obuffer_view obv(ram, ram + sizeof(ram));
	io::print(obv, "99 100");
	fast_io::ibuffer_view ibv(obv.cbegin(), obv.cend());
	int a{}, b{};
	io::scan(ibv, a, b);
	io::println("ram_views: ", a, "+", b, "=", a + b);
}
</script>
<script type="text/x-code" data-lang="text" data-title="實際輸出（標準輸出）">
after 'FAST_': buffered=5 on_disk=0
after 'IO=': buffered=8 on_disk=0
after '12345': buffered=5 on_disk=8
after flush: buffered=0 on_disk=13
iobuf_file scan: port=8080
locked_bytes=76
ram_views: 99+100=199
</script>

<div class="callout note">
  <p class="callout-title">想了解底層原理？</p>
  <p>下一篇日常指南推薦：<a href="#/transcode">字元編碼轉換與換行符號</a>，了解在串流與區域上即時轉換 UTF、GB18030 與 Base64。想深入了解緩衝區三指標狀態機（<code>buffer_begin</code> / <code>buffer_curr</code> / <code>buffer_end</code>）與串流裝飾器實作細節，請參閱 <a href="#/stream">S · 串流語義與緩衝協定</a>。</p>
</div>
`
});
