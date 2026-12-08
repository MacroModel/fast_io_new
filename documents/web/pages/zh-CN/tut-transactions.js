FIO.page('zh-CN', 'tut-transactions', {
  title: '事务性 I/O 与持久化',
  lead: '杜绝半截写坏记录，强制硬件防撕裂写与崩溃持久化屏障，自动回滚未提交缓冲，并提交带 CRC32C 校验的 WAL 事务日志批次。',
  badges: [
    { text: '用户指南', kind: 'info' },
    { text: 'mnp::tx::*', kind: 'ok' }
  ],
  html: String.raw`
<h2 id="four-guarantees">1. 按需选用的四级事务与持久化保障</h2>
<p><code>fast_io</code> 将事务包装器统一放在 <code>fast_io::mnp::tx::*</code> 下，并将显式屏障、回滚和 WAL 批提交放在 <code>fast_io::tx::*</code> 与 <code>fast_io::operations::tx::*</code> 命名空间中。按业务场景自由启用所需级别：</p>
<ol>
  <li><strong>整条记录“全有或全无”（<code>mnp::tx::atomic_record</code>）：</strong> 会在修改目标缓冲或区域中的任何字节<strong>之前</strong>先检查边界与格式化成败；一旦越界立即拒绝写入，零脏字节残留。</li>
  <li><strong>物理防撕裂写（<code>mnp::tx::torn_safe</code> / <code>atomic_*write_all_bytes</code>）：</strong> 通过单次不可分割的硬件或内核写（如 Linux <code>RWF_ATOMIC</code>）或自然对齐的 2 的幂次内存写完成更新；若设备无法保证防撕裂则直接失败，绝不静默拆写。</li>
  <li><strong>崩溃持久化屏障（<code>mnp::tx::dsync</code> / <code>fsync</code> / <code>fullfsync</code> / <code>persist</code>）：</strong> 落盘文件数据、元数据、物理磁盘写缓存或持久内存（PMEM）CPU 缓存行。</li>
  <li><strong>WAL 事务批次（<code>tx::write_batch</code>）：</strong> 构造带 Castagnoli CRC32C 校验的键值对/删除批记录，配合 <code>savepoint()</code> / <code>rollback_to()</code> 回退暂存操作，再以 <code>pcommit_batch</code> 或 <code>rcommit_batch</code> 写入日志帧。</li>
</ol>

<h2 id="interactive-demo">2. 交互式原子记录与持久化演示</h2>
<p>在下方演示组件中尝试向 <code>mnp::tx::atomic_record(reg)</code> 注入越界写入，直观确认目标内存一字节未改，并切换选项卡查看持久化级别与 WAL CRC32C 帧结构：</p>
<div class="fio-widget" data-widget="tx-anim" data-config='{"tab":"atomic_record"}'></div>

<h2 id="indicators-and-guards">3. 记录保护、回滚守卫与持久化屏障</h2>

<h3 id="api-tx-wrappers">3.1 端点包装器（<code>mnp::tx::*</code>）与 <code>tx::rollback_guard</code></h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
namespace mnp = fast_io::mnp;
namespace tx = fast_io::tx;
namespace tx_ops = fast_io::operations::tx;

// 1. 区域或流上的整条记录保护：
auto n = fast_io::io::rprint(mnp::tx::atomic_record(reg), 0u, "TX=", 2026);

// 2. 文件或持久内存区域上的持久化包装器：
auto p1 = fast_io::io::pprint(mnp::tx::dsync(file), mnp::beg(0), "REC1\n");
auto p2 = fast_io::io::pprint(mnp::tx::fsync(file), mnp::end(0), "REC2\n");
auto p3 = fast_io::io::pprint(mnp::tx::fullfsync(file), 0, "FULL");
auto p4 = fast_io::io::rprint(mnp::tx::persist(pmem_reg), 0u, "PMEM");
auto p5 = fast_io::io::pprint(mnp::tx::torn_safe(file), 0, blk4096);

// 3. RAII 回滚守卫与手动检查点/回滚：
{
	tx::rollback_guard guard{obuf_vw};
	fast_io::io::print(obuf_vw, "HDR=", 1);
	guard.commit(); // 若未调用 commit() 或中途抛出异常，析构时自动回滚写游标
}
auto cp = tx_ops::checkpoint(obuf_vw);
tx_ops::rollback(obuf_vw, cp);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数 / 包装器</th><th>类型</th><th>传入规则</th><th>行为与说明</th></tr></thead>
    <tbody>
      <tr><td><code>ep</code></td><td>文件、内存区域、缓冲视图或已包装端点</td><td>传给 <code>atomic_record</code>、<code>torn_safe</code>、<code>dsync</code>、<code>fsync</code>、<code>fullfsync</code>、<code>persist</code> 或 <code>durable&lt;Mode&gt;</code> 的目标端点。</td><td>支持按任意顺序嵌套多个 <code>mnp::tx::*</code> 包装器，系统自动按更强持久化语义合并。</td></tr>
      <tr><td><code>Mode</code></td><td><code>tx::durability_mode</code></td><td><code>mnp::tx::durable&lt;Mode&gt;(ep)</code> 或 <code>torn_safe&lt;Mode&gt;(ep)</code> 的模板参数：<code>none</code>、<code>pmem_persist</code>、<code>data_only</code>、<code>full_metadata</code>、<code>full_physical</code>。</td><td>对应关系：<code>dsync</code> = <code>data_only</code>，<code>fsync</code> = <code>full_metadata</code>，<code>fullfsync</code> = <code>full_physical</code>，<code>persist</code> = <code>pmem_persist</code>。</td></tr>
      <tr><td><code>dev</code>（<code>rollback_guard</code> / <code>checkpoint</code> / <code>rollback</code>）</td><td>支持回滚的输出缓冲视图或 <code>tx::write_batch</code></td><td>传给 <code>tx::rollback_guard{dev}</code>、<code>tx_ops::checkpoint(dev)</code> 或 <code>tx_ops::rollback(dev, cp)</code>。</td><td>可用于 <code>obuffer_view</code>、动态缓冲和 <code>tx::write_batch</code>。确保 <code>dev</code> 生命周期长于 <code>guard</code>。</td></tr>
      <tr><td><code>cp</code></td><td>检查点令牌</td><td>先前由 <code>tx_ops::checkpoint(dev)</code> 返回的状态快照。</td><td>在 O(1) 时间内将写指针恢复至检查点位置。</td></tr>
    </tbody>
  </table>
  <div class="returns"><strong>返回值：</strong> 各包装器函数返回包装后端点，直接配合 <code>io::print</code>、<code>io::pprint</code>、<code>io::rprint</code> 与 <code>io::*transmit*</code> 使用；<code>rollback_guard::commit()</code> 和 <code>rollback()</code> 返回 <code>void</code>。</div>
  <div class="throws"><strong>异常：</strong> 在有界区域中触发 <code>atomic_record</code> 越界会在不改变目标任何字节的情况下抛出 <code>fast_io::error</code>；若底层设备不支持防撕裂写，<code>torn_safe</code> 会直接抛异常而非退化为拆分写。</div>
</div>
</div>

<h3 id="api-tx-barriers">3.2 显式持久化屏障与防撕裂块写入</h3>
<div class="api">
<script type="text/x-code" data-lang="cpp">
tx_ops::sync_data(file);
tx_ops::sync_all(file);
tx_ops::sync_physical(file);
tx_ops::sync_range(file, fast_io::mnp::beg(0), len, tx::durability_mode::data_only);
tx_ops::persist_region(pmem_reg, fast_io::mnp::end(-64), 64u);

tx_ops::atomic_pwrite_all_bytes(file, 0, src, len, tx::durability_mode::data_only);
tx_ops::atomic_rwrite_all_bytes(pmem_reg, 64u, blk, 64u, tx::durability_mode::pmem_persist);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>参数</th><th>类型</th><th>传入规则</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>dev</code> / <code>reg</code></td><td>文件、缓冲或区域</td><td>目标文件设备或持久内存区域视图。</td><td>两类函数均可配合 <code>mnp::async(dev)</code> 异步执行。</td></tr>
      <tr><td><code>pos</code> / <code>off, anchor</code></td><td><code>intfpos_t</code>、<code>fpos</code> 或 <code>mnp::beg</code>/<code>cur</code>/<code>end</code></td><td><code>sync_range</code> 与 <code>atomic_pwrite_all_bytes</code> 遵循定位（P）坐标规则（<code>beg &ge; 0</code>、不移动游标的 <code>cur</code>、<code>end</code>）。<code>persist_region</code> 与 <code>atomic_rwrite_all_bytes</code> 遵循区域（R）坐标规则（仅 <code>beg &ge; 0</code>、<code>end &le; 0</code>；静态 <code>cur</code> 编译失败，动态正值 <code>mnp::end(+n)</code> 抛出 <code>fast_io::error (Invalid argument)</code>）。</td><td>在连续内存区域上，<code>atomic_rwrite_all_bytes</code> 会检查 <code>bytes</code> 为非零 2 的幂次且 <code>offset</code> 与其对齐。</td></tr>
      <tr><td><code>src, bytes</code>（或 <code>first, last</code>）</td><td><code>void const*</code>, <code>std::size_t</code></td><td>待原子写入的源数据切片。</td><td>在修改目标区域前先完成完整边界与对齐检查。</td></tr>
      <tr><td><code>mode</code></td><td><code>tx::durability_mode</code></td><td>紧随或融合于写入后的持久化等级。</td><td><code>sync_range</code> 默认 <code>data_only</code>，原子写函数默认 <code>none</code>。</td></tr>
    </tbody>
  </table>
</div>
</div>

<h2 id="wal-batches">4. 构建与提交 WAL 日志批次（<code>tx::write_batch</code>）</h2>
<div class="api">
<script type="text/x-code" data-lang="cpp">
tx::write_batch wb;
wb.put("acct:1", "100");
auto sp = wb.savepoint();
wb.put("acct:tmp", "999");
wb.erase("acct:old");
wb.rollback_to(sp);
wb.put(std::string_view{"acct:2"}, std::string_view{"250"});

auto next_p = tx_ops::pcommit_batch(wb, wal_file, 0, fast_io::seek_end, tx::durability_mode::data_only);
auto next_r = tx_ops::rcommit_batch(wb, mem_reg, fast_io::mnp::beg(0));
bool valid = tx_ops::verify_batch_frame(frame_bytes, frame_len);
</script>
<div class="api-body">
  <table class="params">
    <thead><tr><th>接口 / 参数</th><th>类型</th><th>传入规则</th><th>说明</th></tr></thead>
    <tbody>
      <tr><td><code>wb.put(key, val)</code> / <code>put_raw</code></td><td>字符串字面量、成对具备 <code>.data()/size()</code> 的区间或原始指针</td><td>追加写入记录并递增 <code>record_count()</code>。</td><td>勿将字符串字面量键与 <code>std::string_view</code> 值直接混传；统一转为 <code>std::string_view</code> 或调用 <code>put_raw(kp, kl, vp, vl)</code>。</td></tr>
      <tr><td><code>wb.erase(key)</code> / <code>erase_raw</code></td><td>字面量、区间或指针加长度</td><td>追加一条逻辑删除墓碑记录。</td><td>同样支持通过 <code>io::print(wb, ...)</code> 后接 <code>wb.add_record()</code> 追加格式化记录。</td></tr>
      <tr><td><code>sp</code>（<code>savepoint()</code> / <code>rollback_to(sp)</code>）</td><td><code>tx::write_batch_savepoint</code></td><td>以 O(1) 开销记录当前字节位置与记录计数快照，回退时原地截断。</td><td>调用 <code>wb.clear()</code> 清空全批次并保留已分配容量。</td></tr>
      <tr><td><code>pcommit_batch</code> / <code>pcommit_batches</code></td><td><code>wb</code>（或区间）、<code>out_p</code>、P 坐标、<code>mode</code>、<code>require_torn_safe</code></td><td>封入 12 字节 Castagnoli CRC32C 帧头并写入定位文件（<code>pos</code> 或 <code>(off, anchor)</code>）。</td><td>支持 <code>mnp::beg</code>/<code>cur</code>/<code>end</code> 及 <code>seek_beg</code>/<code>seek_cur</code>/<code>seek_end</code>，返回写后文件偏移。</td></tr>
      <tr><td><code>rcommit_batch</code> / <code>rcommit_batches</code></td><td><code>wb</code>（或区间）、<code>out_r</code>、R 坐标、<code>mode</code>、<code>require_torn_safe</code></td><td>封帧并写入有界内存区域（仅允许 <code>beg &ge; 0</code> 与 <code>end &le; 0</code>；遇到越界或非法坐标立即拒绝且不污染原内存）。</td><td>返回写后区域偏移（<code>std::size_t</code>）。</td></tr>
      <tr><td><code>verify_batch_frame(first, len)</code></td><td><code>std::byte const*</code>, <code>std::size_t</code></td><td>校验帧长、帧头记录计数以及全帧 Masked CRC32C 校验和。</td><td>帧完整返回 <code>true</code>，发生截断或任意位翻转立即返回 <code>false</code>。</td></tr>
    </tbody>
  </table>
</div>
</div>

<h2 id="verified-example">5. 完整可编译示例（C++26）</h2>
<p>使用 <code>g++ -std=c++26 -O2 -I include -pthread</code> 编译并运行通过：</p>
<script type="text/x-code" data-lang="cpp" data-title="transactions_guide_demo.cc">
#include <cstddef>
#include <cstring>
#include <string_view>
#include <vector>
#include <fast_io.h>
#include <fast_io_device.h>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;
namespace tx = fast_io::tx;
namespace tx_ops = fast_io::operations::tx;

int main()
{
	// 1. atomic_record：区域溢出时零字节被污染
	char arena[16];
	std::memset(arena, '#', sizeof(arena));
	fast_io::oregion_view reg{arena, sizeof(arena)};
	bool ovf_caught{};
	try
	{
		(void)io::rprint(mnp::tx::atomic_record(reg), 0u, "0123456789ABCDEF!"); // 17B > 16B
	}
	catch (...)
	{
		ovf_caught = true;
	}
	auto const reg_end = io::rprint(mnp::tx::atomic_record(reg), 0u, "TX=", 2026);

	// 2. rollback_guard + 显式 checkpoint / rollback
	char obuf[32]{};
	fast_io::obuffer_view obv{obuf, obuf + sizeof(obuf)};
	io::print(obv, "HDR|");
	{
		tx::rollback_guard guard{obv};
		io::print(obv, "DISCARD");
	}
	auto const cp = tx_ops::checkpoint(obv);
	io::print(obv, "TEMP");
	tx_ops::rollback(obv, cp);
	{
		tx::rollback_guard guard{obv};
		io::print(obv, "OK=1");
		guard.commit();
	}

	// 3. 在对齐连续内存区域上演示原子防撕裂写与持久化
	alignas(64) std::byte pmem[128]{};
	fast_io::byte_oregion_view breg{pmem, sizeof(pmem)};
	alignas(64) std::byte blk64[64];
	std::memset(blk64, 0x5A, sizeof(blk64));
	tx_ops::atomic_rwrite_all_bytes(breg, 64u, blk64, sizeof(blk64), tx::durability_mode::pmem_persist);
	tx_ops::persist_region(breg, mnp::end(-64), 64u);

	// 4. 在文件上使用 dsync + sync_range
	fast_io::native_file wal{fast_io::io_temp};
	auto const p1 = io::pprint(mnp::tx::dsync(wal), mnp::beg(0), "REC1\n");
	tx_ops::sync_range(wal, mnp::beg(0), static_cast<std::size_t>(p1), tx::durability_mode::data_only);

	// 5. write_batch + savepoint + pcommit_batch(end) + rcommit_batch + verify_batch_frame
	tx::write_batch wb;
	wb.put("acct:1", "100");
	auto const sp = wb.savepoint();
	wb.put("acct:tmp", "999");
	wb.erase("acct:old");
	wb.rollback_to(sp);
	wb.put("acct:2", "250");

	auto const next_p = tx_ops::pcommit_batch(wb, wal, 0, fast_io::seek_end, tx::durability_mode::data_only);

	char rwal_buf[64]{};
	fast_io::oregion_view rwal{rwal_buf, sizeof(rwal_buf)};
	auto const next_r = tx_ops::rcommit_batch(wb, rwal, -static_cast<std::ptrdiff_t>(wb.frame_size()), fast_io::seek_end);

	std::vector<std::byte> raw(wb.frame_size());
	fast_io::operations::pread_all_bytes(wal, p1, raw.data(), raw.size());
	bool ok_valid = tx_ops::verify_batch_frame(raw.data(), raw.size());
	raw[8] ^= std::byte{0x01};
	bool ok_corrupt = tx_ops::verify_batch_frame(raw.data(), raw.size());

	io::println("ovf=", ovf_caught,
				" arena=", std::string_view{arena, sizeof(arena)},
				" reg_end=", reg_end,
				" obv=", std::string_view{obv.begin(), obv.curr_ptr},
				" pmem64=0x", mnp::hex(static_cast<unsigned>(pmem[64])),
				" p1=", p1,
				" cnt=", wb.record_count(),
				" fsz=", wb.frame_size(),
				" next_p=", next_p,
				" next_r=", next_r,
				" ok=", ok_valid,
				" corrupt=", ok_corrupt);
}
</script>
<script type="text/x-code" data-lang="text" data-title="实测输出 (g++ -std=c++26 -O2 -pthread)">
ovf=1 arena=TX=2026######### reg_end=7 obv=HDR|OK=1 pmem64=0x5a p1=5 cnt=2 fsz=48 next_p=53 next_r=64 ok=1 corrupt=0
</script>

<h2 id="pitfalls">6. 常见陷阱</h2>
<ul>
  <li><strong>在 <code>wb.put</code> 中混传字符串字面量与 <code>std::string_view</code>：</strong> 若一边是字面量而另一边是 <code>string_view</code>，请写成 <code>wb.put(std::string_view{"k"}, sv)</code> 或改用 <code>wb.put_raw(...)</code>。</li>
  <li><strong>对区域传入正值 <code>mnp::end(+n)</code>：</strong> 向 <code>rcommit_batch</code> 或 <code>atomic_rwrite_all_bytes</code> 传入运行期正偏移 <code>mnp::end(+n)</code> 会直接抛出 <code>fast_io::error (Invalid argument)</code>；编译期已知的正偏移常量则在编译时拒绝。</li>
</ul>

<div class="callout note">
  <p class="callout-title">想了解底层实现原理？</p>
  <p>请阅读开发者文档中的 <a href="#/transactional">事务与持久性：防撕裂写、CRC32C 与持久化</a> 和 <a href="#/tx-batch">WAL 日志批次状态机与恢复</a>，查看 <code>RWF_ATOMIC</code> 检测、CPU 缓存行刷写指令及 WAL 二进制帧布局。</p>
</div>
`
});
