FIO.page('zh-CN', 'sync-async', {
  title: '同步与异步指示器 (mnp::async)',
  lead: '同步执行是 fast_io 所有协议的强制基准；mnp::async 将任意受支持的端点或操作数抬升为惰性协程任务，其中间观测点构成严格的因果偏序。',
  badges: [
    { kind: 'info', text: '观测点偏序 DAG' },
    { kind: 'ok', text: '零开销同步基准' }
  ],
  html: String.raw`
<div class="callout note"><strong>在业务代码中使用 fast_io？</strong>请先查阅用户指南：<a href="#/tut-async">异步 I/O 使用指南</a></div>
<h2 id="sync-vs-async">1. 同步基准 vs <code>mnp::async</code></h2>
<p>在 <code>fast_io</code> 中，所有操作默认同步内联执行，无任何协程帧分配。用 <code>fast_io::mnp::async</code> 包裹端点或操作数后，<code>io::print</code>、<code>io::pprint</code>、<code>io::rprint</code>、<code>io::scan</code> 与 <code>io::transmit</code> 会通过 <code>has_async_intent</code> 自动切换至异步分发（<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2106">operations.h</a>）：</p>
<ul>
  <li><strong>同步调用</strong>：在调用线程内联完成，直接返回 <code>void</code> / <code>intfpos_t</code> / <code>size_t</code> / <code>bool</code> / <code>transmit_result</code>。</li>
  <li><strong>异步调用</strong>：返回可重定位的 <code>fast_io::async::task&lt;R&gt;</code>（或可等待句柄）。在非协程边界用 <code>.get()</code> 同步汇合，在协程内用 <code>co_await</code> 挂起，或用 <code>fast_io::async::wait_all</code> / <code>wait_all_range</code> 批量合并提交。</li>
</ul>

<h2 id="interactive-anim">2. 深度动画：观测点偏序、泳道与提交环</h2>
<p>切换 4 种真实场景（定位写入、协程计算 + 写入、<code>wait_all</code> 并行读取、双层转码器 <code>transmit</code>），对比内核环（<code>io_uring</code> / <code>IoRing</code> / <code>kqueue</code>）与用户态线程池，修改偏移、批大小或注入失败，直观检验因果一致性：</p>
<div class="fio-widget" data-widget="async-anim" data-config='{"scenario":"positioned"}'></div>

<h2 id="api-reference">3. 完整 API 与逐参数说明</h2>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <auto... Indices, typename T>
[[nodiscard]] inline constexpr auto async(T &&value);
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::manipulators</code>（简写 <code>fast_io::mnp</code>）。源码：<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2106">operations.h</a>。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>Indices...</td><td><code>auto...</code>（<code>valid_point_selector</code>）</td><td>可选编译期非类型模板参数（序号或设备枚举点标签），指定要暴露为可等待句柄的中间观测点。</td><td>为空包时默认选中该端点的全部执行阶段（<code>whole_endpoint</code>）。</td></tr>
      <tr><td>value</td><td><code>T&amp;&amp;</code>（<code>capturable</code>）</td><td>需要异步化的设备端点（如 <code>native_file&amp;</code>、<code>oregion_view&amp;</code>、转码器）或操作数。左值按引用借用，右值移动进异步状态帧。</td><td>不可对已包裹的 <code>annotated_operand</code> 重复套用 <code>mnp::async</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> <code>basic_async&lt;point_selection&lt;Indices...&gt;, T&gt;</code>，完整保留 <code>value</code> 的所有权类别。</div>
  <div class="throws"><strong>异常：</strong> 构造期当 <code>T</code> 可无异常移动/借用时为 <code>noexcept</code>；实际 I/O 或越界错误在 <code>co_await</code> 或 <code>.get()</code> 时抛出。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename... Jobs>
inline void wait_all(Jobs &&...jobs) FAST_IO_ASYNC_THROWS;

template <typename Iter>
inline void wait_all_range(Iter first, Iter last) FAST_IO_ASYNC_THROWS;
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::async</code>。源码：<a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="3579">positioned_region.h</a>。将所有待执行任务合并一次批提交环进入（或投递至线程池），等待全部完成。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>jobs...</td><td><code>Jobs&amp;&amp;...</code></td><td>零个或多个异步操作句柄 / <code>task</code>，将并发驱动直至全部完成。</td><td>支持嵌套调度（在父协程调度循环内安全退避隔离）。</td></tr>
      <tr><td>first, last</td><td><code>Iter</code>（连续/随机迭代器）</td><td>同构异步操作的半开区间 <code>[first, last)</code>，常用于批提交队列或 WAL 组提交。</td><td>若 <code>first == last</code> 则 O(1) 立即返回。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> <code>void</code>。返回时所有子操作的副作用已完全可见。</div>
  <div class="throws"><strong>异常：</strong> 若任意子任务出错，通过标准 C++ 异常或 <code>-fherbceptions</code> 向上传播首个错误。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename Function>
[[nodiscard]] inline auto invoke(Function &&function) FAST_IO_ASYNC_THROWS;
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::async</code>。源码：<a class="src" data-src="include/fast_io_freestanding_impl/async/blocking.h" data-line="200">blocking.h</a>。将同步可调用对象卸载到并行池中作为可等待 <code>task&lt;R&gt;</code> 执行。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>function</td><td><code>Function&amp;&amp;</code>（可调用对象）</td><td>要在工作线程异步执行的函数或 Lambda（常见于封装 <code>parallel_sort</code> 或阻塞调用）。</td><td>被捕获的引用必须在返回任务完成前持续有效。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> <code>fast_io::async::task&lt;std::invoke_result_t&lt;Function&amp;&gt;&gt;</code>。</div>
  <div class="throws"><strong>异常：</strong> <code>function()</code> 抛出的异常会在调用者 <code>co_await</code> 或 <code>.get()</code> 时传播。</div>
</div>
</div>

<h2 id="point-states">4. 观测点偏序 (<span class="math">P, &lt;</span>) 与 <code>point_state</code> 全枚举</h2>
<p>每个异步操作把执行划分为交替的同步段与异步段：<em>Sync Issue &rarr; start(p<sub>1</sub>) &rarr; Async Segment 1 &rarr; resume &rarr; Sync Bridge &rarr; start(p<sub>2</sub>) &rarr; … &rarr; Terminal Join</em>（<a class="src" data-src="include/fast_io_core_impl/concepts/async.h" data-line="5">async.h</a>）：</p>
<table>
  <thead><tr><th><code>fast_io::async::point_state</code></th><th>含义</th></tr></thead>
  <tbody>
    <tr><td><code>unreached</code></td><td>该观测点存在于任务 DAG 中，但执行尚未抵达其发起点。</td></tr>
    <tr><td><code>submitted</code></td><td>请求已进入提交环或线程池队列，等待内核或工作线程拾取。</td></tr>
    <tr><td><code>started</code></td><td>该点已开始执行；因果保证其全部前驱点已提交或跳过。</td></tr>
    <tr><td><code>pending</code></td><td>异步段正在执行中，协程处于挂起等待完成状态。</td></tr>
    <tr><td><code>complete</code></td><td>当前段成功完成，允许后续依赖点继续启动。</td></tr>
    <tr><td><code>unused</code></td><td>静态或动态跳过该观测点（在因果判定中视同已满足前驱条件）。</td></tr>
    <tr><td><code>failed</code></td><td>发生终止性错误，后续依赖点保持未达/跳过，错误向调用方传播。</td></tr>
    <tr><td><code>unavailable</code></td><td>当前后端或设备不提供该可选观测点。</td></tr>
  </tbody>
</table>

<h2 id="examples">5. 编译并运行验证的实例</h2>
<script type="text/x-code" data-lang="cpp" data-title="examples/0044.async/positioned_file.cc">
#include <fast_io.h>
#include <fast_io_device.h>
#include <string_view>

int main()
{
    namespace io = fast_io::io;
    using fast_io::mnp::async;

    fast_io::native_file file{fast_io::io_temp};
    io::pprint(async(file), 0, "left", "right").get();

    char first[4], second[5];
    fast_io::async::wait_all(
        fast_io::operations::pread_all(async(file), 0, first, sizeof first),
        fast_io::operations::pread_all(async(file), 4, second, sizeof second));
    return std::string_view(first, sizeof first) != "left" ||
           std::string_view(second, sizeof second) != "right";
}
</script>

<script type="text/x-code" data-lang="cpp" data-title="examples/0044.async/sort_and_write.cc">
#include <fast_io.h>
#include <fast_io_device.h>
#include <array>
#include <cstdint>
#include <string_view>

namespace ax = fast_io::async;
namespace par = fast_io::parallel;
namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

ax::task<void> sort_and_write(par::work_stealing_pool &pool, fast_io::native_file &out,
                              std::array<std::uint_least32_t, 65536> &values)
{
    auto largest{co_await ax::invoke([&] {
        par::parallel_sort(pool, values.begin(), values.end());
        return values.back();
    })};
    co_await io::pprint(mnp::async(out), 0, largest);
}

int main()
{
    par::work_stealing_pool pool{4};
    fast_io::native_file file{fast_io::io_temp};
    std::array<std::uint_least32_t, 65536> values;
    for (std::size_t i{}; i != values.size(); ++i)
        values[i] = static_cast<std::uint_least32_t>(values.size() - i);
    sort_and_write(pool, file, values).get();
    char text[5];
    fast_io::operations::pread_all(file, 0, text, sizeof text);
    return std::string_view(text, sizeof text) != "65536" || values.front() != 1;
}
</script>
`
});
