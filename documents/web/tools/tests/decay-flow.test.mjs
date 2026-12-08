#!/usr/bin/env node
/**
 * Standalone VM + DOM-mock test suite for decay-flow widget.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(__dirname, '../..');
const REPO_ROOT = path.resolve(WEB_ROOT, '../..');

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
    hidden: false,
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
      ev = ev || {};
      ev.preventDefault = ev.preventDefault || (() => {});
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
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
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
    console, Math, Number, String, Boolean, Array, Object, Map, Set,
    JSON, Date, RegExp, Error, parseInt, parseFloat, isNaN, isFinite,
    document, setTimeout, clearTimeout,
    performance: { now: () => Date.now() },
    requestAnimationFrame: (cb) => setTimeout(() => cb(Date.now()), 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
    matchMedia: () => ({ matches: false, addEventListener() {} })
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.FIO = {
    REPO: 'https://github.com/MacroModel/fast_io_new/blob/next/',
    lang: 'en',
    widgets: {},
    widget(name, def) { sandbox.FIO.widgets[name] = def; },
    esc: (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    highlight: (code) => String(code),
    codeBlock(code) {
      const el = makeMockElement('div');
      el.textContent = code;
      const pre = makeMockElement('pre');
      String(code).split('\n').forEach((ln, i) => {
        const sp = makeMockElement('span');
        sp.className = 'ln';
        sp.dataset.n = String(i + 1);
        sp.textContent = ln;
        pre.appendChild(sp);
      });
      el.appendChild(pre);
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
  loadScript(ctx, 'assets/js/widgets/decay-flow.js');

  const pure = ctx.FIO_DECAY_FLOW_PURE;
  assert.ok(pure, 'FIO_DECAY_FLOW_PURE exported');

  let passed = 0;
  function check(name, fn) {
    fn();
    passed++;
  }

  check('obuf fast-path vs overflow-path transitions', () => {
    const fast = pure.evaluateDecayPath({ scenario: 'obuf', bufferFree: 16, payload: '42\n' });
    assert.equal(fast.pathKind, 'fast_path');
    assert.equal(fast.syscallsCount, 0);
    assert.equal(fast.hasBuffer, true);
    const fastSteps = pure.buildDecaySteps({ scenario: 'obuf', bufferFree: 16, payload: '42\n' });
    assert.equal(fastSteps.length, 6);
    assert.equal(fastSteps[3].id, 'fast_path');
    assert.equal(fastSteps[5].id, 'mem_commit');
    assert.equal(fastSteps[5].syscallFired, false);
    assert.ok(fastSteps[3].ptrs.curr > fastSteps[0].ptrs.curr);

    const over = pure.evaluateDecayPath({ scenario: 'obuf', bufferFree: 2, payload: 'Hello, pointer!' });
    assert.equal(over.pathKind, 'overflow_path');
    assert.equal(over.syscallsCount, 1);
    const overSteps = pure.buildDecaySteps({ scenario: 'obuf', bufferFree: 2, payload: 'Hello, pointer!' });
    assert.equal(overSteps.length, 6);
    assert.equal(overSteps[3].id, 'overflow_path');
    assert.equal(overSteps[3].flushed, true);
    assert.equal(overSteps[5].id, 'os_syscall');
    assert.equal(overSteps[5].syscallFired, true);
  });

  check('c_file fast-path vs overflow-path and native direct syscall path', () => {
    const cFast = pure.evaluateDecayPath({ scenario: 'c_file', bufferFree: 10, payload: '123' });
    assert.equal(cFast.pathKind, 'fast_path');
    assert.equal(cFast.syscallsCount, 0);

    const cOver = pure.evaluateDecayPath({ scenario: 'c_file', bufferFree: 2, payload: '123456' });
    assert.equal(cOver.pathKind, 'overflow_path');
    assert.equal(cOver.syscallsCount, 1);

    const nat = pure.evaluateDecayPath({ scenario: 'native', payload: 'xyz' });
    assert.equal(nat.pathKind, 'unbuffered_direct');
    assert.equal(nat.hasBuffer, false);
    assert.equal(nat.syscallsCount, 1);
    const natSteps = pure.buildDecaySteps({ scenario: 'native', payload: 'xyz' });
    assert.equal(natSteps[5].syscallFired, true);
  });

  check('region zero-syscall path and to_string strlike path', () => {
    const reg = pure.evaluateDecayPath({ scenario: 'region', payload: 'abc' });
    assert.equal(reg.isRegionZeroSyscall, true);
    assert.equal(reg.pathKind, 'region_zero_syscall');
    assert.equal(reg.syscallsCount, 0);
    const regSteps = pure.buildDecaySteps({ scenario: 'region', payload: 'abc' });
    assert.ok(regSteps.every((s) => s.syscallFired === false && s.activeLayer === null));

    const str = pure.evaluateDecayPath({ scenario: 'to_string', bufferFree: 1, payload: 'grow_str' });
    assert.equal(str.pathKind, 'overflow_path');
    assert.equal(str.syscallsCount, 0);
  });

  check('all cited header paths exist in include/ with valid line numbers', () => {
    for (const sc of pure.SCENARIOS) {
      for (const free of [2, 24]) {
        const steps = pure.buildDecaySteps({ scenario: sc, bufferFree: free, payload: 'fast_io' });
        for (const st of steps) {
          assert.ok(st.file && st.line > 0, 'citation present on ' + sc + ':' + st.id);
          assert.ok(fs.existsSync(path.join(REPO_ROOT, st.file)), 'header exists: ' + st.file);
        }
      }
    }
  });

  check('decay-flow mounts and steps cleanly in Node DOM mock across all 5 languages', () => {
    const def = ctx.FIO.widgets['decay-flow'];
    assert.ok(def && def.deps.includes('assets/js/anim-kit.js'));
    const esc = ctx.FIO.esc;
    for (const lang of ['zh-CN', 'zh-TW', 'en', 'ja', 'de']) {
      ctx.FIO.lang = lang;
      const el = makeMockElement('div');
      const inst = def.mount(el, { scenario: 'obuf', bufferFree: 16 }, {
        lang,
        reducedMotion: false,
        el,
        esc,
        highlight: (c) => esc(c),
        codeBlock: ctx.FIO.codeBlock,
        cssVar: () => '',
        t: (dict) => Object.assign({}, dict.en || {}, dict[lang] || {})
      });
      assert.ok(el.querySelectorAll('.w-df-layer').length === 6);
      assert.ok(el.querySelector('.w-df-code-host').children.length > 0);
      /* Trigger step button & scenario switch */
      el.querySelector('.anim-step').dispatchEvent({ type: 'click' });
      const regBtn = el.querySelectorAll('.w-df-scen').find((b) => b.dataset.sc === 'region');
      regBtn.dispatchEvent({ type: 'click' });
      assert.ok(el.querySelector('.w-df-sys-badge').className.includes('ok'));
      inst.destroy();
    }
  });

  console.log(`PASS ${passed} (scenarios=${pure.SCENARIOS.length}, layers=${pure.FILE_LAYERS.length})`);
}

run();
