FIO.page('ja', 'scan', {
  title: 'scan と parse_by_scan',
  lead: 'ストリーム (S)・位置指定 (P)・領域 (R) の各モデルにわたる書式文字列不要・型安全な入力解析と、例外を送出しない終端連続レンジ解析 io::parse_by_scan、および Kleisli 意味合成 (mnp::scan_pack, mnp::scan_cond, mnp::io_null)。',
  badges: [
    { kind: 'info', text: '状態機械 D → V_in*' },
    { kind: 'ok', text: 'ゼロコピー連続高速パス' }
  ],
  html: String.raw`
<div class="callout note"><strong>アプリケーションで fast_io を使いますか？</strong>ユーザーガイドを参照：<a href="#/tut-input">入力の読み取り (io::scan)</a></div>
<h2 id="overview">1. 型付き入力解析 vs. 書式文字列スキャン</h2>
<p>出力フォーマットとは異なり、スキャンは入力駆動の状態機械です。リフィル境界での一時停止、区切り文字の先読み、動的ブランチ、そして EOF や構文エラーの報告を必要とします。そのため <code>fast_io</code> は <code>scanf</code> 型の書式パーサをあえて持たず、各型やスキャンマニピュレータがコンパイル時スキャナ CPO を実装します（<a class="src" data-src="include/fast_io_format/readme.md" data-line="166">fast_io_format/readme.md</a>、<a class="src" data-src="include/fast_io_core_impl/operations/scan_freestanding.h" data-line="1">scan_freestanding.h</a>）：</p>
<ul>
  <li><strong>ストリーム / 位置指定 / 領域ファサード（<code>io::scan</code>・<code>io::pscan</code>・<code>io::rscan</code>）</strong>：EOF・構文エラー・オーバーフロー時に <code>fast_io::error</code>（または Herbceptions の <code>std::parse_errc</code>）を送出し、<code>void</code> (S)・<code>intfpos_t</code> (P)・<code>std::size_t</code> (R) を返します。</li>
  <li><strong>非送出型終端パーサ（<code>io::parse_by_scan</code>）</strong>：完全な連続メモリ範囲 <code>[first, last)</code> を解析し、正確な次位置カーソルと <code>fast_io::parse_code</code> を格納した <code>fast_io::parse_result&lt;char_type const *&gt;</code> を返します。</li>
</ul>

<h2 id="stream-spr-scan">2. ストリーム・位置指定・領域スキャン（<code>io::scan</code>、<code>pscan</code>、<code>rscan</code>）</h2>

<h3 id="api-scan"><code>io::scan</code>（ストリーム <code>S</code>）</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename input, typename... Args>
    requires(!marked_device<input> && !contains_annotation<input>() &&
             (!annotated_operand<Args> && ...) &&
             !has_async_intent<input, Args...> && !has_parallel_intent<input, Args...>)
inline constexpr void scan(input &&in, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::io</code>。ソース：<a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="792">io.h</a>（L792–845）および <a class="src" data-src="include/fast_io_core_impl/operations/scan_freestanding.h" data-line="2796">scan_freestanding.h</a>（<code>operations::scan_explicit</code>）。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>in</td><td><code>input&amp;&amp;</code></td><td><code>has_input_or_io_stream_ref_define&lt;remove_reference_t&lt;input&gt;&amp;&gt;</code> を満たす場合は明示的入力ストリーム（<code>ibuf_file</code>・<code>ibuffer_view</code>・<code>c_stdin()</code> 等）。それ以外（ホスト環境）は <code>c_stdin()</code> から読み取る先頭ターゲット。</td><td>フリースタンディング環境では明示デバイスが必須（未指定時は <code>static_assert</code>）。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>変更可能な左辺値ターゲットまたはスキャンプロキシ（<code>mnp::hex_get(x)</code>・<code>mnp::line_get(s)</code>・<code>mnp::scan_pack(...)</code>・<code>mnp::scan_cond(...)</code>）。算術型は非 const 左辺値が必須。</td><td>バッファ付きストリーム上の複数整数パックはレジスタカーソル / 常駐ウィンドウ高速パスへ入ります（<a class="src" data-src="include/fast_io_core_impl/operations/semantic_composition.h" data-line="80">semantic_composition.h</a>）。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>同期時は <code>void</code>（C の <code>scanf</code> と異なり、失敗が無視されることはありません）。<code>mnp::async</code> 併用時は <code>fast_io::async::task&lt;void&gt;</code>（<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2265">operations.h</a>）。</div>
  <div class="throws"><strong>例外：</strong>EOF・不正入力・オーバーフロー時に <code>parse_code::end_of_file</code> / <code>invalid</code> / <code>overflow</code> に一致する <code>fast_io::error</code>（または <code>std::parse_errc</code>）を送出します。失敗前に完了した先行フィールドの値は保持されます。</div>
</div>
</div>

<h3 id="api-pscan-rscan"><code>io::pscan</code>（位置指定 <code>P</code>）と <code>io::rscan</code>（領域 <code>R</code>）</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral DefaultChar = char, typename Dev, fast_io::positioned_coordinate Pos, typename... Args>
    requires(sync_only_intent<Dev, Args...> && sync_pscan_endpoint<Dev>)
inline fast_io::intfpos_t pscan(Dev &&dev, Pos pos, Args &&...args);

template <std::integral DefaultChar = char, typename Dev,
          typename Off, typename Anchor, typename... Args>
    requires(sync_only_intent<Dev, Args...> && sync_pscan_endpoint<Dev> &&
             fast_io::positioned_seekdir_anchor<Off, Anchor>)
inline fast_io::intfpos_t pscan(Dev &&dev, Off off, Anchor sdir, Args &&...args);

template <std::integral DefaultChar = char, sync_only_reg_in Reg, fast_io::region_coordinate Pos, typename... Args>
    requires(sync_only_intent<Args...>)
inline constexpr std::size_t rscan(Reg &&reg, Pos pos, Args &&...args);

template <std::integral DefaultChar = char, sync_only_reg_in Reg,
          typename Off, typename Anchor, typename... Args>
    requires(sync_only_intent<Args...> &&
             fast_io::region_seekdir_anchor<Off, Anchor>)
inline constexpr std::size_t rscan(Reg &&reg, Off off, Anchor sdir, Args &&...args);
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::io</code>。ソース：<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="4523">region/impl.h</a>（<code>pscan</code> は L4523、<code>rscan</code> は L5416）。<code>rscan</code> は符号なし整数パックに対し 8 バイト SWAR 十進高速パスを備えています。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>DefaultChar</td><td><code>std::integral</code></td><td>バイト指向 <code>P</code>/<code>R</code> エンドポイントを読み取る際に用いるコード単位型。</td><td>既定は <code>char</code>。トランスコーダでは <code>input_char_type</code> を使用。</td></tr>
      <tr><td>dev / reg</td><td><code>Dev&amp;&amp;</code> / <code>Reg&amp;&amp;</code></td><td>位置指定入力デバイス（<code>positioned_byte_input_device</code> / トランスコーダ）または有限領域（<code>region_input_device</code> / <code>iregion_view</code>）。</td><td><code>mnp::async</code>・<code>mnp::parallel*</code> のラッパーに対応。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> または <code>(Off, Anchor)</code></td><td>開始座標：<code>P</code> は <code>beg</code>/<code>cur</code>/<code>end</code>（解決後 &ge; 0）；<code>R</code> は <code>beg</code>/<code>end</code> のみ（解決後 &le; <code>region_size_define(reg)</code>、<code>cur</code> はコンパイルエラー）。</td><td>ファイルシーク位置を変更しません。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>解決後座標から順次解析する可変ターゲット / マニピュレータ。</td><td>パディング &gt; 0 の領域では <code>rscan</code> が <code>basic_padded_ibuffer_view</code> 経由の SIMD 安全読込を使用します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>最後に消費した直後のバイトオフセット（<code>pscan</code> は <code>intfpos_t</code>、<code>rscan</code> は <code>std::size_t</code>）、<code>mnp::async</code> 時は <code>async::task&lt;...&gt;</code>。</div>
  <div class="throws"><strong>例外：</strong>無効な解決座標、領域境界超過、EOF、構文エラー、読み込み失敗時に例外を送出します。</div>
</div>
</div>

<h3 id="char-widths">5 種類の文字幅（<code>char</code>、<code>wchar_t</code>、<code>char8_t</code>、<code>char16_t</code>、<code>char32_t</code>）</h3>
<div class="callout note">
  <p class="callout-title">なぜ <code>wscan</code> / <code>u8scan</code> / <code>u16scan</code> / <code>u32scan</code> という別名がないのか</p>
  <p><code>fast_io::fmt::wprint</code> や <code>io::wto</code> とは異なり、<code>fast_io::io::scan</code> は全 5 文字幅で単一の名前を共有します。文字幅は明示ストリームの <code>input_char_type</code> から自動推論されます（<code>wibuf_file</code> / <code>wc_stdin()</code> は <code>wchar_t</code>、<code>u8ibuf_file</code> / <code>u8c_stdin()</code> は <code>char8_t</code>、<code>u16ibuf_file</code> は <code>char16_t</code>、<code>u32ibuf_file</code> は <code>char32_t</code>、あるいは <code>basic_ibuffer_view&lt;Char&gt;</code>）。バイト指向の <code>P</code>/<code>R</code> デバイスには <code>io::pscan&lt;Char&gt;</code> / <code>io::rscan&lt;Char&gt;</code>、連続ポインタ範囲にはポインタ型から文字幅を自動推論する <code>io::parse_by_scan(Char const *first, Char const *last, ...)</code> を使用します。</p>
</div>

<h2 id="parse-by-scan">3. 非送出型の終端解析：<code>io::parse_by_scan</code>、<code>parse_result</code>、<code>parse_code</code></h2>

<h3 id="api-parse-by-scan"><code>io::parse_by_scan</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type, typename T>
[[nodiscard("NEVER discard return pointer and parse code from parse_by_scan")]]
inline constexpr fast_io::parse_result<char_type const *>
parse_by_scan(char_type const *first, char_type const *last, T &&t);
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::io</code>（<code>inline namespace io</code> 経由）。ソース：<a class="src" data-src="include/fast_io_core_impl/pr_rsv.h" data-line="421">pr_rsv.h</a>（L412–454）。完全な連続範囲 <code>[first, last)</code> から単一ターゲットまたは意味スキャンツリーを例外なしで解析します。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>char_type</td><td><code>std::integral</code></td><td>ポインタ引数から推論されるコード単位型（<code>char</code>・<code>wchar_t</code>・<code>char8_t</code>・<code>char16_t</code>・<code>char32_t</code>）。</td><td>自動推論。</td></tr>
      <tr><td>first, last</td><td><code>char_type const*</code></td><td>終端入力全体を表す半開連続範囲 <code>[first, last)</code>（空入力として <code>{nullptr, nullptr}</code> も有効）。</td><td><code>last</code> 到達時は即座に終端 EOF 規則を適用します。</td></tr>
      <tr><td>t</td><td><code>T&amp;&amp;</code></td><td>単一スキャン対象/プロキシ（<code>io_scan_forward&lt;char_type&gt;(io_scan_alias(t))</code> で正規化）または複合意味ノード（<code>mnp::scan_pack</code>・<code>mnp::scan_cond</code>・<code>mnp::io_null</code>）。</td><td>優先順：<code>precise_reserve_scannable</code> &rarr; <code>contiguous_scannable</code> &rarr; <code>context_scannable</code>（+ EOF）。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>[[nodiscard]]</code> 指定の <code>fast_io::parse_result&lt;char_type const *&gt;</code>（<code>{iter, code}</code>）。<code>t</code> を読む前に必ず <code>code</code> を確認してください。</div>
  <div class="throws"><strong>例外：</strong>EOF・不正形式・オーバーフローでは例外を送出せず <code>parse_code</code> で報告します（ターゲット構築やアロケータ自体が投げる場合のみ伝播）。</div>
</div>
</div>

<h3 id="api-parse-types"><code>parse_code</code>、<code>parse_result&lt;Iter&gt;</code>、およびエラー一致判定</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
enum class parse_code : char unsigned
{
    ok = 0,
    end_of_file = 1,
    partial = 2,
    invalid = 3,
    overflow = 4
};

template <typename Iter>
struct parse_result
{
    using iterator = Iter;
    iterator iter;
    parse_code code;
};
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io</code>。ソース：<a class="src" data-src="include/fast_io_core_impl/concepts/parse_code.h" data-line="16">concepts/parse_code.h</a>（L16–31）および <a class="src" data-src="include/fast_io_core_impl/parse_code.h" data-line="88">parse_code.h</a>（L88–159）。<code>parse_code</code> は <code>io::println</code> で直接印字でき、捕捉した <code>fast_io::error</code> とも直接比較できます（<code>e == fast_io::parse_code::end_of_file</code>）。</p>
  <table class="params">
    <thead><tr><th>列挙子 / メンバ</th><th>値 / 型</th><th>意味と契約</th><th>注記</th></tr></thead>
    <tbody>
      <tr><td><code>ok</code></td><td><code>0</code></td><td>解析成功。<code>iter</code> は最後に消費された文字の直後を指します。</td><td>ターゲットにデコード値が格納されます。</td></tr>
      <tr><td><code>end_of_file</code></td><td><code>1</code></td><td>必要トークンの前（または先行空白のみ）で入力が尽きた状態。</td><td><code>parse_by_scan</code> はコード返却、<code>io::scan</code> は例外送出。</td></tr>
      <tr><td><code>partial</code></td><td><code>2</code></td><td>ストリームチャンクがトークン途中で終了し、コンテキスト状態を維持したまま再補充を要求。</td><td><code>parse_by_scan</code> が <code>partial</code> をそのまま返すことはありません（<code>scan_context_eof_define</code> で確定）。</td></tr>
      <tr><td><code>invalid</code></td><td><code>3</code></td><td>字句文法違反（数値期待時の非数字文字や不正 UTF など）。</td><td><code>iter</code> は問題箇所を指します。</td></tr>
      <tr><td><code>overflow</code></td><td><code>4</code></td><td>字句は妥当だが数値がターゲット型 <code>T</code> の表現範囲を超過。</td><td>非変更保証がない限りオーバーフロー時のターゲット値は未規定。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>parse_result&lt;Iter&gt;</code> は構造化束縛 <code>auto [pos, code] = io::parse_by_scan(...);</code> に対応します。</div>
  <div class="throws"><strong>例外：</strong>単純な列挙型および集約構造体であり、送出しません。</div>
</div>
</div>

<h2 id="scanner-protocols">4. スキャナ CPO プロトコル（<code>precise_reserve</code>、<code>scan_contiguous</code>、<code>context</code>）</h2>
<p>独自型を <code>io::scan</code>・<code>pscan</code>・<code>rscan</code>・<code>parse_by_scan</code>・<code>io::to</code> に対応させるには、<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="131">operation.h</a> の次の ADL カスタマイズポイントのいずれかを実装します：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>コンセプト</th><th>必要な ADL CPO（tag = <code>io_reserve_type&lt;Char, T&gt;</code>）</th><th>戻り値型と役割</th></tr></thead>
  <tbody>
    <tr>
      <td><code>precise_reserve_scannable</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="3996">L3996</a>)</td>
      <td><code>scan_precise_reserve_size(tag)</code><br><code>scan_precise_reserve_define(tag, Char const *first, T &amp;t)</code></td>
      <td>固定コード単位長 <code>N</code> を返し、スキャナは <code>parse_code</code> または <code>void</code> を返します（固定長レコード向け）。</td>
    </tr>
    <tr>
      <td><code>contiguous_scannable</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="131">L131</a>)</td>
      <td><code>scan_contiguous_define(tag, Char const *first, Char const *last, T &amp;t)</code></td>
      <td><code>parse_result&lt;Char const *&gt;</code> を返し、<code>parse_by_scan</code>・<code>rscan</code>・終端 <code>ibuffer_view</code> の状態機械なし高速パスを担います。</td>
    </tr>
    <tr>
      <td><code>terminal_contiguous_padding_scannable</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="215">L215</a>)</td>
      <td><code>scan_contiguous_padding_define(tag, Char const *first, Char const *last, size_t pad, T &amp;t)</code></td>
      <td><code>parse_result&lt;Char const *&gt;</code> を返し、意味マスク保護のもと <code>[last, last + pad)</code> への安全な SIMD 広幅読込を可能にします。</td>
    </tr>
    <tr>
      <td><code>context_scannable</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="340">L340</a>)</td>
      <td><code>scan_context_type(tag)</code> &rarr; <code>io_type&lt;State&gt;</code><br><code>scan_context_define(tag, State &amp;, Char const *first, Char const *last, T &amp;t)</code><br><code>scan_context_eof_define(tag, State &amp;, T &amp;t)</code></td>
      <td>ファイル/パイプ/ソケット等のリフィル境界をまたぐトークンを処理します。</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="semantic-composition">5. 意味合成：<code>mnp::scan_pack</code>、<code>mnp::scan_cond</code>、<code>mnp::io_null</code></h2>
<p><a class="src" data-src="include/fast_io_core_impl/operations/semantic_composition.h" data-line="39">semantic_composition.h</a>（Theorem 3）により、<code>(ScanTargets, mnp::scan_pack, mnp::io_null)</code> は <code>parse_result</code> 上の厳密な Kleisli モノイドを形成し、<code>mnp::scan_cond</code> は実行時分岐を部分木へ分配します。これらは <code>io::scan</code>・<code>io::parse_by_scan</code>・<code>io::inplace_to</code> で完全に同一の振る舞いをします。</p>

<h3 id="api-scan-pack-cond"><code>mnp::scan_pack</code>、<code>mnp::scan_cond</code>、および <code>mnp::io_null</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
inline constexpr io_null_t io_null{};

template <typename... Args>
inline constexpr auto scan_pack(Args &&...args) noexcept(...);

template <typename T1, typename T2>
inline constexpr auto scan_cond(bool pred, T1 &&t1, T2 &&t2) noexcept(...);

template <typename T1>
inline constexpr auto scan_cond(bool pred, T1 &&t1) noexcept(...);
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::manipulators</code>（<code>fast_io::mnp</code>；<code>io_null</code> は <code>fast_io</code> にも存在）。ソース：<a class="src" data-src="include/fast_io_core_impl/manipulators/pack.h" data-line="311">pack.h</a>（L311）、<a class="src" data-src="include/fast_io_core_impl/manipulators/cond.h" data-line="246">cond.h</a>（L246–269）、<a class="src" data-src="include/fast_io_core_impl/operations/semantic_composition.h" data-line="168">semantic_composition.h</a>（L168）。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>args...</td><td><code>scan_pack_alias_storable</code></td><td>0 個以上のスキャンターゲット（左辺値は可変参照として保持）または右辺値プロキシ（<code>mnp::hex_get(x)</code>・入れ子 <code>scan_pack</code>/<code>scan_cond</code>・<code>mnp::io_null</code>）。</td><td><code>parse_by_scan</code> では最初の非 <code>ok</code> 要素で短絡停止し、その位置 <code>{curr, code}</code> を返します。</td></tr>
      <tr><td>pred</td><td><code>bool</code></td><td><code>t1</code>（<code>true</code>）と <code>t2</code> または <code>io_null</code>（<code>false</code>）を切り替える実行時述語。</td><td>選択されなかった枝は 0 バイト消費しターゲットを一切変更しません。</td></tr>
      <tr><td>t1, t2</td><td><code>scan_pack_alias_storable</code></td><td><code>true</code> / <code>false</code> それぞれの分岐先ターゲットまたは合成木。</td><td>2 引数版 <code>scan_cond(pred, t1)</code> は <code>false</code> 側に単位元 <code>mnp::io_null</code>（<code>{curr, ok}</code>）を補います。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>scan_pack_t&lt;...&gt;</code> または <code>scan_condition&lt;...&gt;</code> 意味ターゲットノード。</div>
  <div class="throws"><strong>例外：</strong>プロキシ格納が例外無送出なら構築は <code>noexcept</code>。スキャン時の失敗は外側の <code>scan</code> / <code>parse_by_scan</code> に従います。</div>
</div>
</div>

<h2 id="indicators">6. 非同期・並列ディスパッチ（<code>mnp::async</code>、<code>mnp::parallel*</code>）</h2>
<ul>
  <li><strong><code>mnp::async(in)</code></strong>：<code>io::scan</code>・<code>io::pscan</code>・<code>io::rscan</code> を await 可能なコルーチンタスクへ引き上げます（<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2265">async/operations.h</a>、<a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="3884">positioned_region.h</a>）。非同期スキャンでは真偽値返却モードはなく、EOF や解析エラーは <code>co_await</code> / <code>.get()</code> 時に送出されます。</li>
  <li><strong><code>mnp::parallel(pool, ep)</code></strong>：<code>mnp::parallel_lines</code> 等と組み合わせて分割行をワーカースレッド群で並列スキャンします（<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="11350">parallel/impl.h</a>）。<code>mnp::async</code> との直交合成は <a class="src" data-src="include/fast_io_hosted/async/parallel_coro.h" data-line="1776">parallel_coro.h</a> で提供されます。</li>
</ul>

<h2 id="examples">7. 検証済みコンパイル＆実行例</h2>
<p>リポジトリ公式サンプル（<a class="src" data-src="examples/0032.parse_by_scan/parse_by_scan.cc" data-line="1">examples/0032.parse_by_scan/parse_by_scan.cc</a>）に加え、S/P/R と意味合成を網羅した以下のコードを <code>g++ -std=c++26 -O2 -I include -pthread</code> で検証しました：</p>
<script type="text/x-code" data-lang="cpp" data-title="scan_verified.cc">
#include <array>
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

int main()
{
    namespace io = fast_io::io;
    namespace mnp = fast_io::mnp;

    // 1. ストリーム (S) スキャン：ibuffer_view と u8ibuffer_view（ストリームから char8_t を推論）
    char const sdata[]{"42 3.5 hello\n"};
    fast_io::ibuffer_view iv{sdata, sdata + sizeof(sdata) - 1};
    int i{};
    double d{};
    std::string word;
    io::scan(iv, i, d, word);
    io::println("S: i=", i, " d=", d, " word=", word);

    // ストリームスキャンの EOF 例外処理
    bool caught_eof{};
    try
    {
        int extra{};
        io::scan(iv, extra);
    }
    catch (fast_io::error e)
    {
        caught_eof = (e == fast_io::parse_code::end_of_file);
        io::println("EOF_error_caught=", caught_eof, " code_eq_eof=", (e == fast_io::parse_code::end_of_file));
    }

    // u8 ストリームスキャン
    char8_t const u8data[]{u8"128"};
    fast_io::u8ibuffer_view u8iv{u8data, u8data + sizeof(u8data) - 1};
    std::uint_least32_t u8v{};
    io::scan(u8iv, u8v);
    io::println("u8_scan=", u8v);

    // 2. 位置指定 (P) と領域 (R) スキャン
    fast_io::native_file pfile{fast_io::io_temp};
    (void)io::pprintln(pfile, 8, "777 888");
    std::uint_least32_t pa{}, pb{};
    auto pend = io::pscan(pfile, 8, pa, pb);
    std::array<char, 16> rbuf{"  901 902"};
    fast_io::iregion_view ireg{rbuf.data(), 9};
    std::uint_least32_t ra{}, rb{};
    auto rend = io::rscan(ireg, 0u, ra, rb);
    io::println("P: pend=", pend, " ", pa, ",", pb, " | R: rend=", rend, " ", ra, ",", rb);

    // 3. 例外を投げない終端連続 parse_by_scan + parse_result + parse_code
    constexpr char8_t const raw[]{u8"412741298414 next"};
    std::uint_least64_t val{};
    auto [ptr, code] = io::parse_by_scan(raw, raw + sizeof(raw) - 1, val);
    io::println("parse_by_scan: val=", val, " code=", code, " consumed=", ptr - raw);

    // 4. 意味スキャン合成：mnp::scan_pack + mnp::scan_cond + mnp::io_null
    constexpr char const sem_buf[]{"100 200"};
    int s1{}, s2{}, s3{99};
    bool has_second = true;
    auto [sp, sc] = io::parse_by_scan(
        sem_buf, sem_buf + sizeof(sem_buf) - 1,
        mnp::scan_pack(s1, mnp::scan_cond(has_second, s2, mnp::io_null), mnp::scan_cond(false, s3)));
    io::println("semantic: s1=", s1, " s2=", s2, " s3=", s3, " code=", sc, " consumed=", sp - sem_buf);
}
</script>
<script type="text/x-code" data-lang="text" data-title="実測出力">
S: i=42 d=3.5 word=hello
EOF_error_caught=1 code_eq_eof=1
u8_scan=128
P: pend=15 777,888 | R: rend=9 901,902
parse_by_scan: val=412741298414 code=ok consumed=12
semantic: s1=100 s2=200 s3=99 code=ok consumed=7
</script>
`
});
