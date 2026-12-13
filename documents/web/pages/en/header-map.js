FIO.page('en', 'header-map', {
  title: 'Header Organization & Include Map',
  lead: 'Authoritative dependency map of all top-level entry headers under include/, internal implementation subtrees, freestanding vs. hosted guarantees, and C++20 module partition alignment.',
  badges: [
    { kind: 'accent', text: '10 Root Headers' },
    { kind: 'info', text: '11 Internal Subtrees' },
    { kind: 'ok', text: 'Freestanding -> Hosted' }
  ],
  html: String.raw`
<h2 id="entry-headers">1. Public Entry Headers Under <code>include/</code></h2>
<p><code>fast_io</code> is strictly header-only with modular, zero-cost compile-time boundaries: pick the lowest layer that satisfies your environment (bare-metal freestanding kernels vs. full OS hosted applications) (<a href="#/install">Build &amp; Install</a>).</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Header</th><th>Transitive Stack / Includes</th><th>Environment</th><th>Primary Namespaces &amp; Exposed Components</th></tr></thead>
  <tbody>
    <tr><td><a class="src" data-src="include/fast_io_concept.h" data-line="1">fast_io_concept.h</a></td><td><code>fast_io_core_impl/concepts/impl.h</code> (zero OS deps)</td><td>Freestanding (<code>&lt;version&gt;</code>, <code>&lt;concepts&gt;</code>, <code>&lt;type_traits&gt;</code>)</td><td><code>fast_io</code> (Value &amp; SRP Device concepts, <code>tx</code>/<code>parallel</code>/<code>async</code> concept hierarchy, §1–9 formal spec).</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_core.h" data-line="1">fast_io_core.h</a></td><td>Includes <code>fast_io_concept.h</code> + freestanding algorithms</td><td>Freestanding (no heap / no OS syscalls required)</td><td><code>fast_io::{io, mnp, operations, tx, parallel}</code>: bit/endian ops, integer/codecvt formatting, <code>parse_by_scan</code>, <code>to</code>, <code>concat</code> engines, buffer/region views.</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_freestanding.h" data-line="1">fast_io_freestanding.h</a></td><td>Includes <code>fast_io_core.h</code> + floating / buffer / async cores</td><td>Freestanding + allocator / exception support</td><td>Adds buffered streams (<code>basic_io_buffer</code>), decorators/filters, floating-point Ryu/Grisu printers, serializers, coroutine async primitives, <code>tx::write_batch</code>.</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_hosted.h" data-line="1">fast_io_hosted.h</a></td><td>Includes <code>fast_io_freestanding.h</code> + platform syscalls</td><td>Hosted OS (Linux, BSD, macOS, Windows, WASI)</td><td><code>native_file</code>, <code>posix_file</code>, <code>win32_file</code>, <code>nt_file</code>, <code>zw_file</code>, file loaders, mmap, threads/<code>work_stealing_pool</code>, <code>io_uring</code>/IOCP rings, IPC, processes.</td></tr>
    <tr><td><a class="src" data-src="include/fast_io.h" data-line="1">fast_io.h</a></td><td>Includes <code>fast_io_hosted.h</code> + <code>fast_io_legacy_impl/io.h</code></td><td>Hosted OS (Default primary entry)</td><td>Adds <code>fast_io::io::print/println/perr/panic/scan</code> convenience facades on standard console streams alongside full hosted features.</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_device.h" data-line="1">fast_io_device.h</a></td><td>Includes <code>fast_io_hosted.h</code> + concrete typed wrappers</td><td>Hosted OS</td><td>Typed buffered/locked file aliases: <code>ibuf_file</code>, <code>obuf_file</code>, <code>iobuf_file</code>, <code>u8obuf_file</code>, <code>native_pipe</code>, <code>native_socket_file</code>, <code>dir_file</code>.</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_crypto.h" data-line="1">fast_io_crypto.h</a></td><td><code>fast_io_crypto/primitives.h</code> + <code>manipulators.h</code></td><td>Freestanding (pure CPU crypto/hashing)</td><td><code>sha1</code>, <code>sha256</code>, <code>sha512</code>, <code>md5</code>, <code>blake3</code>, <code>hmac</code>, AES/ChaCha primitives, <code>mnp::hash_digest*</code> manipulators (<a href="#/crypto">Crypto</a>).</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_hosted_crypto.h" data-line="1">fast_io_hosted_crypto.h</a></td><td>Includes <code>fast_io_hosted.h</code> + <code>fast_io_crypto.h</code></td><td>Hosted OS</td><td><code>fast_io_crypto/platforms/impl.h</code> (hardware OS random/crypto offload), <code>fast_io_crypto/secure/</code> (AEAD, HPKE, TLS 1.3), public-key manipulators.</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_i18n.h" data-line="1">fast_io_i18n.h</a></td><td>Includes <code>fast_io_hosted.h</code> + <code>fast_io_i18n/*</code></td><td>Hosted OS</td><td><code>native_l10n</code>, <code>basic_lc_imbue</code>, locale-aware numeric/time formatting (<a href="#/i18n">i18n</a>).</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_legacy.h" data-line="1">fast_io_legacy.h</a></td><td>Includes <code>&lt;streambuf&gt;</code>, <code>&lt;fstream&gt;</code>, <code>&lt;sstream&gt;</code> + <code>fast_io.h</code></td><td>Hosted OS with C++ Standard Streams</td><td><code>filebuf_file</code>, <code>basic_filebuf_io_observer</code>, direct glibc/libstdc++/libc++/MSVC STL internal buffer interop (<a href="#/legacy">Legacy Interop</a>).</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_format/format.h" data-line="1">fast_io_format/*.h</a></td><td><code>print.h</code>, <code>to.h</code>, <code>concat_std.h</code>, <code>concat_fast_io.h</code>, <code>async_print.h</code></td><td>Freestanding / Hosted (standalone facade)</td><td>Modern format-free facades <code>fast_io::fmt::{print, pprint, rprint, to, concat_std, concat_fast_io}</code> (<a href="#/to-concat">to &amp; concat</a>).</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_dsal/string.h" data-line="1">fast_io_dsal/*.h</a></td><td>Per-container headers (<code>vector.h</code>, <code>string.h</code>, <code>deque.h</code>, …)</td><td>Freestanding</td><td>Data Structure Abstraction Layer containers + <code>fast_io::concat_fast_io</code> without stdlib allocator bloat (<a href="#/dsal">DSAL</a>).</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_driver/yyjson.h" data-line="1">fast_io_driver/*.h</a></td><td>Opt-in third-party adapters (29 headers)</td><td>Hosted / Kernel / Third-Party SDK</td><td>Boost.Asio, OpenSSL, Qt, MFC, LLVM, zlib, yyjson, TBB, CapStone, Win32, NT/Linux kernel drivers (<a href="#/drivers">Drivers</a>).</td></tr>
  </tbody>
</table>
</div>

<h2 id="directory-tree">2. Internal Implementation Subtrees Under <code>include/</code></h2>
<div class="table-wrap">
<table>
  <thead><tr><th>Directory</th><th>Role &amp; Architectural Responsibility</th></tr></thead>
  <tbody>
    <tr><td><a class="src" data-src="include/fast_io_core_impl/operations/impl.h" data-line="1">include/fast_io_core_impl/</a></td><td>Core operation dispatchers (<code>printimpl</code>, <code>readimpl</code>, <code>writeimpl</code>, <code>region</code>, <code>transmitimpl</code>, <code>transcodeimpl</code>, <code>parallel</code>, <code>transactional</code>, <code>refs</code> pointer decay), manipulators, codecvt, and integer parsing/formatting.</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="1">include/fast_io_freestanding_impl/</a></td><td>Buffered stream wrappers (<code>io_buffer/</code>), decorators/filters, <code>auto_indent</code>, serialization codecs, and coroutine async state/operations (<code>async/</code>).</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_hosted/platforms/posix.h" data-line="1">include/fast_io_hosted/</a></td><td>OS syscall wrappers and concrete platform devices: POSIX, Win32, NT/Zw, Wine, async kernel rings (<code>io_uring</code>, IOCP, kqueue), threads, sockets, processes, and mmap file loaders (<code>file_loaders/</code>).</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="1">include/fast_io_legacy_impl/</a></td><td>Zero-copy buffer pointer hacks bridging C <code>FILE*</code> (glibc, musl, BSD, MSVCRT, UCRT) and C++ <code>std::basic_streambuf</code> (libstdc++, libc++, MSVC STL) into fast_io.</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_dsal/vector.h" data-line="1">include/fast_io_dsal/</a></td><td>Stand-alone containers (<code>vector</code>, <code>string</code>, <code>deque</code>, <code>list</code>, <code>forward_list</code>, <code>array</code>, <code>span</code>, <code>tuple</code>, <code>stack</code>, <code>queue</code>, <code>priority_queue</code>, <code>bitvec</code>, <code>str_btree_set</code>) and allocators.</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_driver/timer.h" data-line="1">include/fast_io_driver/</a></td><td>Opt-in adapter headers for external C/C++ toolkits, OS kernels, cryptography toolkits, timers, and JSON/compression engines.</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_crypto/primitives.h" data-line="1">include/fast_io_crypto/</a></td><td>Constant-time and SIMD-accelerated hashes, HMACs, ciphers, hardware crypto instructions, and stream hashing wrappers.</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_crypto/secure/aead.h" data-line="1">include/fast_io_crypto/secure/</a></td><td>Higher-level cryptographic protocols including AEAD framing, Curve25519/X448, ECDSA, HPKE, RFC 8188 streams, and TLS 1.3 helpers.</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_format/print.h" data-line="1">include/fast_io_format/</a></td><td>Semantic formatting facades separating direct argument formatting from string formatting syntax (<code>print</code>, <code>async_print</code>, <code>concat_std</code>, <code>concat_fast_io</code>, <code>to</code>).</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_i18n/lc.h" data-line="1">include/fast_io_i18n/</a></td><td>POSIX-style compiled locale tables (<code>lc_locale</code>), numeric/monetary/time formatters, and localized output stream wrappers.</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_unit/floating.h" data-line="1">include/fast_io_unit/</a></td><td>Domain unit codecs integrated with fast_io: IEEE-754 floating-point (Ryu/Grisu), Base64, bitset, complex, chrono/timespec, filesystem paths, GB18030, UTF, and std::string scan/concat bindings.</td></tr>
  </tbody>
</table>
</div>

<h2 id="architecture-layers">3. Layered Header &amp; File Stack (from <code>AGENTS.md</code>)</h2>
<p><code>fast_io</code> organizes both compilation headers and concrete OS handle types into clean linear layers:</p>
<div class="grid-2">
  <div class="card">
    <h4>5 Compilation Package Layers</h4>
    <p>1. <code>fast_io_concept.h</code> (Concepts) &rarr; 2. <code>fast_io_core.h</code> (Freestanding Primitives) &rarr; 3. <code>fast_io_freestanding.h</code> (Buffered / Async) &rarr; 4. <code>fast_io_hosted.h</code> (OS Platforms) &rarr; 5. <code>fast_io.h</code> (Full + Legacy Console Interop).</p>
  </div>
  <div class="card">
    <h4>6 File Handle Inheritance Stack</h4>
    <p>Bottom &rarr; Top (Move semantics): <code>wine_file</code> &rarr; <code>nt_file</code> &rarr; <code>win32_file</code> &rarr; <code>posix_file</code> &rarr; <code>c_file</code> &rarr; <code>filebuf_file</code>.<br>Top &rarr; Bottom: <code>static_cast</code> to lower-level <code>*_io_observer</code> (<a href="#/device-layers">Device Layers</a>).</p>
  </div>
</div>

<h2 id="inclusion-contract">4. Inclusion Order &amp; Preprocessor Switches</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Include C++ STL headers whose traits fast_io hooks BEFORE <fast_io.h>:
#include <string>
#include <string_view>
// Optional opt-out macro before including fast_io:
// #define FAST_IO_DISABLE_FLOATING_POINT
#include <fast_io.h>
#include <fast_io_device.h>
</script>
<div class="api-body">
  <p>Because <a class="src" data-src="include/fast_io_hosted.h" data-line="1">fast_io_hosted.h</a> and <a class="src" data-src="include/fast_io_i18n.h" data-line="14">fast_io_i18n.h</a> detect stdlib header include guards (such as <code>_GLIBCXX_STRING</code>, <code>_GLIBCXX_STRING_VIEW</code>, <code>_LIBCPP_STRING</code>) without forcing heavyweight standard headers on minimal builds, standard containers are hooked cleanly when included before <code>&lt;fast_io.h&gt;</code>.</p>
  <table class="params">
    <thead><tr><th>Switch / Header Order</th><th>Type</th><th>Effect &amp; Valid Context</th><th>Default / Notes</th></tr></thead>
    <tbody>
      <tr><td><code>&lt;string&gt;</code> / <code>&lt;string_view&gt;</code> first</td><td>Include order</td><td>Activates zero-copy <code>std::string</code> / <code>std::string_view</code> print &amp; scan overloads while preserving lightweight freestanding builds when omitted.</td><td>Always recommended in hosted STL programs.</td></tr>
      <tr><td><code>&lt;streambuf&gt;</code> / <code>&lt;fstream&gt;</code> before <code>fast_io_legacy.h</code></td><td>Include order</td><td>Exposes <code>filebuf_file</code> and standard streambuf observer conversions cleanly.</td><td>Already handled automatically inside <code>&lt;fast_io_legacy.h&gt;</code>.</td></tr>
      <tr><td><code>FAST_IO_DISABLE_FLOATING_POINT</code></td><td>Macro guard</td><td>Skips <code>fast_io_unit/floating/impl.h</code> (used when building strict integer-only freestanding targets without FP runtime support).</td><td>Undefined by default (full IEEE-754 Ryu support enabled).</td></tr>
      <tr><td><code>__HERBCEPTIONS__</code> / <code>-fherbceptions</code></td><td>Compiler dialect</td><td>Switches <code>FAST_IO_HERBCEPTIONS_THROWS</code> error propagation to deterministic Herbceptions static exception paths when supported.</td><td>Standard C++ exceptions on GCC/Clang/MSVC.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Build Footprint:</strong> Freestanding targets compile cleanly with zero C/C++ standard runtime overhead by starting at <code>&lt;fast_io_core.h&gt;</code>.</div>
  <div class="throws"><strong>Diagnostics:</strong> Including hosted/legacy headers from a non-C++ or pre-C++20 translation unit triggers an immediate clean <code>#error</code>.</div>
</div>
</div>
`
});
