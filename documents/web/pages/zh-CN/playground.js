FIO.page('zh-CN', 'playground', {
  title: 'SRP 与概念交互沙盒',
  lead: '自由组合 fast_io 操作数、格式操纵器（mnp::hex、mnp::fixed、mnp::left）、Stream/Positioned/Region 端点与异步/并行/事务指示器，实时观察 CDP 概念判定、C++26 代码生成、执行轨迹、字节网格与精确返回值。',
  badges: [
    { kind: 'info', text: '全栈 CDP + SRP' },
    { kind: 'ok', text: '5 面板实时联动' }
  ],
  html: String.raw`
<h2 id="interactive-sandbox">1. 全栈 CDP 与 SRP 交互式沙盒</h2>
<p>本沙盒完整串联了 <a href="#/architecture">面向概念实例化编程 (CDP)</a> 与 <strong>S &middot; P &middot; R</strong> 三种访问语义的编译期与运行期链路。您可以点击顶部的预设场景，或自行编辑参数值、格式操纵器、目标设备、缓冲区/区域容量、偏移量以及正交 <a href="#/composition">执行指示器</a>（<code>mnp::async</code>、<code>mnp::parallel</code>、<code>mnp::tx::*</code>），实时观察以下五个同步面板：</p>
<ul>
  <li><strong>面板 1 &mdash; CDP 概念分类</strong>：判定每个操作数的概念（<code>reserve_printable</code>、<code>dynamic_reserve_printable</code>、<code>scatter_printable</code>、<code>contiguous_scannable</code>）、端点设备概念（<code>stream_output_device</code>、<code>positioned_byte_output_device</code>、<code>region_byte_output_device</code>）以及规范化后的包装器类型；若设备与模型不匹配，立即给出静态约束诊断。</li>
  <li><strong>面板 2 &mdash; 实时 C++26 代码生成</strong>：使用精确的 <code>fast_io::io</code>、<code>fast_io::mnp</code>、<code>fast_io::parallel</code> 与 <code>fast_io::async</code> 接口生成完整代码并高亮当前执行行。</li>
  <li><strong>面板 3 &mdash; 分步执行追踪</strong>：依次展示编译期概念规范化、工作窃取线程池分片与前缀和、越界与对齐前置检查、异步观察点 <span class="math">(P, &lt;)</span> 与持久化屏障。</li>
  <li><strong>面板 4 &mdash; 内存与文件字节网格</strong>：直观呈现实际格式化的 UTF-8/ASCII 字节与精确偏移，对比 <code>mnp::tx::atomic_record</code> 的零脏字节回滚与无保护边界截断。</li>
  <li><strong>面板 5 &mdash; 精确 C++ 返回值</strong>：展示静态返回类型（<code>void</code>、<code>intfpos_t</code>、<code>std::size_t</code>、<code>std::string</code>、<code>fast_io::transmit_result</code> 或 <code>async::task&lt;R&gt;</code>）以及运行期返回值或抛出的异常。</li>
</ul>
<div class="fio-widget" data-widget="playground" data-config='{"preset":"region-parallel-atomic"}'></div>

<h2 id="guided-scenarios">2. 典型组合导览（SRP × 四大操作 × 三指示器）</h2>
<p>使用沙盒顶部的预设按钮，或手动调节下方参数，逐一验证 <code>fast_io</code> 设计矩阵的关键性质：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>预设标识</th><th>模型与操作</th><th>端点与格式操纵器</th><th>执行指示器</th><th>核心验证结论</th></tr></thead>
  <tbody>
    <tr><td><code>stream-print</code></td><td><code>S</code> &middot; <code>print</code></td><td><code>obuf_file</code>，<code>"id="</code> + <code>mnp::hex(255)</code></td><td>无（同步零开销快路径）</td><td><code>reserve_printable</code> 直接写入 RAM <code>obuffer</code>（<code>"id=ff"</code>），游标 <span class="math">σ = 5</span>，返回 <code>void</code>。</td></tr>
    <tr><td><code>positioned-async-dsync</code></td><td><code>P</code> &middot; <code>print</code></td><td><code>native_file</code>，<code>offset = 4</code>，<code>"WAL="</code> + <code>mnp::hexupper(4096)</code></td><td><code>mnp::async</code> + <code>mnp::tx::dsync</code></td><td>返回 <code>async::task&lt;intfpos_t&gt;</code>；经 <span class="math">(P, &lt;)</span> 异步环携带 <code>RWF_DSYNC</code> 落盘后 <code>.get()</code> 返回 <code>12</code>，底层 <span class="math">σ</span> 不变。</td></tr>
    <tr><td><code>region-parallel-atomic</code></td><td><code>R</code> &middot; <code>print</code></td><td><code>oregion_view</code> (24 B)，<code>mnp::left("NODE=", 8, '_')</code> + <code>mnp::fixed(3.14159, 2)</code></td><td><code>mnp::parallel(pool)</code> + <code>mnp::tx::atomic_record</code></td><td><code>dynamic_reserve_printable</code> 操作数由线程池分片并按前缀和写入 <code>[0..12)</code>；容量不足时原子回滚（0 脏字节）。</td></tr>
    <tr><td><code>scan-parse</code></td><td><code>P</code> &middot; <code>scan</code></td><td><code>native_file</code>，<code>offset = 2</code>，<code>mnp::hex0x_get(val)</code> 解析 <code>"  0x2a next"</code></td><td>同步 <code>positioned_scan_stream</code></td><td>内部滑窗预读后按精确消费字节返回 <code>6</code>（<code>val = 42</code>），绝不吞掉后续空格且 <span class="math">σ</span> 不变。</td></tr>
    <tr><td><code>to-string</code></td><td>值域 &middot; <code>to</code></td><td><code>std::string</code> 目标，<code>"0x"</code> + <code>mnp::hexupper(255)</code></td><td>无（纯值域转换）</td><td>纯内存构造 <code>"0xFF"</code>；若输入含空格，对比可见 <code>io::to&lt;std::string&gt;</code> 按空白分词而 <code>concat_std</code> 保留完整文本。</td></tr>
    <tr><td><code>transmit-sr</code></td><td><code>S &rarr; R</code> &middot; <code>transmit</code></td><td><code>ibuffer_view</code> &rarr; <code>oregion_view</code> (24 B)，<code>offset = 4</code></td><td><code>mnp::tx::atomic_record</code></td><td><code>io::srtransmit</code> 直接将 16 字节传入 <code>[4, 20)</code> 并返回 <code>transmit_result{16}</code>；若区域不足 20 B 则原子中止。</td></tr>
  </tbody>
</table>
</div>

<h2 id="concept-manipulators">3. 参数概念分类与操纵器派发</h2>
<p>传给 <code>io::print</code>、<code>io::pprint</code>、<code>io::rprint</code>、<code>io::to</code> 或 <code>concat_std</code> 的每个实参都会在编译期通过 <a class="src" data-src="include/fast_io_core_impl/concepts/operation.h" data-line="511">operation.h</a> 中的概念网络完成精确分派：</p>
<ul>
  <li><strong><code>reserve_printable&lt;Char, T&gt;</code></strong>：通过单参 <code>print_reserve_size(io_reserve_type&lt;Char, T&gt;)</code> 提供编译期静态上界（整数、<code>mnp::hex</code>、<code>mnp::hexupper</code>、单参 <code>mnp::fixed(x)</code>），支持 <code>pprint</code> 栈快速路径与 <code>rprint</code> 零拷贝直写。</li>
  <li><strong><code>dynamic_reserve_printable&lt;Char, T&gt;</code></strong>：通过双参 <code>print_reserve_size(tag, val)</code> 在运行期依据字段参数计算精确上界（如带宽度 <code>mnp::left(s, width, fill)</code> <a class="src" data-src="include/fast_io_core_impl/manipulators/width.h" data-line="1548">width.h</a> 与带精度 <code>mnp::fixed(x, prec)</code> <a class="src" data-src="include/fast_io_unit/floating/impl.h" data-line="3340">floating/impl.h</a>）。</li>
  <li><strong><code>scatter_printable&lt;Char, T&gt;</code> 与 <code>compiler_constant_printable</code></strong>：直接暴露只读指针与长度（如 <code>std::string_view</code> 与字符串字面量），免去格式化中转拷贝。</li>
  <li><strong><code>contiguous_scannable</code> 与 <code>context_scannable</code></strong>：支撑 <code>io::scan</code>、<code>io::pscan</code>、<code>io::rscan</code> 与 <code>io::to&lt;T&gt;</code>，覆盖 <code>int</code>、<code>mnp::hex_get</code>、<code>mnp::hex0x_get</code>（<a class="src" data-src="include/fast_io_core_impl/integers/sto/sto_contiguous.h" data-line="6155">sto_contiguous.h</a>）及按空白分词的 <code>std::string</code>。</li>
</ul>

<h2 id="api-reference">4. API、参数与沙盒配置参考</h2>

<h3 id="api-facade-matrix">4.1 核心 SRP 门面接口（<code>print</code> / <code>scan</code> / <code>to</code> / <code>transmit</code>）</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// Stream (S), Positioned (P), Region (R), Value (V), and Cross-Model Transfer
void               fast_io::io::print(OutS &&out, Args &&...args);
fast_io::intfpos_t fast_io::io::pprint(OutP &&out, Pos pos /* or Off off, Anchor sdir */, Args &&...args);
std::size_t        fast_io::io::rprint(OutR &&out, Pos pos /* or Off off, Anchor sdir */, Args &&...args);

void               fast_io::io::scan(InS &&in, Targets &&...targets);
fast_io::intfpos_t fast_io::io::pscan(InP &&in, Pos pos /* or Off off, Anchor sdir */, Targets &&...targets);
std::size_t        fast_io::io::rscan(InR &&in, Pos pos /* or Off off, Anchor sdir */, Targets &&...targets);

T                  fast_io::io::to<T>(Args &&...args);
std::string        fast_io::concat_std(Args &&...args);
transmit_result    fast_io::io::srtransmit(InS &&in, OutR &&out, Pos out_pos = 0u /* or Off, Anchor */);
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::io</code>（<code>concat_std</code> 位于 <code>fast_io</code>）。源码位置：<a class="src" data-src="include/fast_io_legacy_impl/io.h" data-line="81">io.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="4505">region/impl.h</a>、<a class="src" data-src="include/fast_io_core_impl/to.h" data-line="2837">to.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="939">models.h</a>。若任一端点包裹了 <code>mnp::async</code>，返回类型将自动提升为 <code>fast_io::async::task&lt;R&gt;</code>。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念</th><th>含义与合法取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td>out / in</td><td><code>stream_*</code> / <code>positioned_byte_*</code> / <code>region_byte_*</code></td><td>符合对应 S/P/R 模型概念的端点，可正交叠加 <code>mnp::async</code>、<code>mnp::parallel</code> 与 <code>mnp::tx::*</code>。</td><td>设备与模型不匹配时在编译期由概念约束拦截。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> 或 <code>(Off, Anchor)</code></td><td>显式坐标：定位模型支持 <code>beg</code>/<code>cur</code>/<code>end</code>（解析后 &ge; 0）；区域模型仅支持 <code>beg</code>/<code>end</code>（<code>mnp::cur</code> 编译期拒绝）。</td><td>绝不会修改底层流式句柄的寻址游标 <span class="math">σ</span>。</td></tr>
      <tr><td>args... / targets...</td><td><code>printable</code> / <code>scannable</code></td><td>操作数或格式操纵器（<code>mnp::hex</code>、<code>mnp::hexupper</code>、<code>mnp::fixed</code>、<code>mnp::left</code>、<code>mnp::hex_get</code>、<code>mnp::hex0x_get</code>）。</td><td>所有模型均保持严格从左到右的处理顺序。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> <code>void</code>（S）、<code>fast_io::intfpos_t</code>（P）、<code>std::size_t</code>（R）、<code>T</code> / <code>std::string</code>（<code>to</code>/<code>concat_std</code>）或 <code>fast_io::transmit_result</code>（<code>*transmit</code>）。</div>
  <div class="throws"><strong>异常：</strong> <code>parse_code::invalid</code>（负解析坐标或语法错误）、<code>parse_code::overflow</code>（R 区域溢出或数值溢出）、<code>parse_code::end_of_file</code>（扫描提前遇 EOF）或系统级 <code>fast_io::error</code>（如 <code>R end(+n)</code>）。</div>
</div>
</div>

<h3 id="api-widget-config">4.2 沙盒控件 <code>data-config</code> 与预设配置参考</h3>
<div class="api">
<script type="text/x-code" data-lang="json">
{
  "preset": "region-parallel-atomic",
  "model": "region",
  "op": "print",
  "device": "oregion_view",
  "bufCap": 24,
  "offset": 0,
  "anchor": "beg",
  "parallel": true,
  "poolSize": 4,
  "txAtomic": true
}
</script>
<div class="api-body">
  <p>控件名：<code>playground</code>（<a class="src" data-src="documents/web/assets/js/widgets/playground.js" data-line="1">playground.js</a>）。纯逻辑函数导出于 <code>window.FIO_PLAYGROUND_PURE</code>（<code>classify</code>、<code>codegen</code>、<code>simulate</code>、<code>formatArgValue</code>）。</p>
  <table class="params">
    <thead><tr><th>配置键</th><th>可选值</th><th>作用说明</th><th>默认值</th></tr></thead>
    <tbody>
      <tr><td>preset</td><td><code>stream-print</code>、<code>positioned-async-dsync</code>、<code>region-parallel-atomic</code>、<code>scan-parse</code>、<code>to-string</code>、<code>transmit-sr</code></td><td>一键加载完整的端到端预设配置并同步更新 5 个面板。</td><td><code>"region-parallel-atomic"</code></td></tr>
      <tr><td>model / dstModel</td><td><code>"stream"</code> | <code>"positioned"</code> | <code>"region"</code></td><td>主操作访问语义（<code>transmit</code> 模式下 <code>dstModel</code> 指定目标端模型）。</td><td><code>"region"</code></td></tr>
      <tr><td>op</td><td><code>"print"</code> | <code>"scan"</code> | <code>"to"</code> | <code>"transmit"</code></td><td>选择四大基础操作之一。</td><td><code>"print"</code></td></tr>
      <tr><td>device</td><td><code>"obuf_file"</code> | <code>"native_file"</code> | <code>"oregion_view"</code> | <code>"std::string"</code></td><td>供 CDP 分类器校验的具体设备或值容器类型。</td><td><code>"oregion_view"</code></td></tr>
      <tr><td>offset / anchor</td><td>有符号整数 + <code>"beg"</code> | <code>"cur"</code> | <code>"end"</code></td><td>通过 <code>mnp::beg</code>/<code>cur</code>/<code>end</code> 传递的偏移与基准（<code>region</code> 禁用 <code>cur</code>）。</td><td><code>0</code> / <code>"beg"</code></td></tr>
      <tr><td>async / parallel / tx*</td><td>布尔值 + <code>poolSize</code> (1..16) + <code>txDurability</code></td><td>控制 <code>mnp::async</code>、<code>mnp::parallel</code>、<code>tx::atomic_record</code>、<code>tx::torn_safe</code> 与持久化屏障。</td><td>随预设而定</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>纯函数导出：</strong> <code>FIO_PLAYGROUND_PURE.classify(cfg)</code>、<code>codegen(cfg)</code> 与 <code>simulate(cfg)</code> 可在无浏览器 Node VM 中独立运行测试。</div>
  <div class="throws"><strong>约束提示：</strong> 选择不兼容的设备/模型或给 <code>hex</code>/<code>fixed</code> 传入非法文本时，将返回 <code>compatible = false</code> 的明确概念诊断。</div>
</div>
</div>

<h2 id="verified-cpp26">5. 实测编译的 C++26 全场景验证程序</h2>
<p>以下程序集成了沙盒中的多组预设，已通过 <code>g++ 15.2 -std=c++26 -O2 -I include -pthread</code> 编译运行，实际输出与沙盒模拟完全吻合：</p>
<script type="text/x-code" data-lang="cpp" data-title="实测验证多场景预设 (g++ 15.2 -std=c++26)">
#include <cstddef>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace par = fast_io::parallel;

int main()
{
    fast_io::native_file nf{fast_io::io_temp};
    auto p2 = io::pprint(mnp::async(mnp::tx::dsync(nf)), 4, "WAL=", mnp::hexupper(4096)).get();
    io::println("p2 end_off=", p2);

    par::work_stealing_pool pool{4};
    char buf[24]{};
    fast_io::oregion_view reg{buf, sizeof(buf)};
    auto p3 = io::rprint(mnp::parallel(pool, mnp::tx::atomic_record(reg)), 0u,
                         mnp::left("NODE=", 8, '_'), mnp::fixed(3.14159, 2));
    io::println("p3 end_off=", p3, " data=", std::string_view{buf, p3});

    fast_io::native_file sf{fast_io::io_temp};
    io::print(sf, "  0x2a next");
    std::uint_least32_t x{};
    auto p4 = io::pscan(sf, 2, mnp::hex0x_get(x));
    io::println("p4 x=", x, " next_off=", p4);

    auto p5 = io::to<std::string>("0x", mnp::hexupper(255));
    io::println("p5 s=", p5);

    char const src[] = "STREAM_TO_REGION";
    fast_io::ibuffer_view in_s{src, src + 16};
    char dst[24]{};
    fast_io::oregion_view out_r{dst, sizeof(dst)};
    auto p6 = io::srtransmit(in_s, mnp::tx::atomic_record(out_r), 4u);
    io::println("p6 transmitted=", p6.transmitted);
}
</script>
<script type="text/x-code" data-lang="sh" data-title="实测输出 stdout (g++ 15.2 -std=c++26 -O2)">
p2 end_off=12
p3 end_off=12 data=NODE=___3.14
p4 x=42 next_off=6
p5 s=0xFF
p6 transmitted=16
</script>
<p>继续前往 <a href="#/memory-file-anim">内存、文件与缓冲区动画实验室</a>，逐字节单步追踪 RAM 指针与磁盘/区域内容的变化过程。</p>
`
});
