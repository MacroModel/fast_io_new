FIO.page('en', 'tut-files', {
  title: 'Opening & Managing Files',
  lead: 'Open buffered or direct OS files with obuf_file, ibuf_file, iobuf_file, and native_file, combine fast_io::open_mode flags, create auto-deleted fast_io::io_temp files, manage sizes and permissions, and traverse directories safely via at().',
  badges: [
    { text: 'User Guide', kind: 'ok' },
    { text: 'Files & Directories', kind: 'info' }
  ],
  html: String.raw`
<h2 id="opening-files">1. Choosing a File Handle Type</h2>
<p><code>fast_io</code> separates buffered file streams from direct, unbuffered OS handles. Include <code>&lt;fast_io.h&gt;</code> and <code>&lt;fast_io_device.h&gt;</code> (and always place <code>&lt;string&gt;</code> / <code>&lt;string_view&gt;</code> before <code>&lt;fast_io.h&gt;</code> when using standard strings), then pick the wrapper that matches how you read or write:</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Type</th><th>Buffering</th><th>Best Used For</th><th>Cursor &amp; Ownership</th></tr></thead>
  <tbody>
    <tr><td><code>fast_io::obuf_file</code></td><td>Buffered output (RAM buffer)</td><td>Sequential logging, reports, formatted text or bulk writes</td><td>Owns OS handle; flushes automatically on buffer full, <code>.close()</code>, or destruction.</td></tr>
    <tr><td><code>fast_io::ibuf_file</code></td><td>Buffered input (RAM buffer)</td><td>Line-by-line parsing, tokenized <code>io::scan</code>, high-throughput sequential reads</td><td>Owns OS handle; prefetches blocks in RAM to minimize syscalls.</td></tr>
    <tr><td><code>fast_io::iobuf_file</code></td><td>Buffered input + output</td><td>Read/write scratch files and <code>io_temp</code> work files</td><td>Flush and rewind the inner <code>.handle</code> when switching from writing to reading.</td></tr>
    <tr><td><code>fast_io::native_file</code></td><td>Unbuffered (direct syscalls)</td><td>Random access (<code>pprint</code> / <code>pscan</code>), bounded file regions, minimal latency</td><td>Owns POSIX fd or Win32/NT handle directly with zero intermediate buffering.</td></tr>
  </tbody>
</table>
</div>

<div class="api">
<script type="text/x-code" data-lang="cpp">
// Open by path (defaults: ibuf_file -> open_mode::in, obuf_file -> open_mode::out)
fast_io::obuf_file out(Path const &path, fast_io::open_mode om = fast_io::open_mode::out,
                       fast_io::perms pm = static_cast<fast_io::perms>(436));
fast_io::ibuf_file in(Path const &path, fast_io::open_mode om = fast_io::open_mode::in,
                      fast_io::perms pm = static_cast<fast_io::perms>(436));
fast_io::native_file raw(Path const &path, fast_io::open_mode om,
                         fast_io::perms pm = static_cast<fast_io::perms>(436));

// Directory-relative open and automatic temporary files
fast_io::obuf_file at_out(fast_io::at(dir), Path const &rel, fast_io::open_mode om = fast_io::open_mode::out,
                          fast_io::perms pm = static_cast<fast_io::perms>(436));
fast_io::iobuf_file tmp(fast_io::io_temp);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>path</code> / <code>rel</code></td><td>Path string / view</td><td>Filesystem path (<code>char const *</code>, <code>std::string_view</code>, <code>u8</code>/<code>u16</code>/<code>u32</code> strings, or <code>mnp::os_c_str</code>).</td><td><code>rel</code> is resolved relative to the opened <code>dir_file</code> handle via OS <code>*at</code> calls.</td></tr>
      <tr><td><code>om</code></td><td><code>fast_io::open_mode</code></td><td>Bitmask built with <code>|</code> from flags such as <code>in</code>, <code>out</code>, <code>app</code>, <code>trunc</code>, <code>excl</code>, <code>creat</code>.</td><td><code>obuf_file</code> defaults to <code>out</code>; <code>ibuf_file</code> defaults to <code>in</code>; <code>native_file</code> accepts explicit flags.</td></tr>
      <tr><td><code>pm</code></td><td><code>fast_io::perms</code></td><td>POSIX file creation permissions when creating a new file (e.g., <code>perms::owner_read | perms::owner_write</code>).</td><td>Default value <code>436</code> (octal <code>0664</code>) is masked by the process <code>umask</code>.</td></tr>
      <tr><td><code>fast_io::at(dir)</code></td><td>Directory anchor</td><td>Wraps an open <code>fast_io::dir_file</code> (or use <code>fast_io::at_fdcwd()</code> for the working directory).</td><td>Avoids path-concatenation races when opening files inside a target folder.</td></tr>
      <tr><td><code>fast_io::io_temp</code></td><td>Tag constant</td><td>Requests an anonymous OS temporary file that is unlinked automatically when closed.</td><td>Available on <code>native_file</code>, <code>iobuf_file</code>, <code>obuf_file</code>, and <code>c_file</code>.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> Constructs an owning RAII file handle; call <code>.close()</code> explicitly to check close errors early, or let destruction close it automatically.</div>
  <div class="throws"><strong>Throws:</strong> Throws <code>fast_io::error</code> on OS open errors (for example, missing file or <code>File exists</code> under <code>open_mode::excl</code>).</div>
</div>
</div>

<h2 id="open-mode-flags">2. Combining <code>fast_io::open_mode</code> Flags</h2>
<p><code>fast_io::open_mode</code> uses a portable bitmask across POSIX and Windows. Every native file opens in binary mode by default (there is no separate <code>binary</code> flag; pass <code>open_mode::text</code> only if you explicitly want line-ending translation on layers that support text mode).</p>
<div class="table-wrap">
<table>
  <thead><tr><th>Flag</th><th>Meaning</th><th>Typical Pairing &amp; Behavior</th></tr></thead>
  <tbody>
    <tr><td><code>open_mode::in</code></td><td>Open for reading</td><td>Default for <code>ibuf_file</code>; combine with <code>out</code> for read/write access without truncating.</td></tr>
    <tr><td><code>open_mode::out</code></td><td>Open for writing</td><td>Creates the file if missing (when writing) unless disabled; combine with <code>trunc</code> to overwrite existing data.</td></tr>
    <tr><td><code>open_mode::app</code></td><td>Append mode</td><td>Seeks to end of file before writes so logs never overwrite earlier records.</td></tr>
    <tr><td><code>open_mode::trunc</code></td><td>Truncate existing file</td><td>Shrinks an existing file to 0 bytes upon opening with <code>out</code>.</td></tr>
    <tr><td><code>open_mode::excl</code> / <code>noreplace</code></td><td>Fail if file already exists</td><td>Safe atomic lock/output creation when paired with <code>out</code> (and/or <code>creat</code>). Throws <code>File exists</code> on collision.</td></tr>
    <tr><td><code>open_mode::creat</code></td><td>Create if absent</td><td>Explicit POSIX <code>O_CREAT</code> behavior when opening with custom mode combinations.</td></tr>
    <tr><td><code>open_mode::directory</code></td><td>Open directory only</td><td>Fails unless the path resolves to a directory (used internally by <code>dir_file</code>).</td></tr>
    <tr><td><code>open_mode::direct</code> / <code>sync</code> / <code>dsync</code></td><td>Cache &amp; durability hints</td><td>Requests direct OS I/O (<code>O_DIRECT</code>) or synchronous data/metadata flushes (<code>O_SYNC</code> / <code>O_DSYNC</code>).</td></tr>
    <tr><td><code>open_mode::follow</code> / <code>inherit</code></td><td>Symlinks &amp; child FDs</td><td>Allows following symbolic links (<code>follow</code>) or preserving handle inheritance across child processes (<code>inherit</code>).</td></tr>
    <tr><td><code>open_mode::temporary</code> / <code>text</code></td><td>Temp or text mode</td><td><code>temporary</code> requests OS anonymous temp storage; <code>text</code> disables default binary mode on text-capable wrappers.</td></tr>
  </tbody>
</table>
</div>

<h2 id="size-truncate-temp">3. File Size, Truncation, Status &amp; <code>io_temp</code></h2>
<p>Query metadata directly from an open handle without re-opening the path, resize files cleanly with <code>fast_io::truncate</code>, and use <code>fast_io::io_temp</code> whenever you need scratch storage that cleans itself up even on exceptions.</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
auto sz = fast_io::file_size(nf);
auto st = fast_io::status(nf);           // st.size, st.perm, ...
fast_io::truncate(nf, new_size);         // shrink or extend file to new_size bytes
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>nf</code></td><td>Open file handle / observer</td><td>An open handle such as <code>native_file</code> or <code>posix_io_observer</code>.</td><td>If querying a buffered <code>obuf_file</code>, flush or close it first so buffered bytes reach the OS handle.</td></tr>
      <tr><td><code>new_size</code></td><td>Byte count (unsigned integer)</td><td>Target file length in bytes (e.g., <code>9</code> or <code>4096</code>).</td><td>Truncates trailing bytes when smaller, or zero-extends sparse bytes when larger.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>file_size</code> returns the file length in bytes; <code>status</code> returns a metadata struct carrying fields such as <code>st.size</code> and <code>st.perm</code>; <code>truncate</code> returns <code>void</code>.</div>
  <div class="throws"><strong>Throws:</strong> Throws <code>fast_io::error</code> if the OS metadata or resize syscall fails.</div>
</div>
</div>

<div class="callout tip">
  <p class="callout-title">Buffered writes &amp; metadata</p>
  <p>Writes sent to <code>obuf_file</code> or <code>iobuf_file</code> stay in RAM until the buffer fills, flushes, or closes. When switching an <code>iobuf_file</code> (including <code>iobuf_file(io_temp)</code>) from writing to reading, flush it with <code>fast_io::operations::output_stream_buffer_flush(tmp)</code> and rewind <code>tmp.handle</code> before calling <code>io::scan</code>.</p>
</div>

<h2 id="directories-at">4. Safe Directory Operations &amp; Traversal (<code>dir_file</code>, <code>at()</code>)</h2>
<p>Instead of gluing path strings together by hand, open a folder once with <code>fast_io::dir_file</code> and pass <code>fast_io::at(df)</code> to directory functions: <code>native_mkdirat</code>, <code>native_fchmodat</code>, <code>native_fstatat</code>, <code>native_unlinkat</code>, and directory range iterators <code>current(at(df))</code> (single level) and <code>recursive(at(df))</code> (all nested entries).</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
fast_io::dir_file df(dir_path);

fast_io::native_mkdirat(dir_at, name);
fast_io::native_fchmodat(dir_at, name, new_perms);
auto fst = fast_io::native_fstatat(dir_at, name);
fast_io::native_unlinkat(dir_at, name, flags); // omit flags for files; posix_at_flags::removedir for folders

for (auto const &ent : current(fast_io::at(df))) { /* is_dot(ent), type(ent), u8filename(ent) */ }
for (auto const &ent : recursive(fast_io::at(df))) { /* walks subdirectories automatically */ }
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>Parameter</th><th>Kind</th><th>Meaning &amp; Valid Values</th><th>Notes</th></tr></thead>
    <tbody>
      <tr><td><code>dir_path</code></td><td>Path string / view</td><td>Existing folder path opened by <code>dir_file</code>.</td><td>Can itself be opened relative to another directory via <code>dir_file sub(at(df), "sub")</code>.</td></tr>
      <tr><td><code>dir_at</code></td><td>Directory anchor</td><td><code>fast_io::at(df)</code> for a <code>dir_file</code>, or <code>fast_io::at_fdcwd()</code> for the current working directory.</td><td>All relative paths in <code>*at</code> functions resolve relative to this handle.</td></tr>
      <tr><td><code>name</code></td><td>Relative entry name</td><td>Child file or directory name (or relative sub-path) inside <code>dir_at</code>.</td><td>Use <code>mnp::code_cvt(u8filename(ent))</code> when printing directory entry names cleanly.</td></tr>
      <tr><td><code>new_perms</code></td><td><code>fast_io::perms</code></td><td>Permission mask such as <code>perms::owner_read | perms::owner_write | perms::group_read</code>.</td><td>Applies directly without race conditions on parent directory renames.</td></tr>
      <tr><td><code>flags</code></td><td><code>fast_io::posix_at_flags</code></td><td>Optional flags for <code>native_unlinkat</code>; pass <code>fast_io::posix_at_flags::removedir</code> when removing an empty directory.</td><td>Omit for regular files and symbolic links.</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>Returns:</strong> <code>native_fstatat</code> returns a status object (<code>fst.perm</code>, <code>fst.size</code>); <code>current</code> / <code>recursive</code> yield iterable ranges of directory entries where <code>is_dot(ent)</code> detects <code>.</code> / <code>..</code>, <code>type(ent)</code> compares against <code>file_type::directory</code>, and <code>u8filename(ent)</code> returns a UTF-8 view.</div>
  <div class="throws"><strong>Throws:</strong> Throws <code>fast_io::error</code> if creating, modifying, stating, opening, or unlinking a directory entry fails.</div>
</div>
</div>

<h2 id="compiled-example">5. Complete Compiled Example</h2>
<p>Compiled and executed with <code>g++ -std=c++26 -O2 -I include -pthread</code>:</p>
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
<script type="text/x-code" data-lang="text" data-title="Observed output (stdout)">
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
  <p class="callout-title">Want to know how it works?</p>
  <p>Next up in the User Guide: <a href="#/tut-positioned">Positioned Access &amp; Anchors</a> and <a href="#/buffers">Buffered Files &amp; Streams</a>. Curious how <code>obuf_file</code> layers over <code>native_file</code>, POSIX descriptors, and Win32/NT handles under the hood? See <a href="#/device-layers">File &amp; Device Stack Layers</a>.</p>
</div>
`
});
