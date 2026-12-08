FIO.page('zh-CN', 'install', {
  title: '安装、编译器与 CMake',
  lead: '无需预先编译静态库或动态库：检查 C++20+ 编译器版本，通过 -I include 或 CMake 引入 fast_io，按需选择宿主或独立（freestanding）头文件并验证工具链。',
  badges: [
    { text: '纯头文件', kind: 'ok' },
    { text: 'C++20+', kind: 'info' },
    { text: 'CMake >= 3.15', kind: 'info' }
  ],
  html: String.raw`
<h2 id="requirements">1. 支持的编译器与最低标准</h2>
<p><code>fast_io</code> 是纯头文件 C++20 I/O 库，不需要提前编译或链接任何 <code>.a</code>、<code>.so</code> 或 <code>.lib</code> 二进制库文件。只需将仓库中的 <code>include/</code> 目录加入头文件搜索路径，并开启 C++20 或更新标准即可。</p>
<div class="table-wrap">
  <table>
    <thead><tr><th>工具 / 平台</th><th>最低要求</th><th>推荐编译选项与说明</th></tr></thead>
    <tbody>
      <tr><td>GCC</td><td>GCC 15 及以上</td><td>使用 <code>-std=c++20</code> / <code>-std=c++23</code> / <code>-std=c++26</code>；使用多线程或并行池时加 <code>-pthread</code></td></tr>
      <tr><td>Clang</td><td>Clang 21 及以上</td><td>同时支持 libstdc++ 与 libc++；在 POSIX 下启用线程与并行功能需加 <code>-pthread</code></td></tr>
      <tr><td>MSVC</td><td>支持 C++20 的 Visual Studio</td><td>建议使用 <code>/std:c++20</code>（或 <code>/std:c++latest</code>）、<code>/EHsc</code> 与 <code>/utf-8</code></td></tr>
      <tr><td>CMake</td><td>CMake 3.15 及以上</td><td>通过 <code>INTERFACE</code> 目标引入头文件路径，或运行 <code>cmake --install</code> 安装头文件</td></tr>
      <tr><td>运行环境</td><td>Linux、Windows、macOS、BSD、WASI、裸机</td><td>可在完整宿主环境与无操作系统独立环境（Freestanding）间按头文件分层切换</td></tr>
    </tbody>
  </table>
</div>

<h2 id="direct-compile">2. 直接通过 <code>-I include</code> 编译</h2>
<p>如果已经将 <code>fast_io</code> 源码放在本地目录中，可以直接把 <code>include/</code> 路径传给编译器。在 Linux/POSIX 上使用线程池或并行 I/O 时请务必附带 <code>-pthread</code>。</p>
<div class="tabs">
  <div class="tab" data-label="GCC / Clang (Linux &amp; macOS)">
<script type="text/x-code" data-lang="sh" data-title="使用 g++ 或 clang++ 直接编译">
# 开启 C++26、常用警告与线程支持
g++ -std=c++26 -O2 -Wall -Wextra -I /path/to/fast_io/include -pthread main.cc -o app

# 或使用 Clang 21+
clang++ -std=c++26 -O2 -Wall -Wextra -I /path/to/fast_io/include -pthread main.cc -o app
</script>
  </div>
  <div class="tab" data-label="MSVC (Windows)">
<script type="text/x-code" data-lang="sh" data-title="使用 cl.exe 直接编译">
cl /std:c++20 /O2 /EHsc /utf-8 /I C:\path\to\fast_io\include main.cc /Fe:app.exe
</script>
  </div>
</div>

<h2 id="cmake-setup">3. 在 CMake 项目中集成（<code>&ge; 3.15</code>）</h2>
<p>仓库根目录的 <code>CMakeLists.txt</code> 设定了 C++20 标准并用于安装 <code>include/</code> 目录下的头文件。在你自己的工程中，可以定义一个 <code>INTERFACE</code> 目标把 <code>include/</code> 暴露给业务代码，并在用到线程或 <code>fast_io::parallel</code> 时链接 <code>Threads::Threads</code>。</p>
<script type="text/x-code" data-lang="cmake" data-title="CMakeLists.txt 集成示例">
cmake_minimum_required(VERSION 3.15)
project(my_fast_io_app LANGUAGES CXX)

find_package(Threads REQUIRED)

add_library(fast_io INTERFACE)
target_include_directories(fast_io INTERFACE third_party/fast_io/include)
target_compile_features(fast_io INTERFACE cxx_std_20)

add_executable(my_app main.cc)
target_link_libraries(my_app PRIVATE fast_io Threads::Threads)
</script>
<p>若希望将头文件安装到系统目录或指定前缀，可执行 CMake 的 install 流程：</p>
<script type="text/x-code" data-lang="sh" data-title="使用 CMake 安装头文件">
cmake -B build -S /path/to/fast_io -DCMAKE_INSTALL_PREFIX=/usr/local
cmake --install build
</script>

<h2 id="headers-freestanding">4. 宿主模式与独立模式（Freestanding）及构建宏开关</h2>
<p><code>fast_io</code> 将入口头文件按依赖层级拆分：常规桌面/服务端应用直接包含 <code>&lt;fast_io.h&gt;</code> 即可开箱使用，而内核或裸机代码可以仅包含底层头文件以彻底避开操作系统调用与动态内存分配：</p>
<div class="table-wrap">
  <table>
    <thead><tr><th>头文件</th><th>适用环境</th><th>提供能力</th></tr></thead>
    <tbody>
      <tr><td><code>&lt;fast_io.h&gt;</code></td><td>宿主环境（默认首选）</td><td>控制台读写（<code>io::print</code>、<code>io::println</code>、<code>io::scan</code>、<code>io::perr</code>）、操作系统文件、内存视图、线程，以及（先包含 <code>&lt;string&gt;</code> 后的）<code>concat_std</code>。</td></tr>
      <tr><td><code>&lt;fast_io_device.h&gt;</code></td><td>宿主环境</td><td>带缓冲与加锁的文件设备类型：<code>obuf_file</code>、<code>ibuf_file</code>、<code>iobuf_file</code>、<code>dir_file</code>、管道与网络套接字包装器。</td></tr>
      <tr><td><code>&lt;fast_io_format/format.h&gt;</code></td><td>宿主或独立环境</td><td>可选编译期格式串前端（<code>fast_io::fmt::print&lt;"{}"&gt;</code>、<code>fmt::printf</code>、<code>fmt::concat_std</code>）。</td></tr>
      <tr><td><code>&lt;fast_io_freestanding.h&gt;</code></td><td>支持分配器与异常的独立环境</td><td>缓冲流、浮点数输出、编码过滤器与协程工具，但不包含宿主文件系统调用。</td></tr>
      <tr><td><code>&lt;fast_io_core.h&gt;</code></td><td>严格独立（Freestanding）</td><td>整数/文本格式化、<code>io::parse_by_scan</code> 以及内存区域视图（<code>oregion_view</code>、<code>io::rprint</code>），零堆分配、零异常依赖。</td></tr>
    </tbody>
  </table>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp" data-title="常用预处理开关与验证函数">
// 在 #include <fast_io.h> 之前定义开关宏（或通过命令行 -D 传入）：
#define FAST_IO_DISABLE_DEBUG_PRINT      // 编译期关闭 io::debug_print* 输出
// #define FAST_IO_DISABLE_FLOATING_POINT // 关闭浮点数格式化与解析以精简极小目标

#include <string>
#include <fast_io.h>

// 下方验证程序用到的函数签名：
void        fast_io::io::println(Args &&...args);
std::string fast_io::concat_std(Args &&...args);
std::size_t fast_io::io::rprint(Reg &&reg, Pos pos, Args &&...args);
std::size_t fast_io::io::rprint(Reg &&reg, Off off, SeekDir sdir, Args &&...args);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>宏 / 参数</th><th>类别</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>FAST_IO_DISABLE_DEBUG_PRINT</code></td><td>预处理宏</td><td>在包含 <code>&lt;fast_io.h&gt;</code> 前定义时，禁用 <code>io::debug_print</code>、<code>debug_println</code>、<code>debug_perr</code>、<code>debug_perrln</code>。</td><td>适合发布构建，确保调试打印彻底从二进制中移除。</td></tr>
      <tr><td><code>FAST_IO_DISABLE_FLOATING_POINT</code></td><td>预处理宏</td><td>排除浮点数格式化与解析实现，适合仅需整数的极简独立环境。</td><td>默认未定义（开启完整 IEEE-754 往返精度输出）。</td></tr>
      <tr><td><code>FAST_IO_ENABLE_HOSTED_FEATURES</code></td><td>预处理宏</td><td>即使标准库宏标记为 freestanding，仍强制启用宿主环境特性。</td><td>仅在特殊交叉编译工具链下使用。</td></tr>
      <tr><td><code>args...</code></td><td>可打印参数</td><td>传给 <code>println</code> / <code>concat_std</code> / <code>rprint</code> 的数值、字符串、视图或 <code>mnp::*</code> 格式修饰器。</td><td>按从左到右顺序输出；<code>println</code> 会在末尾追加换行符。</td></tr>
      <tr><td><code>reg, pos / off, sdir</code></td><td>区域视图与坐标</td><td>目标内存区域（如 <code>fast_io::oregion_view</code>）与区域坐标（非负偏移、<code>mnp::beg</code>/<code>mnp::end</code> 或 <code>(off, seek_beg/seek_end)</code>；区域不支持 <code>cur</code>）。</td><td>仅需 <code>&lt;fast_io_core.h&gt;</code> 即可在裸机使用；返回写入后的绝对结束偏移量。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>构建结果：</strong>独立目标可使用 <code>-ffreestanding -fno-exceptions -fno-rtti</code> 直接编过；宿主应用正常链接 C++ 运行时与（按需）<code>-pthread</code>。</div>
  <div class="throws"><strong>编译期报错：</strong>若编译器未启用 C++20 或以上标准，包含头文件会立即触发明确的错误提示。</div>
</div>
</div>

<div class="callout tip">
  <p class="callout-title">记得把 &lt;string&gt; 放在 &lt;fast_io.h&gt; 前面</p>
  <p><code>fast_io</code> 会检测你是否已主动包含 <code>&lt;string&gt;</code> 或 <code>&lt;string_view&gt;</code>，避免让不需要标准字符串的用户承担额外编译开销。在 <code>#include &lt;fast_io.h&gt;</code> 之前写上 <code>#include &lt;string&gt;</code>，即可自动启用 <code>std::string</code> 的输出、扫描与 <code>concat_std</code>。</p>
</div>

<h2 id="verify-toolchain">5. 验证本地编译环境</h2>
<p>将下方任意一段代码保存并编译，即可立刻确认工具链是否就绪。两段代码均已通过 GCC 15.2 实测验证：</p>

<script type="text/x-code" data-lang="cpp" data-title="verify_hosted.cc（宿主环境 C++26 验证）">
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
<script type="text/x-code" data-lang="text" data-title="实际输出（g++ -std=c++26 -O2 -I include -pthread）">
Toolchain OK: fast_io C++20+ hex=0X7EA
</script>

<script type="text/x-code" data-lang="cpp" data-title="verify_freestanding.cc（无异常、无 RTTI、无堆分配）">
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
<script type="text/x-code" data-lang="sh" data-title="实际独立模式编译验证">
g++ -std=c++20 -O2 -ffreestanding -fno-exceptions -fno-rtti -Wall -Wextra -I include -c verify_freestanding.cc -o verify_freestanding.o
# 退出码：0
</script>

<div class="callout note">
  <p class="callout-title">想了解底层原理？</p>
  <p>想进一步了解五层头文件如何按能力叠加而零运行时开销，可查阅 <a href="#/architecture">五层头文件与模块架构</a> 与 <a href="#/header-map">头文件速查地图</a>。如果准备开始写第一个读写程序，请直接前往 <a href="#/quickstart">快速上手：第一个程序</a>。</p>
</div>
`
});
