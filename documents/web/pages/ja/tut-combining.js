FIO.page('ja', 'tut-combining', {
  title: '非同期・並列・Tx の統合',
  lead: 'mnp::async、mnp::parallel(pool, ...)、mnp::tx::* をファイルやメモリ領域上に任意の順序で重ね、並列計算結果をそのまま永続 WAL コミットへ接続します。',
  badges: [
    { text: 'ユーザーガイド', kind: 'info' },
    { text: 'async × parallel × tx', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="stacking">1. 3 軸ラッパーは任意の順序で重ねられる</h2>
<p><code>fast_io</code> では実行タイミング（<code>mnp::async</code>）、マルチコアスレッドプール（<code>mnp::parallel</code>）、レコード／永続性保証（<code>mnp::tx::*</code>）が互いに独立した直交軸として設計されており、特定のラップ順を覚える必要はありません:</p>
<ul>
  <li><code>mnp::async(mnp::parallel(pool, mnp::tx::atomic_record(reg)))</code></li>
  <li><code>mnp::tx::atomic_record(mnp::parallel(pool, mnp::async(reg)))</code></li>
  <li><code>mnp::parallel(pool, mnp::async(mnp::tx::atomic_record(reg)))</code></li>
</ul>
<p>上記 3 通りの式はいずれも完全に同じ意味で実行されます。ワーカーが各項目を並列に書式化し、対象バイト列の変更前に境界を検証し、<code>.get()</code> や <code>co_await</code> で完了できる非同期タスクを返します。内側のトランザクション指定（例: <code>mnp::tx::dsync</code> と <code>mnp::tx::atomic_record</code>）同士も順不同で組み合わせ可能です。</p>

<h2 id="interactive-demo">2. インタラクティブ 3 軸パイプラインデモ</h2>
<p>下のウィジェットで <code>mnp::async</code>・<code>mnp::parallel(pool)</code>・<code>mnp::tx</code> の各トグルを切り替えたり、ラッパーのネスト順を入れ替えたり、オーバーフロー障害を注入して各段の連動を確認してください:</p>
<div class="fio-widget" data-widget="combo-anim" data-config='{"mode":"region","async":true,"parallel":true,"tx":true}'></div>

<h2 id="parameters">3. 統合呼び出しとパラメータの選び方</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 領域パイプライン: 並列書式化 + 非同期実行 + All-or-nothing オーバーフロー保護
auto bytes_out = fast_io::io::rprint(
	fast_io::mnp::async(fast_io::mnp::parallel(pool, fast_io::mnp::tx::atomic_record(reg))),
	0u, "[10]", "[20]", "[30]", "[40]").get();

// 位置指定ファイルパイプライン: 非同期 + データのみクラッシュ永続化
auto file_end = fast_io::io::pprint(
	fast_io::mnp::async(fast_io::mnp::tx::dsync(file)),
	0, std::string_view{buf, bytes_out}).get();
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ / ラッパー</th><th>型</th><th>渡す値</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>pool</code></td><td><code>fast_io::parallel::work_stealing_pool&amp;</code></td><td><code>mnp::parallel(pool, ...)</code> に渡すスレッドプールインスタンス。</td><td><code>.get()</code> または <code>co_await</code> 完了まで <code>pool</code> の生存期間を保ってください。</td></tr>
      <tr><td><code>reg</code> / <code>file</code></td><td><code>oregion_view</code>、<code>native_file</code> など</td><td><code>rprint</code> 用の領域、または <code>pprint</code> 用の位置指定可能ファイル。</td><td>同じ軸を二重にラップしないでください（例: 1 つのターゲットに <code>mnp::async</code> を 2 回重ねない）。</td></tr>
      <tr><td><code>offset</code></td><td><code>std::size_t</code> (R) / <code>intfpos_t</code> (P) またはアンカー</td><td>書き込み開始位置。<code>rprint</code> は <code>beg(&ge; 0)</code> と <code>end(&le; 0)</code> を受け付け、<code>pprint</code> はカーソル移動なしの <code>cur(n)</code> も扱えます。</td><td>領域操作での <code>cur</code> 指定はコンパイル時に拒否されます。</td></tr>
      <tr><td><code>mode</code>（<code>pcommit_batch</code> 用）</td><td><code>fast_io::tx::durability_mode</code></td><td>WAL コミットの永続化レベル（例: <code>durability_mode::data_only</code>）。</td><td><code>pcommit_batch</code> / <code>rcommit_batch</code> では省略時 <code>none</code> です。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値:</strong> スタック内に <code>mnp::async</code> が含まれているため、<code>io::rprint</code> は <code>task&lt;std::size_t&gt;</code>、<code>io::pprint</code> は <code>task&lt;intfpos_t&gt;</code> を返し、<code>.get()</code> で書き込み後オフセットを取得できます。</div>
</div>
</div>

<h2 id="recipes">4. ワークロード別おすすめ組み合わせパターン</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>用途</th><th>推奨ラッパー組み合わせ</th><th>適している理由</th></tr></thead>
  <tbody>
    <tr><td>呼び出し側をブロックせず RAM へ安全に大型レコードを並列書式化</td><td><code>mnp::async(mnp::parallel(pool, mnp::tx::atomic_record(reg)))</code></td><td>マルチコア書式化・オーバーフロー時ゼロ汚染・非同期ハンドルを同時に取得。</td></tr>
    <tr><td>ファイルの明示オフセットへ永続ログエントリを書き込み</td><td><code>mnp::async(mnp::tx::dsync(file))</code></td><td>ストリームカーソルを乱さず、非同期位置指定書き込みとデータフラッシュを融合。</td></tr>
    <tr><td>集約チェックサム計算後に WAL フレームへコミット</td><td><code>parallel_reduce</code> &rarr; <code>tx::write_batch</code> &rarr; <code>pcommit_batch</code></td><td>CPU 集約リダクションと CRC32C 保護付き WAL フレーミングを明快に分離。</td></tr>
    <tr><td>コンソールへ小さなスカラー値を数個出力</td><td>通常の <code>io::println(val)</code></td><td>小規模データではスレッドプールやコルーチンのオーバーヘッドを避けた方が高速。</td></tr>
  </tbody>
</table>
</div>

<h2 id="verified-example">5. 3 段階統合パイプライン検証済みコード（C++26）</h2>
<p>以下のプログラムはラッパー順非依存性・オーバーフローロールバック・3 段階パイプライン（並列書式化 &rarr; <code>parallel_reduce</code> バイト総和 &rarr; 非同期永続位置指定書き込み &rarr; CRC32C 保護 <code>write_batch</code> コミット＆検証）を実測確認します。<code>g++ -std=c++26 -O2 -I include -pthread</code> でコンパイル・実行済みです:</p>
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

	// 1. どのラップ順でも同一バイト列と原子オーバーフロー保護が得られる
	alignas(16) char buf1[64]{};
	alignas(16) char buf2[64]{};
	fast_io::oregion_view reg1{buf1, sizeof(buf1)};
	fast_io::oregion_view reg2{buf2, sizeof(buf2)};

	auto n1 = io::rprint(mnp::async(mnp::parallel(pool, mnp::tx::atomic_record(reg1))),
						 0u, "[10]", "[20]", "[30]", "[40]").get();
	auto n2 = io::rprint(mnp::tx::atomic_record(mnp::parallel(pool, mnp::async(reg2))),
						 0u, "[10]", "[20]", "[30]", "[40]").get();

	// 2. オーバーフロー時は全体ロールバック（1 バイトも汚れない）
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

	// 3. 3 段階パイプライン:
	//    Stage A: parallel_reduce で書式化済みバイトのチェックサムを計算
	auto byte_sum = par::parallel_reduce(
		pool, par::blocked_range<std::size_t>{0u, n1, 4u}, std::uint_least64_t{0},
		[&](std::size_t b, std::size_t e, std::uint_least64_t acc) noexcept {
			for (std::size_t i{b}; i != e; ++i)
				acc += static_cast<unsigned char>(buf1[i]);
			return acc;
		},
		std::plus<>{});

	//    Stage B: ファイルへの非同期・永続化位置指定書き込み
	fast_io::native_file wal{fast_io::io_temp};
	auto pend = io::pprint(mnp::async(mnp::tx::dsync(wal)), 0, std::string_view{buf1, n1}).get();

	//    Stage C: CRC32C シール付き WAL バッチコミット＆検証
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
<script type="text/x-code" data-lang="text" data-title="実行結果 (g++ -std=c++26 -O2 -pthread)">
n1=16 eq=1 ovf=1 tiny=######## sum=1130 pend=16 wal_len=58 rec=2 crc_ok=1
</script>

<div class="callout note">
  <p class="callout-title">内部実装を知りたい方へ</p>
  <p>開発者ドキュメントの <a href="#/composition">直交合成とフォールバック格子</a> で、<code>fast_io</code> がネストされたラッパーを正規化して全順列で同一動作を保証する仕組みを解説しています。</p>
</div>
`
});
