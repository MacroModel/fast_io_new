FIO.page('ja', 'tut-async', {
  title: '非同期 I/O ガイド',
  lead: '任意のファイル、バッファ、領域を fast_io::mnp::async(...) でラップし、I/O 呼び出しを書き換えることなく .get()、co_await、wait_all で非同期実行します。',
  badges: [
    { text: 'ユーザーガイド', kind: 'info' },
    { text: 'mnp::async', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="when-async">1. <code>mnp::async</code> を使うタイミング</h2>
<p>普段利用する <code>io::println</code>、<code>io::pprint</code>、<code>io::rprint</code>、<code>io::scan</code>、<code>io::pscan</code>、<code>io::transmit</code> はデフォルトで同期的に動作します。ディスクやネットワークの待機時間を CPU 計算と重ねたい場合、複数の位置指定読み取りを並列発行したい場合、あるいは C++20 コルーチン内で中断・再開したい場合は、対象デバイスやストリームを <code>fast_io::mnp::async(...)</code> でラップします。</p>
<p>ラップしても引数の順序や書式ルールは変わりません。即座に <code>void</code> やオフセットを返す代わりに、待機可能なタスクハンドル <code>fast_io::async::task&lt;R&gt;</code> を返します。このタスクは <code>.get()</code> を呼ぶか、コルーチン内で <code>co_await</code> するか、<code>fast_io::async::wait_all</code> へ渡した時点で開始・完了します。</p>

<h2 id="interactive-demo">2. インタラクティブ非同期実行デモ</h2>
<p>下のウィジェットで位置指定書き込み、コルーチン中断、<code>wait_all</code> バッチ読み取り、変換転送のシナリオを切り替え、OS カーネルのリングキュー（<code>io_uring</code> / <code>IoRing</code>）とスレッドプールフォールバックの動作を確認できます:</p>
<div class="fio-widget" data-widget="async-anim" data-config='{"scenario":"positioned"}'></div>

<h2 id="core-calls">3. 主な非同期呼び出しとパラメータ</h2>

<h3 id="api-mnp-async">3.1 <code>mnp::async</code> によるターゲットのラップ</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// ファイル、バッファビュー、メモリ領域、またはトランスコーダをラップ:
auto task1 = fast_io::io::println(fast_io::mnp::async(file), "status=", 200);
auto task2 = fast_io::io::pprint(fast_io::mnp::async(file), fast_io::mnp::beg(0), "HDR");
auto task3 = fast_io::io::rprint(fast_io::mnp::async(reg), 0u, "item=", 42);
auto task4 = fast_io::io::scan(fast_io::mnp::async(in_buf), word);
auto task5 = fast_io::io::transmit(fast_io::mnp::async(src), fast_io::mnp::async(dst));
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型</th><th>渡す値</th><th>補足・制限</th></tr></thead>
    <tbody>
      <tr><td><code>target</code></td><td>ファイル、バッファ、領域、またはトランスコーダ</td><td><code>mnp::async(target)</code> へ左辺値（完了まで借用を維持）を渡すか、右辺値をムーブします。</td><td>借用した左値は <code>.get()</code>、<code>co_await</code>、<code>wait_all</code> が完了するまで生存させてください。</td></tr>
      <tr><td><code>pos</code> / <code>off, anchor</code></td><td><code>fast_io::intfpos_t</code>、<code>fpos</code>、または <code>mnp::beg</code>/<code>cur</code>/<code>end</code></td><td>位置指定（<code>pprint</code>/<code>pscan</code>）は非負整数、<code>mnp::beg(n &ge; 0)</code>、<code>mnp::cur(n)</code>、<code>mnp::end(n)</code> を受け付けます。領域指定（<code>rprint</code>）は <code>beg(&ge; 0)</code> と <code>end(&le; 0)</code> のみ許可されます。</td><td>位置指定の <code>mnp::cur(n)</code> はストリームの現在カーソルからの相対位置を読み書きし、<strong>元のカーソル位置を移動しません</strong>。領域にはカーソルがないため、<code>cur</code> はコンパイルエラー、実行時の正の <code>mnp::end(+n)</code> は <code>fast_io::error (Invalid argument)</code> を送出します。</td></tr>
      <tr><td><code>args...</code> / <code>targets...</code></td><td>出力値およびスキャン先変数</td><td>同期呼び出しと同じ書式引数・マニピュレータ・格納先変数。</td><td><code>io::transmit</code> は送信側のみ・受信側のみ・両側いずれにも <code>mnp::async</code> を適用できます。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値:</strong> 対応する同期呼び出しと同じ結果型を持つ待機可能タスクを返します（<code>println</code>/<code>scan</code> は <code>void</code>、<code>pprint</code>/<code>pscan</code> は <code>fast_io::intfpos_t</code>、<code>rprint</code> は <code>std::size_t</code>、<code>transmit</code> は <code>fast_io::transmit_result</code>）。</div>
  <div class="throws"><strong>エラー:</strong> ラップ自体は例外を投げません。I/O 失敗・パースエラー・不正な負オフセットや領域での正の <code>end</code> オフセットは、<code>.get()</code>、<code>co_await</code>、または <code>wait_all</code> 時に <code>fast_io::error</code> として送出されます。</div>
</div>
</div>

<h3 id="api-driving">3.2 タスクの駆動: <code>.get()</code>、<code>co_await</code>、<code>wait_all</code>、<code>invoke</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 1. 通常関数から同期的に待機:
auto end_off = fast_io::io::pprint(fast_io::mnp::async(file), 0, "ok").get();

// 2. fast_io::async::task<T> を返すコルーチン内で中断待機:
fast_io::async::task<std::size_t> write_job(fast_io::native_file &out);

// 3. 複数の非同期操作を1バッチとして並列待機:
fast_io::async::wait_all(op1, op2, op3);
fast_io::async::wait_all_range(ops.begin(), ops.end());

// 4. コルーチン内から CPU 重負荷処理をワーカースレッドへオフロード:
auto value = co_await fast_io::async::invoke([&] { return compute_hash(); });
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型</th><th>渡す値</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>op1, op2, ...</code></td><td>非同期操作ハンドルまたは <code>task&lt;T&gt;</code></td><td><code>wait_all(...)</code> に渡す任意個数の待機中タスク。</td><td>OS のリングキューがバッチ投入に対応していればシステムコールをまとめて発行します。</td></tr>
      <tr><td><code>first, last</code></td><td>イテレータまたはポインタ</td><td><code>wait_all_range</code> に渡す同種タスクの半開区間 <code>[first, last)</code>。</td><td>実行時にタスク数が決まるコンテナ処理に適しています。</td></tr>
      <tr><td><code>fn</code></td><td>呼び出し可能オブジェクト</td><td><code>fast_io::async::invoke(fn)</code> へ渡す引数なしの関数やラムダ。</td><td>ワーカースレッド上で実行され、<code>co_await</code> 可能な <code>fast_io::async::task&lt;R&gt;</code> を返します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値:</strong> <code>.get()</code> と <code>co_await</code> はタスク結果 <code>R</code> を返し、<code>wait_all</code> と <code>wait_all_range</code> は <code>void</code> を返します。</div>
  <div class="throws"><strong>エラー:</strong> 個別タスクや <code>invoke</code> コールバック内で発生した例外は、<code>.get()</code>、<code>co_await</code>、または <code>wait_all</code> からそのまま再送出されます。</div>
</div>
</div>

<h2 id="backends">4. カーネルリングとスレッドプール・フォールバックの選択</h2>
<p><code>fast_io</code> はプラットフォームとエンドポイント種別に応じて最適な実行バックエンドを自動選択するため、イベントループの手動初期化は不要です:</p>
<div class="table-wrap">
<table>
  <thead><tr><th>プラットフォーム</th><th>優先カーネル経路</th><th>自動フォールバック</th><th>無効化マクロ（任意）</th></tr></thead>
  <tbody>
    <tr><td>Linux</td><td><code>io_uring</code>（ソケット／パイプは <code>epoll</code>）</td><td>POSIX ワーカースレッドプール / <code>poll</code></td><td><code>&lt;fast_io.h&gt;</code> の前に <code>FAST_IO_DISABLE_IO_URING</code> または <code>FAST_IO_DISABLE_EPOLL</code> を定義</td></tr>
    <tr><td>Windows</td><td><code>IoRing</code> / IOCP / Registered I/O</td><td>Windows 弾性待機スレッド</td><td>IOCP 待機のみへ切り替える場合は <code>FAST_IO_DISABLE_NT_IORING</code> を定義</td></tr>
    <tr><td>macOS / BSD</td><td><code>kqueue</code></td><td>POSIX <code>poll</code> / ワーカースレッド</td><td><code>FAST_IO_DISABLE_KQUEUE</code> を定義</td></tr>
    <tr><td>シングルスレッド / フリースタンディング</td><td>協調型インラインスケジューラ</td><td><code>FAST_IO_DISABLE_ASYNC_WORKERS</code> 指定時はインライン実行</td><td><code>FAST_IO_DISABLE_ASYNC_WORKERS</code> を定義</td></tr>
  </tbody>
</table>
</div>
<p>コルーチンを明示的に独自の <code>fast_io::parallel::work_stealing_pool</code> へ切り替えて続行したい場合は、<code>fast_io::async::task</code> 内で <code>co_await fast_io::parallel::schedule_on(pool);</code> を呼び出します。</p>

<h2 id="verified-example">5. コンパイル検証済み完全コード（C++26）</h2>
<p>標準文字列ヘッダを併用する場合は、必ず <code>&lt;fast_io.h&gt;</code> より前に <code>&lt;string&gt;</code> と <code>&lt;string_view&gt;</code> をインクルードしてください。下記コードは <code>g++ -std=c++26 -O2 -I include -pthread</code> でコンパイル・実行検証済みです:</p>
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

	// 1. .get() による非同期ストリーム出力と位置指定パッチの同期待機
	io::println(mnp::async(file), "line1 42").get();

	// mnp::cur(0) は現在ストリームカーソル相対で書き込み、元のカーソルを動かさない
	auto before_cur = fast_io::operations::io_stream_seek_bytes(file, 0, fast_io::seekdir::cur);
	auto p_end = io::pprint(mnp::async(file), mnp::cur(0), "[PATCH]").get();
	auto after_cur = fast_io::operations::io_stream_seek_bytes(file, 0, fast_io::seekdir::cur);

	// 2. co_await と mnp::end(0) を使ったコルーチンタスク
	fast_io::native_file logf{fast_io::io_temp};
	auto tail_len = append_async_log(logf, 77).get();

	// 3. 領域向け非同期 rprint
	char rbuf[32]{};
	fast_io::ioregion_view reg{rbuf, sizeof(rbuf)};
	auto reg_len = io::rprint(mnp::async(reg), 0u, "A=100 B=200").get();

	// 4. ibuffer_view の非同期 scan と位置指定 pscan
	fast_io::ibuffer_view iv{rbuf, rbuf + reg_len};
	std::string k1;
	int v1{};
	io::scan(mnp::async(iv), k1).get();
	auto ps_end = io::pscan(mnp::async(logf), mnp::beg(4), v1).get();

	// 5. wait_all による並列非同期バッチ読み取り
	char chk1[7]{}, chk2[6]{};
	ax::wait_all(
		fast_io::operations::pread_all(mnp::async(file), 9, chk1, sizeof(chk1)),
		fast_io::operations::pread_all(mnp::async(logf), mnp::end(-6), chk2, sizeof(chk2))
	);

	// 6. バッファ間の非同期 transmit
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
<script type="text/x-code" data-lang="text" data-title="実行結果 (g++ -std=c++26 -O2 -pthread)">
before_cur=9 p_end=16 after_cur=9 tail_len=6 reg_len=11 k1=A=100 v1=77 ps_end=6 chk1=[PATCH] chk2=[TAIL] tx=11
</script>

<h2 id="pitfalls">6. よくある落とし穴</h2>
<ul>
  <li><strong><code>.get()</code> や <code>co_await</code> の呼び忘れ:</strong> <code>mnp::async(...)</code> の戻り値は遅延タスクのため、待機せずに破棄すると I/O 書き込みが完了しません。</li>
  <li><strong>ローカルバッファの早期破棄:</strong> 非同期操作から借用される文字列・配列・ファイルハンドルは、完了まで生存期間を保ってください。</li>
  <li><strong>領域ビューでの <code>mnp::cur</code> の誤用:</strong> 固定メモリ領域はストリームカーソルを持たないため、<code>io::rprint(mnp::async(reg), mnp::cur(0), ...)</code> はコンパイルエラーになります。領域には <code>mnp::beg(&ge; 0)</code> または非正の <code>mnp::end(&le; 0)</code> を使ってください。</li>
</ul>

<div class="callout note">
  <p class="callout-title">内部実装を知りたい方へ</p>
  <p>開発者ドキュメントの <a href="#/sync-async">非同期ポイントグラフと mnp::async</a> および <a href="#/async-backends">OS 非同期リングとユーザー空間ブリッジ</a> で、観測点の順序保証、<code>io_uring</code> / <code>IoRing</code> バッチ投入、コルーチンスケジューラの詳細を解説しています。</p>
</div>
`
});
