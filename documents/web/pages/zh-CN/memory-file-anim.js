FIO.page('zh-CN', 'memory-file-anim', {
  title: '内存、文件与缓冲区动画',
  lead: '逐字节透视 fast_io 的 RAM 读写指针（obuffer_begin / obuffer_curr / obuffer_end 与 ibuffer_*）以及目标文件、区域内存的联动变化，直观展示系统调用刷新阈值、定位写入游标不变性、原子区域防越界与精确扫描消费计数。',
  badges: [
    { kind: 'info', text: 'RAM 指针 × 文件字节' },
    { kind: 'ok', text: '交互式字节级实验室' }
  ],
  html: String.raw`
<h2 id="buffer-pointers">1. 内部缓冲区指针推进（<code>begin</code> / <code>curr</code> / <code>end</code>）与惰性分配</h2>
<p>在 <code>fast_io</code> 中，缓冲流包装器（如 <code>obuf_file</code>、<code>ibuf_file</code> 与 <code>iobuf_file</code>，<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/io_buffer.h" data-line="25">io_buffer.h</a>）通过 <code>basic_io_buffer_pointers&lt;Char&gt;</code>（<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/mode.h" data-line="65">mode.h</a>）维护三个连续指针：</p>
<ul>
  <li><strong>惰性零分配初始化</strong>：刚构造时 <code>buffer_begin == buffer_curr == buffer_end == nullptr</code>（<code>cap = 0</code>），若从未发生读写则零堆内存分配。</li>
  <li><strong>输出 put 区（<code>obuffer_begin</code> / <code>obuffer_curr</code> / <code>obuffer_end</code>）</strong>：由 <code>basic_io_buffer_ref</code>（<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/output.h" data-line="274">output.h</a>）与 <code>obuffer_view</code>（<a class="src" data-src="include/fast_io_core_impl/buffer_view.h" data-line="269">buffer_view.h</a>）通过 ADL 暴露。只要 <code>end - curr</code> 空间足够，格式化直接写入内存 <code>*curr++</code>，期间系统调用计数保持为 <code>0</code>。</li>
  <li><strong>刷新阈值机制</strong>：当写入量超过剩余空间 <code>obuffer_end - obuffer_curr</code>（或 <code>curr == end</code>）时，<code>write_all_overflow_define</code> / <code>obuffer_minimum_size_flush_prepare_impl</code> 通过 <code>write</code> / <code>writev</code>（<code>scatter_write_all_bytes_decay_dispatch</code>）将 <code>[begin, curr)</code> 批量刷盘，推进内核文件游标 <span class="math">σ</span> 并将 <code>curr</code> 重置回 <code>begin</code>。</li>
  <li><strong>无缓冲路径对比（<code>print-unbuffered</code>）</strong>：裸设备 <code>native_file</code> 仅满足 <code>writable</code> 而无 <code>obuffer</code>。<code>print_freestanding</code> 通过 <code>print_reserve_define</code> 写入小型栈保留缓冲 <code>stack_buf</code> 后立即触发 <code>write</code> 系统调用，不在堆上驻留任何缓冲。</li>
</ul>

<h2 id="anim-buffered">2. 实验 1：缓冲输出指针与刷新阈值动画</h2>
<p>点击播放或单步步进，观察格式化字节如何在 8 字节 RAM 缓冲区内逐格推进 <code>obuffer_curr - obuffer_begin</code>，并在写满时批量刷盘推进文件游标 <span class="math">σ</span>。拖动<strong>缓冲区大小</strong>滑块或切换至 <code>print (无缓冲)</code> 可直接对比系统调用次数：</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"print-buffered","value":"FAST_IO=12345","bufSize":8}'></div>

<h2 id="anim-positioned">3. 实验 2：定位写入游标不变性与基准锚点（<code>pprint</code>）</h2>
<p>与流式写入不同，<a href="#/positioned">Positioned (P)</a> 操作（<code>io::pprint</code>、<code>io::pscan</code>）既可直接传整数，也可传 <code>mnp::beg</code>/<code>cur</code>/<code>end</code>（或 <code>(off, sdir)</code>），经 <code>emit_pprint_static_stack_fast_path</code>（<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="2691">region/impl.h</a>）下沉为 <code>pwrite</code>。下方实验中底层文件流游标 <span class="math">σ = 4</span> 全程纹丝不动，只有解析后锚点位置（如 <code>beg + 10</code>、<code>cur + 2</code>、<code>end - 6</code>）更新；输入越界偏移如 <code>beg - 1</code> 会在任何系统调用前触发校验拦截：</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"pprint","value":"PATCH","offset":10,"anchor":"beg","bufSize":16}'></div>

<h2 id="anim-region-scan">4. 实验 3 与 4：区域边界陷阱（<code>rprint</code>）与输入扫描（<code>scan</code>）</h2>
<p><a href="#/region">Region (R)</a> 端点（<code>oregion_view</code>，<a class="src" data-src="include/fast_io_core_impl/region_view.h" data-line="358">region_view.h</a>）<strong>不携带</strong> <code>curr_ptr</code>，仅支持 <code>mnp::beg</code> / <code>mnp::end</code>（<code>cur</code> 编译期拒绝），并严格受限于有限区间 <code>[0, region_size)</code>。在越界状态下（或对 <code>end</code> 输入正偏移）切换 <code>mnp::tx::atomic_record</code> 开关，即可直观对比 <code>bounded_region_output_sink</code>（<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="1111">impl.h</a>）的截断污染前缀与 <code>rprint_tx_endpoint_impl</code>（<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="1683">transactional/impl.h</a>）的零脏字节保障：</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"rprint","value":"DATA=98765","offset":8,"anchor":"beg","bufSize":16,"atomicRecord":true}'></div>

<p>在输入路径上，<code>io::scan</code> 在 <code>[ibuffer_begin, ibuffer_curr, ibuffer_end)</code>（<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/input.h" data-line="228">input.h</a>）内跳过前导空白、逐字解析整数并在尾部定界符<strong>之前</strong>精确停步。将<strong>扫描模型</strong>切换为 <code>P &middot; pscan</code>（支持 <code>beg</code>/<code>cur</code>/<code>end</code>）或 <code>R &middot; rscan</code>，可验证 <code>positioned_scan_stream::exact_cursor_offset()</code>（<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="983">region/impl.h</a>）只前进实际消费字节而非整个预读窗口长度：</p>
<div class="fio-widget" data-widget="memory-anim" data-config='{"mode":"scan","value":"  429 next","bufSize":16,"offset":0,"anchor":"beg"}'></div>

<h2 id="api-reference">5. 缓冲区访问接口与控件配置参考</h2>

<h3 id="api-buffer-cpos">5.1 输出/输入缓冲区指针 CPO（<code>obuffer_*</code>、<code>ibuffer_*</code>、<code>output_stream_buffer_flush</code>）</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 通过 ADL 作用于 fast_io::operations::output_stream_ref / input_stream_ref 返回的观察器
Char       *obuffer_begin(Ref out) noexcept;
Char       *obuffer_curr(Ref out) noexcept;
Char       *obuffer_end(Ref out) noexcept;
void        obuffer_set_curr(Ref out, Char *ptr) noexcept;

Char const *ibuffer_begin(Ref in) noexcept;
Char const *ibuffer_curr(Ref in) noexcept;
Char const *ibuffer_end(Ref in) noexcept;
void        ibuffer_set_curr(Ref in, Char const *ptr) noexcept;

// 显式刷新接口（include/fast_io_core_impl/operations/seek.h L982）
template <typename T>
inline constexpr void fast_io::operations::output_stream_buffer_flush(T &&t);
</script>
<div class="api-body">
  <p>头文件：<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/output.h" data-line="274">io_buffer/output.h</a>、<a class="src" data-src="include/fast_io_freestanding_impl/io_buffer/input.h" data-line="228">io_buffer/input.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/seek.h" data-line="982">seek.h</a>。供 <code>print_freestanding</code>、<code>scan_explicit</code> 以及诊断代码读取 <code>curr - begin</code>。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念</th><th>含义与合法取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td>out / in</td><td>规范化流观察器（<code>basic_io_buffer_ref</code>、<code>basic_*buffer_view_ref</code>）</td><td>经 <code>fast_io::operations::output_stream_ref(dev)</code> 或 <code>input_stream_ref(dev)</code> 获取。</td><td>首次读写前，<code>basic_io_buffer</code> 的三个内部指针均为 <code>nullptr</code>。</td></tr>
      <tr><td>ptr</td><td><code>Char*</code> / <code>Char const*</code></td><td>满足 <code>begin &le; ptr &le; end</code> 的新游标地址。</td><td><code>obuffer_set_curr</code> / <code>ibuffer_set_curr</code> 以 O(1) 提交缓冲进度。</td></tr>
      <tr><td>t (flush)</td><td><code>output_device</code></td><td>需要将 <code>[obuffer_begin, obuffer_curr)</code> 刷入底层句柄的缓冲流对象。</td><td><code>begin == curr</code> 时空操作；完成后重置 <code>curr = begin</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> 指针查询返回 <code>Char*</code> / <code>Char const*</code>（<code>noexcept</code>）；设置器与 <code>output_stream_buffer_flush</code> 返回 <code>void</code>。</div>
  <div class="throws"><strong>异常：</strong> 指针读写均为 <code>noexcept</code>；<code>output_stream_buffer_flush</code> 在底层写入失败时抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<h3 id="api-memory-anim-config">5.2 <code>memory-anim</code> <code>data-config</code> 与 <code>FIO_MEMORY_ANIM_PURE</code> 参考</h3>
<div class="api">
<script type="text/x-code" data-lang="json">
{
  "mode": "print-buffered",
  "value": "FAST_IO=12345",
  "bufSize": 8,
  "offset": 0,
  "anchor": "beg",
  "atomicRecord": true
}
</script>
<div class="api-body">
  <p>控件名：<code>memory-anim</code>（<a class="src" data-src="documents/web/assets/js/widgets/memory-anim.js" data-line="1">memory-anim.js</a>）。纯步进生成器导出于 <code>window.FIO_MEMORY_ANIM_PURE.buildMemoryAnimSteps(config)</code>。</p>
  <table class="params">
    <thead><tr><th>配置键</th><th>可选值</th><th>作用说明</th><th>默认值</th></tr></thead>
    <tbody>
      <tr><td>mode</td><td><code>"print-buffered"</code> | <code>"print-unbuffered"</code> | <code>"pprint"</code> | <code>"rprint"</code> | <code>"scan"</code></td><td>选择缓冲、无缓冲、定位、区域或扫描动画模式。</td><td><code>"print-buffered"</code></td></tr>
      <tr><td>value</td><td>字符串</td><td>格式化写入载荷（或在 <code>scan</code> 模式下作为模拟输入文本）。</td><td>按模式提供默认示例</td></tr>
      <tr><td>bufSize</td><td>整数 <code>4..32</code></td><td>设置 RAM 缓冲大小、栈保留上限、<code>region_size</code> 或扫描窗口容量。</td><td><code>8</code> 或 <code>16</code></td></tr>
      <tr><td>offset / anchor</td><td>有符号整数 + <code>"beg"</code> | <code>"cur"</code> | <code>"end"</code></td><td>用于 <code>pprint</code>、<code>rprint</code> 与 <code>pscan</code>/<code>rscan</code> 的显式偏移与基准位置（<code>region</code> 禁用 <code>cur</code>）。</td><td><code>0</code> / <code>"beg"</code></td></tr>
      <tr><td>atomicRecord</td><td>布尔值</td><td>在 <code>rprint</code> 模式下开启或关闭 <code>mnp::tx::atomic_record</code> 零污染保护。</td><td><code>true</code></td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>纯模型返回值：</strong> <code>{ steps, summary: { ok, error, flushes, syscalls, sigmaInitial, sigmaFinal, endOffset, dirtyBytes, consumed, parsedValue, finalCurrDelta } }</code>。</div>
  <div class="throws"><strong>模拟异常：</strong> 负 <code>pprint</code>/<code>pscan</code> 偏移报告 <code>neg_offset</code>；<code>rprint</code> 越界报告 <code>overflow</code>；解析失败报告 <code>invalid</code> / <code>end_of_file</code>。</div>
</div>
</div>

<h2 id="verified-cpp26">6. 实测编译的 C++26 程序（真实指针差值与文件偏移）</h2>
<p>以下程序已在 <code>g++ 15.2 -std=c++26 -O2 -I include -pthread</code> 下真实编译运行：通过实例化一个 8 字节 <code>basic_io_buffer</code>，实时打印 <code>obuffer_curr - obuffer_begin</code> 与内核文件偏移（<code>io_stream_seek_bytes</code>），并验证 <code>pprint</code> 游标不变性、<code>rprint</code> 原子/非原子越界行为以及 <code>scan</code> / <code>pscan</code> 精确消费计数：</p>
<script type="text/x-code" data-lang="cpp" data-title="实测缓冲区指针、pprint 游标不变性、rprint 越界与 scan 消费 (C++26)">
#include <cstddef>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace ops = fast_io::operations;
namespace mnp = fast_io::mnp;

using tiny_obuf_traits = fast_io::basic_io_buffer_traits<
    fast_io::buffer_mode::out, fast_io::native_global_allocator, void, char, 0u, 8u>;
using tiny_obuf = fast_io::basic_io_buffer<fast_io::native_io_observer, tiny_obuf_traits>;

static std::ptrdiff_t obuf_used(tiny_obuf &ob) noexcept
{
    auto ref = ops::output_stream_ref(ob);
    return fast_io::obuffer_curr(ref) - fast_io::obuffer_begin(ref);
}

static std::ptrdiff_t obuf_cap(tiny_obuf &ob) noexcept
{
    auto ref = ops::output_stream_ref(ob);
    return fast_io::obuffer_end(ref) - fast_io::obuffer_begin(ref);
}

int main()
{
    fast_io::native_file backing{fast_io::io_temp};
    {
        tiny_obuf ob{backing};
        io::println("init: used=", obuf_used(ob), " cap=", obuf_cap(ob),
                    " disk_pos=", ops::io_stream_seek_bytes(backing, 0, fast_io::seekdir::cur));
        io::print(ob, "ABC");
        io::println("after ABC: used=", obuf_used(ob), " cap=", obuf_cap(ob),
                    " disk_pos=", ops::io_stream_seek_bytes(backing, 0, fast_io::seekdir::cur));
        io::print(ob, "DEFG");
        io::println("after DEFG: used=", obuf_used(ob), " cap=", obuf_cap(ob),
                    " disk_pos=", ops::io_stream_seek_bytes(backing, 0, fast_io::seekdir::cur));
        io::print(ob, "HIJ");
        io::println("after HIJ (overflow flush): used=", obuf_used(ob), " cap=", obuf_cap(ob),
                    " disk_pos=", ops::io_stream_seek_bytes(backing, 0, fast_io::seekdir::cur));
        ops::output_stream_buffer_flush(ob);
        io::println("after flush: used=", obuf_used(ob), " cap=", obuf_cap(ob),
                    " disk_pos=", ops::io_stream_seek_bytes(backing, 0, fast_io::seekdir::cur));
    }

    char readback[16]{};
    ops::pread_all(backing, 0, readback, 10);
    io::println("disk_bytes=", std::string_view{readback, 10});

    fast_io::native_file pos_file{fast_io::io_temp};
    io::print(pos_file, "0123456789abcdef");
    ops::io_stream_seek_bytes(pos_file, 4, fast_io::seekdir::beg);
    auto sigma_before = ops::io_stream_seek_bytes(pos_file, 0, fast_io::seekdir::cur);
    auto end_off = io::pprint(pos_file, 10, "PATCH");
    auto sigma_after = ops::io_stream_seek_bytes(pos_file, 0, fast_io::seekdir::cur);
    char pos_buf[16]{};
    ops::pread_all(pos_file, 0, pos_buf, 16);
    io::println("pprint: sigma_before=", sigma_before, " sigma_after=", sigma_after,
                " end_off=", end_off, " file=", std::string_view{pos_buf, 16});

    char rbuf[12]{'#','#','#','#','#','#','#','#','#','#','#','#'};
    fast_io::oregion_view reg{rbuf, 12};
    auto r_ok = io::rprint(mnp::tx::atomic_record(reg), 2u, "OK=", 42);
    io::println("rprint ok: end=", r_ok, " mem=", std::string_view{rbuf, 12});
    bool atomic_threw = false;
    try { (void)io::rprint(mnp::tx::atomic_record(reg), 8u, "TOOLONG"); } catch (...) { atomic_threw = true; }
    io::println("rprint atomic overflow: threw=", atomic_threw, " mem=", std::string_view{rbuf, 12});
    bool raw_threw = false;
    try { (void)io::rprint(reg, 8u, "TOOLONG"); } catch (...) { raw_threw = true; }
    io::println("rprint raw overflow: threw=", raw_threw, " mem=", std::string_view{rbuf, 12});

    char const input_txt[] = "  429 next";
    fast_io::ibuffer_view ibv{input_txt, input_txt + 10};
    int parsed{};
    io::scan(ibv, parsed);
    auto ib_ref = ops::input_stream_ref(ibv);
    io::println("ibuffer scan: val=", parsed,
                " curr-begin=", fast_io::ibuffer_curr(ib_ref) - fast_io::ibuffer_begin(ib_ref),
                " rem=", std::string_view{fast_io::ibuffer_curr(ib_ref), fast_io::ibuffer_end(ib_ref)});

    fast_io::native_file scan_file{fast_io::io_temp};
    io::print(scan_file, std::string_view{input_txt, 10});
    ops::io_stream_seek_bytes(scan_file, 2, fast_io::seekdir::beg);
    int pval{};
    auto pend = io::pscan(scan_file, 0, pval);
    io::println("pscan: val=", pval, " next_off=", pend,
                " sigma_unchanged=", ops::io_stream_seek_bytes(scan_file, 0, fast_io::seekdir::cur));
}
</script>
<script type="text/x-code" data-lang="sh" data-title="实测输出 stdout (g++ 15.2 -std=c++26 -O2)">
init: used=0 cap=0 disk_pos=0
after ABC: used=3 cap=8 disk_pos=0
after DEFG: used=7 cap=8 disk_pos=0
after HIJ (overflow flush): used=3 cap=8 disk_pos=7
after flush: used=0 cap=8 disk_pos=10
disk_bytes=ABCDEFGHIJ
pprint: sigma_before=4 sigma_after=4 end_off=15 file=0123456789PATCHf
rprint ok: end=7 mem=##OK=42#####
rprint atomic overflow: threw=1 mem=##OK=42#####
rprint raw overflow: threw=1 mem=##OK=42#TOOL
ibuffer scan: val=429 curr-begin=5 rem= next
pscan: val=429 next_off=5 sigma_unchanged=2
</script>
`
});
