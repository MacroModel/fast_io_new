FIO.page('ja', 'migrating', {
  title: 'iostream / stdio / fmt からの移行',
  lead: 'std::cout/std::cin、printf/scanf/fopen、{fmt}/std::format から io::println、io::scan、mnp::*、fast_io::concat_std、そしてコンパイル時 fast_io::fmt へ移行するための実践対照ガイド。',
  badges: [
    { text: '並べて比較', kind: 'info' },
    { text: '状態フラグ不要', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="cheatsheet">1. 用途別早見対照表</h2>
<p>C++ の iostream、C の <code>&lt;cstdio&gt;</code>、<code>{fmt}</code> / <code>std::format</code> のどれを使っていても、日常的な処理はほぼ 1 対 1 でより安全かつ高速な <code>fast_io</code> の呼び出しへ置き換えられます。</p>
<div class="table-wrap">
  <table>
    <thead><tr><th>やりたいこと</th><th>従来の書き方（iostream / stdio / fmt）</th><th>fast_io での書き方</th></tr></thead>
    <tbody>
      <tr><td>標準出力へ 1 行書く</td><td><code>std::cout &lt;&lt; x &lt;&lt; '\n';</code><br><code>printf("%d\n", x);</code><br><code>fmt::println("{}", x);</code></td><td><code>io::println(x);</code><br>または <code>fmt::print&lt;"{}\n"&gt;(x);</code></td></tr>
      <tr><td>標準エラーへ出力</td><td><code>std::cerr &lt;&lt; msg &lt;&lt; '\n';</code><br><code>fprintf(stderr, "%s\n", msg);</code></td><td><code>io::perrln(msg);</code></td></tr>
      <tr><td>16 進数と小数桁数</td><td><code>std::cout &lt;&lt; std::hex &lt;&lt; n;</code>（状態が残る）<br><code>printf("0x%x %.2f", n, d);</code></td><td><code>io::print(mnp::hex0x(n), " ", mnp::fixed(d, 2));</code><br>または <code>fmt::printf&lt;"0x%x %.2f"&gt;(n, d);</code></td></tr>
      <tr><td><code>std::string</code> を組み立てる</td><td><code>std::ostringstream</code> / <code>fmt::format</code> / <code>std::format</code></td><td><code>fast_io::concat_std(a, b, c)</code><br>または <code>fmt::concat_std&lt;"{}-{}"&gt;(a, b)</code></td></tr>
      <tr><td>単語や 1 行を読む</td><td><code>std::cin &gt;&gt; a &gt;&gt; s;</code> / <code>std::getline(in, line);</code><br><code>scanf("%d %s", &amp;a, buf);</code></td><td><code>io::scan(a, s);</code><br><code>io::scan(in, mnp::line_get(line));</code></td></tr>
      <tr><td>ファイルを開く（RAII）</td><td><code>std::ofstream f("a.txt");</code><br><code>FILE *f = fopen("a.txt", "wb");</code></td><td><code>fast_io::obuf_file f("a.txt");</code><br><code>fast_io::ibuf_file f("a.txt");</code></td></tr>
    </tbody>
  </table>
</div>

<h2 id="from-iostream">2. <code>std::cout</code> / <code>std::cin</code> / <code>std::fstream</code> からの移行</h2>
<p>iostream から切り替えると、グローバルなロケールロック、後続出力まで変わる永続的な書式フラグ、<code>std::endl</code> による不要なフラッシュを一掃できます。</p>
<div class="grid-2">
  <div class="card">
    <h4>移行前：iostream</h4>
<script type="text/x-code" data-lang="cpp">
#include <fstream>
#include <iomanip>
#include <iostream>
#include <string>

int main()
{
	std::cout << std::hex << 42 << " ";
	std::cout << 10 << std::endl; // まだ hex のまま＋毎回フラッシュ！
	std::ofstream fout("log.txt", std::ios::app);
	fout << std::fixed << std::setprecision(2) << 3.14159 << '\n';
}
</script>
  </div>
  <div class="card">
    <h4>移行後：fast_io</h4>
<script type="text/x-code" data-lang="cpp">
#include <string>
#include <fast_io.h>
#include <fast_io_device.h>

int main()
{
	using namespace fast_io::io;
	namespace mnp = fast_io::mnp;
	print(mnp::hex(42), " ");
	println(10); // 自動で 10 進数に戻り、無駄なフラッシュなし
	fast_io::obuf_file fout("log.txt", fast_io::open_mode::app);
	println(fout, mnp::fixed(3.14159, 2));
}
</script>
  </div>
</div>

<h2 id="from-stdio">3. <code>printf</code> / <code>scanf</code> / <code>fopen</code> からの移行</h2>
<p>C の stdio では <code>%d</code> と <code>std::size_t</code> の食い違いが未定義動作を招き、<code>fclose</code> 忘れが記述子リークにつながります。<code>fast_io</code> は型をコンパイル時に検証し、RAII で確実に閉じます。</p>
<ul>
  <li><strong>書式指定子と型の不一致ゼロ：</strong><code>int</code>、<code>std::uint64_t</code>、<code>double</code>、<code>std::string_view</code> をそのまま <code>io::println</code> や <code>io::scan</code> へ渡せます。</li>
  <li><strong>文字列とポインタアドレスを明確に区別：</strong>生の <code>char const*</code> 変数は、テキストなら <code>mnp::os_c_str(ptr)</code>、アドレス表示なら <code>mnp::pointervw(ptr)</code> を明示します。</li>
  <li><strong>型安全なオープンモード：</strong><code>"rb"</code>・<code>"wb"</code>・<code>"ab"</code>・<code>"r+"</code> の代わりに <code>fast_io::open_mode::in</code>、<code>out | trunc</code>、<code>app</code>、<code>in | out</code> を使います。</li>
</ul>

<div class="callout tip">
  <p class="callout-title">古い fast_io::concat ではなく fast_io::concat_std を使う</p>
  <p>古い記事にある <code>fast_io::concat(...)</code> は非推奨です。<code>std::string</code> を作る場合は <code>fast_io::concat_std(...)</code>、<code>fast_io::string</code> を作る場合は <code>fast_io::concat_fast_io(...)</code> を使ってください。また <code>&lt;string&gt;</code> は <code>&lt;fast_io.h&gt;</code> より先に書きます。</p>
</div>

<h2 id="from-fmt">4. <code>{fmt}</code> / <code>std::format</code> からの移行（<code>&lt;fast_io_format/format.h&gt;</code>）</h2>
<p>多くの場面では値と <code>mnp::*</code> を直接 <code>io::println</code> や <code>fast_io::concat_std</code> に並べるのが最も簡潔ですが、<code>{}</code> や <code>%</code> の書式記法を使いたい場合は <code>&lt;fast_io_format/format.h&gt;</code> を含めるとコンパイル時 <code>fast_io::fmt</code> が使えます。</p>
<ul>
  <li><strong>中括弧文法：</strong><code>fast_io::fmt::print&lt;"{}:{:#x}\n"&gt;(host, code)</code> と <code>fast_io::fmt::concat_std&lt;"{}-{}"&gt;(a, b)</code>。</li>
  <li><strong>型安全なパーセント文法：</strong><code>fast_io::fmt::printf&lt;"%s:%04d\n"&gt;(name, id)</code> は可変長引数を使わずコンパイル時に全指定子を検証します。</li>
  <li><strong>テンプレート引数渡しのみ許可：</strong>書式文字列は必ず <code>&lt;"..."&gt;</code> に渡します。<code>fmt::print("{}", x)</code> のような関数引数渡しはコンパイル時に禁止されています。</li>
</ul>

<h2 id="api-migration">5. 主な置き換え関数とパラメータ</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 型安全な出力・入力・連結（<string> + <fast_io.h>）：
void        fast_io::io::println(Args &&...args);
void        fast_io::io::scan(Targets &&...targets);
std::string fast_io::concat_std(Args &&...args);

// 任意のコンパイル時書式フロントエンド（<fast_io_format/format.h>）：
template <basic_fixed_string Fmt, typename... Args>
void        fast_io::fmt::print(Args &&...args);

template <basic_fixed_string Fmt, typename... Args>
void        fast_io::fmt::printf(Args &&...args);

template <basic_fixed_string Fmt, typename... Args>
std::string fast_io::fmt::concat_std(Args &&...args);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別</th><th>意味と有効な値</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>Fmt</code></td><td>コンパイル時書式テンプレート引数</td><td><code>&lt;...&gt;</code> 内に書く書式リテラル。<code>fmt::print</code> / <code>fmt::concat_std</code> は <code>{}</code>/<code>{:#x}</code>/<code>{:d}</code>、<code>fmt::printf</code> は <code>%s</code>/<code>%d</code>/<code>%#X</code>。</td><td>コンパイル時に解析・検証されます。実行時の文字列引数は受け付けません。</td></tr>
      <tr><td><code>args...</code></td><td>出力 / 書式引数</td><td>省略可能な先頭の出力ストリーム（文字幅が一致するもの）と、出力する値または <code>mnp::*</code> 修飾子。</td><td><code>io::println</code> は末尾に <code>'\n'</code> を付けます。<code>fmt::print</code>/<code>printf</code> は <code>Fmt</code> 内に <code>\n</code> を書きます。</td></tr>
      <tr><td><code>targets...</code></td><td>スキャン先変数</td><td>省略可能な先頭の入力ストリーム（<code>ibuf_file</code>、<code>ibuffer_view</code> 等）と書き込み先変数または <code>mnp::line_get(s)</code>。</td><td>EOF や構文エラー時は <code>fast_io::error</code> を送出します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>print</code>/<code>println</code>/<code>printf</code>/<code>scan</code> は <code>void</code>、<code>fast_io::concat_std</code> と <code>fast_io::fmt::concat_std</code> は完全な <code>std::string</code>。</div>
  <div class="throws"><strong>例外：</strong>I/O 失敗や <code>io::scan</code> の解析失敗時は <code>fast_io::error</code>、文字列確保失敗時はメモリアロケーション例外を送出します。</div>
</div>
</div>

<h2 id="compiled-migration">6. コンパイル・実行確認済みの移行サンプル</h2>
<p><code>io::println</code>、<code>mnp::*</code>、<code>fast_io::concat_std</code>、コンパイル時 <code>fmt::print</code> / <code>fmt::printf</code> / <code>fmt::concat_std</code>、<code>io::scan</code> をまとめて動かした例です（<code>g++ -std=c++26 -O2 -Wall -Wextra -I include -pthread</code> で確認済み）：</p>
<script type="text/x-code" data-lang="cpp" data-title="migrating_demo.cc">
#include <array>
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_dsal/string.h>
#include <fast_io_format/format.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace fmt = fast_io::fmt;

int main()
{
	int port{8080};
	double ratio{0.875};
	std::string host{"localhost"};

	io::println("connect ", host, ":", port, " ratio=", mnp::fixed(ratio, 2), " flags=", mnp::hex0x(0x2a));
	auto s1 = fast_io::concat_std(host, ":", port, " flags=", mnp::hex0xupper(0x2a));
	io::println("concat_std: ", s1);

	fmt::print<"fmt::print -> {}:{:d} hex={:#x}\n">(host, port, 42);
	fmt::printf<"fmt::printf -> %s:%d hex=%#X\n">(host, port, 42);
	auto s2 = fmt::concat_std<"{}:{}">("127.0.0.1", port);
	io::println("fmt::concat_std: ", s2);

	std::string_view input_sv{"  1024 3.25 ready"};
	fast_io::ibuffer_view ibv{input_sv};
	int a{};
	double b{};
	std::string status;
	io::scan(ibv, a, b, status);
	io::println("scanned: a=", a, " b=", b, " status=", status);
}
</script>
<script type="text/x-code" data-lang="text" data-title="実際の出力">
connect localhost:8080 ratio=0.88 flags=0x2a
concat_std: localhost:8080 flags=0X2A
fmt::print -> localhost:8080 hex=0x2a
fmt::printf -> localhost:8080 hex=0X2A
fmt::concat_std: 127.0.0.1:8080
scanned: a=1024 b=3.25 status=ready
</script>

<div class="callout note">
  <p class="callout-title">内部の仕組みを知りたい方へ</p>
  <p>続いて <a href="#/tut-output">出力 (io::print)</a> や <a href="#/tut-format">書式修飾子 (mnp::*)</a> をご覧ください。コンパイル時書式文字列がどのように型付き出力へ変換されるかや、既存の <code>FILE*</code> / <code>std::streambuf</code> との相互運用については <a href="#/print">Print ディスパッチ</a> と <a href="#/legacy">FILE* / iostream 連携</a> を参照できます。</p>
</div>
`
});
