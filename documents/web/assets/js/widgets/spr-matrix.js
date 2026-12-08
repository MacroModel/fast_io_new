/* =========================================================================
   spr-matrix widget: interactive SRP (Stream / Positioned / Region) ×
   4 Core Ops (print / scan / transmit / to) × Execution Indicators composer
   ========================================================================= */
(function () {
  'use strict';

  const S = {
    'zh-CN': {
      model: '访问语义', mS: 'S · 流式 (Stream)', mP: 'P · 定位 (Positioned)', mR: 'R · 区域 (Region)',
      op: '核心操作', opPrint: 'print', opPrintln: 'println', opScan: 'scan', opTransmit: 'transmit', opTo: 'to<T>',
      dstModel: '目标模型', asyncLbl: 'mnp::async (异步)', parLbl: 'mnp::parallel* (并行)', txLbl: 'mnp::tx::* (事务)',
      parHint: '调度策略', parPool: '线程数 P', grain: '粒度 grain', txFlags: '事务指示器',
      orderLbl: '指示器嵌套顺序', reorder: '切换嵌套顺序（验证类型不变性）',
      offset: '偏移量 offset', regCap: '区域容量 (B)', arg1: '参数 1 (字符串)', arg2: '参数 2 (整数)',
      cppTitle: '生成的 C++ 调用', metaConcepts: '所需设备/值概念', metaRet: '返回类型', metaAwait: '异步等待',
      metaCanon: '规范化后 C++ 类型（外层顺序无关）', needAwait: '需要 .get() 或 co_await', syncDone: '同步直接返回',
      toNote: 'to<T> 是纯值域转换 V_out* → T，不涉及设备访问语义或设备指示器。',
      scanInput: '模拟输入文本', byteTitle: '模拟内存 / 文件视图（32 字节窗口）',
      cursorLbl: '流游标 σ', endOffset: '返回结束偏移', transmitted: '传输字节数',
      okStatus: '执行成功', errOverflow: '抛出异常：越界溢出（atomic_record 回滚：0 字节被污染）',
      errNegOffset: '抛出异常：Positioned offset < 0 非法'
    },
    'zh-TW': {
      model: '存取語義', mS: 'S · 串流 (Stream)', mP: 'P · 定位 (Positioned)', mR: 'R · 區域 (Region)',
      op: '核心操作', opPrint: 'print', opPrintln: 'println', opScan: 'scan', opTransmit: 'transmit', opTo: 'to<T>',
      dstModel: '目標模型', asyncLbl: 'mnp::async (非同步)', parLbl: 'mnp::parallel* (平行)', txLbl: 'mnp::tx::* (交易)',
      parHint: '排程策略', parPool: '執行緒數 P', grain: '粒度 grain', txFlags: '交易指示器',
      orderLbl: '指示器巢狀順序', reorder: '切換巢狀順序（驗證型別不變性）',
      offset: '位移量 offset', regCap: '區域容量 (B)', arg1: '參數 1 (字串)', arg2: '參數 2 (整數)',
      cppTitle: '產生的 C++ 呼叫', metaConcepts: '所需裝置/值概念', metaRet: '回傳型別', metaAwait: '非同步等待',
      metaCanon: '規範化後 C++ 型別（外層順序無關）', needAwait: '需要 .get() 或 co_await', syncDone: '同步直接回傳',
      toNote: 'to<T> 是純值域轉換 V_out* → T，不涉及裝置存取語義或裝置指示器。',
      scanInput: '模擬輸入文字', byteTitle: '模擬記憶體 / 檔案視圖（32 位元組視窗）',
      cursorLbl: '串流游標 σ', endOffset: '回傳結束位移', transmitted: '傳輸位元組數',
      okStatus: '執行成功', errOverflow: '拋出例外：越界溢位（atomic_record 回滾：0 位元組被污染）',
      errNegOffset: '拋出例外：Positioned offset < 0 非法'
    },
    en: {
      model: 'Access Model', mS: 'S · Stream', mP: 'P · Positioned', mR: 'R · Region',
      op: 'Core Op', opPrint: 'print', opPrintln: 'println', opScan: 'scan', opTransmit: 'transmit', opTo: 'to<T>',
      dstModel: 'Target Model', asyncLbl: 'mnp::async', parLbl: 'mnp::parallel*', txLbl: 'mnp::tx::*',
      parHint: 'Schedule Hint', parPool: 'Workers P', grain: 'Grain', txFlags: 'Tx Flags',
      orderLbl: 'Wrapper Order', reorder: 'Rotate Wrapper Order (Prove Type Invariance)',
      offset: 'Offset', regCap: 'Region Size (B)', arg1: 'Arg 1 (str)', arg2: 'Arg 2 (int)',
      cppTitle: 'Generated C++ Call', metaConcepts: 'Required Concepts', metaRet: 'Return Type', metaAwait: 'Async Wait',
      metaCanon: 'Canonicalized Endpoint Type (Order-Invariant)', needAwait: 'Requires .get() or co_await', syncDone: 'Synchronous return',
      toNote: 'to<T> is a pure value morphism V_out* → T; it takes no S/P/R endpoint.',
      scanInput: 'Input Text', byteTitle: 'Simulated Memory / File Byte Window (32 B)',
      cursorLbl: 'Stream cursor σ', endOffset: 'Returned end offset', transmitted: 'Bytes transmitted',
      okStatus: 'Succeeded', errOverflow: 'Thrown: out-of-bounds overflow (atomic_record rolled back: 0 dirty bytes)',
      errNegOffset: 'Thrown: negative Positioned offset'
    },
    ja: {
      model: 'アクセス意味論', mS: 'S · ストリーム', mP: 'P · 位置指定', mR: 'R · 領域',
      op: '基本操作', opPrint: 'print', opPrintln: 'println', opScan: 'scan', opTransmit: 'transmit', opTo: 'to<T>',
      dstModel: '出力側モデル', asyncLbl: 'mnp::async (非同期)', parLbl: 'mnp::parallel* (並列)', txLbl: 'mnp::tx::* (トランザクション)',
      parHint: 'スケジュール', parPool: 'ワーカー数 P', grain: '粒度 grain', txFlags: 'Tx 指示子',
      orderLbl: 'ラップ順序', reorder: 'ラップ順を回転（型の不変性を検証）',
      offset: 'オフセット', regCap: '領域サイズ (B)', arg1: '引数 1 (文字列)', arg2: '引数 2 (整数)',
      cppTitle: '生成される C++ 呼び出し', metaConcepts: '要求コンセプト', metaRet: '戻り値型', metaAwait: '非同期待機',
      metaCanon: '正規化後の C++ 型（ラップ順非依存）', needAwait: '.get() または co_await が必要', syncDone: '同期返却',
      toNote: 'to<T> は純粋な値ドメイン変換 V_out* → T であり、デバイス意味論は持ちません。',
      scanInput: '入力テキスト', byteTitle: 'メモリ / ファイル バイトビュー (32 B)',
      cursorLbl: 'ストリームカーソル σ', endOffset: '返却終了オフセット', transmitted: '転送バイト数',
      okStatus: '成功', errOverflow: '例外送出：範囲外オーバーフロー（atomic_record ロールバック：汚染 0 B）',
      errNegOffset: '例外送出：負の Positioned オフセット'
    },
    de: {
      model: 'Zugriffsmodell', mS: 'S · Stream', mP: 'P · Positioniert', mR: 'R · Region',
      op: 'Grundoperation', opPrint: 'print', opPrintln: 'println', opScan: 'scan', opTransmit: 'transmit', opTo: 'to<T>',
      dstModel: 'Zielmodell', asyncLbl: 'mnp::async', parLbl: 'mnp::parallel*', txLbl: 'mnp::tx::*',
      parHint: 'Schedule-Hint', parPool: 'Worker P', grain: 'Granularität', txFlags: 'Tx-Flags',
      orderLbl: 'Schachtelung', reorder: 'Reihenfolge rotieren (Typinvarianz prüfen)',
      offset: 'Offset', regCap: 'Regionsgröße (B)', arg1: 'Arg 1 (Str)', arg2: 'Arg 2 (Int)',
      cppTitle: 'Erzeugter C++-Aufruf', metaConcepts: 'Erforderliche Konzepte', metaRet: 'Rückgabetyp', metaAwait: 'Async-Warten',
      metaCanon: 'Kanonisierter Endpunkttyp (reihenfolgeinvariant)', needAwait: 'Erfordert .get() oder co_await', syncDone: 'Synchrone Rückgabe',
      toNote: 'to<T> ist ein reiner Wert-Morphismus V_out* → T ohne Geräte-Endpunkt.',
      scanInput: 'Eingabetext', byteTitle: 'Simuliertes Speicher-/Dateifenster (32 B)',
      cursorLbl: 'Stream-Cursor σ', endOffset: 'Rückgabe-Endoffset', transmitted: 'Übertragene Bytes',
      okStatus: 'Erfolgreich', errOverflow: 'Ausnahme: Bereichsüberschreitung (atomic_record Rollback: 0 Bytes schmutzig)',
      errNegOffset: 'Ausnahme: negativer Positioned-Offset'
    }
  };

  const ORDERS = [
    ['tx', 'parallel', 'async'],
    ['async', 'tx', 'parallel'],
    ['parallel', 'async', 'tx']
  ];

  function wrapEndpoint(base, cfg) {
    if (cfg.op === 'to') return base;
    const order = ORDERS[(cfg.orderIdx || 0) % ORDERS.length];
    const active = [];
    for (const k of order) {
      if (k === 'async' && cfg.async) active.push('async');
      if (k === 'parallel' && cfg.parallel) active.push('parallel');
      if (k === 'tx' && cfg.tx && cfg.tx.length) active.push('tx');
    }
    let expr = base;
    /* wrap inside-out according to selected order */
    for (let i = active.length - 1; i >= 0; i--) {
      const k = active[i];
      if (k === 'async') expr = 'mnp::async(' + expr + ')';
      else if (k === 'parallel') {
        const hint = cfg.parHint || 'parallel';
        if (hint === 'parallel_static' || hint === 'parallel_streaming') {
          expr = 'mnp::' + hint + '(pool, ' + expr + (cfg.grain ? ', ' + cfg.grain : '') + ')';
        } else if (hint === 'parallel_grained') {
          expr = 'mnp::parallel_grained(pool, ' + (cfg.grain || 64) + 'u, ' + expr + ')';
        } else if (hint === 'parallel_numa') {
          expr = 'mnp::parallel_numa(pool, 0u, ' + expr + ')';
        } else if (hint === 'parallel_affinity') {
          expr = 'mnp::parallel_affinity(pool, part, ' + expr + (cfg.grain ? ', ' + cfg.grain : '') + ')';
        } else {
          expr = 'mnp::parallel(pool, ' + expr + ')';
        }
      } else if (k === 'tx') {
        for (let j = cfg.tx.length - 1; j >= 0; j--) {
          expr = 'mnp::tx::' + cfg.tx[j] + '(' + expr + ')';
        }
      }
    }
    return expr;
  }

  function canonicalType(baseType, cfg) {
    if (cfg.op === 'to') return 'std::string (value codomain)';
    let t = baseType;
    const hasTx = cfg.tx && cfg.tx.length > 0;
    const hasAtomic = hasTx && cfg.tx.includes('atomic_record');
    const hasTorn = hasTx && cfg.tx.includes('torn_safe');
    const dm = hasTx
      ? (cfg.tx.includes('fullfsync') ? 'full_physical'
        : cfg.tx.includes('fsync') ? 'full_metadata'
        : cfg.tx.includes('dsync') ? 'data_only'
        : cfg.tx.includes('persist') ? 'pmem_persist' : 'none')
      : null;
    if (hasTx) t = 'basic_tx_endpoint<tx_spec{' + hasAtomic + ', ' + hasTorn + ', durability_mode::' + dm + '}, ' + t + '>';
    if (cfg.parallel) t = 'basic_parallel_hint<work_stealing_pool*, ' + t + '>';
    if (cfg.async) t = 'basic_async<point_selection<>, ' + t + '>';
    return t;
  }

  function buildExpression(cfg) {
    const m = cfg.model || 'stream';
    const op = cfg.op || 'print';
    const dm = cfg.dstModel || 'region';
    const off = Number.isFinite(cfg.offset) ? cfg.offset : 4;
    const a1 = JSON.stringify(cfg.arg1 != null ? String(cfg.arg1) : 'TX=');
    const a2 = String(Number.isFinite(Number(cfg.arg2)) ? Number(cfg.arg2) : 42);
    const baseEp = m === 'stream' ? (op === 'scan' ? 'ibuf' : 'obuf')
      : m === 'positioned' ? 'pos_file' : 'reg_view';
    const baseType = m === 'stream' ? (op === 'scan' ? 'ibuf_file&' : 'obuf_file&')
      : m === 'positioned' ? 'posix_file&' : 'oregion_view&';
    const wrapped = wrapEndpoint(baseEp, cfg);
    const tail = cfg.async ? '.get()' : '';

    let fnName = '';
    let code = '';
    let ret = 'void';
    const concepts = [];

    if (op === 'to') {
      fnName = 'fast_io::io::to';
      code = 'auto res = fast_io::io::to<std::string>(' + a1 + ', ' + a2 + ');';
      ret = 'std::string';
      concepts.push('printable<char, T>', 'strlike<char, std::string>');
    } else if (op === 'print' || op === 'println') {
      const pfx = m === 'stream' ? '' : (m === 'positioned' ? 'p' : 'r');
      fnName = 'fast_io::io::' + pfx + op;
      if (m === 'stream') {
        code = fnName + '(' + wrapped + ', ' + a1 + ', ' + a2 + ')' + tail + ';';
        ret = cfg.async ? 'async::task<void>' : 'void';
        concepts.push('stream_output_device', 'printable<char, Args...>');
      } else if (m === 'positioned') {
        code = 'auto end_off = ' + fnName + '(' + wrapped + ', ' + off + ', ' + a1 + ', ' + a2 + ')' + tail + ';';
        ret = cfg.async ? 'async::task<intfpos_t>' : 'intfpos_t';
        concepts.push('positioned_output_device', 'printable<char, Args...>');
      } else {
        code = 'auto end_off = ' + fnName + '(' + wrapped + ', ' + off + 'u, ' + a1 + ', ' + a2 + ')' + tail + ';';
        ret = cfg.async ? 'async::task<std::size_t>' : 'std::size_t';
        concepts.push('region_output_device', 'printable<char, Args...>');
      }
    } else if (op === 'scan') {
      const pfx = m === 'stream' ? '' : (m === 'positioned' ? 'p' : 'r');
      fnName = 'fast_io::io::' + pfx + 'scan';
      if (m === 'stream') {
        code = 'bool ok = ' + fnName + '(' + wrapped + ', x)' + tail + ';';
        ret = cfg.async ? 'async::task<void>' : 'bool';
        concepts.push('stream_input_device', 'scannable<char, T>');
      } else if (m === 'positioned') {
        code = 'auto next_off = ' + fnName + '(' + wrapped + ', ' + off + ', x)' + tail + ';';
        ret = cfg.async ? 'async::task<intfpos_t>' : 'intfpos_t';
        concepts.push('positioned_input_device', 'scannable<char, T>');
      } else {
        code = 'auto next_off = ' + fnName + '(' + wrapped + ', ' + off + 'u, x)' + tail + ';';
        ret = cfg.async ? 'async::task<std::size_t>' : 'std::size_t';
        concepts.push('region_input_device', 'scannable<char, T>');
      }
    } else if (op === 'transmit') {
      const c1 = m[0], c2 = dm[0];
      const prefix = (c1 === 's' && c2 === 's') ? '' : (c1 + c2);
      fnName = 'fast_io::io::' + prefix + 'transmit';
      const inArg = m === 'stream' ? 'in_stream' : (m === 'positioned' ? 'in_pos, 0' : 'in_reg, 0u');
      const outRaw = dm === 'stream' ? 'out_stream' : (dm === 'positioned' ? 'out_pos' : 'out_reg');
      const wrappedOut = wrapEndpoint(outRaw, cfg);
      const outArg = dm === 'stream' ? wrappedOut : (dm === 'positioned' ? wrappedOut + ', ' + off : wrappedOut + ', ' + off + 'u');
      code = 'auto res = ' + fnName + '(' + inArg + ', ' + outArg + ')' + tail + ';';
      ret = cfg.async ? 'async::task<transmit_result>' : 'fast_io::transmit_result';
      concepts.push(m + '_input_device', dm + '_output_device');
    }

    if (cfg.parallel && op !== 'to') concepts.push('parallel::scheduler');
    if (cfg.tx && cfg.tx.length && op !== 'to') {
      if (cfg.tx.includes('atomic_record')) concepts.push(m === 'stream' ? 'tx::rollbackable_output_device' : (m === 'region' ? 'tx::atomic_region_output_device' : 'tx::atomic_positioned_output_device'));
      if (cfg.tx.some((x) => x === 'dsync' || x === 'fsync' || x === 'fullfsync')) concepts.push('tx::durable_sync_device');
      if (cfg.tx.includes('persist')) concepts.push('tx::persistent_memory_region');
    }

    return {
      fnName,
      code,
      ret,
      canonType: canonicalType(baseType, cfg),
      concepts,
      needsAwait: !!(cfg.async && op !== 'to')
    };
  }

  function simulateSpr(cfg) {
    const win = new Array(32).fill('#');
    const colors = new Array(32).fill(null);
    const payload = (cfg.arg1 != null ? String(cfg.arg1) : 'TX=') + String(cfg.arg2 != null ? cfg.arg2 : 42) + (cfg.op === 'println' ? '\n' : '');
    const off = Number(cfg.offset) || 0;
    const cap = Math.min(32, Math.max(4, Number(cfg.regCap) || 24));

    if (cfg.op === 'to') {
      for (let i = 0; i < Math.min(32, payload.length); i++) {
        win[i] = payload[i];
        colors[i] = 'var(--accent)';
      }
      return { ok: true, win, colors, cursor: null, endOffset: payload.length, transmitted: payload.length, cap: 32, payload };
    }
    if (cfg.op === 'scan') {
      const inp = String(cfg.scanInput || '  123 ok');
      for (let i = 0; i < Math.min(32, inp.length); i++) {
        win[i] = inp[i];
        colors[i] = 'var(--info)';
      }
      const m = inp.slice(Math.max(0, off)).match(/^\s*([+-]?\d+)/);
      const next = m ? Math.max(0, off) + m[0].length : Math.max(0, off);
      return { ok: true, win, colors, cursor: cfg.model === 'stream' ? next : null, endOffset: next, cap, parsed: m ? m[1] : null };
    }
    if (cfg.model === 'positioned' && off < 0) {
      return { ok: false, err: 'neg_offset', win, colors, cursor: null, endOffset: 0, cap: 32 };
    }
    const maxLen = cfg.model === 'region' ? cap : 32;
    const isAtomic = cfg.tx && cfg.tx.includes('atomic_record');
    if (cfg.model === 'region' && (off < 0 || off + payload.length > maxLen)) {
      if (!isAtomic && off >= 0 && off < maxLen) {
        for (let i = off; i < maxLen; i++) {
          win[i] = payload[i - off];
          colors[i] = 'var(--err)';
        }
      }
      return { ok: false, err: 'overflow', win, colors, cursor: null, endOffset: off, cap: maxLen, payload };
    }
    const writeOff = cfg.model === 'stream' ? 0 : off;
    const color = cfg.model === 'stream' ? 'var(--l-stream)' : (cfg.model === 'positioned' ? 'var(--l-positioned)' : 'var(--l-region)');
    for (let i = 0; i < payload.length && writeOff + i < maxLen; i++) {
      win[writeOff + i] = payload[i];
      colors[writeOff + i] = color;
    }
    return {
      ok: true,
      win,
      colors,
      cursor: cfg.model === 'stream' ? Math.min(32, writeOff + payload.length) : null,
      endOffset: writeOff + payload.length,
      transmitted: payload.length,
      cap: maxLen,
      payload
    };
  }

  window.FIO_SPR_PURE = { buildExpression, canonicalType, simulateSpr, ORDERS };

  FIO.widget('spr-matrix', {
    deps: ['assets/js/anim-kit.js'],
    mount(el, config, ctx) {
      const t = ctx.t(S);
      const state = Object.assign({
        model: 'positioned',
        op: 'print',
        dstModel: 'region',
        async: false,
        parallel: false,
        parHint: 'parallel',
        parPool: 4,
        grain: 16,
        tx: [],
        orderIdx: 0,
        offset: 4,
        regCap: 24,
        arg1: 'VAL=',
        arg2: '2026',
        scanInput: '   429 next'
      }, config || {});
      if (typeof state.tx === 'string') state.tx = state.tx ? [state.tx] : [];

      el.innerHTML =
        '<div class="w-spr-wrap">' +
        '<div class="w-spr-controls">' +
          '<div class="w-spr-row">' +
            '<span class="w-label">' + ctx.esc(t.model) + '</span>' +
            '<div class="w-seg" data-g="model">' +
              '<button type="button" data-v="stream">' + ctx.esc(t.mS) + '</button>' +
              '<button type="button" data-v="positioned">' + ctx.esc(t.mP) + '</button>' +
              '<button type="button" data-v="region">' + ctx.esc(t.mR) + '</button>' +
            '</div>' +
            '<span class="w-label" style="margin-left:auto">' + ctx.esc(t.op) + '</span>' +
            '<div class="w-seg" data-g="op">' +
              '<button type="button" data-v="print">' + ctx.esc(t.opPrint) + '</button>' +
              '<button type="button" data-v="println">' + ctx.esc(t.opPrintln) + '</button>' +
              '<button type="button" data-v="scan">' + ctx.esc(t.opScan) + '</button>' +
              '<button type="button" data-v="transmit">' + ctx.esc(t.opTransmit) + '</button>' +
              '<button type="button" data-v="to">' + ctx.esc(t.opTo) + '</button>' +
            '</div>' +
          '</div>' +
          '<div class="w-spr-row w-spr-inds">' +
            '<button type="button" class="w-btn w-spr-tog" data-ind="async">' + ctx.esc(t.asyncLbl) + '</button>' +
            '<button type="button" class="w-btn w-spr-tog" data-ind="parallel">' + ctx.esc(t.parLbl) + '</button>' +
            '<select class="w-select w-spr-parhint" aria-label="' + ctx.esc(t.parHint) + '">' +
              '<option value="parallel">mnp::parallel</option>' +
              '<option value="parallel_static">mnp::parallel_static</option>' +
              '<option value="parallel_affinity">mnp::parallel_affinity</option>' +
              '<option value="parallel_numa">mnp::parallel_numa</option>' +
              '<option value="parallel_streaming">mnp::parallel_streaming</option>' +
              '<option value="parallel_grained">mnp::parallel_grained</option>' +
            '</select>' +
            '<button type="button" class="w-btn w-spr-tx" data-tx="atomic_record">tx::atomic_record</button>' +
            '<button type="button" class="w-btn w-spr-tx" data-tx="torn_safe">tx::torn_safe</button>' +
            '<button type="button" class="w-btn w-spr-tx" data-tx="dsync">tx::dsync</button>' +
            '<button type="button" class="w-btn w-spr-tx" data-tx="fsync">tx::fsync</button>' +
            '<button type="button" class="w-btn w-spr-tx" data-tx="persist">tx::persist</button>' +
            '<button type="button" class="w-btn w-spr-reorder">' + ctx.esc(t.reorder) + '</button>' +
          '</div>' +
          '<div class="w-spr-row w-spr-inputs">' +
            '<label class="w-spr-fld w-spr-dst-wrap"><span>' + ctx.esc(t.dstModel) + '</span>' +
              '<select class="w-select w-spr-dst"><option value="stream">S</option><option value="positioned">P</option><option value="region">R</option></select></label>' +
            '<label class="w-spr-fld w-spr-off-wrap"><span>' + ctx.esc(t.offset) + '</span>' +
              '<input type="number" class="w-input w-spr-off" value="' + state.offset + '" style="width:74px"></label>' +
            '<label class="w-spr-fld w-spr-cap-wrap"><span>' + ctx.esc(t.regCap) + '</span>' +
              '<input type="number" class="w-input w-spr-cap" min="4" max="32" value="' + state.regCap + '" style="width:74px"></label>' +
            '<label class="w-spr-fld w-spr-a1-wrap"><span>' + ctx.esc(t.arg1) + '</span>' +
              '<input type="text" class="w-input w-spr-a1" value="' + ctx.esc(state.arg1) + '" style="width:110px"></label>' +
            '<label class="w-spr-fld w-spr-a2-wrap"><span>' + ctx.esc(t.arg2) + '</span>' +
              '<input type="text" class="w-input w-spr-a2" value="' + ctx.esc(state.arg2) + '" style="width:90px"></label>' +
            '<label class="w-spr-fld w-spr-sc-wrap" style="display:none"><span>' + ctx.esc(t.scanInput) + '</span>' +
              '<input type="text" class="w-input w-spr-sc" value="' + ctx.esc(state.scanInput) + '" style="width:160px"></label>' +
          '</div>' +
        '</div>' +
        '<div class="w-spr-out">' +
          '<div class="w-spr-code"></div>' +
          '<div class="w-spr-meta"></div>' +
          '<div class="w-spr-grid-head"><span class="w-label">' + ctx.esc(t.byteTitle) + '</span><span class="w-spr-status badge"></span></div>' +
          '<div class="w-spr-grid"></div>' +
        '</div>' +
        '</div>';

      const codeBox = el.querySelector('.w-spr-code');
      const metaBox = el.querySelector('.w-spr-meta');
      const gridBox = el.querySelector('.w-spr-grid');
      const statusEl = el.querySelector('.w-spr-status');
      const dstEl = el.querySelector('.w-spr-dst');
      const parHintEl = el.querySelector('.w-spr-parhint');
      const offEl = el.querySelector('.w-spr-off');
      const capEl = el.querySelector('.w-spr-cap');
      const a1El = el.querySelector('.w-spr-a1');
      const a2El = el.querySelector('.w-spr-a2');
      const scEl = el.querySelector('.w-spr-sc');
      const grid = FIO.anim.byteGrid(gridBox, { cells: 32, cols: 16 });

      function syncButtons() {
        el.querySelectorAll('.w-seg button').forEach((b) => {
          const g = b.closest('.w-seg').dataset.g;
          b.setAttribute('aria-pressed', String(state[g] === b.dataset.v));
        });
        el.querySelectorAll('.w-spr-tog').forEach((b) => {
          b.setAttribute('aria-pressed', String(!!state[b.dataset.ind]));
          b.disabled = state.op === 'to';
        });
        el.querySelectorAll('.w-spr-tx').forEach((b) => {
          b.setAttribute('aria-pressed', String(state.tx.includes(b.dataset.tx)));
          b.disabled = state.op === 'to';
        });
        parHintEl.style.display = state.parallel && state.op !== 'to' ? '' : 'none';
        parHintEl.value = state.parHint;
        dstEl.value = state.dstModel;
        el.querySelector('.w-spr-dst-wrap').style.display = state.op === 'transmit' ? '' : 'none';
        el.querySelector('.w-spr-off-wrap').style.display = (state.model !== 'stream' && state.op !== 'to') || (state.op === 'transmit' && state.dstModel !== 'stream') ? '' : 'none';
        el.querySelector('.w-spr-cap-wrap').style.display = (state.model === 'region' || (state.op === 'transmit' && state.dstModel === 'region')) && state.op !== 'to' ? '' : 'none';
        const isScan = state.op === 'scan';
        el.querySelector('.w-spr-a1-wrap').style.display = isScan || state.op === 'transmit' ? 'none' : '';
        el.querySelector('.w-spr-a2-wrap').style.display = isScan || state.op === 'transmit' ? 'none' : '';
        el.querySelector('.w-spr-sc-wrap').style.display = isScan ? '' : 'none';
      }

      function render() {
        syncButtons();
        const expr = buildExpression(state);
        const sim = simulateSpr(state);
        codeBox.innerHTML = '';
        codeBox.appendChild(ctx.codeBlock(expr.code, 'cpp', { title: t.cppTitle, noLn: true, compact: true }));
        metaBox.innerHTML =
          (state.op === 'to' ? '<div class="callout note" style="margin:8px 0 0"><p>' + ctx.esc(t.toNote) + '</p></div>' : '') +
          '<div class="w-spr-kv">' +
            '<div><span class="w-label">' + ctx.esc(t.metaRet) + '</span><code>' + ctx.esc(expr.ret) + '</code></div>' +
            '<div><span class="w-label">' + ctx.esc(t.metaAwait) + '</span><span>' + ctx.esc(expr.needsAwait ? t.needAwait : t.syncDone) + '</span></div>' +
            '<div><span class="w-label">' + ctx.esc(t.metaConcepts) + '</span><span class="w-spr-chips">' +
              expr.concepts.map((c) => '<span class="w-chip">' + ctx.esc(c) + '</span>').join('') + '</span></div>' +
            '<div><span class="w-label">' + ctx.esc(t.metaCanon) + '</span><code>' + ctx.esc(expr.canonType) + '</code></div>' +
          '</div>';

        grid.clear('#');
        for (let i = 0; i < 32; i++) {
          if (i >= sim.cap) {
            grid.setByte(i, '×', null);
            grid.cells[i].style.opacity = '0.3';
          } else {
            grid.cells[i].style.opacity = '1';
            grid.setByte(i, sim.win[i], sim.colors[i]);
          }
        }
        if (sim.ok) {
          statusEl.className = 'w-spr-status badge ok';
          const info = sim.cursor != null ? t.cursorLbl + ' = ' + sim.cursor
            : (state.op === 'transmit' ? t.transmitted + ' = ' + sim.transmitted : t.endOffset + ' = ' + sim.endOffset);
          statusEl.textContent = t.okStatus + ' · ' + info;
          const start = state.model === 'stream' ? 0 : Math.max(0, Number(state.offset) || 0);
          if (state.op !== 'scan') grid.highlight([start, Math.min(32, start + (sim.payload ? sim.payload.length : 0))]);
        } else {
          statusEl.className = 'w-spr-status badge err';
          statusEl.textContent = sim.err === 'neg_offset' ? t.errNegOffset : t.errOverflow;
        }
      }

      el.querySelectorAll('.w-seg button').forEach((b) => b.addEventListener('click', () => {
        state[b.closest('.w-seg').dataset.g] = b.dataset.v;
        render();
      }));
      el.querySelectorAll('.w-spr-tog').forEach((b) => b.addEventListener('click', () => {
        state[b.dataset.ind] = !state[b.dataset.ind];
        render();
      }));
      el.querySelectorAll('.w-spr-tx').forEach((b) => b.addEventListener('click', () => {
        const k = b.dataset.tx;
        const i = state.tx.indexOf(k);
        if (i >= 0) state.tx.splice(i, 1);
        else state.tx.push(k);
        render();
      }));
      el.querySelector('.w-spr-reorder').addEventListener('click', () => {
        state.orderIdx = (state.orderIdx + 1) % ORDERS.length;
        render();
      });
      parHintEl.addEventListener('change', () => { state.parHint = parHintEl.value; render(); });
      dstEl.addEventListener('change', () => { state.dstModel = dstEl.value; render(); });
      offEl.addEventListener('input', () => { state.offset = Number(offEl.value) || 0; render(); });
      capEl.addEventListener('input', () => { state.regCap = Number(capEl.value) || 24; render(); });
      a1El.addEventListener('input', () => { state.arg1 = a1El.value; render(); });
      a2El.addEventListener('input', () => { state.arg2 = a2El.value; render(); });
      scEl.addEventListener('input', () => { state.scanInput = scEl.value; render(); });

      render();
      return { destroy() {} };
    }
  });
})();
