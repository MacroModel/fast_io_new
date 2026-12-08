FIO.page('en', 'stream', {
  title: 'S · Stream Semantics (print / scan / stream)',
  lead: 'Cursor-stateful sequential I/O: every read or write advances an implicit shared position σ, normalized once at the public boundary into buffered, contiguous, scatter, or mutex-guarded observers.',
  badges: [
    { kind: 'layer-stream', text: 'S · Stream' },
    { kind: 'info', text: 'Implicit Cursor σ' }
  ],
  html: String.raw`
<div class="callout note"><strong>Using fast_io in an app?</strong> See the User Guide: <a href="#/tut-output">Printing Output (io::print)</a> &middot; <a href="#/tut-files">Opening &amp; Managing Files</a></div>
<h2 id="cursor-state">1. Implicit Cursor State (σ) &amp; Non-Commutativity</h2>
<p>In the <strong>Stream (S)</strong> access model, callers never pass a byte offset. Instead, every endpoint carries an implicit sequential position state <span class="math">σ</span> — either explicit pointers in user memory (<code>begin_ptr</code> / <code>curr_ptr</code> / <code>end_ptr</code> in <a class="src" data-src="include/fast_io_core_impl/buffer_view.h" data-line="7">buffer_view.h</a>) or an OS-maintained file/pipe/socket cursor.</p>
<ul>
  <li><strong>State-transition law</strong>: every stream call transforms <span class="math">(device, σ) → (result, σ + Δ)</span>. Subsequent calls automatically continue at <span class="math">σ + Δ</span>.</li>
  <li><strong>Non-commutativity &amp; data races</strong>: because <span class="math">σ</span> is mutated by each operation, two unsynchronized threads writing to or reading from the same stream race on <span class="math">σ</span> and can interleave partial bytes. When multi-threaded access is needed without locking, switch to <a href="#/positioned">Positioned (P)</a> offsets or disjoint <a href="#/region">Region (R)</a> slices.</li>
  <li><strong>Mutex serialization</strong>: when a shared sequential stream must be accessed concurrently (such as a shared log), wrap it in <code>fast_io::basic_general_io_lockable_nonmovable</code> / <code>fast_io::basic_io_lockable</code> (e.g., <code>obuf_file_lockable</code>, <a class="src" data-src="include/fast_io_hosted/threads/mutex/impl.h" data-line="51">mutex/impl.h</a>). Every <code>io::print</code>, <code>io::scan</code>, and <code>io::transmit</code> acquires <code>stream_ref_decay_lock_guard</code> across the entire record.</li>
  <li><strong>Buffered syscall amortization</strong>: wrapping an OS handle in <code>fast_io::basic_io_buffer</code> (<code>ibuf_file</code>, <code>obuf_file</code>, <code>iobuf_file</code> in <a class="src" data-src="include/fast_io_device.h" data-line="62">fast_io_device.h</a>) satisfies <code>has_obuffer_basic_operations</code> / <code>has_ibuffer_basic_operations</code>, servicing small formatted fields directly in user memory between <code>curr_ptr</code> and <code>end_ptr</code> and flushing in bulk.</li>
</ul>

<h2 id="stream-concepts">2. Stream Concept Hierarchy &amp; Normalization</h2>
<p>Every stream operation invokes normalization <strong>exactly once</strong> at the public boundary via <code>operations::input_stream_ref</code>, <code>output_stream_ref</code>, or <code>io_stream_ref</code> (<a class="src" data-src="include/fast_io_core_impl/operations/refs/base.h" data-line="390">refs/base.h</a>), borrowing mutable lvalues or materializing proxy prvalues once before dispatching down the capability lattice:</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Concept</th><th>Header</th><th>Required Expressions / Meaning</th></tr></thead>
  <tbody>
    <tr><td><code>io::input_device</code> / <code>output_device</code> / <code>device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="35">operation.h</a></td><td>Supports <code>input_stream_ref_define(v)</code>, <code>output_stream_ref_define(v)</code>, or <code>io_stream_ref_define(v)</code> yielding a typed observer with <code>input_char_type</code> / <code>output_char_type</code>.</td></tr>
    <tr><td><code>io::stream_input_device</code> / <code>stream_output_device</code> / <code>stream_io_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="446">region_io.h</a></td><td>Strict S-domain device predicates verifying the normalized observer exposes ADL stream read/write or ibuffer/obuffer operations.</td></tr>
    <tr><td><code>io::buffered_stream_input_device</code> / <code>buffered_stream_output_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="570">region_io.h</a></td><td>Proves full ADL cursor + overflow/underflow hooks (<code>ibuffer_begin/curr/end/set_curr/underflow</code> or <code>obuffer_* + obuffer_overflow</code>, e.g., <code>ibuffer_view</code>, <code>obuffer_view</code>).</td></tr>
    <tr><td><code>borrowed_terminal_input</code> / <code>terminal_put_area</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="57">operation.h</a></td><td>Certifies an exact terminal memory span with no hidden refill or recoverable overflow (e.g., <code>basic_ibuffer_view_ref</code>, <code>basic_obuffer_view_ref</code>).</td></tr>
    <tr><td><code>has_ibuffer_basic_operations</code> / <code>has_obuffer_basic_operations</code></td><td><a class="src" data-src="include/fast_io_core_impl/operations/refs/input_stream.h" data-line="27">input_stream.h</a></td><td>CPO-level put/get area cursors consumed by <code>print_freestanding</code>, <code>scan_explicit</code>, and <code>basic_io_buffer</code> (<code>obuf_file</code>, <code>ibuf_file</code>).</td></tr>
    <tr><td><code>readable</code> / <code>writable</code> / scatter CPOs</td><td><a class="src" data-src="include/fast_io_core_impl/operations/refs/output_stream.h" data-line="240">output_stream.h</a></td><td>Covers typed &amp; byte primitives (<code>read_some_*</code>, <code>write_all_*</code>, <code>scatter_read_some_bytes_*</code>, <code>scatter_write_some_bytes_*</code>).</td></tr>
    <tr><td><code>has_complete_*_stream_mutex_protocol</code></td><td><a class="src" data-src="include/fast_io_core_impl/operations/refs/mutex.h" data-line="437">mutex.h</a></td><td>Acyclic proof that <code>*_stream_mutex_ref_define</code> pairs with <code>*_stream_unlocked_ref_define</code> preserving character type down to an unlocked terminal.</td></tr>
  </tbody>
</table>
</div>
<div class="callout note">
  <p class="callout-title">Note on <code>basic_io_buffer</code> vs. <code>buffered_stream_output_device</code></p>
  <p><code>basic_io_buffer_ref</code> (<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/output.h" data-line="266">io_buffer/output.h</a>) exposes <code>obuffer_begin</code>/<code>curr</code>/<code>end</code>/<code>set_curr</code> plus <code>obuffer_minimum_size_flush_prepare_define</code> and <code>write_all_overflow_define</code> rather than per-character <code>obuffer_overflow(o, ch)</code>. Hence <code>obuf_file</code> satisfies <code>stream_output_device</code> and <code>has_obuffer_basic_operations</code>, while <code>obuffer_view</code> satisfies both <code>stream_output_device</code> and <code>buffered_stream_output_device</code>.</p>
</div>

<h2 id="interactive-spr">3. Interactive S · P · R Explorer</h2>
<p>Switch operations, add <code>mnp::async</code> or <code>mnp::tx::*</code> wrappers, and inspect how cursor <span class="math">σ</span> advances across consecutive Stream calls:</p>
<div class="fio-widget" data-widget="spr-matrix" data-config='{"model":"stream","op":"println"}'></div>

<h2 id="api-reference">4. Complete Stream API &amp; Parameter Reference</h2>

<h3 id="api-print-scan">4.1 High-Level Stream Facades (<code>io::print</code>, <code>io::println</code>, <code>io::perr</code>, <code>io::perrln</code>, <code>io::scan</code>)</h3>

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
  <p>Namespace: <code>fast_io::io</code>. Source: <a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="81">io.h</a>. Formats and writes all arguments in sequence, advancing the output cursor <span class="math">σ</span>. <code>println</code> / <code>perrln</code> append a newline atomically inside the same record/lock.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>t</td><td><code>T&amp;&amp;</code> (<code>output_device</code> or printable payload)</td><td>Explicit output stream (e.g., <code>obuf_file&amp;</code>, <code>obuffer_view&amp;</code>, <code>obuf_file_lockable&amp;</code>). In hosted builds, if <code>t</code> is not a device, <code>print</code>/<code>println</code> default to <code>c_stdout()</code> and <code>perr</code>/<code>perrln</code> default to native stderr.</td><td>Checked under <code>basic_output_operation_guard</code>; finished only on success.</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code> (<code>printable</code>)</td><td>Zero or more printable values or manipulators (<code>mnp::hex</code>, <code>mnp::width</code>, etc.). Raw pointers/C-arrays without <code>mnp::os_c_str</code> are rejected at compile time.</td><td>Empty pack on <code>println</code> emits only <code>'\n'</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>void</code> synchronously; <code>fast_io::async::task&lt;void&gt;</code> when wrapped with <code>mnp::async</code> (<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2241">async/operations.h</a>).</div>
  <div class="throws"><strong>Throws:</strong> Underlying OS/device error (<code>fast_io::error</code> or <code>-fherbceptions</code> <code>std::error</code>) on write failure; buffer view overflow terminates if <code>terminal_put_area</code> capacity is exceeded.</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename input, typename... Args>
inline constexpr void scan(input &&in, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::io</code>. Source: <a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="792">io.h</a>. Parses fields sequentially from the current input cursor <span class="math">σ</span>, advancing <span class="math">σ</span> past consumed characters.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>in</td><td><code>input&amp;&amp;</code> (<code>input_device</code> or scannable target)</td><td>Input stream object (<code>ibuffer_view&amp;</code>, <code>ibuf_file&amp;</code>, <code>iobuf_file&amp;</code>, <code>basic_itranscoder</code>). In hosted builds, omitting a device scans from <code>c_stdin()</code>.</td><td>Cursor <span class="math">σ</span> advances solely by characters consumed by scanners.</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code> (scannable targets / manipulators)</td><td>Mutable target references (integers, floats, strings, <code>mnp::line_get</code>, <code>mnp::skip</code>, etc.).</td><td>Each field is parsed in left-to-right order.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>void</code> (not <code>bool</code>). With <code>mnp::async</code>, returns <code>fast_io::async::task&lt;void&gt;</code>.</div>
  <div class="throws"><strong>Throws:</strong> <code>fast_io::parse_code::end_of_file</code> if input exhausts before a required field, <code>parse_code::invalid</code> on syntax mismatch, or <code>parse_code::overflow</code> on numeric overflow (mapped to <code>std::parse_errc</code> under <code>-fherbceptions</code>).</div>
</div>
</div>

<h3 id="api-primitives">4.2 Primitive, Transfer &amp; Cursor-Control Operations</h3>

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
  <p>Namespace: <code>fast_io::operations</code>. Sources: <a class="src" data-src="include/fast_io_core_impl/operations/readimpl/ptrops.h" data-line="31">readimpl/ptrops.h</a>, <a class="src" data-src="include/fast_io_core_impl/operations/writeimpl/ptrops.h" data-line="31">writeimpl/ptrops.h</a>. Unformatted typed/byte/scatter sequential primitives (<code>*_bytes</code> and <code>scatter_*</code> variants share the same pattern).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>instm / outstm</td><td><code>input_device</code> / <code>output_device</code></td><td>Stream handle normalized once per call; mutex wrappers stay locked for the whole transfer.</td><td>Span wrappers <code>read_*_span</code> / <code>write_*_span</code> also exist.</td></tr>
      <tr><td>first, last</td><td><code>char_type*</code> / <code>char_type const*</code> (or <code>std::byte</code>)</td><td>Half-open memory range <code>[first, last)</code> to fill or emit sequentially from cursor <span class="math">σ</span>.</td><td>Empty range <code>first == last</code> returns immediately.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>*_some</code> returns the pointer past the last transferred element (<code>first</code> indicates EOF on read); <code>*_all</code> returns <code>void</code>.</div>
  <div class="throws"><strong>Throws:</strong> <code>read_all</code> throws on premature EOF or I/O error; <code>write_all</code> throws on device write failure.</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
// S -> S transfers in fast_io::io
template <typename I, typename O>
inline constexpr auto transmit(I &&in, O &&out);

template <stream_input_device InS, stream_output_device OutS>
inline fast_io::transmit_result transmit_some(InS &&in_s, OutS &&out_s, std::uint_least64_t bytes);

template <stream_input_device InS, stream_output_device OutS>
inline fast_io::transmit_result transmit_all(InS &&in_s, OutS &&out_s, std::uint_least64_t bytes);
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::io</code>. Sources: <a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2220">async/operations.h</a>, <a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="894">models.h</a>. Transfers raw bytes/elements from input stream to output stream without intermediate formatting; uses zero-copy OS syscalls (<code>sendfile</code>, <code>splice</code>, <code>copy_file_range</code>) when supported.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>in / in_s</td><td><code>stream_input_device</code></td><td>Source stream whose cursor <span class="math">σ_in</span> advances by transferred bytes.</td><td>Always <strong>input-first</strong> in <code>fast_io::io</code>.</td></tr>
      <tr><td>out / out_s</td><td><code>stream_output_device</code></td><td>Destination stream whose cursor <span class="math">σ_out</span> advances by transferred bytes.</td><td>Supports <code>mnp::async</code> &amp; <code>mnp::parallel</code> wrappers.</td></tr>
      <tr><td>bytes</td><td><code>std::uint_least64_t</code></td><td>Maximum bytes (<code>transmit_some</code>) or exact required bytes (<code>transmit_all</code>).</td><td><code>transmit</code> drains until logical EOF.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>fast_io::transmit_result{ .transmitted = count }</code> (or <code>task&lt;transmit_result&gt;</code> when async).</div>
  <div class="throws"><strong>Throws:</strong> <code>transmit_all</code> throws if source reaches EOF before <code>bytes</code> are transferred; I/O failures propagate as <code>fast_io::error</code>.</div>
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
  <p>Namespace: <code>fast_io::operations</code>. Source: <a class="src" data-src="include/fast_io_core_impl/operations/seek.h" data-line="850">seek.h</a>. Flushes buffered output to the underlying OS stream or explicitly repositions the stream cursor <span class="math">σ</span>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>t</td><td><code>output_stream_buffer_flush_dispatchable</code> / <code>io_stream_seek_bytes_dispatchable</code></td><td>Buffered stream (e.g., <code>obuf_file</code>, <code>iobuf_file</code>, lockable wrapper) for flush; OS file/observer for byte seek.</td><td>Flush before seeking raw <code>bf.handle</code> when switching from buffered write to read.</td></tr>
      <tr><td>off</td><td><code>fast_io::intfpos_t</code></td><td>Signed byte offset relative to <code>skd</code>.</td><td><code>0</code> with <code>seekdir::cur</code> queries current <span class="math">σ</span>.</td></tr>
      <tr><td>skd</td><td><code>fast_io::seekdir</code></td><td>Origin: <code>seekdir::beg</code>, <code>seekdir::cur</code>, or <code>seekdir::end</code>.</td><td><code>io_stream_rewind_bytes(t)</code> seeks to <code>0, seekdir::beg</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>void</code> for flush/rewind; new absolute byte position <code>intfpos_t</code> for <code>io_stream_seek_bytes</code>.</div>
  <div class="throws"><strong>Throws:</strong> <code>fast_io::error</code> if the underlying flush or <code>lseek</code> / <code>SetFilePointerEx</code> syscall fails (e.g., non-seekable pipe).</div>
</div>
</div>

<h3 id="api-wrappers">4.3 Memory Views, Buffered Streams, Decorators &amp; Mutex Wrappers</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral ch_type> struct basic_ibuffer_view;
template <std::integral ch_type> struct basic_obuffer_view;
template <typename handletype, typename iobuffertraits> class basic_io_buffer;
template <typename handletype, typename iobuffertraits, typename decoratorstp> class basic_io_deco_filter;
template <typename T, typename Mutex> struct basic_general_io_lockable_nonmovable; // alias: basic_io_lockable<T>
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io</code>. Sources: <a class="src" data-src="include/fast_io_core_impl/buffer_view.h" data-line="7">buffer_view.h</a>, <a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/io_buffer.h" data-line="25">io_buffer.h</a>, <a class="src" data-src="include/fast_io_freestanding_impl/io_deco_filter/io_deco_filter.h" data-line="7">io_deco_filter.h</a>, <a class="src" data-src="include/fast_io_core_impl/io_lockable.h" data-line="11">io_lockable.h</a>.</p>
  <table class="params">
    <thead><tr><th>Type / Parameter</th><th>Type / Concept</th><th>Role &amp; Lifetime Contract</th><th>Common Aliases</th></tr></thead>
    <tbody>
      <tr><td><code>basic_ibuffer_view</code> / <code>basic_obuffer_view</code></td><td><code>{begin_ptr, curr_ptr, end_ptr}</code></td><td>Non-owning cursor over caller memory; zero allocation, zero syscalls. <code>obuffer_view::size()</code> reports written elements <code>curr_ptr - begin_ptr</code>.</td><td><code>ibuffer_view</code>, <code>obuffer_view</code>, <code>u8obuffer_view</code>, <code>padded_ibuffer_view</code>.</td></tr>
      <tr><td><code>basic_io_buffer</code></td><td>Owning <code>handle</code> + heap buffers</td><td>Adds user-space input/output buffer (default 128 KiB) around a lower device, coalescing small writes/scans into large syscalls and flushing on destruction.</td><td><code>ibuf_file</code>, <code>obuf_file</code>, <code>iobuf_file</code>, <code>iobuf_pipe</code>.</td></tr>
      <tr><td><code>basic_io_deco_filter</code></td><td>Buffer + <code>decorators</code></td><td>Applies stream decorators (e.g., EOL conversion, codecvt) inline during buffer refill/flush.</td><td>Constructed directly or via <code>make_itranscoder</code> / <code>make_otranscoder</code>.</td></tr>
      <tr><td><code>basic_io_lockable&lt;T&gt;</code></td><td><code>T handle</code> + <code>native_mutex_movable mutex</code></td><td>Non-movable synchronized stream wrapper; exposes <code>io_stream_mutex_ref_define</code> &amp; <code>io_stream_unlocked_ref_define</code> so whole operations execute atomically.</td><td><code>obuf_file_lockable</code>, <code>ibuf_file_lockable</code>, <code>iobuf_file_lockable</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Value/RAII handles satisfying <code>input_device</code> / <code>output_device</code>.</div>
  <div class="throws"><strong>Throws:</strong> Buffer allocation or underlying handle construction/flush errors throw <code>fast_io::error</code>.</div>
</div>
</div>

<h2 id="verified-example">5. Compiled &amp; Verified C++26 Example</h2>
<p>The program below was compiled and executed with <code>g++ -std=c++26 -O2 -I include -pthread</code>, verifying cursor progression on memory views, <code>io::scan</code> EOF exception behavior, buffered S&rarr;S <code>transmit</code>, and thread-safe record serialization on <code>obuf_file_lockable</code>:</p>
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
    /* 1. Cursor-stateful obuffer_view & ibuffer_view */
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

    /* 2. Buffered stream (iobuf_file) + S->S transmit */
    fast_io::iobuf_file bf{fast_io::io_temp};
    io::print(bf, "alpha ");
    io::println(bf, 42);
    ops::output_stream_buffer_flush(bf);
    ops::io_stream_rewind_bytes(bf.handle);

    char out_mem[32]{};
    fast_io::obuffer_view tx_out{out_mem, out_mem + sizeof(out_mem)};
    auto const tx_res{io::transmit(bf, tx_out)};

    /* 3. Mutex-wrapped lockable stream for concurrent writers */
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
<script type="text/x-code" data-lang="text" data-title="Observed Output (g++ 15.2.0 -std=c++26 -O2)">
sigma_1=6 sigma_2=12 text=id=101 ok=1
scan_v1=101 cur1=3 scan_v2=202 cur2=7 eof_thrown=1
transmit_bytes=9 payload=alpha 42
lockable_bytes=22 first_prefix=worker:
</script>
`
});
