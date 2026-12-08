FIO.page('ja', 'parallel', {
  title: 'マルチスレッド指示子 (mnp::parallel*)',
  lead: 'fast_io がエンドポイント実行指示子 (fast_io::mnp::parallel*) とスレッドプール／純粋並列アルゴリズム (fast_io::parallel) をいかに分離し、すべてのパラメータがどのように振る舞うかを詳述します。',
  badges: [
    { kind: 'info', text: '2 パス・プレフィックス和出力' },
    { kind: 'ok', text: 'P≤1 ゼロオーバーヘッド直列経路' }
  ],
  html: String.raw`
<div class="callout note"><strong>アプリケーションで fast_io を使いますか？</strong>ユーザーガイドを参照：<a href="#/tut-parallel">並列 I/O とマルチスレッド</a></div>
<h2 id="role">1. アーキテクチャ上の役割：ユーザー空間非同期とマルチコア出力</h2>
<p><code>fast_io</code> ではマルチスレッド層をストリーム層から厳密に独立させており、主に次の 2 つの目的を持ちます：</p>
<ol>
  <li><strong>ユーザー空間非同期の基盤</strong>：OS カーネルの投入リングが存在しないプラットフォームやブロッキングデバイスを扱う際、共有 <code>work_stealing_pool</code> がスレッドを毎回生成せずにタスク実行と弾性ブロッキング補償を担います（<a href="#/async-backends">OS 非同期リング vs ユーザー空間並列非同期</a> 参照）。</li>
  <li><strong>並列整形・トランスコード・領域書き込み</strong>：<code>mnp::parallel*</code> 指示子と並列記述子（<code>mnp::parallel_range</code>・<code>parallel_fill</code>・<code>parallel_pipeline</code> 等）により、<code>io::rprint</code> / <code>pprint</code> / <code>rrtransmit</code> は単一スレッドと完全に同一のバイト列を多スレッドで高速生成します（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="2256">parallel_io.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="9325">parallel/impl.h</a>）。</li>
</ol>

<h2 id="interactive-anim">2. 深層アニメーション：ワークスティーリング・3 階層トポロジ・プレフィックス和</h2>
<p>ワーカースレッド数 <code>P</code>（<code>P = 1</code> で直列フォールバックを確認可）、スケジューリングヒント、入力データと粒度 <code>grain</code> を調整し、再帰分割・CCX &rarr; NUMA &rarr; Remote 窃取・2 パス配置をステップ実行できます：</p>
<div class="fio-widget" data-widget="parallel-anim" data-config='{"pool":8,"hint":"parallel","grain":2}'></div>

<h2 id="endpoint-hints">3. エンドポイント指示子（<code>mnp::parallel*</code> 全パラメータ詳解）</h2>
<p>各指示子はグローバルプール <code>fast_io::parallel::global_scheduler()</code> を使う版と、任意の <code>fast_io::parallel::scheduler</code> 参照 <code>S &amp;sched</code> を先頭に取る版を持ちます（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="2256">parallel_io.h</a>）。</p>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T>
[[nodiscard]] inline constexpr auto parallel(T &&value) noexcept;

template <fast_io::parallel::scheduler S, typename T>
[[nodiscard]] inline constexpr auto parallel(S &sched, T &&value) noexcept;
</script>
<div class="api-body">
  <p>既定の動的ワークスティーリング方針（<code>schedule_kind::work_stealing</code>）。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code>（<code>parallel::scheduler</code>）</td><td>任意の明示的スレッドプールまたはスケジューラ参照（<code>work_stealing_pool</code> 等）。</td><td>省略時は <code>global_scheduler()</code>。</td></tr>
      <tr><td>value</td><td><code>T&amp;&amp;</code>（未並列ラップ対象）</td><td>対象エンドポイント（<code>oregion_view</code>、<code>posix_file</code> 等）または <code>mnp::async</code> / <code>mnp::tx::*</code> ラッパー。</td><td>左辺値は借用、右辺値はムーブ保持。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong> <code>basic_parallel_hint&lt;S* | default_scheduler_tag, T&gt;</code>。</div>
  <div class="throws"><strong>例外：</strong> <code>noexcept</code>。</div>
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
  <p>静的均等分割・明示粒度指定・キャッシュバイパス非時間的ストリーミング指示子。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>S&amp;</code>（<code>parallel::scheduler</code>）</td><td>任意のスケジューラ／プール参照。</td><td>省略時は <code>global_scheduler()</code>。</td></tr>
      <tr><td>value</td><td><code>T&amp;&amp;</code></td><td>装飾するエンドポイントまたはオペランド。</td><td><code>parallel_grained</code> では <code>grain</code> が <code>value</code> の前に来る点に注意！</td></tr>
      <tr><td>grain</td><td><code>std::size_t</code></td><td>リーフシャードの最小要素数・バイト数。この閾値未満の分割を抑止します。</td><td><code>0u</code> で L2/SMT 予算から自動計算。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong> <code>schedule_kind::static_balanced</code>、粒度付き <code>work_stealing</code>、または <code>prefer_non_temporal = true</code> の <code>basic_parallel_hint</code>。</div>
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
  <p>キャッシュおよび NUMA トポロジ親和指示子。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>part</td><td><code>parallel::affinity_partitioner&amp;</code></td><td>各シャードが前回実行されたワーカースロットを記憶し、反復ループの L1/L2 ヒット率を高めます。</td><td>操作完了まで生存させる必要があります。</td></tr>
      <tr><td>numa_node</td><td><code>std::size_t</code></td><td>実行とスラブ確保を固定する 0 始まり NUMA ノード番号。</td><td>内部の <code>-1</code> はノード無制限。</td></tr>
      <tr><td>grain</td><td><code>std::size_t</code></td><td>任意の明示的粒度。</td><td>既定 <code>0u</code>（自動最適化）。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong> <code>schedule_kind::numa_affinity</code> を伴う <code>basic_parallel_hint</code>。</div>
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
  <p>プリント引数リスト内で並列バックエンドを切り替えるマーカー（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="2270">parallel_io.h</a>）。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>backend</td><td><code>B&amp;</code>（<code>parallel::backend</code>）</td><td>バックエンドトークン（ネイティブプール・TBB・OpenMP・独自 CPO）。<code>parallel_enter</code> は同呼び出しの後続引数へ、<code>parallel_global_enter</code> はグローバル既定も変更。</td><td>出力は 0 バイト（<code>print_reserve_size == 0</code>）。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong> <code>basic_parallel_enter_marker&lt;B*, PersistGlobal&gt;</code>。</div>
  <div class="throws"><strong>例外：</strong> <code>noexcept</code>。</div>
</div>
</div>

<h2 id="range-descriptors">4. 並列ペイロード記述子（<code>mnp::parallel_*</code> パラメータ一覧）</h2>
<p><code>io::rprint</code>・<code>io::pprint</code>・<code>io::print</code>・<code>io::scan</code> の引数として渡します（<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="9325">parallel/impl.h</a>）：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>記述子ファクトリ</th><th>各パラメータと役割</th></tr></thead>
  <tbody>
    <tr>
      <td><code>parallel_range(first, last, max_bytes_per_item, fn)</code><br><code>parallel_range(rng, max_bytes_per_item, fn)</code></td>
      <td><code>first, last</code>（ランダムアクセスイテレータ）または <code>rng</code>（レンジ）；<code>max_bytes_per_item</code>（1 要素あたりのバイト見積上限、例 <code>16u</code>）；<code>fn(sink, elem)</code> 各要素の整形コールバック。</td>
    </tr>
    <tr>
      <td><code>parallel_records&lt;Char&gt;(item_count, max_bytes_per_item, fn)</code></td>
      <td><code>item_count</code>（論理レコード数）；<code>max_bytes_per_item</code>；<code>fn(sink, index)</code> インデックス整形コールバック。</td>
    </tr>
    <tr>
      <td><code>parallel_fill(byte_val, count)</code></td>
      <td><code>byte_val</code>（埋める <code>std::byte</code> 値）；<code>count</code>（総バイト数、SIMD / 非時間的ストアで並列充填）。</td>
    </tr>
    <tr>
      <td><code>parallel_scatter(specs, count)</code> / <code>(rng)</code></td>
      <td><code>specs</code>（<code>region_copy_spec const*</code>、<code>{src, dst_offset, len}</code> の配列）と <code>count</code>、または連続レンジ <code>rng</code>。</td>
    </tr>
    <tr>
      <td><code>parallel_lines(scan_fn, delim = '\n')</code><br><code>parallel_lines_ordered(parse_fn, commit_fn, delim)</code></td>
      <td><code>scan_fn(shard)</code> または並列 <code>parse_fn(shard)</code> ＋ 順序保証 <code>commit_fn(parsed)</code>；<code>delim</code>（行区切りバイト）。</td>
    </tr>
    <tr>
      <td><code>parallel_chunks(chunk_bytes, chunk_fn)</code></td>
      <td><code>chunk_bytes</code>（チャンク単位サイズ）；<code>chunk_fn(chunk_idx, span)</code>。</td>
    </tr>
    <tr>
      <td><code>parallel_feeder_print&lt;Item, Char&gt;(seeds, max_bytes, body_fn)</code></td>
      <td><code>seeds</code>（初期シード列）；<code>max_bytes</code>；<code>body_fn(item, feeder, sink)</code> 実行中に <code>feeder</code> へ動的タスク追加可能。</td>
    </tr>
    <tr>
      <td><code>parallel_transcode(engine, payload)</code></td>
      <td><code>engine</code>（<code>bounded_transcoder</code>）；<code>payload</code>（UTF コードポイント境界を自動同期して並列変換）。</td>
    </tr>
    <tr>
      <td><code>parallel_pipeline(max_in_flight, in_st, xf_st[, out_st])</code></td>
      <td><code>max_in_flight</code>（同時インフライト上限）；各ステージを <code>serial_in_order(fn)</code> / <code>serial_out_of_order(fn)</code> / <code>parallel_stage(fn)</code> で指定。</td>
    </tr>
  </tbody>
</table>
</div>
`
});
