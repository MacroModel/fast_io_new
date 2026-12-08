FIO.page('zh-CN', 'tut-async', {
  title: '异步 I/O 使用指南',
  lead: '用 fast_io::mnp::async(...) 包装文件、内存缓冲或内存区域，无需重写 I/O 调用即可通过 .get()、co_await 或 wait_all 异步驱动读写与传输。',
  badges: [
    { text: '用户指南', kind: 'info' },
    { text: 'mnp::async', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="when-async">1. 何时使用 <code>mnp::async</code></h2>
<p>日常使用的 <code>io::println</code>、<code>io::pprint</code>、<code>io::rprint</code>、<code>io::scan</code>、<code>io::pscan</code> 和 <code>io::transmit</code> 默认均为同步调用。当需要把磁盘或网络等待与 CPU 计算重叠、批量并发发起多个定位读取，或在 C++20 协程中挂起恢复时，只需把目标设备或缓冲视图用 <code>fast_io::mnp::async(...)</code> 包起来即可。</p>
<p>包装后参数顺序与格式化规则保持完全一致，唯一的变化是返回值不再立即完成并给出 <code>void</code> 或偏移量，而是返回一个可等待任务句柄 <code>fast_io::async::task&lt;R&gt;</code>——直到调用 <code>.get()</code>、在协程中 <code>co_await</code>，或交给 <code>fast_io::async::wait_all</code> 批量等待时才会真正执行并收敛结果。</p>

<h2 id="interactive-demo">2. 交互式异步执行演示</h2>
<p>在下方交互组件中切换定位写、协程挂起、<code>wait_all</code> 批量读取与转码传输场景，观察内核异步环形队列（<code>io_uring</code> / <code>IoRing</code>）与线程池后备路径的执行时序：</p>
<div class="fio-widget" data-widget="async-anim" data-config='{"scenario":"positioned"}'></div>

<h2 id="core-calls">3. 常用异步调用与参数说明</h2>

<h3 id="api-mnp-async">3.1 使用 <code>mnp::async</code> 包装目标设备</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 包装任意文件、内存视图、内存区域或转码端：
auto task1 = fast_io::io::println(fast_io::mnp::async(file), "status=", 200);
auto task2 = fast_io::io::pprint(fast_io::mnp::async(file), fast_io::mnp::beg(0), "HDR");
auto task3 = fast_io::io::rprint(fast_io::mnp::async(reg), 0u, "item=", 42);
auto task4 = fast_io::io::scan(fast_io::mnp::async(in_buf), word);
auto task5 = fast_io::io::transmit(fast_io::mnp::async(src), fast_io::mnp::async(dst));
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类型</th><th>传入规则</th><th>说明与限制</th></tr></thead>
    <tbody>
      <tr><td><code>target</code></td><td>文件、缓冲视图、内存区域或转码器</td><td>向 <code>mnp::async(target)</code> 传入左值（操作完成前保持借用有效）或移入右值所有权。</td><td>借用的左值必须在 <code>.get()</code>、<code>co_await</code> 或 <code>wait_all</code> 结束前保持存活。</td></tr>
      <tr><td><code>pos</code> / <code>off, anchor</code></td><td><code>fast_io::intfpos_t</code>、<code>fpos</code> 或 <code>mnp::beg</code>/<code>cur</code>/<code>end</code></td><td>定位操作（<code>pprint</code>/<code>pscan</code>）接受非负整数、<code>mnp::beg(n &ge; 0)</code>、<code>mnp::cur(n)</code> 与 <code>mnp::end(n)</code>。区域操作（<code>rprint</code>）仅允许 <code>beg(&ge; 0)</code> 与 <code>end(&le; 0)</code>。</td><td><code>mnp::cur(n)</code> 在定位操作中相对于设备当前流游标计算偏移，且<strong>不会移动</strong>原流游标位置；区域无游标概念，传入 <code>cur</code> 会在编译期被拒绝，动态正值 <code>mnp::end(+n)</code> 会抛出 <code>fast_io::error (Invalid argument)</code>。</td></tr>
      <tr><td><code>args...</code> / <code>targets...</code></td><td>待打印值或扫描目标变量</td><td>与同步版本完全相同的格式化参数、扫描变量与操纵符。</td><td><code>io::transmit</code> 支持只包装源端、只包装目标端或两端同时包装 <code>mnp::async</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> 返回可等待任务对象，其最终结果类型与同步调用一致（<code>println</code>/<code>scan</code> 为 <code>void</code>，<code>pprint</code>/<code>pscan</code> 为 <code>fast_io::intfpos_t</code>，<code>rprint</code> 为 <code>std::size_t</code>，<code>transmit</code> 为 <code>fast_io::transmit_result</code>）。</div>
  <div class="throws"><strong>异常：</strong> 仅仅构造包装任务本身不抛异常；若 I/O 失败、格式解析错误或运行期传入非法负偏移/区域正 <code>end</code> 偏移，会在 <code>.get()</code>、<code>co_await</code> 或 <code>wait_all</code> 时抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<h3 id="api-driving">3.2 驱动异步任务：<code>.get()</code>、<code>co_await</code>、<code>wait_all</code> 与 <code>invoke</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 1. 普通函数里同步等待结果：
auto end_off = fast_io::io::pprint(fast_io::mnp::async(file), 0, "ok").get();

// 2. 在返回 fast_io::async::task<T> 的协程中挂起等待：
fast_io::async::task<std::size_t> write_job(fast_io::native_file &out);

// 3. 并发驱动一批异步任务：
fast_io::async::wait_all(op1, op2, op3);
fast_io::async::wait_all_range(ops.begin(), ops.end());

// 4. 在协程内部将 CPU 密集计算卸载到工作线程：
auto value = co_await fast_io::async::invoke([&] { return compute_hash(); });
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类型</th><th>传入规则</th><th>说明与限制</th></tr></thead>
    <tbody>
      <tr><td><code>op1, op2, ...</code></td><td>异步任务或 <code>task&lt;T&gt;</code></td><td>传给 <code>wait_all(...)</code> 的任意数量待执行异步操作。</td><td>当底层 OS 环形队列支持批处理时会合并一次提交系统调用。</td></tr>
      <tr><td><code>first, last</code></td><td>迭代器或指针</td><td>表示同类型任务半开区间 <code>[first, last)</code>，传给 <code>wait_all_range</code>。</td><td>适合任务数量在运行期动态决定的容器场景。</td></tr>
      <tr><td><code>fn</code></td><td>可调用对象</td><td>传给 <code>fast_io::async::invoke(fn)</code> 的无参可调用对象或 Lambda。</td><td>在后台工作线程执行，并返回可直接 <code>co_await</code> 的 <code>fast_io::async::task&lt;R&gt;</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> <code>.get()</code> 与 <code>co_await</code> 解包出任务结果 <code>R</code>；<code>wait_all</code> 与 <code>wait_all_range</code> 返回 <code>void</code>。</div>
  <div class="throws"><strong>异常：</strong> 任一子操作或 <code>invoke</code> 回调产生的异常都会从 <code>.get()</code>、<code>co_await</code> 或 <code>wait_all</code> 原样重新抛出。</div>
</div>
</div>

<h2 id="backends">4. 异步后端自动选择与线程池回退</h2>
<p><code>fast_io</code> 会依据当前平台与句柄类型自动挑选性能最优的异步后端，用户无需手动初始化事件循环：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>平台 / 环境</th><th>首选内核异步通路</th><th>自动回退路径</th><th>可选禁用宏</th></tr></thead>
  <tbody>
    <tr><td>Linux</td><td><code>io_uring</code>（套接字与管道使用 <code>epoll</code>）</td><td>POSIX 工作线程池 / <code>poll</code></td><td>在包含 <code>&lt;fast_io.h&gt;</code> 前定义 <code>FAST_IO_DISABLE_IO_URING</code> 或 <code>FAST_IO_DISABLE_EPOLL</code></td></tr>
    <tr><td>Windows</td><td><code>IoRing</code> / IOCP / Registered I/O</td><td>Windows 弹性等待线程</td><td>定义 <code>FAST_IO_DISABLE_NT_IORING</code> 以退回 IOCP 等待路径</td></tr>
    <tr><td>macOS / BSD</td><td><code>kqueue</code></td><td>POSIX <code>poll</code> / 工作线程池</td><td>定义 <code>FAST_IO_DISABLE_KQUEUE</code></td></tr>
    <tr><td>单线程 / 自立环境</td><td>协同式内联调度器</td><td>设置 <code>FAST_IO_DISABLE_ASYNC_WORKERS</code> 时原地内联执行</td><td>定义 <code>FAST_IO_DISABLE_ASYNC_WORKERS</code></td></tr>
  </tbody>
</table>
</div>
<p>如需显式将当前协程切换到自定义 <code>fast_io::parallel::work_stealing_pool</code> 线程池上继续执行，只需在 <code>fast_io::async::task</code> 协程体中执行 <code>co_await fast_io::parallel::schedule_on(pool);</code>。</p>

<h2 id="verified-example">5. 完整可编译示例（C++26）</h2>
<p>若混用标准字符串头文件，请务必将 <code>&lt;string&gt;</code> 与 <code>&lt;string_view&gt;</code> 放在 <code>&lt;fast_io.h&gt;</code> 之前。下方完整程序已在本地通过 <code>g++ -std=c++26 -O2 -I include -pthread</code> 编译并运行验证：</p>
<script type="text/x-code" data-lang="cpp" data-title="async_guide_demo.cc">
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace ax = fast_io::async;

ax::task<std::size_t> append_async_log(fast_io::native_file &file, int seq)
{
	auto end1 = co_await io::pprint(mnp::async(file), mnp::beg(0), "SEQ=", seq, " ");
	auto end2 = co_await io::pprint(mnp::async(file), mnp::end(0), "[TAIL]");
	co_return static_cast<std::size_t>(end2 - end1);
}

int main()
{
	fast_io::native_file file{fast_io::io_temp};

	// 1. 通过 .get() 同步等待异步流写入与定位补丁写入
	io::println(mnp::async(file), "line1 42").get();

	// mnp::cur(0) 相对当前流游标读取/写入，且不移动原流游标
	auto before_cur = fast_io::operations::io_stream_seek_bytes(file, 0, fast_io::seekdir::cur);
	auto p_end = io::pprint(mnp::async(file), mnp::cur(0), "[PATCH]").get();
	auto after_cur = fast_io::operations::io_stream_seek_bytes(file, 0, fast_io::seekdir::cur);

	// 2. 协程任务：co_await 搭配 mnp::end(0)
	fast_io::native_file logf{fast_io::io_temp};
	auto tail_len = append_async_log(logf, 77).get();

	// 3. 内存区域异步写入 rprint
	char rbuf[32]{};
	fast_io::ioregion_view reg{rbuf, sizeof(rbuf)};
	auto reg_len = io::rprint(mnp::async(reg), 0u, "A=100 B=200").get();

	// 4. 异步扫描 ibuffer_view 与定位异步扫描 pscan
	fast_io::ibuffer_view iv{rbuf, rbuf + reg_len};
	std::string k1;
	int v1{};
	io::scan(mnp::async(iv), k1).get();
	auto ps_end = io::pscan(mnp::async(logf), mnp::beg(4), v1).get();

	// 5. 使用 wait_all 批量并发定位读取
	char chk1[7]{}, chk2[6]{};
	ax::wait_all(
		fast_io::operations::pread_all(mnp::async(file), 9, chk1, sizeof(chk1)),
		fast_io::operations::pread_all(mnp::async(logf), mnp::end(-6), chk2, sizeof(chk2))
	);

	// 6. 异步传输 io::transmit
	char dst[32]{};
	fast_io::ibuffer_view src_v{rbuf, rbuf + reg_len};
	fast_io::obuffer_view dst_v{dst, dst + sizeof(dst)};
	auto tx_res = io::transmit(mnp::async(src_v), mnp::async(dst_v)).get();

	io::println("before_cur=", before_cur,
				" p_end=", p_end,
				" after_cur=", after_cur,
				" tail_len=", tail_len,
				" reg_len=", reg_len,
				" k1=", k1,
				" v1=", v1,
				" ps_end=", ps_end,
				" chk1=", std::string_view{chk1, sizeof(chk1)},
				" chk2=", std::string_view{chk2, sizeof(chk2)},
				" tx=", tx_res.transmitted);
}
</script>
<script type="text/x-code" data-lang="text" data-title="实测输出 (g++ -std=c++26 -O2 -pthread)">
before_cur=9 p_end=16 after_cur=9 tail_len=6 reg_len=11 k1=A=100 v1=77 ps_end=6 chk1=[PATCH] chk2=[TAIL] tx=11
</script>

<h2 id="pitfalls">6. 常见陷阱</h2>
<ul>
  <li><strong>忘记调用 <code>.get()</code> 或 <code>co_await</code>：</strong> <code>mnp::async(...)</code> 返回的是惰性任务，若直接丢弃返回值而未等待，I/O 不会完成写入。</li>
  <li><strong>局部缓冲提前析构：</strong> 被异步任务借用的字符串、数组与文件句柄必须在异步任务完成之后才能离开作用域。</li>
  <li><strong>对区域视图误用 <code>mnp::cur</code>：</strong> <code>io::rprint(mnp::async(reg), mnp::cur(0), ...)</code> 会在编译阶段直接报错，因为固定内存区域没有游标概念；区域操作请始终使用 <code>mnp::beg(&ge; 0)</code> 或非正值 <code>mnp::end(&le; 0)</code>。</li>
</ul>

<div class="callout note">
  <p class="callout-title">想了解底层实现原理？</p>
  <p>请参阅开发者文档中的 <a href="#/sync-async">同步与异步观测点架构</a> 和 <a href="#/async-backends">OS 异步环形队列与协程桥接</a>，深入了解观测点调度图、<code>io_uring</code> / <code>IoRing</code> 批提交与线程池调度机制。</p>
</div>
`
});
