FIO.page('en', 'tut-memory', {
  title: 'Memory Buffers & Regions',
  lead: 'Format and parse directly inside caller-owned RAM using ibuffer_view and obuffer_view, slice bounded fixed-capacity windows with iregion_view, oregion_view, ioregion_view, subregion, io::rprint, io::rscan, operations::rfill, and open fixed file regions.',
  badges: [
    { text: 'User Guide', kind: 'ok' },
    { text: 'Zero-Allocation RAM & Regions', kind: 'info' }
  ],
  html: String.raw`
<h2 id="stream-views">1. Streaming Directly in RAM: <code>obuffer_view</code> &amp; <code>ibuffer_view</code></h2>
<p>When you already own a memory buffer and want zero heap allocations, wrap it as an in-memory sequential stream. <code>fast_io::obuffer_view</code> writes forward across a fixed byte range until full, while <code>fast_io::ibuffer_view</code> scans sequentially across an existing range such as a <code>std::string_view</code> or array span.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::obuffer_view obv(char *first, char *last);
fast_io::ibuffer_view ibv(char const *first, char const *last);
fast_io::ibuffer_view ibv_range(ContiguousRange const &r); // e.g., std::string_view

// Helpful obuffer_view observers: obv.data(), obv.size(), obv.capacity(), obv.cbegin(), obv.cend(), obv.clear()
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>first, last</code></td><td>Pointer pair</td><td>Half-open contiguous range <code>[first, last)</code> in caller-owned memory.</td><td>Note that <code>ibuffer_view</code> takes <code>(first, last)</code> or a range — not <code>(ptr, len)</code>.</td></tr>
      <tr><td><code>r</code></td><td>Contiguous view / span</td><td>A contiguous range such as <code>std::string_view</code> (pass pointers for fixed C arrays).</td><td>Does not copy bytes; stays non-owning and cheap to pass.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> An in-memory stream usable directly with <code>io::print</code>, <code>io::scan</code>, and <code>io::transmit</code>.</div>
  <div class="throws"><strong>Throws:</strong> Construction is <code>noexcept</code>. Writing past <code>obuffer_view</code> capacity throws <code>fast_io::error</code>; scanning past <code>ibuffer_view</code> end throws EOF.</div>
</div>
</div>

<h2 id="region-views">2. Bounded Region Views &amp; Atomic Writes (<code>rprint</code>, <code>rscan</code>, <code>rfill</code>)</h2>
<p>Unlike sequential stream views, a <strong>region</strong> represents a fixed-size, randomly addressable byte window <code>[0, len)</code> that never grows past EOF. Both RAM spans (<code>iregion_view</code>, <code>oregion_view</code>, <code>ioregion_view</code>) and bounded file windows share the same operations: <code>io::rprint</code>, <code>io::rprintln</code>, <code>io::rscan</code>, <code>operations::rfill</code>, <code>operations::rread_all_bytes</code>, and <code>.subregion(...)</code>.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::iregion_view  ireg(char const *ptr, std::size_t len);
fast_io::oregion_view  oreg(char *ptr, std::size_t len);
fast_io::ioregion_view ioreg(char *ptr, std::size_t len);

std::size_t fast_io::io::rprint(Reg &&reg, RegPos pos, Args &&...args);
std::size_t fast_io::io::rprintln(Reg &&reg, RegPos pos, Args &&...args);
std::size_t fast_io::io::rscan(Reg &&reg, RegPos pos, Targets &&...targets);
std::size_t fast_io::operations::rfill(Reg &&reg, RegPos pos, std::size_t count, std::byte fill_byte);
// All four also accept two-argument (off, anchor) with fast_io::seek_beg or fast_io::seek_end

auto sub1 = reg.subregion(pos, len);
auto sub2 = reg.subregion(off, anchor, len);
auto sub3 = reg.subregion(off, len, anchor);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>ptr, len</code></td><td>Pointer &amp; byte length</td><td>Backing memory pointer and fixed capacity in bytes (also supports <code>(first, last)</code>).</td><td>No allocation or ownership transfer takes place.</td></tr>
      <tr><td><code>reg</code></td><td>Region view / window</td><td><code>oregion_view</code> / <code>ioregion_view</code> (writable), <code>iregion_view</code> (read-only), or <code>mnp::tx::atomic_record(reg)</code>.</td><td>Wrapping with <code>mnp::tx::atomic_record(reg)</code> rejects partial writes before touching <code>reg</code> if the formatted output would overflow.</td></tr>
      <tr><td><code>pos</code> / <code>off, anchor</code></td><td>Region coordinate</td><td>Plain non-negative integer, <code>mnp::beg(n &ge; 0)</code>, <code>mnp::end(n &le; 0)</code>, or <code>fast_io::fpos</code>/<code>(off, seek_beg|seek_end)</code>.</td><td>Never accepts <code>cur</code> or positive <code>end(+n)</code>; see Section 3 for full rules.</td></tr>
      <tr><td><code>args...</code> / <code>targets...</code></td><td>Printable / scannable items</td><td>Values formatted by <code>rprint</code>/<code>rprintln</code>, or mutable targets parsed by <code>rscan</code>.</td><td><code>rprintln</code> includes <code>'\n'</code> inside the same bounded bounds check.</td></tr>
      <tr><td><code>count</code>, <code>fill_byte</code></td><td>Byte count &amp; pattern</td><td>Number of bytes to fill with <code>fill_byte</code> (e.g., <code>std::byte{'*'}</code>).</td><td>Fails safely if <code>start + count &gt; reg.size()</code>.</td></tr>
      <tr><td><code>len</code> (on <code>subregion</code>)</td><td><code>std::size_t</code></td><td>Length of the sub-slice within the parent region.</td><td>Returns a narrowed non-owning view sharing the underlying bytes.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Absolute end byte offset within the region (<code>std::size_t</code>); <code>subregion</code> returns a bounded child view of the parent region.</div>
  <div class="throws"><strong>Throws:</strong> Throws <code>fast_io::error</code> on out-of-bounds access, overflow, or invalid runtime coordinates (details below).</div>
</div>
</div>

<h2 id="anchors">3. Region Coordinate &amp; Anchor Rules</h2>
<p>Because a region has a strict finite size <code>[0, size)</code> and <strong>no sequential cursor</strong>, region coordinates obey stricter rules than <a href="#/tut-positioned">Positioned (P)</a> file coordinates:</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Coordinate Form</th><th>Compile-Time Check</th><th>Runtime Check &amp; Error</th></tr></thead>
  <tbody>
    <tr><td><code>n</code> (plain integer <code>&ge; 0</code>)</td><td>Negative constant rejected at compile time</td><td>Runtime negative integer throws <code>fast_io::error</code> comparing equal to <code>parse_code::invalid</code> (<code>"Invalid argument"</code>).</td></tr>
    <tr><td><code>mnp::beg(n)</code> / <code>(off, seek_beg)</code></td><td>Negative constant on <code>mnp::beg</code> rejected at compile time</td><td>Resolved offset must stay inside <code>[0, size]</code>; negative offset throws <code>parse_code::invalid</code>.</td></tr>
    <tr><td><code>mnp::end(n)</code> / <code>(off, seek_end)</code></td><td>Positive constant <code>mnp::end(+n)</code> rejected at compile time</td><td><code>n &le; 0</code> addresses <code>size + n</code> (e.g., <code>mnp::end(-4)</code>). Runtime positive <code>mnp::end(+n)</code> throws <code>fast_io::error</code> (<code>"Invalid argument"</code>), which does <em>not</em> compare equal to <code>parse_code::invalid</code>.</td></tr>
    <tr><td><code>mnp::cur(...)</code> / <code>seek_cur</code> / <code>seekdir::cur</code></td><td><strong>Rejected at compile time</strong> (regions have no cursor)</td><td>Passing a runtime <code>fast_io::seekdir::cur</code> throws <code>fast_io::error</code> comparing equal to <code>parse_code::invalid</code> (<code>"Invalid argument"</code>).</td></tr>
    <tr><td><code>fast_io::fpos(off, anchor)</code></td><td>Static <code>cur</code> or static <code>end(+n)</code> rejected at compile time</td><td>Follows the chosen <code>seek_beg</code> or <code>seek_end</code> rule cleanly.</td></tr>
  </tbody>
</table>
</div>

<div class="callout tip">
  <p class="callout-title">Protecting buffers with <code>mnp::tx::atomic_record</code></p>
  <p>By default, a bounded write that runs out of space stops at the region boundary. Wrap your target region in <code>mnp::tx::atomic_record(reg)</code> when writing all-or-nothing headers or log records: if the serialized bytes would exceed the remaining capacity, <code>rprint</code> throws before overwriting a single byte.</p>
</div>

<h2 id="file-windows">4. Fixed Byte Windows Over Files (<code>establish_file_region</code>, <code>iregion</code>, <code>oregion</code>)</h2>
<p>You can project the same region operations onto a bounded byte range <code>[base, base + len)</code> inside a <code>fast_io::native_file</code> without loading the entire file into RAM:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto freg = fast_io::operations::establish_file_region(nf, base, len);
auto ireg = fast_io::operations::iregion(nf, base, len);
auto oreg = fast_io::operations::oregion(nf, base, len);
auto ior  = fast_io::operations::ioregion(nf, base, len);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>nf</code></td><td>Positioned file</td><td>Open file handle such as <code>fast_io::native_file</code>.</td><td>Underlying file is pre-sized to at least <code>base + len</code> by <code>establish_file_region</code>.</td></tr>
      <tr><td><code>base</code></td><td>Starting file offset</td><td>Non-negative byte offset where the region window begins in the file.</td><td>Coordinates inside the returned region view start at <code>0</code> relative to <code>base</code>.</td></tr>
      <tr><td><code>len</code></td><td>Window byte capacity</td><td>Fixed byte length <code>len</code> of the exposed file slice.</td><td>All <code>rprint</code>, <code>rscan</code>, <code>rfill</code>, and <code>rread_all_bytes</code> calls stay clamped inside <code>[base, base + len)</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> A bounded file-backed region object usable anywhere <code>iregion_view</code> / <code>oregion_view</code> / <code>ioregion_view</code> is accepted.</div>
  <div class="throws"><strong>Throws:</strong> Throws <code>fast_io::error</code> on negative <code>base</code>, OS file resize failure, or out-of-window access.</div>
</div>
</div>

<h2 id="visual-anim">5. Interactive Bounded Region Animation</h2>
<p>See how <code>io::rprint</code> combined with <code>mnp::tx::atomic_record</code> targets <code>mnp::end(-4)</code> inside a 16-byte fixed region:</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"rprint","value":"TAIL","offset":-4,"anchor":"end","bufSize":16,"atomicRecord":true}'></div>

<h2 id="compiled-example">6. Complete Compiled Example</h2>
<p>Compiled and executed with <code>g++ -std=c++26 -O2 -I include -pthread</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_memory_demo.cc">
#include <algorithm>
#include <cstddef>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace ops = fast_io::operations;

int main()
{
	// 1. Stream cursor views in RAM: obuffer_view & ibuffer_view
	char ram_out[32]{};
	fast_io::obuffer_view obv(ram_out, ram_out + sizeof(ram_out));
	io::print(obv, "id=", 7, " tag=mem");
	std::string_view written(obv.data(), obv.size());
	fast_io::ibuffer_view ibv(written.data(), written.data() + written.size());
	std::string tok1, tok2;
	io::scan(ibv, tok1, tok2);
	io::println("buffer_view: ", tok1, " | ", tok2);

	// 2. Bounded regions + subregion anchors + atomic_record guard
	char backing[16];
	std::fill(std::begin(backing), std::end(backing), '.');
	fast_io::ioregion_view reg16(backing, sizeof(backing));
	auto e1 = io::rprint(reg16, mnp::end(-4), "TAIL");
	auto e2 = io::rprint(reg16, -8, fast_io::seek_end, "MID");
	auto e3 = io::rprint(reg16, fast_io::fpos(0, fast_io::seek_beg), "HDR");
	io::println("rprint ends: ", e1, ",", e2, ",", e3, " buf=", std::string_view(backing, 16));

	bool atomic_blocked{};
	try
	{
		(void)io::rprintln(mnp::tx::atomic_record(reg16), mnp::end(-3), "TOOLONG");
	}
	catch (fast_io::error const &)
	{
		atomic_blocked = true;
	}
	io::println("atomic_blocked=", atomic_blocked, " untouched=", std::string_view(backing, 16));

	auto tail_slice = reg16.subregion(mnp::end(-4), 4u);
	auto mid_slice1 = reg16.subregion(8u, fast_io::seek_beg, 3u);
	auto mid_slice2 = reg16.subregion(-13, 2u, fast_io::seek_end);
	ops::rfill(mid_slice2, 0u, 2u, std::byte{'*'});
	io::println("slices: tail=", std::string_view(tail_slice.data(), tail_slice.size()),
		" mid=", std::string_view(mid_slice1.data(), mid_slice1.size()),
		" full=", std::string_view(backing, 16));

	// 3. rscan with anchored offsets
	char const nums[] = "10 20 30 40 ";
	fast_io::iregion_view ireg(nums, 12u);
	int x{}, y{};
	auto s1 = io::rscan(ireg, -12, fast_io::seek_end, x);
	auto s2 = io::rscan(ireg, mnp::beg(6), y);
	io::println("rscan: x=", x, " (off=", s1, "), y=", y, " (off=", s2, ")");

	// 4. Region error rules at runtime
	try
	{
		int runtime_neg = -2;
		(void)io::rprint(reg16, runtime_neg, "X");
	}
	catch (fast_io::error const &e)
	{
		io::println("R neg_off: ", e, " is_invalid=", (e == fast_io::parse_code::invalid));
	}
	try
	{
		fast_io::seekdir runtime_cur = fast_io::seekdir::cur;
		(void)io::rprint(reg16, 0, runtime_cur, "X");
	}
	catch (fast_io::error const &e)
	{
		io::println("R seek_cur: ", e, " is_invalid=", (e == fast_io::parse_code::invalid));
	}
	try
	{
		int runtime_pos = 1;
		(void)io::rprint(reg16, mnp::end(runtime_pos), "X");
	}
	catch (fast_io::error const &e)
	{
		io::println("R end(+n): ", e, " is_invalid=", (e == fast_io::parse_code::invalid));
	}

	// 5. File-backed bounded windows: establish_file_region, oregion, iregion
	fast_io::native_file f(fast_io::io_temp);
	auto freg = ops::establish_file_region(f, 0u, 16u);
	ops::rfill(freg, 0u, 16u, std::byte{'.'});
	io::rprint(freg, mnp::beg(0), "WIN_HEAD");
	auto oreg = ops::oregion(f, 12u, 4u);
	io::rprint(oreg, 0u, "TAIL");
	char verify[16]{};
	ops::rread_all_bytes(ops::iregion(f, 0u, 16u), 0u, verify, 16u);
	io::println("file_region: ", std::string_view(verify, 16));
}
</script>
<script type="text/x-code" data-lang="text" data-title="Observed output (stdout)">
buffer_view: id=7 | tag=mem
rprint ends: 16,11,3 buf=HDR.....MID.TAIL
atomic_blocked=1 untouched=HDR.....MID.TAIL
slices: tail=TAIL mid=MID full=HDR**...MID.TAIL
rscan: x=10 (off=2), y=30 (off=8)
R neg_off: Invalid argument is_invalid=1
R seek_cur: Invalid argument is_invalid=1
R end(+n): Invalid argument is_invalid=0
file_region: WIN_HEAD....TAIL
</script>

<div class="callout note">
  <p class="callout-title">Want to know how it works?</p>
  <p>Next up in the User Guide: <a href="#/tut-copy">Fast Copying (transmit)</a> to move bytes straight between streams, files, and regions. Want the internals of bounded region arithmetic, file-backed windows, and transactional commit guards? See <a href="#/region">R · Bounded Region Semantics (rprint / rscan)</a>.</p>
</div>
`
});
