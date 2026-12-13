FIO.page('zh-CN', 'header-map', {
  title: '头文件组织与目录架构图',
  lead: '完整梳理 include/ 下所有顶层入口头文件、11 个内部实现子树、独立 freestanding 与宿主 hosted 边界及正确的包含顺序契约。',
  badges: [
    { kind: 'accent', text: '10 个顶层入口头文件' },
    { kind: 'info', text: '11 个源码子树' },
    { kind: 'ok', text: 'Freestanding -> Hosted 分层' }
  ],
  html: String.raw`
<h2 id="entry-headers">1. <code>include/</code> 下的顶层公开入口头文件</h2>
<p><code>fast_io</code> 采用纯头文件模块化架构，各入口按运行环境能力从无操作系统裸机（Freestanding）逐级递增至完整宿主系统（Hosted）（参见 <a href="#/install">安装与构建</a>）：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>头文件</th><th>包含传递链</th><th>环境要求</th><th>暴露命名空间与核心组件</th></tr></thead>
  <tbody>
    <tr><td><a class="src" data-src="include/fast_io_concept.h" data-line="1">fast_io_concept.h</a></td><td><code>fast_io_core_impl/concepts/impl.h</code>（零 OS 依赖）</td><td>Freestanding（仅需 <code>&lt;version&gt;</code>、<code>&lt;concepts&gt;</code>、<code>&lt;type_traits&gt;</code>）</td><td><code>fast_io</code> 值域 V 与 SRP 设备域 D 概念体系、<code>tx</code>/<code>parallel</code>/<code>async</code> 概念网络及 §1–9 形式化总览。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_core.h" data-line="1">fast_io_core.h</a></td><td>包含 <code>fast_io_concept.h</code> 与核心无分配算法</td><td>Freestanding（甚至不依赖动态内存分配）</td><td><code>fast_io::{io, mnp, operations, tx, parallel}</code>：位/字节序原语、整数/转码格式化、<code>parse_by_scan</code>、<code>to</code>、<code>concat</code> 引擎与缓冲/区域视图。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_freestanding.h" data-line="1">fast_io_freestanding.h</a></td><td>包含 <code>fast_io_core.h</code> 与缓冲/浮点/协程核心</td><td>Freestanding + 分配器与异常支持</td><td>新增 <code>basic_io_buffer</code>、装饰器/过滤器、Ryu/Grisu 浮点算法、序列化编解码、协程异步原语与 <code>tx::write_batch</code>。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_hosted.h" data-line="1">fast_io_hosted.h</a></td><td>包含 <code>fast_io_freestanding.h</code> 与平台系统调用层</td><td>Hosted（Linux、BSD、macOS、Windows、WASI）</td><td><code>native_file</code>、<code>posix_file</code>、<code>win32_file</code>、<code>nt_file</code>、<code>zw_file</code>、文件加载器、mmap、<code>work_stealing_pool</code>、<code>io_uring</code>/IOCP 环、IPC 与进程。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io.h" data-line="1">fast_io.h</a></td><td>包含 <code>fast_io_hosted.h</code> + <code>fast_io_legacy_impl/io.h</code></td><td>Hosted（默认首选主入口）</td><td>在完整宿主能力基础上引入面向标准流控制台的 <code>io::print/println/perr/panic/scan</code> 便捷外观。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_device.h" data-line="1">fast_io_device.h</a></td><td>包含 <code>fast_io_hosted.h</code> 与具体设备类型别名</td><td>Hosted</td><td>内置缓冲/加锁具体设备别名：<code>ibuf_file</code>、<code>obuf_file</code>、<code>iobuf_file</code>、<code>u8obuf_file</code>、<code>native_pipe</code>、<code>native_socket_file</code>、<code>dir_file</code>。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_crypto.h" data-line="1">fast_io_crypto.h</a></td><td><code>fast_io_crypto/primitives.h</code> + <code>manipulators.h</code></td><td>Freestanding（纯 CPU 密码基元）</td><td><code>sha1</code>、<code>sha256</code>、<code>sha512</code>、<code>md5</code>、<code>blake3</code>、<code>hmac</code>、AES/ChaCha 及 <code>mnp::hash_digest*</code>（<a href="#/crypto">密码散列</a>）。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_hosted_crypto.h" data-line="1">fast_io_hosted_crypto.h</a></td><td>包含 <code>fast_io_hosted.h</code> + <code>fast_io_crypto.h</code></td><td>Hosted</td><td><code>fast_io_crypto/platforms/impl.h</code> 硬件/系统加密加速、<code>fast_io_crypto/secure/</code>（AEAD、HPKE、TLS 1.3）与公钥操纵器。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_i18n.h" data-line="1">fast_io_i18n.h</a></td><td>包含 <code>fast_io_hosted.h</code> + <code>fast_io_i18n/*</code></td><td>Hosted</td><td><code>native_l10n</code>、<code>basic_lc_imbue</code>、本地化数字/时间格式化（<a href="#/i18n">国际化与本地化</a>）。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_legacy.h" data-line="1">fast_io_legacy.h</a></td><td>包含 <code>&lt;streambuf&gt;</code>、<code>&lt;fstream&gt;</code>、<code>&lt;sstream&gt;</code> + <code>fast_io.h</code></td><td>Hosted + C++ 标准库流</td><td><code>filebuf_file</code>、<code>basic_filebuf_io_observer</code> 及 glibc/libstdc++/libc++/MSVC STL 底层指针直连互操作（<a href="#/legacy">传统流互操作</a>）。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_format/format.h" data-line="1">fast_io_format/*.h</a></td><td><code>print.h</code>、<code>to.h</code>、<code>concat_std.h</code>、<code>concat_fast_io.h</code>、<code>async_print.h</code></td><td>Freestanding / Hosted 独立外观</td><td>无格式串语义外观 <code>fast_io::fmt::{print, pprint, rprint, to, concat_std, concat_fast_io}</code>（<a href="#/to-concat">to 与 concat</a>）。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_dsal/string.h" data-line="1">fast_io_dsal/*.h</a></td><td>独立按需容器头文件（<code>vector.h</code>、<code>string.h</code>、<code>deque.h</code> 等）</td><td>Freestanding</td><td>数据结构抽象层容器与返回 <code>fast_io::string</code> 的 <code>concat_fast_io</code>（<a href="#/dsal">DSAL 容器</a>）。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_driver/yyjson.h" data-line="1">fast_io_driver/*.h</a></td><td>按需引入的 29 个第三方生态集成头文件</td><td>Hosted / 内核 / 第三方库</td><td>适配 Boost.Asio、OpenSSL、Qt、MFC、LLVM、zlib、yyjson、TBB、Linux/NT 内核驱动等（<a href="#/drivers">第三方驱动</a>）。</td></tr>
  </tbody>
</table>
</div>

<h2 id="directory-tree">2. <code>include/</code> 下 11 个内部实现目录职能图</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>目录路径</th><th>核心职责与模块分工</th></tr></thead>
  <tbody>
    <tr><td><a class="src" data-src="include/fast_io_core_impl/operations/impl.h" data-line="1">include/fast_io_core_impl/</a></td><td>全部核心操作引擎（<code>printimpl</code>、<code>readimpl</code>、<code>writeimpl</code>、<code>region</code>、<code>transmitimpl</code>、<code>transcodeimpl</code>、<code>parallel</code>、<code>transactional</code>、指针收敛 <code>refs</code>）、操纵器、<code>codecvt</code> 与整数剖析/格式化。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="1">include/fast_io_freestanding_impl/</a></td><td>缓冲流包装（<code>io_buffer/</code>）、装饰过滤器、<code>auto_indent</code>、序列化编解码器与协程异步状态/操作核心（<code>async/</code>）。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_hosted/platforms/posix.h" data-line="1">include/fast_io_hosted/</a></td><td>跨平台操作系统实现：POSIX、Win32、NT/Zw、Wine、内核异步环（<code>io_uring</code>、IOCP、kqueue）、线程池、套接字、进程及内存映射/文件加载器（<code>file_loaders/</code>）。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="1">include/fast_io_legacy_impl/</a></td><td>以零拷贝缓冲区黑客技术直接打通 C <code>FILE*</code>（glibc、musl、BSD、MSVCRT、UCRT）与 C++ <code>streambuf</code>（libstdc++、libc++、MSVC STL）。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_dsal/vector.h" data-line="1">include/fast_io_dsal/</a></td><td>独立高内聚容器实现（<code>vector</code>、<code>string</code>、<code>deque</code>、<code>list</code>、<code>forward_list</code>、<code>array</code>、<code>span</code>、<code>tuple</code>、<code>stack</code>、<code>queue</code>、<code>priority_queue</code>、<code>bitvec</code>、<code>str_btree_set</code>）及底层分配器。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_driver/timer.h" data-line="1">include/fast_io_driver/</a></td><td>可选第三方组件与系统内核适配头，未主动 <code>#include</code> 则完全零编译负担。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_crypto/primitives.h" data-line="1">include/fast_io_crypto/</a></td><td>恒定时间复杂度与 SIMD 指令加速哈希、HMAC、分组密码与流式散列适配器。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_crypto/secure/aead.h" data-line="1">include/fast_io_crypto/secure/</a></td><td>高层安全传输协议原语：AEAD 帧封包、Curve25519/X448、ECDSA、HPKE、RFC 8188 与 TLS 1.3 支持。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_format/print.h" data-line="1">include/fast_io_format/</a></td><td>剥离格式化串解析开销的语义外观头（<code>print</code>、<code>async_print</code>、<code>concat_std</code>、<code>concat_fast_io</code>、<code>to</code>）。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_i18n/lc.h" data-line="1">include/fast_io_i18n/</a></td><td>POSIX 风格二进制/编译化区域表（<code>lc_locale</code>）、本地化数字/货币/时间格式化与流包裹。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_unit/floating.h" data-line="1">include/fast_io_unit/</a></td><td>与 fast_io 无缝集成的专门数据单元模块：Ryu/Grisu IEEE-754 浮点、Base64、bitset、complex、chrono/timespec、路径、GB18030、UTF 与 <code>std::string</code> 绑定。</td></tr>
  </tbody>
</table>
</div>

<h2 id="architecture-layers">3. 双重层级结构总览（出自 <code>AGENTS.md</code>）</h2>
<p><code>fast_io</code> 在“头文件编译边界”与“文件句柄抽象深度”两条轴线上均保持严谨的线性层次：</p>
<div class="grid-2">
  <div class="card">
    <h4>5 层头文件包含体系</h4>
    <p>1. <code>fast_io_concept.h</code>（概念规范）&rarr; 2. <code>fast_io_core.h</code>（独立原语）&rarr; 3. <code>fast_io_freestanding.h</code>（缓冲/异步）&rarr; 4. <code>fast_io_hosted.h</code>（操作系统实现）&rarr; 5. <code>fast_io.h</code>（全功能主入口）。</p>
  </div>
  <div class="card">
    <h4>6 层文件句柄抽象链</h4>
    <p>自底向上（移动构造晋升）：<code>wine_file</code> &rarr; <code>nt_file</code> &rarr; <code>win32_file</code> &rarr; <code>posix_file</code> &rarr; <code>c_file</code> &rarr; <code>filebuf_file</code>。<br>自顶向下：通过 <code>static_cast</code> 零开销降级为底层 <code>*_io_observer</code>（<a href="#/device-layers">设备分层</a>）。</p>
  </div>
</div>

<h2 id="inclusion-contract">4. 头文件包含顺序与预处理器开关</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 先包含需要挂钩零拷贝适配的标准库头文件，再引入 <fast_io.h>：
#include <string>
#include <string_view>
// 可选配置宏（需置于包含前）：
// #define FAST_IO_DISABLE_FLOATING_POINT
#include <fast_io.h>
#include <fast_io_device.h>
</script>
<div class="api-body">
  <p><a class="src" data-src="include/fast_io_hosted.h" data-line="1">fast_io_hosted.h</a> 与 <a class="src" data-src="include/fast_io_i18n.h" data-line="14">fast_io_i18n.h</a> 通过检测标准库头文件守卫宏（例如 <code>_GLIBCXX_STRING</code>、<code>_GLIBCXX_STRING_VIEW</code>、<code>_LIBCPP_STRING</code>）按需注入对标准容器的打印/扫描支持，既不给极简程序强行拉入臃肿标准头文件，又能自动联动。</p>
  <table class="params">
    <thead><tr><th>包含顺序 / 配置宏</th><th>类型</th><th>作用与有效场景</th><th>默认值 / 备注</th></tr></thead>
    <tbody>
      <tr><td><code>&lt;string&gt;</code> / <code>&lt;string_view&gt;</code> 前置</td><td>包含顺序</td><td>自动激活 <code>std::string</code> / <code>std::string_view</code> 的零拷贝打印与扫入重载，避免无谓耦合。</td><td>宿主使用 STL 字符串时推荐始终前置。</td></tr>
      <tr><td><code>&lt;streambuf&gt;</code> / <code>&lt;fstream&gt;</code> 前置于 <code>fast_io_legacy.h</code></td><td>包含顺序</td><td>解锁 <code>filebuf_file</code> 及标准库缓冲观察器互转。</td><td>直接包含 <code>&lt;fast_io_legacy.h&gt;</code> 时内部已按此顺序安排。</td></tr>
      <tr><td><code>FAST_IO_DISABLE_FLOATING_POINT</code></td><td>预处理器宏</td><td>禁用 <code>fast_io_unit/floating/impl.h</code>，满足仅使用整型输出的极端裸机环境或最小体积编译。</td><td>默认未定义（开启完整 IEEE-754 Ryu/Grisu 支持）。</td></tr>
      <tr><td><code>__HERBCEPTIONS__</code> / <code>-fherbceptions</code></td><td>编译器方言</td><td>将 <code>FAST_IO_HERBCEPTIONS_THROWS</code> 切换为确定性静态异常契约路径。</td><td>常规编译器下沿用标准 C++ 异常。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>构建开销：</strong>仅含 <code>&lt;fast_io_core.h&gt;</code> 时可在无操作系统和无 C/C++ 标准流运行时的条件下快速编译通过。</div>
  <div class="throws"><strong>诊断保护：</strong>在 C 语言或 C++20 以下标准模式下引入时将由预处理器直接发出清晰的 <code>#error</code> 提示。</div>
</div>
</div>
`
});
