FIO.page('zh-TW', 'stream', {
  title: 'S · 串流語義 (Stream I/O)',
  lead: '具備游標狀態的循序 I/O：每次讀取或寫入皆會推進隱含的共享位置 σ，在公開邊界一次性正規化為緩衝、連續記憶區、分散/聚集或互斥鎖保護的觀察器。',
  badges: [
    { kind: 'layer-stream', text: 'S · 串流模型' },
    { kind: 'info', text: '隱含游標 σ' }
  ],
  html: String.raw`
<div class="callout note"><strong>在應用程式中使用 fast_io？</strong>請參閱使用者指南：<a href="#/tut-output">使用 io::print 輸出</a> &middot; <a href="#/tut-files">開啟、讀寫與管理檔案</a></div>
<h2 id="cursor-state">1. 隱含游標狀態 (σ) 與非交換律</h2>
<p>在 <strong>Stream（串流，S）</strong> 存取模型中，呼叫端永遠不會顯式傳入位元組位移。相對地，每個端點都攜帶一份隱含的循序位置狀態 <span class="math">σ</span>——要麼是使用者記憶體中的顯式指標（例如 <a class="src" data-src="include/fast_io_core_impl/buffer_view.h" data-line="7">buffer_view.h</a> 中的 <code>begin_ptr</code> / <code>curr_ptr</code> / <code>end_ptr</code>），要麼是作業系統核心維護的檔案／管線／通訊端游標。</p>
<ul>
  <li><strong>狀態轉移律</strong>：每次串流呼叫都會將狀態轉換為 <span class="math">(device, σ) → (result, σ + Δ)</span>，下一次呼叫會自動從 <span class="math">σ + Δ</span> 接續執行。</li>
  <li><strong>非交換律與資料競爭</strong>：由於每次操作都會改變 <span class="math">σ</span>，若兩個未同步的執行緒同時對同一串流進行寫入或讀取，就會在 <span class="math">σ</span> 上發生競爭條件，甚至交錯寫入部分位元組。當需要無鎖並行存取時，請改用顯式位移的 <a href="#/positioned">Positioned (P)</a> 模型或互不相交的 <a href="#/region">Region (R)</a> 子區域切片。</li>
  <li><strong>互斥鎖序列化包裝</strong>：當多個執行緒必須共享同一循序串流（例如共用日誌檔案）時，可使用 <code>fast_io::basic_general_io_lockable_nonmovable</code> / <code>fast_io::basic_io_lockable</code>（如 <code>obuf_file_lockable</code>，<a class="src" data-src="include/fast_io_hosted/threads/mutex/impl.h" data-line="51">mutex/impl.h</a>）進行包裝。每次 <code>io::print</code>、<code>io::scan</code> 與 <code>io::transmit</code> 都會透過 <code>stream_ref_decay_lock_guard</code> 鎖定整筆紀錄的執行期間。</li>
  <li><strong>緩衝區攤銷系統呼叫</strong>：將作業系統控制代碼包裝進 <code>fast_io::basic_io_buffer</code>（<a class="src" data-src="include/fast_io_device.h" data-line="62">fast_io_device.h</a> 中的 <code>ibuf_file</code>、<code>obuf_file</code>、<code>iobuf_file</code>）即可滿足 <code>has_obuffer_basic_operations</code> / <code>has_ibuffer_basic_operations</code>，直接在 <code>curr_ptr</code> 與 <code>end_ptr</code> 之間完成小欄位格式化，並於緩衝區滿時批次系統呼叫寫出。</li>
</ul>

<h2 id="stream-concepts">2. 串流概念階層與邊界正規化</h2>
<p>每個串流高階函式都會在公開入口處透過 <code>operations::input_stream_ref</code>、<code>output_stream_ref</code> 或 <code>io_stream_ref</code>（<a class="src" data-src="include/fast_io_core_impl/operations/refs/base.h" data-line="390">refs/base.h</a>）執行<strong>僅此一次</strong>的正規化，借用可變左值或僅實例化暫時代理物件一次，隨後沿著能力晶格向下派送：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>概念 (Concept)</th><th>標頭檔</th><th>必要表達式與語義</th></tr></thead>
  <tbody>
    <tr><td><code>io::input_device</code> / <code>output_device</code> / <code>device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="35">operation.h</a></td><td>支援 <code>input_stream_ref_define(v)</code>、<code>output_stream_ref_define(v)</code> 或 <code>io_stream_ref_define(v)</code>，產生帶有 <code>input_char_type</code> / <code>output_char_type</code> 的型別觀察器。</td></tr>
    <tr><td><code>io::stream_input_device</code> / <code>stream_output_device</code> / <code>stream_io_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="446">region_io.h</a></td><td>嚴格 S 領域裝置判定條件，驗證正規化後的觀察器是否暴露 ADL 串流讀寫或 ibuffer／obuffer 基本操作。</td></tr>
    <tr><td><code>io::buffered_stream_input_device</code> / <code>buffered_stream_output_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="570">region_io.h</a></td><td>驗證完整的 ADL 指標游標與溢位／欠載鉤子（<code>ibuffer_begin/curr/end/set_curr/underflow</code> 或 <code>obuffer_* + obuffer_overflow</code>，如 <code>ibuffer_view</code>、<code>obuffer_view</code>）。</td></tr>
    <tr><td><code>borrowed_terminal_input</code> / <code>terminal_put_area</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="57">operation.h</a></td><td>證明觀察器為確切的終端記憶體區段，無隱藏重填或可恢復溢位（例如 <code>basic_ibuffer_view_ref</code>、<code>basic_obuffer_view_ref</code>）。</td></tr>
    <tr><td><code>has_ibuffer_basic_operations</code> / <code>has_obuffer_basic_operations</code></td><td><a class="src" data-src="include/fast_io_core_impl/operations/refs/input_stream.h" data-line="27">input_stream.h</a></td><td>CPO 層級的讀寫區指標介面，由 <code>print_freestanding</code>、<code>scan_explicit</code> 與 <code>basic_io_buffer</code>（<code>obuf_file</code>、<code>ibuf_file</code>）使用。</td></tr>
    <tr><td><code>readable</code> / <code>writable</code> / scatter CPOs</td><td><a class="src" data-src="include/fast_io_core_impl/operations/refs/output_stream.h" data-line="240">output_stream.h</a></td><td>涵蓋型別字元與位元組原語（<code>read_some_*</code>、<code>write_all_*</code>、<code>scatter_read_some_bytes_*</code>、<code>scatter_write_some_bytes_*</code>）。</td></tr>
    <tr><td><code>has_complete_*_stream_mutex_protocol</code></td><td><a class="src" data-src="include/fast_io_core_impl/operations/refs/mutex.h" data-line="437">mutex.h</a></td><td>編譯期無環證明，確保 <code>*_stream_mutex_ref_define</code> 與 <code>*_stream_unlocked_ref_define</code> 成對存在並保持字元型別一致直到未鎖定終端裝置。</td></tr>
  </tbody>
</table>
</div>
<div class="callout note">
  <p class="callout-title">關於 <code>basic_io_buffer</code> 與 <code>buffered_stream_output_device</code> 的差異說明</p>
  <p><code>basic_io_buffer_ref</code>（<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/output.h" data-line="266">io_buffer/output.h</a>）暴露的是 <code>obuffer_begin</code>/<code>curr</code>/<code>end</code>/<code>set_curr</code> 搭配 <code>obuffer_minimum_size_flush_prepare_define</code> 與 <code>write_all_overflow_define</code>，而非逐字元的 <code>obuffer_overflow(o, ch)</code>。因此 <code>obuf_file</code> 滿足 <code>stream_output_device</code> 與 <code>has_obuffer_basic_operations</code>，而 <code>obuffer_view</code> 則同時滿足 <code>stream_output_device</code> 與 <code>buffered_stream_output_device</code>。</p>
</div>

<h2 id="interactive-spr">3. 互動式 S · P · R 模型探索器</h2>
<p>切換不同操作、加入 <code>mnp::async</code> 或 <code>mnp::tx::*</code> 修飾器，觀察連續串流呼叫如何推進游標 <span class="math">σ</span>：</p>
<div class="fio-widget" data-widget="spr-matrix" data-config='{"model":"stream","op":"println"}'></div>

<h2 id="api-reference">4. 完整串流 API 與參數參考</h2>

<h3 id="api-print-scan">4.1 高階串流介面（<code>io::print</code>、<code>io::println</code>、<code>io::perr</code>、<code>io::perrln</code>、<code>io::scan</code>）</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T, typename... Args>
inline constexpr void print(T &&t, Args &&...args);

template <typename T, typename... Args>
inline constexpr void println(T &&t, Args &&...args);

template <typename T, typename... Args>
inline constexpr void perr(T &&t, Args &&...args);

template <typename T, typename... Args>
inline constexpr void perrln(T &&t, Args &&...args);
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::io</code>。原始碼：<a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="81">io.h</a>。依序格式化並寫出所有引數，推進輸出游標 <span class="math">σ</span>。<code>println</code> / <code>perrln</code> 會在同一筆紀錄與鎖定範圍內原子附加換行符號。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念</th><th>含義與有效值</th><th>預設 / 備註</th></tr></thead>
    <tbody>
      <tr><td>t</td><td><code>T&amp;&amp;</code>（<code>output_device</code> 或可列印負載）</td><td>目標輸出串流（例如 <code>obuf_file&amp;</code>、<code>obuffer_view&amp;</code>、<code>obuf_file_lockable&amp;</code>）。在宿主環境中，若 <code>t</code> 非裝置，<code>print</code>/<code>println</code> 預設寫入 <code>c_stdout()</code>，<code>perr</code>/<code>perrln</code> 預設寫入原生標準錯誤輸出。</td><td>受 <code>basic_output_operation_guard</code> 保護，僅於成功完成時提交旗標。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code>（<code>printable</code>）</td><td>零個或多個可列印數值或操縱器（<code>mnp::hex</code>、<code>mnp::width</code> 等）。未以 <code>mnp::os_c_str</code> 包裝的裸指標與 C 字元陣列會在編譯期被拒絕。</td><td><code>println</code> 傳入空參數列時僅輸出 <code>'\n'</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>傳回值：</strong>同步呼叫傳回 <code>void</code>；搭配 <code>mnp::async</code> 包裝時傳回 <code>fast_io::async::task&lt;void&gt;</code>（<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2241">async/operations.h</a>）。</div>
  <div class="throws"><strong>例外：</strong>底層系統呼叫或裝置寫入失敗時擲出 <code>fast_io::error</code>（在 <code>-fherbceptions</code> 下為 <code>std::error</code>）；若超越 <code>terminal_put_area</code>（如 <code>obuffer_view</code>）容量上限則會終止程式。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename input, typename... Args>
inline constexpr void scan(input &&in, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::io</code>。原始碼：<a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="792">io.h</a>。從目前輸入游標 <span class="math">σ</span> 開始循序剖析各欄位，並僅依實際耗用的字元數推進 <span class="math">σ</span>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念</th><th>含義與有效值</th><th>預設 / 備註</th></tr></thead>
    <tbody>
      <tr><td>in</td><td><code>input&amp;&amp;</code>（<code>input_device</code> 或可掃描目標）</td><td>輸入串流物件（<code>ibuffer_view&amp;</code>、<code>ibuf_file&amp;</code>、<code>iobuf_file&amp;</code>、<code>basic_itranscoder</code>）。在宿主環境省略裝置引數時預設自 <code>c_stdin()</code> 掃描。</td><td>游標 <span class="math">σ</span> 只隨掃描器實際取用的字元前進。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code>（可掃描參考或操縱器）</td><td>可寫入的目標變數參考（整數、浮點數、字串、<code>mnp::line_get</code>、<code>mnp::skip</code> 等）。</td><td>由左至右依序完成解析。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>傳回值：</strong><code>void</code>（並非 <code>bool</code>）。搭配 <code>mnp::async</code> 時傳回 <code>fast_io::async::task&lt;void&gt;</code>。</div>
  <div class="throws"><strong>例外：</strong>若在讀取必要欄位前到達檔尾則擲出 <code>fast_io::parse_code::end_of_file</code>，格式不符擲出 <code>parse_code::invalid</code>，數值溢位擲出 <code>parse_code::overflow</code>（於 <code>-fherbceptions</code> 對應 <code>std::parse_errc</code>）。</div>
</div>
</div>

<h3 id="api-primitives">4.2 串流原語、跨串流傳輸與游標控制</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename instmtype, std::integral char_type>
inline constexpr char_type *read_some(instmtype &&instm, char_type *first, char_type *last);
template <typename instmtype, std::integral char_type>
inline constexpr void read_all(instmtype &&instm, char_type *first, char_type *last);

template <typename outstmtype, std::integral char_type>
inline constexpr char_type const *write_some(outstmtype &&outstm, char_type const *first, char_type const *last);
template <typename outstmtype, std::integral char_type>
inline constexpr void write_all(outstmtype &&outstm, char_type const *first, char_type const *last);
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::operations</code>。原始碼：<a class="src" data-src="include/fast_io_core_impl/operations/readimpl/ptrops.h" data-line="31">readimpl/ptrops.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/writeimpl/ptrops.h" data-line="31">writeimpl/ptrops.h</a>。未經格式化的字元／位元組與分散聚集循序讀寫原語（<code>*_bytes</code> 與 <code>scatter_*</code> 變體遵循相同介面慣例）。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念</th><th>含義與有效值</th><th>預設 / 備註</th></tr></thead>
    <tbody>
      <tr><td>instm / outstm</td><td><code>input_device</code> / <code>output_device</code></td><td>每次呼叫正規化一次的串流控制代碼；互斥鎖包裝器會在整個傳輸期間保持鎖定。</td><td>另有 <code>read_*_span</code> / <code>write_*_span</code> 區間包裝函式。</td></tr>
      <tr><td>first, last</td><td><code>char_type*</code> / <code>char_type const*</code>（或 <code>std::byte</code>）</td><td>半開記憶體範圍 <code>[first, last)</code>，自目前游標 <span class="math">σ</span> 循序填入或寫出。</td><td>當 <code>first == last</code> 時立即返回。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>傳回值：</strong><code>*_some</code> 傳回最後傳輸元素的下一個指標（讀取時若等於 <code>first</code> 表示到達 EOF）；<code>*_all</code> 傳回 <code>void</code>。</div>
  <div class="throws"><strong>例外：</strong><code>read_all</code> 於提早遇見 EOF 或發生 I/O 錯誤時擲出例外；<code>write_all</code> 於裝置寫入失敗時擲出例外。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
// fast_io::io 中的 S -> S 傳輸
template <typename I, typename O>
inline constexpr auto transmit(I &&in, O &&out);

template <stream_input_device InS, stream_output_device OutS>
inline fast_io::transmit_result transmit_some(InS &&in_s, OutS &&out_s, std::uint_least64_t bytes);

template <stream_input_device InS, stream_output_device OutS>
inline fast_io::transmit_result transmit_all(InS &&in_s, OutS &&out_s, std::uint_least64_t bytes);
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::io</code>。原始碼：<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2220">async/operations.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="894">models.h</a>。直接將原始位元組／字元自輸入串流傳輸至輸出串流而不經格式化；在系統支援時自動選用零拷貝系統呼叫（<code>sendfile</code>、<code>splice</code>、<code>copy_file_range</code>）。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念</th><th>含義與有效值</th><th>預設 / 備註</th></tr></thead>
    <tbody>
      <tr><td>in / in_s</td><td><code>stream_input_device</code></td><td>來源輸入串流，其游標 <span class="math">σ_in</span> 會隨已傳位元組推進。</td><td>在 <code>fast_io::io</code> 中固定採<strong>輸入優先</strong>參數順序。</td></tr>
      <tr><td>out / out_s</td><td><code>stream_output_device</code></td><td>目標輸出串流，其游標 <span class="math">σ_out</span> 會隨已傳位元組推進。</td><td>支援 <code>mnp::async</code> 與 <code>mnp::parallel</code> 包裝。</td></tr>
      <tr><td>bytes</td><td><code>std::uint_least64_t</code></td><td>最多傳輸位元組數（<code>transmit_some</code>）或強制要求傳輸的精確位元組數（<code>transmit_all</code>）。</td><td><code>transmit</code> 會持續抽取直到邏輯 EOF。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>傳回值：</strong><code>fast_io::transmit_result{ .transmitted = count }</code>（非同步模式傳回 <code>task&lt;transmit_result&gt;</code>）。</div>
  <div class="throws"><strong>例外：</strong><code>transmit_all</code> 在來源於完成 <code>bytes</code> 前抵達 EOF 時擲出例外；底層 I/O 失敗則擲出 <code>fast_io::error</code>。</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T>
inline constexpr void output_stream_buffer_flush(T &&t);

template <typename T>
inline constexpr fast_io::intfpos_t io_stream_seek_bytes(T &&t, fast_io::intfpos_t off, fast_io::seekdir skd);

template <typename T>
inline constexpr void io_stream_rewind_bytes(T &&t);
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io::operations</code>。原始碼：<a class="src" data-src="include/fast_io_core_impl/operations/seek.h" data-line="850">seek.h</a>。將使用者層緩衝輸出清出至底層作業系統串流，或顯式重設串流游標 <span class="math">σ</span>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念</th><th>含義與有效值</th><th>預設 / 備註</th></tr></thead>
    <tbody>
      <tr><td>t</td><td><code>output_stream_buffer_flush_dispatchable</code> / <code>io_stream_seek_bytes_dispatchable</code></td><td>執行 flush 時傳入緩衝串流（如 <code>obuf_file</code>、<code>iobuf_file</code> 或鎖定包裝器）；執行位元組定位時傳入原生檔案／觀察器控制代碼。</td><td>由緩衝寫入切換為讀取前，請先 flush 再對底層 <code>bf.handle</code> 執行 seek。</td></tr>
      <tr><td>off</td><td><code>fast_io::intfpos_t</code></td><td>相對於 <code>skd</code> 的有號位元組位移。</td><td>搭配 <code>seekdir::cur</code> 傳入 <code>0</code> 可查詢目前 <span class="math">σ</span>。</td></tr>
      <tr><td>skd</td><td><code>fast_io::seekdir</code></td><td>基準原點：<code>seekdir::beg</code>、<code>seekdir::cur</code> 或 <code>seekdir::end</code>。</td><td><code>io_stream_rewind_bytes(t)</code> 等價於定位至 <code>0, seekdir::beg</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>傳回值：</strong>flush 與 rewind 傳回 <code>void</code>；<code>io_stream_seek_bytes</code> 傳回移動後的絕對位元組位置 <code>intfpos_t</code>。</div>
  <div class="throws"><strong>例外：</strong>底層清出或 <code>lseek</code> / <code>SetFilePointerEx</code> 系統呼叫失敗（例如不可搜尋的管線）時擲出 <code>fast_io::error</code>。</div>
</div>
</div>

<h3 id="api-wrappers">4.3 記憶體檢視、緩衝串流、裝飾器與互斥鎖包裝器</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral ch_type> struct basic_ibuffer_view;
template <std::integral ch_type> struct basic_obuffer_view;
template <typename handletype, typename iobuffertraits> class basic_io_buffer;
template <typename handletype, typename iobuffertraits, typename decoratorstp> class basic_io_deco_filter;
template <typename T, typename Mutex> struct basic_general_io_lockable_nonmovable; // 轉型別名: basic_io_lockable<T>
</script>
<div class="api-body">
  <p>命名空間：<code>fast_io</code>。原始碼：<a class="src" data-src="include/fast_io_core_impl/buffer_view.h" data-line="7">buffer_view.h</a>、<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/io_buffer.h" data-line="25">io_buffer.h</a>、<a class="src" data-src="include/fast_io_freestanding_impl/io_deco_filter/io_deco_filter.h" data-line="7">io_deco_filter.h</a>、<a class="src" data-src="include/fast_io_core_impl/io_lockable.h" data-line="11">io_lockable.h</a>。</p>
  <table class="params">
    <thead><tr><th>型別 / 參數</th><th>結構 / 概念</th><th>職責與生命週期契約</th><th>常見別名</th></tr></thead>
    <tbody>
      <tr><td><code>basic_ibuffer_view</code> / <code>basic_obuffer_view</code></td><td><code>{begin_ptr, curr_ptr, end_ptr}</code></td><td>對呼叫端記憶體的非擁有游標檢視；零配置、零系統呼叫。<code>obuffer_view::size()</code> 傳回已寫元素數 <code>curr_ptr - begin_ptr</code>。</td><td><code>ibuffer_view</code>、<code>obuffer_view</code>、<code>u8obuffer_view</code>、<code>padded_ibuffer_view</code>。</td></tr>
      <tr><td><code>basic_io_buffer</code></td><td>擁有底層 <code>handle</code> ＋ 堆積緩衝區</td><td>為底層裝置加入使用者空間輸入／輸出緩衝區（預設 128 KiB），將細碎寫入或掃描合併為大塊系統呼叫，並在解構時自動清出。</td><td><code>ibuf_file</code>、<code>obuf_file</code>、<code>iobuf_file</code>、<code>iobuf_pipe</code>。</td></tr>
      <tr><td><code>basic_io_deco_filter</code></td><td>緩衝區 ＋ <code>decorators</code></td><td>於緩衝區重填或清出期間即時套用串流裝飾器（如換行字元轉換、字元編碼轉換）。</td><td>直接建構或透過 <code>make_itranscoder</code> / <code>make_otranscoder</code> 建立。</td></tr>
      <tr><td><code>basic_io_lockable&lt;T&gt;</code></td><td><code>T handle</code> ＋ <code>native_mutex_movable mutex</code></td><td>不可移動的執行緒同步串流包裝器；透過 <code>io_stream_mutex_ref_define</code> 與 <code>io_stream_unlocked_ref_define</code> 保證整筆操作具原子性。</td><td><code>obuf_file_lockable</code>、<code>ibuf_file_lockable</code>、<code>iobuf_file_lockable</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>傳回值：</strong>滿足 <code>input_device</code> / <code>output_device</code> 的實值或 RAII 控制代碼物件。</div>
  <div class="throws"><strong>例外：</strong>緩衝區記憶體配置、底層控制代碼建構或清出失敗時擲出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="verified-example">5. 已編譯驗證的 C++26 完整範例</h2>
<p>以下程式已實際使用 <code>g++ -std=c++26 -O2 -I include -pthread</code> 編譯並執行，驗證記憶體檢視上的游標遞進、<code>io::scan</code> 的 EOF 例外行為、緩衝串流 S&rarr;S <code>transmit</code>，以及 <code>obuf_file_lockable</code> 上的多執行緒紀錄序列化：</p>
<script type="text/x-code" data-lang="cpp" data-title="stream_verified.cc">
#include <array>
#include <cstddef>
#include <cstdint>
#include <string>
#include <string_view>
#include <thread>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace ops = fast_io::operations;

static_assert(fast_io::stream_input_device<fast_io::ibuffer_view>);
static_assert(fast_io::stream_output_device<fast_io::obuffer_view>);
static_assert(fast_io::stream_io_device<fast_io::native_file>);
static_assert(fast_io::buffered_stream_input_device<fast_io::ibuffer_view>);
static_assert(fast_io::buffered_stream_output_device<fast_io::obuffer_view>);
static_assert(fast_io::stream_output_device<fast_io::obuf_file>);
static_assert(fast_io::io::input_device<fast_io::iobuf_file_lockable>);
static_assert(fast_io::io::output_device<fast_io::iobuf_file_lockable>);
static_assert(!fast_io::positioned_output_device<fast_io::obuffer_view>);
static_assert(!fast_io::region_output_device<fast_io::obuffer_view>);

int main()
{
    /* 1. 具游標狀態的 obuffer_view 與 ibuffer_view */
    char mem[64]{};
    fast_io::obuffer_view ob{mem, mem + sizeof(mem)};
    io::print(ob, "id=", 101);
    auto const sigma_after_1{ob.size()};
    io::println(ob, " ok=", 1);
    auto const sigma_after_2{ob.size()};

    char scan_buf[]{"101 202"};
    fast_io::ibuffer_view ib_nums{scan_buf, scan_buf + 7};
    std::uint_least64_t v1{}, v2{};
    io::scan(ib_nums, v1);
    auto const cursor_after_first{static_cast<std::size_t>(ib_nums.curr_ptr - ib_nums.begin_ptr)};
    io::scan(ib_nums, v2);
    auto const cursor_after_second{static_cast<std::size_t>(ib_nums.curr_ptr - ib_nums.begin_ptr)};

    bool caught_eof{};
    try
    {
        std::uint_least64_t extra{};
        io::scan(ib_nums, extra);
    }
    catch (fast_io::error e)
    {
        caught_eof = (e == fast_io::parse_code::end_of_file);
    }

    /* 2. 緩衝串流 (iobuf_file) ＋ S->S transmit */
    fast_io::iobuf_file bf{fast_io::io_temp};
    io::print(bf, "alpha ");
    io::println(bf, 42);
    ops::output_stream_buffer_flush(bf);
    ops::io_stream_rewind_bytes(bf.handle);

    char out_mem[32]{};
    fast_io::obuffer_view tx_out{out_mem, out_mem + sizeof(out_mem)};
    auto const tx_res{io::transmit(bf, tx_out)};

    /* 3. 以互斥鎖包裝的多執行緒同步串流 */
    fast_io::obuf_file_lockable locked_log{fast_io::io_temp};
    {
        std::jthread t1([&] { io::println(locked_log, "worker:", 111); });
        std::jthread t2([&] { io::println(locked_log, "worker:", 222); });
    }
    ops::output_stream_buffer_flush(locked_log);
    ops::io_stream_rewind_bytes(locked_log.handle.handle);
    char log_buf[64]{};
    fast_io::obuffer_view log_view{log_buf, log_buf + sizeof(log_buf)};
    auto const log_tx{io::transmit(locked_log.handle.handle, log_view)};

    io::println("sigma_1=", sigma_after_1, " sigma_2=", sigma_after_2,
                " text=", std::string_view(ob.cbegin(), ob.size() - 1));
    io::println("scan_v1=", v1, " cur1=", cursor_after_first,
                " scan_v2=", v2, " cur2=", cursor_after_second,
                " eof_thrown=", caught_eof);
    io::println("transmit_bytes=", tx_res.transmitted,
                " payload=", std::string_view(tx_out.cbegin(), tx_out.size() - 1));
    io::println("lockable_bytes=", log_tx.transmitted,
                " first_prefix=", std::string_view(log_view.cbegin(), 7));
    return 0;
}
</script>
<script type="text/x-code" data-lang="text" data-title="實測輸出結果 (g++ 15.2.0 -std=c++26 -O2)">
sigma_1=6 sigma_2=12 text=id=101 ok=1
scan_v1=101 cur1=3 scan_v2=202 cur2=7 eof_thrown=1
transmit_bytes=9 payload=alpha 42
lockable_bytes=22 first_prefix=worker:
</script>
`
});
