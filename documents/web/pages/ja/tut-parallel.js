FIO.page('ja', 'tut-parallel', {
  title: '並列 I/O とマルチスレッド',
  lead: 'work_stealing_pool、mnp::parallel(pool, target)、parallel_for、parallel_reduce、ベクトル化ソートを使い、書式変換・大量コピー・リダクションをマルチコア CPU へスケールさせます。',
  badges: [
    { text: 'ユーザーガイド', kind: 'info' },
    { text: 'mnp::parallel', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="overview">1. fast_io における 2 通りの並列化</h2>
<p><code>fast_io</code> は再利用可能な単一のスレッドプール（<code>fast_io::parallel::work_stealing_pool</code>）を基盤に、2 種類のシンプルな並列処理手段を提供します:</p>
<ul>
  <li><strong>並列 I/O ラッパー（<code>mnp::parallel*</code>）:</strong> <code>io::rprint</code>、<code>io::pprint</code>、<code>io::rrtransmit</code> の中で領域・ファイル・記述子を <code>mnp::parallel(pool, target)</code> や <code>mnp::parallel_streaming(pool, target)</code> でラップします。各ワーカーが並列に書式化し、混線ゼロで決定的なオフセットへ配置します。</li>
  <li><strong>並列 CPU アルゴリズム（<code>fast_io::parallel::*</code> と SIMD ソート）:</strong> 別のスレッドフレームワークを用意せずに、同じプール上で <code>parallel_for</code>、<code>parallel_reduce</code>、<code>parallel_sort</code>、<code>simd_timsort</code>、<code>simd_vqsort</code> を直接呼び出せます。</li>
</ul>

<h2 id="interactive-demo">2. インタラクティブ Work-Stealing・レイアウトデモ</h2>
<p>下のデモでスレッド数・スケジューリングヒント・チャンク粒度を変更し、ワーカーキューがどのように負荷分散しつつシングルスレッドと完全一致の出力順序を保つかを確認できます:</p>
<div class="fio-widget" data-widget="parallel-anim" data-config='{"pool":8,"hint":"parallel","grain":2}'></div>

<h2 id="pool-and-hints">3. スレッドプールとエンドポイントラッパー</h2>

<h3 id="api-pool-wrappers">3.1 <code>work_stealing_pool</code> と <code>mnp::parallel*</code> ラッパー</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::parallel::work_stealing_pool pool{4};

auto n1 = fast_io::io::rprint(fast_io::mnp::parallel(pool, reg), 0u, payload);
auto n2 = fast_io::io::rprint(fast_io::mnp::parallel_static(pool, reg, 64u), 0u, payload);
auto n3 = fast_io::io::rprint(fast_io::mnp::parallel_grained(pool, 64u, reg), 0u, payload);
auto n4 = fast_io::io::rprint(fast_io::mnp::parallel_streaming(pool, reg), 0u, payload);

fast_io::parallel::affinity_partitioner part;
auto n5 = fast_io::io::rprint(fast_io::mnp::parallel_affinity(pool, part, reg), 0u, payload);
auto n6 = fast_io::io::rprint(fast_io::mnp::parallel_numa(pool, 0u, reg), 0u, payload);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型</th><th>渡す値</th><th>デフォルト・補足</th></tr></thead>
    <tbody>
      <tr><td><code>requested_threads</code></td><td><code>std::size_t</code></td><td><code>work_stealing_pool</code> のワーカースレッド数。<code>1</code> を渡すとシングルスレッド動作になります。</td><td><code>0u</code> でハードウェア CPU コア数を自動検出します。</td></tr>
      <tr><td><code>pool</code> / <code>sched</code></td><td><code>work_stealing_pool&amp;</code></td><td>任意のスケジューラ／プール参照。先頭引数を省略するとグローバル共有プールが使われます。</td><td>ラップされた呼び出しが終わるまで生存させてください。</td></tr>
      <tr><td><code>target</code></td><td>領域、ファイル、または内側ラッパー</td><td><code>mnp::parallel*</code> に渡す対象エンドポイント。</td><td><code>parallel_grained</code> では <code>target</code> より前に <code>grain</code> を渡す点に注意してください。</td></tr>
      <tr><td><code>grain</code></td><td><code>std::size_t</code></td><td>分割を停止するタスクシャードあたりの最小要素数またはバイト数。</td><td><code>0u</code> を指定するとキャッシュ効率の良い粒度を自動決定します。</td></tr>
      <tr><td><code>part</code></td><td><code>affinity_partitioner&amp;</code></td><td>前回のシャードとワーカーの割り当てを記憶し、反復処理で L1/L2 キャッシュヒット率を維持します。</td><td>ループの各回で同じ <code>part</code> インスタンスを再利用します。</td></tr>
      <tr><td><code>numa_node</code></td><td><code>std::size_t</code></td><td><code>parallel_numa</code> 向けの 0 始まり NUMA ソケット番号。</td><td>シングルソケット環境では安全にフォールバックします。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値:</strong> 各 <code>mnp::parallel*</code> は軽量ラッパーを返し、そのまま <code>io::rprint</code>、<code>io::pprint</code>、<code>io::print</code>、<code>io::scan</code>、<code>io::*transmit*</code> へ渡せます。<code>mnp::parallel_streaming</code> は連続領域への大容量出力でキャッシュをバイパスするノンテンポラルストアを使用します。</div>
</div>
</div>

<h3 id="api-descriptors">3.2 並列レンジ・レコード・フィル記述子</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// ランダムアクセス範囲の各要素を並列に書式化:
// 重要: 出力をシャードバッファへ反映するため、第1引数は必ず参照 auto &sink にしてください！
auto d1 = fast_io::mnp::parallel_range(items, 16u, [](auto &sink, auto const &elem) {
	fast_io::io::print(sink, elem, '\n');
});

// インデックス [0, count) のレコードを並列生成:
auto d2 = fast_io::mnp::parallel_records(1000u, 16u, [](auto &sink, std::size_t idx) {
	fast_io::io::print(sink, "id=", idx, '\n');
});

// 指定バイト数を並列に同一文字で埋める:
auto d3 = fast_io::mnp::parallel_fill(std::byte{'#'}, 4096u);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型</th><th>渡す値</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>items</code> / <code>first, last</code></td><td>ランダムアクセス範囲またはイテレータ対</td><td><code>parallel_range</code> で並列書式化する要素列。</td><td>出力順は常に <code>[begin, end)</code> の並びと一致します。</td></tr>
      <tr><td><code>item_count</code></td><td><code>std::size_t</code></td><td><code>parallel_records</code> で生成する論理レコード数（添字 <code>0 .. item_count - 1</code>）。</td><td><code>0u</code> を渡すと何も行いません。</td></tr>
      <tr><td><code>max_bytes_per_item</code></td><td><code>std::size_t</code></td><td>1 要素・1 レコードあたりの最大出力バイト見積もり上限。</td><td>ワーカーごとのステージングバッファが溢れないよう安全な余裕値（例: <code>16u</code> や <code>64u</code>）を指定します。</td></tr>
      <tr><td><code>fn</code></td><td>呼び出し可能オブジェクト</td><td><code>[](auto &amp;sink, elem)</code> または <code>[](auto &amp;sink, std::size_t idx)</code>。必ず <code>sink</code> を参照渡しにします。</td><td>値渡し <code>auto sink</code> にするとローカルコピーへ書き込まれ、出力が 0 バイトになります。</td></tr>
      <tr><td><code>byte_val, count</code></td><td><code>std::byte</code>, <code>std::size_t</code></td><td><code>parallel_fill</code> で書き込むバイト値と総バイト数。</td><td>巨大バッファの初期化には <code>mnp::parallel_streaming</code> との組み合わせが有効です。</td></tr>
    </tbody>
  </table>
</div>
</div>

<h2 id="algorithms">4. <code>parallel_for</code>・<code>parallel_reduce</code>・ベクトル化ソート</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
namespace par = fast_io::parallel;

// 1. インデックスループまたは blocked_range ループ:
par::parallel_for(pool, std::size_t{0}, n, [&](std::size_t i) noexcept { /* ... */ });
par::parallel_for(pool, par::blocked_range<std::size_t>{0, n, 1024},
				  [&](std::size_t b, std::size_t e, std::size_t worker_id) noexcept { /* ... */ });

// 2. blocked_range を使った並列 Map-Reduce:
auto total = par::parallel_reduce(
	pool, par::blocked_range<std::size_t>{0, n, 2048}, std::uint_least64_t{0},
	[](std::size_t b, std::size_t e, std::uint_least64_t acc) noexcept { /* fold [b, e) */ return acc; },
	[](std::uint_least64_t x, std::uint_least64_t y) noexcept { return x + y; });

// 3. マルチ ISA ベクトル化ソート（シングルスレッドおよび並列）:
fast_io::operations::simd_vqsort(vec);          // ランダム／未整列配列に最適
fast_io::operations::simd_timsort(vec);         // ほぼ整列済み・複数ランを含む配列に最適
par::parallel_sort(pool, vec);                  // parallel_timsort と parallel_qsort を自動選択
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型</th><th>渡す値</th><th>デフォルト・補足</th></tr></thead>
    <tbody>
      <tr><td><code>pool</code></td><td><code>work_stealing_pool&amp;</code></td><td>先頭に置く任意のプール引数。省略するとグローバルスケジューラを使用します。</td><td>すべてのアルゴリズムは処理完了後に呼び出し元へ戻ります。</td></tr>
      <tr><td><code>first, last</code> / <code>range</code></td><td>整数ペアまたは <code>blocked_range&lt;size_t&gt;{first, last, grain}</code></td><td>ワーカーへ分割する半開区間 <code>[first, last)</code>。</td><td><code>blocked_range</code> の <code>grain</code> デフォルト値は <code>1u</code> です。</td></tr>
      <tr><td><code>body</code></td><td>呼び出し可能オブジェクト</td><td>インデックス版は <code>(Index i)</code>、範囲版は <code>(size_t b, size_t e, size_t wid)</code> または <code>(blocked_range)</code>。</td><td>異なる区間同士でメモリ書き込みが競合しないようにしてください。</td></tr>
      <tr><td><code>identity</code></td><td>値型 <code>V</code></td><td><code>parallel_reduce</code> の単位元初期値（例: <code>0</code>）。</td><td>範囲が空のときはこの値がそのまま返ります。</td></tr>
      <tr><td><code>map_fn, combine_fn</code></td><td>呼び出し可能オブジェクト</td><td><code>map_fn(b, e, acc)</code> が 1 チャンクを畳み込み、<code>combine_fn(a, b)</code> がワーカー結果同士を統合します。</td><td><code>combine_fn</code> は結合法則を満たす必要があります（記述上は順不同・結合的であること）。</td></tr>
      <tr><td><code>rng</code> / <code>first, last</code>, <code>comp</code></td><td>ランダムアクセス範囲／イテレータ・比較器</td><td><code>simd_vqsort</code>、<code>simd_timsort</code>、<code>parallel_sort</code> のインプレースソート対象。</td><td><code>comp</code> のデフォルトは <code>std::less&lt;&gt;{}</code> です。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値:</strong> <code>parallel_for</code> と各ソート関数は <code>void</code> を返し、<code>parallel_reduce</code> は統合された型 <code>V</code> の値を返します。</div>
</div>
</div>

<h2 id="verified-example">5. コンパイル検証済み完全コード（C++26）</h2>
<p><code>g++ -std=c++26 -O2 -I include -pthread</code> でコンパイル・実行検証済みです:</p>
<script type="text/x-code" data-lang="cpp" data-title="parallel_guide_demo.cc">
#include <array>
#include <cstddef>
#include <cstdint>
#include <string_view>
#include <vector>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace par = fast_io::parallel;

int main()
{
	par::work_stealing_pool pool{4};

	// 1. [0, 8) に対する parallel_for
	std::array<std::uint_least32_t, 8> squares{};
	par::parallel_for(pool, std::size_t{0}, squares.size(), [&](std::size_t i) noexcept {
		squares[i] = static_cast<std::uint_least32_t>((i + 1u) * (i + 1u));
	});

	// 2. blocked_range による parallel_reduce
	auto sum_sq = par::parallel_reduce(
		pool, par::blocked_range<std::size_t>{0, squares.size(), 2}, std::uint_least64_t{0},
		[&](std::size_t b, std::size_t e, std::uint_least64_t acc) noexcept {
			for (std::size_t i{b}; i != e; ++i)
				acc += squares[i];
			return acc;
		},
		[](std::uint_least64_t a, std::uint_least64_t b) noexcept { return a + b; });

	// 3. mnp::parallel(pool, region) と mnp::parallel_range（auto &sink は参照渡し）
	char out_buf[64]{};
	fast_io::oregion_view out_reg{out_buf, sizeof(out_buf)};
	auto n_written = io::rprint(
		mnp::parallel(pool, out_reg), 0u,
		mnp::parallel_range(squares, 8u, [](auto &sink, std::uint_least32_t v) {
			io::print(sink, "[", v, "]");
		}));

	// 4. mnp::parallel_streaming と mnp::parallel_fill
	std::array<char, 16> fill_buf{};
	fast_io::oregion_view fill_reg{fill_buf.data(), fill_buf.size()};
	auto n_fill = io::rprint(mnp::parallel_streaming(pool, fill_reg), 0u,
							 mnp::parallel_fill(std::byte{'#'}, 16u));

	// 5. simd_vqsort、simd_timsort、parallel_sort
	std::vector<std::uint_least32_t> rnd{42, 7, 99, 13, 5, 81, 1, 64};
	fast_io::operations::simd_vqsort(rnd);
	std::vector<std::uint_least32_t> nearly{1, 2, 3, 5, 4, 6, 7, 8};
	fast_io::operations::simd_timsort(nearly);
	std::vector<std::uint_least32_t> big{30, 10, 50, 20, 40};
	par::parallel_sort(pool, big);

	io::println("sum_sq=", sum_sq,
				" n_written=", n_written,
				" out=", std::string_view{out_buf, n_written},
				" fill=", std::string_view{fill_buf.data(), n_fill},
				" vq0=", rnd.front(),
				" tim=", mnp::rgvw(nearly, ","),
				" ps=", mnp::rgvw(big, ","));
}
</script>
<script type="text/x-code" data-lang="text" data-title="実行結果 (g++ -std=c++26 -O2 -pthread)">
sum_sq=204 n_written=29 out=[1][4][9][16][25][36][49][64] fill=################ vq0=1 tim=1,2,3,4,5,6,7,8 ps=10,20,30,40,50
</script>

<h2 id="pitfalls">6. よくある落とし穴</h2>
<ul>
  <li><strong><code>parallel_range</code> で <code>sink</code> を値渡しにする:</strong> <code>[](auto sink, T v)</code> と書くとバッファビューのローカルコピーに書き込まれ、出力が 0 バイトになります。必ず <code>[](auto &amp;sink, T v)</code> と書いてください。</li>
  <li><strong>プールの生存期間不足:</strong> <code>mnp::parallel(pool, target)</code> を <code>mnp::async</code> と併用するときは、<code>.get()</code> または <code>co_await</code> 完了まで <code>pool</code> を破棄しないでください。</li>
  <li><strong>小規模ループへの過剰な並列化:</strong> 数千要素未満の小さな処理は単一スレッドでインライン実行したほうが高速です。スレッド数 1 や小さい範囲では <code>fast_io</code> が自動的にスレッド投入をバイパスします。</li>
</ul>

<div class="callout note">
  <p class="callout-title">内部実装を知りたい方へ</p>
  <p>開発者ドキュメントの <a href="#/parallel">マルチスレッド指示子 (mnp::parallel*)</a> および <a href="#/parallel-algorithms">スケジューラ格子・Work Stealing・NUMA</a> で、2 パス累積和レイアウトや Chase-Lev デックの詳細を解説しています。</p>
</div>
`
});
