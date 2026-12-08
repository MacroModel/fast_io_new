FIO.page('zh-TW', 'tut-memory', {
  title: '記憶體緩衝區與區域檢視',
  lead: '使用 ibuffer_view 與 obuffer_view 在呼叫者自有記憶體中零配置格式化與剖析，使用 iregion_view、oregion_view、ioregion_view、subregion、io::rprint、io::rscan、operations::rfill 切片定容視窗，以及開啟定長檔案區域。',
  badges: [
    { text: '日常指南', kind: 'ok' },
    { text: '零配置記憶體與區域', kind: 'info' }
  ],
  html: String.raw`
<h2 id="stream-views">1. 直接在記憶體中串流讀寫：<code>obuffer_view</code> 與 <code>ibuffer_view</code></h2>
<p>當你已經擁有一塊記憶體緩衝區並希望零堆積配置讀寫時，可將其包裝為記憶體中的循序串流。<code>fast_io::obuffer_view</code> 會順著固定範圍向前寫入直到容量耗盡，<code>fast_io::ibuffer_view</code> 則順著既有位元組序列（如 <code>std::string_view</code> 或陣列區間）依序剖析。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::obuffer_view obv(char *first, char *last);
fast_io::ibuffer_view ibv(char const *first, char const *last);
fast_io::ibuffer_view ibv_range(ContiguousRange const &r); // 例如 std::string_view

// obuffer_view 常用唯讀觀察成員：obv.data(), obv.size(), obv.capacity(), obv.cbegin(), obv.cend(), obv.clear()
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>first, last</code></td><td>指標區間</td><td>呼叫者持有記憶體上的半開區間 <code>[first, last)</code>。</td><td>注意 <code>ibuffer_view</code> 接受 <code>(first, last)</code> 或連續範圍物件，不接受 <code>(ptr, len)</code> 建構。</td></tr>
      <tr><td><code>r</code></td><td>連續檢視 / 切片</td><td>非固定 C 陣列的連續範圍，例如 <code>std::string_view</code>。</td><td>零拷貝引用原記憶體區塊，不轉移所有權。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>建構可直接傳給 <code>io::print</code>、<code>io::scan</code> 與 <code>io::transmit</code> 的記憶體循序串流檢視。</div>
  <div class="throws"><strong>例外：</strong>建構本身為 <code>noexcept</code>；寫入超出 <code>obuffer_view</code> 容量或掃描超越 <code>ibuffer_view</code> 結尾時會拋出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="region-views">2. 定界區域檢視與原子紀錄保護 (<code>rprint</code>、<code>rscan</code>、<code>rfill</code>)</h2>
<p>不同於循序游標串流，<strong>區域（Region）</strong>代表一塊邊界固定為 <code>[0, len)</code>、絕不超越結尾自動擴張的可隨機存取視窗。記憶體區域檢視（<code>iregion_view</code>、<code>oregion_view</code>、<code>ioregion_view</code>）與檔案區域視窗共用完全一致的操作集：<code>io::rprint</code>、<code>io::rprintln</code>、<code>io::rscan</code>、<code>operations::rfill</code>、<code>operations::rread_all_bytes</code> 與 <code>.subregion(...)</code>。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::iregion_view  ireg(char const *ptr, std::size_t len);
fast_io::oregion_view  oreg(char *ptr, std::size_t len);
fast_io::ioregion_view ioreg(char *ptr, std::size_t len);

std::size_t fast_io::io::rprint(Reg &&reg, RegPos pos, Args &&...args);
std::size_t fast_io::io::rprintln(Reg &&reg, RegPos pos, Args &&...args);
std::size_t fast_io::io::rscan(Reg &&reg, RegPos pos, Targets &&...targets);
std::size_t fast_io::operations::rfill(Reg &&reg, RegPos pos, std::size_t count, std::byte fill_byte);
// 上述四項操作同樣接受使用 fast_io::seek_beg 或 fast_io::seek_end 的二元組 (off, anchor)

auto sub1 = reg.subregion(pos, len);
auto sub2 = reg.subregion(off, anchor, len);
auto sub3 = reg.subregion(off, len, anchor);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>ptr, len</code></td><td>起始指標與位元組長度</td><td>底層記憶體位址與固定容量大小（同時支援 <code>(first, last)</code> 建構）。</td><td>只引用檢視範圍，不進行堆積配置或所有權管理。</td></tr>
      <tr><td><code>reg</code></td><td>區域檢視或視窗</td><td><code>oregion_view</code> / <code>ioregion_view</code>（可寫）、<code>iregion_view</code>（唯讀）或 <code>mnp::tx::atomic_record(reg)</code>。</td><td>使用 <code>mnp::tx::atomic_record(reg)</code> 包裝後，若輸出超出剩餘容量會在改動任何位元組前直接拋錯中止。</td></tr>
      <tr><td><code>pos</code> / <code>off, anchor</code></td><td>區域座標</td><td>非負整數、<code>mnp::beg(n &ge; 0)</code>、<code>mnp::end(n &le; 0)</code> 或 <code>fast_io::fpos</code> / <code>(off, seek_beg|seek_end)</code>。</td><td>嚴格拒絕 <code>cur</code> 以及正位移 <code>end(+n)</code>；完整規則見第 3 節。</td></tr>
      <tr><td><code>args...</code> / <code>targets...</code></td><td>格式化參數 / 剖析變數</td><td>由 <code>rprint</code>/<code>rprintln</code> 輸出的值，或由 <code>rscan</code> 填入的變數目標。</td><td><code>rprintln</code> 會連同結尾 <code>'\n'</code> 一併納入區域容量檢查。</td></tr>
      <tr><td><code>count</code>、<code>fill_byte</code></td><td>位元組數與填充位元組</td><td>連續填入 <code>fill_byte</code>（如 <code>std::byte{'*'}</code>）的位元組長度。</td><td>若 <code>起始位置 + count &gt; reg.size()</code> 將安全拋出邊界錯誤。</td></tr>
      <tr><td><code>len</code>（<code>subregion</code>）</td><td><code>std::size_t</code></td><td>從父區域內切分出的子視窗位元組長度。</td><td>回傳共用同一塊底層位元組的非擁有子檢視。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>回傳區域內部的絕對結束位元組位移（<code>std::size_t</code>）；<code>subregion</code> 回傳邊界縮減後的子區域檢視。</div>
  <div class="throws"><strong>例外：</strong>越界寫入、數值溢位或傳入非法座標時拋出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="anchors">3. 區域座標與基準錨點規則</h2>
<p>由於區域具備嚴格有限的範圍 <code>[0, size)</code> 且<strong>不存在循序游標</strong>，因此區域座標比 <a href="#/tut-positioned">定位檔案（P）</a> 更加嚴格：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>座標形式</th><th>編譯期檢查</th><th>執行期檢查與例外行為</th></tr></thead>
  <tbody>
    <tr><td><code>n</code>（純非負整數）</td><td>負常數於編譯期直接拒絕</td><td>執行期傳入負整數會拋出 <code>fast_io::error</code>，且比對相等於 <code>parse_code::invalid</code>（<code>"Invalid argument"</code>）。</td></tr>
    <tr><td><code>mnp::beg(n)</code> / <code>(off, seek_beg)</code></td><td><code>mnp::beg</code> 中的負常數於編譯期拒絕</td><td>解析後必須落於 <code>[0, size]</code> 區間內；負位移會拋出符合 <code>parse_code::invalid</code> 的錯誤。</td></tr>
    <tr><td><code>mnp::end(n)</code> / <code>(off, seek_end)</code></td><td>正常數 <code>mnp::end(+n)</code> 於編譯期拒絕</td><td>僅允許 <code>n &le; 0</code>（例如 <code>mnp::end(-4)</code> 指向結尾前 4 位元組）；若執行期傳入正的 <code>mnp::end(+n)</code>，會拋出 <code>fast_io::error</code>（<code>"Invalid argument"</code>），但此錯誤<strong>不等於</strong> <code>parse_code::invalid</code>（<code>is_invalid=0</code>）。</td></tr>
    <tr><td><code>mnp::cur(...)</code> / <code>seek_cur</code> / <code>seekdir::cur</code></td><td><strong>編譯期直接禁止</strong>（區域無循序游標）</td><td>若執行期透過變數傳入 <code>fast_io::seekdir::cur</code>，會拋出比對相等於 <code>parse_code::invalid</code> 的 <code>fast_io::error</code>（<code>"Invalid argument"</code>）。</td></tr>
    <tr><td><code>fast_io::fpos(off, anchor)</code></td><td>靜態 <code>cur</code> 或靜態 <code>end(+n)</code> 於編譯期拒絕</td><td>依所選 <code>seek_beg</code> 或 <code>seek_end</code> 規則執行完整邊界驗證。</td></tr>
  </tbody>
</table>
</div>

<div class="callout tip">
  <p class="callout-title">以 <code>mnp::tx::atomic_record</code> 守護定容緩衝區</p>
  <p>向定容區域寫入協定標頭或日誌紀錄時，若希望「要嘛完整寫入，要嘛一個位元組都不改動」，請以 <code>mnp::tx::atomic_record(reg)</code> 包裝目標區域：一旦完整格式化內容將超出邊界，<code>rprint</code> 會先拋出例外中止，確保原緩衝區完全不受污染。</p>
</div>

<h2 id="file-windows">4. 將固定範圍對應至檔案：<code>establish_file_region</code>、<code>iregion</code>、<code>oregion</code></h2>
<p>不需將整個檔案讀入記憶體，即可在 <code>fast_io::native_file</code> 的固定範圍 <code>[base, base + len)</code> 上套用所有區域操作：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto freg = fast_io::operations::establish_file_region(nf, base, len);
auto ireg = fast_io::operations::iregion(nf, base, len);
auto oreg = fast_io::operations::oregion(nf, base, len);
auto ior  = fast_io::operations::ioregion(nf, base, len);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>參數</th><th>類別</th><th>含義與有效值</th><th>說明</th></tr></thead>
    <tbody>
      <tr><td><code>nf</code></td><td>可定位檔案</td><td>已開啟的 <code>fast_io::native_file</code> 等檔案控制碼。</td><td>呼叫 <code>establish_file_region</code> 時，若檔案長度小於 <code>base + len</code> 位元組會自動先行延伸至該長度。</td></tr>
      <tr><td><code>base</code></td><td>檔案起始位移</td><td>視窗在檔案中對應的非負起始位元組位移。</td><td>回傳區域物件內部的座標 <code>0</code> 即對應檔案中的 <code>base</code> 位移處。</td></tr>
      <tr><td><code>len</code></td><td>視窗位元組容量</td><td>暴露給區域檢視的固定位元組長度 <code>len</code>。</td><td>後續所有 <code>rprint</code>、<code>rscan</code>、<code>rfill</code> 與 <code>rread_all_bytes</code> 皆嚴格限制於 <code>[base, base + len)</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>回傳值：</strong>回傳基於檔案切片的受限區域物件，用法與 <code>iregion_view</code> / <code>oregion_view</code> / <code>ioregion_view</code> 相同。</div>
  <div class="throws"><strong>例外：</strong><code>base</code> 為負、調整檔案長度失敗或存取超出視窗邊界時拋出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="visual-anim">5. 固定區域邊界與原子紀錄動畫</h2>
<p>即時觀察 <code>io::rprint</code> 搭配 <code>mnp::tx::atomic_record</code> 如何在 16 位元組定容區域內定位 <code>mnp::end(-4)</code>：</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"rprint","value":"TAIL","offset":-4,"anchor":"end","bufSize":16,"atomicRecord":true}'></div>

<h2 id="compiled-example">6. 完整可執行範例</h2>
<p>以下程式已透過 <code>g++ -std=c++26 -O2 -I include -pthread</code> 編譯並實際執行驗證：</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_memory_demo.cc">
#include <algorithm>
#include <cstddef>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace ops = fast_io::operations;

int main()
{
	// 1. Stream cursor views in RAM: obuffer_view & ibuffer_view
	char ram_out[32]{};
	fast_io::obuffer_view obv(ram_out, ram_out + sizeof(ram_out));
	io::print(obv, "id=", 7, " tag=mem");
	std::string_view written(obv.data(), obv.size());
	fast_io::ibuffer_view ibv(written.data(), written.data() + written.size());
	std::string tok1, tok2;
	io::scan(ibv, tok1, tok2);
	io::println("buffer_view: ", tok1, " | ", tok2);

	// 2. Bounded regions + subregion anchors + atomic_record guard
	char backing[16];
	std::fill(std::begin(backing), std::end(backing), '.');
	fast_io::ioregion_view reg16(backing, sizeof(backing));
	auto e1 = io::rprint(reg16, mnp::end(-4), "TAIL");
	auto e2 = io::rprint(reg16, -8, fast_io::seek_end, "MID");
	auto e3 = io::rprint(reg16, fast_io::fpos(0, fast_io::seek_beg), "HDR");
	io::println("rprint ends: ", e1, ",", e2, ",", e3, " buf=", std::string_view(backing, 16));

	bool atomic_blocked{};
	try
	{
		(void)io::rprintln(mnp::tx::atomic_record(reg16), mnp::end(-3), "TOOLONG");
	}
	catch (fast_io::error const &)
	{
		atomic_blocked = true;
	}
	io::println("atomic_blocked=", atomic_blocked, " untouched=", std::string_view(backing, 16));

	auto tail_slice = reg16.subregion(mnp::end(-4), 4u);
	auto mid_slice1 = reg16.subregion(8u, fast_io::seek_beg, 3u);
	auto mid_slice2 = reg16.subregion(-13, 2u, fast_io::seek_end);
	ops::rfill(mid_slice2, 0u, 2u, std::byte{'*'});
	io::println("slices: tail=", std::string_view(tail_slice.data(), tail_slice.size()),
		" mid=", std::string_view(mid_slice1.data(), mid_slice1.size()),
		" full=", std::string_view(backing, 16));

	// 3. rscan with anchored offsets
	char const nums[] = "10 20 30 40 ";
	fast_io::iregion_view ireg(nums, 12u);
	int x{}, y{};
	auto s1 = io::rscan(ireg, -12, fast_io::seek_end, x);
	auto s2 = io::rscan(ireg, mnp::beg(6), y);
	io::println("rscan: x=", x, " (off=", s1, "), y=", y, " (off=", s2, ")");

	// 4. Region error rules at runtime
	try
	{
		int runtime_neg = -2;
		(void)io::rprint(reg16, runtime_neg, "X");
	}
	catch (fast_io::error const &e)
	{
		io::println("R neg_off: ", e, " is_invalid=", (e == fast_io::parse_code::invalid));
	}
	try
	{
		fast_io::seekdir runtime_cur = fast_io::seekdir::cur;
		(void)io::rprint(reg16, 0, runtime_cur, "X");
	}
	catch (fast_io::error const &e)
	{
		io::println("R seek_cur: ", e, " is_invalid=", (e == fast_io::parse_code::invalid));
	}
	try
	{
		int runtime_pos = 1;
		(void)io::rprint(reg16, mnp::end(runtime_pos), "X");
	}
	catch (fast_io::error const &e)
	{
		io::println("R end(+n): ", e, " is_invalid=", (e == fast_io::parse_code::invalid));
	}

	// 5. File-backed bounded windows: establish_file_region, oregion, iregion
	fast_io::native_file f(fast_io::io_temp);
	auto freg = ops::establish_file_region(f, 0u, 16u);
	ops::rfill(freg, 0u, 16u, std::byte{'.'});
	io::rprint(freg, mnp::beg(0), "WIN_HEAD");
	auto oreg = ops::oregion(f, 12u, 4u);
	io::rprint(oreg, 0u, "TAIL");
	char verify[16]{};
	ops::rread_all_bytes(ops::iregion(f, 0u, 16u), 0u, verify, 16u);
	io::println("file_region: ", std::string_view(verify, 16));
}
</script>
<script type="text/x-code" data-lang="text" data-title="實際輸出（標準輸出）">
buffer_view: id=7 | tag=mem
rprint ends: 16,11,3 buf=HDR.....MID.TAIL
atomic_blocked=1 untouched=HDR.....MID.TAIL
slices: tail=TAIL mid=MID full=HDR**...MID.TAIL
rscan: x=10 (off=2), y=30 (off=8)
R neg_off: Invalid argument is_invalid=1
R seek_cur: Invalid argument is_invalid=1
R end(+n): Invalid argument is_invalid=0
file_region: WIN_HEAD....TAIL
</script>

<div class="callout note">
  <p class="callout-title">想了解底層原理？</p>
  <p>下一篇日常指南推薦：<a href="#/tut-copy">在裝置之間高速複製</a>，學習在串流、檔案位移與區域之間直接複製資料。想了解邊界算術、檔案視窗與交易提交保護的內部實作，請參閱 <a href="#/region">R · 區域語義與 beg/end 編譯期校驗</a>。</p>
</div>
`
});
