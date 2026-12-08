FIO.page('ja', 'legacy', {
  title: 'FILE* / iostream 連携',
  lead: 'c_file、c_io_observer、c_stdin/c_stdout/c_stderr、filebuf_file、filebuf_io_observer を用い、既存の C FILE* API や C++ iostream / std::filebuf コードベースと共存しながら段階的に高速な fast_io 入出力へ移行します。',
  badges: [
    { text: 'ユーザーガイド', kind: 'ok' },
    { text: 'C / C++ 標準ライブラリ連携', kind: 'info' }
  ],
  html: String.raw`
<h2 id="c-file-interop">1. C の <code>FILE*</code> との連携：<code>c_file</code> と <code>c_io_observer</code></h2>
<p>既存のアプリケーションを段階的に <code>fast_io</code> へ移行する場合や、<code>std::FILE*</code> しか受け取らないサードパーティ製 C ライブラリと連携する場合は、<code>&lt;fast_io.h&gt;</code>（<code>c_file</code> / <code>c_io_observer</code> を提供）または <code>&lt;fast_io_legacy.h&gt;</code>（C と C++ <code>filebuf</code> の両方をサポート）をインクルードします。<code>fast_io::c_file</code> は <code>std::FILE*</code> を所有して <code>.fp</code> メンバで公開し、<code>fast_io::c_io_observer</code> はすでに開かれた外部の <code>std::FILE*</code> を所有権なしでラップします。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::c_file cf(path_or_temp, open_mode...);
fast_io::c_io_observer obs{existing_fp};

// 標準 C ストリーム監視子（バッファ付き C stdin / stdout / stderr に対応）：
auto in_obs  = fast_io::c_stdin();
auto out_obs = fast_io::c_stdout();
auto err_obs = fast_io::c_stderr();
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>path_or_temp</code></td><td>パスまたは <code>fast_io::io_temp</code></td><td>ファイルパス文字列、<code>at(dir)</code> によるディレクトリ相対パス、または一時ファイルタグ <code>fast_io::io_temp</code>。</td><td>開いた後は <code>cf.fp</code> 経由で生の <code>FILE*</code> を取り出して <code>std::fprintf</code> や <code>std::fflush</code> へそのまま渡せます。</td></tr>
      <tr><td><code>open_mode...</code></td><td>省略可能なモードと権限</td><td><code>fast_io::open_mode</code> ビットマスクおよび省略可能な <code>fast_io::perms</code> 権限。</td><td>既定はバイナリ互換モードで開きます。C のテキスト改行変換が必要なときのみ <code>open_mode::text</code> を指定してください。</td></tr>
      <tr><td><code>existing_fp</code></td><td><code>std::FILE*</code></td><td>開かれている非 null の C ストリームポインタ（既存の C ライブラリから受け取ったハンドルや <code>cf.fp</code> など）。</td><td><code>c_io_observer</code> は所有権を取らないため、スコープを抜けても <code>std::fclose</code> を呼び出しません。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>所有型 <code>c_file</code> または軽量非所有の <code>c_io_observer</code> を構築します。どちらも <code>io::print</code>・<code>io::println</code>・<code>io::scan</code>・<code>io::transmit</code> にそのまま使用できます。</div>
  <div class="throws"><strong>例外：</strong><code>c_file</code> のオープンに失敗すると <code>fast_io::error</code> を送出します。監視子 <code>c_io_observer</code> や標準ストリーム取得関数は <code>noexcept</code> です。</div>
</div>
</div>

<div class="callout tip">
  <p class="callout-title">ヒント：C stdio と <code>fast_io</code> を切り替える前にフラッシュする</p>
  <p><code>fast_io::c_io_observer</code> は高速化のために <code>FILE*</code> 内部のバッファポインタへ直接読み書きします。同じストリームに対して <code>io::println(cf, ...)</code> と <code>std::fprintf(cf.fp, ...)</code> を交互に呼び出す場合や、<code>std::rewind(cf.fp)</code> でファイル先頭へ戻す前には必ず <code>std::fflush(cf.fp)</code> を呼び出し、C 標準ライブラリ側の状態を同期させてください。</p>
</div>

<h2 id="filebuf-interop">2. C++ <code>std::filebuf</code> / <code>std::fstream</code> との連携：<code>filebuf_file</code> と <code>filebuf_io_observer</code></h2>
<p>既存の C++ 標準ストリーム（<code>std::istream</code>・<code>std::ostream</code>・<code>std::iostream</code>・<code>std::fstream</code>）とシームレスに連携するには、<code>&lt;fast_io_legacy.h&gt;</code> をインクルードします（ソース内で <code>std::fstream</code> 等を使う場合は <code>&lt;fstream&gt;</code> と <code>&lt;iostream&gt;</code> をそれより前に記述してください）。<code>fast_io::filebuf_file</code> は <code>.fb</code> メンバとして <code>std::filebuf*</code> を所有しており、そのまま <code>std::iostream</code> に結び付けたり <code>std::fstream</code> へムーブしたりできます。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::filebuf_file fbf(path_or_temp, open_mode...);

// パターン A：std::iostream を直接 fbf.fb に結び付ける
std::iostream bound_stream(fbf.fb);

// パターン B：開いた filebuf_file を std::fstream へムーブし、filebuf_io_observer で高速操作する
std::fstream fs;
*fs.rdbuf() = std::move(*fbf.fb);
fast_io::filebuf_io_observer obs{fs.rdbuf()};
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>path_or_temp</code></td><td>パスまたは <code>fast_io::io_temp</code></td><td>ファイルパス、<code>at(dir)</code> 相対パス、または <code>fast_io::io_temp</code>。</td><td><code>fast_io</code> 側で一時ファイルや POSIX/Win32 詳細フラグ・権限を設定して開いた後、そのまま <code>std::iostream</code> へ渡せます。</td></tr>
      <tr><td><code>open_mode...</code></td><td>省略可能なモードと権限</td><td><code>fast_io::open_mode</code> ビットマスクと省略可能な <code>fast_io::perms</code>。</td><td><code>fast_io</code> の標準的なオープン規則に従って開き、<code>std::filebuf</code> へ接続します。</td></tr>
      <tr><td><code>fbf.fb</code> / <code>fs.rdbuf()</code></td><td><code>std::filebuf*</code></td><td><code>filebuf_io_observer</code> が参照する具象 <code>std::filebuf*</code> ポインタ。</td><td>注意：基底クラス <code>std::streambuf*</code> ではなく、必ず具象の <code>std::filebuf*</code>（<code>fbf.fb</code> や <code>std::fstream::rdbuf()</code>）を渡してください。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>所有型 <code>filebuf_file</code> または非所有の <code>filebuf_io_observer</code> を返し、<code>io::print</code>・<code>io::println</code>・<code>io::scan</code>・<code>io::transmit</code> と組み合わせて使えます。</div>
  <div class="throws"><strong>例外：</strong><code>filebuf_file</code> のオープン失敗時に <code>fast_io::error</code> を送出します。<code>filebuf_io_observer</code> の構築は <code>noexcept</code> です。</div>
</div>
</div>

<h2 id="layer-conversion">3. 段階的移行のための連携ラッパー早見表</h2>
<p>大規模な既存 C/C++ コードベースでボトルネックになっている入出力箇所だけを少しずつ置き換える場合、呼び出し元を全面修正せずに以下の対応で組み合わせられます：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>既存コードの API 形態</th><th>推奨する連携ラッパー</th><th>混在利用・同期時の注意点</th></tr></thead>
  <tbody>
    <tr><td><code>FILE*</code> を受け取る C 関数（<code>fprintf</code>、画像・圧縮などの C ライブラリ）</td><td><code>fast_io::c_file</code> / <code>c_io_observer</code></td><td><code>cf.fp</code> をそのまま渡し、<code>fast_io</code> の <code>io::scan</code> や <code>std::rewind</code> へ切り替える前に <code>std::fflush(cf.fp)</code> を実行します。</td></tr>
    <tr><td>標準出力・標準エラー・標準入力（コンソール <code>stdout</code> / <code>stderr</code> / <code>stdin</code>）</td><td><code>c_stdout()</code> / <code>c_stderr()</code> / <code>c_stdin()</code></td><td>C の標準ストリームバッファをそのまま共有するため、既存の <code>printf</code> と出力順序が崩れません。</td></tr>
    <tr><td><code>std::istream&amp;</code> や <code>std::ostream&amp;</code> を受け取る既存関数</td><td><code>filebuf_file</code> + <code>std::iostream(fbf.fb)</code></td><td><code>fast_io</code> でファイルを開いたあと <code>fbf.fb</code> を渡し、読み書きを切り替える際に <code>stream.flush()</code> を呼びます。</td></tr>
    <tr><td>既存の <code>std::fstream</code> / <code>std::ifstream</code> / <code>std::ofstream</code></td><td><code>filebuf_io_observer{fs.rdbuf()}</code></td><td>既存のストリーム変数と所有権を維持したまま、重いパース・フォーマットループだけを <code>fast_io</code> 化できます。</td></tr>
  </tbody>
</table>
</div>

<h2 id="compiled-example">4. コンパイル＆実行済みサンプル</h2>
<p><code>g++ -std=c++26 -O2 -I include -pthread</code> でコンパイル・実行して確認済みです：</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_legacy_demo.cc">
#include <cstdio>
#include <fstream>
#include <iostream>
#include <string>
#include <fast_io_legacy.h>

namespace io = fast_io::io;

int main()
{
	// 1. C FILE* interoperability: c_file, c_io_observer & c_stdout()
	{
		fast_io::c_file cf(fast_io::io_temp);
		io::println(cf, "from_c_file ", 11);
		std::fflush(cf.fp);
		std::fprintf(cf.fp, "from_fprintf %d\n", 22);
		std::fflush(cf.fp);

		std::rewind(cf.fp);
		fast_io::c_io_observer obs{cf.fp};
		std::string s1, s2;
		int n1{}, n2{};
		io::scan(obs, s1, n1, s2, n2);
		io::println(fast_io::c_stdout(), "c_file: ", s1, "=", n1, ", ", s2, "=", n2);
	}

	// 2. C++ std::filebuf / iostream interop: bind std::iostream to filebuf_file
	{
		fast_io::filebuf_file fbf(fast_io::io_temp);
		std::iostream stream(fbf.fb);
		io::println(fbf, "fast_io_line ", 101);
		stream << "iostream_line " << 202 << '\n';
		stream.flush();

		stream.seekg(0);
		fast_io::filebuf_io_observer fb_obs{fbf.fb};
		std::string k1, k2;
		int v1{}, v2{};
		io::scan(fb_obs, k1, v1, k2, v2);
		io::println("filebuf_bound: ", k1, "=", v1, ", ", k2, "=", v2);
	}

	// 3. Moving an opened filebuf_file into std::fstream + using filebuf_io_observer
	{
		fast_io::filebuf_file fbf(fast_io::io_temp);
		std::fstream fs;
		*fs.rdbuf() = std::move(*fbf.fb);
		fast_io::filebuf_io_observer obs{fs.rdbuf()};
		io::println(obs, "moved_ok ", 303);
		fs << "stream_tail " << 404 << '\n';
		fs.flush();

		fs.seekg(0);
		std::string a, b;
		int x{}, y{};
		io::scan(obs, a, x, b, y);
		io::println("filebuf_moved: ", a, "=", x, ", ", b, "=", y);
	}
}
</script>
<script type="text/x-code" data-lang="text" data-title="実測出力（標準出力）">
c_file: from_c_file=11, from_fprintf=22
filebuf_bound: fast_io_line=101, iostream_line=202
filebuf_moved: moved_ok=303, stream_tail=404
</script>

<div class="callout note">
  <p class="callout-title">内部の仕組みを知りたい方へ</p>
  <p><code>fast_io</code> の 6 層ファイル構造（<code>wine_file</code>・<code>nt_file</code>・<code>win32_file</code>・<code>posix_file</code>・<code>c_file</code>・<code>filebuf_file</code>）が内部のバッファポインタへ直接アクセスしつつ安全に階層変換される仕組みについては <a href="#/device-layers">6 層ファイルスタックとハンドル変換</a> をご覧ください。</p>
</div>
`
});
