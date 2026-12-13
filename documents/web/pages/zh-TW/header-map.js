FIO.page('zh-TW', 'header-map', {
  title: '標頭檔組織與目錄架構圖',
  lead: '完整盤點 include/ 下所有頂層入口標頭檔、11 個內部實作子樹、獨立 freestanding 與宿主 hosted 邊界及正確的引入順序契約。',
  badges: [
    { kind: 'accent', text: '10 個頂層標頭檔' },
    { kind: 'info', text: '11 個原始碼子樹' },
    { kind: 'ok', text: 'Freestanding -> Hosted 分層' }
  ],
  html: String.raw`
<h2 id="entry-headers">1. <code>include/</code> 下的頂層公開入口標頭檔</h2>
<p><code>fast_io</code> 採用純標頭檔模組化架構，各入口依據環境資源從無作業系統裸機（Freestanding）逐級擴展至完整宿主系統（Hosted）（參見 <a href="#/install">安裝與建置</a>）：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>標頭檔</th><th>相依引入鏈</th><th>環境需求</th><th>暴露命名空間與核心元件</th></tr></thead>
  <tbody>
    <tr><td><a class="src" data-src="include/fast_io_concept.h" data-line="1">fast_io_concept.h</a></td><td><code>fast_io_core_impl/concepts/impl.h</code>（零作業系統相依）</td><td>Freestanding（僅需 <code>&lt;version&gt;</code>、<code>&lt;concepts&gt;</code>、<code>&lt;type_traits&gt;</code>）</td><td><code>fast_io</code> 值域 V 與 SRP 裝置域 D 概念階層、<code>tx</code>/<code>parallel</code>/<code>async</code> 網路與 §1–9 形式化總覽。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_core.h" data-line="1">fast_io_core.h</a></td><td>引入 <code>fast_io_concept.h</code> 與核心無配置演算法</td><td>Freestanding（可不依賴動態記憶體配置）</td><td><code>fast_io::{io, mnp, operations, tx, parallel}</code>：位元/位元組序原語、整數/轉碼格式化、<code>parse_by_scan</code>、<code>to</code>、<code>concat</code> 引擎與緩衝/區域檢視。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_freestanding.h" data-line="1">fast_io_freestanding.h</a></td><td>引入 <code>fast_io_core.h</code> 與緩衝/浮點/協程核心</td><td>Freestanding + 配置器與例外支援</td><td>新增 <code>basic_io_buffer</code>、裝飾過濾器、Ryu/Grisu 浮點演算法、序列化編解碼、協程非同步原語與 <code>tx::write_batch</code>。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_hosted.h" data-line="1">fast_io_hosted.h</a></td><td>引入 <code>fast_io_freestanding.h</code> 與平台系統呼叫層</td><td>Hosted（Linux、BSD、macOS、Windows、WASI）</td><td><code>native_file</code>、<code>posix_file</code>、<code>win32_file</code>、<code>nt_file</code>、<code>zw_file</code>、檔案載入器、mmap、<code>work_stealing_pool</code>、<code>io_uring</code>/IOCP 環與 IPC/行程。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io.h" data-line="1">fast_io.h</a></td><td>引入 <code>fast_io_hosted.h</code> + <code>fast_io_legacy_impl/io.h</code></td><td>Hosted（預設主要入口）</td><td>於完整宿主功能上加上面向標準主控台串流的 <code>io::print/println/perr/panic/scan</code> 便利外觀。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_device.h" data-line="1">fast_io_device.h</a></td><td>引入 <code>fast_io_hosted.h</code> 與具象裝置別名</td><td>Hosted</td><td>內建緩衝/加鎖具體裝置型別別名：<code>ibuf_file</code>、<code>obuf_file</code>、<code>iobuf_file</code>、<code>u8obuf_file</code>、<code>native_pipe</code>、<code>native_socket_file</code>、<code>dir_file</code>。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_crypto.h" data-line="1">fast_io_crypto.h</a></td><td><code>fast_io_crypto/primitives.h</code> + <code>manipulators.h</code></td><td>Freestanding（純 CPU 密碼基元）</td><td><code>sha1</code>、<code>sha256</code>、<code>sha512</code>、<code>md5</code>、<code>blake3</code>、<code>hmac</code>、AES/ChaCha 及 <code>mnp::hash_digest*</code>（<a href="#/crypto">密碼雜湊</a>）。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_hosted_crypto.h" data-line="1">fast_io_hosted_crypto.h</a></td><td>引入 <code>fast_io_hosted.h</code> + <code>fast_io_crypto.h</code></td><td>Hosted</td><td><code>fast_io_crypto/platforms/impl.h</code> 硬體/系統加密加速、<code>fast_io_crypto/secure/</code>（AEAD、HPKE、TLS 1.3）與公開金鑰操縱器。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_i18n.h" data-line="1">fast_io_i18n.h</a></td><td>引入 <code>fast_io_hosted.h</code> + <code>fast_io_i18n/*</code></td><td>Hosted</td><td><code>native_l10n</code>、<code>basic_lc_imbue</code>、在地化數字/時間格式化（<a href="#/i18n">國際化與在地化</a>）。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_legacy.h" data-line="1">fast_io_legacy.h</a></td><td>引入 <code>&lt;streambuf&gt;</code>、<code>&lt;fstream&gt;</code>、<code>&lt;sstream&gt;</code> + <code>fast_io.h</code></td><td>Hosted + C++ 標準串流</td><td><code>filebuf_file</code>、<code>basic_filebuf_io_observer</code> 及 glibc/libstdc++/libc++/MSVC STL 底層緩衝指標互通（<a href="#/legacy">舊有串流互通</a>）。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_format/format.h" data-line="1">fast_io_format/*.h</a></td><td><code>print.h</code>、<code>to.h</code>、<code>concat_std.h</code>、<code>concat_fast_io.h</code>、<code>async_print.h</code></td><td>Freestanding / Hosted 獨立外觀</td><td>無格式字串語意式外觀 <code>fast_io::fmt::{print, pprint, rprint, to, concat_std, concat_fast_io}</code>（<a href="#/to-concat">to 與 concat</a>）。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_dsal/string.h" data-line="1">fast_io_dsal/*.h</a></td><td>獨立按需容器標頭檔（<code>vector.h</code>、<code>string.h</code>、<code>deque.h</code> 等）</td><td>Freestanding</td><td>資料結構抽象層容器與傳回 <code>fast_io::string</code> 之 <code>concat_fast_io</code>（<a href="#/dsal">DSAL 容器</a>）。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_driver/yyjson.h" data-line="1">fast_io_driver/*.h</a></td><td>可選用 29 個第三方工具整合標頭檔</td><td>Hosted / 核心 / 第三方 SDK</td><td>配接 Boost.Asio、OpenSSL、Qt、MFC、LLVM、zlib、yyjson、TBB、Windows、Linux/NT 核心驅動（<a href="#/drivers">第三方驅動</a>）。</td></tr>
  </tbody>
</table>
</div>

<h2 id="directory-tree">2. <code>include/</code> 下 11 個內部實作目錄職責圖</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>目錄路徑</th><th>核心職責與模組分工</th></tr></thead>
  <tbody>
    <tr><td><a class="src" data-src="include/fast_io_core_impl/operations/impl.h" data-line="1">include/fast_io_core_impl/</a></td><td>核心操作引擎（<code>printimpl</code>、<code>readimpl</code>、<code>writeimpl</code>、<code>region</code>、<code>transmitimpl</code>、<code>transcodeimpl</code>、<code>parallel</code>、<code>transactional</code>、指標收斂 <code>refs</code>）、操縱器、<code>codecvt</code> 與整數剖析格式化。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="1">include/fast_io_freestanding_impl/</a></td><td>緩衝串流包裝（<code>io_buffer/</code>）、裝飾過濾器、<code>auto_indent</code>、序列化編解碼器及協程非同步狀態/操作核心（<code>async/</code>）。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_hosted/platforms/posix.h" data-line="1">include/fast_io_hosted/</a></td><td>跨平台作業系統實作：POSIX、Win32、NT/Zw、Wine、核心非同步環（<code>io_uring</code>、IOCP、kqueue）、執行緒池、通訊端、行程與檔案載入器（<code>file_loaders/</code>）。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="1">include/fast_io_legacy_impl/</a></td><td>以零拷貝緩衝區指標剖析直接橋接 C <code>FILE*</code>（glibc、musl、BSD、MSVCRT、UCRT）與 C++ <code>streambuf</code>（libstdc++、libc++、MSVC STL）。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_dsal/vector.h" data-line="1">include/fast_io_dsal/</a></td><td>獨立高內聚容器實作（<code>vector</code>、<code>string</code>、<code>deque</code>、<code>list</code>、<code>forward_list</code>、<code>array</code>、<code>span</code>、<code>tuple</code>、<code>stack</code>、<code>queue</code>、<code>priority_queue</code>、<code>bitvec</code>、<code>str_btree_set</code>）及配置器。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_driver/timer.h" data-line="1">include/fast_io_driver/</a></td><td>選配式第三方函式庫與作業系統核心配接標頭檔，未明確 <code>#include</code> 則零編譯負荷。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_crypto/primitives.h" data-line="1">include/fast_io_crypto/</a></td><td>常數時間與 SIMD 加速雜湊演算法、HMAC、對稱密碼及串流雜湊介面。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_crypto/secure/aead.h" data-line="1">include/fast_io_crypto/secure/</a></td><td>高階安全傳輸協定實作：AEAD 頁框、Curve25519/X448、ECDSA、HPKE、RFC 8188 與 TLS 1.3 元件。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_format/print.h" data-line="1">include/fast_io_format/</a></td><td>分離格式字串剖析負擔的語意式外觀介面（<code>print</code>、<code>async_print</code>、<code>concat_std</code>、<code>concat_fast_io</code>、<code>to</code>）。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_i18n/lc.h" data-line="1">include/fast_io_i18n/</a></td><td>POSIX 編譯式區域設定表（<code>lc_locale</code>）、在地化數字/貨幣/時間格式化與串流配接器。</td></tr>
    <tr><td><a class="src" data-src="include/fast_io_unit/floating.h" data-line="1">include/fast_io_unit/</a></td><td>專屬領域單元轉碼器：Ryu/Grisu IEEE-754 浮點數、Base64、bitset、complex、chrono/timespec、檔案系統路徑、GB18030、UTF 與 <code>std::string</code> 繫結。</td></tr>
  </tbody>
</table>
</div>

<h2 id="architecture-layers">3. 雙重分層架構總覽（源自 <code>AGENTS.md</code>）</h2>
<p><code>fast_io</code> 於「標頭檔編譯邊界」與「檔案控制代碼抽象深度」兩個正交方向皆維持清晰單調的分層結構：</p>
<div class="grid-2">
  <div class="card">
    <h4>5 層標頭檔套件架構</h4>
    <p>1. <code>fast_io_concept.h</code>（概念層）&rarr; 2. <code>fast_io_core.h</code>（獨立原語）&rarr; 3. <code>fast_io_freestanding.h</code>（緩衝/非同步）&rarr; 4. <code>fast_io_hosted.h</code>（平台實作）&rarr; 5. <code>fast_io.h</code>（完整主入口）。</p>
  </div>
  <div class="card">
    <h4>6 層檔案控制代碼堆疊</h4>
    <p>由底向上（移動建構提升）：<code>wine_file</code> &rarr; <code>nt_file</code> &rarr; <code>win32_file</code> &rarr; <code>posix_file</code> &rarr; <code>c_file</code> &rarr; <code>filebuf_file</code>。<br>由頂向下：透過 <code>static_cast</code> 零成本降轉為下層 <code>*_io_observer</code>（<a href="#/device-layers">裝置分層</a>）。</p>
  </div>
</div>

<h2 id="inclusion-contract">4. 引入順序與前置處理器開關契約</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 先引入欲掛鉤零拷貝支援之 C++ 標準函式庫標頭檔，再引入 <fast_io.h>：
#include <string>
#include <string_view>
// 可選編譯開關（需置於引入前）：
// #define FAST_IO_DISABLE_FLOATING_POINT
#include <fast_io.h>
#include <fast_io_device.h>
</script>
<div class="api-body">
  <p><a class="src" data-src="include/fast_io_hosted.h" data-line="1">fast_io_hosted.h</a> 與 <a class="src" data-src="include/fast_io_i18n.h" data-line="14">fast_io_i18n.h</a> 會檢查標準函式庫防重複引入巨集（如 <code>_GLIBCXX_STRING</code>、<code>_GLIBCXX_STRING_VIEW</code>、<code>_LIBCPP_STRING</code>），僅於已引入對應容器時啟用零拷貝多載，同時確保極簡組建不強迫拉入額外標準標頭檔。</p>
  <table class="params">
    <thead><tr><th>引入順序 / 組態巨集</th><th>型別</th><th>作用與適用情境</th><th>預設值 / 備註</th></tr></thead>
    <tbody>
      <tr><td><code>&lt;string&gt;</code> / <code>&lt;string_view&gt;</code> 先置</td><td>引入順序</td><td>啟用 <code>std::string</code> 與 <code>std::string_view</code> 的零拷貝印出與掃描多載。</td><td>宿主程式使用 STL 字串時建議一律前置引入。</td></tr>
      <tr><td><code>&lt;streambuf&gt;</code> / <code>&lt;fstream&gt;</code> 先於 <code>fast_io_legacy.h</code></td><td>引入順序</td><td>開放 <code>filebuf_file</code> 與標準串流緩衝觀察器之零成本互通。</td><td>直接引入 <code>&lt;fast_io_legacy.h&gt;</code> 時內部已自動安排妥當。</td></tr>
      <tr><td><code>FAST_IO_DISABLE_FLOATING_POINT</code></td><td>巨集開關</td><td>略過 <code>fast_io_unit/floating/impl.h</code>，適用於純整數運算之無浮點裸機環境。</td><td>預設未定義（完整啟用 IEEE-754 Ryu/Grisu）。</td></tr>
      <tr><td><code>__HERBCEPTIONS__</code> / <code>-fherbceptions</code></td><td>編譯器方言</td><td>將 <code>FAST_IO_HERBCEPTIONS_THROWS</code> 切換為靜態確定性 Herbceptions 例外路徑。</td><td>標準編譯器環境預設採用標準 C++ 例外。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>組建負擔：</strong>僅引入 <code>&lt;fast_io_core.h&gt;</code> 時，即使完全缺乏作業系統與 C/C++ 標準串流執行時期亦可迅速完成編譯。</div>
  <div class="throws"><strong>編譯診斷：</strong>於非 C++ 或低於 C++20 標準環境下引入時，前置處理器會立即回報清晰的 <code>#error</code> 錯誤。</div>
</div>
</div>
`
});
