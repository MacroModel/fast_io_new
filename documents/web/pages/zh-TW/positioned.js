FIO.page('zh-TW', 'positioned', {
  title: 'P · 定位語義 (pprint / pscan / pread)',
  lead: '顯式非負 fast_io::intfpos_t 位元組定址：無游標狀態的隨機檔案 I/O，永不更動共享讀寫指標，支援檔案延伸，並傳回掃描器精確耗用的結束位移。',
  badges: [
    { kind: 'layer-positioned', text: 'P · 定位模型' },
    { kind: 'ok', text: '無游標顯式位移' }
  ],
  html: String.raw`
<div class="callout note"><strong>在應用程式中使用 fast_io？</strong>請參閱使用者指南：<a href="#/tut-positioned">隨機讀寫與基準位置</a></div>
<h2 id="offset-invariance">1. 顯式 <code>intfpos_t</code> 位移與游標不變性</h2>
<p><strong>Positioned（定位，P）</strong> 模型以每次呼叫顯式傳入的位元組位址 <code>fast_io::intfpos_t offset</code> 取代隱含的可變搜尋游標 <span class="math">σ</span>，並直接對應到底層作業系統定位系統呼叫（POSIX 下的 <code>pread</code>/<code>pwrite</code>/<code>preadv</code>/<code>pwritev</code>、Win32/NT 下的重疊位移，以及搭配 <a href="#/sync-async"><code>mnp::async</code></a> 的核心環狀提交佇列項目 SQE）。其位於 <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="9">operations/region/impl.h</a> 的實作恪守四項嚴格保證：</p>
<ul>
  <li><strong>共享游標不變性</strong>：定位讀取與寫入永不讀取或修改控制代碼底層的串流搜尋指標。在同一個 <code>native_file</code> 上，串流寫入端與多個並行的定位讀寫端不會透過 <span class="math">σ</span> 互相干擾。</li>
  <li><strong>允許延伸檔案長度</strong>：與受限邊界的 <a href="#/region">Region (R)</a> 檢視不同，<code>pprint</code>、<code>pwrite_all</code> 與 <code>pfill</code> 可於目前 EOF 處或超越 EOF 的位置寫入，在作業系統允許時自動擴展一般檔案。</li>
  <li><strong>掃描器位移精確推進</strong>：<code>io::pscan</code> 透過 <code>positioned_scan_stream</code>（<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="950">impl.h</a>）內部維護的 4 KiB 滑動預讀視窗（<code>cap_elems = 4096u / sizeof(Char)</code>）進行讀取，但最後透過 <code>exact_cursor_offset()</code> 傳回的位置<strong>僅依掃描器實際耗用的位元組數推進</strong>，絕不會誤算預讀緩衝區塊大小。</li>
  <li><strong>負數位移攔截</strong>：任何 <code>offset &lt; 0</code> 皆會在發出任何系統呼叫前先行擲出 <code>parse_code::invalid</code>（於 <code>-fherbceptions</code> 下對應 <code>std::parse_errc::invalid</code>，<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="317">impl.h</a>）。</li>
</ul>

<h2 id="positioned-concepts">2. 定位裝置概念階層與正規化級聯</h2>
<p>定位端點統一經由正規化級聯 <code>positioned_in_normalize</code> / <code>positioned_out_normalize</code>（<a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="328">region_io.h</a>）轉換：<code>positioned_*_ref_define</code> &rarr; <code>positioned_io_ref_define</code> &rarr; 單向串流參考 &rarr; <code>io_stream_ref_define</code> &rarr; 原始裝置。</p>
<div class="table-wrap">
<table>
  <thead><tr><th>概念 / 結構</th><th>標頭檔</th><th>必要條件與語義</th></tr></thead>
  <tbody>
    <tr><td><code>positioned_input_device</code> / <code>positioned_output_device</code> / <code>positioned_io_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="455">region_io.h</a></td><td>正規化後的觀察器滿足 <code>pread_*_underflow_define</code> 或 <code>pwrite_*_overflow_define</code>（以位元組或字元為單位）。</td></tr>
    <tr><td><code>positioned_byte_input_device</code> / <code>positioned_byte_output_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="542">region_io.h</a></td><td><code>pscan</code>、<code>pfill</code>、<code>ptranscode</code> 與跨模型傳輸所需的顯式位元組可定址定位裝置。</td></tr>
    <tr><td><code>positioned_char_input_device</code> / <code>positioned_char_output_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="556">region_io.h</a></td><td>支援字元元素單位定位 CPO（<code>pread_some_underflow_define</code> / <code>pwrite_some_overflow_define</code>）。</td></tr>
    <tr><td><code>vectored_positioned_input_device</code> / <code>vectored_positioned_output_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="602">region_io.h</a></td><td>支援分散／聚集原語 <code>scatter_pread_some_bytes_underflow_define</code> / <code>scatter_pwrite_some_bytes_overflow_define</code>（對應 <code>preadv</code>/<code>pwritev</code>）。</td></tr>
    <tr><td><code>positioned_transcode_result</code></td><td><a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="34">impl.h</a></td><td>回傳結構 <code>{ size_t in_consumed; size_t out_written; intfpos_t new_in_offset; intfpos_t new_out_offset; }</code>。</td></tr>
  </tbody>
</table>
</div>

<h2 id="interactive-spr">3. 互動式 S · P · R 模型探索器</h2>
<p>測試 <code>pprint</code>、<code>pprintln</code>、<code>pscan</code> 與跨模型 <code>transmit</code> 在任意位移的行為，並可嘗試輸入負數位移觀察驗證攔截：</p>
<div class="fio-widget" data-widget="spr-matrix" data-config='{"model":"positioned","op":"print","offset":4}'></div>

<h2 id="api-reference">4. 完整定位 API 與參數參考</h2>

<h3 id="api-pprint-pscan">4.1 格式化定位 I/O（<code>io::pprint</code>、<code>io::pprintln</code>、<code>io::pscan</code>）</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral DefaultChar = char, typename Dev, fast_io::positioned_coordinate Pos, typename... Args>
inline fast_io::intfpos_t pprint(Dev &&dev, Pos pos, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Dev, fast_io::io_offset_value Off,
          fast_io::positioned_seekdir_anchor Anchor, typename... Args>
inline fast_io::intfpos_t pprint(Dev &&dev, Off off, Anchor sdir, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Dev, fast_io::positioned_coordinate Pos, typename... Args>
inline fast_io::intfpos_t pprintln(Dev &&dev, Pos pos, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Dev, fast_io::io_offset_value Off,
          fast_io::positioned_seekdir_anchor Anchor, typename... Args>
inline fast_io::intfpos_t pprintln(Dev &&dev, Off off, Anchor sdir, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::io</code>。原始碼：<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="5256">impl.h</a>。同時接受單座標 <code>Pos</code>（非負整數、<code>fast_io::fpos</code>、<code>mnp::beg</code>/<code>cur</code>/<code>end</code>）與雙參數 <code>(off, sdir)</code> 錨點重載。盡可能於有界堆疊暫存區完成 <code>args...</code> 格式化（巨量負載則改用 <code>positioned_output_sink</code>），選用性地套用堆疊式 <code>make_otranscoder</code> 轉碼器並寫入解析後的絕對位置。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念</th><th>含義與有效值</th><th>預設 / 備註</th></tr></thead>
    <tbody>
      <tr><td>DefaultChar</td><td><code>std::integral</code></td><td>於純位元組定位裝置上進行格式化時的字元碼元型別。</td><td>預設為 <code>char</code>。</td></tr>
      <tr><td>dev</td><td><code>Dev&amp;&amp;</code>（<code>positioned_output_device</code>、轉碼器或 <code>mnp::tx</code>/<code>mnp::async</code>/<code>mnp::parallel</code> 包裝）</td><td>目標定位裝置（如 <code>native_file&amp;</code>、<code>posix_io_observer</code>）。不會改變裝置自身的串流搜尋游標。</td><td>可於超過一般檔案 EOF 的位置寫出並自動延伸檔案。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> 或 <code>(io_offset_value, positioned_seekdir_anchor)</code></td><td>單座標 <code>pos</code> 可為非負整數、<code>fpos(off, anc)</code>、<code>mnp::beg(n&ge;0)</code>、<code>mnp::cur(n)</code> 或 <code>mnp::end(n)</code>；雙參數形式傳入位移 <code>off</code> 與錨點 <code>seek_beg</code> / <code>seek_cur</code> / <code>seek_end</code> / <code>seekdir</code>。</td><td><code>mnp::cur(n)</code> 依據目前串流游標計算且不會移動游標；編譯期負數常數會在概念檢查攔截。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code>（<code>printable</code>）</td><td>可列印引數與操縱器。<code>pprintln</code> 會在同一格式化區段內附加 <code>'\n'</code>。</td><td>當靜態上界 &le; 512 位元組時走 <code>emit_pprint_static_stack_fast_path</code> 快速路徑。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>傳回值：</strong>等於解析後絕對起始位置 <code>+ bytes_written</code> 的 <code>fast_io::intfpos_t</code>（搭配 <code>mnp::async</code> 時為 <code>async::task&lt;intfpos_t&gt;</code>）。</div>
  <div class="throws"><strong>例外：</strong>若解析結果 <code>&lt; 0</code> 擲出 <code>fast_io::error</code>（相符 <code>parse_code::invalid</code> / Invalid argument）；若溢位擲出 <code>parse_code::overflow</code>；作業系統寫入失敗則擲出 <code>fast_io::error</code>。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral DefaultChar = char, typename Dev, fast_io::positioned_coordinate Pos, typename... Args>
inline fast_io::intfpos_t pscan(Dev &&dev, Pos pos, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Dev, fast_io::io_offset_value Off,
          fast_io::positioned_seekdir_anchor Anchor, typename... Args>
inline fast_io::intfpos_t pscan(Dev &&dev, Off off, Anchor sdir, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::io</code>。原始碼：<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="5310">impl.h</a>。透過 <code>positioned_scan_stream</code>（搭配 <code>make_itranscoder</code> 時則透過 <code>itranscoder_window_reader</code>）從解析後定位座標開始依序剖析欄位。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念</th><th>含義與有效值</th><th>預設 / 備註</th></tr></thead>
    <tbody>
      <tr><td>DefaultChar</td><td><code>std::integral</code></td><td>從滑動緩衝視窗掃描讀取的字元單位。</td><td>預設為 <code>char</code>（若為轉碼器則以其 <code>input_char_type</code> 為主）。</td></tr>
      <tr><td>dev</td><td><code>Dev&amp;&amp;</code>（<code>positioned_byte_input_device</code> 或 <code>make_itranscoder</code>）</td><td>可讀取的定位裝置。內部以 4 KiB 區塊預讀，不影響檔案搜尋游標。</td><td>支援搭配 <code>mnp::async</code> 進行可等待的定位掃描。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> 或 <code>(io_offset_value, positioned_seekdir_anchor)</code></td><td>起始座標：非負整數、<code>fpos</code>、<code>mnp::beg</code>/<code>cur</code>/<code>end</code> 或 <code>(off, sdir)</code>。</td><td>可透過 <code>off = io::pscan(f, off, x)</code> 串接連續欄位的解析。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code>（可掃描目標）</td><td>由左至右填入的可變參考或掃描操縱器。</td><td>即使內部預讀了 4 KiB，仍會傳回精確的絕對結束位移。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>傳回值：</strong>等於解析後起始位元組位置 <code>+ exact_consumed_bytes</code> 的 <code>fast_io::intfpos_t</code>（若經轉碼器，則為實際消耗的已解碼輸入位元組數）。</div>
  <div class="throws"><strong>例外：</strong>負解析座標或語法錯誤擲出 <code>parse_code::invalid</code>；提早到達 EOF 擲出 <code>parse_code::end_of_file</code>；數值或位移計算溢位擲出 <code>parse_code::overflow</code>。</div>
</div>
</div>

<h3 id="api-pfill-ptranscode">4.2 批次填充與轉碼（<code>operations::pfill</code>、<code>operations::ptranscode</code>）</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename Dev, fast_io::positioned_coordinate Pos = fast_io::intfpos_t>
inline fast_io::intfpos_t pfill(Dev &&dev, Pos pos, std::size_t byte_count,
                                std::byte value = std::byte{}) FAST_IO_HERBCEPTIONS_THROWS;

template <typename Dev, fast_io::io_offset_value Off, fast_io::positioned_seekdir_anchor Anchor>
inline fast_io::intfpos_t pfill(Dev &&dev, Off off, Anchor sdir, std::size_t byte_count,
                                std::byte value = std::byte{}) FAST_IO_HERBCEPTIONS_THROWS;

template <typename InDev, fast_io::positioned_coordinate InPos,
          typename OutDev, fast_io::positioned_coordinate OutPos, typename Engine>
inline fast_io::positioned_transcode_result
ptranscode(InDev &&in, InPos in_pos, std::size_t in_bytes,
           OutDev &&out, OutPos out_pos, Engine &&engine) FAST_IO_HERBCEPTIONS_THROWS;
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::operations</code>。原始碼：<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="5352">pfill</a>、<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="5398">ptranscode</a>。以 4 KiB 分塊填入定位位元組區段，或在兩個定位端點之間驅動 <code>bounded_transcoder</code> 轉碼引擎（<code>ptranscode</code> 對來源與目的皆提供 <code>Pos</code> 與 <code>(Off, Anchor)</code> 四組重載）。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念</th><th>含義與有效值</th><th>預設 / 備註</th></tr></thead>
    <tbody>
      <tr><td>dev / in / out</td><td><code>positioned_byte_*_device</code></td><td>來源／目標定位位元組裝置（<code>in</code> 與 <code>out</code> 可指向同一檔案互不重疊的位移區段）。</td><td>全程無游標狀態。</td></tr>
      <tr><td>pos / in_pos / out_pos / off, sdir</td><td><code>positioned_coordinate</code> 或 <code>(io_offset_value, positioned_seekdir_anchor)</code></td><td>起始座標（非負整數、<code>fpos</code>、<code>mnp::beg</code>/<code>cur</code>/<code>end</code> 或 <code>(off, sdir)</code>）。</td><td>負解析位移擲出 <code>parse_code::invalid</code>。</td></tr>
      <tr><td>byte_count / in_bytes</td><td><code>std::size_t</code></td><td>要填入或自 <code>in</code> 讀取的精確位元組數。</td><td>傳入 <code>0u</code> 為無動作並直接傳回解析後的起始位移。</td></tr>
      <tr><td>value</td><td><code>std::byte</code></td><td>寫入至 <code>[abs_offset, abs_offset + byte_count)</code> 的填充位元組值。</td><td>預設為 <code>std::byte{}</code>（<code>0x00</code>）。</td></tr>
      <tr><td>engine</td><td><code>bounded_transcoder</code></td><td>轉碼引擎（如 <code>transcoders::base64_encode{}</code>、<code>lf_to_crlf{}</code>、<code>utf_wire</code>），結束時會呼叫 <code>transcode_finish</code> 清空狀態。</td><td>結尾留有不完整碼元時擲出 <code>parse_code::invalid</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>傳回值：</strong><code>pfill</code> 傳回 <code>resolved_offset + byte_count</code>；<code>ptranscode</code> 傳回 <code>positioned_transcode_result{in_consumed, out_written, new_in_offset, new_out_offset}</code>。</div>
  <div class="throws"><strong>例外：</strong>負數位移或結尾殘缺碼元擲出 <code>parse_code::invalid</code>；<code>in</code> 於讀滿 <code>in_bytes</code> 前觸及 EOF 擲出 <code>parse_code::end_of_file</code>；位移算術溢位擲出 <code>parse_code::overflow</code>。</div>
</div>
</div>

<h3 id="api-primitives">4.3 底層定位原語（<code>pread_*</code>、<code>pwrite_*</code>、<code>scatter_p*</code>）</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
// 原始碼: include/fast_io_core_impl/operations/region/impl.h (L4421-5242)
// 每個函式均同時提供 (dev, Pos pos, ...) 與 (dev, Off off, Anchor sdir, ...) 兩套重載：
std::byte *pread_some_bytes(Dev &&dev, Pos pos, std::byte *first, std::byte *last);
std::size_t pread_some_bytes(Dev &&dev, Pos pos, void *dst, std::size_t bytes);
void pread_all_bytes(Dev &&dev, Pos pos, std::byte *first, std::byte *last);
void pread_all_bytes(Dev &&dev, Off off, Anchor sdir, void *dst, std::size_t bytes);

std::byte const *pwrite_some_bytes(Dev &&dev, Pos pos, std::byte const *first, std::byte const *last);
std::size_t pwrite_some_bytes(Dev &&dev, Pos pos, void const *src, std::size_t bytes);
void pwrite_all_bytes(Dev &&dev, Pos pos, std::byte const *first, std::byte const *last);
void pwrite_all_bytes(Dev &&dev, Off off, Anchor sdir, void const *src, std::size_t bytes);

io_scatter_status_t scatter_pread_some_bytes(Dev &&dev, Pos pos, io_scatter_t const *scatters, std::size_t n);
void scatter_pread_all_bytes(Dev &&dev, Off off, Anchor sdir, io_scatter_t const *scatters, std::size_t n);
io_scatter_status_t scatter_pwrite_some_bytes(Dev &&dev, Pos pos, io_scatter_t const *scatters, std::size_t n);
void scatter_pwrite_all_bytes(Dev &&dev, Off off, Anchor sdir, io_scatter_t const *scatters, std::size_t n);
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::operations</code>。原始碼：<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="4421">impl.h</a>。全面統一 SRP 參數順序：<code>(dev, pos_or_off_sdir, ptr, len_or_last)</code>（具型別元素重載 <code>pread_some</code>/<code>pread_all</code>/<code>pwrite_some</code>/<code>pwrite_all</code> 亦會對 <code>count * sizeof(Elem)</code> 執行乘法溢位檢查）。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念</th><th>含義與有效值</th><th>預設 / 備註</th></tr></thead>
    <tbody>
      <tr><td>dev</td><td><code>positioned_byte_input_device</code> / <code>positioned_byte_output_device</code></td><td>定位裝置或觀察器。</td><td>向量化裝置會自動依 <code>max_iov</code>（&le; 1024）分批並合併微小片段。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> 或 <code>(io_offset_value, positioned_seekdir_anchor)</code></td><td>單座標定位或雙參數 <code>(off, sdir)</code>（解析後必須 <code>&ge; 0</code>）。</td><td>永不更動裝置串流游標。</td></tr>
      <tr><td>first, last / dst, src, bytes</td><td>指標對或指標 ＋ 長度</td><td>目的或來源記憶體區間。當 <code>bytes != 0</code> 時指標不可為空。</td><td>皆會檢驗位址與整數溢位。</td></tr>
      <tr><td>scatters, n</td><td><code>io_scatter_t const*</code>, <code>std::size_t</code></td><td>長度為 <code>n</code> 的 <code>{base, len}</code> 分散描述子陣列，於解析後位元組位置連續傳輸。</td><td><code>n == 0</code> 時立即返回。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>傳回值：</strong><code>*_some</code> 傳回結束指標或實際傳輸數量；<code>scatter_*_some_*</code> 傳回 <code>io_scatter_status_t{position, position_in_scatter}</code>；<code>*_all*</code> 傳回 <code>void</code>。</div>
  <div class="throws"><strong>例外：</strong>負數位移或非零長度搭配空指標時擲出 <code>parse_code::invalid</code>；<code>pread_all*</code> 提早遭遇 EOF 擲出 <code>parse_code::end_of_file</code>；算術溢位擲出 <code>parse_code::overflow</code>。</div>
</div>
</div>

<h2 id="anchors">5. 基準錨點與座標型別（<code>mnp::beg</code> / <code>cur</code> / <code>end</code> 與 <code>seek_*</code>）</h2>
<p>除了非負整數之外，所有 <code>P</code> 模型操作皆可經由 <a class="src" data-src="include/fast_io_core_impl/concepts/type.h" data-line="166">concepts/type.h</a> 與 <a class="src" data-src="share/fast_io/fast_io_inc/core.inc" data-line="381">core.inc</a> 傳入相對檔頭、目前游標或檔尾的基準座標：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>寫法（單座標 / 雙參數）</th><th>語義與約束</th><th>游標與錯誤行為</th></tr></thead>
  <tbody>
    <tr><td>非負整數 <code>n</code> 或 <code>mnp::beg(n)</code> / <code>(off, seek_beg)</code></td><td>相對於檔案開頭 <code>0</code>（等價於 <code>fast_io::fpos(n, seek_beg)</code>）。</td><td>編譯期負數常數會被概念約束拒絕；執行期負數擲出 <code>fast_io::error</code>（相符 <code>parse_code::invalid</code>）。</td></tr>
    <tr><td><code>mnp::cur(delta)</code> 或 <code>(delta, seek_cur)</code></td><td>相對於裝置目前的串流游標 <span class="math">σ</span>。</td><td>只讀取目前 <span class="math">σ</span>，操作後串流游標<strong>保持不變</strong>；<code>σ + delta &lt; 0</code> 擲出例外。</td></tr>
    <tr><td><code>mnp::end(delta)</code> 或 <code>(delta, seek_end)</code></td><td>相對於檔案結尾（EOF）偏移 <code>delta</code>。</td><td><code>P</code> 模型可向回修補結尾（負數）或向後延伸檔案，回傳值一律為寫入後的<strong>絕對結束位移</strong>。</td></tr>
    <tr><td><code>fast_io::fpos(off, anc)</code> / <code>seekdir</code></td><td>搭配靜態 <code>seek_beg</code>/<code>seek_cur</code>/<code>seek_end</code> 或執行期列舉 <code>fast_io::seekdir</code>。</td><td>所有相關識別項均匯出於 <code>core.inc</code> 模組介面。</td></tr>
  </tbody>
</table>
</div>
<script type="text/x-code" data-lang="cpp" data-title="定位模型全形式基準位置範例 (g++ -std=c++26)">
#include <array>
#include <cstddef>
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace ops = fast_io::operations;

template <typename Pos>
concept pos_allows_neg_c = requires(Pos &p) {
	io::pprint(p, std::integral_constant<fast_io::intfpos_t, -1>{}, "x");
};

int main()
{
	fast_io::native_file pf{fast_io::io_temp};
	io::print(pf, "0123456789"); // 串流游標 σ == 10
	auto e1 = io::pprint(pf, mnp::beg(2), " 99 ");                 // 絕對 [2..6) -> 6
	auto e2 = io::pprint(pf, mnp::cur(-4), "CD");                // 10-4=6 -> [6..8), σ 維持 10
	auto e3 = io::pprint(pf, -2, fast_io::seek_end, "YZ");       // 10-2=8 -> [8..10)
	auto e4 = io::pprint(pf, fast_io::fpos(0, fast_io::seek_end), "+END"); // [10..14)
	io::print(pf, "!");                                          // 驗證 σ 仍為 10
	char fbuf[32]{};
	auto fsz = static_cast<std::size_t>(ops::pread_some(pf, 0, fbuf, fbuf + 31) - fbuf);
	int scanned{};
	auto ps = io::pscan(pf, 2, fast_io::seek_beg, scanned);

	bool p_neg_threw{};
	fast_io::intfpos_t dyn_neg{-1};
	try { (void)io::pprint(pf, dyn_neg, "x"); }
	catch (fast_io::error e) { p_neg_threw = (e == fast_io::parse_code::invalid); }

	io::println("P static_neg=", pos_allows_neg_c<fast_io::native_file>,
		" e=", e1, ",", e2, ",", e3, ",", e4,
		" buf=", std::string_view(fbuf, fsz), " pscan=", scanned, "@", ps,
		" dyn_neg=", p_neg_threw);
}
</script>
<script type="text/x-code" data-lang="text" data-title="實測輸出">
P static_neg=0 e=6,8,10,14 buf=01 99 CDYZ!END pscan=99@5 dyn_neg=1
</script>

<h2 id="verified-example">6. 已編譯驗證的 C++26 完整範例</h2>
<p>以下程式經 <code>g++ -std=c++26 -O2 -I include -pthread</code> 實際編譯並執行，驗證 <code>pprint</code>/<code>pscan</code> 的游標不變性、<code>pscan</code> 精確位元組推進、負數位移攔截、<code>pfill</code>、<code>ptranscode</code>，以及無鎖多執行緒並行定位寫入：</p>
<script type="text/x-code" data-lang="cpp" data-title="positioned_verified.cc">
#include <array>
#include <cstddef>
#include <cstdint>
#include <string>
#include <string_view>
#include <thread>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_unit/base64.h>

namespace io = fast_io::io;
namespace ops = fast_io::operations;

static_assert(fast_io::positioned_input_device<fast_io::native_file>);
static_assert(fast_io::positioned_output_device<fast_io::native_file>);
static_assert(fast_io::positioned_io_device<fast_io::native_io_observer>);
static_assert(fast_io::positioned_byte_input_device<fast_io::native_file>);
static_assert(fast_io::positioned_byte_output_device<fast_io::native_file>);
static_assert(fast_io::vectored_positioned_input_device<fast_io::posix_file>);
static_assert(fast_io::vectored_positioned_output_device<fast_io::posix_file>);
static_assert(!fast_io::region_output_device<fast_io::native_file>);

int main()
{
    fast_io::native_file f{fast_io::io_temp};

    /* 1. 串流游標停留在 5；定位操作不會改動它 */
    io::print(f, "HEAD:");
    auto const cur_before{ops::io_stream_seek_bytes(f, 0, fast_io::seekdir::cur)};

    /* 2. pprint 在位移 32 處越過 EOF 延伸檔案，同時游標仍保持為 5 */
    auto const p_end{io::pprint(f, 32, 123, " ", 4567, " ", 89, " tail")};
    auto const cur_after{ops::io_stream_seek_bytes(f, 0, fast_io::seekdir::cur)};

    /* 3. pscan 僅依掃描器耗用的位元組數推進（絕非 4 KiB 預讀區塊大小） */
    std::uint_least64_t a{}, b{}, c{};
    auto const off1{io::pscan(f, 32, a)};
    auto const off2{io::pscan(f, off1, b)};
    auto const off3{io::pscan(f, off2, c)};

    /* 4. 負數位移擲出 parse_code::invalid */
    bool neg_rejected{};
    try
    {
        (void)io::pprint(f, -1, "bad");
    }
    catch (fast_io::error e)
    {
        neg_rejected = (e == fast_io::parse_code::invalid);
    }

    /* 5. pfill + ptranscode (Base64 編碼) + 底層 pread_all_bytes */
    auto const fill_end{ops::pfill(f, 16, 8u, std::byte{'*'})};
    ops::pwrite_all_bytes(f, 64, "hello", 5u);
    auto const tr{ops::ptranscode(f, 64, 5u, f, 80, fast_io::transcoders::base64_encode{})};

    char b64_read[8]{};
    ops::pread_all_bytes(f, 80, b64_read, sizeof(b64_read));
    char stars[8]{};
    ops::pread_all_bytes(f, 16, stars, sizeof(stars));

    /* 6. 不相交的無鎖多執行緒並行定位寫入 */
    {
        std::jthread t1([&] { (void)io::pprint(f, 128, "SLOT1=", 10); });
        std::jthread t2([&] { (void)io::pprint(f, 160, "SLOT2=", 20); });
    }
    char s1[8]{}, s2[8]{};
    ops::pread_all_bytes(f, 128, s1, 8u);
    ops::pread_all_bytes(f, 160, s2, 8u);

    io::println("cursor_before=", cur_before, " cursor_after=", cur_after, " pprint_end=", p_end);
    io::println("pscan_vals=", a, ",", b, ",", c, " offsets=", off1, ",", off2, ",", off3);
    io::println("neg_rejected=", neg_rejected, " pfill_end=", fill_end,
                " fill=", std::string_view(stars, sizeof(stars)));
    io::println("ptranscode: in=", tr.in_consumed, " out=", tr.out_written,
                " new_in=", tr.new_in_offset, " new_out=", tr.new_out_offset,
                " b64=", std::string_view(b64_read, sizeof(b64_read)));
    io::println("parallel_slots: ", std::string_view(s1, 8), " | ", std::string_view(s2, 8));
    return 0;
}
</script>
<script type="text/x-code" data-lang="text" data-title="實測輸出結果 (g++ 15.2.0 -std=c++26 -O2)">
cursor_before=5 cursor_after=5 pprint_end=48
pscan_vals=123,4567,89 offsets=35,40,43
neg_rejected=1 pfill_end=24 fill=********
ptranscode: in=5 out=8 new_in=69 new_out=88 b64=aGVsbG8=
parallel_slots: SLOT1=10 | SLOT2=20
</script>
<p>亦可參考非同步定位檔案範例 <a class="src" data-src="examples/0044.async/positioned_file.cc" data-line="1">positioned_file.cc</a> 與跨模型綜合比較範例 <a class="src" data-src="examples/0044.async/stream_positioned_region_models.cc" data-line="1">stream_positioned_region_models.cc</a>。</p>
`
});
