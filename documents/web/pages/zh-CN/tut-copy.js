FIO.page('zh-CN', 'tut-copy', {
  title: '在设备之间高速拷贝',
  lead: '无需分配中间缓冲区，直接使用 io::transmit、transmit_some、transmit_all 以及 S/P/R 跨模型传输函数，在顺序流、随机文件偏移与固定内存区域之间高效拷贝数据。',
  badges: [
    { text: '日常指南', kind: 'ok' },
    { text: '交互沙盒', kind: 'info' }
  ],
  html: String.raw`
<h2 id="stream-transmit">1. 流到流直接传输：<code>transmit</code>、<code>transmit_some</code> 与 <code>transmit_all</code></h2>
<p>不再需要自己手写循环分配临时数组去 <code>read</code> 再 <code>write</code>：直接调用 <code>fast_io::io::transmit</code> 即可。当底层两个设备之间支持操作系统零拷贝通道（例如文件或管道之间通过 <code>sendfile</code>、<code>splice</code> 或 <code>copy_file_range</code>）时，数据会直接在内核空间中搬运，根本不经过用户态内存。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::transmit_result fast_io::io::transmit(InStream &&in, OutStream &&out);
fast_io::transmit_result fast_io::io::transmit_some(InStream &&in, OutStream &&out, std::size_t max_bytes);
fast_io::transmit_result fast_io::io::transmit_all(InStream &&in, OutStream &&out, std::size_t exact_bytes);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类别</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>in</code></td><td>可读顺序流</td><td>数据来源，如 <code>ibuf_file</code>、<code>native_file</code>、<code>ibuffer_view</code> 或 <code>make_itranscoder(...)</code>。</td><td>随着字节读取推进源端顺序游标。</td></tr>
      <tr><td><code>out</code></td><td>可写顺序流</td><td>数据去向，如 <code>obuf_file</code>、<code>native_file</code>、<code>obuffer_view</code> 或 <code>fast_io::out()</code>。</td><td>随着字节写出推进目标顺序游标。</td></tr>
      <tr><td><code>max_bytes</code></td><td><code>std::size_t</code></td><td><code>transmit_some</code> 允许传输的最大字节上限。</td><td>若源端在达到 <code>max_bytes</code> 前提前到达 EOF，则会正常停止。</td></tr>
      <tr><td><code>exact_bytes</code></td><td><code>std::size_t</code></td><td><code>transmit_all</code> 严格期望传输的精确字节数。</td><td>如果源端在写满 <code>exact_bytes</code> 前提前遇到 EOF，会立即抛出 <code>fast_io::error</code>（<code>end_of_file</code>）。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>返回 <code>fast_io::transmit_result</code>，其中 <code>res.transmitted</code> 记录实际拷贝的总字节数；不带字节上限的 <code>transmit(in, out)</code> 会一直拷贝到源端 EOF。</div>
  <div class="throws"><strong>异常：</strong>系统读写失败、目标内存溢出或 <code>transmit_all</code> 短读时抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="cross-model-matrix">2. 按端模型挑选跨模型拷贝函数 (S / P / R)</h2>
<p><code>fast_io</code> 中每个端点都属于以下三种模式之一：<strong>S</strong>（顺序流）、<strong>P</strong>（可定位文件偏移）或 <strong>R</strong>（固定边界区域）。跨模型拷贝函数统一以 <code>&lt;源模式&gt;&lt;目标模式&gt;transmit</code> 命名，并且提供带限长的 <code>_some</code> 与定长校验的 <code>_all</code> 变体：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>函数族前缀</th><th>源端模式</th><th>目标端模式</th><th>坐标参数形式</th></tr></thead>
  <tbody>
    <tr><td><code>io::transmit</code></td><td>流（S）</td><td>流（S）</td><td>无需坐标（直接使用双方的顺序游标）</td></tr>
    <tr><td><code>io::sptransmit</code></td><td>流（S）</td><td>定位（P）</td><td>目标坐标：<code>dst_pos</code> 或 <code>(dst_off, dst_anchor)</code></td></tr>
    <tr><td><code>io::srtransmit</code></td><td>流（S）</td><td>区域（R）</td><td>目标区域坐标：<code>dst_reg_pos</code> 或 <code>(dst_off, seek_beg|seek_end)</code></td></tr>
    <tr><td><code>io::pstransmit</code></td><td>定位（P）</td><td>流（S）</td><td>源端坐标：<code>src_pos</code> 或 <code>(src_off, src_anchor)</code></td></tr>
    <tr><td><code>io::pptransmit</code></td><td>定位（P）</td><td>定位（P）</td><td><code>(src, src_pos, dst, dst_pos)</code>，任一侧也可用 <code>(off, anchor)</code></td></tr>
    <tr><td><code>io::prtransmit</code></td><td>定位（P）</td><td>区域（R）</td><td>源坐标 <code>src_pos</code> / <code>(src_off, anchor)</code> 与目标区域坐标 <code>dst_reg_pos</code></td></tr>
    <tr><td><code>io::rstransmit</code></td><td>区域（R）</td><td>流（S）</td><td>源区域坐标：<code>src_reg_pos</code> 或 <code>(src_off, seek_beg|seek_end)</code></td></tr>
    <tr><td><code>io::rptransmit</code></td><td>区域（R）</td><td>定位（P）</td><td>源区域坐标 <code>src_reg_pos</code> 与目标定位坐标 <code>dst_pos</code> / <code>(dst_off, anchor)</code></td></tr>
    <tr><td><code>io::rrtransmit</code></td><td>区域（R）</td><td>区域（R）</td><td><code>src_reg_pos</code> 与 <code>dst_reg_pos</code>（仅接受 <code>beg &ge; 0</code> 或 <code>end &le; 0</code>）</td></tr>
  </tbody>
</table>
</div>

<h2 id="cross-model-api">3. 跨模型调用签名与锚点组合</h2>
<p>在任意 <strong>P</strong> 侧都可以传入 <code>mnp::beg(n)</code>、<code>mnp::cur(n)</code>、<code>mnp::end(n)</code>、<code>fast_io::fpos(off, anchor)</code>、普通非负整数或 <code>(off, seek_beg|seek_cur|seek_end)</code>，并且绝不改变该设备的顺序游标。在任意 <strong>R</strong> 侧仅允许 <code>beg &ge; 0</code> 与 <code>end &le; 0</code>（严禁 <code>cur</code>），写入会严格夹紧在区域容量以内；若外包一层 <code>mnp::tx::atomic_record(reg)</code>，空间不足会在修改目标之前直接抛错中止。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 顺序流 <-> 定位文件 / 固定区域
auto r_sp = fast_io::io::sptransmit(src_stream, dst_pos_dev, dst_pos);
auto r_sr = fast_io::io::srtransmit(src_stream, dst_region, dst_reg_pos);
auto r_ps = fast_io::io::pstransmit_all(src_pos_dev, src_pos, dst_stream, exact_bytes);
auto r_rs = fast_io::io::rstransmit_all(src_region, src_reg_pos, dst_stream, exact_bytes);

// 定位 / 区域 <-> 定位 / 区域（两端均可自由采用单参数 Pos 或双参数 (off, anchor)）
auto r_pp = fast_io::io::pptransmit_some(src_p, src_off, src_anchor, dst_p, dst_off, dst_anchor, max_bytes);
auto r_pr = fast_io::io::prtransmit_all(src_p, src_pos, dst_r, dst_reg_pos, exact_bytes);
auto r_rp = fast_io::io::rptransmit_all(src_r, src_reg_pos, dst_p, dst_pos, exact_bytes);
auto r_rr = fast_io::io::rrtransmit_all(src_r, src_reg_pos, dst_r, dst_reg_pos, exact_bytes);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类别</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>src_stream</code> / <code>dst_stream</code></td><td>顺序设备</td><td><code>ibuf_file</code>、<code>obuf_file</code>、<code>ibuffer_view</code>、<code>obuffer_view</code> 等顺序流。</td><td>使用并推进顺序读写游标。</td></tr>
      <tr><td><code>src_p</code> / <code>dst_pos_dev</code></td><td>可定位设备</td><td>支持按偏移读写的句柄，如 <code>native_file</code>。</td><td>保持顺序游标不动，支持 <code>beg</code>、<code>cur</code> 与 <code>end</code> 锚点。</td></tr>
      <tr><td><code>src_r</code> / <code>dst_region</code></td><td>定容区域</td><td><code>iregion_view</code>、<code>oregion_view</code>、<code>ioregion_view</code>、文件区域或 <code>mnp::tx::atomic_record(reg)</code>。</td><td>拒绝 <code>cur</code> 与正偏移 <code>end(+n)</code>，绝不越界扩展容量。</td></tr>
      <tr><td><code>src_pos</code> / <code>dst_pos</code> / <code>*_reg_pos</code></td><td>起始坐标</td><td>单参数坐标（<code>0</code>、<code>mnp::beg</code>/<code>end</code>、<code>fpos</code> 或 P 侧 <code>mnp::cur</code>）或二元 <code>(off, anchor)</code>。</td><td>在拷贝数据前一次性解析并校验起始字节位置。</td></tr>
      <tr><td><code>max_bytes</code> / <code>exact_bytes</code></td><td><code>std::size_t</code></td><td><code>*_some</code> 的最大上限字节数，或 <code>*_all</code> 要求严格传满的字节数。</td><td>不带后缀的基础版本会持续传输直到源端 EOF 或目标区域抵达上限。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>fast_io::transmit_result</code>，其中 <code>.transmitted</code> 精确记录本次已拷贝字节数。</div>
  <div class="throws"><strong>异常：</strong>坐标非法、OS 读写失败、启用 <code>atomic_record</code> 时空间不足或 <code>*_all</code> 提前遇到 EOF 时抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="interactive-playground">4. 跨模型传输交互沙盒</h2>
<p>尝试把顺序流的数据写入受限区域（<code>srtransmit</code>），切换偏移和模式观察实际效果：</p>
<div class="fio-widget" data-widget="playground" data-config='{"preset":"transmit-sr"}'></div>

<h2 id="compiled-example">5. 完整可运行示例</h2>
<p>以下程序已通过 <code>g++ -std=c++26 -O2 -I include -pthread</code> 编译并实际运行验证：</p>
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
<script type="text/x-code" data-lang="text" data-title="实际输出（标准输出）">
S->S transmit: 16
S->S some/all: 6+4 out=0123456789
S->P=2 S->R=6 reg=__STREAM____
P->S=6 (ABCDEF) P->P=8 P->R=2
R->S=6 R->P=2 R->R=6 reg2=STREAM
</script>

<div class="callout note">
  <p class="callout-title">想了解底层原理？</p>
  <p>下一篇日常指南推荐：<a href="#/buffers">使用带缓冲的文件与流</a>，掌握缓冲策略与线程锁流。如果想查看内核零拷贝分发（<code>sendfile</code>、<code>splice</code>、<code>copy_file_range</code>）及完整的 3×3 分发矩阵实现，请参阅 <a href="#/transmit">Transmit 3×3 零拷贝传输矩阵</a>。</p>
</div>
`
});
