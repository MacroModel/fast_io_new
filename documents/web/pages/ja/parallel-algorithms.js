FIO.page('ja', 'parallel-algorithms', {
  title: 'スケジューラ束・ワークスティーリング・NUMA',
  lead: 'fast_io が並列実行を 4 階層 CDP スケジューラ束としてどのように構造化し、3 階層 CCX/NUMA Chase-Lev ワークスティーリング、SMT 制約付き NUMA スラブ、純粋 CPU 並列アルゴリズム、2 パス・プレフィックス和 SRP I/O 分割を統合するかを詳説します。',
  badges: [
    { kind: 'info', text: '4 階層スケジューラ束' },
    { kind: 'ok', text: 'ゼロコスト直列迂回' }
  ],
  html: String.raw`
<div class="callout note"><strong>アプリケーションで fast_io を使いますか？</strong>ユーザーガイドを参照：<a href="#/tut-parallel">並列 I/O とマルチスレッド</a></div>
<h2 id="scheduler-lattice">1. 4 階層直交スケジューラ・コンセプト束</h2>
<p><a href="#/parallel">マルチスレッド指示子 (<code>mnp::parallel*</code>)</a> がエンドポイント実行指示子と負荷記述子を扱うのに対し、本ページではその基盤となる <code>fast_io::parallel</code> スケジューラ階層、ボキャブラリ型、CPU アルゴリズム、および SRP I/O 分割との連携を解説します（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="700">parallel_io.h</a>）。</p>
<p><code>fast_io::parallel</code> のあらゆるスケジューラは 4 階層の Concept-Driven Programming（CDP）束に属します。アルゴリズムは最小限必要な階層のみを要求し、型消去ラッパー <code>executor_ref</code> はテンプレート生成量を <code>Kernels &times; Schedulers</code> から <code>Kernels + Schedulers</code> へと圧縮します：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>束の階層</th><th>コンセプトと出典</th><th>必須 CPO カスタマイゼーション</th><th>具象型と役割</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>Level 0</strong></td>
      <td><code>parallel::scheduler&lt;S&gt;</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="710">parallel_io.h</a>）</td>
      <td><code>scheduler_concurrency_define(cs)</code>, <code>scheduler_worker_index_define(cs)</code>, <code>parallel_for_range_define(s, first, last, grain, kind, fn, ctx)</code></td>
      <td><code>range_leaf_fn</code>（<code>void (*)(void*, size_t, size_t, size_t) noexcept</code>）でポインタ収束するデータ並列の基底。ネイティブプール、<code>executor_ref</code>、<code>omp_parallel</code>、<code>tbb_parallel</code> を包含。</td>
    </tr>
    <tr>
      <td><strong>Level 1a</strong></td>
      <td><code>parallel::deterministic_serial_scheduler&lt;S&gt;</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="721">parallel_io.h</a>）</td>
      <td><code>scheduler&lt;S&gt;</code> の細分化 + <code>scheduler_serial_execution_define(cs) -&gt; std::true_type</code></td>
      <td><code>inline_serial_scheduler</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="753">parallel_io.h</a>）。定理 18 を静的に保証：アトミック操作 0、スレッド 0、スラブ 0、1 パス直列実行。</td>
    </tr>
    <tr>
      <td><strong>Level 1b</strong></td>
      <td><code>parallel::work_stealing_scheduler&lt;S&gt;</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="729">parallel_io.h</a>）</td>
      <td><code>scheduler&lt;S&gt;</code> の細分化 + <code>parallel_submit_define(s, fn, ctx, kind)</code>, <code>parallel_wait_define(s, tok)</code></td>
      <td><code>work_stealing_pool</code> / <code>basic_work_stealing_pool</code>（<a class="src" data-src="include/fast_io_hosted/threads/scheduler/work_stealing_pool.h" data-line="1342">work_stealing_pool.h</a>）、<code>global_scheduler()</code>、<code>basic_task_group&lt;S&gt;</code>（<code>task_group</code>）。</td>
    </tr>
    <tr>
      <td><strong>Level 2</strong></td>
      <td><code>parallel::locality_affinity_scheduler&lt;S&gt;</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="738">parallel_io.h</a>）</td>
      <td><code>work_stealing_scheduler&lt;S&gt; &amp;&amp; cache_topology_provider&lt;S&gt;</code> + <code>scheduler_worker_l3_cluster_define</code>, <code>scheduler_worker_numa_node_define</code>, <code>parallel_for_affinity_define</code></td>
      <td>CCX/L3 クラスタと NUMA ソケットトポロジの完全把握と、<code>affinity_partitioner</code> によるパス間キャッシュ親和性リプレイ。</td>
    </tr>
  </tbody>
</table>
</div>
<p>追加の構造ヘルパとして、<code>executor_ref</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="890">parallel_io.h</a>、<code>make_executor_ref(sched)</code> で生成）は 2 ポインタの型消去ビューですべてのスケジューラ CPO を満たし、<code>basic_task_group&lt;S&gt;</code> / <code>task_group</code>（<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="7503">parallel/impl.h</a>）は 192 バイト以下のクロージャをロックフリー 4096 スロットのスラブ（<code>global_task_node_slab</code>）から確保し、<code>.wait()</code> 中にワークヘルプを実行します。</p>

<h2 id="vocabulary-types">2. コアボキャブラリ型とトポロジ記述子</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>型 / 列挙型</th><th>名前空間と出典</th><th>メンバ / 列挙子</th><th>意味論と契約</th></tr></thead>
  <tbody>
    <tr>
      <td><code>schedule_kind</code></td>
      <td><code>fast_io::parallel</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="557">parallel_io.h</a>）</td>
      <td><code>static_balanced = 0</code>, <code>work_stealing = 1</code>, <code>guided = 2</code>, <code>numa_affinity = 3</code></td>
      <td><code>static_balanced</code> は確定的均等分割、<code>work_stealing</code> は階層型 Chase-Lev デック、<code>guided</code> は <code>max(grain, rem / (2 * P))</code> 減衰分割、<code>numa_affinity</code> はローカル NUMA/L3 固定。</td>
    </tr>
    <tr>
      <td><code>blocked_range&lt;Index&gt;</code></td>
      <td><code>fast_io::parallel</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="571">parallel_io.h</a>）</td>
      <td><code>Index first{}</code>, <code>Index last{}</code>, <code>Index grain_size{1u}</code>（<code>Index</code> は <code>std::unsigned_integral</code>、既定 <code>std::size_t</code>）</td>
      <td>コンストラクタ <code>blocked_range(f, l, g = 1u)</code> は <code>g == 0</code> を <code>1</code> へ丸めます。<code>begin()</code>、<code>end()</code>、<code>size()</code>、<code>grain()</code>、<code>empty()</code>、<code>is_divisible()</code>（<code>size() &gt; grain_size</code>）、および中点分割 <code>split()</code>（自身に <code>[first, mid)</code> を残し <code>[mid, last)</code> を返す）を備え、<code>splittable_range</code> を満たします。</td>
    </tr>
    <tr>
      <td><code>task_kind</code></td>
      <td><code>fast_io::parallel</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="626">parallel_io.h</a>）</td>
      <td><code>compute = 0</code>, <code>detached = 1</code>, <code>blocking_io = 2</code></td>
      <td><code>parallel_submit</code> 用の実行ヒント：<code>compute</code> は直列時にインライン実行、<code>detached</code> は解放不要な後処理用、<code>blocking_io</code> は弾性ブロッキング補償を有効化。</td>
    </tr>
    <tr>
      <td><code>wait_token</code></td>
      <td><code>fast_io::parallel</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="634">parallel_io.h</a>）</td>
      <td><code>alignas(hardware_destructive_interference_align) std::atomic&lt;std::size_t&gt; pending{0u}</code></td>
      <td>キャッシュライン分離された侵入型完了カウンタ。<code>parallel_wait(sched, tok)</code> と組み合わせてゼロアロケーションの構造化合流を実現します。</td>
    </tr>
    <tr>
      <td><code>affinity_partitioner</code></td>
      <td><code>fast_io::parallel</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="645">parallel_io.h</a>）</td>
      <td><code>max_slots = 128u</code>, <code>recorded_span</code>, <code>recorded_workers</code>, <code>boundaries[129]</code>, <code>reset()</code></td>
      <td>初回パスでワーカーとサブ範囲の境界対応を記録し、後続パスで同一コア担当を再現して L2/L3 ホットキャッシュ命中を維持します。</td>
    </tr>
    <tr>
      <td><code>cache_numa_topology_info</code></td>
      <td><code>fast_io</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="202">parallel_io.h</a>）</td>
      <td><code>isa</code>, <code>memory_model</code>, <code>logical_cpus</code>, <code>physical_cores</code>, <code>smt_degree</code>, <code>l3_clusters</code>, <code>numa_nodes</code>, <code>l1d_bytes</code>, <code>l2_bytes</code>, <code>l3_bytes</code>, <code>non_temporal_threshold_bytes</code>, <code>optimal_slab_bytes</code>, <code>adaptive_spin_iterations</code></td>
      <td><code>recompute_derived_thresholds()</code> および <code>isa_topology_presets</code> で較正されます。<code>hardware_destructive_interference_align</code> は s390x で <code>256</code>、x86_64/AArch64/PPC64/LoongArch64/SPARC64 で <code>128</code>、その他で <code>64</code> バイトです。</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="work-stealing-numa">3. ワークスティーリング・スピン Futex 活性・インタラクティブ可視化</h2>
<p><code>basic_work_stealing_pool</code> はハードウェア較正された 3 つの不変条件を厳密に保証します（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="16">parallel_io.h</a>）：</p>
<ul>
  <li><strong>Dekker スピン-Futex 活性（定理 15）</strong>：<code>wake_epoch</code> と <code>parked_workers</code> 間の逐次一貫 Dekker ハンドシェイクにより、ホットパスでの <code>futex_wake</code> システムコールをゼロに保ちつつスリープ遷移での起床ロストを防ぎます。単一コア環境では <code>adaptive_spin_iterations = 0</code> となり生産者を飢餓させません。</li>
  <li><strong>3 階層トポロジ窃取（定理 19）</strong>：各ワーカーは自身の Chase-Lev デック末尾（bottom）から LIFO でポップし、空き状態ではインターコネクトコスト順に FIFO で窃取先（top）を探索します：<em>ローカルデック &rarr; 同一 L3/CCX クラスタ &rarr; 同一 NUMA ノード &rarr; リモート NUMA ソケット</em>。</li>
  <li><strong>SMT L2 予算制約付き NUMA スラブ（定理 20）</strong>：ワーカースラブを <code>clamp(L2 / (2 &times; smt_degree), 32 KiB, 512 KiB)</code> に制限して SMT 兄弟スレッド間の L2 キャッシュ追い出しを防ぎ、<code>max(effective_llc / 2, 2 MiB)</code> 超では非時間的ストアでキャッシュをバイパスします。</li>
</ul>
<div class="fio-widget" data-widget="parallel-anim" data-config='{"pool":8,"hint":"parallel"}'></div>

<h2 id="cpu-algorithms">4. 純粋 CPU 並列アルゴリズム（全オーバーロードと全パラメータ）</h2>
<p>以下のアルゴリズムは <code>fast_io::operations</code> に定義され、そのまま <code>fast_io::parallel</code> へも <code>using</code> 再エクスポートされています（各 <code>*_cpo</code> 関数オブジェクトも併設。<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="2238">parallel_io.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="12389">parallel/impl.h</a>）。先頭の <code>S &amp;sched</code> を省略したオーバーロードは自動的に <code>fast_io::parallel::global_scheduler()</code> を使用します。</p>

<h3 id="api-parallel-for">4.1 <code>parallel_for</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 1–4. 明示的スケジューラ S を取る blocked_range / 整数インデックス版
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

// 5–8. グローバルスケジューラ版（sched 引数を省略）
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

// 9. 任意 splittable_range ドメイン版
template <parallel::scheduler S, parallel::splittable_range Rng, typename Body>
inline void parallel_for(S &sched, Rng range, Body &&body) noexcept;
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::operations</code> および <code>fast_io::parallel</code>（<code>parallel_for_cpo</code> あり）。出典：<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="1530">parallel_io.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8078">parallel/impl.h</a>。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code>（<code>scheduler</code> / <code>locality_affinity_scheduler</code>）</td><td>明示的スケジューラまたはプール参照（<code>work_stealing_pool</code>、<code>inline_serial_scheduler</code>、<code>executor_ref</code>）。</td><td>省略時は <code>global_scheduler()</code>。</td></tr>
      <tr><td>range</td><td><code>blocked_range&lt;size_t&gt;</code> または <code>splittable_range</code></td><td>半開区間 <code>[first, last)</code> と最小リーフ粒度 <code>grain_size</code>。</td><td>空範囲や <code>size &lt;= grain</code> ではタスク生成せずインライン実行。</td></tr>
      <tr><td>first, last</td><td><code>Index</code>（<code>std::integral</code>）</td><td>半開整数反復区間 <code>[first, last)</code>。</td><td>粒度は <code>max(1, n / (P * 4))</code> として自動算出。</td></tr>
      <tr><td>body</td><td><code>Body&amp;&amp;</code></td><td><code>blocked_range</code> では <code>(size_t b, size_t e, size_t wid)</code>、<code>(blocked_range&lt;size_t&gt;)</code>、または <code>(size_t i)</code>；整数版では <code>(Index i)</code>；<code>splittable_range</code> では <code>(Rng const&amp;)</code>。</td><td>境界で <code>range_leaf_fn</code> に型消去。</td></tr>
      <tr><td>kind</td><td><code>schedule_kind</code></td><td>分割ポリシー（<code>static_balanced</code>, <code>work_stealing</code>, <code>guided</code>, <code>numa_affinity</code>）。</td><td>既定は <code>schedule_kind::work_stealing</code>。</td></tr>
      <tr><td>aff</td><td><code>affinity_partitioner&amp;</code></td><td>パス間でワーカーとシャードのキャッシュ親和性を再現する状態付きパーティショナ。</td><td><code>locality_affinity_scheduler&lt;S&gt;</code> が必須。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong> <code>void</code>。全シャードの完了後に返ります。</div>
  <div class="throws"><strong>例外：</strong> <code>body</code> が例外を送出しない場合は <code>noexcept</code>。送出し得る場合は <code>parallel_error_latch</code> がワーカースレッドでの最初の例外または Herbception を捕捉し、合流スレッドで再送出します。</div>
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
  <p>名前空間：<code>fast_io::operations</code> および <code>fast_io::parallel</code>（<code>parallel_reduce_cpo</code> あり）。出典：<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="1819">parallel_io.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8376">parallel/impl.h</a>。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code>（<code>scheduler</code>）</td><td>任意の明示的スケジューラ／プール参照。</td><td>省略時は <code>global_scheduler()</code>。</td></tr>
      <tr><td>range</td><td><code>blocked_range&lt;size_t&gt;</code></td><td>インデックス区間 <code>[begin, end)</code> と分割粒度。</td><td>空範囲では即座に <code>identity</code> を返却。</td></tr>
      <tr><td>identity</td><td><code>Value</code></td><td>各ワーカーのパディング付きアキュムレータを初期化するモノイド単位元。</td><td>空範囲ならそのまま返却。</td></tr>
      <tr><td>map_fn</td><td><code>MapRangeFn&amp;&amp;</code></td><td><code>Value(size_t b, size_t e, Value acc)</code> 形式。部分区間 <code>[b, e)</code> をスロット局所値 <code>acc</code> に畳み込みます。</td><td><code>hardware_destructive_interference_align</code> 境界で偽共有を防止。</td></tr>
      <tr><td>combine_fn</td><td><code>CombineFn&amp;&amp;</code></td><td>結合則を満たす二項演算 <code>Value(Value a, Value b)</code>。使用されたワーカースロットを確定順で統合します。</td><td><code>P &lt;= 1</code> または <code>size &lt;= grain</code> で直接実行。</td></tr>
      <tr><td>kind</td><td><code>schedule_kind</code></td><td>ワーク分配方針。</td><td>既定は <code>schedule_kind::work_stealing</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong> <code>identity</code> と全サブ範囲の結果を統合した <code>Value</code>。</div>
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
  <p>名前空間：<code>fast_io::operations</code> および <code>fast_io::parallel</code>（<code>parallel_transform_reduce_cpo</code> あり）。出典：<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8389">parallel/impl.h</a>。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code>（<code>scheduler</code>）</td><td>任意の明示的スケジューラ参照。</td><td>省略時は <code>global_scheduler()</code>。</td></tr>
      <tr><td>first, last</td><td><code>RandomIt</code>（<code>std::random_access_iterator</code>）</td><td>半開入力範囲 <code>[first, last)</code>。</td><td><code>if consteval</code>・単一スレッド・<code>n &lt; 8192</code> では 1 パス直列ループへフォールバック。</td></tr>
      <tr><td>init</td><td><code>T</code></td><td>並列リダクション後に結合される初期値。</td><td><code>first == last</code> でそのまま返却。</td></tr>
      <tr><td>reduce_op</td><td><code>ReduceOp</code></td><td>結合則を満たす二項リダクション関数 <code>T(T, T)</code>。</td><td>4096 要素タイル内および結果結合の双方で使用。</td></tr>
      <tr><td>transform_op</td><td><code>TransformOp</code></td><td>各要素 <code>*it</code> へ適用する単項写像。</td><td>C++17 <code>std::transform_reduce</code> と同様に <code>reduce_op</code> が <code>transform_op</code> より先に来ます。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong> 型 <code>T</code> の <code>reduce_op(init, par_res)</code>。</div>
  <div class="throws"><strong>例外：</strong> <code>noexcept</code>。</div>
</div>
</div>

<h3 id="api-parallel-sort">4.4 <code>parallel_sort</code>（<code>parallel_timsort</code> / <code>parallel_qsort</code> 含む）</h3>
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
  <p>名前空間：<code>fast_io::operations</code> および <code>fast_io::parallel</code>（<code>parallel_sort_cpo</code> あり。明示的な <code>parallel_timsort</code> と <code>parallel_qsort</code> も同一の 4 オーバーロード形式）。出典：<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="7684">parallel/impl.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8011">L8011</a>。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code>（<code>scheduler</code>）</td><td>任意の明示的スケジューラ／プール。</td><td>省略時は <code>global_scheduler()</code>。</td></tr>
      <tr><td>first, last</td><td><code>RandomIt</code>（<code>std::random_access_iterator</code>）</td><td>インプレースソートする半開区間 <code>[first, last)</code>。</td><td>連続 <code>simd_sortable_value</code>（4B 以上、昇順/降順、<code>N &ge; 256</code>）では O(1) の 64 ペア等間隔整列度プローブを実行し、ほぼ整列・逆順（<code>inv &le; 10 || inv &ge; 54</code>）なら <code>parallel_timsort</code>、それ以外は <code>parallel_qsort</code>（基数＋多 ISA <code>simd_vqsort</code>＋128 バケット Eytzinger サンプルソート＋PDQ）へディスパッチ。</td></tr>
      <tr><td>rng</td><td><code>Rng&amp;&amp;</code>（<code>std::ranges::random_access_range</code>）</td><td><code>ranges::begin(rng)</code> .. <code>ranges::end(rng)</code> でソートするレンジ。</td><td>イテレータ・スケジューラとの曖昧性を制約で回避。</td></tr>
      <tr><td>comp</td><td><code>Compare</code></td><td>狭義弱順序比較述語 <code>comp(a, b)</code>。</td><td>既定は <code>std::less&lt;&gt;{}</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong> <code>void</code>。シーケンスは <code>comp</code> に従いインプレース整列されます。</div>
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
  <p>名前空間：<code>fast_io::operations</code> および <code>fast_io::parallel</code>（<code>parallel_invoke_cpo</code> あり）。出典：<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="7653">parallel/impl.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8367">L8367</a>。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code>（<code>scheduler</code>）</td><td>任意の明示的スケジューラ／プール。</td><td>省略時は <code>global_scheduler()</code>。</td></tr>
      <tr><td>fns... (first_fn, rest_fns...)</td><td><code>std::invocable&lt;Fn&amp;&gt;</code> パック</td><td>フォーク・ジョイン形式で並列実行する 0 個以上の引数なし呼び出し可能オブジェクト。</td><td>利用可能なら C++26 パックインデックス（<code>fns...[I]</code>）二分木で Chase-Lev デックへ投入。0 引数は no-op、単一スレッドや <code>if consteval</code> では逐次展開。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong> <code>void</code>。構造化バリアにより全タスク終了後に戻ります。</div>
  <div class="throws"><strong>例外：</strong> <code>noexcept</code>。</div>
</div>
</div>

<h3 id="api-parallel-scan">4.6 <code>parallel_inclusive_scan</code> と <code>parallel_exclusive_scan</code></h3>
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
  <p>名前空間：<code>fast_io::operations</code> および <code>fast_io::parallel</code>。出典：<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8450">parallel/impl.h</a>（exclusive）、<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8546">L8546</a>（inclusive）。ともにキャッシュライン隔離された 2 パスタイル走査（最大 64 タイル）を用い、インプレース（<code>d_first == first</code>）および別領域出力の双方で安全です。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code>（<code>scheduler</code>）</td><td>任意の明示的スケジューラ／プール。</td><td>省略時は <code>global_scheduler()</code>。</td></tr>
      <tr><td>first, last</td><td><code>InIt</code>（<code>std::random_access_iterator</code>）</td><td>入力半開区間 <code>[first, last)</code>。</td><td><code>if consteval</code>・<code>P &lt;= 1</code>・<code>n &lt; 16384</code> では 1 パス直列走査。</td></tr>
      <tr><td>d_first</td><td><code>OutIt</code>（<code>std::random_access_iterator</code>）</td><td>出力先頭イテレータ。インプレース時は <code>first</code> と同一可。</td><td><code>last - first</code> 要素分の容量が必要。</td></tr>
      <tr><td>init</td><td><code>T</code>（exclusive scan のみ）</td><td>排他プレフィックス和の先頭要素（<code>*d_first</code>）に置かれる初期シード値。</td><td>累積型と整合している必要があります。</td></tr>
      <tr><td>binary_op</td><td><code>BinaryOp</code></td><td>結合律二項演算子 <code>op(acc, elem)</code>。</td><td>既定は <code>std::plus&lt;&gt;{}</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong> 書込終端の次を指す <code>OutIt</code>（<code>d_first + (last - first)</code>）。</div>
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
  <p>名前空間：<code>fast_io::operations</code> および <code>fast_io::parallel</code>。出典：<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8653">parallel/impl.h</a>。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code>（<code>scheduler</code>）</td><td>任意の明示的スケジューラ／プール。</td><td>省略時は <code>global_scheduler()</code>。</td></tr>
      <tr><td>first, last</td><td><code>RandomIt</code>（<code>std::random_access_iterator</code>）</td><td>検索対象の半開区間 <code>[first, last)</code>。</td><td><code>if consteval</code>・単一スレッド・<code>n &lt; 4096</code> では直列検索。</td></tr>
      <tr><td>pred</td><td><code>Pred</code></td><td>単項述語 <code>bool(elem)</code>。</td><td>ワーカーは原子変数 <code>best_idx</code> 以上のチャンクを早期打ち切りしつつ最小位置を CAS 更新し、確定的に最先一致イテレータを返します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong> <code>pred</code> を満たす最初の要素へのイテレータ、見つからない場合は <code>last</code>。</div>
  <div class="throws"><strong>例外：</strong> <code>noexcept</code>。</div>
</div>
</div>

<h3 id="api-parallel-others">4.8 <code>fast_io::parallel</code> の関連アルゴリズム</h3>
<div class="table-wrap">
<table>
  <thead><tr><th>関数</th><th>シグネチャ概要</th><th>主要動作と出典</th></tr></thead>
  <tbody>
    <tr>
      <td><code>parallel_for_each</code></td>
      <td><code>([sched,] rng, body)</code>（<code>body(elem)</code> または <code>body(item, feeder&lt;Item&gt;&amp;)</code>）</td>
      <td>ランダムアクセスレンジは粒度分割、入力レンジは <code>basic_task_group</code> 実行、動的 BFS/ワークリストは 64 要素スタック LIFO バッファから 4 要素バッチ出力（<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8141">parallel/impl.h</a>）。</td>
    </tr>
    <tr>
      <td><code>parallel_merge</code></td>
      <td><code>([sched,] first1, last1, first2, last2, d_first, comp = {})</code></td>
      <td>最大 <code>min(4 * P, 64)</code> タイルに対する厳密な対角線 co-rank 分割マージ（<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8731">parallel/impl.h</a>）。</td>
    </tr>
    <tr>
      <td><code>parallel_pipeline</code></td>
      <td><code>([sched,] max_in_flight, input_stage, transform_stage, output_stage)</code></td>
      <td>厳格な FIFO 順序出力を保ちながら直列 I/O と並列変換を重ねるダブルバッファ・ピンポン非同期レンジパイプライン（<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="8835">parallel/impl.h</a>）。</td>
    </tr>
    <tr>
      <td><code>parallel_prefix_sum</code></td>
      <td><code>(sched, counts, offsets_out, n)</code></td>
      <td>総バイト数を返す <code>size_t</code> 排他プレフィックス和。SRP 2 パス並列整形の内部オフセット計算に使用（<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="183">parallel/impl.h</a>）。</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="srp-io-sharding">5. <code>mnp::parallel*</code> と連携する SRP I/O 分割・整形</h2>
<p>エンドポイントまたは引数が <code>mnp::parallel*</code> を伴う場合（<a href="#/parallel"><code>mnp::parallel*</code> ガイド</a>）、<code>has_parallel_intent</code> が Stream (S)・Positioned (P)・Region (R) の各操作を専用シャーディングカーネルへディスパッチします（<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="1600">parallel/impl.h</a>）：</p>
<ul>
  <li><strong>Region (<code>rprint</code>)・Positioned (<code>pprint</code>) の 2 パス・プレフィックス和出力（定理 16）</strong>：可変長フォーマット（<code>parallel_range</code>, <code>parallel_records</code>）では最大 <code>min(P &times; 4, 128)</code> タイルを <code>optimal_slab_bytes</code> 制約付き NUMA スラブへ並列整形し、<code>parallel_prefix_sum</code> が互いに素な配置オフセット <code>O_k = &Sigma;_{j &lt; k} L_j</code> を求め、パス 2 が <code>[dst_offset + O_k, dst_offset + O_k + L_k)</code> へ一斉コピーします（<code>contiguous_output_region</code> に対する <code>mnp::parallel_streaming</code> では非時間的ストアを使用）。スティール順序に関わらず単一スレッドとビット単位で同一の結果が得られます。</li>
  <li><strong>Stream (<code>print</code>) 有限ウィンドウ／直接バッファ高速パス（定理 17）</strong>：十分な空き容量を持つ連続バッファ（<code>obuffer_view</code> 等）なら直接 2 パス領域配置へ委譲し、それ以外のストリームでは有界ウィンドウで順序通りにフラッシュします。</li>
  <li><strong>区切り文字整列スキャンとコードポイント同期トランスコード</strong>：<code>parallel_lines</code> / <code>parallel_lines_ordered</code> は <code>snap_after_delim</code>（<code>__builtin_memchr</code>）で分割境界を行区切り <code>delim</code> 直後に揃え、<code>parallel_transcode</code> / <code>rtranscode</code> は <code>align_to_codepoint_boundary</code> により O(1) で UTF-8/UTF-16 境界を同期、あるいは <code>region_block_transcoder</code> により直接全単射オフセットで書き込みます。</li>
  <li><strong>バルクコピーと 9 通り転送の閾値</strong>：<code>rwrite_all_bytes</code> / <code>rwrite_all</code> は <code>262144</code> バイト以上でマルチコアコピーを起動し（<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="11696">parallel/impl.h</a>）、9 通りモデル間 <code>*transmit*</code> も並列チャンク転送を行います。<code>P &le; 1</code> または <code>inline_serial_scheduler</code>（定理 18）ではパス 1 スラブとプレフィックス和が完全にバイパスされます。</li>
</ul>

<h2 id="verified-examples">6. コンパイル＆実行検証済みの C++26 サンプル</h2>
<p>まずリポジトリ内のサンプル <a class="src" data-src="examples/0045.parallel/reduce.cc" data-line="1">examples/0045.parallel/reduce.cc</a> を示します：</p>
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

<p>以下の自己完結プログラムは 8 つの主要アルゴリズム、<code>affinity_partitioner</code>、および 2 パス SRP <code>rprint</code> をまとめて GCC 15.2（<code>g++ -std=c++26 -O2 -I include -pthread</code>）でコンパイル・実行したものです：</p>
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

    // 4. mnp::parallel + mnp::parallel_range による並列 SRP 領域フォーマット出力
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
<script type="text/x-code" data-lang="text" data-title="実測出力 (g++ -std=c++26 -O2 -I include -pthread)">
sum=5000050000 sq_sum_10k=333383335000 inc_last=20000 exc_first=100 exc_last=20099 min=3 max=98304 find_idx=29999 rprint=3,1,4,1,5,9,
</script>
`
});
