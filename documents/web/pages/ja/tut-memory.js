FIO.page('ja', 'tut-memory', {
  title: 'メモリバッファと領域ビュー',
  lead: 'ibuffer_view と obuffer_view でユーザー所有 RAM 上にゼロ確保で読み書きし、iregion_view・oregion_view・ioregion_view・subregion・io::rprint・io::rscan・operations::rfill で固定長ウィンドウやファイル領域を安全に操作します。',
  badges: [
    { text: 'ユーザーガイド', kind: 'ok' },
    { text: 'ゼロ確保 RAM と領域', kind: 'info' }
  ],
  html: String.raw`
<h2 id="stream-views">1. RAM 上のストリームビュー：<code>obuffer_view</code> と <code>ibuffer_view</code></h2>
<p>すでに手元にある配列やバッファを使ってヒープ確保なしでフォーマットやスキャンを行いたい場合は、メモリ上の順次ストリームとしてラップします。<code>fast_io::obuffer_view</code> は固定範囲の先頭から末尾に向けて順番に書き込み、<code>fast_io::ibuffer_view</code> は <code>std::string_view</code> や文字配列の範囲を先頭から順番にスキャンします。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::obuffer_view obv(char *first, char *last);
fast_io::ibuffer_view ibv(char const *first, char const *last);
fast_io::ibuffer_view ibv_range(ContiguousRange const &r); // 例：std::string_view

// 便利な obuffer_view 監視メソッド：obv.data(), obv.size(), obv.capacity(), obv.cbegin(), obv.cend(), obv.clear()
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>first, last</code></td><td>ポインタ対</td><td>呼び出し側が所有するメモリ上の半開区間 <code>[first, last)</code>。</td><td><code>ibuffer_view</code> は <code>(first, last)</code> または連続範囲を受け取り、<code>(ptr, len)</code> 形式では構築できません。</td></tr>
      <tr><td><code>r</code></td><td>連続ビュー／スパン</td><td><code>std::string_view</code> などの連続範囲（固定長 C 配列にはポインタ対を渡してください）。</td><td>バイト列のコピーや所有権の移動は一切発生しません。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>io::print</code>、<code>io::scan</code>、<code>io::transmit</code> にそのまま渡せるインメモリ順次ストリームを返します。</div>
  <div class="throws"><strong>例外：</strong>構築自体は <code>noexcept</code> です。<code>obuffer_view</code> の容量超過や <code>ibuffer_view</code> の EOF 超過スキャンで <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<h2 id="region-views">2. 固定境界領域ビューと原子書き込み保護 (<code>rprint</code>、<code>rscan</code>、<code>rfill</code>)</h2>
<p>順次カーソル型ストリームとは異なり、<strong>領域（Region）</strong>は末尾を越えて拡張されない厳密な固定長ウィンドウ <code>[0, len)</code> を表します。RAM 領域ビュー（<code>iregion_view</code>、<code>oregion_view</code>、<code>ioregion_view</code>）とファイル境界ウィンドウは共通の操作セット（<code>io::rprint</code>、<code>io::rprintln</code>、<code>io::rscan</code>、<code>operations::rfill</code>、<code>operations::rread_all_bytes</code>、<code>.subregion(...)</code>）を持ちます。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::iregion_view  ireg(char const *ptr, std::size_t len);
fast_io::oregion_view  oreg(char *ptr, std::size_t len);
fast_io::ioregion_view ioreg(char *ptr, std::size_t len);

std::size_t fast_io::io::rprint(Reg &&reg, RegPos pos, Args &&...args);
std::size_t fast_io::io::rprintln(Reg &&reg, RegPos pos, Args &&...args);
std::size_t fast_io::io::rscan(Reg &&reg, RegPos pos, Targets &&...targets);
std::size_t fast_io::operations::rfill(Reg &&reg, RegPos pos, std::size_t count, std::byte fill_byte);
// 上記 4 関数はいずれも fast_io::seek_beg または fast_io::seek_end を使う 2 引数 (off, anchor) も受付可能

auto sub1 = reg.subregion(pos, len);
auto sub2 = reg.subregion(off, anchor, len);
auto sub3 = reg.subregion(off, len, anchor);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>ptr, len</code></td><td>先頭ポインタとバイト数</td><td>元バッファの先頭アドレスと固定長容量（<code>(first, last)</code> 指定も可能）。</td><td>ヒープ確保や所有権管理は行いません。</td></tr>
      <tr><td><code>reg</code></td><td>領域ビュー／ウィンドウ</td><td><code>oregion_view</code> / <code>ioregion_view</code>（書込可）、<code>iregion_view</code>（読取専用）、または <code>mnp::tx::atomic_record(reg)</code>。</td><td><code>mnp::tx::atomic_record(reg)</code> で包むと、残容量を超える場合は 1 バイトも書き換える前に例外で中断します。</td></tr>
      <tr><td><code>pos</code> / <code>off, anchor</code></td><td>領域座標</td><td>非負整数、<code>mnp::beg(n &ge; 0)</code>、<code>mnp::end(n &le; 0)</code>、または <code>fast_io::fpos</code> / <code>(off, seek_beg|seek_end)</code>。</td><td><code>cur</code> と正オフセットの <code>end(+n)</code> は禁止されています。詳細は第 3 節を参照してください。</td></tr>
      <tr><td><code>args...</code> / <code>targets...</code></td><td>出力引数 / 読取先</td><td><code>rprint</code>/<code>rprintln</code> で整形する値、または <code>rscan</code> で読み取る変数。</td><td><code>rprintln</code> は末尾の <code>'\n'</code> も含めて領域境界を検査します。</td></tr>
      <tr><td><code>count</code>、<code>fill_byte</code></td><td>個数と埋め値</td><td><code>fill_byte</code>（例：<code>std::byte{'*'}</code>）を連続で埋めるバイト数。</td><td><code>開始位置 + count &gt; reg.size()</code> の場合は安全に失敗します。</td></tr>
      <tr><td><code>len</code>（<code>subregion</code>）</td><td><code>std::size_t</code></td><td>親領域から切り出す部分ウィンドウのバイト長。</td><td>親と同じメモリを参照する狭められた非所有ビューを返します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>領域内の絶対終了バイトオフセット（<code>std::size_t</code>）。<code>subregion</code> は部分領域ビューを返します。</div>
  <div class="throws"><strong>例外：</strong>境界外アクセス、オーバーフロー、または不正座標に対して <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<h2 id="anchors">3. 領域座標と基準位置ルール</h2>
<p>領域は厳密に区切られた範囲 <code>[0, size)</code> を持ち、<strong>順次カーソルを持たない</strong>ため、<a href="#/tut-positioned">位置指定アクセス（P）</a> よりも厳しい座標ルールが課されます：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>座標の書式</th><th>コンパイル時チェック</th><th>実行時チェックとエラー挙動</th></tr></thead>
  <tbody>
    <tr><td><code>n</code>（非負整数）</td><td>負定数はコンパイルエラーで拒否</td><td>実行時に負数を渡すと <code>parse_code::invalid</code> と等しい <code>fast_io::error</code>（<code>"Invalid argument"</code>）を送出します。</td></tr>
    <tr><td><code>mnp::beg(n)</code> / <code>(off, seek_beg)</code></td><td><code>mnp::beg</code> 内の負定数はコンパイル時に拒否</td><td>解決結果は <code>[0, size]</code> に収まる必要があり、負値は <code>parse_code::invalid</code> を送出します。</td></tr>
    <tr><td><code>mnp::end(n)</code> / <code>(off, seek_end)</code></td><td>正定数 <code>mnp::end(+n)</code> はコンパイル時に拒否</td><td><code>n &le; 0</code>（例：末尾 4 バイト前の <code>mnp::end(-4)</code>）のみ有効。実行時に正の <code>mnp::end(+n)</code> を渡すと <code>fast_io::error</code>（<code>"Invalid argument"</code>）を送出しますが、このエラーは <code>parse_code::invalid</code> とは<strong>等しくありません</strong>（<code>is_invalid=0</code>）。</td></tr>
    <tr><td><code>mnp::cur(...)</code> / <code>seek_cur</code> / <code>seekdir::cur</code></td><td><strong>コンパイル時に拒否</strong>（領域にカーソルは無し）</td><td>実行時変数で <code>fast_io::seekdir::cur</code> を渡すと <code>parse_code::invalid</code> と等しい <code>fast_io::error</code>（<code>"Invalid argument"</code>）を送出します。</td></tr>
    <tr><td><code>fast_io::fpos(off, anchor)</code></td><td>静的な <code>cur</code> または正定数 <code>end(+n)</code> はコンパイル時に拒否</td><td>選択した <code>seek_beg</code> / <code>seek_end</code> のルール通りに境界検証が行われます。</td></tr>
  </tbody>
</table>
</div>

<div class="callout tip">
  <p class="callout-title"><code>mnp::tx::atomic_record</code> で固定バッファを保護する</p>
  <p>固定サイズ領域へヘッダやログを書き出す際、「全部入るなら書き、溢れるなら 1 バイトも汚さない」動作にしたい場合は <code>mnp::tx::atomic_record(reg)</code> で包みます。整形後の総サイズが残り容量を上回る場合、<code>rprint</code> は書き込みを始める前に例外を送出して元の内容をそのまま保ちます。</p>
</div>

<h2 id="file-windows">4. ファイル上の固定ウィンドウ：<code>establish_file_region</code>、<code>iregion</code>、<code>oregion</code></h2>
<p>ファイル全体を RAM へ読み込まずとも、<code>fast_io::native_file</code> 上の固定範囲 <code>[base, base + len)</code> に対してまったく同じ領域操作を行えます：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto freg = fast_io::operations::establish_file_region(nf, base, len);
auto ireg = fast_io::operations::iregion(nf, base, len);
auto oreg = fast_io::operations::oregion(nf, base, len);
auto ior  = fast_io::operations::ioregion(nf, base, len);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>nf</code></td><td>位置指定ファイル</td><td>開かれた <code>fast_io::native_file</code> などのファイルハンドル。</td><td><code>establish_file_region</code> は少なくとも <code>base + len</code> バイトまでファイルを事前にサイズ確保します。</td></tr>
      <tr><td><code>base</code></td><td>ファイル内の開始位置</td><td>ウィンドウの先頭となる非負バイトオフセット。</td><td>返された領域内での座標 <code>0</code> はファイル上の <code>base</code> に対応します。</td></tr>
      <tr><td><code>len</code></td><td>ウィンドウのバイト容量</td><td>公開する領域の固定バイト数 <code>len</code>。</td><td>以後の <code>rprint</code>、<code>rscan</code>、<code>rfill</code>、<code>rread_all_bytes</code> はすべて <code>[base, base + len)</code> 内に制限されます。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>iregion_view</code> / <code>oregion_view</code> / <code>ioregion_view</code> と同様に使えるファイル裏付け領域オブジェクトを返します。</div>
  <div class="throws"><strong>例外：</strong><code>base</code> が負の場合、ファイルサイズ変更失敗時、またはウィンドウ境界外アクセス時に <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<h2 id="visual-anim">5. 固定境界領域と原子書き込みのアニメーション</h2>
<p>16 バイト固定領域内で <code>mnp::tx::atomic_record</code> 付き <code>io::rprint</code> が <code>mnp::end(-4)</code> をどう書き込むか確認できます：</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"rprint","value":"TAIL","offset":-4,"anchor":"end","bufSize":16,"atomicRecord":true}'></div>

<h2 id="compiled-example">6. コンパイル＆実行済みサンプル</h2>
<p><code>g++ -std=c++26 -O2 -I include -pthread</code> でコンパイル・実行して確認済みです：</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_memory_demo.cc">
#include <algorithm>
#include <cstddef>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace ops = fast_io::operations;

int main()
{
	// 1. Stream cursor views in RAM: obuffer_view & ibuffer_view
	char ram_out[32]{};
	fast_io::obuffer_view obv(ram_out, ram_out + sizeof(ram_out));
	io::print(obv, "id=", 7, " tag=mem");
	std::string_view written(obv.data(), obv.size());
	fast_io::ibuffer_view ibv(written.data(), written.data() + written.size());
	std::string tok1, tok2;
	io::scan(ibv, tok1, tok2);
	io::println("buffer_view: ", tok1, " | ", tok2);

	// 2. Bounded regions + subregion anchors + atomic_record guard
	char backing[16];
	std::fill(std::begin(backing), std::end(backing), '.');
	fast_io::ioregion_view reg16(backing, sizeof(backing));
	auto e1 = io::rprint(reg16, mnp::end(-4), "TAIL");
	auto e2 = io::rprint(reg16, -8, fast_io::seek_end, "MID");
	auto e3 = io::rprint(reg16, fast_io::fpos(0, fast_io::seek_beg), "HDR");
	io::println("rprint ends: ", e1, ",", e2, ",", e3, " buf=", std::string_view(backing, 16));

	bool atomic_blocked{};
	try
	{
		(void)io::rprintln(mnp::tx::atomic_record(reg16), mnp::end(-3), "TOOLONG");
	}
	catch (fast_io::error const &)
	{
		atomic_blocked = true;
	}
	io::println("atomic_blocked=", atomic_blocked, " untouched=", std::string_view(backing, 16));

	auto tail_slice = reg16.subregion(mnp::end(-4), 4u);
	auto mid_slice1 = reg16.subregion(8u, fast_io::seek_beg, 3u);
	auto mid_slice2 = reg16.subregion(-13, 2u, fast_io::seek_end);
	ops::rfill(mid_slice2, 0u, 2u, std::byte{'*'});
	io::println("slices: tail=", std::string_view(tail_slice.data(), tail_slice.size()),
		" mid=", std::string_view(mid_slice1.data(), mid_slice1.size()),
		" full=", std::string_view(backing, 16));

	// 3. rscan with anchored offsets
	char const nums[] = "10 20 30 40 ";
	fast_io::iregion_view ireg(nums, 12u);
	int x{}, y{};
	auto s1 = io::rscan(ireg, -12, fast_io::seek_end, x);
	auto s2 = io::rscan(ireg, mnp::beg(6), y);
	io::println("rscan: x=", x, " (off=", s1, "), y=", y, " (off=", s2, ")");

	// 4. Region error rules at runtime
	try
	{
		int runtime_neg = -2;
		(void)io::rprint(reg16, runtime_neg, "X");
	}
	catch (fast_io::error const &e)
	{
		io::println("R neg_off: ", e, " is_invalid=", (e == fast_io::parse_code::invalid));
	}
	try
	{
		fast_io::seekdir runtime_cur = fast_io::seekdir::cur;
		(void)io::rprint(reg16, 0, runtime_cur, "X");
	}
	catch (fast_io::error const &e)
	{
		io::println("R seek_cur: ", e, " is_invalid=", (e == fast_io::parse_code::invalid));
	}
	try
	{
		int runtime_pos = 1;
		(void)io::rprint(reg16, mnp::end(runtime_pos), "X");
	}
	catch (fast_io::error const &e)
	{
		io::println("R end(+n): ", e, " is_invalid=", (e == fast_io::parse_code::invalid));
	}

	// 5. File-backed bounded windows: establish_file_region, oregion, iregion
	fast_io::native_file f(fast_io::io_temp);
	auto freg = ops::establish_file_region(f, 0u, 16u);
	ops::rfill(freg, 0u, 16u, std::byte{'.'});
	io::rprint(freg, mnp::beg(0), "WIN_HEAD");
	auto oreg = ops::oregion(f, 12u, 4u);
	io::rprint(oreg, 0u, "TAIL");
	char verify[16]{};
	ops::rread_all_bytes(ops::iregion(f, 0u, 16u), 0u, verify, 16u);
	io::println("file_region: ", std::string_view(verify, 16));
}
</script>
<script type="text/x-code" data-lang="text" data-title="実測出力（標準出力）">
buffer_view: id=7 | tag=mem
rprint ends: 16,11,3 buf=HDR.....MID.TAIL
atomic_blocked=1 untouched=HDR.....MID.TAIL
slices: tail=TAIL mid=MID full=HDR**...MID.TAIL
rscan: x=10 (off=2), y=30 (off=8)
R neg_off: Invalid argument is_invalid=1
R seek_cur: Invalid argument is_invalid=1
R end(+n): Invalid argument is_invalid=0
file_region: WIN_HEAD....TAIL
</script>

<div class="callout note">
  <p class="callout-title">内部の仕組みを知りたい方へ</p>
  <p>次のユーザーガイド：<a href="#/tut-copy">高速コピー (transmit)</a> でストリーム・位置指定ファイル・領域間を直接コピーします。境界計算やファイル裏付けウィンドウ、コミット保護の内部実装については <a href="#/region">R · 領域モデルと静的基準検証</a> をご覧ください。</p>
</div>
`
});
