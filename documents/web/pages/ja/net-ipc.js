FIO.page('ja', 'net-ipc', {
  title: 'ソケット・パイプ・プロセス',
  lead: 'native_pipe・iobuf_pipe・native_process によるプロセス間パイプ通信、ipv4 / ipv6・parse_by_scan・to_ip を使ったアドレス整形・解析と DNS 解決、さらに native_socket_file と iobuf_socket_file による TCP サーバ／クライアント実装を解説します。',
  badges: [
    { text: 'ユーザーガイド', kind: 'ok' },
    { text: 'パイプ・プロセス・TCP', kind: 'info' }
  ],
  html: String.raw`
<h2 id="pipes">1. 匿名パイプ：<code>native_pipe</code> と <code>iobuf_pipe</code></h2>
<p>パイプは OS が提供する 1 組の記述子を通じて書き込み端（<code>.out()</code>）から読み込み端（<code>.in()</code>）へデータを渡します。非バッファの OS パイプ端を子プロセスへ渡したいときは <code>fast_io::native_pipe</code> を、パイプ上でそのままバッファ付きの <code>io::println</code> と <code>io::scan</code> を使いたいときは <code>fast_io::iobuf_pipe</code> を選びます。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::native_pipe raw_pipe;   // raw_pipe.in()（読取端）、raw_pipe.out()（書込端）
fast_io::iobuf_pipe  buf_pipe;   // buf_pipe.handle.in()、buf_pipe.handle.out()

buf_pipe.handle.out().close();   // 書込端を閉じて読取側に EOF を通知する
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>メンバ / 補助操作</th><th>種別</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>raw_pipe</code></td><td><code>native_pipe</code></td><td>非バッファの OS 匿名パイプ（読取端／書込端ペア）を所有します。</td><td><code>raw_pipe.in()</code> と <code>raw_pipe.out()</code> で各端へアクセスできます。</td></tr>
      <tr><td><code>buf_pipe</code></td><td><code>iobuf_pipe</code></td><td><code>native_pipe</code> を入出力バッファでラップし、<code>io::print</code> と <code>io::scan</code> を直接利用可能にします。</td><td>書込端を閉じる前に <code>output_stream_buffer_flush(buf_pipe)</code> でバッファ内容を送り出してください。</td></tr>
      <tr><td><code>.out().close()</code></td><td>クローズメソッド</td><td>パイプの書き込み端ハンドルを閉じます。</td><td>同じプロセスから読み取って EOF で終了させるには、事前に書込端を閉じてブロックを防ぐ必要があります。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>スコープ終了時に残りの記述子を自動解放する所有型 RAII パイプハンドル。</div>
  <div class="throws"><strong>例外：</strong>パイプ生成、フラッシュ、またはクローズに失敗すると <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<h2 id="processes">2. 子プロセスの起動と待機 (<code>native_process</code>)</h2>
<p><code>fast_io::native_process</code> はシェルを経由せず実行ファイルを直接起動し、子プロセスの標準入力・標準出力・標準エラーをファイル、<code>posix_dev_null()</code>、またはパイプへ接続します。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::native_process proc{
    executable_path,
    fast_io::native_process_args{arg1, arg2, ...},
    env_args,
    {stdin_dev, stdout_dev, stderr_dev},
    fast_io::process_mode::follow
};
auto status = fast_io::wait(proc); // status.wait_loc に終了ステータスを格納
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>executable_path</code></td><td>実行ファイルパス</td><td>起動するバイナリのパス文字列（例：<code>"/usr/bin/echo"</code>）。</td><td>シェル展開を介さず直接 OS で起動されるため安全です。</td></tr>
      <tr><td><code>args</code></td><td><code>native_process_args</code></td><td><code>argv[0]</code> に続けて渡すコマンドライン引数リスト。</td><td>追加引数が不要なときは空の波括弧 <code>{}</code> を渡します。</td></tr>
      <tr><td><code>env_args</code></td><td>環境変数リスト</td><td>任意の環境変数配列、または親プロセスの環境を継承する <code>{}</code>。</td><td>空の <code>{}</code> を渡すと現在の環境変数がそのまま引き継がれます。</td></tr>
      <tr><td><code>{stdin_dev, stdout_dev, stderr_dev}</code></td><td>標準入出力のリダイレクト 3 要素</td><td><code>fast_io::posix_dev_null()</code>、<code>pipe.handle</code>、<code>fast_io::out()</code>、<code>fast_io::err()</code> などのハンドル。</td><td>子プロセス起動後、親側に残るパイプの不要な書込端を閉じると、子プロセス終了時に読取側で EOF を検出できます。</td></tr>
      <tr><td><code>mode</code></td><td><code>fast_io::process_mode</code></td><td>省略可能な起動モードフラグ。実行パスがシンボリックリンクの可能性がある場合（例：Linux の <code>/usr/bin/echo</code>）は <code>fast_io::process_mode::follow</code> を指定します。</td><td>既定モードではシンボリックリンクを追跡しないため、リンク先の起動がエラーになります。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>fast_io::wait(proc)</code> は子プロセス終了まで待機し、<code>.wait_loc</code>（正常終了時は <code>0</code>）を持つ構造体を返します。</div>
  <div class="throws"><strong>例外：</strong>実行ファイルが見つからない場合や <code>process_mode::follow</code> なしでシンボリックリンクを指定した場合、または待機失敗時に <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<h2 id="ip-and-dns">3. IPv4 / IPv6 アドレスの書式化・パース・名前解決</h2>
<p><code>fast_io::ipv4</code> や <code>fast_io::ipv6</code> を直接構築して <code>io::println</code> で出力したり、例外を送出しない <code>parse_by_scan</code> + <code>mnp::ip_scan_generic</code> でエンドポイント文字列を解析したり、<code>native_dns_file</code> と <code>to_ip</code> でホスト名を解決したりできます。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::ipv4 v4{{127, 0, 0, 1}, port};
fast_io::ipv6 v6{};

auto [ptr, ec] = fast_io::parse_by_scan(
    first, last, fast_io::mnp::ip_scan_generic<fast_io::mnp::ip_scan_default_flags>(v6));

// DNS 名前解決（ネットワークおよび DNS リゾルバが利用可能な環境で使用）：
fast_io::native_dns_file dns(hostname);
fast_io::ip resolved = fast_io::to_ip(dns, port); // または fast_io::to_ip_address(dns)
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>{a,b,c,d}, port</code></td><td>4 オクテット + ポート番号</td><td>IPv4 の 4 バイトと <code>std::uint_least16_t</code> ポート番号（例：<code>8080</code>）。</td><td><code>io::println</code> へ渡すと <code>127.0.0.1:8080</code> の形式でそのまま出力されます。</td></tr>
      <tr><td><code>first, last</code></td><td>文字ポインタ区間</td><td>アドレス文字列（例：<code>"[2001:db8::1]:443"</code>）を指す先頭・終端ポインタ。</td><td><code>ec == fast_io::parse_code::ok</code> を判定すれば例外なしで構文検証できます。</td></tr>
      <tr><td><code>hostname</code>、<code>port</code></td><td>ホスト名とポート番号</td><td><code>native_dns_file</code> に渡すホスト名と、<code>to_ip</code> で組み合わせるポート番号。</td><td>注：外部ドメイン名の解決には動作中の DNS とネットワーク接続が必要です（オフライン環境では実行しません）。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>parse_by_scan</code> は <code>{ptr, ec}</code> を返し、<code>to_ip</code> は <code>tcp_connect</code> にそのまま渡せる <code>fast_io::ip</code> を返します。</div>
  <div class="throws"><strong>例外：</strong><code>parse_by_scan</code> は非送出（no-throw）であり、<code>native_dns_file</code> は名前解決に失敗した場合に <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<h2 id="tcp-sockets">4. TCP ソケット：<code>native_socket_file</code> と <code>iobuf_socket_file</code></h2>
<p><code>&lt;fast_io_device.h&gt;</code> をインクルードし、スコープ内で <code>fast_io::net_service</code> ガードを生成します（Windows Winsock 初期化の移植性を確保し、POSIX ではゼロコストです）。その後は通常のストリーム入出力と同様に待ち受け・接続・送受信を行えます：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::net_service service; // ソケット使用中は生存させておく
fast_io::native_socket_file listener(fast_io::tcp_listen(port));
fast_io::iobuf_socket_file  conn(fast_io::tcp_accept(listener));
fast_io::iobuf_socket_file  client(fast_io::tcp_connect(endpoint));
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>port</code></td><td><code>std::uint_least16_t</code></td><td>バインドして接続を待ち受ける TCP ポート番号（例：<code>39481</code>）。</td><td><code>tcp_listen</code> はバインド済みの待ち受け用ソケットを開きます。</td></tr>
      <tr><td><code>listener</code></td><td><code>native_socket_file</code></td><td><code>fast_io::tcp_accept</code> へ渡す待ち受けソケット。</td><td>着信接続が来るまで待機し、接続確立済みのソケットハンドルを返します。</td></tr>
      <tr><td><code>endpoint</code></td><td><code>ipv4</code> / <code>ipv6</code> / <code>ip</code></td><td>接続先アドレスとポート（<code>ipv4{{127, 0, 0, 1}, port}</code> や <code>to_ip(dns, port)</code> など）。</td><td><code>iobuf_socket_file</code> で包めば <code>io::println</code> や <code>io::scan</code> が使え、<code>conn.close()</code> でバッファをフラッシュして閉じられます。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>所有型ソケットオブジェクト（<code>native_socket_file</code> は非バッファ、<code>iobuf_socket_file</code> はバッファ付き）。</div>
  <div class="throws"><strong>例外：</strong>bind・connect・accept またはソケット送受信に失敗した場合に <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<h2 id="compiled-example">5. ローカル検証済みサンプル（パイプ・子プロセス・IPv4/IPv6・ループバック TCP）</h2>
<p><code>g++ -std=c++26 -O2 -I include -pthread</code> を用いてローカル環境でコンパイル・実行し、出力を確認済みです（オフライン再現性のため外部 DNS 問い合わせは含めていません）：</p>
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
<script type="text/x-code" data-lang="text" data-title="実測出力（標準出力）">
pipe_read: pipe-msg 2026
child_out: hello-from-child exit_code=0
ipv4=127.0.0.1:8080 ipv6_ok=1 ipv6=[2001:db8::1]:443
loopback_tcp: pong 77
</script>

<div class="callout note">
  <p class="callout-title">内部の仕組みを知りたい方へ</p>
  <p>次のユーザーガイド：<a href="#/legacy">FILE* / iostream 連携</a> で既存の C/C++ コードとの共存方法を学びます。<code>native_socket_file</code>・<code>native_pipe</code>・<code>iobuf_pipe</code> が OS ハンドル階層の中でどう位置づけられるかは <a href="#/device-layers">6 層ファイルスタックとハンドル変換</a> をご覧ください。</p>
</div>
`
});
