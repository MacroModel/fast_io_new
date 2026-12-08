FIO.page('en', 'region', {
  title: 'R · Region Semantics (rprint / rscan / subregion)',
  lead: 'Strictly bounded [0, region_size) memory, mapped-file, and file-window I/O: zero implicit growth, overflow-checked offset arithmetic, zero-copy contiguous paths, and lock-free disjoint subregions.',
  badges: [
    { kind: 'layer-region', text: 'R · Region' },
    { kind: 'ok', text: 'Bounded [0, size)' }
  ],
  html: String.raw`
<div class="callout note"><strong>Using fast_io in an app?</strong> See the User Guide: <a href="#/tut-memory">Memory Buffers &amp; Regions</a></div>
<h2 id="bounded-extent">1. Strictly Bounded <code>[0, region_size)</code> Windows &amp; Overflow Semantics</h2>
<p>Unlike Stream (implicit <span class="math">σ</span>) and Positioned (unbounded file extension), a <strong>Region (R)</strong> endpoint represents a finite byte extent <code>[0, region_size)</code> queried in <code>noexcept</code> time via <code>region_size_define(r)</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="464">region_io.h</a>). Region views carry <strong>no</strong> <code>curr_ptr</code> and enforce three invariants across <a class="src" data-src="include/fast_io_core_impl/region_view.h" data-line="63">region_view.h</a> and <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="14">operations/region/impl.h</a>:</p>
<ul>
  <li><strong>Overflow-checked arithmetic</strong>: every offset, <code>offset + len</code>, <code>count * sizeof(Elem)</code> (<code>region_checked_mul</code>), scatter sum (<code>region_checked_scatter_total</code>), and pointer advance (<code>region_pointer_add_valid</code>) is checked before reading, writing, or issuing syscalls.</li>
  <li><strong>Zero implicit growth</strong>: <code>rprint</code>, <code>rwrite_all</code>, <code>rfill</code>, and <code>srtransmit</code> never write past <code>region_size()</code> and never extend an underlying file.</li>
  <li><strong>Synchronous vs. <code>mnp::tx::atomic_record</code> overflow</strong>:
    <ul>
      <li>Unwrapped <code>io::rprint</code> first attempts the zero-copy fast path (<code>try_rprint_direct_contiguous</code>) if the semantic upper bound fits; if it falls back to <code>bounded_region_output_sink</code> (<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="2909">impl.h</a>), prefix bytes up to <code>region_size</code> may be clamped into the buffer before throwing <code>parse_code::overflow</code> (<code>std::parse_errc::overflow</code> under <code>-fherbceptions</code>).</li>
      <li>Wrapping with <code>mnp::tx::atomic_record(reg)</code> routes through <code>rprint_tx_endpoint_impl</code> (<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="1683">transactional/impl.h</a>), which either proves fit up front or stages dynamic output off-region, throwing <code>parse_code::overflow</code> with <strong>zero dirty bytes</strong> in the target.</li>
      <li><code>rread_some</code> and <code>rwrite_some</code> safely clamp to <code>region_size - offset</code> without throwing on short tails, whereas <code>rread_all</code>, <code>rwrite_all</code>, <code>rfill</code>, and <code>subregion</code> reject out-of-range extents immediately without touching canary bytes.</li>
    </ul>
  </li>
</ul>

<h2 id="region-concepts">2. Region Concepts, Cache Policy &amp; Padding</h2>
<p>In <a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="463">region_io.h</a>, Region devices decouple finite bounds from contiguous memory ownership, exposing orthogonal capabilities for SIMD padding, non-temporal streaming thresholds, sub-slicing, and commit:</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Concept / Struct</th><th>Header</th><th>Requirement &amp; Capability</th></tr></thead>
  <tbody>
    <tr><td><code>region_size_measurable</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="464">region_io.h</a></td><td><code>region_size_define(r)</code> returns <code>std::size_t</code> <code>noexcept</code> (and <code>throws(false)</code> under Herbceptions).</td></tr>
    <tr><td><code>contiguous_input_region</code> / <code>contiguous_output_region</code> / <code>contiguous_io_region</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="470">region_io.h</a></td><td>Exposes <code>region_input_data_define</code> / <code>region_output_data_define</code> pointers, unlocking zero-copy <code>rprint</code>, SWAR <code>rscan</code>, and <code>direct_transcodable_region_pair</code>.</td></tr>
    <tr><td><code>region_input_device</code> / <code>region_output_device</code> / <code>region_io_device</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="487">region_io.h</a></td><td>Either contiguous region OR non-contiguous ADL byte-region operations (<code>region_read_*</code> / <code>region_write_*</code>, e.g., <code>basic_file_region</code>).</td></tr>
    <tr><td><code>padded_input_region</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="502">region_io.h</a></td><td>Reports readable tail padding (<code>region_input_padding_define</code> / <code>contiguous_range_padding_size</code>) for speculative SIMD/SWAR loads without altering logical EOF.</td></tr>
    <tr><td><code>cache_temporal_output_region</code> &amp; <code>region_cache_policy</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="30">region_io.h</a></td><td>Configures <code>non_temporal_store_threshold</code> (default 16 MiB), <code>parallel_grain_alignment</code> (2 MiB), and <code>shared_file_mapping</code> for <code>rfill</code> / <code>mnp::parallel_streaming</code>.</td></tr>
    <tr><td><code>sliceable_input_region</code> / <code>sliceable_output_region</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="530">region_io.h</a></td><td>Supports checked sub-window derivation via <code>region_subregion_define(r, off, len)</code>.</td></tr>
    <tr><td><code>commit_capable_region</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="524">region_io.h</a></td><td>Exposes <code>region_commit_define(r, committed_bytes)</code> to publish final length (e.g., <code>region_file_writer</code> classes).</td></tr>
    <tr><td><code>direct_transcodable_region_pair</code></td><td><a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="634">region_io.h</a></td><td>Contiguous input + contiguous output + <code>bounded_transcoder</code>; enables 0-staging pointer-to-pointer transcode in <code>rtranscode</code>.</td></tr>
    <tr><td><code>region_transcode_result</code></td><td><a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="26">impl.h</a></td><td>Struct <code>{ size_t in_consumed; size_t out_written; size_t new_in_offset; size_t new_out_offset; }</code>.</td></tr>
  </tbody>
</table>
</div>

<h2 id="views-and-files">3. Memory Views &amp; Hosted File-Backed Region Adapters</h2>
<p><code>fast_io</code> provides lightweight memory Region views in core headers and real hosted file-backed Region adapters in <a class="src" data-src="include/fast_io_hosted/file_loaders/file_region.h" data-line="227">file_region.h</a> and <a class="src" data-src="include/fast_io_hosted/file_loaders/region_file_writer.h" data-line="21">region_file_writer.h</a>:</p>
<ul>
  <li><strong>In-memory views</strong> (<a class="src" data-src="include/fast_io_core_impl/region_view.h" data-line="82">region_view.h</a>): <code>basic_iregion_view&lt;Val&gt;</code>, <code>basic_padded_iregion_view&lt;Val&gt;</code>, <code>basic_oregion_view&lt;Val&gt;</code>, and <code>basic_ioregion_view&lt;Val&gt;</code> (with aliases <code>iregion_view</code>, <code>oregion_view</code>, <code>ioregion_view</code>, <code>padded_iregion_view</code>, <code>byte_*region_view</code>, and <code>w</code>/<code>u8</code>/<code>u16</code>/<code>u32</code> variants).</li>
  <li><strong>Non-contiguous file windows</strong> (<a class="src" data-src="include/fast_io_hosted/file_loaders/file_region.h" data-line="227">file_region.h</a>): <code>basic_file_region&lt;Obs, Readable, Writable&gt;</code> (aliases <code>basic_file_iregion</code>, <code>basic_file_oregion</code>, <code>basic_file_ioregion</code>) wraps <code>{obs, base_offset, length_bytes}</code>. It deliberately does <em>not</em> satisfy <code>contiguous_*_region</code> or <code>stream_*_device</code>; every <code>rread</code>/<code>rwrite</code> translates offsets safely inside <code>[0, length_bytes)</code> without extending the file.
    <ul>
      <li><code>operations::iregion/oregion/ioregion(dev, base_offset, length_bytes)</code> validates that <code>[base_offset, base_offset + length_bytes)</code> lies inside the existing file size (throwing <code>parse_code::overflow</code> otherwise).</li>
      <li><code>operations::establish_file_region(dev, base_offset, length_bytes)</code> explicitly extends the file via <code>truncate</code> if needed before returning a bounded <code>basic_file_ioregion</code> or <code>basic_file_oregion</code> (<a class="src" data-src="include/fast_io_hosted/file_loaders/file_region.h" data-line="413">file_region.h</a>).</li>
    </ul>
  </li>
  <li><strong>Mapped loaders &amp; commit-capable writers</strong>: <code>posix_file_loader</code> / <code>win32_family_file_loader</code> / <code>nt_family_file_loader</code> / <code>allocation_file_loader</code> satisfy <code>padded_input_region</code> + <code>sliceable_input_region</code> (<a class="src" data-src="include/fast_io_hosted/file_loaders/posix_file_loader.h" data-line="612">posix_file_loader.h</a>); <code>allocation_region_file_writer</code>, <code>posix_region_file_writer</code>, <code>nt_region_file_writer</code>, and <code>zw_region_file_writer</code> satisfy <code>contiguous_io_region</code> + <code>commit_capable_region</code> (<a class="src" data-src="include/fast_io_hosted/file_loaders/region_file_writer.h" data-line="1268">region_file_writer.h</a>).</li>
</ul>

<h2 id="interactive-spr">4. Interactive S · P · R Explorer</h2>
<p>Try overflowing <code>regCap</code> with and without <code>tx::atomic_record</code> toggled on to compare clamped partial failure vs. all-or-nothing rollback (0 dirty bytes):</p>
<div class="fio-widget" data-widget="spr-matrix" data-config='{"model":"region","op":"print","offset":4,"regCap":24}'></div>

<h2 id="api-reference">5. Complete Region API &amp; Parameter Reference</h2>

<h3 id="api-views-factories">5.1 Views, File Regions &amp; Subregion Factories</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
// Memory region factories (include/fast_io_core_impl/region_view.h)
auto iregion(Ptr first, Ptr last);
auto iregion(Ptr data, std::size_t count);
auto iregion(Range const &range);
auto padded_iregion(Ptr data, std::size_t count, std::size_t tail_padding_elems);
auto oregion(Ptr first_or_data, Ptr_or_count);
auto oregion(Range &range);
auto ioregion(Ptr first_or_data, Ptr_or_count);
auto ioregion(Range &range);

// Hosted file region factories (include/fast_io_hosted/file_loaders/file_region.h)
auto iregion(Dev &&dev, std::uint_least64_t base_offset, std::size_t length_bytes);
auto oregion(Dev &&dev, std::uint_least64_t base_offset, std::size_t length_bytes);
auto ioregion(Dev &&dev, std::uint_least64_t base_offset, std::size_t length_bytes);
auto establish_file_region(Dev &&dev, std::uint_least64_t base_offset, std::size_t length_bytes);

// Checked slicing (view members also accept Pos, (Off, Anchor, len), and (Off, len, Anchor))
decltype(auto) subregion(Reg &&reg, Pos byte_pos, std::size_t byte_length);
auto reg.subregion(Off byte_off, Anchor sdir, std::size_t byte_length) const; // seek_beg or seek_end only
auto reg.subregion(Off byte_off, std::size_t byte_length, Anchor sdir) const;
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::operations</code> (views also provide member <code>.subregion(pos, len)</code>, <code>.subregion(off, sdir, len)</code>, <code>.subregion(off, len, sdir)</code>, <code>.subregion_unchecked(off, len)</code>, and <code>.as_bytes()</code>). Sources: <a class="src" data-src="include/fast_io_core_impl/region_view.h" data-line="122">region_view.h</a>, <a class="src" data-src="include/fast_io_hosted/file_loaders/file_region.h" data-line="385">file_region.h</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>first, last / data, count / range</td><td><code>region_ctor_pointer</code> or contiguous range</td><td>Backing array or range (<code>std::vector</code>, <code>std::span</code>, C-array). <code>count != 0</code> requires non-null pointer; <code>last &lt; first</code> is rejected.</td><td><code>basic_*region_view</code> deduces <code>Val</code> via CTAD.</td></tr>
      <tr><td>tail_padding_elems</td><td><code>std::size_t</code></td><td>Readable padding elements guaranteed beyond <code>data + count</code>.</td><td>Exposes <code>padded_input_region</code>; shrinks safely on <code>.subregion()</code>.</td></tr>
      <tr><td>dev, base_offset, length_bytes</td><td><code>positioned_byte_*_device</code> + <code>uint_least64_t</code> + <code>size_t</code></td><td>File device and window <code>[base_offset, base_offset + length_bytes)</code>. <code>base_offset + length_bytes</code> must fit <code>intfpos_t</code>.</td><td><code>establish_file_region</code> calls <code>truncate</code> if past EOF; <code>iregion/oregion/ioregion</code> require pre-existing extent.</td></tr>
      <tr><td>reg, byte_pos / byte_off, sdir, byte_length</td><td><code>region_*_device</code>, <code>region_coordinate</code> or <code>(io_offset_value, region_seekdir_anchor)</code>, <code>size_t</code></td><td>Half-open byte slice inside <code>[0, reg.size_bytes())</code> using <code>beg</code>/<code>end</code> coordinates only (<code>cur</code> rejected). Multi-byte views require multiples of <code>sizeof(Val)</code>.</td><td><code>.subregion_unchecked</code> skips validation in hot inner loops where bounds are pre-proven.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>basic_*region_view&lt;Val&gt;</code> or <code>basic_file_*region&lt;Obs&gt;</code> bounded window.</div>
  <div class="throws"><strong>Throws:</strong> <code>parse_code::invalid</code> / <code>fast_io::error</code> on null non-empty pointer, <code>last &lt; first</code>, invalid anchor/negative resolved offset, or unaligned slice; <code>parse_code::overflow</code> when bounds exceed limits.</div>
</div>
</div>

<h3 id="api-rprint-rscan">5.2 Formatted Region I/O (<code>io::rprint</code>, <code>io::rprintln</code>, <code>io::rscan</code>)</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
// Each accepts either single coordinate Pos (region_coordinate) or 2-arg (Off off, Anchor sdir) with beg/end:
template <std::integral DefaultChar = char, typename Reg, fast_io::region_coordinate Pos, typename... Args>
inline constexpr std::size_t rprint(Reg &&reg, Pos pos, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Reg, fast_io::io_offset_value Off,
          fast_io::region_seekdir_anchor Anchor, typename... Args>
inline constexpr std::size_t rprint(Reg &&reg, Off off, Anchor sdir, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Reg, fast_io::region_coordinate Pos, typename... Args>
inline constexpr std::size_t rprintln(Reg &&reg, Pos pos, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Reg, fast_io::io_offset_value Off,
          fast_io::region_seekdir_anchor Anchor, typename... Args>
inline constexpr std::size_t rprintln(Reg &&reg, Off off, Anchor sdir, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Reg, fast_io::region_coordinate Pos, typename... Args>
inline constexpr std::size_t rscan(Reg &&reg, Pos pos, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;

template <std::integral DefaultChar = char, typename Reg, fast_io::io_offset_value Off,
          fast_io::region_seekdir_anchor Anchor, typename... Args>
inline constexpr std::size_t rscan(Reg &&reg, Off off, Anchor sdir, Args &&...args) FAST_IO_HERBCEPTIONS_THROWS;
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::io</code>. Sources: <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="6313">rprint / rprintln</a>, <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="6516">rscan</a>. Both <code>rprint</code> and <code>rscan</code> are <code>constexpr</code>-capable on memory regions and use zero-copy direct emission or SWAR decimal scanning (<code>details::region_swar_scan::step_swar_u10</code>) on contiguous byte/char regions.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>DefaultChar</td><td><code>std::integral</code></td><td>Character unit used for formatting/scanning.</td><td>Defaults to <code>char</code>.</td></tr>
      <tr><td>reg</td><td><code>region_output_device</code> / <code>region_input_device</code> (or <code>mnp::tx</code>/<code>mnp::async</code>/<code>mnp::parallel</code>/transcoder)</td><td>Target or source Region handle. Disjoint subregions may be passed to <code>rprint</code>/<code>rscan</code> across threads without any lock.</td><td><code>mnp::tx::atomic_record(reg)</code> guarantees zero dirty bytes on overflow.</td></tr>
      <tr><td>pos / off, sdir</td><td><code>region_coordinate</code> or <code>(io_offset_value, region_seekdir_anchor)</code></td><td>Non-negative integer, <code>fpos</code>, <code>mnp::beg(n&ge;0)</code>, <code>mnp::end(n&le;0)</code>, or <code>(off, seek_beg|seek_end)</code>. Static <code>cur</code>, negative constants, and <code>end(+const)</code> fail at compile time.</td><td>Resolved index must lie inside <code>[0, region_size_define(reg)]</code>; returns absolute end offset.</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>Printable values for <code>rprint</code>/<code>rprintln</code>; mutable scannable targets for <code>rscan</code>.</td><td><code>rprintln</code> includes trailing <code>'\n'</code> in bounds checks.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>std::size_t</code> equal to <code>resolved_offset + bytes_written</code> (or <code>+ bytes_consumed</code>), or <code>async::task&lt;std::size_t&gt;</code> with <code>mnp::async</code>.</div>
  <div class="throws"><strong>Throws:</strong> Runtime negative plain offset or <code>seekdir::cur</code> throws <code>fast_io::error</code> (equal to <code>parse_code::invalid</code>); runtime <code>mnp::end(+n)</code> throws <code>fast_io::error</code> (<code>Invalid argument</code>); bounds exceedance throws <code>parse_code::overflow</code>; <code>rscan</code> throws <code>end_of_file</code> / <code>invalid</code> / <code>overflow</code> on parse error.</div>
</div>
</div>

<h3 id="api-rfill-commit">5.3 Bulk Region Operations, Primitives &amp; Commit</h3>

<div class="api">
<script type="text/x-code" data-lang="cpp">
// Sources: include/fast_io_core_impl/operations/region/impl.h (L6841-7124)
// rfill / rtranscode / rread_* / rwrite_* / scatter_r* all provide (reg, Pos, ...) and (reg, Off, Anchor, ...) overloads:
constexpr std::size_t rfill(Reg &&reg, Pos pos, std::size_t byte_count, std::byte value = std::byte{});
constexpr std::size_t rfill(Reg &&reg, Off off, Anchor sdir, std::size_t byte_count, std::byte value = std::byte{});

region_transcode_result rtranscode(InReg &&in_reg, InPos in_pos, std::size_t in_bytes,
                                   OutReg &&out_reg, OutPos out_pos, Engine &&engine);

template <commit_capable_region Reg>
void commit(Reg &reg, std::size_t final_bytes) FAST_IO_HERBCEPTIONS_THROWS;

std::byte *rread_some_bytes(Reg &&reg, Pos pos, std::byte *first, std::byte *last);
void rread_all_bytes(Reg &&reg, Off off, Anchor sdir, std::byte *first, std::byte *last);
std::byte const *rwrite_some_bytes(Reg &&reg, Pos pos, std::byte const *first, std::byte const *last);
void rwrite_all_bytes(Reg &&reg, Off off, Anchor sdir, std::byte const *first, std::byte const *last);
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::operations</code>. Sources: <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="6841">rfill</a>, <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="6941">rtranscode</a>, <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="7135">commit</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>reg / in_reg / out_reg</td><td><code>region_*_device</code> / <code>commit_capable_region</code></td><td>Source/destination Region; <code>rfill</code> inspects <code>region_policy(reg)</code> and uses <code>isa_non_temporal_fill</code> when <code>!shared_file_mapping &amp;&amp; byte_count &gt;= non_temporal_store_threshold</code> (16 MiB).</td><td><code>rtranscode</code> uses a zero-staging contiguous path when <code>direct_transcodable_region_pair</code> holds and buffers are disjoint &amp; aligned.</td></tr>
      <tr><td>pos / in_pos / out_pos / off, sdir</td><td><code>region_coordinate</code> or <code>(io_offset_value, region_seekdir_anchor)</code></td><td>Valid start coordinate using <code>beg</code> or <code>end</code> only (<code>0 &le; abs &le; region_size</code>).</td><td><code>cur</code> and positive <code>end</code> are rejected statically and dynamically.</td></tr>
      <tr><td>byte_count / in_bytes / final_bytes</td><td><code>std::size_t</code></td><td>Exact byte count to fill, consume, or commit on <code>region_file_writer</code>.</td><td><code>commit</code> truncates/flushes the backed file to <code>final_bytes</code>.</td></tr>
      <tr><td>value / engine</td><td><code>std::byte</code> / <code>bounded_transcoder</code></td><td>Fill byte (default <code>0x00</code>) or transcoder state machine.</td><td>All expansion overflows past <code>out_reg</code> end throw <code>parse_code::overflow</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>rfill</code> returns <code>resolved_offset + byte_count</code>; <code>rtranscode</code> returns <code>region_transcode_result</code>; <code>r*_some*</code> returns clamped pointer/count; <code>commit</code> &amp; <code>r*_all*</code> return <code>void</code>.</div>
  <div class="throws"><strong>Throws:</strong> <code>parse_code::overflow</code> when bounds or arithmetic overflow; <code>parse_code::end_of_file</code> when <code>rread_all*</code> or <code>rtranscode</code> exceeds input bounds; <code>parse_code::invalid</code> / <code>fast_io::error</code> on unaligned code units, null pointers, or rejected anchors.</div>
</div>
</div>

<h2 id="anchors">6. Region Anchor Constraints (<code>beg</code> / <code>end</code> Only — No <code>cur</code> or Positive <code>end</code>)</h2>
<p>Because a <strong>Region (R)</strong> view has no sequential cursor <span class="math">σ</span> and cannot extend past its fixed extent, <code>region_coordinate</code> and <code>region_seekdir_anchor</code> (<a class="src" data-src="include/fast_io_core_impl/concepts/type.h" data-line="251">concepts/type.h</a>) enforce strict rules:</p>
<ul>
  <li><strong>Allowed forms</strong>: non-negative integers, <code>mnp::beg(n &ge; 0)</code> / <code>seek_beg</code>, and non-positive tail-relative <code>mnp::end(n &le; 0)</code> / <code>seek_end</code> (e.g. <code>-4, seek_end</code> targets 4 bytes before region end).</li>
  <li><strong>Rejected at compile time</strong>: <code>mnp::cur(...)</code> / <code>seek_cur</code>, negative plain integer constants, and positive constant <code>mnp::end(1_c)</code> fail concept constraints.</li>
  <li><strong>Rejected at runtime</strong>: runtime negative plain offsets and dynamic <code>seekdir::cur</code> throw <code>fast_io::error</code> (comparing equal to <code>parse_code::invalid</code>), while runtime positive <code>mnp::end(+n)</code> throws <code>fast_io::error</code> (<code>Invalid argument</code>).</li>
</ul>
<script type="text/x-code" data-lang="cpp" data-title="All Region anchor forms &amp; compile/runtime guards verified (g++ -std=c++26)">
#include <array>
#include <cstdint>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

template <typename Reg>
concept reg_allows_cur = requires(Reg &r) { io::rprint(r, mnp::cur(0), "x"); };
template <typename Reg>
concept reg_allows_end_pos = requires(Reg &r) {
	io::rprint(r, mnp::end(std::integral_constant<fast_io::intfpos_t, 1>{}), "x");
};

int main()
{
	std::array<char, 16> rb{};
	rb.fill('.');
	fast_io::ioregion_view reg{rb.data(), rb.size()};

	auto r1 = io::rprint(reg, 0u, "HDR");
	auto r2 = io::rprint(reg, mnp::beg(4), "123 ");
	auto r3 = io::rprint(reg, -4, fast_io::seek_end, "TAIL");
	auto r4 = io::rprint(reg, mnp::end(-6), "!");
	auto tail_slice = reg.subregion(-4, fast_io::seek_end, 4u);

	std::uint_least32_t rnum{};
	auto rs = io::rscan(reg, fast_io::fpos(4, fast_io::seek_beg), rnum);

	bool r_end_pos_threw{};
	fast_io::intfpos_t dyn_p1{1};
	try { (void)io::rprint(reg, mnp::end(dyn_p1), "x"); }
	catch (fast_io::error const &) { r_end_pos_threw = true; }

	io::println("R static_cur=", reg_allows_cur<decltype(reg)>,
		" static_end_pos=", reg_allows_end_pos<decltype(reg)>,
		" r=", r1, ",", r2, ",", r3, ",", r4,
		" mem=", std::string_view(rb.data(), rb.size()),
		" sub=", std::string_view(tail_slice.data(), tail_slice.size()),
		" rscan=", rnum, "@", rs,
		" dyn_end_pos=", r_end_pos_threw);
}
</script>
<script type="text/x-code" data-lang="text" data-title="Observed Output">
R static_cur=0 static_end_pos=0 r=3,8,16,11 mem=HDR.123 ..!.TAIL sub=TAIL rscan=123@7 dyn_end_pos=1
</script>

<h2 id="verified-example">7. Compiled &amp; Verified C++26 Examples</h2>
<p>Compiled and executed with <code>g++ -std=c++26 -O2 -I include -pthread</code>, verifying subregions, <code>rprint</code>/<code>rscan</code>, <code>rfill</code>/<code>rtranscode</code>, raw overflow vs. <code>mnp::tx::atomic_record</code> zero-dirty-bytes rollback, non-contiguous <code>establish_file_region</code>, and <code>operations::commit</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="region_verified.cc">
#include <array>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_unit/base64.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace ops = fast_io::operations;

static_assert(fast_io::contiguous_io_region<fast_io::ioregion_view>);
static_assert(fast_io::padded_input_region<fast_io::padded_iregion_view>);
static_assert(fast_io::sliceable_input_region<fast_io::iregion_view>);
static_assert(fast_io::sliceable_output_region<fast_io::oregion_view>);
static_assert(fast_io::region_io_device<fast_io::basic_file_ioregion<fast_io::native_io_observer>>);
static_assert(!fast_io::contiguous_output_region<fast_io::basic_file_oregion<fast_io::native_io_observer>>);
static_assert(fast_io::commit_capable_region<fast_io::allocation_region_file_writer>);

int main()
{
    /* 1. Bounded oregion_view / iregion_view / subregion */
    std::array<char, 64> buf{};
    fast_io::ioregion_view reg{buf.data(), buf.size()};
    auto hdr{ops::subregion(reg, 0u, 16u)};
    auto body{reg.subregion(16u, 48u)};

    auto const hdr_end{io::rprint(hdr, 0u, "HDR=01")};
    auto const body_end{io::rprint(body, 0u, 100u, " ", 200u, " ", 300u)};

    std::uint_least64_t x{}, y{}, z{};
    auto const scan_end{io::rscan(fast_io::iregion_view{body}, 0u, x, y, z)};

    /* 2. rfill + rtranscode */
    std::array<std::byte, 16> raw_src{};
    fast_io::byte_ioregion_view src_reg{raw_src.data(), raw_src.size()};
    auto const fill_end{ops::rfill(src_reg, 0u, 5u, std::byte{'A'})};

    std::array<std::byte, 16> b64_dst{};
    fast_io::byte_oregion_view dst_reg{b64_dst.data(), b64_dst.size()};
    auto const tr{ops::rtranscode(src_reg, 0u, 5u, dst_reg, 0u, fast_io::transcoders::base64_encode{})};

    /* 3. Overflow behavior: raw rprint vs mnp::tx::atomic_record */
    std::array<char, 4> tiny_raw{'_', '_', '_', '_'};
    fast_io::oregion_view tiny_raw_view{tiny_raw.data(), tiny_raw.size()};
    bool raw_overflow{};
    try
    {
        (void)io::rprint(tiny_raw_view, 0u, "ABCDEF");
    }
    catch (fast_io::error e)
    {
        raw_overflow = (e == fast_io::parse_code::overflow);
    }

    std::array<char, 4> tiny_tx{'_', '_', '_', '_'};
    fast_io::oregion_view tiny_tx_view{tiny_tx.data(), tiny_tx.size()};
    bool tx_overflow{};
    try
    {
        (void)io::rprint(mnp::tx::atomic_record(tiny_tx_view), 0u, "ABCDEF");
    }
    catch (fast_io::error e)
    {
        tx_overflow = (e == fast_io::parse_code::overflow);
    }

    /* 4. Non-contiguous file region + commit-capable allocation_region_file_writer */
    fast_io::native_file f{fast_io::io_temp};
    auto freg{ops::establish_file_region(f, 0u, 16u)};
    auto const f_end{io::rprint(freg, 0u, "FILE_OK")};
    bool f_overflow{};
    try
    {
        (void)io::rprint(freg, 12u, "TOO_LONG");
    }
    catch (fast_io::error e)
    {
        f_overflow = (e == fast_io::parse_code::overflow);
    }

    char const *tmp_path{"/tmp/fio_region_writer_demo.bin"};
    std::size_t committed_sz{};
    {
        fast_io::allocation_region_file_writer writer{fast_io::mnp::os_c_str(tmp_path), 32u};
        auto const w_end{io::rprint(writer, 0u, "COMMITTED=", 777u)};
        ops::commit(writer, w_end);
        committed_sz = writer.size();
    }
    std::remove(tmp_path);

    io::println("hdr_end=", hdr_end, " hdr=", std::string_view(hdr.data(), hdr_end),
                " body_end=", body_end, " rscan=", x, ",", y, ",", z, " scan_end=", scan_end);
    io::println("rfill_end=", fill_end, " rtranscode: in=", tr.in_consumed,
                " out=", tr.out_written, " b64=",
                std::string_view(reinterpret_cast<char const *>(b64_dst.data()), tr.out_written));
    io::println("raw_overflow=", raw_overflow, " raw_buf=", std::string_view(tiny_raw.data(), 4),
                " tx_overflow=", tx_overflow, " tx_buf=", std::string_view(tiny_tx.data(), 4));
    io::println("file_reg_end=", f_end, " file_overflow=", f_overflow,
                " writer_committed=", committed_sz);
    return 0;
}
</script>
<script type="text/x-code" data-lang="text" data-title="Observed Output (g++ 15.2.0 -std=c++26 -O2)">
hdr_end=6 hdr=HDR=01 body_end=11 rscan=100,200,300 scan_end=11
rfill_end=5 rtranscode: in=5 out=8 b64=QUFBQUE=
raw_overflow=1 raw_buf=ABCD tx_overflow=1 tx_buf=____
file_reg_end=7 file_overflow=1 writer_committed=13
</script>
<p>See also <a class="src" data-src="examples/0045.parallel/positioned_io.cc" data-line="1">positioned_io.cc</a> for combining <code>rwrite_all</code> with <code>mnp::async</code> and <code>mnp::parallel</code> on <code>byte_oregion_view</code>.</p>
`
});
