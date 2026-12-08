FIO.page('zh-TW', 'net-ipc', {
  title: '網路通訊端、管道與子行程',
  lead: '使用 native_pipe、iobuf_pipe 與 native_process 搭建行程間管道通訊，使用 ipv4 / ipv6、parse_by_scan 與 to_ip 格式化、剖析及解析 DNS 位址，並借助 native_socket_file 和 iobuf_socket_file 撰寫可移植 TCP 伺服器與用戶端。',
  badges: [
    { text: '日常指南', kind: 'ok' },
    { text: '管道、子行程與 TCP', kind: 'info' }
  ],
  html: String.raw`
<h2 id="pipes">1. 匿名管道：<code>native_pipe</code> 與 <code>iobuf_pipe</code></h2>
<p>管道透過作業系統提供的一對描述符將可寫端（<code>.out()</code>）連接至可讀端（<code>.in()</code>）。需要無緩衝系統描述符或與子行程標準輸入輸出銜接時請選擇 <code>fast_io::native_pipe</code>；希望直接在管道上使用帶緩衝的 <code>io::println</code> 與 <code>io::scan</code> 時，請使用 <code>fast_io::iobuf_pipe</code>。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::native_pipe raw_pipe;   // raw_pipe.in()（讀取端）、raw_pipe.out()（寫入端）
fast_io::iobuf_pipe  buf_pipe;   // buf_pipe.handle.in()、buf_pipe.handle.out()

buf_pipe.handle.out().close();   // 關閉寫入端，向讀取端送出 EOF 結束訊號
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>成員 / 輔助操作</th><th>類別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>raw_pipe</code></td><td><code>native_pipe</code></td><td>持有無緩衝作業系統匿名管道的讀/寫雙端描述符。</td><td>透過 <code>raw_pipe.in()</code> 與 <code>raw_pipe.out()</code> 分別取得讀、寫端點。</td></tr>
      <tr><td><code>buf_pipe</code></td><td><code>iobuf_pipe</code></td><td>為 <code>native_pipe</code> 包裝輸入與輸出記憶體緩衝，可直接傳給 <code>io::print</code> 與 <code>io::scan</code>。</td><td>切記在關閉寫入端前先呼叫 <code>output_stream_buffer_flush(buf_pipe)</code> 刷出緩衝內容。</td></tr>
      <tr><td><code>.out().close()</code></td><td>成員關閉函式</td><td>主動關閉管道的寫入端描述符。</td><td>同行程式單執行緒先寫後讀到 EOF 前必須關閉寫端，否則讀取端會持續阻塞等待更多輸入。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>建構持有所有權的 RAII 管道物件，離開作用域時自動清理剩餘描述符。</div>
  <div class="throws"><strong>例外：</strong>系統管道建立、刷寫緩衝或關閉失敗時拋出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="processes">2. 啟動並等待子行程 (<code>native_process</code>)</h2>
<p><code>fast_io::native_process</code> 不經過任何中介 Shell，直接啟動可執行程式，並將子行程的標準輸入、標準輸出與標準錯誤精準導向管道、檔案或 <code>posix_dev_null()</code>。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::native_process proc{
    executable_path,
    fast_io::native_process_args{arg1, arg2, ...},
    env_args,
    {stdin_dev, stdout_dev, stderr_dev},
    fast_io::process_mode::follow
};
auto status = fast_io::wait(proc); // status.wait_loc 為結束狀態碼資訊
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>executable_path</code></td><td>可執行檔路徑</td><td>待啟動程式的路徑字串（如 <code>"/usr/bin/echo"</code>）。</td><td>直接由作業系統執行，不觸發殼層命令展開與注入風險。</td></tr>
      <tr><td><code>args</code></td><td><code>native_process_args</code></td><td>傳給子行程的命令列引數清單（緊接於程式名稱之後）。</td><td>無額外引數時傳入空大括號 <code>{}</code> 即可。</td></tr>
      <tr><td><code>env_args</code></td><td>環境變數清單</td><td>自訂環境變數集合，或傳入 <code>{}</code> 直接繼承父行程目前的環境變數。</td><td>傳 <code>{}</code> 可原樣沿用目前行程環境。</td></tr>
      <tr><td><code>{stdin_dev, stdout_dev, stderr_dev}</code></td><td>標準串流重導三元組</td><td>如 <code>fast_io::posix_dev_null()</code>、<code>pipe.handle</code>、<code>fast_io::out()</code> 或 <code>fast_io::err()</code>。</td><td>父行程啟動子行程後應盡早關閉本地端不再使用的管道寫端，以便讀取端在子行程結束後收到 EOF。</td></tr>
      <tr><td><code>mode</code></td><td><code>fast_io::process_mode</code></td><td>選用行程啟動旗標；若可執行路徑可能是符號連結（例如 Linux 上的 <code>/usr/bin/echo</code>），務必傳入 <code>fast_io::process_mode::follow</code>。</td><td>預設模式不會跟隨符號連結，直接執行連結目標會觸發錯誤。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong><code>fast_io::wait(proc)</code> 阻塞等待子行程結束並回傳狀態結構，<code>status.wait_loc</code> 為 <code>0</code> 表示正常結束。</div>
  <div class="throws"><strong>例外：</strong>找不到執行檔、未設定 <code>process_mode::follow</code> 而遇到符號連結或等待子行程失敗時拋出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="ip-and-dns">3. 格式化、掃描與解析 IPv4 / IPv6 位址</h2>
<p>可以直接建構 <code>fast_io::ipv4</code> 與 <code>fast_io::ipv6</code> 位址連接埠結構並用 <code>io::println</code> 輸出，亦可透過非拋例外的 <code>parse_by_scan</code> 搭配 <code>mnp::ip_scan_generic</code> 剖析網路文字，或透過 <code>native_dns_file</code> 與 <code>to_ip</code> 解析主機名稱：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::ipv4 v4{{127, 0, 0, 1}, port};
fast_io::ipv6 v6{};

auto [ptr, ec] = fast_io::parse_by_scan(
    first, last, fast_io::mnp::ip_scan_generic<fast_io::mnp::ip_scan_default_flags>(v6));

// 網域名稱 DNS 解析（於具備網路與 DNS 服務的環境中使用）：
fast_io::native_dns_file dns(hostname);
fast_io::ip resolved = fast_io::to_ip(dns, port); // 或使用 fast_io::to_ip_address(dns)
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>{a,b,c,d}, port</code></td><td>四位元組位址 + 埠號</td><td>4 個 IPv4 位址分段加上 <code>std::uint_least16_t</code> 連接埠號（例如 <code>8080</code>）。</td><td>傳給 <code>io::println</code> 會自動輸出標準格式 <code>127.0.0.1:8080</code>。</td></tr>
      <tr><td><code>first, last</code></td><td>字元指標區間</td><td>包含端點字串的指標範圍（例如 <code>"[2001:db8::1]:443"</code>）。</td><td>檢查 <code>ec == fast_io::parse_code::ok</code> 即可確認語法是否完全有效。</td></tr>
      <tr><td><code>hostname</code>、<code>port</code></td><td>主機名稱與埠號</td><td>傳給 <code>native_dns_file</code> 的主機名字串，以及傳給 <code>to_ip</code> 組合的連接埠號。</td><td>注意：外部網域查詢仰賴系統 DNS 與連網環境，離線沙盒測試環境不執行外部 DNS 請求。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong><code>parse_by_scan</code> 回傳 <code>{ptr, ec}</code>；<code>to_ip</code> 回傳可直接傳給 <code>tcp_connect</code> 的 <code>fast_io::ip</code> 結構。</div>
  <div class="throws"><strong>例外：</strong><code>parse_by_scan</code> 絕不拋出例外；<code>native_dns_file</code> 在主機名稱查詢失敗時拋出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="tcp-sockets">4. TCP 網路通訊端：<code>native_socket_file</code> 與 <code>iobuf_socket_file</code></h2>
<p>引入 <code>&lt;fast_io_device.h&gt;</code> 後，先在作用域內建立 <code>fast_io::net_service</code> 守護物件（確保 Windows Winsock 初始化，POSIX 下為零開銷），隨後用熟悉的串流介面監聽、接收與建立 TCP 連線：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::net_service service; // 於通訊端生命週期內保持存活
fast_io::native_socket_file listener(fast_io::tcp_listen(port));
fast_io::iobuf_socket_file  conn(fast_io::tcp_accept(listener));
fast_io::iobuf_socket_file  client(fast_io::tcp_connect(endpoint));
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>port</code></td><td><code>std::uint_least16_t</code></td><td>監聽繫結使用的 TCP 連接埠號（例如 <code>39481</code>）。</td><td><code>tcp_listen</code> 建立並繫結進入監聽狀態的原生通訊端控制碼。</td></tr>
      <tr><td><code>listener</code></td><td><code>native_socket_file</code></td><td>傳給 <code>fast_io::tcp_accept</code> 的監聽通訊端。</td><td>阻塞等待新用戶端連入並回傳已建立連線的通訊端控制碼。</td></tr>
      <tr><td><code>endpoint</code></td><td><code>ipv4</code> / <code>ipv6</code> / <code>ip</code></td><td>目標伺服器位址與連接埠（例如 <code>ipv4{{127, 0, 0, 1}, port}</code> 或 <code>to_ip(dns, port)</code>）。</td><td>包裝成 <code>iobuf_socket_file</code> 後即可直接使用 <code>io::println</code> 與 <code>io::scan</code> 收發，並在結束時呼叫 <code>conn.close()</code> 刷出尾端資料。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>回傳持有所有權的通訊端物件（<code>native_socket_file</code> 無緩衝，<code>iobuf_socket_file</code> 帶讀寫緩衝）。</div>
  <div class="throws"><strong>例外：</strong>繫結連接埠、建立連線、接收連線或網路收發失敗時拋出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="compiled-example">5. 完整本地範例（管道、子行程、IPv4/IPv6 與迴圈 TCP）</h2>
<p>以下程式已於本地透過 <code>g++ -std=c++26 -O2 -I include -pthread</code> 編譯並實際執行驗證（為確保離線測試可重現，本範例不發起外部網路 DNS 查詢）：</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_net_ipc_demo.cc">
#include <string>
#include <string_view>
#include <thread>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace ops = fast_io::operations;

int main()
{
	// 1. Anonymous pipe: iobuf_pipe
	{
		fast_io::iobuf_pipe pipe;
		io::println(pipe, "pipe-msg ", 2026);
		ops::output_stream_buffer_flush(pipe);
		pipe.handle.out().close(); // send EOF to reader
		std::string tag;
		int year{};
		io::scan(pipe, tag, year);
		io::println("pipe_read: ", tag, " ", year);
	}

	// 2. Spawning a child process with native_process and reading its stdout
	{
		fast_io::iobuf_pipe child_out;
		fast_io::native_process proc{
			"/usr/bin/echo",
			fast_io::native_process_args{"hello-from-child"},
			{},
			{fast_io::posix_dev_null(), child_out.handle, fast_io::err()},
			fast_io::process_mode::follow};
		child_out.handle.out().close();

		std::string word;
		io::scan(child_out, word);
		auto ec = wait(proc);
		io::println("child_out: ", word, " exit_code=", ec.wait_loc);
	}

	// 3. IPv4 / IPv6 formatting & parsing
	{
		fast_io::ipv4 v4{{127, 0, 0, 1}, 8080};
		fast_io::ipv6 v6{};
		std::string_view v6_txt = "[2001:db8::1]:443";
		auto [ptr, ec] = fast_io::parse_by_scan(
			v6_txt.data(), v6_txt.data() + v6_txt.size(),
			mnp::ip_scan_generic<mnp::ip_scan_default_flags>(v6));
		io::println("ipv4=", v4, " ipv6_ok=", (ec == fast_io::parse_code::ok), " ipv6=", v6);
	}

	// 4. Loopback TCP socket server + client via native_socket_file / iobuf_socket_file
	{
		fast_io::net_service service;
		constexpr std::uint_least16_t port = 39481;
		fast_io::native_socket_file listener(fast_io::tcp_listen(port));
		std::jthread server([&] {
			fast_io::iobuf_socket_file conn(fast_io::tcp_accept(listener));
			io::println(conn, "pong ", 77);
			conn.close();
		});
		fast_io::iobuf_socket_file client(fast_io::tcp_connect(fast_io::ipv4{{127, 0, 0, 1}, port}));
		std::string reply;
		int code{};
		io::scan(client, reply, code);
		io::println("loopback_tcp: ", reply, " ", code);
	}
}
</script>
<script type="text/x-code" data-lang="text" data-title="實際輸出（標準輸出）">
pipe_read: pipe-msg 2026
child_out: hello-from-child exit_code=0
ipv4=127.0.0.1:8080 ipv6_ok=1 ipv6=[2001:db8::1]:443
loopback_tcp: pong 77
</script>

<div class="callout note">
  <p class="callout-title">想了解底層原理？</p>
  <p>下一篇日常指南推薦：<a href="#/legacy">與 FILE* / iostream 互通</a>，學習如何在現有專案中漸進導入 <code>fast_io</code>。想深入了解 <code>native_socket_file</code>、<code>native_pipe</code> 與 <code>iobuf_pipe</code> 在系統控制碼層級中的定位，請參閱 <a href="#/device-layers">六層檔案棧：Win32 / NT / POSIX / FILE*</a>。</p>
</div>
`
});
