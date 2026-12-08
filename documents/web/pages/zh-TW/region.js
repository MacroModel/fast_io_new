FIO.page('zh-TW', 'region', {
  title: 'R · 區域語義 (rprint / rscan / subregion)',
  lead: '嚴格有界 [0, region_size) 記憶體、記憶體映射檔案與檔案視窗 I/O：絕無隱含擴張、經溢位檢查的位移算術、零拷貝連續路徑，以及無鎖互不相交子區域切片。',
  badges: [
    { kind: 'layer-region', text: 'R · 區域模型' },
    { kind: 'ok', text: '有界 [0, size)' }
  ],
  html: String.raw`
<div class="callout note"><strong>在應用程式中使用 fast_io？</strong>請參閱使用者指南：<a href="#/tut-memory">記憶體緩衝區與區域檢視</a></div>
<h2 id="bounded-extent">1. 嚴格有界視窗 <code>[0, region_size)</code> 與溢位語義</h2>
<p>不同於具備隱含游標 <span class="math">σ</span> 的 Stream 與允許延伸檔案的 Positioned，<strong>Region（區域，R）</strong> 端點代表有限的位元組範圍 <code>[0, region_size)</code>，其大小可透過 <code>noexcept</code> 介面 <code>region_size_define(r)</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="464">region_io.h</a>）於常數時間取得。區域檢視<strong>不攜帶任何</strong> <code>curr_ptr</code>，並在 <a class="src" data-src="include/fast_io_core_impl/region_view.h" data-line="63">region_view.h</a> 與 <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="14">operations/region/impl.h</a> 中維持三項不變量：</p>
<ul>
  <li><strong>全程溢位檢查的算術</strong>：每次讀取、寫入或系統呼叫前，皆會先檢查 <code>offset + len</code>、元素乘法 <code>count * sizeof(Elem)</code>（<code>region_checked_mul</code>）、分散向量總長（<code>region_checked_scatter_total</code>）與指標加法（<code>region_pointer_add_valid</code>）。</li>
  <li><strong>絕無隱含擴張</strong>：<code>rprint</code>、<code>rwrite_all</code>、<code>rfill</code> 與 <code>srtransmit</code> 絕對不會寫入超過 <code>region_size()</code> 的位址，亦不會自動延伸底層檔案大小。</li>
  <li><strong>同步溢位與 <code>mnp::tx::atomic_record</code> 比較</strong>：
    <ul>
      <li>未經包裝的 <code>io::rprint</code> 會優先嘗試零拷貝快速路徑（<code>try_rprint_direct_contiguous</code>）；若需進入 <code>bounded_region_output_sink</code>（<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="2909">impl.h</a>），在擲出 <code>parse_code::overflow</code>（於 <code>-fherbceptions</code> 下對應 <code>std::parse_errc::overflow</code>）之前，最多可能將前綴字元截斷寫入至 <code>region_size</code> 邊界。</li>
      <li>搭配 <code>mnp::tx::atomic_record(reg)</code> 包裝時，呼叫會經由 <code>rprint_tx_endpoint_impl</code>（<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="1683">transactional/impl.h</a>）執行，先證明完整放入或於區域外暫存動態輸出，溢位時擲出 <code>parse_code::overflow</code> 且目標區域保持<strong>零髒位元組</strong>。</li>
      <li><code>rread_some</code> 與 <code>rwrite_some</code> 會在尾端安全截斷至 <code>region_size - offset</code> 而不擲出例外；而 <code>rread_all</code>、<code>rwrite_all</code>、<code>rfill</code> 與 <code>subregion</code> 在越界時會立即拒絕並完全不觸動哨兵位元組。</li>
    </ul>
  </li>
</ul>

<h2 id="region-concepts">2. 區域概念階層、快取策略與尾端填充</h2>
<p>在 <a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="463">region_io.h</a> 中，Region 裝置將有限邊界語義與是否擁有連續記憶體解耦，並以正交概念表達 SIMD 讀取填充、非暫時性寫入門檻、子切片與提交能力：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>概念 / 結構</th><th>標頭檔</th><th>必要條件與能力</th></tr></thead>
  <tbody>
    <tr><td><code>region_size_measurable</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="464">region_io.h</a></td><td><code>region_size_define(r)</code> 傳回 <code>std::size_t</code> 且標記為 <code>noexcept</code>（於 Herbceptions 下為 <code>throws(false)</code>）。</td></tr>
    <tr><td><code>contiguous_input_region</code> / <code>contiguous_output_region</code> / <code>contiguous_io_region</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="470">region_io.h</a></td><td>暴露 <code>region_input_data_define</code> / <code>region_output_data_define</code> 指標，啟用零拷貝 <code>rprint</code>、SWAR <code>rscan</code> 與 <code>direct_transcodable_region_pair</code>。</td></tr>
    <tr><td><code>region_input_device</code> / <code>region_output_device</code> / <code>region_io_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="487">region_io.h</a></td><td>滿足連續區域，或暴露非連續 ADL 位元組區域原語（<code>region_read_*</code> / <code>region_write_*</code>，例如 <code>basic_file_region</code>）。</td></tr>
    <tr><td><code>padded_input_region</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="502">region_io.h</a></td><td>宣告邏輯結尾之後仍可安全讀取的填充長度（<code>region_input_padding_define</code> / <code>contiguous_range_padding_size</code>），供 SIMD/SWAR 推測性載入使用而不改動邏輯 EOF。</td></tr>
    <tr><td><code>cache_temporal_output_region</code> 與 <code>region_cache_policy</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="30">region_io.h</a></td><td>設定 <code>non_temporal_store_threshold</code>（預設 16 MiB）、<code>parallel_grain_alignment</code>（2 MiB）與 <code>shared_file_mapping</code>，供 <code>rfill</code> 與 <code>mnp::parallel_streaming</code> 使用。</td></tr>
    <tr><td><code>sliceable_input_region</code> / <code>sliceable_output_region</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="530">region_io.h</a></td><td>支援透過 <code>region_subregion_define(r, off, len)</code> 衍生經邊界檢查的子視窗。</td></tr>
    <tr><td><code>commit_capable_region</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="524">region_io.h</a></td><td>提供 <code>region_commit_define(r, committed_bytes)</code> 以發佈最終檔案長度（例如各類 <code>region_file_writer</code>）。</td></tr>
    <tr><td><code>direct_transcodable_region_pair</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="634">region_io.h</a></td><td>連續輸入區域 ＋ 連續輸出區域 ＋ <code>bounded_transcoder</code>；在 <code>rtranscode</code> 中啟用零暫存指標對指標直接轉碼。</td></tr>
    <tr><td><code>region_transcode_result</code></td><td><a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="26">impl.h</a></td><td>回傳結構 <code>{ size_t in_consumed; size_t out_written; size_t new_in_offset; size_t new_out_offset; }</code>。</td></tr>
  </tbody>
</table>
</div>

<h2 id="views-and-files">3. 記憶體檢視與宿主檔案區域配接器</h2>
<p><code>fast_io</code> 在核心標頭檔提供輕量級記憶體區域檢視，並於 <a class="src" data-src="include/fast_io_hosted/file_loaders/file_region.h" data-line="227">file_region.h</a> 與 <a class="src" data-src="include/fast_io_hosted/file_loaders/region_file_writer.h" data-line="21">region_file_writer.h</a> 提供真實的宿主檔案區域配接器：</p>
<ul>
  <li><strong>記憶體檢視</strong>（<a class="src" data-src="include/fast_io_core_impl/region_view.h" data-line="82">region_view.h</a>）：<code>basic_iregion_view&lt;Val&gt;</code>、<code>basic_padded_iregion_view&lt;Val&gt;</code>、<code>basic_oregion_view&lt;Val&gt;</code> 與 <code>basic_ioregion_view&lt;Val&gt;</code>（含別名 <code>iregion_view</code>、<code>oregion_view</code>、<code>ioregion_view</code>、<code>padded_iregion_view</code>、<code>byte_*region_view</code>，以及 <code>w</code>/<code>u8</code>/<code>u16</code>/<code>u32</code> 型別變體）。</li>
  <li><strong>非連續檔案視窗</strong>（<a class="src" data-src="include/fast_io_hosted/file_loaders/file_region.h" data-line="227">file_region.h</a>）：<code>basic_file_region&lt;Obs, Readable, Writable&gt;</code>（別名為 <code>basic_file_iregion</code>、<code>basic_file_oregion</code>、<code>basic_file_ioregion</code>）封裝 <code>{obs, base_offset, length_bytes}</code>。它刻意<strong>不滿足</strong> <code>contiguous_*_region</code> 或 <code>stream_*_device</code>；所有 <code>rread</code>/<code>rwrite</code> 皆安全地將位移平移至 <code>[0, length_bytes)</code> 內，且永不延伸檔案。
    <ul>
      <li><code>operations::iregion/oregion/ioregion(dev, base_offset, length_bytes)</code> 會檢查 <code>[base_offset, base_offset + length_bytes)</code> 是否完全位於現有檔案大小之內（否則擲出 <code>parse_code::overflow</code>）。</li>
      <li><code>operations::establish_file_region(dev, base_offset, length_bytes)</code> 會在必要時先透過 <code>truncate</code> 顯式預先延伸檔案，再傳回有界的 <code>basic_file_ioregion</code> 或 <code>basic_file_oregion</code>（<a class="src" data-src="include/fast_io_hosted/file_loaders/file_region.h" data-line="413">file_region.h</a>）。</li>
    </ul>
  </li>
  <li><strong>記憶體映射載入器與可提交寫入器</strong>：<code>posix_file_loader</code> / <code>win32_family_file_loader</code> / <code>nt_family_file_loader</code> / <code>allocation_file_loader</code> 滿足 <code>padded_input_region</code> ＋ <code>sliceable_input_region</code>（<a class="src" data-src="include/fast_io_hosted/file_loaders/posix_file_loader.h" data-line="612">posix_file_loader.h</a>）；<code>allocation_region_file_writer</code>、<code>posix_region_file_writer</code>、<code>nt_region_file_writer</code> 與 <code>zw_region_file_writer</code> 滿足 <code>contiguous_io_region</code> ＋ <code>commit_capable_region</code>（<a class="src" data-src="include/fast_io_hosted/file_loaders/region_file_writer.h" data-line="1268">region_file_writer.h</a>）。</li>
</ul>

<h2 id="interactive-spr">4. 互動式 S · P · R 模型探索器</h2>
<p>試著開啟與關閉 <code>tx::atomic_record</code> 並寫入超過 <code>regCap</code> 上限的資料，比較一般寫入的部分截斷失敗與原子紀錄的零髒位元組回滾：</p>
<div class="fio-widget" data-widget="spr-matrix" data-config='{"model":"region","op":"print","offset":4,"regCap":24}'></div>

<h2 id="api-reference">5. 完整區域 API 與參數參考</h2>

<h3 id="api-views-factories">5.1 檢視、檔案區域與子區域工廠函式</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
// 記憶體區域工廠 (include/fast_io_core_impl/region_view.h)
auto iregion(Ptr first, Ptr last);
auto iregion(Ptr data, std::size_t count);
auto iregion(Range const &range);
auto padded_iregion(Ptr data, std::size_t count, std::size_t tail_padding_elems);
auto oregion(Ptr first_or_data, Ptr_or_count);
auto oregion(Range &range);
auto ioregion(Ptr first_or_data, Ptr_or_count);
auto ioregion(Range &range);

// 宿主檔案區域工廠 (include/fast_io_hosted/file_loaders/file_region.h)
auto iregion(Dev &&dev, std::uint_least64_t base_offset, std::size_t length_bytes);
auto oregion(Dev &&dev, std::uint_least64_t base_offset, std::size_t length_bytes);
auto ioregion(Dev &&dev, std::uint_least64_t base_offset, std::size_t length_bytes);
auto establish_file_region(Dev &&dev, std::uint_least64_t base_offset, std::size_t length_bytes);

// 經邊界檢查的子區域切片（檢視成員支援 Pos 與 (Off, Anchor, len) / (Off, len, Anchor)）
decltype(auto) subregion(Reg &&reg, Pos byte_pos, std::size_t byte_length);
auto reg.subregion(Off byte_off, Anchor sdir, std::size_t byte_length) const; // sdir 僅限 seek_beg 或 seek_end
auto reg.subregion(Off byte_off, std::size_t byte_length, Anchor sdir) const;
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::operations</code>（檢視類別同時提供成員函式 <code>.subregion(pos, len)</code>、<code>.subregion(off, sdir, len)</code>、<code>.subregion(off, len, sdir)</code>、<code>.subregion_unchecked(off, len)</code> 與 <code>.as_bytes()</code>）。原始碼：<a class="src" data-src="include/fast_io_core_impl/region_view.h" data-line="122">region_view.h</a>、<a class="src" data-src="include/fast_io_hosted/file_loaders/file_region.h" data-line="385">file_region.h</a>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念</th><th>含義與有效值</th><th>預設 / 備註</th></tr></thead>
    <tbody>
      <tr><td>first, last / data, count / range</td><td><code>region_ctor_pointer</code> 或連續範圍</td><td>底層陣列或容器（<code>std::vector</code>、<code>std::span</code>、C 陣列）。<code>count != 0</code> 時指標不可為空；<code>last &lt; first</code> 會被拒絕。</td><td><code>basic_*region_view</code> 支援透過 CTAD 自動推導 <code>Val</code>。</td></tr>
      <tr><td>tail_padding_elems</td><td><code>std::size_t</code></td><td>確保在 <code>data + count</code> 之後仍可安全讀取的填充元素數量。</td><td>使檢視滿足 <code>padded_input_region</code>；呼叫 <code>.subregion()</code> 時會安全縮減剩餘填充量。</td></tr>
      <tr><td>dev, base_offset, length_bytes</td><td><code>positioned_byte_*_device</code> ＋ <code>uint_least64_t</code> ＋ <code>size_t</code></td><td>檔案裝置與視窗 <code>[base_offset, base_offset + length_bytes)</code>。總結尾位址須可容納於 <code>intfpos_t</code>。</td><td><code>establish_file_region</code> 若超越 EOF 會呼叫 <code>truncate</code>；<code>iregion/oregion/ioregion</code> 則要求既有檔案範圍已足夠。</td></tr>
      <tr><td>reg, byte_pos / byte_off, sdir, byte_length</td><td><code>region_*_device</code>, <code>region_coordinate</code> 或 <code>(io_offset_value, region_seekdir_anchor)</code>, <code>size_t</code></td><td>位於 <code>[0, reg.size_bytes())</code> 內的半開位元組切片（僅支援 <code>beg</code>/<code>end</code>，拒絕 <code>cur</code>）。多位元組檢視須對齊 <code>sizeof(Val)</code>。</td><td>在已事前證明邊界安全的高頻迴圈中，可改用 <code>.subregion_unchecked</code> 略過檢查。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>傳回值：</strong><code>basic_*region_view&lt;Val&gt;</code> 或 <code>basic_file_*region&lt;Obs&gt;</code> 有界視窗。</div>
  <div class="throws"><strong>例外：</strong>空指標、<code>last &lt; first</code>、負位置/正數 <code>end</code> 或未對齊切片擲出 <code>parse_code::invalid</code> / <code>fast_io::error</code>；超出邊界時擲出 <code>parse_code::overflow</code>。</div>
</div>
</div>

<h3 id="api-rprint-rscan">5.2 格式化區域 I/O（<code>io::rprint</code>、<code>io::rprintln</code>、<code>io::rscan</code>）</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
// 每個函式均提供單座標 Pos (region_coordinate) 與雙參數 (Off off, Anchor sdir)（Anchor 僅限 beg/end）：
template <std::integral DefaultChar = char, typename Reg, fast_io::region_coordinate Pos, typename... Args>
inline constexpr std::size_t rprint(Reg &&reg, Pos pos, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Reg, fast_io::io_offset_value Off,
          fast_io::region_seekdir_anchor Anchor, typename... Args>
inline constexpr std::size_t rprint(Reg &&reg, Off off, Anchor sdir, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Reg, fast_io::region_coordinate Pos, typename... Args>
inline constexpr std::size_t rprintln(Reg &&reg, Pos pos, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Reg, fast_io::io_offset_value Off,
          fast_io::region_seekdir_anchor Anchor, typename... Args>
inline constexpr std::size_t rprintln(Reg &&reg, Off off, Anchor sdir, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Reg, fast_io::region_coordinate Pos, typename... Args>
inline constexpr std::size_t rscan(Reg &&reg, Pos pos, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Reg, fast_io::io_offset_value Off,
          fast_io::region_seekdir_anchor Anchor, typename... Args>
inline constexpr std::size_t rscan(Reg &&reg, Off off, Anchor sdir, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::io</code>。原始碼：<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="6313">rprint / rprintln</a>、<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="6516">rscan</a>。<code>rprint</code> 與 <code>rscan</code> 皆可在記憶體區域上於 <code>constexpr</code> 時期執行，並在連續位元組／字元區域上啟用零拷貝直接輸出與 SWAR 十進位快速掃描（<code>details::region_swar_scan::step_swar_u10</code>）。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念</th><th>含義與有效值</th><th>預設 / 備註</th></tr></thead>
    <tbody>
      <tr><td>DefaultChar</td><td><code>std::integral</code></td><td>格式化或掃描所使用的字元單位型別。</td><td>預設為 <code>char</code>。</td></tr>
      <tr><td>reg</td><td><code>region_output_device</code> / <code>region_input_device</code>（或 <code>mnp::tx</code>/<code>mnp::async</code>/<code>mnp::parallel</code>/轉碼器包裝）</td><td>目標或來源區域控制代碼。互不相交的子區域可不加任何鎖地由不同執行緒同時呼叫 <code>rprint</code>/<code>rscan</code>。</td><td>搭配 <code>mnp::tx::atomic_record(reg)</code> 可保證溢位時不留下任何髒位元組。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>region_coordinate</code> 或 <code>(io_offset_value, region_seekdir_anchor)</code></td><td>起始座標：非負整數、<code>fpos</code>、<code>mnp::beg(n&ge;0)</code>、<code>mnp::end(n&le;0)</code> 或 <code>(off, seek_beg|seek_end)</code>。編譯期拒絕 <code>cur</code>、負數常數與正數常數 <code>end(+n)</code>。</td><td>解析後的絕對位置須落在 <code>[0, region_size_define(reg)]</code> 內，回傳值為絕對結束索引。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td><code>rprint</code>/<code>rprintln</code> 接受可列印引數；<code>rscan</code> 接受可寫入掃描目標參考。</td><td><code>rprintln</code> 會在邊界檢查中計入結尾的 <code>'\n'</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>傳回值：</strong>等於解析後起始位元組位置 <code>+ bytes_written</code>（或 <code>+ bytes_consumed</code>）的 <code>std::size_t</code>；搭配 <code>mnp::async</code> 時為 <code>async::task&lt;std::size_t&gt;</code>。</div>
  <div class="throws"><strong>例外：</strong>負解析位置或執行期 <code>seekdir::cur</code> / 正數 <code>mnp::end(+n)</code> 擲出 <code>fast_io::error</code>（Invalid argument，負數與 <code>seekdir::cur</code> 亦相符 <code>parse_code::invalid</code>）；超越區域邊界擲出 <code>parse_code::overflow</code>；<code>rscan</code> 失敗擲出 <code>end_of_file</code> / <code>invalid</code> / <code>overflow</code>。</div>
</div>
</div>

<h3 id="api-rfill-commit">5.3 區域批次操作、底層原語與提交</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
// 原始碼: include/fast_io_core_impl/operations/region/impl.h (L6841-7124)
constexpr std::size_t rfill(Reg &&reg, Pos pos, std::size_t byte_count, std::byte value = std::byte{});
constexpr std::size_t rfill(Reg &&reg, Off off, Anchor sdir, std::size_t byte_count, std::byte value = std::byte{});

region_transcode_result rtranscode(InReg &&in_reg, InPos in_pos, std::size_t in_bytes,
                                   OutReg &&out_reg, OutPos out_pos, Engine &&engine);

template <commit_capable_region Reg>
void commit(Reg &reg, std::size_t final_bytes) FAST_IO_HERBCEPTIONS_THROWS;

// 原始位元組／元素原語皆同時提供 (reg, Pos, ...) 與 (reg, Off, Anchor, ...) 重載：
std::byte *rread_some_bytes(Reg &&reg, Pos pos, std::byte *first, std::byte *last);
void rread_all_bytes(Reg &&reg, Off off, Anchor sdir, std::byte *first, std::byte *last);
std::byte const *rwrite_some_bytes(Reg &&reg, Pos pos, std::byte const *first, std::byte const *last);
void rwrite_all_bytes(Reg &&reg, Off off, Anchor sdir, std::byte const *first, std::byte const *last);
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::operations</code>。原始碼：<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="6841">rfill</a>、<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="6941">rtranscode</a>、<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="7135">commit</a>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念</th><th>含義與有效值</th><th>預設 / 備註</th></tr></thead>
    <tbody>
      <tr><td>reg / in_reg / out_reg</td><td><code>region_*_device</code> / <code>commit_capable_region</code></td><td>來源／目標區域；<code>rfill</code> 會查詢 <code>region_policy(reg)</code>，當 <code>!shared_file_mapping &amp;&amp; byte_count &gt;= non_temporal_store_threshold</code>（16 MiB）時自動啟用 <code>isa_non_temporal_fill</code>。</td><td>滿足 <code>direct_transcodable_region_pair</code> 且緩衝區不相交並對齊時，<code>rtranscode</code> 採零暫存指標直接轉碼。</td></tr>
      <tr><td>pos / in_pos / out_pos / off, sdir</td><td><code>region_coordinate</code> 或 <code>(io_offset_value, region_seekdir_anchor)</code></td><td>僅支援 <code>beg</code> 與 <code>end</code> 的合法區域座標（<code>0 &le; abs &le; region_size</code>）。</td><td>編譯期與執行期均拒絕 <code>cur</code> 與正數 <code>end</code>。</td></tr>
      <tr><td>byte_count / in_bytes / final_bytes</td><td><code>std::size_t</code></td><td>要填入、取用或提交至 <code>region_file_writer</code> 的精確位元組數。</td><td><code>commit</code> 會將底層檔案截斷並同步寫出至 <code>final_bytes</code>。</td></tr>
      <tr><td>value / engine</td><td><code>std::byte</code> / <code>bounded_transcoder</code></td><td>填充位元組（預設 <code>0x00</code>）或轉碼狀態機。</td><td>任何超過 <code>out_reg</code> 結尾的擴張皆擲出 <code>parse_code::overflow</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>傳回值：</strong><code>rfill</code> 傳回 <code>resolved_offset + byte_count</code>；<code>rtranscode</code> 傳回 <code>region_transcode_result</code>；<code>r*_some*</code> 傳回經截斷後的指標或計數；<code>commit</code> 與 <code>r*_all*</code> 傳回 <code>void</code>。</div>
  <div class="throws"><strong>例外：</strong>超出區域邊界或算術溢位時擲出 <code>parse_code::overflow</code>；<code>rread_all*</code> 或 <code>rtranscode</code> 超越輸入邊界時擲出 <code>parse_code::end_of_file</code>；碼元未對齊、空指標或非法錨點時擲出 <code>parse_code::invalid</code> / <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="anchors">6. 區域錨點約束（僅限 <code>beg</code> / <code>end</code>，禁止 <code>cur</code> 與正數 <code>end</code>）</h2>
<p>由於 <strong>Region (R)</strong> 檢視沒有串流讀寫游標 <span class="math">σ</span> 且絕不允許越界擴容，<code>region_coordinate</code> 與 <code>region_seekdir_anchor</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/type.h" data-line="251">concepts/type.h</a>）於編譯期與執行期強制以下規則：</p>
<ul>
  <li><strong>允許形式</strong>：非負整數、<code>mnp::beg(n &ge; 0)</code> / <code>seek_beg</code>，以及從區域尾端向回偏移的 <code>mnp::end(n &le; 0)</code> / <code>seek_end</code>。</li>
  <li><strong>編譯期拒絕</strong>：<code>mnp::cur(...)</code> / <code>seek_cur</code>、編譯期負數常數以及編譯期正數常數 <code>mnp::end(1_c)</code> 皆無法滿足區域概念約束。</li>
  <li><strong>執行期擲出 <code>fast_io::error</code> (Invalid argument)</strong>：執行期負數裸位移、動態 <code>seekdir::cur</code>（兩者皆等於 <code>parse_code::invalid</code>）以及執行期正數 <code>mnp::end(+n)</code> 皆會擲出 <code>fast_io::error</code>。</li>
</ul>
<script type="text/x-code" data-lang="cpp" data-title="Region 錨點合法形式與編譯／執行期攔截實測 (g++ -std=c++26)">
#include <array>
#include <cstdint>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

template <typename Reg>
concept reg_allows_cur = requires(Reg &r) { io::rprint(r, mnp::cur(0), "x"); };
template <typename Reg>
concept reg_allows_end_pos = requires(Reg &r) {
	io::rprint(r, mnp::end(std::integral_constant<fast_io::intfpos_t, 1>{}), "x");
};

int main()
{
	std::array<char, 16> rb{};
	rb.fill('.');
	fast_io::ioregion_view reg{rb.data(), rb.size()};

	auto r1 = io::rprint(reg, 0u, "HDR");
	auto r2 = io::rprint(reg, mnp::beg(4), "123 ");
	auto r3 = io::rprint(reg, -4, fast_io::seek_end, "TAIL");
	auto r4 = io::rprint(reg, mnp::end(-6), "!");
	auto tail_slice = reg.subregion(-4, fast_io::seek_end, 4u);

	std::uint_least32_t rnum{};
	auto rs = io::rscan(reg, fast_io::fpos(4, fast_io::seek_beg), rnum);

	bool r_end_pos_threw{};
	fast_io::intfpos_t dyn_p1{1};
	try { (void)io::rprint(reg, mnp::end(dyn_p1), "x"); }
	catch (fast_io::error const &) { r_end_pos_threw = true; }

	io::println("R static_cur=", reg_allows_cur<decltype(reg)>,
		" static_end_pos=", reg_allows_end_pos<decltype(reg)>,
		" r=", r1, ",", r2, ",", r3, ",", r4,
		" mem=", std::string_view(rb.data(), rb.size()),
		" sub=", std::string_view(tail_slice.data(), tail_slice.size()),
		" rscan=", rnum, "@", rs,
		" dyn_end_pos=", r_end_pos_threw);
}
</script>
<script type="text/x-code" data-lang="text" data-title="實測輸出">
R static_cur=0 static_end_pos=0 r=3,8,16,11 mem=HDR.123 ..!.TAIL sub=TAIL rscan=123@7 dyn_end_pos=1
</script>

<h2 id="verified-example">7. 已編譯驗證的 C++26 完整範例</h2>
<p>以下程式經 <code>g++ -std=c++26 -O2 -I include -pthread</code> 實際編譯並執行，驗證子區域切片、<code>rprint</code>/<code>rscan</code>、<code>rfill</code>/<code>rtranscode</code>、裸區域溢位與 <code>mnp::tx::atomic_record</code> 零髒位元組回滾、非連續 <code>establish_file_region</code>，以及 <code>operations::commit</code>：</p>
<script type="text/x-code" data-lang="cpp" data-title="region_verified.cc">
#include <array>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_unit/base64.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace ops = fast_io::operations;

static_assert(fast_io::contiguous_io_region<fast_io::ioregion_view>);
static_assert(fast_io::padded_input_region<fast_io::padded_iregion_view>);
static_assert(fast_io::sliceable_input_region<fast_io::iregion_view>);
static_assert(fast_io::sliceable_output_region<fast_io::oregion_view>);
static_assert(fast_io::region_io_device<fast_io::basic_file_ioregion<fast_io::native_io_observer>>);
static_assert(!fast_io::contiguous_output_region<fast_io::basic_file_oregion<fast_io::native_io_observer>>);
static_assert(fast_io::commit_capable_region<fast_io::allocation_region_file_writer>);

int main()
{
    /* 1. 有界的 oregion_view / iregion_view / subregion */
    std::array<char, 64> buf{};
    fast_io::ioregion_view reg{buf.data(), buf.size()};
    auto hdr{ops::subregion(reg, 0u, 16u)};
    auto body{reg.subregion(16u, 48u)};

    auto const hdr_end{io::rprint(hdr, 0u, "HDR=01")};
    auto const body_end{io::rprint(body, 0u, 100u, " ", 200u, " ", 300u)};

    std::uint_least64_t x{}, y{}, z{};
    auto const scan_end{io::rscan(fast_io::iregion_view{body}, 0u, x, y, z)};

    /* 2. rfill + rtranscode */
    std::array<std::byte, 16> raw_src{};
    fast_io::byte_ioregion_view src_reg{raw_src.data(), raw_src.size()};
    auto const fill_end{ops::rfill(src_reg, 0u, 5u, std::byte{'A'})};

    std::array<std::byte, 16> b64_dst{};
    fast_io::byte_oregion_view dst_reg{b64_dst.data(), b64_dst.size()};
    auto const tr{ops::rtranscode(src_reg, 0u, 5u, dst_reg, 0u, fast_io::transcoders::base64_encode{})};

    /* 3. 溢位行為：原始 rprint 與 mnp::tx::atomic_record */
    std::array<char, 4> tiny_raw{'_', '_', '_', '_'};
    fast_io::oregion_view tiny_raw_view{tiny_raw.data(), tiny_raw.size()};
    bool raw_overflow{};
    try
    {
        (void)io::rprint(tiny_raw_view, 0u, "ABCDEF");
    }
    catch (fast_io::error e)
    {
        raw_overflow = (e == fast_io::parse_code::overflow);
    }

    std::array<char, 4> tiny_tx{'_', '_', '_', '_'};
    fast_io::oregion_view tiny_tx_view{tiny_tx.data(), tiny_tx.size()};
    bool tx_overflow{};
    try
    {
        (void)io::rprint(mnp::tx::atomic_record(tiny_tx_view), 0u, "ABCDEF");
    }
    catch (fast_io::error e)
    {
        tx_overflow = (e == fast_io::parse_code::overflow);
    }

    /* 4. 非連續檔案區域 ＋ 支援提交的 allocation_region_file_writer */
    fast_io::native_file f{fast_io::io_temp};
    auto freg{ops::establish_file_region(f, 0u, 16u)};
    auto const f_end{io::rprint(freg, 0u, "FILE_OK")};
    bool f_overflow{};
    try
    {
        (void)io::rprint(freg, 12u, "TOO_LONG");
    }
    catch (fast_io::error e)
    {
        f_overflow = (e == fast_io::parse_code::overflow);
    }

    char const *tmp_path{"/tmp/fio_region_writer_demo.bin"};
    std::size_t committed_sz{};
    {
        fast_io::allocation_region_file_writer writer{fast_io::mnp::os_c_str(tmp_path), 32u};
        auto const w_end{io::rprint(writer, 0u, "COMMITTED=", 777u)};
        ops::commit(writer, w_end);
        committed_sz = writer.size();
    }
    std::remove(tmp_path);

    io::println("hdr_end=", hdr_end, " hdr=", std::string_view(hdr.data(), hdr_end),
                " body_end=", body_end, " rscan=", x, ",", y, ",", z, " scan_end=", scan_end);
    io::println("rfill_end=", fill_end, " rtranscode: in=", tr.in_consumed,
                " out=", tr.out_written, " b64=",
                std::string_view(reinterpret_cast<char const *>(b64_dst.data()), tr.out_written));
    io::println("raw_overflow=", raw_overflow, " raw_buf=", std::string_view(tiny_raw.data(), 4),
                " tx_overflow=", tx_overflow, " tx_buf=", std::string_view(tiny_tx.data(), 4));
    io::println("file_reg_end=", f_end, " file_overflow=", f_overflow,
                " writer_committed=", committed_sz);
    return 0;
}
</script>
<script type="text/x-code" data-lang="text" data-title="實測輸出結果 (g++ 15.2.0 -std=c++26 -O2)">
hdr_end=6 hdr=HDR=01 body_end=11 rscan=100,200,300 scan_end=11
rfill_end=5 rtranscode: in=5 out=8 b64=QUFBQUE=
raw_overflow=1 raw_buf=ABCD tx_overflow=1 tx_buf=____
file_reg_end=7 file_overflow=1 writer_committed=13
</script>
<p>亦可參閱 <a class="src" data-src="examples/0045.parallel/positioned_io.cc" data-line="1">positioned_io.cc</a>，了解如何在 <code>byte_oregion_view</code> 上結合 <code>rwrite_all</code>、<code>mnp::async</code> 與 <code>mnp::parallel</code>。</p>
`
});
