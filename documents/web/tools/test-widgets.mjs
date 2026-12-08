#!/usr/bin/env node
/**
 * Unit and smoke tests for Phase-1 and Phase-2 interactive widgets.
 * Runs standalone test suites in tools/tests/*.test.mjs as well.
 * Runs in Node without browser dependencies.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(__dirname, '..');

function makeMockElement(tagName = 'div') {
  const listeners = new Map();
  const children = [];
  const el = {
    tagName: String(tagName).toUpperCase(),
    namespaceURI: 'http://www.w3.org/1999/xhtml',
    className: '',
    id: '',
    value: '',
    checked: false,
    disabled: false,
    type: '',
    min: '',
    max: '',
    step: '',
    style: { setProperty() {}, removeProperty() {} },
    dataset: {},
    attributes: new Map(),
    children,
    parentNode: null,
    _text: '',
    _innerHTML: '',
    setAttribute(k, v) {
      this.attributes.set(k, String(v));
      if (k === 'class') this.className = String(v);
      else if (k === 'id') this.id = String(v);
    },
    getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; },
    removeAttribute(k) { this.attributes.delete(k); },
    append(...nodes) { for (const n of nodes) if (typeof n === 'object') this.appendChild(n); },
    appendChild(child) {
      if (child && typeof child === 'object') {
        child.parentNode = this;
        children.push(child);
      }
      return child;
    },
    insertBefore(child, ref) { return this.appendChild(child); },
    remove() {
      if (this.parentNode && typeof this.parentNode.removeChild === 'function') this.parentNode.removeChild(this);
    },
    removeChild(child) {
      const i = children.indexOf(child);
      if (i >= 0) children.splice(i, 1);
      return child;
    },
    replaceChildren(...nodes) {
      children.length = 0;
      for (const n of nodes) this.appendChild(n);
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchEvent(ev) {
      for (const fn of listeners.get(ev.type) || []) fn(ev);
      return true;
    },
    classList: {
      add(...cs) {
        const s = new Set(String(el.className || '').split(/\s+/).filter(Boolean));
        cs.forEach((c) => s.add(c));
        el.className = [...s].join(' ');
      },
      remove(...cs) {
        const s = new Set(String(el.className || '').split(/\s+/).filter(Boolean));
        cs.forEach((c) => s.delete(c));
        el.className = [...s].join(' ');
      },
      toggle(c, force) {
        const has = this.contains(c);
        const addIt = force !== undefined ? Boolean(force) : !has;
        if (addIt) this.add(c); else this.remove(c);
        return addIt;
      },
      contains(c) { return String(el.className || '').split(/\s+/).includes(c); }
    },
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    },
    querySelectorAll(sel) {
      const matchesOne = (ch, part) => {
        if (!part || part === '*') return true;
        if (part.startsWith('.')) return String(ch.className || '').split(/\s+/).includes(part.slice(1));
        if (part.startsWith('#')) return ch.id === part.slice(1);
        const attrM = part.match(/^([a-zA-Z0-9_-]+)?\[([a-zA-Z0-9_:-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]$/);
        if (attrM) {
          if (attrM[1] && ch.tagName.toLowerCase() !== attrM[1].toLowerCase()) return false;
          const got = ch.getAttribute(attrM[2]);
          if (got === null) return false;
          const exp = attrM[3] !== undefined ? attrM[3] : (attrM[4] !== undefined ? attrM[4] : attrM[5]);
          return exp === undefined ? true : got === exp;
        }
        return ch.tagName.toLowerCase() === part.toLowerCase();
      };
      const selectors = String(sel).split(',').map((s) => s.trim()).filter(Boolean);
      const out = [];
      const visit = (node) => {
        for (const ch of node.children || []) {
          if (selectors.some((s) => matchesOne(ch, s))) out.push(ch);
          visit(ch);
        }
      };
      visit(this);
      return out;
    },
    getBoundingClientRect() { return { left: 0, top: 0, width: 640, height: 320 }; },
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) {
      this._innerHTML = String(v);
      children.length = 0;
      const stack = [this];
      const tagRe = /<\/?([a-zA-Z0-9:-]+)([^>]*)>/g;
      let m;
      while ((m = tagRe.exec(this._innerHTML)) !== null) {
        const full = m[0];
        const tag = m[1].toLowerCase();
        const attrStr = m[2] || '';
        if (full.startsWith('</')) {
          if (stack.length > 1) stack.pop();
          continue;
        }
        const node = makeMockElement(tag);
        const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
        let a;
        while ((a = attrRe.exec(attrStr)) !== null) {
          const k = a[1];
          const val = a[2] !== undefined ? a[2] : (a[3] !== undefined ? a[3] : (a[4] !== undefined ? a[4] : ''));
          node.setAttribute(k, val);
          if (k === 'class') node.className = val;
          else if (k === 'id') node.id = val;
          else if (k === 'value') node.value = val;
          else if (k === 'type') node.type = val;
          else if (k === 'checked') node.checked = true;
          else if (k.startsWith('data-')) {
            const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
            node.dataset[camel] = val;
          }
        }
        stack[stack.length - 1].appendChild(node);
        const selfClosing = full.endsWith('/>') || /^(input|br|hr|img|meta|link)$/.test(tag);
        if (!selfClosing) stack.push(node);
      }
    },
    get textContent() { return this._text; },
    set textContent(v) { this._text = String(v); },
    scrollIntoView() {}
  };
  return el;
}

function createSandbox() {
  const document = {
    createElement: (tag) => makeMockElement(tag),
    createElementNS: (ns, tag) => {
      const el = makeMockElement(tag);
      el.namespaceURI = ns;
      return el;
    },
    createTextNode: (txt) => ({ nodeType: 3, textContent: String(txt), children: [] }),
    documentElement: makeMockElement('html')
  };

  const sandbox = {
    console,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    BigInt,
    Map,
    Set,
    Uint8Array,
    Int32Array,
    Uint32Array,
    DataView,
    ArrayBuffer,
    TextEncoder,
    TextDecoder,
    JSON,
    Date,
    RegExp,
    Error,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    document,
    setTimeout,
    clearTimeout,
    performance: { now: () => Date.now() },
    requestAnimationFrame: (cb) => setTimeout(() => cb(Date.now()), 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    navigator: { clipboard: { writeText: async () => {} } }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.FIO = {
    lang: 'en',
    widgets: {},
    widget(name, def) { sandbox.FIO.widgets[name] = def; },
    esc: (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    highlight(code) { return String(code); },
    codeBlock(code) {
      const el = makeMockElement('div');
      el.textContent = code;
      return el;
    }
  };
  return vm.createContext(sandbox);
}

function loadScript(ctx, relPath) {
  const full = path.join(WEB_ROOT, relPath);
  const src = fs.readFileSync(full, 'utf8');
  vm.runInContext(src, ctx, { filename: full });
}

function run() {
  const ctx = createSandbox();
  loadScript(ctx, 'assets/js/anim-kit.js');
  for (const w of ['tx-anim.js', 'spr-matrix.js', 'combo-anim.js', 'async-anim.js', 'parallel-anim.js']) {
    loadScript(ctx, path.join('assets/js/widgets', w));
  }

  let passed = 0;
  function check(name, fn) {
    fn();
    passed++;
    console.log('  OK  ' + name);
  }

  // 1. FIO_TX_PURE tests
  const tx = ctx.FIO_TX_PURE;
  assert.ok(tx, 'FIO_TX_PURE exported');

  check('FIO_TX_PURE.crc32c standard vector', () => {
    const vec = new TextEncoder().encode('123456789');
    assert.equal(tx.crc32c(vec) >>> 0, 0xE3069283);
  });

  check('FIO_TX_PURE.maskCrc32c / unmaskCrc32c roundtrip', () => {
    for (const c of [0, 1, 0xE3069283, 0xFFFFFFFF, 0x12345678, 0x80000001]) {
      const m = tx.maskCrc32c(c);
      assert.notEqual(m >>> 0, c >>> 0);
      assert.equal(tx.unmaskCrc32c(m) >>> 0, c >>> 0);
    }
  });

  check('FIO_TX_PURE.buildBatchFrame / verifyBatchFrame + tamper detection', () => {
    const frame = tx.buildBatchFrame([
      { kind: 'put', key: 'k1', value: 'v1' },
      { kind: 'erase', key: 'k2' }
    ], { seal: true });
    assert.ok(frame.bytes.length > 12);
    const okRes = tx.verifyBatchFrame(frame.bytes);
    assert.equal(okRes.ok, true);
    assert.equal(okRes.recordCount, 2);

    // Flip byte 8 (record_count LSB) -> CRC covers [8..end]
    const corruptCount = new Uint8Array(frame.bytes);
    corruptCount[8] ^= 0x01;
    const badCount = tx.verifyBatchFrame(corruptCount);
    assert.equal(badCount.ok, false);
    assert.equal(badCount.reason, 'crc_mismatch');

    // Flip last payload byte
    const corruptPayload = new Uint8Array(frame.bytes);
    corruptPayload[corruptPayload.length - 1] ^= 0x80;
    const badPayload = tx.verifyBatchFrame(corruptPayload);
    assert.equal(badPayload.ok, false);
    assert.equal(badPayload.reason, 'crc_mismatch');

    // Corrupt payload_size header -> length_mismatch
    const corruptLen = new Uint8Array(frame.bytes);
    corruptLen[4] ^= 0x04;
    assert.equal(tx.verifyBatchFrame(corruptLen).reason, 'length_mismatch');
    assert.equal(tx.verifyBatchFrame(frame.bytes.subarray(0, 8)).reason, 'too_short');
  });

  check('FIO_TX_PURE.checkGranularity alignment and straddling rules', () => {
    const good = tx.checkGranularity({
      file_offset: 8192,
      byte_len: 4096,
      mem_addr: 4096,
      unit_min: 4096,
      unit_max: 65536,
      alignment: 4096,
      hardware_guaranteed: true
    });
    assert.equal(good.ok, true);
    assert.equal(good.checks.straddlesUnit, false);

    const straddle = tx.checkGranularity({
      file_offset: 2048,
      byte_len: 4096,
      mem_addr: 4096,
      unit_min: 4096,
      unit_max: 65536,
      alignment: 4096,
      hardware_guaranteed: true
    });
    assert.equal(straddle.ok, false);
    assert.equal(straddle.checks.straddlesUnit, true);
    assert.ok(straddle.reasons.includes('file_offset_unaligned'));

    const nonPow2 = tx.checkGranularity({
      file_offset: 0,
      byte_len: 6144,
      mem_addr: 4096,
      unit_min: 4096,
      unit_max: 65536,
      alignment: 4096,
      hardware_guaranteed: true
    });
    assert.equal(nonPow2.ok, false);
    assert.ok(nonPow2.reasons.includes('not_power_of_two'));

    const hwOff = tx.checkGranularity({
      file_offset: 0,
      byte_len: 4096,
      hardware_guaranteed: false
    });
    assert.equal(hwOff.ok, false);
    assert.ok(hwOff.reasons.includes('hardware_unsupported'));
  });

  // 2. FIO_SPR_PURE tests
  const spr = ctx.FIO_SPR_PURE;
  assert.ok(spr, 'FIO_SPR_PURE exported');

  check('FIO_SPR_PURE canonicalType commutativity across ORDERS', () => {
    const c0 = spr.canonicalType('oregion_view&', { op: 'rprint', async: true, parallel: true, tx: ['atomic_record', 'dsync'] });
    const c1 = spr.canonicalType('oregion_view&', { op: 'rprint', tx: ['dsync', 'atomic_record'], parallel: true, async: true });
    assert.equal(c0, c1);
    const e0 = spr.buildExpression({ model: 'region', op: 'print', offset: 4, async: true, parallel: true, tx: ['atomic_record'], orderIdx: 0 });
    const e1 = spr.buildExpression({ model: 'region', op: 'print', offset: 4, async: true, parallel: true, tx: ['atomic_record'], orderIdx: 1 });
    assert.equal(e0.canonType, e1.canonType);
    assert.notEqual(e0.code, e1.code);
  });

  check('FIO_SPR_PURE simulateSpr atomic vs torn region overflow', () => {
    const torn = spr.simulateSpr({ model: 'region', op: 'print', offset: 20, regCap: 24, arg1: 'ABCDEF', arg2: 99, tx: [] });
    assert.equal(torn.ok, false);
    assert.equal(torn.err, 'overflow');
    assert.equal(torn.win[20], 'A'); // partial write before boundary trap

    const atomic = spr.simulateSpr({ model: 'region', op: 'print', offset: 20, regCap: 24, arg1: 'ABCDEF', arg2: 99, tx: ['atomic_record'] });
    assert.equal(atomic.ok, false);
    assert.equal(atomic.err, 'overflow');
    assert.equal(atomic.win[20], '#'); // zero partial writes
  });

  // 3. FIO_COMBO_PURE tests
  const combo = ctx.FIO_COMBO_PURE;
  assert.ok(combo, 'FIO_COMBO_PURE exported');

  check('FIO_COMBO_PURE canonicalWrapperType & prefix-sum buildComboSteps', () => {
    const baseCfg = { mode: 'region', async: true, parallel: true, tx: true };
    assert.equal(
      combo.canonicalWrapperType(baseCfg),
      'basic_async<point_selection<>, basic_parallel_hint<work_stealing_pool*, basic_tx_endpoint<tx_spec{true, false, durability_mode::none}, oregion_view&>>>'
    );
    const expr0 = combo.formatWrapperExpr({ ...baseCfg, orderIdx: 0 });
    const expr1 = combo.formatWrapperExpr({ ...baseCfg, orderIdx: 4 });
    assert.notEqual(expr0, expr1);

    const dict = { s1: 's1', s1d: 'd1', s2: 's2', s2_ser: 's2s', s2d: 'd2', s2_serd: 'd2s', s3: 's3', s3d: 'd3', s4: 's4', s4d: 'd4', s4_err: 'err', s5: 's5', s5_sync: 's5s', s5d: 'd5', s5_syncd: 'd5s', s6: 's6', s6d: 'd6' };
    const okSteps = combo.buildComboSteps({ mode: 'region', async: true, parallel: true, tx: true, overflow: false, items: [10, 20, 30] }, dict);
    assert.equal(okSteps.length, 6);
    assert.equal(okSteps[5].total, 12);
    assert.deepEqual(okSteps[5].offsets.map((o) => o.off), [0, 4, 8]);

    const errSteps = combo.buildComboSteps({ mode: 'region', async: true, parallel: true, tx: true, overflow: true, items: [10, 20, 30] }, dict);
    assert.equal(errSteps.length, 4);
    assert.equal(errSteps[3].id, 'guard_fail');
  });

  // 4. FIO_ASYNC_PURE tests
  const asy = ctx.FIO_ASYNC_PURE;
  assert.ok(asy, 'FIO_ASYNC_PURE exported');

  check('FIO_ASYNC_PURE calcRingSyscalls amortization', () => {
    const r = asy.calcRingSyscalls(10, 4, 'io_uring');
    assert.equal(r.ringSyscalls, 3);
    assert.equal(r.effectiveSyscalls, 3);
    assert.equal(r.saved, 7);

    const w = asy.calcRingSyscalls(10, 4, 'worker_pool');
    assert.equal(w.ringSyscalls, 3);
    assert.equal(w.effectiveSyscalls, 10);
  });

  check('FIO_ASYNC_PURE checkCausalSoundness & buildScenario', () => {
    for (const sc of ['positioned', 'pprint', 'sort_and_write', 'wait_all', 'transmit']) {
      const data = asy.buildScenario({ scenario: sc, backend: 'io_uring', lang: 'en', Q: 4, N: 6 });
      assert.ok(data.points.length >= 2);
      assert.ok(data.steps.length >= 2);
      const checkRes = asy.checkCausalSoundness(data);
      assert.equal(checkRes.ok, true, 'scenario ' + sc + ' causal soundness');
    }

    const broken = asy.checkCausalSoundness(
      ['p1', 'p2'],
      [['p1', 'p2']],
      { p1: 'unreached', p2: 'started' }
    );
    assert.equal(broken.ok, false);
    assert.equal(broken.violations.length, 1);

    const cyclic = asy.checkCausalSoundness(
      ['p1', 'p2'],
      [['p1', 'p2'], ['p2', 'p1']],
      {}
    );
    assert.equal(cyclic.ok, false);
    assert.equal(cyclic.acyclic, false);
  });

  // 5. Widget DOM mount smoke tests
  check('All Phase-1 widgets mount & unmount in Node DOM mock', () => {
    const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const configs = {
      'spr-matrix': { model: 'positioned', op: 'print' },
      'combo-anim': { mode: 'region', async: true, parallel: true, tx: true },
      'async-anim': { scenario: 'positioned', backend: 'io_uring' },
      'parallel-anim': { pool: 4, hint: 'parallel_affinity', grain: 1 },
      'tx-anim': { tab: 'wal' }
    };
    const mountOpts = (lang, container) => ({
      lang,
      reducedMotion: false,
      el: container,
      esc,
      highlight: (code) => esc(code),
      mountCode: (node, code) => { node.textContent = code; },
      codeBlock: ctx.FIO.codeBlock,
      cssVar: () => '',
      t: (dict) => dict[lang] || dict.en
    });
    for (const [name, cfg] of Object.entries(configs)) {
      const def = ctx.FIO.widgets[name];
      assert.ok(def, 'widget registered: ' + name);
      for (const lang of ['en', 'zh-CN']) {
        ctx.FIO.lang = lang;
        const container = makeMockElement('div');
        const inst = def.mount(container, cfg, mountOpts(lang, container));
        assert.ok(container.children.length > 0 || container.innerHTML.length > 0, name + ' mounted DOM in ' + lang);
        if (inst && typeof inst.destroy === 'function') inst.destroy();
      }
    }
    for (const tab of ['atomic_record', 'rollback_guard', 'durability', 'torn_safe', 'wal']) {
      ctx.FIO.lang = 'en';
      const container = makeMockElement('div');
      const inst = ctx.FIO.widgets['tx-anim'].mount(container, { tab }, mountOpts('en', container));
      assert.ok(container.children.length > 0 || container.innerHTML.length > 0, 'tx-anim tab ' + tab);
      if (inst && typeof inst.destroy === 'function') inst.destroy();
    }
  });

  // 6. Execute standalone Phase-2 widget test files in tools/tests/*.test.mjs
  const testsDir = path.join(__dirname, 'tests');
  if (fs.existsSync(testsDir)) {
    const testFiles = fs.readdirSync(testsDir).filter((f) => f.endsWith('.test.mjs')).sort();
    for (const file of testFiles) {
      const full = path.join(testsDir, file);
      const res = spawnSync(process.execPath, [full], { encoding: 'utf8' });
      if (res.status !== 0) {
        if (res.stdout) process.stderr.write(res.stdout);
        if (res.stderr) process.stderr.write(res.stderr);
        console.error(`  FAIL ${file} (exit ${res.status})`);
        process.exit(1);
      }
      const lines = String(res.stdout || '').trim().split(/\r?\n/).filter(Boolean);
      const lastLine = lines.length ? lines[lines.length - 1] : 'PASS';
      passed++;
      console.log(`  OK  tools/tests/${file}: ${lastLine}`);
    }
  }

  console.log(`\nALL ${passed} WIDGET CHECKS PASSED`);
}

run();
