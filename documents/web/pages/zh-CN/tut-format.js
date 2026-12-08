FIO.page('zh-CN', 'tut-format', {
  title: '格式修饰器 (mnp::*)',
  lead: '使用无状态的 fast_io::mnp 修饰器：轻松切换任意进制、控制小数精度与尾随零、对齐表格列宽，并安全输出 C 字符串、单字符、指针地址、容器范围与条件分支。',
  badges: [
    { text: '无粘滞状态', kind: 'ok' },
    { text: '交互沙盒', kind: 'info' }
  ],
  html: String.raw`
<h2 id="why-stateless">1. 单参数作用域：彻底告别粘滞格式标志</h2>
<p><code>fast_io</code> 永远不会修改隐藏的全局或流状态标志。<code>fast_io::mnp</code> 里的每个修饰器都只作用于紧邻着被它包住的那一个参数：比如打印完 <code>mnp::hex(42)</code> 后紧接着写 <code>10</code>，输出会是 <code>2a</code> 与十进制 <code>10</code>——无论跨函数还是多线程调用都安全可靠。</p>

<h2 id="integer-bases">2. 整数进制切换与布尔文本</h2>
<p>用进制修饰器包装任意整数（可选附带 <code>0x</code> / <code>0b</code> / <code>0o</code> 前缀或大写字母），或用 <code>mnp::boolalpha</code> 把布尔值打印成 <code>true</code> / <code>false</code> 而不是 <code>1</code> / <code>0</code>：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 常用进制助手（base/hex/dec/oct/bin 支持可选模板参数 <bool shbase = false, bool full = false>）：
auto mnp::dec(t);           // 十进制
auto mnp::hex(t);           // 小写十六进制（如 2a）
auto mnp::hexupper(t);      // 大写十六进制（如 2A）
auto mnp::hex0x(t);         // 0x2a
auto mnp::hex0xupper(t);    // 0X2A
auto mnp::oct(t);           // 八进制（52）；oct0(t) -> 052；oct0o(t) -> 0o52
auto mnp::bin(t);           // 二进制（101010）；bin0b(t) -> 0b101010

template <std::size_t bs, bool shbase = false, bool full = false, bool oct_c2y = false, typename Scalar>
auto mnp::base(Scalar t) noexcept;       // 2..36 进制小写数字

template <std::size_t bs, bool shbase = false, bool full = false, bool oct_c2y = false, typename Scalar>
auto mnp::baseupper(Scalar t) noexcept;  // 2..36 进制大写数字

template <bool upper = false>
auto mnp::boolalpha(bool b) noexcept;    // "true"/"false"，upper=true 时输出 "TRUE"/"FALSE"
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 取值</th><th>含义</th><th>默认行为与说明</th></tr></thead>
    <tbody>
      <tr><td><code>bs</code></td><td><code>std::size_t</code></td><td>输出进制，取值范围 <code>2..36</code>。</td><td>用于 <code>base</code> / <code>baseupper</code>，编译期检查合法性。</td></tr>
      <tr><td><code>shbase</code></td><td><code>bool</code></td><td>是否输出进制前缀（<code>0x</code>、<code>0b</code>、<code>0</code>/<code>0o</code>；其余进制为 <code>0[bs]</code>）。</td><td>默认 <code>false</code>；<code>hex0x</code>、<code>bin0b</code>、<code>oct0o</code> 已预设为 <code>true</code>。</td></tr>
      <tr><td><code>full</code></td><td><code>bool</code></td><td>是否用前导零补满该整数类型对应进制的完整位宽。</td><td>默认 <code>false</code>。</td></tr>
      <tr><td><code>oct_c2y</code></td><td><code>bool</code></td><td>开启 <code>shbase</code> 时使用现代八进制前缀 <code>0o</code>。</td><td>默认 <code>false</code>（<code>oct0o</code> 中固定为 <code>true</code>）。</td></tr>
      <tr><td><code>upper</code></td><td><code>bool</code></td><td><code>boolalpha&lt;true&gt;</code> 输出全大写 <code>TRUE</code> / <code>FALSE</code>。</td><td>默认 <code>false</code>。</td></tr>
      <tr><td><code>t</code> / <code>b</code></td><td>整数 / <code>bool</code></td><td>要格式化的标量数值。</td><td>按值传入，绝不影响同一次调用中的其他参数。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>轻量级格式包装对象，可直接传给 <code>io::print</code>、<code>io::println</code>、<code>concat_std</code> 或 <code>io::to</code>。</div>
  <div class="throws"><strong>异常：</strong><code>noexcept</code>。</div>
</div>
</div>

<h2 id="floating-point">3. 浮点数格式与精度控制</h2>
<p>直接输出 <code>double</code> 时，<code>fast_io</code> 默认输出最短的精确往返十进制表示。若需要指定记数法或小数位数，可使用 <code>fixed</code>、<code>scientific</code>、<code>general</code>、<code>decimal</code> 或 <code>hexfloat</code> / <code>hexfloat0x</code>（另有以逗号作小数点的 <code>comma_*</code> 系列）：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 单参数（最短往返表示）或双参数（显式精度）：
auto mnp::general(f);     auto mnp::general(f, prec);
auto mnp::decimal(f);     auto mnp::decimal(f, prec);
auto mnp::fixed(f);       auto mnp::fixed(f, prec);
auto mnp::scientific(f);  auto mnp::scientific(f, prec);
auto mnp::hexfloat(f);    auto mnp::hexfloat(f, prec);
auto mnp::hexfloat0x(f);  auto mnp::hexfloat0x(f, prec);

// 固定小数位数且保留末尾零：
// mnp::fixed<mnp::floating_precision::fractional_preserve_trailing_zero>(f, prec)
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 取值</th><th>含义</th><th>默认行为与说明</th></tr></thead>
    <tbody>
      <tr><td><code>f</code></td><td><code>float</code>、<code>double</code>、<code>long double</code> 等</td><td>待格式化的浮点数值。</td><td>必填。</td></tr>
      <tr><td><code>prec</code></td><td><code>std::size_t</code></td><td>小数位数（<code>fixed</code>/<code>scientific</code>）或有效数字位数（<code>general</code>/<code>decimal</code>/<code>hexfloat</code>）。</td><td>省略时输出最短可无损还原的表示形式。</td></tr>
      <tr><td><code>precision_mode</code>（模板）</td><td><code>mnp::floating_precision</code></td><td>控制是否裁掉无意义末尾零；保留全部零时选择 <code>fractional_preserve_trailing_zero</code>。</td><td>默认 <code>fixed(1.0, 2)</code> 会裁剪尾零输出 <code>1</code>；加上保留模式后输出 <code>1.00</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>浮点格式包装器；另有 <code>comma_fixed</code>、<code>comma_scientific</code>、<code>comma_general</code>、<code>comma_decimal</code>、<code>comma_hexfloat</code>。</div>
  <div class="throws"><strong>异常：</strong><code>noexcept</code>。</div>
</div>
</div>

<div class="callout warn">
  <p class="callout-title">注意 mnp::fixed(x, n) 默认会省略末尾的 0</p>
  <p>在默认模式下，<code>mnp::fixed(1.0, 2)</code> 按 2 位小数舍入后会去掉尾随零，只输出 <code>1</code>。若你在报表或表格中必须显示 <code>1.00</code>，请改用 <code>mnp::fixed&lt;mnp::floating_precision::fractional_preserve_trailing_zero&gt;(1.0, 2)</code>（或者用 <code>fmt::print&lt;"{:.2f}"&gt;(1.0)</code>）。</p>
</div>

<h2 id="width-align">4. 宽度、对齐与填充字符</h2>
<p>让输出至少占满 <code>n</code> 个代码单元，超出 <code>n</code> 时完整保留而不会截断。可以把进制或浮点修饰器直接嵌套在对齐函数里：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto mnp::left(t, std::size_t n);
auto mnp::left(t, std::size_t n, Char fill_ch);
// 同样支持：right(...), middle(...), internal(...)

auto mnp::width(mnp::scalar_placement placement, t, std::size_t n);
auto mnp::width(mnp::scalar_placement placement, t, std::size_t n, Char fill_ch);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 取值</th><th>含义</th><th>默认行为与说明</th></tr></thead>
    <tbody>
      <tr><td><code>placement</code></td><td><code>mnp::scalar_placement</code></td><td>运行期对齐策略：<code>left</code>、<code>middle</code>、<code>right</code>、<code>internal</code> 或 <code>none</code>。</td><td>仅用于通用 <code>mnp::width(...)</code>。</td></tr>
      <tr><td><code>t</code></td><td>可打印值或 <code>mnp::*</code></td><td>要对齐的值或内层修饰器（如 <code>mnp::right(mnp::hex(v), 8, '0')</code>）。</td><td>当自身长度超过 <code>n</code> 时绝不截断。</td></tr>
      <tr><td><code>n</code></td><td><code>std::size_t</code></td><td>最小输出字段宽度（按代码单元计）。</td><td><code>middle</code> 左侧填 <code>floor(pad / 2)</code> 个字符、其余放右侧；<code>internal</code> 把填充插在符号后。</td></tr>
      <tr><td><code>fill_ch</code></td><td>匹配流字符类型的字符</td><td>宽度不足时用于补齐的填充字符。</td><td>默认使用 ASCII 空格 <code>' '</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>带宽度对齐信息的格式包装器。</div>
  <div class="throws"><strong>异常：</strong>条件性 <code>noexcept</code>（仅当包裹的子对象 <code>t</code> 可能抛异常时传播）。</div>
</div>
</div>

<h2 id="text-ptr-views">5. 字符、C 字符串、容器范围、指针与条件分支</h2>
<p>为了避免误把 <code>char const*</code> 当成指针地址或者把 <code>'A'</code> 打印成 <code>65</code>，<code>fast_io</code> 要求使用明确的视图修饰器来消歧：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto mnp::chvw(Char ch) noexcept;                                     // 单字符文本（如 'A'）
auto mnp::os_c_str(Char const *cstr) noexcept;                        // 非空 C 字符串
auto mnp::os_c_str(Char const *cstr, std::size_t max_n) noexcept;     // 带最大长度上限的 C 字符串
auto mnp::os_c_str_or_nullptr(Char const *cstr) noexcept;             // 若为 nullptr 则输出空串
auto mnp::strvw(Range &&r) noexcept;                                  // 连续范围或字符串视图
auto mnp::pointervw(Ptr p) noexcept;                                  // 十六进制指针地址
auto mnp::addrvw(Integral addr) noexcept;                             // 全宽十六进制地址
auto mnp::rgvw(InputRange &&r, Sep &&sep);                            // 用 sep 连接输出整个容器
auto mnp::cond(bool pred, T1 &&if_true, T2 &&if_false);               // 运行期条件分支输出
auto mnp::cond(bool pred, T1 &&if_true);                              // false 时不输出内容
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类别</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>ch</code></td><td>字符值</td><td>按文本字符输出而非整数编码值。</td><td>直接传入裸 <code>char</code> 会编译期报错以防歧义。</td></tr>
      <tr><td><code>cstr, max_n</code></td><td><code>Char const*</code>、<code>std::size_t</code></td><td>指向以 NUL 结尾字符串的指针及可选最大扫描长度 <code>max_n</code>。</td><td>把 <code>nullptr</code> 传给 <code>os_c_str</code> 会编译失败；可能为空请改用 <code>os_c_str_or_nullptr</code>。</td></tr>
      <tr><td><code>p / addr</code></td><td>指针 / 整数地址</td><td>输出完整位宽的十六进制地址（如 <code>0x0000...</code>），绝不解引用。</td><td>裸指针必须用 <code>pointervw</code> 或 <code>os_c_str</code> 包装后才能输出。</td></tr>
      <tr><td><code>r, sep</code></td><td>可迭代范围、分隔符</td><td>把数组、<code>vector</code>、<code>set</code> 等容器的每个元素依次以 <code>sep</code> 隔开输出。</td><td>直接流式输出，无需拼接临时大字符串。</td></tr>
      <tr><td><code>pred, if_true, if_false</code></td><td><code>bool</code>、可输出分支</td><td>在单次 <code>print</code> 调用内根据运行期条件二选一输出。</td><td>需要带引号和转义符的调试文本？可包含 <code>&lt;fast_io_format/format.h&gt;</code> 后使用 <code>fmt::print&lt;"{:?}"&gt;(s)</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>非拥有视图或条件包装对象。</div>
  <div class="throws"><strong>异常：</strong>视图构造为 <code>noexcept</code>（<code>rgvw</code> 遍历容器或 <code>cond</code> 归一化分支可能传播内部异常）。</div>
</div>
</div>

<h2 id="interactive-format">6. 在线格式修饰器沙盒</h2>
<p>在下方交互面板中实时调节 <code>mnp::left</code>、<code>mnp::fixed</code>、<code>mnp::hex</code> 与 <code>mnp::hexupper</code> 的参数：</p>
<div class="fio-widget" data-widget="playground" data-config='{"preset":"stream-print","arg1":"VAL=","arg1Fmt":"left","arg1Width":8,"arg1Fill":"_","arg2":"3.14159","arg2Fmt":"fixed","arg2Prec":2}'></div>

<h2 id="compiled-example">7. 已编译验证的格式化综合示例</h2>
<p>以下代码已通过 <code>g++ -std=c++26 -O2 -Wall -Wextra -I include -pthread</code> 编译运行验证：</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_format_demo.cc">
#include <array>
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_format/format.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

int main()
{
	int v{42};
	double pi{3.14159265};

	// 1. 进制与 boolalpha
	io::println("dec=", mnp::dec(v),
				" hex=", mnp::hex(v),
				" hexupper=", mnp::hexupper(v),
				" hex0x=", mnp::hex0x(v),
				" oct0o=", mnp::oct0o(v),
				" bin0b=", mnp::bin0b(v),
				" base36=", mnp::baseupper<36>(1295),
				" flag=", mnp::boolalpha(true));

	// 2. 浮点格式与保留末尾零
	io::println("general=", mnp::general(pi, 4),
				" fixed_trim=", mnp::fixed(1.0, 2),
				" fixed_keep=", mnp::fixed<mnp::floating_precision::fractional_preserve_trailing_zero>(1.0, 2),
				" fixed_pi=", mnp::fixed(pi, 3),
				" sci=", mnp::scientific(pi, 2),
				" hexfloat=", mnp::hexfloat0x(0.5));

	// 3. 宽度与对齐
	io::println("left=[", mnp::left(42, 6, '.'), "]",
				" mid=[", mnp::middle(42, 6, '_'), "]",
				" right=[", mnp::right(42, 6, '0'), "]",
				" internal=[", mnp::internal(-42, 6, '0'), "]");

	// 4. 文本、字符、指针、容器范围、条件分支与 fmt 调试转义
	char const *cstr = "fast_io";
	std::array<int, 3> nums{10, 20, 30};
	void const *nullp{nullptr};
	io::println("ch=", mnp::chvw('A'),
				" cstr=", mnp::os_c_str(cstr),
				" known=", mnp::os_c_str(cstr, 4),
				" sv=", mnp::strvw(std::string_view{"slice"}),
				" nullp=", mnp::pointervw(nullp),
				" addr=", mnp::addrvw(0x2aU),
				" cond=", mnp::cond(v > 0, "POS", "NEG"),
				" list=[", mnp::rgvw(nums, ", "), "]");
	fast_io::fmt::print<"debug_escape={:?}\n">(std::string_view{"line1\t\"ok\"\n"});
}
</script>
<script type="text/x-code" data-lang="text" data-title="实际输出">
dec=42 hex=2a hexupper=2A hex0x=0x2a oct0o=0o52 bin0b=0b101010 base36=ZZ flag=true
general=3.142 fixed_trim=1 fixed_keep=1.00 fixed_pi=3.142 sci=3.14e+00 hexfloat=0x1p-1
left=[42....] mid=[__42__] right=[000042] internal=[-00042]
ch=A cstr=fast_io known=fast sv=slice nullp=0x0000000000000000 addr=0x0000002a cond=POS list=[10, 20, 30]
debug_escape="line1\t\"ok\"\n"
</script>

<div class="callout note">
  <p class="callout-title">想了解底层原理？</p>
  <p>下一篇请阅读 <a href="#/tut-strings">字符串拼接与文本转换</a>。如果你想了解 <code>mnp::*</code> 修饰器如何在不分配堆内存的前提下实现零开销组合，以及如何编写自定义修饰器，请查看 <a href="#/manipulators">修饰器协议与自定义扩展</a>。</p>
</div>
`
});
