FIO.page('zh-CN', 'parallel-algorithms', {
  title: '调度器格、工作窃取与 NUMA',
  lead: 'fast_io 如何将并行执行抽象为 4 级 CDP 调度器概念格，结合 CCX/NUMA 三级 Chase-Lev 工作窃取、受 SMT L2 容量约束的 NUMA Slab、纯 CPU 并行算法族以及两趟前缀和 SRP I/O 分片。',
  badges: [
    { kind: 'info', text: '4 级调度器概念格' },
    { kind: 'ok', text: '零开销单线程退化' }
  ],
  html: String.raw`
<div class="callout note"><strong>在业务代码中使用 fast_io？</strong>请先查阅用户指南：<a href="#/tut-parallel">并行 I/O 与多线程调度</a></div>
<h2 id="scheduler-lattice">1. 四级正交调度器概念格</h2>
<p>前一篇 <a href="#/parallel">多线程指示器 (<code>mnp::parallel*</code>)</a> 介绍了端点策略包装器与负载描述符，本页则深入底层的 <code>fast_io::parallel</code> 调度器格、核心词汇类型、纯 CPU 并行算法，以及它们如何驱动 SRP I/O 分片（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="700">parallel_io.h</a>）。</p>
<p><code>fast_io::parallel</code> 中的所有调度器构成一个 4 级面向概念实例化编程（CDP）格。算法仅约束其所需的最低层级；同时类型擦除句柄 <code>executor_ref</code> 将模板膨胀从 <code>Kernels &times; Schedulers</code> 收敛为 <code>Kernels + Schedulers</code>：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>概念层级</th><th>概念名与源码位置</th><th>必需 CPO 定制点</th><th>典型实现与职责</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>Level 0</strong></td>
      <td><code>parallel::scheduler&lt;S&gt;</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="710">parallel_io.h</a>）</td>
      <td><code>scheduler_concurrency_define(cs)</code>、<code>scheduler_worker_index_define(cs)</code>、<code>parallel_for_range_define(s, first, last, grain, kind, fn, ctx)</code></td>
      <td>经由 <code>range_leaf_fn</code>（<code>void (*)(void*, size_t, size_t, size_t) noexcept</code>）指针收敛的数据并行基线，涵盖原生池、<code>executor_ref</code>、<code>omp_parallel</code>、<code>tbb_parallel</code>。</td>
    </tr>
    <tr>
      <td><strong>Level 1a</strong></td>
      <td><code>parallel::deterministic_serial_scheduler&lt;S&gt;</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="721">parallel_io.h</a>）</td>
      <td>精化 <code>scheduler&lt;S&gt;</code> + <code>scheduler_serial_execution_define(cs) -&gt; std::true_type</code></td>
      <td><code>inline_serial_scheduler</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="753">parallel_io.h</a>）。静态单线程见证，触发定理 18：0 原子操作、0 线程、0 Slab、单趟直通。</td>
    </tr>
    <tr>
      <td><strong>Level 1b</strong></td>
      <td><code>parallel::work_stealing_scheduler&lt;S&gt;</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="729">parallel_io.h</a>）</td>
      <td>精化 <code>scheduler&lt;S&gt;</code> + <code>parallel_submit_define(s, fn, ctx, kind)</code>、<code>parallel_wait_define(s, tok)</code></td>
      <td><code>work_stealing_pool</code> / <code>basic_work_stealing_pool</code>（<a class="src" data-src="include/fast_io_hosted/threads/scheduler/work_stealing_pool.h" data-line="1342">work_stealing_pool.h</a>）、<code>global_scheduler()</code>、<code>basic_task_group&lt;S&gt;</code>（<code>task_group</code>）。</td>
    </tr>
    <tr>
      <td><strong>Level 2</strong></td>
      <td><code>parallel::locality_affinity_scheduler&lt;S&gt;</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="738">parallel_io.h</a>）</td>
      <td>精化 <code>work_stealing_scheduler&lt;S&gt; &amp;&amp; cache_topology_provider&lt;S&gt;</code> + <code>scheduler_worker_l3_cluster_define</code>、<code>scheduler_worker_numa_node_define</code>、<code>parallel_for_affinity_define</code></td>
      <td>完整感知 CCX/L3 簇与 NUMA 节点拓扑，并在多趟迭代中通过 <code>affinity_partitioner</code> 重放热缓存分片归属。</td>
    </tr>
  </tbody>
</table>
</div>
<p>其他辅助结构：<code>executor_ref</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="890">parallel_io.h</a>，由 <code>make_executor_ref(sched)</code> 构造）以 2 个指针提供满足全部调度器 CPO 的运行时擦除视图；<code>basic_task_group&lt;S&gt;</code> / <code>task_group</code>（<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="7503">parallel/impl.h</a>）从无锁 4096 槽位 Slab（<code>global_task_node_slab</code>）分配不超过 192 字节的任务闭包，并在 <code>.wait()</code> 期间参与工作协助。</p>

<h2 id="vocabulary-types">2. 核心词汇类型与拓扑描述符</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>类型 / 枚举</th><th>命名空间与源码</th><th>成员 / 枚举项</th><th>语义与约束</th></tr></thead>
  <tbody>
    <tr>
      <td><code>schedule_kind</code></td>
      <td><code>fast_io::parallel</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="557">parallel_io.h</a>）</td>
      <td><code>static_balanced = 0</code>、<code>work_stealing = 1</code>、<code>guided = 2</code>、<code>numa_affinity = 3</code></td>
      <td><code>static_balanced</code> 确定性均分；<code>work_stealing</code> 采用分层 Chase-Lev 双端队列；<code>guided</code> 按 <code>max(grain, rem / (2 * P))</code> 递减分块；<code>numa_affinity</code> 绑定本地 NUMA/L3。</td>
    </tr>
    <tr>
      <td><code>blocked_range&lt;Index&gt;</code></td>
      <td><code>fast_io::parallel</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="571">parallel_io.h</a>）</td>
      <td><code>Index first{}</code>、<code>Index last{}</code>、<code>Index grain_size{1u}</code>（<code>Index</code> 满足 <code>std::unsigned_integral</code>，默认 <code>std::size_t</code>）</td>
      <td>构造函数 <code>blocked_range(f, l, g = 1u)</code> 将 <code>g == 0</code> 钳位为 <code>1</code>。提供 <code>begin()</code>、<code>end()</code>、<code>size()</code>、<code>grain()</code>、<code>empty()</code>、<code>is_divisible()</code>（<code>size() &gt; grain_size</code>）及中点分裂 <code>split()</code>（保留 <code>[first, mid)</code> 并返回 <code>[mid, last)</code>），满足 <code>splittable_range</code>。</td>
    </tr>
    <tr>
      <td><code>task_kind</code></td>
      <td><code>fast_io::parallel</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="626">parallel_io.h</a>）</td>
      <td><code>compute = 0</code>、<code>detached = 1</code>、<code>blocking_io = 2</code></td>
      <td>提交给 <code>parallel_submit</code> 的任务提示：<code>compute</code> 在单线程下内联执行，<code>detached</code> 用于即发即忘清理，<code>blocking_io</code> 触发弹性阻塞补偿。</td>
    </tr>
    <tr>
      <td><code>wait_token</code></td>
      <td><code>fast_io::parallel</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="634">parallel_io.h</a>）</td>
      <td><code>alignas(hardware_destructive_interference_align) std::atomic&lt;std::size_t&gt; pending{0u}</code></td>
      <td>缓存行隔离的侵入式等待计数器，配合 <code>parallel_wait(sched, tok)</code> 实现零分配结构化分叉汇合。</td>
    </tr>
    <tr>
      <td><code>affinity_partitioner</code></td>
      <td><code>fast_io::parallel</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="645">parallel_io.h</a>）</td>
      <td><code>max_slots = 128u</code>、<code>recorded_span</code>、<code>recorded_workers</code>、<code>boundaries[129]</code>、<code>reset()</code></td>
      <td>首趟记录工作线程到子区间的边界映射，后续轮次重放相同核归属以保持 L2/L3 缓存热命中。</td>
    </tr>
    <tr>
      <td><code>cache_numa_topology_info</code></td>
      <td><code>fast_io</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="202">parallel_io.h</a>）</td>
      <td><code>isa</code>、<code>memory_model</code>、<code>logical_cpus</code>、<code>physical_cores</code>、<code>smt_degree</code>、<code>l3_clusters</code>、<code>numa_nodes</code>、<code>l1d_bytes</code>、<code>l2_bytes</code>、<code>l3_bytes</code>、<code>non_temporal_threshold_bytes</code>、<code>optimal_slab_bytes</code>、<code>adaptive_spin_iterations</code></td>
      <td>通过 <code>recompute_derived_thresholds()</code> 及 <code>isa_topology_presets</code> 校准参数。<code>hardware_destructive_interference_align</code> 在 s390x 上为 <code>256</code>，x86_64/AArch64/PPC64/LoongArch64/SPARC64 为 <code>128</code>，其余为 <code>64</code>。</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="work-stealing-numa">3. 工作窃取、自旋-Futex 活性与交互可视化</h2>
<p><code>basic_work_stealing_pool</code> 严格维护三条硬件校准不变量（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="16">parallel_io.h</a>）：</p>
<ul>
  <li><strong>Dekker 自旋-Futex 活性（定理 15）</strong>：<code>wake_epoch</code> 与 <code>parked_workers</code> 间的顺序一致 Dekker 握手使热自旋路径零 <code>futex_wake</code> 系统调用，且永不丢失休眠唤醒；单核目标将 <code>adaptive_spin_iterations</code> 置 <code>0</code> 以防饥饿。</li>
  <li><strong>三级分层窃取（定理 19）</strong>：工作线程按 LIFO 从本地双端队列底部弹出任务，空闲时严格按互连代价从低到高探测 FIFO 窃取目标：<em>本地队列 &rarr; 同 L3/CCX 簇 &rarr; 同 NUMA 节点 &rarr; 跨 NUMA 远端节点</em>。</li>
  <li><strong>SMT L2 约束的 NUMA Slab（定理 20）</strong>：每线程 Slab 尺寸限制在 <code>clamp(L2 / (2 &times; smt_degree), 32 KiB, 512 KiB)</code> 以免 SMT 兄弟线程互相驱逐共享 L2；超过 <code>max(effective_llc / 2, 2 MiB)</code> 时启用非临时写旁路缓存。</li>
</ul>
<div class="fio-widget" data-widget="parallel-anim" data-config='{"pool":8,"hint":"parallel"}'></div>

<h2 id="cpu-algorithms">4. 纯 CPU 并行算法族（全部重载与逐参数详解）</h2>
<p>下述算法全部定义于 <code>fast_io::operations</code> 并原样引入 <code>fast_io::parallel</code>（附带 <code>*_cpo</code> 静态调用算子，见 <a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="2238">parallel_io.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="12389">parallel/impl.h</a>）。省略前置 <code>S &amp;sched</code> 的重载自动绑定 <code>fast_io::parallel::global_scheduler()</code>。</p>

<h3 id="api-parallel-for">4.1 <code>parallel_for</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 1–4. 显式指定调度器 S 的 blocked_range 与整数索引重载
template <parallel::scheduler S, typename Body>
inline constexpr void parallel_for(
    S &sched, parallel::blocked_range<std::size_t> range, Body &&body,
    parallel::schedule_kind kind = parallel::schedule_kind::work_stealing);

template <parallel::locality_affinity_scheduler S, typename Body>
inline void parallel_for(
    S &sched, parallel::blocked_range<std::size_t> range, Body &&body,
    parallel::affinity_partitioner &aff);

template <parallel::scheduler S, std::integral Index, typename Body>
    requires(std::invocable<Body &, Index>)
inline constexpr void parallel_for(S &sched, Index first, Index last, Body &&body);

template <parallel::locality_affinity_scheduler S, std::integral Index, typename Body>
    requires(std::invocable<Body &, Index>)
inline void parallel_for(
    S &sched, Index first, Index last, Body &&body, parallel::affinity_partitioner &aff);

// 5–8. 绑定全局调度器的重载（省略首参数 sched）
template <typename Body>
inline void parallel_for(parallel::blocked_range<std::size_t> range, Body &&body,
                         parallel::schedule_kind kind = parallel::schedule_kind::work_stealing) noexcept;
template <typename Body>
inline void parallel_for(parallel::blocked_range<std::size_t> range, Body &&body,
                         parallel::affinity_partitioner &aff) noexcept;
template <std::integral Index, typename Body>
inline void parallel_for(Index first, Index last, Body &&body) noexcept;
template <std::integral Index, typename Body>
inline void parallel_for(Index first, Index last, Body &&body,
                         parallel::affinity_partitioner &aff) noexcept;

// 9. 任意 splittable_range 递归分裂重载
template <parallel::scheduler S, parallel::splittable_range Rng, typename Body>
inline void parallel_for(S &sched, Rng range, Body &&body) noexcept;
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::operations</code> 与 <code>fast_io::parallel</code>（含 <code>parallel_for_cpo</code>）。源码：<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="1530">parallel_io.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8078">parallel/impl.h</a>。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code>（<code>scheduler</code> / <code>locality_affinity_scheduler</code>）</td><td>显式调度器或线程池实例（如 <code>work_stealing_pool</code>、<code>inline_serial_scheduler</code>、<code>executor_ref</code>）。</td><td>省略时自动使用 <code>global_scheduler()</code>。</td></tr>
      <tr><td>range</td><td><code>blocked_range&lt;size_t&gt;</code> 或 <code>splittable_range</code></td><td>半开区间 <code>[first, last)</code> 与最小叶子粒度 <code>grain_size</code>。</td><td>空区间或 <code>size &lt;= grain</code> 时直接内联执行。</td></tr>
      <tr><td>first, last</td><td><code>Index</code>（<code>std::integral</code>）</td><td>半开整数索引范围 <code>[first, last)</code>。</td><td>自动将粒度设为 <code>max(1, n / (P * 4))</code>。</td></tr>
      <tr><td>body</td><td><code>Body&amp;&amp;</code></td><td><code>blocked_range</code> 接受 <code>(size_t b, size_t e, size_t wid)</code>、<code>(blocked_range&lt;size_t&gt;)</code> 或 <code>(size_t i)</code>；整数索引接受 <code>(Index i)</code>；<code>splittable_range</code> 接受 <code>(Rng const&amp;)</code>。</td><td>在边界擦除为 <code>range_leaf_fn</code>。</td></tr>
      <tr><td>kind</td><td><code>schedule_kind</code></td><td>分区策略（<code>static_balanced</code>、<code>work_stealing</code>、<code>guided</code>、<code>numa_affinity</code>）。</td><td>默认 <code>schedule_kind::work_stealing</code>。</td></tr>
      <tr><td>aff</td><td><code>affinity_partitioner&amp;</code></td><td>有状态亲和分区器，在多趟循环间固定分片与核的映射。</td><td>要求 <code>locality_affinity_scheduler&lt;S&gt;</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> <code>void</code>。返回前确保所有任务分片执行完毕。</div>
  <div class="throws"><strong>异常：</strong> 当 <code>body</code> 不抛异常时保证 <code>noexcept</code>；否则由 <code>parallel_error_latch</code> 捕获工作线程抛出的首个 C++ 异常或 Herbception 并在汇合线程重新抛出。</div>
</div>
</div>

<h3 id="api-parallel-reduce">4.2 <code>parallel_reduce</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <parallel::scheduler S, typename Value, typename MapRangeFn, typename CombineFn>
[[nodiscard]] inline constexpr Value parallel_reduce(
    S &sched, parallel::blocked_range<std::size_t> range, Value identity,
    MapRangeFn &&map_fn, CombineFn &&combine_fn,
    parallel::schedule_kind kind = parallel::schedule_kind::work_stealing) noexcept;

template <typename Value, typename MapRangeFn, typename CombineFn>
[[nodiscard]] inline Value parallel_reduce(
    parallel::blocked_range<std::size_t> range, Value identity,
    MapRangeFn &&map_fn, CombineFn &&combine_fn,
    parallel::schedule_kind kind = parallel::schedule_kind::work_stealing) noexcept;
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::operations</code> 与 <code>fast_io::parallel</code>（含 <code>parallel_reduce_cpo</code>）。源码：<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="1819">parallel_io.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8376">parallel/impl.h</a>。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code>（<code>scheduler</code>）</td><td>可选显式调度器或线程池引用。</td><td>省略时使用 <code>global_scheduler()</code>。</td></tr>
      <tr><td>range</td><td><code>blocked_range&lt;size_t&gt;</code></td><td>待归约区间与分裂粒度。</td><td>空区间直接返回 <code>identity</code>。</td></tr>
      <tr><td>identity</td><td><code>Value</code></td><td>幺半群单位元，用于初始化各线程槽位累加器。</td><td>空范围时原样返回。</td></tr>
      <tr><td>map_fn</td><td><code>MapRangeFn&amp;&amp;</code></td><td>签名 <code>Value(size_t b, size_t e, Value acc)</code>，将子区间 <code>[b, e)</code> 归约到槽位局部累加值 <code>acc</code>。</td><td>各线程槽位按 <code>hardware_destructive_interference_align</code> 填充以消除伪共享。</td></tr>
      <tr><td>combine_fn</td><td><code>CombineFn&amp;&amp;</code></td><td>满足结合律的二元合并算子 <code>Value(Value a, Value b)</code>，按确定性槽位顺序合并各局部结果。</td><td>当 <code>P &lt;= 1</code> 或 <code>size &lt;= grain</code> 时绕过槽位分配。</td></tr>
      <tr><td>kind</td><td><code>schedule_kind</code></td><td>分片调度策略。</td><td>默认 <code>schedule_kind::work_stealing</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> 合并 <code>identity</code> 与所有子区间结果后的归约值 <code>Value</code>。</div>
  <div class="throws"><strong>异常：</strong> <code>noexcept</code>。</div>
</div>
</div>

<h3 id="api-parallel-transform-reduce">4.3 <code>parallel_transform_reduce</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <parallel::scheduler S, std::random_access_iterator RandomIt, typename T,
          typename ReduceOp, typename TransformOp>
[[nodiscard]] inline constexpr T parallel_transform_reduce(
    S &sched, RandomIt first, RandomIt last, T init,
    ReduceOp reduce_op, TransformOp transform_op) noexcept;

template <std::random_access_iterator RandomIt, typename T,
          typename ReduceOp, typename TransformOp>
[[nodiscard]] inline T parallel_transform_reduce(
    RandomIt first, RandomIt last, T init,
    ReduceOp reduce_op, TransformOp transform_op) noexcept;
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::operations</code> 与 <code>fast_io::parallel</code>（含 <code>parallel_transform_reduce_cpo</code>）。源码：<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8389">parallel/impl.h</a>。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code>（<code>scheduler</code>）</td><td>可选显式调度器引用。</td><td>省略时使用 <code>global_scheduler()</code>。</td></tr>
      <tr><td>first, last</td><td><code>RandomIt</code>（<code>std::random_access_iterator</code>）</td><td>半开输入范围 <code>[first, last)</code>。</td><td>在 <code>if consteval</code>、单线程或 <code>n &lt; 8192</code> 时退回单趟直通循环。</td></tr>
      <tr><td>init</td><td><code>T</code></td><td>初始归约值。</td><td>当 <code>first == last</code> 时直接返回 <code>init</code>。</td></tr>
      <tr><td>reduce_op</td><td><code>ReduceOp</code></td><td>结合律归约函数 <code>T(T, T)</code>。</td><td>同时用于块内累加与跨线程合并。</td></tr>
      <tr><td>transform_op</td><td><code>TransformOp</code></td><td>元素变换函数，作用于每个 <code>*it</code>。</td><td>参数顺序遵循 C++17 <code>std::transform_reduce</code>：<code>reduce_op</code> 在 <code>transform_op</code> 之前。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> 类型为 <code>T</code> 的 <code>reduce_op(init, par_res)</code>。</div>
  <div class="throws"><strong>异常：</strong> <code>noexcept</code>。</div>
</div>
</div>

<h3 id="api-parallel-sort">4.4 <code>parallel_sort</code>（及 <code>parallel_timsort</code> / <code>parallel_qsort</code>）</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <parallel::scheduler S, std::random_access_iterator RandomIt, typename Compare = std::less<>>
inline constexpr void parallel_sort(S &sched, RandomIt first, RandomIt last, Compare comp = {}) noexcept;

template <std::random_access_iterator RandomIt, typename Compare = std::less<>>
inline void parallel_sort(RandomIt first, RandomIt last, Compare comp = {}) noexcept;

template <parallel::scheduler S, std::ranges::random_access_range Rng, typename Compare = std::less<>>
    requires(!std::random_access_iterator<std::remove_cvref_t<Rng>>)
inline constexpr void parallel_sort(S &sched, Rng &&rng, Compare comp = {}) noexcept;

template <std::ranges::random_access_range Rng, typename Compare = std::less<>>
    requires(!std::random_access_iterator<std::remove_cvref_t<Rng>> && !parallel::scheduler<std::remove_cvref_t<Rng>>)
inline void parallel_sort(Rng &&rng, Compare comp = {}) noexcept;
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::operations</code> 与 <code>fast_io::parallel</code>（含 <code>parallel_sort_cpo</code>；显式 <code>parallel_timsort</code> 与 <code>parallel_qsort</code> 拥有完全相同的 4 组重载）。源码：<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="7684">parallel/impl.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8011">L8011</a>。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code>（<code>scheduler</code>）</td><td>可选显式调度器引用。</td><td>省略时使用 <code>global_scheduler()</code>。</td></tr>
      <tr><td>first, last</td><td><code>RandomIt</code>（<code>std::random_access_iterator</code>）</td><td>待原地排序的半开区间 <code>[first, last)</code>。</td><td>对连续 <code>simd_sortable_value</code>（&ge; 4B，升序/降序，<code>N &ge; 256</code>）先做 O(1) 64 对跨步有序度探测：近有序或逆序（<code>inv &le; 10 || inv &ge; 54</code>）分派至 <code>parallel_timsort</code>，其余走 <code>parallel_qsort</code>（基数 + 多 ISA <code>simd_vqsort</code> + 128 桶超标量采样排序 + PDQ）。</td></tr>
      <tr><td>rng</td><td><code>Rng&amp;&amp;</code>（<code>std::ranges::random_access_range</code>）</td><td>支持随机访问的范围对象。</td><td>概念约束避免与迭代器或调度器产生歧义。</td></tr>
      <tr><td>comp</td><td><code>Compare</code></td><td>严格弱序比较谓词 <code>comp(a, b)</code>。</td><td>默认 <code>std::less&lt;&gt;{}</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> <code>void</code>，就地完成排序。</div>
  <div class="throws"><strong>异常：</strong> <code>noexcept</code>。</div>
</div>
</div>

<h3 id="api-parallel-invoke">4.5 <code>parallel_invoke</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <parallel::scheduler S, typename... Fns>
    requires((std::invocable<Fns &> && ...))
inline constexpr void parallel_invoke(S &sched, Fns &&...fns) noexcept;

template <typename FirstFn, typename... RestFns>
    requires(!parallel::scheduler<std::remove_cvref_t<FirstFn>> &&
             std::invocable<FirstFn &> && (std::invocable<RestFns &> && ...))
inline void parallel_invoke(FirstFn &&first_fn, RestFns &&...rest_fns) noexcept;
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::operations</code> 与 <code>fast_io::parallel</code>（含 <code>parallel_invoke_cpo</code>）。源码：<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="7653">parallel/impl.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8367">L8367</a>。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code>（<code>scheduler</code>）</td><td>可选显式调度器引用。</td><td>省略时使用 <code>global_scheduler()</code>。</td></tr>
      <tr><td>fns... (first_fn, rest_fns...)</td><td><code>std::invocable&lt;Fn&amp;&gt;</code> 参数包</td><td>零个或多个无参可调用对象，通过分叉汇合树并发执行。</td><td>支持 C++26 包索引（<code>fns...[I]</code>）二分树形派发；0 个参数为空操作；<code>if consteval</code> 或单线程直接顺序展开。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> <code>void</code>，结构化栅栏确保所有可调用对象完成后返回。</div>
  <div class="throws"><strong>异常：</strong> <code>noexcept</code>。</div>
</div>
</div>

<h3 id="api-parallel-scan">4.6 <code>parallel_inclusive_scan</code> 与 <code>parallel_exclusive_scan</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <parallel::scheduler S, std::random_access_iterator InIt,
          std::random_access_iterator OutIt, typename BinaryOp = std::plus<>>
inline constexpr OutIt parallel_inclusive_scan(
    S &sched, InIt first, InIt last, OutIt d_first, BinaryOp binary_op = {}) noexcept;

template <std::random_access_iterator InIt, std::random_access_iterator OutIt, typename BinaryOp = std::plus<>>
inline OutIt parallel_inclusive_scan(
    InIt first, InIt last, OutIt d_first, BinaryOp binary_op = {}) noexcept;

template <parallel::scheduler S, std::random_access_iterator InIt,
          std::random_access_iterator OutIt, typename T, typename BinaryOp = std::plus<>>
inline constexpr OutIt parallel_exclusive_scan(
    S &sched, InIt first, InIt last, OutIt d_first, T init, BinaryOp binary_op = {}) noexcept;

template <std::random_access_iterator InIt, std::random_access_iterator OutIt, typename T, typename BinaryOp = std::plus<>>
inline OutIt parallel_exclusive_scan(
    InIt first, InIt last, OutIt d_first, T init, BinaryOp binary_op = {}) noexcept;
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::operations</code> 与 <code>fast_io::parallel</code>。源码：<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8450">parallel/impl.h</a>（exclusive）、<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8546">L8546</a>（inclusive）。两者均使用按 <code>hardware_destructive_interference_align</code> 隔离的两趟分块扫描（最多 64 块），原地（<code>d_first == first</code>）与异地输出均安全。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code>（<code>scheduler</code>）</td><td>可选显式调度器引用。</td><td>省略时使用 <code>global_scheduler()</code>。</td></tr>
      <tr><td>first, last</td><td><code>InIt</code>（<code>std::random_access_iterator</code>）</td><td>输入半开区间 <code>[first, last)</code>。</td><td><code>if consteval</code>、<code>P &lt;= 1</code> 或 <code>n &lt; 16384</code> 时退回单趟串行扫描。</td></tr>
      <tr><td>d_first</td><td><code>OutIt</code>（<code>std::random_access_iterator</code>）</td><td>目标输出起始迭代器；可等于 <code>first</code> 进行原地扫描。</td><td>目标缓冲须能容纳 <code>last - first</code> 个元素。</td></tr>
      <tr><td>init</td><td><code>T</code>（仅 exclusive scan）</td><td>排他前缀和的首元素初始种子值（写入 <code>*d_first</code>）。</td><td>需与累加值域相容。</td></tr>
      <tr><td>binary_op</td><td><code>BinaryOp</code></td><td>结合律二元算子 <code>op(acc, elem)</code>。</td><td>默认 <code>std::plus&lt;&gt;{}</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> 指向末元素之后位置的 <code>OutIt</code>（即 <code>d_first + (last - first)</code>）。</div>
  <div class="throws"><strong>异常：</strong> <code>noexcept</code>。</div>
</div>
</div>

<h3 id="api-parallel-find-first">4.7 <code>parallel_find_first</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <parallel::scheduler S, std::random_access_iterator RandomIt, typename Pred>
[[nodiscard]] inline constexpr RandomIt parallel_find_first(
    S &sched, RandomIt first, RandomIt last, Pred pred) noexcept;

template <std::random_access_iterator RandomIt, typename Pred>
[[nodiscard]] inline RandomIt parallel_find_first(
    RandomIt first, RandomIt last, Pred pred) noexcept;
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::operations</code> 与 <code>fast_io::parallel</code>。源码：<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8653">parallel/impl.h</a>。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code>（<code>scheduler</code>）</td><td>可选显式调度器引用。</td><td>省略时使用 <code>global_scheduler()</code>。</td></tr>
      <tr><td>first, last</td><td><code>RandomIt</code>（<code>std::random_access_iterator</code>）</td><td>待检索半开区间 <code>[first, last)</code>。</td><td><code>if consteval</code>、单线程或 <code>n &lt; 4096</code> 时执行顺序查找。</td></tr>
      <tr><td>pred</td><td><code>Pred</code></td><td>一元谓词 <code>bool(elem)</code>。</td><td>工作线程通过原子 <code>best_idx</code> 剪枝大于已知最优下标的分块，并 CAS 更新最小下标，保证确定性返回最靠前的匹配项。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> 首个满足 <code>pred</code> 的元素迭代器；若无匹配则返回 <code>last</code>。</div>
  <div class="throws"><strong>异常：</strong> <code>noexcept</code>。</div>
</div>
</div>

<h3 id="api-parallel-others">4.8 <code>fast_io::parallel</code> 其他配套算法</h3>
<div class="table-wrap">
<table>
  <thead><tr><th>算法名</th><th>签名摘要</th><th>核心机制与源码</th></tr></thead>
  <tbody>
    <tr>
      <td><code>parallel_for_each</code></td>
      <td><code>([sched,] rng, body)</code>，<code>body(elem)</code> 或 <code>body(item, feeder&lt;Item&gt;&amp;)</code></td>
      <td>随机访问范围按粒度切分；输入范围经 <code>basic_task_group</code> 派发；动态 BFS/工作列表采用 64 项线程栈 LIFO 缓冲并每 4 项批量导出（<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8141">parallel/impl.h</a>）。</td>
    </tr>
    <tr>
      <td><code>parallel_merge</code></td>
      <td><code>([sched,] first1, last1, first2, last2, d_first, comp = {})</code></td>
      <td>精确对角线 co-rank 划分，在最多 <code>min(4 * P, 64)</code> 个无锁分片间并行归并（<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8731">parallel/impl.h</a>）。</td>
    </tr>
    <tr>
      <td><code>parallel_pipeline</code></td>
      <td><code>([sched,] max_in_flight, input_stage, transform_stage, output_stage)</code></td>
      <td>双缓冲乒乓异步范围管线，在严格保留 FIFO 序号输出的同时重叠串行 I/O 与多核转换（<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8835">parallel/impl.h</a>）。</td>
    </tr>
    <tr>
      <td><code>parallel_prefix_sum</code></td>
      <td><code>(sched, counts, offsets_out, n)</code></td>
      <td><code>size_t</code> 字节偏移排他前缀和并返回总字节数，支撑 SRP 两趟格式化（<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="183">parallel/impl.h</a>）。</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="srp-io-sharding">5. 与 <code>mnp::parallel*</code> 协同的 SRP I/O 并行分片与格式化</h2>
<p>当端点或参数携带有 <code>mnp::parallel*</code> 意图（见 <a href="#/parallel"><code>mnp::parallel*</code> 指南</a>）时，<code>has_parallel_intent</code> 会在编译期将 Stream (S)、Positioned (P) 与 Region (R) 操作路由至专用分片内核（<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="1600">parallel/impl.h</a>）：</p>
<ul>
  <li><strong>Region (<code>rprint</code>) 与 Positioned (<code>pprint</code>) 两趟前缀和输出（定理 16）</strong>：对于变长格式化（<code>parallel_range</code>、<code>parallel_records</code>），工作线程并发将最多 <code>min(P &times; 4, 128)</code> 个逻辑分片写入受 <code>optimal_slab_bytes</code> 限制的 NUMA 本地 Slab；<code>parallel_prefix_sum</code> 计算各分片的精确互斥位移 <code>O_k = &Sigma;_{j &lt; k} L_j</code>；Pass 2 并行散射拷贝至 <code>[dst_offset + O_k, dst_offset + O_k + L_k)</code>（若对 <code>contiguous_output_region</code> 启用 <code>mnp::parallel_streaming</code> 则使用非临时写指令）。即使工作窃取乱序完成，输出仍与单线程逐字节一致。</li>
  <li><strong>Stream (<code>print</code>) 有界窗口与直通快速路径（定理 17）</strong>：若目标流底层是剩余容量充足的连续缓冲（如 <code>obuffer_view</code>），<code>stream_print_records</code> 直接转入两趟区域写入；否则按有界窗口顺序提交以维持严格流游标顺序。</li>
  <li><strong>分隔符对齐扫描与码点边界转码</strong>：<code>parallel_lines</code> / <code>parallel_lines_ordered</code> 调用 <code>snap_after_delim</code>（<code>__builtin_memchr</code>）将分片切点精确对齐至 <code>delim</code> 之后；<code>parallel_transcode</code> / <code>rtranscode</code> 通过 <code>align_to_codepoint_boundary</code> 在 O(1) 步内对齐 UTF-8/UTF-16 边界，或对 <code>region_block_transcoder</code> 直接按双射位移无草稿并行写入。</li>
  <li><strong>大块拷贝与 9 路传输阈值</strong>：<code>rwrite_all_bytes</code> / <code>rwrite_all</code> 在 <code>&ge; 262144</code> 字节时启用多核拷贝内核（<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="11696">parallel/impl.h</a>），9 路跨模型 <code>*transmit*</code> 同样分片并发；当 <code>P &le; 1</code> 或使用 <code>inline_serial_scheduler</code>（定理 18）时完全跳过 Pass 1 Slab 与前缀和。</li>
</ul>

<h2 id="verified-examples">6. 已编译验证的 C++26 示例</h2>
<p>以下首先展示仓库中的 <a class="src" data-src="examples/0045.parallel/reduce.cc" data-line="1">examples/0045.parallel/reduce.cc</a>：</p>
<script type="text/x-code" data-lang="cpp" data-title="examples/0045.parallel/reduce.cc">
#include <fast_io.h>
#include <cstddef>
#include <cstdint>

namespace par = fast_io::parallel;

std::uint_least64_t sum_on_workers(par::work_stealing_pool &pool, std::size_t count)
{
    return par::parallel_reduce(
        pool, par::blocked_range<std::size_t>{0, count, 2048}, std::uint_least64_t{},
        [](std::size_t first, std::size_t last, std::uint_least64_t sum) noexcept {
            for (auto i{first}; i != last; ++i)
            {
                sum += i;
            }
            return sum;
        },
        [](std::uint_least64_t a, std::uint_least64_t b) noexcept { return a + b; });
}

int main()
{
    par::work_stealing_pool pool{4};
    auto const sum{sum_on_workers(pool, 100000)};
    fast_io::io::println(sum);
    return sum != 4999950000ull;
}
</script>

<p>下方独立完整程序综合演练全部 8 个核心算法、<code>affinity_partitioner</code> 与两趟 SRP <code>rprint</code>，经 GCC 15.2（<code>g++ -std=c++26 -O2 -I include -pthread</code>）实测编译运行：</p>
<script type="text/x-code" data-lang="cpp" data-title="parallel_algorithms_all.cc">
#include <fast_io.h>
#include <array>
#include <cstdint>
#include <vector>

namespace par = fast_io::parallel;
namespace mnp = fast_io::mnp;
namespace io = fast_io::io;

int main()
{
    par::work_stealing_pool pool{4};

    // 1. parallel_for + affinity_partitioner + parallel_reduce + parallel_transform_reduce
    std::vector<std::uint_least64_t> data(100000);
    par::affinity_partitioner aff{};
    par::parallel_for(pool, std::size_t{0}, data.size(), [&](std::size_t i) noexcept {
        data[i] = static_cast<std::uint_least64_t>(i + 1u);
    }, aff);

    auto const sum = par::parallel_reduce(
        pool, par::blocked_range<std::size_t>{0, data.size(), 2048}, std::uint_least64_t{0},
        [&](std::size_t b, std::size_t e, std::uint_least64_t acc) noexcept {
            for (std::size_t i{b}; i != e; ++i)
                acc += data[i];
            return acc;
        },
        [](std::uint_least64_t a, std::uint_least64_t b) noexcept { return a + b; });

    auto const sq_sum = par::parallel_transform_reduce(
        pool, data.begin(), data.begin() + 10000, std::uint_least64_t{0},
        [](std::uint_least64_t a, std::uint_least64_t b) noexcept { return a + b; },
        [](std::uint_least64_t x) noexcept { return x * x; });

    // 2. parallel_inclusive_scan & parallel_exclusive_scan
    std::vector<std::uint_least64_t> small_in(20000, 1u), inc_out(20000), exc_out(20000);
    par::parallel_inclusive_scan(pool, small_in.begin(), small_in.end(), inc_out.begin());
    par::parallel_exclusive_scan(pool, small_in.begin(), small_in.end(), exc_out.begin(), std::uint_least64_t{100});

    // 3. parallel_sort + parallel_find_first + parallel_invoke
    std::vector<std::int_least32_t> vals(32768);
    for (std::size_t i{}; i != vals.size(); ++i)
        vals[i] = static_cast<std::int_least32_t>((vals.size() - i) * 3u);

    std::uint_least64_t left_min{}, right_max{};
    par::parallel_sort(pool, vals);
    par::parallel_invoke(
        pool,
        [&]() noexcept { left_min = static_cast<std::uint_least64_t>(vals.front()); },
        [&]() noexcept { right_max = static_cast<std::uint_least64_t>(vals.back()); });

    auto it = par::parallel_find_first(pool, vals.begin(), vals.end(),
                                       [](std::int_least32_t v) noexcept { return v >= 90000; });

    // 4. 通过 mnp::parallel + mnp::parallel_range 执行 SRP 区域并行格式化输出
    std::array<int, 6> items{3, 1, 4, 1, 5, 9};
    char reg_buf[64]{};
    fast_io::oregion_view reg{reg_buf, sizeof(reg_buf)};
    auto const end_off = io::rprint(
        mnp::parallel(pool, reg), 0u,
        mnp::parallel_range(items, 8u, [](auto &sink, int v) {
            io::print(sink, v, ",");
        }));

    io::println("sum=", sum,
                " sq_sum_10k=", sq_sum,
                " inc_last=", inc_out.back(),
                " exc_first=", exc_out.front(),
                " exc_last=", exc_out.back(),
                " min=", left_min,
                " max=", right_max,
                " find_idx=", (it - vals.begin()),
                " rprint=", mnp::strvw(reg_buf, reg_buf + end_off));
    return 0;
}
</script>
<script type="text/x-code" data-lang="text" data-title="实测输出 (g++ -std=c++26 -O2 -I include -pthread)">
sum=5000050000 sq_sum_10k=333383335000 inc_last=20000 exc_first=100 exc_last=20099 min=3 max=98304 find_idx=29999 rprint=3,1,4,1,5,9,
</script>
`
});
