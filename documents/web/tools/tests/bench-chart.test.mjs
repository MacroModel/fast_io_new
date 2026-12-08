#!/usr/bin/env node
/**
 * Unit and DOM-smoke tests for the bench-chart widget (`assets/js/widgets/bench-chart.js`).
 * Tests synthetic fixtures, real generated `data/bench.js`, linear/log toggle,
 * `group: "*"` tabs, missing-data graceful fallback, and unmount/destroy behavior.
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
      else if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[camel] = String(v);
      }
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
      for (const fn of [...(listeners.get(ev.type) || [])]) fn(ev);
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

function createSandbox(opts = {}) {
  const document = {
    createElement: (tag) => makeMockElement(tag),
    createElementNS: (ns, tag) => { const el = makeMockElement(tag); el.namespaceURI = ns; return el; },
    createTextNode: (txt) => ({ nodeType: 3, textContent: String(txt), children: [] }),
    documentElement: makeMockElement('html')
  };
  const sandbox = {
    console, Math, Number, String, Boolean, Array, Object, Map, Set, JSON, Date, RegExp, Error, Promise,
    parseInt, parseFloat, isNaN, isFinite, document, setTimeout, clearTimeout
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.FIO = {
    lang: 'en',
    data: {},
    widgets: {},
    widget(name, def) { sandbox.FIO.widgets[name] = def; },
    t: (k) => (k === 'widgetUnavailable' ? 'Interactive widget unavailable:' : k),
    tr: (obj, l) => (typeof obj === 'string' ? obj : (obj && (obj[l || sandbox.FIO.lang] || obj.en)) || ''),
    esc: (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    require: opts.require || undefined
  };
  return vm.createContext(sandbox);
}

function loadScript(ctx, relPath) {
  const full = path.join(WEB_ROOT, relPath);
  const src = fs.readFileSync(full, 'utf8');
  vm.runInContext(src, ctx, { filename: full });
}

const SYNTHETIC_FIXTURE = {
  commit: 'abcdef1234567890abcdef1234567890abcdef12',
  dirty: true,
  date: '2026-12-07',
  host: {
    cpu: 'Synthetic Test CPU @ 4.0GHz',
    kernel: '6.17.0-generic',
    libc: 'glibc 2.43',
    compiler: 'g++ 15.2.0'
  },
  method: {
    rounds: 15,
    warmup: 1,
    pin: 'taskset -c 2',
    flags: '-std=c++26 -O3 -march=native -pthread'
  },
  groups: [
    {
      id: 'print-int',
      title: {
        en: 'Synthetic Print Int',
        'zh-CN': '合成整数输出',
        'zh-TW': '合成整數輸出至檔案',
        ja: '合成整数出力',
        de: 'Synthetische Ganzzahlausgabe'
      },
      unit: 'ns/op',
      lowerIsBetter: true,
      workload: {
        en: 'Write 10M integers.',
        'zh-CN': '写入千万整数。',
        'zh-TW': '寫入一千萬個整數至記憶體檔案。',
        ja: '1000万整数を出力。',
        de: '10M Ganzzahlen schreiben.'
      },
      cases: [
        { label: 'fast_io::obuf_file + io::println', lib: 'fast_io', p25: 5.8, median: 6.0, p75: 6.3 },
        { label: 'std::fprintf', lib: 'stdio', p25: 35.0, median: 36.0, p75: 37.2 }
      ]
    },
    {
      id: 'file-copy',
      title: {
        en: 'Synthetic File Copy',
        'zh-CN': '合成文件拷贝',
        'zh-TW': '合成檔案複製效能',
        ja: '合成ファイルコピー',
        de: 'Synthetische Dateikopie'
      },
      unit: 'GiB/s',
      lowerIsBetter: false,
      workload: {
        en: 'Copy 256 MiB file.',
        'zh-CN': '拷贝 256 MiB 文件。',
        'zh-TW': '複製 256 MiB 檔案並驗證位元組雜湊。',
        ja: '256 MiB ファイルをコピー。',
        de: '256 MiB Datei kopieren.'
      },
      cases: [
        { label: 'fast_io::io::transmit', lib: 'fast_io', p25: 2.2, median: 2.4, p75: 2.5 },
        { label: 'POSIX read/write', lib: 'posix', p25: 1.9, median: 2.0, p75: 2.1 }
      ]
    }
  ]
};

async function run() {
  let passed = 0;
  function check(name, fn) {
    fn();
    passed++;
    console.log('  OK  ' + name);
  }
  async function checkAsync(name, fn) {
    await fn();
    passed++;
    console.log('  OK  ' + name);
  }

  // 1. Pure helpers & synthetic fixture tests
  {
    const ctx = createSandbox();
    loadScript(ctx, 'assets/js/widgets/bench-chart.js');
    const pure = ctx.FIO_BENCH_CHART_PURE;
    const w = ctx.FIO.widgets['bench-chart'];
    assert.ok(pure, 'FIO_BENCH_CHART_PURE exported');
    assert.ok(w && typeof w.mount === 'function' && typeof w.unmount === 'function', 'bench-chart registered with mount & unmount');

    check('pure computeScale linear & log plus computeRatio', () => {
      const cases = SYNTHETIC_FIXTURE.groups[0].cases;
      const base = pure.pickFastIoBaseline(cases, true);
      assert.equal(base.lib, 'fast_io');
      assert.equal(pure.computeRatio(36.0, base.median, true), 6.0);

      const lin = pure.computeScale(cases, 'linear');
      assert.equal(lin.dMin, 0);
      assert.ok(lin.frac(6.0) < lin.frac(36.0));
      assert.ok(lin.frac(37.2) <= 1);

      const log = pure.computeScale(cases, 'log');
      assert.ok(log.dMin > 0);
      assert.ok(log.frac(6.0) < log.frac(36.0));
      assert.ok(log.frac(6.0) > 0 && log.frac(37.2) <= 1);

      const copyBase = pure.pickFastIoBaseline(SYNTHETIC_FIXTURE.groups[1].cases, false);
      assert.equal(copyBase.median, 2.4);
      assert.ok(Math.abs(pure.computeRatio(2.0, copyBase.median, false) - (2.0 / 2.4)) < 1e-9);
    });

    check('synthetic fixture mounts single group across all 5 languages + scale toggle + table + caption', () => {
      ctx.FIO.data.bench = SYNTHETIC_FIXTURE;
      for (const lang of ['en', 'zh-CN', 'zh-TW', 'ja', 'de']) {
        ctx.FIO.lang = lang;
        const host = makeMockElement('div');
        const inst = w.mount(host, { group: 'print-int' }, {
          lang,
          esc: ctx.FIO.esc,
          tr: (obj) => ctx.FIO.tr(obj, lang),
          ui: ctx.FIO.t
        });
        assert.ok(host.innerHTML.includes('<svg '), `${lang}: SVG missing`);
        assert.ok(host.innerHTML.includes('w-bench-chart-whisker'), `${lang}: whiskers missing`);
        assert.ok(host.innerHTML.includes('w-bench-chart-bar is-fastio'), `${lang}: fast_io highlight missing`);
        assert.ok(host.innerHTML.includes('6.00×'), `${lang}: ratio missing`);
        assert.ok(host.innerHTML.includes('abcdef12+dirty'), `${lang}: short commit +dirty missing`);
        assert.ok(host.innerHTML.includes('Synthetic Test CPU @ 4.0GHz'), `${lang}: CPU missing`);
        assert.ok(host.innerHTML.includes('g++ 15.2.0'), `${lang}: compiler missing`);
        assert.ok(host.innerHTML.includes('<table class="w-bench-chart-table">'), `${lang}: fallback table missing`);

        const logBtn = host.querySelector('[data-scale="log"]');
        const linBtn = host.querySelector('[data-scale="linear"]');
        assert.ok(logBtn && linBtn, 'scale buttons missing');
        assert.equal(linBtn.getAttribute('aria-pressed'), 'true');
        assert.equal(logBtn.getAttribute('aria-pressed'), 'false');

        logBtn.dispatchEvent({ type: 'click', target: logBtn });
        const logBtnAfter = host.querySelector('[data-scale="log"]');
        assert.equal(logBtnAfter.getAttribute('aria-pressed'), 'true', 'log toggle should update aria-pressed');
        assert.ok(host.innerHTML.includes('(' + pure.I18N[lang].log + ')'), 'SVG axis should reflect log scale');

        inst.destroy();
        assert.equal(host.innerHTML, '', 'destroy clears host');
      }
    });

    check('group: "*" renders tabs, switches group cleanly, and widget.unmount clears DOM', () => {
      ctx.FIO.data.bench = SYNTHETIC_FIXTURE;
      const host = makeMockElement('div');
      w.mount(host, { group: '*' });
      const tabs = host.querySelectorAll('.w-bench-chart-tab');
      assert.equal(tabs.length, 2, 'should render 2 group tabs');
      assert.equal(tabs[0].getAttribute('aria-selected'), 'true');
      assert.ok(host.innerHTML.includes('fast_io::obuf_file + io::println'));

      tabs[1].dispatchEvent({ type: 'click', target: tabs[1] });
      const tabsAfter = host.querySelectorAll('.w-bench-chart-tab');
      assert.equal(tabsAfter[1].getAttribute('aria-selected'), 'true');
      assert.ok(host.innerHTML.includes('fast_io::io::transmit'));
      assert.ok(host.innerHTML.includes('GiB/s'));

      w.unmount(host);
      assert.equal(host.innerHTML, '', 'unmount(host) clears DOM');
    });
  }

  // 2. Missing data & FIO.require graceful fallback tests
  {
    check('missing data without FIO.require renders widgetUnavailable gracefully without throwing', () => {
      const ctx = createSandbox();
      loadScript(ctx, 'assets/js/widgets/bench-chart.js');
      const host = makeMockElement('div');
      const inst = ctx.FIO.widgets['bench-chart'].mount(host, { group: 'print-int' });
      assert.ok(host.innerHTML.includes('Interactive widget unavailable:'), 'should show widgetUnavailable');
      inst.destroy();
    });

    await checkAsync('missing data when FIO.require rejects renders widgetUnavailable gracefully without throwing', async () => {
      const ctx = createSandbox({
        require: () => Promise.reject(new Error('network/file missing'))
      });
      loadScript(ctx, 'assets/js/widgets/bench-chart.js');
      const host = makeMockElement('div');
      ctx.FIO.widgets['bench-chart'].mount(host, { group: 'print-int' });
      await new Promise((r) => setTimeout(r, 10));
      assert.ok(host.innerHTML.includes('Interactive widget unavailable:'), 'should fall back gracefully on reject');
    });

    await checkAsync('async FIO.require resolves and renders chart, and destroy before resolve prevents late render', async () => {
      let resolveReq;
      const ctx = createSandbox({
        require: () => new Promise((res) => { resolveReq = res; })
      });
      loadScript(ctx, 'assets/js/widgets/bench-chart.js');
      const host = makeMockElement('div');
      const inst = ctx.FIO.widgets['bench-chart'].mount(host, { group: 'print-int' });
      assert.ok(host.innerHTML.includes('w-bench-chart-loading'));
      inst.destroy();
      ctx.FIO.data.bench = SYNTHETIC_FIXTURE;
      resolveReq();
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(host.innerHTML, '', 'destroyed widget must stay empty after late resolve');
    });
  }

  // 3. Real generated documents/web/data/bench.js integration test
  {
    const benchJsPath = path.join(WEB_ROOT, 'data/bench.js');
    assert.ok(fs.existsSync(benchJsPath), 'generated data/bench.js must exist');
    const ctx = createSandbox();
    loadScript(ctx, 'data/bench.js');
    loadScript(ctx, 'assets/js/widgets/bench-chart.js');

    check('real data/bench.js contains all 6 required groups with valid p25 <= median <= p75', () => {
      const b = ctx.FIO.data.bench;
      assert.ok(b && b.commit && b.host && b.host.cpu && b.host.compiler);
      assert.equal(b.method.rounds, 15);
      assert.equal(b.method.warmup, 1);
      const expectedIds = ['print-int', 'int-to-string', 'float-shortest', 'scan-int', 'file-copy', 'pwrite-records'];
      assert.deepEqual(b.groups.map((g) => g.id), expectedIds);
      for (const g of b.groups) {
        assert.ok(g.cases.length >= 2, `${g.id} has >= 2 cases`);
        for (const lang of ['zh-CN', 'zh-TW', 'en', 'ja', 'de']) {
          assert.ok(g.title[lang] && g.workload[lang], `${g.id} missing ${lang} localization`);
        }
        for (const c of g.cases) {
          assert.ok(Number.isFinite(c.p25) && Number.isFinite(c.median) && Number.isFinite(c.p75));
          assert.ok(c.p25 > 0 && c.p25 <= c.median && c.median <= c.p75, `${g.id}/${c.label} quartiles invalid`);
        }
      }
      assert.equal(b.groups.find((g) => g.id === 'file-copy').lowerIsBetter, false);
      assert.equal(b.groups.find((g) => g.id === 'file-copy').unit, 'GiB/s');
    });

    check('bench-chart mounts real data/bench.js with group: "*" and navigates all 6 tabs', () => {
      const host = makeMockElement('div');
      const inst = ctx.FIO.widgets['bench-chart'].mount(host, { group: '*' });
      const tabs = host.querySelectorAll('.w-bench-chart-tab');
      assert.equal(tabs.length, 6);
      for (let i = 0; i < tabs.length; i++) {
        const curTabs = host.querySelectorAll('.w-bench-chart-tab');
        curTabs[i].dispatchEvent({ type: 'click', target: curTabs[i] });
        assert.ok(host.innerHTML.includes('<svg '), 'SVG rendered for tab ' + i);
        assert.ok(host.innerHTML.includes('<table class="w-bench-chart-table">'), 'table rendered for tab ' + i);
      }
      inst.destroy();
    });
  }

  console.log(`PASS ${passed}`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
