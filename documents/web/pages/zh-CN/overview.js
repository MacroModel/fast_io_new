FIO.page('zh-CN', 'overview', {
  title: 'fast_io 文档',
  lead: '面向日常使用与底层原理的现代 C++ I/O 文档。',
  badges: [
    { text: 'C++20', kind: 'info' },
    { text: '纯头文件', kind: 'ok' }
  ],
  html: String.raw`
<div class="hero">
  <h1 class="hero-title">直接、快速、清晰的 <span class="grad">fast_io</span> 文档</h1>
  <p>纯头文件 C++20 I/O 库：直接封装系统调用与原生句柄，支持控制台、文件、随机定位、内存区域、异步、多线程与事务写入。</p>
  <div class="hero-actions">
    <a class="btn primary" href="#/quickstart">从开始教程起步 →</a>
    <a class="btn" href="#/cdp-intro">进入开发者文档 →</a>
  </div>
</div>

<div class="stats">
  <div class="stat"><b>纯头文件</b><span>无需编译链接静态库，包含即可使用</span></div>
  <div class="stat"><b>直连系统句柄</b><span>跳过多余全局锁与额外缓冲拷贝</span></div>
  <div class="stat"><b>一套统一写法</b><span>控制台、文件、内存与字符串共享一致调用方式</span></div>
</div>

<h2 id="entry">选择适合你的文档入口</h2>
<p><code>fast_io</code> 的文档分成两个互不混杂的板块：如果你只想用这个库完成读写文件、格式化与并发任务，请走左侧<strong>开始教程</strong>；如果你想了解内部架构或扩展自定义类型与设备，请走右侧<strong>开发者文档</strong>。</p>

<div class="entry-grid">
  <a class="entry-card" href="#/quickstart">
    <div class="ec-top"><span class="ec-badge">开始教程 · 面向库用户</span></div>
    <div class="ec-title">学会用 fast_io 写程序</div>
    <p>面向日常应用开发者。不要求了解库作者内部术语，直接从最常用的函数与常见任务学起：</p>
    <ul>
      <li>用 <code>io::println</code> 与 <code>io::scan</code> 读写标准输入输出</li>
      <li>用 <code>mnp::*</code> 控制进制、精度、对齐，以及用 <code>concat_std</code> 拼接字符串</li>
      <li>打开文件、使用带基准锚点的 <code>pprint</code> 随机读写与内存视图</li>
      <li>按任务开启异步、并行与带崩溃恢复校验的事务写入</li>
    </ul>
    <span class="ec-cta">进入开始教程 (#/quickstart) →</span>
  </a>

  <a class="entry-card dev" href="#/cdp-intro">
    <div class="ec-top"><span class="ec-badge">开发者文档 · 面向库与扩展作者</span></div>
    <div class="ec-title">理解设计与扩展机制</div>
    <p>面向希望看懂实现原理、定制新类型打印解析，或接入新硬件与底层后端的开发者：</p>
    <ul>
      <li>为什么不用虚函数而采用面向概念实例化编程，及其五层头文件结构</li>
      <li>概念层级树、静态分派网络与编解码路径选择机制</li>
      <li>如何为自定义结构体与私有缓冲设备编写扩展接入</li>
      <li>S·P·R 三语义协议、六层文件栈、数值算法与形式化验证</li>
    </ul>
    <span class="ec-cta">进入开发者文档 (#/cdp-intro) →</span>
  </a>
</div>

<h2 id="hello">15 行完成输出与字符串拼接</h2>
<p>在宿主环境中包含标准字符串头文件与 <code>&lt;fast_io.h&gt;</code> 后即可直接运行。下方代码已通过 <code>g++ -std=c++26 -O2 -pthread</code> 编译运行验证：</p>

<script type="text/x-code" data-lang="cpp" data-title="hello.cc">
#include <string>
#include <string_view>
#include <fast_io.h>

int main()
{
	using namespace fast_io::io;
	std::string name{"fast_io"};
	int year{2026};
	println("Hello, ", name, "! (", year, ")");
	auto text = fast_io::concat_std("lines=", 3, ", ready=true");
	println(text);
}
</script>

<script type="text/x-code" data-lang="text" data-title="实际输出">
Hello, fast_io! (2026)
lines=3, ready=true
</script>

<h2 id="choose-path">按常见需求直达</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>我想做的事</th><th>推荐阅读页面</th><th>所属板块</th></tr></thead>
  <tbody>
    <tr><td>把 C++20 编译器、CMake 和单头文件配置好</td><td><a href="#/install">安装、编译器与 CMake</a></td><td>开始教程</td></tr>
    <tr><td>打印整数、浮点数、十六进制与表格对齐</td><td><a href="#/tut-output">用 io::print 输出</a> · <a href="#/tut-format">格式修饰器 (mnp::*)</a></td><td>开始教程</td></tr>
    <tr><td>在文件指定位置覆盖写入（含首尾/当前光标锚点）</td><td><a href="#/tut-positioned">随机读写与基准位置</a> · <a href="#/memory-file-anim">读写动画</a></td><td>开始教程</td></tr>
    <tr><td>在线勾选修饰器、观察参数与代码效果</td><td><a href="#/playground">代码调用与效果沙盒</a></td><td>开始教程</td></tr>
    <tr><td>理解编译期分派网络、概念约束或自定义扩展</td><td><a href="#/cdp-intro">面向概念实例化编程</a> · <a href="#/custom-types">自定义类型扩展</a></td><td>开发者文档</td></tr>
  </tbody>
</table>
</div>

<h2 id="basics">开始前最值得记住的四件事</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>常见疑问</th><th>在 fast_io 中的做法</th><th>参考页面</th></tr></thead>
  <tbody>
    <tr><td>需要链接静态库或动态库吗？</td><td>不需要。<code>fast_io</code> 是纯头文件库，只需把 <code>include/</code> 加入编译器头文件搜索路径即可。</td><td><a href="#/install">安装与 CMake</a></td></tr>
    <tr><td>为什么 <code>std::string</code> 要写在 <code>&lt;fast_io.h&gt;</code> 前面？</td><td>这样库在编译阶段就能直接感知标准库字符串类型，无需额外包含开销或强制绑定标准库。</td><td><a href="#/quickstart">快速上手</a></td></tr>
    <tr><td>为什么文档中都写 <code>fast_io::concat_std</code>？</td><td>老名字 <code>fast_io::concat</code> 已经废弃，日常拼接请直接使用 <code>concat_std</code> 或 <code>concat_fast_io</code>。</td><td><a href="#/tut-strings">字符串拼接</a></td></tr>
    <tr><td>读写发生错误时如何报告？</td><td>统一抛出 <code>fast_io::error</code> 异常，也可以用 <code>io::scan</code> 的返回值按字段检查解析是否成功。</td><td><a href="#/tut-input">用 io::scan 读取</a></td></tr>
  </tbody>
</table>
</div>

<h2 id="platforms">支持的环境与编译器</h2>
<p><code>fast_io</code> 面向现代 C++20 及更新标准构建，既适用于常规桌面与服务器应用，也可在不依赖操作系统运行时的裸机或内核环境中工作。</p>
<div class="table-wrap">
<table>
  <thead><tr><th>项目</th><th>支持范围</th><th>说明</th></tr></thead>
  <tbody>
    <tr><td>C++ 标准</td><td>C++20 及以上</td><td>推荐使用 GCC <code>&ge; 15</code>、Clang <code>&ge; 21</code> 或 MSVC 最新版</td></tr>
    <tr><td>运行环境</td><td>Linux / Windows 宿主环境及 Freestanding</td><td>核心格式化与内存区域操作不依赖堆分配或标准库运行时</td></tr>
    <tr><td>构建系统</td><td>CMake <code>&ge; 3.15</code> 或直接包含目录</td><td>纯头文件库，加入 <code>include/</code> 路径即可编译</td></tr>
  </tbody>
</table>
</div>

<h2 id="next-steps">建议阅读顺序</h2>
<div class="grid-3">
  <a class="card link" href="#/tut-output">
    <h4>1. 控制台与格式化</h4>
    <p>学会使用 <code>println</code>、<code>scan</code> 与 <code>mnp::hex</code> / <code>fixed</code> / <code>width</code>，告别 <code>std::cout</code> 繁琐状态标志。</p>
  </a>
  <a class="card link" href="#/tut-files">
    <h4>2. 文件、锚点与内存区</h4>
    <p>打开原生文件句柄，用带 <code>mnp::beg</code>/<code>cur</code>/<code>end</code> 锚点的 <code>pprint</code> 修改指定位置或视图切片。</p>
  </a>
  <a class="card link" href="#/tut-async">
    <h4>3. 异步、并行与事务</h4>
    <p>只需把 <code>mnp::async</code>、<code>mnp::parallel</code> 或 <code>mnp::tx::durable</code> 放进参数列表，按需叠加高级保障。</p>
  </a>
</div>
<ol class="steps">
  <li><strong>确认环境与首个程序：</strong>查看 <a href="#/install">安装与编译器要求</a>，运行 <a href="#/quickstart">快速上手</a>；如果以前用 <code>std::cout</code> 或 <code>{fmt}</code>，可顺便浏览 <a href="#/migrating">迁移指南</a>。</li>
  <li><strong>掌握输入输出、格式与字符串：</strong>依次阅读 <a href="#/tut-output">输出</a>、<a href="#/tut-input">输入</a>、<a href="#/tut-format">mnp::* 修饰器</a> 与 <a href="#/tut-strings">字符串拼接与转换</a>。</li>
  <li><strong>处理文件、内存区域与高阶任务：</strong>阅读 <a href="#/tut-files">文件操作</a> 与 <a href="#/tut-positioned">随机定位与基准锚点</a>，需要异步、并行或持久事务时再打开 <a href="#/tut-async">异步指南</a>、<a href="#/tut-parallel">并行指南</a> 与 <a href="#/tut-transactions">事务指南</a>。</li>
  <li><strong>需要深入扩展时切换侧栏：</strong>随时点击左上角导航栏顶部的“开发者文档”按钮，系统性阅读概念图谱、协议接口与内部算法。</li>
</ol>
`
});
