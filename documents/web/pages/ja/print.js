FIO.page('ja', 'print', {
  title: 'print / println / fmt',
  lead: 'fast_io::io によりストリーム (S)・位置指定 (P)・領域 (R) の各エンドポイントへゼロアロケーションかつ型安全に出力し、fast_io::fmt の consteval 書式文字列フロントエンドによってコンパイル時リテラルをそのまま型付き I/O へコンパイル・低下させます。',
  badges: [
    { kind: 'info', text: '型付き V_out* → D' },
    { kind: 'ok', text: '実行時書式解析ゼロ' }
  ],
  html: String.raw`
<div class="callout note"><strong>アプリケーションで fast_io を使いますか？</strong>ユーザーガイドを参照：<a href="#/tut-output">出力 (io::print)</a> &middot; <a href="#/tut-format">書式修飾子 (mnp::*)</a></div>
<h2 id="overview">1. 出力の二層構造：<code>fast_io::io</code> と <code>fast_io::fmt</code></h2>
<p><code>fast_io</code> のフォーマット出力は、明確に分離された 2 つの層で構成されています。</p>
<ul>
  <li><strong>型付き I/O コア（<code>fast_io::io</code>）</strong>：可変長引数ファサード（<code>print</code>・<code>println</code>・<code>perr</code>・<code>perrln</code>・<code>panic</code>・<code>panicln</code>・<code>debug_*</code>・<code>pprint</code>・<code>rprint</code>）は <a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="30">io.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="4496">region/impl.h</a>、およびモジュールファイル <a class="src" data-src="share/fast_io/fast_io_inc/io.inc" data-line="4">io.inc</a> で定義されます。実引数は <code>io_print_alias</code> / <code>io_print_forward</code> によって 1 回だけ正規化され、<code>operations::print_freestanding</code>（<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="26789">print_freestanding.h</a>）から直接出力されるため、書式文字列の解析は一切発生しません。</li>
  <li><strong>コンパイル時書式フロントエンド（<code>fast_io::fmt</code>）</strong>：<a class="src" data-src="include/fast_io_format/print.h" data-line="589">fast_io_format/print.h</a>（ヘッダ <code>&lt;fast_io_format/format.h&gt;</code>）にある <code>consteval</code> 構文コンパイラで、波括弧構文（<code>fmt::print</code>）とパーセント構文（<code>fmt::printf</code>）の両方に対応します。構造的非型テンプレート引数（NTTP）として渡された書式リテラルを通常の型付きコンポーネント列へ変換し、即座に <code>fast_io::io::print</code> / <code>pprint</code> / <code>rprint</code> へ委譲します。</li>
</ul>

<div class="callout note">
  <p class="callout-title">ストリームの文字幅推論 vs. 明示的な文字幅プレフィックス</p>
  <p><code>fast_io::io</code> のストリーム関数は、明示されたストリームの <code>output_char_type</code> から文字ドメインを自動決定します（たとえば <code>u8obuf_file</code> へは <code>char8_t</code>、<code>wobuf_file</code> へは <code>wchar_t</code>、ストリーム省略時は狭文字 <code>c_stdout()</code>）。バイト指向の <code>P</code>・<code>R</code> デバイスはテンプレート引数 <code>DefaultChar</code>（既定は <code>char</code>）で文字幅を指定します。一方 <code>fast_io::fmt</code> は、ストリーム省略時でも <code>wc_stdout()</code> / <code>u8c_stdout()</code> を一意に選択できるよう <code>w</code>・<code>u8</code>・<code>u16</code>・<code>u32</code> プレフィックス版の関数を提供します。</p>
</div>

<h2 id="stream-api">2. ストリーム出力 API（<code>fast_io::io</code>）</h2>
<p>明示的ストリームを取るすべての出力エントリは <code>basic_output_operation_guard</code> で出力先の生存期間を保護します。左辺値ストリームは呼び出しを跨いで開いたまま維持され、オプトインされた所有型一時オブジェクト（トランスコーダやプロトコルストリームなど）は出力成功後にのみ <code>output_stream_finish_define</code> を実行します。</p>

<h3 id="api-print-println"><code>io::print</code> と <code>io::println</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T, typename... Args>
    requires(!has_async_intent<T, Args...> && !has_parallel_intent<T, Args...>)
inline constexpr void print(T &&t, Args &&...args);

template <typename T, typename... Args>
    requires(!has_async_intent<T, Args...> && !has_parallel_intent<T, Args...>)
inline constexpr void println(T &&t, Args &&...args);
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::io</code>。ソース：<a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="81">io.h</a>（<code>print</code> は 81 行目、<code>println</code> は 201 行目）。<code>__HERBCEPTIONS__</code> 有効時には対応する <code>throws</code> オーバーロードが有効になります。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>t</td><td><code>T&amp;&amp;</code></td><td><code>has_output_or_io_stream_ref_define&lt;remove_reference_t&lt;T&gt;&amp;&gt;</code> を満たす場合は明示的な出力ストリーム。そうでない場合（<code>&lt;stdio.h&gt;</code> を持つホスト環境）は <code>c_stdout()</code> への先頭出力ペイロード。</td><td>フリースタンディング環境では明示的なデバイスが必須（未指定時は <code>static_assert</code>）。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>解決された文字幅の <code>printable&lt;char_type, ...&gt;</code> を満たす 0 個以上の出力値またはマニピュレータ。生ポインタ等の禁止引数は専用の静的診断を送出。</td><td><code>println</code> は同一レコード内でストリームの <code>char_type</code> による <code>'\n'</code> を末尾に付加します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>同期呼び出しでは <code>void</code>。<code>mnp::async</code> を伴う場合は <code>fast_io::async::task&lt;void&gt;</code>（<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2241">operations.h</a>）。</div>
  <div class="throws"><strong>例外：</strong>下位デバイスの書き込みや一時ストリーム終了処理の失敗時に <code>fast_io::error</code>（または Herbceptions の <code>std::error</code>）を送出します。</div>
</div>
</div>

<h3 id="api-perr"><code>io::perr</code> と <code>io::perrln</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T, typename... Args>
inline constexpr void perr(T &&t, Args &&...args);

template <typename T, typename... Args>
inline constexpr void perrln(T &&t, Args &&...args);
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::io</code>。ソース：<a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="287">io.h</a>（<code>perr</code> は 287 行目、<code>perrln</code> は 364 行目）。コールドパス継続（<code>print_freestanding_compiler_constant_pre_normalization_cold</code>）経由でディスパッチし、ホットパスのコード肥大化を防ぎます。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>t</td><td><code>T&amp;&amp;</code></td><td>明示的な診断出力デバイス、またはホスト環境においてネイティブ標準エラー出力（<code>err()</code> / <code>native_stderr()</code>）へ送る先頭ペイロード。</td><td>ネイティブ stderr への出力では C <code>stderr</code> バッファリングをバイパスします。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>出力可能な値やマニピュレータ。</td><td><code>perrln</code> は末尾に改行文字 <code>'\n'</code> を付加します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>void</code>。</div>
  <div class="throws"><strong>例外：</strong>明示デバイスまたはネイティブエラー出力での書き込み失敗時に例外を送出します。</div>
</div>
</div>

<h3 id="api-panic"><code>io::panic</code> と <code>io::panicln</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename... Args>
[[noreturn]] inline constexpr void panic(Args &&...args) noexcept;

template <typename... Args>
    requires(sizeof...(Args) != 0)
[[noreturn]] inline constexpr void panicln(Args &&...args) noexcept;
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::io</code>。ソース：<a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="500">io.h</a>（<code>panic</code> は 500 行目、<code>panicln</code> は 541 行目）。<code>perr</code>/<code>perrln</code> による診断出力（コンパイル時定数パスまたは <code>panic_details::fallback</code>）を試みた後、無条件でプロセスを終了します。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>終了前に標準エラーへ出力する任意の診断引数。</td><td><code>panic()</code> は 0 引数可、<code>panicln(...)</code> は 1 引数以上が必須です。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>戻りません（<code>[[noreturn]]</code>、<code>fast_io::fast_terminate()</code> を呼び出します）。</div>
  <div class="throws"><strong>例外：</strong><code>noexcept</code>。診断出力中の例外はすべて捕捉・破棄されて即座に終了します。</div>
</div>
</div>

<h3 id="api-debug"><code>io::debug_print</code>、<code>debug_println</code>、<code>debug_perr</code>、<code>debug_perrln</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// #ifndef FAST_IO_DISABLE_DEBUG_PRINT で有効
template <typename T, typename... Args>
inline constexpr void debug_print(T &&t, Args &&...args);

template <typename T, typename... Args>
inline constexpr void debug_println(T &&t, Args &&...args);

template <typename... Args> requires(sizeof...(Args) != 0)
inline constexpr void debug_perr(Args &&...args);

template <typename... Args> requires(sizeof...(Args) != 0)
inline constexpr void debug_perrln(Args &&...args);
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::io</code>。ソース：<a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="575">io.h</a>（L575–752）。明示デバイス未指定時はバッファ付き <code>c_stdout()</code> ではなく OS ネイティブデバッグ出力（POSIX fd / Win32 HANDLE）へ直接書き込みます。<code>debug_perr</code>/<code>debug_perrln</code> は <code>perr</code>/<code>perrln</code> へ委譲します。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>t</td><td><code>T&amp;&amp;</code></td><td>明示的出力ストリーム、またはネイティブデバッグ出力への先頭引数。</td><td><code>FAST_IO_DISABLE_DEBUG_PRINT</code> 定義時は完全に無効化されます。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>出力引数。<code>debug_perr</code>/<code>debug_perrln</code> は非空パックが必須です。</td><td><code>*ln</code> 系は <code>'\n'</code> を付加します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>void</code>。</div>
  <div class="throws"><strong>例外：</strong>下位デバイスの書き込み失敗時に例外を送出します。</div>
</div>
</div>

<h2 id="spr-char-width">3. SRP 拡張（<code>pprint</code> / <code>rprint</code>）と Scatter プラン</h2>

<h3 id="api-pprint-rprint"><code>io::pprint</code>、<code>io::pprintln</code>、<code>io::rprint</code>、<code>io::rprintln</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral DefaultChar = char, typename Dev, fast_io::positioned_coordinate Pos, typename... Args>
    requires(sync_only_intent<Dev, Args...> && sync_pprint_endpoint<Dev>)
inline fast_io::intfpos_t pprint(Dev &&dev, Pos pos, Args &&...args);

template <std::integral DefaultChar = char, typename Dev,
          typename Off, typename Anchor, typename... Args>
    requires(sync_only_intent<Dev, Args...> && sync_pprint_endpoint<Dev> &&
             fast_io::positioned_seekdir_anchor<Off, Anchor>)
inline fast_io::intfpos_t pprint(Dev &&dev, Off off, Anchor sdir, Args &&...args);

template <std::integral DefaultChar = char, typename Dev, fast_io::positioned_coordinate Pos, typename... Args>
    requires(sync_only_intent<Dev, Args...> && sync_pprint_endpoint<Dev>)
inline fast_io::intfpos_t pprintln(Dev &&dev, Pos pos, Args &&...args);

template <std::integral DefaultChar = char, typename Dev,
          typename Off, typename Anchor, typename... Args>
    requires(sync_only_intent<Dev, Args...> && sync_pprint_endpoint<Dev> &&
             fast_io::positioned_seekdir_anchor<Off, Anchor>)
inline fast_io::intfpos_t pprintln(Dev &&dev, Off off, Anchor sdir, Args &&...args);

template <std::integral DefaultChar = char, typename Reg, fast_io::region_coordinate Pos, typename... Args>
    requires(sync_only_intent<Reg, Args...> && sync_rprint_endpoint<Reg>)
inline constexpr std::size_t rprint(Reg &&reg, Pos pos, Args &&...args);

template <std::integral DefaultChar = char, typename Reg,
          typename Off, typename Anchor, typename... Args>
    requires(sync_only_intent<Reg, Args...> && sync_rprint_endpoint<Reg> &&
             fast_io::region_seekdir_anchor<Off, Anchor>)
inline constexpr std::size_t rprint(Reg &&reg, Off off, Anchor sdir, Args &&...args);

template <std::integral DefaultChar = char, typename Reg, fast_io::region_coordinate Pos, typename... Args>
    requires(sync_only_intent<Reg, Args...> && sync_rprint_endpoint<Reg>)
inline constexpr std::size_t rprintln(Reg &&reg, Pos pos, Args &&...args);

template <std::integral DefaultChar = char, typename Reg,
          typename Off, typename Anchor, typename... Args>
    requires(sync_only_intent<Reg, Args...> && sync_rprint_endpoint<Reg> &&
             fast_io::region_seekdir_anchor<Off, Anchor>)
inline constexpr std::size_t rprintln(Reg &&reg, Off off, Anchor sdir, Args &&...args);
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::io</code>。ソース：<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="4505">region/impl.h</a>（位置指定 L4505–4519、領域 L5139–5153）。ファイルカーソルを一切変更しません。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>DefaultChar</td><td><code>std::integral</code></td><td>バイト指向 <code>P</code>/<code>R</code> デバイスに対してフォーマットを行う際の文字コード単位型（<code>char</code>・<code>char8_t</code>・<code>wchar_t</code> 等）。</td><td>既定は <code>char</code>。トランスコーダでは <code>output_char_type</code> を使用。</td></tr>
      <tr><td>dev / reg</td><td><code>Dev&amp;&amp;</code> / <code>Reg&amp;&amp;</code></td><td>位置指定出力デバイス（<code>positioned_output_device</code> / トランスコーダ）または有限領域（<code>region_output_device</code> / <code>oregion_view</code>）。</td><td><code>mnp::async</code>・<code>mnp::parallel*</code>・<code>mnp::tx::*</code> の装飾に対応。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> または <code>(Off, Anchor)</code></td><td>開始座標：整数、<code>mnp::fpos</code>、<code>mnp::beg</code>/<code>cur</code>/<code>end</code>（<code>P</code> は解決後 &ge; 0；<code>R</code> は <code>beg</code>/<code>end</code> のみで <code>cur</code> はコンパイルエラー）。</td><td>暗黙カーソルは存在せず、<code>R</code> は <code>[0, region_size_define(reg))</code> に収まる必要があります。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>出力可能な値およびマニピュレータ。</td><td><code>*println</code> は末尾オフセット算出前に <code>'\n'</code> を付加します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>解決後座標への書き込み終端バイトオフセット（<code>P</code> は <code>intfpos_t</code>、<code>R</code> は <code>std::size_t</code>）。<code>mnp::async</code> 時は <code>async::task&lt;...&gt;</code>。</div>
  <div class="throws"><strong>例外：</strong>無効な解決座標、不正な動的基準（例：<code>R end(+n)</code>）、領域境界超過（<code>parse_code::overflow</code>）、または書き込みエラーで <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<h3 id="api-scatter-plan">コンパイル時 Scatter プラン（<code>fast_io::make_scatter_plan</code>）</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type, typename... component_types>
consteval auto make_scatter_plan(component_types...) noexcept;

// basic_compiled_scatter_plan<char_type, component_types...> 上の操作：
template <typename output, typename... Args>
inline constexpr void print(output &&outstm, Args &&...args) const;

template <typename... Args>
[[nodiscard]] inline constexpr auto operator()(Args &&...args) const;
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io</code>（構成要素 <code>mnp::scatter_literal&lt;Lit&gt;</code>・<code>mnp::scatter_dynamic&lt;Idx&gt;</code>）。ソース：<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="27803">print_freestanding.h</a>（L27803–28288）。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>char_type</td><td><code>std::integral</code></td><td>静的リテラル要素と一致すべき出力文字型。</td><td><code>make_scatter_plan</code> の必須テンプレート引数。</td></tr>
      <tr><td>component_types...</td><td><code>compiled_scatter_component</code></td><td><code>mnp::scatter_literal&lt;"..."&gt;</code> と <code>mnp::scatter_dynamic&lt;index&gt;</code> のコンパイル時配列。</td><td>動的スロット 0 個の静的プランは結合済み静的領域から 1 回の書き込みで直接出力します。</td></tr>
      <tr><td>outstm, args...</td><td><code>output&amp;&amp;</code>, <code>Args&amp;&amp;...</code></td><td>出力ストリームおよび <code>runtime_argument_count</code> に対応する実行時 scatter データソース。</td><td><code>plan(args...)</code> は通常の <code>io::print</code> に渡せる束縛オブジェクトを返します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>make_scatter_plan</code> は無状態の <code>basic_compiled_scatter_plan</code>、<code>.print(...)</code> は <code>void</code>、<code>.operator()(...)</code> は束縛済み出力ラッパーを返します。</div>
  <div class="throws"><strong>例外：</strong>プラン構築は <code>consteval noexcept</code>、出力時はストリーム書き込み失敗時のみ送出します。</div>
</div>
</div>

<h2 id="fmt-frontend">4. コンパイル時書式フロントエンド（<code>fast_io::fmt</code>）</h2>
<p><code>&lt;fast_io_format/format.h&gt;</code> をインクルードします。<code>fast_io::fmt</code> のすべての関数は、書式リテラルを構造的 NTTP（<code>basic_fixed_string</code>）としてコンパイル時に検証・展開し、<code>fast_io::io</code> へ転送します。</p>

<h3 id="api-fmt-print"><code>fmt::print</code> / <code>printf</code> と 5 種類の文字幅版（<code>w</code> / <code>u8</code> / <code>u16</code> / <code>u32</code>）</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 波括弧構文 ({})：
template <basic_fixed_string format_literal, typename... Args>
inline constexpr void print(Args &&...arguments);
// および wprint, u8print, u16print, u32print

// パーセント構文 (%)：
template <basic_fixed_string format_literal, typename... Args>
inline constexpr void printf(Args &&...arguments);
// および wprintf, u8printf, u16printf, u32printf
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::fmt</code>。ソース：<a class="src" data-src="include/fast_io_format/print.h" data-line="605">fast_io_format/print.h</a>（L605–684）。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>format_literal</td><td><code>basic_fixed_string</code>（NTTP）</td><td>コンパイル時書式リテラル。<code>{}</code>/<code>{:spec}</code> あるいは <code>%d</code>/<code>%s</code>/<code>%#x</code> 等。</td><td>プレフィックスの文字幅と一致させる必要があります（<code>u8print&lt;u8"..."&gt;</code>）。<code>fmt::println</code> は無いため改行はリテラルに <code>\n</code> を含めます。</td></tr>
      <tr><td>arguments...</td><td><code>Args&amp;&amp;...</code></td><td>任意の先頭出力ストリーム（書式と同一文字型）に続く置換引数。</td><td>ストリーム省略時、<code>print</code>/<code>printf</code> は <code>c_stdout()</code>、<code>w*</code> は <code>wc_stdout()</code>、<code>u8*</code> は <code>u8c_stdout()</code> を使用。<code>u16</code>/<code>u32</code> は明示ストリームが必要です。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>同期時は <code>void</code>。<code>mnp::async</code> 併用時は <code>fast_io::async::task&lt;void&gt;</code>（<a class="src" data-src="include/fast_io_format/async_print.h" data-line="440">async_print.h</a>）。</div>
  <div class="throws"><strong>例外：</strong>書き込み失敗時は下位例外を送出。構文エラーや引数不整合はコンパイルエラーになります。</div>
</div>
</div>

<h3 id="api-fmt-srp"><code>fmt::pprint</code> / <code>pprintf</code> と <code>fmt::rprint</code> / <code>rprintf</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <basic_fixed_string format_literal, typename dev_type, fast_io::positioned_coordinate pos_type, typename... Args>
inline constexpr fast_io::intfpos_t pprint(dev_type &&dev, pos_type pos, Args &&...arguments);
template <basic_fixed_string format_literal, typename dev_type, typename off_type, typename anchor_type, typename... Args>
    requires(fast_io::positioned_seekdir_anchor<off_type, anchor_type>)
inline constexpr fast_io::intfpos_t pprint(dev_type &&dev, off_type off, anchor_type sdir, Args &&...arguments);
// + wpprint, u8pprint, u16pprint, u32pprint, pprintf, wpprintf, u8pprintf, u16pprintf, u32pprintf

template <basic_fixed_string format_literal, typename reg_type, fast_io::region_coordinate pos_type, typename... Args>
inline constexpr std::size_t rprint(reg_type &&reg, pos_type pos, Args &&...arguments);
template <basic_fixed_string format_literal, typename reg_type, typename off_type, typename anchor_type, typename... Args>
    requires(fast_io::region_seekdir_anchor<off_type, anchor_type>)
inline constexpr std::size_t rprint(reg_type &&reg, off_type off, anchor_type sdir, Args &&...arguments);
// + wrprint, u8rprint, u16rprint, u32rprint, rprintf, wrprintf, u8rprintf, u16rprintf, u32rprintf
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::fmt</code>。ソース：<a class="src" data-src="include/fast_io_format/print.h" data-line="690">fast_io_format/print.h</a>（L690–908）。それぞれ <code>fast_io::io::pprint</code> / <code>rprint</code> へ低下させます。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>format_literal</td><td><code>basic_fixed_string</code></td><td>対応する文字幅のコンパイル時書式テンプレート。</td><td><code>%</code> と <code>{}</code> は同一の低下と境界チェックを通ります。</td></tr>
      <tr><td>dev / reg</td><td><code>dev_type&amp;&amp;</code> / <code>reg_type&amp;&amp;</code></td><td>位置指定出力デバイスまたは領域出力デバイス。</td><td><code>mnp::async</code>・<code>mnp::tx::*</code> の装飾に対応。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> または <code>(Off, Anchor)</code></td><td>開始座標（<code>P</code> は <code>beg</code>/<code>cur</code>/<code>end</code>；<code>R</code> は <code>beg</code>/<code>end</code> のみ、<code>cur</code> は拒否）。</td><td>解決後の書き込み終端オフセットを返します。</td></tr>
      <tr><td>arguments...</td><td><code>Args&amp;&amp;...</code></td><td>書式フィールドが消費する値群。</td><td>過不足がある場合はコンパイル時に拒否されます。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>intfpos_t</code>（<code>pprint</code>/<code>pprintf</code>）または <code>std::size_t</code>（<code>rprint</code>/<code>rprintf</code>）、非同期時は <code>async::task&lt;...&gt;</code>。</div>
  <div class="throws"><strong>例外：</strong>無効な座標解決、境界超過、<code>R end(+n)</code>、デバイス書き込みエラー時に送出されます。</div>
</div>
</div>

<h3 id="deleted-array-overloads">削除された実行時配列オーバーロード（<code>= delete</code>）</h3>
<div class="callout warn">
  <p class="callout-title">実行時書式パースへのフォールバックを許さない</p>
  <p><a class="src" data-src="include/fast_io_format/print.h" data-line="917">fast_io_format/print.h</a>（L917–1045）において、<code>fmt::print("x={}", x)</code>・<code>fmt::printf(out, "%d", x)</code>・<code>fmt::pprint(dev, off, "{}", x)</code>・<code>fmt::rprint(reg, off, "{}", x)</code> など文字配列を通常引数で受け取る形式（全 5 文字幅）は明示的に <code>= delete</code> されています。必ず <code>fmt::print&lt;"x={}"&gt;(x)</code> のように山括弧のテンプレート引数として渡してください。</p>
</div>

<h2 id="indicators">5. <code>mnp::async</code>・<code>mnp::parallel*</code> との直交ディスパッチ</h2>
<p>同期版の <code>io::print</code> / <code>pprint</code> / <code>rprint</code> はすべて <code>!has_async_intent && !has_parallel_intent</code> で制約されており、同じ関数名のまま指示子ラッパーによって実行経路を切り替えます。</p>
<ul>
  <li><strong><code>mnp::async(ep)</code></strong>：<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2241">async/operations.h</a>・<a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="3859">positioned_region.h</a>・<a class="src" data-src="include/fast_io_format/async_print.h" data-line="440">async_print.h</a> へディスパッチし、<code>fast_io::async::task&lt;R&gt;</code> を返します（<a href="#/sync-async">同期と非同期指示子</a> を参照）。</li>
  <li><strong><code>mnp::parallel(pool, ep)</code></strong>：2 パスのプレフィックス和配置により <code>mnp::parallel_range</code> / <code>mnp::parallel_records</code> の出力をワーカースレッド群へ分散します（<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="11310">parallel/impl.h</a>、<a href="#/parallel">マルチスレッド指示子</a> を参照）。</li>
  <li><strong><code>mnp::async</code> &times; <code>mnp::parallel</code></strong>：並列 2 パスフォーマット処理をプール上で非同期コルーチン <code>task</code> として実行します（<a class="src" data-src="include/fast_io_hosted/async/parallel_coro.h" data-line="1754">parallel_coro.h</a>）。</li>
</ul>

<h2 id="examples">6. 検証済みコンパイル＆実行例</h2>
<p><code>g++ -std=c++26 -O2 -I include -pthread</code> にてコンパイル・実行確認済み：</p>
<script type="text/x-code" data-lang="cpp" data-title="print_verified.cc">
#include <array>
#include <cstdint>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_format/format.h>

int main()
{
    namespace io = fast_io::io;
    namespace mnp = fast_io::mnp;
    namespace fmt = fast_io::fmt;

    // 1. ストリーム (S)：明示 obuffer_view + 既定 stdout
    char sbuf[64]{};
    fast_io::obuffer_view ob{sbuf, sbuf + sizeof(sbuf)};
    io::println(ob, "stream:", mnp::hexupper(255u));
    io::print("S=", std::string_view{sbuf, static_cast<std::size_t>(ob.curr_ptr - ob.begin_ptr)});

    // 2. コールドパス診断出力 (perrln)
    io::perrln("diag:code=", 0);

    // 3. 位置指定 (P) と領域 (R) 出力
    fast_io::native_file pfile{fast_io::io_temp};
    auto p_end = io::pprintln(pfile, 10, "P=", 42);
    std::array<char, 32> rbuf{};
    fast_io::oregion_view reg{rbuf.data(), rbuf.size()};
    auto r_end = io::rprint(reg, 4u, "R=", 99u);
    io::println("P_end=", p_end, " R_end=", r_end, " R_slice=", std::string_view{rbuf.data() + 4, r_end - 4});

    // 4. コンパイル時書式フロントエンド (brace & printf + u8print)
    fmt::print<"fmt:{} hex={:#x}\n">("ok", 42);
    fmt::printf<"printf:%s=%04d\n">("id", 7);
    std::array<char8_t, 32> u8buf{};
    fast_io::u8obuffer_view u8ob{u8buf.data(), u8buf.data() + u8buf.size()};
    fmt::u8print<u8"u8:{}">(u8ob, 2026);
    io::println("u8_len=", static_cast<std::size_t>(u8ob.curr_ptr - u8ob.begin_ptr));

    // 5. コンパイル時 Scatter プラン (make_scatter_plan)
    constexpr auto plan = fast_io::make_scatter_plan<char>(
        mnp::scatter_literal<"plan[">, mnp::scatter_dynamic<0>, mnp::scatter_literal<"]\n">);
    char pbuf[32]{};
    fast_io::obuffer_view pob{pbuf, pbuf + sizeof(pbuf)};
    std::string_view dyn{"2026"};
    plan.print(pob, dyn);
    io::print(std::string_view{pbuf, static_cast<std::size_t>(pob.curr_ptr - pob.begin_ptr)});

    // 6. 非同期・並列インジケータによるディスパッチ
    std::array<char, 32> abuf{};
    fast_io::oregion_view areg{abuf.data(), abuf.size()};
    auto a_end = io::rprint(mnp::async(areg), 0u, "async=", 123).get();
    fast_io::parallel::work_stealing_pool pool{2u};
    std::array<std::uint_least32_t, 4> items{10u, 20u, 30u, 40u};
    std::array<char, 64> parbuf{};
    fast_io::oregion_view parreg{parbuf.data(), parbuf.size()};
    auto par_end = io::rprint(mnp::parallel(pool, parreg), 0u,
        mnp::parallel_range(items, 8u, [](auto &sink, std::uint_least32_t v) {
            io::print(sink, v, ",");
        }));
    io::println("async_end=", a_end, " async_slice=", std::string_view{abuf.data(), a_end});
    io::println("par_end=", par_end, " par_slice=", std::string_view{parbuf.data(), par_end});
}
</script>
<script type="text/x-code" data-lang="text" data-title="実測出力 (stdout + stderr)">
S=stream:FF
diag:code=0
P_end=15 R_end=8 R_slice=R=99
fmt:ok hex=0x2a
printf:id=0007
u8_len=7
plan[2026]
async_end=9 async_slice=async=123
par_end=12 par_slice=10,20,30,40,
</script>
`
});
