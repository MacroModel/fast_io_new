/* =========================================================================
   combo-anim widget: Orthogonal Async × Parallel × Transactional IO pipeline
   ========================================================================= */
(function () {
  'use strict';

  const S = {
    'zh-CN': {
      itemsLbl: '输入序列 items', modeLbl: '组合目标',
      modeP: 'Positioned 文件 (mnp::tx::dsync + parallel + async)',
      modeR: 'Region 内存 (mnp::tx::atomic_record + parallel)',
      togAsync: 'mnp::async', togPar: 'mnp::parallel(pool)', togTx: 'mnp::tx (dsync / atomic)',
      orderBtn: '旋转包裹顺序', injectOvf: '注入溢出失败',
      canonLbl: '规范化 C++ 端点类型', sameNote: '所有外层顺序产生完全一致的规范类型与执行流',
      stageFlow: '全链路流水线（并行格式化 → 前缀和排布 → 原子暂存 → 异步环提交 → 持久化完成）',
      codeTitle: '组合实例代码（来自实测验证用例）', fileTitle: '目标字节窗口（64 B）',
      workersTitle: '并行格式化分片与前缀和偏移',
      s1: '1. 提取执行意图', s1d: '编译期规范化嵌套包装器，剥离出统一的 tx_spec、parallel 调度器与 async 句柄。',
      s2: '2. Pass 1 · 并行测量分片', s2d: '工作窃取线程池各 Worker 并行格式化分片，精确计算每项字节长度 L_i。',
      s2_ser: '2. 串行退化路径（Pool 禁用）', s2_serd: '单线程依次格式化所有元素，无 work-stealing，无并发扩展。',
      s3: '3. Pass 2 · 前缀和偏移排布', s3d: '对 L_i 做前缀和 O_i = Σ_{j<i} L_j，将每个分片双射到互斥区间 [O_i, O_i + L_i)。',
      s4: '4. 原子边界检查与暂存', s4d: '检验总长 L_total 是否超出区域容量；若越界立即抛出异常，目标零字节被修改！',
      s4_err: '检测到越界溢出！atomic_record 回滚并抛出异常：目标全为初始 "#"，0 字节被污染！',
      s5: '5. 组装带持久标志的异步请求', s5d: '提交至 io_uring / IoRing 环，携带 RWF_DSYNC（数据持久化）标志或同步直接 pwrite。',
      s5_sync: '5. 同步写入执行', s5_syncd: '不使用 async 环，在调用线程直接阻塞发射写入（并触发同步刷盘）。',
      s6: '6. 完成队列唤醒与持久化落盘', s6d: 'CQE 返回且数据已安全落盘（fdatasync/RWF_DSYNC 完成），.get() 返回最终偏移！',
      abort: '已中止（0 字节污染）'
    },
    'zh-TW': {
      itemsLbl: '輸入序列 items', modeLbl: '組合目標',
      modeP: 'Positioned 檔案 (mnp::tx::dsync + parallel + async)',
      modeR: 'Region 記憶體 (mnp::tx::atomic_record + parallel)',
      togAsync: 'mnp::async', togPar: 'mnp::parallel(pool)', togTx: 'mnp::tx (dsync / atomic)',
      orderBtn: '旋轉包裹順序', injectOvf: '注入溢位失敗',
      canonLbl: '規範化 C++ 端點型別', sameNote: '所有外層順序產生完全一致的規範型別與執行流',
      stageFlow: '全鏈路管線（平行格式化 → 前綴和排布 → 原子暫存 → 非同步環提交 → 持久化完成）',
      codeTitle: '組合實例程式碼（來自實測驗證案例）', fileTitle: '目標位元組視窗（64 B）',
      workersTitle: '平行格式化分片與前綴和位移',
      s1: '1. 萃取執行意圖', s1d: '編譯期規範化巢狀包裝器，剝離出統一的 tx_spec、parallel 排程器與 async 控制代碼。',
      s2: '2. Pass 1 · 平行量測分片', s2d: '工作竊取執行緒池各 Worker 平行格式化分片，精確計算每項位元組長度 L_i。',
      s2_ser: '2. 串行退化路徑（Pool 停用）', s2_serd: '單執行緒依序格式化所有元素，無 work-stealing，無平行擴展。',
      s3: '3. Pass 2 · 前綴和位移排布', s3d: '對 L_i 做前綴和 O_i = Σ_{j<i} L_j，將每個分片雙射到互斥區間 [O_i, O_i + L_i)。',
      s4: '4. 原子邊界檢查與暫存', s4d: '檢驗總長 L_total 是否超出區域容量；若越界立即拋出例外，目標零位元組被修改！',
      s4_err: '偵測到越界溢位！atomic_record 回滾並拋出例外：目標全為初始 "#"，0 位元組被污染！',
      s5: '5. 組裝帶持久旗標的非同步請求', s5d: '提交至 io_uring / IoRing 環，攜帶 RWF_DSYNC（資料持久化）旗標或同步直接 pwrite。',
      s5_sync: '5. 同步寫入執行', s5_syncd: '不使用 async 環，在呼叫執行緒直接阻塞發射寫入（並觸發同步刷盤）。',
      s6: '6. 完成佇列喚醒與持久化落盤', s6d: 'CQE 返回且資料已安全落盤（fdatasync/RWF_DSYNC 完成），.get() 回傳最終位移！',
      abort: '已中止（0 位元組污染）'
    },
    en: {
      itemsLbl: 'Input items', modeLbl: 'Target Mode',
      modeP: 'Positioned File (tx::dsync + parallel + async)',
      modeR: 'Region Arena (tx::atomic_record + parallel)',
      togAsync: 'mnp::async', togPar: 'mnp::parallel(pool)', togTx: 'mnp::tx (dsync / atomic)',
      orderBtn: 'Rotate Wrapper Order', injectOvf: 'Inject Overflow Failure',
      canonLbl: 'Canonical C++ Endpoint Type', sameNote: 'All outer wrapper orders normalize to the exact same type & pipeline',
      stageFlow: 'End-to-End Pipeline (Parallel Format → Prefix Sum → Atomic Guard → Async Ring → Durable)',
      codeTitle: 'Combined Real Example (verified in test suite)', fileTitle: 'Target Byte Window (64 B)',
      workersTitle: 'Parallel Shard Formatting & Prefix-Sum Offsets',
      s1: '1. Canonicalize Intent', s1d: 'Compile-time traits extract tx_spec, parallel scheduler & async handle independent of nesting order.',
      s2: '2. Pass 1 · Parallel Formatting', s2d: 'Workers format items in parallel into per-worker slabs and compute exact lengths L_i.',
      s2_ser: '2. Serial Fallback (Parallel Off)', s2_serd: 'Single thread formats items sequentially into one staging buffer.',
      s3: '3. Pass 2 · Prefix-Sum Placement', s3d: 'Exclusive prefix sum O_i = Σ_{j<i} L_j assigns disjoint intervals [O_i, O_i + L_i).',
      s4: '4. Atomic Staging / Bounds Gate', s4d: 'Check total bytes against capacity; overflow aborts before mutating a single target byte.',
      s4_err: 'Overflow detected! atomic_record aborts & throws — target retains all "#", 0 dirty bytes!',
      s5: '5. Async Ring Submit (RWF_DSYNC)', s5d: 'Submit single fused write request with durability flag onto io_uring / IoRing.',
      s5_sync: '5. Synchronous Submit (Async Off)', s5_syncd: 'Caller thread issues blocking pwritev2 / memcpy + durability barrier.',
      s6: '6. Completion & Durable Commit', s6d: 'CQE lands after media flush; .get() returns the exact end offset.',
      abort: 'Aborted (0 dirty bytes)'
    },
    ja: {
      itemsLbl: '入力 items', modeLbl: 'ターゲットモード',
      modeP: 'Positioned ファイル (tx::dsync + parallel + async)',
      modeR: 'Region アリーナ (tx::atomic_record + parallel)',
      togAsync: 'mnp::async', togPar: 'mnp::parallel(pool)', togTx: 'mnp::tx (dsync / atomic)',
      orderBtn: 'ラップ順を回転', injectOvf: 'オーバーフロー注入',
      canonLbl: '正規化後の C++ 型', sameNote: 'すべての外層ラップ順が同一の型と実行パイプラインへ収束します',
      stageFlow: 'パイプライン（並列整形 → プレフィックス和 → 原子境界検査 → 非同期投入 → 永続完了）',
      codeTitle: '合成実例コード（検証テスト準拠）', fileTitle: '出力バイトウィンドウ (64 B)',
      workersTitle: '並列シャード整形とプレフィックス和オフセット',
      s1: '1. 実行意図の正規化', s1d: 'コンパイル時特性で tx_spec・並列スケジューラ・async をラップ順に依らず抽出します。',
      s2: '2. Pass 1 · 並列フォーマット', s2d: 'ワーカーが並列に各項目を整形し、正確なバイト長 L_i を計測します。',
      s2_ser: '2. 直列フォールバック (並列 OFF)', s2_serd: '単一スレッドで順次フォーマットします。',
      s3: '3. Pass 2 · プレフィックス和配置', s3d: '排他的プレフィックス和 O_i = Σ_{j<i} L_j で非重複区間 [O_i, O_i + L_i) を確定。',
      s4: '4. 原子ステージング / 境界検査', s4d: '容量超過を検証。超過時は 1 バイトも書き込まず即座に例外送出します。',
      s4_err: 'オーバーフロー検出！atomic_record がロールバックし送出：出力は初期 "#" のまま汚染 0 B！',
      s5: '5. 非同期リング投入 (RWF_DSYNC)', s5d: '永続化フラグ付きの単一書き込みリクエストを io_uring / IoRing に投入。',
      s5_sync: '5. 同期実行 (Async OFF)', s5_syncd: '呼び出しスレッドがブロッキング書き込みと永続化バリアを実行します。',
      s6: '6. 完了と永続コミット', s6d: '永続化完了後に CQE が返り、.get() が正確な終了オフセットを返します。',
      abort: '中断 (汚染 0 B)'
    },
    de: {
      itemsLbl: 'Eingabe items', modeLbl: 'Zielmodus',
      modeP: 'Positioned-Datei (tx::dsync + parallel + async)',
      modeR: 'Region-Arena (tx::atomic_record + parallel)',
      togAsync: 'mnp::async', togPar: 'mnp::parallel(pool)', togTx: 'mnp::tx (dsync / atomic)',
      orderBtn: 'Schachtelung rotieren', injectOvf: 'Überlauf injizieren',
      canonLbl: 'Kanonischer C++-Typ', sameNote: 'Alle äußeren Schachtelungen konvergieren auf denselben Typ & Ablauf',
      stageFlow: 'Pipeline (Parallele Formatierung → Präfixsumme → Atomarprüfung → Async-Ring → Dauerhaft)',
      codeTitle: 'Kombiniertes Realbeispiel (aus der Testsuite)', fileTitle: 'Ziel-Bytefenster (64 B)',
      workersTitle: 'Parallele Shard-Formatierung & Präfixsummen-Offsets',
      s1: '1. Intention kanonisieren', s1d: 'Compile-Zeit-Traits extrahieren tx_spec, Scheduler und async unabhängig von der Schachtelung.',
      s2: '2. Pass 1 · Parallele Formatierung', s2d: 'Worker formatieren Shards parallel und bestimmen exakte Längen L_i.',
      s2_ser: '2. Serieller Fallback (Parallel Aus)', s2_serd: 'Ein einzelner Thread formatiert nacheinander.',
      s3: '3. Pass 2 · Präfixsummen-Platzierung', s3d: 'Exklusive Präfixsumme O_i = Σ_{j<i} L_j vergibt disjunkte Intervalle [O_i, O_i + L_i).',
      s4: '4. Atomares Staging / Grenzprüfung', s4d: 'Kapazitätsprüfung vor Zielmutation; bei Überlauf bleibt das Ziel komplett unverändert.',
      s4_err: 'Überlauf erkannt! atomic_record bricht ab & wirft — Ziel bleibt "#" (0 schmutzige Bytes)!',
      s5: '5. Async-Ring-Einreichung (RWF_DSYNC)', s5d: 'Einzelner Schreib-Request mit Dauerhaftigkeits-Flag an io_uring / IoRing.',
      s5_sync: '5. Synchrone Ausführung (Async Aus)', s5_syncd: 'Aufrufer-Thread führt blockierendes Schreiben plus Sync-Barriere aus.',
      s6: '6. Abschluss & Dauerhaftes Commit', s6d: 'CQE trifft nach Flush ein; .get() liefert den exakten Endoffset.',
      abort: 'Abgebrochen (0 schmutzige Bytes)'
    }
  };

  const ORDERS = [
    ['tx', 'parallel', 'async'],
    ['async', 'tx', 'parallel'],
    ['parallel', 'async', 'tx']
  ];

  function canonicalWrapperType(cfg) {
    const base = cfg.mode === 'region' ? 'oregion_view&' : 'posix_file&';
    const txName = cfg.mode === 'region' ? 'tx_spec{true, false, durability_mode::none}' : 'tx_spec{false, false, durability_mode::data_only}';
    let inner = base;
    if (cfg.tx) inner = 'basic_tx_endpoint<' + txName + ', ' + inner + '>';
    if (cfg.parallel) inner = 'basic_parallel_hint<work_stealing_pool*, ' + inner + '>';
    if (cfg.async) inner = 'basic_async<point_selection<>, ' + inner + '>';
    return inner;
  }

  function formatWrapperExpr(cfg) {
    const order = ORDERS[(cfg.orderIdx || 0) % ORDERS.length];
    const base = cfg.mode === 'region' ? 'par_reg' : 'pf';
    let expr = base;
    for (let i = order.length - 1; i >= 0; i--) {
      const k = order[i];
      if (k === 'async' && cfg.async) expr = 'mnp::async(' + expr + ')';
      else if (k === 'parallel' && cfg.parallel) expr = 'mnp::parallel(pool, ' + expr + ')';
      else if (k === 'tx' && cfg.tx) expr = 'mnp::tx::' + (cfg.mode === 'region' ? 'atomic_record' : 'dsync') + '(' + expr + ')';
    }
    return expr;
  }

  function buildComboSteps(cfg, dict) {
    const items = (cfg.items || [10, 20, 30, 40, 50, 60, 70, 80]).slice(0, 12);
    const fmtStrs = items.map((v) => '[' + v + ']');
    let sum = 0;
    const offsets = fmtStrs.map((s, i) => {
      const o = sum;
      sum += s.length;
      return { idx: i, val: items[i], text: s, off: o, len: s.length, worker: cfg.parallel ? (i % 4) : 0 };
    });
    const cap = cfg.overflow ? 16 : 64;
    const isOverflow = cfg.overflow || (cfg.mode === 'region' && sum > cap);

    const steps = [
      { id: 'norm', stage: 0, line: 4, title: dict.s1, desc: dict.s1d, offsets, written: false, failed: false, cap, total: sum },
      { id: 'fmt', stage: 1, line: 5, title: cfg.parallel ? dict.s2 : dict.s2_ser, desc: cfg.parallel ? dict.s2d : dict.s2_serd, offsets, written: false, failed: false, cap, total: sum },
      { id: 'scan', stage: 2, line: 6, title: dict.s3, desc: dict.s3d, offsets, written: false, failed: false, cap, total: sum },
      isOverflow
        ? { id: 'guard_fail', stage: 3, line: 7, title: dict.s4, desc: dict.s4_err, offsets, written: false, failed: true, cap, total: sum }
        : { id: 'guard_ok', stage: 3, line: 7, title: dict.s4, desc: dict.s4d, offsets, written: false, failed: false, cap, total: sum }
    ];
    if (!isOverflow) {
      steps.push(
        { id: 'submit', stage: 4, line: 8, title: cfg.async ? dict.s5 : dict.s5_sync, desc: cfg.async ? dict.s5d : dict.s5_syncd, offsets, written: false, failed: false, cap, total: sum },
        { id: 'done', stage: 5, line: 9, title: dict.s6, desc: dict.s6d, offsets, written: true, failed: false, cap, total: sum }
      );
    }
    return steps;
  }

  window.FIO_COMBO_PURE = { canonicalWrapperType, formatWrapperExpr, buildComboSteps };

  const WORKER_COLORS = ['var(--l-parallel)', 'var(--l-stream)', 'var(--l-region)', 'var(--l-async)'];

  FIO.widget('combo-anim', {
    deps: ['assets/js/anim-kit.js'],
    mount(el, config, ctx) {
      const t = ctx.t(S);
      const state = Object.assign({
        mode: 'positioned',
        async: true,
        parallel: true,
        tx: true,
        orderIdx: 0,
        overflow: false,
        itemsRaw: '10,20,30,40,50,60,70,80'
      }, config || {});

      function parseItems() {
        const arr = state.itemsRaw.split(/[,\s]+/).map((x) => parseInt(x, 10)).filter((n) => Number.isFinite(n));
        return arr.length ? arr : [10, 20, 30, 40];
      }

      el.innerHTML =
        '<div class="w-combo-wrap">' +
          '<div class="w-toolbar w-combo-bar">' +
            '<div class="w-seg" data-g="mode">' +
              '<button type="button" data-v="positioned">' + ctx.esc(t.modeP) + '</button>' +
              '<button type="button" data-v="region">' + ctx.esc(t.modeR) + '</button>' +
            '</div>' +
            '<button type="button" class="w-btn w-c-tog" data-k="async">' + ctx.esc(t.togAsync) + '</button>' +
            '<button type="button" class="w-btn w-c-tog" data-k="parallel">' + ctx.esc(t.togPar) + '</button>' +
            '<button type="button" class="w-btn w-c-tog" data-k="tx">' + ctx.esc(t.togTx) + '</button>' +
            '<button type="button" class="w-btn w-c-order">' + ctx.esc(t.orderBtn) + '</button>' +
            '<button type="button" class="w-btn w-c-ovf">' + ctx.esc(t.injectOvf) + '</button>' +
            '<label class="w-c-items"><span>' + ctx.esc(t.itemsLbl) + '</span>' +
              '<input type="text" class="w-input w-c-inp" value="' + ctx.esc(state.itemsRaw) + '"></label>' +
          '</div>' +
          '<div class="w-c-ctrl"></div>' +
          '<div class="w-c-body">' +
            '<div class="w-c-stages"></div>' +
            '<div class="w-c-banner"></div>' +
            '<div class="w-c-canon"><span class="w-label">' + ctx.esc(t.canonLbl) + '</span> <code class="w-c-canon-code"></code> <span class="badge ok">' + ctx.esc(t.sameNote) + '</span></div>' +
            '<div class="w-c-split">' +
              '<div class="w-c-code"></div>' +
              '<div class="w-c-shards"></div>' +
            '</div>' +
            '<div class="w-c-grid-head"><span class="w-label">' + ctx.esc(t.fileTitle) + '</span><span class="w-c-status badge"></span></div>' +
            '<div class="w-c-grid"></div>' +
          '</div>' +
        '</div>';

      const ctrlHost = el.querySelector('.w-c-ctrl');
      const stagesEl = el.querySelector('.w-c-stages');
      const bannerEl = el.querySelector('.w-c-banner');
      const canonCodeEl = el.querySelector('.w-c-canon-code');
      const codeHost = el.querySelector('.w-c-code');
      const shardsEl = el.querySelector('.w-c-shards');
      const gridHost = el.querySelector('.w-c-grid');
      const statusEl = el.querySelector('.w-c-status');

      const grid = FIO.anim.byteGrid(gridHost, { cells: 64, cols: 16 });
      let codeApi = null;

      function makeCode() {
        const ep = formatWrapperExpr(state);
        const items = parseItems();
        if (state.mode === 'region') {
          return '// Quadrant: tx::atomic_record × mnp::parallel\n' +
            'fast_io::oregion_view par_reg{arena, ' + (state.overflow ? '16u' : '64u') + '};\n' +
            'std::vector<int> items{' + items.join(', ') + '};\n' +
            'auto end = fast_io::io::rprint(\n' +
            '  ' + ep + ', 0u,\n' +
            '  mnp::parallel_range(items, 16u, [](auto &sink, int v) {\n' +
            '    fast_io::fmt::print<"[{}]">(sink, v);\n' +
            '  })' +
            ');\n// Check end offset and zero-dirty invariant';
        }
        const tail = state.async ? '.get()' : '';
        return '// Quadrant: tx::dsync × mnp::parallel × mnp::async\n' +
          'fast_io::posix_file pf{path, open_mode::out | open_mode::creat};\n' +
          'std::vector<int> items{' + items.join(', ') + '};\n' +
          'auto end = fast_io::io::pprint(\n' +
          '  ' + ep + ', 0,\n' +
          '  mnp::parallel_range(items, 16u, [](auto &sink, int v) {\n' +
          '    fast_io::fmt::print<"[{}]">(sink, v);\n' +
          '  })' +
          ')' + tail + ';\n// End offset == sum(L_i), durable on disk';
      }

      const tl = FIO.anim.timeline([], {
        intervalMs: 1100,
        reducedMotion: ctx.reducedMotion,
        onStep(step) {
          if (!step) return;
          const stageNames = [t.s1, t.s2, t.s3, t.s4, t.s5, t.s6];
          stagesEl.innerHTML = stageNames.map((nm, i) => {
            const cls = step.failed && i === step.stage ? 'err' : (i === step.stage ? 'active' : (i < step.stage ? 'done' : ''));
            return '<div class="w-c-stage ' + cls + '">' + ctx.esc(nm) + '</div>';
          }).join('');
          bannerEl.className = 'w-c-banner callout ' + (step.failed ? 'danger' : 'note');
          bannerEl.innerHTML = '<p class="callout-title">' + ctx.esc(step.title) + '</p><p>' + ctx.esc(step.desc) + '</p>';
          if (codeApi) codeApi.setLine(step.line);

          shardsEl.innerHTML = '<div class="w-label" style="margin-bottom:6px">' + ctx.esc(t.workersTitle) + '</div>' +
            '<div class="w-c-shard-list">' +
            step.offsets.map((o) => {
              const showOff = step.stage >= 2;
              const wc = WORKER_COLORS[o.worker % 4];
              return '<div class="w-c-shard" style="--wc:' + wc + '">' +
                '<span class="w-c-w">W' + o.worker + '</span>' +
                '<code>' + ctx.esc(o.text) + '</code>' +
                '<span class="w-mono w-c-len">L=' + o.len + (showOff ? ' · O=' + o.off : '') + '</span>' +
                '</div>';
            }).join('') +
            '</div>';

          grid.clear('#');
          for (let i = 0; i < 64; i++) {
            grid.cells[i].style.opacity = i >= step.cap ? '0.28' : '1';
          }
          if (step.written) {
            for (const o of step.offsets) {
              grid.writeStr(o.off, o.text, WORKER_COLORS[o.worker % 4]);
            }
            grid.highlight([0, Math.min(64, step.total)]);
            statusEl.className = 'w-c-status badge ok';
            statusEl.textContent = 'end = ' + step.total + ' B';
          } else if (step.failed) {
            statusEl.className = 'w-c-status badge err';
            statusEl.textContent = t.abort;
          } else {
            statusEl.className = 'w-c-status badge info';
            statusEl.textContent = 'staging: ' + step.total + ' / ' + step.cap + ' B';
          }
        }
      });
      const ctrl = FIO.anim.controls(ctrlHost, tl, ctx);

      function rebuild() {
        el.querySelectorAll('.w-seg button').forEach((b) => b.setAttribute('aria-pressed', String(state.mode === b.dataset.v)));
        el.querySelectorAll('.w-c-tog').forEach((b) => b.setAttribute('aria-pressed', String(!!state[b.dataset.k])));
        el.querySelector('.w-c-ovf').setAttribute('aria-pressed', String(!!state.overflow));
        canonCodeEl.textContent = canonicalWrapperType(state);
        codeApi = FIO.anim.codePanel(codeHost, makeCode(), 'cpp', { title: t.codeTitle });
        const steps = buildComboSteps({ mode: state.mode, async: state.async, parallel: state.parallel, tx: state.tx, overflow: state.overflow, items: parseItems() }, t);
        tl.setSteps(steps, false);
      }

      el.querySelectorAll('.w-seg button').forEach((b) => b.addEventListener('click', () => { state.mode = b.dataset.v; rebuild(); }));
      el.querySelectorAll('.w-c-tog').forEach((b) => b.addEventListener('click', () => { state[b.dataset.k] = !state[b.dataset.k]; rebuild(); }));
      el.querySelector('.w-c-order').addEventListener('click', () => { state.orderIdx = (state.orderIdx + 1) % ORDERS.length; rebuild(); });
      el.querySelector('.w-c-ovf').addEventListener('click', () => { state.overflow = !state.overflow; rebuild(); });
      el.querySelector('.w-c-inp').addEventListener('input', (e) => { state.itemsRaw = e.target.value; rebuild(); });

      rebuild();
      return { destroy() { tl.destroy(); ctrl.destroy(); } };
    }
  });
})();
