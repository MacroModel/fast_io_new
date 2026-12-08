FIO.page('zh-CN', 'print-dispatch', {
  title: 'CPO 如何选择最优 print',
  lead: '深入剖析 fast_io 如何在编译期串联裸参数安全门、编译器常量折叠、单次别名衰变、预留上界融合、缓冲放区直写、分散写合并与有界区域路径。',
  badges: [
    { kind: 'info', text: '零运行时开销编译期分派' },
    { kind: 'ok', text: '放区融合与分散合并计划' }
  ],
  html: String.raw`
<div class="callout note"><strong>只关心怎样把日志、整数、十六进制快速打印出来？</strong>直接阅读用户指南 <a href="#/tut-output">基础输出</a> 与 <a href="#/tut-format">格式与操纵器</a>。本页讲解编译期派发器如何合并缓冲区检查、屏蔽裸指针误用并收敛到底层写入。</div>

<p><strong>为什么下面这句混合参数输出既不用堆内存、也不会触发四次系统调用？</strong></p>
<script type="text/x-code" data-lang="cpp">
fast_io::obuf_file out("trace.log");
fast_io::io::println(out, "id=", 42, " flags=", fast_io::mnp::hex(0xffu), TagId{7});
</script>
<p>编译器会在编译期把 <code>"id="</code>（3B）、<code>int</code>（最大 11B）、<code>mnp::hex</code>（最大 8B）与 <code>TagId</code>（最大 16B）相加成一个静态上界 38B，仅做一次指针减法判断缓冲区是否够用，就能原地直写；若改传裸 <code>char const*</code>，安全前门则直接在编译期报错拦下。</p>

<h2 id="safety-gate">1. 安全前门与单次别名衰变</h2>
<p>在触及任何设备缓冲之前，<a class="src" data-src="include/fast_io_core_impl/io_print_source.h" data-line="70">io_print_source.h</a> 第 <code>70</code> 与 <code>124</code> 行先执行编译期安全检查 <code>has_raw_print_arg</code>：裸 <code>char</code>、<code>char const*</code> 与裸指针会被直接 <code>static_assert</code> 拒绝，彻底杜绝将字符按数字打印或将 C 指针误输出的问题。显式意图需通过 <code>mnp::chvw</code>、<code>mnp::os_c_str</code> 或 <code>mnp::pointervw</code> 表达（参见 <a href="#/manipulators">操纵器代数</a>）。</p>

<p>通过安全门后，<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="26762">print_freestanding.h:26762</a> 先检验定长整型快门（<code>print_freestanding_fixed_integral_manip_entry_available</code>，针对不超过 32 个标量整型操纵器直接写入 <code>direct_obuffer_copy_safe</code> 缓冲）。其余调用通过 <code>basic_output_operation_guard</code>（L26789）保护输出生命周期，经过编译器常量预归一化门（<code>L26040–26329</code>），进入 <code>print_freestanding_decay_unforwarded</code>（<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="20435">L20435</a>）：</p>

<script type="text/x-code" data-lang="cpp">
// print_freestanding_decay_unforwarded (L20435, L20470) 仅执行一次归一化：
//   io_print_forward<char_type>(io_print_alias(arg))
//   "hello"          -> static_scatter_t<char, 5>   (reserve_printable = 5B, static_scatter = true)
//   42 (int)         -> scalar_manip_t<..., int>    (reserve_printable = 11B, precise = true)
//   3.14 (double)    -> scalar_manip_t<..., double> (reserve_printable = 27B, precise = true)
//   std::string_view -> basic_io_scatter_t<char>    (scatter_printable + borrowed_scatter_source)
//   mnp::os_c_str(p) -> basic_io_scatter_t<char>    (scatter_printable + borrowed_scatter_source)
//   mnp::chvw('a')   -> chvw_t<char>                (reserve_printable = 1B, static_precise = true)
</script>

<h2 id="priority-ladder">2. 编译期分派优先级阶梯</h2>
<p>归一化结束后，控制流进入 <code>print_freestanding_decay_impl</code>（<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18702">print_freestanding.h:18702</a>），所有分支均由 <code>if constexpr</code> 在编译期裁决。</p>

<h3 id="record-level">2.1 整条记录级快速入口（第 18702–18914 行）</h3>
<table>
  <thead><tr><th>顺序</th><th>判定谓词 / 入口</th><th>执行策略</th><th>源码</th></tr></thead>
  <tbody>
    <tr><td>1</td><td><code>!line &amp;&amp; sizeof...(Args) == 0</code></td><td>空操作直接返回（<code>print_freestanding_empty_run</code>）。</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18704">L18704</a></td></tr>
    <tr><td>2</td><td><code>has_output_or_io_stream_mutex_ref_define</code></td><td>对整条记录加锁一次并转交未加锁底层引用。</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18710">L18710</a></td></tr>
    <tr><td>3</td><td><code>status_print_define&lt;line&gt;</code></td><td>将整条记录转发给设备级原子记录定制点。</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18755">L18755</a></td></tr>
    <tr><td>4</td><td><code>sizeof...(Args) == 0</code>（仅换行）</td><td>通过 <code>char_put_decay_dispatch</code> 输出单个换行符。</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18760">L18760</a></td></tr>
    <tr><td>5</td><td>语义节点（<code>pack</code> / <code>cond</code> / <code>width</code>）</td><td>交由线性发射器（<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_semantic_linear.h" data-line="994">print_semantic_linear.h:994</a>）展开。</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18770">L18770</a></td></tr>
    <tr><td>6</td><td>分级暂存 / 固定静态预留 / 运行时分散计划</td><td>检查 <code>curr + static_bound &lt;= end</code> 或直达快速入口。</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="18777">L18777–18900</a></td></tr>
    <tr><td>7</td><td>回退到 <code>print_freestanding_decay_no_pack</code></td><td>优先匹配单参数热十进制标量（L12569），再分流缓冲与非缓冲控制器。</td><td><a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="12513">L12513</a></td></tr>
  </tbody>
</table>

<h3 id="single-leaf">2.2 单参数叶子分派优先级（第 4351–4939 行）</h3>
<p>当控制器进入单参数函数 <code>print_control_single</code>（<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="4351">print_freestanding.h:4351</a>）时，按如下严格先后顺序检查概念：</p>
<ol>
  <li><code>!line &amp;&amp; print_output_retains_static_scatter</code>（<code>L4362</code>）：直接引用只读数据段地址，零拷贝写出。</li>
  <li><code>scatter_printable_for</code>（<code>L4381</code>）：调用 <code>print_scatter_define</code> 获取 <code>{base, len}</code> 切片。</li>
  <li><code>reserve_printable</code>（<code>L4492</code>）：读取编译期常数 <code>print_reserve_size</code>，写入放区 <code>[curr, end)</code> 或单次栈缓冲后 <code>write_all</code>。</li>
  <li><code>direct_printable_to</code> + 缓冲优先标记（<code>L4650</code>）与快速流式入口（<code>L4668, L4677</code>）。</li>
  <li><code>dynamic_reserve_printable</code>（<code>L4703</code>）：调用运行期 <code>print_reserve_size(tag, val)</code> 测得上界后原地或暂存写出。</li>
  <li><code>reserve_scatters_printable</code>（<code>L4756</code>）：分配有界描述符数组与小块辅助预留空间（<code>L3786</code>）。</li>
  <li><code>context_printable</code>（<code>L4761</code>）：在放区或捕获窗口内循环调用状态对象的 <code>print_context_define</code> 直至 <code>done == true</code>。</li>
  <li><code>single_pass_staging_printable</code>（<code>L4901</code>）&rarr; <code>print_define</code> 回退（<code>L4914</code>）&rarr; <code>io_null_t</code> 空操作（<code>L4924</code>）&rarr; <code>static_assert</code> 报错（<code>L4932</code>）。</li>
</ol>

<h2 id="buffered-vs-unbuffered">3. 缓冲放区（Put-Area）与无缓冲分散合并</h2>
<p>在 <code>print_freestanding_decay_no_pack</code>（<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="12578">L12578</a>）处，满足 <code>has_obuffer_basic_operations</code> 的缓冲流（如 <code>obuf_file_ref</code>、<code>obuffer_view</code>、<code>c_file_unlocked</code>）进入 <code>print_controls_buffer_impl</code>（<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="9011">L9011</a>）；无缓冲句柄（如 <code>native_file</code>、<code>posix_file</code>）进入 <code>print_controls_impl</code>（<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="8536">L8536</a>）：</p>
<ul>
  <li><strong>缓冲流（<code>obuf_file</code> / <code>obuffer_view</code>）</strong>：通过 <code>find_continuous_scatters_n</code> 与 <code>print_buffered_mixed_put_area_try</code>（<code>L9082, L7077</code>）统一检查所有参数的 <code>reserveBound + scatter.len</code> 是否小于等于剩余空间 <code>end - curr</code>。若命中，全部参数直接写入裸 <code>CharT*</code> 指针区间并仅推进一次 <code>curr</code>（<strong>0 次系统调用</strong>）。若纯预留前缀溢出剩余空间，则调用 <code>obuffer_minimum_size_flush_prepare_define</code>（<code>L766, L9160</code>）先刷出旧缓冲再原地写入。</li>
  <li><strong>无缓冲流（<code>native_file</code> / <code>posix_file</code>）</strong>：避免对每个参数单独触发系统调用。纯预留前缀将所有上界求和到单块栈缓冲后执行 1 次 <code>write_all</code>（<code>L8741</code>）；混合字面量、<code>string_view</code> 与整数的调用进入 <code>print_controls_scatters_reserve</code>（<code>L8136</code>），仅将需格式化的片段写入栈缓冲并组装 <code>io_scatter_t[]</code>，若总负载 &le; 512 字节则依 <a class="src" data-src="include/fast_io_core_impl/operations/writeimpl/scatter.h" data-line="207">writeimpl/scatter.h:207</a> 定理 11 在栈上合并为 1 次 <code>write</code>，否则调用向量化 <code>writev</code>。</li>
</ul>

<h3 id="api-print-freestanding">API：<code>operations::print_freestanding</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <bool line, typename output, typename... Args>
inline constexpr void print_freestanding(output outstm, Args &&...args);
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::operations</code>。源码位置：<a class="src" data-src="include/fast_io_core_impl/operations/printimpl/print_freestanding.h" data-line="26758">print_freestanding.h:26758</a>。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与有效取值</th><th>备注</th></tr></thead>
    <tbody>
      <tr><td>line</td><td><code>bool</code></td><td>为 <code>true</code> 时在同一记录与预留融合块末尾原子追加流字符类型对应的 <code>'\n'</code>。</td><td><code>print</code> 为 <code>false</code>，<code>println</code> 为 <code>true</code>。</td></tr>
      <tr><td>outstm</td><td><code>output</code></td><td>已衰变的流观察器或设备句柄，需满足 <code>output_device</code> / <code>has_output_or_io_stream_ref_define</code>。</td><td>外层由 <code>basic_output_operation_guard</code> 管理生命周期。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>通过 <code>!has_raw_print_arg</code> 安全检查、并经 <code>io_print_alias</code> 与 <code>io_print_forward</code> 归一化后的可打印参数。</td><td>快路径零堆内存分配。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>void</code>。返回时所有放区指针更新或系统写入已完成。</div>
  <div class="throws"><strong>异常：</strong>底层设备写入或缓冲刷出失败时抛出 <code>fast_io::error</code>（或 Herbceptions 错误码）。</div>
</div>
</div>

<h2 id="region-and-to">4. 连续内存区域（<code>oregion_view</code>）与 <code>io::to&lt;std::string&gt;</code></h2>
<p>内存区域视图不保存写指针游标；调用方须向 <code>fast_io::io::rprint</code>（<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="5139">region/impl.h:5139</a>）显式传入写入坐标 <code>pos</code>（整数、<code>fast_io::fpos</code> 或 <code>mnp::beg</code> / <code>mnp::end</code>；<code>mnp::cur</code> 在编译期被拒绝）或 <code>(off, sdir)</code>。底层的 <code>rprint_region_impl</code>（<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="2926">L2926</a>）先通过 <code>resolve_region_offset</code> 解析并验证 <code>offset &lt;= rsize</code>，再尝试 <code>try_rprint_direct_contiguous</code>（<code>L2652</code>）：若最坏静态上界不超过剩余元素容量，直接写入 <code>raw_base + offset</code>。若最坏上界超出剩余容量（例如 <code>int</code> 预留上界为 11 字节，而实际值 <code>42</code> 仅占 2 字节，目标仅剩 6 字节），则转入冷路径 <code>rprint_bounded_contiguous_cold_impl</code>（<code>L2909</code>），借助 <code>bounded_region_output_sink</code> 按实际字节完成写入，仅在真实越界时抛出 <code>parse_code::overflow</code>。</p>

<p>而在 <a class="src" data-src="include/fast_io_core_impl/to.h" data-line="2716">to.h:2716</a> 中，若目标为 <code>std::string</code> 且实参为单个不含空白符的 <code>c_space_free_print_fragment</code>，分派器会直接转交 <code>basic_general_concat_phase1_decay_ref_impl</code> 执行精确单次字符串分配（支持 <code>print_reserve_precise_size</code> 时零多余拷贝）；多参数或含空白情形则走通用 <code>inplace_to_decay</code> 暂存格式化加扫描解析（<a class="src" data-src="include/fast_io_core_impl/to.h" data-line="2642">to.h:2642,2664</a>）。</p>

<h3 id="api-rprint">API：<code>io::rprint</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
template <std::integral DefaultChar = char, typename Reg, fast_io::region_coordinate Pos, typename... Args>
    requires(details::sync_only_intent<Reg, Args...> && details::sync_rprint_endpoint<Reg>)
inline constexpr std::size_t rprint(Reg &&reg, Pos pos, Args &&...args);

template <std::integral DefaultChar = char, typename Reg, typename Off, typename Anchor, typename... Args>
    requires(details::sync_only_intent<Reg, Args...> && details::sync_rprint_endpoint<Reg> &&
             fast_io::region_seekdir_anchor<Off, Anchor>)
inline constexpr std::size_t rprint(Reg &&reg, Off off, Anchor sdir, Args &&...args);
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::io</code>。源码位置：<a class="src" data-src="include/fast_io_core_impl/operations/region/impl.h" data-line="5139">region/impl.h:5139</a>。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与有效取值</th><th>备注</th></tr></thead>
    <tbody>
      <tr><td>reg</td><td><code>Reg&amp;&amp;</code></td><td>有界连续区域或区域输出端点（如 <code>fast_io::basic_oregion_view&lt;char&gt;</code>、<code>fast_io::oregion_view</code>）。</td><td>视图本身无内部游标状态。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>region_coordinate</code> / <code>(Off, Anchor)</code></td><td>起始区域坐标（整数、<code>fpos</code>、<code>mnp::beg</code> 或非正偏移的 <code>mnp::end</code>）。</td><td><code>seek_cur</code> 在编译期被拒绝；负坐标或越界时抛出异常。</td></tr>
      <tr><td>args...</td><td><code>Args&amp;&amp;...</code></td><td>可打印参数或操纵器包。</td><td>总预留上界合适时命中零系统调用直写路径。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong><code>std::size_t</code> —— 解析后写入结束的索引（<code>resolved_offset + written</code>）。</div>
  <div class="throws"><strong>异常：</strong>解析起点或实际写入长度超过 <code>[0, size]</code> 时抛出 <code>fast_io::error</code>（<code>parse_code::overflow</code> / <code>parse_code::invalid</code>）。</div>
</div>
</div>

<h2 id="interactive">5. 交互式 Print 分派模拟器</h2>
<p>理解了安全前门、四层优先级阶梯与放区融合规则后，你可以在下方交互面板中自由增删参数预设、切换输出设备（<code>obuf_file</code>、<code>native_file</code>、<code>oregion_view</code>、<code>io::to&lt;std::string&gt;</code>）并调节剩余缓冲容量，亲自验证分派决策变化：</p>

<div class="fio-widget" data-widget="print-dispatch" data-config='{"args":["str_lit","int","mnp_hex","reserve_custom"],"device":"obuf","free":32}'></div>

<h2 id="compiled-example">6. 实测 C++26 示例：自定义 reserve / scatter / print_define 类型</h2>
<p>下方独立程序同时实现了自定义的 <code>reserve_printable</code>（<code>TagId</code>）、<code>scatter_printable</code>（<code>SliceView</code>）与 <code>print_define</code> 回退类型（<code>Point2D</code>），并输出到连续区域 <code>basic_oregion_view&lt;char&gt;</code>、内存缓冲 <code>obuffer_view</code> 以及 <code>io::to&lt;std::string&gt;</code>。经 <code>g++ -std=c++26 -O2 -I include -pthread</code> 实测编译运行：</p>

<script type="text/x-code" data-lang="cpp">
#include <array>
#include <cstddef>
#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

struct TagId { int code{}; };
inline constexpr std::size_t print_reserve_size(fast_io::io_reserve_type_t<char, TagId>) noexcept {
  return 16;
}
inline constexpr char* print_reserve_define(fast_io::io_reserve_type_t<char, TagId>, char* iter, TagId v) noexcept {
  *iter++ = '#';
  return fast_io::print_reserve_define(fast_io::io_reserve_type<char, int>, iter, v.code);
}

struct SliceView { std::string_view text{}; };
inline constexpr fast_io::basic_io_scatter_t<char> print_scatter_define(
    fast_io::io_reserve_type_t<char, SliceView>, SliceView v) noexcept {
  return {v.text.data(), v.text.size()};
}

struct Point2D { int x{}; int y{}; };
template <typename Output>
inline constexpr void print_define(fast_io::io_reserve_type_t<char, Point2D>, Output out, Point2D p) {
  fast_io::operations::print_freestanding<false>(out, "(", p.x, ",", p.y, ")");
}

int main() {
  std::array<char, 64> reg_buf{};
  fast_io::basic_oregion_view<char> reg{reg_buf.data(), reg_buf.data() + reg_buf.size()};
  std::size_t written = fast_io::io::rprint(reg, 0, "hello", 42, fast_io::mnp::hex(255u), TagId{7});
  std::string_view reg_sv{reg_buf.data(), written};

  std::array<char, 64> obuf_backing{};
  fast_io::obuffer_view obuf{obuf_backing.data(), obuf_backing.data() + obuf_backing.size()};
  fast_io::io::print(obuf, SliceView{"[vec]"}, Point2D{3, 4});
  std::string_view obuf_sv{obuf.begin_ptr, static_cast<std::size_t>(obuf.curr_ptr - obuf.begin_ptr)};

  auto hex_str = fast_io::io::to<std::string>(fast_io::mnp::hex(0x2aU));
  fast_io::io::println("region(", written, ")=", reg_sv, " obuf=", obuf_sv, " to=", hex_str);
  return 0;
}
</script>

<script type="text/x-code" data-lang="text">
region(11)=hello42ff#7 obuf=[vec](3,4) to=2a
</script>

<p>延伸阅读：<a href="#/custom-types">让对象满足概念</a> 与 <a href="#/cpo-network">概念 CPO 网络与指针收敛</a>。</p>
`
});
