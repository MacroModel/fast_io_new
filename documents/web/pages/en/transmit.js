FIO.page('en', 'transmit', {
  title: 'transmit: 9-Way Cross-Model Transfer',
  lead: 'Zero-copy-friendly direct data transfer across every combination of Stream (S), Positioned (P), and Region (R) endpoints, with uniform Input-first parameter ordering, bounded _some / _all variants, and transparent async / parallel dispatch.',
  badges: [
    { kind: 'info', text: '3 × 3 = 9 Models' },
    { kind: 'ok', text: 'transmit / _some / _all' }
  ],
  html: String.raw`
<div class="callout note"><strong>Using fast_io in an app?</strong> See the User Guide: <a href="#/tut-copy">Fast Copying (transmit)</a></div>
<h2 id="overview">1. Architecture of Cross-Model Data Transfer</h2>
<p>Rather than forcing every copy through a buffered stream or intermediate userspace vector, <code>fast_io::io</code> provides a complete <strong>3 × 3 transfer matrix</strong> between all three I/O models (<a href="#/architecture">Architecture</a>):</p>
<ul>
  <li><strong>Stream (<code>S</code>)</strong>: sequential forward cursor (<code>stream_input_device</code> / <code>stream_output_device</code>). Supports zero-copy <code>transmit</code> until EOF, <code>transmit_some</code>, and exact-count <code>transmit_all</code>.</li>
  <li><strong>Positioned (<code>P</code>)</strong>: explicit signed file offset <code>intfpos_t</code> (<code>positioned_byte_input_device</code> / <code>positioned_byte_output_device</code>) using syscall-level positioned reads/writes without mutating kernel file cursor state.</li>
  <li><strong>Region (<code>R</code>)</strong>: explicit <code>std::size_t</code> offset within a bounded memory/mmap window (<code>region_byte_input_device</code> / <code>region_byte_output_device</code>).</li>
</ul>

<div class="callout warn">
  <p class="callout-title">Public <code>io::*transmit*</code> vs. Low-Level <code>operations::transmit_*</code> Argument Order</p>
  <p>Every public transfer function in <code>fast_io::io</code> (and C++20 module <a class="src" data-src="share/fast_io/fast_io_inc/io.inc" data-line="30">io.inc</a>) takes <strong>Input first, Output second</strong> (matching the function prefix, e.g. <code>sptransmit(in_s, out_p, out_offset)</code> transfers from <code>S</code> to <code>P</code>). By contrast, low-level implementation hooks in <code>fast_io::operations</code> (<code>transmit_until_eof(out, in)</code>, <code>transmit_some(out, in, count)</code>, <code>transmit_all(out, in, count)</code>) place <strong>Output first, Input second</strong> like other internal <code>operations::</code> primitives.</p>
</div>

<h2 id="interactive-matrix">2. Interactive 9-Way Transfer Explorer</h2>
<p>Select any source model (<code>S</code>, <code>P</code>, or <code>R</code>) and destination model (<code>S</code>, <code>P</code>, or <code>R</code>), or toggle <code>mnp::async</code> and <code>mnp::parallel</code>, to inspect the exact <code>fast_io::io</code> call signature and return type generated for that edge of the matrix.</p>
<div class="fio-widget" data-widget="spr-matrix" data-config='{"model":"stream","op":"transmit","dstModel":"region"}'></div>

<h2 id="transmit-result">3. Result Reporting: <code>transmit_result</code></h2>
<p>Every synchronous <code>transmit*</code> call (and every async <code>task&lt;transmit_result&gt;</code>) reports the total number of transferred units using a compact, overflow-aware wrapper defined in <a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/common.h" data-line="1118">common.h</a>.</p>

<h3 id="api-transmit-result"><code>fast_io::transmit_result</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
struct transmit_result
{
    ::fast_io::uintfpos_t transmitted{};

    inline constexpr bool is_overflowed() noexcept
    {
        constexpr auto mxval{::std::numeric_limits<::fast_io::uintfpos_t>::max()};
        return transmitted == mxval;
    }
};
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io</code>. Source: <a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/common.h" data-line="1118">common.h</a> (printable formatter at L1360).</p>
  <table class="params">
    <thead><tr><th>Member</th><th>Type</th><th>Meaning &amp; Semantics</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>transmitted</code></td><td><code>::fast_io::uintfpos_t</code></td><td>Total elements (stream units) or bytes (<code>P</code>/<code>R</code> models and <code>*_some</code>/<code>*_all</code>) successfully transferred to the destination.</td><td>Saturates at <code>std::numeric_limits&lt;uintfpos_t&gt;::max()</code> if an unbounded transfer exceeds representable range.</td></tr>
      <tr><td><code>is_overflowed()</code></td><td><code>constexpr bool noexcept</code></td><td>Returns <code>true</code> iff <code>transmitted</code> reached the saturated maximum sentinel.</td><td>Printable devices render <code>transmit_result</code> as decimal digits followed by <code>'+'</code> when <code>is_overflowed()</code> is <code>true</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Note:</strong> The synchronous <code>mnp::parallel</code> stream <code>io::transmit</code> specialization in <a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="12014">parallel/impl.h</a> returns <code>std::uintmax_t</code> directly, whereas cross-model parallel transmits and async tasks return <code>transmit_result</code>.</div>
</div>
</div>

<h2 id="stream-transmit">4. Stream-to-Stream Transfers (<code>S → S</code>)</h2>
<p>Stream-to-stream transfer bridges any compatible pair of sequential devices (<code>transfer_pair&lt;I, O&gt;</code>) directly through buffer-to-buffer forwarding, kernel splice/copy paths where available, or automatic codecvt/transcoder fusion. Unbounded <code>io::transmit</code> transfers matching-width elements until input EOF; bounded <code>io::transmit_some</code> and <code>io::transmit_all</code> transfer raw bytes via <code>operations::transmit_bytes_some</code> / <code>transmit_bytes_all</code>.</p>

<h3 id="api-stream-transmit"><code>io::transmit</code>, <code>io::transmit_some</code>, and <code>io::transmit_all</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Unbounded S -> S until EOF (include/fast_io_freestanding_impl/async/operations.h L2220)
template <typename I, typename O>
    requires(!contains_annotation<I>() && !contains_annotation<O>() &&
             !async::details::has_async_intent<I, O> && !details::has_parallel_intent<I, O> &&
             transfer_pair<I, O>)
inline constexpr transmit_result transmit(I &&in, O &&out);

// Bounded S -> S up to 'bytes' (include/fast_io_core_impl/operations/transmitimpl/models.h L894, L917)
template <::fast_io::stream_input_device InS, ::fast_io::stream_output_device OutS>
    requires(!async::details::has_async_intent<InS, OutS> && !details::has_parallel_intent<InS, OutS>)
inline constexpr ::fast_io::transmit_result transmit_some(InS &&in_s, OutS &&out_s,
                                                          ::std::uint_least64_t bytes);

template <::fast_io::stream_input_device InS, ::fast_io::stream_output_device OutS>
    requires(!async::details::has_async_intent<InS, OutS> && !details::has_parallel_intent<InS, OutS>)
inline constexpr ::fast_io::transmit_result transmit_all(InS &&in_s, OutS &&out_s,
                                                         ::std::uint_least64_t bytes);
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::io</code>. Sources: <code>transmit</code> in <a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2220">operations.h</a> (delegates to <a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/until_eof.h" data-line="342">until_eof.h</a>); <code>transmit_some</code> / <code>transmit_all</code> in <a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="894">models.h</a> (<a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/bytes_some.h" data-line="189">bytes_some.h</a>, <a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/bytes_all.h" data-line="104">bytes_all.h</a>).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td><code>in</code> / <code>in_s</code></td><td><code>I&amp;&amp;</code> / <code>stream_input_device</code></td><td>Source sequential stream.</td><td><code>transmit</code> matches equal element width (or fused transcoders); <code>transmit_some</code>/<code>_all</code> operate in bytes.</td></tr>
      <tr><td><code>out</code> / <code>out_s</code></td><td><code>O&amp;&amp;</code> / <code>stream_output_device</code></td><td>Destination sequential stream.</td><td><code>io::transmit</code> wraps <code>out</code> in <code>basic_output_operation_guard</code> so owning temporaries flush/finish cleanly on success.</td></tr>
      <tr><td><code>bytes</code></td><td><code>std::uint_least64_t</code></td><td>Maximum (<code>transmit_some</code>) or exact required (<code>transmit_all</code>) byte count.</td><td><code>transmit_some</code> stops peacefully at EOF; <code>transmit_all</code> fails if fewer than <code>bytes</code> exist.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>fast_io::transmit_result</code> containing the total units/bytes transferred.</div>
  <div class="throws"><strong>Throws:</strong> <code>fast_io::error</code> (or Herbceptions <code>std::error</code>) on I/O failure; <code>transmit_all</code> additionally throws <code>parse_code::end_of_file</code> if input reaches EOF before <code>bytes</code> bytes are copied.</div>
</div>
</div>

<h2 id="nine-way-matrix">5. Full 9-Way Cross-Model Matrix (<code>S</code> / <code>P</code> / <code>R</code>)</h2>
<p>Every non-<code>S→S</code> edge in <a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="939">models.h</a> encodes source and destination models in a two-letter prefix (<code>sp</code>, <code>sr</code>, <code>ps</code>, <code>pp</code>, <code>pr</code>, <code>rs</code>, <code>rp</code>, <code>rr</code>). All overloads enforce <code>!has_async_intent&lt;In, Out&gt; &amp;&amp; !has_parallel_intent&lt;In, Out&gt;</code> so async and parallel handles route cleanly without ambiguity:</p>

<div class="table-wrap">
  <table>
    <thead><tr><th>Pair</th><th>Unbounded / To-Limit</th><th>2-Arg / 3-Arg Shorthands</th><th>Bounded <code>_some</code> &amp; <code>_all</code></th><th>Count Type</th></tr></thead>
    <tbody>
      <tr><td><code>S → S</code></td><td><code>transmit(in, out)</code></td><td>—</td><td><code>transmit_some</code> / <code>transmit_all</code></td><td><code>uint_least64_t</code></td></tr>
      <tr><td><code>S → P</code></td><td><code>sptransmit(in_s, out_p, out_pos = 0)</code></td><td>Also <code>(in_s, out_p, out_off, out_sdir)</code></td><td><code>sptransmit_some</code> / <code>sptransmit_all</code></td><td><code>uint_least64_t</code></td></tr>
      <tr><td><code>S → R</code></td><td><code>srtransmit(in_s, out_r, out_pos = 0u)</code></td><td>Also <code>(in_s, out_r, out_off, out_sdir)</code></td><td><code>srtransmit_some</code> / <code>srtransmit_all</code></td><td><code>std::size_t</code></td></tr>
      <tr><td><code>P → S</code></td><td><code>pstransmit(in_p, in_pos, out_s)</code></td><td>2-arg (<code>0</code>) &amp; <code>(in_p, in_off, in_sdir, out_s)</code></td><td><code>pstransmit_some</code> / <code>pstransmit_all</code></td><td><code>uint_least64_t</code></td></tr>
      <tr><td><code>P → P</code></td><td><code>pptransmit(in_p, in_pos, out_p, out_pos = 0)</code></td><td>2-/3-arg + <code>(Off, Anchor)</code> on either/both sides</td><td><code>pptransmit_some</code> / <code>pptransmit_all</code></td><td><code>uint_least64_t</code></td></tr>
      <tr><td><code>P → R</code></td><td><code>prtransmit(in_p, in_pos, out_r, out_pos = 0u)</code></td><td>2-/3-arg + <code>(Off, Anchor)</code> on either/both sides</td><td><code>prtransmit_some</code> / <code>prtransmit_all</code></td><td><code>std::size_t</code></td></tr>
      <tr><td><code>R → S</code></td><td><code>rstransmit(in_r, in_pos, out_s)</code></td><td>2-arg (<code>0u</code>) &amp; <code>(in_r, in_off, in_sdir, out_s)</code></td><td><code>rstransmit_some</code> / <code>rstransmit_all</code></td><td><code>std::size_t</code></td></tr>
      <tr><td><code>R → P</code></td><td><code>rptransmit(in_r, in_pos, out_p, out_pos = 0)</code></td><td>2-/3-arg + <code>(Off, Anchor)</code> on either/both sides</td><td><code>rptransmit_some</code> / <code>rptransmit_all</code></td><td><code>std::size_t</code></td></tr>
      <tr><td><code>R → R</code></td><td><code>rrtransmit(in_r, in_pos, out_r, out_pos = 0u)</code></td><td>2-arg, <code>(in_r, out_r, out_pos)</code>, + <code>(Off, Anchor)</code></td><td><code>rrtransmit_some</code> / <code>rrtransmit_all</code> (+ 3-arg)</td><td><code>std::size_t</code></td></tr>
    </tbody>
  </table>
</div>

<h3 id="api-s-to-pr">From Stream: <code>sptransmit*</code> and <code>srtransmit*</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// S -> P (models.h: integer / fpos / mnp::{beg,cur,end} or (out_off, out_sdir))
template <stream_input_device InS, positioned_byte_output_device OutP, fast_io::positioned_coordinate OutPos>
inline constexpr transmit_result sptransmit(InS &&in_s, OutP &&out_p, OutPos out_pos);
template <stream_input_device InS, positioned_byte_output_device OutP>
inline constexpr transmit_result sptransmit(InS &&in_s, OutP &&out_p); // out_offset = 0
template <stream_input_device InS, positioned_byte_output_device OutP, typename OutOff, typename OutAnchor>
    requires(fast_io::positioned_seekdir_anchor<OutOff, OutAnchor>)
inline constexpr transmit_result sptransmit(InS &&in_s, OutP &&out_p, OutOff out_off, OutAnchor out_sdir);

template <stream_input_device InS, positioned_byte_output_device OutP, fast_io::positioned_coordinate OutPos>
inline constexpr transmit_result sptransmit_some(InS &&in_s, OutP &&out_p, OutPos out_pos, std::uint_least64_t bytes);
template <stream_input_device InS, positioned_byte_output_device OutP, typename OutOff, typename OutAnchor>
    requires(fast_io::positioned_seekdir_anchor<OutOff, OutAnchor>)
inline constexpr transmit_result sptransmit_some(InS &&in_s, OutP &&out_p, OutOff out_off, OutAnchor out_sdir, std::uint_least64_t bytes);

template <stream_input_device InS, positioned_byte_output_device OutP, fast_io::positioned_coordinate OutPos>
inline constexpr transmit_result sptransmit_all(InS &&in_s, OutP &&out_p, OutPos out_pos, std::uint_least64_t bytes);
template <stream_input_device InS, positioned_byte_output_device OutP, typename OutOff, typename OutAnchor>
    requires(fast_io::positioned_seekdir_anchor<OutOff, OutAnchor>)
inline constexpr transmit_result sptransmit_all(InS &&in_s, OutP &&out_p, OutOff out_off, OutAnchor out_sdir, std::uint_least64_t bytes);

// S -> R (models.h: integer / fpos / mnp::{beg,end} or (out_off, out_sdir); cur ill-formed)
template <stream_input_device InS, region_byte_output_device OutR, fast_io::region_coordinate OutPos>
inline constexpr transmit_result srtransmit(InS &&in_s, OutR &&out_r, OutPos out_pos);
template <stream_input_device InS, region_byte_output_device OutR>
inline constexpr transmit_result srtransmit(InS &&in_s, OutR &&out_r); // out_offset = 0u
template <stream_input_device InS, region_byte_output_device OutR, typename OutOff, typename OutAnchor>
    requires(fast_io::region_seekdir_anchor<OutOff, OutAnchor>)
inline constexpr transmit_result srtransmit(InS &&in_s, OutR &&out_r, OutOff out_off, OutAnchor out_sdir);

template <stream_input_device InS, region_byte_output_device OutR, fast_io::region_coordinate OutPos>
inline constexpr transmit_result srtransmit_some(InS &&in_s, OutR &&out_r, OutPos out_pos, std::size_t bytes);
template <stream_input_device InS, region_byte_output_device OutR, typename OutOff, typename OutAnchor>
    requires(fast_io::region_seekdir_anchor<OutOff, OutAnchor>)
inline constexpr transmit_result srtransmit_some(InS &&in_s, OutR &&out_r, OutOff out_off, OutAnchor out_sdir, std::size_t bytes);

template <stream_input_device InS, region_byte_output_device OutR, fast_io::region_coordinate OutPos>
inline constexpr transmit_result srtransmit_all(InS &&in_s, OutR &&out_r, OutPos out_pos, std::size_t bytes);
template <stream_input_device InS, region_byte_output_device OutR, typename OutOff, typename OutAnchor>
    requires(fast_io::region_seekdir_anchor<OutOff, OutAnchor>)
inline constexpr transmit_result srtransmit_all(InS &&in_s, OutR &&out_r, OutOff out_off, OutAnchor out_sdir, std::size_t bytes);
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::io</code>. Source: <a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="999">models.h</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td><code>in_s</code></td><td><code>stream_input_device</code></td><td>Source stream to drain sequentially.</td><td>For <code>srtransmit</code>, reading stops at EOF or when the remaining region window <code>[resolved_out_offset, size)</code> fills.</td></tr>
      <tr><td><code>out_p</code> / <code>out_r</code></td><td><code>positioned_byte_output_device</code> / <code>region_byte_output_device</code></td><td>Positioned file or bounded memory/mmap region destination.</td><td>Destination must accept raw byte writes.</td></tr>
      <tr><td><code>out_pos / out_off, out_sdir</code></td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> or <code>(Off, seekdir/Anchor)</code></td><td>Destination coordinate: <code>beg</code>/<code>cur</code>/<code>end</code> on <code>P</code>; <code>beg</code>/<code>end</code> only on <code>R</code> (<code>cur</code> rejected).</td><td>Defaults to <code>0</code> / <code>0u</code> on 2-arg unbounded overloads; required on <code>_some</code> and <code>_all</code>.</td></tr>
      <tr><td><code>bytes</code></td><td><code>std::uint_least64_t</code> (<code>S→P</code>) / <code>std::size_t</code> (<code>S→R</code>)</td><td>Byte budget for <code>_some</code> (upper bound) or <code>_all</code> (exact count).</td><td><code>srtransmit_all</code> also fails if resolved <code>out_offset + bytes</code> exceeds destination region capacity.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>fast_io::transmit_result</code> recording total bytes written.</div>
  <div class="throws"><strong>Throws:</strong> <code>fast_io::error</code> on stream/device error, invalid resolved coordinate, out-of-bounds region capacity on <code>_all</code>, or premature EOF on <code>_all</code>.</div>
</div>
</div>

<h3 id="api-p-to-spr">From Positioned: <code>pstransmit*</code>, <code>pptransmit*</code>, and <code>prtransmit*</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// P -> S (models.h: Pos or (in_off, in_sdir); 2-arg form defaults in_pos = 0)
template <positioned_byte_input_device InP, fast_io::positioned_coordinate InPos, stream_output_device OutS>
inline constexpr transmit_result pstransmit(InP &&in_p, InPos in_pos, OutS &&out_s);
template <positioned_byte_input_device InP, stream_output_device OutS>
inline constexpr transmit_result pstransmit(InP &&in_p, OutS &&out_s);
template <positioned_byte_input_device InP, typename InOff, typename InAnchor, stream_output_device OutS>
    requires(fast_io::positioned_seekdir_anchor<InOff, InAnchor>)
inline constexpr transmit_result pstransmit(InP &&in_p, InOff in_off, InAnchor in_sdir, OutS &&out_s);
// _some / _all accept (in_p, in_pos, out_s, bytes) or (in_p, in_off, in_sdir, out_s, bytes)

// P -> P (models.h: either or both endpoints accept Pos or (Off, Anchor))
template <positioned_byte_input_device InP, fast_io::positioned_coordinate InPos,
          positioned_byte_output_device OutP, fast_io::positioned_coordinate OutPos>
inline constexpr transmit_result pptransmit(InP &&in_p, InPos in_pos, OutP &&out_p, OutPos out_pos);
template <positioned_byte_input_device InP, positioned_byte_output_device OutP>
inline constexpr transmit_result pptransmit(InP &&in_p, OutP &&out_p); // 0 -> 0 (+ 3-arg defaults)
// Plus (Off, Anchor) on in_p, out_p, or both across pptransmit / _some / _all

// P -> R (models.h: P accepts beg/cur/end; R accepts beg/end only)
template <positioned_byte_input_device InP, fast_io::positioned_coordinate InPos,
          region_byte_output_device OutR, fast_io::region_coordinate OutPos>
inline constexpr transmit_result prtransmit(InP &&in_p, InPos in_pos, OutR &&out_r, OutPos out_pos);
template <positioned_byte_input_device InP, region_byte_output_device OutR>
inline constexpr transmit_result prtransmit(InP &&in_p, OutR &&out_r); // 0 -> 0u (+ 3-arg defaults)
// Plus (Off, Anchor) on in_p, out_r, or both across prtransmit / _some / _all
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::io</code>. Source: <a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="1148">models.h</a>. Positioned reads never modify the underlying file's sequential cursor.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td><code>in_p</code></td><td><code>positioned_byte_input_device</code></td><td>Source file/device supporting positioned reads.</td><td>2-arg and 3-arg <code>(in_p, out, out_pos)</code> overloads default <code>in_pos</code> to <code>0</code>.</td></tr>
      <tr><td><code>in_pos / in_off, in_sdir</code></td><td><code>positioned_coordinate</code> or <code>(Off, seekdir/Anchor)</code></td><td>Source coordinate inside <code>in_p</code> (<code>beg</code>/<code>cur</code>/<code>end</code>).</td><td>Required on explicit-source, <code>_some</code>, and <code>_all</code> overloads.</td></tr>
      <tr><td><code>out_s</code> / <code>out_p</code> / <code>out_r</code></td><td><code>stream</code> / <code>positioned</code> / <code>region</code> byte output</td><td>Destination endpoint.</td><td>For <code>P→P</code> and <code>P→R</code>, omitting <code>out_pos</code> defaults destination coordinate to <code>0</code> / <code>0u</code>.</td></tr>
      <tr><td><code>out_pos / out_off, out_sdir</code></td><td><code>positioned_coordinate</code> (<code>P</code>) / <code>region_coordinate</code> (<code>R</code>) or <code>(Off, Anchor)</code></td><td>Destination coordinate (<code>cur</code> allowed on <code>P</code>, ill-formed on <code>R</code>).</td><td>Explicit on both 4-arg+ unbounded and all <code>_some</code>/<code>_all</code> overloads.</td></tr>
      <tr><td><code>bytes</code></td><td><code>std::uint_least64_t</code> / <code>std::size_t</code></td><td>Max (<code>_some</code>) or exact (<code>_all</code>) byte transfer count.</td><td><code>prtransmit_all</code> verifies both input availability and resolved destination region bounds.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>fast_io::transmit_result</code>.</div>
  <div class="throws"><strong>Throws:</strong> <code>fast_io::error</code> on OS I/O error, invalid resolved coordinate, region capacity violation, or premature EOF in <code>_all</code>.</div>
</div>
</div>

<h3 id="api-r-to-spr">From Region: <code>rstransmit*</code>, <code>rptransmit*</code>, and <code>rrtransmit*</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// R -> S (models.h: Pos or (in_off, in_sdir) with beg/end; cur ill-formed)
template <region_byte_input_device InR, fast_io::region_coordinate InPos, stream_output_device OutS>
inline constexpr transmit_result rstransmit(InR &&in_r, InPos in_pos, OutS &&out_s);
template <region_byte_input_device InR, stream_output_device OutS>
inline constexpr transmit_result rstransmit(InR &&in_r, OutS &&out_s); // in_offset = 0u
template <region_byte_input_device InR, typename InOff, typename InAnchor, stream_output_device OutS>
    requires(fast_io::region_seekdir_anchor<InOff, InAnchor>)
inline constexpr transmit_result rstransmit(InR &&in_r, InOff in_off, InAnchor in_sdir, OutS &&out_s);
// _some / _all accept (in_r, in_pos, out_s, bytes) or (in_r, in_off, in_sdir, out_s, bytes)

// R -> P (models.h: R accepts beg/end; P accepts beg/cur/end)
template <region_byte_input_device InR, fast_io::region_coordinate InPos,
          positioned_byte_output_device OutP, fast_io::positioned_coordinate OutPos>
inline constexpr transmit_result rptransmit(InR &&in_r, InPos in_pos, OutP &&out_p, OutPos out_pos);
template <region_byte_input_device InR, positioned_byte_output_device OutP>
inline constexpr transmit_result rptransmit(InR &&in_r, OutP &&out_p); // 0u -> 0 (+ 3-arg defaults)
// Plus (Off, Anchor) on in_r, out_p, or both across rptransmit / _some / _all

// R -> R (models.h: both sides accept Pos or (Off, Anchor) with beg/end; keeps 2/3-arg shorthands)
template <region_byte_input_device InR, fast_io::region_coordinate InPos,
          region_byte_output_device OutR, fast_io::region_coordinate OutPos>
inline constexpr transmit_result rrtransmit(InR &&in_r, InPos in_pos, OutR &&out_r, OutPos out_pos);
template <region_byte_input_device InR, region_byte_output_device OutR>
inline constexpr transmit_result rrtransmit(InR &&in_r, OutR &&out_r); // 0u -> 0u
template <region_byte_input_device InR, region_byte_output_device OutR, fast_io::region_coordinate OutPos>
inline constexpr transmit_result rrtransmit(InR &&in_r, OutR &&out_r, OutPos out_pos); // in_offset = 0u
// Plus _some / _all 3-arg (in_r, out_r, bytes), 4-arg/5-arg explicit Pos, and (Off, Anchor) variants
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::io</code>. Source: <a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="1657">models.h</a>. Notice <code>rrtransmit*</code> additionally supplies 3-argument forms <code>(in_r, out_r, out_pos)</code> / <code>(in_r, out_r, out_off, out_sdir)</code> / <code>(in_r, out_r, bytes)</code> so whole-region copies do not have to spell <code>0u, 0u</code> explicitly.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td><code>in_r</code></td><td><code>region_byte_input_device</code></td><td>Source bounded memory/mmap region.</td><td>Readable range is <code>[resolved_in_offset, region_size)</code>.</td></tr>
      <tr><td><code>in_pos / in_off, in_sdir</code></td><td><code>region_coordinate</code> or <code>(Off, seekdir/Anchor)</code></td><td>Source coordinate inside <code>in_r</code> (<code>beg</code> or non-positive <code>end</code>; <code>cur</code> ill-formed).</td><td>Omitted on 2-arg/3-arg shorthands (defaults to <code>0u</code>).</td></tr>
      <tr><td><code>out_s</code> / <code>out_p</code> / <code>out_r</code></td><td><code>stream</code> / <code>positioned</code> / <code>region</code> byte output</td><td>Destination endpoint.</td><td><code>rrtransmit</code> transfers <code>min(remaining_src, remaining_dst)</code> bytes without overflowing <code>out_r</code>.</td></tr>
      <tr><td><code>out_pos / out_off, out_sdir</code></td><td><code>positioned_coordinate</code> (<code>P</code>) / <code>region_coordinate</code> (<code>R</code>) or <code>(Off, Anchor)</code></td><td>Destination coordinate (<code>cur</code> allowed on <code>P</code>, ill-formed on <code>R</code>).</td><td>Defaults to <code>0</code> / <code>0u</code> on 2-arg and 3-arg forms where omitted.</td></tr>
      <tr><td><code>bytes</code></td><td><code>std::size_t</code></td><td>Byte limit (<code>_some</code>) or exact required byte count (<code>_all</code>).</td><td><code>_all</code> fails if source remaining bytes (or destination region space for <code>R→R</code>) is strictly less than <code>bytes</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>fast_io::transmit_result</code>.</div>
  <div class="throws"><strong>Throws:</strong> <code>fast_io::error</code> if destination write fails or <code>_all</code> cannot satisfy <code>bytes</code>.</div>
</div>
</div>

<h2 id="indicators">6. Async, Parallel &amp; Transcoder Fusion</h2>
<p>All 9 transfer edges scale uniformly across execution models by wrapping either or both endpoints with <code>mnp::async</code> (<a href="#/sync-async">Sync &amp; Async</a>) or <code>mnp::parallel</code> (<a href="#/parallel">Parallel</a>):</p>
<ul>
  <li><strong>Asynchronous <code>io::transmit</code> &amp; 9-way coroutines</strong>: Wrapping endpoints with <code>mnp::async</code> dispatches to <a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2277">operations.h</a> (<code>S→S</code>) and <a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="4400">positioned_region.h</a> (all 9 cross-model pairs returning <code>task&lt;transmit_result&gt;</code>; <code>rrtransmit*</code> uses <code>auto</code> coroutine deduction).</li>
  <li><strong>Transcoder fusion</strong>: As shown in <a class="src" data-src="examples/0044.async/transmit.cc" data-line="1">examples/0044.async/transmit.cc</a>, chaining <code>make_itranscoder</code> and <code>make_otranscoder</code> into <code>io::transmit(mnp::async(in), mnp::async(std::move(out)))</code> fuses transcoding into the streaming transfer loop.</li>
  <li><strong>Parallel &amp; Hybrid Async × Parallel</strong>: Wrapping region/positioned endpoints with <code>mnp::parallel(pool, dev)</code> invokes <a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="12014">parallel/impl.h</a>; combining <code>mnp::async</code> on one side and <code>mnp::parallel</code> on the other invokes <a class="src" data-src="include/fast_io_hosted/async/parallel_coro.h" data-line="1910">parallel_coro.h</a> (returning <code>task&lt;transmit_result&gt;</code>).</li>
</ul>

<h2 id="examples">7. Compiled Examples</h2>
<p>Existing repository reference examples: <a class="src" data-src="examples/0012.transmit/transmit.cc" data-line="1">0012.transmit/transmit.cc</a> (basic stream transfer) and <a class="src" data-src="examples/0044.async/transmit.cc" data-line="1">0044.async/transmit.cc</a> (async stream + transcoder fusion). Below is a complete self-contained C++26 program exercising all 9 models (<code>S→S</code> through <code>R→R</code>, plus hybrid <code>async × parallel</code> <code>rrtransmit</code>) compiled and run with GCC 15.2.0:</p>

<script type="text/x-code" data-lang="cpp" data-title="9-way cross-model transfer + async×parallel verification (C++26)">
#include <array>
#include <cstddef>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

int main()
{
    namespace io = fast_io::io;
    namespace mnp = fast_io::mnp;

    char const src_txt[]{"0123456789ABCDEF"};
    // 1. S -> S: transmit_some, transmit_all, transmit (until EOF)
    {
        fast_io::ibuffer_view in_s{src_txt, src_txt + 16};
        char out_buf[32]{};
        fast_io::obuffer_view out_s{out_buf, out_buf + sizeof(out_buf)};
        auto r_some = io::transmit_some(in_s, out_s, 4);
        auto r_all  = io::transmit_all(in_s, out_s, 6);
        auto r_eof  = io::transmit(in_s, out_s);
        io::println("SS: some=", r_some, " all=", r_all, " eof=", r_eof,
                    " out=", std::string_view{out_buf, 16});
    }

    // 2-9. Cross-model matrix (S->P, S->R, P->S, P->P, P->R, R->S, R->P, R->R)
    fast_io::native_file p1{fast_io::io_temp};
    fast_io::native_file p2{fast_io::io_temp};
    std::array<char, 16> r1{}, r2{};
    fast_io::ioregion_view reg1{r1.data(), r1.size()};
    fast_io::ioregion_view reg2{r2.data(), r2.size()};

    fast_io::ibuffer_view in_sp{src_txt, src_txt + 16};
    auto sp = io::sptransmit(in_sp, p1, 0);

    fast_io::ibuffer_view in_sr{src_txt, src_txt + 16};
    auto sr = io::srtransmit_all(in_sr, reg1, 0u, 16u);

    char ps_buf[16]{};
    fast_io::obuffer_view out_ps{ps_buf, ps_buf + 16};
    auto ps = io::pstransmit_some(p1, 4, out_ps, 8);

    auto pp = io::pptransmit_all(p1, 0, p2, 0, 16);
    auto pr = io::prtransmit_all(p2, 2, reg2, 0u, 8u);

    char rs_buf[16]{};
    fast_io::obuffer_view out_rs{rs_buf, rs_buf + 16};
    auto rs = io::rstransmit(reg1, 8u, out_rs);

    auto rp = io::rptransmit_some(reg1, 0u, p2, 32, 6);

    std::array<std::byte, 4096> big_src{}, big_dst{};
    big_src.fill(std::byte{0x5Au});
    fast_io::byte_iregion_view bsrc{big_src.data(), big_src.size()};
    fast_io::byte_ioregion_view bdst{big_dst.data(), big_dst.size()};
    fast_io::parallel::work_stealing_pool pool{2u};
    auto rr_sync = io::rrtransmit_all(reg1, 0u, reg2, 8u, 8u);
    auto rr_ap   = io::rrtransmit(mnp::async(bsrc), mnp::parallel(pool, bdst)).get();

    io::println("SP=", sp, " SR=", sr, " PS=", ps, " PP=", pp);
    io::println("PR=", pr, " RS=", rs, " RP=", rp, " RR_sync=", rr_sync, " RR_ap=", rr_ap);
    io::println("overflowed=", rr_ap.is_overflowed(), " rs_out=", std::string_view{rs_buf, 8});
}
</script>
<script type="text/x-code" data-lang="text" data-title="Observed output (g++ 15.2.0 -std=c++26 -O2)">
SS: some=4 all=6 eof=6 out=0123456789ABCDEF
SP=16 SR=16 PS=8 PP=16
PR=8 RS=8 RP=6 RR_sync=8 RR_ap=4096
overflowed=0 rs_out=89ABCDEF
</script>
`
});
