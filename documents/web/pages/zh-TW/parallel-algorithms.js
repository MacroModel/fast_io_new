FIO.page('zh-TW', 'parallel-algorithms', {
  title: '排程器格、工作竊取與 NUMA',
  lead: 'fast_io 如何將平行執行抽象為 4 級 CDP 排程器概念格，結合 CCX/NUMA 三級 Chase-Lev 工作竊取、受 SMT L2 容量約束的 NUMA Slab、純 CPU 平行演算法族以及兩趟前綴和 SRP I/O 分片。',
  badges: [
    { kind: 'info', text: '4 級排程器概念格' },
    { kind: 'ok', text: '零開銷單執行緒退化' }
  ],
  html: String.raw`
<div class="callout note"><strong>在應用程式中使用 fast_io？</strong>請參閱使用者指南：<a href="#/tut-parallel">平行 I/O 與多執行緒排程</a></div>
<h2 id="scheduler-lattice">1. 四級正交排程器概念格</h2>
<p>前一篇 <a href="#/parallel">多執行緒指示器 (<code>mnp::parallel*</code>)</a> 介紹了端點執行策略包裹器與負載描述符，本頁深入底層的 <code>fast_io::parallel</code> 排程器格、核心詞彙型別、純 CPU 平行演算法，以及它們如何驅動 SRP I/O 分片（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="700">parallel_io.h</a>）。</p>
<p><code>fast_io::parallel</code> 中的所有排程器構成 4 級概念導向程式設計（CDP）格。演算法僅要求其所需的最低層級；同時型別擦除控制代碼 <code>executor_ref</code> 將模板膨脹從 <code>Kernels &times; Schedulers</code> 收斂為 <code>Kernels + Schedulers</code>：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>概念層級</th><th>概念名稱與原始碼</th><th>必要 CPO 客製點</th><th>典型實作與職責</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>Level 0</strong></td>
      <td><code>parallel::scheduler&lt;S&gt;</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="710">parallel_io.h</a>）</td>
      <td><code>scheduler_concurrency_define(cs)</code>、<code>scheduler_worker_index_define(cs)</code>、<code>parallel_for_range_define(s, first, last, grain, kind, fn, ctx)</code></td>
      <td>經由 <code>range_leaf_fn</code>（<code>void (*)(void*, size_t, size_t, size_t) noexcept</code>）指標收斂之資料平行基線，涵蓋原生執行緒池、<code>executor_ref</code>、<code>omp_parallel</code>、<code>tbb_parallel</code>。</td>
    </tr>
    <tr>
      <td><strong>Level 1a</strong></td>
      <td><code>parallel::deterministic_serial_scheduler&lt;S&gt;</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="721">parallel_io.h</a>）</td>
      <td>精化 <code>scheduler&lt;S&gt;</code> + <code>scheduler_serial_execution_define(cs) -&gt; std::true_type</code></td>
      <td><code>inline_serial_scheduler</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="753">parallel_io.h</a>）。靜態單執行緒見證，觸發定理 18：0 原子操作、0 執行緒、0 Slab、單趟直通。</td>
    </tr>
    <tr>
      <td><strong>Level 1b</strong></td>
      <td><code>parallel::work_stealing_scheduler&lt;S&gt;</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="729">parallel_io.h</a>）</td>
      <td>精化 <code>scheduler&lt;S&gt;</code> + <code>parallel_submit_define(s, fn, ctx, kind)</code>、<code>parallel_wait_define(s, tok)</code></td>
      <td><code>work_stealing_pool</code> / <code>basic_work_stealing_pool</code>（<a class="src" data-src="include/fast_io_hosted/threads/scheduler/work_stealing_pool.h" data-line="1342">work_stealing_pool.h</a>）、<code>global_scheduler()</code>、<code>basic_task_group&lt;S&gt;</code>（<code>task_group</code>）。</td>
    </tr>
    <tr>
      <td><strong>Level 2</strong></td>
      <td><code>parallel::locality_affinity_scheduler&lt;S&gt;</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="738">parallel_io.h</a>）</td>
      <td>精化 <code>work_stealing_scheduler&lt;S&gt; &amp;&amp; cache_topology_provider&lt;S&gt;</code> + <code>scheduler_worker_l3_cluster_define</code>、<code>scheduler_worker_numa_node_define</code>、<code>parallel_for_affinity_define</code></td>
      <td>完整感知 CCX/L3 叢集與 NUMA 節點拓撲，並在多趟疊代中透過 <code>affinity_partitioner</code> 重放熱快取分片歸屬。</td>
    </tr>
  </tbody>
</table>
</div>
<p>其餘輔助元件：<code>executor_ref</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="890">parallel_io.h</a>，以 <code>make_executor_ref(sched)</code> 建立）以兩個指標提供滿足全部排程器 CPO 之執行期擦除視圖；<code>basic_task_group&lt;S&gt;</code> / <code>task_group</code>（<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="7503">parallel/impl.h</a>）從無鎖 4096 槽位 Slab（<code>global_task_node_slab</code>）配置不超過 192 位元組之任務閉包，並於 <code>.wait()</code> 期間協同工作協助。</p>

<h2 id="vocabulary-types">2. 核心詞彙型別與拓撲描述符</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>型別 / 列舉</th><th>命名空間與標頭檔</th><th>成員 / 列舉項目</th><th>語義與契約</th></tr></thead>
  <tbody>
    <tr>
      <td><code>schedule_kind</code></td>
      <td><code>fast_io::parallel</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="557">parallel_io.h</a>）</td>
      <td><code>static_balanced = 0</code>、<code>work_stealing = 1</code>、<code>guided = 2</code>、<code>numa_affinity = 3</code></td>
      <td><code>static_balanced</code> 確定性均分；<code>work_stealing</code> 採用分層 Chase-Lev 雙端佇列；<code>guided</code> 依 <code>max(grain, rem / (2 * P))</code> 遞減切塊；<code>numa_affinity</code> 繫結本地 NUMA/L3。</td>
    </tr>
    <tr>
      <td><code>blocked_range&lt;Index&gt;</code></td>
      <td><code>fast_io::parallel</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="571">parallel_io.h</a>）</td>
      <td><code>Index first{}</code>、<code>Index last{}</code>、<code>Index grain_size{1u}</code>（<code>Index</code> 滿足 <code>std::unsigned_integral</code>，預設 <code>std::size_t</code>）</td>
      <td>建構函式 <code>blocked_range(f, l, g = 1u)</code> 將 <code>g == 0</code> 鉗位為 <code>1</code>。提供 <code>begin()</code>、<code>end()</code>、<code>size()</code>、<code>grain()</code>、<code>empty()</code>、<code>is_divisible()</code>（<code>size() &gt; grain_size</code>）與中點分裂 <code>split()</code>（保留 <code>[first, mid)</code> 並回傳 <code>[mid, last)</code>），滿足 <code>splittable_range</code>。</td>
    </tr>
    <tr>
      <td><code>task_kind</code></td>
      <td><code>fast_io::parallel</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="626">parallel_io.h</a>）</td>
      <td><code>compute = 0</code>、<code>detached = 1</code>、<code>blocking_io = 2</code></td>
      <td>提交至 <code>parallel_submit</code> 之任務提示：<code>compute</code> 於單執行緒下內聯執行，<code>detached</code> 用於即發即棄清理，<code>blocking_io</code> 啟用彈性阻塞補償。</td>
    </tr>
    <tr>
      <td><code>wait_token</code></td>
      <td><code>fast_io::parallel</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="634">parallel_io.h</a>）</td>
      <td><code>alignas(hardware_destructive_interference_align) std::atomic&lt;std::size_t&gt; pending{0u}</code></td>
      <td>快取行隔離之侵入式等待計數器，搭配 <code>parallel_wait(sched, tok)</code> 實現零配置結構化分叉匯合。</td>
    </tr>
    <tr>
      <td><code>affinity_partitioner</code></td>
      <td><code>fast_io::parallel</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="645">parallel_io.h</a>）</td>
      <td><code>max_slots = 128u</code>、<code>recorded_span</code>、<code>recorded_workers</code>、<code>boundaries[129]</code>、<code>reset()</code></td>
      <td>首趟記錄工作執行緒與子區間之邊界映射，後續輪次重放相同核心歸屬以保持 L2/L3 熱快取命中。</td>
    </tr>
    <tr>
      <td><code>cache_numa_topology_info</code></td>
      <td><code>fast_io</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="202">parallel_io.h</a>）</td>
      <td><code>isa</code>、<code>memory_model</code>、<code>logical_cpus</code>、<code>physical_cores</code>、<code>smt_degree</code>、<code>l3_clusters</code>、<code>numa_nodes</code>、<code>l1d_bytes</code>、<code>l2_bytes</code>、<code>l3_bytes</code>、<code>non_temporal_threshold_bytes</code>、<code>optimal_slab_bytes</code>、<code>adaptive_spin_iterations</code></td>
      <td>透過 <code>recompute_derived_thresholds()</code> 與 <code>isa_topology_presets</code> 校準門檻。<code>hardware_destructive_interference_align</code> 於 s390x 為 <code>256</code>，x86_64/AArch64/PPC64/LoongArch64/SPARC64 為 <code>128</code>，其餘為 <code>64</code>。</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="work-stealing-numa">3. 工作竊取、自旋-Futex 活性與互動視覺化</h2>
<p><code>basic_work_stealing_pool</code> 嚴格維持三項硬體校準不變量（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="16">parallel_io.h</a>）：</p>
<ul>
  <li><strong>Dekker 自旋-Futex 活性（定理 15）</strong>：<code>wake_epoch</code> 與 <code>parked_workers</code> 間的循序一致 Dekker 握手使熱自旋路徑零 <code>futex_wake</code> 系統呼叫，且絕不遺失休眠喚醒；單核心環境會將 <code>adaptive_spin_iterations</code> 設為 <code>0</code> 以防飢餓。</li>
  <li><strong>三級分層竊取（定理 19）</strong>：工作執行緒依 LIFO 從本地雙端佇列底部彈出任務，空閒時嚴格按互連代價由低至高探測 FIFO 竊取目標：<em>本地佇列 &rarr; 同 L3/CCX 叢集 &rarr; 同 NUMA 節點 &rarr; 跨 NUMA 遠端節點</em>。</li>
  <li><strong>SMT L2 約束之 NUMA Slab（定理 20）</strong>：每執行緒暫存 Slab 大小限制於 <code>clamp(L2 / (2 &times; smt_degree), 32 KiB, 512 KiB)</code> 以免 SMT 兄弟執行緒互相驅逐共享 L2；寫入跨度超越 <code>max(effective_llc / 2, 2 MiB)</code> 時改採非暫存寫入繞過快取。</li>
</ul>
<div class="fio-widget" data-widget="parallel-anim" data-config='{"pool":8,"hint":"parallel"}'></div>

<h2 id="cpu-algorithms">4. 純 CPU 平行演算法族（全部多載與逐參數詳解）</h2>
<p>以下演算法皆定義於 <code>fast_io::operations</code> 並原樣匯出至 <code>fast_io::parallel</code>（隨附 <code>*_cpo</code> 靜態呼叫算子，詳見 <a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="2238">parallel_io.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="12389">parallel/impl.h</a>）。省略前置 <code>S &amp;sched</code> 的多載自動綁定 <code>fast_io::parallel::global_scheduler()</code>。</p>

<h3 id="api-parallel-for">4.1 <code>parallel_for</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 1–4. 顯式指定排程器 S 之 blocked_range 與整數索引多載
template <parallel::scheduler S, typename Body>
inline constexpr void parallel_for(
    S &sched, parallel::blocked_range<std::size_t> range, Body &&body,
    parallel::schedule_kind kind = parallel::schedule_kind::work_stealing);

template <parallel::locality_affinity_scheduler S, typename Body>
inline void parallel_for(
    S &sched, parallel::blocked_range<std::size_t> range, Body &&body,
    parallel::affinity_partitioner &aff);

template <parallel::scheduler S, std::integral Index, typename Body>
    requires(std::invocable<Body &, Index>)
inline constexpr void parallel_for(S &sched, Index first, Index last, Body &&body);

template <parallel::locality_affinity_scheduler S, std::integral Index, typename Body>
    requires(std::invocable<Body &, Index>)
inline void parallel_for(
    S &sched, Index first, Index last, Body &&body, parallel::affinity_partitioner &aff);

// 5–8. 繫結全域排程器之多載（省略首參數 sched）
template <typename Body>
inline void parallel_for(parallel::blocked_range<std::size_t> range, Body &&body,
                         parallel::schedule_kind kind = parallel::schedule_kind::work_stealing) noexcept;
template <typename Body>
inline void parallel_for(parallel::blocked_range<std::size_t> range, Body &&body,
                         parallel::affinity_partitioner &aff) noexcept;
template <std::integral Index, typename Body>
inline void parallel_for(Index first, Index last, Body &&body) noexcept;
template <std::integral Index, typename Body>
inline void parallel_for(Index first, Index last, Body &&body,
                         parallel::affinity_partitioner &aff) noexcept;

// 9. 任意 splittable_range 遞迴分裂多載
template <parallel::scheduler S, parallel::splittable_range Rng, typename Body>
inline void parallel_for(S &sched, Rng range, Body &&body) noexcept;
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::operations</code> 與 <code>fast_io::parallel</code>（含 <code>parallel_for_cpo</code>）。原始碼：<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="1530">parallel_io.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8078">parallel/impl.h</a>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code>（<code>scheduler</code> / <code>locality_affinity_scheduler</code>）</td><td>顯式排程器或執行緒池參考（如 <code>work_stealing_pool</code>、<code>inline_serial_scheduler</code>、<code>executor_ref</code>）。</td><td>省略時自動採用 <code>global_scheduler()</code>。</td></tr>
      <tr><td>range</td><td><code>blocked_range&lt;size_t&gt;</code> 或 <code>splittable_range</code></td><td>半開區間 <code>[first, last)</code> 與最小葉粒度 <code>grain_size</code>。</td><td>空區間或 <code>size &lt;= grain</code> 時直接內聯執行。</td></tr>
      <tr><td>first, last</td><td><code>Index</code>（<code>std::integral</code>）</td><td>半開整數索引範圍 <code>[first, last)</code>。</td><td>自動依 <code>max(1, n / (P * 4))</code> 決定粒度。</td></tr>
      <tr><td>body</td><td><code>Body&amp;&amp;</code></td><td><code>blocked_range</code> 支援 <code>(size_t b, size_t e, size_t wid)</code>、<code>(blocked_range&lt;size_t&gt;)</code> 或 <code>(size_t i)</code>；整數索引支援 <code>(Index i)</code>；<code>splittable_range</code> 支援 <code>(Rng const&amp;)</code>。</td><td>於邊界擦除為 <code>range_leaf_fn</code>。</td></tr>
      <tr><td>kind</td><td><code>schedule_kind</code></td><td>分區策略（<code>static_balanced</code>、<code>work_stealing</code>、<code>guided</code>、<code>numa_affinity</code>）。</td><td>預設 <code>schedule_kind::work_stealing</code>。</td></tr>
      <tr><td>aff</td><td><code>affinity_partitioner&amp;</code></td><td>有狀態親和分區器，於多趟迴圈間重放分片與核心歸屬。</td><td>要求 <code>locality_affinity_scheduler&lt;S&gt;</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong> <code>void</code>，回傳前保證所有任務分片執行完成。</div>
  <div class="throws"><strong>例外：</strong> 當 <code>body</code> 不擲出例外時保證 <code>noexcept</code>；否則由 <code>parallel_error_latch</code> 捕獲工作執行緒擲出的首個 C++ 例外或 Herbception 並於匯合執行緒重新擲出。</div>
</div>
</div>

<h3 id="api-parallel-reduce">4.2 <code>parallel_reduce</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <parallel::scheduler S, typename Value, typename MapRangeFn, typename CombineFn>
[[nodiscard]] inline constexpr Value parallel_reduce(
    S &sched, parallel::blocked_range<std::size_t> range, Value identity,
    MapRangeFn &&map_fn, CombineFn &&combine_fn,
    parallel::schedule_kind kind = parallel::schedule_kind::work_stealing) noexcept;

template <typename Value, typename MapRangeFn, typename CombineFn>
[[nodiscard]] inline Value parallel_reduce(
    parallel::blocked_range<std::size_t> range, Value identity,
    MapRangeFn &&map_fn, CombineFn &&combine_fn,
    parallel::schedule_kind kind = parallel::schedule_kind::work_stealing) noexcept;
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::operations</code> 與 <code>fast_io::parallel</code>（含 <code>parallel_reduce_cpo</code>）。原始碼：<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="1819">parallel_io.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8376">parallel/impl.h</a>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code>（<code>scheduler</code>）</td><td>選填顯式排程器或執行緒池參考。</td><td>省略時使用 <code>global_scheduler()</code>。</td></tr>
      <tr><td>range</td><td><code>blocked_range&lt;size_t&gt;</code></td><td>待歸約索引區間與分裂粒度。</td><td>空區間立即回傳 <code>identity</code>。</td></tr>
      <tr><td>identity</td><td><code>Value</code></td><td>么半群單位元，用以初始化各執行緒槽位累加器。</td><td>空範圍時原樣回傳。</td></tr>
      <tr><td>map_fn</td><td><code>MapRangeFn&amp;&amp;</code></td><td>簽章 <code>Value(size_t b, size_t e, Value acc)</code>，將子區間 <code>[b, e)</code> 歸約至槽位局部累加值 <code>acc</code>。</td><td>各執行緒槽位依 <code>hardware_destructive_interference_align</code> 填補以消除偽共享。</td></tr>
      <tr><td>combine_fn</td><td><code>CombineFn&amp;&amp;</code></td><td>具結合律之二元合併算子 <code>Value(Value a, Value b)</code>，依確定性槽位順序合併局部結果。</td><td><code>P &lt;= 1</code> 或 <code>size &lt;= grain</code> 時繞過槽位配置。</td></tr>
      <tr><td>kind</td><td><code>schedule_kind</code></td><td>分片排程策略。</td><td>預設 <code>schedule_kind::work_stealing</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong> 合併 <code>identity</code> 與全部子區間之歸約值 <code>Value</code>。</div>
  <div class="throws"><strong>例外：</strong> <code>noexcept</code>。</div>
</div>
</div>

<h3 id="api-parallel-transform-reduce">4.3 <code>parallel_transform_reduce</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <parallel::scheduler S, std::random_access_iterator RandomIt, typename T,
          typename ReduceOp, typename TransformOp>
[[nodiscard]] inline constexpr T parallel_transform_reduce(
    S &sched, RandomIt first, RandomIt last, T init,
    ReduceOp reduce_op, TransformOp transform_op) noexcept;

template <std::random_access_iterator RandomIt, typename T,
          typename ReduceOp, typename TransformOp>
[[nodiscard]] inline T parallel_transform_reduce(
    RandomIt first, RandomIt last, T init,
    ReduceOp reduce_op, TransformOp transform_op) noexcept;
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::operations</code> 與 <code>fast_io::parallel</code>（含 <code>parallel_transform_reduce_cpo</code>）。原始碼：<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8389">parallel/impl.h</a>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code>（<code>scheduler</code>）</td><td>選填顯式排程器參考。</td><td>省略時使用 <code>global_scheduler()</code>。</td></tr>
      <tr><td>first, last</td><td><code>RandomIt</code>（<code>std::random_access_iterator</code>）</td><td>半開輸入範圍 <code>[first, last)</code>。</td><td>於 <code>if consteval</code>、單執行緒或 <code>n &lt; 8192</code> 時退回單趟直通迴圈。</td></tr>
      <tr><td>init</td><td><code>T</code></td><td>初始累加值。</td><td><code>first == last</code> 時直接回傳 <code>init</code>。</td></tr>
      <tr><td>reduce_op</td><td><code>ReduceOp</code></td><td>具結合律之歸約函式 <code>T(T, T)</code>。</td><td>同時用於塊內累加與跨執行緒合併。</td></tr>
      <tr><td>transform_op</td><td><code>TransformOp</code></td><td>元素轉換函式，作用於每個 <code>*it</code>。</td><td>參數順序比照 C++17 <code>std::transform_reduce</code>：<code>reduce_op</code> 位於 <code>transform_op</code> 之前。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong> 型別為 <code>T</code> 之 <code>reduce_op(init, par_res)</code>。</div>
  <div class="throws"><strong>例外：</strong> <code>noexcept</code>。</div>
</div>
</div>

<h3 id="api-parallel-sort">4.4 <code>parallel_sort</code>（及 <code>parallel_timsort</code> / <code>parallel_qsort</code>）</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <parallel::scheduler S, std::random_access_iterator RandomIt, typename Compare = std::less<>>
inline constexpr void parallel_sort(S &sched, RandomIt first, RandomIt last, Compare comp = {}) noexcept;

template <std::random_access_iterator RandomIt, typename Compare = std::less<>>
inline void parallel_sort(RandomIt first, RandomIt last, Compare comp = {}) noexcept;

template <parallel::scheduler S, std::ranges::random_access_range Rng, typename Compare = std::less<>>
    requires(!std::random_access_iterator<std::remove_cvref_t<Rng>>)
inline constexpr void parallel_sort(S &sched, Rng &&rng, Compare comp = {}) noexcept;

template <std::ranges::random_access_range Rng, typename Compare = std::less<>>
    requires(!std::random_access_iterator<std::remove_cvref_t<Rng>> && !parallel::scheduler<std::remove_cvref_t<Rng>>)
inline void parallel_sort(Rng &&rng, Compare comp = {}) noexcept;
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::operations</code> 與 <code>fast_io::parallel</code>（含 <code>parallel_sort_cpo</code>；顯式 <code>parallel_timsort</code> 與 <code>parallel_qsort</code> 具備完全相同之 4 組多載）。原始碼：<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="7684">parallel/impl.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8011">L8011</a>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code>（<code>scheduler</code>）</td><td>選填顯式排程器參考。</td><td>省略時使用 <code>global_scheduler()</code>。</td></tr>
      <tr><td>first, last</td><td><code>RandomIt</code>（<code>std::random_access_iterator</code>）</td><td>欲原地排序的半開區間 <code>[first, last)</code>。</td><td>針對連續 <code>simd_sortable_value</code>（&ge; 4B、升冪/降冪、<code>N &ge; 256</code>）先執行 O(1) 64 對跨步有序度探測：近有序或逆序（<code>inv &le; 10 || inv &ge; 54</code>）分派至 <code>parallel_timsort</code>，其餘走 <code>parallel_qsort</code>（基數 + 多 ISA <code>simd_vqsort</code> + 128 桶超純量取樣排序 + PDQ）。</td></tr>
      <tr><td>rng</td><td><code>Rng&amp;&amp;</code>（<code>std::ranges::random_access_range</code>）</td><td>支援隨機存取之範圍物件。</td><td>以概念約束區分迭代器與排程器。</td></tr>
      <tr><td>comp</td><td><code>Compare</code></td><td>嚴格弱序比較謂詞 <code>comp(a, b)</code>。</td><td>預設 <code>std::less&lt;&gt;{}</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong> <code>void</code>，原地完成排序。</div>
  <div class="throws"><strong>例外：</strong> <code>noexcept</code>。</div>
</div>
</div>

<h3 id="api-parallel-invoke">4.5 <code>parallel_invoke</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <parallel::scheduler S, typename... Fns>
    requires((std::invocable<Fns &> && ...))
inline constexpr void parallel_invoke(S &sched, Fns &&...fns) noexcept;

template <typename FirstFn, typename... RestFns>
    requires(!parallel::scheduler<std::remove_cvref_t<FirstFn>> &&
             std::invocable<FirstFn &> && (std::invocable<RestFns &> && ...))
inline void parallel_invoke(FirstFn &&first_fn, RestFns &&...rest_fns) noexcept;
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::operations</code> 與 <code>fast_io::parallel</code>（含 <code>parallel_invoke_cpo</code>）。原始碼：<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="7653">parallel/impl.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8367">L8367</a>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code>（<code>scheduler</code>）</td><td>選填顯式排程器參考。</td><td>省略時使用 <code>global_scheduler()</code>。</td></tr>
      <tr><td>fns... (first_fn, rest_fns...)</td><td><code>std::invocable&lt;Fn&amp;&gt;</code> 參數包</td><td>零個或多個無參數可呼叫物件，以分叉匯合樹平行執行。</td><td>支援 C++26 參數包索引（<code>fns...[I]</code>）二分樹派發；0 個參數為空操作；<code>if consteval</code> 或單執行緒直接循序展開。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong> <code>void</code>，結構化柵欄保證所有任務完成後回傳。</div>
  <div class="throws"><strong>例外：</strong> <code>noexcept</code>。</div>
</div>
</div>

<h3 id="api-parallel-scan">4.6 <code>parallel_inclusive_scan</code> 與 <code>parallel_exclusive_scan</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <parallel::scheduler S, std::random_access_iterator InIt,
          std::random_access_iterator OutIt, typename BinaryOp = std::plus<>>
inline constexpr OutIt parallel_inclusive_scan(
    S &sched, InIt first, InIt last, OutIt d_first, BinaryOp binary_op = {}) noexcept;

template <std::random_access_iterator InIt, std::random_access_iterator OutIt, typename BinaryOp = std::plus<>>
inline OutIt parallel_inclusive_scan(
    InIt first, InIt last, OutIt d_first, BinaryOp binary_op = {}) noexcept;

template <parallel::scheduler S, std::random_access_iterator InIt,
          std::random_access_iterator OutIt, typename T, typename BinaryOp = std::plus<>>
inline constexpr OutIt parallel_exclusive_scan(
    S &sched, InIt first, InIt last, OutIt d_first, T init, BinaryOp binary_op = {}) noexcept;

template <std::random_access_iterator InIt, std::random_access_iterator OutIt, typename T, typename BinaryOp = std::plus<>>
inline OutIt parallel_exclusive_scan(
    InIt first, InIt last, OutIt d_first, T init, BinaryOp binary_op = {}) noexcept;
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::operations</code> 與 <code>fast_io::parallel</code>。原始碼：<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8450">parallel/impl.h</a>（exclusive）、<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8546">L8546</a>（inclusive）。兩者皆採用以 <code>hardware_destructive_interference_align</code> 隔離之兩趟分塊掃描（最多 64 塊），原地（<code>d_first == first</code>）與異地輸出皆安全。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code>（<code>scheduler</code>）</td><td>選填顯式排程器參考。</td><td>省略時使用 <code>global_scheduler()</code>。</td></tr>
      <tr><td>first, last</td><td><code>InIt</code>（<code>std::random_access_iterator</code>）</td><td>輸入半開區間 <code>[first, last)</code>。</td><td>於 <code>if consteval</code>、<code>P &lt;= 1</code> 或 <code>n &lt; 16384</code> 時退回單趟循序掃描。</td></tr>
      <tr><td>d_first</td><td><code>OutIt</code>（<code>std::random_access_iterator</code>）</td><td>目標輸出起始迭代器；可等於 <code>first</code> 進行原地掃描。</td><td>目標區間必須可容納 <code>last - first</code> 個元素。</td></tr>
      <tr><td>init</td><td><code>T</code>（僅 exclusive scan）</td><td>排他前綴和之首元素初始種子值（寫入 <code>*d_first</code>）。</td><td>須與累加值域相容。</td></tr>
      <tr><td>binary_op</td><td><code>BinaryOp</code></td><td>結合律二元算子 <code>op(acc, elem)</code>。</td><td>預設 <code>std::plus&lt;&gt;{}</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong> 指向末元素之後位置的 <code>OutIt</code>（即 <code>d_first + (last - first)</code>）。</div>
  <div class="throws"><strong>例外：</strong> <code>noexcept</code>。</div>
</div>
</div>

<h3 id="api-parallel-find-first">4.7 <code>parallel_find_first</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <parallel::scheduler S, std::random_access_iterator RandomIt, typename Pred>
[[nodiscard]] inline constexpr RandomIt parallel_find_first(
    S &sched, RandomIt first, RandomIt last, Pred pred) noexcept;

template <std::random_access_iterator RandomIt, typename Pred>
[[nodiscard]] inline RandomIt parallel_find_first(
    RandomIt first, RandomIt last, Pred pred) noexcept;
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::operations</code> 與 <code>fast_io::parallel</code>。原始碼：<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8653">parallel/impl.h</a>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與合法取值</th><th>預設值 / 說明</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code>（<code>scheduler</code>）</td><td>選填顯式排程器參考。</td><td>省略時使用 <code>global_scheduler()</code>。</td></tr>
      <tr><td>first, last</td><td><code>RandomIt</code>（<code>std::random_access_iterator</code>）</td><td>待搜尋半開區間 <code>[first, last)</code>。</td><td>於 <code>if consteval</code>、單執行緒或 <code>n &lt; 4096</code> 時執行循序尋找。</td></tr>
      <tr><td>pred</td><td><code>Pred</code></td><td>一元謂詞 <code>bool(elem)</code>。</td><td>工作執行緒透過原子 <code>best_idx</code> 提前剪枝大於已知最小索引之區段並以 CAS 更新，確保確定性回傳最靠前的符合項。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong> 首個滿足 <code>pred</code> 的元素迭代器；若無符合則回傳 <code>last</code>。</div>
  <div class="throws"><strong>例外：</strong> <code>noexcept</code>。</div>
</div>
</div>

<h3 id="api-parallel-others">4.8 <code>fast_io::parallel</code> 其他配套演算法</h3>
<div class="table-wrap">
<table>
  <thead><tr><th>演算法</th><th>簽章摘要</th><th>核心機制與原始碼</th></tr></thead>
  <tbody>
    <tr>
      <td><code>parallel_for_each</code></td>
      <td><code>([sched,] rng, body)</code>，<code>body(elem)</code> 或 <code>body(item, feeder&lt;Item&gt;&amp;)</code></td>
      <td>隨機存取範圍依粒度切分；輸入範圍經 <code>basic_task_group</code> 派發；動態 BFS/工作列表採 64 項執行緒堆疊 LIFO 緩衝區並每 4 項批次匯出（<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8141">parallel/impl.h</a>）。</td>
    </tr>
    <tr>
      <td><code>parallel_merge</code></td>
      <td><code>([sched,] first1, last1, first2, last2, d_first, comp = {})</code></td>
      <td>精確對角線 co-rank 切分，於最多 <code>min(4 * P, 64)</code> 個無鎖分片間平行合併（<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8731">parallel/impl.h</a>）。</td>
    </tr>
    <tr>
      <td><code>parallel_pipeline</code></td>
      <td><code>([sched,] max_in_flight, input_stage, transform_stage, output_stage)</code></td>
      <td>雙緩衝乒乓非同步範圍管線，在嚴格維持 FIFO 序號輸出之餘重疊串行 I/O 與多核轉換（<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8835">parallel/impl.h</a>）。</td>
    </tr>
    <tr>
      <td><code>parallel_prefix_sum</code></td>
      <td><code>(sched, counts, offsets_out, n)</code></td>
      <td><code>size_t</code> 位元組位移排他前綴和並回傳總位元組數，支撐 SRP 兩趟格式化（<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="183">parallel/impl.h</a>）。</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="srp-io-sharding">5. 與 <code>mnp::parallel*</code> 協同之 SRP I/O 平行分片與格式化</h2>
<p>當端點或參數帶有 <code>mnp::parallel*</code> 意圖（參閱 <a href="#/parallel"><code>mnp::parallel*</code> 指南</a>）時，<code>has_parallel_intent</code> 會於編譯期將 Stream (S)、Positioned (P) 與 Region (R) 操作導向專用分片核心（<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="1600">parallel/impl.h</a>）：</p>
<ul>
  <li><strong>Region (<code>rprint</code>) 與 Positioned (<code>pprint</code>) 兩趟前綴和輸出（定理 16）</strong>：針對變長格式化（<code>parallel_range</code>、<code>parallel_records</code>），工作執行緒並行將最多 <code>min(P &times; 4, 128)</code> 個邏輯分片寫入受 <code>optimal_slab_bytes</code> 約束的 NUMA 本地 Slab；<code>parallel_prefix_sum</code> 算出精確互斥位移 <code>O_k = &Sigma;_{j &lt; k} L_j</code>；Pass 2 並行散射複製至 <code>[dst_offset + O_k, dst_offset + O_k + L_k)</code>（若對 <code>contiguous_output_region</code> 套用 <code>mnp::parallel_streaming</code> 則啟用非暫存寫入指令）。即使工作竊取亂序完成，輸出位元組仍與單執行緒完全一致。</li>
  <li><strong>Stream (<code>print</code>) 有界視窗與直通快速路徑（定理 17）</strong>：若目標串流底層為剩餘空間充足之連續緩衝區（如 <code>obuffer_view</code>），<code>stream_print_records</code> 直接轉交兩趟區域寫入；否則以有界視窗依序刷新以維持嚴格串流游標順序。</li>
  <li><strong>分隔符對齊掃描與碼點邊界轉碼</strong>：<code>parallel_lines</code> / <code>parallel_lines_ordered</code> 透過 <code>snap_after_delim</code>（<code>__builtin_memchr</code>）將分片切點精準對齊至 <code>delim</code> 之後；<code>parallel_transcode</code> / <code>rtranscode</code> 利用 <code>align_to_codepoint_boundary</code> 在 O(1) 步內對齊 UTF-8/UTF-16 邊界，或對 <code>region_block_transcoder</code> 直接依雙射位移零暫存平行寫出。</li>
  <li><strong>大塊複製與 9 路傳輸門檻</strong>：<code>rwrite_all_bytes</code> / <code>rwrite_all</code> 於 <code>&ge; 262144</code> 位元組時啟用多核複製核心（<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="11696">parallel/impl.h</a>），9 路跨模型 <code>*transmit*</code> 亦分片並行；於 <code>P &le; 1</code> 或 <code>inline_serial_scheduler</code>（定理 18）下則完全省略 Pass 1 Slab 與前綴和。</li>
</ul>

<h2 id="verified-examples">6. 已編譯驗證的 C++26 範例</h2>
<p>首先檢視儲存庫內的範例 <a class="src" data-src="examples/0045.parallel/reduce.cc" data-line="1">examples/0045.parallel/reduce.cc</a>：</p>
<script type="text/x-code" data-lang="cpp" data-title="examples/0045.parallel/reduce.cc">
#include <fast_io.h>
#include <cstddef>
#include <cstdint>

namespace par = fast_io::parallel;

std::uint_least64_t sum_on_workers(par::work_stealing_pool &pool, std::size_t count)
{
    return par::parallel_reduce(
        pool, par::blocked_range<std::size_t>{0, count, 2048}, std::uint_least64_t{},
        [](std::size_t first, std::size_t last, std::uint_least64_t sum) noexcept {
            for (auto i{first}; i != last; ++i)
            {
                sum += i;
            }
            return sum;
        },
        [](std::uint_least64_t a, std::uint_least64_t b) noexcept { return a + b; });
}

int main()
{
    par::work_stealing_pool pool{4};
    auto const sum{sum_on_workers(pool, 100000)};
    fast_io::io::println(sum);
    return sum != 4999950000ull;
}
</script>

<p>下方獨立完整程式一次驗證全部 8 個核心演算法、<code>affinity_partitioner</code> 與兩趟 SRP <code>rprint</code>，已使用 GCC 15.2（<code>g++ -std=c++26 -O2 -I include -pthread</code>）編譯執行：</p>
<script type="text/x-code" data-lang="cpp" data-title="parallel_algorithms_all.cc">
#include <fast_io.h>
#include <array>
#include <cstdint>
#include <vector>

namespace par = fast_io::parallel;
namespace mnp = fast_io::mnp;
namespace io = fast_io::io;

int main()
{
    par::work_stealing_pool pool{4};

    // 1. parallel_for + affinity_partitioner + parallel_reduce + parallel_transform_reduce
    std::vector<std::uint_least64_t> data(100000);
    par::affinity_partitioner aff{};
    par::parallel_for(pool, std::size_t{0}, data.size(), [&](std::size_t i) noexcept {
        data[i] = static_cast<std::uint_least64_t>(i + 1u);
    }, aff);

    auto const sum = par::parallel_reduce(
        pool, par::blocked_range<std::size_t>{0, data.size(), 2048}, std::uint_least64_t{0},
        [&](std::size_t b, std::size_t e, std::uint_least64_t acc) noexcept {
            for (std::size_t i{b}; i != e; ++i)
                acc += data[i];
            return acc;
        },
        [](std::uint_least64_t a, std::uint_least64_t b) noexcept { return a + b; });

    auto const sq_sum = par::parallel_transform_reduce(
        pool, data.begin(), data.begin() + 10000, std::uint_least64_t{0},
        [](std::uint_least64_t a, std::uint_least64_t b) noexcept { return a + b; },
        [](std::uint_least64_t x) noexcept { return x * x; });

    // 2. parallel_inclusive_scan & parallel_exclusive_scan
    std::vector<std::uint_least64_t> small_in(20000, 1u), inc_out(20000), exc_out(20000);
    par::parallel_inclusive_scan(pool, small_in.begin(), small_in.end(), inc_out.begin());
    par::parallel_exclusive_scan(pool, small_in.begin(), small_in.end(), exc_out.begin(), std::uint_least64_t{100});

    // 3. parallel_sort + parallel_find_first + parallel_invoke
    std::vector<std::int_least32_t> vals(32768);
    for (std::size_t i{}; i != vals.size(); ++i)
        vals[i] = static_cast<std::int_least32_t>((vals.size() - i) * 3u);

    std::uint_least64_t left_min{}, right_max{};
    par::parallel_sort(pool, vals);
    par::parallel_invoke(
        pool,
        [&]() noexcept { left_min = static_cast<std::uint_least64_t>(vals.front()); },
        [&]() noexcept { right_max = static_cast<std::uint_least64_t>(vals.back()); });

    auto it = par::parallel_find_first(pool, vals.begin(), vals.end(),
                                       [](std::int_least32_t v) noexcept { return v >= 90000; });

    // 4. 透過 mnp::parallel + mnp::parallel_range 進行 SRP 區域平行格式化輸出
    std::array<int, 6> items{3, 1, 4, 1, 5, 9};
    char reg_buf[64]{};
    fast_io::oregion_view reg{reg_buf, sizeof(reg_buf)};
    auto const end_off = io::rprint(
        mnp::parallel(pool, reg), 0u,
        mnp::parallel_range(items, 8u, [](auto &sink, int v) {
            io::print(sink, v, ",");
        }));

    io::println("sum=", sum,
                " sq_sum_10k=", sq_sum,
                " inc_last=", inc_out.back(),
                " exc_first=", exc_out.front(),
                " exc_last=", exc_out.back(),
                " min=", left_min,
                " max=", right_max,
                " find_idx=", (it - vals.begin()),
                " rprint=", mnp::strvw(reg_buf, reg_buf + end_off));
    return 0;
}
</script>
<script type="text/x-code" data-lang="text" data-title="實測輸出 (g++ -std=c++26 -O2 -I include -pthread)">
sum=5000050000 sq_sum_10k=333383335000 inc_last=20000 exc_first=100 exc_last=20099 min=3 max=98304 find_idx=29999 rprint=3,1,4,1,5,9,
</script>
`
});
