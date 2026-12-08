FIO.page('zh-TW', 'tut-async', {
  title: '非同步 I/O 使用指南',
  lead: '使用 fast_io::mnp::async(...) 包裝檔案、記憶體緩衝或區域，無需重寫既有 I/O 呼叫即可透過 .get()、co_await 或 wait_all 進行非同步讀寫與傳輸。',
  badges: [
    { text: '使用者指南', kind: 'info' },
    { text: 'mnp::async', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="when-async">1. 何時使用 <code>mnp::async</code></h2>
<p>日常呼叫的 <code>io::println</code>、<code>io::pprint</code>、<code>io::rprint</code>、<code>io::scan</code>、<code>io::pscan</code> 與 <code>io::transmit</code> 預設皆為同步執行。當你需要讓磁碟或網路等待與 CPU 運算重疊、同時送出多筆定位讀取，或在 C++20 協程中暫停與恢復時，只需用 <code>fast_io::mnp::async(...)</code> 包裝目標裝置或串流即可。</p>
<p>加上包裝後，參數順序與格式化規則完全不變，唯一差異在於函式不會立刻完成並直接給出 <code>void</code> 或位移，而是回傳一個可等待工作控制代碼 <code>fast_io::async::task&lt;R&gt;</code>——直到呼叫 <code>.get()</code>、在協程中執行 <code>co_await</code>，或交給 <code>fast_io::async::wait_all</code> 批次等待時才真正完成並取得回傳值。</p>

<h2 id="interactive-demo">2. 互動式非同步執行流程示範</h2>
<p>在下方互動元件中切換定位寫入、協程暫停、<code>wait_all</code> 批次讀取與轉碼傳輸情境，觀察作業系統非同步環形佇列（<code>io_uring</code> / <code>IoRing</code>）與執行緒池備援路徑的執行時序：</p>
<div class="fio-widget" data-widget="async-anim" data-config='{"scenario":"positioned"}'></div>

<h2 id="core-calls">3. 常用非同步呼叫與參數說明</h2>

<h3 id="api-mnp-async">3.1 以 <code>mnp::async</code> 包裝目標裝置</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 包裝任意檔案、緩衝檢視、記憶體區域或轉碼端：
auto task1 = fast_io::io::println(fast_io::mnp::async(file), "status=", 200);
auto task2 = fast_io::io::pprint(fast_io::mnp::async(file), fast_io::mnp::beg(0), "HDR");
auto task3 = fast_io::io::rprint(fast_io::mnp::async(reg), 0u, "item=", 42);
auto task4 = fast_io::io::scan(fast_io::mnp::async(in_buf), word);
auto task5 = fast_io::io::transmit(fast_io::mnp::async(src), fast_io::mnp::async(dst));
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>型別</th><th>傳入規則</th><th>說明與限制</th></tr></thead>
    <tbody>
      <tr><td><code>target</code></td><td>檔案、緩衝檢視、記憶體區域或轉碼器</td><td>傳入左值（在完成前保持借用有效）或將右值所有權移入 <code>mnp::async(target)</code>。</td><td>借用的左值物件必須在 <code>.get()</code>、<code>co_await</code> 或 <code>wait_all</code> 完成前維持有效生命週期。</td></tr>
      <tr><td><code>pos</code> / <code>off, anchor</code></td><td><code>fast_io::intfpos_t</code>、<code>fpos</code> 或 <code>mnp::beg</code>/<code>cur</code>/<code>end</code></td><td>定位呼叫（<code>pprint</code>/<code>pscan</code>）接受非負整數、<code>mnp::beg(n &ge; 0)</code>、<code>mnp::cur(n)</code> 與 <code>mnp::end(n)</code>。區域呼叫（<code>rprint</code>）僅接受 <code>beg(&ge; 0)</code> 與 <code>end(&le; 0)</code>。</td><td><code>mnp::cur(n)</code> 在定位操作中相對於裝置目前串流游標計算位移，且<strong>不會移動</strong>原串流游標；區域無游標機制，傳入 <code>cur</code> 會在編譯期失敗，執行期傳入正值 <code>mnp::end(+n)</code> 則會擲出 <code>fast_io::error (Invalid argument)</code>。</td></tr>
      <tr><td><code>args...</code> / <code>targets...</code></td><td>待輸出值或掃描目的地</td><td>與同步版本完全相同的格式化參數、變數或操控子。</td><td><code>io::transmit</code> 支援僅包裝來源端、僅包裝目的端或兩端同時包裝 <code>mnp::async</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong> 回傳一個可等待工作物件，其最終解析結果型別與對應的同步函式完全一致（<code>println</code>/<code>scan</code> 為 <code>void</code>，<code>pprint</code>/<code>pscan</code> 為 <code>fast_io::intfpos_t</code>，<code>rprint</code> 為 <code>std::size_t</code>，<code>transmit</code> 為 <code>fast_io::transmit_result</code>）。</div>
  <div class="throws"><strong>例外處理：</strong> 建立包裝工作本身不會擲出例外；若發生 I/O 錯誤、語法剖析失敗或執行期傳入無效負位移／區域正值 <code>end</code> 位移，會在 <code>.get()</code>、<code>co_await</code> 或 <code>wait_all</code> 時擲出 <code>fast_io::error</code>。</div>
</div>
</div>

<h3 id="api-driving">3.2 驅動非同步工作：<code>.get()</code>、<code>co_await</code>、<code>wait_all</code> 與 <code>invoke</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 1. 在一般函式中同步等待結果：
auto end_off = fast_io::io::pprint(fast_io::mnp::async(file), 0, "ok").get();

// 2. 在回傳 fast_io::async::task<T> 的協程中暫停等待：
fast_io::async::task<std::size_t> write_job(fast_io::native_file &out);

// 3. 併行驅動多個非同步操作作為單一批次：
fast_io::async::wait_all(op1, op2, op3);
fast_io::async::wait_all_range(ops.begin(), ops.end());

// 4. 在協程中將 CPU 運算卸載至背景工作執行緒：
auto value = co_await fast_io::async::invoke([&] { return compute_hash(); });
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>型別</th><th>傳入規則</th><th>說明與限制</th></tr></thead>
    <tbody>
      <tr><td><code>op1, op2, ...</code></td><td>非同步工作或 <code>task&lt;T&gt;</code></td><td>傳入 <code>wait_all(...)</code> 的任意數量待執行非同步操作。</td><td>當底層作業系統環形佇列支援批次送件時，會合併為單次系統呼叫送出。</td></tr>
      <tr><td><code>first, last</code></td><td>迭代器或指標</td><td>表示同質工作半開區間 <code>[first, last)</code>，供 <code>wait_all_range</code> 使用。</td><td>適合工作數量在執行期才決定的容器場景。</td></tr>
      <tr><td><code>fn</code></td><td>可呼叫物件</td><td>傳給 <code>fast_io::async::invoke(fn)</code> 的無參數函式或 Lambda。</td><td>會派送到背景執行緒執行，並回傳可 <code>co_await</code> 的 <code>fast_io::async::task&lt;R&gt;</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong> <code>.get()</code> 與 <code>co_await</code> 會解出操作回傳值 <code>R</code>；<code>wait_all</code> 與 <code>wait_all_range</code> 回傳 <code>void</code>。</div>
  <div class="throws"><strong>例外處理：</strong> 個別操作或 <code>invoke</code> 回呼中擲出的任何例外都會自 <code>.get()</code>、<code>co_await</code> 或 <code>wait_all</code> 向外傳遞。</div>
</div>
</div>

<h2 id="backends">4. 核心環形佇列與執行緒池備援選擇</h2>
<p><code>fast_io</code> 會依據作業系統與端點種類自動挑選最適合的執行後端，程式開發者無須手動初始化事件迴圈：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>平台 / 環境</th><th>主要核心路徑</th><th>自動備援機制</th><th>可選停用巨集</th></tr></thead>
  <tbody>
    <tr><td>Linux</td><td><code>io_uring</code>（Socket 與管線搭配 <code>epoll</code>）</td><td>POSIX 背景工作執行緒池 / <code>poll</code></td><td>於引入 <code>&lt;fast_io.h&gt;</code> 前定義 <code>FAST_IO_DISABLE_IO_URING</code> 或 <code>FAST_IO_DISABLE_EPOLL</code></td></tr>
    <tr><td>Windows</td><td><code>IoRing</code> / IOCP / Registered I/O</td><td>Windows 彈性等待執行緒</td><td>定義 <code>FAST_IO_DISABLE_NT_IORING</code> 以改用 IOCP 等待備援</td></tr>
    <tr><td>macOS / BSD</td><td><code>kqueue</code></td><td>POSIX <code>poll</code> / 背景執行緒池</td><td>定義 <code>FAST_IO_DISABLE_KQUEUE</code></td></tr>
    <tr><td>單執行緒 / 獨立環境</td><td>協同式內嵌排程器</td><td>啟用 <code>FAST_IO_DISABLE_ASYNC_WORKERS</code> 時於原地直接執行</td><td>定義 <code>FAST_IO_DISABLE_ASYNC_WORKERS</code></td></tr>
  </tbody>
</table>
</div>
<p>若希望將目前的協程切換至自訂的 <code>fast_io::parallel::work_stealing_pool</code> 執行緒池繼續運行，只需在 <code>fast_io::async::task</code> 內呼叫 <code>co_await fast_io::parallel::schedule_on(pool);</code>。</p>

<h2 id="verified-example">5. 完整可編譯範例（C++26）</h2>
<p>若同時引入標準字串標頭檔，請務必將 <code>&lt;string&gt;</code> 與 <code>&lt;string_view&gt;</code> 置於 <code>&lt;fast_io.h&gt;</code> 之前。以下完整程式已透過 <code>g++ -std=c++26 -O2 -I include -pthread</code> 編譯並實測通過：</p>
<script type="text/x-code" data-lang="cpp" data-title="async_guide_demo.cc">
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace ax = fast_io::async;

ax::task<std::size_t> append_async_log(fast_io::native_file &file, int seq)
{
	auto end1 = co_await io::pprint(mnp::async(file), mnp::beg(0), "SEQ=", seq, " ");
	auto end2 = co_await io::pprint(mnp::async(file), mnp::end(0), "[TAIL]");
	co_return static_cast<std::size_t>(end2 - end1);
}

int main()
{
	fast_io::native_file file{fast_io::io_temp};

	// 1. 透過 .get() 同步等候非同步串流寫入與定位補寫
	io::println(mnp::async(file), "line1 42").get();

	// mnp::cur(0) 相對目前串流游標寫入，且不會移動原游標位置
	auto before_cur = fast_io::operations::io_stream_seek_bytes(file, 0, fast_io::seekdir::cur);
	auto p_end = io::pprint(mnp::async(file), mnp::cur(0), "[PATCH]").get();
	auto after_cur = fast_io::operations::io_stream_seek_bytes(file, 0, fast_io::seekdir::cur);

	// 2. 協程工作：co_await 搭配 mnp::end(0)
	fast_io::native_file logf{fast_io::io_temp};
	auto tail_len = append_async_log(logf, 77).get();

	// 3. 記憶體區域非同步寫入 rprint
	char rbuf[32]{};
	fast_io::ioregion_view reg{rbuf, sizeof(rbuf)};
	auto reg_len = io::rprint(mnp::async(reg), 0u, "A=100 B=200").get();

	// 4. 非同步掃描 ibuffer_view 與定位掃描 pscan
	fast_io::ibuffer_view iv{rbuf, rbuf + reg_len};
	std::string k1;
	int v1{};
	io::scan(mnp::async(iv), k1).get();
	auto ps_end = io::pscan(mnp::async(logf), mnp::beg(4), v1).get();

	// 5. 使用 wait_all 併行批次定位讀取
	char chk1[7]{}, chk2[6]{};
	ax::wait_all(
		fast_io::operations::pread_all(mnp::async(file), 9, chk1, sizeof(chk1)),
		fast_io::operations::pread_all(mnp::async(logf), mnp::end(-6), chk2, sizeof(chk2))
	);

	// 6. 非同步串流傳輸 io::transmit
	char dst[32]{};
	fast_io::ibuffer_view src_v{rbuf, rbuf + reg_len};
	fast_io::obuffer_view dst_v{dst, dst + sizeof(dst)};
	auto tx_res = io::transmit(mnp::async(src_v), mnp::async(dst_v)).get();

	io::println("before_cur=", before_cur,
				" p_end=", p_end,
				" after_cur=", after_cur,
				" tail_len=", tail_len,
				" reg_len=", reg_len,
				" k1=", k1,
				" v1=", v1,
				" ps_end=", ps_end,
				" chk1=", std::string_view{chk1, sizeof(chk1)},
				" chk2=", std::string_view{chk2, sizeof(chk2)},
				" tx=", tx_res.transmitted);
}
</script>
<script type="text/x-code" data-lang="text" data-title="實測輸出 (g++ -std=c++26 -O2 -pthread)">
before_cur=9 p_end=16 after_cur=9 tail_len=6 reg_len=11 k1=A=100 v1=77 ps_end=6 chk1=[PATCH] chk2=[TAIL] tx=11
</script>

<h2 id="pitfalls">6. 常見陷阱</h2>
<ul>
  <li><strong>忘記呼叫 <code>.get()</code> 或 <code>co_await</code>：</strong> <code>mnp::async(...)</code> 屬於惰性啟動，若直接丟棄回傳的工作物件而未等候，操作將不會完成寫入。</li>
  <li><strong>區域緩衝過早釋放：</strong> 被非同步工作借用的字串、陣列與檔案控制代碼必須等到非同步操作徹底完成後才可離開作用域。</li>
  <li><strong>對區域檢視誤用 <code>mnp::cur</code>：</strong> <code>io::rprint(mnp::async(reg), mnp::cur(0), ...)</code> 會在編譯時期遭到拒絕，因為固定記憶體區域沒有游標狀態；區域操作請一律使用 <code>mnp::beg(&ge; 0)</code> 或非正值 <code>mnp::end(&le; 0)</code>。</li>
</ul>

<div class="callout note">
  <p class="callout-title">想了解底層運作原理？</p>
  <p>歡迎閱讀開發者文件中的 <a href="#/sync-async">同步與非同步觀測點架構</a> 與 <a href="#/async-backends">OS 非同步環形佇列與使用者空間橋接</a>，深入探究觀測點排序圖、<code>io_uring</code> / <code>IoRing</code> 批次送件與協程排程機制。</p>
</div>
`
});
