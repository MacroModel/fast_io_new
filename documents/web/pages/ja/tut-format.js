FIO.page('ja', 'tut-format', {
  title: '書式修飾子 (mnp::*)',
  lead: '状態を持たない fast_io::mnp 修飾子を使って、任意の基数変換、浮動小数点の表記と末尾ゼロ保持、列揃え・パディング、C 文字列・1 文字・ポインタ・範囲・条件分岐を安全に出力します。',
  badges: [
    { text: '状態フラグ不要', kind: 'ok' },
    { text: 'プレイグラウンド付き', kind: 'info' }
  ],
  html: String.raw`
<h2 id="why-stateless">1. 引数単位の書式指定（永続フラグなし）</h2>
<p><code>fast_io</code> は隠れたストリーム状態フラグを書き換えません。<code>fast_io::mnp</code> の修飾子はすべて、ラップした 1 つの引数だけに効きます。<code>mnp::hex(42)</code> の直後に <code>10</code> を出力すれば、<code>2a</code> と 10 進数の <code>10</code> が出るため、関数間でもスレッド間でも安全です。</p>

<h2 id="integer-bases">2. 整数の基数変換と真偽値</h2>
<p>整数を任意の基数ヘルパーで包む（必要に応じて <code>0x</code>/<code>0b</code>/<code>0o</code> 接頭辞や大文字を付与する）か、<code>bool</code> を <code>mnp::boolalpha</code> で包んで <code>1</code>/<code>0</code> の代わりに <code>true</code>/<code>false</code> を出力します。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 主な基数ヘルパー（base/hex/dec/oct/bin は任意テンプレート引数 <bool shbase = false, bool full = false> 対応）：
auto mnp::dec(t);           // 10進
auto mnp::hex(t);           // 小文字16進（例: 2a）
auto mnp::hexupper(t);      // 大文字16進（例: 2A）
auto mnp::hex0x(t);         // 0x2a
auto mnp::hex0xupper(t);    // 0X2A
auto mnp::oct(t);           // 8進（52）; oct0(t) -> 052; oct0o(t) -> 0o52
auto mnp::bin(t);           // 2進（101010）; bin0b(t) -> 0b101010

template <std::size_t bs, bool shbase = false, bool full = false, bool oct_c2y = false, typename Scalar>
auto mnp::base(Scalar t) noexcept;       // 2..36進の小文字表記

template <std::size_t bs, bool shbase = false, bool full = false, bool oct_c2y = false, typename Scalar>
auto mnp::baseupper(Scalar t) noexcept;  // 2..36進の大文字表記

template <bool upper = false>
auto mnp::boolalpha(bool b) noexcept;    // "true"/"false"、upper=true で "TRUE"/"FALSE"
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / 指定値</th><th>意味</th><th>既定動作・補足</th></tr></thead>
    <tbody>
      <tr><td><code>bs</code></td><td><code>std::size_t</code></td><td>出力基数（<code>2..36</code>）。</td><td><code>base</code> / <code>baseupper</code> で必須、コンパイル時に検証されます。</td></tr>
      <tr><td><code>shbase</code></td><td><code>bool</code></td><td>基数接頭辞（<code>0x</code>・<code>0b</code>・<code>0</code>/<code>0o</code>、その他は <code>0[bs]</code>）を先頭に付けます。</td><td>既定は <code>false</code>。<code>hex0x</code>・<code>bin0b</code>・<code>oct0o</code> では <code>true</code>。</td></tr>
      <tr><td><code>full</code></td><td><code>bool</code></td><td>整数型のビット幅に対応する全桁を先頭ゼロ埋めします。</td><td>既定は <code>false</code>。</td></tr>
      <tr><td><code>oct_c2y</code></td><td><code>bool</code></td><td><code>shbase</code> 有効時にモダンな <code>0o</code> 8進接頭辞を使います。</td><td>既定は <code>false</code>（<code>oct0o</code> では常に <code>true</code>）。</td></tr>
      <tr><td><code>upper</code></td><td><code>bool</code></td><td><code>boolalpha&lt;true&gt;</code> で大文字の <code>TRUE</code>/<code>FALSE</code> を出力します。</td><td>既定は <code>false</code>。</td></tr>
      <tr><td><code>t</code> / <code>b</code></td><td>整数 / <code>bool</code></td><td>書式化するスカラー値。</td><td>値渡しされ、前後の引数には一切影響しません。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>軽量な書式ラッパー。<code>io::print</code>・<code>io::println</code>・<code>concat_std</code>・<code>io::to</code> へそのまま渡せます。</div>
  <div class="throws"><strong>例外：</strong><code>noexcept</code>。</div>
</div>
</div>

<h2 id="floating-point">3. 浮動小数点数の表記と精度指定</h2>
<p><code>double</code> をそのまま渡すと最短の正確な往復 10 進表記を出力します。表記法や桁数を指定したい場合は <code>fixed</code>、<code>scientific</code>、<code>general</code>、<code>decimal</code>、<code>hexfloat</code> / <code>hexfloat0x</code>（および小数点をカンマにする <code>comma_*</code> 版）を使います。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 最短往復表記（1 引数）または明示的な精度指定（2 引数）：
auto mnp::general(f);     auto mnp::general(f, prec);
auto mnp::decimal(f);     auto mnp::decimal(f, prec);
auto mnp::fixed(f);       auto mnp::fixed(f, prec);
auto mnp::scientific(f);  auto mnp::scientific(f, prec);
auto mnp::hexfloat(f);    auto mnp::hexfloat(f, prec);
auto mnp::hexfloat0x(f);  auto mnp::hexfloat0x(f, prec);

// fixed モードで末尾のゼロを削らずに残す場合：
// mnp::fixed<mnp::floating_precision::fractional_preserve_trailing_zero>(f, prec)
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / 指定値</th><th>意味</th><th>既定動作・補足</th></tr></thead>
    <tbody>
      <tr><td><code>f</code></td><td><code>float</code>、<code>double</code>、<code>long double</code> 等</td><td>書式化する浮動小数点数。</td><td>必須引数です。</td></tr>
      <tr><td><code>prec</code></td><td><code>std::size_t</code></td><td>小数点以下の桁数（<code>fixed</code>/<code>scientific</code>）または有効桁数（<code>general</code>/<code>decimal</code>/<code>hexfloat</code>）。</td><td>省略時は最短の完全往復表現になります。</td></tr>
      <tr><td><code>precision_mode</code>（テンプレート）</td><td><code>mnp::floating_precision</code></td><td>不要な末尾ゼロを削るか残すか（<code>fractional_preserve_trailing_zero</code>）を指定します。</td><td>既定の <code>fixed(1.0, 2)</code> は末尾ゼロを削って <code>1</code> を出力するため、<code>1.00</code> が必要な場合は保持モードを指定します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>浮動小数点書式ラッパー。<code>comma_fixed</code>・<code>comma_scientific</code>・<code>comma_general</code>・<code>comma_decimal</code>・<code>comma_hexfloat</code> も同じ使い方ができます。</div>
  <div class="throws"><strong>例外：</strong><code>noexcept</code>。</div>
</div>
</div>

<div class="callout warn">
  <p class="callout-title">mnp::fixed(x, n) は既定で末尾のゼロを省略します</p>
  <p>既定の <code>mnp::fixed(1.0, 2)</code> は小数点以下 2 桁で丸めた後、不要な末尾ゼロを取り除いて <code>1</code> を出力します。帳票や表組で必ず <code>1.00</code> と出力したいときは <code>mnp::fixed&lt;mnp::floating_precision::fractional_preserve_trailing_zero&gt;(1.0, 2)</code>（または <code>fmt::print&lt;"{:.2f}"&gt;(1.0)</code>）を使ってください。</p>
</div>

<h2 id="width-align">4. 出力幅・文字揃え・埋め文字</h2>
<p>出力が最低 <code>n</code> コード単位になるようパディングし、<code>n</code> を超える長い値も切り捨てずにそのまま出力します。基数や小数の修飾子を整列ヘルパーの中に入れ子にできます。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto mnp::left(t, std::size_t n);
auto mnp::left(t, std::size_t n, Char fill_ch);
// 同様に利用可能：right(...), middle(...), internal(...)

auto mnp::width(mnp::scalar_placement placement, t, std::size_t n);
auto mnp::width(mnp::scalar_placement placement, t, std::size_t n, Char fill_ch);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / 指定値</th><th>意味</th><th>既定動作・補足</th></tr></thead>
    <tbody>
      <tr><td><code>placement</code></td><td><code>mnp::scalar_placement</code></td><td>実行時の揃え方：<code>left</code>、<code>middle</code>、<code>right</code>、<code>internal</code>、<code>none</code>。</td><td>汎用の <code>mnp::width(...)</code> でのみ指定します。</td></tr>
      <tr><td><code>t</code></td><td>出力可能な値または <code>mnp::*</code></td><td>整列する値または内側修飾子（例：<code>mnp::right(mnp::hex(v), 8, '0')</code>）。</td><td>整形後が <code>n</code> を超えても切り詰められません。</td></tr>
      <tr><td><code>n</code></td><td><code>std::size_t</code></td><td>コード単位ベースの最小フィールド幅。</td><td><code>middle</code> は左に <code>floor(pad / 2)</code> 個・残りを右に配置し、<code>internal</code> は符号の後ろに埋めます。</td></tr>
      <tr><td><code>fill_ch</code></td><td>ストリームに合う文字</td><td>幅 <code>n</code> に満たない部分を埋める文字。</td><td>既定は ASCII 空白 <code>' '</code> です。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>幅指定・整列付きの書式ラッパー。</div>
  <div class="throws"><strong>例外：</strong>内側の値 <code>t</code> の保持に応じて条件付き <code>noexcept</code> になります。</div>
</div>
</div>

<h2 id="text-ptr-views">5. 文字・C 文字列・範囲・ポインタ・条件分岐</h2>
<p><code>char const*</code> をアドレスとして出力するつもりだったのに文字列と誤認したり、<code>'A'</code> を <code>65</code> と出したりする事故を防ぐため、<code>fast_io</code> では明示的なビュー関数を用意しています。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto mnp::chvw(Char ch) noexcept;                                     // 1 文字のテキスト ('A')
auto mnp::os_c_str(Char const *cstr) noexcept;                        // 非 null な C 文字列
auto mnp::os_c_str(Char const *cstr, std::size_t max_n) noexcept;     // 最大長付きの C 文字列
auto mnp::os_c_str_or_nullptr(Char const *cstr) noexcept;             // null なら何も出力しない
auto mnp::strvw(Range &&r) noexcept;                                  // 連続範囲・文字列ビュー
auto mnp::pointervw(Ptr p) noexcept;                                  // 16 進ポインタアドレス
auto mnp::addrvw(Integral addr) noexcept;                             // 全幅 16 進アドレス
auto mnp::rgvw(InputRange &&r, Sep &&sep);                            // 要素を sep で連結出力
auto mnp::cond(bool pred, T1 &&if_true, T2 &&if_false);               // 実行時条件で切替
auto mnp::cond(bool pred, T1 &&if_true);                              // false なら何も出さない
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>ch</code></td><td>文字値</td><td>数値ではなく文字そのものとして出力します。</td><td>生の <code>char</code> を直接渡すと曖昧性防止のためコンパイルエラーになります。</td></tr>
      <tr><td><code>cstr, max_n</code></td><td><code>Char const*</code>, <code>std::size_t</code></td><td>NUL 終端文字列ポインタと任意の最大長 <code>max_n</code>。</td><td><code>os_c_str(nullptr)</code> はコンパイル不可。null 許容なら <code>os_c_str_or_nullptr</code> を使います。</td></tr>
      <tr><td><code>p / addr</code></td><td>ポインタ / 整数</td><td>逆参照せずに全幅 16 進アドレス（<code>0x0000...</code>）を出力します。</td><td>生ポインタは <code>pointervw</code> か <code>os_c_str</code> で包まない限りコンパイルできません。</td></tr>
      <tr><td><code>r, sep</code></td><td>範囲、区切り文字</td><td>配列・<code>vector</code>・<code>set</code> などの各要素を <code>sep</code> 区切りで出力します。</td><td>中間文字列を確保せず直接出力します。</td></tr>
      <tr><td><code>pred, if_true, if_false</code></td><td><code>bool</code>、出力分岐</td><td>1 回の <code>print</code> 内で実行時条件により出し分けます。</td><td>引用符やエスケープ付きデバッグ表記が必要な場合は <code>&lt;fast_io_format/format.h&gt;</code> の <code>fmt::print&lt;"{:?}"&gt;(s)</code> を使います。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>非所有ビューまたは条件ラッパーオブジェクト。</div>
  <div class="throws"><strong>例外：</strong>ビュー生成は <code>noexcept</code>（<code>rgvw</code> の反復や <code>cond</code> 分岐の評価で例外が出る場合はそのまま伝播します）。</div>
</div>
</div>

<h2 id="interactive-format">6. インタラクティブ書式プレイグラウンド</h2>
<p><code>mnp::left</code>・<code>mnp::fixed</code>・<code>mnp::hex</code>・<code>mnp::hexupper</code> のパラメータを変えて動作をリアルタイムで試せます。</p>
<div class="fio-widget" data-widget="playground" data-config='{"preset":"stream-print","arg1":"VAL=","arg1Fmt":"left","arg1Width":8,"arg1Fill":"_","arg2":"3.14159","arg2Fmt":"fixed","arg2Prec":2}'></div>

<h2 id="compiled-example">7. コンパイル・実行確認済みの書式ショーケース</h2>
<p><code>g++ -std=c++26 -O2 -Wall -Wextra -I include -pthread</code> でビルド・実行して結果を確認済みです。</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_format_demo.cc">
#include <array>
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_format/format.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

int main()
{
	int v{42};
	double pi{3.14159265};

	// 1. 基数と boolalpha
	io::println("dec=", mnp::dec(v),
				" hex=", mnp::hex(v),
				" hexupper=", mnp::hexupper(v),
				" hex0x=", mnp::hex0x(v),
				" oct0o=", mnp::oct0o(v),
				" bin0b=", mnp::bin0b(v),
				" base36=", mnp::baseupper<36>(1295),
				" flag=", mnp::boolalpha(true));

	// 2. 浮動小数点と末尾ゼロ保持
	io::println("general=", mnp::general(pi, 4),
				" fixed_trim=", mnp::fixed(1.0, 2),
				" fixed_keep=", mnp::fixed<mnp::floating_precision::fractional_preserve_trailing_zero>(1.0, 2),
				" fixed_pi=", mnp::fixed(pi, 3),
				" sci=", mnp::scientific(pi, 2),
				" hexfloat=", mnp::hexfloat0x(0.5));

	// 3. 幅と文字揃え
	io::println("left=[", mnp::left(42, 6, '.'), "]",
				" mid=[", mnp::middle(42, 6, '_'), "]",
				" right=[", mnp::right(42, 6, '0'), "]",
				" internal=[", mnp::internal(-42, 6, '0'), "]");

	// 4. テキスト・文字・ポインタ・範囲・条件分岐と fmt デバッグエスケープ
	char const *cstr = "fast_io";
	std::array<int, 3> nums{10, 20, 30};
	void const *nullp{nullptr};
	io::println("ch=", mnp::chvw('A'),
				" cstr=", mnp::os_c_str(cstr),
				" known=", mnp::os_c_str(cstr, 4),
				" sv=", mnp::strvw(std::string_view{"slice"}),
				" nullp=", mnp::pointervw(nullp),
				" addr=", mnp::addrvw(0x2aU),
				" cond=", mnp::cond(v > 0, "POS", "NEG"),
				" list=[", mnp::rgvw(nums, ", "), "]");
	fast_io::fmt::print<"debug_escape={:?}\n">(std::string_view{"line1\t\"ok\"\n"});
}
</script>
<script type="text/x-code" data-lang="text" data-title="実際の出力">
dec=42 hex=2a hexupper=2A hex0x=0x2a oct0o=0o52 bin0b=0b101010 base36=ZZ flag=true
general=3.142 fixed_trim=1 fixed_keep=1.00 fixed_pi=3.142 sci=3.14e+00 hexfloat=0x1p-1
left=[42....] mid=[__42__] right=[000042] internal=[-00042]
ch=A cstr=fast_io known=fast sv=slice nullp=0x0000000000000000 addr=0x0000002a cond=POS list=[10, 20, 30]
debug_escape="line1\t\"ok\"\n"
</script>

<div class="callout note">
  <p class="callout-title">内部の仕組みを知りたい方へ</p>
  <p>次のガイドでは <a href="#/tut-strings">文字列連結と変換 (to)</a> を扱います。<code>mnp::*</code> がヒープ確保ゼロでどのように動作するかや独自の修飾子を作る方法については <a href="#/manipulators">修飾子プロトコルと独自ラッパー</a> をご覧ください。</p>
</div>
`
});
