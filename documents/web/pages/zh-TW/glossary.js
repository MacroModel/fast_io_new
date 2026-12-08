FIO.page('zh-TW', 'glossary', {
  title: '術語表',
  lead: '依語系排序的 100 個 fast_io 核心術語索引：涵蓋日常輸出輸入、檔案裝置、操縱器、格式化與剖析、字串拼接、定位/區域 I/O 與精簡 [Dev] 底層架構指標。',
  badges: [
    { text: '使用者指南', kind: 'ok' },
    { text: '100 項術語', kind: 'info' }
  ],
  html: String.raw`
<h2 id="quick-jump">1. 常用入門術語速查</h2>
<div class="callout tip">
  <p class="callout-title">詞條標記說明</p>
  <p>標有<strong>指南</strong>徽章的詞條聚焦日常程式設計，直接連結至對應教學；標有 <strong>[Dev]</strong> 徽章的詞條以簡白文字說明底層架構，並連結至開發者文件。所有詞條均依繁體中文語系規則排序。</p>
</div>
<p>初次接觸 <code>fast_io</code>？可先從以下高頻詞條快速切入，再瀏覽下方完整清單：</p>
<p style="display:flex;flex-wrap:wrap;gap:8px;line-height:1.9"><a class="badge ok" href="#/glossary/term-print">io::print / println</a> <a class="badge ok" href="#/glossary/term-scan">io::scan</a> <a class="badge ok" href="#/glossary/term-manipulator">mnp::*</a> <a class="badge ok" href="#/glossary/term-obuf-file">obuf_file / ibuf_file</a> <a class="badge ok" href="#/glossary/term-native-file">native_file</a> <a class="badge ok" href="#/glossary/term-open-mode">open_mode</a> <a class="badge ok" href="#/glossary/term-concat-std">concat_std / concat_fast_io</a> <a class="badge ok" href="#/glossary/term-to">io::to / inplace_to</a> <a class="badge ok" href="#/glossary/term-error">fast_io::error</a> <a class="badge ok" href="#/glossary/term-parse-by-scan">io::parse_by_scan</a> <a class="badge ok" href="#/glossary/term-positioned-io">pprint / pscan</a> <a class="badge ok" href="#/glossary/term-region-io">rprint / rscan</a> <a class="badge ok" href="#/glossary/term-anchor">seek_beg / cur / end</a> <a class="badge ok" href="#/glossary/term-transmit">io::transmit</a></p>

<h2 id="alphabetical-terms">2. 依本地排序的完整術語表</h2>
<dl class="defs">
  <dt id="term-playground">互動式演練場 <span class="badge ok">指南</span></dt>
  <dd>本文件內建的瀏覽器互動模擬器，可即時對照串流輸出、定位偏移、區域邊界、剖析狀態碼、字串轉換與裝置傳輸效果。 <a href="#/playground">延伸閱讀： playground</a></dd>
  <dt id="term-layer-cast">六層檔案堆疊模型 <span class="badge ok">指南</span></dt>
  <dd><code>wine_file</code> → <code>nt_file</code> → <code>win32_file</code> → <code>posix_file</code> → <code>c_file</code> → <code>filebuf_file</code> 六層結構：由底向上移動轉移所有權，由上向下 <code>static_cast</code> 為底層 <code>*_io_observer</code> 取得原生控制代碼。 <a href="#/tut-files">延伸閱讀： tut-files</a></dd>
  <dt id="term-dev-io-scatter">分散/聚集系統呼叫（<code>io_scatter_t</code>） <span class="badge info">[Dev]</span></dt>
  <dd>向量化描述子陣列，讓無緩衝裝置在單次 <code>writev</code> 或 <code>WSASend</code> 系統呼叫中一次傳送多段不連續記憶體。 <a href="#/stream">延伸閱讀： stream</a></dd>
  <dt id="term-dev-scan-ctx">可恢復掃描狀態機 <span class="badge info">[Dev]</span></dt>
  <dd>支援跨越底層讀取緩衝區邊界暫停與恢復的雙層掃描協定（連續區段快路徑與帶上下文狀態機）。 <a href="#/scan">延伸閱讀： scan</a></dd>
  <dt id="term-async-parallel">平行分塊 I/O <span class="badge ok">指南</span></dt>
  <dd>將檔案劃分為互不重疊的偏移區間，透過多執行緒平行執行讀寫或傳輸（在 POSIX 平台需連結 <code>-pthread</code>）。 <a href="#/tut-parallel">延伸閱讀： tut-parallel</a></dd>
  <dt id="term-dev-parallel-algo">平行區域排程與切分 <span class="badge info">[Dev]</span></dt>
  <dd>平行檔案複製與並發演算法內部使用的分片粒度計算、執行緒工作切分與彙整同步機制。 <a href="#/parallel-algorithms">延伸閱讀： parallel-algorithms</a></dd>
  <dt id="term-i18n">本地化與國際化（<code>&lt;fast_io_i18n.h&gt;</code>） <span class="badge ok">指南</span></dt>
  <dd>按需引入的顯式本地化模組（<code>native_l10n</code>），避免全域 <code>std::locale</code> 鎖定拖慢預設核心 I/O。 <a href="#/i18n">延伸閱讀： i18n</a></dd>
  <dt id="term-dir-file">目錄控制代碼（<code>dir_file</code> / <code>at()</code>） <span class="badge ok">指南</span></dt>
  <dd>安全目錄控制代碼，支援基於目錄描述子的相對路徑開檔（<code>at(dir)</code>），避免工作目錄競爭與路徑穿越風險。 <a href="#/tut-files">延伸閱讀： tut-files</a></dd>
  <dt id="term-dev-transactional">交易持久化與原子替換協定 <span class="badge info">[Dev]</span></dt>
  <dd>暫存寫入、核心頁快取屏障（<code>fsync</code>/<code>FlushFileBuffers</code>）與目錄中繼資料原子替換的嚴格順序保障。 <a href="#/transactional">延伸閱讀： transactional</a></dd>
  <dt id="term-dev-print-dispatch">多參數列印編譯期管線 <span class="badge info">[Dev]</span></dt>
  <dd>於編譯期將連續多個支援預留大小計算的參數融合進單次緩衝區檢查或聚合陣列的排程管線。 <a href="#/print-dispatch">延伸閱讀： print-dispatch</a></dd>
  <dt id="term-codecvt">字元編碼轉換（<code>mnp::code_cvt</code>） <span class="badge ok">指南</span></dt>
  <dd>在 UTF-8、UTF-16、UTF-32、<code>wchar_t</code> 與 GB18030 之間進行串流即時轉碼，不需配置臨時字串緩衝區。 <a href="#/transcode">延伸閱讀： transcode</a></dd>
  <dt id="term-custom-type-user">自訂可列印型別 <span class="badge ok">指南</span></dt>
  <dd>使用者自訂結構不需撰寫 <code>std::ostream&amp; operator&lt;&lt;</code> 即可直接用於 <code>io::print</code> 與 <code>concat_std</code>；詳細擴充方式請參見對應 <code>[Dev]</code> 詞條。 <a href="#/tut-output">延伸閱讀： tut-output</a></dd>
  <dt id="term-stream-io">串流 I/O <span class="badge ok">指南</span></dt>
  <dd>依序推進游標的讀寫模型（<code>io::print</code>、<code>io::scan</code>），每次操作從目前游標位置開始並自動向前移動。 <a href="#/tut-output">延伸閱讀： tut-output</a></dd>
  <dt id="term-dev-concept-tree">串流與裝置概念階層樹 <span class="badge info">[Dev]</span></dt>
  <dd>依輸入/輸出串流、緩衝串流、定位裝置、有界區域與非同步原語分類編譯期約束的體系架構。 <a href="#/concept-tree">延伸閱讀： concept-tree</a></dd>
  <dt id="term-dev-tx-batch">批次提交排程（<code>pcommit_batch</code>） <span class="badge info">[Dev]</span></dt>
  <dd>將多組定位或區域分散寫入請求整合於同一持久化屏障下提交，顯著降低頻繁 <code>fsync</code> 帶來的延遲放大。 <a href="#/tx-batch">延伸閱讀： tx-batch</a></dd>
  <dt id="term-sync-async">協程非同步 I/O（<code>async_print</code> / <code>task</code>） <span class="badge ok">指南</span></dt>
  <dd>基於作業系統完成佇列（<code>io_uring</code>、IOCP、kqueue）的 C++20 協程非阻塞 I/O，可使用 <code>co_await</code> 編寫一致的非同步檔案與網路程式。 <a href="#/tut-async">延伸閱讀： tut-async</a></dd>
  <dt id="term-char-arrays">固定字元陣列與字串字面值列印行為 <span class="badge ok">指南</span></dt>
  <dd>字串字面值會安全輸出文字內容；針對非字面值 <code>char[N]</code> 緩衝區或 <code>char const*</code> 指標，請顯式包裝為 <code>mnp::os_c_str</code> 或 <code>mnp::strvw</code> 以免產生歧義。 <a href="#/tut-output">延伸閱讀： tut-output</a></dd>
  <dt id="term-positioned-io">定位 I/O（<code>pprint</code> / <code>pprintln</code> / <code>pscan</code>） <span class="badge ok">指南</span></dt>
  <dd>隨機讀寫介面，接受 <code>Pos</code> 或 <code>(off, sdir)</code>（<code>mnp::beg</code>/<code>cur</code>/<code>end</code>、<code>fpos</code> 或 <code>seekdir</code>）並回傳絕對結束偏移。注意 <code>mnp::cur(n)</code> 相對於目前串流游標計算且不會移動該游標。 <a href="#/tut-positioned">延伸閱讀： tut-positioned</a></dd>
  <dt id="term-dev-positioned-impl">定位偏移解析與短寫重試 <span class="badge info">[Dev]</span></dt>
  <dd><code>pread_all</code>/<code>pwrite_all</code> 將 <code>Pos</code> / <code>(off, sdir)</code> 解析為絕對偏移並於遇到部分傳輸時安全循環重試的機制。 <a href="#/positioned">延伸閱讀： positioned</a></dd>
  <dt id="term-ws-skip">空白略過與精確讀取 <span class="badge ok">指南</span></dt>
  <dd><code>io::scan</code> 預設在讀取數字與符記前會略過前導空白；若必須保留空白或讀取單字元，請改用 <code>mnp::line_get</code>、<code>mnp::whole_get</code> 或 <code>mnp::ch_get</code>。 <a href="#/tut-input">延伸閱讀： tut-input</a></dd>
  <dt id="term-dev-async-backend">非同步完成佇列後端（<code>io_uring</code> / IOCP / kqueue） <span class="badge info">[Dev]</span></dt>
  <dd>向核心完成佇列提交非同步請求並於完成事件到達時喚醒對應協程控制代碼的底層後端實作。 <a href="#/async-backends">延伸閱讀： async-backends</a></dd>
  <dt id="term-fixed-sci">浮點數格式化操縱器（<code>mnp::fixed</code> / <code>scientific</code> / <code>general</code> / <code>hexfloat</code>） <span class="badge ok">指南</span></dt>
  <dd>最短精確十進位與十六進位浮點數格式化工具。注意 <code>mnp::fixed(x, prec)</code> 預設會裁去尾端多餘的 0，若要保留尾零請指定 <code>mnp::floating_precision::fractional_preserve_trailing_zero</code>。 <a href="#/tut-format">延伸閱讀： tut-format</a></dd>
  <dt id="term-cmake">純標頭檔與 CMake 整合 <span class="badge ok">指南</span></dt>
  <dd><code>fast_io</code> 為純標頭檔函式庫，<code>CMakeLists.txt</code> 不提供預編譯目標：可直接使用 <code>-I include</code>（C++20+）或定義指向 <code>include/</code> 的 <code>INTERFACE</code> 目標。 <a href="#/install">延伸閱讀： install</a></dd>
  <dt id="term-mmap-file">記憶體映射檔案（<code>memory_map_file</code>） <span class="badge ok">指南</span></dt>
  <dd>將磁碟檔案頁面直接映射至處理程序虛擬位址空間（<code>native_memory_map_file</code>），適合大檔案的零拷貝掃描與讀取。 <a href="#/tut-memory">延伸閱讀： tut-memory</a></dd>
  <dt id="term-memory-file">記憶體緩衝與檢視（<code>ibuffer_view</code> / <code>obuffer_view</code>） <span class="badge ok">指南</span></dt>
  <dd>直接基於記憶體區間或字串參考的無額外配置串流裝置（<code>ibuffer_view</code>、<code>obuffer_view</code>、<code>ostring_ref</code>），可在記憶體中高速執行 <code>print</code> 與 <code>scan</code>。 <a href="#/tut-memory">延伸閱讀： tut-memory</a></dd>
  <dt id="term-dev-status-define">動態輸出自訂點（<code>status_io_print_define</code>） <span class="badge info">[Dev]</span></dt>
  <dd>針對輸出長度無法預知的複雜型別或診斷物件的自訂點，直接向目標輸出串流逐步列印內容。 <a href="#/custom-types">延伸閱讀： custom-types</a></dd>
  <dt id="term-region-io">區域 I/O（<code>rprint</code> / <code>rprintln</code> / <code>rscan</code> / <code>subregion</code>） <span class="badge ok">指南</span></dt>
  <dd>有界區間 I/O，僅接受 <code>region_coordinate</code> 或以 <code>beg</code>/<code>end</code> 為錨點的 <code>(off, anchor)</code>。無論編譯期或執行期 <code>cur</code>，以及正結尾偏移（<code>mnp::end(+n)</code> 會擲出 <code>fast_io::error</code> Invalid argument）皆不合法。 <a href="#/tut-positioned">延伸閱讀： tut-positioned</a></dd>
  <dt id="term-dev-region-impl">區域座標邊界驗證機制 <span class="badge info">[Dev]</span></dt>
  <dd>保護有界區域安全的雙層驗證：編譯期拒絕靜態 <code>cur</code>、負常數與正 <code>end</code>；執行期對負偏移與 <code>seekdir::cur</code> 擲出等同 <code>parse_code::invalid</code> 之錯誤，對 <code>mnp::end(+n)</code> 擲出 <code>fast_io::error</code>（Invalid argument）。 <a href="#/region">延伸閱讀： region</a></dd>
  <dt id="term-hosted">宿主模式（Hosted） <span class="badge ok">指南</span></dt>
  <dd>引入 <code>&lt;fast_io.h&gt;</code> 或 <code>&lt;fast_io_hosted.h&gt;</code> 後啟用的完整作業系統模式，支援檔案、目錄、主控台、網路通訊端、處理程序與記憶體映射。 <a href="#/install">延伸閱讀： install</a></dd>
  <dt id="term-drivers">第三方函式庫驅動（<code>&lt;fast_io_driver/*.h&gt;</code>） <span class="badge ok">指南</span></dt>
  <dd>將 Qt、Boost.Asio、OpenSSL、zlib、LLVM、Python 與 WinRT 等外部程式庫直接接入 <code>fast_io</code> 讀寫生態的轉接標頭檔。 <a href="#/drivers">延伸閱讀： drivers</a></dd>
  <dt id="term-dev-overflow-guard">無溢位數字累積檢查 <span class="badge info">[Dev]</span></dt>
  <dd>剖析整數時執行的安全上限檢查，可精確回報 <code>parse_code::overflow</code> 而絕不觸發有號整數溢位未定義行為。 <a href="#/scan">延伸閱讀： scan</a></dd>
  <dt id="term-dev-cdp">概念驅動多型（CDP） <span class="badge info">[Dev]</span></dt>
  <dd>以 C++20 Concepts 取代傳統虛擬函式表的靜態多型架構，使各種檔案、緩衝區與裝飾器在編譯期直接展開為底層系統呼叫。 <a href="#/cdp-intro">延伸閱讀： cdp-intro</a></dd>
  <dt id="term-decorator">裝飾器裝置 <span class="badge ok">指南</span></dt>
  <dd>包在基礎串流或檔案外層的可組合轉換層，用於在讀寫過程中透明執行編碼轉換或雜湊摘要等處理。 <a href="#/tut-combining">延伸閱讀： tut-combining</a></dd>
  <dt id="term-dev-transmit-impl">零拷貝傳輸排程（<code>sendfile</code> / <code>copy_file_range</code>） <span class="badge info">[Dev]</span></dt>
  <dd>依據來源與目標雙方裝置的底層描述子能力，於編譯期自動選用 <code>copy_file_range</code>、<code>sendfile</code> 或零拷貝緩衝直傳路徑。 <a href="#/transmit">延伸閱讀： transmit</a></dd>
  <dt id="term-dev-contiguous">預留上限直寫機制（<code>print_reserve_define</code>） <span class="badge info">[Dev]</span></dt>
  <dd>讓具備已知最大位元組上限的型別（整數、浮點、指標等）直接單次寫入輸出緩衝區，全程零堆積配置。 <a href="#/print">延伸閱讀： print</a></dd>
  <dt id="term-ipc-socket">管線與網路通訊端（<code>native_pipe</code> / <code>native_socket_file</code>） <span class="badge ok">指南</span></dt>
  <dd>原生管線、TCP/UDP 通訊端與子處理程序串流，可直接搭配 <code>io::print</code>、<code>io::scan</code> 與緩衝包裝器使用。 <a href="#/net-ipc">延伸閱讀： net-ipc</a></dd>
  <dt id="term-dev-to-concat-impl">精準兩階段字串建構核心 <span class="badge info">[Dev]</span></dt>
  <dd>剖析 <code>concat_std</code> 如何先累計精確總長度再以單次配置寫入完成建構，以及 <code>io::to</code> 如何支援 <code>constexpr</code> 執行。 <a href="#/to-concat">延伸閱讀： to-concat</a></dd>
  <dt id="term-width">寬度與對齊（<code>mnp::left</code> / <code>right</code> / <code>middle</code> / <code>internal</code>） <span class="badge ok">指南</span></dt>
  <dd>欄位寬度、對齊方式與填補字元操縱器（例如 <code>mnp::right(42, 6, '0')</code> 輸出 <code>000042</code>；<code>internal</code> 會將正負號置於填補字元之前）。 <a href="#/tut-format">延伸閱讀： tut-format</a></dd>
  <dt id="term-dev-composition">層級組合與轉接器堆疊 <span class="badge info">[Dev]</span></dt>
  <dd>說明緩衝包裝器、編碼裝飾器與裝置在任意層級堆疊時如何乾淨透傳能力特性並維持零開銷。 <a href="#/composition">延伸閱讀： composition</a></dd>
  <dt id="term-dev-numeric">數值查表與 Dragonbox/Ryū 核心 <span class="badge info">[Dev]</span></dt>
  <dd>驅動高吞吐整數與浮點數格式化的多位數字查表、SIMD 拆位與 IEEE-754 最短精確轉換核心演算法。 <a href="#/numeric">延伸閱讀： numeric</a></dd>
  <dt id="term-standard-streams">標準串流存取函式（<code>out()</code> / <code>err()</code> / <code>in()</code> / <code>u8out()</code>） <span class="badge ok">指南</span></dt>
  <dd>直接回傳標準輸入/輸出/錯誤串流的函式：<code>fast_io::out()</code>、<code>err()</code>、<code>in()</code> 與 <code>u8out()</code> 等。注意並無 <code>wout()</code>，寬字元請使用 <code>wc_stdout()</code> 或 <code>native_stdout&lt;wchar_t&gt;()</code>。 <a href="#/tut-output">延伸閱讀： tut-output</a></dd>
  <dt id="term-header-order">標頭檔引入順序 <span class="badge ok">指南</span></dt>
  <dd>必須將 <code>&lt;string&gt;</code>、<code>&lt;string_view&gt;</code> 等標準標頭檔放在 <code>&lt;fast_io.h&gt;</code> <strong>之前</strong>引入，<code>concat_std</code> 等功能才會正確啟用。 <a href="#/install">延伸閱讀： install</a></dd>
  <dt id="term-compile-time-fmt">編譯期格式字串（<code>fast_io::fmt::print</code>） <span class="badge ok">指南</span></dt>
  <dd>位於 <code>&lt;fast_io_format/format.h&gt;</code> 的可選前端，支援 <code>fmt::print&lt;"{}"&gt;</code>、<code>fmt::printf&lt;"%d"&gt;</code> 與 <code>fmt::concat_std</code>；執行期動態格式字串會在編譯期被拒絕。 <a href="#/tut-output">延伸閱讀： tut-output</a></dd>
  <dt id="term-buffered-device">緩衝式 I/O（<code>ibuf_file</code> / <code>obuf_file</code> / <code>iobuf_file</code>） <span class="badge ok">指南</span></dt>
  <dd>在無緩衝系統控制代碼外層加上記憶體緩衝區的裝置型別，能把頻繁的小額讀寫聚合成少量大型系統呼叫。 <a href="#/buffers">延伸閱讀： buffers</a></dd>
  <dt id="term-manipulator">操縱器（<code>fast_io::mnp::*</code>） <span class="badge ok">指南</span></dt>
  <dd>僅作用於單一參數的輕量無狀態包裝器，用於控制進位、精度、對齊、整行讀取或座標（如 <code>hex</code>、<code>fixed</code>、<code>width</code>、<code>line_get</code>、<code>beg</code>），不會污染串流狀態。 <a href="#/tut-format">延伸閱讀： tut-format</a></dd>
  <dt id="term-file-loader">整檔載入（<code>native_file_loader</code> / <code>whole_get</code>） <span class="badge ok">指南</span></dt>
  <dd>將整份檔案一次載入連續記憶體（<code>native_file_loader</code> 或 <code>mnp::whole_get(str)</code>），方便後續於記憶體中高速掃描剖析。 <a href="#/tut-memory">延伸閱讀： tut-memory</a></dd>
  <dt id="term-freestanding">獨立模式（Freestanding） <span class="badge ok">指南</span></dt>
  <dd>於作業系統核心、嵌入式韌體或啟用 <code>-ffreestanding -fno-exceptions -fno-rtti</code> 的環境中僅引入 <code>&lt;fast_io_core.h&gt;</code> 或 <code>&lt;fast_io_freestanding.h&gt;</code> 進行編譯。 <a href="#/install">延伸閱讀： install</a></dd>
  <dt id="term-anchor">錨點（<code>seek_beg</code> / <code>seek_cur</code> / <code>seek_end</code>） <span class="badge ok">指南</span></dt>
  <dd>定位 I/O 與區域 I/O 中與偏移量配對的基準點（<code>seek_beg</code>、<code>seek_cur</code>、<code>seek_end</code> 及操縱器 <code>mnp::beg</code>、<code>mnp::cur</code>、<code>mnp::end</code>）。在定位 I/O（<code>pprint</code>/<code>pscan</code>）中，<code>mnp::cur(n)</code> 相對於目前串流游標計算且不會移動游標；區域 I/O（<code>rprint</code>/<code>rscan</code>）僅允許 <code>beg</code> 與 <code>end</code>，拒絕 <code>cur</code>。 <a href="#/tut-positioned">延伸閱讀： tut-positioned</a></dd>
  <dt id="term-dev-decay">轉發與值退化規則（<code>io_print_forward</code>） <span class="badge info">[Dev]</span></dt>
  <dd>於進入實際格式化分發前統一正規化參考、陣列與包裝型別，避免產生冗餘的模板具現化膨脹。 <a href="#/print-dispatch">延伸閱讀： print-dispatch</a></dd>
  <dt id="term-zlib-crypto">雜湊與壓縮輸出裝置（<code>sha256</code> / <code>zlib</code>） <span class="badge ok">指南</span></dt>
  <dd>密碼學雜湊器（<code>sha1</code>、<code>sha256</code>、<code>sha512</code>、<code>hmac</code>）與壓縮驅動可直接作為一般輸出裝置接收 <code>io::print</code> 與 <code>io::transmit</code>。 <a href="#/crypto">延伸閱讀： crypto</a></dd>
  <dt id="term-observer">觀察者控制代碼（<code>io_observer</code>） <span class="badge ok">指南</span></dt>
  <dd>對已開啟控制代碼、檔案描述子或 <code>FILE*</code> 的非擁有檢視（如 <code>native_io_observer</code>、<code>c_io_observer</code>），用於傳遞讀寫能力而不接管關閉責任。 <a href="#/tut-files">延伸閱讀： tut-files</a></dd>
  <dt id="term-dev-adl">ADL 擴充自訂點（<code>print_define</code> / <code>scan_define</code>） <span class="badge info">[Dev]</span></dt>
  <dd>使用者型別如何透過引數相依查找（ADL）於自身命名空間註冊列印與剖析邏輯，而不必更動函式庫標頭檔。 <a href="#/custom-types">延伸閱讀： custom-types</a></dd>
  <dt id="term-c-stdin">C 標準串流包裝（<code>c_stdin</code> / <code>wc_stdout</code>） <span class="badge ok">指南</span></dt>
  <dd>對 C 標準庫 <code>stdin</code>、<code>stdout</code> 與 <code>stderr</code> 的零開銷觀察者包裝，提供窄字元、寬字元（<code>wc_stdout()</code>）與 UTF-8 版本。 <a href="#/legacy">延伸閱讀： legacy</a></dd>
  <dt id="term-modules">C++20 模組支援（<code>share/fast_io/</code>） <span class="badge ok">指南</span></dt>
  <dd>位於 <code>share/fast_io/</code> 下的 C++20 模組介面檔，匯出 <code>fast_io::fpos</code>、<code>seek_beg</code>/<code>cur</code>/<code>end</code> 與核心操作介面。 <a href="#/install">延伸閱讀： install</a></dd>
  <dt id="term-dev-cpo-network">CPO 回退與分發網路 <span class="badge info">[Dev]</span></dt>
  <dd>將高階呼叫自動配對至目標裝置所支援最優底層原語（直接寫入緩衝、聚合寫入或位元組寫入）的分發網。 <a href="#/cpo-network">延伸閱讀： cpo-network</a></dd>
  <dt id="term-dsal">DSAL（<code>fast_io::dsal</code>） <span class="badge ok">指南</span></dt>
  <dd>資料結構抽象層（<code>&lt;fast_io_dsal/*.h&gt;</code>），提供相容獨立模式的 <code>fast_io::vector</code>、<code>fast_io::string</code> 與 <code>fast_io::deque</code> 等容器。 <a href="#/dsal">延伸閱讀： dsal</a></dd>
  <dt id="term-c-file"><code>fast_io::c_file</code> <span class="badge ok">指南</span></dt>
  <dd>封裝 C 標準函式庫 <code>FILE*</code> 的所有權型別，支援直接高速存取內部緩衝區，並附帶 <code>c_file_unlocked</code> 與 <code>c_io_observer</code>。 <a href="#/legacy">延伸閱讀： legacy</a></dd>
  <dt id="term-concat-fast-io"><code>fast_io::concat_fast_io</code> <span class="badge ok">指南</span></dt>
  <dd>於 <code>&lt;fast_io_dsal/string.h&gt;</code> 中精確預先計算大小並建構 <code>fast_io::string</code>，完整保留所有空白字元。請一律明確使用 <code>concat_fast_io</code> 或 <code>concat_std</code>，避免已棄用的 <code>concat</code>。 <a href="#/tut-strings">延伸閱讀： tut-strings</a></dd>
  <dt id="term-concat-std"><code>fast_io::concat_std</code> / <code>concatln_std</code> <span class="badge ok">指南</span></dt>
  <dd>建構 <code>std::string</code>（須在 <code>&lt;fast_io.h&gt;</code> 之前引入 <code>&lt;string&gt;</code>），一次性配置所需記憶體並完整保留空白與換行；亦提供 <code>w</code>/<code>u8</code>/<code>u16</code>/<code>u32</code> 變體。 <a href="#/tut-strings">延伸閱讀： tut-strings</a></dd>
  <dt id="term-error"><code>fast_io::error</code> <span class="badge ok">指南</span></dt>
  <dd>I/O 或剖析失敗時擲出的輕量例外物件；不需動態字串配置即可直接以 <code>io::perrln(e)</code> 列印，也能直接與 <code>fast_io::parse_code</code> 列舉比較。 <a href="#/quickstart">延伸閱讀： quickstart</a></dd>
  <dt id="term-fpos"><code>fast_io::fpos</code> / <code>mnp::fpos</code> <span class="badge ok">指南</span></dt>
  <dd>將偏移量與 <code>seekdir</code> 錨點封裝在一起的座標型別，可用於 <code>pprint</code> 與 <code>pscan</code> 等定位操作。 <a href="#/tut-positioned">延伸閱讀： tut-positioned</a></dd>
  <dt id="term-ibuf-file"><code>fast_io::ibuf_file</code> <span class="badge ok">指南</span></dt>
  <dd>為 <code>native_file</code> 搭配自動讀取緩衝區的輸入檔案型別，是以 <code>io::scan</code> 循序讀取文字或設定檔的首選。 <a href="#/tut-input">延伸閱讀： tut-input</a></dd>
  <dt id="term-io-temp"><code>fast_io::io_temp</code> <span class="badge ok">指南</span></dt>
  <dd>建立由作業系統託管的匿名暫存檔案（透過 <code>io_temp()</code>），支援雙向讀寫並於關閉解構時自動清除回收。 <a href="#/tut-files">延伸閱讀： tut-files</a></dd>
  <dt id="term-inplace-to"><code>fast_io::io::inplace_to</code> <span class="badge ok">指南</span></dt>
  <dd>原地覆寫既有的可變變數或剖析代理（例如預先 <code>reserve</code> 過的 <code>std::string</code>），避免於迴圈中反覆進行堆積記憶體配置。 <a href="#/tut-strings">延伸閱讀： tut-strings</a></dd>
  <dt id="term-to"><code>fast_io::io::to&lt;T&gt;</code> <span class="badge ok">指南</span></dt>
  <dd>支援 <code>constexpr</code> 的格式化並剖析轉換函式（含 <code>wto</code>/<code>u8to</code>/<code>u16to</code>/<code>u32to</code>）。注意：<code>io::to&lt;std::string&gt;</code> 會在空白處停止，拼接完整字串請改用 <code>concat_std</code>。 <a href="#/tut-strings">延伸閱讀： tut-strings</a></dd>
  <dt id="term-iobuf-file"><code>fast_io::iobuf_file</code> <span class="badge ok">指南</span></dt>
  <dd>同時具備讀取與寫入緩衝區的雙向緩衝檔案包裝器。 <a href="#/buffers">延伸閱讀： buffers</a></dd>
  <dt id="term-native-file"><code>fast_io::native_file</code> <span class="badge ok">指南</span></dt>
  <dd>無緩衝原生作業系統檔案控制代碼（POSIX 下為 <code>posix_file</code>，Windows 下為 <code>win32_file</code>/<code>nt_file</code>），直接發出系統呼叫而無 C <code>FILE*</code> 鎖定開銷。 <a href="#/tut-files">延伸閱讀： tut-files</a></dd>
  <dt id="term-obuf-file"><code>fast_io::obuf_file</code> <span class="badge ok">指南</span></dt>
  <dd>具備輸出緩衝區的寫入檔案型別，可將多次 <code>io::print</code> 累積於緩衝區，於寫滿、呼叫 <code>io::flush</code> 或解構時自動寫出。 <a href="#/tut-output">延伸閱讀： tut-output</a></dd>
  <dt id="term-open-mode"><code>fast_io::open_mode</code> <span class="badge ok">指南</span></dt>
  <dd>強型別位元遮罩旗標（<code>in</code>、<code>out</code>、<code>app</code>、<code>trunc</code>、<code>creat</code>、<code>excl</code>、<code>sync</code>、<code>direct</code>、<code>noreplace</code>），精確控制檔案存取、截斷與同步旗標。 <a href="#/tut-files">延伸閱讀： tut-files</a></dd>
  <dt id="term-parse-code"><code>fast_io::parse_code</code> <span class="badge ok">指南</span></dt>
  <dd>剖析狀態列舉（<code>ok</code>、<code>end_of_file</code>、<code>invalid</code>、<code>overflow</code>、<code>partial</code>），可由 <code>parse_by_scan</code> 回傳，亦能直接與捕捉到的 <code>fast_io::error</code> 比較。 <a href="#/tut-input">延伸閱讀： tut-input</a></dd>
  <dt id="term-posix-file"><code>fast_io::posix_file</code> <span class="badge ok">指南</span></dt>
  <dd>封裝 POSIX 檔案描述子（<code>int fd</code>）的檔案型別，於 Linux/BSD/macOS 上直接呼叫 <code>read</code>、<code>write</code>、<code>pread</code> 與 <code>pwrite</code>。 <a href="#/tut-files">延伸閱讀： tut-files</a></dd>
  <dt id="term-debug-print"><code>io::debug_print</code> / <code>io::debug_println</code> <span class="badge ok">指南</span></dt>
  <dd>除錯診斷輸出函式；當定義 <code>FAST_IO_DISABLE_DEBUG_PRINT</code> 或套用關閉組態時會在編譯期完全消除為無操作。 <a href="#/tut-output">延伸閱讀： tut-output</a></dd>
  <dt id="term-flush"><code>io::flush</code> <span class="badge ok">指南</span></dt>
  <dd>將使用者空間輸出緩衝區（如 <code>obuf_file</code>）中尚未寫出的資料立即刷寫至底層系統裝置，並維持檔案開啟。 <a href="#/buffers">延伸閱讀： buffers</a></dd>
  <dt id="term-panic"><code>io::panic</code> / <code>io::panicln</code> <span class="badge ok">指南</span></dt>
  <dd>向標準錯誤直接寫出無緩衝致命錯誤訊息並立即終止程式，永不回傳。 <a href="#/tut-output">延伸閱讀： tut-output</a></dd>
  <dt id="term-parse-by-scan"><code>io::parse_by_scan</code> <span class="badge ok">指南</span></dt>
  <dd>不擲出例外的連續記憶體剖析函式，回傳 <code>{iter, code}</code>（包含目前位置與 <code>fast_io::parse_code</code> 狀態），適合日常驗證而避免例外開銷。 <a href="#/tut-input">延伸閱讀： tut-input</a></dd>
  <dt id="term-perr"><code>io::perr</code> / <code>io::perrln</code> <span class="badge ok">指南</span></dt>
  <dd>無緩衝地直接寫出診斷訊息至標準錯誤 <code>fast_io::err()</code>，確保訊息即時顯示且不滯留於緩衝區。 <a href="#/tut-output">延伸閱讀： tut-output</a></dd>
  <dt id="term-pfill-rfill"><code>io::pfill</code> / <code>io::rfill</code> <span class="badge ok">指南</span></dt>
  <dd>在指定位置（<code>pfill</code>）或有界區域（<code>rfill</code>）內以 <code>Pos</code> / <code>(off, anchor)</code> 座標填充重複位元組樣式。 <a href="#/tut-positioned">延伸閱讀： tut-positioned</a></dd>
  <dt id="term-print"><code>io::print</code> / <code>io::println</code> <span class="badge ok">指南</span></dt>
  <dd><code>fast_io</code> 的主力型別安全變參輸出函式，預設寫至 <code>fast_io::out()</code>，亦可將目標裝置作為首參數傳入；<code>println</code> 會在結尾附加換行符。 <a href="#/tut-output">延伸閱讀： tut-output</a></dd>
  <dt id="term-ptranscode-rtranscode"><code>io::ptranscode</code> / <code>io::rtranscode</code> <span class="badge ok">指南</span></dt>
  <dd>定位與區域版字元編碼轉換函式，可在輸入與輸出兩端指定 <code>Pos</code> 或區域座標直接進行轉碼。 <a href="#/transcode">延伸閱讀： transcode</a></dd>
  <dt id="term-scan"><code>io::scan</code> <span class="badge ok">指南</span></dt>
  <dd>主力型別安全輸入剖析函式，於讀取數值或單詞符記前自動略過空白字元，並在遇到檔案結尾或格式錯誤時擲出 <code>fast_io::error</code>。 <a href="#/tut-input">延伸閱讀： tut-input</a></dd>
  <dt id="term-transmit"><code>io::transmit</code> / <code>sptransmit</code> / <code>srtransmit</code> <span class="badge ok">指南</span></dt>
  <dd>裝置對裝置的直接資料傳輸介面（含串流、定位與區域傳輸變體），於平台支援時自動啟用核心零拷貝通道。 <a href="#/tut-copy">延伸閱讀： tut-copy</a></dd>
  <dt id="term-dev-formal">Lean 4 形式化驗證 <span class="badge info">[Dev]</span></dt>
  <dd>以 Lean 4 撰寫的機器驗證數學證明，涵蓋緩衝區不變量、數值編解碼邊界與能力分發圖正確性。 <a href="#/formal-overview">延伸閱讀： formal-overview</a></dd>
  <dt id="term-bin"><code>mnp::bin</code> / <code>mnp::bin0b</code> <span class="badge ok">指南</span></dt>
  <dd>二進位整數格式化操縱器：<code>mnp::bin(n)</code> 輸出純二進位數字，<code>mnp::bin0b(n)</code> 會加上 <code>0b</code> 前綴。 <a href="#/tut-format">延伸閱讀： tut-format</a></dd>
  <dt id="term-boolalpha"><code>mnp::boolalpha</code> <span class="badge ok">指南</span></dt>
  <dd>將布林值格式化為可讀文字 <code>true</code> 或 <code>false</code>，而非預設的 <code>1</code> / <code>0</code>。 <a href="#/tut-format">延伸閱讀： tut-format</a></dd>
  <dt id="term-chvw"><code>mnp::chvw</code> <span class="badge ok">指南</span></dt>
  <dd>字元檢視操縱器，確保字元或整數以單一字元形式輸出，而非列印成十進位數字。 <a href="#/tut-format">延伸閱讀： tut-format</a></dd>
  <dt id="term-cond"><code>mnp::cond</code> <span class="badge ok">指南</span></dt>
  <dd>內聯條件格式化操縱器：<code>mnp::cond(flag, a, b)</code> 允許兩個分支具備不同型別並直接內聯輸出。 <a href="#/tut-format">延伸閱讀： tut-format</a></dd>
  <dt id="term-hex"><code>mnp::hex</code> / <code>hex0x</code> / <code>hexupper</code> <span class="badge ok">指南</span></dt>
  <dd>十六進位與任意進位（2–36）格式化操縱器，包含 <code>hex</code>、<code>hex0x</code>、<code>hexupper</code>、<code>hex0xupper</code> 及 <code>base&lt;bs, shbase&gt;</code> / <code>baseupper</code>。 <a href="#/tut-format">延伸閱讀： tut-format</a></dd>
  <dt id="term-hex-get"><code>mnp::hex_get</code> / <code>mnp::hex0x_get</code> <span class="badge ok">指南</span></dt>
  <dd>搭配 <code>io::scan</code> 與 <code>io::inplace_to</code> 使用的十六進位輸入操縱器，分別剖析無前綴十六進位（<code>hex_get</code>）或含 <code>0x</code> 前綴的數字（<code>hex0x_get</code>）。 <a href="#/tut-input">延伸閱讀： tut-input</a></dd>
  <dt id="term-line-get"><code>mnp::line_get</code> / <code>mnp::whole_get</code> <span class="badge ok">指南</span></dt>
  <dd>保留空白字元的讀取操縱器：<code>line_get(str)</code> 讀取整行直到換行符，<code>whole_get(str)</code> 讀取從目前位置至檔案結尾的完整內容。 <a href="#/tut-input">延伸閱讀： tut-input</a></dd>
  <dt id="term-oct"><code>mnp::oct</code> / <code>mnp::oct0o</code> / <code>mnp::oct0</code> <span class="badge ok">指南</span></dt>
  <dd>八進位格式化操縱器：無前綴（<code>oct</code>）、帶 <code>0o</code> 前綴（<code>oct0o</code>）或傳統前導 <code>0</code>（<code>oct0</code>）。 <a href="#/tut-format">延伸閱讀： tut-format</a></dd>
  <dt id="term-strvw"><code>mnp::os_c_str</code> / <code>mnp::strvw</code> <span class="badge ok">指南</span></dt>
  <dd>顯式字串包裝操縱器，將以 NUL 結尾的 C 指標（<code>os_c_str(ptr)</code>）或範圍（<code>strvw(beg, end)</code>）當作文字輸出，有別於定長陣列。 <a href="#/tut-format">延伸閱讀： tut-format</a></dd>
  <dt id="term-pointervw"><code>mnp::pointervw</code> / <code>mnp::addrvw</code> <span class="badge ok">指南</span></dt>
  <dd>將指標（<code>pointervw(p)</code>）或整數記憶體位址（<code>addrvw(val)</code>）格式化為定寬 <code>0x...</code> 十六進位形式，避免將 <code>char const*</code> 誤當作字串列印。 <a href="#/tut-format">延伸閱讀： tut-format</a></dd>
  <dt id="term-barriers"><code>pcommit_batch</code> / <code>rcommit_batch</code> <span class="badge ok">指南</span></dt>
  <dd>接受定位或區域座標的批次寫入與提交介面，可將多筆更新整併刷新。 <a href="#/tut-transactions">延伸閱讀： tut-transactions</a></dd>
  <dt id="term-persist-region"><code>persist_region</code> / <code>tx::sync_range</code> <span class="badge ok">指南</span></dt>
  <dd>區間級持久化原語，將指定位置或區域範圍內的髒頁精確寫入非揮發儲存媒體。 <a href="#/tut-transactions">延伸閱讀： tut-transactions</a></dd>
  <dt id="term-posix-error">POSIX 與 Win32 錯誤碼對應 <span class="badge ok">指南</span></dt>
  <dd><code>fast_io::error</code> 內部緊湊儲存原生 POSIX <code>errno</code> 或 Win32/NT 錯誤碼，不需 <code>std::system_error</code> 即可直接輸出診斷訊息。 <a href="#/quickstart">延伸閱讀： quickstart</a></dd>
  <dt id="term-cxx-stream-interop"><code>std::streambuf</code> 互通（<code>filebuf_file</code>） <span class="badge ok">指南</span></dt>
  <dd>六層檔案堆疊模型的最頂層，支援與傳統 C++ <code>&lt;iostream&gt;</code> 及 <code>std::filebuf</code> 互通而不需重新開檔。 <a href="#/legacy">延伸閱讀： legacy</a></dd>
  <dt id="term-subregion"><code>subregion</code> <span class="badge ok">指南</span></dt>
  <dd>於既有區域裝置上切出受限子區域視窗的成員函式，支援 <code>subregion(pos, len)</code>、<code>subregion(off, anchor, len)</code> 與 <code>subregion(off, len, anchor)</code>。 <a href="#/tut-positioned">延伸閱讀： tut-positioned</a></dd>
  <dt id="term-atomic-pwrite"><code>tx::atomic_pwrite_all_bytes</code> / <code>tx::atomic_rwrite_all_bytes</code> <span class="badge ok">指南</span></dt>
  <dd>交易式定位/區域位元組寫入輔助函式，接受 <code>Pos</code> 或 <code>(off, anchor)</code>（<code>rwrite</code> 遵循有限區域語意）以提供可靠的提交語意。 <a href="#/tut-transactions">延伸閱讀： tut-transactions</a></dd>
  <dt id="term-utf-streams">UTF-8 / 寬字元 / UTF-16 / UTF-32 函式族 <span class="badge ok">指南</span></dt>
  <dd>貫穿字串與串流介面的統一字元前綴規範：無前綴（<code>char</code>）、<code>w</code>（<code>wchar_t</code>）、<code>u8</code>（<code>char8_t</code>）、<code>u16</code>、<code>u32</code>。 <a href="#/tut-output">延伸閱讀： tut-output</a></dd>
  <dt id="term-win32-nt-file"><code>win32_file</code> 與 <code>nt_file</code> <span class="badge ok">指南</span></dt>
  <dd>Windows 平台底層檔案型別：<code>win32_file</code> 採用 Win32 HANDLE API，<code>nt_file</code> 則直接呼叫原生 NT 系統服務。 <a href="#/tut-files">延伸閱讀： tut-files</a></dd>
</dl>

<div class="callout note">
  <p class="callout-title">想了解底層原理？</p>
  <p>可繼續查閱 <a href="#/api-index">API 總索引</a> 與 <a href="#/header-map">標頭檔對照表</a>，或進一步閱讀開發者文件的 <a href="#/cdp-intro">概念驅動多型（CDP）</a> 與 <a href="#/architecture">架構總覽</a>。</p>
</div>
`
});
