FIO.page('zh-TW', 'transmit', {
  title: 'transmit：跨模型 9 路傳輸',
  lead: '無須經過中介使用者空間緩衝區，即可在 Stream（S）、Positioned（P）與 Region（R）三種 I/O 模型的任意組合之間直接傳輸資料；統一採用「輸入在前、輸出在後」的參數順序，並提供 _some / _all 限量多載與透明的 async / parallel 排程。',
  badges: [
    { kind: 'info', text: '3 × 3 = 9 種模型組合' },
    { kind: 'ok', text: 'transmit / _some / _all' }
  ],
  html: String.raw`
<div class="callout note"><strong>在應用程式中使用 fast_io？</strong>請參閱使用者指南：<a href="#/tut-copy">在裝置之間高速複製</a></div>
<h2 id="overview">1. 跨模型資料傳輸架構</h2>
<p><code>fast_io::io</code> 不會強迫所有複製操作都先經過帶緩衝的串流或使用者空間暫存容器，而是在三大 I/O 模型（<a href="#/architecture">系統架構</a>）之間直接提供完整的 <strong>3 × 3 傳輸矩陣</strong>：</p>
<ul>
  <li><strong>Stream（<code>S</code>）</strong>：循序前向游標（<code>stream_input_device</code> / <code>stream_output_device</code>）。支援直到 EOF 的零額外配置 <code>transmit</code>、至多 <code>bytes</code> 位元組的 <code>transmit_some</code>，以及精確要求 <code>bytes</code> 位元組的 <code>transmit_all</code>。</li>
  <li><strong>Positioned（<code>P</code>）</strong>：使用有號檔案位移量 <code>intfpos_t</code>（<code>positioned_byte_input_device</code> / <code>positioned_byte_output_device</code>），直接透過系統呼叫層級的定位讀寫傳輸，不會更動核心檔案游標狀態。</li>
  <li><strong>Region（<code>R</code>）</strong>：在有界記憶體或 mmap 視窗內以 <code>std::size_t</code> 位移量定址（<code>region_byte_input_device</code> / <code>region_byte_output_device</code>）。</li>
</ul>

<div class="callout warn">
  <p class="callout-title">公開 <code>io::*transmit*</code> 與底層 <code>operations::transmit_*</code> 的參數順序差異</p>
  <p><code>fast_io::io</code> 中所有公開傳輸函式（以及 C++20 模組 <a class="src" data-src="share/fast_io/fast_io_inc/io.inc" data-line="30">io.inc</a>）皆採用<strong>輸入在前、輸出在後</strong>（與函式名稱前綴一致，例如 <code>sptransmit(in_s, out_p, out_offset)</code> 表示從 <code>S</code> 傳向 <code>P</code>）。相對地，<code>fast_io::operations</code> 底下的低階實作原語（<code>transmit_until_eof(out, in)</code>、<code>transmit_some(out, in, count)</code>、<code>transmit_all(out, in, count)</code>）則與其他內部 <code>operations::</code> 函式相同，採取<strong>輸出在前、輸入在後</strong>。</p>
</div>

<h2 id="interactive-matrix">2. 互動式 9 路傳輸矩陣探索器</h2>
<p>點選任意來源模型（<code>S</code> / <code>P</code> / <code>R</code>）與目標模型（<code>S</code> / <code>P</code> / <code>R</code>），或切換 <code>mnp::async</code> / <code>mnp::parallel</code>，即可即時檢視該矩陣邊上產生的 <code>fast_io::io</code> 呼叫簽章與回傳型別。</p>
<div class="fio-widget" data-widget="spr-matrix" data-config='{"model":"stream","op":"transmit","dstModel":"region"}'></div>

<h2 id="transmit-result">3. 結果結構：<code>transmit_result</code></h2>
<p>每個同步 <code>transmit*</code> 呼叫（以及非同步共常式 <code>task&lt;transmit_result&gt;</code>）都會透過定義於 <a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/common.h" data-line="1118">common.h</a> 的精簡溢位感知結構體回報已傳輸數量。</p>

<h3 id="api-transmit-result"><code>fast_io::transmit_result</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
struct transmit_result
{
    ::fast_io::uintfpos_t transmitted{};

    inline constexpr bool is_overflowed() noexcept
    {
        constexpr auto mxval{::std::numeric_limits<::fast_io::uintfpos_t>::max()};
        return transmitted == mxval;
    }
};
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io</code>。原始碼位置：<a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/common.h" data-line="1118">common.h</a>（L1360 提供可列印格式化實作）。</p>
  <table class="params">
    <thead><tr><th>成員</th><th>型別</th><th>含義與語意</th><th>備註</th></tr></thead>
    <tbody>
      <tr><td><code>transmitted</code></td><td><code>::fast_io::uintfpos_t</code></td><td>成功傳輸至目標端的元素數（串流單元）或位元組數（<code>P</code>/<code>R</code> 模型及 <code>*_some</code>/<code>*_all</code>）。</td><td>當無界傳輸超出可表示上限時，會飽和停留在 <code>std::numeric_limits&lt;uintfpos_t&gt;::max()</code>。</td></tr>
      <tr><td><code>is_overflowed()</code></td><td><code>constexpr bool noexcept</code></td><td>僅於 <code>transmitted</code> 達到飽和最大值哨兵時回傳 <code>true</code>。</td><td>直接列印 <code>transmit_result</code> 時，若發生溢位會在十進位數字後方附加 <code>'+'</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>注意：</strong>位於 <a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="12014">parallel/impl.h</a> 的同步 <code>mnp::parallel</code> 串流式 <code>io::transmit</code> 特化直接回傳 <code>std::uintmax_t</code>，其餘跨模型平行傳輸與非同步共常式皆回傳 <code>transmit_result</code>。</div>
</div>
</div>

<h2 id="stream-transmit">4. 串流至串流傳輸（<code>S → S</code>）</h2>
<p>串流至串流傳輸直接連結任意相容的循序裝置配對（<code>transfer_pair&lt;I, O&gt;</code>），可運用緩衝區間直接複製、核心層級零拷貝路徑或自動字元編碼轉碼器融合（transcoder fusion）。無界 <code>io::transmit</code> 以相同單元寬度持續傳輸直到輸入 EOF；限量傳輸 <code>io::transmit_some</code> 與 <code>io::transmit_all</code> 則透過 <code>operations::transmit_bytes_some</code> / <code>transmit_bytes_all</code> 以位元組為單位執行。</p>

<h3 id="api-stream-transmit"><code>io::transmit</code>、<code>io::transmit_some</code> 與 <code>io::transmit_all</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 無界 S -> S，直到輸入 EOF（include/fast_io_freestanding_impl/async/operations.h L2220）
template <typename I, typename O>
    requires(!contains_annotation<I>() && !contains_annotation<O>() &&
             !async::details::has_async_intent<I, O> && !details::has_parallel_intent<I, O> &&
             transfer_pair<I, O>)
inline constexpr transmit_result transmit(I &&in, O &&out);

// 限量 S -> S，上限為 bytes 位元組（include/fast_io_core_impl/operations/transmitimpl/models.h L894, L917）
template <::fast_io::stream_input_device InS, ::fast_io::stream_output_device OutS>
    requires(!async::details::has_async_intent<InS, OutS> && !details::has_parallel_intent<InS, OutS>)
inline constexpr ::fast_io::transmit_result transmit_some(InS &&in_s, OutS &&out_s,
                                                          ::std::uint_least64_t bytes);

template <::fast_io::stream_input_device InS, ::fast_io::stream_output_device OutS>
    requires(!async::details::has_async_intent<InS, OutS> && !details::has_parallel_intent<InS, OutS>)
inline constexpr ::fast_io::transmit_result transmit_all(InS &&in_s, OutS &&out_s,
                                                         ::std::uint_least64_t bytes);
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::io</code>。原始碼：<code>transmit</code> 位於 <a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2220">operations.h</a>（委派至 <a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/until_eof.h" data-line="342">until_eof.h</a>）；<code>transmit_some</code> / <code>transmit_all</code> 位於 <a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="894">models.h</a>（<a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/bytes_some.h" data-line="189">bytes_some.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/bytes_all.h" data-line="104">bytes_all.h</a>）。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念</th><th>含義與有效值</th><th>預設值 / 備註</th></tr></thead>
    <tbody>
      <tr><td><code>in</code> / <code>in_s</code></td><td><code>I&amp;&amp;</code> / <code>stream_input_device</code></td><td>來源循序輸入串流。</td><td><code>transmit</code> 要求等寬單元或可融合轉碼器；<code>transmit_some</code>/<code>_all</code> 以位元組為單位操作。</td></tr>
      <tr><td><code>out</code> / <code>out_s</code></td><td><code>O&amp;&amp;</code> / <code>stream_output_device</code></td><td>目標循序輸出串流。</td><td><code>io::transmit</code> 透過 <code>basic_output_operation_guard</code> 封裝 <code>out</code>，僅於成功時結清具擁有權的暫時物件。</td></tr>
      <tr><td><code>bytes</code></td><td><code>std::uint_least64_t</code></td><td>最大（<code>transmit_some</code>）或精確必須傳輸的（<code>transmit_all</code>）位元組數。</td><td><code>transmit_some</code> 遇到 EOF 會正常提前結束；<code>transmit_all</code> 不足 <code>bytes</code> 位元組則擲出例外。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong><code>fast_io::transmit_result</code>，記錄成功傳輸的單元數或位元組數。</div>
  <div class="throws"><strong>例外：</strong>底層 I/O 失敗時擲出 <code>fast_io::error</code>（或 Herbceptions <code>std::error</code>）；<code>transmit_all</code> 於到達 EOF 且不足 <code>bytes</code> 位元組時額外擲出 <code>parse_code::end_of_file</code>。</div>
</div>
</div>

<h2 id="nine-way-matrix">5. 完整 9 路跨模型矩陣（<code>S</code> / <code>P</code> / <code>R</code>）</h2>
<p><a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="939">models.h</a> 中的每一條非 <code>S→S</code> 傳輸邊皆以雙字母前綴編碼來源模型與目標模型（<code>sp</code>、<code>sr</code>、<code>ps</code>、<code>pp</code>、<code>pr</code>、<code>rs</code>、<code>rp</code>、<code>rr</code>）。所有同步多載皆受 <code>!has_async_intent&lt;In, Out&gt; &amp;&amp; !has_parallel_intent&lt;In, Out&gt;</code> 約束，確保與非同步或平行意圖之間絕無多載歧義：</p>

<div class="table-wrap">
  <table>
    <thead><tr><th>組合</th><th>無界 / 直到上限</th><th>2 參數 / 3 參數簡寫多載</th><th>限量 <code>_some</code> 與 <code>_all</code></th><th>計數型別</th></tr></thead>
    <tbody>
      <tr><td><code>S → S</code></td><td><code>transmit(in, out)</code></td><td>—</td><td><code>transmit_some</code> / <code>transmit_all</code></td><td><code>uint_least64_t</code></td></tr>
      <tr><td><code>S → P</code></td><td><code>sptransmit(in_s, out_p, out_pos = 0)</code></td><td>另支援 <code>(in_s, out_p, out_off, out_sdir)</code></td><td><code>sptransmit_some</code> / <code>sptransmit_all</code></td><td><code>uint_least64_t</code></td></tr>
      <tr><td><code>S → R</code></td><td><code>srtransmit(in_s, out_r, out_pos = 0u)</code></td><td>另支援 <code>(in_s, out_r, out_off, out_sdir)</code></td><td><code>srtransmit_some</code> / <code>srtransmit_all</code></td><td><code>std::size_t</code></td></tr>
      <tr><td><code>P → S</code></td><td><code>pstransmit(in_p, in_pos, out_s)</code></td><td>2 參數版（<code>0</code>）與 <code>(in_p, in_off, in_sdir, out_s)</code></td><td><code>pstransmit_some</code> / <code>pstransmit_all</code></td><td><code>uint_least64_t</code></td></tr>
      <tr><td><code>P → P</code></td><td><code>pptransmit(in_p, in_pos, out_p, out_pos = 0)</code></td><td>2/3 參數版 + 單/雙側 <code>(Off, Anchor)</code></td><td><code>pptransmit_some</code> / <code>pptransmit_all</code></td><td><code>uint_least64_t</code></td></tr>
      <tr><td><code>P → R</code></td><td><code>prtransmit(in_p, in_pos, out_r, out_pos = 0u)</code></td><td>2/3 參數版 + 單/雙側 <code>(Off, Anchor)</code></td><td><code>prtransmit_some</code> / <code>prtransmit_all</code></td><td><code>std::size_t</code></td></tr>
      <tr><td><code>R → S</code></td><td><code>rstransmit(in_r, in_pos, out_s)</code></td><td>2 參數版（<code>0u</code>）與 <code>(in_r, in_off, in_sdir, out_s)</code></td><td><code>rstransmit_some</code> / <code>rstransmit_all</code></td><td><code>std::size_t</code></td></tr>
      <tr><td><code>R → P</code></td><td><code>rptransmit(in_r, in_pos, out_p, out_pos = 0)</code></td><td>2/3 參數版 + 單/雙側 <code>(Off, Anchor)</code></td><td><code>rptransmit_some</code> / <code>rptransmit_all</code></td><td><code>std::size_t</code></td></tr>
      <tr><td><code>R → R</code></td><td><code>rrtransmit(in_r, in_pos, out_r, out_pos = 0u)</code></td><td>2 參數、<code>(in_r, out_r, out_pos)</code> 與 <code>(Off, Anchor)</code></td><td><code>rrtransmit_some</code> / <code>rrtransmit_all</code>（含 3 參數版）</td><td><code>std::size_t</code></td></tr>
    </tbody>
  </table>
</div>

<h3 id="api-s-to-pr">從 Stream 出發：<code>sptransmit*</code> 與 <code>srtransmit*</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// S -> P (models.h: 整數 / fpos / mnp::{beg,cur,end} 或 (out_off, out_sdir))
template <stream_input_device InS, positioned_byte_output_device OutP, fast_io::positioned_coordinate OutPos>
inline constexpr transmit_result sptransmit(InS &&in_s, OutP &&out_p, OutPos out_pos);
template <stream_input_device InS, positioned_byte_output_device OutP>
inline constexpr transmit_result sptransmit(InS &&in_s, OutP &&out_p); // out_offset = 0
template <stream_input_device InS, positioned_byte_output_device OutP, typename OutOff, typename OutAnchor>
    requires(fast_io::positioned_seekdir_anchor<OutOff, OutAnchor>)
inline constexpr transmit_result sptransmit(InS &&in_s, OutP &&out_p, OutOff out_off, OutAnchor out_sdir);

template <stream_input_device InS, positioned_byte_output_device OutP, fast_io::positioned_coordinate OutPos>
inline constexpr transmit_result sptransmit_some(InS &&in_s, OutP &&out_p, OutPos out_pos, std::uint_least64_t bytes);
template <stream_input_device InS, positioned_byte_output_device OutP, typename OutOff, typename OutAnchor>
    requires(fast_io::positioned_seekdir_anchor<OutOff, OutAnchor>)
inline constexpr transmit_result sptransmit_some(InS &&in_s, OutP &&out_p, OutOff out_off, OutAnchor out_sdir, std::uint_least64_t bytes);

template <stream_input_device InS, positioned_byte_output_device OutP, fast_io::positioned_coordinate OutPos>
inline constexpr transmit_result sptransmit_all(InS &&in_s, OutP &&out_p, OutPos out_pos, std::uint_least64_t bytes);
template <stream_input_device InS, positioned_byte_output_device OutP, typename OutOff, typename OutAnchor>
    requires(fast_io::positioned_seekdir_anchor<OutOff, OutAnchor>)
inline constexpr transmit_result sptransmit_all(InS &&in_s, OutP &&out_p, OutOff out_off, OutAnchor out_sdir, std::uint_least64_t bytes);

// S -> R (models.h: 整數 / fpos / mnp::{beg,end} 或 (out_off, out_sdir)；cur 於編譯期拒絕)
template <stream_input_device InS, region_byte_output_device OutR, fast_io::region_coordinate OutPos>
inline constexpr transmit_result srtransmit(InS &&in_s, OutR &&out_r, OutPos out_pos);
template <stream_input_device InS, region_byte_output_device OutR>
inline constexpr transmit_result srtransmit(InS &&in_s, OutR &&out_r); // out_offset = 0u
template <stream_input_device InS, region_byte_output_device OutR, typename OutOff, typename OutAnchor>
    requires(fast_io::region_seekdir_anchor<OutOff, OutAnchor>)
inline constexpr transmit_result srtransmit(InS &&in_s, OutR &&out_r, OutOff out_off, OutAnchor out_sdir);

template <stream_input_device InS, region_byte_output_device OutR, fast_io::region_coordinate OutPos>
inline constexpr transmit_result srtransmit_some(InS &&in_s, OutR &&out_r, OutPos out_pos, std::size_t bytes);
template <stream_input_device InS, region_byte_output_device OutR, typename OutOff, typename OutAnchor>
    requires(fast_io::region_seekdir_anchor<OutOff, OutAnchor>)
inline constexpr transmit_result srtransmit_some(InS &&in_s, OutR &&out_r, OutOff out_off, OutAnchor out_sdir, std::size_t bytes);

template <stream_input_device InS, region_byte_output_device OutR, fast_io::region_coordinate OutPos>
inline constexpr transmit_result srtransmit_all(InS &&in_s, OutR &&out_r, OutPos out_pos, std::size_t bytes);
template <stream_input_device InS, region_byte_output_device OutR, typename OutOff, typename OutAnchor>
    requires(fast_io::region_seekdir_anchor<OutOff, OutAnchor>)
inline constexpr transmit_result srtransmit_all(InS &&in_s, OutR &&out_r, OutOff out_off, OutAnchor out_sdir, std::size_t bytes);
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::io</code>。原始碼：<a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="999">models.h</a>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念</th><th>含義與有效值</th><th>預設值 / 備註</th></tr></thead>
    <tbody>
      <tr><td><code>in_s</code></td><td><code>stream_input_device</code></td><td>要循序讀取的來源串流。</td><td>對於 <code>srtransmit</code>，讀取會在輸入 EOF 或目標區間 <code>[resolved_out_offset, size)</code> 填滿時停止。</td></tr>
      <tr><td><code>out_p</code> / <code>out_r</code></td><td><code>positioned_byte_output_device</code> / <code>region_byte_output_device</code></td><td>支援定位寫入的檔案或有界記憶體 / mmap 區域目標。</td><td>目標端須支援原始位元組寫入。</td></tr>
      <tr><td><code>out_pos / out_off, out_sdir</code></td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> 或 <code>(Off, Anchor)</code></td><td>目標端起始座標：<code>P</code> 支援 <code>beg</code>/<code>cur</code>/<code>end</code>；<code>R</code> 僅支援 <code>beg</code>/<code>end</code>（<code>cur</code> 禁編）。</td><td>2 參數無界多載預設 <code>0</code> / <code>0u</code>；<code>_some</code> 與 <code>_all</code> 須明確傳入。</td></tr>
      <tr><td><code>bytes</code></td><td><code>std::uint_least64_t</code>（<code>S→P</code>）/ <code>std::size_t</code>（<code>S→R</code>）</td><td><code>_some</code> 的最大上限或 <code>_all</code> 的精確需求位元組數。</td><td><code>srtransmit_all</code> 亦會驗證解析後 <code>out_offset + bytes</code> 不超過目標 region 容量。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong><code>fast_io::transmit_result</code>，記錄已寫入的總位元組數。</div>
  <div class="throws"><strong>例外：</strong>串流或裝置失敗、解析座標無效、<code>R end(+n)</code> 越界或 <code>_all</code> 提早遇到 EOF 時擲出 <code>fast_io::error</code>。</div>
</div>
</div>

<h3 id="api-p-to-spr">從 Positioned 出發：<code>pstransmit*</code>、<code>pptransmit*</code> 與 <code>prtransmit*</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// P -> S (models.h: Pos 或 (in_off, in_sdir)；2 參數多載預設 in_pos = 0)
template <positioned_byte_input_device InP, fast_io::positioned_coordinate InPos, stream_output_device OutS>
inline constexpr transmit_result pstransmit(InP &&in_p, InPos in_pos, OutS &&out_s);
template <positioned_byte_input_device InP, stream_output_device OutS>
inline constexpr transmit_result pstransmit(InP &&in_p, OutS &&out_s);
template <positioned_byte_input_device InP, typename InOff, typename InAnchor, stream_output_device OutS>
    requires(fast_io::positioned_seekdir_anchor<InOff, InAnchor>)
inline constexpr transmit_result pstransmit(InP &&in_p, InOff in_off, InAnchor in_sdir, OutS &&out_s);
// _some / _all 均接收 (in_p, in_pos, out_s, bytes) 或 (in_p, in_off, in_sdir, out_s, bytes)

// P -> P (models.h: 單側或雙側端點皆可接收 Pos 或 (Off, Anchor))
template <positioned_byte_input_device InP, fast_io::positioned_coordinate InPos,
          positioned_byte_output_device OutP, fast_io::positioned_coordinate OutPos>
inline constexpr transmit_result pptransmit(InP &&in_p, InPos in_pos, OutP &&out_p, OutPos out_pos);
template <positioned_byte_input_device InP, positioned_byte_output_device OutP>
inline constexpr transmit_result pptransmit(InP &&in_p, OutP &&out_p); // 0 -> 0（含 3 參數預設多載）
// 以及在 in_p、out_p 或雙側疊加 (Off, Anchor) 的 pptransmit / _some / _all

// P -> R (models.h: P 支援 beg/cur/end；R 僅支援 beg/end)
template <positioned_byte_input_device InP, fast_io::positioned_coordinate InPos,
          region_byte_output_device OutR, fast_io::region_coordinate OutPos>
inline constexpr transmit_result prtransmit(InP &&in_p, InPos in_pos, OutR &&out_r, OutPos out_pos);
template <positioned_byte_input_device InP, region_byte_output_device OutR>
inline constexpr transmit_result prtransmit(InP &&in_p, OutR &&out_r); // 0 -> 0u（含 3 參數預設多載）
// 以及在 in_p、out_r 或雙側疊加 (Off, Anchor) 的 prtransmit / _some / _all
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::io</code>。原始碼：<a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="1148">models.h</a>。定位讀取絕不會更改底層檔案的循序游標位置。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念</th><th>含義與有效值</th><th>預設值 / 備註</th></tr></thead>
    <tbody>
      <tr><td><code>in_p</code></td><td><code>positioned_byte_input_device</code></td><td>支援定位讀取的來源裝置。</td><td>2 參數與 <code>(in_p, out, out_pos)</code> 3 參數簡寫預設 <code>in_pos = 0</code>。</td></tr>
      <tr><td><code>in_pos / in_off, in_sdir</code></td><td><code>positioned_coordinate</code> 或 <code>(Off, Anchor)</code></td><td><code>in_p</code> 內的來源座標（<code>beg</code>/<code>cur</code>/<code>end</code>）。</td><td>明確來源座標、<code>_some</code> 與 <code>_all</code> 版本均為必填。</td></tr>
      <tr><td><code>out_s</code> / <code>out_p</code> / <code>out_r</code></td><td><code>stream</code> / <code>positioned</code> / <code>region</code> 位元組輸出</td><td>目標寫入端點。</td><td><code>P→P</code> 與 <code>P→R</code> 省略 <code>out_pos</code> 時預設目標起點 <code>0</code> / <code>0u</code>。</td></tr>
      <tr><td><code>out_pos / out_off, out_sdir</code></td><td><code>positioned_coordinate</code>（<code>P</code>）/ <code>region_coordinate</code>（<code>R</code>）或 <code>(Off, Anchor)</code></td><td>目標端座標（<code>P</code> 允許 <code>cur</code>，<code>R</code> 禁編 <code>cur</code>）。</td><td>4 參數及以上無界與所有 <code>_some</code>/<code>_all</code> 須明確傳入。</td></tr>
      <tr><td><code>bytes</code></td><td><code>std::uint_least64_t</code> / <code>std::size_t</code></td><td>最大上限（<code>_some</code>）或精確要求位元組數（<code>_all</code>）。</td><td><code>prtransmit_all</code> 會同時驗證來源可讀資料與解析後目標 region 邊界。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong><code>fast_io::transmit_result</code>。</div>
  <div class="throws"><strong>例外：</strong>OS I/O 失敗、無效解析座標、目標 region 越界或 <code>_all</code> 提早遇到 EOF 時擲出 <code>fast_io::error</code>。</div>
</div>
</div>

<h3 id="api-r-to-spr">從 Region 出發：<code>rstransmit*</code>、<code>rptransmit*</code> 與 <code>rrtransmit*</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// R -> S (models.h: Pos 或 (in_off, in_sdir)，支援 beg/end；cur 於編譯期拒絕)
template <region_byte_input_device InR, fast_io::region_coordinate InPos, stream_output_device OutS>
inline constexpr transmit_result rstransmit(InR &&in_r, InPos in_pos, OutS &&out_s);
template <region_byte_input_device InR, stream_output_device OutS>
inline constexpr transmit_result rstransmit(InR &&in_r, OutS &&out_s); // in_offset = 0u
template <region_byte_input_device InR, typename InOff, typename InAnchor, stream_output_device OutS>
    requires(fast_io::region_seekdir_anchor<InOff, InAnchor>)
inline constexpr transmit_result rstransmit(InR &&in_r, InOff in_off, InAnchor in_sdir, OutS &&out_s);
// _some / _all 均接收 (in_r, in_pos, out_s, bytes) 或 (in_r, in_off, in_sdir, out_s, bytes)

// R -> P (models.h: R 支援 beg/end；P 支援 beg/cur/end)
template <region_byte_input_device InR, fast_io::region_coordinate InPos,
          positioned_byte_output_device OutP, fast_io::positioned_coordinate OutPos>
inline constexpr transmit_result rptransmit(InR &&in_r, InPos in_pos, OutP &&out_p, OutPos out_pos);
template <region_byte_input_device InR, positioned_byte_output_device OutP>
inline constexpr transmit_result rptransmit(InR &&in_r, OutP &&out_p); // 0u -> 0（含 3 參數預設多載）
// 以及在 in_r、out_p 或雙側疊加 (Off, Anchor) 的 rptransmit / _some / _all

// R -> R (models.h: 雙側支援 beg/end 之 Pos 或 (Off, Anchor)，保留 2/3 參數簡寫)
template <region_byte_input_device InR, fast_io::region_coordinate InPos,
          region_byte_output_device OutR, fast_io::region_coordinate OutPos>
inline constexpr transmit_result rrtransmit(InR &&in_r, InPos in_pos, OutR &&out_r, OutPos out_pos);
template <region_byte_input_device InR, region_byte_output_device OutR>
inline constexpr transmit_result rrtransmit(InR &&in_r, OutR &&out_r); // 0u -> 0u
template <region_byte_input_device InR, region_byte_output_device OutR, fast_io::region_coordinate OutPos>
inline constexpr transmit_result rrtransmit(InR &&in_r, OutR &&out_r, OutPos out_pos); // in_offset = 0u
// 以及 _some / _all 的 3 參數 (in_r, out_r, bytes)、4/5 參數 Pos 與 (Off, Anchor) 多載
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::io</code>。原始碼：<a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="1657">models.h</a>。請注意 <code>rrtransmit*</code> 額外提供 3 參數簡寫形式（<code>(in_r, out_r, out_pos)</code> / <code>(in_r, out_r, out_off, out_sdir)</code> / <code>(in_r, out_r, bytes)</code>），整塊區域複製時不需重複撰寫 <code>0u, 0u</code>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念</th><th>含義與有效值</th><th>預設值 / 備註</th></tr></thead>
    <tbody>
      <tr><td><code>in_r</code></td><td><code>region_byte_input_device</code></td><td>來源有界記憶體或 mmap 區域。</td><td>可讀區間為 <code>[resolved_in_offset, region_size)</code>。</td></tr>
      <tr><td><code>in_pos / in_off, in_sdir</code></td><td><code>region_coordinate</code> 或 <code>(Off, Anchor)</code></td><td><code>in_r</code> 內部的來源座標（<code>beg</code> 或非正 <code>end</code>；<code>cur</code> 禁編）。</td><td>2 參數與 3 參數簡寫省略此參數並預設為 <code>0u</code>。</td></tr>
      <tr><td><code>out_s</code> / <code>out_p</code> / <code>out_r</code></td><td><code>stream</code> / <code>positioned</code> / <code>region</code> 位元組輸出</td><td>目標寫入端點。</td><td><code>rrtransmit</code> 會自動取 <code>min(來源剩餘, 目標剩餘)</code> 位元組，不越出 <code>out_r</code> 邊界。</td></tr>
      <tr><td><code>out_pos / out_off, out_sdir</code></td><td><code>positioned_coordinate</code>（<code>P</code>）/ <code>region_coordinate</code>（<code>R</code>）或 <code>(Off, Anchor)</code></td><td>目標端座標（<code>P</code> 允許 <code>cur</code>，<code>R</code> 禁編 <code>cur</code>）。</td><td>省略的 2 參數與 3 參數多載預設 <code>0</code> / <code>0u</code>。</td></tr>
      <tr><td><code>bytes</code></td><td><code>std::size_t</code></td><td>最大上限位元組數（<code>_some</code>）或精確要求位元組數（<code>_all</code>）。</td><td>若來源剩餘位元組（或 <code>R→R</code> 下目標剩餘空間）嚴格小於 <code>bytes</code>，<code>_all</code> 即失敗。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong><code>fast_io::transmit_result</code>。</div>
  <div class="throws"><strong>例外：</strong>目標寫入失敗或 <code>_all</code> 無法滿足精確 <code>bytes</code> 時擲出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="indicators">6. 非同步、平行與轉碼器融合</h2>
<p>只要使用 <code>mnp::async</code>（<a href="#/sync-async">同步與非同步</a>）或 <code>mnp::parallel</code>（<a href="#/parallel">平行執行</a>）包裝任一端或兩端裝置，即可將全部 9 路傳輸一致對應至對應的執行模型：</p>
<ul>
  <li><strong>非同步 <code>io::transmit</code> 與 9 路共常式</strong>：附加 <code>mnp::async</code> 時分派至 <a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2277">operations.h</a>（<code>S→S</code>）與 <a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="4400">positioned_region.h</a>（完整 9 路回傳 <code>task&lt;transmit_result&gt;</code>，其中 <code>rrtransmit*</code> 採用 <code>auto</code> 共常式推導）。</li>
  <li><strong>轉碼器融合</strong>：如 <a class="src" data-src="examples/0044.async/transmit.cc" data-line="1">examples/0044.async/transmit.cc</a> 所示，將 <code>make_itranscoder</code> 與 <code>make_otranscoder</code> 串入 <code>io::transmit(mnp::async(in), mnp::async(std::move(out)))</code> 可將轉碼直接融合進傳輸迴圈。</li>
  <li><strong>平行與混合非同步×平行</strong>：以 <code>mnp::parallel(pool, dev)</code> 包裝裝置會進入 <a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="12014">parallel/impl.h</a>；若一端為 <code>mnp::async</code> 而另一端為 <code>mnp::parallel</code>，則會路由至 <a class="src" data-src="include/fast_io_hosted/async/parallel_coro.h" data-line="1910">parallel_coro.h</a>（回傳 <code>task&lt;transmit_result&gt;</code>）。</li>
</ul>

<h2 id="examples">7. 編譯與實測範例</h2>
<p>程式庫既有參考範例：<a class="src" data-src="examples/0012.transmit/transmit.cc" data-line="1">0012.transmit/transmit.cc</a>（基礎串流傳輸）與 <a class="src" data-src="examples/0044.async/transmit.cc" data-line="1">0044.async/transmit.cc</a>（非同步串流與轉碼融合）。以下為涵蓋全部 9 條矩陣路徑與 <code>async × parallel</code> 混合 <code>rrtransmit</code> 的獨立 C++26 實測程式（GCC 15.2.0 實測）：</p>

<script type="text/x-code" data-lang="cpp" data-title="9 路跨模型傳輸與 async×parallel 實測程式（C++26）">
#include <array>
#include <cstddef>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

int main()
{
    namespace io = fast_io::io;
    namespace mnp = fast_io::mnp;

    char const src_txt[]{"0123456789ABCDEF"};
    // 1. S -> S: transmit_some, transmit_all, transmit (until EOF)
    {
        fast_io::ibuffer_view in_s{src_txt, src_txt + 16};
        char out_buf[32]{};
        fast_io::obuffer_view out_s{out_buf, out_buf + sizeof(out_buf)};
        auto r_some = io::transmit_some(in_s, out_s, 4);
        auto r_all  = io::transmit_all(in_s, out_s, 6);
        auto r_eof  = io::transmit(in_s, out_s);
        io::println("SS: some=", r_some, " all=", r_all, " eof=", r_eof,
                    " out=", std::string_view{out_buf, 16});
    }

    // 2-9. 跨模型矩陣 (S->P, S->R, P->S, P->P, P->R, R->S, R->P, R->R)
    fast_io::native_file p1{fast_io::io_temp};
    fast_io::native_file p2{fast_io::io_temp};
    std::array<char, 16> r1{}, r2{};
    fast_io::ioregion_view reg1{r1.data(), r1.size()};
    fast_io::ioregion_view reg2{r2.data(), r2.size()};

    fast_io::ibuffer_view in_sp{src_txt, src_txt + 16};
    auto sp = io::sptransmit(in_sp, p1, 0);

    fast_io::ibuffer_view in_sr{src_txt, src_txt + 16};
    auto sr = io::srtransmit_all(in_sr, reg1, 0u, 16u);

    char ps_buf[16]{};
    fast_io::obuffer_view out_ps{ps_buf, ps_buf + 16};
    auto ps = io::pstransmit_some(p1, 4, out_ps, 8);

    auto pp = io::pptransmit_all(p1, 0, p2, 0, 16);
    auto pr = io::prtransmit_all(p2, 2, reg2, 0u, 8u);

    char rs_buf[16]{};
    fast_io::obuffer_view out_rs{rs_buf, rs_buf + 16};
    auto rs = io::rstransmit(reg1, 8u, out_rs);

    auto rp = io::rptransmit_some(reg1, 0u, p2, 32, 6);

    std::array<std::byte, 4096> big_src{}, big_dst{};
    big_src.fill(std::byte{0x5Au});
    fast_io::byte_iregion_view bsrc{big_src.data(), big_src.size()};
    fast_io::byte_ioregion_view bdst{big_dst.data(), big_dst.size()};
    fast_io::parallel::work_stealing_pool pool{2u};
    auto rr_sync = io::rrtransmit_all(reg1, 0u, reg2, 8u, 8u);
    auto rr_ap   = io::rrtransmit(mnp::async(bsrc), mnp::parallel(pool, bdst)).get();

    io::println("SP=", sp, " SR=", sr, " PS=", ps, " PP=", pp);
    io::println("PR=", pr, " RS=", rs, " RP=", rp, " RR_sync=", rr_sync, " RR_ap=", rr_ap);
    io::println("overflowed=", rr_ap.is_overflowed(), " rs_out=", std::string_view{rs_buf, 8});
}
</script>
<script type="text/x-code" data-lang="text" data-title="實測輸出（g++ 15.2.0 -std=c++26 -O2）">
SS: some=4 all=6 eof=6 out=0123456789ABCDEF
SP=16 SR=16 PS=8 PP=16
PR=8 RS=8 RP=6 RR_sync=8 RR_ap=4096
overflowed=0 rs_out=89ABCDEF
</script>
`
});
