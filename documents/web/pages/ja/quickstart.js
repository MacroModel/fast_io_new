FIO.page('ja', 'quickstart', {
  title: 'クイックスタート',
  lead: '最初の完全な fast_io プログラムを順を追って作成します。ヘッダーの記述順、端末への出力、io::scan による入力読取、obuf_file / ibuf_file / io_temp によるファイル操作、fast_io::error の例外処理を学びます。',
  badges: [
    { text: 'ステップバイステップ', kind: 'ok' },
    { text: 'ファイル・コンソール', kind: 'info' }
  ],
  html: String.raw`
<h2 id="include-order">1. ヘッダーのインクルード順を押さえる</h2>
<p><code>main()</code> を書き始める前に 1 つだけ約束事があります。<code>fast_io</code> と組み合わせて使いたい標準ライブラリヘッダー（特に <code>&lt;string&gt;</code> と <code>&lt;string_view&gt;</code>）は、必ず <code>&lt;fast_io.h&gt;</code> より<strong>上</strong>に書いてください。バッファ付きファイル型（<code>obuf_file</code> や <code>ibuf_file</code>）を使う場合は <code>&lt;fast_io_device.h&gt;</code> も追加します。</p>
<script type="text/x-code" data-lang="cpp" data-title="推奨するインクルード順">
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
</script>

<div class="callout warn">
  <p class="callout-title">&lt;string&gt; は &lt;fast_io.h&gt; より先に include する</p>
  <p><code>&lt;fast_io.h&gt;</code> を <code>&lt;string&gt;</code> より先に書くと、<code>fast_io</code> が <code>std::string</code> を認識できず、出力・読取時にコンパイルエラーになります。先頭に <code>&lt;string&gt;</code> を置けば自動的に有効になります。</p>
</div>

<h2 id="hello-io">2. ステップ 1：コンソールと標準エラー出力（<code>io::print</code> / <code>io::println</code> / <code>io::perrln</code>）</h2>
<p><code>fast_io::io::println(...)</code> で文字列・整数・浮動小数点数などをまとめて標準出力へ書き出して改行でき、診断メッセージは <code>fast_io::io::perrln(...)</code> で標準エラーへ出力できます。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::io::print(Args &&...args);
void fast_io::io::println(Args &&...args);
void fast_io::io::perrln(Args &&...args);

// 出力先を明示する場合：第 1 引数にストリームやファイルを取る
void fast_io::io::println(OutStream &&out, Args &&...args);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別</th><th>意味と有効な指定</th><th>既定動作・補足</th></tr></thead>
    <tbody>
      <tr><td><code>out</code></td><td>出力ストリーム / ファイル</td><td>省略可能な第 1 引数。<code>obuf_file</code>、<code>native_file</code>、<code>fast_io::out()</code>、<code>fast_io::err()</code> などを指定します。</td><td>省略時は <code>print</code>/<code>println</code> が標準出力、<code>perrln</code> が標準エラーへ書き込みます。</td></tr>
      <tr><td><code>args...</code></td><td>出力対象の引数</td><td>0 個以上の値（整数、小数、<code>std::string</code>、文字列リテラル、<code>mnp::*</code> 書式修飾子）。</td><td>左から順に出力され、<code>println</code> と <code>perrln</code> は末尾に <code>'\n'</code> を 1 つ追加します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>void</code>。<code>obuf_file</code> などではメモリバッファを経由し、<code>fast_io::out()</code> や <code>perrln</code> では追加バッファなしで直接出力します。</div>
  <div class="throws"><strong>例外：</strong>OS への書き込みやフラッシュに失敗した場合は <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<h2 id="scan-input">3. ステップ 2：<code>io::scan</code> で入力を読み取る</h2>
<p><code>fast_io::io::scan</code> は標準入力（または明示した入力ストリーム）から空白区切りの値を読み取り、変数へ直接格納します。<code>%d</code> や <code>%lf</code> のような書式文字列は不要で、読み取り失敗を見逃すこともありません。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::io::scan(Targets &&...targets);
void fast_io::io::scan(InStream &&in, Targets &&...targets);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別</th><th>意味と有効な指定</th><th>既定動作・補足</th></tr></thead>
    <tbody>
      <tr><td><code>in</code></td><td>入力ストリーム / ファイル</td><td>省略可能な第 1 引数。<code>ibuf_file</code>、<code>ibuffer_view</code>、<code>fast_io::in()</code>、<code>fast_io::c_stdin()</code> などを渡します。</td><td>省略時は標準入力から読み取ります。</td></tr>
      <tr><td><code>targets...</code></td><td>書き込み先の変数・補助オブジェクト</td><td><code>int</code>、<code>double</code>、<code>std::string</code> などの変数、または <code>mnp::line_get(s)</code> や <code>mnp::hex_get(x)</code> などの修飾子。</td><td>各トークンの前の空白は自動でスキップされ、<code>std::string</code> は次の空白文字で止まります。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>void</code>。読み取った値は引数へ直接代入されます。</div>
  <div class="throws"><strong>例外：</strong>入力終端（<code>parse_code::end_of_file</code>）、構文エラー（<code>parse_code::invalid</code>）、または数値オーバーフロー（<code>parse_code::overflow</code>）時に <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<script type="text/x-code" data-lang="cpp" data-title="標準入力からの読み取り（echo 'Bob 3' | ./app）">
#include <string>
#include <fast_io.h>

int main()
{
	using namespace fast_io::io;
	std::string name;
	int count{};
	scan(name, count);
	println("Hello, ", name, "! items=", count);
}
</script>
<script type="text/x-code" data-lang="text" data-title="実際の出力（stdin = 'Bob 3\n'）">
Hello, Bob! items=3
</script>

<h2 id="files-temp">4. ステップ 3：ファイルの読み書き（<code>obuf_file</code>・<code>ibuf_file</code>・<code>native_file</code>・<code>io_temp</code>）</h2>
<p>普段のファイル入出力にはバッファ付きの <code>fast_io::obuf_file</code>（出力）と <code>fast_io::ibuf_file</code>（入力）を使います。無バッファの直接制御や、クローズ時に自動で消去される OS 管理の匿名一時ファイルが必要な場合は <code>fast_io::native_file</code> と <code>fast_io::io_temp</code> を使います。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 主なファイルコンストラクタ（RAII：スコープを抜けると自動フラッシュ・クローズ）：
fast_io::obuf_file out_file(filename, fast_io::open_mode om = fast_io::open_mode::out,
                            fast_io::perms pm = static_cast<fast_io::perms>(436));
fast_io::ibuf_file in_file(filename, fast_io::open_mode om = fast_io::open_mode::in,
                           fast_io::perms pm = static_cast<fast_io::perms>(436));
fast_io::native_file temp_file(fast_io::io_temp);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / 指定値</th><th>意味</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>filename</code></td><td>文字列リテラル、<code>std::string</code>、<code>u8string</code>、または <code>mnp::os_c_str(ptr)</code></td><td>開く／作成するファイルのパス。</td><td>生の <code>char const*</code> 変数を渡す場合は <code>mnp::os_c_str(ptr)</code> で明示ラップします。</td></tr>
      <tr><td><code>om</code></td><td><code>fast_io::open_mode</code> ビットフラグ</td><td><code>|</code> で組み合わせ：<code>in</code>（読取）、<code>out</code>（書込）、<code>app</code>（追記）、<code>trunc</code>（内容消去）、<code>creat</code>（新規作成）、<code>excl</code>（既存なら失敗）、<code>text</code>。</td><td><code>obuf_file</code> は自動で <code>out</code> を、<code>ibuf_file</code> は自動で <code>in</code> を付与します。</td></tr>
      <tr><td><code>pm</code></td><td><code>fast_io::perms</code></td><td>ファイル新規作成時の POSIX パーミッション。</td><td>既定値は <code>0644</code>（10 進 <code>436</code>）です。</td></tr>
      <tr><td><code>io_temp</code></td><td><code>fast_io::io_temp_t</code> タグ</td><td>OS が管理する匿名の一時ファイルを作成します。</td><td>オブジェクトの破棄時に自動削除されるため、パス指定や後始末が不要です。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>ハンドルを所有する RAII ファイルオブジェクト。出力バッファはデストラクタで自動的にフラッシュされます。</div>
  <div class="throws"><strong>例外：</strong>ファイルが開けない・作成できない・権限がない場合に <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<h2 id="error-handling">5. ステップ 4：<code>try</code> / <code>catch (fast_io::error)</code> でエラーを扱う</h2>
<p><code>fast_io</code> は実行時エラーをすべて軽量な例外型 <code>fast_io::error</code> で通知します。ファイルオープンや入力読取を <code>try</code> / <code>catch</code> で囲みます。</p>
<ol class="steps">
  <li><strong>OS エラー内容をそのまま出力：</strong>捕捉した <code>fast_io::error</code> を <code>io::perrln(e)</code> に渡すと、OS のエラー説明（例：<code>No such file or directory</code>）を表示できます。</li>
  <li><strong>スキャン失敗の種別を判定：</strong><code>io::scan</code> の例外は <code>e == fast_io::parse_code::end_of_file</code>、<code>fast_io::parse_code::invalid</code>、<code>fast_io::parse_code::overflow</code> で比較できます。</li>
  <li><strong>例外を投げずにメモリ文字を解析したい場合：</strong><a href="#/tut-input"><code>io::parse_by_scan</code></a> を使うと戻り値のコードで判定できます。</li>
</ol>

<h2 id="walkthrough">6. 完結したクイックスタート例（コンパイル・実行確認済み）</h2>
<p>バッファ付きファイルへの書き込み・読み戻し・EOF 例外の捕捉・<code>io_temp</code> 一時ファイル・存在しないファイル時のエラー処理までを通しで動かした例です（<code>g++ -std=c++26 -O2 -Wall -Wextra -I include -pthread</code> で検証済み）：</p>
<script type="text/x-code" data-lang="cpp" data-title="quickstart_demo.cc">
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

int main()
{
	// 1. バッファ付きファイルへ構造化テキストを書き込む（スコープ終了時に自動フラッシュ＆クローズ）
	{
		fast_io::obuf_file out_file{"scores.txt", fast_io::open_mode::out | fast_io::open_mode::trunc};
		io::println(out_file, "Alice ", 98.5, " ", 7);
	}

	// 2. io::scan でファイルから値を読み戻す
	{
		fast_io::ibuf_file in_file{"scores.txt"};
		std::string name;
		double score{};
		int rank{};
		io::scan(in_file, name, score, rank);
		io::println("Loaded -> name=", name, " score=", score, " rank=", rank);

		// EOF を超えて読もうとすると parse_code::end_of_file に一致する fast_io::error を送出
		try
		{
			int extra{};
			io::scan(in_file, extra);
		}
		catch (fast_io::error e)
		{
			io::println("EOF caught: ", mnp::boolalpha(e == fast_io::parse_code::end_of_file));
		}
	}

	// 3. io_temp で OS 管理の匿名一時ファイルを作成して再利用する
	fast_io::native_file scratch{fast_io::io_temp};
	io::println(scratch, "session=", 2026);
	std::string dumped;
	io::pscan(scratch, 0, mnp::whole_get(dumped));
	io::print("io_temp read back: ", dumped);

	// 4. ファイルオープン失敗時のエラーを捕捉
	try
	{
		fast_io::ibuf_file missing{"missing_config.txt"};
	}
	catch (fast_io::error e)
	{
		io::perrln("Open failed: ", e);
	}
}
</script>
<script type="text/x-code" data-lang="text" data-title="実際の出力（stdout + stderr）">
Loaded -> name=Alice score=98.5 rank=7
EOF caught: true
io_temp read back: session=2026
Open failed: No such file or directory
</script>

<div class="callout note">
  <p class="callout-title">内部の仕組みを知りたい方へ</p>
  <p>ユーザーガイドの次のステップとして <a href="#/tut-output">出力 (io::print)</a> や <a href="#/tut-input">入力の読み取り (io::scan)</a> をご覧ください。仮想関数を使わずにコンパイル時へ最適経路を選ぶ仕組みに興味がある方は <a href="#/cdp-intro">コンセプト駆動プログラミング (CDP)</a> へどうぞ。</p>
</div>
`
});
