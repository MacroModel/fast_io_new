FIO.page('ja', 'device-layers', {
  title: '6 層ファイルアーキテクチャと層間相互運用',
  lead: 'OS の生記述子から std::basic_filebuf まで下位から上位へ std::move で所有権を積み上げ、上位から下位へは static_cast による非所有 io_observer でゼロコスト借用する fast_io の階層設計。',
  badges: [
    { kind: 'info', text: '6 層ファイルスタック' },
    { kind: 'accent', text: '下→上 Move · 上→下 Cast' },
    { kind: 'ok', text: 'ゼロコスト Observer 借用' }
  ],
  html: String.raw`
<div class="callout note">
  <p class="callout-title">通常のファイル読み書きから始めたい場合</p>
  <p>本開発者ドキュメントでは 6 層のファイル階層とハンドル／所有権の相互運用を解説します。<code>native_file</code>・<code>obuf_file</code>・<code>ibuf_file</code> を使った一般的なファイル操作はユーザーガイドの <a href="#/tut-files">ファイルとパス</a> をご覧ください。</p>
</div>

<h2 id="layer-hierarchy">1. 6 層ファイル階層（下位から上位へ）</h2>
<p><code>fast_io</code> のホスト環境向けファイルラッパーは、生のホスト記述子から C++ 標準ライブラリのストリームバッファまで厳密に順位付けされた 6 層構造を成しています。各プラットフォーム上で <a class="src" data-src="include/fast_io_hosted/platforms/native_base.h" data-line="40">native_base.h</a> は <code>fast_io::native_file</code> をその OS で利用可能な最下位の汎用カーネル層（POSIX/Linux/macOS では <code>basic_posix_file&lt;char&gt;</code>、NT/Windows では <code>basic_nt_file&lt;char&gt;</code>、Win9x では <code>basic_win32_file&lt;char&gt;</code>）の別名として定義します：</p>

<div class="table-wrap">
<table>
  <thead><tr><th>順位（下 → 上）</th><th>所有ファイル型 / 非所有オブザーバ</th><th>ネイティブハンドル</th><th>ヘッダ実装</th><th>役割とバッファ層</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>1（最下層）· Wine</strong></td>
      <td><code>wine_file</code> / <code>wine_io_observer</code><br/>（<code>basic_wine_family_*</code>）</td>
      <td><code>wine_host_fd_t</code></td>
      <td><a class="src" data-src="include/fast_io_hosted/platforms/wine/wine.h" data-line="14">wine/wine.h</a></td>
      <td>Wine の Unix 呼び出し経路上のホスト記述子（Unix 系ホストでは <code>host_fd</code> に +1 オフセットを付与）。</td>
    </tr>
    <tr>
      <td><strong>2 · NT ネイティブ層</strong></td>
      <td><code>nt_file</code>, <code>zw_file</code> / <code>nt_io_observer</code><br/>（<code>basic_nt_family_*</code>）</td>
      <td><code>void *</code>（NT <code>HANDLE</code>）</td>
      <td><a class="src" data-src="include/fast_io_hosted/platforms/nt.h" data-line="661">platforms/nt.h</a></td>
      <td>直接 <code>NtReadFile</code> / <code>NtWriteFile</code> / <code>Zw*</code> を発行。大文字小文字区別や <code>io_kernel</code> 名前空間に対応。</td>
    </tr>
    <tr>
      <td><strong>3 · Win32 API 層</strong></td>
      <td><code>win32_file</code> / <code>win32_io_observer</code><br/>（<code>basic_win32_family_*</code>）</td>
      <td><code>void *</code>（<code>HANDLE</code>）</td>
      <td><a class="src" data-src="include/fast_io_hosted/platforms/win32.h" data-line="573">platforms/win32.h</a></td>
      <td>Kernel32 の <code>ReadFile</code> / <code>WriteFile</code> / <code>CreateFileW</code> ラッパー。NT 層と <code>HANDLE</code> 表現を共有。</td>
    </tr>
    <tr>
      <td><strong>4 · POSIX 層</strong></td>
      <td><code>posix_file</code>, <code>dos_file</code> / <code>posix_io_observer</code><br/>（<code>basic_posix_family_*</code>）</td>
      <td><code>int</code>（<code>fd</code>）</td>
      <td><a class="src" data-src="include/fast_io_hosted/platforms/posix.h" data-line="483">platforms/posix.h</a></td>
      <td>非バッファ型の <code>read</code>/<code>write</code>/<code>pread</code>/<code>pwrite</code> システムコール（Windows/Cygwin では CRT fd を橋渡し）。</td>
    </tr>
    <tr>
      <td><strong>5 · C stdio 層</strong></td>
      <td><code>c_file</code>, <code>c_file_unlocked</code> / <code>c_io_observer</code><br/>（<code>basic_c_family_*</code>）</td>
      <td><code>std::FILE *</code></td>
      <td><a class="src" data-src="include/fast_io_legacy_impl/c/impl.h" data-line="679">c/impl.h</a></td>
      <td>libc <code>FILE*</code> 内部バッファポインタへの直接アクセス（glibc・MSVCRT・UCRT・musl・BSD 対応）。</td>
    </tr>
    <tr>
      <td><strong>6（最上層）· C++ iostream 層</strong></td>
      <td><code>filebuf_file</code> / <code>filebuf_io_observer</code><br/>（<code>basic_filebuf_file</code>, <code>basic_general_streambuf_io_observer</code>）</td>
      <td><code>std::basic_filebuf&lt;CharT&gt; *</code></td>
      <td><a class="src" data-src="include/fast_io_legacy_impl/filebuf/filebuf_file.h" data-line="7">filebuf_file.h</a><br/><a class="src" data-src="include/fast_io_legacy_impl/filebuf/streambuf_io_observer.h" data-line="13">streambuf_io_observer.h</a></td>
      <td><code>c_file</code> 上に <code>std::basic_filebuf</code>（libstdc++・libc++・MSVC STL）を構築・連携し、従来の C++ ストリームと相互運用します。</td>
    </tr>
  </tbody>
</table>
</div>

<div class="callout info">
  <p class="callout-title">基本ルール：下から上へはムーブ（Move）、上から下へはキャスト（Static Cast）</p>
  <p>所有権の移行は常に単調に上位へ向かいます：<strong>下位から上位へは右辺値ムーブ（<code>std::move</code>）</strong>で元ハンドルを空にして二重解放を防ぎ、<strong>上位から下位へは下層 <code>io_observer</code> への <code>static_cast</code></strong> によってヒープ確保もシステムコールも伴わず非所有で借用します。</p>
</div>

<h2 id="upward-move">2. 下位から上位への所有権移譲（<code>std::move</code> と <code>io_construct_t</code>）</h2>
<p>上位層は下位カーネル記述子の上にユーザー空間の管理テーブルやバッファ（CRT fd 表・<code>FILE*</code> ロックやバッファ・C++ <code>std::basic_filebuf</code>）を構築します。下位所有オブジェクトをムーブで渡すことで単独所有権を安全に上位へ引き継ぎます：</p>
<ul>
  <li><strong>POSIX &rarr; C stdio</strong>（<a class="src" data-src="include/fast_io_legacy_impl/c/impl.h" data-line="1018">c/impl.h:1018</a>）：<code>c_file cf{std::move(pf), open_mode::in | open_mode::out}</code> は <code>my_c_file_open_impl(phd.fd, om)</code>（<code>fdopen</code> / <code>_fdopen</code>）を呼び出し、元の <code>phd.fd</code> を即座に <code>-1</code> へリセットします。</li>
  <li><strong>C stdio / POSIX &rarr; <code>filebuf_file</code></strong>（<a class="src" data-src="include/fast_io_legacy_impl/filebuf/filebuf_file.h" data-line="34">filebuf_file.h:34–56</a>）：<code>basic_c_family_file</code> のムーブで <code>chd.fp</code> 上に STL <code>basic_filebuf</code> を開き <code>chd.fp = nullptr</code> にします。<code>posix_file</code> のムーブはまず <code>basic_c_file_unlocked</code> を経由します。</li>
  <li><strong>NT / Win32 &rarr; POSIX / C / filebuf（Windows・Cygwin）</strong>（<a class="src" data-src="include/fast_io_hosted/platforms/posix.h" data-line="1783">posix.h:1783</a>、<a class="src" data-src="include/fast_io_legacy_impl/c/impl.h" data-line="1031">c/impl.h:1031</a>）：Windows/NT ハンドルをムーブして CRT/Cygwin 記述子を生成し、元のハンドルを解放します。</li>
  <li><strong><code>io_construct_t</code> と <code>io_dup_t</code> による橋渡し</strong>：外部管理ハンドルを借用して構築する <code>fast_io::io_construct</code> や、カーネルレベルでハンドルを複製（<code>dup</code> / <code>DuplicateHandle</code>）する <code>fast_io::io_dup</code> も備えています。</li>
</ul>

<h2 id="downward-cast">3. 上位から下位へのゼロコスト借用（<code>static_cast</code> による <code>io_observer</code> 化）</h2>
<p>上位オブザーバは下位オブザーバへの <code>explicit operator basic_&lt;lower&gt;_io_observer&lt;...&gt;() const noexcept</code> を実装しており、<code>filebuf_file</code> や <code>c_file</code> から直接 <code>io::pprint</code>/<code>io::pscan</code>・<code>mmap</code>・リダイレクションなどの低水準 API へ降りられます：</p>
<ul>
  <li><strong><code>basic_general_streambuf_io_observer</code></strong>（<a class="src" data-src="include/fast_io_legacy_impl/filebuf/streambuf_io_observer.h" data-line="39">streambuf_io_observer.h:39–60</a>）は <code>fp_hack</code> 経由で <code>c_io_observer</code>・<code>posix_io_observer</code>・<code>win32_io_observer</code>・<code>nt_io_observer</code> へ変換できます。</li>
  <li><strong><code>basic_c_family_io_observer</code></strong>（<a class="src" data-src="include/fast_io_legacy_impl/c/impl.h" data-line="703">c/impl.h:703–717</a>）は <code>my_fileno_impl</code> で <code>posix_io_observer</code> 等へ変換でき、<code>unlocked_handle()</code> も提供します。</li>
  <li><strong><code>basic_posix_family_io_observer</code></strong>（<a class="src" data-src="include/fast_io_hosted/platforms/posix.h" data-line="501">posix.h:501–509</a>）は Windows/Cygwin 上で <code>win32_io_observer</code> / <code>nt_io_observer</code>（<code>my_get_osfile_handle</code>）へ投影します。</li>
  <li><strong><code>basic_win32_family_io_observer</code></strong>（<a class="src" data-src="include/fast_io_hosted/platforms/win32.h" data-line="590">win32.h:590</a>）は同じ <code>HANDLE</code> で <code>nt_io_observer</code> へゼロコスト変換します。</li>
</ul>

<div class="callout warn">
  <p class="callout-title">下位オブザーバへ降りる前に上位バッファをフラッシュすること</p>
  <p><code>posix_io_observer</code> や <code>nt_io_observer</code> へのキャストは <code>FILE*</code> や <code>std::basic_filebuf</code> のユーザー空間バッファを経由せず OS を直接呼び出します。下位オブザーバで位置指定 I/O や直接書き込みを行う前には必ず <code>fb.fb-&gt;pubsync()</code> や <code>fflush</code> / <code>io_stream_buffer_flush</code> を呼び出し、所有者の寿命を超えてオブザーバを保持しないでください。</p>
</div>

<h2 id="observer-api">4. 層間 Move・Cast API リファレンス</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 1. 下から上への Move（所有権を移譲し、元オブジェクトは空になる）
basic_c_family_file(basic_posix_family_file<pfamily, ch_type> &&phd, open_mode om);
basic_filebuf_file(basic_c_family_file<family, char_type> &&chd, open_mode mode);
basic_filebuf_file(basic_posix_family_file<family, char_type> &&piohd, open_mode mode);

// 2. io_construct_t（借用構築）/ io_dup_t（独立複製）
explicit constexpr basic_c_family_file(io_construct_t, basic_posix_family_io_observer<pfamily, ch_type> piob, open_mode om) noexcept;
basic_filebuf_file(io_construct_t, basic_c_family_io_observer<family, char_type> ciob, open_mode mode);
basic_posix_family_file(io_dup_t, basic_posix_family_io_observer<family, ch_type> piob);

// 3. 上から下への Cast（非所有 io_observer への明示的変換演算子）
explicit operator basic_c_family_io_observer<family, char_type>() const noexcept;
explicit operator basic_posix_family_io_observer<fam, char_type>() const noexcept;
explicit operator basic_win32_family_io_observer<fam, char_type>() const noexcept;
explicit operator basic_nt_family_io_observer<fam, char_type>() const noexcept;
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io</code>。ソース：<a class="src" data-src="include/fast_io_hosted/platforms/posix.h" data-line="501">posix.h</a>、<a class="src" data-src="include/fast_io_legacy_impl/c/impl.h" data-line="703">c/impl.h</a>、<a class="src" data-src="include/fast_io_legacy_impl/filebuf/filebuf_file.h" data-line="27">filebuf_file.h</a>、<a class="src" data-src="include/fast_io_legacy_impl/filebuf/streambuf_io_observer.h" data-line="39">streambuf_io_observer.h</a>。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>所有権と注記</th></tr></thead>
    <tbody>
      <tr><td>phd / chd / piohd</td><td>下位所有ファイルの右辺値参照（<code>&&</code>）</td><td>上位へ取り込む <code>posix_file</code>・<code>c_file</code>・Windows/NT ハンドル。</td><td>ムーブ後に元ハンドルは空化（<code>fd = -1</code>, <code>fp = nullptr</code>, <code>handle = nullptr</code>）。</td></tr>
      <tr><td>om / mode</td><td><code>fast_io::open_mode</code></td><td>OS ハンドル上に CRT / <code>FILE*</code> / <code>streambuf</code> を構築する際のオープンモード。</td><td>元の記述子権限と整合する必要があります（例：<code>in | out</code>）。</td></tr>
      <tr><td>io_construct / io_dup</td><td>タグ定数（<code>io_construct_t</code>, <code>io_dup_t</code>）</td><td><code>io_construct</code> はオブザーバからラップ、<code>io_dup</code> は <code>dup</code> / <code>DuplicateHandle</code> で複製。</td><td>所有権を一本化する通常の昇格には <code>std::move</code> を使用してください。</td></tr>
      <tr><td>static_cast&lt;*observer&gt;</td><td>非所有 <code>*_io_observer</code></td><td>下位のシステムコール、位置指定 I/O、<code>mmap</code>、<code>native_handle()</code> へのゼロコスト射影。</td><td><code>stream_ref_value_transport_safe_define</code> により値渡ししても安全です。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>上方向 Move は単独所有の上位ファイルを構築し、下方向 <code>static_cast</code> は非所有オブザーバ（<code>noexcept</code>）を返します。</div>
  <div class="throws"><strong>例外：</strong>上位の <code>fdopen</code> / streambuf 生成や <code>io_dup</code> の失敗時は <code>fast_io::error</code> を送出。下位のキャストと <code>release()</code> は <code>noexcept</code> です。</div>
</div>
</div>

<h2 id="verified-example">5. コンパイル＆実行検証済み C++26 層間連携サンプル</h2>
<p>Linux x86-64 上で <code>g++ -std=c++26 -O2 -I include -pthread</code> にて検証済みです。最下層の <code>posix_file(io_temp)</code> を <code>c_file</code> 経由で <code>filebuf_file</code> へムーブ昇格させ、続いて <code>c_io_observer</code> と <code>posix_io_observer</code> へ <code>static_cast</code> で下降借用し、最上層からの書き込み・フラッシュ後に下位オブザーバでの直接位置指定読み書きを確認します：</p>

<script type="text/x-code" data-lang="cpp" data-title="Verified bottom-up move & top-down observer cast (C++26)">
#include <string>
#include <utility>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_legacy.h>

int main()
{
    using namespace fast_io;
    namespace mnp = fast_io::mnp;

    // 1. 最下層を開く（Linux では native_file == posix_file）
    posix_file pf{io_temp};
    int const orig_fd{pf.fd};

    // 2. 下 → 上へ Move: posix_file -> c_file -> filebuf_file
    c_file cf{std::move(pf), open_mode::in | open_mode::out};
    bool const pf_moved_empty{!static_cast<bool>(pf)};

    filebuf_file fb{std::move(cf), open_mode::in | open_mode::out};
    bool const cf_moved_empty{!static_cast<bool>(cf)};

    // 3. 上 → 下へ非所有 io_observer に Static Cast（所有権の重複なし）
    auto c_obs = static_cast<c_io_observer>(fb);
    auto p_obs = static_cast<posix_io_observer>(fb);
    bool const same_fd{p_obs.fd == orig_fd};

    // 4. 最上位から書き込み・フラッシュし、下位 posix_io_observer で直接位置指定 I/O を実行
    io::print(fb, "LAYER=6 ");
    fb.fb->pubsync();
    auto end_off = io::pprint(p_obs, 8, "FD=", p_obs.fd);

    std::string tok1, tok2;
    auto scan_end = io::pscan(p_obs, 0, tok1, tok2);
    io::println("orig_fd=", orig_fd,
                " pf_empty=", pf_moved_empty,
                " cf_empty=", cf_moved_empty,
                " same_fd=", same_fd,
                " c_nonnull=", static_cast<bool>(c_obs),
                " end_off=", end_off,
                " tok1=", tok1,
                " tok2=", tok2,
                " scan_end=", scan_end);
}
</script>
<script type="text/x-code" data-lang="text" data-title="実測プログラム出力 (GCC 15.2 -std=c++26)">
orig_fd=10 pf_empty=1 cf_empty=1 same_fd=1 c_nonnull=1 end_off=13 tok1=LAYER=6 tok2=FD=10 scan_end=13
</script>
`
});
