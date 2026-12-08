FIO.page('zh-TW', 'tut-parallel', {
  title: '平行 I/O 與多執行緒排程',
  lead: '利用 work_stealing_pool、mnp::parallel(pool, target)、parallel_for、parallel_reduce 與向量化排序，將格式化、大量複製與歸約擴展到多核心 CPU。',
  badges: [
    { text: '使用者指南', kind: 'info' },
    { text: 'mnp::parallel', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="overview">1. fast_io 中的兩種平行開發方式</h2>
<p><code>fast_io</code> 透過單一可重複使用的工作竊取執行緒池 <code>fast_io::parallel::work_stealing_pool</code>，提供兩種直覺的多執行緒加速途徑：</p>
<ul>
  <li><strong>平行 I/O 包裝器（<code>mnp::parallel*</code>）：</strong> 在 <code>io::rprint</code>、<code>io::pprint</code> 或 <code>io::rrtransmit</code> 中使用 <code>mnp::parallel(pool, target)</code> 或 <code>mnp::parallel_streaming(pool, target)</code> 包裝記憶體區域、檔案或描述元。各工作執行緒會同時格式化片段並精準寫入決定性位移，絕不會交錯錯亂。</li>
  <li><strong>平行演算法與 SIMD 排序（<code>fast_io::parallel::*</code>）：</strong> 直接在同一座執行緒池上呼叫 <code>parallel_for</code>、<code>parallel_reduce</code>、<code>parallel_sort</code>、<code>simd_timsort</code> 與 <code>simd_vqsort</code>，無須另外引入第二套多執行緒架構。</li>
</ul>

<h2 id="interactive-demo">2. 互動式工作竊取與輸出配置示範</h2>
<p>調整下方執行緒池大小、排程策略與區塊粒度參數，觀察工作竊取佇列如何平衡負載並維持與單執行緒完全一致的輸出位元組順序：</p>
<div class="fio-widget" data-widget="parallel-anim" data-config='{"pool":8,"hint":"parallel","grain":2}'></div>

<h2 id="pool-and-hints">3. 執行緒池與端點包裝器</h2>

<h3 id="api-pool-wrappers">3.1 <code>work_stealing_pool</code> 與 <code>mnp::parallel*</code> 包裝器</h3>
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
    <thead><tr><th>參數</th><th>型別</th><th>傳入規則</th><th>預設值與說明</th></tr></thead>
    <tbody>
      <tr><td><code>requested_threads</code></td><td><code>std::size_t</code></td><td><code>work_stealing_pool</code> 的執行緒數目。傳入 <code>1</code> 表示單執行緒執行。</td><td><code>0u</code> 會自動偵測硬體 CPU 核心數。</td></tr>
      <tr><td><code>pool</code> / <code>sched</code></td><td><code>work_stealing_pool&amp;</code></td><td>選用的排程器／執行緒池參考；省略第一個參數則改用全域共用執行緒池。</td><td>在受包裝的呼叫完成前必須維持存活。</td></tr>
      <tr><td><code>target</code></td><td>記憶體區域、檔案或內層包裝器</td><td>交給 <code>mnp::parallel*</code> 的目標端點。</td><td>請注意在 <code>parallel_grained</code> 中，<code>grain</code> 參數位於 <code>target</code> 之前。</td></tr>
      <tr><td><code>grain</code></td><td><code>std::size_t</code></td><td>停止分割工作之前的最小項目數或位元組粒度。</td><td>傳入 <code>0u</code> 由 <code>fast_io</code> 自動挑選適合快取的預設粒度。</td></tr>
      <tr><td><code>part</code></td><td><code>affinity_partitioner&amp;</code></td><td>記錄前一次分片與執行緒之間的對應關係，使多輪重複執行保持 L1/L2 快取命中率。</td><td>在迴圈疊代之間重複使用同一個 <code>part</code> 物件。</td></tr>
      <tr><td><code>numa_node</code></td><td><code>std::size_t</code></td><td><code>parallel_numa</code> 的從 0 起算 NUMA 節點編號。</td><td>單插槽主機上會安全自動退回預設處理。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong> 每個 <code>mnp::parallel*</code> 輔助函式均回傳輕量包裝器，可直接傳入 <code>io::rprint</code>、<code>io::pprint</code>、<code>io::print</code>、<code>io::scan</code> 或 <code>io::*transmit*</code>。在大型連續輸出記憶體區域上，<code>mnp::parallel_streaming</code> 會使用繞過快取的非暫存寫入指令，降低快取汙染。</div>
</div>
</div>

<h3 id="api-descriptors">3.2 平行區間、紀錄與填充描述元</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 併行格式化隨機存取區間內的每個元素：
// 重要：第一個參數務必以參考傳入 auto &sink，寫入才會更新至分片緩衝區！
auto d1 = fast_io::mnp::parallel_range(items, 16u, [](auto &sink, auto const &elem) {
	fast_io::io::print(sink, elem, '\n');
});

// 依索引 [0, count) 併行生成多筆紀錄：
auto d2 = fast_io::mnp::parallel_records(1000u, 16u, [](auto &sink, std::size_t idx) {
	fast_io::io::print(sink, "id=", idx, '\n');
});

// 平行填充指定位元組數：
auto d3 = fast_io::mnp::parallel_fill(std::byte{'#'}, 4096u);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>型別</th><th>傳入規則</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>items</code> / <code>first, last</code></td><td>隨機存取區間或一對迭代器</td><td><code>parallel_range</code> 中要分散到多執行緒格式化的資料元素。</td><td>輸出順序保證嚴格符合 <code>[begin, end)</code>。</td></tr>
      <tr><td><code>item_count</code></td><td><code>std::size_t</code></td><td><code>parallel_records</code> 的邏輯紀錄筆數（索引 <code>0 .. item_count - 1</code>）。</td><td>傳入 <code>0u</code> 則不輸出任何內容。</td></tr>
      <tr><td><code>max_bytes_per_item</code></td><td><code>std::size_t</code></td><td>單筆元素或紀錄格式化後的位元組上限估計值。</td><td>請挑選足夠安全的上限（如 <code>16u</code> 或 <code>64u</code>），避免暫存緩衝溢位。</td></tr>
      <tr><td><code>fn</code></td><td>可呼叫物件</td><td><code>[](auto &amp;sink, elem)</code> 或 <code>[](auto &amp;sink, std::size_t idx)</code>。務必以參考接收 <code>sink</code>。</td><td>若誤寫為傳值 <code>auto sink</code>，只會寫入複本而使實際輸出為 0 位元組！</td></tr>
      <tr><td><code>byte_val, count</code></td><td><code>std::byte</code>, <code>std::size_t</code></td><td><code>parallel_fill</code> 的填滿位元組數值與總位元組長度。</td><td>大塊記憶體初始化時極適合搭配 <code>mnp::parallel_streaming</code>。</td></tr>
    </tbody>
  </table>
</div>
</div>

<h2 id="algorithms">4. <code>parallel_for</code>、<code>parallel_reduce</code> 與向量化排序</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
namespace par = fast_io::parallel;

// 1. 索引迴圈或 blocked_range 分塊迴圈：
par::parallel_for(pool, std::size_t{0}, n, [&](std::size_t i) noexcept { /* ... */ });
par::parallel_for(pool, par::blocked_range<std::size_t>{0, n, 1024},
				  [&](std::size_t b, std::size_t e, std::size_t worker_id) noexcept { /* ... */ });

// 2. 基於 blocked_range 的平行 Map-Reduce：
auto total = par::parallel_reduce(
	pool, par::blocked_range<std::size_t>{0, n, 2048}, std::uint_least64_t{0},
	[](std::size_t b, std::size_t e, std::uint_least64_t acc) noexcept { /* fold [b, e) */ return acc; },
	[](std::uint_least64_t x, std::uint_least64_t y) noexcept { return x + y; });

// 3. 多指令集向量化排序（單執行緒與多執行緒）：
fast_io::operations::simd_vqsort(vec);          // 適合隨機或高度亂序陣列
fast_io::operations::simd_timsort(vec);         // 適合近乎有序或含多個已排序片段的陣列
par::parallel_sort(pool, vec);                  // 自動挑選 parallel_timsort 或 parallel_qsort
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>型別</th><th>傳入規則</th><th>預設值與說明</th></tr></thead>
    <tbody>
      <tr><td><code>pool</code></td><td><code>work_stealing_pool&amp;</code></td><td>選用的首個執行緒池參數；省略即使用全域排程器。</td><td>所有平行演算法皆會在完成計算後才返回呼叫端。</td></tr>
      <tr><td><code>first, last</code> / <code>range</code></td><td>整數上下界或 <code>blocked_range&lt;size_t&gt;{first, last, grain}</code></td><td>要拆給執行緒處理的半開區間 <code>[first, last)</code>。</td><td><code>blocked_range</code> 預設 <code>grain</code> 為 <code>1u</code>。</td></tr>
      <tr><td><code>body</code></td><td>可呼叫物件</td><td>索引版為 <code>(Index i)</code>；區間版為 <code>(size_t b, size_t e, size_t wid)</code> 或 <code>(blocked_range)</code>。</td><td>各分片僅可寫入彼此不重疊的陣列索引位置。</td></tr>
      <tr><td><code>identity</code></td><td>結果值型別 <code>V</code></td><td><code>parallel_reduce</code> 的起始單位元（例如 <code>0</code>）。</td><td>當區間為空時直接回傳此初始值。</td></tr>
      <tr><td><code>map_fn, combine_fn</code></td><td>可呼叫物件</td><td><code>map_fn(b, e, acc)</code> 摺疊單一分片；<code>combine_fn(a, b)</code> 合併各執行緒局部累積值。</td><td><code>combine_fn</code> 必須具備結合律。</td></tr>
      <tr><td><code>rng</code> / <code>first, last</code>, <code>comp</code></td><td>隨機存取區間或迭代器與比較子</td><td>要進行原地排序的資料與排序規則。</td><td><code>comp</code> 預設為 <code>std::less&lt;&gt;{}</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong> <code>parallel_for</code> 與各排序函式皆回傳 <code>void</code>；<code>parallel_reduce</code> 回傳合併後的型別 <code>V</code> 結果。</div>
</div>
</div>

<h2 id="verified-example">5. 完整可編譯範例（C++26）</h2>
<p>已於本地透過 <code>g++ -std=c++26 -O2 -I include -pthread</code> 編譯並執行通過：</p>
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

	// 1. 針對 [0, 8) 執行 parallel_for
	std::array<std::uint_least32_t, 8> squares{};
	par::parallel_for(pool, std::size_t{0}, squares.size(), [&](std::size_t i) noexcept {
		squares[i] = static_cast<std::uint_least32_t>((i + 1u) * (i + 1u));
	});

	// 2. 針對 blocked_range 執行 parallel_reduce
	auto sum_sq = par::parallel_reduce(
		pool, par::blocked_range<std::size_t>{0, squares.size(), 2}, std::uint_least64_t{0},
		[&](std::size_t b, std::size_t e, std::uint_least64_t acc) noexcept {
			for (std::size_t i{b}; i != e; ++i)
				acc += squares[i];
			return acc;
		},
		[](std::uint_least64_t a, std::uint_least64_t b) noexcept { return a + b; });

	// 3. mnp::parallel(pool, region) 搭配 mnp::parallel_range（注意 auto &sink 傳參考！）
	char out_buf[64]{};
	fast_io::oregion_view out_reg{out_buf, sizeof(out_buf)};
	auto n_written = io::rprint(
		mnp::parallel(pool, out_reg), 0u,
		mnp::parallel_range(squares, 8u, [](auto &sink, std::uint_least32_t v) {
			io::print(sink, "[", v, "]");
		}));

	// 4. mnp::parallel_streaming 搭配 mnp::parallel_fill
	std::array<char, 16> fill_buf{};
	fast_io::oregion_view fill_reg{fill_buf.data(), fill_buf.size()};
	auto n_fill = io::rprint(mnp::parallel_streaming(pool, fill_reg), 0u,
							 mnp::parallel_fill(std::byte{'#'}, 16u));

	// 5. simd_vqsort、simd_timsort 與 parallel_sort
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
<script type="text/x-code" data-lang="text" data-title="實測輸出 (g++ -std=c++26 -O2 -pthread)">
sum_sq=204 n_written=29 out=[1][4][9][16][25][36][49][64] fill=################ vq0=1 tim=1,2,3,4,5,6,7,8 ps=10,20,30,40,50
</script>

<h2 id="pitfalls">6. 常見陷阱</h2>
<ul>
  <li><strong>在 <code>parallel_range</code> 中以傳值接收 <code>sink</code>：</strong> 寫成 <code>[](auto sink, T v)</code> 只會修改局部複本，造成輸出結果只有 0 位元組。請永遠寫作 <code>[](auto &amp;sink, T v)</code>。</li>
  <li><strong>執行緒池生命週期過短：</strong> 將 <code>mnp::parallel(pool, target)</code> 與 <code>mnp::async</code> 搭配時，務必維持 <code>pool</code> 存活直到 <code>.get()</code> 或 <code>co_await</code> 結束。</li>
  <li><strong>極小迴圈過度平行化：</strong> 微小資料量（少於數千次運算）直接在主執行緒執行會更快；當執行緒數為 1 或範圍極小時，<code>fast_io</code> 會自動略過排程額外負擔。</li>
</ul>

<div class="callout note">
  <p class="callout-title">想了解底層運作原理？</p>
  <p>請參考開發者文件中的 <a href="#/parallel">多執行緒指示器 (mnp::parallel*)</a> 與 <a href="#/parallel-algorithms">排程格柵、工作竊取與 NUMA</a>，了解兩階段前綴和位移計算、Chase-Lev 佇列與快取預算切分設計。</p>
</div>
`
});
