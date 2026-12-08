FIO.page('ja', 'tut-input', {
  title: '入力の読み取り (io::scan)',
  lead: 'io::scan でファイル・メモリビュー・標準入力から整数・小数・単語・1 行・全体や各種基数値を読み取り、fast_io::error 例外処理と非例外の io::parse_by_scan を使い分けます。',
  badges: [
    { text: 'ユーザーガイド', kind: 'ok' },
    { text: '型安全な解析', kind: 'info' }
  ],
  html: String.raw`
<h2 id="stream-scan">1. <code>io::scan</code> でトークンを読む</h2>
<p><code>fast_io::io::scan</code> は明示した入力ストリーム（<code>ibuf_file</code>、<code>ibuffer_view</code>、<code>fast_io::in()</code>、<code>fast_io::c_stdin()</code> 等）から順に値を読み込み、ストリームを省略した場合は標準入力から読み込みます。各項目は先頭の空白を自動で読み飛ばし、通常の <code>std::string</code> は次の空白文字で止まります。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::io::scan(Targets &&...targets);
void fast_io::io::scan(InStream &&in, Targets &&...targets);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>in</code></td><td>入力ストリーム / ファイル</td><td>省略可能な第 1 引数：<code>ibuf_file</code>、<code>ibuffer_view</code>、<code>native_file</code>、<code>fast_io::in()</code>、<code>fast_io::c_stdin()</code> など。</td><td><code>fast_io::in()</code> は OS 直結の無バッファ入力、省略時は <code>c_stdin()</code> を使用します。</td></tr>
      <tr><td><code>targets...</code></td><td>書き込み先変数・補助器</td><td><code>int</code>、<code>double</code>、<code>std::string</code> 等の変数、または <code>mnp::line_get(s)</code>・<code>mnp::whole_get(s)</code>・<code>mnp::hex_get(x)</code> などの修飾子。</td><td>左から順に読み込み、後ろの項目で失敗しても先に読めた変数の値は保持されます。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>同期呼び出し時は <code>void</code>。<code>scanf</code> と異なり失敗が黙って無視されることはありません。</div>
  <div class="throws"><strong>例外：</strong>入力終端（<code>parse_code::end_of_file</code>）、構文エラー（<code>invalid</code>）、数値オーバーフロー（<code>overflow</code>）時に <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<h2 id="lines-and-whole">2. 1 行全体・残りの全文を読む（<code>mnp::line_get</code>・<code>mnp::whole_get</code>）</h2>
<p>通常の <code>std::string</code> は空白やタブで切れてしまうため、<code>&lt;fast_io.h&gt;</code> より先に <code>&lt;string&gt;</code> をインクルードした上で、1 行読むなら <code>mnp::line_get(str)</code>、EOF まで残りすべてを読むなら <code>mnp::whole_get(str)</code> を使います。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto fast_io::mnp::line_get(std::basic_string<Char, Traits, Alloc> &line_str) noexcept;
auto fast_io::mnp::whole_get(std::basic_string<Char, Traits, Alloc> &whole_str) noexcept;
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>line_str</code></td><td><code>std::basic_string&lt;...&gt;&amp;</code></td><td>次の <code>'\n'</code> までの文字をすべて格納する文字列参照（空白やタブも保持）。</td><td>区切りの <code>'\n'</code> は消費して文字列には入れません。直前に数値を読んだ場合、行末の <code>'\n'</code> が空行として読まれる点にご注意ください。</td></tr>
      <tr><td><code>whole_str</code></td><td><code>std::basic_string&lt;...&gt;&amp;</code></td><td>現在位置から入力終端までの全バイト／文字を受け取る文字列参照。</td><td>すべての空白と改行をそのまま保持します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>文字列参照を保持する軽量プロキシ。そのまま <code>io::scan</code> や <code>io::pscan</code> へ渡します。</div>
  <div class="throws"><strong>例外：</strong>生成自体は <code>noexcept</code>。I/O 失敗や先頭がすでに EOF の場合は <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<h2 id="base-scanners">3. 16 進・2 進・8 進・任意基数スキャナ</h2>
<p>10 進以外の整数を読んだり、先頭ゼロや <code>0x</code> などの接頭辞ルールを指定したりするには、可変の数値参照を <code>mnp::*_get</code> で包みます。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <bool noskipws = false, bool skipzero = false, bool prefix = false,
          bool allow_leading_plus = false, typename Scalar>
auto fast_io::mnp::hex_get(Scalar &t) noexcept;

template <bool noskipws = false, bool skipzero = false,
          bool allow_leading_plus = false, typename Scalar>
auto fast_io::mnp::hex0x_get(Scalar &t) noexcept;

// 同様のヘルパー：dec_get, bin_get, bin0b_get, oct_get, oct0_get, oct0o_get,
// base_get<bs, noskipws, skipzero, prefix, oct_c2y, allow_leading_plus>(t),
// hexfloat_get(f), hexfloat0x_get(f)
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別 / 型</th><th>意味と有効な値</th><th>既定動作・補足</th></tr></thead>
    <tbody>
      <tr><td><code>bs</code></td><td><code>std::size_t</code></td><td><code>mnp::base_get&lt;bs&gt;</code> のコンパイル時基数（<code>2..36</code>）。</td><td><code>0-9</code> および大文字・小文字の <code>a-z</code> / <code>A-Z</code> を読み取ります。</td></tr>
      <tr><td><code>noskipws</code></td><td><code>bool</code></td><td><code>true</code> にすると数値前の空白読み飛ばしを無効にします。</td><td>既定は <code>false</code>（空白・タブ・改行をスキップ）。</td></tr>
      <tr><td><code>skipzero</code></td><td><code>bool</code></td><td><code>00042</code> のような余分な先頭ゼロを許可して読み飛ばすか。</td><td>既定は <code>false</code>。</td></tr>
      <tr><td><code>prefix</code></td><td><code>bool</code></td><td><code>0x</code>（16 進）・<code>0b</code>（2 進）・<code>0</code>/<code>0o</code>（8 進）などの接頭辞を必須にするか。</td><td><code>hex0x_get</code>・<code>bin0b_get</code>・<code>oct0_get</code>・<code>oct0o_get</code> では常に <code>true</code> です。</td></tr>
      <tr><td><code>oct_c2y</code></td><td><code>bool</code></td><td>従来の先頭 <code>0</code> の代わりにモダンな <code>0o</code> 接頭辞を要求します。</td><td><code>oct_get</code> / <code>base_get&lt;8&gt;</code> で使用し、<code>oct0o_get</code> では常に <code>true</code>。</td></tr>
      <tr><td><code>allow_leading_plus</code></td><td><code>bool</code></td><td>先頭の明示的なプラス記号 <code>'+'</code> を許可するか。</td><td>既定は <code>false</code>。</td></tr>
      <tr><td><code>t</code></td><td><code>Scalar&amp;</code></td><td>解析結果を受け取る整数変数への参照（<code>hexfloat*_get</code> では浮動小数点参照）。</td><td>変換後の値が直接書き込まれます。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>io::scan</code>・<code>io::pscan</code>・<code>io::parse_by_scan</code> でそのまま使える軽量スキャンプロキシ。</div>
  <div class="throws"><strong>例外：</strong>プロキシ生成は <code>noexcept</code>。構文違反やオーバーフローは <code>io::scan</code> 内で <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<h2 id="exceptions-vs-parse">4. 例外処理 vs. 例外を投げない <code>io::parse_by_scan</code></h2>
<p>ファイルや標準入力では例外ベースの <code>io::scan</code> がすっきり書けますが、メモリ上の文字列（コマンドライン引数やプロトコル文字列）を解析して失敗時を分岐したい場合は非例外の <code>io::parse_by_scan</code> を使います。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename Char, typename T>
fast_io::parse_result<Char const *>
fast_io::io::parse_by_scan(Char const *first, Char const *last, T &&target);

// 結果の受け取り方：
// auto [it, code] = fast_io::io::parse_by_scan(first, last, target);
// code の値：parse_code::ok, parse_code::end_of_file, parse_code::invalid, parse_code::overflow
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>first, last</code></td><td><code>Char const*</code></td><td>メモリ上の全入力文字列を指す半開区間 <code>[first, last)</code>。</td><td><code>Char</code> はポインタ型から自動推論されます（<code>char</code>、<code>char8_t</code>、<code>wchar_t</code> など）。</td></tr>
      <tr><td><code>target</code></td><td>変更可能な変数または補助器</td><td><code>int</code> や <code>std::uint64_t</code> などの変数、または <code>mnp::hex0x_get(v)</code>。</td><td>EOF・構文エラー・オーバーフローでも例外を送出しません。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>消費末尾ポインタ <code>it</code> と状態コード <code>code</code>（<code>fast_io::parse_code</code>）を持つ <code>fast_io::parse_result&lt;Char const *&gt;</code>（<code>[[nodiscard]]</code>）。</div>
  <div class="throws"><strong>例外：</strong>解析エラーでは例外を投げず、<code>code</code> で <code>end_of_file</code>・<code>invalid</code>・<code>overflow</code> を返します。</div>
</div>
</div>

<div class="callout tip">
  <p class="callout-title">io::scan が送出した fast_io::error の判定方法</p>
  <p><code>io::scan</code> が終端到達や構文エラーで <code>fast_io::error e</code> を送出した場合は、表示メッセージ文字列ではなく <code>e == fast_io::parse_code::end_of_file</code>、<code>fast_io::parse_code::invalid</code>、<code>fast_io::parse_code::overflow</code> と直接比較してください。</p>
</div>

<h2 id="positioned-scan">5. 固定バイト位置からの読み取り（<code>io::pscan</code> と <code>io::rscan</code>）</h2>
<p><code>pprint</code> / <code>rprint</code> に対応する読み取り側として、逐次ストリームカーソルを動かさずにファイル位置を指定して読む <code>io::pscan</code> と、固定メモリ領域を読む <code>io::rscan</code> があります。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::intfpos_t io::pscan(Dev &&dev, Pos pos, Targets &&...targets);
fast_io::intfpos_t io::pscan(Dev &&dev, Off off, Anchor anchor, Targets &&...targets);

std::size_t        io::rscan(Reg &&reg, RegPos pos, Targets &&...targets);
std::size_t        io::rscan(Reg &&reg, Off off, RegAnchor anchor, Targets &&...targets);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>dev</code> / <code>reg</code></td><td>シーク可能ファイル / 領域</td><td><code>pscan</code> には <code>native_file</code> 等、<code>rscan</code> には <code>iregion_view</code> を渡します。</td><td>どちらもストリームの現在カーソルを移動しません。</td></tr>
      <tr><td><code>pos</code> / <code>off, anchor</code></td><td>バイト座標</td><td>非負整数、<code>fast_io::fpos(off, anchor)</code>、<code>mnp::beg(n)</code>、<code>mnp::cur(n)</code>、<code>mnp::end(n)</code>（または <code>off, seek_beg/seek_cur/seek_end</code>）。</td><td><code>rscan</code> は <code>beg</code> と <code>end</code> のみ許可し、<code>cur</code> と正の <code>end(+n)</code> を拒否します。</td></tr>
      <tr><td><code>targets...</code></td><td>スキャン対象</td><td>解決された開始位置から順に読む変数や <code>mnp::*_get</code> 修飾子。</td><td>最後のトークンを読み終えた直後で停止します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>最後に消費したトークン直後の絶対バイトオフセット。</div>
  <div class="throws"><strong>例外：</strong>不正オフセット・EOF・構文エラー・オーバーフロー時に <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<h2 id="compiled-example">6. コンパイル・実行確認済みの入力プログラム</h2>
<p><code>g++ -std=c++26 -O2 -Wall -Wextra -I include -pthread</code> でコンパイル・実行検証済みです。</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_input_demo.cc">
#include <array>
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

int main()
{
	// 1. 10進数・16進数・2進数と 1 行全体の読み取り
	std::string_view src{"42 ff 0x2A 1011\nsecond line with spaces\n"};
	fast_io::ibuffer_view in_stream{src};

	int dec_val{};
	unsigned hex_val{};
	unsigned hex0x_val{};
	std::uint_least32_t bin_val{};
	std::string line;

	io::scan(in_stream, dec_val, mnp::hex_get(hex_val), mnp::hex0x_get(hex0x_val), mnp::bin_get(bin_val));
	io::scan(in_stream, mnp::line_get(line)); // 1011 直後の改行を消費
	if (line.empty())
	{
		io::scan(in_stream, mnp::line_get(line));
	}
	io::println("tokens=", dec_val, ",", hex_val, ",", hex0x_val, ",", bin_val);
	io::println("line=[", line, "]");

	// 2. EOF 時の fast_io::error を捕捉
	try
	{
		int extra{};
		io::scan(in_stream, extra);
	}
	catch (fast_io::error e)
	{
		io::println("caught_eof=", (e == fast_io::parse_code::end_of_file), " msg=", e);
	}

	// 3. mnp::whole_get で残り全文を読み込む
	std::string_view blob_src{"line A\nline B"};
	fast_io::ibuffer_view blob_in{blob_src};
	std::string all_text;
	io::scan(blob_in, mnp::whole_get(all_text));
	io::println("whole_size=", all_text.size());

	// 4. 非例外の io::parse_by_scan
	constexpr char const raw[]{"  12345 tail"};
	std::uint_least64_t parsed{};
	auto [it, code] = io::parse_by_scan(raw, raw + sizeof(raw) - 1, parsed);
	io::println("parse_by_scan: val=", parsed, " code=", code, " rest=[", std::string_view{it, raw + sizeof(raw) - 1}, "]");

	// 5. 位置指定 pscan と領域 rscan
	fast_io::native_file nf{fast_io::io_temp};
	io::print(nf, "12 34 56");
	int a{}, b{};
	auto p1 = io::pscan(nf, mnp::beg(0), a);
	auto p2 = io::pscan(nf, 3, fast_io::seek_beg, b);
	std::array<char, 12> rbuf{"   77 88 99"};
	fast_io::iregion_view ireg{rbuf.data(), 11};
	int r1{}, r2{};
	auto r_end = io::rscan(ireg, -8, fast_io::seek_end, r1, r2);
	io::println("pscan: a=", a, " p1=", p1, " b=", b, " p2=", p2, " | rscan: ", r1, ",", r2, " end=", r_end);
}
</script>
<script type="text/x-code" data-lang="text" data-title="実際の出力">
tokens=42,255,42,11
line=[second line with spaces]
caught_eof=1 msg=Invalid argument
whole_size=13
parse_by_scan: val=12345 code=ok rest=[ tail]
pscan: a=12 p1=2 b=34 p2=5 | rscan: 77,88 end=8
</script>

<div class="callout note">
  <p class="callout-title">内部の仕組みを知りたい方へ</p>
  <p>次のガイドでは <a href="#/tut-format">書式修飾子 (mnp::*)</a> と <a href="#/tut-strings">文字列連結と変換 (to)</a> を学びます。バッファ境界をまたいで動作する再開可能な状態機械や SWAR 数値パーサの詳細は <a href="#/scan">Scan 状態機械と文字カテゴリ</a> で解説しています。</p>
</div>
`
});
