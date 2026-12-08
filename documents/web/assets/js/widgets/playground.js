/* =========================================================================
   playground widget: Full-stack CDP + SRP + Manipulator + Execution
   Indicators interactive sandbox with 5 synchronized output panels:
   1) Concept classification   2) Live C++26 codegen   3) Execution trace
   4) Memory/file byte grid    5) Exact C++ return value / exception
   ========================================================================= */
(function () {
  'use strict';

  const root = typeof window !== 'undefined' ? window : globalThis;
  const FIO = (root.FIO = root.FIO || {});
  FIO.widgets = FIO.widgets || {};
  if (typeof FIO.widget !== 'function') {
    FIO.widget = function (name, def) { FIO.widgets[name] = def; };
  }

  const MODELS = ['stream', 'positioned', 'region'];
  const ANCHORS = ['beg', 'cur', 'end'];
  const OPS = ['print', 'scan', 'to', 'transmit'];
  const DEVICES = ['obuf_file', 'native_file', 'oregion_view', 'std::string'];
  const ARG_FMTS = ['raw', 'hex', 'hexupper', 'fixed', 'left'];
  const SCAN_TARGETS = ['decimal', 'hex_get', 'hex0x_get', 'string'];
  const DURABILITIES = ['none', 'dsync', 'fsync', 'fullfsync', 'persist'];

  const PRESETS = {
    'stream-print': {
      model: 'stream', dstModel: 'region', op: 'print', device: 'obuf_file',
      arg1: 'id=', arg1Fmt: 'raw', arg1Width: 8, arg1Fill: '_', arg1Prec: 2,
      arg2: '255', arg2Fmt: 'hex', arg2Width: 6, arg2Fill: ' ', arg2Prec: 2,
      appendNewline: false, toKind: 'to',
      scanInput: '  429 next', scanTarget: 'decimal',
      transmitData: 'STREAM_TO_REGION',
      bufCap: 32, offset: 0, anchor: 'beg',
      async: false, parallel: false, poolSize: 4,
      txAtomic: false, txTorn: false, txDurability: 'none'
    },
    'positioned-async-dsync': {
      model: 'positioned', dstModel: 'region', op: 'print', device: 'native_file',
      arg1: 'WAL=', arg1Fmt: 'raw', arg1Width: 8, arg1Fill: '_', arg1Prec: 2,
      arg2: '4096', arg2Fmt: 'hexupper', arg2Width: 6, arg2Fill: ' ', arg2Prec: 2,
      appendNewline: false, toKind: 'to',
      scanInput: '  429 next', scanTarget: 'decimal',
      transmitData: 'STREAM_TO_REGION',
      bufCap: 32, offset: 4, anchor: 'beg',
      async: true, parallel: false, poolSize: 4,
      txAtomic: false, txTorn: false, txDurability: 'dsync'
    },
    'region-parallel-atomic': {
      model: 'region', dstModel: 'region', op: 'print', device: 'oregion_view',
      arg1: 'NODE=', arg1Fmt: 'left', arg1Width: 8, arg1Fill: '_', arg1Prec: 2,
      arg2: '3.14159', arg2Fmt: 'fixed', arg2Width: 6, arg2Fill: ' ', arg2Prec: 2,
      appendNewline: false, toKind: 'to',
      scanInput: '  429 next', scanTarget: 'decimal',
      transmitData: 'STREAM_TO_REGION',
      bufCap: 24, offset: 0, anchor: 'beg',
      async: false, parallel: true, poolSize: 4,
      txAtomic: true, txTorn: false, txDurability: 'none'
    },
    'scan-parse': {
      model: 'positioned', dstModel: 'region', op: 'scan', device: 'native_file',
      arg1: 'id=', arg1Fmt: 'raw', arg1Width: 8, arg1Fill: '_', arg1Prec: 2,
      arg2: '42', arg2Fmt: 'raw', arg2Width: 6, arg2Fill: ' ', arg2Prec: 2,
      appendNewline: false, toKind: 'to',
      scanInput: '  0x2a next', scanTarget: 'hex0x_get',
      transmitData: 'STREAM_TO_REGION',
      bufCap: 32, offset: 2, anchor: 'beg',
      async: false, parallel: false, poolSize: 4,
      txAtomic: false, txTorn: false, txDurability: 'none'
    },
    'to-string': {
      model: 'stream', dstModel: 'region', op: 'to', device: 'std::string',
      arg1: '0x', arg1Fmt: 'raw', arg1Width: 8, arg1Fill: '_', arg1Prec: 2,
      arg2: '255', arg2Fmt: 'hexupper', arg2Width: 6, arg2Fill: ' ', arg2Prec: 2,
      appendNewline: false, toKind: 'to',
      scanInput: '  429 next', scanTarget: 'decimal',
      transmitData: 'STREAM_TO_REGION',
      bufCap: 32, offset: 0, anchor: 'beg',
      async: false, parallel: false, poolSize: 4,
      txAtomic: false, txTorn: false, txDurability: 'none'
    },
    'transmit-sr': {
      model: 'stream', dstModel: 'region', op: 'transmit', device: 'oregion_view',
      arg1: 'id=', arg1Fmt: 'raw', arg1Width: 8, arg1Fill: '_', arg1Prec: 2,
      arg2: '42', arg2Fmt: 'raw', arg2Width: 6, arg2Fill: ' ', arg2Prec: 2,
      appendNewline: false, toKind: 'to',
      scanInput: '  429 next', scanTarget: 'decimal',
      transmitData: 'STREAM_TO_REGION',
      bufCap: 24, offset: 4, anchor: 'beg',
      async: false, parallel: false, poolSize: 4,
      txAtomic: true, txTorn: false, txDurability: 'none'
    }
  };

  const S = {
    'zh-CN': {
      presetsLbl: '预设场景',
      pStream: 'Stream + hex',
      pPosAsync: 'Positioned + async + dsync',
      pRegPar: 'Region + parallel + atomic',
      pScan: 'Positioned pscan',
      pTo: 'io::to<std::string>',
      pTx: 'srtransmit (S → R)',
      modelLbl: '访问模型 (SRP)',
      mS: 'S · 流式', mP: 'P · 定位', mR: 'R · 区域',
      opLbl: '核心操作',
      opPrint: 'print', opScan: 'scan', opTo: 'to', opTransmit: 'transmit',
      devLbl: '目标设备 / 类型',
      dstLbl: '目标模型',
      capLbl: '缓冲/区域容量 (B)',
      anchorLbl: '基准锚点', ancBeg: 'mnp::beg', ancCur: 'mnp::cur', ancEnd: 'mnp::end',
      offLbl: '偏移 offset',
      arg1Lbl: '参数 1', arg2Lbl: '参数 2',
      fmtLbl: '格式', widthLbl: '宽度', fillLbl: '填充', precLbl: '精度',
      nlLbl: '换行 (ln)', concatLbl: 'concat_std (保留空格)',
      scanInpLbl: '输入文本', scanTgtLbl: '扫描目标',
      txDataLbl: '源流载荷',
      indLbl: '执行指示器',
      asyncLbl: 'mnp::async', parLbl: 'mnp::parallel', poolLbl: '线程 P',
      txAtomicLbl: 'tx::atomic_record', txTornLbl: 'tx::torn_safe', txDurLbl: '持久化',
      panel1: '1. CDP 概念分类 (Arguments & Endpoint)',
      panel2: '2. 实时 C++26 代码生成',
      panel3: '3. 分步执行追踪 (Dispatch · DAG · Shards · Tx)',
      panel4: '4. 内存与文件字节网格',
      panel5: '5. 精确 C++ 返回值与状态',
      canonLbl: '规范化端点类型',
      arg1Tag: '参数 1 概念', arg2Tag: '参数 2 概念', epTag: '端点 / 域概念', indTag: '指示器概念',
      compatOk: 'CDP 概念检查通过', compatErr: 'CDP 概念不匹配',
      retTypeLbl: 'C++ 返回类型', retValLbl: '运行时返回值 / 异常',
      asyncNoteLbl: '异步等待', needAwait: '需要 .get() 或 co_await', syncDone: '同步直接完成',
      dagLbl: '观察点 (P, <)', shardsLbl: '并行分片 (Two-Pass Prefix Sum)',
      toSpaceWarn: 'io::to<std::string> 使用空格分词扫描；如需保留空格请切换 concat_std。',
      stepNarrations: {
        concept_ok: ['CDP 编译期概念验证通过', '规范化端点与参数满足全部约束，选择最优派发路径：{path}。'],
        concept_err: ['CDP 编译期静态约束失败', '选定设备 {dev} 不满足 {model} 模型的 {op} 概念要求：{reason}。'],
        par_shards: ['Pass 1 & 2 · work_stealing_pool 分片与前缀和', '{pool} 个线程并行格式化各操作数并计算排他前缀和偏移 [{offs}]。'],
        par_serial: ['定理 18 · pool=1 单线程零开销退化', '线程池大小为 1 时直接跳过 slab 与前缀和，单遍直写目标。'],
        tx_guard_ok: ['Tx 前置边界与对齐检查通过', '偏移 {off}、总长 {len} B 在容量 {cap} B 内；若启用 torn_safe 已验证块对齐。'],
        tx_guard_fail: ['Tx / Region 越界或负偏移拦截', '{reason}（atomic_record={atomic} → 脏字节={dirty} B）。'],
        async_dag: ['mnp::async 观察点 (P, <) 与环提交', 'p_issue(complete) → p_submit(started) → p_commit(pending) → p_done(complete)。'],
        exec_done: ['执行完成与持久化屏障', '字节窗口已更新（共 {len} B，σ={sigma}），durability={dur}，返回 {ret}。']
      }
    },
    'zh-TW': {
      presetsLbl: '預設場景',
      pStream: 'Stream + hex',
      pPosAsync: 'Positioned + async + dsync',
      pRegPar: 'Region + parallel + atomic',
      pScan: 'Positioned pscan',
      pTo: 'io::to<std::string>',
      pTx: 'srtransmit (S → R)',
      modelLbl: '存取模型 (SRP)',
      mS: 'S · 串流', mP: 'P · 定位', mR: 'R · 區域',
      opLbl: '核心操作',
      opPrint: 'print', opScan: 'scan', opTo: 'to', opTransmit: 'transmit',
      devLbl: '目標裝置 / 型別',
      dstLbl: '目標模型',
      capLbl: '緩衝/區域容量 (B)',
      anchorLbl: '基準錨點', ancBeg: 'mnp::beg', ancCur: 'mnp::cur', ancEnd: 'mnp::end',
      offLbl: '位移 offset',
      arg1Lbl: '參數 1', arg2Lbl: '參數 2',
      fmtLbl: '格式', widthLbl: '寬度', fillLbl: '填充', precLbl: '精度',
      nlLbl: '換行 (ln)', concatLbl: 'concat_std (保留空格)',
      scanInpLbl: '輸入文字', scanTgtLbl: '掃描目標',
      txDataLbl: '來源串流載荷',
      indLbl: '執行指示器',
      asyncLbl: 'mnp::async', parLbl: 'mnp::parallel', poolLbl: '執行緒 P',
      txAtomicLbl: 'tx::atomic_record', txTornLbl: 'tx::torn_safe', txDurLbl: '持久化',
      panel1: '1. CDP 概念分類 (Arguments & Endpoint)',
      panel2: '2. 即時 C++26 程式碼產生',
      panel3: '3. 分步執行追蹤 (Dispatch · DAG · Shards · Tx)',
      panel4: '4. 記憶體與檔案位元組網格',
      panel5: '5. 精確 C++ 回傳值與狀態',
      canonLbl: '規範化端點型別',
      arg1Tag: '參數 1 概念', arg2Tag: '參數 2 概念', epTag: '端點 / 域概念', indTag: '指示器概念',
      compatOk: 'CDP 概念檢查通過', compatErr: 'CDP 概念不相符',
      retTypeLbl: 'C++ 回傳型別', retValLbl: '執行期回傳值 / 例外',
      asyncNoteLbl: '非同步等待', needAwait: '需要 .get() 或 co_await', syncDone: '同步直接完成',
      dagLbl: '觀察點 (P, <)', shardsLbl: '平行分片 (Two-Pass Prefix Sum)',
      toSpaceWarn: 'io::to<std::string> 使用空白分詞掃描；若需保留空格請切換 concat_std。',
      stepNarrations: {
        concept_ok: ['CDP 編譯期概念驗證通過', '規範化端點與參數滿足全部約束，選擇最佳分派路徑：{path}。'],
        concept_err: ['CDP 編譯期靜態約束失敗', '選定裝置 {dev} 不滿足 {model} 模型的 {op} 概念要求：{reason}。'],
        par_shards: ['Pass 1 & 2 · work_stealing_pool 分片與前綴和', '{pool} 個執行緒平行格式化各運算元並計算排他前綴和位移 [{offs}]。'],
        par_serial: ['定理 18 · pool=1 單執行緒零開銷退化', '執行緒池大小為 1 時直接跳過 slab 與前綴和，單遍直寫目標。'],
        tx_guard_ok: ['Tx 前置邊界與對齊檢查通過', '位移 {off}、總長 {len} B 在容量 {cap} B 內；若啟用 torn_safe 已驗證區塊對齊。'],
        tx_guard_fail: ['Tx / Region 越界或負位移攔截', '{reason}（atomic_record={atomic} → 髒位元組={dirty} B）。'],
        async_dag: ['mnp::async 觀察點 (P, <) 與環提交', 'p_issue(complete) → p_submit(started) → p_commit(pending) → p_done(complete)。'],
        exec_done: ['執行完成與持久化屏障', '位元組視窗已更新（共 {len} B，σ={sigma}），durability={dur}，回傳 {ret}。']
      }
    },
    en: {
      presetsLbl: 'Presets',
      pStream: 'Stream + hex',
      pPosAsync: 'Positioned + async + dsync',
      pRegPar: 'Region + parallel + atomic',
      pScan: 'Positioned pscan',
      pTo: 'io::to<std::string>',
      pTx: 'srtransmit (S → R)',
      modelLbl: 'Access Model (SRP)',
      mS: 'S · Stream', mP: 'P · Positioned', mR: 'R · Region',
      opLbl: 'Operation',
      opPrint: 'print', opScan: 'scan', opTo: 'to', opTransmit: 'transmit',
      devLbl: 'Device / Target',
      dstLbl: 'Dest Model',
      capLbl: 'Buf / Region Cap (B)',
      anchorLbl: 'Anchor', ancBeg: 'mnp::beg', ancCur: 'mnp::cur', ancEnd: 'mnp::end',
      offLbl: 'Offset',
      arg1Lbl: 'Arg 1', arg2Lbl: 'Arg 2',
      fmtLbl: 'Formatter', widthLbl: 'Width', fillLbl: 'Fill', precLbl: 'Prec',
      nlLbl: 'println (\\n)', concatLbl: 'concat_std (keep spaces)',
      scanInpLbl: 'Input Text', scanTgtLbl: 'Scan Target',
      txDataLbl: 'Source Payload',
      indLbl: 'Execution Indicators',
      asyncLbl: 'mnp::async', parLbl: 'mnp::parallel', poolLbl: 'Pool P',
      txAtomicLbl: 'tx::atomic_record', txTornLbl: 'tx::torn_safe', txDurLbl: 'Durability',
      panel1: '1. CDP Concept Classification',
      panel2: '2. Live C++26 Codegen',
      panel3: '3. Step-by-Step Execution Trace',
      panel4: '4. Memory & File Byte Grid',
      panel5: '5. Exact C++ Return Value',
      canonLbl: 'Canonical Endpoint Type',
      arg1Tag: 'Arg 1 Concepts', arg2Tag: 'Arg 2 Concepts', epTag: 'Endpoint / Domain Concepts', indTag: 'Indicator Concepts',
      compatOk: 'CDP Concept Check Passed', compatErr: 'CDP Concept Mismatch',
      retTypeLbl: 'C++ Return Type', retValLbl: 'Runtime Result / Exception',
      asyncNoteLbl: 'Async Wait', needAwait: 'Requires .get() or co_await', syncDone: 'Synchronous return',
      dagLbl: 'Observation Points (P, <)', shardsLbl: 'Parallel Shards (Two-Pass Prefix Sum)',
      toSpaceWarn: 'io::to<std::string> tokenizes at whitespace; use concat_std to preserve spaces.',
      stepNarrations: {
        concept_ok: ['CDP Compile-Time Concept Check Passed', 'Normalized endpoint and operands satisfy constraints; dispatch selects {path}.'],
        concept_err: ['CDP Concept Constraint Rejected', 'Selected device {dev} does not model {model} for {op}: {reason}.'],
        par_shards: ['Pass 1 & 2 · work_stealing_pool Shards & Prefix Sum', '{pool} workers format operands concurrently and place disjoint intervals [{offs}].'],
        par_serial: ['Theorem 18 · pool=1 Single-Thread Bypass', 'Pool size 1 skips temporary slabs and prefix sum, emitting in one direct pass.'],
        tx_guard_ok: ['Pre-Write Bounds & Alignment Verified', 'Offset {off} + {len} B fits inside capacity {cap} B; torn_safe alignment checked.'],
        tx_guard_fail: ['Bounds / Offset Guard Trap', '{reason} (atomic_record={atomic} → dirty bytes = {dirty} B).'],
        async_dag: ['mnp::async Observation Points (P, <) & Ring Submit', 'p_issue(complete) → p_submit(started) → p_commit(pending) → p_done(complete).'],
        exec_done: ['Execution & Durability Barrier Complete', 'Target byte grid updated ({len} B, σ={sigma}), durability={dur}, returned {ret}.']
      }
    },
    ja: {
      presetsLbl: 'プリセット',
      pStream: 'Stream + hex',
      pPosAsync: 'Positioned + async + dsync',
      pRegPar: 'Region + parallel + atomic',
      pScan: 'Positioned pscan',
      pTo: 'io::to<std::string>',
      pTx: 'srtransmit (S → R)',
      modelLbl: 'アクセスモデル (SRP)',
      mS: 'S · ストリーム', mP: 'P · 位置指定', mR: 'R · 領域',
      opLbl: '基本操作',
      opPrint: 'print', opScan: 'scan', opTo: 'to', opTransmit: 'transmit',
      devLbl: 'デバイス / 型',
      dstLbl: '出力先モデル',
      capLbl: 'バッファ/領域容量 (B)',
      anchorLbl: '基準アンカー', ancBeg: 'mnp::beg', ancCur: 'mnp::cur', ancEnd: 'mnp::end',
      offLbl: 'オフセット',
      arg1Lbl: '引数 1', arg2Lbl: '引数 2',
      fmtLbl: '書式', widthLbl: '幅', fillLbl: '埋め文字', precLbl: '精度',
      nlLbl: '改行 (ln)', concatLbl: 'concat_std (空白保持)',
      scanInpLbl: '入力テキスト', scanTgtLbl: 'スキャン先',
      txDataLbl: '転送元データ',
      indLbl: '実行指示子',
      asyncLbl: 'mnp::async', parLbl: 'mnp::parallel', poolLbl: 'スレッド P',
      txAtomicLbl: 'tx::atomic_record', txTornLbl: 'tx::torn_safe', txDurLbl: '永続性',
      panel1: '1. CDP コンセプト分類',
      panel2: '2. ライブ C++26 コード生成',
      panel3: '3. ステップ実行トレース',
      panel4: '4. メモリ / ファイルバイトグリッド',
      panel5: '5. 正確な C++ 戻り値',
      canonLbl: '正規化後のエンドポイント型',
      arg1Tag: '引数 1 コンセプト', arg2Tag: '引数 2 コンセプト', epTag: 'デバイス / 領域コンセプト', indTag: '指示子コンセプト',
      compatOk: 'CDP 制約に適合', compatErr: 'CDP 制約エラー',
      retTypeLbl: 'C++ 戻り値型', retValLbl: '実行時戻り値 / 例外',
      asyncNoteLbl: '非同期待機', needAwait: '.get() または co_await が必要', syncDone: '同期返却',
      dagLbl: '観察点 (P, <)', shardsLbl: '並列シャード (Two-Pass Prefix Sum)',
      toSpaceWarn: 'io::to<std::string> は空白で区切ります。空白を含めるには concat_std を使用してください。',
      stepNarrations: {
        concept_ok: ['CDP コンパイル時コンセプト検証成功', '正規化後の型が制約を満たし、最適パス {path} を選択しました。'],
        concept_err: ['CDP コンセプト制約不一致', '選択した {dev} は {model} の {op} 要件を満たしません：{reason}。'],
        par_shards: ['Pass 1 & 2 · 並列シャード整形とプレフィックス和', '{pool} ワーカーが並列に整形し排他オフセット [{offs}] へ配置します。'],
        par_serial: ['定理 18 · pool=1 単一スレッド縮退', 'プールサイズ 1 では一時スラブとプレフィックス和を省略し直接出力します。'],
        tx_guard_ok: ['書き込み前境界・アライメント検査合格', 'offset={off}、長さ {len} B は容量 {cap} B 内に収まっています。'],
        tx_guard_fail: ['境界 / 負オフセットガード発動', '{reason}（atomic_record={atomic} → 汚染 {dirty} B）。'],
        async_dag: ['mnp::async 観察点 (P, <) とリング投入', 'p_issue(complete) → p_submit(started) → p_commit(pending) → p_done(complete)。'],
        exec_done: ['実行完了および永続化バリア', 'バイトグリッド更新（{len} B, σ={sigma}）、durability={dur}、戻り値 {ret}。']
      }
    },
    de: {
      presetsLbl: 'Voreinstellungen',
      pStream: 'Stream + hex',
      pPosAsync: 'Positioned + async + dsync',
      pRegPar: 'Region + parallel + atomic',
      pScan: 'Positioned pscan',
      pTo: 'io::to<std::string>',
      pTx: 'srtransmit (S → R)',
      modelLbl: 'Zugriffsmodell (SRP)',
      mS: 'S · Stream', mP: 'P · Positioniert', mR: 'R · Region',
      opLbl: 'Operation',
      opPrint: 'print', opScan: 'scan', opTo: 'to', opTransmit: 'transmit',
      devLbl: 'Gerät / Zieltyp',
      dstLbl: 'Zielmodell',
      capLbl: 'Puffer-/Regionskap. (B)',
      anchorLbl: 'Anker', ancBeg: 'mnp::beg', ancCur: 'mnp::cur', ancEnd: 'mnp::end',
      offLbl: 'Offset',
      arg1Lbl: 'Arg 1', arg2Lbl: 'Arg 2',
      fmtLbl: 'Format', widthLbl: 'Breite', fillLbl: 'Füllz.', precLbl: 'Präz.',
      nlLbl: 'println (\\n)', concatLbl: 'concat_std (Leerzeichen)',
      scanInpLbl: 'Eingabetext', scanTgtLbl: 'Scan-Ziel',
      txDataLbl: 'Quelldaten',
      indLbl: 'Ausführungsindikatoren',
      asyncLbl: 'mnp::async', parLbl: 'mnp::parallel', poolLbl: 'Threads P',
      txAtomicLbl: 'tx::atomic_record', txTornLbl: 'tx::torn_safe', txDurLbl: 'Dauerhaftigkeit',
      panel1: '1. CDP-Konzeptklassifikation',
      panel2: '2. Live C++26-Codegenerierung',
      panel3: '3. Schrittweise Ausführungsspur',
      panel4: '4. Speicher- & Datei-Bytegitter',
      panel5: '5. Exakter C++-Rückgabewert',
      canonLbl: 'Kanonischer Endpunkttyp',
      arg1Tag: 'Arg 1 Konzepte', arg2Tag: 'Arg 2 Konzepte', epTag: 'Endpunkt-/Domänenkonzepte', indTag: 'Indikatorkonzepte',
      compatOk: 'CDP-Konzeptprüfung bestanden', compatErr: 'CDP-Konzeptfehler',
      retTypeLbl: 'C++-Rückgabetyp', retValLbl: 'Laufzeitwert / Ausnahme',
      asyncNoteLbl: 'Async-Warten', needAwait: 'Erfordert .get() oder co_await', syncDone: 'Synchroner Rückgabewert',
      dagLbl: 'Beobachtungspunkte (P, <)', shardsLbl: 'Parallele Shards (Präfixsumme)',
      toSpaceWarn: 'io::to<std::string> trennt an Leerzeichen; für volle Strings concat_std wählen.',
      stepNarrations: {
        concept_ok: ['CDP-Konzeptprüfung bestanden', 'Normalisierte Typen erfüllen alle Constraints; Dispatch wählt {path}.'],
        concept_err: ['CDP-Konzeptbedingung verletzt', 'Gerät {dev} erfüllt nicht die {model}-Anforderungen für {op}: {reason}.'],
        par_shards: ['Pass 1 & 2 · work_stealing_pool & Präfixsumme', '{pool} Worker formatieren parallel und belegen disjunkte Intervalle [{offs}].'],
        par_serial: ['Theorem 18 · pool=1 Serieller Bypass', 'Bei Poolgröße 1 entfallen Slabs und Präfixsumme zugunsten eines Direktschreibens.'],
        tx_guard_ok: ['Grenz- & Ausrichtungsprüfung bestanden', 'Offset {off} + {len} B passt in Kapazität {cap} B; torn_safe geprüft.'],
        tx_guard_fail: ['Grenz- / Offset-Wächter ausgelöst', '{reason} (atomic_record={atomic} → schmutzige Bytes = {dirty} B).'],
        async_dag: ['mnp::async Beobachtungspunkte (P, <) & Ring-Submit', 'p_issue(complete) → p_submit(started) → p_commit(pending) → p_done(complete).'],
        exec_done: ['Ausführung & Sync-Barriere abgeschlossen', 'Bytegitter aktualisiert ({len} B, σ={sigma}), durability={dur}, Rückgabe {ret}.']
      }
    }
  };

  function encodeUtf8(str) {
    const s = String(str == null ? '' : str);
    if (typeof TextEncoder !== 'undefined') return Array.from(new TextEncoder().encode(s));
    const out = [];
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
    return out;
  }

  function normalizeConfig(config) {
    config = config || {};
    const presetName = config.preset && PRESETS[config.preset] ? config.preset : null;
    const base = presetName ? PRESETS[presetName] : PRESETS['region-parallel-atomic'];
    const merged = Object.assign({}, base, config);
    if (!MODELS.includes(merged.model)) merged.model = 'region';
    if (!MODELS.includes(merged.dstModel)) merged.dstModel = 'region';
    if (!OPS.includes(merged.op)) merged.op = 'print';
    if (!DEVICES.includes(merged.device)) merged.device = 'oregion_view';
    if (!ARG_FMTS.includes(merged.arg1Fmt)) merged.arg1Fmt = 'raw';
    if (!ARG_FMTS.includes(merged.arg2Fmt)) merged.arg2Fmt = 'raw';
    if (!SCAN_TARGETS.includes(merged.scanTarget)) merged.scanTarget = 'decimal';
    if (!DURABILITIES.includes(merged.txDurability)) merged.txDurability = 'none';
    merged.arg1Width = Math.max(1, Math.min(24, Math.trunc(Number(merged.arg1Width) || 8)));
    merged.arg2Width = Math.max(1, Math.min(24, Math.trunc(Number(merged.arg2Width) || 6)));
    merged.arg1Prec = Math.max(0, Math.min(8, Math.trunc(Number(merged.arg1Prec) ?? 2)));
    merged.arg2Prec = Math.max(0, Math.min(8, Math.trunc(Number(merged.arg2Prec) ?? 2)));
    merged.arg1Fill = String(merged.arg1Fill || '_')[0] || '_';
    merged.arg2Fill = String(merged.arg2Fill || ' ')[0] || ' ';
    merged.bufCap = Math.max(4, Math.min(48, Math.trunc(Number(merged.bufCap) || 24)));
    merged.offset = Number.isFinite(Number(merged.offset)) ? Math.trunc(Number(merged.offset)) : 0;
    merged.anchor = ANCHORS.includes(merged.anchor) ? merged.anchor : 'beg';
    const effTarget = merged.op === 'transmit' ? merged.dstModel : merged.model;
    if (effTarget === 'region' && merged.anchor === 'cur') merged.anchor = 'beg';
    merged.poolSize = Math.max(1, Math.min(16, Math.trunc(Number(merged.poolSize) || 4)));
    merged.async = !!merged.async;
    merged.parallel = !!merged.parallel;
    merged.txAtomic = !!merged.txAtomic;
    merged.txTorn = !!merged.txTorn;
    merged.appendNewline = !!merged.appendNewline;
    merged.toKind = merged.toKind === 'concat_std' ? 'concat_std' : 'to';
    merged.preset = presetName;
    return merged;
  }

  function parseBigIntStrict(str) {
    const s = String(str).trim();
    if (!/^[+-]?(?:0[xX][0-9a-fA-F]+|\d+)$/.test(s)) return null;
    try { return BigInt(s); } catch (e) { return null; }
  }

  function formatArgValue(val, fmt, opts) {
    opts = opts || {};
    const raw = String(val == null ? '' : val);
    if (fmt === 'raw') {
      return { ok: true, text: raw, isLiteralInt: /^[+-]?\d+$/.test(raw.trim()), isLiteralFloat: /^[+-]?\d+\.\d+$/.test(raw.trim()) };
    }
    if (fmt === 'hex' || fmt === 'hexupper') {
      const bi = parseBigIntStrict(raw);
      if (bi === null) return { ok: false, error: 'non_integral_for_' + fmt, text: '' };
      let h = (bi < 0n ? -bi : bi).toString(16);
      if (fmt === 'hexupper') h = h.toUpperCase();
      return { ok: true, text: (bi < 0n ? '-' : '') + h, numVal: bi };
    }
    if (fmt === 'fixed') {
      const num = Number(raw.trim());
      if (!raw.trim() || !Number.isFinite(num)) return { ok: false, error: 'non_float_for_fixed', text: '' };
      const prec = Math.max(0, Math.min(8, Math.trunc(Number(opts.prec) ?? 2)));
      return { ok: true, text: num.toFixed(prec), numVal: num, prec };
    }
    if (fmt === 'left') {
      const w = Math.max(1, Math.min(24, Math.trunc(Number(opts.width) || 8)));
      const ch = String(opts.fill || ' ')[0] || ' ';
      return { ok: true, text: raw.padEnd(w, ch), width: w, fill: ch };
    }
    return { ok: true, text: raw };
  }

  function classifyArgConcepts(val, fmt) {
    if (fmt === 'raw') {
      const s = String(val == null ? '' : val).trim();
      if (/^[+-]?\d+$/.test(s)) return ['reserve_printable<char, int>', 'precise_reserve_printable<char, int>'];
      if (/^[+-]?\d+\.\d+$/.test(s)) return ['reserve_printable<char, double>', 'eager_materialization_safe_printable<char, double>'];
      return ['scatter_printable<char, std::string_view>', 'compiler_constant_printable<char, char const (&)[N]>'];
    }
    if (fmt === 'hex' || fmt === 'hexupper') {
      return ['reserve_printable<char, mnp::scalar_manip_t<...>>', 'precise_reserve_printable<char, ...>'];
    }
    if (fmt === 'fixed') {
      return ['dynamic_reserve_printable<char, mnp::scalar_manip_precision_t<...>>', 'printable<char, ...>'];
    }
    if (fmt === 'left') {
      return ['dynamic_reserve_printable<char, mnp::width_ch_t<scalar_placement::left, ...>>', 'printable<char, ...>'];
    }
    return ['printable<char, T>'];
  }

  function classify(config) {
    const cfg = normalizeConfig(config);
    const f1 = formatArgValue(cfg.arg1, cfg.arg1Fmt, { width: cfg.arg1Width, fill: cfg.arg1Fill, prec: cfg.arg1Prec });
    const f2 = formatArgValue(cfg.arg2, cfg.arg2Fmt, { width: cfg.arg2Width, fill: cfg.arg2Fill, prec: cfg.arg2Prec });

    const arg1Concepts = cfg.op === 'scan'
      ? (cfg.scanTarget === 'string'
        ? ['context_scannable<char, std::string>', 'contiguous_scannable<char, std::string>']
        : (cfg.scanTarget === 'decimal'
          ? ['contiguous_scannable<char, int>', 'precise_reserve_scannable<char, int>', 'context_scannable<char, int>']
          : ['contiguous_scannable<char, mnp::scalar_manip_t<...>>', 'context_scannable<char, ...>']))
      : (cfg.op === 'transmit' ? ['buffer_or_device_transfer'] : classifyArgConcepts(cfg.arg1, cfg.arg1Fmt));

    const arg2Concepts = (cfg.op === 'print' || cfg.op === 'to') ? classifyArgConcepts(cfg.arg2, cfg.arg2Fmt) : [];

    const epConcepts = [];
    let compatible = true;
    let incompatReason = '';

    if (cfg.op === 'to') {
      if (cfg.toKind === 'concat_std') {
        epConcepts.push('strlike<char, std::string>', 'V_out* -> std::string');
      } else {
        epConcepts.push('strlike<char, std::string>', 'context_scannable<char, std::string>', 'convertible_to<char, std::string, Args...>');
      }
      if (cfg.device !== 'std::string') {
        compatible = false;
        incompatReason = 'io::to/concat_std targets value type std::string, not device ' + cfg.device;
      }
    } else if (cfg.op === 'transmit') {
      epConcepts.push(
        cfg.model === 'stream' ? 'stream_input_device' : (cfg.model === 'positioned' ? 'positioned_byte_input_device' : 'region_byte_input_device'),
        cfg.dstModel === 'stream' ? 'stream_output_device' : (cfg.dstModel === 'positioned' ? 'positioned_byte_output_device' : 'region_byte_output_device')
      );
      if (cfg.device === 'std::string') {
        compatible = false;
        incompatReason = 'std::string is a value container, not an S/P/R endpoint for transmit';
      } else if (cfg.dstModel === 'region' && cfg.device !== 'oregion_view') {
        compatible = false;
        incompatReason = 'Destination model R requires region_byte_output_device (oregion_view)';
      } else if (cfg.dstModel === 'positioned' && cfg.device !== 'native_file') {
        compatible = false;
        incompatReason = 'Destination model P requires positioned_byte_output_device (native_file)';
      } else if (cfg.dstModel === 'stream' && cfg.device === 'oregion_view') {
        compatible = false;
        incompatReason = 'oregion_view has no implicit stream cursor (use obuf_file or native_file)';
      }
    } else {
      if (cfg.device === 'obuf_file') {
        epConcepts.push(cfg.op === 'scan' ? 'stream_input_device' : 'stream_output_device',
          cfg.op === 'scan' ? 'has_ibuffer_basic_operations' : 'has_obuffer_basic_operations');
        if (cfg.model !== 'stream') {
          compatible = false;
          incompatReason = 'obuf_file / ibuf_file only models S (Stream), not ' + cfg.model;
        }
      } else if (cfg.device === 'native_file') {
        if (cfg.model === 'stream') {
          epConcepts.push(cfg.op === 'scan' ? 'stream_input_device' : 'stream_output_device',
            cfg.op === 'scan' ? 'readable' : 'writable');
        } else if (cfg.model === 'positioned') {
          epConcepts.push(cfg.op === 'scan' ? 'positioned_byte_input_device' : 'positioned_byte_output_device',
            'vectored_positioned_' + (cfg.op === 'scan' ? 'input' : 'output') + '_device');
        } else {
          compatible = false;
          incompatReason = 'native_file is unbounded; wrap with basic_file_region or use oregion_view for R';
        }
      } else if (cfg.device === 'oregion_view') {
        epConcepts.push(
          cfg.op === 'scan' ? 'region_byte_input_device' : 'region_byte_output_device',
          cfg.op === 'scan' ? 'contiguous_input_region' : 'contiguous_output_region',
          'region_size_measurable'
        );
        if (cfg.model !== 'region') {
          compatible = false;
          incompatReason = 'oregion_view has no implicit cursor or file seek; requires Region (R) model';
        }
      } else {
        compatible = false;
        incompatReason = 'std::string does not model S/P/R I/O device (use op=to or oregion_view/obuf_file)';
      }
    }

    if ((cfg.op === 'print' || cfg.op === 'to') && (!f1.ok || !f2.ok)) {
      compatible = false;
      incompatReason = !f1.ok ? ('Arg 1: ' + f1.error) : ('Arg 2: ' + f2.error);
    }

    const indicatorConcepts = [];
    if (cfg.op !== 'to') {
      if (cfg.async) indicatorConcepts.push('has_async_intent', 'async::task<R>');
      if (cfg.parallel) indicatorConcepts.push('has_parallel_intent', 'parallel::scheduler');
      if (cfg.txAtomic && cfg.op !== 'scan') {
        indicatorConcepts.push(cfg.model === 'region' || (cfg.op === 'transmit' && cfg.dstModel === 'region')
          ? 'tx::atomic_region_output_device' : 'tx::rollbackable_output_device');
      }
      if (cfg.txTorn && cfg.op !== 'scan') {
        indicatorConcepts.push(cfg.model === 'region' ? 'tx::atomic_region_output_device' : 'tx::atomic_positioned_output_device');
      }
      if (cfg.txDurability !== 'none' && cfg.op !== 'scan') {
        indicatorConcepts.push(cfg.txDurability === 'persist' ? 'tx::persistent_memory_region' : 'tx::durable_sync_device');
      }
    }

    return {
      compatible,
      incompatReason,
      arg1Concepts,
      arg2Concepts,
      endpointConcepts: epConcepts,
      indicatorConcepts,
      formattedArg1: f1,
      formattedArg2: f2
    };
  }

  function cppFormatExpr(val, fmt, opts) {
    opts = opts || {};
    const s = String(val == null ? '' : val);
    if (fmt === 'raw') return JSON.stringify(s);
    if (fmt === 'hex' || fmt === 'hexupper') {
      const bi = parseBigIntStrict(s);
      const lit = bi !== null ? bi.toString() : '0';
      return 'mnp::' + fmt + '(' + lit + ')';
    }
    if (fmt === 'fixed') {
      const num = Number(s.trim());
      const lit = Number.isFinite(num) ? String(num) : '0.0';
      const prec = Math.max(0, Math.min(8, Math.trunc(Number(opts.prec) ?? 2)));
      return 'mnp::fixed(' + lit + ', ' + prec + 'u)';
    }
    if (fmt === 'left') {
      const w = Math.max(1, Math.min(24, Math.trunc(Number(opts.width) || 8)));
      const ch = String(opts.fill || ' ')[0] || ' ';
      const escCh = ch === "'" ? "\\'" : (ch === '\\' ? '\\\\' : ch);
      return ch === ' '
        ? ('mnp::left(' + JSON.stringify(s) + ', ' + w + 'u)')
        : ('mnp::left(' + JSON.stringify(s) + ', ' + w + "u, '" + escCh + "')");
    }
    return JSON.stringify(s);
  }

  function wrapEndpointCpp(base, cfg) {
    let expr = base;
    if (cfg.op === 'to') return expr;
    if (cfg.txDurability !== 'none' && cfg.op !== 'scan') expr = 'mnp::tx::' + cfg.txDurability + '(' + expr + ')';
    if (cfg.txTorn && cfg.op !== 'scan') expr = 'mnp::tx::torn_safe(' + expr + ')';
    if (cfg.txAtomic && cfg.op !== 'scan') expr = 'mnp::tx::atomic_record(' + expr + ')';
    if (cfg.parallel) expr = 'mnp::parallel(pool, ' + expr + ')';
    if (cfg.async) expr = 'mnp::async(' + expr + ')';
    return expr;
  }

  function canonicalEndpointType(baseType, cfg) {
    if (cfg.op === 'to') return 'std::string (value codomain)';
    let t = baseType;
    const hasTx = cfg.op !== 'scan' && (cfg.txAtomic || cfg.txTorn || cfg.txDurability !== 'none');
    if (hasTx) {
      const dmMap = { none: 'none', dsync: 'data_only', fsync: 'full_metadata', fullfsync: 'full_physical', persist: 'pmem_persist' };
      t = 'basic_tx_endpoint<tx_spec{' + cfg.txAtomic + ', ' + cfg.txTorn + ', durability_mode::' + (dmMap[cfg.txDurability] || 'none') + '}, ' + t + '>';
    }
    if (cfg.parallel) t = 'basic_parallel_hint<work_stealing_pool*, ' + t + '>';
    if (cfg.async) t = 'basic_async<point_selection<>, ' + t + '>';
    return t;
  }

  function formatCoordCpp(cfg, targetModel) {
    const off = cfg.offset;
    if (cfg.anchor === 'end') return 'mnp::end(' + off + ')';
    if (cfg.anchor === 'cur') return 'mnp::cur(' + off + ')';
    return targetModel === 'region' && off >= 0 ? (off + 'u') : String(off);
  }

  function codegen(config) {
    const cfg = normalizeConfig(config);
    const includes = ['#include <fast_io.h>', '#include <fast_io_device.h>', '#include <string>'];
    const ns = ['namespace io = fast_io::io;', 'namespace mnp = fast_io::mnp;'];
    if (cfg.parallel && cfg.op !== 'to') ns.push('namespace par = fast_io::parallel;');

    const lines = [...includes, '', ...ns, ''];
    let baseEp = cfg.device === 'obuf_file' ? 'ob' : (cfg.device === 'native_file' ? 'nf' : 'reg');
    let baseType = cfg.device === 'obuf_file' ? (cfg.op === 'scan' ? 'ibuf_file&' : 'obuf_file&')
      : (cfg.device === 'native_file' ? 'native_file&' : (cfg.op === 'scan' ? 'iregion_view&' : 'oregion_view&'));
    let fnName = '';
    let innerRet = 'void';
    const setupLines = [];
    let callLine = '';

    if (cfg.op === 'to') {
      const a1 = cppFormatExpr(cfg.arg1, cfg.arg1Fmt, { width: cfg.arg1Width, fill: cfg.arg1Fill, prec: cfg.arg1Prec });
      const a2 = cppFormatExpr(cfg.arg2, cfg.arg2Fmt, { width: cfg.arg2Width, fill: cfg.arg2Fill, prec: cfg.arg2Prec });
      fnName = cfg.toKind === 'concat_std' ? 'fast_io::concat_std' : 'fast_io::io::to<std::string>';
      innerRet = 'std::string';
      callLine = 'std::string res = ' + fnName + '(' + a1 + ', ' + a2 + ');';
    } else if (cfg.op === 'print') {
      if (cfg.parallel) setupLines.push('par::work_stealing_pool pool{' + cfg.poolSize + '};');
      if (cfg.device === 'obuf_file') setupLines.push('fast_io::obuf_file ob{fast_io::io_temp};');
      else if (cfg.device === 'native_file') setupLines.push('fast_io::native_file nf{fast_io::io_temp};');
      else {
        setupLines.push('char buf[' + cfg.bufCap + ']{};');
        setupLines.push('fast_io::oregion_view reg{buf, ' + cfg.bufCap + 'u};');
      }
      const wrapped = wrapEndpointCpp(baseEp, cfg);
      const pfx = cfg.model === 'stream' ? '' : (cfg.model === 'positioned' ? 'p' : 'r');
      const opBase = cfg.appendNewline ? 'println' : 'print';
      fnName = 'fast_io::io::' + pfx + opBase;
      const a1 = cppFormatExpr(cfg.arg1, cfg.arg1Fmt, { width: cfg.arg1Width, fill: cfg.arg1Fill, prec: cfg.arg1Prec });
      const a2 = cppFormatExpr(cfg.arg2, cfg.arg2Fmt, { width: cfg.arg2Width, fill: cfg.arg2Fill, prec: cfg.arg2Prec });
      const tail = cfg.async ? '.get()' : '';
      if (cfg.model === 'stream') {
        innerRet = 'void';
        callLine = fnName + '(' + wrapped + ', ' + a1 + ', ' + a2 + ')' + tail + ';';
      } else if (cfg.model === 'positioned') {
        innerRet = 'fast_io::intfpos_t';
        callLine = 'auto end_off = ' + fnName + '(' + wrapped + ', ' + formatCoordCpp(cfg, 'positioned') + ', ' + a1 + ', ' + a2 + ')' + tail + ';';
      } else {
        innerRet = 'std::size_t';
        callLine = 'auto end_off = ' + fnName + '(' + wrapped + ', ' + formatCoordCpp(cfg, 'region') + ', ' + a1 + ', ' + a2 + ')' + tail + ';';
      }
    } else if (cfg.op === 'scan') {
      if (cfg.parallel) setupLines.push('par::work_stealing_pool pool{' + cfg.poolSize + '};');
      const inpLit = JSON.stringify(String(cfg.scanInput || '  429 next'));
      if (cfg.device === 'obuf_file') {
        baseEp = 'ibv';
        setupLines.push('char const src[] = ' + inpLit + ';');
        setupLines.push('fast_io::ibuffer_view ibv{src, src + sizeof(src) - 1};');
      } else if (cfg.device === 'native_file') {
        setupLines.push('fast_io::native_file nf{fast_io::io_temp};');
        setupLines.push('io::print(nf, ' + inpLit + ');');
      } else {
        baseEp = 'ireg';
        setupLines.push('char const src[] = ' + inpLit + ';');
        setupLines.push('fast_io::iregion_view ireg{src, sizeof(src) - 1};');
      }
      const varDecl = cfg.scanTarget === 'string'
        ? 'std::string val;'
        : (cfg.scanTarget === 'decimal' ? 'int val{};' : 'std::uint_least32_t val{};');
      setupLines.push(varDecl);
      const tgtExpr = cfg.scanTarget === 'hex_get'
        ? 'mnp::hex_get(val)'
        : (cfg.scanTarget === 'hex0x_get' ? 'mnp::hex0x_get(val)' : 'val');
      const wrapped = wrapEndpointCpp(baseEp, cfg);
      const pfx = cfg.model === 'stream' ? '' : (cfg.model === 'positioned' ? 'p' : 'r');
      fnName = 'fast_io::io::' + pfx + 'scan';
      const tail = cfg.async ? '.get()' : '';
      if (cfg.model === 'stream') {
        innerRet = 'void';
        callLine = fnName + '(' + wrapped + ', ' + tgtExpr + ')' + tail + ';';
      } else if (cfg.model === 'positioned') {
        innerRet = 'fast_io::intfpos_t';
        callLine = 'auto next_off = ' + fnName + '(' + wrapped + ', ' + formatCoordCpp(cfg, 'positioned') + ', ' + tgtExpr + ')' + tail + ';';
      } else {
        innerRet = 'std::size_t';
        callLine = 'auto next_off = ' + fnName + '(' + wrapped + ', ' + formatCoordCpp(cfg, 'region') + ', ' + tgtExpr + ')' + tail + ';';
      }
    } else {
      // transmit
      if (cfg.parallel) setupLines.push('par::work_stealing_pool pool{' + cfg.poolSize + '};');
      const txLit = JSON.stringify(String(cfg.transmitData || 'STREAM_TO_REGION'));
      const c1 = cfg.model[0];
      const c2 = cfg.dstModel[0];
      const prefix = (c1 === 's' && c2 === 's') ? '' : (c1 + c2);
      fnName = 'fast_io::io::' + prefix + 'transmit';
      const srcEp = cfg.model === 'stream' ? 'in_s' : (cfg.model === 'positioned' ? 'in_p, 0' : 'in_r, 0u');
      if (cfg.model === 'stream') {
        setupLines.push('char const src[] = ' + txLit + ';');
        setupLines.push('fast_io::ibuffer_view in_s{src, src + sizeof(src) - 1};');
      } else if (cfg.model === 'positioned') {
        setupLines.push('fast_io::native_file in_p{fast_io::io_temp};');
        setupLines.push('io::print(in_p, ' + txLit + ');');
      } else {
        setupLines.push('char const src[] = ' + txLit + ';');
        setupLines.push('fast_io::iregion_view in_r{src, sizeof(src) - 1};');
      }
      let dstRaw = 'out_ep';
      if (cfg.dstModel === 'region') {
        dstRaw = 'out_reg';
        setupLines.push('char dst[' + cfg.bufCap + ']{};');
        setupLines.push('fast_io::oregion_view out_reg{dst, ' + cfg.bufCap + 'u};');
      } else if (cfg.dstModel === 'positioned') {
        dstRaw = 'out_pos';
        setupLines.push('fast_io::native_file out_pos{fast_io::io_temp};');
      } else {
        dstRaw = 'out_stm';
        setupLines.push('fast_io::obuf_file out_stm{fast_io::io_temp};');
      }
      baseType = cfg.dstModel === 'region' ? 'oregion_view&' : (cfg.dstModel === 'positioned' ? 'native_file&' : 'obuf_file&');
      const wrappedDst = wrapEndpointCpp(dstRaw, cfg);
      const dstArg = cfg.dstModel === 'stream' ? wrappedDst
        : (wrappedDst + ', ' + formatCoordCpp(cfg, cfg.dstModel));
      const tail = cfg.async ? '.get()' : '';
      innerRet = 'fast_io::transmit_result';
      callLine = 'auto res = ' + fnName + '(' + srcEp + ', ' + dstArg + ')' + tail + ';';
    }

    const bodyLines = [...setupLines, callLine];
    lines.push('int main()', '{');
    for (const l of bodyLines) lines.push('    ' + l);
    lines.push('}');

    const returnType = (cfg.async && cfg.op !== 'to') ? ('fast_io::async::task<' + innerRet + '>') : innerRet;
    const callLineNo = lines.length - 1;

    return {
      code: lines.join('\n'),
      fnName,
      canonicalType: canonicalEndpointType(baseType, cfg),
      returnType,
      innerReturnType: innerRet,
      callLine: callLineNo
    };
  }

  function resolveAnchor(cfg, targetModel, baseLen, sigma) {
    if (targetModel === 'stream') return { abs: 0, error: null };
    const off = cfg.offset;
    const anc = cfg.anchor || 'beg';
    if (targetModel === 'region') {
      if (anc === 'cur') return { abs: 0, error: 'parse_code::invalid (cur rejected on Region)' };
      if (anc === 'end') {
        if (off > 0) return { abs: baseLen + off, error: 'fast_io::error (Invalid argument: end > 0)' };
        const abs = baseLen + off;
        return abs < 0 ? { abs, error: 'parse_code::invalid (offset < 0)' } : { abs, error: null };
      }
      return off < 0 ? { abs: off, error: 'parse_code::invalid (offset < 0)' } : { abs: off, error: null };
    }
    // positioned
    let abs = off;
    if (anc === 'end') abs = baseLen + off;
    else if (anc === 'cur') abs = (sigma != null ? sigma : 0) + off;
    return abs < 0 ? { abs, error: 'parse_code::invalid (offset < 0)' } : { abs, error: null };
  }

  function simulateScan(cfg) {
    const inp = String(cfg.scanInput || '');
    const bytes = encodeUtf8(inp);
    const sigmaInit = cfg.model === 'positioned' ? 4 : 0;
    const res = resolveAnchor(cfg, cfg.model, bytes.length, sigmaInit);
    const off = res.abs;
    if (res.error) {
      return { ok: false, error: res.error, parsedValue: null, consumed: 0, endOffset: off, startOff: off, bytes };
    }
    if (cfg.model === 'region' && off > bytes.length) {
      return { ok: false, error: 'parse_code::overflow', parsedValue: null, consumed: 0, endOffset: off, startOff: off, bytes };
    }
    const slice = inp.slice(off);
    if (cfg.scanTarget === 'string') {
      const m = slice.match(/^(\s*)(\S+)/);
      if (!m) return { ok: false, error: 'parse_code::end_of_file', parsedValue: null, consumed: slice.length, endOffset: off + slice.length, startOff: off, bytes };
      const consumed = encodeUtf8(m[0]).length;
      return { ok: true, error: null, parsedValue: JSON.stringify(m[2]), consumed, endOffset: off + consumed, startOff: off, bytes };
    }
    if (cfg.scanTarget === 'hex_get' || cfg.scanTarget === 'hex0x_get') {
      const ws = slice.match(/^\s*/)[0];
      const rest = slice.slice(ws.length);
      if (!rest.length) return { ok: false, error: 'parse_code::end_of_file', parsedValue: null, consumed: ws.length, endOffset: off + ws.length, startOff: off, bytes };
      const re = cfg.scanTarget === 'hex0x_get' ? /^(?:0[xX])([0-9a-fA-F]+)/ : /^([0-9a-fA-F]+)/;
      const m = rest.match(re);
      if (!m) return { ok: false, error: 'parse_code::invalid', parsedValue: null, consumed: ws.length, endOffset: off + ws.length, startOff: off, bytes };
      const val = parseInt(m[1], 16);
      const consumed = ws.length + m[0].length;
      return { ok: true, error: null, parsedValue: val, consumed, endOffset: off + consumed, startOff: off, bytes };
    }
    // decimal
    const ws = slice.match(/^\s*/)[0];
    const rest = slice.slice(ws.length);
    if (!rest.length) return { ok: false, error: 'parse_code::end_of_file', parsedValue: null, consumed: ws.length, endOffset: off + ws.length, startOff: off, bytes };
    const m = rest.match(/^(-?(?:0(?![0-9])|[1-9][0-9]*))/);
    if (!m) return { ok: false, error: 'parse_code::invalid', parsedValue: null, consumed: ws.length, endOffset: off + ws.length, startOff: off, bytes };
    const val = parseInt(m[1], 10);
    const consumed = ws.length + m[0].length;
    return { ok: true, error: null, parsedValue: val, consumed, endOffset: off + consumed, startOff: off, bytes };
  }

  function simulate(config) {
    const cfg = normalizeConfig(config);
    const cls = classify(cfg);
    const cg = codegen(cfg);

    let payloadText = '';
    let payloadBytes = [];
    let ok = cls.compatible;
    let error = cls.compatible ? null : ('concept_mismatch: ' + cls.incompatReason);
    let dirtyBytes = 0;
    let sigma = cfg.model === 'stream' ? 0 : (cfg.model === 'positioned' ? 4 : null);
    let endOffset = cfg.model === 'stream' ? 0 : cfg.offset;
    let returnValue = '';
    let parsedValue = null;
    let shards = [];
    let dag = [];

    const gridCap = cfg.model === 'region' || (cfg.op === 'transmit' && cfg.dstModel === 'region')
      ? cfg.bufCap
      : Math.max(32, cfg.bufCap);
    const initFill = (cfg.model === 'region' || (cfg.op === 'transmit' && cfg.dstModel === 'region')) ? 0x23 : 0;
    let finalWin = new Array(gridCap).fill(initFill);
    let finalColors = new Array(gridCap).fill(null);

    if (!cls.compatible) {
      returnValue = 'Compile-time static_assert / concept failure';
      const steps = [{
        index: 0, kind: 'concept_err', codeLine: cg.callLine,
        win: finalWin, colors: finalColors, cap: gridCap, hl: null,
        dag: [], shards: [], ok: false, error,
        narKey: 'concept_err', narParams: { dev: cfg.device, model: cfg.model, op: cfg.op, reason: cls.incompatReason }
      }];
      return { ok, error, payloadText, payloadBytes, returnType: cg.returnType, returnValue, parsedValue, dirtyBytes, sigma, endOffset, shards, dag, steps, classify: cls, codegen: cg };
    }

    if (cfg.op === 'to') {
      const p1 = cls.formattedArg1.text;
      const p2 = cls.formattedArg2.text;
      payloadText = p1 + p2;
      payloadBytes = encodeUtf8(payloadText);
      const token = cfg.toKind === 'concat_std' ? payloadText : (payloadText.trim().split(/\s+/)[0] || '');
      returnValue = JSON.stringify(token);
      for (let i = 0; i < Math.min(gridCap, payloadBytes.length); i++) {
        finalWin[i] = payloadBytes[i];
        finalColors[i] = 'var(--accent)';
      }
      const steps = [
        { index: 0, kind: 'concept_ok', codeLine: cg.callLine, win: new Array(gridCap).fill(0), colors: new Array(gridCap).fill(null), cap: gridCap, hl: null, dag: [], shards: [], ok: true, error: null, narKey: 'concept_ok', narParams: { path: cfg.toKind === 'concat_std' ? 'concat_strlike_buffer' : 'to_bounded_scanner' } },
        { index: 1, kind: 'exec_done', codeLine: cg.callLine, win: finalWin, colors: finalColors, cap: gridCap, hl: [0, Math.min(gridCap, payloadBytes.length)], dag: [], shards: [], ok: true, error: null, narKey: 'exec_done', narParams: { len: payloadBytes.length, sigma: 'N/A', dur: 'none', ret: returnValue } }
      ];
      return { ok: true, error: null, payloadText, payloadBytes, returnType: cg.returnType, returnValue, parsedValue: token, dirtyBytes: 0, sigma: null, endOffset: payloadBytes.length, shards, dag, steps, classify: cls, codegen: cg };
    }

    if (cfg.op === 'scan') {
      const sc = simulateScan(cfg);
      payloadText = String(cfg.scanInput || '');
      payloadBytes = sc.bytes;
      ok = sc.ok;
      error = sc.error;
      parsedValue = sc.parsedValue;
      endOffset = sc.endOffset;
      if (cfg.model === 'stream') sigma = sc.consumed;
      for (let i = 0; i < Math.min(gridCap, payloadBytes.length); i++) {
        finalWin[i] = payloadBytes[i];
        finalColors[i] = (ok && i >= (cfg.model === 'stream' ? 0 : sc.startOff) && i < sc.endOffset) ? 'var(--ok)' : 'var(--info)';
      }
      returnValue = ok
        ? (cfg.model === 'stream' ? ('void (val = ' + sc.parsedValue + ', consumed = ' + sc.consumed + ')') : (sc.endOffset + ' (val = ' + sc.parsedValue + ')'))
        : ('Throws ' + sc.error);
      const steps = [
        { index: 0, kind: 'concept_ok', codeLine: cg.callLine, win: finalWin.map((b, i) => i < payloadBytes.length ? b : 0), colors: payloadBytes.map(() => 'var(--info)'), cap: gridCap, hl: null, dag: [], shards: [], ok: true, error: null, narKey: 'concept_ok', narParams: { path: cfg.model === 'region' ? 'rscan_swar_window' : (cfg.model === 'positioned' ? 'positioned_scan_stream' : 'ibuffer_scan_explicit') } }
      ];
      if (!ok) {
        steps.push({ index: 1, kind: 'tx_guard_fail', codeLine: cg.callLine, win: finalWin, colors: finalColors, cap: gridCap, hl: null, dag: [], shards: [], ok: false, error, narKey: 'tx_guard_fail', narParams: { reason: error, atomic: cfg.txAtomic, dirty: 0 } });
      } else {
        if (cfg.async) {
          dag = [{ id: 'p_read', st: 'complete' }, { id: 'p_parse', st: 'complete' }];
          steps.push({ index: steps.length, kind: 'async_dag', codeLine: cg.callLine, win: finalWin, colors: finalColors, cap: gridCap, hl: null, dag, shards: [], ok: true, error: null, narKey: 'async_dag', narParams: {} });
        }
        steps.push({ index: steps.length, kind: 'exec_done', codeLine: cg.callLine, win: finalWin, colors: finalColors, cap: gridCap, hl: [Math.max(0, sc.startOff), Math.min(gridCap, sc.endOffset)], dag, shards: [], ok: true, error: null, narKey: 'exec_done', narParams: { len: sc.consumed, sigma: sigma == null ? 'N/A' : sigma, dur: 'none', ret: returnValue } });
      }
      return { ok, error, payloadText, payloadBytes, returnType: cg.returnType, returnValue, parsedValue, dirtyBytes: 0, sigma, endOffset, shards, dag, steps, classify: cls, codegen: cg };
    }

    // print or transmit
    if (cfg.op === 'print') {
      payloadText = cls.formattedArg1.text + cls.formattedArg2.text + (cfg.appendNewline ? '\n' : '');
      payloadBytes = encodeUtf8(payloadText);
      const b1 = encodeUtf8(cls.formattedArg1.text);
      const b2 = encodeUtf8(cls.formattedArg2.text + (cfg.appendNewline ? '\n' : ''));
      if (cfg.parallel) {
        shards = [
          { worker: 0, text: cls.formattedArg1.text, off: 0, len: b1.length },
          { worker: cfg.poolSize > 1 ? 1 : 0, text: cls.formattedArg2.text + (cfg.appendNewline ? '\\n' : ''), off: b1.length, len: b2.length }
        ];
      }
    } else {
      payloadText = String(cfg.transmitData || '');
      payloadBytes = encodeUtf8(payloadText);
      if (cfg.parallel) {
        const half = Math.ceil(payloadBytes.length / 2);
        shards = [
          { worker: 0, text: payloadText.slice(0, half), off: 0, len: half },
          { worker: cfg.poolSize > 1 ? 1 : 0, text: payloadText.slice(half), off: half, len: payloadBytes.length - half }
        ];
      }
    }

    const targetModel = cfg.op === 'transmit' ? cfg.dstModel : cfg.model;
    const coordRes = resolveAnchor(cfg, targetModel, gridCap, sigma);
    const writeOff = coordRes.abs;
    const isCoordErr = !!coordRes.error;
    const isRegOvf = !isCoordErr && targetModel === 'region' && (writeOff < 0 || writeOff + payloadBytes.length > gridCap);

    const steps = [];
    const dispatchPath = targetModel === 'region'
      ? (cfg.txAtomic ? 'rprint_tx_endpoint_impl' : 'try_rprint_direct_contiguous')
      : (targetModel === 'positioned' ? 'emit_pprint_static_stack_fast_path' : 'print_freestanding_buffered');

    steps.push({
      index: 0, kind: 'concept_ok', codeLine: cg.callLine,
      win: new Array(gridCap).fill(initFill), colors: new Array(gridCap).fill(null), cap: gridCap, hl: null,
      dag: [], shards: [], ok: true, error: null,
      narKey: 'concept_ok', narParams: { path: cfg.op === 'transmit' ? (cfg.model[0] + cfg.dstModel[0] + 'transmit') : dispatchPath }
    });

    if (cfg.parallel) {
      const isSerial = cfg.poolSize === 1;
      steps.push({
        index: steps.length, kind: isSerial ? 'par_serial' : 'par_shards', codeLine: cg.callLine,
        win: new Array(gridCap).fill(initFill), colors: new Array(gridCap).fill(null), cap: gridCap, hl: null,
        dag: [], shards, ok: true, error: null,
        narKey: isSerial ? 'par_serial' : 'par_shards',
        narParams: { pool: cfg.poolSize, offs: shards.map((s) => s.off).join(', ') }
      });
    }

    if (isCoordErr || isRegOvf) {
      ok = false;
      error = isCoordErr ? coordRes.error : 'parse_code::overflow';
      if (isRegOvf && !cfg.txAtomic && writeOff >= 0 && writeOff < gridCap) {
        const clamped = gridCap - writeOff;
        dirtyBytes = clamped;
        for (let i = 0; i < clamped; i++) {
          finalWin[writeOff + i] = payloadBytes[i];
          finalColors[writeOff + i] = 'var(--err)';
        }
      }
      if (cfg.async) {
        dag = [{ id: 'p_issue', st: 'complete' }, { id: 'p_submit', st: 'failed' }, { id: 'p_commit', st: 'skipped' }];
      }
      returnValue = 'Throws ' + error + (isRegOvf ? (' (dirty=' + dirtyBytes + ' B)') : '');
      steps.push({
        index: steps.length, kind: 'tx_guard_fail', codeLine: cg.callLine,
        win: finalWin, colors: finalColors, cap: gridCap, hl: null,
        dag, shards, ok: false, error,
        narKey: 'tx_guard_fail', narParams: { reason: error, atomic: cfg.txAtomic, dirty: dirtyBytes }
      });
      return { ok, error, payloadText, payloadBytes, returnType: cg.returnType, returnValue, parsedValue: null, dirtyBytes, sigma, endOffset: writeOff, shards, dag, steps, classify: cls, codegen: cg };
    }

    if (cfg.txAtomic || cfg.txTorn || targetModel === 'region') {
      steps.push({
        index: steps.length, kind: 'tx_guard_ok', codeLine: cg.callLine,
        win: new Array(gridCap).fill(initFill), colors: new Array(gridCap).fill(null), cap: gridCap, hl: [writeOff, Math.min(gridCap, writeOff + payloadBytes.length)],
        dag: [], shards, ok: true, error: null,
        narKey: 'tx_guard_ok', narParams: { off: writeOff, len: payloadBytes.length, cap: gridCap }
      });
    }

    if (cfg.async) {
      dag = [{ id: 'p_issue', st: 'complete' }, { id: 'p_submit', st: 'started' }, { id: 'p_commit', st: 'pending' }, { id: 'p_done', st: 'complete' }];
      steps.push({
        index: steps.length, kind: 'async_dag', codeLine: cg.callLine,
        win: new Array(gridCap).fill(initFill), colors: new Array(gridCap).fill(null), cap: gridCap, hl: null,
        dag: [{ id: 'p_issue', st: 'complete' }, { id: 'p_submit', st: 'started' }, { id: 'p_commit', st: 'pending' }, { id: 'p_done', st: 'unreached' }],
        shards, ok: true, error: null,
        narKey: 'async_dag', narParams: {}
      });
    }

    const col = targetModel === 'stream' ? 'var(--l-stream)' : (targetModel === 'positioned' ? 'var(--l-positioned)' : 'var(--l-region)');
    for (let i = 0; i < payloadBytes.length && writeOff + i < gridCap; i++) {
      finalWin[writeOff + i] = payloadBytes[i];
      finalColors[writeOff + i] = col;
    }
    endOffset = writeOff + payloadBytes.length;
    if (targetModel === 'stream') sigma = payloadBytes.length;
    if (cfg.op === 'transmit') {
      returnValue = 'transmit_result{ .transmitted = ' + payloadBytes.length + ' }';
    } else if (targetModel === 'stream') {
      returnValue = 'void (written ' + payloadBytes.length + ' B, σ=' + sigma + ')';
    } else if (targetModel === 'positioned') {
      returnValue = String(endOffset) + ' (intfpos_t)';
    } else {
      returnValue = String(endOffset) + 'u (std::size_t)';
    }

    steps.push({
      index: steps.length, kind: 'exec_done', codeLine: cg.callLine,
      win: finalWin, colors: finalColors, cap: gridCap, hl: [writeOff, Math.min(gridCap, endOffset)],
      dag, shards, ok: true, error: null,
      narKey: 'exec_done',
      narParams: { len: payloadBytes.length, sigma: sigma == null ? 'N/A' : sigma, dur: cfg.txDurability, ret: returnValue }
    });

    return { ok, error, payloadText, payloadBytes, returnType: cg.returnType, returnValue, parsedValue: null, dirtyBytes, sigma, endOffset, shards, dag, steps, classify: cls, codegen: cg };
  }

  function interp(tpl, params) {
    return String(tpl || '').replace(/\{([a-zA-Z0-9_]+)\}/g, (_, k) => (params && params[k] != null ? String(params[k]) : ''));
  }

  root.FIO_PLAYGROUND_PURE = {
    PRESETS,
    ANCHORS,
    MODELS,
    OPS,
    DEVICES,
    ARG_FMTS,
    SCAN_TARGETS,
    DURABILITIES,
    normalizeConfig,
    formatArgValue,
    classify,
    codegen,
    simulate
  };

  FIO.widget('playground', {
    deps: ['assets/js/anim-kit.js'],
    mount(el, config, ctx) {
      const t = ctx.t(S);
      const state = normalizeConfig(config);

      el.innerHTML =
        '<div class="w-pg-wrap">' +
          '<div class="w-pg-controls">' +
            '<div class="w-pg-row w-pg-presets">' +
              '<span class="w-label">' + ctx.esc(t.presetsLbl) + '</span>' +
              '<button type="button" class="w-btn w-pg-preset" data-preset="stream-print">' + ctx.esc(t.pStream) + '</button>' +
              '<button type="button" class="w-btn w-pg-preset" data-preset="positioned-async-dsync">' + ctx.esc(t.pPosAsync) + '</button>' +
              '<button type="button" class="w-btn w-pg-preset" data-preset="region-parallel-atomic">' + ctx.esc(t.pRegPar) + '</button>' +
              '<button type="button" class="w-btn w-pg-preset" data-preset="scan-parse">' + ctx.esc(t.pScan) + '</button>' +
              '<button type="button" class="w-btn w-pg-preset" data-preset="to-string">' + ctx.esc(t.pTo) + '</button>' +
              '<button type="button" class="w-btn w-pg-preset" data-preset="transmit-sr">' + ctx.esc(t.pTx) + '</button>' +
            '</div>' +
            '<div class="w-pg-row">' +
              '<span class="w-label">' + ctx.esc(t.modelLbl) + '</span>' +
              '<div class="w-seg" data-g="model">' +
                '<button type="button" class="w-pg-segbtn" data-g="model" data-v="stream">' + ctx.esc(t.mS) + '</button>' +
                '<button type="button" class="w-pg-segbtn" data-g="model" data-v="positioned">' + ctx.esc(t.mP) + '</button>' +
                '<button type="button" class="w-pg-segbtn" data-g="model" data-v="region">' + ctx.esc(t.mR) + '</button>' +
              '</div>' +
              '<span class="w-label">' + ctx.esc(t.opLbl) + '</span>' +
              '<div class="w-seg" data-g="op">' +
                '<button type="button" class="w-pg-segbtn" data-g="op" data-v="print">' + ctx.esc(t.opPrint) + '</button>' +
                '<button type="button" class="w-pg-segbtn" data-g="op" data-v="scan">' + ctx.esc(t.opScan) + '</button>' +
                '<button type="button" class="w-pg-segbtn" data-g="op" data-v="to">' + ctx.esc(t.opTo) + '</button>' +
                '<button type="button" class="w-pg-segbtn" data-g="op" data-v="transmit">' + ctx.esc(t.opTransmit) + '</button>' +
              '</div>' +
              '<label class="w-pg-fld"><span>' + ctx.esc(t.devLbl) + '</span>' +
                '<select class="w-select w-pg-dev">' +
                  '<option value="obuf_file">obuf_file</option>' +
                  '<option value="native_file">native_file</option>' +
                  '<option value="oregion_view">oregion_view</option>' +
                  '<option value="std::string">std::string</option>' +
                '</select></label>' +
            '</div>' +
            '<div class="w-pg-row w-pg-args">' +
              '<label class="w-pg-fld w-pg-a1-wrap"><span>' + ctx.esc(t.arg1Lbl) + '</span>' +
                '<input type="text" class="w-input w-pg-a1" value="' + ctx.esc(state.arg1) + '"></label>' +
              '<label class="w-pg-fld w-pg-a1fmt-wrap"><span>' + ctx.esc(t.fmtLbl) + '</span>' +
                '<select class="w-select w-pg-a1fmt">' +
                  '<option value="raw">raw</option><option value="hex">mnp::hex</option><option value="hexupper">mnp::hexupper</option><option value="fixed">mnp::fixed</option><option value="left">mnp::left</option>' +
                '</select></label>' +
              '<label class="w-pg-fld w-pg-a1w-wrap"><span>' + ctx.esc(t.widthLbl) + '</span>' +
                '<input type="number" class="w-input w-pg-a1w" min="1" max="24" value="' + state.arg1Width + '"></label>' +
              '<label class="w-pg-fld w-pg-a1f-wrap"><span>' + ctx.esc(t.fillLbl) + '</span>' +
                '<input type="text" class="w-input w-pg-a1f" maxlength="1" value="' + ctx.esc(state.arg1Fill) + '"></label>' +
              '<label class="w-pg-fld w-pg-a2-wrap"><span>' + ctx.esc(t.arg2Lbl) + '</span>' +
                '<input type="text" class="w-input w-pg-a2" value="' + ctx.esc(state.arg2) + '"></label>' +
              '<label class="w-pg-fld w-pg-a2fmt-wrap"><span>' + ctx.esc(t.fmtLbl) + '</span>' +
                '<select class="w-select w-pg-a2fmt">' +
                  '<option value="raw">raw</option><option value="hex">mnp::hex</option><option value="hexupper">mnp::hexupper</option><option value="fixed">mnp::fixed</option><option value="left">mnp::left</option>' +
                '</select></label>' +
              '<label class="w-pg-fld w-pg-a2p-wrap"><span>' + ctx.esc(t.precLbl) + '</span>' +
                '<input type="number" class="w-input w-pg-a2p" min="0" max="8" value="' + state.arg2Prec + '"></label>' +
              '<button type="button" class="w-btn w-pg-nl">' + ctx.esc(t.nlLbl) + '</button>' +
              '<button type="button" class="w-btn w-pg-concat">' + ctx.esc(t.concatLbl) + '</button>' +
              '<label class="w-pg-fld w-pg-scinp-wrap"><span>' + ctx.esc(t.scanInpLbl) + '</span>' +
                '<input type="text" class="w-input w-pg-scinp" value="' + ctx.esc(state.scanInput) + '"></label>' +
              '<label class="w-pg-fld w-pg-sctgt-wrap"><span>' + ctx.esc(t.scanTgtLbl) + '</span>' +
                '<select class="w-select w-pg-sctgt">' +
                  '<option value="decimal">int (decimal)</option><option value="hex_get">mnp::hex_get</option><option value="hex0x_get">mnp::hex0x_get</option><option value="string">std::string</option>' +
                '</select></label>' +
              '<label class="w-pg-fld w-pg-dst-wrap"><span>' + ctx.esc(t.dstLbl) + '</span>' +
                '<select class="w-select w-pg-dst"><option value="stream">S</option><option value="positioned">P</option><option value="region">R</option></select></label>' +
              '<label class="w-pg-fld w-pg-txdata-wrap"><span>' + ctx.esc(t.txDataLbl) + '</span>' +
                '<input type="text" class="w-input w-pg-txdata" value="' + ctx.esc(state.transmitData) + '"></label>' +
            '</div>' +
            '<div class="w-pg-row w-pg-inds">' +
              '<label class="w-pg-fld"><span>' + ctx.esc(t.capLbl) + '</span>' +
                '<input type="number" class="w-input w-pg-cap" min="4" max="48" value="' + state.bufCap + '"></label>' +
              '<label class="w-pg-fld w-pg-anchor-wrap"><span>' + ctx.esc(t.anchorLbl) + '</span>' +
                '<select class="w-select w-pg-anchor">' +
                  '<option value="beg">' + ctx.esc(t.ancBeg) + '</option>' +
                  '<option value="cur">' + ctx.esc(t.ancCur) + '</option>' +
                  '<option value="end">' + ctx.esc(t.ancEnd) + '</option>' +
                '</select></label>' +
              '<label class="w-pg-fld"><span>' + ctx.esc(t.offLbl) + '</span>' +
                '<input type="number" class="w-input w-pg-off" value="' + state.offset + '"></label>' +
              '<button type="button" class="w-btn w-pg-tog" data-k="async">' + ctx.esc(t.asyncLbl) + '</button>' +
              '<button type="button" class="w-btn w-pg-tog" data-k="parallel">' + ctx.esc(t.parLbl) + '</button>' +
              '<label class="w-pg-fld w-pg-pool-wrap"><span>' + ctx.esc(t.poolLbl) + '</span>' +
                '<input type="number" class="w-input w-pg-pool" min="1" max="16" value="' + state.poolSize + '"></label>' +
              '<button type="button" class="w-btn w-pg-tog" data-k="txAtomic">' + ctx.esc(t.txAtomicLbl) + '</button>' +
              '<button type="button" class="w-btn w-pg-tog" data-k="txTorn">' + ctx.esc(t.txTornLbl) + '</button>' +
              '<label class="w-pg-fld"><span>' + ctx.esc(t.txDurLbl) + '</span>' +
                '<select class="w-select w-pg-dur">' +
                  '<option value="none">none</option><option value="dsync">tx::dsync</option><option value="fsync">tx::fsync</option><option value="fullfsync">tx::fullfsync</option><option value="persist">tx::persist</option>' +
                '</select></label>' +
            '</div>' +
          '</div>' +
          '<div class="w-pg-ctrl"></div>' +
          '<div class="w-pg-panels">' +
            '<section class="w-pg-card w-pg-p1"><h4>' + ctx.esc(t.panel1) + '</h4><div class="w-pg-concepts"></div></section>' +
            '<section class="w-pg-card w-pg-p2"><h4>' + ctx.esc(t.panel2) + '</h4><div class="w-pg-code"></div></section>' +
            '<section class="w-pg-card w-pg-p3"><h4>' + ctx.esc(t.panel3) + '</h4><div class="w-pg-trace"></div></section>' +
            '<section class="w-pg-card w-pg-p4"><h4>' + ctx.esc(t.panel4) + '</h4><div class="w-pg-grid"></div></section>' +
            '<section class="w-pg-card w-pg-p5"><h4>' + ctx.esc(t.panel5) + '</h4><div class="w-pg-ret"></div></section>' +
          '</div>' +
        '</div>';

      const devEl = el.querySelector('.w-pg-dev');
      const a1El = el.querySelector('.w-pg-a1');
      const a1FmtEl = el.querySelector('.w-pg-a1fmt');
      const a1WEl = el.querySelector('.w-pg-a1w');
      const a1FEl = el.querySelector('.w-pg-a1f');
      const a2El = el.querySelector('.w-pg-a2');
      const a2FmtEl = el.querySelector('.w-pg-a2fmt');
      const a2PEl = el.querySelector('.w-pg-a2p');
      const nlBtn = el.querySelector('.w-pg-nl');
      const concatBtn = el.querySelector('.w-pg-concat');
      const scInpEl = el.querySelector('.w-pg-scinp');
      const scTgtEl = el.querySelector('.w-pg-sctgt');
      const dstEl = el.querySelector('.w-pg-dst');
      const txDataEl = el.querySelector('.w-pg-txdata');
      const capEl = el.querySelector('.w-pg-cap');
      const anchorEl = el.querySelector('.w-pg-anchor');
      const offEl = el.querySelector('.w-pg-off');
      const poolEl = el.querySelector('.w-pg-pool');
      const durEl = el.querySelector('.w-pg-dur');

      const ctrlHost = el.querySelector('.w-pg-ctrl');
      const conceptsHost = el.querySelector('.w-pg-concepts');
      const codeHost = el.querySelector('.w-pg-code');
      const traceHost = el.querySelector('.w-pg-trace');
      const gridHost = el.querySelector('.w-pg-grid');
      const retHost = el.querySelector('.w-pg-ret');

      let grid = null;
      let gridCap = 0;
      let codeApi = null;
      let currentSim = null;

      const tl = FIO.anim.timeline([], {
        intervalMs: 950,
        reducedMotion: ctx.reducedMotion,
        onStep(step) {
          if (!step || !currentSim) return;
          if (!grid || gridCap !== step.cap) {
            grid = FIO.anim.byteGrid(gridHost, { cells: step.cap, cols: Math.min(16, Math.max(8, step.cap)) });
            gridCap = step.cap;
          }
          grid.clear(0);
          for (let i = 0; i < step.cap; i++) {
            grid.setByte(i, step.win[i], step.colors[i]);
            if (step.colors[i] === 'var(--err)') grid.cells[i].classList.add('err');
          }
          if (step.hl) grid.highlight(step.hl);
          if (codeApi && step.codeLine) codeApi.setLine(step.codeLine);

          const pair = (t.stepNarrations && t.stepNarrations[step.narKey]) || [step.narKey, ''];
          const bannerCls = !step.ok ? 'danger' : (step.kind === 'exec_done' ? 'tip' : 'note');
          let extra = '';
          if (step.dag && step.dag.length) {
            extra += '<div class="w-pg-sub"><span class="w-label">' + ctx.esc(t.dagLbl) + '</span><div class="w-pg-chips">' +
              step.dag.map((d) => '<span class="w-chip">' + ctx.esc(d.id + ': ' + d.st) + '</span>').join('') + '</div></div>';
          }
          if (step.shards && step.shards.length) {
            extra += '<div class="w-pg-sub"><span class="w-label">' + ctx.esc(t.shardsLbl) + '</span><div class="w-pg-chips">' +
              step.shards.map((s) => '<span class="w-chip">W' + s.worker + ' [' + s.off + '..' + (s.off + s.len) + ') ' + ctx.esc(JSON.stringify(s.text)) + '</span>').join('') + '</div></div>';
          }
          traceHost.innerHTML =
            '<div class="callout ' + bannerCls + '" style="margin:0"><p class="callout-title">' + ctx.esc(interp(pair[0], step.narParams)) + '</p>' +
            '<p>' + ctx.esc(interp(pair[1], step.narParams)) + '</p></div>' + extra;
        }
      });
      const ctrl = FIO.anim.controls(ctrlHost, tl, ctx);

      function syncUi() {
        el.querySelectorAll('.w-pg-preset').forEach((b) => {
          b.setAttribute('aria-pressed', String(state.preset === b.dataset.preset));
        });
        el.querySelectorAll('.w-pg-segbtn').forEach((b) => {
          const g = b.dataset.g;
          b.setAttribute('aria-pressed', String(state[g] === b.dataset.v));
        });
        el.querySelectorAll('.w-pg-tog').forEach((b) => {
          b.setAttribute('aria-pressed', String(!!state[b.dataset.k]));
          b.disabled = state.op === 'to';
        });
        devEl.value = state.device;
        a1El.value = state.arg1;
        a1FmtEl.value = state.arg1Fmt;
        a1WEl.value = String(state.arg1Width);
        a1FEl.value = state.arg1Fill;
        a2El.value = state.arg2;
        a2FmtEl.value = state.arg2Fmt;
        a2PEl.value = String(state.arg2Prec);
        nlBtn.setAttribute('aria-pressed', String(state.appendNewline));
        concatBtn.setAttribute('aria-pressed', String(state.toKind === 'concat_std'));
        scInpEl.value = state.scanInput;
        scTgtEl.value = state.scanTarget;
        dstEl.value = state.dstModel;
        txDataEl.value = state.transmitData;
        const effTarget = state.op === 'transmit' ? state.dstModel : state.model;
        if (effTarget === 'region' && state.anchor === 'cur') state.anchor = 'beg';
        const showAnchor = state.op !== 'to' && effTarget !== 'stream';
        el.querySelector('.w-pg-anchor-wrap').style.display = showAnchor ? '' : 'none';
        anchorEl.value = state.anchor;
        const curOpt = anchorEl.querySelector('option[value="cur"]');
        if (curOpt) curOpt.disabled = (effTarget === 'region');
        capEl.value = String(state.bufCap);
        offEl.value = String(state.offset);
        poolEl.value = String(state.poolSize);
        durEl.value = state.txDurability;

        const isPrintOrTo = state.op === 'print' || state.op === 'to';
        el.querySelector('.w-pg-a1-wrap').style.display = isPrintOrTo ? '' : 'none';
        el.querySelector('.w-pg-a1fmt-wrap').style.display = isPrintOrTo ? '' : 'none';
        el.querySelector('.w-pg-a1w-wrap').style.display = isPrintOrTo && state.arg1Fmt === 'left' ? '' : 'none';
        el.querySelector('.w-pg-a1f-wrap').style.display = isPrintOrTo && state.arg1Fmt === 'left' ? '' : 'none';
        el.querySelector('.w-pg-a2-wrap').style.display = isPrintOrTo ? '' : 'none';
        el.querySelector('.w-pg-a2fmt-wrap').style.display = isPrintOrTo ? '' : 'none';
        el.querySelector('.w-pg-a2p-wrap').style.display = isPrintOrTo && state.arg2Fmt === 'fixed' ? '' : 'none';
        nlBtn.style.display = state.op === 'print' ? '' : 'none';
        concatBtn.style.display = state.op === 'to' ? '' : 'none';

        el.querySelector('.w-pg-scinp-wrap').style.display = state.op === 'scan' ? '' : 'none';
        el.querySelector('.w-pg-sctgt-wrap').style.display = state.op === 'scan' ? '' : 'none';
        el.querySelector('.w-pg-dst-wrap').style.display = state.op === 'transmit' ? '' : 'none';
        el.querySelector('.w-pg-txdata-wrap').style.display = state.op === 'transmit' ? '' : 'none';
        el.querySelector('.w-pg-pool-wrap').style.display = state.parallel && state.op !== 'to' ? '' : 'none';
      }

      function render() {
        syncUi();
        currentSim = simulate(state);
        const cls = currentSim.classify;
        const cg = currentSim.codegen;

        const chips = (arr) => arr.map((c) => '<span class="w-chip">' + ctx.esc(c) + '</span>').join('');
        conceptsHost.innerHTML =
          '<div class="w-pg-status-row"><span class="badge ' + (cls.compatible ? 'ok' : 'err') + '">' +
            ctx.esc(cls.compatible ? t.compatOk : t.compatErr) + '</span>' +
            (cls.compatible ? '' : '<span class="w-pg-err-msg">' + ctx.esc(cls.incompatReason) + '</span>') +
          '</div>' +
          '<div class="w-pg-kv">' +
            (cls.arg1Concepts.length ? '<div><span class="w-label">' + ctx.esc(t.arg1Tag) + '</span><div class="w-pg-chips">' + chips(cls.arg1Concepts) + '</div></div>' : '') +
            (cls.arg2Concepts.length ? '<div><span class="w-label">' + ctx.esc(t.arg2Tag) + '</span><div class="w-pg-chips">' + chips(cls.arg2Concepts) + '</div></div>' : '') +
            '<div><span class="w-label">' + ctx.esc(t.epTag) + '</span><div class="w-pg-chips">' + chips(cls.endpointConcepts) + '</div></div>' +
            (cls.indicatorConcepts.length ? '<div><span class="w-label">' + ctx.esc(t.indTag) + '</span><div class="w-pg-chips">' + chips(cls.indicatorConcepts) + '</div></div>' : '') +
            '<div><span class="w-label">' + ctx.esc(t.canonLbl) + '</span><code>' + ctx.esc(cg.canonicalType) + '</code></div>' +
          '</div>';

        codeApi = FIO.anim.codePanel(codeHost, cg.code, 'cpp', { title: cg.fnName, compact: true });

        const needToWarn = state.op === 'to' && state.toKind === 'to' && /\s/.test(currentSim.payloadText);
        retHost.innerHTML =
          '<div class="w-pg-ret-grid">' +
            '<div><span class="w-label">' + ctx.esc(t.retTypeLbl) + '</span><code>' + ctx.esc(currentSim.returnType) + '</code></div>' +
            '<div><span class="w-label">' + ctx.esc(t.retValLbl) + '</span><span class="badge ' + (currentSim.ok ? 'ok' : 'err') + '">' + ctx.esc(currentSim.returnValue) + '</span></div>' +
            '<div><span class="w-label">' + ctx.esc(t.asyncNoteLbl) + '</span><span>' + ctx.esc(state.async && state.op !== 'to' ? t.needAwait : t.syncDone) + '</span></div>' +
          '</div>' +
          (needToWarn ? '<div class="callout warn" style="margin:8px 0 0"><p>' + ctx.esc(t.toSpaceWarn) + '</p></div>' : '');

        tl.setSteps(currentSim.steps, false);
        if (currentSim.steps.length > 1) tl.seek(currentSim.steps.length - 1);
      }

      el.querySelectorAll('.w-pg-preset').forEach((b) => b.addEventListener('click', () => {
        const p = PRESETS[b.dataset.preset];
        if (!p) return;
        Object.assign(state, p, { preset: b.dataset.preset });
        render();
      }));

      el.querySelectorAll('.w-pg-segbtn').forEach((b) => b.addEventListener('click', () => {
        const g = b.dataset.g;
        const v = b.dataset.v;
        state[g] = v;
        state.preset = null;
        if (g === 'model') {
          if (state.op !== 'to') {
            if (v === 'stream' && state.device !== 'native_file') state.device = 'obuf_file';
            else if (v === 'positioned') state.device = 'native_file';
            else if (v === 'region') state.device = 'oregion_view';
          }
        } else if (g === 'op') {
          if (v === 'to') state.device = 'std::string';
          else if (v === 'transmit') {
            state.device = state.dstModel === 'region' ? 'oregion_view' : (state.dstModel === 'positioned' ? 'native_file' : 'obuf_file');
          } else if (state.device === 'std::string') {
            state.device = state.model === 'region' ? 'oregion_view' : (state.model === 'positioned' ? 'native_file' : 'obuf_file');
          }
        }
        render();
      }));

      devEl.addEventListener('change', () => { state.device = devEl.value; state.preset = null; render(); });
      a1El.addEventListener('input', () => { state.arg1 = a1El.value; state.preset = null; render(); });
      a1FmtEl.addEventListener('change', () => { state.arg1Fmt = a1FmtEl.value; state.preset = null; render(); });
      a1WEl.addEventListener('input', () => { state.arg1Width = Math.max(1, Math.min(24, Number(a1WEl.value) || 8)); state.preset = null; render(); });
      a1FEl.addEventListener('input', () => { state.arg1Fill = (a1FEl.value || ' ')[0]; state.preset = null; render(); });
      a2El.addEventListener('input', () => { state.arg2 = a2El.value; state.preset = null; render(); });
      a2FmtEl.addEventListener('change', () => { state.arg2Fmt = a2FmtEl.value; state.preset = null; render(); });
      a2PEl.addEventListener('input', () => { state.arg2Prec = Math.max(0, Math.min(8, Number(a2PEl.value) || 0)); state.preset = null; render(); });
      nlBtn.addEventListener('click', () => { state.appendNewline = !state.appendNewline; state.preset = null; render(); });
      concatBtn.addEventListener('click', () => { state.toKind = state.toKind === 'to' ? 'concat_std' : 'to'; state.preset = null; render(); });
      scInpEl.addEventListener('input', () => { state.scanInput = scInpEl.value; state.preset = null; render(); });
      scTgtEl.addEventListener('change', () => { state.scanTarget = scTgtEl.value; state.preset = null; render(); });
      dstEl.addEventListener('change', () => {
        state.dstModel = dstEl.value;
        state.device = state.dstModel === 'region' ? 'oregion_view' : (state.dstModel === 'positioned' ? 'native_file' : 'obuf_file');
        state.preset = null;
        render();
      });
      txDataEl.addEventListener('input', () => { state.transmitData = txDataEl.value; state.preset = null; render(); });
      capEl.addEventListener('input', () => { state.bufCap = Math.max(4, Math.min(48, Number(capEl.value) || 24)); state.preset = null; render(); });
      anchorEl.addEventListener('change', () => { state.anchor = anchorEl.value; state.preset = null; render(); });
      offEl.addEventListener('input', () => { state.offset = Math.trunc(Number(offEl.value) || 0); state.preset = null; render(); });
      poolEl.addEventListener('input', () => { state.poolSize = Math.max(1, Math.min(16, Number(poolEl.value) || 4)); state.preset = null; render(); });
      durEl.addEventListener('change', () => { state.txDurability = durEl.value; state.preset = null; render(); });

      el.querySelectorAll('.w-pg-tog').forEach((b) => b.addEventListener('click', () => {
        state[b.dataset.k] = !state[b.dataset.k];
        state.preset = null;
        render();
      }));

      render();
      return { destroy() { tl.destroy(); ctrl.destroy(); } };
    }
  });
})();
