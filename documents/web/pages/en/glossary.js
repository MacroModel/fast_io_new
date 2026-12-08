FIO.page('en', 'glossary', {
  title: 'Glossary',
  lead: 'Alphabetical index of 100 everyday fast_io terms—streams, files, manipulators, formatting, parsing, strings, positioned/region I/O, and concise [Dev] architecture pointers.',
  badges: [
    { text: 'User Guide', kind: 'ok' },
    { text: '100 Terms · A–Z', kind: 'info' }
  ],
  html: String.raw`
<h2 id="quick-jump">1. Quick Jump: Everyday Starting Terms</h2>
<div class="callout tip">
  <p class="callout-title">How entries are organized</p>
  <p>Everyday APIs, file types, and user-facing concepts carry a <strong>Guide</strong> badge and link directly to tutorials. Architectural internals carry a <strong>[Dev]</strong> badge with plain-language summaries and direct links to the Developer Docs. Entries are sorted alphabetically using locale collation.</p>
</div>
<p>New to <code>fast_io</code>? Start with these high-frequency entries before browsing the full A–Z index:</p>
<p style="display:flex;flex-wrap:wrap;gap:8px;line-height:1.9"><a class="badge ok" href="#/glossary/term-print">io::print / println</a> <a class="badge ok" href="#/glossary/term-scan">io::scan</a> <a class="badge ok" href="#/glossary/term-manipulator">mnp::*</a> <a class="badge ok" href="#/glossary/term-obuf-file">obuf_file / ibuf_file</a> <a class="badge ok" href="#/glossary/term-native-file">native_file</a> <a class="badge ok" href="#/glossary/term-open-mode">open_mode</a> <a class="badge ok" href="#/glossary/term-concat-std">concat_std / concat_fast_io</a> <a class="badge ok" href="#/glossary/term-to">io::to / inplace_to</a> <a class="badge ok" href="#/glossary/term-error">fast_io::error</a> <a class="badge ok" href="#/glossary/term-parse-by-scan">io::parse_by_scan</a> <a class="badge ok" href="#/glossary/term-positioned-io">pprint / pscan</a> <a class="badge ok" href="#/glossary/term-region-io">rprint / rscan</a> <a class="badge ok" href="#/glossary/term-anchor">seek_beg / cur / end</a> <a class="badge ok" href="#/glossary/term-transmit">io::transmit</a></p>

<h2 id="alphabetical-terms">2. Alphabetical Glossary (A–Z)</h2>
<dl class="defs">
  <dt id="term-dev-adl">ADL Extension Hooks (<code>print_define</code> / <code>scan_define</code>) <span class="badge info">[Dev]</span></dt>
  <dd>How user types opt into printing and scanning in their own namespace via Argument-Dependent Lookup without editing library headers. <a href="#/custom-types">See: custom-types</a></dd>
  <dt id="term-anchor">Anchor (<code>seek_beg</code> / <code>seek_cur</code> / <code>seek_end</code>) <span class="badge ok">Guide</span></dt>
  <dd>Reference point paired with an offset in positioned or region operations (<code>seek_beg</code>, <code>seek_cur</code>, <code>seek_end</code>, or manipulators <code>mnp::beg</code>, <code>mnp::cur</code>, <code>mnp::end</code>). On Positioned I/O (<code>pprint</code>/<code>pscan</code>), <code>mnp::cur(n)</code> is relative to the current stream cursor without moving it. Region I/O (<code>rprint</code>/<code>rscan</code>) allows only <code>beg</code> and <code>end</code>, rejecting <code>cur</code>. <a href="#/tut-positioned">See: tut-positioned</a></dd>
  <dt id="term-dev-async-backend">Async Completion Backends (<code>io_uring</code> / IOCP / kqueue) <span class="badge info">[Dev]</span></dt>
  <dd>Kernel event-ring adapters submitting non-blocking I/O descriptors and waking suspended coroutine handles upon completion. <a href="#/async-backends">See: async-backends</a></dd>
  <dt id="term-dev-tx-batch">Batch Commit Scheduling (<code>pcommit_batch</code>) <span class="badge info">[Dev]</span></dt>
  <dd>Coalescing multiple positioned or region scatter descriptors under shared durability barriers to minimize fsync amplification. <a href="#/tx-batch">See: tx-batch</a></dd>
  <dt id="term-buffered-device">Buffered I/O (<code>ibuf_file</code> / <code>obuf_file</code> / <code>iobuf_file</code>) <span class="badge ok">Guide</span></dt>
  <dd>Device wrappers adding an internal memory buffer around an unbuffered OS handle so small prints or scans coalesce into large syscalls. <a href="#/buffers">See: buffers</a></dd>
  <dt id="term-c-stdin">C Stream Wrappers (<code>c_stdin</code> / <code>wc_stdout</code>) <span class="badge ok">Guide</span></dt>
  <dd>Zero-overhead observers for C <code>stdin</code>, <code>stdout</code>, and <code>stderr</code> across narrow, wide (<code>wc_stdout()</code>), and UTF-8 character modes. <a href="#/legacy">See: legacy</a></dd>
  <dt id="term-modules">C++20 Modules (<code>share/fast_io/</code>) <span class="badge ok">Guide</span></dt>
  <dd>Module interface units under <code>share/fast_io/</code> exporting <code>fast_io</code>, <code>fast_io.core</code>, and coordinate types such as <code>fast_io::fpos</code> and <code>seek_beg</code>/<code>cur</code>/<code>end</code>. <a href="#/install">See: install</a></dd>
  <dt id="term-char-arrays"><code>char[N]</code> vs. String Literals in Print <span class="badge ok">Guide</span></dt>
  <dd>String literals print up to NUL, whereas non-literal mutable <code>char[N]</code> buffers print safely via <code>mnp::os_c_str(buf)</code> or bounded <code>mnp::strvw</code> to avoid accidental raw pointer pitfalls. <a href="#/tut-output">See: tut-output</a></dd>
  <dt id="term-compile-time-fmt">Compile-time Format Strings (<code>fast_io::fmt::print</code>) <span class="badge ok">Guide</span></dt>
  <dd>Optional frontend in <code>&lt;fast_io_format/format.h&gt;</code> offering <code>fmt::print&lt;"{}"&gt;</code>, <code>fmt::printf&lt;"%d"&gt;</code>, and <code>fmt::concat_std</code>; non-literal runtime format arrays are rejected at compile time. <a href="#/tut-output">See: tut-output</a></dd>
  <dt id="term-dev-cdp">Concept-Driven Polymorphism (CDP) <span class="badge info">[Dev]</span></dt>
  <dd>Static C++20 concept dispatch replacing classic virtual function tables so every file, buffer, and decorator compiles directly down to inlined syscalls. <a href="#/cdp-intro">See: cdp-intro</a></dd>
  <dt id="term-sync-async">Coroutine Async I/O (<code>async_print</code> / <code>task</code>) <span class="badge ok">Guide</span></dt>
  <dd>C++20 coroutine-driven non-blocking I/O over OS completion rings (<code>io_uring</code>, IOCP, kqueue) allowing <code>co_await</code> on files and sockets with the same mental model as synchronous calls. <a href="#/tut-async">See: tut-async</a></dd>
  <dt id="term-dev-cpo-network">CPO Fallback &amp; Dispatch Network <span class="badge info">[Dev]</span></dt>
  <dd>Internal customization-point graph translating high-level calls (<code>println</code>) down to the optimal primitive supported by a device (direct buffer write, scatter write, or byte write). <a href="#/cpo-network">See: cpo-network</a></dd>
  <dt id="term-custom-type-user">Custom Printable Types <span class="badge ok">Guide</span></dt>
  <dd>Your own structs can participate directly in <code>io::print</code> and <code>concat_std</code> without <code>std::ostream&amp; operator&lt;&lt;</code>; see the <code>[Dev]</code> extension guide for exact signatures. <a href="#/tut-output">See: tut-output</a></dd>
  <dt id="term-decorator">Decorator Device <span class="badge ok">Guide</span></dt>
  <dd>Composable layer wrapping a stream or file to apply transformations such as encoding conversion or digest calculation transparently during I/O. <a href="#/tut-combining">See: tut-combining</a></dd>
  <dt id="term-dir-file">Directory Handles (<code>dir_file</code> / <code>at()</code>) <span class="badge ok">Guide</span></dt>
  <dd>Capability-safe directory descriptors enabling relative path opening (<code>openat</code> / NT relative handles) immune to working-directory races and TOCTOU traversal bugs. <a href="#/tut-files">See: tut-files</a></dd>
  <dt id="term-dsal">DSAL (<code>fast_io::dsal</code>) <span class="badge ok">Guide</span></dt>
  <dd>Data Structure Abstraction Layer (<code>&lt;fast_io_dsal/*.h&gt;</code>) providing freestanding-compatible containers like <code>fast_io::vector</code>, <code>fast_io::string</code>, and <code>fast_io::deque</code>. <a href="#/dsal">See: dsal</a></dd>
  <dt id="term-codecvt">Encoding Conversion (<code>mnp::code_cvt</code>) <span class="badge ok">Guide</span></dt>
  <dd>On-the-fly transcoding between UTF-8, UTF-16, UTF-32, <code>wchar_t</code>, and GB18030 across streams and strings without creating intermediate buffers. <a href="#/transcode">See: transcode</a></dd>
  <dt id="term-dev-to-concat-impl">Exact-Size Two-Pass String Builder <span class="badge info">[Dev]</span></dt>
  <dd>How <code>concat_std</code> accumulates exact reserve/scatter lengths before calling <code>resize_and_overwrite</code> once, and how <code>io::to</code> executes cleanly at <code>constexpr</code> time. <a href="#/to-concat">See: to-concat</a></dd>
  <dt id="term-c-file"><code>fast_io::c_file</code> <span class="badge ok">Guide</span></dt>
  <dd>Owning wrapper around C <code>&lt;cstdio&gt;</code> <code>FILE*</code> providing direct internal buffer access alongside <code>c_file_unlocked</code> and <code>c_io_observer</code>. <a href="#/legacy">See: legacy</a></dd>
  <dt id="term-concat-fast-io"><code>fast_io::concat_fast_io</code> <span class="badge ok">Guide</span></dt>
  <dd>Constructs a <code>fast_io::string</code> (from <code>&lt;fast_io_dsal/string.h&gt;</code>) with exact pre-computed size and full whitespace preservation. Always prefer explicit <code>concat_fast_io</code> or <code>concat_std</code> over deprecated <code>concat</code>. <a href="#/tut-strings">See: tut-strings</a></dd>
  <dt id="term-concat-std"><code>fast_io::concat_std</code> / <code>concatln_std</code> <span class="badge ok">Guide</span></dt>
  <dd>Builds a <code>std::string</code> (include <code>&lt;string&gt;</code> before <code>&lt;fast_io.h&gt;</code>) by sizing once upfront and preserving all spaces and newlines; also offers <code>w</code>, <code>u8</code>, <code>u16</code>, and <code>u32</code> variants. <a href="#/tut-strings">See: tut-strings</a></dd>
  <dt id="term-error"><code>fast_io::error</code> <span class="badge ok">Guide</span></dt>
  <dd>Lightweight error exception thrown on I/O or scan failure; prints directly with <code>io::perrln(e)</code> without RTTI message bloat and compares directly against <code>fast_io::parse_code</code> values. <a href="#/quickstart">See: quickstart</a></dd>
  <dt id="term-fpos"><code>fast_io::fpos</code> / <code>mnp::fpos</code> <span class="badge ok">Guide</span></dt>
  <dd>Coordinate type combining a signed/unsigned offset with a <code>seekdir</code> anchor for positioned operations such as <code>pprint</code> and <code>pscan</code>. <a href="#/tut-positioned">See: tut-positioned</a></dd>
  <dt id="term-ibuf-file"><code>fast_io::ibuf_file</code> <span class="badge ok">Guide</span></dt>
  <dd>Buffered input file wrapping <code>native_file</code> with an automatic input buffer—the everyday choice for <code>io::scan</code> over text or config files. <a href="#/tut-input">See: tut-input</a></dd>
  <dt id="term-io-temp"><code>fast_io::io_temp</code> <span class="badge ok">Guide</span></dt>
  <dd>Creates an OS-managed anonymous temporary file (via <code>io_temp()</code>) that supports bidirectional reads/writes and automatically cleans up on close. <a href="#/tut-files">See: tut-files</a></dd>
  <dt id="term-inplace-to"><code>fast_io::io::inplace_to</code> <span class="badge ok">Guide</span></dt>
  <dd>Overwrites an existing mutable variable or scan helper (such as a pre-reserved <code>std::string</code>) in place instead of allocating fresh string buffers per loop iteration. <a href="#/tut-strings">See: tut-strings</a></dd>
  <dt id="term-to"><code>fast_io::io::to&lt;T&gt;</code> <span class="badge ok">Guide</span></dt>
  <dd><code>constexpr</code>-capable formatter-plus-parser converting arguments into type <code>T</code> (<code>wto</code>/<code>u8to</code>/<code>u16to</code>/<code>u32to</code> for wide/UTF). Warning: <code>io::to&lt;std::string&gt;</code> stops at whitespace—use <code>concat_std</code> for full strings. <a href="#/tut-strings">See: tut-strings</a></dd>
  <dt id="term-iobuf-file"><code>fast_io::iobuf_file</code> <span class="badge ok">Guide</span></dt>
  <dd>Bidirectional buffered file combining both input and output buffers over an underlying device. <a href="#/buffers">See: buffers</a></dd>
  <dt id="term-native-file"><code>fast_io::native_file</code> <span class="badge ok">Guide</span></dt>
  <dd>Unbuffered OS-native file handle (alias of <code>posix_file</code> on POSIX or <code>win32_file</code>/<code>nt_file</code> on Windows) issuing direct syscalls without C stdio overhead. <a href="#/tut-files">See: tut-files</a></dd>
  <dt id="term-obuf-file"><code>fast_io::obuf_file</code> <span class="badge ok">Guide</span></dt>
  <dd>Buffered output file pairing <code>native_file</code> with a write buffer; automatically flushes when full, on explicit <code>io::flush</code>, or upon destruction. <a href="#/tut-output">See: tut-output</a></dd>
  <dt id="term-open-mode"><code>fast_io::open_mode</code> <span class="badge ok">Guide</span></dt>
  <dd>Strongly typed bitwise flags (<code>in</code>, <code>out</code>, <code>app</code>, <code>trunc</code>, <code>creat</code>, <code>excl</code>, <code>sync</code>, <code>direct</code>, <code>noreplace</code>) controlling file access, truncation, creation, and OS durability. <a href="#/tut-files">See: tut-files</a></dd>
  <dt id="term-parse-code"><code>fast_io::parse_code</code> <span class="badge ok">Guide</span></dt>
  <dd>Enumeration (<code>ok</code>, <code>end_of_file</code>, <code>invalid</code>, <code>overflow</code>, <code>partial</code>) returned by <code>parse_by_scan</code> and directly comparable against caught <code>fast_io::error</code> values. <a href="#/tut-input">See: tut-input</a></dd>
  <dt id="term-posix-file"><code>fast_io::posix_file</code> <span class="badge ok">Guide</span></dt>
  <dd>POSIX file-descriptor (<code>int fd</code>) wrapper issuing direct <code>read</code>, <code>write</code>, <code>pread</code>, <code>pwrite</code>, and <code>open</code> system calls on Linux, BSD, macOS, and Windows CRT. <a href="#/tut-files">See: tut-files</a></dd>
  <dt id="term-fixed-sci">Floating-Point Manipulators (<code>mnp::fixed</code> / <code>scientific</code> / <code>general</code> / <code>hexfloat</code>) <span class="badge ok">Guide</span></dt>
  <dd>Shortest exact decimal and hexadecimal float formatters. Note that <code>mnp::fixed(x, prec)</code> trims trailing zeroes unless <code>mnp::floating_precision::fractional_preserve_trailing_zero</code> is specified. <a href="#/tut-format">See: tut-format</a></dd>
  <dt id="term-dev-decay">Forwarding &amp; Value Decay (<code>io_print_forward</code>) <span class="badge info">[Dev]</span></dt>
  <dd>Normalization step simplifying references, C arrays, and wrappers once before dispatch to avoid instantiating redundant template combinations. <a href="#/print-dispatch">See: print-dispatch</a></dd>
  <dt id="term-freestanding">Freestanding Mode <span class="badge ok">Guide</span></dt>
  <dd>Using <code>&lt;fast_io_core.h&gt;</code> or <code>&lt;fast_io_freestanding.h&gt;</code> in OS kernels, embedded firmware, or builds using <code>-ffreestanding -fno-exceptions -fno-rtti</code> without hosted OS syscalls. <a href="#/install">See: install</a></dd>
  <dt id="term-zlib-crypto">Hash &amp; Compression Sinks (<code>sha256</code> / <code>zlib</code>) <span class="badge ok">Guide</span></dt>
  <dd>Cryptographic hash accumulators (<code>sha1</code>, <code>sha256</code>, <code>sha512</code>, <code>hmac</code>) and compression drivers behaving as normal printable/transmittable I/O devices. <a href="#/crypto">See: crypto</a></dd>
  <dt id="term-header-order">Header Inclusion Order <span class="badge ok">Guide</span></dt>
  <dd>Rule requiring standard headers like <code>&lt;string&gt;</code>, <code>&lt;string_view&gt;</code>, or <code>&lt;vector&gt;</code> to be included <em>before</em> <code>&lt;fast_io.h&gt;</code> so overloads such as <code>concat_std</code> become visible cleanly. <a href="#/install">See: install</a></dd>
  <dt id="term-cmake">Header-Only CMake Setup <span class="badge ok">Guide</span></dt>
  <dd><code>fast_io</code> has no precompiled library target in <code>CMakeLists.txt</code>: compile directly with <code>-I include</code> (C++20+) or define a CMake <code>INTERFACE</code> target pointing to <code>include/</code> plus <code>Threads::Threads</code>. <a href="#/install">See: install</a></dd>
  <dt id="term-hosted">Hosted Mode <span class="badge ok">Guide</span></dt>
  <dd>Full operating-system mode unlocked by <code>&lt;fast_io.h&gt;</code> or <code>&lt;fast_io_hosted.h&gt;</code>, providing files, directories, console streams, sockets, processes, and memory mapping. <a href="#/install">See: install</a></dd>
  <dt id="term-memory-file">In-Memory Buffers & Views (<code>ibuffer_view</code> / <code>obuffer_view</code>) <span class="badge ok">Guide</span></dt>
  <dd>Non-allocating stream devices backed by raw spans, arrays, or <code>std::string</code> references (<code>ibuffer_view</code>, <code>obuffer_view</code>, <code>ostring_ref</code>) supporting fast <code>print</code> and <code>scan</code> in RAM. <a href="#/tut-memory">See: tut-memory</a></dd>
  <dt id="term-playground">Interactive Playground <span class="badge ok">Guide</span></dt>
  <dd>Built-in browser simulator inside this documentation modeling stream printing, positioned offsets, region bounds, scanning, string conversion, and zero-copy transmission. <a href="#/playground">See: playground</a></dd>
  <dt id="term-debug-print"><code>io::debug_print</code> / <code>io::debug_println</code> <span class="badge ok">Guide</span></dt>
  <dd>Diagnostic print calls active in debug mode and compiled away cleanly when <code>FAST_IO_DISABLE_DEBUG_PRINT</code> is defined (or release debug-print suppression applies). <a href="#/tut-output">See: tut-output</a></dd>
  <dt id="term-flush"><code>io::flush</code> <span class="badge ok">Guide</span></dt>
  <dd>Explicitly drains any pending buffered output bytes in a user-space buffer (such as <code>obuf_file</code>) down to the underlying OS device without closing it. <a href="#/buffers">See: buffers</a></dd>
  <dt id="term-panic"><code>io::panic</code> / <code>io::panicln</code> <span class="badge ok">Guide</span></dt>
  <dd>Writes an unbuffered fatal diagnostic message directly to OS stderr and terminates the process immediately without returning. <a href="#/tut-output">See: tut-output</a></dd>
  <dt id="term-parse-by-scan"><code>io::parse_by_scan</code> <span class="badge ok">Guide</span></dt>
  <dd>Non-throwing contiguous memory scanner returning <code>{iter, code}</code> with a <code>fast_io::parse_code</code> status—ideal when invalid user input is routine and exceptions should be avoided. <a href="#/tut-input">See: tut-input</a></dd>
  <dt id="term-perr"><code>io::perr</code> / <code>io::perrln</code> <span class="badge ok">Guide</span></dt>
  <dd>Writes unbuffered diagnostic output straight to <code>fast_io::err()</code> (stderr) so errors appear promptly without depending on buffered stdout. <a href="#/tut-output">See: tut-output</a></dd>
  <dt id="term-pfill-rfill"><code>io::pfill</code> / <code>io::rfill</code> <span class="badge ok">Guide</span></dt>
  <dd>Repeatedly writes a pattern or byte sequence at a positioned offset (<code>pfill</code>) or within a bounded region (<code>rfill</code>) using <code>Pos</code> or <code>(off, anchor)</code> coordinates. <a href="#/tut-positioned">See: tut-positioned</a></dd>
  <dt id="term-print"><code>io::print</code> / <code>io::println</code> <span class="badge ok">Guide</span></dt>
  <dd>Primary type-safe variadic output functions writing directly to <code>fast_io::out()</code> or a specified output device; <code>println</code> appends a newline character. <a href="#/tut-output">See: tut-output</a></dd>
  <dt id="term-ptranscode-rtranscode"><code>io::ptranscode</code> / <code>io::rtranscode</code> <span class="badge ok">Guide</span></dt>
  <dd>Positioned and region variants of encoding transcode combining random-access <code>Pos</code>/<code>region_coordinate</code> coordinates on input and output devices. <a href="#/transcode">See: transcode</a></dd>
  <dt id="term-scan"><code>io::scan</code> <span class="badge ok">Guide</span></dt>
  <dd>Primary type-safe input parser skipping leading whitespace for tokens and storing parsed values into target variables or scan helpers; throws <code>fast_io::error</code> on EOF or malformed syntax. <a href="#/tut-input">See: tut-input</a></dd>
  <dt id="term-transmit"><code>io::transmit</code> / <code>sptransmit</code> / <code>srtransmit</code> <span class="badge ok">Guide</span></dt>
  <dd>Direct stream-to-stream, positioned, or region data transfer (<code>transmit</code>, <code>transmit_until_eof</code>, <code>sptransmit</code>, <code>srtransmit</code>) automatically selecting OS zero-copy fast paths where supported. <a href="#/tut-copy">See: tut-copy</a></dd>
  <dt id="term-dev-composition">Layer Composition &amp; Adapter Stacking <span class="badge info">[Dev]</span></dt>
  <dd>Design rules showing how buffer wrappers, codecvt decorators, and sinks preserve capability traits cleanly across arbitrary nesting. <a href="#/composition">See: composition</a></dd>
  <dt id="term-dev-formal">Lean 4 Formal Verification <span class="badge info">[Dev]</span></dt>
  <dd>Machine-checked mathematical specifications in Lean 4 proving buffer safety, numeric round-trip bounds, and capability graph invariants. <a href="#/formal-overview">See: formal-overview</a></dd>
  <dt id="term-i18n">Locale &amp; I18n (<code>&lt;fast_io_i18n.h&gt;</code>) <span class="badge ok">Guide</span></dt>
  <dd>Explicit opt-in locale formatting module (<code>native_l10n</code>) keeping locale overhead completely outside the default core library. <a href="#/i18n">See: i18n</a></dd>
  <dt id="term-manipulator">Manipulator (<code>fast_io::mnp::*</code>) <span class="badge ok">Guide</span></dt>
  <dd>Lightweight stateless wrapper controlling per-argument formatting, parsing, or coordinates (<code>hex</code>, <code>fixed</code>, <code>width</code>, <code>line_get</code>, <code>beg</code>) without mutating global stream state. <a href="#/tut-format">See: tut-format</a></dd>
  <dt id="term-mmap-file">Memory-Mapped File (<code>memory_map_file</code>) <span class="badge ok">Guide</span></dt>
  <dd>Maps OS file pages directly into process address space (<code>native_memory_map_file</code>) for zero-copy read scanning over large datasets. <a href="#/tut-memory">See: tut-memory</a></dd>
  <dt id="term-bin"><code>mnp::bin</code> / <code>mnp::bin0b</code> <span class="badge ok">Guide</span></dt>
  <dd>Binary integer formatting manipulators: <code>mnp::bin(n)</code> prints raw base-2 digits, whereas <code>mnp::bin0b(n)</code> prepends <code>0b</code>. <a href="#/tut-format">See: tut-format</a></dd>
  <dt id="term-boolalpha"><code>mnp::boolalpha</code> <span class="badge ok">Guide</span></dt>
  <dd>Formats a <code>bool</code> as <code>true</code> or <code>false</code> instead of the default numeric <code>1</code> or <code>0</code>. <a href="#/tut-format">See: tut-format</a></dd>
  <dt id="term-chvw"><code>mnp::chvw</code> <span class="badge ok">Guide</span></dt>
  <dd>Character-view manipulator ensuring a character or small integer prints as a single character glyph rather than a decimal integer. <a href="#/tut-format">See: tut-format</a></dd>
  <dt id="term-cond"><code>mnp::cond</code> <span class="badge ok">Guide</span></dt>
  <dd>Inline conditional formatting helper: <code>mnp::cond(flag, when_true, when_false)</code> emits the chosen branch inline even when the two arguments have different types. <a href="#/tut-format">See: tut-format</a></dd>
  <dt id="term-hex"><code>mnp::hex</code> / <code>hex0x</code> / <code>hexupper</code> <span class="badge ok">Guide</span></dt>
  <dd>Hexadecimal and arbitrary-base manipulators (<code>hex</code>, <code>hex0x</code>, <code>hexupper</code>, <code>hex0xupper</code>, and <code>base&lt;bs, shbase&gt;</code> / <code>baseupper</code> for bases 2–36). <a href="#/tut-format">See: tut-format</a></dd>
  <dt id="term-hex-get"><code>mnp::hex_get</code> / <code>mnp::hex0x_get</code> <span class="badge ok">Guide</span></dt>
  <dd>Input manipulators for <code>io::scan</code> and <code>io::inplace_to</code> parsing raw hex digits (<code>hex_get</code>) or optional/prefixed <code>0x</code> hex integers (<code>hex0x_get</code>). <a href="#/tut-input">See: tut-input</a></dd>
  <dt id="term-line-get"><code>mnp::line_get</code> / <code>mnp::whole_get</code> <span class="badge ok">Guide</span></dt>
  <dd>Input manipulators preserving whitespace: <code>line_get(str)</code> reads through the next newline, while <code>whole_get(str)</code> reads all remaining content until EOF. <a href="#/tut-input">See: tut-input</a></dd>
  <dt id="term-oct"><code>mnp::oct</code> / <code>mnp::oct0o</code> / <code>mnp::oct0</code> <span class="badge ok">Guide</span></dt>
  <dd>Octal integer manipulators formatting base-8 digits bare (<code>oct</code>), with <code>0o</code> prefix (<code>oct0o</code>), or with leading <code>0</code> (<code>oct0</code>). <a href="#/tut-format">See: tut-format</a></dd>
  <dt id="term-strvw"><code>mnp::os_c_str</code> / <code>mnp::strvw</code> <span class="badge ok">Guide</span></dt>
  <dd>Explicit text wrappers distinguishing null-terminated pointers (<code>os_c_str(ptr)</code>) or explicit ranges (<code>strvw(beg, end)</code>) from fixed <code>char[N]</code> buffers. <a href="#/tut-format">See: tut-format</a></dd>
  <dt id="term-pointervw"><code>mnp::pointervw</code> / <code>mnp::addrvw</code> <span class="badge ok">Guide</span></dt>
  <dd>Formats pointers (<code>pointervw(p)</code>) or integral addresses (<code>addrvw(val)</code>) in full fixed-width hexadecimal <code>0x...</code> form without printing <code>char const*</code> strings by mistake. <a href="#/tut-format">See: tut-format</a></dd>
  <dt id="term-dev-print-dispatch">Multi-Argument Print Pipeline <span class="badge info">[Dev]</span></dt>
  <dd>Compile-time batching fusing contiguous reserve-printable arguments into single buffer checks or scatter arrays across arbitrary argument lists. <a href="#/print-dispatch">See: print-dispatch</a></dd>
  <dt id="term-dev-numeric">Numeric Tables &amp; Dragonbox/Ryū Core <span class="badge info">[Dev]</span></dt>
  <dd>Multi-digit lookup tables, SIMD digit splitting, and exact binary-to-decimal IEEE-754 algorithms driving high-throughput integer and floating-point formatting. <a href="#/numeric">See: numeric</a></dd>
  <dt id="term-observer">Observer Handle (<code>io_observer</code>) <span class="badge ok">Guide</span></dt>
  <dd>Non-owning view over an open OS descriptor, handle, or <code>FILE*</code> (e.g., <code>native_io_observer</code>, <code>c_io_observer</code>) allowing I/O without taking ownership or closing the resource. <a href="#/tut-files">See: tut-files</a></dd>
  <dt id="term-dev-overflow-guard">Overflow-Free Digit Accumulation <span class="badge info">[Dev]</span></dt>
  <dd>Checked multiplication/addition thresholds inside <code>scan</code> reporting <code>parse_code::overflow</code> cleanly without invoking signed-integer UB. <a href="#/scan">See: scan</a></dd>
  <dt id="term-async-parallel">Parallel Chunk I/O <span class="badge ok">Guide</span></dt>
  <dd>Concurrent reads, writes, or transfers partitioned across disjoint file offsets or regions across worker threads (requires linking <code>-pthread</code> on POSIX). <a href="#/tut-parallel">See: tut-parallel</a></dd>
  <dt id="term-dev-parallel-algo">Parallel Region Partitioning <span class="badge info">[Dev]</span></dt>
  <dd>Internal chunk sizing, thread work partitioning, and barrier aggregation used by parallel file copy and processing routines. <a href="#/parallel-algorithms">See: parallel-algorithms</a></dd>
  <dt id="term-barriers"><code>pcommit_batch</code> / <code>rcommit_batch</code> <span class="badge ok">Guide</span></dt>
  <dd>Batch write-and-commit operations accepting positioned or region coordinates so multiple updates flush cleanly together. <a href="#/tut-transactions">See: tut-transactions</a></dd>
  <dt id="term-persist-region"><code>persist_region</code> / <code>tx::sync_range</code> <span class="badge ok">Guide</span></dt>
  <dd>Range-level durability primitives flushing dirty OS page-cache bytes for a specific offset/region range to non-volatile storage. <a href="#/tut-transactions">See: tut-transactions</a></dd>
  <dt id="term-ipc-socket">Pipes &amp; Sockets (<code>native_pipe</code> / <code>native_socket_file</code>) <span class="badge ok">Guide</span></dt>
  <dd>OS pipes, TCP/UDP sockets, and child-process I/O streams that work seamlessly with <code>io::print</code>, <code>io::scan</code>, and buffered wrappers. <a href="#/net-ipc">See: net-ipc</a></dd>
  <dt id="term-positioned-io">Positioned I/O (<code>pprint</code> / <code>pprintln</code> / <code>pscan</code>) <span class="badge ok">Guide</span></dt>
  <dd>Random-access operations taking <code>Pos</code> or <code>(off, sdir)</code> using <code>mnp::beg</code>/<code>cur</code>/<code>end</code> (<code>fpos</code> or <code>seekdir</code>), returning the absolute end offset. Note that <code>mnp::cur(n)</code> reads relative to the device stream cursor without moving it. <a href="#/tut-positioned">See: tut-positioned</a></dd>
  <dt id="term-dev-positioned-impl">Positioned Retry &amp; Offset Resolution <span class="badge info">[Dev]</span></dt>
  <dd>How <code>pread_all</code>/<code>pwrite_all</code> normalize <code>Pos</code> / <code>(off, sdir)</code> coordinates and loop safely over partial POSIX/Win32 positioned transfers. <a href="#/positioned">See: positioned</a></dd>
  <dt id="term-posix-error">POSIX / Win32 Error Codes <span class="badge ok">Guide</span></dt>
  <dd>OS failures stored inside <code>fast_io::error</code> alongside unified domain tags so <code>io::perrln(e)</code> formats localized OS diagnostics without <code>std::system_error</code>. <a href="#/quickstart">See: quickstart</a></dd>
  <dt id="term-dev-region-impl">Region Coordinate Validation <span class="badge info">[Dev]</span></dt>
  <dd>Static rejections (<code>cur</code>, negative constants, positive <code>end</code> constants) and runtime guards (<code>parse_code::invalid</code> on negative offset / <code>seekdir::cur</code>; <code>fast_io::error</code> Invalid argument on <code>mnp::end(+n)</code>) protecting region slices. <a href="#/region">See: region</a></dd>
  <dt id="term-region-io">Region I/O (<code>rprint</code> / <code>rprintln</code> / <code>rscan</code> / <code>subregion</code>) <span class="badge ok">Guide</span></dt>
  <dd>Bounded slice I/O using <code>region_coordinate</code> or <code>(off, anchor)</code> with <code>beg</code> or <code>end</code> only. Both <code>cur</code> (static <code>mnp::cur</code> or runtime <code>seekdir::cur</code>) and positive end offsets (<code>mnp::end(+n)</code> throws <code>fast_io::error</code> Invalid argument) are invalid. <a href="#/tut-positioned">See: tut-positioned</a></dd>
  <dt id="term-dev-contiguous">Reserve-Printable Pre-sizing (<code>print_reserve_define</code>) <span class="badge info">[Dev]</span></dt>
  <dd>Mechanism allowing fixed-bound types (integers, floats, pointers) to format directly into an output buffer span in one pass without heap allocations. <a href="#/print">See: print</a></dd>
  <dt id="term-dev-scan-ctx">Resumable Scan State Machine <span class="badge info">[Dev]</span></dt>
  <dd>Two-tier parser contract (<code>scan_contiguous_define</code> vs. <code>scan_context_define</code>) letting scanners pause cleanly at buffer refill boundaries. <a href="#/scan">See: scan</a></dd>
  <dt id="term-dev-io-scatter">Scatter-Gather Syscalls (<code>io_scatter_t</code>) <span class="badge info">[Dev]</span></dt>
  <dd>Vectorized descriptor arrays allowing unbuffered devices to transmit multiple disjoint string spans in a single <code>writev</code> or <code>WSASend</code> call. <a href="#/stream">See: stream</a></dd>
  <dt id="term-layer-cast">Six-Layer File Stack <span class="badge ok">Guide</span></dt>
  <dd>The hierarchy <code>wine_file</code> → <code>nt_file</code> → <code>win32_file</code> → <code>posix_file</code> → <code>c_file</code> → <code>filebuf_file</code>: move upward to wrap ownership, or <code>static_cast</code> downward to inspect lower-level <code>*_io_observer</code> handles. <a href="#/tut-files">See: tut-files</a></dd>
  <dt id="term-standard-streams">Standard Streams (<code>out()</code> / <code>err()</code> / <code>in()</code> / <code>u8out()</code>) <span class="badge ok">Guide</span></dt>
  <dd>Direct unbuffered OS/UTF-8 console stream functions: <code>fast_io::out()</code>, <code>err()</code>, <code>in()</code>, and UTF-8 <code>u8out()</code>/<code>u8err()</code>/<code>u8in()</code>. For wide output, use <code>wc_stdout()</code> or <code>native_stdout&lt;wchar_t&gt;()</code> (there is no <code>wout()</code>). <a href="#/tut-output">See: tut-output</a></dd>
  <dt id="term-dev-status-define">Status &amp; Dynamic Print Hooks (<code>status_io_print_define</code>) <span class="badge info">[Dev]</span></dt>
  <dd>Extension point for variable-length objects and structured types whose output size is unknown ahead of time, streaming directly onto the target output handle. <a href="#/custom-types">See: custom-types</a></dd>
  <dt id="term-cxx-stream-interop"><code>std::streambuf</code> Interop (<code>filebuf_file</code>) <span class="badge ok">Guide</span></dt>
  <dd>Top layer of the file stack letting you interoperate directly with C++ <code>&lt;iostream&gt;</code> and <code>std::filebuf</code> without re-opening underlying handles. <a href="#/legacy">See: legacy</a></dd>
  <dt id="term-dev-concept-tree">Stream &amp; Device Concept Tree <span class="badge info">[Dev]</span></dt>
  <dd>Capability lattice organizing devices into input/output streams, buffer streams, positioned devices, bounded regions, and asynchronous primitives. <a href="#/concept-tree">See: concept-tree</a></dd>
  <dt id="term-stream-io">Stream I/O <span class="badge ok">Guide</span></dt>
  <dd>Sequential cursor-based I/O (<code>io::print</code>, <code>io::scan</code>) where each call reads or writes from the device’s current position and advances that cursor monotonically. <a href="#/tut-output">See: tut-output</a></dd>
  <dt id="term-subregion"><code>subregion</code> <span class="badge ok">Guide</span></dt>
  <dd>Member helper slicing a bounded child region from an existing region device via <code>subregion(pos, len)</code>, <code>subregion(off, anchor, len)</code>, or <code>subregion(off, len, anchor)</code>. <a href="#/tut-positioned">See: tut-positioned</a></dd>
  <dt id="term-drivers">Third-Party Drivers (<code>&lt;fast_io_driver/*.h&gt;</code>) <span class="badge ok">Guide</span></dt>
  <dd>Adapters connecting Qt, Boost.Asio, OpenSSL, zlib, LLVM, Python, and WinRT streams directly to <code>fast_io</code> printing and scanning. <a href="#/drivers">See: drivers</a></dd>
  <dt id="term-dev-transactional">Transactional Durability Protocol <span class="badge info">[Dev]</span></dt>
  <dd>Internal ordering of temporary staging writes, kernel cache barriers (<code>fsync</code>/<code>FlushFileBuffers</code>), and atomic directory metadata swaps. <a href="#/transactional">See: transactional</a></dd>
  <dt id="term-atomic-pwrite"><code>tx::atomic_pwrite_all_bytes</code> / <code>tx::atomic_rwrite_all_bytes</code> <span class="badge ok">Guide</span></dt>
  <dd>Transactional positioned/region helpers taking <code>Pos</code> or <code>(off, anchor)</code> (plus bounded region semantics on <code>rwrite</code>) to write byte spans with crash-safe commit semantics. <a href="#/tut-transactions">See: tut-transactions</a></dd>
  <dt id="term-utf-streams">UTF-8 / Wide / UTF-16 / UTF-32 Families <span class="badge ok">Guide</span></dt>
  <dd>Consistent character-width prefixes across strings and streams: bare (<code>char</code>), <code>w</code> (<code>wchar_t</code>), <code>u8</code> (<code>char8_t</code>), <code>u16</code> (<code>char16_t</code>), and <code>u32</code> (<code>char32_t</code>). <a href="#/tut-output">See: tut-output</a></dd>
  <dt id="term-ws-skip">Whitespace Skipping vs. Exact Reads <span class="badge ok">Guide</span></dt>
  <dd>By default <code>io::scan</code> skips leading ASCII whitespace when reading numbers or token strings; use <code>mnp::line_get</code>, <code>mnp::whole_get</code>, or <code>mnp::ch_get</code> when exact whitespace must be kept. <a href="#/tut-input">See: tut-input</a></dd>
  <dt id="term-file-loader">Whole-File Loading (<code>native_file_loader</code> / <code>whole_get</code>) <span class="badge ok">Guide</span></dt>
  <dd>Reads an entire file cleanly into contiguous memory (<code>native_file_loader</code> or <code>io::scan(file, mnp::whole_get(str))</code>) for instant zero-syscall subsequent parsing. <a href="#/tut-memory">See: tut-memory</a></dd>
  <dt id="term-width">Width &amp; Alignment (<code>mnp::left</code> / <code>right</code> / <code>middle</code> / <code>internal</code>) <span class="badge ok">Guide</span></dt>
  <dd>Field width, alignment, and fill-character manipulators (e.g., <code>mnp::right(42, 6, '0')</code> emits <code>000042</code>; <code>internal</code> places sign before fill padding). <a href="#/tut-format">See: tut-format</a></dd>
  <dt id="term-win32-nt-file"><code>win32_file</code> &amp; <code>nt_file</code> <span class="badge ok">Guide</span></dt>
  <dd>Windows kernel handle wrappers: <code>win32_file</code> uses Win32 APIs while <code>nt_file</code> calls native NT system services directly. <a href="#/tut-files">See: tut-files</a></dd>
  <dt id="term-dev-transmit-impl">Zero-Copy Transmit Dispatch (<code>sendfile</code> / <code>copy_file_range</code>) <span class="badge info">[Dev]</span></dt>
  <dd>Compile-time cascade selecting Linux/BSD <code>copy_file_range</code>/<code>sendfile</code>, buffer-pair transfers, or chunked memory loops depending on both devices’ capabilities. <a href="#/transmit">See: transmit</a></dd>
</dl>

<div class="callout note">
  <p class="callout-title">Want to know how it works?</p>
  <p>Explore the complete <a href="#/api-index">API Index</a> and <a href="#/header-map">Header Map</a>, or cross over to the Developer Docs starting at <a href="#/cdp-intro">Concept-Driven Polymorphism</a> and <a href="#/architecture">Architecture Overview</a>.</p>
</div>
`
});
