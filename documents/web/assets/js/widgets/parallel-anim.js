/* =========================================================================
   parallel-anim widget: Interactive visualizer for fast_io multithreading
   Covers: mnp::parallel*, work_stealing_pool, mnp::parallel_range,
   blocked_range, Two-Pass Prefix-Sum Print (Theorem 16), Hierarchical
   CCX/L3 -> NUMA -> Remote Stealing (Theorem 19), Pool=1 Single-Thread
   Fallback (Theorem 18), and Chase-Lev Deque (push/pop @ bottom, steal @ top).
   ========================================================================= */
(function () {
  'use strict';

  const DEFAULT_ITEMS = ['42', '1024', 'fast_io', '7', '999999', 'cpp20', '0', 'simd', '-128', 'avx512', '3.14', 'work'];
  const SKEWED_ITEMS = ['1', '0xDEADBEEF_CAFEBABE', '2', '3', 'simd_avx512_kernel', '4', '5', '6', 'parallel_numa_slab', '7', '8', '9'];

  const HINTS = [
    'parallel',
    'parallel_static',
    'parallel_affinity',
    'parallel_numa',
    'parallel_streaming',
    'parallel_grained'
  ];

  const S = {
    'zh-CN': {
      poolSize: '线程池大小 (1–16)',
      hint: '执行指示器 (mnp::parallel*)',
      grainSize: '粒度 (grain)',
      inputItems: '输入项 (mnp::parallel_range)',
      presetMixed: '示例: 混合',
      presetSkewed: '示例: 偏斜',
      hintDesc: {
        parallel: 'mnp::parallel — 分层工作窃取',
        parallel_static: 'mnp::parallel_static — 静态均衡切分',
        parallel_affinity: 'mnp::parallel_affinity — L2/L3 缓存亲和重放',
        parallel_numa: 'mnp::parallel_numa — 绑定 NUMA 节点 0',
        parallel_streaming: 'mnp::parallel_streaming — 非临时写直通 (NT)',
        parallel_grained: 'mnp::parallel_grained — 显式最小粒度'
      },
      modeFallback: 'P=1 单线程退化 (定理 18)',
      modeIndivisible: '单块内联 (N ≤ grain)',
      modeParallel: '多线程分层调度',
      osThreads: 'OS 工作线程',
      steals: '窃取 (CCX / NUMA / 远端)',
      totalBytes: '总输出字节',
      ntBypass: 'NT 旁路',
      slabs: '临时 Slab',
      on: '开启',
      off: '关闭',
      secTopology: 'work_stealing_pool 拓扑与分层窃取',
      secRange: 'blocked_range 切分与任务分片',
      secDeque: 'Chase-Lev 双端队列与同步状态',
      secTwoPass: '两遍前缀和变长打印 (mnp::parallel_range)',
      secOutput: '连续目标输出缓冲区 (byteGrid)',
      secCode: '同步 C++20 执行路径',
      secLanes: '工作线程执行时间线',
      tierLocal: '层级 0: 本地队列 (bottom LIFO)',
      tierCcx: '层级 1: 同 CCX / L3',
      tierNuma: '层级 2: 同 NUMA 节点',
      tierRemote: '层级 3: 跨 NUMA 远端',
      nodeLbl: 'NUMA 节点',
      ccxLbl: 'CCX / L3',
      pinnedTag: 'NUMA 绑定',
      fallbackBanner: '定理 18 单线程退化：pool{1} 使 scheduler_is_single_threaded(pool) 为真。生成 0 个 OS 工作线程、0 个 Chase-Lev 队列、0 个临时 slab，跳过 Pass 1 扫描与前缀和，直接单遍格式化写入目标缓冲区！',
      indivisibleBanner: '范围不可再分 (size ≤ grain)：blocked_range::is_divisible() 为假。W0 直接内联处理整个区间 [0, {n})，其余工作线程保持休眠（0 次窃取、0 次 futex 唤醒）。',
      emptyBanner: '空范围 (first == last)：item_count == 0，立即返回 0 字节，零开销。',
      dequeTop: 'top (窃取端 FIFO · seq_cst CAS)',
      dequeBot: 'bottom (拥有者 LIFO · push/pop)',
      dequeMask: 'deque_nonempty_mask',
      dequeLastCas: '末元素竞争保护 t == b: top.CAS(t, t+1)',
      inspecting: '正在检视',
      clickHint: '点击任意线程卡片切换检视',
      staticMaskInfo: '静态/亲和模式使用 slice_claimed_mask 位图直接认领分片，跳过 Chase-Lev 入队。',
      affBoundaries: 'affinity_partitioner 边界表',
      pass1Title: 'Pass 1 · 并行格式化至 NUMA Slab',
      prefixTitle: 'parallel_prefix_sum (排他前缀和)',
      pass2Title: 'Pass 2 · 无锁并发散射拷贝',
      pass1Direct: '单遍直写模式（已绕过临时 Slab 与前缀和）',
      lenLbl: '长度',
      offLbl: '偏移',
      dstLbl: '目标',
      hitLbl: 'L2/L3 命中',
      ntLbl: 'NT 存储直通',
      bytesShown: '显示 0x00–{end} / 共 {total} 字节',
      itemsCapNote: '已截断为前 {max} 项以便可视化',
      stIdle: '空闲',
      stActive: '运行',
      stSplit: '切分',
      stSteal: '窃取',
      stCopy: '散射',
      stParked: '休眠',
      stDirect: '直写',
      phaseInit: '初始化',
      phaseFallback: '单线程退化',
      phaseSplit: 'blocked_range 切分',
      phasePartition: '分片绑定',
      phaseSteal: '分层窃取 / 弹出',
      phaseFormat: 'Pass 1 格式化',
      phasePrefix: '排他前缀和',
      phaseScatter: 'Pass 2 散射拷贝',
      phaseDone: '完成并提交',
      narEmpty: '输入范围为空 (N = 0)，rprint 直接提交 0 字节返回。',
      narInit1: '构建 work_stealing_pool{1}：compute_slots = 1，adaptive_spin_iterations = 0，不启动后台线程且不分配 deque/slab。',
      narInitMulti: '构建 work_stealing_pool{{p}}：以二叉树扇出 (2i+1, 2i+2) 在 O(log₂ P) 时间内启动 {bg} 个 OS 线程，分布于 {nodes} 个 NUMA 节点与 {ccx} 个 L3/CCX 簇。',
      narFallbackChunk: 'W0 单遍直接格式化项 [{b}, {e})（共 {bytes} 字节）至目标位置 [0x{off}, 0x{end})，完全跳过临时 slab 与前缀和！',
      narIndivisible: '由于 N={n} ≤ grain={g}，blocked_range{0, {n}, {g}} 不可分割；W0 单线程内联完成整个区间，其余 {bg} 个线程保持 parked（0 次窃取）。',
      narPartitionStatic: 'static_balanced：按确定性边界将 {n} 项均分为 {s} 个连续分片，通过 slice_claimed_mask 一对一认领（无 Chase-Lev 窃取开销）。',
      narPartitionAff: 'affinity_partitioner：Pass 1 记录边界 {bounds} 及线程归属，Pass 2 将重放完全相同的核-分片映射以保持 L2/L3 缓存热命中。',
      narPartitionNuma: 'parallel_numa(0)：Pass 1 的所有 slab 显式绑定至 NUMA 节点 0，节点 0 线程本地访问，优先本地内存控制器。',
      narSplit: 'blocked_range::split() 在中点切分范围并将右半部推入拥有者 Chase-Lev 队列 bottom（release 存储）且置位 deque_nonempty_mask：{detail}',
      narSteal: '分层窃取 (定理 19) 与本地弹出：{detail}',
      narFormattingLeaves: '工作线程正在并发将叶块变长格式化至各自 NUMA slab：{detail}',
      narFormat: 'Pass 1 完成：所有叶块已在各线程 NUMA slab 中完成变长格式化，按逻辑分片记录精确字节长度 lengths = [{lens}]。',
      narPrefix: 'parallel_prefix_sum 计算排他前缀和 offsets[k] = Σ_{j<k} lengths[j] = [{offs}]，总计 {total} 字节；即使 Pass 1 乱序窃取完成，输出布局仍与单线程逐字节一致！',
      narScatter: 'Pass 2 无锁散射：各线程将 slab 并发写入不重叠目标区间 dst[offsets[k] .. offsets[k]+lengths[k]){extra}。',
      narScatterAff: '（affinity_partitioner 重放 Pass 1 核归属 → L2/L3 缓存命中）',
      narScatterNt: '（parallel_streaming 启用非临时指令 MOVNTDQ/STNP 直通内存，避免污染缓存）',
      narDone: '执行完成并调用 commit(dst, {total})：共完成 {steals} 次窃取（CCX:{c}, NUMA:{nu}, 远端:{r}），所有线程清零掩码后进入自旋/futex 休眠。',
      evSplitPush: 'push {rng}→bot',
      evSteal: 'steal {rng}←W{v} ({tier})',
      evPop: 'pop {rng}',
      evPopLast: 'pop(t==b) {rng}',
      evFormat: 'fmt {rng} ({b}B)',
      evScatter: 'copy→+0x{off}',
      evDirect: 'direct [{b},{e})→+0x{off}',
      evClaim: 'claim {rng}'
    },
    'zh-TW': {
      poolSize: '執行緒池大小 (1–16)',
      hint: '執行指示器 (mnp::parallel*)',
      grainSize: '粒度 (grain)',
      inputItems: '輸入項目 (mnp::parallel_range)',
      presetMixed: '範例: 混合',
      presetSkewed: '範例: 偏斜',
      hintDesc: {
        parallel: 'mnp::parallel — 分層工作竊取',
        parallel_static: 'mnp::parallel_static — 靜態均衡切分',
        parallel_affinity: 'mnp::parallel_affinity — L2/L3 快取親和重放',
        parallel_numa: 'mnp::parallel_numa — 繫結 NUMA 節點 0',
        parallel_streaming: 'mnp::parallel_streaming — 非暫存寫入直通 (NT)',
        parallel_grained: 'mnp::parallel_grained — 顯式最小粒度'
      },
      modeFallback: 'P=1 單執行緒退化 (定理 18)',
      modeIndivisible: '單塊內聯 (N ≤ grain)',
      modeParallel: '多執行緒分層排程',
      osThreads: 'OS 工作執行緒',
      steals: '竊取 (CCX / NUMA / 遠端)',
      totalBytes: '總輸出位元組',
      ntBypass: 'NT 旁路',
      slabs: '暫存 Slab',
      on: '開啟',
      off: '關閉',
      secTopology: 'work_stealing_pool 拓撲與分層竊取',
      secRange: 'blocked_range 切分與任務分片',
      secDeque: 'Chase-Lev 雙端佇列與同步狀態',
      secTwoPass: '兩遍前綴和變長列印 (mnp::parallel_range)',
      secOutput: '連續目標輸出緩衝區 (byteGrid)',
      secCode: '同步 C++20 執行路徑',
      secLanes: '工作執行緒執行時間線',
      tierLocal: '層級 0: 本地佇列 (bottom LIFO)',
      tierCcx: '層級 1: 同 CCX / L3',
      tierNuma: '層級 2: 同 NUMA 節點',
      tierRemote: '層級 3: 跨 NUMA 遠端',
      nodeLbl: 'NUMA 節點',
      ccxLbl: 'CCX / L3',
      pinnedTag: 'NUMA 繫結',
      fallbackBanner: '定理 18 單執行緒退化：pool{1} 使 scheduler_is_single_threaded(pool) 為真。產生 0 個 OS 工作執行緒、0 個 Chase-Lev 佇列、0 個暫存 slab，略過 Pass 1 掃描與前綴和，直接單遍格式化寫入目標緩衝區！',
      indivisibleBanner: '範圍不可再分 (size ≤ grain)：blocked_range::is_divisible() 為假。W0 直接內聯處理整個區間 [0, {n})，其餘工作執行緒維持休眠（0 次竊取、0 次 futex 喚醒）。',
      emptyBanner: '空範圍 (first == last)：item_count == 0，立即回傳 0 位元組，零開銷。',
      dequeTop: 'top (竊取端 FIFO · seq_cst CAS)',
      dequeBot: 'bottom (擁有者 LIFO · push/pop)',
      dequeMask: 'deque_nonempty_mask',
      dequeLastCas: '末元素競爭保護 t == b: top.CAS(t, t+1)',
      inspecting: '正在檢視',
      clickHint: '點擊任意執行緒卡片切換檢視',
      staticMaskInfo: '靜態/親和模式使用 slice_claimed_mask 位元遮罩直接認領分片，略過 Chase-Lev 入佇列。',
      affBoundaries: 'affinity_partitioner 邊界表',
      pass1Title: 'Pass 1 · 平行格式化至 NUMA Slab',
      prefixTitle: 'parallel_prefix_sum (排他前綴和)',
      pass2Title: 'Pass 2 · 無鎖並行散射拷貝',
      pass1Direct: '單遍直寫模式（已繞過暫存 Slab 與前綴和）',
      lenLbl: '長度',
      offLbl: '偏移',
      dstLbl: '目標',
      hitLbl: 'L2/L3 命中',
      ntLbl: 'NT 儲存直通',
      bytesShown: '顯示 0x00–{end} / 共 {total} 位元組',
      itemsCapNote: '已截斷為前 {max} 項以便視覺化',
      stIdle: '閒置',
      stActive: '執行',
      stSplit: '切分',
      stSteal: '竊取',
      stCopy: '散射',
      stParked: '休眠',
      stDirect: '直寫',
      phaseInit: '初始化',
      phaseFallback: '單執行緒退化',
      phaseSplit: 'blocked_range 切分',
      phasePartition: '分片繫結',
      phaseSteal: '分層竊取 / 彈出',
      phaseFormat: 'Pass 1 格式化',
      phasePrefix: '排他前綴和',
      phaseScatter: 'Pass 2 散射拷貝',
      phaseDone: '完成並提交',
      narEmpty: '輸入範圍為空 (N = 0)，rprint 直接提交 0 位元組回傳。',
      narInit1: '建立 work_stealing_pool{1}：compute_slots = 1，adaptive_spin_iterations = 0，不啟動背景執行緒且不配置 deque/slab。',
      narInitMulti: '建立 work_stealing_pool{{p}}：以二元樹扇出 (2i+1, 2i+2) 於 O(log₂ P) 時間啟動 {bg} 個 OS 執行緒，分佈於 {nodes} 個 NUMA 節點與 {ccx} 個 L3/CCX 叢集。',
      narFallbackChunk: 'W0 單遍直接格式化項目 [{b}, {e})（共 {bytes} 位元組）至目標位置 [0x{off}, 0x{end})，完全略過暫存 slab 與前綴和！',
      narIndivisible: '由於 N={n} ≤ grain={g}，blocked_range{0, {n}, {g}} 不可分割；W0 單執行緒內聯完成整個區間，其餘 {bg} 個執行緒維持 parked（0 次竊取）。',
      narPartitionStatic: 'static_balanced：依確定性邊界將 {n} 項均分為 {s} 個連續分片，透過 slice_claimed_mask 一對一認領（無 Chase-Lev 竊取開銷）。',
      narPartitionAff: 'affinity_partitioner：Pass 1 記錄邊界 {bounds} 及執行緒歸屬，Pass 2 將重放完全相同的核心-分片對映以維持 L2/L3 快取熱命中。',
      narPartitionNuma: 'parallel_numa(0)：Pass 1 的所有 slab 顯式繫結至 NUMA 節點 0，節點 0 執行緒本地存取，優先本地記憶體控制器。',
      narSplit: 'blocked_range::split() 於中點切分範圍並將右半部推入擁有者 Chase-Lev 佇列 bottom（release 儲存）且設定 deque_nonempty_mask：{detail}',
      narSteal: '分層竊取 (定理 19) 與本地彈出：{detail}',
      narFormattingLeaves: '工作執行緒正在並行將葉塊變長格式化至各自 NUMA slab：{detail}',
      narFormat: 'Pass 1 完成：所有葉塊已在各執行緒 NUMA slab 中完成變長格式化，依邏輯分片記錄精確位元組長度 lengths = [{lens}]。',
      narPrefix: 'parallel_prefix_sum 計算排他前綴和 offsets[k] = Σ_{j<k} lengths[j] = [{offs}]，總計 {total} 位元組；即使 Pass 1 亂序竊取完成，輸出佈局仍與單執行緒逐位元組一致！',
      narScatter: 'Pass 2 無鎖散射：各執行緒將 slab 並行寫入不重疊目標區間 dst[offsets[k] .. offsets[k]+lengths[k]){extra}。',
      narScatterAff: '（affinity_partitioner 重放 Pass 1 核心歸屬 → L2/L3 快取命中）',
      narScatterNt: '（parallel_streaming 啟用非暫存指令 MOVNTDQ/STNP 直通記憶體，避免污染快取）',
      narDone: '執行完成並呼叫 commit(dst, {total})：共完成 {steals} 次竊取（CCX:{c}, NUMA:{nu}, 遠端:{r}），所有執行緒清除遮罩後進入自旋/futex 休眠。',
      evSplitPush: 'push {rng}→bot',
      evSteal: 'steal {rng}←W{v} ({tier})',
      evPop: 'pop {rng}',
      evPopLast: 'pop(t==b) {rng}',
      evFormat: 'fmt {rng} ({b}B)',
      evScatter: 'copy→+0x{off}',
      evDirect: 'direct [{b},{e})→+0x{off}',
      evClaim: 'claim {rng}'
    },
    en: {
      poolSize: 'Pool size (1–16)',
      hint: 'Hint (mnp::parallel*)',
      grainSize: 'Grain size',
      inputItems: 'Input items (mnp::parallel_range)',
      presetMixed: 'Sample: Mixed',
      presetSkewed: 'Sample: Skewed',
      hintDesc: {
        parallel: 'mnp::parallel — Work-stealing',
        parallel_static: 'mnp::parallel_static — Static balanced',
        parallel_affinity: 'mnp::parallel_affinity — L2/L3 affinity replay',
        parallel_numa: 'mnp::parallel_numa — Pin NUMA node 0',
        parallel_streaming: 'mnp::parallel_streaming — Non-temporal (NT)',
        parallel_grained: 'mnp::parallel_grained — Explicit min grain'
      },
      modeFallback: 'P=1 Single-Thread Fallback (Thm 18)',
      modeIndivisible: 'Single-Chunk Inline (N ≤ grain)',
      modeParallel: 'Hierarchical Work-Stealing',
      osThreads: 'OS workers',
      steals: 'Steals (CCX / NUMA / Remote)',
      totalBytes: 'Output bytes',
      ntBypass: 'NT bypass',
      slabs: 'Temp slabs',
      on: 'ON',
      off: 'OFF',
      secTopology: 'work_stealing_pool Topology & Hierarchical Stealing',
      secRange: 'blocked_range Split Tree & Shards',
      secDeque: 'Chase-Lev Deque & Sync State',
      secTwoPass: 'Two-Pass Prefix-Sum Print (mnp::parallel_range)',
      secOutput: 'Contiguous Output Buffer (byteGrid)',
      secCode: 'Synchronized C++20 Path',
      secLanes: 'Worker Execution Swimlanes',
      tierLocal: 'Tier 0: Local Deque (bottom LIFO)',
      tierCcx: 'Tier 1: Same CCX / L3',
      tierNuma: 'Tier 2: Same NUMA Node',
      tierRemote: 'Tier 3: Remote NUMA',
      nodeLbl: 'NUMA Node',
      ccxLbl: 'CCX / L3',
      pinnedTag: 'NUMA pinned',
      fallbackBanner: 'Theorem 18 Single-Thread Fallback: pool{1} satisfies scheduler_is_single_threaded(pool). Spawns 0 OS worker threads, allocates 0 Chase-Lev deques and 0 slabs, and bypasses Pass-1 length scan & prefix sum to write directly in 1 pass!',
      indivisibleBanner: 'Indivisible Range (size ≤ grain): blocked_range::is_divisible() is false. W0 runs [0, {n}) inline in 1 pass while the remaining workers stay parked (0 steals, 0 futex wakes).',
      emptyBanner: 'Empty Range (first == last): item_count == 0 returns immediately with 0 bytes and zero allocations.',
      dequeTop: 'top (thief FIFO · seq_cst CAS)',
      dequeBot: 'bottom (owner LIFO · push/pop)',
      dequeMask: 'deque_nonempty_mask',
      dequeLastCas: 'Last-item race guard t == b: top.CAS(t, t+1)',
      inspecting: 'Inspecting',
      clickHint: 'Click any worker card to inspect its deque',
      staticMaskInfo: 'Static/affinity policies claim contiguous slices via slice_claimed_mask bitmask, bypassing Chase-Lev deque pushes.',
      affBoundaries: 'affinity_partitioner boundaries',
      pass1Title: 'Pass 1 · Format into NUMA Slabs',
      prefixTitle: 'parallel_prefix_sum (Exclusive Scan)',
      pass2Title: 'Pass 2 · Lock-Free Scatter Copy',
      pass1Direct: '1-Pass Direct Write (Slabs & Prefix Sum Bypassed)',
      lenLbl: 'len',
      offLbl: 'off',
      dstLbl: 'dst',
      hitLbl: 'L2/L3 Hit',
      ntLbl: 'NT Store Bypass',
      bytesShown: 'Showing 0x00–{end} of {total} B',
      itemsCapNote: 'Truncated to first {max} items for clarity',
      stIdle: 'idle',
      stActive: 'active',
      stSplit: 'split',
      stSteal: 'steal',
      stCopy: 'copy',
      stParked: 'parked',
      stDirect: 'direct',
      phaseInit: 'Initialize',
      phaseFallback: '1T Fallback',
      phaseSplit: 'blocked_range Split',
      phasePartition: 'Slice Partition',
      phaseSteal: 'Hierarchical Steal / Pop',
      phaseFormat: 'Pass 1 Format',
      phasePrefix: 'Prefix Sum',
      phaseScatter: 'Pass 2 Scatter',
      phaseDone: 'Commit & Park',
      narEmpty: 'Range is empty (N = 0); rprint returns immediately after committing 0 bytes.',
      narInit1: 'Construct work_stealing_pool{1}: compute_slots = 1, adaptive_spin_iterations = 0. Spawns 0 OS threads and allocates 0 deques/slabs.',
      narInitMulti: 'Construct work_stealing_pool{{p}}: binary-tree launch (2i+1, 2i+2) spawns {bg} OS threads in O(log₂ P) across {nodes} NUMA node(s) and {ccx} L3/CCX cluster(s).',
      narFallbackChunk: 'W0 formats items [{b}, {e}) ({bytes} B) directly into dst[0x{off}..0x{end}) in 1 pass — zero temporary slabs and zero prefix sum!',
      narIndivisible: 'Since N={n} ≤ grain={g}, blocked_range{0, {n}, {g}} is not divisible. W0 executes the entire range inline while {bg} worker(s) stay parked (0 steals).',
      narPartitionStatic: 'static_balanced: divides {n} items into {s} deterministic contiguous slices claimed 1-to-1 via slice_claimed_mask (no deque steals).',
      narPartitionAff: 'affinity_partitioner: Pass 1 records boundaries {bounds} and core ownership; Pass 2 will replay identical worker-to-slice bindings for L2/L3 cache locality.',
      narPartitionNuma: 'parallel_numa(0): Pass-1 slabs are pinned to NUMA Node 0 via choose_slab_numa_node, favoring Node-0 workers and local DRAM.',
      narSplit: 'blocked_range::split() halves divisible ranges at midpoint and pushes right halves to owner Chase-Lev bottom (release store) + sets deque_nonempty_mask: {detail}',
      narSteal: 'Hierarchical stealing (Theorem 19) & local LIFO pops: {detail}',
      narFormattingLeaves: 'Workers format indivisible leaf chunks into NUMA-local slabs in parallel: {detail}',
      narFormat: 'Pass 1 complete: workers formatted variable-length items into NUMA slabs; exact byte counts recorded by logical shard index: lengths = [{lens}].',
      narPrefix: 'parallel_prefix_sum computes exclusive offsets[k] = Σ_{j<k} lengths[j] = [{offs}] (total {total} B). Even with out-of-order stealing, layout is byte-for-byte identical to serial!',
      narScatter: 'Pass 2 lock-free scatter: workers copy each slab concurrently into disjoint output slice dst[offsets[k] .. offsets[k]+lengths[k]){extra}.',
      narScatterAff: ' (affinity_partitioner replays Pass-1 core ownership -> hot L2/L3 cache hit)',
      narScatterNt: ' (parallel_streaming uses non-temporal MOVNTDQ/STNP bypass to avoid cache pollution)',
      narDone: 'Completed & committed {total} B: {steals} steal(s) (CCX:{c}, NUMA:{nu}, Remote:{r}). Workers clear masks and return to spin/futex park.',
      evSplitPush: 'push {rng}→bot',
      evSteal: 'steal {rng}←W{v} ({tier})',
      evPop: 'pop {rng}',
      evPopLast: 'pop(t==b) {rng}',
      evFormat: 'fmt {rng} ({b}B)',
      evScatter: 'copy→+0x{off}',
      evDirect: 'direct [{b},{e})→+0x{off}',
      evClaim: 'claim {rng}'
    },
    ja: {
      poolSize: 'プールサイズ (1–16)',
      hint: '実行ヒント (mnp::parallel*)',
      grainSize: '粒度 (grain)',
      inputItems: '入力項目 (mnp::parallel_range)',
      presetMixed: '例: 混合',
      presetSkewed: '例: 偏り',
      hintDesc: {
        parallel: 'mnp::parallel — 階層ワークスティーリング',
        parallel_static: 'mnp::parallel_static — 静的均等分割',
        parallel_affinity: 'mnp::parallel_affinity — L2/L3 キャッシュ親和性再生',
        parallel_numa: 'mnp::parallel_numa — NUMA ノード 0 固定',
        parallel_streaming: 'mnp::parallel_streaming — 非テンポラル書込バイパス (NT)',
        parallel_grained: 'mnp::parallel_grained — 明示的最小粒度'
      },
      modeFallback: 'P=1 シングルスレッドフォールバック (定理 18)',
      modeIndivisible: '単一チャンク直列実行 (N ≤ grain)',
      modeParallel: '階層ワークスティーリング',
      osThreads: 'OS ワーカー数',
      steals: 'スティール (CCX / NUMA / リモート)',
      totalBytes: '出力バイト数',
      ntBypass: 'NT バイパス',
      slabs: '一時 Slab',
      on: '有効',
      off: '無効',
      secTopology: 'work_stealing_pool トポロジと階層スティール',
      secRange: 'blocked_range 分割ツリーとシャード',
      secDeque: 'Chase-Lev デックと同期状態',
      secTwoPass: '2 パス・プリフィックスサム可変長出力 (mnp::parallel_range)',
      secOutput: '連続出力バッファ (byteGrid)',
      secCode: '同期 C++20 実行パス',
      secLanes: 'ワーカー実行タイムライン',
      tierLocal: '階層 0: ローカルデック (bottom LIFO)',
      tierCcx: '階層 1: 同一 CCX / L3',
      tierNuma: '階層 2: 同一 NUMA ノード',
      tierRemote: '階層 3: リモート NUMA',
      nodeLbl: 'NUMA ノード',
      ccxLbl: 'CCX / L3',
      pinnedTag: 'NUMA 固定',
      fallbackBanner: '定理 18 シングルスレッドフォールバック：pool{1} では scheduler_is_single_threaded(pool) が真になり、OS スレッド 0 本・Chase-Lev デック 0 個・一時 slab 0 個で Pass 1 とプリフィックスサムを省略し、1 パスで直接出力します！',
      indivisibleBanner: '分割不可範囲 (size ≤ grain)：blocked_range::is_divisible() が偽のため W0 が [0, {n}) を 1 パスで処理し、他のワーカーは待機します（スティール 0 回）。',
      emptyBanner: '空範囲 (first == last)：item_count == 0 のため 0 バイトを返して即座に終了します。',
      dequeTop: 'top (スティール側 FIFO · seq_cst CAS)',
      dequeBot: 'bottom (所有側 LIFO · push/pop)',
      dequeMask: 'deque_nonempty_mask',
      dequeLastCas: '最終要素競合保護 t == b: top.CAS(t, t+1)',
      inspecting: '監視中',
      clickHint: '任意のワーカーカードをクリックしてデックを表示',
      staticMaskInfo: '静的・親和性モードは slice_claimed_mask ビットマスクでスライスを直接取得し、Chase-Lev デックを使いません。',
      affBoundaries: 'affinity_partitioner 境界表',
      pass1Title: 'Pass 1 · NUMA Slab へのフォーマット',
      prefixTitle: 'parallel_prefix_sum (排他的累積和)',
      pass2Title: 'Pass 2 · ロックフリー散布コピー',
      pass1Direct: '1 パス直接書込（Slab・累積和をバイパス）',
      lenLbl: '長さ',
      offLbl: 'オフセット',
      dstLbl: '宛先',
      hitLbl: 'L2/L3 ヒット',
      ntLbl: 'NT ストアバイパス',
      bytesShown: '0x00–{end} を表示 / 全 {total} B',
      itemsCapNote: '視認性のため先頭 {max} 件まで表示',
      stIdle: '待機',
      stActive: '実行',
      stSplit: '分割',
      stSteal: '奪取',
      stCopy: '書込',
      stParked: '休止',
      stDirect: '直書',
      phaseInit: '初期化',
      phaseFallback: '1スレッド退避',
      phaseSplit: 'blocked_range 分割',
      phasePartition: 'スライス割当',
      phaseSteal: '階層スティール / ポップ',
      phaseFormat: 'Pass 1 整形',
      phasePrefix: 'プリフィックスサム',
      phaseScatter: 'Pass 2 散布書込',
      phaseDone: 'コミット・完了',
      narEmpty: '範囲が空 (N = 0) のため 0 バイトをコミットして即終了します。',
      narInit1: 'work_stealing_pool{1} を構築：compute_slots = 1, adaptive_spin_iterations = 0。OS スレッドもデックも生成しません。',
      narInitMulti: 'work_stealing_pool{{p}} を構築：二分木起動 (2i+1, 2i+2) により O(log₂ P) で {bg} 本の OS スレッドを起動（{nodes} NUMA / {ccx} L3 CCX）。',
      narFallbackChunk: 'W0 が [{b}, {e}) ({bytes} B) を一時 slab なしで dst[0x{off}..0x{end}) に 1 パス直接出力しました！',
      narIndivisible: 'N={n} ≤ grain={g} のため blocked_range{0, {n}, {g}} は分割不要。W0 が単独で実行し、他 {bg} スレッドは休止します。',
      narPartitionStatic: 'static_balanced：{n} 要素を {s} 個の連続スライスに均等分割し slice_claimed_mask で 1対1 取得します。',
      narPartitionAff: 'affinity_partitioner：Pass 1 で境界 {bounds} とコア割当を記録し、Pass 2 で同一ワーカーに再生して L2/L3 キャッシュヒットを狙います。',
      narPartitionNuma: 'parallel_numa(0)：Pass 1 の slab を NUMA ノード 0 に固定し、ノード 0 上のワーカーとローカルメモリを優先します。',
      narSplit: 'blocked_range::split() が中点で分割し、右半分を所有者デック bottom へ push (release) して deque_nonempty_mask を設定：{detail}',
      narSteal: '階層スティール (定理 19) とローカル LIFO ポップ：{detail}',
      narFormattingLeaves: 'ワーカーが分割不能なリーフチャンクを各 NUMA slab へ並列フォーマット中：{detail}',
      narFormat: 'Pass 1 完了：各ワーカーが可変長データを NUMA slab に整形し、論理インデックス順に長さ lengths = [{lens}] を記録しました。',
      narPrefix: 'parallel_prefix_sum が排他的オフセット offsets[k] = Σ_{j<k} lengths[j] = [{offs}] (計 {total} B) を計算。順序逆転スティールでも単一スレッドと完全に同一配置になります！',
      narScatter: 'Pass 2 ロックフリー散布：各ワーカーが独立した区間 dst[offsets[k] .. offsets[k]+lengths[k]) へ並列コピー{extra}。',
      narScatterAff: '（affinity_partitioner による Pass 1 コア再割当 → L2/L3 ヒット）',
      narScatterNt: '（parallel_streaming による非テンポラル MOVNTDQ/STNP でキャッシュ汚染を回避）',
      narDone: '完了・コミット ({total} B)：スティール計 {steals} 回（CCX:{c}, NUMA:{nu}, リモート:{r}）。全ワーカーはスピン後 futex 待機へ戻ります。',
      evSplitPush: 'push {rng}→bot',
      evSteal: 'steal {rng}←W{v} ({tier})',
      evPop: 'pop {rng}',
      evPopLast: 'pop(t==b) {rng}',
      evFormat: 'fmt {rng} ({b}B)',
      evScatter: 'copy→+0x{off}',
      evDirect: 'direct [{b},{e})→+0x{off}',
      evClaim: 'claim {rng}'
    },
    de: {
      poolSize: 'Pool-Größe (1–16)',
      hint: 'Hinweis (mnp::parallel*)',
      grainSize: 'Körnung (grain)',
      inputItems: 'Eingabeelemente (mnp::parallel_range)',
      presetMixed: 'Beispiel: Gemischt',
      presetSkewed: 'Beispiel: Schief',
      hintDesc: {
        parallel: 'mnp::parallel — Work-Stealing',
        parallel_static: 'mnp::parallel_static — Statisch balanciert',
        parallel_affinity: 'mnp::parallel_affinity — L2/L3-Affinitäts-Replay',
        parallel_numa: 'mnp::parallel_numa — NUMA-Knoten 0 binden',
        parallel_streaming: 'mnp::parallel_streaming — Nicht-temporal (NT)',
        parallel_grained: 'mnp::parallel_grained — Explizite Mindestkörnung'
      },
      modeFallback: 'P=1 Ein-Thread-Fallback (Theorem 18)',
      modeIndivisible: 'Einzelblock-Inline (N ≤ grain)',
      modeParallel: 'Hierarchisches Work-Stealing',
      osThreads: 'OS-Worker',
      steals: 'Steals (CCX / NUMA / Remote)',
      totalBytes: 'Ausgabe-Bytes',
      ntBypass: 'NT-Bypass',
      slabs: 'Temp-Slabs',
      on: 'EIN',
      off: 'AUS',
      secTopology: 'work_stealing_pool-Topologie & Hierarchisches Stealing',
      secRange: 'blocked_range-Aufteilung & Shards',
      secDeque: 'Chase-Lev-Deque & Sync-Status',
      secTwoPass: 'Zwei-Pass-Präfixsummen-Ausgabe (mnp::parallel_range)',
      secOutput: 'Zusammenhängender Ausgabepuffer (byteGrid)',
      secCode: 'Synchronisierter C++20-Pfad',
      secLanes: 'Worker-Ausführungszeitachse',
      tierLocal: 'Stufe 0: Lokale Deque (bottom LIFO)',
      tierCcx: 'Stufe 1: Gleicher CCX / L3',
      tierNuma: 'Stufe 2: Gleicher NUMA-Knoten',
      tierRemote: 'Stufe 3: Entferntes NUMA',
      nodeLbl: 'NUMA-Knoten',
      ccxLbl: 'CCX / L3',
      pinnedTag: 'NUMA gebunden',
      fallbackBanner: 'Theorem 18 Ein-Thread-Fallback: Bei pool{1} ist scheduler_is_single_threaded(pool) wahr. 0 OS-Threads, 0 Chase-Lev-Deques, 0 Slabs — umgeht Pass-1-Scan & Präfixsumme und schreibt direkt in 1 Pass!',
      indivisibleBanner: 'Unteilbarer Bereich (size ≤ grain): blocked_range::is_divisible() ist falsch. W0 führt [0, {n}) inline in 1 Pass aus, alle übrigen Worker bleiben geparkt (0 Steals).',
      emptyBanner: 'Leerer Bereich (first == last): item_count == 0 kehrt sofort mit 0 Bytes zurück.',
      dequeTop: 'top (Dieb FIFO · seq_cst CAS)',
      dequeBot: 'bottom (Eigner LIFO · push/pop)',
      dequeMask: 'deque_nonempty_mask',
      dequeLastCas: 'Letztes-Element-Schutz t == b: top.CAS(t, t+1)',
      inspecting: 'Inspiziere',
      clickHint: 'Worker-Karte anklicken, um deren Deque zu inspizieren',
      staticMaskInfo: 'Statik-/Affinitäts-Modi beanspruchen zusammenhängende Slices direkt über die Bitmaske slice_claimed_mask ohne Chase-Lev-Deque.',
      affBoundaries: 'affinity_partitioner-Grenzen',
      pass1Title: 'Pass 1 · Formatierung in NUMA-Slabs',
      prefixTitle: 'parallel_prefix_sum (Exklusiv-Scan)',
      pass2Title: 'Pass 2 · Lockfreies Scatter-Copy',
      pass1Direct: '1-Pass-Direktschreiben (Slabs & Präfixsumme umgangen)',
      lenLbl: 'Länge',
      offLbl: 'Offset',
      dstLbl: 'Ziel',
      hitLbl: 'L2/L3-Treffer',
      ntLbl: 'NT-Store-Bypass',
      bytesShown: 'Zeige 0x00–{end} von {total} B',
      itemsCapNote: 'Auf erste {max} Elemente begrenzt',
      stIdle: 'frei',
      stActive: 'aktiv',
      stSplit: 'teilen',
      stSteal: 'stehlen',
      stCopy: 'kopie',
      stParked: 'geparkt',
      stDirect: 'direkt',
      phaseInit: 'Initialisierung',
      phaseFallback: '1T-Fallback',
      phaseSplit: 'blocked_range-Split',
      phasePartition: 'Slice-Partition',
      phaseSteal: 'Hierarchisches Steal / Pop',
      phaseFormat: 'Pass 1 Formatierung',
      phasePrefix: 'Präfixsumme',
      phaseScatter: 'Pass 2 Scatter',
      phaseDone: 'Commit & Parken',
      narEmpty: 'Bereich ist leer (N = 0); rprint bestätigt 0 Bytes und kehrt sofort zurück.',
      narInit1: 'Erzeuge work_stealing_pool{1}: compute_slots = 1, adaptive_spin_iterations = 0. Startet 0 OS-Threads, allokiert 0 Deques/Slabs.',
      narInitMulti: 'Erzeuge work_stealing_pool{{p}}: Binärbaum-Start (2i+1, 2i+2) startet {bg} OS-Threads in O(log₂ P) über {nodes} NUMA-Knoten und {ccx} L3/CCX-Cluster.',
      narFallbackChunk: 'W0 formatiert Elemente [{b}, {e}) ({bytes} B) direkt in dst[0x{off}..0x{end}) in 1 Pass — 0 Temp-Slabs und 0 Präfixsummen!',
      narIndivisible: 'Da N={n} ≤ grain={g}, ist blocked_range{0, {n}, {g}} unteilbar. W0 verarbeitet alles inline; {bg} Worker bleiben geparkt (0 Steals).',
      narPartitionStatic: 'static_balanced: Teilt {n} Elemente in {s} feste Slices, die 1-zu-1 über slice_claimed_mask beansprucht werden.',
      narPartitionAff: 'affinity_partitioner: Pass 1 speichert Grenzen {bounds} und Kernzuordnung; Pass 2 wiederholt dieselbe Zuordnung für heiße L2/L3-Caches.',
      narPartitionNuma: 'parallel_numa(0): Slabs in Pass 1 werden auf NUMA-Knoten 0 gepinnt (choose_slab_numa_node), mit Vorrang für lokale Worker.',
      narSplit: 'blocked_range::split() halbiert Bereiche am Mittelpunkt, schiebt die rechte Hälfte per release-Store auf bottom der Eigner-Deque und setzt deque_nonempty_mask: {detail}',
      narSteal: 'Hierarchisches Stealing (Theorem 19) & lokales LIFO-Pop: {detail}',
      narFormattingLeaves: 'Worker formatieren unteilbare Blatt-Chunks parallel in lokale NUMA-Slabs: {detail}',
      narFormat: 'Pass 1 abgeschlossen: Variable Byte-Längen in NUMA-Slabs formatiert; logische Shard-Längen: lengths = [{lens}].',
      narPrefix: 'parallel_prefix_sum berechnet exklusive Offsets[k] = Σ_{j<k} lengths[j] = [{offs}] (gesamt {total} B). Trotz Stealing byte-genau identisch zur seriellen Ausgabe!',
      narScatter: 'Pass 2 Lockfreies Scatter: Worker kopieren Slabs parallel in disjunkte Zielbereiche dst[offsets[k] .. offsets[k]+lengths[k]){extra}.',
      narScatterAff: ' (affinity_partitioner wiederholt Pass-1-Kernbindung → L2/L3-Treffer)',
      narScatterNt: ' (parallel_streaming nutzt nicht-temporale MOVNTDQ/STNP Stores ohne Cache-Verschmutzung)',
      narDone: 'Abgeschlossen & committet ({total} B): {steals} Steal(s) (CCX:{c}, NUMA:{nu}, Remote:{r}). Worker leeren Masken und parken via Futex.',
      evSplitPush: 'push {rng}→bot',
      evSteal: 'steal {rng}←W{v} ({tier})',
      evPop: 'pop {rng}',
      evPopLast: 'pop(t==b) {rng}',
      evFormat: 'fmt {rng} ({b}B)',
      evScatter: 'copy→+0x{off}',
      evDirect: 'direct [{b},{e})→+0x{off}',
      evClaim: 'claim {rng}'
    }
  };

  function fmtStr(tpl, vars) {
    return String(tpl || '').replace(/\{(\w+)\}/g, (m, k) =>
      Object.prototype.hasOwnProperty.call(vars, k) && vars[k] != null ? String(vars[k]) : m
    );
  }

  function toUtf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') {
      return Array.from(new TextEncoder().encode(str));
    }
    const out = [];
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
        const c2 = str.charCodeAt(++i);
        const cp = 0x10000 + (((c & 0x3ff) << 10) | (c2 & 0x3ff));
        out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
      } else {
        out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
      }
    }
    return out;
  }

  function clampInt(val, lo, hi, def) {
    const n = parseInt(val, 10);
    if (!Number.isFinite(n)) return def;
    return Math.max(lo, Math.min(hi, n));
  }

  function parseItems(raw) {
    if (Array.isArray(raw)) {
      return raw.map((x) => String(x).trim()).filter(Boolean);
    }
    return String(raw || '')
      .split(/[\s,;]+/)
      .map((x) => x.trim())
      .filter(Boolean);
  }

  function buildTopology(P) {
    let numaNodes = 1;
    let ccxClusters = 1;
    if (P >= 8) {
      numaNodes = 2;
      ccxClusters = 4;
    } else if (P >= 4) {
      numaNodes = 1;
      ccxClusters = 2;
    }
    const workers = [];
    for (let w = 0; w < P; w++) {
      const ccx = Math.floor((w * ccxClusters) / P);
      const node = Math.floor((w * numaNodes) / P);
      workers.push({ id: w, ccx, node });
    }
    return { P, numaNodes, ccxClusters, workers };
  }

  function buildCppCode(P, hint, grain, nItems) {
    const g = Math.max(1, grain);
    if (P <= 1) {
      const polCall =
        hint === 'parallel_affinity'
          ? 'par::affinity_partitioner aff{};\nauto policy = mnp::parallel_affinity(pool, aff, dst, ' + g + 'u);'
          : hint === 'parallel_static'
            ? 'auto policy = mnp::parallel_static(pool, dst, ' + g + 'u);'
            : hint === 'parallel_numa'
              ? 'auto policy = mnp::parallel_numa(pool, 0u, dst);'
              : hint === 'parallel_streaming'
                ? 'auto policy = mnp::parallel_streaming(pool, dst, ' + g + 'u);'
                : hint === 'parallel_grained'
                  ? 'auto policy = mnp::parallel_grained(pool, ' + g + 'u, dst);'
                  : 'auto policy = mnp::parallel(pool, dst);';
      return {
        code: [
          'namespace io = fast_io::io;',
          'namespace mnp = fast_io::mnp;',
          'namespace par = fast_io::parallel;',
          '',
          'par::work_stealing_pool pool{1}; // 0 OS threads spawned',
          '// scheduler_is_single_threaded(pool) == true (Theorem 18)',
          'par::blocked_range<std::size_t> rng{0, ' + nItems + 'u, ' + g + 'u};',
          polCall,
          'io::rprint(policy, 0u,',
          '  mnp::parallel_range(items, max_bytes, [](auto &sink, auto const &v) {',
          '    io::println(sink, v); // 1-pass direct write into dst (0 slabs!)',
          '  }));',
          '// commit(dst, written_bytes) -> 0 prefix-sum, 0 steals'
        ].join('\n'),
        lines: {
          init: [5, 6],
          split: [7, 8],
          format: [9, 10, 11, 12],
          scatter: [11, 13],
          done: [13]
        }
      };
    }

    let setupLine = '// global / explicit pool{P} + default work_stealing';
    let policyExpr = 'mnp::parallel(pool, dst)';
    if (hint === 'parallel_static') {
      setupLine = '// schedule_kind::static_balanced (slice_claimed_mask)';
      policyExpr = 'mnp::parallel_static(pool, dst, ' + g + 'u)';
    } else if (hint === 'parallel_affinity') {
      setupLine = 'par::affinity_partitioner aff{}; // replays Pass-1 slices';
      policyExpr = 'mnp::parallel_affinity(pool, aff, dst, ' + g + 'u)';
    } else if (hint === 'parallel_numa') {
      setupLine = '// choose_slab_numa_node -> NUMA node 0 pinned slabs';
      policyExpr = 'mnp::parallel_numa(pool, 0u, dst)';
    } else if (hint === 'parallel_streaming') {
      setupLine = '// force_non_temporal = true (MOVNTDQ / STNP bypass)';
      policyExpr = 'mnp::parallel_streaming(pool, dst, ' + g + 'u)';
    } else if (hint === 'parallel_grained') {
      setupLine = '// min_grain = ' + g + 'u (enforced in claim/steal)';
      policyExpr = 'mnp::parallel_grained(pool, ' + g + 'u, dst)';
    }

    return {
      code: [
        'namespace io = fast_io::io;',
        'namespace mnp = fast_io::mnp;',
        'namespace par = fast_io::parallel;',
        '',
        'par::work_stealing_pool pool{' + P + '}; // O(log2 P) tree launch',
        'par::blocked_range<std::size_t> rng{0, ' + nItems + 'u, ' + g + 'u};',
        setupLine,
        'io::rprint(' + policyExpr + ', 0u,',
        '  mnp::parallel_range(items, max_bytes, [](auto &slab, auto const &v) {',
        '    io::println(slab, v); // Pass 1: format -> NUMA slab, lengths[k]',
        '  }));',
        '// 1) Hierarchical steal: Local -> CCX/L3 -> NUMA -> Remote (Chase-Lev)',
        '// 2) par::parallel_prefix_sum(pool, lengths, offsets, tiles)',
        '// 3) Pass 2: scatter slabs -> dst[offsets[k]..] + commit'
      ].join('\n'),
      lines: {
        init: [5, 7],
        split: [6, 7],
        steal: [12],
        format: [9, 10, 11],
        prefix: [13],
        scatter: [8, 14],
        done: [8, 14]
      }
    };
  }

  function cloneDeques(deques) {
    return deques.map((d) => ({
      top: d.top,
      bottom: d.bottom,
      slots: d.slots.map((s) => (s ? Object.assign({}, s) : null))
    }));
  }

  function computeNonEmptyMask(deques) {
    let m = 0;
    for (let i = 0; i < deques.length; i++) {
      if (deques[i].bottom > deques[i].top) m |= (1 << i);
    }
    return m;
  }

  function cloneTree(nodes) {
    return nodes.map((n) => Object.assign({}, n));
  }

  function simulate(P, hint, grain, rawItems, t) {
    const capped = rawItems.slice(0, 24);
    const truncatedCount = Math.max(0, rawItems.length - capped.length);
    const items = capped.map((raw, idx) => {
      const formatted = raw + '\n';
      const bytes = toUtf8Bytes(formatted);
      return { idx, raw, formatted, bytes, byteLen: bytes.length };
    });
    const N = items.length;
    const topo = buildTopology(P);
    const codeSpec = buildCppCode(P, hint, grain, N);

    const allBytes = [];
    for (const it of items) for (const b of it.bytes) allBytes.push(b);
    const totalBytes = allBytes.length;

    const isStatic = hint === 'parallel_static';
    const isAffinity = hint === 'parallel_affinity';
    const isNuma = hint === 'parallel_numa';
    const isStreaming = hint === 'parallel_streaming';
    const isWorkStealing = !isStatic && !isAffinity && !isNuma;

    function emptyWorkers(st) {
      return topo.workers.map((w) => ({
        id: w.id,
        ccx: w.ccx,
        node: w.node,
        state: st || 'idle',
        task: ''
      }));
    }

    function emptyDeques() {
      return topo.workers.map(() => ({ top: 0, bottom: 0, slots: [] }));
    }

    const steps = [];
    const laneHistory = Array.from({ length: P }, () => []);
    function pushLane(w, text, cls, stepIndex) {
      if (w >= 0 && w < P) laneHistory[w].push({ text, cls: cls || '', stepIndex });
    }
    function snapshotLanes() {
      return laneHistory.map((arr) => arr.map((ev) => Object.assign({}, ev)));
    }

    if (N === 0) {
      steps.push({
        phase: 'done',
        phaseLabel: t.phaseDone,
        narration: t.narEmpty,
        codeLines: codeSpec.lines.done || [1],
        workers: emptyWorkers('idle'),
        deques: emptyDeques(),
        dequeMask: 0,
        focusWorker: 0,
        stealArc: null,
        probedTiers: [],
        activeTier: null,
        treeNodes: [],
        slices: [],
        prefixOffsets: [],
        writtenSlices: [],
        stealCounts: { ccx: 0, numa: 0, remote: 0 },
        casLastElement: false,
        lanes: snapshotLanes(),
        fallbackMode: P === 1 ? 'pool1' : 'empty'
      });
      return { topo, items, allBytes, totalBytes, truncatedCount, codeSpec, steps };
    }

    // ------------------------------------------------------------------
    // Case A: P == 1 (Theorem 18 Single-Thread Fallback)
    // ------------------------------------------------------------------
    if (P === 1) {
      steps.push({
        phase: 'init',
        phaseLabel: t.phaseFallback,
        narration: t.narInit1,
        codeLines: codeSpec.lines.init,
        workers: emptyWorkers('idle'),
        deques: emptyDeques(),
        dequeMask: 0,
        focusWorker: 0,
        stealArc: null,
        probedTiers: ['local'],
        activeTier: 'local',
        treeNodes: [{ id: 0, b: 0, e: N, depth: 0, state: 'queued', owner: 0 }],
        slices: [],
        prefixOffsets: [],
        writtenSlices: [],
        stealCounts: { ccx: 0, numa: 0, remote: 0 },
        casLastElement: false,
        lanes: snapshotLanes(),
        fallbackMode: 'pool1'
      });

      const stepSize = Math.max(grain, Math.ceil(N / 4));
      const written = [];
      let curOff = 0;
      for (let b = 0; b < N; b += stepSize) {
        const e = Math.min(N, b + stepSize);
        const chunkBytes = [];
        let txt = '';
        for (let i = b; i < e; i++) {
          for (const bt of items[i].bytes) chunkBytes.push(bt);
          txt += items[i].formatted;
        }
        const off = curOff;
        curOff += chunkBytes.length;
        const sIdx = steps.length;
        pushLane(0, fmtStr(t.evDirect, { b, e, off: off.toString(16).toUpperCase().padStart(2, '0') }), 'ok', sIdx);
        written.push({ k: written.length, b, e, worker: 0, offset: off, bytes: chunkBytes, text: txt });
        const ws = emptyWorkers('direct');
        ws[0].task = '[' + b + ',' + e + ')';
        steps.push({
          phase: 'format',
          phaseLabel: t.phaseFallback,
          narration: fmtStr(t.narFallbackChunk, {
            b,
            e,
            bytes: chunkBytes.length,
            off: off.toString(16).toUpperCase().padStart(2, '0'),
            end: curOff.toString(16).toUpperCase().padStart(2, '0')
          }),
          codeLines: codeSpec.lines.format,
          workers: ws,
          deques: emptyDeques(),
          dequeMask: 0,
          focusWorker: 0,
          stealArc: null,
          probedTiers: ['local'],
          activeTier: 'local',
          treeNodes: [{ id: 0, b: 0, e: N, depth: 0, state: e === N ? 'done' : 'active', owner: 0 }],
          slices: written.map((w) => Object.assign({}, w)),
          prefixOffsets: written.map((w) => w.offset),
          writtenSlices: written.map((w) => Object.assign({}, w)),
          newlyWrittenKeys: [written.length - 1],
          stealCounts: { ccx: 0, numa: 0, remote: 0 },
          casLastElement: false,
          lanes: snapshotLanes(),
          fallbackMode: 'pool1'
        });
      }

      steps.push({
        phase: 'done',
        phaseLabel: t.phaseDone,
        narration: fmtStr(t.narDone, { total: totalBytes, steals: 0, c: 0, nu: 0, r: 0 }),
        codeLines: codeSpec.lines.done,
        workers: emptyWorkers('idle'),
        deques: emptyDeques(),
        dequeMask: 0,
        focusWorker: 0,
        stealArc: null,
        probedTiers: ['local'],
        activeTier: 'local',
        treeNodes: [{ id: 0, b: 0, e: N, depth: 0, state: 'done', owner: 0 }],
        slices: written.map((w) => Object.assign({}, w)),
        prefixOffsets: written.map((w) => w.offset),
        writtenSlices: written.map((w) => Object.assign({}, w)),
        newlyWrittenKeys: [],
        stealCounts: { ccx: 0, numa: 0, remote: 0 },
        casLastElement: false,
        lanes: snapshotLanes(),
        fallbackMode: 'pool1'
      });

      return { topo, items, allBytes, totalBytes, truncatedCount, codeSpec, steps };
    }

    // ------------------------------------------------------------------
    // Case B: P > 1 and N <= grain (Indivisible range inline on W0)
    // ------------------------------------------------------------------
    if (N <= grain) {
      steps.push({
        phase: 'init',
        phaseLabel: t.phaseInit,
        narration: fmtStr(t.narInitMulti, { p: P, bg: P - 1, nodes: topo.numaNodes, ccx: topo.ccxClusters }),
        codeLines: codeSpec.lines.init,
        workers: emptyWorkers('idle'),
        deques: emptyDeques(),
        dequeMask: 0,
        focusWorker: 0,
        stealArc: null,
        probedTiers: [],
        activeTier: null,
        treeNodes: [{ id: 0, b: 0, e: N, depth: 0, state: 'queued', owner: 0 }],
        slices: [],
        prefixOffsets: [],
        writtenSlices: [],
        stealCounts: { ccx: 0, numa: 0, remote: 0 },
        casLastElement: false,
        lanes: snapshotLanes(),
        fallbackMode: 'indivisible'
      });

      const wsRun = emptyWorkers('parked');
      wsRun[0].state = 'direct';
      wsRun[0].task = '[0,' + N + ')';
      const sIdx = steps.length;
      pushLane(0, fmtStr(t.evDirect, { b: 0, e: N, off: '00' }), 'ok', sIdx);
      const onlySlice = {
        k: 0,
        b: 0,
        e: N,
        worker: 0,
        pass2Worker: 0,
        offset: 0,
        bytes: allBytes.slice(),
        text: items.map((it) => it.formatted).join('')
      };
      steps.push({
        phase: 'format',
        phaseLabel: t.phaseFallback,
        narration: fmtStr(t.narIndivisible, { n: N, g: grain, bg: P - 1 }),
        codeLines: codeSpec.lines.format,
        workers: wsRun,
        deques: emptyDeques(),
        dequeMask: 0,
        focusWorker: 0,
        stealArc: null,
        probedTiers: ['local'],
        activeTier: 'local',
        treeNodes: [{ id: 0, b: 0, e: N, depth: 0, state: 'done', owner: 0 }],
        slices: [onlySlice],
        prefixOffsets: [0],
        writtenSlices: [onlySlice],
        newlyWrittenKeys: [0],
        stealCounts: { ccx: 0, numa: 0, remote: 0 },
        casLastElement: false,
        lanes: snapshotLanes(),
        fallbackMode: 'indivisible'
      });

      const wsEnd = emptyWorkers('parked');
      wsEnd[0].state = 'idle';
      steps.push({
        phase: 'done',
        phaseLabel: t.phaseDone,
        narration: fmtStr(t.narDone, { total: totalBytes, steals: 0, c: 0, nu: 0, r: 0 }),
        codeLines: codeSpec.lines.done,
        workers: wsEnd,
        deques: emptyDeques(),
        dequeMask: 0,
        focusWorker: 0,
        stealArc: null,
        probedTiers: ['local'],
        activeTier: 'local',
        treeNodes: [{ id: 0, b: 0, e: N, depth: 0, state: 'done', owner: 0 }],
        slices: [onlySlice],
        prefixOffsets: [0],
        writtenSlices: [onlySlice],
        newlyWrittenKeys: [],
        stealCounts: { ccx: 0, numa: 0, remote: 0 },
        casLastElement: false,
        lanes: snapshotLanes(),
        fallbackMode: 'indivisible'
      });

      return { topo, items, allBytes, totalBytes, truncatedCount, codeSpec, steps };
    }

    // Step 0 for multi-thread paths
    steps.push({
      phase: 'init',
      phaseLabel: t.phaseInit,
      narration: fmtStr(t.narInitMulti, { p: P, bg: P - 1, nodes: topo.numaNodes, ccx: topo.ccxClusters }),
      codeLines: codeSpec.lines.init,
      workers: emptyWorkers('idle'),
      deques: emptyDeques(),
      dequeMask: 0,
      focusWorker: 0,
      stealArc: null,
      probedTiers: [],
      activeTier: null,
      treeNodes: [{ id: 0, b: 0, e: N, depth: 0, state: 'queued', owner: 0 }],
      slices: [],
      prefixOffsets: [],
      writtenSlices: [],
      stealCounts: { ccx: 0, numa: 0, remote: 0 },
      casLastElement: false,
      lanes: snapshotLanes(),
      fallbackMode: null
    });

    // ------------------------------------------------------------------
    // Case C: Static / Affinity / NUMA policies (slice_claimed_mask)
    // ------------------------------------------------------------------
    if (!isWorkStealing) {
      const maxNeeded = Math.max(1, Math.ceil(N / grain));
      const P_eff = Math.min(P, maxNeeded);
      const boundaries = [0];
      const slices = [];
      for (let s = 0; s < P_eff; s++) {
        const b = Math.floor((s * N) / P_eff);
        const e = Math.floor(((s + 1) * N) / P_eff);
        boundaries.push(e);
        if (b < e) {
          const slBytes = [];
          let txt = '';
          for (let i = b; i < e; i++) {
            for (const bt of items[i].bytes) slBytes.push(bt);
            txt += items[i].formatted;
          }
          let owner = s;
          if (isNuma && topo.numaNodes > 1) {
            const node0 = topo.workers.filter((w) => w.node === 0).map((w) => w.id);
            const node1 = topo.workers.filter((w) => w.node !== 0).map((w) => w.id);
            const ordered = node0.concat(node1);
            owner = ordered[s % ordered.length];
          }
          slices.push({
            k: slices.length,
            b,
            e,
            worker: owner,
            pass2Worker: owner,
            bytes: slBytes,
            byteLen: slBytes.length,
            text: txt,
            offset: 0,
            numaNode: isNuma ? 0 : topo.workers[owner].node
          });
        }
      }

      const treeNodes = slices.map((sl, idx) => ({
        id: idx + 1,
        b: sl.b,
        e: sl.e,
        depth: 1,
        state: 'queued',
        owner: sl.worker
      }));
      const partIdx = steps.length;
      const wsPart = emptyWorkers('idle');
      for (const sl of slices) {
        wsPart[sl.worker].state = 'active';
        wsPart[sl.worker].task = '[' + sl.b + ',' + sl.e + ')';
        pushLane(sl.worker, fmtStr(t.evClaim, { rng: '[' + sl.b + ',' + sl.e + ')' }), '', partIdx);
      }
      for (let w = 0; w < P; w++) {
        if (wsPart[w].state === 'idle') wsPart[w].state = 'parked';
      }

      const partNar = isAffinity
        ? fmtStr(t.narPartitionAff, { bounds: '[' + boundaries.join(', ') + ']' })
        : isNuma
          ? t.narPartitionNuma
          : fmtStr(t.narPartitionStatic, { n: N, s: slices.length });

      steps.push({
        phase: 'partition',
        phaseLabel: t.phasePartition,
        narration: partNar,
        codeLines: codeSpec.lines.split,
        workers: wsPart,
        deques: emptyDeques(),
        dequeMask: 0,
        focusWorker: 0,
        stealArc: null,
        probedTiers: [],
        activeTier: null,
        treeNodes: cloneTree(treeNodes),
        slices: slices.map((s) => Object.assign({}, s, { pass1Ready: false })),
        boundaries,
        sliceClaimedMask: ((1 << slices.length) - 1) >>> 0,
        prefixOffsets: [],
        writtenSlices: [],
        stealCounts: { ccx: 0, numa: 0, remote: 0 },
        casLastElement: false,
        lanes: snapshotLanes(),
        fallbackMode: null
      });

      const fmtIdx = steps.length;
      const wsFmt = emptyWorkers('idle');
      for (const sl of slices) {
        wsFmt[sl.worker].state = 'active';
        wsFmt[sl.worker].task = 'fmt [' + sl.b + ',' + sl.e + ')';
        pushLane(sl.worker, fmtStr(t.evFormat, { rng: '[' + sl.b + ',' + sl.e + ')', b: sl.byteLen }), 'active', fmtIdx);
      }
      for (let w = 0; w < P; w++) {
        if (wsFmt[w].state === 'idle') wsFmt[w].state = 'parked';
      }
      steps.push({
        phase: 'format',
        phaseLabel: t.phaseFormat,
        narration: fmtStr(t.narFormat, { lens: slices.map((s) => s.byteLen).join(', ') }),
        codeLines: codeSpec.lines.format,
        workers: wsFmt,
        deques: emptyDeques(),
        dequeMask: 0,
        focusWorker: 0,
        stealArc: null,
        probedTiers: ['local'],
        activeTier: 'local',
        treeNodes: treeNodes.map((n) => Object.assign({}, n, { state: 'active' })),
        slices: slices.map((s) => Object.assign({}, s, { pass1Ready: true })),
        boundaries,
        sliceClaimedMask: ((1 << slices.length) - 1) >>> 0,
        prefixOffsets: [],
        writtenSlices: [],
        stealCounts: { ccx: 0, numa: 0, remote: 0 },
        casLastElement: false,
        lanes: snapshotLanes(),
        fallbackMode: null
      });

      let acc = 0;
      const offs = [];
      for (const sl of slices) {
        sl.offset = acc;
        offs.push(acc);
        acc += sl.byteLen;
      }
      steps.push({
        phase: 'prefix',
        phaseLabel: t.phasePrefix,
        narration: fmtStr(t.narPrefix, { offs: offs.join(', '), total: totalBytes }),
        codeLines: codeSpec.lines.prefix,
        workers: emptyWorkers('idle'),
        deques: emptyDeques(),
        dequeMask: 0,
        focusWorker: 0,
        stealArc: null,
        probedTiers: [],
        activeTier: null,
        treeNodes: treeNodes.map((n) => Object.assign({}, n, { state: 'active' })),
        slices: slices.map((s) => Object.assign({}, s, { pass1Ready: true, prefixReady: true })),
        boundaries,
        sliceClaimedMask: ((1 << slices.length) - 1) >>> 0,
        prefixOffsets: offs.slice(),
        writtenSlices: [],
        stealCounts: { ccx: 0, numa: 0, remote: 0 },
        casLastElement: false,
        lanes: snapshotLanes(),
        fallbackMode: null
      });

      const scIdx = steps.length;
      const wsSc = emptyWorkers('idle');
      for (const sl of slices) {
        wsSc[sl.pass2Worker].state = 'copy';
        wsSc[sl.pass2Worker].task = '->0x' + sl.offset.toString(16).toUpperCase().padStart(2, '0');
        pushLane(sl.pass2Worker, fmtStr(t.evScatter, { off: sl.offset.toString(16).toUpperCase().padStart(2, '0') }), 'ok', scIdx);
      }
      for (let w = 0; w < P; w++) {
        if (wsSc[w].state === 'idle') wsSc[w].state = 'parked';
      }
      steps.push({
        phase: 'scatter',
        phaseLabel: t.phaseScatter,
        narration: fmtStr(t.narScatter, { extra: isAffinity ? t.narScatterAff : '' }),
        codeLines: codeSpec.lines.scatter,
        workers: wsSc,
        deques: emptyDeques(),
        dequeMask: 0,
        focusWorker: 0,
        stealArc: null,
        probedTiers: ['local'],
        activeTier: 'local',
        treeNodes: treeNodes.map((n) => Object.assign({}, n, { state: 'done' })),
        slices: slices.map((s) => Object.assign({}, s, { pass1Ready: true, prefixReady: true, pass2Done: true })),
        boundaries,
        sliceClaimedMask: ((1 << slices.length) - 1) >>> 0,
        prefixOffsets: offs.slice(),
        writtenSlices: slices.map((s) => Object.assign({}, s)),
        newlyWrittenKeys: slices.map((s) => s.k),
        stealCounts: { ccx: 0, numa: 0, remote: 0 },
        casLastElement: false,
        lanes: snapshotLanes(),
        fallbackMode: null
      });

      const wsDone = emptyWorkers('parked');
      wsDone[0].state = 'idle';
      steps.push({
        phase: 'done',
        phaseLabel: t.phaseDone,
        narration: fmtStr(t.narDone, { total: totalBytes, steals: 0, c: 0, nu: 0, r: 0 }),
        codeLines: codeSpec.lines.done,
        workers: wsDone,
        deques: emptyDeques(),
        dequeMask: 0,
        focusWorker: 0,
        stealArc: null,
        probedTiers: [],
        activeTier: null,
        treeNodes: treeNodes.map((n) => Object.assign({}, n, { state: 'done' })),
        slices: slices.map((s) => Object.assign({}, s, { pass1Ready: true, prefixReady: true, pass2Done: true })),
        boundaries,
        sliceClaimedMask: ((1 << slices.length) - 1) >>> 0,
        prefixOffsets: offs.slice(),
        writtenSlices: slices.map((s) => Object.assign({}, s)),
        newlyWrittenKeys: [],
        stealCounts: { ccx: 0, numa: 0, remote: 0 },
        casLastElement: false,
        lanes: snapshotLanes(),
        fallbackMode: null
      });

      return { topo, items, allBytes, totalBytes, truncatedCount, codeSpec, steps };
    }

    // ------------------------------------------------------------------
    // Case D: Hierarchical Chase-Lev Work-Stealing
    //   (`parallel`, `parallel_streaming`, `parallel_grained`)
    // ------------------------------------------------------------------
    const deques = emptyDeques();
    let nextTreeId = 1;
    const rootNode = { id: 0, b: 0, e: N, depth: 0, state: 'active', owner: 0, stolen: false };
    const treeNodes = [rootNode];
    const workerRun = topo.workers.map(() => ({ holding: null, leaf: null }));
    workerRun[0].holding = rootNode;

    const completedLeaves = [];
    const stealCounts = { ccx: 0, numa: 0, remote: 0 };

    function leafTicks(b, e) {
      let bytes = 0;
      for (let i = b; i < e; i++) bytes += items[i].byteLen;
      return bytes >= 10 ? 2 : 1;
    }

    function snapshotWorkers(overrides) {
      return topo.workers.map((w) => {
        const ov = overrides && overrides[w.id];
        let st = 'idle';
        let task = '';
        if (workerRun[w.id].leaf) {
          st = 'active';
          task = '[' + workerRun[w.id].leaf.b + ',' + workerRun[w.id].leaf.e + ')';
        } else if (workerRun[w.id].holding) {
          st = 'split';
          task = '[' + workerRun[w.id].holding.b + ',' + workerRun[w.id].holding.e + ')';
        }
        return {
          id: w.id,
          ccx: w.ccx,
          node: w.node,
          state: ov && ov.state ? ov.state : st,
          task: ov && ov.task != null ? ov.task : task
        };
      });
    }

    function findVictim(thiefId, round) {
      const me = topo.workers[thiefId];
      const ccxList = [];
      const numaList = [];
      const remoteList = [];
      for (let k = 1; k < P; k++) {
        const v = (thiefId + round + k) % P;
        if (v === thiefId) continue;
        const vw = topo.workers[v];
        if (vw.ccx === me.ccx) ccxList.push(v);
        else if (vw.node === me.node) numaList.push(v);
        else remoteList.push(v);
      }
      const probed = ['local'];
      if (ccxList.length) {
        probed.push('ccx');
        for (const v of ccxList) {
          if (deques[v].bottom > deques[v].top) return { victim: v, tier: 'ccx', probed };
        }
      }
      if (numaList.length) {
        probed.push('numa');
        for (const v of numaList) {
          if (deques[v].bottom > deques[v].top) return { victim: v, tier: 'numa', probed };
        }
      }
      if (remoteList.length) {
        probed.push('remote');
        for (const v of remoteList) {
          if (deques[v].bottom > deques[v].top) return { victim: v, tier: 'remote', probed };
        }
      }
      return { victim: -1, tier: null, probed };
    }

    for (let round = 0; round < 36; round++) {
      for (let w = 0; w < P; w++) {
        const lf = workerRun[w].leaf;
        if (lf) {
          lf.remTicks--;
          if (lf.remTicks <= 0) {
            lf.state = 'done';
            const leafBytes = [];
            let txt = '';
            for (let i = lf.b; i < lf.e; i++) {
              for (const bt of items[i].bytes) leafBytes.push(bt);
              txt += items[i].formatted;
            }
            completedLeaves.push({
              b: lf.b,
              e: lf.e,
              worker: w,
              bytes: leafBytes,
              byteLen: leafBytes.length,
              text: txt,
              treeId: lf.id,
              stolen: !!lf.stolen
            });
            workerRun[w].leaf = null;
          }
        }
      }

      const anyActive = workerRun.some((r) => r.holding || r.leaf);
      const anyDeque = deques.some((d) => d.bottom > d.top);
      if (!anyActive && !anyDeque) break;

      const splitMsgs = [];
      const leafMsgs = [];
      const splitFocus = [];
      const splitStepIdx = steps.length;
      let anySplit = false;
      const splitOverrides = {};
      const pendingLeaves = [];

      for (let w = 0; w < P; w++) {
        const hr = workerRun[w].holding;
        if (!hr) continue;
        if (hr.e - hr.b > grain) {
          anySplit = true;
          const mid = hr.b + Math.floor((hr.e - hr.b) / 2);
          hr.state = 'done';
          const leftNode = { id: nextTreeId++, b: hr.b, e: mid, depth: hr.depth + 1, state: 'active', owner: w, stolen: false };
          const rightNode = { id: nextTreeId++, b: mid, e: hr.e, depth: hr.depth + 1, state: 'queued', owner: w, stolen: false };
          treeNodes.push(leftNode, rightNode);
          workerRun[w].holding = leftNode;
          deques[w].slots[deques[w].bottom] = rightNode;
          deques[w].bottom++;
          splitFocus.push(w);
          splitOverrides[w] = { state: 'split', task: '[' + hr.b + ',' + mid + ') + push [' + mid + ',' + hr.e + ')' };
          splitMsgs.push('W' + w + ': [' + hr.b + ',' + hr.e + ') → [' + hr.b + ',' + mid + ') + push([' + mid + ',' + hr.e + '))');
          pushLane(w, fmtStr(t.evSplitPush, { rng: '[' + mid + ',' + hr.e + ')' }), '', splitStepIdx);
        } else {
          workerRun[w].holding = null;
          workerRun[w].leaf = Object.assign(hr, { remTicks: leafTicks(hr.b, hr.e), state: 'active' });
          let bCount = 0;
          for (let i = hr.b; i < hr.e; i++) bCount += items[i].byteLen;
          leafMsgs.push('W' + w + '→[' + hr.b + ',' + hr.e + ') (' + bCount + 'B)');
          pendingLeaves.push({ w, text: fmtStr(t.evFormat, { rng: '[' + hr.b + ',' + hr.e + ')', b: bCount }) });
        }
      }

      if (anySplit) {
        for (const pl of pendingLeaves) pushLane(pl.w, pl.text, 'active', splitStepIdx);
        steps.push({
          phase: 'split',
          phaseLabel: t.phaseSplit,
          narration: fmtStr(t.narSplit, { detail: splitMsgs.join(' · ') }),
          codeLines: codeSpec.lines.split,
          workers: snapshotWorkers(splitOverrides),
          deques: cloneDeques(deques),
          dequeMask: computeNonEmptyMask(deques),
          focusWorker: splitFocus[0] != null ? splitFocus[0] : 0,
          stealArc: null,
          probedTiers: ['local'],
          activeTier: 'local',
          treeNodes: cloneTree(treeNodes),
          slices: [],
          prefixOffsets: [],
          writtenSlices: [],
          stealCounts: Object.assign({}, stealCounts),
          casLastElement: false,
          lanes: snapshotLanes(),
          fallbackMode: null
        });
      }

      const stealStepIdx = steps.length;
      const stealMsgs = [];
      let primaryArc = null;
      let primaryTier = null;
      let primaryProbed = [];
      let primaryFocus = 0;
      let casLast = false;
      const stealOverrides = {};

      for (let w = 0; w < P; w++) {
        if (workerRun[w].holding || workerRun[w].leaf) continue;
        if (deques[w].bottom > deques[w].top) {
          const wasLast = deques[w].bottom - deques[w].top === 1;
          const bIdx = deques[w].bottom - 1;
          const item = deques[w].slots[bIdx];
          if (wasLast) {
            deques[w].top++;
            deques[w].bottom = deques[w].top;
            casLast = true;
          } else {
            deques[w].bottom--;
          }
          item.state = 'active';
          item.owner = w;
          workerRun[w].holding = item;
          primaryFocus = w;
          if (!primaryTier) {
            primaryTier = 'local';
            primaryProbed = ['local'];
          }
          stealOverrides[w] = { state: 'active', task: 'pop [' + item.b + ',' + item.e + ')' };
          stealMsgs.push('W' + w + (wasLast ? ' pop(t==b CAS) ' : ' pop ') + '[' + item.b + ',' + item.e + ')');
          pushLane(w, fmtStr(wasLast ? t.evPopLast : t.evPop, { rng: '[' + item.b + ',' + item.e + ')' }), 'active', stealStepIdx);
          continue;
        }

        const hit = findVictim(w, round);
        if (hit.victim >= 0) {
          const v = hit.victim;
          const tIdx = deques[v].top;
          const item = deques[v].slots[tIdx];
          deques[v].top++;
          item.state = 'active';
          item.owner = w;
          item.stolen = true;
          workerRun[w].holding = item;
          stealCounts[hit.tier]++;
          if (!primaryArc) {
            primaryArc = { from: v, to: w, tier: hit.tier, label: '[' + item.b + ',' + item.e + ')' };
            primaryTier = hit.tier;
            primaryProbed = hit.probed;
            primaryFocus = v;
          }
          stealOverrides[w] = { state: 'steal', task: 'steal [' + item.b + ',' + item.e + ')←W' + v };
          if (!stealOverrides[v]) stealOverrides[v] = { state: 'victim' };
          const tierTag = hit.tier === 'ccx' ? 'CCX' : hit.tier === 'numa' ? 'NUMA' : 'Remote';
          stealMsgs.push('W' + w + ' steals [' + item.b + ',' + item.e + ') from W' + v + ' top (' + tierTag + ')');
          pushLane(w, fmtStr(t.evSteal, { rng: '[' + item.b + ',' + item.e + ')', v, tier: tierTag }), 'warn', stealStepIdx);
        }
      }

      if (!anySplit && pendingLeaves.length > 0 && stealMsgs.length > 0) {
        for (const pl of pendingLeaves) pushLane(pl.w, pl.text, 'active', stealStepIdx);
      }

      if (stealMsgs.length > 0) {
        steps.push({
          phase: 'steal',
          phaseLabel: t.phaseSteal,
          narration: fmtStr(t.narSteal, { detail: stealMsgs.join(' · ') }),
          codeLines: codeSpec.lines.steal,
          workers: snapshotWorkers(stealOverrides),
          deques: cloneDeques(deques),
          dequeMask: computeNonEmptyMask(deques),
          focusWorker: primaryFocus,
          stealArc: primaryArc,
          probedTiers: primaryProbed,
          activeTier: primaryTier,
          treeNodes: cloneTree(treeNodes),
          slices: [],
          prefixOffsets: [],
          writtenSlices: [],
          stealCounts: Object.assign({}, stealCounts),
          casLastElement: casLast,
          lanes: snapshotLanes(),
          fallbackMode: null
        });
      } else if (!anySplit && pendingLeaves.length > 0) {
        const fmtLeafIdx = steps.length;
        for (const pl of pendingLeaves) pushLane(pl.w, pl.text, 'active', fmtLeafIdx);
        steps.push({
          phase: 'format',
          phaseLabel: t.phaseFormat,
          narration: fmtStr(t.narFormattingLeaves, { detail: leafMsgs.join(' · ') }),
          codeLines: codeSpec.lines.format,
          workers: snapshotWorkers(null),
          deques: cloneDeques(deques),
          dequeMask: computeNonEmptyMask(deques),
          focusWorker: pendingLeaves[0].w,
          stealArc: null,
          probedTiers: ['local'],
          activeTier: 'local',
          treeNodes: cloneTree(treeNodes),
          slices: [],
          prefixOffsets: [],
          writtenSlices: [],
          stealCounts: Object.assign({}, stealCounts),
          casLastElement: false,
          lanes: snapshotLanes(),
          fallbackMode: null
        });
      }
    }

    completedLeaves.sort((a, b) => a.b - b.b);
    const slices = completedLeaves.map((lf, k) => ({
      k,
      b: lf.b,
      e: lf.e,
      worker: lf.worker,
      pass2Worker: lf.worker,
      bytes: lf.bytes,
      byteLen: lf.byteLen,
      text: lf.text,
      offset: 0,
      stolen: lf.stolen
    }));

    steps.push({
      phase: 'format',
      phaseLabel: t.phaseFormat,
      narration: fmtStr(t.narFormat, { lens: slices.map((s) => s.byteLen).join(', ') }),
      codeLines: codeSpec.lines.format,
      workers: emptyWorkers('idle'),
      deques: cloneDeques(deques),
      dequeMask: 0,
      focusWorker: 0,
      stealArc: null,
      probedTiers: ['local'],
      activeTier: 'local',
      treeNodes: treeNodes.map((n) => Object.assign({}, n, { state: 'done' })),
      slices: slices.map((s) => Object.assign({}, s, { pass1Ready: true })),
      prefixOffsets: [],
      writtenSlices: [],
      stealCounts: Object.assign({}, stealCounts),
      casLastElement: false,
      lanes: snapshotLanes(),
      fallbackMode: null
    });

    let acc = 0;
    const offs = [];
    for (const sl of slices) {
      sl.offset = acc;
      offs.push(acc);
      acc += sl.byteLen;
    }
    steps.push({
      phase: 'prefix',
      phaseLabel: t.phasePrefix,
      narration: fmtStr(t.narPrefix, { offs: offs.join(', '), total: totalBytes }),
      codeLines: codeSpec.lines.prefix,
      workers: emptyWorkers('idle'),
      deques: cloneDeques(deques),
      dequeMask: 0,
      focusWorker: 0,
      stealArc: null,
      probedTiers: [],
      activeTier: null,
      treeNodes: treeNodes.map((n) => Object.assign({}, n, { state: 'done' })),
      slices: slices.map((s) => Object.assign({}, s, { pass1Ready: true, prefixReady: true })),
      prefixOffsets: offs.slice(),
      writtenSlices: [],
      stealCounts: Object.assign({}, stealCounts),
      casLastElement: false,
      lanes: snapshotLanes(),
      fallbackMode: null
    });

    const scIdx = steps.length;
    const wsSc = emptyWorkers('idle');
    for (const sl of slices) {
      wsSc[sl.pass2Worker].state = 'copy';
      wsSc[sl.pass2Worker].task = '->0x' + sl.offset.toString(16).toUpperCase().padStart(2, '0');
      pushLane(sl.pass2Worker, fmtStr(t.evScatter, { off: sl.offset.toString(16).toUpperCase().padStart(2, '0') }), 'ok', scIdx);
    }
    steps.push({
      phase: 'scatter',
      phaseLabel: t.phaseScatter,
      narration: fmtStr(t.narScatter, { extra: isStreaming ? t.narScatterNt : '' }),
      codeLines: codeSpec.lines.scatter,
      workers: wsSc,
      deques: cloneDeques(deques),
      dequeMask: 0,
      focusWorker: 0,
      stealArc: null,
      probedTiers: ['local'],
      activeTier: 'local',
      treeNodes: treeNodes.map((n) => Object.assign({}, n, { state: 'done' })),
      slices: slices.map((s) => Object.assign({}, s, { pass1Ready: true, prefixReady: true, pass2Done: true })),
      prefixOffsets: offs.slice(),
      writtenSlices: slices.map((s) => Object.assign({}, s)),
      newlyWrittenKeys: slices.map((s) => s.k),
      stealCounts: Object.assign({}, stealCounts),
      casLastElement: false,
      lanes: snapshotLanes(),
      fallbackMode: null
    });

    const totalSteals = stealCounts.ccx + stealCounts.numa + stealCounts.remote;
    steps.push({
      phase: 'done',
      phaseLabel: t.phaseDone,
      narration: fmtStr(t.narDone, {
        total: totalBytes,
        steals: totalSteals,
        c: stealCounts.ccx,
        nu: stealCounts.numa,
        r: stealCounts.remote
      }),
      codeLines: codeSpec.lines.done,
      workers: emptyWorkers('parked').map((w, i) => (i === 0 ? Object.assign({}, w, { state: 'idle' }) : w)),
      deques: cloneDeques(deques),
      dequeMask: 0,
      focusWorker: 0,
      stealArc: null,
      probedTiers: [],
      activeTier: null,
      treeNodes: treeNodes.map((n) => Object.assign({}, n, { state: 'done' })),
      slices: slices.map((s) => Object.assign({}, s, { pass1Ready: true, prefixReady: true, pass2Done: true })),
      prefixOffsets: offs.slice(),
      writtenSlices: slices.map((s) => Object.assign({}, s)),
      newlyWrittenKeys: [],
      stealCounts: Object.assign({}, stealCounts),
      casLastElement: false,
      lanes: snapshotLanes(),
      fallbackMode: null
    });

    return { topo, items, allBytes, totalBytes, truncatedCount, codeSpec, steps };
  }

  let uidCounter = 0;

  FIO.widget('parallel-anim', {
    deps: ['assets/js/anim-kit.js'],
    mount(el, config, ctx) {
      const anim = FIO.anim;
      const t = ctx.t(S);
      const uid = 'pa-' + (++uidCounter);

      let poolSize = clampInt(config && config.pool, 1, 16, 8);
      let hint = HINTS.includes(config && config.hint) ? config.hint : 'parallel';
      let grain = clampInt(config && config.grain, 1, 64, 2);
      let itemText = Array.isArray(config && config.items)
        ? config.items.join(', ')
        : typeof (config && config.items) === 'string' && config.items.trim()
          ? config.items
          : DEFAULT_ITEMS.join(', ');
      let pinnedWorker = null;
      let cancelTween = null;

      el.innerHTML =
        '<div class="w-toolbar w-pa-config">' +
        '  <div class="w-pa-field w-pa-field-pool">' +
        '    <div class="w-pa-field-head"><label class="w-label" for="' + uid + '-pool">' + ctx.esc(t.poolSize) + '</label>' +
        '    <span class="w-chip w-pa-pool-badge">P=' + poolSize + '</span></div>' +
        '    <div class="w-pa-pool-row">' +
        '      <input type="range" id="' + uid + '-pool" class="w-range w-pa-pool-range" min="1" max="16" value="' + poolSize + '" aria-label="' + ctx.esc(t.poolSize) + '">' +
        '      <input type="number" class="w-input w-pa-pool-num" min="1" max="16" value="' + poolSize + '" style="width:54px" aria-label="' + ctx.esc(t.poolSize) + '">' +
        '    </div>' +
        '  </div>' +
        '  <div class="w-pa-field w-pa-field-hint">' +
        '    <label class="w-label" for="' + uid + '-hint">' + ctx.esc(t.hint) + '</label>' +
        '    <select id="' + uid + '-hint" class="w-select w-pa-hint-sel">' +
        HINTS.map((h) => '<option value="' + h + '">' + ctx.esc(t.hintDesc[h] || h) + '</option>').join('') +
        '    </select>' +
        '  </div>' +
        '  <div class="w-pa-field w-pa-field-grain">' +
        '    <label class="w-label" for="' + uid + '-grain">' + ctx.esc(t.grainSize) + '</label>' +
        '    <input type="number" id="' + uid + '-grain" class="w-input w-pa-grain-num" min="1" max="64" value="' + grain + '">' +
        '  </div>' +
        '  <div class="w-pa-field w-pa-field-items">' +
        '    <div class="w-pa-field-head"><label class="w-label" for="' + uid + '-items">' + ctx.esc(t.inputItems) + '</label>' +
        '      <div style="display:flex;gap:4px">' +
        '        <button type="button" class="w-btn w-pa-mini-btn w-pa-preset-mix">' + ctx.esc(t.presetMixed) + '</button>' +
        '        <button type="button" class="w-btn w-pa-mini-btn w-pa-preset-skew">' + ctx.esc(t.presetSkewed) + '</button>' +
        '      </div>' +
        '    </div>' +
        '    <div class="w-pa-items-row">' +
        '      <input type="text" id="' + uid + '-items" class="w-input w-pa-items-inp" value="' + ctx.esc(itemText) + '" spellcheck="false">' +
        '    </div>' +
        '  </div>' +
        '</div>' +
        '<div class="w-pa-ctrl-wrap"></div>' +
        '<div class="w-pa-narration">' +
        '  <div class="w-pa-narr-top">' +
        '    <span class="badge w-pa-phase-badge"></span>' +
        '    <span class="badge info w-pa-mode-badge"></span>' +
        '    <div class="w-pa-metrics"></div>' +
        '  </div>' +
        '  <p class="w-pa-narr-text"></p>' +
        '</div>' +
        '<div class="w-pa-stage">' +
        '  <div class="w-pa-col">' +
        '    <div class="w-pa-box">' +
        '      <div class="w-pa-box-head">' +
        '        <span class="w-pa-box-title">' + ctx.esc(t.secTopology) + '</span>' +
        '        <span class="w-chip w-pa-topo-summary"></span>' +
        '      </div>' +
        '      <div class="w-pa-tier-bar"></div>' +
        '      <div class="w-pa-topo-wrap">' +
        '        <div class="w-pa-numa-grid"></div>' +
        '        <svg class="w-pa-steal-svg" aria-hidden="true"></svg>' +
        '      </div>' +
        '      <div class="w-pa-banner-slot"></div>' +
        '    </div>' +
        '    <div class="w-pa-box">' +
        '      <div class="w-pa-box-head">' +
        '        <span class="w-pa-box-title">' + ctx.esc(t.secRange) + '</span>' +
        '        <span class="w-chip w-pa-range-badge"></span>' +
        '      </div>' +
        '      <div class="w-pa-tree"></div>' +
        '    </div>' +
        '  </div>' +
        '  <div class="w-pa-col">' +
        '    <div class="w-pa-box w-pa-code-wrap"></div>' +
        '    <div class="w-pa-box">' +
        '      <div class="w-pa-box-head">' +
        '        <span class="w-pa-box-title">' + ctx.esc(t.secDeque) + '</span>' +
        '        <span class="w-chip w-pa-deque-who"></span>' +
        '      </div>' +
        '      <div class="w-pa-deque-body"></div>' +
        '    </div>' +
        '  </div>' +
        '</div>' +
        '<div class="w-pa-lower">' +
        '  <div class="w-pa-box">' +
        '    <div class="w-pa-box-head">' +
        '      <span class="w-pa-box-title">' + ctx.esc(t.secTwoPass) + '</span>' +
        '      <span class="w-chip w-pa-tp-badge"></span>' +
        '    </div>' +
        '    <div class="w-pa-twopass"></div>' +
        '    <div class="w-pa-byte-wrap">' +
        '      <div class="w-pa-byte-head">' +
        '        <strong>' + ctx.esc(t.secOutput) + '</strong>' +
        '        <span class="w-mono w-pa-byte-info"></span>' +
        '      </div>' +
        '      <div class="w-pa-bytegrid"></div>' +
        '    </div>' +
        '  </div>' +
        '  <div class="w-pa-box w-pa-lanes-box">' +
        '    <div class="w-pa-box-head">' +
        '      <span class="w-pa-box-title">' + ctx.esc(t.secLanes) + '</span>' +
        '    </div>' +
        '    <div class="w-pa-lanes"></div>' +
        '  </div>' +
        '</div>';

      const poolRange = el.querySelector('.w-pa-pool-range');
      const poolNum = el.querySelector('.w-pa-pool-num');
      const poolBadge = el.querySelector('.w-pa-pool-badge');
      const hintSel = el.querySelector('.w-pa-hint-sel');
      const grainNum = el.querySelector('.w-pa-grain-num');
      const itemsInp = el.querySelector('.w-pa-items-inp');
      const btnMix = el.querySelector('.w-pa-preset-mix');
      const btnSkew = el.querySelector('.w-pa-preset-skew');
      const ctrlWrap = el.querySelector('.w-pa-ctrl-wrap');
      const phaseBadge = el.querySelector('.w-pa-phase-badge');
      const modeBadge = el.querySelector('.w-pa-mode-badge');
      const metricsEl = el.querySelector('.w-pa-metrics');
      const narrText = el.querySelector('.w-pa-narr-text');
      const topoSummary = el.querySelector('.w-pa-topo-summary');
      const tierBar = el.querySelector('.w-pa-tier-bar');
      const topoWrap = el.querySelector('.w-pa-topo-wrap');
      const numaGrid = el.querySelector('.w-pa-numa-grid');
      const stealSvg = el.querySelector('.w-pa-steal-svg');
      const bannerSlot = el.querySelector('.w-pa-banner-slot');
      const rangeBadge = el.querySelector('.w-pa-range-badge');
      const treeEl = el.querySelector('.w-pa-tree');
      const codeWrap = el.querySelector('.w-pa-code-wrap');
      const dequeWho = el.querySelector('.w-pa-deque-who');
      const dequeBody = el.querySelector('.w-pa-deque-body');
      const tpBadge = el.querySelector('.w-pa-tp-badge');
      const twoPassEl = el.querySelector('.w-pa-twopass');
      const byteInfo = el.querySelector('.w-pa-byte-info');
      const byteWrapEl = el.querySelector('.w-pa-bytegrid');
      const lanesWrapEl = el.querySelector('.w-pa-lanes');

      hintSel.value = hint;

      let sim = simulate(poolSize, hint, grain, parseItems(itemText), t);
      let codeCtrl = anim.codePanel(codeWrap, sim.codeSpec.code, 'cpp', { title: t.secCode });
      let lanesCtrl = anim.lanes(
        lanesWrapEl,
        sim.topo.workers.map((w) => ({ id: 'w' + w.id, label: 'W' + w.id + ' (N' + w.node + '·L3#' + w.ccx + ')' }))
      );
      let gridCells = Math.min(96, Math.max(16, Math.ceil(Math.max(1, sim.totalBytes) / 16) * 16));
      let gridCtrl = anim.byteGrid(byteWrapEl, { cells: gridCells, cols: 16, baseOffset: 0 });

      const tl = anim.timeline(sim.steps, {
        intervalMs: 1100,
        reducedMotion: ctx.reducedMotion
      });
      const ctrl = anim.controls(ctrlWrap, tl, ctx);

      function workerColor(id) {
        return 'var(--w-pa-c' + (id % 16) + ')';
      }

      function workerStateLabel(st) {
        const map = {
          idle: t.stIdle,
          active: t.stActive,
          split: t.stSplit,
          steal: t.stSteal,
          victim: t.stSteal,
          copy: t.stCopy,
          parked: t.stParked,
          direct: t.stDirect
        };
        return map[st] || st;
      }

      function drawStealArc(arc, animateArc) {
        stealSvg.innerHTML = '';
        if (!arc) return;
        const wrapRect = topoWrap.getBoundingClientRect();
        const fromEl = topoWrap.querySelector('[data-worker="' + arc.from + '"]');
        const toEl = topoWrap.querySelector('[data-worker="' + arc.to + '"]');
        if (!fromEl || !toEl || !wrapRect.width) return;

        const r1 = fromEl.getBoundingClientRect();
        const r2 = toEl.getBoundingClientRect();
        const x1 = r1.left - wrapRect.left + r1.width * 0.5;
        const y1 = r1.top - wrapRect.top + r1.height * 0.35;
        const x2 = r2.left - wrapRect.left + r2.width * 0.5;
        const y2 = r2.top - wrapRect.top + r2.height * 0.35;
        const dx = x2 - x1;
        const dy = y2 - y1;
        const dist = Math.hypot(dx, dy) || 1;
        const lift = Math.min(54, Math.max(22, dist * 0.28));
        const mx = (x1 + x2) * 0.5;
        const my = Math.min(y1, y2) - lift;
        const d = 'M ' + x1.toFixed(1) + ' ' + y1.toFixed(1) + ' Q ' + mx.toFixed(1) + ' ' + my.toFixed(1) + ' ' + x2.toFixed(1) + ' ' + y2.toFixed(1);

        const colVar = arc.tier === 'ccx' ? '--ok' : arc.tier === 'numa' ? '--info' : '--warn';
        const color = ctx.cssVar(colVar) || '#059669';
        const markerId = uid + '-arrow-' + arc.tier;

        const defs = anim.svg('defs', null, [
          anim.svg('marker', {
            id: markerId,
            viewBox: '0 0 10 10',
            refX: '8',
            refY: '5',
            markerWidth: '6',
            markerHeight: '6',
            orient: 'auto-start-reverse'
          }, [anim.svg('path', { d: 'M 0 1 L 10 5 L 0 9 z', fill: color })])
        ]);
        const path = anim.svg('path', {
          d,
          fill: 'none',
          stroke: color,
          'stroke-width': '2.5',
          'stroke-linecap': 'round',
          'marker-end': 'url(#' + markerId + ')'
        });
        const dot = anim.svg('circle', { r: '4', fill: color });
        const tierTxt = arc.tier === 'ccx' ? 'CCX/L3' : arc.tier === 'numa' ? 'NUMA' : 'Remote';
        const lx = 0.25 * x1 + 0.5 * mx + 0.25 * x2;
        const ly = 0.25 * y1 + 0.5 * my + 0.25 * y2 - 6;
        const pillBg = anim.svg('rect', {
          x: (lx - 44).toFixed(1),
          y: (ly - 11).toFixed(1),
          width: '88',
          height: '16',
          rx: '8',
          fill: ctx.cssVar('--bg-elev') || '#ffffff',
          stroke: color,
          'stroke-width': '1.2'
        });
        const pillText = anim.svg('text', {
          x: lx.toFixed(1),
          y: ly.toFixed(1),
          'text-anchor': 'middle',
          'font-size': '9.5',
          'font-weight': '700',
          'font-family': 'var(--font-mono)',
          fill: color
        }, tierTxt + ' ' + arc.label);

        stealSvg.appendChild(defs);
        stealSvg.appendChild(path);
        stealSvg.appendChild(dot);
        stealSvg.appendChild(pillBg);
        stealSvg.appendChild(pillText);

        if (cancelTween) {
          cancelTween();
          cancelTween = null;
        }
        const totalLen = path.getTotalLength ? path.getTotalLength() : dist;
        if (!animateArc || ctx.reducedMotion || !path.getPointAtLength) {
          dot.setAttribute('cx', x2.toFixed(1));
          dot.setAttribute('cy', y2.toFixed(1));
          return;
        }
        path.style.strokeDasharray = String(totalLen);
        path.style.strokeDashoffset = String(totalLen);
        cancelTween = anim.tween((p) => {
          path.style.strokeDashoffset = String(totalLen * (1 - p));
          const pt = path.getPointAtLength(totalLen * p);
          dot.setAttribute('cx', pt.x.toFixed(1));
          dot.setAttribute('cy', pt.y.toFixed(1));
        }, 420);
      }

      let lastRenderedStep = null;

      function renderStep(step, idx) {
        if (!step) return;
        lastRenderedStep = step;

        const curIsNuma = hint === 'parallel_numa';
        const curIsStreaming = hint === 'parallel_streaming';
        const curIsAffinity = hint === 'parallel_affinity';

        const phaseCls =
          step.phase === 'done' ? 'ok' : step.phase === 'steal' ? 'warn' : step.phase === 'prefix' ? 'violet' : 'info';
        phaseBadge.className = 'badge ' + phaseCls + ' w-pa-phase-badge';
        phaseBadge.textContent = step.phaseLabel;

        const modeText =
          poolSize === 1
            ? t.modeFallback
            : sim.items.length <= grain
              ? t.modeIndivisible
              : t.modeParallel;
        modeBadge.className = 'badge ' + (poolSize === 1 ? 'ok' : 'info') + ' w-pa-mode-badge';
        modeBadge.textContent = modeText;

        const osThreads = poolSize === 1 ? 0 : poolSize - 1;
        const sc = step.stealCounts || { ccx: 0, numa: 0, remote: 0 };
        const slabCount = step.fallbackMode ? 0 : step.slices ? step.slices.length : 0;
        const ntOn = poolSize > 1 && curIsStreaming && sim.items.length > grain;

        metricsEl.innerHTML =
          '<span class="w-chip">' + ctx.esc(t.osThreads) + ': ' + osThreads + '</span>' +
          '<span class="w-chip">' + ctx.esc(t.steals) + ': ' + sc.ccx + '/' + sc.numa + '/' + sc.remote + '</span>' +
          '<span class="w-chip">' + ctx.esc(t.slabs) + ': ' + slabCount + '</span>' +
          '<span class="w-chip">' + ctx.esc(t.ntBypass) + ': ' + ctx.esc(ntOn ? t.on : t.off) + '</span>' +
          '<span class="w-chip">' + ctx.esc(t.totalBytes) + ': ' + sim.totalBytes + ' B</span>';

        narrText.textContent = step.narration;

        codeCtrl.setLine(step.codeLines);

        const probed = new Set(step.probedTiers || []);
        const tiers = [
          { k: 'local', lbl: t.tierLocal },
          { k: 'ccx', lbl: t.tierCcx },
          { k: 'numa', lbl: t.tierNuma },
          { k: 'remote', lbl: t.tierRemote }
        ];
        tierBar.innerHTML = tiers
          .map((tr) => {
            const isAct = step.activeTier === tr.k;
            const isPr = !isAct && probed.has(tr.k);
            return '<span class="w-pa-tier-pill' + (isAct ? ' active' : '') + (isPr ? ' probed' : '') + '" data-tier="' + tr.k + '">' + ctx.esc(tr.lbl) + '</span>';
          })
          .join('');

        topoSummary.textContent =
          'P=' + poolSize + ' · ' + sim.topo.numaNodes + ' NUMA · ' + sim.topo.ccxClusters + ' CCX';

        const focusW = pinnedWorker != null && pinnedWorker < poolSize ? pinnedWorker : step.focusWorker || 0;
        let numaHtml = '';
        for (let n = 0; n < sim.topo.numaNodes; n++) {
          const isPinnedNuma = curIsNuma && n === 0 && poolSize > 1;
          numaHtml += '<div class="w-pa-numa-node' + (isPinnedNuma ? ' pinned' : '') + '">';
          numaHtml +=
            '<div class="w-pa-numa-head"><span>' +
            ctx.esc(t.nodeLbl) + ' ' + n +
            '</span>' +
            (isPinnedNuma ? '<span class="badge info">' + ctx.esc(t.pinnedTag) + '</span>' : '') +
            '</div><div class="w-pa-ccx-grid">';
          const ccxSet = [...new Set(sim.topo.workers.filter((w) => w.node === n).map((w) => w.ccx))];
          for (const c of ccxSet) {
            numaHtml += '<div class="w-pa-ccx"><div class="w-pa-ccx-head"><span>' + ctx.esc(t.ccxLbl) + ' #' + c + '</span><span>L3</span></div><div class="w-pa-workers">';
            const wks = step.workers.filter((w) => w.node === n && w.ccx === c);
            for (const w of wks) {
              const dq = step.deques[w.id] || { top: 0, bottom: 0, slots: [] };
              const itemsInDq = [];
              for (let di = dq.top; di < dq.bottom; di++) {
                if (dq.slots[di]) itemsInDq.push('[' + dq.slots[di].b + ',' + dq.slots[di].e + ')');
              }
              const isStealer = step.stealArc && step.stealArc.to === w.id;
              const isVictim = step.stealArc && step.stealArc.from === w.id;
              const cls =
                'w-pa-worker' +
                (w.id === focusW ? ' inspected' : '') +
                (isStealer ? ' stealing' : '') +
                (isVictim ? ' victim' : '') +
                (w.state === 'parked' ? ' parked' : '');
              numaHtml +=
                '<button type="button" class="' + cls + '" data-worker="' + w.id + '" style="--wk-c:' + workerColor(w.id) + '">' +
                '<div class="w-pa-wk-top"><span class="w-pa-wk-id">W' + w.id + (w.id === 0 ? '★' : '') + '</span>' +
                '<span class="w-pa-wk-state">' + ctx.esc(workerStateLabel(w.state)) + '</span></div>' +
                '<div class="w-pa-wk-task">' + ctx.esc(w.task || '—') + '</div>' +
                '<div class="w-pa-wk-dq">' +
                (itemsInDq.length
                  ? itemsInDq.slice(0, 3).map((lbl) => '<span class="w-pa-dq-pill">' + ctx.esc(lbl) + '</span>').join('') +
                    (itemsInDq.length > 3 ? '<span>+' + (itemsInDq.length - 3) + '</span>' : '')
                  : '<span>dq[0]</span>') +
                '</div></button>';
            }
            numaHtml += '</div></div>';
          }
          numaHtml += '</div></div>';
        }
        numaGrid.innerHTML = numaHtml;

        numaGrid.querySelectorAll('.w-pa-worker').forEach((btn) => {
          btn.addEventListener('click', () => {
            const wid = Number(btn.dataset.worker);
            pinnedWorker = pinnedWorker === wid ? null : wid;
            renderStep(lastRenderedStep, tl.index);
          });
        });

        if (step.fallbackMode === 'pool1') {
          bannerSlot.innerHTML = '<div class="w-pa-fallback-callout">' + ctx.esc(t.fallbackBanner) + '</div>';
        } else if (step.fallbackMode === 'indivisible') {
          bannerSlot.innerHTML = '<div class="w-pa-fallback-callout">' + ctx.esc(fmtStr(t.indivisibleBanner, { n: sim.items.length, g: grain })) + '</div>';
        } else if (step.fallbackMode === 'empty') {
          bannerSlot.innerHTML = '<div class="w-pa-fallback-callout">' + ctx.esc(t.emptyBanner) + '</div>';
        } else {
          bannerSlot.innerHTML = '';
        }

        if (typeof requestAnimationFrame !== 'undefined') {
          requestAnimationFrame(() => drawStealArc(step.stealArc, true));
        }

        rangeBadge.textContent =
          'blocked_range{0, ' + sim.items.length + ', ' + grain + '}' +
          (sim.truncatedCount ? ' · ' + fmtStr(t.itemsCapNote, { max: sim.items.length }) : '');

        const byDepth = new Map();
        for (const nd of step.treeNodes || []) {
          if (!byDepth.has(nd.depth)) byDepth.set(nd.depth, []);
          byDepth.get(nd.depth).push(nd);
        }
        const sortedDepths = Array.from(byDepth.keys()).sort((a, b) => a - b);
        treeEl.innerHTML = sortedDepths
          .map((dp) => {
            const arr = byDepth.get(dp);
            return (
              '<div class="w-pa-tree-lvl">' +
              arr
                .map((nd) => {
                  const preview = sim.items.slice(nd.b, nd.e).map((it) => it.raw).join(' ');
                  return (
                    '<span class="w-pa-rnode ' + nd.state + (nd.stolen ? ' stolen' : '') + '" style="--wk-c:' + workerColor(nd.owner || 0) + '" title="' + ctx.esc(preview) + '">' +
                    '[' + nd.b + ',' + nd.e + ')' +
                    (nd.owner != null ? ' <small>W' + nd.owner + '</small>' : '') +
                    (nd.stolen ? ' <small>⚡</small>' : '') +
                    '</span>'
                  );
                })
                .join('') +
              '</div>'
            );
          })
          .join('');

        if (step.fallbackMode) {
          dequeWho.textContent = 'W0 · 0 allocs';
          const msg =
            step.fallbackMode === 'pool1'
              ? t.fallbackBanner
              : step.fallbackMode === 'indivisible'
                ? fmtStr(t.indivisibleBanner, { n: sim.items.length, g: grain })
                : t.emptyBanner;
          dequeBody.innerHTML = '<div class="w-pa-mask-row">' + ctx.esc(msg) + '</div>';
        } else if (step.boundaries) {
          dequeWho.textContent = t.hintDesc[hint];
          const maskStr = '0b' + (step.sliceClaimedMask || 0).toString(2).padStart(Math.max(1, step.slices.length), '0');
          dequeBody.innerHTML =
            '<div class="w-pa-deque-meta"><span class="w-chip">' + ctx.esc(t.staticMaskInfo) + '</span></div>' +
            '<div class="w-pa-mask-row"><span>slice_claimed_mask = ' + ctx.esc(maskStr) + '</span>' +
            (curIsAffinity ? '<span>· ' + ctx.esc(t.affBoundaries) + ': [' + step.boundaries.join(', ') + ']</span>' : '') +
            '</div>';
        } else {
          const dq = step.deques[focusW] || { top: 0, bottom: 0, slots: [] };
          let winStart = Math.max(0, Math.floor(dq.top / 8) * 8);
          if (dq.bottom >= winStart + 8) winStart = Math.max(0, dq.bottom - 7);
          dequeWho.textContent = 'W' + focusW + ' (' + ctx.esc(t.inspecting) + ')';
          let ringHtml = '<div class="w-pa-deque-meta">' +
            '<span class="w-chip" style="border-color:var(--warn)">top=' + dq.top + ' (' + ctx.esc(t.dequeTop) + ')</span>' +
            '<span class="w-chip" style="border-color:var(--ok)">bottom=' + dq.bottom + ' (' + ctx.esc(t.dequeBot) + ')</span>' +
            (step.casLastElement ? '<span class="badge warn">' + ctx.esc(t.dequeLastCas) + '</span>' : '') +
            '</div><div class="w-pa-ring">';
          for (let i = 0; i < 8; i++) {
            const idxSlot = winStart + i;
            const occ = idxSlot >= dq.top && idxSlot < dq.bottom;
            const isTop = idxSlot === dq.top;
            const isBot = idxSlot === dq.bottom;
            const slotObj = dq.slots[idxSlot];
            const cls =
              'w-pa-slot' +
              (occ ? ' occupied' : '') +
              (isTop ? ' at-top' : '') +
              (isBot ? ' at-bot' : '');
            ringHtml +=
              '<div class="' + cls + '">' +
              '<span class="w-pa-slot-idx">[' + idxSlot + ']</span>' +
              '<span class="w-pa-slot-val">' + (occ && slotObj ? '[' + slotObj.b + ',' + slotObj.e + ')' : '·') + '</span>' +
              '<span class="w-pa-slot-ptr' + (isBot && !isTop ? ' bot' : '') + '">' +
              (isTop && isBot ? 'T=B' : isTop ? 'TOP' : isBot ? 'BOT' : '') +
              '</span></div>';
          }
          ringHtml += '</div>';
          const maskBin = (step.dequeMask || 0).toString(2).padStart(poolSize, '0');
          ringHtml +=
            '<div class="w-pa-mask-row">' +
            '<span>' + ctx.esc(t.dequeMask) + ': <code>0b' + maskBin + '</code></span>' +
            '<span style="color:var(--fg-subtle)">· ' + ctx.esc(t.clickHint) + '</span>' +
            '</div>';
          dequeBody.innerHTML = ringHtml;
        }

        const slices = step.slices || [];
        if (step.fallbackMode) {
          tpBadge.textContent = t.pass1Direct;
          twoPassEl.innerHTML =
            '<div class="w-pa-tp-col active"><div class="w-pa-tp-head"><span>' + ctx.esc(t.pass1Direct) + '</span>' +
            '<span class="badge ok">0 slabs</span></div><div class="w-pa-slab-list">' +
            (slices.length
              ? slices
                  .map(
                    (sl) =>
                      '<div class="w-pa-slab ready hl" style="--wk-c:' + workerColor(sl.worker) + '">' +
                      '<span>W' + sl.worker + ' [' + sl.b + ',' + sl.e + ')</span>' +
                      '<span class="w-pa-slab-txt">' + ctx.esc(JSON.stringify(sl.text)) + '</span>' +
                      '<span>0x' + sl.offset.toString(16).toUpperCase().padStart(2, '0') + ' (+' + sl.bytes.length + 'B)</span>' +
                      '</div>'
                  )
                  .join('')
              : '<span class="w-mono" style="font-size:12px;color:var(--fg-subtle)">—</span>') +
            '</div></div>';
        } else {
          tpBadge.textContent = slices.length + ' shards · ' + sim.totalBytes + ' B';
          const p1Active = step.phase === 'format' || step.phase === 'prefix' || step.phase === 'scatter' || step.phase === 'done';
          const pfxActive = step.phase === 'prefix' || step.phase === 'scatter' || step.phase === 'done';
          const p2Active = step.phase === 'scatter' || step.phase === 'done';
          twoPassEl.innerHTML =
            '<div class="w-pa-twopass-grid">' +
            '  <div class="w-pa-tp-col' + (step.phase === 'format' ? ' active' : '') + '">' +
            '    <div class="w-pa-tp-head"><span>' + ctx.esc(t.pass1Title) + '</span>' +
            (curIsNuma ? '<span class="badge info">N0</span>' : '') + '</div>' +
            '    <div class="w-pa-slab-list">' +
            (slices.length
              ? slices
                  .map(
                    (sl) =>
                      '<div class="w-pa-slab' + (p1Active ? ' ready' : '') + (step.phase === 'format' ? ' hl' : '') + '" style="--wk-c:' + workerColor(sl.worker) + '">' +
                      '<span>T' + sl.k + ' W' + sl.worker + ' [' + sl.b + ',' + sl.e + ')</span>' +
                      '<span class="w-pa-slab-txt">' + ctx.esc(JSON.stringify(sl.text)) + '</span>' +
                      '<span>' + ctx.esc(t.lenLbl) + '=' + (p1Active ? sl.byteLen + 'B' : '?') + '</span>' +
                      '</div>'
                  )
                  .join('')
              : '<span class="w-mono" style="font-size:11.5px;color:var(--fg-subtle)">…</span>') +
            '    </div>' +
            '  </div>' +
            '  <div class="w-pa-tp-col' + (step.phase === 'prefix' ? ' active' : '') + '">' +
            '    <div class="w-pa-tp-head"><span>' + ctx.esc(t.prefixTitle) + '</span><span class="w-chip">' + sim.totalBytes + 'B</span></div>' +
            '    <div class="w-pa-slab-list">' +
            (slices.length
              ? slices
                  .map(
                    (sl) =>
                      '<div class="w-pa-slab' + (pfxActive ? ' ready' : '') + (step.phase === 'prefix' ? ' hl' : '') + '" style="--wk-c:' + workerColor(sl.worker) + '">' +
                      '<span>lengths[' + sl.k + ']=' + (p1Active ? sl.byteLen : '?') + '</span>' +
                      '<span>→ ' + ctx.esc(t.offLbl) + '=' + (pfxActive ? sl.offset + ' (0x' + sl.offset.toString(16).toUpperCase().padStart(2, '0') + ')' : '?') + '</span>' +
                      '</div>'
                  )
                  .join('')
              : '<span class="w-mono" style="font-size:11.5px;color:var(--fg-subtle)">…</span>') +
            '    </div>' +
            '  </div>' +
            '  <div class="w-pa-tp-col' + (step.phase === 'scatter' ? ' active' : '') + '">' +
            '    <div class="w-pa-tp-head"><span>' + ctx.esc(t.pass2Title) + '</span>' +
            (curIsStreaming ? '<span class="badge warn">' + ctx.esc(t.ntLbl) + '</span>' : curIsAffinity ? '<span class="badge ok">' + ctx.esc(t.hitLbl) + '</span>' : '') +
            '</div>' +
            '    <div class="w-pa-slab-list">' +
            (slices.length
              ? slices
                  .map(
                    (sl) =>
                      '<div class="w-pa-slab' + (p2Active ? ' ready' : '') + (step.phase === 'scatter' ? ' hl' : '') + '" style="--wk-c:' + workerColor(sl.pass2Worker != null ? sl.pass2Worker : sl.worker) + '">' +
                      '<span>W' + (sl.pass2Worker != null ? sl.pass2Worker : sl.worker) + ' → ' + ctx.esc(t.dstLbl) + '[' + (pfxActive ? sl.offset + '..' + (sl.offset + sl.byteLen) : '?') + ')</span>' +
                      '<span>' + (p2Active ? '✓' : '…') + '</span>' +
                      '</div>'
                  )
                  .join('')
              : '<span class="w-mono" style="font-size:11.5px;color:var(--fg-subtle)">…</span>') +
            '    </div>' +
            '  </div>' +
            '</div>';
        }

        gridCtrl.clear(0);
        const newKeys = new Set(step.newlyWrittenKeys || []);
        const hlIdx = new Set();
        for (const ws of step.writtenSlices || []) {
          const wCol = workerColor(ws.pass2Worker != null ? ws.pass2Worker : ws.worker);
          for (let j = 0; j < ws.bytes.length; j++) {
            const pos = ws.offset + j;
            if (pos < gridCells) {
              gridCtrl.setByte(pos, ws.bytes[j], wCol);
              if (newKeys.has(ws.k)) hlIdx.add(pos);
            }
          }
        }
        for (let ci = 0; ci < gridCtrl.cells.length; ci++) {
          gridCtrl.cells[ci].classList.toggle('hl', hlIdx.has(ci));
        }
        const shownEnd = Math.min(sim.totalBytes, gridCells);
        byteInfo.textContent =
          sim.totalBytes > 0
            ? fmtStr(t.bytesShown, {
                end: '0x' + Math.max(0, shownEnd - 1).toString(16).toUpperCase().padStart(2, '0'),
                total: sim.totalBytes
              })
            : '0 B';

        lanesCtrl.clear();
        const laneData = step.lanes || [];
        for (let w = 0; w < sim.topo.P; w++) {
          for (const ev of laneData[w] || []) {
            if (ev.stepIndex <= idx) {
              lanesCtrl.addEvent('w' + w, ev.text, ev.cls, ev.stepIndex === idx);
            }
          }
        }
      }

      const offTl = tl.on(renderStep);

      function rebuildSimulation() {
        tl.pause();
        pinnedWorker = null;
        sim = simulate(poolSize, hint, grain, parseItems(itemText), t);
        codeCtrl = codeCtrl.update(sim.codeSpec.code, 'cpp');
        lanesCtrl = anim.lanes(
          lanesWrapEl,
          sim.topo.workers.map((w) => ({ id: 'w' + w.id, label: 'W' + w.id + ' (N' + w.node + '·L3#' + w.ccx + ')' }))
        );
        gridCells = Math.min(96, Math.max(16, Math.ceil(Math.max(1, sim.totalBytes) / 16) * 16));
        gridCtrl = anim.byteGrid(byteWrapEl, { cells: gridCells, cols: 16, baseOffset: 0 });
        poolBadge.textContent = 'P=' + poolSize;
        tl.setSteps(sim.steps, false);
      }

      function setPool(val) {
        poolSize = clampInt(val, 1, 16, poolSize);
        poolRange.value = String(poolSize);
        poolNum.value = String(poolSize);
        rebuildSimulation();
      }

      poolRange.addEventListener('input', () => setPool(poolRange.value));
      poolNum.addEventListener('input', () => {
        const n = parseInt(poolNum.value, 10);
        if (Number.isFinite(n) && n >= 1 && n <= 16) setPool(n);
      });
      poolNum.addEventListener('change', () => setPool(poolNum.value));
      hintSel.addEventListener('change', () => {
        hint = hintSel.value;
        rebuildSimulation();
      });
      grainNum.addEventListener('input', () => {
        const n = parseInt(grainNum.value, 10);
        if (Number.isFinite(n) && n >= 1 && n <= 64) {
          grain = n;
          rebuildSimulation();
        }
      });
      grainNum.addEventListener('change', () => {
        grain = clampInt(grainNum.value, 1, 64, grain);
        grainNum.value = String(grain);
        rebuildSimulation();
      });
      itemsInp.addEventListener('input', () => {
        itemText = itemsInp.value;
        rebuildSimulation();
      });
      btnMix.addEventListener('click', () => {
        itemText = DEFAULT_ITEMS.join(', ');
        itemsInp.value = itemText;
        rebuildSimulation();
      });
      btnSkew.addEventListener('click', () => {
        itemText = SKEWED_ITEMS.join(', ');
        itemsInp.value = itemText;
        rebuildSimulation();
      });

      const onResize = () => {
        if (lastRenderedStep) drawStealArc(lastRenderedStep.stealArc, false);
      };
      let ro = null;
      if (typeof ResizeObserver !== 'undefined') {
        ro = new ResizeObserver(onResize);
        ro.observe(topoWrap);
      } else if (typeof window !== 'undefined' && window.addEventListener) {
        window.addEventListener('resize', onResize);
      }

      renderStep(sim.steps[0], 0);

      return {
        destroy() {
          if (cancelTween) cancelTween();
          if (ro) ro.disconnect();
          else if (typeof window !== 'undefined' && window.removeEventListener) window.removeEventListener('resize', onResize);
          offTl();
          ctrl.destroy();
          tl.destroy();
        }
      };
    }
  });
})();
