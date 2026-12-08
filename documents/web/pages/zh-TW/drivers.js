FIO.page('zh-TW', 'drivers', {
  title: '第三方框架適配 (Qt / Asio / LLVM)',
  lead: '透過統一的 fast_io API 直接零複製格式化與掃描 Qt、MFC/ATL、LLVM、Boost.Asio、OpenSSL BIO/SSL、Python、計時器、yyjson 與核心日誌串流。',
  badges: [
    { text: '<fast_io_driver/*.h>', kind: 'info' },
    { text: '零複製框架配接器', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="overview">1. 可用的第三方框架驅動一覽</h2>
<p><code>include/fast_io_driver/</code> 提供了一系列可依需求引入的配接器，讓你直接將第三方檔案控制代碼、Socket、GUI 字串與核心日誌介面傳給 <code>fast_io::io::print</code>、<code>fast_io::io::scan</code> 與 <code>fast_io::concat_*</code>，免去額外記憶體配置與拷貝負擔。專案只需引入對應 SDK 的單一標頭檔即可：</p>
<table class="params">
  <thead><tr><th>標頭檔</th><th>匯出型別與輔助函式</th><th>整合範圍與說明</th></tr></thead>
  <tbody>
    <tr>
      <td><code>&lt;fast_io_driver/openssl_driver.h&gt;</code></td>
      <td><code>fast_io::bio_file</code>、<code>fast_io::ssl_file</code>、<code>fast_io::ssl_context</code></td>
      <td>配合 <code>io::print</code> / <code>basic_ibuf</code> 乾淨讀寫 OpenSSL <code>BIO*</code> 與 TLS <code>SSL*</code> 控制代碼。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/timer.h&gt;</code></td>
      <td><code>fast_io::timer</code></td>
      <td>RAII 作用域計時器，離開作用域時以 UTF-8 標籤輸出耗時秒數，如 <code>timer(u8"label")</code>。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/tsc_timer.h&gt;</code></td>
      <td><code>fast_io::tsc_timer</code></td>
      <td>適合微基準效能測試的低負擔 CPU 時間戳記計數器作用域計時器。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/qt.h&gt;</code></td>
      <td><code>fast_io::qt_file</code>、<code>fast_io::u16concat_qt_qstring</code></td>
      <td>包裝 <code>QFile*</code> 串流並直接輸出或建構 <code>QString</code> / <code>QVariant</code>（未於本地編譯——需 Qt 標頭檔）。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/llvm.h&gt;</code></td>
      <td><code>fast_io::llvm::raw_fd_ostream_file</code>、<code>basic_general_raw_ostream_io_observer</code></td>
      <td>直接寫入 LLVM <code>raw_ostream</code> / <code>raw_fd_ostream</code> 輸出端（未於本地編譯——需 LLVM 標頭檔）。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/mfc.h&gt;</code></td>
      <td><code>fast_io::mfc_file</code>、<code>fast_io::atl_file</code>、<code>fast_io::concat_atl_cstring</code></td>
      <td>適配 Windows MFC <code>CFile*</code>、ATL 控制代碼與 <code>CString</code>（未於本地編譯——僅限 Windows MFC/ATL）。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/asio_driver.h&gt;</code></td>
      <td><code>fast_io::asio_driver::ip_tcp_socket_io_observer</code></td>
      <td>Boost.Asio 或獨立 Asio TCP Socket 的零負擔觀察器（未於本地編譯——需 Asio 標頭檔）。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/boost_iostreams.h&gt;</code></td>
      <td><code>fast_io::boost_iostreams</code></td>
      <td>將 <code>fast_io</code> 裝置橋接到 Boost.Iostreams 管線（未於本地編譯——需 Boost 標頭檔）。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/python/pyobject.h&gt;</code></td>
      <td><code>fast_io::pyobject_file</code>、<code>fast_io::concat_pyobject_file</code></td>
      <td>針對 CPython <code>PyObject*</code> 物件直接執行 UTF-8 格式化輸出與串接（未於本地編譯——需 <code>Python.h</code>）。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/posix_iconv.h&gt;</code></td>
      <td><code>fast_io::oiconv_file</code>、<code>fast_io::iiconv_file</code></td>
      <td>包裝 POSIX <code>iconv_t</code> 描述子以提供字碼頁轉換輸入／輸出串流。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/yyjson.h&gt;</code></td>
      <td><code>fast_io::yyjson</code> 輔助函式</td>
      <td>與 <code>yyjson</code> 整合的零複製 JSON 讀取與輸出橋接（未於本地編譯——需 <code>yyjson.h</code>）。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/tbb.h&gt;</code></td>
      <td><code>fast_io::parallel::tbb_parallel</code></td>
      <td>將 <code>fast_io</code> 平行工作負載轉送至 oneTBB 工作排程區域（未於本地編譯——需 oneTBB）。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/linux_kernel.h&gt;</code> / <code>nt_kernel.h</code></td>
      <td><code>fast_io::kpr</code>、<code>fast_io::u8kpr</code> / <code>fast_io::u8nt_dbg</code></td>
      <td>直接向 Linux <code>printk</code> 或 Windows <code>DbgPrint</code> 輸出格式化核心除錯訊息（僅限核心建置）。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/zlib_driver.h&gt;</code></td>
      <td><code>fast_io::zlib::gz_file</code>、<code>basic_gz_io_observer</code></td>
      <td>舊版介面遷移前遺留包裝，僅供參考，不建議在新專案中使用。</td>
    </tr>
  </tbody>
</table>

<h2 id="openssl-timer">2. OpenSSL BIO 與作用域計時器（已於本機編譯實測）</h2>
<p>OpenSSL <code>libcrypto</code> 與 <code>fast_io_driver/timer.h</code> 在 Linux 環境中可立即運作。將擁有所有權的 <code>BIO*</code>（如 <code>BIO_new(BIO_s_mem())</code>）傳給 <code>fast_io::bio_file</code>，即可在離開作用域時由 RAII 自動呼叫 <code>BIO_free</code> 釋放資源；若所有權仍由 OpenSSL 上下文掌控，則改以非持有之 <code>fast_io::bio_io_observer</code> 指向 <code>.bio = ptr</code>。欲對輸入端 <code>bio_file</code> 呼叫 <code>fast_io::io::scan</code> 前，請先以 <code>fast_io::basic_ibuf&lt;fast_io::bio_file&gt;</code> 包裹緩衝。</p>

<h3 id="api-drivers">驅動參數說明</h3>
<table class="params">
  <thead><tr><th>呼叫 / 型別</th><th>參數</th><th>意義與呼叫規則</th></tr></thead>
  <tbody>
    <tr>
      <td><code>fast_io::bio_file(bio_ptr)</code></td>
      <td><code>bio_ptr</code></td>
      <td>有效的 OpenSSL <code>BIO *</code> 指標（例如 <code>BIO_new(BIO_s_mem())</code>）；<code>bio_file</code> 解構時負責釋放該資源。</td>
    </tr>
    <tr>
      <td><code>fast_io::timer(label)</code></td>
      <td><code>label</code></td>
      <td>UTF-8 字串字面常數（如 <code>u8"openssl_bio_write"</code>）；解構時將經過秒數印至 <code>fast_io::u8err()</code>。</td>
    </tr>
    <tr>
      <td><code>fast_io::basic_ibuf&lt;fast_io::bio_file&gt;(std::move(mem))</code></td>
      <td><code>mem</code></td>
      <td>將支援讀取的串流移入緩衝配接器，讓按行或按欄位的 <code>io::scan</code> 無須逐位元組進行系統呼叫。</td>
    </tr>
  </tbody>
</table>

<h2 id="verified-example">3. 完整可編譯範例（C++26）</h2>
<p>本範例配置記憶體內 OpenSSL <code>BIO</code>，利用 <code>fast_io::timer</code> 量測混合 <code>fast_io::io::println</code> 與 <code>BIO_printf</code> 的寫入耗時，再經由 <code>fast_io::basic_ibuf&lt;fast_io::bio_file&gt;</code> 將兩行文字掃回並印出：</p>
<script type="text/x-code">
#include <string>
#include <string_view>
#include <openssl/bio.h>
#include <fast_io.h>
#include <fast_io_driver/openssl_driver.h>
#include <fast_io_driver/timer.h>

int main() {
    fast_io::bio_file mem(BIO_new(BIO_s_mem()));
    {
        fast_io::timer tm(u8"openssl_bio_write");
        fast_io::io::println(mem, "from fast_io");
        BIO_printf(mem.bio, "from BIO_printf\n");
    }

    fast_io::basic_ibuf<fast_io::bio_file> in(std::move(mem));
    std::string line1, line2;
    fast_io::io::scan(in, fast_io::mnp::line_get(line1), fast_io::mnp::line_get(line2));
    fast_io::io::println("line1=", line1, " | line2=", line2);
}
</script>
<p>使用 <code>g++ -std=c++26 -O2 -I include -pthread drivers_demo.cc -lcrypto</code> 編譯並於本地執行輸出：</p>
<pre><code>openssl_bio_write:0.000003035s
line1=from fast_io | line2=from BIO_printf</code></pre>

<h2 id="sdk-snippets">4. 其他 SDK 使用範例（未於此環境編譯）</h2>
<p>若專案本身已連結 Qt 或 LLVM，只需引入對應驅動標頭檔即可直接輸出或串接其型別：</p>
<pre><code>// Qt 範例（未於本地編譯——需 Qt 標頭檔與程式庫）
// #include &lt;QString&gt;
// #include &lt;fast_io_driver/qt.h&gt;
// QString title = fast_io::u16concat_qt_qstring(u"Job-", 42);
// fast_io::io::println(fast_io::u8out(), title);

// LLVM 範例（未於本地編譯——需 LLVM 標頭檔與程式庫）
// #include &lt;fast_io_driver/llvm.h&gt;
// fast_io::llvm::raw_fd_ostream_file out("report.log", fast_io::open_mode::out);
// fast_io::io::println(out, "LLVM IR pass count=", 12);</code></pre>

<h2 id="pitfalls">5. 常見陷阱</h2>
<ul>
  <li><strong>傳給 <code>bio_file</code> 的必須是 <code>BIO*</code> 而非 <code>BIO_METHOD*</code></strong>：請先呼叫 <code>BIO_new(BIO_s_mem())</code>；直接傳入 <code>BIO_s_mem()</code> 會導致建構子多載解析失敗。</li>
  <li><strong>對 <code>bio_file</code> 執行 <code>io::scan</code> 前請先加上緩衝</strong>：未經緩衝的 OpenSSL <code>bio_file</code> 不允許直接格式化掃描，務必先移動至 <code>fast_io::basic_ibuf&lt;fast_io::bio_file&gt;</code>。</li>
  <li><strong>留意 <code>zlib_driver.h</code> 為歷史遺留檔</strong>：<code>zlib_driver.h</code> 仍參照介面遷移前之特性，建議改用作業系統管線或外部 zlib 緩衝區，勿直接在新程式碼中依賴。</li>
</ul>

<div class="callout note">
  <strong>想了解底層運作原理？</strong> 請閱讀 <a href="#/device-layers">裝置階層與安全轉換</a>，瞭解各配接器如何將原生框架控制代碼對映至 <code>fast_io</code> 的分層 I/O 堆疊。
</div>
`
});
