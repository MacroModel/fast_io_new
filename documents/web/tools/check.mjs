#!/usr/bin/env node
/* Validator for the fast_io web documentation.
   usage: node documents/web/tools/check.mjs [--strict]
   - loads manifest, every page, every widget and data file in a sandbox
   - checks: all 5 languages present, String.raw pitfalls, heading ids consistent across
     languages, internal links / anchors resolve, widget names exist, data-config JSON parses,
     lean theorem references exist, src links point to existing repo files, page size report. */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = path.resolve(WEB, '../..');
const LANGS = ['zh-CN', 'zh-TW', 'en', 'ja', 'de'];
const strict = process.argv.includes('--strict');
let errors = 0, warnings = 0;
const err = (m) => { errors++; console.log('\x1b[31mERROR\x1b[0m ' + m); };
const warn = (m) => { warnings++; console.log('\x1b[33mwarn \x1b[0m ' + m); };

const ctx = { FIO: { data: {}, pages: {}, widgets: {} }, console };
ctx.window = ctx;
ctx.FIO.page = (l, id, def) => { (ctx.FIO.pages[l] = ctx.FIO.pages[l] || {})[id] = def; };
ctx.FIO.widget = (n, def) => { ctx.FIO.widgets[n] = def; };
vm.createContext(ctx);
const run = (rel) => {
  const full = path.join(WEB, rel);
  try { vm.runInContext(fs.readFileSync(full, 'utf8'), ctx, { filename: rel }); return true; }
  catch (e) { err(rel + ': ' + e.message); return false; }
};

run('pages/manifest.js');
const manifest = ctx.FIO.manifest || [];
const ids = [];
for (const s of manifest) {
  if (s.part !== 'guide' && s.part !== 'dev') err('manifest section missing valid part (guide|dev): ' + s.id);
  for (const l of LANGS) if (!s.title || !s.title[l]) err('manifest section title missing ' + l + ' for ' + s.id);
  for (const p of s.pages) {
    if (ids.includes(p.id)) err('duplicate page id ' + p.id);
    ids.push(p.id);
    for (const l of LANGS) if (!p.title[l]) err('manifest title missing ' + l + ' for ' + p.id);
  }
}

/* data files */
for (const f of fs.existsSync(path.join(WEB, 'data')) ? fs.readdirSync(path.join(WEB, 'data')) : []) if (f.endsWith('.js')) run('data/' + f);

/* widgets */
const widgetFiles = fs.existsSync(path.join(WEB, 'assets/js/widgets')) ? fs.readdirSync(path.join(WEB, 'assets/js/widgets')).filter((f) => f.endsWith('.js')) : [];
const widgetNames = new Set(widgetFiles.map((f) => f.replace(/\.js$/, '')));
for (const f of widgetFiles) {
  const src = fs.readFileSync(path.join(WEB, 'assets/js/widgets', f), 'utf8');
  try { new vm.Script(src, { filename: f }); } catch (e) { err('widget syntax ' + f + ': ' + e.message); continue; }
  const name = f.replace(/\.js$/, '');
  if (!new RegExp("FIO\\.widget\\(\\s*['\"]" + name + "['\"]").test(src)) err('widget file ' + f + " does not register FIO.widget('" + name + "')");
  if (!fs.existsSync(path.join(WEB, 'assets/css/w-' + name + '.css'))) warn('no css for widget ' + name);
}

/* pages */
const sizes = {};
const headingIds = {};
const leanNames = new Set(((ctx.FIO.data.lean || {}).theorems || []).flatMap((t) => [t.name, t.short, t.name.split('.').pop()]));
for (const l of LANGS) {
  for (const id of ids) {
    const rel = 'pages/' + l + '/' + id + '.js';
    const full = path.join(WEB, rel);
    if (!fs.existsSync(full)) { err('missing page ' + rel); continue; }
    const src = fs.readFileSync(full, 'utf8');
    if (!run(rel)) continue;
    const def = (ctx.FIO.pages[l] || {})[id];
    if (!def) { err(rel + ' does not register FIO.page(' + JSON.stringify(l) + ', ' + JSON.stringify(id) + ')'); continue; }
    const html = def.html || '';
    sizes[id] = sizes[id] || {};
    sizes[id][l] = html.length;
    if (!def.title) err(rel + ' has no title');
    if (/translation pending|TODO|TBD|lorem ipsum/i.test(html)) err(rel + ' contains placeholder text');
    /* x-code blocks must be closed */
    const opens = (html.match(/<script type="text\/x-code"/g) || []).length;
    const closes = (html.match(/<\/script>/g) || []).length;
    if (opens !== closes) err(rel + ' unbalanced <script> code blocks (' + opens + ' vs ' + closes + ')');
    /* strip code blocks for further html checks */
    const prose = html.replace(/<script type="text\/x-code"[\s\S]*?<\/script>/g, '');
    const hids = [...prose.matchAll(/<h([23])\s[^>]*id="([^"]+)"/g)].map((m) => m[2]);
    const noId = [...prose.matchAll(/<h([23])(\s[^>]*)?>/g)].filter((m) => !/id="/.test(m[2] || ''));
    if (noId.length) warn(rel + ': ' + noId.length + ' h2/h3 without id');
    (headingIds[id] = headingIds[id] || {})[l] = hids;
    /* links */
    for (const m of prose.matchAll(/href="#\/([^"\/]+)(?:\/([^"]+))?"/g)) {
      if (!ids.includes(m[1])) err(rel + ': link to unknown page #/' + m[1]);
    }
    for (const m of prose.matchAll(/data-widget="([^"]+)"/g)) if (!widgetNames.has(m[1])) err(rel + ': unknown widget ' + m[1]);
    for (const m of prose.matchAll(/data-config='([^']*)'/g)) { try { JSON.parse(m[1]); } catch (e) { err(rel + ': bad data-config ' + m[1]); } }
    for (const m of prose.matchAll(/data-src="([^"]+)"/g)) {
      const p = m[1];
      if (!fs.existsSync(path.join(ROOT, p))) err(rel + ': data-src file does not exist: ' + p);
    }
    if (leanNames.size) for (const m of prose.matchAll(/data-thm="([^"]+)"/g)) if (!leanNames.has(m[1]) && !leanNames.has(m[1].split('.').pop())) err(rel + ': unknown Lean theorem ' + m[1]);
    else if (!leanNames.size && /data-thm=/.test(prose)) warn(rel + ': lean refs present but data/lean.js missing');
    if (/\$\{/.test(src.replace(/<script type="text\/x-code"[\s\S]*?<\/script>/g, ''))) warn(rel + ': contains ${ (template interpolation?)');
  }
}
/* anchor links: #/page/anchor must exist in target page (same language) */
for (const l of LANGS) for (const id of ids) {
  const def = (ctx.FIO.pages[l] || {})[id];
  if (!def) continue;
  const prose = (def.html || '').replace(/<script type="text\/x-code"[\s\S]*?<\/script>/g, '');
  for (const m of prose.matchAll(/href="#\/([^"\/]+)\/([^"]+)"/g)) {
    const t = (headingIds[m[1]] || {})[l] || [];
    const tdef = (ctx.FIO.pages[l] || {})[m[1]];
    const any = tdef && new RegExp('id="' + m[2].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"').test(tdef.html || '');
    if (!t.includes(m[2]) && !any) err('pages/' + l + '/' + id + '.js: anchor #/' + m[1] + '/' + m[2] + ' not found');
  }
}
/* heading ids consistent across languages */
for (const id of ids) {
  const h = headingIds[id] || {};
  const base = h.en || [];
  for (const l of LANGS) {
    if (!h[l]) continue;
    const missing = base.filter((x) => !h[l].includes(x));
    if (missing.length) warn(id + ' [' + l + '] heading ids differ from en: missing ' + missing.slice(0, 5).join(', '));
  }
}
/* size report */
const small = [];
for (const id of ids) for (const l of LANGS) {
  const n = (sizes[id] || {})[l] || 0;
  if (n && n < 6000) small.push(id + '[' + l + ']=' + n);
}
if (small.length) (strict ? err : warn)('short pages (<6 KB html): ' + small.join(' '));
let total = 0;
for (const id of ids) for (const l of LANGS) total += (sizes[id] || {})[l] || 0;
console.log('\npages: ' + ids.length + ' × ' + LANGS.length + ', widgets: ' + widgetNames.size + ', total html: ' + (total / 1024).toFixed(0) + ' KiB');
console.log(errors + ' error(s), ' + warnings + ' warning(s)');
process.exit(errors ? 1 : 0);
