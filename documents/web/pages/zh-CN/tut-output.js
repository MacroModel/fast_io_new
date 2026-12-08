FIO.page('zh-CN', 'tut-output', {
  title: '用 io::print 输出',
  lead: '掌握向标准输出、标准错误、调试通道、文件与指定偏移位置写入的方法：覆盖 io::print、io::println、io::perr、debug_print、panic、标准流句柄以及编译期 fast_io::fmt。',
  badges: [
    { text: '日常指南', kind: 'ok' },
    { text: '交互沙盒', kind: 'info' }
  ],
  html: String.raw`
<h2 id="print-println">1. 标准输出：<code>io::print</code> 与 <code>io::println</code></h2>
<p><code>fast_io::io::print</code> 按从左到右的顺序把各个参数直接格式化到目标输出中，不分配临时字符串，也不加全局区域锁；<code>fast_io::io::println</code> 会在同一条输出记录末尾自动追加换行符。你可以把显式目标流放在第一个参数，也可以省略它直接输出到默认标准输出（<code>c_stdout()</code>）。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::io::print(Args &&...args);
void fast_io::io::println(Args &&...args);

void fast_io::io::print(OutStream &&out, Args &&...args);
void fast_io::io::println(OutStream &&out, Args &&...args);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类别</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>out</code></td><td>输出流 / 文件</td><td>可选的首个参数：如 <code>obuf_file</code>、<code>native_file</code>、<code>obuffer_view</code>、<code>fast_io::out()</code>、<code>fast_io::c_stdout()</code>。</td><td>在宿主环境中省略时默认输出到 <code>fast_io::c_stdout()</code>。</td></tr>
      <tr><td><code>args...</code></td><td>可输出参数</td><td>零个或多个数值、字符串、视图或 <code>mnp::*</code> 修饰器，字符编码类型需与 <code>out</code> 一致。</td><td>裸指针与单个 <code>char</code> 必须使用 <code>mnp::pointervw</code>、<code>mnp::os_c_str</code> 或 <code>mnp::chvw</code> 显式包装。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>同步调用返回 <code>void</code>（搭配 <code>mnp::async</code> 时返回可等待任务对象）。</div>
  <div class="throws"><strong>异常：</strong>底层操作系统写入失败时抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="perr-panic">2. 错误输出与致命终止：<code>io::perr</code>、<code>perrln</code>、<code>panic</code>、<code>panicln</code></h2>
<p>诊断与错误信息应当发往标准错误流。<code>io::perr</code> 与 <code>io::perrln</code> 直接写入原生标准错误句柄（或显式指定的错误流），即使标准输出被重定向或程序随后立即崩溃也能及时看到日志。遇到不可恢复的致命逻辑错误时，可调用 <code>io::panic</code> / <code>io::panicln</code> 输出提示并立即终止进程。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::io::perr(Args &&...args);
void fast_io::io::perrln(Args &&...args);
void fast_io::io::perr(OutStream &&out, Args &&...args);
void fast_io::io::perrln(OutStream &&out, Args &&...args);

[[noreturn]] void fast_io::io::panic(Args &&...args) noexcept;
[[noreturn]] void fast_io::io::panicln(Args &&...args) noexcept; // 至少需传入 1 个参数
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类别</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>out</code></td><td>错误输出流</td><td><code>perr</code> / <code>perrln</code> 可选的首个显式输出流。</td><td>省略时直接写入原生标准错误（<code>fast_io::err()</code>）。</td></tr>
      <tr><td><code>args...</code></td><td>诊断消息参数</td><td>要输出的值或 <code>mnp::*</code> 修饰器。</td><td><code>panic()</code> 允许零个参数；<code>panicln(...)</code> 至少需要一个参数并在末尾追加 <code>'\n'</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>perr</code>/<code>perrln</code> 返回 <code>void</code>；<code>panic</code>/<code>panicln</code> 标注 <code>[[noreturn]]</code>，永远不会返回。</div>
  <div class="throws"><strong>异常：</strong><code>perr</code>/<code>perrln</code> 在写入失败时抛出 <code>fast_io::error</code>；<code>panic</code>/<code>panicln</code> 为 <code>noexcept</code>（输出失败会被静默忽略并直接终止）。</div>
</div>
</div>

<h2 id="debug-output">3. 调试输出与 <code>FAST_IO_DISABLE_DEBUG_PRINT</code></h2>
<p><code>io::debug_print</code>、<code>io::debug_println</code>、<code>io::debug_perr</code> 与 <code>io::debug_perrln</code> 直接写入操作系统原生调试句柄（绕过 C 标准输出缓冲，便于在崩溃前立刻看到日志）。只要在 <code>#include &lt;fast_io.h&gt;</code> 之前定义 <code>FAST_IO_DISABLE_DEBUG_PRINT</code>，即可在发布版本中彻底屏蔽这些调试函数。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::io::debug_print(Args &&...args);
void fast_io::io::debug_println(Args &&...args);
void fast_io::io::debug_perr(Args &&...args);    // 至少 1 个参数
void fast_io::io::debug_perrln(Args &&...args);  // 至少 1 个参数
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类别</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>args...</code></td><td>调试内容（或前置输出流）</td><td>可选的首个显式输出流，加上一个或多个待输出的调试变量或文本。</td><td><code>debug_perr</code>/<code>debug_perrln</code> 转调 <code>perr</code>/<code>perrln</code>，禁止空参数调用。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>void</code>。定义 <code>FAST_IO_DISABLE_DEBUG_PRINT</code> 时相关声明从头文件中整体移除。</div>
  <div class="throws"><strong>异常：</strong>底层句柄写入失败时抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="standard-streams">4. 标准流工厂函数与字符宽度</h2>
<p>把下列标准流函数作为第一个参数传入，可以自由切换“无缓冲直连系统句柄”或“带 C 缓冲的流”，也可以显式切换 UTF-8 / 宽字符输出：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 直连系统原生句柄（无缓冲）：
auto fast_io::out() noexcept;                     // char
auto fast_io::err() noexcept;                     // char
auto fast_io::u8out() noexcept;                   // char8_t
auto fast_io::u8err() noexcept;                   // char8_t
template <typename Char> auto fast_io::native_stdout() noexcept;

// C 标准流观察器（带缓冲）：
auto fast_io::c_stdout() noexcept;                // char（io::println 的默认目标）
auto fast_io::wc_stdout() noexcept;               // wchar_t
auto fast_io::u8c_stdout() noexcept;              // char8_t
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数 / 函数</th><th>字符类型</th><th>行为特点</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>Char</code>（<code>native_stdout&lt;Char&gt;()</code>）</td><td><code>char</code>、<code>wchar_t</code>、<code>char8_t</code>、<code>char16_t</code>、<code>char32_t</code></td><td>为直连系统控制台指定精确的字符代码单元类型。</td><td>宽字符标准输出请使用 <code>wc_stdout()</code> 或 <code>native_stdout&lt;wchar_t&gt;()</code>。</td></tr>
      <tr><td><code>fast_io::out()</code> / <code>err()</code></td><td><code>char</code></td><td>直连 POSIX fd 或 Win32/NT 句柄，不经过 C 运行时缓冲层。</td><td>适合实时状态输出与立即落盘的日志。</td></tr>
      <tr><td><code>fast_io::u8out()</code> / <code>u8err()</code></td><td><code>char8_t</code></td><td>专用于输出 <code>u8"..."</code> 字面量与 <code>std::u8string</code> 的原生流。</td><td>直接匹配 UTF-8 字符类型，无需强转指针。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>轻量级非拥有流观察器，直接作为 <code>io::print</code> / <code>io::println</code> 的首参使用。</div>
  <div class="throws"><strong>异常：</strong>调用这些工厂函数本身均为 <code>noexcept</code>。</div>
</div>
</div>

<h2 id="fmt-compile-time">5. 编译期格式字符串：<code>fast_io::fmt::print</code></h2>
<p>如果你更习惯 <code>{}</code> 占位符或 <code>%d</code> / <code>%s</code> 占位写法，包含 <code>&lt;fast_io_format/format.h&gt;</code> 后即可在尖括号模板参数中使用编译期校验的格式化输出：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <basic_fixed_string Fmt, typename... Args>
void fast_io::fmt::print(Args &&...arguments);
// 宽字符与 Unicode 变体：wprint<L"...">, u8print<u8"...">, u16print<u"...">, u32print<U"...">
// 百分号语法变体：printf<"..." >, wprintf, u8printf, u16printf, u32printf
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类别</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>Fmt</code></td><td>编译期格式字面量</td><td>花括号语法（<code>"{} {:#x}\n"</code>、<code>"{:?}"</code>）或百分号语法（<code>"%s %04d\n"</code>）。</td><td>需直接在 <code>Fmt</code> 中写 <code>\n</code>；运行期格式参数（如 <code>fmt::print("{}", x)</code>）已被删除无法编译。</td></tr>
      <tr><td><code>arguments...</code></td><td>可选输出流 + 实参</td><td>可选的首个输出流（需匹配 <code>Fmt</code> 字符宽度），后跟对应的待格式化参数。</td><td>参数个数不匹配或类型不可打印会在编译期立刻报错。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>void</code>。</div>
  <div class="throws"><strong>异常：</strong>仅当底层设备写入出错时抛出 <code>fast_io::error</code>；格式语法错误全部在编译期拦截。</div>
</div>
</div>

<h2 id="positioned-preview">6. 速览：在指定字节偏移写入（<code>io::pprint</code> 与 <code>io::rprint</code>）</h2>
<p>如果想在文件的特定偏移覆盖补丁数据，或者向定长内存区域（如 <code>oregion_view</code>）写入而不移动顺序读写游标，可以使用 <code>io::pprint</code> 与 <code>io::rprint</code>：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::intfpos_t io::pprint(Dev &&dev, Pos pos, Args &&...args);
fast_io::intfpos_t io::pprint(Dev &&dev, Off off, Anchor anchor, Args &&...args);

std::size_t        io::rprint(Reg &&reg, RegPos pos, Args &&...args);
std::size_t        io::rprint(Reg &&reg, Off off, RegAnchor anchor, Args &&...args);
// 另有 io::pprintln(...) 与 io::rprintln(...) 自动追加 '\n'
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类别</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>dev</code> / <code>reg</code></td><td>文件或内存区域</td><td>支持随机定位的设备（如 <code>native_file</code>）或有界内存区域（如 <code>oregion_view</code>）。</td><td>两者均不会修改流式顺序写入光标。</td></tr>
      <tr><td><code>pos</code> / <code>off, anchor</code></td><td>定位坐标</td><td>非负整数、<code>fast_io::fpos(off, anchor)</code>、<code>mnp::beg(n)</code>、<code>mnp::cur(n)</code>、<code>mnp::end(n)</code>（或 <code>off, fast_io::seek_beg/seek_cur/seek_end</code>）。</td><td><code>pprint</code> 的 <code>mnp::cur(n)</code> 相对当前流光标定位但不移动该光标；<code>rprint</code> 仅允许 <code>beg</code>/<code>end</code>，拒绝 <code>cur</code> 与正的 <code>end(+n)</code>。</td></tr>
      <tr><td><code>args...</code></td><td>可输出参数</td><td>从目标字节位置开始顺序写入的数值或修饰器。</td><td><code>pprintln</code> / <code>rprintln</code> 会把末尾换行也计入返回的结束偏移量。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>写入完成后紧邻末尾的绝对字节偏移量。</div>
  <div class="throws"><strong>异常：</strong>运行期负数偏移或区域越界时抛出 <code>fast_io::error</code>。详见 <a href="#/tut-positioned">随机读写与基准位置</a>。</div>
</div>
</div>

<h2 id="interactive-sandbox">7. 在线输出交互沙盒</h2>
<p>在下方沙盒中切换 <code>obuf_file</code>、<code>native_file</code> 或 <code>oregion_view</code>，或修改参数与格式修饰器，实时观察字节格与生成代码：</p>
<div class="fio-widget" data-widget="playground" data-config='{"preset":"stream-print"}'></div>

<h2 id="compiled-example">8. 已编译验证的完整输出示例</h2>
<p>以下代码已通过 <code>g++ -std=c++26 -O2 -Wall -Wextra -I include -pthread</code> 编译运行验证：</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_output_demo.cc">
#include <array>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_format/format.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace fmt = fast_io::fmt;

int main()
{
	io::print("hello ");
	io::println("world ", 2026);
	io::println(fast_io::out(), "direct native stdout (out)");
	io::println(fast_io::u8out(), u8"utf8 stdout (u8out)");
	io::perr("warn: ");
	io::perrln("code=", 404);
	io::debug_println("debug trace line");

	// 编译期格式字符串
	fmt::print<"fmt:{} hex={:#x}\n">("ready", 255);
	fmt::printf<"printf:%s=%04d\n">("id", 7);

	// 随机定位 (P) 与区域 (R) 输出速览
	fast_io::native_file tmp{fast_io::io_temp};
	io::print(tmp, "0123456789");
	auto end1 = io::pprint(tmp, mnp::cur(-4), "ABCD");
	io::print(tmp, "Z");
	std::string content;
	io::pscan(tmp, 0, mnp::whole_get(content));
	io::println("pprint end1=", end1, " file=", content);

	std::array<char, 16> regbuf{};
	regbuf.fill('.');
	fast_io::oregion_view reg{regbuf.data(), regbuf.size()};
	auto end2 = io::rprint(reg, mnp::end(-4), "TAIL");
	io::println("rprint end2=", end2, " region=", std::string_view{regbuf.data(), regbuf.size()});
}
</script>
<script type="text/x-code" data-lang="text" data-title="实际输出（标准输出 + 标准错误）">
hello world 2026
direct native stdout (out)
utf8 stdout (u8out)
warn: code=404
debug trace line
fmt:ready hex=0xff
printf:id=0007
pprint end1=10 file=012345ABCDZ
rprint end2=16 region=............TAIL
</script>

<div class="callout note">
  <p class="callout-title">想了解底层原理？</p>
  <p>下一篇建议继续阅读 <a href="#/tut-input">用 io::scan 读取输入</a> 与 <a href="#/tut-format">格式修饰器 (mnp::*)</a>。如果想了解带缓冲路径与散射写出在编译器里的选择机制，请查阅 <a href="#/print">Print 分派与散射格式化</a>。</p>
</div>
`
});
