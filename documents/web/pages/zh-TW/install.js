FIO.page('zh-TW', 'install', {
  title: '安裝、編譯器與 CMake',
  lead: '無需預先編譯靜態庫或動態庫：確認 C++20+ 編譯器版本，透過 -I include 或 CMake 引入 fast_io，依需求選擇宿主或獨立（freestanding）標頭檔並驗證工具鏈。',
  badges: [
    { text: '純標頭檔', kind: 'ok' },
    { text: 'C++20+', kind: 'info' },
    { text: 'CMake >= 3.15', kind: 'info' }
  ],
  html: String.raw`
<h2 id="requirements">1. 支援的編譯器與最低標準</h2>
<p><code>fast_io</code> 是純標頭檔 C++20 I/O 函式庫，不需要事先建置或連結任何 <code>.a</code>、<code>.so</code> 或 <code>.lib</code> 二進位檔案。只要將儲存庫中的 <code>include/</code> 目錄加入標頭檔搜尋路徑，並啟用 C++20 或更新標準即可編譯。</p>
<div class="table-wrap">
  <table>
    <thead><tr><th>工具 / 平台</th><th>最低需求</th><th>建議編譯選項與說明</th></tr></thead>
    <tbody>
      <tr><td>GCC</td><td>GCC 15 及以上</td><td>使用 <code>-std=c++20</code> / <code>-std=c++23</code> / <code>-std=c++26</code>；使用多執行緒或平行執行緒池時加上 <code>-pthread</code></td></tr>
      <tr><td>Clang</td><td>Clang 21 及以上</td><td>同時支援 libstdc++ 與 libc++；於 POSIX 下使用執行緒與平行功能需加上 <code>-pthread</code></td></tr>
      <tr><td>MSVC</td><td>支援 C++20 的 Visual Studio</td><td>建議使用 <code>/std:c++20</code>（或 <code>/std:c++latest</code>）、<code>/EHsc</code> 與 <code>/utf-8</code></td></tr>
      <tr><td>CMake</td><td>CMake 3.15 及以上</td><td>透過 <code>INTERFACE</code> 目標匯入含入路徑，或執行 <code>cmake --install</code> 安裝標頭檔</td></tr>
      <tr><td>執行環境</td><td>Linux、Windows、macOS、BSD、WASI、裸機</td><td>可依標頭檔分層於完整宿主環境與無作業系統獨立環境（Freestanding）間切換</td></tr>
    </tbody>
  </table>
</div>

<h2 id="direct-compile">2. 直接透過 <code>-I include</code> 編譯</h2>
<p>若已將 <code>fast_io</code> 原始碼放在本地目錄中，可直接把 <code>include/</code> 路徑傳給編譯器。於 Linux/POSIX 使用執行緒池或平行 I/O 時請務必加上 <code>-pthread</code>。</p>
<div class="tabs">
  <div class="tab" data-label="GCC / Clang (Linux &amp; macOS)">
<script type="text/x-code" data-lang="sh" data-title="使用 g++ 或 clang++ 直接編譯">
# 啟用 C++26、常用警告與執行緒支援
g++ -std=c++26 -O2 -Wall -Wextra -I /path/to/fast_io/include -pthread main.cc -o app

# 或使用 Clang 21+
clang++ -std=c++26 -O2 -Wall -Wextra -I /path/to/fast_io/include -pthread main.cc -o app
</script>
  </div>
  <div class="tab" data-label="MSVC (Windows)">
<script type="text/x-code" data-lang="sh" data-title="使用 cl.exe 直接編譯">
cl /std:c++20 /O2 /EHsc /utf-8 /I C:\path\to\fast_io\include main.cc /Fe:app.exe
</script>
  </div>
</div>

<h2 id="cmake-setup">3. 於 CMake 專案中整合（<code>&ge; 3.15</code>）</h2>
<p>儲存庫根目錄的 <code>CMakeLists.txt</code> 設定了 C++20 標準並用來安裝 <code>include/</code> 下的標頭檔。在你自己的專案中，可建立一個 <code>INTERFACE</code> 目標將 <code>include/</code> 暴露給應用程式，並在需要執行緒或 <code>fast_io::parallel</code> 時連結 <code>Threads::Threads</code>。</p>
<script type="text/x-code" data-lang="cmake" data-title="CMakeLists.txt 整合範例">
cmake_minimum_required(VERSION 3.15)
project(my_fast_io_app LANGUAGES CXX)

find_package(Threads REQUIRED)

add_library(fast_io INTERFACE)
target_include_directories(fast_io INTERFACE third_party/fast_io/include)
target_compile_features(fast_io INTERFACE cxx_std_20)

add_executable(my_app main.cc)
target_link_libraries(my_app PRIVATE fast_io Threads::Threads)
</script>
<p>若希望將標頭檔安裝至系統目錄或指定前綴路徑，可執行 CMake 的 install 步驟：</p>
<script type="text/x-code" data-lang="sh" data-title="使用 CMake 安裝標頭檔">
cmake -B build -S /path/to/fast_io -DCMAKE_INSTALL_PREFIX=/usr/local
cmake --install build
</script>

<h2 id="headers-freestanding">4. 宿主模式與獨立模式（Freestanding）及建置巨集開關</h2>
<p><code>fast_io</code> 依相依層級劃分入口標頭檔：一般桌面與伺服器程式直接含入 <code>&lt;fast_io.h&gt;</code> 即可使用，而核心或裸機程式可只含入底層標頭檔，徹底排除作業系統呼叫與動態記憶體配置：</p>
<div class="table-wrap">
  <table>
    <thead><tr><th>標頭檔</th><th>適用環境</th><th>提供功能</th></tr></thead>
    <tbody>
      <tr><td><code>&lt;fast_io.h&gt;</code></td><td>宿主環境（預設首選）</td><td>主控台讀寫（<code>io::print</code>、<code>io::println</code>、<code>io::scan</code>、<code>io::perr</code>）、作業系統檔案、記憶體檢視、執行緒，以及（先含入 <code>&lt;string&gt;</code> 後的）<code>concat_std</code>。</td></tr>
      <tr><td><code>&lt;fast_io_device.h&gt;</code></td><td>宿主環境</td><td>帶緩衝與加鎖的檔案裝置型別：<code>obuf_file</code>、<code>ibuf_file</code>、<code>iobuf_file</code>、<code>dir_file</code>、管道與網路通訊端包裝器。</td></tr>
      <tr><td><code>&lt;fast_io_format/format.h&gt;</code></td><td>宿主或獨立環境</td><td>可選編譯期格式字串前端（<code>fast_io::fmt::print&lt;"{}"&gt;</code>、<code>fmt::printf</code>、<code>fmt::concat_std</code>）。</td></tr>
      <tr><td><code>&lt;fast_io_freestanding.h&gt;</code></td><td>支援配置器與例外的獨立環境</td><td>緩衝串流、浮點數輸出、編碼過濾器與協程工具，但不包含宿主檔案系統呼叫。</td></tr>
      <tr><td><code>&lt;fast_io_core.h&gt;</code></td><td>嚴格獨立（Freestanding）</td><td>整數/文字格式化、<code>io::parse_by_scan</code> 與記憶體區域檢視（<code>oregion_view</code>、<code>io::rprint</code>），零堆積配置、零例外相依。</td></tr>
    </tbody>
  </table>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp" data-title="常用前處理開關與驗證函式">
// 在 #include <fast_io.h> 之前定義開關巨集（或由命令列 -D 傳入）：
#define FAST_IO_DISABLE_DEBUG_PRINT      // 編譯期關閉 io::debug_print* 輸出
// #define FAST_IO_DISABLE_FLOATING_POINT // 關閉浮點數格式化與剖析以精簡極小目標

#include <string>
#include <fast_io.h>

// 下方驗證程式用到的函式簽章：
void        fast_io::io::println(Args &&...args);
std::string fast_io::concat_std(Args &&...args);
std::size_t fast_io::io::rprint(Reg &&reg, Pos pos, Args &&...args);
std::size_t fast_io::io::rprint(Reg &&reg, Off off, SeekDir sdir, Args &&...args);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>巨集 / 參數</th><th>類別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>FAST_IO_DISABLE_DEBUG_PRINT</code></td><td>前處理巨集</td><td>在含入 <code>&lt;fast_io.h&gt;</code> 前定義時，停用 <code>io::debug_print</code>、<code>debug_println</code>、<code>debug_perr</code>、<code>debug_perrln</code>。</td><td>適合發行建置，確保除錯列印完全不留在二進位檔案中。</td></tr>
      <tr><td><code>FAST_IO_DISABLE_FLOATING_POINT</code></td><td>前處理巨集</td><td>排除浮點數格式化與剖析實作，適合僅使用整數的極簡獨立環境。</td><td>預設未定義（啟用完整 IEEE-754 來回精度輸出）。</td></tr>
      <tr><td><code>FAST_IO_ENABLE_HOSTED_FEATURES</code></td><td>前處理巨集</td><td>即使標準函式庫巨集標記為 freestanding，仍強制啟用宿主環境功能。</td><td>僅用於特殊交叉編譯工具鏈。</td></tr>
      <tr><td><code>args...</code></td><td>可輸出參數</td><td>傳給 <code>println</code> / <code>concat_std</code> / <code>rprint</code> 的數值、字串、檢視或 <code>mnp::*</code> 格式修飾器。</td><td>由左至右依序輸出；<code>println</code> 會在結尾補上換行符號。</td></tr>
      <tr><td><code>reg, pos / off, sdir</code></td><td>區域檢視與座標</td><td>目標記憶體區域（如 <code>fast_io::oregion_view</code>）與區域座標（非負偏移、<code>mnp::beg</code>/<code>mnp::end</code> 或 <code>(off, seek_beg/seek_end)</code>；區域不支援 <code>cur</code>）。</td><td>僅需 <code>&lt;fast_io_core.h&gt;</code> 即可在裸機使用；回傳寫入後的絕對結束偏移量。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>建置結果：</strong>獨立目標可使用 <code>-ffreestanding -fno-exceptions -fno-rtti</code> 順利編譯；宿主程式正常連結 C++ 執行時期與（視需求）<code>-pthread</code>。</div>
  <div class="throws"><strong>編譯期錯誤：</strong>若編譯器未開啟 C++20 或更新標準，含入標頭檔會立即產生明確錯誤訊息。</div>
</div>
</div>

<div class="callout tip">
  <p class="callout-title">請將 &lt;string&gt; 放在 &lt;fast_io.h&gt; 前面</p>
  <p><code>fast_io</code> 會偵測你是否已主動含入 <code>&lt;string&gt;</code> 或 <code>&lt;string_view&gt;</code>，避免不需要標準字串的程式承擔額外編譯負擔。在 <code>#include &lt;fast_io.h&gt;</code> 之前寫上 <code>#include &lt;string&gt;</code>，即可自動啟用 <code>std::string</code> 的輸出、掃描與 <code>concat_std</code>。</p>
</div>

<h2 id="verify-toolchain">5. 驗證本機工具鏈</h2>
<p>將下方任一程式儲存並編譯，即可立刻確認環境是否設定完成。兩段程式均已透過 GCC 15.2 實測通過：</p>

<script type="text/x-code" data-lang="cpp" data-title="verify_hosted.cc（宿主環境 C++26 驗證）">
#include <string>
#include <string_view>
#include <fast_io.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

int main()
{
	std::string label{"fast_io"};
	auto msg = fast_io::concat_std("Toolchain OK: ", label, " C++", 20, "+ hex=", mnp::hex0xupper(2026));
	io::println(msg);
}
</script>
<script type="text/x-code" data-lang="text" data-title="實際輸出（g++ -std=c++26 -O2 -I include -pthread）">
Toolchain OK: fast_io C++20+ hex=0X7EA
</script>

<script type="text/x-code" data-lang="cpp" data-title="verify_freestanding.cc（無例外、無 RTTI、無堆積配置）">
#include <fast_io_core.h>
#include <array>

int main()
{
	std::array<char, 32> buf{};
	fast_io::oregion_view reg{buf.data(), buf.size()};
	auto end = fast_io::io::rprint(reg, 0u, "fs=", fast_io::mnp::hex0x(42u));
	return end == 7u ? 0 : 1;
}
</script>
<script type="text/x-code" data-lang="sh" data-title="實際獨立模式編譯檢查">
g++ -std=c++20 -O2 -ffreestanding -fno-exceptions -fno-rtti -Wall -Wextra -I include -c verify_freestanding.cc -o verify_freestanding.o
# 結束代碼：0
</script>

<div class="callout note">
  <p class="callout-title">想了解底層原理？</p>
  <p>想深入了解五層標頭檔如何在不增加執行期成本的前提下分層組織，請參閱 <a href="#/architecture">五層標頭檔與模組架構</a> 與 <a href="#/header-map">標頭檔速查地圖</a>。準備好撰寫第一個讀寫程式了嗎？請繼續閱讀 <a href="#/quickstart">快速上手：第一個程式</a>。</p>
</div>
`
});
