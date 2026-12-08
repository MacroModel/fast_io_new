FIO.page('zh-CN', 'concept-tree', {
  title: '概念树与判定谓词',
  lead: '交互式探索 fast_io 在值域 (V) 与设备域 (D = S, P, R) 中的完整概念精化层级，并结合 C++26 编译器实测矩阵验证各类对象与设备所满足的概念谓词。',
  badges: [
    { kind: 'info', text: 'C++20 概念格体系' },
    { kind: 'ok', text: '36×36 编译器实测矩阵' }
  ],
  html: String.raw`
<div class="callout note"><strong>只想在业务代码里调用 <code>io::print</code> / <code>io::scan</code>？</strong>你完全不需要先学这套概念格。请直接阅读用户指南（<a href="#/quickstart">快速开始</a>、<a href="#/tut-output">基础输出</a>、<a href="#/tut-files">文件操作</a>）；本页是面向库维护者与高级扩展作者的类型分类参考。</div>

<p><strong>为什么同样写一句 <code>fast_io::io::println(dev, 42)</code>，面对不同设备会走完全不同的零开销路线？</strong>先看下面两行最常见的调用：</p>
<script type="text/x-code" data-lang="cpp">
fast_io::obuf_file buffered("a.txt");
fast_io::native_file raw("b.txt");
fast_io::io::println(buffered, 42); // 命中放区直写路径：零系统调用
fast_io::io::println(raw, 42);      // 无用户态缓冲区：栈上格式化后一次 write 系统调用
</script>
<p><code>fast_io</code> 并不靠继承或虚函数判断走哪条路，而是利用 C++20 概念（如 <code>buffered_stream_output_device</code> 与 <code>reserve_printable</code>）在编译期完成静态归类，只实例化最快的分支。</p>

<h2 id="architecture-spec">1. <code>fast_io_concept.h</code>（§1–§9）的分层设计</h2>
<p>与标准库基于虚函数和多重继承（<code>std::ios_base</code> &rarr; <code>std::basic_istream</code>）的封闭体系不同，<code>fast_io</code> 在 <a class="src" data-src="include/fast_io_concept.h" data-line="1">fast_io_concept.h</a>（§1–§9）中构建了两个完全正交的概念域：值表示域（<code>V</code>）与设备访问域（<code>D</code>），二者通过定制点对象（CPO）在编译期完成零开销耦合。</p>

<h3 id="v-vs-d">1.1 值域（<code>V</code>）与设备域（<code>D</code>）</h3>
<ul>
  <li><strong>值域（<code>V</code>）</strong>：刻画标量、字符串、操纵器与用户自定义类型如何序列化（<code>reserve_printable</code>、<code>dynamic_reserve_printable</code>、<code>precise_reserve_printable</code>、<code>scatter_printable</code>、<code>context_printable</code>、<code>printable</code>）、解析扫描（<code>contiguous_scannable</code>、<code>context_scannable</code>、<code>terminal_scannable</code>）或充当类字符串容器（<code>strlike</code>）。</li>
  <li><strong>设备域（<code>D</code>）</strong>：按照句柄/观察器访问语义（<code>stream_output_device</code>、<code>positioned_output_device</code>、<code>region_output_device</code>）、放区/缓冲区暴露能力（<code>buffered_stream_output_device</code>、<code>has_obuffer_basic_operations</code>）、互斥锁协议（<code>has_output_or_io_stream_mutex_ref_define</code>）以及正交指示器扩展（<code>async</code>、<code>parallel</code>、<code>tx</code>）划分设备能力。</li>
</ul>

<h3 id="spr-families">1.2 三大访问语义家族：流式（<code>S</code>）、定位（<code>P</code>）与区域（<code>R</code>）</h3>
<p>依据 <a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="160">region_io.h:160–720</a> 的形式化约束，设备语义清晰地划分为以下三族：</p>
<table>
  <thead><tr><th>枢纽</th><th>访问模型</th><th>游标状态</th><th>代表概念</th><th>实测满足类型示例</th></tr></thead>
  <tbody>
    <tr><td><code>hub:S</code></td><td>流式（<code>S</code>）</td><td>有状态顺序流或放区指针 <code>[curr, end)</code></td><td><code>io::stream_input_device</code>、<code>io::stream_output_device</code>、<code>io::buffered_stream_output_device</code></td><td><code>native_file</code>、<code>obuf_file</code>、<code>c_file_unlocked</code>、<code>obuffer_view</code></td></tr>
    <tr><td><code>hub:P</code></td><td>定位（<code>P</code>）</td><td>无流游标，每次调用显式指定文件字节偏移（<code>pread</code>/<code>pwrite</code>）</td><td><code>io::positioned_input_device</code>、<code>io::positioned_output_device</code>、<code>io::vectored_positioned_output_device</code></td><td><code>native_file</code>、<code>posix_file</code>、<code>c_file</code>、<code>c_file_unlocked</code></td></tr>
    <tr><td><code>hub:R</code></td><td>区域（<code>R</code>）</td><td>无状态有界内存区间，由调用方传入元素偏移量</td><td><code>io::region_size_measurable</code>、<code>io::contiguous_output_region</code>、<code>io::sliceable_output_region</code></td><td><code>oregion_view</code>、<code>iregion_view</code>、<code>ioregion_view</code></td></tr>
  </tbody>
</table>

<h2 id="value-concepts">2. 值序列化与解析谓词</h2>
<p><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="511">operation.h</a> 中的值概念隐含着一套明确的代价模型：分派器总是优先选择缓冲区确定性最高、拷贝次数最少的能力。需要注意的是，<code>double</code> 与字符串字面量 <code>"hello"</code> 首先满足 <code>alias_printable</code>，经 <code>io_print_alias</code> 衰变后再满足 <code>reserve_printable</code>。</p>

<h3 id="api-reserve-printable"><code>reserve_printable</code> 与 <code>dynamic_reserve_printable</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename char_type, typename T>
concept reserve_printable = std::integral<char_type> && requires(T t, char_type *ptr) {
    { print_reserve_size(io_reserve_type<char_type, std::remove_cvref_t<T>>) } -> std::same_as<std::size_t>;
    typename std::integral_constant<std::size_t, print_reserve_size(io_reserve_type<char_type, std::remove_cvref_t<T>>)>;
    { print_reserve_define(io_reserve_type<char_type, std::remove_cvref_t<T>>, ptr, t) } -> std::same_as<char_type *>;
};
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io</code>。源码：<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="511">operation.h:511</a>（<code>reserve_printable</code>）与 <a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="552">L552</a>（<code>dynamic_reserve_printable</code>）。</p>
  <table class="params">
    <thead><tr><th>参数 / CPO</th><th>签名 / 约束</th><th>契约语义</th><th>实测代表类型</th></tr></thead>
    <tbody>
      <tr><td>char_type</td><td><code>std::integral&lt;char_type&gt;</code></td><td>目标字符码元类型（<code>char</code>、<code>char8_t</code>、<code>wchar_t</code>、<code>char16_t</code>、<code>char32_t</code>）。</td><td>默认窄流使用 <code>char</code>。</td></tr>
      <tr><td>T</td><td>值或操纵器类型</td><td>上界必须非零且小于 <code>PTRDIFF_MAX</code>；<code>reserve_printable</code> 要求常量表达式上界，<code>dynamic_reserve_printable</code> 允许依对象状态在运行期测算。</td><td><code>int</code>（11B）、<code>mnp::hex</code>（9B）、<code>fast_io::string</code>（动态）。</td></tr>
      <tr><td>print_reserve_define</td><td><code>(tag, char_type* iter, T) -&gt; char_type*</code></td><td>从 <code>iter</code> 起写入字符且不得越过所报上界，返回写入末尾指针。</td><td>使 <code>obuf_file</code> 得以直接零开销原地格式化。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>概念判定结果：</strong>当常量表达式证明（<code>integral_constant</code>）与尾指针契约成立时求值为 <code>true</code>。</div>
  <div class="throws"><strong>约束特性：</strong>若 <code>print_reserve_size</code> 非常量表达式或返回 <code>0</code>，概念会安静地退回 <code>false</code>，绝不触发硬编译错误。</div>
</div>
</div>

<h3 id="api-scatter-printable"><code>scatter_printable</code> 与 <code>precise_reserve_printable</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename char_type, typename T>
concept scatter_printable = scatter_printable_for<char_type, T &&>;

template <typename char_type, typename T>
concept precise_reserve_printable =
    std::integral<char_type> && (reserve_printable<char_type, T> || dynamic_reserve_printable<char_type, T>) &&
    requires(T t, char_type *ptr, std::size_t n) {
        { print_reserve_precise_size(io_reserve_type<char_type, std::remove_cvref_t<T>>, t) } -> std::same_as<std::size_t>;
        print_reserve_precise_define(io_reserve_type<char_type, std::remove_cvref_t<T>>, ptr, n, t);
    };
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io</code>。源码：<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="2278">operation.h:2278</a>（<code>scatter_printable</code>）与 <a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="1597">L1597</a>（<code>precise_reserve_printable</code>）。</p>
  <table class="params">
    <thead><tr><th>概念</th><th>核心 CPO</th><th>内存 / 生命周期保证</th><th>相关精化概念</th></tr></thead>
    <tbody>
      <tr><td><code>scatter_printable</code></td><td><code>print_scatter_define</code></td><td>直接返回指向既有只读或借用内存的 <code>basic_io_scatter_t&lt;char_type&gt;{base, len}</code>，零字符拷贝。</td><td><code>borrowed_scatter_source</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="2292">L2292</a>）保证切片在复合参数计划期间持续有效。</td></tr>
      <tr><td><code>precise_reserve_printable</code></td><td><code>print_reserve_precise_size</code></td><td>提前给出精确输出字符数，使 <code>concat</code> / <code>io::to&lt;std::string&gt;</code> 能够一次分配到位，零冗余容量。</td><td><code>static_precise_reserve_printable</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="1738">L1738</a>）进一步要求精确长度本身也是编译期常量。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>概念判定结果：</strong>启用免拷贝 <code>writev</code> 分散合并与单次精确 <code>concat</code> 内存分配。</div>
  <div class="throws"><strong>生命周期提示：</strong>未标注 <code>borrowed_scatter_source</code> 的 <code>scatter_printable</code> 对象在打印阶段必须立即消耗，不得跨越相邻参数保留指针。</div>
</div>
</div>

<h2 id="device-concepts">3. 设备访问谓词与精化图谱</h2>
<p>对比上方实测矩阵可以看到若干关键区分：句柄类型与衰变后的观察器往往满足不同粒度的能力概念：</p>
<ul>
  <li><strong>放区操作谓词</strong>：<code>fast_io::obuf_file</code> 对外满足 <code>io::stream_output_device</code> 与 <code>io::positioned_output_device</code>，而经由 <code>operations::output_stream_ref(obuf)</code> 获得的 <code>obuf_file_ref</code> 与 <code>c_file_unlocked</code> 才直接满足 <code>has_obuffer_basic_operations</code>（从而直入放区快路径）。</li>
  <li><strong>互斥锁协议</strong>：<code>fast_io::c_file</code> 封装了 stdio 锁协议并满足 <code>has_output_or_io_stream_mutex_ref_define</code>，使单次 <code>io::print(c_stdout(), a, b, c)</code> 只加锁一次。</li>
  <li><strong>连续区域隔离</strong>：<code>oregion_view</code> 满足 <code>region_size_measurable</code>、<code>region_output_device</code>、<code>contiguous_output_region</code> 与 <code>sliceable_output_region</code>，并在编译期拒绝 <code>contiguous_input_region</code>。</li>
</ul>

<h3 id="api-device-predicates"><code>io::stream_output_device</code>、<code>io::positioned_output_device</code> 与 <code>io::contiguous_output_region</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
namespace fast_io::io {
  template <typename T> concept stream_output_device = ...;
  template <typename T> concept positioned_output_device = ...;
  template <typename R> concept contiguous_output_region = region_size_measurable<R> && ...;
}
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::io</code>。源码：<a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="250">region_io.h</a>。</p>
  <table class="params">
    <thead><tr><th>概念</th><th>模板参数</th><th>核心操作要求</th><th>反例对照</th></tr></thead>
    <tbody>
      <tr><td><code>stream_output_device</code></td><td><code>T</code></td><td>可通过 <code>output_stream_ref</code> 衰变为支持顺序写出 CPO 的流观察器。</td><td><code>ibuf_file</code>、<code>oregion_view</code> 为 <code>false</code>。</td></tr>
      <tr><td><code>positioned_output_device</code></td><td><code>T</code></td><td>支持无状态随机字节偏移写入（<code>pwrite_some_bytes</code> / <code>pwrite_all_bytes</code>）。</td><td><code>obuffer_view</code> 为 <code>false</code>（仅流式缓冲）。</td></tr>
      <tr><td><code>contiguous_output_region</code></td><td><code>R</code></td><td>精化自 <code>region_size_measurable&lt;R&gt;</code>，提供可写连续基址指针与元素上界。</td><td>只读的 <code>iregion_view</code> 为 <code>false</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>概念判定结果：</strong>在重载解析期精确隔离 <code>io::print</code> (<code>S</code>)、<code>io::pprint</code> (<code>P</code>) 与 <code>io::rprint</code> (<code>R</code>)。</div>
  <div class="throws"><strong>约束行为：</strong>设备模型不匹配时在概念包容检查阶段即报错，避免深入模板内部产生晦涩诊断信息。</div>
</div>
</div>

<h2 id="interactive">4. 交互式概念树与实测满足矩阵</h2>
<p>了解上述值域 <code>V</code> 与设备域 <code>D = S, P, R</code> 的划分逻辑后，即可在下方交互浏览器中展开从 <a class="src" data-src="include/fast_io_concept.h" data-line="1">fast_io_concept.h</a>、<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="1">operation.h</a> 与 <a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="160">region_io.h</a> 提取的 955 个概念节点，切换根枢纽（<code>hub:V</code>、<code>hub:S</code>、<code>hub:P</code>、<code>hub:R</code> 与 <code>layer:tx</code>、<code>layer:async</code> 等扩展层），并在右侧<strong>满足该概念的类型</strong>标签页查阅 <code>g++ -std=c++26</code> 实测 36&times;36 矩阵：</p>

<div class="fio-widget" data-widget="concept-tree" data-config='{"root":"hub:S","expandDepth":2,"publicOnly":true}'></div>

<h2 id="compiled-asserts">5. 实测 C++26 <code>static_assert</code> 概念验证</h2>
<p>下方独立程序对 <code>V</code>、<code>S</code>、<code>P</code>、<code>R</code> 四大枢纽的代表概念执行编译期 <code>static_assert</code> 校验，已通过 <code>g++ -std=c++26 -O2 -I include -pthread</code> 编译运行：</p>

<script type="text/x-code" data-lang="cpp">
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_dsal/string.h>

// V-domain (Value print/scan/string concepts)
static_assert(fast_io::reserve_printable<char, int>);
static_assert(fast_io::dynamic_reserve_printable<char, fast_io::string>);
static_assert(fast_io::precise_reserve_printable<char, decltype(fast_io::mnp::hex(0u))>);
static_assert(fast_io::scatter_printable<char, fast_io::basic_io_scatter_t<char>>);
static_assert(fast_io::borrowed_scatter_source<char, std::string_view>);
static_assert(fast_io::strlike<char, std::string>);

// S-domain (Stream & Buffered Stream devices)
static_assert(fast_io::io::stream_output_device<fast_io::native_file>);
static_assert(fast_io::io::stream_output_device<fast_io::obuf_file>);
static_assert(fast_io::io::buffered_stream_output_device<fast_io::c_file_unlocked>);
static_assert(!fast_io::io::buffered_stream_output_device<fast_io::native_file>);

// P-domain (Positioned devices)
static_assert(fast_io::io::positioned_output_device<fast_io::native_file>);
static_assert(fast_io::io::positioned_io_device<fast_io::posix_file>);
static_assert(!fast_io::io::positioned_output_device<fast_io::obuffer_view>);

// R-domain (Region views)
static_assert(fast_io::io::region_size_measurable<fast_io::oregion_view>);
static_assert(fast_io::io::contiguous_output_region<fast_io::oregion_view>);
static_assert(fast_io::io::region_io_device<fast_io::ioregion_view>);
static_assert(!fast_io::io::contiguous_input_region<fast_io::oregion_view>);

int main() {
  fast_io::io::println(
      "static_assert ok: reserve(int)=", fast_io::reserve_printable<char, int>,
      " buffered(c_unlocked)=", fast_io::io::buffered_stream_output_device<fast_io::c_file_unlocked>,
      " region(oregion)=", fast_io::io::contiguous_output_region<fast_io::oregion_view>);
  return 0;
}
</script>

<script type="text/x-code" data-lang="text">
static_assert ok: reserve(int)=1 buffered(c_unlocked)=1 region(oregion)=1
</script>

<p>下一步：在 <a href="#/print-dispatch">CPO 如何选择最优 print</a> 中追踪分派决策，或分别阅读 <a href="#/stream">流式语义</a>、<a href="#/positioned">定位语义</a> 与 <a href="#/region">区域语义</a>。</p>
`
});
