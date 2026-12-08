FIO.page('ja', 'tut-transactions', {
  title: 'トランザクション I/O と永続化',
  lead: '書きかけレコードの混入を防ぎ、ハードウェアレベルの引き裂き防止書き込みとクラッシュ永続化バリアを適用し、ロールバック保護および CRC32C 検証付き WAL バッチコミットを実現します。',
  badges: [
    { text: 'ユーザーガイド', kind: 'info' },
    { text: 'mnp::tx::*', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="four-guarantees">1. 選択して有効化できる 4 つの保護レベル</h2>
<p><code>fast_io</code> ではトランザクション用ラッパーを <code>fast_io::mnp::tx::*</code> に、低レベルのバリアや WAL バッチコミット操作を <code>fast_io::tx::*</code> および <code>fast_io::operations::tx::*</code> にまとめています。用途に応じて必要な保証だけを有効化できます:</p>
<ol>
  <li><strong>論理レコードの All-or-nothing 保証（<code>mnp::tx::atomic_record</code>）:</strong> 出力バッファや領域のバイト列を1つも書き換える<strong>前</strong>にサイズ超過やフォーマット失敗を検出し、途中書き込みを完全に防ぎます。</li>
  <li><strong>引き裂き防止物理書き込み（<code>mnp::tx::torn_safe</code> / <code>atomic_*write_all_bytes</code>）:</strong> Linux の <code>RWF_ATOMIC</code> のような不可分カーネル／ハードウェア書き込み、あるいは自然アライメントされた 2 のべき乗メモリ書き込みを実行し、不可能なデバイスでは暗黙分割せずエラーで停止します。</li>
  <li><strong>クラッシュ耐性永続化（<code>mnp::tx::dsync</code> / <code>fsync</code> / <code>fullfsync</code> / <code>persist</code>）:</strong> ファイルデータ、メタデータ、ディスク物理キャッシュ、または永続メモリ（PMEM）の CPU キャッシュラインを確実にフラッシュします。</li>
  <li><strong>WAL バッチ（<code>tx::write_batch</code>）:</strong> <code>savepoint()</code> / <code>rollback_to()</code> を備えた Castagnoli CRC32C チェックサム付きバッチを構築し、<code>pcommit_batch</code> や <code>rcommit_batch</code> でコミットします。</li>
</ol>

<h2 id="interactive-demo">2. インタラクティブ原子レコード・永続化デモ</h2>
<p>下のウィジェットで <code>mnp::tx::atomic_record(reg)</code> の容量超過を起こしてターゲットバイトが 1 バイトも汚れない様子を確認し、タブを切り替えて永続化レベルと WAL CRC32C フレーム構造も確認できます:</p>
<div class="fio-widget" data-widget="tx-anim" data-config='{"tab":"atomic_record"}'></div>

<h2 id="indicators-and-guards">3. レコード保護・ロールバックガード・永続化バリア</h2>

<h3 id="api-tx-wrappers">3.1 エンドポイントラッパー（<code>mnp::tx::*</code>）と <code>tx::rollback_guard</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
namespace mnp = fast_io::mnp;
namespace tx = fast_io::tx;
namespace tx_ops = fast_io::operations::tx;

// 1. 領域やストリームへの All-or-nothing レコード出力:
auto n = fast_io::io::rprint(mnp::tx::atomic_record(reg), 0u, "TX=", 2026);

// 2. ファイルや永続メモリ領域への永続化ラッパー:
auto p1 = fast_io::io::pprint(mnp::tx::dsync(file), mnp::beg(0), "REC1\n");
auto p2 = fast_io::io::pprint(mnp::tx::fsync(file), mnp::end(0), "REC2\n");
auto p3 = fast_io::io::pprint(mnp::tx::fullfsync(file), 0, "FULL");
auto p4 = fast_io::io::rprint(mnp::tx::persist(pmem_reg), 0u, "PMEM");
auto p5 = fast_io::io::pprint(mnp::tx::torn_safe(file), 0, blk4096);

// 3. RAII ロールバックガードと手動チェックポイント／ロールバック:
{
	tx::rollback_guard guard{obuf_vw};
	fast_io::io::print(obuf_vw, "HDR=", 1);
	guard.commit(); // commit() を呼ばずにスコープを抜けるか例外が出るとカーソルを自動復元
}
auto cp = tx_ops::checkpoint(obuf_vw);
tx_ops::rollback(obuf_vw, cp);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ / ラッパー</th><th>型</th><th>渡す値</th><th>動作・補足</th></tr></thead>
    <tbody>
      <tr><td><code>ep</code></td><td>ファイル、領域、バッファビュー、またはラップ済みエンドポイント</td><td><code>atomic_record</code>、<code>torn_safe</code>、<code>dsync</code>、<code>fsync</code>、<code>fullfsync</code>、<code>persist</code>、<code>durable&lt;Mode&gt;</code> で包む対象。</td><td><code>mnp::tx::*</code> は任意順に重ね掛けでき、より強い永続化レベルが自動採用されます。</td></tr>
      <tr><td><code>Mode</code></td><td><code>tx::durability_mode</code></td><td><code>mnp::tx::durable&lt;Mode&gt;(ep)</code> や <code>torn_safe&lt;Mode&gt;(ep)</code> のテンプレート引数: <code>none</code>、<code>pmem_persist</code>、<code>data_only</code>、<code>full_metadata</code>、<code>full_physical</code>。</td><td><code>dsync</code> = <code>data_only</code>、<code>fsync</code> = <code>full_metadata</code>、<code>fullfsync</code> = <code>full_physical</code>、<code>persist</code> = <code>pmem_persist</code>。</td></tr>
      <tr><td><code>dev</code>（<code>rollback_guard</code> / <code>checkpoint</code> / <code>rollback</code>）</td><td>ロールバック対応出力ビューまたは <code>tx::write_batch</code></td><td><code>tx::rollback_guard{dev}</code>、<code>tx_ops::checkpoint(dev)</code>、<code>tx_ops::rollback(dev, cp)</code> に渡す対象。</td><td><code>obuffer_view</code>、動的バッファ、<code>tx::write_batch</code> に対応。<code>dev</code> は <code>guard</code> より長く生存させてください。</td></tr>
      <tr><td><code>cp</code></td><td>チェックポイントトークン</td><td>事前に <code>tx_ops::checkpoint(dev)</code> が返したスナップショット。</td><td>O(1) で書き込みカーソルを復元します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値:</strong> ラッパー関数は <code>io::print</code>、<code>io::pprint</code>、<code>io::rprint</code>、<code>io::*transmit*</code> で使えるラップ済みエンドポイントを返します。<code>rollback_guard::commit()</code> と <code>rollback()</code> は <code>void</code> です。</div>
  <div class="throws"><strong>エラー:</strong> 有限領域での <code>atomic_record</code> 溢れは1バイトも変更せず <code>fast_io::error</code> を送出します。非対応デバイスでの <code>torn_safe</code> は分割書き込みせず例外を送出します。</div>
</div>
</div>

<h3 id="api-tx-barriers">3.2 明示的永続化バリアと引き裂き防止ブロック原語</h3>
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
    <thead><tr><th>パラメータ</th><th>型</th><th>渡す値</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>dev</code> / <code>reg</code></td><td>ファイル、バッファ、または領域</td><td>対象デバイスまたは永続メモリ領域。</td><td>どちらも <code>mnp::async(dev)</code> を渡して非同期実行できます。</td></tr>
      <tr><td><code>pos</code> / <code>off, anchor</code></td><td><code>intfpos_t</code>、<code>fpos</code>、または <code>mnp::beg</code>/<code>cur</code>/<code>end</code></td><td><code>sync_range</code> と <code>atomic_pwrite_all_bytes</code> は位置指定（P）規則（<code>beg &ge; 0</code>、カーソルを動かさない <code>cur</code>、<code>end</code>）に従います。<code>persist_region</code> と <code>atomic_rwrite_all_bytes</code> は領域（R）規則（<code>beg &ge; 0</code>、<code>end &le; 0</code> のみ、<code>cur</code> 不可、動的 <code>mnp::end(+n)</code> は <code>fast_io::error (Invalid argument)</code> を送出）に従います。</td><td>連続メモリ領域上の <code>atomic_rwrite_all_bytes</code> では、<code>bytes</code> が非ゼロの 2 のべき乗かつ <code>offset</code> がその倍数であることが検証されます。</td></tr>
      <tr><td><code>src, bytes</code>（または <code>first, last</code>）</td><td><code>void const*</code>, <code>std::size_t</code></td><td>不可分に書き込む元バイト列。</td><td>書き込み前に領域境界チェックが実施されます。</td></tr>
      <tr><td><code>mode</code></td><td><code>tx::durability_mode</code></td><td>書き込み後または融合実行される永続化強度。</td><td><code>sync_range</code> のデフォルトは <code>data_only</code>、原子書き込み系は <code>none</code> です。</td></tr>
    </tbody>
  </table>
</div>
</div>

<h2 id="wal-batches">4. WAL バッチの構築とコミット（<code>tx::write_batch</code>）</h2>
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
    <thead><tr><th>関数 / パラメータ</th><th>型</th><th>渡す値</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>wb.put(key, val)</code> / <code>put_raw</code></td><td>文字列リテラル、対になる <code>.data()/size()</code> 範囲、またはポインタ</td><td>Key-Value レコードを追加して <code>record_count()</code> を増やします。</td><td>文字列リテラルのキーと <code>std::string_view</code> の値を混在させず、両方を <code>std::string_view</code> にするか <code>put_raw(kp, kl, vp, vl)</code> を使ってください。</td></tr>
      <tr><td><code>wb.erase(key)</code> / <code>erase_raw</code></td><td>リテラル、範囲、またはポインタ＋長さ</td><td>削除トゥームストーンレコードを追加します。</td><td><code>io::print(wb, ...)</code> の後に <code>wb.add_record()</code> を呼んで書式化レコードを追加することもできます。</td></tr>
      <tr><td><code>sp</code>（<code>savepoint()</code> / <code>rollback_to(sp)</code>）</td><td><code>tx::write_batch_savepoint</code></td><td>現在のバッチバイト長とレコード数の O(1) スナップショット。</td><td><code>wb.clear()</code> で確保済みメモリを保持したままバッチ全体を初期化できます。</td></tr>
      <tr><td><code>pcommit_batch</code> / <code>pcommit_batches</code></td><td><code>wb</code>（または区間）、<code>out_p</code>、P 座標、<code>mode</code>、<code>torn_safe_flag</code></td><td>12 バイトの Castagnoli CRC32C ヘッダでフレーミングし、位置指定デバイス（<code>pos</code> または <code>(off, anchor)</code>）へ書き込みます。</td><td><code>mnp::beg</code>/<code>cur</code>/<code>end</code> と <code>seek_beg</code>/<code>seek_cur</code>/<code>seek_end</code> に対応し、次のファイルオフセットを返します。</td></tr>
      <tr><td><code>rcommit_batch</code> / <code>rcommit_batches</code></td><td><code>wb</code>（または区間）、<code>out_r</code>、R 座標、<code>mode</code>、<code>torn_safe_flag</code></td><td>フレーミングして有限領域（<code>beg &ge; 0</code> または <code>end &le; 0</code>。<code>cur</code> と溢れは書き込み前に拒否）へ書き込みます。</td><td>次の領域オフセット（<code>std::size_t</code>）を返します。</td></tr>
      <tr><td><code>verify_batch_frame(first, len)</code></td><td><code>std::byte const*</code>, <code>std::size_t</code></td><td>フレーム長と、ヘッダ件数およびペイロード全体にかかる Masked CRC32C を検査します。</td><td>正常なら <code>true</code>、切り詰めや 1 ビット反転があれば <code>false</code> を返します。</td></tr>
    </tbody>
  </table>
</div>
</div>

<h2 id="verified-example">5. コンパイル検証済み完全コード（C++26）</h2>
<p><code>g++ -std=c++26 -O2 -I include -pthread</code> でコンパイル・実行検証済みです:</p>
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
	// 1. atomic_record: 領域オーバーフロー時に1バイトも変更されない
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

	// 2. rollback_guard + 明示的 checkpoint / rollback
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

	// 3. アライメント済み連続メモリ領域に対する引き裂き防止書き込みと PMEM 永続化
	alignas(64) std::byte pmem[128]{};
	fast_io::byte_oregion_view breg{pmem, sizeof(pmem)};
	alignas(64) std::byte blk64[64];
	std::memset(blk64, 0x5A, sizeof(blk64));
	tx_ops::atomic_rwrite_all_bytes(breg, 64u, blk64, sizeof(blk64), tx::durability_mode::pmem_persist);
	tx_ops::persist_region(breg, mnp::end(-64), 64u);

	// 4. ファイル上での dsync + sync_range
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
<script type="text/x-code" data-lang="text" data-title="実行結果 (g++ -std=c++26 -O2 -pthread)">
ovf=1 arena=TX=2026######### reg_end=7 obv=HDR|OK=1 pmem64=0x5a p1=5 cnt=2 fsz=48 next_p=53 next_r=64 ok=1 corrupt=0
</script>

<h2 id="pitfalls">6. よくある落とし穴</h2>
<ul>
  <li><strong><code>wb.put</code> で文字列リテラルと <code>std::string_view</code> を混在させる:</strong> リテラルと <code>string_view</code> を混ぜる代わりに <code>wb.put(std::string_view{"k"}, sv)</code> または <code>wb.put_raw(...)</code> を使ってください。</li>
  <li><strong>領域への正の <code>mnp::end(+n)</code> 指定:</strong> <code>rcommit_batch</code> や <code>atomic_rwrite_all_bytes</code> に実行時の正の <code>mnp::end(+n)</code> を渡すと <code>fast_io::error (Invalid argument)</code> を送出し、コンパイル時定数ならコンパイル時点で拒否されます。</li>
</ul>

<div class="callout note">
  <p class="callout-title">内部実装を知りたい方へ</p>
  <p>開発者ドキュメントの <a href="#/transactional">トランザクション設計: 引き裂き防止・CRC32C・永続化</a> と <a href="#/tx-batch">WAL バッチ状態機械とリカバリ</a> で、<code>RWF_ATOMIC</code> 検出・キャッシュラインフラッシュ・WAL フレーム構造を詳しく解説しています。</p>
</div>
`
});
