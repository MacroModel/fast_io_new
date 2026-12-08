FIO.page('zh-CN', 'drivers', {
  title: '第三方框架适配 (Qt / Asio / LLVM)',
  lead: '通过统一的 fast_io 接口零拷贝读写 Qt、MFC/ATL、LLVM、Boost.Asio、OpenSSL BIO/SSL、Python、计时器、yyjson 与内核日志流。',
  badges: [
    { text: '<fast_io_driver/*.h>', kind: 'info' },
    { text: '零拷贝框架适配', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="overview">1. 可用第三方适配驱动一览</h2>
<p><code>include/fast_io_driver/</code> 下提供了一系列按需引入的轻量级适配器，让你把第三方框架句柄、套接字、GUI 字符串或内核日志输出直接交给 <code>fast_io::io::print</code>、<code>fast_io::io::scan</code> 和 <code>fast_io::concat_*</code>，无需额外内存拷贝或包装流。工程中用到哪一套 SDK，就只包含对应头文件即可：</p>
<table class="params">
  <thead><tr><th>头文件</th><th>提供的关键类型与函数</th><th>适用范围与说明</th></tr></thead>
  <tbody>
    <tr>
      <td><code>&lt;fast_io_driver/openssl_driver.h&gt;</code></td>
      <td><code>fast_io::bio_file</code>、<code>fast_io::ssl_file</code>、<code>fast_io::ssl_context</code></td>
      <td>将 OpenSSL <code>BIO*</code> 与 TLS <code>SSL*</code> 句柄接入 <code>io::print</code> / <code>basic_ibuf</code>。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/timer.h&gt;</code></td>
      <td><code>fast_io::timer</code></td>
      <td>RAII 作用域计时器，析构时以 UTF-8 标签打印经过秒数，例如 <code>timer(u8"label")</code>。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/tsc_timer.h&gt;</code></td>
      <td><code>fast_io::tsc_timer</code></td>
      <td>超低开销 CPU 时间戳计数器作用域计时器，适合微基准测试。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/qt.h&gt;</code></td>
      <td><code>fast_io::qt_file</code>、<code>fast_io::u16concat_qt_qstring</code></td>
      <td>适配 <code>QFile*</code> 流及直接打印/构造 <code>QString</code> / <code>QVariant</code>（未在本地编译——需 Qt 头文件）。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/llvm.h&gt;</code></td>
      <td><code>fast_io::llvm::raw_fd_ostream_file</code>、<code>basic_general_raw_ostream_io_observer</code></td>
      <td>直接向 LLVM <code>raw_ostream</code> / <code>raw_fd_ostream</code> 写入内容（未在本地编译——需 LLVM 头文件）。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/mfc.h&gt;</code></td>
      <td><code>fast_io::mfc_file</code>、<code>fast_io::atl_file</code>、<code>fast_io::concat_atl_cstring</code></td>
      <td>适配 Windows MFC <code>CFile*</code>、ATL 句柄与 <code>CString</code>（未在本地编译——仅限 Windows MFC/ATL）。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/asio_driver.h&gt;</code></td>
      <td><code>fast_io::asio_driver::ip_tcp_socket_io_observer</code></td>
      <td>Boost.Asio 或独立版 Asio TCP 套接字的零开销观察器（未在本地编译——需 Asio 头文件）。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/boost_iostreams.h&gt;</code></td>
      <td><code>fast_io::boost_iostreams</code></td>
      <td>将 <code>fast_io</code> 设备桥接到 Boost.Iostreams 管道（未在本地编译——需 Boost 头文件）。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/python/pyobject.h&gt;</code></td>
      <td><code>fast_io::pyobject_file</code>、<code>fast_io::concat_pyobject_file</code></td>
      <td>直接针对 CPython <code>PyObject*</code> 进行 UTF-8 打印与拼接（未在本地编译——需 <code>Python.h</code>）。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/posix_iconv.h&gt;</code></td>
      <td><code>fast_io::oiconv_file</code>、<code>fast_io::iiconv_file</code></td>
      <td>封装 POSIX <code>iconv_t</code> 句柄实现代码页转码输入输出流。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/yyjson.h&gt;</code></td>
      <td><code>fast_io::yyjson</code> 辅助接口</td>
      <td>与 <code>yyjson</code> 集成的零拷贝 JSON 读取与打印桥梁（未在本地编译——需 <code>yyjson.h</code>）。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/tbb.h&gt;</code></td>
      <td><code>fast_io::parallel::tbb_parallel</code></td>
      <td>将 <code>fast_io</code> 并行工作负载桥接到 oneTBB 任务竞技场（未在本地编译——需 oneTBB）。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/linux_kernel.h&gt;</code> / <code>nt_kernel.h</code></td>
      <td><code>fast_io::kpr</code>、<code>fast_io::u8kpr</code> / <code>fast_io::u8nt_dbg</code></td>
      <td>向 Linux <code>printk</code> 或 Windows <code>DbgPrint</code> 直接输出格式化内核调试信息（仅限内核态构建）。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/zlib_driver.h&gt;</code></td>
      <td><code>fast_io::zlib::gz_file</code>、<code>basic_gz_io_observer</code></td>
      <td>迁移前的历史封装文件，仅供参考，不推荐用于新项目构建。</td>
    </tr>
  </tbody>
</table>

<h2 id="openssl-timer">2. OpenSSL BIO 与作用域计时器（本地已编译验证）</h2>
<p>OpenSSL <code>libcrypto</code> 与 <code>fast_io_driver/timer.h</code> 在当前 Linux 环境可开箱即用。将已分配的 <code>BIO*</code>（如 <code>BIO_new(BIO_s_mem())</code>）传入 <code>fast_io::bio_file</code>，即可在作用域退出时由 RAII 自动调用 <code>BIO_free</code>；若句柄所有权由 OpenSSL 上下文管理，则使用非持有 <code>fast_io::bio_io_observer</code>。当要对 <code>bio_file</code> 调用 <code>fast_io::io::scan</code> 时，先用 <code>fast_io::basic_ibuf&lt;fast_io::bio_file&gt;</code> 包一层输入缓冲。</p>

<h3 id="api-drivers">驱动接口参数说明</h3>
<table class="params">
  <thead><tr><th>调用 / 类型</th><th>参数</th><th>含义与调用规则</th></tr></thead>
  <tbody>
    <tr>
      <td><code>fast_io::bio_file(bio_ptr)</code></td>
      <td><code>bio_ptr</code></td>
      <td>有效的 OpenSSL <code>BIO *</code> 指针（如 <code>BIO_new(BIO_s_mem())</code>）；<code>bio_file</code> 会在析构时负责释放。</td>
    </tr>
    <tr>
      <td><code>fast_io::timer(label)</code></td>
      <td><code>label</code></td>
      <td>UTF-8 计时标签字面量（如 <code>u8"openssl_bio_write"</code>）；析构时把耗时秒数输出到 <code>fast_io::u8err()</code>。</td>
    </tr>
    <tr>
      <td><code>fast_io::basic_ibuf&lt;fast_io::bio_file&gt;(std::move(mem))</code></td>
      <td><code>mem</code></td>
      <td>把支持输入读取的 <code>bio_file</code> 移入缓冲适配器，从而支持逐行/逐词 <code>io::scan</code> 而无需逐字节调用底层的读写函数。</td>
    </tr>
  </tbody>
</table>

<h2 id="verified-example">3. 完整可编译示例（C++26）</h2>
<p>该示例创建内存态 OpenSSL <code>BIO</code>，配合 <code>fast_io::timer</code> 统计混用 <code>fast_io::io::println</code> 与原生 <code>BIO_printf</code> 的写入耗时，再经由 <code>fast_io::basic_ibuf&lt;fast_io::bio_file&gt;</code> 将两行文本扫回程序：</p>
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
<p>使用 <code>g++ -std=c++26 -O2 -I include -pthread drivers_demo.cc -lcrypto</code> 编译并在本地运行输出：</p>
<pre><code>openssl_bio_write:0.000003035s
line1=from fast_io | line2=from BIO_printf</code></pre>

<h2 id="sdk-snippets">4. 其他 SDK 用法示意（未在此环境编译）</h2>
<p>若工程本身已链接 Qt 或 LLVM，只需包含对应驱动头文件即可直接输出或拼接框架类型：</p>
<pre><code>// Qt 示例（未在本地编译——需要安装 Qt 头文件与库）
// #include &lt;QString&gt;
// #include &lt;fast_io_driver/qt.h&gt;
// QString title = fast_io::u16concat_qt_qstring(u"Job-", 42);
// fast_io::io::println(fast_io::u8out(), title);

// LLVM 示例（未在本地编译——需要安装 LLVM 头文件与库）
// #include &lt;fast_io_driver/llvm.h&gt;
// fast_io::llvm::raw_fd_ostream_file out("report.log", fast_io::open_mode::out);
// fast_io::io::println(out, "LLVM IR pass count=", 12);</code></pre>

<h2 id="pitfalls">5. 常见陷阱</h2>
<ul>
  <li><strong>传给 <code>bio_file</code> 的应是 <code>BIO*</code> 而非 <code>BIO_METHOD*</code></strong>：必须先调用 <code>BIO_new(BIO_s_mem())</code>；直接传 <code>BIO_s_mem()</code> 会导致构造函数重载匹配失败。</li>
  <li><strong>对 <code>bio_file</code> 调用 <code>io::scan</code> 前记得加缓冲</strong>：无缓冲的 <code>bio_file</code> 不支持直接格式化扫描，请先移入 <code>fast_io::basic_ibuf&lt;fast_io::bio_file&gt;</code>。</li>
  <li><strong>注意 <code>zlib_driver.h</code> 为历史文件</strong>：<code>zlib_driver.h</code> 仍残留迁移前接口，建议新工程改用系统管道或外部 zlib 缓冲，勿直接在新代码中依赖它。</li>
</ul>

<div class="callout note">
  <strong>想了解底层实现原理？</strong> 请阅读 <a href="#/device-layers">设备分层与安全转换</a>，了解第三方适配器如何融入 <code>fast_io</code> 的分层设备模型。
</div>
`
});
