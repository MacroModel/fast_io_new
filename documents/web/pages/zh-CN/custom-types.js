FIO.page('zh-CN', 'custom-types', {
  title: '让自定义类型与设备满足概念',
  lead: '说明用户自定义值类型与定制 I/O 端点如何通过基于 ADL 的 *_define 定制点函数接入 fast_io 零开销编译期派发网络。',
  badges: [
    { kind: 'accent', text: 'ADL 定制点' },
    { kind: 'info', text: '值域与设备域' },
    { kind: 'ok', text: '编译期概念检验' }
  ],
  html: String.raw`
<div class="callout note"><strong>大多数业务开发者无需扩展 fast_io。</strong>如果只是输出字段、格式化数字或拼接字符串，请直接阅读 <a href="#/quickstart">快速开始</a>、<a href="#/tut-format">格式操纵器</a> 与 <a href="#/tut-strings">字符串拼接</a>。只有当你希望为自己的库类型或定制 I/O 设备提供原生零开销支持时，才需要本页内容。</div>

<p><strong>核心目标：</strong>假设你定义了自定义结构体 <code>struct Point { int x, y; };</code>，并希望在不继承任何基类的前提下，让 <code>fast_io::io::println(out, Point{3, 4})</code>、<code>io::rprint</code> 与 <code>fast_io::concat_std</code> 以<strong>零堆分配</strong>与放区融合路径直接工作：</p>
<script type="text/x-code" data-lang="cpp">
// 业务调用点与打印内建整数完全一致：
fast_io::io::println(out, Point{3, 4});
</script>
<p><code>fast_io</code> 会在编译期通过 ADL 检查 <code>Point</code> 是否提供定长预留（<code>print_reserve_define</code>）、零拷贝分散切片或通用 <code>print_define</code>，并自动选中性能最高的一档实现。</p>

<h2 id="overview">1. 双域中的 ADL 扩展定制点</h2>
<p>在面向概念实例化编程（CDP）中，无论是业务值类型还是自定义输出终端，都无需继承虚基类。相反，<code>fast_io</code> 会在你所在类型的关联命名空间中通过参数依赖查找（ADL）检索带有 <code>fast_io::io_reserve_type&lt;CharT, T&gt;</code>（值与扫描目标）或 <code>output_stream_ref_define</code> / <code>input_stream_ref_define</code>（设备）标签的自由函数。请优先实现性能层级最高的协议：</p>
<table>
  <thead><tr><th>协议概念</th><th>必需自由函数</th><th>内存分配与系统调用特性</th><th>源码位置</th></tr></thead>
  <tbody>
    <tr><td><code>reserve_printable&lt;CharT, T&gt;</code></td><td><code>print_reserve_size</code>（编译期常量）+ <code>print_reserve_define</code></td><td>零堆分配，合并单次缓冲边界检查后直接指针写入</td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="511">operation.h</a></td></tr>
    <tr><td><code>dynamic_reserve_printable&lt;CharT, T&gt;</code></td><td><code>print_reserve_size(tag, val)</code> + <code>print_reserve_define</code></td><td>一次运行期上界查询 + 连续指针写入</td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="552">operation.h</a></td></tr>
    <tr><td><code>scatter_printable&lt;CharT, T&gt;</code></td><td><code>print_scatter_define</code></td><td>零拷贝内存切片直接汇总进向量化 <code>writev</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="2278">operation.h</a></td></tr>
    <tr><td><code>printable&lt;CharT, T&gt;</code></td><td><code>print_define(tag, out, val)</code></td><td>直接向设备递归/流式输出的通用兜底路径</td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="1866">operation.h</a></td></tr>
    <tr><td><code>context_scannable&lt;CharT, T&gt;</code></td><td><code>scan_context_type</code> + <code>scan_context_define</code> + <code>scan_context_eof_define</code></td><td>可跨任意缓冲区重载断点续扫的有限状态机</td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="340">operation.h</a></td></tr>
    <tr><td><code>stream_output_device&lt;Dev&gt;</code></td><td><code>output_char_type</code> + <code>output_stream_ref_define</code> + <code>write_all_overflow_define</code>（可选缓冲三指针）</td><td>向底层沉降器做无包装开销的指针收敛</td><td><a class="src" data-src="include/fast_io_core_impl/operations/refs/output_stream.h" data-line="47">output_stream.h</a></td></tr>
  </tbody>
</table>

<h2 id="reserve-printable">2. 固定编译期上界 <code>reserve_printable</code></h2>
<p>当自定义值的序列化长度具有紧凑的编译期上界 <code>N &gt; 0</code> 时（如整数、二维坐标、UUID 或短编码），实现 <code>print_reserve_size</code> 与 <code>print_reserve_define</code> 可让 <code>io::print</code> 把你的类型和其他参数合并为唯一一次缓冲区空间检查。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type>
inline constexpr std::size_t print_reserve_size(
    fast_io::io_reserve_type_t<char_type, MyType>) noexcept;

template <std::integral char_type>
inline constexpr char_type *print_reserve_define(
    fast_io::io_reserve_type_t<char_type, MyType>,
    char_type *iter, MyType const &val) noexcept;
</script>
<div class="api-body">
  <p>概念约束见 <a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="511">operation.h</a>。注意 <code>print_reserve_size</code> 必须能在编译期求值为严格位于 <code>(0, PTRDIFF_MAX)</code> 内的 <code>integral_constant</code>。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>tag</td><td><code>io_reserve_type_t&lt;char_type, MyType&gt;</code></td><td>携带字符宽度与去引用后用户类型的 ADL 分派标签。</td><td>仅用于函数重载决议与 ADL 检索，无需传状态。</td></tr>
      <tr><td>iter</td><td><code>char_type*</code></td><td>可写目标缓冲区游标，至少拥有 <code>print_reserve_size(...)</code> 个连续可写元素。</td><td>绝不可向 <code>iter + print_reserve_size(...)</code> 及其之后越界写入。</td></tr>
      <tr><td>val</td><td><code>MyType</code> / <code>MyType const&amp;</code></td><td>待格式化到 <code>[iter, returned_end)</code> 的值对象。</td><td>实际写入长度可以小于编译期预留上界。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>print_reserve_size</code> 返回编译期上界 <code>std::size_t</code>；<code>print_reserve_define</code> 返回写入后的新尾指针 <code>char_type*</code>。</div>
  <div class="throws"><strong>异常说明：</strong>建议全部标注 <code>noexcept</code>，以保留调用方的编译期无异常保证。</div>
</div>
</div>

<h2 id="scatter-printable">3. 零拷贝向量片 <code>scatter_printable</code></h2>
<p>若对象本身已持有内存中一段连续字符切片（如配置键名、协议头字段或驻留标签），可通过返回 <code>basic_io_scatter_t&lt;char_type&gt;</code> 免除多余内存复制，直接交由收集写（<code>writev</code>）发送。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type>
inline constexpr fast_io::basic_io_scatter_t<char_type> print_scatter_define(
    fast_io::io_reserve_type_t<char_type, MySlice>, MySlice val) noexcept;
</script>
<div class="api-body">
  <p>对应概念 <code>scatter_printable&lt;char_type, T&gt;</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="2266">operation.h</a>）。若切片指针指向外部所有权且重复观测恒等，可再额外标记 <code>print_borrowed_scatter_source</code> 以参与合并优化。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>tag</td><td><code>io_reserve_type_t&lt;char_type, MySlice&gt;</code></td><td>标识字符编码与切片持有者类型的编译期标签。</td><td>通常需约束 <code>std::same_as&lt;char_type, char&gt;</code>。</td></tr>
      <tr><td>val</td><td><code>MySlice</code>（转发值表达式）</td><td>其底层字符缓冲区在当次 <code>print</code> 调用期间必须持续有效。</td><td>严禁返回指向短生命周期临时对象的悬空指针。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>basic_io_scatter_t&lt;char_type&gt;{base_ptr, element_count}</code>。</div>
  <div class="throws"><strong>异常说明：</strong>通常标为 <code>noexcept</code>。</div>
</div>
</div>

<h2 id="print-define">4. 通用直接输出协议 <code>print_define</code></h2>
<p>针对无法预估总长度的动态复合结构（如按运行时次数重复符号或流式输出抽象语法树），可直接实现 <code>print_define</code> 将数据逐段写入目标流。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type, typename Output>
inline constexpr void print_define(
    fast_io::io_reserve_type_t<char_type, MySeq>,
    Output &out, MySeq const &val);
</script>
<div class="api-body">
  <p>运行时派发会先用真实目标端验证 <code>direct_printable_to&lt;char_type, output, T&gt;</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="1866">operation.h</a>），公共概念 <code>printable</code> 则借助虚拟缓冲流探测通用形状。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>tag</td><td><code>io_reserve_type_t&lt;char_type, MySeq&gt;</code></td><td>字符类型与值类型编译期标签。</td><td>在 <code>MySeq</code> 关联命名空间通过 ADL 找到。</td></tr>
      <tr><td>out</td><td><code>Output&amp;</code></td><td>经归一化收敛后的输出终端引用。</td><td>可在函数体内递归调用 <code>io::print(out, ...)</code> 或写原语。</td></tr>
      <tr><td>val</td><td><code>MySeq const&amp;</code></td><td>待分步格式化的用户值。</td><td>仅当无法预留连续上界或零拷贝散射时才使用。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>void</code>。</div>
  <div class="throws"><strong>异常说明：</strong>透传向 <code>out</code> 写入时引发的任意 I/O 异常。</div>
</div>
</div>

<h2 id="context-scannable">5. 可断点续扫状态机 <code>context_scannable</code></h2>
<p>在 <code>io::scan</code> 读取文件或网络流时，一个令牌可能被底层缓冲区填充（refill）从中间切开。通过实现值类型有限状态机即可满足 <code>context_scannable</code>。注意 <code>io::scan</code> 经 <code>io_scan_forward(io_scan_alias(t))</code> 归一化左值后会生成 <code>fast_io::parameter&lt;MyTarget&amp;&gt;</code> 传给定制点（也可在 <code>scan_alias_define</code> 中返回轻量代理类型）。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type>
inline constexpr auto scan_context_type(
    fast_io::io_reserve_type_t<char_type, fast_io::parameter<MyTarget &>>) noexcept;

template <std::integral char_type>
inline constexpr fast_io::parse_result<char_type const *> scan_context_define(
    fast_io::io_reserve_type_t<char_type, fast_io::parameter<MyTarget &>>,
    State &st, char_type const *first, char_type const *last,
    fast_io::parameter<MyTarget &> out) noexcept;

template <std::integral char_type>
inline constexpr fast_io::parse_code scan_context_eof_define(
    fast_io::io_reserve_type_t<char_type, fast_io::parameter<MyTarget &>>,
    State &st, fast_io::parameter<MyTarget &> out) noexcept;
</script>
<div class="api-body">
  <p>契约定义于 <a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="340">operation.h</a>，左值参数转发规则见 <a class="src" data-src="include/fast_io_core_impl/operations/scan_freestanding.h" data-line="2674">scan_freestanding.h</a>。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>st</td><td><code>State&amp;</code>（非引用、非数组对象类型）</td><td>由 <code>scan_context_type</code> 返回的 <code>fast_io::io_type&lt;State&gt;</code> 状态机实例，用来暂存已解析前缀。</td><td>每次扫描独立新建并跨多次缓冲区填充保持。</td></tr>
      <tr><td>first, last</td><td><code>char_type const*</code></td><td>当前内存块内的连续待扫描区间 <code>[first, last)</code>。</td><td>返回值指针必须始终严格落在闭区间 <code>[first, last]</code> 内。</td></tr>
      <tr><td>out</td><td><code>fast_io::parameter&lt;MyTarget&amp;&gt;</code></td><td>归一化目标包装（通过 <code>out.reference</code> 写回用户对象）。</td><td>强烈建议仅在确认 <code>parse_code::ok</code> 时才改写 <code>out.reference</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>scan_context_type</code> 返回 <code>io_type_t&lt;State&gt;</code>；<code>scan_context_define</code> 返回 <code>parse_result{next_ptr, parse_code}</code>（<code>ok</code> / <code>partial</code> / <code>invalid</code>）；<code>scan_context_eof_define</code> 返回 <code>parse_code</code>。</div>
  <div class="throws"><strong>异常说明：</strong>通常 <code>noexcept</code>；遇非 <code>ok</code> 终结状态时 <code>io::scan</code> 会抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="custom-device">6. 极简自定义输出流设备</h2>
<p>若要让你自己的内存容器、日志管道或网络套接字满足 <code>fast_io::stream_output_device</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="449">region_io.h</a>）并无缝承接全部 <code>io::print</code> / <code>io::println</code> 重载，只需定义 <code>output_char_type</code>、<code>output_stream_ref_define</code> 以及 <code>write_all_overflow_define</code>（可选暴露 <code>obuffer_begin/curr/end/set_curr</code> 以开启热路径缓冲指针直写，模式参考 <a class="src" data-src="tests/0002.printscan/context_printable_state.cc" data-line="19">context_printable_state.cc</a>）。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
struct string_sink
{
    using output_char_type = char;
    std::string *target;
};

inline constexpr string_sink output_stream_ref_define(string_sink s) noexcept { return s; }
inline void write_all_overflow_define(string_sink s, char const *first, char const *last);
</script>
<div class="api-body">
  <p>契约定义于 <a class="src" data-src="include/fast_io_core_impl/operations/refs/output_stream.h" data-line="103">output_stream.h</a>。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>s</td><td><code>string_sink</code>（轻量非拥有观测器句柄）</td><td>经 <code>output_stream_ref_define</code> 收敛后传入的设备引用副本。</td><td>须声明与指针匹配的 <code>using output_char_type</code>。</td></tr>
      <tr><td>first, last</td><td><code>char const*</code></td><td>需要完整写入沉降器的半开区间 <code>[first, last)</code>。</td><td>遇到不可恢复错误应抛出 <code>fast_io::error</code>，禁止静默丢弃字节。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>output_stream_ref_define</code> 返回收敛后句柄；<code>write_all_overflow_define</code> 返回 <code>void</code>。</div>
  <div class="throws"><strong>异常说明：</strong>底层存储扩容或系统调用失败时可抛出异常。</div>
</div>
</div>

<h2 id="compiled-example">7. 实测编译与运行的五合一综合示例</h2>
<p>以下独立示例使用 <code>static_assert</code> 检验前述全部 5 种定制协议，并在 <code>g++ -std=c++26 -O2 -I include -pthread</code> 下实际运行通过：</p>
<script type="text/x-code" data-lang="cpp" data-title="五种自定义类型与流设备协议联合验证 (C++26)">
#include <concepts>
#include <cstddef>
#include <string>
#include <string_view>
#include <fast_io.h>

namespace my
{
struct point2d { int x{}; int y{}; };

template <std::integral char_type>
inline constexpr std::size_t print_reserve_size(fast_io::io_reserve_type_t<char_type, point2d>) noexcept
{
    return 3 + 2 * fast_io::print_reserve_size(fast_io::io_reserve_type<char_type, int>);
}

template <std::integral char_type>
inline constexpr char_type *print_reserve_define(fast_io::io_reserve_type_t<char_type, point2d>,
                                                 char_type *iter, point2d p) noexcept
{
    *iter++ = '(';
    iter = fast_io::print_reserve_define(fast_io::io_reserve_type<char_type, int>, iter, p.x);
    *iter++ = ',';
    iter = fast_io::print_reserve_define(fast_io::io_reserve_type<char_type, int>, iter, p.y);
    *iter++ = ')';
    return iter;
}

struct tag_label { std::string_view text; };

template <std::integral char_type>
requires std::same_as<char_type, char>
inline constexpr fast_io::basic_io_scatter_t<char_type>
print_scatter_define(fast_io::io_reserve_type_t<char_type, tag_label>, tag_label lbl) noexcept
{
    return {lbl.text.data(), lbl.text.size()};
}

struct stars { std::size_t count{}; };

template <std::integral char_type, typename Output>
inline constexpr void print_define(fast_io::io_reserve_type_t<char_type, stars>, Output &out, stars s)
{
    for (std::size_t i{}; i != s.count; ++i)
        fast_io::io::print(out, fast_io::mnp::chvw('*'));
}

struct paren_int { int value{}; };
struct paren_int_ctx
{
    enum class phase { want_lparen, sign_or_digit, digits, done } st{phase::want_lparen};
    bool neg{};
    unsigned acc{};
    bool has_digit{};
};

template <std::integral char_type>
inline constexpr auto scan_context_type(
    fast_io::io_reserve_type_t<char_type, fast_io::parameter<paren_int &>>) noexcept
{
    return fast_io::io_type<paren_int_ctx>;
}

template <std::integral char_type>
inline constexpr fast_io::parse_result<char_type const *>
scan_context_define(fast_io::io_reserve_type_t<char_type, fast_io::parameter<paren_int &>>,
                    paren_int_ctx &ctx, char_type const *first, char_type const *last,
                    fast_io::parameter<paren_int &> out) noexcept
{
    for (auto it{first}; it != last; ++it)
    {
        char_type const ch{*it};
        switch (ctx.st)
        {
        case paren_int_ctx::phase::want_lparen:
            if (ch == '(') ctx.st = paren_int_ctx::phase::sign_or_digit;
            else return {it, fast_io::parse_code::invalid};
            break;
        case paren_int_ctx::phase::sign_or_digit:
            if (ch == '-') { ctx.neg = true; ctx.st = paren_int_ctx::phase::digits; }
            else if (ch >= '0' && ch <= '9') { ctx.acc = static_cast<unsigned>(ch - '0'); ctx.has_digit = true; ctx.st = paren_int_ctx::phase::digits; }
            else return {it, fast_io::parse_code::invalid};
            break;
        case paren_int_ctx::phase::digits:
            if (ch >= '0' && ch <= '9') { ctx.acc = ctx.acc * 10u + static_cast<unsigned>(ch - '0'); ctx.has_digit = true; }
            else if (ch == ')' && ctx.has_digit)
            {
                int const v = static_cast<int>(ctx.acc);
                out.reference.value = ctx.neg ? -v : v;
                ctx.st = paren_int_ctx::phase::done;
                return {it + 1, fast_io::parse_code::ok};
            }
            else return {it, fast_io::parse_code::invalid};
            break;
        case paren_int_ctx::phase::done:
            return {it, fast_io::parse_code::ok};
        }
    }
    return {last, fast_io::parse_code::partial};
}

template <std::integral char_type>
inline constexpr fast_io::parse_code
scan_context_eof_define(fast_io::io_reserve_type_t<char_type, fast_io::parameter<paren_int &>>,
                        paren_int_ctx &, fast_io::parameter<paren_int &>) noexcept
{
    return fast_io::parse_code::end_of_file;
}

struct string_sink
{
    using output_char_type = char;
    std::string *target;
};

inline constexpr string_sink output_stream_ref_define(string_sink s) noexcept { return s; }
inline void write_all_overflow_define(string_sink s, char const *first, char const *last)
{
    s.target->append(first, last);
}

static_assert(fast_io::reserve_printable<char, point2d>);
static_assert(fast_io::scatter_printable<char, tag_label>);
static_assert(fast_io::printable<char, stars>);
static_assert(fast_io::context_scannable<char, fast_io::parameter<paren_int &>>);
static_assert(fast_io::stream_output_device<string_sink>);
} // namespace my

int main()
{
    std::string out;
    my::string_sink sink{&out};
    fast_io::io::print(sink, my::tag_label{"PT="}, my::point2d{-7, 42}, " ", my::stars{3});

    std::string chunk1 = "(12", chunk2 = "34)";
    my::paren_int pi{};
    my::paren_int_ctx ctx{};
    fast_io::parameter<my::paren_int &> ref{pi};
    auto r1 = scan_context_define(fast_io::io_reserve_type<char, fast_io::parameter<my::paren_int &>>,
                                  ctx, chunk1.data(), chunk1.data() + chunk1.size(), ref);
    auto r2 = scan_context_define(fast_io::io_reserve_type<char, fast_io::parameter<my::paren_int &>>,
                                  ctx, chunk2.data(), chunk2.data() + chunk2.size(), ref);

    std::string_view sv{"(-987)"};
    fast_io::ibuffer_view ibv{sv};
    my::paren_int pi2{};
    fast_io::io::scan(ibv, pi2);

    fast_io::io::println("sink=", out,
                         " r1=", static_cast<unsigned>(r1.code),
                         " r2=", static_cast<unsigned>(r2.code),
                         " pi=", pi.value,
                         " scan_pi2=", pi2.value);
}
</script>
<script type="text/x-code" data-lang="sh" data-title="实测输出 (g++ 15.2 -std=c++26 -O2)">
sink=PT=(-7,42) *** r1=2 r2=0 pi=1234 scan_pi2=-987
</script>
`
});
