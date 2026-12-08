FIO.page('zh-CN', 'legacy', {
  title: '与 FILE* / iostream 互操作',
  lead: '利用 c_file、c_io_observer、c_stdin/c_stdout/c_stderr、filebuf_file 与 filebuf_io_observer，在保留现有 C FILE* 接口与 C++ iostream / std::filebuf 代码的同时渐进引入高性能 fast_io 读写。',
  badges: [
    { text: '日常指南', kind: 'ok' },
    { text: 'C / C++ 标准库互操作', kind: 'info' }
  ],
  html: String.raw`
<h2 id="c-file-interop">1. 与 C <code>FILE*</code> 互操作：<code>c_file</code> 与 <code>c_io_observer</code></h2>
<p>当老旧项目逐步迁移到 <code>fast_io</code>，或者仍需调用只接收 <code>std::FILE*</code> 的第三方 C 语言库时，可以包含 <code>&lt;fast_io.h&gt;</code>（提供 <code>c_file</code> / <code>c_io_observer</code>）或直接包含 <code>&lt;fast_io_legacy.h&gt;</code>（同时包含 C 与 C++ <code>filebuf</code> 互操作类型）。<code>fast_io::c_file</code> 独占并管理一个 <code>std::FILE*</code>（可通过成员 <code>.fp</code> 取出），而 <code>fast_io::c_io_observer</code> 则负责无所有权地观察外部已经打开的 <code>std::FILE*</code>。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::c_file cf(path_or_temp, open_mode...);
fast_io::c_io_observer obs{existing_fp};

// 标准 C 流观察器（直接关联带缓冲的 C stdin / stdout / stderr）：
auto in_obs  = fast_io::c_stdin();
auto out_obs = fast_io::c_stdout();
auto err_obs = fast_io::c_stderr();
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类别</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>path_or_temp</code></td><td>文件路径或 <code>fast_io::io_temp</code></td><td>文件路径字符串、<code>at(dir)</code> 相对路径或临时文件标签 <code>fast_io::io_temp</code>。</td><td>打开后可直接通过 <code>cf.fp</code> 获取原生 <code>FILE*</code> 交给 <code>std::fprintf</code> 或 <code>std::fflush</code>。</td></tr>
      <tr><td><code>open_mode...</code></td><td>可选打开模式与权限</td><td><code>fast_io::open_mode</code> 位掩码及可选的 <code>fast_io::perms</code> 权限参数。</td><td>默认采用二进制兼容方式打开；如果明确需要 C 文本模式换行转换，请追加 <code>open_mode::text</code>。</td></tr>
      <tr><td><code>existing_fp</code></td><td><code>std::FILE*</code></td><td>任何已成功打开且非空的 C 标准流指针（例如第三方 C 库句柄或 <code>cf.fp</code>）。</td><td><code>c_io_observer</code> 不会接管所有权，离开作用域时绝不会调用 <code>std::fclose</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>构造持有所有权的 <code>c_file</code> 或轻量非拥有观察器 <code>c_io_observer</code>，可直接配合 <code>io::print</code>、<code>io::println</code>、<code>io::scan</code> 与 <code>io::transmit</code> 使用。</div>
  <div class="throws"><strong>异常：</strong>打开 <code>c_file</code> 失败时抛出 <code>fast_io::error</code>；构造观察器 <code>c_io_observer</code> 与获取标准流观察器均为 <code>noexcept</code>。</div>
</div>
</div>

<div class="callout tip">
  <p class="callout-title">提示：交替使用 C stdio 与 <code>fast_io</code> 前先刷新缓冲</p>
  <p><code>fast_io::c_io_observer</code> 会直接操作 <code>FILE*</code> 内部缓冲指针以取得极高吞吐量。在同一个句柄上交替调用 <code>io::println(cf, ...)</code> 与 <code>std::fprintf(cf.fp, ...)</code>，或者准备调用 <code>std::rewind(cf.fp)</code> 倒回重读之前，务必先调用 <code>std::fflush(cf.fp)</code>，使两套接口看到完全一致的文件状态与字节序列。</p>
</div>

<h2 id="filebuf-interop">2. 与 C++ <code>std::filebuf</code> / <code>std::fstream</code> 互操作：<code>filebuf_file</code> 与 <code>filebuf_io_observer</code></h2>
<p>若要与现有的 C++ 标准流（<code>std::istream</code>、<code>std::ostream</code>、<code>std::iostream</code>、<code>std::fstream</code>）无缝协同，请包含 <code>&lt;fast_io_legacy.h&gt;</code>（如果还会直接写出 <code>std::fstream</code> 或 <code>std::iostream</code>，请把 <code>&lt;fstream&gt;</code> 与 <code>&lt;iostream&gt;</code> 放在它之前）。<code>fast_io::filebuf_file</code> 内部持有 <code>std::filebuf*</code>（成员 <code>.fb</code>），你可以直接用它构造 <code>std::iostream</code>，或把它移动赋给已有的 <code>std::fstream</code>。</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::filebuf_file fbf(path_or_temp, open_mode...);

// 用法 A：将 std::iostream 直接绑定到 fbf.fb 缓冲区
std::iostream bound_stream(fbf.fb);

// 用法 B：将已打开的 filebuf_file 移动进 std::fstream，再通过 filebuf_io_observer 高速读写
std::fstream fs;
*fs.rdbuf() = std::move(*fbf.fb);
fast_io::filebuf_io_observer obs{fs.rdbuf()};
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类别</th><th>含义与有效取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>path_or_temp</code></td><td>路径或 <code>fast_io::io_temp</code></td><td>文件路径、<code>at(dir)</code> 相对路径或 <code>fast_io::io_temp</code> 临时文件标签。</td><td>让你借助 <code>fast_io</code> 打开临时文件、目录锚点或精细权限后再接管给 <code>std::iostream</code> 使用。</td></tr>
      <tr><td><code>open_mode...</code></td><td>可选打开模式与权限</td><td><code>fast_io::open_mode</code> 位掩码与可选的 <code>fast_io::perms</code> 权限。</td><td>遵循 <code>fast_io</code> 统一文件打开模式规则，并在底层绑定到 <code>std::filebuf</code>。</td></tr>
      <tr><td><code>fbf.fb</code> / <code>fs.rdbuf()</code></td><td><code>std::filebuf*</code></td><td><code>filebuf_io_observer</code> 包装的具体 <code>std::filebuf*</code> 指针。</td><td>注意：请传入具体的 <code>std::filebuf*</code>（例如 <code>fbf.fb</code> 或 <code>std::fstream::rdbuf()</code>），不要传入泛型 <code>std::streambuf*</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong>构造持有所有权的 <code>filebuf_file</code> 或轻量非拥有观察器 <code>filebuf_io_observer</code>，全面支持 <code>io::print</code>、<code>io::println</code>、<code>io::scan</code> 与 <code>io::transmit</code>。</div>
  <div class="throws"><strong>异常：</strong>打开 <code>filebuf_file</code> 失败时抛出 <code>fast_io::error</code>；构造观察器 <code>filebuf_io_observer</code> 为 <code>noexcept</code>。</div>
</div>
</div>

<h2 id="layer-conversion">3. 日常迁移对照：何时选用哪种互操作包装？</h2>
<p>在大型 C/C++ 代码库中渐进替换旧有 I/O 热路径时，可以按接口签名对号入座，无需一次性重写全部调用方：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>现有代码接口类型</th><th>推荐选用的互操作类型</th><th>混用与同步注意事项</th></tr></thead>
  <tbody>
    <tr><td>接收 <code>FILE*</code> 的 C 库函数（如 <code>fprintf</code>、图像/压缩 C API）</td><td><code>fast_io::c_file</code> / <code>c_io_observer</code></td><td>传入 <code>cf.fp</code>；在切换回 <code>fast_io</code> 扫描或调用 <code>std::rewind</code> 之前先调用 <code>std::fflush(cf.fp)</code>。</td></tr>
    <tr><td>标准输入输出（控制台 <code>stdout</code> / <code>stderr</code> / <code>stdin</code>）</td><td><code>c_stdout()</code> / <code>c_stderr()</code> / <code>c_stdin()</code></td><td>直接共享 C 标准流缓冲区，与既有 <code>printf</code> 输出天然顺序一致，无需额外封装。</td></tr>
    <tr><td>接收 <code>std::istream&amp;</code> 或 <code>std::ostream&amp;</code> 的老模块</td><td><code>filebuf_file</code> + <code>std::iostream(fbf.fb)</code></td><td>先用 <code>fast_io</code> 打开文件，再将 <code>fbf.fb</code> 交给 <code>std::iostream</code>；切换读写时调用 <code>stream.flush()</code>。</td></tr>
    <tr><td>已存在的 <code>std::fstream</code> / <code>std::ifstream</code> / <code>std::ofstream</code></td><td><code>filebuf_io_observer{fs.rdbuf()}</code></td><td>保持原有对象生命周期不变，直接把性能瓶颈循环里的解析/打印替换为 <code>fast_io</code>。</td></tr>
  </tbody>
</table>
</div>

<h2 id="compiled-example">4. 完整可运行示例</h2>
<p>以下程序已通过 <code>g++ -std=c++26 -O2 -I include -pthread</code> 编译并实际运行验证：</p>
<script type="text/x-code" data-lang="cpp" data-title="tut_legacy_demo.cc">
#include <cstdio>
#include <fstream>
#include <iostream>
#include <string>
#include <fast_io_legacy.h>

namespace io = fast_io::io;

int main()
{
	// 1. C FILE* interoperability: c_file, c_io_observer & c_stdout()
	{
		fast_io::c_file cf(fast_io::io_temp);
		io::println(cf, "from_c_file ", 11);
		std::fflush(cf.fp);
		std::fprintf(cf.fp, "from_fprintf %d\n", 22);
		std::fflush(cf.fp);

		std::rewind(cf.fp);
		fast_io::c_io_observer obs{cf.fp};
		std::string s1, s2;
		int n1{}, n2{};
		io::scan(obs, s1, n1, s2, n2);
		io::println(fast_io::c_stdout(), "c_file: ", s1, "=", n1, ", ", s2, "=", n2);
	}

	// 2. C++ std::filebuf / iostream interop: bind std::iostream to filebuf_file
	{
		fast_io::filebuf_file fbf(fast_io::io_temp);
		std::iostream stream(fbf.fb);
		io::println(fbf, "fast_io_line ", 101);
		stream << "iostream_line " << 202 << '\n';
		stream.flush();

		stream.seekg(0);
		fast_io::filebuf_io_observer fb_obs{fbf.fb};
		std::string k1, k2;
		int v1{}, v2{};
		io::scan(fb_obs, k1, v1, k2, v2);
		io::println("filebuf_bound: ", k1, "=", v1, ", ", k2, "=", v2);
	}

	// 3. Moving an opened filebuf_file into std::fstream + using filebuf_io_observer
	{
		fast_io::filebuf_file fbf(fast_io::io_temp);
		std::fstream fs;
		*fs.rdbuf() = std::move(*fbf.fb);
		fast_io::filebuf_io_observer obs{fs.rdbuf()};
		io::println(obs, "moved_ok ", 303);
		fs << "stream_tail " << 404 << '\n';
		fs.flush();

		fs.seekg(0);
		std::string a, b;
		int x{}, y{};
		io::scan(obs, a, x, b, y);
		io::println("filebuf_moved: ", a, "=", x, ", ", b, "=", y);
	}
}
</script>
<script type="text/x-code" data-lang="text" data-title="实际输出（标准输出）">
c_file: from_c_file=11, from_fprintf=22
filebuf_bound: fast_io_line=101, iostream_line=202
filebuf_moved: moved_ok=303, stream_tail=404
</script>

<div class="callout note">
  <p class="callout-title">想了解底层原理？</p>
  <p>想进一步了解 <code>fast_io</code> 如何把 <code>wine_file</code>、<code>nt_file</code>、<code>win32_file</code>、<code>posix_file</code>、<code>c_file</code> 与 <code>filebuf_file</code> 串联在六层文件架构中并直接访问内部缓冲指针，请参阅 <a href="#/device-layers">六层文件栈：Win32 / NT / POSIX / FILE*</a>。</p>
</div>
`
});
