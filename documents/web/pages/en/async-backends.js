FIO.page('en', 'async-backends', {
  title: 'OS Async Rings vs. User-Space Parallel Async',
  lead: 'How fast_io implements async at two distinct levels: native kernel submission/completion rings (io_uring, IoRing/IOCP, kqueue, readiness) and user-space worker-pool offloading backed by the parallel layer.',
  badges: [
    { kind: 'info', text: 'Two Execution Levels' },
    { kind: 'ok', text: '⌈N / Q⌉ Ring Batching' }
  ],
  html: String.raw`
<div class="callout note"><strong>Using fast_io in an app?</strong> See the User Guide: <a href="#/tut-async">Using Async I/O</a></div>
<h2 id="two-levels">1. Why Async Has Two Architectural Levels</h2>
<p>Not every platform or file descriptor supports true kernel-level asynchronous I/O. Regular buffered files on older kernels, synchronous legacy C/C++ drivers, blocking RPC handles, and freestanding or single-threaded environments cannot enter a hardware submission ring. <code>fast_io</code> resolves this cleanly with two execution levels behind one uniform <code>mnp::async</code> syntax:</p>
<div class="grid-2">
  <div class="card layer-card async">
    <h4>Level A · OS-Level Kernel Async</h4>
    <p>Maps directly to kernel rings and readiness event loops inside <a class="src" data-src="include/fast_io_hosted/async/impl.h" data-line="1">fast_io_hosted/async/</a>. Multiple operations accumulate in user space and submit in <code>⌈N / Q⌉</code> syscalls.</p>
  </div>
  <div class="card layer-card parallel">
    <h4>Level B · User-Space Parallel Async</h4>
    <p>Backed by the <code>fast_io::parallel</code> work-stealing pool (<a class="src" data-src="include/fast_io_hosted/async/worker.h" data-line="1">worker.h</a>, <a class="src" data-src="include/fast_io_hosted/async/parallel_coro.h" data-line="1">parallel_coro.h</a>). Supports platforms without native async I/O and elastic blocking-I/O compensation.</p>
  </div>
</div>

<h2 id="os-backends">2. OS-Level Kernel Async Matrix</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>OS / Kernel</th><th>Mechanism &amp; Header</th><th>Submission / Completion Model</th><th>Batch &amp; Zero-Copy Features</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>Linux</strong></td>
      <td><code>io_uring</code> (<a class="src" data-src="include/fast_io_hosted/async/uring.h" data-line="12">uring.h</a>)<br><code>epoll</code>, <code>splice</code> (<a class="src" data-src="include/fast_io_hosted/async/epoll.h" data-line="1">epoll.h</a>)</td>
      <td>Lock-free SPSC SQ/CQ ring buffers; configured with <code>IORING_SETUP_COOP_TASKRUN | IORING_SETUP_SINGLE_ISSUER</code></td>
      <td><code>IORING_OP_READ</code>/<code>WRITE</code>/<code>WRITEV</code>/<code>FSYNC</code>/<code>SYNC_FILE_RANGE</code>, fused <code>RWF_DSYNC</code>/<code>RWF_ATOMIC</code>, <code>splice</code> &amp; <code>copy_file_range</code> offload</td>
    </tr>
    <tr>
      <td><strong>Windows 11 / Server 2022+</strong></td>
      <td><code>IoRing</code> (<a class="src" data-src="include/fast_io_hosted/async/nt.h" data-line="153">nt.h</a>)<br>RIO (<a class="src" data-src="include/fast_io_hosted/async/win32_rio.h" data-line="1">win32_rio.h</a>)</td>
      <td>NT-native <code>NtCreateIoRing</code> / <code>NtSubmitIoRing</code> ring buffers without Win32 wrapper locks</td>
      <td>Batched file I/O, Registered I/O sockets, <code>NtCopyFileChunk</code> offload (<a class="src" data-src="include/fast_io_hosted/async/nt_file_copy.h" data-line="1">nt_file_copy.h</a>)</td>
    </tr>
    <tr>
      <td><strong>Windows (NT / IOCP)</strong></td>
      <td>IOCP &amp; Positioned Ports (<a class="src" data-src="include/fast_io_hosted/async/nt_positioned_port.h" data-line="1">nt_positioned_port.h</a>)</td>
      <td><code>NtSetInformationFile</code> completion port association + OVERLAPPED APC / wait pools</td>
      <td>Disjoint positioned reads/writes + elastic wait threads (<a class="src" data-src="include/fast_io_hosted/async/windows_wait.h" data-line="1">windows_wait.h</a>)</td>
    </tr>
    <tr>
      <td><strong>macOS / BSD</strong></td>
      <td><code>kqueue</code> (<a class="src" data-src="include/fast_io_hosted/async/kqueue.h" data-line="1">kqueue.h</a>)</td>
      <td>Inline <code>kevent</code> changelist with <code>EV_ADD | EV_ONESHOT</code></td>
      <td>Amortizes up to Q events in one <code>kevent()</code> call; Darwin <code>copyfile</code> / FreeBSD offload</td>
    </tr>
    <tr>
      <td><strong>POSIX Portable</strong></td>
      <td><code>poll</code> / <code>select</code> (<a class="src" data-src="include/fast_io_hosted/async/poll.h" data-line="1">poll.h</a>)</td>
      <td>Socket/pipe readiness polling + non-blocking state machine</td>
      <td>Guaranteed fallback on embedded/minimal POSIX targets</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="userspace-async">3. User-Space Async Built on the Parallel Layer</h2>
<p>When an endpoint is opaque or lacks kernel async support — or when CPU-bound work (sorting, encryption, parallel formatting) sits inside an async coroutine — <code>fast_io</code> routes execution onto the shared <code>fast_io::parallel::work_stealing_pool</code> (<a class="src" data-src="include/fast_io_concept.h" data-line="124">fast_io_concept.h</a>, Theorem 21):</p>
<ul>
  <li><strong>Zero per-request thread spawn</strong>: replaces <code>O(N &middot; c_clone)</code> OS thread creation with lock-free Chase-Lev deque pushes.</li>
  <li><strong>Elastic blocking-I/O compensation</strong>: if all worker threads block in legacy synchronous syscalls (e.g., blocking pipe reads waiting on another coroutine), the pool spawns elastic helper workers so deadlock never occurs.</li>
  <li><strong>Coroutine pool bridging</strong>: move any running coroutine directly onto a pool worker or specific NUMA node with <code>schedule_on</code>, <code>schedule_on_node</code>, or <code>schedule_coroutines_batch</code>.</li>
</ul>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <fast_io::parallel::scheduler S>
[[nodiscard]] inline constexpr auto schedule_on(S &sched) noexcept;

[[nodiscard]] inline auto schedule_on() noexcept;

template <fast_io::parallel::scheduler S>
[[nodiscard]] inline constexpr auto schedule_on_node(S &sched, std::size_t numa_node) noexcept;

template <fast_io::parallel::scheduler S>
inline void schedule_coroutines_batch(
    S &sched, std::coroutine_handle<> const *handles, std::size_t count) noexcept;
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::parallel</code>. Source: <a class="src" data-src="include/fast_io_hosted/async/parallel_coro.h" data-line="121">parallel_coro.h</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code> (<code>parallel::scheduler</code>)</td><td>Target scheduler or <code>work_stealing_pool</code> whose workers resume the coroutine.</td><td>Omitted overload binds <code>global_scheduler()</code>.</td></tr>
      <tr><td>numa_node</td><td><code>std::size_t</code></td><td>Zero-based hardware NUMA domain index to pin coroutine resumption onto.</td><td>Clamps or falls back safely if single-socket.</td></tr>
      <tr><td>handles</td><td><code>std::coroutine_handle&lt;&gt; const*</code></td><td>Contiguous array of suspended coroutine handles to enqueue in a single atomic batch.</td><td>Must contain <code>count</code> valid, non-null handles.</td></tr>
      <tr><td>count</td><td><code>std::size_t</code></td><td>Number of coroutine handles in <code>handles</code>.</td><td><code>0</code> is an O(1) no-op.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>schedule_on</code> / <code>schedule_on_node</code> return an awaiter for <code>co_await</code>; <code>schedule_coroutines_batch</code> returns <code>void</code>.</div>
  <div class="throws"><strong>Throws:</strong> Guaranteed <code>noexcept</code>.</div>
</div>
</div>

<h2 id="ring-demo">4. Interactive Ring Batching &amp; Backend Comparison</h2>
<p>Switch backends inside the animation below to compare <code>io_uring</code> / <code>IoRing</code> kernel submission queues against user-space worker pools, and vary batch size <code>N</code> and queue depth <code>Q</code> to observe <code>⌈N / Q⌉</code> syscall amortization:</p>
<div class="fio-widget" data-widget="async-anim" data-config='{"scenario":"wait_all","backend":"worker_pool"}'></div>
`
});
