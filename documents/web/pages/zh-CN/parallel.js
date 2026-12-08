FIO.page('zh-CN', 'parallel', {
  title: '多线程指示器 (mnp::parallel*)',
  lead: 'fast_io 如何把端点执行策略指示器（fast_io::mnp::parallel*）与线程池调度器（fast_io::parallel）解耦，并逐一详解每个并行指示器及负载描述符参数的精确语义。',
  badges: [
    { kind: 'info', text: '两趟前缀和并行输出' },
    { kind: 'ok', text: 'P≤1 零开销退回单线程' }
  ],
  html: String.raw`
<div class="callout note"><strong>在业务代码中使用 fast_io？</strong>请先查阅用户指南：<a href="#/tut-parallel">并行 I/O 与多线程调度</a></div>
<h2 id="role">1. 架构定位：为什么需要独立的多线程层与并行指示器</h2>
<p>在 <code>fast_io</code> 中，多线程概念被严格隔离在顺序流层之外，承担两项核心职责：</p>
<ol>
  <li><strong>支撑用户态异步 I/O</strong>：在缺乏原生内核提交环的平台或阻塞式设备句柄上，由共享的 <code>work_stealing_pool</code> 承担异步任务分发与弹性阻塞补偿，避免按请求创建操作系统线程（参见 <a href="#/async-backends">OS 级异步环 vs 用户态并行异步</a>）。</li>
  <li><strong>并行格式化、转码与区域写出</strong>：通过 <code>mnp::parallel*</code> 指示器配合并行负载描述符（<code>mnp::parallel_range</code>、<code>parallel_fill</code>、<code>parallel_pipeline</code> 等），<code>io::rprint</code> / <code>pprint</code> / <code>rrtransmit</code> 在多核间并行计算并精确按前缀和落盘，输出结果与单线程逐字节完全一致（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="2256">parallel_io.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="9325">parallel/impl.h</a>）。</li>
</ol>

<h2 id="interactive-anim">2. 深度动画：工作窃取、3 级拓扑窃取与两趟前缀和</h2>
<p>拖动工作线程数 <code>P</code>（试着设为 <code>P = 1</code> 观察单线程零开销直通路径）、切换调度策略提示、修改输入序列与粒度 <code>grain</code>，单步跟踪递归分裂、CCX &rarr; NUMA &rarr; Remote 三级窃取及互斥偏移前缀和落盘：</p>
<div class="fio-widget" data-widget="parallel-anim" data-config='{"pool":8,"hint":"parallel","grain":2}'></div>

<h2 id="endpoint-hints">3. 端点指示器（<code>mnp::parallel*</code> 逐参数详表）</h2>
<p>每个端点指示器均提供两套重载：默认绑定全局池 <code>fast_io::parallel::global_scheduler()</code>，或显式接收任意满足 <code>fast_io::parallel::scheduler</code> 概念的调度器引用 <code>S &amp;sched</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="2256">parallel_io.h</a>）。</p>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T>
[[nodiscard]] inline constexpr auto parallel(T &&value) noexcept;

template <fast_io::parallel::scheduler S, typename T>
[[nodiscard]] inline constexpr auto parallel(S &sched, T &&value) noexcept;
</script>
<div class="api-body">
  <p>默认动态工作窃取策略（<code>schedule_kind::work_stealing</code>）。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code>（<code>parallel::scheduler</code>）</td><td>可选显式线程池或调度器实例引用（如 <code>work_stealing_pool</code>）。</td><td>省略时自动绑定 <code>global_scheduler()</code>。</td></tr>
      <tr><td>value</td><td><code>T&amp;&amp;</code>（未被并行包装过的对象）</td><td>目标端点（如 <code>oregion_view</code>、<code>posix_file</code>）或已被 <code>mnp::async</code> / <code>mnp::tx::*</code> 包裹的端点。</td><td>左值按引用借用，右值按移动捕获。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> <code>basic_parallel_hint&lt;S* | default_scheduler_tag, T&gt;</code>。</div>
  <div class="throws"><strong>异常：</strong> 保证 <code>noexcept</code>。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T>
[[nodiscard]] inline constexpr auto parallel_static(T &&value, std::size_t grain = 0u) noexcept;
template <fast_io::parallel::scheduler S, typename T>
[[nodiscard]] inline constexpr auto parallel_static(S &sched, T &&value, std::size_t grain = 0u) noexcept;

template <typename T>
[[nodiscard]] inline constexpr auto parallel_grained(std::size_t grain, T &&value) noexcept;
template <fast_io::parallel::scheduler S, typename T>
[[nodiscard]] inline constexpr auto parallel_grained(S &sched, std::size_t grain, T &&value) noexcept;

template <typename T>
[[nodiscard]] inline constexpr auto parallel_streaming(T &&value, std::size_t grain = 0u) noexcept;
template <fast_io::parallel::scheduler S, typename T>
[[nodiscard]] inline constexpr auto parallel_streaming(S &sched, T &&value, std::size_t grain = 0u) noexcept;
</script>
<div class="api-body">
  <p>静态均衡切分、显式粒度控制与非时态绕过缓存流式写出指示器。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code>（<code>parallel::scheduler</code>）</td><td>可选显式调度器或线程池引用。</td><td>省略时使用 <code>global_scheduler()</code>。</td></tr>
      <tr><td>value</td><td><code>T&amp;&amp;</code></td><td>要装饰的端点或操作数。</td><td>注意 <code>parallel_grained</code> 中 <code>grain</code> 参数位于 <code>value</code> 之前！</td></tr>
      <tr><td>grain</td><td><code>std::size_t</code></td><td>每个叶子分片的最小元素数/字节数；低于该阈值不再继续分裂（类似 OpenMP <code>schedule(static, grain)</code>）。</td><td><code>0u</code> 表示依据 L2/SMT 缓存预算自动计算最优粒度。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> 分别构造 <code>schedule_kind::static_balanced</code>、<code>work_stealing</code> + <code>grain</code>、或开启非时态存储（<code>prefer_non_temporal = true</code>）的 <code>basic_parallel_hint</code>。</div>
  <div class="throws"><strong>异常：</strong> <code>noexcept</code>。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T>
[[nodiscard]] inline constexpr auto parallel_affinity(
    fast_io::parallel::affinity_partitioner &part, T &&value, std::size_t grain = 0u) noexcept;
template <fast_io::parallel::scheduler S, typename T>
[[nodiscard]] inline constexpr auto parallel_affinity(
    S &sched, fast_io::parallel::affinity_partitioner &part, T &&value, std::size_t grain = 0u) noexcept;

template <typename T>
[[nodiscard]] inline constexpr auto parallel_numa(std::size_t numa_node, T &&value) noexcept;
template <fast_io::parallel::scheduler S, typename T>
[[nodiscard]] inline constexpr auto parallel_numa(S &sched, std::size_t numa_node, T &&value) noexcept;
</script>
<div class="api-body">
  <p>硬件缓存与 NUMA 拓扑亲和指示器。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>part</td><td><code>parallel::affinity_partitioner&amp;</code></td><td>有状态亲和分区器，记录各分片上次运行的线程槽位，使重复迭代命中热 L1/L2 缓存。</td><td>其生命周期必须覆盖整个操作。</td></tr>
      <tr><td>numa_node</td><td><code>std::size_t</code></td><td>零基目标 NUMA 节点索引，将任务派发与 Slab 内存分配固定到指定插槽。</td><td>内部以 <code>-1</code> 表示不限制节点。</td></tr>
      <tr><td>grain</td><td><code>std::size_t</code></td><td>可选显式分片粒度。</td><td>默认 <code>0u</code> 自动调优。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> 带 <code>schedule_kind::numa_affinity</code> 选项的 <code>basic_parallel_hint</code>。</div>
  <div class="throws"><strong>异常：</strong> <code>noexcept</code>。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <fast_io::parallel::backend B>
[[nodiscard]] inline constexpr auto parallel_enter(B &backend) noexcept;

template <fast_io::parallel::backend B>
[[nodiscard]] inline constexpr auto parallel_global_enter(B &backend) noexcept;
</script>
<div class="api-body">
  <p>置于打印参数流中的执行后端切换标记（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="2270">parallel_io.h</a>）。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>backend</td><td><code>B&amp;</code>（<code>parallel::backend</code>）</td><td>后端调度器令牌（原生池、TBB、OpenMP 或自定义 CPO）。<code>parallel_enter</code> 作用于本次调用的后续参数；<code>parallel_global_enter</code> 同时切换全局默认后端。</td><td>不输出任何字符（<code>print_reserve_size == 0</code>）。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> <code>basic_parallel_enter_marker&lt;B*, PersistGlobal&gt;</code>。</div>
  <div class="throws"><strong>异常：</strong> <code>noexcept</code>。</div>
</div>
</div>

<h2 id="range-descriptors">4. 并行负载描述符（<code>mnp::parallel_*</code> 全参数目录）</h2>
<p>作为格式化实参传给 <code>io::rprint</code>、<code>io::pprint</code>、<code>io::print</code> 或 <code>io::scan</code>（<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="9325">parallel/impl.h</a>）：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>描述符构造器</th><th>全部参数及作用说明</th></tr></thead>
  <tbody>
    <tr>
      <td><code>parallel_range(first, last, max_bytes_per_item, fn)</code><br><code>parallel_range(rng, max_bytes_per_item, fn)</code></td>
      <td><code>first, last</code>（随机访问迭代器）或 <code>rng</code>（随机访问范围）；<code>max_bytes_per_item</code>（单元素字节预估/上限，如 <code>16u</code>）；<code>fn(sink, elem)</code> 元素格式化回调。</td>
    </tr>
    <tr>
      <td><code>parallel_records&lt;Char&gt;(item_count, max_bytes_per_item, fn)</code></td>
      <td><code>item_count</code>（逻辑记录总数 <code>0..item_count-1</code>）；<code>max_bytes_per_item</code>；<code>fn(sink, index)</code> 按索引格式化回调。</td>
    </tr>
    <tr>
      <td><code>parallel_fill(byte_val, count)</code></td>
      <td><code>byte_val</code>（填充字节 <code>std::byte</code>）；<code>count</code>（总填充字节数 <code>size_t</code>，大内存自动启用多核 SIMD/非时态存储）。</td>
    </tr>
    <tr>
      <td><code>parallel_scatter(specs, count)</code> / <code>(rng)</code></td>
      <td><code>specs</code>（<code>region_copy_spec const*</code>，每项含 <code>{src, dst_offset, len}</code>）与数量 <code>count</code>，或连续容器 <code>rng</code>。</td>
    </tr>
    <tr>
      <td><code>parallel_lines(scan_fn, delim = '\n')</code><br><code>parallel_lines_ordered(parse_fn, commit_fn, delim)</code></td>
      <td><code>scan_fn(shard)</code> 或并行 <code>parse_fn(shard)</code> + 保序 <code>commit_fn(parsed)</code>；<code>delim</code>（换行分隔字节 <code>std::byte</code>，工作线程自动对齐行边界）。</td>
    </tr>
    <tr>
      <td><code>parallel_chunks(chunk_bytes, chunk_fn)</code></td>
      <td><code>chunk_bytes</code>（目标分块字节大小）；<code>chunk_fn(chunk_idx, span)</code> 分块处理回调。</td>
    </tr>
    <tr>
      <td><code>parallel_feeder_print&lt;Item, Char&gt;(seeds, max_bytes, body_fn)</code></td>
      <td><code>seeds</code>（初始种子范围）；<code>max_bytes</code>（单项输出字节上限）；<code>body_fn(item, feeder, sink)</code> 支持在执行期间动态向 <code>feeder</code> 投递新任务。</td>
    </tr>
    <tr>
      <td><code>parallel_transcode(engine, payload)</code></td>
      <td><code>engine</code>（有界转码器如 <code>utf8_to_utf16</code>）；<code>payload</code>（源数据范围，多线程分片转码并对齐 UTF 码点边界）。</td>
    </tr>
    <tr>
      <td><code>parallel_pipeline(max_in_flight, in_st, xf_st[, out_st])</code></td>
      <td><code>max_in_flight</code>（最大在途令牌数）；阶段由 <code>serial_in_order(fn)</code>、<code>serial_out_of_order(fn)</code> 或 <code>parallel_stage(fn)</code> 包装组合。</td>
    </tr>
  </tbody>
</table>
</div>
`
});
