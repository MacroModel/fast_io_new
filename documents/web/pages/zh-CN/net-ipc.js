FIO.page('zh-CN', 'net-ipc', {
  title: '网络套接字、管道与子进程',
  lead: '使用 native_pipe、iobuf_pipe 与 native_process 搭建进程间管道通信，使用 ipv4 / ipv6、parse_by_scan 与 to_ip 格式化、解析及解析 DNS 地址，并借助 native_socket_file 和 iobuf_socket_file 编写可移植 TCP 服务端与客户端。',
  badges: [
    { text: '日常指南', kind: 'ok' },
    { text: '管道、子进程与 TCP', kind: 'info' }
  ],
  html: String.raw`
<h2 id="pipes">1. 匿名管道：<code>native_pipe</code> 与 <code>iobuf_pipe</code></h2>
<p>管道通过操作系统内置的一对描述符把可写端（<code>.out()</code>）连接到可读端（<code>.in()</code>）。需要无缓冲系统描述符或与子进程标准输入输出对接时选择 <code>fast_io::native_pipe</code>；希望直接在管道上使用带缓冲的 <code>io::println</code> 和 <code>io::scan</code> 时，使用 <code>fast_io::iobuf_pipe</code>。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::native_pipe raw_pipe;   // raw_pipe.in()（读取端）、raw_pipe.out()（写入端）
fast_io::iobuf_pipe  buf_pipe;   // buf_pipe.handle.in()、buf_pipe.handle.out()

buf_pipe.handle.out().close();   // 关闭写入端，向读取端发出 EOF 结束信号
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>成员 / 辅助操作</th><th>类别</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>raw_pipe</code></td><td><code>native_pipe</code></td><td>持有无缓冲操作系统匿名管道的读/写双端描述符。</td><td>通过 <code>raw_pipe.in()</code> 与 <code>raw_pipe.out()</code> 分别取得读、写端点。</td></tr>
      <tr><td><code>buf_pipe</code></td><td><code>iobuf_pipe</code></td><td>为 <code>native_pipe</code> 包装输入与输出内存缓冲，可直接传给 <code>io::print</code> 与 <code>io::scan</code>。</td><td>切记在关闭写入端前先调用 <code>output_stream_buffer_flush(buf_pipe)</code> 刷出缓冲内容。</td></tr>
      <tr><td><code>.out().close()</code></td><td>成员关闭方法</td><td>主动关闭管道的写入端描述符。</td><td>同进程单线程先写后读到 EOF 前必须关闭写端，否则读取端会一直阻塞等待更多输入。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>构造持有所有权的 RAII 管道对象，离开作用域时自动清理剩余描述符。</div>
  <div class="throws"><strong>异常：</strong>系统管道创建、刷新缓冲或关闭失败时抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="processes">2. 启动并等待子进程 (<code>native_process</code>)</h2>
<p><code>fast_io::native_process</code> 不经过任何中间 Shell，直接拉起可执行程序，并把子进程的标准输入、标准输出和标准错误精准绑定到管道、文件或 <code>posix_dev_null()</code>。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::native_process proc{
    executable_path,
    fast_io::native_process_args{arg1, arg2, ...},
    env_args,
    {stdin_dev, stdout_dev, stderr_dev},
    fast_io::process_mode::follow
};
auto status = fast_io::wait(proc); // status.wait_loc 为退出码信息
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类别</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>executable_path</code></td><td>可执行文件路径</td><td>待运行程序的路径字符串（如 <code>"/usr/bin/echo"</code>）。</td><td>直接由操作系统执行，不触发壳命令解释与注入风险。</td></tr>
      <tr><td><code>args</code></td><td><code>native_process_args</code></td><td>传给子进程的命令行参数列表（紧随程序名之后）。</td><td>无额外参数时传入空花括号 <code>{}</code> 即可。</td></tr>
      <tr><td><code>env_args</code></td><td>环境变量列表</td><td>自定义环境变量集合，或传入 <code>{}</code> 直接继承父进程当前环境变量。</td><td>传 <code>{}</code> 可原样继承当前进程环境。</td></tr>
      <tr><td><code>{stdin_dev, stdout_dev, stderr_dev}</code></td><td>标准流重定向三元组</td><td>如 <code>fast_io::posix_dev_null()</code>、<code>pipe.handle</code>、<code>fast_io::out()</code> 或 <code>fast_io::err()</code>。</td><td>父进程拉起子进程后应及时关闭本地不再使用的管道写端，以便扫描到子进程退出后的 EOF。</td></tr>
      <tr><td><code>mode</code></td><td><code>fast_io::process_mode</code></td><td>可选进程启动标志；若可执行路径可能是符号链接（如 Linux 上的 <code>/usr/bin/echo</code>），务必传入 <code>fast_io::process_mode::follow</code>。</td><td>默认模式不会跟随符号链接，直接启动链接目标会触发报错。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>fast_io::wait(proc)</code> 阻塞等待子进程结束并返回状态结构，<code>status.wait_loc</code> 为 <code>0</code> 表示正常退出。</div>
  <div class="throws"><strong>异常：</strong>可执行文件缺失、未设置 <code>process_mode::follow</code> 遇到符号链接或等待子进程失败时抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="ip-and-dns">3. 格式化、扫描与解析 IPv4 / IPv6 地址</h2>
<p>可以直接构造 <code>fast_io::ipv4</code> 与 <code>fast_io::ipv6</code> 地址端口结构并用 <code>io::println</code> 输出，也可以通过非抛异常的 <code>parse_by_scan</code> 搭配 <code>mnp::ip_scan_generic</code> 解析网络文本，或通过 <code>native_dns_file</code> 与 <code>to_ip</code> 解析域名：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::ipv4 v4{{127, 0, 0, 1}, port};
fast_io::ipv6 v6{};

auto [ptr, ec] = fast_io::parse_by_scan(
    first, last, fast_io::mnp::ip_scan_generic<fast_io::mnp::ip_scan_default_flags>(v6));

// 域名 DNS 解析（在具备网络与 DNS 服务的环境中使用）：
fast_io::native_dns_file dns(hostname);
fast_io::ip resolved = fast_io::to_ip(dns, port); // 或使用 fast_io::to_ip_address(dns)
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类别</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>{a,b,c,d}, port</code></td><td>四字节地址 + 端口</td><td>4 个 IPv4 字节分段加上 <code>std::uint_least16_t</code> 端口号（例如 <code>8080</code>）。</td><td>传给 <code>io::println</code> 会自动输出标准格式 <code>127.0.0.1:8080</code>。</td></tr>
      <tr><td><code>first, last</code></td><td>字符指针区间</td><td>包含终端字符串的指针范围（例如 <code>"[2001:db8::1]:443"</code>）。</td><td>判断 <code>ec == fast_io::parse_code::ok</code> 即可确认格式是否完全合法。</td></tr>
      <tr><td><code>hostname</code>、<code>port</code></td><td>主机名与端口</td><td>传给 <code>native_dns_file</code> 的域名字符串，以及传给 <code>to_ip</code> 组合的端口号。</td><td>注意：外部域名解析依赖系统 DNS 与联网环境，无网沙盒测试环境不会执行外部 DNS 请求。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>parse_by_scan</code> 返回 <code>{ptr, ec}</code>；<code>to_ip</code> 返回可直接传给 <code>tcp_connect</code> 的 <code>fast_io::ip</code> 结构。</div>
  <div class="throws"><strong>异常：</strong><code>parse_by_scan</code> 绝不抛出异常；<code>native_dns_file</code> 在主机名解析失败时抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="tcp-sockets">4. TCP 网络套接字：<code>native_socket_file</code> 与 <code>iobuf_socket_file</code></h2>
<p>包含 <code>&lt;fast_io_device.h&gt;</code> 后，先在作用域内创建 <code>fast_io::net_service</code> 守卫对象（用于兼容 Windows Winsock 初始化，POSIX 下零开销），随后用熟悉的流接口监听、接收并建立 TCP 连接：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::net_service service; // 在套接字生命周期内保持存活
fast_io::native_socket_file listener(fast_io::tcp_listen(port));
fast_io::iobuf_socket_file  conn(fast_io::tcp_accept(listener));
fast_io::iobuf_socket_file  client(fast_io::tcp_connect(endpoint));
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类别</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>port</code></td><td><code>std::uint_least16_t</code></td><td>监听绑定使用的 TCP 端口号（如 <code>39481</code>）。</td><td><code>tcp_listen</code> 创建并绑定进入监听状态的原生套接字句柄。</td></tr>
      <tr><td><code>listener</code></td><td><code>native_socket_file</code></td><td>传给 <code>fast_io::tcp_accept</code> 的监听套接字。</td><td>阻塞等待新客户端连入并返回一个已建立连接的会话套接字。</td></tr>
      <tr><td><code>endpoint</code></td><td><code>ipv4</code> / <code>ipv6</code> / <code>ip</code></td><td>目标服务器地址和端口（例如 <code>ipv4{{127, 0, 0, 1}, port}</code> 或 <code>to_ip(dns, port)</code>）。</td><td>包装成 <code>iobuf_socket_file</code> 后即可直接用 <code>io::println</code> 与 <code>io::scan</code> 收发，并在结束时调用 <code>conn.close()</code> 刷出末尾数据。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>返回持有所有权的套接字对象（<code>native_socket_file</code> 无缓冲，<code>iobuf_socket_file</code> 带读写缓冲）。</div>
  <div class="throws"><strong>异常：</strong>绑定端口、建连、接收连接或网络收发失败时抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="compiled-example">5. 完整本地示例（管道、子进程、IPv4/IPv6 与回环 TCP）</h2>
<p>以下程序已在本地通过 <code>g++ -std=c++26 -O2 -I include -pthread</code> 编译并实际运行验证（为保证离线测试可复现，本示例未发起外部网络 DNS 查询）：</p>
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
<script type="text/x-code" data-lang="text" data-title="实际输出（标准输出）">
pipe_read: pipe-msg 2026
child_out: hello-from-child exit_code=0
ipv4=127.0.0.1:8080 ipv6_ok=1 ipv6=[2001:db8::1]:443
loopback_tcp: pong 77
</script>

<div class="callout note">
  <p class="callout-title">想了解底层原理？</p>
  <p>下一篇日常指南推荐：<a href="#/legacy">与 FILE* / iostream 互操作</a>，学习如何在现有工程中渐进接入 <code>fast_io</code>。想深入了解 <code>native_socket_file</code>、<code>native_pipe</code> 与 <code>iobuf_pipe</code> 在系统句柄层次中的位置，请参阅 <a href="#/device-layers">六层文件栈：Win32 / NT / POSIX / FILE*</a>。</p>
</div>
`
});
