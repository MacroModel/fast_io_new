FIO.page('en', 'transcode', {
  title: 'Encoding Conversion & Line Endings',
  lead: 'Convert seamlessly between UTF-8, UTF-16, UTF-32, and GB18030, encode or decode Base64, translate LF/CRLF line endings on the fly, and run positioned/region transcoding with mnp::code_cvt, fast_io::cond, make_otranscoder, make_itranscoder, and rtranscode.',
  badges: [
    { text: 'User Guide', kind: 'ok' },
    { text: 'Text & Binary Codecs', kind: 'info' }
  ],
  html: String.raw`
<h2 id="inline-code-cvt">1. Inline UTF Conversion with <code>mnp::code_cvt</code></h2>
<p>When you simply want to print a UTF-16 or UTF-32 string onto a UTF-8 stream (or vice versa) without storing a converted copy first, wrap the string inside <code>fast_io::mnp::code_cvt(...)</code>. No extra headers beyond <code>&lt;fast_io.h&gt;</code> are needed.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto fast_io::mnp::code_cvt(StrLike const &str) noexcept;
auto fast_io::mnp::code_cvt_os_c_str(Char const *c_str) noexcept;
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>str</code></td><td>String / string_view</td><td>A string or view in <code>char</code>, <code>wchar_t</code>, <code>char8_t</code>, <code>char16_t</code>, or <code>char32_t</code>.</td><td>Automatically converts on the fly to the target stream's character width.</td></tr>
      <tr><td><code>c_str</code></td><td>Null-terminated pointer</td><td>Null-terminated C string pointer (useful for platform strings like <code>argv[0]</code> or wide OS strings).</td><td>Stops at the null terminator cleanly without allocating a temporary string.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Lightweight formatting wrapper consumed directly by <code>io::print</code> / <code>io::println</code> / <code>io::pprint</code>.</div>
  <div class="throws"><strong>Throws:</strong> Wrapper creation is <code>noexcept</code>; invalid surrogate sequences or device write errors throw <code>fast_io::error</code> during output.</div>
</div>
</div>

<h2 id="streaming-cond">2. Streaming Encoding Adapters: <code>fast_io::cond</code>, <code>make_otranscoder</code> &amp; <code>make_itranscoder</code></h2>
<p>For multi-megabyte files, wire formats, Base64, GB18030, or mixed encodings, include <code>&lt;fast_io_unit/encoding.h&gt;</code> and wrap any source or sink device in a streaming transcoder. Input transcoders decode chunks on demand as you scan or <code>io::transmit</code>; output transcoders encode chunks on the fly as you write.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Select source/destination encodings from fast_io::text_encoding (e.g., utf8, utf16le, gb18030)
auto tx = fast_io::cond<SrcEncoding, DstEncoding>(dev);

// Wrap custom codecs such as base64_encode / base64_decode
auto ot = fast_io::make_otranscoder(sink_dev, codec_state);
auto it = fast_io::make_itranscoder(src_dev, codec_state);

// Always finalize a named output transcoder before it leaves scope!
fast_io::operations::output_stream_finish(ot);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>SrcEncoding, DstEncoding</code></td><td><code>fast_io::text_encoding</code></td><td>Compile-time encoding tags such as <code>fast_io::text_encoding::utf8</code>, <code>utf16le</code>, or <code>gb18030</code>.</td><td>For output adapters, <code>SrcEncoding</code> matches what you print and <code>DstEncoding</code> matches the bytes emitted to <code>dev</code>.</td></tr>
      <tr><td><code>dev</code> / <code>sink_dev</code> / <code>src_dev</code></td><td>Stream / file / view</td><td>Underlying output sink or input source (such as <code>obuf_file</code>, <code>obuffer_view</code>, or <code>ibuffer_view</code>).</td><td>Transcoders forward reads and writes without intermediate heap-buffered copies.</td></tr>
      <tr><td><code>codec_state</code></td><td>Codec object</td><td>Transcoder state such as <code>transcoders::base64_encode{}</code>, <code>base64_decode{}</code>, or <code>lf_to_crlf{}</code>.</td><td>Encapsulates multi-byte carry state and trailing padding rules.</td></tr>
      <tr><td><code>ot</code> (on <code>output_stream_finish</code>)</td><td>Named output transcoder</td><td>Any named adapter returned by <code>cond</code>, <code>make_otranscoder</code>, or <code>io::to_crlf</code>.</td><td>Flushes buffered carry bytes and trailing Base64 <code>=</code> padding before scope exit.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Streaming input/output adapter usable anywhere an ordinary stream works (<code>io::print</code>, <code>io::scan</code>, <code>io::transmit</code>); <code>output_stream_finish</code> returns <code>void</code>.</div>
  <div class="throws"><strong>Throws:</strong> Throws <code>fast_io::error</code> on malformed byte sequences or underlying I/O errors.</div>
</div>
</div>

<div class="callout warn">
  <p class="callout-title">Always call <code>output_stream_finish</code> on named output transcoders</p>
  <p>Because a destructor cannot safely throw exceptions on error, a named output transcoder cancels rather than flushes when leaving scope cleanly. Whenever you store an output transcoder in a local variable (such as <code>auto enc = fast_io::make_otranscoder(...);</code>), call <code>fast_io::operations::output_stream_finish(enc);</code> after your last write so partial UTF sequences and trailing Base64 padding (<code>=</code>) are flushed.</p>
</div>

<h2 id="eol-and-regions">3. Line Endings (<code>to_crlf</code> / <code>to_lf</code>) &amp; Bounded Region Transcoding</h2>
<p>Convert UNIX <code>\n</code> and Windows <code>\r\n</code> line endings cleanly with <code>io::to_crlf</code>, <code>io::to_lf</code>, and <code>io::to_cr</code>. To transcode between two bounded regions or positioned offsets directly, call <code>operations::rtranscode</code> or <code>operations::ptranscode</code>:</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto eol_out = fast_io::io::to_crlf(sink_dev); // Also io::to_lf(sink_dev), io::to_cr(sink_dev)

auto res = fast_io::operations::rtranscode(in_reg, in_pos, in_limit, out_reg, out_pos, codec);
auto pres = fast_io::operations::ptranscode(in_dev, in_pos, in_limit, out_dev, out_pos, codec);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>in_reg</code> / <code>in_dev</code></td><td>Input region / file</td><td>Source bounded region (<code>iregion_view</code>) or positioned file (<code>native_file</code>).</td><td>Reads source bytes starting at <code>in_pos</code>.</td></tr>
      <tr><td><code>in_pos</code></td><td>Start coordinate</td><td>Start byte coordinate in source (<code>beg</code>/<code>end</code> on regions; <code>beg</code>/<code>cur</code>/<code>end</code> on files).</td><td>Matches standard positioned or region coordinate rules.</td></tr>
      <tr><td><code>in_limit</code></td><td>Byte count / limit</td><td>Maximum source bytes from <code>in_pos</code> to feed into the codec.</td><td>Set to exact payload byte length when converting a known slice.</td></tr>
      <tr><td><code>out_reg</code> / <code>out_dev</code></td><td>Output region / file</td><td>Destination bounded region (<code>oregion_view</code>) or positioned file.</td><td>Receives transcoded output starting at <code>out_pos</code>.</td></tr>
      <tr><td><code>out_pos</code></td><td>Output coordinate</td><td>Destination start offset inside <code>out_reg</code> or <code>out_dev</code>.</td><td>Also supports two-argument <code>(off, anchor)</code> overloads.</td></tr>
      <tr><td><code>codec</code></td><td>Codec object</td><td>Stateless or stateful codec such as <code>fast_io::transcoders::base64_encode{}</code>.</td><td>Automatically emits trailing end-of-stream bytes such as Base64 <code>=</code> padding.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Result struct exposing <code>.in_consumed</code> and <code>.out_written</code> byte counts (plus new offsets on <code>ptranscode</code>).</div>
  <div class="throws"><strong>Throws:</strong> Throws <code>fast_io::error</code> on invalid coordinates, malformed input bytes, or region overflow.</div>
</div>
</div>

<h2 id="compiled-example">4. Complete Compiled Example</h2>
<p>Compiled and executed with <code>g++ -std=c++26 -O2 -I include -pthread</code>:</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_transcode_demo.cc">
#include <array>
#include <cstddef>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_unit/encoding.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace ops = fast_io::operations;

int main()
{
	// 1. Inline print conversion via mnp::code_cvt (UTF-16 -> UTF-8 char stream)
	std::u16string_view u16_msg = u"fast_io-\u4F60\u597D";
	io::println("code_cvt: ", mnp::code_cvt(u16_msg));

	// 2. UTF-8 -> UTF-16LE streaming transcoder into RAM buffer
	char u16_wire[64]{};
	fast_io::obuffer_view u16_sink(u16_wire, u16_wire + sizeof(u16_wire));
	{
		auto ot = fast_io::cond<fast_io::text_encoding::utf8, fast_io::text_encoding::utf16le>(u16_sink);
		io::print(ot, "Hi\u4F60");
		ops::output_stream_finish(ot);
	}
	io::println("utf8->utf16le bytes=", u16_sink.size());

	// 3. UTF-8 <-> GB18030 conversion using fast_io::cond
	char gb_buf[32]{};
	fast_io::obuffer_view gb_sink(gb_buf, gb_buf + sizeof(gb_buf));
	{
		auto to_gb = fast_io::cond<fast_io::text_encoding::utf8, fast_io::text_encoding::gb18030>(gb_sink);
		io::print(to_gb, "\u4E2D\u6587");
		ops::output_stream_finish(to_gb);
	}
	fast_io::ibuffer_view gb_src(gb_sink.cbegin(), gb_sink.cend());
	auto from_gb = fast_io::cond<fast_io::text_encoding::gb18030, fast_io::text_encoding::utf8>(gb_src);
	char roundtrip[32]{};
	fast_io::obuffer_view rt_sink(roundtrip, roundtrip + sizeof(roundtrip));
	auto tr_res = io::transmit(from_gb, rt_sink);
	io::println("gb18030 wire_bytes=", gb_sink.size(), " decoded_bytes=", tr_res.transmitted,
		" text=", std::string_view(rt_sink.data(), rt_sink.size()));

	// 4. Base64 encode/decode with make_otranscoder / make_itranscoder
	char b64_buf[32]{};
	fast_io::obuffer_view b64_sink(b64_buf, b64_buf + sizeof(b64_buf));
	{
		auto enc = fast_io::make_otranscoder(b64_sink, fast_io::transcoders::base64_encode{});
		io::print(enc, "hello");
		ops::output_stream_finish(enc); // emits final padding '='
	}
	fast_io::ibuffer_view b64_src(b64_sink.cbegin(), b64_sink.cend());
	auto dec = fast_io::make_itranscoder(b64_src, fast_io::transcoders::base64_decode{});
	std::string decoded;
	io::scan(dec, decoded);
	io::println("base64=", std::string_view(b64_sink.data(), b64_sink.size()), " decoded=", decoded);

	// 5. Line ending conversion (LF -> CRLF) + rtranscode on bounded regions
	char crlf_buf[32]{};
	fast_io::obuffer_view crlf_sink(crlf_buf, crlf_buf + sizeof(crlf_buf));
	{
		auto eol_out = io::to_crlf(crlf_sink);
		io::print(eol_out, "L1\nL2\n");
		ops::output_stream_finish(eol_out);
	}
	io::println("lf->crlf bytes=", crlf_sink.size());

	char const raw_in[] = "fast";
	char reg_out[16]{};
	fast_io::iregion_view r_in(raw_in, 4u);
	fast_io::oregion_view r_out(reg_out, sizeof(reg_out));
	auto rr = ops::rtranscode(r_in, 0u, 4u, r_out, 0u, fast_io::transcoders::base64_encode{});
	io::println("rtranscode: in=", rr.in_consumed, " out=", rr.out_written,
		" b64=", std::string_view(reg_out, rr.out_written));
}
</script>
<script type="text/x-code" data-lang="text" data-title="Observed output (stdout)">
code_cvt: fast_io-你好
utf8->utf16le bytes=6
gb18030 wire_bytes=4 decoded_bytes=6 text=中文
base64=aGVsbG8= decoded=hello
lf->crlf bytes=8
rtranscode: in=4 out=8 b64=ZmFzdA==
</script>

<div class="callout note">
  <p class="callout-title">Want to know how it works?</p>
  <p>Next up in the User Guide: <a href="#/net-ipc">Sockets, Pipes &amp; Processes</a> for IPC and TCP networking. Want to see how buffered streams, <code>output_stream_finish</code>, and stream decorators compose internally? See <a href="#/stream">S · Stream Model &amp; Buffering</a>.</p>
</div>
`
});
