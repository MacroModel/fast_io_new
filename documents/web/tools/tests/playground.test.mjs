#!/usr/bin/env node
/**
 * Unit and DOM-mount tests for the playground widget.
 * Runs offline in Node without browser dependencies.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(__dirname, '../..');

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
    insertBefore(child) { return this.appendChild(child); },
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
    console, Math, Number, String, Boolean, Array, Object, BigInt, Map, Set,
    Uint8Array, Int32Array, Uint32Array, DataView, ArrayBuffer, TextEncoder, TextDecoder,
    JSON, Date, RegExp, Error, parseInt, parseFloat, isNaN, isFinite,
    document, setTimeout, clearTimeout,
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
  vm.runInContext(fs.readFileSync(full, 'utf8'), ctx, { filename: full });
}

function run() {
  const ctx = createSandbox();
  loadScript(ctx, 'assets/js/anim-kit.js');
  loadScript(ctx, 'assets/js/widgets/playground.js');

  const pure = ctx.FIO_PLAYGROUND_PURE;
  assert.ok(pure, 'FIO_PLAYGROUND_PURE exported');

  let passed = 0;
  function check(name, fn) {
    fn();
    passed++;
  }

  check('All 6 presets classify, codegen, and simulate cleanly', () => {
    const presetNames = ['stream-print', 'positioned-async-dsync', 'region-parallel-atomic', 'scan-parse', 'to-string', 'transmit-sr'];
    for (const p of presetNames) {
      const sim = pure.simulate({ preset: p });
      assert.equal(sim.ok, true, `preset ${p} ok`);
      assert.equal(sim.classify.compatible, true, `preset ${p} compatible`);
      assert.ok(sim.codegen.code.includes('fast_io'), `preset ${p} codegen has fast_io`);
      assert.ok(sim.steps.length >= 2, `preset ${p} has multi-step trace`);
    }
  });

  check('Formatter semantics: hex, hexupper, fixed, left, and invalid input detection', () => {
    assert.equal(pure.formatArgValue('255', 'hex').text, 'ff');
    assert.equal(pure.formatArgValue('255', 'hexupper').text, 'FF');
    assert.equal(pure.formatArgValue('3.14159', 'fixed', { prec: 2 }).text, '3.14');
    assert.equal(pure.formatArgValue('NODE=', 'left', { width: 8, fill: '_' }).text, 'NODE=___');
    assert.equal(pure.formatArgValue('not_a_number', 'hex').ok, false);
    assert.equal(pure.formatArgValue('bad_float', 'fixed').ok, false);

    const regPar = pure.simulate({ preset: 'region-parallel-atomic' });
    assert.equal(regPar.payloadText, 'NODE=___3.14');
    assert.equal(regPar.endOffset, 12);
    assert.equal(regPar.shards.length, 2);
  });

  check('Concept classification distinguishes reserve_printable vs dynamic_reserve_printable & endpoints', () => {
    const c1 = pure.classify({ model: 'stream', op: 'print', device: 'obuf_file', arg1: 'k=', arg1Fmt: 'raw', arg2: '255', arg2Fmt: 'hex' });
    assert.ok(c1.arg2Concepts.some((x) => x.includes('reserve_printable')));
    assert.ok(c1.endpointConcepts.includes('stream_output_device'));

    const c2 = pure.classify({ model: 'region', op: 'print', device: 'oregion_view', arg1: 'NODE=', arg1Fmt: 'left', arg2: '3.14', arg2Fmt: 'fixed' });
    assert.ok(c2.arg1Concepts.some((x) => x.includes('dynamic_reserve_printable')));
    assert.ok(c2.arg2Concepts.some((x) => x.includes('dynamic_reserve_printable')));
    assert.ok(c2.endpointConcepts.includes('region_byte_output_device'));

    const mismatch = pure.classify({ model: 'region', op: 'print', device: 'obuf_file' });
    assert.equal(mismatch.compatible, false);
  });

  check('Edge cases: atomic rollback vs torn region overflow, negative offset, io::to whitespace tokenization', () => {
    const ovfAtomic = pure.simulate({ preset: 'region-parallel-atomic', bufCap: 8, txAtomic: true });
    assert.equal(ovfAtomic.ok, false);
    assert.equal(ovfAtomic.dirtyBytes, 0);
    const lastAtomic = ovfAtomic.steps[ovfAtomic.steps.length - 1];
    assert.ok(lastAtomic.win.every((b) => b === 0x23), 'atomic_record keeps all region bytes clean');

    const ovfRaw = pure.simulate({ preset: 'region-parallel-atomic', bufCap: 8, txAtomic: false });
    assert.equal(ovfRaw.ok, false);
    assert.equal(ovfRaw.dirtyBytes, 8);

    const negPos = pure.simulate({ preset: 'positioned-async-dsync', offset: -5 });
    assert.equal(negPos.ok, false);
    assert.ok(negPos.error.includes('offset < 0'));

    const toTok = pure.simulate({ preset: 'to-string', arg1: 'abc ', arg2: 'def', arg2Fmt: 'raw', toKind: 'to' });
    assert.equal(toTok.parsedValue, 'abc');
    const concatFull = pure.simulate({ preset: 'to-string', arg1: 'abc ', arg2: 'def', arg2Fmt: 'raw', toKind: 'concat_std' });
    assert.equal(concatFull.parsedValue, 'abc def');
  });

  check('Scan and transmit simulation accuracy + async return types', () => {
    const sc = pure.simulate({ preset: 'scan-parse' });
    assert.equal(sc.ok, true);
    assert.equal(sc.parsedValue, 42);
    assert.equal(sc.endOffset, 6);

    const tx = pure.simulate({ preset: 'transmit-sr' });
    assert.equal(tx.ok, true);
    assert.equal(tx.returnType, 'fast_io::transmit_result');
    assert.ok(tx.returnValue.includes('16'));

    const asy = pure.simulate({ preset: 'positioned-async-dsync' });
    assert.equal(asy.codegen.returnType, 'fast_io::async::task<fast_io::intfpos_t>');
    assert.equal(asy.dag.length, 4);
  });

  check('playground widget mounts & unmounts across all 5 languages and presets', () => {
    const def = ctx.FIO.widgets.playground;
    assert.ok(def, 'playground widget registered');
    const esc = ctx.FIO.esc;
    for (const lang of ['zh-CN', 'zh-TW', 'en', 'ja', 'de']) {
      ctx.FIO.lang = lang;
      for (const preset of Object.keys(pure.PRESETS)) {
        const container = makeMockElement('div');
        const inst = def.mount(container, { preset }, {
          lang,
          reducedMotion: false,
          esc,
          highlight: (c) => esc(c),
          codeBlock: ctx.FIO.codeBlock,
          cssVar: () => '',
          t: (dict) => Object.assign({}, dict.en || {}, dict[lang] || {})
        });
        assert.ok(container.children.length > 0, `mounted ${preset} in ${lang}`);
        if (inst && typeof inst.destroy === 'function') inst.destroy();
      }
    }
  });

  check('Interactive preset switching, indicator toggles, and input updates', () => {
    const def = ctx.FIO.widgets.playground;
    const esc = ctx.FIO.esc;
    ctx.FIO.lang = 'en';
    const container = makeMockElement('div');
    const inst = def.mount(container, { preset: 'stream-print' }, {
      lang: 'en',
      reducedMotion: true,
      esc,
      highlight: (c) => esc(c),
      codeBlock: ctx.FIO.codeBlock,
      cssVar: () => '',
      t: (dict) => Object.assign({}, dict.en || {})
    });
    const presetBtn = container.querySelector('button[data-preset="positioned-async-dsync"]');
    assert.ok(presetBtn, 'preset button rendered');
    presetBtn.dispatchEvent({ type: 'click' });
    assert.equal(presetBtn.getAttribute('aria-pressed'), 'true');
    const parBtn = container.querySelector('button[data-k="parallel"]');
    parBtn.dispatchEvent({ type: 'click' });
    assert.equal(parBtn.getAttribute('aria-pressed'), 'true');
    const resetBtn = container.querySelector('.anim-reset');
    assert.ok(resetBtn, 'timeline reset button rendered');
    resetBtn.dispatchEvent({ type: 'click' });
    if (inst && typeof inst.destroy === 'function') inst.destroy();
  });

  check('Anchor coordinates: P end/cur resolution, R cur forced to beg, and R end(+1) rejected', () => {
    const pEnd = pure.simulate({ model: 'positioned', op: 'print', device: 'native_file', bufCap: 32, anchor: 'end', offset: -4, arg1: 'XY', arg1Fmt: 'raw', arg2: 'Z', arg2Fmt: 'raw' });
    assert.equal(pEnd.ok, true);
    assert.ok(pEnd.codegen.code.includes('mnp::end(-4)'), 'P end emits mnp::end(-4)');
    assert.equal(pEnd.endOffset, 31); // 32 - 4 + 3

    const pCur = pure.simulate({ model: 'positioned', op: 'print', device: 'native_file', anchor: 'cur', offset: 2, arg1: 'AB', arg1Fmt: 'raw', arg2: '', arg2Fmt: 'raw' });
    assert.equal(pCur.ok, true);
    assert.ok(pCur.codegen.code.includes('mnp::cur(2)'), 'P cur emits mnp::cur(2)');
    assert.equal(pCur.endOffset, 8); // sigma=4 + 2 + 2

    const rCurNorm = pure.normalizeConfig({ model: 'region', op: 'print', anchor: 'cur', offset: 2 });
    assert.equal(rCurNorm.anchor, 'beg', 'Region forces cur anchor to beg');
    const rCurSim = pure.simulate({ model: 'region', op: 'print', anchor: 'cur', offset: 2, arg1: 'A', arg1Fmt: 'raw', arg2: '', arg2Fmt: 'raw' });
    assert.ok(!rCurSim.codegen.code.includes('mnp::cur('));

    const rEndPos = pure.simulate({ model: 'region', op: 'print', device: 'oregion_view', bufCap: 16, anchor: 'end', offset: 1, arg1: 'X', arg1Fmt: 'raw', arg2: '', arg2Fmt: 'raw' });
    assert.equal(rEndPos.ok, false);
    assert.equal(rEndPos.dirtyBytes, 0);
  });

  check('Anchor UI selector disables cur on Region and keeps cur enabled on Positioned', () => {
    const def = ctx.FIO.widgets.playground;
    const esc = ctx.FIO.esc;
    ctx.FIO.lang = 'en';
    const container = makeMockElement('div');
    const inst = def.mount(container, { preset: 'positioned-async-dsync', anchor: 'cur', offset: -2 }, {
      lang: 'en', reducedMotion: true, esc, highlight: (c) => esc(c),
      codeBlock: ctx.FIO.codeBlock, cssVar: () => '', t: (dict) => Object.assign({}, dict.en || {})
    });
    const ancSel = container.querySelector('.w-pg-anchor');
    assert.ok(ancSel, 'anchor select rendered');
    assert.equal(ancSel.value, 'cur');
    const curOpt = ancSel.querySelector('option[value="cur"]');
    assert.equal(curOpt.disabled, false);

    const regBtn = container.querySelector('button[data-preset="region-parallel-atomic"]');
    regBtn.dispatchEvent({ type: 'click' });
    assert.equal(curOpt.disabled, true);
    assert.equal(ancSel.value, 'beg');
    if (inst && typeof inst.destroy === 'function') inst.destroy();
  });

  console.log(`PASS ${passed}`);
}

run();
