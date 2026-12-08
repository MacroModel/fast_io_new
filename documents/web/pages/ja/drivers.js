FIO.page('ja', 'drivers', {
  title: 'サードパーティ連携',
  lead: 'Qt、MFC/ATL、LLVM、Boost.Asio、OpenSSL BIO/SSL、Python、タイマー、yyjson、OS カーネルストリームを統一された fast_io API でゼロコピー読み書きします。',
  badges: [
    { text: '<fast_io_driver/*.h>', kind: 'info' },
    { text: 'ゼロコピーアダプタ', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="overview">1. 利用できるサードパーティ連携ドライバ</h2>
<p><code>include/fast_io_driver/</code> 配下にはオプトイン型アダプタ群が用意されており、各フレームワークのファイルハンドル・ソケット・GUI 文字列・カーネルログ出力を余分なコピー確保なしで直接 <code>fast_io::io::print</code>、<code>fast_io::io::scan</code>、<code>fast_io::concat_*</code> へ渡せます。プロジェクトで使用する SDK に対応するヘッダだけを追加してください:</p>
<table class="params">
  <thead><tr><th>ヘッダファイル</th><th>公開型・ヘルパー</th><th>連携対象と備考</th></tr></thead>
  <tbody>
    <tr>
      <td><code>&lt;fast_io_driver/openssl_driver.h&gt;</code></td>
      <td><code>fast_io::bio_file</code>、<code>fast_io::ssl_file</code>、<code>fast_io::ssl_context</code></td>
      <td>OpenSSL の <code>BIO*</code> と TLS <code>SSL*</code> ハンドルを <code>io::print</code> / <code>basic_ibuf</code> で直接読み書きします。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/timer.h&gt;</code></td>
      <td><code>fast_io::timer</code></td>
      <td>スコープ離脱時に UTF-8 ラベル付き経過秒数を出力する RAII タイマー（例: <code>timer(u8"label")</code>）。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/tsc_timer.h&gt;</code></td>
      <td><code>fast_io::tsc_timer</code></td>
      <td>マイクロベンチマーク向けの低オーバーヘッド CPU タイムスタンプカウンタタイマー。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/qt.h&gt;</code></td>
      <td><code>fast_io::qt_file</code>、<code>fast_io::u16concat_qt_qstring</code></td>
      <td><code>QFile*</code> ストリームのラップおよび <code>QString</code> / <code>QVariant</code> の直接出力・生成（この環境では未コンパイル — Qt ヘッダが必要）。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/llvm.h&gt;</code></td>
      <td><code>fast_io::llvm::raw_fd_ostream_file</code>、<code>basic_general_raw_ostream_io_observer</code></td>
      <td>LLVM の <code>raw_ostream</code> / <code>raw_fd_ostream</code> シンクへ直接書き込み（この環境では未コンパイル — LLVM ヘッダが必要）。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/mfc.h&gt;</code></td>
      <td><code>fast_io::mfc_file</code>、<code>fast_io::atl_file</code>、<code>fast_io::concat_atl_cstring</code></td>
      <td>Windows MFC <code>CFile*</code>、ATL ハンドル、<code>CString</code> 向けアダプタ（この環境では未コンパイル — Windows MFC/ATL 専用）。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/asio_driver.h&gt;</code></td>
      <td><code>fast_io::asio_driver::ip_tcp_socket_io_observer</code></td>
      <td>Boost.Asio / スタンドアロン Asio TCP ソケット用のゼロオーバーヘッドオブザーバ（この環境では未コンパイル — Asio ヘッダが必要）。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/boost_iostreams.h&gt;</code></td>
      <td><code>fast_io::boost_iostreams</code></td>
      <td><code>fast_io</code> デバイスを Boost.Iostreams パイプラインへ接続（この環境では未コンパイル — Boost ヘッダが必要）。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/python/pyobject.h&gt;</code></td>
      <td><code>fast_io::pyobject_file</code>、<code>fast_io::concat_pyobject_file</code></td>
      <td>CPython <code>PyObject*</code> に対する UTF-8 テキスト出力と文字列連結（この環境では未コンパイル — <code>Python.h</code> が必要）。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/posix_iconv.h&gt;</code></td>
      <td><code>fast_io::oiconv_file</code>、<code>fast_io::iiconv_file</code></td>
      <td>POSIX <code>iconv_t</code> 記述子をラップして文字コード変換ストリームを提供します。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/yyjson.h&gt;</code></td>
      <td><code>fast_io::yyjson</code> ヘルパー</td>
      <td><code>yyjson</code> 向けのゼロコピー JSON 読み取り・書式出力ブリッジ（この環境では未コンパイル — <code>yyjson.h</code> が必要）。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/tbb.h&gt;</code></td>
      <td><code>fast_io::parallel::tbb_parallel</code></td>
      <td><code>fast_io</code> 並列ワークロードを oneTBB タスクアリーナへ転送（この環境では未コンパイル — oneTBB が必要）。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/linux_kernel.h&gt;</code> / <code>nt_kernel.h&gt;</code></td>
      <td><code>fast_io::kpr</code>、<code>fast_io::u8kpr</code> / <code>fast_io::u8nt_dbg</code></td>
      <td>Linux <code>printk</code> や Windows <code>DbgPrint</code> へ直接ログ出力（カーネルビルド専用）。</td>
    </tr>
    <tr>
      <td><code>&lt;fast_io_driver/zlib_driver.h&gt;</code></td>
      <td><code>fast_io::zlib::gz_file</code>、<code>basic_gz_io_observer</code></td>
      <td>旧インターフェース移行前の参照用ヘッダであり、新規開発での利用は推奨されません。</td>
    </tr>
  </tbody>
</table>

<h2 id="openssl-timer">2. OpenSSL BIO とスコープタイマー（コンパイル検証済み）</h2>
<p>OpenSSL <code>libcrypto</code> と <code>fast_io_driver/timer.h</code> は Linux 上ですぐに利用できます。<code>BIO_new(BIO_s_mem())</code> などで確保した所有 <code>BIO*</code> を <code>fast_io::bio_file</code> へ渡せば RAII により自動で <code>BIO_free</code> され、既存コンテキストが寿命管理する場合は非所有 <code>fast_io::bio_io_observer</code> に <code>.bio = ptr</code> を設定して利用します。入力側の <code>bio_file</code> に <code>fast_io::io::scan</code> を使う際は、あらかじめ <code>fast_io::basic_ibuf&lt;fast_io::bio_file&gt;</code> でバッファリングしてください。</p>

<h3 id="api-drivers">ドライバパラメータ</h3>
<table class="params">
  <thead><tr><th>呼び出し / 型</th><th>パラメータ</th><th>意味と利用ルール</th></tr></thead>
  <tbody>
    <tr>
      <td><code>fast_io::bio_file(bio_ptr)</code></td>
      <td><code>bio_ptr</code></td>
      <td>有効な OpenSSL <code>BIO *</code> ポインタ（例: <code>BIO_new(BIO_s_mem())</code>）。デストラクタで <code>BIO_free</code> を呼び出します。</td>
    </tr>
    <tr>
      <td><code>fast_io::timer(label)</code></td>
      <td><code>label</code></td>
      <td>UTF-8 文字列リテラル（例: <code>u8"openssl_bio_write"</code>）。デストラクタで経過秒数を <code>fast_io::u8err()</code> へ出力します。</td>
    </tr>
    <tr>
      <td><code>fast_io::basic_ibuf&lt;fast_io::bio_file&gt;(std::move(mem))</code></td>
      <td><code>mem</code></td>
      <td>入力可能なストリームをバッファアダプタへムーブし、1 バイト単位のシステムコールなしで高速に行・トークン単位の <code>io::scan</code> を行います。</td>
    </tr>
  </tbody>
</table>

<h2 id="verified-example">3. コンパイル検証済み完全コード（C++26）</h2>
<p>この例ではメモリ上の OpenSSL <code>BIO</code> を作成し、<code>fast_io::io::println</code> と <code>BIO_printf</code> の混在書き込みを <code>fast_io::timer</code> で計測した後、<code>fast_io::basic_ibuf&lt;fast_io::bio_file&gt;</code> 経由で両行を読み戻します:</p>
<script type="text/x-code">
#include <string>
#include <string_view>
#include <openssl/bio.h>
#include <fast_io.h>
#include <fast_io_driver/openssl_driver.h>
#include <fast_io_driver/timer.h>

int main() {
    fast_io::bio_file mem(BIO_new(BIO_s_mem()));
    {
        fast_io::timer tm(u8"openssl_bio_write");
        fast_io::io::println(mem, "from fast_io");
        BIO_printf(mem.bio, "from BIO_printf\n");
    }

    fast_io::basic_ibuf<fast_io::bio_file> in(std::move(mem));
    std::string line1, line2;
    fast_io::io::scan(in, fast_io::mnp::line_get(line1), fast_io::mnp::line_get(line2));
    fast_io::io::println("line1=", line1, " | line2=", line2);
}
</script>
<p><code>g++ -std=c++26 -O2 -I include -pthread drivers_demo.cc -lcrypto</code> でコンパイルしローカル実行した結果:</p>
<pre><code>openssl_bio_write:0.000003035s
line1=from fast_io | line2=from BIO_printf</code></pre>

<h2 id="sdk-snippets">4. SDK ごとの利用イメージ（ここでは未コンパイル）</h2>
<p>Qt や LLVM をリンクするプロジェクトでは、対応するドライバヘッダを追加するだけで各フレームワーク型を直接出力・連結できます:</p>
<pre><code>// Qt サンプル（ローカル未コンパイル — Qt ヘッダとライブラリが必要）
// #include &lt;QString&gt;
// #include &lt;fast_io_driver/qt.h&gt;
// QString title = fast_io::u16concat_qt_qstring(u"Job-", 42);
// fast_io::io::println(fast_io::u8out(), title);

// LLVM サンプル（ローカル未コンパイル — LLVM ヘッダとライブラリが必要）
// #include &lt;fast_io_driver/llvm.h&gt;
// fast_io::llvm::raw_fd_ostream_file out("report.log", fast_io::open_mode::out);
// fast_io::io::println(out, "LLVM IR pass count=", 12);</code></pre>

<h2 id="pitfalls">5. よくある落とし穴</h2>
<ul>
  <li><strong><code>bio_file</code> には <code>BIO_METHOD*</code> ではなく <code>BIO*</code> を渡す</strong>: 先に <code>BIO_new(BIO_s_mem())</code> を呼び出してください。<code>BIO_s_mem()</code> を直接渡すとオーバーロード解決に失敗します。</li>
  <li><strong><code>bio_file</code> に <code>io::scan</code> を呼ぶ前にバッファで包む</strong>: 無バッファの OpenSSL <code>bio_file</code> では直接書式スキャンができないため、先に <code>fast_io::basic_ibuf&lt;fast_io::bio_file&gt;</code> でラップしてください。</li>
  <li><strong><code>zlib_driver.h</code> のレガシー仕様に注意</strong>: <code>zlib_driver.h</code> は旧来のストリームトレイトを参照しており現行環境では直接利用できません。圧縮ストリームには OS パイプや外部 zlib バッファ経由の利用をおすすめします。</li>
</ul>

<div class="callout note">
  <strong>内部実装を知りたい方へ</strong> <a href="#/device-layers">デバイス階層と変換</a> で、各アダプタがネイティブハンドルを <code>fast_io</code> の階層化 I/O モデルへどのように対応付けているかを確認できます。
</div>
`
});
