FIO.page('zh-CN', 'buffers', {
  title: '使用带缓冲的文件与流',
  lead: '掌握什么时候选用无缓冲 native_file 与带缓冲 obuf_file、ibuf_file、iobuf_file，理解自动刷盘与显式 output_stream_buffer_flush 的时机，用 lockable 流保证多线程整行输出不串行，并用内存视图零分配读写。',
  badges: [
    { text: '日常指南', kind: 'ok' },
    { text: '交互动画', kind: 'info' }
  ],
  html: String.raw`
<h2 id="buffered-vs-unbuffered">1. 带缓冲流与无缓冲文件：何时选用哪一个？</h2>
<p>每次在无缓冲的 <code>fast_io::native_file</code> 或 <code>fast_io::out()</code> 上发起小型写入，都会直接触发一次操作系统内核调用；而在写入几十万个短字段或逐词解析大文本时，系统调用的开销会远高于格式转换本身。使用 <code>obuf_file</code>、<code>ibuf_file</code> 或 <code>iobuf_file</code> 会在用户态开辟一块高效内存缓冲区，把大量小读写合并成少数大块系统调用。</p>
<div class="table-wrap">
<table>
  <thead><tr><th>设备类型</th><th>读写方向与缓冲策略</th><th>最合适的应用场景</th></tr></thead>
  <tbody>
    <tr><td><code>fast_io::native_file</code></td><td>直接操作原生 OS 句柄（无用户态缓冲）</td><td>随机偏移读写（<code>pprint</code> / <code>pscan</code>）、受限文件区域、需要立即可见的日志输出或单次整块大传输。</td></tr>
    <tr><td><code>fast_io::obuf_file</code></td><td>带用户态输出缓冲区</td><td>写入应用日志、生成 CSV/JSON 报表、大量顺序 <code>io::println</code> 记录导出。</td></tr>
    <tr><td><code>fast_io::ibuf_file</code></td><td>带用户态预读输入缓冲区</td><td>逐行扫描配置文件、逐词解析大型文本日志与批量 <code>io::scan</code>。</td></tr>
    <tr><td><code>fast_io::iobuf_file</code></td><td>同时配备输入与输出缓冲区</td><td>临时工作文件（<code>fast_io::io_temp</code>）或先写后读、分阶段倒回重读的流式任务。</td></tr>
  </tbody>
</table>
</div>

<h2 id="flush-lifecycle">2. 自动刷盘与显式刷盘 (<code>output_stream_buffer_flush</code>)</h2>
<p>写入带缓冲输出流的数据不会立刻落到系统文件描述符上，而是暂时留在用户态内存缓冲区中，直到下面三种情况之一发生才向下写入：</p>
<ol class="steps">
  <li><strong>内存缓冲区剩余空间不足</strong>：当新的一笔输出写不下当前剩余缓冲空间时，<code>fast_io</code> 会先把已累积的整块缓冲刷出到底层 OS 句柄，再继续存放新数据。</li>
  <li><strong>显式调用刷盘函数</strong>：当你在同一程序内需要立刻读取最新文件长度（如 <code>file_size</code>）、给子进程或管道接收端发出数据，或打算倒回 <code>iobuf_file</code> 重头扫描时，主动调用 <code>fast_io::operations::output_stream_buffer_flush(bf)</code>。</li>
  <li><strong>手动关闭或离开作用域析构</strong>：显式调用 <code>bf.close()</code>（适合捕获刷盘失败异常）或对象离开作用域析构时，都会先将剩余缓冲数据刷出再关闭底层句柄。</li>
</ol>

<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::operations::output_stream_buffer_flush(OutStream &&out);
void fast_io::operations::io_stream_rewind_bytes(SeekableHandle &&handle);

// 实用模板：当 iobuf_file 从写阶段切换为读阶段时，必须先刷盘再倒回内层句柄
fast_io::operations::output_stream_buffer_flush(iob);
fast_io::operations::io_stream_rewind_bytes(iob.handle);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类别</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>out</code></td><td>带缓冲输出流</td><td>支持 <code>obuf_file</code>、<code>iobuf_file</code>、<code>obuf_file_lockable</code> 或自定义 <code>basic_io_buffer</code>。</td><td>只负责把用户态缓冲里尚未写出的数据刷入底层句柄，不会关闭文件本身。</td></tr>
      <tr><td><code>handle</code></td><td>可定位底层句柄</td><td>文件流内嵌的原生底层句柄（例如 <code>iob.handle</code>）。</td><td>务必在调用 <code>io_stream_rewind_bytes(iob.handle)</code> 前先刷空输出缓冲，确保读写阶段切换时文件偏移精确归零。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>两个操作均返回 <code>void</code>，操作完毕后文件状态立即对同一底层句柄可见。</div>
  <div class="throws"><strong>异常：</strong>底层操作系统写入或重新定位游标失败时抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="visual-anim">3. 逐字节动画观察缓冲与溢满自动刷盘</h2>
<p>下方动画演示了一个容量为 8 字节的输出缓冲区如何接收 <code>"FAST_IO=12345"</code>：前 8 个字节全部暂存在内存缓冲区中（系统调用次数为 0）；当写入第 9 个字节时立即触发一次 8 字节自动刷盘，而剩下的 <code>"12345"</code> 继续停留在缓冲区等待后续显式刷盘或关闭：</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"print-buffered","value":"FAST_IO=12345","bufSize":8}'></div>

<h2 id="thread-safe-and-views">4. 多线程加锁缓冲流与零分配内存视图</h2>
<p>当多个工作线程需要并发向同一份日志文件写入记录时，请把 <code>obuf_file</code> 替换为线程安全的 <code>fast_io::obuf_file_lockable</code>（以及对应的输入版 <code>ibuf_file_lockable</code> 和双向版 <code>iobuf_file_lockable</code>）。每次执行 <code>io::print</code> / <code>io::println</code> 都会自动在整条记录期间持有内部互斥锁，从而保证多线程输出绝不会在行中交错打断。</p>
<p>如果你完全不需要磁盘文件，只想在自备的栈数组或预分配缓冲区块里直接完成高速格式化和文本解析，请使用 <code>fast_io::obuffer_view</code> 与 <code>fast_io::ibuffer_view</code>。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 多线程安全缓冲文件（需包含 <fast_io_device.h>）：
fast_io::obuf_file_lockable log(path_or_tag, open_mode...);
fast_io::ibuf_file_lockable  locked_in(path_or_tag, open_mode...);
fast_io::iobuf_file_lockable locked_io(path_or_tag, open_mode...);

// 纯内存零分配顺序流视图（包含 <fast_io.h> 即可）：
fast_io::obuffer_view obv(char *first, char *last);
fast_io::ibuffer_view ibv(char const *first, char const *last);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类别</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>path_or_tag</code></td><td>路径或 <code>fast_io::io_temp</code></td><td>与普通 <code>obuf_file</code> / <code>ibuf_file</code> / <code>iobuf_file</code> 完全相同的构造来源。</td><td>每次读取、打印与刷盘都会自动加锁保护；可通过 <code>log.handle.handle</code> 访问内层文件句柄。</td></tr>
      <tr><td><code>open_mode...</code></td><td>可选打开标志与权限</td><td><code>fast_io::open_mode</code> 位掩码和可选的 <code>fast_io::perms</code> 权限。</td><td>省略时沿用各方向缓冲流的标准默认打开标志。</td></tr>
      <tr><td><code>first, last</code></td><td>半开内存指针区间</td><td>调用者提供的栈数组或堆区间 <code>[first, last)</code>。</td><td>可通过 <code>obv.cbegin(), obv.cend()</code> 或 <code>obv.data(), obv.size()</code> 取出已写入内容切片。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>创建带内置互斥锁保护的文件流对象，或创建非拥有型纯内存顺序流视图。</div>
  <div class="throws"><strong>异常：</strong>加锁文件流在打开或 I/O 失败时抛出 <code>fast_io::error</code>；内存流视图在写满溢出或读取越界至 EOF 时抛出异常。</div>
</div>
</div>

<h2 id="compiled-example">5. 完整可运行示例</h2>
<p>以下程序已通过 <code>g++ -std=c++26 -O2 -I include -pthread</code> 编译并实际运行验证：</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_buffers_demo.cc">
#include <cstddef>
#include <string>
#include <string_view>
#include <thread>
#include <vector>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace ops = fast_io::operations;

using tiny_traits = fast_io::basic_io_buffer_traits<
	fast_io::buffer_mode::out, fast_io::native_global_allocator, void, char, 0u, 8u>;
using tiny_obuf = fast_io::basic_io_buffer<fast_io::native_io_observer, tiny_traits>;

int main()
{
	// 1. RAM buffering & automatic flush on overflow vs explicit flush
	fast_io::native_file raw_file(fast_io::io_temp);
	{
		tiny_obuf ob(raw_file);
		io::print(ob, "FAST_");
		io::println("after 'FAST_': buffered=",
			ob.output_buffer.buffer_curr - ob.output_buffer.buffer_begin,
			" on_disk=", fast_io::file_size(raw_file));

		io::print(ob, "IO="); // 5 + 3 = 8 B fits exactly inside 8 B buffer!
		io::println("after 'IO=': buffered=",
			ob.output_buffer.buffer_curr - ob.output_buffer.buffer_begin,
			" on_disk=", fast_io::file_size(raw_file));

		io::print(ob, "12345"); // triggers auto-flush of 8 B, buffers 5 B
		io::println("after '12345': buffered=",
			ob.output_buffer.buffer_curr - ob.output_buffer.buffer_begin,
			" on_disk=", fast_io::file_size(raw_file));

		ops::output_stream_buffer_flush(ob); // explicit flush of remainder
		io::println("after flush: buffered=",
			ob.output_buffer.buffer_curr - ob.output_buffer.buffer_begin,
			" on_disk=", fast_io::file_size(raw_file));
	}

	// 2. Switching iobuf_file from write to read: flush + rewind underlying handle
	{
		fast_io::iobuf_file iob(fast_io::io_temp);
		io::println(iob, "port ", 8080);
		ops::output_stream_buffer_flush(iob);
		ops::io_stream_rewind_bytes(iob.handle);
		std::string key;
		int port{};
		io::scan(iob, key, port);
		io::println("iobuf_file scan: ", key, "=", port);
	}

	// 3. Thread-safe locked stream across 4 threads (zero interleaved lines)
	{
		fast_io::obuf_file_lockable log(fast_io::io_temp);
		{
			std::vector<std::jthread> workers;
			for (int tid = 0; tid < 4; ++tid)
			{
				workers.emplace_back([&log, tid] {
					io::println(log, "worker=", tid, " status=ok");
				});
			}
		}
		ops::output_stream_buffer_flush(log);
		io::println("locked_bytes=", fast_io::file_size(log.handle.handle));
	}

	// 4. Zero-allocation RAM buffer views
	char ram[32]{};
	fast_io::obuffer_view obv(ram, ram + sizeof(ram));
	io::print(obv, "99 100");
	fast_io::ibuffer_view ibv(obv.cbegin(), obv.cend());
	int a{}, b{};
	io::scan(ibv, a, b);
	io::println("ram_views: ", a, "+", b, "=", a + b);
}
</script>
<script type="text/x-code" data-lang="text" data-title="实际输出（标准输出）">
after 'FAST_': buffered=5 on_disk=0
after 'IO=': buffered=8 on_disk=0
after '12345': buffered=5 on_disk=8
after flush: buffered=0 on_disk=13
iobuf_file scan: port=8080
locked_bytes=76
ram_views: 99+100=199
</script>

<div class="callout note">
  <p class="callout-title">想了解底层原理？</p>
  <p>下一篇日常指南推荐：<a href="#/transcode">字符编码转换与换行符</a>，了解在流与区域上即时转换 UTF、GB18030 与 Base64。想深入了解缓冲区三指针状态机（<code>buffer_begin</code> / <code>buffer_curr</code> / <code>buffer_end</code>）与流装饰器实现细节，请参阅 <a href="#/stream">S · 流式语义与缓冲协议</a>。</p>
</div>
`
});
