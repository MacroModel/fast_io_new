FIO.page('en', 'buffers', {
  title: 'Buffered Files & Streams',
  lead: 'Choose between unbuffered native_file and buffered obuf_file, ibuf_file, and iobuf_file, control automatic and explicit flushes via output_stream_buffer_flush, share files safely across threads with lockable streams, or format straight into RAM with buffer views.',
  badges: [
    { text: 'User Guide', kind: 'ok' },
    { text: 'Interactive Animation', kind: 'info' }
  ],
  html: String.raw`
<h2 id="buffered-vs-unbuffered">1. Buffered vs. Unbuffered: Which One Should You Pick?</h2>
<p>Every small call on an unbuffered <code>fast_io::native_file</code> (or <code>fast_io::out()</code>) issues an immediate OS system call. Wrapping a file in <code>obuf_file</code>, <code>ibuf_file</code>, or <code>iobuf_file</code> places a fast in-memory buffer in front of the OS handle so thousands of tiny writes or token scans collapse into a handful of large block transfers.</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Device Type</th><th>Direction &amp; Buffer</th><th>When to Use It</th></tr></thead>
  <tbody>
    <tr><td><code>fast_io::native_file</code></td><td>Direct OS handle (no RAM buffer)</td><td>Random-access <code>pprint</code>/<code>pscan</code>, bounded file regions, immediate trace logs, or large single-buffer writes.</td></tr>
    <tr><td><code>fast_io::obuf_file</code></td><td>Buffered output stream</td><td>Writing logs, CSV/JSON reports, formatted tables, or many sequential <code>io::println</code> records.</td></tr>
    <tr><td><code>fast_io::ibuf_file</code></td><td>Buffered input stream</td><td>Parsing large text files line-by-line or token-by-token with <code>io::scan</code>.</td></tr>
    <tr><td><code>fast_io::iobuf_file</code></td><td>Buffered input + output stream</td><td>Temporary work files (<code>io_temp</code>) or sequential read/write scratch streams where you flush and rewind between phases.</td></tr>
  </tbody>
</table>
</div>

<h2 id="flush-lifecycle">2. Automatic &amp; Explicit Flushing (<code>output_stream_buffer_flush</code>)</h2>
<p>An output buffer stays purely in RAM until one of three events happens:</p>
<ol class="steps">
  <li><strong>Buffer capacity is reached</strong>: when a write would overflow the remaining room in the buffer, <code>fast_io</code> flushes the accumulated block to the OS handle automatically.</li>
  <li><strong>Explicit flush call</strong>: call <code>fast_io::operations::output_stream_buffer_flush(bf)</code> whenever downstream readers, metadata queries (such as <code>file_size</code>), or child processes need to see bytes immediately.</li>
  <li><strong>Closing or destruction</strong>: calling <code>bf.close()</code> (recommended when you want to handle write errors explicitly) or letting <code>bf</code> leave scope flushes remaining buffered bytes and closes the underlying handle.</li>
</ol>

<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::operations::output_stream_buffer_flush(OutStream &&out);
void fast_io::operations::io_stream_rewind_bytes(SeekableHandle &&handle);

// Example: flushing and rewinding iobuf_file to read back what you just wrote
fast_io::operations::output_stream_buffer_flush(iob);
fast_io::operations::io_stream_rewind_bytes(iob.handle);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>out</code></td><td>Buffered output stream</td><td><code>obuf_file</code>, <code>iobuf_file</code>, <code>obuf_file_lockable</code>, or custom <code>basic_io_buffer</code>.</td><td>Sends all buffered bytes down to the underlying OS handle without closing the stream.</td></tr>
      <tr><td><code>handle</code></td><td>Seekable inner handle</td><td>Underlying OS handle (for example <code>iob.handle</code> inside <code>iobuf_file</code>).</td><td>Always flush an <code>iobuf_file</code> before rewinding <code>iob.handle</code> so the OS cursor resets after pending writes leave RAM.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>void</code>.</div>
  <div class="throws"><strong>Throws:</strong> Throws <code>fast_io::error</code> if the OS write or seek syscall fails.</div>
</div>
</div>

<h2 id="visual-anim">3. Watch Buffering &amp; Overflow Flush Step by Step</h2>
<p>Watch an 8-byte output buffer collect <code>"FAST_IO=12345"</code>: the first 8 bytes fit inside RAM (0 disk syscalls), writing byte 9 triggers an automatic 8-byte flush, and the remaining <code>"12345"</code> stays buffered until flushed or closed:</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"print-buffered","value":"FAST_IO=12345","bufSize":8}'></div>

<h2 id="thread-safe-and-views">4. Thread-Safe Locked Streams &amp; RAM Buffer Views</h2>
<p>If multiple worker threads emit log lines to the same file, switch from <code>obuf_file</code> to <code>fast_io::obuf_file_lockable</code> (or <code>ibuf_file_lockable</code> / <code>iobuf_file_lockable</code>). Every <code>io::print</code> / <code>io::println</code> acquires the stream's built-in lock for the entire record so concurrent lines never interleave mid-word.</p>
<p>For zero-allocation in-memory formatting without any OS handle at all, use <code>fast_io::obuffer_view</code> and <code>fast_io::ibuffer_view</code> on your own stack array.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Thread-safe buffered streams (include <fast_io_device.h>):
fast_io::obuf_file_lockable log(path_or_tag, open_mode...);
fast_io::ibuf_file_lockable  locked_in(path_or_tag, open_mode...);
fast_io::iobuf_file_lockable locked_io(path_or_tag, open_mode...);

// In-memory caller-owned buffer streams (include <fast_io.h>):
fast_io::obuffer_view obv(char *first, char *last);
fast_io::ibuffer_view ibv(char const *first, char const *last);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>path_or_tag</code></td><td>Path or <code>fast_io::io_temp</code></td><td>Same constructor arguments as <code>obuf_file</code> / <code>ibuf_file</code> / <code>iobuf_file</code>.</td><td>Acquires an internal mutex around every read, write, and flush automatically; inspect inner file via <code>log.handle.handle</code>.</td></tr>
      <tr><td><code>open_mode...</code></td><td>Optional mode &amp; perms</td><td>Optional <code>fast_io::open_mode</code> bitmask and <code>fast_io::perms</code>.</td><td>Defaults match the non-lockable buffered stream counterparts.</td></tr>
      <tr><td><code>first, last</code></td><td>Pointer pair</td><td>Half-open caller buffer <code>[first, last)</code> wrapped by <code>obuffer_view</code> or <code>ibuffer_view</code>.</td><td>Use <code>obv.cbegin(), obv.cend()</code> (or <code>obv.data(), obv.size()</code>) to inspect written bytes.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Owning locked stream objects or lightweight non-owning RAM views.</div>
  <div class="throws"><strong>Throws:</strong> Lockable streams throw <code>fast_io::error</code> on file open/I/O failures; <code>obuffer_view</code>/<code>ibuffer_view</code> throw if capacity is exceeded or EOF is reached while scanning.</div>
</div>
</div>

<h2 id="compiled-example">5. Complete Compiled Example</h2>
<p>Compiled and executed with <code>g++ -std=c++26 -O2 -I include -pthread</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_buffers_demo.cc">
#include <cstddef>
#include <string>
#include <string_view>
#include <thread>
#include <vector>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace ops = fast_io::operations;

using tiny_traits = fast_io::basic_io_buffer_traits<
	fast_io::buffer_mode::out, fast_io::native_global_allocator, void, char, 0u, 8u>;
using tiny_obuf = fast_io::basic_io_buffer<fast_io::native_io_observer, tiny_traits>;

int main()
{
	// 1. RAM buffering & automatic flush on overflow vs explicit flush
	fast_io::native_file raw_file(fast_io::io_temp);
	{
		tiny_obuf ob(raw_file);
		io::print(ob, "FAST_");
		io::println("after 'FAST_': buffered=",
			ob.output_buffer.buffer_curr - ob.output_buffer.buffer_begin,
			" on_disk=", fast_io::file_size(raw_file));

		io::print(ob, "IO="); // 5 + 3 = 8 B fits exactly inside 8 B buffer!
		io::println("after 'IO=': buffered=",
			ob.output_buffer.buffer_curr - ob.output_buffer.buffer_begin,
			" on_disk=", fast_io::file_size(raw_file));

		io::print(ob, "12345"); // triggers auto-flush of 8 B, buffers 5 B
		io::println("after '12345': buffered=",
			ob.output_buffer.buffer_curr - ob.output_buffer.buffer_begin,
			" on_disk=", fast_io::file_size(raw_file));

		ops::output_stream_buffer_flush(ob); // explicit flush of remainder
		io::println("after flush: buffered=",
			ob.output_buffer.buffer_curr - ob.output_buffer.buffer_begin,
			" on_disk=", fast_io::file_size(raw_file));
	}

	// 2. Switching iobuf_file from write to read: flush + rewind underlying handle
	{
		fast_io::iobuf_file iob(fast_io::io_temp);
		io::println(iob, "port ", 8080);
		ops::output_stream_buffer_flush(iob);
		ops::io_stream_rewind_bytes(iob.handle);
		std::string key;
		int port{};
		io::scan(iob, key, port);
		io::println("iobuf_file scan: ", key, "=", port);
	}

	// 3. Thread-safe locked stream across 4 threads (zero interleaved lines)
	{
		fast_io::obuf_file_lockable log(fast_io::io_temp);
		{
			std::vector<std::jthread> workers;
			for (int tid = 0; tid < 4; ++tid)
			{
				workers.emplace_back([&log, tid] {
					io::println(log, "worker=", tid, " status=ok");
				});
			}
		}
		ops::output_stream_buffer_flush(log);
		io::println("locked_bytes=", fast_io::file_size(log.handle.handle));
	}

	// 4. Zero-allocation RAM buffer views
	char ram[32]{};
	fast_io::obuffer_view obv(ram, ram + sizeof(ram));
	io::print(obv, "99 100");
	fast_io::ibuffer_view ibv(obv.cbegin(), obv.cend());
	int a{}, b{};
	io::scan(ibv, a, b);
	io::println("ram_views: ", a, "+", b, "=", a + b);
}
</script>
<script type="text/x-code" data-lang="text" data-title="Observed output (stdout)">
after 'FAST_': buffered=5 on_disk=0
after 'IO=': buffered=8 on_disk=0
after '12345': buffered=5 on_disk=8
after flush: buffered=0 on_disk=13
iobuf_file scan: port=8080
locked_bytes=76
ram_views: 99+100=199
</script>

<div class="callout note">
  <p class="callout-title">Want to know how it works?</p>
  <p>Next up in the User Guide: <a href="#/transcode">Encoding Conversion &amp; Line Endings</a> for streaming UTF, GB18030, Base64, and CRLF adapters. Want the internal buffer pointer state machine (<code>buffer_begin</code> / <code>buffer_curr</code> / <code>buffer_end</code>) and stream normalization details? See <a href="#/stream">S · Stream Model &amp; Buffering</a>.</p>
</div>
`
});
