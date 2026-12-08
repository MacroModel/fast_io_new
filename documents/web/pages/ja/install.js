FIO.page('ja', 'install', {
  title: '導入・コンパイラ・CMake',
  lead: 'ライブラリの事前ビルドは不要です。C++20 以降のコンパイラ要件を確認し、-I include や CMake で fast_io を導入してホスト環境・フリースタンディング環境を切り替えて動作を確認します。',
  badges: [
    { text: 'ヘッダーオンリー', kind: 'ok' },
    { text: 'C++20+', kind: 'info' },
    { text: 'CMake >= 3.15', kind: 'info' }
  ],
  html: String.raw`
<h2 id="requirements">1. 対応コンパイラと動作要件</h2>
<p><code>fast_io</code> は完全ヘッダーオンリーの C++20 ライブラリです。事前ビルドが必要な <code>.a</code>、<code>.so</code>、<code>.lib</code> ファイルはありません。<code>include/</code> ディレクトリをインクルードパスへ追加し、C++20 以降を有効にしてコンパイルするだけで利用できます。</p>
<div class="table-wrap">
  <table>
    <thead><tr><th>項目</th><th>最低要件</th><th>推奨オプション・補足</th></tr></thead>
    <tbody>
      <tr><td>GCC</td><td>GCC 15 以降</td><td><code>-std=c++20</code> / <code>-std=c++23</code> / <code>-std=c++26</code>。スレッドや並列プール利用時は <code>-pthread</code> を追加</td></tr>
      <tr><td>Clang</td><td>Clang 21 以降</td><td>libstdc++・libc++ の両方で動作。POSIX 環境で並列 I/O を使う場合は <code>-pthread</code> を追加</td></tr>
      <tr><td>MSVC</td><td>C++20 対応 Visual Studio</td><td><code>/std:c++20</code>（または <code>/std:c++latest</code>）、<code>/EHsc</code>、<code>/utf-8</code> を推奨</td></tr>
      <tr><td>CMake</td><td>CMake 3.15 以降</td><td><code>INTERFACE</code> ターゲットでパスを指定するか、<code>cmake --install</code> でヘッダーを配置</td></tr>
      <tr><td>ターゲット</td><td>Linux、Windows、macOS、BSD、WASI、ベアメタル</td><td>通常のホスト環境から OS なしのフリースタンディング環境までヘッダー層で切替可能</td></tr>
    </tbody>
  </table>
</div>

<h2 id="direct-compile">2. <code>-I include</code> を指定して直接コンパイルする</h2>
<p>リポジトリを取得したら、<code>include/</code> フォルダをコンパイラへ直接渡せます。POSIX 環境でスレッドプールや並列 I/O を使用する場合は <code>-pthread</code> を忘れずに指定してください。</p>
<div class="tabs">
  <div class="tab" data-label="GCC / Clang (Linux &amp; macOS)">
<script type="text/x-code" data-lang="sh" data-title="g++ または clang++ での直接ビルド">
# C++26 と各種警告・スレッド対応を有効にしてビルド
g++ -std=c++26 -O2 -Wall -Wextra -I /path/to/fast_io/include -pthread main.cc -o app

# Clang 21 以降を使う場合
clang++ -std=c++26 -O2 -Wall -Wextra -I /path/to/fast_io/include -pthread main.cc -o app
</script>
  </div>
  <div class="tab" data-label="MSVC (Windows)">
<script type="text/x-code" data-lang="sh" data-title="cl.exe での直接ビルド">
cl /std:c++20 /O2 /EHsc /utf-8 /I C:\path\to\fast_io\include main.cc /Fe:app.exe
</script>
  </div>
</div>

<h2 id="cmake-setup">3. CMake プロジェクトへの組み込み（<code>&ge; 3.15</code>）</h2>
<p>ルートにある <code>CMakeLists.txt</code> は C++20 設定と <code>include/</code> のインストール手順を定義しています。ご自身のプロジェクトでは <code>INTERFACE</code> ライブラリを作成して <code>include/</code> を公開し、スレッドや <code>fast_io::parallel</code> を使う場合に <code>Threads::Threads</code> をリンクします。</p>
<script type="text/x-code" data-lang="cmake" data-title="CMakeLists.txt の記述例">
cmake_minimum_required(VERSION 3.15)
project(my_fast_io_app LANGUAGES CXX)

find_package(Threads REQUIRED)

add_library(fast_io INTERFACE)
target_include_directories(fast_io INTERFACE third_party/fast_io/include)
target_compile_features(fast_io INTERFACE cxx_std_20)

add_executable(my_app main.cc)
target_link_libraries(my_app PRIVATE fast_io Threads::Threads)
</script>
<p>ヘッダーをシステムや任意のプレフィックスへインストールしたい場合は次のように実行します。</p>
<script type="text/x-code" data-lang="sh" data-title="CMake によるヘッダーのインストール">
cmake -B build -S /path/to/fast_io -DCMAKE_INSTALL_PREFIX=/usr/local
cmake --install build
</script>

<h2 id="headers-freestanding">4. ホスト環境 / フリースタンディング向けヘッダーとマクロ</h2>
<p><code>fast_io</code> は依存関係ごとにヘッダーが階層化されています。通常のアプリでは <code>&lt;fast_io.h&gt;</code> を使い、カーネルや組み込み用途では下位ヘッダーを選ぶことで OS 依存や動的確保を完全に省けます。</p>
<div class="table-wrap">
  <table>
    <thead><tr><th>ヘッダー</th><th>対象環境</th><th>利用可能な主な機能</th></tr></thead>
    <tbody>
      <tr><td><code>&lt;fast_io.h&gt;</code></td><td>ホスト OS（標準）</td><td>コンソール入出力（<code>io::print</code>、<code>io::println</code>、<code>io::scan</code>、<code>io::perr</code>）、OS ファイル、メモリビュー、スレッド、および（<code>&lt;string&gt;</code> 先行時）<code>concat_std</code>。</td></tr>
      <tr><td><code>&lt;fast_io_device.h&gt;</code></td><td>ホスト OS</td><td>バッファ付き・ロック可能なファイル型（<code>obuf_file</code>、<code>ibuf_file</code>、<code>iobuf_file</code>、<code>dir_file</code>）、パイプ、ソケット。</td></tr>
      <tr><td><code>&lt;fast_io_format/format.h&gt;</code></td><td>ホスト / フリースタンディング</td><td>任意のコンパイル時書式文字列フロントエンド（<code>fast_io::fmt::print&lt;"{}"&gt;</code>、<code>fmt::printf</code>、<code>fmt::concat_std</code>）。</td></tr>
      <tr><td><code>&lt;fast_io_freestanding.h&gt;</code></td><td>アロケータ・例外ありの独立環境</td><td>バッファストリーム、浮動小数点出力、文字コードフィルタ、コルーチン補助機能（OS ファイルシステム不要）。</td></tr>
      <tr><td><code>&lt;fast_io_core.h&gt;</code></td><td>厳格なフリースタンディング</td><td>整数・文字列書式化、<code>io::parse_by_scan</code>、メモリ領域操作（<code>oregion_view</code>、<code>io::rprint</code>）。ヒープ確保・例外ともに不要です。</td></tr>
    </tbody>
  </table>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp" data-title="ビルドスイッチと検証用関数のシグネチャ">
// <fast_io.h> より前に定義（またはコンパイラへ -D で指定）：
#define FAST_IO_DISABLE_DEBUG_PRINT      // io::debug_print* を無効化
// #define FAST_IO_DISABLE_FLOATING_POINT // 整数のみの最小構成向けに浮動小数点機能を除外

#include <string>
#include <fast_io.h>

// 下の確認プログラムで使う主な関数：
void        fast_io::io::println(Args &&...args);
std::string fast_io::concat_std(Args &&...args);
std::size_t fast_io::io::rprint(Reg &&reg, Pos pos, Args &&...args);
std::size_t fast_io::io::rprint(Reg &&reg, Off off, SeekDir sdir, Args &&...args);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>マクロ / 引数</th><th>種別</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>FAST_IO_DISABLE_DEBUG_PRINT</code></td><td>プリプロセッサマクロ</td><td><code>&lt;fast_io.h&gt;</code> の前に定義すると、<code>io::debug_print</code> / <code>debug_println</code> / <code>debug_perr</code> / <code>debug_perrln</code> の定義を除外します。</td><td>リリースビルドでデバッグ出力が残らないよう確実に抑止できます。</td></tr>
      <tr><td><code>FAST_IO_DISABLE_FLOATING_POINT</code></td><td>プリプロセッサマクロ</td><td>浮動小数点の変換処理をスキップし、整数専用の極小バイナリにします。</td><td>未定義が標準（IEEE-754 最短往復出力が有効）。</td></tr>
      <tr><td><code>FAST_IO_ENABLE_HOSTED_FEATURES</code></td><td>プリプロセッサマクロ</td><td>標準ライブラリがフリースタンディング扱いでもホスト機能を強制的に有効化します。</td><td>特殊なクロスコンパイル環境向けのオプションです。</td></tr>
      <tr><td><code>args...</code></td><td>出力対象引数</td><td><code>println</code> / <code>concat_std</code> / <code>rprint</code> へ渡す数値、文字列、ビュー、<code>mnp::*</code> 修飾子。</td><td>左から順に出力され、<code>println</code> は末尾に改行を付けます。</td></tr>
      <tr><td><code>reg, pos / off, sdir</code></td><td>メモリ領域と座標</td><td><code>fast_io::oregion_view</code> などの出力先領域と座標（非負オフセット、<code>mnp::beg</code>/<code>mnp::end</code>、または <code>(off, seek_beg/seek_end)</code>；領域で <code>cur</code> は無効）。</td><td><code>&lt;fast_io_core.h&gt;</code> のみで動作し、書き込み後の絶対終了オフセットを返します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>ビルド結果：</strong>フリースタンディング目標は <code>-ffreestanding -fno-exceptions -fno-rtti</code> でコンパイルでき、ホスト環境では通常の C++ ランタイムと必要に応じた <code>-pthread</code> でリンクします。</div>
  <div class="throws"><strong>コンパイル診断：</strong>C++20 未満でインクルードすると、C++20 以降が必要である旨のエラーで即座に停止します。</div>
</div>
</div>

<div class="callout tip">
  <p class="callout-title">&lt;string&gt; は必ず &lt;fast_io.h&gt; より先に書く</p>
  <p><code>fast_io</code> は標準文字列ヘッダーを使わない最小ビルドへ負担をかけないよう、利用者が先に <code>&lt;string&gt;</code> や <code>&lt;string_view&gt;</code> をインクルードしたかを自動判別します。<code>#include &lt;fast_io.h&gt;</code> の前に <code>#include &lt;string&gt;</code> を置けば、<code>std::string</code> の出力・読取・<code>concat_std</code> が自動的に有効になります。</p>
</div>

<h2 id="verify-toolchain">5. 環境の動作確認</h2>
<p>以下のテストプログラムをコンパイルして、環境が正しく動くか確認しましょう。どちらも GCC 15.2 でビルド・実行を確認済みです。</p>

<script type="text/x-code" data-lang="cpp" data-title="verify_hosted.cc（ホスト C++26 確認）">
#include <string>
#include <string_view>
#include <fast_io.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

int main()
{
	std::string label{"fast_io"};
	auto msg = fast_io::concat_std("Toolchain OK: ", label, " C++", 20, "+ hex=", mnp::hex0xupper(2026));
	io::println(msg);
}
</script>
<script type="text/x-code" data-lang="text" data-title="実際の出力（g++ -std=c++26 -O2 -I include -pthread）">
Toolchain OK: fast_io C++20+ hex=0X7EA
</script>

<script type="text/x-code" data-lang="cpp" data-title="verify_freestanding.cc（例外なし・RTTI なし・ヒープ確保なし）">
#include <fast_io_core.h>
#include <array>

int main()
{
	std::array<char, 32> buf{};
	fast_io::oregion_view reg{buf.data(), buf.size()};
	auto end = fast_io::io::rprint(reg, 0u, "fs=", fast_io::mnp::hex0x(42u));
	return end == 7u ? 0 : 1;
}
</script>
<script type="text/x-code" data-lang="sh" data-title="フリースタンディング確認コマンド">
g++ -std=c++20 -O2 -ffreestanding -fno-exceptions -fno-rtti -Wall -Wextra -I include -c verify_freestanding.cc -o verify_freestanding.o
# 終了コード: 0
</script>

<div class="callout note">
  <p class="callout-title">内部の仕組みを知りたい方へ</p>
  <p>5 層ヘッダー構造が実行時コストゼロでどのように積み上がっているかは、<a href="#/architecture">5 層ヘッダー構造</a> や <a href="#/header-map">ヘッダーマップ</a> で詳しく解説しています。実際にファイルや入出力のコードを書きたい方は <a href="#/quickstart">クイックスタート</a> へ進みましょう。</p>
</div>
`
});
