/* =========================================================================
   tx-anim widget: Interactive Transactional & Durable Storage I/O Explorer
   Covers:
     1. atomic_record on a region (oregion_view)
     2. rollback_guard / atomic_record on obuffer_view
     3. Durability ladder (none / pmem_persist / data_only / full_metadata / full_physical)
     4. torn_safe & atomic_write_granularity (RWF_ATOMIC)
     5. write_batch WAL frame + hardware Castagnoli CRC32C + bit-flip verifier
   Exposes pure logic helpers via window.FIO_TX_PURE for Node unit tests.
   ========================================================================= */
(function (root) {
  'use strict';

  const win = typeof window !== 'undefined' ? window : root;
  const fioTarget = (root && root.FIO) || (win && win.FIO) || {};
  if (win && !win.FIO) win.FIO = fioTarget;
  if (root && !root.FIO) root.FIO = fioTarget;
  const FIO = fioTarget;

  // =========================================================================
  // Pure Transactional Logic Helpers (exposed as window.FIO_TX_PURE)
  // =========================================================================

  const CRC32C_POLY = 0x82f63b78;
  const CRC32C_TABLE = (function () {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let b = 0; b < 8; b++) {
        c = (c & 1) ? ((c >>> 1) ^ CRC32C_POLY) : (c >>> 1);
      }
      t[i] = c >>> 0;
    }
    return t;
  })();

  function encodeUtf8(str) {
    const s = String(str == null ? '' : str);
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(s);
    }
    const out = [];
    for (let i = 0; i < s.length; i++) {
      let code = s.charCodeAt(i);
      if (code < 0x80) {
        out.push(code);
      } else if (code < 0x800) {
        out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
      } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < s.length) {
        const next = s.charCodeAt(++i);
        code = 0x10000 + (((code & 0x3ff) << 10) | (next & 0x3ff));
        out.push(
          0xf0 | (code >> 18),
          0x80 | ((code >> 12) & 0x3f),
          0x80 | ((code >> 6) & 0x3f),
          0x80 | (code & 0x3f)
        );
      } else {
        out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
      }
    }
    return new Uint8Array(out);
  }

  function toUint8Array(input) {
    if (input == null) return new Uint8Array(0);
    if (typeof input === 'string') return encodeUtf8(input);
    if (input instanceof Uint8Array) return input;
    if (input instanceof ArrayBuffer) return new Uint8Array(input);
    if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    if (Array.isArray(input) || (typeof input.length === 'number' && typeof input !== 'function')) {
      const out = new Uint8Array(input.length);
      for (let i = 0; i < input.length; i++) out[i] = Number(input[i]) & 0xff;
      return out;
    }
    return new Uint8Array(0);
  }

  function crc32c(input) {
    const bytes = toUint8Array(input);
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc = (crc >>> 8) ^ CRC32C_TABLE[(crc ^ bytes[i]) & 0xff];
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function maskCrc32c(c) {
    const u = c >>> 0;
    const rot = ((u >>> 15) | (u << 17)) >>> 0;
    return (rot + 0xa282ead8) >>> 0;
  }

  function unmaskCrc32c(m) {
    const u = m >>> 0;
    const rot = (u - 0xa282ead8) >>> 0;
    return ((rot >>> 17) | (rot << 15)) >>> 0;
  }

  function toNonNegBigInt(val) {
    if (typeof val === 'bigint') return val;
    if (typeof val === 'string') {
      const s = val.trim();
      if (!s) return NaN;
      if (/^0x[0-9a-f]+$/i.test(s)) return BigInt(s);
      if (/^\d+$/.test(s)) return BigInt(s);
      return NaN;
    }
    if (typeof val === 'number' && Number.isFinite(val) && Number.isInteger(val) && val >= 0) {
      return BigInt(val);
    }
    return NaN;
  }

  function checkGranularity(arg0, byteLenArg, memAddrArg, unitMinArg, unitMaxArg, alignArg, hwArg) {
    let opts;
    if (arg0 && typeof arg0 === 'object') {
      opts = arg0;
    } else {
      opts = {
        file_offset: arg0,
        byte_len: byteLenArg,
        mem_addr: memAddrArg,
        unit_min: unitMinArg,
        unit_max: unitMaxArg,
        alignment: alignArg,
        hardware_guaranteed: hwArg
      };
    }

    const hwRaw = opts.hardware_guaranteed !== undefined ? opts.hardware_guaranteed : opts.hardwareGuaranteed;
    const hardwareGuaranteed = hwRaw === undefined ? true : Boolean(hwRaw);

    const fileOffsetRaw = opts.file_offset !== undefined ? opts.file_offset : opts.fileOffset;
    const byteLenRaw = opts.byte_len !== undefined ? opts.byte_len : opts.byteLen;
    const memAddrRaw = opts.mem_addr !== undefined ? opts.mem_addr : (opts.memAddr !== undefined ? opts.memAddr : 0);
    const unitMinRaw = opts.unit_min !== undefined ? opts.unit_min : (opts.unitMin !== undefined ? opts.unitMin : 4096);
    const unitMaxRaw = opts.unit_max !== undefined ? opts.unit_max : (opts.unitMax !== undefined ? opts.unitMax : 65536);
    const alignRaw = opts.alignment !== undefined ? opts.alignment : unitMinRaw;

    const fileOffset = toNonNegBigInt(fileOffsetRaw === undefined ? 0 : fileOffsetRaw);
    const byteLen = toNonNegBigInt(byteLenRaw === undefined ? 0 : byteLenRaw);
    const memAddr = toNonNegBigInt(memAddrRaw === undefined ? 0 : memAddrRaw);
    const unitMin = toNonNegBigInt(unitMinRaw);
    const unitMax = toNonNegBigInt(unitMaxRaw);
    const alignment = toNonNegBigInt(alignRaw);

    const numbersValid =
      typeof fileOffset === 'bigint' &&
      typeof byteLen === 'bigint' &&
      typeof memAddr === 'bigint' &&
      typeof unitMin === 'bigint' &&
      typeof unitMax === 'bigint' &&
      typeof alignment === 'bigint';

    const validLimits = numbersValid && unitMin > 0n && unitMax >= unitMin;
    const inRangeMin = numbersValid && unitMin > 0n && byteLen >= unitMin;
    const inRangeMax = numbersValid && byteLen <= unitMax;
    const powerOfTwo = numbersValid && byteLen > 0n && (byteLen & (byteLen - 1n)) === 0n;
    const fileAligned = numbersValid && byteLen > 0n && (fileOffset % byteLen) === 0n;
    const validAlignment = numbersValid && alignment > 0n;
    const memAligned = numbersValid && (memAddr === 0n || (alignment > 0n && (memAddr % alignment) === 0n));

    const reasons = [];
    if (!numbersValid) reasons.push('invalid_number');
    if (!hardwareGuaranteed) reasons.push('hardware_unsupported');
    if (numbersValid && unitMin <= 0n) reasons.push('unit_min_zero');
    if (numbersValid && unitMax < unitMin) reasons.push('unit_max_below_min');
    if (numbersValid && byteLen < unitMin) reasons.push('below_unit_min');
    if (numbersValid && byteLen > unitMax) reasons.push('above_unit_max');
    if (numbersValid && !powerOfTwo) reasons.push('not_power_of_two');
    if (numbersValid && byteLen > 0n && !fileAligned) reasons.push('file_offset_unaligned');
    if (numbersValid && !validAlignment) reasons.push('invalid_alignment');
    if (numbersValid && validAlignment && !memAligned) reasons.push('mem_addr_unaligned');

    const unitSize = numbersValid && unitMin > 0n ? unitMin : 4096n;
    const startUnit = numbersValid ? fileOffset / unitSize : 0n;
    const endByte = numbersValid && byteLen > 0n ? fileOffset + byteLen - 1n : (numbersValid ? fileOffset : 0n);
    const endUnit = numbersValid ? endByte / unitSize : 0n;
    const spansUnits = numbersValid && byteLen > 0n ? Number(endUnit - startUnit + 1n) : 0;

    // For power-of-two aligned write size >= unit_min, natural unit boundary is byteLen itself
    const naturalBoundary = numbersValid && powerOfTwo && byteLen >= unitSize ? byteLen : unitSize;
    const natStart = numbersValid ? fileOffset / naturalBoundary : 0n;
    const natEnd = numbersValid && byteLen > 0n ? (fileOffset + byteLen - 1n) / naturalBoundary : natStart;
    const straddlesUnit = !numbersValid || !powerOfTwo || natStart !== natEnd || !fileAligned;

    const ok = reasons.length === 0;
    return {
      ok,
      valid: ok,
      accepted: ok,
      reason: reasons[0] || 'accepted',
      reasons,
      checks: {
        numbersValid,
        hardwareGuaranteed,
        validLimits,
        inRangeMin,
        inRangeMax,
        powerOfTwo,
        fileAligned,
        validAlignment,
        memAligned,
        straddlesUnit
      },
      unitSpan: {
        unitSize: Number(unitSize),
        naturalBoundary: Number(naturalBoundary),
        startUnit: Number(startUnit),
        endUnit: Number(endUnit),
        spansUnits
      }
    };
  }

  function writeLE32(arr, off, val) {
    const v = val >>> 0;
    arr[off] = v & 0xff;
    arr[off + 1] = (v >>> 8) & 0xff;
    arr[off + 2] = (v >>> 16) & 0xff;
    arr[off + 3] = (v >>> 24) & 0xff;
  }

  function readLE32(arr, off) {
    return (
      (arr[off] | (arr[off + 1] << 8) | (arr[off + 2] << 16) | (arr[off + 3] << 24)) >>> 0
    );
  }

  function buildBatchFrame(ops, opts) {
    opts = opts || {};
    const list = Array.isArray(ops) ? ops : [];
    const sealed = opts.seal !== false;
    const chunks = [];
    const layout = [];
    let payloadLen = 0;

    for (let i = 0; i < list.length; i++) {
      const item = list[i] || {};
      const kind = String(item.op || item.type || 'put').toLowerCase();
      const kBytes = encodeUtf8(item.key != null ? item.key : '');
      const recStart = 12 + payloadLen;

      if (kind === 'erase' || kind === 'del' || kind === 'delete') {
        const buf = new Uint8Array(5 + kBytes.length);
        buf[0] = 0;
        writeLE32(buf, 1, kBytes.length);
        buf.set(kBytes, 5);
        chunks.push(buf);
        payloadLen += buf.length;
        layout.push({
          index: i,
          op: 'erase',
          offset: recStart,
          length: buf.length,
          key: String(item.key != null ? item.key : ''),
          val: ''
        });
      } else {
        const valStr = item.val !== undefined ? item.val : (item.value !== undefined ? item.value : '');
        const vBytes = encodeUtf8(valStr);
        const buf = new Uint8Array(9 + kBytes.length + vBytes.length);
        buf[0] = 1;
        writeLE32(buf, 1, kBytes.length);
        writeLE32(buf, 5, vBytes.length);
        buf.set(kBytes, 9);
        buf.set(vBytes, 9 + kBytes.length);
        chunks.push(buf);
        payloadLen += buf.length;
        layout.push({
          index: i,
          op: 'put',
          offset: recStart,
          length: buf.length,
          key: String(item.key != null ? item.key : ''),
          val: String(valStr)
        });
      }
    }

    const totalLen = 12 + payloadLen;
    const frame = new Uint8Array(totalLen);
    let pos = 12;
    for (let i = 0; i < chunks.length; i++) {
      frame.set(chunks[i], pos);
      pos += chunks[i].length;
    }

    const recCount = list.length >>> 0;
    let crc = 0;
    let maskedCrc = 0;
    if (sealed) {
      writeLE32(frame, 4, payloadLen);
      writeLE32(frame, 8, recCount);
      crc = crc32c(frame.subarray(8));
      maskedCrc = maskCrc32c(crc);
      writeLE32(frame, 0, maskedCrc);
    }

    return {
      bytes: frame,
      sealed,
      crc,
      maskedCrc,
      payloadSize: payloadLen >>> 0,
      recordCount: recCount,
      records: layout
    };
  }

  function verifyBatchFrame(input) {
    const raw = input && input.bytes !== undefined ? input.bytes : input;
    const bytes = toUint8Array(raw);
    if (!bytes || bytes.length < 12) {
      return {
        ok: false,
        valid: false,
        reason: 'too_short',
        expectedMaskedCrc: 0,
        expectedCrc: 0,
        actualCrc: 0,
        actualMaskedCrc: 0,
        payloadSize: 0,
        actualPayloadSize: bytes ? bytes.length : 0,
        recordCount: 0
      };
    }

    const expectedMaskedCrc = readLE32(bytes, 0);
    const payloadSize = readLE32(bytes, 4);
    const recordCount = readLE32(bytes, 8);
    const actualPayloadSize = (bytes.length - 12) >>> 0;
    const expectedCrc = unmaskCrc32c(expectedMaskedCrc);

    if (payloadSize !== actualPayloadSize) {
      return {
        ok: false,
        valid: false,
        reason: 'length_mismatch',
        expectedMaskedCrc,
        expectedCrc,
        actualCrc: 0,
        actualMaskedCrc: 0,
        payloadSize,
        actualPayloadSize,
        recordCount
      };
    }

    const actualCrc = crc32c(bytes.subarray(8));
    const actualMaskedCrc = maskCrc32c(actualCrc);
    const ok = expectedCrc === actualCrc;

    return {
      ok,
      valid: ok,
      reason: ok ? 'ok' : 'crc_mismatch',
      expectedMaskedCrc,
      expectedCrc,
      actualCrc,
      actualMaskedCrc,
      payloadSize,
      actualPayloadSize,
      recordCount
    };
  }

  const PURE = {
    crc32c,
    maskCrc32c,
    unmaskCrc32c,
    checkGranularity,
    buildBatchFrame,
    verifyBatchFrame
  };

  if (win) win.FIO_TX_PURE = PURE;
  if (root) root.FIO_TX_PURE = PURE;

  // =========================================================================
  // 5-Language UI Dictionary (zh-CN, zh-TW, en, ja, de)
  // =========================================================================
  const S = {
    'zh-CN': {
      tabs: [
        '1. atomic_record (区域)',
        '2. rollback_guard (指针回滚)',
        '3. 持久性阶梯 (Durability)',
        '4. torn_safe 与粒度检查',
        '5. write_batch 与 CRC32C'
      ],
      // Tab 1
      t1PresetsLbl: '场景预设：',
      t1PExact: '恰好 16B 写入',
      t1POverflow: '17B 溢出 (0 污染)',
      t1PFallibleFail: '两步动态写入抛出异常',
      t1PFallibleOk: '两步动态写入提交',
      t1Text: '写入内容',
      t1RegSize: '区域大小 (B)',
      t1Offset: '偏移 offset',
      t1Mode: '写入路径',
      t1Mode1Pass: '单遍边界检查 (reserve)',
      t1Mode2Step: '两步 context_printable',
      t1FailStep1: '第 1 步抛出异常 (should_fail)',
      t1StagingTitle: '暂存区 stage (SSO 64B)',
      t1StagingBypass: '直写 / 预检查路径',
      t1StagingActive: '正在收集分段输出',
      t1StagingDiscarded: '异常展开：暂存区已丢弃',
      t1StagingCommitted: '已一次性刷入目标区域',
      t1TargetTitle: '目标区域 oregion_view',
      t1Mutated: '目标区域已变更字节',
      t1Steps: {
        initTitle: '准备目标区域与可用容量检查',
        initMeta: '初始内容全为 \'#\' (0x23)；avail = rsize - offset = {avail}B。',
        stage0Title: '第 0 步：向暂存区写入前缀 "DIRTY:"',
        stage0Meta: 'fallible_two_step_record 先输出 6 字节 "DIRTY:" 到 stage；目标区域仍为 0 字节变更！',
        stage1FailTitle: '第 1 步：抛出异常！暂存区立即销毁',
        stage1FailMeta: 'raise_region_invalid() 触发栈展开：stage 被丢弃，目标区域保持 100% 未修改！',
        stage1OkTitle: '第 1 步：向暂存区写入后缀 "COMMIT"',
        stage1OkMeta: 'stage 共暂存 12 字节 "DIRTY:COMMIT"，目标区域仍未触碰。',
        checkFailTitle: '边界检查失败：req_bytes ({req}) > avail ({avail})',
        checkFailMeta: 'atomic_record 在写入目标区域前抛出 region_overflow；0 字节脏前缀！',
        commitTitle: '边界通过 ({req} <= {avail})：原子提交到目标区域',
        commitMeta: '将完整记录写入 reg[{off}..{end})；全部成功或零污染。'
      },
      // Tab 2
      t2Mode: '演示模式',
      t2MGuardRb: 'rollback_guard (未 commit 回滚)',
      t2MGuardOk: 'rollback_guard (调用 .commit())',
      t2MTxOk: 'mnp::tx::atomic_record (成功提交)',
      t2MTxOvf: 'mnp::tx::atomic_record (溢出回滚)',
      t2BufTitle: 'obuffer_view 缓冲区 (24B) 与游标指针',
      t2LegSaved: 'saved 检查点',
      t2LegGhost: '逻辑截断区 (O(1) 游标回退，不清零原内存)',
      t2Steps: {
        initTitle: '写入固定前缀 "HDR|"',
        initMeta: 'curr_ptr 从 0 推进到 4，obv.size() == 4。',
        ckptTitle: '构造保护对象：保存检查点 saved = 4',
        ckptMeta: 'output_checkpoint_define(obv) 记录 curr_ptr == begin_ptr + 4。',
        writeTitle: '写入中间数据 "{txt}"',
        writeMeta: 'curr_ptr 推进到 {cur}，obv.size() == {cur}；尚未确认提交。',
        rbScopeTitle: '离开作用域未调用 .commit()：O(1) 回滚',
        rbScopeMeta: '~rollback_guard() 执行 obv.curr_ptr = saved (4)，瞬间丢弃未提交后缀！',
        rbThrowTitle: '缓冲区溢出抛出 region_overflow：自动回滚至 4',
        rbThrowMeta: '~tx_rollbackable_stream_observer() 将 curr_ptr 恢复为 4，HDR| 完好无损。',
        commitTitle: '确认提交：committed = true',
        commitMeta: 'guard.commit() / output_stream_finish_define 保留 curr_ptr == {cur}，记录完整提交。'
      },
      // Tab 3
      t3Mode: '持久性模式 (durability_mode)',
      t3Platform: '目标 OS / 平台视图',
      t3Plug: '⚡ 拔掉电源 (模拟断电)',
      t3Restore: '🔌 恢复供电',
      t3PowerOn: '正常供电中',
      t3PowerLost: '已断电！易失层数据清零',
      t3MappingLbl: '底层 OS / ISA 原语映射',
      t3SurvData: '文件数据 (Data)',
      t3SurvSize: '文件大小 / 扩展区',
      t3SurvMeta: '完整 Inode 元数据 (mtime 等)',
      t3Survived: '✓ 断电后保留',
      t3Lost: '✕ 断电后丢失',
      t3NA: '— PMEM 直写不经文件系统元数据',
      t3WarnDarwin: '注：Darwin 上普通 fsync() 可能不刷新磁盘易失写缓存，需 F_FULLFSYNC (full_physical)。',
      t3Layers: {
        cpu: { name: 'CPU L1/L2 缓存', sub: '用户态寄存器 / 写回缓存行 (易失)' },
        page: { name: '内核页缓存 (Page Cache)', sub: 'OS VFS 脏页队列 (易失)' },
        dev: { name: '设备易失写缓存 (Drive DRAM)', sub: 'SSD/HDD 控制器写缓存 (无 PLP 时易失)' },
        media: { name: '物理非易失介质 (NAND / PMEM / 盘片)', sub: '断电持久化存储边界' }
      },
      t3LayerState: {
        volatile: '易失未刷盘',
        flushed: '已穿透刷出',
        persisted: '已持久化落盘',
        lost: '断电丢失',
        survived: '断电幸存',
        bypassed: 'PMEM 直达跳过'
      },
      t3Steps: {
        s0: '1. 应用发出写操作：数据首先进入 CPU L1/L2 缓存',
        s1: '2. 内核写入路径：数据进入内核页缓存 / 发送至设备',
        s2: '3. 持久性屏障：根据 durability_mode 刷新相应层级',
        s3: '4. 屏障完成：可点击右侧“拔掉电源”检验抗断电能力'
      },
      // Tab 4
      t4PresetsLbl: '典型测试向量：',
      t4PValid4k: '4 KiB @ 0 (合法)',
      t4PValid8k: '8 KiB @ 8 KiB (合法)',
      t4PStraddle: '8 KiB @ 4 KiB (跨界撕裂)',
      t4PNonPow2: '6 KiB @ 0 (非 2 的幂)',
      t4PSmall: '2 KiB @ 0 (< unit_min)',
      t4PMemBad: 'mem_addr 0x1080 (未对齐)',
      t4FileOff: 'file_offset (B)',
      t4ByteLen: 'byte_len (B)',
      t4MemAddr: 'mem_addr (十/十六进制)',
      t4UnitMin: 'unit_min (B)',
      t4UnitMax: 'unit_max (B)',
      t4Align: 'alignment (B)',
      t4HwSupp: 'hardware_guaranteed (RWF_ATOMIC 可用)',
      t4Accepted: '✓ RWF_ATOMIC 允许：单次不可撕裂硬件原子写',
      t4Rejected: '✕ RWF_ATOMIC 拒绝：',
      t4DiagTitle: '硬件原子单元边界视图 (按自然对齐单元切分)',
      t4DiagClean: '写入完整落在单个对齐原子单元内 (无跨界撕裂风险)',
      t4DiagTear: '警告：跨越原子单元边界或长度非 2 的幂——断电可能发生部分写撕裂！',
      t4Reasons: {
        invalid_number: '存在非法或负数输入',
        hardware_unsupported: '设备不支持硬件原子写 (statx STATX_WRITE_ATOMIC 为 false)',
        unit_min_zero: 'unit_min 必须大于 0',
        unit_max_below_min: 'unit_max 不能小于 unit_min',
        below_unit_min: 'byte_len 小于硬件最小原子单元 unit_min',
        above_unit_max: 'byte_len 超过硬件最大原子单元 unit_max',
        not_power_of_two: 'byte_len 不是 2 的整数次幂',
        file_offset_unaligned: 'file_offset 未按 byte_len 自然对齐 (file_offset % byte_len != 0)',
        invalid_alignment: 'alignment 必须大于 0',
        mem_addr_unaligned: '内存缓冲区地址 mem_addr 未按 alignment 对齐'
      },
      t4Checks: {
        hw: 'hardware_guaranteed == true && unit_min > 0',
        range: 'unit_min <= byte_len <= unit_max',
        pow2: '(byte_len & (byte_len - 1)) == 0',
        foff: '(file_offset % byte_len) == 0',
        maddr: 'mem_addr == 0 || (mem_addr % alignment) == 0'
      },
      // Tab 5
      t5Key: '键 key',
      t5Val: '值 val',
      t5BtnPut: '+ put(key, val)',
      t5BtnErase: '− erase(key)',
      t5BtnSp: 'savepoint()',
      t5BtnRb: 'rollback_to(sp)',
      t5BtnSeal: 'seal()',
      t5BtnCommit: 'pcommit_batch (data_only)',
      t5BtnClear: '清空重置',
      t5FlipOff: '翻转偏移 (Byte)',
      t5BtnFlip: '⚡ 翻转比特 (byte ^= 1)',
      t5BtnPick8: '选 Byte 8 (rec_count)',
      t5BtnPickLast: '选末字节 (payload)',
      t5BtnUnflip: '清除所有位翻转',
      t5Sealed: '已封口 (Sealed)',
      t5Unsealed: '未封口 (Dirty · 头部等待 seal())',
      t5VerifyOk: '✓ verify_batch_frame() == true · CRC32C 与长度校验通过',
      t5VerifyTooShort: '✕ verify_batch_frame() == false · 帧长度不足 12 字节',
      t5VerifyLen: '✕ verify_batch_frame() == false · psize 字段与总长度不匹配！',
      t5VerifyCrc: '✕ verify_batch_frame() == false · CRC32C 校验失败 (检测到比特损坏)！',
      t5KvMasked: '头部 [0..4) Masked CRC32C',
      t5KvCalc: 'Unmasked 期望 / 实算 CRC32C',
      t5KvMeta: 'psize [4..8) · rec_count [8..12)',
      t5GridTitle: 'WAL 帧字节网格 (点击任意字节选中，再点“翻转比特”测试校验)',
      t5Selected: '已选中偏移：Byte {off}',
      t5RecList: '当前批次逻辑记录：',
      t5NoRec: '(空批次 · 仅含 12 字节帧头)',
      t5SpBadge: 'savepoint: off={off}, count={cnt}',
      t5LegCrc: '[0..4) Masked CRC32C',
      t5LegSize: '[4..8) psize',
      t5LegCnt: '[8..12) rec_count (纳入 CRC)',
      t5LegPut: 'Put 记录 (tag=1)',
      t5LegErase: 'Erase 墓碑 (tag=0)',
      t5LegCorrupt: '比特已被篡改 (XOR 1)',
      t5CommitSteps: {
        s0: '批次就绪：共 {cnt} 条记录，载荷 {psz} 字节。',
        s1: 'wb.seal()：写入 psize/rec_count，对 bytes[8..end) 计算 Castagnoli CRC32C 并加掩码写入 [0..4)。',
        s2: 'pcommit_batch(..., RWF_DSYNC)：单次 pwritev2 系统调用将 {tot}B 帧落盘持久化。',
        s3: '落盘回读验证：verify_batch_frame() == {ok}。现在可翻转任意字节验证抗损坏检测！'
      }
    },
    'zh-TW': {
      tabs: [
        '1. atomic_record (區域)',
        '2. rollback_guard (指標回滾)',
        '3. 持久性階梯 (Durability)',
        '4. torn_safe 與粒度檢查',
        '5. write_batch 與 CRC32C'
      ],
      t1PresetsLbl: '情境預設：',
      t1PExact: '剛好 16B 寫入',
      t1POverflow: '17B 溢位 (0 污染)',
      t1PFallibleFail: '兩步動態寫入擲出例外',
      t1PFallibleOk: '兩步動態寫入提交',
      t1Text: '寫入內容',
      t1RegSize: '區域大小 (B)',
      t1Offset: '位移 offset',
      t1Mode: '寫入路徑',
      t1Mode1Pass: '單遍邊界檢查 (reserve)',
      t1Mode2Step: '兩步 context_printable',
      t1FailStep1: '第 1 步擲出例外 (should_fail)',
      t1StagingTitle: '暫存區 stage (SSO 64B)',
      t1StagingBypass: '直寫 / 預檢查路徑',
      t1StagingActive: '正在收集分段輸出',
      t1StagingDiscarded: '例外展開：暫存區已捨棄',
      t1StagingCommitted: '已一次性寫入目標區域',
      t1TargetTitle: '目標區域 oregion_view',
      t1Mutated: '目標區域已變更位元組',
      t1Steps: {
        initTitle: '準備目標區域與可用容量檢查',
        initMeta: '初始內容全為 \'#\' (0x23)；avail = rsize - offset = {avail}B。',
        stage0Title: '第 0 步：向暫存區寫入前綴 "DIRTY:"',
        stage0Meta: 'fallible_two_step_record 先輸出 6 位元組 "DIRTY:" 到 stage；目標區域仍為 0 位元組變更！',
        stage1FailTitle: '第 1 步：擲出例外！暫存區立即銷毀',
        stage1FailMeta: 'raise_region_invalid() 觸發堆疊展開：stage 被捨棄，目標區域維持 100% 未修改！',
        stage1OkTitle: '第 1 步：向暫存區寫入後綴 "COMMIT"',
        stage1OkMeta: 'stage 共暫存 12 位元組 "DIRTY:COMMIT"，目標區域仍未觸及。',
        checkFailTitle: '邊界檢查失敗：req_bytes ({req}) > avail ({avail})',
        checkFailMeta: 'atomic_record 在寫入目標區域前擲出 region_overflow；0 位元組髒前綴！',
        commitTitle: '邊界通過 ({req} <= {avail})：原子提交至目標區域',
        commitMeta: '將完整紀錄寫入 reg[{off}..{end})；全有或全無，絕無部分污染。'
      },
      t2Mode: '示範模式',
      t2MGuardRb: 'rollback_guard (未 commit 回滾)',
      t2MGuardOk: 'rollback_guard (呼叫 .commit())',
      t2MTxOk: 'mnp::tx::atomic_record (成功提交)',
      t2MTxOvf: 'mnp::tx::atomic_record (溢位回滾)',
      t2BufTitle: 'obuffer_view 緩衝區 (24B) 與游標指標',
      t2LegSaved: 'saved 檢查點',
      t2LegGhost: '邏輯截斷區 (O(1) 指標回退，不清零原記憶體)',
      t2Steps: {
        initTitle: '寫入固定前綴 "HDR|"',
        initMeta: 'curr_ptr 從 0 推進到 4，obv.size() == 4。',
        ckptTitle: '建構保護物件：儲存檢查點 saved = 4',
        ckptMeta: 'output_checkpoint_define(obv) 記錄 curr_ptr == begin_ptr + 4。',
        writeTitle: '寫入中間資料 "{txt}"',
        writeMeta: 'curr_ptr 推進到 {cur}，obv.size() == {cur}；尚未確認提交。',
        rbScopeTitle: '離開作用域未呼叫 .commit()：O(1) 回滾',
        rbScopeMeta: '~rollback_guard() 執行 obv.curr_ptr = saved (4)，瞬間捨棄未提交後綴！',
        rbThrowTitle: '緩衝區溢位擲出 region_overflow：自動回滾至 4',
        rbThrowMeta: '~tx_rollbackable_stream_observer() 將 curr_ptr 還原為 4，HDR| 完好無缺。',
        commitTitle: '確認提交：committed = true',
        commitMeta: 'guard.commit() / output_stream_finish_define 保留 curr_ptr == {cur}，完整提交紀錄。'
      },
      t3Mode: '持久性模式 (durability_mode)',
      t3Platform: '目標 OS / 平台視圖',
      t3Plug: '⚡ 拔除電源 (模擬斷電)',
      t3Restore: '🔌 恢復供電',
      t3PowerOn: '正常供電中',
      t3PowerLost: '已斷電！易失層資料歸零',
      t3MappingLbl: '底層 OS / ISA 原語對映',
      t3SurvData: '檔案資料 (Data)',
      t3SurvSize: '檔案大小 / 配置區段',
      t3SurvMeta: '完整 Inode 中繼資料 (mtime 等)',
      t3Survived: '✓ 斷電後保留',
      t3Lost: '✕ 斷電後遺失',
      t3NA: '— PMEM 直寫不經檔案系統中繼資料',
      t3WarnDarwin: '註：Darwin 上一般 fsync() 可能不刷新磁碟易失寫快取，需使用 F_FULLFSYNC (full_physical)。',
      t3Layers: {
        cpu: { name: 'CPU L1/L2 快取', sub: '使用者態暫存器 / 寫回快取線 (易失)' },
        page: { name: '核心頁快取 (Page Cache)', sub: 'OS VFS 髒頁佇列 (易失)' },
        dev: { name: '裝置易失寫快取 (Drive DRAM)', sub: 'SSD/HDD 控制器寫快取 (無 PLP 時易失)' },
        media: { name: '實體非易失媒體 (NAND / PMEM / 磁碟)', sub: '斷電持久化儲存邊界' }
      },
      t3LayerState: {
        volatile: '易失未刷盤',
        flushed: '已穿透刷出',
        persisted: '已持久化落盤',
        lost: '斷電遺失',
        survived: '斷電倖存',
        bypassed: 'PMEM 直達略過'
      },
      t3Steps: {
        s0: '1. 應用發出寫入：資料首先進入 CPU L1/L2 快取',
        s1: '2. 核心寫入路徑：資料進入核心頁快取 / 傳送至裝置',
        s2: '3. 持久性屏障：依 durability_mode 刷新對應層級',
        s3: '4. 屏障完成：可點擊右側「拔除電源」驗證抗斷電表現'
      },
      t4PresetsLbl: '典型測試向量：',
      t4PValid4k: '4 KiB @ 0 (合法)',
      t4PValid8k: '8 KiB @ 8 KiB (合法)',
      t4PStraddle: '8 KiB @ 4 KiB (跨界撕裂)',
      t4PNonPow2: '6 KiB @ 0 (非 2 的冪)',
      t4PSmall: '2 KiB @ 0 (< unit_min)',
      t4PMemBad: 'mem_addr 0x1080 (未對齊)',
      t4FileOff: 'file_offset (B)',
      t4ByteLen: 'byte_len (B)',
      t4MemAddr: 'mem_addr (十/十六進位)',
      t4UnitMin: 'unit_min (B)',
      t4UnitMax: 'unit_max (B)',
      t4Align: 'alignment (B)',
      t4HwSupp: 'hardware_guaranteed (RWF_ATOMIC 可用)',
      t4Accepted: '✓ RWF_ATOMIC 允許：單次不可撕裂硬體原子寫入',
      t4Rejected: '✕ RWF_ATOMIC 拒絕：',
      t4DiagTitle: '硬體原子單元邊界視圖 (依自然對齊單元切分)',
      t4DiagClean: '寫入完整落在單一對齊原子單元內 (無跨界撕裂風險)',
      t4DiagTear: '警告：跨越原子單元邊界或長度非 2 的冪——斷電可能發生部分寫入撕裂！',
      t4Reasons: {
        invalid_number: '存在無效或負數輸入',
        hardware_unsupported: '裝置不支援硬體原子寫入 (statx STATX_WRITE_ATOMIC 為 false)',
        unit_min_zero: 'unit_min 必須大於 0',
        unit_max_below_min: 'unit_max 不可小於 unit_min',
        below_unit_min: 'byte_len 小於硬體最小原子單元 unit_min',
        above_unit_max: 'byte_len 超過硬體最大原子單元 unit_max',
        not_power_of_two: 'byte_len 不是 2 的整數次冪',
        file_offset_unaligned: 'file_offset 未依 byte_len 自然對齊 (file_offset % byte_len != 0)',
        invalid_alignment: 'alignment 必須大於 0',
        mem_addr_unaligned: '記憶體緩衝區位址 mem_addr 未依 alignment 對齊'
      },
      t4Checks: {
        hw: 'hardware_guaranteed == true && unit_min > 0',
        range: 'unit_min <= byte_len <= unit_max',
        pow2: '(byte_len & (byte_len - 1)) == 0',
        foff: '(file_offset % byte_len) == 0',
        maddr: 'mem_addr == 0 || (mem_addr % alignment) == 0'
      },
      t5Key: '鍵 key',
      t5Val: '值 val',
      t5BtnPut: '+ put(key, val)',
      t5BtnErase: '− erase(key)',
      t5BtnSp: 'savepoint()',
      t5BtnRb: 'rollback_to(sp)',
      t5BtnSeal: 'seal()',
      t5BtnCommit: 'pcommit_batch (data_only)',
      t5BtnClear: '清空重設',
      t5FlipOff: '翻轉位移 (Byte)',
      t5BtnFlip: '⚡ 翻轉位元 (byte ^= 1)',
      t5BtnPick8: '選 Byte 8 (rec_count)',
      t5BtnPickLast: '選末位元組 (payload)',
      t5BtnUnflip: '清除所有位元翻轉',
      t5Sealed: '已封裝 (Sealed)',
      t5Unsealed: '未封裝 (Dirty · 標頭等待 seal())',
      t5VerifyOk: '✓ verify_batch_frame() == true · CRC32C 與長度校驗通過',
      t5VerifyTooShort: '✕ verify_batch_frame() == false · 訊框長度不足 12 位元組',
      t5VerifyLen: '✕ verify_batch_frame() == false · psize 欄位與總長度不相符！',
      t5VerifyCrc: '✕ verify_batch_frame() == false · CRC32C 校驗失敗 (偵測到位元損毀)！',
      t5KvMasked: '標頭 [0..4) Masked CRC32C',
      t5KvCalc: 'Unmasked 預期 / 實算 CRC32C',
      t5KvMeta: 'psize [4..8) · rec_count [8..12)',
      t5GridTitle: 'WAL 訊框位元組網格 (點選任意位元組後按「翻轉位元」測試校驗)',
      t5Selected: '已選取位移：Byte {off}',
      t5RecList: '目前批次邏輯紀錄：',
      t5NoRec: '(空批次 · 僅含 12 位元組標頭)',
      t5SpBadge: 'savepoint: off={off}, count={cnt}',
      t5LegCrc: '[0..4) Masked CRC32C',
      t5LegSize: '[4..8) psize',
      t5LegCnt: '[8..12) rec_count (納入 CRC)',
      t5LegPut: 'Put 紀錄 (tag=1)',
      t5LegErase: 'Erase 墓碑 (tag=0)',
      t5LegCorrupt: '位元已被翻轉 (XOR 1)',
      t5CommitSteps: {
        s0: '批次就緒：共 {cnt} 筆紀錄，載荷 {psz} 位元組。',
        s1: 'wb.seal()：寫入 psize/rec_count，對 bytes[8..end) 計算 Castagnoli CRC32C 並遮罩寫入 [0..4)。',
        s2: 'pcommit_batch(..., RWF_DSYNC)：單次 pwritev2 系統呼叫將 {tot}B 訊框持久化寫入檔案。',
        s3: '落盤回讀驗證：verify_batch_frame() == {ok}。現在可翻轉任意位元組驗證損毀偵測！'
      }
    },
    en: {
      tabs: [
        '1. atomic_record (Region)',
        '2. rollback_guard (Buffer)',
        '3. Durability Ladder',
        '4. torn_safe & Granularity',
        '5. write_batch & CRC32C'
      ],
      t1PresetsLbl: 'Presets:',
      t1PExact: 'Exact 16B Fit',
      t1POverflow: '17B Overflow (0 Mutated)',
      t1PFallibleFail: '2-Step Throw',
      t1PFallibleOk: '2-Step Commit',
      t1Text: 'Record text',
      t1RegSize: 'Region size (B)',
      t1Offset: 'Offset',
      t1Mode: 'Write path',
      t1Mode1Pass: '1-pass reserve-checked',
      t1Mode2Step: '2-step context_printable',
      t1FailStep1: 'Step 1 throws (should_fail)',
      t1StagingTitle: 'Staging buffer (64B SSO)',
      t1StagingBypass: 'Direct / pre-checked path',
      t1StagingActive: 'Collecting multi-step output',
      t1StagingDiscarded: 'Unwound: staging discarded',
      t1StagingCommitted: 'Flushed atomically to target',
      t1TargetTitle: 'Target oregion_view',
      t1Mutated: 'Mutated target bytes',
      t1Steps: {
        initTitle: 'Inspect target region & available capacity',
        initMeta: 'Target initialized to \'#\' (0x23); avail = rsize - offset = {avail}B.',
        stage0Title: 'Step 0: context_printable emits "DIRTY:" into stage',
        stage0Meta: 'fallible_two_step_record writes 6B "DIRTY:" into staging; ZERO bytes mutated in target region!',
        stage1FailTitle: 'Step 1: Throws mid-record! Staging discarded',
        stage1FailMeta: 'raise_region_invalid() unwinds stack: staging buffer dropped, target region stays 100% untouched!',
        stage1OkTitle: 'Step 1: context_printable emits "COMMIT" into stage',
        stage1OkMeta: 'Staging holds complete 12B "DIRTY:COMMIT"; target region still untouched.',
        checkFailTitle: 'Bounds check fails: req_bytes ({req}) > avail ({avail})',
        checkFailMeta: 'atomic_record throws region_overflow BEFORE writing to target; ZERO bytes mutated!',
        commitTitle: 'Bounds pass ({req} <= {avail}): atomic commit to region',
        commitMeta: 'Record written cleanly to reg[{off}..{end}); all-or-nothing guarantee preserved.'
      },
      t2Mode: 'Scenario',
      t2MGuardRb: 'rollback_guard (scope exit without .commit())',
      t2MGuardOk: 'rollback_guard (calls .commit())',
      t2MTxOk: 'mnp::tx::atomic_record (commit path)',
      t2MTxOvf: 'mnp::tx::atomic_record (overflow rollback)',
      t2BufTitle: 'obuffer_view (24B) & Cursor Pointers',
      t2LegSaved: 'saved checkpoint',
      t2LegGhost: 'Logically truncated tail (O(1) pointer snap, memory not zeroed)',
      t2Steps: {
        initTitle: 'Write initial header "HDR|"',
        initMeta: 'curr_ptr advances from 0 to 4 (obv.size() == 4).',
        ckptTitle: 'Construct guard: capture saved = 4',
        ckptMeta: 'output_checkpoint_define(obv) saves curr_ptr == begin_ptr + 4.',
        writeTitle: 'Write payload "{txt}"',
        writeMeta: 'curr_ptr advances to {cur} (obv.size() == {cur}); uncommitted.',
        rbScopeTitle: 'Scope exits without .commit(): O(1) rollback!',
        rbScopeMeta: '~rollback_guard() snaps obv.curr_ptr back to saved (4), discarding uncommitted tail!',
        rbThrowTitle: 'Overflow throws region_overflow: curr_ptr snaps to 4',
        rbThrowMeta: '~tx_rollbackable_stream_observer() restores curr_ptr = 4; "HDR|" stays intact.',
        commitTitle: 'Commit confirmed: committed = true',
        commitMeta: 'guard.commit() / output_stream_finish_define keeps curr_ptr == {cur}.'
      },
      t3Mode: 'Durability mode',
      t3Platform: 'OS / Target view',
      t3Plug: '⚡ Pull the Plug (Power Loss)',
      t3Restore: '🔌 Restore Power',
      t3PowerOn: 'Power Online',
      t3PowerLost: 'POWER LOST! Volatile layers wiped',
      t3MappingLbl: 'Exact OS / ISA Primitive Mapping',
      t3SurvData: 'File Data',
      t3SurvSize: 'File Size / Extents',
      t3SurvMeta: 'Full Inode Metadata (mtime, etc.)',
      t3Survived: '✓ Survives Power Loss',
      t3Lost: '✕ Lost on Power Loss',
      t3NA: '— Direct PMEM store (no FS inode metadata)',
      t3WarnDarwin: 'Note: On Darwin/macOS, fsync() may leave data in the drive volatile write cache; F_FULLFSYNC (full_physical) flushes it.',
      t3Layers: {
        cpu: { name: 'CPU L1/L2 Cache', sub: 'Core store buffer & write-back cachelines (Volatile)' },
        page: { name: 'Kernel Page Cache', sub: 'OS VFS dirty page buffers (Volatile)' },
        dev: { name: 'Device Volatile Write Cache', sub: 'SSD/HDD controller DRAM cache (Volatile w/o PLP)' },
        media: { name: 'Physical Media', sub: 'Non-volatile NAND / PMEM / magnetic platters' }
      },
      t3LayerState: {
        volatile: 'Volatile (dirty)',
        flushed: 'Flushed down',
        persisted: 'Durable on media',
        lost: 'WIPED on crash',
        survived: 'SURVIVED crash',
        bypassed: 'Bypassed (PMEM direct)'
      },
      t3Steps: {
        s0: '1. Application store/write enters CPU L1/L2 cache',
        s1: '2. Kernel write path places pages in Kernel Page Cache / device queue',
        s2: '3. Durability barrier drains layers up to mode boundary',
        s3: '4. Barrier complete — click "Pull the Plug" to test crash survival'
      },
      t4PresetsLbl: 'Presets:',
      t4PValid4k: '4 KiB @ 0 (Valid)',
      t4PValid8k: '8 KiB @ 8 KiB (Valid)',
      t4PStraddle: '8 KiB @ 4 KiB (Straddles!)',
      t4PNonPow2: '6 KiB @ 0 (Not 2^k)',
      t4PSmall: '2 KiB @ 0 (< unit_min)',
      t4PMemBad: 'mem_addr 0x1080 (Unaligned)',
      t4FileOff: 'file_offset (B)',
      t4ByteLen: 'byte_len (B)',
      t4MemAddr: 'mem_addr (dec/hex)',
      t4UnitMin: 'unit_min (B)',
      t4UnitMax: 'unit_max (B)',
      t4Align: 'alignment (B)',
      t4HwSupp: 'hardware_guaranteed (RWF_ATOMIC supported)',
      t4Accepted: '✓ RWF_ATOMIC ACCEPTED: Single untorn hardware-atomic write',
      t4Rejected: '✕ RWF_ATOMIC REJECTED: ',
      t4DiagTitle: 'Hardware Atomic Unit Boundary Diagram',
      t4DiagClean: 'Write sits cleanly inside a single aligned power-of-two atomic unit (no tearing).',
      t4DiagTear: 'TORN-WRITE HAZARD: Write straddles a hardware unit boundary or is not a power of two!',
      t4Reasons: {
        invalid_number: 'Invalid or negative numeric value',
        hardware_unsupported: 'Device does not report hardware atomic support (STATX_WRITE_ATOMIC false)',
        unit_min_zero: 'unit_min must be > 0',
        unit_max_below_min: 'unit_max must be >= unit_min',
        below_unit_min: 'byte_len < unit_min',
        above_unit_max: 'byte_len > unit_max',
        not_power_of_two: 'byte_len is not a power of two',
        file_offset_unaligned: 'file_offset is not naturally aligned to byte_len (file_offset % byte_len != 0)',
        invalid_alignment: 'alignment must be > 0',
        mem_addr_unaligned: 'mem_addr is not aligned to alignment (mem_addr % alignment != 0)'
      },
      t4Checks: {
        hw: 'hardware_guaranteed && unit_min > 0',
        range: 'unit_min <= byte_len <= unit_max',
        pow2: '(byte_len & (byte_len - 1)) == 0',
        foff: '(file_offset % byte_len) == 0',
        maddr: 'mem_addr == 0 || (mem_addr % alignment) == 0'
      },
      t5Key: 'Key',
      t5Val: 'Value',
      t5BtnPut: '+ put(key, val)',
      t5BtnErase: '− erase(key)',
      t5BtnSp: 'savepoint()',
      t5BtnRb: 'rollback_to(sp)',
      t5BtnSeal: 'seal()',
      t5BtnCommit: 'pcommit_batch (data_only)',
      t5BtnClear: 'Reset',
      t5FlipOff: 'Flip offset (Byte)',
      t5BtnFlip: '⚡ Flip Bit (byte ^= 1)',
      t5BtnPick8: 'Select Byte 8 (rec_count)',
      t5BtnPickLast: 'Select Last Byte (payload)',
      t5BtnUnflip: 'Clear Bit Flips',
      t5Sealed: 'Sealed',
      t5Unsealed: 'Unsealed (Dirty · header awaiting seal())',
      t5VerifyOk: '✓ verify_batch_frame() == true · CRC32C & frame length verified',
      t5VerifyTooShort: '✕ verify_batch_frame() == false · Frame shorter than 12B header',
      t5VerifyLen: '✕ verify_batch_frame() == false · Header psize mismatch!',
      t5VerifyCrc: '✕ verify_batch_frame() == false · CRC32C mismatch (bit corruption detected)!',
      t5KvMasked: 'Header [0..4) Masked CRC32C',
      t5KvCalc: 'Unmasked Expected / Actual CRC32C',
      t5KvMeta: 'psize [4..8) · rec_count [8..12)',
      t5GridTitle: 'WAL Frame byteGrid (click any byte to target, then click "Flip Bit")',
      t5Selected: 'Targeted byte: #{off}',
      t5RecList: 'Logical records in batch:',
      t5NoRec: '(Empty batch · 12-byte header only)',
      t5SpBadge: 'savepoint: off={off}, count={cnt}',
      t5LegCrc: '[0..4) Masked CRC32C',
      t5LegSize: '[4..8) psize',
      t5LegCnt: '[8..12) rec_count (in CRC!)',
      t5LegPut: 'Put record (tag=1)',
      t5LegErase: 'Erase tombstone (tag=0)',
      t5LegCorrupt: 'Bit flipped (XOR 1)',
      t5CommitSteps: {
        s0: 'Batch ready: {cnt} record(s), {psz}B payload.',
        s1: 'wb.seal(): stores psize & rec_count, computes Castagnoli CRC32C over bytes[8..end), writes masked CRC to [0..4).',
        s2: 'pcommit_batch(wb, pf, off, data_only): single pwritev2(..., RWF_DSYNC) syscall commits {tot}B frame.',
        s3: 'Readback verification: verify_batch_frame() == {ok}. Try flipping byte 8 or payload to test detection!'
      }
    },
    ja: {
      tabs: [
        '1. atomic_record (領域)',
        '2. rollback_guard (カーソル)',
        '3. 永続性ラダー (Durability)',
        '4. torn_safe と粒度検証',
        '5. write_batch と CRC32C'
      ],
      t1PresetsLbl: 'プリセット：',
      t1PExact: '16B ちょうど収まる書込',
      t1POverflow: '17B 超過 (0B 変更)',
      t1PFallibleFail: '2段階動的書込で例外送出',
      t1PFallibleOk: '2段階動的書込のコミット',
      t1Text: '書込文字列',
      t1RegSize: '領域サイズ (B)',
      t1Offset: 'オフセット',
      t1Mode: '書込パス',
      t1Mode1Pass: '1パス境界チェック (reserve)',
      t1Mode2Step: '2段階 context_printable',
      t1FailStep1: 'ステップ1で例外送出 (should_fail)',
      t1StagingTitle: 'ステージングバッファ (64B SSO)',
      t1StagingBypass: '直接書込 / 事前チェックパス',
      t1StagingActive: '複数ステップ出力を収集中',
      t1StagingDiscarded: '例外巻戻し：ステージング破棄',
      t1StagingCommitted: '対象領域へ一括フラッシュ完了',
      t1TargetTitle: '対象領域 oregion_view',
      t1Mutated: '変更された対象バイト数',
      t1Steps: {
        initTitle: '対象領域と空き容量の確認',
        initMeta: '対象は \'#\' (0x23) で初期化済み；avail = rsize - offset = {avail}B。',
        stage0Title: 'ステップ0：ステージングへ "DIRTY:" を書込',
        stage0Meta: 'fallible_two_step_record が 6B "DIRTY:" を stage に出力；対象領域の変更は 0 バイト！',
        stage1FailTitle: 'ステップ1：例外送出！ステージングを破棄',
        stage1FailMeta: 'raise_region_invalid() によるスタック巻戻し：stage は破棄され、対象領域は 100% 無傷！',
        stage1OkTitle: 'ステップ1：ステージングへ "COMMIT" を書込',
        stage1OkMeta: 'stage に 12B "DIRTY:COMMIT" が揃い、対象領域はまだ未変更。',
        checkFailTitle: '境界チェック失敗：req_bytes ({req}) > avail ({avail})',
        checkFailMeta: 'atomic_record は書込前に region_overflow を送出；汚れプレフィックスは 0 バイト！',
        commitTitle: '境界通過 ({req} <= {avail})：領域へアトミック確定',
        commitMeta: '完全なレコードを reg[{off}..{end}) へ書込；All-or-Nothing を保証。'
      },
      t2Mode: 'シナリオ',
      t2MGuardRb: 'rollback_guard (.commit() なしで終了)',
      t2MGuardOk: 'rollback_guard (.commit() 呼出)',
      t2MTxOk: 'mnp::tx::atomic_record (確定パス)',
      t2MTxOvf: 'mnp::tx::atomic_record (溢れロールバック)',
      t2BufTitle: 'obuffer_view (24B) とカーソルポインタ',
      t2LegSaved: 'saved チェックポイント',
      t2LegGhost: '論理的切り詰め領域 (O(1) ポインタ復元、ゼロクリア不要)',
      t2Steps: {
        initTitle: 'ヘッダ "HDR|" を書込',
        initMeta: 'curr_ptr が 0 から 4 へ前進 (obv.size() == 4)。',
        ckptTitle: 'ガード生成：チェックポイント saved = 4 を保存',
        ckptMeta: 'output_checkpoint_define(obv) が curr_ptr == begin_ptr + 4 を記録。',
        writeTitle: 'データ "{txt}" を書込',
        writeMeta: 'curr_ptr が {cur} へ前進 (obv.size() == {cur})；未確定状態。',
        rbScopeTitle: '.commit() なしでスコープ脱出：O(1) ロールバック！',
        rbScopeMeta: '~rollback_guard() が obv.curr_ptr = saved (4) を復元し、未確定末尾を即座に破棄！',
        rbThrowTitle: 'バッファ超過で region_overflow 送出：4 へ自動復元',
        rbThrowMeta: '~tx_rollbackable_stream_observer() が curr_ptr = 4 に戻し、"HDR|" を保護。',
        commitTitle: 'コミット確定：committed = true',
        commitMeta: 'guard.commit() / output_stream_finish_define により curr_ptr == {cur} を確定。'
      },
      t3Mode: '永続性モード (durability_mode)',
      t3Platform: '対象 OS / プラットフォーム',
      t3Plug: '⚡ 電源遮断 (クラッシュ模擬)',
      t3Restore: '🔌 電源復旧',
      t3PowerOn: '通電中',
      t3PowerLost: '電源喪失！揮発層のデータを消失',
      t3MappingLbl: 'OS / ISA プリミティブ対応',
      t3SurvData: 'ファイルデータ',
      t3SurvSize: 'ファイルサイズ / エクステント',
      t3SurvMeta: '全 Inode メタデータ (mtime 等)',
      t3Survived: '✓ 電源断後も保持',
      t3Lost: '✕ 電源断で消失',
      t3NA: '— PMEM 直接ストア (FS メタデータ不使用)',
      t3WarnDarwin: '注：Darwin/macOS では通常の fsync() がドライブ揮発性キャッシュをフラッシュしない場合があり、F_FULLFSYNC (full_physical) が必要です。',
      t3Layers: {
        cpu: { name: 'CPU L1/L2 キャッシュ', sub: 'ストアバッファ・ライトバックキャッシュライン (揮発性)' },
        page: { name: 'カーネルページキャッシュ', sub: 'OS VFS ダーティページ (揮発性)' },
        dev: { name: 'デバイス揮発性ライトキャッシュ', sub: 'SSD/HDD コントローラ DRAM キャッシュ (PLP なしでは揮発)' },
        media: { name: '物理不揮発メディア', sub: 'NAND / PMEM / 磁気プラッタ (永続境界)' }
      },
      t3LayerState: {
        volatile: '揮発・未フラッシュ',
        flushed: 'フラッシュ通過',
        persisted: 'メディアへ永続化済',
        lost: '電源断で消失',
        survived: '電源断を生存',
        bypassed: 'PMEM 直接経路で迂回'
      },
      t3Steps: {
        s0: '1. アプリの書込：まず CPU L1/L2 キャッシュへ格納',
        s1: '2. カーネル書込パス：ページキャッシュ / デバイス待ち行列へ',
        s2: '3. 永続性バリア：durability_mode に応じて各層をフラッシュ',
        s3: '4. バリア完了：「電源遮断」ボタンでクラッシュ耐性を確認できます'
      },
      t4PresetsLbl: 'プリセット：',
      t4PValid4k: '4 KiB @ 0 (有効)',
      t4PValid8k: '8 KiB @ 8 KiB (有効)',
      t4PStraddle: '8 KiB @ 4 KiB (境界跨ぎ)',
      t4PNonPow2: '6 KiB @ 0 (非2冪)',
      t4PSmall: '2 KiB @ 0 (< unit_min)',
      t4PMemBad: 'mem_addr 0x1080 (未整列)',
      t4FileOff: 'file_offset (B)',
      t4ByteLen: 'byte_len (B)',
      t4MemAddr: 'mem_addr (10/16進)',
      t4UnitMin: 'unit_min (B)',
      t4UnitMax: 'unit_max (B)',
      t4Align: 'alignment (B)',
      t4HwSupp: 'hardware_guaranteed (RWF_ATOMIC 対応)',
      t4Accepted: '✓ RWF_ATOMIC 許可：単一の分裂しないハードウェア原子書込',
      t4Rejected: '✕ RWF_ATOMIC 拒否：',
      t4DiagTitle: 'ハードウェア原子ユニット境界図',
      t4DiagClean: '書込は単一の整列済み 2 冪原子ユニット内に収まります (テアリングなし)。',
      t4DiagTear: '警告：原子ユニット境界を跨ぐかサイズが 2 の冪ではありません (書込分裂の危険)！',
      t4Reasons: {
        invalid_number: '無効または負の数値です',
        hardware_unsupported: 'デバイスがハードウェア原子書込に非対応 (STATX_WRITE_ATOMIC = false)',
        unit_min_zero: 'unit_min は 0 より大きい必要があります',
        unit_max_below_min: 'unit_max は unit_min 以上である必要があります',
        below_unit_min: 'byte_len が最小原子単位 unit_min 未満です',
        above_unit_max: 'byte_len が最大原子単位 unit_max を超えています',
        not_power_of_two: 'byte_len が 2 の冪乗ではありません',
        file_offset_unaligned: 'file_offset が byte_len で自然整列されていません (file_offset % byte_len != 0)',
        invalid_alignment: 'alignment は 0 より大きい必要があります',
        mem_addr_unaligned: 'メモリアドレス mem_addr が alignment に整列されていません'
      },
      t4Checks: {
        hw: 'hardware_guaranteed && unit_min > 0',
        range: 'unit_min <= byte_len <= unit_max',
        pow2: '(byte_len & (byte_len - 1)) == 0',
        foff: '(file_offset % byte_len) == 0',
        maddr: 'mem_addr == 0 || (mem_addr % alignment) == 0'
      },
      t5Key: 'キー key',
      t5Val: '値 val',
      t5BtnPut: '+ put(key, val)',
      t5BtnErase: '− erase(key)',
      t5BtnSp: 'savepoint()',
      t5BtnRb: 'rollback_to(sp)',
      t5BtnSeal: 'seal()',
      t5BtnCommit: 'pcommit_batch (data_only)',
      t5BtnClear: 'リセット',
      t5FlipOff: '反転位置 (Byte)',
      t5BtnFlip: '⚡ ビット反転 (byte ^= 1)',
      t5BtnPick8: 'Byte 8 選択 (rec_count)',
      t5BtnPickLast: '末尾バイト選択 (payload)',
      t5BtnUnflip: '反転をすべて解除',
      t5Sealed: '封印済 (Sealed)',
      t5Unsealed: '未封印 (Dirty · seal() 待ち)',
      t5VerifyOk: '✓ verify_batch_frame() == true · CRC32C とフレーム長が一致',
      t5VerifyTooShort: '✕ verify_batch_frame() == false · 12B ヘッダ未満です',
      t5VerifyLen: '✕ verify_batch_frame() == false · ヘッダ psize 不一致！',
      t5VerifyCrc: '✕ verify_batch_frame() == false · CRC32C 不一致 (ビット化けを検出)！',
      t5KvMasked: 'ヘッダ [0..4) Masked CRC32C',
      t5KvCalc: 'Unmasked 期待値 / 実測 CRC32C',
      t5KvMeta: 'psize [4..8) · rec_count [8..12)',
      t5GridTitle: 'WAL フレーム byteGrid (バイトをクリックして選択後「ビット反転」を押下)',
      t5Selected: '選択中の位置：Byte #{off}',
      t5RecList: 'バッチ内の論理レコード：',
      t5NoRec: '(空バッチ · 12B ヘッダのみ)',
      t5SpBadge: 'savepoint: off={off}, count={cnt}',
      t5LegCrc: '[0..4) Masked CRC32C',
      t5LegSize: '[4..8) psize',
      t5LegCnt: '[8..12) rec_count (CRC 対象)',
      t5LegPut: 'Put レコード (tag=1)',
      t5LegErase: 'Erase トゥームストーン (tag=0)',
      t5LegCorrupt: 'ビット反転済 (XOR 1)',
      t5CommitSteps: {
        s0: 'バッチ準備完了：{cnt} 件のレコード、ペイロード {psz}B。',
        s1: 'wb.seal()：psize/rec_count を格納し、bytes[8..end) の Castagnoli CRC32C をマスクして [0..4) へ書込。',
        s2: 'pcommit_batch(wb, pf, off, data_only)：単一の pwritev2(..., RWF_DSYNC) システムコールで {tot}B を永続書込。',
        s3: '読戻し検証：verify_batch_frame() == {ok}。Byte 8 やペイロードを反転して検出を確認できます！'
      }
    },
    de: {
      tabs: [
        '1. atomic_record (Region)',
        '2. rollback_guard (Puffer)',
        '3. Dauerhaftigkeitsleiter',
        '4. torn_safe & Granularität',
        '5. write_batch & CRC32C'
      ],
      t1PresetsLbl: 'Vorlagen:',
      t1PExact: 'Exakt 16 B passend',
      t1POverflow: '17 B Überlauf (0 mutiert)',
      t1PFallibleFail: '2-Schritt-Abbruch',
      t1PFallibleOk: '2-Schritt-Commit',
      t1Text: 'Datensatztext',
      t1RegSize: 'Regionsgröße (B)',
      t1Offset: 'Offset',
      t1Mode: 'Schreibpfad',
      t1Mode1Pass: '1-Pass Reserve-geprüft',
      t1Mode2Step: '2-Schritt context_printable',
      t1FailStep1: 'Schritt 1 wirft Fehler (should_fail)',
      t1StagingTitle: 'Staging-Puffer (64 B SSO)',
      t1StagingBypass: 'Direkt- / Vorprüfpfad',
      t1StagingActive: 'Sammelt mehrstufige Ausgabe',
      t1StagingDiscarded: 'Stack-Abwicklung: Staging verworfen',
      t1StagingCommitted: 'Atomar in Zielregion übertragen',
      t1TargetTitle: 'Zielregion oregion_view',
      t1Mutated: 'Mutierte Ziel-Bytes',
      t1Steps: {
        initTitle: 'Zielregion & verfügbare Kapazität prüfen',
        initMeta: 'Ziel mit \'#\' (0x23) initialisiert; avail = rsize - offset = {avail} B.',
        stage0Title: 'Schritt 0: context_printable schreibt "DIRTY:" in stage',
        stage0Meta: 'fallible_two_step_record schreibt 6 B "DIRTY:" ins Staging; NULL Bytes in Zielregion geändert!',
        stage1FailTitle: 'Schritt 1: Ausnahme mitten im Datensatz! Staging verworfen',
        stage1FailMeta: 'raise_region_invalid() wickelt Stack ab: Staging verworfen, Zielregion bleibt 100 % unberührt!',
        stage1OkTitle: 'Schritt 1: context_printable schreibt "COMMIT" in stage',
        stage1OkMeta: 'Staging enthält 12 B "DIRTY:COMMIT"; Zielregion noch unberührt.',
        checkFailTitle: 'Grenzwertprüfung fehlgeschlagen: req_bytes ({req}) > avail ({avail})',
        checkFailMeta: 'atomic_record wirft region_overflow VOR dem Schreiben; NULL schmutzige Bytes!',
        commitTitle: 'Grenzen ok ({req} <= {avail}): Atomarer Commit in Region',
        commitMeta: 'Datensatz sauber nach reg[{off}..{end}) geschrieben; Alles-oder-Nichts gewahrt.'
      },
      t2Mode: 'Szenario',
      t2MGuardRb: 'rollback_guard (Scope-Ende ohne .commit())',
      t2MGuardOk: 'rollback_guard (mit .commit())',
      t2MTxOk: 'mnp::tx::atomic_record (Commit)',
      t2MTxOvf: 'mnp::tx::atomic_record (Überlauf-Rollback)',
      t2BufTitle: 'obuffer_view (24 B) & Zeigerpositionen',
      t2LegSaved: 'saved-Checkpoint',
      t2LegGhost: 'Logisch abgeschnittener Bereich (O(1) Zeiger-Reset, nicht genullt)',
      t2Steps: {
        initTitle: 'Anfangs-Header "HDR|" schreiben',
        initMeta: 'curr_ptr rückt von 0 auf 4 vor (obv.size() == 4).',
        ckptTitle: 'Guard anlegen: Checkpoint saved = 4 sichern',
        ckptMeta: 'output_checkpoint_define(obv) merkt sich curr_ptr == begin_ptr + 4.',
        writeTitle: 'Nutzdaten "{txt}" schreiben',
        writeMeta: 'curr_ptr rückt auf {cur} vor (obv.size() == {cur}); unbestätigt.',
        rbScopeTitle: 'Scope endet ohne .commit(): O(1)-Rollback!',
        rbScopeMeta: '~rollback_guard() setzt obv.curr_ptr auf saved (4) zurück und verwirft den Rest!',
        rbThrowTitle: 'Überlauf wirft region_overflow: curr_ptr zurück auf 4',
        rbThrowMeta: '~tx_rollbackable_stream_observer() stellt curr_ptr = 4 wieder her; "HDR|" bleibt intakt.',
        commitTitle: 'Commit bestätigt: committed = true',
        commitMeta: 'guard.commit() / output_stream_finish_define behält curr_ptr == {cur}.'
      },
      t3Mode: 'Dauerhaftigkeitsmodus',
      t3Platform: 'OS- / Zielansicht',
      t3Plug: '⚡ Stecker ziehen (Stromausfall)',
      t3Restore: '🔌 Strom wiederherstellen',
      t3PowerOn: 'Stromversorgung aktiv',
      t3PowerLost: 'STROMAUSFALL! Flüchtige Ebenen gelöscht',
      t3MappingLbl: 'Exaktes OS- / ISA-Primitiv',
      t3SurvData: 'Dateidaten',
      t3SurvSize: 'Dateigröße / Extents',
      t3SurvMeta: 'Alle Inode-Metadaten (mtime usw.)',
      t3Survived: '✓ Überlebt Ausfall',
      t3Lost: '✕ Bei Ausfall verloren',
      t3NA: '— Direkter PMEM-Store (ohne FS-Metadaten)',
      t3WarnDarwin: 'Hinweis: Unter Darwin/macOS leert fsync() den flüchtigen Laufwerks-Cache ggf. nicht; dafür dient F_FULLFSYNC (full_physical).',
      t3Layers: {
        cpu: { name: 'CPU L1/L2-Cache', sub: 'Store-Buffer & Write-Back-Cachezeilen (flüchtig)' },
        page: { name: 'Kernel Page Cache', sub: 'OS-VFS Dirty-Pages (flüchtig)' },
        dev: { name: 'Flüchtiger Geräte-Schreibcache', sub: 'SSD/HDD-Controller-DRAM (ohne PLP flüchtig)' },
        media: { name: 'Physisches Medium', sub: 'Nichtflüchtiger NAND / PMEM / Magnetscheiben' }
      },
      t3LayerState: {
        volatile: 'Flüchtig (dirty)',
        flushed: 'Durchgereicht',
        persisted: 'Auf Medium gesichert',
        lost: 'BEI AUSFALL GELÖSCHT',
        survived: 'AUSFALL ÜBERLEBT',
        bypassed: 'PMEM-Direktpfad'
      },
      t3Steps: {
        s0: '1. Anwendungs-Store landet zunächst im CPU L1/L2-Cache',
        s1: '2. Kernel-Schreibpfad legt Seiten im Page Cache / Gerät ab',
        s2: '3. Barriere leert Ebenen bis zur gewählten durability_mode-Grenze',
        s3: '4. Fertig — „Stecker ziehen“ anklicken, um Ausfallsicherheit zu testen'
      },
      t4PresetsLbl: 'Vorlagen:',
      t4PValid4k: '4 KiB @ 0 (Gültig)',
      t4PValid8k: '8 KiB @ 8 KiB (Gültig)',
      t4PStraddle: '8 KiB @ 4 KiB (Grenzübertritt!)',
      t4PNonPow2: '6 KiB @ 0 (Keine 2er-Potenz)',
      t4PSmall: '2 KiB @ 0 (< unit_min)',
      t4PMemBad: 'mem_addr 0x1080 (Unausgerichtet)',
      t4FileOff: 'file_offset (B)',
      t4ByteLen: 'byte_len (B)',
      t4MemAddr: 'mem_addr (dez/hex)',
      t4UnitMin: 'unit_min (B)',
      t4UnitMax: 'unit_max (B)',
      t4Align: 'alignment (B)',
      t4HwSupp: 'hardware_guaranteed (RWF_ATOMIC unterstützt)',
      t4Accepted: '✓ RWF_ATOMIC AKZEPTIERT: Einzelner unteilbarer Hardware-Schreibvorgang',
      t4Rejected: '✕ RWF_ATOMIC ABGELEHNT: ',
      t4DiagTitle: 'Hardware-Atomare-Einheiten-Diagramm',
      t4DiagClean: 'Schreibzugriff liegt vollständig in einer ausgerichteten 2er-Potenz-Einheit (kein Torn-Write).',
      t4DiagTear: 'TORN-WRITE-GEFAHR: Zugriff kreuzt Einheitengrenze oder Länge ist keine Zweierpotenz!',
      t4Reasons: {
        invalid_number: 'Ungültiger oder negativer Zahlenwert',
        hardware_unsupported: 'Gerät meldet keine Hardware-Atomizität (STATX_WRITE_ATOMIC false)',
        unit_min_zero: 'unit_min muss > 0 sein',
        unit_max_below_min: 'unit_max muss >= unit_min sein',
        below_unit_min: 'byte_len < unit_min',
        above_unit_max: 'byte_len > unit_max',
        not_power_of_two: 'byte_len ist keine Zweierpotenz',
        file_offset_unaligned: 'file_offset nicht natürlich auf byte_len ausgerichtet (file_offset % byte_len != 0)',
        invalid_alignment: 'alignment muss > 0 sein',
        mem_addr_unaligned: 'mem_addr nicht auf alignment ausgerichtet (mem_addr % alignment != 0)'
      },
      t4Checks: {
        hw: 'hardware_guaranteed && unit_min > 0',
        range: 'unit_min <= byte_len <= unit_max',
        pow2: '(byte_len & (byte_len - 1)) == 0',
        foff: '(file_offset % byte_len) == 0',
        maddr: 'mem_addr == 0 || (mem_addr % alignment) == 0'
      },
      t5Key: 'Schlüssel',
      t5Val: 'Wert',
      t5BtnPut: '+ put(key, val)',
      t5BtnErase: '− erase(key)',
      t5BtnSp: 'savepoint()',
      t5BtnRb: 'rollback_to(sp)',
      t5BtnSeal: 'seal()',
      t5BtnCommit: 'pcommit_batch (data_only)',
      t5BtnClear: 'Zurücksetzen',
      t5FlipOff: 'Flip-Offset (Byte)',
      t5BtnFlip: '⚡ Bit kippen (byte ^= 1)',
      t5BtnPick8: 'Byte 8 wählen (rec_count)',
      t5BtnPickLast: 'Letztes Byte (Payload)',
      t5BtnUnflip: 'Flips zurücksetzen',
      t5Sealed: 'Versiegelt (Sealed)',
      t5Unsealed: 'Unversiegelt (Dirty · seal() ausstehend)',
      t5VerifyOk: '✓ verify_batch_frame() == true · CRC32C & Rahmenlänge gültig',
      t5VerifyTooShort: '✕ verify_batch_frame() == false · Frame kürzer als 12-B-Header',
      t5VerifyLen: '✕ verify_batch_frame() == false · Header-psize stimmt nicht!',
      t5VerifyCrc: '✕ verify_batch_frame() == false · CRC32C-Fehler (Bitfehler erkannt)!',
      t5KvMasked: 'Header [0..4) Masked CRC32C',
      t5KvCalc: 'Unmasked Erwartet / Berechnet',
      t5KvMeta: 'psize [4..8) · rec_count [8..12)',
      t5GridTitle: 'WAL-Frame byteGrid (Byte anklicken und „Bit kippen“ drücken)',
      t5Selected: 'Gewähltes Byte: #{off}',
      t5RecList: 'Logische Einträge im Batch:',
      t5NoRec: '(Leerer Batch · nur 12-Byte-Header)',
      t5SpBadge: 'savepoint: off={off}, count={cnt}',
      t5LegCrc: '[0..4) Masked CRC32C',
      t5LegSize: '[4..8) psize',
      t5LegCnt: '[8..12) rec_count (in CRC!)',
      t5LegPut: 'Put-Eintrag (tag=1)',
      t5LegErase: 'Erase-Tombstone (tag=0)',
      t5LegCorrupt: 'Bit gekippt (XOR 1)',
      t5CommitSteps: {
        s0: 'Batch bereit: {cnt} Einträge, {psz} B Nutzdaten.',
        s1: 'wb.seal(): schreibt psize/rec_count, berechnet Castagnoli-CRC32C über bytes[8..end), maskiert nach [0..4).',
        s2: 'pcommit_batch(wb, pf, off, data_only): einzelner pwritev2(..., RWF_DSYNC)-Syscall schreibt {tot} B.',
        s3: 'Rückleseprüfung: verify_batch_frame() == {ok}. Kippen Sie Byte 8 oder Payload zum Test!'
      }
    }
  };

  function hex32(v) {
    return '0x' + (v >>> 0).toString(16).toUpperCase().padStart(8, '0');
  }

  function hex8(v) {
    return (v & 0xff).toString(16).toUpperCase().padStart(2, '0');
  }

  function resolveInitialTab(config) {
    const raw = config && config.tab;
    if (typeof raw === 'number' && raw >= 0 && raw < 5) return raw;
    if (typeof raw === 'string') {
      const k = raw.toLowerCase();
      if (k === 'region' || k === 'atomic_record' || k === '1') return 0;
      if (k === 'rollback' || k === 'rollback_guard' || k === 'obuffer_view' || k === '2') return 1;
      if (k === 'durability' || k === 'ladder' || k === '3') return 2;
      if (k === 'granularity' || k === 'torn_safe' || k === '4') return 3;
      if (k === 'wal' || k === 'write_batch' || k === 'batch' || k === 'crc32c' || k === '5') return 4;
    }
    return 0;
  }

  // =========================================================================
  // Widget Registration
  // =========================================================================
  if (typeof FIO.widget !== 'function') {
    FIO.widget = function (name, def) {
      FIO.widgets = FIO.widgets || {};
      FIO.widgets[name] = def;
    };
  }
  FIO.widget('tx-anim', {
    deps: ['assets/js/anim-kit.js'],
    mount(el, config, ctx) {
      const anim = FIO.anim;
      const t = ctx.t(S);
      const reduced = !!ctx.reducedMotion;
      let activeTab = resolveInitialTab(config);
      let destroyed = false;
      let tabCleanups = [];

      function addCleanup(fn) {
        if (typeof fn === 'function') tabCleanups.push(fn);
      }

      function clearTabCleanups() {
        for (let i = tabCleanups.length - 1; i >= 0; i--) {
          try { tabCleanups[i](); } catch (e) {}
        }
        tabCleanups = [];
      }

      function listen(node, evt, fn) {
        node.addEventListener(evt, fn);
        addCleanup(() => node.removeEventListener(evt, fn));
      }

      function safeSetLines(cp, lines, interacted) {
        if (!cp) return;
        const arr = Array.isArray(lines) ? lines : (lines != null ? [lines] : []);
        if (interacted) {
          cp.setLine(arr);
        } else {
          const set = new Set(arr);
          const lns = cp.el.querySelectorAll('.ln');
          for (let i = 0; i < lns.length; i++) {
            lns[i].classList.toggle('hl', set.has(i + 1));
          }
        }
      }

      el.innerHTML =
        '<div class="w-tx-anim-shell">' +
        '<div class="w-tx-anim-tabs" role="tablist"></div>' +
        '<div class="w-tx-anim-mount"></div>' +
        '</div>';

      const tabBar = el.querySelector('.w-tx-anim-tabs');
      const mountBox = el.querySelector('.w-tx-anim-mount');

      t.tabs.forEach((label, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'w-tx-anim-tab';
        btn.setAttribute('role', 'tab');
        btn.setAttribute('aria-selected', String(idx === activeTab));
        btn.innerHTML = '<span class="w-tx-anim-tab-num">' + (idx + 1) + '</span><span>' + ctx.esc(label.replace(/^\d+\.\s*/, '')) + '</span>';
        btn.addEventListener('click', () => {
          if (idx === activeTab) return;
          activeTab = idx;
          Array.from(tabBar.children).forEach((b, j) => b.setAttribute('aria-selected', String(j === activeTab)));
          renderTab(activeTab);
        });
        tabBar.appendChild(btn);
      });

      // ---------------------------------------------------------------------
      // TAB 1: atomic_record on oregion_view
      // ---------------------------------------------------------------------
      function mountTab1(host) {
        let state = {
          text: '0123456789ABCDEF',
          regionSize: 16,
          offset: 0,
          mode: '1pass', // '1pass' | '2step'
          step1Fail: false
        };

        host.innerHTML =
          '<div class="w-tx-anim-ctrlbar">' +
          '  <div class="w-tx-anim-presets">' +
          '    <span class="w-label">' + ctx.esc(t.t1PresetsLbl) + '</span>' +
          '    <button type="button" class="w-btn" data-pre="exact">' + ctx.esc(t.t1PExact) + '</button>' +
          '    <button type="button" class="w-btn" data-pre="overflow">' + ctx.esc(t.t1POverflow) + '</button>' +
          '    <button type="button" class="w-btn" data-pre="fail2">' + ctx.esc(t.t1PFallibleFail) + '</button>' +
          '    <button type="button" class="w-btn" data-pre="ok2">' + ctx.esc(t.t1PFallibleOk) + '</button>' +
          '  </div>' +
          '  <div class="w-tx-anim-field"><label>' + ctx.esc(t.t1Mode) + '</label>' +
          '    <div class="w-seg" role="group">' +
          '      <button type="button" data-m="1pass" aria-pressed="true">' + ctx.esc(t.t1Mode1Pass) + '</button>' +
          '      <button type="button" data-m="2step" aria-pressed="false">' + ctx.esc(t.t1Mode2Step) + '</button>' +
          '    </div>' +
          '  </div>' +
          '  <div class="w-tx-anim-field w-tx-anim-t1-textwrap"><label>' + ctx.esc(t.t1Text) + '</label>' +
          '    <input type="text" class="w-input w-input-wide w-mono t1-txt" value="' + ctx.esc(state.text) + '" maxlength="48">' +
          '  </div>' +
          '  <div class="w-tx-anim-field t1-failwrap" hidden><label>&nbsp;</label>' +
          '    <label class="w-tx-anim-check"><input type="checkbox" class="t1-failchk"> <span>' + ctx.esc(t.t1FailStep1) + '</span></label>' +
          '  </div>' +
          '  <div class="w-tx-anim-field"><label>' + ctx.esc(t.t1RegSize) + '</label>' +
          '    <input type="number" class="w-input w-input-num w-mono t1-rsize" min="8" max="32" value="16">' +
          '  </div>' +
          '  <div class="w-tx-anim-field"><label>' + ctx.esc(t.t1Offset) + '</label>' +
          '    <input type="number" class="w-input w-input-num w-mono t1-off" min="0" max="32" value="0">' +
          '  </div>' +
          '</div>' +
          '<div class="t1-controls"></div>' +
          '<div class="w-tx-anim-body">' +
          '  <div class="w-tx-anim-status t1-status"><span class="w-tx-anim-status-main"></span><span class="w-tx-anim-status-meta"></span></div>' +
          '  <div class="w-tx-anim-split">' +
          '    <div class="w-tx-anim-stage">' +
          '      <div class="w-tx-anim-grids2">' +
          '        <div class="w-tx-anim-card t1-stage-card">' +
          '          <div class="w-tx-anim-card-head"><span>' + ctx.esc(t.t1StagingTitle) + '</span><span class="w-tx-anim-card-sub t1-stage-sub"></span></div>' +
          '          <div class="t1-stage-grid"></div>' +
          '        </div>' +
          '        <div class="w-tx-anim-card t1-target-card">' +
          '          <div class="w-tx-anim-card-head"><span>' + ctx.esc(t.t1TargetTitle) + '</span><span class="w-tx-anim-card-sub t1-target-sub"></span></div>' +
          '          <div class="t1-target-grid"></div>' +
          '        </div>' +
          '      </div>' +
          '    </div>' +
          '    <div class="w-tx-anim-codewrap t1-code"></div>' +
          '  </div>' +
          '</div>';

        const ctrlHost = host.querySelector('.t1-controls');
        const statusEl = host.querySelector('.t1-status');
        const statusMain = statusEl.querySelector('.w-tx-anim-status-main');
        const statusMeta = statusEl.querySelector('.w-tx-anim-status-meta');
        const stageCard = host.querySelector('.t1-stage-card');
        const stageSub = host.querySelector('.t1-stage-sub');
        const targetSub = host.querySelector('.t1-target-sub');
        const stageGridHost = host.querySelector('.t1-stage-grid');
        const targetGridHost = host.querySelector('.t1-target-grid');
        const codeHost = host.querySelector('.t1-code');

        const txtWrap = host.querySelector('.w-tx-anim-t1-textwrap');
        const failWrap = host.querySelector('.t1-failwrap');
        const txtIn = host.querySelector('.t1-txt');
        const failChk = host.querySelector('.t1-failchk');
        const rsizeIn = host.querySelector('.t1-rsize');
        const offIn = host.querySelector('.t1-off');
        const modeBtns = Array.from(host.querySelectorAll('[data-m]'));

        const code1Pass = [
          'char arena[RSIZE]; std::memset(arena, \'#\', RSIZE);',
          '::fast_io::oregion_view reg{arena, RSIZE};',
          '// L1 atomic_record: checks req_bytes <= (rsize - off)',
          'auto end = ::fast_io::fmt::rprint<"{}">(',
          '    ::fast_io::mnp::tx::atomic_record(reg), off, rec);',
          '// Throws region_overflow on excess -> 0 target bytes mutated!'
        ].join('\n');

        const code2Step = [
          'char arena[RSIZE]; std::memset(arena, \'#\', RSIZE);',
          '::fast_io::oregion_view reg{arena, RSIZE};',
          '// Step 0: context_printable writes "DIRTY:" into SSO stage',
          '// Step 1: throws raise_region_invalid() OR emits "COMMIT"',
          'auto end = ::fast_io::io::rprint(',
          '    ::fast_io::mnp::tx::atomic_record(reg), off, fallible_two_step_record{fail});',
          '// On throw or overflow: stage discarded, 0 target bytes mutated!'
        ].join('\n');

        let stageGrid = null;
        let targetGrid = null;
        let cp = null;
        let currentCodeMode = '';
        let userActed = false;

        function buildSteps() {
          const rsize = Math.max(8, Math.min(32, parseInt(state.regionSize, 10) || 16));
          const off = Math.max(0, Math.min(rsize, parseInt(state.offset, 10) || 0));
          const avail = rsize - off;
          const fill = (s, params) => {
            let r = s;
            for (const [k, v] of Object.entries(params || {})) r = r.replaceAll('{' + k + '}', String(v));
            return r;
          };

          if (state.mode === '1pass') {
            const bytes = encodeUtf8(state.text);
            const req = bytes.length;
            const fits = req <= avail;
            const stageLen = Math.max(16, Math.min(48, req));
            const steps = [
              {
                kind: 'info',
                title: t.t1Steps.initTitle,
                meta: fill(t.t1Steps.initMeta, { avail }),
                stageBytes: [],
                stageState: 'idle',
                stageLabel: t.t1StagingBypass,
                targetWrite: null,
                mutated: 0,
                lines: [1, 2]
              }
            ];
            if (!fits) {
              steps.push({
                kind: 'err',
                title: fill(t.t1Steps.checkFailTitle, { req, avail }),
                meta: t.t1Steps.checkFailMeta,
                stageBytes: Array.from(bytes).slice(0, stageLen),
                stageState: 'err',
                stageLabel: t.t1StagingDiscarded,
                targetWrite: null,
                mutated: 0,
                lines: [3, 6]
              });
            } else {
              steps.push({
                kind: 'info',
                title: 'req_bytes (' + req + ') <= avail (' + avail + ')',
                meta: t.t1StagingCommitted,
                stageBytes: Array.from(bytes).slice(0, stageLen),
                stageState: 'active',
                stageLabel: t.t1StagingBypass,
                targetWrite: null,
                mutated: 0,
                lines: [3, 4]
              });
              steps.push({
                kind: 'ok',
                title: fill(t.t1Steps.commitTitle, { req, avail, off, end: off + req }),
                meta: fill(t.t1Steps.commitMeta, { off, end: off + req }),
                stageBytes: Array.from(bytes).slice(0, stageLen),
                stageState: 'ok',
                stageLabel: t.t1StagingCommitted,
                targetWrite: Array.from(bytes),
                mutated: req,
                lines: [4, 5]
              });
            }
            return { rsize, off, avail, stageLen, steps };
          } else {
            const dirty = Array.from(encodeUtf8('DIRTY:'));
            const commit = Array.from(encodeUtf8('COMMIT'));
            const both = dirty.concat(commit);
            const req = both.length; // 12
            const fits = req <= avail;
            const stageLen = 16;
            const steps = [
              {
                kind: 'info',
                title: t.t1Steps.initTitle,
                meta: fill(t.t1Steps.initMeta, { avail }),
                stageBytes: [],
                stageState: 'idle',
                stageLabel: t.t1StagingActive,
                targetWrite: null,
                mutated: 0,
                lines: [1, 2]
              },
              {
                kind: 'warn',
                title: t.t1Steps.stage0Title,
                meta: t.t1Steps.stage0Meta,
                stageBytes: dirty,
                stageState: 'active',
                stageLabel: 'stage[0..6) = "DIRTY:"',
                targetWrite: null,
                mutated: 0,
                lines: [3, 5, 6]
              }
            ];
            if (state.step1Fail) {
              steps.push({
                kind: 'err',
                title: t.t1Steps.stage1FailTitle,
                meta: t.t1Steps.stage1FailMeta,
                stageBytes: dirty,
                stageState: 'err',
                stageLabel: t.t1StagingDiscarded,
                targetWrite: null,
                mutated: 0,
                lines: [4, 7]
              });
            } else {
              steps.push({
                kind: 'info',
                title: t.t1Steps.stage1OkTitle,
                meta: t.t1Steps.stage1OkMeta,
                stageBytes: both,
                stageState: 'active',
                stageLabel: 'stage[0..12) = "DIRTY:COMMIT"',
                targetWrite: null,
                mutated: 0,
                lines: [4, 5, 6]
              });
              if (!fits) {
                steps.push({
                  kind: 'err',
                  title: fill(t.t1Steps.checkFailTitle, { req, avail }),
                  meta: t.t1Steps.checkFailMeta,
                  stageBytes: both,
                  stageState: 'err',
                  stageLabel: t.t1StagingDiscarded,
                  targetWrite: null,
                  mutated: 0,
                  lines: [7]
                });
              } else {
                steps.push({
                  kind: 'ok',
                  title: fill(t.t1Steps.commitTitle, { req, avail, off, end: off + req }),
                  meta: fill(t.t1Steps.commitMeta, { off, end: off + req }),
                  stageBytes: both,
                  stageState: 'ok',
                  stageLabel: t.t1StagingCommitted,
                  targetWrite: both,
                  mutated: req,
                  lines: [5, 6]
                });
              }
            }
            return { rsize, off, avail, stageLen, steps };
          }
        }

        let model = buildSteps();

        function applyStep(step) {
          if (!step) return;
          statusEl.className = 'w-tx-anim-status t1-status is-' + step.kind;
          statusMain.textContent = step.title;
          statusMeta.textContent = step.meta;

          stageCard.classList.toggle('w-tx-anim-stage-discarded', step.stageState === 'err');
          stageSub.textContent = step.stageLabel;
          targetSub.textContent = t.t1Mutated + ': ' + step.mutated + ' / ' + model.rsize;

          const okC = ctx.cssVar('--ok') || '#059669';

          stageGrid.clear(0);
          for (let i = 0; i < step.stageBytes.length && i < stageGrid.cells.length; i++) {
            const c = step.stageState === 'err' ? null : (step.stageState === 'ok' ? okC : warnC);
            stageGrid.setByte(i, step.stageBytes[i], c);
            if (step.stageState === 'err') stageGrid.cells[i].classList.add('err');
          }
          if (step.stageState === 'active' && step.stageBytes.length) {
            stageGrid.highlight([0, Math.min(step.stageBytes.length, stageGrid.cells.length)], 'hl');
          }

          targetGrid.clear('#');
          if (step.targetWrite) {
            for (let i = 0; i < step.targetWrite.length && model.off + i < targetGrid.cells.length; i++) {
              targetGrid.setByte(model.off + i, step.targetWrite[i], okC);
            }
            targetGrid.highlight([model.off, Math.min(model.rsize, model.off + step.targetWrite.length)], 'hl');
          }

          safeSetLines(cp, step.lines, userActed);
        }

        const tl = anim.timeline(model.steps, {
          reducedMotion: reduced,
          intervalMs: 1100,
          onStep: (step) => applyStep(step)
        });
        const ctrls = anim.controls(ctrlHost, tl, ctx);
        addCleanup(() => { tl.destroy(); ctrls.destroy(); });

        listen(ctrlHost, 'click', () => { userActed = true; });

        function rebuild() {
          const wantCode = state.mode === '1pass' ? code1Pass : code2Step;
          if (currentCodeMode !== state.mode) {
            currentCodeMode = state.mode;
            cp = anim.codePanel(codeHost, wantCode, 'cpp', { title: 'atomic_record(oregion_view)', hl: '1,2' });
          }
          txtWrap.hidden = state.mode !== '1pass';
          failWrap.hidden = state.mode !== '2step';
          modeBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.m === state.mode)));

          model = buildSteps();
          stageGrid = anim.byteGrid(stageGridHost, { cells: model.stageLen, cols: 8 });
          targetGrid = anim.byteGrid(targetGridHost, { cells: model.rsize, cols: 8 });
          tl.pause();
          tl.setSteps(model.steps, false);
          applyStep(model.steps[0]);
        }

        host.querySelectorAll('[data-pre]').forEach((btn) => {
          listen(btn, 'click', () => {
            userActed = true;
            const p = btn.dataset.pre;
            if (p === 'exact') {
              state.mode = '1pass';
              state.text = '0123456789ABCDEF';
              state.regionSize = 16;
              state.offset = 0;
            } else if (p === 'overflow') {
              state.mode = '1pass';
              state.text = '0123456789ABCDEF_';
              state.regionSize = 16;
              state.offset = 0;
            } else if (p === 'fail2') {
              state.mode = '2step';
              state.step1Fail = true;
              state.regionSize = 16;
              state.offset = 4;
            } else if (p === 'ok2') {
              state.mode = '2step';
              state.step1Fail = false;
              state.regionSize = 16;
              state.offset = 2;
            }
            txtIn.value = state.text;
            rsizeIn.value = String(state.regionSize);
            offIn.value = String(state.offset);
            failChk.checked = state.step1Fail;
            rebuild();
            tl.seek(model.steps.length - 1);
          });
        });

        modeBtns.forEach((b) => {
          listen(b, 'click', () => {
            userActed = true;
            state.mode = b.dataset.m;
            rebuild();
          });
        });
        listen(txtIn, 'input', () => { userActed = true; state.text = txtIn.value; rebuild(); });
        listen(failChk, 'change', () => { userActed = true; state.step1Fail = failChk.checked; rebuild(); });
        listen(rsizeIn, 'input', () => { userActed = true; state.regionSize = rsizeIn.value; rebuild(); });
        listen(offIn, 'input', () => { userActed = true; state.offset = offIn.value; rebuild(); });

        rebuild();
      }

      // ---------------------------------------------------------------------
      // TAB 2: rollback_guard / atomic_record on obuffer_view
      // ---------------------------------------------------------------------
      function mountTab2(host) {
        const CAP = 24;
        let mode = 'guard_rb'; // 'guard_rb' | 'guard_ok' | 'tx_ok' | 'tx_ovf'
        let cancelTween = () => {};
        addCleanup(() => cancelTween());

        host.innerHTML =
          '<div class="w-tx-anim-ctrlbar">' +
          '  <div class="w-tx-anim-field"><label>' + ctx.esc(t.t2Mode) + '</label>' +
          '    <div class="w-seg" role="group">' +
          '      <button type="button" data-m="guard_rb" aria-pressed="true">' + ctx.esc(t.t2MGuardRb) + '</button>' +
          '      <button type="button" data-m="guard_ok" aria-pressed="false">' + ctx.esc(t.t2MGuardOk) + '</button>' +
          '      <button type="button" data-m="tx_ok" aria-pressed="false">' + ctx.esc(t.t2MTxOk) + '</button>' +
          '      <button type="button" data-m="tx_ovf" aria-pressed="false">' + ctx.esc(t.t2MTxOvf) + '</button>' +
          '    </div>' +
          '  </div>' +
          '</div>' +
          '<div class="t2-controls"></div>' +
          '<div class="w-tx-anim-body">' +
          '  <div class="w-tx-anim-status t2-status"><span class="w-tx-anim-status-main"></span><span class="w-tx-anim-status-meta"></span></div>' +
          '  <div class="w-tx-anim-split">' +
          '    <div class="w-tx-anim-stage">' +
          '      <div class="w-tx-anim-card">' +
          '        <div class="w-tx-anim-card-head"><span>' + ctx.esc(t.t2BufTitle) + '</span>' +
          '          <div class="w-tx-anim-ptr-summary">' +
          '            <span class="w-tx-anim-ptr-chip">begin_ptr=0</span>' +
          '            <span class="w-tx-anim-ptr-chip is-saved t2-chip-saved">saved=—</span>' +
          '            <span class="w-tx-anim-ptr-chip is-curr t2-chip-curr">curr_ptr=0</span>' +
          '            <span class="w-tx-anim-ptr-chip is-end">end_ptr=24</span>' +
          '          </div>' +
          '        </div>' +
          '        <div class="w-tx-anim-rail-wrap">' +
          '          <div class="w-tx-anim-rail-fill t2-rail-fill"></div>' +
          '          <div class="w-tx-anim-rail-marker m-begin">begin=0</div>' +
          '          <div class="w-tx-anim-rail-marker m-saved t2-mk-saved" hidden>saved=4</div>' +
          '          <div class="w-tx-anim-rail-marker m-curr t2-mk-curr">curr=0</div>' +
          '          <div class="w-tx-anim-rail-marker m-end">end=24</div>' +
          '        </div>' +
          '        <div class="t2-grid"></div>' +
          '        <div class="w-tx-anim-legend" style="margin-top:8px;">' +
          '          <span class="w-tx-anim-leg-item"><span class="w-tx-anim-leg-dot" style="background:var(--warn)"></span>' + ctx.esc(t.t2LegSaved) + '</span>' +
          '          <span class="w-tx-anim-leg-item"><span class="w-tx-anim-leg-dot" style="background:var(--fg-subtle);opacity:.5"></span>' + ctx.esc(t.t2LegGhost) + '</span>' +
          '        </div>' +
          '      </div>' +
          '    </div>' +
          '    <div class="w-tx-anim-codewrap t2-code"></div>' +
          '  </div>' +
          '</div>';

        const ctrlHost = host.querySelector('.t2-controls');
        const statusEl = host.querySelector('.t2-status');
        const statusMain = statusEl.querySelector('.w-tx-anim-status-main');
        const statusMeta = statusEl.querySelector('.w-tx-anim-status-meta');
        const chipSaved = host.querySelector('.t2-chip-saved');
        const chipCurr = host.querySelector('.t2-chip-curr');
        const railFill = host.querySelector('.t2-rail-fill');
        const mkSaved = host.querySelector('.t2-mk-saved');
        const mkCurr = host.querySelector('.t2-mk-curr');
        const gridHost = host.querySelector('.t2-grid');
        const codeHost = host.querySelector('.t2-code');
        const modeBtns = Array.from(host.querySelectorAll('[data-m]'));

        const grid = anim.byteGrid(gridHost, { cells: CAP, cols: 12 });

        const codeTemplates = {
          guard_rb: [
            'char buf[24]{}; ::fast_io::obuffer_view obv{buf, buf + 24};',
            '::fast_io::io::print(obv, "HDR|"); // curr_ptr = 4',
            '{',
            '    ::fast_io::tx::rollback_guard guard{obv}; // saved = 4',
            '    ::fast_io::io::print(obv, "UNCOMMITTED"); // curr_ptr = 15',
            '} // scope exits without guard.commit() -> curr_ptr = 4!'
          ].join('\n'),
          guard_ok: [
            'char buf[24]{}; ::fast_io::obuffer_view obv{buf, buf + 24};',
            '::fast_io::io::print(obv, "HDR|"); // curr_ptr = 4',
            '{',
            '    ::fast_io::tx::rollback_guard guard{obv}; // saved = 4',
            '    ::fast_io::io::print(obv, "UNCOMMITTED"); // curr_ptr = 15',
            '    guard.commit(); // committed = true -> keeps curr_ptr = 15',
            '}'
          ].join('\n'),
          tx_ok: [
            'char buf[24]{}; ::fast_io::obuffer_view obv{buf, buf + 24};',
            '::fast_io::io::print(obv, "HDR|"); // curr_ptr = 4',
            'auto tx_obv{::fast_io::mnp::tx::atomic_record(obv)}; // saved = 4',
            '::fast_io::fmt::print<"SEQ={}|">(tx_obv, 42); // curr_ptr = 11',
            '// output_stream_finish_define commits -> obv.size() == 11'
          ].join('\n'),
          tx_ovf: [
            'char buf[24]{}; ::fast_io::obuffer_view obv{buf, buf + 24};',
            '::fast_io::io::print(obv, "HDR|"); // curr_ptr = 4',
            'auto tx_obv{::fast_io::mnp::tx::atomic_record(obv)}; // saved = 4',
            '::fast_io::io::print(tx_obv, "EXCEEDS_REMAINING_20_BYTES");',
            '// write_all_overflow_define throws -> ~observer restores curr_ptr = 4!'
          ].join('\n')
        };

        let cp = null;
        let userActed = false;
        let lastCurr = 0;

        function fillMsg(s, vars) {
          let out = s;
          for (const [k, v] of Object.entries(vars || {})) out = out.replaceAll('{' + k + '}', String(v));
          return out;
        }

        function buildSteps() {
          if (mode === 'guard_rb') {
            return [
              { kind: 'info', curr: 4, saved: null, buf: 'HDR|', ghostFrom: null, rolled: false, title: t.t2Steps.initTitle, meta: t.t2Steps.initMeta, lines: [1, 2] },
              { kind: 'warn', curr: 4, saved: 4, buf: 'HDR|', ghostFrom: null, rolled: false, title: t.t2Steps.ckptTitle, meta: t.t2Steps.ckptMeta, lines: [4] },
              { kind: 'info', curr: 15, saved: 4, buf: 'HDR|UNCOMMITTED', ghostFrom: null, rolled: false, title: fillMsg(t.t2Steps.writeTitle, { txt: 'UNCOMMITTED' }), meta: fillMsg(t.t2Steps.writeMeta, { cur: 15 }), lines: [5] },
              { kind: 'warn', curr: 4, saved: 4, buf: 'HDR|UNCOMMITTED', ghostFrom: 4, rolled: true, title: t.t2Steps.rbScopeTitle, meta: t.t2Steps.rbScopeMeta, lines: [6] }
            ];
          }
          if (mode === 'guard_ok') {
            return [
              { kind: 'info', curr: 4, saved: null, buf: 'HDR|', ghostFrom: null, rolled: false, title: t.t2Steps.initTitle, meta: t.t2Steps.initMeta, lines: [1, 2] },
              { kind: 'warn', curr: 4, saved: 4, buf: 'HDR|', ghostFrom: null, rolled: false, title: t.t2Steps.ckptTitle, meta: t.t2Steps.ckptMeta, lines: [4] },
              { kind: 'info', curr: 15, saved: 4, buf: 'HDR|UNCOMMITTED', ghostFrom: null, rolled: false, title: fillMsg(t.t2Steps.writeTitle, { txt: 'UNCOMMITTED' }), meta: fillMsg(t.t2Steps.writeMeta, { cur: 15 }), lines: [5] },
              { kind: 'ok', curr: 15, saved: 4, buf: 'HDR|UNCOMMITTED', ghostFrom: null, rolled: false, title: t.t2Steps.commitTitle, meta: fillMsg(t.t2Steps.commitMeta, { cur: 15 }), lines: [6] }
            ];
          }
          if (mode === 'tx_ok') {
            return [
              { kind: 'info', curr: 4, saved: null, buf: 'HDR|', ghostFrom: null, rolled: false, title: t.t2Steps.initTitle, meta: t.t2Steps.initMeta, lines: [1, 2] },
              { kind: 'warn', curr: 4, saved: 4, buf: 'HDR|', ghostFrom: null, rolled: false, title: t.t2Steps.ckptTitle, meta: t.t2Steps.ckptMeta, lines: [3] },
              { kind: 'info', curr: 11, saved: 4, buf: 'HDR|SEQ=42|', ghostFrom: null, rolled: false, title: fillMsg(t.t2Steps.writeTitle, { txt: 'SEQ=42|' }), meta: fillMsg(t.t2Steps.writeMeta, { cur: 11 }), lines: [4] },
              { kind: 'ok', curr: 11, saved: 4, buf: 'HDR|SEQ=42|', ghostFrom: null, rolled: false, title: t.t2Steps.commitTitle, meta: fillMsg(t.t2Steps.commitMeta, { cur: 11 }), lines: [5] }
            ];
          }
          return [
            { kind: 'info', curr: 4, saved: null, buf: 'HDR|', ghostFrom: null, rolled: false, title: t.t2Steps.initTitle, meta: t.t2Steps.initMeta, lines: [1, 2] },
            { kind: 'warn', curr: 4, saved: 4, buf: 'HDR|', ghostFrom: null, rolled: false, title: t.t2Steps.ckptTitle, meta: t.t2Steps.ckptMeta, lines: [3] },
            { kind: 'err', curr: 4, saved: 4, buf: 'HDR|', ghostFrom: null, rolled: true, title: t.t2Steps.rbThrowTitle, meta: t.t2Steps.rbThrowMeta, lines: [4, 5] }
          ];
        }

        let steps = buildSteps();

        function positionRail(curVal, savedVal, rolled) {
          const pct = Math.max(0, Math.min(100, (curVal / CAP) * 100));
          railFill.style.width = pct + '%';
          railFill.classList.toggle('is-rolled', !!rolled);
          mkCurr.style.left = Math.max(8, Math.min(92, pct)) + '%';
          mkCurr.textContent = 'curr=' + Math.round(curVal);
          if (savedVal != null) {
            mkSaved.hidden = false;
            mkSaved.style.left = Math.max(10, Math.min(90, (savedVal / CAP) * 100)) + '%';
            mkSaved.textContent = 'saved=' + savedVal;
          } else {
            mkSaved.hidden = true;
          }
        }

        function applyStep(step) {
          if (!step) return;
          statusEl.className = 'w-tx-anim-status t2-status is-' + step.kind;
          statusMain.textContent = step.title;
          statusMeta.textContent = step.meta;

          chipSaved.textContent = 'saved=' + (step.saved != null ? step.saved : '—');
          chipCurr.textContent = 'curr_ptr=' + step.curr;

          const okC = ctx.cssVar('--ok') || '#059669';
          const accC = ctx.cssVar('--accent') || '#4f46e5';

          grid.clear(0);
          for (let i = 0; i < grid.cells.length; i++) {
            grid.cells[i].classList.remove('w-tx-anim-byte-ghost');
          }
          for (let i = 0; i < step.buf.length && i < CAP; i++) {
            const isGhost = step.ghostFrom != null && i >= step.ghostFrom;
            if (isGhost) {
              grid.setByte(i, step.buf[i], null);
              grid.cells[i].classList.add('w-tx-anim-byte-ghost');
            } else {
              const c = i < 4 ? okC : accC;
              grid.setByte(i, step.buf[i], c);
            }
          }
          if (step.curr > 0) {
            grid.highlight([0, step.curr], 'hl');
          } else {
            grid.highlight([-1, -1], 'hl');
          }

          cancelTween();
          const from = lastCurr;
          const to = step.curr;
          lastCurr = to;
          if (reduced || from === to) {
            positionRail(to, step.saved, step.rolled);
          } else {
            cancelTween = anim.tween((p) => {
              positionRail(from + (to - from) * p, step.saved, step.rolled);
            }, 220);
          }

          safeSetLines(cp, step.lines, userActed);
        }

        const tl = anim.timeline(steps, {
          reducedMotion: reduced,
          intervalMs: 1150,
          onStep: (step) => applyStep(step)
        });
        const ctrls = anim.controls(ctrlHost, tl, ctx);
        addCleanup(() => { tl.destroy(); ctrls.destroy(); });
        listen(ctrlHost, 'click', () => { userActed = true; });

        function rebuild() {
          modeBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.m === mode)));
          cp = anim.codePanel(codeHost, codeTemplates[mode], 'cpp', { title: 'obuffer_view cursor rollback', hl: '1,2' });
          steps = buildSteps();
          lastCurr = 0;
          tl.pause();
          tl.setSteps(steps, false);
          applyStep(steps[0]);
        }

        modeBtns.forEach((b) => {
          listen(b, 'click', () => {
            userActed = true;
            mode = b.dataset.m;
            rebuild();
          });
        });

        rebuild();
      }

      // ---------------------------------------------------------------------
      // TAB 3: Durability Ladder + Pull the Plug / Power Loss
      // ---------------------------------------------------------------------
      function mountTab3(host) {
        let dmode = 'data_only'; // none | pmem_persist | data_only | full_metadata | full_physical
        let platform = 'linux'; // linux | darwin | windows
        let powerLost = false;
        let userActed = false;

        const MODES = [
          { id: 'none', chip: 'none' },
          { id: 'pmem_persist', chip: 'persist (pmem_persist)' },
          { id: 'data_only', chip: 'dsync (data_only)' },
          { id: 'full_metadata', chip: 'fsync (full_metadata)' },
          { id: 'full_physical', chip: 'fullfsync (full_physical)' }
        ];

        const MAPPINGS = {
          none: {
            linux: 'pwrite() / write() — buffered only (no RWF_DSYNC/fsync)',
            darwin: 'pwrite() / write() — buffered only',
            windows: 'WriteFile() / NtWriteFile() — buffered only',
            pmem: true
          },
          pmem_persist: {
            linux: 'x86: CLWB/CLFLUSHOPT + SFENCE · ARM64: DC CVAP + DSB ISH',
            darwin: 'ARM64: DC CVAP/CVAC + DSB ISH (PMEM / ADR domain)',
            windows: 'x86: CLWB/CLFLUSH + _mm_sfence() (PMEM / ADR domain)',
            pmem: true
          },
          data_only: {
            linux: 'fdatasync(fd) · pwritev2(..., RWF_DSYNC) · sync_file_range(..., 7)',
            darwin: 'fcntl(fd, F_BARRIERFSYNC) / fdatasync',
            windows: 'NtFlushBuffersFileEx(h, FLUSH_FLAGS_FILE_DATA_SYNC_ONLY)'
          },
          full_metadata: {
            linux: 'fsync(fd) · pwritev2(..., RWF_SYNC) · IORING_OP_FSYNC',
            darwin: 'fsync(fd) (flushes OS pages; drive write cache may remain volatile!)',
            windows: 'NtFlushBuffersFile(h) / FlushFileBuffers(h)'
          },
          full_physical: {
            linux: 'fsync(fd) · pwritev2(..., RWF_SYNC) + storage barrier',
            darwin: 'fcntl(fd, F_FULLFSYNC) (hardware drive volatile write cache flush)',
            windows: 'FlushFileBuffers(h) / NtFlushBuffersFile(h)'
          }
        };

        host.innerHTML =
          '<div class="w-tx-anim-ctrlbar">' +
          '  <div class="w-tx-anim-field"><label>' + ctx.esc(t.t3Mode) + '</label>' +
          '    <div class="w-seg" role="group">' +
          MODES.map((m) => '<button type="button" data-dm="' + m.id + '" aria-pressed="' + (m.id === dmode) + '">' + ctx.esc(m.chip) + '</button>').join('') +
          '    </div>' +
          '  </div>' +
          '  <div class="w-tx-anim-field"><label>' + ctx.esc(t.t3Platform) + '</label>' +
          '    <div class="w-seg" role="group">' +
          '      <button type="button" data-os="linux" aria-pressed="true">Linux</button>' +
          '      <button type="button" data-os="darwin" aria-pressed="false">macOS (Darwin)</button>' +
          '      <button type="button" data-os="windows" aria-pressed="false">Windows</button>' +
          '    </div>' +
          '  </div>' +
          '  <button type="button" class="w-btn w-tx-anim-btn-danger t3-plug">' + ctx.esc(t.t3Plug) + '</button>' +
          '</div>' +
          '<div class="t3-controls"></div>' +
          '<div class="w-tx-anim-body">' +
          '  <div class="w-tx-anim-status t3-status"><span class="w-tx-anim-status-main"></span><span class="w-tx-anim-status-meta"></span></div>' +
          '  <div class="w-tx-anim-split">' +
          '    <div class="w-tx-anim-stage">' +
          '      <div class="w-tx-anim-card">' +
          '        <div class="w-tx-anim-card-head"><span>' + ctx.esc(t.t3MappingLbl) + '</span><span class="badge t3-pwr-badge"></span></div>' +
          '        <div class="w-mono t3-os-map" style="font-size:12px;"></div>' +
          '        <div class="t3-darwin-note" style="font-size:11.5px;color:var(--warn);margin-top:6px;" hidden></div>' +
          '      </div>' +
          '      <div class="w-tx-anim-ladder t3-ladder"></div>' +
          '      <div class="w-tx-anim-survival-grid t3-surv"></div>' +
          '    </div>' +
          '    <div class="w-tx-anim-codewrap t3-code"></div>' +
          '  </div>' +
          '</div>';

        const ctrlHost = host.querySelector('.t3-controls');
        const statusEl = host.querySelector('.t3-status');
        const statusMain = statusEl.querySelector('.w-tx-anim-status-main');
        const statusMeta = statusEl.querySelector('.w-tx-anim-status-meta');
        const osMapEl = host.querySelector('.t3-os-map');
        const darwinNoteEl = host.querySelector('.t3-darwin-note');
        const pwrBadge = host.querySelector('.t3-pwr-badge');
        const ladderEl = host.querySelector('.t3-ladder');
        const survEl = host.querySelector('.t3-surv');
        const codeHost = host.querySelector('.t3-code');
        const plugBtn = host.querySelector('.t3-plug');
        const dmBtns = Array.from(host.querySelectorAll('[data-dm]'));
        const osBtns = Array.from(host.querySelectorAll('[data-os]'));

        const ladderCode = [
          '// fast_io::tx::durability_mode & mnp::tx::* decorators',
          'auto ep = ::fast_io::mnp::tx::durable<Mode>(file);',
          '// none         -> volatile CPU/Page cache write',
          '// pmem_persist -> CLWB + SFENCE (or DC CVAP + DSB ISH)',
          '// data_only    -> fdatasync / pwritev2(RWF_DSYNC) / F_BARRIERFSYNC',
          '// full_metadata-> fsync / pwritev2(RWF_SYNC) / NtFlushBuffersFile',
          '// full_physical-> F_FULLFSYNC (Darwin) / fsync (Linux) / FlushFileBuffers'
        ].join('\n');

        const cp = anim.codePanel(codeHost, ladderCode, 'cpp', { title: 'durability_mode mapping', hl: '5' });

        function modeSemantics() {
          // Which layers get flushed/persisted at step 3 (barrier complete)
          // Layers: ['cpu', 'page', 'dev', 'media']
          if (dmode === 'none') {
            return { reachIdx: 1, durableMedia: false, dataSurv: false, sizeSurv: false, metaSurv: false, bypassed: [], line: 3 };
          }
          if (dmode === 'pmem_persist') {
            return { reachIdx: 3, durableMedia: true, dataSurv: true, sizeSurv: true, metaSurv: null, bypassed: ['page', 'dev'], line: 4 };
          }
          if (dmode === 'data_only') {
            return { reachIdx: 3, durableMedia: true, dataSurv: true, sizeSurv: true, metaSurv: false, bypassed: [], line: 5 };
          }
          if (dmode === 'full_metadata') {
            if (platform === 'darwin') {
              // Darwin plain fsync flushes OS page cache to drive cache, not guaranteed past volatile drive cache!
              return { reachIdx: 2, durableMedia: false, dataSurv: false, sizeSurv: false, metaSurv: false, bypassed: [], line: 6 };
            }
            return { reachIdx: 3, durableMedia: true, dataSurv: true, sizeSurv: true, metaSurv: true, bypassed: [], line: 6 };
          }
          // full_physical
          return { reachIdx: 3, durableMedia: true, dataSurv: true, sizeSurv: true, metaSurv: true, bypassed: [], line: 7 };
        }

        function buildSteps() {
          const sem = modeSemantics();
          if (dmode === 'pmem_persist') {
            return [
              { active: 0, maxReached: 0, flushedTo: -1, text: t.t3Steps.s0, line: sem.line },
              { active: 3, maxReached: 3, flushedTo: 3, text: t.t3Steps.s2, line: sem.line },
              { active: 3, maxReached: 3, flushedTo: 3, text: t.t3Steps.s3, line: sem.line }
            ];
          }
          const steps = [
            { active: 0, maxReached: 0, flushedTo: -1, text: t.t3Steps.s0, line: sem.line },
            { active: 1, maxReached: 1, flushedTo: -1, text: t.t3Steps.s1, line: sem.line }
          ];
          if (sem.reachIdx >= 2) {
            steps.push({ active: 2, maxReached: 2, flushedTo: sem.reachIdx >= 3 ? 2 : -1, text: t.t3Steps.s2, line: sem.line });
          }
          steps.push({
            active: sem.reachIdx,
            maxReached: sem.reachIdx,
            flushedTo: sem.durableMedia ? 3 : -1,
            text: t.t3Steps.s3,
            line: sem.line
          });
          return steps;
        }

        let steps = buildSteps();

        function renderState(step) {
          if (!step) return;
          const sem = modeSemantics();
          osMapEl.textContent = MAPPINGS[dmode][platform];
          darwinNoteEl.hidden = !(platform === 'darwin' && dmode === 'full_metadata');
          darwinNoteEl.textContent = t.t3WarnDarwin;

          plugBtn.textContent = powerLost ? t.t3Restore : t.t3Plug;
          pwrBadge.className = 'badge ' + (powerLost ? 'err' : 'ok');
          pwrBadge.textContent = powerLost ? t.t3PowerLost : t.t3PowerOn;

          statusEl.className = 'w-tx-anim-status t3-status ' + (powerLost ? (sem.durableMedia ? 'is-ok' : 'is-err') : 'is-info');
          statusMain.textContent = powerLost
            ? (sem.durableMedia ? t.t3Survived : t.t3Lost)
            : step.text;
          statusMeta.textContent = 'durability_mode::' + dmode;

          const ids = ['cpu', 'page', 'dev', 'media'];
          let html = '';
          ids.forEach((lid, i) => {
            const info = t.t3Layers[lid];
            const isBypassed = sem.bypassed.includes(lid);
            const isMedia = lid === 'media';
            let cls = 'w-tx-anim-layer';
            let badgeCls = 'badge';
            let badgeTxt = t.t3LayerState.volatile;

            if (isBypassed) {
              cls += ' is-bypassed';
              badgeTxt = t.t3LayerState.bypassed;
            } else if (powerLost) {
              if (isMedia && sem.durableMedia && step.flushedTo >= 3) {
                cls += ' is-persisted';
                badgeCls += ' ok';
                badgeTxt = t.t3LayerState.survived;
              } else {
                cls += ' is-lost';
                badgeCls += ' err';
                badgeTxt = t.t3LayerState.lost;
              }
            } else {
              if (i === step.active) cls += ' is-active';
              if (isMedia && sem.durableMedia && step.flushedTo >= 3) {
                cls += ' is-persisted';
                badgeCls += ' ok';
                badgeTxt = t.t3LayerState.persisted;
              } else if (i <= step.flushedTo) {
                cls += ' is-reached';
                badgeCls += ' info';
                badgeTxt = t.t3LayerState.flushed;
              } else if (i <= step.maxReached) {
                cls += ' is-reached';
                badgeCls += ' warn';
                badgeTxt = t.t3LayerState.volatile;
              }
            }

            html += '<div class="' + cls + '">' +
              '<div><div class="w-tx-anim-layer-title">' + ctx.esc(info.name) + '</div>' +
              '<div class="w-tx-anim-layer-sub">' + ctx.esc(info.sub) + '</div></div>' +
              '<span class="' + badgeCls + '">' + ctx.esc(badgeTxt) + '</span>' +
              '</div>';
            if (i < ids.length - 1) {
              html += '<div class="w-tx-anim-layer-arrow">' + (isBypassed ? '┆' : '↓') + '</div>';
            }
          });
          ladderEl.innerHTML = html;

          const survBadge = (val) => {
            if (val === null) return '<span class="badge">' + ctx.esc(t.t3NA) + '</span>';
            const ok = val && step.flushedTo >= 3;
            return '<span class="badge ' + (ok ? 'ok' : 'err') + '">' + ctx.esc(ok ? t.t3Survived : t.t3Lost) + '</span>';
          };

          survEl.innerHTML =
            '<div class="w-tx-anim-surv-item"><b>' + ctx.esc(t.t3SurvData) + '</b>' + survBadge(sem.dataSurv) + '</div>' +
            '<div class="w-tx-anim-surv-item"><b>' + ctx.esc(t.t3SurvSize) + '</b>' + survBadge(sem.sizeSurv) + '</div>' +
            '<div class="w-tx-anim-surv-item"><b>' + ctx.esc(t.t3SurvMeta) + '</b>' + survBadge(sem.metaSurv) + '</div>';

          safeSetLines(cp, step.line, userActed);
        }

        const tl = anim.timeline(steps, {
          reducedMotion: reduced,
          intervalMs: 850,
          onStep: (step) => renderState(step)
        });
        const ctrls = anim.controls(ctrlHost, tl, ctx);
        addCleanup(() => { tl.destroy(); ctrls.destroy(); });
        listen(ctrlHost, 'click', () => { userActed = true; });

        function refresh(jumpEnd) {
          dmBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.dm === dmode)));
          osBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.os === platform)));
          steps = buildSteps();
          tl.pause();
          tl.setSteps(steps, false);
          if (jumpEnd) tl.seek(steps.length - 1);
          else renderState(steps[0]);
        }

        dmBtns.forEach((b) => {
          listen(b, 'click', () => {
            userActed = true;
            dmode = b.dataset.dm;
            powerLost = false;
            refresh(true);
          });
        });
        osBtns.forEach((b) => {
          listen(b, 'click', () => {
            userActed = true;
            platform = b.dataset.os;
            refresh(true);
          });
        });
        listen(plugBtn, 'click', () => {
          userActed = true;
          powerLost = !powerLost;
          if (powerLost && tl.index < steps.length - 1) tl.seek(steps.length - 1);
          renderState(steps[tl.index]);
        });

        refresh(true);
      }

      // ---------------------------------------------------------------------
      // TAB 4: torn_safe & atomic_write_granularity
      // ---------------------------------------------------------------------
      function mountTab4(host) {
        let params = {
          file_offset: 0,
          byte_len: 4096,
          mem_addr: '0x1000',
          unit_min: 4096,
          unit_max: 65536,
          alignment: 4096,
          hardware_guaranteed: true
        };
        let userActed = false;

        host.innerHTML =
          '<div class="w-tx-anim-ctrlbar">' +
          '  <div class="w-tx-anim-presets">' +
          '    <span class="w-label">' + ctx.esc(t.t4PresetsLbl) + '</span>' +
          '    <button type="button" class="w-btn" data-p="v4k">' + ctx.esc(t.t4PValid4k) + '</button>' +
          '    <button type="button" class="w-btn" data-p="v8k">' + ctx.esc(t.t4PValid8k) + '</button>' +
          '    <button type="button" class="w-btn" data-p="straddle">' + ctx.esc(t.t4PStraddle) + '</button>' +
          '    <button type="button" class="w-btn" data-p="nonpow2">' + ctx.esc(t.t4PNonPow2) + '</button>' +
          '    <button type="button" class="w-btn" data-p="small">' + ctx.esc(t.t4PSmall) + '</button>' +
          '    <button type="button" class="w-btn" data-p="membad">' + ctx.esc(t.t4PMemBad) + '</button>' +
          '  </div>' +
          '  <div class="w-tx-anim-field"><label>' + ctx.esc(t.t4FileOff) + '</label><input type="number" class="w-input w-input-num w-mono t4-foff" min="0" step="512" value="0"></div>' +
          '  <div class="w-tx-anim-field"><label>' + ctx.esc(t.t4ByteLen) + '</label><input type="number" class="w-input w-input-num w-mono t4-blen" min="0" step="512" value="4096"></div>' +
          '  <div class="w-tx-anim-field"><label>' + ctx.esc(t.t4MemAddr) + '</label><input type="text" class="w-input w-input-num w-mono t4-maddr" value="0x1000"></div>' +
          '  <div class="w-tx-anim-field"><label>' + ctx.esc(t.t4UnitMin) + '</label><input type="number" class="w-input w-input-num w-mono t4-umin" min="0" step="512" value="4096"></div>' +
          '  <div class="w-tx-anim-field"><label>' + ctx.esc(t.t4UnitMax) + '</label><input type="number" class="w-input w-input-num w-mono t4-umax" min="0" step="4096" value="65536"></div>' +
          '  <div class="w-tx-anim-field"><label>' + ctx.esc(t.t4Align) + '</label><input type="number" class="w-input w-input-num w-mono t4-align" min="0" step="512" value="4096"></div>' +
          '  <div class="w-tx-anim-field"><label>&nbsp;</label><label class="w-tx-anim-check"><input type="checkbox" class="t4-hw" checked><span>' + ctx.esc(t.t4HwSupp) + '</span></label></div>' +
          '</div>' +
          '<div class="w-tx-anim-body">' +
          '  <div class="w-tx-anim-status t4-status"><span class="w-tx-anim-status-main"></span><span class="w-tx-anim-status-meta"></span></div>' +
          '  <div class="w-tx-anim-split">' +
          '    <div class="w-tx-anim-stage">' +
          '      <div class="w-tx-anim-checks t4-checks"></div>' +
          '      <div class="w-tx-anim-card">' +
          '        <div class="w-tx-anim-card-head"><span>' + ctx.esc(t.t4DiagTitle) + '</span><span class="w-tx-anim-card-sub t4-diag-sub"></span></div>' +
          '        <div class="w-tx-anim-svgwrap t4-svg"></div>' +
          '      </div>' +
          '    </div>' +
          '    <div class="w-tx-anim-codewrap t4-code"></div>' +
          '  </div>' +
          '</div>';

        const foffIn = host.querySelector('.t4-foff');
        const blenIn = host.querySelector('.t4-blen');
        const maddrIn = host.querySelector('.t4-maddr');
        const uminIn = host.querySelector('.t4-umin');
        const umaxIn = host.querySelector('.t4-umax');
        const alignIn = host.querySelector('.t4-align');
        const hwChk = host.querySelector('.t4-hw');

        const statusEl = host.querySelector('.t4-status');
        const statusMain = statusEl.querySelector('.w-tx-anim-status-main');
        const statusMeta = statusEl.querySelector('.w-tx-anim-status-meta');
        const checksEl = host.querySelector('.t4-checks');
        const diagSub = host.querySelector('.t4-diag-sub');
        const svgHost = host.querySelector('.t4-svg');
        const codeHost = host.querySelector('.t4-code');

        const granCode = [
          'bool supports_range(uint64_t file_offset, size_t byte_len, uintptr_t mem_addr) const {',
          '    if (!hardware_guaranteed || unit_min == 0 || byte_len < unit_min || byte_len > unit_max)',
          '        return false;',
          '    if ((byte_len & (byte_len - 1)) != 0) return false;',
          '    if ((file_offset % byte_len) != 0) return false;',
          '    if (alignment > 1 && mem_addr != 0 && (mem_addr % alignment) != 0) return false;',
          '    return true; // pwritev2(fd, &iov, 1, file_offset, 0, RWF_ATOMIC)',
          '}'
        ].join('\n');

        const cp = anim.codePanel(codeHost, granCode, 'cpp', { title: 'atomic_write_granularity::supports_range', hl: '7' });

        function renderDiagram(res) {
          const fo = Number(params.file_offset) || 0;
          const bl = Math.max(0, Number(params.byte_len) || 0);
          const umin = Math.max(512, Number(params.unit_min) || 4096);
          // Show 4 units starting from aligned window near file_offset
          const unit = bl > umin && (bl & (bl - 1)) === 0 && bl <= umin * 4 ? bl : umin;
          const baseUnit = Math.max(0, Math.floor(fo / unit) - 1) * unit;
          const spanUnits = Math.max(4, Math.min(8, Math.ceil(((fo + bl) - baseUnit) / unit) + 1));
          const totalWindow = spanUnits * unit;

          const W = 560;
          const H = 128;
          const padL = 20;
          const padR = 20;
          const trackW = W - padL - padR;

          const okC = ctx.cssVar('--ok') || '#059669';
          const errC = ctx.cssVar('--err') || '#dc2626';
          const fgC = ctx.cssVar('--fg') || '#0f172a';
          const mutedC = ctx.cssVar('--fg-muted') || '#475569';
          const bdrC = ctx.cssVar('--border-strong') || '#cfd5e1';
          const elevC = ctx.cssVar('--bg-elev') || '#ffffff';

          const svgEl = anim.svg('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': t.t4DiagTitle });

          // Hardware unit cells
          for (let i = 0; i < spanUnits; i++) {
            const uOff = baseUnit + i * unit;
            const x = padL + (i / spanUnits) * trackW;
            const w = trackW / spanUnits;
            svgEl.appendChild(anim.svg('rect', {
              x: x.toFixed(1), y: 24, width: (w - 2).toFixed(1), height: 42, rx: 5,
              fill: elevC, stroke: bdrC, 'stroke-width': 1.5
            }));
            svgEl.appendChild(anim.svg('text', {
              x: (x + 5).toFixed(1), y: 16, fill: mutedC,
              'font-size': 10, 'font-family': 'var(--font-mono)'
            }, '0x' + uOff.toString(16).toUpperCase()));
            svgEl.appendChild(anim.svg('text', {
              x: (x + w / 2).toFixed(1), y: 49, 'text-anchor': 'middle', fill: mutedC,
              'font-size': 10.5, 'font-family': 'var(--font-mono)'
            }, (unit >= 1024 ? (unit / 1024) + 'K' : unit + 'B')));
          }

          // Proposed write overlay
          const relStart = Math.max(0, (fo - baseUnit) / totalWindow);
          const relEnd = Math.min(1, (fo + bl - baseUnit) / totalWindow);
          const wx = padL + relStart * trackW;
          const ww = Math.max(6, (relEnd - relStart) * trackW);
          const barColor = res.ok ? okC : errC;

          svgEl.appendChild(anim.svg('rect', {
            x: wx.toFixed(1), y: 74, width: ww.toFixed(1), height: 26, rx: 5,
            fill: barColor, 'fill-opacity': 0.22, stroke: barColor, 'stroke-width': 2
          }));
          svgEl.appendChild(anim.svg('text', {
            x: (wx + ww / 2).toFixed(1), y: 91, 'text-anchor': 'middle', fill: fgC,
            'font-size': 11, 'font-weight': 700, 'font-family': 'var(--font-mono)'
          }, '[' + fo + ' .. ' + (fo + bl) + ')'));

          // Highlight crossed unit boundary line if straddling
          if (res.checks.straddlesUnit && bl > 0) {
            const firstCross = (Math.floor(fo / unit) + 1) * unit;
            if (firstCross > fo && firstCross < fo + bl) {
              const cx = padL + ((firstCross - baseUnit) / totalWindow) * trackW;
              svgEl.appendChild(anim.svg('line', {
                x1: cx.toFixed(1), y1: 20, x2: cx.toFixed(1), y2: 108,
                stroke: errC, 'stroke-width': 2.5, 'stroke-dasharray': '4 3'
              }));
              svgEl.appendChild(anim.svg('text', {
                x: cx.toFixed(1), y: 121, 'text-anchor': 'middle', fill: errC,
                'font-size': 10.5, 'font-weight': 700, 'font-family': 'var(--font-mono)'
              }, '⚡ TEAR BOUNDARY @ 0x' + firstCross.toString(16).toUpperCase()));
            }
          }

          svgHost.innerHTML = '';
          svgHost.appendChild(svgEl);
        }

        function evaluate() {
          const cleanNum = (v) => (String(v).trim() === '' ? NaN : v);
          const mRaw = String(params.mem_addr).trim();
          const res = checkGranularity({
            file_offset: cleanNum(params.file_offset),
            byte_len: cleanNum(params.byte_len),
            mem_addr: mRaw === '' ? 0 : mRaw,
            unit_min: cleanNum(params.unit_min),
            unit_max: cleanNum(params.unit_max),
            alignment: cleanNum(params.alignment),
            hardware_guaranteed: params.hardware_guaranteed
          });

          statusEl.className = 'w-tx-anim-status t4-status ' + (res.ok ? 'is-ok' : 'is-err');
          if (res.ok) {
            statusMain.textContent = t.t4Accepted;
            statusMeta.textContent = 'pwritev2(..., RWF_ATOMIC)';
          } else {
            const reasonTexts = res.reasons.map((r) => t.t4Reasons[r] || r);
            statusMain.textContent = t.t4Rejected + reasonTexts[0];
            statusMeta.textContent = res.reasons.length > 1 ? '+' + (res.reasons.length - 1) : res.reason;
          }

          const items = [
            { expr: t.t4Checks.hw, ok: res.checks.hardwareGuaranteed && Number(params.unit_min) > 0 },
            { expr: t.t4Checks.range, ok: res.checks.inRangeMin && res.checks.inRangeMax && res.checks.validLimits },
            { expr: t.t4Checks.pow2, ok: res.checks.powerOfTwo },
            { expr: t.t4Checks.foff, ok: res.checks.fileAligned },
            { expr: t.t4Checks.maddr, ok: res.checks.validAlignment && res.checks.memAligned }
          ];
          checksEl.innerHTML = items.map((it) =>
            '<div class="w-tx-anim-chk ' + (it.ok ? 'pass' : 'fail') + '">' +
            '<span class="w-tx-anim-chk-expr">' + ctx.esc(it.expr) + '</span>' +
            '<span class="badge ' + (it.ok ? 'ok' : 'err') + '">' + (it.ok ? '✓' : '✕') + '</span>' +
            '</div>'
          ).join('');

          diagSub.textContent = res.ok ? t.t4DiagClean : t.t4DiagTear;
          renderDiagram(res);

          let hl = 7;
          if (!items[0].ok || !items[1].ok) hl = [2, 3];
          else if (!items[2].ok) hl = 4;
          else if (!items[3].ok) hl = 5;
          else if (!items[4].ok) hl = 6;
          safeSetLines(cp, hl, userActed);
        }

        function syncInputs() {
          foffIn.value = String(params.file_offset);
          blenIn.value = String(params.byte_len);
          maddrIn.value = String(params.mem_addr);
          uminIn.value = String(params.unit_min);
          umaxIn.value = String(params.unit_max);
          alignIn.value = String(params.alignment);
          hwChk.checked = params.hardware_guaranteed;
        }

        host.querySelectorAll('[data-p]').forEach((btn) => {
          listen(btn, 'click', () => {
            userActed = true;
            const p = btn.dataset.p;
            params.unit_min = 4096;
            params.unit_max = 65536;
            params.alignment = 4096;
            params.hardware_guaranteed = true;
            if (p === 'v4k') { params.file_offset = 0; params.byte_len = 4096; params.mem_addr = '0x1000'; }
            else if (p === 'v8k') { params.file_offset = 8192; params.byte_len = 8192; params.mem_addr = '0x2000'; }
            else if (p === 'straddle') { params.file_offset = 4096; params.byte_len = 8192; params.mem_addr = '0x1000'; }
            else if (p === 'nonpow2') { params.file_offset = 0; params.byte_len = 6144; params.mem_addr = '0x1000'; }
            else if (p === 'small') { params.file_offset = 0; params.byte_len = 2048; params.mem_addr = '0x1000'; }
            else if (p === 'membad') { params.file_offset = 0; params.byte_len = 4096; params.mem_addr = '0x1080'; }
            syncInputs();
            evaluate();
          });
        });

        [
          [foffIn, 'file_offset'],
          [blenIn, 'byte_len'],
          [maddrIn, 'mem_addr'],
          [uminIn, 'unit_min'],
          [umaxIn, 'unit_max'],
          [alignIn, 'alignment']
        ].forEach(([inp, key]) => {
          listen(inp, 'input', () => {
            userActed = true;
            params[key] = inp.value;
            evaluate();
          });
        });
        listen(hwChk, 'change', () => {
          userActed = true;
          params.hardware_guaranteed = hwChk.checked;
          evaluate();
        });

        evaluate();
      }

      // ---------------------------------------------------------------------
      // TAB 5: write_batch WAL frame + CRC32C + Flip Bit
      // ---------------------------------------------------------------------
      function mountTab5(host) {
        let ops = [
          { op: 'put', key: 'k1', val: 'v1' },
          { op: 'erase', key: 'k0' }
        ];
        let savepoints = [{ count: 1, byteOffset: 12 + 13 }];
        let sealed = true;
        let frameInfo = buildBatchFrame(ops, { seal: true });
        let workBytes = new Uint8Array(frameInfo.bytes);
        let flippedOffsets = new Set();
        let selectedOff = 8; // default to rec_count byte 8 for easy demonstration
        let commitMode = false;
        let userActed = false;

        host.innerHTML =
          '<div class="w-tx-anim-ctrlbar">' +
          '  <div class="w-tx-anim-field"><label>' + ctx.esc(t.t5Key) + '</label><input type="text" class="w-input w-input-num w-mono t5-key" value="k2" maxlength="16"></div>' +
          '  <div class="w-tx-anim-field"><label>' + ctx.esc(t.t5Val) + '</label><input type="text" class="w-input w-input-num w-mono t5-val" value="v2" maxlength="24"></div>' +
          '  <button type="button" class="w-btn t5-put">' + ctx.esc(t.t5BtnPut) + '</button>' +
          '  <button type="button" class="w-btn t5-erase">' + ctx.esc(t.t5BtnErase) + '</button>' +
          '  <button type="button" class="w-btn t5-sp">' + ctx.esc(t.t5BtnSp) + '</button>' +
          '  <button type="button" class="w-btn t5-rb">' + ctx.esc(t.t5BtnRb) + '</button>' +
          '  <button type="button" class="w-btn primary t5-seal">' + ctx.esc(t.t5BtnSeal) + '</button>' +
          '  <button type="button" class="w-btn t5-commit">' + ctx.esc(t.t5BtnCommit) + '</button>' +
          '  <button type="button" class="w-btn t5-clear">' + ctx.esc(t.t5BtnClear) + '</button>' +
          '</div>' +
          '<div class="w-tx-anim-ctrlbar" style="background:var(--bg-sunken);">' +
          '  <div class="w-tx-anim-field"><label>' + ctx.esc(t.t5FlipOff) + '</label><input type="number" class="w-input w-input-num w-mono t5-flip-off" min="0" value="8"></div>' +
          '  <button type="button" class="w-btn w-tx-anim-btn-danger t5-flip">' + ctx.esc(t.t5BtnFlip) + '</button>' +
          '  <button type="button" class="w-btn t5-pick8">' + ctx.esc(t.t5BtnPick8) + '</button>' +
          '  <button type="button" class="w-btn t5-picklast">' + ctx.esc(t.t5BtnPickLast) + '</button>' +
          '  <button type="button" class="w-btn t5-unflip">' + ctx.esc(t.t5BtnUnflip) + '</button>' +
          '  <span class="w-chip t5-sel-badge"></span>' +
          '</div>' +
          '<div class="t5-controls" hidden></div>' +
          '<div class="w-tx-anim-body">' +
          '  <div class="w-tx-anim-status t5-status"><span class="w-tx-anim-status-main"></span><span class="w-tx-anim-status-meta"></span></div>' +
          '  <div class="w-tx-anim-wal-meta t5-meta"></div>' +
          '  <div class="w-tx-anim-split">' +
          '    <div class="w-tx-anim-stage">' +
          '      <div class="w-tx-anim-card">' +
          '        <div class="w-tx-anim-card-head"><span>' + ctx.esc(t.t5GridTitle) + '</span><span class="badge t5-seal-badge"></span></div>' +
          '        <div class="t5-grid w-tx-anim-byte-clickable"></div>' +
          '        <div class="w-tx-anim-legend" style="margin-top:8px;">' +
          '          <span class="w-tx-anim-leg-item"><span class="w-tx-anim-leg-dot" style="background:var(--violet)"></span>' + ctx.esc(t.t5LegCrc) + '</span>' +
          '          <span class="w-tx-anim-leg-item"><span class="w-tx-anim-leg-dot" style="background:var(--info)"></span>' + ctx.esc(t.t5LegSize) + '</span>' +
          '          <span class="w-tx-anim-leg-item"><span class="w-tx-anim-leg-dot" style="background:var(--warn)"></span>' + ctx.esc(t.t5LegCnt) + '</span>' +
          '          <span class="w-tx-anim-leg-item"><span class="w-tx-anim-leg-dot" style="background:var(--ok)"></span>' + ctx.esc(t.t5LegPut) + '</span>' +
          '          <span class="w-tx-anim-leg-item"><span class="w-tx-anim-leg-dot" style="background:var(--accent-2)"></span>' + ctx.esc(t.t5LegErase) + '</span>' +
          '          <span class="w-tx-anim-leg-item"><span class="w-tx-anim-leg-dot" style="background:var(--err)"></span>' + ctx.esc(t.t5LegCorrupt) + '</span>' +
          '        </div>' +
          '      </div>' +
          '      <div class="w-tx-anim-card">' +
          '        <div class="w-tx-anim-card-head"><span>' + ctx.esc(t.t5RecList) + '</span><span class="w-tx-anim-card-sub t5-sp-info"></span></div>' +
          '        <div class="w-tx-anim-reclist t5-reclist"></div>' +
          '        <div class="t5-lanes" style="margin-top:10px;" hidden></div>' +
          '      </div>' +
          '    </div>' +
          '    <div class="w-tx-anim-codewrap t5-code"></div>' +
          '  </div>' +
          '</div>';

        const keyIn = host.querySelector('.t5-key');
        const valIn = host.querySelector('.t5-val');
        const putBtn = host.querySelector('.t5-put');
        const eraseBtn = host.querySelector('.t5-erase');
        const spBtn = host.querySelector('.t5-sp');
        const rbBtn = host.querySelector('.t5-rb');
        const sealBtn = host.querySelector('.t5-seal');
        const commitBtn = host.querySelector('.t5-commit');
        const clearBtn = host.querySelector('.t5-clear');

        const flipOffIn = host.querySelector('.t5-flip-off');
        const flipBtn = host.querySelector('.t5-flip');
        const pick8Btn = host.querySelector('.t5-pick8');
        const pickLastBtn = host.querySelector('.t5-picklast');
        const unflipBtn = host.querySelector('.t5-unflip');
        const selBadge = host.querySelector('.t5-sel-badge');

        const ctrlHost = host.querySelector('.t5-controls');
        const statusEl = host.querySelector('.t5-status');
        const statusMain = statusEl.querySelector('.w-tx-anim-status-main');
        const statusMeta = statusEl.querySelector('.w-tx-anim-status-meta');
        const metaHost = host.querySelector('.t5-meta');
        const sealBadge = host.querySelector('.t5-seal-badge');
        const gridHost = host.querySelector('.t5-grid');
        const recListEl = host.querySelector('.t5-reclist');
        const spInfoEl = host.querySelector('.t5-sp-info');
        const lanesHost = host.querySelector('.t5-lanes');
        const codeHost = host.querySelector('.t5-code');

        const walCode = [
          '::fast_io::tx::write_batch wb{};',
          'wb.put("k1", "v1"); // [tag=1][klen:LE32][vlen:LE32][k][v]',
          'auto sp = wb.savepoint(); wb.erase("temp"); wb.rollback_to(sp);',
          'wb.seal(); // [0..4)=mask_crc32c(crc32c(bytes[8..end]))',
          'pcommit_batch(wb, pf, off, durability_mode::data_only); // RWF_DSYNC',
          'bool ok = verify_batch_frame(disk_frame, len); // checks len & CRC32C'
        ].join('\n');

        const cp = anim.codePanel(codeHost, walCode, 'cpp', { title: 'write_batch + Castagnoli CRC32C', hl: '4,6' });
        const commitLanes = anim.lanes(lanesHost, [
          { id: 'batch', label: 'write_batch' },
          { id: 'kernel', label: 'pwritev2' },
          { id: 'verify', label: 'verify_frame' }
        ]);

        let grid = null;

        function byteColorFor(idx) {
          if (idx < 4) return ctx.cssVar('--violet') || '#7c3aed';
          if (idx < 8) return ctx.cssVar('--info') || '#0369a1';
          if (idx < 12) return ctx.cssVar('--warn') || '#c2410c';
          for (let r = 0; r < frameInfo.records.length; r++) {
            const rec = frameInfo.records[r];
            if (idx >= rec.offset && idx < rec.offset + rec.length) {
              return rec.op === 'put' ? (ctx.cssVar('--ok') || '#059669') : (ctx.cssVar('--accent-2') || '#0891b2');
            }
          }
          return ctx.cssVar('--accent') || '#4f46e5';
        }

        function rebuildFrame(keepSealed) {
          sealed = keepSealed;
          frameInfo = buildBatchFrame(ops, { seal: sealed });
          workBytes = new Uint8Array(frameInfo.bytes);
          flippedOffsets.clear();
          if (selectedOff >= workBytes.length) selectedOff = Math.max(0, workBytes.length - 1);
          flipOffIn.max = String(Math.max(0, workBytes.length - 1));
          flipOffIn.value = String(selectedOff);
        }

        function renderAll(overrideCodeLine) {
          const v = verifyBatchFrame(workBytes);

          sealBadge.className = 'badge ' + (sealed ? 'ok' : 'warn');
          sealBadge.textContent = sealed ? t.t5Sealed : t.t5Unsealed;

          selBadge.textContent = t.t5Selected.replace('{off}', selectedOff);
          flipOffIn.value = String(selectedOff);
          rbBtn.disabled = savepoints.length === 0;
          unflipBtn.disabled = flippedOffsets.size === 0;

          if (!sealed) {
            statusEl.className = 'w-tx-anim-status t5-status is-warn';
            statusMain.textContent = t.t5Unsealed;
            statusMeta.textContent = 'total=' + workBytes.length + 'B';
          } else if (v.ok) {
            statusEl.className = 'w-tx-anim-status t5-status is-ok';
            statusMain.textContent = t.t5VerifyOk;
            statusMeta.textContent = 'CRC32C=' + hex32(v.actualCrc);
          } else {
            statusEl.className = 'w-tx-anim-status t5-status is-err';
            statusMain.textContent =
              v.reason === 'too_short' ? t.t5VerifyTooShort :
              v.reason === 'length_mismatch' ? t.t5VerifyLen : t.t5VerifyCrc;
            statusMeta.textContent =
              v.reason === 'length_mismatch'
                ? 'psize=' + v.payloadSize + ' vs ' + v.actualPayloadSize
                : 'expected=' + hex32(v.expectedCrc) + ' != actual=' + hex32(v.actualCrc);
          }

          metaHost.innerHTML =
            '<div class="w-tx-anim-kv-card"><div class="w-tx-anim-kv-k">' + ctx.esc(t.t5KvMasked) + '</div><div class="w-tx-anim-kv-v">' + hex32(v.expectedMaskedCrc) + '</div></div>' +
            '<div class="w-tx-anim-kv-card"><div class="w-tx-anim-kv-k">' + ctx.esc(t.t5KvCalc) + '</div><div class="w-tx-anim-kv-v">' + hex32(v.expectedCrc) + ' / ' + hex32(v.actualCrc) + '</div></div>' +
            '<div class="w-tx-anim-kv-card"><div class="w-tx-anim-kv-k">' + ctx.esc(t.t5KvMeta) + '</div><div class="w-tx-anim-kv-v">' + v.payloadSize + 'B · ' + v.recordCount + ' rec(s)</div></div>';

          // Render byteGrid
          grid = anim.byteGrid(gridHost, { cells: workBytes.length, cols: 16 });
          for (let i = 0; i < workBytes.length; i++) {
            const isFlipped = flippedOffsets.has(i);
            grid.setByte(i, workBytes[i], isFlipped ? null : byteColorFor(i));
            grid.cells[i].setAttribute('tabindex', '0');
            grid.cells[i].setAttribute('role', 'button');
            grid.cells[i].setAttribute('aria-label', 'Byte ' + i + ' (0x' + hex8(workBytes[i]) + ')');
            if (isFlipped) grid.cells[i].classList.add('err');
            if (i === selectedOff) grid.cells[i].classList.add('is-sel');
          }

          // Render record list
          if (!ops.length) {
            recListEl.innerHTML = '<span style="font-size:12px;color:var(--fg-subtle);">' + ctx.esc(t.t5NoRec) + '</span>';
          } else {
            recListEl.innerHTML = ops.map((op, i) => {
              const spAt = savepoints.find((sp) => sp.count === i + 1);
              const badge = op.op === 'erase'
                ? '<span class="w-tx-anim-recpill">[' + i + '] erase("' + ctx.esc(op.key) + '")</span>'
                : '<span class="w-tx-anim-recpill">[' + i + '] put("' + ctx.esc(op.key) + '", "' + ctx.esc(op.val) + '")</span>';
              const spMark = spAt ? '<span class="w-tx-anim-recpill is-sp">sp#' + spAt.count + '</span>' : '';
              return badge + spMark;
            }).join('');
          }
          const latestSp = savepoints[savepoints.length - 1];
          spInfoEl.textContent = latestSp
            ? t.t5SpBadge.replace('{off}', latestSp.byteOffset).replace('{cnt}', latestSp.count)
            : '';

          if (overrideCodeLine) {
            safeSetLines(cp, overrideCodeLine, userActed);
          } else {
            safeSetLines(cp, sealed ? [4, 6] : [2, 3], userActed);
          }
        }

        function buildCommitSteps() {
          const tot = workBytes.length;
          const cnt = ops.length;
          const psz = Math.max(0, tot - 12);
          const v = verifyBatchFrame(workBytes);
          const fill = (s, vars) => {
            let out = s;
            for (const [k, val] of Object.entries(vars || {})) out = out.replaceAll('{' + k + '}', String(val));
            return out;
          };
          return [
            { lane: 'batch', txt: 'build(' + cnt + ' recs)', cls: 'active', msg: fill(t.t5CommitSteps.s0, { cnt, psz }), line: [1, 2] },
            { lane: 'batch', txt: 'seal() CRC32C', cls: 'ok', msg: fill(t.t5CommitSteps.s1, {}), line: 4 },
            { lane: 'kernel', txt: 'pwritev2(RWF_DSYNC, ' + tot + 'B)', cls: 'active', msg: fill(t.t5CommitSteps.s2, { tot }), line: 5 },
            { lane: 'verify', txt: 'verify_batch_frame()=' + v.ok, cls: v.ok ? 'ok' : 'err', msg: fill(t.t5CommitSteps.s3, { ok: v.ok }), line: 6 }
          ];
        }

        const commitTl = anim.timeline([], {
          reducedMotion: reduced,
          intervalMs: 850,
          onStep: (step, idx) => {
            if (!step) return;
            commitLanes.clear();
            const list = commitTl.stepsRef || buildCommitSteps();
            for (let i = 0; i <= idx && i < list.length; i++) {
              const s = list[i];
              commitLanes.addEvent(s.lane, s.txt, s.cls, i === idx);
            }
            statusEl.className = 'w-tx-anim-status t5-status is-' + (step.cls === 'err' ? 'err' : (step.cls === 'ok' ? 'ok' : 'info'));
            statusMain.textContent = step.msg;
            safeSetLines(cp, step.line, userActed);
          }
        });
        const commitCtrls = anim.controls(ctrlHost, commitTl, ctx);
        addCleanup(() => { commitTl.destroy(); commitCtrls.destroy(); });

        function exitCommitMode() {
          commitMode = false;
          ctrlHost.hidden = true;
          lanesHost.hidden = true;
          commitTl.pause();
        }

        listen(gridHost, 'click', (e) => {
          const cell = e.target.closest('.anim-byte');
          if (!cell) return;
          userActed = true;
          exitCommitMode();
          selectedOff = Number(cell.dataset.idx) || 0;
          renderAll();
        });

        listen(gridHost, 'keydown', (e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          const cell = e.target.closest('.anim-byte');
          if (!cell) return;
          e.preventDefault();
          userActed = true;
          exitCommitMode();
          selectedOff = Number(cell.dataset.idx) || 0;
          renderAll();
        });

        listen(putBtn, 'click', () => {
          userActed = true;
          exitCommitMode();
          const k = keyIn.value || 'k';
          const v = valIn.value || '';
          ops.push({ op: 'put', key: k, val: v });
          rebuildFrame(false);
          renderAll(2);
        });

        listen(eraseBtn, 'click', () => {
          userActed = true;
          exitCommitMode();
          const k = keyIn.value || 'k';
          ops.push({ op: 'erase', key: k });
          rebuildFrame(false);
          renderAll(2);
        });

        listen(spBtn, 'click', () => {
          userActed = true;
          exitCommitMode();
          savepoints.push({ count: ops.length, byteOffset: workBytes.length });
          renderAll(3);
        });

        listen(rbBtn, 'click', () => {
          userActed = true;
          exitCommitMode();
          if (!savepoints.length) return;
          const sp = savepoints.pop();
          ops = ops.slice(0, sp.count);
          rebuildFrame(false);
          renderAll(3);
        });

        listen(sealBtn, 'click', () => {
          userActed = true;
          exitCommitMode();
          rebuildFrame(true);
          renderAll(4);
        });

        listen(commitBtn, 'click', () => {
          userActed = true;
          if (!sealed) rebuildFrame(true);
          renderAll();
          commitMode = true;
          ctrlHost.hidden = false;
          lanesHost.hidden = false;
          const steps = buildCommitSteps();
          commitTl.stepsRef = steps;
          commitTl.setSteps(steps, false);
          commitTl.play();
        });

        listen(clearBtn, 'click', () => {
          userActed = true;
          exitCommitMode();
          ops = [
            { op: 'put', key: 'k1', val: 'v1' },
            { op: 'erase', key: 'k0' }
          ];
          savepoints = [{ count: 1, byteOffset: 25 }];
          selectedOff = 8;
          rebuildFrame(true);
          renderAll();
        });

        listen(flipOffIn, 'input', () => {
          userActed = true;
          const max = Math.max(0, workBytes.length - 1);
          selectedOff = Math.max(0, Math.min(max, parseInt(flipOffIn.value, 10) || 0));
          renderAll();
        });

        listen(flipBtn, 'click', () => {
          userActed = true;
          exitCommitMode();
          if (!sealed) rebuildFrame(true);
          const off = Math.max(0, Math.min(workBytes.length - 1, selectedOff));
          selectedOff = off;
          workBytes[off] = (workBytes[off] ^ 1) & 0xff;
          if (flippedOffsets.has(off)) flippedOffsets.delete(off);
          else flippedOffsets.add(off);
          renderAll(6);
        });

        listen(pick8Btn, 'click', () => {
          userActed = true;
          selectedOff = Math.min(8, Math.max(0, workBytes.length - 1));
          renderAll();
        });

        listen(pickLastBtn, 'click', () => {
          userActed = true;
          selectedOff = Math.max(0, workBytes.length - 1);
          renderAll();
        });

        listen(unflipBtn, 'click', () => {
          userActed = true;
          exitCommitMode();
          workBytes = new Uint8Array(frameInfo.bytes);
          flippedOffsets.clear();
          renderAll(6);
        });

        renderAll();
      }

      function renderTab(idx) {
        if (destroyed) return;
        clearTabCleanups();
        mountBox.innerHTML = '';
        if (idx === 0) mountTab1(mountBox);
        else if (idx === 1) mountTab2(mountBox);
        else if (idx === 2) mountTab3(mountBox);
        else if (idx === 3) mountTab4(mountBox);
        else mountTab5(mountBox);
      }

      renderTab(activeTab);

      return {
        destroy() {
          destroyed = true;
          clearTabCleanups();
          el.innerHTML = '';
        }
      };
    }
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
