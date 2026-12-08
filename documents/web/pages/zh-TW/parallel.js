FIO.page('zh-TW', 'parallel', {
  title: '多執行緒指示器 (mnp::parallel*)',
  lead: 'fast_io 如何將端點執行策略指示器（fast_io::mnp::parallel*）與執行緒池排程器（fast_io::parallel）解耦，並逐一詳解每個平行指示器與負載描述符參數的精確語義。',
  badges: [
    { kind: 'info', text: '兩趟前綴和平行輸出' },
    { kind: 'ok', text: 'P≤1 零開銷退回單執行緒' }
  ],
  html: String.raw`
<div class="callout note"><strong>在應用程式中使用 fast_io？</strong>請參閱使用者指南：<a href="#/tut-parallel">平行 I/O 與多執行緒排程</a></div>
<h2 id="role">1. 架構定位：為何需要獨立的平行層與指示器</h2>
<p>在 <code>fast_io</code> 中，多執行緒概念與具游標的循序串流嚴格分離，負責兩項核心職責：</p>
<ol>
  <li><strong>支撐使用者態非同步 I/O</strong>：於缺乏原生核心提交環的平台或阻塞裝置控制代碼上，由共用的 <code>work_stealing_pool</code> 負責非同步任務分派與彈性阻塞補償，避免為每筆請求建立作業系統執行緒（參閱 <a href="#/async-backends">OS 級非同步環 vs 使用者態平行非同步</a>）。</li>
  <li><strong>平行格式化、轉碼與區域寫入</strong>：透過 <code>mnp::parallel*</code> 指示器與平行負載描述符（<code>mnp::parallel_range</code>、<code>parallel_fill</code>、<code>parallel_pipeline</code> 等），<code>io::rprint</code> / <code>pprint</code> / <code>rrtransmit</code> 於多核心間平行格式化並以前綴和精準定位，輸出位元組與單執行緒執行完全一致（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="2256">parallel_io.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="9325">parallel/impl.h</a>）。</li>
</ol>

<h2 id="interactive-anim">2. 深度動畫：工作竊取、3 級拓撲竊取與兩趟前綴和</h2>
<p>調整執行緒池大小 <code>P</code>（試著將 <code>P = 1</code> 觀察單執行緒零開銷直通路徑）、切換排程策略、編輯輸入項目與粒度 <code>grain</code>，單步追蹤遞迴分裂、CCX &rarr; NUMA &rarr; Remote 三級竊取與互斥位移前綴和寫入：</p>
<div class="fio-widget" data-widget="parallel-anim" data-config='{"pool":8,"hint":"parallel","grain":2}'></div>

<h2 id="endpoint-hints">3. 端點指示器（<code>mnp::parallel*</code> 逐參數詳表）</h2>
<p>每個端點指示器皆提供兩組多載：預設使用全域排程器 <code>fast_io::parallel::global_scheduler()</code>，或顯式傳入符合 <code>fast_io::parallel::scheduler</code> 概念之排程器參考 <code>S &amp;sched</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="2256">parallel_io.h</a>）。</p>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T>
[[nodiscard]] inline constexpr auto parallel(T &&value) noexcept;

template <fast_io::parallel::scheduler S, typename T>
[[nodiscard]] inline constexpr auto parallel(S &sched, T &&value) noexcept;
</script>
<div class="api-body">
  <p>預設動態工作竊取策略（<code>schedule_kind::work_stealing</code>）。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code>（<code>parallel::scheduler</code>）</td><td>選填顯式執行緒池或排程器實例參考（如 <code>work_stealing_pool</code>）。</td><td>省略時自動綁定 <code>global_scheduler()</code>。</td></tr>
      <tr><td>value</td><td><code>T&amp;&amp;</code>（尚未經平行註解之物件）</td><td>目標端點（如 <code>oregion_view</code>、<code>posix_file</code>）或已被 <code>mnp::async</code> / <code>mnp::tx::*</code> 包裹的端點。</td><td>左值採借用，右值採移動捕獲。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong> <code>basic_parallel_hint&lt;S* | default_scheduler_tag, T&gt;</code>。</div>
  <div class="throws"><strong>例外：</strong> 保證 <code>noexcept</code>。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T>
[[nodiscard]] inline constexpr auto parallel_static(T &&value, std::size_t grain = 0u) noexcept;
template <fast_io::parallel::scheduler S, typename T>
[[nodiscard]] inline constexpr auto parallel_static(S &sched, T &&value, std::size_t grain = 0u) noexcept;

template <typename T>
[[nodiscard]] inline constexpr auto parallel_grained(std::size_t grain, T &&value) noexcept;
template <fast_io::parallel::scheduler S, typename T>
[[nodiscard]] inline constexpr auto parallel_grained(S &sched, std::size_t grain, T &&value) noexcept;

template <typename T>
[[nodiscard]] inline constexpr auto parallel_streaming(T &&value, std::size_t grain = 0u) noexcept;
template <fast_io::parallel::scheduler S, typename T>
[[nodiscard]] inline constexpr auto parallel_streaming(S &sched, T &&value, std::size_t grain = 0u) noexcept;
</script>
<div class="api-body">
  <p>靜態均衡切分、顯式粒度控制與非時態繞過快取串流寫出指示器。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code>（<code>parallel::scheduler</code>）</td><td>選填顯式排程器或執行緒池參考。</td><td>省略時使用 <code>global_scheduler()</code>。</td></tr>
      <tr><td>value</td><td><code>T&amp;&amp;</code></td><td>欲裝飾的端點或運算元。</td><td>請注意 <code>parallel_grained</code> 中 <code>grain</code> 位於 <code>value</code> 之前！</td></tr>
      <tr><td>grain</td><td><code>std::size_t</code></td><td>每個葉分片最小元素數/位元組數；低於此門檻不再分裂（對應 OpenMP <code>schedule(static, grain)</code>）。</td><td><code>0u</code> 依 L2/SMT 快取預算自動決定最佳粒度。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong> 分別建立 <code>schedule_kind::static_balanced</code>、<code>work_stealing</code> + <code>grain</code> 或啟用非時態寫入（<code>prefer_non_temporal = true</code>）之 <code>basic_parallel_hint</code>。</div>
  <div class="throws"><strong>例外：</strong> <code>noexcept</code>。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T>
[[nodiscard]] inline constexpr auto parallel_affinity(
    fast_io::parallel::affinity_partitioner &part, T &&value, std::size_t grain = 0u) noexcept;
template <fast_io::parallel::scheduler S, typename T>
[[nodiscard]] inline constexpr auto parallel_affinity(
    S &sched, fast_io::parallel::affinity_partitioner &part, T &&value, std::size_t grain = 0u) noexcept;

template <typename T>
[[nodiscard]] inline constexpr auto parallel_numa(std::size_t numa_node, T &&value) noexcept;
template <fast_io::parallel::scheduler S, typename T>
[[nodiscard]] inline constexpr auto parallel_numa(S &sched, std::size_t numa_node, T &&value) noexcept;
</script>
<div class="api-body">
  <p>硬體快取與 NUMA 拓撲親和指示器。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>part</td><td><code>parallel::affinity_partitioner&amp;</code></td><td>有狀態親和分區器，記錄各分片上次執行的工作執行緒槽位，提高熱 L1/L2 快取命中率。</td><td>生命週期必須覆蓋整次操作。</td></tr>
      <tr><td>numa_node</td><td><code>std::size_t</code></td><td>零基目標 NUMA 節點索引，將任務與 Slab 記憶體配置鎖定至指定節點。</td><td>內部以 <code>-1</code> 代表不限定節點。</td></tr>
      <tr><td>grain</td><td><code>std::size_t</code></td><td>選填顯式分片粒度。</td><td>預設 <code>0u</code> 自動調優。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong> 具備 <code>schedule_kind::numa_affinity</code> 選項之 <code>basic_parallel_hint</code>。</div>
  <div class="throws"><strong>例外：</strong> <code>noexcept</code>。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <fast_io::parallel::backend B>
[[nodiscard]] inline constexpr auto parallel_enter(B &backend) noexcept;

template <fast_io::parallel::backend B>
[[nodiscard]] inline constexpr auto parallel_global_enter(B &backend) noexcept;
</script>
<div class="api-body">
  <p>置於列印參數串流內的執行後端切換標記（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="2270">parallel_io.h</a>）。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>backend</td><td><code>B&amp;</code>（<code>parallel::backend</code>）</td><td>後端排程器權杖（原生池、TBB、OpenMP 或自訂 CPO）。<code>parallel_enter</code> 套用於本次呼叫後續參數；<code>parallel_global_enter</code> 亦切換全域預設後端。</td><td>輸出 0 位元組（<code>print_reserve_size == 0</code>）。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong> <code>basic_parallel_enter_marker&lt;B*, PersistGlobal&gt;</code>。</div>
  <div class="throws"><strong>例外：</strong> <code>noexcept</code>。</div>
</div>
</div>

<h2 id="range-descriptors">4. 平行負載描述符（<code>mnp::parallel_*</code> 全參數目錄）</h2>
<p>作為格式化參數傳給 <code>io::rprint</code>、<code>io::pprint</code>、<code>io::print</code> 或 <code>io::scan</code>（<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="9325">parallel/impl.h</a>）：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>描述符建構函式</th><th>全部參數與用途說明</th></tr></thead>
  <tbody>
    <tr>
      <td><code>parallel_range(first, last, max_bytes_per_item, fn)</code><br><code>parallel_range(rng, max_bytes_per_item, fn)</code></td>
      <td><code>first, last</code>（隨機存取迭代器）或 <code>rng</code>（隨機存取範圍）；<code>max_bytes_per_item</code>（單項目輸出估計上限，如 <code>16u</code>）；<code>fn(sink, elem)</code> 項目格式化回呼。</td>
    </tr>
    <tr>
      <td><code>parallel_records&lt;Char&gt;(item_count, max_bytes_per_item, fn)</code></td>
      <td><code>item_count</code>（邏輯記錄總數 <code>0..item_count-1</code>）；<code>max_bytes_per_item</code>；<code>fn(sink, index)</code> 依索引格式化回呼。</td>
    </tr>
    <tr>
      <td><code>parallel_fill(byte_val, count)</code></td>
      <td><code>byte_val</code>（填充位元組 <code>std::byte</code>）；<code>count</code>（總填充位元組數 <code>size_t</code>，大緩衝區自動啟用多核心 SIMD/NT 寫入）。</td>
    </tr>
    <tr>
      <td><code>parallel_scatter(specs, count)</code> / <code>(rng)</code></td>
      <td><code>specs</code>（<code>region_copy_spec const*</code> 陣列，每項為 <code>{src, dst_offset, len}</code>）與筆數 <code>count</code>，或連續容器 <code>rng</code>。</td>
    </tr>
    <tr>
      <td><code>parallel_lines(scan_fn, delim = '\n')</code><br><code>parallel_lines_ordered(parse_fn, commit_fn, delim)</code></td>
      <td><code>scan_fn(shard)</code> 或平行 <code>parse_fn(shard)</code> + 保序 <code>commit_fn(parsed)</code>；<code>delim</code>（換行邊界位元組，執行緒自動對齊分隔符號）。</td>
    </tr>
    <tr>
      <td><code>parallel_chunks(chunk_bytes, chunk_fn)</code></td>
      <td><code>chunk_bytes</code>（目標分塊大小）；<code>chunk_fn(chunk_idx, span)</code> 分塊處理回呼。</td>
    </tr>
    <tr>
      <td><code>parallel_feeder_print&lt;Item, Char&gt;(seeds, max_bytes, body_fn)</code></td>
      <td><code>seeds</code>（初始種子範圍）；<code>max_bytes</code>；<code>body_fn(item, feeder, sink)</code> 支援於執行中向 <code>feeder</code> 動態投遞新工作。</td>
    </tr>
    <tr>
      <td><code>parallel_transcode(engine, payload)</code></td>
      <td><code>engine</code>（有界轉碼器如 <code>utf8_to_utf16</code>）；<code>payload</code>（來源資料範圍，依 UTF 碼點邊界自動對齊並平行轉碼）。</td>
    </tr>
    <tr>
      <td><code>parallel_pipeline(max_in_flight, in_st, xf_st[, out_st])</code></td>
      <td><code>max_in_flight</code>（最大在途權杖數）；各階段透過 <code>serial_in_order(fn)</code>、<code>serial_out_of_order(fn)</code> 或 <code>parallel_stage(fn)</code> 組合。</td>
    </tr>
  </tbody>
</table>
</div>
`
});
