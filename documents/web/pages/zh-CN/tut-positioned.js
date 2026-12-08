FIO.page('zh-CN', 'tut-positioned', {
  title: '随机读写与基准位置',
  lead: '使用 io::pprint、io::pprintln、io::pscan、operations::pfill、pread_all_bytes 与 pwrite_all_bytes 在文件的任意偏移位置进行随机读写，全过程绝不移动顺序流的当前读写游标。',
  badges: [
    { text: '日常指南', kind: 'ok' },
    { text: '交互动画', kind: 'info' }
  ],
  html: String.raw`
<h2 id="why-positioned">1. 不改变顺序流游标的随机访问 I/O</h2>
<p>常规顺序操作（如 <code>io::print</code> 和 <code>io::scan</code>）依赖并推进文件句柄当前的文件偏移游标。当你需要修补文件头部校验码、在文件末尾追加标记，或从多个独立偏移并发解析记录时，定位（P）操作会在每次调用时接收一个显式字节位置，并直接映射到操作系统的定位系统调用（如 <code>pread</code> 与 <code>pwrite</code>）。</p>
<p>在 <code>fast_io::native_file</code> 上进行定位 I/O 有三条核心保证：</p>
<ul>
  <li><strong>顺序游标保持不变</strong>：调用 <code>io::pprint</code>、<code>io::pscan</code> 或 <code>operations::pfill</code> 永远不会改写下一次顺序 <code>io::print</code> 的写入位置——哪怕坐标使用了 <code>mnp::cur(n)</code> 也是如此。</li>
  <li><strong>允许越过 EOF 扩展文件</strong>：向普通文件当前末尾或之后写入数据时，操作系统会自动扩展文件长度。</li>
  <li><strong>精确返回结束偏移量</strong>：所有定位读写和填充函数都会返回最后一个已传字节之后的绝对结束位置。</li>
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
    <thead><tr><th>参数</th><th>类别</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>dev</code></td><td>可定位文件设备</td><td>支持随机定位的文件或观察器，例如 <code>fast_io::native_file</code> 或 <code>posix_io_observer</code>。</td><td>不会修改设备内部的顺序文件游标。</td></tr>
      <tr><td><code>pos</code></td><td>单参数坐标对象</td><td>非负整数（<code>0</code>、<code>12</code>）、<code>fast_io::fpos(off, anchor)</code>、<code>mnp::beg(n)</code>、<code>mnp::cur(n)</code> 或 <code>mnp::end(n)</code>。</td><td>编译期负整数常量会直接报错；运行期解析出负偏移量将抛出 <code>fast_io::error</code>。</td></tr>
      <tr><td><code>off, anchor</code></td><td>偏移 + 锚点二元组</td><td>带符号整数偏移 <code>off</code> 搭配 <code>fast_io::seek_beg</code>、<code>seek_cur</code>、<code>seek_end</code> 或运行期 <code>fast_io::seekdir</code>。</td><td>在发起读写前按目标文件当前状态解析成绝对字节偏移（例如 <code>-3, fast_io::seek_end</code> 表示距文件尾 3 字节处）。</td></tr>
      <tr><td><code>args...</code> / <code>targets...</code></td><td>输出参数 / 扫描变量</td><td>传给 <code>pprint</code>/<code>pprintln</code> 的可打印值，或传给 <code>pscan</code> 的左值目标与 <code>mnp::*_get</code> 辅助器。</td><td><code>pprintln</code> 在同一次写出末尾附上 <code>'\n'</code>；<code>pscan</code> 只按实际解析消费的字节向前计算结束偏移。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>返回 <code>fast_io::intfpos_t</code> 类型的绝对结束字节位置（即 <code>解析后起始偏移 + 实际传输字节数</code>），便于链式连续定位读写。</div>
  <div class="throws"><strong>异常：</strong>当解析后的目标位置小于 <code>0</code> 时抛出匹配 <code>fast_io::parse_code::invalid</code> 的 <code>fast_io::error</code>（提示 <code>"Invalid argument"</code>）；扫描失败时抛出 <code>parse_code::end_of_file</code> / <code>invalid</code>。</div>
</div>
</div>

<h2 id="anchors">2. 定位坐标与基准锚点规则</h2>
<p>全部定位函数（包括 <code>pprint</code>、<code>pprintln</code>、<code>pscan</code>、<code>pfill</code>、<code>pread_all_bytes</code>、<code>pwrite_all_bytes</code> 以及定位传输家族）均支持统一的单参数坐标 <code>pos</code> 和双参数 <code>(off, anchor)</code> 写法：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>坐标写法</th><th>基准位置参考</th><th>对顺序游标的影响</th><th>是否允许负偏移？</th></tr></thead>
  <tbody>
    <tr><td><code>12</code>（普通整数）</td><td>文件开头（<code>beg</code>）</td><td>不移动游标</td><td>编译期负常量直接编译失败；运行期负数抛出 <code>Invalid argument</code>（等于 <code>parse_code::invalid</code>）。</td></tr>
    <tr><td><code>mnp::beg(n)</code></td><td>文件开头起第 <code>n</code> 字节</td><td>不移动游标</td><td><code>n &ge; 0</code>；编译期负常量被拒绝，运行期负值抛出 <code>parse_code::invalid</code>。</td></tr>
    <tr><td><code>mnp::cur(n)</code></td><td>当前顺序流游标 <code>&plusmn; n</code></td><td><strong>读取游标位置，但绝不移动它</strong></td><td>允许！只要 <code>当前游标 + n &ge; 0</code>，负的 <code>n</code> 可从当前流位置向前回退定位，同时保持顺序游标原位不动。</td></tr>
    <tr><td><code>mnp::end(n)</code></td><td>当前文件末尾 EOF <code>&plusmn; n</code></td><td>不移动游标</td><td>允许：<code>mnp::end(-4)</code> 从倒数第 4 字节覆写；<code>mnp::end(0)</code> 在 EOF 处追加；<code>mnp::end(+n)</code> 越过 EOF 写出。</td></tr>
    <tr><td><code>fast_io::fpos(off, anchor)</code> / <code>mnp::fpos</code></td><td>任意指定基准（默认 <code>seek_beg</code>）</td><td>不移动游标</td><td>规则随传入的 <code>seek_beg</code>、<code>seek_cur</code>、<code>seek_end</code> 或运行期 <code>seekdir</code> 而定。</td></tr>
    <tr><td><code>(off, fast_io::seek_beg | seek_cur | seek_end)</code></td><td>显式两参数锚点形式</td><td>不移动游标</td><td>同样校验最终解析后的绝对文件偏移必须 <code>&ge; 0</code>。</td></tr>
  </tbody>
</table>
</div>

<div class="callout tip">
  <p class="callout-title">关键行为：<code>mnp::cur(n)</code> 绝不推进顺序游标</p>
  <p>假定先调用顺序写入 <code>io::print(f, "0123456789")</code> 把顺序游标推进到字节 <code>10</code>，接着调用 <code>io::pprint(f, mnp::cur(-4), "ABCD")</code>：函数会读出 <code>10 - 4 = 6</code>，把 <code>"ABCD"</code> 写入 <code>[6, 10)</code> 并返回结束偏移 <code>10</code>，而文件的顺序游标依然停留在 <code>10</code>。紧接着再调用一次 <code>io::print(f, "Z")</code>，字符 <code>'Z'</code> 仍写到字节 <code>10</code>，最终文件内容为 <code>012345ABCDZ</code>。</p>
</div>

<h2 id="raw-positioned">3. 原生字节填充与定长二进制读写</h2>
<p>处理二进制结构体、清空填充位或按精确字节长度读取记录块时，可直接调用 <code>operations::pfill</code>、<code>operations::pread_all_bytes</code> 与 <code>operations::pwrite_all_bytes</code>：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::intfpos_t fast_io::operations::pfill(Dev &&dev, Pos pos, std::size_t count, std::byte fill_byte);
fast_io::intfpos_t fast_io::operations::pfill(Dev &&dev, Off off, Anchor anchor, std::size_t count, std::byte fill_byte);

fast_io::intfpos_t fast_io::operations::pread_all_bytes(Dev &&dev, Pos pos, std::byte *dest, std::size_t len);
fast_io::intfpos_t fast_io::operations::pwrite_all_bytes(Dev &&dev, Pos pos, std::byte const *src, std::size_t len);
// 上述接口同样支持 (dev, off, anchor, ptr, len) 重载
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类别</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>dev</code></td><td>可定位设备</td><td>支持定位访问的句柄，如 <code>fast_io::native_file</code>。</td><td>单参数 <code>Pos</code> 与双参数 <code>(off, anchor)</code> 均可使用。</td></tr>
      <tr><td><code>pos</code> / <code>off, anchor</code></td><td>字节位置坐标</td><td>同样遵循 <code>beg</code>、<code>cur</code>、<code>end</code>、非负整数及 <code>fpos</code> 的锚点规则。</td><td>在触发任何系统调用之前完成合法性验证。</td></tr>
      <tr><td><code>count</code> / <code>len</code></td><td><code>std::size_t</code></td><td>需要重复填充、读取或写入的精确字节数。</td><td>在 <code>pread_all_bytes</code> 中，若从该偏移到 EOF 不足 <code>len</code> 字节则会抛出 <code>fast_io::error</code>。</td></tr>
      <tr><td><code>fill_byte</code></td><td><code>std::byte</code></td><td>重复写入 <code>count</code> 次的字节模式（例如 <code>std::byte{'!'}</code> 或 <code>std::byte{0}</code>）。</td><td>常用于初始化固定长度记录槽位或补齐对齐空洞。</td></tr>
      <tr><td><code>dest</code> / <code>src</code></td><td>字节或字符指针</td><td>接收读取数据的目标缓冲区或写出源缓冲区（兼容 <code>char*</code> 与 <code>std::byte*</code>）。</td><td>保证完整读写 <code>len</code> 字节后才返回。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>fast_io::intfpos_t</code> 类型的绝对结束字节偏移（<code>起始偏移 + 实际字节数</code>）。</div>
  <div class="throws"><strong>异常：</strong>位置解析为负数、<code>pread_all_bytes</code> 提前遇到 EOF 或底层写入失败时抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="visual-anim">4. 锚点定位动态演示</h2>
<p>观察 <code>io::pprint</code> 如何在 16 字节缓冲区内解析 <code>mnp::end(-4)</code> 并覆写尾部，你也可以亲自切换 <code>beg</code>、<code>cur</code> 与 <code>end</code> 基准：</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"pprint","value":"TAIL","offset":-4,"anchor":"end","bufSize":16}'></div>

<h2 id="compiled-example">5. 完整可运行示例</h2>
<p>以下程序已通过 <code>g++ -std=c++26 -O2 -I include -pthread</code> 编译并实际运行验证：</p>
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
<script type="text/x-code" data-lang="text" data-title="实际输出（标准输出）">
after mnp::cur(-4) + print("Z"): end1=10 cursor=11 content=012345ABCDZ
offsets: end(-3)=11 end(0)=16 fpos(2)=4 beg(0)=2
file_now=HIab45ABXYZ+tail
after pfill+pwrite: HIab45OKXYZ+tail!!!
pscan: a=12 (next=2), b=34 (next=5), c=56 (next=8)
runtime_neg: err=Invalid argument is_invalid=1
</script>

<div class="callout note">
  <p class="callout-title">想了解底层原理？</p>
  <p>下一篇日常指南推荐：<a href="#/tut-memory">内存缓冲区与区域视图</a>，学习定容内存切片与定长文件窗口。想深入了解内部归一化路径、<code>pread</code>/<code>pwrite</code> 系统调用映射与 <code>pscan</code> 的 4 KiB 滑窗设计，请参阅 <a href="#/positioned">P · 定位语义与锚点约束</a>。</p>
</div>
`
});
