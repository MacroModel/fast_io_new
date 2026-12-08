FIO.page('zh-CN', 'cdp-intro', {
  title: '什么是面向概念实例化编程 (CDP)',
  lead: '深入理解 fast_io 如何将整个 I/O 系统建模为值域 (V) 与设备域 (D) 两大概念域，在编译期经 ADL 定制点对象（CPO）完成策略决议并直接向原始缓冲区指针与系统调用收敛。',
  badges: [
    { kind: 'accent', text: 'CDP != COP/OOP' },
    { kind: 'info', text: '双概念域：V × D' },
    { kind: 'ok', text: '零虚函数分派' }
  ],
  html: String.raw`
<div class="callout note"><strong>刚接触 fast_io、只想读写文件或字符串？</strong>请先从面向用户的 <a href="#/quickstart">快速开始</a>、<a href="#/tut-output">基础输出</a> 与 <a href="#/tut-files">文件操作教程</a> 入手。日常使用完全无需了解概念网络或 CDP 原理；本页专为库贡献者与希望深入底层机制的开发者编写。</div>

<p><strong>同一个头文件为何能将任意类型以接近 <code>memcpy</code> 的速度写入文件、缓冲区、内存区域乃至字符串？</strong>看下面两行最普通的日常调用：</p>
<script type="text/x-code" data-lang="cpp">
fast_io::obuf_file log("run.log");
fast_io::native_file data("data.bin", fast_io::open_mode::out);
fast_io::io::println(log, "id=", 42, " hex=", fast_io::mnp::hex(0xffu)); // 流式写入 (S)
fast_io::io::pprint(data, 128, "hdr=", 1);                               // 随机偏移写入 (P)
</script>
<p>在编译期，<code>fast_io</code> 通过 ADL 提出两个问题——值能够以什么方式写出（定长预留还是零拷贝切片），目标设备能暴露什么原语（裸三指针缓冲区还是系统调用句柄）——并仅实例化性能最优的那一条代码分支，彻底告别虚函数跳转。</p>

<h2 id="cdp-vs-cop">1. 为何采用 CDP（而非 COP 或虚基类流）</h2>
<p>传统 C++ <code>&lt;iostream&gt;</code>（虚继承 <code>std::basic_streambuf</code> 与全局可变 <code>fmtflags</code>）或面向对象包装器（COP）在每次输出时都会遭遇虚表间接跳转、细粒度状态锁竞争及冗长的格式标志检查。<code>fast_io</code> 彻底抛弃这些层层转发，采用<strong>面向概念实例化编程（Concept-Driven Instantiation Programming，CDP）</strong>（<a class="src" data-src="include/fast_io_concept.h" data-line="1">fast_io_concept.h</a>）：</p>
<ul>
  <li><strong>概念谓词 &rarr; CPO 决议 &rarr; 最优模板实例化</strong>：C++20/26 概念仅凭类型所属命名空间内存在哪些合法的 ADL 定制点表达式（如 <code>print_reserve_define</code>、<code>write_all_overflow_define</code>、<code>pread_all_bytes_define</code>）进行编译期分类，随后只实例化吞吐量最高的单一策略分支。</li>
  <li><strong>往指针靠拢的模板设计（Pointer Convergence）</strong>：所有高级流或设备装饰器都会通过 <code>*_ref_define</code> 与层间 <code>static_cast</code> 收敛至最简裸三指针 <code>[begin, curr, end)</code> 或内核原始句柄（fd / <code>HANDLE</code>），热循环中彻底消除冗余封装边界。</li>
  <li><strong>纯值传递的无状态格式化</strong>：进制、宽度、精度等修饰全部寄存在 <code>fast_io::mnp</code> 零大小/值类型包装中，绝无粘滞流状态。</li>
</ul>

<h2 id="two-domains">2. 两大正交概念域：值域 (V) 与设备域 (D)</h2>
<p>在 <code>fast_io</code> 中，每次高层调用都只是将来自<strong>值域（V）</strong>的参数元组映射到<strong>设备域（D）</strong>的端点协议上（或借助 <code>io::to</code> / <code>concat_std</code> 直接构造目标字符串/容器）：</p>
<table>
  <thead><tr><th>概念域</th><th>核心子域</th><th>代表概念</th><th>职责分工</th></tr></thead>
  <tbody>
    <tr><td><strong>值域（<code>V</code>）</strong></td><td><code>V_out</code>、<code>V_in</code>、<code>V_str</code></td><td><code>reserve_printable</code>、<code>scatter_printable</code>、<code>context_scannable</code>、<code>strlike</code></td><td>定义用户值如何无分配写入字符区间、零拷贝暴露切片或可恢复状态机扫描。</td></tr>
    <tr><td><strong>设备域（<code>D</code>）</strong></td><td><code>S</code>（流）、<code>P</code>（定位）、<code>R</code>（区域）</td><td><code>stream_output_device</code>、<code>positioned_byte_output_device</code>、<code>region_byte_output_device</code></td><td>定义游标语义（隐式状态游标 vs 显式偏移 vs 有界边界）及底层写入原语。</td></tr>
  </tbody>
</table>

<h2 id="srp-four-ops">3. 架构总览：SRP &times; 四基础操作 &times; 三大指示器</h2>
<p>三大垂直维度正交组合，避免 <code>O(N&sup2;)</code> 适配器爆炸（<a href="#/architecture">总体架构</a>）：</p>
<ol>
  <li><strong>SRP 三层设备模型</strong>：<a href="#/stream">Stream（<code>S</code>）</a>维护隐式共享游标；<a href="#/positioned">Positioned（<code>P</code>）</a>要求显式 <code>intfpos_t</code> 字节偏移；<a href="#/region">Region（<code>R</code>）</a>限定于严格闭区间 <code>[0, size)</code> 并在访问前做越界拦截。</li>
  <li><strong>四大基础操作</strong>：<a href="#/print">print</a>（<code>print</code>/<code>pprint</code>/<code>rprint</code>）、<a href="#/scan">scan</a>（<code>scan</code>/<code>pscan</code>/<code>rscan</code>）、<a href="#/to-concat">to 与 concat</a>（<code>io::to</code>、<code>concat_std</code>、<code>concat_fast_io</code>）、<a href="#/transmit">transmit</a>（9 路跨模型 <code>xytransmit</code>）。</li>
  <li><strong>三大正交执行指示器</strong>：<a href="#/sync-async"><code>mnp::async</code></a>（观察点因果偏序环与协程任务）、<a href="#/parallel"><code>mnp::parallel*</code></a>（工作窃取线程池与亲和分片）以及 <a href="#/transactional"><code>mnp::tx::*</code></a>（边界原子性、防撕裂校验与落盘屏障），可在 <a href="#/composition">指示器组合</a> 中任意叠加。</li>
</ol>

<h2 id="interactive-concept-tree">4. 交互探索：概念继承森林</h2>
<p>展开下方由核心枢纽（<code>hub:V</code>、<code>hub:S</code>、<code>hub:P</code>、<code>hub:R</code>）出发的概念精化树，点击任意节点查看模板参数、<code>requires</code> 约束、源码位置与真实类型满足矩阵：</p>
<div class="fio-widget" data-widget="concept-tree" data-config='{"root":"hub:V","expandDepth":1,"publicOnly":true}'></div>

<h2 id="interactive-network-slice">5. 围绕 <code>print</code> 的 CPO 概念依赖邻域</h2>
<p>为保证导览页流畅轻便，包含全库 1500+ 节点的交互式力导向关系图已单独置于 <a href="#/cpo-network">概念 CPO 网络与指针收敛</a> 页面中，可直观追踪 <code>print</code> 如何衔接值域概念、SRP 输出设备与底层 <code>*_define</code> 定制点。</p>

<h2 id="interactive-print-dispatch">6. 交互演示：编译期如何选定最优 <code>print</code> 路径</h2>
<p>自由增删并重排下方实参序列，观测 CDP 如何将固定上界的 <code>reserve_printable</code> 参数折叠进单次缓冲剩余空间检查（详参 <a href="#/print-dispatch">最优 print 派发策略</a>）：</p>
<div class="fio-widget" data-widget="print-dispatch" data-config='{"args":["str_lit","int","mnp_hex","reserve_custom"],"device":"obuf","free":32}'></div>

<h2 id="entry-api">7. CDP 核心入口签名与参数契约</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 核心入口函数：
// fast_io::io::print(dev, args...) -> void | task<void>
// fast_io::io::pprint(pos_dev, pos /* or off, sdir */, args...) -> intfpos_t | task<intfpos_t>
// fast_io::io::rprint(reg_dev, pos /* or off, sdir */, args...) -> std::size_t | task<std::size_t>
// fast_io::io::to<T>(args...) -> T
</script>
<div class="api-body">
  <p>所有入口都会先归一化指示器，再对值参数依次应用 <code>io_print_alias</code> / <code>io_print_forward</code>（<a class="src" data-src="include/fast_io_core_impl/alias.h" data-line="742">alias.h</a>），最后按概念满足优先级静态挑选发射策略。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>dev</td><td><code>OutDev&amp;&amp;</code>（<code>stream_output_device</code> / <code>positioned_*</code> / <code>region_*</code>）</td><td>来自设备域 D 的目标端点，可自由套用 <code>mnp::async</code> / <code>mnp::parallel*</code> / <code>mnp::tx::*</code>。</td><td>值域构造函数 <code>io::to&lt;T&gt;</code> 无需设备参数。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> 或 <code>(Off, Anchor)</code></td><td>起始坐标（支持整数、<code>mnp::fpos</code>、<code>beg</code>/<code>cur</code>/<code>end</code>；<code>R</code> 仅支持 <code>beg</code>/<code>end</code>）；解析后无效坐标直接抛错。</td><td>有状态流 <code>io::print</code> 不接收此参数。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code>（满足值域 V 可打印概念）</td><td>字面量、标量、<code>mnp::*</code> 视图或实现 <code>reserve_printable</code> / <code>scatter_printable</code> / <code>printable</code> 的用户类型。</td><td>空包不输出字符（<code>println</code> 仅输出换行）。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>流写返回 <code>void</code>；<code>pprint</code> / <code>rprint</code> 返回写入后新偏移量；<code>io::to&lt;T&gt;</code> 返回构造值 <code>T</code>；带 <code>mnp::async</code> 时统一提升为 <code>task&lt;R&gt;</code>。</div>
  <div class="throws"><strong>异常说明：</strong>底层系统调用错误、位置负数或区域溢出均统一抛出 <code>fast_io::error</code>；<code>io::to</code> 扩容失败抛分配异常。</div>
</div>
</div>

<h2 id="compiled-example">8. 已编译运行验证的双域贯通示例</h2>
<p>同一个位于值域 <code>V</code> 的自定义类型 <code>demo::vec2i</code>，无需任何改动即可同时注入 <code>fast_io::concat_std</code>（值域目标返回）、Region <code>io::rprint</code> 与 Positioned <code>io::pprint</code>，并由 <code>static_assert</code> 静态证明。其中 <code>io::to&lt;int&gt;(mnp::dec(-42))</code> 展示了 <code>to&lt;T&gt;</code>“先格式化、再<em>扫描</em>成目标类型 <code>T</code>”的机制（因为 <code>io::to&lt;std::string&gt;</code> 会在首个空白处停扫，拼接含空格完整字符串请使用 <code>concat_std</code> / <code>concat_fast_io</code>，详见 <a href="#/to-concat">to 与 concat</a>）：</p>
<script type="text/x-code" data-lang="cpp" data-title="同一 V 域自定义类型贯通 V->T、R 与 P 三种终点 (C++26)">
#include <concepts>
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace demo
{
struct vec2i
{
    int x{};
    int y{};
};

template <std::integral CharT>
inline constexpr std::size_t print_reserve_size(fast_io::io_reserve_type_t<CharT, vec2i>) noexcept
{
    return 4 + 2 * fast_io::print_reserve_size(fast_io::io_reserve_type<CharT, int>);
}

template <std::integral CharT>
inline constexpr CharT *print_reserve_define(fast_io::io_reserve_type_t<CharT, vec2i>,
                                             CharT *p, vec2i v) noexcept
{
    *p++ = '[';
    p = fast_io::print_reserve_define(fast_io::io_reserve_type<CharT, int>, p, v.x);
    *p++ = ':';
    p = fast_io::print_reserve_define(fast_io::io_reserve_type<CharT, int>, p, v.y);
    *p++ = ']';
    return p;
}

using sv_forwarded_t = decltype(fast_io::io_print_forward<char>(
    fast_io::io_print_alias(std::declval<std::string_view>())));

static_assert(fast_io::reserve_printable<char, vec2i>);
static_assert(fast_io::reserve_printable<char, std::uint_least32_t>);
static_assert(fast_io::scatter_printable<char, sv_forwarded_t>);
static_assert(fast_io::stream_output_device<fast_io::obuf_file>);
static_assert(fast_io::positioned_byte_output_device<fast_io::native_file>);
static_assert(fast_io::region_byte_output_device<fast_io::oregion_view>);
} // namespace demo

int main()
{
    namespace io = fast_io::io;
    namespace mnp = fast_io::mnp;

    demo::vec2i pos{3, -9};
    std::uint_least32_t tag{0xCAFEu};

    auto str_out = fast_io::concat_std("V=", pos, " hex=", mnp::hex0x(tag));
    auto parsed = io::to<int>(mnp::dec(-42));

    alignas(16) char reg_buf[48]{};
    fast_io::oregion_view reg{reg_buf, sizeof(reg_buf)};
    auto reg_end = io::rprint(reg, 0u, "R=", pos, " hex=", mnp::hex0x(tag));

    fast_io::native_file pf{fast_io::io_temp};
    auto p_end = io::pprint(pf, 0, "P=", pos, " hex=", mnp::hex0x(tag));

    io::println("str_out=", str_out, " parsed=", parsed, " reg_end=", reg_end, " p_end=", p_end);
}
</script>
<script type="text/x-code" data-lang="sh" data-title="实测输出 (g++ 15.2 -std=c++26 -O2)">
str_out=V=[3:-9] hex=0xcafe parsed=-42 reg_end=19 p_end=19
</script>
`
});
