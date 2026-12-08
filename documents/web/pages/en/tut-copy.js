FIO.page('en', 'tut-copy', {
  title: 'Fast Copying (transmit)',
  lead: 'Transfer raw bytes directly between streams, positioned file offsets, and bounded memory regions using io::transmit, transmit_some, transmit_all, and the S/P/R cross-model transmit family without intermediate string buffers.',
  badges: [
    { text: 'User Guide', kind: 'ok' },
    { text: 'Live Playground', kind: 'info' }
  ],
  html: String.raw`
<h2 id="stream-transmit">1. Copying Between Streams: <code>transmit</code>, <code>transmit_some</code> &amp; <code>transmit_all</code></h2>
<p>Instead of manually looping <code>read</code> and <code>write</code> buffers, call <code>fast_io::io::transmit</code>. When the OS supports zero-copy syscalls (such as copying between two files or pipes via <code>sendfile</code> / <code>splice</code> / <code>copy_file_range</code>), <code>fast_io</code> transfers data straight inside the kernel without even pulling bytes into user space.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::transmit_result fast_io::io::transmit(InStream &&in, OutStream &&out);
fast_io::transmit_result fast_io::io::transmit_some(InStream &&in, OutStream &&out, std::size_t max_bytes);
fast_io::transmit_result fast_io::io::transmit_all(InStream &&in, OutStream &&out, std::size_t exact_bytes);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>in</code></td><td>Readable stream</td><td>Input source such as <code>ibuf_file</code>, <code>native_file</code>, <code>ibuffer_view</code>, or <code>make_itranscoder(...)</code>.</td><td>Sequential cursor advances as bytes are read.</td></tr>
      <tr><td><code>out</code></td><td>Writable stream</td><td>Output sink such as <code>obuf_file</code>, <code>native_file</code>, <code>obuffer_view</code>, or <code>fast_io::out()</code>.</td><td>Sequential cursor advances as bytes are written.</td></tr>
      <tr><td><code>max_bytes</code></td><td><code>std::size_t</code></td><td>Upper bound on bytes to transfer (on <code>transmit_some</code>).</td><td>Stops cleanly at EOF if fewer than <code>max_bytes</code> remain.</td></tr>
      <tr><td><code>exact_bytes</code></td><td><code>std::size_t</code></td><td>Exact byte count expected (on <code>transmit_all</code>).</td><td>Throws <code>fast_io::error</code> (<code>end_of_file</code>) if <code>in</code> ends before transferring <code>exact_bytes</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>fast_io::transmit_result</code> carrying <code>res.transmitted</code> (total bytes copied). Notice <code>transmit(in, out)</code> copies until source EOF.</div>
  <div class="throws"><strong>Throws:</strong> Throws <code>fast_io::error</code> on OS read/write failure, destination overflow, or short read in <code>transmit_all</code>.</div>
</div>
</div>

<h2 id="cross-model-matrix">2. Choosing the Right Cross-Model Function (S / P / R)</h2>
<p>Every endpoint uses one of three access models: <strong>S</strong> (sequential stream), <strong>P</strong> (positioned file offset), or <strong>R</strong> (bounded memory or file region). Each cross-model helper is named <code>&lt;src&gt;&lt;dst&gt;transmit</code> (with <code>_some</code> and <code>_all</code> variants for bounded transfers):</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Function Prefix</th><th>Source Model</th><th>Destination Model</th><th>Coordinate Arguments</th></tr></thead>
  <tbody>
    <tr><td><code>io::transmit</code></td><td>Stream (S)</td><td>Stream (S)</td><td>None (uses both sequential cursors)</td></tr>
    <tr><td><code>io::sptransmit</code></td><td>Stream (S)</td><td>Positioned (P)</td><td>Destination coordinate: <code>dst_pos</code> or <code>(dst_off, dst_anchor)</code></td></tr>
    <tr><td><code>io::srtransmit</code></td><td>Stream (S)</td><td>Region (R)</td><td>Destination region coordinate: <code>dst_reg_pos</code> or <code>(dst_off, seek_beg|seek_end)</code></td></tr>
    <tr><td><code>io::pstransmit</code></td><td>Positioned (P)</td><td>Stream (S)</td><td>Source coordinate: <code>src_pos</code> or <code>(src_off, src_anchor)</code></td></tr>
    <tr><td><code>io::pptransmit</code></td><td>Positioned (P)</td><td>Positioned (P)</td><td><code>(src, src_pos, dst, dst_pos)</code> or <code>(off, anchor)</code> on each side</td></tr>
    <tr><td><code>io::prtransmit</code></td><td>Positioned (P)</td><td>Region (R)</td><td><code>src_pos</code> / <code>(src_off, anchor)</code> and <code>dst_reg_pos</code> / <code>(dst_off, seek_beg|seek_end)</code></td></tr>
    <tr><td><code>io::rstransmit</code></td><td>Region (R)</td><td>Stream (S)</td><td>Source region coordinate: <code>src_reg_pos</code> or <code>(src_off, seek_beg|seek_end)</code></td></tr>
    <tr><td><code>io::rptransmit</code></td><td>Region (R)</td><td>Positioned (P)</td><td><code>src_reg_pos</code> / <code>(src_off, seek_beg|seek_end)</code> and <code>dst_pos</code> / <code>(dst_off, anchor)</code></td></tr>
    <tr><td><code>io::rrtransmit</code></td><td>Region (R)</td><td>Region (R)</td><td><code>src_reg_pos</code> and <code>dst_reg_pos</code> (each accepts <code>beg</code> or <code>end &le; 0</code>)</td></tr>
  </tbody>
</table>
</div>

<h2 id="cross-model-api">3. Cross-Model Signatures &amp; Anchors</h2>
<p>On any <strong>P</strong> side you can pass <code>mnp::beg(n)</code>, <code>mnp::cur(n)</code>, <code>mnp::end(n)</code>, <code>fast_io::fpos(off, anchor)</code>, a plain non-negative offset, or <code>(off, seek_beg|seek_cur|seek_end)</code> without disturbing sequential cursors. On any <strong>R</strong> side only <code>beg &ge; 0</code> and <code>end &le; 0</code> (never <code>cur</code>) are valid, and writes stay strictly clamped within region capacity (or reject early when wrapped in <code>mnp::tx::atomic_record</code>).</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Stream <-> Positioned / Region
auto r_sp = fast_io::io::sptransmit(src_stream, dst_pos_dev, dst_pos);
auto r_sr = fast_io::io::srtransmit(src_stream, dst_region, dst_reg_pos);
auto r_ps = fast_io::io::pstransmit_all(src_pos_dev, src_pos, dst_stream, exact_bytes);
auto r_rs = fast_io::io::rstransmit_all(src_region, src_reg_pos, dst_stream, exact_bytes);

// Positioned / Region <-> Positioned / Region (single Pos or (off, anchor) on either side)
auto r_pp = fast_io::io::pptransmit_some(src_p, src_off, src_anchor, dst_p, dst_off, dst_anchor, max_bytes);
auto r_pr = fast_io::io::prtransmit_all(src_p, src_pos, dst_r, dst_reg_pos, exact_bytes);
auto r_rp = fast_io::io::rptransmit_all(src_r, src_reg_pos, dst_p, dst_pos, exact_bytes);
auto r_rr = fast_io::io::rrtransmit_all(src_r, src_reg_pos, dst_r, dst_reg_pos, exact_bytes);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>src_stream</code> / <code>dst_stream</code></td><td>Sequential device</td><td>Stream source/sink (<code>ibuf_file</code>, <code>obuf_file</code>, <code>ibuffer_view</code>, <code>obuffer_view</code>).</td><td>Uses and advances the sequential stream cursor.</td></tr>
      <tr><td><code>src_p</code> / <code>dst_pos_dev</code></td><td>Positioned device</td><td>Seekable file handle such as <code>native_file</code>.</td><td>Sequential cursor stays untouched; accepts <code>beg</code>, <code>cur</code>, or <code>end</code> anchors.</td></tr>
      <tr><td><code>src_r</code> / <code>dst_region</code></td><td>Bounded region</td><td><code>iregion_view</code>, <code>oregion_view</code>, <code>ioregion_view</code>, file region, or <code>mnp::tx::atomic_record(reg)</code>.</td><td>Rejects <code>cur</code> and positive <code>end(+n)</code>; never extends past fixed region capacity.</td></tr>
      <tr><td><code>src_pos</code> / <code>dst_pos</code> / <code>*_reg_pos</code></td><td>Coordinate</td><td>Unified coordinate (<code>0</code>, <code>mnp::beg</code>/<code>end</code>, <code>fpos</code>, or <code>mnp::cur</code> on P) or 2-argument <code>(off, anchor)</code>.</td><td>Evaluated once at call entry before copying bytes.</td></tr>
      <tr><td><code>max_bytes</code> / <code>exact_bytes</code></td><td><code>std::size_t</code></td><td>Optional cap (<code>*_some</code>) or mandatory count (<code>*_all</code>).</td><td>Without <code>_some</code>/<code>_all</code>, unbounded copy runs until source EOF or destination region limit.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>fast_io::transmit_result</code> whose <code>.transmitted</code> field records the exact byte count transferred.</div>
  <div class="throws"><strong>Throws:</strong> Throws <code>fast_io::error</code> on invalid coordinates, OS errors, region overflow under <code>atomic_record</code>, or short reads in <code>*_all</code>.</div>
</div>
</div>

<h2 id="interactive-playground">4. Interactive Cross-Model Playground</h2>
<p>Experiment with copying from a stream into a bounded region (<code>srtransmit</code>) and compare coordinate presets below:</p>
<div class="fio-widget" data-widget="playground" data-config='{"preset":"transmit-sr"}'></div>

<h2 id="compiled-example">5. Complete Compiled Example</h2>
<p>Compiled and executed with <code>g++ -std=c++26 -O2 -I include -pthread</code>:</p>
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
<script type="text/x-code" data-lang="text" data-title="Observed output (stdout)">
S->S transmit: 16
S->S some/all: 6+4 out=0123456789
S->P=2 S->R=6 reg=__STREAM____
P->S=6 (ABCDEF) P->P=8 P->R=2
R->S=6 R->P=2 R->R=6 reg2=STREAM
</script>

<div class="callout note">
  <p class="callout-title">Want to know how it works?</p>
  <p>Next up in the User Guide: <a href="#/buffers">Buffered Files &amp; Streams</a> for tuning buffering and thread safety. Want the kernel zero-copy paths (<code>sendfile</code>, <code>splice</code>, <code>copy_file_range</code>) and full cross-model dispatch rules? See <a href="#/transmit">Zero-Copy Cross-Model Transmit</a>.</p>
</div>
`
});
