FIO.page('zh-CN', 'composition', {
  title: '异步 × 多线程 × 事务性组合指示器',
  lead: '说明 fast_io 如何将 mnp::async、mnp::parallel* 与 mnp::tx::* 三个正交执行维度自由叠加在 Stream、Positioned 与 Region 端点之上，并在派发期归一化为单一执行计划。',
  badges: [
    { kind: 'accent', text: 'async × parallel × tx' },
    { kind: 'info', text: '规范化归一化' },
    { kind: 'ok', text: '正交无冲突组合' }
  ],
  html: String.raw`
<div class="callout note"><strong>在业务代码中使用 fast_io？</strong>请先查阅用户指南：<a href="#/tut-combining">组合异步、并行与事务</a></div>
<h2 id="overview">1. SRP 端点之上的三个正交执行维度</h2>
<p>在 <code>fast_io</code> 中，I/O 端点模型（Stream、Positioned、Region）负责决定字节写往<em>何处</em>，而 <code>fast_io::mnp</code> 命名空间中的指示器（Indicator）则独立控制三个正交执行维度：</p>
<ul>
  <li><strong>时间维度（<code>mnp::async</code>）</strong>：将阻塞等待提升为延迟求值的协程任务，使其内部观察点满足因果偏序 <code>(P, &lt;)</code>（<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2106">operations.h</a>）。</li>
  <li><strong>并发维度（<code>mnp::parallel*</code>）</strong>：绑定工作窃取线程池（如 <code>work_stealing_pool</code>）与分片/粒度策略，对格式化计算、规约、转码及无游标分片写入进行并行化（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="1958">parallel_io.h</a>）。</li>
  <li><strong>安全与持久维度（<code>mnp::tx::*</code>）</strong>：合成 <code>tx_spec</code> 规格标志，提供预检越界全额回滚（<code>atomic_record</code>）、防撕裂约束（<code>torn_safe</code>）与提交刷盘屏障（<code>dsync</code>、<code>fsync</code>、<code>fullfsync</code>、<code>persist</code>）（<a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="232">transactional_io.h</a>）。</li>
</ul>

<h2 id="combo-region-anim">2. 深度交互动画：有界 Region × 并行 × 异步 × 原子记录</h2>
<p>观察向受 <code>mnp::tx::atomic_record</code> 保护的有界 <code>oregion_view</code> 写入格式化数据、经线程池并行分片并用 <code>mnp::async</code> 挂起等待的完整 6 阶段流水线。你可以切换开关、重排包装顺序或注入容量溢出：</p>
<div class="fio-widget" data-widget="combo-anim" data-config='{"mode":"region","async":true,"parallel":true,"tx":true}'></div>

<h2 id="commutativity">3. 包装可交换性与规范化形式</h2>
<p>在统一操作派发器内部，无论调用者在源码中按何种顺序嵌套指示器，都会先提取各轴属性并还原为如下规范层次：</p>
<div class="callout info">
  <div class="callout-title">规范执行包装层次</div>
  <code>basic_async&lt;point_selection&lt;...&gt;, basic_parallel_hint&lt;Scheduler, basic_tx_endpoint&lt;tx_spec{...}, Device&gt;&gt;&gt;</code>
</div>
<p>其中同轴内的多个 <code>mnp::tx::*</code> 修饰符会在构造期通过按位 <code>tx_spec::operator|</code> 立即合并折叠，因此任意调换多个事务修饰符（如 <code>dsync</code> 与 <code>atomic_record</code>）得到的 C++ 外壳类型完全一致，可直接用 <code>static_assert(std::same_as&lt;...&gt;)</code> 验证。跨越不同执行轴（<code>async</code>、<code>parallel</code>、<code>tx</code>）时，外层包装类型保留调用语法顺序，但进入 <code>io::rprint</code> / <code>io::pprint</code> 派发后均归一化为相同的运行时执行策略、字节输出与原子越界语义。</p>

<h2 id="combo-positioned-anim">4. 深度交互动画：Positioned 磁盘文件异步 × 持久化</h2>
<p>当向磁盘定位端点（Positioned <code>P</code> 模型）写入预写日志（WAL）帧或审计记录且无需多线程计算分片时，可将 <code>mnp::async</code> 与 <code>mnp::tx::dsync</code> 直接组合使用：</p>
<div class="fio-widget" data-widget="combo-anim" data-config='{"mode":"positioned","async":true,"parallel":false,"tx":true}'></div>

<h2 id="api-reference">5. 组合指示器签名与完整参数表</h2>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <auto... Indices, typename T>
[[nodiscard]] inline constexpr auto mnp::async(T &&value);
</script>
<div class="api-body">
  <p>将任意裸端点或已包装并行/事务指示器的端点提升为可等待的异步操作句柄，选定暴露观察点 <code>Indices...</code>。源码：<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2106">operations.h</a>。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>Indices...</td><td><code>auto...</code>（非类型模板参数）</td><td>指定在 <code>point_selection&lt;Indices...&gt;</code> 中暴露的中间观察点索引或枚举标记。</td><td>留空表示选择该端点的全部默认观察点。</td></tr>
      <tr><td>value</td><td><code>T&amp;&amp;</code>（满足 <code>capturable</code>）</td><td>目标端点（含 <code>basic_parallel_hint</code> / <code>basic_tx_endpoint</code>）或操作数；左值借用引用，右值移动入操作帧。</td><td>请勿对同一端点重复套两层 <code>mnp::async</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>basic_async&lt;point_selection&lt;Indices...&gt;, T&gt;</code>。</div>
  <div class="throws"><strong>异常说明：</strong>构造阶段仅转发 <code>T</code> 构造/移动异常；真实 I/O 与越界错误在 <code>co_await</code> 或 <code>.get()</code> 时抛出。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <scheduler Sched, typename Ep>
[[nodiscard]] inline constexpr auto mnp::parallel(Sched &sched, Ep &&ep) noexcept;

template <scheduler Sched, typename Partitioner, typename Ep>
[[nodiscard]] inline constexpr auto mnp::parallel_affinity(
    Sched &sched, Partitioner &part, Ep &&ep, ::std::size_t chunk_size = 0u) noexcept;
</script>
<div class="api-body">
  <p>为并行分片格式化、前缀和偏移规划或区间规约绑定线程池调度器与亲和粒度策略（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="1958">parallel_io.h</a>）。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>Sched&amp;</code>（<code>fast_io::parallel::scheduler</code>）</td><td>线程池调度器（例如 <code>work_stealing_pool</code>），提供多核工作线程与工作窃取双端队列。</td><td>与 <code>mnp::async</code> 组合时生命周期须长于任务完成时刻。</td></tr>
      <tr><td>part</td><td><code>Partitioner&amp;</code>（<code>affinity_partitioner</code>）</td><td>缓存复用数组，记录各分片上次归属的工作线程/CCX，以提升多轮同构负载的数据局部性。</td><td>仅 <code>parallel_affinity</code> 需要传入。</td></tr>
      <tr><td>ep</td><td><code>Ep&amp;&amp;</code></td><td>底层设备或已套用 <code>basic_tx_endpoint</code> / <code>basic_async</code> 的包装端点。</td><td>完美转发封装至 <code>basic_parallel_hint</code>。</td></tr>
      <tr><td>chunk_size</td><td><code>::std::size_t</code></td><td>每个任务的最小元素数或字节粒度下限，防止极细粒度窃取带来调度开销。</td><td><code>0u</code> 表示按工作窃取自适应拆分。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>basic_parallel_hint&lt;Sched*, Ep&gt;</code>（或对应亲和策略包装）。</div>
  <div class="throws"><strong>异常说明：</strong>构造期严格 <code>noexcept</code>；执行阶段工作线程异常于汇合或等待处重抛。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename Ep>
[[nodiscard]] inline constexpr auto mnp::tx::atomic_record(Ep &&ep) noexcept;

template <typename Ep>
[[nodiscard]] inline constexpr auto mnp::tx::dsync(Ep &&ep) noexcept;

template <fast_io::tx::durability_mode Mode, typename Ep>
[[nodiscard]] inline constexpr auto mnp::tx::durable(Ep &&ep) noexcept;
</script>
<div class="api-body">
  <p>附加事务边界原子性（<code>atomic_record</code>）与落盘持久屏障（<code>dsync</code> 为 <code>data_only</code>、<code>fsync</code> 为 <code>full_metadata</code>、<code>fullfsync</code> 为 <code>full_physical</code>、<code>persist</code> 为持久内存）。源码：<a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="344">transactional_io.h</a>。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>Mode</td><td><code>fast_io::tx::durability_mode</code></td><td>模板枚举值：<code>none</code>、<code>data_only</code>、<code>full_metadata</code>、<code>full_physical</code>、<code>pmem_persist</code>。</td><td><code>dsync</code> 固定选择 <code>data_only</code>。</td></tr>
      <tr><td>ep</td><td><code>Ep&amp;&amp;</code></td><td>原始端点或已包装指示器；若内层已是 <code>basic_tx_endpoint</code>，则经 <code>tx_spec::operator|</code> 原地合并规格。</td><td>所有 <code>mnp::tx::*</code> 间严格满足类型交换律。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>basic_tx_endpoint&lt;Spec, UnwrappedEp&gt;</code>。</div>
  <div class="throws"><strong>异常说明：</strong>构造阶段 <code>noexcept</code>；超出容量的原子记录会在写入首个字节前直接抛异常中止。</div>
</div>
</div>

<h2 id="decision-matrix">6. 组合与嵌套选型决策表</h2>
<table>
  <thead><tr><th>典型场景</th><th>SRP 模型</th><th>推荐指示器组合</th><th>原因</th></tr></thead>
  <tbody>
    <tr><td>内存/mmap 缓冲区的多项并行批写入与边界原子保护</td><td>Region（<code>R</code>）</td><td><code>mnp::async(mnp::parallel(pool, mnp::tx::atomic_record(reg)))</code></td><td>无共享游标，多线程按前缀和偏移并发写入；遇容量不足 0 字节污染；支持挂起等待。</td></tr>
    <tr><td>数据库 WAL 日志帧或审计记录可靠追加</td><td>Positioned（<code>P</code>）</td><td><code>tx_ops::pcommit_batch(wb, pf, off, durability_mode::data_only)</code> 或 <code>mnp::async(mnp::tx::dsync(pf))</code></td><td>显式指定偏移、CRC32C 掩码帧头与仅刷数据屏障，避免无谓元数据刷盘。</td></tr>
    <tr><td>泛型库中由不同中间件逐层叠加包装</td><td>任意 <code>P</code> / <code>R</code></td><td><code>async</code> / <code>parallel</code> / <code>tx</code> 任意嵌套顺序</td><td>操作派发期完成统一规范化，外层只需按自身关注点包装，无需重构内部层次。</td></tr>
    <tr><td>单值调试输出或极热窄流打印</td><td>Stream（<code>S</code>）</td><td>裸调用 <code>io::print(obf, val)</code>（不加指示器）</td><td>保持零协程帧分配、零线程池调度开销。</td></tr>
  </tbody>
</table>

<h2 id="verified-combo">7. 已编译运行的完整三轴组合程序（Region + Parallel + Async + WAL）</h2>
<p>以下独立 C++26 程序在当前 HEAD <code>8eb2fcdc</code> 上实测通过：同时验证（1）同轴 <code>mnp::tx::*</code> 经 <code>static_assert(std::same_as&lt;...&gt;)</code> 类型折叠一致；（2）三种跨轴嵌套顺序在 <code>io::rprint</code> 下生成完全一致的输出及溢出 0 污染回滚；（3）结合 <code>par::parallel_reduce</code> 校验与、<code>mnp::async(mnp::tx::dsync(pf))</code> 落盘定位写及 CRC32C 封印的 <code>tx::write_batch</code> WAL 提交。</p>
<script type="text/x-code" data-lang="cpp" data-title="三轴组合 + WAL 批次提交验证程序 (C++26)">
#include <concepts>
#include <cstddef>
#include <functional>
#include <string_view>
#include <type_traits>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace par = fast_io::parallel;
namespace tx = fast_io::tx;
namespace tx_ops = fast_io::operations::tx;

int main()
{
    par::work_stealing_pool pool{4};
    alignas(16) char reg_buf[64]{};
    fast_io::oregion_view reg{reg_buf, sizeof(reg_buf)};

    // 多个 mnp::tx::* 在包装构造期即折叠为同一 tx_spec 类型
    auto t1 = mnp::tx::dsync(mnp::tx::atomic_record(reg));
    auto t2 = mnp::tx::atomic_record(mnp::tx::dsync(reg));
    static_assert(std::same_as<decltype(t1), decltype(t2)>, "tx_spec 类型交换一致");

    // 跨轴包装顺序不同，但派发后执行效果完全等价
    auto o1 = io::rprint(mnp::async(mnp::parallel(pool, mnp::tx::atomic_record(reg))), 0u, "[10]", "[20]", "[30]", "[40]").get();

    alignas(16) char buf2[64]{};
    fast_io::oregion_view reg2{buf2, sizeof(buf2)};
    auto o2 = io::rprint(mnp::tx::atomic_record(mnp::parallel(pool, mnp::async(reg2))), 0u, "[10]", "[20]", "[30]", "[40]").get();

    alignas(16) char buf3[64]{};
    fast_io::oregion_view reg3{buf3, sizeof(buf3)};
    auto o3 = io::rprint(mnp::parallel(pool, mnp::async(mnp::tx::atomic_record(reg3))), 0u, "[10]", "[20]", "[30]", "[40]").get();

    io::println("same_tx_type=", std::same_as<decltype(t1), decltype(t2)>);
    io::println("o1=", std::string_view(reg_buf, o1), " bytes=", o1);
    io::println("o2=", std::string_view(buf2, o2), " bytes=", o2);
    io::println("o3=", std::string_view(buf3, o3), " bytes=", o3);

    // 原子记录溢出检测：零字节污染
    bool overflow_caught = false;
    alignas(16) char small_buf[8]{'#','#','#','#','#','#','#','#'};
    fast_io::oregion_view small_reg{small_buf, sizeof(small_buf)};
    try
    {
        io::rprint(mnp::async(mnp::parallel(pool, mnp::tx::atomic_record(small_reg))), 0u, "[10]", "[20]", "[30]").get();
    }
    catch (...) { overflow_caught = true; }
    io::println("overflow_caught=", overflow_caught, " untouched=", std::string_view(small_buf, sizeof(small_buf)));

    // 并行规约 + 异步 dsync 定位写 + CRC32C WAL write_batch 提交与验证
    std::uint_least64_t sum = par::parallel_reduce(
        pool, par::blocked_range<std::size_t>{std::size_t{}, o1}, std::uint_least64_t{0},
        [&](std::size_t b, std::size_t e, std::uint_least64_t init) {
            for (std::size_t i = b; i != e; ++i) init += static_cast<unsigned char>(reg_buf[i]);
            return init;
        },
        std::plus<>{});

    fast_io::native_file pf{fast_io::io_temp};
    auto pend = io::pprint(mnp::async(mnp::tx::dsync(pf)), 0, std::string_view(reg_buf, o1)).get();

    tx::write_batch wb;
    wb.put(std::string_view{"r1"}, std::string_view{reg_buf, o1});
    wb.put("seq", "42");
    wb.seal();
    auto wal_end = tx_ops::pcommit_batch(wb, pf, pend, tx::durability_mode::data_only);

    std::byte frame_buf[256]{};
    auto const wal_len = static_cast<std::size_t>(wal_end - pend);
    fast_io::operations::pread_all(pf, pend, frame_buf, wal_len);
    bool const crc_ok = tx_ops::verify_batch_frame(frame_buf, wal_len);

    io::println("pend=", pend, " wal_len=", wal_len, " rec=", wb.record_count(), " crc_ok=", crc_ok, " byte_sum=", sum);
    return crc_ok ? 0 : 1;
}
</script>
<script type="text/x-code" data-lang="sh" data-title="实测标准输出 (g++ 15.2 -std=c++26 -O2)">
same_tx_type=1
o1=[10][20][30][40] bytes=16
o2=[10][20][30][40] bytes=16
o3=[10][20][30][40] bytes=16
overflow_caught=1 untouched=########
pend=16 wal_len=53 rec=2 crc_ok=1 byte_sum=1130
</script>
`
});
