FIO.page('en', 'tut-async', {
  title: 'Using Async I/O',
  lead: 'Run fast_io operations asynchronously by wrapping any file, buffer, or region with mnp::async—drive tasks with .get(), co_await, or wait_all without rewriting your I/O calls.',
  badges: [
    { text: 'User Guide', kind: 'info' },
    { text: 'mnp::async', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="when-async">1. When to Wrap Calls with <code>mnp::async</code></h2>
<p>Every everyday function you already know—<code>io::println</code>, <code>io::pprint</code>, <code>io::rprint</code>, <code>io::scan</code>, <code>io::pscan</code>, and <code>io::transmit</code>—works synchronously by default. When you want to overlap disk I/O with CPU work, run several positioned reads at once, or suspend inside a C++20 coroutine, wrap the target device or stream with <code>fast_io::mnp::async(...)</code>.</p>
<p>Calling a wrapped operation does not change the argument order or formatting rules. Instead of returning <code>void</code> or a byte offset immediately, the call returns an awaitable task handle (<code>fast_io::async::task&lt;R&gt;</code>) that starts lazily when you call <code>.get()</code>, <code>co_await</code> it, or pass it to <code>fast_io::async::wait_all</code>.</p>

<h2 id="interactive-demo">2. Interactive Async Execution Walkthrough</h2>
<p>Step through positioned writes, coroutine task suspension, batched <code>wait_all</code> reads, and transcoded transfers below, and switch between kernel ring queues and worker-pool execution:</p>
<div class="fio-widget" data-widget="async-anim" data-config='{"scenario":"positioned"}'></div>

<h2 id="core-calls">3. Common Async Calls &amp; Parameters</h2>

<h3 id="api-mnp-async">3.1 Wrapping Targets with <code>mnp::async</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Wrap any file, buffer view, memory region, or transcoder:
auto task1 = fast_io::io::println(fast_io::mnp::async(file), "status=", 200);
auto task2 = fast_io::io::pprint(fast_io::mnp::async(file), fast_io::mnp::beg(0), "HDR");
auto task3 = fast_io::io::rprint(fast_io::mnp::async(reg), 0u, "item=", 42);
auto task4 = fast_io::io::scan(fast_io::mnp::async(in_buf), word);
auto task5 = fast_io::io::transmit(fast_io::mnp::async(src), fast_io::mnp::async(dst));
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type</th><th>What to Pass</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>target</code></td><td>File, buffer, region, or transcoder</td><td>Pass an lvalue (borrowed until completion) or move an rvalue inside <code>mnp::async(target)</code>.</td><td>Keep borrowed lvalues alive until <code>.get()</code>, <code>co_await</code>, or <code>wait_all</code> finishes.</td></tr>
      <tr><td><code>pos</code> / <code>off, anchor</code></td><td><code>fast_io::intfpos_t</code>, <code>fpos</code>, or <code>mnp::beg</code>/<code>cur</code>/<code>end</code></td><td>Positioned (<code>pprint</code>/<code>pscan</code>) accepts non-negative integers, <code>mnp::beg(n &ge; 0)</code>, <code>mnp::cur(n)</code>, and <code>mnp::end(n)</code>. Region (<code>rprint</code>) accepts only <code>beg(&ge; 0)</code> and <code>end(&le; 0)</code>.</td><td><code>mnp::cur(n)</code> on positioned calls reads relative to the device's stream cursor without moving that cursor.</td></tr>
      <tr><td><code>args...</code> / <code>targets...</code></td><td>Values &amp; manipulators</td><td>Same formatting or scan arguments used in synchronous calls.</td><td><code>io::transmit</code> wraps either side or both sides with <code>mnp::async</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Return value:</strong> Returns an awaitable task object whose result type matches the synchronous call (<code>void</code> for <code>println</code>/<code>scan</code>, <code>fast_io::intfpos_t</code> for <code>pprint</code>/<code>pscan</code>, <code>std::size_t</code> for <code>rprint</code>, <code>fast_io::transmit_result</code> for <code>transmit</code>).</div>
  <div class="throws"><strong>Errors:</strong> Wrapping itself never throws; I/O failures, parse errors, or invalid offsets throw <code>fast_io::error</code> when awaited or resolved via <code>.get()</code>.</div>
</div>
</div>

<h3 id="api-driving">3.2 Driving Tasks: <code>.get()</code>, <code>co_await</code>, <code>wait_all</code>, and <code>invoke</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 1. Synchronous wait from normal functions:
auto end_off = fast_io::io::pprint(fast_io::mnp::async(file), 0, "ok").get();

// 2. Suspend inside a coroutine returning fast_io::async::task<T>:
fast_io::async::task<std::size_t> write_job(fast_io::native_file &out);

// 3. Drive several async operations concurrently as one batch:
fast_io::async::wait_all(op1, op2, op3);
fast_io::async::wait_all_range(ops.begin(), ops.end());

// 4. Offload CPU work inside an async coroutine:
auto value = co_await fast_io::async::invoke([&] { return compute_hash(); });
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type</th><th>What to Pass</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>op1, op2, ...</code></td><td>Async operation handles or <code>task&lt;T&gt;</code></td><td>Any number of pending async operations passed to <code>wait_all(...)</code>.</td><td>Submits batched kernel requests together when the OS ring supports batching.</td></tr>
      <tr><td><code>first, last</code></td><td>Iterators / pointers</td><td>Half-open range <code>[first, last)</code> of homogeneous tasks passed to <code>wait_all_range</code>.</td><td>Useful when queuing a dynamic number of reads or writes in a container.</td></tr>
      <tr><td><code>fn</code></td><td>Callable object</td><td>Nullary lambda or function passed to <code>fast_io::async::invoke(fn)</code>.</td><td>Runs on a worker thread and yields a <code>fast_io::async::task&lt;R&gt;</code> you can <code>co_await</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Return value:</strong> <code>.get()</code> and <code>co_await</code> yield the operation's result <code>R</code>; <code>wait_all</code> and <code>wait_all_range</code> return <code>void</code>.</div>
  <div class="throws"><strong>Errors:</strong> Any exception from an individual operation or <code>invoke</code> callback propagates out of <code>.get()</code>, <code>co_await</code>, or <code>wait_all</code>.</div>
</div>
</div>

<h2 id="backends">4. Choosing Kernel Rings vs. Worker-Pool Fallback</h2>
<p><code>fast_io</code> selects the best available execution backend automatically per platform and endpoint—no manual initialization is needed:</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Platform</th><th>Primary Kernel Path</th><th>Automatic Fallback</th><th>Opt-Out Macro (Optional)</th></tr></thead>
  <tbody>
    <tr><td>Linux</td><td><code>io_uring</code> (with <code>epoll</code> for sockets/pipes)</td><td>POSIX worker thread pool / <code>poll</code></td><td>Define <code>FAST_IO_DISABLE_IO_URING</code> or <code>FAST_IO_DISABLE_EPOLL</code> before including <code>&lt;fast_io.h&gt;</code></td></tr>
    <tr><td>Windows</td><td><code>IoRing</code> / IOCP / Registered I/O</td><td>Elastic Windows wait threads</td><td>Define <code>FAST_IO_DISABLE_NT_IORING</code> if you want IOCP wait fallback only</td></tr>
    <tr><td>macOS / BSD</td><td><code>kqueue</code></td><td>POSIX <code>poll</code> / worker threads</td><td>Define <code>FAST_IO_DISABLE_KQUEUE</code></td></tr>
    <tr><td>Single-thread / Freestanding</td><td>Cooperative inline scheduler</td><td>Runs inline when <code>FAST_IO_DISABLE_ASYNC_WORKERS</code> is set</td><td>Define <code>FAST_IO_DISABLE_ASYNC_WORKERS</code></td></tr>
  </tbody>
</table>
</div>
<p>If you want to run a coroutine directly on a custom <code>fast_io::parallel::work_stealing_pool</code>, call <code>co_await fast_io::parallel::schedule_on(pool);</code> inside your <code>fast_io::async::task</code>.</p>

<h2 id="verified-example">5. Complete Compiled Example</h2>
<p>Include <code>&lt;string&gt;</code> and <code>&lt;string_view&gt;</code> before <code>&lt;fast_io.h&gt;</code>. The following program compiles and runs cleanly with <code>g++ -std=c++26 -O2 -I include -pthread</code>:</p>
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

	// 1. Synchronous .get() on mnp::async stream & positioned writes
	io::println(mnp::async(file), "line1 42").get();

	// mnp::cur(0) reads relative to the stream cursor without moving it
	auto before_cur = fast_io::operations::io_stream_seek_bytes(file, 0, fast_io::seekdir::cur);
	auto p_end = io::pprint(mnp::async(file), mnp::cur(0), "[PATCH]").get();
	auto after_cur = fast_io::operations::io_stream_seek_bytes(file, 0, fast_io::seekdir::cur);

	// 2. Coroutine task with co_await + positioned end anchor
	fast_io::native_file logf{fast_io::io_temp};
	auto tail_len = append_async_log(logf, 77).get();

	// 3. Region async rprint
	char rbuf[32]{};
	fast_io::ioregion_view reg{rbuf, sizeof(rbuf)};
	auto reg_len = io::rprint(mnp::async(reg), 0u, "A=100 B=200").get();

	// 4. Async scan on stream (ibuffer_view) + positioned pscan
	fast_io::ibuffer_view iv{rbuf, rbuf + reg_len};
	std::string k1;
	int v1{};
	io::scan(mnp::async(iv), k1).get();
	auto ps_end = io::pscan(mnp::async(logf), mnp::beg(4), v1).get();

	// 5. Batch parallel async reads with wait_all
	char chk1[7]{}, chk2[6]{};
	ax::wait_all(
		fast_io::operations::pread_all(mnp::async(file), 9, chk1, sizeof(chk1)),
		fast_io::operations::pread_all(mnp::async(logf), mnp::end(-6), chk2, sizeof(chk2))
	);

	// 6. Async transmit across stream buffers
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
<script type="text/x-code" data-lang="text" data-title="Observed output (g++ -std=c++26 -O2 -pthread)">
before_cur=9 p_end=16 after_cur=9 tail_len=6 reg_len=11 k1=A=100 v1=77 ps_end=6 chk1=[PATCH] chk2=[TAIL] tx=11
</script>

<h2 id="pitfalls">6. Common Pitfalls</h2>
<ul>
  <li><strong>Forgetting <code>.get()</code> or <code>co_await</code>:</strong> A call with <code>mnp::async(...)</code> is lazy—if you discard the returned task without calling <code>.get()</code>, <code>co_await</code>, or <code>wait_all</code>, the operation never finishes.</li>
  <li><strong>Dangling local buffers:</strong> Keep source strings, arrays, and files alive until the awaited operation completes.</li>
  <li><strong>Using <code>mnp::cur</code> on region views:</strong> <code>io::rprint(mnp::async(reg), mnp::cur(0), ...)</code> fails to compile because memory regions have no cursor. Use <code>mnp::beg</code> or non-positive <code>mnp::end</code> on regions, and keep <code>mnp::cur</code> for positioned files.</li>
</ul>

<div class="callout note">
  <p class="callout-title">Want to know how it works?</p>
  <p>Read <a href="#/sync-async">Async Point Graph &amp; mnp::async</a> and <a href="#/async-backends">OS Async Rings vs. User-Space Bridges</a> in the Developer Docs for observation-point ordering, <code>io_uring</code> / <code>IoRing</code> batching, and coroutine scheduler details.</p>
</div>
`
});
