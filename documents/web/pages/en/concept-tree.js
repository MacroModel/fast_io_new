FIO.page('en', 'concept-tree', {
  title: 'The Concept Tree',
  lead: 'Interactive explorer and formal breakdown of fast_io concepts across the Value (V) and Device (D = S, P, R) domains, refinement hierarchies, and live C++26 compiler satisfaction checks.',
  badges: [
    { kind: 'info', text: 'C++20 Concept Lattice' },
    { kind: 'ok', text: '36×36 Verified Probe Matrix' }
  ],
  html: String.raw`
<div class="callout note"><strong>Just looking to call <code>io::print</code> or <code>io::scan</code> in your app?</strong> You do not need this concept lattice first. Start with the User Guide (<a href="#/quickstart">Quick Start</a>, <a href="#/tut-output">Basic Output</a>, <a href="#/tut-files">Files</a>); this reference is for library maintainers and extension authors.</div>

<p><strong>Why does the exact same call <code>fast_io::io::println(dev, 42)</code> compile to completely different zero-overhead machine code depending on <code>dev</code>?</strong> Look at two everyday calls:</p>
<script type="text/x-code" data-lang="cpp">
fast_io::obuf_file buffered("a.txt");
fast_io::native_file raw("b.txt");
fast_io::io::println(buffered, 42); // Direct put-area write: 0 syscalls
fast_io::io::println(raw, 42);      // Unbuffered handle: format on stack, 1 write syscall
</script>
<p>Instead of virtual inheritance or RTTI, <code>fast_io</code> classifies both value arguments and endpoints statically via C++20 concepts (such as <code>buffered_stream_output_device</code> and <code>reserve_printable</code>), instantiating only the fastest branch.</p>

<h2 id="architecture-spec">1. Architecture of <code>fast_io_concept.h</code> (§1–§9)</h2>
<p>Unlike monolithic stream inheritance hierarchies (<code>std::ios_base</code> &rarr; <code>std::basic_istream</code>), <code>fast_io</code> models I/O through two orthogonal concept domains specified in <a class="src" data-src="include/fast_io_concept.h" data-line="1">fast_io_concept.h</a> (§1–§9): Value representation concepts (<code>V</code>) and Device access concepts (<code>D</code>), wired together by customization point objects (CPOs) without a single virtual function table.</p>

<h3 id="v-vs-d">1.1 Value Domain (<code>V</code>) vs. Device Domain (<code>D</code>)</h3>
<ul>
  <li><strong>Value Domain (<code>V</code>)</strong>: Governs how scalars, strings, manipulators, and custom user types serialize (<code>reserve_printable</code>, <code>dynamic_reserve_printable</code>, <code>precise_reserve_printable</code>, <code>scatter_printable</code>, <code>context_printable</code>, <code>printable</code>), parse (<code>contiguous_scannable</code>, <code>context_scannable</code>, <code>terminal_scannable</code>), or act as string targets (<code>strlike</code>).</li>
  <li><strong>Device Domain (<code>D</code>)</strong>: Classifies endpoints by ownership/observer handles (<code>stream_output_device</code>, <code>positioned_output_device</code>, <code>region_output_device</code>), buffer exposure (<code>buffered_stream_output_device</code>, <code>has_obuffer_basic_operations</code>), locking (<code>has_output_or_io_stream_mutex_ref_define</code>), and orthogonal execution extensions (<code>async</code>, <code>parallel</code>, <code>tx</code>).</li>
</ul>

<h3 id="spr-families">1.2 Access Semantics: Stream (<code>S</code>), Positioned (<code>P</code>), and Region (<code>R</code>)</h3>
<p>As defined in <a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="160">region_io.h:160–720</a>, device concepts partition cleanly into three distinct access models:</p>
<table>
  <thead><tr><th>Hub</th><th>Access Model</th><th>Cursor Model</th><th>Representative Concepts</th><th>Sample Verified Types</th></tr></thead>
  <tbody>
    <tr><td><code>hub:S</code></td><td>Stream (<code>S</code>)</td><td>Stateful sequential stream / put-area <code>[curr, end)</code></td><td><code>io::stream_input_device</code>, <code>io::stream_output_device</code>, <code>io::buffered_stream_output_device</code></td><td><code>native_file</code>, <code>obuf_file</code>, <code>c_file_unlocked</code>, <code>obuffer_view</code></td></tr>
    <tr><td><code>hub:P</code></td><td>Positioned (<code>P</code>)</td><td>Explicit file offset per call (<code>pread</code>/<code>pwrite</code>)</td><td><code>io::positioned_input_device</code>, <code>io::positioned_output_device</code>, <code>io::vectored_positioned_output_device</code></td><td><code>native_file</code>, <code>posix_file</code>, <code>c_file</code>, <code>c_file_unlocked</code></td></tr>
    <tr><td><code>hub:R</code></td><td>Region (<code>R</code>)</td><td>Stateless bounded span; caller supplies element offset</td><td><code>io::region_size_measurable</code>, <code>io::contiguous_output_region</code>, <code>io::sliceable_output_region</code></td><td><code>oregion_view</code>, <code>iregion_view</code>, <code>ioregion_view</code></td></tr>
  </tbody>
</table>

<h2 id="value-concepts">2. Value Serialization &amp; Parsing Predicates</h2>
<p>Value concepts in <a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="511">operation.h</a> encode an algebraic cost model: the print dispatcher always picks the strongest capability with the tightest buffer guarantee before falling back to indirect callbacks. Note that types like <code>double</code> and string literals <code>"hello"</code> satisfy <code>alias_printable</code> first and acquire <code>reserve_printable</code> after <code>io_print_alias</code> decay.</p>

<h3 id="api-reserve-printable"><code>reserve_printable</code> &amp; <code>dynamic_reserve_printable</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename char_type, typename T>
concept reserve_printable = std::integral<char_type> && requires(T t, char_type *ptr) {
    { print_reserve_size(io_reserve_type<char_type, std::remove_cvref_t<T>>) } -> std::same_as<std::size_t>;
    typename std::integral_constant<std::size_t, print_reserve_size(io_reserve_type<char_type, std::remove_cvref_t<T>>)>;
    { print_reserve_define(io_reserve_type<char_type, std::remove_cvref_t<T>>, ptr, t) } -> std::same_as<char_type *>;
};
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io</code>. Source: <a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="511">operation.h:511</a> (<code>reserve_printable</code>) and <a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="552">L552</a> (<code>dynamic_reserve_printable</code>).</p>
  <table class="params">
    <thead><tr><th>Parameter / CPO</th><th>Signature / Constraint</th><th>Contract</th><th>Verified Examples</th></tr></thead>
    <tbody>
      <tr><td>char_type</td><td><code>std::integral&lt;char_type&gt;</code></td><td>Target character code unit (<code>char</code>, <code>char8_t</code>, <code>wchar_t</code>, <code>char16_t</code>, <code>char32_t</code>).</td><td><code>char</code> in default streams.</td></tr>
      <tr><td>T</td><td>Unqualified value / manipulator</td><td>Must not overflow <code>PTRDIFF_MAX</code>; upper bound must be non-zero compile-time constant for <code>reserve_printable</code>, or value-dependent runtime bound for <code>dynamic_reserve_printable</code>.</td><td><code>int</code> (11B), <code>mnp::hex</code> (9B), <code>fast_io::string</code> (dynamic).</td></tr>
      <tr><td>print_reserve_define</td><td><code>(tag, char_type* iter, T) -&gt; char_type*</code></td><td>Writes formatted characters starting at <code>iter</code> without writing past the reserved bound and returns end pointer.</td><td>Enables direct writes into <code>obuf_file</code> put-area.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Concept Result:</strong> Compile-time Boolean <code>true</code> when constant-expression bound proof (via <code>integral_constant</code>) and end-pointer return contract hold.</div>
  <div class="throws"><strong>Diagnostics / Failure Mode:</strong> Non-constexpr <code>print_reserve_size</code> or zero bound cleanly evaluates to <code>false</code> (SFINAE-friendly) rather than causing a hard instantiation error.</div>
</div>
</div>

<h3 id="api-scatter-printable"><code>scatter_printable</code> &amp; <code>precise_reserve_printable</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename char_type, typename T>
concept scatter_printable = scatter_printable_for<char_type, T &&>;

template <typename char_type, typename T>
concept precise_reserve_printable =
    std::integral<char_type> && (reserve_printable<char_type, T> || dynamic_reserve_printable<char_type, T>) &&
    requires(T t, char_type *ptr, std::size_t n) {
        { print_reserve_precise_size(io_reserve_type<char_type, std::remove_cvref_t<T>>, t) } -> std::same_as<std::size_t>;
        print_reserve_precise_define(io_reserve_type<char_type, std::remove_cvref_t<T>>, ptr, n, t);
    };
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io</code>. Source: <a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="2278">operation.h:2278</a> (<code>scatter_printable</code>) and <a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="1597">L1597</a> (<code>precise_reserve_printable</code>).</p>
  <table class="params">
    <thead><tr><th>Concept</th><th>Primary CPO</th><th>Lifetime / Buffer Guarantee</th><th>Related Refinement</th></tr></thead>
    <tbody>
      <tr><td><code>scatter_printable</code></td><td><code>print_scatter_define</code></td><td>Returns <code>basic_io_scatter_t&lt;char_type&gt;{base, len}</code> pointing to existing immutable/borrowed storage (zero intermediate copy).</td><td><code>borrowed_scatter_source</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="2292">L2292</a>) proves descriptor stability across mixed plans.</td></tr>
      <tr><td><code>precise_reserve_printable</code></td><td><code>print_reserve_precise_size</code></td><td>Reports exact formatted element count ahead of time so <code>concat</code> / <code>to&lt;std::string&gt;</code> allocates once with zero wasted capacity.</td><td><code>static_precise_reserve_printable</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="1738">L1738</a>) makes exact length constexpr.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Concept Result:</strong> Unlocks zero-copy <code>writev</code> scatter coalescing and exact single-pass <code>concat</code> allocation.</div>
  <div class="throws"><strong>Contract Caveat:</strong> <code>scatter_printable</code> shapes without <code>borrowed_scatter_source</code> are emitted immediately and cannot be retained across sibling producers.</div>
</div>
</div>

<h2 id="device-concepts">3. Device Access Predicates &amp; Refinement Graph</h2>
<p>Look carefully at how handles differ from decayed observers in the live satisfaction matrix above:</p>
<ul>
  <li><strong>Buffer operations</strong>: <code>fast_io::obuf_file</code> satisfies <code>io::stream_output_device</code> and <code>io::positioned_output_device</code>, while its decayed observer <code>obuf_file_ref</code> (obtained from <code>operations::output_stream_ref(obuf)</code>) and <code>c_file_unlocked</code> satisfy <code>has_obuffer_basic_operations</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="3143">operation.h:3143</a> context).</li>
  <li><strong>Mutex protection</strong>: <code>fast_io::c_file</code> wraps stdio locking and satisfies <code>has_output_or_io_stream_mutex_ref_define</code>, allowing multi-argument <code>io::print</code> calls to lock <code>FLOCKFILE</code> once per record instead of once per argument.</li>
  <li><strong>Contiguous regions</strong>: <code>oregion_view</code> satisfies <code>region_size_measurable</code>, <code>region_output_device</code>, <code>contiguous_output_region</code>, and <code>sliceable_output_region</code>, while rejecting <code>contiguous_input_region</code> at compile time.</li>
</ul>

<h3 id="api-device-predicates"><code>io::stream_output_device</code>, <code>io::positioned_output_device</code> &amp; <code>io::contiguous_output_region</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
namespace fast_io::io {
  template <typename T> concept stream_output_device = ...;
  template <typename T> concept positioned_output_device = ...;
  template <typename R> concept contiguous_output_region = region_size_measurable<R> && ...;
}
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::io</code>. Source: <a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="250">region_io.h</a>.</p>
  <table class="params">
    <thead><tr><th>Concept</th><th>Template Parameter</th><th>Required Operations</th><th>Non-Satisfying Contrast</th></tr></thead>
    <tbody>
      <tr><td><code>stream_output_device</code></td><td><code>T</code></td><td>Sequential byte/char output observer via <code>output_stream_ref</code> + write CPOs.</td><td><code>ibuf_file</code>, <code>oregion_view</code> evaluate <code>false</code>.</td></tr>
      <tr><td><code>positioned_output_device</code></td><td><code>T</code></td><td>Stateless random-access <code>pwrite_some_bytes</code> / <code>pwrite_all_bytes</code> at byte offset.</td><td><code>obuffer_view</code> evaluates <code>false</code> (stream buffer only).</td></tr>
      <tr><td><code>contiguous_output_region</code></td><td><code>R</code></td><td>Refines <code>region_size_measurable&lt;R&gt;</code>; exposes writable contiguous slice pointer + size.</td><td><code>iregion_view</code> evaluates <code>false</code> (read-only span).</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Concept Result:</strong> Constrains <code>io::print</code> (<code>S</code>), <code>io::pprint</code> (<code>P</code>), and <code>io::rprint</code> (<code>R</code>) cleanly at overload selection time.</div>
  <div class="throws"><strong>Constraint Behavior:</strong> Mismatched device categories fail concept subsumption immediately with clear domain-specific errors.</div>
</div>
</div>

<h2 id="interactive">4. Interactive Concept Tree &amp; Satisfaction Matrix</h2>
<p>Now that you see how the Value (<code>V</code>) and Device (<code>D = S, P, R</code>) domains split, explore all 955 concepts extracted from <a class="src" data-src="include/fast_io_concept.h" data-line="1">fast_io_concept.h</a>, <a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="1">operation.h</a>, and <a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="160">region_io.h</a> below, switch root hubs (<code>hub:V</code>, <code>hub:S</code>, <code>hub:P</code>, <code>hub:R</code>, <code>layer:tx</code>, <code>layer:async</code>), and inspect the real <code>g++ -std=c++26</code> 36&times;36 matrix in the right-hand tab:</p>

<div class="fio-widget" data-widget="concept-tree" data-config='{"root":"hub:S","expandDepth":2,"publicOnly":true}'></div>

<h2 id="compiled-asserts">5. Verified C++26 <code>static_assert</code> Matrix Check</h2>
<p>The program below checks representative concepts from every hub (<code>V</code>, <code>S</code>, <code>P</code>, <code>R</code>) at compile time using C++26 with <code>g++ -std=c++26 -O2 -I include -pthread</code>:</p>

<script type="text/x-code" data-lang="cpp">
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_dsal/string.h>

// V-domain (Value print/scan/string concepts)
static_assert(fast_io::reserve_printable<char, int>);
static_assert(fast_io::dynamic_reserve_printable<char, fast_io::string>);
static_assert(fast_io::precise_reserve_printable<char, decltype(fast_io::mnp::hex(0u))>);
static_assert(fast_io::scatter_printable<char, fast_io::basic_io_scatter_t<char>>);
static_assert(fast_io::borrowed_scatter_source<char, std::string_view>);
static_assert(fast_io::strlike<char, std::string>);

// S-domain (Stream & Buffered Stream devices)
static_assert(fast_io::io::stream_output_device<fast_io::native_file>);
static_assert(fast_io::io::stream_output_device<fast_io::obuf_file>);
static_assert(fast_io::io::buffered_stream_output_device<fast_io::c_file_unlocked>);
static_assert(!fast_io::io::buffered_stream_output_device<fast_io::native_file>);

// P-domain (Positioned devices)
static_assert(fast_io::io::positioned_output_device<fast_io::native_file>);
static_assert(fast_io::io::positioned_io_device<fast_io::posix_file>);
static_assert(!fast_io::io::positioned_output_device<fast_io::obuffer_view>);

// R-domain (Region views)
static_assert(fast_io::io::region_size_measurable<fast_io::oregion_view>);
static_assert(fast_io::io::contiguous_output_region<fast_io::oregion_view>);
static_assert(fast_io::io::region_io_device<fast_io::ioregion_view>);
static_assert(!fast_io::io::contiguous_input_region<fast_io::oregion_view>);

int main() {
  fast_io::io::println(
      "static_assert ok: reserve(int)=", fast_io::reserve_printable<char, int>,
      " buffered(c_unlocked)=", fast_io::io::buffered_stream_output_device<fast_io::c_file_unlocked>,
      " region(oregion)=", fast_io::io::contiguous_output_region<fast_io::oregion_view>);
  return 0;
}
</script>

<script type="text/x-code" data-lang="text">
static_assert ok: reserve(int)=1 buffered(c_unlocked)=1 region(oregion)=1
</script>

<p>Next: trace how these predicates select code paths in <a href="#/print-dispatch">How the Optimal print Is Chosen</a> or read the <a href="#/stream">Stream</a>, <a href="#/positioned">Positioned</a>, and <a href="#/region">Region</a> guides.</p>
`
});
