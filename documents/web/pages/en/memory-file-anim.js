FIO.page('en', 'memory-file-anim', {
  title: 'Memory, File & Buffer Animation',
  lead: 'Step byte-by-byte inside fast_io RAM put/get areas (obuffer_begin / obuffer_curr / obuffer_end and ibuffer_*) alongside target file and region memory to observe syscall flush thresholds, positioned cursor invariance, atomic region traps, and exact scan consumption.',
  badges: [
    { kind: 'info', text: 'RAM Pointers × File Bytes' },
    { kind: 'ok', text: 'Interactive Byte-Level Lab' }
  ],
  html: String.raw`
<h2 id="buffer-pointers">1. Internal Buffer Pointer Progression (<code>begin</code> / <code>curr</code> / <code>end</code>)</h2>
<p>In <code>fast_io</code>, buffered stream wrappers such as <code>obuf_file</code>, <code>ibuf_file</code>, and <code>iobuf_file</code> (<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/io_buffer.h" data-line="25">io_buffer.h</a>) store three contiguous pointers in <code>basic_io_buffer_pointers&lt;Char&gt;</code> (<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/mode.h" data-line="65">mode.h</a>):</p>
<ul>
  <li><strong>Lazy null initialization</strong>: upon construction, <code>buffer_begin == buffer_curr == buffer_end == nullptr</code> (<code>cap = 0</code>). No heap allocation occurs if the stream is never written to or read from.</li>
  <li><strong>Output put area (<code>obuffer_begin</code> / <code>obuffer_curr</code> / <code>obuffer_end</code>)</strong>: exposed on <code>basic_io_buffer_ref</code> (<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/output.h" data-line="274">output.h</a>) and <code>obuffer_view</code> (<a class="src" data-src="include/fast_io_core_impl/buffer_view.h" data-line="269">buffer_view.h</a>). Formatting writes directly to <code>*curr++</code> in RAM while <code>end - curr</code> has room, keeping syscall count at <code>0</code> until flush.</li>
  <li><strong>Flush threshold mechanics</strong>: when an operand exceeds remaining space <code>obuffer_end - obuffer_curr</code> (or <code>curr == end</code>), <code>write_all_overflow_define</code> / <code>obuffer_minimum_size_flush_prepare_impl</code> flushes resident bytes <code>[begin, curr)</code> via <code>write</code> / <code>writev</code> (<code>scatter_write_all_bytes_decay_dispatch</code>), advances the kernel file cursor <span class="math">σ</span>, and resets <code>curr = begin</code>.</li>
  <li><strong>Unbuffered contrast (<code>print-unbuffered</code>)</strong>: raw handles like <code>native_file</code> satisfy <code>writable</code> without <code>has_obuffer_basic_operations</code>. <code>print_freestanding</code> formats into a small stack reserve array via <code>print_reserve_define</code> and immediately issues a <code>write</code> syscall with zero retained heap buffer.</li>
</ul>

<h2 id="anim-buffered">2. Lab 1: Buffered Stream Put-Area &amp; Flush Thresholds</h2>
<p>Watch each formatted byte advance <code>obuffer_curr - obuffer_begin</code> inside an 8-byte RAM buffer before flushing to disk and advancing <span class="math">σ</span>. Try dragging the <strong>Buffer Size</strong> slider or switching to <code>print (unbuffered)</code> to compare syscall frequency:</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"print-buffered","value":"FAST_IO=12345","bufSize":8}'></div>

<h2 id="anim-positioned">3. Lab 2: Positioned Cursor Invariance &amp; Anchors (<code>pprint</code>)</h2>
<p>Unlike sequential stream writes, <a href="#/positioned">Positioned (P)</a> calls (<code>io::pprint</code>, <code>io::pscan</code>) pass either an explicit byte coordinate <code>Pos</code> (integer, <code>mnp::beg</code>, <code>mnp::cur</code>, <code>mnp::end</code>) or <code>(off, sdir)</code> and route through <code>emit_pprint_static_stack_fast_path</code> (<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="2691">region/impl.h</a>) down to <code>pwrite</code>. Watch the underlying stream seek cursor <span class="math">σ = 4</span> remain strictly invariant while bytes at the resolved anchor (for example <code>beg + 10</code>, <code>cur + 2</code>, or <code>end - 6</code>) update, or enter an out-of-range offset such as <code>beg - 1</code> to trigger pre-syscall rejection:</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"pprint","value":"PATCH","offset":10,"anchor":"beg","bufSize":16}'></div>

<h2 id="anim-region-scan">4. Labs 3 &amp; 4: Region Boundary Traps (<code>rprint</code>) &amp; Input Scanning (<code>scan</code>)</h2>
<p>A <a href="#/region">Region (R)</a> endpoint (<code>oregion_view</code>, <a class="src" data-src="include/fast_io_core_impl/region_view.h" data-line="358">region_view.h</a>) carries <strong>no</strong> <code>curr_ptr</code> and enforces finite bounds <code>[0, region_size)</code> with <code>mnp::beg</code> / <code>mnp::end</code> (<code>cur</code> is rejected at compile time). Toggle <code>mnp::tx::atomic_record</code> off vs. on in the lab below when <code>resolved_offset + len &gt; region_size</code> (or try <code>end</code> with a positive offset) to compare clamped partial mutation in <code>bounded_region_output_sink</code> (<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="1111">impl.h</a>) against the zero-dirty-byte guarantee of <code>rprint_tx_endpoint_impl</code> (<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="1683">transactional/impl.h</a>):</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"rprint","value":"DATA=98765","offset":8,"anchor":"beg","bufSize":16,"atomicRecord":true}'></div>

<p>On the input side, <code>io::scan</code> skips leading C whitespace, parses digits character-by-character inside <code>[ibuffer_begin, ibuffer_curr, ibuffer_end)</code> (<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/input.h" data-line="228">input.h</a>), and stops <strong>before</strong> the trailing delimiter. Switch <strong>Scan Model</strong> to <code>P &middot; pscan</code> (and test <code>beg</code>/<code>cur</code>/<code>end</code>) or <code>R &middot; rscan</code> to verify how <code>positioned_scan_stream::exact_cursor_offset()</code> (<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="983">region/impl.h</a>) returns only consumed bytes rather than the prefetched read-ahead window:</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"scan","value":"  429 next","bufSize":16,"offset":0,"anchor":"beg"}'></div>

<h2 id="api-reference">5. Buffer Accessor APIs &amp; Widget Config Reference</h2>

<h3 id="api-buffer-cpos">5.1 Output &amp; Input Buffer Cursor CPOs (<code>obuffer_*</code>, <code>ibuffer_*</code>, <code>output_stream_buffer_flush</code>)</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Discovered via ADL on the observer returned by fast_io::operations::output_stream_ref / input_stream_ref
Char       *obuffer_begin(Ref out) noexcept;
Char       *obuffer_curr(Ref out) noexcept;
Char       *obuffer_end(Ref out) noexcept;
void        obuffer_set_curr(Ref out, Char *ptr) noexcept;

Char const *ibuffer_begin(Ref in) noexcept;
Char const *ibuffer_curr(Ref in) noexcept;
Char const *ibuffer_end(Ref in) noexcept;
void        ibuffer_set_curr(Ref in, Char const *ptr) noexcept;

// Explicit flush in fast_io::operations (include/fast_io_core_impl/operations/seek.h L982)
template <typename T>
inline constexpr void fast_io::operations::output_stream_buffer_flush(T &&t);
</script>
<div class="api-body">
  <p>Headers: <a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/output.h" data-line="274">io_buffer/output.h</a>, <a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/input.h" data-line="228">io_buffer/input.h</a>, <a class="src" data-src="include/fast_io_core_impl/operations/seek.h" data-line="982">seek.h</a>. Used by <code>print_freestanding</code>, <code>scan_explicit</code>, and user diagnostics inspecting <code>curr - begin</code>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td>out / in</td><td>Normalized stream observer (<code>basic_io_buffer_ref</code>, <code>basic_*buffer_view_ref</code>)</td><td>Obtain via <code>fast_io::operations::output_stream_ref(dev)</code> or <code>input_stream_ref(dev)</code>.</td><td>Before the first write/read on <code>basic_io_buffer</code>, all three pointers are <code>nullptr</code>.</td></tr>
      <tr><td>ptr</td><td><code>Char*</code> / <code>Char const*</code></td><td>New cursor position satisfying <code>begin &le; ptr &le; end</code>.</td><td><code>obuffer_set_curr</code> / <code>ibuffer_set_curr</code> commit consumed/produced progress in O(1).</td></tr>
      <tr><td>t (flush)</td><td><code>output_device</code></td><td>Buffered stream whose pending <code>[obuffer_begin, obuffer_curr)</code> bytes should be written to the OS handle.</td><td>No-op if <code>buffer_begin == buffer_curr</code>; resets <code>curr = begin</code> on completion.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Pointer queries return <code>Char*</code> / <code>Char const*</code> (<code>noexcept</code>); setters and <code>output_stream_buffer_flush</code> return <code>void</code>.</div>
  <div class="throws"><strong>Throws:</strong> Cursor getters/setters are <code>noexcept</code>; <code>output_stream_buffer_flush</code> throws <code>fast_io::error</code> if the underlying OS write fails.</div>
</div>
</div>

<h3 id="api-memory-anim-config">5.2 <code>memory-anim</code> <code>data-config</code> &amp; <code>FIO_MEMORY_ANIM_PURE</code> Reference</h3>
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
  <p>Widget: <code>memory-anim</code> (<a class="src" data-src="documents/web/assets/js/widgets/memory-anim.js" data-line="1">memory-anim.js</a>). Pure simulation helpers are exported on <code>window.FIO_MEMORY_ANIM_PURE.buildMemoryAnimSteps(config)</code>.</p>
  <table class="params">
    <thead><tr><th>Key</th><th>Valid Values</th><th>Description</th><th>Default</th></tr></thead>
    <tbody>
      <tr><td>mode</td><td><code>"print-buffered"</code> | <code>"print-unbuffered"</code> | <code>"pprint"</code> | <code>"rprint"</code> | <code>"scan"</code></td><td>Selects the buffer, positioned, region, or scan animation pipeline.</td><td><code>"print-buffered"</code></td></tr>
      <tr><td>value</td><td>String</td><td>Payload to format/write (or input text to parse in <code>scan</code> mode).</td><td>Mode-specific</td></tr>
      <tr><td>bufSize</td><td>Integer <code>4..32</code></td><td>RAM buffer capacity, stack cap, <code>region_size</code>, or scan window size.</td><td><code>8</code> or <code>16</code></td></tr>
      <tr><td>offset / anchor</td><td>Signed integer + <code>"beg"</code> | <code>"cur"</code> | <code>"end"</code></td><td>Explicit byte offset and base anchor for <code>pprint</code>, <code>rprint</code>, and <code>pscan</code>/<code>rscan</code> (<code>cur</code> disabled on Region).</td><td><code>0</code> / <code>"beg"</code></td></tr>
      <tr><td>atomicRecord</td><td>Boolean</td><td>Enables <code>mnp::tx::atomic_record</code> zero-dirty-byte rollback in <code>rprint</code>.</td><td><code>true</code></td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns (Pure Model):</strong> <code>{ steps, summary: { ok, error, flushes, syscalls, sigmaInitial, sigmaFinal, endOffset, dirtyBytes, consumed, parsedValue, finalCurrDelta } }</code>.</div>
  <div class="throws"><strong>Simulated Traps:</strong> Negative <code>pprint</code>/<code>pscan</code> offsets report <code>neg_offset</code>; bounded <code>rprint</code> overflows report <code>overflow</code>; invalid/EOF scans report <code>invalid</code> / <code>end_of_file</code>.</div>
</div>
</div>

<h2 id="verified-cpp26">6. Compiled &amp; Verified C++26 Program (Real Pointer Deltas &amp; File Offsets)</h2>
<p>The program below was compiled and executed with <code>g++ 15.2 -std=c++26 -O2 -I include -pthread</code>. It instantiates a real 8-byte <code>basic_io_buffer</code> to print exact <code>obuffer_curr - obuffer_begin</code> pointer deltas alongside kernel file offsets (<code>io_stream_seek_bytes</code>), positioned cursor invariance, atomic vs. unwrapped region overflow, and input buffer cursor consumption:</p>
<script type="text/x-code" data-lang="cpp" data-title="Verified buffer pointers, pprint invariance, rprint trap & scan consumption (C++26)">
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
<script type="text/x-code" data-lang="sh" data-title="Observed stdout (g++ 15.2 -std=c++26 -O2)">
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
