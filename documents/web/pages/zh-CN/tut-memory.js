FIO.page('zh-CN', 'tut-memory', {
  title: '内存缓冲区与区域视图',
  lead: '使用 ibuffer_view 与 obuffer_view 在调用者自有内存中零分配格式化与解析，使用 iregion_view、oregion_view、ioregion_view、subregion、io::rprint、io::rscan、operations::rfill 切片固定容量窗口，以及映射定长文件区域。',
  badges: [
    { text: '日常指南', kind: 'ok' },
    { text: '零分配内存与区域', kind: 'info' }
  ],
  html: String.raw`
<h2 id="stream-views">1. 直接在内存中流式读写：<code>obuffer_view</code> 与 <code>ibuffer_view</code></h2>
<p>当你已经拥有一块内存缓冲区并希望零堆分配读写时，可以将其包装为内存中的顺序流。<code>fast_io::obuffer_view</code> 顺着固定范围向前写入直到容量耗尽，<code>fast_io::ibuffer_view</code> 则顺着已有字节序列（如 <code>std::string_view</code> 或数组区间）依次解析。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::obuffer_view obv(char *first, char *last);
fast_io::ibuffer_view ibv(char const *first, char const *last);
fast_io::ibuffer_view ibv_range(ContiguousRange const &r); // 例如 std::string_view

// obuffer_view 常用只读观察成员：obv.data(), obv.size(), obv.capacity(), obv.cbegin(), obv.cend(), obv.clear()
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类别</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>first, last</code></td><td>指针区间</td><td>调用者持有内存上的半开区间 <code>[first, last)</code>。</td><td>注意 <code>ibuffer_view</code> 接受 <code>(first, last)</code> 或连续范围对象，不接受 <code>(ptr, len)</code> 构造。</td></tr>
      <tr><td><code>r</code></td><td>连续视图 / 切片</td><td>非固定 C 数组的连续范围，例如 <code>std::string_view</code>。</td><td>零拷贝引用原内存块，不转移所有权。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>构造可直接传给 <code>io::print</code>、<code>io::scan</code> 与 <code>io::transmit</code> 的内存顺序流视图。</div>
  <div class="throws"><strong>异常：</strong>构造本身为 <code>noexcept</code>；写入超出 <code>obuffer_view</code> 容量或扫描越过 <code>ibuffer_view</code> 末尾时会抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="region-views">2. 固定边界区域视图与原子记录保护 (<code>rprint</code>、<code>rscan</code>、<code>rfill</code>)</h2>
<p>不同于顺序游标流，<strong>区域（Region）</strong>代表一块边界固定为 <code>[0, len)</code>、绝不会越过结尾自动增长的可随机访问窗口。内存区域视图（<code>iregion_view</code>、<code>oregion_view</code>、<code>ioregion_view</code>）和文件区域窗口共用完全一致的操作集：<code>io::rprint</code>、<code>io::rprintln</code>、<code>io::rscan</code>、<code>operations::rfill</code>、<code>operations::rread_all_bytes</code> 与 <code>.subregion(...)</code>。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::iregion_view  ireg(char const *ptr, std::size_t len);
fast_io::oregion_view  oreg(char *ptr, std::size_t len);
fast_io::ioregion_view ioreg(char *ptr, std::size_t len);

std::size_t fast_io::io::rprint(Reg &&reg, RegPos pos, Args &&...args);
std::size_t fast_io::io::rprintln(Reg &&reg, RegPos pos, Args &&...args);
std::size_t fast_io::io::rscan(Reg &&reg, RegPos pos, Targets &&...targets);
std::size_t fast_io::operations::rfill(Reg &&reg, RegPos pos, std::size_t count, std::byte fill_byte);
// 上述四个操作同样接受使用 fast_io::seek_beg 或 fast_io::seek_end 的二元组 (off, anchor)

auto sub1 = reg.subregion(pos, len);
auto sub2 = reg.subregion(off, anchor, len);
auto sub3 = reg.subregion(off, len, anchor);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类别</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>ptr, len</code></td><td>起始指针与字节长度</td><td>底层内存首地址与固定容量大小（同时支持 <code>(first, last)</code> 构造）。</td><td>只引用视图范围，不进行堆分配或所有权管理。</td></tr>
      <tr><td><code>reg</code></td><td>区域视图或窗口</td><td><code>oregion_view</code> / <code>ioregion_view</code>（可写）、<code>iregion_view</code>（只读）或 <code>mnp::tx::atomic_record(reg)</code>。</td><td>使用 <code>mnp::tx::atomic_record(reg)</code> 包装后，若输出超出剩余容量会在修改任何字节前直接报错回退。</td></tr>
      <tr><td><code>pos</code> / <code>off, anchor</code></td><td>区域坐标</td><td>非负整数、<code>mnp::beg(n &ge; 0)</code>、<code>mnp::end(n &le; 0)</code> 或 <code>fast_io::fpos</code> / <code>(off, seek_beg|seek_end)</code>。</td><td>严格拒绝 <code>cur</code> 以及正偏移 <code>end(+n)</code>；完整规则见第 3 节。</td></tr>
      <tr><td><code>args...</code> / <code>targets...</code></td><td>格式化参数 / 解析变量</td><td>由 <code>rprint</code>/<code>rprintln</code> 输出的值，或由 <code>rscan</code> 填充的变量目标。</td><td><code>rprintln</code> 会连同尾部 <code>'\n'</code> 一起计入区域容量检查。</td></tr>
      <tr><td><code>count</code>、<code>fill_byte</code></td><td>字节数与填充字节</td><td>连续填充 <code>fill_byte</code>（如 <code>std::byte{'*'}</code>）的字节长度。</td><td>若 <code>起始位置 + count &gt; reg.size()</code> 将安全抛出边界错误。</td></tr>
      <tr><td><code>len</code>（<code>subregion</code>）</td><td><code>std::size_t</code></td><td>从父区域内切分出的子窗口字节长度。</td><td>返回共享同一块底层字节的非拥有子视图。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>返回区域内部的绝对结束字节偏移（<code>std::size_t</code>）；<code>subregion</code> 返回边界收窄后的子区域视图。</div>
  <div class="throws"><strong>异常：</strong>越界写入、数值溢出或传入非法坐标时抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="anchors">3. 区域坐标与基准锚点规则</h2>
<p>由于区域拥有严格有限的范围 <code>[0, size)</code> 且<strong>不存在顺序游标</strong>，因此区域坐标比 <a href="#/tut-positioned">定位文件（P）</a> 更加严格：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>坐标形式</th><th>编译期检查</th><th>运行期检查与异常行为</th></tr></thead>
  <tbody>
    <tr><td><code>n</code>（普通非负整数）</td><td>负常量在编译期直接拒绝</td><td>运行期传入负整数会抛出 <code>fast_io::error</code>，且与 <code>parse_code::invalid</code> 相等（<code>"Invalid argument"</code>）。</td></tr>
    <tr><td><code>mnp::beg(n)</code> / <code>(off, seek_beg)</code></td><td><code>mnp::beg</code> 中的负常量在编译期拒绝</td><td>解析后必须在 <code>[0, size]</code> 区间内；负偏移会抛出匹配 <code>parse_code::invalid</code> 的错误。</td></tr>
    <tr><td><code>mnp::end(n)</code> / <code>(off, seek_end)</code></td><td>正常数 <code>mnp::end(+n)</code> 在编译期拒绝</td><td>仅允许 <code>n &le; 0</code>（例如 <code>mnp::end(-4)</code> 指向末尾前 4 字节）；若运行期传入正的 <code>mnp::end(+n)</code>，会抛出 <code>fast_io::error</code>（<code>"Invalid argument"</code>），但该错误<strong>不等于</strong> <code>parse_code::invalid</code>（<code>is_invalid=0</code>）。</td></tr>
    <tr><td><code>mnp::cur(...)</code> / <code>seek_cur</code> / <code>seekdir::cur</code></td><td><strong>编译期直接禁止</strong>（区域无顺序游标）</td><td>若运行期通过变量传入 <code>fast_io::seekdir::cur</code>，会抛出匹配 <code>parse_code::invalid</code> 的 <code>fast_io::error</code>（<code>"Invalid argument"</code>）。</td></tr>
    <tr><td><code>fast_io::fpos(off, anchor)</code></td><td>静态 <code>cur</code> 或静态 <code>end(+n)</code> 在编译期拒绝</td><td>按所选 <code>seek_beg</code> 或 <code>seek_end</code> 的规则执行完整边界校验。</td></tr>
  </tbody>
</table>
</div>

<div class="callout tip">
  <p class="callout-title">用 <code>mnp::tx::atomic_record</code> 守护定容缓冲区</p>
  <p>向定容区域写入协议头或日志记录时，若希望“要么完整写下，要么一字节都不改”，请用 <code>mnp::tx::atomic_record(reg)</code> 包裹目标区域：一旦完整格式化内容会超出边界，<code>rprint</code> 会先触发异常中止，保证原缓冲区纹丝不动。</p>
</div>

<h2 id="file-windows">4. 将固定范围映射到文件：<code>establish_file_region</code>、<code>iregion</code>、<code>oregion</code></h2>
<p>无需把整个文件读进内存，也能在 <code>fast_io::native_file</code> 的一段固定范围 <code>[base, base + len)</code> 上直接使用全部区域操作：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto freg = fast_io::operations::establish_file_region(nf, base, len);
auto ireg = fast_io::operations::iregion(nf, base, len);
auto oreg = fast_io::operations::oregion(nf, base, len);
auto ior  = fast_io::operations::ioregion(nf, base, len);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类别</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>nf</code></td><td>可定位文件</td><td>已打开的 <code>fast_io::native_file</code> 等文件句柄。</td><td>调用 <code>establish_file_region</code> 时，若文件不足 <code>base + len</code> 字节会自动预先扩展到该长度。</td></tr>
      <tr><td><code>base</code></td><td>文件起始偏移</td><td>窗口在文件中对应的非负起始字节偏移。</td><td>返回区域对象内部的坐标 <code>0</code> 即对应文件中的 <code>base</code> 偏移处。</td></tr>
      <tr><td><code>len</code></td><td>窗口字节容量</td><td>暴露给区域视图的固定字节长度 <code>len</code>。</td><td>后续所有 <code>rprint</code>、<code>rscan</code>、<code>rfill</code> 与 <code>rread_all_bytes</code> 都严格受限于 <code>[base, base + len)</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>返回基于文件切片的受限区域对象，用法与 <code>iregion_view</code> / <code>oregion_view</code> / <code>ioregion_view</code> 一致。</div>
  <div class="throws"><strong>异常：</strong><code>base</code> 为负、调整文件长度失败或访问越过窗口边界时抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="visual-anim">5. 固定区域边界与原子记录动画</h2>
<p>直观查看 <code>io::rprint</code> 搭配 <code>mnp::tx::atomic_record</code> 如何在 16 字节定容区域中定位 <code>mnp::end(-4)</code>：</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"rprint","value":"TAIL","offset":-4,"anchor":"end","bufSize":16,"atomicRecord":true}'></div>

<h2 id="compiled-example">6. 完整可运行示例</h2>
<p>以下程序已通过 <code>g++ -std=c++26 -O2 -I include -pthread</code> 编译并实际运行验证：</p>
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
<script type="text/x-code" data-lang="text" data-title="实际输出（标准输出）">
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
  <p class="callout-title">想了解底层原理？</p>
  <p>下一篇日常指南推荐：<a href="#/tut-copy">在设备之间高速拷贝</a>，学习在流、文件偏移与区域之间直接拷贝数据。想了解边界数学、文件窗口与原子提交保护的内部实现，请参阅 <a href="#/region">R · 区域语义与 beg/end 编译期校验</a>。</p>
</div>
`
});
