FIO.page('zh-TW', 'print-dispatch', {
  title: 'CPO 如何選擇最佳 print',
  lead: '深入剖析 fast_io 如何在編譯期串聯裸引數安全閘、編譯器常數摺疊、單次別名衰變、預留上界融合、緩衝放區直寫、分散寫合併與有界區域路徑。',
  badges: [
    { kind: 'info', text: '零執行期開銷編譯期分派' },
    { kind: 'ok', text: '放區融合與分散合併計畫' }
  ],
  html: String.raw`
<div class="callout note"><strong>只關心如何快速輸出日誌、整數與十六進位？</strong>請直接閱讀使用者指南 <a href="#/tut-output">基礎輸出</a> 與 <a href="#/tut-format">格式與操縱器</a>。本頁解析編譯期派發器如何合併緩衝區檢查、阻擋裸指標誤用並收斂至底層寫入。</div>

<p><strong>為何下面這行混合型別輸出既不配置堆積記憶體，也不會觸發四次系統呼叫？</strong></p>
<script type="text/x-code" data-lang="cpp">
fast_io::obuf_file out("trace.log");
fast_io::io::println(out, "id=", 42, " flags=", fast_io::mnp::hex(0xffu), TagId{7});
</script>
<p>編譯器會在編譯期將 <code>"id="</code>（3B）、<code>int</code>（上限 11B）、<code>mnp::hex</code>（上限 8B）與 <code>TagId</code>（上限 16B）合併成 38B 靜態總上界，僅需一次指標減法即可安全就地寫入放區；若誤傳裸 <code>char const*</code>，安全前閘會在編譯期直接拒絕。</p>

<h2 id="safety-gate">1. 安全前閘與單次別名衰變</h2>
<p>在觸及任何裝置緩衝區之前，<a class="src" data-src="include/fast_io_core_impl/io_print_source.h" data-line="70">io_print_source.h</a> 第 <code>70</code> 與 <code>124</code> 行先執行編譯期安全檢查 <code>has_raw_print_arg</code>：裸 <code>char</code>、<code>char const*</code> 與裸指標會直接遭到 <code>static_assert</code> 拒絕，徹底避免字元被當作整數印出或指標誤當 C 字串輸出的風險。明確意圖應透過 <code>mnp::chvw</code>、<code>mnp::os_c_str</code> 或 <code>mnp::pointervw</code> 表達（參見 <a href="#/manipulators">操縱器代數</a>）。</p>

<p>通過安全閘後，<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="26762">print_freestanding.h:26762</a> 先檢查定長整數快門（<code>print_freestanding_fixed_integral_manip_entry_available</code>，針對不超過 32 個純量整數操縱器直接寫入 <code>direct_obuffer_copy_safe</code> 緩衝區）。其餘呼叫由 <code>basic_output_operation_guard</code>（L26789）管理生命週期，經編譯器常數預歸一化閘門（<code>L26040–26329</code>）進入 <code>print_freestanding_decay_unforwarded</code>（<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="20435">L20435</a>）：</p>

<script type="text/x-code" data-lang="cpp">
// print_freestanding_decay_unforwarded (L20435, L20470) 僅執行一次歸一化：
//   io_print_forward<char_type>(io_print_alias(arg))
//   "hello"          -> static_scatter_t<char, 5>   (reserve_printable = 5B, static_scatter = true)
//   42 (int)         -> scalar_manip_t<..., int>    (reserve_printable = 11B, precise = true)
//   3.14 (double)    -> scalar_manip_t<..., double> (reserve_printable = 27B, precise = true)
//   std::string_view -> basic_io_scatter_t<char>    (scatter_printable + borrowed_scatter_source)
//   mnp::os_c_str(p) -> basic_io_scatter_t<char>    (scatter_printable + borrowed_scatter_source)
//   mnp::chvw('a')   -> chvw_t<char>                (reserve_printable = 1B, static_precise = true)
</script>

<h2 id="priority-ladder">2. 編譯期分派優先順序階梯</h2>
<p>歸一化完成後，流程進入 <code>print_freestanding_decay_impl</code>（<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18702">print_freestanding.h:18702</a>），所有分支均以 <code>if constexpr</code> 於編譯期靜態決定。</p>

<h3 id="record-level">2.1 整筆紀錄層級快速入口（第 18702–18914 行）</h3>
<table>
  <thead><tr><th>順序</th><th>判定述詞 / 入口</th><th>採取策略</th><th>原始碼</th></tr></thead>
  <tbody>
    <tr><td>1</td><td><code>!line &amp;&amp; sizeof...(Args) == 0</code></td><td>空引數列直接返回（<code>print_freestanding_empty_run</code>）。</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18704">L18704</a></td></tr>
    <tr><td>2</td><td><code>has_output_or_io_stream_mutex_ref_define</code></td><td>針對整筆紀錄獲取一次互斥鎖並遞迴轉交未加鎖參考。</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18710">L18710</a></td></tr>
    <tr><td>3</td><td><code>status_print_define&lt;line&gt;</code></td><td>將整筆紀錄轉交裝置專屬的原子紀錄客製點。</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18755">L18755</a></td></tr>
    <tr><td>4</td><td><code>sizeof...(Args) == 0</code>（僅換行）</td><td>透過 <code>char_put_decay_dispatch</code> 寫入單一換行字元。</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18760">L18760</a></td></tr>
    <tr><td>5</td><td>語義節點（<code>pack</code> / <code>cond</code> / <code>width</code>）</td><td>交由線性發射器（<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_semantic_linear.h" data-line="994">print_semantic_linear.h:994</a>）展開執行。</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18770">L18770</a></td></tr>
    <tr><td>6</td><td>分階段暫存 / 固定靜態預留 / 執行期分散計畫</td><td>測試 <code>curr + static_bound &lt;= end</code> 或直入預建快速入口。</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18777">L18777–18900</a></td></tr>
    <tr><td>7</td><td>回退至 <code>print_freestanding_decay_no_pack</code></td><td>先辨識單一熱十進位純量（L12569），再分流緩衝與無緩衝控制器。</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="12513">L12513</a></td></tr>
  </tbody>
</table>

<h3 id="single-leaf">2.2 單引數葉節點優先順序（第 4351–4939 行）</h3>
<p>當控制器派送單一引數給 <code>print_control_single</code>（<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="4351">print_freestanding.h:4351</a>）時，依序檢查下列能力概念：</p>
<ol>
  <li><code>!line &amp;&amp; print_output_retains_static_scatter</code>（<code>L4362</code>）：直接保留唯讀資料區位址，零複製送出。</li>
  <li><code>scatter_printable_for</code>（<code>L4381</code>）：呼叫 <code>print_scatter_define</code> 取得零複製 <code>{base, len}</code> 切片。</li>
  <li><code>reserve_printable</code>（<code>L4492</code>）：讀取編譯期常數 <code>print_reserve_size</code>，寫入放區 <code>[curr, end)</code> 或單塊堆疊緩衝後執行 <code>write_all</code>。</li>
  <li><code>direct_printable_to</code> + 緩衝偏好標記（<code>L4650</code>）與快速串流入口（<code>L4668, L4677</code>）。</li>
  <li><code>dynamic_reserve_printable</code>（<code>L4703</code>）：於執行期呼叫 <code>print_reserve_size(tag, val)</code> 取得容量上界後原地或暫存寫出。</li>
  <li><code>reserve_scatters_printable</code>（<code>L4756</code>）：配置有界描述子陣列與小型輔助預留空間（<code>L3786</code>）。</li>
  <li><code>context_printable</code>（<code>L4761</code>）：在放區或擷取視窗內重複呼叫狀態物件的 <code>print_context_define</code> 直至 <code>done == true</code>。</li>
  <li><code>single_pass_staging_printable</code>（<code>L4901</code>）&rarr; <code>print_define</code> 回退（<code>L4914</code>）&rarr; <code>io_null_t</code> 空操作（<code>L4924</code>）&rarr; <code>static_assert</code> 編譯錯誤（<code>L4932</code>）。</li>
</ol>

<h2 id="buffered-vs-unbuffered">3. 緩衝放區（Put-Area）與無緩衝分散合併</h2>
<p>在 <code>print_freestanding_decay_no_pack</code>（<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="12578">L12578</a>）中，滿足 <code>has_obuffer_basic_operations</code> 的緩衝串流（例如 <code>obuf_file_ref</code>、<code>obuffer_view</code>、<code>c_file_unlocked</code>）進入 <code>print_controls_buffer_impl</code>（<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="9011">L9011</a>）；無緩衝控制碼（例如 <code>native_file</code>、<code>posix_file</code>）則進入 <code>print_controls_impl</code>（<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="8536">L8536</a>）：</p>
<ul>
  <li><strong>緩衝串流（<code>obuf_file</code> / <code>obuffer_view</code>）</strong>：透過 <code>find_continuous_scatters_n</code> 與 <code>print_buffered_mixed_put_area_try</code>（<code>L9082, L7077</code>）統一扣除各引數的 <code>reserveBound + scatter.len</code> 是否容納於剩餘空間 <code>end - curr</code>。若符合，所有引數直接寫入裸 <code>CharT*</code> 指標區間並僅遞增一次 <code>curr</code>（<strong>0 次系統呼叫</strong>）。若純預留前綴溢位，則呼叫 <code>obuffer_minimum_size_flush_prepare_define</code>（<code>L766, L9160</code>）先清刷舊資料再原地寫入。</li>
  <li><strong>無緩衝串流（<code>native_file</code> / <code>posix_file</code>）</strong>：避免對每個引數單獨執行系統呼叫。純預留前綴會加總所有上界至單塊堆疊緩衝後執行 1 次 <code>write_all</code>（<code>L8741</code>）；混合字面量、<code>string_view</code> 與整數的呼叫則進入 <code>print_controls_scatters_reserve</code>（<code>L8136</code>），只將需格式化部分寫入堆疊緩衝並組裝 <code>io_scatter_t[]</code>，當總負載 &le; 512 位元組時依 <a class="src" data-src="include/fast_io_core_impl/operations/writeimpl/scatter.h" data-line="207">writeimpl/scatter.h:207</a> 定理 11 在堆疊上合併為單次 <code>write</code>，否則呼叫向量化 <code>writev</code>。</li>
</ul>

<h3 id="api-print-freestanding">API：<code>operations::print_freestanding</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <bool line, typename output, typename... Args>
inline constexpr void print_freestanding(output outstm, Args &&...args);
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::operations</code>。原始碼：<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="26758">print_freestanding.h:26758</a>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與有效值</th><th>備註</th></tr></thead>
    <tbody>
      <tr><td>line</td><td><code>bool</code></td><td>為 <code>true</code> 時在同一筆紀錄與預留融合區塊尾端原子附加對應字元型別的 <code>'\n'</code>。</td><td><code>print</code> 為 <code>false</code>，<code>println</code> 為 <code>true</code>。</td></tr>
      <tr><td>outstm</td><td><code>output</code></td><td>已衰變的串流觀察器或裝置控制碼，需滿足 <code>output_device</code> / <code>has_output_or_io_stream_ref_define</code>。</td><td>外層由 <code>basic_output_operation_guard</code> 管理生命週期。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>通過 <code>!has_raw_print_arg</code> 安全檢查並經 <code>io_print_alias</code> 與 <code>io_print_forward</code> 歸一化之可列印引數。</td><td>快速路徑零堆積配置。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>傳回值：</strong><code>void</code>。傳回時所有放區指標提交或作業系統寫入皆已完成。</div>
  <div class="throws"><strong>例外：</strong>底層裝置寫入或緩衝清刷失敗時擲出 <code>fast_io::error</code>（或 Herbceptions 錯誤）。</div>
</div>
</div>

<h2 id="region-and-to">4. 連續記憶體區域（<code>oregion_view</code>）與 <code>io::to&lt;std::string&gt;</code></h2>
<p>記憶體區域檢視不持有寫入指標游標；呼叫端須向 <code>fast_io::io::rprint</code>（<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="5139">region/impl.h:5139</a>）顯式傳入座標 <code>pos</code>（整數、<code>fast_io::fpos</code> 或 <code>mnp::beg</code> / <code>mnp::end</code>；<code>mnp::cur</code> 於編譯期拒絕）或 <code>(off, sdir)</code>。底層的 <code>rprint_region_impl</code>（<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="2926">L2926</a>）先透過 <code>resolve_region_offset</code> 解析並檢查 <code>offset &lt;= rsize</code>，再嘗試 <code>try_rprint_direct_contiguous</code>（<code>L2652</code>）：當最壞靜態預留上界小於等於剩餘元素空間時直接寫入 <code>raw_base + offset</code>。若最壞上界超出剩餘空間（例如 <code>int</code> 預留上界為 11 位元組而實際值 <code>42</code> 僅需 2 位元組、目標僅剩 6 位元組），則轉入冷路徑 <code>rprint_bounded_contiguous_cold_impl</code>（<code>L2909</code>），透過 <code>bounded_region_output_sink</code> 依實際位元組完成寫入，僅於真正溢位時擲出 <code>parse_code::overflow</code>。</p>

<p>在 <a class="src" data-src="include/fast_io_core_impl/to.h" data-line="2716">to.h:2716</a> 中，若目標型別為 <code>std::string</code> 且實參為單一不含空白字元的 <code>c_space_free_print_fragment</code>，分派器會直接轉交 <code>basic_general_concat_phase1_decay_ref_impl</code> 進行單次精確配置（具 <code>print_reserve_precise_size</code> 時無多餘複製）；多引數或含空白情境則走通用 <code>inplace_to_decay</code> 暫存格式化與掃描管線（<a class="src" data-src="include/fast_io_core_impl/to.h" data-line="2642">to.h:2642,2664</a>）。</p>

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
  <p>命名空間：<code>fast_io::io</code>。原始碼：<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="5139">region/impl.h:5139</a>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念約束</th><th>含義與有效值</th><th>備註</th></tr></thead>
    <tbody>
      <tr><td>reg</td><td><code>Reg&amp;&amp;</code></td><td>有界連續區域或區域輸出端點（如 <code>fast_io::basic_oregion_view&lt;char&gt;</code>、<code>fast_io::oregion_view</code>）。</td><td>無狀態檢視，不保存內部游標。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>region_coordinate</code> / <code>(Off, Anchor)</code></td><td>起始區域座標（整數、<code>fpos</code>、<code>mnp::beg</code> 或非正偏移之 <code>mnp::end</code>）。</td><td><code>seek_cur</code> 於編譯期拒絕；負座標或越界將擲出例外。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>可列印負載引數或操縱器。</td><td>預留上界足夠小時啟用零系統呼叫直寫路徑。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>傳回值：</strong><code>std::size_t</code> —— 解析後寫入結束之索引（<code>resolved_offset + written</code>）。</div>
  <div class="throws"><strong>例外：</strong>解析起點或實際輸出長度超出 <code>[0, size]</code> 時擲出 <code>fast_io::error</code>（<code>parse_code::overflow</code> / <code>parse_code::invalid</code>）。</div>
</div>
</div>

<h2 id="interactive">5. 互動式 Print 分派模擬器</h2>
<p>掌握安全前閘、優先順序階梯與放區融合規則後，即可於下方互動面板自由增減引數預設、切換目標裝置（<code>obuf_file</code>、<code>native_file</code>、<code>oregion_view</code>、<code>io::to&lt;std::string&gt;</code>）並調整剩餘緩衝容量，親自觀察分派策略切換：</p>

<div class="fio-widget" data-widget="print-dispatch" data-config='{"args":["str_lit","int","mnp_hex","reserve_custom"],"device":"obuf","free":32}'></div>

<h2 id="compiled-example">6. 實測 C++26 範例：自訂 reserve / scatter / print_define 型別</h2>
<p>下方獨立程式同時實作自訂的 <code>reserve_printable</code>（<code>TagId</code>）、<code>scatter_printable</code>（<code>SliceView</code>）與 <code>print_define</code> 回退型別（<code>Point2D</code>），並寫入連續區域 <code>basic_oregion_view&lt;char&gt;</code>、記憶體緩衝區 <code>obuffer_view</code> 及 <code>io::to&lt;std::string&gt;</code>。以 <code>g++ -std=c++26 -O2 -I include -pthread</code> 實測編譯執行如下：</p>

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

<p>延伸閱讀：<a href="#/custom-types">讓物件滿足概念</a> 與 <a href="#/cpo-network">概念 CPO 網路與指標收斂</a>。</p>
`
});
