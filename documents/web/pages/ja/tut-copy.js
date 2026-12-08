FIO.page('ja', 'tut-copy', {
  title: '高速コピー (transmit)',
  lead: '中間バッファを確保せずに io::transmit、transmit_some、transmit_all と S/P/R モデル横断 transmit 関数群を使い、ストリーム・ファイル位置・メモリ領域間で直接バイト転送を行います。',
  badges: [
    { text: 'ユーザーガイド', kind: 'ok' },
    { text: 'プレイグラウンド付き', kind: 'info' }
  ],
  html: String.raw`
<h2 id="stream-transmit">1. ストリーム間の直接コピー：<code>transmit</code>、<code>transmit_some</code>、<code>transmit_all</code></h2>
<p>自分で読み書きループと一時バッファを書かなくても、<code>fast_io::io::transmit</code> を呼ぶだけで転送できます。2 つのデバイスが OS のゼロコピー機構（ファイルやパイプ間の <code>sendfile</code>、<code>splice</code>、<code>copy_file_range</code> など）に対応している場合、データはユーザー空間にコピーされずカーネル内で直接転送されます。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::transmit_result fast_io::io::transmit(InStream &&in, OutStream &&out);
fast_io::transmit_result fast_io::io::transmit_some(InStream &&in, OutStream &&out, std::size_t max_bytes);
fast_io::transmit_result fast_io::io::transmit_all(InStream &&in, OutStream &&out, std::size_t exact_bytes);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>in</code></td><td>入力ストリーム</td><td><code>ibuf_file</code>、<code>native_file</code>、<code>ibuffer_view</code>、<code>make_itranscoder(...)</code> などの入力元。</td><td>読み取りに応じて入力側ストリームカーソルが進みます。</td></tr>
      <tr><td><code>out</code></td><td>出力ストリーム</td><td><code>obuf_file</code>、<code>native_file</code>、<code>obuffer_view</code>、<code>fast_io::out()</code> などの出力先。</td><td>書き込みに応じて出力側ストリームカーソルが進みます。</td></tr>
      <tr><td><code>max_bytes</code></td><td><code>std::size_t</code></td><td><code>transmit_some</code> で転送する最大バイト数。</td><td><code>max_bytes</code> に達する前に EOF へ到達した場合は正常終了します。</td></tr>
      <tr><td><code>exact_bytes</code></td><td><code>std::size_t</code></td><td><code>transmit_all</code> で必ず転送すべき正確なバイト数。</td><td><code>exact_bytes</code> 未満で <code>in</code> が EOF になると <code>fast_io::error</code>（<code>end_of_file</code>）を送出します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>転送された合計バイト数 <code>res.transmitted</code> を持つ <code>fast_io::transmit_result</code>。上限なしの <code>transmit(in, out)</code> は入力の EOF まで転送します。</div>
  <div class="throws"><strong>例外：</strong>OS 読み書きエラー、出力バッファの容量超過、または <code>transmit_all</code> での不足読み込み時に <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<h2 id="cross-model-matrix">2. S / P / R モデル横断関数の選び方</h2>
<p><code>fast_io</code> の各端点は <strong>S</strong>（順次ストリーム）、<strong>P</strong>（位置指定ファイル）、<strong>R</strong>（固定境界領域）のいずれかに属します。モデルをまたぐ転送関数はすべて <code>&lt;元&gt;&lt;先&gt;transmit</code> という規則で命名されており、それぞれ上限付きの <code>_some</code> と厳密長指定の <code>_all</code> を備えています：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>関数名プレフィックス</th><th>転送元モデル</th><th>転送先モデル</th><th>座標引数の形式</th></tr></thead>
  <tbody>
    <tr><td><code>io::transmit</code></td><td>ストリーム（S）</td><td>ストリーム（S）</td><td>不要（双方の順次カーソルを使用）</td></tr>
    <tr><td><code>io::sptransmit</code></td><td>ストリーム（S）</td><td>位置指定（P）</td><td>宛先座標：<code>dst_pos</code> または <code>(dst_off, dst_anchor)</code></td></tr>
    <tr><td><code>io::srtransmit</code></td><td>ストリーム（S）</td><td>領域（R）</td><td>宛先領域座標：<code>dst_reg_pos</code> または <code>(dst_off, seek_beg|seek_end)</code></td></tr>
    <tr><td><code>io::pstransmit</code></td><td>位置指定（P）</td><td>ストリーム（S）</td><td>元座標：<code>src_pos</code> または <code>(src_off, src_anchor)</code></td></tr>
    <tr><td><code>io::pptransmit</code></td><td>位置指定（P）</td><td>位置指定（P）</td><td><code>(src, src_pos, dst, dst_pos)</code>、各端点で <code>(off, anchor)</code> も使用可</td></tr>
    <tr><td><code>io::prtransmit</code></td><td>位置指定（P）</td><td>領域（R）</td><td>元座標 <code>src_pos</code> / <code>(src_off, anchor)</code> と宛先領域座標 <code>dst_reg_pos</code></td></tr>
    <tr><td><code>io::rstransmit</code></td><td>領域（R）</td><td>ストリーム（S）</td><td>元領域座標：<code>src_reg_pos</code> または <code>(src_off, seek_beg|seek_end)</code></td></tr>
    <tr><td><code>io::rptransmit</code></td><td>領域（R）</td><td>位置指定（P）</td><td>元領域座標 <code>src_reg_pos</code> と宛先位置指定座標 <code>dst_pos</code> / <code>(dst_off, anchor)</code></td></tr>
    <tr><td><code>io::rrtransmit</code></td><td>領域（R）</td><td>領域（R）</td><td><code>src_reg_pos</code> と <code>dst_reg_pos</code>（それぞれ <code>beg &ge; 0</code> または <code>end &le; 0</code> のみ）</td></tr>
  </tbody>
</table>
</div>

<h2 id="cross-model-api">3. モデル横断シグネチャとアンカー指定</h2>
<p><strong>P</strong> 側の端点には <code>mnp::beg(n)</code>、<code>mnp::cur(n)</code>、<code>mnp::end(n)</code>、<code>fast_io::fpos(off, anchor)</code>、非負整数、または <code>(off, seek_beg|seek_cur|seek_end)</code> を渡せ、デバイスの順次カーソルは一切動きません。<strong>R</strong> 側の端点では <code>beg &ge; 0</code> と <code>end &le; 0</code> のみ（<code>cur</code> は禁止）が許され、領域サイズを超えず、<code>mnp::tx::atomic_record(reg)</code> で囲むと容量不足時に先頭からエラーで中断します。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// ストリーム <-> 位置指定 / 領域
auto r_sp = fast_io::io::sptransmit(src_stream, dst_pos_dev, dst_pos);
auto r_sr = fast_io::io::srtransmit(src_stream, dst_region, dst_reg_pos);
auto r_ps = fast_io::io::pstransmit_all(src_pos_dev, src_pos, dst_stream, exact_bytes);
auto r_rs = fast_io::io::rstransmit_all(src_region, src_reg_pos, dst_stream, exact_bytes);

// 位置指定 / 領域 <-> 位置指定 / 領域（両側とも単一 Pos または (off, anchor) が指定可能）
auto r_pp = fast_io::io::pptransmit_some(src_p, src_off, src_anchor, dst_p, dst_off, dst_anchor, max_bytes);
auto r_pr = fast_io::io::prtransmit_all(src_p, src_pos, dst_r, dst_reg_pos, exact_bytes);
auto r_rp = fast_io::io::rptransmit_all(src_r, src_reg_pos, dst_p, dst_pos, exact_bytes);
auto r_rr = fast_io::io::rrtransmit_all(src_r, src_reg_pos, dst_r, dst_reg_pos, exact_bytes);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>src_stream</code> / <code>dst_stream</code></td><td>順次デバイス</td><td><code>ibuf_file</code>、<code>obuf_file</code>、<code>ibuffer_view</code>、<code>obuffer_view</code> など。</td><td>順次ストリームカーソルを使用して進めます。</td></tr>
      <tr><td><code>src_p</code> / <code>dst_pos_dev</code></td><td>位置指定デバイス</td><td><code>native_file</code> などのランダム位置指定が可能なハンドル。</td><td>順次カーソルを動かさず、<code>beg</code>／<code>cur</code>／<code>end</code> アンカーが使えます。</td></tr>
      <tr><td><code>src_r</code> / <code>dst_region</code></td><td>固定境界領域</td><td><code>iregion_view</code>、<code>oregion_view</code>、<code>ioregion_view</code>、ファイル領域、または <code>mnp::tx::atomic_record(reg)</code>。</td><td><code>cur</code> と正オフセット <code>end(+n)</code> を拒否し、領域容量を超えて拡張しません。</td></tr>
      <tr><td><code>src_pos</code> / <code>dst_pos</code> / <code>*_reg_pos</code></td><td>座標引数</td><td>単一座標（<code>0</code>、<code>mnp::beg</code>/<code>end</code>、<code>fpos</code>、P 側では <code>mnp::cur</code>）または 2 引数 <code>(off, anchor)</code>。</td><td>コピー開始前に 1 回だけバイトオフセットへ解決・検証されます。</td></tr>
      <tr><td><code>max_bytes</code> / <code>exact_bytes</code></td><td><code>std::size_t</code></td><td><code>*_some</code> の転送上限バイト数、または <code>*_all</code> で必須となる厳密バイト数。</td><td>接尾辞なし版は入力側 EOF または出力側領域の上限まで転送します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>実転送バイト数を <code>.transmitted</code> に格納した <code>fast_io::transmit_result</code>。</div>
  <div class="throws"><strong>例外：</strong>不正座標、OS エラー、<code>atomic_record</code> での領域溢れ、または <code>*_all</code> の短読時に <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<h2 id="interactive-playground">4. モデル横断転送プレイグラウンド</h2>
<p>ストリームから固定領域へのコピー（<code>srtransmit</code>）や各種座標プリセットを動かして確認できます：</p>
<div class="fio-widget" data-widget="playground" data-config='{"preset":"transmit-sr"}'></div>

<h2 id="compiled-example">5. コンパイル＆実行済みサンプル</h2>
<p><code>g++ -std=c++26 -O2 -I include -pthread</code> でコンパイル・実行して確認済みです：</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_copy_demo.cc">
#include <array>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

int main()
{
	// 1. S -> S: transmit, transmit_some, transmit_all
	char const src_txt[] = "0123456789ABCDEF";
	fast_io::ibuffer_view s_in(src_txt, src_txt + 16);
	fast_io::native_file p_file(fast_io::io_temp);
	auto r_ss = io::transmit(s_in, p_file); // copies all 16 bytes
	io::println("S->S transmit: ", r_ss.transmitted);

	fast_io::ibuffer_view s_part(src_txt, src_txt + 16);
	char dst_arr[16]{};
	fast_io::obuffer_view s_out(dst_arr, dst_arr + sizeof(dst_arr));
	auto r_some = io::transmit_some(s_part, s_out, 6u);
	auto r_all  = io::transmit_all(s_part, s_out, 4u);
	io::println("S->S some/all: ", r_some.transmitted, "+", r_all.transmitted,
		" out=", std::string_view(s_out.data(), s_out.size()));

	// 2. S -> P and S -> R with coordinate anchors
	std::string_view tail_sv("!!");
	fast_io::ibuffer_view s_tail(tail_sv);
	auto r_sp = io::sptransmit(s_tail, p_file, mnp::end(0)); // append at end without moving cursor
	char r_buf[20]{};
	std::fill(std::begin(r_buf), std::end(r_buf), '_');
	fast_io::ioregion_view reg(r_buf, sizeof(r_buf));
	std::string_view reg_sv("STREAM");
	fast_io::ibuffer_view s_reg(reg_sv);
	auto r_sr = io::srtransmit(s_reg, mnp::tx::atomic_record(reg), 2u);
	io::println("S->P=", r_sp.transmitted, " S->R=", r_sr.transmitted,
		" reg=", std::string_view(r_buf, 12));

	// 3. P -> S, P -> P, P -> R
	char p2s_buf[8]{};
	fast_io::obuffer_view p2s_out(p2s_buf, p2s_buf + sizeof(p2s_buf));
	auto r_ps = io::pstransmit_all(p_file, mnp::beg(10), p2s_out, 6u);
	fast_io::native_file p_copy(fast_io::io_temp);
	auto r_pp = io::pptransmit_some(p_file, -8, fast_io::seek_end, p_copy, 0, fast_io::seek_beg, 8u);
	auto r_pr = io::prtransmit_all(p_file, mnp::end(-2), reg, mnp::end(-2), 2u);
	io::println("P->S=", r_ps.transmitted, " (", std::string_view(p2s_buf, 6), ")",
		" P->P=", r_pp.transmitted, " P->R=", r_pr.transmitted);

	// 4. R -> S, R -> P, R -> R
	char r2s_buf[8]{};
	fast_io::obuffer_view r2s_out(r2s_buf, r2s_buf + sizeof(r2s_buf));
	auto r_rs = io::rstransmit_all(reg, 2u, r2s_out, 6u);
	auto r_rp = io::rptransmit_all(reg, mnp::end(-2), p_copy, mnp::end(0), 2u);
	char reg2_buf[10]{};
	fast_io::ioregion_view reg2(reg2_buf, sizeof(reg2_buf));
	auto r_rr = io::rrtransmit_all(reg, 2u, reg2, mnp::beg(0), 6u);
	io::println("R->S=", r_rs.transmitted, " R->P=", r_rp.transmitted,
		" R->R=", r_rr.transmitted, " reg2=", std::string_view(reg2_buf, 6));
}
</script>
<script type="text/x-code" data-lang="text" data-title="実測出力（標準出力）">
S->S transmit: 16
S->S some/all: 6+4 out=0123456789
S->P=2 S->R=6 reg=__STREAM____
P->S=6 (ABCDEF) P->P=8 P->R=2
R->S=6 R->P=2 R->R=6 reg2=STREAM
</script>

<div class="callout note">
  <p class="callout-title">内部の仕組みを知りたい方へ</p>
  <p>次のユーザーガイド：<a href="#/buffers">バッファ付きファイルとストリーム</a> でバッファ制御とスレッドセーフなロックを学びます。<code>sendfile</code>／<code>splice</code>／<code>copy_file_range</code> のカーネルゼロコピー経路や 3×3 転送ディスパッチの詳細は <a href="#/transmit">Transmit 3×3 ゼロコピー転送行列</a> をご覧ください。</p>
</div>
`
});
