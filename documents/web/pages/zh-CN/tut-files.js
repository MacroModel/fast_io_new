FIO.page('zh-CN', 'tut-files', {
  title: '打开、读写与管理文件',
  lead: '使用 obuf_file、ibuf_file、iobuf_file 与 native_file 打开带缓冲或直通系统句柄的文件，组合 fast_io::open_mode 打开标志，创建退出自动清理的 fast_io::io_temp 临时文件，管理文件大小与权限，并通过 at() 安全遍历目录。',
  badges: [
    { text: '日常指南', kind: 'ok' },
    { text: '文件与目录管理', kind: 'info' }
  ],
  html: String.raw`
<h2 id="opening-files">1. 选择合适的文件句柄类型</h2>
<p><code>fast_io</code> 将带内存缓冲的流包装器与无缓冲的原生系统文件句柄明确分开。日常使用请包含 <code>&lt;fast_io.h&gt;</code> 与 <code>&lt;fast_io_device.h&gt;</code>（当代码里用到标准字符串时，务必把 <code>&lt;string&gt;</code> 和 <code>&lt;string_view&gt;</code> 放在 <code>&lt;fast_io.h&gt;</code> 之前），随后根据读写方式选择对应的文件类型：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>类型</th><th>缓冲机制</th><th>适用场景</th><th>游标与所有权管理</th></tr></thead>
  <tbody>
    <tr><td><code>fast_io::obuf_file</code></td><td>带输出缓冲（用户态内存块）</td><td>顺序写日志、生成报表、批量格式化输出</td><td>独占底层系统句柄；在缓冲区写满、调用 <code>.close()</code> 或离开作用域析构时自动刷盘。</td></tr>
    <tr><td><code>fast_io::ibuf_file</code></td><td>带输入缓冲（用户态预读块）</td><td>逐行解析、<code>io::scan</code> 分词读取、大文件顺序扫描</td><td>独占底层系统句柄；批量预读数据块到内存以大幅减少系统调用次数。</td></tr>
    <tr><td><code>fast_io::iobuf_file</code></td><td>同时带输入与输出缓冲</td><td>临时中转文件（如 <code>io_temp</code>）及顺序读写工作流</td><td>由写入阶段切换为读取阶段前，请先刷出输出缓冲并将内层 <code>.handle</code> 倒回起点。</td></tr>
    <tr><td><code>fast_io::native_file</code></td><td>无缓冲（直通系统调用）</td><td>随机偏移读写（<code>pprint</code> / <code>pscan</code>）、受限文件窗口或极低延迟写入</td><td>直接持有 POSIX fd 或 Win32/NT 原生句柄，没有任何中间缓冲层。</td></tr>
  </tbody>
</table>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
// 按路径打开（默认模式：ibuf_file -> open_mode::in，obuf_file -> open_mode::out）
fast_io::obuf_file out(Path const &path, fast_io::open_mode om = fast_io::open_mode::out,
                       fast_io::perms pm = static_cast<fast_io::perms>(436));
fast_io::ibuf_file in(Path const &path, fast_io::open_mode om = fast_io::open_mode::in,
                      fast_io::perms pm = static_cast<fast_io::perms>(436));
fast_io::native_file raw(Path const &path, fast_io::open_mode om,
                         fast_io::perms pm = static_cast<fast_io::perms>(436));

// 基于目录句柄的相对打开与自动临时文件
fast_io::obuf_file at_out(fast_io::at(dir), Path const &rel, fast_io::open_mode om = fast_io::open_mode::out,
                          fast_io::perms pm = static_cast<fast_io::perms>(436));
fast_io::iobuf_file tmp(fast_io::io_temp);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类别</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>path</code> / <code>rel</code></td><td>路径字符串 / 视图</td><td>文件系统路径（支持 <code>char const *</code>、<code>std::string_view</code>、<code>u8</code>/<code>u16</code>/<code>u32</code> 字符串或 <code>mnp::os_c_str</code>）。</td><td>传入 <code>fast_io::at(dir)</code> 后，<code>rel</code> 会通过系统 <code>*at</code> 调用相对该已打开目录解析。</td></tr>
      <tr><td><code>om</code></td><td><code>fast_io::open_mode</code></td><td>使用按位或 <code>|</code> 组合的打开标志位掩码（如 <code>in</code>、<code>out</code>、<code>app</code>、<code>trunc</code>、<code>excl</code>、<code>creat</code>）。</td><td><code>obuf_file</code> 默认使用 <code>out</code>；<code>ibuf_file</code> 默认使用 <code>in</code>；<code>native_file</code> 需根据需要指定读写模式。</td></tr>
      <tr><td><code>pm</code></td><td><code>fast_io::perms</code></td><td>新建文件时使用的 POSIX 权限掩码（如 <code>perms::owner_read | perms::owner_write</code>）。</td><td>默认值 <code>436</code>（八进制 <code>0664</code>）会在内核中按当前进程 <code>umask</code> 过滤。</td></tr>
      <tr><td><code>fast_io::at(dir)</code></td><td>目录锚点对象</td><td>包装已打开的 <code>fast_io::dir_file</code>（也可传 <code>fast_io::at_fdcwd()</code> 表示当前工作目录）。</td><td>避免手动拼接路径字符串引起的目录穿越与竞态问题。</td></tr>
      <tr><td><code>fast_io::io_temp</code></td><td>临时文件标签</td><td>向操作系统申请匿名临时文件，关闭或析构时自动从文件系统清理。</td><td>适用于 <code>native_file</code>、<code>iobuf_file</code>、<code>obuf_file</code> 与 <code>c_file</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>构造持有所有权的文件对象；如需提前捕获关闭时的刷盘错误，可显式调用 <code>.close()</code>，否则析构会自动关闭。</div>
  <div class="throws"><strong>异常：</strong>系统打开文件失败时抛出 <code>fast_io::error</code>（例如文件不存在，或在 <code>open_mode::excl</code> 下文件已存在而抛出 <code>File exists</code>）。</div>
</div>
</div>

<h2 id="open-mode-flags">2. 组合使用 <code>fast_io::open_mode</code> 打开标志</h2>
<p><code>fast_io::open_mode</code> 在 POSIX 与 Windows 上提供统一的位掩码组合。所有原生文件默认即以二进制模式打开（因此枚举中不存在单独的 <code>binary</code> 标志；只有当底层支持文本换行转换且你确实需要时才传入 <code>open_mode::text</code>）。</p>
<div class="table-wrap">
<table>
  <thead><tr><th>标志名</th><th>语义说明</th><th>常见搭配与运行时行为</th></tr></thead>
  <tbody>
    <tr><td><code>open_mode::in</code></td><td>以可读方式打开</td><td><code>ibuf_file</code> 的默认模式；与 <code>out</code> 按位或组合可在不清空内容的情况下同时读写。</td></tr>
    <tr><td><code>open_mode::out</code></td><td>以可写方式打开</td><td>写入模式下若文件不存在则创建；常与 <code>trunc</code> 搭配以覆盖旧文件。</td></tr>
    <tr><td><code>open_mode::app</code></td><td>追加写入模式</td><td>每次写入前定位到文件末尾，确保多段日志追加不会覆盖既有数据。</td></tr>
    <tr><td><code>open_mode::trunc</code></td><td>截断清空现有内容</td><td>搭配 <code>out</code> 打开已存在文件时立即将其截断为 0 字节。</td></tr>
    <tr><td><code>open_mode::excl</code> / <code>noreplace</code></td><td>若文件已存在则失败</td><td>与 <code>out</code>（及/或 <code>creat</code>）组合用于原子创建锁文件或独占输出；冲突时抛出 <code>File exists</code>。</td></tr>
    <tr><td><code>open_mode::creat</code></td><td>不存在时创建文件</td><td>在自定义标志组合中显式请求 POSIX <code>O_CREAT</code> 语义。</td></tr>
    <tr><td><code>open_mode::directory</code></td><td>仅允许打开目录</td><td>当目标路径不是目录时立即失败（<code>dir_file</code> 内部自动包含该语义）。</td></tr>
    <tr><td><code>open_mode::direct</code> / <code>sync</code> / <code>dsync</code></td><td>缓存旁路与落盘保证</td><td>分别对应直通磁盘 I/O（<code>O_DIRECT</code>）及同步数据/元数据落盘（<code>O_SYNC</code> / <code>O_DSYNC</code>）。</td></tr>
    <tr><td><code>open_mode::follow</code> / <code>inherit</code></td><td>符号链接与子进程继承</td><td><code>follow</code> 允许跟随符号链接；<code>inherit</code> 允许子进程继承文件描述符。</td></tr>
    <tr><td><code>open_mode::temporary</code> / <code>text</code></td><td>临时文件或文本模式</td><td><code>temporary</code> 请求系统级匿名临时文件；<code>text</code> 在支持文本模式的层上关闭默认二进制行为。</td></tr>
  </tbody>
</table>
</div>

<h2 id="size-truncate-temp">3. 查询文件大小、截断调整与 <code>io_temp</code> 临时文件</h2>
<p>无需重新传路径打开文件，直接通过已打开的文件句柄即可读取文件长度、完整状态及权限位，或者使用 <code>fast_io::truncate</code> 调整字节大小。搭配 <code>fast_io::io_temp</code> 时，即便中途抛出异常，工作文件也能由操作系统安全清理。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto sz = fast_io::file_size(nf);
auto st = fast_io::status(nf);           // 包含 st.size、st.perm 等元数据字段
fast_io::truncate(nf, new_size);         // 将文件缩小或扩展到精确的 new_size 字节
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类别</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>nf</code></td><td>已打开的文件句柄或观察器</td><td>诸如 <code>native_file</code> 或 <code>posix_io_observer</code> 的底层可查询句柄。</td><td>如果刚向带缓冲的 <code>obuf_file</code> 写入过数据，请先刷盘或关闭再查大小。</td></tr>
      <tr><td><code>new_size</code></td><td>无符号字节长度</td><td>目标文件的新字节大小（例如 <code>9</code> 或 <code>4096</code>）。</td><td>比原文件小时截掉尾部字节；比原文件大时用零字节填充扩展。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>file_size</code> 返回文件当前字节数；<code>status</code> 返回包含 <code>st.size</code>、<code>st.perm</code> 等属性的状态结构；<code>truncate</code> 返回 <code>void</code>。</div>
  <div class="throws"><strong>异常：</strong>当操作系统元数据查询或长度调整失败时抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<div class="callout tip">
  <p class="callout-title">提示：带缓冲流写入后读取或查看大小</p>
  <p>写入到 <code>obuf_file</code> 或 <code>iobuf_file</code> 的内容在未满时停留在用户态内存缓冲中。当需要通过 <code>iobuf_file(fast_io::io_temp)</code> 先写后读时，务必先调用 <code>fast_io::operations::output_stream_buffer_flush(tmp)</code> 将内存缓冲写到底层句柄，再把 <code>tmp.handle</code> 倒回文件开头，然后调用 <code>io::scan</code>。</p>
</div>

<h2 id="directories-at">4. 安全目录操作与遍历 (<code>dir_file</code> 与 <code>at()</code>)</h2>
<p>先用 <code>fast_io::dir_file</code> 打开目标目录，再把 <code>fast_io::at(df)</code> 传给 <code>native_mkdirat</code>、<code>native_fchmodat</code>、<code>native_fstatat</code> 和 <code>native_unlinkat</code>，即可避免跨目录拼接字符串。遍历目录条目时，可使用单层的 <code>current(at(df))</code> 或递归遍历子目录的 <code>recursive(at(df))</code>。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::dir_file df(dir_path);

fast_io::native_mkdirat(dir_at, name);
fast_io::native_fchmodat(dir_at, name, new_perms);
auto fst = fast_io::native_fstatat(dir_at, name);
fast_io::native_unlinkat(dir_at, name, flags); // 删文件省略 flags；删空目录传 posix_at_flags::removedir

for (auto const &ent : current(fast_io::at(df))) { /* is_dot(ent), type(ent), u8filename(ent) */ }
for (auto const &ent : recursive(fast_io::at(df))) { /* 自动深入所有嵌套子目录 */ }
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类别</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>dir_path</code></td><td>目录路径</td><td>供 <code>dir_file</code> 打开的现有目录路径。</td><td>也可以用 <code>dir_file sub(at(df), "sub")</code> 打开下级子目录句柄。</td></tr>
      <tr><td><code>dir_at</code></td><td>目录句柄包装</td><td><code>fast_io::at(df)</code>，或者用 <code>fast_io::at_fdcwd()</code> 指代当前工作目录。</td><td>所有 <code>*at</code> 函数中的相对路径都会相对于该目录锚点执行。</td></tr>
      <tr><td><code>name</code></td><td>相对条目标名</td><td>相对于 <code>dir_at</code> 的子文件名、目录名或相对路径。</td><td>打印目录条目的 UTF-8 文件名时搭配 <code>mnp::code_cvt(u8filename(ent))</code>。</td></tr>
      <tr><td><code>new_perms</code></td><td><code>fast_io::perms</code></td><td>权限位掩码，例如 <code>perms::owner_read | perms::owner_write | perms::group_read</code>。</td><td>原位修改权限，不受父目录重命名影响。</td></tr>
      <tr><td><code>flags</code></td><td><code>fast_io::posix_at_flags</code></td><td><code>native_unlinkat</code> 的可选标志；删除空目录时传 <code>fast_io::posix_at_flags::removedir</code>。</td><td>删除普通文件或符号链接时省略该参数即可。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>native_fstatat</code> 返回状态结构（含 <code>fst.perm</code>、<code>fst.size</code>）；<code>current</code> / <code>recursive</code> 返回可迭代的目录条目范围，可通过 <code>is_dot(ent)</code> 过滤 <code>.</code>/<code>..</code>、用 <code>type(ent)</code> 判断是否为 <code>file_type::directory</code>、用 <code>u8filename(ent)</code> 获取 UTF-8 文件名。</div>
  <div class="throws"><strong>异常：</strong>创建、改权限、读取属性、遍历或删除失败时抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="compiled-example">5. 完整可运行示例</h2>
<p>以下程序已通过 <code>g++ -std=c++26 -O2 -I include -pthread</code> 编译并实际运行验证：</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_files_demo.cc">
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace ops = fast_io::operations;

int main()
{
	// 1. Write & append with obuf_file, then read back with ibuf_file
	{
		fast_io::obuf_file out("notes.txt", fast_io::open_mode::out | fast_io::open_mode::trunc);
		io::println(out, "alpha ", 100);
		io::println(out, "beta ", 200);
	}
	{
		fast_io::obuf_file app("notes.txt", fast_io::open_mode::app);
		io::println(app, "gamma ", 300);
	}
	{
		fast_io::ibuf_file in("notes.txt");
		std::string k1, k2, k3;
		int v1{}, v2{}, v3{};
		io::scan(in, k1, v1, k2, v2, k3, v3);
		io::println("read_back: ", k1, "=", v1, " ", k2, "=", v2, " ", k3, "=", v3);
	}

	// 2. Exclusive create fails when file already exists
	bool excl_failed{};
	try
	{
		fast_io::native_file dup("notes.txt", fast_io::open_mode::out | fast_io::open_mode::excl);
	}
	catch (fast_io::error const &e)
	{
		excl_failed = true;
		io::println("excl_error: ", e);
	}

	// 3. Size, truncate, status, permissions
	{
		fast_io::native_file nf("notes.txt", fast_io::open_mode::in | fast_io::open_mode::out);
		auto sz0 = fast_io::file_size(nf);
		fast_io::truncate(nf, 9);
		auto st = fast_io::status(nf);
		io::println("size_before=", sz0, " size_after=", st.size, " perm=", st.perm);
	}

	// 4. Temporary file via fast_io::io_temp (automatically deleted on close)
	{
		fast_io::iobuf_file tmp(fast_io::io_temp);
		io::println(tmp, "temp-record ", 42);
		ops::output_stream_buffer_flush(tmp);
		ops::io_stream_rewind_bytes(tmp.handle);
		std::string tag;
		int id{};
		io::scan(tmp, tag, id);
		io::println("io_temp: ", tag, " -> ", id);
	}

	// 5. Directories, at(), permissions, and traversal
	fast_io::native_mkdirat(fast_io::at_fdcwd(), "sub_dir");
	{
		fast_io::dir_file df("sub_dir");
		{
			fast_io::obuf_file f1(at(df), "a.txt", fast_io::open_mode::out);
			io::println(f1, "hello");
			fast_io::native_mkdirat(at(df), "nested");
			fast_io::obuf_file f2(at(df), "nested/b.log", fast_io::open_mode::out);
			io::println(f2, "world");
		}
		fast_io::native_fchmodat(at(df), "a.txt",
			fast_io::perms::owner_read | fast_io::perms::owner_write | fast_io::perms::group_read);
		auto fst = fast_io::native_fstatat(at(df), "a.txt");
		io::println("a.txt perm=", fst.perm, " size=", fst.size);

		for (auto const &ent : current(at(df)))
		{
			if (is_dot(ent))
			{
				continue;
			}
			io::println("current: ", type(ent) == fast_io::file_type::directory ? "[D] " : "[F] ",
				mnp::code_cvt(u8filename(ent)));
		}
		for (auto const &ent : recursive(at(df)))
		{
			io::println("recursive: ", type(ent) == fast_io::file_type::directory ? "[D] " : "[F] ",
				mnp::code_cvt(u8filename(ent)));
		}
		fast_io::native_unlinkat(at(df), "nested/b.log");
		fast_io::native_unlinkat(at(df), "nested", fast_io::posix_at_flags::removedir);
		fast_io::native_unlinkat(at(df), "a.txt");
	}
	fast_io::native_unlinkat(fast_io::at_fdcwd(), "sub_dir", fast_io::posix_at_flags::removedir);
	fast_io::native_unlinkat(fast_io::at_fdcwd(), "notes.txt");
	io::println("excl_failed=", excl_failed);
}
</script>
<script type="text/x-code" data-lang="text" data-title="实际输出（标准输出）">
read_back: alpha=100 beta=200 gamma=300
excl_error: File exists
size_before=29 size_after=9 perm=rw-rw-r--
io_temp: temp-record -> 42
a.txt perm=rw-r----- size=6
current: [D] nested
current: [F] a.txt
recursive: [D] nested
recursive: [F] b.log
recursive: [F] a.txt
excl_failed=1
</script>

<div class="callout note">
  <p class="callout-title">想了解底层原理？</p>
  <p>下一篇日常指南推荐：<a href="#/tut-positioned">随机读写与基准位置</a> 与 <a href="#/buffers">使用带缓冲的文件与流</a>。如果想了解 <code>obuf_file</code> 如何逐层构建在 <code>native_file</code>、POSIX 描述符与 Win32/NT 句柄之上，请参阅 <a href="#/device-layers">六层文件栈：Win32 / NT / POSIX / FILE*</a>。</p>
</div>
`
});
