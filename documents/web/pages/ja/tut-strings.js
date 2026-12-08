FIO.page('ja', 'tut-strings', {
  title: '文字列連結と変換 (to)',
  lead: 'concat_std と concat_fast_io で std::string や fast_io::string を直接構築し、io::to<T> およびワイド/UTF バリアントで数値とテキストを変換し、io::inplace_to でバッファを再利用してヒープ再確保を防ぎます。',
  badges: [
    { text: 'ユーザーガイド', kind: 'ok' },
    { text: 'プレイグラウンド付き', kind: 'info' }
  ],
  html: String.raw`
<h2 id="concat-vs-to">1. 文字列全体の連結 vs. 値の変換（<code>concat_std</code> vs. <code>io::to</code>）</h2>
<p>メモリ上で数値や文字列を組み立てる際は、<strong>文字列全体をつなぎたいのか</strong>、<strong>値としてパースしたいのか</strong>で使い分けます。</p>
<ul>
  <li><strong>空白や改行もすべて残して 1 本の文字列にしたい場合：</strong><code>fast_io::concat_std(...)</code>（<code>std::string</code>）または <code>fast_io::concat_fast_io(...)</code>（<code>fast_io::string</code>）を使います。</li>
  <li><strong>整形済みフラグメントを整数・16 進数・空白区切り単語へ変換したい場合：</strong><code>fast_io::io::to&lt;T&gt;(...)</code>（既存バッファを再利用するなら <code>io::inplace_to</code>）を使います。</li>
</ul>

<div class="callout warn">
  <p class="callout-title">重要な落とし穴：io::to&lt;std::string&gt; は空白で止まります（非推奨の fast_io::concat も使わない）</p>
  <p><code>io::to&lt;std::string&gt;("user=", "alice", " score=", 99)</code> は結合結果を <code>std::string</code> のスキャン規則で読むため、最初の空白で止まり <code>"user=alice"</code> しか返しません！文字列全体の構築には必ず <code>fast_io::concat_std(...)</code> または <code>fast_io::concat_fast_io(...)</code> を使ってください。古い <code>fast_io::concat(...)</code> は非推奨であり、コンテナ種別を明示した名前を使う必要があります。</p>
</div>

<h2 id="concat-std-fast-io">2. 文字列の連結：<code>concat_std</code>・<code>concatln_std</code>・<code>concat_fast_io</code></h2>
<p><code>&lt;fast_io.h&gt;</code> より先に <code>&lt;string&gt;</code> を含めると <code>fast_io::concat_std</code> が有効になり、<code>&lt;fast_io_dsal/string.h&gt;</code> を含めるとゼロ依存コンテナ版の <code>fast_io::concat_fast_io</code> が使えます。どちらも出力サイズを事前計算して書き込むため、追記ごとの再確保を防ぎます。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// std::basic_string<Char> を生成（<string> を先に include）：
auto fast_io::concat_std(Args &&...args);     // std::string
auto fast_io::wconcat_std(Args &&...args);    // std::wstring
auto fast_io::u8concat_std(Args &&...args);   // std::u8string
auto fast_io::u16concat_std(Args &&...args);  // std::u16string
auto fast_io::u32concat_std(Args &&...args);  // std::u32string
// 末尾に '\n' を追加：concatln_std, wconcatln_std, u8concatln_std, u16concatln_std, u32concatln_std

// fast_io::basic_string<Char> を生成（<fast_io_dsal/string.h>）：
template <typename Char, typename... Args>
auto fast_io::basic_concat_fast_io(Args &&...args);
auto fast_io::concat_fast_io(Args &&...args); // w/u8/u16/u32 および concatln_fast_io も用意

// コンパイル時書式文字列フロントエンド（<fast_io_format/format.h>）：
template <basic_fixed_string Fmt, typename... Args>
auto fast_io::fmt::concat_std(Args &&...arguments);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>Char</code></td><td>文字型</td><td><code>basic_concat_fast_io&lt;Char&gt;</code> における出力先の文字単位型（<code>char</code>・<code>wchar_t</code>・<code>char8_t</code>・<code>char16_t</code>・<code>char32_t</code>）。</td><td><code>w</code>/<code>u8</code>/<code>u16</code>/<code>u32</code> 接頭辞付きのエイリアスでは自動的に固定されます。</td></tr>
      <tr><td><code>Fmt</code></td><td>コンパイル時書式リテラル</td><td><code>fmt::concat_std&lt;Fmt&gt;</code> の <code>{}</code>/<code>{:spec}</code> 書式（<code>fmt::concatf_std&lt;Fmt&gt;</code> は <code>%</code> 書式）。</td><td>実行時の配列文字列はコンパイル時に禁止されています。</td></tr>
      <tr><td><code>args...</code> / <code>arguments...</code></td><td>出力可能な引数</td><td>文字幅が一致する数値・文字列・ビュー・<code>mnp::*</code> 修飾子を 0 個以上渡します。</td><td>空白・タブ・改行をすべて保持します。<code>concatln_*</code> は末尾に <code>'\n'</code> を追加します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>連結された <code>std::basic_string&lt;Char&gt;</code>（<code>*_std</code>）または <code>fast_io::basic_string&lt;Char&gt;</code>（<code>*_fast_io</code>）。<code>constexpr</code> 評価にも対応しています。</div>
  <div class="throws"><strong>例外：</strong>メモリ確保または内部書式化に失敗した場合に例外を送出します。</div>
</div>
</div>

<h2 id="to-conversion">3. 値の変換：<code>io::to&lt;T&gt;</code> とワイド／UTF バリアント</h2>
<p><code>fast_io::io::to&lt;T&gt;(args...)</code> は引数を一時的に文字列形式へ変換し、即座に目標型 <code>T</code> としてパースします（実行時だけでなく <code>constexpr</code> コンパイル時変換にも使えます）。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename Char, typename T, typename... Args>
constexpr T fast_io::io::basic_to(Args &&...args);

template <typename T, typename... Args> constexpr T fast_io::io::to(Args &&...args);    // char
template <typename T, typename... Args> constexpr T fast_io::io::wto(Args &&...args);   // wchar_t
template <typename T, typename... Args> constexpr T fast_io::io::u8to(Args &&...args);  // char8_t
template <typename T, typename... Args> constexpr T fast_io::io::u16to(Args &&...args); // char16_t
template <typename T, typename... Args> constexpr T fast_io::io::u32to(Args &&...args); // char32_t
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>Char</code></td><td>中間文字型</td><td><code>basic_to</code> が書式化・読み取りで用いる中間の文字単位型。</td><td><code>to</code>（<code>char</code>）・<code>wto</code>（<code>wchar_t</code>）・<code>u8to</code>（<code>char8_t</code>）・<code>u16to</code>・<code>u32to</code> では型が固定されています。</td></tr>
      <tr><td><code>T</code></td><td>変換先の型</td><td>構築してパースする型（<code>int</code>、<code>std::uint64_t</code>、<code>double</code>、空白区切りトークンとしての <code>std::string</code> 等）。</td><td><code>args...</code> が空のときは既定構築値 <code>T{}</code> を返します。</td></tr>
      <tr><td><code>args...</code></td><td>出力可能な入力引数</td><td>左から順に結合して <code>T</code> の入力とする文字列・数値・<code>mnp::*</code> 修飾子。</td><td><code>constexpr</code> 変数や <code>static_assert</code> でもそのまま使えます。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>新しく構築された型 <code>T</code> の値（<code>[[nodiscard]]</code> 指定）。</div>
  <div class="throws"><strong>例外：</strong>パース失敗時は <code>parse_code::end_of_file</code>・<code>invalid</code>・<code>overflow</code> に一致する <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<h2 id="inplace-to">4. バッファを再利用してヒープ確保を抑える：<code>io::inplace_to</code></h2>
<p>高頻度なループで毎回新しい <code>std::string</code> を返すとヒープ確保と解放が繰り返されます。<code>fast_io::io::inplace_to(target, args...)</code> なら既存の変数へ上書きでき、あらかじめ <code>reserve</code> した <code>std::string</code> の領域をそのまま再利用できます。<code>mnp::hex_get(x)</code> や <code>mnp::whole_get(str)</code> も受け付けます。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename Char, typename Target, typename... Args>
constexpr void fast_io::io::basic_inplace_to(Target &&target, Args &&...args);

template <typename Target, typename... Args> constexpr void fast_io::io::inplace_to(Target &&target, Args &&...args);
// ワイド／UTF 版：winplace_to, u8inplace_to, u16inplace_to, u32inplace_to
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>Char</code></td><td>中間文字型</td><td><code>basic_inplace_to</code> が使用する中間文字幅。</td><td><code>inplace_to</code>（<code>char</code>）や <code>w</code>/<code>u8</code>/<code>u16</code>/<code>u32</code> 版では自動設定されます。</td></tr>
      <tr><td><code>target</code></td><td>既存の可変変数またはプロキシ</td><td>既存の変数（<code>reserve</code> 済み <code>std::string&amp;</code> や <code>int&amp;</code>）または補助器（<code>mnp::hex_get(x)</code>・<code>mnp::whole_get(s)</code>）。</td><td>末尾追記ではなく既存内容を置き換え、<code>std::string</code> の確保済み容量を再利用します。</td></tr>
      <tr><td><code>args...</code></td><td>出力可能な変換元引数</td><td>整形して <code>target</code> へ読み込ませる値や修飾子。</td><td>空白を含まない内容を <code>std::string</code> へ入れる場合は中間コピーなしで直接書き込めます。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>void</code>。</div>
  <div class="throws"><strong>例外：</strong>パース失敗時は <code>fast_io::error</code>、<code>std::string</code> の拡張失敗時はメモリ確保例外を送出します。</div>
</div>
</div>

<h2 id="interactive-to">5. インタラクティブ文字列・変換プレイグラウンド</h2>
<p>入力に空白を入れて <code>io::to&lt;std::string&gt;</code> と <code>concat_std</code> を切り替え、警告表示や戻り値の違いを確認してみてください。</p>
<div class="fio-widget" data-widget="playground" data-config='{"preset":"to-string"}'></div>

<h2 id="compiled-example">6. コンパイル・実行確認済みの文字列・変換プログラム</h2>
<p><code>g++ -std=c++26 -O2 -Wall -Wextra -I include -pthread</code> でビルド・実行し、以下の出力を確認しています。</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_strings_demo.cc">
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_dsal/string.h>
#include <fast_io_format/format.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

int main()
{
	// 1. concat_std vs io::to<std::string>
	std::string full_str = fast_io::concat_std("user=", "alice", " score=", 99, " ok=", mnp::boolalpha(true));
	std::string token_only = io::to<std::string>("user=", "alice", " score=", 99);
	io::println("concat_std=[", full_str, "]");
	io::println("to<string>=[", token_only, "]");

	// 2. DSAL concat_fast_io + constexpr io::to + ワイド/UTF バリアント
	fast_io::string fast_s = fast_io::concat_fast_io("id=", mnp::hex0x(42));
	constexpr auto compiled_num = io::to<std::uint_least64_t>("  42", mnp::left(0, 3, '0'));
	auto u8_num = io::u8to<std::uint_least32_t>(u8"2026");
	auto w_str = io::wto<std::wstring>(L"wide_token rest");
	auto u16_num = io::u16to<int>(u"-15");
	auto u32_num = io::u32to<unsigned>(U"900");
	io::println("concat_fast_io=[", fast_s, "] constexpr_to=", compiled_num,
				" u8to=", u8_num, " wto_len=", w_str.size(), " u16to=", u16_num, " u32to=", u32_num);

	// 3. inplace_to で同じ文字列バッファを再利用
	std::string reuse;
	reuse.reserve(64);
	for (int i{1}; i <= 3; ++i)
	{
		io::inplace_to(reuse, "row_", i);
		io::println("reused=", reuse);
	}
	int hex_parsed{};
	io::inplace_to(mnp::hex_get(hex_parsed), mnp::hex(0x1f4));
	io::println("inplace_hex=", hex_parsed);

	// 4. fmt::concat_std
	auto formatted = fast_io::fmt::concat_std<"item={} hex={:#X}">("core", 255);
	io::println("fmt::concat_std=[", formatted, "]");
}
</script>
<script type="text/x-code" data-lang="text" data-title="実際の出力">
concat_std=[user=alice score=99 ok=true]
to<string>=[user=alice]
concat_fast_io=[id=0x2a] constexpr_to=42000 u8to=2026 wto_len=10 u16to=-15 u32to=900
reused=row_1
reused=row_2
reused=row_3
inplace_hex=500
fmt::concat_std=[item=core hex=0XFF]
</script>

<div class="callout note">
  <p class="callout-title">内部の仕組みを知りたい方へ</p>
  <p>ユーザーガイドの次のステップでは <a href="#/tut-files">ファイルの開閉と管理</a> や <a href="#/tut-positioned">位置指定アクセスと基準位置</a> を学びます。<code>concat_std</code> がどのように正確な長さ計算を行い <code>io::to</code> が <code>constexpr</code> 動作するのかについては <a href="#/to-concat">To / Concat 厳密サイジングと原地書込</a> をご覧ください。</p>
</div>
`
});
