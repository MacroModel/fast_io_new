FIO.page('en', 'print-dispatch', {
  title: 'How the Optimal print Is Chosen',
  lead: 'How fast_io compiles variadic io::print calls through safety gates, compiler-constant folding, single-pass alias decay, compile-time reserve fusion, buffered put-area fast paths, scatter coalescing, and bounded contiguous regions.',
  badges: [
    { kind: 'info', text: 'Zero-Overhead Compile-Time Dispatch' },
    { kind: 'ok', text: 'Fused Put-Area & Scatter Plans' }
  ],
  html: String.raw`
<div class="callout note"><strong>Looking for day-to-day printing and formatting recipes?</strong> See <a href="#/tut-output">Basic Output</a> and <a href="#/tut-format">Formatting &amp; Manipulators</a> in the User Guide first. This page explains the internal compile-time dispatcher behind fast buffer fusion and safety checks.</div>

<p><strong>Why does printing a mixed record require zero heap allocations and only a single bounds check?</strong></p>
<script type="text/x-code" data-lang="cpp">
fast_io::obuf_file out("trace.log");
fast_io::io::println(out, "id=", 42, " flags=", fast_io::mnp::hex(0xffu), TagId{7});
</script>
<p>At compile time, <code>fast_io</code> sums the static bounds of <code>"id="</code> (3B), <code>int</code> (up to 11B), <code>mnp::hex</code> (up to 8B), and <code>TagId</code> (up to 16B) into a single 38B reservation check, emits directly into the raw put-area pointers, and rejects raw <code>char const*</code> at compile time before touching buffers.</p>

<h2 id="safety-gate">1. Pre-Gate &amp; Single-Pass Alias Decay</h2>
<p>Before overload resolution touches a device buffer, <a class="src" data-src="include/fast_io_core_impl/io_print_source.h" data-line="70">io_print_source.h</a> enforces <code>has_raw_print_arg</code> at compile time (lines <code>70</code> and <code>124</code>). Raw <code>char</code>, <code>char const*</code>, and raw pointers are rejected immediately so C++ numeric/pointer overloads can never emit a character as a code point or print a pointer as a C string by accident. Callers wrap explicit intent via <code>mnp::chvw</code>, <code>mnp::os_c_str</code>, or <code>mnp::pointervw</code> (see <a href="#/manipulators">Manipulator Algebra</a>).</p>

<p>Once safety gates pass, <a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="26762">print_freestanding.h</a> checks the fixed integral fast door (<code>print_freestanding_fixed_integral_manip_entry_available</code>, L26762 for up to 32 integral scalar manipulators into <code>direct_obuffer_copy_safe</code> sinks). Otherwise it wraps the stream in <code>basic_output_operation_guard</code> (L26789), checks compiler-constant pre-normalization (<code>L26040–26329</code>), and executes <code>print_freestanding_decay_unforwarded</code> (<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="20435">print_freestanding.h:20435</a>):</p>

<script type="text/x-code" data-lang="cpp">
// Single-pass normalization in print_freestanding_decay_unforwarded (L20435, L20470):
// Each argument is transformed AT MOST ONCE by io_print_alias then io_print_forward.
//   "hello"          -> static_scatter_t<char, 5>   (reserve_printable = 5B, static_scatter = true)
//   42 (int)         -> scalar_manip_t<..., int>    (reserve_printable = 11B, precise = true)
//   3.14 (double)    -> scalar_manip_t<..., double> (reserve_printable = 27B, precise = true)
//   std::string_view -> basic_io_scatter_t<char>    (scatter_printable + borrowed_scatter_source)
//   mnp::os_c_str(p) -> basic_io_scatter_t<char>    (scatter_printable + borrowed_scatter_source)
//   mnp::chvw('a')   -> chvw_t<char>                (reserve_printable = 1B, static_precise = true)
</script>

<h2 id="priority-ladder">2. Compile-Time Dispatch Priority Ladder</h2>
<p>After normalization, execution enters <code>print_freestanding_decay_impl</code> (<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18702">print_freestanding.h:18702</a>). Every alternative is chosen with <code>if constexpr</code>; zero virtual dispatch or runtime RTTI participates.</p>

<h3 id="record-level">2.1 Record-Level Fast Doors (Lines 18702–18914)</h3>
<table>
  <thead><tr><th>Order</th><th>Predicate / Fast Door</th><th>Action Taken</th><th>Source</th></tr></thead>
  <tbody>
    <tr><td>1</td><td><code>!line &amp;&amp; sizeof...(Args) == 0</code></td><td>Return immediately (<code>print_freestanding_empty_run</code>).</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18704">L18704</a></td></tr>
    <tr><td>2</td><td><code>has_output_or_io_stream_mutex_ref_define</code></td><td>Lock mutex guard once for the whole record and recurse on unlocked ref.</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18710">L18710</a></td></tr>
    <tr><td>3</td><td><code>status_print_define&lt;line&gt;</code></td><td>Delegate entire record to custom atomic-record device hook.</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18755">L18755</a></td></tr>
    <tr><td>4</td><td><code>sizeof...(Args) == 0</code> (line mode)</td><td>Emit single <code>'\n'</code> via <code>char_put_decay_dispatch</code>.</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18760">L18760</a></td></tr>
    <tr><td>5</td><td>Semantic nodes (<code>pack</code> / <code>cond</code> / <code>width</code>)</td><td>Execute flattened linear emitter (<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_semantic_linear.h" data-line="994">print_semantic_linear.h:994</a>).</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18770">L18770</a></td></tr>
    <tr><td>6</td><td>Staged / fixed static reserve / runtime scatter plans</td><td>Check <code>curr + static_bound &lt;= end</code> or prebuilt contiguous/scatter fast entries.</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18777">L18777–18900</a></td></tr>
    <tr><td>7</td><td>Fallback to <code>print_freestanding_decay_no_pack</code></td><td>Routes singleton hot decimal scalars (L12569) then selects buffered vs. unbuffered controller.</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="12513">L12513</a></td></tr>
  </tbody>
</table>

<h3 id="single-leaf">2.2 Single-Argument Leaf Priority Order (Lines 4351–4939)</h3>
<p>When a controller reaches an individual argument via <code>print_control_single</code> (<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="4351">print_freestanding.h:4351</a>), it evaluates capabilities strictly from cheapest/safest pointer protocol to most opaque fallback:</p>
<ol>
  <li><code>!line &amp;&amp; print_output_retains_static_scatter</code> (<code>L4362</code>): write immutable rodata slice directly via <code>write_all_decay_dispatch</code>.</li>
  <li><code>scatter_printable_for</code> (<code>L4381</code>): call <code>print_scatter_define</code> to obtain <code>{base, len}</code> without copying.</li>
  <li><code>reserve_printable</code> (<code>L4492</code>): sum compile-time <code>print_reserve_size</code>; emit directly into buffered <code>[curr, end)</code> or a single stack/heap buffer + <code>write_all</code>.</li>
  <li><code>direct_printable_to</code> + buffer-preferred opt-in (<code>L4650</code>) / fast entries (<code>L4668, L4677</code>).</li>
  <li><code>dynamic_reserve_printable</code> (<code>L4703</code>): measure runtime bound via <code>print_reserve_size(tag, val)</code>; emit in-place or stage once.</li>
  <li><code>reserve_scatters_printable</code> (<code>L4756</code>): allocate bounded descriptor + small scratch storage (<code>L3786</code>).</li>
  <li><code>context_printable</code> (<code>L4761</code>): loop stateful <code>print_context_define(val, begin, end)</code> across put-area windows until <code>done == true</code>.</li>
  <li><code>single_pass_staging_printable</code> (<code>L4901</code>) &rarr; <code>direct_printable_to</code> <code>print_define</code> fallback (<code>L4914</code>) &rarr; <code>io_null_t</code> no-op (<code>L4924</code>) &rarr; <code>static_assert</code> error (<code>L4932</code>).</li>
</ol>

<h2 id="buffered-vs-unbuffered">3. Buffered Put-Area vs. Unbuffered Scatter Coalescing</h2>
<p>Inside <code>print_freestanding_decay_no_pack</code> (<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="12578">L12578</a>), buffered streams (satisfying <code>has_obuffer_basic_operations</code>, such as <code>obuf_file_ref</code>, <code>obuffer_view</code>, and <code>c_file_unlocked</code>) enter <code>print_controls_buffer_impl</code> (<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="9011">L9011</a>), while unbuffered handles (<code>native_file</code>, <code>posix_file</code>) enter <code>print_controls_impl</code> (<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="8536">L8536</a>):</p>
<ul>
  <li><strong>Buffered (<code>obuf_file</code> / <code>obuffer_view</code>)</strong>: Runs <code>find_continuous_scatters_n</code> + <code>print_buffered_mixed_put_area_try</code> (<code>L9082, L7077</code>) to test if summed <code>reserveBound + scatter.len &lt;= end - curr</code>. On a hit, every argument writes straight into the raw <code>CharT*</code> buffer and advances <code>curr</code> once with <strong>0 syscalls</strong>. Pure reserve runs whose worst-case sum exceeds free space invoke <code>obuffer_minimum_size_flush_prepare_define</code> (<code>L766, L9160</code>) to flush existing bytes once and then emit in-place.</li>
  <li><strong>Unbuffered (<code>native_file</code> / <code>posix_file</code>)</strong>: Never emits one syscall per argument when fusable. Pure reserve runs format all arguments into one stack/temp buffer and perform one <code>write_all</code> (<code>L8741</code>). Mixed literal/<code>string_view</code> + formatted integer runs call <code>print_controls_scatters_reserve</code> (<code>L8136</code>), building a stack <code>io_scatter_t[]</code> vector whose small payloads (&le; 512 bytes in <a class="src" data-src="include/fast_io_core_impl/operations/writeimpl/scatter.h" data-line="207">writeimpl/scatter.h:207</a>) coalesce into a single <code>write</code>, avoiding both <code>writev</code> setup and kernel vector traversal overhead.</li>
</ul>

<h3 id="api-print-freestanding">API: <code>operations::print_freestanding</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <bool line, typename output, typename... Args>
inline constexpr void print_freestanding(output outstm, Args &&...args);
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::operations</code>. Source: <a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="26758">print_freestanding.h:26758</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td>line</td><td><code>bool</code></td><td>When <code>true</code>, appends trailing newline in stream <code>char_type</code> atomically within the same reserve/scatter fusion.</td><td><code>false</code> for <code>print</code>, <code>true</code> for <code>println</code>.</td></tr>
      <tr><td>outstm</td><td><code>output</code></td><td>Decayed stream observer or buffer handle satisfying <code>output_device</code> / <code>has_output_or_io_stream_ref_define</code>.</td><td>Wrapped in <code>basic_output_operation_guard</code>.</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>Printable values/manipulators passing <code>!has_raw_print_arg</code> and normalized via <code>io_print_alias</code> + <code>io_print_forward</code>.</td><td>Evaluated in a single pass with zero heap allocations on fast paths.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>void</code>. All buffered cursor commits or OS writes finish before return.</div>
  <div class="throws"><strong>Throws:</strong> <code>fast_io::error</code> (or Herbceptions error) if an underlying OS write or buffer flush fails.</div>
</div>
</div>

<h2 id="region-and-to">4. Contiguous Regions (<code>oregion_view</code>) &amp; <code>io::to&lt;std::string&gt;</code></h2>
<p>Memory regions carry no internal write cursor; callers supply either a coordinate <code>pos</code> (an index, <code>fast_io::fpos</code>, or <code>mnp::beg</code> / <code>mnp::end</code>; <code>mnp::cur</code> is rejected at compile time) or <code>(off, sdir)</code> to <code>fast_io::io::rprint</code> (<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="5139">region/impl.h:5139</a>), which resolves the byte offset via <code>resolve_region_offset</code> and delegates to <code>rprint_region_impl</code> (<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="2926">L2926</a>). First it checks <code>offset &lt;= rsize</code> and tries <code>try_rprint_direct_contiguous</code> (<code>L2652</code>): if worst-case <code>bound_elems &lt;= avail_elems</code>, it writes straight into <code>raw_base + offset</code> with zero branches per character. If worst-case bounds exceed remaining space (for example, writing <code>42</code> whose type bound is 11 bytes into a 6-byte span), it invokes cold bounded sink <code>rprint_bounded_contiguous_cold_impl</code> (<code>L2909</code>), which succeeds whenever actual output fits and throws <code>parse_code::overflow</code> only on true overflow.</p>

<p>Similarly, <a class="src" data-src="include/fast_io_core_impl/to.h" data-line="2716">to.h:2716</a> recognizes single <code>c_space_free_print_fragment</code> arguments targeting <code>std::string</code> and forwards them to <code>basic_general_concat_phase1_decay_ref_impl</code> for single-allocation output (using <code>print_reserve_precise_size</code> when available). Multi-argument or whitespace-sensitive targets fall back to <code>inplace_to_decay</code> (<a class="src" data-src="include/fast_io_core_impl/to.h" data-line="2642">to.h:2642,2664</a>), formatting into a staging buffer before scanning into <code>T</code>.</p>

<h3 id="api-rprint">API: <code>io::rprint</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral DefaultChar = char, typename Reg, fast_io::region_coordinate Pos, typename... Args>
    requires(details::sync_only_intent<Reg, Args...> && details::sync_rprint_endpoint<Reg>)
inline constexpr std::size_t rprint(Reg &&reg, Pos pos, Args &&...args);

template <std::integral DefaultChar = char, typename Reg, typename Off, typename Anchor, typename... Args>
    requires(details::sync_only_intent<Reg, Args...> && details::sync_rprint_endpoint<Reg> &&
             fast_io::region_seekdir_anchor<Off, Anchor>)
inline constexpr std::size_t rprint(Reg &&reg, Off off, Anchor sdir, Args &&...args);
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::io</code>. Source: <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="5139">region/impl.h:5139</a>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td>reg</td><td><code>Reg&amp;&amp;</code></td><td>Bounded contiguous or region output endpoint (e.g. <code>fast_io::basic_oregion_view&lt;char&gt;</code>, <code>fast_io::oregion_view</code>).</td><td>Holds no internal <code>curr</code> pointer; stateless view.</td></tr>
      <tr><td>pos / off, sdir</td><td><code>region_coordinate</code> / <code>(Off, seekdir/Anchor)</code></td><td>Starting coordinate into <code>reg</code> (integer, <code>fpos</code>, <code>mnp::beg</code>, or non-positive <code>mnp::end</code>).</td><td><code>seek_cur</code> is ill-formed; negative or out-of-range coordinates throw.</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>Printable payload arguments or manipulators.</td><td>Fused worst-case bounds unlock direct <code>try_rprint_direct_contiguous</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>std::size_t</code> — resolved end index (<code>resolved_offset + written</code>) in elements.</div>
  <div class="throws"><strong>Throws:</strong> <code>fast_io::error</code> with <code>parse_code::overflow</code> or <code>parse_code::invalid</code> if resolved start or emitted bytes leave <code>[0, size]</code>.</div>
</div>
</div>

<h2 id="interactive">5. Interactive Print Dispatch Simulator</h2>
<p>With the safety pre-gate, priority ladder, and put-area fusion rules clear, assemble custom argument lists below, switch target sinks (<code>obuf_file</code>, <code>native_file</code>, <code>oregion_view</code>, <code>io::to&lt;std::string&gt;</code>), and vary free buffer space to observe all four dispatch tiers live:</p>

<div class="fio-widget" data-widget="print-dispatch" data-config='{"args":["str_lit","int","mnp_hex","reserve_custom"],"device":"obuf","free":32}'></div>

<h2 id="compiled-example">6. Verified C++26 Example: Custom Printable Protocols</h2>
<p>The standalone program below defines custom <code>reserve_printable</code> (<code>TagId</code>), <code>scatter_printable</code> (<code>SliceView</code>), and fallback <code>printable</code> (<code>Point2D</code> via <code>print_define</code>) types, prints them to a contiguous <code>basic_oregion_view&lt;char&gt;</code>, an in-memory <code>obuffer_view</code>, and <code>io::to&lt;std::string&gt;</code>. Compiled and executed with <code>g++ -std=c++26 -O2 -I include -pthread</code>:</p>

<script type="text/x-code" data-lang="cpp">
#include <array>
#include <cstddef>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

struct TagId { int code{}; };
inline constexpr std::size_t print_reserve_size(fast_io::io_reserve_type_t<char, TagId>) noexcept {
  return 16;
}
inline constexpr char* print_reserve_define(fast_io::io_reserve_type_t<char, TagId>, char* iter, TagId v) noexcept {
  *iter++ = '#';
  return fast_io::print_reserve_define(fast_io::io_reserve_type<char, int>, iter, v.code);
}

struct SliceView { std::string_view text{}; };
inline constexpr fast_io::basic_io_scatter_t<char> print_scatter_define(
    fast_io::io_reserve_type_t<char, SliceView>, SliceView v) noexcept {
  return {v.text.data(), v.text.size()};
}

struct Point2D { int x{}; int y{}; };
template <typename Output>
inline constexpr void print_define(fast_io::io_reserve_type_t<char, Point2D>, Output out, Point2D p) {
  fast_io::operations::print_freestanding<false>(out, "(", p.x, ",", p.y, ")");
}

int main() {
  std::array<char, 64> reg_buf{};
  fast_io::basic_oregion_view<char> reg{reg_buf.data(), reg_buf.data() + reg_buf.size()};
  std::size_t written = fast_io::io::rprint(reg, 0, "hello", 42, fast_io::mnp::hex(255u), TagId{7});
  std::string_view reg_sv{reg_buf.data(), written};

  std::array<char, 64> obuf_backing{};
  fast_io::obuffer_view obuf{obuf_backing.data(), obuf_backing.data() + obuf_backing.size()};
  fast_io::io::print(obuf, SliceView{"[vec]"}, Point2D{3, 4});
  std::string_view obuf_sv{obuf.begin_ptr, static_cast<std::size_t>(obuf.curr_ptr - obuf.begin_ptr)};

  auto hex_str = fast_io::io::to<std::string>(fast_io::mnp::hex(0x2aU));
  fast_io::io::println("region(", written, ")=", reg_sv, " obuf=", obuf_sv, " to=", hex_str);
  return 0;
}
</script>

<script type="text/x-code" data-lang="text">
region(11)=hello42ff#7 obuf=[vec](3,4) to=2a
</script>

<p>Continue to <a href="#/custom-types">Making Objects Satisfy Concepts</a> or explore the full <a href="#/cpo-network">CPO Network</a>.</p>
`
});
