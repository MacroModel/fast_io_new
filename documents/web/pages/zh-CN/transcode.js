FIO.page('zh-CN', 'transcode', {
  title: '字符编码转换与换行符',
  lead: '利用 mnp::code_cvt、fast_io::cond、make_otranscoder、make_itranscoder 与 rtranscode，在流和固定区域上零中间分配地互转 UTF-8/UTF-16/UTF-32/GB18030、编解码 Base64 以及转换 LF/CRLF 换行符。',
  badges: [
    { text: '日常指南', kind: 'ok' },
    { text: '文本与二进制编解码', kind: 'info' }
  ],
  html: String.raw`
<h2 id="inline-code-cvt">1. 即插即用行内转码：<code>mnp::code_cvt</code></h2>
<p>如果你只是想把一条 UTF-16 或 UTF-32 字符串直接打印到 UTF-8 输出流中（或反向打印），无需事先分配转换后的临时字符串：直接把原字符串放进 <code>fast_io::mnp::code_cvt(...)</code> 即可。只需要包含基础头文件 <code>&lt;fast_io.h&gt;</code>，不需要额外引入任何编解码头文件。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto fast_io::mnp::code_cvt(StrLike const &str) noexcept;
auto fast_io::mnp::code_cvt_os_c_str(Char const *c_str) noexcept;
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类别</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>str</code></td><td>字符串或视图</td><td>支持 <code>char</code>、<code>wchar_t</code>、<code>char8_t</code>、<code>char16_t</code> 或 <code>char32_t</code> 编码的字符串对象或视图。</td><td>输出过程中自动按块转码为目标流所使用的字符宽度。</td></tr>
      <tr><td><code>c_str</code></td><td>空字符结尾 C 字符串指针</td><td>指向以 <code>\0</code> 结尾的平台原生字符串（例如命令行参数 <code>argv[0]</code> 或宽字符系统字符串）。</td><td>一直转码输出到终止符，不产生额外的堆内存拷贝。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>返回轻量格式包装器，可直接传给 <code>io::print</code>、<code>io::println</code> 与 <code>io::pprint</code>。</div>
  <div class="throws"><strong>异常：</strong>构造包装器本身为 <code>noexcept</code>；实际输出时若遇非法代理对或写入失败会抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="streaming-cond">2. 流式编码适配器：<code>fast_io::cond</code>、<code>make_otranscoder</code> 与 <code>make_itranscoder</code></h2>
<p>面对大文件流式转码、GB18030 传统编码转换或 Base64 编解码，只需包含 <code>&lt;fast_io_unit/encoding.h&gt;</code>，把底层设备包装为流式转码器即可。输入转码器会在 <code>io::scan</code> 或 <code>io::transmit</code> 推进时按块解码；输出转码器则随每次 <code>io::print</code> 增量编码并向下写出。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 使用 fast_io::text_encoding 选择源编码与目标编码（如 utf8、utf16le、gb18030）
auto tx = fast_io::cond<SrcEncoding, DstEncoding>(dev);

// 包装通用编解码器状态，例如 base64_encode / base64_decode
auto ot = fast_io::make_otranscoder(sink_dev, codec_state);
auto it = fast_io::make_itranscoder(src_dev, codec_state);

// 当你把输出转码器保存为具名局部变量时，写完务必调用完成接口！
fast_io::operations::output_stream_finish(ot);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类别</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>SrcEncoding, DstEncoding</code></td><td><code>fast_io::text_encoding</code></td><td>编译期编码枚举值，例如 <code>fast_io::text_encoding::utf8</code>、<code>utf16le</code> 或 <code>gb18030</code>。</td><td>对于输出转码器，<code>SrcEncoding</code> 对应你打印传入的文本编码，<code>DstEncoding</code> 对应实际写入 <code>dev</code> 的字节编码。</td></tr>
      <tr><td><code>dev</code> / <code>sink_dev</code> / <code>src_dev</code></td><td>文件、流或内存视图</td><td>底层目标设备或源设备（如 <code>obuf_file</code>、<code>obuffer_view</code> 或 <code>ibuffer_view</code>）。</td><td>转码过程直接面向内部缓冲指针流式转换，无需整体缓存文件。</td></tr>
      <tr><td><code>codec_state</code></td><td>编解码器状态对象</td><td>如 <code>transcoders::base64_encode{}</code>、<code>base64_decode{}</code> 或 <code>lf_to_crlf{}</code>。</td><td>记录跨缓冲块残留的多字节字符状态与尾随对齐状态。</td></tr>
      <tr><td><code>ot</code>（<code>output_stream_finish</code>）</td><td>具名输出转码器</td><td>由 <code>cond</code>、<code>make_otranscoder</code> 或 <code>io::to_crlf</code> 返回的局部输出转码对象。</td><td>在作用域结束前显式刷出残余多字节序列与 Base64 尾部的 <code>=</code> 填充符。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>返回可直接用于 <code>io::print</code>、<code>io::scan</code> 与 <code>io::transmit</code> 的流式转码适配器；<code>output_stream_finish</code> 返回 <code>void</code>。</div>
  <div class="throws"><strong>异常：</strong>输入出现无效编码序列或底层设备读写出错时抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<div class="callout warn">
  <p class="callout-title">具名输出转码器请务必调用 <code>output_stream_finish</code></p>
  <p>由于 C++ 析构函数无法安全向上抛出刷新异常，当具名输出转码器（如 <code>auto enc = fast_io::make_otranscoder(...);</code>）直接离开作用域时默认会执行取消而不是强行刷盘。请在最后一次写出之后立刻显式调用 <code>fast_io::operations::output_stream_finish(enc);</code>，确保尾部字节和 Base64 <code>=</code> 填充完整落盘。</p>
</div>

<h2 id="eol-and-regions">3. 换行符转换 (<code>to_crlf</code> / <code>to_lf</code>) 与定界区域转码</h2>
<p>需要在写出文本时顺带把 UNIX <code>\n</code> 转换为 Windows <code>\r\n</code>（或反向折叠换行）时，可直接包装 <code>io::to_crlf</code>、<code>io::to_lf</code> 或 <code>io::to_cr</code>。若想在固定区域或文件随机偏移之间直接就地转码，可使用 <code>operations::rtranscode</code> 与 <code>operations::ptranscode</code>：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto eol_out = fast_io::io::to_crlf(sink_dev); // 另有 io::to_lf(sink_dev) 与 io::to_cr(sink_dev)

auto res  = fast_io::operations::rtranscode(in_reg, in_pos, in_limit, out_reg, out_pos, codec);
auto pres = fast_io::operations::ptranscode(in_dev, in_pos, in_limit, out_dev, out_pos, codec);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类别</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>in_reg</code> / <code>in_dev</code></td><td>输入区域或定位文件</td><td>只读/读写区域（<code>iregion_view</code>）或可定位文件句柄（<code>native_file</code>）。</td><td>从 <code>in_pos</code> 指定的字节偏移处开始读取输入数据。</td></tr>
      <tr><td><code>in_pos</code></td><td>起始坐标</td><td>输入起始坐标（区域端用 <code>beg</code>/<code>end</code>；文件端支持 <code>beg</code>/<code>cur</code>/<code>end</code>）。</td><td>完全遵循对应设备的定位或区域坐标规则。</td></tr>
      <tr><td><code>in_limit</code></td><td>输入上限长度</td><td>本次最多从源端取出的字节数。</td><td>在转换固定长度内存块或字段切片时可直接传入切片大小。</td></tr>
      <tr><td><code>out_reg</code> / <code>out_dev</code></td><td>输出区域或定位文件</td><td>接收转换后数据的目标区域（<code>oregion_view</code>）或定位文件。</td><td>将编解码结果从 <code>out_pos</code> 开始连续写入目标端。</td></tr>
      <tr><td><code>out_pos</code></td><td>目标写入坐标</td><td>输出目标起始偏移（同样支持单参数坐标或双参数 <code>(off, anchor)</code> 形式）。</td><td>写入不得越过固定区域的终点边界。</td></tr>
      <tr><td><code>codec</code></td><td>编解码器实例</td><td>例如 <code>fast_io::transcoders::base64_encode{}</code>。</td><td>到达 <code>in_limit</code> 时会自动补充结束标志（如 Base64 尾部的 <code>=</code>）。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>返回结果结构体，提供 <code>.in_consumed</code>（已读取输入字节数）与 <code>.out_written</code>（已输出字节数）等字段。</div>
  <div class="throws"><strong>异常：</strong>坐标非法、输入编码格式错误或输出区域空间不足时抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="compiled-example">4. 完整可运行示例</h2>
<p>以下程序已通过 <code>g++ -std=c++26 -O2 -I include -pthread</code> 编译并实际运行验证：</p>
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
<script type="text/x-code" data-lang="text" data-title="实际输出（标准输出）">
code_cvt: fast_io-你好
utf8->utf16le bytes=6
gb18030 wire_bytes=4 decoded_bytes=6 text=中文
base64=aGVsbG8= decoded=hello
lf->crlf bytes=8
rtranscode: in=4 out=8 b64=ZmFzdA==
</script>

<div class="callout note">
  <p class="callout-title">想了解底层原理？</p>
  <p>下一篇日常指南推荐：<a href="#/net-ipc">网络套接字、管道与子进程</a>，学习匿名管道、子进程调度与 TCP 套接字通信。想深入查看流缓冲内部设计与 <code>output_stream_finish</code> 状态收尾机制，请参阅 <a href="#/stream">S · 流式语义与缓冲协议</a>。</p>
</div>
`
});
