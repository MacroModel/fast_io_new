FIO.page('ja', 'transmit', {
  title: 'transmit：9 通りモデル間転送',
  lead: 'Stream（S）・Positioned（P）・Region（R）の全組み合わせ間で中間ユーザー空間バッファを介さずに直接データを転送します。統一された「入力が先・出力が後」の引数順序、上限指定付き _some / _all オーバーロード、および透過的な async / parallel ディスパッチを備えます。',
  badges: [
    { kind: 'info', text: '3 × 3 = 9 モデル' },
    { kind: 'ok', text: 'transmit / _some / _all' }
  ],
  html: String.raw`
<div class="callout note"><strong>アプリケーションで fast_io を使いますか？</strong>ユーザーガイドを参照：<a href="#/tut-copy">高速コピー (transmit)</a></div>
<h2 id="overview">1. モデル間データ転送の設計</h2>
<p><code>fast_io::io</code> はすべてのコピーをバッファ付きストリームや一時コンテナ経由に強制するのではなく、3 つの I/O モデル（<a href="#/architecture">アーキテクチャ</a>）全体にわたる完全な <strong>3 × 3 転送マトリクス</strong>を提供します。</p>
<ul>
  <li><strong>Stream（<code>S</code>）</strong>：シーケンシャルな前方カーソル（<code>stream_input_device</code> / <code>stream_output_device</code>）。EOF まで転送するゼロアロケーションの <code>transmit</code>、最大 <code>bytes</code> バイトを扱う <code>transmit_some</code>、厳密に <code>bytes</code> バイトを要求する <code>transmit_all</code> をサポートします。</li>
  <li><strong>Positioned（<code>P</code>）</strong>：符号付きファイルオフセット <code>intfpos_t</code> を明示するモデル（<code>positioned_byte_input_device</code> / <code>positioned_byte_output_device</code>）。カーネル側のファイルオフセットを変更せずにシステムコールレベルの位置指定 I/O で転送します。</li>
  <li><strong>Region（<code>R</code>）</strong>：境界付きメモリまたは mmap ウィンドウ内の <code>std::size_t</code> オフセット（<code>region_byte_input_device</code> / <code>region_byte_output_device</code>）を対象とします。</li>
</ul>

<div class="callout warn">
  <p class="callout-title">公開 <code>io::*transmit*</code> と低水準 <code>operations::transmit_*</code> の引数順序</p>
  <p><code>fast_io::io</code> のすべての公開転送関数（および C++20 モジュール <a class="src" data-src="share/fast_io/fast_io_inc/io.inc" data-line="30">io.inc</a>）は<strong>入力が先、出力が後</strong>です（関数名接頭辞と一致し、たとえば <code>sptransmit(in_s, out_p, out_offset)</code> は <code>S</code> から <code>P</code> へ転送します）。一方、<code>fast_io::operations</code> の低水準プリミティブ（<code>transmit_until_eof(out, in)</code>、<code>transmit_some(out, in, count)</code>、<code>transmit_all(out, in, count)</code>）は他の内部 <code>operations::</code> 関数と同様に<strong>出力が先、入力が後</strong>を取ります。</p>
</div>

<h2 id="interactive-matrix">2. インタラクティブ 9 通り転送エクスプローラー</h2>
<p>転送元モデル（<code>S</code> / <code>P</code> / <code>R</code>）と転送先モデル（<code>S</code> / <code>P</code> / <code>R</code>）を選択し、必要に応じて <code>mnp::async</code> や <code>mnp::parallel</code> を切り替えると、そのエッジに対応する <code>fast_io::io</code> 呼び出しシグネチャと戻り値型を確認できます。</p>
<div class="fio-widget" data-widget="spr-matrix" data-config='{"model":"stream","op":"transmit","dstModel":"region"}'></div>

<h2 id="transmit-result">3. 結果型：<code>transmit_result</code></h2>
<p>同期の <code>transmit*</code> 呼び出しおよび非同期コルーチン <code>task&lt;transmit_result&gt;</code> は、いずれも <a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/common.h" data-line="1118">common.h</a> で定義されたオーバーフロー検知付きラッパーで転送量を返します。</p>

<h3 id="api-transmit-result"><code>fast_io::transmit_result</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
struct transmit_result
{
    ::fast_io::uintfpos_t transmitted{};

    inline constexpr bool is_overflowed() noexcept
    {
        constexpr auto mxval{::std::numeric_limits<::fast_io::uintfpos_t>::max()};
        return transmitted == mxval;
    }
};
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io</code>。定義：<a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/common.h" data-line="1118">common.h</a>（L1360 に出力フォーマット定義あり）。</p>
  <table class="params">
    <thead><tr><th>メンバー</th><th>型</th><th>意味とセマンティクス</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>transmitted</code></td><td><code>::fast_io::uintfpos_t</code></td><td>転送先へ正常に書き込まれた要素数（ストリーム単位）またはバイト数（<code>P</code>/<code>R</code> モデルおよび <code>*_some</code>/<code>*_all</code>）。</td><td>無制限転送が表現上限を超える場合は <code>std::numeric_limits&lt;uintfpos_t&gt;::max()</code> で飽和します。</td></tr>
      <tr><td><code>is_overflowed()</code></td><td><code>constexpr bool noexcept</code></td><td><code>transmitted</code> が飽和最大値センチネルに達した場合のみ <code>true</code> を返します。</td><td>出力デバイスへ <code>transmit_result</code> を印字すると、オーバーフロー時には 10 進数値の末尾に <code>'+'</code> が付加されます。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>注意：</strong><a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="12014">parallel/impl.h</a> にある同期 <code>mnp::parallel</code> ストリーム版 <code>io::transmit</code> 特殊化は直接 <code>std::uintmax_t</code> を返しますが、モデル間並列転送および非同期タスクは <code>transmit_result</code> を返します。</div>
</div>
</div>

<h2 id="stream-transmit">4. ストリーム間転送（<code>S → S</code>）</h2>
<p>ストリーム間転送は互換性のあるシーケンシャルデバイス対（<code>transfer_pair&lt;I, O&gt;</code>）を直接接続し、バッファ間直接コピー、利用可能な場合のカーネル空間コピー経路、または自動トランスコーダー融合を活用します。無制限の <code>io::transmit</code> は同一要素幅で入力 EOF まで転送し、制限付きの <code>io::transmit_some</code> および <code>io::transmit_all</code> は <code>operations::transmit_bytes_some</code> / <code>transmit_bytes_all</code> を介してバイト単位で転送します。</p>

<h3 id="api-stream-transmit"><code>io::transmit</code>・<code>io::transmit_some</code>・<code>io::transmit_all</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 無制限 S -> S（EOF まで、include/fast_io_freestanding_impl/async/operations.h L2220）
template <typename I, typename O>
    requires(!contains_annotation<I>() && !contains_annotation<O>() &&
             !async::details::has_async_intent<I, O> && !details::has_parallel_intent<I, O> &&
             transfer_pair<I, O>)
inline constexpr transmit_result transmit(I &&in, O &&out);

// 上限 bytes バイトの S -> S（include/fast_io_core_impl/operations/transmitimpl/models.h L894, L917）
template <::fast_io::stream_input_device InS, ::fast_io::stream_output_device OutS>
    requires(!async::details::has_async_intent<InS, OutS> && !details::has_parallel_intent<InS, OutS>)
inline constexpr ::fast_io::transmit_result transmit_some(InS &&in_s, OutS &&out_s,
                                                          ::std::uint_least64_t bytes);

template <::fast_io::stream_input_device InS, ::fast_io::stream_output_device OutS>
    requires(!async::details::has_async_intent<InS, OutS> && !details::has_parallel_intent<InS, OutS>)
inline constexpr ::fast_io::transmit_result transmit_all(InS &&in_s, OutS &&out_s,
                                                         ::std::uint_least64_t bytes);
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::io</code>。定義：<code>transmit</code> は <a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2220">operations.h</a>（<a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/until_eof.h" data-line="342">until_eof.h</a> へ委譲）、<code>transmit_some</code> / <code>transmit_all</code> は <a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="894">models.h</a>（<a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/bytes_some.h" data-line="189">bytes_some.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/bytes_all.h" data-line="104">bytes_all.h</a>）。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>デフォルト / 補足</th></tr></thead>
    <tbody>
      <tr><td><code>in</code> / <code>in_s</code></td><td><code>I&amp;&amp;</code> / <code>stream_input_device</code></td><td>転送元のシーケンシャル入力ストリーム。</td><td><code>transmit</code> は同一要素幅または融合トランスコーダーを対象とし、<code>transmit_some</code>/<code>_all</code> はバイト単位で処理します。</td></tr>
      <tr><td><code>out</code> / <code>out_s</code></td><td><code>O&amp;&amp;</code> / <code>stream_output_device</code></td><td>転送先のシーケンシャル出力ストリーム。</td><td><code>io::transmit</code> は <code>out</code> を <code>basic_output_operation_guard</code> で包み、所有権を持つ一時オブジェクトを成功時にのみ確定終了させます。</td></tr>
      <tr><td><code>bytes</code></td><td><code>std::uint_least64_t</code></td><td><code>transmit_some</code> の最大バイト数、または <code>transmit_all</code> の厳密必要バイト数。</td><td><code>transmit_some</code> は EOF で正常停止し、<code>transmit_all</code> は <code>bytes</code> バイト未満だとエラーになります。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>転送された要素数またはバイト数を保持する <code>fast_io::transmit_result</code>。</div>
  <div class="throws"><strong>例外：</strong>I/O 失敗時に <code>fast_io::error</code>（または Herbceptions <code>std::error</code>）を送出します。<code>transmit_all</code> は <code>bytes</code> バイト転送前に EOF へ達した場合も <code>parse_code::end_of_file</code> を送出します。</div>
</div>
</div>

<h2 id="nine-way-matrix">5. 完全 9 通りモデル間マトリクス（<code>S</code> / <code>P</code> / <code>R</code>）</h2>
<p><a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="939">models.h</a> に定義された非 <code>S→S</code> エッジは、2 文字の接頭辞（<code>sp</code>・<code>sr</code>・<code>ps</code>・<code>pp</code>・<code>pr</code>・<code>rs</code>・<code>rp</code>・<code>rr</code>）で転送元と転送先のモデルを表現します。すべての同期オーバーロードは <code>!has_async_intent&lt;In, Out&gt; &amp;&amp; !has_parallel_intent&lt;In, Out&gt;</code> で制約され、非同期・並列実行と曖昧さなく切り分けられます。</p>

<div class="table-wrap">
  <table>
    <thead><tr><th>組み合わせ</th><th>無制限 / 境界まで</th><th>2 引数 / 3 引数省略形</th><th>制限付き <code>_some</code>・<code>_all</code></th><th>カウント型</th></tr></thead>
    <tbody>
      <tr><td><code>S → S</code></td><td><code>transmit(in, out)</code></td><td>—</td><td><code>transmit_some</code> / <code>transmit_all</code></td><td><code>uint_least64_t</code></td></tr>
      <tr><td><code>S → P</code></td><td><code>sptransmit(in_s, out_p, out_pos = 0)</code></td><td>さらに <code>(in_s, out_p, out_off, out_sdir)</code></td><td><code>sptransmit_some</code> / <code>sptransmit_all</code></td><td><code>uint_least64_t</code></td></tr>
      <tr><td><code>S → R</code></td><td><code>srtransmit(in_s, out_r, out_pos = 0u)</code></td><td>さらに <code>(in_s, out_r, out_off, out_sdir)</code></td><td><code>srtransmit_some</code> / <code>srtransmit_all</code></td><td><code>std::size_t</code></td></tr>
      <tr><td><code>P → S</code></td><td><code>pstransmit(in_p, in_pos, out_s)</code></td><td>2 引数版（<code>0</code>）と <code>(in_p, in_off, in_sdir, out_s)</code></td><td><code>pstransmit_some</code> / <code>pstransmit_all</code></td><td><code>uint_least64_t</code></td></tr>
      <tr><td><code>P → P</code></td><td><code>pptransmit(in_p, in_pos, out_p, out_pos = 0)</code></td><td>2/3 引数版 + 片側/両側 <code>(Off, Anchor)</code></td><td><code>pptransmit_some</code> / <code>pptransmit_all</code></td><td><code>uint_least64_t</code></td></tr>
      <tr><td><code>P → R</code></td><td><code>prtransmit(in_p, in_pos, out_r, out_pos = 0u)</code></td><td>2/3 引数版 + 片側/両側 <code>(Off, Anchor)</code></td><td><code>prtransmit_some</code> / <code>prtransmit_all</code></td><td><code>std::size_t</code></td></tr>
      <tr><td><code>R → S</code></td><td><code>rstransmit(in_r, in_pos, out_s)</code></td><td>2 引数版（<code>0u</code>）と <code>(in_r, in_off, in_sdir, out_s)</code></td><td><code>rstransmit_some</code> / <code>rstransmit_all</code></td><td><code>std::size_t</code></td></tr>
      <tr><td><code>R → P</code></td><td><code>rptransmit(in_r, in_pos, out_p, out_pos = 0)</code></td><td>2/3 引数版 + 片側/両側 <code>(Off, Anchor)</code></td><td><code>rptransmit_some</code> / <code>rptransmit_all</code></td><td><code>std::size_t</code></td></tr>
      <tr><td><code>R → R</code></td><td><code>rrtransmit(in_r, in_pos, out_r, out_pos = 0u)</code></td><td>2 引数・<code>(in_r, out_r, out_pos)</code> と <code>(Off, Anchor)</code></td><td><code>rrtransmit_some</code> / <code>rrtransmit_all</code>（3 引数版あり）</td><td><code>std::size_t</code></td></tr>
    </tbody>
  </table>
</div>

<h3 id="api-s-to-pr">Stream 起点：<code>sptransmit*</code>・<code>srtransmit*</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// S -> P (models.h: 整数 / fpos / mnp::{beg,cur,end} または (out_off, out_sdir))
template <stream_input_device InS, positioned_byte_output_device OutP, fast_io::positioned_coordinate OutPos>
inline constexpr transmit_result sptransmit(InS &&in_s, OutP &&out_p, OutPos out_pos);
template <stream_input_device InS, positioned_byte_output_device OutP>
inline constexpr transmit_result sptransmit(InS &&in_s, OutP &&out_p); // out_offset = 0
template <stream_input_device InS, positioned_byte_output_device OutP, typename OutOff, typename OutAnchor>
    requires(fast_io::positioned_seekdir_anchor<OutOff, OutAnchor>)
inline constexpr transmit_result sptransmit(InS &&in_s, OutP &&out_p, OutOff out_off, OutAnchor out_sdir);

template <stream_input_device InS, positioned_byte_output_device OutP, fast_io::positioned_coordinate OutPos>
inline constexpr transmit_result sptransmit_some(InS &&in_s, OutP &&out_p, OutPos out_pos, std::uint_least64_t bytes);
template <stream_input_device InS, positioned_byte_output_device OutP, typename OutOff, typename OutAnchor>
    requires(fast_io::positioned_seekdir_anchor<OutOff, OutAnchor>)
inline constexpr transmit_result sptransmit_some(InS &&in_s, OutP &&out_p, OutOff out_off, OutAnchor out_sdir, std::uint_least64_t bytes);

template <stream_input_device InS, positioned_byte_output_device OutP, fast_io::positioned_coordinate OutPos>
inline constexpr transmit_result sptransmit_all(InS &&in_s, OutP &&out_p, OutPos out_pos, std::uint_least64_t bytes);
template <stream_input_device InS, positioned_byte_output_device OutP, typename OutOff, typename OutAnchor>
    requires(fast_io::positioned_seekdir_anchor<OutOff, OutAnchor>)
inline constexpr transmit_result sptransmit_all(InS &&in_s, OutP &&out_p, OutOff out_off, OutAnchor out_sdir, std::uint_least64_t bytes);

// S -> R (models.h: 整数 / fpos / mnp::{beg,end} または (out_off, out_sdir); cur はコンパイルエラー)
template <stream_input_device InS, region_byte_output_device OutR, fast_io::region_coordinate OutPos>
inline constexpr transmit_result srtransmit(InS &&in_s, OutR &&out_r, OutPos out_pos);
template <stream_input_device InS, region_byte_output_device OutR>
inline constexpr transmit_result srtransmit(InS &&in_s, OutR &&out_r); // out_offset = 0u
template <stream_input_device InS, region_byte_output_device OutR, typename OutOff, typename OutAnchor>
    requires(fast_io::region_seekdir_anchor<OutOff, OutAnchor>)
inline constexpr transmit_result srtransmit(InS &&in_s, OutR &&out_r, OutOff out_off, OutAnchor out_sdir);

template <stream_input_device InS, region_byte_output_device OutR, fast_io::region_coordinate OutPos>
inline constexpr transmit_result srtransmit_some(InS &&in_s, OutR &&out_r, OutPos out_pos, std::size_t bytes);
template <stream_input_device InS, region_byte_output_device OutR, typename OutOff, typename OutAnchor>
    requires(fast_io::region_seekdir_anchor<OutOff, OutAnchor>)
inline constexpr transmit_result srtransmit_some(InS &&in_s, OutR &&out_r, OutOff out_off, OutAnchor out_sdir, std::size_t bytes);

template <stream_input_device InS, region_byte_output_device OutR, fast_io::region_coordinate OutPos>
inline constexpr transmit_result srtransmit_all(InS &&in_s, OutR &&out_r, OutPos out_pos, std::size_t bytes);
template <stream_input_device InS, region_byte_output_device OutR, typename OutOff, typename OutAnchor>
    requires(fast_io::region_seekdir_anchor<OutOff, OutAnchor>)
inline constexpr transmit_result srtransmit_all(InS &&in_s, OutR &&out_r, OutOff out_off, OutAnchor out_sdir, std::size_t bytes);
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::io</code>。定義：<a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="999">models.h</a>。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>デフォルト / 補足</th></tr></thead>
    <tbody>
      <tr><td><code>in_s</code></td><td><code>stream_input_device</code></td><td>順に読み出す転送元ストリーム。</td><td><code>srtransmit</code> では入力 EOF または転送先の残り領域 <code>[resolved_out_offset, size)</code> が満杯になると停止します。</td></tr>
      <tr><td><code>out_p</code> / <code>out_r</code></td><td><code>positioned_byte_output_device</code> / <code>region_byte_output_device</code></td><td>位置指定書き込み先ファイルまたは境界付きメモリ／mmap 領域。</td><td>生バイト書き込みに対応している必要があります。</td></tr>
      <tr><td><code>out_pos / out_off, out_sdir</code></td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> または <code>(Off, Anchor)</code></td><td>転送先の開始座標（<code>P</code> は <code>beg</code>/<code>cur</code>/<code>end</code>；<code>R</code> は <code>beg</code>/<code>end</code> のみ・<code>cur</code> 拒否）。</td><td>2 引数無制限版では既定値 <code>0</code> / <code>0u</code>、<code>_some</code> と <code>_all</code> では必須です。</td></tr>
      <tr><td><code>bytes</code></td><td><code>std::uint_least64_t</code>（<code>S→P</code>）/ <code>std::size_t</code>（<code>S→R</code>）</td><td><code>_some</code> の上限バイト数または <code>_all</code> の厳密要求バイト数。</td><td><code>srtransmit_all</code> は解決後の <code>out_offset + bytes</code> が転送先領域容量を超えないことも検査します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>書き込まれた合計バイト数を収めた <code>fast_io::transmit_result</code>。</div>
  <div class="throws"><strong>例外：</strong>ストリーム／デバイスエラー、無効な解決座標、<code>R end(+n)</code> 超過、または <code>_all</code> での早期 EOF 時に <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<h3 id="api-p-to-spr">Positioned 起点：<code>pstransmit*</code>・<code>pptransmit*</code>・<code>prtransmit*</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// P -> S (models.h: Pos または (in_off, in_sdir); 2 引数版は in_pos = 0)
template <positioned_byte_input_device InP, fast_io::positioned_coordinate InPos, stream_output_device OutS>
inline constexpr transmit_result pstransmit(InP &&in_p, InPos in_pos, OutS &&out_s);
template <positioned_byte_input_device InP, stream_output_device OutS>
inline constexpr transmit_result pstransmit(InP &&in_p, OutS &&out_s);
template <positioned_byte_input_device InP, typename InOff, typename InAnchor, stream_output_device OutS>
    requires(fast_io::positioned_seekdir_anchor<InOff, InAnchor>)
inline constexpr transmit_result pstransmit(InP &&in_p, InOff in_off, InAnchor in_sdir, OutS &&out_s);
// _some / _all は (in_p, in_pos, out_s, bytes) または (in_p, in_off, in_sdir, out_s, bytes) を受付

// P -> P (models.h: 片側または両側エンドポイントで Pos または (Off, Anchor) に対応)
template <positioned_byte_input_device InP, fast_io::positioned_coordinate InPos,
          positioned_byte_output_device OutP, fast_io::positioned_coordinate OutPos>
inline constexpr transmit_result pptransmit(InP &&in_p, InPos in_pos, OutP &&out_p, OutPos out_pos);
template <positioned_byte_input_device InP, positioned_byte_output_device OutP>
inline constexpr transmit_result pptransmit(InP &&in_p, OutP &&out_p); // 0 -> 0（3 引数既定版あり）
// さらに in_p・out_p・両側への (Off, Anchor) オーバーロードを pptransmit / _some / _all に提供

// P -> R (models.h: P は beg/cur/end、R は beg/end のみに対応)
template <positioned_byte_input_device InP, fast_io::positioned_coordinate InPos,
          region_byte_output_device OutR, fast_io::region_coordinate OutPos>
inline constexpr transmit_result prtransmit(InP &&in_p, InPos in_pos, OutR &&out_r, OutPos out_pos);
template <positioned_byte_input_device InP, region_byte_output_device OutR>
inline constexpr transmit_result prtransmit(InP &&in_p, OutR &&out_r); // 0 -> 0u（3 引数既定版あり）
// さらに in_p・out_r・両側への (Off, Anchor) オーバーロードを prtransmit / _some / _all に提供
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::io</code>。定義：<a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="1148">models.h</a>。位置指定読み出しはファイル自身のシーケンシャルカーソルを変更しません。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>デフォルト / 補足</th></tr></thead>
    <tbody>
      <tr><td><code>in_p</code></td><td><code>positioned_byte_input_device</code></td><td>位置指定読み出しに対応した転送元デバイス。</td><td>2 引数および <code>(in_p, out, out_pos)</code> 3 引数オーバーロードでは <code>in_pos = 0</code>。</td></tr>
      <tr><td><code>in_pos / in_off, in_sdir</code></td><td><code>positioned_coordinate</code> または <code>(Off, Anchor)</code></td><td><code>in_p</code> 側の開始座標（<code>beg</code>/<code>cur</code>/<code>end</code>）。</td><td>明示元座標・<code>_some</code>・<code>_all</code> オーバーロードで必須です。</td></tr>
      <tr><td><code>out_s</code> / <code>out_p</code> / <code>out_r</code></td><td><code>stream</code> / <code>positioned</code> / <code>region</code> バイト出力</td><td>転送先の出力デバイス。</td><td><code>P→P</code> と <code>P→R</code> で <code>out_pos</code> を省略すると既定で <code>0</code> / <code>0u</code> になります。</td></tr>
      <tr><td><code>out_pos / out_off, out_sdir</code></td><td><code>positioned_coordinate</code>（<code>P</code>）/ <code>region_coordinate</code>（<code>R</code>）または <code>(Off, Anchor)</code></td><td>転送先座標（<code>P</code> は <code>cur</code> 可、<code>R</code> は <code>cur</code> 拒否）。</td><td>4 引数以上の無制限版および <code>_some</code>/<code>_all</code> で明示指定します。</td></tr>
      <tr><td><code>bytes</code></td><td><code>std::uint_least64_t</code> / <code>std::size_t</code></td><td>上限（<code>_some</code>）または厳密要求（<code>_all</code>）バイト数。</td><td><code>prtransmit_all</code> は転送元の残量と解決後の転送先領域境界の両方を検証します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>fast_io::transmit_result</code>。</div>
  <div class="throws"><strong>例外：</strong>OS I/O エラー、無効な解決座標、領域境界違反、または <code>_all</code> での早期 EOF 時に <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<h3 id="api-r-to-spr">Region 起点：<code>rstransmit*</code>・<code>rptransmit*</code>・<code>rrtransmit*</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// R -> S (models.h: beg/end 対応の Pos または (in_off, in_sdir); cur はコンパイルエラー)
template <region_byte_input_device InR, fast_io::region_coordinate InPos, stream_output_device OutS>
inline constexpr transmit_result rstransmit(InR &&in_r, InPos in_pos, OutS &&out_s);
template <region_byte_input_device InR, stream_output_device OutS>
inline constexpr transmit_result rstransmit(InR &&in_r, OutS &&out_s); // in_offset = 0u
template <region_byte_input_device InR, typename InOff, typename InAnchor, stream_output_device OutS>
    requires(fast_io::region_seekdir_anchor<InOff, InAnchor>)
inline constexpr transmit_result rstransmit(InR &&in_r, InOff in_off, InAnchor in_sdir, OutS &&out_s);
// _some / _all は (in_r, in_pos, out_s, bytes) または (in_r, in_off, in_sdir, out_s, bytes) を受付

// R -> P (models.h: R は beg/end、P は beg/cur/end に対応)
template <region_byte_input_device InR, fast_io::region_coordinate InPos,
          positioned_byte_output_device OutP, fast_io::positioned_coordinate OutPos>
inline constexpr transmit_result rptransmit(InR &&in_r, InPos in_pos, OutP &&out_p, OutPos out_pos);
template <region_byte_input_device InR, positioned_byte_output_device OutP>
inline constexpr transmit_result rptransmit(InR &&in_r, OutP &&out_p); // 0u -> 0（3 引数既定版あり）
// さらに in_r・out_p・両側への (Off, Anchor) オーバーロードを rptransmit / _some / _all に提供

// R -> R (models.h: 両側とも beg/end の Pos または (Off, Anchor); 2/3 引数省略形を維持)
template <region_byte_input_device InR, fast_io::region_coordinate InPos,
          region_byte_output_device OutR, fast_io::region_coordinate OutPos>
inline constexpr transmit_result rrtransmit(InR &&in_r, InPos in_pos, OutR &&out_r, OutPos out_pos);
template <region_byte_input_device InR, region_byte_output_device OutR>
inline constexpr transmit_result rrtransmit(InR &&in_r, OutR &&out_r); // 0u -> 0u
template <region_byte_input_device InR, region_byte_output_device OutR, fast_io::region_coordinate OutPos>
inline constexpr transmit_result rrtransmit(InR &&in_r, OutR &&out_r, OutPos out_pos); // in_offset = 0u
// さらに _some / _all の 3 引数 (in_r, out_r, bytes)・4/5 引数 Pos・(Off, Anchor) 版を提供
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::io</code>。定義：<a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="1657">models.h</a>。<code>rrtransmit*</code> にはさらに 3 引数の省略オーバーロード（<code>(in_r, out_r, out_pos)</code> / <code>(in_r, out_r, out_off, out_sdir)</code> / <code>(in_r, out_r, bytes)</code>）があり、領域先頭からの一括転送時に <code>0u, 0u</code> を書く手間を省けます。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>デフォルト / 補足</th></tr></thead>
    <tbody>
      <tr><td><code>in_r</code></td><td><code>region_byte_input_device</code></td><td>転送元の境界付きメモリまたは mmap 領域。</td><td>読み取り可能範囲は <code>[resolved_in_offset, region_size)</code> です。</td></tr>
      <tr><td><code>in_pos / in_off, in_sdir</code></td><td><code>region_coordinate</code> または <code>(Off, Anchor)</code></td><td><code>in_r</code> 内の開始座標（<code>beg</code> または非正の <code>end</code>；<code>cur</code> 拒否）。</td><td>2 引数・3 引数省略形では省略され、既定値 <code>0u</code> となります。</td></tr>
      <tr><td><code>out_s</code> / <code>out_p</code> / <code>out_r</code></td><td><code>stream</code> / <code>positioned</code> / <code>region</code> バイト出力</td><td>転送先の出力デバイス。</td><td><code>rrtransmit</code> は <code>out_r</code> をあふれさせないよう <code>min(転送元残量, 転送先残量)</code> バイトをコピーします。</td></tr>
      <tr><td><code>out_pos / out_off, out_sdir</code></td><td><code>positioned_coordinate</code>（<code>P</code>）/ <code>region_coordinate</code>（<code>R</code>）または <code>(Off, Anchor)</code></td><td>転送先座標（<code>P</code> は <code>cur</code> 可、<code>R</code> は <code>cur</code> 拒否）。</td><td>省略された 2 引数・3 引数オーバーロードでは既定値 <code>0</code> / <code>0u</code> になります。</td></tr>
      <tr><td><code>bytes</code></td><td><code>std::size_t</code></td><td>上限バイト数（<code>_some</code>）または厳密要求バイト数（<code>_all</code>）。</td><td>転送元残量（または <code>R→R</code> の転送先空き容量）が <code>bytes</code> 未満の場合、<code>_all</code> は失敗します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>fast_io::transmit_result</code>。</div>
  <div class="throws"><strong>例外：</strong>転送先書き込み失敗、または <code>_all</code> が要求 <code>bytes</code> を満たせない場合に <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<h2 id="indicators">6. 非同期・並列実行およびトランスコーダー融合</h2>
<p>片側または両側のエンドポイントを <code>mnp::async</code>（<a href="#/sync-async">同期と非同期</a>）または <code>mnp::parallel</code>（<a href="#/parallel">並列実行</a>）でラップするだけで、全 9 通りの転送が各実行モデルへ統一的にディスパッチされます。</p>
<ul>
  <li><strong>非同期 <code>io::transmit</code> と 9 通りコルーチン</strong>：<code>mnp::async</code> を伴う呼び出しは <a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2277">operations.h</a>（<code>S→S</code>）および <a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="4400">positioned_region.h</a>（全 9 通りで <code>task&lt;transmit_result&gt;</code> を返却、<code>rrtransmit*</code> は <code>auto</code> コルーチン推論を使用）へ解決されます。</li>
  <li><strong>トランスコーダー融合</strong>：<a class="src" data-src="examples/0044.async/transmit.cc" data-line="1">examples/0044.async/transmit.cc</a> のように <code>make_itranscoder</code> と <code>make_otranscoder</code> を <code>io::transmit(mnp::async(in), mnp::async(std::move(out)))</code> に渡すと、文字コード変換が転送ループへ直接融合されます。</li>
  <li><strong>並列および非同期×並列ハイブリッド</strong>：<code>mnp::parallel(pool, dev)</code> で包むと <a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="12014">parallel/impl.h</a> に、片側を <code>mnp::async</code>、もう片側を <code>mnp::parallel</code> にすると <a class="src" data-src="include/fast_io_hosted/async/parallel_coro.h" data-line="1910">parallel_coro.h</a>（<code>task&lt;transmit_result&gt;</code> 返却）にディスパッチされます。</li>
</ul>

<h2 id="examples">7. コンパイル・実行済みサンプル</h2>
<p>リポジトリ内の参考例：<a class="src" data-src="examples/0012.transmit/transmit.cc" data-line="1">0012.transmit/transmit.cc</a>（基本ストリーム転送）および <a class="src" data-src="examples/0044.async/transmit.cc" data-line="1">0044.async/transmit.cc</a>（非同期ストリーム＋トランスコーダー融合）。以下は全 9 経路と <code>async × parallel</code> ハイブリッド <code>rrtransmit</code> を GCC 15.2.0（C++26）で実際にコンパイル・実行した完全な自己完結プログラムです。</p>

<script type="text/x-code" data-lang="cpp" data-title="9 通りモデル間転送＋async×parallel 検証プログラム（C++26）">
#include <array>
#include <cstddef>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

int main()
{
    namespace io = fast_io::io;
    namespace mnp = fast_io::mnp;

    char const src_txt[]{"0123456789ABCDEF"};
    // 1. S -> S: transmit_some, transmit_all, transmit (EOF まで)
    {
        fast_io::ibuffer_view in_s{src_txt, src_txt + 16};
        char out_buf[32]{};
        fast_io::obuffer_view out_s{out_buf, out_buf + sizeof(out_buf)};
        auto r_some = io::transmit_some(in_s, out_s, 4);
        auto r_all  = io::transmit_all(in_s, out_s, 6);
        auto r_eof  = io::transmit(in_s, out_s);
        io::println("SS: some=", r_some, " all=", r_all, " eof=", r_eof,
                    " out=", std::string_view{out_buf, 16});
    }

    // 2-9. 全モデル間マトリクス (S->P, S->R, P->S, P->P, P->R, R->S, R->P, R->R)
    fast_io::native_file p1{fast_io::io_temp};
    fast_io::native_file p2{fast_io::io_temp};
    std::array<char, 16> r1{}, r2{};
    fast_io::ioregion_view reg1{r1.data(), r1.size()};
    fast_io::ioregion_view reg2{r2.data(), r2.size()};

    fast_io::ibuffer_view in_sp{src_txt, src_txt + 16};
    auto sp = io::sptransmit(in_sp, p1, 0);

    fast_io::ibuffer_view in_sr{src_txt, src_txt + 16};
    auto sr = io::srtransmit_all(in_sr, reg1, 0u, 16u);

    char ps_buf[16]{};
    fast_io::obuffer_view out_ps{ps_buf, ps_buf + 16};
    auto ps = io::pstransmit_some(p1, 4, out_ps, 8);

    auto pp = io::pptransmit_all(p1, 0, p2, 0, 16);
    auto pr = io::prtransmit_all(p2, 2, reg2, 0u, 8u);

    char rs_buf[16]{};
    fast_io::obuffer_view out_rs{rs_buf, rs_buf + 16};
    auto rs = io::rstransmit(reg1, 8u, out_rs);

    auto rp = io::rptransmit_some(reg1, 0u, p2, 32, 6);

    std::array<std::byte, 4096> big_src{}, big_dst{};
    big_src.fill(std::byte{0x5Au});
    fast_io::byte_iregion_view bsrc{big_src.data(), big_src.size()};
    fast_io::byte_ioregion_view bdst{big_dst.data(), big_dst.size()};
    fast_io::parallel::work_stealing_pool pool{2u};
    auto rr_sync = io::rrtransmit_all(reg1, 0u, reg2, 8u, 8u);
    auto rr_ap   = io::rrtransmit(mnp::async(bsrc), mnp::parallel(pool, bdst)).get();

    io::println("SP=", sp, " SR=", sr, " PS=", ps, " PP=", pp);
    io::println("PR=", pr, " RS=", rs, " RP=", rp, " RR_sync=", rr_sync, " RR_ap=", rr_ap);
    io::println("overflowed=", rr_ap.is_overflowed(), " rs_out=", std::string_view{rs_buf, 8});
}
</script>
<script type="text/x-code" data-lang="text" data-title="実行結果（g++ 15.2.0 -std=c++26 -O2）">
SS: some=4 all=6 eof=6 out=0123456789ABCDEF
SP=16 SR=16 PS=8 PP=16
PR=8 RS=8 RP=6 RR_sync=8 RR_ap=4096
overflowed=0 rs_out=89ABCDEF
</script>
`
});
