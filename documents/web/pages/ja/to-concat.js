FIO.page('ja', 'to-concat', {
  title: 'to / inplace_to / concat',
  lead: 'S/P/R エンドポイント不要の純粋な値ドメイン変換 (V_out* → V_in / V_str)：io::to で値を構築し、io::inplace_to で既存バッファを再利用し、concat_std と concat_fast_io（および consteval な fast_io::fmt フロントエンド）で文字列を曖昧さなく実体化します。',
  badges: [
    { kind: 'info', text: '値射 V_out* → V_in' },
    { kind: 'ok', text: 'constexpr ＆ 2 パス厳密サイジング' }
  ],
  html: String.raw`
<div class="callout note"><strong>アプリケーションで fast_io を使いますか？</strong>ユーザーガイドを参照：<a href="#/tut-strings">文字列連結と変換 (to)</a></div>
<h2 id="overview">1. 純粋な値ドメイン射：<code>to</code> vs. <code>concat</code></h2>
<p><code>print</code> や <code>scan</code> と異なり、<code>to</code> と <code>concat</code> は外部の Stream / Positioned / Region エンドポイントを取りません。メモリ上で出力可能な生成元（<code>V_out(Char)</code>）と消費先を直接合成します（<a class="src" data-src="include/fast_io_core_impl/to.h" data-line="1">to.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/semantic_composition.h" data-line="36">semantic_composition.h</a>）：</p>
<ul>
  <li><strong><code>io::to&lt;T&gt;</code> と <code>io::inplace_to</code></strong>：引数群を有界な文字表現へ変換し、<code>T</code> のスキャンプロトコル（整数パース、<code>mnp::hex_get</code>、文字列に対する空白区切りトークン抽出など）で <code>T</code> をパース・上書きします。</li>
  <li><strong><code>fast_io::concat_std</code> と <code>fast_io::concat_fast_io</code></strong>：<code>strlike</code> プロトコル（<a class="src" data-src="include/fast_io_core_impl/concepts/strlike.h" data-line="101">strlike.h</a>）により、空白や改行をすべて保持した<em>完全な</em>出力列を <code>std::basic_string&lt;Char&gt;</code> または <code>fast_io::basic_string&lt;Char&gt;</code> へ実体化します。</li>
</ul>

<div class="callout warn">
  <p class="callout-title">重要な違い：<code>io::to&lt;std::string&gt;</code> vs. <code>fast_io::concat_std</code></p>
  <p><code>io::to&lt;std::string&gt;("port=", 8080, " ok=", true)</code> は連結文字を <code>std::string</code> の既定スキャナへ渡すため、最初の C 空白文字で走査が停止し <code>"port=8080"</code> だけを返します。空白も含めて全体連結したい場合は、必ず <code>fast_io::concat_std(...)</code> または <code>fast_io::concat_fast_io(...)</code> を使用してください（セクション 6 の実測例を参照）。</p>
</div>

<h2 id="to-api">2. 値の構築とインプレース上書き：<code>io::to</code> と <code>io::inplace_to</code></h2>

<h3 id="api-to"><code>io::to</code>、<code>basic_to</code>、<code>wto</code>、<code>u8to</code>、<code>u16to</code>、<code>u32to</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type, typename T, typename... Args>
    requires(!annotated_operand<Args> && ...)
inline constexpr T basic_to(Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <typename T, typename... Args> [[nodiscard]] inline constexpr T to(Args &&...args);
template <typename T, typename... Args> [[nodiscard]] inline constexpr T wto(Args &&...args);
template <typename T, typename... Args> [[nodiscard]] inline constexpr T u8to(Args &&...args);
template <typename T, typename... Args> [[nodiscard]] inline constexpr T u16to(Args &&...args);
template <typename T, typename... Args> [[nodiscard]] inline constexpr T u32to(Args &&...args);
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::io</code>（<code>fast_io</code> でも再エクスポート）。ソース：<a class="src" data-src="include/fast_io_core_impl/to.h" data-line="2837">to.h</a>（L2837–2912）および <a class="src" data-src="share/fast_io/fast_io_inc/io.inc" data-line="16">io.inc</a>。コンパイル時 <code>constexpr</code> 評価に完全対応します。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>char_type</td><td><code>std::integral</code></td><td><code>basic_to</code> の中間文字ドメイン。接頭辞版は <code>to</code>=<code>char</code>、<code>wto</code>=<code>wchar_t</code>、<code>u8to</code>=<code>char8_t</code>、<code>u16to</code>=<code>char16_t</code>、<code>u32to</code>=<code>char32_t</code>。</td><td><code>basic_to</code> では指定必須。</td></tr>
      <tr><td>T</td><td><code>convertible_to&lt;char_type, T, Args...&gt;</code></td><td>構築・スキャン対象となる結果型。<code>args...</code> が空の場合は <code>T()</code> をデフォルト構築します。</td><td>スカラー型はスキャン前に値初期化されます。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>0 個以上の印字可能値/マニピュレータ（<code>mnp::left</code>・<code>mnp::hex</code>・意味ノード <code>pack</code>/<code>cond</code>/<code>io_null</code> 等）。禁止引数型は <code>static_assert</code>。</td><td>左から順に論理連結 <em>S<sub>1</sub> &middot; &hellip; &middot; S<sub>k</sub></em> を構成し、末尾で終端 EOF を通知します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>新規構築された <code>T</code>（<code>to</code>/<code>wto</code>/<code>u8to</code>/<code>u16to</code>/<code>u32to</code> は <code>[[nodiscard]]</code>）。</div>
  <div class="throws"><strong>例外：</strong><code>T</code> のパース失敗時に <code>fast_io::error</code>（<code>parse_code::end_of_file</code> / <code>invalid</code> / <code>overflow</code>）または <code>std::parse_errc</code> を送出します。</div>
</div>
</div>

<h3 id="api-inplace-to"><code>io::inplace_to</code>、<code>basic_inplace_to</code>、<code>winplace_to</code>、<code>u8inplace_to</code>、<code>u16inplace_to</code>、<code>u32inplace_to</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type, typename T, typename... Args>
    requires(!annotated_operand<T>) && (!annotated_operand<Args> && ...)
inline constexpr void basic_inplace_to(T &&t, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <typename T, typename... Args> inline constexpr void inplace_to(T &&t, Args &&...args);
template <typename T, typename... Args> inline constexpr void winplace_to(T &&t, Args &&...args);
template <typename T, typename... Args> inline constexpr void u8inplace_to(T &&t, Args &&...args);
template <typename T, typename... Args> inline constexpr void u16inplace_to(T &&t, Args &&...args);
template <typename T, typename... Args> inline constexpr void u32inplace_to(T &&t, Args &&...args);
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::io</code>。ソース：<a class="src" data-src="include/fast_io_core_impl/to.h" data-line="2559">to.h</a>（L2559–2633）。既存のターゲット（文字列のキャパシティ再利用や <code>mnp::hex_get(x)</code> プロキシ等）へ変換結果を書き込みます。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>char_type</td><td><code>std::integral</code></td><td><code>basic_inplace_to</code> の中間文字型。接頭辞版は <code>char</code>/<code>w</code>/<code>u8</code>/<code>u16</code>/<code>u32</code> に対応。</td><td>全ソース引数がこの文字幅で印字可能である必要があります。</td></tr>
      <tr><td>t</td><td><code>T&amp;&amp;</code></td><td>既存の可変スキャン対象（<code>std::string&amp;</code>・<code>int&amp;</code> 等）または右辺値プロキシ（<code>mnp::hex_get(x)</code>・<code>mnp::scan_pack(...)</code>）。</td><td>末尾追記ではなく、既存の内容を上書き置換します。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td><code>t</code> のスキャン入力となる印字可能オブジェクト列。</td><td>空白を含まないことが静的に証明可能な文字列ターゲットでは単一パス高速経路に入ります。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>void</code>。</div>
  <div class="throws"><strong>例外：</strong>スキャンまたはメモリ確保に失敗した場合に送出します。</div>
</div>
</div>

<h2 id="concat-api">3. 文字列の実体化：<code>concat_std</code> と <code>concat_fast_io</code></h2>

<h3 id="api-concat-std"><code>fast_io::concat_std</code>（<code>w</code> / <code>u8</code> / <code>u16</code> / <code>u32</code> ＆ <code>concatln_std</code>）</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename... Args> [[nodiscard]] inline constexpr auto concat_std(Args &&...args);
template <typename... Args> [[nodiscard]] inline constexpr auto wconcat_std(Args &&...args);
template <typename... Args> [[nodiscard]] inline constexpr auto u8concat_std(Args &&...args);
template <typename... Args> [[nodiscard]] inline constexpr auto u16concat_std(Args &&...args);
template <typename... Args> [[nodiscard]] inline constexpr auto u32concat_std(Args &&...args);

// 末尾に '\n' を付加するバリアント：
template <typename... Args> [[nodiscard]] inline constexpr auto concatln_std(Args &&...args);
// + wconcatln_std, u8concatln_std, u16concatln_std, u32concatln_std
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io</code>。ソース：<a class="src" data-src="include/fast_io_unit/string_impl/concat_std.h" data-line="12">string_impl/concat_std.h</a>（L12–158）。フォーマットした全引数を <code>std::basic_string&lt;Char&gt;</code>（<code>std::string</code>・<code>std::wstring</code>・<code>std::u8string</code>・<code>std::u16string</code>・<code>std::u32string</code>）として生成します。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>一致する文字幅の 0 個以上の印字可能値またはマニピュレータ。</td><td><code>strlike</code> を通じて必要サイズを事前算出し、SSO/ヒープ領域へ直接書き込みます。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>完全な連結結果を保持する <code>std::basic_string&lt;Char&gt;</code>（C++20 <code>constexpr</code> 対応）。</div>
  <div class="throws"><strong>例外：</strong>アロケータまたは印字 CPO の例外（Herbceptions では厳密な <code>throws(...)</code>）。</div>
</div>
</div>

<h3 id="api-concat-fast-io"><code>fast_io::concat_fast_io</code>、<code>basic_concat_fast_io</code>、および <code>tlc</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type, typename... Args>
constexpr inline auto basic_concat_fast_io(Args &&...args);

template <typename... Args> constexpr inline auto concat_fast_io(Args &&...args);
template <typename... Args> constexpr inline auto wconcat_fast_io(Args &&...args);
template <typename... Args> constexpr inline auto u8concat_fast_io(Args &&...args);
template <typename... Args> constexpr inline auto u16concat_fast_io(Args &&...args);
template <typename... Args> constexpr inline auto u32concat_fast_io(Args &&...args);
// + concatln_fast_io, wconcatln_fast_io, u8concatln_fast_io, u16concatln_fast_io, u32concatln_fast_io
// + fast_io::tlc::{basic_concat_fast_io_tlc, concat_fast_io_tlc, ...}
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io</code>（スレッドローカルアロケータ版は <code>fast_io::tlc</code>）。ヘッダ：<code>&lt;fast_io_dsal/string.h&gt;</code>（<a class="src" data-src="include/fast_io_dsal/string.h" data-line="78">fast_io_dsal/string.h</a>、L78–256）。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>char_type</td><td><code>std::integral</code></td><td><code>basic_concat_fast_io</code> / <code>basic_concat_fast_io_tlc</code> の出力文字型。</td><td><code>w</code>/<code>u8</code>/<code>u16</code>/<code>u32</code> 版では接頭辞により固定。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td><code>char_type</code> 上で印字可能な値群。</td><td><code>&lt;string&gt;</code> に依存せず、<code>fast_io::basic_string</code> の直接 put 領域を使い <code>std::string</code> の余分なゼロ初期化を避けます。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>fast_io::basic_string&lt;Char&gt;</code>（<code>fast_io::string</code> / <code>wstring</code> / <code>u8string</code> / <code>u16string</code> / <code>u32string</code>）、または <code>*_tlc</code> 向けの <code>fast_io::tlc::basic_string&lt;Char&gt;</code>。</div>
  <div class="throws"><strong>例外：</strong>アロケータまたはフォーマット時の例外。</div>
</div>
</div>

<h3 id="deprecated-concat"><code>fast_io::concat</code> が <code>[[deprecated]]</code> である理由</h3>
<div class="callout warn">
  <p class="callout-title">非推奨：常に <code>concat_std</code> または <code>concat_fast_io</code> を使用してください</p>
  <p><a class="src" data-src="include/fast_io_unit/string_impl/concat.h" data-line="7">string_impl/concat.h</a>（L7–158）において、<code>fast_io::concat</code>・<code>wconcat</code>・<code>u8concat</code>・<code>u16concat</code>・<code>u32concat</code>・<code>*concatln</code> はすべて <code>[[deprecated("use ::fast_io::concat_std instead")]]</code> と宣言されています。<code>std::basic_string</code> を生成する <code>concat_std</code> と DSAL <code>fast_io::basic_string</code> を生成する <code>concat_fast_io</code> を明示的に分離することで、意図しない <code>&lt;string&gt;</code> 依存や所有コンテナの曖昧さを排除します。</p>
</div>

<h2 id="fmt-to-concat">4. コンパイル期書式フロントエンド（<code>fast_io::fmt</code>）</h2>
<p><code>&lt;fast_io_format/format.h&gt;</code>（または個別に <code>&lt;fast_io_format/to.h&gt;</code>・<code>&lt;fast_io_format/concat_std.h&gt;</code>・<code>&lt;fast_io_format/concat_fast_io.h&gt;</code>）をインクルードします。</p>

<h3 id="api-fmt-to"><code>fmt::to</code>、<code>fmt::printf_to</code>、<code>fmt::inplace_to</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 波括弧構文では 2 通りのテンプレート引数順をサポート：
template <basic_fixed_string format_literal, typename result_type, typename... Args>
[[nodiscard]] inline constexpr result_type to(Args &&...arguments);

template <typename result_type, basic_fixed_string format_literal, typename... Args>
[[nodiscard]] inline constexpr result_type to(Args &&...arguments);
// + wto, u8to, u16to, u32to; および printf_to, wprintf_to, u8printf_to, u16printf_to, u32printf_to

template <basic_fixed_string format_literal, typename target_type, typename... Args>
inline constexpr void inplace_to(target_type &&target, Args &&...arguments);
// + winplace_to, u8inplace_to, u16inplace_to, u32inplace_to, inplace_printf_to
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::fmt</code>。ソース：<a class="src" data-src="include/fast_io_format/to.h" data-line="22">fast_io_format/to.h</a>（L22–248）および <a class="src" data-src="include/fast_io_format/async_to.h" data-line="44">async_to.h</a>。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>format_literal</td><td><code>basic_fixed_string</code>（NTTP）</td><td>プレフィックスの文字幅に一致するコンパイル時 <code>{}</code> または <code>%</code> 書式テンプレート。</td><td><code>fmt::to&lt;"{}", int&gt;(v)</code> と型先頭の <code>fmt::to&lt;int, "{}"&gt;(v)</code> の両方が有効。</td></tr>
      <tr><td>result_type / target</td><td><code>convertible_to</code> / スキャン可能</td><td>構築して返す結果型、またはインプレース書き込み先の既存オブジェクト。</td><td><code>async_to.h</code> により <code>mnp::async</code> 装飾オペランドにも対応。</td></tr>
      <tr><td>arguments...</td><td><code>Args&amp;&amp;...</code></td><td>コンパイル済み書式プログラムに渡す引数。</td><td>引数の数と印字可能性をコンパイル時に検査します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>result_type</code>（<code>fmt::to</code>/<code>printf_to</code>）または <code>void</code>（<code>fmt::inplace_to</code>）。<code>mnp::async</code> 時は <code>async::task&lt;...&gt;</code>。</div>
  <div class="throws"><strong>例外：</strong>スキャン・メモリ確保失敗時に送出。構文エラーはコンパイルエラーになります。</div>
</div>
</div>

<h3 id="api-fmt-concat"><code>fmt::concat_std</code>、<code>fmt::concat_fast_io</code>、および削除された配列版</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <basic_fixed_string format_literal, typename... Args>
[[nodiscard]] inline constexpr auto concat_std(Args &&...arguments);
// + wconcat_std, u8concat_std, u16concat_std, u32concat_std
// + concatf_std, wconcatf_std, u8concatf_std, u16concatf_std, u32concatf_std

template <basic_fixed_string format_literal, typename... Args>
[[nodiscard]] inline constexpr auto concat_fast_io(Args &&...arguments);
// + wconcat_fast_io, u8concat_fast_io, u16concat_fast_io, u32concat_fast_io
// + concatf_fast_io, wconcatf_fast_io, u8concatf_fast_io, u16concatf_fast_io, u32concatf_fast_io
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::fmt</code>。ソース：<a class="src" data-src="include/fast_io_format/concat_std.h" data-line="32">concat_std.h</a>（L32–134）および <a class="src" data-src="include/fast_io_format/concat_fast_io.h" data-line="44">concat_fast_io.h</a>（L44–144）。<code>fmt::concat_std("...", x)</code>・<code>fmt::concat_fast_io("...", x)</code>・<code>fmt::inplace_to("...", x)</code> のような実行時配列形式はすべて明示的に <code>= delete</code> されています。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>format_literal</td><td><code>basic_fixed_string</code>（NTTP）</td><td>文字幅に一致するコンパイル時書式テンプレート。</td><td>関数実引数としての書式配列渡しは <code>= delete</code>。</td></tr>
      <tr><td>arguments...</td><td><code>Args&amp;&amp;...</code></td><td>低下後の concat コンポーネントへ渡される値群。</td><td>実行時書式解析なしで IO concat エンジンが直接実体化します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>fmt::concat*_std</code> は <code>std::basic_string&lt;Char&gt;</code>、<code>fmt::concat*_fast_io</code> は <code>fast_io::basic_string&lt;Char&gt;</code>。</div>
  <div class="throws"><strong>例外：</strong>メモリ確保またはフォーマット時の例外。</div>
</div>
</div>

<h2 id="bounded-strlike">5. 内部仕組み：<code>strlike</code>・<code>bounded_to_scannable</code>・厳密サイジング</h2>
<ul>
  <li><strong><code>strlike&lt;Char, T&gt;</code></strong>（<a class="src" data-src="include/fast_io_core_impl/concepts/strlike.h" data-line="101">strlike.h</a>）：<code>strlike_construct_define</code> またはバッファカーソルフック（<code>strlike_begin</code>/<code>curr</code>/<code>end</code>/<code>set_curr</code>/<code>reserve</code>、および <code>std::string</code> 用の <code>runtime_buffer_strlike</code>）を定義することで任意の独自文字列クラスを <code>concat</code> 出力先にできます。</li>
  <li><strong><code>bounded_to_scannable&lt;Char, T, Max&gt;</code></strong>（<a class="src" data-src="include/fast_io_core_impl/concepts/to.h" data-line="63">concepts/to.h</a>）：全ソース断片が静的サイズ上界 &Sigma; <em>B<sub>i</sub></em> を証明できる場合、<code>to</code> は <code>to_scan_bounded_define</code> を通じてその上界をターゲットへ渡し、桁ごとの冗長なオーバーフロー判定を削減します。</li>
</ul>

<h2 id="examples">6. 検証済みコンパイル＆実行例</h2>
<p>リポジトリの例 <a class="src" data-src="examples/0023.to/to.cc" data-line="1">examples/0023.to/to.cc</a> および <a class="src" data-src="examples/0031.concat/concat.cc" data-line="1">examples/0031.concat/concat.cc</a> も参照してください。<code>g++ -std=c++26 -O2 -I include -pthread</code> による検証済みプログラム：</p>
<script type="text/x-code" data-lang="cpp" data-title="to_concat_verified.cc">
#include <cstdint>
#include <string>
#include <fast_io.h>
#include <fast_io_dsal/string.h>
#include <fast_io_format/format.h>

int main()
{
    namespace io = fast_io::io;
    namespace mnp = fast_io::mnp;
    namespace fmt = fast_io::fmt;

    // 1. io::to<T> と constexpr 評価（std::string は空白で停止することに注意）
    constexpr auto parsed = io::to<std::uint_least64_t>("   429", mnp::left(0, 4, '0'));
    auto s_token = io::to<std::string>("port=", 8080, " ok=", true); // 空白区切りトークン: "port=8080"
    auto w_to = io::wto<std::wstring>(L"w=", 123);
    auto u8_to = io::u8to<std::uint_least32_t>(u8"9876");

    // 2. io::inplace_to（既存オブジェクト再利用 + hex_get）
    int hex_i{};
    io::inplace_to(mnp::hex_get(hex_i), mnp::hex(0x2a)); // "2a" を生成し 16 進パース -> 42
    std::string target_s{"old"};
    io::inplace_to(target_s, "val=", 42);

    // 3. concat_std と concat_fast_io（各文字幅での完全連結）
    std::string c_std = fast_io::concat_std("port=", 8080, " hex=", mnp::hexupper(255u));
    fast_io::string c_fio = fast_io::concat_fast_io("dsal:", 3.5, " ", mnp::boolalpha(true));
    fast_io::u8string c_u8 = fast_io::u8concat_fast_io(u8"u8=", 2026);
    fast_io::basic_string<char> c_basic = fast_io::basic_concat_fast_io<char>("basic:", 99);

    // 4. fast_io::fmt::{to, inplace_to, concat_std, concat_fast_io}
    auto fmt_i = fmt::to<int, "{}0">(42);
    std::string fmt_in{"old"};
    fmt::inplace_to<"new:{}">(fmt_in, 77);
    auto fmt_cstd = fmt::concat_std<"fmt_std[{}, {:#x}]">("ok", 42);
    auto fmt_cfio = fmt::concat_fast_io<"fmt_fio[{:04d}]">(7);

    io::println("constexpr_to=", parsed);
    io::println("s_token=", s_token, " u8_to=", u8_to, " w_to_size=", w_to.size());
    io::println("hex_i=", hex_i, " target_s=", target_s);
    io::println("c_std=", c_std);
    io::println("c_fio=", c_fio);
    io::println("u8_len=", c_u8.size(), " c_basic=", c_basic);
    io::println("fmt_i=", fmt_i, " fmt_in=", fmt_in);
    io::println("fmt_cstd=", fmt_cstd);
    io::println("fmt_cfio=", fmt_cfio);
}
</script>
<script type="text/x-code" data-lang="text" data-title="実測出力">
constexpr_to=4290000
s_token=port=8080 u8_to=9876 w_to_size=5
hex_i=42 target_s=val=42
c_std=port=8080 hex=FF
c_fio=dsal:3.5 true
u8_len=7 c_basic=basic:99
fmt_i=420 fmt_in=new:77
fmt_cstd=fmt_std[ok, 0x2a]
fmt_cfio=fmt_fio[0007]
</script>
`
});
