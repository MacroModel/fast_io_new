FIO.page('ja', 'tut-output', {
  title: '出力 (io::print)',
  lead: 'io::print、io::println、io::perr、debug_print、panic、標準ストリームハンドル、およびコンパイル時 fast_io::fmt を使い、標準出力・標準エラー・デバッグ出力・ファイル・任意位置へ確実に出力します。',
  badges: [
    { text: 'ユーザーガイド', kind: 'ok' },
    { text: 'プレイグラウンド付き', kind: 'info' }
  ],
  html: String.raw`
<h2 id="print-println">1. 標準出力：<code>io::print</code> と <code>io::println</code></h2>
<p><code>fast_io::io::print</code> は中間文字列を確保したりグローバルロケールをロックしたりせず、引数を左から順に出力先へ書き出します。<code>fast_io::io::println</code> は同じ出力単位の末尾に改行文字を 1 つ付けます。先頭に出力先ストリームを渡すか、省略して標準出力（<code>c_stdout()</code>）へ出力します。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::io::print(Args &&...args);
void fast_io::io::println(Args &&...args);

void fast_io::io::print(OutStream &&out, Args &&...args);
void fast_io::io::println(OutStream &&out, Args &&...args);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>out</code></td><td>出力ストリーム / ファイル</td><td>省略可能な第 1 引数：<code>obuf_file</code>、<code>native_file</code>、<code>obuffer_view</code>、<code>fast_io::out()</code>、<code>fast_io::c_stdout()</code> など。</td><td>ホスト環境で省略時は <code>fast_io::c_stdout()</code> に出力します。</td></tr>
      <tr><td><code>args...</code></td><td>出力対象引数</td><td>0 個以上の数値・文字列・ビュー・<code>mnp::*</code> 修飾子（<code>out</code> の文字型と一致すること）。</td><td>生ポインタや単体 <code>char</code> は <code>mnp::pointervw</code>、<code>mnp::os_c_str</code>、<code>mnp::chvw</code> で明示ラップしてください。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>同期呼び出しでは <code>void</code>（<code>mnp::async</code> 付与時は待機可能なタスクを返します）。</div>
  <div class="throws"><strong>例外：</strong>OS への書き込みに失敗すると <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<h2 id="perr-panic">2. エラー出力と異常終了：<code>io::perr</code>・<code>perrln</code>・<code>panic</code>・<code>panicln</code></h2>
<p>エラーや診断メッセージは標準エラーへ送ります。<code>io::perr</code> と <code>io::perrln</code> は OS の標準エラーハンドル（または明示したストリーム）へ直接書くため、標準出力がリダイレクトされていても直後にクラッシュしても出力が残りやすくなります。回復不能な異常時は <code>io::panic</code> / <code>io::panicln</code> でメッセージ出力後に即座に終了します。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::io::perr(Args &&...args);
void fast_io::io::perrln(Args &&...args);
void fast_io::io::perr(OutStream &&out, Args &&...args);
void fast_io::io::perrln(OutStream &&out, Args &&...args);

[[noreturn]] void fast_io::io::panic(Args &&...args) noexcept;
[[noreturn]] void fast_io::io::panicln(Args &&...args) noexcept; // 1 個以上の引数が必要
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>out</code></td><td>エラー出力ストリーム</td><td><code>perr</code> / <code>perrln</code> で省略可能な先頭ストリーム。</td><td>省略時は OS ネイティブの標準エラー（<code>fast_io::err()</code>）へ書き込みます。</td></tr>
      <tr><td><code>args...</code></td><td>診断出力引数</td><td>出力したい値または <code>mnp::*</code> 修飾子。</td><td><code>panic()</code> は 0 引数も可。<code>panicln(...)</code> は 1 引数以上が必要で末尾に <code>'\n'</code> を付けます。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>perr</code>/<code>perrln</code> は <code>void</code>。<code>panic</code>/<code>panicln</code> は <code>[[noreturn]]</code> でプロセスを即座に終了します。</div>
  <div class="throws"><strong>例外：</strong><code>perr</code>/<code>perrln</code> は書込失敗時に <code>fast_io::error</code> を送出。<code>panic</code>/<code>panicln</code> は <code>noexcept</code>（診断出力の失敗は無視して終了）。</div>
</div>
</div>

<h2 id="debug-output">3. デバッグ出力と <code>FAST_IO_DISABLE_DEBUG_PRINT</code></h2>
<p><code>io::debug_print</code>、<code>io::debug_println</code>、<code>io::debug_perr</code>、<code>io::debug_perrln</code> は C <code>stdout</code> のバッファを介さず直接 OS ハンドルへトレースを書き出します。<code>#include &lt;fast_io.h&gt;</code> の前に <code>FAST_IO_DISABLE_DEBUG_PRINT</code> を定義すれば、リリースビルドで完全に無効化できます。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::io::debug_print(Args &&...args);
void fast_io::io::debug_println(Args &&...args);
void fast_io::io::debug_perr(Args &&...args);    // 1 個以上の引数
void fast_io::io::debug_perrln(Args &&...args);  // 1 個以上の引数
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>args...</code></td><td>デバッグ値（または出力先）</td><td>省略可能な明示出力ストリームに続いて、デバッグ用の値や文字列を渡します。</td><td><code>debug_perr</code>/<code>debug_perrln</code> は <code>perr</code>/<code>perrln</code> へ転送され、空の引数並びは不可です。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>void</code>。<code>FAST_IO_DISABLE_DEBUG_PRINT</code> 定義時はヘッダーから宣言ごと除外されます。</div>
  <div class="throws"><strong>例外：</strong>対象ハンドルの書き込み失敗時に <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<h2 id="standard-streams">4. 標準ストリーム取得関数と文字幅</h2>
<p>先頭引数に標準ストリーム関数を渡すことで、バッファなし OS 直結出力と C バッファ付きストリーム、あるいは UTF-8 / ワイド文字出力を明示的に切り替えられます。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// OS 直結ハンドル（バッファなし）：
auto fast_io::out() noexcept;                     // char
auto fast_io::err() noexcept;                     // char
auto fast_io::u8out() noexcept;                   // char8_t
auto fast_io::u8err() noexcept;                   // char8_t
template <typename Char> auto fast_io::native_stdout() noexcept;

// C stdio オブザーバ（バッファあり）：
auto fast_io::c_stdout() noexcept;                // char（io::println の既定先）
auto fast_io::wc_stdout() noexcept;               // wchar_t
auto fast_io::u8c_stdout() noexcept;              // char8_t
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ / 関数</th><th>文字型</th><th>動作</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>Char</code>（<code>native_stdout&lt;Char&gt;()</code>）</td><td><code>char</code>、<code>wchar_t</code>、<code>char8_t</code>、<code>char16_t</code>、<code>char32_t</code></td><td>無バッファ標準出力の文字コード単位型を指定します。</td><td>ワイド文字の標準出力には <code>wc_stdout()</code> または <code>native_stdout&lt;wchar_t&gt;()</code> を使います。</td></tr>
      <tr><td><code>fast_io::out()</code> / <code>err()</code></td><td><code>char</code></td><td>POSIX fd や Win32/NT ハンドルへ C バッファなしで直接書き込みます。</td><td>即座に反映したいログや軽量出力に最適です。</td></tr>
      <tr><td><code>fast_io::u8out()</code> / <code>u8err()</code></td><td><code>char8_t</code></td><td><code>u8"..."</code> リテラルや <code>std::u8string</code> 専用のネイティブ出力です。</td><td>UTF-8 文字列型とそのまま一致します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>非所有の軽量ストリームオブザーバ。そのまま <code>io::print</code> / <code>io::println</code> の第 1 引数に渡します。</div>
  <div class="throws"><strong>例外：</strong>取得関数自体の呼び出しはすべて <code>noexcept</code> です。</div>
</div>
</div>

<h2 id="fmt-compile-time">5. コンパイル時書式文字列：<code>fast_io::fmt::print</code></h2>
<p><code>{}</code> プレースホルダや <code>%d</code> / <code>%s</code> 書式で書きたい場合は <code>&lt;fast_io_format/format.h&gt;</code> をインクルードし、書式文字列をテンプレート引数へ渡します。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <basic_fixed_string Fmt, typename... Args>
void fast_io::fmt::print(Args &&...arguments);
// 文字幅指定：wprint<L"...">, u8print<u8"...">, u16print<u"...">, u32print<U"...">
// パーセント文法：printf<"..." >, wprintf, u8printf, u16printf, u32printf
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>Fmt</code></td><td>コンパイル時書式リテラル</td><td>中括弧文法（<code>"{} {:#x}\n"</code>、<code>"{:?}"</code>）またはパーセント文法（<code>"%s %04d\n"</code>）。</td><td>改行は <code>Fmt</code> 内に <code>\n</code> を書きます。<code>fmt::print("{}", x)</code> のような関数引数渡しは禁止されています。</td></tr>
      <tr><td><code>arguments...</code></td><td>出力ストリーム（任意）+ 値</td><td>必要なら <code>Fmt</code> と同文字幅の出力ストリームを先頭に置き、続けて書式化する値を渡します。</td><td>引数の過不足や未対応型はコンパイル時に即座に検出されます。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>void</code>。</div>
  <div class="throws"><strong>例外：</strong>実行時例外はデバイス書込失敗時の <code>fast_io::error</code> のみで、書式構文エラーはコンパイル時に防げます。</div>
</div>
</div>

<h2 id="positioned-preview">6. プレビュー：任意位置への書き込み（<code>io::pprint</code> と <code>io::rprint</code>）</h2>
<p>逐次書き込みカーソルを動かさずにファイル内の特定位置へパッチしたり、固定サイズのメモリ領域（<code>oregion_view</code>）へ書き込んだりする場合は <code>io::pprint</code> や <code>io::rprint</code> を使います。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::intfpos_t io::pprint(Dev &&dev, Pos pos, Args &&...args);
fast_io::intfpos_t io::pprint(Dev &&dev, Off off, Anchor anchor, Args &&...args);

std::size_t        io::rprint(Reg &&reg, RegPos pos, Args &&...args);
std::size_t        io::rprint(Reg &&reg, Off off, RegAnchor anchor, Args &&...args);
// io::pprintln(...) と io::rprintln(...) は末尾に '\n' も書き込みます
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>dev</code> / <code>reg</code></td><td>ファイル / メモリ領域</td><td>シーク可能デバイス（<code>native_file</code> 等）または境界付きメモリ領域（<code>oregion_view</code>）。</td><td>どちらもストリームの逐次カーソルを変更しません。</td></tr>
      <tr><td><code>pos</code> / <code>off, anchor</code></td><td>位置座標</td><td>非負整数、<code>fast_io::fpos(off, anchor)</code>、<code>mnp::beg(n)</code>、<code>mnp::cur(n)</code>、<code>mnp::end(n)</code>（または <code>off, fast_io::seek_beg/seek_cur/seek_end</code>）。</td><td><code>pprint</code> の <code>mnp::cur(n)</code> は現在ストリーム位置からの相対指定でカーソル自体は移動しません。<code>rprint</code> は <code>beg</code>/<code>end</code> のみ許可し、<code>cur</code> と正の <code>end(+n)</code> を拒否します。</td></tr>
      <tr><td><code>args...</code></td><td>出力引数</td><td>指定オフセットから書き出す値や修飾子。</td><td><code>pprintln</code> / <code>rprintln</code> では末尾改行分も返り値の終了オフセットに含まれます。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>書き込んだ直後の絶対終了バイト位置。</div>
  <div class="throws"><strong>例外：</strong>負のオフセットや領域溢れ時に <code>fast_io::error</code> を送出します。詳細は <a href="#/tut-positioned">位置指定アクセスと基準位置</a> を参照してください。</div>
</div>
</div>

<h2 id="interactive-sandbox">7. インタラクティブ出力プレイグラウンド</h2>
<p><code>obuf_file</code>・<code>native_file</code>・<code>oregion_view</code> を切り替えたり、修飾子や改行設定を変えて結果を確認できます。</p>
<div class="fio-widget" data-widget="playground" data-config='{"preset":"stream-print"}'></div>

<h2 id="compiled-example">8. コンパイル・実行確認済みの出力ショーケース</h2>
<p>以下のプログラムは <code>g++ -std=c++26 -O2 -Wall -Wextra -I include -pthread</code> でビルド・実行を確認しています。</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_output_demo.cc">
#include <array>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_format/format.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace fmt = fast_io::fmt;

int main()
{
	io::print("hello ");
	io::println("world ", 2026);
	io::println(fast_io::out(), "direct native stdout (out)");
	io::println(fast_io::u8out(), u8"utf8 stdout (u8out)");
	io::perr("warn: ");
	io::perrln("code=", 404);
	io::debug_println("debug trace line");

	// コンパイル時書式文字列
	fmt::print<"fmt:{} hex={:#x}\n">("ready", 255);
	fmt::printf<"printf:%s=%04d\n">("id", 7);

	// 位置指定 (P) と領域 (R) のプレビュー
	fast_io::native_file tmp{fast_io::io_temp};
	io::print(tmp, "0123456789");
	auto end1 = io::pprint(tmp, mnp::cur(-4), "ABCD");
	io::print(tmp, "Z");
	std::string content;
	io::pscan(tmp, 0, mnp::whole_get(content));
	io::println("pprint end1=", end1, " file=", content);

	std::array<char, 16> regbuf{};
	regbuf.fill('.');
	fast_io::oregion_view reg{regbuf.data(), regbuf.size()};
	auto end2 = io::rprint(reg, mnp::end(-4), "TAIL");
	io::println("rprint end2=", end2, " region=", std::string_view{regbuf.data(), regbuf.size()});
}
</script>
<script type="text/x-code" data-lang="text" data-title="実際の出力（stdout + stderr）">
hello world 2026
direct native stdout (out)
utf8 stdout (u8out)
warn: code=404
debug trace line
fmt:ready hex=0xff
printf:id=0007
pprint end1=10 file=012345ABCDZ
rprint end2=16 region=............TAIL
</script>

<div class="callout note">
  <p class="callout-title">内部の仕組みを知りたい方へ</p>
  <p>次のチュートリアルでは <a href="#/tut-input">入力の読み取り (io::scan)</a> と <a href="#/tut-format">書式修飾子 (mnp::*)</a> に進みます。バッファ出力やコンパイル時フォーマット展開の内部選択機構については <a href="#/print">Print ディスパッチと散乱書式化</a> をご覧ください。</p>
</div>
`
});
