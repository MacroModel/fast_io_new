#!/usr/bin/env node
/**
 * Unit and DOM-mount tests for the memory-anim widget.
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
  loadScript(ctx, 'assets/js/widgets/memory-anim.js');

  const pure = ctx.FIO_MEMORY_ANIM_PURE;
  assert.ok(pure, 'FIO_MEMORY_ANIM_PURE exported');

  let passed = 0;
  function check(name, fn) {
    fn();
    passed++;
  }

  check('print-buffered pointer deltas (curr - begin) and flush counts', () => {
    const res = pure.buildMemoryAnimSteps({ mode: 'print-buffered', value: 'ABCDEFGHIJ', bufSize: 4 });
    assert.equal(res.summary.ok, true);
    assert.equal(res.summary.flushes, 3); // 4 + 4 + 2 tail flush
    assert.equal(res.summary.syscalls, 3);
    assert.equal(res.summary.sigmaFinal, 10);
    assert.equal(res.summary.maxCurrDelta, 4);
    assert.equal(res.summary.finalCurrDelta, 0);

    const writeSteps = res.steps.filter((s) => s.kind === 'write_cell');
    assert.deepEqual([...writeSteps.map((s) => s.currDelta)], [1, 2, 3, 4, 1, 2, 3, 4, 1, 2]);
    const flushes = res.steps.filter((s) => s.kind === 'flush' || s.kind === 'flush_end');
    assert.deepEqual([...flushes.map((s) => s.sigma)], [4, 8, 10]);
    const last = res.steps[res.steps.length - 1];
    assert.equal(String.fromCharCode(...last.diskBytes.slice(0, 10)), 'ABCDEFGHIJ');
  });

  check('print-unbuffered immediate stack reserve write syscalls', () => {
    const res = pure.buildMemoryAnimSteps({ mode: 'print-unbuffered', value: 'ABCDEF', bufSize: 4 });
    assert.equal(res.summary.ok, true);
    assert.equal(res.summary.syscalls, 2); // 4 + 2
    assert.equal(res.summary.sigmaFinal, 6);
    assert.equal(res.summary.finalCurrDelta, 0);
  });

  check('pprint stream cursor sigma invariance & negative offset rejection', () => {
    const okRes = pure.buildMemoryAnimSteps({ mode: 'pprint', value: 'PATCH', offset: 10 });
    assert.equal(okRes.summary.ok, true);
    assert.equal(okRes.summary.endOffset, 15);
    assert.equal(okRes.summary.syscalls, 1);
    for (const s of okRes.steps) {
      assert.equal(s.sigma, s.sigmaInitial, 'pprint must never mutate stream cursor sigma');
    }
    const last = okRes.steps[okRes.steps.length - 1];
    assert.equal(String.fromCharCode(...last.diskBytes.slice(10, 15)), 'PATCH');
    assert.equal(String.fromCharCode(...last.diskBytes.slice(0, 10)), '0123456789');

    const badRes = pure.buildMemoryAnimSteps({ mode: 'pprint', value: 'PATCH', offset: -2 });
    assert.equal(badRes.summary.ok, false);
    assert.equal(badRes.summary.error, 'neg_offset');
    assert.equal(badRes.summary.syscalls, 0);
  });

  check('rprint bounded region fit vs atomic_record zero-dirty abort vs raw trap', () => {
    const fit = pure.buildMemoryAnimSteps({ mode: 'rprint', value: 'OK=42', bufSize: 12, offset: 2, atomicRecord: true });
    assert.equal(fit.summary.ok, true);
    assert.equal(fit.summary.endOffset, 7);
    assert.equal(fit.summary.dirtyBytes, 0);

    const atomicOvf = pure.buildMemoryAnimSteps({ mode: 'rprint', value: 'TOOLONG', bufSize: 12, offset: 8, atomicRecord: true });
    assert.equal(atomicOvf.summary.ok, false);
    assert.equal(atomicOvf.summary.error, 'overflow');
    assert.equal(atomicOvf.summary.dirtyBytes, 0);
    const atomicLast = atomicOvf.steps[atomicOvf.steps.length - 1];
    assert.ok(atomicLast.diskBytes.every((b) => b === 0x23), 'atomic_record leaves all bytes untouched');

    const rawOvf = pure.buildMemoryAnimSteps({ mode: 'rprint', value: 'TOOLONG', bufSize: 12, offset: 8, atomicRecord: false });
    assert.equal(rawOvf.summary.ok, false);
    assert.equal(rawOvf.summary.error, 'overflow');
    assert.equal(rawOvf.summary.dirtyBytes, 4);
  });

  check('scan & pscan consumed count and exact cursor progression', () => {
    const sc = pure.buildMemoryAnimSteps({ mode: 'scan', value: '  429 next', bufSize: 16, scanModel: 'stream' });
    assert.equal(sc.summary.ok, true);
    assert.equal(sc.summary.parsedValue, 429);
    assert.equal(sc.summary.consumed, 5); // 2 spaces + 3 digits; stops before ' '
    assert.equal(sc.summary.finalCurrDelta, 5);

    const psc = pure.buildMemoryAnimSteps({ mode: 'scan', value: 'xx  -42 ok', bufSize: 16, offset: 2, scanModel: 'pscan' });
    assert.equal(psc.summary.ok, true);
    assert.equal(psc.summary.parsedValue, -42);
    assert.equal(psc.summary.consumed, 5); // 2 spaces + '-' + '42'
    assert.equal(psc.summary.endOffset, 7); // 2 + 5
    assert.equal(psc.summary.sigmaFinal, psc.summary.sigmaInitial);

    const bad = pure.buildMemoryAnimSteps({ mode: 'scan', value: '  abc', bufSize: 16 });
    assert.equal(bad.summary.ok, false);
    assert.equal(bad.summary.error, 'invalid');
    assert.equal(bad.summary.consumed, 2);
  });

  check('memory-anim widget mounts & unmounts across all 5 languages and modes', () => {
    const def = ctx.FIO.widgets['memory-anim'];
    assert.ok(def, 'memory-anim widget registered');
    const esc = ctx.FIO.esc;
    for (const lang of ['zh-CN', 'zh-TW', 'en', 'ja', 'de']) {
      ctx.FIO.lang = lang;
      for (const mode of pure.MODES) {
        const container = makeMockElement('div');
        const inst = def.mount(container, { mode }, {
          lang,
          reducedMotion: false,
          esc,
          highlight: (c) => esc(c),
          codeBlock: ctx.FIO.codeBlock,
          cssVar: () => '',
          t: (dict) => Object.assign({}, dict.en || {}, dict[lang] || {})
        });
        assert.ok(container.children.length > 0, `mounted ${mode} in ${lang}`);
        if (inst && typeof inst.destroy === 'function') inst.destroy();
      }
    }
  });

  check('Interactive DOM mode switching, atomic toggle, and timeline stepping', () => {
    const def = ctx.FIO.widgets['memory-anim'];
    const esc = ctx.FIO.esc;
    ctx.FIO.lang = 'en';
    const container = makeMockElement('div');
    const inst = def.mount(container, { mode: 'print-buffered', value: 'ABCDEFGH', bufSize: 4 }, {
      lang: 'en',
      reducedMotion: true,
      esc,
      highlight: (c) => esc(c),
      codeBlock: ctx.FIO.codeBlock,
      cssVar: () => '',
      t: (dict) => Object.assign({}, dict.en || {})
    });
    const stepBtn = container.querySelector('.anim-step');
    assert.ok(stepBtn, 'timeline step button rendered');
    stepBtn.dispatchEvent({ type: 'click' });
    const rprintBtn = container.querySelector('button[data-m="rprint"]');
    assert.ok(rprintBtn, 'rprint mode button rendered');
    rprintBtn.dispatchEvent({ type: 'click' });
    const atomicBtn = container.querySelector('.w-mem-atomic');
    assert.equal(atomicBtn.getAttribute('aria-pressed'), 'true');
    atomicBtn.dispatchEvent({ type: 'click' });
    assert.equal(atomicBtn.getAttribute('aria-pressed'), 'false');
    if (inst && typeof inst.destroy === 'function') inst.destroy();
  });

  check('Anchor coordinates in memory-anim: P end/cur, R end(-4), R cur forced, R end(+1) error', () => {
    const pEnd = pure.buildMemoryAnimSteps({ mode: 'pprint', value: 'END', anchor: 'end', offset: -4 });
    assert.equal(pEnd.summary.ok, true);
    assert.equal(pEnd.summary.endOffset, 15); // 16 + (-4) = 12, + 3 = 15
    assert.ok(pure.buildCppSnippet({ mode: 'pprint', value: 'END', anchor: 'end', offset: -4 }).includes('mnp::end(-4)'));
    assert.equal(pEnd.steps[0].detailParams.abs, 12);

    const pCur = pure.buildMemoryAnimSteps({ mode: 'pprint', value: 'CUR', anchor: 'cur', offset: -2 });
    assert.equal(pCur.summary.ok, true);
    assert.equal(pCur.steps[0].fileOffset, 2); // sigma=4 + (-2)
    assert.equal(pCur.summary.endOffset, 5);
    assert.ok(pure.buildCppSnippet({ mode: 'pprint', value: 'CUR', anchor: 'cur', offset: -2 }).includes('mnp::cur(-2)'));

    const rNorm = pure.normalizeConfig({ mode: 'rprint', anchor: 'cur', offset: 2 });
    assert.equal(rNorm.anchor, 'beg');

    const rEndOk = pure.buildMemoryAnimSteps({ mode: 'rprint', value: 'TAIL', bufSize: 16, anchor: 'end', offset: -4 });
    assert.equal(rEndOk.summary.ok, true);
    assert.equal(rEndOk.steps[0].detailParams.abs, 12);
    assert.equal(rEndOk.summary.endOffset, 16);

    const rEndBad = pure.buildMemoryAnimSteps({ mode: 'rprint', value: 'X', bufSize: 16, anchor: 'end', offset: 1 });
    assert.equal(rEndBad.summary.ok, false);
    assert.equal(rEndBad.summary.error, 'end_pos');
    assert.equal(rEndBad.summary.dirtyBytes, 0);
  });

  check('Anchor UI selector disables cur on rprint and re-enables on pprint', () => {
    const def = ctx.FIO.widgets['memory-anim'];
    const esc = ctx.FIO.esc;
    ctx.FIO.lang = 'en';
    const container = makeMockElement('div');
    const inst = def.mount(container, { mode: 'pprint', value: 'XY', anchor: 'cur', offset: -1 }, {
      lang: 'en', reducedMotion: true, esc, highlight: (c) => esc(c),
      codeBlock: ctx.FIO.codeBlock, cssVar: () => '', t: (dict) => Object.assign({}, dict.en || {})
    });
    const ancSel = container.querySelector('.w-mem-anc');
    assert.ok(ancSel, 'memory-anim anchor selector rendered');
    assert.equal(ancSel.value, 'cur');
    const curOpt = ancSel.querySelector('option[value="cur"]');
    assert.equal(curOpt.disabled, false);

    const rBtn = container.querySelector('button[data-m="rprint"]');
    rBtn.dispatchEvent({ type: 'click' });
    assert.equal(curOpt.disabled, true);
    assert.equal(ancSel.value, 'beg');
    if (inst && typeof inst.destroy === 'function') inst.destroy();
  });

  console.log(`PASS ${passed}`);
}

run();
