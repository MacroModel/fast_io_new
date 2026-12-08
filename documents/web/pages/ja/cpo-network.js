FIO.page('ja', 'cpo-network', {
  title: 'CPO ネットワークとポインタ収束',
  lead: 'fast_io が 959 個のコンセプトと 524 個の ADL カスタマイズポイント (CPO) を単一の依存ネットワークへ結びつける仕組みと、ポインタ収束テンプレート (「往指针靠拢的模板」) が深いラッパと 6 層ファイルモデルを生の char* / std::byte* ポインタと単一システムコールへ落とし込む構造を解説します。',
  badges: [
    { kind: 'info', text: '1504 ノード · 2313 エッジ' },
    { kind: 'ok', text: 'ポインタ収束' }
  ],
  html: String.raw`
<div class="callout note"><strong>ファイルやバッファ出力の使い方を知りたいだけですか？</strong>まずユーザーガイド（<a href="#/quickstart">クイックスタート</a>・<a href="#/tut-output">基本出力</a>・<a href="#/buffers">バッファとビュー</a>）をご覧ください。本ページはライブラリ開発者向けに内部 CPO ネットワークとポインタ収束を解説します。</div>

<p><strong>解決する課題：</strong><code>obuf_file</code> や観察ビュー・6 層ファイルハンドルを重ねても、なぜ実行時に仮想関数呼び出しのオーバーヘッドがゼロになるのでしょうか？通常の呼び出しは次の 2 行だけです：</p>
<script type="text/x-code" data-lang="cpp">
fast_io::obuf_file out("x.log");
fast_io::io::println(out, "n=", 42);
</script>
<p>コンパイラは ADL カスタマイズネットワークを辿ってラッパ階層を静的・段階的に剥がし、ホットパスを <code>[curr, end)</code> ポインタ書込みまたは単一のシステムコールへ収束させます。</p>

<h2 id="cpo-graph">1. コンセプトと CPO ネットワークアーキテクチャ</h2>
<p><code>fast_io</code> では、高水準操作 (<code>print</code>、<code>scan</code>、<code>transmit</code>、<code>to</code>) は仮想関数テーブルや単一の特性クラス特殊化を介しません。すべての能力は C++20 <code>concept</code> として表現され、その <code>requires</code> 節が実引数依存探索 (ADL) で見つかる自由関数 — カスタマイズポイントオブジェクト (CPO) — を検証します。<a class="src" data-src="documents/web/tools/gen-concepts.mjs" data-line="1">gen-concepts.mjs</a> でヘッダ群を走査すると、<strong>1504 ノード</strong>（961 個の定義から抽出された 959 コンセプト：公開 570、内部 <code>details</code> 389；524 CPO；17 ドメイン／レイヤハブ；4 基本操作）と <strong>2313 本の有向エッジ</strong> が得られます。</p>

<h3 id="cpo-kinds">1.1 CPO 種別 (<code>ck</code>) とエッジ種別</h3>
<p>各 CPO ノードにはヘッダから集計した種別 <code>ck</code> と定義箇所数 <code>nd</code> が付与されています。</p>
<div class="table-wrap">
<table>
  <thead><tr><th>CPO 種別 (<code>ck</code>)</th><th>命名と探索規則</th><th>コンセプトグラフでの役割</th><th>代表例</th></tr></thead>
  <tbody>
    <tr>
      <td><code>define</code></td>
      <td><code>*_define</code> 接尾辞、非修飾 ADL</td>
      <td>コンセプトの <code>requires</code> 式内で呼ばれる主要な拡張フック</td>
      <td><code>output_stream_ref_define</code>、<code>print_reserve_define</code>、<code>write_some_bytes_overflow_define</code></td>
    </tr>
    <tr>
      <td><code>adl</code></td>
      <td>非修飾かつ <code>_define</code> 以外の ADL 関数</td>
      <td>バッファポインタ取得・サイズ計算・特性マーカー</td>
      <td><code>obuffer_begin</code>、<code>obuffer_curr</code>、<code>obuffer_end</code>、<code>obuffer_set_curr</code>、<code>print_reserve_size</code></td>
    </tr>
    <tr>
      <td><code>function</code></td>
      <td>名前空間修飾付きヘルパ／ブリッジ呼び出し</td>
      <td><code>fast_io::operations</code> 内の正規化操作ブリッジ</td>
      <td><code>output_stream_ref</code>、<code>io_scan_alias</code></td>
    </tr>
  </tbody>
</table>
</div>
<p>2313 本のエッジは次の 5 種類に分かれます：<code>refines</code>（390 本：トップレベル連言精化）、<code>uses</code>（853 本：内部コンセプト参照）、<code>requires_cpo</code>（679 本：コンセプトから CPO への要求）、<code>op_domain</code>（47 本：ドメインハブ・操作・コンセプト接続）、<code>layer</code>（344 本：レイヤハブからのルート接続）。関連解説は <a href="#/concept-tree">コンセプトツリーと述語</a> と <a href="#/custom-types">オブジェクトにコンセプトを満たさせる</a> も参照してください。</p>

<h2 id="pointer-convergence">2. ポインタ収束テンプレート（「往指针靠拢的模板」）</h2>
<p><code>fast_io</code> の中核不変条件である<strong>ポインタ収束</strong>は、どれほど高水準のラッパやフォーマット対象が渡されても、コンパイル時の 2 段階正規化によって抽象を剥がし、ホットループを純粋な生ポインタ（<code>char_type*</code> および <code>::std::byte const*</code>）操作だけへ収束させます。</p>
<ol class="steps">
  <li><strong>境界射影 (<code>output_stream_ref</code>):</strong> 公開入口 <a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="26789">print_freestanding.h:26789</a> で <code>basic_output_operation_guard</code> が <a class="src" data-src="include/fast_io_core_impl/operations/refs/base.h" data-line="432">operations::output_stream_ref</a> を一度だけ呼び出します。所有ファイルやバッファラッパは <code>output_stream_ref_define</code> / <code>io_stream_ref_define</code> により非所有観察者や <code>basic_io_buffer_ref</code>（<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/io_buffer_ref.h" data-line="112">io_buffer_ref.h:112</a>）へ減衰します。</li>
  <li><strong>ポインタ三つ組 (<code>has_obuffer_basic_operations</code>):</strong> <a class="src" data-src="include/fast_io_core_impl/operations/refs/output_stream.h" data-line="47">operations/refs/output_stream.h:47</a> において、バッファ付きストリームは生ポインタを返す 4 つのインライン CPO（<code>obuffer_begin</code>、<code>obuffer_curr</code>、<code>obuffer_end</code>、<code>obuffer_set_curr</code>）を公開します。</li>
  <li><strong>高速パス直接書込とコールドパス・オーバーフロー:</strong> 残余領域 <code>end - curr</code> が予約サイズ以上なら <code>print_reserve_define</code> が <code>curr</code> へ直接フォーマットし <code>obuffer_set_curr</code> を更新するだけでシステムコール 0 回で完了します（<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="4543">print_freestanding.h:4543</a>）。溢れた場合のみ <a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/output.h" data-line="222">write_all_overflow_define</a> と <a class="src" data-src="include/fast_io_core_impl/operations/writeimpl/basis.h" data-line="513">write_all_bytes_cold_impl</a> へ進みます。</li>
  <li><strong>最下層バイトポインタ・システムコール葉:</strong> 型付き文字列範囲は <code>::std::byte const* [first, last)</code> へ変換され、<code>write_some_bytes_overflow_define</code> から OS のシステムコールを直接発行します（<a class="src" data-src="include/fast_io_hosted/platforms/posix/common.h" data-line="31">posix/common.h:31</a>）。</li>
</ol>

<script type="text/x-code" data-lang="cpp" data-title="ポインタ収束の高速パス vs コールドパス・オーバーフロー">
// 1. ホットパス: 生ポインタへの直接フォーマット (print_freestanding.h:4543-4582)
char_type *bcurr{obuffer_curr(outstm)};
char_type *bend{obuffer_end(outstm)};
bool fits{size <= print_obuffer_remaining_size<char_type, output>(bcurr, bend)};
if (fits) [[likely]]
{
    bcurr = print_reserve_define(io_reserve_type<char_type, value_type>, bcurr, t);
    obuffer_set_curr(outstm, bcurr); // syscall ゼロ; レジスタ上のポインタ更新のみ
}

// 2. コールドオーバーフローパス (writeimpl/basis.h:526-547)
while ((first = write_some_bytes_overflow_define(outsm, first, last)) != last) { ... }
</script>

<h3 id="six-file-layers">2.1 6 層ファイルモデルと下位 <code>io_observer</code> への <code>static_cast</code></h3>
<p>ホスト OS 向けファイルハンドルは上位から下位へ厳密な 6 層（<code>filebuf_file</code> &rarr; <code>c_file</code> &rarr; <code>posix_file</code> &rarr; <code>win32_file</code> &rarr; <code>nt_file</code> &rarr; <code>wine_file</code>）を構成します（<a href="#/device-layers">6 層ファイルモデル</a> 参照）。所有権ムーブは下位から上位へ向かい、上位から下位の <code>*_io_observer</code> へは明示的な <code>static_cast</code> 演算子でゼロコスト変換できます（<a class="src" data-src="include/fast_io_legacy_impl/filebuf/streambuf_io_observer.h" data-line="39">streambuf_io_observer.h:39</a>、<a class="src" data-src="include/fast_io_legacy_impl/c/impl.h" data-line="633">c/impl.h:633</a>、<a class="src" data-src="include/fast_io_hosted/platforms/posix.h" data-line="501">posix.h:501</a>、<a class="src" data-src="include/fast_io_hosted/platforms/win32.h" data-line="590">win32.h:590</a>、<a class="src" data-src="include/fast_io_hosted/platforms/nt.h" data-line="678">nt.h:678</a>、<a class="src" data-src="include/fast_io_hosted/platforms/wine/wine.h" data-line="15">wine.h:15</a>）。</p>

<h3 id="fast-vs-overflow">2.2 インタラクティブ・ポインタ収束アニメーション</h3>
<p>下のアニメーションで 5 つの実シナリオ（<code>obuf_file</code>、非バッファ <code>native_file</code>、ゼロシステムコール <code>oregion_view</code>、<code>c_file</code> の <a class="src" data-src="include/fast_io_legacy_impl/c/glibc.h" data-line="33">glibc.h:33</a> ポインタ操作、<code>io::to&lt;std::string&gt;</code>）を切り替え、ペイロード長とバッファ残量を変えて高速パスとオーバーフロー分岐を確認できます。</p>
<div class="fio-widget" data-widget="decay-flow" data-config='{"scenario":"obuf","bufferFree":16}'></div>

<h2 id="full-explorer">3. 全量コンセプト・CPO ネットワークエクスプローラ</h2>
<p>以下の Canvas2D ビューは決定論的 Barnes-Hut 四分木力学レイアウトにより<strong>全 1504 ノード・2313 エッジ</strong>をリアルタイムに描画します。レイヤ、ノード種別 (<code>hub &gt; op &gt; concept &gt; cpo</code>)、公開／内部 <code>details</code>（内部ノードは半透明表示）、エッジ種別で絞り込みでき、ノードをクリックすると k-hop 近傍が強調表示され、テンプレート引数・<code>requires</code> 式・ソース位置・クリック可能な隣接ノードを確認できます。</p>
<div class="fio-widget" data-widget="concept-network" data-config='{"height":580}'></div>

<h2 id="print-neighborhood">4. <code>op:print</code> の 2-Hop フォーカス近傍</h2>
<p>同じ完全グラフを <code>op:print</code>・<code>hops: 2</code> でフォーカスした表示です。値ドメインのコンセプト群（<code>printable</code>、<code>reserve_printable</code>、<code>dynamic_reserve_printable</code>、<code>precise_reserve_printable</code>、<code>scatter_printable</code>、<code>context_printable</code>）が <code>op_domain</code> 経由で SRP 出力デバイス（<code>stream_output_device</code>、<code>positioned_output_device</code>、<code>region_output_device</code>）および下層 CPO とどう接続するかを観察できます。</p>
<div class="fio-widget" data-widget="concept-network" data-config='{"focus":"print","hops":2,"height":440}'></div>

<h2 id="cpo-reference">5. 主要 CPO と <code>*_define</code> リファレンス</h2>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T>
    requires(::fast_io::operations::defines::has_output_or_io_stream_ref_define<T>)
inline constexpr decltype(auto) output_stream_ref(T &&t);
// T に対して探索される ADL フック: output_stream_ref_define(T &&t) または io_stream_ref_define(T &&t)
</script>
<div class="api-body">
  <p>名前空間: <code>fast_io::operations</code>。ソース: <a class="src" data-src="include/fast_io_core_impl/operations/refs/base.h" data-line="432">base.h:432</a>。公開境界で任意の出力ハンドルを正規化観察者へ 1 回だけ投影します。</p>
  <table class="params">
    <thead><tr><th>パラメータ / フック</th><th>型 / コンセプト</th><th>意味と契約</th><th>備考</th></tr></thead>
    <tbody>
      <tr><td>t</td><td><code>T&amp;&amp;</code> (<code>has_output_or_io_stream_ref_define</code>)</td><td>正規化出力観察者へ投影する所有者・ラッパ・観察者。</td><td>戻り型に <code>output_char_type</code> 定義が必須。</td></tr>
      <tr><td>output_stream_ref_define</td><td>ADL CPO (<code>ck=define</code>)</td><td>可変非 cv 左値観察者（借用）または右辺値プロキシ（1 回実体化）を返す。</td><td><code>storable_output_stream_ref_result</code> を満たすこと。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値:</strong> 借用時は正規化観察者への左値参照、値返却時は実体化されたプロキシ値。</div>
  <div class="throws"><strong>例外:</strong> 条件付き <code>noexcept(output_stream_ref_nothrow&lt;T&gt;)</code>。ADL フックまたはムーブ構築が送出した場合のみ伝播します。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
char_type *obuffer_begin(T out) noexcept;
char_type *obuffer_curr(T out) noexcept;
char_type *obuffer_end(T out) noexcept;
void obuffer_set_curr(T out, char_type *ptr) noexcept;
</script>
<div class="api-body">
  <p>コンセプト: <code>fast_io::operations::decay::defines::has_obuffer_basic_operations</code> (<a class="src" data-src="include/fast_io_core_impl/operations/refs/output_stream.h" data-line="47">output_stream.h:47</a>)。<code>basic_io_buffer_ref</code> (<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/output.h" data-line="274">output.h:274</a>)、<code>c_io_observer_unlocked</code> (<a class="src" data-src="include/fast_io_legacy_impl/c/glibc.h" data-line="33">glibc.h:33</a>)、<code>io_strlike_reference_wrapper</code> (<a class="src" data-src="include/fast_io_core_impl/operations/strlike_reference_wrapper.h" data-line="186">strlike_reference_wrapper.h:186</a>) が実装。</p>
  <table class="params">
    <thead><tr><th>パラメータ / CPO</th><th>型</th><th>意味と不変条件</th><th>備考</th></tr></thead>
    <tbody>
      <tr><td>out</td><td>正規化観察者 <code>T</code></td><td>連続書き込み領域 <code>[begin, end)</code> と現在位置 <code>curr</code> を持つバッファ観察者。</td><td><code>begin &lt;= curr &lt;= end</code> を保証。</td></tr>
      <tr><td>ptr</td><td><code>output_char_type*</code></td><td>メモリ直書き後に <code>obuffer_set_curr(out, ptr)</code> へ渡す更新済みカーソル。</td><td>ポインタ代入のみで I/O は発行しない。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値:</strong> <code>begin/curr/end</code> は厳密な <code>output_char_type*</code> ポインタ、<code>obuffer_set_curr</code> は <code>void</code>。</div>
  <div class="throws"><strong>例外:</strong> 組込みバッファおよび strlike アダプタではすべて <code>noexcept</code>。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
void write_all_overflow_define(T out, char_type const *first, char_type const *last);
std::byte const *write_some_bytes_overflow_define(T out, std::byte const *first, std::byte const *last);
</script>
<div class="api-body">
  <p>ソース: <a class="src" data-src="include/fast_io_core_impl/operations/refs/output_stream.h" data-line="103">output_stream.h:103-110</a>、<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/output.h" data-line="222">io_buffer/output.h:222</a>、<a class="src" data-src="include/fast_io_hosted/platforms/posix/common.h" data-line="98">posix/common.h:98</a>。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型</th><th>意味と有効範囲</th><th>備考</th></tr></thead>
    <tbody>
      <tr><td>out</td><td>正規化観察者 <code>T</code></td><td>バッファハンドル (<code>write_all_overflow_define</code>) または OS 記述子観察者 (<code>write_some_bytes_overflow_define</code>)。</td><td>高速パスが溢れた場合または非バッファ直書き時にのみ呼ばれる。</td></tr>
      <tr><td>first, last</td><td><code>char_type const*</code> / <code>std::byte const*</code></td><td>残余バッファをフラッシュした後に出力する半開連続区間 <code>[first, last)</code>。</td><td><code>first == last</code> なら 0 バイト出力。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値:</strong> <code>write_all_overflow_define</code> は <code>void</code>、<code>write_some_bytes_overflow_define</code> は書込済み末尾を指す <code>std::byte const*</code>。</div>
  <div class="throws"><strong>例外:</strong> OS 書込失敗時はプラットフォーム例外（例: <code>fast_io::posix_error</code> / <code>win32_error</code>）を送出。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type>
constexpr std::size_t print_reserve_size(io_reserve_type_t<char_type, T>) noexcept;

template <std::integral char_type>
constexpr char_type *print_reserve_define(io_reserve_type_t<char_type, T>, char_type *iter, T val);
</script>
<div class="api-body">
  <p>コンセプト: <code>fast_io::reserve_printable&lt;char_type, T&gt;</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="510">operation.h:510</a>)。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型</th><th>意味と契約</th><th>備考</th></tr></thead>
    <tbody>
      <tr><td>io_reserve_type&lt;C,T&gt;</td><td><code>io_reserve_type_t&lt;char_type, T&gt;</code></td><td>文字型と値型を ADL へ伝えるタグ。</td><td><code>print_reserve_size</code> は <code>0 &lt; size &lt; PTRDIFF_MAX</code> の定数式必須。</td></tr>
      <tr><td>iter</td><td><code>char_type*</code></td><td><code>print_reserve_size</code> 以上の空きを持つ書込先ポインタ。</td><td><code>obuffer</code> や <code>oregion_view</code> 内部を直接指せる。</td></tr>
      <tr><td>val</td><td><code>T</code></td><td><code>[iter, iter + size)</code> へ直接フォーマットする値。</td><td>終端 NUL なしの末尾ポインタを返す。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値:</strong> <code>print_reserve_size</code> は静的上限 <code>std::size_t</code>、<code>print_reserve_define</code> は更新後の <code>char_type*</code>。</div>
  <div class="throws"><strong>例外:</strong> 整数・ポインタ・多くのカスタムフォーマッタは <code>noexcept</code>。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
constexpr std::size_t region_size_define(basic_oregion_view<Val> v) noexcept;
constexpr Val *region_output_data_define(basic_oregion_view<Val> v) noexcept;
</script>
<div class="api-body">
  <p>コンセプト: <code>fast_io::io::contiguous_output_region</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="476">region_io.h:476</a>, <a class="src" data-src="include/fast_io_core_impl/region_view.h" data-line="456">region_view.h:456</a>)。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型</th><th>意味と不変条件</th><th>備考</th></tr></thead>
    <tbody>
      <tr><td>v</td><td><code>basic_oregion_view&lt;Val&gt;</code></td><td>非所有の有界メモリ領域 <code>[begin_ptr, end_ptr)</code>。</td><td>バッファなし・ヒープ確保なし・syscall ゼロ。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値:</strong> <code>region_size_define</code> はバイト容量 (<code>std::size_t</code>)、<code>region_output_data_define</code> は書込可能基底ポインタ <code>Val*</code>。</div>
  <div class="throws"><strong>例外:</strong> 両 CPO は厳密に <code>noexcept</code>。範囲外の <code>io::rprint</code> は書込前に領域オーバーフロー例外を送出。</div>
</div>
</div>

<h2 id="verified-cpp">6. コンパイル・実行検証済み C++26 カスタム CPO サンプル</h2>
<p>以下のスタンドアロンプログラムはカスタム <code>reserve_printable</code> 型 <code>demo::cpo_point</code> と <code>output_stream_ref_define</code>・<code>obuffer_*</code>・<code>obuffer_overflow</code>・<code>write_all_overflow_define</code> を備えたカスタムデバイス <code>demo::tiny_put_sink</code> を定義し、高速パス・オーバーフローフラッシュ・ゼロ syscall <code>oregion_view</code>・<code>io::to&lt;std::string&gt;</code> を検証します。</p>
<script type="text/x-code" data-lang="cpp" data-title="cpo_pointer_convergence_demo.cc">
#include <array>
#include <cstddef>
#include <string>
#include <string_view>
#include <fast_io.h>

namespace demo
{

struct cpo_point { int x{}; int y{}; };

template <::std::integral char_type>
inline constexpr ::std::size_t print_reserve_size(
    ::fast_io::io_reserve_type_t<char_type, cpo_point>) noexcept
{
    constexpr ::std::size_t int_bound{
        ::fast_io::print_reserve_size(::fast_io::io_reserve_type<char_type, int>)};
    return 3u + 2u * int_bound;
}

template <::std::integral char_type>
inline constexpr char_type *print_reserve_define(
    ::fast_io::io_reserve_type_t<char_type, cpo_point>,
    char_type *iter, cpo_point pt) noexcept
{
    *iter++ = static_cast<char_type>('(');
    iter = ::fast_io::print_reserve_define(::fast_io::io_reserve_type<char_type, int>, iter, pt.x);
    *iter++ = static_cast<char_type>(',');
    iter = ::fast_io::print_reserve_define(::fast_io::io_reserve_type<char_type, int>, iter, pt.y);
    *iter++ = static_cast<char_type>(')');
    return iter;
}

struct tiny_put_sink
{
    ::std::array<char, 8> buf{};
    char *curr{buf.data()};
    ::std::string committed;
    ::std::size_t overflow_flushes{};
};

struct tiny_put_sink_ref
{
    using output_char_type = char;
    tiny_put_sink *sink{};
};

inline constexpr tiny_put_sink_ref output_stream_ref_define(tiny_put_sink &s) noexcept { return {&s}; }
inline constexpr tiny_put_sink_ref output_stream_ref_define(tiny_put_sink_ref r) noexcept { return r; }
inline constexpr char *obuffer_begin(tiny_put_sink_ref r) noexcept { return r.sink->buf.data(); }
inline constexpr char *obuffer_curr(tiny_put_sink_ref r) noexcept { return r.sink->curr; }
inline constexpr char *obuffer_end(tiny_put_sink_ref r) noexcept { return r.sink->buf.data() + r.sink->buf.size(); }
inline constexpr void obuffer_set_curr(tiny_put_sink_ref r, char *p) noexcept { r.sink->curr = p; }

inline void write_all_overflow_define(tiny_put_sink_ref r, char const *first, char const *last)
{
    auto *s = r.sink;
    if (s->curr != s->buf.data())
    {
        s->committed.append(s->buf.data(), static_cast<::std::size_t>(s->curr - s->buf.data()));
        s->curr = s->buf.data();
    }
    if (first != last) s->committed.append(first, static_cast<::std::size_t>(last - first));
    ++s->overflow_flushes;
}

inline void obuffer_overflow(tiny_put_sink_ref r, char ch) { write_all_overflow_define(r, &ch, &ch + 1); }

inline void output_stream_buffer_flush_define(tiny_put_sink_ref r)
{
    auto *s = r.sink;
    if (s->curr != s->buf.data())
    {
        s->committed.append(s->buf.data(), static_cast<::std::size_t>(s->curr - s->buf.data()));
        s->curr = s->buf.data();
    }
}

} // namespace demo

static_assert(::fast_io::reserve_printable<char, demo::cpo_point>);
static_assert(::fast_io::io::buffered_stream_output_device<demo::tiny_put_sink>);

int main()
{
    demo::tiny_put_sink sink;
    ::fast_io::io::print(sink, demo::cpo_point{3, 4}); // 8B バッファへの高速パス
    auto const buffered_after_fast{static_cast<::std::size_t>(sink.curr - sink.buf.data())};
    auto const flushes_after_fast{sink.overflow_flushes};

    ::fast_io::io::print(sink, demo::cpo_point{100, 200}); // write_all_overflow_define を起動
    ::fast_io::operations::output_stream_buffer_flush(sink);

    char reg_buf[24]{};
    ::fast_io::oregion_view reg{reg_buf};
    auto const reg_end{::fast_io::io::rprint(reg, 0u, "R:", demo::cpo_point{7, 9})};
    auto const str_val{::fast_io::io::to<::std::string>("TO:", demo::cpo_point{1, 2})};

    ::fast_io::io::println(
        "fast_buffered=", buffered_after_fast,
        " fast_flushes=", flushes_after_fast,
        " total_flushes=", sink.overflow_flushes,
        " sink=\"", sink.committed, "\"",
        " region_end=", reg_end,
        " region=\"", ::std::string_view(reg_buf, reg_end), "\"",
        " to=\"", str_val, "\"");
}
</script>
<script type="text/x-code" data-lang="text" data-title="実測標準出力 (g++ -std=c++26 -O2 -I include -pthread)">
fast_buffered=5 fast_flushes=0 total_flushes=1 sink="(3,4)(100,200)" region_end=7 region="R:(7,9)" to="TO:(1,2)"
</script>
`
});
