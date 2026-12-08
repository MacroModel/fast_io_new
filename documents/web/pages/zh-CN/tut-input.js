FIO.page('zh-CN', 'tut-input', {
  title: '用 io::scan 读取输入',
  lead: '使用 io::scan 从文件、内存视图或标准输入解析整数、浮点数、单词、整行、全部内容与各种进制数值，对比 fast_io::error 异常处理与非抛出式 io::parse_by_scan。',
  badges: [
    { text: '日常指南', kind: 'ok' },
    { text: '类型安全解析', kind: 'info' }
  ],
  html: String.raw`
<h2 id="stream-scan">1. 用 <code>io::scan</code> 读取分隔字段</h2>
<p><code>fast_io::io::scan</code> 可以从显式传入的输入流（如 <code>ibuf_file</code>、<code>ibuffer_view</code>、<code>fast_io::in()</code> 或 <code>fast_io::c_stdin()</code>）按顺序解析字段；省略输入流时默认读取标准输入。每个目标都会自动跳过前导空白，普通 <code>std::string</code> 遇到下一个空白字符停止。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::io::scan(Targets &&...targets);
void fast_io::io::scan(InStream &&in, Targets &&...targets);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类别</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>in</code></td><td>输入流 / 文件</td><td>可选的首个参数：<code>ibuf_file</code>、<code>ibuffer_view</code>、<code>native_file</code>、<code>fast_io::in()</code> 或 <code>fast_io::c_stdin()</code>。</td><td><code>fast_io::in()</code> 直连原生标准输入；省略时默认使用 <code>c_stdin()</code>。</td></tr>
      <tr><td><code>targets...</code></td><td>可变变量或扫描辅助器</td><td>接收结果的左值变量（<code>int</code>、<code>double</code>、<code>std::string</code>）或辅助器（<code>mnp::line_get(s)</code>、<code>mnp::whole_get(s)</code>、<code>mnp::hex_get(x)</code>）。</td><td>从左到右依次解析；若靠后的字段失败，前面已读出的字段仍保留结果。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>同步返回 <code>void</code>。与 <code>scanf</code> 不同，任何解析失败都不会被默默忽略。</div>
  <div class="throws"><strong>异常：</strong>遇到文件尾（<code>parse_code::end_of_file</code>）、格式非法（<code>invalid</code>）或数值溢出（<code>overflow</code>）时抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="lines-and-whole">2. 读取整行与全部内容（<code>mnp::line_get</code>、<code>mnp::whole_get</code>）</h2>
<p>由于普通 <code>std::string</code> 会在空格或制表符处截断，请在 <code>&lt;fast_io.h&gt;</code> 前包含 <code>&lt;string&gt;</code>，再用 <code>mnp::line_get(str)</code> 读取整行，或用 <code>mnp::whole_get(str)</code> 一次读入直到文件末尾的所有字符：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto fast_io::mnp::line_get(std::basic_string<Char, Traits, Alloc> &line_str) noexcept;
auto fast_io::mnp::whole_get(std::basic_string<Char, Traits, Alloc> &whole_str) noexcept;
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类型</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>line_str</code></td><td><code>std::basic_string&lt;...&gt;&amp;</code></td><td>接收直到下一个 <code>'\n'</code> 为止全部字符的字符串引用（保留空格与制表符）。</td><td>会消耗掉 <code>'\n'</code> 但不存入字符串；如果紧接在整数之后调用且行尾还有 <code>'\n'</code>，请先跳过空行或消耗换行符。</td></tr>
      <tr><td><code>whole_str</code></td><td><code>std::basic_string&lt;...&gt;&amp;</code></td><td>接收从当前位置一直到输入结束的所有剩余字节/字符。</td><td>完整保留所有空白字符和换行符。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>绑定到目标字符串引用的轻量代理对象，直接传给 <code>io::scan</code> 或 <code>io::pscan</code>。</div>
  <div class="throws"><strong>异常：</strong>构造辅助器本身为 <code>noexcept</code>；读取过程中遇到 I/O 错误或起始即 EOF 时抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="base-scanners">3. 十六进制、二进制、八进制与任意进制扫描器</h2>
<p>需要读取非十进制整数或控制前导零、前缀策略时，可以把整数引用包进 <code>mnp::*_get</code> 辅助器：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <bool noskipws = false, bool skipzero = false, bool prefix = false,
          bool allow_leading_plus = false, typename Scalar>
auto fast_io::mnp::hex_get(Scalar &t) noexcept;

template <bool noskipws = false, bool skipzero = false,
          bool allow_leading_plus = false, typename Scalar>
auto fast_io::mnp::hex0x_get(Scalar &t) noexcept;

// 同系列辅助器：dec_get, bin_get, bin0b_get, oct_get, oct0_get, oct0o_get,
// base_get<bs, noskipws, skipzero, prefix, oct_c2y, allow_leading_plus>(t),
// hexfloat_get(f), hexfloat0x_get(f)
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类别 / 类型</th><th>含义与有效取值</th><th>默认行为与说明</th></tr></thead>
    <tbody>
      <tr><td><code>bs</code></td><td><code>std::size_t</code></td><td><code>mnp::base_get&lt;bs&gt;</code> 的编译期进制，范围 <code>[2, 36]</code>。</td><td>识别 <code>0-9</code> 与不区分大小写的 <code>a-z</code> / <code>A-Z</code>。</td></tr>
      <tr><td><code>noskipws</code></td><td><code>bool</code></td><td>设为 <code>true</code> 时禁止自动跳过数值前的前导空白。</td><td>默认 <code>false</code>（自动跳过前导空格、制表符与换行）。</td></tr>
      <tr><td><code>skipzero</code></td><td><code>bool</code></td><td>是否允许并忽略多余的前导零（如 <code>00042</code>）。</td><td>默认 <code>false</code>。</td></tr>
      <tr><td><code>prefix</code></td><td><code>bool</code></td><td>是否强制要求进制前缀，例如 <code>0x</code>（十六进制）、<code>0b</code>（二进制）、<code>0</code>/<code>0o</code>（八进制）。</td><td><code>hex0x_get</code>、<code>bin0b_get</code>、<code>oct0_get</code>、<code>oct0o_get</code> 固定要求前缀。</td></tr>
      <tr><td><code>oct_c2y</code></td><td><code>bool</code></td><td>使用现代 <code>0o</code> 八进制前缀替代传统前导 <code>0</code>。</td><td>用于 <code>oct_get</code> / <code>base_get&lt;8&gt;</code>；<code>oct0o_get</code> 中恒为 <code>true</code>。</td></tr>
      <tr><td><code>allow_leading_plus</code></td><td><code>bool</code></td><td>是否接受显式前导正号 <code>'+'</code>。</td><td>默认 <code>false</code>。</td></tr>
      <tr><td><code>t</code></td><td><code>Scalar&amp;</code></td><td>接收解析结果的可变整数引用（<code>hexfloat*_get</code> 则为浮点数引用）。</td><td>直接把解析后的数值写入该变量。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>可直接放进 <code>io::scan</code>、<code>io::pscan</code> 或 <code>io::parse_by_scan</code> 的轻量扫描代理。</div>
  <div class="throws"><strong>异常：</strong>构造代理本身为 <code>noexcept</code>；遇到非法字符或溢出时由 <code>io::scan</code> 抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="exceptions-vs-parse">4. 异常处理 vs. 非抛出式 <code>io::parse_by_scan</code></h2>
<p>读取文件与标准输入时通常直接用会抛异常的 <code>io::scan</code>；而解析内存里一整段用户输入（如命令行参数或网络字段）且需要无异常分支处理失败时，请使用 <code>io::parse_by_scan</code>：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename Char, typename T>
fast_io::parse_result<Char const *>
fast_io::io::parse_by_scan(Char const *first, Char const *last, T &&target);

// 结构化绑定用法：
// auto [it, code] = fast_io::io::parse_by_scan(first, last, target);
// code 取值：parse_code::ok, parse_code::end_of_file, parse_code::invalid, parse_code::overflow
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类型</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>first, last</code></td><td><code>Char const*</code></td><td>指向完整内存输入区间的半开指针范围 <code>[first, last)</code>。</td><td><code>Char</code> 根据指针类型自动推导（<code>char</code>、<code>char8_t</code>、<code>wchar_t</code> 等）。</td></tr>
      <tr><td><code>target</code></td><td>可变变量或扫描辅助器</td><td>要解析的目标变量（如 <code>int</code>、<code>std::uint64_t</code>）或辅助器（<code>mnp::hex0x_get(v)</code>）。</td><td>遇到 EOF、语法错误或溢出时绝不抛异常。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>fast_io::parse_result&lt;Char const *&gt;</code>，包含已消费末尾指针 <code>it</code> 与状态枚举 <code>code</code>（<code>fast_io::parse_code</code>），标注了 <code>[[nodiscard]]</code>。</div>
  <div class="throws"><strong>异常：</strong>解析错误不抛异常，统一通过 <code>code</code> 返回 <code>end_of_file</code>、<code>invalid</code> 或 <code>overflow</code>。</div>
</div>
</div>

<div class="callout tip">
  <p class="callout-title">如何判断捕获到的 io::scan 异常类型</p>
  <p>当 <code>io::scan</code> 因到达末尾或格式不对抛出 <code>fast_io::error e</code> 时，请直接用 <code>e == fast_io::parse_code::end_of_file</code>、<code>fast_io::parse_code::invalid</code> 或 <code>fast_io::parse_code::overflow</code> 比较判断，而不要依赖打印出的文本。</p>
</div>

<h2 id="positioned-scan">5. 按固定字节偏移读取（<code>io::pscan</code> 与 <code>io::rscan</code>）</h2>
<p>与 <code>pprint</code> 和 <code>rprint</code> 对应，<code>io::pscan</code> 可在不改变顺序流光标的情况下从文件指定偏移读取字段，<code>io::rscan</code> 则从定长内存区域读取：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::intfpos_t io::pscan(Dev &&dev, Pos pos, Targets &&...targets);
fast_io::intfpos_t io::pscan(Dev &&dev, Off off, Anchor anchor, Targets &&...targets);

std::size_t        io::rscan(Reg &&reg, RegPos pos, Targets &&...targets);
std::size_t        io::rscan(Reg &&reg, Off off, RegAnchor anchor, Targets &&...targets);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类别</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>dev</code> / <code>reg</code></td><td>可定位文件 / 内存区域</td><td><code>pscan</code> 接收可随机定位设备（如 <code>native_file</code>），<code>rscan</code> 接收有界区域视图（如 <code>iregion_view</code>）。</td><td>均不会移动底层流光标。</td></tr>
      <tr><td><code>pos</code> / <code>off, anchor</code></td><td>字节定位坐标</td><td>非负整数、<code>fast_io::fpos(off, anchor)</code>、<code>mnp::beg(n)</code>、<code>mnp::cur(n)</code> 或 <code>mnp::end(n)</code>（或 <code>off, seek_beg/seek_cur/seek_end</code>）。</td><td><code>rscan</code> 仅接受 <code>beg</code> 或 <code>end</code>（拒绝 <code>cur</code> 与正偏移 <code>end(+n)</code>）。</td></tr>
      <tr><td><code>targets...</code></td><td>扫描目标</td><td>从解析出的偏移开始依次读入的变量或 <code>mnp::*_get</code> 辅助器。</td><td>读取到最后一个匹配字符后立即停止。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>紧邻最后一个已消耗字符之后的精确绝对字节偏移量。</div>
  <div class="throws"><strong>异常：</strong>偏移非法、遇到 EOF、语法非法或数值溢出时抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="compiled-example">6. 已编译验证的完整输入程序</h2>
<p>以下代码已通过 <code>g++ -std=c++26 -O2 -Wall -Wextra -I include -pthread</code> 编译并运行验证：</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_input_demo.cc">
#include <array>
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

int main()
{
	// 1. 读取整数、十六进制、二进制与整行文本
	std::string_view src{"42 ff 0x2A 1011\nsecond line with spaces\n"};
	fast_io::ibuffer_view in_stream{src};

	int dec_val{};
	unsigned hex_val{};
	unsigned hex0x_val{};
	std::uint_least32_t bin_val{};
	std::string line;

	io::scan(in_stream, dec_val, mnp::hex_get(hex_val), mnp::hex0x_get(hex0x_val), mnp::bin_get(bin_val));
	io::scan(in_stream, mnp::line_get(line)); // 消耗 1011 后的换行符
	if (line.empty())
	{
		io::scan(in_stream, mnp::line_get(line));
	}
	io::println("tokens=", dec_val, ",", hex_val, ",", hex0x_val, ",", bin_val);
	io::println("line=[", line, "]");

	// 2. 捕获到达文件尾时的 fast_io::error
	try
	{
		int extra{};
		io::scan(in_stream, extra);
	}
	catch (fast_io::error e)
	{
		io::println("caught_eof=", (e == fast_io::parse_code::end_of_file), " msg=", e);
	}

	// 3. 使用 mnp::whole_get 读取剩余全部文本
	std::string_view blob_src{"line A\nline B"};
	fast_io::ibuffer_view blob_in{blob_src};
	std::string all_text;
	io::scan(blob_in, mnp::whole_get(all_text));
	io::println("whole_size=", all_text.size());

	// 4. 非抛出式 io::parse_by_scan
	constexpr char const raw[]{"  12345 tail"};
	std::uint_least64_t parsed{};
	auto [it, code] = io::parse_by_scan(raw, raw + sizeof(raw) - 1, parsed);
	io::println("parse_by_scan: val=", parsed, " code=", code, " rest=[", std::string_view{it, raw + sizeof(raw) - 1}, "]");

	// 5. 随机定位 pscan 与区域 rscan
	fast_io::native_file nf{fast_io::io_temp};
	io::print(nf, "12 34 56");
	int a{}, b{};
	auto p1 = io::pscan(nf, mnp::beg(0), a);
	auto p2 = io::pscan(nf, 3, fast_io::seek_beg, b);
	std::array<char, 12> rbuf{"   77 88 99"};
	fast_io::iregion_view ireg{rbuf.data(), 11};
	int r1{}, r2{};
	auto r_end = io::rscan(ireg, -8, fast_io::seek_end, r1, r2);
	io::println("pscan: a=", a, " p1=", p1, " b=", b, " p2=", p2, " | rscan: ", r1, ",", r2, " end=", r_end);
}
</script>
<script type="text/x-code" data-lang="text" data-title="实际输出">
tokens=42,255,42,11
line=[second line with spaces]
caught_eof=1 msg=Invalid argument
whole_size=13
parse_by_scan: val=12345 code=ok rest=[ tail]
pscan: a=12 p1=2 b=34 p2=5 | rscan: 77,88 end=8
</script>

<div class="callout note">
  <p class="callout-title">想了解底层原理？</p>
  <p>接下来请继续阅读 <a href="#/tut-format">格式修饰器 (mnp::*)</a> 与 <a href="#/tut-strings">字符串拼接与文本转换</a>。如果你想深入了解跨缓冲区的恢复式状态机与 SWAR 数字扫描器，欢迎查阅 <a href="#/scan">Scan 状态机与字符类别</a>。</p>
</div>
`
});
