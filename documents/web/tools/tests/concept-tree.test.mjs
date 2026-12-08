#!/usr/bin/env node
/**
 * Unit and DOM-smoke tests for the Concept Tree Explorer widget.
 * Verifies real concepts.js + satisfaction.js integration in Node VM.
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
    console, Math, Number, String, Boolean, Array, Object, Map, Set, JSON, Date, RegExp, Error,
    parseInt, parseFloat, isNaN, isFinite, document, setTimeout, clearTimeout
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
    highlight(code) { return String(code); }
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
  loadScript(ctx, 'data/concepts.js');
  loadScript(ctx, 'data/satisfaction.js');
  loadScript(ctx, 'assets/js/widgets/concept-tree.js');

  const pure = ctx.FIO_CONCEPT_TREE_PURE;
  assert.ok(pure, 'FIO_CONCEPT_TREE_PURE exported');

  const w = ctx.FIO.widgets['concept-tree'];
  assert.ok(w, 'concept-tree widget registered');
  assert.deepEqual([...w.deps], ['data/concepts.js', 'data/satisfaction.js']);

  const conceptsData = ctx.FIO.data.concepts;
  const satData = ctx.FIO.data.satisfaction;
  assert.ok(conceptsData && conceptsData.nodes.length > 500, 'concepts.js loaded');
  assert.ok(satData && satData.concepts.length >= 25 && satData.types.length >= 25, 'satisfaction.js matrix >= 25x25');

  let passed = 0;
  function check(name, fn) {
    fn();
    passed++;
    console.log('  OK  ' + name);
  }

  const index = pure.buildIndex(conceptsData);

  check('buildIndex indexes hubs V/S/P/R and remaining layers plus refines edges', () => {
    assert.ok(index.hubOrder.includes('hub:V'));
    assert.ok(index.hubOrder.includes('hub:S'));
    assert.ok(index.hubOrder.includes('hub:P'));
    assert.ok(index.hubOrder.includes('hub:R'));
    assert.ok(index.hubOrder.includes('layer:tx'));
    const rsmIdx = index.byId['fast_io::io::region_size_measurable'];
    assert.equal(typeof rsmIdx, 'number');
    assert.ok(index.children[rsmIdx].length >= 4, 'region_size_measurable should have >=4 refined children');
  });

  check('buildHubForest builds S/V/P/R hubs and respects publicOnly toggle', () => {
    const forestS = pure.buildHubForest(index, { root: 'hub:S', publicOnly: true });
    assert.equal(forestS.length, 1);
    assert.equal(forestS[0].key, 'hub:S');
    const pubIds = new Set(forestS[0].children.map((c) => c.key));
    assert.ok(pubIds.has('fast_io::io::stream_output_device'), 'stream_output_device visible in hub:S when publicOnly=true');

    const forestSAll = pure.buildHubForest(index, { root: 'hub:S', publicOnly: false });
    assert.ok(forestSAll[0].descendants > forestS[0].descendants, 'publicOnly=false shows more internal concepts');

    const forestAll = pure.buildHubForest(index, { root: 'all', publicOnly: true });
    assert.ok(forestAll.length >= 10, 'all hubs includes V/S/P/R + layer hubs');
  });

  check('filterTree matches node.id, node.doc, and defensive node.s[lang] summaries', () => {
    const forestR = pure.buildHubForest(index, { root: 'hub:R', publicOnly: true });
    const filtered = pure.filterTree(forestR, 'contiguous_output_region', 'en');
    assert.equal(filtered.length, 1);
    const flat = [];
    const walk = (arr) => { for (const x of arr) { flat.push(x.key); walk(x.children); } };
    walk(filtered);
    assert.ok(flat.includes('fast_io::io::region_size_measurable'));
    assert.ok(flat.includes('fast_io::io::contiguous_output_region'));

    // Defensive localized summary `s` filtering
    const synth = [{
      key: 'fast_io::synth_test',
      idx: 0,
      isHub: false,
      node: { id: 'fast_io::synth_test', n: 'synth_test', l: 'value', v: 1, s: { en: 'synthetic', ja: '合成コンセプトテスト' } },
      children: [],
      descendants: 0
    }];
    const hitJa = pure.filterTree(synth, '合成コンセプト', 'ja');
    assert.equal(hitJa.length, 1);
  });

  check('getSatisfactionForConcept returns accurate verified matrix results', () => {
    const satStream = pure.getSatisfactionForConcept('fast_io::io::stream_output_device', satData);
    assert.equal(satStream.probed, true);
    const yesIds = new Set(satStream.satisfied.map((t) => t.id));
    assert.ok(yesIds.has('native_file'));
    assert.ok(yesIds.has('obuf_file'));
    assert.ok(!yesIds.has('ibuf_file'));

    const satReg = pure.getSatisfactionForConcept('fast_io::io::contiguous_output_region', satData);
    assert.equal(satReg.probed, true);
    const regYes = new Set(satReg.satisfied.map((t) => t.id));
    assert.ok(regYes.has('oregion_view'));
    assert.ok(regYes.has('ioregion_view'));
    assert.ok(!regYes.has('iregion_view'));

    const satRsv = pure.getSatisfactionForConcept('fast_io::reserve_printable', satData);
    assert.equal(satRsv.probed, true);
    const rsvYes = new Set(satRsv.satisfied.map((t) => t.id));
    assert.ok(rsvYes.has('int'));
    assert.ok(rsvYes.has('custom_reserve'));
    assert.ok(!rsvYes.has('custom_scatter'));
  });

  check('DOM mount, detail inspector, and satisfaction tab work across 5 languages', () => {
    for (const lang of ['en', 'zh-CN', 'zh-TW', 'ja', 'de']) {
      const host = makeMockElement('div');
      w.mount(
        host,
        { root: 'hub:R', expandDepth: 3, publicOnly: true },
        {
          lang,
          esc: ctx.FIO.esc,
          t: ctx.FIO.t,
          highlight: ctx.FIO.highlight
        }
      );
      const treePane = host.querySelector('[data-role="tree-pane"]');
      const detailPane = host.querySelector('[data-role="detail-pane"]');
      assert.ok(treePane && treePane.innerHTML.includes('fast_io::io::region_size_measurable'), `${lang} region root missing`);
      const satTab = detailPane.querySelector('[data-tab="sat"]');
      assert.ok(satTab, 'satisfaction tab button missing');
      host.dispatchEvent({ type: 'click', target: satTab });
      assert.ok(detailPane.innerHTML.includes('oregion_view'), `${lang} satisfied type oregion_view missing in tab`);
    }
  });

  console.log(`PASS ${passed}`);
}

run();
