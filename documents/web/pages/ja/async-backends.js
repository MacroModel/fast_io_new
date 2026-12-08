FIO.page('ja', 'async-backends', {
  title: 'OS 非同期リング vs ユーザー空間並列非同期',
  lead: 'fast_io は 2 つの明確に分離されたレベルで非同期を実現します：カーネル投入／完了リング（io_uring・IoRing/IOCP・kqueue）と、並列層のワークスティーリング・プール上のユーザー空間非同期です。',
  badges: [
    { kind: 'info', text: '2 階層非同期実行' },
    { kind: 'ok', text: '⌈N / Q⌉ バッチ投入' }
  ],
  html: String.raw`
<div class="callout note"><strong>アプリケーションで fast_io を使いますか？</strong>ユーザーガイドを参照：<a href="#/tut-async">非同期 I/O ガイド</a></div>
<h2 id="two-levels">1. 非同期を OS レベルとユーザー空間に分ける理由</h2>
<p>すべての環境やファイル記述子が真のカーネル非同期 I/O を備えるわけではありません。通常ファイルやブロッキング API を含む構成でも、<code>fast_io</code> は同一の <code>mnp::async</code> 構文で 2 つのレベルを透過的に統合します：</p>
<div class="grid-2">
  <div class="card layer-card async">
    <h4>レベル A · OS カーネル非同期</h4>
    <p><a class="src" data-src="include/fast_io_hosted/async/impl.h" data-line="1">fast_io_hosted/async/</a> 内のカーネルリングと多重化ループに直接接続し、N 件の要求を <code>⌈N / Q⌉</code> 回のシステムコールへ集約します。</p>
  </div>
  <div class="card layer-card parallel">
    <h4>レベル B · 並列層上のユーザー空間非同期</h4>
    <p><code>fast_io::parallel</code> のワークスティーリングプールを基盤とし（<a class="src" data-src="include/fast_io_hosted/async/worker.h" data-line="1">worker.h</a>、<a class="src" data-src="include/fast_io_hosted/async/parallel_coro.h" data-line="1">parallel_coro.h</a>）、カーネル非同期非対応環境と弾性ブロッキング補償を担います。</p>
  </div>
</div>

<h2 id="os-backends">2. OS レベル非同期バックエンド一覧</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>OS / カーネル</th><th>機構・ヘッダー</th><th>投入 / 完了モデル</th><th>バッチ・ゼロコピー特性</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>Linux</strong></td>
      <td><code>io_uring</code>（<a class="src" data-src="include/fast_io_hosted/async/uring.h" data-line="12">uring.h</a>）<br><code>epoll</code>・<code>splice</code>（<a class="src" data-src="include/fast_io_hosted/async/epoll.h" data-line="1">epoll.h</a>）</td>
      <td>ロックフリー SPSC SQ/CQ リング；<code>IORING_SETUP_COOP_TASKRUN | IORING_SETUP_SINGLE_ISSUER</code></td>
      <td><code>IORING_OP_READ</code>/<code>WRITE</code>/<code>WRITEV</code>/<code>FSYNC</code>/<code>SYNC_FILE_RANGE</code>、融合 <code>RWF_DSYNC</code>/<code>RWF_ATOMIC</code>、<code>splice</code> オフロード</td>
    </tr>
    <tr>
      <td><strong>Windows 11+</strong></td>
      <td><code>IoRing</code>（<a class="src" data-src="include/fast_io_hosted/async/nt.h" data-line="153">nt.h</a>）<br>RIO（<a class="src" data-src="include/fast_io_hosted/async/win32_rio.h" data-line="1">win32_rio.h</a>）</td>
      <td>Win32 ロックを介さない NT ネイティブ <code>NtCreateIoRing</code> / <code>NtSubmitIoRing</code></td>
      <td>バッチファイル I/O、Registered I/O ソケット、<code>NtCopyFileChunk</code> オフロード</td>
    </tr>
    <tr>
      <td><strong>Windows (NT / IOCP)</strong></td>
      <td>IOCP / Positioned Ports（<a class="src" data-src="include/fast_io_hosted/async/nt_positioned_port.h" data-line="1">nt_positioned_port.h</a>）</td>
      <td><code>NtSetInformationFile</code> による完了ポート関連付け＋待機プール</td>
      <td>位置指定並行読み書き＋弾性待機ワーカー（<a class="src" data-src="include/fast_io_hosted/async/windows_wait.h" data-line="1">windows_wait.h</a>）</td>
    </tr>
    <tr>
      <td><strong>macOS / BSD</strong></td>
      <td><code>kqueue</code>（<a class="src" data-src="include/fast_io_hosted/async/kqueue.h" data-line="1">kqueue.h</a>）</td>
      <td><code>EV_ADD | EV_ONESHOT</code> のインライン changelist バッチ</td>
      <td>最大 Q イベントを 1 回の <code>kevent()</code> で投入；Darwin/FreeBSD コピー機構対応</td>
    </tr>
    <tr>
      <td><strong>POSIX 汎用</strong></td>
      <td><code>poll</code> / <code>select</code>（<a class="src" data-src="include/fast_io_hosted/async/poll.h" data-line="1">poll.h</a>）</td>
      <td>ソケット/パイプのレディ状態監視＋非ブロッキングステートマシン</td>
      <td>最小 POSIX / 組み込み環境向けフォールバック</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="userspace-async">3. 並列層によるユーザー空間非同期・コルーチン連携</h2>
<p>カーネル非同期を持たないデバイスや、非同期フロー内の CPU 並列処理（ソート、暗号化、並列整形）は、共有の <code>fast_io::parallel::work_stealing_pool</code> へルーティングされます（<a class="src" data-src="include/fast_io_concept.h" data-line="124">fast_io_concept.h</a> 定理 21）：</p>
<ul>
  <li><strong>リクエスト単位のスレッド生成ゼロ</strong>：OS スレッド生成コスト <code>O(N &middot; c_clone)</code> を Chase-Lev デックのロックフリー投入へ置換。</li>
  <li><strong>弾性ブロッキング補償</strong>：同期 I/O でワーカーがブロックしても、プールが補助ワーカーを弾性的に補充してデッドロックを防止。</li>
  <li><strong>コルーチン移行プリミティブ</strong>：<code>schedule_on</code>・<code>schedule_on_node</code>・<code>schedule_coroutines_batch</code> で実行先プールや NUMA ノードを指定可能。</li>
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
  <p>名前空間：<code>fast_io::parallel</code>。ソース：<a class="src" data-src="include/fast_io_hosted/async/parallel_coro.h" data-line="121">parallel_coro.h</a>。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code>（<code>parallel::scheduler</code>）</td><td>コルーチンを再開するスケジューラまたは <code>work_stealing_pool</code>。</td><td>引数なしオーバーロードは <code>global_scheduler()</code> を使用。</td></tr>
      <tr><td>numa_node</td><td><code>std::size_t</code></td><td>再開先を固定する 0 始まりのハードウェア NUMA ノード番号。</td><td>単一ノード環境では安全にフォールバック。</td></tr>
      <tr><td>handles</td><td><code>std::coroutine_handle&lt;&gt; const*</code></td><td>単一バッチでキュー投入する停止中コルーチンハンドルの連続配列。</td><td><code>count</code> 個の有効な非 null ハンドルを指すこと。</td></tr>
      <tr><td>count</td><td><code>std::size_t</code></td><td><code>handles</code> 配列の要素数。</td><td><code>0</code> の場合は O(1) 何もしない。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong> <code>schedule_on</code> / <code>schedule_on_node</code> は <code>co_await</code> 用アウェイタ、<code>schedule_coroutines_batch</code> は <code>void</code>。</div>
  <div class="throws"><strong>例外：</strong> すべて <code>noexcept</code>。</div>
</div>
</div>

<h2 id="ring-demo">4. リングバッチ＆バックエンド切替アニメーション</h2>
<p>下のアニメーションで <code>worker_pool</code> と <code>io_uring</code> / <code>IoRing</code> を切り替え、バッチ数 <code>N</code> とキュー深さ <code>Q</code> を変えて <code>⌈N / Q⌉</code> 回へのシステムコール削減を確認してください：</p>
<div class="fio-widget" data-widget="async-anim" data-config='{"scenario":"wait_all","backend":"worker_pool"}'></div>
`
});
