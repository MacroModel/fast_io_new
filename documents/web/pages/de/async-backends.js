FIO.page('de', 'async-backends', {
  title: 'OS-Async-Ringe vs. Userspace-Parallel-Async',
  lead: 'fast_io trennt Asynchronität strikt in zwei Ausführungsebenen: native Kernel-Ringe (io_uring, IoRing/IOCP, kqueue, Poll) und Userspace-Worker-Pools auf Basis der Parallelschicht.',
  badges: [
    { kind: 'info', text: 'Zwei Ausführungsebenen' },
    { kind: 'ok', text: '⌈N / Q⌉ Ring-Batching' }
  ],
  html: String.raw`
<div class="callout note"><strong>Sie nutzen fast_io in Ihrer Anwendung?</strong> Siehe Anwender-Leitfaden: <a href="#/tut-async">Asynchrone E/A nutzen</a></div>
<h2 id="two-levels">1. Warum Async zwei Ebenen besitzt</h2>
<p>Nicht jedes Betriebssystem und nicht jeder Deskriptor unterstützt echte Kernel-Asynchronität. Reguläre gepufferte Dateien oder blockierende Bibliotheken besitzen oft keinen Kernel-Ring. <code>fast_io</code> vereint beide Ebenen unter derselben Syntax <code>mnp::async</code>:</p>
<div class="grid-2">
  <div class="card layer-card async">
    <h4>Ebene A · OS-Kernel-Async</h4>
    <p>Nutzt Kernel-Submission/Completion-Ringe unter <a class="src" data-src="include/fast_io_hosted/async/impl.h" data-line="1">fast_io_hosted/async/</a>. N Operationen werden in <code>⌈N / Q⌉</code> Syscalls gebündelt.</p>
  </div>
  <div class="card layer-card parallel">
    <h4>Ebene B · Userspace-Async auf der Parallelschicht</h4>
    <p>Läuft auf dem Work-Stealing-Pool von <code>fast_io::parallel</code> (<a class="src" data-src="include/fast_io_hosted/async/worker.h" data-line="1">worker.h</a>, <a class="src" data-src="include/fast_io_hosted/async/parallel_coro.h" data-line="1">parallel_coro.h</a>) inkl. elastischer Blockade-Kompensation.</p>
  </div>
</div>

<h2 id="os-backends">2. Matrix der Kernel-Async-Backends</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>OS / Kernel</th><th>Mechanismus &amp; Header</th><th>Submission- / Completion-Modell</th><th>Batch- &amp; Zero-Copy-Features</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>Linux</strong></td>
      <td><code>io_uring</code> (<a class="src" data-src="include/fast_io_hosted/async/uring.h" data-line="12">uring.h</a>)<br><code>epoll</code>, <code>splice</code> (<a class="src" data-src="include/fast_io_hosted/async/epoll.h" data-line="1">epoll.h</a>)</td>
      <td>Lock-freier SPSC SQ/CQ-Ring mit <code>IORING_SETUP_COOP_TASKRUN | IORING_SETUP_SINGLE_ISSUER</code></td>
      <td><code>IORING_OP_READ</code>/<code>WRITE</code>/<code>WRITEV</code>/<code>FSYNC</code>/<code>SYNC_FILE_RANGE</code>, fusioniertes <code>RWF_DSYNC</code>/<code>RWF_ATOMIC</code>, <code>splice</code></td>
    </tr>
    <tr>
      <td><strong>Windows 11+</strong></td>
      <td><code>IoRing</code> (<a class="src" data-src="include/fast_io_hosted/async/nt.h" data-line="153">nt.h</a>)<br>RIO (<a class="src" data-src="include/fast_io_hosted/async/win32_rio.h" data-line="1">win32_rio.h</a>)</td>
      <td>NT-natives <code>NtCreateIoRing</code> / <code>NtSubmitIoRing</code> ohne Win32-Wrapper-Locks</td>
      <td>Gebündelte Datei-E/A, Registered-I/O-Sockets, <code>NtCopyFileChunk</code></td>
    </tr>
    <tr>
      <td><strong>Windows (NT / IOCP)</strong></td>
      <td>IOCP &amp; Positioned Ports (<a class="src" data-src="include/fast_io_hosted/async/nt_positioned_port.h" data-line="1">nt_positioned_port.h</a>)</td>
      <td><code>NtSetInformationFile</code>-Completion-Port + elastische Wait-Pools</td>
      <td>Disjunkte positionierte Zugriffe + <a class="src" data-src="include/fast_io_hosted/async/windows_wait.h" data-line="1">windows_wait.h</a></td>
    </tr>
    <tr>
      <td><strong>macOS / BSD</strong></td>
      <td><code>kqueue</code> (<a class="src" data-src="include/fast_io_hosted/async/kqueue.h" data-line="1">kqueue.h</a>)</td>
      <td>Inline-Changelist <code>kevent</code> mit <code>EV_ADD | EV_ONESHOT</code></td>
      <td>Bis zu Q Events je <code>kevent()</code>-Aufruf; Darwin-/FreeBSD-Copy-Offload</td>
    </tr>
    <tr>
      <td><strong>POSIX portabel</strong></td>
      <td><code>poll</code> / <code>select</code> (<a class="src" data-src="include/fast_io_hosted/async/poll.h" data-line="1">poll.h</a>)</td>
      <td>Bereitschafts-Polling + nichtblockierender Zustandsautomat</td>
      <td>Zuverlässiger Fallback auf minimalen POSIX-Zielen</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="userspace-async">3. Userspace-Async auf der Parallelschicht &amp; Koroutinen-Brücke</h2>
<p>Fehlt ein nativer Kernel-Ring oder enthält eine Koroutine CPU-Arbeit (Sortieren, Krypto, parallele Formatierung), nutzt <code>fast_io</code> den gemeinsamen <code>work_stealing_pool</code> (<a class="src" data-src="include/fast_io_concept.h" data-line="124">fast_io_concept.h</a> Satz 21):</p>
<ul>
  <li><strong>Keine Thread-Erzeugung pro Request</strong>: ersetzt <code>O(N &middot; c_clone)</code> OS-Thread-Starts durch lock-freies Einreihen in Chase-Lev-Deques.</li>
  <li><strong>Elastische Blockade-Kompensation</strong>: blockieren Worker in Alt-Syscalls, startet der Pool temporäre Ausgleichs-Threads und verhindert Deadlocks.</li>
  <li><strong>Explizite Koroutinen-Zuweisung</strong>: <code>schedule_on</code>, <code>schedule_on_node</code> und <code>schedule_coroutines_batch</code> verlegen Koroutinen gezielt auf Worker oder NUMA-Knoten.</li>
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
  <p>Namensraum: <code>fast_io::parallel</code>. Quelle: <a class="src" data-src="include/fast_io_hosted/async/parallel_coro.h" data-line="121">parallel_coro.h</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Typ / Konzept</th><th>Bedeutung &amp; gültige Werte</th><th>Standard / Hinweis</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code> (<code>parallel::scheduler</code>)</td><td>Ziel-Scheduler oder <code>work_stealing_pool</code> für das Fortsetzen der Koroutine.</td><td>Überladung ohne Parameter nutzt <code>global_scheduler()</code>.</td></tr>
      <tr><td>numa_node</td><td><code>std::size_t</code></td><td>Nullbasierter Hardware-NUMA-Knotenindex für Cache-Affinität.</td><td>Fällt auf Einzel-Socket-Systemen sicher zurück.</td></tr>
      <tr><td>handles</td><td><code>std::coroutine_handle&lt;&gt; const*</code></td><td>Zusammenhängendes Array suspendierter Koroutinen-Handles für Batch-Submission.</td><td>Muss <code>count</code> gültige Handles enthalten.</td></tr>
      <tr><td>count</td><td><code>std::size_t</code></td><td>Anzahl der Handles in <code>handles</code>.</td><td><code>0</code> ist eine O(1)-Nulloperation.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Rückgabe:</strong> <code>schedule_on</code> / <code>schedule_on_node</code> liefern einen <code>co_await</code>-fähigen Awaiter; <code>schedule_coroutines_batch</code> gibt <code>void</code> zurück.</div>
  <div class="throws"><strong>Ausnahmen:</strong> Durchgehend <code>noexcept</code>.</div>
</div>
</div>

<h2 id="ring-demo">4. Interaktiver Vergleich: Kernel-Ring vs. Userspace-Pool</h2>
<p>Schalten Sie unten zwischen <code>worker_pool</code> und <code>io_uring</code> / <code>IoRing</code> um und variieren Sie Batch-Größe <code>N</code> sowie Ringtiefe <code>Q</code>:</p>
<div class="fio-widget" data-widget="async-anim" data-config='{"scenario":"wait_all","backend":"worker_pool"}'></div>
`
});
