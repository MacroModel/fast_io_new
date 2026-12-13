FIO.page('ja', 'header-map', {
  title: 'ヘッダ構成とディレクトリマップ',
  lead: 'include/ 直下のすべてのトップレベル公開ヘッダ、11 の内部サブツリー、Freestanding / Hosted 境界、およびインクルード順序契約を体系的に整理しています。',
  badges: [
    { kind: 'accent', text: '10 本のルートヘッダ' },
    { kind: 'info', text: '11 個の内部サブツリー' },
    { kind: 'ok', text: 'Freestanding -> Hosted' }
  ],
  html: String.raw`
<h2 id="entry-headers">1. <code>include/</code> 直下の公開エントリヘッダ一覧</h2>
<p><code>fast_io</code> は完全ヘッダオンリーかつ階層分離されており、ベアメタルの Freestanding 環境から OS フル機能の Hosted アプリケーションまで必要な境界だけを取り込めます（<a href="#/install">ビルド・導入</a>）。</p>
<div class="table-wrap">
<table>
  <thead><tr><th>ヘッダ</th><th>推移的インクルード階層</th><th>対応環境</th><th>主な名前空間・公開機能</th></tr></thead>
  <tbody>
    <tr><td><a class="src" data-src="include/fast_io_concept.h" data-line="1">fast_io_concept.h</a></td><td><code>fast_io_core_impl/concepts/impl.h</code>（OS 非依存）</td><td>Freestanding（<code>&lt;version&gt;</code> / <code>&lt;concepts&gt;</code> / <code>&lt;type_traits&gt;</code> のみ）</td><td>値ドメイン V・SRP デバイスドメイン D・<code>tx</code>/<code>parallel</code>/<code>async</code> コンセプト体系および §1–9 仕様定義。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_core.h" data-line="1">fast_io_core.h</a></td><td><code>fast_io_concept.h</code> + フリースタンディング演算エンジン</td><td>Freestanding（動的メモリ確保すら不要）</td><td><code>fast_io::{io, mnp, operations, tx, parallel}</code>：ビット/エンディアン操作、整数/コード変換書式、<code>parse_by_scan</code>、<code>to</code>、<code>concat</code>、ビュー各種。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_freestanding.h" data-line="1">fast_io_freestanding.h</a></td><td><code>fast_io_core.h</code> + 浮動小数・バッファ・非同期</td><td>Freestanding + アロケータ・例外サポート</td><td><code>basic_io_buffer</code>、デコレートフィルタ、Ryu/Grisu 浮動小数、シリアライズ、コルーチン非同期基盤、<code>tx::write_batch</code>。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_hosted.h" data-line="1">fast_io_hosted.h</a></td><td><code>fast_io_freestanding.h</code> + OS システムコール群</td><td>Hosted OS（Linux / BSD / macOS / Windows / WASI）</td><td><code>native_file</code>・<code>posix_file</code>・<code>win32_file</code>・<code>nt_file</code>・<code>zw_file</code>・ローダー・mmap・<code>work_stealing_pool</code>・<code>io_uring</code>/IOCP・IPC・プロセス。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io.h" data-line="1">fast_io.h</a></td><td><code>fast_io_hosted.h</code> + <code>fast_io_legacy_impl/io.h</code></td><td>Hosted OS（標準エントリポイント）</td><td>標準入出力への <code>fast_io::io::print/println/perr/panic/scan</code> 簡便ファサードを含めた全機能を提供。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_device.h" data-line="1">fast_io_device.h</a></td><td><code>fast_io_hosted.h</code> + 具象デバイスエイリアス</td><td>Hosted OS</td><td><code>ibuf_file</code>・<code>obuf_file</code>・<code>iobuf_file</code>・<code>u8obuf_file</code>・<code>native_pipe</code>・<code>native_socket_file</code>・<code>dir_file</code> 等の具体型。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_crypto.h" data-line="1">fast_io_crypto.h</a></td><td><code>fast_io_crypto/primitives.h</code> + <code>manipulators.h</code></td><td>Freestanding（純 CPU 暗号演算）</td><td><code>sha1</code>・<code>sha256</code>・<code>sha512</code>・<code>md5</code>・<code>blake3</code>・<code>hmac</code>・AES/ChaCha・<code>mnp::hash_digest*</code>（<a href="#/crypto">暗号・ハッシュ</a>）。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_hosted_crypto.h" data-line="1">fast_io_hosted_crypto.h</a></td><td><code>fast_io_hosted.h</code> + <code>fast_io_crypto.h</code></td><td>Hosted OS</td><td><code>fast_io_crypto/platforms/impl.h</code>（OS/ハードウェア暗号オフロード）、<code>fast_io_crypto/secure/</code>（AEAD / HPKE / TLS 1.3）、公開鍵操作。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_i18n.h" data-line="1">fast_io_i18n.h</a></td><td><code>fast_io_hosted.h</code> + <code>fast_io_i18n/*</code></td><td>Hosted OS</td><td><code>native_l10n</code>・<code>basic_lc_imbue</code>・ロケール対応数値/時刻書式（<a href="#/i18n">国際化 (i18n)</a>）。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_legacy.h" data-line="1">fast_io_legacy.h</a></td><td><code>&lt;streambuf&gt;</code>・<code>&lt;fstream&gt;</code>・<code>&lt;sstream&gt;</code> + <code>fast_io.h</code></td><td>Hosted OS + C++ 標準ストリーム</td><td><code>filebuf_file</code>・<code>basic_filebuf_io_observer</code> および glibc / libstdc++ / libc++ / MSVC STL 内部バッファ直接連携（<a href="#/legacy">従来 API 連携</a>）。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_format/format.h" data-line="1">fast_io_format/*.h</a></td><td><code>print.h</code>・<code>to.h</code>・<code>concat_std.h</code>・<code>concat_fast_io.h</code>・<code>async_print.h</code></td><td>Freestanding / Hosted 独立ファサード</td><td>フォーマット文字列不要な <code>fast_io::fmt::{print, pprint, rprint, to, concat_std, concat_fast_io}</code>（<a href="#/to-concat">to &amp; concat</a>）。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_dsal/string.h" data-line="1">fast_io_dsal/*.h</a></td><td>各コンテナヘッダ（<code>vector.h</code>・<code>string.h</code>・<code>deque.h</code> 等）</td><td>Freestanding</td><td>DSAL コンテナ群と <code>fast_io::string</code> を返す <code>concat_fast_io</code>（<a href="#/dsal">DSAL コンテナ</a>）。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_driver/yyjson.h" data-line="1">fast_io_driver/*.h</a></td><td>オプトイン方式の 29 本の外部連携ヘッダ</td><td>Hosted / カーネル / 外部 SDK</td><td>Boost.Asio・OpenSSL・Qt・MFC・LLVM・zlib・yyjson・TBB・Linux/NT カーネル等（<a href="#/drivers">ドライバ連携</a>）。</td></tr>
  </tbody>
</table>
</div>

<h2 id="directory-tree">2. <code>include/</code> 配下 11 個の内部実装ディレクトリ</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>ディレクトリ</th><th>役割と担当サブシステム</th></tr></thead>
  <tbody>
    <tr><td><a class="src" data-src="include/fast_io_core_impl/operations/impl.h" data-line="1">include/fast_io_core_impl/</a></td><td>コア演算ディスパッチャ（<code>printimpl</code>・<code>readimpl</code>・<code>writeimpl</code>・<code>region</code>・<code>transmitimpl</code>・<code>transcodeimpl</code>・<code>parallel</code>・<code>transactional</code>・ポインタ収束 <code>refs</code>）、マニピュレータ、codecvt、整数変換。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="1">include/fast_io_freestanding_impl/</a></td><td>バッファリングラッパ（<code>io_buffer/</code>）、デコレータフィルタ、<code>auto_indent</code>、シリアライザ、コルーチン非同期操作基盤（<code>async/</code>）。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_hosted/platforms/posix.h" data-line="1">include/fast_io_hosted/</a></td><td>OS 固有実装：POSIX / Win32 / NT / Zw / Wine、非同期リング（<code>io_uring</code> / IOCP / kqueue）、スレッド、ソケット、プロセス、ファイルローダー（<code>file_loaders/</code>）。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="1">include/fast_io_legacy_impl/</a></td><td>C <code>FILE*</code>（glibc / musl / BSD / MSVCRT / UCRT）および C++ <code>streambuf</code>（libstdc++ / libc++ / MSVC STL）の内部ポインタを直接接続するゼロコピー互換層。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_dsal/vector.h" data-line="1">include/fast_io_dsal/</a></td><td>スタンドアロンデータ構造（<code>vector</code>, <code>string</code>, <code>deque</code>, <code>list</code>, <code>forward_list</code>, <code>array</code>, <code>span</code>, <code>tuple</code>, <code>stack</code>, <code>queue</code>, <code>priority_queue</code>, <code>bitvec</code>, <code>str_btree_set</code>）とアロケータ群。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_driver/timer.h" data-line="1">include/fast_io_driver/</a></td><td>外部フレームワークやカーネル環境向けのアダプタ群。明示的に <code>#include</code> しない限りコンパイルコストはゼロです。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_crypto/primitives.h" data-line="1">include/fast_io_crypto/</a></td><td>定数時間および SIMD 最適化済みハッシュ・HMAC・対称暗号プリミティブとストリームハッシュアダプタ。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_crypto/secure/aead.h" data-line="1">include/fast_io_crypto/secure/</a></td><td>AEAD フレーミング、Curve25519/X448、ECDSA、HPKE、RFC 8188、TLS 1.3 関連の高水準セキュリティ実装。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_format/print.h" data-line="1">include/fast_io_format/</a></td><td>書式文字列解析を行わない型安全ファサード（<code>print</code>・<code>async_print</code>・<code>concat_std</code>・<code>concat_fast_io</code>・<code>to</code>）。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_i18n/lc.h" data-line="1">include/fast_io_i18n/</a></td><td>POSIX 準拠コンパイル済みロケールテーブル（<code>lc_locale</code>）と地域化数値・通貨・時刻書式群。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_unit/floating.h" data-line="1">include/fast_io_unit/</a></td><td>fast_io に統合されるドメイン単位コーデック：IEEE-754 浮動小数（Ryu/Grisu）、Base64、bitset、complex、chrono/timespec、パス、GB18030、UTF、<code>std::string</code> 連携。</td></tr>
  </tbody>
</table>
</div>

<h2 id="architecture-layers">3. 2 つの階層構造モデル（<code>AGENTS.md</code> 準拠）</h2>
<p><code>fast_io</code> はパッケージ間の包含階層と OS ファイルハンドルの抽象階層の双方で直線的な設計を維持しています：</p>
<div class="grid-2">
  <div class="card">
    <h4>5 段階パッケージ階層</h4>
    <p>1. <code>fast_io_concept.h</code>（コンセプト）&rarr; 2. <code>fast_io_core.h</code>（Freestanding 原語）&rarr; 3. <code>fast_io_freestanding.h</code>（バッファ/非同期）&rarr; 4. <code>fast_io_hosted.h</code>（OS 実装）&rarr; 5. <code>fast_io.h</code>（統合メインエントリ）。</p>
  </div>
  <div class="card">
    <h4>6 層ファイルハンドル階層</h4>
    <p>下位 &rarr; 上位（ムーブ昇格）：<code>wine_file</code> &rarr; <code>nt_file</code> &rarr; <code>win32_file</code> &rarr; <code>posix_file</code> &rarr; <code>c_file</code> &rarr; <code>filebuf_file</code>。<br>上位 &rarr; 下位：<code>static_cast</code> による下位 <code>*_io_observer</code> への零コスト取得（<a href="#/device-layers">デバイス階層</a>）。</p>
  </div>
</div>

<h2 id="inclusion-contract">4. インクルード順序とプリプロセッサスイッチ</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// ゼロコピー連携を有効にしたい標準ライブラリヘッダを <fast_io.h> より先に読み込む:
#include <string>
#include <string_view>
// 任意オプションマクロ（読み込み前に定義）:
// #define FAST_IO_DISABLE_FLOATING_POINT
#include <fast_io.h>
#include <fast_io_device.h>
</script>
<div class="api-body">
  <p><a class="src" data-src="include/fast_io_hosted.h" data-line="1">fast_io_hosted.h</a> と <a class="src" data-src="include/fast_io_i18n.h" data-line="14">fast_io_i18n.h</a> は標準ヘッダのインクルードガード（<code>_GLIBCXX_STRING</code>・<code>_GLIBCXX_STRING_VIEW</code>・<code>_LIBCPP_STRING</code> 等）を自動検出するため、不要な標準ヘッダを強制せずに必要なオーバーロードのみを活性化できます。</p>
  <table class="params">
    <thead><tr><th>順序・マクロスイッチ</th><th>種別</th><th>効果と適用対象</th><th>既定値 / 補足</th></tr></thead>
    <tbody>
      <tr><td><code>&lt;string&gt;</code> / <code>&lt;string_view&gt;</code> 先行</td><td>インクルード順序</td><td>軽量構成を維持したまま <code>std::string</code> / <code>std::string_view</code> のゼロコピー入出力を有効化。</td><td>STL 文字列使用時は常に先読み推奨。</td></tr>
      <tr><td><code>&lt;streambuf&gt;</code> / <code>&lt;fstream&gt;</code> 先行</td><td>インクルード順序</td><td><code>filebuf_file</code> および標準ストリームオブザーバ変換を有効化。</td><td><code>&lt;fast_io_legacy.h&gt;</code> 単体読み込み時は内部で自動解決。</td></tr>
      <tr><td><code>FAST_IO_DISABLE_FLOATING_POINT</code></td><td>マクロスイッチ</td><td><code>fast_io_unit/floating/impl.h</code> を除外し整数専用・最小フットプリントビルドを実現。</td><td>既定は未定義（Ryu/Grisu IEEE-754 浮動小数有効）。</td></tr>
      <tr><td><code>__HERBCEPTIONS__</code> / <code>-fherbceptions</code></td><td>コンパイラ拡張</td><td><code>FAST_IO_HERBCEPTIONS_THROWS</code> を決定論的静的例外パスへ切替。</td><td>通常コンパイラでは標準 C++ 例外を使用。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>ビルドフットプリント：</strong><code>&lt;fast_io_core.h&gt;</code> 単体では OS や C/C++ 標準ランタイム不在環境でも最小コストでコンパイルできます。</div>
  <div class="throws"><strong>コンパイル診断：</strong>C モードまたは C++20 未満で読み込んだ場合は直ちに明瞭な <code>#error</code> で停止します。</div>
</div>
</div>
`
});
