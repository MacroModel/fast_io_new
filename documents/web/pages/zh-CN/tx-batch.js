FIO.page('zh-CN', 'tx-batch', {
  title: 'WAL 批提交、保存点与持久化',
  lead: 'fast_io 事务存储第 4 层：内联 512B 缓冲的 basic_write_batch 帧、12 字节小端掩码 Castagnoli CRC32C 帧头、O(1) 保存点回滚、零拷贝向量组提交以及多 ISA 硬件加速。',
  badges: [
    { kind: 'info', text: '12B 小端 WAL 帧 + 掩码 CRC32C' },
    { kind: 'ok', text: '零拷贝组提交' }
  ],
  html: String.raw`
<div class="callout note"><strong>在业务代码中使用 fast_io？</strong>请先查阅用户指南：<a href="#/tut-transactions">事务性 I/O 与持久化</a></div>
<h2 id="wal-frame-layout">1. WAL 帧线缆布局与二进制记录编码</h2>
<p><code>fast_io::tx::basic_write_batch&lt;Allocator&gt;</code>（默认别名为使用 <code>fast_io::native_global_allocator</code> 的 <code>fast_io::tx::write_batch</code>）实现了独立可用、小批次零堆分配（<code>inline_capacity = 512</code> 字节）的预写日志（WAL）帧构造器（<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="157">transactional/impl.h</a>）。</p>
<p>每个封帧（sealed）后的批次都会生成一段连续的小端线缆帧，其 12 字节帧头同时对 <code>rec_count</code> 与全部载荷字节计算掩码 Castagnoli CRC32C（<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="129">transactional/impl.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/transactional/isa_persist_crc32c.h" data-line="307">isa_persist_crc32c.h</a>）：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>字节区间</th><th>字段</th><th>字节序 / 长度</th><th>精确编码与不变量</th></tr></thead>
  <tbody>
    <tr>
      <td><code>[0..4)</code></td>
      <td>掩码 CRC32C</td>
      <td><code>uint32_t</code> LE（4 B）</td>
      <td><code>mask_crc32c(crc32c(bytes[8..end)))</code>，其中 <code>mask_crc32c(c) = ((c &gt;&gt; 15u) | (c &lt;&lt; 17u)) + 0xa282ead8u</code>（沿用 LevelDB/RocksDB 掩码规则，防止嵌套帧内出现自抵消或全零校验和碰撞）。</td>
    </tr>
    <tr>
      <td><code>[4..8)</code></td>
      <td><code>payload_size</code></td>
      <td><code>uint32_t</code> LE（4 B）</td>
      <td>等于 <code>frame_size() - 12</code>。<code>verify_frame</code> 会先检查其是否等于总帧长减 12，再计算 CRC32C。</td>
    </tr>
    <tr>
      <td><code>[8..12)</code></td>
      <td><code>rec_count</code></td>
      <td><code>uint32_t</code> LE（4 B）</td>
      <td>逻辑记录计数。直接纳入 CRC32C 校验范围 <code>bytes[8..end)</code>，因此哪怕第 8 字节翻转 1 个比特也会立即导致校验失败。</td>
    </tr>
    <tr>
      <td><code>[12..N)</code></td>
      <td>记录序列</td>
      <td>变长</td>
      <td>二进制 Put 记录：<code>[tag=1 (1B)][klen (LE32)][vlen (LE32)][key (klen B)][val (vlen B)]</code>。<br>二进制 Erase 墓碑：<code>[tag=0 (1B)][klen (LE32)][key (klen B)]</code>。<br>亦可通过 <code>io::print(wb, ...)</code> 或 <code>io::print(mnp::tx::atomic_record(wb), ...)</code> + <code>wb.add_record()</code> 追加自定义格式化记录。</td>
    </tr>
  </tbody>
</table>
</div>
<p>由于 <code>basic_write_batch</code> 同时满足 <code>stream_output_device</code>（经由立即输出缓冲 <code>basic_write_batch_ref&lt;Alloc&gt;</code>）与 <code>rollbackable_output_device</code>（将 <code>output_checkpoint_define</code> 映射至 <code>savepoint()</code>，<code>output_rollback_define</code> 映射至 <code>rollback_to(sp)</code>），将 <code>wb</code> 包裹为 <code>mnp::tx::atomic_record(wb)</code> 即可在格式化中途抛错时自动回滚至上一条已提交记录。</p>

<h2 id="interactive-wal">2. 交互式 WAL 帧检视器与单比特翻转校验</h2>
<p>在下方交互组件中添加 <code>put</code> / <code>erase</code> 记录、设置 <code>savepoint()</code> 并回滚、执行 <code>seal()</code> 或 <code>pcommit_batch</code>，然后点击任意字节（包括 <code>rec_count</code> 的 Byte 8 或载荷末尾）翻转 1 个比特，直观观察 <code>verify_batch_frame()</code> 捕获损坏：</p>
<div class="fio-widget" data-widget="tx-anim" data-config='{"tab":"wal"}'></div>

<h2 id="write-batch-api">3. <code>basic_write_batch</code> 与 <code>write_batch_savepoint</code> API 全表</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
namespace fast_io::transactional { // fast_io::tx

struct write_batch_savepoint
{
    std::size_t byte_offset{};
    std::uint_least32_t record_count{};
    friend inline constexpr bool operator==(write_batch_savepoint, write_batch_savepoint) noexcept = default;
};

template <typename Allocator = fast_io::native_global_allocator>
class basic_write_batch
{
public:
    using char_type = char;
    using output_char_type = char;
    using allocator_type = Allocator;
    static inline constexpr std::size_t header_bytes{12u};
    static inline constexpr std::size_t inline_capacity{512u};

    inline constexpr basic_write_batch() noexcept;
    basic_write_batch(basic_write_batch const &) = delete;
    basic_write_batch &operator=(basic_write_batch const &) = delete;
    basic_write_batch(basic_write_batch &&) noexcept = default;
    basic_write_batch &operator=(basic_write_batch &&) noexcept = default;

    inline constexpr void put_raw(char const *key_ptr, std::size_t key_len,
                                  char const *val_ptr, std::size_t val_len) noexcept;
    template <typename K, typename V>
    inline constexpr void put(K const &key, V const &val) noexcept;
    template <std::size_t NK, std::size_t NV>
    inline constexpr void put(char const (&key)[NK], char const (&val)[NV]) noexcept;

    inline constexpr void erase_raw(char const *key_ptr, std::size_t key_len) noexcept;
    template <typename K>
    inline constexpr void erase(K const &key) noexcept;
    template <std::size_t NK>
    inline constexpr void erase(char const (&key)[NK]) noexcept;

    [[nodiscard]] inline constexpr write_batch_savepoint savepoint() const noexcept;
    inline constexpr void rollback_to(write_batch_savepoint sp) noexcept;
    inline constexpr void clear() noexcept;
    inline constexpr void rollback() noexcept;
    inline constexpr void mark_dirty() noexcept;
    inline constexpr void add_record(std::uint_least32_t n = 1u) noexcept;

    [[nodiscard]] inline constexpr std::uint_least32_t record_count() const noexcept;
    [[nodiscard]] inline constexpr std::size_t payload_size() const noexcept;
    [[nodiscard]] inline constexpr std::size_t frame_size() const noexcept;
    [[nodiscard]] inline constexpr bool empty() const noexcept;

    inline constexpr std::uint_least32_t seal() noexcept;
    [[nodiscard]] inline constexpr char const *frame_data() noexcept;
    [[nodiscard]] inline std::byte const *frame_bytes() noexcept;
    [[nodiscard]] static inline constexpr bool verify_frame(std::byte const *first, std::size_t len) noexcept;
};

using write_batch = basic_write_batch<fast_io::native_global_allocator>;

}
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::transactional</code>（别名 <code>fast_io::tx</code>）。源码：<a class="src" data-src="include/fast_io_core_impl/concepts/transactional_io.h" data-line="122">transactional_io.h</a>、<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="158">transactional/impl.h</a>。</p>
  <table class="params">
    <thead><tr><th>方法 / 参数</th><th>类型</th><th>含义与合法取值</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>put_raw(key_ptr, key_len, val_ptr, val_len)</code></td><td><code>char const*</code>、<code>size_t</code></td><td>追加二进制 Put 记录 <code>[1][klen LE32][vlen LE32][key][val]</code> 并自增 <code>rec_count</code>。</td><td>空间足够时直接写入 512B 内联缓冲；置 <code>sealed = false</code>。</td></tr>
      <tr><td><code>put(key, val)</code></td><td>具 <code>.data(), .size()</code> 的范围或 <code>char const (&amp;)[N]</code></td><td>将键/值字节范围转发至 <code>put_raw</code>。</td><td>字符数组字面量重载自动去除末尾 NUL 终止符。</td></tr>
      <tr><td><code>erase_raw(key_ptr, key_len)</code> / <code>erase(key)</code></td><td><code>char const*</code>、<code>size_t</code> / 范围或字面量</td><td>追加二进制删除墓碑 <code>[0][klen LE32][key]</code> 并自增 <code>rec_count</code>。</td><td>字面量同样剥离末尾 NUL；标记为脏状态。</td></tr>
      <tr><td><code>savepoint()</code> / <code>rollback_to(sp)</code></td><td><code>write_batch_savepoint</code></td><td>O(1) 捕获 <code>{byte_offset, record_count}</code>；当 <code>sp.byte_offset &lt;= current_offset</code> 时 <code>rollback_to(sp)</code> 以 O(1) 恢复游标与记录数。</td><td>自动支撑 <code>mnp::tx::atomic_record(wb)</code> 与 <code>tx::rollback_guard{wb}</code>。</td></tr>
      <tr><td><code>clear()</code> / <code>rollback()</code></td><td><code>void</code></td><td>O(1) 将游标重置到第 12 字节（零化帧头）并清零 <code>rec_count</code>，保留已分配容量以供复用。</td><td><code>rollback()</code> 直接调用 <code>clear()</code>。</td></tr>
      <tr><td><code>add_record(n = 1u)</code> / <code>mark_dirty()</code></td><td><code>uint_least32_t n</code></td><td>通过 <code>io::print(wb, ...)</code> 流式追加自定义记录后手动将 <code>rec_count</code> 增加 <code>n</code>；<code>mark_dirty()</code> 使封帧缓存失效。</td><td>经由 <code>obuffer_curr</code> 写入时会自动触发 <code>mark_dirty()</code>。</td></tr>
      <tr><td><code>record_count()</code>、<code>payload_size()</code>、<code>frame_size()</code>、<code>empty()</code></td><td>查询器</td><td>分别返回逻辑记录数、<code>total - 12</code> 载荷字节数、<code>12 + payload</code> 总帧长以及 <code>payload_size() == 0 &amp;&amp; rec_count == 0</code>。</td><td><code>frame_size()</code> 恒 <code>&ge; 12</code>。</td></tr>
      <tr><td><code>seal()</code>、<code>frame_data()</code>、<code>frame_bytes()</code></td><td>封帧函数</td><td><code>seal()</code> 写入小端 <code>psize</code> 与 <code>rec_count</code>，计算 <code>crc32c(bytes[8..end))</code> 并写入掩码值到 <code>[0..4)</code>；<code>frame_data()</code>/<code>frame_bytes()</code> 若未封帧则自动封帧。</td><td><code>seal()</code> 与 <code>frame_data()</code> 支持 <code>consteval</code> 编译期求值。</td></tr>
      <tr><td><code>verify_frame(first, len)</code></td><td><code>std::byte const*</code>、<code>size_t</code></td><td>检查 <code>first != nullptr &amp;&amp; len &ge; 12</code>、<code>psize == len - 12</code> 以及 <code>unmask_crc32c(hdr_crc) == crc32c(first + 8, 4 + psize)</code>。</td><td>静态方法，逻辑与 <code>operations::tx::verify_batch_frame</code> 一致。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> <code>seal()</code> 返回掩码 <code>uint_least32_t</code> CRC；<code>frame_data()</code> 返回 <code>char const*</code>；<code>frame_bytes()</code> 返回 <code>std::byte const*</code>；<code>verify_frame</code> 返回 <code>bool</code>。</div>
  <div class="throws"><strong>异常：</strong> <code>basic_write_batch</code> 的全部成员函数均保证 <code>noexcept</code>。</div>
</div>
</div>

<h2 id="commit-operations">4. WAL 批提交与向量组提交原语（<code>fast_io::operations::tx</code>）</h2>
<p>批提交操作位于 <code>fast_io::operations::tx</code>（<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="877">transactional/impl.h</a>），其异步 <code>mnp::async</code> 对应版本定义于 <a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="5315">positioned_region.h</a>：</p>
<div class="api">
<script type="text/x-code" data-lang="cpp">
namespace fast_io::operations::tx {

template <typename Alloc, typename OutS>
inline std::size_t commit_batch(
    fast_io::tx::basic_write_batch<Alloc> &batch, OutS &&out_s,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none);

template <typename Alloc, typename OutP, fast_io::positioned_coordinate Pos>
inline fast_io::intfpos_t pcommit_batch(
    fast_io::tx::basic_write_batch<Alloc> &batch, OutP &&out_p, Pos pos,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none,
    bool require_torn_safe = false);

template <typename Alloc, typename OutP, typename Off, typename Anchor>
    requires(fast_io::positioned_seekdir_anchor<Off, Anchor>)
inline fast_io::intfpos_t pcommit_batch(
    fast_io::tx::basic_write_batch<Alloc> &batch, OutP &&out_p, Off off, Anchor sdir,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none,
    bool require_torn_safe = false);

template <std::contiguous_iterator BatchIter, typename OutP, fast_io::positioned_coordinate Pos>
inline fast_io::intfpos_t pcommit_batches(
    BatchIter first, BatchIter last, OutP &&out_p, Pos pos,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::data_only,
    bool require_torn_safe = false);

template <std::contiguous_iterator BatchIter, typename OutP, typename Off, typename Anchor>
    requires(fast_io::positioned_seekdir_anchor<Off, Anchor>)
inline fast_io::intfpos_t pcommit_batches(
    BatchIter first, BatchIter last, OutP &&out_p, Off off, Anchor sdir,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::data_only,
    bool require_torn_safe = false);

template <typename Alloc, typename OutR, fast_io::region_coordinate Pos>
inline std::size_t rcommit_batch(
    fast_io::tx::basic_write_batch<Alloc> &batch, OutR &&out_r, Pos pos,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none,
    bool require_torn_safe = false);

template <typename Alloc, typename OutR, typename Off, typename Anchor>
    requires(fast_io::region_seekdir_anchor<Off, Anchor>)
inline std::size_t rcommit_batch(
    fast_io::tx::basic_write_batch<Alloc> &batch, OutR &&out_r, Off off, Anchor sdir,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none,
    bool require_torn_safe = false);

template <std::contiguous_iterator BatchIter, typename OutR, fast_io::region_coordinate Pos>
inline std::size_t rcommit_batches(
    BatchIter first, BatchIter last, OutR &&out_r, Pos pos,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none,
    bool require_torn_safe = false);

template <std::contiguous_iterator BatchIter, typename OutR, typename Off, typename Anchor>
    requires(fast_io::region_seekdir_anchor<Off, Anchor>)
inline std::size_t rcommit_batches(
    BatchIter first, BatchIter last, OutR &&out_r, Off off, Anchor sdir,
    fast_io::tx::durability_mode mode = fast_io::tx::durability_mode::none,
    bool require_torn_safe = false);

[[nodiscard]] inline constexpr bool verify_batch_frame(std::byte const *first, std::size_t len) noexcept;

}
</script>
<div class="api-body">
  <p>命名空间：<code>fast_io::operations::tx</code>。源码：<a class="src" data-src="include/fast_io_core_impl/operations/transactional/impl.h" data-line="880">transactional/impl.h</a>、<a class="src" data-src="include/fast_io_freestanding_impl/async/positioned_region.h" data-line="5315">positioned_region.h</a>。</p>
  <table class="params">
    <thead><tr><th>参数</th><th>类型 / 概念约束</th><th>含义与合法取值</th><th>默认值 / 说明</th></tr></thead>
    <tbody>
      <tr><td>batch</td><td><code>basic_write_batch&lt;Alloc&gt;&amp;</code></td><td>待提交批次（通过 <code>frame_bytes()</code> 自动封帧）并整帧写出。</td><td>接收非常量引用，确保脏批次自动封帧。</td></tr>
      <tr><td>first, last</td><td><code>BatchIter</code>（<code>std::contiguous_iterator</code>）</td><td>连续批次范围，经 64 项栈上 <code>write_batch_scatter_span</code> 零拷贝汇聚为单次 <code>pwritev2</code> / <code>IORING_OP_WRITEV</code> 调用。</td><td>空范围在 <code>mode != none</code> 时仍执行 <code>sync</code>；单批次自动走单帧快速路径。</td></tr>
      <tr><td>out_s / out_p / out_r</td><td><code>OutS</code>（S）/ <code>OutP</code>（P）/ <code>OutR</code>（R）或 <code>mnp::async(...)</code></td><td>目标端或区域。<code>pcommit_batch</code> 将 <code>RWF_DSYNC</code>/<code>RWF_SYNC</code>/<code>RWF_ATOMIC</code> 熔合进单次系统调用（异步时提交单条 <code>IORING_OP_WRITE</code> SQE）。</td><td><code>rcommit_batch*</code> 先验证整组字节范围，不越界才写入，溢出一律零污染。</td></tr>
      <tr><td>pos / off, sdir</td><td><code>positioned_coordinate</code> / <code>region_coordinate</code> 或 <code>(Off, Anchor)</code></td><td>首帧起始坐标：<code>P</code> 支持整数、<code>mnp::fpos</code>、<code>beg</code>/<code>cur</code>/<code>end</code>；<code>R</code> 支持非 <code>cur</code> 坐标。</td><td>解析后负偏移、区域上 <code>seek_cur</code> 或正 <code>seek_end</code> 均在写入前拦截抛错。</td></tr>
      <tr><td>mode</td><td><code>durability_mode</code></td><td>随写入原子生效或写入后执行的持久性屏障等级。</td><td><code>pcommit_batches</code> 默认 <code>data_only</code>；其余 4 个函数默认 <code>none</code>。</td></tr>
      <tr><td>require_torn_safe</td><td><code>bool</code></td><td>是否强制硬件/内核 <code>RWF_ATOMIC</code>（或对齐 2 的幂区域 / <code>file_region</code> 原子写）。</td><td>默认 <code>false</code>；不支持时确定性抛错。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> <code>commit_batch</code> 返回写入帧字节数（<code>size_t</code>）；<code>pcommit_batch*</code> 返回下一偏移（<code>intfpos_t</code>）；<code>rcommit_batch*</code> 返回下一区域偏移（<code>size_t</code>）。传入 <code>mnp::async</code> 时返回可等待体或 <code>task&lt;...&gt;</code>；<code>verify_batch_frame</code> 返回 <code>bool</code>。</div>
  <div class="throws"><strong>异常：</strong> <code>verify_batch_frame</code> 为 <code>noexcept</code>；批提交在负偏移、区域溢出（写入前即拦截）、不支持 <code>require_torn_safe</code> 或底层 I/O 失败时抛出异常。</div>
</div>
</div>

<h2 id="isa-crc32c-persist">5. 多 ISA 硬件加速 Castagnoli CRC32C 与 PMEM 持久化</h2>
<p>在 <a class="src" data-src="include/fast_io_core_impl/operations/transactional/isa_persist_crc32c.h" data-line="1">isa_persist_crc32c.h</a> 与 <a class="src" data-src="include/fast_io_core_impl/intrinsics/crc32.h" data-line="234">crc32.h</a> 中，Castagnoli CRC32C（多项式 <code>0x1edc6f41</code>，反转值 <code>0x82f63b78</code>）及 PMEM 缓存行刷出在编译期与运行期按架构自动分派：</p>
<div class="table-wrap">
<table>
  <thead><tr><th>子系统</th><th>目标 ISA / 路径</th><th>硬件分派与内核策略</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>CRC32C</strong></td>
      <td><code>if consteval</code></td>
      <td>编译期 256 项查找表 <code>crc32c_tb</code>（经 <code>consteval</code> 静态断言验证：<code>crc32c("123456789", 9) == 0xE3069283u</code>）。</td>
    </tr>
    <tr>
      <td><strong>CRC32C</strong></td>
      <td>x86 / x86_64（<a class="src" data-src="include/fast_io_core_impl/intrinsics/crc32.h" data-line="457">crc32.h</a>）</td>
      <td>运行期 CPUID + XCR0 探测依次选择：<strong>VPCLMULQDQ + AVX2</strong>（<code>len &ge; 256</code> 时 256-bit 4 路 128B 无进位折叠）&rarr; <strong>PCLMULQDQ</strong>（128-bit 4 路 64B 折叠）&rarr; <strong>SSE4.2</strong> 3 路并行 <code>CRC32Q</code>（192B 条带经 512B 紧凑半字节移位矩阵 <code>crc32_nibble_shift_matrix</code> 合并后处理 8/4/2/1B 尾部）&rarr; 标量查表。</td>
    </tr>
    <tr>
      <td><strong>CRC32C</strong></td>
      <td>AArch64（<a class="src" data-src="include/fast_io_core_impl/intrinsics/crc32.h" data-line="709">crc32.h</a>）</td>
      <td><code>__ARM_FEATURE_CRC32</code> 或 Linux <code>getauxval(AT_HWCAP)</code> 第 7 位触发 3 路 ILP <code>CRC32CX</code>/<code>CRC32CW</code>/<code>CRC32CB</code>（768B 与 192B 并行条带 + 8/4/1B 尾部）。</td>
    </tr>
    <tr>
      <td><strong>PMEM 刷盘</strong></td>
      <td>x86 / ARM64 / RV64 / PPC64（<a class="src" data-src="include/fast_io_core_impl/operations/transactional/isa_persist_crc32c.h" data-line="169">isa_persist_crc32c.h</a>）</td>
      <td>x86 CPUID leaf 7 依次优先 <code>CLWB</code>（EBX bit 24）&gt; <code>CLFLUSHOPT</code>（bit 23）&gt; <code>CLFLUSH</code> + <code>SFENCE</code>；ARM64 读取 <code>CTR_EL0</code> 缓存行大小并检测 <code>AT_HWCAP</code> bit 16 选择 <code>DC CVAP</code> &gt; <code>DC CVAC</code> + <code>DSB ISH</code>；RISC-V <code>Zicbom</code> 发射 <code>cbo.clean</code> + <code>fence rw, rw</code>；PPC64 发射 <code>dcbst</code>（128B）+ <code>sync</code>。</td>
    </tr>
  </tbody>
</table>
</div>

<h2 id="verified-examples">6. 已编译验证的 C++26 示例</h2>
<p>以下程序综合演练 <code>put</code>、<code>erase</code>、<code>savepoint</code>/<code>rollback_to</code>、经 <code>mnp::tx::atomic_record(wb)</code> 的格式化追加、<code>pcommit_batch</code>、Byte 8（<code>rec_count</code>）单比特损坏检测及异步向量组提交 <code>pcommit_batches</code>，经 GCC 15.2 实测输出：</p>
<script type="text/x-code" data-lang="cpp" data-title="tx_batch_wal.cc">
#include <fast_io.h>
#include <fast_io_device.h>
#include <cstddef>
#include <vector>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace tx = fast_io::tx;
namespace tx_ops = fast_io::operations::tx;

int main()
{
    tx::write_batch wb{};
    wb.put("user:1001", "Alice");
    auto const sp = wb.savepoint();
    wb.put("user:temp", "discard_me");
    wb.erase("user:0999");
    auto const before_rb_cnt = wb.record_count();
    wb.rollback_to(sp);

    io::print(mnp::tx::atomic_record(wb), "|META=", 99);
    wb.add_record();
    auto const sealed_crc = wb.seal();

    fast_io::native_file wal{fast_io::io_temp};
    auto const next_off = tx_ops::pcommit_batch(wb, wal, 0, tx::durability_mode::data_only);

    std::vector<std::byte> disk(wb.frame_size());
    fast_io::operations::pread_all_bytes(wal, 0, disk.data(), disk.size());
    bool ok_initial = tx_ops::verify_batch_frame(disk.data(), disk.size());

    // 翻转帧头第 8 字节（rec_count）的 1 个比特，验证其受 CRC32C 保护
    disk[8] ^= std::byte{0x01};
    bool ok_corrupt_hdr = tx_ops::verify_batch_frame(disk.data(), disk.size());
    disk[8] ^= std::byte{0x01};

    // 异步向量组提交 2 个批次
    tx::write_batch grp[2];
    grp[0].put("kA", "valA");
    grp[1].erase("kB");
    auto const grp_end = tx_ops::pcommit_batches(
        grp, grp + 2, mnp::async(wal), next_off, tx::durability_mode::data_only).get();

    io::println("before_rb_cnt=", before_rb_cnt,
                " final_cnt=", wb.record_count(),
                " payload_bytes=", wb.payload_size(),
                " frame_bytes=", wb.frame_size(),
                " masked_crc=0x", mnp::hex(sealed_crc),
                " next_off=", next_off,
                " verify_ok=", ok_initial,
                " verify_after_bitflip=", ok_corrupt_hdr,
                " grp_end=", grp_end);
    return 0;
}
</script>
<script type="text/x-code" data-lang="text" data-title="实测输出 (g++ -std=c++26 -O2 -I include -pthread)">
before_rb_cnt=3 final_cnt=2 payload_bytes=31 frame_bytes=43 masked_crc=0xc37dd6f5 next_off=43 verify_ok=1 verify_after_bitflip=0 grp_end=89
</script>
`
});
