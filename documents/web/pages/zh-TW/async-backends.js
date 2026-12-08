FIO.page('zh-TW', 'async-backends', {
  title: 'OS 級非同步環 vs 使用者態平行非同步',
  lead: 'fast_io 在兩個明確分離的層級實作非同步：直接對接作業系統核心的提交/完成環（io_uring、IoRing/IOCP、kqueue、就緒輪詢）與依託平行層執行緒池的使用者態非同步。',
  badges: [
    { kind: 'info', text: '雙層非同步執行架構' },
    { kind: 'ok', text: '⌈N / Q⌉ 系統呼叫攤銷' }
  ],
  html: String.raw`
<div class="callout note"><strong>在應用程式中使用 fast_io？</strong>請參閱使用者指南：<a href="#/tut-async">非同步 I/O 使用指南</a></div>
<h2 id="two-levels">1. 為何非同步必須分為 OS 級與使用者態兩層</h2>
<p>並非所有作業系統或控制代碼型別皆支援真正的核心非同步 I/O：一般快取檔案、阻塞式第三方驅動程式或嵌入式目標缺少核心提交環。<code>fast_io</code> 以統一的 <code>mnp::async</code> 語法無縫涵蓋兩層執行引擎：</p>
<div class="grid-2">
  <div class="card layer-card async">
    <h4>第一層 · 作業系統核心級非同步</h4>
    <p>直接對應至核心非同步環與事件多工（<a class="src" data-src="include/fast_io_hosted/async/impl.h" data-line="1">fast_io_hosted/async/</a>）。多個請求於使用者態累積後以 <code>⌈N / Q⌉</code> 次系統呼叫批次提交。</p>
  </div>
  <div class="card layer-card parallel">
    <h4>第二層 · 基於平行層的使用者態非同步</h4>
    <p>建置於 <code>fast_io::parallel</code> 工作竊取執行緒池之上（<a class="src" data-src="include/fast_io_hosted/async/worker.h" data-line="1">worker.h</a>、<a class="src" data-src="include/fast_io_hosted/async/parallel_coro.h" data-line="1">parallel_coro.h</a>），用於無核心非同步之平台與彈性阻塞補償。</p>
  </div>
</div>

<h2 id="os-backends">2. 作業系統核心級非同步矩陣</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>作業系統 / 核心</th><th>後端機制與標頭檔</th><th>提交 / 完成模型</th><th>批次與零拷貝特性</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>Linux</strong></td>
      <td><code>io_uring</code>（<a class="src" data-src="include/fast_io_hosted/async/uring.h" data-line="12">uring.h</a>）<br><code>epoll</code>、<code>splice</code>（<a class="src" data-src="include/fast_io_hosted/async/epoll.h" data-line="1">epoll.h</a>）</td>
      <td>無鎖 SPSC SQ/CQ 環形緩衝區；啟用 <code>IORING_SETUP_COOP_TASKRUN | IORING_SETUP_SINGLE_ISSUER</code></td>
      <td><code>IORING_OP_READ</code>/<code>WRITE</code>/<code>WRITEV</code>/<code>FSYNC</code>/<code>SYNC_FILE_RANGE</code>、融合 <code>RWF_DSYNC</code>/<code>RWF_ATOMIC</code>、<code>splice</code> 零拷貝</td>
    </tr>
    <tr>
      <td><strong>Windows 11 / Server 2022+</strong></td>
      <td><code>IoRing</code>（<a class="src" data-src="include/fast_io_hosted/async/nt.h" data-line="153">nt.h</a>）<br>RIO（<a class="src" data-src="include/fast_io_hosted/async/win32_rio.h" data-line="1">win32_rio.h</a>）</td>
      <td>直接呼叫 NT 原生 <code>NtCreateIoRing</code> / <code>NtSubmitIoRing</code>，繞過 Win32 封裝鎖</td>
      <td>批次檔案 I/O、Registered I/O 通訊端、<code>NtCopyFileChunk</code> 零拷貝（<a class="src" data-src="include/fast_io_hosted/async/nt_file_copy.h" data-line="1">nt_file_copy.h</a>）</td>
    </tr>
    <tr>
      <td><strong>Windows (NT / IOCP)</strong></td>
      <td>IOCP 與定位完成埠（<a class="src" data-src="include/fast_io_hosted/async/nt_positioned_port.h" data-line="1">nt_positioned_port.h</a>）</td>
      <td><code>NtSetInformationFile</code> 綁定完成埠 + 非同步等待執行緒池</td>
      <td>互斥位移並行讀寫 + 彈性等待補償執行緒（<a class="src" data-src="include/fast_io_hosted/async/windows_wait.h" data-line="1">windows_wait.h</a>）</td>
    </tr>
    <tr>
      <td><strong>macOS / BSD</strong></td>
      <td><code>kqueue</code>（<a class="src" data-src="include/fast_io_hosted/async/kqueue.h" data-line="1">kqueue.h</a>）</td>
      <td>內聯 <code>kevent</code> 變更清單（<code>EV_ADD | EV_ONESHOT</code>）</td>
      <td>單次 <code>kevent()</code> 批次註冊最多 Q 個事件；支援 Darwin / FreeBSD 檔案卸載拷貝</td>
    </tr>
    <tr>
      <td><strong>可攜 POSIX</strong></td>
      <td><code>poll</code> / <code>select</code>（<a class="src" data-src="include/fast_io_hosted/async/poll.h" data-line="1">poll.h</a>）</td>
      <td>通訊端/管線就緒事件輪詢 + 非阻塞狀態機</td>
      <td>最小 POSIX / 嵌入式環境的保底後端</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="userspace-async">3. 基於平行層的使用者態非同步與協程橋接</h2>
<p>當裝置缺乏核心非同步介面，或協程內含 CPU 密集運算（平行排序、加密、平行格式化）時，<code>fast_io</code> 將工作排入共用的 <code>fast_io::parallel::work_stealing_pool</code>（<a class="src" data-src="include/fast_io_concept.h" data-line="124">fast_io_concept.h</a> 定理 21）：</p>
<ul>
  <li><strong>零熱路徑執行緒建立</strong>：以無鎖 Chase-Lev 雙端佇列推入取代昂貴的 <code>O(N &middot; c_clone)</code> 作業系統執行緒建立。</li>
  <li><strong>彈性阻塞 I/O 補償</strong>：當背景執行緒阻塞於同步系統呼叫時，排程器自動補充彈性工作執行緒以避免死結。</li>
  <li><strong>協程顯式遷移</strong>：透過 <code>schedule_on</code>、<code>schedule_on_node</code> 與 <code>schedule_coroutines_batch</code> 將協程切換至指定執行緒池或 NUMA 節點執行。</li>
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
  <p>命名空間：<code>fast_io::parallel</code>。原始碼：<a class="src" data-src="include/fast_io_hosted/async/parallel_coro.h" data-line="121">parallel_coro.h</a>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code>（<code>parallel::scheduler</code>）</td><td>負責恢復執行該協程的目標排程器或 <code>work_stealing_pool</code>。</td><td>無參數多載自動綁定 <code>global_scheduler()</code>。</td></tr>
      <tr><td>numa_node</td><td><code>std::size_t</code></td><td>將協程恢復綁定至指定零基硬體 NUMA 節點索引。</td><td>單插槽系統自動安全退回預設節點。</td></tr>
      <tr><td>handles</td><td><code>std::coroutine_handle&lt;&gt; const*</code></td><td>連續暫停協程控制代碼陣列指標，單次原子批次入佇列。</td><td>必須包含 <code>count</code> 個有效非空協程控制代碼。</td></tr>
      <tr><td>count</td><td><code>std::size_t</code></td><td><code>handles</code> 陣列中的協程數量。</td><td>為 <code>0</code> 時為 O(1) 空操作。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong> <code>schedule_on</code> / <code>schedule_on_node</code> 回傳可供 <code>co_await</code> 的等待器；<code>schedule_coroutines_batch</code> 回傳 <code>void</code>。</div>
  <div class="throws"><strong>例外：</strong> 全路徑保證 <code>noexcept</code>。</div>
</div>
</div>

<h2 id="ring-demo">4. 互動示範：核心環 vs 使用者態執行緒池批次比較</h2>
<p>於下方動畫切換 <code>worker_pool</code> 與 <code>io_uring</code> / <code>IoRing</code>，調整批次大小 <code>N</code> 與佇列深度 <code>Q</code>，比較 <code>⌈N / Q⌉</code> 次批次提交系統呼叫與逐筆阻塞喚醒之差異：</p>
<div class="fio-widget" data-widget="async-anim" data-config='{"scenario":"wait_all","backend":"worker_pool"}'></div>
`
});
