FIO.page('en', 'cpo-network', {
  title: 'CPO Network & Pointer Convergence',
  lead: 'How fast_io wires 959 concepts and 524 ADL customization points (CPOs) into a single dependency network, and how pointer-converging templates ("往指针靠拢的模板") collapse deep wrappers down to raw char* / std::byte* pointers and a single OS syscall.',
  badges: [
    { kind: 'info', text: '1504 Nodes · 2313 Edges' },
    { kind: 'ok', text: 'Pointer Convergence' }
  ],
  html: String.raw`
<div class="callout note"><strong>Just want to write files and use buffers cleanly?</strong> Check the User Guide first (<a href="#/quickstart">Quick Start</a>, <a href="#/tut-output">Basic Output</a>, <a href="#/buffers">Buffers &amp; Views</a>). This page documents the internal CPO network and pointer convergence for library developers.</div>

<p><strong>The problem:</strong> When wrappers like <code>obuf_file</code>, observer views, and six OS file layers sit behind one API, how does <code>fast_io</code> avoid virtual dispatch? A normal application call stays two lines:</p>
<script type="text/x-code" data-lang="cpp">
fast_io::obuf_file out("x.log");
fast_io::io::println(out, "n=", 42);
</script>
<p>Along the ADL customization graph, the compiler decays <code>obuf_file</code> into a lightweight observer and collapses the hot path straight down to raw <code>[curr, end)</code> buffer pointer writes or a single OS syscall.</p>

<h2 id="cpo-graph">1. The Concept &amp; CPO Network Architecture</h2>
<p>In <code>fast_io</code>, high-level operations (<code>print</code>, <code>scan</code>, <code>transmit</code>, <code>to</code>) do not dispatch through virtual vtables or trait-class specializations alone. Instead, every capability is expressed as a C++20 <code>concept</code> whose <code>requires</code> clause probes free functions found via Argument-Dependent Lookup (ADL) — Customization Point Objects (CPOs). Scanning the repository headers with <a class="src" data-src="documents/web/tools/gen-concepts.mjs" data-line="1">gen-concepts.mjs</a> extracts <strong>1504 nodes</strong> (959 concepts from 961 definitions: 570 public, 389 internal <code>details</code>; 524 CPOs; 17 domain/layer hubs; 4 core operations) linked by <strong>2313 typed edges</strong>.</p>

<h3 id="cpo-kinds">1.1 CPO Kinds (<code>ck</code>) and Network Edge Types</h3>
<p>Every CPO node carries a classification <code>ck</code> and definition-site count <code>nd</code> extracted from the headers:</p>
<div class="table-wrap">
<table>
  <thead><tr><th>CPO Kind (<code>ck</code>)</th><th>Naming &amp; Lookup Rule</th><th>Role in Concept Graph</th><th>Examples</th></tr></thead>
  <tbody>
    <tr>
      <td><code>define</code></td>
      <td><code>*_define</code> suffix, unqualified ADL</td>
      <td>Primary user/device extension hooks invoked inside concept <code>requires</code> expressions</td>
      <td><code>output_stream_ref_define</code>, <code>print_reserve_define</code>, <code>write_some_bytes_overflow_define</code></td>
    </tr>
    <tr>
      <td><code>adl</code></td>
      <td>Unqualified non-<code>_define</code> ADL function</td>
      <td>Buffer pointer accessors, size queries, and trait markers</td>
      <td><code>obuffer_begin</code>, <code>obuffer_curr</code>, <code>obuffer_end</code>, <code>obuffer_set_curr</code>, <code>print_reserve_size</code></td>
    </tr>
    <tr>
      <td><code>function</code></td>
      <td>Qualified helper / bridge call</td>
      <td>Normalized operation bridges in <code>fast_io::operations</code></td>
      <td><code>output_stream_ref</code>, <code>io_scan_alias</code></td>
    </tr>
  </tbody>
</table>
</div>
<p>The 2313 edges decompose into five directed relations: <code>refines</code> (390 top-level concept conjuncts), <code>uses</code> (853 embedded concept references), <code>requires_cpo</code> (679 concept-to-CPO demands), <code>op_domain</code> (47 hub-to-op and op-to-concept bindings), and <code>layer</code> (344 layer-hub root links). See also <a href="#/concept-tree">The Concept Tree</a> and <a href="#/custom-types">Making Objects Satisfy Concepts</a>.</p>

<h2 id="pointer-convergence">2. Pointer Convergence ("往指针靠拢的模板")</h2>
<p>The central performance invariant of <code>fast_io</code> is <strong>pointer convergence</strong>: no matter how high-level an endpoint or formatted value is, generic dispatch strips away wrapper types in two compile-time stages until the hot loop manipulates nothing but plain raw pointers (<code>char_type*</code> or <code>::std::byte const*</code>):</p>
<ol class="steps">
  <li><strong>Boundary projection (<code>output_stream_ref</code>):</strong> At the public entry <a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="26789">print_freestanding.h:26789</a>, <code>basic_output_operation_guard</code> invokes <a class="src" data-src="include/fast_io_core_impl/operations/refs/base.h" data-line="432">operations::output_stream_ref</a> once. An owning file or buffered wrapper decays via <code>output_stream_ref_define</code> / <code>io_stream_ref_define</code> into a non-owning observer or <code>basic_io_buffer_ref</code> (<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/io_buffer_ref.h" data-line="112">io_buffer_ref.h:112</a>).</li>
  <li><strong>Pointer-triple put area (<code>has_obuffer_basic_operations</code>):</strong> Inside <a class="src" data-src="include/fast_io_core_impl/operations/refs/output_stream.h" data-line="47">operations/refs/output_stream.h:47</a>, buffered streams expose four inline CPOs returning raw pointers: <code>obuffer_begin</code>, <code>obuffer_curr</code>, <code>obuffer_end</code>, and <code>obuffer_set_curr</code>.</li>
  <li><strong>Direct range write &amp; cold overflow:</strong> When remaining space <code>end - curr</code> fits the reserve bound, <code>print_reserve_define</code> formats straight into <code>curr</code> and updates the pointer via <code>obuffer_set_curr</code> with zero system calls (<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="4543">print_freestanding.h:4543</a>). Only on overflow does execution enter <a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/output.h" data-line="222">write_all_overflow_define</a> and <a class="src" data-src="include/fast_io_core_impl/operations/writeimpl/basis.h" data-line="513">write_all_bytes_cold_impl</a>.</li>
  <li><strong>Bottom byte-pointer syscall leaf:</strong> Typed character ranges reinterpret to <code>::std::byte const* [first, last)</code> and terminate in <code>write_some_bytes_overflow_define</code>, issuing a single OS syscall (<a class="src" data-src="include/fast_io_hosted/platforms/posix/common.h" data-line="31">posix/common.h:31</a>).</li>
</ol>

<script type="text/x-code" data-lang="cpp" data-title="Pointer-Converging Put-Area Fast Path vs Cold Overflow">
// 1. Hot path (include/fast_io_core_impl/operations/printimpl/print_freestanding.h:4543-4582)
char_type *bcurr{obuffer_curr(outstm)};
char_type *bend{obuffer_end(outstm)};
bool fits{size <= print_obuffer_remaining_size<char_type, output>(bcurr, bend)};
if (fits) [[likely]]
{
    bcurr = print_reserve_define(io_reserve_type<char_type, value_type>, bcurr, t);
    obuffer_set_curr(outstm, bcurr); // zero syscalls; register-only pointer update
}

// 2. Cold overflow path (include/fast_io_core_impl/operations/writeimpl/basis.h:526-547)
while ((first = write_some_bytes_overflow_define(outsm, first, last)) != last) { ... }
</script>

<h3 id="six-file-layers">2.1 The Six File Device Layers &amp; <code>static_cast</code> to <code>io_observer</code></h3>
<p>Every hosted file handle in <code>fast_io</code> fits into a strict six-layer hierarchy from highest abstraction down to raw host descriptor: <code>filebuf_file</code> &rarr; <code>c_file</code> &rarr; <code>posix_file</code> &rarr; <code>win32_file</code> &rarr; <code>nt_file</code> &rarr; <code>wine_file</code> (see <a href="#/device-layers">The Six File Layers</a>). Ownership moves upward, while every layer exposes explicit <code>static_cast</code> conversion operators downward to lower <code>*_io_observer</code> types (<a class="src" data-src="include/fast_io_legacy_impl/filebuf/streambuf_io_observer.h" data-line="39">streambuf_io_observer.h:39</a>, <a class="src" data-src="include/fast_io_legacy_impl/c/impl.h" data-line="633">c/impl.h:633</a>, <a class="src" data-src="include/fast_io_hosted/platforms/posix.h" data-line="501">posix.h:501</a>, <a class="src" data-src="include/fast_io_hosted/platforms/win32.h" data-line="590">win32.h:590</a>, <a class="src" data-src="include/fast_io_hosted/platforms/nt.h" data-line="678">nt.h:678</a>, <a class="src" data-src="include/fast_io_hosted/platforms/wine/wine.h" data-line="15">wine.h:15</a>).</p>

<h3 id="fast-vs-overflow">2.2 Interactive Pointer Convergence Trace</h3>
<p>Step through all five real scenarios below — switch between <code>obuf_file</code>, unbuffered <code>native_file</code>, zero-syscall <code>oregion_view</code>, <code>c_file</code> (<code>FILE*</code> pointer hack in <a class="src" data-src="include/fast_io_legacy_impl/c/glibc.h" data-line="33">glibc.h:33</a>), and <code>io::to&lt;std::string&gt;</code>, and adjust payload size vs. free buffer space to trigger fast-path vs. overflow-path convergence:</p>
<div class="fio-widget" data-widget="decay-flow" data-config='{"scenario":"obuf","bufferFree":16}'></div>

<h2 id="full-explorer">3. Interactive Full Concept-CPO Network Explorer</h2>
<p>Every single node (1504) and edge (2313) is rendered live on Canvas2D using a deterministic Barnes-Hut quadtree force layout. Filter by layer, node kind (<code>hub &gt; op &gt; concept &gt; cpo</code>), visibility (dimmed internal <code>details</code> nodes vs public API), or edge type; click any node to highlight its k-hop neighborhood and inspect its C++ template parameters, <code>requires</code> body, header source link, and clickable neighbors.</p>
<div class="fio-widget" data-widget="concept-network" data-config='{"height":580}'></div>

<h2 id="print-neighborhood">4. Focused 2-Hop Neighborhood of <code>op:print</code></h2>
<p>Below is the same complete network pre-focused on the <code>op:print</code> morphism with <code>hops: 2</code>. Notice how <code>op:print</code> connects the value-domain concepts (<code>printable</code>, <code>reserve_printable</code>, <code>dynamic_reserve_printable</code>, <code>precise_reserve_printable</code>, <code>scatter_printable</code>, <code>context_printable</code>) to SRP output devices (<code>stream_output_device</code>, <code>positioned_output_device</code>, <code>region_output_device</code>) and their underlying CPOs:</p>
<div class="fio-widget" data-widget="concept-network" data-config='{"focus":"print","hops":2,"height":440}'></div>

<h2 id="cpo-reference">5. Complete CPO &amp; <code>*_define</code> Reference</h2>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T>
    requires(::fast_io::operations::defines::has_output_or_io_stream_ref_define<T>)
inline constexpr decltype(auto) output_stream_ref(T &&t);
// ADL hook discovered on T:
// output_stream_ref_define(T &&t)  or  io_stream_ref_define(T &&t)
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::operations</code>. Source: <a class="src" data-src="include/fast_io_core_impl/operations/refs/base.h" data-line="432">base.h:432</a>. Normalizes an arbitrary user output handle once at the public entry boundary.</p>
  <table class="params">
    <thead><tr><th>Parameter / Hook</th><th>Type / Concept</th><th>Meaning &amp; Contract</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td>t</td><td><code>T&amp;&amp;</code> (<code>has_output_or_io_stream_ref_define</code>)</td><td>User stream owner, wrapper, or observer to project into a normalized output observer.</td><td>Must define <code>output_char_type</code> on the returned type.</td></tr>
      <tr><td>output_stream_ref_define</td><td>ADL CPO (<code>ck=define</code>)</td><td>Returns either a mutable non-cv lvalue observer (borrowed) or a prvalue observer (materialized once).</td><td>Must satisfy <code>storable_output_stream_ref_result</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Normalized observer lvalue reference (when borrowed) or materialized prvalue proxy object.</div>
  <div class="throws"><strong>Throws:</strong> Conditional <code>noexcept(output_stream_ref_nothrow&lt;T&gt;)</code>; propagates only if the underlying ADL hook or proxy move throws.</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
char_type *obuffer_begin(T out) noexcept;
char_type *obuffer_curr(T out) noexcept;
char_type *obuffer_end(T out) noexcept;
void obuffer_set_curr(T out, char_type *ptr) noexcept;
</script>
<div class="api-body">
  <p>Concept: <code>fast_io::operations::decay::defines::has_obuffer_basic_operations</code> (<a class="src" data-src="include/fast_io_core_impl/operations/refs/output_stream.h" data-line="47">output_stream.h:47</a>). Implemented by <code>basic_io_buffer_ref</code> (<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/output.h" data-line="274">output.h:274</a>), <code>c_io_observer_unlocked</code> (<a class="src" data-src="include/fast_io_legacy_impl/c/glibc.h" data-line="33">glibc.h:33</a>), and <code>io_strlike_reference_wrapper</code> (<a class="src" data-src="include/fast_io_core_impl/operations/strlike_reference_wrapper.h" data-line="186">strlike_reference_wrapper.h:186</a>).</p>
  <table class="params">
    <thead><tr><th>Parameter / CPO</th><th>Type</th><th>Meaning &amp; Invariant</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>out</td><td>Normalized observer <code>T</code></td><td>Observer exposing a contiguous put area <code>[begin, end)</code> with active cursor <code>curr</code>.</td><td>Must satisfy <code>begin &lt;= curr &lt;= end</code>.</td></tr>
      <tr><td>ptr</td><td><code>output_char_type*</code></td><td>New cursor position passed to <code>obuffer_set_curr(out, ptr)</code> after writing bytes directly to memory.</td><td>Only pointer assignment; never performs I/O.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>begin/curr/end</code> return exact <code>output_char_type*</code> pointers; <code>obuffer_set_curr</code> returns <code>void</code>.</div>
  <div class="throws"><strong>Throws:</strong> <code>noexcept</code> on all built-in buffered and string-backed adapters.</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
void write_all_overflow_define(T out, char_type const *first, char_type const *last);
std::byte const *write_some_bytes_overflow_define(T out, std::byte const *first, std::byte const *last);
</script>
<div class="api-body">
  <p>Source: <a class="src" data-src="include/fast_io_core_impl/operations/refs/output_stream.h" data-line="103">output_stream.h:103-110</a>, <a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/output.h" data-line="222">io_buffer/output.h:222</a>, and <a class="src" data-src="include/fast_io_hosted/platforms/posix/common.h" data-line="98">posix/common.h:98</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type</th><th>Meaning &amp; Valid Range</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>out</td><td>Normalized observer <code>T</code></td><td>Buffered stream handle (for <code>write_all_overflow_define</code>) or OS descriptor observer (for <code>write_some_bytes_overflow_define</code>).</td><td>Invoked only when fast-path put area overflows or stream is unbuffered.</td></tr>
      <tr><td>first, last</td><td><code>char_type const*</code> / <code>std::byte const*</code></td><td>Half-open contiguous range <code>[first, last)</code> to flush/emit after draining any pending put area.</td><td>If <code>first == last</code>, zero bytes are emitted.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>write_all_overflow_define</code> returns <code>void</code>; <code>write_some_bytes_overflow_define</code> returns <code>std::byte const*</code> pointing just past written bytes.</div>
  <div class="throws"><strong>Throws:</strong> Throws platform error (e.g., <code>fast_io::posix_error</code> / <code>win32_error</code>) on OS write failure.</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type>
constexpr std::size_t print_reserve_size(io_reserve_type_t<char_type, T>) noexcept;

template <std::integral char_type>
constexpr char_type *print_reserve_define(io_reserve_type_t<char_type, T>, char_type *iter, T val);
</script>
<div class="api-body">
  <p>Concept: <code>fast_io::reserve_printable&lt;char_type, T&gt;</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="510">operation.h:510</a>).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type</th><th>Meaning &amp; Contract</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td>io_reserve_type&lt;C,T&gt;</td><td><code>io_reserve_type_t&lt;char_type, T&gt;</code></td><td>ADL tag selecting character type <code>char_type</code> and formatted value type <code>T</code>.</td><td><code>print_reserve_size</code> must be constant expression <code>&gt; 0</code> and <code>&lt; PTRDIFF_MAX</code>.</td></tr>
      <tr><td>iter</td><td><code>char_type*</code></td><td>Destination pointer with at least <code>print_reserve_size</code> writable code units.</td><td>May point straight inside an <code>obuffer</code> or <code>oregion_view</code>.</td></tr>
      <tr><td>val</td><td><code>T</code></td><td>Value to format directly into <code>[iter, iter + size)</code>.</td><td>Returns end pointer without null terminator.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>print_reserve_size</code> returns static <code>std::size_t</code> upper bound; <code>print_reserve_define</code> returns updated <code>char_type*</code> end pointer.</div>
  <div class="throws"><strong>Throws:</strong> <code>noexcept</code> for integral/pointer/custom reserve formatters; exceptions allowed if type-specific formatter requires them.</div>
</div>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
constexpr std::size_t region_size_define(basic_oregion_view<Val> v) noexcept;
constexpr Val *region_output_data_define(basic_oregion_view<Val> v) noexcept;
</script>
<div class="api-body">
  <p>Concept: <code>fast_io::io::contiguous_output_region</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="476">region_io.h:476</a>, <a class="src" data-src="include/fast_io_core_impl/region_view.h" data-line="456">region_view.h:456</a>).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type</th><th>Meaning &amp; Invariant</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td>v</td><td><code>basic_oregion_view&lt;Val&gt;</code></td><td>Non-owning bounded memory window <code>[begin_ptr, end_ptr)</code>.</td><td>Zero buffering, zero heap allocations, zero OS syscalls.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>region_size_define</code> returns byte capacity (<code>std::size_t</code>); <code>region_output_data_define</code> returns writable base pointer <code>Val*</code>.</div>
  <div class="throws"><strong>Throws:</strong> Both CPOs are strictly <code>noexcept</code>; out-of-bounds <code>io::rprint</code> throws region overflow before writing.</div>
</div>
</div>

<h2 id="verified-cpp">6. Compiled &amp; Verified C++26 Custom CPO Example</h2>
<p>The standalone program below defines a custom <code>reserve_printable</code> point type (<code>demo::cpo_point</code>) and a custom buffered device (<code>demo::tiny_put_sink</code>) implementing <code>output_stream_ref_define</code>, <code>obuffer_begin/curr/end/set_curr</code>, <code>obuffer_overflow</code>, and <code>write_all_overflow_define</code>, then tests fast-path emission, overflow dispatch, zero-syscall <code>oregion_view</code> printing, and <code>io::to&lt;std::string&gt;</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="cpo_pointer_convergence_demo.cc">
#include <array>
#include <cstddef>
#include <string>
#include <string_view>
#include <fast_io.h>

namespace demo
{

struct cpo_point { int x{}; int y{}; };

template <::std::integral char_type>
inline constexpr ::std::size_t print_reserve_size(
    ::fast_io::io_reserve_type_t<char_type, cpo_point>) noexcept
{
    constexpr ::std::size_t int_bound{
        ::fast_io::print_reserve_size(::fast_io::io_reserve_type<char_type, int>)};
    return 3u + 2u * int_bound;
}

template <::std::integral char_type>
inline constexpr char_type *print_reserve_define(
    ::fast_io::io_reserve_type_t<char_type, cpo_point>,
    char_type *iter, cpo_point pt) noexcept
{
    *iter++ = static_cast<char_type>('(');
    iter = ::fast_io::print_reserve_define(::fast_io::io_reserve_type<char_type, int>, iter, pt.x);
    *iter++ = static_cast<char_type>(',');
    iter = ::fast_io::print_reserve_define(::fast_io::io_reserve_type<char_type, int>, iter, pt.y);
    *iter++ = static_cast<char_type>(')');
    return iter;
}

struct tiny_put_sink
{
    ::std::array<char, 8> buf{};
    char *curr{buf.data()};
    ::std::string committed;
    ::std::size_t overflow_flushes{};
};

struct tiny_put_sink_ref
{
    using output_char_type = char;
    tiny_put_sink *sink{};
};

inline constexpr tiny_put_sink_ref output_stream_ref_define(tiny_put_sink &s) noexcept { return {&s}; }
inline constexpr tiny_put_sink_ref output_stream_ref_define(tiny_put_sink_ref r) noexcept { return r; }
inline constexpr char *obuffer_begin(tiny_put_sink_ref r) noexcept { return r.sink->buf.data(); }
inline constexpr char *obuffer_curr(tiny_put_sink_ref r) noexcept { return r.sink->curr; }
inline constexpr char *obuffer_end(tiny_put_sink_ref r) noexcept { return r.sink->buf.data() + r.sink->buf.size(); }
inline constexpr void obuffer_set_curr(tiny_put_sink_ref r, char *p) noexcept { r.sink->curr = p; }

inline void write_all_overflow_define(tiny_put_sink_ref r, char const *first, char const *last)
{
    auto *s = r.sink;
    if (s->curr != s->buf.data())
    {
        s->committed.append(s->buf.data(), static_cast<::std::size_t>(s->curr - s->buf.data()));
        s->curr = s->buf.data();
    }
    if (first != last) s->committed.append(first, static_cast<::std::size_t>(last - first));
    ++s->overflow_flushes;
}

inline void obuffer_overflow(tiny_put_sink_ref r, char ch) { write_all_overflow_define(r, &ch, &ch + 1); }

inline void output_stream_buffer_flush_define(tiny_put_sink_ref r)
{
    auto *s = r.sink;
    if (s->curr != s->buf.data())
    {
        s->committed.append(s->buf.data(), static_cast<::std::size_t>(s->curr - s->buf.data()));
        s->curr = s->buf.data();
    }
}

} // namespace demo

static_assert(::fast_io::reserve_printable<char, demo::cpo_point>);
static_assert(::fast_io::io::buffered_stream_output_device<demo::tiny_put_sink>);

int main()
{
    demo::tiny_put_sink sink;
    ::fast_io::io::print(sink, demo::cpo_point{3, 4}); // Fast path into 8-byte put area
    auto const buffered_after_fast{static_cast<::std::size_t>(sink.curr - sink.buf.data())};
    auto const flushes_after_fast{sink.overflow_flushes};

    ::fast_io::io::print(sink, demo::cpo_point{100, 200}); // Triggers write_all_overflow_define
    ::fast_io::operations::output_stream_buffer_flush(sink);

    char reg_buf[24]{};
    ::fast_io::oregion_view reg{reg_buf};
    auto const reg_end{::fast_io::io::rprint(reg, 0u, "R:", demo::cpo_point{7, 9})};
    auto const str_val{::fast_io::io::to<::std::string>("TO:", demo::cpo_point{1, 2})};

    ::fast_io::io::println(
        "fast_buffered=", buffered_after_fast,
        " fast_flushes=", flushes_after_fast,
        " total_flushes=", sink.overflow_flushes,
        " sink=\"", sink.committed, "\"",
        " region_end=", reg_end,
        " region=\"", ::std::string_view(reg_buf, reg_end), "\"",
        " to=\"", str_val, "\"");
}
</script>
<script type="text/x-code" data-lang="text" data-title="Verified stdout (g++ -std=c++26 -O2 -I include -pthread)">
fast_buffered=5 fast_flushes=0 total_flushes=1 sink="(3,4)(100,200)" region_end=7 region="R:(7,9)" to="TO:(1,2)"
</script>
`
});
