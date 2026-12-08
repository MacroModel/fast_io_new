FIO.page('zh-CN', 'architecture', {
  title: '总体架构：SRP × 四基础操作 × 三指示器',
  lead: 'fast_io 如何由两个正交域、三种访问语义（Stream 流式、Positioned 定位、Region 区域）、四大基础操作（print、scan、to、transmit）与三大正交执行指示器（async、parallel、tx）构建完整的 I/O 系统。',
  badges: [
    { kind: 'info', text: 'SRP 三语义' },
    { kind: 'ok', text: '正交组合代数' }
  ],
  html: String.raw`
<div class="callout note"><strong>只想直接使用 fast_io？</strong>请先阅读面向用户的教程（<a href="#/quickstart">快速开始</a>、<a href="#/tut-output">基础输出</a>、<a href="#/tut-positioned">随机位置读写</a>、<a href="#/tut-combining">组合使用</a>）。本页面向库开发者与贡献者，阐释内部正交设计架构。</div>

<p><strong>问题背景：</strong>传统 C++ I/O 框架一旦将流模式（缓冲文件、随机偏移文件、内存切片）与异步、多线程池、事务落盘等能力正交组合，就会爆发 <code>O(N&sup2;)</code> 的适配器类膨胀。而在日常调用中，无论切换哪一个维度，用户代码始终保持简洁统一的形式：</p>
<script type="text/x-code" data-lang="cpp">
fast_io::obuf_file out("app.log");
fast_io::native_file data("data.bin", fast_io::open_mode::out);
fast_io::io::println(out, "stream row=", 1);                             // 流式模型 (S)
fast_io::io::pprint(data, 64, "offset row=", 2);                         // 定位模型 (P)
fast_io::io::print(fast_io::mnp::tx::atomic_record(out), "committed\n"); // 流式 + 事务指示器
</script>
<p>在这些简洁入口背后，<code>fast_io</code> 通过两个正交编译期域、三种访问语义（S&middot;P&middot;R）、四大基础操作与三大执行指示器从根源上消除了适配器类爆炸。</p>

<h2 id="two-domains">1. 基础层：两个正交域</h2>
<p>在面向概念实例化编程（CDP）中，参与 <code>fast_io</code> 的每个对象都属于两个互不相交、以字符/码元类型 <code>Char</code> 参数化的编译期域（参见 <a class="src" data-src="include/fast_io_concept.h" data-line="9">fast_io_concept.h</a>）：</p>
<ul>
  <li><strong>值 / 操作数域（<span class="math">V</span>）</strong>：被输出、被解析或被构造的对象——<code>V_out(C)</code>（可打印生产者）、<code>V_in(C)</code>（可扫描消费者）与 <code>V_str(C)</code>（<code>concat</code> / <code>to</code> 的连续字符串目标）。</li>
  <li><strong>设备 / 访问域（<span class="math">D = S ∪ P ∪ R</span>）</strong>：严格按“字节地址如何指定”划分的端点——<strong>Stream 流式（S）</strong>、<strong>Positioned 定位（P）</strong> 与 <strong>Region 区域（R）</strong>。</li>
</ul>

<figure class="diagram">
<svg viewBox="0 0 820 280" width="820" height="280" role="img" aria-label="SRP 与四大操作与三大指示器正交架构">
  <defs>
    <marker id="arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M0 1L10 5L0 9z" fill="var(--fg-muted)"/>
    </marker>
  </defs>
  <rect x="14" y="16" width="230" height="248" rx="12" fill="var(--bg-elev)" stroke="var(--border-strong)"/>
  <text x="129" y="42" text-anchor="middle" font-size="13" font-weight="700" fill="var(--fg)">值域 (V)</text>
  <rect x="30" y="58" width="198" height="52" rx="8" fill="var(--accent-soft)" stroke="var(--accent)"/>
  <text x="129" y="80" text-anchor="middle" font-size="12.5" font-weight="650" fill="var(--accent)">V_out(C) · 可打印</text>
  <text x="129" y="98" text-anchor="middle" font-size="11" fill="var(--fg-muted)">reserve · scatter · context</text>
  <rect x="30" y="122" width="198" height="52" rx="8" fill="var(--info-soft)" stroke="var(--info)"/>
  <text x="129" y="144" text-anchor="middle" font-size="12.5" font-weight="650" fill="var(--info)">V_in(C) · 可扫描</text>
  <text x="129" y="162" text-anchor="middle" font-size="11" fill="var(--fg-muted)">contiguous · padding · context</text>
  <rect x="30" y="186" width="198" height="52" rx="8" fill="var(--ok-soft)" stroke="var(--ok)"/>
  <text x="129" y="208" text-anchor="middle" font-size="12.5" font-weight="650" fill="var(--ok)">V_str(C) · 类字符串</text>
  <text x="129" y="226" text-anchor="middle" font-size="11" fill="var(--fg-muted)">to&lt;T&gt; · concat_std / fast_io</text>

  <rect x="274" y="16" width="244" height="248" rx="12" fill="var(--bg-elev)" stroke="var(--border-strong)"/>
  <text x="396" y="42" text-anchor="middle" font-size="13" font-weight="700" fill="var(--fg)">三种访问语义 (SRP)</text>
  <rect x="290" y="58" width="212" height="54" rx="8" fill="color-mix(in srgb, var(--l-stream) 12%, var(--bg-elev))" stroke="var(--l-stream)"/>
  <text x="396" y="80" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--l-stream)">S · 流式 (隐式游标 σ)</text>
  <text x="396" y="98" text-anchor="middle" font-size="11" fill="var(--fg-muted)">print · println · scan · transmit</text>
  <rect x="290" y="124" width="212" height="54" rx="8" fill="color-mix(in srgb, var(--l-positioned) 12%, var(--bg-elev))" stroke="var(--l-positioned)"/>
  <text x="396" y="146" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--l-positioned)">P · 定位 (显式偏移 offset)</text>
  <text x="396" y="164" text-anchor="middle" font-size="11" fill="var(--fg-muted)">pprint · pprintln · pscan · pread</text>
  <rect x="290" y="190" width="212" height="54" rx="8" fill="color-mix(in srgb, var(--l-region) 12%, var(--bg-elev))" stroke="var(--l-region)"/>
  <text x="396" y="212" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--l-region)">R · 区域 (有界 [0, size))</text>
  <text x="396" y="230" text-anchor="middle" font-size="11" fill="var(--fg-muted)">rprint · rprintln · rscan · subregion</text>

  <rect x="548" y="16" width="258" height="248" rx="12" fill="var(--bg-elev)" stroke="var(--border-strong)"/>
  <text x="677" y="42" text-anchor="middle" font-size="13" font-weight="700" fill="var(--fg)">正交执行指示器 (mnp)</text>
  <rect x="564" y="58" width="226" height="54" rx="8" fill="color-mix(in srgb, var(--l-async) 12%, var(--bg-elev))" stroke="var(--l-async)"/>
  <text x="677" y="80" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--l-async)">mnp::async(ep)</text>
  <text x="677" y="98" text-anchor="middle" font-size="11" fill="var(--fg-muted)">OS 提交环 / 线程池 → task&lt;R&gt;</text>
  <rect x="564" y="124" width="226" height="54" rx="8" fill="color-mix(in srgb, var(--l-parallel) 14%, var(--bg-elev))" stroke="var(--l-parallel)"/>
  <text x="677" y="146" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--l-parallel)">mnp::parallel*(pool, ep)</text>
  <text x="677" y="164" text-anchor="middle" font-size="11" fill="var(--fg-muted)">工作窃取 · NUMA · 两趟前缀和</text>
  <rect x="564" y="190" width="226" height="54" rx="8" fill="color-mix(in srgb, var(--l-tx) 12%, var(--bg-elev))" stroke="var(--l-tx)"/>
  <text x="677" y="212" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--l-tx)">mnp::tx::*(ep)</text>
  <text x="677" y="230" text-anchor="middle" font-size="11" fill="var(--fg-muted)">atomic_record · torn_safe · dsync</text>

  <line x1="230" y1="84" x2="288" y2="84" stroke="var(--fg-muted)" stroke-width="1.6" marker-end="url(#arr)"/>
  <line x1="230" y1="150" x2="288" y2="150" stroke="var(--fg-muted)" stroke-width="1.6" marker-end="url(#arr)"/>
  <line x1="504" y1="84" x2="562" y2="84" stroke="var(--fg-muted)" stroke-width="1.6" marker-end="url(#arr)"/>
  <line x1="504" y1="150" x2="562" y2="150" stroke="var(--fg-muted)" stroke-width="1.6" marker-end="url(#arr)"/>
  <line x1="504" y1="216" x2="562" y2="216" stroke="var(--fg-muted)" stroke-width="1.6" marker-end="url(#arr)"/>
</svg>
<figcaption>双域分离、SRP 三种访问语义、四大核心态射与三个可交换端点指示器。</figcaption>
</figure>

<h2 id="srp-models">2. 三种访问语义：Stream (S)、Positioned (P)、Region (R)</h2>
<p>传统 I/O 库常常把顺序流、随机文件偏移与内存区域混为一谈，依赖同一个可变游标。在 <a class="src" data-src="include/fast_io_core_impl/concepts/region_io.h" data-line="446">region_io.h</a> 中，<code>fast_io</code> 从概念层严格分离三种模型，并通过 <code>fast_io::io</code> 统一暴露公共入口：</p>
<table>
  <thead><tr><th>语义模型</th><th>寻址方式</th><th>核心设备概念</th><th><code>fast_io::io</code> 高层接口</th><th>并发性与边界特征</th></tr></thead>
  <tbody>
    <tr>
      <td><span class="badge layer-stream">S · 流式</span></td>
      <td>每次读写推进隐式游标 <span class="math">σ</span></td>
      <td><code>stream_input_device</code>、<code>stream_output_device</code>、<code>stream_io_device</code></td>
      <td><code>print</code>、<code>println</code>、<code>perr</code>、<code>scan</code>、<code>transmit</code></td>
      <td>不满足交换律；多线程共享写入需加锁或走缓冲分离</td>
    </tr>
    <tr>
      <td><span class="badge layer-positioned">P · 定位</span></td>
      <td>显式坐标 <code>Pos</code>（<code>intfpos_t</code>、<code>fpos</code>、<code>mnp::beg</code>/<code>cur</code>/<code>end</code>）或 <code>(Off, Anchor)</code>（<code>pread</code>/<code>pwrite</code>）</td>
      <td><code>positioned_input_device</code>、<code>positioned_output_device</code>、<code>positioned_io_device</code></td>
      <td><code>pprint</code>、<code>pprintln</code>、<code>pscan</code>、<code>pfill</code>、<code>ptranscode</code></td>
      <td>无共享游标；天然支持并发互斥偏移写入与融合 <code>pwritev2</code> 标志</td>
    </tr>
    <tr>
      <td><span class="badge layer-region">R · 区域</span></td>
      <td>有限区间 <code>[0, size)</code> 内的有界坐标 <code>Pos</code> 或 <code>(Off, Anchor)</code>（仅 <code>beg</code>/<code>end</code>，<code>cur</code> 禁编）</td>
      <td><code>region_input_device</code>、<code>region_output_device</code>、<code>contiguous_*_region</code></td>
      <td><code>rprint</code>、<code>rprintln</code>、<code>rscan</code>、<code>subregion</code>、<code>commit</code></td>
      <td>零系统调用子区域投影、无锁并行、超 L3 阈值自动启用非时态存储</td>
    </tr>
  </tbody>
</table>

<h2 id="four-ops">3. 跨 SRP 的四大核心操作</h2>
<p><code>fast_io</code> 的全部高层运算都是值域 <span class="math">V</span> 与设备域 <span class="math">D</span> 之间的四个标准态射之一：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>基础操作</th><th>数学态射</th><th>流式 (S)</th><th>定位 (P)</th><th>区域 (R)</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>print</strong></td>
      <td><span class="math">V_out(C)* → D</span></td>
      <td><code>io::print(out, args...)</code> &rarr; <code>void</code></td>
      <td><code>io::pprint(dev, pos, args...)</code> &rarr; <code>intfpos_t</code></td>
      <td><code>io::rprint(reg, pos, args...)</code> &rarr; <code>size_t</code></td>
    </tr>
    <tr>
      <td><strong>scan</strong></td>
      <td><span class="math">D → V_in(C)*</span></td>
      <td><code>io::scan(in, args...)</code> &rarr; <code>void</code></td>
      <td><code>io::pscan(dev, pos, args...)</code> &rarr; <code>intfpos_t</code></td>
      <td><code>io::rscan(reg, pos, args...)</code> &rarr; <code>size_t</code></td>
    </tr>
    <tr>
      <td><strong>to / concat</strong></td>
      <td><span class="math">V_out(C)* → V_in / V_str</span></td>
      <td colspan="3">纯值域转换：<code>io::to&lt;T&gt;(args...)</code>、<code>io::inplace_to(t, args...)</code>、<code>concat_std</code> / <code>concat_fast_io</code></td>
    </tr>
    <tr>
      <td><strong>transmit</strong></td>
      <td><span class="math">D_src → D_dst</span></td>
      <td colspan="3">9 路跨模型传输：<code>transmit</code> (S&rarr;S)、<code>sptransmit</code>、<code>srtransmit</code>、<code>pstransmit</code>、<code>pptransmit</code>、<code>prtransmit</code>、<code>rstransmit</code>、<code>rptransmit</code>、<code>rrtransmit</code>（含 <code>_some</code>/<code>_all</code>）</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="three-indicators">4. 三大核心正交执行指示器</h2>
<p><code>fast_io</code> 不把每个函数拆成 <code>async_print</code> / <code>parallel_rprint</code> 组合爆炸，而是通过 <code>fast_io::manipulators</code>（<code>mnp</code>）中的轻量化端点包装器在编译期声明执行语义，且外层包装顺序在 C++ 类型层面严格可交换：</p>
<div class="grid-3">
  <div class="card layer-card async">
    <h4><code>mnp::async</code>（同步/异步）</h4>
    <p>将同步 I/O 抬升为惰性可等待协程任务（<code>fast_io::async::task&lt;R&gt;</code>），底层自动调度至 OS 提交环（<code>io_uring</code>、<code>IoRing</code>、<code>kqueue</code>）或用户态并行线程池，通过 <code>.get()</code> 或 <code>co_await</code> 汇合。</p>
    <p><a href="#/sync-async">同步与异步指示器详解 &rarr;</a></p>
  </div>
  <div class="card layer-card parallel">
    <h4><code>mnp::parallel*</code>（多线程）</h4>
    <p>将范围格式化（<code>mnp::parallel_range</code>）、转码与区域填充路由至工作窃取线程池并执行两趟前缀和排布。提供 <code>parallel</code>、<code>parallel_static</code>、<code>parallel_affinity</code>、<code>parallel_numa</code>、<code>parallel_streaming</code> 与 <code>parallel_grained</code>。</p>
    <p><a href="#/parallel">多线程指示器详解 &rarr;</a></p>
  </div>
  <div class="card layer-card tx">
    <h4><code>mnp::tx::*</code>（事务性 I/O）</h4>
    <p>为端点附加编译期 <code>tx_spec</code> 语义契约：<code>atomic_record</code>（全有或全无）、<code>torn_safe</code>（<code>RWF_ATOMIC</code>）、持久屏障（<code>dsync</code>、<code>fsync</code>、<code>fullfsync</code>、<code>persist</code>），并配套 CRC32C 帧保护的 <code>tx::write_batch</code> WAL 提交。</p>
    <p><a href="#/transactional">事务性 I/O 指示器详解 &rarr;</a></p>
  </div>
</div>

<h2 id="interactive-composer">5. 交互式 SRP × 指示器组合器</h2>
<p>选择访问模型、基础操作及任意指示器组合，修改参数或点击“切换嵌套顺序”，实时观察所需概念约束、规范化 C++ 类型不变性以及模拟窗口中的字节变化。</p>
<div class="fio-widget" data-widget="spr-matrix" data-config='{"model":"positioned","op":"print","async":true,"tx":["dsync"]}'></div>

<h2 id="verified-walkthrough">6. 端到端实测示例（S · P · R + 正交指示器）</h2>
<p>以下示例源自 <a class="src" data-src="examples/0044.async/stream_positioned_region_models.cc" data-line="1">stream_positioned_region_models.cc</a>，在同一程序中演示三种访问语义、跨模型 <code>transmit</code> 以及 <code>mnp::async</code> &times; <code>mnp::parallel</code> 的正交组合：</p>
<script type="text/x-code" data-lang="cpp" data-title="examples/0044.async/stream_positioned_region_models.cc">
#include <array>
#include <cstddef>
#include <cstdint>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

int main()
{
    namespace io = fast_io::io;
    namespace mnp = fast_io::mnp;

    // 1. Stream (S)：带内部游标的内存流视图
    char stream_storage[64]{};
    fast_io::obuffer_view stream_out{stream_storage, stream_storage + sizeof(stream_storage)};
    io::print(stream_out, "stream:", 42);

    // 2. Positioned (P)：显式字节偏移，不修改文件内部游标
    fast_io::native_file pos_file{fast_io::io_temp};
    auto const p1{io::pprint(pos_file, 16, "alpha ", 123)}; // p1 == 25
    std::uint_least64_t parsed_u{};
    auto const p2{io::pscan(pos_file, 22, parsed_u)};       // parsed_u == 123, p2 == 25

    // 3. Region (R)：有界 [0, size) 窗口与互斥子区域切片
    std::array<char, 64> raw_region{};
    fast_io::ioregion_view mem_reg{raw_region.data(), raw_region.size()};
    auto header_sub{fast_io::operations::subregion(mem_reg, 0u, 16u)};
    auto body_sub{fast_io::operations::subregion(mem_reg, 16u, 32u)};
    (void)io::rprint(header_sub, 0u, "HDR=01");
    (void)io::rprint(body_sub, 0u, "BODY=", 777u);

    // 4. 跨模型传输 (S->P 与 P->R)
    fast_io::ibuffer_view stream_in{stream_storage, stream_storage + stream_out.size()};
    auto const sp{io::sptransmit(stream_in, pos_file, 100)};
    auto const pr{io::prtransmit_all(pos_file, 16, mem_reg, 48u, 9u)};

    // 5. Region 上的正交异步 × 并行组合 (R->R)
    fast_io::parallel::work_stealing_pool pool{2u};
    std::array<std::byte, 4096> par_src{}, par_dst{};
    par_src.fill(std::byte{0x3Cu});
    fast_io::byte_iregion_view src_reg{par_src.data(), par_src.size()};
    fast_io::byte_ioregion_view dst_reg{par_dst.data(), par_dst.size()};
    auto const tx{io::rrtransmit(mnp::async(src_reg), mnp::parallel(pool, dst_reg)).get()};
    return (tx.transmitted == par_src.size()) ? 0 : 1;
}
</script>
`
});
