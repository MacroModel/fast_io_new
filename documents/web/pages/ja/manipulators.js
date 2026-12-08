FIO.page('ja', 'manipulators', {
  title: 'マニピュレータ代数 (fast_io::mnp)',
  lead: 'fast_io::manipulators（別名 fast_io::mnp）に含まれるステートレス書式ラッパ、スキャンプロキシ、範囲・コード変換ビュー、意味結合子、および実行指示子の体系的リファレンスです。',
  badges: [
    { kind: 'accent', text: 'ステートレス値代数' },
    { kind: 'info', text: 'ストリーム状態非保持' },
    { kind: 'ok', text: 'ヘッダ完全準拠' }
  ],
  html: String.raw`
<div class="callout note"><strong>実践的な書式レシピだけお探しですか？</strong>まずはユーザーガイドの <a href="#/tut-format">書式指定とマニピュレータ</a> をご覧ください。本ページは内部型代数と代理ラッパの完全リファレンスです。</div>

<p><strong>従来ストリームの落とし穴：</strong><code>std::cout &lt;&lt; std::hex &lt;&lt; x;</code> はストリーム内部の状態フラグを書き換えてしまうため、無関係な後続の整数出力まで意図せず 16 進数になってしまいます。<code>fast_io</code> のマニピュレータはラップした単一の引数にのみ作用します：</p>
<script type="text/x-code" data-lang="cpp">
// x だけが 0X 付き大文字 16 進数になり、直後の y は 10 進数のまま保たれます：
fast_io::io::println("hex=", fast_io::mnp::hex0xupper(255u), " dec=", 42);
// 出力: hex=0XFF dec=42
</script>
<p>各 <code>fast_io::mnp</code> ラッパは実行時状態ではなくコンパイル時の型（<code>scalar_manip_t</code>）にフラグを符号化し、分岐なしで直接フォーマッタへディスパッチします。</p>

<h2 id="overview">1. なぜ持続フラグではなく純粋値ラッパなのか</h2>
<p><code>std::ios_base::fmtflags</code> のように呼び出し間で隠し状態を変更し続けスレッドセーフ性を損なう設計と異なり、<code>fast_io::manipulators</code>（略称 <code>fast_io::mnp</code>、公開定義：<a class="src" data-src="share/fast_io/fast_io_inc/core.inc" data-line="252">core.inc</a>）の各マニピュレータは単一引数式にのみ作用する軽量な純粋値ラッパです。<code>mnp::hex(x)</code> を渡しても直後の整数書式は一切変わりません。</p>

<h2 id="numeric">2. 基数・浮動小数点数・可変長整数コーデック</h2>
<p>基数や浮動小数点フォーマットはコンパイル時 <code>scalar_flags</code> を <code>scalar_manip_t&lt;Flags, Value&gt;</code> にエンコードし、実行時分岐なしで高速な数字生成テーブルへディスパッチされます（<a class="src" data-src="include/fast_io_core_impl/integers/impl.h" data-line="1659">integers/impl.h</a>）。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::size_t bs, bool uppercase = false, bool showbase = false, scalar_type T>
inline constexpr auto mnp::base(T t) noexcept;

// 基数エイリアス: dec(t), bin(t), bin0b(t), oct(t), oct0(t), oct0o(t),
//                 hex(t), hexupper(t), hex0x(t), hex0xupper(t)
// 真偽値・浮動小数点: boolalpha<upper = false>(b), decimal(f), general(f[, prec]),
//                     fixed(f[, prec]), scientific(f[, prec]), hexfloat(f[, prec]), hexfloat0x(f[, prec])
</script>
<div class="api-body">
  <p>コンマ表記（<code>comma_decimal</code>、<code>comma_fixed</code> 等）および LEB128 コーデック（<code>leb128_put</code>、<code>leb128_get</code>）も同じ機構に従います。スキャン側は <code>dec_get</code>、<code>hex_get</code>、<code>hex0x_get</code>、<code>oct_get</code>、<code>oct0_get</code>、<code>oct0o_get</code>、<code>bin_get</code>、<code>bin0b_get</code>、<code>base_get&lt;B&gt;</code>（<a class="src" data-src="include/fast_io_core_impl/integers/sto/sto_contiguous.h" data-line="6066">sto_contiguous.h</a>）、<code>hexfloat_get</code> / <code>hexfloat0x_get</code> を備えます。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効な値</th><th>既定値 / 補足</th></tr></thead>
    <tbody>
      <tr><td>bs</td><td><code>std::size_t</code></td><td><code>mnp::base&lt;bs&gt;</code>・<code>base_get&lt;bs&gt;</code> の基数 <code>[2, 36]</code>。</td><td>コンパイル時検査。数字には <code>0-9a-z</code> / <code>A-Z</code> を使用。</td></tr>
      <tr><td>uppercase</td><td><code>bool</code></td><td>大文字の英字（<code>A-F</code>、<code>0X</code>、<code>TRUE</code>/<code>FALSE</code>）出力を指定。</td><td>既定値 <code>false</code>。</td></tr>
      <tr><td>showbase</td><td><code>bool</code></td><td>接頭辞（<code>0x</code>、<code>0b</code>、<code>0o</code>、<code>0</code>）を付与。</td><td><code>false</code>（<code>hex0x</code>/<code>bin0b</code> 等で有効）。</td></tr>
      <tr><td>t / f / b</td><td>スカラー値 / 左辺値参照</td><td>出力時は値渡し、<code>*_get</code> スキャン時は可変左辺値参照 <code>Scalar&amp;</code> を束縛。</td><td>出力時ヒープ確保なし。</td></tr>
      <tr><td>prec</td><td><code>std::size_t</code></td><td><code>fixed</code> / <code>scientific</code> / <code>general</code> / <code>hexfloat</code> の桁数精度。</td><td>省略時は最短往復表現（Ryu 等）を出力。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>scalar_manip_t&lt;Flags, T&gt;</code>（<code>reserve_printable</code> / <code>context_scannable</code> 適合）。</div>
  <div class="throws"><strong>例外：</strong><code>noexcept</code>。</div>
</div>
</div>

<h2 id="width">3. フィールド幅・パディング・整列</h2>
<p>幅マニピュレータ（<a class="src" data-src="include/fast_io_core_impl/manipulators/width.h" data-line="147">width.h</a>）は <code>n</code> コード単位未満の値を指定文字で埋め、<code>n</code> を超える値も切り捨てずに全出力します。配置列挙型 <code>scalar_placement</code> は <code>left</code>・<code>middle</code>・<code>right</code>・<code>internal</code>・<code>none</code> を持ちます。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T>
inline constexpr auto mnp::left(T &&t, std::size_t n);
template <typename T, std::integral char_type>
inline constexpr auto mnp::left(T &&t, std::size_t n, char_type ch);
// 同等のオーバーロード: middle(...), right(...), internal(...), width(scalar_placement, t, n[, ch])
</script>
<div class="api-body">
  <p><code>middle</code> は左に <code>floor(padding/2)</code>、残りを右に配置し、<code>internal</code> は符号・基数プレフィックスと数値本体の間に埋めます。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効な値</th><th>既定値 / 補足</th></tr></thead>
    <tbody>
      <tr><td>placement</td><td><code>mnp::scalar_placement</code></td><td>実行時整列切替を行う汎用 <code>mnp::width</code> 用列挙値。</td><td><code>none</code> でパディング抑止。</td></tr>
      <tr><td>t</td><td><code>T&amp;&amp;</code>（<code>width_storable</code>）</td><td><code>width_store</code> で正規化保持される出力対象。</td><td><code>mnp::right(mnp::hex(v), 8, '0')</code> のように入れ子可能。</td></tr>
      <tr><td>n</td><td><code>std::size_t</code></td><td>最小出力幅（コード単位数）。超過しても切り詰めません。</td><td>必須引数。</td></tr>
      <tr><td>ch</td><td><code>char_type</code></td><td>出力文字型と一致する埋め草文字。</td><td>既定値は空白 <code>' '</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>width_t&lt;Placement, Storage&gt;</code> / <code>width_runtime_t</code> / <code>width_runtime_ch_t</code>。</div>
  <div class="throws"><strong>例外：</strong>内包値 <code>t</code> の格納例外性に一致する条件付き <code>noexcept</code>。</div>
</div>
</div>

<h2 id="views">4. 曖昧性排除ビュー（文字・ポインタ・文字列・範囲）</h2>
<p>意図せずアドレスや文字コード数値を混同する事故を防ぐため、素の <code>char const*</code> や文字型整数をそのまま渡すと <code>static_assert</code> でコンパイルエラーになります（<a class="src" data-src="include/fast_io_core_impl/io_print_source.h" data-line="81">io_print_source.h</a>）。必ず明示的ビューを使用してください：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T> inline constexpr chvw_t<T> mnp::chvw(T ch) noexcept;
template <std::integral char_type>
inline constexpr basic_os_str<char_type> mnp::os_c_str(char_type const *cstr) noexcept;
template <std::integral char_type>
inline constexpr auto mnp::os_c_str_with_known_size(char_type const *cstr, std::size_t n) noexcept;
template <typename scalar_type> inline constexpr auto mnp::pointervw(scalar_type p) noexcept;
template <typename rg, typename Sep> inline constexpr auto mnp::rgvw(rg &&r, Sep &&sep);
</script>
<div class="api-body">
  <p>関連ヘルパ（<a class="src" data-src="include/fast_io_core_impl/integers/pointer.h" data-line="109">pointer.h</a>、<a class="src" data-src="include/fast_io_core_impl/range_view.h" data-line="1343">range_view.h</a>、<a class="src" data-src="include/fast_io_core_impl/integers/impl.h" data-line="1815">integers/impl.h</a>）：<code>os_c_str_or_nullptr</code>、<code>os_c_str_null_terminated</code>、<code>os_c_str_carr</code>、<code>strvw</code>、<code>addrvw</code>、<code>handlevw</code>、<code>fieldptrvw</code>、<code>methodvw</code>、<code>bitfieldvw</code>、<code>cur_src_loc</code>、<code>line_get</code>。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効な値</th><th>既定値 / 補足</th></tr></thead>
    <tbody>
      <tr><td>ch</td><td>文字型コード単位</td><td>整数値ではなく明確に文字テキストとして印字します。</td><td>ゼロコスト値渡し。</td></tr>
      <tr><td>cstr / n</td><td><code>char_type const*</code>, <code>std::size_t</code></td><td><code>os_c_str</code> は非ヌル NUL 終端 C 文字列専用（<code>nullptr</code> は <code>= delete</code>、NULL 許容時は <code>os_c_str_or_nullptr</code>）。<code>os_c_str_with_known_size</code> は最大長 <code>n</code> を上限とします。</td><td>境界安全性とゼロコピーを両立。</td></tr>
      <tr><td>p</td><td>ポインタ / OS ハンドル</td><td><code>pointervw</code> / <code>addrvw</code> により環境幅の 16 進アドレスとして出力します。</td><td>裸のポインタは直接印字不可です。</td></tr>
      <tr><td>r, sep</td><td><code>std::ranges::input_range</code>, 区切り</td><td>中間文字列を生成せず要素を <code>sep</code> 区切りで出力します。</td><td>要素側に他のマニピュレータも指定できます。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>scatter / reserve 経路へ直接接続される軽量ビュー。</div>
  <div class="throws"><strong>例外：</strong>ビュー構築は原則 <code>noexcept</code>（<code>rgvw</code> はイテレータ等に依存）。</div>
</div>
</div>

<h2 id="combinators">5. 条件分岐・パック意味結合子</h2>
<p>実行時の真偽値によって出力やスキャン先を切り替える際、<code>cond</code>・<code>scan_pack</code>・<code>scan_cond</code> を使うことで呼び出し箇所ごとのテンプレートインスタンス爆発を防止します（<a class="src" data-src="include/fast_io_core_impl/manipulators/cond.h" data-line="192">cond.h</a>、<a class="src" data-src="include/fast_io_core_impl/manipulators/pack.h" data-line="311">pack.h</a>）。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T1, typename T2>
inline constexpr auto mnp::cond(bool pred, T1 &&t1, T2 &&t2) noexcept(...);
template <typename T1>
inline constexpr auto mnp::cond(bool pred, T1 &&t1) noexcept(...);

template <typename... Args>
inline constexpr auto mnp::scan_pack(Args &&...args) noexcept(...);
template <typename T1, typename T2>
inline constexpr auto mnp::scan_cond(bool pred, T1 &&t1, T2 &&t2) noexcept(...);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効な値</th><th>既定値 / 補足</th></tr></thead>
    <tbody>
      <tr><td>pred</td><td><code>bool</code></td><td>実行時分岐条件（<code>pred ? t1 : t2</code>、1 引数時は false 側が <code>io_null</code>）。</td><td>両分岐を単一の型バリアントとして保持します。</td></tr>
      <tr><td>t1, t2</td><td><code>cond_alias_storable</code> / <code>scan_pack_alias_storable</code></td><td>条件に応じて選択される印字源またはスキャン先参照。</td><td><code>io_null</code> との組合せでは <code>[[no_unique_address]]</code> が効きます。</td></tr>
      <tr><td>args...</td><td><code>scan_pack_alias_storable...</code></td><td>クライスリ連鎖で先頭エラー発生時に即時停止する連続スキャン目標群。</td><td>ネストや <code>scan_cond</code> も許容します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>condition&lt;...&gt;</code>、<code>scan_condition&lt;...&gt;</code>、または <code>scan_pack_t&lt;...&gt;</code>。</div>
  <div class="throws"><strong>例外：</strong>各部分式の正規化が無例外なら <code>noexcept</code>。</div>
</div>
</div>

<h2 id="codecvt">6. コード単位変換ビュー (<code>code_cvt</code>)</h2>
<p><code>print</code>・<code>concat_std</code>・<code>to</code> 実行中に中間バッファを確保せず UTF-8 / UTF-16 / UTF-32 / UTF-EBCDIC / GB18030 / 実行文字集合間をオンザフライ変換します（<a class="src" data-src="include/fast_io_core_impl/codecvt/general.h" data-line="671">general.h</a>）。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <encoding_scheme src_scheme = encoding_scheme::execution_charset,
          encoding_scheme dst_scheme = encoding_scheme::execution_charset,
          typename T>
inline constexpr auto mnp::code_cvt(T const &t) noexcept;

template <encoding_scheme src_scheme = encoding_scheme::execution_charset,
          encoding_scheme dst_scheme = encoding_scheme::execution_charset,
          std::integral char_type>
inline constexpr auto mnp::code_cvt_os_c_str(char_type const *cstr) noexcept;
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効な値</th><th>既定値 / 補足</th></tr></thead>
    <tbody>
      <tr><td>src_scheme, dst_scheme</td><td><code>fast_io::encoding_scheme</code></td><td><code>execution_charset</code>, <code>utf_le</code>, <code>utf_be</code>, <code>utf</code>, <code>utf_ebcdic</code>, <code>gb18030</code>。</td><td>既定値は両者とも文字幅から自動判別される <code>execution_charset</code>。</td></tr>
      <tr><td>t / cstr</td><td><code>T const&amp;</code> / <code>char_type const*</code></td><td>出力先の文字型へ変換出力される入力シーケンス。</td><td>不正列は置換文字 U+FFFD へ安全にフォールバックします。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>遅延変換アダプタラッパ。</div>
  <div class="throws"><strong>例外：</strong>ビュー構築自体は <code>noexcept</code>。</div>
</div>
</div>

<h2 id="indicators-link">7. <code>fast_io::mnp</code> 内の 3 大実行指示子</h2>
<p>書式操作に加え、Phase 1 で詳述した 3 つの直交実行指示子も <code>fast_io::mnp</code> に属します：非同期時間軸（<code>mnp::async</code> &rarr; <a href="#/sync-async">同期と非同期</a>）、並列スレッドヒントと記述子（<code>mnp::parallel</code>・<code>parallel_static</code>・<code>parallel_affinity</code>・<code>parallel_numa</code>・<code>parallel_streaming</code>・<code>parallel_grained</code>・<code>parallel_range</code> 等 &rarr; <a href="#/parallel">並列機構</a> / <a href="#/parallel-algorithms">並列アルゴリズム</a>）、トランザクション保証（<code>mnp::tx::{atomic_record, torn_safe, durable, dsync, fsync, fullfsync, persist}</code> &rarr; <a href="#/transactional">トランザクション I/O</a> / <a href="#/composition">指示子の合成</a>）。</p>

<h2 id="compiled-example">8. 検証済み 15+ マニピュレータ実働サンプル</h2>
<p>HEAD <code>8eb2fcdc</code> 上で <code>g++ -std=c++26 -O2 -I include -pthread</code> にてコンパイル・実行確認済みです：</p>
<script type="text/x-code" data-lang="cpp" data-title="15 種以上のマニピュレータ実演 (C++26)">
#include <array>
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

int main()
{
    int x{42};
    double pi{3.14159265};
    std::array<int, 3> arr{10, 20, 30};
    char const *raw_ptr = "fast_io";

    auto line1 = fast_io::concat_std(
        "dec=", mnp::dec(x), " hex=", mnp::hex(x),
        " HEX0X=", mnp::hex0xupper(x), " bin=", mnp::bin0b(x),
        " b36=", mnp::base<36>(1295), " flag=", mnp::boolalpha(true));

    auto line2 = fast_io::concat_std(
        "ch=", mnp::chvw('Z'), " cstr=", mnp::os_c_str(raw_ptr),
        " known=", mnp::os_c_str_with_known_size(raw_ptr, 4),
        " strvw=", mnp::strvw(std::string_view{"view"}),
        " fix=", mnp::fixed(pi, 3), " sci=", mnp::scientific(pi, 2),
        " hflt=", mnp::hexfloat0x(0.5));

    auto line3 = fast_io::concat_std(
        "left=[", mnp::left(42, 5, '.'), "]",
        " mid=[", mnp::middle(42, 5, '_'), "]",
        " right=[", mnp::right(42, 5, '0'), "]",
        " cond=", mnp::cond(false, "NO", "YES"),
        " arr=", mnp::rgvw(arr, ", "));

    auto u8_text = fast_io::u8concat_std(mnp::code_cvt(std::string_view{"UTF"}));

    int a{}, b{}, opt{99};
    unsigned h{};
    std::uint_least32_t b5{};
    std::string_view in_sv{"10 ff 244 -7"};
    fast_io::ibuffer_view ibv{in_sv};
    io::scan(ibv, mnp::scan_pack(a, mnp::hex_get(h), mnp::base_get<5>(b5), mnp::scan_cond(true, b, opt)));

    io::println(line1);
    io::println(line2);
    io::println(line3);
    io::println("code_cvt_bytes=", u8_text.size(), " scan=", a, ",", h, ",", b5, ",", b);
}
</script>
<script type="text/x-code" data-lang="sh" data-title="実測出力 (g++ 15.2 -std=c++26 -O2)">
dec=42 hex=2a HEX0X=0X2A bin=0b101010 b36=zz flag=true
ch=Z cstr=fast_io known=fast strvw=view fix=3.142 sci=3.14e+00 hflt=0x1p-1
left=[42...] mid=[_42__] right=[00042] cond=YES arr=10, 20, 30
code_cvt_bytes=3 scan=10,255,74,-7
</script>
`
});
