FIO.page('ja', 'transcode', {
  title: '文字コード変換と改行',
  lead: 'mnp::code_cvt、fast_io::cond、make_otranscoder、make_itranscoder、rtranscode を使い、UTF-8・UTF-16・UTF-32・GB18030 の相互変換、Base64 エンコード／デコード、LF/CRLF 改行変換をストリームや領域上でオンザフライ実行します。',
  badges: [
    { text: 'ユーザーガイド', kind: 'ok' },
    { text: 'テキスト・バイナリ変換', kind: 'info' }
  ],
  html: String.raw`
<h2 id="inline-code-cvt">1. インライン UTF 変換：<code>mnp::code_cvt</code></h2>
<p>UTF-16 や UTF-32 の文字列をいったん別バッファへ変換・確保することなくそのまま UTF-8 ストリームへ出力したい（またはその逆を行いたい）場合は、<code>fast_io::mnp::code_cvt(...)</code> で文字列を包みます。追加ヘッダーは不要で <code>&lt;fast_io.h&gt;</code> のみで使えます。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto fast_io::mnp::code_cvt(StrLike const &str) noexcept;
auto fast_io::mnp::code_cvt_os_c_str(Char const *c_str) noexcept;
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>str</code></td><td>文字列 / string_view</td><td><code>char</code>、<code>wchar_t</code>、<code>char8_t</code>、<code>char16_t</code>、<code>char32_t</code> のいずれかの文字列またはビュー。</td><td>出力先の文字幅へストリーム書き込み中に自動で変換されます。</td></tr>
      <tr><td><code>c_str</code></td><td>ヌル終端文字列ポインタ</td><td>ヌル終端の C 文字列ポインタ（コマンドライン引数 <code>argv[0]</code> やワイド OS 文字列など）。</td><td>余分な一時確保を挟まず終端まで直接変換出力します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong><code>io::print</code>・<code>io::println</code>・<code>io::pprint</code> に直接渡せる軽量ラッパーオブジェクトを返します。</div>
  <div class="throws"><strong>例外：</strong>ラッパー生成は <code>noexcept</code> です。出力中の不正サロゲートペアやデバイス書き込み失敗時に <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<h2 id="streaming-cond">2. ストリーミング変換アダプタ：<code>fast_io::cond</code>・<code>make_otranscoder</code>・<code>make_itranscoder</code></h2>
<p>大容量ファイルのエンコード変換、GB18030 のようなマルチバイト変換、Base64 エンコード／デコードを行う場合は <code>&lt;fast_io_unit/encoding.h&gt;</code> をインクルードし、デバイスをストリーミング変換アダプタでラップします。入力側は <code>io::scan</code> や <code>io::transmit</code> に応じて段階的に復号し、出力側は <code>io::print</code> ごとに逐次符号化して下位へ渡します。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// fast_io::text_encoding から変換元・変換先の文字コードを選択（utf8、utf16le、gb18030 など）
auto tx = fast_io::cond<SrcEncoding, DstEncoding>(dev);

// base64_encode / base64_decode など任意のコーデック状態をラップ
auto ot = fast_io::make_otranscoder(sink_dev, codec_state);
auto it = fast_io::make_itranscoder(src_dev, codec_state);

// 名前付き変数として出力変換器を保持する場合は、スコープを抜ける前に必ず完了関数を呼ぶこと！
fast_io::operations::output_stream_finish(ot);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>SrcEncoding, DstEncoding</code></td><td><code>fast_io::text_encoding</code></td><td><code>fast_io::text_encoding::utf8</code>、<code>utf16le</code>、<code>gb18030</code> などのコンパイル時文字コード識別子。</td><td>出力用では <code>SrcEncoding</code> がプログラムから書き込む型、<code>DstEncoding</code> が <code>dev</code> に出力されるバイト列形式を表します。</td></tr>
      <tr><td><code>dev</code> / <code>sink_dev</code> / <code>src_dev</code></td><td>ストリーム／ファイル／ビュー</td><td><code>obuf_file</code>、<code>obuffer_view</code>、<code>ibuffer_view</code> などの入出力先・入力元デバイス。</td><td>全体をヒープに蓄えず、内部ポインタ経由でチャンク単位の変換を直結します。</td></tr>
      <tr><td><code>codec_state</code></td><td>コーデック状態オブジェクト</td><td><code>transcoders::base64_encode{}</code>、<code>base64_decode{}</code>、<code>lf_to_crlf{}</code> など。</td><td>バッファ境界をまたぐ途中バイトやパディング状態を内部で保持します。</td></tr>
      <tr><td><code>ot</code>（<code>output_stream_finish</code>）</td><td>名前付き出力変換器</td><td><code>cond</code>、<code>make_otranscoder</code>、<code>io::to_crlf</code> で作成したローカル出力変換変数。</td><td>末尾の未出力バイトや Base64 のパディング記号 <code>=</code> を確定出力します。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>通常のストリーム同様に <code>io::print</code>・<code>io::scan</code>・<code>io::transmit</code> で使える変換アダプタを返します。<code>output_stream_finish</code> は <code>void</code> です。</div>
  <div class="throws"><strong>例外：</strong>不正なバイト列の検出や下位デバイスエラー時に <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<div class="callout warn">
  <p class="callout-title">名前付き出力変換変数では必ず <code>output_stream_finish</code> を呼んでください</p>
  <p>デストラクタからは安全に例外を送出できないため、出力変換器をローカル変数（<code>auto enc = fast_io::make_otranscoder(...);</code> など）に保持したままスコープを抜けるとフラッシュではなくキャンセル処理が走ります。最後の書き込みを終えたら直後に <code>fast_io::operations::output_stream_finish(enc);</code> を明示呼び出しし、末尾の状態文字や Base64 <code>=</code> パディングを確実に出力してください。</p>
</div>

<h2 id="eol-and-regions">3. 改行コード変換 (<code>to_crlf</code> / <code>to_lf</code>) と領域トランスコード</h2>
<p>テキスト書き込み時に UNIX 形式 <code>\n</code> と Windows 形式 <code>\r\n</code> を相互変換するには <code>io::to_crlf</code>、<code>io::to_lf</code>、<code>io::to_cr</code> を使います。また、固定領域やファイル上の任意オフセット間を直接変換するには <code>operations::rtranscode</code> と <code>operations::ptranscode</code> を呼び出します：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto eol_out = fast_io::io::to_crlf(sink_dev); // 他に io::to_lf(sink_dev)、io::to_cr(sink_dev)

auto res  = fast_io::operations::rtranscode(in_reg, in_pos, in_limit, out_reg, out_pos, codec);
auto pres = fast_io::operations::ptranscode(in_dev, in_pos, in_limit, out_dev, out_pos, codec);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>パラメータ</th><th>種別</th><th>意味と有効な指定</th><th>補足</th></tr></thead>
    <tbody>
      <tr><td><code>in_reg</code> / <code>in_dev</code></td><td>入力領域／位置指定ファイル</td><td><code>iregion_view</code> などの領域ビュー、または <code>native_file</code> などのファイル。</td><td><code>in_pos</code> で指定されたオフセットから入力バイト列を読み取ります。</td></tr>
      <tr><td><code>in_pos</code></td><td>入力開始座標</td><td>読み取り開始座標（領域では <code>beg</code>/<code>end</code>、ファイルでは <code>beg</code>/<code>cur</code>/<code>end</code>）。</td><td>それぞれの座標モデルとアンカールールに従います。</td></tr>
      <tr><td><code>in_limit</code></td><td>入力バイト上限</td><td><code>in_pos</code> からコーデックへ供給する最大バイト数。</td><td>既知サイズのフィールドやスライスを変換する際は正確な長さを指定します。</td></tr>
      <tr><td><code>out_reg</code> / <code>out_dev</code></td><td>出力領域／位置指定ファイル</td><td><code>oregion_view</code> などの出力先領域、または位置指定ファイル。</td><td>変換された出力バイト列を <code>out_pos</code> から順に書き込みます。</td></tr>
      <tr><td><code>out_pos</code></td><td>出力開始座標</td><td>出力先の開始位置（単一座標または 2 引数 <code>(off, anchor)</code> 形式）。</td><td>固定境界領域では終端を越えて書き込むことはできません。</td></tr>
      <tr><td><code>codec</code></td><td>コーデックオブジェクト</td><td><code>fast_io::transcoders::base64_encode{}</code> などの状態・無状態コーデック。</td><td><code>in_limit</code> 到達時に Base64 の <code>=</code> などの終端パディングも自動出力されます。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>戻り値：</strong>読み取った入力バイト数 <code>.in_consumed</code> と書き出した出力バイト数 <code>.out_written</code> を持つ結果構造体（<code>ptranscode</code> では更新後の位置も保持）。</div>
  <div class="throws"><strong>例外：</strong>座標不正、入力デコード失敗、または領域容量不足時に <code>fast_io::error</code> を送出します。</div>
</div>
</div>

<h2 id="compiled-example">4. コンパイル＆実行済みサンプル</h2>
<p><code>g++ -std=c++26 -O2 -I include -pthread</code> でコンパイル・実行して確認済みです：</p>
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
<script type="text/x-code" data-lang="text" data-title="実測出力（標準出力）">
code_cvt: fast_io-你好
utf8->utf16le bytes=6
gb18030 wire_bytes=4 decoded_bytes=6 text=中文
base64=aGVsbG8= decoded=hello
lf->crlf bytes=8
rtranscode: in=4 out=8 b64=ZmFzdA==
</script>

<div class="callout note">
  <p class="callout-title">内部の仕組みを知りたい方へ</p>
  <p>次のユーザーガイド：<a href="#/net-ipc">ソケット・パイプ・プロセス</a> でパイプ、子プロセス連携、TCP 通信を学びます。ストリームバッファの内部構成と <code>output_stream_finish</code> による確定フラッシュ処理の詳細は <a href="#/stream">S · ストリームモデルとバッファリング</a> をご覧ください。</p>
</div>
`
});
