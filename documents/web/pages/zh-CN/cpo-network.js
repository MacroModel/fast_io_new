FIO.page('zh-CN', 'cpo-network', {
  title: '概念 CPO 网络与指针收敛',
  lead: '深入解析 fast_io 如何将 959 个概念与 524 个 ADL 定制点（CPO）编织为单一依赖网络，以及“往指针靠拢的模板”如何将高层包装器与 6 层文件设备逐级衰减为裸 char* / std::byte* 指针与单次 OS 系统调用。',
  badges: [
    { kind: 'info', text: '1504 节点 · 2313 条边' },
    { kind: 'ok', text: '往指针靠拢' }
  ],
  html: String.raw`
<div class="callout note"><strong>只想直接使用文件与缓冲输出？</strong>请先查阅用户指南（<a href="#/quickstart">快速开始</a>、<a href="#/tut-output">基础输出</a>、<a href="#/buffers">缓冲与零拷贝视图</a>）。本页面向库贡献者，解析底层 CPO 网络及模板收敛原理。</div>

<p><strong>问题所在：</strong>将缓冲层 <code>obuf_file</code>、观察者视图或六层文件句柄逐层叠加时，为何运行时不会产生任何虚表跳转开销？来看用户日常写下的两行代码：</p>
<script type="text/x-code" data-lang="cpp">
fast_io::obuf_file out("x.log");
fast_io::io::println(out, "n=", 42);
</script>
<p>编译器会顺着 ADL 定制网络一路向下剥离外层包装，直接在热路径中折叠为对 <code>[curr, end)</code> 裸指针的递增写入（或单次 OS 系统调用）。</p>

<h2 id="cpo-graph">1. 概念与 CPO 网络架构</h2>
<p>在 <code>fast_io</code> 中，高层操作（<code>print</code>、<code>scan</code>、<code>transmit</code>、<code>to</code>）不依赖虚函数表或单一 trait 类特化进行分派。所有能力均表达为 C++20 <code>concept</code>，其 <code>requires</code> 子句通过参数依赖查找（ADL）探测自由函数定制点（CPO）。脚本 <a class="src" data-src="documents/web/tools/gen-concepts.mjs" data-line="1">gen-concepts.mjs</a> 扫描全库头文件后，提取出 <strong>1504 个节点</strong>（来自 961 处定义的 959 个独立概念：570 个公开、389 个内部 <code>details</code>；524 个 CPO；17 个域/分层中心 Hub；4 个核心操作）及 <strong>2313 条有向边</strong>。</p>

<h3 id="cpo-kinds">1.1 CPO 种类（<code>ck</code>）与网络边类型</h3>
<p>每个 CPO 节点均带有从头文件统计的种类标记 <code>ck</code> 与定义点数量 <code>nd</code>：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>CPO 种类（<code>ck</code>）</th><th>命名与查找规则</th><th>在概念网络中的角色</th><th>代表符号</th></tr></thead>
  <tbody>
    <tr>
      <td><code>define</code></td>
      <td><code>*_define</code> 后缀，非限定 ADL</td>
      <td>面向设备与类型作者的核心扩展钩子，直接出现在概念 <code>requires</code> 约束中</td>
      <td><code>output_stream_ref_define</code>、<code>print_reserve_define</code>、<code>write_some_bytes_overflow_define</code></td>
    </tr>
    <tr>
      <td><code>adl</code></td>
      <td>非限定且非 <code>_define</code> 后缀的 ADL 函数</td>
      <td>缓冲区指针访问原语、大小查询及语义标记</td>
      <td><code>obuffer_begin</code>、<code>obuffer_curr</code>、<code>obuffer_end</code>、<code>obuffer_set_curr</code>、<code>print_reserve_size</code></td>
    </tr>
    <tr>
      <td><code>function</code></td>
      <td>带命名空间限定的桥接函数</td>
      <td><code>fast_io::operations</code> 中的归一化操作桥梁</td>
      <td><code>output_stream_ref</code>、<code>io_scan_alias</code></td>
    </tr>
  </tbody>
</table>
</div>
<p>全部 2313 条边分为五种语义关系：<code>refines</code>（390 条顶层合取精化）、<code>uses</code>（853 条内部概念引用）、<code>requires_cpo</code>（679 条概念对 CPO 依赖）、<code>op_domain</code>（47 条域/操作绑定）以及 <code>layer</code>（344 条分层根节点连线）。更多相关内容可参阅 <a href="#/concept-tree">概念树与判定谓词</a> 与 <a href="#/custom-types">让对象满足概念</a>。</p>

<h2 id="pointer-convergence">2. 往指针靠拢的模板（Pointer Convergence）</h2>
<p><code>fast_io</code> 零开销性能的核心原则是<strong>“往指针靠拢的模板”</strong>：无论上层句柄与待格式化对象如何包装嵌套，模板分派都会在编译期通过两级归一化剥离所有抽象外壳，使热路径只操纵裸指针（<code>char_type*</code> 或 <code>::std::byte const*</code>）：</p>
<ol class="steps">
  <li><strong>边界投影（<code>output_stream_ref</code>）：</strong>在公共入口 <a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="26789">print_freestanding.h:26789</a>，<code>basic_output_operation_guard</code> 仅调用一次 <a class="src" data-src="include/fast_io_core_impl/operations/refs/base.h" data-line="432">operations::output_stream_ref</a>。文件所有者或缓冲流经 <code>output_stream_ref_define</code> / <code>io_stream_ref_define</code> 衰减为轻量观察者或 <code>basic_io_buffer_ref</code>（<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/io_buffer_ref.h" data-line="112">io_buffer_ref.h:112</a>）。</li>
  <li><strong>指针三元组缓冲区（<code>has_obuffer_basic_operations</code>）：</strong>在 <a class="src" data-src="include/fast_io_core_impl/operations/refs/output_stream.h" data-line="47">operations/refs/output_stream.h:47</a> 中，缓冲流暴露四个直接返回裸指针的内联 CPO：<code>obuffer_begin</code>、<code>obuffer_curr</code>、<code>obuffer_end</code> 与 <code>obuffer_set_curr</code>。</li>
  <li><strong>快路径指针写入与冷路径溢出：</strong>当剩余容量 <code>end - curr</code> 足够容纳预留长度时，<code>print_reserve_define</code> 直接向 <code>curr</code> 写入并用 <code>obuffer_set_curr</code> 提交新指针，全程零系统调用（<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="4543">print_freestanding.h:4543</a>）；仅当溢出时才进入 <a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/output.h" data-line="222">write_all_overflow_define</a> 与 <a class="src" data-src="include/fast_io_core_impl/operations/writeimpl/basis.h" data-line="513">write_all_bytes_cold_impl</a>。</li>
  <li><strong>最底层字节指针系统调用叶子：</strong>所有字符区间重解释为 <code>::std::byte const* [first, last)</code>，最终收敛到 <code>write_some_bytes_overflow_define</code> 触发单次 OS 系统调用（<a class="src" data-src="include/fast_io_hosted/platforms/posix/common.h" data-line="31">posix/common.h:31</a>）。</li>
</ol>

<script type="text/x-code" data-lang="cpp" data-title="往指针靠拢的快路径与冷路径溢出模板">
// 1. 热路径：直接向裸指针格式化 (print_freestanding.h:4543-4582)
char_type *bcurr{obuffer_curr(outstm)};
char_type *bend{obuffer_end(outstm)};
bool fits{size <= print_obuffer_remaining_size<char_type, output>(bcurr, bend)};
if (fits) [[likely]]
{
    bcurr = print_reserve_define(io_reserve_type<char_type, value_type>, bcurr, t);
    obuffer_set_curr(outstm, bcurr); // 零系统调用；仅更新指针寄存器
}

// 2. 冷路径溢出：退化为字节指针区间循环写入 (writeimpl/basis.h:526-547)
while ((first = write_some_bytes_overflow_define(outsm, first, last)) != last) { ... }
</script>

<h3 id="six-file-layers">2.1 六层文件设备模型与向下 <code>static_cast</code></h3>
<p><code>fast_io</code> 将所有宿主文件抽象严格划分为自顶向下的六层：<code>filebuf_file</code> &rarr; <code>c_file</code> &rarr; <code>posix_file</code> &rarr; <code>win32_file</code> &rarr; <code>nt_file</code> &rarr; <code>wine_file</code>（详见 <a href="#/device-layers">六层文件模型</a>）。所有权从底层向上层移动构造，而任意上层都可通过显式 <code>static_cast</code> 向下转换为更底层的 <code>*_io_observer</code>（<a class="src" data-src="include/fast_io_legacy_impl/filebuf/streambuf_io_observer.h" data-line="39">streambuf_io_observer.h:39</a>、<a class="src" data-src="include/fast_io_legacy_impl/c/impl.h" data-line="633">c/impl.h:633</a>、<a class="src" data-src="include/fast_io_hosted/platforms/posix.h" data-line="501">posix.h:501</a>、<a class="src" data-src="include/fast_io_hosted/platforms/win32.h" data-line="590">win32.h:590</a>、<a class="src" data-src="include/fast_io_hosted/platforms/nt.h" data-line="678">nt.h:678</a>、<a class="src" data-src="include/fast_io_hosted/platforms/wine/wine.h" data-line="15">wine.h:15</a>）。</p>

<h3 id="fast-vs-overflow">2.2 交互式指针收敛动画追踪</h3>
<p>在下方动画控件中切换五种真实场景——<code>obuf_file</code>、无缓冲 <code>native_file</code>、零系统调用 <code>oregion_view</code>、<code>c_file</code>（<a class="src" data-src="include/fast_io_legacy_impl/c/glibc.h" data-line="33">glibc.h:33</a> 的 <code>FILE*</code> 指针黑客）与 <code>io::to&lt;std::string&gt;</code>，并实时调整载荷长度或缓冲剩余空间，观察快路径与溢出路径的分支切换：</p>
<div class="fio-widget" data-widget="decay-flow" data-config='{"scenario":"obuf","bufferFree":16}'></div>

<h2 id="full-explorer">3. 交互式全量概念-CPO 网络浏览器</h2>
<p>下方画布利用确定性 Barnes-Hut 四叉树力导向算法在 Canvas2D 中实时渲染<strong>全部 1504 个节点与 2313 条边</strong>。你可以按概念层、节点类型（<code>hub &gt; op &gt; concept &gt; cpo</code>）、公开/details 可见性（内部 <code>details</code> 节点以半透明淡化显示）以及边类型进行过滤；点击任意节点即可高亮其 k-hop 邻域并在右侧检视模板参数、<code>requires</code> 约束、源码链接与可点击邻接列表。</p>
<div class="fio-widget" data-widget="concept-network" data-config='{"height":580}'></div>

<h2 id="print-neighborhood">4. <code>op:print</code> 的 2-Hop 聚焦邻域</h2>
<p>下图将同一张完整网络预聚焦到 <code>op:print</code>（<code>hops: 2</code>），直观展示值域概念族（<code>printable</code>、<code>reserve_printable</code>、<code>dynamic_reserve_printable</code>、<code>precise_reserve_printable</code>、<code>scatter_printable</code>、<code>context_printable</code>）如何通过 <code>op_domain</code> 与 SRP 输出设备概念（<code>stream_output_device</code>、<code>positioned_output_device</code>、<code>region_output_device</code>）及其底层 CPO 相连：</p>
<div class="fio-widget" data-widget="concept-network" data-config='{"focus":"print","hops":2,"height":440}'></div>

<h2 id="cpo-reference">5. 核心 CPO 与 <code>*_define</code> 完整参考</h2>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T>
    requires(::fast_io::operations::defines::has_output_or_io_stream_ref_define<T>)
inline constexpr decltype(auto) output_stream_ref(T &&t);
// ADL 定制钩子：output_stream_ref_define(T &&t) 或 io_stream_ref_define(T &&t)
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::operations</code>。源码：<a class="src" data-src="include/fast_io_core_impl/operations/refs/base.h" data-line="432">base.h:432</a>。在公共边界一次性将任意输出句柄归一化为底层观察者。</p>
  <table class="params">
    <thead><tr><th>参数 / 钩子</th><th>类型 / 概念</th><th>语义与契约</th><th>备注</th></tr></thead>
    <tbody>
      <tr><td>t</td><td><code>T&amp;&amp;</code>（<code>has_output_or_io_stream_ref_define</code>）</td><td>待投影为归一化输出观察者的流所有者、包装器或观察者句柄。</td><td>返回类型必须声明 <code>output_char_type</code>。</td></tr>
      <tr><td>output_stream_ref_define</td><td>ADL CPO（<code>ck=define</code>）</td><td>返回非 cv 可变左值观察者（直接借用）或纯右值代理（边界物化一次）。</td><td>需满足 <code>storable_output_stream_ref_result</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>归一化观察者的左值引用（借用语义）或按值物化的代理对象。</div>
  <div class="throws"><strong>异常：</strong>条件 <code>noexcept(output_stream_ref_nothrow&lt;T&gt;)</code>；仅当底层 ADL 钩子或代理移动构造抛出时传播异常。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
char_type *obuffer_begin(T out) noexcept;
char_type *obuffer_curr(T out) noexcept;
char_type *obuffer_end(T out) noexcept;
void obuffer_set_curr(T out, char_type *ptr) noexcept;
</script>
<div class="api-body">
  <p>对应概念：<code>fast_io::operations::decay::defines::has_obuffer_basic_operations</code>（<a class="src" data-src="include/fast_io_core_impl/operations/refs/output_stream.h" data-line="47">output_stream.h:47</a>）。由 <code>basic_io_buffer_ref</code>（<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/output.h" data-line="274">output.h:274</a>）、<code>c_io_observer_unlocked</code>（<a class="src" data-src="include/fast_io_legacy_impl/c/glibc.h" data-line="33">glibc.h:33</a>）及 <code>io_strlike_reference_wrapper</code>（<a class="src" data-src="include/fast_io_core_impl/operations/strlike_reference_wrapper.h" data-line="186">strlike_reference_wrapper.h:186</a>）实现。</p>
  <table class="params">
    <thead><tr><th>参数 / CPO</th><th>类型</th><th>语义与不变式</th><th>默认 / 说明</th></tr></thead>
    <tbody>
      <tr><td>out</td><td>归一化观察者 <code>T</code></td><td>暴露连续输出区 <code>[begin, end)</code> 与写游标 <code>curr</code> 的缓冲观察者。</td><td>必须满足 <code>begin &lt;= curr &lt;= end</code>。</td></tr>
      <tr><td>ptr</td><td><code>output_char_type*</code></td><td>直接内存写入后通过 <code>obuffer_set_curr(out, ptr)</code> 提交的新游标指针。</td><td>仅执行指针赋值，绝不触发 I/O。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>begin/curr/end</code> 返回精确的 <code>output_char_type*</code> 指针；<code>obuffer_set_curr</code> 返回 <code>void</code>。</div>
  <div class="throws"><strong>异常：</strong>所有内置缓冲适配器与字符串适配器均为 <code>noexcept</code>。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
void write_all_overflow_define(T out, char_type const *first, char_type const *last);
std::byte const *write_some_bytes_overflow_define(T out, std::byte const *first, std::byte const *last);
</script>
<div class="api-body">
  <p>源码：<a class="src" data-src="include/fast_io_core_impl/operations/refs/output_stream.h" data-line="103">output_stream.h:103-110</a>、<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/output.h" data-line="222">io_buffer/output.h:222</a> 与 <a class="src" data-src="include/fast_io_hosted/platforms/posix/common.h" data-line="98">posix/common.h:98</a>。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型</th><th>语义与有效范围</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td>out</td><td>归一化观察者 <code>T</code></td><td>缓冲流句柄（对应 <code>write_all_overflow_define</code>）或 OS 描述符观察者（对应 <code>write_some_bytes_overflow_define</code>）。</td><td>仅在快路径空间不足或无缓冲直写时进入。</td></tr>
      <tr><td>first, last</td><td><code>char_type const*</code> / <code>std::byte const*</code></td><td>待冲刷并写入的半开连续区间 <code>[first, last)</code>。</td><td>当 <code>first == last</code> 时不产生写入。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>write_all_overflow_define</code> 返回 <code>void</code>；<code>write_some_bytes_overflow_define</code> 返回已写入字节末尾之后的 <code>std::byte const*</code>。</div>
  <div class="throws"><strong>Throws：</strong>底层写入失败时抛出平台异常（如 <code>fast_io::posix_error</code> / <code>win32_error</code>）。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type>
constexpr std::size_t print_reserve_size(io_reserve_type_t<char_type, T>) noexcept;

template <std::integral char_type>
constexpr char_type *print_reserve_define(io_reserve_type_t<char_type, T>, char_type *iter, T val);
</script>
<div class="api-body">
  <p>对应概念：<code>fast_io::reserve_printable&lt;char_type, T&gt;</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="510">operation.h:510</a>）。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型</th><th>语义与契约</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td>io_reserve_type&lt;C,T&gt;</td><td><code>io_reserve_type_t&lt;char_type, T&gt;</code></td><td>用于 ADL 分派的字符类型与目标值类型标签。</td><td><code>print_reserve_size</code> 必须为编译期常量且满足 <code>0 &lt; size &lt; PTRDIFF_MAX</code>。</td></tr>
      <tr><td>iter</td><td><code>char_type*</code></td><td>至少具有 <code>print_reserve_size</code> 个可写字符的目标指针。</td><td>可直接指向 <code>obuffer</code> 或 <code>oregion_view</code> 内部内存。</td></tr>
      <tr><td>val</td><td><code>T</code></td><td>直接格式化至 <code>[iter, iter + size)</code> 的值对象。</td><td>返回写入后的末尾指针，不附加空字符。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>print_reserve_size</code> 返回静态 <code>std::size_t</code> 上界；<code>print_reserve_define</code> 返回推进后的 <code>char_type*</code> 指针。</div>
  <div class="throws"><strong>异常：</strong>整数、指针及多数自定义预留格式化器为 <code>noexcept</code>。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
constexpr std::size_t region_size_define(basic_oregion_view<Val> v) noexcept;
constexpr Val *region_output_data_define(basic_oregion_view<Val> v) noexcept;
</script>
<div class="api-body">
  <p>对应概念：<code>fast_io::io::contiguous_output_region</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="476">region_io.h:476</a>、<a class="src" data-src="include/fast_io_core_impl/region_view.h" data-line="456">region_view.h:456</a>）。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型</th><th>语义与不变式</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td>v</td><td><code>basic_oregion_view&lt;Val&gt;</code></td><td>非拥有型有界内存窗口 <code>[begin_ptr, end_ptr)</code>。</td><td>零缓冲、零堆分配、零系统调用。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>region_size_define</code> 返回字节容量（<code>std::size_t</code>）；<code>region_output_data_define</code> 返回可写基址指针 <code>Val*</code>。</div>
  <div class="throws"><strong>异常：</strong>两个 CPO 均为严格 <code>noexcept</code>；越界调用 <code>io::rprint</code> 会在写入前抛出区域溢出异常。</div>
</div>
</div>

<h2 id="verified-cpp">6. 编译验证的 C++26 自定义 CPO 实战示例</h2>
<p>下方独立程序定义了自定义 <code>reserve_printable</code> 类型 <code>demo::cpo_point</code> 以及实现 <code>output_stream_ref_define</code>、<code>obuffer_begin/curr/end/set_curr</code>、<code>obuffer_overflow</code> 与 <code>write_all_overflow_define</code> 的自定义缓冲设备 <code>demo::tiny_put_sink</code>，现场验证了快路径写入、溢出冲刷、零系统调用 <code>oregion_view</code> 以及 <code>io::to&lt;std::string&gt;</code>：</p>
<script type="text/x-code" data-lang="cpp" data-title="cpo_pointer_convergence_demo.cc">
#include <array>
#include <cstddef>
#include <string>
#include <string_view>
#include <fast_io.h>

namespace demo
{

struct cpo_point { int x{}; int y{}; };

template <::std::integral char_type>
inline constexpr ::std::size_t print_reserve_size(
    ::fast_io::io_reserve_type_t<char_type, cpo_point>) noexcept
{
    constexpr ::std::size_t int_bound{
        ::fast_io::print_reserve_size(::fast_io::io_reserve_type<char_type, int>)};
    return 3u + 2u * int_bound;
}

template <::std::integral char_type>
inline constexpr char_type *print_reserve_define(
    ::fast_io::io_reserve_type_t<char_type, cpo_point>,
    char_type *iter, cpo_point pt) noexcept
{
    *iter++ = static_cast<char_type>('(');
    iter = ::fast_io::print_reserve_define(::fast_io::io_reserve_type<char_type, int>, iter, pt.x);
    *iter++ = static_cast<char_type>(',');
    iter = ::fast_io::print_reserve_define(::fast_io::io_reserve_type<char_type, int>, iter, pt.y);
    *iter++ = static_cast<char_type>(')');
    return iter;
}

struct tiny_put_sink
{
    ::std::array<char, 8> buf{};
    char *curr{buf.data()};
    ::std::string committed;
    ::std::size_t overflow_flushes{};
};

struct tiny_put_sink_ref
{
    using output_char_type = char;
    tiny_put_sink *sink{};
};

inline constexpr tiny_put_sink_ref output_stream_ref_define(tiny_put_sink &s) noexcept { return {&s}; }
inline constexpr tiny_put_sink_ref output_stream_ref_define(tiny_put_sink_ref r) noexcept { return r; }
inline constexpr char *obuffer_begin(tiny_put_sink_ref r) noexcept { return r.sink->buf.data(); }
inline constexpr char *obuffer_curr(tiny_put_sink_ref r) noexcept { return r.sink->curr; }
inline constexpr char *obuffer_end(tiny_put_sink_ref r) noexcept { return r.sink->buf.data() + r.sink->buf.size(); }
inline constexpr void obuffer_set_curr(tiny_put_sink_ref r, char *p) noexcept { r.sink->curr = p; }

inline void write_all_overflow_define(tiny_put_sink_ref r, char const *first, char const *last)
{
    auto *s = r.sink;
    if (s->curr != s->buf.data())
    {
        s->committed.append(s->buf.data(), static_cast<::std::size_t>(s->curr - s->buf.data()));
        s->curr = s->buf.data();
    }
    if (first != last) s->committed.append(first, static_cast<::std::size_t>(last - first));
    ++s->overflow_flushes;
}

inline void obuffer_overflow(tiny_put_sink_ref r, char ch) { write_all_overflow_define(r, &ch, &ch + 1); }

inline void output_stream_buffer_flush_define(tiny_put_sink_ref r)
{
    auto *s = r.sink;
    if (s->curr != s->buf.data())
    {
        s->committed.append(s->buf.data(), static_cast<::std::size_t>(s->curr - s->buf.data()));
        s->curr = s->buf.data();
    }
}

} // namespace demo

static_assert(::fast_io::reserve_printable<char, demo::cpo_point>);
static_assert(::fast_io::io::buffered_stream_output_device<demo::tiny_put_sink>);

int main()
{
    demo::tiny_put_sink sink;
    ::fast_io::io::print(sink, demo::cpo_point{3, 4}); // 快路径写入 8 字节缓冲区
    auto const buffered_after_fast{static_cast<::std::size_t>(sink.curr - sink.buf.data())};
    auto const flushes_after_fast{sink.overflow_flushes};

    ::fast_io::io::print(sink, demo::cpo_point{100, 200}); // 触发 write_all_overflow_define
    ::fast_io::operations::output_stream_buffer_flush(sink);

    char reg_buf[24]{};
    ::fast_io::oregion_view reg{reg_buf};
    auto const reg_end{::fast_io::io::rprint(reg, 0u, "R:", demo::cpo_point{7, 9})};
    auto const str_val{::fast_io::io::to<::std::string>("TO:", demo::cpo_point{1, 2})};

    ::fast_io::io::println(
        "fast_buffered=", buffered_after_fast,
        " fast_flushes=", flushes_after_fast,
        " total_flushes=", sink.overflow_flushes,
        " sink=\"", sink.committed, "\"",
        " region_end=", reg_end,
        " region=\"", ::std::string_view(reg_buf, reg_end), "\"",
        " to=\"", str_val, "\"");
}
</script>
<script type="text/x-code" data-lang="text" data-title="实测标准输出 (g++ -std=c++26 -O2 -I include -pthread)">
fast_buffered=5 fast_flushes=0 total_flushes=1 sink="(3,4)(100,200)" region_end=7 region="R:(7,9)" to="TO:(1,2)"
</script>
`
});
