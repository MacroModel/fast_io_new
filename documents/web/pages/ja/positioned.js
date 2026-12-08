FIO.page('ja', 'positioned', {
  title: 'P · 位置指定意味論 (pprint / pscan)',
  lead: '明示的な非負 fast_io::intfpos_t バイトアドレッシング：共有シーク状態を一切書き換えないカーソルレスランダムファイル I/O。ファイル拡張を許容し、スキャナが消費した厳密な終了オフセットを返します。',
  badges: [
    { kind: 'layer-positioned', text: 'P · 位置指定' },
    { kind: 'ok', text: 'カーソルレス明示オフセット' }
  ],
  html: String.raw`
<div class="callout note"><strong>アプリケーションで fast_io を使いますか？</strong>ユーザーガイドを参照：<a href="#/tut-positioned">位置指定アクセスと基準位置</a></div>
<h2 id="offset-invariance">1. 明示的 <code>intfpos_t</code> オフセットとカーソル不変性</h2>
<p><strong>Positioned（位置指定、P）</strong> モデルは、暗黙の可変シークカーソル <span class="math">σ</span> を各呼び出しの明示バイトアドレス <code>fast_io::intfpos_t offset</code> で置き換え、OS の位置指定システムコール（POSIX の <code>pread</code>/<code>pwrite</code>/<code>preadv</code>/<code>pwritev</code>、Win32/NT のオーバーラップオフセット、あるいは <a href="#/sync-async"><code>mnp::async</code></a> 下のカーネルリング SQE）へ直接降下します。<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="9">operations/region/impl.h</a> の実装は次の 4 つの厳格な保証を維持します。</p>
<ul>
  <li><strong>共有カーソル不変性</strong>：位置指定の読み書きはハンドルの下位ストリームシークポインタを参照も変更もしません。同一の <code>native_file</code> 上で、ストリーム書き込みスレッドと複数の位置指定リーダー／ライターが <span class="math">σ</span> を通じて干渉することはありません。</li>
  <li><strong>ファイル拡張の許容</strong>：上限固定の <a href="#/region">Region (R)</a> ビューとは異なり、<code>pprint</code>、<code>pwrite_all</code>、<code>pfill</code> は現在の EOF 以降へ書き込むことで、OS がサポートする通常ファイルを拡張できます。</li>
  <li><strong>スキャナによる厳密なオフセット進行</strong>：<code>io::pscan</code> は <code>positioned_scan_stream</code>（<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="950">impl.h</a>）内の 4 KiB スライディング先読みウィンドウ（<code>cap_elems = 4096u / sizeof(Char)</code>）で読み込みますが、<code>exact_cursor_offset()</code> を返すため、戻り値は<strong>スキャナが実際に消費したバイト数のみ</strong>進み、先読みチャンクサイズには左右されません。</li>
  <li><strong>負オフセットの拒否</strong>：<code>offset &lt; 0</code> の引数はシステムコールを発行する前に即座に <code>parse_code::invalid</code>（<code>-fherbceptions</code> 下では <code>std::parse_errc::invalid</code>）を送出します（<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="317">impl.h</a>）。</li>
</ul>

<h2 id="positioned-concepts">2. 位置指定デバイスコンセプトと正規化カスケード</h2>
<p>位置指定エンドポイントは正規化カスケード <code>positioned_in_normalize</code> / <code>positioned_out_normalize</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="328">region_io.h</a>）を通過します：<code>positioned_*_ref_define</code> &rarr; <code>positioned_io_ref_define</code> &rarr; 単方向ストリーム参照 &rarr; <code>io_stream_ref_define</code> &rarr; 生デバイス。</p>
<div class="table-wrap">
<table>
  <thead><tr><th>コンセプト / 構造体</th><th>ヘッダ</th><th>要件と意味</th></tr></thead>
  <tbody>
    <tr><td><code>positioned_input_device</code> / <code>positioned_output_device</code> / <code>positioned_io_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="455">region_io.h</a></td><td>正規化されたオブザーバが <code>pread_*_underflow_define</code> または <code>pwrite_*_overflow_define</code>（バイトまたは文字単位）を満たします。</td></tr>
    <tr><td><code>positioned_byte_input_device</code> / <code>positioned_byte_output_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="542">region_io.h</a></td><td><code>pscan</code>、<code>pfill</code>、<code>ptranscode</code>、およびモデル間転送が要求する明示バイトアドレス指定可能デバイスです。</td></tr>
    <tr><td><code>positioned_char_input_device</code> / <code>positioned_char_output_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="556">region_io.h</a></td><td>文字要素単位の位置指定 CPO（<code>pread_some_underflow_define</code> / <code>pwrite_some_overflow_define</code>）をサポートします。</td></tr>
    <tr><td><code>vectored_positioned_input_device</code> / <code>vectored_positioned_output_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="602">region_io.h</a></td><td>スキャッタ／ギャザー CPO <code>scatter_pread_some_bytes_underflow_define</code> / <code>scatter_pwrite_some_bytes_overflow_define</code>（<code>preadv</code>/<code>pwritev</code>）をサポートします。</td></tr>
    <tr><td><code>positioned_transcode_result</code></td><td><a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="34">impl.h</a></td><td>戻り値構造体 <code>{ size_t in_consumed; size_t out_written; intfpos_t new_in_offset; intfpos_t new_out_offset; }</code>。</td></tr>
  </tbody>
</table>
</div>

<h2 id="interactive-spr">3. インタラクティブ S · P · R エクスプローラ</h2>
<p>任意のオフセットでの <code>pprint</code>、<code>pprintln</code>、<code>pscan</code>、およびモデル間 <code>transmit</code> の動作を試し、負のオフセットを指定して検証エラーの挙動を確認できます。</p>
<div class="fio-widget" data-widget="spr-matrix" data-config='{"model":"positioned","op":"print","offset":4}'></div>

<h2 id="api-reference">4. 位置指定 API とパラメータリファレンス</h2>

<h3 id="api-pprint-pscan">4.1 書式付き位置指定 I/O（<code>io::pprint</code>、<code>io::pprintln</code>、<code>io::pscan</code>）</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral DefaultChar = char, typename Dev, fast_io::positioned_coordinate Pos, typename... Args>
inline fast_io::intfpos_t pprint(Dev &&dev, Pos pos, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Dev, fast_io::io_offset_value Off,
          fast_io::positioned_seekdir_anchor Anchor, typename... Args>
inline fast_io::intfpos_t pprint(Dev &&dev, Off off, Anchor sdir, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Dev, fast_io::positioned_coordinate Pos, typename... Args>
inline fast_io::intfpos_t pprintln(Dev &&dev, Pos pos, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Dev, fast_io::io_offset_value Off,
          fast_io::positioned_seekdir_anchor Anchor, typename... Args>
inline fast_io::intfpos_t pprintln(Dev &&dev, Off off, Anchor sdir, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::io</code>。ソース：<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="5256">impl.h</a>。単一座標 <code>Pos</code>（非負整数、<code>fast_io::fpos</code>、<code>mnp::beg</code>/<code>cur</code>/<code>end</code>）または <code>(off, sdir)</code> アンカー指定の双方を受け付けます。可能な限り境界付きスタックステージングで <code>args...</code> を書式化し（巨大な出力は <code>positioned_output_sink</code> 経由）、解決後の絶対オフセットへ書き込みます。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 補足</th></tr></thead>
    <tbody>
      <tr><td>DefaultChar</td><td><code>std::integral</code></td><td>生バイト位置指定デバイスへ書式化する際のコード単位型。</td><td>既定は <code>char</code>。</td></tr>
      <tr><td>dev</td><td><code>Dev&amp;&amp;</code>（<code>positioned_output_device</code>、トランスコーダ、または <code>mnp::tx</code>/<code>mnp::async</code>/<code>mnp::parallel</code> ラップ済み）</td><td>出力先デバイス（<code>native_file&amp;</code>、<code>posix_io_observer</code> など）。デバイス自身のストリームシークカーソルを変更しません。</td><td>通常ファイルの EOF を超えて書き込むことで拡張できます。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> または <code>(io_offset_value, positioned_seekdir_anchor)</code></td><td>非負整数、<code>fpos</code>、<code>mnp::beg(n&ge;0)</code>、<code>mnp::cur(n)</code>、<code>mnp::end(n)</code>、または <code>(off, seek_beg|seek_cur|seek_end|seekdir)</code>。</td><td><code>mnp::cur(n)</code> はストリームカーソルを参照しますが移動しません。静的負定数はコンパイル時拒否。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code>（<code>printable</code>）</td><td>出力可能な値とマニピュレータ。<code>pprintln</code> は同一出力スパンに <code>'\n'</code> を含めて書き込みます。</td><td>静的上限が 512 B 以下の場合 <code>emit_pprint_static_stack_fast_path</code> を通ります。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>解決後絶対位置 <code>+ bytes_written</code> に等しい <code>fast_io::intfpos_t</code>（<code>mnp::async</code> 使用時は <code>async::task&lt;intfpos_t&gt;</code>）。</div>
  <div class="throws"><strong>例外：</strong>解決結果が <code>&lt; 0</code> の場合 <code>fast_io::error</code>（<code>parse_code::invalid</code> と一致 / Invalid argument）、オーバーフロー時 <code>parse_code::overflow</code>、OS 失敗時 <code>fast_io::error</code>。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral DefaultChar = char, typename Dev, fast_io::positioned_coordinate Pos, typename... Args>
inline fast_io::intfpos_t pscan(Dev &&dev, Pos pos, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Dev, fast_io::io_offset_value Off,
          fast_io::positioned_seekdir_anchor Anchor, typename... Args>
inline fast_io::intfpos_t pscan(Dev &&dev, Off off, Anchor sdir, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::io</code>。ソース：<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="5310">impl.h</a>。<code>positioned_scan_stream</code>（<code>make_itranscoder</code> 使用時は <code>itranscoder_window_reader</code>）を経由し、解決後のバイト座標から順次フィールドを解析します。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 補足</th></tr></thead>
    <tbody>
      <tr><td>DefaultChar</td><td><code>std::integral</code></td><td>スライディングバッファウィンドウから読み取る文字単位。</td><td>既定は <code>char</code>（トランスコーダ時はその <code>input_char_type</code> を優先）。</td></tr>
      <tr><td>dev</td><td><code>Dev&amp;&amp;</code>（<code>positioned_byte_input_device</code> または <code>make_itranscoder</code>）</td><td>読み取り可能な位置指定デバイス。内部で 4 KiB チャンク単位に読み込みますが、ファイルのシークカーソルは動きません。</td><td><code>mnp::async</code> による非同期スキャンに対応します。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> または <code>(io_offset_value, positioned_seekdir_anchor)</code></td><td>開始座標：非負整数、<code>fpos</code>、<code>mnp::beg</code>/<code>cur</code>/<code>end</code>、または <code>(off, sdir)</code>。</td><td><code>off = io::pscan(f, off, x)</code> と連鎖させて連続フィールドを読めます。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code>（スキャン先参照）</td><td>左から右へ値が格納される可変変数またはスキャンマニピュレータ。</td><td>内部で 4 KiB 先読みしても正確な消費終了オフセットを返します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>解決後開始オフセット <code>+ exact_consumed_bytes</code> に等しい <code>fast_io::intfpos_t</code>（トランスコーダ時はデコード済み消費バイト数ベース）。</div>
  <div class="throws"><strong>例外：</strong>負オフセットまたは構文不正で <code>parse_code::invalid</code>、早期 EOF で <code>parse_code::end_of_file</code>、数値・オフセットオーバーフローで <code>parse_code::overflow</code> を送出します。</div>
</div>
</div>

<h3 id="api-pfill-ptranscode">4.2 一括充填とコード変換（<code>operations::pfill</code>、<code>operations::ptranscode</code>）</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename Dev, fast_io::positioned_coordinate Pos = fast_io::intfpos_t>
inline fast_io::intfpos_t pfill(Dev &&dev, Pos pos, std::size_t byte_count,
                                std::byte value = std::byte{}) FAST_IO_HERBCEPTIONS_THROWS;

template <typename Dev, fast_io::io_offset_value Off, fast_io::positioned_seekdir_anchor Anchor>
inline fast_io::intfpos_t pfill(Dev &&dev, Off off, Anchor sdir, std::size_t byte_count,
                                std::byte value = std::byte{}) FAST_IO_HERBCEPTIONS_THROWS;

template <typename InDev, fast_io::positioned_coordinate InPos,
          typename OutDev, fast_io::positioned_coordinate OutPos, typename Engine>
inline fast_io::positioned_transcode_result
ptranscode(InDev &&in, InPos in_pos, std::size_t in_bytes,
           OutDev &&out, OutPos out_pos, Engine &&engine) FAST_IO_HERBCEPTIONS_THROWS;
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::operations</code>。ソース：<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="5352">pfill</a>、<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="5398">ptranscode</a>。4 KiB チャンク単位で位置指定バイト範囲を充填するか、2 つの位置指定エンドポイント間で <code>bounded_transcoder</code> を駆動します（<code>ptranscode</code> は入出力双方に <code>Pos</code> と <code>(Off, Anchor)</code> の 4 オーバーロードを備えます）。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 補足</th></tr></thead>
    <tbody>
      <tr><td>dev / in / out</td><td><code>positioned_byte_*_device</code></td><td>入力元・出力先の位置指定バイトデバイス（<code>in</code> と <code>out</code> は重複しないオフセットで同一ファイルを指せます）。</td><td>カーソルレスで動作します。</td></tr>
      <tr><td>pos / in_pos / out_pos / off, sdir</td><td><code>positioned_coordinate</code> または <code>(io_offset_value, positioned_seekdir_anchor)</code></td><td>開始座標（非負整数、<code>fpos</code>、<code>mnp::beg</code>/<code>cur</code>/<code>end</code>、または <code>(off, sdir)</code>）。</td><td>負の解決オフセットは <code>parse_code::invalid</code> を送出します。</td></tr>
      <tr><td>byte_count / in_bytes</td><td><code>std::size_t</code></td><td>充填するバイト数、または <code>in</code> から読み込む厳密なバイト数。</td><td><code>0u</code> の場合は何もせず解決後オフセットを返します。</td></tr>
      <tr><td>value</td><td><code>std::byte</code></td><td>区間 <code>[abs_offset, abs_offset + byte_count)</code> に書き込む充填バイト値。</td><td>既定は <code>std::byte{}</code>（<code>0x00</code>）。</td></tr>
      <tr><td>engine</td><td><code>bounded_transcoder</code></td><td><code>transcoders::base64_encode{}</code>、<code>lf_to_crlf{}</code>、<code>utf_wire</code> などの変換エンジン（末尾で <code>transcode_finish</code> を実行）。</td><td>末尾に不完全なコード単位が残ると <code>parse_code::invalid</code> を送出します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>pfill</code> は <code>resolved_offset + byte_count</code>、<code>ptranscode</code> は <code>positioned_transcode_result{in_consumed, out_written, new_in_offset, new_out_offset}</code> を返します。</div>
  <div class="throws"><strong>例外：</strong>負オフセットまたは末尾の半端な入力単位で <code>parse_code::invalid</code>、<code>in</code> が <code>in_bytes</code> 未満で EOF になると <code>parse_code::end_of_file</code>、オフセット演算オーバーフローで <code>parse_code::overflow</code> を送出します。</div>
</div>
</div>

<h3 id="api-primitives">4.3 低レベル位置指定プリミティブ（<code>pread_*</code>、<code>pwrite_*</code>、<code>scatter_p*</code>）</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
// ソース: include/fast_io_core_impl/operations/region/impl.h (L4421-5242)
// 各プリミティブは (dev, Pos pos, ...) と (dev, Off off, Anchor sdir, ...) の両形式を持ちます：
std::byte *pread_some_bytes(Dev &&dev, Pos pos, std::byte *first, std::byte *last);
std::size_t pread_some_bytes(Dev &&dev, Pos pos, void *dst, std::size_t bytes);
void pread_all_bytes(Dev &&dev, Pos pos, std::byte *first, std::byte *last);
void pread_all_bytes(Dev &&dev, Off off, Anchor sdir, void *dst, std::size_t bytes);

std::byte const *pwrite_some_bytes(Dev &&dev, Pos pos, std::byte const *first, std::byte const *last);
std::size_t pwrite_some_bytes(Dev &&dev, Pos pos, void const *src, std::size_t bytes);
void pwrite_all_bytes(Dev &&dev, Pos pos, std::byte const *first, std::byte const *last);
void pwrite_all_bytes(Dev &&dev, Off off, Anchor sdir, void const *src, std::size_t bytes);

io_scatter_status_t scatter_pread_some_bytes(Dev &&dev, Pos pos, io_scatter_t const *scatters, std::size_t n);
void scatter_pread_all_bytes(Dev &&dev, Off off, Anchor sdir, io_scatter_t const *scatters, std::size_t n);
io_scatter_status_t scatter_pwrite_some_bytes(Dev &&dev, Pos pos, io_scatter_t const *scatters, std::size_t n);
void scatter_pwrite_all_bytes(Dev &&dev, Off off, Anchor sdir, io_scatter_t const *scatters, std::size_t n);
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::operations</code>。ソース：<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="4421">impl.h</a>。統一された SRP 引数順 <code>(dev, pos_or_off_sdir, ptr, len_or_last)</code> に注目してください（型付き要素版 <code>pread_some</code>/<code>pread_all</code>/<code>pwrite_some</code>/<code>pwrite_all</code> は <code>count * sizeof(Elem)</code> の乗算オーバーフローも検査します）。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 補足</th></tr></thead>
    <tbody>
      <tr><td>dev</td><td><code>positioned_byte_input_device</code> / <code>positioned_byte_output_device</code></td><td>位置指定デバイスまたはオブザーバ。</td><td>ベクタ対応デバイスは <code>max_iov</code>（&le; 1024）単位で分割し微小要素を集約します。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> または <code>(io_offset_value, positioned_seekdir_anchor)</code></td><td>解決後が非負（<code>&ge; 0</code>）となる位置指定座標または <code>(off, sdir)</code>。</td><td>デバイスのストリームカーソルを一切変更しません。</td></tr>
      <tr><td>first, last / dst, src, bytes</td><td>ポインタ対、またはポインタ＋バイト長</td><td>転送先／転送元メモリ領域。<code>bytes != 0</code> のときヌルポインタ不可。</td><td>アドレスおよび整数オーバーフローが検証されます。</td></tr>
      <tr><td>scatters, n</td><td><code>io_scatter_t const*</code>, <code>std::size_t</code></td><td>解決位置から連続転送する <code>n</code> 個の <code>{base, len}</code> スキャッタ記述子配列。</td><td><code>n == 0</code> で即座に戻ります。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>*_some</code> は終了ポインタまたは転送バイト数、<code>scatter_*_some_*</code> は <code>io_scatter_status_t{position, position_in_scatter}</code>、<code>*_all*</code> は <code>void</code> を返します。</div>
  <div class="throws"><strong>例外：</strong>負オフセットまたは非ゼロ長に対するヌルポインタで <code>parse_code::invalid</code>、<code>pread_all*</code> の早期 EOF で <code>parse_code::end_of_file</code>、算術オーバーフローで <code>parse_code::overflow</code> を送出します。</div>
</div>
</div>

<h2 id="anchors">5. 基準アンカーと座標型（<code>mnp::beg</code> / <code>cur</code> / <code>end</code>・<code>seek_*</code>）</h2>
<p>通常の非負整数に加え、<a class="src" data-src="include/fast_io_core_impl/concepts/type.h" data-line="166">concepts/type.h</a> および <a class="src" data-src="share/fast_io/fast_io_inc/core.inc" data-line="381">core.inc</a> の基準アンカー座標をすべての <code>P</code> 操作へ渡せます：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>記法（単座標 / 2 引数）</th><th>意味と制約</th><th>カーソルとエラー動作</th></tr></thead>
  <tbody>
    <tr><td>非負整数 <code>n</code>、<code>mnp::beg(n)</code>、<code>(off, seek_beg)</code></td><td>ファイル先頭 <code>0</code> からの位置（<code>fast_io::fpos(n, seek_beg)</code> と等価）。</td><td>コンパイル時負定数は制約で拒否され、実行時負数は <code>fast_io::error</code>（<code>parse_code::invalid</code> と一致）を送出。</td></tr>
    <tr><td><code>mnp::cur(delta)</code> または <code>(delta, seek_cur)</code></td><td>デバイスの現在ストリームカーソル <span class="math">σ</span> からの相対位置。</td><td>現在の <span class="math">σ</span> を参照するだけで<strong>カーソル自体は進めません</strong>。<code>σ + delta &lt; 0</code> で例外。</td></tr>
    <tr><td><code>mnp::end(delta)</code> または <code>(delta, seek_end)</code></td><td>現在のファイル末尾（EOF）からの相対位置。</td><td>末尾上書きの負オフセットと追記用の非負オフセット双方を許容し、書き込み後の<strong>絶対終了オフセット</strong>を返します。</td></tr>
    <tr><td><code>fast_io::fpos(off, anc)</code> / <code>seekdir</code></td><td>静的タグ <code>seek_beg</code>/<code>seek_cur</code>/<code>seek_end</code> または動的列挙型 <code>seekdir</code>。</td><td>すべて <code>core.inc</code> モジュールからエクスポートされています。</td></tr>
  </tbody>
</table>
</div>
<script type="text/x-code" data-lang="cpp" data-title="P モデル全基準位置アンカーの検証例 (g++ -std=c++26)">
#include <array>
#include <cstddef>
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace ops = fast_io::operations;

template <typename Pos>
concept pos_allows_neg_c = requires(Pos &p) {
	io::pprint(p, std::integral_constant<fast_io::intfpos_t, -1>{}, "x");
};

int main()
{
	fast_io::native_file pf{fast_io::io_temp};
	io::print(pf, "0123456789"); // σ == 10
	auto e1 = io::pprint(pf, mnp::beg(2), " 99 ");                 // [2..6) -> 6
	auto e2 = io::pprint(pf, mnp::cur(-4), "CD");                // 10-4=6 -> [6..8), σ は 10 のまま
	auto e3 = io::pprint(pf, -2, fast_io::seek_end, "YZ");       // 10-2=8 -> [8..10)
	auto e4 = io::pprint(pf, fast_io::fpos(0, fast_io::seek_end), "+END"); // [10..14)
	io::print(pf, "!");                                          // σ == 10 の証明
	char fbuf[32]{};
	auto fsz = static_cast<std::size_t>(ops::pread_some(pf, 0, fbuf, fbuf + 31) - fbuf);
	int scanned{};
	auto ps = io::pscan(pf, 2, fast_io::seek_beg, scanned);

	bool p_neg_threw{};
	fast_io::intfpos_t dyn_neg{-1};
	try { (void)io::pprint(pf, dyn_neg, "x"); }
	catch (fast_io::error e) { p_neg_threw = (e == fast_io::parse_code::invalid); }

	io::println("P static_neg=", pos_allows_neg_c<fast_io::native_file>,
		" e=", e1, ",", e2, ",", e3, ",", e4,
		" buf=", std::string_view(fbuf, fsz), " pscan=", scanned, "@", ps,
		" dyn_neg=", p_neg_threw);
}
</script>
<script type="text/x-code" data-lang="text" data-title="実行結果">
P static_neg=0 e=6,8,10,14 buf=01 99 CDYZ!END pscan=99@5 dyn_neg=1
</script>

<h2 id="verified-example">6. コンパイル＆実行検証済み C++26 サンプル</h2>
<p><code>g++ -std=c++26 -O2 -I include -pthread</code> でコンパイル・実行し、<code>pprint</code>/<code>pscan</code> におけるカーソル不変性、<code>pscan</code> の厳密なバイト進行、負オフセット拒否、<code>pfill</code>、<code>ptranscode</code>、およびロックなしのマルチスレッド並列書き込みを検証済みです。</p>
<script type="text/x-code" data-lang="cpp" data-title="positioned_verified.cc">
#include <array>
#include <cstddef>
#include <cstdint>
#include <string>
#include <string_view>
#include <thread>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_unit/base64.h>

namespace io = fast_io::io;
namespace ops = fast_io::operations;

static_assert(fast_io::positioned_input_device<fast_io::native_file>);
static_assert(fast_io::positioned_output_device<fast_io::native_file>);
static_assert(fast_io::positioned_io_device<fast_io::native_io_observer>);
static_assert(fast_io::positioned_byte_input_device<fast_io::native_file>);
static_assert(fast_io::positioned_byte_output_device<fast_io::native_file>);
static_assert(fast_io::vectored_positioned_input_device<fast_io::posix_file>);
static_assert(fast_io::vectored_positioned_output_device<fast_io::posix_file>);
static_assert(!fast_io::region_output_device<fast_io::native_file>);

int main()
{
    fast_io::native_file f{fast_io::io_temp};

    /* 1. ストリームカーソルは 5 に留まり、位置指定操作はこれを変更しない */
    io::print(f, "HEAD:");
    auto const cur_before{ops::io_stream_seek_bytes(f, 0, fast_io::seekdir::cur)};

    /* 2. pprint はカーソルを 5 のままオフセット 32 で EOF 以降へファイルを拡張する */
    auto const p_end{io::pprint(f, 32, 123, " ", 4567, " ", 89, " tail")};
    auto const cur_after{ops::io_stream_seek_bytes(f, 0, fast_io::seekdir::cur)};

    /* 3. pscan は 4 KiB ウィンドウ長ではなくスキャナ消費バイト数だけ正確に前進する */
    std::uint_least64_t a{}, b{}, c{};
    auto const off1{io::pscan(f, 32, a)};
    auto const off2{io::pscan(f, off1, b)};
    auto const off3{io::pscan(f, off2, c)};

    /* 4. 負オフセットは parse_code::invalid を送出する */
    bool neg_rejected{};
    try
    {
        (void)io::pprint(f, -1, "bad");
    }
    catch (fast_io::error e)
    {
        neg_rejected = (e == fast_io::parse_code::invalid);
    }

    /* 5. pfill + ptranscode (Base64 エンコード) + 低レベル pread_all_bytes */
    auto const fill_end{ops::pfill(f, 16, 8u, std::byte{'*'})};
    ops::pwrite_all_bytes(f, 64, "hello", 5u);
    auto const tr{ops::ptranscode(f, 64, 5u, f, 80, fast_io::transcoders::base64_encode{})};

    char b64_read[8]{};
    ops::pread_all_bytes(f, 80, b64_read, sizeof(b64_read));
    char stars[8]{};
    ops::pread_all_bytes(f, 16, stars, sizeof(stars));

    /* 6. ミューテックスなしの非重複マルチスレッド並列書き込み */
    {
        std::jthread t1([&] { (void)io::pprint(f, 128, "SLOT1=", 10); });
        std::jthread t2([&] { (void)io::pprint(f, 160, "SLOT2=", 20); });
    }
    char s1[8]{}, s2[8]{};
    ops::pread_all_bytes(f, 128, s1, 8u);
    ops::pread_all_bytes(f, 160, s2, 8u);

    io::println("cursor_before=", cur_before, " cursor_after=", cur_after, " pprint_end=", p_end);
    io::println("pscan_vals=", a, ",", b, ",", c, " offsets=", off1, ",", off2, ",", off3);
    io::println("neg_rejected=", neg_rejected, " pfill_end=", fill_end,
                " fill=", std::string_view(stars, sizeof(stars)));
    io::println("ptranscode: in=", tr.in_consumed, " out=", tr.out_written,
                " new_in=", tr.new_in_offset, " new_out=", tr.new_out_offset,
                " b64=", std::string_view(b64_read, sizeof(b64_read)));
    io::println("parallel_slots: ", std::string_view(s1, 8), " | ", std::string_view(s2, 8));
    return 0;
}
</script>
<script type="text/x-code" data-lang="text" data-title="実測出力 (g++ 15.2.0 -std=c++26 -O2)">
cursor_before=5 cursor_after=5 pprint_end=48
pscan_vals=123,4567,89 offsets=35,40,43
neg_rejected=1 pfill_end=24 fill=********
ptranscode: in=5 out=8 new_in=69 new_out=88 b64=aGVsbG8=
parallel_slots: SLOT1=10 | SLOT2=20
</script>
<p>非同期位置指定ファイルのサンプル <a class="src" data-src="examples/0044.async/positioned_file.cc" data-line="1">positioned_file.cc</a> および 3 モデル統合例 <a class="src" data-src="examples/0044.async/stream_positioned_region_models.cc" data-line="1">stream_positioned_region_models.cc</a> もあわせてご参照ください。</p>
`
});
