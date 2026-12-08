FIO.page('zh-CN', 'tut-strings', {
  title: '字符串拼接与文本转换',
  lead: '使用 concat_std 与 concat_fast_io 高效拼接 std::string 和 fast_io::string，用 io::to<T> 及宽/UTF 变体完成数字与文本转换，并用 io::inplace_to 原位复用缓冲区避免堆抖动。',
  badges: [
    { text: '日常指南', kind: 'ok' },
    { text: '交互沙盒', kind: 'info' }
  ],
  html: String.raw`
<h2 id="concat-vs-to">1. 完整拼接字符串 vs. 转换并解析值（<code>concat_std</code> vs. <code>io::to</code>）</h2>
<p>在内存中把数字、字符和文本组合成新值时，请先分清你需要的是<strong>完整字符串拼接</strong>还是<strong>按格式解析成值</strong>：</p>
<ul>
  <li><strong>想保留全部空格与换行符拼出完整字符串？</strong>使用 <code>fast_io::concat_std(...)</code>（生成 <code>std::string</code>）或 <code>fast_io::concat_fast_io(...)</code>（生成 <code>fast_io::string</code>）。</li>
  <li><strong>想把格式化片段解析成数字、十六进制整数或单个单词？</strong>使用 <code>fast_io::io::to&lt;T&gt;(...)</code>（或复用现有变量的 <code>io::inplace_to</code>）。</li>
</ul>

<div class="callout warn">
  <p class="callout-title">常见误区：io::to&lt;std::string&gt; 遇到空白会截断（且不要使用废弃的 fast_io::concat）</p>
  <p><code>io::to&lt;std::string&gt;("user=", "alice", " score=", 99)</code> 会先格式化再调用 <code>std::string</code> 的扫描规则，因此遇到空格就停止，只返回 <code>"user=alice"</code>！构造完整字符串请始终使用 <code>fast_io::concat_std(...)</code> 或 <code>fast_io::concat_fast_io(...)</code>。旧函数 <code>fast_io::concat(...)</code> 已被废弃，请务必写出具体的目标容器后缀。</p>
</div>

<h2 id="concat-std-fast-io">2. 字符串拼接：<code>concat_std</code>、<code>concatln_std</code> 与 <code>concat_fast_io</code></h2>
<p>在 <code>&lt;fast_io.h&gt;</code> 之前包含 <code>&lt;string&gt;</code> 即可启用 <code>fast_io::concat_std</code>；包含 <code>&lt;fast_io_dsal/string.h&gt;</code> 可启用自带零依赖字符串版本的 <code>fast_io::concat_fast_io</code>。两者都会提前测算最终所需大小并一次性写入，避免逐步追加反复扩容：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 生成 std::basic_string<Char>（需先包含 <string>）：
auto fast_io::concat_std(Args &&...args);     // std::string
auto fast_io::wconcat_std(Args &&...args);    // std::wstring
auto fast_io::u8concat_std(Args &&...args);   // std::u8string
auto fast_io::u16concat_std(Args &&...args);  // std::u16string
auto fast_io::u32concat_std(Args &&...args);  // std::u32string
// 在末尾附加 '\n'：concatln_std, wconcatln_std, u8concatln_std, u16concatln_std, u32concatln_std

// 生成 fast_io::basic_string<Char>（需包含 <fast_io_dsal/string.h>）：
template <typename Char, typename... Args>
auto fast_io::basic_concat_fast_io(Args &&...args);
auto fast_io::concat_fast_io(Args &&...args); // 另有 w/u8/u16/u32 与 concatln_fast_io

// 编译期格式字符串前端（<fast_io_format/format.h>）：
template <basic_fixed_string Fmt, typename... Args>
auto fast_io::fmt::concat_std(Args &&...arguments);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类别</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>Char</code></td><td>字符类型</td><td><code>basic_concat_fast_io&lt;Char&gt;</code> 的目标代码单元类型（<code>char</code>、<code>wchar_t</code>、<code>char8_t</code>、<code>char16_t</code>、<code>char32_t</code>）。</td><td>使用带 <code>w</code>/<code>u8</code>/<code>u16</code>/<code>u32</code> 前缀的别名时已自动固定。</td></tr>
      <tr><td><code>Fmt</code></td><td>编译期格式字面量</td><td><code>fmt::concat_std&lt;Fmt&gt;</code> 使用 <code>{}</code> / <code>{:spec}</code> 占位语法（<code>fmt::concatf_std&lt;Fmt&gt;</code> 使用 <code>%</code> 语法）。</td><td>运行期数组格式串已在编译期禁用。</td></tr>
      <tr><td><code>args...</code> / <code>arguments...</code></td><td>可输出参数</td><td>零个或多个数值、字符串、视图或 <code>mnp::*</code> 修饰器，字符宽度须一致。</td><td>完整保留全部空格、制表符和换行符；<code>concatln_*</code> 在末尾追加 <code>'\n'</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>完整拼好的 <code>std::basic_string&lt;Char&gt;</code>（<code>*_std</code>）或 <code>fast_io::basic_string&lt;Char&gt;</code>（<code>*_fast_io</code>），支持 <code>constexpr</code> 求值。</div>
  <div class="throws"><strong>异常：</strong>内存分配失败或格式化内部报错时抛出异常。</div>
</div>
</div>

<h2 id="to-conversion">3. 数值与文本转换：<code>io::to&lt;T&gt;</code> 及宽字符/UTF 变体</h2>
<p><code>fast_io::io::to&lt;T&gt;(args...)</code> 会把实参按顺序格式化成字符序列，再立即将其解析成目标类型 <code>T</code>（无论是运行期还是 <code>constexpr</code> 编译期求值均可直接使用）：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename Char, typename T, typename... Args>
constexpr T fast_io::io::basic_to(Args &&...args);

template <typename T, typename... Args> constexpr T fast_io::io::to(Args &&...args);    // char
template <typename T, typename... Args> constexpr T fast_io::io::wto(Args &&...args);   // wchar_t
template <typename T, typename... Args> constexpr T fast_io::io::u8to(Args &&...args);  // char8_t
template <typename T, typename... Args> constexpr T fast_io::io::u16to(Args &&...args); // char16_t
template <typename T, typename... Args> constexpr T fast_io::io::u32to(Args &&...args); // char32_t
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类别</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>Char</code></td><td>中间字符类型</td><td><code>basic_to</code> 在格式化与解析阶段使用的中间字符宽度。</td><td><code>to</code>（<code>char</code>）、<code>wto</code>（<code>wchar_t</code>）、<code>u8to</code>（<code>char8_t</code>）、<code>u16to</code>、<code>u32to</code> 已固定好字符宽度。</td></tr>
      <tr><td><code>T</code></td><td>目标类型</td><td>要构造并解析出的类型（如 <code>int</code>、<code>std::uint64_t</code>、<code>double</code> 或读取单个空白分隔词的 <code>std::string</code>）。</td><td>当 <code>args...</code> 为空时默认构造返回 <code>T{}</code>。</td></tr>
      <tr><td><code>args...</code></td><td>可输出源参数</td><td>从左到右拼接后送给 <code>T</code> 解析的文本、数字或 <code>mnp::*</code> 修饰器。</td><td>可直接用于 <code>constexpr</code> 变量与 <code>static_assert</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>新构造出的 <code>T</code> 值（标注了 <code>[[nodiscard]]</code>）。</div>
  <div class="throws"><strong>异常：</strong>解析失败时抛出匹配 <code>parse_code::end_of_file</code>、<code>invalid</code> 或 <code>overflow</code> 的 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="inplace-to">4. 原位复用缓冲区、告别循环堆分配：<code>io::inplace_to</code></h2>
<p>在高频循环中每次都构造新的 <code>std::string</code> 会频繁触发堆内存分配与释放；使用 <code>fast_io::io::inplace_to(target, args...)</code> 可以直接覆写已有对象——对于预留了容量的 <code>std::string</code> 会直接复用其内部缓冲区——同时还能搭配 <code>mnp::hex_get(x)</code> 或 <code>mnp::whole_get(str)</code> 使用：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename Char, typename Target, typename... Args>
constexpr void fast_io::io::basic_inplace_to(Target &&target, Args &&...args);

template <typename Target, typename... Args> constexpr void fast_io::io::inplace_to(Target &&target, Args &&...args);
// 宽字符与 UTF 变体：winplace_to, u8inplace_to, u16inplace_to, u32inplace_to
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类别</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>Char</code></td><td>中间字符类型</td><td><code>basic_inplace_to</code> 所用的中间字符宽度。</td><td><code>inplace_to</code>（<code>char</code>）及 <code>w</code>/<code>u8</code>/<code>u16</code>/<code>u32</code> 前缀版本已自动选定。</td></tr>
      <tr><td><code>target</code></td><td>已有可变目标或扫描代理</td><td>已有对象（如预分配过的 <code>std::string&amp;</code>、<code>int&amp;</code>）或辅助器（<code>mnp::hex_get(x)</code>、<code>mnp::whole_get(s)</code>）。</td><td>会替换 <code>target</code> 原有内容（而非追加），并复用 <code>std::string</code> 现有堆容量。</td></tr>
      <tr><td><code>args...</code></td><td>可输出源参数</td><td>格式化后写入并解析到 <code>target</code> 的数值与修饰器。</td><td>不含空白字符写入 <code>std::string</code> 时会直写目标缓冲区，无多余拷贝。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>void</code>。</div>
  <div class="throws"><strong>异常：</strong>解析失败抛出 <code>fast_io::error</code>；若目标字符串容量不足且扩容失败则抛出分配异常。</div>
</div>
</div>

<h2 id="interactive-to">5. 在线字符串与转换沙盒</h2>
<p>试着在下面加入空格并切换 <code>io::to&lt;std::string&gt;</code> 与 <code>concat_std</code>，直观观察两者的行为差异与提示警告：</p>
<div class="fio-widget" data-widget="playground" data-config='{"preset":"to-string"}'></div>

<h2 id="compiled-example">6. 已编译验证的字符串与转换综合示例</h2>
<p>以下代码已通过 <code>g++ -std=c++26 -O2 -Wall -Wextra -I include -pthread</code> 编译运行验证：</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_strings_demo.cc">
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_dsal/string.h>
#include <fast_io_format/format.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

int main()
{
	// 1. concat_std vs io::to<std::string>
	std::string full_str = fast_io::concat_std("user=", "alice", " score=", 99, " ok=", mnp::boolalpha(true));
	std::string token_only = io::to<std::string>("user=", "alice", " score=", 99);
	io::println("concat_std=[", full_str, "]");
	io::println("to<string>=[", token_only, "]");

	// 2. DSAL concat_fast_io + constexpr io::to + 宽字符/UTF 变体
	fast_io::string fast_s = fast_io::concat_fast_io("id=", mnp::hex0x(42));
	constexpr auto compiled_num = io::to<std::uint_least64_t>("  42", mnp::left(0, 3, '0'));
	auto u8_num = io::u8to<std::uint_least32_t>(u8"2026");
	auto w_str = io::wto<std::wstring>(L"wide_token rest");
	auto u16_num = io::u16to<int>(u"-15");
	auto u32_num = io::u32to<unsigned>(U"900");
	io::println("concat_fast_io=[", fast_s, "] constexpr_to=", compiled_num,
				" u8to=", u8_num, " wto_len=", w_str.size(), " u16to=", u16_num, " u32to=", u32_num);

	// 3. inplace_to 原位复用同一个字符串缓冲区
	std::string reuse;
	reuse.reserve(64);
	for (int i{1}; i <= 3; ++i)
	{
		io::inplace_to(reuse, "row_", i);
		io::println("reused=", reuse);
	}
	int hex_parsed{};
	io::inplace_to(mnp::hex_get(hex_parsed), mnp::hex(0x1f4));
	io::println("inplace_hex=", hex_parsed);

	// 4. fmt::concat_std
	auto formatted = fast_io::fmt::concat_std<"item={} hex={:#X}">("core", 255);
	io::println("fmt::concat_std=[", formatted, "]");
}
</script>
<script type="text/x-code" data-lang="text" data-title="实际输出">
concat_std=[user=alice score=99 ok=true]
to<string>=[user=alice]
concat_fast_io=[id=0x2a] constexpr_to=42000 u8to=2026 wto_len=10 u16to=-15 u32to=900
reused=row_1
reused=row_2
reused=row_3
inplace_hex=500
fmt::concat_std=[item=core hex=0XFF]
</script>

<div class="callout note">
  <p class="callout-title">想了解底层原理？</p>
  <p>接下来可以进入开始教程下一章：<a href="#/tut-files">打开、读写与管理文件</a> 与 <a href="#/tut-positioned">随机读写与基准位置</a>。如果想看懂 <code>concat_std</code> 如何两遍精确测长避免多次扩容、以及 <code>io::to</code> 如何在编译期求值，请阅读 <a href="#/to-concat">To / Concat 零堆测长与原位写</a>。</p>
</div>
`
});
