FIO.page('zh-CN', 'transmit', {
  title: 'transmit：跨模型 9 路传输',
  lead: '无需经过中间用户态缓冲区，即可在 Stream（S）、Positioned（P）与 Region（R）三种 I/O 模型的任意组合之间直接传输数据；统一采用“输入在前、输出在后”的参数顺序，并提供 _some / _all 限量重载及透明的 async / parallel 调度。',
  badges: [
    { kind: 'info', text: '3 × 3 = 9 种模型组合' },
    { kind: 'ok', text: 'transmit / _some / _all' }
  ],
  html: String.raw`
<div class="callout note"><strong>在业务代码中使用 fast_io？</strong>请先查阅用户指南：<a href="#/tut-copy">在设备之间高速拷贝</a></div>
<h2 id="overview">1. 跨模型数据传输架构</h2>
<p><code>fast_io::io</code> 不会强迫所有拷贝都先经过带缓冲的流或用户态临时容器，而是在三大 I/O 模型（<a href="#/architecture">系统架构</a>）之间直接提供完整的 <strong>3 × 3 传输矩阵</strong>：</p>
<ul>
  <li><strong>Stream（<code>S</code>）</strong>：顺序前向游标（<code>stream_input_device</code> / <code>stream_output_device</code>）。支持直到 EOF 的零额外分配 <code>transmit</code>、至多 <code>bytes</code> 字节的 <code>transmit_some</code>，以及精确要求 <code>bytes</code> 字节的 <code>transmit_all</code>。</li>
  <li><strong>Positioned（<code>P</code>）</strong>：使用有符号文件偏移 <code>intfpos_t</code>（<code>positioned_byte_input_device</code> / <code>positioned_byte_output_device</code>），直接通过系统调用级定位读写传输，不修改内核文件偏移游标。</li>
  <li><strong>Region（<code>R</code>）</strong>：在有界内存或 mmap 窗口内使用 <code>std::size_t</code> 偏移寻址（<code>region_byte_input_device</code> / <code>region_byte_output_device</code>）。</li>
</ul>

<div class="callout warn">
  <p class="callout-title">公开 <code>io::*transmit*</code> 与底层 <code>operations::transmit_*</code> 的参数顺序差异</p>
  <p><code>fast_io::io</code> 中所有公开传输函数（以及 C++20 模块 <a class="src" data-src="share/fast_io/fast_io_inc/io.inc" data-line="30">io.inc</a>）均遵循<strong>输入在前、输出在后</strong>（与函数名前缀一致，例如 <code>sptransmit(in_s, out_p, out_offset)</code> 表示从 <code>S</code> 传向 <code>P</code>）。相反，<code>fast_io::operations</code> 下的底层实现原语（<code>transmit_until_eof(out, in)</code>、<code>transmit_some(out, in, count)</code>、<code>transmit_all(out, in, count)</code>）与其他内部 <code>operations::</code> 函数保持一致，采用<strong>输出在前、输入在后</strong>。</p>
</div>

<h2 id="interactive-matrix">2. 交互式 9 路传输矩阵浏览器</h2>
<p>点击选择任意源模型（<code>S</code> / <code>P</code> / <code>R</code>）与目标模型（<code>S</code> / <code>P</code> / <code>R</code>），或切换 <code>mnp::async</code> / <code>mnp::parallel</code>，即可实时查看该矩阵边上生成的 <code>fast_io::io</code> 函数签名与返回类型。</p>
<div class="fio-widget" data-widget="spr-matrix" data-config='{"model":"stream","op":"transmit","dstModel":"region"}'></div>

<h2 id="transmit-result">3. 结果结构：<code>transmit_result</code></h2>
<p>每个同步 <code>transmit*</code> 调用（以及异步协程 <code>task&lt;transmit_result&gt;</code>）都会通过定义在 <a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/common.h" data-line="1118">common.h</a> 中的轻量溢出感知结构体报告已传输数量。</p>

<h3 id="api-transmit-result"><code>fast_io::transmit_result</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
struct transmit_result
{
    ::fast_io::uintfpos_t transmitted{};

    inline constexpr bool is_overflowed() noexcept
    {
        constexpr auto mxval{::std::numeric_limits<::fast_io::uintfpos_t>::max()};
        return transmitted == mxval;
    }
};
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io</code>。源码位置：<a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/common.h" data-line="1118">common.h</a>（L1360 提供可打印格式化实现）。</p>
  <table class="params">
    <thead><tr><th>成员</th><th>类型</th><th>含义与语义</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>transmitted</code></td><td><code>::fast_io::uintfpos_t</code></td><td>成功传输到目标端的元素数（流单元）或字节数（<code>P</code>/<code>R</code> 模型及 <code>*_some</code>/<code>*_all</code>）。</td><td>当无界传输超出可表示上限时饱和停留在 <code>std::numeric_limits&lt;uintfpos_t&gt;::max()</code>。</td></tr>
      <tr><td><code>is_overflowed()</code></td><td><code>constexpr bool noexcept</code></td><td>仅当 <code>transmitted</code> 达到饱和最大值哨兵时返回 <code>true</code>。</td><td>直接打印 <code>transmit_result</code> 时，若发生溢出会在十进制数字后附加 <code>'+'</code>。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>注意：</strong>位于 <a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="12014">parallel/impl.h</a> 的同步 <code>mnp::parallel</code> 流式 <code>io::transmit</code> 特化直接返回 <code>std::uintmax_t</code>，其余跨模型并行传输与异步协程均返回 <code>transmit_result</code>。</div>
</div>
</div>

<h2 id="stream-transmit">4. 流到流传输（<code>S → S</code>）</h2>
<p>流到流传输把任意兼容的顺序设备对（<code>transfer_pair&lt;I, O&gt;</code>）直接连接起来，可利用缓冲区间直拷、内核级零拷贝通道或自动字符集转码器融合（transcoder fusion）。无界 <code>io::transmit</code> 按相同字符宽度持续传输直到输入 EOF；有限传输 <code>io::transmit_some</code> 与 <code>io::transmit_all</code> 则通过 <code>operations::transmit_bytes_some</code> / <code>transmit_bytes_all</code> 按字节工作。</p>

<h3 id="api-stream-transmit"><code>io::transmit</code>、<code>io::transmit_some</code> 与 <code>io::transmit_all</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// 无界 S -> S，直到输入 EOF（include/fast_io_freestanding_impl/async/operations.h L2220）
template <typename I, typename O>
    requires(!contains_annotation<I>() && !contains_annotation<O>() &&
             !async::details::has_async_intent<I, O> && !details::has_parallel_intent<I, O> &&
             transfer_pair<I, O>)
inline constexpr transmit_result transmit(I &&in, O &&out);

// 限量 S -> S，上限为 bytes 字节（include/fast_io_core_impl/operations/transmitimpl/models.h L894, L917）
template <::fast_io::stream_input_device InS, ::fast_io::stream_output_device OutS>
    requires(!async::details::has_async_intent<InS, OutS> && !details::has_parallel_intent<InS, OutS>)
inline constexpr ::fast_io::transmit_result transmit_some(InS &&in_s, OutS &&out_s,
                                                          ::std::uint_least64_t bytes);

template <::fast_io::stream_input_device InS, ::fast_io::stream_output_device OutS>
    requires(!async::details::has_async_intent<InS, OutS> && !details::has_parallel_intent<InS, OutS>)
inline constexpr ::fast_io::transmit_result transmit_all(InS &&in_s, OutS &&out_s,
                                                         ::std::uint_least64_t bytes);
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::io</code>。源码：<code>transmit</code> 位于 <a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2220">operations.h</a>（委托至 <a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/until_eof.h" data-line="342">until_eof.h</a>）；<code>transmit_some</code> / <code>transmit_all</code> 位于 <a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="894">models.h</a>（<a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/bytes_some.h" data-line="189">bytes_some.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/bytes_all.h" data-line="104">bytes_all.h</a>）。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念</th><th>含义与有效取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td><code>in</code> / <code>in_s</code></td><td><code>I&amp;&amp;</code> / <code>stream_input_device</code></td><td>源顺序输入流。</td><td><code>transmit</code> 要求等宽元素或融合转码器；<code>transmit_some</code>/<code>_all</code> 按字节工作。</td></tr>
      <tr><td><code>out</code> / <code>out_s</code></td><td><code>O&amp;&amp;</code> / <code>stream_output_device</code></td><td>目标顺序输出流。</td><td><code>io::transmit</code> 通过 <code>basic_output_operation_guard</code> 封装 <code>out</code>，仅在成功时完成带所有权的临时设备。</td></tr>
      <tr><td><code>bytes</code></td><td><code>std::uint_least64_t</code></td><td>最大（<code>transmit_some</code>）或精确必须拷贝的（<code>transmit_all</code>）字节数。</td><td><code>transmit_some</code> 遇到 EOF 会正常提前结束；<code>transmit_all</code> 不足 <code>bytes</code> 字节则报错。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>fast_io::transmit_result</code>，记录已传输的元素数或字节数。</div>
  <div class="throws"><strong>异常：</strong>底层 I/O 失败时抛出 <code>fast_io::error</code>（或 Herbceptions <code>std::error</code>）；<code>transmit_all</code> 在到达 EOF 但不足 <code>bytes</code> 字节时额外抛出 <code>parse_code::end_of_file</code>。</div>
</div>
</div>

<h2 id="nine-way-matrix">5. 完整 9 路跨模型矩阵（<code>S</code> / <code>P</code> / <code>R</code>）</h2>
<p><a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="939">models.h</a> 中每一条非 <code>S→S</code> 传输路径均以双字母前缀编码源模型与目标模型（<code>sp</code>、<code>sr</code>、<code>ps</code>、<code>pp</code>、<code>pr</code>、<code>rs</code>、<code>rp</code>、<code>rr</code>）。所有同步重载都约束 <code>!has_async_intent&lt;In, Out&gt; &amp;&amp; !has_parallel_intent&lt;In, Out&gt;</code>，避免与异步或并行意图产生重载歧义：</p>

<div class="table-wrap">
  <table>
    <thead><tr><th>组合</th><th>无界 / 直到上限</th><th>2 参 / 3 参简写重载</th><th>限量 <code>_some</code> 与 <code>_all</code></th><th>计数类型</th></tr></thead>
    <tbody>
      <tr><td><code>S → S</code></td><td><code>transmit(in, out)</code></td><td>—</td><td><code>transmit_some</code> / <code>transmit_all</code></td><td><code>uint_least64_t</code></td></tr>
      <tr><td><code>S → P</code></td><td><code>sptransmit(in_s, out_p, out_pos = 0)</code></td><td>另支持 <code>(in_s, out_p, out_off, out_sdir)</code></td><td><code>sptransmit_some</code> / <code>sptransmit_all</code></td><td><code>uint_least64_t</code></td></tr>
      <tr><td><code>S → R</code></td><td><code>srtransmit(in_s, out_r, out_pos = 0u)</code></td><td>另支持 <code>(in_s, out_r, out_off, out_sdir)</code></td><td><code>srtransmit_some</code> / <code>srtransmit_all</code></td><td><code>std::size_t</code></td></tr>
      <tr><td><code>P → S</code></td><td><code>pstransmit(in_p, in_pos, out_s)</code></td><td>2 参版（<code>0</code>）与 <code>(in_p, in_off, in_sdir, out_s)</code></td><td><code>pstransmit_some</code> / <code>pstransmit_all</code></td><td><code>uint_least64_t</code></td></tr>
      <tr><td><code>P → P</code></td><td><code>pptransmit(in_p, in_pos, out_p, out_pos = 0)</code></td><td>2/3 参版 + 单/双侧 <code>(Off, Anchor)</code></td><td><code>pptransmit_some</code> / <code>pptransmit_all</code></td><td><code>uint_least64_t</code></td></tr>
      <tr><td><code>P → R</code></td><td><code>prtransmit(in_p, in_pos, out_r, out_pos = 0u)</code></td><td>2/3 参版 + 单/双侧 <code>(Off, Anchor)</code></td><td><code>prtransmit_some</code> / <code>prtransmit_all</code></td><td><code>std::size_t</code></td></tr>
      <tr><td><code>R → S</code></td><td><code>rstransmit(in_r, in_pos, out_s)</code></td><td>2 参版（<code>0u</code>）与 <code>(in_r, in_off, in_sdir, out_s)</code></td><td><code>rstransmit_some</code> / <code>rstransmit_all</code></td><td><code>std::size_t</code></td></tr>
      <tr><td><code>R → P</code></td><td><code>rptransmit(in_r, in_pos, out_p, out_pos = 0)</code></td><td>2/3 参版 + 单/双侧 <code>(Off, Anchor)</code></td><td><code>rptransmit_some</code> / <code>rptransmit_all</code></td><td><code>std::size_t</code></td></tr>
      <tr><td><code>R → R</code></td><td><code>rrtransmit(in_r, in_pos, out_r, out_pos = 0u)</code></td><td>2 参、<code>(in_r, out_r, out_pos)</code> 与 <code>(Off, Anchor)</code></td><td><code>rrtransmit_some</code> / <code>rrtransmit_all</code>（含 3 参版）</td><td><code>std::size_t</code></td></tr>
    </tbody>
  </table>
</div>

<h3 id="api-s-to-pr">从 Stream 出发：<code>sptransmit*</code> 与 <code>srtransmit*</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// S -> P (models.h: 整数 / fpos / mnp::{beg,cur,end} 或 (out_off, out_sdir))
template <stream_input_device InS, positioned_byte_output_device OutP, fast_io::positioned_coordinate OutPos>
inline constexpr transmit_result sptransmit(InS &&in_s, OutP &&out_p, OutPos out_pos);
template <stream_input_device InS, positioned_byte_output_device OutP>
inline constexpr transmit_result sptransmit(InS &&in_s, OutP &&out_p); // out_offset = 0
template <stream_input_device InS, positioned_byte_output_device OutP, typename OutOff, typename OutAnchor>
    requires(fast_io::positioned_seekdir_anchor<OutOff, OutAnchor>)
inline constexpr transmit_result sptransmit(InS &&in_s, OutP &&out_p, OutOff out_off, OutAnchor out_sdir);

template <stream_input_device InS, positioned_byte_output_device OutP, fast_io::positioned_coordinate OutPos>
inline constexpr transmit_result sptransmit_some(InS &&in_s, OutP &&out_p, OutPos out_pos, std::uint_least64_t bytes);
template <stream_input_device InS, positioned_byte_output_device OutP, typename OutOff, typename OutAnchor>
    requires(fast_io::positioned_seekdir_anchor<OutOff, OutAnchor>)
inline constexpr transmit_result sptransmit_some(InS &&in_s, OutP &&out_p, OutOff out_off, OutAnchor out_sdir, std::uint_least64_t bytes);

template <stream_input_device InS, positioned_byte_output_device OutP, fast_io::positioned_coordinate OutPos>
inline constexpr transmit_result sptransmit_all(InS &&in_s, OutP &&out_p, OutPos out_pos, std::uint_least64_t bytes);
template <stream_input_device InS, positioned_byte_output_device OutP, typename OutOff, typename OutAnchor>
    requires(fast_io::positioned_seekdir_anchor<OutOff, OutAnchor>)
inline constexpr transmit_result sptransmit_all(InS &&in_s, OutP &&out_p, OutOff out_off, OutAnchor out_sdir, std::uint_least64_t bytes);

// S -> R (models.h: 整数 / fpos / mnp::{beg,end} 或 (out_off, out_sdir)；cur 在编译期拒绝)
template <stream_input_device InS, region_byte_output_device OutR, fast_io::region_coordinate OutPos>
inline constexpr transmit_result srtransmit(InS &&in_s, OutR &&out_r, OutPos out_pos);
template <stream_input_device InS, region_byte_output_device OutR>
inline constexpr transmit_result srtransmit(InS &&in_s, OutR &&out_r); // out_offset = 0u
template <stream_input_device InS, region_byte_output_device OutR, typename OutOff, typename OutAnchor>
    requires(fast_io::region_seekdir_anchor<OutOff, OutAnchor>)
inline constexpr transmit_result srtransmit(InS &&in_s, OutR &&out_r, OutOff out_off, OutAnchor out_sdir);

template <stream_input_device InS, region_byte_output_device OutR, fast_io::region_coordinate OutPos>
inline constexpr transmit_result srtransmit_some(InS &&in_s, OutR &&out_r, OutPos out_pos, std::size_t bytes);
template <stream_input_device InS, region_byte_output_device OutR, typename OutOff, typename OutAnchor>
    requires(fast_io::region_seekdir_anchor<OutOff, OutAnchor>)
inline constexpr transmit_result srtransmit_some(InS &&in_s, OutR &&out_r, OutOff out_off, OutAnchor out_sdir, std::size_t bytes);

template <stream_input_device InS, region_byte_output_device OutR, fast_io::region_coordinate OutPos>
inline constexpr transmit_result srtransmit_all(InS &&in_s, OutR &&out_r, OutPos out_pos, std::size_t bytes);
template <stream_input_device InS, region_byte_output_device OutR, typename OutOff, typename OutAnchor>
    requires(fast_io::region_seekdir_anchor<OutOff, OutAnchor>)
inline constexpr transmit_result srtransmit_all(InS &&in_s, OutR &&out_r, OutOff out_off, OutAnchor out_sdir, std::size_t bytes);
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::io</code>。源码：<a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="999">models.h</a>。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念</th><th>含义与有效取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td><code>in_s</code></td><td><code>stream_input_device</code></td><td>待顺序读取的源流。</td><td>对于 <code>srtransmit</code>，读取会在输入 EOF 或目标区间 <code>[resolved_out_offset, size)</code> 写满时停止。</td></tr>
      <tr><td><code>out_p</code> / <code>out_r</code></td><td><code>positioned_byte_output_device</code> / <code>region_byte_output_device</code></td><td>支持定位写的文件或有界内存/mmap 区域目标。</td><td>目标端需支持原始字节写入。</td></tr>
      <tr><td><code>out_pos / out_off, out_sdir</code></td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> 或 <code>(Off, Anchor)</code></td><td>目标端起始坐标：<code>P</code> 支持 <code>beg</code>/<code>cur</code>/<code>end</code>；<code>R</code> 仅支持 <code>beg</code>/<code>end</code>（<code>cur</code> 禁编）。</td><td>2 参无界重载默认 <code>0</code> / <code>0u</code>；<code>_some</code> 与 <code>_all</code> 需显式提供。</td></tr>
      <tr><td><code>bytes</code></td><td><code>std::uint_least64_t</code>（<code>S→P</code>）/ <code>std::size_t</code>（<code>S→R</code>）</td><td><code>_some</code> 的最大上限或 <code>_all</code> 的精确需求字节数。</td><td><code>srtransmit_all</code> 还会检查解析后 <code>out_offset + bytes</code> 不超过目标 region 容量。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>fast_io::transmit_result</code>，记录写入总字节数。</div>
  <div class="throws"><strong>异常：</strong>发生流/设备错误、解析坐标无效、<code>R end(+n)</code> 越界或 <code>_all</code> 遇到提前 EOF 时抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<h3 id="api-p-to-spr">从 Positioned 出发：<code>pstransmit*</code>、<code>pptransmit*</code> 与 <code>prtransmit*</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// P -> S (models.h: Pos 或 (in_off, in_sdir)；2 参重载默认 in_pos = 0)
template <positioned_byte_input_device InP, fast_io::positioned_coordinate InPos, stream_output_device OutS>
inline constexpr transmit_result pstransmit(InP &&in_p, InPos in_pos, OutS &&out_s);
template <positioned_byte_input_device InP, stream_output_device OutS>
inline constexpr transmit_result pstransmit(InP &&in_p, OutS &&out_s);
template <positioned_byte_input_device InP, typename InOff, typename InAnchor, stream_output_device OutS>
    requires(fast_io::positioned_seekdir_anchor<InOff, InAnchor>)
inline constexpr transmit_result pstransmit(InP &&in_p, InOff in_off, InAnchor in_sdir, OutS &&out_s);
// _some / _all 均接收 (in_p, in_pos, out_s, bytes) 或 (in_p, in_off, in_sdir, out_s, bytes)

// P -> P (models.h: 单侧或双侧端点均可接收 Pos 或 (Off, Anchor))
template <positioned_byte_input_device InP, fast_io::positioned_coordinate InPos,
          positioned_byte_output_device OutP, fast_io::positioned_coordinate OutPos>
inline constexpr transmit_result pptransmit(InP &&in_p, InPos in_pos, OutP &&out_p, OutPos out_pos);
template <positioned_byte_input_device InP, positioned_byte_output_device OutP>
inline constexpr transmit_result pptransmit(InP &&in_p, OutP &&out_p); // 0 -> 0（含 3 参缺省重载）
// 以及在 in_p、out_p 或双侧叠加 (Off, Anchor) 的 pptransmit / _some / _all

// P -> R (models.h: P 支持 beg/cur/end；R 仅支持 beg/end)
template <positioned_byte_input_device InP, fast_io::positioned_coordinate InPos,
          region_byte_output_device OutR, fast_io::region_coordinate OutPos>
inline constexpr transmit_result prtransmit(InP &&in_p, InPos in_pos, OutR &&out_r, OutPos out_pos);
template <positioned_byte_input_device InP, region_byte_output_device OutR>
inline constexpr transmit_result prtransmit(InP &&in_p, OutR &&out_r); // 0 -> 0u（含 3 参缺省重载）
// 以及在 in_p、out_r 或双侧叠加 (Off, Anchor) 的 prtransmit / _some / _all
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::io</code>。源码：<a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="1148">models.h</a>。定位读取不会修改底层文件的顺序文件游标。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念</th><th>含义与有效取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td><code>in_p</code></td><td><code>positioned_byte_input_device</code></td><td>支持定位读取的源设备。</td><td>2 参及 <code>(in_p, out, out_pos)</code> 3 参重载默认 <code>in_pos = 0</code>。</td></tr>
      <tr><td><code>in_pos / in_off, in_sdir</code></td><td><code>positioned_coordinate</code> 或 <code>(Off, Anchor)</code></td><td><code>in_p</code> 内的源端坐标（<code>beg</code>/<code>cur</code>/<code>end</code>）。</td><td>显式源坐标、<code>_some</code> 与 <code>_all</code> 版本均需提供。</td></tr>
      <tr><td><code>out_s</code> / <code>out_p</code> / <code>out_r</code></td><td><code>stream</code> / <code>positioned</code> / <code>region</code> 字节输出</td><td>目标写入端。</td><td><code>P→P</code> 与 <code>P→R</code> 省略 <code>out_pos</code> 时默认目标起点 <code>0</code> / <code>0u</code>。</td></tr>
      <tr><td><code>out_pos / out_off, out_sdir</code></td><td><code>positioned_coordinate</code>（<code>P</code>）/ <code>region_coordinate</code>（<code>R</code>）或 <code>(Off, Anchor)</code></td><td>目标端坐标（<code>P</code> 允许 <code>cur</code>，<code>R</code> 禁编 <code>cur</code>）。</td><td>4 参及以上无界与全部 <code>_some</code>/<code>_all</code> 显式传入。</td></tr>
      <tr><td><code>bytes</code></td><td><code>std::uint_least64_t</code> / <code>std::size_t</code></td><td>上限（<code>_some</code>）或精确字节数（<code>_all</code>）。</td><td><code>prtransmit_all</code> 同时检查源端可读长度与解析后目标 region 边界。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>fast_io::transmit_result</code>。</div>
  <div class="throws"><strong>异常：</strong>系统 I/O 错误、无效解析坐标、目标 region 越界或 <code>_all</code> 提前遇到 EOF 时抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<h3 id="api-r-to-spr">从 Region 出发：<code>rstransmit*</code>、<code>rptransmit*</code> 与 <code>rrtransmit*</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
// R -> S (models.h: Pos 或 (in_off, in_sdir)，支持 beg/end；cur 编译期拒绝)
template <region_byte_input_device InR, fast_io::region_coordinate InPos, stream_output_device OutS>
inline constexpr transmit_result rstransmit(InR &&in_r, InPos in_pos, OutS &&out_s);
template <region_byte_input_device InR, stream_output_device OutS>
inline constexpr transmit_result rstransmit(InR &&in_r, OutS &&out_s); // in_offset = 0u
template <region_byte_input_device InR, typename InOff, typename InAnchor, stream_output_device OutS>
    requires(fast_io::region_seekdir_anchor<InOff, InAnchor>)
inline constexpr transmit_result rstransmit(InR &&in_r, InOff in_off, InAnchor in_sdir, OutS &&out_s);
// _some / _all 均接收 (in_r, in_pos, out_s, bytes) 或 (in_r, in_off, in_sdir, out_s, bytes)

// R -> P (models.h: R 支持 beg/end；P 支持 beg/cur/end)
template <region_byte_input_device InR, fast_io::region_coordinate InPos,
          positioned_byte_output_device OutP, fast_io::positioned_coordinate OutPos>
inline constexpr transmit_result rptransmit(InR &&in_r, InPos in_pos, OutP &&out_p, OutPos out_pos);
template <region_byte_input_device InR, positioned_byte_output_device OutP>
inline constexpr transmit_result rptransmit(InR &&in_r, OutP &&out_p); // 0u -> 0（含 3 参缺省重载）
// 以及在 in_r、out_p 或双侧叠加 (Off, Anchor) 的 rptransmit / _some / _all

// R -> R (models.h: 双侧支持 beg/end 的 Pos 或 (Off, Anchor)，保留 2/3 参简写)
template <region_byte_input_device InR, fast_io::region_coordinate InPos,
          region_byte_output_device OutR, fast_io::region_coordinate OutPos>
inline constexpr transmit_result rrtransmit(InR &&in_r, InPos in_pos, OutR &&out_r, OutPos out_pos);
template <region_byte_input_device InR, region_byte_output_device OutR>
inline constexpr transmit_result rrtransmit(InR &&in_r, OutR &&out_r); // 0u -> 0u
template <region_byte_input_device InR, region_byte_output_device OutR, fast_io::region_coordinate OutPos>
inline constexpr transmit_result rrtransmit(InR &&in_r, OutR &&out_r, OutPos out_pos); // in_offset = 0u
// 以及 _some / _all 的 3 参 (in_r, out_r, bytes)、4/5 参 Pos 与 (Off, Anchor) 重载
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::io</code>。源码：<a class="src" data-src="include/fast_io_core_impl/operations/transmitimpl/models.h" data-line="1657">models.h</a>。其中 <code>rrtransmit*</code> 额外提供 3 参数简写形式（<code>(in_r, out_r, out_pos)</code> / <code>(in_r, out_r, out_off, out_sdir)</code> / <code>(in_r, out_r, bytes)</code>），整块区域传输时无需重复书写 <code>0u, 0u</code>。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念</th><th>含义与有效取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td><code>in_r</code></td><td><code>region_byte_input_device</code></td><td>源有界内存或 mmap 区域。</td><td>可读范围为 <code>[resolved_in_offset, region_size)</code>。</td></tr>
      <tr><td><code>in_pos / in_off, in_sdir</code></td><td><code>region_coordinate</code> 或 <code>(Off, Anchor)</code></td><td><code>in_r</code> 内部的源坐标（<code>beg</code> 或非正 <code>end</code>；<code>cur</code> 禁编）。</td><td>2 参/3 参简写中省略并默认为 <code>0u</code>。</td></tr>
      <tr><td><code>out_s</code> / <code>out_p</code> / <code>out_r</code></td><td><code>stream</code> / <code>positioned</code> / <code>region</code> 字节输出</td><td>目标写入端。</td><td><code>rrtransmit</code> 自动取 <code>min(源剩余, 目标剩余)</code> 字节，不会写出 <code>out_r</code> 边界。</td></tr>
      <tr><td><code>out_pos / out_off, out_sdir</code></td><td><code>positioned_coordinate</code>（<code>P</code>）/ <code>region_coordinate</code>（<code>R</code>）或 <code>(Off, Anchor)</code></td><td>目标端坐标（<code>P</code> 允许 <code>cur</code>，<code>R</code> 禁编 <code>cur</code>）。</td><td>省略的 2 参/3 参重载默认 <code>0</code> / <code>0u</code>。</td></tr>
      <tr><td><code>bytes</code></td><td><code>std::size_t</code></td><td>上限字节数（<code>_some</code>）或精确要求字节数（<code>_all</code>）。</td><td>若源端剩余字节（或 <code>R→R</code> 下目标端剩余空间）严格小于 <code>bytes</code>，则 <code>_all</code> 失败。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>fast_io::transmit_result</code>。</div>
  <div class="throws"><strong>异常：</strong>目标写入失败或 <code>_all</code> 无法满足精确 <code>bytes</code> 时抛出 <code>fast_io::error</code>。</div>
</div>
</div>

<h2 id="indicators">6. 异步、并行与转码器融合</h2>
<p>只需用 <code>mnp::async</code>（<a href="#/sync-async">同步与异步</a>）或 <code>mnp::parallel</code>（<a href="#/parallel">并行执行</a>）包装任一端或两端设备，即可把全部 9 路传输平滑映射到对应执行模型：</p>
<ul>
  <li><strong>异步 <code>io::transmit</code> 与 9 路协程</strong>：附带 <code>mnp::async</code> 时分派至 <a class="src" data-src="include/fast_io_freestanding_impl/async/operations.h" data-line="2277">operations.h</a>（<code>S→S</code>）和 <a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="4400">positioned_region.h</a>（完整 9 路返回 <code>task&lt;transmit_result&gt;</code>，其中 <code>rrtransmit*</code> 使用 <code>auto</code> 协程推导）。</li>
  <li><strong>转码器融合</strong>：如 <a class="src" data-src="examples/0044.async/transmit.cc" data-line="1">examples/0044.async/transmit.cc</a> 所示，将 <code>make_itranscoder</code> 与 <code>make_otranscoder</code> 接入 <code>io::transmit(mnp::async(in), mnp::async(std::move(out)))</code> 可将编解码直接融合进传输循环。</li>
  <li><strong>并行与混合异步×并行</strong>：用 <code>mnp::parallel(pool, dev)</code> 包装设备会路由至 <a class="src" data-src="include/fast_io_core_impl/operations/parallel/impl.h" data-line="12014">parallel/impl.h</a>；若一端使用 <code>mnp::async</code> 而另一端使用 <code>mnp::parallel</code>，则会进入 <a class="src" data-src="include/fast_io_hosted/async/parallel_coro.h" data-line="1910">parallel_coro.h</a>（返回 <code>task&lt;transmit_result&gt;</code>）。</li>
</ul>

<h2 id="examples">7. 编译与实测示例</h2>
<p>仓库既有参考示例：<a class="src" data-src="examples/0012.transmit/transmit.cc" data-line="1">0012.transmit/transmit.cc</a>（基础流传输）和 <a class="src" data-src="examples/0044.async/transmit.cc" data-line="1">0044.async/transmit.cc</a>（异步流与转码融合）。下面是覆盖全部 9 条矩阵路径与 <code>async × parallel</code> 混合 <code>rrtransmit</code> 的独立 C++26 实测程序（GCC 15.2.0 实测）：</p>

<script type="text/x-code" data-lang="cpp" data-title="9 路跨模型传输与 async×parallel 实测程序（C++26）">
#include <array>
#include <cstddef>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

int main()
{
    namespace io = fast_io::io;
    namespace mnp = fast_io::mnp;

    char const src_txt[]{"0123456789ABCDEF"};
    // 1. S -> S: transmit_some, transmit_all, transmit (until EOF)
    {
        fast_io::ibuffer_view in_s{src_txt, src_txt + 16};
        char out_buf[32]{};
        fast_io::obuffer_view out_s{out_buf, out_buf + sizeof(out_buf)};
        auto r_some = io::transmit_some(in_s, out_s, 4);
        auto r_all  = io::transmit_all(in_s, out_s, 6);
        auto r_eof  = io::transmit(in_s, out_s);
        io::println("SS: some=", r_some, " all=", r_all, " eof=", r_eof,
                    " out=", std::string_view{out_buf, 16});
    }

    // 2-9. 跨模型矩阵 (S->P, S->R, P->S, P->P, P->R, R->S, R->P, R->R)
    fast_io::native_file p1{fast_io::io_temp};
    fast_io::native_file p2{fast_io::io_temp};
    std::array<char, 16> r1{}, r2{};
    fast_io::ioregion_view reg1{r1.data(), r1.size()};
    fast_io::ioregion_view reg2{r2.data(), r2.size()};

    fast_io::ibuffer_view in_sp{src_txt, src_txt + 16};
    auto sp = io::sptransmit(in_sp, p1, 0);

    fast_io::ibuffer_view in_sr{src_txt, src_txt + 16};
    auto sr = io::srtransmit_all(in_sr, reg1, 0u, 16u);

    char ps_buf[16]{};
    fast_io::obuffer_view out_ps{ps_buf, ps_buf + 16};
    auto ps = io::pstransmit_some(p1, 4, out_ps, 8);

    auto pp = io::pptransmit_all(p1, 0, p2, 0, 16);
    auto pr = io::prtransmit_all(p2, 2, reg2, 0u, 8u);

    char rs_buf[16]{};
    fast_io::obuffer_view out_rs{rs_buf, rs_buf + 16};
    auto rs = io::rstransmit(reg1, 8u, out_rs);

    auto rp = io::rptransmit_some(reg1, 0u, p2, 32, 6);

    std::array<std::byte, 4096> big_src{}, big_dst{};
    big_src.fill(std::byte{0x5Au});
    fast_io::byte_iregion_view bsrc{big_src.data(), big_src.size()};
    fast_io::byte_ioregion_view bdst{big_dst.data(), big_dst.size()};
    fast_io::parallel::work_stealing_pool pool{2u};
    auto rr_sync = io::rrtransmit_all(reg1, 0u, reg2, 8u, 8u);
    auto rr_ap   = io::rrtransmit(mnp::async(bsrc), mnp::parallel(pool, bdst)).get();

    io::println("SP=", sp, " SR=", sr, " PS=", ps, " PP=", pp);
    io::println("PR=", pr, " RS=", rs, " RP=", rp, " RR_sync=", rr_sync, " RR_ap=", rr_ap);
    io::println("overflowed=", rr_ap.is_overflowed(), " rs_out=", std::string_view{rs_buf, 8});
}
</script>
<script type="text/x-code" data-lang="text" data-title="实测输出（g++ 15.2.0 -std=c++26 -O2）">
SS: some=4 all=6 eof=6 out=0123456789ABCDEF
SP=16 SR=16 PS=8 PP=16
PR=8 RS=8 RP=6 RR_sync=8 RR_ap=4096
overflowed=0 rs_out=89ABCDEF
</script>
`
});
