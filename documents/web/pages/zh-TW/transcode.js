FIO.page('zh-TW', 'transcode', {
  title: '字元編碼轉換與換行符號',
  lead: '利用 mnp::code_cvt、fast_io::cond、make_otranscoder、make_itranscoder 與 rtranscode，在串流與固定區域上零中間配置地互轉 UTF-8/UTF-16/UTF-32/GB18030、編解碼 Base64 以及轉換 LF/CRLF 換行符號。',
  badges: [
    { text: '日常指南', kind: 'ok' },
    { text: '文字與二進位編解碼', kind: 'info' }
  ],
  html: String.raw`
<h2 id="inline-code-cvt">1. 即插即用行內轉碼：<code>mnp::code_cvt</code></h2>
<p>若你只想把一條 UTF-16 或 UTF-32 字串直接列印到 UTF-8 輸出串流中（或反向列印），無須事先配置轉換後的暫存字串：直接將原字串放入 <code>fast_io::mnp::code_cvt(...)</code> 即可。只需引入基礎標頭檔 <code>&lt;fast_io.h&gt;</code>，不需額外引入任何編解碼標頭檔。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto fast_io::mnp::code_cvt(StrLike const &str) noexcept;
auto fast_io::mnp::code_cvt_os_c_str(Char const *c_str) noexcept;
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>str</code></td><td>字串或檢視</td><td>支援 <code>char</code>、<code>wchar_t</code>、<code>char8_t</code>、<code>char16_t</code> 或 <code>char32_t</code> 編碼的字串物件或檢視。</td><td>輸出過程中自動依區塊轉碼為目標串流所使用的字元寬度。</td></tr>
      <tr><td><code>c_str</code></td><td>空字元結尾 C 字串指標</td><td>指向以 <code>\0</code> 結尾的平台原生字串（例如命令列引數 <code>argv[0]</code> 或寬字元系統字串）。</td><td>持續轉碼輸出到終止字元，不產生額外的堆積記憶體拷貝。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>回傳輕量格式包裝器，可直接傳給 <code>io::print</code>、<code>io::println</code> 與 <code>io::pprint</code>。</div>
  <div class="throws"><strong>例外：</strong>建構包裝器本身為 <code>noexcept</code>；實際輸出時若遇非法代理對或寫入失敗會拋出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="streaming-cond">2. 串流編碼配接器：<code>fast_io::cond</code>、<code>make_otranscoder</code> 與 <code>make_itranscoder</code></h2>
<p>面對大檔案串流轉碼、GB18030 傳統編碼轉換或 Base64 編解碼，只要引入 <code>&lt;fast_io_unit/encoding.h&gt;</code>，把底層裝置包裝為串流轉碼器即可。輸入轉碼器會在 <code>io::scan</code> 或 <code>io::transmit</code> 推進時逐塊解碼；輸出轉碼器則隨每次 <code>io::print</code> 增量編碼並向下寫出。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 使用 fast_io::text_encoding 選擇來源編碼與目標編碼（如 utf8、utf16le、gb18030）
auto tx = fast_io::cond<SrcEncoding, DstEncoding>(dev);

// 包裝通用編解碼器狀態，例如 base64_encode / base64_decode
auto ot = fast_io::make_otranscoder(sink_dev, codec_state);
auto it = fast_io::make_itranscoder(src_dev, codec_state);

// 當你把輸出轉碼器存為具名區域變數時，寫完務必呼叫完成介面！
fast_io::operations::output_stream_finish(ot);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>SrcEncoding, DstEncoding</code></td><td><code>fast_io::text_encoding</code></td><td>編譯期編碼列舉值，例如 <code>fast_io::text_encoding::utf8</code>、<code>utf16le</code> 或 <code>gb18030</code>。</td><td>對於輸出轉碼器，<code>SrcEncoding</code> 對應你列印傳入的文字編碼，<code>DstEncoding</code> 對應實際寫入 <code>dev</code> 的位元組編碼。</td></tr>
      <tr><td><code>dev</code> / <code>sink_dev</code> / <code>src_dev</code></td><td>檔案、串流或記憶體檢視</td><td>底層目標裝置或來源裝置（如 <code>obuf_file</code>、<code>obuffer_view</code> 或 <code>ibuffer_view</code>）。</td><td>轉碼過程直接面向內部緩衝指標串流轉換，無需整份暫存檔案。</td></tr>
      <tr><td><code>codec_state</code></td><td>編解碼器狀態物件</td><td>如 <code>transcoders::base64_encode{}</code>、<code>base64_decode{}</code> 或 <code>lf_to_crlf{}</code>。</td><td>保存跨緩衝區塊殘留的多位元組字元狀態與結尾對齊狀態。</td></tr>
      <tr><td><code>ot</code>（<code>output_stream_finish</code>）</td><td>具名輸出轉碼器</td><td>由 <code>cond</code>、<code>make_otranscoder</code> 或 <code>io::to_crlf</code> 回傳的區域輸出轉碼物件。</td><td>在作用域結束前明確刷出殘餘多位元組序列與 Base64 結尾的 <code>=</code> 填充字元。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>回傳可直接用於 <code>io::print</code>、<code>io::scan</code> 與 <code>io::transmit</code> 的串流轉碼配接器；<code>output_stream_finish</code> 回傳 <code>void</code>。</div>
  <div class="throws"><strong>例外：</strong>輸入出現無效編碼序列或底層裝置讀寫出錯時拋出 <code>fast_io::error</code>。</div>
</div>
</div>

<div class="callout warn">
  <p class="callout-title">具名輸出轉碼器請務必呼叫 <code>output_stream_finish</code></p>
  <p>因為 C++ 解構函式無法安全向上拋出刷寫例外，當具名輸出轉碼器（如 <code>auto enc = fast_io::make_otranscoder(...);</code>）直接離開作用域時預設會執行取消而非強行刷盤。請在最後一次寫出後立刻明確呼叫 <code>fast_io::operations::output_stream_finish(enc);</code>，確保結尾位元組與 Base64 <code>=</code> 填充完整寫入目標。</p>
</div>

<h2 id="eol-and-regions">3. 換行符號轉換 (<code>to_crlf</code> / <code>to_lf</code>) 與定界區域轉碼</h2>
<p>需要在寫出文字時順便將 UNIX <code>\n</code> 轉為 Windows <code>\r\n</code>（或反向收合換行）時，可直接包裝 <code>io::to_crlf</code>、<code>io::to_lf</code> 或 <code>io::to_cr</code>。若想在固定區域或檔案隨機位移之間直接就地轉碼，可使用 <code>operations::rtranscode</code> 與 <code>operations::ptranscode</code>：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto eol_out = fast_io::io::to_crlf(sink_dev); // 另有 io::to_lf(sink_dev) 與 io::to_cr(sink_dev)

auto res  = fast_io::operations::rtranscode(in_reg, in_pos, in_limit, out_reg, out_pos, codec);
auto pres = fast_io::operations::ptranscode(in_dev, in_pos, in_limit, out_dev, out_pos, codec);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>in_reg</code> / <code>in_dev</code></td><td>輸入區域或定位檔案</td><td>唯讀/讀寫區域（<code>iregion_view</code>）或可定位檔案控制碼（<code>native_file</code>）。</td><td>從 <code>in_pos</code> 指定的位元組位移處開始讀取輸入資料。</td></tr>
      <tr><td><code>in_pos</code></td><td>起始座標</td><td>輸入起始座標（區域端用 <code>beg</code>/<code>end</code>；檔案端支援 <code>beg</code>/<code>cur</code>/<code>end</code>）。</td><td>完全遵循對應裝置的定位或區域座標規則。</td></tr>
      <tr><td><code>in_limit</code></td><td>輸入上限長度</td><td>本次最多從來源端取出的位元組數。</td><td>在轉換固定長度記憶體區塊或欄位切片時可直接傳入切片大小。</td></tr>
      <tr><td><code>out_reg</code> / <code>out_dev</code></td><td>輸出區域或定位檔案</td><td>接收轉換後資料的目標區域（<code>oregion_view</code>）或定位檔案。</td><td>將編解碼結果從 <code>out_pos</code> 開始連續寫入目標端。</td></tr>
      <tr><td><code>out_pos</code></td><td>目標寫入座標</td><td>輸出目標起始位移（同樣支援單參數座標或雙參數 <code>(off, anchor)</code> 形式）。</td><td>寫入不得超越固定區域的終點邊界。</td></tr>
      <tr><td><code>codec</code></td><td>編解碼器實例</td><td>例如 <code>fast_io::transcoders::base64_encode{}</code>。</td><td>到達 <code>in_limit</code> 時會自動補齊結尾標記（如 Base64 尾端的 <code>=</code>）。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>回傳結果結構體，提供 <code>.in_consumed</code>（已讀取輸入位元組數）與 <code>.out_written</code>（已輸出位元組數）等欄位。</div>
  <div class="throws"><strong>例外：</strong>座標非法、輸入編碼格式錯誤或輸出區域空間不足時拋出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="compiled-example">4. 完整可執行範例</h2>
<p>以下程式已透過 <code>g++ -std=c++26 -O2 -I include -pthread</code> 編譯並實際執行驗證：</p>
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
<script type="text/x-code" data-lang="text" data-title="實際輸出（標準輸出）">
code_cvt: fast_io-你好
utf8->utf16le bytes=6
gb18030 wire_bytes=4 decoded_bytes=6 text=中文
base64=aGVsbG8= decoded=hello
lf->crlf bytes=8
rtranscode: in=4 out=8 b64=ZmFzdA==
</script>

<div class="callout note">
  <p class="callout-title">想了解底層原理？</p>
  <p>下一篇日常指南推薦：<a href="#/net-ipc">網路通訊端、管道與子行程</a>，學習匿名管道、子行程調度與 TCP 通訊端通訊。想深入查看串流緩衝內部設計與 <code>output_stream_finish</code> 狀態收尾機制，請參閱 <a href="#/stream">S · 串流語義與緩衝協定</a>。</p>
</div>
`
});
