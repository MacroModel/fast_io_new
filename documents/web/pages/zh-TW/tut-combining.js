FIO.page('zh-TW', 'tut-combining', {
  title: '組合非同步、平行與交易',
  lead: '在檔案或記憶體區域上以任意順序堆疊 mnp::async、mnp::parallel(pool, ...) 與 mnp::tx::*，並將平行運算串接至可持久化的 WAL 批次提交。',
  badges: [
    { text: '使用者指南', kind: 'info' },
    { text: 'async × parallel × tx', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="stacking">1. 以任意順序堆疊三軸包裝器</h2>
<p>在 <code>fast_io</code> 中，執行時序（<code>mnp::async</code>）、多核心執行緒池（<code>mnp::parallel</code>）以及紀錄／持久化保證（<code>mnp::tx::*</code>）是三條彼此正交的維度。開發者無需背誦特定套用順序：</p>
<ul>
  <li><code>mnp::async(mnp::parallel(pool, mnp::tx::atomic_record(reg)))</code></li>
  <li><code>mnp::tx::atomic_record(mnp::parallel(pool, mnp::async(reg)))</code></li>
  <li><code>mnp::parallel(pool, mnp::async(mnp::tx::atomic_record(reg)))</code></li>
</ul>
<p>以上三種寫法具有完全相同的行為語意：執行緒池併行格式化資料項目、在寫入目標記憶體前驗證空間邊界，並回傳可透過 <code>.get()</code> 或 <code>co_await</code> 等待完成的工作控制代碼。多個內層交易標記（如 <code>mnp::tx::dsync</code> 與 <code>mnp::tx::atomic_record</code>）同樣可依任意順序組合。</p>

<h2 id="interactive-demo">2. 互動式三軸管線組合示範</h2>
<p>在下方互動動畫切換 <code>mnp::async</code>、<code>mnp::parallel(pool)</code> 與 <code>mnp::tx</code> 開關、輪換包裝器巢狀順序或觸發溢位錯誤，觀察各階段如何同步聯動：</p>
<div class="fio-widget" data-widget="combo-anim" data-config='{"mode":"region","async":true,"parallel":true,"tx":true}'></div>

<h2 id="parameters">3. 組合呼叫選擇與參數規則</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 區域管線：平行格式化 + 非同步執行 + 全有或全無溢位防護
auto bytes_out = fast_io::io::rprint(
	fast_io::mnp::async(fast_io::mnp::parallel(pool, fast_io::mnp::tx::atomic_record(reg))),
	0u, "[10]", "[20]", "[30]", "[40]").get();

// 定位檔案管線：非同步 + 僅資料落盤屏障
auto file_end = fast_io::io::pprint(
	fast_io::mnp::async(fast_io::mnp::tx::dsync(file)),
	0, std::string_view{buf, bytes_out}).get();
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數 / 包裝器</th><th>型別</th><th>傳入規則</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>pool</code></td><td><code>fast_io::parallel::work_stealing_pool&amp;</code></td><td>傳給 <code>mnp::parallel(pool, ...)</code> 的執行緒池實例。</td><td>在 <code>.get()</code> 或 <code>co_await</code> 完成前必須維持 <code>pool</code> 存活。</td></tr>
      <tr><td><code>reg</code> / <code>file</code></td><td><code>oregion_view</code>、<code>native_file</code> 等</td><td><code>rprint</code> 使用的記憶體區域或 <code>pprint</code> 使用的可定位檔案。</td><td>切勿重複包裝同一維度（例如避免在同一端點巢狀套兩層 <code>mnp::async</code>）。</td></tr>
      <tr><td><code>offset</code></td><td><code>std::size_t</code> (R) / <code>intfpos_t</code> (P) 或錨點</td><td>目標起始位移。<code>rprint</code> 支援 <code>beg(&ge; 0)</code> 與 <code>end(&le; 0)</code>；<code>pprint</code> 另支援不移動串流游標的 <code>cur(n)</code>。</td><td>於區域操作傳入 <code>cur</code> 會在編譯時期遭到拒絕。</td></tr>
      <tr><td><code>mode</code>（用於 <code>pcommit_batch</code>）</td><td><code>fast_io::tx::durability_mode</code></td><td>WAL 提交時的持久化強度（例如 <code>durability_mode::data_only</code>）。</td><td>在 <code>pcommit_batch</code> 與 <code>rcommit_batch</code> 上預設為 <code>none</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong> 只要堆疊中含有 <code>mnp::async</code>，<code>io::rprint</code> 會回傳 <code>task&lt;std::size_t&gt;</code>、<code>io::pprint</code> 會回傳 <code>task&lt;intfpos_t&gt;</code>；呼叫 <code>.get()</code> 即可取得寫入後的位元組位移。</div>
</div>
</div>

<h2 id="recipes">4. 依工作負載建議的實務組合</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>應用情境</th><th>建議包裝組合</th><th>優勢</th></tr></thead>
  <tbody>
    <tr><td>在記憶體中安全且不阻塞地平行格式化大型紀錄</td><td><code>mnp::async(mnp::parallel(pool, mnp::tx::atomic_record(reg)))</code></td><td>跨核心平行格式化、溢位時零髒位元組、提供非同步等待控制代碼。</td></tr>
    <tr><td>於指定檔案位移寫入持久化紀錄</td><td><code>mnp::async(mnp::tx::dsync(file))</code></td><td>將資料刷寫融合至非同步定位寫入，完全不干擾現有串流游標。</td></tr>
    <tr><td>先平行計算總和再寫入 WAL 訊框</td><td><code>parallel_reduce</code> &rarr; <code>tx::write_batch</code> &rarr; <code>pcommit_batch</code></td><td>將多核心 CPU 歸約階段與具備 CRC32C 校驗之 WAL 提交清楚分離。</td></tr>
    <tr><td>輸出單一小型標量至主控台</td><td>直接呼叫 <code>io::println(val)</code></td><td>少數標量資料避免執行緒池與協程框架的額外負荷。</td></tr>
  </tbody>
</table>
</div>

<h2 id="verified-example">5. 完整三階段實作範例（C++26）</h2>
<p>下方完整程式實測驗證了三軸任意包裝順序的等價性、溢位自動回滾，並串聯三階段流程：平行格式化 &rarr; <code>parallel_reduce</code> 位元組加總校驗 &rarr; 非同步持久化定位寫入 &rarr; CRC32C 封裝之 <code>write_batch</code> WAL 提交與讀回驗證。已透過 <code>g++ -std=c++26 -O2 -I include -pthread</code> 編譯並運行通過：</p>
<script type="text/x-code" data-lang="cpp" data-title="combining_pipeline.cc">
#include <cstddef>
#include <cstdint>
#include <functional>
#include <string_view>
#include <vector>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace par = fast_io::parallel;
namespace tx = fast_io::tx;
namespace tx_ops = fast_io::operations::tx;

int main()
{
	par::work_stealing_pool pool{4};

	// 1. 任意包裝順序皆產生完全相同的輸出位元組與原子溢位保護
	alignas(16) char buf1[64]{};
	alignas(16) char buf2[64]{};
	fast_io::oregion_view reg1{buf1, sizeof(buf1)};
	fast_io::oregion_view reg2{buf2, sizeof(buf2)};

	auto n1 = io::rprint(mnp::async(mnp::parallel(pool, mnp::tx::atomic_record(reg1))),
						 0u, "[10]", "[20]", "[30]", "[40]").get();
	auto n2 = io::rprint(mnp::tx::atomic_record(mnp::parallel(pool, mnp::async(reg2))),
						 0u, "[10]", "[20]", "[30]", "[40]").get();

	// 2. 溢位時完整回滾（一個位元組都不會受汙染）
	alignas(16) char tiny_buf[8]{'#','#','#','#','#','#','#','#'};
	fast_io::oregion_view tiny_reg{tiny_buf, sizeof(tiny_buf)};
	bool overflow_caught{};
	try
	{
		(void)io::rprint(mnp::async(mnp::parallel(pool, mnp::tx::atomic_record(tiny_reg))),
						 0u, "[10]", "[20]", "[30]").get();
	}
	catch (...)
	{
		overflow_caught = true;
	}

	// 3. 三階段工作管線：
	//    階段 A：parallel_reduce 計算已格式化位元組加總
	auto byte_sum = par::parallel_reduce(
		pool, par::blocked_range<std::size_t>{0u, n1, 4u}, std::uint_least64_t{0},
		[&](std::size_t b, std::size_t e, std::uint_least64_t acc) noexcept {
			for (std::size_t i{b}; i != e; ++i)
				acc += static_cast<unsigned char>(buf1[i]);
			return acc;
		},
		std::plus<>{});

	//    階段 B：非同步且具持久化保證的定位檔案寫入
	fast_io::native_file wal{fast_io::io_temp};
	auto pend = io::pprint(mnp::async(mnp::tx::dsync(wal)), 0, std::string_view{buf1, n1}).get();

	//    階段 C：CRC32C 密封之 WAL 批次提交與驗證
	tx::write_batch wb;
	wb.put(std::string_view{"payload"}, std::string_view{buf1, n1});
	wb.put("seq", "42");
	auto wal_end = tx_ops::pcommit_batch(wb, wal, pend, tx::durability_mode::data_only);

	std::vector<std::byte> frame(static_cast<std::size_t>(wal_end - pend));
	fast_io::operations::pread_all_bytes(wal, pend, frame.data(), frame.size());
	bool crc_ok = tx_ops::verify_batch_frame(frame.data(), frame.size());

	io::println("n1=", n1, " eq=", (std::string_view{buf1, n1} == std::string_view{buf2, n2}),
				" ovf=", overflow_caught, " tiny=", std::string_view{tiny_buf, sizeof(tiny_buf)},
				" sum=", byte_sum, " pend=", pend, " wal_len=", frame.size(),
				" rec=", wb.record_count(), " crc_ok=", crc_ok);
}
</script>
<script type="text/x-code" data-lang="text" data-title="實測輸出 (g++ -std=c++26 -O2 -pthread)">
n1=16 eq=1 ovf=1 tiny=######## sum=1130 pend=16 wal_len=58 rec=2 crc_ok=1
</script>

<div class="callout note">
  <p class="callout-title">想了解底層運作原理？</p>
  <p>請閱讀開發者文件 <a href="#/composition">正交組合與靜態備援矩陣</a>，瞭解 <code>fast_io</code> 如何將多層巢狀包裝器正規化並於各種排列下維持一致行為。</p>
</div>
`
});
