FIO.page('zh-TW', 'tut-input', {
  title: '使用 io::scan 讀取輸入',
  lead: '透過 io::scan 從檔案、記憶體檢視或標準輸入剖析整數、浮點數、單字、整行、全部內容與各種進位數值，並比較 fast_io::error 例外處理與非拋出式 io::parse_by_scan。',
  badges: [
    { text: '日常指南', kind: 'ok' },
    { text: '型別安全剖析', kind: 'info' }
  ],
  html: String.raw`
<h2 id="stream-scan">1. 用 <code>io::scan</code> 讀取分隔欄位</h2>
<p><code>fast_io::io::scan</code> 可從顯式傳入的輸入串流（如 <code>ibuf_file</code>、<code>ibuffer_view</code>、<code>fast_io::in()</code> 或 <code>fast_io::c_stdin()</code>）依序剖析欄位；若省略輸入串流則預設讀取標準輸入。每個目標前的前導空白都會自動跳過，普通 <code>std::string</code> 遇到下一個空白字元即停止。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
void fast_io::io::scan(Targets &&...targets);
void fast_io::io::scan(InStream &&in, Targets &&...targets);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>in</code></td><td>輸入串流 / 檔案</td><td>可選的首個引數：<code>ibuf_file</code>、<code>ibuffer_view</code>、<code>native_file</code>、<code>fast_io::in()</code> 或 <code>fast_io::c_stdin()</code>。</td><td><code>fast_io::in()</code> 直連原生標準輸入；省略時預設使用 <code>c_stdin()</code>。</td></tr>
      <tr><td><code>targets...</code></td><td>可變變數或掃描輔助器</td><td>接收結果的左值變數（<code>int</code>、<code>double</code>、<code>std::string</code>）或輔助器（<code>mnp::line_get(s)</code>、<code>mnp::whole_get(s)</code>、<code>mnp::hex_get(x)</code>）。</td><td>依由左至右順序剖析；若後方欄位失敗，前方已讀出的欄位仍保有結果。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>同步回傳 <code>void</code>。與 <code>scanf</code> 不同，任何剖析失敗都不會被默默忽略。</div>
  <div class="throws"><strong>例外：</strong>遇到檔案尾（<code>parse_code::end_of_file</code>）、格式錯誤（<code>invalid</code>）或數值溢位（<code>overflow</code>）時拋出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="lines-and-whole">2. 讀取整行與全部內容（<code>mnp::line_get</code>、<code>mnp::whole_get</code>）</h2>
<p>因為一般 <code>std::string</code> 會在空白或定位字元處停止，請在 <code>&lt;fast_io.h&gt;</code> 前含入 <code>&lt;string&gt;</code>，並用 <code>mnp::line_get(str)</code> 讀取一整行，或用 <code>mnp::whole_get(str)</code> 一次讀入直到檔案結尾的所有字元：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto fast_io::mnp::line_get(std::basic_string<Char, Traits, Alloc> &line_str) noexcept;
auto fast_io::mnp::whole_get(std::basic_string<Char, Traits, Alloc> &whole_str) noexcept;
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>型別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>line_str</code></td><td><code>std::basic_string&lt;...&gt;&amp;</code></td><td>接收直到下一個 <code>'\n'</code> 為止全部字元的字串參考（保留空格與 Tab）。</td><td>會消耗 <code>'\n'</code> 但不存入字串；若緊接在整數後呼叫且行尾留有 <code>'\n'</code>，需先讀掉該空白行。</td></tr>
      <tr><td><code>whole_str</code></td><td><code>std::basic_string&lt;...&gt;&amp;</code></td><td>接收從目前位置直到輸入結束的所有剩餘位元組/字元。</td><td>完整保留所有空白字元與換行符號。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>綁定至目標字串參考的輕量代理物件，直接傳入 <code>io::scan</code> 或 <code>io::pscan</code>。</div>
  <div class="throws"><strong>例外：</strong>建構輔助器本身為 <code>noexcept</code>；讀取過程若發生 I/O 失敗或起始即為 EOF 則拋出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="base-scanners">3. 十六進位、二進位、八進位與任意進位掃描器</h2>
<p>要讀取非十進位整數或控制前導零與前綴規則時，可用 <code>mnp::*_get</code> 輔助器包裝可變整數參考：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <bool noskipws = false, bool skipzero = false, bool prefix = false,
          bool allow_leading_plus = false, typename Scalar>
auto fast_io::mnp::hex_get(Scalar &t) noexcept;

template <bool noskipws = false, bool skipzero = false,
          bool allow_leading_plus = false, typename Scalar>
auto fast_io::mnp::hex0x_get(Scalar &t) noexcept;

// 同系列輔助器：dec_get, bin_get, bin0b_get, oct_get, oct0_get, oct0o_get,
// base_get<bs, noskipws, skipzero, prefix, oct_c2y, allow_leading_plus>(t),
// hexfloat_get(f), hexfloat0x_get(f)
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別 / 型別</th><th>含義與有效值</th><th>預設行為與說明</th></tr></thead>
    <tbody>
      <tr><td><code>bs</code></td><td><code>std::size_t</code></td><td><code>mnp::base_get&lt;bs&gt;</code> 的編譯期進位基數，範圍 <code>[2, 36]</code>。</td><td>接受 <code>0-9</code> 與不分大小寫的 <code>a-z</code> / <code>A-Z</code>。</td></tr>
      <tr><td><code>noskipws</code></td><td><code>bool</code></td><td>設為 <code>true</code> 時停用自動跳過數字前導空白的行為。</td><td>預設為 <code>false</code>（自動跳過空白、Tab 與換行）。</td></tr>
      <tr><td><code>skipzero</code></td><td><code>bool</code></td><td>是否允許並丟棄多餘的前導零（例如 <code>00042</code>）。</td><td>預設為 <code>false</code>。</td></tr>
      <tr><td><code>prefix</code></td><td><code>bool</code></td><td>是否強制要求進位前綴，例如 <code>0x</code>（十六進位）、<code>0b</code>（二進位）、<code>0</code>/<code>0o</code>（八進位）。</td><td><code>hex0x_get</code>、<code>bin0b_get</code>、<code>oct0_get</code>、<code>oct0o_get</code> 固定要求前綴。</td></tr>
      <tr><td><code>oct_c2y</code></td><td><code>bool</code></td><td>選用現代 <code>0o</code> 八進位前綴取代傳統前導 <code>0</code>。</td><td>搭配 <code>oct_get</code> / <code>base_get&lt;8&gt;</code>；在 <code>oct0o_get</code> 中恆為 <code>true</code>。</td></tr>
      <tr><td><code>allow_leading_plus</code></td><td><code>bool</code></td><td>是否接受顯式前導正號 <code>'+'</code>。</td><td>預設為 <code>false</code>。</td></tr>
      <tr><td><code>t</code></td><td><code>Scalar&amp;</code></td><td>接收剖析結果的可變整數參考（<code>hexfloat*_get</code> 則為浮點數參考）。</td><td>直接將解碼後的數值存回該變數。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>可直接傳入 <code>io::scan</code>、<code>io::pscan</code> 或 <code>io::parse_by_scan</code> 的輕量掃描代理。</div>
  <div class="throws"><strong>例外：</strong>建構代理為 <code>noexcept</code>；遇非法語法或溢位時由 <code>io::scan</code> 拋出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="exceptions-vs-parse">4. 例外處理 vs. 非拋出式 <code>io::parse_by_scan</code></h2>
<p>讀取檔案與標準輸入時常直接使用會拋例外的 <code>io::scan</code>；而剖析記憶體裡的一段使用者輸入（如命令列旗標或網路標頭）且想以狀態碼分支處理失敗時，請使用 <code>io::parse_by_scan</code>：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <typename Char, typename T>
fast_io::parse_result<Char const *>
fast_io::io::parse_by_scan(Char const *first, Char const *last, T &&target);

// 結構化繫結用法：
// auto [it, code] = fast_io::io::parse_by_scan(first, last, target);
// code 取值：parse_code::ok, parse_code::end_of_file, parse_code::invalid, parse_code::overflow
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>型別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>first, last</code></td><td><code>Char const*</code></td><td>涵蓋記憶體中完整輸入文字的半開指標區間 <code>[first, last)</code>。</td><td><code>Char</code> 由指標型別自動推導（<code>char</code>、<code>char8_t</code>、<code>wchar_t</code> 等）。</td></tr>
      <tr><td><code>target</code></td><td>可變變數或掃描輔助器</td><td>要剖析的目標變數（如 <code>int</code>、<code>std::uint64_t</code>）或輔助器（<code>mnp::hex0x_get(v)</code>）。</td><td>遇 EOF、語法錯誤或溢位時絕不拋出例外。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong><code>fast_io::parse_result&lt;Char const *&gt;</code>，內含緊鄰已消耗字元之後的指標 <code>it</code> 與狀態碼 <code>code</code>（<code>fast_io::parse_code</code>），並標註為 <code>[[nodiscard]]</code>。</div>
  <div class="throws"><strong>例外：</strong>剖析錯誤不拋例外，統一透過 <code>code</code> 回報 <code>end_of_file</code>、<code>invalid</code> 或 <code>overflow</code>。</div>
</div>
</div>

<div class="callout tip">
  <p class="callout-title">如何分辨捕捉到的 io::scan 例外原因</p>
  <p>當 <code>io::scan</code> 因檔案結尾或語法不符拋出 <code>fast_io::error e</code> 時，請直接將 <code>e</code> 與 <code>fast_io::parse_code::end_of_file</code>、<code>fast_io::parse_code::invalid</code> 或 <code>fast_io::parse_code::overflow</code> 比較判斷，而不要依賴印出的訊息文字。</p>
</div>

<h2 id="positioned-scan">5. 依固定位元組偏移讀取（<code>io::pscan</code> 與 <code>io::rscan</code>）</h2>
<p>與 <code>pprint</code> 和 <code>rprint</code> 相對應，<code>io::pscan</code> 可在不更動循序串流游標的情況下從檔案指定偏移讀取欄位，而 <code>io::rscan</code> 則從定長記憶體區域讀取：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::intfpos_t io::pscan(Dev &&dev, Pos pos, Targets &&...targets);
fast_io::intfpos_t io::pscan(Dev &&dev, Off off, Anchor anchor, Targets &&...targets);

std::size_t        io::rscan(Reg &&reg, RegPos pos, Targets &&...targets);
std::size_t        io::rscan(Reg &&reg, Off off, RegAnchor anchor, Targets &&...targets);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>dev</code> / <code>reg</code></td><td>可定位檔案 / 記憶體區域</td><td><code>pscan</code> 接收可隨機定位裝置（如 <code>native_file</code>），<code>rscan</code> 接收有界區域檢視（如 <code>iregion_view</code>）。</td><td>兩者都不會移動底層串流游標。</td></tr>
      <tr><td><code>pos</code> / <code>off, anchor</code></td><td>位元組定位座標</td><td>非負整數、<code>fast_io::fpos(off, anchor)</code>、<code>mnp::beg(n)</code>、<code>mnp::cur(n)</code> 或 <code>mnp::end(n)</code>（或 <code>off, seek_beg/seek_cur/seek_end</code>）。</td><td><code>rscan</code> 只接受 <code>beg</code> 或 <code>end</code>（拒絕 <code>cur</code> 與正偏移 <code>end(+n)</code>）。</td></tr>
      <tr><td><code>targets...</code></td><td>掃描目標</td><td>從剖析出的偏移起始依序讀入的變數或 <code>mnp::*_get</code> 輔助器。</td><td>讀取至最後一個符合字元後立即停止。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>緊鄰最後一個已消耗字元之後的精確絕對位元組偏移量。</div>
  <div class="throws"><strong>例外：</strong>偏移無效、遇 EOF、語法錯誤或數值溢位時拋出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="compiled-example">6. 已編譯驗證的完整輸入程式</h2>
<p>以下程式碼已透過 <code>g++ -std=c++26 -O2 -Wall -Wextra -I include -pthread</code> 編譯並執行驗證：</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_input_demo.cc">
#include <array>
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

int main()
{
	// 1. 讀取十進位、十六進位、二進位與整行文字
	std::string_view src{"42 ff 0x2A 1011\nsecond line with spaces\n"};
	fast_io::ibuffer_view in_stream{src};

	int dec_val{};
	unsigned hex_val{};
	unsigned hex0x_val{};
	std::uint_least32_t bin_val{};
	std::string line;

	io::scan(in_stream, dec_val, mnp::hex_get(hex_val), mnp::hex0x_get(hex0x_val), mnp::bin_get(bin_val));
	io::scan(in_stream, mnp::line_get(line)); // 消耗 1011 後的換行符號
	if (line.empty())
	{
		io::scan(in_stream, mnp::line_get(line));
	}
	io::println("tokens=", dec_val, ",", hex_val, ",", hex0x_val, ",", bin_val);
	io::println("line=[", line, "]");

	// 2. 捕捉檔案結尾時的 fast_io::error
	try
	{
		int extra{};
		io::scan(in_stream, extra);
	}
	catch (fast_io::error e)
	{
		io::println("caught_eof=", (e == fast_io::parse_code::end_of_file), " msg=", e);
	}

	// 3. 使用 mnp::whole_get 讀取剩餘全部文字
	std::string_view blob_src{"line A\nline B"};
	fast_io::ibuffer_view blob_in{blob_src};
	std::string all_text;
	io::scan(blob_in, mnp::whole_get(all_text));
	io::println("whole_size=", all_text.size());

	// 4. 非拋出式 io::parse_by_scan
	constexpr char const raw[]{"  12345 tail"};
	std::uint_least64_t parsed{};
	auto [it, code] = io::parse_by_scan(raw, raw + sizeof(raw) - 1, parsed);
	io::println("parse_by_scan: val=", parsed, " code=", code, " rest=[", std::string_view{it, raw + sizeof(raw) - 1}, "]");

	// 5. 隨機定位 pscan 與區域 rscan
	fast_io::native_file nf{fast_io::io_temp};
	io::print(nf, "12 34 56");
	int a{}, b{};
	auto p1 = io::pscan(nf, mnp::beg(0), a);
	auto p2 = io::pscan(nf, 3, fast_io::seek_beg, b);
	std::array<char, 12> rbuf{"   77 88 99"};
	fast_io::iregion_view ireg{rbuf.data(), 11};
	int r1{}, r2{};
	auto r_end = io::rscan(ireg, -8, fast_io::seek_end, r1, r2);
	io::println("pscan: a=", a, " p1=", p1, " b=", b, " p2=", p2, " | rscan: ", r1, ",", r2, " end=", r_end);
}
</script>
<script type="text/x-code" data-lang="text" data-title="實際輸出">
tokens=42,255,42,11
line=[second line with spaces]
caught_eof=1 msg=Invalid argument
whole_size=13
parse_by_scan: val=12345 code=ok rest=[ tail]
pscan: a=12 p1=2 b=34 p2=5 | rscan: 77,88 end=8
</script>

<div class="callout note">
  <p class="callout-title">想了解底層原理？</p>
  <p>接下來請繼續閱讀 <a href="#/tut-format">格式修飾器 (mnp::*)</a> 與 <a href="#/tut-strings">字串串接與文字轉換</a>。若想深入了解跨緩衝區的可恢復狀態機與 SWAR 數字掃描器，請參閱 <a href="#/scan">Scan 狀態機與字元類別</a>。</p>
</div>
`
});
