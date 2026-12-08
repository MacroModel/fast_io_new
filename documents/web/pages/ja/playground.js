FIO.page('ja', 'playground', {
  title: 'SRP ＆ コンセプト・プレイグラウンド',
  lead: '任意の引数・書式マニピュレータ（mnp::hex, mnp::fixed, mnp::left）・SRP エンドポイント・非同期/並列/トランザクション指示子を自由に組み合わせ、CDP コンセプト判定・C++26 コード生成・実行トレース・バイトグリッド・戻り値をリアルタイムで確認できます。',
  badges: [
    { kind: 'info', text: 'フルスタック CDP + SRP' },
    { kind: 'ok', text: '5 パネル同期表示' }
  ],
  html: String.raw`
<h2 id="interactive-sandbox">1. インタラクティブ CDP ＆ SRP サンドボックス</h2>
<p>このプレイグラウンドでは、<a href="#/architecture">コンセプト駆動インスタンス化プログラミング (CDP)</a> と <strong>S &middot; P &middot; R</strong> アクセス意味論のコンパイル時・実行時パイプライン全体を体験できます。プリセットを選ぶか、引数・書式・デバイス・バッファ/領域容量・オフセット・直交する<a href="#/composition">実行指示子</a>（<code>mnp::async</code>, <code>mnp::parallel</code>, <code>mnp::tx::*</code>）を編集すると、以下の 5 パネルが即座に同期更新されます：</p>
<ul>
  <li><strong>パネル 1 &mdash; CDP コンセプト分類</strong>：各引数のコンセプト（<code>reserve_printable</code>, <code>dynamic_reserve_printable</code>, <code>scatter_printable</code>, <code>contiguous_scannable</code>）、エンドポイントコンセプト（<code>stream_output_device</code>, <code>positioned_byte_output_device</code>, <code>region_byte_output_device</code>）、および正規化後の型を表示し、非互換な組み合わせを即座に診断します。</li>
  <li><strong>パネル 2 &mdash; ライブ C++26 コード生成</strong>：<code>fast_io::io</code>・<code>fast_io::mnp</code>・<code>fast_io::parallel</code>・<code>fast_io::async</code> を用いた完全な C++26 コードを生成し、現在の実行行を強調表示します。</li>
  <li><strong>パネル 3 &mdash; ステップ実行トレース</strong>：コンパイル時正規化、ワーカースレッドのシャード分割とプレフィックス和、境界チェック、非同期観察点 DAG <span class="math">(P, &lt;)</span>、永続化バリアを順に追跡します。</li>
  <li><strong>パネル 4 &mdash; メモリ / ファイルバイトグリッド</strong>：実際に整形された UTF-8/ASCII バイト列を正確なオフセットで表示し、<code>mnp::tx::atomic_record</code> の 0 バイト汚染ロールバックとガード無し境界トラップを比較します。</li>
  <li><strong>パネル 5 &mdash; 正確な C++ 戻り値</strong>：静的戻り値型（<code>void</code>, <code>intfpos_t</code>, <code>std::size_t</code>, <code>std::string</code>, <code>fast_io::transmit_result</code>, <code>async::task&lt;R&gt;</code>）と実行時の戻り値または送出例外を示します。</li>
</ul>
<div class="fio-widget" data-widget="playground" data-config='{"preset":"region-parallel-atomic"}'></div>

<h2 id="guided-scenarios">2. ガイド付きシナリオ（S / P / R × 基本操作 × 指示子）</h2>
<p>上部のプリセットボタンを切り替えるか手動で設定を変更し、<code>fast_io</code> 設計マトリックスの主要な挙動を検証してください：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>プリセットキー</th><th>モデルと操作</th><th>エンドポイント・書式</th><th>指示子</th><th>確認できる設計特性</th></tr></thead>
  <tbody>
    <tr><td><code>stream-print</code></td><td><code>S</code> &middot; <code>print</code></td><td><code>obuf_file</code>, <code>"id="</code> + <code>mnp::hex(255)</code></td><td>なし（同期高速パス）</td><td><code>reserve_printable</code> が RAM <code>obuffer</code> へ <code>"id=ff"</code> を出力し、カーソル <span class="math">σ = 5</span>、戻り値は <code>void</code>。</td></tr>
    <tr><td><code>positioned-async-dsync</code></td><td><code>P</code> &middot; <code>print</code></td><td><code>native_file</code>, <code>offset = 4</code>, <code>"WAL="</code> + <code>mnp::hexupper(4096)</code></td><td><code>mnp::async</code> + <code>mnp::tx::dsync</code></td><td><code>async::task&lt;intfpos_t&gt;</code> を返し、<span class="math">(P, &lt;)</span> リング経由で <code>RWF_DSYNC</code> 永続化後 <code>.get()</code> が <code>12</code> を返却（<span class="math">σ</span> 不変）。</td></tr>
    <tr><td><code>region-parallel-atomic</code></td><td><code>R</code> &middot; <code>print</code></td><td><code>oregion_view</code> (24 B), <code>mnp::left("NODE=", 8, '_')</code> + <code>mnp::fixed(3.14159, 2)</code></td><td><code>mnp::parallel(pool)</code> + <code>mnp::tx::atomic_record</code></td><td><code>dynamic_reserve_printable</code> 引数を並列整形しプレフィックス和で <code>[0..12)</code> に配置。超過時は 0 B 汚染でロールバック。</td></tr>
    <tr><td><code>scan-parse</code></td><td><code>P</code> &middot; <code>scan</code></td><td><code>native_file</code>, <code>offset = 2</code>, <code>mnp::hex0x_get(val)</code>（入力 <code>"  0x2a next"</code>）</td><td>同期 <code>positioned_scan_stream</code></td><td>先読みしつつ実際に消費した 4 B 分の終了オフセット <code>6</code>（<code>val = 42</code>）のみ返し、<span class="math">σ</span> は不変。</td></tr>
    <tr><td><code>to-string</code></td><td>値域 &middot; <code>to</code></td><td><code>std::string</code> 出力先, <code>"0x"</code> + <code>mnp::hexupper(255)</code></td><td>なし（純粋値変換）</td><td><code>"0xFF"</code> を直接構築。空白を含む入力で <code>io::to&lt;std::string&gt;</code>（空白区切り）と <code>concat_std</code>（全文結合）の差を確認できます。</td></tr>
    <tr><td><code>transmit-sr</code></td><td><code>S &rarr; R</code> &middot; <code>transmit</code></td><td><code>ibuffer_view</code> &rarr; <code>oregion_view</code> (24 B) <code>offset = 4</code></td><td><code>mnp::tx::atomic_record</code></td><td><code>io::srtransmit</code> が 16 B を <code>[4, 20)</code> へ転送し <code>transmit_result{16}</code> を返却。容量不足時は原子中断します。</td></tr>
  </tbody>
</table>
</div>

<h2 id="concept-manipulators">3. 引数コンセプト分類とマニピュレータ</h2>
<p><code>io::print</code>・<code>io::pprint</code>・<code>io::rprint</code>・<code>io::to</code>・<code>concat_std</code> へ渡された各引数は、1 バイトも出力する前に <a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="511">operation.h</a> のコンセプト群によって静的に分類されます：</p>
<ul>
  <li><strong><code>reserve_printable&lt;Char, T&gt;</code></strong>：1 引数 <code>print_reserve_size(io_reserve_type&lt;Char, T&gt;)</code> でコンパイル時上限を通知（整数、<code>mnp::hex</code>、<code>mnp::hexupper</code>、1 引数 <code>mnp::fixed(x)</code>）。<code>pprint</code> のスタック高速パスや <code>rprint</code> のゼロコピー出力を可能にします。</li>
  <li><strong><code>dynamic_reserve_printable&lt;Char, T&gt;</code></strong>：2 引数 <code>print_reserve_size(tag, val)</code> で実行時の幅や精度に基づく上限を算出（<code>mnp::left(s, width, fill)</code> <a class="src" data-src="include/fast_io_core_impl/manipulators/width.h" data-line="1548">width.h</a> や <code>mnp::fixed(x, prec)</code> <a class="src" data-src="include/fast_io_unit/floating/impl.h" data-line="3340">floating/impl.h</a>）。</li>
  <li><strong><code>scatter_printable&lt;Char, T&gt;</code> と <code>compiler_constant_printable</code></strong>：中間バッファ不要でポインタ＋長さを直接参照（<code>std::string_view</code>、文字列リテラル）。</li>
  <li><strong><code>contiguous_scannable</code> と <code>context_scannable</code></strong>：<code>io::scan</code>・<code>io::pscan</code>・<code>io::rscan</code>・<code>io::to&lt;T&gt;</code> を駆動し、<code>int</code>、<code>mnp::hex_get</code>、<code>mnp::hex0x_get</code>（<a class="src" data-src="include/fast_io_core_impl/integers/sto/sto_contiguous.h" data-line="6155">sto_contiguous.h</a>）、および空白区切り <code>std::string</code> に対応します。</li>
</ul>

<h2 id="api-reference">4. API・パラメータ・ウィジェット設定リファレンス</h2>

<h3 id="api-facade-matrix">4.1 コア SRP ファサード（<code>print</code> / <code>scan</code> / <code>to</code> / <code>transmit</code>）</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Stream (S), Positioned (P), Region (R), Value (V), and Cross-Model Transfer
void               fast_io::io::print(OutS &&out, Args &&...args);
fast_io::intfpos_t fast_io::io::pprint(OutP &&out, Pos pos /* or Off off, Anchor sdir */, Args &&...args);
std::size_t        fast_io::io::rprint(OutR &&out, Pos pos /* or Off off, Anchor sdir */, Args &&...args);

void               fast_io::io::scan(InS &&in, Targets &&...targets);
fast_io::intfpos_t fast_io::io::pscan(InP &&in, Pos pos /* or Off off, Anchor sdir */, Targets &&...targets);
std::size_t        fast_io::io::rscan(InR &&in, Pos pos /* or Off off, Anchor sdir */, Targets &&...targets);

T                  fast_io::io::to<T>(Args &&...args);
std::string        fast_io::concat_std(Args &&...args);
transmit_result    fast_io::io::srtransmit(InS &&in, OutR &&out, Pos out_pos = 0u /* or Off, Anchor */);
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::io</code>（<code>concat_std</code> は <code>fast_io</code>）。ソース：<a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="81">io.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="4505">region/impl.h</a>、<a class="src" data-src="include/fast_io_core_impl/to.h" data-line="2837">to.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="939">models.h</a>。エンドポイントに <code>mnp::async</code> を適用すると戻り値型は <code>fast_io::async::task&lt;R&gt;</code> へ昇格します。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>備考</th></tr></thead>
    <tbody>
      <tr><td>out / in</td><td><code>stream_*</code> / <code>positioned_byte_*</code> / <code>region_byte_*</code></td><td>S/P/R モデルに適合するエンドポイント。<code>mnp::async</code>・<code>mnp::parallel</code>・<code>mnp::tx::*</code> を直交合成可能。</td><td>非適合デバイスはコンパイル時にコンセプト制約で拒否。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> または <code>(Off, Anchor)</code></td><td>座標と基準（Positioned は <code>beg</code>/<code>cur</code>/<code>end</code> で解決後 &ge; 0；Region は <code>beg</code>/<code>end</code> のみで <code>mnp::cur</code> はコンパイル拒否）。</td><td>基盤のストリームシーク位置 <span class="math">σ</span> を一切変更しません。</td></tr>
      <tr><td>args... / targets...</td><td><code>printable</code> / <code>scannable</code></td><td>値またはマニピュレータ（<code>mnp::hex</code>, <code>mnp::hexupper</code>, <code>mnp::fixed</code>, <code>mnp::left</code>, <code>mnp::hex_get</code>, <code>mnp::hex0x_get</code>）。</td><td>全モデル共通で左から右の順序で処理されます。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong> <code>void</code> (S)、<code>fast_io::intfpos_t</code> (P)、<code>std::size_t</code> (R)、<code>T</code> / <code>std::string</code> (<code>to</code>/<code>concat_std</code>)、または <code>fast_io::transmit_result</code> (<code>*transmit</code>)。</div>
  <div class="throws"><strong>例外：</strong> <code>parse_code::invalid</code>（無効な解決座標や構文不正）、<code>parse_code::overflow</code>（R 境界超過や数値オーバーフロー）、<code>parse_code::end_of_file</code>（EOF 到達）、または <code>fast_io::error</code>（例：<code>R end(+n)</code>）。</div>
</div>
</div>

<h3 id="api-widget-config">4.2 プレイグラウンド <code>data-config</code> とプリセット一覧</h3>
<div class="api">
<script type="text/x-code" data-lang="json">
{
  "preset": "region-parallel-atomic",
  "model": "region",
  "op": "print",
  "device": "oregion_view",
  "bufCap": 24,
  "offset": 0,
  "anchor": "beg",
  "parallel": true,
  "poolSize": 4,
  "txAtomic": true
}
</script>
<div class="api-body">
  <p>ウィジェット名：<code>playground</code>（<a class="src" data-src="documents/web/assets/js/widgets/playground.js" data-line="1">playground.js</a>）。純粋関数は <code>window.FIO_PLAYGROUND_PURE</code>（<code>classify</code>, <code>codegen</code>, <code>simulate</code>, <code>formatArgValue</code>）にエクスポートされています。</p>
  <table class="params">
    <thead><tr><th>設定キー</th><th>許容値</th><th>説明</th><th>既定値</th></tr></thead>
    <tbody>
      <tr><td>preset</td><td><code>stream-print</code>, <code>positioned-async-dsync</code>, <code>region-parallel-atomic</code>, <code>scan-parse</code>, <code>to-string</code>, <code>transmit-sr</code></td><td>検証済みプリセットを一括読み込みして 5 パネルを更新します。</td><td><code>"region-parallel-atomic"</code></td></tr>
      <tr><td>model / dstModel</td><td><code>"stream"</code> | <code>"positioned"</code> | <code>"region"</code></td><td>アクセス意味論（<code>transmit</code> 時 <code>dstModel</code> は出力先モデル）。</td><td><code>"region"</code></td></tr>
      <tr><td>op</td><td><code>"print"</code> | <code>"scan"</code> | <code>"to"</code> | <code>"transmit"</code></td><td>4 つの基本操作を切り替えます。</td><td><code>"print"</code></td></tr>
      <tr><td>device</td><td><code>"obuf_file"</code> | <code>"native_file"</code> | <code>"oregion_view"</code> | <code>"std::string"</code></td><td>CDP 分類器で判定する対象デバイスまたは値型。</td><td><code>"oregion_view"</code></td></tr>
      <tr><td>offset / anchor</td><td>符号付き整数 + <code>"beg"</code> | <code>"cur"</code> | <code>"end"</code></td><td><code>mnp::beg</code>/<code>cur</code>/<code>end</code> で渡す座標と基準（<code>region</code> では <code>cur</code> 無効）。</td><td><code>0</code> / <code>"beg"</code></td></tr>
      <tr><td>async / parallel / tx*</td><td>真偽値 + <code>poolSize</code> (1..16) + <code>txDurability</code></td><td><code>mnp::async</code>・<code>mnp::parallel</code>・<code>tx::atomic_record</code>・<code>tx::torn_safe</code>・永続化フラグを設定します。</td><td>プリセット依存</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>純粋エクスポート：</strong> <code>FIO_PLAYGROUND_PURE.classify(cfg)</code>・<code>codegen(cfg)</code>・<code>simulate(cfg)</code> は Node VM で決定論的に動作します。</div>
  <div class="throws"><strong>制約診断：</strong> 非互換なデバイス選択や書式エラーには <code>compatible = false</code> の明示的な CDP エラーメッセージを返します。</div>
</div>
</div>

<h2 id="verified-cpp26">5. コンパイル＆実行検証済み C++26 プログラム</h2>
<p>以下の C++26 プログラムは <code>g++ 15.2 -std=c++26 -O2 -I include -pthread</code> でコンパイル・実行され、サンドボックスのシミュレーション結果と完全に一致しました：</p>
<script type="text/x-code" data-lang="cpp" data-title="検証済みプレイグラウンドシナリオ (g++ 15.2 -std=c++26)">
#include <cstddef>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace par = fast_io::parallel;

int main()
{
    fast_io::native_file nf{fast_io::io_temp};
    auto p2 = io::pprint(mnp::async(mnp::tx::dsync(nf)), 4, "WAL=", mnp::hexupper(4096)).get();
    io::println("p2 end_off=", p2);

    par::work_stealing_pool pool{4};
    char buf[24]{};
    fast_io::oregion_view reg{buf, sizeof(buf)};
    auto p3 = io::rprint(mnp::parallel(pool, mnp::tx::atomic_record(reg)), 0u,
                         mnp::left("NODE=", 8, '_'), mnp::fixed(3.14159, 2));
    io::println("p3 end_off=", p3, " data=", std::string_view{buf, p3});

    fast_io::native_file sf{fast_io::io_temp};
    io::print(sf, "  0x2a next");
    std::uint_least32_t x{};
    auto p4 = io::pscan(sf, 2, mnp::hex0x_get(x));
    io::println("p4 x=", x, " next_off=", p4);

    auto p5 = io::to<std::string>("0x", mnp::hexupper(255));
    io::println("p5 s=", p5);

    char const src[] = "STREAM_TO_REGION";
    fast_io::ibuffer_view in_s{src, src + 16};
    char dst[24]{};
    fast_io::oregion_view out_r{dst, sizeof(dst)};
    auto p6 = io::srtransmit(in_s, mnp::tx::atomic_record(out_r), 4u);
    io::println("p6 transmitted=", p6.transmitted);
}
</script>
<script type="text/x-code" data-lang="sh" data-title="実測 stdout (g++ 15.2 -std=c++26 -O2)">
p2 end_off=12
p3 end_off=12 data=NODE=___3.14
p4 x=42 next_off=6
p5 s=0xFF
p6 transmitted=16
</script>
<p>続いて <a href="#/memory-file-anim">メモリ・ファイル・バッファのアニメーションラボ</a> へ進み、RAM バッファポインタとディスク/領域のバイト変化を 1 ステップずつ確認してください。</p>
`
});
