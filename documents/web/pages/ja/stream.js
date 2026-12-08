FIO.page('ja', 'stream', {
  title: 'S · ストリーム意味論 (Stream I/O)',
  lead: 'カーソル状態を持つ逐次 I/O：各読み書きが暗黙の共有位置 σ を進め、公開境界で一度だけバッファ付き・連続メモリ・スキャッタ／ギャザー・ミューテックス保護オブザーバへと正規化されます。',
  badges: [
    { kind: 'layer-stream', text: 'S · ストリーム' },
    { kind: 'info', text: '暗黙カーソル σ' }
  ],
  html: String.raw`
<div class="callout note"><strong>アプリケーションで fast_io を使いますか？</strong>ユーザーガイドを参照：<a href="#/tut-output">出力 (io::print)</a> &middot; <a href="#/tut-files">ファイルの開閉と管理</a></div>
<h2 id="cursor-state">1. 暗黙カーソル状態 (σ) と非可換性</h2>
<p><strong>Stream（ストリーム、S）</strong> アクセスモデルでは、呼び出し側はバイトオフセットを明示的に渡しません。その代わり、各エンドポイントは暗黙の逐次位置状態 <span class="math">σ</span> を保持します。これはユーザーメモリ上の明示ポインタ（<a class="src" data-src="include/fast_io_core_impl/buffer_view.h" data-line="7">buffer_view.h</a> の <code>begin_ptr</code> / <code>curr_ptr</code> / <code>end_ptr</code>）または OS カーネルが管理するファイル／パイプ／ソケットカーソルです。</p>
<ul>
  <li><strong>状態遷移則</strong>：すべてのストリーム呼び出しは <span class="math">(device, σ) → (result, σ + Δ)</span> へと状態を遷移させ、後続の呼び出しは自動的に <span class="math">σ + Δ</span> から継続します。</li>
  <li><strong>非可換性とデータ競合</strong>：<span class="math">σ</span> が各操作で書き換えられるため、同期なしの 2 スレッドが同一ストリームへ読み書きすると <span class="math">σ</span> 上で競合が発生し、部分バイトが混在するおそれがあります。ロックなしの並列アクセスが必要な場合は、明示オフセットの <a href="#/positioned">Positioned (P)</a> モデルまたは互いに素な <a href="#/region">Region (R)</a> 部分領域を使用してください。</li>
  <li><strong>ミューテックスによる直列化</strong>：共有ログのように単一の逐次ストリームへ複数スレッドから安全にアクセスする必要がある場合は、<code>fast_io::basic_general_io_lockable_nonmovable</code> / <code>fast_io::basic_io_lockable</code>（例：<code>obuf_file_lockable</code>、<a class="src" data-src="include/fast_io_hosted/threads/mutex/impl.h" data-line="51">mutex/impl.h</a>）でラップします。<code>io::print</code>、<code>io::scan</code>、<code>io::transmit</code> の各操作は、レコード全体にわたって <code>stream_ref_decay_lock_guard</code> を獲得します。</li>
  <li><strong>バッファリングによるシステムコール削減</strong>：OS ハンドルを <code>fast_io::basic_io_buffer</code>（<a class="src" data-src="include/fast_io_device.h" data-line="62">fast_io_device.h</a> の <code>ibuf_file</code>、<code>obuf_file</code>、<code>iobuf_file</code>）でラップすると <code>has_obuffer_basic_operations</code> / <code>has_ibuffer_basic_operations</code> を満たし、小さな書式化フィールドをユーザーメモリ上の <code>curr_ptr</code>〜<code>end_ptr</code> 間で処理してまとめてフラッシュできます。</li>
</ul>

<h2 id="stream-concepts">2. ストリームコンセプト階層と境界正規化</h2>
<p>すべてのストリーム操作は、公開境界において <code>operations::input_stream_ref</code>、<code>output_stream_ref</code>、または <code>io_stream_ref</code>（<a class="src" data-src="include/fast_io_core_impl/operations/refs/base.h" data-line="390">refs/base.h</a>）を通じて<strong>一度だけ</strong>正規化を行います。可変左辺値を借用するか一時プロキシ値を一度だけ実体化した上で、ケーパビリティ束に沿ってディスパッチします。</p>
<div class="table-wrap">
<table>
  <thead><tr><th>コンセプト (Concept)</th><th>ヘッダ</th><th>要求式と意味</th></tr></thead>
  <tbody>
    <tr><td><code>io::input_device</code> / <code>output_device</code> / <code>device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="35">operation.h</a></td><td><code>input_stream_ref_define(v)</code>、<code>output_stream_ref_define(v)</code>、または <code>io_stream_ref_define(v)</code> をサポートし、<code>input_char_type</code> / <code>output_char_type</code> を持つ型付きオブザーバを返します。</td></tr>
    <tr><td><code>io::stream_input_device</code> / <code>stream_output_device</code> / <code>stream_io_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="446">region_io.h</a></td><td>厳格な S ドメイン用述語で、正規化後のオブザーバが ADL ストリーム読み書きまたは ibuffer/obuffer 基本操作を公開することを検証します。</td></tr>
    <tr><td><code>io::buffered_stream_input_device</code> / <code>buffered_stream_output_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="570">region_io.h</a></td><td>完全な ADL ポインタカーソルとオーバーフロー／アンダーフローフック（<code>ibuffer_begin/curr/end/set_curr/underflow</code> または <code>obuffer_* + obuffer_overflow</code>。例：<code>ibuffer_view</code>、<code>obuffer_view</code>）を備えることを検証します。</td></tr>
    <tr><td><code>borrowed_terminal_input</code> / <code>terminal_put_area</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="57">operation.h</a></td><td>隠れた再充填や回復可能なオーバーフローを持たない厳密な終端メモリ領域であることを保証します（例：<code>basic_ibuffer_view_ref</code>、<code>basic_obuffer_view_ref</code>）。</td></tr>
    <tr><td><code>has_ibuffer_basic_operations</code> / <code>has_obuffer_basic_operations</code></td><td><a class="src" data-src="include/fast_io_core_impl/operations/refs/input_stream.h" data-line="27">input_stream.h</a></td><td><code>print_freestanding</code>、<code>scan_explicit</code>、および <code>basic_io_buffer</code>（<code>obuf_file</code>、<code>ibuf_file</code>）が利用する CPO レベルの読み書き領域ポインタ群です。</td></tr>
    <tr><td><code>readable</code> / <code>writable</code> / scatter CPO 群</td><td><a class="src" data-src="include/fast_io_core_impl/operations/refs/output_stream.h" data-line="240">output_stream.h</a></td><td>型付き要素およびバイトプリミティブ（<code>read_some_*</code>、<code>write_all_*</code>、<code>scatter_read_some_bytes_*</code>、<code>scatter_write_some_bytes_*</code>）を網羅します。</td></tr>
    <tr><td><code>has_complete_*_stream_mutex_protocol</code></td><td><a class="src" data-src="include/fast_io_core_impl/operations/refs/mutex.h" data-line="437">mutex.h</a></td><td><code>*_stream_mutex_ref_define</code> と <code>*_stream_unlocked_ref_define</code> が循環なく対になり、アンロック終端まで文字型が保持されることをコンパイル時に証明します。</td></tr>
  </tbody>
</table>
</div>
<div class="callout note">
  <p class="callout-title"><code>basic_io_buffer</code> と <code>buffered_stream_output_device</code> の違いについて</p>
  <p><code>basic_io_buffer_ref</code>（<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/output.h" data-line="266">io_buffer/output.h</a>）は 1 文字ごとの <code>obuffer_overflow(o, ch)</code> ではなく、<code>obuffer_begin</code>/<code>curr</code>/<code>end</code>/<code>set_curr</code> に加えて <code>obuffer_minimum_size_flush_prepare_define</code> および <code>write_all_overflow_define</code> を公開します。そのため、<code>obuf_file</code> は <code>stream_output_device</code> と <code>has_obuffer_basic_operations</code> を満たし、<code>obuffer_view</code> は <code>stream_output_device</code> と <code>buffered_stream_output_device</code> の両方を満たします。</p>
</div>

<h2 id="interactive-spr">3. インタラクティブ S · P · R エクスプローラ</h2>
<p>操作の切り替えや <code>mnp::async</code>・<code>mnp::tx::*</code> ラッパーの追加を行い、連続するストリーム呼び出しでカーソル <span class="math">σ</span> がどのように進むか確認できます。</p>
<div class="fio-widget" data-widget="spr-matrix" data-config='{"model":"stream","op":"println"}'></div>

<h2 id="api-reference">4. ストリーム API とパラメータリファレンス</h2>

<h3 id="api-print-scan">4.1 高水準ストリームファサード（<code>io::print</code>、<code>io::println</code>、<code>io::perr</code>、<code>io::perrln</code>、<code>io::scan</code>）</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T, typename... Args>
inline constexpr void print(T &&t, Args &&...args);

template <typename T, typename... Args>
inline constexpr void println(T &&t, Args &&...args);

template <typename T, typename... Args>
inline constexpr void perr(T &&t, Args &&...args);

template <typename T, typename... Args>
inline constexpr void perrln(T &&t, Args &&...args);
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::io</code>。ソース：<a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="81">io.h</a>。すべての引数を順に書式化して書き込み、出力カーソル <span class="math">σ</span> を進めます。<code>println</code> / <code>perrln</code> は同一レコード／ロック内で改行文字をアトミックに付加します。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 補足</th></tr></thead>
    <tbody>
      <tr><td>t</td><td><code>T&amp;&amp;</code>（<code>output_device</code> または出力可能ペイロード）</td><td>出力先ストリーム（<code>obuf_file&amp;</code>、<code>obuffer_view&amp;</code>、<code>obuf_file_lockable&amp;</code> など）。ホスト環境では <code>t</code> がデバイスでない場合、<code>print</code>/<code>println</code> は <code>c_stdout()</code>、<code>perr</code>/<code>perrln</code> はネイティブ標準エラーへ出力します。</td><td><code>basic_output_operation_guard</code> で保護され、成功時のみ完了マークが付きます。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code>（<code>printable</code>）</td><td>0 個以上の出力可能な値またはマニピュレータ（<code>mnp::hex</code>、<code>mnp::width</code> など）。<code>mnp::os_c_str</code> を介さない生ポインタ／C 配列はコンパイル時に拒否されます。</td><td><code>println</code> に空パックを渡すと <code>'\n'</code> のみを出力します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>同期呼び出し時は <code>void</code>。<code>mnp::async</code> でラップすると <code>fast_io::async::task&lt;void&gt;</code> を返します（<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2241">async/operations.h</a>）。</div>
  <div class="throws"><strong>例外：</strong>OS／デバイス書き込み失敗時に <code>fast_io::error</code>（<code>-fherbceptions</code> 有効時は <code>std::error</code>）を送出します。<code>terminal_put_area</code>（<code>obuffer_view</code> 等）の容量を超えるとプロセスが停止します。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename input, typename... Args>
inline constexpr void scan(input &&in, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::io</code>。ソース：<a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="792">io.h</a>。現在の入力カーソル <span class="math">σ</span> から順にフィールドを解析し、実際に消費した文字数分だけ <span class="math">σ</span> を進めます。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 補足</th></tr></thead>
    <tbody>
      <tr><td>in</td><td><code>input&amp;&amp;</code>（<code>input_device</code> またはスキャン対象）</td><td>入力ストリームオブジェクト（<code>ibuffer_view&amp;</code>、<code>ibuf_file&amp;</code>、<code>iobuf_file&amp;</code>、<code>basic_itranscoder</code>）。ホスト環境でデバイスを省略した場合は <code>c_stdin()</code> から読み込みます。</td><td>カーソル <span class="math">σ</span> はスキャナが消費した文字数だけ進みます。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code>（スキャン先参照／マニピュレータ）</td><td>書き戻し先の可変参照（整数、浮動小数点数、文字列、<code>mnp::line_get</code>、<code>mnp::skip</code> など）。</td><td>左から右へ順番に解析されます。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>void</code>（<code>bool</code> ではありません）。<code>mnp::async</code> 併用時は <code>fast_io::async::task&lt;void&gt;</code> を返します。</div>
  <div class="throws"><strong>例外：</strong>必須フィールド前に終端に達すると <code>fast_io::parse_code::end_of_file</code>、構文不一致で <code>parse_code::invalid</code>、数値オーバーフローで <code>parse_code::overflow</code>（<code>-fherbceptions</code> 下では <code>std::parse_errc</code>）を送出します。</div>
</div>
</div>

<h3 id="api-primitives">4.2 プリミティブ・ストリーム間転送・カーソル制御</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename instmtype, std::integral char_type>
inline constexpr char_type *read_some(instmtype &&instm, char_type *first, char_type *last);
template <typename instmtype, std::integral char_type>
inline constexpr void read_all(instmtype &&instm, char_type *first, char_type *last);

template <typename outstmtype, std::integral char_type>
inline constexpr char_type const *write_some(outstmtype &&outstm, char_type const *first, char_type const *last);
template <typename outstmtype, std::integral char_type>
inline constexpr void write_all(outstmtype &&outstm, char_type const *first, char_type const *last);
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::operations</code>。ソース：<a class="src" data-src="include/fast_io_core_impl/operations/readimpl/ptrops.h" data-line="31">readimpl/ptrops.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/writeimpl/ptrops.h" data-line="31">writeimpl/ptrops.h</a>。非書式化の型付き／バイト／スキャッタ逐次読み書きプリミティブ（<code>*_bytes</code> および <code>scatter_*</code> バリアントも同一規約に従います）。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 補足</th></tr></thead>
    <tbody>
      <tr><td>instm / outstm</td><td><code>input_device</code> / <code>output_device</code></td><td>呼び出しごとに一度正規化されるストリームハンドル。ミューテックスラッパーは転送全体でロックを保持します。</td><td><code>read_*_span</code> / <code>write_*_span</code> ラッパーも提供されます。</td></tr>
      <tr><td>first, last</td><td><code>char_type*</code> / <code>char_type const*</code>（または <code>std::byte</code>）</td><td>現在のカーソル <span class="math">σ</span> から逐次読み書きする半開メモリ区間 <code>[first, last)</code>。</td><td><code>first == last</code> の場合は即座に戻ります。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>*_some</code> は最後に転送した要素の次を指すポインタ（読み取り時に <code>first</code> なら EOF）、<code>*_all</code> は <code>void</code> を返します。</div>
  <div class="throws"><strong>例外：</strong><code>read_all</code> は途中での EOF 到達または I/O エラー時に例外を送出します。<code>write_all</code> はデバイス書き込み失敗時に送出します。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
// fast_io::io における S -> S 転送
template <typename I, typename O>
inline constexpr auto transmit(I &&in, O &&out);

template <stream_input_device InS, stream_output_device OutS>
inline fast_io::transmit_result transmit_some(InS &&in_s, OutS &&out_s, std::uint_least64_t bytes);

template <stream_input_device InS, stream_output_device OutS>
inline fast_io::transmit_result transmit_all(InS &&in_s, OutS &&out_s, std::uint_least64_t bytes);
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::io</code>。ソース：<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2220">async/operations.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="894">models.h</a>。中間書式化なしで入力ストリームから出力ストリームへ生バイト／要素を転送し、対応環境ではゼロコピーシステムコール（<code>sendfile</code>、<code>splice</code>、<code>copy_file_range</code>）を活用します。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 補足</th></tr></thead>
    <tbody>
      <tr><td>in / in_s</td><td><code>stream_input_device</code></td><td>転送元ストリーム。転送されたバイト数だけカーソル <span class="math">σ_in</span> が進みます。</td><td><code>fast_io::io</code> では常に<strong>入力先頭</strong>の引数順です。</td></tr>
      <tr><td>out / out_s</td><td><code>stream_output_device</code></td><td>転送先ストリーム。転送されたバイト数だけカーソル <span class="math">σ_out</span> が進みます。</td><td><code>mnp::async</code> と <code>mnp::parallel</code> ラッパーに対応します。</td></tr>
      <tr><td>bytes</td><td><code>std::uint_least64_t</code></td><td>最大転送バイト数（<code>transmit_some</code>）または厳密な要求バイト数（<code>transmit_all</code>）。</td><td><code>transmit</code> は論理 EOF まで全て転送します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>fast_io::transmit_result{ .transmitted = count }</code>（非同期時は <code>task&lt;transmit_result&gt;</code>）。</div>
  <div class="throws"><strong>例外：</strong><code>transmit_all</code> は <code>bytes</code> 分を読み切る前に転送元が EOF に達すると例外を送出します。I/O 失敗時は <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T>
inline constexpr void output_stream_buffer_flush(T &&t);

template <typename T>
inline constexpr fast_io::intfpos_t io_stream_seek_bytes(T &&t, fast_io::intfpos_t off, fast_io::seekdir skd);

template <typename T>
inline constexpr void io_stream_rewind_bytes(T &&t);
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::operations</code>。ソース：<a class="src" data-src="include/fast_io_core_impl/operations/seek.h" data-line="850">seek.h</a>。バッファリングされた出力を下位 OS ストリームへフラッシュするか、ストリームカーソル <span class="math">σ</span> を明示的にシークします。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 補足</th></tr></thead>
    <tbody>
      <tr><td>t</td><td><code>output_stream_buffer_flush_dispatchable</code> / <code>io_stream_seek_bytes_dispatchable</code></td><td>フラッシュ時はバッファ付きストリーム（<code>obuf_file</code>、<code>iobuf_file</code>、lockable ラッパー等）、バイトシーク時は OS ファイル／オブザーバ。</td><td>バッファ書き込みから読み取りへ切り替える際は、先にフラッシュしてから <code>bf.handle</code> をシークしてください。</td></tr>
      <tr><td>off</td><td><code>fast_io::intfpos_t</code></td><td><code>skd</code> を基準とした符号付きバイトオフセット。</td><td><code>seekdir::cur</code> で <code>0</code> を渡すと現在の <span class="math">σ</span> を取得できます。</td></tr>
      <tr><td>skd</td><td><code>fast_io::seekdir</code></td><td>基準位置：<code>seekdir::beg</code>、<code>seekdir::cur</code>、<code>seekdir::end</code>。</td><td><code>io_stream_rewind_bytes(t)</code> は <code>0, seekdir::beg</code> へシークします。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>flush / rewind は <code>void</code>、<code>io_stream_seek_bytes</code> は移動後の絶対バイト位置 <code>intfpos_t</code>。</div>
  <div class="throws"><strong>例外：</strong>下位のフラッシュまたは <code>lseek</code> / <code>SetFilePointerEx</code> システムコールが失敗した場合（シーク不可のパイプ等）に <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<h3 id="api-wrappers">4.3 メモリビュー・バッファ付きストリーム・デコレータ・ミューテックスラッパー</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral ch_type> struct basic_ibuffer_view;
template <std::integral ch_type> struct basic_obuffer_view;
template <typename handletype, typename iobuffertraits> class basic_io_buffer;
template <typename handletype, typename iobuffertraits, typename decoratorstp> class basic_io_deco_filter;
template <typename T, typename Mutex> struct basic_general_io_lockable_nonmovable; // エイリアス: basic_io_lockable<T>
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io</code>。ソース：<a class="src" data-src="include/fast_io_core_impl/buffer_view.h" data-line="7">buffer_view.h</a>、<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/io_buffer.h" data-line="25">io_buffer.h</a>、<a class="src" data-src="include/fast_io_freestanding_impl/io_deco_filter/io_deco_filter.h" data-line="7">io_deco_filter.h</a>、<a class="src" data-src="include/fast_io_core_impl/io_lockable.h" data-line="11">io_lockable.h</a>。</p>
  <table class="params">
    <thead><tr><th>型 / パラメータ</th><th>構造 / コンセプト</th><th>役割と生存期間契約</th><th>主なエイリアス</th></tr></thead>
    <tbody>
      <tr><td><code>basic_ibuffer_view</code> / <code>basic_obuffer_view</code></td><td><code>{begin_ptr, curr_ptr, end_ptr}</code></td><td>呼び出し側メモリに対する非所有カーソルビュー。割り当てゼロ・システムコールゼロで動作します。<code>obuffer_view::size()</code> は書き込み済み要素数 <code>curr_ptr - begin_ptr</code> を返します。</td><td><code>ibuffer_view</code>、<code>obuffer_view</code>、<code>u8obuffer_view</code>、<code>padded_ibuffer_view</code>。</td></tr>
      <tr><td><code>basic_io_buffer</code></td><td>所有 <code>handle</code> ＋ ヒープバッファ</td><td>下位デバイスにユーザー空間の入出力バッファ（既定 128 KiB）を追加し、細かな読み書きを大きなシステムコールへ集約、破棄時に自動フラッシュします。</td><td><code>ibuf_file</code>、<code>obuf_file</code>、<code>iobuf_file</code>、<code>iobuf_pipe</code>。</td></tr>
      <tr><td><code>basic_io_deco_filter</code></td><td>バッファ ＋ <code>decorators</code></td><td>バッファの再充填やフラッシュ時に改行変換や文字コード変換などのデコレータをインライン適用します。</td><td>直接構築、または <code>make_itranscoder</code> / <code>make_otranscoder</code> で構築。</td></tr>
      <tr><td><code>basic_io_lockable&lt;T&gt;</code></td><td><code>T handle</code> ＋ <code>native_mutex_movable mutex</code></td><td>ムーブ不可のスレッド同期ストリームラッパー。<code>io_stream_mutex_ref_define</code> と <code>io_stream_unlocked_ref_define</code> により操作単位のアトミック実行を保証します。</td><td><code>obuf_file_lockable</code>、<code>ibuf_file_lockable</code>、<code>iobuf_file_lockable</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>input_device</code> / <code>output_device</code> を満たす値または RAII ハンドル。</div>
  <div class="throws"><strong>例外：</strong>バッファ確保、下位ハンドル構築、またはフラッシュ失敗時に <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<h2 id="verified-example">5. コンパイル＆実行検証済み C++26 サンプル</h2>
<p>以下のプログラムは <code>g++ -std=c++26 -O2 -I include -pthread</code> で実際にコンパイル・実行し、メモリビュー上のカーソル進行、<code>io::scan</code> の EOF 例外挙動、バッファ付き S&rarr;S <code>transmit</code>、および <code>obuf_file_lockable</code> 上のスレッド安全なレコード直列化を検証済みです。</p>
<script type="text/x-code" data-lang="cpp" data-title="stream_verified.cc">
#include <array>
#include <cstddef>
#include <cstdint>
#include <string>
#include <string_view>
#include <thread>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace ops = fast_io::operations;

static_assert(fast_io::stream_input_device<fast_io::ibuffer_view>);
static_assert(fast_io::stream_output_device<fast_io::obuffer_view>);
static_assert(fast_io::stream_io_device<fast_io::native_file>);
static_assert(fast_io::buffered_stream_input_device<fast_io::ibuffer_view>);
static_assert(fast_io::buffered_stream_output_device<fast_io::obuffer_view>);
static_assert(fast_io::stream_output_device<fast_io::obuf_file>);
static_assert(fast_io::io::input_device<fast_io::iobuf_file_lockable>);
static_assert(fast_io::io::output_device<fast_io::iobuf_file_lockable>);
static_assert(!fast_io::positioned_output_device<fast_io::obuffer_view>);
static_assert(!fast_io::region_output_device<fast_io::obuffer_view>);

int main()
{
    /* 1. カーソル状態を持つ obuffer_view と ibuffer_view */
    char mem[64]{};
    fast_io::obuffer_view ob{mem, mem + sizeof(mem)};
    io::print(ob, "id=", 101);
    auto const sigma_after_1{ob.size()};
    io::println(ob, " ok=", 1);
    auto const sigma_after_2{ob.size()};

    char scan_buf[]{"101 202"};
    fast_io::ibuffer_view ib_nums{scan_buf, scan_buf + 7};
    std::uint_least64_t v1{}, v2{};
    io::scan(ib_nums, v1);
    auto const cursor_after_first{static_cast<std::size_t>(ib_nums.curr_ptr - ib_nums.begin_ptr)};
    io::scan(ib_nums, v2);
    auto const cursor_after_second{static_cast<std::size_t>(ib_nums.curr_ptr - ib_nums.begin_ptr)};

    bool caught_eof{};
    try
    {
        std::uint_least64_t extra{};
        io::scan(ib_nums, extra);
    }
    catch (fast_io::error e)
    {
        caught_eof = (e == fast_io::parse_code::end_of_file);
    }

    /* 2. バッファ付きストリーム (iobuf_file) ＋ S->S transmit */
    fast_io::iobuf_file bf{fast_io::io_temp};
    io::print(bf, "alpha ");
    io::println(bf, 42);
    ops::output_stream_buffer_flush(bf);
    ops::io_stream_rewind_bytes(bf.handle);

    char out_mem[32]{};
    fast_io::obuffer_view tx_out{out_mem, out_mem + sizeof(out_mem)};
    auto const tx_res{io::transmit(bf, tx_out)};

    /* 3. 並列書き込み用のミューテックス保護ストリーム */
    fast_io::obuf_file_lockable locked_log{fast_io::io_temp};
    {
        std::jthread t1([&] { io::println(locked_log, "worker:", 111); });
        std::jthread t2([&] { io::println(locked_log, "worker:", 222); });
    }
    ops::output_stream_buffer_flush(locked_log);
    ops::io_stream_rewind_bytes(locked_log.handle.handle);
    char log_buf[64]{};
    fast_io::obuffer_view log_view{log_buf, log_buf + sizeof(log_buf)};
    auto const log_tx{io::transmit(locked_log.handle.handle, log_view)};

    io::println("sigma_1=", sigma_after_1, " sigma_2=", sigma_after_2,
                " text=", std::string_view(ob.cbegin(), ob.size() - 1));
    io::println("scan_v1=", v1, " cur1=", cursor_after_first,
                " scan_v2=", v2, " cur2=", cursor_after_second,
                " eof_thrown=", caught_eof);
    io::println("transmit_bytes=", tx_res.transmitted,
                " payload=", std::string_view(tx_out.cbegin(), tx_out.size() - 1));
    io::println("lockable_bytes=", log_tx.transmitted,
                " first_prefix=", std::string_view(log_view.cbegin(), 7));
    return 0;
}
</script>
<script type="text/x-code" data-lang="text" data-title="実測出力 (g++ 15.2.0 -std=c++26 -O2)">
sigma_1=6 sigma_2=12 text=id=101 ok=1
scan_v1=101 cur1=3 scan_v2=202 cur2=7 eof_thrown=1
transmit_bytes=9 payload=alpha 42
lockable_bytes=22 first_prefix=worker:
</script>
`
});
