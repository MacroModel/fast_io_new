FIO.page('zh-CN', 'tut-parallel', {
  title: '并行 I/O 与多线程调度',
  lead: '借助 work_stealing_pool、mnp::parallel(pool, target)、parallel_for、parallel_reduce 与向量化排序，将格式化、批量拷贝与归约扩展到多核 CPU。',
  badges: [
    { text: '用户指南', kind: 'info' },
    { text: 'mnp::parallel', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="overview">1. fast_io 中的两种并行用法</h2>
<p><code>fast_io</code> 基于统一的工作窃取线程池 <code>fast_io::parallel::work_stealing_pool</code>，为用户提供两条清晰易用的多核扩展路径：</p>
<ul>
  <li><strong>并行 I/O 包装器（<code>mnp::parallel*</code>）：</strong> 在 <code>io::rprint</code>、<code>io::pprint</code> 或 <code>io::rrtransmit</code> 中用 <code>mnp::parallel(pool, target)</code> 或 <code>mnp::parallel_streaming(pool, target)</code> 包装区域、文件或负载描述符。多个工作线程会并发完成格式化，并按严格确定性偏移落盘或写入内存，绝不会交叉混行。</li>
  <li><strong>并行算法与向量化排序（<code>fast_io::parallel::*</code>）：</strong> 直接在同一线程池上运行 <code>parallel_for</code>、<code>parallel_reduce</code>、<code>parallel_sort</code>、<code>simd_timsort</code> 与 <code>simd_vqsort</code>，无需再额外引入第二套线程框架。</li>
</ul>

<h2 id="interactive-demo">2. 交互式工作窃取与布局演示</h2>
<p>调节下方的线程池线程数、调度策略和任务粒度参数，观察工作窃取队列如何均衡负载，并保持输出字节与单线程完全一致：</p>
<div class="fio-widget" data-widget="parallel-anim" data-config='{"pool":8,"hint":"parallel","grain":2}'></div>

<h2 id="pool-and-hints">3. 线程池与端点包装器</h2>

<h3 id="api-pool-wrappers">3.1 <code>work_stealing_pool</code> 与 <code>mnp::parallel*</code> 包装器</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::parallel::work_stealing_pool pool{4};

auto n1 = fast_io::io::rprint(fast_io::mnp::parallel(pool, reg), 0u, payload);
auto n2 = fast_io::io::rprint(fast_io::mnp::parallel_static(pool, reg, 64u), 0u, payload);
auto n3 = fast_io::io::rprint(fast_io::mnp::parallel_grained(pool, 64u, reg), 0u, payload);
auto n4 = fast_io::io::rprint(fast_io::mnp::parallel_streaming(pool, reg), 0u, payload);

fast_io::parallel::affinity_partitioner part;
auto n5 = fast_io::io::rprint(fast_io::mnp::parallel_affinity(pool, part, reg), 0u, payload);
auto n6 = fast_io::io::rprint(fast_io::mnp::parallel_numa(pool, 0u, reg), 0u, payload);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类型</th><th>传入规则</th><th>默认值与说明</th></tr></thead>
    <tbody>
      <tr><td><code>requested_threads</code></td><td><code>std::size_t</code></td><td><code>work_stealing_pool</code> 的工作线程数。传入 <code>1</code> 表示单线程执行。</td><td><code>0u</code> 自动探测硬件 CPU 核心数。</td></tr>
      <tr><td><code>pool</code> / <code>sched</code></td><td><code>work_stealing_pool&amp;</code></td><td>可选的线程池引用；省略首个参数则默认使用全局共享线程池。</td><td>在被包装的 I/O 操作完成前必须保持存活。</td></tr>
      <tr><td><code>target</code></td><td>内存区域、文件或内层包装器</td><td>传给 <code>mnp::parallel*</code> 的目标端点。</td><td>注意在 <code>parallel_grained</code> 中 <code>grain</code> 位于 <code>target</code> 之前。</td></tr>
      <tr><td><code>grain</code></td><td><code>std::size_t</code></td><td>每个子任务切分停止前的最小条目数或字节粒度。</td><td>传 <code>0u</code> 时由 <code>fast_io</code> 自动选择缓存友好的默认粒度。</td></tr>
      <tr><td><code>part</code></td><td><code>affinity_partitioner&amp;</code></td><td>记录上一次分片与工作线程的绑定关系，使连续多轮迭代复用 L1/L2 缓存行。</td><td>在循环或连续帧处理中复用同一个 <code>part</code> 对象。</td></tr>
      <tr><td><code>numa_node</code></td><td><code>std::size_t</code></td><td><code>parallel_numa</code> 的从零开始的 NUMA 节点索引。</td><td>单路处理器环境下自动安全回退。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> 每个 <code>mnp::parallel*</code> 辅助函数都返回轻量级包装器，可直接送入 <code>io::rprint</code>、<code>io::pprint</code>、<code>io::print</code>、<code>io::scan</code> 或 <code>io::*transmit*</code>。在大块连续输出区域上，<code>mnp::parallel_streaming</code> 会采用绕过缓存的非临时存储写指令以降低缓存污染。</div>
</div>
</div>

<h3 id="api-descriptors">3.2 并行区间、记录与填充描述符</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 并发格式化随机访问区间中的每个元素：
// 注意：回调第一个参数必须按引用接收 auto &sink！
auto d1 = fast_io::mnp::parallel_range(items, 16u, [](auto &sink, auto const &elem) {
	fast_io::io::print(sink, elem, '\n');
});

// 按下标 [0, count) 并发生成多条记录：
auto d2 = fast_io::mnp::parallel_records(1000u, 16u, [](auto &sink, std::size_t idx) {
	fast_io::io::print(sink, "id=", idx, '\n');
});

// 并行填充指定字节数：
auto d3 = fast_io::mnp::parallel_fill(std::byte{'#'}, 4096u);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类型</th><th>传入规则</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>items</code> / <code>first, last</code></td><td>随机访问区间或一对迭代器</td><td><code>parallel_range</code> 中待由多个线程并发格式化的元素序列。</td><td>输出字节顺序严格与 <code>[begin, end)</code> 一致。</td></tr>
      <tr><td><code>item_count</code></td><td><code>std::size_t</code></td><td><code>parallel_records</code> 需要生成的逻辑记录总数（下标 <code>0 .. item_count - 1</code>）。</td><td>传 <code>0u</code> 即空操作。</td></tr>
      <tr><td><code>max_bytes_per_item</code></td><td><code>std::size_t</code></td><td>单条记录格式化后的最大字节数估计上限。</td><td>请设置安全余量（例如 <code>16u</code> 或 <code>64u</code>），保证每个分片暂存缓冲不越界。</td></tr>
      <tr><td><code>fn</code></td><td>可调用对象</td><td><code>[](auto &amp;sink, elem)</code> 或 <code>[](auto &amp;sink, std::size_t idx)</code>。务必按引用传入 <code>sink</code>。</td><td>若按值写成 <code>auto sink</code>，只会修改局部副本并导致输出长度为 0！</td></tr>
      <tr><td><code>byte_val, count</code></td><td><code>std::byte</code>, <code>std::size_t</code></td><td><code>parallel_fill</code> 的填充字节值与总字节数。</td><td>大内存清零或初始化时建议与 <code>mnp::parallel_streaming</code> 搭配。</td></tr>
    </tbody>
  </table>
</div>
</div>

<h2 id="algorithms">4. <code>parallel_for</code>、<code>parallel_reduce</code> 与向量化排序</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
namespace par = fast_io::parallel;

// 1. 下标循环或 blocked_range 区间循环：
par::parallel_for(pool, std::size_t{0}, n, [&](std::size_t i) noexcept { /* ... */ });
par::parallel_for(pool, par::blocked_range<std::size_t>{0, n, 1024},
				  [&](std::size_t b, std::size_t e, std::size_t worker_id) noexcept { /* ... */ });

// 2. 基于 blocked_range 的并行归约：
auto total = par::parallel_reduce(
	pool, par::blocked_range<std::size_t>{0, n, 2048}, std::uint_least64_t{0},
	[](std::size_t b, std::size_t e, std::uint_least64_t acc) noexcept { /* fold [b, e) */ return acc; },
	[](std::uint_least64_t x, std::uint_least64_t y) noexcept { return x + y; });

// 3. 多指令集向量化排序（单线程与并行）：
fast_io::operations::simd_vqsort(vec);          // 适合随机或无序大数组
fast_io::operations::simd_timsort(vec);         // 适合局部有序或多有序片段数组
par::parallel_sort(pool, vec);                  // 自动在 parallel_timsort 与 parallel_qsort 间择优
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类型</th><th>传入规则</th><th>默认值与说明</th></tr></thead>
    <tbody>
      <tr><td><code>pool</code></td><td><code>work_stealing_pool&amp;</code></td><td>可选的首个线程池参数；省略则使用全局调度器。</td><td>所有并行算法均在完成后再返回调用者。</td></tr>
      <tr><td><code>first, last</code> / <code>range</code></td><td>整数上下界或 <code>blocked_range&lt;size_t&gt;{first, last, grain}</code></td><td>需要切分给多线程处理的半开区间 <code>[first, last)</code>。</td><td><code>blocked_range</code> 中的 <code>grain</code> 默认值为 <code>1u</code>。</td></tr>
      <tr><td><code>body</code></td><td>可调用对象</td><td>下标形式接受 <code>(Index i)</code>；分块形式接受 <code>(size_t b, size_t e, size_t wid)</code> 或 <code>(blocked_range)</code>。</td><td>请保证各切片只写彼此互不重叠的数据。</td></tr>
      <tr><td><code>identity</code></td><td>归约值类型 <code>V</code></td><td><code>parallel_reduce</code> 的归约初值/幺元（例如 <code>0</code>）。</td><td>当输入区间为空时直接原样返回该值。</td></tr>
      <tr><td><code>map_fn, combine_fn</code></td><td>可调用对象</td><td><code>map_fn(b, e, acc)</code> 折叠单个分片；<code>combine_fn(a, b)</code> 合并各线程局部结果。</td><td><code>combine_fn</code> 必须满足结合律。</td></tr>
      <tr><td><code>rng</code> / <code>first, last</code>, <code>comp</code></td><td>随机访问区间或迭代器及比较器</td><td>传给 <code>simd_vqsort</code>、<code>simd_timsort</code> 或 <code>parallel_sort</code> 的原地排序目标。</td><td><code>comp</code> 默认为 <code>std::less&lt;&gt;{}</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> <code>parallel_for</code> 与所有排序算法均返回 <code>void</code>；<code>parallel_reduce</code> 返回最终归约结果 <code>V</code>。</div>
</div>
</div>

<h2 id="verified-example">5. 完整可编译示例（C++26）</h2>
<p>使用 <code>g++ -std=c++26 -O2 -I include -pthread</code> 编译并运行成功：</p>
<script type="text/x-code" data-lang="cpp" data-title="parallel_guide_demo.cc">
#include <array>
#include <cstddef>
#include <cstdint>
#include <string_view>
#include <vector>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace par = fast_io::parallel;

int main()
{
	par::work_stealing_pool pool{4};

	// 1. 对 [0, 8) 执行 parallel_for
	std::array<std::uint_least32_t, 8> squares{};
	par::parallel_for(pool, std::size_t{0}, squares.size(), [&](std::size_t i) noexcept {
		squares[i] = static_cast<std::uint_least32_t>((i + 1u) * (i + 1u));
	});

	// 2. 基于 blocked_range 执行 parallel_reduce
	auto sum_sq = par::parallel_reduce(
		pool, par::blocked_range<std::size_t>{0, squares.size(), 2}, std::uint_least64_t{0},
		[&](std::size_t b, std::size_t e, std::uint_least64_t acc) noexcept {
			for (std::size_t i{b}; i != e; ++i)
				acc += squares[i];
			return acc;
		},
		[](std::uint_least64_t a, std::uint_least64_t b) noexcept { return a + b; });

	// 3. mnp::parallel(pool, region) 配合 mnp::parallel_range（注意 auto &sink 按引用接收）
	char out_buf[64]{};
	fast_io::oregion_view out_reg{out_buf, sizeof(out_buf)};
	auto n_written = io::rprint(
		mnp::parallel(pool, out_reg), 0u,
		mnp::parallel_range(squares, 8u, [](auto &sink, std::uint_least32_t v) {
			io::print(sink, "[", v, "]");
		}));

	// 4. mnp::parallel_streaming 配合 mnp::parallel_fill
	std::array<char, 16> fill_buf{};
	fast_io::oregion_view fill_reg{fill_buf.data(), fill_buf.size()};
	auto n_fill = io::rprint(mnp::parallel_streaming(pool, fill_reg), 0u,
							 mnp::parallel_fill(std::byte{'#'}, 16u));

	// 5. simd_vqsort、simd_timsort 与 parallel_sort
	std::vector<std::uint_least32_t> rnd{42, 7, 99, 13, 5, 81, 1, 64};
	fast_io::operations::simd_vqsort(rnd);
	std::vector<std::uint_least32_t> nearly{1, 2, 3, 5, 4, 6, 7, 8};
	fast_io::operations::simd_timsort(nearly);
	std::vector<std::uint_least32_t> big{30, 10, 50, 20, 40};
	par::parallel_sort(pool, big);

	io::println("sum_sq=", sum_sq,
				" n_written=", n_written,
				" out=", std::string_view{out_buf, n_written},
				" fill=", std::string_view{fill_buf.data(), n_fill},
				" vq0=", rnd.front(),
				" tim=", mnp::rgvw(nearly, ","),
				" ps=", mnp::rgvw(big, ","));
}
</script>
<script type="text/x-code" data-lang="text" data-title="实测输出 (g++ -std=c++26 -O2 -pthread)">
sum_sq=204 n_written=29 out=[1][4][9][16][25][36][49][64] fill=################ vq0=1 tim=1,2,3,4,5,6,7,8 ps=10,20,30,40,50
</script>

<h2 id="pitfalls">6. 常见陷阱</h2>
<ul>
  <li><strong>在 <code>parallel_range</code> 中按值接收 <code>sink</code>：</strong> 写成 <code>[](auto sink, T v)</code> 只会把内容写进临时副本，最终输出长度变成 0 字节。请始终写为 <code>[](auto &amp;sink, T v)</code>。</li>
  <li><strong>线程池生命周期过短：</strong> 若将 <code>mnp::parallel(pool, target)</code> 与 <code>mnp::async</code> 组合使用，务必确保 <code>pool</code> 在 <code>.get()</code> 或 <code>co_await</code> 彻底完成后才销毁。</li>
  <li><strong>过度并行极小循环：</strong> 对于仅有数百次简单操作的小数据集，线程池调度收益为负；当线程数为 1 或工作量极小时 <code>fast_io</code> 会自动退化为直接内联执行。</li>
</ul>

<div class="callout note">
  <p class="callout-title">想了解底层实现原理？</p>
  <p>可阅读开发者文档中的 <a href="#/parallel">并行指示器 mnp::parallel*</a> 与 <a href="#/parallel-algorithms">工作窃取调度器、NUMA 与并行算法</a>，查看两阶段前缀和偏移计算、Chase-Lev 队列以及缓存预算切分实现细节。</p>
</div>
`
});
