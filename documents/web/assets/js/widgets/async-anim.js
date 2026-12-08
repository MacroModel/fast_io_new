/* =========================================================================
   async-anim widget: interactive simulation of fast_io asynchronous I/O,
   observation-point partial orders (P, <), SPSC rings vs worker_pool,
   syscall amortization ceil(N / Q), fault injection, and cancellation.
   ========================================================================= */
(function () {
  'use strict';

  const root = typeof window !== 'undefined' ? window : globalThis;
  const FIO = (root.FIO = root.FIO || {});
  FIO.widgets = FIO.widgets || {};
  if (typeof FIO.widget !== 'function') {
    FIO.widget = function (name, def) { FIO.widgets[name] = def; };
  }

  let instanceSeq = 0;

  /* --------------------------------------------------------- 5-language UI */
  const I18N = {
    'zh-CN': {
      scenarioLbl: '场景',
      backendLbl: '执行后端',
      scenA: 'a. 定位 pprint',
      scenB: 'b. 排序后写入',
      scenC: 'c. wait_all 并行读',
      scenD: 'd. 转码传输 transmit',
      beUring: 'io_uring',
      beUringSub: 'Linux 环',
      beIoring: 'IoRing / IOCP',
      beIoringSub: 'Windows',
      beKqueue: 'kqueue',
      beKqueueSub: 'BSD/macOS',
      beWorker: 'worker_pool',
      beWorkerSub: '用户态线程池',
      leftLbl: 'leftStr',
      rightLbl: 'rightStr',
      offsetLbl: 'offset',
      qLbl: '队列深度 Q',
      nLbl: '批次数量 N',
      failPointLbl: '故障点',
      injectFailBtn: '在 {p} 注入故障',
      failActiveBtn: '故障已注入: {p}',
      cancelP2Btn: '在 p2 前取消',
      resetFaultBtn: '清除故障',
      dagTitle: '观察点有向无环图 (P, <)',
      soundPass: '因果健全 ✓',
      soundFail: '因果违例 ✗',
      formulaText: '∀ p < q: started(q) ⇒ started(p) ∨ skipped(p)（单调不可逆状态）',
      codeTitle: '实时 C++ 代码联动',
      lanesTitle: '5 泳道执行时序',
      laneCaller: '调用者 / 协程帧',
      laneOp: '操作帧与观察点',
      laneSq: '提交队列 (SPSC Head/Tail)',
      laneKernel: '内核环 / 工作线程',
      laneCq: '完成队列与恢复',
      ringTitle: '环形队列深度与系统调用分摊',
      workerTitle: '用户态线程池队列与系统调用对比',
      amortFormula: '环形分批: ⌈{N} / {Q}⌉ = {R} 次 vs 阻塞 {N} 次（节省 {S}%）',
      amortWorker: '用户态回退: {N} 次阻塞系统调用（无内核批环分摊，对比环形 ⌈{N}/{Q}⌉={R}）',
      barBatched: '批量提交/收割',
      barBlocking: '阻塞基线',
      sqLabel: 'SQ 提交环',
      cqLabel: 'CQ 完成环',
      wqLabel: 'work_stealing_pool + workers.h',
      pendingLabel: '等待队列 pending',
      inFlightLabel: '在途 in_flight',
      bytesTitle: '文件字节网格 (Byte Grid)',
      bytesClean: '文件洁净 · 已提交 0 字节',
      bytesCommitted: '已提交 {n} 字节 @ 0x{off}',
      bytesSourceRead: '已就绪源数据 · 读取区间高亮',
      bytesReadDone: '读取完成 · a="{a}" b="{b}"',
      bytesPrefixFail: '前缀已写入 · finish 阶段失败',
      bufALbl: '缓冲区 a',
      bufBLbl: '缓冲区 b',
      tcSrcLbl: '源文件 (CRLF)',
      tcMidLbl: 'crlf_to_lf (LF)',
      tcOutLbl: 'lf_to_crlf (CRLF)',
      st_unreached: 'unreached',
      st_started: 'started',
      st_skipped: 'skipped',
      st_failed: 'failed',
      emptySlot: '空',
      clickFailTip: '点击将 {p} 设为故障注入点',
      stepPrefix: '步骤'
    },
    'zh-TW': {
      scenarioLbl: '場景',
      backendLbl: '執行後端',
      scenA: 'a. 定位 pprint',
      scenB: 'b. 排序後寫入',
      scenC: 'c. wait_all 並行讀',
      scenD: 'd. 轉碼傳輸 transmit',
      beUring: 'io_uring',
      beUringSub: 'Linux 環',
      beIoring: 'IoRing / IOCP',
      beIoringSub: 'Windows',
      beKqueue: 'kqueue',
      beKqueueSub: 'BSD/macOS',
      beWorker: 'worker_pool',
      beWorkerSub: '使用者態執行緒池',
      leftLbl: 'leftStr',
      rightLbl: 'rightStr',
      offsetLbl: 'offset',
      qLbl: '佇列深度 Q',
      nLbl: '批次數量 N',
      failPointLbl: '故障點',
      injectFailBtn: '在 {p} 注入故障',
      failActiveBtn: '故障已注入: {p}',
      cancelP2Btn: '在 p2 前取消',
      resetFaultBtn: '清除故障',
      dagTitle: '觀察點有向無環圖 (P, <)',
      soundPass: '因果健全 ✓',
      soundFail: '因果違例 ✗',
      formulaText: '∀ p < q: started(q) ⇒ started(p) ∨ skipped(p)（單調不可逆狀態）',
      codeTitle: '即時 C++ 程式碼連動',
      lanesTitle: '5 泳道執行時序',
      laneCaller: '呼叫者 / 協程幀',
      laneOp: '操作幀與觀察點',
      laneSq: '提交佇列 (SPSC Head/Tail)',
      laneKernel: '核心環 / 工作執行緒',
      laneCq: '完成佇列與恢復',
      ringTitle: '環形佇列深度與系統呼叫分攤',
      workerTitle: '使用者態執行緒池佇列與系統呼叫對比',
      amortFormula: '環形分批: ⌈{N} / {Q}⌉ = {R} 次 vs 阻塞 {N} 次（節省 {S}%）',
      amortWorker: '使用者態回退: {N} 次阻塞系統呼叫（無核心批環分攤，對比環形 ⌈{N}/{Q}⌉={R}）',
      barBatched: '批次提交/收割',
      barBlocking: '阻塞基準',
      sqLabel: 'SQ 提交環',
      cqLabel: 'CQ 完成環',
      wqLabel: 'work_stealing_pool + workers.h',
      pendingLabel: '等待佇列 pending',
      inFlightLabel: '在途 in_flight',
      bytesTitle: '檔案位元組網格 (Byte Grid)',
      bytesClean: '檔案潔淨 · 已提交 0 位元組',
      bytesCommitted: '已提交 {n} 位元組 @ 0x{off}',
      bytesSourceRead: '已就緒來源資料 · 讀取區間高亮度',
      bytesReadDone: '讀取完成 · a="{a}" b="{b}"',
      bytesPrefixFail: '前綴已寫入 · finish 階段失敗',
      bufALbl: '緩衝區 a',
      bufBLbl: '緩衝區 b',
      tcSrcLbl: '來源檔 (CRLF)',
      tcMidLbl: 'crlf_to_lf (LF)',
      tcOutLbl: 'lf_to_crlf (CRLF)',
      st_unreached: 'unreached',
      st_started: 'started',
      st_skipped: 'skipped',
      st_failed: 'failed',
      emptySlot: '空',
      clickFailTip: '點擊將 {p} 設為故障注入點',
      stepPrefix: '步驟'
    },
    en: {
      scenarioLbl: 'Scenario',
      backendLbl: 'Backend',
      scenA: 'a. pprint(offset)',
      scenB: 'b. sort_and_write',
      scenC: 'c. wait_all pread',
      scenD: 'd. transmit CRLF↔LF',
      beUring: 'io_uring',
      beUringSub: 'Linux ring',
      beIoring: 'IoRing / IOCP',
      beIoringSub: 'Windows',
      beKqueue: 'kqueue',
      beKqueueSub: 'BSD/macOS',
      beWorker: 'worker_pool',
      beWorkerSub: 'User-space pool',
      leftLbl: 'leftStr',
      rightLbl: 'rightStr',
      offsetLbl: 'offset',
      qLbl: 'Queue Depth Q',
      nLbl: 'Batch Count N',
      failPointLbl: 'Fail point',
      injectFailBtn: 'Inject Failure at {p}',
      failActiveBtn: 'Failure at {p} (On)',
      cancelP2Btn: 'Cancel before p2',
      resetFaultBtn: 'Clear Faults',
      dagTitle: 'Observation-Point DAG (P, <)',
      soundPass: 'Causal Sound ✓',
      soundFail: 'Violation ✗',
      formulaText: '∀ p < q: started(q) ⇒ started(p) ∨ skipped(p) (monotone history)',
      codeTitle: 'Live C++ Code',
      lanesTitle: '5-Swim-Lane Execution Trace',
      laneCaller: 'Caller / Coroutine Frame',
      laneOp: 'Operation Frame & Points',
      laneSq: 'Submission Queue (SPSC H/T)',
      laneKernel: 'Kernel Ring / Worker Thread',
      laneCq: 'Completion Queue & Resume',
      ringTitle: 'Ring Queue Depth & Syscall Amortization',
      workerTitle: 'Worker Pool Queue & Syscall Comparison',
      amortFormula: 'Batched: ceil({N}/{Q}) = {R} syscalls vs {N} blocking ({S}% saved)',
      amortWorker: 'Fallback: {N} blocking syscalls (vs ring ceil({N}/{Q}) = {R} batched)',
      barBatched: 'Ring Batched',
      barBlocking: 'Blocking N',
      sqLabel: 'SQ Ring',
      cqLabel: 'CQ Ring',
      wqLabel: 'work_stealing_pool + workers.h',
      pendingLabel: 'pending overflow',
      inFlightLabel: 'in_flight',
      bytesTitle: 'File Bytes Grid',
      bytesClean: 'Clean · 0 bytes committed',
      bytesCommitted: 'Committed {n}B @ 0x{off}',
      bytesSourceRead: 'Source ready · active read slice',
      bytesReadDone: 'Reads complete · a="{a}" b="{b}"',
      bytesPrefixFail: 'Prefix written · finish failed',
      bufALbl: 'Buffer a',
      bufBLbl: 'Buffer b',
      tcSrcLbl: 'Source (CRLF)',
      tcMidLbl: 'crlf_to_lf (LF)',
      tcOutLbl: 'lf_to_crlf (CRLF)',
      st_unreached: 'unreached',
      st_started: 'started',
      st_skipped: 'skipped',
      st_failed: 'failed',
      emptySlot: 'idle',
      clickFailTip: 'Click to target {p} for failure injection',
      stepPrefix: 'Step'
    },
    ja: {
      scenarioLbl: 'シナリオ',
      backendLbl: 'バックエンド',
      scenA: 'a. 配置 pprint',
      scenB: 'b. ソート後書込',
      scenC: 'c. wait_all 並列読込',
      scenD: 'd. transmit 改行変換',
      beUring: 'io_uring',
      beUringSub: 'Linux リング',
      beIoring: 'IoRing / IOCP',
      beIoringSub: 'Windows',
      beKqueue: 'kqueue',
      beKqueueSub: 'BSD/macOS',
      beWorker: 'worker_pool',
      beWorkerSub: 'ユーザー空間プール',
      leftLbl: 'leftStr',
      rightLbl: 'rightStr',
      offsetLbl: 'offset',
      qLbl: 'キュー深度 Q',
      nLbl: 'バッチ数 N',
      failPointLbl: '障害点',
      injectFailBtn: '{p} で障害注入',
      failActiveBtn: '障害注入中: {p}',
      cancelP2Btn: 'p2 前でキャンセル',
      resetFaultBtn: '障害解除',
      dagTitle: '観測点 DAG (P, <)',
      soundPass: '因果健全 ✓',
      soundFail: '因果違反 ✗',
      formulaText: '∀ p < q: started(q) ⇒ started(p) ∨ skipped(p)（単調状態遷移）',
      codeTitle: 'ライブ C++ コード',
      lanesTitle: '5 スイムレーン実行トレース',
      laneCaller: '呼出元 / コルーチンフレーム',
      laneOp: '操作フレームと観測点',
      laneSq: '送信キュー (SPSC H/T)',
      laneKernel: 'カーネルリング / ワーカー',
      laneCq: '完了キューと再開',
      ringTitle: 'リングキュー深度とシステムコール償却',
      workerTitle: 'ワーカースレッドキューとシステムコール比較',
      amortFormula: 'バッチ: ⌈{N}/{Q}⌉ = {R} 回 vs ブロッキング {N} 回（{S}% 削減）',
      amortWorker: 'フォールバック: {N} 回ブロッキング（リング ⌈{N}/{Q}⌉={R} と比較）',
      barBatched: 'リング一括',
      barBlocking: 'ブロッキング N',
      sqLabel: 'SQ リング',
      cqLabel: 'CQ リング',
      wqLabel: 'work_stealing_pool + workers.h',
      pendingLabel: '待機キュー pending',
      inFlightLabel: '処理中 in_flight',
      bytesTitle: 'ファイルバイトグリッド',
      bytesClean: 'クリーン · 0 バイト書込',
      bytesCommitted: '書込確定 {n}B @ 0x{off}',
      bytesSourceRead: 'ソース準備済 · 読込範囲ハイライト',
      bytesReadDone: '読込完了 · a="{a}" b="{b}"',
      bytesPrefixFail: 'プレフィックス書込後 finish 失敗',
      bufALbl: 'バッファ a',
      bufBLbl: 'バッファ b',
      tcSrcLbl: '入力 (CRLF)',
      tcMidLbl: 'crlf_to_lf (LF)',
      tcOutLbl: 'lf_to_crlf (CRLF)',
      st_unreached: 'unreached',
      st_started: 'started',
      st_skipped: 'skipped',
      st_failed: 'failed',
      emptySlot: '空',
      clickFailTip: 'クリックして {p} を障害注入対象に設定',
      stepPrefix: 'ステップ'
    },
    de: {
      scenarioLbl: 'Szenario',
      backendLbl: 'Backend',
      scenA: 'a. pprint(offset)',
      scenB: 'b. sort_and_write',
      scenC: 'c. wait_all pread',
      scenD: 'd. transmit CRLF↔LF',
      beUring: 'io_uring',
      beUringSub: 'Linux-Ring',
      beIoring: 'IoRing / IOCP',
      beIoringSub: 'Windows',
      beKqueue: 'kqueue',
      beKqueueSub: 'BSD/macOS',
      beWorker: 'worker_pool',
      beWorkerSub: 'Userspace-Pool',
      leftLbl: 'leftStr',
      rightLbl: 'rightStr',
      offsetLbl: 'offset',
      qLbl: 'Queue-Tiefe Q',
      nLbl: 'Batch-Anzahl N',
      failPointLbl: 'Fehlerpunkt',
      injectFailBtn: 'Fehler bei {p} injizieren',
      failActiveBtn: 'Fehler aktiv bei {p}',
      cancelP2Btn: 'Vor p2 abbrechen',
      resetFaultBtn: 'Fehler zurücksetzen',
      dagTitle: 'Beobachtungspunkt-DAG (P, <)',
      soundPass: 'Kausal korrekt ✓',
      soundFail: 'Verletzung ✗',
      formulaText: '∀ p < q: started(q) ⇒ started(p) ∨ skipped(p) (monotone Historie)',
      codeTitle: 'Live-C++-Code',
      lanesTitle: '5-Swimlane-Ausführungsprotokoll',
      laneCaller: 'Aufrufer / Coroutine-Frame',
      laneOp: 'Operations-Frame & Punkte',
      laneSq: 'Submission-Queue (SPSC H/T)',
      laneKernel: 'Kernel-Ring / Worker-Thread',
      laneCq: 'Completion-Queue & Fortsetzung',
      ringTitle: 'Ring-Queue-Tiefe & Syscall-Amortisierung',
      workerTitle: 'Worker-Pool-Queue & Syscall-Vergleich',
      amortFormula: 'Gebündelt: ceil({N}/{Q}) = {R} Syscalls vs {N} blockierend ({S}% gespart)',
      amortWorker: 'Fallback: {N} blockierende Syscalls (vs Ring ceil({N}/{Q}) = {R})',
      barBatched: 'Ring-Batch',
      barBlocking: 'Blockierend N',
      sqLabel: 'SQ-Ring',
      cqLabel: 'CQ-Ring',
      wqLabel: 'work_stealing_pool + workers.h',
      pendingLabel: 'Warteschlange pending',
      inFlightLabel: 'aktiv in_flight',
      bytesTitle: 'Datei-Byte-Raster',
      bytesClean: 'Sauber · 0 Bytes geschrieben',
      bytesCommitted: '{n}B geschrieben @ 0x{off}',
      bytesSourceRead: 'Quelle bereit · aktiver Lesebereich',
      bytesReadDone: 'Lesen fertig · a="{a}" b="{b}"',
      bytesPrefixFail: 'Präfix geschrieben · finish fehlgeschlagen',
      bufALbl: 'Puffer a',
      bufBLbl: 'Puffer b',
      tcSrcLbl: 'Quelle (CRLF)',
      tcMidLbl: 'crlf_to_lf (LF)',
      tcOutLbl: 'lf_to_crlf (CRLF)',
      st_unreached: 'unreached',
      st_started: 'started',
      st_skipped: 'skipped',
      st_failed: 'failed',
      emptySlot: 'leer',
      clickFailTip: 'Klicken, um {p} als Fehlerpunkt zu wählen',
      stepPrefix: 'Schritt'
    }
  };

  /* Localized step & point templates for all 5 languages */
  const TEXTS = {
    'zh-CN': {
      pt_stage_left: '格式化 leftStr',
      pt_stage_right: '格式化 rightStr',
      pt_submit_write: '提交写入传输',
      pt_complete_join: '收割完成与返回',
      pt_invoke_dispatch: 'ax::invoke 派发',
      pt_parallel_sort: 'parallel_sort',
      pt_issuer_pprint: '切回 issuer 写入',
      pt_write_complete: '写入完成 co_return',
      pt_wait_init: 'wait_all 初始化',
      pt_pread_a: '并发读取 a',
      pt_pread_b: '并发读取 b',
      pt_wait_join: '批量等待汇合',
      pt_in_read: '读取源文件',
      pt_crlf_to_lf: 'crlf_to_lf 解码',
      pt_lf_to_crlf: 'lf_to_crlf 编码',
      pt_out_write: '写入目标文件',
      pt_checked_finish: '检查刷出 finish',
      be_uring_op: 'io_uring_enter(COOP_TASKRUN|SINGLE_ISSUER)',
      be_ioring_op: 'NtSubmitIoRing / NtRemoveIoCompletionEx',
      be_kqueue_op: 'kevent(EV_ADD|EV_ENABLE|EV_ONESHOT)',
      be_worker_op: 'work_stealing_pool::execute + eventfd2',
      initTitle: '初始空闲态',
      initDetail: '操作尚未开始，所有观察点处于 unreached，SPSC 队列 head=tail=0。',
      initDetailRead: '源文件在偏移 0x{off} 已包含 "{txt}"，读取目标缓冲区尚未填充。',
      a_p0_t: '在协程帧中打包 leftStr',
      a_p0_d: '调用方将 leftStr="{s}" 捕获至私有 print_record，p0 发布 started（与 p1 无前后偏序）。',
      a_p1_t: '在协程帧中打包 rightStr',
      a_p1_d: 'rightStr="{s}" 追加格式化到 print_record，p1 发布 started，准备进入文件传输。',
      a_skip_t: '空记录跳过传输 (unused_point)',
      a_skip_d: 'record.begin() == record.end()，触发 unused_point(output_point<0>)，p2 单调记为 skipped，零系统调用。',
      a_stage_t: '入队 {k}/{N} 个定位写入请求',
      a_stage_d: 'output_point<0> (p2) 启动；sq_tail 前进至 {sqTail}，超出深度 Q={Q} 的 {pend} 个请求进入 pending 队列。',
      b_p0_t: 'ax::invoke 挂起协程并入池',
      b_p0_d: 'ax::task<void> 挂起，blocking_awaiter 通过 workers::push 将排序任务提交给 work_stealing_pool。',
      b_p1_t: '工作线程并行排序并算出 largest',
      b_p1_d: 'work_stealing_pool 并行执行 par::parallel_sort，返回最大值 largest={val}，通过 eventfd 唤醒 issuer 线程。',
      b_p2_t: '在 issuer 线程恢复并提交 io::pprint',
      b_p2_d: '协程回到原 issuerTid 恢复执行（严格维持 SINGLE_ISSUER），格式化 largest 并向提交队列填入 {k}/{N} 项。',
      c_p0_t: 'wait_all 建立批量调度域',
      c_p0_d: '在栈上构造 scheduler(root_count=2)，准备无锁并行派发两个定位读取请求。',
      c_p1_t: '准备并发切片 A: pread_all(offset, a)',
      c_p1_d: '首个异步读取切片 [{off}..{endA}) 标记为 {st}，与切片 B 无数据依赖边。',
      c_p2_t: '准备并发切片 B: pread_all(offset+lenA, b)',
      c_p2_d: '第二个读取切片 [{endA}..{endB}) 标记为 {st}；共 {N} 项请求按 Q={Q} 分批装入队列。',
      d_p0_t: '从物理源文件读取 CRLF 原始字节',
      d_p0_d: '输入传输层 input_point<1> 读取 {n} 字节原始数据，保持协程帧内缓冲区所有权。',
      d_p1_t: '输入转码器执行 crlf_to_lf',
      d_p1_d: 'input_point<0> 将 \\r\\n 规约成 \\n（"{mid}"），释放给后续数据流边。',
      d_p2_t: '输出转码器执行 lf_to_crlf',
      d_p2_d: 'output_point<0> 将 \\n 展开为 \\r\\n（"{out}"）写入输出窗口。',
      d_p3_t: '提交目标文件写入请求',
      d_p3_d: 'output_point<1> 向 {be} 提交 {k}/{N} 个写入项（sq_tail={sqTail}，pending={pend}）。',
      d_skip_t: '空输入到达 EOF · 跳过转码写入',
      d_skip_d: '首次读取返回 0 字节，crlf_to_lf / lf_to_crlf / out_write 均记为 skipped。',
      kernel_b1_t: '批次 1 提交执行（{be}）',
      kernel_b1_d: '提交 {b1} 项至内核/工作线程（累计系统调用 {sc}）；若为批环则单次系统调用发出整批。',
      reap_refill_t: '收割批次 1 并从 pending 补填 SQ',
      reap_refill_d: 'reap() 回收 {b1} 个完成项并立即从 pending 弹出后续 {b2} 项复用 SQ 槽位（in_flight={inf}）。',
      kernel_rem_t: '完成剩余 {remB} 个批次提交',
      kernel_rem_d: '全部 {N} 项均已进入执行，累计系统调用 {sc}（对比阻塞 {N} 次）。',
      complete_t: '收割完成 · 提交字节与返回值',
      complete_d: 'cq_head 追平 cq_tail={cqTail}，操作结束并唤醒调用者；共产生 {sc} 次系统调用。',
      cancel_t: '在 {p} 前触发取消 (Cancellation)',
      cancel_d: '操作在到达 p2 前被取消：未提交槽位已撤回，p2 及后继点保持 unreached，文件保持洁净（0 字节提交）。',
      fail_t: '在 {p} 注入故障 · 异常传播',
      fail_d: '观察点 {p} 转为 failed，所有依赖 {p} 的后续点保持 unreached；{cleanNote}'
    },
    'zh-TW': {
      pt_stage_left: '格式化 leftStr',
      pt_stage_right: '格式化 rightStr',
      pt_submit_write: '提交寫入傳輸',
      pt_complete_join: '收割完成與返回',
      pt_invoke_dispatch: 'ax::invoke 派發',
      pt_parallel_sort: 'parallel_sort',
      pt_issuer_pprint: '切回 issuer 寫入',
      pt_write_complete: '寫入完成 co_return',
      pt_wait_init: 'wait_all 初始化',
      pt_pread_a: '並行讀取 a',
      pt_pread_b: '並行讀取 b',
      pt_wait_join: '批次等待匯合',
      pt_in_read: '讀取來源檔',
      pt_crlf_to_lf: 'crlf_to_lf 解碼',
      pt_lf_to_crlf: 'lf_to_crlf 編碼',
      pt_out_write: '寫入目標檔',
      pt_checked_finish: '檢查刷出 finish',
      be_uring_op: 'io_uring_enter(COOP_TASKRUN|SINGLE_ISSUER)',
      be_ioring_op: 'NtSubmitIoRing / NtRemoveIoCompletionEx',
      be_kqueue_op: 'kevent(EV_ADD|EV_ENABLE|EV_ONESHOT)',
      be_worker_op: 'work_stealing_pool::execute + eventfd2',
      initTitle: '初始閒置態',
      initDetail: '操作尚未開始，所有觀察點處於 unreached，SPSC 佇列 head=tail=0。',
      initDetailRead: '來源檔於偏移 0x{off} 已包含 "{txt}"，讀取目標緩衝區尚未填充。',
      a_p0_t: '在協程幀中打包 leftStr',
      a_p0_d: '呼叫方將 leftStr="{s}" 擷取至私有 print_record，p0 發佈 started（與 p1 無前後偏序）。',
      a_p1_t: '在協程幀中打包 rightStr',
      a_p1_d: 'rightStr="{s}" 追加格式化到 print_record，p1 發佈 started，準備進入檔案傳輸。',
      a_skip_t: '空記錄跳過傳輸 (unused_point)',
      a_skip_d: 'record.begin() == record.end()，觸發 unused_point(output_point<0>)，p2 單調記為 skipped，零系統呼叫。',
      a_stage_t: '入佇列 {k}/{N} 個定位寫入請求',
      a_stage_d: 'output_point<0> (p2) 啟動；sq_tail 前進至 {sqTail}，超出深度 Q={Q} 的 {pend} 個請求進入 pending 佇列。',
      b_p0_t: 'ax::invoke 掛起協程並入池',
      b_p0_d: 'ax::task<void> 掛起，blocking_awaiter 透過 workers::push 將排序任務提交給 work_stealing_pool。',
      b_p1_t: '工作執行緒平行排序並算出 largest',
      b_p1_d: 'work_stealing_pool 平行執行 par::parallel_sort，返回最大值 largest={val}，透過 eventfd 喚醒 issuer 執行緒。',
      b_p2_t: '在 issuer 執行緒恢復並提交 io::pprint',
      b_p2_d: '協程回到原 issuerTid 恢復執行（嚴格維持 SINGLE_ISSUER），格式化 largest 並向提交佇列填入 {k}/{N} 項。',
      c_p0_t: 'wait_all 建立批次排程域',
      c_p0_d: '在堆疊上建構 scheduler(root_count=2)，準備無鎖並行派發兩個定位讀取請求。',
      c_p1_t: '準備並行切片 A: pread_all(offset, a)',
      c_p1_d: '首個非同步讀取切片 [{off}..{endA}) 標記為 {st}，與切片 B 無資料相依邊。',
      c_p2_t: '準備並行切片 B: pread_all(offset+lenA, b)',
      c_p2_d: '第二個讀取切片 [{endA}..{endB}) 標記為 {st}；共 {N} 項請求依 Q={Q} 分批裝入佇列。',
      d_p0_t: '從實體來源檔讀取 CRLF 原始位元組',
      d_p0_d: '輸入傳輸層 input_point<1> 讀取 {n} 位元組原始資料，保留協程幀內緩衝區所有權。',
      d_p1_t: '輸入轉碼器執行 crlf_to_lf',
      d_p1_d: 'input_point<0> 將 \\r\\n 規約成 \\n（"{mid}"），釋放給後續資料流邊。',
      d_p2_t: '輸出轉碼器執行 lf_to_crlf',
      d_p2_d: 'output_point<0> 將 \\n 展開為 \\r\\n（"{out}"）寫入輸出視窗。',
      d_p3_t: '提交目標檔寫入請求',
      d_p3_d: 'output_point<1> 向 {be} 提交 {k}/{N} 個寫入項（sq_tail={sqTail}，pending={pend}）。',
      d_skip_t: '空輸入到達 EOF · 跳過轉碼寫入',
      d_skip_d: '首次讀取返回 0 位元組，crlf_to_lf / lf_to_crlf / out_write 皆記為 skipped。',
      kernel_b1_t: '批次 1 提交執行（{be}）',
      kernel_b1_d: '提交 {b1} 項至核心/工作執行緒（累計系統呼叫 {sc}）；若為批環則單次系統呼叫發出整批。',
      reap_refill_t: '收割批次 1 並從 pending 補填 SQ',
      reap_refill_d: 'reap() 回收 {b1} 個完成項並立即從 pending 彈出後續 {b2} 項複用 SQ 槽位（in_flight={inf}）。',
      kernel_rem_t: '完成剩餘 {remB} 個批次提交',
      kernel_rem_d: '全部 {N} 項均已進入執行，累計系統呼叫 {sc}（對比阻塞 {N} 次）。',
      complete_t: '收割完成 · 提交位元組與返回值',
      complete_d: 'cq_head 追平 cq_tail={cqTail}，操作結束並喚醒呼叫者；共產生 {sc} 次系統呼叫。',
      cancel_t: '在 {p} 前觸發取消 (Cancellation)',
      cancel_d: '操作在到達 p2 前被取消：未提交槽位已撤回，p2 及後繼點保持 unreached，檔案保持潔淨（0 位元組提交）。',
      fail_t: '在 {p} 注入故障 · 例外傳播',
      fail_d: '觀察點 {p} 轉為 failed，所有相依 {p} 的後續點保持 unreached；{cleanNote}'
    },
    en: {
      pt_stage_left: 'format leftStr',
      pt_stage_right: 'format rightStr',
      pt_submit_write: 'submit write',
      pt_complete_join: 'reap & join',
      pt_invoke_dispatch: 'ax::invoke',
      pt_parallel_sort: 'parallel_sort',
      pt_issuer_pprint: 'issuer pprint',
      pt_write_complete: 'write co_return',
      pt_wait_init: 'wait_all init',
      pt_pread_a: 'pread slice A',
      pt_pread_b: 'pread slice B',
      pt_wait_join: 'batch join',
      pt_in_read: 'source read',
      pt_crlf_to_lf: 'crlf_to_lf',
      pt_lf_to_crlf: 'lf_to_crlf',
      pt_out_write: 'sink write',
      pt_checked_finish: 'checked finish',
      be_uring_op: 'io_uring_enter(COOP_TASKRUN|SINGLE_ISSUER)',
      be_ioring_op: 'NtSubmitIoRing / NtRemoveIoCompletionEx',
      be_kqueue_op: 'kevent(EV_ADD|EV_ENABLE|EV_ONESHOT)',
      be_worker_op: 'work_stealing_pool::execute + eventfd2',
      initTitle: 'Initial Idle State',
      initDetail: 'Operation created but not started; all observation points are unreached and SPSC head=tail=0.',
      initDetailRead: 'Source file holds "{txt}" at 0x{off}; destination read buffers a & b are unpopulated.',
      a_p0_t: 'Stage leftStr in print_record',
      a_p0_d: 'Caller snapshots leftStr="{s}" into private staging; p0 publishes started (concurrent with p1).',
      a_p1_t: 'Stage rightStr in print_record',
      a_p1_d: 'rightStr="{s}" is appended to print_record; p1 publishes started before transport entry.',
      a_skip_t: 'Empty Record Skips Transport (unused_point)',
      a_skip_d: 'record.begin() == record.end(), so unused_point(output_point<0>) marks p2 as skipped with 0 syscalls.',
      a_stage_t: 'Stage {k}/{N} Positioned Writes in Queue',
      a_stage_d: 'output_point<0> (p2) starts; sq_tail advances to {sqTail}, with {pend} excess ops queued in pending.',
      b_p0_t: 'ax::invoke Parks Coroutine & Dispatches',
      b_p0_d: 'ax::task<void> suspends; blocking_awaiter pushes work_request onto work_stealing_pool via workers::push.',
      b_p1_t: 'Worker Pool Runs par::parallel_sort',
      b_p1_d: 'Workers sort array shards in parallel, produce largest={val}, and signal eventfd to wake the issuer.',
      b_p2_t: 'Resume on Issuer & Submit io::pprint',
      b_p2_d: 'Coroutine resumes on original issuerTid (preserving SINGLE_ISSUER), formats largest, and stages {k}/{N} SQEs.',
      c_p0_t: 'wait_all Installs Batch Scheduler',
      c_p0_d: 'Stack-local scheduler(root_count=2) prepares lock-free concurrent submission of both pread_all calls.',
      c_p1_t: 'Prepare Concurrent Read A: pread_all(offset, a)',
      c_p1_d: 'First slice [{off}..{endA}) marked {st}; independent of slice B in partial order (P, <).',
      c_p2_t: 'Prepare Concurrent Read B: pread_all(offset+lenA, b)',
      c_p2_d: 'Second slice [{endA}..{endB}) marked {st}; {N} total ops staged up to queue depth Q={Q}.',
      d_p0_t: 'Read Raw CRLF Chunk from Source',
      d_p0_d: 'Input transport input_point<1> reads {n} source bytes while coroutine frame retains buffer ownership.',
      d_p1_t: 'Decode Input via crlf_to_lf',
      d_p1_d: 'input_point<0> normalizes \\r\\n -> \\n ("{mid}") and satisfies the transfer dataflow edge.',
      d_p2_t: 'Encode Output via lf_to_crlf',
      d_p2_d: 'output_point<0> expands \\n -> \\r\\n ("{out}") into the owned output staging window.',
      d_p3_t: 'Stage Sink Write Request',
      d_p3_d: 'output_point<1> stages {k}/{N} writes on {be} (sq_tail={sqTail}, pending={pend}).',
      d_skip_t: 'Empty Input EOF · Transcoders Skipped',
      d_skip_d: 'First read returns 0 bytes (EOF); crlf_to_lf, lf_to_crlf, and out_write record skipped before finish.',
      kernel_b1_t: 'Batch 1 Enter ({be})',
      kernel_b1_d: 'Submits {b1} operations ({sc} syscalls so far); OS ring amortizes up to Q={Q} ops per enter.',
      reap_refill_t: 'Reap Batch 1 & Refill SQ from pending',
      reap_refill_d: 'reap() retires {b1} CQEs and pops {b2} pending ops into freed SQ slots (in_flight={inf}).',
      kernel_rem_t: 'Submit Remaining {remB} Batch Wave(s)',
      kernel_rem_d: 'All {N} operations processed; cumulative syscalls = {sc} (vs {N} blocking syscalls).',
      complete_t: 'Reap Completions & Commit Result',
      complete_d: 'cq_head catches up to cq_tail={cqTail}; caller resumes with {sc} total syscalls.',
      cancel_t: 'Cancelled Before {p}',
      cancel_d: 'Operation cancelled prior to p2: unstaged work withdrawn, p2+ remain unreached, file stays clean (0B written).',
      fail_t: 'Fault Injected at {p} · Error Propagated',
      fail_d: 'Point {p} transitions to failed; all causal descendants remain unreached; {cleanNote}'
    },
    ja: {
      pt_stage_left: 'leftStr 整形',
      pt_stage_right: 'rightStr 整形',
      pt_submit_write: '書込発行',
      pt_complete_join: '完了回収',
      pt_invoke_dispatch: 'ax::invoke 発行',
      pt_parallel_sort: 'parallel_sort',
      pt_issuer_pprint: 'issuer 復帰書込',
      pt_write_complete: '書込完了 co_return',
      pt_wait_init: 'wait_all 初期化',
      pt_pread_a: '並列読込 a',
      pt_pread_b: '並列読込 b',
      pt_wait_join: 'バッチ合流',
      pt_in_read: 'ソース読込',
      pt_crlf_to_lf: 'crlf_to_lf 復号',
      pt_lf_to_crlf: 'lf_to_crlf 符号',
      pt_out_write: 'シンク書込',
      pt_checked_finish: 'checked finish',
      be_uring_op: 'io_uring_enter(COOP_TASKRUN|SINGLE_ISSUER)',
      be_ioring_op: 'NtSubmitIoRing / NtRemoveIoCompletionEx',
      be_kqueue_op: 'kevent(EV_ADD|EV_ENABLE|EV_ONESHOT)',
      be_worker_op: 'work_stealing_pool::execute + eventfd2',
      initTitle: '初期アイドル状態',
      initDetail: '操作はまだ開始されていません。全観測点は unreached、SPSC キュー head=tail=0 です。',
      initDetailRead: 'ソースの 0x{off} には "{txt}" が格納済みです。読込先バッファはまだ空です。',
      a_p0_t: 'コルーチンフレームへ leftStr を整形',
      a_p0_d: 'leftStr="{s}" をプライベート print_record に捕捉。p0 が started へ遷移（p1 とは並列）。',
      a_p1_t: 'コルーチンフレームへ rightStr を整形',
      a_p1_d: 'rightStr="{s}" を print_record に追記。p1 が started となり書込転送の準備完了。',
      a_skip_t: '空レコードのため転送をスキップ (unused_point)',
      a_skip_d: 'record.begin() == record.end() のため unused_point(output_point<0>) により p2 は skipped（システムコール 0 回）。',
      a_stage_t: '{k}/{N} 件の位置指定書込をキューへ登録',
      a_stage_d: 'output_point<0> (p2) 開始。sq_tail={sqTail} に進み、深度 Q={Q} 超過分 {pend} 件は pending へ待機。',
      b_p0_t: 'ax::invoke でコルーチンを中断しプールへ投入',
      b_p0_d: 'ax::task<void> が中断し、blocking_awaiter が workers::push 経由で work_stealing_pool へ投入。',
      b_p1_t: 'ワーカープールで parallel_sort 実行',
      b_p1_d: '並列ソート後に最大値 largest={val} を算出し、eventfd 経由で issuer スレッドを起床。',
      b_p2_t: 'issuer スレッドへ復帰し io::pprint 発行',
      b_p2_d: '元の issuerTid 上で再開（SINGLE_ISSUER 厳守）し、largest を整形して {k}/{N} 件の SQE を準備。',
      c_p0_t: 'wait_all がバッチスケジューラを初期化',
      c_p0_d: 'スタック上の scheduler(root_count=2) が 2 つの pread_all の一括発行を準備。',
      c_p1_t: '並列スライス A 準備: pread_all(offset, a)',
      c_p1_d: '先頭スライス [{off}..{endA}) を {st} として登録。スライス B とは半順序上独立です。',
      c_p2_t: '並列スライス B 準備: pread_all(offset+lenA, b)',
      c_p2_d: '2 番目スライス [{endA}..{endB}) を {st} として登録。計 {N} 件を深度 Q={Q} で段階投入。',
      d_p0_t: 'ソースファイルから CRLF 生バイトを読込',
      d_p0_d: '入力トランスポート input_point<1> が {n} バイト読込。バッファ所有権はフレーム内に維持。',
      d_p1_t: '入力トランスコーダ crlf_to_lf 実行',
      d_p1_d: 'input_point<0> が \\r\\n を \\n（"{mid}"）へ正規化し、データフロー辺を満たす。',
      d_p2_t: '出力トランスコーダ lf_to_crlf 実行',
      d_p2_d: 'output_point<0> が \\n を \\r\\n（"{out}"）へ展開して出力ウィンドウへ書込。',
      d_p3_t: 'シンク書込要求をステージング',
      d_p3_d: 'output_point<1> が {be} へ {k}/{N} 件の書込を登録（sq_tail={sqTail}, pending={pend}）。',
      d_skip_t: '空入力 EOF · トランスコーダをスキップ',
      d_skip_d: '初回読込が 0 バイトのため crlf_to_lf / lf_to_crlf / out_write は skipped となります。',
      kernel_b1_t: 'バッチ 1 実行（{be}）',
      kernel_b1_d: '{b1} 件を投入（累計システムコール {sc}）。リングは Q={Q} 件まで 1 回で一括発行。',
      reap_refill_t: 'バッチ 1 回収 & pending から SQ 再充填',
      reap_refill_d: 'reap() が {b1} 件の CQE を回収し、pending から {b2} 件を空き SQ へ再充填（in_flight={inf}）。',
      kernel_rem_t: '残り {remB} バッチを完了',
      kernel_rem_d: '全 {N} 件を実行完了。累計システムコール {sc} 回（ブロッキング {N} 回と比較）。',
      complete_t: '完了回収 · バイト確定と結果返却',
      complete_d: 'cq_head が cq_tail={cqTail} に追いつき再開。総システムコール数 {sc} 回。',
      cancel_t: '{p} の直前でキャンセル発火',
      cancel_d: 'p2 到達前にキャンセル：未発行スロットは撤回され p2 以降は unreached、ファイルはクリーン（0B 書込）です。',
      fail_t: '{p} で障害注入 · 例外伝播',
      fail_d: '観測点 {p} が failed へ遷移し、後続点は unreached のままです。{cleanNote}'
    },
    de: {
      pt_stage_left: 'leftStr formatieren',
      pt_stage_right: 'rightStr formatieren',
      pt_submit_write: 'Schreib-Submit',
      pt_complete_join: 'Reap & Join',
      pt_invoke_dispatch: 'ax::invoke',
      pt_parallel_sort: 'parallel_sort',
      pt_issuer_pprint: 'Issuer-pprint',
      pt_write_complete: 'Write co_return',
      pt_wait_init: 'wait_all Init',
      pt_pread_a: 'pread Teil A',
      pt_pread_b: 'pread Teil B',
      pt_wait_join: 'Batch-Join',
      pt_in_read: 'Quelle lesen',
      pt_crlf_to_lf: 'crlf_to_lf',
      pt_lf_to_crlf: 'lf_to_crlf',
      pt_out_write: 'Ziel schreiben',
      pt_checked_finish: 'checked finish',
      be_uring_op: 'io_uring_enter(COOP_TASKRUN|SINGLE_ISSUER)',
      be_ioring_op: 'NtSubmitIoRing / NtRemoveIoCompletionEx',
      be_kqueue_op: 'kevent(EV_ADD|EV_ENABLE|EV_ONESHOT)',
      be_worker_op: 'work_stealing_pool::execute + eventfd2',
      initTitle: 'Initialer Leerlauf',
      initDetail: 'Operation noch nicht gestartet; alle Beobachtungspunkte sind unreached, SPSC head=tail=0.',
      initDetailRead: 'Quelldatei enthält "{txt}" bei 0x{off}; Zielpuffer a & b sind noch leer.',
      a_p0_t: 'leftStr in print_record stagen',
      a_p0_d: 'Aufrufer erfasst leftStr="{s}" im Frame; p0 wird started (nebenläufig zu p1).',
      a_p1_t: 'rightStr in print_record stagen',
      a_p1_d: 'rightStr="{s}" wird an print_record angefügt; p1 wird started vor Transport-Eintritt.',
      a_skip_t: 'Leerer Datensatz überspringt Transport (unused_point)',
      a_skip_d: 'record.begin() == record.end(): unused_point(output_point<0>) setzt p2 auf skipped (0 Syscalls).',
      a_stage_t: '{k}/{N} positionierte Schreib-SQEs einreihen',
      a_stage_d: 'output_point<0> (p2) startet; sq_tail rückt auf {sqTail} vor, {pend} übrige warten in pending.',
      b_p0_t: 'ax::invoke parkt Coroutine & startet Pool-Task',
      b_p0_d: 'ax::task<void> pausiert; blocking_awaiter schiebt work_request über workers::push in work_stealing_pool.',
      b_p1_t: 'Worker-Pool führt par::parallel_sort aus',
      b_p1_d: 'Worker sortieren parallel, ermitteln largest={val} und wecken per eventfd den Issuer-Thread.',
      b_p2_t: 'Fortsetzen auf Issuer & io::pprint einreichen',
      b_p2_d: 'Coroutine läuft wieder auf issuerTid (SINGLE_ISSUER gewahrt), formatiert largest und füllt {k}/{N} SQEs.',
      c_p0_t: 'wait_all richtet Batch-Scheduler ein',
      c_p0_d: 'Stack-lokaler scheduler(root_count=2) bereitet lock-free paralleles Einreichen beider pread_all vor.',
      c_p1_t: 'Nebenläufigen Read A vorbereiten: pread_all(offset, a)',
      c_p1_d: 'Erster Bereich [{off}..{endA}) als {st} markiert; unabhängig von Bereich B in (P, <).',
      c_p2_t: 'Nebenläufigen Read B vorbereiten: pread_all(offset+lenA, b)',
      c_p2_d: 'Zweiter Bereich [{endA}..{endB}) als {st} markiert; {N} Ops auf Tiefe Q={Q} aufgeteilt.',
      d_p0_t: 'Rohe CRLF-Bytes aus Quelle lesen',
      d_p0_d: 'Eingabetransport input_point<1> liest {n} Quellbytes; Puffer bleibt im Coroutine-Frame.',
      d_p1_t: 'Eingabetranscoder crlf_to_lf ausführen',
      d_p1_d: 'input_point<0> normalisiert \\r\\n -> \\n ("{mid}") und erfüllt die Transfer-Datenflusskante.',
      d_p2_t: 'Ausgabetranscoder lf_to_crlf ausführen',
      d_p2_d: 'output_point<0> expandiert \\n -> \\r\\n ("{out}") in das Ausgabefenster.',
      d_p3_t: 'Ziel-Schreibanforderung stagen',
      d_p3_d: 'output_point<1> reiht {k}/{N} Schreibvorgänge auf {be} ein (sq_tail={sqTail}, pending={pend}).',
      d_skip_t: 'Leeres EOF · Transcoder übersprungen',
      d_skip_d: 'Erster Read liefert 0 Bytes (EOF); crlf_to_lf, lf_to_crlf und out_write melden skipped.',
      kernel_b1_t: 'Batch 1 ausführen ({be})',
      kernel_b1_d: 'Reicht {b1} Operationen ein ({sc} Syscalls bisher); Ring bündelt bis zu Q={Q} Ops je Enter.',
      reap_refill_t: 'Batch 1 abernten & SQ aus pending nachfüllen',
      reap_refill_d: 'reap() retiret {b1} CQEs und lädt {b2} wartende Ops in freie SQ-Slots (in_flight={inf}).',
      kernel_rem_t: 'Übrige {remB} Batch-Welle(n) einreichen',
      kernel_rem_d: 'Alle {N} Operationen verarbeitet; Syscalls gesamt = {sc} (gegenüber {N} blockierend).',
      complete_t: 'Completions abernten & Ergebnis übernehmen',
      complete_d: 'cq_head erreicht cq_tail={cqTail}; Aufrufer setzt fort nach {sc} Syscalls.',
      cancel_t: 'Abbruch vor {p}',
      cancel_d: 'Vor p2 abgebrochen: ungesendete Slots zurückgezogen, p2+ bleiben unreached, Datei bleibt sauber (0B).',
      fail_t: 'Fehler bei {p} injiziert · Exception propagiert',
      fail_d: 'Punkt {p} wechselt zu failed; nachfolgende Punkte bleiben unreached; {cleanNote}'
    }
  };

  const CLEAN_NOTE = {
    'zh-CN': { clean: '文件保持洁净（0 字节提交）。', prefix: '已提交前序写入，finish 阶段报错。' },
    'zh-TW': { clean: '檔案保持潔淨（0 位元組提交）。', prefix: '已提交前序寫入，finish 階段報錯。' },
    en: { clean: 'File stays clean (0 bytes committed).', prefix: 'Prefix committed before finish failure.' },
    ja: { clean: 'ファイルはクリーン（0 バイト書込）です。', prefix: 'プレフィックス確定後に finish が失敗。' },
    de: { clean: 'Datei bleibt sauber (0 Bytes geschrieben).', prefix: 'Präfix vor finish-Fehler geschrieben.' }
  };

  /* --------------------------------------------------------- pure utilities */
  function fmt(tpl, vars) {
    return String(tpl).replace(/\{(\w+)\}/g, (_, k) => (vars && vars[k] !== undefined ? String(vars[k]) : ''));
  }

  function escapeCppStr(s) {
    return String(s)
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"')
      .replace(/\r/g, '\\r')
      .replace(/\n/g, '\\n')
      .replace(/\t/g, '\\t');
  }

  function utf8Bytes(str) {
    const s = String(str == null ? '' : str);
    if (typeof TextEncoder !== 'undefined') {
      return Array.from(new TextEncoder().encode(s));
    }
    const out = [];
    for (let i = 0; i < s.length; i++) {
      let c = s.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
    return out;
  }

  function normalizeScenarioId(s) {
    const k = String(s || 'pprint').toLowerCase();
    if (k === 'a' || k === 'pprint' || k === 'positioned') return 'pprint';
    if (k === 'b' || k === 'sort_and_write' || k === 'sort') return 'sort_and_write';
    if (k === 'c' || k === 'wait_all') return 'wait_all';
    if (k === 'd' || k === 'transmit') return 'transmit';
    return 'pprint';
  }

  function normalizeBackend(b) {
    const k = String(b || 'io_uring').toLowerCase();
    if (k === 'io_uring' || k === 'uring') return 'io_uring';
    if (k === 'ioring_iocp' || k === 'ioring / iocp' || k === 'ioring' || k === 'iocp') return 'ioring_iocp';
    if (k === 'kqueue') return 'kqueue';
    if (k === 'worker_pool' || k === 'workers' || k === 'worker') return 'worker_pool';
    return 'io_uring';
  }

  /* --------------------------------------------------- pure helper #1: calcRingSyscalls */
  function calcRingSyscalls(batchCount, queueDepth, backend) {
    const rawN = Number(batchCount);
    const N = Number.isFinite(rawN) ? Math.max(0, Math.floor(rawN)) : 0;
    const rawQ = Number(queueDepth);
    const Q = Number.isFinite(rawQ) && rawQ >= 1 ? Math.floor(rawQ) : 1;
    const be = normalizeBackend(backend);
    const ringSyscalls = N === 0 ? 0 : Math.ceil(N / Q);
    const blockingSyscalls = N;
    const isWorker = be === 'worker_pool';
    const effectiveSyscalls = isWorker ? blockingSyscalls : ringSyscalls;
    const saved = Math.max(0, blockingSyscalls - effectiveSyscalls);
    const reductionPct = blockingSyscalls > 0 ? Math.round((saved / blockingSyscalls) * 100) : 0;
    return {
      N,
      Q,
      backend: be,
      ringSyscalls,
      blockingSyscalls,
      effectiveSyscalls,
      batches: ringSyscalls,
      saved,
      reductionPct
    };
  }

  /* ---------------------------------------------- pure helper #2: checkCausalSoundness */
  function edgePair(e) {
    if (Array.isArray(e)) return [e[0], e[1]];
    if (e && typeof e === 'object') {
      return [e.before != null ? e.before : e.from, e.after != null ? e.after : e.to];
    }
    return [null, null];
  }

  function checkCausalSoundness(pointsOrScenario, edgesArg, statesArg) {
    let points = pointsOrScenario;
    let edges = edgesArg;
    let states = statesArg;
    let stepsToCheck = null;

    if (pointsOrScenario && !Array.isArray(pointsOrScenario) && Array.isArray(pointsOrScenario.points)) {
      points = pointsOrScenario.points;
      edges = pointsOrScenario.edges || [];
      if (statesArg === undefined && edgesArg && !Array.isArray(edgesArg) && typeof edgesArg === 'object') {
        states = edgesArg;
      } else if (edgesArg === undefined && Array.isArray(pointsOrScenario.steps)) {
        stepsToCheck = pointsOrScenario.steps;
      }
    }

    const ids = (points || []).map((p) => (typeof p === 'string' ? p : p.id));
    const idSet = new Set(ids);
    const idxMap = new Map(ids.map((id, i) => [id, i]));
    const n = ids.length;
    const adj = Array.from({ length: n }, () => Array(n).fill(false));
    let invalidEdge = false;

    for (const rawEdge of edges || []) {
      const [u, v] = edgePair(rawEdge);
      if (!idSet.has(u) || !idSet.has(v) || u === v) {
        invalidEdge = true;
        continue;
      }
      adj[idxMap.get(u)][idxMap.get(v)] = true;
    }

    // Transitive closure (Floyd-Warshall), mirroring async_order.h valid_order / point_precedes
    const reach = adj.map((row) => row.slice());
    for (let k = 0; k < n; k++) {
      for (let i = 0; i < n; i++) {
        if (!reach[i][k]) continue;
        for (let j = 0; j < n; j++) {
          if (reach[k][j]) reach[i][j] = true;
        }
      }
    }

    let acyclic = !invalidEdge;
    for (let i = 0; i < n; i++) {
      if (reach[i][i]) acyclic = false;
    }

    const transitiveClosure = [];
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        if (i !== j && reach[i][j]) transitiveClosure.push([ids[i], ids[j]]);
      }
    }

    function evalStates(stMap) {
      const violations = [];
      for (const [p, q] of transitiveClosure) {
        const sp = (stMap && stMap[p]) || 'unreached';
        const sq = (stMap && stMap[q]) || 'unreached';
        if (sq === 'started' && sp !== 'started' && sp !== 'skipped') {
          violations.push({
            before: p,
            after: q,
            beforeState: sp,
            afterState: sq,
            reason: `${q} started while predecessor ${p} is ${sp}`
          });
        }
      }
      return violations;
    }

    if (stepsToCheck) {
      const violations = [];
      const prev = {};
      for (const id of ids) prev[id] = 'unreached';
      for (let sIdx = 0; sIdx < stepsToCheck.length; sIdx++) {
        const stMap = stepsToCheck[sIdx].pointStates || {};
        for (const id of ids) {
          const cur = stMap[id] || 'unreached';
          if (prev[id] !== 'unreached' && prev[id] !== cur) {
            violations.push({
              step: sIdx,
              point: id,
              beforeState: prev[id],
              afterState: cur,
              reason: `non-monotonic transition on ${id}: ${prev[id]} -> ${cur}`
            });
          }
          prev[id] = cur;
        }
        for (const v of evalStates(stMap)) {
          violations.push(Object.assign({ step: sIdx }, v));
        }
      }
      const ok = acyclic && violations.length === 0;
      return { ok, valid: ok, acyclic, transitiveClosure, violations };
    }

    const violations = evalStates(states || {});
    const ok = acyclic && violations.length === 0;
    return { ok, valid: ok, acyclic, transitiveClosure, violations };
  }

  /* ----------------------------------------------------- pure helper #3: buildScenario */
  function buildRingState(Q, N, backend, cfg) {
    const sqSlots = [];
    const cqSlots = [];
    const sqHead = cfg.sqHead || 0;
    const sqTail = cfg.sqTail || 0;
    const cqHead = cfg.cqHead || 0;
    const cqTail = cfg.cqTail || 0;
    const inFlight = cfg.inFlight || 0;
    const pending = cfg.pending || 0;

    for (let s = 0; s < Q; s++) {
      sqSlots.push({ reqId: null, status: 'empty', label: '' });
      cqSlots.push({ reqId: null, status: 'empty', label: '' });
    }

    // Populate SQ slots based on staged/inflight/cancelled requests
    if (cfg.sqItems) {
      for (const it of cfg.sqItems) {
        const slot = it.slot % Q;
        sqSlots[slot] = { reqId: it.reqId, status: it.status, label: '#' + it.reqId };
      }
    }
    if (cfg.cqItems) {
      for (const it of cfg.cqItems) {
        const slot = it.slot % Q;
        cqSlots[slot] = { reqId: it.reqId, status: it.status, label: '#' + it.reqId };
      }
    }

    const workerCount = Math.min(4, Math.max(1, Q));
    const workers = [];
    for (let w = 0; w < workerCount; w++) {
      const wItem = (cfg.workerItems && cfg.workerItems[w]) || null;
      workers.push({
        tid: w + 1,
        reqId: wItem ? wItem.reqId : null,
        status: wItem ? wItem.status : 'idle',
        label: wItem ? wItem.label : ''
      });
    }

    return {
      sqHead,
      sqTail,
      cqHead,
      cqTail,
      inFlight,
      pending,
      syscallsSoFar: cfg.syscallsSoFar || 0,
      blockingEquivalent: cfg.blockingEquivalent || 0,
      sqSlots,
      cqSlots,
      workers,
      isWorkerPool: backend === 'worker_pool'
    };
  }

  function buildScenario(opts) {
    opts = opts || {};
    const id = normalizeScenarioId(opts.scenario);
    const backend = normalizeBackend(opts.backend);
    const lang = I18N[opts.lang] ? opts.lang : 'en';
    const tx = TEXTS[lang];
    const cleanNote = CLEAN_NOTE[lang];

    const leftStr = opts.leftStr != null ? String(opts.leftStr).slice(0, 14) : 'left';
    const rightStr = opts.rightStr != null ? String(opts.rightStr).slice(0, 14) : 'right';
    const offset = Math.max(0, Math.min(16, Math.floor(Number(opts.offset) || 0)));
    const Q = Math.max(1, Math.min(8, Math.floor(Number(opts.Q) || 4)));
    const N = Math.max(1, Math.min(16, Math.floor(Number(opts.N) || 6)));
    const cancelBeforeP2 = Boolean(opts.cancelBeforeP2);

    const syscalls = calcRingSyscalls(N, Q, backend);
    const beLabel = I18N[lang][
      backend === 'io_uring' ? 'beUring' :
      backend === 'ioring_iocp' ? 'beIoring' :
      backend === 'kqueue' ? 'beKqueue' : 'beWorker'
    ];
    const beOp = tx[
      backend === 'io_uring' ? 'be_uring_op' :
      backend === 'ioring_iocp' ? 'be_ioring_op' :
      backend === 'kqueue' ? 'be_kqueue_op' : 'be_worker_op'
    ];

    /* Define scenario metadata: code, points, edges, bytes */
    let code = '';
    let fileTitle = '';
    let points = [];
    let edges = [];

    const leftEsc = escapeCppStr(leftStr);
    const rightEsc = escapeCppStr(rightStr);
    const leftBytes = utf8Bytes(leftStr);
    const rightBytes = utf8Bytes(rightStr);
    const largestStr = '65536';
    const largestBytes = utf8Bytes(largestStr);

    let srcText = '';
    let midText = '';
    let outText = '';
    if (id === 'transmit') {
      srcText = (leftStr.length || rightStr.length) ? (leftStr + '\r\n' + rightStr) : '';
      midText = srcText.replace(/\r\n/g, '\n');
      outText = midText.replace(/\n/g, '\r\n');
    }
    const outBytesD = utf8Bytes(outText);

    if (id === 'pprint') {
      fileTitle = 'examples/0044.async/positioned_file.cc';
      code = [
        '#include <fast_io.h>',
        '#include <fast_io_device.h>',
        '',
        'fast_io::native_file file{fast_io::io_temp};',
        'auto op = fast_io::io::pprint(',
        '    fast_io::mnp::async(file), ' + offset + ', "' + leftEsc + '", "' + rightEsc + '");',
        'auto end_off = op.get(); // returns ' + (offset + leftBytes.length + rightBytes.length)
      ].join('\n');
      points = [
        { id: 'p0', name: tx.pt_stage_left, tag: 'argument_point<0>', kind: 'argument', x: 112, y: 58 },
        { id: 'p1', name: tx.pt_stage_right, tag: 'argument_point<1>', kind: 'argument', x: 112, y: 158 },
        { id: 'p2', name: tx.pt_submit_write, tag: 'output_point<0>', kind: 'transport', x: 340, y: 108 },
        { id: 'p3', name: tx.pt_complete_join, tag: 'terminal / get()', kind: 'terminal', x: 568, y: 108 }
      ];
      edges = [['p0', 'p2'], ['p1', 'p2'], ['p2', 'p3']];
    } else if (id === 'sort_and_write') {
      fileTitle = 'examples/0044.async/sort_and_write.cc';
      code = [
        'ax::task<void> sort_and_write(par::work_stealing_pool &pool,',
        '                              fast_io::native_file &out, auto &values) {',
        '    auto largest = co_await ax::invoke([&] {',
        '        par::parallel_sort(pool, values.begin(), values.end());',
        '        return values.back();',
        '    });',
        '    co_await io::pprint(mnp::async(out), ' + offset + ', largest);',
        '}',
        'sort_and_write(pool, file, values).get();'
      ].join('\n');
      points = [
        { id: 'p0', name: tx.pt_invoke_dispatch, tag: 'blocking_awaiter', kind: 'worker', x: 94, y: 108 },
        { id: 'p1', name: tx.pt_parallel_sort, tag: 'work_stealing_pool', kind: 'worker', x: 258, y: 108 },
        { id: 'p2', name: tx.pt_issuer_pprint, tag: 'output_point<0>', kind: 'transport', x: 422, y: 108 },
        { id: 'p3', name: tx.pt_write_complete, tag: 'terminal / co_return', kind: 'terminal', x: 586, y: 108 }
      ];
      edges = [['p0', 'p1'], ['p1', 'p2'], ['p2', 'p3']];
    } else if (id === 'wait_all') {
      fileTitle = 'examples/0044.async/positioned_file.cc';
      code = [
        'char a[' + leftBytes.length + '], b[' + rightBytes.length + ']; // "' + leftEsc + '" + "' + rightEsc + '"',
        'fast_io::async::wait_all(',
        '    ::fast_io::operations::pread_all(',
        '        fast_io::mnp::async(file), ' + offset + ', a, sizeof a),',
        '    ::fast_io::operations::pread_all(',
        '        fast_io::mnp::async(file), ' + (offset + leftBytes.length) + ', b, sizeof b));'
      ].join('\n');
      points = [
        { id: 'p0', name: tx.pt_wait_init, tag: 'scheduler(root=2)', kind: 'argument', x: 104, y: 108 },
        { id: 'p1', name: tx.pt_pread_a, tag: 'input_point<0> #A', kind: 'transport', x: 340, y: 56 },
        { id: 'p2', name: tx.pt_pread_b, tag: 'input_point<0> #B', kind: 'transport', x: 340, y: 160 },
        { id: 'p3', name: tx.pt_wait_join, tag: 'terminal / await_resume', kind: 'terminal', x: 576, y: 108 }
      ];
      edges = [['p0', 'p1'], ['p0', 'p2'], ['p1', 'p3'], ['p2', 'p3']];
    } else {
      fileTitle = 'examples/0044.async/transmit.cc';
      code = [
        'auto in_tc = fast_io::make_itranscoder(',
        '    source, fast_io::transcoders::crlf_to_lf{});',
        'auto out_tc = fast_io::make_otranscoder(',
        '    sink, fast_io::transcoders::lf_to_crlf{});',
        'auto op = fast_io::io::transmit(',
        '    fast_io::mnp::async(in_tc),',
        '    fast_io::mnp::async(static_cast<decltype(out_tc) &&>(out_tc)));',
        'auto res = op.get(); // ' + outBytesD.length + ' bytes'
      ].join('\n');
      points = [
        { id: 'p0', name: tx.pt_in_read, tag: 'input_point<1>', kind: 'transport', x: 74, y: 108 },
        { id: 'p1', name: tx.pt_crlf_to_lf, tag: 'input_point<0>', kind: 'decorator', x: 207, y: 108 },
        { id: 'p2', name: tx.pt_lf_to_crlf, tag: 'output_point<0>', kind: 'decorator', x: 340, y: 108 },
        { id: 'p3', name: tx.pt_out_write, tag: 'output_point<1>', kind: 'transport', x: 473, y: 108 },
        { id: 'p4', name: tx.pt_checked_finish, tag: 'output_closed', kind: 'terminal', x: 606, y: 108 }
      ];
      edges = [['p0', 'p1'], ['p1', 'p2'], ['p2', 'p3'], ['p3', 'p4']];
    }

    const validPointIds = new Set(points.map((p) => p.id));
    const injectFail = opts.injectFail && validPointIds.has(opts.injectFail) ? opts.injectFail : null;

    /* ByteGrid sizing */
    let maxPayload = leftBytes.length + rightBytes.length;
    if (id === 'sort_and_write') maxPayload = largestBytes.length;
    if (id === 'transmit') maxPayload = outBytesD.length;
    const gridCells = Math.max(32, Math.min(64, Math.ceil((offset + Math.max(1, maxPayload)) / 16) * 16));

    const initialWrites = id === 'wait_all'
      ? [
          { offset, bytes: leftBytes, text: leftStr, color: 'var(--info)' },
          { offset: offset + leftBytes.length, bytes: rightBytes, text: rightStr, color: 'var(--violet)' }
        ]
      : [];

    const steps = [];
    const curStates = {};
    for (const p of points) curStates[p.id] = 'unreached';

    function cloneStates() { return Object.assign({}, curStates); }

    function pushStep(cfg) {
      const pointStates = cloneStates();
      const soundness = checkCausalSoundness(points, edges, pointStates);
      steps.push({
        index: steps.length,
        phase: cfg.phase,
        title: cfg.title,
        detail: cfg.detail,
        codeLines: cfg.codeLines || [],
        pointStates,
        activePoints: cfg.activePoints || [],
        activeEdges: cfg.activeEdges || [],
        soundness,
        ring: buildRingState(Q, N, backend, cfg.ring || {}),
        lanes: cfg.lanes || { caller: [], op: [], sq: [], kernel: [], cq: [] },
        bytes: cfg.bytes || {
          committed: false,
          clean: id !== 'wait_all',
          writes: initialWrites.slice(),
          highlights: [],
          readBuffers: id === 'wait_all' ? { a: '', b: '' } : null,
          transcodeStage: id === 'transmit' ? { src: srcText, mid: '', out: '' } : null
        }
      });
    }

    function makeSqItems(startIdx, count, status) {
      const items = [];
      for (let i = 0; i < count; i++) {
        items.push({ slot: (startIdx + i) % Q, reqId: startIdx + i, status });
      }
      return items;
    }

    function makeWorkerItems(startIdx, count, status, labelPrefix) {
      const cap = Math.min(4, Math.max(1, Q));
      const items = [];
      for (let i = 0; i < Math.min(cap, count); i++) {
        items.push({ reqId: startIdx + i, status, label: labelPrefix + ' #' + (startIdx + i) });
      }
      return items;
    }

    /* Helper to emit cancel / failure terminal steps */
    function emitCancelBeforeP2(codeLine, extraLanes, extraBytes) {
      pushStep({
        phase: 'cancel',
        title: fmt(tx.cancel_t, { p: 'p2' }),
        detail: fmt(tx.cancel_d, { p: 'p2' }),
        codeLines: [codeLine],
        activePoints: ['p2'],
        ring: { sqHead: 0, sqTail: 0, cqHead: 0, cqTail: 0, inFlight: 0, pending: 0, syscallsSoFar: 0 },
        lanes: {
          caller: [{ text: 'stop_requested / cancel', cls: 'warn active' }],
          op: [{ text: 'p2.. unreached', cls: 'warn' }],
          sq: [{ text: '0 SQEs submitted', cls: 'warn' }],
          kernel: [{ text: beLabel + ': idle', cls: '' }],
          cq: extraLanes && extraLanes.cq ? extraLanes.cq : [{ text: 'frame destroyed cleanly', cls: 'ok' }]
        },
        bytes: extraBytes || {
          committed: false,
          clean: true,
          writes: initialWrites.slice(),
          highlights: [],
          readBuffers: id === 'wait_all' ? { a: '', b: '' } : null,
          transcodeStage: id === 'transmit' ? { src: srcText, mid: midText, out: '' } : null
        }
      });
    }

    function emitFailureAt(ptId, codeLine, writesBeforeFail, prefixCommitted, ringCfg, transcodeStage) {
      curStates[ptId] = 'failed';
      const note = prefixCommitted ? cleanNote.prefix : cleanNote.clean;
      pushStep({
        phase: 'error',
        title: fmt(tx.fail_t, { p: ptId }),
        detail: fmt(tx.fail_d, { p: ptId, cleanNote: note }),
        codeLines: [codeLine],
        activePoints: [ptId],
        ring: ringCfg || { sqHead: 0, sqTail: 0, cqHead: 0, cqTail: 0, inFlight: 0, pending: 0, syscallsSoFar: 0 },
        lanes: {
          caller: [{ text: 'catch / get() throws', cls: 'err active' }],
          op: [{ text: ptId + ' -> failed', cls: 'err active' }],
          sq: [{ text: 'disable_submissions()', cls: 'err' }],
          kernel: [{ text: '-EIO / error status', cls: 'err' }],
          cq: [{ text: 'unreached descendants intact', cls: 'warn' }]
        },
        bytes: {
          committed: Boolean(prefixCommitted),
          clean: !prefixCommitted && id !== 'wait_all',
          writes: writesBeforeFail || initialWrites.slice(),
          highlights: [],
          readBuffers: id === 'wait_all' ? { a: '', b: '' } : null,
          transcodeStage: transcodeStage || null
        }
      });
    }

    /* Emit batched ring / worker waves once submission stage starts */
    function emitBatchWaves(cfg) {
      const b1 = Math.min(Q, N);
      const pend1 = Math.max(0, N - b1);
      const isWorker = backend === 'worker_pool';
      const sc1 = isWorker ? b1 : 1;

      if (injectFail === cfg.submitPoint) {
        emitFailureAt(
          cfg.submitPoint,
          cfg.submitLine,
          initialWrites.slice(),
          false,
          {
            sqHead: 0, sqTail: b1, cqHead: 0, cqTail: 0, inFlight: 0, pending: pend1, syscallsSoFar: sc1,
            sqItems: makeSqItems(0, b1, 'err'),
            workerItems: makeWorkerItems(0, b1, 'err', 'fail')
          },
          cfg.transcodeStage || null
        );
        return false;
      }

      // Wave 1: Kernel Enter / Worker dispatch
      pushStep({
        phase: isWorker ? 'worker' : 'kernel',
        title: fmt(tx.kernel_b1_t, { be: beLabel }),
        detail: fmt(tx.kernel_b1_d, { b1, sc: sc1, Q }),
        codeLines: cfg.kernelLines,
        activePoints: [cfg.submitPoint],
        activeEdges: cfg.activeEdges || [],
        ring: {
          sqHead: b1,
          sqTail: b1,
          cqHead: 0,
          cqTail: 0,
          inFlight: b1,
          pending: pend1,
          syscallsSoFar: sc1,
          blockingEquivalent: b1,
          sqItems: makeSqItems(0, b1, 'inflight'),
          workerItems: makeWorkerItems(0, b1, 'running', isWorker ? 'work' : 'io')
        },
        lanes: {
          caller: [{ text: 'suspended on await/get', cls: '' }],
          op: [{ text: cfg.submitPoint + ' = ' + curStates[cfg.submitPoint], cls: curStates[cfg.submitPoint] === 'skipped' ? 'warn' : 'ok' }],
          sq: [{ text: 'sq_head=' + b1 + ' sq_tail=' + b1, cls: 'active' }],
          kernel: [{ text: beOp + ' ×' + sc1, cls: 'active' }],
          cq: [{ text: 'in_flight=' + b1, cls: '' }]
        },
        bytes: {
          committed: false,
          clean: id !== 'wait_all',
          writes: initialWrites.slice(),
          highlights: cfg.activeHighlights || [],
          readBuffers: id === 'wait_all' ? { a: '', b: '' } : null,
          transcodeStage: cfg.transcodeStage || null
        }
      });

      // Multi-batch refill & wave 2..batches if N > Q
      if (N > Q) {
        const b2 = Math.min(Q, N - b1);
        const pend2 = Math.max(0, N - b1 - b2);
        pushStep({
          phase: 'reap',
          title: tx.reap_refill_t,
          detail: fmt(tx.reap_refill_d, { b1, b2, inf: b2 }),
          codeLines: cfg.kernelLines,
          activePoints: [cfg.submitPoint],
          ring: {
            sqHead: b1,
            sqTail: b1 + b2,
            cqHead: b1,
            cqTail: b1,
            inFlight: b2,
            pending: pend2,
            syscallsSoFar: sc1,
            blockingEquivalent: b1,
            sqItems: makeSqItems(b1, b2, 'staged'),
            cqItems: makeSqItems(0, b1, 'reaped'),
            workerItems: makeWorkerItems(b1, b2, 'running', 'work')
          },
          lanes: {
            caller: [{ text: 'issuer pump active', cls: '' }],
            op: [{ text: 'pending.pop() -> SQ', cls: 'active' }],
            sq: [{ text: 'refill +' + b2 + ' (tail=' + (b1 + b2) + ')', cls: 'active' }],
            kernel: [{ text: 'CQE batch 1 retired', cls: 'ok' }],
            cq: [{ text: 'cq_head=' + b1 + ' cq_tail=' + b1, cls: 'ok active' }]
          },
          bytes: {
            committed: false,
            clean: id !== 'wait_all',
            writes: initialWrites.slice(),
            highlights: cfg.activeHighlights || [],
            readBuffers: id === 'wait_all' ? { a: '', b: '' } : null,
            transcodeStage: cfg.transcodeStage || null
          }
        });

        const remBatches = Math.max(1, syscalls.batches - 1);
        const lastBatchCount = ((N - 1) % Q) + 1;
        const lastStart = N - lastBatchCount;
        pushStep({
          phase: isWorker ? 'worker' : 'kernel',
          title: fmt(tx.kernel_rem_t, { remB: remBatches }),
          detail: fmt(tx.kernel_rem_d, { N, sc: syscalls.effectiveSyscalls }),
          codeLines: cfg.kernelLines,
          activePoints: [cfg.submitPoint],
          ring: {
            sqHead: N,
            sqTail: N,
            cqHead: lastStart,
            cqTail: N,
            inFlight: lastBatchCount,
            pending: 0,
            syscallsSoFar: syscalls.effectiveSyscalls,
            blockingEquivalent: N,
            sqItems: makeSqItems(lastStart, lastBatchCount, 'inflight'),
            cqItems: makeSqItems(lastStart, lastBatchCount, 'ready'),
            workerItems: makeWorkerItems(lastStart, lastBatchCount, 'done', 'done')
          },
          lanes: {
            caller: [{ text: 'awaiting final CQE', cls: '' }],
            op: [{ text: 'all ' + N + ' ops issued', cls: 'ok' }],
            sq: [{ text: 'sq_head=' + N + ' sq_tail=' + N, cls: 'ok' }],
            kernel: [{ text: beLabel + ' total=' + syscalls.effectiveSyscalls + ' syscalls', cls: 'active' }],
            cq: [{ text: 'cq_tail=' + N + ' ready', cls: 'active' }]
          },
          bytes: {
            committed: false,
            clean: id !== 'wait_all',
            writes: initialWrites.slice(),
            highlights: cfg.activeHighlights || [],
            readBuffers: id === 'wait_all' ? { a: '', b: '' } : null,
            transcodeStage: cfg.transcodeStage || null
          }
        });
      }

      // Check failure at terminal point
      if (injectFail === cfg.terminalPoint) {
        const prefixWrites = cfg.prefixOnTerminalFail ? cfg.finalWrites : initialWrites.slice();
        emitFailureAt(
          cfg.terminalPoint,
          cfg.terminalLine,
          prefixWrites,
          Boolean(cfg.prefixOnTerminalFail),
          {
            sqHead: N,
            sqTail: N,
            cqHead: N,
            cqTail: N,
            inFlight: 0,
            pending: 0,
            syscallsSoFar: syscalls.effectiveSyscalls,
            cqItems: makeSqItems(Math.max(0, N - Math.min(Q, N)), Math.min(Q, N), 'err')
          },
          cfg.transcodeStage || null
        );
        return false;
      }

      // Final completion step
      curStates[cfg.terminalPoint] = 'started';
      const lastCount = Math.min(Q, N);
      const lastBase = N - lastCount;
      pushStep({
        phase: 'complete',
        title: tx.complete_t,
        detail: fmt(tx.complete_d, { cqTail: N, sc: syscalls.effectiveSyscalls }),
        codeLines: [cfg.terminalLine],
        activePoints: [cfg.terminalPoint],
        activeEdges: cfg.terminalEdges || [],
        ring: {
          sqHead: N,
          sqTail: N,
          cqHead: N,
          cqTail: N,
          inFlight: 0,
          pending: 0,
          syscallsSoFar: syscalls.effectiveSyscalls,
          blockingEquivalent: N,
          sqItems: makeSqItems(lastBase, lastCount, 'done'),
          cqItems: makeSqItems(lastBase, lastCount, 'reaped'),
          workerItems: makeWorkerItems(lastBase, lastCount, 'done', 'done')
        },
        lanes: {
          caller: [{ text: 'resumed / result ready', cls: 'ok active' }],
          op: [{ text: cfg.terminalPoint + ' -> started', cls: 'ok active' }],
          sq: [{ text: 'sq_head=sq_tail=' + N, cls: 'ok' }],
          kernel: [{ text: syscalls.effectiveSyscalls + ' syscalls (vs ' + N + ')', cls: 'ok' }],
          cq: [{ text: 'cq_head=cq_tail=' + N + ' retired', cls: 'ok active' }]
        },
        bytes: {
          committed: true,
          clean: false,
          writes: cfg.finalWrites,
          highlights: cfg.finalHighlights || [],
          readBuffers: cfg.readBuffers || null,
          transcodeStage: cfg.transcodeStage || null
        }
      });
      return true;
    }

    /* ---------------- Build scenario-specific step trajectories ---------------- */
    // Step 0 (Init)
    pushStep({
      phase: 'init',
      title: tx.initTitle,
      detail: id === 'wait_all' ? fmt(tx.initDetailRead, { off: offset.toString(16).padStart(2, '0'), txt: leftStr + rightStr }) : tx.initDetail,
      codeLines: id === 'wait_all' ? [1] : id === 'sort_and_write' ? [9] : [4],
      ring: { sqHead: 0, sqTail: 0, cqHead: 0, cqTail: 0, inFlight: 0, pending: 0, syscallsSoFar: 0 },
      lanes: {
        caller: [{ text: 'ready to issue', cls: 'active' }],
        op: [{ text: 'P: all unreached', cls: '' }],
        sq: [{ text: 'H=0 T=0 (cap Q=' + Q + ')', cls: '' }],
        kernel: [{ text: beLabel + ' idle', cls: '' }],
        cq: [{ text: 'H=0 T=0', cls: '' }]
      }
    });

    if (id === 'pprint') {
      // p0: stage leftStr
      if (injectFail === 'p0') {
        emitFailureAt('p0', 6);
      } else {
        curStates.p0 = 'started';
        pushStep({
          phase: 'issue',
          title: tx.a_p0_t,
          detail: fmt(tx.a_p0_d, { s: leftStr }),
          codeLines: [5, 6],
          activePoints: ['p0'],
          lanes: {
            caller: [{ text: 'io::pprint(async(file), ...)', cls: 'active' }],
            op: [{ text: 'p0: argument<0> started', cls: 'ok active' }],
            sq: [{ text: 'H=0 T=0', cls: '' }],
            kernel: [{ text: 'not entered', cls: '' }],
            cq: [{ text: 'H=0 T=0', cls: '' }]
          }
        });

        // p1: stage rightStr
        if (injectFail === 'p1') {
          emitFailureAt('p1', 6);
        } else {
          curStates.p1 = 'started';
          pushStep({
            phase: 'issue',
            title: tx.a_p1_t,
            detail: fmt(tx.a_p1_d, { s: rightStr }),
            codeLines: [6],
            activePoints: ['p1'],
            lanes: {
              caller: [{ text: 'print_record<char> staged', cls: 'active' }],
              op: [{ text: 'p0,p1 started', cls: 'ok active' }],
              sq: [{ text: 'H=0 T=0', cls: '' }],
              kernel: [{ text: 'not entered', cls: '' }],
              cq: [{ text: 'H=0 T=0', cls: '' }]
            }
          });

          if (cancelBeforeP2) {
            emitCancelBeforeP2(7);
          } else if (injectFail === 'p2') {
            emitFailureAt('p2', 6, [], false, {
              sqHead: 0, sqTail: Math.min(Q, N), cqHead: 0, cqTail: 0, inFlight: 0, pending: Math.max(0, N - Math.min(Q, N)), syscallsSoFar: backend === 'worker_pool' ? Math.min(Q, N) : 1,
              sqItems: makeSqItems(0, Math.min(Q, N), 'err'),
              workerItems: makeWorkerItems(0, Math.min(Q, N), 'err', 'fail')
            });
          } else if (leftBytes.length === 0 && rightBytes.length === 0) {
            curStates.p2 = 'skipped';
            pushStep({
              phase: 'stage',
              title: tx.a_skip_t,
              detail: tx.a_skip_d,
              codeLines: [6],
              activePoints: ['p2'],
              activeEdges: [['p0', 'p2'], ['p1', 'p2']],
              lanes: {
                caller: [{ text: 'empty span -> 0B', cls: 'active' }],
                op: [{ text: 'p2: unused_point -> skipped', cls: 'warn active' }],
                sq: [{ text: '0 SQEs needed', cls: '' }],
                kernel: [{ text: 'bypassed (0 syscalls)', cls: '' }],
                cq: [{ text: 'inline finish', cls: '' }]
              }
            });
            if (injectFail === 'p3') {
              emitFailureAt('p3', 7, [], false);
            } else {
              curStates.p3 = 'started';
              pushStep({
                phase: 'complete',
                title: tx.complete_t,
                detail: fmt(tx.complete_d, { cqTail: 0, sc: 0 }),
                codeLines: [7],
                activePoints: ['p3'],
                activeEdges: [['p2', 'p3']],
                lanes: {
                  caller: [{ text: 'op.get() -> ' + offset, cls: 'ok active' }],
                  op: [{ text: 'p3 -> started', cls: 'ok active' }],
                  sq: [{ text: 'H=0 T=0', cls: 'ok' }],
                  kernel: [{ text: '0 syscalls', cls: 'ok' }],
                  cq: [{ text: 'complete', cls: 'ok' }]
                }
              });
            }
          } else {
            const b1 = Math.min(Q, N);
            const pend1 = Math.max(0, N - b1);
            curStates.p2 = 'started';
            pushStep({
              phase: 'stage',
              title: fmt(tx.a_stage_t, { k: b1, N }),
              detail: fmt(tx.a_stage_d, { sqTail: b1, Q, pend: pend1 }),
              codeLines: [6],
              activePoints: ['p2'],
              activeEdges: [['p0', 'p2'], ['p1', 'p2']],
              ring: {
                sqHead: 0, sqTail: b1, cqHead: 0, cqTail: 0, inFlight: 0, pending: pend1, syscallsSoFar: 0,
                sqItems: makeSqItems(0, b1, 'staged'),
                workerItems: makeWorkerItems(0, b1, 'staged', 'queued')
              },
              lanes: {
                caller: [{ text: 'op.get() waiting', cls: '' }],
                op: [{ text: 'p2: output_point<0> started', cls: 'active' }],
                sq: [{ text: 'stage ' + b1 + ' (T=' + b1 + ', pend=' + pend1 + ')', cls: 'active' }],
                kernel: [{ text: 'awaiting enter()', cls: '' }],
                cq: [{ text: 'H=0 T=0', cls: '' }]
              }
            });

            const fullText = leftStr + rightStr;
            const fullBytes = leftBytes.concat(rightBytes);
            emitBatchWaves({
              submitPoint: 'p2',
              submitLine: 6,
              terminalPoint: 'p3',
              terminalLine: 7,
              kernelLines: [6, 7],
              activeEdges: [['p0', 'p2'], ['p1', 'p2']],
              terminalEdges: [['p2', 'p3']],
              finalWrites: [
                { offset, bytes: leftBytes, text: leftStr, color: 'var(--accent)' },
                { offset: offset + leftBytes.length, bytes: rightBytes, text: rightStr, color: 'var(--ok)' }
              ],
              finalHighlights: [{ start: offset, end: offset + fullBytes.length, cls: 'hl' }]
            });
          }
        }
      }
    } else if (id === 'sort_and_write') {
      // p0: ax::invoke
      if (injectFail === 'p0') {
        emitFailureAt('p0', 3);
      } else {
        curStates.p0 = 'started';
        pushStep({
          phase: 'issue',
          title: tx.b_p0_t,
          detail: tx.b_p0_d,
          codeLines: [3],
          activePoints: ['p0'],
          ring: {
            sqHead: 0, sqTail: 0, cqHead: 0, cqTail: 0, inFlight: 0, pending: 0, syscallsSoFar: 0,
            workerItems: [{ reqId: 0, status: 'staged', label: 'sort' }]
          },
          lanes: {
            caller: [{ text: 'ax::task<void> suspended', cls: 'active' }],
            op: [{ text: 'p0: ax::invoke started', cls: 'ok active' }],
            sq: [{ text: 'workers::push(work_req)', cls: 'active' }],
            kernel: [{ text: 'pool wakeup armed', cls: '' }],
            cq: [{ text: 'H=0 T=0', cls: '' }]
          }
        });

        // p1: parallel_sort
        if (injectFail === 'p1') {
          emitFailureAt('p1', 4);
        } else {
          curStates.p1 = 'started';
          pushStep({
            phase: 'worker',
            title: tx.b_p1_t,
            detail: fmt(tx.b_p1_d, { val: largestStr }),
            codeLines: [4, 5],
            activePoints: ['p1'],
            activeEdges: [['p0', 'p1']],
            ring: {
              sqHead: 0, sqTail: 0, cqHead: 0, cqTail: 0, inFlight: 0, pending: 0, syscallsSoFar: 0,
              workerItems: [
                { reqId: 0, status: 'done', label: 'sort #0' },
                { reqId: 1, status: 'done', label: 'sort #1' }
              ]
            },
            lanes: {
              caller: [{ text: 'suspended on blocking_awaiter', cls: '' }],
              op: [{ text: 'p1: parallel_sort started', cls: 'ok active' }],
              sq: [{ text: 'eventfd/condvar signal', cls: 'ok' }],
              kernel: [{ text: 'work_stealing_pool -> largest=' + largestStr, cls: 'active' }],
              cq: [{ text: 'ready.push(sort_and_write)', cls: 'active' }]
            }
          });

          if (cancelBeforeP2) {
            emitCancelBeforeP2(7);
          } else if (injectFail === 'p2') {
            emitFailureAt('p2', 7, [], false, {
              sqHead: 0, sqTail: Math.min(Q, N), cqHead: 0, cqTail: 0, inFlight: 0, pending: Math.max(0, N - Math.min(Q, N)), syscallsSoFar: backend === 'worker_pool' ? Math.min(Q, N) : 1,
              sqItems: makeSqItems(0, Math.min(Q, N), 'err'),
              workerItems: makeWorkerItems(0, Math.min(Q, N), 'err', 'fail')
            });
          } else {
            const b1 = Math.min(Q, N);
            const pend1 = Math.max(0, N - b1);
            curStates.p2 = 'started';
            pushStep({
              phase: 'stage',
              title: fmt(tx.b_p2_t),
              detail: fmt(tx.b_p2_d, { k: b1, N }),
              codeLines: [7],
              activePoints: ['p2'],
              activeEdges: [['p1', 'p2']],
              ring: {
                sqHead: 0, sqTail: b1, cqHead: 0, cqTail: 0, inFlight: 0, pending: pend1, syscallsSoFar: 0,
                sqItems: makeSqItems(0, b1, 'staged'),
                workerItems: makeWorkerItems(0, b1, 'staged', 'write')
              },
              lanes: {
                caller: [{ text: 'resumed on issuerTid (SINGLE_ISSUER)', cls: 'ok active' }],
                op: [{ text: 'p2: io::pprint started', cls: 'active' }],
                sq: [{ text: 'stage ' + b1 + ' SQEs (T=' + b1 + ')', cls: 'active' }],
                kernel: [{ text: 'ready for ' + beLabel, cls: '' }],
                cq: [{ text: 'H=0 T=0', cls: '' }]
              }
            });

            emitBatchWaves({
              submitPoint: 'p2',
              submitLine: 7,
              terminalPoint: 'p3',
              terminalLine: 8,
              kernelLines: [7, 8],
              activeEdges: [['p1', 'p2']],
              terminalEdges: [['p2', 'p3']],
              finalWrites: [{ offset, bytes: largestBytes, text: largestStr, color: 'var(--violet)' }],
              finalHighlights: [{ start: offset, end: offset + largestBytes.length, cls: 'hl' }]
            });
          }
        }
      }
    } else if (id === 'wait_all') {
      if (injectFail === 'p0') {
        emitFailureAt('p0', 2);
      } else {
        curStates.p0 = 'started';
        pushStep({
          phase: 'issue',
          title: tx.c_p0_t,
          detail: tx.c_p0_d,
          codeLines: [2],
          activePoints: ['p0'],
          lanes: {
            caller: [{ text: 'wait_all(jobA, jobB)', cls: 'active' }],
            op: [{ text: 'p0: batch_init started', cls: 'ok active' }],
            sq: [{ text: 'scheduler loop{root_count=2}', cls: '' }],
            kernel: [{ text: 'idle', cls: '' }],
            cq: [{ text: 'H=0 T=0', cls: '' }]
          }
        });

        if (injectFail === 'p1') {
          emitFailureAt('p1', 4);
        } else {
          curStates.p1 = leftBytes.length === 0 ? 'skipped' : 'started';
          const endA = offset + leftBytes.length;
          pushStep({
            phase: 'stage',
            title: tx.c_p1_t,
            detail: fmt(tx.c_p1_d, { off: offset, endA, st: curStates.p1 }),
            codeLines: [3, 4],
            activePoints: ['p1'],
            activeEdges: [['p0', 'p1']],
            ring: {
              sqHead: 0, sqTail: 1, cqHead: 0, cqTail: 0, inFlight: 0, pending: Math.max(0, N - 1), syscallsSoFar: 0,
              sqItems: [{ slot: 0, reqId: 0, status: 'staged' }],
              workerItems: [{ reqId: 0, status: 'staged', label: 'pread #0' }]
            },
            lanes: {
              caller: [{ text: 'start_in_batch() #1', cls: 'active' }],
              op: [{ text: 'p1: ' + curStates.p1, cls: curStates.p1 === 'skipped' ? 'warn' : 'ok active' }],
              sq: [{ text: 'SQ[0] pread_a staged', cls: 'active' }],
              kernel: [{ text: 'deferred for batch enter', cls: '' }],
              cq: [{ text: 'H=0 T=0', cls: '' }]
            },
            bytes: {
              committed: false,
              clean: false,
              writes: initialWrites.slice(),
              highlights: [{ start: offset, end: endA, cls: 'hl' }],
              readBuffers: { a: '', b: '' }
            }
          });

          if (cancelBeforeP2) {
            emitCancelBeforeP2(5);
          } else if (injectFail === 'p2') {
            emitFailureAt('p2', 6, initialWrites.slice(), false, {
              sqHead: 0, sqTail: 1, cqHead: 0, cqTail: 0, inFlight: 0, pending: 0, syscallsSoFar: 0,
              sqItems: [{ slot: 0, reqId: 0, status: 'cancelled' }]
            });
          } else {
            curStates.p2 = rightBytes.length === 0 ? 'skipped' : 'started';
            const b1 = Math.min(Q, N);
            const pend1 = Math.max(0, N - b1);
            const endB = endA + rightBytes.length;
            pushStep({
              phase: 'stage',
              title: tx.c_p2_t,
              detail: fmt(tx.c_p2_d, { endA, endB, st: curStates.p2, N, Q }),
              codeLines: [5, 6],
              activePoints: ['p2'],
              activeEdges: [['p0', 'p2']],
              ring: {
                sqHead: 0, sqTail: b1, cqHead: 0, cqTail: 0, inFlight: 0, pending: pend1, syscallsSoFar: 0,
                sqItems: makeSqItems(0, b1, 'staged'),
                workerItems: makeWorkerItems(0, b1, 'staged', 'pread')
              },
              lanes: {
                caller: [{ text: 'start_in_batch() #2..N', cls: 'active' }],
                op: [{ text: 'p1=' + curStates.p1 + ', p2=' + curStates.p2, cls: 'ok active' }],
                sq: [{ text: 'batch staged ' + b1 + '/' + N + ' (T=' + b1 + ')', cls: 'active' }],
                kernel: [{ text: 'ready for single enter', cls: '' }],
                cq: [{ text: 'H=0 T=0', cls: '' }]
              },
              bytes: {
                committed: false,
                clean: false,
                writes: initialWrites.slice(),
                highlights: [{ start: offset, end: endB, cls: 'hl' }],
                readBuffers: { a: '', b: '' }
              }
            });

            emitBatchWaves({
              submitPoint: 'p2',
              submitLine: 6,
              terminalPoint: 'p3',
              terminalLine: 6,
              kernelLines: [2, 3, 4, 5, 6],
              activeEdges: [['p0', 'p1'], ['p0', 'p2']],
              terminalEdges: [['p1', 'p3'], ['p2', 'p3']],
              activeHighlights: [{ start: offset, end: endB, cls: 'hl' }],
              finalWrites: initialWrites.slice(),
              finalHighlights: [{ start: offset, end: endB, cls: 'hl' }],
              readBuffers: { a: leftStr, b: rightStr }
            });
          }
        }
      }
    } else {
      // Scenario (d): transmit
      if (injectFail === 'p0') {
        emitFailureAt('p0', 6, [], false, null, { src: srcText, mid: '', out: '' });
      } else {
        curStates.p0 = 'started';
        pushStep({
          phase: 'issue',
          title: tx.d_p0_t,
          detail: fmt(tx.d_p0_d, { n: utf8Bytes(srcText).length }),
          codeLines: [1, 5, 6],
          activePoints: ['p0'],
          lanes: {
            caller: [{ text: 'io::transmit(async(in), async(out))', cls: 'active' }],
            op: [{ text: 'p0: input_point<1> started', cls: 'ok active' }],
            sq: [{ text: 'source read chunk', cls: '' }],
            kernel: [{ text: beLabel, cls: '' }],
            cq: [{ text: 'H=0 T=0', cls: '' }]
          },
          bytes: {
            committed: false,
            clean: true,
            writes: [],
            highlights: [],
            transcodeStage: { src: srcText, mid: '', out: '' }
          }
        });

        if (srcText.length === 0) {
          curStates.p1 = 'skipped';
          curStates.p2 = 'skipped';
          curStates.p3 = 'skipped';
          pushStep({
            phase: 'stage',
            title: tx.d_skip_t,
            detail: tx.d_skip_d,
            codeLines: [5, 7],
            activePoints: ['p1', 'p2', 'p3'],
            activeEdges: [['p0', 'p1'], ['p1', 'p2'], ['p2', 'p3']],
            lanes: {
              caller: [{ text: 'elements == 0 (EOF)', cls: 'warn active' }],
              op: [{ text: 'p1,p2,p3 -> skipped', cls: 'warn active' }],
              sq: [{ text: '0 write SQEs', cls: '' }],
              kernel: [{ text: 'bypassed', cls: '' }],
              cq: [{ text: 'input_closed', cls: '' }]
            },
            bytes: { committed: false, clean: true, writes: [], highlights: [], transcodeStage: { src: '', mid: '', out: '' } }
          });

          if (injectFail === 'p4') {
            emitFailureAt('p4', 8, [], false, null, { src: '', mid: '', out: '' });
          } else {
            curStates.p4 = 'started';
            pushStep({
              phase: 'complete',
              title: tx.complete_t,
              detail: fmt(tx.complete_d, { cqTail: 0, sc: 0 }),
              codeLines: [8],
              activePoints: ['p4'],
              activeEdges: [['p3', 'p4']],
              lanes: {
                caller: [{ text: 'op.get() -> {0}', cls: 'ok active' }],
                op: [{ text: 'p4: checked_finish started', cls: 'ok active' }],
                sq: [{ text: 'H=0 T=0', cls: 'ok' }],
                kernel: [{ text: '0 syscalls', cls: 'ok' }],
                cq: [{ text: 'complete', cls: 'ok' }]
              },
              bytes: { committed: true, clean: true, writes: [], highlights: [], transcodeStage: { src: '', mid: '', out: '' } }
            });
          }
        } else if (injectFail === 'p1') {
          emitFailureAt('p1', 2, [], false, null, { src: srcText, mid: '', out: '' });
        } else {
          curStates.p1 = 'started';
          pushStep({
            phase: 'stage',
            title: tx.d_p1_t,
            detail: fmt(tx.d_p1_d, { mid: midText.replace(/\n/g, '\\n') }),
            codeLines: [2],
            activePoints: ['p1'],
            activeEdges: [['p0', 'p1']],
            lanes: {
              caller: [{ text: 'transfer_native() loop', cls: '' }],
              op: [{ text: 'p1: crlf_to_lf started', cls: 'ok active' }],
              sq: [{ text: 'connect_transfer ready', cls: '' }],
              kernel: [{ text: 'in_tc window decoded', cls: '' }],
              cq: [{ text: 'H=0 T=0', cls: '' }]
            },
            bytes: {
              committed: false,
              clean: true,
              writes: [],
              highlights: [],
              transcodeStage: { src: srcText, mid: midText, out: '' }
            }
          });

          if (cancelBeforeP2) {
            emitCancelBeforeP2(7, null, {
              committed: false,
              clean: true,
              writes: [],
              highlights: [],
              transcodeStage: { src: srcText, mid: midText, out: '' }
            });
          } else if (injectFail === 'p2') {
            emitFailureAt('p2', 4, [], false, null, { src: srcText, mid: midText, out: '' });
          } else {
            curStates.p2 = 'started';
            pushStep({
              phase: 'stage',
              title: tx.d_p2_t,
              detail: fmt(tx.d_p2_d, { out: outText.replace(/\r\n/g, '\\r\\n') }),
              codeLines: [3, 4],
              activePoints: ['p2'],
              activeEdges: [['p1', 'p2']],
              lanes: {
                caller: [{ text: 'encode_layer<process>', cls: '' }],
                op: [{ text: 'p2: lf_to_crlf started', cls: 'ok active' }],
                sq: [{ text: 'output window filled', cls: 'active' }],
                kernel: [{ text: 'awaiting write_layer', cls: '' }],
                cq: [{ text: 'H=0 T=0', cls: '' }]
              },
              bytes: {
                committed: false,
                clean: true,
                writes: [],
                highlights: [],
                transcodeStage: { src: srcText, mid: midText, out: outText }
              }
            });

            // p3: stage sink writes
            const b1 = Math.min(Q, N);
            const pend1 = Math.max(0, N - b1);
            if (injectFail === 'p3') {
              emitFailureAt('p3', 7, [], false, {
                sqHead: 0, sqTail: b1, cqHead: 0, cqTail: 0, inFlight: 0, pending: pend1, syscallsSoFar: 0,
                sqItems: makeSqItems(0, b1, 'err')
              }, { src: srcText, mid: midText, out: outText });
            } else {
              curStates.p3 = 'started';
              pushStep({
                phase: 'stage',
                title: tx.d_p3_t,
                detail: fmt(tx.d_p3_d, { be: beLabel, k: b1, N, sqTail: b1, pend: pend1 }),
                codeLines: [7],
                activePoints: ['p3'],
                activeEdges: [['p2', 'p3']],
                ring: {
                  sqHead: 0, sqTail: b1, cqHead: 0, cqTail: 0, inFlight: 0, pending: pend1, syscallsSoFar: 0,
                  sqItems: makeSqItems(0, b1, 'staged'),
                  workerItems: makeWorkerItems(0, b1, 'staged', 'write')
                },
                lanes: {
                  caller: [{ text: 'op.get() suspended', cls: '' }],
                  op: [{ text: 'p3: output_point<1> started', cls: 'active' }],
                  sq: [{ text: 'stage ' + b1 + '/' + N + ' (T=' + b1 + ')', cls: 'active' }],
                  kernel: [{ text: 'ready for ' + beLabel, cls: '' }],
                  cq: [{ text: 'H=0 T=0', cls: '' }]
                },
                bytes: {
                  committed: false,
                  clean: true,
                  writes: [],
                  highlights: [],
                  transcodeStage: { src: srcText, mid: midText, out: outText }
                }
              });

              emitBatchWaves({
                submitPoint: 'p3',
                submitLine: 7,
                terminalPoint: 'p4',
                terminalLine: 8,
                kernelLines: [7, 8],
                activeEdges: [['p2', 'p3']],
                terminalEdges: [['p3', 'p4']],
                prefixOnTerminalFail: true,
                transcodeStage: { src: srcText, mid: midText, out: outText },
                finalWrites: [{ offset, bytes: outBytesD, text: outText, color: 'var(--ok)' }],
                finalHighlights: [{ start: offset, end: offset + outBytesD.length, cls: 'hl' }]
              });
            }
          }
        }
      }
    }

    return {
      id,
      backend,
      lang,
      params: { leftStr, rightStr, offset, Q, N, injectFail, cancelBeforeP2 },
      code,
      fileTitle,
      points,
      edges,
      syscalls,
      byteGrid: {
        cells: gridCells,
        mode: id === 'wait_all' ? 'read' : id === 'transmit' ? 'transmit' : 'write',
        initialWrites,
        sourceText: srcText,
        decodedText: midText,
        outputText: outText
      },
      steps
    };
  }

  root.FIO_ASYNC_PURE = {
    buildScenario,
    checkCausalSoundness,
    calcRingSyscalls
  };

  /* --------------------------------------------------------- widget UI */
  FIO.widget('async-anim', {
    deps: ['assets/js/anim-kit.js'],
    mount(el, config, ctx) {
      const anim = FIO.anim;
      const t = ctx.t(I18N);
      const uid = 'waa-' + (++instanceSeq) + '-';
      const cleanups = [];
      let tweenStop = null;

      const state = {
        scenario: normalizeScenarioId(config && config.scenario),
        backend: normalizeBackend(config && config.backend),
        leftStr: config && config.leftStr != null ? String(config.leftStr) : 'left',
        rightStr: config && config.rightStr != null ? String(config.rightStr) : 'right',
        offset: config && config.offset != null ? Math.max(0, Math.min(16, Math.floor(Number(config.offset)))) : 0,
        Q: config && config.Q != null ? Math.max(1, Math.min(8, Math.floor(Number(config.Q)))) : 4,
        N: config && config.N != null ? Math.max(1, Math.min(16, Math.floor(Number(config.N)))) : 6,
        injectFail: config && config.injectFail ? String(config.injectFail) : null,
        failTarget: config && config.failTarget ? String(config.failTarget) : 'p2',
        cancelBeforeP2: Boolean(config && config.cancelBeforeP2)
      };

      const rootEl = document.createElement('div');
      rootEl.className = 'w-async-anim-root' + (ctx.reducedMotion ? ' w-async-anim-reduced' : '');
      el.innerHTML = '';
      el.appendChild(rootEl);

      /* 1. Scenario & Backend Top Bars */
      const topBar = document.createElement('div');
      topBar.className = 'w-async-anim-bar';
      topBar.innerHTML =
        '<div class="w-async-anim-group" role="group" aria-label="' + ctx.esc(t.scenarioLbl) + '">' +
        '<span class="w-async-anim-glbl">' + ctx.esc(t.scenarioLbl) + '</span>' +
        '<div class="w-async-anim-seg" data-role="scenarios">' +
        '<button type="button" class="w-async-anim-seg-btn" data-scen="pprint">' + ctx.esc(t.scenA) + '</button>' +
        '<button type="button" class="w-async-anim-seg-btn" data-scen="sort_and_write">' + ctx.esc(t.scenB) + '</button>' +
        '<button type="button" class="w-async-anim-seg-btn" data-scen="wait_all">' + ctx.esc(t.scenC) + '</button>' +
        '<button type="button" class="w-async-anim-seg-btn" data-scen="transmit">' + ctx.esc(t.scenD) + '</button>' +
        '</div></div>' +
        '<div class="w-async-anim-group" role="group" aria-label="' + ctx.esc(t.backendLbl) + '">' +
        '<span class="w-async-anim-glbl">' + ctx.esc(t.backendLbl) + '</span>' +
        '<div class="w-async-anim-seg" data-role="backends">' +
        '<button type="button" class="w-async-anim-seg-btn" data-be="io_uring"><span>' + ctx.esc(t.beUring) + '</span><span class="w-async-anim-os-tag">' + ctx.esc(t.beUringSub) + '</span></button>' +
        '<button type="button" class="w-async-anim-seg-btn" data-be="ioring_iocp"><span>' + ctx.esc(t.beIoring) + '</span><span class="w-async-anim-os-tag">' + ctx.esc(t.beIoringSub) + '</span></button>' +
        '<button type="button" class="w-async-anim-seg-btn" data-be="kqueue"><span>' + ctx.esc(t.beKqueue) + '</span><span class="w-async-anim-os-tag">' + ctx.esc(t.beKqueueSub) + '</span></button>' +
        '<button type="button" class="w-async-anim-seg-btn" data-be="worker_pool"><span>' + ctx.esc(t.beWorker) + '</span><span class="w-async-anim-os-tag">' + ctx.esc(t.beWorkerSub) + '</span></button>' +
        '</div></div>';
      rootEl.appendChild(topBar);

      /* 2. Parameter & Fault Injection Bar */
      const paramBar = document.createElement('div');
      paramBar.className = 'w-async-anim-params';
      paramBar.innerHTML =
        '<div class="w-async-anim-field"><label for="' + uid + 'left">' + ctx.esc(t.leftLbl) + '</label>' +
        '<input id="' + uid + 'left" type="text" maxlength="14" class="w-input w-async-anim-str" value="' + ctx.esc(state.leftStr) + '"></div>' +
        '<div class="w-async-anim-field"><label for="' + uid + 'right">' + ctx.esc(t.rightLbl) + '</label>' +
        '<input id="' + uid + 'right" type="text" maxlength="14" class="w-input w-async-anim-str" value="' + ctx.esc(state.rightStr) + '"></div>' +
        '<div class="w-async-anim-field"><label for="' + uid + 'off">' + ctx.esc(t.offsetLbl) + '</label>' +
        '<input id="' + uid + 'off" type="number" min="0" max="16" class="w-input w-async-anim-num" value="' + state.offset + '"></div>' +
        '<div class="w-async-anim-field"><label for="' + uid + 'q">' + ctx.esc(t.qLbl) + '</label>' +
        '<div class="w-async-anim-range-row"><input id="' + uid + 'q" type="range" min="1" max="8" class="w-async-anim-range" value="' + state.Q + '">' +
        '<span class="w-async-anim-val" data-role="qval">' + state.Q + '</span></div></div>' +
        '<div class="w-async-anim-field"><label for="' + uid + 'n">' + ctx.esc(t.nLbl) + '</label>' +
        '<div class="w-async-anim-range-row"><input id="' + uid + 'n" type="range" min="1" max="16" class="w-async-anim-range" value="' + state.N + '">' +
        '<span class="w-async-anim-val" data-role="nval">' + state.N + '</span></div></div>' +
        '<div class="w-async-anim-faults">' +
        '<select class="w-select w-async-anim-fault-select" aria-label="' + ctx.esc(t.failPointLbl) + '"></select>' +
        '<button type="button" class="w-async-anim-fault-btn w-async-anim-is-fail" data-role="fail-btn" aria-pressed="false"></button>' +
        '<button type="button" class="w-async-anim-fault-btn w-async-anim-is-cancel" data-role="cancel-btn" aria-pressed="' + state.cancelBeforeP2 + '">' + ctx.esc(t.cancelP2Btn) + '</button>' +
        '<button type="button" class="w-async-anim-fault-btn" data-role="reset-faults">' + ctx.esc(t.resetFaultBtn) + '</button>' +
        '</div>';
      rootEl.appendChild(paramBar);

      /* 3. Timeline Controls + Step Narrator */
      const ctrlHost = document.createElement('div');
      rootEl.appendChild(ctrlHost);

      const narrator = document.createElement('div');
      narrator.className = 'w-async-anim-narrator';
      narrator.innerHTML =
        '<span class="w-async-anim-step-badge" data-role="nbadge"></span>' +
        '<span class="w-async-anim-step-title" data-role="ntitle"></span>' +
        '<span class="w-async-anim-step-desc" data-role="ndesc"></span>';
      rootEl.appendChild(narrator);

      /* 4. Main Panels Body */
      const body = document.createElement('div');
      body.className = 'w-async-anim-body';
      body.innerHTML =
        '<div class="w-async-anim-grid">' +
          '<section class="w-async-anim-card">' +
            '<div class="w-async-anim-card-head">' +
              '<span class="w-async-anim-card-title">' + ctx.esc(t.dagTitle) + '</span>' +
              '<span class="w-async-anim-sound-badge" data-role="sound-badge"></span>' +
            '</div>' +
            '<div class="w-async-anim-card-body">' +
              '<div class="w-async-anim-formula">' + ctx.esc(t.formulaText) + '</div>' +
              '<div class="w-async-anim-dag-wrap" data-role="dag-host"></div>' +
              '<div class="w-async-anim-dag-chips" data-role="chip-host"></div>' +
            '</div>' +
          '</section>' +
          '<section class="w-async-anim-card">' +
            '<div class="w-async-anim-card-head">' +
              '<span class="w-async-anim-card-title">' + ctx.esc(t.codeTitle) + '</span>' +
              '<span class="w-chip" data-role="file-chip"></span>' +
            '</div>' +
            '<div class="w-async-anim-card-body">' +
              '<div class="w-async-anim-code-host" data-role="code-host"></div>' +
            '</div>' +
          '</section>' +
        '</div>' +
        '<section class="w-async-anim-card">' +
          '<div class="w-async-anim-card-head">' +
            '<span class="w-async-anim-card-title">' + ctx.esc(t.lanesTitle) + '</span>' +
          '</div>' +
          '<div class="w-async-anim-card-body w-async-anim-lanes-host" data-role="lanes-host"></div>' +
        '</section>' +
        '<div class="w-async-anim-grid">' +
          '<section class="w-async-anim-card">' +
            '<div class="w-async-anim-card-head">' +
              '<span class="w-async-anim-card-title" data-role="ring-title"></span>' +
              '<span class="w-chip" data-role="ring-chip"></span>' +
            '</div>' +
            '<div class="w-async-anim-card-body" data-role="ring-host"></div>' +
          '</section>' +
          '<section class="w-async-anim-card">' +
            '<div class="w-async-anim-card-head">' +
              '<span class="w-async-anim-card-title">' + ctx.esc(t.bytesTitle) + '</span>' +
              '<span class="w-async-anim-byte-status" data-role="bytes-status"></span>' +
            '</div>' +
            '<div class="w-async-anim-card-body">' +
              '<div data-role="bytes-host"></div>' +
              '<div data-role="bytes-extra"></div>' +
            '</div>' +
          '</section>' +
        '</div>';
      rootEl.appendChild(body);

      /* DOM references */
      const scenBtns = Array.from(topBar.querySelectorAll('[data-scen]'));
      const beBtns = Array.from(topBar.querySelectorAll('[data-be]'));
      const inpLeft = paramBar.querySelector('#' + uid + 'left');
      const inpRight = paramBar.querySelector('#' + uid + 'right');
      const inpOff = paramBar.querySelector('#' + uid + 'off');
      const inpQ = paramBar.querySelector('#' + uid + 'q');
      const inpN = paramBar.querySelector('#' + uid + 'n');
      const qValEl = paramBar.querySelector('[data-role="qval"]');
      const nValEl = paramBar.querySelector('[data-role="nval"]');
      const selFail = paramBar.querySelector('.w-async-anim-fault-select');
      const btnFail = paramBar.querySelector('[data-role="fail-btn"]');
      const btnCancel = paramBar.querySelector('[data-role="cancel-btn"]');
      const btnResetFaults = paramBar.querySelector('[data-role="reset-faults"]');

      const nBadge = narrator.querySelector('[data-role="nbadge"]');
      const nTitle = narrator.querySelector('[data-role="ntitle"]');
      const nDesc = narrator.querySelector('[data-role="ndesc"]');
      const soundBadge = body.querySelector('[data-role="sound-badge"]');
      const dagHost = body.querySelector('[data-role="dag-host"]');
      const chipHost = body.querySelector('[data-role="chip-host"]');
      const fileChip = body.querySelector('[data-role="file-chip"]');
      const codeHost = body.querySelector('[data-role="code-host"]');
      const lanesHost = body.querySelector('[data-role="lanes-host"]');
      const ringTitle = body.querySelector('[data-role="ring-title"]');
      const ringChip = body.querySelector('[data-role="ring-chip"]');
      const ringHost = body.querySelector('[data-role="ring-host"]');
      const bytesStatus = body.querySelector('[data-role="bytes-status"]');
      const bytesHost = body.querySelector('[data-role="bytes-host"]');
      const bytesExtra = body.querySelector('[data-role="bytes-extra"]');

      /* Initialize anim-kit components */
      let scenarioData = buildScenario(Object.assign({}, state, { lang: ctx.lang }));
      let codeCtl = anim.codePanel(codeHost, scenarioData.code, 'cpp', { title: scenarioData.fileTitle });
      let lanesCtl = anim.lanes(lanesHost, [
        { id: 'caller', label: t.laneCaller },
        { id: 'op', label: t.laneOp },
        { id: 'sq', label: t.laneSq },
        { id: 'kernel', label: t.laneKernel },
        { id: 'cq', label: t.laneCq }
      ]);
      let byteGridCells = scenarioData.byteGrid.cells;
      let bytesCtl = anim.byteGrid(bytesHost, { cells: byteGridCells, cols: 16, baseOffset: 0 });

      let lastCode = scenarioData.code;
      let lastTitle = scenarioData.fileTitle;
      let lastScenarioId = scenarioData.id;

      function syncControlsUI() {
        for (const b of scenBtns) b.setAttribute('aria-pressed', String(b.dataset.scen === state.scenario));
        for (const b of beBtns) b.setAttribute('aria-pressed', String(b.dataset.be === state.backend));
        qValEl.textContent = String(state.Q);
        nValEl.textContent = String(state.N);

        const validIds = scenarioData.points.map((p) => p.id);
        if (!validIds.includes(state.failTarget)) state.failTarget = validIds[Math.min(2, validIds.length - 1)];
        if (state.injectFail && !validIds.includes(state.injectFail)) state.injectFail = null;

        selFail.innerHTML = scenarioData.points
          .map((p) => '<option value="' + ctx.esc(p.id) + '">' + ctx.esc(p.id + ' · ' + p.name) + '</option>')
          .join('');
        selFail.value = state.failTarget;

        const failOn = Boolean(state.injectFail);
        btnFail.setAttribute('aria-pressed', String(failOn));
        btnFail.textContent = fmt(failOn ? t.failActiveBtn : t.injectFailBtn, { p: state.injectFail || state.failTarget });
        btnCancel.setAttribute('aria-pressed', String(state.cancelBeforeP2));
        btnResetFaults.disabled = !failOn && !state.cancelBeforeP2;
      }

      function renderDag(step) {
        const pts = scenarioData.points;
        const eds = scenarioData.edges;
        const stMap = step.pointStates;
        const activeSet = new Set(step.activePoints || []);
        const activeEdgeSet = new Set((step.activeEdges || []).map((e) => e[0] + '->' + e[1]));

        const svgEl = anim.svg('svg', {
          viewBox: '0 0 680 216',
          class: 'w-async-anim-dag-svg',
          role: 'img',
          'aria-label': t.dagTitle
        });

        const defs = anim.svg('defs');
        const mk = (suffix, colorVar) => {
          const m = anim.svg('marker', {
            id: uid + suffix,
            viewBox: '0 0 10 10',
            refX: '8',
            refY: '5',
            markerWidth: '6',
            markerHeight: '6',
            orient: 'auto-start-reverse'
          });
          m.appendChild(anim.svg('path', { d: 'M 0 1.5 L 8 5 L 0 8.5 z', fill: colorVar }));
          return m;
        };
        defs.appendChild(mk('arr', 'var(--border-strong)'));
        defs.appendChild(mk('arr-act', 'var(--accent)'));
        defs.appendChild(mk('arr-done', 'var(--ok)'));
        defs.appendChild(mk('arr-blk', 'var(--err)'));
        svgEl.appendChild(defs);

        const posMap = new Map(pts.map((p) => [p.id, p]));
        const boxW = pts.length >= 5 ? 112 : 132;
        const boxH = 66;
        const halfW = boxW / 2;

        for (const [u, v] of eds) {
          const pu = posMap.get(u);
          const pv = posMap.get(v);
          if (!pu || !pv) continue;
          const x1 = pu.x + halfW;
          const y1 = pu.y;
          const x2 = pv.x - halfW - 3;
          const y2 = pv.y;
          const mx = (x1 + x2) / 2;
          const su = stMap[u] || 'unreached';
          const sv = stMap[v] || 'unreached';

          let cls = 'w-async-anim-dag-edge';
          let mark = uid + 'arr';
          if (su === 'failed' || (step.phase === 'cancel' && sv === 'unreached')) {
            cls += ' blocked';
            mark = uid + 'arr-blk';
          } else if (activeEdgeSet.has(u + '->' + v)) {
            cls += ' active';
            mark = uid + 'arr-act';
          } else if ((su === 'started' || su === 'skipped') && (sv === 'started' || sv === 'skipped')) {
            cls += ' done';
            mark = uid + 'arr-done';
          }

          const d = Math.abs(y1 - y2) < 2
            ? 'M ' + x1 + ' ' + y1 + ' L ' + x2 + ' ' + y2
            : 'M ' + x1 + ' ' + y1 + ' C ' + mx + ' ' + y1 + ' ' + mx + ' ' + y2 + ' ' + x2 + ' ' + y2;

          svgEl.appendChild(anim.svg('path', {
            d,
            class: cls,
            'marker-end': 'url(#' + mark + ')'
          }));
        }

        for (const p of pts) {
          const st = stMap[p.id] || 'unreached';
          const g = anim.svg('g', {
            class: 'w-async-anim-dag-node st-' + st + (activeSet.has(p.id) ? ' active' : ''),
            transform: 'translate(' + (p.x - halfW) + ',' + (p.y - boxH / 2) + ')',
            role: 'button',
            tabindex: '0',
            'aria-label': p.id + ' ' + p.name + ' (' + st + ')'
          });
          g.appendChild(anim.svg('title', null, fmt(t.clickFailTip, { p: p.id })));
          g.appendChild(anim.svg('rect', {
            width: boxW,
            height: boxH,
            rx: '10',
            class: 'w-async-anim-dag-box'
          }));
          g.appendChild(anim.svg('text', { x: '10', y: '18', class: 'w-async-anim-dag-id' }, p.id));
          g.appendChild(anim.svg('text', { x: boxW - 10, y: '18', 'text-anchor': 'end', class: 'w-async-anim-dag-st' }, t['st_' + st] || st));
          g.appendChild(anim.svg('text', { x: boxW / 2, y: '38', 'text-anchor': 'middle', class: 'w-async-anim-dag-lbl' }, p.name));
          g.appendChild(anim.svg('text', { x: boxW / 2, y: '54', 'text-anchor': 'middle', class: 'w-async-anim-dag-tag' }, p.tag));
          const toggleNodeFail = () => {
            state.failTarget = p.id;
            state.injectFail = state.injectFail === p.id ? null : p.id;
            rebuild(true);
          };
          g.addEventListener('click', toggleNodeFail);
          g.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              toggleNodeFail();
            }
          });
          svgEl.appendChild(g);
        }

        dagHost.innerHTML = '';
        dagHost.appendChild(svgEl);

        /* Interactive monotonic chips row below SVG */
        chipHost.innerHTML = '';
        for (const p of pts) {
          const st = stMap[p.id] || 'unreached';
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'w-async-anim-dag-chip st-' + st + (state.injectFail === p.id ? ' is-fail-target' : '');
          btn.title = fmt(t.clickFailTip, { p: p.id });
          btn.innerHTML = '<span class="w-async-anim-dot"></span><span>' + ctx.esc(p.id) + ': ' + ctx.esc(t['st_' + st] || st) + '</span>';
          btn.addEventListener('click', () => {
            state.failTarget = p.id;
            state.injectFail = state.injectFail === p.id ? null : p.id;
            rebuild(true);
          });
          chipHost.appendChild(btn);
        }

        const snd = step.soundness || { ok: true };
        soundBadge.className = 'w-async-anim-sound-badge' + (snd.ok ? '' : ' w-async-anim-bad');
        soundBadge.textContent = snd.ok ? t.soundPass : t.soundFail;
      }

      function renderRing(step) {
        const ring = step.ring;
        const sc = scenarioData.syscalls;
        const isWorker = ring.isWorkerPool;

        ringTitle.textContent = isWorker ? t.workerTitle : t.ringTitle;
        ringChip.textContent = isWorker
          ? ring.syscallsSoFar + ' / ' + sc.N + ' sys'
          : '⌈' + sc.N + '/' + sc.Q + '⌉=' + sc.ringSyscalls + ' · now ' + ring.syscallsSoFar;

        const amortText = isWorker
          ? fmt(t.amortWorker, { N: sc.N, Q: sc.Q, R: sc.ringSyscalls })
          : fmt(t.amortFormula, { N: sc.N, Q: sc.Q, R: sc.ringSyscalls, S: sc.reductionPct });

        const maxN = Math.max(1, sc.N);
        const batchPct = Math.round((sc.effectiveSyscalls / maxN) * 100);
        const basePct = 100;

        let html =
          '<div class="w-async-anim-amort">' +
            '<div class="w-async-anim-amort-top">' +
              '<span class="w-async-anim-amort-formula">' + ctx.esc(amortText) + '</span>' +
            '</div>' +
            '<div class="w-async-anim-amort-bars">' +
              '<div class="w-async-anim-bar-row">' +
                '<span class="w-async-anim-bar-lbl">' + ctx.esc(isWorker ? t.beWorker : t.barBatched) + '</span>' +
                '<div class="w-async-anim-bar-track"><div class="w-async-anim-bar-fill ' + (isWorker ? 'w-async-anim-bar-worker' : '') + '" data-role="batched-bar" style="width:' + batchPct + '%"></div></div>' +
                '<span class="w-async-anim-bar-num">' + sc.effectiveSyscalls + ' (' + ring.syscallsSoFar + ')</span>' +
              '</div>' +
              '<div class="w-async-anim-bar-row">' +
                '<span class="w-async-anim-bar-lbl">' + ctx.esc(t.barBlocking) + '</span>' +
                '<div class="w-async-anim-bar-track"><div class="w-async-anim-bar-fill w-async-anim-bar-base" style="width:' + basePct + '%"></div></div>' +
                '<span class="w-async-anim-bar-num">' + sc.N + '</span>' +
              '</div>' +
            '</div>' +
          '</div>';

        html += '<div class="w-async-anim-queues">';
        if (isWorker) {
          html +=
            '<div class="w-async-anim-qblock">' +
              '<div class="w-async-anim-qhead"><span class="w-async-anim-qtitle">' + ctx.esc(t.wqLabel) + '</span>' +
              '<span class="w-async-anim-qptrs">' +
              '<span class="w-async-anim-qptr">' + ctx.esc(t.inFlightLabel) + ': ' + ring.inFlight + '</span>' +
              '<span class="w-async-anim-qptr">' + ctx.esc(t.pendingLabel) + ': ' + ring.pending + '</span>' +
              '</span></div>' +
              '<div class="w-async-anim-slots">' +
              ring.workers.map((w) =>
                '<div class="w-async-anim-slot ' + ctx.esc(w.status) + '">' +
                  '<span class="w-async-anim-slot-idx">T' + w.tid + '</span>' +
                  '<span class="w-async-anim-slot-val">' + ctx.esc(w.label || t.emptySlot) + '</span>' +
                '</div>'
              ).join('') +
              '</div>' +
            '</div>';
        } else {
          const sqH = ring.sqHead % sc.Q;
          const sqT = ring.sqTail % sc.Q;
          const cqH = ring.cqHead % sc.Q;
          const cqT = ring.cqTail % sc.Q;

          const renderSlots = (slots, hIdx, tIdx) => slots.map((sl, i) => {
            const tags = (i === hIdx ? '<span class="w-async-anim-ht">H</span>' : '') +
                         (i === tIdx ? '<span class="w-async-anim-ht w-async-anim-t">T</span>' : '');
            return '<div class="w-async-anim-slot ' + ctx.esc(sl.status) + '">' +
              '<span class="w-async-anim-slot-idx">[' + i + ']</span>' +
              '<span class="w-async-anim-slot-val">' + ctx.esc(sl.label || t.emptySlot) + '</span>' +
              '<div class="w-async-anim-slot-tags">' + tags + '</div>' +
            '</div>';
          }).join('');

          html +=
            '<div class="w-async-anim-qblock">' +
              '<div class="w-async-anim-qhead"><span class="w-async-anim-qtitle">' + ctx.esc(t.sqLabel) + ' (Q=' + sc.Q + ')</span>' +
              '<span class="w-async-anim-qptrs">' +
                '<span class="w-async-anim-qptr">sq_head=' + ring.sqHead + '</span>' +
                '<span class="w-async-anim-qptr">sq_tail=' + ring.sqTail + '</span>' +
                '<span class="w-async-anim-qptr">' + ctx.esc(t.pendingLabel) + '=' + ring.pending + '</span>' +
              '</span></div>' +
              '<div class="w-async-anim-slots">' + renderSlots(ring.sqSlots, sqH, sqT) + '</div>' +
            '</div>' +
            '<div class="w-async-anim-qblock">' +
              '<div class="w-async-anim-qhead"><span class="w-async-anim-qtitle">' + ctx.esc(t.cqLabel) + '</span>' +
              '<span class="w-async-anim-qptrs">' +
                '<span class="w-async-anim-qptr">cq_head=' + ring.cqHead + '</span>' +
                '<span class="w-async-anim-qptr">cq_tail=' + ring.cqTail + '</span>' +
                '<span class="w-async-anim-qptr">' + ctx.esc(t.inFlightLabel) + '=' + ring.inFlight + '</span>' +
              '</span></div>' +
              '<div class="w-async-anim-slots">' + renderSlots(ring.cqSlots, cqH, cqT) + '</div>' +
            '</div>';
        }
        html += '</div>';
        ringHost.innerHTML = html;

        if (!ctx.reducedMotion && anim.tween) {
          const bar = ringHost.querySelector('[data-role="batched-bar"]');
          if (bar) {
            if (tweenStop) tweenStop();
            tweenStop = anim.tween((p) => {
              bar.style.opacity = String(0.65 + 0.35 * p);
            }, 240);
          }
        }
      }

      function renderBytes(step) {
        if (scenarioData.byteGrid.cells !== byteGridCells) {
          byteGridCells = scenarioData.byteGrid.cells;
          bytesCtl = anim.byteGrid(bytesHost, { cells: byteGridCells, cols: 16, baseOffset: 0 });
        }
        bytesCtl.clear(0);
        const b = step.bytes;
        let totalWritten = 0;
        for (const w of b.writes || []) {
          for (let i = 0; i < w.bytes.length; i++) {
            bytesCtl.setByte(w.offset + i, w.bytes[i], w.color);
          }
          totalWritten += w.bytes.length;
        }
        if (b.highlights && b.highlights.length) {
          for (const hl of b.highlights) {
            bytesCtl.highlight([hl.start, hl.end], hl.cls || 'hl');
          }
        }

        if (scenarioData.id === 'wait_all') {
          if (step.phase === 'complete') {
            bytesStatus.className = 'w-async-anim-byte-status ok';
            bytesStatus.textContent = fmt(t.bytesReadDone, { a: b.readBuffers.a, b: b.readBuffers.b });
          } else if (step.phase === 'error') {
            bytesStatus.className = 'w-async-anim-byte-status err';
            bytesStatus.textContent = t.bytesClean;
          } else {
            bytesStatus.className = 'w-async-anim-byte-status clean';
            bytesStatus.textContent = t.bytesSourceRead;
          }
        } else if (step.phase === 'error' && b.committed) {
          bytesStatus.className = 'w-async-anim-byte-status err';
          bytesStatus.textContent = t.bytesPrefixFail;
        } else if (step.phase === 'error' || step.phase === 'cancel' || !b.committed) {
          bytesStatus.className = 'w-async-anim-byte-status ' + (step.phase === 'error' ? 'err' : 'clean');
          bytesStatus.textContent = t.bytesClean;
        } else {
          bytesStatus.className = 'w-async-anim-byte-status ok';
          bytesStatus.textContent = fmt(t.bytesCommitted, { n: totalWritten, off: state.offset.toString(16).padStart(2, '0').toUpperCase() });
        }

        if (b.readBuffers) {
          bytesExtra.innerHTML =
            '<div class="w-async-anim-subbox">' +
              '<div class="w-async-anim-subrow"><span class="w-async-anim-subtag">' + ctx.esc(t.bufALbl) + ':</span>' +
              '<span class="w-async-anim-subval">' + ctx.esc(b.readBuffers.a ? '"' + b.readBuffers.a + '"' : '---') + '</span>' +
              '<span class="w-async-anim-subtag">' + ctx.esc(t.bufBLbl) + ':</span>' +
              '<span class="w-async-anim-subval">' + ctx.esc(b.readBuffers.b ? '"' + b.readBuffers.b + '"' : '---') + '</span></div>' +
            '</div>';
        } else if (b.transcodeStage) {
          const vis = (s) => (s ? s.replace(/\r/g, '\\r').replace(/\n/g, '\\n') : '∅');
          bytesExtra.innerHTML =
            '<div class="w-async-anim-subbox">' +
              '<div class="w-async-anim-subrow"><span class="w-async-anim-subtag">' + ctx.esc(t.tcSrcLbl) + ':</span><span class="w-async-anim-subval">' + ctx.esc(vis(b.transcodeStage.src)) + '</span></div>' +
              '<div class="w-async-anim-subrow"><span class="w-async-anim-subtag">' + ctx.esc(t.tcMidLbl) + ':</span><span class="w-async-anim-subval">' + ctx.esc(vis(b.transcodeStage.mid)) + '</span></div>' +
              '<div class="w-async-anim-subrow"><span class="w-async-anim-subtag">' + ctx.esc(t.tcOutLbl) + ':</span><span class="w-async-anim-subval">' + ctx.esc(vis(b.transcodeStage.out)) + '</span></div>' +
            '</div>';
        } else {
          bytesExtra.innerHTML = '';
        }
      }

      function renderStep(step, idx, len) {
        if (!step) return;
        narrator.className = 'w-async-anim-narrator' +
          (step.phase === 'error' ? ' w-async-anim-st-error' :
           step.phase === 'cancel' ? ' w-async-anim-st-cancel' :
           step.phase === 'complete' ? ' w-async-anim-st-ok' : '');
        nBadge.textContent = t.stepPrefix + ' ' + (idx + 1) + '/' + len;
        nTitle.textContent = step.title;
        nDesc.textContent = step.detail;

        if (scenarioData.code !== lastCode || scenarioData.fileTitle !== lastTitle) {
          lastCode = scenarioData.code;
          lastTitle = scenarioData.fileTitle;
          codeCtl = anim.codePanel(codeHost, scenarioData.code, 'cpp', { title: scenarioData.fileTitle });
        }
        fileChip.textContent = scenarioData.fileTitle;
        codeCtl.setLine(step.codeLines);

        lanesCtl.clear();
        for (const laneId of ['caller', 'op', 'sq', 'kernel', 'cq']) {
          const evs = step.lanes[laneId] || [];
          for (const ev of evs) {
            const isAct = ev.cls && ev.cls.includes('active');
            const clsClean = (ev.cls || '').replace(/\bactive\b/g, '').trim();
            lanesCtl.addEvent(laneId, ev.text, clsClean, isAct);
          }
        }

        renderDag(step);
        renderRing(step);
        renderBytes(step);
      }

      const tl = anim.timeline(scenarioData.steps, {
        intervalMs: 950,
        reducedMotion: !!ctx.reducedMotion,
        onStep: renderStep
      });
      const ctrls = anim.controls(ctrlHost, tl, ctx);

      function rebuild(keepIdx) {
        const scenChanged = state.scenario !== lastScenarioId;
        lastScenarioId = state.scenario;
        scenarioData = buildScenario(Object.assign({}, state, { lang: ctx.lang }));
        syncControlsUI();
        tl.setSteps(scenarioData.steps, keepIdx && !scenChanged);
      }

      /* Bind interactive controls */
      for (const b of scenBtns) {
        const fn = () => {
          state.scenario = b.dataset.scen;
          rebuild(false);
        };
        b.addEventListener('click', fn);
        cleanups.push(() => b.removeEventListener('click', fn));
      }

      for (const b of beBtns) {
        const fn = () => {
          state.backend = b.dataset.be;
          rebuild(true);
        };
        b.addEventListener('click', fn);
        cleanups.push(() => b.removeEventListener('click', fn));
      }

      const onLeft = () => { state.leftStr = inpLeft.value.slice(0, 14); rebuild(true); };
      const onRight = () => { state.rightStr = inpRight.value.slice(0, 14); rebuild(true); };
      const onOff = () => {
        const v = Math.max(0, Math.min(16, Math.floor(Number(inpOff.value) || 0)));
        state.offset = v;
        inpOff.value = String(v);
        rebuild(true);
      };
      const onQ = () => { state.Q = Math.max(1, Math.min(8, Number(inpQ.value) || 4)); rebuild(true); };
      const onN = () => { state.N = Math.max(1, Math.min(16, Number(inpN.value) || 6)); rebuild(true); };
      const onSelFail = () => {
        state.failTarget = selFail.value;
        if (state.injectFail) state.injectFail = state.failTarget;
        rebuild(true);
      };
      const onBtnFail = () => {
        state.injectFail = state.injectFail ? null : state.failTarget;
        rebuild(true);
      };
      const onBtnCancel = () => {
        state.cancelBeforeP2 = !state.cancelBeforeP2;
        rebuild(true);
      };
      const onResetFaults = () => {
        state.injectFail = null;
        state.cancelBeforeP2 = false;
        rebuild(true);
      };

      inpLeft.addEventListener('input', onLeft);
      inpRight.addEventListener('input', onRight);
      inpOff.addEventListener('input', onOff);
      inpQ.addEventListener('input', onQ);
      inpN.addEventListener('input', onN);
      selFail.addEventListener('change', onSelFail);
      btnFail.addEventListener('click', onBtnFail);
      btnCancel.addEventListener('click', onBtnCancel);
      btnResetFaults.addEventListener('click', onResetFaults);

      cleanups.push(
        () => inpLeft.removeEventListener('input', onLeft),
        () => inpRight.removeEventListener('input', onRight),
        () => inpOff.removeEventListener('input', onOff),
        () => inpQ.removeEventListener('input', onQ),
        () => inpN.removeEventListener('input', onN),
        () => selFail.removeEventListener('change', onSelFail),
        () => btnFail.removeEventListener('click', onBtnFail),
        () => btnCancel.removeEventListener('click', onBtnCancel),
        () => btnResetFaults.removeEventListener('click', onResetFaults)
      );

      syncControlsUI();
      renderStep(scenarioData.steps[0], 0, scenarioData.steps.length);

      return {
        destroy() {
          if (tweenStop) { tweenStop(); tweenStop = null; }
          tl.destroy();
          ctrls.destroy();
          for (const fn of cleanups) fn();
          cleanups.length = 0;
          el.innerHTML = '';
        }
      };
    }
  });
})();
