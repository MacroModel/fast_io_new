FIO.page('ja', 'tut-files', {
  title: 'ファイルの開閉と管理',
  lead: 'obuf_file、ibuf_file、iobuf_file、native_file によるバッファ付き／非バッファのファイル開閉、fast_io::open_mode フラグの組み合わせ、自動削除される fast_io::io_temp 一時ファイル、サイズ・権限管理、at() を使った安全なディレクトリ走査を解説します。',
  badges: [
    { text: 'ユーザーガイド', kind: 'ok' },
    { text: 'ファイルとディレクトリ管理', kind: 'info' }
  ],
  html: String.raw`
<h2 id="opening-files">1. ファイルハンドル型の選び方</h2>
<p><code>fast_io</code> では、ユーザー空間バッファ付きのストリームラッパーと、バッファなしのネイティブ OS ハンドルが明確に分離されています。基本ヘッダーとして <code>&lt;fast_io.h&gt;</code> と <code>&lt;fast_io_device.h&gt;</code> をインクルードし（標準文字列を使う場合は <code>&lt;string&gt;</code> や <code>&lt;string_view&gt;</code> を必ず <code>&lt;fast_io.h&gt;</code> より前に記述してください）、用途に合わせて型を選択します：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>型名</th><th>バッファリング</th><th>主な用途</th><th>カーソルと所有権</th></tr></thead>
  <tbody>
    <tr><td><code>fast_io::obuf_file</code></td><td>出力バッファ付き（メモリ上）</td><td>ログの連続追記、レポート出力、整形テキストの一括書き込み</td><td>OS ハンドルを所有し、バッファ満杯・<code>.close()</code>・スコープ離脱時のデストラクタで自動フラッシュします。</td></tr>
    <tr><td><code>fast_io::ibuf_file</code></td><td>入力バッファ付き（先読みメモリ）</td><td>行単位の読み取り、<code>io::scan</code> によるトークン解析、大容量ファイルの順次スキャン</td><td>OS ハンドルを所有し、まとまったブロック単位で先読みしてシステムコール回数を抑えます。</td></tr>
    <tr><td><code>fast_io::iobuf_file</code></td><td>入出力両方にバッファ付き</td><td>作業用スクラッチファイルや <code>io_temp</code> 一時ファイルでの読み書き両用</td><td>書き込みから読み込みへ切り替える際は、出力バッファをフラッシュして内部の <code>.handle</code> を先頭へ巻き戻します。</td></tr>
    <tr><td><code>fast_io::native_file</code></td><td>非バッファ（OS 直接呼び出し）</td><td>任意位置アクセス（<code>pprint</code> / <code>pscan</code>）、境界付きファイル領域、最小遅延の即時書き込み</td><td>POSIX fd や Win32/NT ハンドルを中間バッファなしで直接保持します。</td></tr>
  </tbody>
</table>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
// パス指定で開く（既定値：ibuf_file -> open_mode::in、obuf_file -> open_mode::out）
fast_io::obuf_file out(Path const &path, fast_io::open_mode om = fast_io::open_mode::out,
                       fast_io::perms pm = static_cast<fast_io::perms>(436));
fast_io::ibuf_file in(Path const &path, fast_io::open_mode om = fast_io::open_mode::in,
                      fast_io::perms pm = static_cast<fast_io::perms>(436));
fast_io::native_file raw(Path const &path, fast_io::open_mode om,
                         fast_io::perms pm = static_cast<fast_io::perms>(436));

// 開いたディレクトリ基準の相対オープンと自動削除される一時ファイル
fast_io::obuf_file at_out(fast_io::at(dir), Path const &rel, fast_io::open_mode om = fast_io::open_mode::out,
                          fast_io::perms pm = static_cast<fast_io::perms>(436));
fast_io::iobuf_file tmp(fast_io::io_temp);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>path</code> / <code>rel</code></td><td>パス文字列 / ビュー</td><td>ファイルシステムパス（<code>char const *</code>、<code>std::string_view</code>、<code>u8</code>/<code>u16</code>/<code>u32</code> 文字列、<code>mnp::os_c_str</code> など）。</td><td><code>fast_io::at(dir)</code> と併用すると、<code>rel</code> はその開かれた <code>dir_file</code> 相対で OS の <code>*at</code> 系呼び出しにより解決されます。</td></tr>
      <tr><td><code>om</code></td><td><code>fast_io::open_mode</code></td><td><code>|</code> で組み合わせたビットマスク（<code>in</code>、<code>out</code>、<code>app</code>、<code>trunc</code>、<code>excl</code>、<code>creat</code> など）。</td><td><code>obuf_file</code> は既定 <code>out</code>、<code>ibuf_file</code> は既定 <code>in</code>、<code>native_file</code> は用途に応じて明示指定します。</td></tr>
      <tr><td><code>pm</code></td><td><code>fast_io::perms</code></td><td>ファイル新規作成時の POSIX 権限（例：<code>perms::owner_read | perms::owner_write</code>）。</td><td>既定値 <code>436</code>（8 進数 <code>0664</code>）はプロセスの <code>umask</code> によりマスクされます。</td></tr>
      <tr><td><code>fast_io::at(dir)</code></td><td>ディレクトリ基準点</td><td>開かれた <code>fast_io::dir_file</code> をラップします（カレントディレクトリなら <code>fast_io::at_fdcwd()</code>）。</td><td>手動でのパス文字列結合による競合やディレクトリトラバーサルを防ぎます。</td></tr>
      <tr><td><code>fast_io::io_temp</code></td><td>一時ファイルタグ</td><td>クローズ時に OS から自動的に削除される匿名の一時ファイルを要求します。</td><td><code>native_file</code>、<code>iobuf_file</code>、<code>obuf_file</code>、<code>c_file</code> で利用できます。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>所有権を持つ RAII ファイルハンドルを構築します。クローズ時のフラッシュ失敗を捕捉したい場合は明示的に <code>.close()</code> を呼び、それ以外はスコープ離脱時に自動で閉じられます。</div>
  <div class="throws"><strong>例外：</strong>OS 側のオープン失敗（ファイル未存在や <code>open_mode::excl</code> 指定時の <code>File exists</code> など）で <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<h2 id="open-mode-flags">2. <code>fast_io::open_mode</code> フラグの組み合わせ</h2>
<p><code>fast_io::open_mode</code> は POSIX と Windows の双方で使える統一ビットマスクです。ネイティブファイルは既定で常にバイナリモードとして開かれます（独立した <code>binary</code> 列挙子は存在せず、テキスト改行変換に対応した層で変換が必要な場合のみ <code>open_mode::text</code> を指定します）。</p>
<div class="table-wrap">
<table>
  <thead><tr><th>フラグ名</th><th>意味</th><th>代表的な組み合わせと動作</th></tr></thead>
  <tbody>
    <tr><td><code>open_mode::in</code></td><td>読み込み用に開く</td><td><code>ibuf_file</code> の既定モード。<code>out</code> と結合すると既存内容を切り詰めずに読み書きできます。</td></tr>
    <tr><td><code>open_mode::out</code></td><td>書き込み用に開く</td><td>書き込み時にファイルが無ければ作成します。既存内容を上書きしたいときは <code>trunc</code> と組み合わせます。</td></tr>
    <tr><td><code>open_mode::app</code></td><td>末尾追記モード</td><td>書き込み前にファイル末尾へ位置づけるため、既存のログを誤って上書きしません。</td></tr>
    <tr><td><code>open_mode::trunc</code></td><td>既存内容を切り詰める</td><td><code>out</code> と併用すると既存ファイルを 0 バイトに縮小して開きます。</td></tr>
    <tr><td><code>open_mode::excl</code> / <code>noreplace</code></td><td>既存ファイルがあれば失敗</td><td><code>out</code>（および/または <code>creat</code>）と組んで排他的なファイル作成・ロック作成を行います。重複時は <code>File exists</code> を送出します。</td></tr>
    <tr><td><code>open_mode::creat</code></td><td>無ければ作成</td><td>カスタムフラグ構成で明示的に POSIX <code>O_CREAT</code> の挙動を指定します。</td></tr>
    <tr><td><code>open_mode::directory</code></td><td>ディレクトリ専用オープン</td><td>対象がディレクトリ以外の場合は即座に失敗します（<code>dir_file</code> が内部的に使用）。</td></tr>
    <tr><td><code>open_mode::direct</code> / <code>sync</code> / <code>dsync</code></td><td>キャッシュ回避と永続化ヒント</td><td>ダイレクト I/O（<code>O_DIRECT</code>）や同期書き込みフラッシュ（<code>O_SYNC</code> / <code>O_DSYNC</code>）を要求します。</td></tr>
    <tr><td><code>open_mode::follow</code> / <code>inherit</code></td><td>シンボリックリンクと子プロセス継承</td><td><code>follow</code> はシンボリックリンクの追跡を許可し、<code>inherit</code> は子プロセスへのハンドル継承を許可します。</td></tr>
    <tr><td><code>open_mode::temporary</code> / <code>text</code></td><td>一時ファイル・テキストモード</td><td><code>temporary</code> は OS の匿名一時記憶を要求し、<code>text</code> は対応層で既定バイナリ設定を解除します。</td></tr>
  </tbody>
</table>
</div>

<h2 id="size-truncate-temp">3. サイズ取得、切り詰め、属性確認と <code>io_temp</code></h2>
<p>パスをもう一度開き直すことなく、開いているハンドルから直接バイトサイズや権限情報を取得したり <code>fast_io::truncate</code> で長さを変更したりできます。<code>fast_io::io_temp</code> を使えば、途中で例外が発生しても OS によって作業ファイルが確実に後片付けされます。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto sz = fast_io::file_size(nf);
auto st = fast_io::status(nf);           // st.size、st.perm などのメタデータを取得
fast_io::truncate(nf, new_size);         // ファイルを厳密に new_size バイトへ縮小または拡張
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>nf</code></td><td>開かれたファイルハンドル / 監視子</td><td><code>native_file</code> や <code>posix_io_observer</code> などのハンドル。</td><td><code>obuf_file</code> への出力直後にサイズを調べる場合は、先にフラッシュまたはクローズしてください。</td></tr>
      <tr><td><code>new_size</code></td><td>符号なし整数（バイト数）</td><td>変更後のファイル長（例：<code>9</code> や <code>4096</code>）。</td><td>現在より小さい場合は末尾を切り落とし、大きい場合はゼロ埋め拡張します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>file_size</code> は現在のバイト長、<code>status</code> は <code>st.size</code> や <code>st.perm</code> を含む状態構造体を返し、<code>truncate</code> は <code>void</code> です。</div>
  <div class="throws"><strong>例外：</strong>メタデータ取得やサイズ変更のシステムコールに失敗した場合に <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<div class="callout tip">
  <p class="callout-title">ヒント：バッファ出力後の読み取りとサイズ確認</p>
  <p><code>obuf_file</code> や <code>iobuf_file</code> に書き込んだデータはバッファが満たされるまでメモリ上に留まります。<code>iobuf_file(fast_io::io_temp)</code> で書き込み後に同じファイルから <code>io::scan</code> で読み戻す場合は、まず <code>fast_io::operations::output_stream_buffer_flush(tmp)</code> でフラッシュし、<code>tmp.handle</code> を先頭へ巻き戻してから読み取ってください。</p>
</div>

<h2 id="directories-at">4. 安全なディレクトリ操作と走査 (<code>dir_file</code> と <code>at()</code>)</h2>
<p>パス文字列を手動連結する代わりに、<code>fast_io::dir_file</code> でディレクトリを開いて <code>fast_io::at(df)</code> を <code>native_mkdirat</code>、<code>native_fchmodat</code>、<code>native_fstatat</code>、<code>native_unlinkat</code> に渡します。エントリ列挙には 1 階層のみを辿る <code>current(at(df))</code> と、配下のサブディレクトリまで再帰的に辿る <code>recursive(at(df))</code> が使えます。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::dir_file df(dir_path);

fast_io::native_mkdirat(dir_at, name);
fast_io::native_fchmodat(dir_at, name, new_perms);
auto fst = fast_io::native_fstatat(dir_at, name);
fast_io::native_unlinkat(dir_at, name, flags); // ファイル削除時は flags 省略、空ディレクトリ削除時は posix_at_flags::removedir

for (auto const &ent : current(fast_io::at(df))) { /* is_dot(ent), type(ent), u8filename(ent) */ }
for (auto const &ent : recursive(fast_io::at(df))) { /* サブディレクトリ内も自動で巡回 */ }
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>dir_path</code></td><td>ディレクトリパス</td><td><code>dir_file</code> で開く既存フォルダのパス。</td><td>別のディレクトリ基準で <code>dir_file sub(at(df), "sub")</code> のように開くことも可能です。</td></tr>
      <tr><td><code>dir_at</code></td><td>ディレクトリアンカー</td><td><code>fast_io::at(df)</code>、またはカレントディレクトリ用の <code>fast_io::at_fdcwd()</code>。</td><td><code>*at</code> 系関数のすべての相対パスはこの基準点から解決されます。</td></tr>
      <tr><td><code>name</code></td><td>相対エントリ名</td><td><code>dir_at</code> 配下の子ファイル名・サブディレクトリ名（または相対パス）。</td><td>エントリの UTF-8 名を出力する際は <code>mnp::code_cvt(u8filename(ent))</code> でラップします。</td></tr>
      <tr><td><code>new_perms</code></td><td><code>fast_io::perms</code></td><td>設定するパーミッション（例：<code>perms::owner_read | perms::owner_write | perms::group_read</code>）。</td><td>親ディレクトリ名変更の影響を受けずに安全に権限を変更できます。</td></tr>
      <tr><td><code>flags</code></td><td><code>fast_io::posix_at_flags</code></td><td><code>native_unlinkat</code> の省略可能フラグ。空ディレクトリを削除する場合は <code>fast_io::posix_at_flags::removedir</code> を指定します。</td><td>通常ファイルやシンボリックリンクの削除では省略します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>native_fstatat</code> は <code>fst.perm</code> や <code>fst.size</code> を持つ状態構造体を返します。<code>current</code> / <code>recursive</code> はディレクトリ要素の範囲を返し、<code>is_dot(ent)</code> で <code>.</code>/<code>..</code> 判定、<code>type(ent)</code> と <code>file_type::directory</code> の比較、<code>u8filename(ent)</code> による UTF-8 ファイル名取得が可能です。</div>
  <div class="throws"><strong>例外：</strong>作成・権限変更・属性取得・オープン・削除のいずれかに失敗すると <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<h2 id="compiled-example">5. コンパイル＆実行済みサンプル</h2>
<p><code>g++ -std=c++26 -O2 -I include -pthread</code> でコンパイル・実行して確認済みです：</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_files_demo.cc">
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace ops = fast_io::operations;

int main()
{
	// 1. Write & append with obuf_file, then read back with ibuf_file
	{
		fast_io::obuf_file out("notes.txt", fast_io::open_mode::out | fast_io::open_mode::trunc);
		io::println(out, "alpha ", 100);
		io::println(out, "beta ", 200);
	}
	{
		fast_io::obuf_file app("notes.txt", fast_io::open_mode::app);
		io::println(app, "gamma ", 300);
	}
	{
		fast_io::ibuf_file in("notes.txt");
		std::string k1, k2, k3;
		int v1{}, v2{}, v3{};
		io::scan(in, k1, v1, k2, v2, k3, v3);
		io::println("read_back: ", k1, "=", v1, " ", k2, "=", v2, " ", k3, "=", v3);
	}

	// 2. Exclusive create fails when file already exists
	bool excl_failed{};
	try
	{
		fast_io::native_file dup("notes.txt", fast_io::open_mode::out | fast_io::open_mode::excl);
	}
	catch (fast_io::error const &e)
	{
		excl_failed = true;
		io::println("excl_error: ", e);
	}

	// 3. Size, truncate, status, permissions
	{
		fast_io::native_file nf("notes.txt", fast_io::open_mode::in | fast_io::open_mode::out);
		auto sz0 = fast_io::file_size(nf);
		fast_io::truncate(nf, 9);
		auto st = fast_io::status(nf);
		io::println("size_before=", sz0, " size_after=", st.size, " perm=", st.perm);
	}

	// 4. Temporary file via fast_io::io_temp (automatically deleted on close)
	{
		fast_io::iobuf_file tmp(fast_io::io_temp);
		io::println(tmp, "temp-record ", 42);
		ops::output_stream_buffer_flush(tmp);
		ops::io_stream_rewind_bytes(tmp.handle);
		std::string tag;
		int id{};
		io::scan(tmp, tag, id);
		io::println("io_temp: ", tag, " -> ", id);
	}

	// 5. Directories, at(), permissions, and traversal
	fast_io::native_mkdirat(fast_io::at_fdcwd(), "sub_dir");
	{
		fast_io::dir_file df("sub_dir");
		{
			fast_io::obuf_file f1(at(df), "a.txt", fast_io::open_mode::out);
			io::println(f1, "hello");
			fast_io::native_mkdirat(at(df), "nested");
			fast_io::obuf_file f2(at(df), "nested/b.log", fast_io::open_mode::out);
			io::println(f2, "world");
		}
		fast_io::native_fchmodat(at(df), "a.txt",
			fast_io::perms::owner_read | fast_io::perms::owner_write | fast_io::perms::group_read);
		auto fst = fast_io::native_fstatat(at(df), "a.txt");
		io::println("a.txt perm=", fst.perm, " size=", fst.size);

		for (auto const &ent : current(at(df)))
		{
			if (is_dot(ent))
			{
				continue;
			}
			io::println("current: ", type(ent) == fast_io::file_type::directory ? "[D] " : "[F] ",
				mnp::code_cvt(u8filename(ent)));
		}
		for (auto const &ent : recursive(at(df)))
		{
			io::println("recursive: ", type(ent) == fast_io::file_type::directory ? "[D] " : "[F] ",
				mnp::code_cvt(u8filename(ent)));
		}
		fast_io::native_unlinkat(at(df), "nested/b.log");
		fast_io::native_unlinkat(at(df), "nested", fast_io::posix_at_flags::removedir);
		fast_io::native_unlinkat(at(df), "a.txt");
	}
	fast_io::native_unlinkat(fast_io::at_fdcwd(), "sub_dir", fast_io::posix_at_flags::removedir);
	fast_io::native_unlinkat(fast_io::at_fdcwd(), "notes.txt");
	io::println("excl_failed=", excl_failed);
}
</script>
<script type="text/x-code" data-lang="text" data-title="実測出力（標準出力）">
read_back: alpha=100 beta=200 gamma=300
excl_error: File exists
size_before=29 size_after=9 perm=rw-rw-r--
io_temp: temp-record -> 42
a.txt perm=rw-r----- size=6
current: [D] nested
current: [F] a.txt
recursive: [D] nested
recursive: [F] b.log
recursive: [F] a.txt
excl_failed=1
</script>

<div class="callout note">
  <p class="callout-title">内部の仕組みを知りたい方へ</p>
  <p>次のユーザーガイド：<a href="#/tut-positioned">位置指定アクセスと基準位置</a> および <a href="#/buffers">バッファ付きファイルとストリーム</a>。<code>obuf_file</code> が <code>native_file</code>・POSIX fd・Win32/NT ハンドルの上にどう階層化されているかについては <a href="#/device-layers">6 層ファイルスタックとハンドル変換</a> をご覧ください。</p>
</div>
`
});
