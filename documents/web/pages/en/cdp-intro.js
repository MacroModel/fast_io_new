FIO.page('en', 'cdp-intro', {
  title: 'What is Concept-Driven Instantiation Programming (CDP)?',
  lead: 'How fast_io models I/O over two orthogonal concept domains (Value V and Device D), resolves optimal ADL customization points at compile time, and converges straight to raw buffer pointers and direct syscalls.',
  badges: [
    { kind: 'accent', text: 'CDP != COP/OOP' },
    { kind: 'info', text: 'Two Domains: V × D' },
    { kind: 'ok', text: 'Zero Virtual Dispatch' }
  ],
  html: String.raw`
<div class="callout note"><strong>New to fast_io? Just want to print files or strings?</strong> Start with the <a href="#/quickstart">Quick Start</a>, <a href="#/tut-output">Basic Output</a>, and <a href="#/tut-files">Files Tutorial</a>. You do not need CDP internals or concept theory to use <code>fast_io</code> productively — this Developer Docs page explains how the library itself is architected under the hood.</div>

<p><strong>Why is a single header able to print any value to files, buffers, memory slices, or strings at near-memcpy speed?</strong> Consider an ordinary two-line program that prints to a buffered file and a random-offset file:</p>
<script type="text/x-code" data-lang="cpp">
fast_io::obuf_file log("run.log");
fast_io::native_file data("data.bin", fast_io::open_mode::out);
fast_io::io::println(log, "id=", 42, " hex=", fast_io::mnp::hex(0xffu)); // Stream (S)
fast_io::io::pprint(data, 128, "hdr=", 1);                               // Positioned (P)
</script>
<p>At compile time, <code>fast_io</code> checks two lightweight concept questions via ADL — <em>what</em> can the values do (reserve fixed bytes vs. expose a zero-copy slice), and <em>what</em> can the destination expose (raw <code>[curr, end)</code> buffer pointers vs. OS syscalls) — and instantiates only that single optimal branch with zero virtual calls.</p>

<h2 id="cdp-vs-cop">1. Why CDP (and Not COP or Virtual Streams)</h2>
<p>Traditional I/O libraries organize around inheritance hierarchies (<code>std::basic_streambuf</code>, <code>std::ios_base</code>) or object-centric interface wrappers (COP), paying vtable indirection, virtual calls per item, and mutable global locale/format flags on every call. By contrast, <code>fast_io</code> is built on <strong>Concept-Driven Instantiation Programming (CDP)</strong> (<a class="src" data-src="include/fast_io_concept.h" data-line="1">fast_io_concept.h</a>):</p>
<ul>
  <li><strong>Concept predicate &rarr; CPO resolution &rarr; Optimal instantiation</strong>: C++20/26 concepts classify each operand and endpoint purely from valid ADL customization expressions (<code>print_reserve_define</code>, <code>write_all_overflow_define</code>, <code>pread_all_bytes_define</code>, etc.), then instantiate only the highest-throughput strategy branch.</li>
  <li><strong>Pointer convergence (&#x5F80;&#x6307;&#x9488;&#x9760;&#x62E2;&#x7684;&#x6A21;&#x677F;)</strong>: device wrappers normalize down via <code>*_ref_define</code> and layer casts to bare buffer pointers <code>[begin, curr, end)</code> or kernel handles (OS fd / <code>HANDLE</code>), eliminating wrapper layers in hot loops.</li>
  <li><strong>Pure-value formatting state</strong>: formatting choices live in zero-size argument wrappers in <code>fast_io::mnp</code> rather than sticky stream flags, keeping concurrent streams race-free on format metadata.</li>
</ul>

<h2 id="two-domains">2. The Two Orthogonal Domains: Value (V) vs. Device (D)</h2>
<p>Every high-level operation in <code>fast_io</code> connects an argument tuple from the <strong>Value Domain (V)</strong> with an endpoint in the <strong>Device Domain (D)</strong> (or materializes directly into a value codomain via <code>io::to</code> / <code>concat_std</code>):</p>
<table>
  <thead><tr><th>Domain</th><th>Sub-Families</th><th>Representative Concepts</th><th>Primary Role</th></tr></thead>
  <tbody>
    <tr><td><strong>Value Domain (<code>V</code>)</strong></td><td><code>V_out</code>, <code>V_in</code>, <code>V_str</code></td><td><code>reserve_printable</code>, <code>scatter_printable</code>, <code>context_scannable</code>, <code>strlike</code></td><td>Describes how user values serialize into character spans or deserialize statefully across buffer refills.</td></tr>
    <tr><td><strong>Device Domain (<code>D</code>)</strong></td><td><code>S</code> (Stream), <code>P</code> (Positioned), <code>R</code> (Region)</td><td><code>stream_output_device</code>, <code>positioned_byte_output_device</code>, <code>region_byte_output_device</code></td><td>Defines cursor semantics (implicit cursor vs. explicit offset vs. bounded region) and physical transfer primitives.</td></tr>
  </tbody>
</table>

<h2 id="srp-four-ops">3. Architecture Summary: SRP &times; Four Ops &times; Three Indicators</h2>
<p>Three perpendicular axes compose without multiplying <code>O(N&sup2;)</code> adapters (<a href="#/architecture">Architecture Overview</a>):</p>
<ol>
  <li><strong>Three Device Semantics (SRP)</strong>: <a href="#/stream">Stream (<code>S</code>)</a> tracks a mutable cursor; <a href="#/positioned">Positioned (<code>P</code>)</a> takes an explicit <code>intfpos_t</code> byte offset without touching stream cursors; <a href="#/region">Region (<code>R</code>)</a> operates inside a bounded <code>[0, size)</code> extent with pre-access overflow traps.</li>
  <li><strong>Four Core Operations</strong>: <a href="#/print">print</a> (<code>print</code> / <code>pprint</code> / <code>rprint</code>), <a href="#/scan">scan</a> (<code>scan</code> / <code>pscan</code> / <code>rscan</code>), <a href="#/to-concat">to &amp; concat</a> (<code>io::to</code>, <code>concat_std</code>, <code>concat_fast_io</code>), and <a href="#/transmit">transmit</a> (the 9-model <code>xytransmit</code> matrix).</li>
  <li><strong>Three Execution Indicators</strong>: <a href="#/sync-async"><code>mnp::async</code></a> (causal observation DAG &amp; completion rings), <a href="#/parallel"><code>mnp::parallel*</code></a> (work-stealing scheduler &amp; affinity shards), and <a href="#/transactional"><code>mnp::tx::*</code></a> (atomic bounds, torn-safe sector writes, durability barriers) — freely composable in <a href="#/composition">Composition</a>.</li>
</ol>

<h2 id="interactive-concept-tree">4. Live Explorer: The Concept Inheritance Forest</h2>
<p>Inspect how public concepts refine from the root hubs (<code>hub:V</code>, <code>hub:S</code>, <code>hub:P</code>, <code>hub:R</code>). Click any node to read its template parameters, <code>requires</code> constraints, header location, and which real C++ types satisfy it:</p>
<div class="fio-widget" data-widget="concept-tree" data-config='{"root":"hub:V","expandDepth":1,"publicOnly":true}'></div>

<h2 id="interactive-network-slice">5. Concept &amp; CPO Dependency Neighborhood Around <code>print</code></h2>
<p>To keep this overview snappy, the interactive 1500+ node force-directed concept/CPO explorer lives on its dedicated page: open <a href="#/cpo-network">Concept CPO Network &amp; Pointer Convergence</a> (or focus it directly on <code>op:print</code>) to trace how <code>print</code> connects value-domain concepts, SRP output devices, and pointer-decay ADL hooks.</p>

<h2 id="interactive-print-dispatch">6. Interactive Simulation: Compile-Time Optimal <code>print</code> Strategy</h2>
<p>Add or reorder arguments below to see how CDP merges fixed <code>reserve_printable</code> bounds into a single buffer check and falls back cleanly only when required (<a href="#/print-dispatch">Dispatch Deep Dive</a>):</p>
<div class="fio-widget" data-widget="print-dispatch" data-config='{"args":["str_lit","int","mnp_hex","reserve_custom"],"device":"obuf","free":32}'></div>

<h2 id="entry-api">7. Core CDP Entry Signature &amp; Parameter Contract</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename OutDev, typename... Args>
inline constexpr auto print_or_dispatch(OutDev &&dev, Args &&...args);
// Real entry points:
// fast_io::io::print(dev, args...) -> void | task<void>
// fast_io::io::pprint(pos_dev, pos /* or off, sdir */, args...) -> intfpos_t | task<intfpos_t>
// fast_io::io::rprint(reg_dev, pos /* or off, sdir */, args...) -> std::size_t | task<std::size_t>
// fast_io::io::to<T>(args...) -> T
</script>
<div class="api-body">
  <p>Unified CDP entry points normalize indicators first, normalize operands via <code>io_print_alias</code>/<code>io_print_forward</code> (<a class="src" data-src="include/fast_io_core_impl/alias.h" data-line="742">alias.h</a>), and dispatch by concept satisfaction.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>dev</td><td><code>OutDev&amp;&amp;</code> (<code>stream_output_device</code> / <code>positioned_*</code> / <code>region_*</code>)</td><td>Destination endpoint from Domain D, optionally wrapped in <code>mnp::async</code> / <code>mnp::parallel*</code> / <code>mnp::tx::*</code>.</td><td>Omitted when calling pure value constructor <code>io::to&lt;T&gt;</code>.</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> or <code>(Off, Anchor)</code></td><td>Starting coordinate (integer, <code>mnp::fpos</code>, <code>mnp::beg</code>/<code>cur</code>/<code>end</code> on <code>P</code>; <code>beg</code>/<code>end</code> only on <code>R</code>); invalid resolved coordinates throw.</td><td>Not present on cursor-stateful Stream <code>io::print</code>.</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code> (printable concepts in Domain <code>V</code>)</td><td>Literals, scalars, <code>mnp::*</code> views, or user structs satisfying <code>reserve_printable</code> / <code>scatter_printable</code> / <code>printable</code>.</td><td>Empty pack prints empty message (or newline in <code>println</code>).</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>void</code> (Stream), updated byte offset (<code>intfpos_t</code> for <code>pprint</code>, <code>std::size_t</code> for <code>rprint</code>), constructed <code>T</code> for <code>io::to&lt;T&gt;</code>, or awaitable <code>task&lt;R&gt;</code> when wrapped in <code>mnp::async</code>.</div>
  <div class="throws"><strong>Throws:</strong> <code>fast_io::error</code> on OS I/O failure or region bounds violation; <code>bad_alloc</code> on container growth failure in <code>io::to</code>.</div>
</div>
</div>

<h2 id="compiled-example">8. Compiled &amp; Verified End-to-End CDP Example</h2>
<p>The same user type <code>demo::vec2i</code> in Value Domain <code>V</code> feeds <code>fast_io::concat_std</code> (value codomain), Region <code>io::rprint</code>, and Positioned <code>io::pprint</code> across Domain <code>D</code> with compile-time <code>static_assert</code> verification. Notice that <code>io::to&lt;int&gt;(mnp::dec(-42))</code> demonstrates how <code>to&lt;T&gt;</code> formats arguments and then <em>scans</em> into <code>T</code> (because <code>io::to&lt;std::string&gt;</code> stops scanning at the first whitespace, use <code>concat_std</code> / <code>concat_fast_io</code> when building full multi-word strings — see <a href="#/to-concat">to &amp; concat</a>):</p>
<script type="text/x-code" data-lang="cpp" data-title="Same Domain V type across V->T, R, and P endpoints (C++26)">
#include <concepts>
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace demo
{
struct vec2i
{
    int x{};
    int y{};
};

template <std::integral CharT>
inline constexpr std::size_t print_reserve_size(fast_io::io_reserve_type_t<CharT, vec2i>) noexcept
{
    return 4 + 2 * fast_io::print_reserve_size(fast_io::io_reserve_type<CharT, int>);
}

template <std::integral CharT>
inline constexpr CharT *print_reserve_define(fast_io::io_reserve_type_t<CharT, vec2i>,
                                             CharT *p, vec2i v) noexcept
{
    *p++ = '[';
    p = fast_io::print_reserve_define(fast_io::io_reserve_type<CharT, int>, p, v.x);
    *p++ = ':';
    p = fast_io::print_reserve_define(fast_io::io_reserve_type<CharT, int>, p, v.y);
    *p++ = ']';
    return p;
}

using sv_forwarded_t = decltype(fast_io::io_print_forward<char>(
    fast_io::io_print_alias(std::declval<std::string_view>())));

static_assert(fast_io::reserve_printable<char, vec2i>);
static_assert(fast_io::reserve_printable<char, std::uint_least32_t>);
static_assert(fast_io::scatter_printable<char, sv_forwarded_t>);
static_assert(fast_io::stream_output_device<fast_io::obuf_file>);
static_assert(fast_io::positioned_byte_output_device<fast_io::native_file>);
static_assert(fast_io::region_byte_output_device<fast_io::oregion_view>);
} // namespace demo

int main()
{
    namespace io = fast_io::io;
    namespace mnp = fast_io::mnp;

    demo::vec2i pos{3, -9};
    std::uint_least32_t tag{0xCAFEu};

    auto str_out = fast_io::concat_std("V=", pos, " hex=", mnp::hex0x(tag));
    auto parsed = io::to<int>(mnp::dec(-42));

    alignas(16) char reg_buf[48]{};
    fast_io::oregion_view reg{reg_buf, sizeof(reg_buf)};
    auto reg_end = io::rprint(reg, 0u, "R=", pos, " hex=", mnp::hex0x(tag));

    fast_io::native_file pf{fast_io::io_temp};
    auto p_end = io::pprint(pf, 0, "P=", pos, " hex=", mnp::hex0x(tag));

    io::println("str_out=", str_out, " parsed=", parsed, " reg_end=", reg_end, " p_end=", p_end);
}
</script>
<script type="text/x-code" data-lang="sh" data-title="Observed stdout (g++ 15.2 -std=c++26 -O2)">
str_out=V=[3:-9] hex=0xcafe parsed=-42 reg_end=19 p_end=19
</script>
`
});
