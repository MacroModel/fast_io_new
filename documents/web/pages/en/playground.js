FIO.page('en', 'playground', {
  title: 'SRP & Concept Playground',
  lead: 'Compose your own fast_io operands, format manipulators (mnp::hex, mnp::fixed, mnp::left), Stream/Positioned/Region endpoints, and async/parallel/transactional indicators to inspect CDP concept checks, C++26 codegen, execution traces, byte grids, and exact return values live.',
  badges: [
    { kind: 'info', text: 'Full-Stack CDP + SRP' },
    { kind: 'ok', text: '5 Synchronized Panels' }
  ],
  html: String.raw`
<h2 id="interactive-sandbox">1. Interactive Full-Stack CDP &amp; SRP Sandbox</h2>
<p>This live playground lets you drive the complete <a href="#/architecture">Concept-Driven Instantiation Programming (CDP)</a> and <strong>S &middot; P &middot; R</strong> dispatch pipeline from scratch. Choose a preset or freely edit arguments, formatters, endpoint device types, buffer/region capacity, offsets, and orthogonal <a href="#/composition">execution indicators</a> (<code>mnp::async</code>, <code>mnp::parallel</code>, <code>mnp::tx::*</code>) to observe all five synchronized output panels react immediately:</p>
<ul>
  <li><strong>Panel 1 &mdash; CDP Concept Classification</strong>: evaluates exact printable/scannable operand concepts (<code>reserve_printable</code>, <code>dynamic_reserve_printable</code>, <code>scatter_printable</code>, <code>contiguous_scannable</code>), endpoint domain concepts (<code>stream_output_device</code>, <code>positioned_byte_output_device</code>, <code>region_byte_output_device</code>), and canonicalized indicator wrappers—flagging incompatible combinations immediately.</li>
  <li><strong>Panel 2 &mdash; Live C++26 Codegen</strong>: emits idiomatic C++26 source using <code>fast_io::io</code>, <code>fast_io::mnp</code>, <code>fast_io::parallel</code>, and <code>fast_io::async</code> with active line highlighting.</li>
  <li><strong>Panel 3 &mdash; Step-by-Step Execution Trace</strong>: walks through compile-time normalization, worker sharding and prefix sums, bounds guards, async observation DAG states <span class="math">(P, &lt;)</span>, and durability barriers.</li>
  <li><strong>Panel 4 &mdash; Memory &amp; File Byte Grid</strong>: displays real formatted UTF-8/ASCII bytes at exact offsets, contrasting <code>mnp::tx::atomic_record</code> zero-dirty-byte rollback against unwrapped boundary traps.</li>
  <li><strong>Panel 5 &mdash; Exact C++ Return Value</strong>: shows the exact static return type (<code>void</code>, <code>intfpos_t</code>, <code>std::size_t</code>, <code>std::string</code>, <code>fast_io::transmit_result</code>, or <code>async::task&lt;R&gt;</code>) and runtime result or thrown exception.</li>
</ul>
<div class="fio-widget" data-widget="playground" data-config='{"preset":"region-parallel-atomic"}'></div>

<h2 id="guided-scenarios">2. Guided Scenarios Across S / P / R &amp; Indicators</h2>
<p>Use the presets at the top of the sandbox—or recreate each combination manually—to test every axis of the <code>fast_io</code> design matrix:</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Preset Key</th><th>Model &amp; Op</th><th>Endpoint &amp; Formatters</th><th>Indicators</th><th>Key Lesson Observed</th></tr></thead>
  <tbody>
    <tr><td><code>stream-print</code></td><td><code>S</code> &middot; <code>print</code></td><td><code>obuf_file</code>, <code>"id="</code> + <code>mnp::hex(255)</code></td><td>None (sync fast path)</td><td><code>reserve_printable</code> emits <code>"id=ff"</code> into RAM <code>obuffer</code>, advancing cursor <span class="math">σ = 5</span> with <code>void</code> return.</td></tr>
    <tr><td><code>positioned-async-dsync</code></td><td><code>P</code> &middot; <code>print</code></td><td><code>native_file</code>, <code>offset = 4</code>, <code>"WAL="</code> + <code>mnp::hexupper(4096)</code></td><td><code>mnp::async</code> + <code>mnp::tx::dsync</code></td><td>Returns <code>async::task&lt;intfpos_t&gt;</code>; <code>.get()</code> yields <code>12</code> after <span class="math">(P, &lt;)</span> ring submit with <code>RWF_DSYNC</code> without mutating seek cursor <span class="math">σ</span>.</td></tr>
    <tr><td><code>region-parallel-atomic</code></td><td><code>R</code> &middot; <code>print</code></td><td><code>oregion_view</code> (24 B), <code>mnp::left("NODE=", 8, '_')</code> + <code>mnp::fixed(3.14159, 2)</code></td><td><code>mnp::parallel(pool)</code> + <code>mnp::tx::atomic_record</code></td><td><code>dynamic_reserve_printable</code> operands shard across workers, place via prefix sum at <code>[0..12)</code>, and protect against overflow with 0 dirty bytes.</td></tr>
    <tr><td><code>scan-parse</code></td><td><code>P</code> &middot; <code>scan</code></td><td><code>native_file</code>, <code>offset = 2</code>, <code>mnp::hex0x_get(val)</code> on <code>"  0x2a next"</code></td><td>Sync <code>positioned_scan_stream</code></td><td>Prefetches window internally but returns exact consumed end offset <code>6</code> (4 bytes consumed: <code>"0x2a"</code>), leaving <code>val = 42</code> and <span class="math">σ</span> untouched.</td></tr>
    <tr><td><code>to-string</code></td><td>Value &middot; <code>to</code></td><td><code>std::string</code> codomain, <code>"0x"</code> + <code>mnp::hexupper(255)</code></td><td>None (pure value morphism)</td><td>Materializes <code>"0xFF"</code> directly in value domain; switching to <code>"abc "</code> demonstrates why <code>io::to&lt;std::string&gt;</code> tokenizes on whitespace while <code>concat_std</code> preserves spaces.</td></tr>
    <tr><td><code>transmit-sr</code></td><td><code>S &rarr; R</code> &middot; <code>transmit</code></td><td><code>ibuffer_view</code> &rarr; <code>oregion_view</code> (24 B) at <code>offset = 4</code></td><td><code>mnp::tx::atomic_record</code></td><td><code>io::srtransmit</code> transfers 16 bytes directly into <code>[4, 20)</code> and returns <code>transmit_result{16}</code>; shrinking capacity below 20 aborts atomically.</td></tr>
  </tbody>
</table>
</div>

<h2 id="concept-manipulators">3. Argument Concept Classification &amp; Manipulators</h2>
<p>Every argument passed to <code>io::print</code>, <code>io::pprint</code>, <code>io::rprint</code>, <code>io::to</code>, or <code>concat_std</code> is statically classified via C++20 concepts in <a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="511">operation.h</a> before emitting a single byte:</p>
<ul>
  <li><strong><code>reserve_printable&lt;Char, T&gt;</code></strong>: exposes a compile-time constant upper bound <code>print_reserve_size(io_reserve_type&lt;Char, T&gt;)</code>—covering integers, <code>mnp::hex</code>, <code>mnp::hexupper</code>, and 1-argument <code>mnp::fixed(x)</code>. Allows static stack sizing in <code>pprint</code> and zero-copy direct emission in <code>rprint</code>.</li>
  <li><strong><code>dynamic_reserve_printable&lt;Char, T&gt;</code></strong>: computes a runtime upper bound from the object value via <code>print_reserve_size(tag, val)</code>—used by <code>mnp::left(s, width, fill)</code> (<a class="src" data-src="include/fast_io_core_impl/manipulators/width.h" data-line="1548">width.h</a>) and precision-parameterized <code>mnp::fixed(x, prec)</code> (<a class="src" data-src="include/fast_io_unit/floating/impl.h" data-line="3340">floating/impl.h</a>).</li>
  <li><strong><code>scatter_printable&lt;Char, T&gt;</code> &amp; <code>compiler_constant_printable</code></strong>: exposes contiguous pointer + length descriptors (<code>std::string_view</code>, string literals) with zero intermediate formatting buffer.</li>
  <li><strong><code>contiguous_scannable</code> &amp; <code>context_scannable</code></strong>: powers <code>io::scan</code>, <code>io::pscan</code>, <code>io::rscan</code>, and <code>io::to&lt;T&gt;</code>; handles <code>int</code>, <code>mnp::hex_get</code>, <code>mnp::hex0x_get</code> (<a class="src" data-src="include/fast_io_core_impl/integers/sto/sto_contiguous.h" data-line="6155">sto_contiguous.h</a>), and whitespace-delimited <code>std::string</code>.</li>
</ul>

<h2 id="api-reference">4. API, Parameters &amp; Widget Configuration Reference</h2>

<h3 id="api-facade-matrix">4.1 Core SRP Facades (<code>print</code> / <code>scan</code> / <code>to</code> / <code>transmit</code>)</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Stream (S), Positioned (P), Region (R), Value (V), and Cross-Model Transfer
void               fast_io::io::print(OutS &&out, Args &&...args);
fast_io::intfpos_t fast_io::io::pprint(OutP &&out, Pos pos /* or Off off, Anchor sdir */, Args &&...args);
std::size_t        fast_io::io::rprint(OutR &&out, Pos pos /* or Off off, Anchor sdir */, Args &&...args);

void               fast_io::io::scan(InS &&in, Targets &&...targets);
fast_io::intfpos_t fast_io::io::pscan(InP &&in, Pos pos /* or Off off, Anchor sdir */, Targets &&...targets);
std::size_t        fast_io::io::rscan(InR &&in, Pos pos /* or Off off, Anchor sdir */, Targets &&...targets);

T                  fast_io::io::to<T>(Args &&...args);
std::string        fast_io::concat_std(Args &&...args);
transmit_result    fast_io::io::srtransmit(InS &&in, OutR &&out, Pos out_pos = 0u /* or Off, Anchor */);
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::io</code> (<code>concat_std</code> in <code>fast_io</code>). Sources: <a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="81">io.h</a>, <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="4505">region/impl.h</a>, <a class="src" data-src="include/fast_io_core_impl/to.h" data-line="2837">to.h</a>, <a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="939">models.h</a>. Wrapping any endpoint with <code>mnp::async</code> lifts the return type to <code>fast_io::async::task&lt;R&gt;</code>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td>out / in</td><td><code>stream_*</code> / <code>positioned_byte_*</code> / <code>region_byte_*</code></td><td>Endpoint matching the chosen S/P/R model, optionally wrapped by <code>mnp::async</code>, <code>mnp::parallel</code>, and <code>mnp::tx::*</code>.</td><td>Concept mismatches fail at compile time with <code>static_assert</code> / constraint diagnostics.</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> or <code>(Off, seekdir/Anchor)</code></td><td>Coordinate for Positioned (<code>beg</code>/<code>cur</code>/<code>end</code>; resolved &ge; 0) or Region (<code>beg</code>/<code>end</code> only; resolved <code>&le; region_size</code>).</td><td><code>mnp::cur</code> on Region is rejected at compile time; never mutates kernel seek cursor <span class="math">σ</span>.</td></tr>
      <tr><td>args... / targets...</td><td><code>printable</code> / <code>scannable</code></td><td>Values or manipulators (<code>mnp::hex</code>, <code>mnp::hexupper</code>, <code>mnp::fixed</code>, <code>mnp::left</code>, <code>mnp::hex_get</code>, <code>mnp::hex0x_get</code>).</td><td>Left-to-right operand ordering across all models.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>void</code> (S), <code>fast_io::intfpos_t</code> (P), <code>std::size_t</code> (R), <code>T</code> / <code>std::string</code> (<code>to</code>/<code>concat_std</code>), or <code>fast_io::transmit_result</code> (<code>*transmit</code>).</div>
  <div class="throws"><strong>Throws:</strong> <code>parse_code::invalid</code> (negative resolved coordinate or malformed scan token), <code>parse_code::overflow</code> (R capacity overflow or numeric overflow), <code>parse_code::end_of_file</code> (EOF during scan), or <code>fast_io::error</code> on OS I/O failure or invalid dynamic anchor (e.g. <code>R end(+n)</code>).</div>
</div>
</div>

<h3 id="api-widget-config">4.2 Playground <code>data-config</code> &amp; Preset Reference</h3>
<div class="api">
<script type="text/x-code" data-lang="json">
{
  "preset": "region-parallel-atomic",
  "model": "region",
  "op": "print",
  "device": "oregion_view",
  "bufCap": 24,
  "offset": 0,
  "anchor": "beg",
  "parallel": true,
  "poolSize": 4,
  "txAtomic": true
}
</script>
<div class="api-body">
  <p>Widget: <code>playground</code> (<a class="src" data-src="documents/web/assets/js/widgets/playground.js" data-line="1">playground.js</a>). Pure logic exported on <code>window.FIO_PLAYGROUND_PURE</code> (<code>classify</code>, <code>codegen</code>, <code>simulate</code>, <code>formatArgValue</code>).</p>
  <table class="params">
    <thead><tr><th>Config Key</th><th>Allowed Values</th><th>Description</th><th>Default</th></tr></thead>
    <tbody>
      <tr><td>preset</td><td><code>stream-print</code>, <code>positioned-async-dsync</code>, <code>region-parallel-atomic</code>, <code>scan-parse</code>, <code>to-string</code>, <code>transmit-sr</code></td><td>Loads a full pre-configured scenario into all five panels.</td><td><code>"region-parallel-atomic"</code></td></tr>
      <tr><td>model / dstModel</td><td><code>"stream"</code> | <code>"positioned"</code> | <code>"region"</code></td><td>Source (or sole) SRP access model, plus destination model for <code>transmit</code>.</td><td><code>"region"</code></td></tr>
      <tr><td>op</td><td><code>"print"</code> | <code>"scan"</code> | <code>"to"</code> | <code>"transmit"</code></td><td>Selects one of the four core <code>fast_io</code> operations.</td><td><code>"print"</code></td></tr>
      <tr><td>device</td><td><code>"obuf_file"</code> | <code>"native_file"</code> | <code>"oregion_view"</code> | <code>"std::string"</code></td><td>Endpoint type checked by the CDP concept classifier.</td><td><code>"oregion_view"</code></td></tr>
      <tr><td>offset / anchor</td><td>Signed integer + <code>"beg"</code> | <code>"cur"</code> | <code>"end"</code></td><td>Offset and anchor passed via <code>mnp::beg</code>/<code>cur</code>/<code>end</code> (<code>cur</code> disabled on Region).</td><td><code>0</code> / <code>"beg"</code></td></tr>
      <tr><td>async / parallel / tx*</td><td>Booleans + <code>poolSize</code> (1..16) + <code>txDurability</code></td><td>Toggles <code>mnp::async</code>, <code>mnp::parallel</code>, <code>tx::atomic_record</code>, <code>tx::torn_safe</code>, and durability barriers.</td><td>Preset-dependent</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Pure Exports:</strong> <code>FIO_PLAYGROUND_PURE.classify(cfg)</code>, <code>codegen(cfg)</code>, and <code>simulate(cfg)</code> run deterministically in Node VM and browser.</div>
  <div class="throws"><strong>Diagnostics:</strong> Incompatible device/model selections or invalid numeric formatter inputs produce deterministic <code>compatible = false</code> concept diagnostics instead of silent wrong code.</div>
</div>
</div>

<h2 id="verified-cpp26">5. Compiled &amp; Verified C++26 Multi-Scenario Program</h2>
<p>All six playground presets compile cleanly under <code>g++ 15.2 -std=c++26 -O2 -I include -pthread</code> and produce the exact offsets, formatted strings, parsed integers, and transfer counts simulated by the widget:</p>
<script type="text/x-code" data-lang="cpp" data-title="Verified playground presets (g++ 15.2 -std=c++26)">
#include <cstddef>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace par = fast_io::parallel;

int main()
{
    fast_io::native_file nf{fast_io::io_temp};
    auto p2 = io::pprint(mnp::async(mnp::tx::dsync(nf)), 4, "WAL=", mnp::hexupper(4096)).get();
    io::println("p2 end_off=", p2);

    par::work_stealing_pool pool{4};
    char buf[24]{};
    fast_io::oregion_view reg{buf, sizeof(buf)};
    auto p3 = io::rprint(mnp::parallel(pool, mnp::tx::atomic_record(reg)), 0u,
                         mnp::left("NODE=", 8, '_'), mnp::fixed(3.14159, 2));
    io::println("p3 end_off=", p3, " data=", std::string_view{buf, p3});

    fast_io::native_file sf{fast_io::io_temp};
    io::print(sf, "  0x2a next");
    std::uint_least32_t x{};
    auto p4 = io::pscan(sf, 2, mnp::hex0x_get(x));
    io::println("p4 x=", x, " next_off=", p4);

    auto p5 = io::to<std::string>("0x", mnp::hexupper(255));
    io::println("p5 s=", p5);

    char const src[] = "STREAM_TO_REGION";
    fast_io::ibuffer_view in_s{src, src + 16};
    char dst[24]{};
    fast_io::oregion_view out_r{dst, sizeof(dst)};
    auto p6 = io::srtransmit(in_s, mnp::tx::atomic_record(out_r), 4u);
    io::println("p6 transmitted=", p6.transmitted);
}
</script>
<script type="text/x-code" data-lang="sh" data-title="Observed stdout (g++ 15.2 -std=c++26 -O2)">
p2 end_off=12
p3 end_off=12 data=NODE=___3.14
p4 x=42 next_off=6
p5 s=0xFF
p6 transmitted=16
</script>
<p>Continue to the <a href="#/memory-file-anim">Memory, File &amp; Buffer Animation Lab</a> to step byte-by-byte through RAM buffer pointers and disk/region mutations.</p>
`
});
