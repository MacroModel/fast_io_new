FIO.page('zh-CN', 'async-backends', {
  title: 'OS 级异步环 vs 用户态并行异步',
  lead: 'fast_io 在两个明确分离的层级实现异步：直接对接操作系统内核的提交/完成环（io_uring、IoRing/IOCP、kqueue、就绪轮询）与依托并行层线程池的用户态异步。',
  badges: [
    { kind: 'info', text: '双层异步执行架构' },
    { kind: 'ok', text: '⌈N / Q⌉ 系统调用摊销' }
  ],
  html: String.raw`
<div class="callout note"><strong>在业务代码中使用 fast_io？</strong>请先查阅用户指南：<a href="#/tut-async">异步 I/O 使用指南</a></div>
<h2 id="two-levels">1. 为什么异步必须分为 OS 级与用户态两级</h2>
<p>并非所有操作系统或句柄类型都支持真正的内核异步 I/O：许多平台上的普通缓存文件、阻塞式第三方驱动或嵌入式目标没有原生内核提交环。<code>fast_io</code> 用同一套 <code>mnp::async</code> 语法无缝覆盖两级执行引擎：</p>
<div class="grid-2">
  <div class="card layer-card async">
    <h4>一级 · 操作系统内核级异步</h4>
    <p>直接映射到内核异步环与事件多路复用（<a class="src" data-src="include/fast_io_hosted/async/impl.h" data-line="1">fast_io_hosted/async/</a>）。多个请求在用户态累加后以 <code>⌈N / Q⌉</code> 次系统调用批量提交。</p>
  </div>
  <div class="card layer-card parallel">
    <h4>二级 · 基于并行层的用户态异步</h4>
    <p>架构在 <code>fast_io::parallel</code> 工作窃取线程池之上（<a class="src" data-src="include/fast_io_hosted/async/worker.h" data-line="1">worker.h</a>、<a class="src" data-src="include/fast_io_hosted/async/parallel_coro.h" data-line="1">parallel_coro.h</a>），专用于无内核异步的平台及阻塞补偿调度。</p>
  </div>
</div>

<h2 id="os-backends">2. 操作系统内核级异步矩阵</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>操作系统 / 内核</th><th>后端机制与头文件</th><th>提交 / 完成模型</th><th>批处理与零拷贝特性</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>Linux</strong></td>
      <td><code>io_uring</code>（<a class="src" data-src="include/fast_io_hosted/async/uring.h" data-line="12">uring.h</a>）<br><code>epoll</code>、<code>splice</code>（<a class="src" data-src="include/fast_io_hosted/async/epoll.h" data-line="1">epoll.h</a>）</td>
      <td>无锁单生产者/单消费者 SQ/CQ 环形缓冲区；启用 <code>IORING_SETUP_COOP_TASKRUN | IORING_SETUP_SINGLE_ISSUER</code></td>
      <td><code>IORING_OP_READ</code>/<code>WRITE</code>/<code>WRITEV</code>/<code>FSYNC</code>/<code>SYNC_FILE_RANGE</code>、融合 <code>RWF_DSYNC</code>/<code>RWF_ATOMIC</code>、<code>splice</code> 零拷贝</td>
    </tr>
    <tr>
      <td><strong>Windows 11 / Server 2022+</strong></td>
      <td><code>IoRing</code>（<a class="src" data-src="include/fast_io_hosted/async/nt.h" data-line="153">nt.h</a>）<br>RIO（<a class="src" data-src="include/fast_io_hosted/async/win32_rio.h" data-line="1">win32_rio.h</a>）</td>
      <td>直接调用 NT 原生 <code>NtCreateIoRing</code> / <code>NtSubmitIoRing</code>，绕过 Win32 封装锁</td>
      <td>批量文件 I/O、Registered I/O 套接字、<code>NtCopyFileChunk</code> 零拷贝（<a class="src" data-src="include/fast_io_hosted/async/nt_file_copy.h" data-line="1">nt_file_copy.h</a>）</td>
    </tr>
    <tr>
      <td><strong>Windows (NT / IOCP)</strong></td>
      <td>IOCP 与定位完成端口（<a class="src" data-src="include/fast_io_hosted/async/nt_positioned_port.h" data-line="1">nt_positioned_port.h</a>）</td>
      <td><code>NtSetInformationFile</code> 绑定完成端口 + 异步等待线程池</td>
      <td>互斥偏移并发读写 + 弹性等待补偿线程（<a class="src" data-src="include/fast_io_hosted/async/windows_wait.h" data-line="1">windows_wait.h</a>）</td>
    </tr>
    <tr>
      <td><strong>macOS / BSD</strong></td>
      <td><code>kqueue</code>（<a class="src" data-src="include/fast_io_hosted/async/kqueue.h" data-line="1">kqueue.h</a>）</td>
      <td>内联 <code>kevent</code> 变更列表（<code>EV_ADD | EV_ONESHOT</code>）</td>
      <td>单次 <code>kevent()</code> 批量注册多达 Q 个事件；支持 Darwin / FreeBSD 内核文件拷贝</td>
    </tr>
    <tr>
      <td><strong>可移植 POSIX</strong></td>
      <td><code>poll</code> / <code>select</code>（<a class="src" data-src="include/fast_io_hosted/async/poll.h" data-line="1">poll.h</a>）</td>
      <td>套接字/管道就绪事件轮询 + 非阻塞状态机</td>
      <td>最小 POSIX / 嵌入式环境的兜底方案</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="userspace-async">3. 基于并行层的用户态异步与协程桥接</h2>
<p>当设备不具备内核异步接口，或者协程内部需要执行 CPU 密集型计算（并行排序、加密、并行格式化）时，<code>fast_io</code> 将工作投递到共享的 <code>fast_io::parallel::work_stealing_pool</code>（<a class="src" data-src="include/fast_io_concept.h" data-line="124">fast_io_concept.h</a> 定理 21）：</p>
<ul>
  <li><strong>零热路径线程创建</strong>：用无锁 Chase-Lev 双端队列压入替代昂贵的 <code>O(N &middot; c_clone)</code> 系统线程创建。</li>
  <li><strong>弹性阻塞 I/O 补偿</strong>：当工作线程阻塞在传统同步系统调用上时，池调度器自动补充弹性工作线程，确保读写双方永不死锁。</li>
  <li><strong>协程显式迁移</strong>：通过 <code>schedule_on</code>、<code>schedule_on_node</code> 与 <code>schedule_coroutines_batch</code> 将协程直接切换至指定池或 NUMA 节点运行。</li>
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
  <p>命名空间：<code>fast_io::parallel</code>。源码：<a class="src" data-src="include/fast_io_hosted/async/parallel_coro.h" data-line="121">parallel_coro.h</a>。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code>（<code>parallel::scheduler</code>）</td><td>用于恢复执行该协程的目标调度器或 <code>work_stealing_pool</code>。</td><td>无参重载自动绑定 <code>global_scheduler()</code>。</td></tr>
      <tr><td>numa_node</td><td><code>std::size_t</code></td><td>将协程恢复执行绑定到的零基硬件 NUMA 节点索引。</td><td>单路或未启用 NUMA 时安全回退到默认节点。</td></tr>
      <tr><td>handles</td><td><code>std::coroutine_handle&lt;&gt; const*</code></td><td>指向连续悬挂协程句柄数组的指针，单次原子批入队。</td><td>必须包含 <code>count</code> 个有效非空协程句柄。</td></tr>
      <tr><td>count</td><td><code>std::size_t</code></td><td><code>handles</code> 数组中的协程句柄数量。</td><td>为 <code>0</code> 时直接空操作返回。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> <code>schedule_on</code> / <code>schedule_on_node</code> 返回供 <code>co_await</code> 使用的等待器；<code>schedule_coroutines_batch</code> 返回 <code>void</code>。</div>
  <div class="throws"><strong>异常：</strong> 全路径保证 <code>noexcept</code>。</div>
</div>
</div>

<h2 id="ring-demo">4. 交互演示：内核环 vs 用户态池批处理对比</h2>
<p>在下方交互演示中切换 <code>worker_pool</code> 与 <code>io_uring</code> / <code>IoRing</code>，调整批数量 <code>N</code> 与队列深度 <code>Q</code>，对比 <code>⌈N / Q⌉</code> 次批提交系统调用与逐个阻塞唤醒的差异：</p>
<div class="fio-widget" data-widget="async-anim" data-config='{"scenario":"wait_all","backend":"worker_pool"}'></div>
`
});
