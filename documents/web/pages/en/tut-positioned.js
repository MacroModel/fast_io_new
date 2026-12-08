FIO.page('en', 'tut-positioned', {
  title: 'Positioned Access & Anchors',
  lead: 'Perform random-access reads, formatted writes, scans, and byte fills at exact file offsets using io::pprint, io::pprintln, io::pscan, operations::pfill, pread_all_bytes, and pwrite_all_bytes without moving the sequential stream cursor.',
  badges: [
    { text: 'User Guide', kind: 'ok' },
    { text: 'Interactive Animation', kind: 'info' }
  ],
  html: String.raw`
<h2 id="why-positioned">1. Random-Access I/O Without Moving the Stream Cursor</h2>
<p>Sequential functions such as <code>io::print</code> and <code>io::scan</code> depend on and advance the open file's current seek pointer. When patching file headers, appending trailers, or scanning records from multiple offsets, positioned operations take an explicit byte coordinate on every call and map straight to OS positioned syscalls (such as <code>pread</code> and <code>pwrite</code>).</p>
<p>Three everyday rules apply to every positioned call on <code>fast_io::native_file</code>:</p>
<ul>
  <li><strong>Stream cursor untouched</strong>: calling <code>io::pprint</code>, <code>io::pscan</code>, or <code>operations::pfill</code> never changes where the next sequential <code>io::print</code> will write — even when using <code>mnp::cur(n)</code>.</li>
  <li><strong>Extending past EOF works</strong>: writing past the current end of a regular file extends its size cleanly.</li>
  <li><strong>Exact end offset returned</strong>: formatted and raw positioned helpers return the absolute byte offset immediately after the last written or parsed byte.</li>
</ul>

<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::intfpos_t fast_io::io::pprint(Dev &&dev, Pos pos, Args &&...args);
fast_io::intfpos_t fast_io::io::pprint(Dev &&dev, Off off, Anchor anchor, Args &&...args);

fast_io::intfpos_t fast_io::io::pprintln(Dev &&dev, Pos pos, Args &&...args);
fast_io::intfpos_t fast_io::io::pprintln(Dev &&dev, Off off, Anchor anchor, Args &&...args);

fast_io::intfpos_t fast_io::io::pscan(Dev &&dev, Pos pos, Targets &&...targets);
fast_io::intfpos_t fast_io::io::pscan(Dev &&dev, Off off, Anchor anchor, Targets &&...targets);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>dev</code></td><td>Seekable device</td><td>Positioned file or observer such as <code>fast_io::native_file</code> or <code>posix_io_observer</code>.</td><td>Sequential cursor stays untouched across every call.</td></tr>
      <tr><td><code>pos</code></td><td>Single coordinate</td><td>Non-negative integer (<code>0</code>, <code>12</code>), <code>fast_io::fpos(off, anchor)</code>, <code>mnp::beg(n)</code>, <code>mnp::cur(n)</code>, or <code>mnp::end(n)</code>.</td><td>Compile-time negative constants fail to compile; runtime negatives throw <code>fast_io::error</code>.</td></tr>
      <tr><td><code>off, anchor</code></td><td>Anchored offset pair</td><td>Signed integer offset <code>off</code> paired with <code>fast_io::seek_beg</code>, <code>fast_io::seek_cur</code>, <code>fast_io::seek_end</code>, or a runtime <code>fast_io::seekdir</code> value.</td><td>Resolved once at call time (for example, <code>-3, fast_io::seek_end</code> targets 3 bytes before EOF).</td></tr>
      <tr><td><code>args...</code> / <code>targets...</code></td><td>Values / scan targets</td><td>Printable expressions for <code>pprint</code>/<code>pprintln</code>, or mutable lvalue targets / <code>mnp::*_get</code> helpers for <code>pscan</code>.</td><td><code>pprintln</code> appends a trailing <code>'\n'</code> in the same write; <code>pscan</code> advances solely by bytes actually parsed.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>fast_io::intfpos_t</code> holding the resolved absolute end byte offset (<code>start_offset + bytes_transferred</code>), making sequential offset chaining effortless.</div>
  <div class="throws"><strong>Throws:</strong> Throws <code>fast_io::error</code> comparing equal to <code>fast_io::parse_code::invalid</code> (<code>"Invalid argument"</code>) if the resolved offset is negative, <code>parse_code::end_of_file</code> / <code>invalid</code> on scan failures, or OS I/O errors.</div>
</div>
</div>

<h2 id="anchors">2. Positioned Anchor &amp; Coordinate Rules</h2>
<p>Every positioned function (<code>pprint</code>, <code>pprintln</code>, <code>pscan</code>, <code>pfill</code>, <code>pread_all_bytes</code>, <code>pwrite_all_bytes</code>, and positioned transmit variants) accepts either a unified coordinate object <code>pos</code> or an explicit <code>(off, anchor)</code> pair:</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Coordinate Form</th><th>Anchor Reference</th><th>Effect on Stream Cursor</th><th>Negative Offsets Allowed?</th></tr></thead>
  <tbody>
    <tr><td><code>12</code> (plain integer)</td><td>File start (<code>beg</code>)</td><td>Does not move cursor</td><td>Static negative fails to compile; runtime negative throws <code>Invalid argument</code> (<code>parse_code::invalid</code>).</td></tr>
    <tr><td><code>mnp::beg(n)</code></td><td>File start (<code>n</code> bytes from <code>0</code>)</td><td>Does not move cursor</td><td><code>n &ge; 0</code>; negative constant rejected at compile time, negative runtime value throws <code>parse_code::invalid</code>.</td></tr>
    <tr><td><code>mnp::cur(n)</code></td><td>Current stream seek pointer <code>&plusmn; n</code></td><td><strong>Reads cursor, never moves it</strong></td><td>Yes! Negative <code>n</code> steps backward from the current stream cursor without moving it (provided <code>cursor + n &ge; 0</code>).</td></tr>
    <tr><td><code>mnp::end(n)</code></td><td>Current EOF <code>&plusmn; n</code></td><td>Does not move cursor</td><td>Yes: <code>mnp::end(-4)</code> patches 4 bytes before EOF; <code>mnp::end(0)</code> appends at EOF; <code>mnp::end(+n)</code> writes past EOF.</td></tr>
    <tr><td><code>fast_io::fpos(off, anchor)</code> / <code>mnp::fpos</code></td><td>Any anchor (defaults to <code>seek_beg</code>)</td><td>Does not move cursor</td><td>Follows the chosen anchor (<code>seek_beg</code>, <code>seek_cur</code>, <code>seek_end</code>, or runtime <code>seekdir</code>).</td></tr>
    <tr><td><code>(off, fast_io::seek_beg | seek_cur | seek_end)</code></td><td>Explicit two-argument form</td><td>Does not move cursor</td><td>Same validation: final resolved file offset must be <code>&ge; 0</code>.</td></tr>
  </tbody>
</table>
</div>

<div class="callout tip">
  <p class="callout-title">Key behavior of <code>mnp::cur(n)</code> on positioned writes</p>
  <p>If sequential <code>io::print(f, "0123456789")</code> leaves the stream cursor at byte <code>10</code>, calling <code>io::pprint(f, mnp::cur(-4), "ABCD")</code> resolves <code>10 - 4 = 6</code>, writes <code>"ABCD"</code> over bytes <code>[6, 10)</code>, and returns <code>10</code> — while the stream cursor <strong>stays at 10</strong>, so the next <code>io::print(f, "Z")</code> writes <code>'Z'</code> at byte <code>10</code>, yielding <code>012345ABCDZ</code>.</p>
</div>

<h2 id="raw-positioned">3. Raw Byte Fills &amp; Unformatted Read/Write</h2>
<p>When working with binary headers, zeroing padding bytes, or loading exact byte slices into structs or buffers, call <code>operations::pfill</code>, <code>operations::pread_all_bytes</code>, and <code>operations::pwrite_all_bytes</code>:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::intfpos_t fast_io::operations::pfill(Dev &&dev, Pos pos, std::size_t count, std::byte fill_byte);
fast_io::intfpos_t fast_io::operations::pfill(Dev &&dev, Off off, Anchor anchor, std::size_t count, std::byte fill_byte);

fast_io::intfpos_t fast_io::operations::pread_all_bytes(Dev &&dev, Pos pos, std::byte *dest, std::size_t len);
fast_io::intfpos_t fast_io::operations::pwrite_all_bytes(Dev &&dev, Pos pos, std::byte const *src, std::size_t len);
// Each also accepts (dev, off, anchor, ptr, len)
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>dev</code></td><td>Positioned device</td><td>Seekable file handle such as <code>fast_io::native_file</code>.</td><td>Supports both <code>Pos</code> and <code>(off, anchor)</code> coordinates.</td></tr>
      <tr><td><code>pos</code> / <code>off, anchor</code></td><td>Byte coordinate</td><td>Same positioned anchor rules (<code>beg</code>, <code>cur</code>, <code>end</code>, plain integer, or <code>fpos</code>).</td><td>Validated before issuing syscalls.</td></tr>
      <tr><td><code>count</code> / <code>len</code></td><td><code>std::size_t</code></td><td>Exact number of bytes to fill, read, or write.</td><td>If fewer than <code>len</code> bytes exist on <code>pread_all_bytes</code>, throws <code>fast_io::error</code>.</td></tr>
      <tr><td><code>fill_byte</code></td><td><code>std::byte</code></td><td>Single byte pattern repeated <code>count</code> times (e.g., <code>std::byte{'!'}</code> or <code>std::byte{0}</code>).</td><td>Useful for zero-initializing fixed binary file slots.</td></tr>
      <tr><td><code>dest</code> / <code>src</code></td><td>Byte / char pointer</td><td>Destination buffer for reading or source buffer for writing (char or <code>std::byte</code> pointers are accepted).</td><td>Reads/writes all <code>len</code> bytes cleanly.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Absolute end byte offset (<code>start_offset + transferred_bytes</code>) as <code>fast_io::intfpos_t</code>.</div>
  <div class="throws"><strong>Throws:</strong> Throws <code>fast_io::error</code> on negative resolved offset, premature EOF on <code>pread_all_bytes</code>, or OS syscall error.</div>
</div>
</div>

<h2 id="visual-anim">4. Interactive Anchor Visualization</h2>
<p>Watch how <code>io::pprint</code> resolves <code>mnp::end(-4)</code> against a 16-byte buffer and try switching between <code>beg</code>, <code>cur</code>, and <code>end</code> anchors:</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"pprint","value":"TAIL","offset":-4,"anchor":"end","bufSize":16}'></div>

<h2 id="compiled-example">5. Complete Compiled Example</h2>
<p>Compiled and executed with <code>g++ -std=c++26 -O2 -I include -pthread</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_positioned_demo.cc">
#include <cstddef>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace ops = fast_io::operations;

static std::string read_all_temp(fast_io::native_file &f)
{
	auto const sz = fast_io::file_size(f);
	std::string out(sz, '\0');
	ops::pread_all_bytes(f, 0, out.data(), out.size());
	return out;
}

int main()
{
	fast_io::native_file f(fast_io::io_temp);

	// 1. Sequential write places stream cursor at 10
	io::print(f, "0123456789");

	// 2. mnp::cur(-4) reads current stream cursor (10 - 4 = 6) WITHOUT moving it
	auto end1 = io::pprint(f, mnp::cur(-4), "ABCD");
	io::print(f, "Z"); // Still appends at cursor 10 -> "012345ABCDZ"
	io::println("after mnp::cur(-4) + print(\"Z\"): end1=", end1,
		" cursor=", ops::io_stream_seek_bytes(f, 0, fast_io::seekdir::cur),
		" content=", read_all_temp(f));

	// 3. All anchor coordinate forms on pprint / pprintln
	auto e_end_seek = io::pprint(f, -3, fast_io::seek_end, "XYZ"); // 11 - 3 = 8 -> [8, 11)
	auto e_end_zero = io::pprint(f, mnp::end(0), "+tail");          // 11 -> [11, 16)
	auto e_fpos     = io::pprint(f, fast_io::fpos(2), "ab");        // beg(2) -> [2, 4)
	auto e_beg_seek = io::pprint(f, 0, fast_io::seek_beg, "HI");    // [0, 2)
	io::println("offsets: end(-3)=", e_end_seek, " end(0)=", e_end_zero,
		" fpos(2)=", e_fpos, " beg(0)=", e_beg_seek);
	io::println("file_now=", read_all_temp(f));

	// 4. Positioned raw fill, write, and read
	ops::pfill(f, mnp::end(0), 3u, std::byte{'!'});
	char const patch[] = "OK";
	ops::pwrite_all_bytes(f, 6, fast_io::seek_beg, patch, 2u);
	io::println("after pfill+pwrite: ", read_all_temp(f));

	// 5. Positioned scanning with pscan across anchors
	fast_io::native_file sf(fast_io::io_temp);
	io::pprintln(sf, mnp::beg(0), "12 34 56");
	int a{}, b{}, c{};
	auto n1 = io::pscan(sf, mnp::beg(0), a);
	auto n2 = io::pscan(sf, 3, fast_io::seek_beg, b);
	auto n3 = io::pscan(sf, mnp::end(-3), c);
	io::println("pscan: a=", a, " (next=", n1, "), b=", b, " (next=", n2, "), c=", c, " (next=", n3, ")");

	// 6. Runtime negative offset throws parse_code::invalid ("Invalid argument")
	try
	{
		int runtime_neg = -1;
		(void)io::pprint(f, runtime_neg, "bad");
	}
	catch (fast_io::error const &e)
	{
		io::println("runtime_neg: err=", e, " is_invalid=", (e == fast_io::parse_code::invalid));
	}
}
</script>
<script type="text/x-code" data-lang="text" data-title="Observed output (stdout)">
after mnp::cur(-4) + print("Z"): end1=10 cursor=11 content=012345ABCDZ
offsets: end(-3)=11 end(0)=16 fpos(2)=4 beg(0)=2
file_now=HIab45ABXYZ+tail
after pfill+pwrite: HIab45OKXYZ+tail!!!
pscan: a=12 (next=2), b=34 (next=5), c=56 (next=8)
runtime_neg: err=Invalid argument is_invalid=1
</script>

<div class="callout note">
  <p class="callout-title">Want to know how it works?</p>
  <p>Next up in the User Guide: <a href="#/tut-memory">Memory Buffers &amp; Regions</a> for fixed-capacity memory slices and bounded file windows. Want the internal normalization cascade, pread/pwrite lowering, and sliding 4 KiB <code>pscan</code> window architecture? See <a href="#/positioned">P · Positioned Semantics (pprint / pscan)</a>.</p>
</div>
`
});
