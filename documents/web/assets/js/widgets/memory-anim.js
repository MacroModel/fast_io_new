/* =========================================================================
   memory-anim widget: Byte-level interactive animation of fast_io RAM buffer
   pointers (begin / curr / end), syscall flushes, positioned cursor
   invariance (pprint), bounded region trapping (rprint + atomic_record),
   and input buffer scanning (scan / pscan / rscan).
   ========================================================================= */
(function () {
  'use strict';

  const root = typeof window !== 'undefined' ? window : globalThis;
  const FIO = (root.FIO = root.FIO || {});
  FIO.widgets = FIO.widgets || {};
  if (typeof FIO.widget !== 'function') {
    FIO.widget = function (name, def) { FIO.widgets[name] = def; };
  }

  const MODES = ['print-buffered', 'print-unbuffered', 'pprint', 'rprint', 'scan'];
  const ANCHORS = ['beg', 'cur', 'end'];
  const SCAN_MODELS = ['stream', 'pscan', 'rscan'];

  const MODE_DEFAULTS = {
    'print-buffered': { value: 'FAST_IO=12345', bufSize: 8, offset: 0, anchor: 'beg', atomicRecord: true, scanModel: 'stream' },
    'print-unbuffered': { value: 'VAL=429', bufSize: 6, offset: 0, anchor: 'beg', atomicRecord: true, scanModel: 'stream' },
    pprint: { value: 'PATCH', bufSize: 16, offset: 10, anchor: 'beg', atomicRecord: true, scanModel: 'stream' },
    rprint: { value: 'DATA=98765', bufSize: 16, offset: 8, anchor: 'beg', atomicRecord: true, scanModel: 'stream' },
    scan: { value: '  429 next', bufSize: 16, offset: 0, anchor: 'beg', atomicRecord: true, scanModel: 'stream' }
  };

  const S = {
    'zh-CN': {
      modeLbl: '模式',
      mBuf: 'print (缓冲)',
      mUnbuf: 'print (无缓冲)',
      mPprint: 'pprint (定位)',
      mRprint: 'rprint (区域)',
      mScan: 'scan (解析)',
      valLbl: '载荷 / 输入',
      bufCapLbl: '缓冲区大小',
      stackCapLbl: '栈保留上限',
      regCapLbl: '区域容量 region_size',
      winCapLbl: '窗口容量',
      anchorLbl: '锚点 anchor', ancBeg: 'mnp::beg', ancCur: 'mnp::cur', ancEnd: 'mnp::end',
      offLbl: '偏移 offset',
      atomicLbl: 'mnp::tx::atomic_record',
      scanSubLbl: '扫描模型',
      scStream: 'S · scan',
      scPscan: 'P · pscan',
      scRscan: 'R · rscan',
      ramTitleBuf: 'RAM 输出缓冲区 [obuffer_begin, obuffer_curr, obuffer_end)',
      ramTitleStack: '栈保留缓冲区 stack_buf (print_reserve_define)',
      ramTitleStage: '离域原子暂存缓冲 / 边界预检 (off-region stage)',
      ramTitleIn: '输入缓冲区 [ibuffer_begin, ibuffer_curr, ibuffer_end)',
      diskTitleFile: '目标文件字节 (POSIX fd / 磁盘视图)',
      diskTitleReg: '有界目标区域 oregion_view [0, region_size)',
      diskTitleSrc: '源文件 / 区域存储与游标视图',
      ptrBegin: 'begin',
      ptrCurr: 'curr',
      ptrEnd: 'end',
      deltaLbl: 'curr - begin',
      sigmaLbl: '流游标 σ',
      sigmaLocked: '游标不变!',
      sigmaNA: '无流游标 (R)',
      flushLbl: '刷新 / 系统调用',
      retLbl: '结果 / 状态',
      targetVarLbl: '目标变量 x (int32 LE)',
      codeTitle: '对应 C++26 执行路径',
      okDone: '完成',
      errNegOff: '抛出 parse_code::invalid (offset < 0)',
      errEndPos: '抛出 fast_io::error (Invalid argument: end > 0)',
      errOvf: '抛出 parse_code::overflow',
      errInvalid: '抛出 parse_code::invalid',
      errEof: '抛出 parse_code::end_of_file',
      nar: {
        init_buf: ['初始化 obuf_file', '惰性分配前 obuffer_begin == obuffer_curr == obuffer_end == nullptr（0 堆分配，0 系统调用）。'],
        alloc_buf: ['分配 RAM 缓冲区', '首次格式化按 traits::output_buffer_size ({cap} B) 分配 put 区，obuffer_curr = obuffer_begin。'],
        write_cell: ['写入 RAM 字节 *curr++', '将字节 {ch} (0x{hex}) 写入 obuffer[curr]，curr - begin = {delta} / {cap}；磁盘 σ 仍为 {sigma}（零系统调用）。'],
        flush_full: ['缓冲区满 (curr == end) → write 系统调用', '触发 write_all_overflow_define 批量刷新 {n} B 至磁盘；σ 推进到 {sigma}，curr 重置为 begin（curr - begin = 0）。'],
        flush_end: ['显式刷新 / 析构刷新尾部', 'output_stream_buffer_flush 将剩余 {n} B 写入磁盘；σ = {sigma}，curr - begin = 0，共 {flushes} 次刷新。'],
        init_unbuf: ['无缓冲设备直写路径', 'native_file 不具备 obuffer，print_freestanding 在栈上构建小型 stack_buf[{cap}]。'],
        write_stack: ['栈上格式化 *curr++', 'print_reserve_define 将 {ch} (0x{hex}) 写入栈缓冲位置 {idx}，尚未触发系统调用。'],
        flush_unbuf: ['立即触发 write 系统调用', '栈块写满或记录完成，立即调用 write(fd, stack_buf, {n})；σ 推进至 {sigma}，不保留任何堆缓冲。'],
        init_pprint: ['定位写入准备 (anchor={anc}, offset={rawOff} → abs {abs})', '当前底层流游标 σ = {sigma}。pprint 使用绝对位置 {off}，绝不触碰 σ。'],
        neg_off_err: ['前置检查拦截负偏移', 'resolved offset = {off} < 0 在发起任何系统调用前抛出 parse_code::invalid；0 字节写入，σ 保持 {sigma}。'],
        end_pos_err: ['前置检查拦截正数 mnp::end', 'Region 不允许正数 end 偏移 (mnp::end({rawOff}))，立即抛出 fast_io::error (Invalid argument)；0 脏字节。'],
        pwrite_syscall: ['发起 pwrite 系统调用', 'pwrite(fd, stack_buf, {n}, {off}) 更新 [{off}, {end})；返回 {end}，流游标 σ 仍严格等于 {sigma}！'],
        init_rprint: ['有界区域检查 [0, {cap}) (anchor={anc}, offset={rawOff} → abs {abs})', 'oregion_view 无 curr_ptr，起始绝对位置 = {off}，剩余可用空间 {avail} B。'],
        check_bounds_ok: ['静态/动态边界证明通过', '所需 {n} B ≤ 可用 {avail} B；直接零拷贝写入目标区域（0 系统调用）。'],
        check_bounds_fail: ['atomic_record 越界预检触发', '所需 {n} B > 可用 {avail} B。先在离域暂存或边界检查处拦截，不污染目标一字节。'],
        rwrite_cell: ['直接写入目标区域', '将 {ch} (0x{hex}) 写入 reg[{pos}]；offset 推进至 {nextPos}。'],
        rwrite_dirty: ['无原子护栏：前缀截断写入', 'bounded_region_output_sink 将 {ch} 写入 reg[{pos}]，直至抵达 region_size={cap} 边界陷阱！'],
        abort_atomic: ['atomic_record 原子中止 (0 脏字节)', '抛出 parse_code::overflow；由于未提交任何部分前缀，目标区域 0 字节被污染！'],
        abort_raw: ['到达区域边界陷阱 ({dirty} B 已写入)', '到达 region_size={cap} 后置位 overflowed 并抛出 parse_code::overflow（前 {dirty} B 已写入目标）。'],
        init_scan: ['加载输入缓冲区 [{begin}, {end})', '从源读取最多 {cap} B 窗口至 [ibuffer_begin, ibuffer_end)；当前可扫字节 {avail} B。'],
        parse_skip: ['跳过前导空白', '位置 {pos} 为空白字符 (0x{hex})，ibuffer_curr 前进至 {curr}（已消费 {consumed} B）。'],
        parse_digit: ['状态机解析数字字符', '消费字符 {ch} (0x{hex})，累加值更新为 {acc}；ibuffer_curr - begin = {curr}。'],
        parse_fail: ['解析失败提前终止', '在消费 {consumed} B 后遇到无效字符或 EOF，抛出 {err}；ibuffer_curr 停留在失败边界。'],
        materialize: ['物化目标变量并锁定精确偏移', '在非数字定界符处停止（不吞掉定界符），目标 x = {val}，仅消费 {consumed} B（next_off = {nextOff}）。']
      }
    },
    'zh-TW': {
      modeLbl: '模式',
      mBuf: 'print (緩衝)',
      mUnbuf: 'print (無緩衝)',
      mPprint: 'pprint (定位)',
      mRprint: 'rprint (區域)',
      mScan: 'scan (解析)',
      valLbl: '載荷 / 輸入',
      bufCapLbl: '緩衝區大小',
      stackCapLbl: '堆疊保留上限',
      regCapLbl: '區域容量 region_size',
      winCapLbl: '視窗容量',
      anchorLbl: '錨點 anchor', ancBeg: 'mnp::beg', ancCur: 'mnp::cur', ancEnd: 'mnp::end',
      offLbl: '位移 offset',
      atomicLbl: 'mnp::tx::atomic_record',
      scanSubLbl: '掃描模型',
      scStream: 'S · scan',
      scPscan: 'P · pscan',
      scRscan: 'R · rscan',
      ramTitleBuf: 'RAM 輸出緩衝區 [obuffer_begin, obuffer_curr, obuffer_end)',
      ramTitleStack: '堆疊保留緩衝區 stack_buf (print_reserve_define)',
      ramTitleStage: '離域原子暫存緩衝 / 邊界預檢 (off-region stage)',
      ramTitleIn: '輸入緩衝區 [ibuffer_begin, ibuffer_curr, ibuffer_end)',
      diskTitleFile: '目標檔案位元組 (POSIX fd / 磁碟視圖)',
      diskTitleReg: '有界目標區域 oregion_view [0, region_size)',
      diskTitleSrc: '來源檔案 / 區域記憶體與游標視圖',
      ptrBegin: 'begin',
      ptrCurr: 'curr',
      ptrEnd: 'end',
      deltaLbl: 'curr - begin',
      sigmaLbl: '串流游標 σ',
      sigmaLocked: '游標不變!',
      sigmaNA: '無串流游標 (R)',
      flushLbl: '刷新 / 系統呼叫',
      retLbl: '結果 / 狀態',
      targetVarLbl: '目標變數 x (int32 LE)',
      codeTitle: '對應 C++26 執行路徑',
      okDone: '完成',
      errNegOff: '拋出 parse_code::invalid (offset < 0)',
      errEndPos: '拋出 fast_io::error (Invalid argument: end > 0)',
      errOvf: '拋出 parse_code::overflow',
      errInvalid: '拋出 parse_code::invalid',
      errEof: '拋出 parse_code::end_of_file',
      nar: {
        init_buf: ['初始化 obuf_file', '惰性配置前 obuffer_begin == obuffer_curr == obuffer_end == nullptr（0 堆積配置，0 系統呼叫）。'],
        alloc_buf: ['配置 RAM 緩衝區', '首次格式化依 traits::output_buffer_size ({cap} B) 配置 put 區，obuffer_curr = obuffer_begin。'],
        write_cell: ['寫入 RAM 位元組 *curr++', '將位元組 {ch} (0x{hex}) 寫入 obuffer[curr]，curr - begin = {delta} / {cap}；磁碟 σ 仍為 {sigma}（零系統呼叫）。'],
        flush_full: ['緩衝區滿 (curr == end) → write 系統呼叫', '觸發 write_all_overflow_define 批次刷新 {n} B 至磁碟；σ 推進至 {sigma}，curr 重設為 begin（curr - begin = 0）。'],
        flush_end: ['顯式刷新 / 解構刷新尾部', 'output_stream_buffer_flush 將剩餘 {n} B 寫入磁碟；σ = {sigma}，curr - begin = 0，共 {flushes} 次刷新。'],
        init_unbuf: ['無緩衝裝置直寫路徑', 'native_file 不具備 obuffer，print_freestanding 在堆疊上建立小型 stack_buf[{cap}]。'],
        write_stack: ['堆疊格式化 *curr++', 'print_reserve_define 將 {ch} (0x{hex}) 寫入堆疊緩衝位置 {idx}，尚未觸發系統呼叫。'],
        flush_unbuf: ['立即觸發 write 系統呼叫', '堆疊區塊寫滿或記錄完成，立即呼叫 write(fd, stack_buf, {n})；σ 推進至 {sigma}，不保留任何堆積緩衝。'],
        init_pprint: ['定位寫入準備 (anchor={anc}, offset={rawOff} → abs {abs})', '目前底層串流游標 σ = {sigma}。pprint 使用絕對位置 {off}，絕不觸碰 σ。'],
        neg_off_err: ['前置檢查攔截負位移', 'resolved offset = {off} < 0 在發起任何系統呼叫前拋出 parse_code::invalid；0 位元組寫入，σ 維持 {sigma}。'],
        end_pos_err: ['前置檢查攔截正數 mnp::end', 'Region 不允許正數 end 位移 (mnp::end({rawOff}))，立即拋出 fast_io::error (Invalid argument)；0 髒位元組。'],
        pwrite_syscall: ['發起 pwrite 系統呼叫', 'pwrite(fd, stack_buf, {n}, {off}) 更新 [{off}, {end})；回傳 {end}，串流游標 σ 仍嚴格等於 {sigma}！'],
        init_rprint: ['有界區域檢查 [0, {cap}) (anchor={anc}, offset={rawOff} → abs {abs})', 'oregion_view 無 curr_ptr，起始絕對位置 = {off}，剩餘可用空間 {avail} B。'],
        check_bounds_ok: ['靜態/動態邊界證明通過', '所需 {n} B ≤ 可用 {avail} B；直接零拷貝寫入目標區域（0 系統呼叫）。'],
        check_bounds_fail: ['atomic_record 越界預檢觸發', '所需 {n} B > 可用 {avail} B。先在離域暫存或邊界檢查處攔截，不污染目標任何一位元組。'],
        rwrite_cell: ['直接寫入目標區域', '將 {ch} (0x{hex}) 寫入 reg[{pos}]；offset 推進至 {nextPos}。'],
        rwrite_dirty: ['無原子護欄：前綴截斷寫入', 'bounded_region_output_sink 將 {ch} 寫入 reg[{pos}]，直至抵達 region_size={cap} 邊界陷阱！'],
        abort_atomic: ['atomic_record 原子中止 (0 髒位元組)', '拋出 parse_code::overflow；由於未提交任何部分前綴，目標區域 0 位元組被污染！'],
        abort_raw: ['到達區域邊界陷阱 ({dirty} B 已寫入)', '到達 region_size={cap} 後設定 overflowed 並拋出 parse_code::overflow（前 {dirty} B 已寫入目標）。'],
        init_scan: ['載入輸入緩衝區 [{begin}, {end})', '從來源讀取最多 {cap} B 視窗至 [ibuffer_begin, ibuffer_end)；目前可掃位元組 {avail} B。'],
        parse_skip: ['跳過前導空白', '位置 {pos} 為空白字元 (0x{hex})，ibuffer_curr 前進至 {curr}（已消費 {consumed} B）。'],
        parse_digit: ['狀態機解析數字字元', '消費字元 {ch} (0x{hex})，累加值更新為 {acc}；ibuffer_curr - begin = {curr}。'],
        parse_fail: ['解析失敗提前終止', '在消費 {consumed} B 後遇到無效字元或 EOF，拋出 {err}；ibuffer_curr 停留在失敗邊界。'],
        materialize: ['物化目標變數並鎖定精確位移', '在非數字定界符處停止（不消耗定界符），目標 x = {val}，僅消費 {consumed} B（next_off = {nextOff}）。']
      }
    },
    en: {
      modeLbl: 'Mode',
      mBuf: 'print (buffered)',
      mUnbuf: 'print (unbuffered)',
      mPprint: 'pprint (positioned)',
      mRprint: 'rprint (region)',
      mScan: 'scan (input)',
      valLbl: 'Payload / Input',
      bufCapLbl: 'Buffer Size',
      stackCapLbl: 'Stack Reserve Cap',
      regCapLbl: 'Region Size',
      winCapLbl: 'Window Size',
      anchorLbl: 'Anchor', ancBeg: 'mnp::beg', ancCur: 'mnp::cur', ancEnd: 'mnp::end',
      offLbl: 'Offset',
      atomicLbl: 'mnp::tx::atomic_record',
      scanSubLbl: 'Scan Model',
      scStream: 'S · scan',
      scPscan: 'P · pscan',
      scRscan: 'R · rscan',
      ramTitleBuf: 'RAM Output Buffer [obuffer_begin, obuffer_curr, obuffer_end)',
      ramTitleStack: 'Stack Reserve Buffer stack_buf (print_reserve_define)',
      ramTitleStage: 'Off-Region Staging / Bounds Guard',
      ramTitleIn: 'Input Buffer [ibuffer_begin, ibuffer_curr, ibuffer_end)',
      diskTitleFile: 'Target File Bytes (POSIX fd / Disk View)',
      diskTitleReg: 'Bounded Target Region oregion_view [0, region_size)',
      diskTitleSrc: 'Backing File / Region Storage & Cursor View',
      ptrBegin: 'begin',
      ptrCurr: 'curr',
      ptrEnd: 'end',
      deltaLbl: 'curr - begin',
      sigmaLbl: 'Stream cursor σ',
      sigmaLocked: 'Invariant!',
      sigmaNA: 'No stream cursor (R)',
      flushLbl: 'Flushes / Syscalls',
      retLbl: 'Outcome / Value',
      targetVarLbl: 'Parsed Target x (int32 LE)',
      codeTitle: 'Synchronized C++26 Execution Path',
      okDone: 'Succeeded',
      errNegOff: 'Throws parse_code::invalid (offset < 0)',
      errEndPos: 'Throws fast_io::error (Invalid argument: end > 0)',
      errOvf: 'Throws parse_code::overflow',
      errInvalid: 'Throws parse_code::invalid',
      errEof: 'Throws parse_code::end_of_file',
      nar: {
        init_buf: ['Initialize obuf_file', 'Before the first write, obuffer_begin == obuffer_curr == obuffer_end == nullptr (0 heap allocs, 0 syscalls).'],
        alloc_buf: ['Allocate RAM Put Area', 'First write allocates {cap} B per traits::output_buffer_size and sets obuffer_curr = obuffer_begin.'],
        write_cell: ['Format Byte into RAM *curr++', 'Store {ch} (0x{hex}) at obuffer[curr]; curr - begin = {delta} / {cap}. Disk cursor σ remains {sigma} (0 syscalls).'],
        flush_full: ['Buffer Full (curr == end) → write() Syscall', 'write_all_overflow_define flushes {n} B to disk; σ advances to {sigma}, curr resets to begin (curr - begin = 0).'],
        flush_end: ['Explicit / Destructor Tail Flush', 'output_stream_buffer_flush writes remaining {n} B to disk; σ = {sigma}, curr - begin = 0 ({flushes} total flushes).'],
        init_unbuf: ['Unbuffered Device Fast Path', 'native_file exposes no obuffer; print_freestanding allocates a tiny stack_buf[{cap}] reserve area.'],
        write_stack: ['Format into Stack Reserve *curr++', 'print_reserve_define emits {ch} (0x{hex}) into stack_buf[{idx}] without a syscall yet.'],
        flush_unbuf: ['Immediate write() Syscall', 'Chunk or record completes -> immediate write(fd, stack_buf, {n}); σ advances to {sigma} with 0 retained RAM buffer.'],
        init_pprint: ['Positioned Write Setup (anchor={anc}, offset={rawOff} → abs {abs})', 'Underlying stream cursor σ is {sigma}. pprint targets resolved offset {off} and never touches σ.'],
        neg_off_err: ['Pre-Syscall Negative Offset Trap', 'resolved offset = {off} < 0 throws parse_code::invalid before any syscall; 0 bytes written and σ stays {sigma}.'],
        end_pos_err: ['Pre-Write Positive End Offset Trap', 'Region rejects positive mnp::end({rawOff}), throwing fast_io::error (Invalid argument) with 0 dirty bytes.'],
        pwrite_syscall: ['Issue pwrite() Syscall', 'pwrite(fd, stack_buf, {n}, {off}) updates [{off}, {end}); returns {end} while σ remains strictly {sigma}!'],
        init_rprint: ['Bounded Region Check [0, {cap}) (anchor={anc}, offset={rawOff} → abs {abs})', 'oregion_view has no curr_ptr; resolved offset = {off} leaves {avail} B available.'],
        check_bounds_ok: ['Bounds Proof Succeeded', 'Required {n} B ≤ {avail} B available; emitting zero-copy directly into target memory (0 syscalls).'],
        check_bounds_fail: ['atomic_record Pre-Write Guard Triggered', 'Required {n} B > {avail} B available; staging/checking off-region preserves 0 dirty target bytes.'],
        rwrite_cell: ['Write Directly to Target Region', 'Store {ch} (0x{hex}) into reg[{pos}]; offset advances to {nextPos}.'],
        rwrite_dirty: ['Unwrapped Trap: Clamped Prefix Written', 'bounded_region_output_sink copies {ch} into reg[{pos}] until hitting the region_size={cap} fence!'],
        abort_atomic: ['Atomic Rollback (0 Dirty Bytes)', 'Throws parse_code::overflow; target region retains all initial "#" bytes with 0 partial corruption!'],
        abort_raw: ['Hit Region Boundary Trap ({dirty} Dirty Bytes)', 'Reached region_size={cap}, latched overflowed=true, and threw parse_code::overflow after writing {dirty} prefix bytes.'],
        init_scan: ['Populate Input Buffer [{begin}, {end})', 'Prefetch up to {cap} B into [ibuffer_begin, ibuffer_end); {avail} B available to parse.'],
        parse_skip: ['Skip Leading Whitespace', 'Byte at {pos} is C-space (0x{hex}); ibuffer_curr advances to {curr} (consumed {consumed} B).'],
        parse_digit: ['Parse Digit into Accumulator', 'Consume {ch} (0x{hex}); accumulator = {acc}, ibuffer_curr - begin = {curr}.'],
        parse_fail: ['Parse Error / EOF', 'Stopped after consuming {consumed} B and threw {err}; ibuffer_curr stays at the failure boundary.'],
        materialize: ['Materialize Target & Exact Consumed Offset', 'Stop at delimiter without consuming it: x = {val}, consumed = {consumed} B (next_off = {nextOff}).']
      }
    },
    ja: {
      modeLbl: 'モード',
      mBuf: 'print (バッファ有)',
      mUnbuf: 'print (バッファ無)',
      mPprint: 'pprint (位置指定)',
      mRprint: 'rprint (領域)',
      mScan: 'scan (入力)',
      valLbl: 'ペイロード / 入力',
      bufCapLbl: 'バッファサイズ',
      stackCapLbl: 'スタック予約上限',
      regCapLbl: '領域サイズ region_size',
      winCapLbl: 'ウィンドウサイズ',
      anchorLbl: 'アンカー', ancBeg: 'mnp::beg', ancCur: 'mnp::cur', ancEnd: 'mnp::end',
      offLbl: 'オフセット',
      atomicLbl: 'mnp::tx::atomic_record',
      scanSubLbl: 'スキャンモデル',
      scStream: 'S · scan',
      scPscan: 'P · pscan',
      scRscan: 'R · rscan',
      ramTitleBuf: 'RAM 出力バッファ [obuffer_begin, obuffer_curr, obuffer_end)',
      ramTitleStack: 'スタック予約バッファ stack_buf (print_reserve_define)',
      ramTitleStage: '領域外ステージング / 境界ガード',
      ramTitleIn: '入力バッファ [ibuffer_begin, ibuffer_curr, ibuffer_end)',
      diskTitleFile: '出力先ファイルバイト列 (POSIX fd / ディスク)',
      diskTitleReg: '有界ターゲット領域 oregion_view [0, region_size)',
      diskTitleSrc: 'ソースファイル / 領域メモリとカーソル',
      ptrBegin: 'begin',
      ptrCurr: 'curr',
      ptrEnd: 'end',
      deltaLbl: 'curr - begin',
      sigmaLbl: 'ストリームカーソル σ',
      sigmaLocked: '不変!',
      sigmaNA: 'カーソル無 (R)',
      flushLbl: 'フラッシュ / Syscall',
      retLbl: '結果 / 状態',
      targetVarLbl: '格納先変数 x (int32 LE)',
      codeTitle: '同期 C++26 実行パス',
      okDone: '成功',
      errNegOff: 'parse_code::invalid 送出 (offset < 0)',
      errEndPos: 'fast_io::error 送出 (Invalid argument: end > 0)',
      errOvf: 'parse_code::overflow 送出',
      errInvalid: 'parse_code::invalid 送出',
      errEof: 'parse_code::end_of_file 送出',
      nar: {
        init_buf: ['obuf_file 初期化', '初回書き込み前は obuffer_begin == obuffer_curr == obuffer_end == nullptr（ヒープ確保 0、syscall 0）。'],
        alloc_buf: ['RAM バッファ確保', '初回出力時に traits::output_buffer_size ({cap} B) を確保し obuffer_curr = obuffer_begin。'],
        write_cell: ['RAM へ *curr++ 書き込み', '{ch} (0x{hex}) を obuffer[curr] へ格納。curr - begin = {delta} / {cap}。ディスクの σ={sigma} は不変。'],
        flush_full: ['満杯 (curr == end) → write() 発行', 'write_all_overflow_define が {n} B をディスクへフラッシュ。σ は {sigma} へ進み curr は begin に戻る。'],
        flush_end: ['明示 / デストラクタ末尾フラッシュ', 'output_stream_buffer_flush が残り {n} B を書き出し。σ={sigma}、curr - begin=0（計 {flushes} 回）。'],
        init_unbuf: ['非バッファデバイス直書き経路', 'native_file は obuffer を持たず、stack_buf[{cap}] をスタック上に用意します。'],
        write_stack: ['スタック予約領域へ *curr++', 'print_reserve_define が {ch} (0x{hex}) を stack_buf[{idx}] へ格納（まだ syscall なし）。'],
        flush_unbuf: ['即時 write() システムコール', 'チャンク/レコード完了で即座に write(fd, stack_buf, {n}) を実行し σ={sigma} へ前進。'],
        init_pprint: ['位置指定書き込み準備 (anchor={anc}, offset={rawOff} → abs {abs})', '基盤ストリームのカーソル σ={sigma}。pprint は解決後オフセット {off} を使い σ に一切触れません。'],
        neg_off_err: ['負のオフセットを事前検証で拒否', '解決後 offset={off} < 0 のため syscall 前に parse_code::invalid を送出。σ={sigma} は不変。'],
        end_pos_err: ['正の mnp::end オフセット拒否', 'Region は正の mnp::end({rawOff}) を拒否し fast_io::error (Invalid argument) を送出（汚染 0 B）。'],
        pwrite_syscall: ['pwrite() システムコール実行', 'pwrite(fd, stack_buf, {n}, {off}) が [{off}, {end}) を更新。返り値 {end}、σ は厳密に {sigma} のまま！'],
        init_rprint: ['有界領域チェック [0, {cap}) (anchor={anc}, offset={rawOff} → abs {abs})', 'oregion_view は curr_ptr を持たず、解決後 offset={off} から残り {avail} B が利用可能。'],
        check_bounds_ok: ['境界検証に合格', '必要 {n} B ≤ 空き {avail} B。ターゲットメモリへゼロコピー直書き（syscall 0）。'],
        check_bounds_fail: ['atomic_record 境界ガード発動', '必要 {n} B > 空き {avail} B。領域外チェックで即中断しターゲットを 1 バイトも汚しません。'],
        rwrite_cell: ['ターゲット領域へ直接書き込み', '{ch} (0x{hex}) を reg[{pos}] へ書き込み、オフセットは {nextPos} へ。'],
        rwrite_dirty: ['ガード無：プレフィックス切り詰め書き込み', 'bounded_region_output_sink が region_size={cap} 境界に達するまで reg[{pos}] へ書き込みます。'],
        abort_atomic: ['アトミックロールバック (汚染 0 B)', 'parse_code::overflow を送出。ターゲット領域は初期 "#" のまま 0 バイト汚染！'],
        abort_raw: ['領域境界トラップ到達 (汚染 {dirty} B)', 'region_size={cap} に達し overflowed=true で parse_code::overflow を送出（{dirty} B 書き込み済）。'],
        init_scan: ['入力バッファ読込 [{begin}, {end})', '最大 {cap} B を [ibuffer_begin, ibuffer_end) へ先読み（読取可能 {avail} B）。'],
        parse_skip: ['先頭空白をスキップ', '位置 {pos} の空白 (0x{hex}) を読み飛ばし ibuffer_curr={curr}（消費 {consumed} B）。'],
        parse_digit: ['数字文字を状態機械で解析', '{ch} (0x{hex}) を消費して累積値 {acc}、ibuffer_curr - begin = {curr}。'],
        parse_fail: ['解析エラー / EOF', '{consumed} B 消費後に {err} を送出して停止。ibuffer_curr は失敗位置で停止。'],
        materialize: ['ターゲット変数へ実体化・正確オフセット確定', '区切り文字は消費せず停止：x = {val}、消費 = {consumed} B（next_off = {nextOff}）。']
      }
    },
    de: {
      modeLbl: 'Modus',
      mBuf: 'print (gepuffert)',
      mUnbuf: 'print (ungepuffert)',
      mPprint: 'pprint (positioniert)',
      mRprint: 'rprint (Region)',
      mScan: 'scan (Eingabe)',
      valLbl: 'Nutzlast / Eingabe',
      bufCapLbl: 'Puffergröße',
      stackCapLbl: 'Stack-Limit',
      regCapLbl: 'Regionsgröße',
      winCapLbl: 'Fenstergröße',
      anchorLbl: 'Anker', ancBeg: 'mnp::beg', ancCur: 'mnp::cur', ancEnd: 'mnp::end',
      offLbl: 'Offset',
      atomicLbl: 'mnp::tx::atomic_record',
      scanSubLbl: 'Scan-Modell',
      scStream: 'S · scan',
      scPscan: 'P · pscan',
      scRscan: 'R · rscan',
      ramTitleBuf: 'RAM-Ausgabepuffer [obuffer_begin, obuffer_curr, obuffer_end)',
      ramTitleStack: 'Stack-Reservepuffer stack_buf (print_reserve_define)',
      ramTitleStage: 'Off-Region-Staging / Grenzprüfung',
      ramTitleIn: 'Eingabepuffer [ibuffer_begin, ibuffer_curr, ibuffer_end)',
      diskTitleFile: 'Zieldatei-Bytes (POSIX fd / Datenträger)',
      diskTitleReg: 'Begrenzte Zielregion oregion_view [0, region_size)',
      diskTitleSrc: 'Quelldatei / Regionsspeicher & Cursor',
      ptrBegin: 'begin',
      ptrCurr: 'curr',
      ptrEnd: 'end',
      deltaLbl: 'curr - begin',
      sigmaLbl: 'Stream-Cursor σ',
      sigmaLocked: 'Invariant!',
      sigmaNA: 'Kein Stream-Cursor (R)',
      flushLbl: 'Flushes / Syscalls',
      retLbl: 'Ergebnis / Status',
      targetVarLbl: 'Zielvariable x (int32 LE)',
      codeTitle: 'Synchroner C++26-Ausführungspfad',
      okDone: 'Erfolgreich',
      errNegOff: 'Wirft parse_code::invalid (offset < 0)',
      errEndPos: 'Wirft fast_io::error (Invalid argument: end > 0)',
      errOvf: 'Wirft parse_code::overflow',
      errInvalid: 'Wirft parse_code::invalid',
      errEof: 'Wirft parse_code::end_of_file',
      nar: {
        init_buf: ['obuf_file initialisieren', 'Vor dem ersten Schreiben gilt obuffer_begin == obuffer_curr == obuffer_end == nullptr (0 Heap-Alloks, 0 Syscalls).'],
        alloc_buf: ['RAM-Puffer allokieren', 'Erste Ausgabe allokiert {cap} B gemäß traits::output_buffer_size und setzt obuffer_curr = obuffer_begin.'],
        write_cell: ['Byte in RAM *curr++ schreiben', 'Schreibe {ch} (0x{hex}) an obuffer[curr]; curr - begin = {delta} / {cap}. Datei-Cursor σ bleibt {sigma} (0 Syscalls).'],
        flush_full: ['Puffer voll (curr == end) → write()-Syscall', 'write_all_overflow_define flusht {n} B auf Disk; σ rückt auf {sigma} vor, curr springt zurück auf begin.'],
        flush_end: ['Expliziter / Destruktor-Flush am Ende', 'output_stream_buffer_flush schreibt restliche {n} B; σ={sigma}, curr - begin=0 ({flushes} Flushes gesamt).'],
        init_unbuf: ['Ungepufferter Direktpfad', 'native_file besitzt keinen obuffer; print_freestanding nutzt kleinen Stack-Puffer stack_buf[{cap}].'],
        write_stack: ['In Stack-Reserve *curr++ formatieren', 'print_reserve_define schreibt {ch} (0x{hex}) in stack_buf[{idx}] ohne Syscall.'],
        flush_unbuf: ['Sofortiger write()-Syscall', 'Block/Datensatz vollständig → write(fd, stack_buf, {n}); σ rückt auf {sigma} vor, 0 RAM-Puffer behalten.'],
        init_pprint: ['Positioniertes Schreiben (anchor={anc}, offset={rawOff} → abs {abs})', 'Stream-Cursor σ ist {sigma}. pprint nutzt aufgelösten Offset {off} und tastet σ niemals an.'],
        neg_off_err: ['Negativer Offset vor Syscall abgefangen', 'aufgelöster Offset={off} < 0 wirft parse_code::invalid vor jedem Syscall; 0 Bytes geschrieben, σ bleibt {sigma}.'],
        end_pos_err: ['Positives mnp::end in Region abgelehnt', 'Region lehnt positives mnp::end({rawOff}) ab und wirft fast_io::error (Invalid argument); 0 schmutzige Bytes.'],
        pwrite_syscall: ['pwrite()-Syscall ausführen', 'pwrite(fd, stack_buf, {n}, {off}) aktualisiert [{off}, {end}); liefert {end} zurück, σ bleibt exakt {sigma}!'],
        init_rprint: ['Begrenzte Region prüfen [0, {cap}) (anchor={anc}, offset={rawOff} → abs {abs})', 'oregion_view hat keinen curr_ptr; ab aufgelöstem offset={off} stehen {avail} B zur Verfügung.'],
        check_bounds_ok: ['Grenzprüfung bestanden', 'Benötigt {n} B ≤ {avail} B verfügbar; Zero-Copy direkt in Zielregion (0 Syscalls).'],
        check_bounds_fail: ['atomic_record-Wächter ausgelöst', 'Benötigt {n} B > {avail} B verfügbar; Abbruch vor Zielmutation garantiert 0 schmutzige Bytes.'],
        rwrite_cell: ['Direkt in Zielregion schreiben', 'Schreibe {ch} (0x{hex}) nach reg[{pos}]; Offset rückt auf {nextPos}.'],
        rwrite_dirty: ['Ohne Atomar-Wächter: Präfix gekappt', 'bounded_region_output_sink schreibt {ch} nach reg[{pos}] bis zur Grenze region_size={cap}!'],
        abort_atomic: ['Atomares Rollback (0 schmutzige Bytes)', 'Wirft parse_code::overflow; Zielregion behält alle "#" mit 0 Bytes Teilkorruption!'],
        abort_raw: ['Regionsgrenze erreicht ({dirty} schmutzige Bytes)', 'Bei region_size={cap} overflowed=true gesetzt und parse_code::overflow nach {dirty} Bytes geworfen.'],
        init_scan: ['Eingabepuffer füllen [{begin}, {end})', 'Lade bis zu {cap} B Vorab-Fenster in [ibuffer_begin, ibuffer_end); {avail} B bereit.'],
        parse_skip: ['Führenden Leerraum überspringen', 'Zeichen an Position {pos} ist Leerraum (0x{hex}); ibuffer_curr={curr} (verbraucht {consumed} B).'],
        parse_digit: ['Ziffern im Zustandsautomaten parsen', 'Verbrauche {ch} (0x{hex}); Akkumulator = {acc}, ibuffer_curr - begin = {curr}.'],
        parse_fail: ['Parse-Fehler / EOF', 'Nach {consumed} B mit {err} abgebrochen; ibuffer_curr stoppt exakt an der Fehlergrenze.'],
        materialize: ['Zielwert materialisieren & exakter Offset', 'Stoppt vor Trennzeichen: x = {val}, verbraucht = {consumed} B (next_off = {nextOff}).']
      }
    }
  };

  function encodeUtf8(str) {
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

  function fmtByteLabel(b) {
    if (b === 0x0a) return '\\n';
    if (b === 0x20) return 'SP';
    if (b === 0x09) return '\\t';
    if (b >= 0x21 && b < 0x7f) return "'" + String.fromCharCode(b) + "'";
    return '0x' + (b & 0xff).toString(16).toUpperCase().padStart(2, '0');
  }

  function hex2(b) {
    return (b & 0xff).toString(16).toUpperCase().padStart(2, '0');
  }

  function int32LeBytes(n) {
    const v = n | 0;
    return [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >> 24) & 0xff];
  }

  function normalizeConfig(config) {
    config = config || {};
    const mode = MODES.includes(config.mode) ? config.mode : 'print-buffered';
    const d = MODE_DEFAULTS[mode];
    const bufRaw = Number(config.bufSize);
    const bufSize = Number.isFinite(bufRaw) ? Math.max(4, Math.min(32, Math.trunc(bufRaw))) : d.bufSize;
    const offRaw = Number(config.offset);
    const offset = Number.isFinite(offRaw) ? Math.trunc(offRaw) : d.offset;
    const scanModel = SCAN_MODELS.includes(config.scanModel) ? config.scanModel : d.scanModel;
    const isReg = mode === 'rprint' || (mode === 'scan' && scanModel === 'rscan');
    let anchor = ANCHORS.includes(config.anchor) ? config.anchor : d.anchor;
    if (isReg && anchor === 'cur') anchor = 'beg';
    const value = config.value != null ? String(config.value) : d.value;
    const atomicRecord = config.atomicRecord !== undefined ? Boolean(config.atomicRecord) : d.atomicRecord;
    return { mode, value, bufSize, offset, anchor, atomicRecord, scanModel };
  }

  function coordCppExpr(c, isRegion) {
    if (c.anchor === 'end') return 'fast_io::mnp::end(' + c.offset + ')';
    if (c.anchor === 'cur') return 'fast_io::mnp::cur(' + c.offset + ')';
    return isRegion && c.offset >= 0 ? (c.offset + 'u') : String(c.offset);
  }

  function buildCppSnippet(cfg) {
    const c = normalizeConfig(cfg);
    const lit = JSON.stringify(c.value);
    if (c.mode === 'print-buffered') {
      return [
        '// S · Buffered output via basic_io_buffer (' + c.bufSize + ' B buffer)',
        'using traits = fast_io::basic_io_buffer_traits<',
        '    fast_io::buffer_mode::out, fast_io::native_global_allocator, void, char, 0u, ' + c.bufSize + 'u>;',
        'fast_io::basic_io_buffer<fast_io::native_io_observer, traits> ob{file};',
        'fast_io::io::print(ob, ' + lit + '); // writes *curr++ into RAM; flushes when curr == end',
        'fast_io::operations::output_stream_buffer_flush(ob); // flush tail to disk'
      ].join('\n');
    }
    if (c.mode === 'print-unbuffered') {
      return [
        '// S · Unbuffered output directly on native_file (stack reserve buffer)',
        'fast_io::native_file nf{fast_io::io_temp};',
        'char stack_buf[' + c.bufSize + ']; // print_reserve_define bounds',
        'fast_io::io::print(nf, ' + lit + '); // emits via immediate write() syscall',
        '// 0 heap buffer retained; sigma advances on every syscall'
      ].join('\n');
    }
    if (c.mode === 'pprint') {
      return [
        '// P · Positioned output: explicit offset/anchor, stream cursor σ unchanged',
        'fast_io::native_file nf{fast_io::io_temp};',
        '// Assume stream cursor σ = 4 prior to call',
        'char stack_buf[' + c.bufSize + ']; // emit_pprint_static_stack_fast_path',
        'auto end_off = fast_io::io::pprint(nf, ' + coordCppExpr(c, false) + ', ' + lit + ');',
        '// io_stream_seek_bytes(nf, 0, seekdir::cur) == 4 (cursor invariant!)'
      ].join('\n');
    }
    if (c.mode === 'rprint') {
      const ep = c.atomicRecord ? 'fast_io::mnp::tx::atomic_record(reg)' : 'reg';
      return [
        '// R · Bounded Region [0, ' + c.bufSize + ') with ' + (c.atomicRecord ? 'atomic_record' : 'raw sink'),
        'char backing[' + c.bufSize + '];',
        'fast_io::oregion_view reg{backing, ' + c.bufSize + 'u};',
        'auto end_off = fast_io::io::rprint(' + ep + ', ' + coordCppExpr(c, true) + ', ' + lit + ');',
        '// Overflow throws parse_code::overflow (' + (c.atomicRecord ? '0 dirty bytes!' : 'clamped prefix up to size') + ')'
      ].join('\n');
    }
    if (c.scanModel === 'pscan') {
      return [
        '// P · Positioned input scan (4 KiB sliding window, exact consumed offset)',
        'fast_io::native_file nf{fast_io::io_temp}; // stream cursor σ unchanged',
        'int x{};',
        'auto next_off = fast_io::io::pscan(nf, ' + coordCppExpr(c, false) + ', x);',
        '// Returns offset + exact_consumed_bytes (never prefetched chunk size)'
      ].join('\n');
    }
    if (c.scanModel === 'rscan') {
      return [
        '// R · Bounded Region scan [0, region_size) via SWAR / contiguous scanner',
        'fast_io::iregion_view reg{src, src_len};',
        'int x{};',
        'auto next_off = fast_io::io::rscan(reg, ' + coordCppExpr(c, true) + ', x);',
        '// Returns exact offset right after parsed digits'
      ].join('\n');
    }
    return [
      '// S · Buffered input scan [ibuffer_begin, ibuffer_curr, ibuffer_end)',
      'fast_io::ibuffer_view ibv{src, src + len};',
      'int x{};',
      'fast_io::io::scan(ibv, x); // skips C whitespace, parses digits, stops at delimiter',
      '// ibuffer_curr(ref) - ibuffer_begin(ref) == consumed bytes'
    ].join('\n');
  }

  function buildMemoryAnimSteps(config) {
    const cfg = normalizeConfig(config);
    const payloadBytes = encodeUtf8(cfg.value);
    const steps = [];
    const baseSeed = encodeUtf8('0123456789abcdef0123456789abcdef');

    function pushStep(s) {
      s.index = steps.length;
      s.currDelta = s.ramCurr - s.ramBegin;
      steps.push(s);
    }

    if (cfg.mode === 'print-buffered') {
      const cap = cfg.bufSize;
      const diskCap = Math.max(32, Math.min(64, Math.ceil(Math.max(1, payloadBytes.length) / 16) * 16));
      let ram = new Array(cap).fill(0);
      let ramColors = new Array(cap).fill(null);
      let disk = new Array(diskCap).fill(0);
      let diskColors = new Array(diskCap).fill(null);
      let curr = 0;
      let sigma = 0;
      let flushes = 0;
      let syscalls = 0;

      pushStep({
        kind: 'init',
        phase: 'init',
        codeLine: 4,
        ramCap: cap,
        ramBytes: ram.slice(),
        ramColors: ramColors.slice(),
        ramBegin: 0,
        ramCurr: 0,
        ramEnd: 0,
        ramHighlight: null,
        diskCap,
        diskBytes: disk.slice(),
        diskColors: diskColors.slice(),
        diskHighlight: null,
        diskErrCells: [],
        sigma,
        sigmaInitial: 0,
        fileOffset: 0,
        flushes,
        syscalls,
        dirtyBytes: 0,
        consumed: 0,
        parsedValue: null,
        targetBytes: null,
        ok: true,
        error: null,
        titleKey: 'init_buf',
        detailParams: { cap, sigma }
      });

      pushStep({
        kind: 'alloc',
        phase: 'alloc',
        codeLine: 4,
        ramCap: cap,
        ramBytes: ram.slice(),
        ramColors: ramColors.slice(),
        ramBegin: 0,
        ramCurr: 0,
        ramEnd: cap,
        ramHighlight: [0, cap],
        diskCap,
        diskBytes: disk.slice(),
        diskColors: diskColors.slice(),
        diskHighlight: null,
        diskErrCells: [],
        sigma,
        sigmaInitial: 0,
        fileOffset: 0,
        flushes,
        syscalls,
        dirtyBytes: 0,
        consumed: 0,
        parsedValue: null,
        targetBytes: null,
        ok: true,
        error: null,
        titleKey: 'alloc_buf',
        detailParams: { cap, sigma }
      });

      for (let i = 0; i < payloadBytes.length; i++) {
        if (curr === cap) {
          for (let k = 0; k < curr; k++) {
            if (sigma + k < diskCap) {
              disk[sigma + k] = ram[k];
              diskColors[sigma + k] = 'var(--l-stream)';
            }
          }
          const flushStart = sigma;
          sigma += curr;
          flushes++;
          syscalls++;
          const flushedN = curr;
          curr = 0;
          ram = new Array(cap).fill(0);
          ramColors = new Array(cap).fill(null);

          pushStep({
            kind: 'flush',
            phase: 'flush',
            codeLine: 5,
            ramCap: cap,
            ramBytes: ram.slice(),
            ramColors: ramColors.slice(),
            ramBegin: 0,
            ramCurr: 0,
            ramEnd: cap,
            ramHighlight: null,
            diskCap,
            diskBytes: disk.slice(),
            diskColors: diskColors.slice(),
            diskHighlight: [flushStart, Math.min(diskCap, sigma)],
            diskErrCells: [],
            sigma,
            sigmaInitial: 0,
            fileOffset: sigma,
            flushes,
            syscalls,
            dirtyBytes: 0,
            consumed: 0,
            parsedValue: null,
            targetBytes: null,
            ok: true,
            error: null,
            titleKey: 'flush_full',
            detailParams: { n: flushedN, sigma, flushes }
          });
        }

        const b = payloadBytes[i];
        ram[curr] = b;
        ramColors[curr] = 'var(--accent)';
        curr++;

        pushStep({
          kind: 'write_cell',
          phase: 'format',
          codeLine: 5,
          ramCap: cap,
          ramBytes: ram.slice(),
          ramColors: ramColors.slice(),
          ramBegin: 0,
          ramCurr: curr,
          ramEnd: cap,
          ramHighlight: [curr - 1, curr],
          diskCap,
          diskBytes: disk.slice(),
          diskColors: diskColors.slice(),
          diskHighlight: null,
          diskErrCells: [],
          sigma,
          sigmaInitial: 0,
          fileOffset: sigma,
          flushes,
          syscalls,
          dirtyBytes: 0,
          consumed: 0,
          parsedValue: null,
          targetBytes: null,
          ok: true,
          error: null,
          titleKey: 'write_cell',
          detailParams: { ch: fmtByteLabel(b), hex: hex2(b), delta: curr, cap, sigma }
        });
      }

      if (curr > 0) {
        const flushStart = sigma;
        for (let k = 0; k < curr; k++) {
          if (sigma + k < diskCap) {
            disk[sigma + k] = ram[k];
            diskColors[sigma + k] = 'var(--l-stream)';
          }
        }
        const flushedN = curr;
        sigma += curr;
        flushes++;
        syscalls++;
        curr = 0;
        ram = new Array(cap).fill(0);
        ramColors = new Array(cap).fill(null);

        pushStep({
          kind: 'flush_end',
          phase: 'done',
          codeLine: 6,
          ramCap: cap,
          ramBytes: ram.slice(),
          ramColors: ramColors.slice(),
          ramBegin: 0,
          ramCurr: 0,
          ramEnd: cap,
          ramHighlight: null,
          diskCap,
          diskBytes: disk.slice(),
          diskColors: diskColors.slice(),
          diskHighlight: [flushStart, Math.min(diskCap, sigma)],
          diskErrCells: [],
          sigma,
          sigmaInitial: 0,
          fileOffset: sigma,
          flushes,
          syscalls,
          dirtyBytes: 0,
          consumed: 0,
          parsedValue: null,
          targetBytes: null,
          ok: true,
          error: null,
          titleKey: 'flush_end',
          detailParams: { n: flushedN, sigma, flushes }
        });
      }
    } else if (cfg.mode === 'print-unbuffered') {
      const cap = cfg.bufSize;
      const diskCap = Math.max(32, Math.min(64, Math.ceil(Math.max(1, payloadBytes.length) / 16) * 16));
      let ram = new Array(cap).fill(0);
      let ramColors = new Array(cap).fill(null);
      let disk = new Array(diskCap).fill(0);
      let diskColors = new Array(diskCap).fill(null);
      let curr = 0;
      let sigma = 0;
      let flushes = 0;
      let syscalls = 0;

      pushStep({
        kind: 'init',
        phase: 'init',
        codeLine: 3,
        ramCap: cap,
        ramBytes: ram.slice(),
        ramColors: ramColors.slice(),
        ramBegin: 0,
        ramCurr: 0,
        ramEnd: cap,
        ramHighlight: null,
        diskCap,
        diskBytes: disk.slice(),
        diskColors: diskColors.slice(),
        diskHighlight: null,
        diskErrCells: [],
        sigma,
        sigmaInitial: 0,
        fileOffset: 0,
        flushes,
        syscalls,
        dirtyBytes: 0,
        consumed: 0,
        parsedValue: null,
        targetBytes: null,
        ok: true,
        error: null,
        titleKey: 'init_unbuf',
        detailParams: { cap, sigma }
      });

      for (let i = 0; i < payloadBytes.length; i++) {
        const b = payloadBytes[i];
        ram[curr] = b;
        ramColors[curr] = 'var(--warn)';
        curr++;

        pushStep({
          kind: 'write_cell',
          phase: 'format',
          codeLine: 4,
          ramCap: cap,
          ramBytes: ram.slice(),
          ramColors: ramColors.slice(),
          ramBegin: 0,
          ramCurr: curr,
          ramEnd: cap,
          ramHighlight: [curr - 1, curr],
          diskCap,
          diskBytes: disk.slice(),
          diskColors: diskColors.slice(),
          diskHighlight: null,
          diskErrCells: [],
          sigma,
          sigmaInitial: 0,
          fileOffset: sigma,
          flushes,
          syscalls,
          dirtyBytes: 0,
          consumed: 0,
          parsedValue: null,
          targetBytes: null,
          ok: true,
          error: null,
          titleKey: 'write_stack',
          detailParams: { ch: fmtByteLabel(b), hex: hex2(b), idx: curr - 1 }
        });

        const isLast = i === payloadBytes.length - 1;
        if (curr === cap || isLast) {
          const flushStart = sigma;
          for (let k = 0; k < curr; k++) {
            if (sigma + k < diskCap) {
              disk[sigma + k] = ram[k];
              diskColors[sigma + k] = 'var(--l-stream)';
            }
          }
          const n = curr;
          sigma += n;
          flushes++;
          syscalls++;
          curr = 0;
          ram = new Array(cap).fill(0);
          ramColors = new Array(cap).fill(null);

          pushStep({
            kind: 'syscall',
            phase: isLast ? 'done' : 'flush',
            codeLine: 4,
            ramCap: cap,
            ramBytes: ram.slice(),
            ramColors: ramColors.slice(),
            ramBegin: 0,
            ramCurr: 0,
            ramEnd: cap,
            ramHighlight: null,
            diskCap,
            diskBytes: disk.slice(),
            diskColors: diskColors.slice(),
            diskHighlight: [flushStart, Math.min(diskCap, sigma)],
            diskErrCells: [],
            sigma,
            sigmaInitial: 0,
            fileOffset: sigma,
            flushes,
            syscalls,
            dirtyBytes: 0,
            consumed: 0,
            parsedValue: null,
            targetBytes: null,
            ok: true,
            error: null,
            titleKey: 'flush_unbuf',
            detailParams: { n, sigma }
          });
        }
      }
    } else if (cfg.mode === 'pprint') {
      const sigma = 4;
      const baseFileLen = 16;
      const anc = cfg.anchor || 'beg';
      const rawOff = cfg.offset;
      const off = anc === 'end' ? (baseFileLen + rawOff) : (anc === 'cur' ? (sigma + rawOff) : rawOff);
      const diskCap = Math.max(32, Math.min(64, Math.ceil(Math.max(32, Math.max(0, off) + payloadBytes.length) / 16) * 16));
      const ramCap = Math.max(cfg.bufSize, Math.min(32, Math.max(4, payloadBytes.length)));
      let ram = new Array(ramCap).fill(0);
      let ramColors = new Array(ramCap).fill(null);
      let disk = new Array(diskCap).fill(0).map((_, i) => baseSeed[i % baseSeed.length]);
      let diskColors = new Array(diskCap).fill(null);

      pushStep({
        kind: 'init',
        phase: 'init',
        codeLine: 3,
        ramCap,
        ramBytes: ram.slice(),
        ramColors: ramColors.slice(),
        ramBegin: 0,
        ramCurr: 0,
        ramEnd: ramCap,
        ramHighlight: null,
        diskCap,
        diskBytes: disk.slice(),
        diskColors: diskColors.slice(),
        diskHighlight: null,
        diskErrCells: [],
        sigma,
        sigmaInitial: sigma,
        fileOffset: off,
        flushes: 0,
        syscalls: 0,
        dirtyBytes: 0,
        consumed: 0,
        parsedValue: null,
        targetBytes: null,
        ok: true,
        error: null,
        titleKey: 'init_pprint',
        detailParams: { off, abs: off, rawOff, anc: 'mnp::' + anc, sigma }
      });

      if (off < 0) {
        pushStep({
          kind: 'validate_err',
          phase: 'error',
          codeLine: 5,
          ramCap,
          ramBytes: ram.slice(),
          ramColors: ramColors.slice(),
          ramBegin: 0,
          ramCurr: 0,
          ramEnd: ramCap,
          ramHighlight: null,
          diskCap,
          diskBytes: disk.slice(),
          diskColors: diskColors.slice(),
          diskHighlight: null,
          diskErrCells: [],
          sigma,
          sigmaInitial: sigma,
          fileOffset: off,
          flushes: 0,
          syscalls: 0,
          dirtyBytes: 0,
          consumed: 0,
          parsedValue: null,
          targetBytes: null,
          ok: false,
          error: 'neg_offset',
          titleKey: 'neg_off_err',
          detailParams: { off, sigma }
        });
      } else {
        let curr = 0;
        const n = Math.min(ramCap, payloadBytes.length);
        for (let i = 0; i < n; i++) {
          const b = payloadBytes[i];
          ram[curr] = b;
          ramColors[curr] = 'var(--l-positioned)';
          curr++;
          pushStep({
            kind: 'write_cell',
            phase: 'format',
            codeLine: 4,
            ramCap,
            ramBytes: ram.slice(),
            ramColors: ramColors.slice(),
            ramBegin: 0,
            ramCurr: curr,
            ramEnd: ramCap,
            ramHighlight: [curr - 1, curr],
            diskCap,
            diskBytes: disk.slice(),
            diskColors: diskColors.slice(),
            diskHighlight: null,
            diskErrCells: [],
            sigma,
            sigmaInitial: sigma,
            fileOffset: off,
            flushes: 0,
            syscalls: 0,
            dirtyBytes: 0,
            consumed: 0,
            parsedValue: null,
            targetBytes: null,
            ok: true,
            error: null,
            titleKey: 'write_stack',
            detailParams: { ch: fmtByteLabel(b), hex: hex2(b), idx: curr - 1 }
          });
        }

        for (let k = 0; k < payloadBytes.length; k++) {
          if (off + k < diskCap) {
            disk[off + k] = payloadBytes[k];
            diskColors[off + k] = 'var(--l-positioned)';
          }
        }
        const endOff = off + payloadBytes.length;
        pushStep({
          kind: 'syscall',
          phase: 'done',
          codeLine: 5,
          ramCap,
          ramBytes: ram.slice(),
          ramColors: ramColors.slice(),
          ramBegin: 0,
          ramCurr: curr,
          ramEnd: ramCap,
          ramHighlight: [0, curr],
          diskCap,
          diskBytes: disk.slice(),
          diskColors: diskColors.slice(),
          diskHighlight: [off, Math.min(diskCap, endOff)],
          diskErrCells: [],
          sigma,
          sigmaInitial: sigma,
          fileOffset: endOff,
          flushes: 1,
          syscalls: 1,
          dirtyBytes: 0,
          consumed: 0,
          parsedValue: null,
          targetBytes: null,
          ok: true,
          error: null,
          titleKey: 'pwrite_syscall',
          detailParams: { n: payloadBytes.length, off, end: endOff, sigma }
        });
      }
    } else if (cfg.mode === 'rprint') {
      const cap = cfg.bufSize;
      const anc = cfg.anchor || 'beg';
      const rawOff = cfg.offset;
      const badEndPos = anc === 'end' && rawOff > 0;
      const off = anc === 'end' ? (cap + rawOff) : rawOff;
      const outOfBounds = badEndPos || off < 0 || off > cap;
      const avail = outOfBounds ? 0 : (cap - off);
      const overflows = outOfBounds || payloadBytes.length > avail;
      const stageCap = Math.max(8, Math.min(32, Math.max(cap, payloadBytes.length)));
      let ram = new Array(stageCap).fill(0);
      let ramColors = new Array(stageCap).fill(null);
      let disk = new Array(cap).fill(0x23); // '#'
      let diskColors = new Array(cap).fill(null);

      pushStep({
        kind: 'init',
        phase: 'init',
        codeLine: 3,
        ramCap: stageCap,
        ramBytes: ram.slice(),
        ramColors: ramColors.slice(),
        ramBegin: 0,
        ramCurr: 0,
        ramEnd: stageCap,
        ramHighlight: null,
        diskCap: cap,
        diskBytes: disk.slice(),
        diskColors: diskColors.slice(),
        diskHighlight: null,
        diskErrCells: [],
        sigma: null,
        sigmaInitial: null,
        fileOffset: off,
        flushes: 0,
        syscalls: 0,
        dirtyBytes: 0,
        consumed: 0,
        parsedValue: null,
        targetBytes: null,
        ok: true,
        error: null,
        titleKey: 'init_rprint',
        detailParams: { cap, off, abs: off, rawOff, anc: 'mnp::' + anc, avail }
      });

      if (badEndPos || off < 0) {
        pushStep({
          kind: 'validate_err',
          phase: 'error',
          codeLine: 4,
          ramCap: stageCap,
          ramBytes: ram.slice(),
          ramColors: ramColors.slice(),
          ramBegin: 0,
          ramCurr: 0,
          ramEnd: stageCap,
          ramHighlight: null,
          diskCap: cap,
          diskBytes: disk.slice(),
          diskColors: diskColors.slice(),
          diskHighlight: null,
          diskErrCells: [],
          sigma: null,
          sigmaInitial: null,
          fileOffset: off,
          flushes: 0,
          syscalls: 0,
          dirtyBytes: 0,
          consumed: 0,
          parsedValue: null,
          targetBytes: null,
          ok: false,
          error: badEndPos ? 'end_pos' : 'neg_offset',
          titleKey: badEndPos ? 'end_pos_err' : 'neg_off_err',
          detailParams: { off, rawOff, abs: off, cap, sigma: 0 }
        });
      } else if (!overflows) {
        pushStep({
          kind: 'check_bounds',
          phase: 'guard',
          codeLine: 4,
          ramCap: stageCap,
          ramBytes: ram.slice(),
          ramColors: ramColors.slice(),
          ramBegin: 0,
          ramCurr: 0,
          ramEnd: stageCap,
          ramHighlight: null,
          diskCap: cap,
          diskBytes: disk.slice(),
          diskColors: diskColors.slice(),
          diskHighlight: [off, off + payloadBytes.length],
          diskErrCells: [],
          sigma: null,
          sigmaInitial: null,
          fileOffset: off,
          flushes: 0,
          syscalls: 0,
          dirtyBytes: 0,
          consumed: 0,
          parsedValue: null,
          targetBytes: null,
          ok: true,
          error: null,
          titleKey: 'check_bounds_ok',
          detailParams: { n: payloadBytes.length, avail }
        });

        for (let i = 0; i < payloadBytes.length; i++) {
          const b = payloadBytes[i];
          const pos = off + i;
          if (i < stageCap) {
            ram[i] = b;
            ramColors[i] = 'var(--l-region)';
          }
          disk[pos] = b;
          diskColors[pos] = 'var(--l-region)';
          pushStep({
            kind: 'write_cell',
            phase: i === payloadBytes.length - 1 ? 'done' : 'write',
            codeLine: 4,
            ramCap: stageCap,
            ramBytes: ram.slice(),
            ramColors: ramColors.slice(),
            ramBegin: 0,
            ramCurr: Math.min(stageCap, i + 1),
            ramEnd: stageCap,
            ramHighlight: [i, Math.min(stageCap, i + 1)],
            diskCap: cap,
            diskBytes: disk.slice(),
            diskColors: diskColors.slice(),
            diskHighlight: [off, pos + 1],
            diskErrCells: [],
            sigma: null,
            sigmaInitial: null,
            fileOffset: pos + 1,
            flushes: 0,
            syscalls: 0,
            dirtyBytes: 0,
            consumed: 0,
            parsedValue: null,
            targetBytes: null,
            ok: true,
            error: null,
            titleKey: 'rwrite_cell',
            detailParams: { ch: fmtByteLabel(b), hex: hex2(b), pos, nextPos: pos + 1 }
          });
        }
      } else if (cfg.atomicRecord) {
        const stLen = Math.min(stageCap, payloadBytes.length);
        for (let i = 0; i < stLen; i++) {
          ram[i] = payloadBytes[i];
          ramColors[i] = i >= avail ? 'var(--err)' : 'var(--warn)';
        }
        pushStep({
          kind: 'check_bounds',
          phase: 'guard',
          codeLine: 4,
          ramCap: stageCap,
          ramBytes: ram.slice(),
          ramColors: ramColors.slice(),
          ramBegin: 0,
          ramCurr: stLen,
          ramEnd: stageCap,
          ramHighlight: [0, stLen],
          diskCap: cap,
          diskBytes: disk.slice(),
          diskColors: diskColors.slice(),
          diskHighlight: null,
          diskErrCells: [],
          sigma: null,
          sigmaInitial: null,
          fileOffset: off,
          flushes: 0,
          syscalls: 0,
          dirtyBytes: 0,
          consumed: 0,
          parsedValue: null,
          targetBytes: null,
          ok: true,
          error: null,
          titleKey: 'check_bounds_fail',
          detailParams: { n: payloadBytes.length, avail }
        });

        pushStep({
          kind: 'abort',
          phase: 'error',
          codeLine: 5,
          ramCap: stageCap,
          ramBytes: ram.slice(),
          ramColors: ramColors.slice(),
          ramBegin: 0,
          ramCurr: stLen,
          ramEnd: stageCap,
          ramHighlight: null,
          diskCap: cap,
          diskBytes: disk.slice(),
          diskColors: diskColors.slice(),
          diskHighlight: null,
          diskErrCells: [],
          sigma: null,
          sigmaInitial: null,
          fileOffset: off,
          flushes: 0,
          syscalls: 0,
          dirtyBytes: 0,
          consumed: 0,
          parsedValue: null,
          targetBytes: null,
          ok: false,
          error: 'overflow',
          titleKey: 'abort_atomic',
          detailParams: { n: payloadBytes.length, avail }
        });
      } else {
        const clamped = outOfBounds ? 0 : avail;
        const errCells = [];
        for (let i = 0; i < clamped; i++) {
          const b = payloadBytes[i];
          const pos = off + i;
          disk[pos] = b;
          diskColors[pos] = 'var(--err)';
          errCells.push(pos);
          if (i < stageCap) {
            ram[i] = b;
            ramColors[i] = 'var(--err)';
          }
          pushStep({
            kind: 'write_cell',
            phase: 'write',
            codeLine: 4,
            ramCap: stageCap,
            ramBytes: ram.slice(),
            ramColors: ramColors.slice(),
            ramBegin: 0,
            ramCurr: Math.min(stageCap, i + 1),
            ramEnd: stageCap,
            ramHighlight: null,
            diskCap: cap,
            diskBytes: disk.slice(),
            diskColors: diskColors.slice(),
            diskHighlight: [off, pos + 1],
            diskErrCells: errCells.slice(),
            sigma: null,
            sigmaInitial: null,
            fileOffset: pos + 1,
            flushes: 0,
            syscalls: 0,
            dirtyBytes: i + 1,
            consumed: 0,
            parsedValue: null,
            targetBytes: null,
            ok: true,
            error: null,
            titleKey: 'rwrite_dirty',
            detailParams: { ch: fmtByteLabel(b), pos, cap }
          });
        }
        pushStep({
          kind: 'abort',
          phase: 'error',
          codeLine: 5,
          ramCap: stageCap,
          ramBytes: ram.slice(),
          ramColors: ramColors.slice(),
          ramBegin: 0,
          ramCurr: Math.min(stageCap, clamped),
          ramEnd: stageCap,
          ramHighlight: null,
          diskCap: cap,
          diskBytes: disk.slice(),
          diskColors: diskColors.slice(),
          diskHighlight: null,
          diskErrCells: errCells.slice(),
          sigma: null,
          sigmaInitial: null,
          fileOffset: off,
          flushes: 0,
          syscalls: 0,
          dirtyBytes: clamped,
          consumed: 0,
          parsedValue: null,
          targetBytes: null,
          ok: false,
          error: 'overflow',
          titleKey: 'abort_raw',
          detailParams: { cap, dirty: clamped }
        });
      }
    } else {
      // scan mode
      const scModel = cfg.scanModel;
      const anc = cfg.anchor || 'beg';
      const fileLen = payloadBytes.length;
      const initialSyscalls = scModel === 'rscan' ? 0 : 1;
      const ramCap = cfg.bufSize;
      const sigmaInitPre = scModel === 'stream' ? Math.min(fileLen, ramCap) : (scModel === 'pscan' ? 2 : null);
      let startOff = 0;
      let badEndPos = false;
      if (scModel === 'pscan') {
        startOff = anc === 'end' ? (fileLen + cfg.offset) : (anc === 'cur' ? (sigmaInitPre + cfg.offset) : cfg.offset);
      } else if (scModel === 'rscan') {
        badEndPos = anc === 'end' && cfg.offset > 0;
        startOff = anc === 'end' ? (fileLen + cfg.offset) : cfg.offset;
      }
      const diskCap = Math.max(16, Math.min(64, Math.ceil(Math.max(16, payloadBytes.length) / 16) * 16));
      const disk = new Array(diskCap).fill(0);
      const diskColors = new Array(diskCap).fill(null);
      for (let i = 0; i < Math.min(diskCap, payloadBytes.length); i++) {
        disk[i] = payloadBytes[i];
        diskColors[i] = 'var(--info)';
      }

      const badNeg = (scModel === 'pscan' || scModel === 'rscan') && startOff < 0;
      const badReg = scModel === 'rscan' && (badEndPos || startOff < 0 || startOff > payloadBytes.length);
      const winSlice = (badEndPos || badNeg || badReg) ? [] : payloadBytes.slice(startOff, startOff + ramCap);
      const winLen = winSlice.length;
      const ram = new Array(ramCap).fill(0);
      const ramColors = new Array(ramCap).fill(null);
      for (let i = 0; i < winLen; i++) {
        ram[i] = winSlice[i];
        ramColors[i] = 'var(--info)';
      }
      const sigmaInit = scModel === 'stream' ? winLen : (scModel === 'pscan' ? 2 : null);

      pushStep({
        kind: 'init',
        phase: 'init',
        codeLine: 2,
        ramCap,
        ramBytes: ram.slice(),
        ramColors: ramColors.slice(),
        ramBegin: 0,
        ramCurr: 0,
        ramEnd: winLen,
        ramHighlight: winLen > 0 ? [0, winLen] : null,
        diskCap,
        diskBytes: disk.slice(),
        diskColors: diskColors.slice(),
        diskHighlight: !badEndPos && !badNeg && !badReg && winLen > 0 ? [startOff, Math.min(diskCap, startOff + winLen)] : null,
        diskErrCells: [],
        sigma: sigmaInit,
        sigmaInitial: sigmaInit,
        fileOffset: startOff,
        flushes: 0,
        syscalls: initialSyscalls,
        dirtyBytes: 0,
        consumed: 0,
        parsedValue: null,
        targetBytes: null,
        ok: true,
        error: null,
        titleKey: 'init_scan',
        detailParams: { begin: 0, end: winLen, cap: ramCap, avail: winLen }
      });

      if (badEndPos || badNeg || badReg) {
        pushStep({
          kind: 'abort',
          phase: 'error',
          codeLine: 4,
          ramCap,
          ramBytes: ram.slice(),
          ramColors: ramColors.slice(),
          ramBegin: 0,
          ramCurr: 0,
          ramEnd: 0,
          ramHighlight: null,
          diskCap,
          diskBytes: disk.slice(),
          diskColors: diskColors.slice(),
          diskHighlight: null,
          diskErrCells: [],
          sigma: sigmaInit,
          sigmaInitial: sigmaInit,
          fileOffset: startOff,
          flushes: 0,
          syscalls: 0,
          dirtyBytes: 0,
          consumed: 0,
          parsedValue: null,
          targetBytes: null,
          ok: false,
          error: badEndPos ? 'end_pos' : (badNeg ? 'neg_offset' : 'overflow'),
          titleKey: 'parse_fail',
          detailParams: { consumed: 0, err: badEndPos ? 'fast_io::error' : (badNeg ? 'parse_code::invalid' : 'parse_code::overflow') }
        });
      } else {
        let pos = 0;
        const isSpace = (b) => b === 0x20 || b === 0x09 || b === 0x0a || b === 0x0d;
        while (pos < winLen && isSpace(winSlice[pos])) {
          const b = winSlice[pos];
          ramColors[pos] = 'var(--fg-subtle)';
          pos++;
          pushStep({
            kind: 'parse_skip',
            phase: 'skip',
            codeLine: 4,
            ramCap,
            ramBytes: ram.slice(),
            ramColors: ramColors.slice(),
            ramBegin: 0,
            ramCurr: pos,
            ramEnd: winLen,
            ramHighlight: [pos - 1, pos],
            diskCap,
            diskBytes: disk.slice(),
            diskColors: diskColors.slice(),
            diskHighlight: [startOff, Math.min(diskCap, startOff + pos)],
            diskErrCells: [],
            sigma: scModel === 'stream' ? pos : sigmaInit,
            sigmaInitial: sigmaInit,
            fileOffset: startOff + pos,
            flushes: 0,
            syscalls: initialSyscalls,
            dirtyBytes: 0,
            consumed: pos,
            parsedValue: null,
            targetBytes: null,
            ok: true,
            error: null,
            titleKey: 'parse_skip',
            detailParams: { pos: pos - 1, hex: hex2(b), curr: pos, consumed: pos }
          });
        }

        if (pos >= winLen) {
          pushStep({
            kind: 'abort',
            phase: 'error',
            codeLine: 4,
            ramCap,
            ramBytes: ram.slice(),
            ramColors: ramColors.slice(),
            ramBegin: 0,
            ramCurr: pos,
            ramEnd: winLen,
            ramHighlight: null,
            diskCap,
            diskBytes: disk.slice(),
            diskColors: diskColors.slice(),
            diskHighlight: null,
            diskErrCells: [],
            sigma: scModel === 'stream' ? pos : sigmaInit,
            sigmaInitial: sigmaInit,
            fileOffset: startOff + pos,
            flushes: 0,
            syscalls: initialSyscalls,
            dirtyBytes: 0,
            consumed: pos,
            parsedValue: null,
            targetBytes: null,
            ok: false,
            error: 'end_of_file',
            titleKey: 'parse_fail',
            detailParams: { consumed: pos, err: 'parse_code::end_of_file' }
          });
        } else {
          let neg = false;
          let failed = null;
          if (winSlice[pos] === 0x2d) { // '-'
            neg = true;
            ramColors[pos] = 'var(--ok)';
            pos++;
            pushStep({
              kind: 'parse_digit',
              phase: 'parse',
              codeLine: 4,
              ramCap,
              ramBytes: ram.slice(),
              ramColors: ramColors.slice(),
              ramBegin: 0,
              ramCurr: pos,
              ramEnd: winLen,
              ramHighlight: [pos - 1, pos],
              diskCap,
              diskBytes: disk.slice(),
              diskColors: diskColors.slice(),
              diskHighlight: [startOff, Math.min(diskCap, startOff + pos)],
              diskErrCells: [],
              sigma: scModel === 'stream' ? pos : sigmaInit,
              sigmaInitial: sigmaInit,
              fileOffset: startOff + pos,
              flushes: 0,
              syscalls: initialSyscalls,
              dirtyBytes: 0,
              consumed: pos,
              parsedValue: '-',
              targetBytes: null,
              ok: true,
              error: null,
              titleKey: 'parse_digit',
              detailParams: { ch: "'-'", hex: '2D', acc: '-', curr: pos }
            });
          }

          const isDigit = (b) => b >= 0x30 && b <= 0x39;
          if (pos >= winLen || !isDigit(winSlice[pos])) {
            failed = pos >= winLen ? 'end_of_file' : 'invalid';
          } else {
            let acc = 0;
            if (winSlice[pos] === 0x30) {
              ramColors[pos] = 'var(--ok)';
              pos++;
              pushStep({
                kind: 'parse_digit',
                phase: 'parse',
                codeLine: 4,
                ramCap,
                ramBytes: ram.slice(),
                ramColors: ramColors.slice(),
                ramBegin: 0,
                ramCurr: pos,
                ramEnd: winLen,
                ramHighlight: [pos - 1, pos],
                diskCap,
                diskBytes: disk.slice(),
                diskColors: diskColors.slice(),
                diskHighlight: [startOff, Math.min(diskCap, startOff + pos)],
                diskErrCells: [],
                sigma: scModel === 'stream' ? pos : sigmaInit,
                sigmaInitial: sigmaInit,
                fileOffset: startOff + pos,
                flushes: 0,
                syscalls: initialSyscalls,
                dirtyBytes: 0,
                consumed: pos,
                parsedValue: 0,
                targetBytes: null,
                ok: true,
                error: null,
                titleKey: 'parse_digit',
                detailParams: { ch: "'0'", hex: '30', acc: 0, curr: pos }
              });
              if (pos < winLen && isDigit(winSlice[pos])) {
                failed = 'invalid'; // redundant leading zero
              }
            } else {
              while (pos < winLen && isDigit(winSlice[pos])) {
                const d = winSlice[pos] - 0x30;
                acc = acc * 10 + d;
                ramColors[pos] = 'var(--ok)';
                pos++;
                const signedVal = neg ? -acc : acc;
                pushStep({
                  kind: 'parse_digit',
                  phase: 'parse',
                  codeLine: 4,
                  ramCap,
                  ramBytes: ram.slice(),
                  ramColors: ramColors.slice(),
                  ramBegin: 0,
                  ramCurr: pos,
                  ramEnd: winLen,
                  ramHighlight: [pos - 1, pos],
                  diskCap,
                  diskBytes: disk.slice(),
                  diskColors: diskColors.slice(),
                  diskHighlight: [startOff, Math.min(diskCap, startOff + pos)],
                  diskErrCells: [],
                  sigma: scModel === 'stream' ? pos : sigmaInit,
                  sigmaInitial: sigmaInit,
                  fileOffset: startOff + pos,
                  flushes: 0,
                  syscalls: initialSyscalls,
                  dirtyBytes: 0,
                  consumed: pos,
                  parsedValue: signedVal,
                  targetBytes: null,
                  ok: true,
                  error: null,
                  titleKey: 'parse_digit',
                  detailParams: { ch: fmtByteLabel(winSlice[pos - 1]), hex: hex2(winSlice[pos - 1]), acc: signedVal, curr: pos }
                });
              }
            }
            if (!failed) {
              const finalVal = neg ? -acc : acc;
              pushStep({
                kind: 'materialize',
                phase: 'done',
                codeLine: 5,
                ramCap,
                ramBytes: ram.slice(),
                ramColors: ramColors.slice(),
                ramBegin: 0,
                ramCurr: pos,
                ramEnd: winLen,
                ramHighlight: [0, pos],
                diskCap,
                diskBytes: disk.slice(),
                diskColors: diskColors.slice(),
                diskHighlight: [startOff, Math.min(diskCap, startOff + pos)],
                diskErrCells: [],
                sigma: scModel === 'stream' ? pos : sigmaInit,
                sigmaInitial: sigmaInit,
                fileOffset: startOff + pos,
                flushes: 0,
                syscalls: initialSyscalls,
                dirtyBytes: 0,
                consumed: pos,
                parsedValue: finalVal,
                targetBytes: int32LeBytes(finalVal),
                ok: true,
                error: null,
                titleKey: 'materialize',
                detailParams: { val: finalVal, consumed: pos, nextOff: startOff + pos }
              });
            }
          }
          if (failed) {
            if (pos < ramCap) ramColors[pos] = 'var(--err)';
            pushStep({
              kind: 'abort',
              phase: 'error',
              codeLine: 4,
              ramCap,
              ramBytes: ram.slice(),
              ramColors: ramColors.slice(),
              ramBegin: 0,
              ramCurr: pos,
              ramEnd: winLen,
              ramHighlight: pos < winLen ? [pos, pos + 1] : null,
              diskCap,
              diskBytes: disk.slice(),
              diskColors: diskColors.slice(),
              diskHighlight: null,
              diskErrCells: [],
              sigma: scModel === 'stream' ? pos : sigmaInit,
              sigmaInitial: sigmaInit,
              fileOffset: startOff + pos,
              flushes: 0,
              syscalls: initialSyscalls,
              dirtyBytes: 0,
              consumed: pos,
              parsedValue: null,
              targetBytes: null,
              ok: false,
              error: failed,
              titleKey: 'parse_fail',
              detailParams: { consumed: pos, err: 'parse_code::' + failed }
            });
          }
        }
      }
    }

    const last = steps[steps.length - 1];
    const summary = {
      ok: last.ok,
      error: last.error,
      flushes: last.flushes,
      syscalls: last.syscalls,
      sigmaInitial: last.sigmaInitial,
      sigmaFinal: last.sigma,
      endOffset: last.fileOffset,
      dirtyBytes: last.dirtyBytes,
      consumed: last.consumed,
      parsedValue: last.parsedValue,
      finalCurrDelta: last.currDelta,
      maxCurrDelta: steps.reduce((m, s) => Math.max(m, s.currDelta), 0)
    };
    return { mode: cfg.mode, config: cfg, payloadBytes, payloadText: cfg.value, steps, summary };
  }

  function interp(tpl, params) {
    return String(tpl || '').replace(/\{([a-zA-Z0-9_]+)\}/g, (_, k) => (params && params[k] != null ? String(params[k]) : ''));
  }

  root.FIO_MEMORY_ANIM_PURE = {
    MODES,
    ANCHORS,
    SCAN_MODELS,
    MODE_DEFAULTS,
    encodeUtf8,
    normalizeConfig,
    buildCppSnippet,
    buildMemoryAnimSteps
  };

  FIO.widget('memory-anim', {
    deps: ['assets/js/anim-kit.js'],
    mount(el, config, ctx) {
      const t = ctx.t(S);
      const state = normalizeConfig(config);
      let userEditedVal = config && config.value != null;
      let userEditedOff = config && config.offset != null;
      let userEditedCap = config && config.bufSize != null;

      el.innerHTML =
        '<div class="w-mem-wrap">' +
          '<div class="w-mem-bar">' +
            '<div class="w-mem-row">' +
              '<span class="w-label">' + ctx.esc(t.modeLbl) + '</span>' +
              '<div class="w-seg w-mem-modes" role="group" aria-label="' + ctx.esc(t.modeLbl) + '">' +
                '<button type="button" class="w-mem-mode-btn" data-m="print-buffered">' + ctx.esc(t.mBuf) + '</button>' +
                '<button type="button" class="w-mem-mode-btn" data-m="print-unbuffered">' + ctx.esc(t.mUnbuf) + '</button>' +
                '<button type="button" class="w-mem-mode-btn" data-m="pprint">' + ctx.esc(t.mPprint) + '</button>' +
                '<button type="button" class="w-mem-mode-btn" data-m="rprint">' + ctx.esc(t.mRprint) + '</button>' +
                '<button type="button" class="w-mem-mode-btn" data-m="scan">' + ctx.esc(t.mScan) + '</button>' +
              '</div>' +
            '</div>' +
            '<div class="w-mem-row w-mem-inputs">' +
              '<label class="w-mem-fld"><span>' + ctx.esc(t.valLbl) + '</span>' +
                '<input type="text" class="w-input w-mem-val" value="' + ctx.esc(state.value) + '"></label>' +
              '<label class="w-mem-fld"><span class="w-mem-cap-lbl">' + ctx.esc(t.bufCapLbl) + '</span>' +
                '<input type="range" class="w-range w-mem-cap" min="4" max="32" value="' + state.bufSize + '">' +
                '<code class="w-mem-cap-val">' + state.bufSize + ' B</code></label>' +
              '<label class="w-mem-fld w-mem-anc-wrap"><span>' + ctx.esc(t.anchorLbl) + '</span>' +
                '<select class="w-select w-mem-anc">' +
                  '<option value="beg">' + ctx.esc(t.ancBeg) + '</option>' +
                  '<option value="cur">' + ctx.esc(t.ancCur) + '</option>' +
                  '<option value="end">' + ctx.esc(t.ancEnd) + '</option>' +
                '</select></label>' +
              '<label class="w-mem-fld w-mem-off-wrap"><span>' + ctx.esc(t.offLbl) + '</span>' +
                '<input type="number" class="w-input w-mem-off" value="' + state.offset + '"></label>' +
              '<label class="w-mem-fld w-mem-scan-wrap"><span>' + ctx.esc(t.scanSubLbl) + '</span>' +
                '<select class="w-select w-mem-scmod">' +
                  '<option value="stream">' + ctx.esc(t.scStream) + '</option>' +
                  '<option value="pscan">' + ctx.esc(t.scPscan) + '</option>' +
                  '<option value="rscan">' + ctx.esc(t.scRscan) + '</option>' +
                '</select></label>' +
              '<button type="button" class="w-btn w-mem-atomic" aria-pressed="' + state.atomicRecord + '">' + ctx.esc(t.atomicLbl) + '</button>' +
            '</div>' +
          '</div>' +
          '<div class="w-mem-ctrl"></div>' +
          '<div class="w-mem-body">' +
            '<div class="w-mem-telemetry"></div>' +
            '<div class="w-mem-banner callout note"></div>' +
            '<div class="w-mem-grids">' +
              '<div class="w-mem-pane">' +
                '<div class="w-mem-pane-head"><span class="w-label w-mem-ram-lbl"></span><div class="w-mem-ptrs"></div></div>' +
                '<div class="w-mem-ram-grid"></div>' +
                '<div class="w-mem-target-box" style="display:none"></div>' +
              '</div>' +
              '<div class="w-mem-pane">' +
                '<div class="w-mem-pane-head"><span class="w-label w-mem-disk-lbl"></span><span class="w-mem-disk-badge badge"></span></div>' +
                '<div class="w-mem-disk-grid"></div>' +
              '</div>' +
            '</div>' +
            '<div class="w-mem-code"></div>' +
          '</div>' +
        '</div>';

      const valEl = el.querySelector('.w-mem-val');
      const capEl = el.querySelector('.w-mem-cap');
      const capLblEl = el.querySelector('.w-mem-cap-lbl');
      const capValEl = el.querySelector('.w-mem-cap-val');
      const offWrap = el.querySelector('.w-mem-off-wrap');
      const ancWrap = el.querySelector('.w-mem-anc-wrap');
      const ancEl = el.querySelector('.w-mem-anc');
      const offEl = el.querySelector('.w-mem-off');
      const scanWrap = el.querySelector('.w-mem-scan-wrap');
      const scModEl = el.querySelector('.w-mem-scmod');
      const atomicBtn = el.querySelector('.w-mem-atomic');
      const ctrlHost = el.querySelector('.w-mem-ctrl');
      const telEl = el.querySelector('.w-mem-telemetry');
      const bannerEl = el.querySelector('.w-mem-banner');
      const ramLblEl = el.querySelector('.w-mem-ram-lbl');
      const ptrsEl = el.querySelector('.w-mem-ptrs');
      const ramGridHost = el.querySelector('.w-mem-ram-grid');
      const targetBox = el.querySelector('.w-mem-target-box');
      const diskLblEl = el.querySelector('.w-mem-disk-lbl');
      const diskBadge = el.querySelector('.w-mem-disk-badge');
      const diskGridHost = el.querySelector('.w-mem-disk-grid');
      const codeHost = el.querySelector('.w-mem-code');

      let ramGrid = null;
      let ramGridCap = 0;
      let diskGrid = null;
      let diskGridCap = 0;
      let codeApi = null;

      function ensureGrids(rCap, dCap) {
        if (!ramGrid || ramGridCap !== rCap) {
          ramGrid = FIO.anim.byteGrid(ramGridHost, { cells: rCap, cols: Math.min(16, Math.max(8, rCap)) });
          ramGridCap = rCap;
        }
        if (!diskGrid || diskGridCap !== dCap) {
          diskGrid = FIO.anim.byteGrid(diskGridHost, { cells: dCap, cols: 16 });
          diskGridCap = dCap;
        }
      }

      const tl = FIO.anim.timeline([], {
        intervalMs: 750,
        reducedMotion: ctx.reducedMotion,
        onStep(step) {
          if (!step) return;
          ensureGrids(step.ramCap, step.diskCap);

          // Update RAM grid
          ramGrid.clear(0);
          for (let i = 0; i < step.ramCap; i++) {
            const c = ramGrid.cells[i];
            c.classList.remove('is-begin', 'is-curr', 'is-end', 'unallocated');
            if (step.ramEnd === 0 && state.mode === 'print-buffered' && step.kind === 'init') {
              c.style.opacity = '0.35';
              c.classList.add('unallocated');
            } else {
              c.style.opacity = (state.mode === 'scan' && i >= step.ramEnd) ? '0.35' : '1';
              if (step.ramBytes[i] || step.ramColors[i]) {
                ramGrid.setByte(i, step.ramBytes[i], step.ramColors[i]);
              }
            }
          }
          if (step.ramHighlight) ramGrid.highlight(step.ramHighlight);

          // Update Disk / Region grid
          diskGrid.clear(0);
          for (let i = 0; i < step.diskCap; i++) {
            diskGrid.cells[i].style.opacity = '1';
            if (step.diskBytes[i] || step.diskColors[i]) {
              diskGrid.setByte(i, step.diskBytes[i], step.diskColors[i]);
            }
            if (step.diskErrCells && step.diskErrCells.includes(i)) {
              diskGrid.cells[i].classList.add('err');
            }
          }
          if (step.diskHighlight) diskGrid.highlight(step.diskHighlight);

          // Pointer markers
          const bStr = step.ramEnd === 0 && state.mode === 'print-buffered' && step.kind === 'init' ? 'null' : ('+' + step.ramBegin);
          const cStr = step.ramEnd === 0 && state.mode === 'print-buffered' && step.kind === 'init' ? 'null' : ('+' + step.ramCurr);
          const eStr = step.ramEnd === 0 && state.mode === 'print-buffered' && step.kind === 'init' ? 'null' : ('+' + step.ramEnd);
          ptrsEl.innerHTML =
            '<span class="w-chip w-mem-ptr-b">' + ctx.esc(t.ptrBegin) + '=' + ctx.esc(bStr) + '</span>' +
            '<span class="w-chip w-mem-ptr-c">' + ctx.esc(t.ptrCurr) + '=' + ctx.esc(cStr) + '</span>' +
            '<span class="w-chip w-mem-ptr-e">' + ctx.esc(t.ptrEnd) + '=' + ctx.esc(eStr) + '</span>';

          // Target value visualization for scan
          if (state.mode === 'scan') {
            targetBox.style.display = '';
            const valDisp = step.parsedValue != null ? String(step.parsedValue) : '—';
            const leHtml = step.targetBytes
              ? step.targetBytes.map((b) => '<span class="w-mem-le-byte">' + hex2(b) + '</span>').join('')
              : '<span class="w-mem-le-empty">.. .. .. ..</span>';
            targetBox.innerHTML =
              '<span class="w-label">' + ctx.esc(t.targetVarLbl) + '</span>' +
              '<code class="w-mem-tval">x = ' + ctx.esc(valDisp) + '</code>' +
              '<span class="w-mem-le-row">' + leHtml + '</span>';
          } else {
            targetBox.style.display = 'none';
          }

          // Telemetry bar
          const sigmaTxt = step.sigma == null
            ? t.sigmaNA
            : (state.mode === 'pprint' || (state.mode === 'scan' && state.scanModel === 'pscan')
              ? ('σ = ' + step.sigma + ' (' + t.sigmaLocked + ')')
              : ('σ = ' + step.sigma));
          let retTxt = t.okDone;
          let retCls = 'ok';
          if (!step.ok) {
            retCls = 'err';
            retTxt = step.error === 'end_pos' ? t.errEndPos
              : (step.error === 'neg_offset' ? t.errNegOff
                : (step.error === 'overflow' ? t.errOvf
                  : (step.error === 'end_of_file' ? t.errEof : t.errInvalid)));
          } else if (state.mode === 'pprint' || state.mode === 'rprint' || (state.mode === 'scan' && state.scanModel !== 'stream')) {
            retTxt = 'offset = ' + step.fileOffset + (step.parsedValue != null ? ' · x=' + step.parsedValue : '');
          } else if (state.mode === 'scan' && step.parsedValue != null) {
            retTxt = 'x = ' + step.parsedValue + ' · consumed = ' + step.consumed;
          } else if (step.kind !== 'done' && step.phase !== 'done') {
            retCls = 'info';
            retTxt = 'curr - begin = ' + step.currDelta;
          }

          telEl.innerHTML =
            '<div class="w-mem-tel-item"><span>' + ctx.esc(t.deltaLbl) + '</span><code>' + step.currDelta + ' B</code></div>' +
            '<div class="w-mem-tel-item"><span>' + ctx.esc(t.sigmaLbl) + '</span><code>' + ctx.esc(sigmaTxt) + '</code></div>' +
            '<div class="w-mem-tel-item"><span>' + ctx.esc(t.flushLbl) + '</span><code>' + step.flushes + ' / ' + step.syscalls + '</code></div>' +
            '<div class="w-mem-tel-item"><span>' + ctx.esc(t.retLbl) + '</span><span class="badge ' + retCls + '">' + ctx.esc(retTxt) + '</span></div>';

          // Disk badge
          diskBadge.className = 'w-mem-disk-badge badge ' + (step.ok ? 'info' : 'err');
          diskBadge.textContent = state.mode === 'rprint'
            ? ('[0, ' + step.diskCap + ') · dirty=' + step.dirtyBytes + ' B')
            : (state.mode === 'scan'
              ? ('consumed=' + step.consumed + ' B · off=' + step.fileOffset)
              : ('offset=' + step.fileOffset + (step.sigma != null ? ' · σ=' + step.sigma : '')));

          // Narration banner
          const pair = (t.nar && t.nar[step.titleKey]) || [step.titleKey, ''];
          bannerEl.className = 'w-mem-banner callout ' + (!step.ok ? 'danger' : (step.kind === 'flush' || step.kind === 'syscall' ? 'tip' : 'note'));
          bannerEl.innerHTML =
            '<p class="callout-title">' + ctx.esc(interp(pair[0], step.detailParams)) + '</p>' +
            '<p>' + ctx.esc(interp(pair[1], step.detailParams)) + '</p>';

          if (codeApi) codeApi.setLine(step.codeLine);
        }
      });

      const ctrl = FIO.anim.controls(ctrlHost, tl, ctx);

      function syncControls() {
        el.querySelectorAll('.w-mem-mode-btn').forEach((b) => {
          b.setAttribute('aria-pressed', String(b.dataset.m === state.mode));
        });
        capLblEl.textContent = state.mode === 'print-unbuffered' ? t.stackCapLbl
          : (state.mode === 'rprint' ? t.regCapLbl
            : (state.mode === 'scan' ? t.winCapLbl : t.bufCapLbl));
        capValEl.textContent = state.bufSize + ' B';
        capEl.value = String(state.bufSize);
        valEl.value = state.value;
        const isReg = state.mode === 'rprint' || (state.mode === 'scan' && state.scanModel === 'rscan');
        if (isReg && state.anchor === 'cur') state.anchor = 'beg';
        ancEl.value = state.anchor;
        const curOpt = ancEl.querySelector('option[value="cur"]');
        if (curOpt) curOpt.disabled = isReg;
        offEl.value = String(state.offset);
        scModEl.value = state.scanModel;

        const showOff = state.mode === 'pprint' || state.mode === 'rprint' || (state.mode === 'scan' && state.scanModel !== 'stream');
        ancWrap.style.display = showOff ? '' : 'none';
        offWrap.style.display = showOff ? '' : 'none';
        scanWrap.style.display = state.mode === 'scan' ? '' : 'none';
        atomicBtn.style.display = state.mode === 'rprint' ? '' : 'none';
        atomicBtn.setAttribute('aria-pressed', String(state.atomicRecord));

        ramLblEl.textContent = state.mode === 'print-buffered' ? t.ramTitleBuf
          : (state.mode === 'print-unbuffered' || state.mode === 'pprint' ? t.ramTitleStack
            : (state.mode === 'rprint' ? t.ramTitleStage : t.ramTitleIn));
        diskLblEl.textContent = state.mode === 'rprint' ? t.diskTitleReg
          : (state.mode === 'scan' ? t.diskTitleSrc : t.diskTitleFile);
      }

      function rebuild() {
        syncControls();
        codeApi = FIO.anim.codePanel(codeHost, buildCppSnippet(state), 'cpp', { title: t.codeTitle });
        const sim = buildMemoryAnimSteps(state);
        tl.setSteps(sim.steps, false);
      }

      el.querySelectorAll('.w-mem-mode-btn').forEach((b) => b.addEventListener('click', () => {
        const nextMode = b.dataset.m;
        if (nextMode === state.mode) return;
        state.mode = nextMode;
        const d = MODE_DEFAULTS[nextMode];
        if (!userEditedVal) state.value = d.value;
        if (!userEditedCap) state.bufSize = d.bufSize;
        if (!userEditedOff) state.offset = d.offset;
        rebuild();
      }));

      valEl.addEventListener('input', () => { userEditedVal = true; state.value = valEl.value; rebuild(); });
      capEl.addEventListener('input', () => { userEditedCap = true; state.bufSize = Math.max(4, Math.min(32, Number(capEl.value) || 8)); rebuild(); });
      ancEl.addEventListener('change', () => { state.anchor = ancEl.value; rebuild(); });
      offEl.addEventListener('input', () => { userEditedOff = true; state.offset = Math.trunc(Number(offEl.value) || 0); rebuild(); });
      scModEl.addEventListener('change', () => { state.scanModel = scModEl.value; rebuild(); });
      atomicBtn.addEventListener('click', () => { state.atomicRecord = !state.atomicRecord; rebuild(); });

      rebuild();
      return { destroy() { tl.destroy(); ctrl.destroy(); } };
    }
  });
})();
