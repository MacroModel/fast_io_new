FIO.page('ja', 'composition', {
  title: '非同期 × 並列 × トランザクション指示子の合成',
  lead: 'fast_io が Stream・Positioned・Region の各デバイス上で mnp::async、mnp::parallel*、mnp::tx::* を直交的に合成し、単一の正規実行プランへ正規化する仕組みを解説します。',
  badges: [
    { kind: 'accent', text: 'async × parallel × tx' },
    { kind: 'info', text: '正規化ディスパッチ' },
    { kind: 'ok', text: '直交・無競合合成' }
  ],
  html: String.raw`
<div class="callout note"><strong>アプリケーションで fast_io を使いますか？</strong>ユーザーガイドを参照：<a href="#/tut-combining">非同期・並列・Tx の統合</a></div>
<h2 id="overview">1. SRP 端点上の 3 つの直交実行軸</h2>
<p><code>fast_io</code> では、I/O 端点（Stream・Positioned・Region）がバイト列の<em>出力先</em>を決定し、<code>fast_io::mnp</code> の各指示子が 3 つの独立した実行軸を制御します：</p>
<ul>
  <li><strong>時間軸（<code>mnp::async</code>）</strong>：ブロッキング待機を遅延実行コルーチンタスクへ引き上げ、内部観測点の因果半順序 <code>(P, &lt;)</code> を保証します（<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2106">operations.h</a>）。</li>
  <li><strong>並列軸（<code>mnp::parallel*</code>）</strong>：<code>work_stealing_pool</code> 等のスケジューラと分割粒度ポリシーを付与し、整形・リダクション・トランスコード・無カーソル並列書込みを行います（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="1958">parallel_io.h</a>）。</li>
  <li><strong>安全性・永続性軸（<code>mnp::tx::*</code>）</strong>：事前境界オーバーフロー検出（<code>atomic_record</code>）、引き裂き耐性（<code>torn_safe</code>）、フラッシュ障壁（<code>dsync</code> / <code>fsync</code> / <code>fullfsync</code> / <code>persist</code>）を <code>tx_spec</code> として統合します（<a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="232">transactional_io.h</a>）。</li>
</ul>

<h2 id="combo-region-anim">2. インタラクティブ可視化：有界 Region × 並列 × 非同期 × Atomic Record</h2>
<p><code>mnp::tx::atomic_record</code> で保護された有界 <code>oregion_view</code> に対し、ワーカーによる並列オフセット配置と <code>mnp::async</code> 待機を組み合わせた 6 段階パイプラインを動かして確認できます。スイッチ切替、ラップ順序変更、境界超過の注入を試してください：</p>
<div class="fio-widget" data-widget="combo-anim" data-config='{"mode":"region","async":true,"parallel":true,"tx":true}'></div>

<h2 id="commutativity">3. ラッパーの可換性と正規形式</h2>
<p>統合ディスパッチャは呼び出し時のネスト順に関わらず各軸の指示を抽出し、次の正規階層へ展開して処理します：</p>
<div class="callout info">
  <div class="callout-title">正規実行ラッパー階層</div>
  <code>basic_async&lt;point_selection&lt;...&gt;, basic_parallel_hint&lt;Scheduler, basic_tx_endpoint&lt;tx_spec{...}, Device&gt;&gt;&gt;</code>
</div>
<p>同一軸内の複数 <code>mnp::tx::*</code> 修飾子は構築時に <code>tx_spec::operator|</code> で即座に合成されるため、<code>dsync</code> と <code>atomic_record</code> を入れ替えても C++ 上で全く同一の型となり、<code>static_assert(std::same_as&lt;...&gt;)</code> で検証できます。一方 <code>async</code>・<code>parallel</code>・<code>tx</code> の軸を跨ぐネスト順は外側型こそ構文順を反映しますが、<code>io::rprint</code> / <code>io::pprint</code> 呼び出し時に同じ正規表現へ正規化され、同一のバイト出力と例外保証を提供します。</p>

<h2 id="combo-positioned-anim">4. インタラクティブ可視化：Positioned ファイル非同期 × 永続性</h2>
<p>マルチスレッド分割を伴わないディスクへの WAL フレーム追記やログ永続化では、Positioned（<code>P</code>）端点上で <code>mnp::async</code> と <code>mnp::tx::dsync</code> を組み合わせて使用します：</p>
<div class="fio-widget" data-widget="combo-anim" data-config='{"mode":"positioned","async":true,"parallel":false,"tx":true}'></div>

<h2 id="api-reference">5. 指示子シグネチャと全パラメータ一覧</h2>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <auto... Indices, typename T>
[[nodiscard]] inline constexpr auto mnp::async(T &&value);
</script>
<div class="api-body">
  <p>任意の端点（並列・トランザクション指示子付き含む）をコルーチン待機可能な非同期操作へ変換し、観測点 <code>Indices...</code> を公開します。ソース：<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2106">operations.h</a>。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効な値</th><th>既定値 / 補足</th></tr></thead>
    <tbody>
      <tr><td>Indices...</td><td><code>auto...</code>（非型テンプレート引数）</td><td><code>point_selection&lt;Indices...&gt;</code> として公開する観測点インデックスまたは列挙タグ。</td><td>空パックの場合は規定の全観測点を選択します。</td></tr>
      <tr><td>value</td><td><code>T&amp;&amp;</code>（<code>capturable</code>）</td><td><code>basic_parallel_hint</code> や <code>basic_tx_endpoint</code> を含む対象端点・オペランド。左辺値は参照、右辺値はムーブ保持。</td><td>同一軸への二重ラップは避けてください。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>basic_async&lt;point_selection&lt;Indices...&gt;, T&gt;</code>。</div>
  <div class="throws"><strong>例外：</strong>生成時は <code>value</code> のムーブ例外のみ。実際の I/O や境界違反エラーは <code>co_await</code> または <code>.get()</code> 時に送出されます。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <scheduler Sched, typename Ep>
[[nodiscard]] inline constexpr auto mnp::parallel(Sched &sched, Ep &&ep) noexcept;

template <scheduler Sched, typename Partitioner, typename Ep>
[[nodiscard]] inline constexpr auto mnp::parallel_affinity(
    Sched &sched, Partitioner &part, Ep &&ep, ::std::size_t chunk_size = 0u) noexcept;
</script>
<div class="api-body">
  <p>並列フォーマット、プレフィックス和オフセット計算、リダクション等に使用するスケジューラと親和性パーティショナを付与します（<a class="src" data-src="include/fast_io_core_impl/concepts/parallel_io.h" data-line="1958">parallel_io.h</a>）。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効な値</th><th>既定値 / 補足</th></tr></thead>
    <tbody>
      <tr><td>sched</td><td><code>Sched&amp;</code>（<code>fast_io::parallel::scheduler</code>）</td><td>ワーカースレッド群とスティールデックを提供する <code>work_stealing_pool</code> 等のスケジューラ。</td><td><code>mnp::async</code> と併用時は待機完了まで生存している必要があります。</td></tr>
      <tr><td>part</td><td><code>Partitioner&amp;</code>（<code>affinity_partitioner</code>）</td><td>反復ワークロード間でシャードとワーカーの対応を記憶しキャッシュ局所性を高めるキャッシュ。</td><td><code>parallel_affinity</code> のみ必須です。</td></tr>
      <tr><td>ep</td><td><code>Ep&amp;&amp;</code></td><td>基底デバイス、あるいは <code>basic_tx_endpoint</code> / <code>basic_async</code> によるラップ済み端点。</td><td>完全転送されて <code>basic_parallel_hint</code> に保持されます。</td></tr>
      <tr><td>chunk_size</td><td><code>::std::size_t</code></td><td>細かいワークスティールによるオーバーヘッドを抑える最小チャンク要素/バイト数。</td><td><code>0u</code> は適応的ワークスティール分割を有効にします。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>basic_parallel_hint&lt;Sched*, Ep&gt;</code>（またはアフィニティポリシー型）。</div>
  <div class="throws"><strong>例外：</strong>ラッパー生成は <code>noexcept</code>。ワーカー内例外は待機/合流ポイントへ伝播します。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename Ep>
[[nodiscard]] inline constexpr auto mnp::tx::atomic_record(Ep &&ep) noexcept;

template <typename Ep>
[[nodiscard]] inline constexpr auto mnp::tx::dsync(Ep &&ep) noexcept;

template <fast_io::tx::durability_mode Mode, typename Ep>
[[nodiscard]] inline constexpr auto mnp::tx::durable(Ep &&ep) noexcept;
</script>
<div class="api-body">
  <p>書き込み前容量チェック（<code>atomic_record</code>）および永続化同期バリア（<code>dsync</code>=<code>data_only</code>、<code>fsync</code>=<code>full_metadata</code>、<code>fullfsync</code>=<code>full_physical</code>、<code>persist</code>=<code>pmem_persist</code>）を付与します。ソース：<a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="344">transactional_io.h</a>。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効な値</th><th>既定値 / 補足</th></tr></thead>
    <tbody>
      <tr><td>Mode</td><td><code>fast_io::tx::durability_mode</code></td><td><code>durable&lt;Mode&gt;</code> 用列挙値：<code>none</code>, <code>data_only</code>, <code>full_metadata</code>, <code>full_physical</code>, <code>pmem_persist</code>。</td><td><code>dsync</code> は <code>data_only</code> を固定指定します。</td></tr>
      <tr><td>ep</td><td><code>Ep&amp;&amp;</code></td><td>端点またはラップ済み端点。既に <code>basic_tx_endpoint</code> なら <code>tx_spec::operator|</code> でフラグ統合。</td><td>全 <code>mnp::tx::*</code> は型レベルで可換です。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>basic_tx_endpoint&lt;Spec, UnwrappedEp&gt;</code>。</div>
  <div class="throws"><strong>例外：</strong>構築は <code>noexcept</code>。<code>atomic_record</code> による領域超過は 1 バイトも書き込む前に送出されます。</div>
</div>
</div>

<h2 id="decision-matrix">6. 組み合わせ・順序選択の指針表</h2>
<table>
  <thead><tr><th>ワークロード</th><th>SRP モデル</th><th>推奨構成</th><th>理由</th></tr></thead>
  <tbody>
    <tr><td>共有 RAM / mmap 領域への並列フォーマット + 全無保証書込み</td><td>Region（<code>R</code>）</td><td><code>mnp::async(mnp::parallel(pool, mnp::tx::atomic_record(reg)))</code></td><td>カーソル競合なしでプレフィックス和並列書込みし、溢れ時は 0 バイト破壊で中断できます。</td></tr>
    <tr><td>WAL フレーム追記やデータ永続ログの安全フラッシュ</td><td>Positioned（<code>P</code>）</td><td><code>tx_ops::pcommit_batch(wb, pf, off, durability_mode::data_only)</code> または <code>mnp::async(mnp::tx::dsync(pf))</code></td><td>明示オフセット、CRC32C マスク付きヘッダ、メタデータ同期を省いたデータ永続化が可能です。</td></tr>
    <tr><td>複数ミドルウェア層を経由する汎用コード</td><td>任意の <code>P</code> / <code>R</code></td><td><code>async</code> / <code>parallel</code> / <code>tx</code> の任意順ラップ</td><td>実行時に統一形式へ正規化されるため、呼出元の文脈に合った順序を選べます。</td></tr>
    <tr><td>小規模な順次スカラー出力</td><td>Stream（<code>S</code>）</td><td>素の <code>io::print(obf, val)</code></td><td>コルーチンフレームやスレッドプール投入のオーバーヘッドを完全に省けます。</td></tr>
  </tbody>
</table>

<h2 id="verified-combo">7. 検証済み 3 軸合成プログラム（Region + Parallel + Async + WAL）</h2>
<p>次の単体 C++26 プログラムを HEAD <code>8eb2fcdc</code> 上でコンパイル・実行し、（1）<code>mnp::tx::*</code> の <code>static_assert(std::same_as&lt;...&gt;)</code> 型不変性、（2）3 通りのラッパー順での <code>io::rprint</code> 出力一致と 0 バイト汚染ロールバック、（3）<code>par::parallel_reduce</code>・非同期 <code>mnp::tx::dsync</code> 書込み・CRC32C WAL バッチ検証がすべてパスすることを確認しました。</p>
<script type="text/x-code" data-lang="cpp" data-title="検証済み 3 軸合成 + WAL コミット例 (C++26)">
#include <concepts>
#include <cstddef>
#include <functional>
#include <string_view>
#include <type_traits>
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
    alignas(16) char reg_buf[64]{};
    fast_io::oregion_view reg{reg_buf, sizeof(reg_buf)};

    // 同一軸の mnp::tx::* は構築時に同一の tx_spec 型へ畳み込まれる
    auto t1 = mnp::tx::dsync(mnp::tx::atomic_record(reg));
    auto t2 = mnp::tx::atomic_record(mnp::tx::dsync(reg));
    static_assert(std::same_as<decltype(t1), decltype(t2)>, "tx_spec collapses identically");

    // 軸を跨ぐ順序差もディスパッチ後に同等のバイト出力へ正規化される
    auto o1 = io::rprint(mnp::async(mnp::parallel(pool, mnp::tx::atomic_record(reg))), 0u, "[10]", "[20]", "[30]", "[40]").get();

    alignas(16) char buf2[64]{};
    fast_io::oregion_view reg2{buf2, sizeof(buf2)};
    auto o2 = io::rprint(mnp::tx::atomic_record(mnp::parallel(pool, mnp::async(reg2))), 0u, "[10]", "[20]", "[30]", "[40]").get();

    alignas(16) char buf3[64]{};
    fast_io::oregion_view reg3{buf3, sizeof(buf3)};
    auto o3 = io::rprint(mnp::parallel(pool, mnp::async(mnp::tx::atomic_record(reg3))), 0u, "[10]", "[20]", "[30]", "[40]").get();

    io::println("same_tx_type=", std::same_as<decltype(t1), decltype(t2)>);
    io::println("o1=", std::string_view(reg_buf, o1), " bytes=", o1);
    io::println("o2=", std::string_view(buf2, o2), " bytes=", o2);
    io::println("o3=", std::string_view(buf3, o3), " bytes=", o3);

    // 境界超過時の atomic_record ロールバック確認
    bool overflow_caught = false;
    alignas(16) char small_buf[8]{'#','#','#','#','#','#','#','#'};
    fast_io::oregion_view small_reg{small_buf, sizeof(small_buf)};
    try
    {
        io::rprint(mnp::async(mnp::parallel(pool, mnp::tx::atomic_record(small_reg))), 0u, "[10]", "[20]", "[30]").get();
    }
    catch (...) { overflow_caught = true; }
    io::println("overflow_caught=", overflow_caught, " untouched=", std::string_view(small_buf, sizeof(small_buf)));

    // parallel_reduce + 非同期 dsync pprint + CRC32C WAL write_batch 検証
    std::uint_least64_t sum = par::parallel_reduce(
        pool, par::blocked_range<std::size_t>{std::size_t{}, o1}, std::uint_least64_t{0},
        [&](std::size_t b, std::size_t e, std::uint_least64_t init) {
            for (std::size_t i = b; i != e; ++i) init += static_cast<unsigned char>(reg_buf[i]);
            return init;
        },
        std::plus<>{});

    fast_io::native_file pf{fast_io::io_temp};
    auto pend = io::pprint(mnp::async(mnp::tx::dsync(pf)), 0, std::string_view(reg_buf, o1)).get();

    tx::write_batch wb;
    wb.put(std::string_view{"r1"}, std::string_view{reg_buf, o1});
    wb.put("seq", "42");
    wb.seal();
    auto wal_end = tx_ops::pcommit_batch(wb, pf, pend, tx::durability_mode::data_only);

    std::byte frame_buf[256]{};
    auto const wal_len = static_cast<std::size_t>(wal_end - pend);
    fast_io::operations::pread_all(pf, pend, frame_buf, wal_len);
    bool const crc_ok = tx_ops::verify_batch_frame(frame_buf, wal_len);

    io::println("pend=", pend, " wal_len=", wal_len, " rec=", wb.record_count(), " crc_ok=", crc_ok, " byte_sum=", sum);
    return crc_ok ? 0 : 1;
}
</script>
<script type="text/x-code" data-lang="sh" data-title="実測標準出力 (g++ 15.2 -std=c++26 -O2)">
same_tx_type=1
o1=[10][20][30][40] bytes=16
o2=[10][20][30][40] bytes=16
o3=[10][20][30][40] bytes=16
overflow_caught=1 untouched=########
pend=16 wal_len=53 rec=2 crc_ok=1 byte_sum=1130
</script>
`
});
