#!/usr/bin/env node
/**
 * Standalone VM + DOM-mock test suite for concept-network widget.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(__dirname, '../..');

function makeMock2dCtx() {
  return {
    save() {}, restore() {}, setTransform() {}, clearRect() {},
    translate() {}, scale() {}, beginPath() {}, closePath() {},
    moveTo() {}, lineTo() {}, arc() {}, stroke() {}, fill() {},
    setLineDash() {}, fillText() {},
    fillStyle: '', strokeStyle: '', lineWidth: 1, globalAlpha: 1,
    font: '', textAlign: '', textBaseline: ''
  };
}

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
    width: 640,
    height: 480,
    style: { setProperty() {}, removeProperty() {} },
    dataset: {},
    attributes: new Map(),
    children,
    parentNode: null,
    _text: '',
    _innerHTML: '',
    getContext(kind) {
      return kind === '2d' ? makeMock2dCtx() : null;
    },
    setAttribute(k, v) {
      this.attributes.set(k, String(v));
      if (k === 'class') this.className = String(v);
      else if (k === 'id') this.id = String(v);
      else if (k === 'hidden') this.hidden = true;
    },
    getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; },
    removeAttribute(k) { this.attributes.delete(k); if (k === 'hidden') this.hidden = false; },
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
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    },
    querySelectorAll(sel) {
      const matchesPart = (ch, part) => {
        if (!part || part === '*') return true;
        const m = part.match(/^([a-zA-Z0-9_-]+)?(?:\.([a-zA-Z0-9_-]+))?(?:#([a-zA-Z0-9_-]+))?(?:\[([a-zA-Z0-9_:-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\])?$/);
        if (!m) return false;
        if (m[1] && ch.tagName.toLowerCase() !== m[1].toLowerCase()) return false;
        if (m[2] && !String(ch.className || '').split(/\s+/).includes(m[2])) return false;
        if (m[3] && ch.id !== m[3]) return false;
        if (m[4]) {
          const got = ch.getAttribute(m[4]);
          if (got === null) return false;
          const exp = m[5] !== undefined ? m[5] : (m[6] !== undefined ? m[6] : m[7]);
          if (exp !== undefined && got !== exp) return false;
        }
        return true;
      };
      const matchesChain = (ch, chain) => {
        const parts = chain.trim().split(/\s+/);
        if (parts.length === 1) return matchesPart(ch, parts[0]);
        if (!matchesPart(ch, parts[parts.length - 1])) return false;
        let cur = ch.parentNode;
        for (let i = parts.length - 2; i >= 0; i--) {
          while (cur && !matchesPart(cur, parts[i])) cur = cur.parentNode;
          if (!cur) return false;
          cur = cur.parentNode;
        }
        return true;
      };
      const selectors = String(sel).split(',').map((s) => s.trim()).filter(Boolean);
      const out = [];
      const visit = (node) => {
        for (const ch of node.children || []) {
          if (selectors.some((s) => matchesChain(ch, s))) out.push(ch);
          visit(ch);
        }
      };
      visit(this);
      return out;
    },
    getBoundingClientRect() { return { left: 0, top: 0, width: 720, height: 520 }; },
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
          else if (k === 'hidden') node.hidden = true;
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

  const memStore = new Map();
  const sandbox = {
    console, Math, Number, String, Boolean, Array, Object, BigInt, Map, Set,
    Uint8Array, Uint16Array, Int32Array, Uint32Array, Float64Array,
    JSON, Date, RegExp, Error, parseInt, parseFloat, isNaN, isFinite,
    document, setTimeout, clearTimeout,
    localStorage: {
      getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
      setItem: (k, v) => memStore.set(k, String(v))
    },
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
    data: {},
    widgets: {},
    widget(name, def) { sandbox.FIO.widgets[name] = def; },
    esc: (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    highlight: (code) => String(code),
    codeBlock(code) { const el = makeMockElement('div'); el.textContent = code; return el; }
  };
  return vm.createContext(sandbox);
}

function loadScript(ctx, relPath) {
  const full = path.join(WEB_ROOT, relPath);
  vm.runInContext(fs.readFileSync(full, 'utf8'), ctx, { filename: full });
}

function run() {
  const ctx = createSandbox();
  loadScript(ctx, 'data/concepts.js');
  loadScript(ctx, 'assets/js/widgets/concept-network.js');

  const pure = ctx.FIO_CONCEPT_NETWORK_PURE;
  assert.ok(pure, 'FIO_CONCEPT_NETWORK_PURE exported');

  let passed = 0;
  function check(name, fn) {
    fn();
    passed++;
  }

  const rawData = ctx.FIO.data.concepts;
  assert.ok(rawData, 'FIO.data.concepts loaded');

  check('buildGraph preserves ALL nodes and edges without dropping any', () => {
    const g = pure.buildGraph(rawData);
    assert.equal(g.nodes.length, rawData.nodes.length);
    assert.equal(g.edges.length, rawData.edges.length);
    assert.ok(g.nodes.length >= 1500, 'at least 1500 nodes');
    assert.ok(g.edges.length >= 2200, 'at least 2200 edges');
    assert.ok(rawData.stats.cpos >= 500, 'at least 500 cpos');
    assert.ok(rawData.stats.summaries >= 80, 'at least 80 i18n summaries');
    const cpoCount = g.nodes.filter((n) => n.k === 'cpo').length;
    assert.equal(cpoCount, rawData.stats.cpos);
    const detailsConcepts = g.nodes.filter((n) => n.k === 'concept' && n.isDetails).length;
    assert.equal(detailsConcepts, rawData.stats.details);
    const totalDetails = g.nodes.filter((n) => n.isDetails).length;
    assert.equal(totalDetails, rawData.nodes.filter((n) => n.v === 0).length);
  });

  check('neighbors k-hop BFS traversal (k=1..3) and edgeType filter', () => {
    const g = pure.buildGraph(rawData);
    const h1 = pure.neighbors(g, 'print', 1);
    const h2 = pure.neighbors(g, 'print', 2);
    const h3 = pure.neighbors(g, 'print', 3);
    assert.ok(h1.centerIdx >= 0);
    assert.equal(g.nodes[h1.centerIdx].id, 'op:print');
    assert.ok(h1.nodeSet.size > 1);
    assert.ok(h2.nodeSet.size >= h1.nodeSet.size);
    assert.ok(h3.nodeSet.size >= h2.nodeSet.size);

    const h1DomainOnly = pure.neighbors(g, 'op:print', 1, ['op_domain']);
    assert.ok(h1DomainOnly.nodeSet.size > 1);
    assert.ok(h1DomainOnly.outgoingByType.op_domain.length >= 5);
    assert.equal(h1DomainOnly.outgoingByType.refines, undefined);
  });

  check('filterNodes filters by layer, kind, publicOnly, and search query', () => {
    const g = pure.buildGraph(rawData);
    const all = pure.filterNodes(g, {});
    assert.equal(all.visibleCount, g.nodes.length);

    const pub = pure.filterNodes(g, { publicOnly: true });
    assert.ok(pub.visibleCount < g.nodes.length);
    assert.ok(pub.matchedIndices.every((i) => g.nodes[i].v === 1));

    const hubsOps = pure.filterNodes(g, { kinds: ['hub', 'op'] });
    assert.equal(hubsOps.visibleCount, 21);

    const regionLayer = pure.filterNodes(g, { layers: ['region'], kinds: ['concept'] });
    assert.ok(regionLayer.visibleCount >= 30);
    assert.ok(regionLayer.matchedIndices.every((i) => g.nodes[i].l === 'region'));

    const search = pure.filterNodes(g, { query: 'stream_output_device' });
    assert.ok(search.visibleCount >= 1);
    assert.ok(search.matchedIndices.some((i) => g.nodes[i].n === 'stream_output_device'));
  });

  check('Barnes-Hut layoutStep advances cleanly without NaN and spatialGrid hitTests', () => {
    const g = pure.buildGraph(rawData);
    const st = pure.createLayoutState(g, { seed: 42 });
    const qt = pure.buildQuadtree(st.x, st.y, st.mass, st.N);
    assert.ok(qt.mass > 0);
    let prevAlpha = st.alpha;
    for (let s = 0; s < 12; s++) {
      const res = pure.layoutStep(st, g);
      assert.ok(Number.isFinite(res.alpha) && Number.isFinite(res.maxDisp));
      assert.ok(res.alpha < prevAlpha);
      prevAlpha = res.alpha;
    }
    for (let i = 0; i < st.N; i++) {
      assert.ok(Number.isFinite(st.x[i]) && Number.isFinite(st.y[i]), 'finite coords at ' + i);
      assert.ok(Number.isFinite(st.vx[i]) && Number.isFinite(st.vy[i]), 'finite vel at ' + i);
    }
    const grid = pure.buildSpatialGrid(st.x, st.y, st.N, 34);
    const pIdx = pure.resolveNodeIndex(g, 'op:print');
    const hit = pure.hitTestGrid(grid, st.x, st.y, null, g, st.x[pIdx], st.y[pIdx], 1);
    assert.ok(hit >= 0);
  });

  check('concept-network mounts full & focused configs across all 5 languages', () => {
    const def = ctx.FIO.widgets['concept-network'];
    assert.ok(def && Array.isArray(def.deps) && def.deps.includes('data/concepts.js'));
    const esc = ctx.FIO.esc;
    for (const lang of ['zh-CN', 'zh-TW', 'en', 'ja', 'de']) {
      ctx.FIO.lang = lang;
      const mountCtx = (el) => ({
        lang,
        reducedMotion: true,
        el,
        esc,
        highlight: (c) => esc(c),
        codeBlock: ctx.FIO.codeBlock,
        cssVar: () => '',
        data: ctx.FIO.data,
        t: (dict) => Object.assign({}, dict.en || {}, dict[lang] || {})
      });
      const fullEl = makeMockElement('div');
      const fullInst = def.mount(fullEl, { height: 580 }, mountCtx(fullEl));
      assert.ok(fullEl.querySelector('.w-cn-canvas'));
      assert.ok(fullEl.querySelector('.w-cn-stats').textContent.includes(String(rawData.nodes.length)));
      fullInst.destroy();

      const focEl = makeMockElement('div');
      const focInst = def.mount(focEl, { focus: 'print', hops: 2, height: 440 }, mountCtx(focEl));
      assert.ok(focEl.querySelector('.w-cn-insp-name').textContent.includes('print') || focEl.querySelector('.w-cn-insp-body').innerHTML.includes('print'));
      assert.ok(focEl.querySelector('.w-cn-insp-body a.src'));
      focInst.destroy();
    }
  });

  console.log(`PASS ${passed} (nodes=${rawData.nodes.length}, edges=${rawData.edges.length}, summaries=${rawData.stats.summaries})`);
}

run();
