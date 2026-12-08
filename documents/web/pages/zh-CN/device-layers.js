FIO.page('zh-CN', 'device-layers', {
  title: '六层文件架构与跨层互操作',
  lead: '从底层宿主/内核描述符逐级向上移动（std::move）到 std::basic_filebuf，以及自顶向下 zero-cost static_cast 为低层 io_observer 的完整所有权与借用模型。',
  badges: [
    { kind: 'info', text: '6 层文件栈' },
    { kind: 'accent', text: '从下往上 Move · 从上往下 Cast' },
    { kind: 'ok', text: '零开销 Observer 借用' }
  ],
  html: String.raw`
<div class="callout note">
  <p class="callout-title">只想用常规方式打开、读写文件？</p>
  <p>本开发者文档专门剖析六层文件包装栈与句柄所有权互操作机制。日常使用 <code>native_file</code>、<code>obuf_file</code> 与 <code>ibuf_file</code> 请先阅读用户指南 <a href="#/tut-files">文件与路径</a>。</p>
</div>

<h2 id="layer-hierarchy">1. 六层文件体系架构（从底到顶）</h2>
<p><code>fast_io</code> 将全部宿主文件抽象组织为一棵严格分层的 6 级文件栈，跨越裸宿主描述符直达 C++ 标准库流缓冲区。在各平台上，<a class="src" data-src="include/fast_io_hosted/platforms/native_base.h" data-line="40">native_base.h</a> 会直接把 <code>fast_io::native_file</code> 别名为当前系统可用的最低通用内核层（POSIX/Linux/macOS 上为 <code>basic_posix_file&lt;char&gt;</code>，NT/Windows 上为 <code>basic_nt_file&lt;char&gt;</code>，Win9x 上为 <code>basic_win32_file&lt;char&gt;</code>）：</p>

<div class="table-wrap">
<table>
  <thead><tr><th>层级（从底到顶）</th><th>所有权文件类 / 观察者（<code>io_observer</code>）</th><th>原生句柄</th><th>头文件源码</th><th>职责与缓冲层次</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>1（最底层）· Wine</strong></td>
      <td><code>wine_file</code> / <code>wine_io_observer</code><br/>（<code>basic_wine_family_*</code>）</td>
      <td><code>wine_host_fd_t</code></td>
      <td><a class="src" data-src="include/fast_io_hosted/platforms/wine/wine.h" data-line="14">wine/wine.h</a></td>
      <td>Wine Unix 调用逃生通道内的宿主描述符（类 Unix 宿主中 <code>host_fd</code> 带 +1 偏移）。</td>
    </tr>
    <tr>
      <td><strong>2 · NT 原生层</strong></td>
      <td><code>nt_file</code>、<code>zw_file</code> / <code>nt_io_observer</code><br/>（<code>basic_nt_family_*</code>）</td>
      <td><code>void *</code>（NT <code>HANDLE</code>）</td>
      <td><a class="src" data-src="include/fast_io_hosted/platforms/nt.h" data-line="661">platforms/nt.h</a></td>
      <td>直接系统调用 <code>NtReadFile</code> / <code>NtWriteFile</code> / <code>Zw*</code>；支持大小写敏感与 <code>io_kernel</code> 命名空间。</td>
    </tr>
    <tr>
      <td><strong>3 · Win32 API 层</strong></td>
      <td><code>win32_file</code> / <code>win32_io_observer</code><br/>（<code>basic_win32_family_*</code>）</td>
      <td><code>void *</code>（<code>HANDLE</code>）</td>
      <td><a class="src" data-src="include/fast_io_hosted/platforms/win32.h" data-line="573">platforms/win32.h</a></td>
      <td>Kernel32 <code>ReadFile</code> / <code>WriteFile</code> / <code>CreateFileW</code> 封装；与 NT 层共享底层 <code>HANDLE</code> 值。</td>
    </tr>
    <tr>
      <td><strong>4 · POSIX 层</strong></td>
      <td><code>posix_file</code>、<code>dos_file</code> / <code>posix_io_observer</code><br/>（<code>basic_posix_family_*</code>）</td>
      <td><code>int</code>（<code>fd</code>）</td>
      <td><a class="src" data-src="include/fast_io_hosted/platforms/posix.h" data-line="483">platforms/posix.h</a></td>
      <td>无缓冲 <code>read</code>/<code>write</code>/<code>pread</code>/<code>pwrite</code> 文件描述符系统调用（并在 Windows/Cygwin 桥接 CRT fd）。</td>
    </tr>
    <tr>
      <td><strong>5 · C stdio 层</strong></td>
      <td><code>c_file</code>、<code>c_file_unlocked</code> / <code>c_io_observer</code><br/>（<code>basic_c_family_*</code>）</td>
      <td><code>std::FILE *</code></td>
      <td><a class="src" data-src="include/fast_io_legacy_impl/c/impl.h" data-line="679">c/impl.h</a></td>
      <td>直接访问 libc <code>FILE*</code> 内部缓冲指针（支持 glibc、MSVCRT、UCRT、musl 与 BSD libc）。</td>
    </tr>
    <tr>
      <td><strong>6（最顶层）· C++ 流缓冲层</strong></td>
      <td><code>filebuf_file</code> / <code>filebuf_io_observer</code><br/>（<code>basic_filebuf_file</code>、<code>basic_general_streambuf_io_observer</code>）</td>
      <td><code>std::basic_filebuf&lt;CharT&gt; *</code></td>
      <td><a class="src" data-src="include/fast_io_legacy_impl/filebuf/filebuf_file.h" data-line="7">filebuf_file.h</a><br/><a class="src" data-src="include/fast_io_legacy_impl/filebuf/streambuf_io_observer.h" data-line="13">streambuf_io_observer.h</a></td>
      <td>构造并适配 <code>std::basic_filebuf</code>（libstdc++、libc++、MSVC STL），挂接于 <code>c_file</code> 之上以便与传统 iostream 互操作。</td>
    </tr>
  </tbody>
</table>
</div>

<div class="callout info">
  <p class="callout-title">六层文件核心法则：从下往上做 Move，从上往下做 Static Cast</p>
  <p>所有权转换严格单向递增：<strong>从底层往高层我们执行移动构造（<code>std::move</code>）</strong>，耗尽低层句柄所有权，确保仅由最高层析构释放资源；<strong>从高层往底层我们执行 <code>static_cast</code> 转为低层 <code>io_observer</code></strong>，零开销非拥有地借用底层内核描述符或 <code>FILE*</code>。</p>
</div>

<h2 id="upward-move">2. 从下往上的所有权转移（<code>std::move</code> 与 <code>io_construct_t</code>）</h2>
<p>较高层次会在低层内核句柄外建立用户态表项与缓冲区（CRT fd 表、<code>FILE*</code> 缓冲与锁或 C++ <code>std::basic_filebuf</code> 虚表对象）。通过右值引用移动构造即可安全向上移交唯一所有权，绝不重复关闭：</p>
<ul>
  <li><strong>POSIX &rarr; C stdio</strong>（<a class="src" data-src="include/fast_io_legacy_impl/c/impl.h" data-line="1018">c/impl.h:1018</a>）：<code>c_file cf{std::move(pf), open_mode::in | open_mode::out}</code> 调用 <code>my_c_file_open_impl(phd.fd, om)</code>（即 <code>fdopen</code> / <code>_fdopen</code>）封装 <code>FILE*</code>，并立刻将源 <code>phd.fd</code> 置为 <code>-1</code>。</li>
  <li><strong>C stdio / POSIX &rarr; <code>filebuf_file</code></strong>（<a class="src" data-src="include/fast_io_legacy_impl/filebuf/filebuf_file.h" data-line="34">filebuf_file.h:34–56</a>）：移动构造 <code>basic_filebuf_file</code> 时基于 <code>chd.fp</code> 打开 STL <code>basic_filebuf</code> 并将 <code>chd.fp = nullptr</code>；若直接传入右值 <code>posix_file</code>，内部先构造 <code>basic_c_file_unlocked</code> 再上移。</li>
  <li><strong>NT / Win32 &rarr; POSIX / C / filebuf（Windows 与 Cygwin）</strong>（<a class="src" data-src="include/fast_io_hosted/platforms/posix.h" data-line="1783">posix.h:1783</a>、<a class="src" data-src="include/fast_io_legacy_impl/c/impl.h" data-line="1031">c/impl.h:1031</a>）：消费 Win32/NT 句柄打开 CRT/Cygwin 描述符并释放原句柄所有权。</li>
  <li><strong>通过 <code>io_construct_t</code> 与 <code>io_dup_t</code> 桥接</strong>：若低层句柄由外部持有（如标准流或外部 C 接口），可传 <code>fast_io::io_construct</code> 标签自低层 <code>io_observer</code> 构造上层句柄；若要各自独立管理生命周期，可使用 <code>fast_io::io_dup</code> 执行系统级 <code>dup</code> / <code>DuplicateHandle</code>。</li>
</ul>

<h2 id="downward-cast">3. 从上往下的零开销借用（<code>static_cast</code> 至低层 <code>io_observer</code>）</h2>
<p>上层观察者统一提供 <code>explicit operator basic_&lt;lower&gt;_io_observer&lt;...&gt;() const noexcept</code>，允许任意高层文件（如 <code>filebuf_file</code> 或 <code>c_file</code>）无需任何复制或系统调用即可直接向下借用，解锁高速无锁写、定位 <code>io::pprint</code>/<code>io::pscan</code>、内存映射与进程重定向：</p>
<ul>
  <li><strong><code>basic_general_streambuf_io_observer</code></strong>（<a class="src" data-src="include/fast_io_legacy_impl/filebuf/streambuf_io_observer.h" data-line="39">streambuf_io_observer.h:39–60</a>）经 <code>fp_hack</code> 实现向 <code>c_io_observer</code>、<code>posix_io_observer</code>、<code>win32_io_observer</code> 与 <code>nt_io_observer</code> 的逐级强转。</li>
  <li><strong><code>basic_c_family_io_observer</code></strong>（<a class="src" data-src="include/fast_io_legacy_impl/c/impl.h" data-line="703">c/impl.h:703–717</a>）经 <code>my_fileno_impl</code> 转为 <code>posix_io_observer</code> / <code>win32_io_observer</code> / <code>nt_io_observer</code>，同时提供 <code>unlocked_handle()</code> 剥离线程锁开销。</li>
  <li><strong><code>basic_posix_family_io_observer</code></strong>（<a class="src" data-src="include/fast_io_hosted/platforms/posix.h" data-line="501">posix.h:501–509</a>）在 Windows/Cygwin 下通过 <code>my_get_osfile_handle(fd)</code> 强转为 <code>win32_io_observer</code> / <code>nt_io_observer</code>。</li>
  <li><strong><code>basic_win32_family_io_observer</code></strong>（<a class="src" data-src="include/fast_io_hosted/platforms/win32.h" data-line="590">win32.h:590</a>）以同一内核 <code>HANDLE</code> 零代价投影为 <code>nt_io_observer</code>。</li>
</ul>

<div class="callout warn">
  <p class="callout-title">借用低层观察者前须刷新上层用户态缓冲</p>
  <p>向下强转为 <code>posix_io_observer</code> 或 <code>nt_io_observer</code> 将直接操作内核，绕过 <code>FILE*</code> 与 <code>std::basic_filebuf</code> 的用户态缓冲区。因此在切换至低层定位或直写操作前，务必先调用 <code>fb.fb-&gt;pubsync()</code> / <code>fflush</code> / <code>io_stream_buffer_flush</code> 刷出待发字节；且观察者不得长于宿主文件生命周期保存。</p>
</div>

<h2 id="observer-api">4. 跨层 Move 与 Static Cast 接口参考</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 1. 从下往上 Move（转移唯一所有权，源对象句柄置空）
basic_c_family_file(basic_posix_family_file<pfamily, ch_type> &&phd, open_mode om);
basic_filebuf_file(basic_c_family_file<family, char_type> &&chd, open_mode mode);
basic_filebuf_file(basic_posix_family_file<family, char_type> &&piohd, open_mode mode);

// 2. 通过 io_construct_t 借用构建，或 io_dup_t 复制独立内核句柄
explicit constexpr basic_c_family_file(io_construct_t, basic_posix_family_io_observer<pfamily, ch_type> piob, open_mode om) noexcept;
basic_filebuf_file(io_construct_t, basic_c_family_io_observer<family, char_type> ciob, open_mode mode);
basic_posix_family_file(io_dup_t, basic_posix_family_io_observer<family, ch_type> piob);

// 3. 从上往下 Cast（显式转换运算符得到低层非拥有 io_observer）
explicit operator basic_c_family_io_observer<family, char_type>() const noexcept;
explicit operator basic_posix_family_io_observer<fam, char_type>() const noexcept;
explicit operator basic_win32_family_io_observer<fam, char_type>() const noexcept;
explicit operator basic_nt_family_io_observer<fam, char_type>() const noexcept;
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io</code>。源码位置：<a class="src" data-src="include/fast_io_hosted/platforms/posix.h" data-line="501">posix.h</a>、<a class="src" data-src="include/fast_io_legacy_impl/c/impl.h" data-line="703">c/impl.h</a>、<a class="src" data-src="include/fast_io_legacy_impl/filebuf/filebuf_file.h" data-line="27">filebuf_file.h</a>、<a class="src" data-src="include/fast_io_legacy_impl/filebuf/streambuf_io_observer.h" data-line="39">streambuf_io_observer.h</a>。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>所有权与注意事项</th></tr></thead>
    <tbody>
      <tr><td>phd / chd / piohd</td><td>低层文件右值引用（<code>&&</code>）</td><td>被消费并上移封装的 <code>posix_file</code>、<code>c_file</code> 或 Windows/NT 文件。</td><td>移动后源对象立即归零（<code>fd = -1</code>、<code>fp = nullptr</code>、<code>handle = nullptr</code>）。</td></tr>
      <tr><td>om / mode</td><td><code>fast_io::open_mode</code></td><td>在 OS 句柄之上创建 CRT / <code>FILE*</code> / <code>streambuf</code> 包装时所需的打开模式。</td><td>须与底层描述符权限兼容（读写临时文件通常为 <code>in | out</code>）。</td></tr>
      <tr><td>io_construct / io_dup</td><td>标签常量（<code>io_construct_t</code>、<code>io_dup_t</code>）</td><td><code>io_construct</code> 基于观察者构建；<code>io_dup</code> 经系统调用 <code>dup</code> / <code>DuplicateHandle</code> 复制句柄。</td><td>完全转移所有权请优先使用 <code>std::move</code>。</td></tr>
      <tr><td>static_cast&lt;*observer&gt;</td><td>非拥有 <code>*_io_observer</code></td><td>零成本向下投影，直接用于底层系统调用、<code>pprint</code>/<code>pscan</code>、<code>mmap</code> 或读取 <code>native_handle()</code>。</td><td>满足 <code>stream_ref_value_transport_safe_define</code>，可按值安全传递且不带析构责任。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>向上 Move 返回具有唯一析构权的上层文件对象；向下 <code>static_cast</code> 返回轻量非拥有观察者（<code>noexcept</code>）。</div>
  <div class="throws"><strong>异常：</strong>向上 <code>fdopen</code> / <code>basic_filebuf</code> 分配或 <code>io_dup</code> 失败时抛出 <code>fast_io::error</code>；向下观察者强转与 <code>release()</code> 均为 <code>noexcept</code>。</div>
</div>
</div>

<h2 id="verified-example">5. 已编译运行的 C++26 跨层验证示例</h2>
<p>以下程序经 <code>g++ -std=c++26 -O2 -I include -pthread</code> 在 Linux x86-64 实测通过：先创建底层 <code>posix_file(io_temp)</code>，自下而上依次 <code>std::move</code> 至 <code>c_file</code> 与 <code>filebuf_file</code>，随后自顶向下 <code>static_cast</code> 借用回 <code>c_io_observer</code> 与 <code>posix_io_observer</code>，在顶层写入并刷新后，直接经底层观察者进行定位读写验证：</p>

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

    // 1. 打开最底层（Linux 下 native_file == posix_file）
    posix_file pf{io_temp};
    int const orig_fd{pf.fd};

    // 2. 从下往上 Move: posix_file -> c_file -> filebuf_file
    c_file cf{std::move(pf), open_mode::in | open_mode::out};
    bool const pf_moved_empty{!static_cast<bool>(pf)};

    filebuf_file fb{std::move(cf), open_mode::in | open_mode::out};
    bool const cf_moved_empty{!static_cast<bool>(cf)};

    // 3. 从上往下 Static Cast 为非拥有 io_observer（零复制句柄）
    auto c_obs = static_cast<c_io_observer>(fb);
    auto p_obs = static_cast<posix_io_observer>(fb);
    bool const same_fd{p_obs.fd == orig_fd};

    // 4. 在顶层写入并刷新缓冲区，再直接使用底层 posix_io_observer 定位读写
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
<script type="text/x-code" data-lang="text" data-title="实测程序输出 (GCC 15.2 -std=c++26)">
orig_fd=10 pf_empty=1 cf_empty=1 same_fd=1 c_nonnull=1 end_off=13 tok1=LAYER=6 tok2=FD=10 scan_end=13
</script>
`
});
