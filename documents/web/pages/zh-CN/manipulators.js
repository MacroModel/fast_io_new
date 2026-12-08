FIO.page('zh-CN', 'manipulators', {
  title: '操纵器代数 (fast_io::mnp)',
  lead: '详解 fast_io::manipulators（简写 fast_io::mnp）中的无状态格式化包装、扫描代理、区间/转码视图、语义组合子，以及三大执行指示器入口。',
  badges: [
    { kind: 'accent', text: '纯值代数包装' },
    { kind: 'info', text: '零粘滞流状态' },
    { kind: 'ok', text: '头文件权威目录' }
  ],
  html: String.raw`
<div class="callout note"><strong>只想快速查看日常格式化写法？</strong>请先阅读用户指南 <a href="#/tut-format">格式与操纵器教程</a>。本页是面向开发者与查表用户的完整内部代数目录与底层代理参考。</div>

<p><strong>传统流的常见隐患：</strong>执行 <code>std::cout &lt;&lt; std::hex &lt;&lt; x;</code> 会永久污染流对象内部的隐藏状态位，导致之后无关函数甚至其他线程打印的整数意外变成十六进制。在 <code>fast_io</code> 中，格式化只修饰单个参数本身，绝不泄露给下一个参数：</p>
<script type="text/x-code" data-lang="cpp">
// x 输出带 0X 前缀的大写十六进制，紧随其后的 y 依然按十进制输出：
fast_io::io::println("hex=", fast_io::mnp::hex0xupper(255u), " dec=", 42);
// 输出：hex=0XFF dec=42
</script>
<p>每个 <code>fast_io::mnp</code> 包装都在编译器类型层级（<code>scalar_manip_t</code>）携带格式标志而不修改运行期流状态，从而无分支直达底层数字发射器。</p>

<h2 id="overview">1. 为何用纯函数式操纵器取代粘滞流状态</h2>
<p>与会在后台持久篡改格式标志且破坏线程安全的 <code>std::ios_base::fmtflags</code> 不同，<code>fast_io::manipulators</code>（别名 <code>fast_io::mnp</code>；公开导出见 <a class="src" data-src="share/fast_io/fast_io_inc/core.inc" data-line="252">core.inc</a>）中的每一个操纵器都是轻量值包装，作用域严格限定在单个参数表达式内。书写 <code>mnp::hex(x)</code> 绝不会影响同一行紧随其后的其他整数输出格式。</p>

<h2 id="numeric">2. 进制转换、浮点格式与变长整数编解码</h2>
<p>进制与浮点操纵器将编译期 <code>scalar_flags</code> 编码进 <code>scalar_manip_t&lt;Flags, Value&gt;</code>，直接派发至查表或 SIMD 数字发射例程，毫无运行期标志分支开销（<a class="src" data-src="include/fast_io_core_impl/integers/impl.h" data-line="1659">integers/impl.h</a>）。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::size_t bs, bool uppercase = false, bool showbase = false, scalar_type T>
inline constexpr auto mnp::base(T t) noexcept;

// 常用进制简写：dec(t), bin(t), bin0b(t), oct(t), oct0(t), oct0o(t),
//               hex(t), hexupper(t), hex0x(t), hex0xupper(t)
// 布尔与浮点：  boolalpha<upper = false>(b), decimal(f), general(f[, prec]),
//               fixed(f[, prec]), scientific(f[, prec]), hexfloat(f[, prec]), hexfloat0x(f[, prec])
</script>
<div class="api-body">
  <p>小数逗号系列（<code>comma_decimal</code>、<code>comma_fixed</code>、<code>comma_scientific</code>、<code>comma_general</code>、<code>comma_hexfloat</code>、<code>comma_hexfloat0x</code>）以及 LEB128 编解码（<code>leb128_put</code>、<code>leb128_get</code>）遵循相同的 <code>scalar_manip_t</code> 协议；扫描侧配套代理包括 <code>dec_get</code>、<code>hex_get</code>、<code>hex0x_get</code>、<code>oct_get</code>、<code>oct0_get</code>、<code>oct0o_get</code>、<code>bin_get</code>、<code>bin0b_get</code>、<code>base_get&lt;B&gt;</code>（<a class="src" data-src="include/fast_io_core_impl/integers/sto/sto_contiguous.h" data-line="6066">sto_contiguous.h</a>）以及 <code>hexfloat_get</code> / <code>hexfloat0x_get</code>。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>bs</td><td><code>std::size_t</code></td><td><code>mnp::base&lt;bs&gt;</code> 与 <code>mnp::base_get&lt;bs&gt;</code> 的基数，范围 <code>[2, 36]</code>。</td><td>编译期静态检查；采用 <code>0-9a-z</code> / <code>A-Z</code>。</td></tr>
      <tr><td>uppercase</td><td><code>bool</code></td><td>是否输出大写字母（如 <code>A-F</code>、<code>0X</code>，或 <code>boolalpha</code> 输出大写 <code>TRUE</code>）。</td><td>默认为 <code>false</code>。</td></tr>
      <tr><td>showbase</td><td><code>bool</code></td><td>是否前置规范进制前缀（<code>0x</code>、<code>0b</code>、<code>0o</code>、<code>0</code>）。</td><td><code>false</code>；<code>hex0x</code>/<code>bin0b</code>/<code>oct0o</code> 已预开启。</td></tr>
      <tr><td>t / f / b</td><td>标量值或左值引用</td><td>打印时传入值；<code>*_get</code> 扫描时绑定可变左值引用 <code>Scalar&amp;</code>。</td><td>打印期按值传递，零堆分配。</td></tr>
      <tr><td>prec</td><td><code>std::size_t</code></td><td><code>fixed</code>、<code>scientific</code>、<code>general</code>、<code>hexfloat</code> 的精确/有效位数。</td><td>省略则启用最短往返准确表示（Ryu 算法）。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>scalar_manip_t&lt;Flags, T&gt;</code>（输出满足 <code>reserve_printable</code>；<code>*_get</code> 满足 <code>context_scannable</code>）。</div>
  <div class="throws"><strong>异常说明：</strong><code>noexcept</code>。</div>
</div>
</div>

<h2 id="width">3. 宽度、填充字符与对齐方式</h2>
<p>宽度操纵器（<a class="src" data-src="include/fast_io_core_impl/manipulators/width.h" data-line="147">width.h</a>）对不足 <code>n</code> 个代码单元的输出补齐填充，绝不截断超出宽度的内容。对齐策略枚举 <code>scalar_placement</code> 包含 <code>left</code>、<code>middle</code>、<code>right</code>、<code>internal</code> 与 <code>none</code>。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T>
inline constexpr auto mnp::left(T &&t, std::size_t n);
template <typename T, std::integral char_type>
inline constexpr auto mnp::left(T &&t, std::size_t n, char_type ch);
// 同类重载：middle(...), right(...), internal(...), 以及通用 width(scalar_placement, t, n[, ch])
</script>
<div class="api-body">
  <p><code>middle</code> 在左侧放置 <code>floor(padding/2)</code> 个填充单元、其余在右侧；<code>internal</code> 将填充字符插入符号或进制前缀（如 <code>0x</code>）与数值主体之间。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>placement</td><td><code>mnp::scalar_placement</code></td><td>通用 <code>mnp::width(placement, ...)</code> 使用的运行期对齐方位枚举。</td><td>传 <code>none</code> 表示不追加填充。</td></tr>
      <tr><td>t</td><td><code>T&amp;&amp;</code>（<code>width_storable</code>）</td><td>经 <code>width_store</code> 规范化保存的可打印标量或复合值。</td><td>可嵌套进制包装，如 <code>mnp::right(mnp::hex(v), 8, '0')</code>。</td></tr>
      <tr><td>n</td><td><code>std::size_t</code></td><td>最小目标代码单元宽度；超宽时完整输出不裁剪。</td><td>必选参数。</td></tr>
      <tr><td>ch</td><td><code>char_type</code></td><td>指定填充代码单元，须与目标流字符类型匹配。</td><td>默认为空格字符 <code>' '</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>width_t&lt;Placement, Storage&gt;</code>、<code>width_runtime_t</code> 或 <code>width_runtime_ch_t</code>。</div>
  <div class="throws"><strong>异常说明：</strong>条件 <code>noexcept</code>，仅传递子对象 <code>t</code> 的存储构造异常特性。</div>
</div>
</div>

<h2 id="views">4. 消除歧义的字符、指针、字符串与区间视图</h2>
<p>为避免误打印指针地址或混淆 ASCII 字符与整数数值，直接向 <code>io::print</code> 传入裸 <code>char const*</code> 或裸有/无符号 <code>char</code> 会触发清晰的 <code>static_assert</code> 报错（<a class="src" data-src="include/fast_io_core_impl/io_print_source.h" data-line="81">io_print_source.h</a>），必须使用显式意图视图：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T> inline constexpr chvw_t<T> mnp::chvw(T ch) noexcept;
template <std::integral char_type>
inline constexpr basic_os_str<char_type> mnp::os_c_str(char_type const *cstr) noexcept;
template <std::integral char_type>
inline constexpr auto mnp::os_c_str_with_known_size(char_type const *cstr, std::size_t n) noexcept;
template <typename scalar_type> inline constexpr auto mnp::pointervw(scalar_type p) noexcept;
template <typename rg, typename Sep> inline constexpr auto mnp::rgvw(rg &&r, Sep &&sep);
</script>
<div class="api-body">
  <p>同族辅助视图位于 <a class="src" data-src="include/fast_io_core_impl/integers/pointer.h" data-line="109">pointer.h</a>、<a class="src" data-src="include/fast_io_core_impl/range_view.h" data-line="1343">range_view.h</a> 与 <a class="src" data-src="include/fast_io_core_impl/integers/impl.h" data-line="1815">integers/impl.h</a>：还包括 <code>os_c_str_or_nullptr</code>、<code>os_c_str_null_terminated</code>、<code>os_c_str_carr</code>、<code>strvw</code>、<code>addrvw</code>、<code>handlevw</code>、<code>fieldptrvw</code>、<code>methodvw</code>、<code>bitfieldvw</code>、<code>cur_src_loc</code>、<code>line_get</code>。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>ch</td><td>字符编码单元</td><td>显式声明按字符文本输出而非整数值（如需十进制数值请转换为 <code>unsigned</code>）。</td><td>轻量按值传参。</td></tr>
      <tr><td>cstr / n</td><td><code>char_type const*</code>，<code>std::size_t</code></td><td><code>os_c_str</code> 接收非空 NUL 结尾 C 字符串（传入 <code>nullptr</code> 已 <code>= delete</code>，可空指针请改用 <code>os_c_str_or_nullptr</code>）；<code>os_c_str_with_known_size</code> 则至多扫描 <code>n</code> 个代码单元。</td><td>安全避免越界长度扫描。</td></tr>
      <tr><td>p</td><td>对象/函数指针或系统句柄</td><td>借助 <code>pointervw</code> / <code>addrvw</code> 按目标架构宽度输出十六进制指针地址。</td><td>裸指针未包装将禁止通过编译。</td></tr>
      <tr><td>r, sep</td><td><code>std::ranges::input_range</code> 与分隔符</td><td>将范围 <code>r</code> 内元素按分隔符 <code>sep</code> 串联输出，不生成中间拼接字符串。</td><td>元素类型可继续嵌套任意可打印操纵器。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>直接参与散射或预留路径的轻量视图包装。</div>
  <div class="throws"><strong>异常说明：</strong>除 <code>rgvw</code> 依赖容器迭代器与分隔符拷贝外，视图构造均为 <code>noexcept</code>。</div>
</div>
</div>

<h2 id="combinators">5. 条件分支与打包语义组合子</h2>
<p>当输出结构或扫描目标随运行期布尔条件变化时，<code>cond</code>、<code>scan_pack</code> 与 <code>scan_cond</code> 可防止调用端分叉成多个独立的 <code>io::print</code> / <code>io::scan</code> 模板实例（<a class="src" data-src="include/fast_io_core_impl/manipulators/cond.h" data-line="192">cond.h</a>、<a class="src" data-src="include/fast_io_core_impl/manipulators/pack.h" data-line="311">pack.h</a>）。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T1, typename T2>
inline constexpr auto mnp::cond(bool pred, T1 &&t1, T2 &&t2) noexcept(...);
template <typename T1>
inline constexpr auto mnp::cond(bool pred, T1 &&t1) noexcept(...);

template <typename... Args>
inline constexpr auto mnp::scan_pack(Args &&...args) noexcept(...);
template <typename T1, typename T2>
inline constexpr auto mnp::scan_cond(bool pred, T1 &&t1, T2 &&t2) noexcept(...);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>pred</td><td><code>bool</code></td><td>运行期条件开关（<code>pred ? t1 : t2</code>；单分支重载在 <code>false</code> 时退化为 <code>fast_io::io_null</code>）。</td><td>两个分支都会规范化存放在同一布局中。</td></tr>
      <tr><td>t1, t2</td><td><code>cond_alias_storable</code> / <code>scan_pack_alias_storable</code></td><td>条件激活的打印数据源或扫描目标引用。</td><td>配合 <code>io_null</code> 时通过 <code>[[no_unique_address]]</code> 零字节占用。</td></tr>
      <tr><td>args...</td><td><code>scan_pack_alias_storable...</code></td><td>零个或多个扫描目标按 Kleisli 链式顺序依次解析；遇首处失败即停止前进。</td><td>支持嵌套 <code>scan_pack</code>、<code>scan_cond</code> 与 <code>io_null</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>condition&lt;...&gt;</code>、<code>scan_condition&lt;...&gt;</code> 或 <code>scan_pack_t&lt;...&gt;</code>。</div>
  <div class="throws"><strong>异常说明：</strong>当子参数归一化本身无异常时严格 <code>noexcept</code>。</div>
</div>
</div>

<h2 id="codecvt">6. 代码单元即时转码视图 (<code>code_cvt</code>)</h2>
<p>在 <code>print</code>、<code>concat_std</code> 或 <code>to</code> 过程中直接按需将 UTF-8 / UTF-16 / UTF-32 / UTF-EBCDIC / GB18030 / 执行字符集相互转换，无需先在堆上分配中间宽字符串或窄字符串（<a class="src" data-src="include/fast_io_core_impl/codecvt/general.h" data-line="671">general.h</a>）。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <encoding_scheme src_scheme = encoding_scheme::execution_charset,
          encoding_scheme dst_scheme = encoding_scheme::execution_charset,
          typename T>
inline constexpr auto mnp::code_cvt(T const &t) noexcept;

template <encoding_scheme src_scheme = encoding_scheme::execution_charset,
          encoding_scheme dst_scheme = encoding_scheme::execution_charset,
          std::integral char_type>
inline constexpr auto mnp::code_cvt_os_c_str(char_type const *cstr) noexcept;
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>src_scheme, dst_scheme</td><td><code>fast_io::encoding_scheme</code></td><td>枚举值包含 <code>execution_charset</code>、<code>utf_le</code>、<code>utf_be</code>、<code>utf</code>、<code>utf_ebcdic</code>、<code>gb18030</code>。</td><td>二者默认均为 <code>execution_charset</code>，依据字符宽度自动推导编码。</td></tr>
      <tr><td>t / cstr</td><td><code>T const&amp;</code> / <code>char_type const*</code></td><td>源字符序列或 C 字符串，实时转码为目标输出流对应的编码单元类型。</td><td>非法编码序列自动替换为 U+FFFD。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>惰性求值转码适配器包装。</div>
  <div class="throws"><strong>异常说明：</strong>构造视图时 <code>noexcept</code>。</div>
</div>
</div>

<h2 id="indicators-link">7. 位于 <code>fast_io::mnp</code> 的三大执行指示器家族</h2>
<p>除数值与文本格式化操纵器外，<code>fast_io::mnp</code> 还统一收容了 Phase 1 详述的全部三大正交执行指示器：异步时间轴（<code>mnp::async</code> &rarr; <a href="#/sync-async">同步与异步机制</a>）、多线程调度提示与数据流描述符（<code>mnp::parallel</code>、<code>parallel_static</code>、<code>parallel_affinity</code>、<code>parallel_numa</code>、<code>parallel_streaming</code>、<code>parallel_grained</code>、<code>parallel_range</code>、<code>parallel_lines</code>、<code>parallel_pipeline</code> &rarr; <a href="#/parallel">多线程调度模型</a> 与 <a href="#/parallel-algorithms">并行算法</a>），以及事务原子性与落盘屏障（<code>mnp::tx::{atomic_record, torn_safe, durable, dsync, fsync, fullfsync, persist}</code> &rarr; <a href="#/transactional">事务性 I/O</a> 与 <a href="#/composition">三指示器组合</a>）。</p>

<h2 id="compiled-example">8. 实测编译与运行的 15+ 操纵器综合演示</h2>
<p>以下程序在 HEAD <code>8eb2fcdc</code> 上通过 <code>g++ -std=c++26 -O2 -I include -pthread</code> 编译运行并捕获真实输出：</p>
<script type="text/x-code" data-lang="cpp" data-title="15+ 常用操纵器综合输出与扫描示例 (C++26)">
#include <array>
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

int main()
{
    int x{42};
    double pi{3.14159265};
    std::array<int, 3> arr{10, 20, 30};
    char const *raw_ptr = "fast_io";

    auto line1 = fast_io::concat_std(
        "dec=", mnp::dec(x), " hex=", mnp::hex(x),
        " HEX0X=", mnp::hex0xupper(x), " bin=", mnp::bin0b(x),
        " b36=", mnp::base<36>(1295), " flag=", mnp::boolalpha(true));

    auto line2 = fast_io::concat_std(
        "ch=", mnp::chvw('Z'), " cstr=", mnp::os_c_str(raw_ptr),
        " known=", mnp::os_c_str_with_known_size(raw_ptr, 4),
        " strvw=", mnp::strvw(std::string_view{"view"}),
        " fix=", mnp::fixed(pi, 3), " sci=", mnp::scientific(pi, 2),
        " hflt=", mnp::hexfloat0x(0.5));

    auto line3 = fast_io::concat_std(
        "left=[", mnp::left(42, 5, '.'), "]",
        " mid=[", mnp::middle(42, 5, '_'), "]",
        " right=[", mnp::right(42, 5, '0'), "]",
        " cond=", mnp::cond(false, "NO", "YES"),
        " arr=", mnp::rgvw(arr, ", "));

    auto u8_text = fast_io::u8concat_std(mnp::code_cvt(std::string_view{"UTF"}));

    int a{}, b{}, opt{99};
    unsigned h{};
    std::uint_least32_t b5{};
    std::string_view in_sv{"10 ff 244 -7"};
    fast_io::ibuffer_view ibv{in_sv};
    io::scan(ibv, mnp::scan_pack(a, mnp::hex_get(h), mnp::base_get<5>(b5), mnp::scan_cond(true, b, opt)));

    io::println(line1);
    io::println(line2);
    io::println(line3);
    io::println("code_cvt_bytes=", u8_text.size(), " scan=", a, ",", h, ",", b5, ",", b);
}
</script>
<script type="text/x-code" data-lang="sh" data-title="实测输出 (g++ 15.2 -std=c++26 -O2)">
dec=42 hex=2a HEX0X=0X2A bin=0b101010 b36=zz flag=true
ch=Z cstr=fast_io known=fast strvw=view fix=3.142 sci=3.14e+00 hflt=0x1p-1
left=[42...] mid=[_42__] right=[00042] cond=YES arr=10, 20, 30
code_cvt_bytes=3 scan=10,255,74,-7
</script>
`
});
