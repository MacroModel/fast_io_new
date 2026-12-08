FIO.page('en', 'positioned', {
  title: 'P · Positioned Semantics (pprint / pscan)',
  lead: 'Explicit non-negative fast_io::intfpos_t byte addressing: cursor-free random file I/O that never mutates shared seek state, allows file extension, and returns exact consumed end offsets.',
  badges: [
    { kind: 'layer-positioned', text: 'P · Positioned' },
    { kind: 'ok', text: 'Cursor-Free Explicit Offset' }
  ],
  html: String.raw`
<div class="callout note"><strong>Using fast_io in an app?</strong> See the User Guide: <a href="#/tut-positioned">Positioned Access &amp; Anchors</a></div>
<h2 id="offset-invariance">1. Explicit <code>intfpos_t</code> Offsets &amp; Cursor Invariance</h2>
<p>The <strong>Positioned (P)</strong> model replaces the implicit mutable seek cursor <span class="math">σ</span> with an explicit byte address <code>fast_io::intfpos_t offset</code> on every call, lowering directly to OS positioned syscalls (<code>pread</code>/<code>pwrite</code>/<code>preadv</code>/<code>pwritev</code> on POSIX, overlapped offsets on Win32/NT, or kernel ring SQEs under <a href="#/sync-async"><code>mnp::async</code></a>). Its implementation in <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="9">operations/region/impl.h</a> upholds four strict guarantees:</p>
<ul>
  <li><strong>Shared cursor invariance</strong>: positioned reads and writes never inspect or modify the handle's underlying stream seek pointer. A stream writer and concurrent positioned readers/writers on the same <code>native_file</code> never interfere through <span class="math">σ</span>.</li>
  <li><strong>File extension allowed</strong>: unlike bounded <a href="#/region">Region (R)</a> views, <code>pprint</code>, <code>pwrite_all</code>, and <code>pfill</code> may write at or past the current EOF, extending regular files when supported by the OS.</li>
  <li><strong>Exact scanner offset advancement</strong>: <code>io::pscan</code> reads through <code>positioned_scan_stream</code> (<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="950">impl.h</a>) with an internal 4 KiB sliding read-ahead window (<code>cap_elems = 4096u / sizeof(Char)</code>), but returns <code>exact_cursor_offset()</code> — advancing <strong>solely by the bytes actually consumed by the scanner</strong>, never by the read-ahead chunk size.</li>
  <li><strong>Negative offset rejection</strong>: any <code>offset &lt; 0</code> throws <code>parse_code::invalid</code> (<code>std::parse_errc::invalid</code> under <code>-fherbceptions</code>) prior to issuing any syscall (<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="317">impl.h</a>).</li>
</ul>

<h2 id="positioned-concepts">2. Positioned Device Concepts &amp; Normalization Cascade</h2>
<p>Positioned endpoints are normalized through the canonical cascade <code>positioned_in_normalize</code> / <code>positioned_out_normalize</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="328">region_io.h</a>): <code>positioned_*_ref_define</code> &rarr; <code>positioned_io_ref_define</code> &rarr; directional stream ref &rarr; <code>io_stream_ref_define</code> &rarr; raw device.</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Concept / Struct</th><th>Header</th><th>Requirement &amp; Semantics</th></tr></thead>
  <tbody>
    <tr><td><code>positioned_input_device</code> / <code>positioned_output_device</code> / <code>positioned_io_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="455">region_io.h</a></td><td>Normalized observer satisfies <code>pread_*_underflow_define</code> or <code>pwrite_*_overflow_define</code> (byte or char units).</td></tr>
    <tr><td><code>positioned_byte_input_device</code> / <code>positioned_byte_output_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="542">region_io.h</a></td><td>Explicit byte-addressable positioned device required by <code>pscan</code>, <code>pfill</code>, <code>ptranscode</code>, and cross-model transmit.</td></tr>
    <tr><td><code>positioned_char_input_device</code> / <code>positioned_char_output_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="556">region_io.h</a></td><td>Supports character-element positioned CPOs (<code>pread_some_underflow_define</code> / <code>pwrite_some_overflow_define</code>).</td></tr>
    <tr><td><code>vectored_positioned_input_device</code> / <code>vectored_positioned_output_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="602">region_io.h</a></td><td>Supports scatter/gather <code>scatter_pread_some_bytes_underflow_define</code> / <code>scatter_pwrite_some_bytes_overflow_define</code> (<code>preadv</code>/<code>pwritev</code>).</td></tr>
    <tr><td><code>positioned_transcode_result</code></td><td><a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="34">impl.h</a></td><td>Return struct <code>{ size_t in_consumed; size_t out_written; intfpos_t new_in_offset; intfpos_t new_out_offset; }</code>.</td></tr>
  </tbody>
</table>
</div>

<h2 id="interactive-spr">3. Interactive S · P · R Explorer</h2>
<p>Test how <code>pprint</code>, <code>pprintln</code>, <code>pscan</code>, and cross-model <code>transmit</code> behave at arbitrary offsets, and try setting a negative offset to observe validation:</p>
<div class="fio-widget" data-widget="spr-matrix" data-config='{"model":"positioned","op":"print","offset":4}'></div>

<h2 id="api-reference">4. Complete Positioned API &amp; Parameter Reference</h2>

<h3 id="api-pprint-pscan">4.1 Formatted Positioned I/O (<code>io::pprint</code>, <code>io::pprintln</code>, <code>io::pscan</code>)</h3>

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
  <p>Namespace: <code>fast_io::io</code>. Source: <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="5256">impl.h</a>. Accepts either a single coordinate <code>Pos</code> (non-negative integer, <code>fast_io::fpos</code>, <code>mnp::beg</code>/<code>cur</code>/<code>end</code>) or an anchored <code>(off, sdir)</code> pair. Formats <code>args...</code> using bounded stack staging when possible (or <code>positioned_output_sink</code> for huge payloads), optionally applies stacked <code>make_otranscoder</code> filters, and emits at the resolved byte offset.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>DefaultChar</td><td><code>std::integral</code></td><td>Code unit type used when formatting onto a raw byte-positioned device.</td><td>Defaults to <code>char</code>.</td></tr>
      <tr><td>dev</td><td><code>Dev&amp;&amp;</code> (<code>positioned_output_device</code>, transcoder, or <code>mnp::tx</code>/<code>mnp::async</code>/<code>mnp::parallel</code> wrapped)</td><td>Target positioned device (e.g., <code>native_file&amp;</code>, <code>posix_io_observer</code>). Does not alter the device's stream seek cursor.</td><td>May extend regular files past EOF.</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> or <code>(io_offset_value, positioned_seekdir_anchor)</code></td><td>Either non-negative integer, <code>fpos(off, sdir)</code>, <code>mnp::beg(n&ge;0)</code>, <code>mnp::cur(n)</code>, or <code>mnp::end(n)</code>; or 2-part <code>(off, seek_beg|seek_cur|seek_end|seekdir)</code>.</td><td><code>mnp::cur(n)</code> resolves against the stream cursor without advancing it; compile-time negative plain integers are rejected at compile time.</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code> (<code>printable</code>)</td><td>Printable arguments and manipulators. <code>pprintln</code> appends <code>'\n'</code> in the same formatted span.</td><td>Uses <code>emit_pprint_static_stack_fast_path</code> when statically bounded &le; 512 B.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Absolute end byte offset <code>resolved_offset + bytes_written</code> as <code>fast_io::intfpos_t</code> (or <code>async::task&lt;intfpos_t&gt;</code> under <code>mnp::async</code>).</div>
  <div class="throws"><strong>Throws:</strong> <code>fast_io::error</code> (matching <code>parse_code::invalid</code> / Invalid argument) when resolved offset <code>&lt; 0</code>; <code>parse_code::overflow</code> if end offset overflows <code>intfpos_t</code>; <code>fast_io::error</code> on OS write failure.</div>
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
  <p>Namespace: <code>fast_io::io</code>. Source: <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="5310">impl.h</a>. Parses fields sequentially starting at the resolved byte coordinate via <code>positioned_scan_stream</code> (or <code>itranscoder_window_reader</code> for <code>make_itranscoder</code>).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>DefaultChar</td><td><code>std::integral</code></td><td>Character unit scanned from the sliding buffer window.</td><td>Defaults to <code>char</code> (overridden by transcoder <code>input_char_type</code>).</td></tr>
      <tr><td>dev</td><td><code>Dev&amp;&amp;</code> (<code>positioned_byte_input_device</code> or <code>make_itranscoder</code>)</td><td>Readable positioned device. Reads internally in 4 KiB chunks without advancing the file seek cursor.</td><td>Supports <code>mnp::async</code> for awaitable positioned scan.</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> or <code>(io_offset_value, positioned_seekdir_anchor)</code></td><td>Start coordinate: non-negative integer, <code>fpos</code>, <code>mnp::beg</code>/<code>cur</code>/<code>end</code>, or <code>(off, sdir)</code>.</td><td>Chaining <code>off = io::pscan(f, off, x)</code> reads contiguous fields cleanly.</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code> (scannable targets)</td><td>Mutable variables or scan manipulators populated left-to-right.</td><td>Returns exact absolute end offset even when 4 KiB was prefetched.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>fast_io::intfpos_t</code> equal to <code>resolved_offset + exact_consumed_bytes</code> (for transcoders, decoded input bytes consumed).</div>
  <div class="throws"><strong>Throws:</strong> <code>parse_code::invalid</code> on negative resolved offset or malformed token; <code>parse_code::end_of_file</code> on premature EOF; <code>parse_code::overflow</code> on numeric or offset overflow.</div>
</div>
</div>

<h3 id="api-pfill-ptranscode">4.2 Bulk Fill &amp; Transcoding (<code>operations::pfill</code>, <code>operations::ptranscode</code>)</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename Dev, fast_io::positioned_coordinate Pos = fast_io::intfpos_t>
inline fast_io::intfpos_t pfill(Dev &&dev, Pos pos, std::size_t byte_count,
                                std::byte value = std::byte{}) FAST_IO_HERBCEPTIONS_THROWS;

template <typename Dev, fast_io::io_offset_value Off, fast_io::positioned_seekdir_anchor Anchor>
inline fast_io::intfpos_t pfill(Dev &&dev, Off off, Anchor sdir, std::size_t byte_count,
                                std::byte value = std::byte{}) FAST_IO_HERBCEPTIONS_THROWS;

// ptranscode provides 4 overloads combining Pos and (Off, Anchor) for in and out:
template <typename InDev, fast_io::positioned_coordinate InPos,
          typename OutDev, fast_io::positioned_coordinate OutPos, typename Engine>
inline fast_io::positioned_transcode_result
ptranscode(InDev &&in, InPos in_pos, std::size_t in_bytes,
           OutDev &&out, OutPos out_pos, Engine &&engine) FAST_IO_HERBCEPTIONS_THROWS;
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::operations</code>. Sources: <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="5352">pfill</a>, <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="5398">ptranscode</a>. Fills a positioned byte span in 4 KiB chunks or runs a <code>bounded_transcoder</code> across two positioned endpoints, each supporting <code>Pos</code> and <code>(Off, Anchor)</code>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>dev / in / out</td><td><code>positioned_byte_*_device</code></td><td>Source and/or destination positioned byte devices (<code>in</code> and <code>out</code> may alias the same file at disjoint offsets).</td><td>Cursor-free.</td></tr>
      <tr><td>pos / in_pos / out_pos / off, sdir</td><td><code>positioned_coordinate</code> or <code>(io_offset_value, positioned_seekdir_anchor)</code></td><td>Start coordinates (non-negative integer, <code>fpos</code>, <code>mnp::beg</code>/<code>cur</code>/<code>end</code>, or <code>(off, sdir)</code>).</td><td>Negative resolved offsets throw <code>parse_code::invalid</code>.</td></tr>
      <tr><td>byte_count / in_bytes</td><td><code>std::size_t</code></td><td>Exact number of bytes to fill or read from <code>in</code>.</td><td><code>0u</code> is a no-op returning the resolved start offset.</td></tr>
      <tr><td>value</td><td><code>std::byte</code></td><td>Fill byte written across <code>[abs_offset, abs_offset + byte_count)</code>.</td><td>Defaults to <code>std::byte{}</code> (<code>0x00</code>).</td></tr>
      <tr><td>engine</td><td><code>bounded_transcoder</code></td><td>Transcoder engine (e.g., <code>transcoders::base64_encode{}</code>, <code>lf_to_crlf{}</code>, <code>utf_wire</code>) flushed via <code>transcode_finish</code>.</td><td>Trailing incomplete input units throw <code>parse_code::invalid</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>pfill</code> returns <code>resolved_offset + byte_count</code>; <code>ptranscode</code> returns <code>positioned_transcode_result{in_consumed, out_written, new_in_offset, new_out_offset}</code>.</div>
  <div class="throws"><strong>Throws:</strong> <code>parse_code::invalid</code> on negative resolved offset or trailing partial code unit; <code>parse_code::end_of_file</code> if <code>in</code> hits EOF before <code>in_bytes</code>; <code>parse_code::overflow</code> on offset arithmetic overflow.</div>
</div>
</div>

<h3 id="api-primitives">4.3 Raw Positioned Primitives (<code>pread_*</code>, <code>pwrite_*</code>, <code>scatter_p*</code>)</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
// Source: include/fast_io_core_impl/operations/region/impl.h (L4421-5242)
// Every primitive provides both (dev, Pos pos, ...) and (dev, Off off, Anchor sdir, ...) overloads:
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
  <p>Namespace: <code>fast_io::operations</code>. Source: <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="4421">impl.h</a>. Notice the unified SRP parameter order: <code>(dev, pos_or_off_sdir, ptr, len_or_last)</code> (typed <code>Elem</code> overloads <code>pread_some</code>/<code>pread_all</code>/<code>pwrite_some</code>/<code>pwrite_all</code> also check <code>count * sizeof(Elem)</code> against overflow).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>dev</td><td><code>positioned_byte_input_device</code> / <code>positioned_byte_output_device</code></td><td>Positioned device or observer.</td><td>Vectored devices clamp batch size to <code>max_iov</code> (&le; 1024) and coalesce tiny scatters.</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> or <code>(io_offset_value, positioned_seekdir_anchor)</code></td><td>Positioned byte coordinate resolving to a non-negative offset (<code>abs &ge; 0</code>).</td><td>Never mutates device stream cursor; <code>mnp::cur</code> reads cursor passively.</td></tr>
      <tr><td>first, last / dst, src, bytes</td><td>Pointer pair or pointer + size</td><td>Destination/source memory span. <code>bytes != 0</code> requires non-null pointer.</td><td>Checked against address &amp; integer overflow.</td></tr>
      <tr><td>scatters, n</td><td><code>io_scatter_t const*</code>, <code>std::size_t</code></td><td>Array of <code>n</code> <code>{base, len}</code> scatter descriptors transferred contiguously at the resolved offset.</td><td><code>n == 0</code> returns immediately.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>*_some</code> returns end pointer or count transferred; <code>scatter_*_some_*</code> returns <code>io_scatter_status_t{position, position_in_scatter}</code>; <code>*_all*</code> returns <code>void</code>.</div>
  <div class="throws"><strong>Throws:</strong> <code>parse_code::invalid</code> on negative resolved offset or null buffer with non-zero length; <code>parse_code::end_of_file</code> if <code>pread_all*</code> hits EOF early; <code>parse_code::overflow</code> on arithmetic overflow.</div>
</div>
</div>

<h2 id="anchors">5. Base Anchors &amp; Coordinate Types (<code>mnp::beg</code> / <code>cur</code> / <code>end</code> &amp; <code>seek_*</code>)</h2>
<p>Beyond plain non-negative integers, every Positioned operation accepts anchored coordinates defined in <a class="src" data-src="include/fast_io_core_impl/concepts/type.h" data-line="166">concepts/type.h</a> and exported in <a class="src" data-src="share/fast_io/fast_io_inc/core.inc" data-line="381">core.inc</a>:</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Coordinate Form</th><th>Anchor &amp; Concept Rules</th><th>Cursor &amp; Error Behavior</th></tr></thead>
  <tbody>
    <tr><td>Plain integer <code>n</code>, <code>mnp::beg(n)</code>, or <code>(off, seek_beg)</code></td><td>Measured from byte <code>0</code> (equivalent to <code>fast_io::fpos(n, seek_beg)</code>).</td><td>Compile-time negative plain constants fail the concept constraint; runtime negatives throw <code>fast_io::error</code> (<code>Invalid argument</code>, equal to <code>parse_code::invalid</code>).</td></tr>
    <tr><td><code>mnp::cur(delta)</code> or <code>(delta, seek_cur)</code></td><td>Measured relative to the device's current stream cursor <span class="math">σ</span>.</td><td>Reads <span class="math">σ</span> without advancing it; throws if <span class="math">σ + delta &lt; 0</span>.</td></tr>
    <tr><td><code>mnp::end(delta)</code> or <code>(delta, seek_end)</code></td><td>Measured relative to the current EOF position.</td><td>Accepts negative or non-negative deltas (patching tails or appending past EOF) and returns the absolute end byte offset.</td></tr>
    <tr><td><code>fast_io::fpos(off, anc)</code> / runtime <code>seekdir</code></td><td>Pairs offset with static <code>seek_beg</code>/<code>seek_cur</code>/<code>seek_end</code> or runtime <code>fast_io::seekdir</code>.</td><td>All anchor types and helpers are exported in module <code>core.inc</code>.</td></tr>
  </tbody>
</table>
</div>
<script type="text/x-code" data-lang="cpp" data-title="All Positioned coordinate forms compiled &amp; verified (g++ -std=c++26)">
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
	io::print(pf, "0123456789"); // stream cursor sigma == 10
	auto e1 = io::pprint(pf, mnp::beg(2), " 99 ");                 // [2..6) -> 6
	auto e2 = io::pprint(pf, mnp::cur(-4), "CD");                // 10-4=6 -> [6..8), sigma stays 10
	auto e3 = io::pprint(pf, -2, fast_io::seek_end, "YZ");       // 10-2=8 -> [8..10)
	auto e4 = io::pprint(pf, fast_io::fpos(0, fast_io::seek_end), "+END"); // [10..14)
	io::print(pf, "!");                                          // proves sigma stayed 10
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
<script type="text/x-code" data-lang="text" data-title="Observed Output">
P static_neg=0 e=6,8,10,14 buf=01 99 CDYZ!END pscan=99@5 dyn_neg=1
</script>

<h2 id="verified-example">6. Compiled &amp; Verified C++26 Examples</h2>
<p>Compiled and executed with <code>g++ -std=c++26 -O2 -I include -pthread</code>, verifying cursor invariance across <code>pprint</code>/<code>pscan</code>, exact <code>pscan</code> byte advancement, negative offset rejection, <code>pfill</code>, <code>ptranscode</code>, and lock-free multi-threaded positioned writes:</p>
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

    /* 1. Stream cursor sits at 5; positioned ops do not mutate it */
    io::print(f, "HEAD:");
    auto const cur_before{ops::io_stream_seek_bytes(f, 0, fast_io::seekdir::cur)};

    /* 2. pprint extends file past EOF at offset 32 while leaving cursor at 5 */
    auto const p_end{io::pprint(f, 32, 123, " ", 4567, " ", 89, " tail")};
    auto const cur_after{ops::io_stream_seek_bytes(f, 0, fast_io::seekdir::cur)};

    /* 3. pscan advances solely by scanner-consumed bytes (never 4 KiB chunk size) */
    std::uint_least64_t a{}, b{}, c{};
    auto const off1{io::pscan(f, 32, a)};
    auto const off2{io::pscan(f, off1, b)};
    auto const off3{io::pscan(f, off2, c)};

    /* 4. Negative offset throws parse_code::invalid */
    bool neg_rejected{};
    try
    {
        (void)io::pprint(f, -1, "bad");
    }
    catch (fast_io::error e)
    {
        neg_rejected = (e == fast_io::parse_code::invalid);
    }

    /* 5. pfill + ptranscode (Base64 encode) + low-level pread_all_bytes */
    auto const fill_end{ops::pfill(f, 16, 8u, std::byte{'*'})};
    ops::pwrite_all_bytes(f, 64, "hello", 5u);
    auto const tr{ops::ptranscode(f, 64, 5u, f, 80, fast_io::transcoders::base64_encode{})};

    char b64_read[8]{};
    ops::pread_all_bytes(f, 80, b64_read, sizeof(b64_read));
    char stars[8]{};
    ops::pread_all_bytes(f, 16, stars, sizeof(stars));

    /* 6. Disjoint parallel positioned writes without mutex */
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
<script type="text/x-code" data-lang="text" data-title="Observed Output (g++ 15.2.0 -std=c++26 -O2)">
cursor_before=5 cursor_after=5 pprint_end=48
pscan_vals=123,4567,89 offsets=35,40,43
neg_rejected=1 pfill_end=24 fill=********
ptranscode: in=5 out=8 new_in=69 new_out=88 b64=aGVsbG8=
parallel_slots: SLOT1=10 | SLOT2=20
</script>
<p>See also the async positioned file example in <a class="src" data-src="examples/0044.async/positioned_file.cc" data-line="1">positioned_file.cc</a> and the cross-model walkthrough in <a class="src" data-src="examples/0044.async/stream_positioned_region_models.cc" data-line="1">stream_positioned_region_models.cc</a>.</p>
`
});
