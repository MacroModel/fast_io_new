FIO.page('zh-CN', 'tut-combining', {
  title: '组合异步、并行与事务',
  lead: '在文件或内存区域上按任意嵌套顺序叠加 mnp::async、mnp::parallel(pool, ...) 与 mnp::tx::*，并将并行计算结果串联至持久化 WAL 提交。',
  badges: [
    { text: '用户指南', kind: 'info' },
    { text: 'async × parallel × tx', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="stacking">1. 任意顺序叠加三轴包装器</h2>
<p>在 <code>fast_io</code> 中，执行时机（<code>mnp::async</code>）、多核线程池调度（<code>mnp::parallel</code>）以及原子性与持久化保障（<code>mnp::tx::*</code>）是彼此正交的三条轴线，调用者无需死记固定包装顺序：</p>
<ul>
  <li><code>mnp::async(mnp::parallel(pool, mnp::tx::atomic_record(reg)))</code></li>
  <li><code>mnp::tx::atomic_record(mnp::parallel(pool, mnp::async(reg)))</code></li>
  <li><code>mnp::parallel(pool, mnp::async(mnp::tx::atomic_record(reg)))</code></li>
</ul>
<p>这三种嵌套写法具备完全一致的语义：由线程池并发格式化各部分输出、在写入目标内存前校验边界是否越界、并返回可通过 <code>.get()</code> 或 <code>co_await</code> 驱动的异步任务。多个内层事务标志（如 <code>mnp::tx::dsync</code> 与 <code>mnp::tx::atomic_record</code>）同样支持任意顺序组合。</p>

<h2 id="interactive-demo">2. 交互式三轴组合流水线演示</h2>
<p>在下方动画中切换 <code>mnp::async</code>、<code>mnp::parallel(pool)</code> 和 <code>mnp::tx</code> 开关、轮换包装器嵌套顺序或触发越界故障，观察各个执行阶段如何联动响应：</p>
<div class="fio-widget" data-widget="combo-anim" data-config='{"mode":"region","async":true,"parallel":true,"tx":true}'></div>

<h2 id="parameters">3. 组合调用与参数选择</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 区域流水线：并行格式化 + 异步执行 + 越界全回滚保护
auto bytes_out = fast_io::io::rprint(
	fast_io::mnp::async(fast_io::mnp::parallel(pool, fast_io::mnp::tx::atomic_record(reg))),
	0u, "[10]", "[20]", "[30]", "[40]").get();

// 定位文件流水线：异步 + 仅数据落盘屏障
auto file_end = fast_io::io::pprint(
	fast_io::mnp::async(fast_io::mnp::tx::dsync(file)),
	0, std::string_view{buf, bytes_out}).get();
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数 / 包装器</th><th>类型</th><th>传入规则</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>pool</code></td><td><code>fast_io::parallel::work_stealing_pool&amp;</code></td><td>传给 <code>mnp::parallel(pool, ...)</code> 的工作窃取线程池。</td><td>在 <code>.get()</code> 或 <code>co_await</code> 彻底结束前必须保证 <code>pool</code> 存活。</td></tr>
      <tr><td><code>reg</code> / <code>file</code></td><td><code>oregion_view</code>、<code>native_file</code> 等</td><td><code>rprint</code> 使用的内存区域或 <code>pprint</code> 使用的可定位文件。</td><td>切勿对同一轴线重复包装两层（例如不要嵌套两层 <code>mnp::async</code>）。</td></tr>
      <tr><td><code>offset</code></td><td><code>std::size_t</code> (R) / <code>intfpos_t</code> (P) 或锚点</td><td>目标起始偏移。<code>rprint</code> 仅允许 <code>beg(&ge; 0)</code> 与 <code>end(&le; 0)</code>；<code>pprint</code> 还支持不移动游标的 <code>cur(n)</code>。</td><td>区域调用传入 <code>cur</code> 会在编译期直接报错。</td></tr>
      <tr><td><code>mode</code>（<code>pcommit_batch</code>）</td><td><code>fast_io::tx::durability_mode</code></td><td>WAL 批提交的落盘强度（例如 <code>durability_mode::data_only</code>）。</td><td><code>pcommit_batch</code> 与 <code>rcommit_batch</code> 默认值均为 <code>none</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> 只要组合栈中包含 <code>mnp::async</code>，<code>io::rprint</code> 即返回 <code>task&lt;std::size_t&gt;</code>，<code>io::pprint</code> 即返回 <code>task&lt;intfpos_t&gt;</code>；调用 <code>.get()</code> 即可获得最终写入后的字节偏移。</div>
</div>
</div>

<h2 id="recipes">4. 常见负载推荐组合方式</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>典型任务</th><th>推荐包装组合</th><th>优势</th></tr></thead>
  <tbody>
    <tr><td>在内存中并发安全格式化大记录且不阻塞主线程</td><td><code>mnp::async(mnp::parallel(pool, mnp::tx::atomic_record(reg)))</code></td><td>多核并行格式化、越界零脏写、异步任务句柄可等待。</td></tr>
    <tr><td>按显式偏移将持久化日志写入文件</td><td><code>mnp::async(mnp::tx::dsync(file))</code></td><td>不改变文件流当前游标位置，将异步定位写入与数据落盘融合执行。</td></tr>
    <tr><td>计算并行校验和并封入 WAL 事务帧</td><td><code>parallel_reduce</code> &rarr; <code>tx::write_batch</code> &rarr; <code>pcommit_batch</code></td><td>把多核 CPU 归约阶段与带 CRC32C 校验的 WAL 落盘阶段清晰解耦。</td></tr>
    <tr><td>控制台输出少量标量日志</td><td>普通 <code>io::println(val)</code></td><td>少量标量无需承担线程池调度与协程帧构建开销。</td></tr>
  </tbody>
</table>
</div>

<h2 id="verified-example">5. 完整三阶段实战流水线（C++26）</h2>
<p>下方完整程序验证了三轴任意嵌套顺序等价性、溢出零脏写回滚，并串起“并行区域格式化 &rarr; <code>parallel_reduce</code> 字节累加校验 &rarr; 异步持久化定位落盘 &rarr; CRC32C 校验 WAL 批提交与读回校验”全流程。通过 <code>g++ -std=c++26 -O2 -I include -pthread</code> 编译运行验证：</p>
<script type="text/x-code" data-lang="cpp" data-title="combining_pipeline.cc">
#include <cstddef>
#include <cstdint>
#include <functional>
#include <string_view>
#include <vector>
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

	// 1. 任意包装顺序产生完全一致的输出字节与越界保护语义
	alignas(16) char buf1[64]{};
	alignas(16) char buf2[64]{};
	fast_io::oregion_view reg1{buf1, sizeof(buf1)};
	fast_io::oregion_view reg2{buf2, sizeof(buf2)};

	auto n1 = io::rprint(mnp::async(mnp::parallel(pool, mnp::tx::atomic_record(reg1))),
						 0u, "[10]", "[20]", "[30]", "[40]").get();
	auto n2 = io::rprint(mnp::tx::atomic_record(mnp::parallel(pool, mnp::async(reg2))),
						 0u, "[10]", "[20]", "[30]", "[40]").get();

	// 2. 越界时整批回滚（一个字节都不会被改写）
	alignas(16) char tiny_buf[8]{'#','#','#','#','#','#','#','#'};
	fast_io::oregion_view tiny_reg{tiny_buf, sizeof(tiny_buf)};
	bool overflow_caught{};
	try
	{
		(void)io::rprint(mnp::async(mnp::parallel(pool, mnp::tx::atomic_record(tiny_reg))),
						 0u, "[10]", "[20]", "[30]").get();
	}
	catch (...)
	{
		overflow_caught = true;
	}

	// 3. 三阶段流水线：
	//    阶段 A：parallel_reduce 并行统计已格式化字节累加和
	auto byte_sum = par::parallel_reduce(
		pool, par::blocked_range<std::size_t>{0u, n1, 4u}, std::uint_least64_t{0},
		[&](std::size_t b, std::size_t e, std::uint_least64_t acc) noexcept {
			for (std::size_t i{b}; i != e; ++i)
				acc += static_cast<unsigned char>(buf1[i]);
			return acc;
		},
		std::plus<>{});

	//    阶段 B：异步 + 持久化定位写入文件
	fast_io::native_file wal{fast_io::io_temp};
	auto pend = io::pprint(mnp::async(mnp::tx::dsync(wal)), 0, std::string_view{buf1, n1}).get();

	//    阶段 C：带 CRC32C 校验的 WAL 批提交并回读验帧
	tx::write_batch wb;
	wb.put(std::string_view{"payload"}, std::string_view{buf1, n1});
	wb.put("seq", "42");
	auto wal_end = tx_ops::pcommit_batch(wb, wal, pend, tx::durability_mode::data_only);

	std::vector<std::byte> frame(static_cast<std::size_t>(wal_end - pend));
	fast_io::operations::pread_all_bytes(wal, pend, frame.data(), frame.size());
	bool crc_ok = tx_ops::verify_batch_frame(frame.data(), frame.size());

	io::println("n1=", n1, " eq=", (std::string_view{buf1, n1} == std::string_view{buf2, n2}),
				" ovf=", overflow_caught, " tiny=", std::string_view{tiny_buf, sizeof(tiny_buf)},
				" sum=", byte_sum, " pend=", pend, " wal_len=", frame.size(),
				" rec=", wb.record_count(), " crc_ok=", crc_ok);
}
</script>
<script type="text/x-code" data-lang="text" data-title="实测输出 (g++ -std=c++26 -O2 -pthread)">
n1=16 eq=1 ovf=1 tiny=######## sum=1130 pend=16 wal_len=58 rec=2 crc_ok=1
</script>

<div class="callout note">
  <p class="callout-title">想了解底层实现原理？</p>
  <p>请参阅开发者文档 <a href="#/composition">正交组合与静态回退矩阵</a>，了解 <code>fast_io</code> 如何规范化多层嵌套包装器并在各种排列下给出一致的行为保证。</p>
</div>
`
});
