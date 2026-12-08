FIO.page('ja', 'buffers', {
  title: 'バッファ付きファイルとストリーム',
  lead: '非バッファの native_file とバッファ付きの obuf_file・ibuf_file・iobuf_file の使い分け、自動フラッシュと明示的な output_stream_buffer_flush のタイミング、lockable ストリームによるスレッド安全な行出力、RAM バッファビューでのゼロ確保読み書きを解説します。',
  badges: [
    { text: 'ユーザーガイド', kind: 'ok' },
    { text: 'インタラクティブアニメ', kind: 'info' }
  ],
  html: String.raw`
<h2 id="buffered-vs-unbuffered">1. バッファ付きと非バッファ：どちらを選ぶべきか？</h2>
<p>非バッファの <code>fast_io::native_file</code> や <code>fast_io::out()</code> に小さな書き込みを繰り返すと、その都度 OS のシステムコールが発行されます。数十万個の短い数値を出力したり巨大なテキストファイルをトークン単位で解析したりする場合は、システムコールのオーバーヘッドが書式処理そのものを大きく上回ります。<code>obuf_file</code>、<code>ibuf_file</code>、<code>iobuf_file</code> を使うと、ユーザー空間の高速メモリバッファにまとめてから大きなブロック単位で OS とやり取りできます。</p>
<div class="table-wrap">
<table>
  <thead><tr><th>デバイス型</th><th>入出力方向とバッファリング</th><th>最適な利用シーン</th></tr></thead>
  <tbody>
    <tr><td><code>fast_io::native_file</code></td><td>OS ハンドル直結（ユーザー空間バッファなし）</td><td>ランダム位置アクセス（<code>pprint</code> / <code>pscan</code>）、境界付きファイル領域、即時出力したいトレースログ、一括大ブロック転送。</td></tr>
    <tr><td><code>fast_io::obuf_file</code></td><td>出力用メモリバッファ付き</td><td>アプリケーションログ、CSV/JSON レポート生成、大量の順次 <code>io::println</code> レコード書き出し。</td></tr>
    <tr><td><code>fast_io::ibuf_file</code></td><td>先読み入力メモリバッファ付き</td><td>設定ファイルや巨大テキストの行単位スキャン、<code>io::scan</code> による高スループット読み込み。</td></tr>
    <tr><td><code>fast_io::iobuf_file</code></td><td>入力・出力両方にバッファ付き</td><td>一時作業ファイル（<code>fast_io::io_temp</code>）や、書き出しフェーズ後にフラッシュ・巻き戻しして読み直す処理。</td></tr>
  </tbody>
</table>
</div>

<h2 id="flush-lifecycle">2. 自動フラッシュと明示的フラッシュ (<code>output_stream_buffer_flush</code>)</h2>
<p>バッファ付き出力ストリームへ書き込んだデータはすぐにはファイル記述子へ書き出されず、次の 3 つのいずれかが起きるまでユーザー空間の RAM バッファ内に蓄えられます：</p>
<ol class="steps">
  <li><strong>バッファ容量が満杯になったとき</strong>：次の書き込みが残り空き容量に収まらない場合、<code>fast_io</code> は現在蓄積しているブロックを下位の OS ハンドルへ自動フラッシュしてから書き込みを続けます。</li>
  <li><strong>明示的にフラッシュ関数を呼んだとき</strong>：同一プロセス内ですぐに <code>file_size</code> で長さを測りたいとき、パイプ経由で子プロセスにデータを届けたいとき、または <code>iobuf_file</code> を書き込みから読み込みへ切り替える直前に <code>fast_io::operations::output_stream_buffer_flush(bf)</code> を呼び出します。</li>
  <li><strong>クローズ時またはスコープ離脱による破棄時</strong>：明示的に <code>bf.close()</code> を呼んだ場合（書き込みエラーを例外として捕捉可能）やデストラクタ実行時に、残りの未送信バイトをすべてフラッシュしてから OS ハンドルを閉じます。</li>
</ol>

<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::operations::output_stream_buffer_flush(OutStream &&out);
void fast_io::operations::io_stream_rewind_bytes(SeekableHandle &&handle);

// 定型パターン：iobuf_file を書き込みから読み込みへ切り替える際はフラッシュ後に内部ハンドルを巻き戻す
fast_io::operations::output_stream_buffer_flush(iob);
fast_io::operations::io_stream_rewind_bytes(iob.handle);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>out</code></td><td>バッファ付き出力ストリーム</td><td><code>obuf_file</code>、<code>iobuf_file</code>、<code>obuf_file_lockable</code>、またはカスタムの <code>basic_io_buffer</code>。</td><td>ファイルを閉じずに、現在 RAM バッファ上に残っている未出力バイトだけを下位ハンドルへ書き出します。</td></tr>
      <tr><td><code>handle</code></td><td>シーク可能な内部ハンドル</td><td>ストリームが内部に保持しているネイティブハンドル（例：<code>iob.handle</code>）。</td><td><code>io_stream_rewind_bytes(iob.handle)</code> の前に必ず出力バッファをフラッシュし、すべての書き込みが反映された状態で先頭へ戻します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>どちらも <code>void</code> です。呼び出し直後から下位ハンドル経由で最新データを参照できます。</div>
  <div class="throws"><strong>例外：</strong>OS への書き込みまたはシーク位置変更に失敗した場合に <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<h2 id="visual-anim">3. バッファ蓄積とオーバーフロー自動フラッシュのアニメーション</h2>
<p>容量 8 バイトの出力バッファが <code>"FAST_IO=12345"</code> をどう扱うかを確認できます。最初の 8 バイトはすべて RAM バッファ内に収まり（ディスク書き込みシステムコールは 0 回）、9 バイト目の書き込みで 8 バイト分の自動フラッシュが走り、残りの <code>"12345"</code> は明示的フラッシュまたはクローズまでバッファに残ります：</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"print-buffered","value":"FAST_IO=12345","bufSize":8}'></div>

<h2 id="thread-safe-and-views">4. スレッド安全なロック付きストリームとゼロ確保 RAM ビュー</h2>
<p>複数のワーカースレッドから同じログファイルへ同時に書き込む場合は、<code>obuf_file</code> の代わりに <code>fast_io::obuf_file_lockable</code>（同様に <code>ibuf_file_lockable</code>、<code>iobuf_file_lockable</code>）を使います。すべての <code>io::print</code> / <code>io::println</code> 呼び出しでレコード全体が完了するまで内蔵ミューテックスを保持するため、行の途中で出力が混ざりません。</p>
<p>ディスク上のファイルを使わず、呼び出し側が用意したスタック配列や既確保バッファへ直接フォーマット・パースを行いたい場合は <code>fast_io::obuffer_view</code> と <code>fast_io::ibuffer_view</code> を利用してください。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// スレッド安全なロック付きファイルストリーム（<fast_io_device.h> をインクルード）：
fast_io::obuf_file_lockable log(path_or_tag, open_mode...);
fast_io::ibuf_file_lockable  locked_in(path_or_tag, open_mode...);
fast_io::iobuf_file_lockable locked_io(path_or_tag, open_mode...);

// 呼び出し側所有 RAM を包むゼロ確保順次ストリームビュー（<fast_io.h> のみで利用可能）：
fast_io::obuffer_view obv(char *first, char *last);
fast_io::ibuffer_view ibv(char const *first, char const *last);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>path_or_tag</code></td><td>ファイルパスまたは <code>fast_io::io_temp</code></td><td>通常の <code>obuf_file</code> / <code>ibuf_file</code> / <code>iobuf_file</code> と同じコンストラクタ引数。</td><td>読み取り・出力・フラッシュ時に自動でロックを取得します。内部ファイルは <code>log.handle.handle</code> で参照できます。</td></tr>
      <tr><td><code>open_mode...</code></td><td>省略可能なモードと権限</td><td><code>fast_io::open_mode</code> ビットマスクと省略可能な <code>fast_io::perms</code>。</td><td>省略時は非ロック版と同一の既定モードで開かれます。</td></tr>
      <tr><td><code>first, last</code></td><td>ポインタ区間</td><td>呼び出し側バッファの半開区間 <code>[first, last)</code>。</td><td>書き込まれた内容は <code>obv.cbegin(), obv.cend()</code> または <code>obv.data(), obv.size()</code> で取り出せます。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>ロック機構を備えた所有ファイルストリーム、または非所有の RAM ストリームビューを生成します。</div>
  <div class="throws"><strong>例外：</strong>ロック付きストリームはファイル開閉や OS I/O 失敗時に <code>fast_io::error</code> を送出し、RAM ビューは容量超過や EOF 超過スキャン時に送出します。</div>
</div>
</div>

<h2 id="compiled-example">5. コンパイル＆実行済みサンプル</h2>
<p><code>g++ -std=c++26 -O2 -I include -pthread</code> でコンパイル・実行して確認済みです：</p>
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
<script type="text/x-code" data-lang="text" data-title="実測出力（標準出力）">
after 'FAST_': buffered=5 on_disk=0
after 'IO=': buffered=8 on_disk=0
after '12345': buffered=5 on_disk=8
after flush: buffered=0 on_disk=13
iobuf_file scan: port=8080
locked_bytes=76
ram_views: 99+100=199
</script>

<div class="callout note">
  <p class="callout-title">内部の仕組みを知りたい方へ</p>
  <p>次のユーザーガイド：<a href="#/transcode">文字コード変換と改行</a> で UTF・GB18030・Base64・改行コードの変換を学びます。内部の 3 ポインタ状態機械（<code>buffer_begin</code> / <code>buffer_curr</code> / <code>buffer_end</code>）やストリーム正規化の仕組みについては <a href="#/stream">S · ストリームモデルとバッファリング</a> をご覧ください。</p>
</div>
`
});
