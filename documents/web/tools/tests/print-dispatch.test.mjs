#!/usr/bin/env node
/**
 * Unit and DOM-smoke tests for the Print Dispatch Simulator widget.
 * Runs completely offline in Node VM without browser dependencies.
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
    createElementNS: (ns, tag) => { const el = makeMockElement(tag); el.namespaceURI = ns; return el; },
    createTextNode: (txt) => ({ nodeType: 3, textContent: String(txt), children: [] }),
    documentElement: makeMockElement('html')
  };
  const sandbox = {
    console, Math, Number, String, Boolean, Array, Object, BigInt, Map, Set,
    Uint8Array, JSON, Date, RegExp, Error, parseInt, parseFloat, isNaN, isFinite,
    document, setTimeout, clearTimeout, setInterval, clearInterval,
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
    data: {},
    widgets: {},
    widget(name, def) { sandbox.FIO.widgets[name] = def; },
    t: (k) => k,
    esc: (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    highlight(code) { return String(code); },
    codeBlock(code) { const e = makeMockElement('div'); e.textContent = code; return e; }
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
  loadScript(ctx, 'assets/js/widgets/print-dispatch.js');

  const pure = ctx.FIO_PRINT_DISPATCH_PURE;
  assert.ok(pure, 'FIO_PRINT_DISPATCH_PURE exported');
  assert.equal(typeof pure.classifyArg, 'function');
  assert.equal(typeof pure.planDispatch, 'function');

  // Assert dependency isolation: print-dispatch must NOT depend on concepts.js or satisfaction.js
  const w = ctx.FIO.widgets['print-dispatch'];
  assert.ok(w, 'print-dispatch widget registered');
  assert.deepEqual([...w.deps], ['assets/js/anim-kit.js']);

  let passed = 0;
  function check(name, fn) {
    fn();
    passed++;
    console.log('  OK  ' + name);
  }

  check('PRESETS cover required categories including raw char gate', () => {
    const ids = new Set(pure.PRESETS.map((p) => p.id));
    for (const req of ['str_lit', 'int', 'unsigned', 'int64', 'double', 'char_raw', 'string_view', 'os_c_str', 'mnp_hex', 'mnp_chvw', 'reserve_custom', 'scatter_custom', 'direct_custom', 'dyn_reserve_custom', 'context_custom', 'precise_custom']) {
      assert.ok(ids.has(req), `Missing preset ${req}`);
    }
    const raw = pure.classifyArg('char_raw');
    assert.equal(raw.valid, false);
    assert.equal(raw.category, 'error');
    const dbl = pure.classifyArg('double');
    assert.equal(dbl.reserveBound, 27);
    assert.equal(dbl.concept, 'reserve_printable');
  });

  check('obuf fast path when fused reserve fits inside free bytes', () => {
    // str_lit(5) + int(11) + mnp_hex(9) + reserve_custom(16) = 41B static reserve; emitted = "hello42ff#7" (11B)
    const pHit = pure.planDispatch({ args: ['str_lit', 'int', 'mnp_hex', 'reserve_custom'], device: 'obuf', free: 48 });
    assert.equal(pHit.status, 'ok');
    assert.equal(pHit.staticReserveSum, 41);
    assert.equal(pHit.emittedText, 'hello42ff#7');
    assert.equal(pHit.emittedBytes, 11);
    assert.equal(pHit.syscalls, 0);
    assert.equal(pHit.branchId, 'obuf_reserve_put_area_inplace');
    assert.equal(pHit.pointerDelta, 11);
  });

  check('obuf flush_prepare path when fused reserve exceeds free bytes', () => {
    const pMiss = pure.planDispatch({ args: ['str_lit', 'int', 'mnp_hex', 'reserve_custom'], device: 'obuf', free: 32 });
    assert.equal(pMiss.status, 'warn');
    assert.equal(pMiss.staticReserveSum, 41);
    assert.equal(pMiss.syscalls, 1);
    assert.equal(pMiss.branchId, 'obuf_minimum_size_flush_prepare');
  });

  check('native_file mixed scatter + reserve coalesce vs pure reserve stack fusion', () => {
    const pMixed = pure.planDispatch({ args: ['str_lit', 'int', 'string_view', 'os_c_str'], device: 'native', free: 0 });
    assert.equal(pMixed.status, 'ok');
    assert.equal(pMixed.branchId, 'native_scatters_reserve_coalesce');
    assert.equal(pMixed.syscalls, 1);
    assert.equal(pMixed.iovecCount, 4);
    assert.equal(pMixed.emittedText, 'hello42worldfast');

    const pScatterOnly = pure.planDispatch({ args: ['string_view', 'os_c_str', 'scatter_custom'], device: 'native', free: 0 });
    assert.equal(pScatterOnly.branchId, 'native_scatter_coalesce_write');
    assert.equal(pScatterOnly.syscalls, 1);

    const pPureReserve = pure.planDispatch({ args: ['int', 'mnp_hex', 'reserve_custom'], device: 'native', free: 0 });
    assert.equal(pPureReserve.branchId, 'native_fused_reserve_write');
    assert.equal(pPureReserve.syscalls, 1);
  });

  check('region (oregion_view) direct, cold bounded sink, and overflow throw', () => {
    const pDirect = pure.planDispatch({ args: ['str_lit', 'mnp_chvw'], device: 'region', free: 16 });
    assert.equal(pDirect.status, 'ok');
    assert.equal(pDirect.branchId, 'region_direct_contiguous');

    // int reserve bound is 11, emitted "42" is 2 bytes; with free=6 worst-case triggers cold bounded sink -> succeeds
    const pCold = pure.planDispatch({ args: ['int'], device: 'region', free: 6 });
    assert.equal(pCold.status, 'warn');
    assert.equal(pCold.branchId, 'region_bounded_sink_cold');

    // emitted "hello42" = 7 bytes > free=4 -> throws parse_code::overflow
    const pOver = pure.planDispatch({ args: ['str_lit', 'int'], device: 'region', free: 4 });
    assert.equal(pOver.status, 'error');
    assert.equal(pOver.branchId, 'region_overflow_throw');
  });

  check('to<std::string> fast concat vs multi-arg inplace_to & raw char gate', () => {
    const pFast = pure.planDispatch({ args: ['mnp_hex'], device: 'to_string', free: 0 });
    assert.equal(pFast.status, 'ok');
    assert.equal(pFast.branchId, 'to_string_concat_fast_path');

    const pMulti = pure.planDispatch({ args: ['str_lit', 'int'], device: 'to_string', free: 0 });
    assert.equal(pMulti.status, 'ok');
    assert.equal(pMulti.branchId, 'to_string_inplace_scan');

    const pErr = pure.planDispatch({ args: ['str_lit', 'char_raw'], device: 'obuf', free: 64 });
    assert.equal(pErr.status, 'error');
    assert.equal(pErr.branchId, 'compile_time_raw_arg_reject');
  });

  check('DOM mount & interaction works across all 5 languages', () => {
    for (const lang of ['en', 'zh-CN', 'zh-TW', 'ja', 'de']) {
      const host = makeMockElement('div');
      const cleanup = w.mount(
        host,
        { args: ['str_lit', 'int', 'mnp_hex', 'reserve_custom'], device: 'obuf', free: 64 },
        {
          lang,
          reducedMotion: true,
          esc: ctx.FIO.esc,
          t: ctx.FIO.t,
          highlight: ctx.FIO.highlight,
          codeBlock: ctx.FIO.codeBlock
        }
      );
      const rightBadge = host.querySelector('[data-role="right-badge"]');
      const rightBody = host.querySelector('[data-role="right-body"]');
      assert.ok(rightBody && rightBody.innerHTML.includes('hello42ff#7'), `${lang} emitted output missing`);
      // Simulate switching device button to native
      const natBtn = host.querySelector('[data-dev="native"]');
      assert.ok(natBtn, 'native device button missing');
      host.dispatchEvent({ type: 'click', target: natBtn });
      assert.ok(rightBadge && rightBadge.textContent.includes('native_file'), `${lang} failed to switch badge to native_file`);
      assert.ok(rightBody.innerHTML.includes('8136'), `${lang} failed to switch branch to mixed scatters_reserve`);
      // Simulate adding scatter_custom preset
      const addBtn = host.querySelector('[data-add="scatter_custom"]');
      assert.ok(addBtn, 'add preset button missing');
      host.dispatchEvent({ type: 'click', target: addBtn });
      assert.ok(rightBody.innerHTML.includes('[vec]'), `${lang} failed to append preset`);
      if (typeof cleanup === 'function') cleanup();
    }
  });

  console.log(`PASS ${passed}`);
}

run();
