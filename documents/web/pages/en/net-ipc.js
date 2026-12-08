FIO.page('en', 'net-ipc', {
  title: 'Sockets, Pipes & Processes',
  lead: 'Communicate between streams and child processes using native_pipe, iobuf_pipe, and native_process, format and parse ipv4 and ipv6 endpoints, resolve addresses with to_ip, and run TCP servers/clients with native_socket_file and iobuf_socket_file.',
  badges: [
    { text: 'User Guide', kind: 'ok' },
    { text: 'Pipes, Processes & TCP', kind: 'info' }
  ],
  html: String.raw`
<h2 id="pipes">1. Anonymous Pipes: <code>native_pipe</code> &amp; <code>iobuf_pipe</code></h2>
<p>Pipes connect a writable output endpoint (<code>.out()</code>) to a readable input endpoint (<code>.in()</code>) in memory via OS pipe descriptors. Use <code>fast_io::native_pipe</code> for unbuffered OS reads/writes (or handing raw ends to child processes) and <code>fast_io::iobuf_pipe</code> when you want buffered <code>io::println</code> and <code>io::scan</code> directly on the pipe.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::native_pipe raw_pipe;   // raw_pipe.in() (read end), raw_pipe.out() (write end)
fast_io::iobuf_pipe  buf_pipe;   // buf_pipe.handle.in(), buf_pipe.handle.out()

buf_pipe.handle.out().close();   // signal EOF to readers waiting on the pipe
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Member / Helper</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>raw_pipe</code></td><td><code>native_pipe</code></td><td>Owns an unbuffered OS read/write pipe pair.</td><td>Access endpoints via <code>raw_pipe.in()</code> and <code>raw_pipe.out()</code>.</td></tr>
      <tr><td><code>buf_pipe</code></td><td><code>iobuf_pipe</code></td><td>Wraps <code>native_pipe</code> inside a buffered stream ready for <code>io::print</code> and <code>io::scan</code>.</td><td>Remember to flush pending writes with <code>output_stream_buffer_flush(buf_pipe)</code> before closing the write end.</td></tr>
      <tr><td><code>.out().close()</code></td><td>Method call</td><td>Closes the write end of the pipe cleanly.</td><td>Necessary before reading to EOF on the same thread so the reader sees end-of-file instead of blocking.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> RAII pipe handles closed automatically when leaving scope.</div>
  <div class="throws"><strong>Throws:</strong> Throws <code>fast_io::error</code> if pipe allocation, flushing, or closing fails.</div>
</div>
</div>

<h2 id="processes">2. Launching Child Processes (<code>native_process</code>)</h2>
<p><code>fast_io::native_process</code> launches executables without invoking an intermediate shell, wiring standard input, output, and error cleanly to files, <code>posix_dev_null()</code>, or pipe handles.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::native_process proc{
    executable_path,
    fast_io::native_process_args{arg1, arg2, ...},
    env_args,
    {stdin_dev, stdout_dev, stderr_dev},
    fast_io::process_mode::follow
};
auto status = fast_io::wait(proc); // status.wait_loc
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>executable_path</code></td><td>Path / string view</td><td>Path to the executable binary (for example <code>"/usr/bin/echo"</code>).</td><td>Executed directly without shell expansion.</td></tr>
      <tr><td><code>args</code></td><td><code>native_process_args</code></td><td>Command-line arguments passed after <code>argv[0]</code>.</td><td>Pass <code>{}</code> when no extra arguments are needed.</td></tr>
      <tr><td><code>env_args</code></td><td>Process environment</td><td>Custom environment list, or <code>{}</code> to inherit the parent process environment.</td><td>Empty braces <code>{}</code> keep current environment variables intact.</td></tr>
      <tr><td><code>{stdin_dev, stdout_dev, stderr_dev}</code></td><td>Stdio redirection trio</td><td>Handles such as <code>fast_io::posix_dev_null()</code>, <code>pipe.handle</code>, <code>fast_io::out()</code>, or <code>fast_io::err()</code>.</td><td>Close your local pipe write end in the parent after spawning so scanning stops at EOF when the child exits.</td></tr>
      <tr><td><code>mode</code></td><td><code>fast_io::process_mode</code></td><td>Optional mode flags; pass <code>fast_io::process_mode::follow</code> when the executable path may be a symbolic link.</td><td>Default mode omits <code>follow</code> and refuses symlinks like <code>/usr/bin/echo</code> &rarr; coreutils on Linux.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>fast_io::wait(proc)</code> waits for child exit and returns a status struct carrying <code>.wait_loc</code> (<code>0</code> on clean exit).</div>
  <div class="throws"><strong>Throws:</strong> Throws <code>fast_io::error</code> if spawning fails (missing executable, symlink blocked without <code>process_mode::follow</code>) or waiting fails.</div>
</div>
</div>

<h2 id="ip-and-dns">3. Formatting, Parsing &amp; Resolving IPv4 / IPv6 Addresses</h2>
<p>Construct <code>fast_io::ipv4</code> and <code>fast_io::ipv6</code> values directly, print them anywhere with <code>io::println</code>, parse user-supplied address strings without exceptions via <code>parse_by_scan</code> + <code>mnp::ip_scan_generic</code>, or convert DNS entries with <code>to_ip</code>.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::ipv4 v4{{127, 0, 0, 1}, port};
fast_io::ipv6 v6{};

auto [ptr, ec] = fast_io::parse_by_scan(
    first, last, fast_io::mnp::ip_scan_generic<fast_io::mnp::ip_scan_default_flags>(v6));

// DNS resolution (needs system/network DNS resolver):
fast_io::native_dns_file dns(hostname);
fast_io::ip resolved = fast_io::to_ip(dns, port); // or fast_io::to_ip_address(dns)
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>{a,b,c,d}, port</code></td><td>Octets + port</td><td>4 IPv4 octets and <code>std::uint_least16_t</code> port number (e.g., <code>8080</code>).</td><td>Prints automatically as <code>127.0.0.1:8080</code> via <code>io::println</code>.</td></tr>
      <tr><td><code>first, last</code></td><td>Character range</td><td>Input pointers covering an endpoint string such as <code>"[2001:db8::1]:443"</code>.</td><td>Compare <code>ec == fast_io::parse_code::ok</code> to verify syntax safely.</td></tr>
      <tr><td><code>hostname</code>, <code>port</code></td><td>Host string + port</td><td>Hostname passed to <code>native_dns_file</code> and TCP/UDP port passed to <code>to_ip</code>.</td><td>Note: resolving external domain names needs working DNS/network connectivity (not run in offline sandboxes).</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>parse_by_scan</code> returns <code>{ptr, ec}</code>; <code>to_ip</code> returns <code>fast_io::ip</code> ready for <code>tcp_connect</code>.</div>
  <div class="throws"><strong>Throws:</strong> <code>parse_by_scan</code> is non-throwing; <code>native_dns_file</code> throws <code>fast_io::error</code> if hostname lookup fails.</div>
</div>
</div>

<h2 id="tcp-sockets">4. TCP Sockets: <code>native_socket_file</code> &amp; <code>iobuf_socket_file</code></h2>
<p>Include <code>&lt;fast_io_device.h&gt;</code>, instantiate a scoped <code>fast_io::net_service</code> guard (essential for portable Winsock initialization on Windows and zero-cost on POSIX), then listen, accept, and connect over TCP with normal stream I/O:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::net_service service; // keep alive while sockets are active
fast_io::native_socket_file listener(fast_io::tcp_listen(port));
fast_io::iobuf_socket_file  conn(fast_io::tcp_accept(listener));
fast_io::iobuf_socket_file  client(fast_io::tcp_connect(endpoint));
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>port</code></td><td><code>std::uint_least16_t</code></td><td>TCP port to bind and listen on (for example <code>39481</code>).</td><td><code>tcp_listen</code> opens a bound listening socket handle.</td></tr>
      <tr><td><code>listener</code></td><td><code>native_socket_file</code></td><td>Listening socket passed to <code>fast_io::tcp_accept</code>.</td><td>Blocks until an incoming connection arrives and hands back the accepted socket handle.</td></tr>
      <tr><td><code>endpoint</code></td><td><code>ipv4</code> / <code>ipv6</code> / <code>ip</code></td><td>Destination address + port (e.g., <code>ipv4{{127, 0, 0, 1}, port}</code> or <code>to_ip(dns, port)</code>).</td><td>Wrapping the socket in <code>iobuf_socket_file</code> enables buffered <code>io::println</code> and <code>io::scan</code>; call <code>conn.close()</code> to flush and finish cleanly.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Owning socket objects (<code>native_socket_file</code> unbuffered, <code>iobuf_socket_file</code> buffered).</div>
  <div class="throws"><strong>Throws:</strong> Throws <code>fast_io::error</code> on bind/connect/accept failure or socket I/O errors.</div>
</div>
</div>

<h2 id="compiled-example">5. Complete Local Example (Pipes, Child Process, IPv4/IPv6 &amp; Loopback TCP)</h2>
<p>Compiled and executed locally with <code>g++ -std=c++26 -O2 -I include -pthread</code> (external DNS hostname queries are omitted in offline test runs):</p>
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
<script type="text/x-code" data-lang="text" data-title="Observed output (stdout)">
pipe_read: pipe-msg 2026
child_out: hello-from-child exit_code=0
ipv4=127.0.0.1:8080 ipv6_ok=1 ipv6=[2001:db8::1]:443
loopback_tcp: pong 77
</script>

<div class="callout note">
  <p class="callout-title">Want to know how it works?</p>
  <p>Next up in the User Guide: <a href="#/legacy">Interop with FILE* / iostream</a> to share files with legacy C/C++ codebases. Curious how <code>native_socket_file</code>, <code>native_pipe</code>, and <code>iobuf_pipe</code> sit on the <code>fast_io</code> OS handle hierarchy? See <a href="#/device-layers">File &amp; Device Stack Layers</a>.</p>
</div>
`
});
