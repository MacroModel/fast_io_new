FIO.page('zh-CN', 'migrating', {
  title: '从 iostream / stdio / fmtlib 迁移',
  lead: '对照日常场景，从 std::cout/std::cin、printf/scanf/fopen 以及 {fmt}/std::format 平滑迁移到 io::println、io::scan、mnp::*、fast_io::concat_std 与编译期 fast_io::fmt。',
  badges: [
    { text: '并排对照', kind: 'info' },
    { text: '无粘滞状态标志', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="cheatsheet">1. 常见用法并排速查表</h2>
<p>无论你之前习惯 C++ iostream、C <code>&lt;cstdio&gt;</code>，还是 <code>{fmt}</code> / <code>std::format</code>，绝大多数日常 I/O 写法都能直接映射为更简洁且类型安全的 <code>fast_io</code> 调用：</p>
<div class="table-wrap">
  <table>
    <thead><tr><th>常见任务</th><th>传统写法（iostream / stdio / fmt）</th><th>fast_io 推荐写法</th></tr></thead>
    <tbody>
      <tr><td>输出一行到标准输出</td><td><code>std::cout &lt;&lt; x &lt;&lt; '\n';</code><br><code>printf("%d\n", x);</code><br><code>fmt::println("{}", x);</code></td><td><code>io::println(x);</code><br>或 <code>fmt::print&lt;"{}\n"&gt;(x);</code></td></tr>
      <tr><td>输出到标准错误</td><td><code>std::cerr &lt;&lt; msg &lt;&lt; '\n';</code><br><code>fprintf(stderr, "%s\n", msg);</code></td><td><code>io::perrln(msg);</code></td></tr>
      <tr><td>十六进制与小数精度</td><td><code>std::cout &lt;&lt; std::hex &lt;&lt; n;</code>（状态粘滞）<br><code>printf("0x%x %.2f", n, d);</code></td><td><code>io::print(mnp::hex0x(n), " ", mnp::fixed(d, 2));</code><br>或 <code>fmt::printf&lt;"0x%x %.2f"&gt;(n, d);</code></td></tr>
      <tr><td>拼接生成 <code>std::string</code></td><td><code>std::ostringstream</code> / <code>fmt::format</code> / <code>std::format</code></td><td><code>fast_io::concat_std(a, b, c)</code><br>或 <code>fmt::concat_std&lt;"{}-{}"&gt;(a, b)</code></td></tr>
      <tr><td>读取字段与整行</td><td><code>std::cin &gt;&gt; a &gt;&gt; s;</code> / <code>std::getline(in, line);</code><br><code>scanf("%d %s", &amp;a, buf);</code></td><td><code>io::scan(a, s);</code><br><code>io::scan(in, mnp::line_get(line));</code></td></tr>
      <tr><td>打开文件（RAII 自动关闭）</td><td><code>std::ofstream f("a.txt");</code><br><code>FILE *f = fopen("a.txt", "wb");</code></td><td><code>fast_io::obuf_file f("a.txt");</code><br><code>fast_io::ibuf_file f("a.txt");</code></td></tr>
    </tbody>
  </table>
</div>

<h2 id="from-iostream">2. 从 <code>std::cout</code> / <code>std::cin</code> / <code>std::fstream</code> 迁移</h2>
<p>改用 <code>fast_io</code> 后，不再需要忍受全局区域锁、会污染后续输出的粘滞格式标志，以及 <code>std::endl</code> 引起的意外频繁刷新：</p>
<div class="grid-2">
  <div class="card">
    <h4>迁移前：iostream</h4>
<script type="text/x-code" data-lang="cpp">
#include <fstream>
#include <iomanip>
#include <iostream>
#include <string>

int main()
{
	std::cout << std::hex << 42 << " ";
	std::cout << 10 << std::endl; // 仍然是十六进制，且强行刷新！
	std::ofstream fout("log.txt", std::ios::app);
	fout << std::fixed << std::setprecision(2) << 3.14159 << '\n';
}
</script>
  </div>
  <div class="card">
    <h4>迁移后：fast_io</h4>
<script type="text/x-code" data-lang="cpp">
#include <string>
#include <fast_io.h>
#include <fast_io_device.h>

int main()
{
	using namespace fast_io::io;
	namespace mnp = fast_io::mnp;
	print(mnp::hex(42), " ");
	println(10); // 自动回到十进制，不会额外强制刷新
	fast_io::obuf_file fout("log.txt", fast_io::open_mode::app);
	println(fout, mnp::fixed(3.14159, 2));
}
</script>
  </div>
</div>

<h2 id="from-stdio">3. 从 <code>printf</code> / <code>scanf</code> / <code>fopen</code> 迁移</h2>
<p>传统 C stdio 中，一旦 <code>%d</code> 与 <code>std::size_t</code> 不匹配就会导致未定义行为，漏写 <code>fclose</code> 还会泄漏描述符。而在 <code>fast_io</code> 中，类型在编译期检查完毕，文件对象离开作用域即自动刷新并关闭：</p>
<ul>
  <li><strong>告别格式符类型错配：</strong>直接向 <code>io::println</code> 或 <code>io::scan</code> 传入 <code>int</code>、<code>std::uint64_t</code>、<code>double</code> 或 <code>std::string_view</code>。</li>
  <li><strong>明确区分文本指针与地址值：</strong>对于裸 <code>char const*</code> 指针变量，必须显式指明要按 C 字符串打印（<code>mnp::os_c_str(ptr)</code>）还是按内存地址打印（<code>mnp::pointervw(ptr)</code>）。</li>
  <li><strong>类型安全的打开模式：</strong>用 <code>fast_io::open_mode::in</code>、<code>out | trunc</code>、<code>app</code> 与 <code>in | out</code> 替代容易记混的 <code>"rb"</code>、<code>"wb"</code>、<code>"ab"</code>、<code>"r+"</code>。</li>
</ul>

<div class="callout tip">
  <p class="callout-title">请使用 fast_io::concat_std 替代旧版 fast_io::concat</p>
  <p>旧示例中的 <code>fast_io::concat(...)</code> 已经废弃。构造 <code>std::string</code> 请统一使用 <code>fast_io::concat_std(...)</code>，构造 <code>fast_io::string</code> 则使用 <code>fast_io::concat_fast_io(...)</code>。同时请记得先 <code>#include &lt;string&gt;</code> 再包含 <code>&lt;fast_io.h&gt;</code>。</p>
</div>

<h2 id="from-fmt">4. 从 <code>{fmt}</code> / <code>std::format</code> 迁移（搭配 <code>&lt;fast_io_format/format.h&gt;</code>）</h2>
<p>大多数场景下，把值和 <code>mnp::*</code> 直接传给 <code>io::println</code> 或 <code>fast_io::concat_std</code> 是最直接的做法；但如果你希望沿用 <code>{}</code> 或 <code>%</code> 占位排版语法，只需包含 <code>&lt;fast_io_format/format.h&gt;</code> 即可使用编译期 <code>fast_io::fmt</code> 前端：</p>
<ul>
  <li><strong>花括号语法：</strong><code>fast_io::fmt::print&lt;"{}:{:#x}\n"&gt;(host, code)</code> 与 <code>fast_io::fmt::concat_std&lt;"{}-{}"&gt;(a, b)</code>。</li>
  <li><strong>类型安全百分号语法：</strong><code>fast_io::fmt::printf&lt;"%s:%04d\n"&gt;(name, id)</code> 会在编译期校验参数类型与个数，没有 C 变参隐患。</li>
  <li><strong>只接受编译期格式字面量：</strong>格式串写在模板尖括号 <code>&lt;...&gt;</code> 中；像 <code>fmt::print("{}", x)</code> 这样把格式串当作运行期函数参数传递的写法会在编译期直接报错拒绝。</li>
</ul>

<h2 id="api-migration">5. 核心替换函数与参数说明</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 类型化输出、扫描与拼接（<string> + <fast_io.h>）：
void        fast_io::io::println(Args &&...args);
void        fast_io::io::scan(Targets &&...targets);
std::string fast_io::concat_std(Args &&...args);

// 可选编译期格式串前端（<fast_io_format/format.h>）：
template <basic_fixed_string Fmt, typename... Args>
void        fast_io::fmt::print(Args &&...args);

template <basic_fixed_string Fmt, typename... Args>
void        fast_io::fmt::printf(Args &&...args);

template <basic_fixed_string Fmt, typename... Args>
std::string fast_io::fmt::concat_std(Args &&...args);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类别</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>Fmt</code></td><td>编译期格式模板参数</td><td>写在 <code>&lt;...&gt;</code> 里的格式字符串字面量：<code>fmt::print</code> / <code>fmt::concat_std</code> 用 <code>{}</code>/<code>{:#x}</code>/<code>{:d}</code>，<code>fmt::printf</code> 用 <code>%s</code>/<code>%d</code>/<code>%#X</code>。</td><td>编译期静态解析校验；传运行期普通函数参数无法编译。</td></tr>
      <tr><td><code>args...</code></td><td>输出 / 格式化参数</td><td>可选的首个输出流（字符宽度需匹配）以及随后的待格式化值或 <code>mnp::*</code> 修饰器。</td><td><code>io::println</code> 自动追加 <code>'\n'</code>；<code>fmt::print</code>/<code>printf</code> 需自行在 <code>Fmt</code> 中写 <code>\n</code>。</td></tr>
      <tr><td><code>targets...</code></td><td>可变扫描目标</td><td>可选的首个输入流（如 <code>ibuf_file</code>、<code>ibuffer_view</code>）以及接收结果的变量或 <code>mnp::line_get(s)</code> 等辅助器。</td><td>遇到 EOF 或语法错误时抛出 <code>fast_io::error</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>print</code>/<code>println</code>/<code>printf</code>/<code>scan</code> 返回 <code>void</code>；<code>fast_io::concat_std</code> 与 <code>fast_io::fmt::concat_std</code> 返回完整 <code>std::string</code>。</div>
  <div class="throws"><strong>异常：</strong>系统 I/O 错误或 <code>io::scan</code> 解析失败时抛出 <code>fast_io::error</code>；字符串扩容失败时抛出分配异常。</div>
</div>
</div>

<h2 id="compiled-migration">6. 已编译验证的对照迁移示例</h2>
<p>下方完整程序同时展示了 <code>io::println</code>、<code>mnp::*</code>、<code>fast_io::concat_std</code>、编译期 <code>fmt::print</code>、<code>fmt::printf</code>、<code>fmt::concat_std</code> 以及 <code>io::scan</code> 的效果，已用 <code>g++ -std=c++26 -O2 -Wall -Wextra -I include -pthread</code> 编译运行验证：</p>
<script type="text/x-code" data-lang="cpp" data-title="migrating_demo.cc">
#include <array>
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_dsal/string.h>
#include <fast_io_format/format.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace fmt = fast_io::fmt;

int main()
{
	int port{8080};
	double ratio{0.875};
	std::string host{"localhost"};

	io::println("connect ", host, ":", port, " ratio=", mnp::fixed(ratio, 2), " flags=", mnp::hex0x(0x2a));
	auto s1 = fast_io::concat_std(host, ":", port, " flags=", mnp::hex0xupper(0x2a));
	io::println("concat_std: ", s1);

	fmt::print<"fmt::print -> {}:{:d} hex={:#x}\n">(host, port, 42);
	fmt::printf<"fmt::printf -> %s:%d hex=%#X\n">(host, port, 42);
	auto s2 = fmt::concat_std<"{}:{}">("127.0.0.1", port);
	io::println("fmt::concat_std: ", s2);

	std::string_view input_sv{"  1024 3.25 ready"};
	fast_io::ibuffer_view ibv{input_sv};
	int a{};
	double b{};
	std::string status;
	io::scan(ibv, a, b, status);
	io::println("scanned: a=", a, " b=", b, " status=", status);
}
</script>
<script type="text/x-code" data-lang="text" data-title="实际输出">
connect localhost:8080 ratio=0.88 flags=0x2a
concat_std: localhost:8080 flags=0X2A
fmt::print -> localhost:8080 hex=0x2a
fmt::printf -> localhost:8080 hex=0X2A
fmt::concat_std: 127.0.0.1:8080
scanned: a=1024 b=3.25 status=ready
</script>

<div class="callout note">
  <p class="callout-title">想了解底层原理？</p>
  <p>接下来可以继续阅读 <a href="#/tut-output">用 io::print 输出</a> 与 <a href="#/tut-format">格式修饰器 (mnp::*)</a>；想了解编译期格式串如何降级为零开销输出，或如何与既有 <code>FILE*</code> / <code>std::streambuf</code> 互操作，可参考 <a href="#/print">Print 分派与格式降级</a> 与 <a href="#/legacy">与 FILE* / iostream 互操作</a>。</p>
</div>
`
});
