FIO.page('zh-CN', 'quickstart', {
  title: '快速上手：第一个程序',
  lead: '一步步写出完整的 fast_io 程序：正确排列头文件顺序、向终端打印、用 io::scan 读取输入、用 obuf_file / ibuf_file / io_temp 读写文件，并优雅捕获 fast_io::error 异常。',
  badges: [
    { text: '分步教程', kind: 'ok' },
    { text: '文件与控制台', kind: 'info' }
  ],
  html: String.raw`
<h2 id="include-order">1. 先记牢头文件包含顺序</h2>
<p>动手写 <code>main()</code> 前请先记住一条习惯：凡是要和 <code>fast_io</code> 一起使用的标准库头文件——尤其是 <code>&lt;string&gt;</code> 和 <code>&lt;string_view&gt;</code>——都要写在 <code>&lt;fast_io.h&gt;</code> <strong>之前</strong>。需要用到带缓冲文件 <code>obuf_file</code>、<code>ibuf_file</code> 时，再额外包含 <code>&lt;fast_io_device.h&gt;</code>。</p>
<script type="text/x-code" data-lang="cpp" data-title="推荐的标准包含顺序">
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
</script>

<div class="callout warn">
  <p class="callout-title">务必把 &lt;string&gt; 放在 &lt;fast_io.h&gt; 前面</p>
  <p>如果把 <code>&lt;fast_io.h&gt;</code> 写在 <code>&lt;string&gt;</code> 前面，编译时库还看不到 <code>std::string</code>，直接打印或扫描 <code>std::string</code> 会报错。把 <code>&lt;string&gt;</code> 放到最上方即可自动解锁完整支持。</p>
</div>

<h2 id="hello-io">2. 第一步：向终端与标准错误输出（<code>io::print</code> / <code>io::println</code> / <code>io::perrln</code>）</h2>
<p>直接调用 <code>fast_io::io::println(...)</code> 就能把字符串、整数、浮点数等任意组合打印到标准输出并自动换行；错误提示可用 <code>fast_io::io::perrln(...)</code> 直接输出到标准错误。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::io::print(Args &&...args);
void fast_io::io::println(Args &&...args);
void fast_io::io::perrln(Args &&...args);

// 显式指定目标流：把输出流或文件对象作为第一个参数传入
void fast_io::io::println(OutStream &&out, Args &&...args);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类别</th><th>含义与有效取值</th><th>默认行为与说明</th></tr></thead>
    <tbody>
      <tr><td><code>out</code></td><td>输出流 / 文件</td><td>可选的首个参数，例如 <code>obuf_file</code>、<code>native_file</code>、<code>fast_io::out()</code> 或 <code>fast_io::err()</code>。</td><td>省略时，<code>print</code>/<code>println</code> 默认输出到标准输出，<code>perrln</code> 输出到标准错误。</td></tr>
      <tr><td><code>args...</code></td><td>可输出参数</td><td>零个或多个要打印的值（整数、浮点数、<code>std::string</code>、字面量或 <code>mnp::*</code> 修饰器）。</td><td>按从左到右顺序输出；<code>println</code> 与 <code>perrln</code> 会在末尾自动追加一个 <code>'\n'</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>void</code>。写入 <code>obuf_file</code> 等缓冲流时会自动走内存缓冲；写入 <code>fast_io::out()</code> 或 <code>perrln</code> 则不经额外缓冲直接发出。</div>
  <div class="throws"><strong>异常：</strong>底层系统写入或刷新失败时抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="scan-input">3. 第二步：用 <code>io::scan</code> 读取输入</h2>
<p><code>fast_io::io::scan</code> 可以从标准输入（或显式传入的输入流/文件）按空白分隔依次把数据解析到变量里。不需要填写容易写错的 <code>%d</code>、<code>%lf</code> 格式串，也不用担心静默读取失败。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::io::scan(Targets &&...targets);
void fast_io::io::scan(InStream &&in, Targets &&...targets);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类别</th><th>含义与有效取值</th><th>默认行为与说明</th></tr></thead>
    <tbody>
      <tr><td><code>in</code></td><td>输入流 / 文件</td><td>可选的首个参数，如 <code>ibuf_file</code>、<code>ibuffer_view</code>、<code>fast_io::in()</code> 或 <code>fast_io::c_stdin()</code>。</td><td>省略时默认从标准输入读取。</td></tr>
      <tr><td><code>targets...</code></td><td>可变左值或扫描辅助器</td><td>接收结果的变量（如 <code>int</code>、<code>double</code>、<code>std::string</code>），或 <code>mnp::line_get(s)</code>、<code>mnp::hex_get(x)</code> 等修饰器。</td><td>读取每个字段前会自动跳过空白；<code>std::string</code> 遇到下一个空白字符停止。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>void</code>。解析成功后值直接写入传入的各个变量。</div>
  <div class="throws"><strong>异常：</strong>遇到文件结束（<code>parse_code::end_of_file</code>）、格式非法（<code>parse_code::invalid</code>）或数值溢出（<code>parse_code::overflow</code>）时抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<script type="text/x-code" data-lang="cpp" data-title="从标准输入读取数据（echo 'Bob 3' | ./app）">
#include <string>
#include <fast_io.h>

int main()
{
	using namespace fast_io::io;
	std::string name;
	int count{};
	scan(name, count);
	println("Hello, ", name, "! items=", count);
}
</script>
<script type="text/x-code" data-lang="text" data-title="实际输出（stdin = 'Bob 3\n'）">
Hello, Bob! items=3
</script>

<h2 id="files-temp">4. 第三步：读写文件（<code>obuf_file</code>、<code>ibuf_file</code>、<code>native_file</code>、<code>io_temp</code>）</h2>
<p>日常文本或批量数据读写推荐使用带缓冲的 <code>fast_io::obuf_file</code>（写）和 <code>fast_io::ibuf_file</code>（读）。如果需要无缓冲原生句柄或由操作系统托管、关闭即自动销毁的临时文件，可以使用 <code>fast_io::native_file</code> 搭配 <code>fast_io::io_temp</code>。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 常用文件构造方式（RAII：离开作用域时自动刷新缓冲区并关闭句柄）：
fast_io::obuf_file out_file(filename, fast_io::open_mode om = fast_io::open_mode::out,
                            fast_io::perms pm = static_cast<fast_io::perms>(436));
fast_io::ibuf_file in_file(filename, fast_io::open_mode om = fast_io::open_mode::in,
                           fast_io::perms pm = static_cast<fast_io::perms>(436));
fast_io::native_file temp_file(fast_io::io_temp);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 取值</th><th>含义</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>filename</code></td><td>字符串字面量、<code>std::string</code>、<code>u8string</code> 或 <code>mnp::os_c_str(ptr)</code></td><td>要打开或创建的文件路径。</td><td>裸 <code>char const*</code> 指针变量需要用 <code>mnp::os_c_str(ptr)</code> 显式包装。</td></tr>
      <tr><td><code>om</code></td><td><code>fast_io::open_mode</code> 位掩码</td><td>可用 <code>|</code> 组合：<code>in</code>（读）、<code>out</code>（写）、<code>app</code>（追加）、<code>trunc</code>（清空原有内容）、<code>creat</code>（不存在时创建）、<code>excl</code>（已存在则失败）、<code>text</code>。</td><td><code>obuf_file</code> 会自动附加 <code>out</code>，<code>ibuf_file</code> 会自动附加 <code>in</code>。</td></tr>
      <tr><td><code>pm</code></td><td><code>fast_io::perms</code></td><td>新建文件时使用的 POSIX 权限位。</td><td>默认为 <code>0644</code>（十进制 <code>436</code>）。</td></tr>
      <tr><td><code>io_temp</code></td><td><code>fast_io::io_temp_t</code> 标签</td><td>创建一个匿名的操作系统临时文件。</td><td>文件对象析构关闭时由系统自动清理，无需手动删除路径。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>拥有句柄所有权的 RAII 文件对象；写文件对象析构时会自动刷新尚未落盘的数据。</div>
  <div class="throws"><strong>异常：</strong>文件不存在、权限不足或打开失败时抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="error-handling">5. 第四步：用 <code>try</code> / <code>catch (fast_io::error)</code> 处理错误</h2>
<p><code>fast_io</code> 统一通过轻量级的 <code>fast_io::error</code> 异常报告所有运行时错误。把文件打开或用户输入读取放入 <code>try</code> / <code>catch</code> 即可：</p>
<ol class="steps">
  <li><strong>直接打印系统错误信息：</strong>把捕获到的 <code>fast_io::error</code> 传给 <code>io::perrln(e)</code>，即可输出当前系统的错误说明（例如 <code>No such file or directory</code>）。</li>
  <li><strong>区分输入解析失败原因：</strong>检查 <code>e == fast_io::parse_code::end_of_file</code>、<code>fast_io::parse_code::invalid</code> 或 <code>fast_io::parse_code::overflow</code>，精准响应文件尾或输入格式错误。</li>
  <li><strong>想避免在解析失败时抛出异常？</strong>对于内存缓冲区，可使用 <a href="#/tut-input"><code>io::parse_by_scan</code></a> 直接返回状态码而不抛异常。</li>
</ol>

<h2 id="walkthrough">6. 完整快速上手示例（已编译运行验证）</h2>
<p>下面的完整程序串联了缓冲文件写入、读取、EOF 异常判定、<code>io_temp</code> 匿名临时文件以及文件打开失败的捕获。已通过 <code>g++ -std=c++26 -O2 -Wall -Wextra -I include -pthread</code> 编译运行：</p>
<script type="text/x-code" data-lang="cpp" data-title="quickstart_demo.cc">
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

int main()
{
	// 1. 向缓冲文件写入结构化文本（离开作用域时自动刷新并关闭）
	{
		fast_io::obuf_file out_file{"scores.txt", fast_io::open_mode::out | fast_io::open_mode::trunc};
		io::println(out_file, "Alice ", 98.5, " ", 7);
	}

	// 2. 用 io::scan 从缓冲文件读回各字段
	{
		fast_io::ibuf_file in_file{"scores.txt"};
		std::string name;
		double score{};
		int rank{};
		io::scan(in_file, name, score, rank);
		io::println("Loaded -> name=", name, " score=", score, " rank=", rank);

		// 读到文件末尾之后会抛出匹配 parse_code::end_of_file 的 fast_io::error
		try
		{
			int extra{};
			io::scan(in_file, extra);
		}
		catch (fast_io::error e)
		{
			io::println("EOF caught: ", mnp::boolalpha(e == fast_io::parse_code::end_of_file));
		}
	}

	// 3. 用 io_temp 创建系统托管的匿名临时文件
	fast_io::native_file scratch{fast_io::io_temp};
	io::println(scratch, "session=", 2026);
	std::string dumped;
	io::pscan(scratch, 0, mnp::whole_get(dumped));
	io::print("io_temp read back: ", dumped);

	// 4. 捕获打开不存在文件时的系统错误
	try
	{
		fast_io::ibuf_file missing{"missing_config.txt"};
	}
	catch (fast_io::error e)
	{
		io::perrln("Open failed: ", e);
	}
}
</script>
<script type="text/x-code" data-lang="text" data-title="实际输出（标准输出 + 标准错误）">
Loaded -> name=Alice score=98.5 rank=7
EOF caught: true
io_temp read back: session=2026
Open failed: No such file or directory
</script>

<div class="callout note">
  <p class="callout-title">想了解底层原理？</p>
  <p>接下来可以继续阅读开始教程中的 <a href="#/tut-output">用 io::print 输出</a> 与 <a href="#/tut-input">用 io::scan 读取输入</a>。如果想了解为什么 <code>fast_io</code> 不用虚函数基类，以及编译器如何静态选中最优实现，请阅读 <a href="#/cdp-intro">面向概念实例化编程 (CDP)</a>。</p>
</div>
`
});
