FIO.page('zh-TW', 'memory-file-anim', {
  title: '記憶體、檔案與緩衝區動畫',
  lead: '逐位元組透視 fast_io 的 RAM 讀寫指標（obuffer_begin / obuffer_curr / obuffer_end 與 ibuffer_*）以及目標檔案、區域記憶體的連動變化，直觀呈現系統呼叫刷新閾值、定位寫入游標不變性、原子區域防溢位與精確掃描消費計數。',
  badges: [
    { kind: 'info', text: 'RAM 指標 × 檔案位元組' },
    { kind: 'ok', text: '互動式位元組級實驗室' }
  ],
  html: String.raw`
<h2 id="buffer-pointers">1. 內部緩衝區指標推進（<code>begin</code> / <code>curr</code> / <code>end</code>）與惰性配置</h2>
<p>在 <code>fast_io</code> 中，緩衝串流包裝器（如 <code>obuf_file</code>、<code>ibuf_file</code> 與 <code>iobuf_file</code>，<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/io_buffer.h" data-line="25">io_buffer.h</a>）透過 <code>basic_io_buffer_pointers&lt;Char&gt;</code>（<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/mode.h" data-line="65">mode.h</a>）維護三個連續指標：</p>
<ul>
  <li><strong>惰性零配置初始化</strong>：剛建構時 <code>buffer_begin == buffer_curr == buffer_end == nullptr</code>（<code>cap = 0</code>），若從未發生讀寫則零堆積記憶體配置。</li>
  <li><strong>輸出 put 區（<code>obuffer_begin</code> / <code>obuffer_curr</code> / <code>obuffer_end</code>）</strong>：由 <code>basic_io_buffer_ref</code>（<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/output.h" data-line="274">output.h</a>）與 <code>obuffer_view</code>（<a class="src" data-src="include/fast_io_core_impl/buffer_view.h" data-line="269">buffer_view.h</a>）透過 ADL 暴露。只要 <code>end - curr</code> 空間足夠，格式化直接寫入記憶體 <code>*curr++</code>，期間系統呼叫計數維持為 <code>0</code>。</li>
  <li><strong>刷新閾值機制</strong>：當寫入量超過剩餘空間 <code>obuffer_end - obuffer_curr</code>（或 <code>curr == end</code>）時，<code>write_all_overflow_define</code> / <code>obuffer_minimum_size_flush_prepare_impl</code> 透過 <code>write</code> / <code>writev</code>（<code>scatter_write_all_bytes_decay_dispatch</code>）將 <code>[begin, curr)</code> 批次刷盤，推進核心檔案游標 <span class="math">σ</span> 並將 <code>curr</code> 重設回 <code>begin</code>。</li>
  <li><strong>無緩衝路徑對比（<code>print-unbuffered</code>）</strong>：裸裝置 <code>native_file</code> 僅滿足 <code>writable</code> 而無 <code>obuffer</code>。<code>print_freestanding</code> 透過 <code>print_reserve_define</code> 寫入小型堆疊保留緩衝 <code>stack_buf</code> 後立即觸發 <code>write</code> 系統呼叫，不在堆積上駐留任何緩衝。</li>
</ul>

<h2 id="anim-buffered">2. 實驗 1：緩衝輸出指標與刷新閾值動畫</h2>
<p>點擊播放或單步步進，觀察格式化位元組如何在 8 位元組 RAM 緩衝區內逐格推進 <code>obuffer_curr - obuffer_begin</code>，並在寫滿時批次刷盤推進檔案游標 <span class="math">σ</span>。拖動<strong>緩衝區大小</strong>滑桿或切換至 <code>print (無緩衝)</code> 可直接對比系統呼叫次數：</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"print-buffered","value":"FAST_IO=12345","bufSize":8}'></div>

<h2 id="anim-positioned">3. 實驗 2：定位寫入游標不變性與基準錨點（<code>pprint</code>）</h2>
<p>與串流寫入不同，<a href="#/positioned">Positioned (P)</a> 操作（<code>io::pprint</code>、<code>io::pscan</code>）既可直接傳整數，亦可傳 <code>mnp::beg</code>/<code>cur</code>/<code>end</code>（或 <code>(off, sdir)</code>），經 <code>emit_pprint_static_stack_fast_path</code>（<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="2691">region/impl.h</a>）下沉為 <code>pwrite</code>。下方實驗中底層檔案串流游標 <span class="math">σ = 4</span> 全程紋絲不動，僅於解析後錨點區間（如 <code>beg + 10</code>、<code>cur + 2</code>、<code>end - 6</code>）更新；輸入越界位移如 <code>beg - 1</code> 會在任何系統呼叫前觸發校驗攔截：</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"pprint","value":"PATCH","offset":10,"anchor":"beg","bufSize":16}'></div>

<h2 id="anim-region-scan">4. 實驗 3 與 4：區域邊界陷阱（<code>rprint</code>）與輸入掃描（<code>scan</code>）</h2>
<p><a href="#/region">Region (R)</a> 端點（<code>oregion_view</code>，<a class="src" data-src="include/fast_io_core_impl/region_view.h" data-line="358">region_view.h</a>）<strong>不攜帶</strong> <code>curr_ptr</code>，僅支援 <code>mnp::beg</code> / <code>mnp::end</code>（<code>cur</code> 編譯期拒絕），並嚴格受限於有限區間 <code>[0, region_size)</code>。在越界狀態下（或對 <code>end</code> 輸入正位移）切換 <code>mnp::tx::atomic_record</code> 開關，即可直觀對比 <code>bounded_region_output_sink</code>（<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="1111">impl.h</a>）的截斷污染前綴與 <code>rprint_tx_endpoint_impl</code>（<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="1683">transactional/impl.h</a>）的零髒位元組保障：</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"rprint","value":"DATA=98765","offset":8,"anchor":"beg","bufSize":16,"atomicRecord":true}'></div>

<p>在輸入路徑上，<code>io::scan</code> 在 <code>[ibuffer_begin, ibuffer_curr, ibuffer_end)</code>（<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/input.h" data-line="228">input.h</a>）內跳過前導空白、逐字解析整數並在尾部定界符<strong>之前</strong>精確停步。將<strong>掃描模型</strong>切換為 <code>P &middot; pscan</code>（支援 <code>beg</code>/<code>cur</code>/<code>end</code>）或 <code>R &middot; rscan</code>，可驗證 <code>positioned_scan_stream::exact_cursor_offset()</code>（<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="983">region/impl.h</a>）只前進實際消費位元組而非整個預讀視窗長度：</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"scan","value":"  429 next","bufSize":16,"offset":0,"anchor":"beg"}'></div>

<h2 id="api-reference">5. 緩衝區存取介面與控制項組態參考</h2>

<h3 id="api-buffer-cpos">5.1 輸出/輸入緩衝區指標 CPO（<code>obuffer_*</code>、<code>ibuffer_*</code>、<code>output_stream_buffer_flush</code>）</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 透過 ADL 作用於 fast_io::operations::output_stream_ref / input_stream_ref 回傳的觀察器
Char       *obuffer_begin(Ref out) noexcept;
Char       *obuffer_curr(Ref out) noexcept;
Char       *obuffer_end(Ref out) noexcept;
void        obuffer_set_curr(Ref out, Char *ptr) noexcept;

Char const *ibuffer_begin(Ref in) noexcept;
Char const *ibuffer_curr(Ref in) noexcept;
Char const *ibuffer_end(Ref in) noexcept;
void        ibuffer_set_curr(Ref in, Char const *ptr) noexcept;

// 顯式刷新介面（include/fast_io_core_impl/operations/seek.h L982）
template <typename T>
inline constexpr void fast_io::operations::output_stream_buffer_flush(T &&t);
</script>
<div class="api-body">
  <p>標頭檔：<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/output.h" data-line="274">io_buffer/output.h</a>、<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/input.h" data-line="228">io_buffer/input.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/seek.h" data-line="982">seek.h</a>。供 <code>print_freestanding</code>、<code>scan_explicit</code> 以及診斷程式讀取 <code>curr - begin</code>。</p>
  <table class="params">
    <thead><tr><th>參數</th><th>型別 / 概念</th><th>含義與合法取值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td>out / in</td><td>規範化串流觀察器（<code>basic_io_buffer_ref</code>、<code>basic_*buffer_view_ref</code>）</td><td>經 <code>fast_io::operations::output_stream_ref(dev)</code> 或 <code>input_stream_ref(dev)</code> 取得。</td><td>首次讀寫前，<code>basic_io_buffer</code> 的三個內部指標均為 <code>nullptr</code>。</td></tr>
      <tr><td>ptr</td><td><code>Char*</code> / <code>Char const*</code></td><td>滿足 <code>begin &le; ptr &le; end</code> 的新游標位址。</td><td><code>obuffer_set_curr</code> / <code>ibuffer_set_curr</code> 以 O(1) 提交緩衝進度。</td></tr>
      <tr><td>t (flush)</td><td><code>output_device</code></td><td>需要將 <code>[obuffer_begin, obuffer_curr)</code> 刷入底層控制代碼的緩衝串流物件。</td><td><code>begin == curr</code> 時為空操作；完成後重設 <code>curr = begin</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong> 指標查詢回傳 <code>Char*</code> / <code>Char const*</code>（<code>noexcept</code>）；設定器與 <code>output_stream_buffer_flush</code> 回傳 <code>void</code>。</div>
  <div class="throws"><strong>例外：</strong> 指標讀寫均為 <code>noexcept</code>；<code>output_stream_buffer_flush</code> 在底層寫入失敗時拋出 <code>fast_io::error</code>。</div>
</div>
</div>

<h3 id="api-memory-anim-config">5.2 <code>memory-anim</code> <code>data-config</code> 與 <code>FIO_MEMORY_ANIM_PURE</code> 參考</h3>
<div class="api">
<script type="text/x-code" data-lang="json">
{
  "mode": "print-buffered",
  "value": "FAST_IO=12345",
  "bufSize": 8,
  "offset": 0,
  "anchor": "beg",
  "atomicRecord": true
}
</script>
<div class="api-body">
  <p>控制項名稱：<code>memory-anim</code>（<a class="src" data-src="documents/web/assets/js/widgets/memory-anim.js" data-line="1">memory-anim.js</a>）。純步進產生器匯出於 <code>window.FIO_MEMORY_ANIM_PURE.buildMemoryAnimSteps(config)</code>。</p>
  <table class="params">
    <thead><tr><th>組態鍵</th><th>可選值</th><th>作用說明</th><th>預設值</th></tr></thead>
    <tbody>
      <tr><td>mode</td><td><code>"print-buffered"</code> | <code>"print-unbuffered"</code> | <code>"pprint"</code> | <code>"rprint"</code> | <code>"scan"</code></td><td>選擇緩衝、無緩衝、定位、區域或掃描動畫模式。</td><td><code>"print-buffered"</code></td></tr>
      <tr><td>value</td><td>字串</td><td>格式化寫入載荷（或在 <code>scan</code> 模式下作為模擬輸入文字）。</td><td>依模式提供預設範例</td></tr>
      <tr><td>bufSize</td><td>整數 <code>4..32</code></td><td>設定 RAM 緩衝大小、堆疊保留上限、<code>region_size</code> 或掃描視窗容量。</td><td><code>8</code> 或 <code>16</code></td></tr>
      <tr><td>offset / anchor</td><td>有符號整數 + <code>"beg"</code> | <code>"cur"</code> | <code>"end"</code></td><td>用於 <code>pprint</code>、<code>rprint</code> 與 <code>pscan</code>/<code>rscan</code> 的顯式位移與基準位置（<code>region</code> 停用 <code>cur</code>）。</td><td><code>0</code> / <code>"beg"</code></td></tr>
      <tr><td>atomicRecord</td><td>布林值</td><td>在 <code>rprint</code> 模式下開啟或關閉 <code>mnp::tx::atomic_record</code> 零污染保護。</td><td><code>true</code></td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>純模型回傳值：</strong> <code>{ steps, summary: { ok, error, flushes, syscalls, sigmaInitial, sigmaFinal, endOffset, dirtyBytes, consumed, parsedValue, finalCurrDelta } }</code>。</div>
  <div class="throws"><strong>模擬例外：</strong> 負 <code>pprint</code>/<code>pscan</code> 位移報告 <code>neg_offset</code>；<code>rprint</code> 越界報告 <code>overflow</code>；解析失敗報告 <code>invalid</code> / <code>end_of_file</code>。</div>
</div>
</div>

<h2 id="verified-cpp26">6. 實測編譯的 C++26 程式（真實指標差值與檔案位移）</h2>
<p>以下程式已在 <code>g++ 15.2 -std=c++26 -O2 -I include -pthread</code> 下真實編譯執行：透過實例化一個 8 位元組 <code>basic_io_buffer</code>，即時列印 <code>obuffer_curr - obuffer_begin</code> 與核心檔案位移（<code>io_stream_seek_bytes</code>），並驗證 <code>pprint</code> 游標不變性、<code>rprint</code> 原子/非原子越界行為以及 <code>scan</code> / <code>pscan</code> 精確消費計數：</p>
<script type="text/x-code" data-lang="cpp" data-title="實測緩衝區指標、pprint 游標不變性、rprint 越界與 scan 消費 (C++26)">
#include <cstddef>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace ops = fast_io::operations;
namespace mnp = fast_io::mnp;

using tiny_obuf_traits = fast_io::basic_io_buffer_traits<
    fast_io::buffer_mode::out, fast_io::native_global_allocator, void, char, 0u, 8u>;
using tiny_obuf = fast_io::basic_io_buffer<fast_io::native_io_observer, tiny_obuf_traits>;

static std::ptrdiff_t obuf_used(tiny_obuf &ob) noexcept
{
    auto ref = ops::output_stream_ref(ob);
    return fast_io::obuffer_curr(ref) - fast_io::obuffer_begin(ref);
}

static std::ptrdiff_t obuf_cap(tiny_obuf &ob) noexcept
{
    auto ref = ops::output_stream_ref(ob);
    return fast_io::obuffer_end(ref) - fast_io::obuffer_begin(ref);
}

int main()
{
    fast_io::native_file backing{fast_io::io_temp};
    {
        tiny_obuf ob{backing};
        io::println("init: used=", obuf_used(ob), " cap=", obuf_cap(ob),
                    " disk_pos=", ops::io_stream_seek_bytes(backing, 0, fast_io::seekdir::cur));
        io::print(ob, "ABC");
        io::println("after ABC: used=", obuf_used(ob), " cap=", obuf_cap(ob),
                    " disk_pos=", ops::io_stream_seek_bytes(backing, 0, fast_io::seekdir::cur));
        io::print(ob, "DEFG");
        io::println("after DEFG: used=", obuf_used(ob), " cap=", obuf_cap(ob),
                    " disk_pos=", ops::io_stream_seek_bytes(backing, 0, fast_io::seekdir::cur));
        io::print(ob, "HIJ");
        io::println("after HIJ (overflow flush): used=", obuf_used(ob), " cap=", obuf_cap(ob),
                    " disk_pos=", ops::io_stream_seek_bytes(backing, 0, fast_io::seekdir::cur));
        ops::output_stream_buffer_flush(ob);
        io::println("after flush: used=", obuf_used(ob), " cap=", obuf_cap(ob),
                    " disk_pos=", ops::io_stream_seek_bytes(backing, 0, fast_io::seekdir::cur));
    }

    char readback[16]{};
    ops::pread_all(backing, 0, readback, 10);
    io::println("disk_bytes=", std::string_view{readback, 10});

    fast_io::native_file pos_file{fast_io::io_temp};
    io::print(pos_file, "0123456789abcdef");
    ops::io_stream_seek_bytes(pos_file, 4, fast_io::seekdir::beg);
    auto sigma_before = ops::io_stream_seek_bytes(pos_file, 0, fast_io::seekdir::cur);
    auto end_off = io::pprint(pos_file, 10, "PATCH");
    auto sigma_after = ops::io_stream_seek_bytes(pos_file, 0, fast_io::seekdir::cur);
    char pos_buf[16]{};
    ops::pread_all(pos_file, 0, pos_buf, 16);
    io::println("pprint: sigma_before=", sigma_before, " sigma_after=", sigma_after,
                " end_off=", end_off, " file=", std::string_view{pos_buf, 16});

    char rbuf[12]{'#','#','#','#','#','#','#','#','#','#','#','#'};
    fast_io::oregion_view reg{rbuf, 12};
    auto r_ok = io::rprint(mnp::tx::atomic_record(reg), 2u, "OK=", 42);
    io::println("rprint ok: end=", r_ok, " mem=", std::string_view{rbuf, 12});
    bool atomic_threw = false;
    try { (void)io::rprint(mnp::tx::atomic_record(reg), 8u, "TOOLONG"); } catch (...) { atomic_threw = true; }
    io::println("rprint atomic overflow: threw=", atomic_threw, " mem=", std::string_view{rbuf, 12});
    bool raw_threw = false;
    try { (void)io::rprint(reg, 8u, "TOOLONG"); } catch (...) { raw_threw = true; }
    io::println("rprint raw overflow: threw=", raw_threw, " mem=", std::string_view{rbuf, 12});

    char const input_txt[] = "  429 next";
    fast_io::ibuffer_view ibv{input_txt, input_txt + 10};
    int parsed{};
    io::scan(ibv, parsed);
    auto ib_ref = ops::input_stream_ref(ibv);
    io::println("ibuffer scan: val=", parsed,
                " curr-begin=", fast_io::ibuffer_curr(ib_ref) - fast_io::ibuffer_begin(ib_ref),
                " rem=", std::string_view{fast_io::ibuffer_curr(ib_ref), fast_io::ibuffer_end(ib_ref)});

    fast_io::native_file scan_file{fast_io::io_temp};
    io::print(scan_file, std::string_view{input_txt, 10});
    ops::io_stream_seek_bytes(scan_file, 2, fast_io::seekdir::beg);
    int pval{};
    auto pend = io::pscan(scan_file, 0, pval);
    io::println("pscan: val=", pval, " next_off=", pend,
                " sigma_unchanged=", ops::io_stream_seek_bytes(scan_file, 0, fast_io::seekdir::cur));
}
</script>
<script type="text/x-code" data-lang="sh" data-title="實測輸出 stdout (g++ 15.2 -std=c++26 -O2)">
init: used=0 cap=0 disk_pos=0
after ABC: used=3 cap=8 disk_pos=0
after DEFG: used=7 cap=8 disk_pos=0
after HIJ (overflow flush): used=3 cap=8 disk_pos=7
after flush: used=0 cap=8 disk_pos=10
disk_bytes=ABCDEFGHIJ
pprint: sigma_before=4 sigma_after=4 end_off=15 file=0123456789PATCHf
rprint ok: end=7 mem=##OK=42#####
rprint atomic overflow: threw=1 mem=##OK=42#####
rprint raw overflow: threw=1 mem=##OK=42#TOOL
ibuffer scan: val=429 curr-begin=5 rem= next
pscan: val=429 next_off=5 sigma_unchanged=2
</script>
`
});
