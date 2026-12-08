FIO.page('ja', 'print-dispatch', {
  title: '最適な print の選択',
  lead: 'fast_io::io::print が生の引数安全ゲート、定数畳み込み、1パス alias decay、予約サイズ融合、put-area 直書き、スキャッタ結合、境界付き領域パスをコンパイル時にどう選択するかを解説します。',
  badges: [
    { kind: 'info', text: 'ゼロオーバーヘッド・ディスパッチ' },
    { kind: 'ok', text: '融合 Put-Area & スキャッタ計画' }
  ],
  html: String.raw`
<div class="callout note"><strong>ログ出力や整数・16進数フォーマットの方法を知りたいですか？</strong>ユーザーガイドの <a href="#/tut-output">基本出力</a> と <a href="#/tut-format">書式指定とマニピュレータ</a> をご覧ください。本ページではコンパイル時ディスパッチャがバッファ検査の融合やポインタ誤用防止を行う仕組みを解説します。</div>

<p><strong>なぜ次の混合引数の出力がヒープ確保ゼロ・1 回のバッファ境界チェックだけで完結するのでしょうか？</strong></p>
<script type="text/x-code" data-lang="cpp">
fast_io::obuf_file out("trace.log");
fast_io::io::println(out, "id=", 42, " flags=", fast_io::mnp::hex(0xffu), TagId{7});
</script>
<p>コンパイラは <code>"id="</code>（3B）・<code>int</code>（最大 11B）・<code>mnp::hex</code>（最大 8B）・<code>TagId</code>（最大 16B）の上限を定数 38B に合算し、単一のポインタ比較だけで put-area へ直接書き込みます。また生の <code>char const*</code> 等は安全ゲートがコンパイル時に遮断します。</p>

<h2 id="safety-gate">1. 安全ゲートと単一パス Alias Decay</h2>
<p>デバイスバッファへ触れる前に、<a class="src" data-src="include/fast_io_core_impl/io_print_source.h" data-line="70">io_print_source.h</a> の <code>70</code> 行目・<code>124</code> 行目にある <code>has_raw_print_arg</code> がコンパイル時に検査を行います。生の <code>char</code>、<code>char const*</code>、生ポインタは <code>static_assert</code> で即座に拒否され、文字を整数として出力したりポインタを誤って C 文字列表示したりするバグを防ぎます。明示的な意図には <code>mnp::chvw</code>、<code>mnp::os_c_str</code>、<code>mnp::pointervw</code> を用います（<a href="#/manipulators">マニピュレータ代数</a> 参照）。</p>

<p>安全ゲート通過後、<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="26762">print_freestanding.h:26762</a> は固定長整数高速入口（<code>print_freestanding_fixed_integral_manip_entry_available</code>：最大 32 個の整数スカラーを <code>direct_obuffer_copy_safe</code> 出力へ直書き）を判定します。それ以外は <code>basic_output_operation_guard</code>（L26789）でガードし、定数正規化ゲート（<code>L26040–26329</code>）を経て <code>print_freestanding_decay_unforwarded</code>（<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="20435">L20435</a>）を実行します。</p>

<script type="text/x-code" data-lang="cpp">
// print_freestanding_decay_unforwarded (L20435, L20470) による 1 回限りの正規化：
//   io_print_forward<char_type>(io_print_alias(arg))
//   "hello"          -> static_scatter_t<char, 5>   (reserve_printable = 5B, static_scatter = true)
//   42 (int)         -> scalar_manip_t<..., int>    (reserve_printable = 11B, precise = true)
//   3.14 (double)    -> scalar_manip_t<..., double> (reserve_printable = 27B, precise = true)
//   std::string_view -> basic_io_scatter_t<char>    (scatter_printable + borrowed_scatter_source)
//   mnp::os_c_str(p) -> basic_io_scatter_t<char>    (scatter_printable + borrowed_scatter_source)
//   mnp::chvw('a')   -> chvw_t<char>                (reserve_printable = 1B, static_precise = true)
</script>

<h2 id="priority-ladder">2. コンパイル時ディスパッチ優先順位</h2>
<p>正規化後、処理は <code>print_freestanding_decay_impl</code>（<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18702">print_freestanding.h:18702</a>）へ入り、すべて <code>if constexpr</code> で静的に分岐します。</p>

<h3 id="record-level">2.1 レコード全体の高速入口（18702–18914 行目）</h3>
<table>
  <thead><tr><th>順位</th><th>述語 / エントリ</th><th>選択される動作</th><th>ソース</th></tr></thead>
  <tbody>
    <tr><td>1</td><td><code>!line &amp;&amp; sizeof...(Args) == 0</code></td><td>何もしないで即リターン（<code>print_freestanding_empty_run</code>）。</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18704">L18704</a></td></tr>
    <tr><td>2</td><td><code>has_output_or_io_stream_mutex_ref_define</code></td><td>レコード全体で 1 回ロックし、非ロック参照へ再帰委譲。</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18710">L18710</a></td></tr>
    <tr><td>3</td><td><code>status_print_define&lt;line&gt;</code></td><td>レコード単位のカスタムデバイスフックへ委譲。</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18755">L18755</a></td></tr>
    <tr><td>4</td><td><code>sizeof...(Args) == 0</code>（改行のみ）</td><td><code>char_put_decay_dispatch</code> で単一 <code>'\n'</code> を出力。</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18760">L18760</a></td></tr>
    <tr><td>5</td><td>セマンティックノード（<code>pack</code> / <code>cond</code> / <code>width</code>）</td><td>線形エミッタ（<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_semantic_linear.h" data-line="994">print_semantic_linear.h:994</a>）を実行。</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18770">L18770</a></td></tr>
    <tr><td>6</td><td>段階ステージング / 固定静的予約 / 分散計画</td><td><code>curr + static_bound &lt;= end</code> 検査または事前構築エントリを使用。</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18777">L18777–18900</a></td></tr>
    <tr><td>7</td><td><code>print_freestanding_decay_no_pack</code> へフォールバック</td><td>ホットな単一 10 進整数（L12569）を確認後、バッファ有り/無しコントローラへ分岐。</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="12513">L12513</a></td></tr>
  </tbody>
</table>

<h3 id="single-leaf">2.2 単一引数の優先順序（4351–4939 行目）</h3>
<p>単一引数用の <code>print_control_single</code>（<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="4351">print_freestanding.h:4351</a>）は次の順序でコンセプトを評価します：</p>
<ol>
  <li><code>!line &amp;&amp; print_output_retains_static_scatter</code>（<code>L4362</code>）：rodata スライスをゼロコピーで直接 <code>write_all</code>。</li>
  <li><code>scatter_printable_for</code>（<code>L4381</code>）：<code>print_scatter_define</code> によりコピーなしで <code>{base, len}</code> を取得。</li>
  <li><code>reserve_printable</code>（<code>L4492</code>）：静的上限 <code>print_reserve_size</code> 分を確保し、放区 <code>[curr, end)</code> またはスタックから 1 回書き出し。</li>
  <li><code>direct_printable_to</code> + バッファ優先マーカー（<code>L4650</code>）および高速ストリーミング（<code>L4668, L4677</code>）。</li>
  <li><code>dynamic_reserve_printable</code>（<code>L4703</code>）：実行時 <code>print_reserve_size(tag, val)</code> を取得してインプレースまたはステージ書込。</li>
  <li><code>reserve_scatters_printable</code>（<code>L4756</code>）：有界ディスクリプタと小型スクラッチ領域を確保（<code>L3786</code>）。</li>
  <li><code>context_printable</code>（<code>L4761</code>）：<code>done == true</code> まで <code>print_context_define</code> をバッファ窓で反復実行。</li>
  <li><code>single_pass_staging_printable</code>（<code>L4901</code>）&rarr; <code>print_define</code>（<code>L4914</code>）&rarr; <code>io_null_t</code>（<code>L4924</code>）&rarr; <code>static_assert</code>（<code>L4932</code>）。</li>
</ol>

<h2 id="buffered-vs-unbuffered">3. バッファ有り Put-Area と非バッファ・スキャッタ結合</h2>
<p><code>print_freestanding_decay_no_pack</code>（<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="12578">L12578</a>）にて、<code>has_obuffer_basic_operations</code> を満たすバッファストリーム（<code>obuf_file_ref</code>、<code>obuffer_view</code>、<code>c_file_unlocked</code>）は <code>print_controls_buffer_impl</code>（<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="9011">L9011</a>）へ、非バッファハンドル（<code>native_file</code>、<code>posix_file</code>）は <code>print_controls_impl</code>（<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="8536">L8536</a>）へ進みます：</p>
<ul>
  <li><strong>バッファ有り（<code>obuf_file</code> / <code>obuffer_view</code>）</strong>：<code>find_continuous_scatters_n</code> と <code>print_buffered_mixed_put_area_try</code>（<code>L9082, L7077</code>）により全引数の <code>reserveBound + scatter.len &lt;= end - curr</code> を検証します。収まれば生 <code>CharT*</code> 領域へ直接展開し、<code>curr</code> を 1 回進めるだけ（<strong>syscall 0 回</strong>）。純予約列で空きを超える場合は <code>obuffer_minimum_size_flush_prepare_define</code>（<code>L766, L9160</code>）で 1 回フラッシュしてからインプレース書き込みを行います。</li>
  <li><strong>非バッファ（<code>native_file</code> / <code>posix_file</code>）</strong>：融合可能な引数を別々のシステムコールに分解しません。純予約列は上限合計分のスタックバッファへまとめて 1 回の <code>write_all</code>（<code>L8741</code>）で出力します。文字列リテラル・<code>string_view</code> と数値の混在列は <code>print_controls_scatters_reserve</code>（<code>L8136</code>）に入り、整形分のみスタックへ書き出して <code>io_scatter_t[]</code> を構成し、総サイズ &le; 512 バイトなら <a class="src" data-src="include/fast_io_core_impl/operations/writeimpl/scatter.h" data-line="207">writeimpl/scatter.h:207</a> 定理 11 に基づき 1 回の <code>write</code> に結合、それ以上は <code>writev</code> を実行します。</li>
</ul>

<h3 id="api-print-freestanding">API：<code>operations::print_freestanding</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <bool line, typename output, typename... Args>
inline constexpr void print_freestanding(output outstm, Args &&...args);
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::operations</code>。ソース：<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="26758">print_freestanding.h:26758</a>。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>備考</th></tr></thead>
    <tbody>
      <tr><td>line</td><td><code>bool</code></td><td><code>true</code> の場合、同一予約/スキャッタ融合ブロック末尾へストリーム文字型の <code>'\n'</code> を付加します。</td><td><code>print</code> では <code>false</code>、<code>println</code> では <code>true</code>。</td></tr>
      <tr><td>outstm</td><td><code>output</code></td><td><code>output_device</code> / <code>has_output_or_io_stream_ref_define</code> を満たす減衰済みストリームまたはバッファ参照。</td><td><code>basic_output_operation_guard</code> で保護されます。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td><code>!has_raw_print_arg</code> を通過し、<code>io_print_alias</code> + <code>io_print_forward</code> で正規化された引数。</td><td>高速パスではヒープ確保を行いません。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>void</code>。戻る前にすべてのバッファ更新・OS 書込が完了します。</div>
  <div class="throws"><strong>例外：</strong>下位デバイスの書き込みやフラッシュに失敗すると <code>fast_io::error</code> 等を送出します。</div>
</div>
</div>

<h2 id="region-and-to">4. 連続領域（<code>oregion_view</code>）と <code>io::to&lt;std::string&gt;</code></h2>
<p>メモリ領域ビューは内部カーソルを持たないため、<code>fast_io::io::rprint</code>（<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="5139">region/impl.h:5139</a>）へ座標 <code>pos</code>（整数、<code>fast_io::fpos</code>、<code>mnp::beg</code> / <code>mnp::end</code>；<code>mnp::cur</code> はコンパイルエラー）または <code>(off, sdir)</code> を渡します。下位の <code>rprint_region_impl</code>（<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="2926">L2926</a>）は <code>resolve_region_offset</code> で解決後 <code>offset &lt;= rsize</code> を検査し、最悪予約長が残容量以下なら <code>try_rprint_direct_contiguous</code>（<code>L2652</code>）で <code>raw_base + offset</code> へ直接書き込みます。最悪上限が残容量を超える場合（例：<code>int</code> の上限 11B に対し残 6B だが実出力 <code>"42"</code> は 2B）はコールドパス <code>rprint_bounded_contiguous_cold_impl</code>（<code>L2909</code>）へ入り、<code>bounded_region_output_sink</code> で実長が収まる限り成功し、本当に溢れた場合のみ <code>parse_code::overflow</code> を送出します。</p>

<p>また <a class="src" data-src="include/fast_io_core_impl/to.h" data-line="2716">to.h:2716</a> では、出力先が <code>std::string</code> で引数が単一の空白なし <code>c_space_free_print_fragment</code> のとき、<code>basic_general_concat_phase1_decay_ref_impl</code>（<code>concat</code>）へ直行して厳密な単一確保を行います。複数引数や空白を含む出力は <code>inplace_to_decay</code>（<a class="src" data-src="include/fast_io_core_impl/to.h" data-line="2642">to.h:2642,2664</a>）の一時整形＋スキャン経路を経由します。</p>

<h3 id="api-rprint">API：<code>io::rprint</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral DefaultChar = char, typename Reg, fast_io::region_coordinate Pos, typename... Args>
    requires(details::sync_only_intent<Reg, Args...> && details::sync_rprint_endpoint<Reg>)
inline constexpr std::size_t rprint(Reg &&reg, Pos pos, Args &&...args);

template <std::integral DefaultChar = char, typename Reg, typename Off, typename Anchor, typename... Args>
    requires(details::sync_only_intent<Reg, Args...> && details::sync_rprint_endpoint<Reg> &&
             fast_io::region_seekdir_anchor<Off, Anchor>)
inline constexpr std::size_t rprint(Reg &&reg, Off off, Anchor sdir, Args &&...args);
</script>
<div class="api-body">
  <p>名前空間：<code>fast_io::io</code>。ソース：<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="5139">region/impl.h:5139</a>。</p>
  <table class="params">
    <thead><tr><th>パラメータ</th><th>型 / コンセプト</th><th>意味と有効値</th><th>備考</th></tr></thead>
    <tbody>
      <tr><td>reg</td><td><code>Reg&amp;&amp;</code></td><td>有界な連続領域または領域出力エンドポイント（<code>basic_oregion_view&lt;char&gt;</code>、<code>oregion_view</code> など）。</td><td>内部カーソルを持たないステートレスビュー。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>region_coordinate</code> / <code>(Off, Anchor)</code></td><td>開始領域座標（整数、<code>fpos</code>、<code>mnp::beg</code>、非正の <code>mnp::end</code>）。</td><td><code>seek_cur</code> は拒否；負座標や領域外は例外送出。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>出力可能な値・マニピュレータ引数。</td><td>融合上限が収まると直接書き込みパスに入ります。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>std::size_t</code> —— 解決後の終端インデックス（<code>resolved_offset + written</code>）。</div>
  <div class="throws"><strong>例外：</strong>解決開始位置または出力長が <code>[0, size]</code> を超えると <code>fast_io::error</code>（<code>parse_code::overflow</code> / <code>parse_code::invalid</code>）を送出します。</div>
</div>
</div>

<h2 id="interactive">5. インタラクティブ Print ディスパッチ・シミュレータ</h2>
<p>安全ゲート・優先順位階段・put-area 融合を理解したら、下のシミュレータで引数プリセットや出力先（<code>obuf_file</code>・<code>native_file</code>・<code>oregion_view</code>・<code>io::to&lt;std::string&gt;</code>）、空きバッファ容量を切り替えて 4 段階の分岐を確認できます：</p>

<div class="fio-widget" data-widget="print-dispatch" data-config='{"args":["str_lit","int","mnp_hex","reserve_custom"],"device":"obuf","free":32}'></div>

<h2 id="compiled-example">6. 検証済み C++26 サンプル：カスタム printable プロトコル</h2>
<p>以下の単体プログラムは <code>reserve_printable</code>（<code>TagId</code>）、<code>scatter_printable</code>（<code>SliceView</code>）、<code>print_define</code>（<code>Point2D</code>）を実装し、<code>basic_oregion_view&lt;char&gt;</code>・<code>obuffer_view</code>・<code>io::to&lt;std::string&gt;</code> へ出力します（<code>g++ -std=c++26 -O2 -I include -pthread</code> にて実測確認済み）：</p>

<script type="text/x-code" data-lang="cpp">
#include <array>
#include <cstddef>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

struct TagId { int code{}; };
inline constexpr std::size_t print_reserve_size(fast_io::io_reserve_type_t<char, TagId>) noexcept {
  return 16;
}
inline constexpr char* print_reserve_define(fast_io::io_reserve_type_t<char, TagId>, char* iter, TagId v) noexcept {
  *iter++ = '#';
  return fast_io::print_reserve_define(fast_io::io_reserve_type<char, int>, iter, v.code);
}

struct SliceView { std::string_view text{}; };
inline constexpr fast_io::basic_io_scatter_t<char> print_scatter_define(
    fast_io::io_reserve_type_t<char, SliceView>, SliceView v) noexcept {
  return {v.text.data(), v.text.size()};
}

struct Point2D { int x{}; int y{}; };
template <typename Output>
inline constexpr void print_define(fast_io::io_reserve_type_t<char, Point2D>, Output out, Point2D p) {
  fast_io::operations::print_freestanding<false>(out, "(", p.x, ",", p.y, ")");
}

int main() {
  std::array<char, 64> reg_buf{};
  fast_io::basic_oregion_view<char> reg{reg_buf.data(), reg_buf.data() + reg_buf.size()};
  std::size_t written = fast_io::io::rprint(reg, 0, "hello", 42, fast_io::mnp::hex(255u), TagId{7});
  std::string_view reg_sv{reg_buf.data(), written};

  std::array<char, 64> obuf_backing{};
  fast_io::obuffer_view obuf{obuf_backing.data(), obuf_backing.data() + obuf_backing.size()};
  fast_io::io::print(obuf, SliceView{"[vec]"}, Point2D{3, 4});
  std::string_view obuf_sv{obuf.begin_ptr, static_cast<std::size_t>(obuf.curr_ptr - obuf.begin_ptr)};

  auto hex_str = fast_io::io::to<std::string>(fast_io::mnp::hex(0x2aU));
  fast_io::io::println("region(", written, ")=", reg_sv, " obuf=", obuf_sv, " to=", hex_str);
  return 0;
}
</script>

<script type="text/x-code" data-lang="text">
region(11)=hello42ff#7 obuf=[vec](3,4) to=2a
</script>

<p>関連ページ：<a href="#/custom-types">オブジェクトにコンセプトを満たさせる</a>・<a href="#/cpo-network">CPO ネットワークとポインタ収束</a>。</p>
`
});
