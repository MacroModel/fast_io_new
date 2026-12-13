#!/usr/bin/env node
/* gen-concepts.mjs — extracts the complete concept / CPO network of fast_io.

   usage: node documents/web/tools/gen-concepts.mjs [--quiet]

   Scans every header under include/ (current working tree), finds every
   `template<...> concept NAME = ...;` definition and emits
   documents/web/data/concepts.js  (FIO.data.concepts = {...}).

   Per concept: name, qualified namespace (namespace / inline namespace nesting,
   incl. details), file, line, template parameter list, full body text,
   visibility (public | details), layer, doc comment (@brief).
   Edges (from tokenized template heads + bodies):
     uses          concept -> concept referenced anywhere in the definition
     refines       concept -> concept appearing as a top-level conjunct (or as a
                   constrained template parameter)
     requires_cpo  concept -> CPO / free function called inside the definition
     op_domain     operation morphism (print/scan/transmit/to) -> concepts of its domain,
                   domain hub (V / S) -> operation
     layer         layer hub -> root concepts of that layer
   Hand-written 5-language summaries are merged from data/concepts.i18n.json.
   No dependencies; re-run whenever the headers change. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = path.resolve(WEB, '../..');
const INC = path.join(ROOT, 'include');
const quiet = process.argv.includes('--quiet');
const log = (...a) => { if (!quiet) console.log(...a); };

/* ------------------------------------------------------------ file walk */
function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(h|hpp|hh|ixx|cppm)$/.test(e.name)) out.push(p);
  }
  return out;
}
const files = walk(INC, []).sort();

/* --------------------------------------------- comment / string stripping */
/* returns { code, nocom }: code = comments+strings blanked, nocom = comments blanked */
function strip(src) {
  const n = src.length;
  const code = src.split('');
  const nocom = src.split('');
  const blank = (arr, a, b) => { for (let k = a; k < b; k++) if (arr[k] !== '\n') arr[k] = ' '; };
  let i = 0;
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (c === '/' && d === '/') {
      let j = i;
      while (j < n && src[j] !== '\n') { if (src[j] === '\\' && src[j + 1] === '\n') j++; j++; }
      blank(code, i, j); blank(nocom, i, j); i = j; continue;
    }
    if (c === '/' && d === '*') {
      let j = src.indexOf('*/', i + 2); j = j < 0 ? n : j + 2;
      blank(code, i, j); blank(nocom, i, j); i = j; continue;
    }
    if (c === 'R' && d === '"' && !/[\w]/.test(src[i - 1] || '')) {
      const m = /^R"([^(\s]{0,16})\(/.exec(src.slice(i, i + 24));
      if (m) {
        const end = src.indexOf(')' + m[1] + '"', i);
        const j = end < 0 ? n : end + m[1].length + 2;
        blank(code, i + 1, j); i = j; continue;
      }
    }
    if (c === '"' || (c === '\'' && !/[0-9a-fA-F]/.test(src[i - 1] || ''))) {
      let j = i + 1;
      while (j < n && src[j] !== c && src[j] !== '\n') { if (src[j] === '\\') j++; j++; }
      j++;
      blank(code, i + 1, j - 1); i = j; continue;
    }
    i++;
  }
  return { code: code.join(''), nocom: nocom.join('') };
}

/* ------------------------------------------------------------- tokenizer */
const PUNCT3 = ['...', '<=>', '->*'];
const PUNCT2 = ['::', '&&', '||', '->', '==', '!=', '<=', '>=', '+=', '-=', '*=', '/=', '|=', '&=', '^=', '++', '--', '<<', '##'];
function tokenize(code) {
  const toks = [];
  const n = code.length;
  let i = 0, line = 1, bol = true;
  while (i < n) {
    const c = code[i];
    if (c === '\n') { line++; i++; bol = true; continue; }
    if (c === ' ' || c === '\t' || c === '\r' || c === '\f' || c === '\v') { i++; continue; }
    if (bol && c === '#') {
      /* preprocessor directive incl. continuation lines */
      let j = i, text = '';
      const l0 = line;
      while (j < n) {
        if (code[j] === '\\' && code[j + 1] === '\n') { j += 2; line++; text += ' '; continue; }
        if (code[j] === '\\' && code[j + 1] === '\r' && code[j + 2] === '\n') { j += 3; line++; text += ' '; continue; }
        if (code[j] === '\n') break;
        text += code[j]; j++;
      }
      const m = /^#\s*(\w+)/.exec(text);
      toks.push({ t: 'pp', v: m ? m[1] : '', s: i, e: j, line: l0, text });
      i = j; continue;
    }
    bol = false;
    if (/[A-Za-z_]/.test(c)) {
      let j = i + 1;
      while (j < n && /[\w]/.test(code[j])) j++;
      toks.push({ t: 'id', v: code.slice(i, j), s: i, e: j, line }); i = j; continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(code[i + 1]))) {
      let j = i + 1;
      while (j < n && /[\w.']/.test(code[j])) j++;
      toks.push({ t: 'num', v: code.slice(i, j), s: i, e: j, line }); i = j; continue;
    }
    let p = PUNCT3.find((x) => code.startsWith(x, i)) || PUNCT2.find((x) => code.startsWith(x, i)) || c;
    toks.push({ t: 'p', v: p, s: i, e: i + p.length, line }); i += p.length;
  }
  return toks;
}

/* --------------------------------------------------------------- helpers */
const KEYWORDS = new Set(('alignas alignof and asm auto bitand bitor bool break case catch char char8_t char16_t char32_t class co_await co_return co_yield compl concept const consteval constexpr constinit const_cast continue decltype default delete do double dynamic_cast else enum explicit export extern false final float for friend goto if import inline int long module mutable namespace new noexcept not nullptr operator or override private protected public register reinterpret_cast requires return short signed sizeof static static_assert static_cast struct switch template this thread_local throw true try typedef typeid typename union unsigned using virtual void volatile wchar_t while xor __builtin_constant_p __has_builtin __is_same __is_trivially_copyable').split(' '));
const isMacro = (s) => /^[A-Z0-9_]+$/.test(s) && /[A-Z]/.test(s);

function rel(f) { return path.relative(ROOT, f).split(path.sep).join('/'); }

/* extract doc comment immediately preceding offset (skipping template head & attributes) */
function docBefore(src, off) {
  /* walk back over whitespace to previous non-space; collect // and block comments */
  let i = off;
  const lines = src.slice(0, off).split('\n');
  lines.pop(); /* partial line of the template head */
  const out = [];
  for (let k = lines.length - 1; k >= 0 && out.length < 200; k--) {
    const l = lines[k].trim();
    if (!l) { if (out.length) break; else continue; }
    if (l.startsWith('//') || l.startsWith('*') || l.startsWith('/*') || l.endsWith('*/')) { out.unshift(l); if (l.startsWith('/*')) break; continue; }
    break;
  }
  let text = out.join('\n')
    .replace(/^\/\*+!?/gm, '').replace(/\*+\/$/gm, '')
    .replace(/^\/\/[\/!]?\s?/gm, '').replace(/^\*\s?/gm, '').trim();
  return text;
}
function briefOf(doc) {
  if (!doc) return '';
  const m = /@brief\s+([\s\S]*?)(?=\n\s*@\w|\n\s*\n|$)/.exec(doc);
  let b = m ? m[1] : doc.split(/\n\s*\n/)[0];
  b = b.replace(/\s+/g, ' ').trim();
  if (/^[=\-]{4,}/.test(b)) b = '';
  if (b.length > 420) b = b.slice(0, 417).replace(/\s+\S*$/, '') + '…';
  return b;
}

/* ------------------------------------------------------- per-file parse */
const concepts = [];          /* raw concept records */
const typeNames = new Set();  /* struct/class/using names (not CPOs) */
const funcDefs = new Map();   /* name -> [{file,line}] function definitions */
const fileToks = [];

for (const f of files) {
  const src = fs.readFileSync(f, 'utf8').replace(/\r\n?/g, '\n');
  const { code, nocom } = strip(src);
  const toks = tokenize(code);
  const R = rel(f);
  fileToks.push({ R, toks });
  let ns = [];                 /* stack entries: {ns:[names], inl:[bools]} | null (plain block) */
  const ppStack = [];
  let stmtStart = 0;           /* token index of current statement start */
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.t === 'pp') {
      const v = t.v;
      if (v === 'if' || v === 'ifdef' || v === 'ifndef') ppStack.push({ snap: ns.slice(), after: null });
      else if (v === 'elif' || v === 'else' || v === 'elifdef' || v === 'elifndef') {
        const top = ppStack[ppStack.length - 1];
        if (top) { if (!top.after) top.after = ns.slice(); ns = top.snap.slice(); }
      } else if (v === 'endif') {
        const top = ppStack.pop();
        if (top && top.after) ns = top.after;
      }
      stmtStart = i + 1;
      continue;
    }
    if (t.t === 'p' && t.v === '{') {
      /* namespace detection: look at statement tokens */
      const st = toks.slice(stmtStart, i).filter((x) => x.t !== 'pp');
      const k = st.findIndex((x) => x.t === 'id' && x.v === 'namespace');
      if (k >= 0 && st.slice(k + 1).every((x) => (x.t === 'id') || x.v === '::' || x.v === '[' || x.v === ']')) {
        const inl = st.slice(0, k).some((x) => x.v === 'inline');
        const names = st.slice(k + 1).filter((x) => x.t === 'id' && x.v !== 'inline').map((x) => x.v);
        const inls = st.slice(k + 1).filter((x) => x.t === 'id').reduce((a, x, idx, arr) => { if (x.v !== 'inline') a.push(idx > 0 && arr[idx - 1].v === 'inline'); return a; }, []);
        if (inl && inls.length) inls[0] = true;
        ns.push({ ns: names.length ? names : ['(anonymous)'], inl: names.length ? inls : [false] });
      } else ns.push(null);
      stmtStart = i + 1;
      continue;
    }
    if (t.t === 'p' && t.v === '}') { ns.pop(); stmtStart = i + 1; continue; }
    if (t.t === 'p' && t.v === ';') { stmtStart = i + 1; continue; }
    if (t.t !== 'id') continue;
    /* type names */
    if ((t.v === 'struct' || t.v === 'class' || t.v === 'union') && toks[i + 1] && toks[i + 1].t === 'id') {
      let j = i + 1;
      while (toks[j] && toks[j].t === 'id' && (toks[j].v === 'alignas' || toks[j].v.startsWith('__'))) j++;
      if (toks[j] && toks[j].t === 'id') typeNames.add(toks[j].v);
    }
    if (t.v === 'using' && toks[i + 1] && toks[i + 1].t === 'id' && toks[i + 2] && toks[i + 2].v === '=') typeNames.add(toks[i + 1].v);
    if (t.v === 'concept' && toks[i + 1] && toks[i + 1].t === 'id' && toks[i + 2] && toks[i + 2].v === '=') {
      const name = toks[i + 1].v;
      /* template head */
      const headToks = toks.slice(stmtStart, i).filter((x) => x.t !== 'pp');
      const ti = headToks.findIndex((x) => x.v === 'template');
      const headStart = ti >= 0 ? headToks[ti].s : t.s;
      const tparams = ti >= 0 ? code.slice(headToks[ti].e, t.s).replace(/\s+/g, ' ').trim() : '';
      /* body until ; at depth 0 */
      let depth = 0, j = i + 3;
      for (; j < toks.length; j++) {
        const x = toks[j];
        if (x.t !== 'p') continue;
        if (x.v === '(' || x.v === '{' || x.v === '[') depth++;
        else if (x.v === ')' || x.v === '}' || x.v === ']') depth--;
        else if (x.v === ';' && depth <= 0) break;
      }
      const bodyToks = toks.slice(i + 3, j);
      const headParamToks = ti >= 0 ? headToks.slice(ti + 1) : [];
      const nsPath = [], nsInl = [];
      for (const e of ns) if (e) { nsPath.push(...e.ns); nsInl.push(...e.inl); }
      const body = dedent(nocom.slice(toks[i + 3].s, toks[j - 1] ? toks[j - 1].e : toks[i + 3].s));
      const doc = docBefore(src, headStart);
      concepts.push({
        name, file: R, line: t.line, nsPath, nsInl, tparams, body, bodyToks, headParamToks, doc,
        lineSpan: (toks[j] ? toks[j].line : t.line) - (headToks[ti >= 0 ? ti : 0] || t).line + 1,
        headLine: ti >= 0 ? headToks[ti].line : t.line
      });
      stmtStart = j + 1;
      i = j;
      continue;
    }
  }
}

function dedent(s) {
  const lines = s.replace(/[ \t]+$/gm, '').split('\n');
  let min = Infinity;
  lines.slice(1).forEach((l) => { if (l.trim()) min = Math.min(min, l.match(/^[ \t]*/)[0].replace(/\t/g, '    ').length); });
  if (!isFinite(min)) min = 0;
  const out = lines.map((l, k) => {
    if (k === 0) return l.trim();
    let x = l.replace(/\t/g, '    ');
    return x.slice(Math.min(min, x.match(/^ */)[0].length));
  });
  /* re-indent continuation lines by one level relative to first */
  return out.map((l, k) => (k === 0 ? l : (min > 0 ? '    ' : '') + l)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/* ----------------------------------------------- classification & merge */
const OVERRIDE_LAYER = {
  /* name -> layer, for concepts whose file mixes domains */
};
function classify(c) {
  const f = c.file, n = c.name;
  if (OVERRIDE_LAYER[n]) return OVERRIDE_LAYER[n];
  if (/fast_io_dsal\//.test(f)) return 'dsal';
  if (/allocation\//.test(f)) return 'alloc';
  if (/fast_io_format\//.test(f)) return 'format';
  if (/concepts\/transactional_io\.h|operations\/transactional\//.test(f)) return 'tx';
  if (/concepts\/region_io\.h|operations\/region\/|region_view\.h/.test(f)) {
    if (/positioned|pread|pwrite/.test(n)) return 'positioned';
    if (/stream|ibuffer|obuffer/.test(n)) return 'stream';
    return 'region';
  }
  if (/readimpl\/pbasis|readimpl\/scatterp|writeimpl\/pbasis|writeimpl\/scatterp/.test(f)) return 'positioned';
  if (/concepts\/parallel_io\.h|operations\/parallel\/|threads\/|parallel/.test(f)) return 'parallel';
  if (/async/.test(f)) return 'async';
  if (/transcode|codecvt|decofilter|semantic_composition/.test(f)) return 'transcode';
  if (/platform_strategy|prfch\/|fast_io_hosted\/|socket\/|white_hole|fast_io_legacy_impl\//.test(f)) return 'platform';
  if (/fast_io_driver\/|fast_io_crypto\/secure\//.test(f)) return 'other';
  if (/operations\/refs\/|operations\/seek|readimpl|writeimpl|transmitimpl|io_buffer|operations\/(decay|stream|ptrops)|concepts\/type\.h|range_view/.test(f)) {
    return /pread|pwrite/.test(n) ? 'positioned' : 'stream';
  }
  if (/strlike|manipulators\/|printimpl|integers\/|fast_io_unit\/|concat|\/to\.h|scan_|fast_io_i18n\/|fast_io_crypto\/|concepts\/parse_code/.test(f)) return 'value';
  if (/concepts\/operation(_details)?\.h|operations\//.test(f)) {
    if (/(print|scan|printable|scannable|manip|strlike|reserve|alias|context|dynamic|precise|fragment|format|to_|_to\b|width|parse|sign|status)/.test(n)) return 'value';
    if (/(pread|pwrite)/.test(n)) return 'positioned';
    if (/(stream|buffer|ibuffer|obuffer|input|output|device|seek|terminal|put_area|scatter|zero_copy|flush|io_|lock|mutex|transmit|byte|char)/.test(n)) return 'stream';
    return 'value';
  }
  if (/utils\.h|alias\.h|freestanding\.h/.test(f)) return 'value';
  return 'other';
}

/* merge identical qualnames (alternative #if branches) */
const byQual = new Map();
const nodes = [];
for (const c of concepts) {
  const qual = c.nsPath.concat([c.name]).join('::');
  const vis = c.nsPath.some((s) => /^(details?|impl|internal|\(anonymous\))$/.test(s) || /_details?$/.test(s)) ? 'details' : 'public';
  if (byQual.has(qual)) {
    const n = byQual.get(qual);
    (n.variants = n.variants || []).push({ file: c.file, line: c.line, body: c.body });
    n._alt.push(c);
    continue;
  }
  /* user-facing qualified name skipping inline namespaces */
  const visible = c.nsPath.filter((s, k) => !c.nsInl[k]).concat([c.name]).join('::');
  const node = {
    id: qual, kind: 'concept', name: c.name, ns: c.nsPath.join('::'), qual: visible, file: c.file, line: c.headLine,
    tparams: c.tparams, body: c.body, vis, layer: classify(c), doc: briefOf(c.doc), _c: c, _alt: []
  };
  byQual.set(qual, node);
  nodes.push(node);
}
const byName = new Map();
for (const n of nodes) { if (!byName.has(n.name)) byName.set(n.name, []); byName.get(n.name).push(n); }

/* -------------------------------------------- function definition scan */
const CTRL = new Set(['return', 'if', 'while', 'for', 'switch', 'co_return', 'co_await', 'co_yield', 'throw', 'case', 'else', 'do', 'requires', 'noexcept', 'decltype', 'sizeof', 'alignof', 'new', 'delete', 'not', 'and', 'or', 'typeid', 'static_assert']);
for (const { R, toks } of fileToks) {
  for (let i = 1; i < toks.length - 1; i++) {
    const t = toks[i];
    if (t.t !== 'id' || toks[i + 1].v !== '(' || KEYWORDS.has(t.v) || isMacro(t.v)) continue;
    const p = toks[i - 1];
    const okPrev = (p.t === 'id' && !CTRL.has(p.v)) || p.v === '>' || p.v === '*' || p.v === '&' || p.v === ']' || p.v === '::';
    if (!okPrev) continue;
    if (p.v === '::') { /* qualified definition like ns::foo(...) is rare; skip member defs X::f */ continue; }
    /* match parens */
    let d = 0, j = i + 1;
    for (; j < toks.length; j++) { if (toks[j].v === '(') d++; else if (toks[j].v === ')') { d--; if (!d) break; } }
    /* after params: skip qualifiers until { or ; */
    let k = j + 1, ok = false, guard = 0;
    for (; k < toks.length && guard < 400; k++, guard++) {
      const v = toks[k].v;
      if (v === '{') { ok = true; break; }
      if (v === ';' || v === '}' || v === '=' || v === ',' || v === ')' || v === '?' || v === '&&' && toks[k - 1].v === ')' && false) break;
      if (v === '(') { let dd = 0; for (; k < toks.length; k++) { if (toks[k].v === '(') dd++; else if (toks[k].v === ')') { dd--; if (!dd) break; } } }
    }
    if (!ok) continue;
    /* reject calls inside expressions: statement before name should not contain '=' or '(' at the same level */
    if (!funcDefs.has(t.v)) funcDefs.set(t.v, []);
    funcDefs.get(t.v).push({ file: R, line: t.line });
  }
}

/* ------------------------------------------------------------ edges */
const edges = [];
const edgeSet = new Set();
function addEdge(a, b, type) {
  if (a === b) return;
  const key = a + '\u0001' + b + '\u0001' + type;
  if (edgeSet.has(key)) return;
  edgeSet.add(key);
  edges.push({ s: a, t: b, type });
}
const cpos = new Map(); /* name -> node */

function qualifierBefore(toks, i) {
  const q = [];
  let k = i - 1;
  while (k >= 1 && toks[k].v === '::') {
    if (toks[k - 1].t === 'id') { q.unshift(toks[k - 1].v); k -= 2; } else { q.unshift(''); k -= 1; break; }
  }
  return { q, prev: toks[k] };
}
function resolveConcept(name, q, fromNode) {
  const cands = byName.get(name);
  if (!cands) return null;
  if (q.length && q.some((s) => s === 'std' || s === 'ranges')) return null;
  if (cands.length === 1) return cands[0];
  if (q.length) {
    const qs = q.filter(Boolean);
    const m = cands.filter((c) => qs.every((s) => c.ns.split('::').includes(s)));
    if (m.length) return m.sort((a, b) => a.ns.length - b.ns.length)[0];
  }
  /* closest enclosing namespace */
  const from = fromNode.ns.split('::');
  let best = null, bestLen = -1;
  for (const c of cands) {
    const cn = c.ns.split('::');
    let k = 0; while (k < cn.length && k < from.length && cn[k] === from[k]) k++;
    const enclosing = k === cn.length; /* c's ns is a prefix of from */
    const score = (enclosing ? 1000 : 0) + k * 10 + (c.file === fromNode.file ? 5 : 0);
    if (score > bestLen) { bestLen = score; best = c; }
  }
  return best;
}
/* split token list into top-level conjuncts; returns null if top-level disjunction */
function topConjuncts(tl) {
  const parts = [[]];
  let d = 0, hasOr = false;
  for (const x of tl) {
    if (x.v === '(' || x.v === '{' || x.v === '[') d++;
    else if (x.v === ')' || x.v === '}' || x.v === ']') d--;
    if (d === 0 && x.v === '&&') { parts.push([]); continue; }
    if (d === 0 && x.v === '||') hasOr = true;
    parts[parts.length - 1].push(x);
  }
  if (hasOr) return [];
  /* unwrap fully parenthesized single conjunct */
  return parts;
}
function conceptHeadOf(part) {
  /* a conjunct like  [::ns::]name<...>  or  name<...> — returns {name,q} */
  let k = 0;
  const q = [];
  if (part[k] && part[k].v === '::') k++;
  while (part[k] && part[k].t === 'id' && part[k + 1] && part[k + 1].v === '::') { q.push(part[k].v); k += 2; }
  const id = part[k];
  if (!id || id.t !== 'id') return null;
  if (part[k + 1] && part[k + 1].v !== '<') return null;
  /* rest must be a balanced <...> to the end */
  let d = 0, m = k + 1;
  for (; m < part.length; m++) { if (part[m].v === '<') d++; else if (part[m].v === '>') { d--; if (!d) break; } }
  if (m < part.length - 1) return null;
  return { name: id.v, q };
}

const SKIP_CALL = new Set(['declval', 'move', 'forward', 'addressof', 'launder', 'bit_cast', 'is_constant_evaluated', 'to_address', 'begin', 'end', 'size', 'data', 'ssize', 'empty', 'get', 'invoke', 'max', 'min']);
const HOOKS = new Set();

for (const n of nodes) {
  const all = [n._c, ...n._alt];
  for (const c of all) {
    /* template head: constrained parameters  template<random_input_view T> */
    const ht = c.headParamToks;
    for (let i = 0; i < ht.length; i++) {
      const x = ht[i];
      if (x.t !== 'id' || !byName.has(x.v)) continue;
      const { q } = qualifierBefore(ht, i);
      const tgt = resolveConcept(x.v, q, n);
      if (tgt && tgt !== n) { addEdge(n.id, tgt.id, 'refines'); addEdge(n.id, tgt.id, 'uses'); }
    }
    const bt = c.bodyToks.filter((x) => x.t !== 'pp');
    /* refines: top-level conjuncts */
    for (const part of topConjuncts(bt)) {
      let p = part;
      while (p.length > 2 && p[0].v === '(' && p[p.length - 1].v === ')') p = p.slice(1, -1);
      const h = conceptHeadOf(p);
      if (h && byName.has(h.name)) {
        const tgt = resolveConcept(h.name, h.q, n);
        if (tgt && tgt !== n) addEdge(n.id, tgt.id, 'refines');
      }
    }
    for (let i = 0; i < bt.length; i++) {
      const x = bt[i];
      if (x.t !== 'id' || KEYWORDS.has(x.v) || isMacro(x.v)) continue;
      const { q, prev } = qualifierBefore(bt, i);
      if (byName.has(x.v)) {
        const tgt = resolveConcept(x.v, q, n);
        if (tgt && tgt !== n) addEdge(n.id, tgt.id, 'uses');
        continue;
      }
      /* call?  name(  or  name<...>(  */
      let next = bt[i + 1];
      let callIdx = -1;
      if (next && next.v === '(') callIdx = i + 1;
      else if (next && next.v === '<' && /_define$|^(print|scan|obuffer|ibuffer|io_|status_|read|write|async_|random_|parallel_)/.test(x.v)) {
        let d = 0, m = i + 1;
        for (; m < bt.length && m < i + 80; m++) { if (bt[m].v === '<') d++; else if (bt[m].v === '>') { d--; if (!d) break; } else if (bt[m].v === ';') break; }
        if (bt[m + 1] && bt[m + 1].v === '(') callIdx = m + 1;
      }
      if (callIdx < 0) continue;
      if (prev && (prev.v === '.' || prev.v === '->' || prev.v === '~')) continue;
      if (q.some((s) => s === 'std' || s === 'ranges' || s === '__builtin')) continue;
      if (SKIP_CALL.has(x.v) && !q.length) continue;
      if (typeNames.has(x.v) && !/_define$/.test(x.v)) continue;
      if (/_t$/.test(x.v) && !funcDefs.has(x.v)) continue;
      if (/^__/.test(x.v)) continue;
      const qualified = q.length > 0;
      const internal = q.some((s) => /details?/.test(s));
      let cpo = cpos.get(x.v);
      if (!cpo) {
        cpo = { id: 'cpo:' + x.v, kind: 'cpo', name: x.v, adl: !qualified, internal, qual: qualified ? q.filter(Boolean).join('::') + '::' + x.v : x.v, users: 0, firstUse: { file: n.file, line: x.line } };
        cpos.set(x.v, cpo);
      }
      if (!qualified) cpo.adl = true;
      if (!internal) cpo.internal = false;
      addEdge(n.id, cpo.id, 'requires_cpo');
    }
  }
}

/* CPO metadata */
for (const c of cpos.values()) {
  const defs = funcDefs.get(c.name) || [];
  c.defs = defs.length;
  c.defSites = defs.slice(0, 24);
  const fd = defs[0] || c.firstUse;
  c.file = fd.file; c.line = fd.line;
  c.vis = c.internal ? 'details' : 'public';
  c.cpoKind = /_define$/.test(c.name) ? 'define' : c.adl ? 'adl' : 'function';
}

/* ------------------------------------------------ operations & hubs */
const LAYERS = [
  ['value', { en: 'Value domain (V)', 'zh-CN': '值域 (V)', 'zh-TW': '值域 (V)', ja: '値ドメイン (V)', de: 'Wertdomäne (V)' }],
  ['stream', { en: 'S · Stream I/O', 'zh-CN': 'S · 流式语义', 'zh-TW': 'S · 串流語義', ja: 'S · ストリーム', de: 'S · Stream-E/A' }],
  ['positioned', { en: 'P · Positioned I/O', 'zh-CN': 'P · 定位语义', 'zh-TW': 'P · 定位語義', ja: 'P · 位置指定', de: 'P · Positioniert' }],
  ['region', { en: 'R · Region I/O', 'zh-CN': 'R · 区域语义', 'zh-TW': 'R · 區域語義', ja: 'R · 領域 E/A', de: 'R · Region-E/A' }],
  ['tx', { en: 'tx · Transactional I/O', 'zh-CN': 'tx · 事务性 I/O', 'zh-TW': 'tx · 交易性 I/O', ja: 'tx · トランザクション', de: 'tx · Transaktional' }],
  ['parallel', { en: 'parallel · Multithreading', 'zh-CN': 'parallel · 多线程', 'zh-TW': 'parallel · 多執行緒', ja: 'parallel · マルチスレッド', de: 'parallel · Multithreading' }],
  ['async', { en: 'async · Asynchronous', 'zh-CN': 'async · 异步', 'zh-TW': 'async · 非同步', ja: 'async · 非同期', de: 'async · Asynchron' }],
  ['transcode', { en: 'transcode · Codecs & Filters', 'zh-CN': 'transcode · 转码与过滤', 'zh-TW': 'transcode · 轉碼與過濾', ja: 'transcode · 変換とフィルタ', de: 'transcode · Transkodierung & Filter' }],
  ['format', { en: 'format · fast_io_format', 'zh-CN': 'format · 格式化', 'zh-TW': 'format · 格式化', ja: 'format · フォーマット', de: 'format · Formatierung' }],
  ['alloc', { en: 'alloc · Allocators', 'zh-CN': 'alloc · 分配器', 'zh-TW': 'alloc · 配置器', ja: 'alloc · アロケータ', de: 'alloc · Allokatoren' }],
  ['dsal', { en: 'dsal · Containers', 'zh-CN': 'dsal · 容器', 'zh-TW': 'dsal · 容器', ja: 'dsal · コンテナ', de: 'dsal · Container' }],
  ['platform', { en: 'platform · OS & Hardware', 'zh-CN': 'platform · 平台与硬件', 'zh-TW': 'platform · 平台與硬體', ja: 'platform · OS とハードウェア', de: 'platform · OS & Hardware' }],
  ['other', { en: 'other · Drivers & Misc', 'zh-CN': 'other · 驱动与其他', 'zh-TW': 'other · 驅動與其他', ja: 'other · ドライバ等', de: 'other · Treiber & Sonstiges' }]
];
const extra = [];
const hubV = { id: 'hub:V', kind: 'hub', name: 'V', layer: 'value', vis: 'public', title: { en: 'Value domain V (V_out / V_in / V_str)', 'zh-CN': '值域 V（V_out / V_in / V_str）', 'zh-TW': '值域 V（V_out / V_in / V_str）', ja: '値ドメイン V（V_out / V_in / V_str）', de: 'Wertdomäne V (V_out / V_in / V_str)' }, file: 'include/fast_io_concept.h', line: 1 };
const hubS = { id: 'hub:S', kind: 'hub', name: 'S', layer: 'stream', vis: 'public', title: { en: 'Stream domain S (S_out / S_in)', 'zh-CN': '流式域 S（S_out / S_in）', 'zh-TW': '串流域 S（S_out / S_in）', ja: 'ストリーム領域 S（S_out / S_in）', de: 'Stream-Domäne S (S_out / S_in)' }, file: 'include/fast_io_core_impl/concepts/region_io.h', line: 446 };
const hubP = { id: 'hub:P', kind: 'hub', name: 'P', layer: 'positioned', vis: 'public', title: { en: 'Positioned domain P (explicit offset)', 'zh-CN': '定位域 P（显式偏移）', 'zh-TW': '定位域 P（顯式偏移）', ja: '位置指定領域 P（明示オフセット）', de: 'Positionierte Domäne P (expliziter Offset)' }, file: 'include/fast_io_core_impl/concepts/region_io.h', line: 455 };
const hubR = { id: 'hub:R', kind: 'hub', name: 'R', layer: 'region', vis: 'public', title: { en: 'Region domain R (bounded [0, size))', 'zh-CN': '区域域 R（有界 [0, size)）', 'zh-TW': '區域域 R（有界 [0, size)）', ja: '領域ドメイン R（有界 [0, size)）', de: 'Regions-Domäne R (begrenzt [0, size))' }, file: 'include/fast_io_core_impl/concepts/region_io.h', line: 487 };
extra.push(hubV, hubS, hubP, hubR);
for (const [id, title] of LAYERS) extra.push({ id: 'layer:' + id, kind: 'hub', name: id, layer: id, vis: 'public', title, file: 'include/fast_io_concept.h', line: 1 });
const OPS = {
  print: { sig: 'print/pprint/rprint : V_out* × (S|P|R) → pos|void', domain: ['printable', 'reserve_printable', 'dynamic_reserve_printable', 'precise_reserve_printable', 'scatter_printable', 'context_printable', 'printable_internal_shift', 'output_device', 'stream_output_device', 'positioned_output_device', 'region_output_device'] },
  scan: { sig: 'scan/pscan/rscan : (S|P|R) × V_in* → bool|pos', domain: ['contiguous_scannable', 'context_scannable', 'precise_reserve_scannable', 'terminal_scannable', 'input_device', 'stream_input_device', 'positioned_input_device', 'region_input_device'] },
  transmit: { sig: 'xytransmit : (S|P|R)_in × (S|P|R)_out → result', domain: ['input_device', 'output_device', 'stream_input_device', 'stream_output_device', 'positioned_input_device', 'positioned_output_device', 'region_input_device', 'region_output_device', 'direct_transcodable_region_pair'] },
  to: { sig: 'to<T> : V_out* → T', domain: ['printable', 'contiguous_scannable', 'context_scannable', 'precise_reserve_scannable', 'reserve_printable', 'strlike'] }
};
const opNodes = [];
for (const [op, d] of Object.entries(OPS)) {
  const node = { id: 'op:' + op, kind: 'op', name: op, layer: op === 'to' ? 'value' : 'stream', vis: 'public', sig: d.sig, file: 'include/fast_io_concept.h', line: 1 };
  extra.push(node); opNodes.push(node);
  addEdge(hubV.id, node.id, 'op_domain');
  if (op !== 'to') { addEdge(hubS.id, node.id, 'op_domain'); addEdge(hubP.id, node.id, 'op_domain'); addEdge(hubR.id, node.id, 'op_domain'); }
  for (const cname of d.domain) {
    const cands = (byName.get(cname) || []).filter((c) => c.vis === 'public');
    if (cands.length) addEdge(node.id, cands[0].id, 'op_domain');
    else log('  note: op ' + op + ' domain concept not found: ' + cname);
  }
}

/* --------------------------------------------- layer hubs -> roots */
const outRef = new Map();
for (const e of edges) if (e.type === 'refines' || e.type === 'uses') { if (!outRef.has(e.s)) outRef.set(e.s, []); outRef.get(e.s).push(e.t); }
const nodeById = new Map(nodes.map((n) => [n.id, n]));
for (const n of nodes) {
  if (n.vis !== 'public') continue;
  const parents = (outRef.get(n.id) || []).map((x) => nodeById.get(x)).filter((p) => p && p.layer === n.layer && p.vis === 'public');
  if (!parents.length) addEdge('layer:' + n.layer, n.id, 'layer');
}
addEdge('layer:value', hubV.id, 'layer');
addEdge('layer:stream', hubS.id, 'layer');
addEdge('layer:positioned', hubP.id, 'layer');
addEdge('layer:region', hubR.id, 'layer');

/* --------------------------------------------- dependency depth */
const depthMemo = new Map();
function depth(id, stack = new Set()) {
  if (depthMemo.has(id)) return depthMemo.get(id);
  if (stack.has(id)) return 0;
  stack.add(id);
  let d = 0;
  for (const t of outRef.get(id) || []) if (nodeById.has(t)) d = Math.max(d, depth(t, stack) + 1);
  stack.delete(id);
  depthMemo.set(id, d);
  return d;
}
for (const n of nodes) n.depth = depth(n.id);

/* --------------------------------------------- i18n merge */
const i18nPath = path.join(WEB, 'data/concepts.i18n.json');
let i18n = {};
if (fs.existsSync(i18nPath)) {
  i18n = JSON.parse(fs.readFileSync(i18nPath, 'utf8'));
}
const LANGS = ['zh-CN', 'zh-TW', 'en', 'ja', 'de'];

/* --------------------------------------------- emit */
const all = [...extra, ...nodes, ...[...cpos.values()].sort((a, b) => a.name.localeCompare(b.name))];
const index = new Map(all.map((n, k) => [n.id, k]));
const fileList = [...new Set(all.map((n) => n.file).filter(Boolean))].sort();
const fileIdx = new Map(fileList.map((f, k) => [f, k]));
const ETYPES = ['refines', 'uses', 'requires_cpo', 'op_domain', 'layer'];
let dangling = 0;
const outEdges = [];
for (const e of edges) {
  const a = index.get(e.s), b = index.get(e.t);
  if (a == null || b == null) { dangling++; console.error('dangling edge', e); continue; }
  outEdges.push([a, b, ETYPES.indexOf(e.type)]);
}
const usedI18n = new Set();
const outNodes = all.map((n) => {
  const o = { id: n.id, k: n.kind, n: n.name, l: n.layer, v: n.vis === 'public' ? 1 : 0 };
  if (n.file) { o.f = fileIdx.get(n.file); o.ln = n.line; }
  if (n.kind === 'concept') {
    o.ns = n.ns; o.q = n.qual; o.tp = n.tparams; o.b = n.body; o.d = n.depth;
    if (n.doc) o.doc = n.doc;
    if (n.variants) o.alt = n.variants.map((x) => ({ f: fileIdx.has(x.file) ? fileIdx.get(x.file) : (fileList.push(x.file), fileIdx.set(x.file, fileList.length - 1), fileList.length - 1), ln: x.line, b: x.body }));
  } else if (n.kind === 'cpo') {
    o.ck = n.cpoKind; o.q = n.qual; o.nd = n.defs;
    o.ds = n.defSites.map((s) => [fileIdx.has(s.file) ? fileIdx.get(s.file) : (fileList.push(s.file), fileIdx.set(s.file, fileList.length - 1), fileList.length - 1), s.line]);
  } else if (n.kind === 'op') { o.sig = n.sig; }
  else if (n.kind === 'hub') { o.title = n.title; }
  const key = n.kind === 'concept' ? n.name : n.kind === 'cpo' ? n.name : n.id;
  const matchedKey = i18n[n.id] ? n.id : (n.qual && i18n[n.qual]) ? n.qual : i18n[key] ? key : null;
  if (matchedKey) {
    const raw = i18n[matchedKey];
    const clean = {};
    for (const l of LANGS) if (typeof raw[l] === 'string' && raw[l]) clean[l] = raw[l];
    o.s = clean;
    usedI18n.add(matchedKey);
  }
  return o;
});
for (const k of Object.keys(i18n)) if (!k.startsWith('_') && !usedI18n.has(k)) console.warn('  warn: i18n entry without node: ' + k);
for (const o of outNodes) if (o.s) for (const l of LANGS) if (!o.s[l]) console.warn('  warn: i18n ' + o.id + ' missing ' + l);

/* stats */
const stats = { concepts: nodes.length, conceptDefinitions: concepts.length, cpos: cpos.size, ops: opNodes.length, hubs: extra.length - opNodes.length, edges: outEdges.length, files: new Set(nodes.map((n) => n.file)).size, public: nodes.filter((n) => n.vis === 'public').length, details: nodes.filter((n) => n.vis !== 'public').length, byLayer: {}, byEdge: {}, summaries: outNodes.filter((o) => o.s).length };
for (const n of nodes) stats.byLayer[n.layer] = (stats.byLayer[n.layer] || 0) + 1;
for (const e of outEdges) stats.byEdge[ETYPES[e[2]]] = (stats.byEdge[ETYPES[e[2]]] || 0) + 1;

const data = {
  generated: new Date().toISOString().slice(0, 10),
  generator: 'documents/web/tools/gen-concepts.mjs',
  stats,
  layers: LAYERS.map(([id, title]) => ({ id, title })),
  edgeTypes: ETYPES,
  files: fileList,
  nodes: outNodes,
  edges: outEdges
};
const out = '/* GENERATED by documents/web/tools/gen-concepts.mjs from include/ — do not edit by hand.\n   Re-run: node documents/web/tools/gen-concepts.mjs */\n(window.FIO = window.FIO || { data: {} }).data = window.FIO.data || {};\nFIO.data.concepts = ' + JSON.stringify(data) + ';\n';
fs.mkdirSync(path.join(WEB, 'data'), { recursive: true });
fs.writeFileSync(path.join(WEB, 'data/concepts.js'), out);

log('headers scanned:   ' + files.length);
log('concept defs:      ' + concepts.length + '  (unique qualified: ' + nodes.length + ', public ' + stats.public + ', details ' + stats.details + ')');
log('CPO nodes:         ' + cpos.size);
log('edges:             ' + outEdges.length + '  ' + JSON.stringify(stats.byEdge));
log('by layer:          ' + JSON.stringify(stats.byLayer));
log('summaries merged:  ' + stats.summaries);
log('dangling edges:    ' + dangling);
log('wrote data/concepts.js (' + (out.length / 1024).toFixed(0) + ' KiB)');
if (dangling) process.exit(1);
