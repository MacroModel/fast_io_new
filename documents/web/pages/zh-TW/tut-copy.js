FIO.page('zh-TW', 'tut-copy', {
  title: '在裝置之間高速複製',
  lead: '不需配置中介緩衝區，直接使用 io::transmit、transmit_some、transmit_all 與 S/P/R 跨模型傳輸函式，在循序串流、隨機檔案位移與定界記憶體區域之間高效複製資料。',
  badges: [
    { text: '日常指南', kind: 'ok' },
    { text: '互動沙盒', kind: 'info' }
  ],
  html: String.raw`
<h2 id="stream-transmit">1. 串流到串流直接傳輸：<code>transmit</code>、<code>transmit_some</code> 與 <code>transmit_all</code></h2>
<p>不需自己手寫迴圈配置暫存陣列去 <code>read</code> 再 <code>write</code>：直接呼叫 <code>fast_io::io::transmit</code> 即可。當底層兩個裝置之間支援作業系統零拷貝通道（例如檔案或管道之間透過 <code>sendfile</code>、<code>splice</code> 或 <code>copy_file_range</code>）時，資料會直接在核心空間中搬運，完全不經過使用者態記憶體。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::transmit_result fast_io::io::transmit(InStream &&in, OutStream &&out);
fast_io::transmit_result fast_io::io::transmit_some(InStream &&in, OutStream &&out, std::size_t max_bytes);
fast_io::transmit_result fast_io::io::transmit_all(InStream &&in, OutStream &&out, std::size_t exact_bytes);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>in</code></td><td>可讀循序串流</td><td>資料來源，例如 <code>ibuf_file</code>、<code>native_file</code>、<code>ibuffer_view</code> 或 <code>make_itranscoder(...)</code>。</td><td>隨著位元組讀取推進來源端循序游標。</td></tr>
      <tr><td><code>out</code></td><td>可寫循序串流</td><td>資料去向，例如 <code>obuf_file</code>、<code>native_file</code>、<code>obuffer_view</code> 或 <code>fast_io::out()</code>。</td><td>隨著位元組寫出推進目標端循序游標。</td></tr>
      <tr><td><code>max_bytes</code></td><td><code>std::size_t</code></td><td><code>transmit_some</code> 允許傳輸的最大位元組上限。</td><td>若來源端在達到 <code>max_bytes</code> 前提前到達 EOF，會正常停止並回傳實際複製數量。</td></tr>
      <tr><td><code>exact_bytes</code></td><td><code>std::size_t</code></td><td><code>transmit_all</code> 嚴格要求傳輸的精確位元組數。</td><td>若來源端在寫滿 <code>exact_bytes</code> 前提早遇到 EOF，立即拋出 <code>fast_io::error</code>（<code>end_of_file</code>）。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>回傳 <code>fast_io::transmit_result</code>，其中 <code>res.transmitted</code> 記錄實際複製的總位元組數；不帶上限的 <code>transmit(in, out)</code> 會持續複製直到來源端 EOF。</div>
  <div class="throws"><strong>例外：</strong>系統讀寫失敗、目標記憶體溢位或 <code>transmit_all</code> 短讀時拋出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="cross-model-matrix">2. 依端點模型挑選跨模型複製函式 (S / P / R)</h2>
<p><code>fast_io</code> 中每個端點皆屬於以下三種存取模型之一：<strong>S</strong>（循序串流）、<strong>P</strong>（可定位檔案位移）或 <strong>R</strong>（定界固定區域）。跨模型複製函式統一以 <code>&lt;來源模型&gt;&lt;目標模型&gt;transmit</code> 命名，並提供帶上限的 <code>_some</code> 與定長檢查的 <code>_all</code> 變體：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>函式族字首</th><th>來源端模型</th><th>目標端模型</th><th>座標參數形式</th></tr></thead>
  <tbody>
    <tr><td><code>io::transmit</code></td><td>串流（S）</td><td>串流（S）</td><td>無需座標（直接使用雙方的循序游標）</td></tr>
    <tr><td><code>io::sptransmit</code></td><td>串流（S）</td><td>定位（P）</td><td>目標座標：<code>dst_pos</code> 或 <code>(dst_off, dst_anchor)</code></td></tr>
    <tr><td><code>io::srtransmit</code></td><td>串流（S）</td><td>區域（R）</td><td>目標區域座標：<code>dst_reg_pos</code> 或 <code>(dst_off, seek_beg|seek_end)</code></td></tr>
    <tr><td><code>io::pstransmit</code></td><td>定位（P）</td><td>串流（S）</td><td>來源座標：<code>src_pos</code> 或 <code>(src_off, src_anchor)</code></td></tr>
    <tr><td><code>io::pptransmit</code></td><td>定位（P）</td><td>定位（P）</td><td><code>(src, src_pos, dst, dst_pos)</code>，任一側亦可使用 <code>(off, anchor)</code></td></tr>
    <tr><td><code>io::prtransmit</code></td><td>定位（P）</td><td>區域（R）</td><td>來源座標 <code>src_pos</code> / <code>(src_off, anchor)</code> 與目標區域座標 <code>dst_reg_pos</code></td></tr>
    <tr><td><code>io::rstransmit</code></td><td>區域（R）</td><td>串流（S）</td><td>來源區域座標：<code>src_reg_pos</code> 或 <code>(src_off, seek_beg|seek_end)</code></td></tr>
    <tr><td><code>io::rptransmit</code></td><td>區域（R）</td><td>定位（P）</td><td>來源區域座標 <code>src_reg_pos</code> 與目標定位座標 <code>dst_pos</code> / <code>(dst_off, anchor)</code></td></tr>
    <tr><td><code>io::rrtransmit</code></td><td>區域（R）</td><td>區域（R）</td><td><code>src_reg_pos</code> 與 <code>dst_reg_pos</code>（僅接受 <code>beg &ge; 0</code> 或 <code>end &le; 0</code>）</td></tr>
  </tbody>
</table>
</div>

<h2 id="cross-model-api">3. 跨模型呼叫簽章與基準錨點組合</h2>
<p>在任意 <strong>P</strong> 側皆可傳入 <code>mnp::beg(n)</code>、<code>mnp::cur(n)</code>、<code>mnp::end(n)</code>、<code>fast_io::fpos(off, anchor)</code>、純非負整數或 <code>(off, seek_beg|seek_cur|seek_end)</code>，且絕不更動該裝置的循序游標。在任意 <strong>R</strong> 側僅允許 <code>beg &ge; 0</code> 與 <code>end &le; 0</code>（嚴禁 <code>cur</code>），寫入嚴格受限於區域容量之內；若外層包裝 <code>mnp::tx::atomic_record(reg)</code>，空間不足會在改動目標前直接拋錯中止。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 循序串流 <-> 定位檔案 / 固定區域
auto r_sp = fast_io::io::sptransmit(src_stream, dst_pos_dev, dst_pos);
auto r_sr = fast_io::io::srtransmit(src_stream, dst_region, dst_reg_pos);
auto r_ps = fast_io::io::pstransmit_all(src_pos_dev, src_pos, dst_stream, exact_bytes);
auto r_rs = fast_io::io::rstransmit_all(src_region, src_reg_pos, dst_stream, exact_bytes);

// 定位 / 區域 <-> 定位 / 區域（兩端均可自由使用單參數 Pos 或雙參數 (off, anchor)）
auto r_pp = fast_io::io::pptransmit_some(src_p, src_off, src_anchor, dst_p, dst_off, dst_anchor, max_bytes);
auto r_pr = fast_io::io::prtransmit_all(src_p, src_pos, dst_r, dst_reg_pos, exact_bytes);
auto r_rp = fast_io::io::rptransmit_all(src_r, src_reg_pos, dst_p, dst_pos, exact_bytes);
auto r_rr = fast_io::io::rrtransmit_all(src_r, src_reg_pos, dst_r, dst_reg_pos, exact_bytes);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>src_stream</code> / <code>dst_stream</code></td><td>循序裝置</td><td><code>ibuf_file</code>、<code>obuf_file</code>、<code>ibuffer_view</code>、<code>obuffer_view</code> 等循序串流。</td><td>使用並推進循序讀寫游標。</td></tr>
      <tr><td><code>src_p</code> / <code>dst_pos_dev</code></td><td>可定位裝置</td><td>支援依位移讀寫的控制碼，如 <code>native_file</code>。</td><td>保持循序游標不變，支援 <code>beg</code>、<code>cur</code> 與 <code>end</code> 基準錨點。</td></tr>
      <tr><td><code>src_r</code> / <code>dst_region</code></td><td>定容區域</td><td><code>iregion_view</code>、<code>oregion_view</code>、<code>ioregion_view</code>、檔案區域或 <code>mnp::tx::atomic_record(reg)</code>。</td><td>拒絕 <code>cur</code> 與正位移 <code>end(+n)</code>，絕不越界擴充容量。</td></tr>
      <tr><td><code>src_pos</code> / <code>dst_pos</code> / <code>*_reg_pos</code></td><td>起始座標</td><td>單參數座標（<code>0</code>、<code>mnp::beg</code>/<code>end</code>、<code>fpos</code> 或 P 側 <code>mnp::cur</code>）或二元 <code>(off, anchor)</code>。</td><td>在複製資料前一次性解析並校驗起始位元組位置。</td></tr>
      <tr><td><code>max_bytes</code> / <code>exact_bytes</code></td><td><code>std::size_t</code></td><td><code>*_some</code> 的最大上限位元組數，或 <code>*_all</code> 要求嚴格寫滿的位元組數。</td><td>不帶後綴的基礎版本會持續傳輸直到來源端 EOF 或目標區域抵達上限。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong><code>fast_io::transmit_result</code>，其中 <code>.transmitted</code> 精確記錄本次已複製的位元組數。</div>
  <div class="throws"><strong>例外：</strong>座標非法、作業系統讀寫失敗、啟用 <code>atomic_record</code> 時空間不足或 <code>*_all</code> 提早遇到 EOF 時拋出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="interactive-playground">4. 跨模型傳輸互動沙盒</h2>
<p>試著將循序串流的資料複製至受限區域（<code>srtransmit</code>），切換位移與模式觀察實際效果：</p>
<div class="fio-widget" data-widget="playground" data-config='{"preset":"transmit-sr"}'></div>

<h2 id="compiled-example">5. 完整可執行範例</h2>
<p>以下程式已透過 <code>g++ -std=c++26 -O2 -I include -pthread</code> 編譯並實際執行驗證：</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_copy_demo.cc">
#include <array>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

int main()
{
	// 1. S -> S: transmit, transmit_some, transmit_all
	char const src_txt[] = "0123456789ABCDEF";
	fast_io::ibuffer_view s_in(src_txt, src_txt + 16);
	fast_io::native_file p_file(fast_io::io_temp);
	auto r_ss = io::transmit(s_in, p_file); // copies all 16 bytes
	io::println("S->S transmit: ", r_ss.transmitted);

	fast_io::ibuffer_view s_part(src_txt, src_txt + 16);
	char dst_arr[16]{};
	fast_io::obuffer_view s_out(dst_arr, dst_arr + sizeof(dst_arr));
	auto r_some = io::transmit_some(s_part, s_out, 6u);
	auto r_all  = io::transmit_all(s_part, s_out, 4u);
	io::println("S->S some/all: ", r_some.transmitted, "+", r_all.transmitted,
		" out=", std::string_view(s_out.data(), s_out.size()));

	// 2. S -> P and S -> R with coordinate anchors
	std::string_view tail_sv("!!");
	fast_io::ibuffer_view s_tail(tail_sv);
	auto r_sp = io::sptransmit(s_tail, p_file, mnp::end(0)); // append at end without moving cursor
	char r_buf[20]{};
	std::fill(std::begin(r_buf), std::end(r_buf), '_');
	fast_io::ioregion_view reg(r_buf, sizeof(r_buf));
	std::string_view reg_sv("STREAM");
	fast_io::ibuffer_view s_reg(reg_sv);
	auto r_sr = io::srtransmit(s_reg, mnp::tx::atomic_record(reg), 2u);
	io::println("S->P=", r_sp.transmitted, " S->R=", r_sr.transmitted,
		" reg=", std::string_view(r_buf, 12));

	// 3. P -> S, P -> P, P -> R
	char p2s_buf[8]{};
	fast_io::obuffer_view p2s_out(p2s_buf, p2s_buf + sizeof(p2s_buf));
	auto r_ps = io::pstransmit_all(p_file, mnp::beg(10), p2s_out, 6u);
	fast_io::native_file p_copy(fast_io::io_temp);
	auto r_pp = io::pptransmit_some(p_file, -8, fast_io::seek_end, p_copy, 0, fast_io::seek_beg, 8u);
	auto r_pr = io::prtransmit_all(p_file, mnp::end(-2), reg, mnp::end(-2), 2u);
	io::println("P->S=", r_ps.transmitted, " (", std::string_view(p2s_buf, 6), ")",
		" P->P=", r_pp.transmitted, " P->R=", r_pr.transmitted);

	// 4. R -> S, R -> P, R -> R
	char r2s_buf[8]{};
	fast_io::obuffer_view r2s_out(r2s_buf, r2s_buf + sizeof(r2s_buf));
	auto r_rs = io::rstransmit_all(reg, 2u, r2s_out, 6u);
	auto r_rp = io::rptransmit_all(reg, mnp::end(-2), p_copy, mnp::end(0), 2u);
	char reg2_buf[10]{};
	fast_io::ioregion_view reg2(reg2_buf, sizeof(reg2_buf));
	auto r_rr = io::rrtransmit_all(reg, 2u, reg2, mnp::beg(0), 6u);
	io::println("R->S=", r_rs.transmitted, " R->P=", r_rp.transmitted,
		" R->R=", r_rr.transmitted, " reg2=", std::string_view(reg2_buf, 6));
}
</script>
<script type="text/x-code" data-lang="text" data-title="實際輸出（標準輸出）">
S->S transmit: 16
S->S some/all: 6+4 out=0123456789
S->P=2 S->R=6 reg=__STREAM____
P->S=6 (ABCDEF) P->P=8 P->R=2
R->S=6 R->P=2 R->R=6 reg2=STREAM
</script>

<div class="callout note">
  <p class="callout-title">想了解底層原理？</p>
  <p>下一篇日常指南推薦：<a href="#/buffers">使用帶緩衝的檔案與串流</a>，掌握緩衝策略與執行緒安全鎖流。若想查看核心零拷貝分派（<code>sendfile</code>、<code>splice</code>、<code>copy_file_range</code>）與完整的 3×3 分派矩陣實作，請參閱 <a href="#/transmit">Transmit 3×3 零拷貝傳輸矩陣</a>。</p>
</div>
`
});
