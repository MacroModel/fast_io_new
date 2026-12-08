FIO.page('ja', 'tut-positioned', {
  title: '位置指定アクセスと基準位置',
  lead: 'io::pprint、io::pprintln、io::pscan、operations::pfill、pread_all_bytes、pwrite_all_bytes を使い、順次ストリームカーソルを一切動かさずにファイル内の任意オフセットへランダム読み書きします。',
  badges: [
    { text: 'ユーザーガイド', kind: 'ok' },
    { text: 'インタラクティブアニメ', kind: 'info' }
  ],
  html: String.raw`
<h2 id="why-positioned">1. ストリームカーソルを動かさないランダムアクセス I/O</h2>
<p><code>io::print</code> や <code>io::scan</code> のような通常の順次操作は、ファイルハンドルの現在シーク位置を参照して前へ進めます。ファイルの先頭ヘッダを更新したいときや、末尾にトレーラーを書き足したいとき、あるいは複数箇所から独立にレコードをパースしたいときは、位置指定（P）操作を使います。呼び出しごとに明示的なバイト座標を受け取り、OS の位置指定システムコール（<code>pread</code> や <code>pwrite</code> など）へ直接変換されます。</p>
<p><code>fast_io::native_file</code> 上のすべての位置指定呼び出しには、日常利用で覚えておくべき 3 つの保証があります：</p>
<ul>
  <li><strong>ストリームカーソル不変</strong>：<code>io::pprint</code>、<code>io::pscan</code>、<code>operations::pfill</code> を呼んでも、次に実行する順次 <code>io::print</code> の書き込み位置は変わりません（<code>mnp::cur(n)</code> を使った場合も同様です）。</li>
  <li><strong>EOF を越えた拡張が可能</strong>：通常ファイルの末尾以降へ書き込むと、OS によってファイルサイズが自動的に拡張されます。</li>
  <li><strong>正確な終了オフセットを返す</strong>：書式付き／生バイトの位置指定操作は、最後に転送されたバイトの直後を指す絶対バイト位置を返します。</li>
</ul>

<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::intfpos_t fast_io::io::pprint(Dev &&dev, Pos pos, Args &&...args);
fast_io::intfpos_t fast_io::io::pprint(Dev &&dev, Off off, Anchor anchor, Args &&...args);

fast_io::intfpos_t fast_io::io::pprintln(Dev &&dev, Pos pos, Args &&...args);
fast_io::intfpos_t fast_io::io::pprintln(Dev &&dev, Off off, Anchor anchor, Args &&...args);

fast_io::intfpos_t fast_io::io::pscan(Dev &&dev, Pos pos, Targets &&...targets);
fast_io::intfpos_t fast_io::io::pscan(Dev &&dev, Off off, Anchor anchor, Targets &&...targets);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>dev</code></td><td>シーク可能デバイス</td><td><code>fast_io::native_file</code> や <code>posix_io_observer</code> などの位置指定対応ファイル／監視子。</td><td>呼び出し前後で順次シークカーソルは一切変更されません。</td></tr>
      <tr><td><code>pos</code></td><td>単一座標オブジェクト</td><td>非負整数（<code>0</code>、<code>12</code>）、<code>fast_io::fpos(off, anchor)</code>、<code>mnp::beg(n)</code>、<code>mnp::cur(n)</code>、または <code>mnp::end(n)</code>。</td><td>コンパイル時の負定数はコンパイルエラーになり、実行時の負オフセットは <code>fast_io::error</code> を送出します。</td></tr>
      <tr><td><code>off, anchor</code></td><td>オフセットと基準位置の組</td><td>符号付き整数 <code>off</code> と、<code>fast_io::seek_beg</code>／<code>seek_cur</code>／<code>seek_end</code> または実行時の <code>fast_io::seekdir</code> の組。</td><td>呼び出し時に絶対バイト位置へ解決されます（例：<code>-3, fast_io::seek_end</code> は EOF の 3 バイト前）。</td></tr>
      <tr><td><code>args...</code> / <code>targets...</code></td><td>出力値 / 走査先変数</td><td><code>pprint</code>/<code>pprintln</code> 用の出力引数、または <code>pscan</code> 用の変更可能な変数および <code>mnp::*_get</code> 修飾子。</td><td><code>pprintln</code> は同一書き込み内に <code>'\n'</code> を付加します。<code>pscan</code> は実際にパース消費したバイト分のみ終了位置を進めます。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>解決後の絶対終了バイト位置（<code>解決開始位置 + 転送バイト数</code>）を <code>fast_io::intfpos_t</code> として返すため、そのまま次の位置指定呼び出しへ連鎖できます。</div>
  <div class="throws"><strong>例外：</strong>解決された位置が負の場合に <code>fast_io::parse_code::invalid</code> と等しい <code>fast_io::error</code>（<code>"Invalid argument"</code>）を送出し、解析失敗時には <code>parse_code::end_of_file</code> / <code>invalid</code> などを送出します。</div>
</div>
</div>

<h2 id="anchors">2. 位置指定の基準位置（アンカー）と座標ルール</h2>
<p>すべての位置指定関数（<code>pprint</code>、<code>pprintln</code>、<code>pscan</code>、<code>pfill</code>、<code>pread_all_bytes</code>、<code>pwrite_all_bytes</code> および位置指定 transmit 系）は、単一座標 <code>pos</code> と 2 引数 <code>(off, anchor)</code> の両方を受け付けます：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>座標の書式</th><th>基準位置（アンカー）</th><th>ストリームカーソルへの影響</th><th>負のオフセットは可能か</th></tr></thead>
  <tbody>
    <tr><td><code>12</code>（素の整数）</td><td>ファイル先頭（<code>beg</code>）</td><td>カーソルを動かさない</td><td>静的な負数はコンパイルエラー、実行時の負数は <code>Invalid argument</code>（<code>parse_code::invalid</code>）を送出します。</td></tr>
    <tr><td><code>mnp::beg(n)</code></td><td>先頭から <code>n</code> バイト目</td><td>カーソルを動かさない</td><td><code>n &ge; 0</code> のみ。負定数はコンパイル時に拒否、実行時負値は <code>parse_code::invalid</code> を送出。</td></tr>
    <tr><td><code>mnp::cur(n)</code></td><td>現在ストリームカーソル <code>&plusmn; n</code></td><td><strong>カーソルを参照するだけで動かさない</strong></td><td>可能！<code>現在カーソル + n &ge; 0</code> を満たす範囲で負の <code>n</code> により現在位置の手前へアクセスしつつ、カーソル自体は移動しません。</td></tr>
    <tr><td><code>mnp::end(n)</code></td><td>現在 EOF <code>&plusmn; n</code></td><td>カーソルを動かさない</td><td>可能：<code>mnp::end(-4)</code> は EOF の 4 バイト前、<code>mnp::end(0)</code> は EOF 追記、<code>mnp::end(+n)</code> は EOF を越えて書き込みます。</td></tr>
    <tr><td><code>fast_io::fpos(off, anchor)</code> / <code>mnp::fpos</code></td><td>任意の基準位置（既定は <code>seek_beg</code>）</td><td>カーソルを動かさない</td><td>指定したアンカー（<code>seek_beg</code>、<code>seek_cur</code>、<code>seek_end</code>、または <code>seekdir</code>）のルールに従います。</td></tr>
    <tr><td><code>(off, fast_io::seek_beg | seek_cur | seek_end)</code></td><td>明示的な 2 引数形式</td><td>カーソルを動かさない</td><td>同じく最終的な解決オフセットが <code>&ge; 0</code> である必要があります。</td></tr>
  </tbody>
</table>
</div>

<div class="callout tip">
  <p class="callout-title">重要ポイント：<code>mnp::cur(n)</code> は順次カーソルを進めない</p>
  <p>たとえば <code>io::print(f, "0123456789")</code> で順次カーソルが <code>10</code> にある状態で <code>io::pprint(f, mnp::cur(-4), "ABCD")</code> を呼ぶと、<code>10 - 4 = 6</code> として範囲 <code>[6, 10)</code> に <code>"ABCD"</code> を書き込み <code>10</code> を返しますが、ファイル自体の順次カーソルは <strong>10 のまま動きません</strong>。直後に <code>io::print(f, "Z")</code> を実行するとバイト位置 <code>10</code> に <code>'Z'</code> が書かれ、ファイル内容は <code>012345ABCDZ</code> になります。</p>
</div>

<h2 id="raw-positioned">3. 任意位置へのバイト充填と非書式バイナリ読み書き</h2>
<p>バイナリヘッダの埋め込み、パディング領域のゼロ埋め、構造体用固定長ブロックの直接読み書きには <code>operations::pfill</code>、<code>operations::pread_all_bytes</code>、<code>operations::pwrite_all_bytes</code> を利用します：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::intfpos_t fast_io::operations::pfill(Dev &&dev, Pos pos, std::size_t count, std::byte fill_byte);
fast_io::intfpos_t fast_io::operations::pfill(Dev &&dev, Off off, Anchor anchor, std::size_t count, std::byte fill_byte);

fast_io::intfpos_t fast_io::operations::pread_all_bytes(Dev &&dev, Pos pos, std::byte *dest, std::size_t len);
fast_io::intfpos_t fast_io::operations::pwrite_all_bytes(Dev &&dev, Pos pos, std::byte const *src, std::size_t len);
// いずれも (dev, off, anchor, ptr, len) 形式の 2 引数アンカー版があります
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>dev</code></td><td>位置指定デバイス</td><td><code>fast_io::native_file</code> などのシーク可能なハンドル。</td><td><code>Pos</code> と <code>(off, anchor)</code> の両方が利用可能です。</td></tr>
      <tr><td><code>pos</code> / <code>off, anchor</code></td><td>バイト座標</td><td>上表と同じ <code>beg</code> / <code>cur</code> / <code>end</code> / 整数 / <code>fpos</code> のルールに従います。</td><td>システムコール発行前に範囲チェックが行われます。</td></tr>
      <tr><td><code>count</code> / <code>len</code></td><td><code>std::size_t</code></td><td>充填・読み込み・書き込みを行う正確なバイト数。</td><td><code>pread_all_bytes</code> で EOF までに <code>len</code> バイト無い場合は <code>fast_io::error</code> を送出します。</td></tr>
      <tr><td><code>fill_byte</code></td><td><code>std::byte</code></td><td><code>count</code> 回繰り返して埋める 1 バイト値（例：<code>std::byte{'!'}</code> や <code>std::byte{0}</code>）。</td><td>固定長レコード領域の初期化などに最適です。</td></tr>
      <tr><td><code>dest</code> / <code>src</code></td><td>バイト／文字ポインタ</td><td>読み込み先または書き込み元バッファの先頭ポインタ（<code>char*</code> と <code>std::byte*</code> に対応）。</td><td>指定した <code>len</code> バイトすべてを確実に転送します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>開始オフセット + 転送バイト数</code> に等しい絶対終了バイト位置（<code>fast_io::intfpos_t</code>）。</div>
  <div class="throws"><strong>例外：</strong>負オフセット、<code>pread_all_bytes</code> での早期 EOF、または OS 書き込み失敗時に <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<h2 id="visual-anim">4. 基準位置解決のインタラクティブアニメーション</h2>
<p>16 バイトバッファ上で <code>io::pprint</code> が <code>mnp::end(-4)</code> をどう解決して末尾を上書きするかを確認し、<code>beg</code>・<code>cur</code>・<code>end</code> を切り替えて試してください：</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"pprint","value":"TAIL","offset":-4,"anchor":"end","bufSize":16}'></div>

<h2 id="compiled-example">5. コンパイル＆実行済みサンプル</h2>
<p><code>g++ -std=c++26 -O2 -I include -pthread</code> でコンパイル・実行して確認済みです：</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_positioned_demo.cc">
#include <cstddef>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace ops = fast_io::operations;

static std::string read_all_temp(fast_io::native_file &f)
{
	auto const sz = fast_io::file_size(f);
	std::string out(sz, '\0');
	ops::pread_all_bytes(f, 0, out.data(), out.size());
	return out;
}

int main()
{
	fast_io::native_file f(fast_io::io_temp);

	// 1. Sequential write places stream cursor at 10
	io::print(f, "0123456789");

	// 2. mnp::cur(-4) reads current stream cursor (10 - 4 = 6) WITHOUT moving it
	auto end1 = io::pprint(f, mnp::cur(-4), "ABCD");
	io::print(f, "Z"); // Still appends at cursor 10 -> "012345ABCDZ"
	io::println("after mnp::cur(-4) + print(\"Z\"): end1=", end1,
		" cursor=", ops::io_stream_seek_bytes(f, 0, fast_io::seekdir::cur),
		" content=", read_all_temp(f));

	// 3. All anchor coordinate forms on pprint / pprintln
	auto e_end_seek = io::pprint(f, -3, fast_io::seek_end, "XYZ"); // 11 - 3 = 8 -> [8, 11)
	auto e_end_zero = io::pprint(f, mnp::end(0), "+tail");          // 11 -> [11, 16)
	auto e_fpos     = io::pprint(f, fast_io::fpos(2), "ab");        // beg(2) -> [2, 4)
	auto e_beg_seek = io::pprint(f, 0, fast_io::seek_beg, "HI");    // [0, 2)
	io::println("offsets: end(-3)=", e_end_seek, " end(0)=", e_end_zero,
		" fpos(2)=", e_fpos, " beg(0)=", e_beg_seek);
	io::println("file_now=", read_all_temp(f));

	// 4. Positioned raw fill, write, and read
	ops::pfill(f, mnp::end(0), 3u, std::byte{'!'});
	char const patch[] = "OK";
	ops::pwrite_all_bytes(f, 6, fast_io::seek_beg, patch, 2u);
	io::println("after pfill+pwrite: ", read_all_temp(f));

	// 5. Positioned scanning with pscan across anchors
	fast_io::native_file sf(fast_io::io_temp);
	io::pprintln(sf, mnp::beg(0), "12 34 56");
	int a{}, b{}, c{};
	auto n1 = io::pscan(sf, mnp::beg(0), a);
	auto n2 = io::pscan(sf, 3, fast_io::seek_beg, b);
	auto n3 = io::pscan(sf, mnp::end(-3), c);
	io::println("pscan: a=", a, " (next=", n1, "), b=", b, " (next=", n2, "), c=", c, " (next=", n3, ")");

	// 6. Runtime negative offset throws parse_code::invalid ("Invalid argument")
	try
	{
		int runtime_neg = -1;
		(void)io::pprint(f, runtime_neg, "bad");
	}
	catch (fast_io::error const &e)
	{
		io::println("runtime_neg: err=", e, " is_invalid=", (e == fast_io::parse_code::invalid));
	}
}
</script>
<script type="text/x-code" data-lang="text" data-title="実測出力（標準出力）">
after mnp::cur(-4) + print("Z"): end1=10 cursor=11 content=012345ABCDZ
offsets: end(-3)=11 end(0)=16 fpos(2)=4 beg(0)=2
file_now=HIab45ABXYZ+tail
after pfill+pwrite: HIab45OKXYZ+tail!!!
pscan: a=12 (next=2), b=34 (next=5), c=56 (next=8)
runtime_neg: err=Invalid argument is_invalid=1
</script>

<div class="callout note">
  <p class="callout-title">内部の仕組みを知りたい方へ</p>
  <p>次のユーザーガイド：<a href="#/tut-memory">メモリバッファと領域ビュー</a> で固定容量スライスとファイル窓を学びます。内部の正規化経路や <code>pread</code>/<code>pwrite</code> マッピング、<code>pscan</code> の 4 KiB スライディング窓については <a href="#/positioned">P · 位置指定モデルと基準制約</a> をご覧ください。</p>
</div>
`
});
