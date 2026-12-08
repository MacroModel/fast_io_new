FIO.page('zh-TW', 'tut-transactions', {
  title: '交易性 I/O 與持久化',
  lead: '杜絕寫到一半毀損的紀錄，強制執行硬體防撕裂寫入與當機持久化屏障，自動回滾緩衝區寫入，並提交具備 CRC32C 驗證的 WAL 交易批次。',
  badges: [
    { text: '使用者指南', kind: 'info' },
    { text: 'mnp::tx::*', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="four-guarantees">1. 可按需求選擇的四層保護等級</h2>
<p><code>fast_io</code> 將交易端點包裝器集中於 <code>fast_io::mnp::tx::*</code>，並將明確提交與持久化輔助函式放於 <code>fast_io::tx::*</code> 與 <code>fast_io::operations::tx::*</code>。你只需依工作負載選擇需要的保護級別：</p>
<ol>
  <li><strong>邏輯紀錄「全有或全無」（<code>mnp::tx::atomic_record</code>）：</strong> 在修改目標緩衝區或記憶體區域中的任何位元組<strong>之前</strong>，就先拒絕溢位寫入或失敗的格式化輸出。</li>
  <li><strong>不可分割的實體防撕裂寫入（<code>mnp::tx::torn_safe</code> / <code>atomic_*write_all_bytes</code>）：</strong> 透過單次不可分割的硬體／核心寫入（例如 Linux <code>RWF_ATOMIC</code>）或自然對齊的 2 的冪次記憶體寫入完成更新；若裝置無法保證不撕裂則明確失敗，絕不靜默拆寫。</li>
  <li><strong>當機持久化屏障（<code>mnp::tx::dsync</code> / <code>fsync</code> / <code>fullfsync</code> / <code>persist</code>）：</strong> 清空檔案資料、檔案中繼資料、實體磁碟寫入快取或持久性記憶體（PMEM）CPU 快取線。</li>
  <li><strong>WAL 日誌批次（<code>tx::write_batch</code>）：</strong> 建構附帶 Castagnoli CRC32C 校驗碼的文字或二進位批次紀錄，支援 <code>savepoint()</code> / <code>rollback_to()</code>，並透過 <code>pcommit_batch</code> 或 <code>rcommit_batch</code> 安全提交。</li>
</ol>

<h2 id="interactive-demo">2. 互動式原子紀錄與持久化流程示範</h2>
<p>在下方示範元件中針對 <code>mnp::tx::atomic_record(reg)</code> 觸發一次溢位寫入，親眼確認失敗時目標記憶體一個位元組都不會被玷汙，接著切換分頁檢視持久化層級與 WAL CRC32C 訊框格式：</p>
<div class="fio-widget" data-widget="tx-anim" data-config='{"tab":"atomic_record"}'></div>

<h2 id="indicators-and-guards">3. 紀錄保護、回滾守衛與持久化屏障</h2>

<h3 id="api-tx-wrappers">3.1 端點包裝器（<code>mnp::tx::*</code>）與 <code>tx::rollback_guard</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
namespace mnp = fast_io::mnp;
namespace tx = fast_io::tx;
namespace tx_ops = fast_io::operations::tx;

// 1. 記憶體區域或串流上的全有或全無紀錄：
auto n = fast_io::io::rprint(mnp::tx::atomic_record(reg), 0u, "TX=", 2026);

// 2. 檔案或持久記憶體區域上的持久化包裝器：
auto p1 = fast_io::io::pprint(mnp::tx::dsync(file), mnp::beg(0), "REC1\n");
auto p2 = fast_io::io::pprint(mnp::tx::fsync(file), mnp::end(0), "REC2\n");
auto p3 = fast_io::io::pprint(mnp::tx::fullfsync(file), 0, "FULL");
auto p4 = fast_io::io::rprint(mnp::tx::persist(pmem_reg), 0u, "PMEM");
auto p5 = fast_io::io::pprint(mnp::tx::torn_safe(file), 0, blk4096);

// 3. RAII 回滾守衛與手動檢查點／回滾：
{
	tx::rollback_guard guard{obuf_vw};
	fast_io::io::print(obuf_vw, "HDR=", 1);
	guard.commit(); // 若未呼叫 commit() 或中途擲出例外，解構時自動將游標回滾
}
auto cp = tx_ops::checkpoint(obuf_vw);
tx_ops::rollback(obuf_vw, cp);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數 / 包裝器</th><th>型別</th><th>傳入規則</th><th>行為與說明</th></tr></thead>
    <tbody>
      <tr><td><code>ep</code></td><td>檔案、區域、緩衝檢視或已包裝端點</td><td>受 <code>atomic_record</code>、<code>torn_safe</code>、<code>dsync</code>、<code>fsync</code>、<code>fullfsync</code>、<code>persist</code> 或 <code>durable&lt;Mode&gt;</code> 包裝的目標端點。</td><td>可依任意順序層層堆疊多個 <code>mnp::tx::*</code> 包裝器，較強的持久化等級會自動勝出。</td></tr>
      <tr><td><code>Mode</code></td><td><code>tx::durability_mode</code></td><td><code>mnp::tx::durable&lt;Mode&gt;(ep)</code> 或 <code>torn_safe&lt;Mode&gt;(ep)</code> 的樣板引數：<code>none</code>、<code>pmem_persist</code>、<code>data_only</code>、<code>full_metadata</code>、<code>full_physical</code>。</td><td><code>dsync</code> = <code>data_only</code>，<code>fsync</code> = <code>full_metadata</code>，<code>fullfsync</code> = <code>full_physical</code>，<code>persist</code> = <code>pmem_persist</code>。</td></tr>
      <tr><td><code>dev</code>（<code>rollback_guard</code> / <code>checkpoint</code> / <code>rollback</code>）</td><td>支援回滾的輸出檢視或 <code>tx::write_batch</code></td><td>傳入 <code>tx::rollback_guard{dev}</code>、<code>tx_ops::checkpoint(dev)</code> 或 <code>tx_ops::rollback(dev, cp)</code>。</td><td>適用於 <code>obuffer_view</code>、動態緩衝區與 <code>tx::write_batch</code>。請確保 <code>dev</code> 的生命週期長於 <code>guard</code>。</td></tr>
      <tr><td><code>cp</code></td><td>檢查點權杖</td><td>先前由 <code>tx_ops::checkpoint(dev)</code> 回傳的快照物件。</td><td>以 O(1) 時間將寫入指標還原回當時狀態。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong> 包裝器輔助函式回傳可與 <code>io::print</code>、<code>io::pprint</code>、<code>io::rprint</code> 及 <code>io::*transmit*</code> 配合使用的包裝端點；<code>rollback_guard::commit()</code> 與 <code>rollback()</code> 回傳 <code>void</code>。</div>
  <div class="throws"><strong>例外處理：</strong> 在有界區域上觸發 <code>atomic_record</code> 溢位會於更動任何位元組前擲出 <code>fast_io::error</code>；在不支援防撕裂寫的裝置上使用 <code>torn_safe</code> 會直接擲出例外而不會降級拆寫。</div>
</div>
</div>

<h3 id="api-tx-barriers">3.2 明確持久化屏障與防撕裂區塊原語</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
tx_ops::sync_data(file);
tx_ops::sync_all(file);
tx_ops::sync_physical(file);
tx_ops::sync_range(file, fast_io::mnp::beg(0), len, tx::durability_mode::data_only);
tx_ops::persist_region(pmem_reg, fast_io::mnp::end(-64), 64u);

tx_ops::atomic_pwrite_all_bytes(file, 0, src, len, tx::durability_mode::data_only);
tx_ops::atomic_rwrite_all_bytes(pmem_reg, 64u, blk, 64u, tx::durability_mode::pmem_persist);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>型別</th><th>傳入規則</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>dev</code> / <code>reg</code></td><td>檔案、緩衝區或區域</td><td>目標裝置或持久性記憶體區域。</td><td>兩類函式皆支援以 <code>mnp::async(dev)</code> 包裝進行非同步執行。</td></tr>
      <tr><td><code>pos</code> / <code>off, anchor</code></td><td><code>intfpos_t</code>、<code>fpos</code> 或 <code>mnp::beg</code>/<code>cur</code>/<code>end</code></td><td><code>sync_range</code> 與 <code>atomic_pwrite_all_bytes</code> 遵循定位（P）座標規則（<code>beg &ge; 0</code>、不移動串流游標的 <code>cur</code>、<code>end</code>）。<code>persist_region</code> 與 <code>atomic_rwrite_all_bytes</code> 遵循區域（R）座標規則（僅限 <code>beg &ge; 0</code>、<code>end &le; 0</code>；編譯期拒絕 <code>cur</code>，執行期正值 <code>mnp::end(+n)</code> 擲出 <code>fast_io::error (Invalid argument)</code>）。</td><td>在連續記憶體區域上，<code>atomic_rwrite_all_bytes</code> 會檢查 <code>bytes</code> 必須是非零 2 的冪次且 <code>offset</code> 為其整數倍。</td></tr>
      <tr><td><code>src, bytes</code>（或 <code>first, last</code>）</td><td><code>void const*</code>, <code>std::size_t</code></td><td>要不可分割地寫入之來源位元組區段。</td><td>會在修改任何目標位元組前進行完整邊界檢查。</td></tr>
      <tr><td><code>mode</code></td><td><code>tx::durability_mode</code></td><td>選用的寫入後置或融合持久化強度。</td><td><code>sync_range</code> 預設為 <code>data_only</code>，原子寫入函式預設為 <code>none</code>。</td></tr>
    </tbody>
  </table>
</div>
</div>

<h2 id="wal-batches">4. 建立與提交 WAL 批次（<code>tx::write_batch</code>）</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
tx::write_batch wb;
wb.put("acct:1", "100");
auto sp = wb.savepoint();
wb.put("acct:tmp", "999");
wb.erase("acct:old");
wb.rollback_to(sp);
wb.put(std::string_view{"acct:2"}, std::string_view{"250"});

auto next_p = tx_ops::pcommit_batch(wb, wal_file, 0, fast_io::seek_end, tx::durability_mode::data_only);
auto next_r = tx_ops::rcommit_batch(wb, mem_reg, fast_io::mnp::beg(0));
bool valid = tx_ops::verify_batch_frame(frame_bytes, frame_len);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>函式 / 參數</th><th>型別</th><th>傳入規則</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>wb.put(key, val)</code> / <code>put_raw</code></td><td>字串字面常數、成對支援 <code>.data()/size()</code> 的範圍或原生指標</td><td>附加鍵值寫入紀錄並遞增 <code>record_count()</code>。</td><td>勿將字串字面常數鍵直接混搭 <code>std::string_view</code> 值；請將雙方都寫為 <code>std::string_view</code> 或使用 <code>put_raw(kp, kl, vp, vl)</code>。</td></tr>
      <tr><td><code>wb.erase(key)</code> / <code>erase_raw</code></td><td>字面常數、範圍或指標加長度</td><td>附加一筆邏輯刪除標記紀錄。</td><td>亦可使用 <code>io::print(wb, ...)</code> 後接 <code>wb.add_record()</code> 寫入自訂格式紀錄。</td></tr>
      <tr><td><code>sp</code>（<code>savepoint()</code> / <code>rollback_to(sp)</code>）</td><td><code>tx::write_batch_savepoint</code></td><td>以 O(1) 取得目前批次位元組長度與筆數快照。</td><td><code>wb.clear()</code> 會清除整個批次並保留既有記憶體容量。</td></tr>
      <tr><td><code>pcommit_batch</code> / <code>pcommit_batches</code></td><td><code>wb</code>（或區間）、<code>out_p</code>、P 座標、<code>mode</code>、<code>require_torn_safe</code></td><td>封裝 12 位元組 Castagnoli CRC32C 訊框檔頭並於指定定位位置 <code>pos</code> 或 <code>(off, anchor)</code> 寫入裝置。</td><td>支援 <code>mnp::beg</code>/<code>cur</code>/<code>end</code> 與 <code>seek_beg</code>/<code>seek_cur</code>/<code>seek_end</code>，回傳下一個檔案位移。</td></tr>
      <tr><td><code>rcommit_batch</code> / <code>rcommit_batches</code></td><td><code>wb</code>（或區間）、<code>out_r</code>、R 座標、<code>mode</code>、<code>require_torn_safe</code></td><td>封裝訊框並寫入有界記憶體區域，僅允許 <code>beg &ge; 0</code> 與 <code>end &le; 0</code>（於改動前先拒絕 <code>cur</code> 與溢位）。</td><td>回傳下一個區域位移（<code>std::size_t</code>）。</td></tr>
      <tr><td><code>verify_batch_frame(first, len)</code></td><td><code>std::byte const*</code>, <code>std::size_t</code></td><td>檢查訊框長度及涵蓋檔頭筆數與酬載的 Masked CRC32C 校驗碼。</td><td>完整有效回傳 <code>true</code>，發生截斷或任何位元翻轉即回傳 <code>false</code>。</td></tr>
    </tbody>
  </table>
</div>
</div>

<h2 id="verified-example">5. 完整可編譯範例（C++26）</h2>
<p>透過 <code>g++ -std=c++26 -O2 -I include -pthread</code> 編譯並於本地執行通過：</p>
<script type="text/x-code" data-lang="cpp" data-title="transactions_guide_demo.cc">
#include <cstddef>
#include <cstring>
#include <string_view>
#include <vector>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace tx = fast_io::tx;
namespace tx_ops = fast_io::operations::tx;

int main()
{
	// 1. atomic_record：區域溢位時零位元組遭修改
	char arena[16];
	std::memset(arena, '#', sizeof(arena));
	fast_io::oregion_view reg{arena, sizeof(arena)};
	bool ovf_caught{};
	try
	{
		(void)io::rprint(mnp::tx::atomic_record(reg), 0u, "0123456789ABCDEF!"); // 17B > 16B
	}
	catch (...)
	{
		ovf_caught = true;
	}
	auto const reg_end = io::rprint(mnp::tx::atomic_record(reg), 0u, "TX=", 2026);

	// 2. rollback_guard + 明確 checkpoint / rollback
	char obuf[32]{};
	fast_io::obuffer_view obv{obuf, obuf + sizeof(obuf)};
	io::print(obv, "HDR|");
	{
		tx::rollback_guard guard{obv};
		io::print(obv, "DISCARD");
	}
	auto const cp = tx_ops::checkpoint(obv);
	io::print(obv, "TEMP");
	tx_ops::rollback(obv, cp);
	{
		tx::rollback_guard guard{obv};
		io::print(obv, "OK=1");
		guard.commit();
	}

	// 3. 在對齊連續記憶體區域上執行防撕裂寫入與持久記憶體寫回
	alignas(64) std::byte pmem[128]{};
	fast_io::byte_oregion_view breg{pmem, sizeof(pmem)};
	alignas(64) std::byte blk64[64];
	std::memset(blk64, 0x5A, sizeof(blk64));
	tx_ops::atomic_rwrite_all_bytes(breg, 64u, blk64, sizeof(blk64), tx::durability_mode::pmem_persist);
	tx_ops::persist_region(breg, mnp::end(-64), 64u);

	// 4. 在檔案上使用 dsync + sync_range
	fast_io::native_file wal{fast_io::io_temp};
	auto const p1 = io::pprint(mnp::tx::dsync(wal), mnp::beg(0), "REC1\n");
	tx_ops::sync_range(wal, mnp::beg(0), static_cast<std::size_t>(p1), tx::durability_mode::data_only);

	// 5. write_batch + savepoint + pcommit_batch(end) + rcommit_batch + verify_batch_frame
	tx::write_batch wb;
	wb.put("acct:1", "100");
	auto const sp = wb.savepoint();
	wb.put("acct:tmp", "999");
	wb.erase("acct:old");
	wb.rollback_to(sp);
	wb.put("acct:2", "250");

	auto const next_p = tx_ops::pcommit_batch(wb, wal, 0, fast_io::seek_end, tx::durability_mode::data_only);

	char rwal_buf[64]{};
	fast_io::oregion_view rwal{rwal_buf, sizeof(rwal_buf)};
	auto const next_r = tx_ops::rcommit_batch(wb, rwal, -static_cast<std::ptrdiff_t>(wb.frame_size()), fast_io::seek_end);

	std::vector<std::byte> raw(wb.frame_size());
	fast_io::operations::pread_all_bytes(wal, p1, raw.data(), raw.size());
	bool ok_valid = tx_ops::verify_batch_frame(raw.data(), raw.size());
	raw[8] ^= std::byte{0x01};
	bool ok_corrupt = tx_ops::verify_batch_frame(raw.data(), raw.size());

	io::println("ovf=", ovf_caught,
				" arena=", std::string_view{arena, sizeof(arena)},
				" reg_end=", reg_end,
				" obv=", std::string_view{obv.begin(), obv.curr_ptr},
				" pmem64=0x", mnp::hex(static_cast<unsigned>(pmem[64])),
				" p1=", p1,
				" cnt=", wb.record_count(),
				" fsz=", wb.frame_size(),
				" next_p=", next_p,
				" next_r=", next_r,
				" ok=", ok_valid,
				" corrupt=", ok_corrupt);
}
</script>
<script type="text/x-code" data-lang="text" data-title="實測輸出 (g++ -std=c++26 -O2 -pthread)">
ovf=1 arena=TX=2026######### reg_end=7 obv=HDR|OK=1 pmem64=0x5a p1=5 cnt=2 fsz=48 next_p=53 next_r=64 ok=1 corrupt=0
</script>

<h2 id="pitfalls">6. 常見陷阱</h2>
<ul>
  <li><strong>在 <code>wb.put</code> 中混用字串字面常數與 <code>std::string_view</code>：</strong> 請改寫為 <code>wb.put(std::string_view{"k"}, sv)</code> 或 <code>wb.put_raw(...)</code>，避免一邊為字面常數另一邊為 <code>string_view</code>。</li>
  <li><strong>對區域傳入正數 <code>mnp::end(+n)</code>：</strong> 於執行期將正值 <code>mnp::end(+n)</code> 傳給 <code>rcommit_batch</code> 或 <code>atomic_rwrite_all_bytes</code> 會擲出 <code>fast_io::error (Invalid argument)</code>；編譯期常數則在編譯時直接拒絕。</li>
</ul>

<div class="callout note">
  <p class="callout-title">想了解底層運作原理？</p>
  <p>請見開發者文件中的 <a href="#/transactional">交易概念：防撕裂寫入、CRC32C 與持久化</a> 與 <a href="#/tx-batch">WAL 批次狀態機與回復機制</a>，深入探討 <code>RWF_ATOMIC</code> 硬體檢測、指令集快取線沖刷與 WAL 訊框配置。</p>
</div>
`
});
