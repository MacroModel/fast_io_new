FIO.page('en', 'architecture', {
  title: 'Architecture: SRP × Four Ops × Indicators',
  lead: 'How fast_io composes two value/device domains, three access semantics (Stream, Positioned, Region), four core operations (print, scan, to, transmit), and three orthogonal execution indicators (async, parallel, transactional).',
  badges: [
    { kind: 'info', text: 'SRP Three Semantics' },
    { kind: 'ok', text: 'Orthogonal Algebra' }
  ],
  html: String.raw`
<div class="callout note"><strong>Looking to just use fast_io?</strong> Read the User Guide first (<a href="#/quickstart">Quick Start</a>, <a href="#/tut-output">Basic Output</a>, <a href="#/tut-positioned">Random Offsets</a>, <a href="#/tut-combining">Combining Flags</a>). This page documents the internal orthogonality model for library contributors.</div>

<p><strong>Problem:</strong> Most C++ I/O frameworks force an <code>O(N&sup2;)</code> explosion of adapter classes whenever you combine a stream style (buffered file, pread file, memory slice) with async execution, worker pools, or atomic commits. In everyday application code, every call keeps the same concise shape regardless of which axis changes:</p>
<script type="text/x-code" data-lang="cpp">
fast_io::obuf_file out("app.log");
fast_io::native_file data("data.bin", fast_io::open_mode::out);
fast_io::io::println(out, "stream row=", 1);                             // Stream (S)
fast_io::io::pprint(data, 64, "offset row=", 2);                         // Positioned (P)
fast_io::io::print(fast_io::mnp::tx::atomic_record(out), "committed\n"); // S + Transaction indicator
</script>
<p>Behind that single call syntax, <code>fast_io</code> prevents combinatorial adapters by decomposing the library into two disjoint compile-time domains, three access models (S&middot;P&middot;R), four operations, and three orthogonal indicators.</p>

<h2 id="two-domains">1. Foundational Layer: Two Orthogonal Domains</h2>
<p>In Concept-Driven Instantiation Programming (CDP), every entity participating in <code>fast_io</code> belongs to one of two disjoint compile-time domains parameterized by a character/code-unit type <code>Char</code> (see <a class="src" data-src="include/fast_io_concept.h" data-line="9">fast_io_concept.h</a>):</p>
<ul>
  <li><strong>Value / Operand Domain (<span class="math">V</span>)</strong>: Objects being formatted, parsed, or materialized — <code>V_out(C)</code> (printable producers), <code>V_in(C)</code> (scannable consumers), and <code>V_str(C)</code> (contiguous string-like targets for <code>concat</code> / <code>to</code>).</li>
  <li><strong>Device / Access Domain (<span class="math">D = S ∪ P ∪ R</span>)</strong>: Endpoints classified strictly by how byte positions are addressed — <strong>Stream (S)</strong>, <strong>Positioned (P)</strong>, and <strong>Region (R)</strong>.</li>
</ul>

<figure class="diagram">
<svg viewBox="0 0 820 280" width="820" height="280" role="img" aria-label="SRP times Four Ops times Three Indicators">
  <defs>
    <marker id="arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M0 1L10 5L0 9z" fill="var(--fg-muted)"/>
    </marker>
  </defs>
  <rect x="14" y="16" width="230" height="248" rx="12" fill="var(--bg-elev)" stroke="var(--border-strong)"/>
  <text x="129" y="42" text-anchor="middle" font-size="13" font-weight="700" fill="var(--fg)">Value Domain (V)</text>
  <rect x="30" y="58" width="198" height="52" rx="8" fill="var(--accent-soft)" stroke="var(--accent)"/>
  <text x="129" y="80" text-anchor="middle" font-size="12.5" font-weight="650" fill="var(--accent)">V_out(C) · printable</text>
  <text x="129" y="98" text-anchor="middle" font-size="11" fill="var(--fg-muted)">reserve · scatter · context</text>
  <rect x="30" y="122" width="198" height="52" rx="8" fill="var(--info-soft)" stroke="var(--info)"/>
  <text x="129" y="144" text-anchor="middle" font-size="12.5" font-weight="650" fill="var(--info)">V_in(C) · scannable</text>
  <text x="129" y="162" text-anchor="middle" font-size="11" fill="var(--fg-muted)">contiguous · padding · context</text>
  <rect x="30" y="186" width="198" height="52" rx="8" fill="var(--ok-soft)" stroke="var(--ok)"/>
  <text x="129" y="208" text-anchor="middle" font-size="12.5" font-weight="650" fill="var(--ok)">V_str(C) · strlike</text>
  <text x="129" y="226" text-anchor="middle" font-size="11" fill="var(--fg-muted)">to&lt;T&gt; · concat_std / fast_io</text>

  <rect x="274" y="16" width="244" height="248" rx="12" fill="var(--bg-elev)" stroke="var(--border-strong)"/>
  <text x="396" y="42" text-anchor="middle" font-size="13" font-weight="700" fill="var(--fg)">Three Access Models (SRP)</text>
  <rect x="290" y="58" width="212" height="54" rx="8" fill="color-mix(in srgb, var(--l-stream) 12%, var(--bg-elev))" stroke="var(--l-stream)"/>
  <text x="396" y="80" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--l-stream)">S · Stream (implicit cursor σ)</text>
  <text x="396" y="98" text-anchor="middle" font-size="11" fill="var(--fg-muted)">print · println · scan · transmit</text>
  <rect x="290" y="124" width="212" height="54" rx="8" fill="color-mix(in srgb, var(--l-positioned) 12%, var(--bg-elev))" stroke="var(--l-positioned)"/>
  <text x="396" y="146" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--l-positioned)">P · Positioned (explicit offset)</text>
  <text x="396" y="164" text-anchor="middle" font-size="11" fill="var(--fg-muted)">pprint · pprintln · pscan · pread</text>
  <rect x="290" y="190" width="212" height="54" rx="8" fill="color-mix(in srgb, var(--l-region) 12%, var(--bg-elev))" stroke="var(--l-region)"/>
  <text x="396" y="212" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--l-region)">R · Region (bounded [0, size))</text>
  <text x="396" y="230" text-anchor="middle" font-size="11" fill="var(--fg-muted)">rprint · rprintln · rscan · subregion</text>

  <rect x="548" y="16" width="258" height="248" rx="12" fill="var(--bg-elev)" stroke="var(--border-strong)"/>
  <text x="677" y="42" text-anchor="middle" font-size="13" font-weight="700" fill="var(--fg)">Orthogonal Indicators (mnp)</text>
  <rect x="564" y="58" width="226" height="54" rx="8" fill="color-mix(in srgb, var(--l-async) 12%, var(--bg-elev))" stroke="var(--l-async)"/>
  <text x="677" y="80" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--l-async)">mnp::async(ep)</text>
  <text x="677" y="98" text-anchor="middle" font-size="11" fill="var(--fg-muted)">OS ring / worker pool → task&lt;R&gt;</text>
  <rect x="564" y="124" width="226" height="54" rx="8" fill="color-mix(in srgb, var(--l-parallel) 14%, var(--bg-elev))" stroke="var(--l-parallel)"/>
  <text x="677" y="146" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--l-parallel)">mnp::parallel*(pool, ep)</text>
  <text x="677" y="164" text-anchor="middle" font-size="11" fill="var(--fg-muted)">Work-stealing / NUMA / prefix-sum</text>
  <rect x="564" y="190" width="226" height="54" rx="8" fill="color-mix(in srgb, var(--l-tx) 12%, var(--bg-elev))" stroke="var(--l-tx)"/>
  <text x="677" y="212" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--l-tx)">mnp::tx::*(ep)</text>
  <text x="677" y="230" text-anchor="middle" font-size="11" fill="var(--fg-muted)">atomic_record · torn_safe · dsync</text>

  <line x1="230" y1="84" x2="288" y2="84" stroke="var(--fg-muted)" stroke-width="1.6" marker-end="url(#arr)"/>
  <line x1="230" y1="150" x2="288" y2="150" stroke="var(--fg-muted)" stroke-width="1.6" marker-end="url(#arr)"/>
  <line x1="504" y1="84" x2="562" y2="84" stroke="var(--fg-muted)" stroke-width="1.6" marker-end="url(#arr)"/>
  <line x1="504" y1="150" x2="562" y2="150" stroke="var(--fg-muted)" stroke-width="1.6" marker-end="url(#arr)"/>
  <line x1="504" y1="216" x2="562" y2="216" stroke="var(--fg-muted)" stroke-width="1.6" marker-end="url(#arr)"/>
</svg>
<figcaption>Two domains, three SRP endpoint access models, four core morphisms, and three commuting endpoint indicators.</figcaption>
</figure>

<h2 id="srp-models">2. Three Access Semantics: Stream (S), Positioned (P), Region (R)</h2>
<p>Traditional I/O libraries conflate sequential streams with random file offsets and memory windows behind one mutable seek pointer. In <code>include/fast_io_core_impl/concepts/region_io.h</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="446">region_io.h</a>), <code>fast_io</code> keeps all three models strictly distinct while unifying them through <code>fast_io::io</code>:</p>
<table>
  <thead><tr><th>Model</th><th>Addressing</th><th>Device Concepts</th><th>High-Level Facades (<code>fast_io::io</code>)</th><th>Concurrency &amp; Bounds</th></tr></thead>
  <tbody>
    <tr>
      <td><span class="badge layer-stream">S · Stream</span></td>
      <td>Implicit cursor <span class="math">σ</span> mutated by every read/write</td>
      <td><code>stream_input_device</code>, <code>stream_output_device</code>, <code>stream_io_device</code></td>
      <td><code>print</code>, <code>println</code>, <code>perr</code>, <code>scan</code>, <code>transmit</code></td>
      <td>Non-commutative; requires mutex or staging for concurrent writers</td>
    </tr>
    <tr>
      <td><span class="badge layer-positioned">P · Positioned</span></td>
      <td>Explicit coordinate <code>Pos</code> (<code>intfpos_t</code>, <code>fpos</code>, <code>mnp::beg</code>/<code>cur</code>/<code>end</code>) or <code>(Off, Anchor)</code> (<code>pread</code>/<code>pwrite</code>)</td>
      <td><code>positioned_input_device</code>, <code>positioned_output_device</code>, <code>positioned_io_device</code></td>
      <td><code>pprint</code>, <code>pprintln</code>, <code>pscan</code>, <code>pfill</code>, <code>ptranscode</code></td>
      <td>Cursor-free; safe for parallel disjoint offsets and fused <code>pwritev2</code> flags</td>
    </tr>
    <tr>
      <td><span class="badge layer-region">R · Region</span></td>
      <td>Bounded coordinate <code>Pos</code> or <code>(Off, Anchor)</code> (<code>beg</code>/<code>end</code> only; <code>cur</code> ill-formed) inside <code>[0, size)</code></td>
      <td><code>region_input_device</code>, <code>region_output_device</code>, <code>contiguous_*_region</code></td>
      <td><code>rprint</code>, <code>rprintln</code>, <code>rscan</code>, <code>subregion</code>, <code>commit</code></td>
      <td>Zero-syscall slices, lock-free disjoint subregions, non-temporal threshold bypass</td>
    </tr>
  </tbody>
</table>

<h2 id="four-ops">3. The Four Core Operations Across SRP</h2>
<p>Every high-level operation in <code>fast_io</code> is one of four canonical morphisms between <span class="math">V</span> and <span class="math">D</span>:</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Operation</th><th>Morphism</th><th>Stream (S)</th><th>Positioned (P)</th><th>Region (R)</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>print</strong></td>
      <td><span class="math">V_out(C)* → D</span></td>
      <td><code>io::print(out, args...)</code> &rarr; <code>void</code></td>
      <td><code>io::pprint(dev, pos, args...)</code> &rarr; <code>intfpos_t</code></td>
      <td><code>io::rprint(reg, pos, args...)</code> &rarr; <code>size_t</code></td>
    </tr>
    <tr>
      <td><strong>scan</strong></td>
      <td><span class="math">D → V_in(C)*</span></td>
      <td><code>io::scan(in, args...)</code> &rarr; <code>void</code></td>
      <td><code>io::pscan(dev, pos, args...)</code> &rarr; <code>intfpos_t</code></td>
      <td><code>io::rscan(reg, pos, args...)</code> &rarr; <code>size_t</code></td>
    </tr>
    <tr>
      <td><strong>to / concat</strong></td>
      <td><span class="math">V_out(C)* → V_in / V_str</span></td>
      <td colspan="3">Pure value domain: <code>io::to&lt;T&gt;(args...)</code>, <code>io::inplace_to(t, args...)</code>, <code>concat_std</code> / <code>concat_fast_io</code></td>
    </tr>
    <tr>
      <td><strong>transmit</strong></td>
      <td><span class="math">D_src → D_dst</span></td>
      <td colspan="3">9-way cross-model transfer: <code>transmit</code> (S&rarr;S), <code>sptransmit</code>, <code>srtransmit</code>, <code>pstransmit</code>, <code>pptransmit</code>, <code>prtransmit</code>, <code>rstransmit</code>, <code>rptransmit</code>, <code>rrtransmit</code> (plus <code>_some</code>/<code>_all</code>)</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="three-indicators">4. Three Orthogonal Execution Indicators</h2>
<p>Rather than duplicating every function into <code>async_print</code>, <code>parallel_rprint</code>, <code>tx_pcommit</code> matrices, execution policies are lightweight endpoint wrappers in <code>fast_io::manipulators</code> (<code>mnp</code>) that <strong>commute at the C++ type level</strong>:</p>
<div class="grid-3">
  <div class="card layer-card async">
    <h4><code>mnp::async</code> (Sync &amp; Async)</h4>
    <p>Lifts synchronous operations on an endpoint into a lazy awaitable coroutine job (<code>fast_io::async::task&lt;R&gt;</code>) backed by OS kernel rings (<code>io_uring</code>, <code>IoRing</code>, <code>kqueue</code>) or user-space parallel worker pools. Complete with <code>.get()</code> or <code>co_await</code>.</p>
    <p><a href="#/sync-async">Sync &amp; Async guide &rarr;</a></p>
  </div>
  <div class="card layer-card parallel">
    <h4><code>mnp::parallel*</code> (Multithreading)</h4>
    <p>Routes range formatting (<code>mnp::parallel_range</code>), transcoding, and region fills across a work-stealing pool with 2-pass prefix-sum placement. Supports <code>parallel</code>, <code>parallel_static</code>, <code>parallel_affinity</code>, <code>parallel_numa</code>, <code>parallel_streaming</code>, and <code>parallel_grained</code>.</p>
    <p><a href="#/parallel">Multithreading indicators &rarr;</a></p>
  </div>
  <div class="card layer-card tx">
    <h4><code>mnp::tx::*</code> (Transactional I/O)</h4>
    <p>Attaches compile-time <code>tx_spec</code> contracts directly to endpoints: <code>atomic_record</code> (all-or-nothing), <code>torn_safe</code> (<code>RWF_ATOMIC</code>), durability barriers (<code>dsync</code>, <code>fsync</code>, <code>fullfsync</code>, <code>persist</code>), plus CRC32C-framed <code>tx::write_batch</code> WAL commits.</p>
    <p><a href="#/transactional">Transactional indicators &rarr;</a></p>
  </div>
</div>

<h2 id="interactive-composer">5. Interactive SRP × Indicators Composer</h2>
<p>Select an access model, core operation, and any combination of indicators below. Edit inputs or rotate the wrapper nesting order to verify how fast_io resolves required concepts, canonicalizes types regardless of wrapper order, and updates memory or file bytes.</p>
<div class="fio-widget" data-widget="spr-matrix" data-config='{"model":"positioned","op":"print","async":true,"tx":["dsync"]}'></div>

<h2 id="verified-walkthrough">6. Verified End-to-End Example (S, P, R + Indicators)</h2>
<p>The following example from <a class="src" data-src="examples/0044.async/stream_positioned_region_models.cc" data-line="1">stream_positioned_region_models.cc</a> exercises all three models, cross-model transmit, and orthogonal <code>mnp::async</code> &times; <code>mnp::parallel</code> composition in one program:</p>
<script type="text/x-code" data-lang="cpp" data-title="examples/0044.async/stream_positioned_region_models.cc">
#include <array>
#include <cstddef>
#include <cstdint>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

int main()
{
    namespace io = fast_io::io;
    namespace mnp = fast_io::mnp;

    // 1. Stream (S): cursor-stateful memory view
    char stream_storage[64]{};
    fast_io::obuffer_view stream_out{stream_storage, stream_storage + sizeof(stream_storage)};
    io::print(stream_out, "stream:", 42);

    // 2. Positioned (P): explicit byte offset without mutating file cursor
    fast_io::native_file pos_file{fast_io::io_temp};
    auto const p1{io::pprint(pos_file, 16, "alpha ", 123)}; // p1 == 25
    std::uint_least64_t parsed_u{};
    auto const p2{io::pscan(pos_file, 22, parsed_u)};       // parsed_u == 123, p2 == 25

    // 3. Region (R): bounded [0, size) window + disjoint subregions
    std::array<char, 64> raw_region{};
    fast_io::ioregion_view mem_reg{raw_region.data(), raw_region.size()};
    auto header_sub{fast_io::operations::subregion(mem_reg, 0u, 16u)};
    auto body_sub{fast_io::operations::subregion(mem_reg, 16u, 32u)};
    (void)io::rprint(header_sub, 0u, "HDR=01");
    (void)io::rprint(body_sub, 0u, "BODY=", 777u);

    // 4. Cross-Model Transmit (S->P and P->R)
    fast_io::ibuffer_view stream_in{stream_storage, stream_storage + stream_out.size()};
    auto const sp{io::sptransmit(stream_in, pos_file, 100)};
    auto const pr{io::prtransmit_all(pos_file, 16, mem_reg, 48u, 9u)};

    // 5. Orthogonal Async x Parallel on Region (R->R)
    fast_io::parallel::work_stealing_pool pool{2u};
    std::array<std::byte, 4096> par_src{}, par_dst{};
    par_src.fill(std::byte{0x3Cu});
    fast_io::byte_iregion_view src_reg{par_src.data(), par_src.size()};
    fast_io::byte_ioregion_view dst_reg{par_dst.data(), par_dst.size()};
    auto const tx{io::rrtransmit(mnp::async(src_reg), mnp::parallel(pool, dst_reg)).get()};
    return (tx.transmitted == par_src.size()) ? 0 : 1;
}
</script>
`
});
