FIO.page('ja', 'sync-async', {
  title: '同期と非同期指示子 (mnp::async)',
  lead: 'すべての fast_io プロトコルで同期実行が必須の基準となり、mnp::async は対応する任意のエンドポイント・オペランドを因果的半順序の観測点を持つ遅延コルーチンタスクへ引き上げます。',
  badges: [
    { kind: 'info', text: '観測点 DAG' },
    { kind: 'ok', text: 'ゼロコスト同期基底' }
  ],
  html: String.raw`
<div class="callout note"><strong>アプリケーションで fast_io を使いますか？</strong>ユーザーガイドを参照：<a href="#/tut-async">非同期 I/O ガイド</a></div>
<h2 id="sync-vs-async">1. 同期ベースライン vs <code>mnp::async</code></h2>
<p><code>fast_io</code> では同期 I/O がコルーチン割り当てなしで常に有効です。エンドポイントやオペランドを <code>fast_io::mnp::async</code> でラップすると、<code>io::print</code>・<code>io::pprint</code>・<code>io::rprint</code>・<code>io::scan</code>・<code>io::transmit</code> はコンパイル時に <code>has_async_intent</code> を検出し、非同期経路へディスパッチします（<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2106">operations.h</a>）：</p>
<ul>
  <li><strong>同期呼び出し</strong>：呼び出し元スレッド上でインライン実行し、<code>void</code> / <code>intfpos_t</code> / <code>size_t</code> / <code>bool</code> / <code>transmit_result</code> を直接返します。</li>
  <li><strong>非同期呼び出し</strong>：再配置可能な <code>fast_io::async::task&lt;R&gt;</code> を返します。境界で <code>.get()</code> により完了待機するか、コルーチン内で <code>co_await</code>、あるいは <code>fast_io::async::wait_all</code> で複数投入します。</li>
</ul>

<h2 id="interactive-anim">2. インタラクティブ演習：観測点 DAG・スイムレーン・投入リング</h2>
<p>4 つの実例シナリオ（位置指定書き込み、コルーチン計算＋書き込み、並列 <code>wait_all</code> 読み取り、多段トランスコーダ <code>transmit</code>）を選び、OS リングとユーザ空間ワーカープールを切り替えて因果健全性の検証を体験できます：</p>
<div class="fio-widget" data-widget="async-anim" data-config='{"scenario":"positioned"}'></div>

<h2 id="api-reference">3. 完全 API ＆ パラメータリファレンス</h2>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <auto... Indices, typename T>
[[nodiscard]] inline constexpr auto async(T &&value);
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::manipulators</code>（別名 <code>fast_io::mnp</code>）。ソース：<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2106">operations.h</a>。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>Indices...</td><td><code>auto...</code>（<code>valid_point_selector</code>）</td><td>任意のコンパイル時数値インデックスまたはプロバイダ固有列挙タグ。await 可能な開始ハンドルを公開する観測点を指定。</td><td>空パックはエンドポイントの全点を選択（<code>whole_endpoint</code>）。</td></tr>
      <tr><td>value</td><td><code>T&amp;&amp;</code>（<code>capturable</code>）</td><td>非同期化するエンドポイントまたはオペランド。左辺値は借用、右辺値は操作フレームへムーブされます。</td><td>すでに <code>annotated_operand</code> でラップされた対象への二重適用は不可。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong> 所有カテゴリを保持する <code>basic_async&lt;point_selection&lt;Indices...&gt;, T&gt;</code> ラッパー。</div>
  <div class="throws"><strong>例外：</strong> <code>T</code> のムーブ/借用が noexcept なら構築時は <code>noexcept</code>。I/O や範囲エラーは <code>co_await</code> または <code>.get()</code> 時に送出されます。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename... Jobs>
inline void wait_all(Jobs &&...jobs) FAST_IO_ASYNC_THROWS;

template <typename Iter>
inline void wait_all_range(Iter first, Iter last) FAST_IO_ASYNC_THROWS;
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::async</code>。ソース：<a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="3579">positioned_region.h</a>。すべてのジョブを 1 回のバッチ投入でまとめ、全完了まで待機します。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>jobs...</td><td><code>Jobs&amp;&amp;...</code></td><td>並行に完了まで駆動する 0 個以上の非同期ジョブ / <code>task</code>。</td><td>親コルーチンのスケジューラループ内でのネスト呼び出し安全。</td></tr>
      <tr><td>first, last</td><td><code>Iter</code>（連続/ランダムイテレータ）</td><td>同種非同期操作の半開区間 <code>[first, last)</code>（QD=N バッチや WAL グループコミット向け）。</td><td><code>first == last</code> なら O(1) で即復帰。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong> <code>void</code>。復帰時点で全操作の副作用が確定しています。</div>
  <div class="throws"><strong>例外：</strong> いずれかの子ジョブが失敗した場合、最初の例外が再送出されます。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename Function>
[[nodiscard]] inline auto invoke(Function &&function) FAST_IO_ASYNC_THROWS;
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::async</code>。ソース：<a class="src" data-src="include/fast_io_freestanding_impl/async/blocking.h" data-line="200">blocking.h</a>。同期コールバックを並列プールへオフロードし、await 可能な <code>task&lt;R&gt;</code> として返します。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>既定値 / 注記</th></tr></thead>
    <tbody>
      <tr><td>function</td><td><code>Function&amp;&amp;</code>（呼び出し可能）</td><td>ワーカースレッド上で非同期実行する関数またはラムダ（<code>parallel_sort</code> 等）。</td><td>キャプチャした参照は返却タスク完了まで生存している必要があります。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong> <code>fast_io::async::task&lt;std::invoke_result_t&lt;Function&amp;&gt;&gt;</code>。</div>
  <div class="throws"><strong>例外：</strong> <code>function()</code> が送出した例外は <code>co_await</code> / <code>.get()</code> 時に伝播します。</div>
</div>
</div>

<h2 id="point-states">4. 観測点半順序 (<span class="math">P, &lt;</span>) と <code>point_state</code> 一覧</h2>
<p>各非同期操作は同期・非同期セグメントを交互に実行します：<em>Sync Issue &rarr; start(p<sub>1</sub>) &rarr; Async Segment 1 &rarr; resume &rarr; Sync Bridge &rarr; start(p<sub>2</sub>) &rarr; … &rarr; Terminal Join</em>（<a class="src" data-src="include/fast_io_core_impl/concepts/async.h" data-line="5">async.h</a>）：</p>
<table>
  <thead><tr><th><code>fast_io::async::point_state</code></th><th>意味</th></tr></thead>
  <tbody>
    <tr><td><code>unreached</code></td><td>操作 DAG 上に存在するが、まだ発行地点に到達していない。</td></tr>
    <tr><td><code>submitted</code></td><td>投入リングまたはプールキューに登録され、処理待ち。</td></tr>
    <tr><td><code>started</code></td><td>観測点に到達して開始済み（全先行点が完了またはスキップ済み）。</td></tr>
    <tr><td><code>pending</code></td><td>非同期セグメントが進行中であり、完了待ちで中断中。</td></tr>
    <tr><td><code>complete</code></td><td>該当セグメントが正常終了し、後続の依存点が開始可能。</td></tr>
    <tr><td><code>unused</code></td><td>静的または動的にスキップされた観測点（因果律では充足扱い）。</td></tr>
    <tr><td><code>failed</code></td><td>エラー発生により中断。後続点は未到達のまま呼び出し元へ例外伝播。</td></tr>
    <tr><td><code>unavailable</code></td><td>使用中のデバイスまたはバックエンドがサポートしない任意点。</td></tr>
  </tbody>
</table>

<h2 id="examples">5. 検証済み実例コード</h2>
<script type="text/x-code" data-lang="cpp" data-title="examples/0044.async/positioned_file.cc">
#include <fast_io.h>
#include <fast_io_device.h>
#include <string_view>

int main()
{
    namespace io = fast_io::io;
    using fast_io::mnp::async;

    fast_io::native_file file{fast_io::io_temp};
    io::pprint(async(file), 0, "left", "right").get();

    char first[4], second[5];
    fast_io::async::wait_all(
        fast_io::operations::pread_all(async(file), 0, first, sizeof first),
        fast_io::operations::pread_all(async(file), 4, second, sizeof second));
    return std::string_view(first, sizeof first) != "left" ||
           std::string_view(second, sizeof second) != "right";
}
</script>

<script type="text/x-code" data-lang="cpp" data-title="examples/0044.async/sort_and_write.cc">
#include <fast_io.h>
#include <fast_io_device.h>
#include <array>
#include <cstdint>
#include <string_view>

namespace ax = fast_io::async;
namespace par = fast_io::parallel;
namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

ax::task<void> sort_and_write(par::work_stealing_pool &pool, fast_io::native_file &out,
                              std::array<std::uint_least32_t, 65536> &values)
{
    auto largest{co_await ax::invoke([&] {
        par::parallel_sort(pool, values.begin(), values.end());
        return values.back();
    })};
    co_await io::pprint(mnp::async(out), 0, largest);
}

int main()
{
    par::work_stealing_pool pool{4};
    fast_io::native_file file{fast_io::io_temp};
    std::array<std::uint_least32_t, 65536> values;
    for (std::size_t i{}; i != values.size(); ++i)
        values[i] = static_cast<std::uint_least32_t>(values.size() - i);
    sort_and_write(pool, file, values).get();
    char text[5];
    fast_io::operations::pread_all(file, 0, text, sizeof text);
    return std::string_view(text, sizeof text) != "65536" || values.front() != 1;
}
</script>
`
});
