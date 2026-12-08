FIO.page('ja', 'concept-tree', {
  title: 'コンセプトツリーと述語',
  lead: 'fast_io の値ドメイン (V) とデバイスドメイン (D = S, P, R) におけるコンセプト洗練階層および C++26 コンパイラ実測マトリクスの対話型エクスプローラ。',
  badges: [
    { kind: 'info', text: 'C++20 コンセプト束' },
    { kind: 'ok', text: '36×36 検証済みプローブ行列' }
  ],
  html: String.raw`
<div class="callout note"><strong>普段のアプリで <code>io::print</code> や <code>io::scan</code> を使いたいだけですか？</strong>このコンセプト束を先に学ぶ必要はありません。ユーザーガイド（<a href="#/quickstart">クイックスタート</a>・<a href="#/tut-output">基本出力</a>・<a href="#/tut-files">ファイル入出力</a>）へお進みください。本ページはライブラリ開発者・拡張作成者向けの型分類リファレンスです。</div>

<p><strong>なぜ同じ <code>fast_io::io::println(dev, 42)</code> を書いても、出力先によってまったく別のゼロオーバーヘッド経路が選ばれるのか？</strong>まず 2 行の通常コードを見てみましょう：</p>
<script type="text/x-code" data-lang="cpp">
fast_io::obuf_file buffered("a.txt");
fast_io::native_file raw("b.txt");
fast_io::io::println(buffered, 42); // put-area 直書き：システムコール 0 回
fast_io::io::println(raw, 42);      // バッファ無し：スタックで整形後に write 1 回
</script>
<p><code>fast_io</code> は継承や仮想関数ではなく、C++20 コンセプト（<code>buffered_stream_output_device</code> や <code>reserve_printable</code> など）によってコンパイル時に性質を分類し、最速経路のみを実体化します。</p>

<h2 id="architecture-spec">1. <code>fast_io_concept.h</code>（§1–§9）の構造</h2>
<p>仮想関数ベースの標準ストリーム継承階層（<code>std::ios_base</code> &rarr; <code>std::basic_istream</code>）と異なり、<code>fast_io</code> は <a class="src" data-src="include/fast_io_concept.h" data-line="1">fast_io_concept.h</a>（§1–§9）において I/O を直交する 2 ドメイン――値ドメイン（<code>V</code>）とデバイスドメイン（<code>D</code>）――へ分解し、CPO によって静的に結合します。</p>

<h3 id="v-vs-d">1.1 値ドメイン（<code>V</code>）vs デバイスドメイン（<code>D</code>）</h3>
<ul>
  <li><strong>値ドメイン（<code>V</code>）</strong>：スカラー、文字列、マニピュレータ、カスタム型の直列化（<code>reserve_printable</code>, <code>dynamic_reserve_printable</code>, <code>precise_reserve_printable</code>, <code>scatter_printable</code>, <code>context_printable</code>, <code>printable</code>）、走査（<code>contiguous_scannable</code>, <code>context_scannable</code>, <code>terminal_scannable</code>）、文字列類似目標（<code>strlike</code>）を規定します。</li>
  <li><strong>デバイスドメイン（<code>D</code>）</strong>：ハンドル／オブザーバ意味論（<code>stream_output_device</code>, <code>positioned_output_device</code>, <code>region_output_device</code>）、put-area 公開（<code>buffered_stream_output_device</code>, <code>has_obuffer_basic_operations</code>）、ミューテックス（<code>has_output_or_io_stream_mutex_ref_define</code>）、および直交実行拡張（<code>async</code>, <code>parallel</code>, <code>tx</code>）を分類します。</li>
</ul>

<h3 id="spr-families">1.2 アクセス意味論：Stream（<code>S</code>）・Positioned（<code>P</code>）・Region（<code>R</code>）</h3>
<p><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="160">region_io.h:160–720</a> により、デバイスコンセプトは以下の 3 家族へ厳密に分割されます：</p>
<table>
  <thead><tr><th>ハブ</th><th>アクセスモデル</th><th>カーソル意味論</th><th>代表コンセプト</th><th>実測型例</th></tr></thead>
  <tbody>
    <tr><td><code>hub:S</code></td><td>Stream（<code>S</code>）</td><td>状態付き逐次ストリーム / put-area <code>[curr, end)</code></td><td><code>io::stream_input_device</code>, <code>io::stream_output_device</code>, <code>io::buffered_stream_output_device</code></td><td><code>native_file</code>, <code>obuf_file</code>, <code>c_file_unlocked</code>, <code>obuffer_view</code></td></tr>
    <tr><td><code>hub:P</code></td><td>Positioned（<code>P</code>）</td><td>呼び出し毎にバイトオフセット指定（<code>pread</code>/<code>pwrite</code>）</td><td><code>io::positioned_input_device</code>, <code>io::positioned_output_device</code>, <code>io::vectored_positioned_output_device</code></td><td><code>native_file</code>, <code>posix_file</code>, <code>c_file</code>, <code>c_file_unlocked</code></td></tr>
    <tr><td><code>hub:R</code></td><td>Region（<code>R</code>）</td><td>状態を持たない有界領域；呼び出し側が要素オフセットを渡す</td><td><code>io::region_size_measurable</code>, <code>io::contiguous_output_region</code>, <code>io::sliceable_output_region</code></td><td><code>oregion_view</code>, <code>iregion_view</code>, <code>ioregion_view</code></td></tr>
  </tbody>
</table>

<h2 id="value-concepts">2. 値の直列化・解析述語</h2>
<p><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="511">operation.h</a> の値コンセプトはコストモデルを表しており、ディスパッチャは常に最も強いバッファ保証を持つプロトコルを優先します。<code>double</code> や文字列リテラル <code>"hello"</code> はまず <code>alias_printable</code> を満たし、<code>io_print_alias</code> 変換後に <code>reserve_printable</code> となります。</p>

<h3 id="api-reserve-printable"><code>reserve_printable</code> &amp; <code>dynamic_reserve_printable</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename char_type, typename T>
concept reserve_printable = std::integral<char_type> && requires(T t, char_type *ptr) {
    { print_reserve_size(io_reserve_type<char_type, std::remove_cvref_t<T>>) } -> std::same_as<std::size_t>;
    typename std::integral_constant<std::size_t, print_reserve_size(io_reserve_type<char_type, std::remove_cvref_t<T>>)>;
    { print_reserve_define(io_reserve_type<char_type, std::remove_cvref_t<T>>, ptr, t) } -> std::same_as<char_type *>;
};
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io</code>。ソース：<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="511">operation.h:511</a>（<code>reserve_printable</code>）・<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="552">L552</a>（<code>dynamic_reserve_printable</code>）。</p>
  <table class="params">
    <thead><tr><th>引数 / CPO</th><th>シグネチャ / 制約</th><th>契約</th><th>実測例</th></tr></thead>
    <tbody>
      <tr><td>char_type</td><td><code>std::integral&lt;char_type&gt;</code></td><td>出力文字単位（<code>char</code>, <code>char8_t</code>, <code>wchar_t</code>, <code>char16_t</code>, <code>char32_t</code>）。</td><td>標準出力では <code>char</code>。</td></tr>
      <tr><td>T</td><td>値 / マニピュレータ</td><td>上限が非ゼロかつ <code>PTRDIFF_MAX</code> 未満であること。<code>reserve_printable</code> は定数式、<code>dynamic_reserve_printable</code> は実行時値依存上限を許可。</td><td><code>int</code> (11B), <code>mnp::hex</code> (9B), <code>fast_io::string</code> (動的)。</td></tr>
      <tr><td>print_reserve_define</td><td><code>(tag, char_type* iter, T) -&gt; char_type*</code></td><td><code>iter</code> から予約上限内で整形出力し、終端ポインタを返します。</td><td><code>obuf_file</code> への直接インプレース書込を可能にします。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>判定結果：</strong><code>integral_constant</code> による定数式証明と終端ポインタ規約を満たす場合に <code>true</code>。</div>
  <div class="throws"><strong>制約挙動：</strong>非定数式やサイズ 0 はハードエラーにならず安全に <code>false</code> へフォールバックします。</div>
</div>
</div>

<h3 id="api-scatter-printable"><code>scatter_printable</code> &amp; <code>precise_reserve_printable</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename char_type, typename T>
concept scatter_printable = scatter_printable_for<char_type, T &&>;

template <typename char_type, typename T>
concept precise_reserve_printable =
    std::integral<char_type> && (reserve_printable<char_type, T> || dynamic_reserve_printable<char_type, T>) &&
    requires(T t, char_type *ptr, std::size_t n) {
        { print_reserve_precise_size(io_reserve_type<char_type, std::remove_cvref_t<T>>, t) } -> std::same_as<std::size_t>;
        print_reserve_precise_define(io_reserve_type<char_type, std::remove_cvref_t<T>>, ptr, n, t);
    };
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io</code>。ソース：<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="2278">operation.h:2278</a>（<code>scatter_printable</code>）・<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="1597">L1597</a>（<code>precise_reserve_printable</code>）。</p>
  <table class="params">
    <thead><tr><th>コンセプト</th><th>主要 CPO</th><th>バッファ / 寿命保証</th><th>関連洗練</th></tr></thead>
    <tbody>
      <tr><td><code>scatter_printable</code></td><td><code>print_scatter_define</code></td><td>既存不変／借用メモリを指す <code>basic_io_scatter_t&lt;char_type&gt;{base, len}</code> を返します（無コピー）。</td><td><code>borrowed_scatter_source</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="2292">L2292</a>）が操作中のスライス安定性を保証。</td></tr>
      <tr><td><code>precise_reserve_printable</code></td><td><code>print_reserve_precise_size</code></td><td>正確な文字長を事前通知し、<code>concat</code> / <code>to&lt;std::string&gt;</code> が無駄な容量ゼロで 1 回確保できるようにします。</td><td><code>static_precise_reserve_printable</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="1738">L1738</a>）は厳密長も constexpr 化。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>判定結果：</strong>ゼロコピー <code>writev</code> 結合および単一パス厳密 <code>concat</code> 確保を有効化します。</div>
  <div class="throws"><strong>注意点：</strong><code>borrowed_scatter_source</code> なしの <code>scatter_printable</code> は他引数を跨いでポインタを保持できません。</div>
</div>
</div>

<h2 id="device-concepts">3. デバイス述語と洗練グラフ</h2>
<p>上記の実測マトリクスでは、所有ハンドルと decay 後オブザーバの違いが明確に現れます：</p>
<ul>
  <li><strong>バッファ操作述語</strong>：<code>fast_io::obuf_file</code> は <code>io::stream_output_device</code> と <code>io::positioned_output_device</code> を満たし、<code>operations::output_stream_ref(obuf)</code> により得られる <code>obuf_file_ref</code> と <code>c_file_unlocked</code> が <code>has_obuffer_basic_operations</code> を満たします。</li>
  <li><strong>ミューテックスロック</strong>：<code>fast_io::c_file</code> は stdio ロック機構を提供し、<code>has_output_or_io_stream_mutex_ref_define</code> を満たすため 1 回の <code>io::print</code> で 1 回だけロックします。</li>
  <li><strong>連続領域の型安全</strong>：<code>oregion_view</code> は <code>region_output_device</code> や <code>contiguous_output_region</code> を満たしつつ、<code>contiguous_input_region</code> はコンパイル時に拒否します。</li>
</ul>

<h3 id="api-device-predicates"><code>io::stream_output_device</code>・<code>io::positioned_output_device</code>・<code>io::contiguous_output_region</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
namespace fast_io::io {
  template <typename T> concept stream_output_device = ...;
  template <typename T> concept positioned_output_device = ...;
  template <typename R> concept contiguous_output_region = region_size_measurable<R> && ...;
}
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::io</code>。ソース：<a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="250">region_io.h</a>。</p>
  <table class="params">
    <thead><tr><th>コンセプト</th><th>テンプレート引数</th><th>必須プロトコル</th><th>非充足対照例</th></tr></thead>
    <tbody>
      <tr><td><code>stream_output_device</code></td><td><code>T</code></td><td><code>output_stream_ref</code> と逐次書き込み CPO を提供。</td><td><code>ibuf_file</code>, <code>oregion_view</code> は <code>false</code>。</td></tr>
      <tr><td><code>positioned_output_device</code></td><td><code>T</code></td><td>オフセット明示の <code>pwrite_some_bytes</code> / <code>pwrite_all_bytes</code> を提供。</td><td><code>obuffer_view</code> は <code>false</code>（ストリーム専用）。</td></tr>
      <tr><td><code>contiguous_output_region</code></td><td><code>R</code></td><td><code>region_size_measurable&lt;R&gt;</code> を洗練し書込可能連続領域を公開。</td><td>読み取り専用の <code>iregion_view</code> は <code>false</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>判定結果：</strong>オーバーロード解決時に <code>io::print</code> (<code>S</code>)、<code>io::pprint</code> (<code>P</code>)、<code>io::rprint</code> (<code>R</code>) を厳密に分離します。</div>
  <div class="throws"><strong>制約挙動：</strong>不適合なデバイスは即座にコンセプト制約違反として明快に診断されます。</div>
</div>
</div>

<h2 id="interactive">4. インタラクティブ・コンセプトツリー &amp; 充足マトリクス</h2>
<p>上記の値ドメイン <code>V</code> とデバイスドメイン <code>D = S, P, R</code> の設計を押さえたうえで、下のエクスプローラを使って <a class="src" data-src="include/fast_io_concept.h" data-line="1">fast_io_concept.h</a>・<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="1">operation.h</a>・<a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="160">region_io.h</a> から抽出された 955 コンセプトを辿り、右側タブの <code>g++ -std=c++26</code> 実測 36&times;36 マトリクスを確認できます：</p>

<div class="fio-widget" data-widget="concept-tree" data-config='{"root":"hub:S","expandDepth":2,"publicOnly":true}'></div>

<h2 id="compiled-asserts">5. 検証済み C++26 <code>static_assert</code> 例</h2>
<p><code>V</code> / <code>S</code> / <code>P</code> / <code>R</code> 各ドメインの代表コンセプトを <code>g++ -std=c++26 -O2 -I include -pthread</code> で静的に検証した実例です：</p>

<script type="text/x-code" data-lang="cpp">
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_dsal/string.h>

// V-domain (Value print/scan/string concepts)
static_assert(fast_io::reserve_printable<char, int>);
static_assert(fast_io::dynamic_reserve_printable<char, fast_io::string>);
static_assert(fast_io::precise_reserve_printable<char, decltype(fast_io::mnp::hex(0u))>);
static_assert(fast_io::scatter_printable<char, fast_io::basic_io_scatter_t<char>>);
static_assert(fast_io::borrowed_scatter_source<char, std::string_view>);
static_assert(fast_io::strlike<char, std::string>);

// S-domain (Stream & Buffered Stream devices)
static_assert(fast_io::io::stream_output_device<fast_io::native_file>);
static_assert(fast_io::io::stream_output_device<fast_io::obuf_file>);
static_assert(fast_io::io::buffered_stream_output_device<fast_io::c_file_unlocked>);
static_assert(!fast_io::io::buffered_stream_output_device<fast_io::native_file>);

// P-domain (Positioned devices)
static_assert(fast_io::io::positioned_output_device<fast_io::native_file>);
static_assert(fast_io::io::positioned_io_device<fast_io::posix_file>);
static_assert(!fast_io::io::positioned_output_device<fast_io::obuffer_view>);

// R-domain (Region views)
static_assert(fast_io::io::region_size_measurable<fast_io::oregion_view>);
static_assert(fast_io::io::contiguous_output_region<fast_io::oregion_view>);
static_assert(fast_io::io::region_io_device<fast_io::ioregion_view>);
static_assert(!fast_io::io::contiguous_input_region<fast_io::oregion_view>);

int main() {
  fast_io::io::println(
      "static_assert ok: reserve(int)=", fast_io::reserve_printable<char, int>,
      " buffered(c_unlocked)=", fast_io::io::buffered_stream_output_device<fast_io::c_file_unlocked>,
      " region(oregion)=", fast_io::io::contiguous_output_region<fast_io::oregion_view>);
  return 0;
}
</script>

<script type="text/x-code" data-lang="text">
static_assert ok: reserve(int)=1 buffered(c_unlocked)=1 region(oregion)=1
</script>

<p>関連ガイド：<a href="#/print-dispatch">最適な print の選択</a>・<a href="#/stream">Stream</a>・<a href="#/positioned">Positioned</a>・<a href="#/region">Region</a>。</p>
`
});
