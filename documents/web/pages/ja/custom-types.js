FIO.page('ja', 'custom-types', {
  title: '独自型・デバイスをコンセプトに適合させる',
  lead: 'ユーザー定義の値型やカスタム出力デバイスを、継承や仮想関数なしに ADL ベースの *_define カスタマイゼーションポイント（CPO）で fast_io へ統合する方法を解説します。',
  badges: [
    { kind: 'accent', text: 'ADL カスタマイズ' },
    { kind: 'info', text: '値・デバイス両ドメイン' },
    { kind: 'ok', text: 'コンパイル時検証' }
  ],
  html: String.raw`
<div class="callout note"><strong>ほとんどのアプリケーション開発者は fast_io を拡張する必要はありません。</strong>通常の出力・数値整形・文字列生成には <a href="#/quickstart">クイックスタート</a>、<a href="#/tut-format">書式マニピュレータ</a>、<a href="#/tut-strings">文字列と変換</a> をご利用ください。独自の型や I/O デバイスをゼロオーバーヘッド対応させたい場合のみこのページを参照します。</div>

<p><strong>実現したいこと：</strong><code>struct Point { int x, y; };</code> のような独自構造体を、基底クラスの継承なしに <code>fast_io::io::println(out, Point{3, 4})</code> や <code>io::rprint</code>・<code>fast_io::concat_std</code> で<strong>ヒープ確保ゼロ</strong>のまま出力可能にしたいケースを考えます：</p>
<script type="text/x-code" data-lang="cpp">
// 呼び出し側のコードは組み込み整数と完全に同じままです：
fast_io::io::println(out, Point{3, 4});
</script>
<p><code>fast_io</code> はコンパイル時の ADL 探索により、<code>Point</code> が定数上限予約（<code>print_reserve_define</code>）、ゼロコピー分散スライス、あるいは汎用 <code>print_define</code> のどれを提供するかを判定し、最速の階層を自動選択します。</p>

<h2 id="overview">1. 両ドメインにおける ADL 拡張ポイント</h2>
<p>CDP（Concept-Driven Instantiation Programming）では、ユーザー定義型が基底クラスを継承する必要はありません。<code>fast_io</code> は引数依存名前探索（ADL）によって、<code>fast_io::io_reserve_type&lt;CharT, T&gt;</code>（値・スキャン対象）または <code>output_stream_ref_define</code> / <code>input_stream_ref_define</code>（デバイス）でタグ付けされた自由関数を検出します。可能な限り上位のプロトコルを選択してください：</p>
<table>
  <thead><tr><th>プロトコルコンセプト</th><th>必要な自由関数</th><th>メモリ・システムコール特性</th><th>定義箇所</th></tr></thead>
  <tbody>
    <tr><td><code>reserve_printable&lt;CharT, T&gt;</code></td><td><code>print_reserve_size</code>（定数式）+ <code>print_reserve_define</code></td><td>ヒープ確保ゼロ、単一境界チェック後の直接ポインタ書込み</td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="511">operation.h</a></td></tr>
    <tr><td><code>dynamic_reserve_printable&lt;CharT, T&gt;</code></td><td><code>print_reserve_size(tag, val)</code> + <code>print_reserve_define</code></td><td>実行時サイズ上限の 1 回問合せ + 連続書込み</td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="552">operation.h</a></td></tr>
    <tr><td><code>scatter_printable&lt;CharT, T&gt;</code></td><td><code>print_scatter_define</code></td><td>ゼロコピー切片をそのまま <code>writev</code> ベクタ書込みへ渡す</td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="2278">operation.h</a></td></tr>
    <tr><td><code>printable&lt;CharT, T&gt;</code></td><td><code>print_define(tag, out, val)</code></td><td>任意長の再帰出力を行う汎用フォールバック</td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="1866">operation.h</a></td></tr>
    <tr><td><code>context_scannable&lt;CharT, T&gt;</code></td><td><code>scan_context_type</code> + <code>scan_context_define</code> + <code>scan_context_eof_define</code></td><td>バッファ再読込み境界を跨いで継続できる状態機械</td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="340">operation.h</a></td></tr>
    <tr><td><code>stream_output_device&lt;Dev&gt;</code></td><td><code>output_char_type</code> + <code>output_stream_ref_define</code> + <code>write_all_overflow_define</code>（任意で 3 ポインタ）</td><td>生のシンクへのゼロオーバーヘッドなポインタ収束</td><td><a class="src" data-src="include/fast_io_core_impl/operations/refs/output_stream.h" data-line="47">output_stream.h</a></td></tr>
  </tbody>
</table>

<h2 id="reserve-printable">2. 固定上限プロトコル <code>reserve_printable</code></h2>
<p>出力文字数にタイトなコンパイル時上限 <code>N &gt; 0</code>（整数・座標・UUID など）が存在する場合、<code>print_reserve_size</code> と <code>print_reserve_define</code> を実装すると、他の引数と合算して 1 回のバッファ上限確認だけで書き込まれます。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type>
inline constexpr std::size_t print_reserve_size(
    fast_io::io_reserve_type_t<char_type, MyType>) noexcept;

template <std::integral char_type>
inline constexpr char_type *print_reserve_define(
    fast_io::io_reserve_type_t<char_type, MyType>,
    char_type *iter, MyType const &val) noexcept;
</script>
<div class="api-body">
  <p>コンセプト要件は <a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="511">operation.h</a> に定義されています。<code>print_reserve_size</code> は <code>(0, PTRDIFF_MAX)</code> の範囲の定数式（<code>integral_constant</code>）として評価できる必要があります。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効な値</th><th>既定値 / 補足</th></tr></thead>
    <tbody>
      <tr><td>tag</td><td><code>io_reserve_type_t&lt;char_type, MyType&gt;</code></td><td>文字型と値型を運ぶ ADL タグ型。</td><td>実行時データを持たず解決のみに使用します。</td></tr>
      <tr><td>iter</td><td><code>char_type*</code></td><td><code>print_reserve_size(...)</code> 要素分以上の書き込み先ポインタ。</td><td><code>iter + print_reserve_size(...)</code> 以降への書き込み厳禁。</td></tr>
      <tr><td>val</td><td><code>MyType</code> / <code>MyType const&amp;</code></td><td><code>[iter, returned_end)</code> へ書式化する値オブジェクト。</td><td>実際の文字数は上限より少なくて構いません。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>print_reserve_size</code> はコンパイル時上限 <code>std::size_t</code>、<code>print_reserve_define</code> は終端次のポインタ <code>char_type*</code>。</div>
  <div class="throws"><strong>例外：</strong><code>noexcept</code> 指定により呼出元の非例外保証を維持することを推奨します。</div>
</div>
</div>

<h2 id="scatter-printable">3. ゼロコピー切片 <code>scatter_printable</code></h2>
<p>メモリ上に連続した文字列スライス（設定名・プロトコルヘッダ等）を保持する型では、一時領域へのコピーを省く <code>basic_io_scatter_t&lt;char_type&gt;</code> を返却できます。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type>
inline constexpr fast_io::basic_io_scatter_t<char_type> print_scatter_define(
    fast_io::io_reserve_type_t<char_type, MySlice>, MySlice val) noexcept;
</script>
<div class="api-body">
  <p><code>scatter_printable&lt;char_type, T&gt;</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="2266">operation.h</a>）。不変な借用スライスには <code>print_borrowed_scatter_source</code> の併用も可能です。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効な値</th><th>既定値 / 補足</th></tr></thead>
    <tbody>
      <tr><td>tag</td><td><code>io_reserve_type_t&lt;char_type, MySlice&gt;</code></td><td>文字幅とスライス型を識別するタグ。</td><td><code>std::same_as&lt;char_type, char&gt;</code> 等で制約可能です。</td></tr>
      <tr><td>val</td><td><code>MySlice</code></td><td>対象の <code>print</code> 完了まで有効な文字バッファを持つオブジェクト。</td><td>破棄済み一時オブジェクトのポインタ返却は厳禁です。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>basic_io_scatter_t&lt;char_type&gt;{base_ptr, element_count}</code>。</div>
  <div class="throws"><strong>例外：</strong>通常 <code>noexcept</code>。</div>
</div>
</div>

<h2 id="print-define">4. 汎用直接出力 <code>print_define</code></h2>
<p>事前サイズ上限を見積もれない動的構造（任意回数の繰り返しや木構造出力）向けには <code>print_define</code> を実装します。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type, typename Output>
inline constexpr void print_define(
    fast_io::io_reserve_type_t<char_type, MySeq>,
    Output &out, MySeq const &val);
</script>
<div class="api-body">
  <p>実出力先の検証コンセプト <code>direct_printable_to</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="1866">operation.h</a>）によりディスパッチされます。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効な値</th><th>既定値 / 補足</th></tr></thead>
    <tbody>
      <tr><td>tag</td><td><code>io_reserve_type_t&lt;char_type, MySeq&gt;</code></td><td>文字型・値型タグ。</td><td><code>MySeq</code> の名前空間で ADL 検索されます。</td></tr>
      <tr><td>out</td><td><code>Output&amp;</code></td><td>正規化された出力先参照。</td><td>内部で <code>io::print(out, ...)</code> を再帰呼出し可能です。</td></tr>
      <tr><td>val</td><td><code>MySeq const&amp;</code></td><td>順次出力する値。</td><td>reserve / scatter が適用できない場合に使用します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>void</code>。</div>
  <div class="throws"><strong>例外：</strong><code>out</code> への書き込み時に発生した I/O 例外をそのまま送出します。</div>
</div>
</div>

<h2 id="context-scannable">5. 再開可能スキャナ <code>context_scannable</code></h2>
<p><code>io::scan</code> ではトークンが読み込みバッファ境界を跨ぐことがあります。値型の小状態機械を定義すれば追加確保なしで再開できます。<code>io::scan</code> は左辺値を <code>fast_io::parameter&lt;MyTarget&amp;&gt;</code> へ正規化して渡す点に留意してください（あるいは <code>scan_alias_define</code> で軽量プロキシを返します）。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type>
inline constexpr auto scan_context_type(
    fast_io::io_reserve_type_t<char_type, fast_io::parameter<MyTarget &>>) noexcept;

template <std::integral char_type>
inline constexpr fast_io::parse_result<char_type const *> scan_context_define(
    fast_io::io_reserve_type_t<char_type, fast_io::parameter<MyTarget &>>,
    State &st, char_type const *first, char_type const *last,
    fast_io::parameter<MyTarget &> out) noexcept;

template <std::integral char_type>
inline constexpr fast_io::parse_code scan_context_eof_define(
    fast_io::io_reserve_type_t<char_type, fast_io::parameter<MyTarget &>>,
    State &st, fast_io::parameter<MyTarget &> out) noexcept;
</script>
<div class="api-body">
  <p><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="340">operation.h</a> および <a class="src" data-src="include/fast_io_core_impl/operations/scan_freestanding.h" data-line="2674">scan_freestanding.h</a> に準拠します。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効な値</th><th>既定値 / 補足</th></tr></thead>
    <tbody>
      <tr><td>st</td><td><code>State&amp;</code>（非参照・非配列のオブジェクト型）</td><td><code>scan_context_type</code> が <code>io_type&lt;State&gt;</code> として返す途中状態保持構造体。</td><td>各ターゲットの走査ごとに新しく生成されます。</td></tr>
      <tr><td>first, last</td><td><code>char_type const*</code></td><td>今回読み込まれた連続範囲 <code>[first, last)</code>。</td><td>戻り値イテレータは常に閉区間 <code>[first, last]</code> 内に収めてください。</td></tr>
      <tr><td>out</td><td><code>fast_io::parameter&lt;MyTarget&amp;&gt;</code></td><td>対象への参照ラッパー（<code>out.reference</code> で格納）。</td><td><code>parse_code::ok</code> 到達時にのみ書き込むのが安全です。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>io_type_t&lt;State&gt;</code>、<code>parse_result{next_ptr, parse_code}</code>（<code>ok</code>/<code>partial</code>/<code>invalid</code>）、<code>scan_context_eof_define</code> から終端 <code>parse_code</code>。</div>
  <div class="throws"><strong>例外：</strong>通常 <code>noexcept</code>。<code>ok</code> 以外の終端で <code>io::scan</code> が <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<h2 id="custom-device">6. 最小カスタム出力ストリームデバイス</h2>
<p>任意のコンテナやソケットに <code>fast_io::stream_output_device</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="449">region_io.h</a>）を満たさせるには、<code>output_char_type</code>・<code>output_stream_ref_define</code>・<code>write_all_overflow_define</code> を定義します（必要に応じ <code>obuffer_begin/curr/end/set_curr</code> も追加可能：<a class="src" data-src="tests/0002.printscan/context_printable_state.cc" data-line="19">context_printable_state.cc</a>）。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
struct string_sink
{
    using output_char_type = char;
    std::string *target;
};

inline constexpr string_sink output_stream_ref_define(string_sink s) noexcept { return s; }
inline void write_all_overflow_define(string_sink s, char const *first, char const *last);
</script>
<div class="api-body">
  <p><a class="src" data-src="include/fast_io_core_impl/operations/refs/output_stream.h" data-line="103">output_stream.h</a> で検証されます。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効な値</th><th>既定値 / 補足</th></tr></thead>
    <tbody>
      <tr><td>s</td><td><code>string_sink</code>（軽量ハンドル）</td><td><code>output_stream_ref_define</code> が返すデバイス参照。</td><td>ポインタ型と一致する <code>output_char_type</code> を定義してください。</td></tr>
      <tr><td>first, last</td><td><code>char const*</code></td><td>シンクへ完全に書き込むべき範囲 <code>[first, last)</code>。</td><td>失敗時はバイトを黙って捨てず <code>fast_io::error</code> を送出します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>output_stream_ref_define</code> は正規化ハンドル、<code>write_all_overflow_define</code> は <code>void</code>。</div>
  <div class="throws"><strong>例外：</strong>下位層の書き込みまたはメモリ確保失敗時に例外を送出します。</div>
</div>
</div>

<h2 id="compiled-example">7. 検証済み 5 プロトコル統合サンプル</h2>
<p>上記 5 プロトコルすべてを <code>static_assert</code> で検証し、<code>g++ -std=c++26 -O2 -I include -pthread</code> で実行した完全例です：</p>
<script type="text/x-code" data-lang="cpp" data-title="全 5 種カスタム型・デバイスプロトコルの検証 (C++26)">
#include <concepts>
#include <cstddef>
#include <string>
#include <string_view>
#include <fast_io.h>

namespace my
{
struct point2d { int x{}; int y{}; };

template <std::integral char_type>
inline constexpr std::size_t print_reserve_size(fast_io::io_reserve_type_t<char_type, point2d>) noexcept
{
    return 3 + 2 * fast_io::print_reserve_size(fast_io::io_reserve_type<char_type, int>);
}

template <std::integral char_type>
inline constexpr char_type *print_reserve_define(fast_io::io_reserve_type_t<char_type, point2d>,
                                                 char_type *iter, point2d p) noexcept
{
    *iter++ = '(';
    iter = fast_io::print_reserve_define(fast_io::io_reserve_type<char_type, int>, iter, p.x);
    *iter++ = ',';
    iter = fast_io::print_reserve_define(fast_io::io_reserve_type<char_type, int>, iter, p.y);
    *iter++ = ')';
    return iter;
}

struct tag_label { std::string_view text; };

template <std::integral char_type>
requires std::same_as<char_type, char>
inline constexpr fast_io::basic_io_scatter_t<char_type>
print_scatter_define(fast_io::io_reserve_type_t<char_type, tag_label>, tag_label lbl) noexcept
{
    return {lbl.text.data(), lbl.text.size()};
}

struct stars { std::size_t count{}; };

template <std::integral char_type, typename Output>
inline constexpr void print_define(fast_io::io_reserve_type_t<char_type, stars>, Output &out, stars s)
{
    for (std::size_t i{}; i != s.count; ++i)
        fast_io::io::print(out, fast_io::mnp::chvw('*'));
}

struct paren_int { int value{}; };
struct paren_int_ctx
{
    enum class phase { want_lparen, sign_or_digit, digits, done } st{phase::want_lparen};
    bool neg{};
    unsigned acc{};
    bool has_digit{};
};

template <std::integral char_type>
inline constexpr auto scan_context_type(
    fast_io::io_reserve_type_t<char_type, fast_io::parameter<paren_int &>>) noexcept
{
    return fast_io::io_type<paren_int_ctx>;
}

template <std::integral char_type>
inline constexpr fast_io::parse_result<char_type const *>
scan_context_define(fast_io::io_reserve_type_t<char_type, fast_io::parameter<paren_int &>>,
                    paren_int_ctx &ctx, char_type const *first, char_type const *last,
                    fast_io::parameter<paren_int &> out) noexcept
{
    for (auto it{first}; it != last; ++it)
    {
        char_type const ch{*it};
        switch (ctx.st)
        {
        case paren_int_ctx::phase::want_lparen:
            if (ch == '(') ctx.st = paren_int_ctx::phase::sign_or_digit;
            else return {it, fast_io::parse_code::invalid};
            break;
        case paren_int_ctx::phase::sign_or_digit:
            if (ch == '-') { ctx.neg = true; ctx.st = paren_int_ctx::phase::digits; }
            else if (ch >= '0' && ch <= '9') { ctx.acc = static_cast<unsigned>(ch - '0'); ctx.has_digit = true; ctx.st = paren_int_ctx::phase::digits; }
            else return {it, fast_io::parse_code::invalid};
            break;
        case paren_int_ctx::phase::digits:
            if (ch >= '0' && ch <= '9') { ctx.acc = ctx.acc * 10u + static_cast<unsigned>(ch - '0'); ctx.has_digit = true; }
            else if (ch == ')' && ctx.has_digit)
            {
                int const v = static_cast<int>(ctx.acc);
                out.reference.value = ctx.neg ? -v : v;
                ctx.st = paren_int_ctx::phase::done;
                return {it + 1, fast_io::parse_code::ok};
            }
            else return {it, fast_io::parse_code::invalid};
            break;
        case paren_int_ctx::phase::done:
            return {it, fast_io::parse_code::ok};
        }
    }
    return {last, fast_io::parse_code::partial};
}

template <std::integral char_type>
inline constexpr fast_io::parse_code
scan_context_eof_define(fast_io::io_reserve_type_t<char_type, fast_io::parameter<paren_int &>>,
                        paren_int_ctx &, fast_io::parameter<paren_int &>) noexcept
{
    return fast_io::parse_code::end_of_file;
}

struct string_sink
{
    using output_char_type = char;
    std::string *target;
};

inline constexpr string_sink output_stream_ref_define(string_sink s) noexcept { return s; }
inline void write_all_overflow_define(string_sink s, char const *first, char const *last)
{
    s.target->append(first, last);
}

static_assert(fast_io::reserve_printable<char, point2d>);
static_assert(fast_io::scatter_printable<char, tag_label>);
static_assert(fast_io::printable<char, stars>);
static_assert(fast_io::context_scannable<char, fast_io::parameter<paren_int &>>);
static_assert(fast_io::stream_output_device<string_sink>);
} // namespace my

int main()
{
    std::string out;
    my::string_sink sink{&out};
    fast_io::io::print(sink, my::tag_label{"PT="}, my::point2d{-7, 42}, " ", my::stars{3});

    std::string chunk1 = "(12", chunk2 = "34)";
    my::paren_int pi{};
    my::paren_int_ctx ctx{};
    fast_io::parameter<my::paren_int &> ref{pi};
    auto r1 = scan_context_define(fast_io::io_reserve_type<char, fast_io::parameter<my::paren_int &>>,
                                  ctx, chunk1.data(), chunk1.data() + chunk1.size(), ref);
    auto r2 = scan_context_define(fast_io::io_reserve_type<char, fast_io::parameter<my::paren_int &>>,
                                  ctx, chunk2.data(), chunk2.data() + chunk2.size(), ref);

    std::string_view sv{"(-987)"};
    fast_io::ibuffer_view ibv{sv};
    my::paren_int pi2{};
    fast_io::io::scan(ibv, pi2);

    fast_io::io::println("sink=", out,
                         " r1=", static_cast<unsigned>(r1.code),
                         " r2=", static_cast<unsigned>(r2.code),
                         " pi=", pi.value,
                         " scan_pi2=", pi2.value);
}
</script>
<script type="text/x-code" data-lang="sh" data-title="実測出力 (g++ 15.2 -std=c++26 -O2)">
sink=PT=(-7,42) *** r1=2 r2=0 pi=1234 scan_pi2=-987
</script>
`
});
