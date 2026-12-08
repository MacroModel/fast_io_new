FIO.page('zh-TW', 'tut-positioned', {
  title: '隨機讀寫與基準位置',
  lead: '使用 io::pprint、io::pprintln、io::pscan、operations::pfill、pread_all_bytes 與 pwrite_all_bytes 在檔案的任意位移處進行隨機讀寫，全程絕不移動循序串流的目前讀寫游標。',
  badges: [
    { text: '日常指南', kind: 'ok' },
    { text: '互動動畫', kind: 'info' }
  ],
  html: String.raw`
<h2 id="why-positioned">1. 不移動循序串流游標的隨機存取 I/O</h2>
<p>一般循序操作（如 <code>io::print</code> 與 <code>io::scan</code>）會依賴並推進檔案控制碼目前的檔案位移指標。當你需要修補檔案標頭校驗碼、在檔尾追加標記，或從多個獨立位移同時剖析紀錄時，定位（P）操作會在每次呼叫時接收明確的位元組座標，並直接對應至作業系統的定位系統呼叫（例如 <code>pread</code> 與 <code>pwrite</code>）。</p>
<p>在 <code>fast_io::native_file</code> 上進行定位 I/O 有三項核心保證：</p>
<ul>
  <li><strong>循序游標維持不變</strong>：呼叫 <code>io::pprint</code>、<code>io::pscan</code> 或 <code>operations::pfill</code> 永遠不會改動下一次循序 <code>io::print</code> 的寫入位置——即使座標使用 <code>mnp::cur(n)</code> 亦然。</li>
  <li><strong>允許超越 EOF 延伸檔案</strong>：向一般檔案目前結尾或更後方寫入資料時，作業系統會自動延展檔案長度。</li>
  <li><strong>精確回傳結束位移量</strong>：所有定位讀寫與填充函式皆會回傳最後一個已傳輸位元組之後的絕對結束位置。</li>
</ul>

<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::intfpos_t fast_io::io::pprint(Dev &&dev, Pos pos, Args &&...args);
fast_io::intfpos_t fast_io::io::pprint(Dev &&dev, Off off, Anchor anchor, Args &&...args);

fast_io::intfpos_t fast_io::io::pprintln(Dev &&dev, Pos pos, Args &&...args);
fast_io::intfpos_t fast_io::io::pprintln(Dev &&dev, Off off, Anchor anchor, Args &&...args);

fast_io::intfpos_t fast_io::io::pscan(Dev &&dev, Pos pos, Targets &&...targets);
fast_io::intfpos_t fast_io::io::pscan(Dev &&dev, Off off, Anchor anchor, Targets &&...targets);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>dev</code></td><td>可定位檔案裝置</td><td>支援隨機定位的檔案或觀察器，如 <code>fast_io::native_file</code> 或 <code>posix_io_observer</code>。</td><td>絕不會更動裝置內部的循序檔案游標。</td></tr>
      <tr><td><code>pos</code></td><td>單參數座標物件</td><td>非負整數（<code>0</code>、<code>12</code>）、<code>fast_io::fpos(off, anchor)</code>、<code>mnp::beg(n)</code>、<code>mnp::cur(n)</code> 或 <code>mnp::end(n)</code>。</td><td>編譯期負整數常數會直接編譯失敗；執行期解析出負位移將拋出 <code>fast_io::error</code>。</td></tr>
      <tr><td><code>off, anchor</code></td><td>位移 + 基準錨點二元組</td><td>帶正負號整數位移 <code>off</code> 搭配 <code>fast_io::seek_beg</code>、<code>seek_cur</code>、<code>seek_end</code> 或執行期 <code>fast_io::seekdir</code>。</td><td>在執行讀寫前依目前檔案狀態解析為絕對位元組位移（例如 <code>-3, fast_io::seek_end</code> 指距檔尾 3 位元組處）。</td></tr>
      <tr><td><code>args...</code> / <code>targets...</code></td><td>輸出參數 / 掃描目標</td><td>傳給 <code>pprint</code>/<code>pprintln</code> 的可列印值，或傳給 <code>pscan</code> 的左值目標與 <code>mnp::*_get</code> 輔助器。</td><td><code>pprintln</code> 會在同一次寫出結尾附上 <code>'\n'</code>；<code>pscan</code> 僅依實際剖析消耗的位元組向前計算結束位移。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>回傳 <code>fast_io::intfpos_t</code> 型別的絕對結束位元組位置（<code>解析後起始位移 + 實際傳輸位元組數</code>），便於鏈式接續讀寫。</div>
  <div class="throws"><strong>例外：</strong>解析後目標位置小於 <code>0</code> 時拋出比對相等於 <code>fast_io::parse_code::invalid</code> 的 <code>fast_io::error</code>（訊息為 <code>"Invalid argument"</code>）；掃描失敗則拋出 <code>parse_code::end_of_file</code> / <code>invalid</code>。</div>
</div>
</div>

<h2 id="anchors">2. 定位座標與基準錨點規則</h2>
<p>全部定位函式（包含 <code>pprint</code>、<code>pprintln</code>、<code>pscan</code>、<code>pfill</code>、<code>pread_all_bytes</code>、<code>pwrite_all_bytes</code> 與定位傳輸家族）皆支援統一的單參數座標 <code>pos</code> 與雙參數 <code>(off, anchor)</code> 寫法：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>座標寫法</th><th>基準位置參考</th><th>對循序游標的影響</th><th>是否允許負位移？</th></tr></thead>
  <tbody>
    <tr><td><code>12</code>（純整數）</td><td>檔案開頭（<code>beg</code>）</td><td>不移動游標</td><td>編譯期負常數直接拒絕；執行期負數拋出 <code>Invalid argument</code>（等於 <code>parse_code::invalid</code>）。</td></tr>
    <tr><td><code>mnp::beg(n)</code></td><td>檔案開頭起第 <code>n</code> 位元組</td><td>不移動游標</td><td><code>n &ge; 0</code>；編譯期負常數遭拒，執行期負值拋出 <code>parse_code::invalid</code>。</td></tr>
    <tr><td><code>mnp::cur(n)</code></td><td>目前循序串流游標 <code>&plusmn; n</code></td><td><strong>讀取游標位置，但絕不移動它</strong></td><td>允許！只要 <code>目前游標 + n &ge; 0</code>，負的 <code>n</code> 可相對於目前串流位置往前回溯定位，同時保持循序游標不動。</td></tr>
    <tr><td><code>mnp::end(n)</code></td><td>目前檔案結尾 EOF <code>&plusmn; n</code></td><td>不移動游標</td><td>允許：<code>mnp::end(-4)</code> 從倒數第 4 位元組覆寫；<code>mnp::end(0)</code> 於 EOF 處附加；<code>mnp::end(+n)</code> 超越 EOF 寫出。</td></tr>
    <tr><td><code>fast_io::fpos(off, anchor)</code> / <code>mnp::fpos</code></td><td>任意指定基準（預設 <code>seek_beg</code>）</td><td>不移動游標</td><td>規則依選用的 <code>seek_beg</code>、<code>seek_cur</code>、<code>seek_end</code> 或執行期 <code>seekdir</code> 而定。</td></tr>
    <tr><td><code>(off, fast_io::seek_beg | seek_cur | seek_end)</code></td><td>顯式兩參數錨點形式</td><td>不移動游標</td><td>同樣檢查最終解析後的絕對檔案位移必須 <code>&ge; 0</code>。</td></tr>
  </tbody>
</table>
</div>

<div class="callout tip">
  <p class="callout-title">關鍵行為：<code>mnp::cur(n)</code> 絕不推進循序游標</p>
  <p>假設先呼叫循序寫入 <code>io::print(f, "0123456789")</code> 將循序游標推至位元組 <code>10</code>，接著呼叫 <code>io::pprint(f, mnp::cur(-4), "ABCD")</code>：函式會讀出 <code>10 - 4 = 6</code>，將 <code>"ABCD"</code> 寫入 <code>[6, 10)</code> 並回傳結束位移 <code>10</code>，而檔案的循序游標依然停在 <code>10</code>。緊接著再呼叫 <code>io::print(f, "Z")</code>，字元 <code>'Z'</code> 仍寫在位元組 <code>10</code>，最終檔案內容為 <code>012345ABCDZ</code>。</p>
</div>

<h2 id="raw-positioned">3. 原生位元組填充與定長二進位讀寫</h2>
<p>處理二進位資料結構、清空填充位元或依精確位元組長度讀取區塊時，可直接呼叫 <code>operations::pfill</code>、<code>operations::pread_all_bytes</code> 與 <code>operations::pwrite_all_bytes</code>：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::intfpos_t fast_io::operations::pfill(Dev &&dev, Pos pos, std::size_t count, std::byte fill_byte);
fast_io::intfpos_t fast_io::operations::pfill(Dev &&dev, Off off, Anchor anchor, std::size_t count, std::byte fill_byte);

fast_io::intfpos_t fast_io::operations::pread_all_bytes(Dev &&dev, Pos pos, std::byte *dest, std::size_t len);
fast_io::intfpos_t fast_io::operations::pwrite_all_bytes(Dev &&dev, Pos pos, std::byte const *src, std::size_t len);
// 上述函式同樣支援 (dev, off, anchor, ptr, len) 多載
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>dev</code></td><td>可定位裝置</td><td>支援定位存取的控制碼，例如 <code>fast_io::native_file</code>。</td><td>單參數 <code>Pos</code> 與雙參數 <code>(off, anchor)</code> 皆可使用。</td></tr>
      <tr><td><code>pos</code> / <code>off, anchor</code></td><td>位元組位置座標</td><td>同樣遵循 <code>beg</code>、<code>cur</code>、<code>end</code>、非負整數與 <code>fpos</code> 的錨點規則。</td><td>於發出系統呼叫前即完成合法性驗證。</td></tr>
      <tr><td><code>count</code> / <code>len</code></td><td><code>std::size_t</code></td><td>需要重複填充、讀取或寫入的精確位元組數。</td><td>在 <code>pread_all_bytes</code> 中，若從該位移至 EOF 不足 <code>len</code> 位元組將拋出 <code>fast_io::error</code>。</td></tr>
      <tr><td><code>fill_byte</code></td><td><code>std::byte</code></td><td>重複寫入 <code>count</code> 次的位元組樣式（例如 <code>std::byte{'!'}</code> 或 <code>std::byte{0}</code>）。</td><td>適合初始化定長紀錄欄位或補零對齊空洞。</td></tr>
      <tr><td><code>dest</code> / <code>src</code></td><td>位元組或字元指標</td><td>接收讀取資料的目標緩衝區或寫出來源緩衝區（相容 <code>char*</code> 與 <code>std::byte*</code>）。</td><td>確保完整讀寫 <code>len</code> 位元組後才回傳。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong><code>fast_io::intfpos_t</code> 型別的絕對結束位元組位移（<code>起始位移 + 實際位元組數</code>）。</div>
  <div class="throws"><strong>例外：</strong>位置解析為負數、<code>pread_all_bytes</code> 提早遇到 EOF 或底層寫入失敗時拋出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="visual-anim">4. 錨點定位互動動畫</h2>
<p>觀察 <code>io::pprint</code> 如何在 16 位元組緩衝區中解析 <code>mnp::end(-4)</code> 並覆寫結尾，也可以切換 <code>beg</code>、<code>cur</code> 與 <code>end</code> 基準測試：</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"pprint","value":"TAIL","offset":-4,"anchor":"end","bufSize":16}'></div>

<h2 id="compiled-example">5. 完整可執行範例</h2>
<p>以下程式已透過 <code>g++ -std=c++26 -O2 -I include -pthread</code> 編譯並實際執行驗證：</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_positioned_demo.cc">
#include <cstddef>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace ops = fast_io::operations;

static std::string read_all_temp(fast_io::native_file &f)
{
	auto const sz = fast_io::file_size(f);
	std::string out(sz, '\0');
	ops::pread_all_bytes(f, 0, out.data(), out.size());
	return out;
}

int main()
{
	fast_io::native_file f(fast_io::io_temp);

	// 1. Sequential write places stream cursor at 10
	io::print(f, "0123456789");

	// 2. mnp::cur(-4) reads current stream cursor (10 - 4 = 6) WITHOUT moving it
	auto end1 = io::pprint(f, mnp::cur(-4), "ABCD");
	io::print(f, "Z"); // Still appends at cursor 10 -> "012345ABCDZ"
	io::println("after mnp::cur(-4) + print(\"Z\"): end1=", end1,
		" cursor=", ops::io_stream_seek_bytes(f, 0, fast_io::seekdir::cur),
		" content=", read_all_temp(f));

	// 3. All anchor coordinate forms on pprint / pprintln
	auto e_end_seek = io::pprint(f, -3, fast_io::seek_end, "XYZ"); // 11 - 3 = 8 -> [8, 11)
	auto e_end_zero = io::pprint(f, mnp::end(0), "+tail");          // 11 -> [11, 16)
	auto e_fpos     = io::pprint(f, fast_io::fpos(2), "ab");        // beg(2) -> [2, 4)
	auto e_beg_seek = io::pprint(f, 0, fast_io::seek_beg, "HI");    // [0, 2)
	io::println("offsets: end(-3)=", e_end_seek, " end(0)=", e_end_zero,
		" fpos(2)=", e_fpos, " beg(0)=", e_beg_seek);
	io::println("file_now=", read_all_temp(f));

	// 4. Positioned raw fill, write, and read
	ops::pfill(f, mnp::end(0), 3u, std::byte{'!'});
	char const patch[] = "OK";
	ops::pwrite_all_bytes(f, 6, fast_io::seek_beg, patch, 2u);
	io::println("after pfill+pwrite: ", read_all_temp(f));

	// 5. Positioned scanning with pscan across anchors
	fast_io::native_file sf(fast_io::io_temp);
	io::pprintln(sf, mnp::beg(0), "12 34 56");
	int a{}, b{}, c{};
	auto n1 = io::pscan(sf, mnp::beg(0), a);
	auto n2 = io::pscan(sf, 3, fast_io::seek_beg, b);
	auto n3 = io::pscan(sf, mnp::end(-3), c);
	io::println("pscan: a=", a, " (next=", n1, "), b=", b, " (next=", n2, "), c=", c, " (next=", n3, ")");

	// 6. Runtime negative offset throws parse_code::invalid ("Invalid argument")
	try
	{
		int runtime_neg = -1;
		(void)io::pprint(f, runtime_neg, "bad");
	}
	catch (fast_io::error const &e)
	{
		io::println("runtime_neg: err=", e, " is_invalid=", (e == fast_io::parse_code::invalid));
	}
}
</script>
<script type="text/x-code" data-lang="text" data-title="實際輸出（標準輸出）">
after mnp::cur(-4) + print("Z"): end1=10 cursor=11 content=012345ABCDZ
offsets: end(-3)=11 end(0)=16 fpos(2)=4 beg(0)=2
file_now=HIab45ABXYZ+tail
after pfill+pwrite: HIab45OKXYZ+tail!!!
pscan: a=12 (next=2), b=34 (next=5), c=56 (next=8)
runtime_neg: err=Invalid argument is_invalid=1
</script>

<div class="callout note">
  <p class="callout-title">想了解底層原理？</p>
  <p>下一篇日常指南推薦：<a href="#/tut-memory">記憶體緩衝區與區域檢視</a>，學習定容記憶體切片與定長檔案視窗。想深入了解內部正規化路徑、<code>pread</code>/<code>pwrite</code> 系統呼叫對應與 <code>pscan</code> 的 4 KiB 滑窗架構，請參閱 <a href="#/positioned">P · 定位語義與錨點約束</a>。</p>
</div>
`
});
