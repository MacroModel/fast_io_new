FIO.page('zh-TW', 'device-layers', {
  title: '六層檔案架構與跨層互操作',
  lead: '從底層宿主/核心控制代碼逐級向上移動（std::move）至 std::basic_filebuf，以及由上往下零成本 static_cast 為低層 io_observer 的完整所有權與借用模型。',
  badges: [
    { kind: 'info', text: '6 層檔案堆疊' },
    { kind: 'accent', text: '由下往上 Move · 由上往下 Cast' },
    { kind: 'ok', text: '零開銷 Observer 借用' }
  ],
  html: String.raw`
<div class="callout note">
  <p class="callout-title">只想了解日常開啟與讀寫檔案的用法？</p>
  <p>本開發者文件專門解析六層檔案封裝結構與控制代碼互操作機制。日常使用 <code>native_file</code>、<code>obuf_file</code> 與 <code>ibuf_file</code> 請先閱讀使用者指南 <a href="#/tut-files">檔案與路徑</a>。</p>
</div>

<h2 id="layer-hierarchy">1. 六層檔案體系架構（由底到頂）</h2>
<p><code>fast_io</code> 將所有宿主檔案抽象組織成結構嚴謹的 6 級檔案堆疊，從裸宿主描述子一路貫通至 C++ 標準函式庫串流緩衝區。在各平台上，<a class="src" data-src="include/fast_io_hosted/platforms/native_base.h" data-line="40">native_base.h</a> 會直接將 <code>fast_io::native_file</code> 定義為該系統可用的最低通用核心層別名（POSIX/Linux/macOS 為 <code>basic_posix_file&lt;char&gt;</code>，NT/Windows 為 <code>basic_nt_file&lt;char&gt;</code>，Win9x 為 <code>basic_win32_file&lt;char&gt;</code>）：</p>

<div class="table-wrap">
<table>
  <thead><tr><th>層級（由底到頂）</th><th>所有權檔案類別 / 觀察者（<code>io_observer</code>）</th><th>原生控制代碼</th><th>標頭檔原始碼</th><th>職責與緩衝層次</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>1（最底層）· Wine</strong></td>
      <td><code>wine_file</code> / <code>wine_io_observer</code><br/>（<code>basic_wine_family_*</code>）</td>
      <td><code>wine_host_fd_t</code></td>
      <td><a class="src" data-src="include/fast_io_hosted/platforms/wine/wine.h" data-line="14">wine/wine.h</a></td>
      <td>Wine Unix 呼叫逃生通道內的宿主描述子（類 Unix 宿主中 <code>host_fd</code> 具 +1 偏移）。</td>
    </tr>
    <tr>
      <td><strong>2 · NT 原生層</strong></td>
      <td><code>nt_file</code>、<code>zw_file</code> / <code>nt_io_observer</code><br/>（<code>basic_nt_family_*</code>）</td>
      <td><code>void *</code>（NT <code>HANDLE</code>）</td>
      <td><a class="src" data-src="include/fast_io_hosted/platforms/nt.h" data-line="661">platforms/nt.h</a></td>
      <td>直接系統呼叫 <code>NtReadFile</code> / <code>NtWriteFile</code> / <code>Zw*</code>；支援區分大小寫與 <code>io_kernel</code> 命名空間。</td>
    </tr>
    <tr>
      <td><strong>3 · Win32 API 層</strong></td>
      <td><code>win32_file</code> / <code>win32_io_observer</code><br/>（<code>basic_win32_family_*</code>）</td>
      <td><code>void *</code>（<code>HANDLE</code>）</td>
      <td><a class="src" data-src="include/fast_io_hosted/platforms/win32.h" data-line="573">platforms/win32.h</a></td>
      <td>Kernel32 <code>ReadFile</code> / <code>WriteFile</code> / <code>CreateFileW</code> 封裝；與 NT 層共用底層 <code>HANDLE</code> 值。</td>
    </tr>
    <tr>
      <td><strong>4 · POSIX 層</strong></td>
      <td><code>posix_file</code>、<code>dos_file</code> / <code>posix_io_observer</code><br/>（<code>basic_posix_family_*</code>）</td>
      <td><code>int</code>（<code>fd</code>）</td>
      <td><a class="src" data-src="include/fast_io_hosted/platforms/posix.h" data-line="483">platforms/posix.h</a></td>
      <td>無緩衝 <code>read</code>/<code>write</code>/<code>pread</code>/<code>pwrite</code> 檔案描述子系統呼叫（並於 Windows/Cygwin 橋接 CRT fd）。</td>
    </tr>
    <tr>
      <td><strong>5 · C stdio 層</strong></td>
      <td><code>c_file</code>、<code>c_file_unlocked</code> / <code>c_io_observer</code><br/>（<code>basic_c_family_*</code>）</td>
      <td><code>std::FILE *</code></td>
      <td><a class="src" data-src="include/fast_io_legacy_impl/c/impl.h" data-line="679">c/impl.h</a></td>
      <td>直接存取 libc <code>FILE*</code> 內部緩衝指標（支援 glibc、MSVCRT、UCRT、musl 與 BSD libc）。</td>
    </tr>
    <tr>
      <td><strong>6（最頂層）· C++ 串流緩衝層</strong></td>
      <td><code>filebuf_file</code> / <code>filebuf_io_observer</code><br/>（<code>basic_filebuf_file</code>、<code>basic_general_streambuf_io_observer</code>）</td>
      <td><code>std::basic_filebuf&lt;CharT&gt; *</code></td>
      <td><a class="src" data-src="include/fast_io_legacy_impl/filebuf/filebuf_file.h" data-line="7">filebuf_file.h</a><br/><a class="src" data-src="include/fast_io_legacy_impl/filebuf/streambuf_io_observer.h" data-line="13">streambuf_io_observer.h</a></td>
      <td>建構並適配 <code>std::basic_filebuf</code>（libstdc++、libc++、MSVC STL），掛接於 <code>c_file</code> 之上以便與傳統 iostream 互操作。</td>
    </tr>
  </tbody>
</table>
</div>

<div class="callout info">
  <p class="callout-title">六層檔案核心準則：由下往上 Move，由上往下 Static Cast</p>
  <p>所有權轉換嚴格單向遞增：<strong>由底層往高層執行移動建構（<code>std::move</code>）</strong>，清除低層控制代碼所有權，確保僅由最高層解構子釋放資源；<strong>由高層往低層執行 <code>static_cast</code> 轉為低層 <code>io_observer</code></strong>，零成本非擁有借用底層核心描述子或 <code>FILE*</code>。</p>
</div>

<h2 id="upward-move">2. 由下往上的所有權移轉（<code>std::move</code> 與 <code>io_construct_t</code>）</h2>
<p>較高層次會在低層核心控制代碼之外建立使用者空間表格與緩衝區（CRT fd 表、<code>FILE*</code> 緩衝與鎖或 C++ <code>std::basic_filebuf</code> 虛擬表物件）。透過右值參考移動建構即可安全向上移交唯一所有權，絕不發生重複關閉：</p>
<ul>
  <li><strong>POSIX &rarr; C stdio</strong>（<a class="src" data-src="include/fast_io_legacy_impl/c/impl.h" data-line="1018">c/impl.h:1018</a>）：<code>c_file cf{std::move(pf), open_mode::in | open_mode::out}</code> 呼叫 <code>my_c_file_open_impl(phd.fd, om)</code>（即 <code>fdopen</code> / <code>_fdopen</code>）建立 <code>FILE*</code>，並立即將來源 <code>phd.fd</code> 重設為 <code>-1</code>。</li>
  <li><strong>C stdio / POSIX &rarr; <code>filebuf_file</code></strong>（<a class="src" data-src="include/fast_io_legacy_impl/filebuf/filebuf_file.h" data-line="34">filebuf_file.h:34–56</a>）：移動建構 <code>basic_filebuf_file</code> 時基於 <code>chd.fp</code> 開啟 STL <code>basic_filebuf</code> 並將 <code>chd.fp = nullptr</code>；若直接傳入右值 <code>posix_file</code>，內部會先建構 <code>basic_c_file_unlocked</code> 再上移。</li>
  <li><strong>NT / Win32 &rarr; POSIX / C / filebuf（Windows 與 Cygwin）</strong>（<a class="src" data-src="include/fast_io_hosted/platforms/posix.h" data-line="1783">posix.h:1783</a>、<a class="src" data-src="include/fast_io_legacy_impl/c/impl.h" data-line="1031">c/impl.h:1031</a>）：消耗 Win32/NT 控制代碼開啟 CRT/Cygwin 描述子並清除來源控制代碼。</li>
  <li><strong>透過 <code>io_construct_t</code> 與 <code>io_dup_t</code> 橋接</strong>：若低層控制代碼由外部持有（如標準串流或外部 C 介面），可傳入 <code>fast_io::io_construct</code> 標籤由低層 <code>io_observer</code> 建構上層所有權檔案；若要各自獨立管理生命週期，請使用 <code>fast_io::io_dup</code> 呼叫系統級 <code>dup</code> / <code>DuplicateHandle</code>。</li>
</ul>

<h2 id="downward-cast">3. 由上往下的零開銷借用（<code>static_cast</code> 至低層 <code>io_observer</code>）</h2>
<p>上層觀察者皆提供 <code>explicit operator basic_&lt;lower&gt;_io_observer&lt;...&gt;() const noexcept</code>，讓任何高層檔案（如 <code>filebuf_file</code> 或 <code>c_file</code>）無須複製或系統呼叫即可向下借用，立即取得無鎖輸出、定位 <code>io::pprint</code>/<code>io::pscan</code>、記憶體映射與行程重導向能力：</p>
<ul>
  <li><strong><code>basic_general_streambuf_io_observer</code></strong>（<a class="src" data-src="include/fast_io_legacy_impl/filebuf/streambuf_io_observer.h" data-line="39">streambuf_io_observer.h:39–60</a>）透過 <code>fp_hack</code> 逐級強轉為 <code>c_io_observer</code>、<code>posix_io_observer</code>、<code>win32_io_observer</code> 與 <code>nt_io_observer</code>。</li>
  <li><strong><code>basic_c_family_io_observer</code></strong>（<a class="src" data-src="include/fast_io_legacy_impl/c/impl.h" data-line="703">c/impl.h:703–717</a>）透過 <code>my_fileno_impl</code> 轉為 <code>posix_io_observer</code> / <code>win32_io_observer</code> / <code>nt_io_observer</code>，並提供 <code>unlocked_handle()</code> 省略鎖開銷。</li>
  <li><strong><code>basic_posix_family_io_observer</code></strong>（<a class="src" data-src="include/fast_io_hosted/platforms/posix.h" data-line="501">posix.h:501–509</a>）於 Windows/Cygwin 下透過 <code>my_get_osfile_handle(fd)</code> 轉為 <code>win32_io_observer</code> / <code>nt_io_observer</code>。</li>
  <li><strong><code>basic_win32_family_io_observer</code></strong>（<a class="src" data-src="include/fast_io_hosted/platforms/win32.h" data-line="590">win32.h:590</a>）以同一核心 <code>HANDLE</code> 零成本投影為 <code>nt_io_observer</code>。</li>
</ul>

<div class="callout warn">
  <p class="callout-title">直接呼叫低層觀察者前請先重新整理上層緩衝區</p>
  <p>向下轉型為 <code>posix_io_observer</code> 或 <code>nt_io_observer</code> 將直接呼叫作業系統核心，繞過 <code>FILE*</code> 與 <code>std::basic_filebuf</code> 之使用者空間緩衝區。因此在切換至低層定位或直寫操作前，請務必呼叫 <code>fb.fb-&gt;pubsync()</code> / <code>fflush</code> / <code>io_stream_buffer_flush</code> 刷出待發位元組，切勿使觀察者生命週期超過宿主檔案。</p>
</div>

<h2 id="observer-api">4. 跨層 Move 與 Static Cast 介面參考</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 1. 由下往上 Move（移轉唯一所有權，來源物件控制代碼歸零）
basic_c_family_file(basic_posix_family_file<pfamily, ch_type> &&phd, open_mode om);
basic_filebuf_file(basic_c_family_file<family, char_type> &&chd, open_mode mode);
basic_filebuf_file(basic_posix_family_file<family, char_type> &&piohd, open_mode mode);

// 2. 透過 io_construct_t 借用建構，或 io_dup_t 複製獨立核心控制代碼
explicit constexpr basic_c_family_file(io_construct_t, basic_posix_family_io_observer<pfamily, ch_type> piob, open_mode om) noexcept;
basic_filebuf_file(io_construct_t, basic_c_family_io_observer<family, char_type> ciob, open_mode mode);
basic_posix_family_file(io_dup_t, basic_posix_family_io_observer<family, ch_type> piob);

// 3. 由上往下 Cast（顯式轉型運算子取得低層非擁有 io_observer）
explicit operator basic_c_family_io_observer<family, char_type>() const noexcept;
explicit operator basic_posix_family_io_observer<fam, char_type>() const noexcept;
explicit operator basic_win32_family_io_observer<fam, char_type>() const noexcept;
explicit operator basic_nt_family_io_observer<fam, char_type>() const noexcept;
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io</code>。原始碼位置：<a class="src" data-src="include/fast_io_hosted/platforms/posix.h" data-line="501">posix.h</a>、<a class="src" data-src="include/fast_io_legacy_impl/c/impl.h" data-line="703">c/impl.h</a>、<a class="src" data-src="include/fast_io_legacy_impl/filebuf/filebuf_file.h" data-line="27">filebuf_file.h</a>、<a class="src" data-src="include/fast_io_legacy_impl/filebuf/streambuf_io_observer.h" data-line="39">streambuf_io_observer.h</a>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>所有權與備註</th></tr></thead>
    <tbody>
      <tr><td>phd / chd / piohd</td><td>低層檔案右值參考（<code>&&</code>）</td><td>被消耗並上移封裝的 <code>posix_file</code>、<code>c_file</code> 或 Windows/NT 檔案。</td><td>移動後來源物件立即清空（<code>fd = -1</code>、<code>fp = nullptr</code>、<code>handle = nullptr</code>）。</td></tr>
      <tr><td>om / mode</td><td><code>fast_io::open_mode</code></td><td>於 OS 控制代碼之上建立 CRT / <code>FILE*</code> / <code>streambuf</code> 封裝時所需的開啟模式。</td><td>須與底層描述子權限相容（讀寫暫存檔通常為 <code>in | out</code>）。</td></tr>
      <tr><td>io_construct / io_dup</td><td>標籤常數（<code>io_construct_t</code>、<code>io_dup_t</code>）</td><td><code>io_construct</code> 依觀察者建構；<code>io_dup</code> 經系統呼叫 <code>dup</code> / <code>DuplicateHandle</code> 複製控制代碼。</td><td>完整移轉所有權請優先使用 <code>std::move</code>。</td></tr>
      <tr><td>static_cast&lt;*observer&gt;</td><td>非擁有 <code>*_io_observer</code></td><td>零成本向下投影，直接用於底層系統呼叫、<code>pprint</code>/<code>pscan</code>、<code>mmap</code> 或讀取 <code>native_handle()</code>。</td><td>符合 <code>stream_ref_value_transport_safe_define</code>，可依值安全傳遞且無解構責任。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>向上 Move 回傳具唯一釋放權的上層檔案物件；向下 <code>static_cast</code> 回傳輕量非擁有觀察者（<code>noexcept</code>）。</div>
  <div class="throws"><strong>例外：</strong>向上 <code>fdopen</code> / <code>basic_filebuf</code> 配置或 <code>io_dup</code> 失敗時拋出 <code>fast_io::error</code>；向下觀察者轉型與 <code>release()</code> 皆為 <code>noexcept</code>。</div>
</div>
</div>

<h2 id="verified-example">5. 實測編譯執行的 C++26 跨層驗證範例</h2>
<p>以下程式經 <code>g++ -std=c++26 -O2 -I include -pthread</code> 於 Linux x86-64 實測通過：先開啟最底層 <code>posix_file(io_temp)</code>，由下往上依序 <code>std::move</code> 至 <code>c_file</code> 與 <code>filebuf_file</code>，接著由上往下 <code>static_cast</code> 借用回 <code>c_io_observer</code> 與 <code>posix_io_observer</code>，於頂層寫入並刷新後直接透過底層觀察者進行定位讀寫驗證：</p>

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

    // 1. 開啟最底層（Linux 下 native_file == posix_file）
    posix_file pf{io_temp};
    int const orig_fd{pf.fd};

    // 2. 由下往上 Move: posix_file -> c_file -> filebuf_file
    c_file cf{std::move(pf), open_mode::in | open_mode::out};
    bool const pf_moved_empty{!static_cast<bool>(pf)};

    filebuf_file fb{std::move(cf), open_mode::in | open_mode::out};
    bool const cf_moved_empty{!static_cast<bool>(cf)};

    // 3. 由上往下 Static Cast 為非擁有 io_observer（不複製控制代碼所有權）
    auto c_obs = static_cast<c_io_observer>(fb);
    auto p_obs = static_cast<posix_io_observer>(fb);
    bool const same_fd{p_obs.fd == orig_fd};

    // 4. 於頂層寫入並刷新緩衝區，再直接使用底層 posix_io_observer 定位讀寫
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
<script type="text/x-code" data-lang="text" data-title="實測程式輸出 (GCC 15.2 -std=c++26)">
orig_fd=10 pf_empty=1 cf_empty=1 same_fd=1 c_nonnull=1 end_off=13 tok1=LAYER=6 tok2=FD=10 scan_end=13
</script>
`
});
