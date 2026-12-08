FIO.page('en', 'print', {
  title: 'print / println / fmt',
  lead: 'Type-safe, zero-allocation formatting across Stream (S), Positioned (P), and Region (R) endpoints via fast_io::io, plus a consteval format-string frontend in fast_io::fmt that lowers compile-time literals directly to typed I/O.',
  badges: [
    { kind: 'info', text: 'Typed V_out* → D' },
    { kind: 'ok', text: 'Zero-Runtime Format Parser' }
  ],
  html: String.raw`
<div class="callout note"><strong>Using fast_io in an app?</strong> See the User Guide: <a href="#/tut-output">Printing Output (io::print)</a> &middot; <a href="#/tut-format">Formatting with mnp::*</a></div>
<h2 id="overview">1. Two Faces of Output: <code>fast_io::io</code> vs. <code>fast_io::fmt</code></h2>
<p>In <code>fast_io</code>, output formatting is split into two clean layers:</p>
<ul>
  <li><strong>Typed I/O core (<code>fast_io::io</code>)</strong>: variadic operations (<code>print</code>, <code>println</code>, <code>perr</code>, <code>perrln</code>, <code>panic</code>, <code>panicln</code>, <code>debug_*</code>, <code>pprint</code>, <code>rprint</code>) declared in <a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="30">io.h</a>, <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="4496">region/impl.h</a>, and module <a class="src" data-src="share/fast_io/fast_io_inc/io.inc" data-line="4">io.inc</a>. Arguments are normalized once via <code>io_print_alias</code> / <code>io_print_forward</code> and emitted directly through <code>operations::print_freestanding</code> (<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="26789">print_freestanding.h</a>) with zero format-string parsing.</li>
  <li><strong>Compile-time format frontend (<code>fast_io::fmt</code>)</strong>: a <code>consteval</code> syntax compiler in <a class="src" data-src="include/fast_io_format/print.h" data-line="589">fast_io_format/print.h</a> (header <code>&lt;fast_io_format/format.h&gt;</code>) supporting both brace grammar (<code>fmt::print</code>) and percent grammar (<code>fmt::printf</code>). It lowers the structural non-type template literal into ordinary typed components and immediately delegates to <code>fast_io::io::print</code> / <code>pprint</code> / <code>rprint</code>.</li>
</ul>

<div class="callout note">
  <p class="callout-title">Stream Character Width vs. Explicit Width Prefixes</p>
  <p>The <code>fast_io::io</code> stream functions deduce their character domain directly from the explicit stream's <code>output_char_type</code> (so <code>io::println(u8ob, ...)</code> writes <code>char8_t</code>, <code>io::println(wob, ...)</code> writes <code>wchar_t</code>, and the default-stdout overload uses narrow <code>char</code>). Byte-oriented <code>P</code> and <code>R</code> devices take an explicit <code>DefaultChar</code> template parameter (defaulting to <code>char</code>). In contrast, <code>fast_io::fmt</code> provides explicit <code>w</code>, <code>u8</code>, <code>u16</code>, and <code>u32</code> function prefixes so omitted-stream calls can target <code>wc_stdout()</code> / <code>u8c_stdout()</code> unambiguously.</p>
</div>

<h2 id="stream-api">2. Stream Output APIs (<code>fast_io::io</code>)</h2>
<p>Every explicit-stream output call wraps the destination in <code>basic_output_operation_guard</code>: lvalue streams stay open across calls, while opted-in owning temporaries (such as transcoders or protocol streams) run <code>output_stream_finish_define</code> only after successful emission.</p>

<h3 id="api-print-println"><code>io::print</code> and <code>io::println</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T, typename... Args>
    requires(!has_async_intent<T, Args...> && !has_parallel_intent<T, Args...>)
inline constexpr void print(T &&t, Args &&...args);

template <typename T, typename... Args>
    requires(!has_async_intent<T, Args...> && !has_parallel_intent<T, Args...>)
inline constexpr void println(T &&t, Args &&...args);
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::io</code>. Source: <a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="81">io.h</a> (<code>print</code> at L81, <code>println</code> at L201). Dual <code>throws</code> overloads are enabled under <code>__HERBCEPTIONS__</code>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>t</td><td><code>T&amp;&amp;</code></td><td>If <code>has_output_or_io_stream_ref_define&lt;remove_reference_t&lt;T&gt;&amp;&gt;</code> holds, the target output stream; otherwise (in hosted builds with <code>&lt;stdio.h&gt;</code>) the first printable payload argument routed to <code>c_stdout()</code>.</td><td>Freestanding builds require an explicit output device (compile-time <code>static_assert</code> otherwise).</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>Zero or more printable values or manipulators satisfying <code>printable&lt;char_type, ...&gt;</code> for the resolved stream character type. Raw pointers/forbidden raw print types trigger dedicated <code>static_assert</code> diagnostics.</td><td><code>println</code> appends a single <code>'\n'</code> (in the stream's <code>char_type</code>) atomically inside the same record.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>void</code> on synchronous calls. Returns <code>fast_io::async::task&lt;void&gt;</code> when <code>mnp::async</code> is present (<a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2241">operations.h</a>).</div>
  <div class="throws"><strong>Throws:</strong> Underlying device write/finish exceptions (<code>fast_io::error</code> or Herbceptions <code>std::error</code>) on OS or transcoder failure.</div>
</div>
</div>

<h3 id="api-perr"><code>io::perr</code> and <code>io::perrln</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename T, typename... Args>
inline constexpr void perr(T &&t, Args &&...args);

template <typename T, typename... Args>
inline constexpr void perrln(T &&t, Args &&...args);
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::io</code>. Source: <a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="287">io.h</a> (<code>perr</code> at L287, <code>perrln</code> at L364). Routes through cold-path continuations (<code>print_freestanding_compiler_constant_pre_normalization_cold</code>) so error reporting does not bloat hot caller code.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>t</td><td><code>T&amp;&amp;</code></td><td>Explicit output device, or (in hosted builds) the first printable payload emitted to the platform native error sink (<code>err()</code> / <code>native_stderr()</code>).</td><td>Bypasses C <code>stderr</code> buffering when writing to native stderr.</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>Printable values/manipulators.</td><td><code>perrln</code> appends <code>'\n'</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>void</code>.</div>
  <div class="throws"><strong>Throws:</strong> Underlying device write errors if the explicit or native error sink fails.</div>
</div>
</div>

<h3 id="api-panic"><code>io::panic</code> and <code>io::panicln</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename... Args>
[[noreturn]] inline constexpr void panic(Args &&...args) noexcept;

template <typename... Args>
    requires(sizeof...(Args) != 0)
[[noreturn]] inline constexpr void panicln(Args &&...args) noexcept;
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::io</code>. Source: <a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="500">io.h</a> (<code>panic</code> at L500, <code>panicln</code> at L541). Attempts diagnostic emission to native error output (trying compiler-constant folding first, then <code>panic_details::fallback</code>) and unconditionally terminates the process.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>Optional diagnostic arguments printed via <code>perr</code>/<code>perrln</code> before termination.</td><td><code>panic()</code> allows 0 arguments; <code>panicln(...)</code> requires at least 1 argument.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Never returns (<code>[[noreturn]]</code>; calls <code>fast_io::fast_terminate()</code>).</div>
  <div class="throws"><strong>Throws:</strong> <code>noexcept</code>. Any exception thrown during diagnostic emission is caught and suppressed before termination.</div>
</div>
</div>

<h3 id="api-debug"><code>io::debug_print</code>, <code>debug_println</code>, <code>debug_perr</code>, <code>debug_perrln</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Guarded by #ifndef FAST_IO_DISABLE_DEBUG_PRINT
template <typename T, typename... Args>
inline constexpr void debug_print(T &&t, Args &&...args);

template <typename T, typename... Args>
inline constexpr void debug_println(T &&t, Args &&...args);

template <typename... Args> requires(sizeof...(Args) != 0)
inline constexpr void debug_perr(Args &&...args);

template <typename... Args> requires(sizeof...(Args) != 0)
inline constexpr void debug_perrln(Args &&...args);
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::io</code>. Source: <a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="575">io.h</a> (L575–752). Writes directly to the OS native debug output (POSIX fd / Win32 handle rather than buffered <code>c_stdout()</code>) unless an explicit device is supplied; <code>debug_perr</code>/<code>debug_perrln</code> delegate to <code>perr</code>/<code>perrln</code>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>t</td><td><code>T&amp;&amp;</code></td><td>Optional explicit output stream, or first payload argument routed to the native debug sink.</td><td>Disabled entirely when <code>FAST_IO_DISABLE_DEBUG_PRINT</code> is defined.</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>Printable values; <code>debug_perr</code>/<code>debug_perrln</code> require non-empty packs.</td><td><code>*ln</code> variants append <code>'\n'</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>void</code>.</div>
  <div class="throws"><strong>Throws:</strong> Underlying write exceptions on explicit or native sink failure.</div>
</div>
</div>

<h2 id="spr-char-width">3. SRP Extensions (<code>pprint</code> / <code>rprint</code>) &amp; Scatter Plans</h2>

<h3 id="api-pprint-rprint"><code>io::pprint</code>, <code>io::pprintln</code>, <code>io::rprint</code>, <code>io::rprintln</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral DefaultChar = char, typename Dev, fast_io::positioned_coordinate Pos, typename... Args>
    requires(sync_only_intent<Dev, Args...> && sync_pprint_endpoint<Dev>)
inline fast_io::intfpos_t pprint(Dev &&dev, Pos pos, Args &&...args);

template <std::integral DefaultChar = char, typename Dev,
          typename Off, typename Anchor, typename... Args>
    requires(sync_only_intent<Dev, Args...> && sync_pprint_endpoint<Dev> &&
             fast_io::positioned_seekdir_anchor<Off, Anchor>)
inline fast_io::intfpos_t pprint(Dev &&dev, Off off, Anchor sdir, Args &&...args);

template <std::integral DefaultChar = char, typename Dev, fast_io::positioned_coordinate Pos, typename... Args>
    requires(sync_only_intent<Dev, Args...> && sync_pprint_endpoint<Dev>)
inline fast_io::intfpos_t pprintln(Dev &&dev, Pos pos, Args &&...args);

template <std::integral DefaultChar = char, typename Dev,
          typename Off, typename Anchor, typename... Args>
    requires(sync_only_intent<Dev, Args...> && sync_pprint_endpoint<Dev> &&
             fast_io::positioned_seekdir_anchor<Off, Anchor>)
inline fast_io::intfpos_t pprintln(Dev &&dev, Off off, Anchor sdir, Args &&...args);

template <std::integral DefaultChar = char, typename Reg, fast_io::region_coordinate Pos, typename... Args>
    requires(sync_only_intent<Reg, Args...> && sync_rprint_endpoint<Reg>)
inline constexpr std::size_t rprint(Reg &&reg, Pos pos, Args &&...args);

template <std::integral DefaultChar = char, typename Reg,
          typename Off, typename Anchor, typename... Args>
    requires(sync_only_intent<Reg, Args...> && sync_rprint_endpoint<Reg> &&
             fast_io::region_seekdir_anchor<Off, Anchor>)
inline constexpr std::size_t rprint(Reg &&reg, Off off, Anchor sdir, Args &&...args);

template <std::integral DefaultChar = char, typename Reg, fast_io::region_coordinate Pos, typename... Args>
    requires(sync_only_intent<Reg, Args...> && sync_rprint_endpoint<Reg>)
inline constexpr std::size_t rprintln(Reg &&reg, Pos pos, Args &&...args);

template <std::integral DefaultChar = char, typename Reg,
          typename Off, typename Anchor, typename... Args>
    requires(sync_only_intent<Reg, Args...> && sync_rprint_endpoint<Reg> &&
             fast_io::region_seekdir_anchor<Off, Anchor>)
inline constexpr std::size_t rprintln(Reg &&reg, Off off, Anchor sdir, Args &&...args);
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::io</code>. Source: <a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="4505">region/impl.h</a> (L4505–4519 for Positioned <code>P</code>; L5139–5153 for Region <code>R</code>). Never mutate any implicit file seek cursor.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>DefaultChar</td><td><code>std::integral</code></td><td>Code-unit domain used for byte-oriented <code>P</code>/<code>R</code> endpoints when formatting values (e.g., <code>char</code>, <code>char8_t</code>, <code>wchar_t</code>).</td><td>Defaults to <code>char</code>. Transcoders use their <code>output_char_type</code>.</td></tr>
      <tr><td>dev / reg</td><td><code>Dev&amp;&amp;</code> / <code>Reg&amp;&amp;</code></td><td>Positioned output device (<code>positioned_output_device</code> / transcoder) or bounded region (<code>region_output_device</code> / <code>oregion_view</code>).</td><td>Also accepts <code>mnp::async</code>, <code>mnp::parallel*</code>, and <code>mnp::tx::*</code> wrappers.</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> or <code>(Off, seekdir/Anchor)</code></td><td>Starting coordinate: integer, <code>mnp::fpos</code>, or <code>mnp::beg</code>/<code>cur</code>/<code>end</code> on <code>P</code> (resolved &ge; 0); <code>beg</code>/<code>end</code> only on <code>R</code> (<code>cur</code> rejected at compile time).</td><td>No implicit cursor exists in <code>P</code> or <code>R</code>; all formatted bytes stay within <code>[0, region_size)</code> on <code>R</code>.</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>Printable values and manipulators.</td><td><code>*println</code> variants append <code>'\n'</code> before computing the returned end offset.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Resolved end byte offset immediately past the written bytes (<code>intfpos_t</code> for <code>P</code>, <code>std::size_t</code> for <code>R</code>), or <code>async::task&lt;...&gt;</code> under <code>mnp::async</code>.</div>
  <div class="throws"><strong>Throws:</strong> Throws <code>fast_io::error</code> on negative resolved offset, invalid dynamic anchor (<code>R end(+n)</code>), region bounds overflow (<code>parse_code::overflow</code>), or write errors.</div>
</div>
</div>

<h3 id="api-scatter-plan">Compile-Time Scatter Plans (<code>fast_io::make_scatter_plan</code>)</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral char_type, typename... component_types>
consteval auto make_scatter_plan(component_types...) noexcept;

// On basic_compiled_scatter_plan<char_type, component_types...>:
template <typename output, typename... Args>
inline constexpr void print(output &&outstm, Args &&...args) const;

template <typename... Args>
[[nodiscard]] inline constexpr auto operator()(Args &&...args) const;
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io</code> (component factories <code>mnp::scatter_literal&lt;Lit&gt;</code> and <code>mnp::scatter_dynamic&lt;Idx&gt;</code>). Source: <a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="27803">print_freestanding.h</a> (L27803–28288).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>char_type</td><td><code>std::integral</code></td><td>Target character type matching literal components (<code>char</code>, <code>wchar_t</code>, <code>char8_t</code>, <code>char16_t</code>, <code>char32_t</code>).</td><td>Required template argument on <code>make_scatter_plan</code>.</td></tr>
      <tr><td>component_types...</td><td><code>compiled_scatter_component</code></td><td>Compile-time sequence of <code>mnp::scatter_literal&lt;"..."&gt;</code> and <code>mnp::scatter_dynamic&lt;index&gt;</code>.</td><td>Zero-dynamic plans emit merged static storage directly in one write.</td></tr>
      <tr><td>outstm, args...</td><td><code>output&amp;&amp;</code>, <code>Args&amp;&amp;...</code></td><td>Destination stream and runtime scatter-printable arguments matching <code>runtime_argument_count</code>.</td><td><code>plan(args...)</code> returns a printable bound wrapper usable inside ordinary <code>io::print</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>make_scatter_plan</code> returns stateless <code>basic_compiled_scatter_plan</code>; <code>.print(...)</code> returns <code>void</code>; <code>.operator()(...)</code> returns a bound printable object.</div>
  <div class="throws"><strong>Throws:</strong> <code>make_scatter_plan</code> is <code>consteval noexcept</code>; emission throws only on stream/alias write failure.</div>
</div>
</div>

<h2 id="fmt-frontend">4. Compile-Time Format Frontend (<code>fast_io::fmt</code>)</h2>
<p>Include <code>&lt;fast_io_format/format.h&gt;</code>. Every function in <code>fast_io::fmt</code> parses its format literal as a structural NTTP (<code>basic_fixed_string</code>) at compile time, builds a lowered component list, and forwards to <code>fast_io::io</code>.</p>

<h3 id="api-fmt-print"><code>fmt::print</code> / <code>printf</code> and Char-Width Variants (<code>w</code> / <code>u8</code> / <code>u16</code> / <code>u32</code>)</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Brace grammar ({}) across all 5 character widths:
template <basic_fixed_string format_literal, typename... Args>
inline constexpr void print(Args &&...arguments);
template <basic_fixed_string format_literal, typename... Args>
inline constexpr void wprint(Args &&...arguments);
template <basic_fixed_string format_literal, typename... Args>
inline constexpr void u8print(Args &&...arguments);
template <basic_fixed_string format_literal, typename... Args>
inline constexpr void u16print(Args &&...arguments);
template <basic_fixed_string format_literal, typename... Args>
inline constexpr void u32print(Args &&...arguments);

// Percent grammar (%) across all 5 character widths:
template <basic_fixed_string format_literal, typename... Args>
inline constexpr void printf(Args &&...arguments);
// + wprintf, u8printf, u16printf, u32printf
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::fmt</code>. Source: <a class="src" data-src="include/fast_io_format/print.h" data-line="605">fast_io_format/print.h</a> (L605–684).</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>format_literal</td><td><code>basic_fixed_string</code> (NTTP)</td><td>Compile-time format string literal. Brace grammar uses <code>{}</code>/<code>{:spec}</code>; percent grammar uses <code>%d</code>/<code>%s</code>/<code>%#x</code> etc.</td><td>Must match the prefix width (<code>u8print&lt;u8"..."&gt;</code>). Note there is no <code>fmt::println</code>: embed <code>\n</code> in the literal.</td></tr>
      <tr><td>arguments...</td><td><code>Args&amp;&amp;...</code></td><td>Optional leading output stream (must match character type of <code>format_literal</code>) followed by arguments referenced by the format program.</td><td>When no stream is passed, <code>print</code>/<code>printf</code> target <code>c_stdout()</code>, <code>wprint</code> targets <code>wc_stdout()</code>, <code>u8print</code> targets <code>u8c_stdout()</code> (<code>u16</code>/<code>u32</code> require an explicit matching stream).</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>void</code> synchronously, or <code>fast_io::async::task&lt;void&gt;</code> when <code>mnp::async</code> is attached (<a class="src" data-src="include/fast_io_format/async_print.h" data-line="440">async_print.h</a>).</div>
  <div class="throws"><strong>Throws:</strong> Underlying stream write/finish errors; invalid format syntax fails to compile at <code>consteval</code> time.</div>
</div>
</div>

<h3 id="api-fmt-srp"><code>fmt::pprint</code> / <code>pprintf</code> and <code>fmt::rprint</code> / <code>rprintf</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <basic_fixed_string format_literal, typename dev_type, fast_io::positioned_coordinate pos_type, typename... Args>
inline constexpr fast_io::intfpos_t pprint(dev_type &&dev, pos_type pos, Args &&...arguments);
template <basic_fixed_string format_literal, typename dev_type, typename off_type, typename anchor_type, typename... Args>
    requires(fast_io::positioned_seekdir_anchor<off_type, anchor_type>)
inline constexpr fast_io::intfpos_t pprint(dev_type &&dev, off_type off, anchor_type sdir, Args &&...arguments);
// + wpprint, u8pprint, u16pprint, u32pprint, pprintf, wpprintf, u8pprintf, u16pprintf, u32pprintf

template <basic_fixed_string format_literal, typename reg_type, fast_io::region_coordinate pos_type, typename... Args>
inline constexpr std::size_t rprint(reg_type &&reg, pos_type pos, Args &&...arguments);
template <basic_fixed_string format_literal, typename reg_type, typename off_type, typename anchor_type, typename... Args>
    requires(fast_io::region_seekdir_anchor<off_type, anchor_type>)
inline constexpr std::size_t rprint(reg_type &&reg, off_type off, anchor_type sdir, Args &&...arguments);
// + wrprint, u8rprint, u16rprint, u32rprint, rprintf, wrprintf, u8rprintf, u16rprintf, u32rprintf
</script>
<div class="api-body">
  <p>Namespace: <code>fast_io::fmt</code>. Source: <a class="src" data-src="include/fast_io_format/print.h" data-line="690">fast_io_format/print.h</a> (L690–908). Lowers format components directly to <code>fast_io::io::pprint</code> / <code>fast_io::io::rprint</code>.</p>
  <table class="params">
    <thead><tr><th>Parameter</th><th>Type / Concept</th><th>Meaning &amp; Valid Values</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td>format_literal</td><td><code>basic_fixed_string</code></td><td>Compile-time format template in the matching code-unit type.</td><td><code>%</code> and <code>{}</code> grammars share identical lowering and bounds rules.</td></tr>
      <tr><td>dev / reg</td><td><code>dev_type&amp;&amp;</code> / <code>reg_type&amp;&amp;</code></td><td>Positioned output device or region output device.</td><td>May be decorated with <code>mnp::async</code> or <code>mnp::tx::*</code>.</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> or <code>(Off, Anchor)</code></td><td>Starting coordinate: <code>beg</code>/<code>cur</code>/<code>end</code> on <code>P</code>; <code>beg</code>/<code>end</code> only on <code>R</code> (<code>cur</code> rejected).</td><td>Returns the resolved end offset.</td></tr>
      <tr><td>arguments...</td><td><code>Args&amp;&amp;...</code></td><td>Values consumed by format replacement fields.</td><td>Unused or mismatched arity is rejected at compile time.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>intfpos_t</code> (<code>pprint</code>/<code>pprintf</code>) or <code>std::size_t</code> (<code>rprint</code>/<code>rprintf</code>), or <code>async::task&lt;...&gt;</code> under <code>mnp::async</code>.</div>
  <div class="throws"><strong>Throws:</strong> Region overflow, invalid negative offset, or device write error.</div>
</div>
</div>

<h3 id="deleted-array-overloads">Deleted Runtime Array Overloads (<code>= delete</code>)</h3>
<div class="callout warn">
  <p class="callout-title">No Silent Fallback to Runtime Format Parsing</p>
  <p>In <a class="src" data-src="include/fast_io_format/print.h" data-line="917">fast_io_format/print.h</a> (L917–1045), every runtime character-array spelling such as <code>fmt::print("x={}", x)</code>, <code>fmt::printf(out, "%d", x)</code>, <code>fmt::pprint(dev, off, "{}", x)</code>, and <code>fmt::rprint(reg, off, "{}", x)</code> across all 5 character widths is explicitly <code>= delete</code>. Always pass the format string as a template argument: <code>fmt::print&lt;"x={}"&gt;(x)</code>.</p>
</div>

<h2 id="indicators">5. Orthogonal Dispatch with <code>mnp::async</code> and <code>mnp::parallel*</code></h2>
<p>All synchronous <code>io::print</code> / <code>pprint</code> / <code>rprint</code> overloads are constrained with <code>!has_async_intent && !has_parallel_intent</code>. Decorating an endpoint or operand automatically selects the corresponding indicator layer without changing the operation name:</p>
<ul>
  <li><strong><code>mnp::async(ep)</code></strong>: dispatches to <a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2241">async/operations.h</a>, <a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="3859">positioned_region.h</a>, or <a class="src" data-src="include/fast_io_format/async_print.h" data-line="440">async_print.h</a> and returns <code>fast_io::async::task&lt;R&gt;</code> (see <a href="#/sync-async">Sync &amp; Async Indicator</a>).</li>
  <li><strong><code>mnp::parallel(pool, ep)</code></strong>: routes <code>mnp::parallel_range</code> / <code>mnp::parallel_records</code> formatting across workers using two-pass prefix-sum placement (<a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="11310">parallel/impl.h</a>, see <a href="#/parallel">Multithreading Indicators</a>).</li>
  <li><strong><code>mnp::async</code> &times; <code>mnp::parallel</code></strong>: offloads parallel two-pass formatting onto the pool as a coroutine <code>task</code> (<a class="src" data-src="include/fast_io_hosted/async/parallel_coro.h" data-line="1754">parallel_coro.h</a>).</li>
</ul>

<h2 id="examples">6. Compiled &amp; Verified Example</h2>
<p>Compiled and executed with <code>g++ -std=c++26 -O2 -I include -pthread</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="print_verified.cc">
#include <array>
#include <cstdint>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_format/format.h>

int main()
{
    namespace io = fast_io::io;
    namespace mnp = fast_io::mnp;
    namespace fmt = fast_io::fmt;

    // 1. Stream (S): explicit obuffer_view + default stdout
    char sbuf[64]{};
    fast_io::obuffer_view ob{sbuf, sbuf + sizeof(sbuf)};
    io::println(ob, "stream:", mnp::hexupper(255u));
    io::print("S=", std::string_view{sbuf, static_cast<std::size_t>(ob.curr_ptr - ob.begin_ptr)});

    // 2. Diagnostic cold error output (perrln)
    io::perrln("diag:code=", 0);

    // 3. Positioned (P) and Region (R) print
    fast_io::native_file pfile{fast_io::io_temp};
    auto p_end = io::pprintln(pfile, 10, "P=", 42);
    std::array<char, 32> rbuf{};
    fast_io::oregion_view reg{rbuf.data(), rbuf.size()};
    auto r_end = io::rprint(reg, 4u, "R=", 99u);
    io::println("P_end=", p_end, " R_end=", r_end, " R_slice=", std::string_view{rbuf.data() + 4, r_end - 4});

    // 4. Compile-time format frontend (brace & printf grammars + u8print)
    fmt::print<"fmt:{} hex={:#x}\n">("ok", 42);
    fmt::printf<"printf:%s=%04d\n">("id", 7);
    std::array<char8_t, 32> u8buf{};
    fast_io::u8obuffer_view u8ob{u8buf.data(), u8buf.data() + u8buf.size()};
    fmt::u8print<u8"u8:{}">(u8ob, 2026);
    io::println("u8_len=", static_cast<std::size_t>(u8ob.curr_ptr - u8ob.begin_ptr));

    // 5. Compiled scatter plan (make_scatter_plan)
    constexpr auto plan = fast_io::make_scatter_plan<char>(
        mnp::scatter_literal<"plan[">, mnp::scatter_dynamic<0>, mnp::scatter_literal<"]\n">);
    char pbuf[32]{};
    fast_io::obuffer_view pob{pbuf, pbuf + sizeof(pbuf)};
    std::string_view dyn{"2026"};
    plan.print(pob, dyn);
    io::print(std::string_view{pbuf, static_cast<std::size_t>(pob.curr_ptr - pob.begin_ptr)});

    // 6. Async + Parallel dispatch indicators
    std::array<char, 32> abuf{};
    fast_io::oregion_view areg{abuf.data(), abuf.size()};
    auto a_end = io::rprint(mnp::async(areg), 0u, "async=", 123).get();
    fast_io::parallel::work_stealing_pool pool{2u};
    std::array<std::uint_least32_t, 4> items{10u, 20u, 30u, 40u};
    std::array<char, 64> parbuf{};
    fast_io::oregion_view parreg{parbuf.data(), parbuf.size()};
    auto par_end = io::rprint(mnp::parallel(pool, parreg), 0u,
        mnp::parallel_range(items, 8u, [](auto &sink, std::uint_least32_t v) {
            io::print(sink, v, ",");
        }));
    io::println("async_end=", a_end, " async_slice=", std::string_view{abuf.data(), a_end});
    io::println("par_end=", par_end, " par_slice=", std::string_view{parbuf.data(), par_end});
}
</script>
<script type="text/x-code" data-lang="text" data-title="Observed output (stdout + stderr)">
S=stream:FF
diag:code=0
P_end=15 R_end=8 R_slice=R=99
fmt:ok hex=0x2a
printf:id=0007
u8_len=7
plan[2026]
async_end=9 async_slice=async=123
par_end=12 par_slice=10,20,30,40,
</script>
`
});
