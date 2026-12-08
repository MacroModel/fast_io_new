/* =========================================================================
   fast_io documentation runtime
   - works from file:// (classic <script> injection only; no fetch / modules)
   - i18n (zh-CN, zh-TW, en, ja, de), hash router, lazy pages & widgets,
     syntax highlighting, TOC + scroll-spy, search, theme.
   ========================================================================= */
(function () {
  'use strict';
  const FIO = (window.FIO = window.FIO || {});
  FIO.data = FIO.data || {};
  FIO.pages = FIO.pages || {};
  FIO.widgets = FIO.widgets || {};
  FIO.LANGS = ['zh-CN', 'zh-TW', 'en', 'ja', 'de'];
  FIO.LANG_NAMES = { 'zh-CN': '简体中文', 'zh-TW': '繁體中文', en: 'English', ja: '日本語', de: 'Deutsch' };
  FIO.LANG_SHORT = { 'zh-CN': '简', 'zh-TW': '繁', en: 'EN', ja: '日', de: 'DE' };
  FIO.REPO = 'https://github.com/MacroModel/fast_io_new/blob/next/';

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  FIO.esc = esc;

  /* ------------------------------------------------------------------ state */
  const state = {
    lang: 'en',
    theme: document.documentElement.getAttribute('data-theme') || 'light',
    part: 'guide',
    page: null,
    anchor: null,
    mounted: [],
    observer: null,
    spy: null
  };
  FIO.state = state;

  function detectLang() {
    try {
      const q = new URLSearchParams(location.search).get('lang');
      if (q && FIO.LANGS.includes(q)) return q;
      const s = localStorage.getItem('fio.lang');
      if (s && FIO.LANGS.includes(s)) return s;
    } catch (e) {}
    const nav = (navigator.languages || [navigator.language || 'en']).map((x) => String(x).toLowerCase());
    for (const n of nav) {
      if (n.startsWith('zh')) return /tw|hk|mo|hant/.test(n) ? 'zh-TW' : 'zh-CN';
      if (n.startsWith('ja')) return 'ja';
      if (n.startsWith('de')) return 'de';
      if (n.startsWith('en')) return 'en';
    }
    return 'en';
  }

  /* ------------------------------------------------------------- i18n util */
  FIO.tr = function (obj, lang) {
    if (obj == null) return '';
    if (typeof obj === 'string') return obj;
    lang = lang || state.lang;
    return obj[lang] != null ? obj[lang] : obj.en != null ? obj.en : obj['zh-CN'] != null ? obj['zh-CN'] : '';
  };
  FIO.t = function (key) {
    const d = (FIO.ui && FIO.ui[state.lang]) || {};
    const e = (FIO.ui && FIO.ui.en) || {};
    return d[key] != null ? d[key] : e[key] != null ? e[key] : key;
  };

  /* -------------------------------------------------------- script loading */
  const loaded = {};
  function loadScript(src) {
    if (loaded[src]) return loaded[src];
    loaded[src] = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.async = false;
      s.onload = () => resolve();
      s.onerror = () => { delete loaded[src]; s.remove(); reject(new Error('Failed to load ' + src)); };
      document.head.appendChild(s);
    });
    return loaded[src];
  }
  const loadedCss = {};
  function loadStyle(href) {
    if (loadedCss[href]) return loadedCss[href];
    loadedCss[href] = new Promise((resolve) => {
      const l = document.createElement('link');
      l.rel = 'stylesheet';
      l.href = href;
      l.onload = () => resolve();
      l.onerror = () => resolve(); /* widget css is optional */
      document.head.appendChild(l);
    });
    return loadedCss[href];
  }
  FIO.require = function (list) {
    list = Array.isArray(list) ? list : [list];
    return Promise.all(list.map(loadScript));
  };

  /* ------------------------------------------------------- registrations */
  FIO.page = function (lang, id, def) {
    (FIO.pages[lang] = FIO.pages[lang] || {})[id] = def;
  };
  FIO.widget = function (name, def) {
    FIO.widgets[name] = def;
  };

  /* ---------------------------------------------------------- highlighter */
  const CPP_KW = new Set(('alignas alignof and asm auto bitand bitor break case catch class co_await co_return co_yield compl concept const consteval constexpr constinit const_cast continue decltype default delete do dynamic_cast else enum explicit export extern false final for friend goto if import inline module mutable namespace new noexcept not nullptr operator or override private protected public register reinterpret_cast requires return sizeof static static_assert static_cast struct switch template this thread_local throw true try typedef typeid typename union using virtual volatile while xor throws').split(' '));
  const CPP_TY = new Set(('void bool char char8_t char16_t char32_t wchar_t short int long signed unsigned float double size_t ptrdiff_t ssize_t uint8_t uint16_t uint32_t uint64_t int8_t int16_t int32_t int64_t uintptr_t intptr_t byte string string_view u8string u8string_view vector span optional variant tuple array').split(' '));
  const LEAN_KW = new Set(('theorem lemma def abbrev structure inductive class instance where with match fun λ let in have show from by at calc if then else do return namespace end section variable open import universe deriving example axiom noncomputable private protected partial mutual termination_by decreasing_by simp omega decide rfl exact intro intros apply refine cases induction constructor rw subst unfold exists use obtain rcases rintro split trivial assumption contradiction exfalso funext ext congr norm_num native_decide sorry Type Prop Sort true false True False').split(' '));
  const LEAN_TY = new Set('Nat Int List Array String Bool Fin UInt8 UInt16 UInt32 UInt64 Option Prod Sum Char Unit Rat'.split(' '));
  const SH_KW = new Set('if then else elif fi for in do done while case esac function export cd sudo echo set source return'.split(' '));
  const JS_KW = new Set('const let var function return if else for while do switch case break continue new this class extends import export from default try catch finally throw typeof instanceof in of async await yield null undefined true false'.split(' '));

  function tokRe(lang) {
    if (lang === 'lean') {
      return /(--[^\n]*)|(\/-[\s\S]*?-\/)|("(?:\\.|[^"\\])*")|(\b\d[\d_]*(?:\.\d+)?\b|\b0x[0-9a-fA-F_]+\b)|(@\[[^\]]*\])|([A-Za-zα-ωΑ-Ω_][\w'.₀-₉!?]*)|([∀∃→↔¬∧∨≤≥≠←⟨⟩∘×∈∉⊆≼≺⊢:=<>+\-*/%|&^!]+)/g;
    }
    if (lang === 'sh' || lang === 'cmake') {
      return /(#[^\n]*)|("(?:\\.|[^"\\])*"|'[^']*')|(\b\d+\b)|(\$\{?[\w@#?*]+\}?)|([A-Za-z_][\w.-]*)|(--?[\w-]+)/g;
    }
    if (lang === 'json') {
      return /("(?:\\.|[^"\\])*"(?=\s*:))|("(?:\\.|[^"\\])*")|(-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)|(\btrue\b|\bfalse\b|\bnull\b)/g;
    }
    /* cpp / js */
    return /(\/\/[^\n]*)|(\/\*[\s\S]*?\*\/)|((?:u8|u|U|L)?R"([^(\s]*)\([\s\S]*?\)\4"|(?:u8|u|U|L)?"(?:\\.|[^"\\\n])*"|(?:u8|u|U|L)?'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|(^[ \t]*#[ \t]*\w+[^\n]*)|(\b0[xX][0-9a-fA-F']+[uUlLzZ]*\b|\b0[bB][01']+[uUlLzZ]*\b|\b\d[\d']*(?:\.\d*)?(?:[eE][+-]?\d+)?[fFuUlLzZ]*\b)|(\[\[[^\]]*\]\])|([A-Za-z_]\w*)|([{}()\[\];,.<>=!+\-*/%&|^~?:]+)/gm;
  }

  function highlight(code, lang) {
    lang = (lang || 'text').toLowerCase();
    if (lang === 'c' || lang === 'c++' || lang === 'hpp' || lang === 'h') lang = 'cpp';
    if (lang === 'bash' || lang === 'shell' || lang === 'console') lang = 'sh';
    if (lang === 'javascript' || lang === 'mjs') lang = 'js';
    if (lang === 'text' || lang === 'txt' || lang === 'plain') return esc(code);
    const re = tokRe(lang);
    let out = '';
    let last = 0;
    let m;
    const wrap = (cls, s) => '<span class="tk-' + cls + '">' + esc(s) + '</span>';
    re.lastIndex = 0;
    while ((m = re.exec(code))) {
      if (m[0] === '') { re.lastIndex++; continue; }
      out += esc(code.slice(last, m.index));
      const s = m[0];
      if (lang === 'lean') {
        if (m[1] || m[2]) out += wrap('com', s);
        else if (m[3]) out += wrap('str', s);
        else if (m[4]) out += wrap('num', s);
        else if (m[5]) out += wrap('attr', s);
        else if (m[6]) {
          if (LEAN_KW.has(s)) out += wrap('kw', s);
          else if (LEAN_TY.has(s) || LEAN_TY.has(s.split('.')[0])) out += wrap('type', s);
          else if (/^[A-Z]/.test(s)) out += wrap('type', s);
          else out += esc(s);
        } else if (m[7]) out += wrap('op', s);
        else out += esc(s);
      } else if (lang === 'sh' || lang === 'cmake') {
        if (m[1]) out += wrap('com', s);
        else if (m[2]) out += wrap('str', s);
        else if (m[3]) out += wrap('num', s);
        else if (m[4]) out += wrap('type', s);
        else if (m[5]) {
          const prev = code.slice(0, m.index).replace(/[ \t]+$/, '');
          if (SH_KW.has(s)) out += wrap('kw', s);
          else if (!prev || /[\n|;&(]$/.test(prev) || /\$\s*$/.test(prev)) out += wrap('fn', s);
          else out += esc(s);
        } else if (m[6]) out += wrap('pp', s);
        else out += esc(s);
      } else if (lang === 'json') {
        if (m[1]) out += wrap('fn', s);
        else if (m[2]) out += wrap('str', s);
        else if (m[3]) out += wrap('num', s);
        else out += wrap('kw', s);
      } else {
        if (m[1] || m[2]) out += wrap('com', s);
        else if (m[3]) out += wrap('str', s);
        else if (m[5]) out += lang === 'js' ? esc(s) : wrap('pp', s);
        else if (m[6]) out += wrap('num', s);
        else if (m[7]) out += wrap('attr', s);
        else if (m[8]) {
          const kw = lang === 'js' ? JS_KW : CPP_KW;
          const after = code.slice(re.lastIndex, re.lastIndex + 40);
          if (kw.has(s)) out += wrap('kw', s);
          else if (lang !== 'js' && CPP_TY.has(s)) out += wrap('type', s);
          else if (/^\s*::/.test(after)) out += wrap('ns', s);
          else if (/^\s*\(/.test(after)) out += wrap('fn', s);
          else if (lang !== 'js' && /^\s*</.test(after) && /^(basic_|[a-z_]+_t$|[a-z_]+_file|[a-z_]+_view|[a-z_]+_ref)/.test(s)) out += wrap('type', s);
          else if (/^[A-Z][A-Za-z0-9_]*$/.test(s) && s.length > 1) out += wrap('type', s);
          else out += esc(s);
        } else if (m[9]) out += wrap('op', s);
        else out += esc(s);
      }
      last = re.lastIndex;
    }
    out += esc(code.slice(last));
    return out;
  }
  FIO.highlight = highlight;

  function parseHl(spec) {
    const set = new Set();
    String(spec || '').split(',').forEach((p) => {
      const r = p.trim().split('-').map(Number);
      if (!r[0]) return;
      for (let i = r[0]; i <= (r[1] || r[0]); i++) set.add(i);
    });
    return set;
  }
  function dedent(code) {
    code = code.replace(/^\s*\n/, '').replace(/\s+$/, '');
    const lines = code.split('\n');
    let min = Infinity;
    for (const l of lines) if (l.trim()) min = Math.min(min, l.match(/^[ \t]*/)[0].length);
    if (!isFinite(min)) min = 0;
    return lines.map((l) => l.slice(min)).join('\n');
  }
  const LANG_LABEL = { cpp: 'C++', lean: 'Lean 4', sh: 'Shell', cmake: 'CMake', js: 'JavaScript', json: 'JSON', text: 'Text' };

  /* Builds a code block element (also used by widgets via FIO.codeBlock) */
  function codeBlock(code, lang, opts) {
    opts = opts || {};
    code = dedent(code.replace(/\r\n?/g, '\n'));
    const hl = parseHl(opts.hl);
    const html = highlight(code, lang);
    /* split highlighted html into lines while keeping spans balanced */
    const lines = splitHtmlLines(html);
    const wrap = document.createElement('div');
    wrap.className = 'code' + (lines.length <= 1 || opts.noLn ? ' no-ln' : '') + (opts.compact ? ' compact' : '');
    const label = LANG_LABEL[lang] || (lang || '').toUpperCase();
    wrap.innerHTML =
      '<div class="code-head"><span class="dots"><i></i><i></i><i></i></span>' +
      (opts.title ? '<span class="title">' + esc(opts.title) + '</span>' : '') +
      '<span class="lang">' + esc(label) + '</span>' +
      '<button class="code-copy" type="button" aria-label="copy">' + ICON.copy + '<span>' + esc(FIO.t('copy')) + '</span></button></div>' +
      '<pre><code>' + lines.map((l, i) => '<span class="ln' + (hl.has(i + 1) ? ' hl' : '') + '" data-n="' + (i + 1) + '">' + (l || ' ') + '</span>').join('') + '</code></pre>';
    const btn = wrap.querySelector('.code-copy');
    btn.addEventListener('click', () => copyText(code, btn));
    return wrap;
  }
  FIO.codeBlock = codeBlock;

  function splitHtmlLines(html) {
    const out = [];
    let open = [];
    let cur = '';
    const re = /(<span[^>]*>)|(<\/span>)|(\n)|([^<\n]+)/g;
    let m;
    while ((m = re.exec(html))) {
      if (m[1]) { open.push(m[1]); cur += m[1]; }
      else if (m[2]) { open.pop(); cur += m[2]; }
      else if (m[3]) { cur += '</span>'.repeat(open.length); out.push(cur); cur = open.join(''); }
      else cur += m[4];
    }
    out.push(cur);
    return out;
  }

  function copyText(text, btn) {
    const done = () => {
      if (!btn) return;
      btn.classList.add('ok');
      const sp = btn.querySelector('span');
      const old = sp ? sp.textContent : '';
      if (sp) sp.textContent = FIO.t('copied');
      setTimeout(() => { btn.classList.remove('ok'); if (sp) sp.textContent = old; }, 1400);
    };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, fallback);
    else fallback();
    function fallback() {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch (e) {}
      ta.remove();
      done();
    }
  }
  FIO.copyText = copyText;

  /* ----------------------------------------------------------------- icons */
  const ICON = {
    copy: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>',
    chev: '<svg class="chev" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2"><path d="m6 9 6 6 6-6"/></svg>',
    rocket: '<path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z"/><path d="m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z"/>',
    tree: '<circle cx="12" cy="5" r="2.5"/><circle cx="6" cy="19" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M12 7.5V12m0 0-6 4.5M12 12l6 4.5"/>',
    stream: '<path d="M3 7h13M3 12h18M3 17h10"/><path d="m17 4 3 3-3 3"/>',
    positioned: '<path d="M3 12h18M8 5v14M16 5v14"/><circle cx="12" cy="12" r="2"/>',
    region: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M15 4v16"/>',
    ops: '<path d="m13 2-9 12h7l-1 8 9-12h-7l1-8z"/>',
    indicators: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/><path d="M16 3l3 3M5 3L2 6"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    cpu: '<rect x="5" y="5" width="14" height="14" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/>',
    async: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    box: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
    lab: '<path d="M9 3h6M10 3v6L4.5 18.5A2 2 0 0 0 6.2 21h11.6a2 2 0 0 0 1.7-2.5L14 9V3"/><path d="M7 15h10"/>',
    proof: '<path d="M4 4h16v16H4z"/><path d="m8 12 3 3 5-6"/>',
    chart: '<path d="M3 3v18h18"/><path d="M7 15v3M12 9v9M17 5v13"/>',
    book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>'
  };
  const svgIco = (k) => '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + (ICON[k] || ICON.book) + '</svg>';

  /* -------------------------------------------------------------- manifest */
  function flatPages() {
    const out = [];
    for (const sec of FIO.manifest || []) for (const p of sec.pages) out.push({ sec, page: p });
    return out;
  }
  FIO.flatPages = flatPages;
  function findPage(id) {
    return flatPages().find((x) => x.page.id === id);
  }
  FIO.pageTitle = function (id) {
    const f = findPage(id);
    return f ? FIO.tr(f.page.title) : id;
  };

  /* -------------------------------------------------------------- sidebar */
  function applyPartVisibility() {
    const nav = $('#nav');
    if (!nav) return;
    $$('.nav-part-btn', nav).forEach((b) => {
      const on = b.dataset.part === state.part;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
    });
    $$('.nav-sec', nav).forEach((s) => {
      s.hidden = (s.dataset.part || 'guide') !== state.part;
    });
  }
  function setPart(part, save) {
    part = part === 'dev' ? 'dev' : 'guide';
    state.part = part;
    if (save) { try { localStorage.setItem('fio.part', part); } catch (e) {} }
    applyPartVisibility();
  }
  FIO.setPart = setPart;

  function renderNav() {
    const nav = $('#nav');
    let collapsed = {};
    try { collapsed = JSON.parse(localStorage.getItem('fio.nav') || '{}'); } catch (e) {}
    const switcher = '<div class="nav-parts" role="tablist" aria-label="Documentation part">' +
      '<button type="button" role="tab" class="nav-part-btn" data-part="guide">' + esc(FIO.t('part.guide')) + '</button>' +
      '<button type="button" role="tab" class="nav-part-btn" data-part="dev">' + esc(FIO.t('part.dev')) + '</button>' +
      '</div>';
    nav.innerHTML = switcher + (FIO.manifest || []).map((sec) => {
      const isCol = collapsed[sec.id] && !sec.pages.some((p) => p.id === state.page);
      const secPart = sec.part || 'guide';
      return '<div class="nav-sec' + (isCol ? ' collapsed' : '') + (sec.layer ? ' layer-' + sec.layer : '') + '" data-sec="' + sec.id + '" data-part="' + secPart + '">' +
        '<button class="nav-sec-head" type="button" aria-expanded="' + !isCol + '"><span class="ico">' + svgIco(sec.icon) + '</span><span>' + esc(FIO.tr(sec.title)) + '</span>' + ICON.chev + '</button>' +
        '<ul>' + sec.pages.map((p) => '<li><a href="#/' + p.id + '" data-page="' + p.id + '">' + esc(FIO.tr(p.title)) + '</a></li>').join('') + '</ul></div>';
    }).join('');
    $$('.nav-part-btn', nav).forEach((b) => b.addEventListener('click', () => {
      setPart(b.dataset.part, true);
      const sb = $('#sidebar');
      if (sb) sb.scrollTop = 0;
    }));
    $$('.nav-sec-head', nav).forEach((b) => b.addEventListener('click', () => {
      const s = b.parentElement;
      s.classList.toggle('collapsed');
      b.setAttribute('aria-expanded', !s.classList.contains('collapsed'));
      collapsed[s.dataset.sec] = s.classList.contains('collapsed');
      try { localStorage.setItem('fio.nav', JSON.stringify(collapsed)); } catch (e) {}
    }));
    applyPartVisibility();
    const foot = $('#sidebar-foot');
    const lean = FIO.data.lean;
    const bench = FIO.data.bench;
    foot.innerHTML = esc(FIO.t('footLicense')) + '<br>' + esc(FIO.t('footLangs')) +
      (bench && bench.commit ? '<br>' + esc(FIO.t('commit')) + ' <code>' + esc(String(bench.commit).slice(0, 8)) + '</code>' : '');
  }
  function markNav() {
    const f = findPage(state.page);
    if (f && f.sec.part && state.page !== 'overview' && f.sec.part !== state.part) {
      setPart(f.sec.part, true);
    }
    $$('#nav a').forEach((a) => {
      const on = a.dataset.page === state.page;
      a.classList.toggle('active', on);
      if (on) {
        const sec = a.closest('.nav-sec');
        if (sec && sec.classList.contains('collapsed')) sec.classList.remove('collapsed');
        const sb = $('#sidebar');
        const r = a.getBoundingClientRect();
        const sr = sb.getBoundingClientRect();
        if (r.top < sr.top + 40 || r.bottom > sr.bottom - 40) a.scrollIntoView({ block: 'center' });
      }
    });
  }

  /* --------------------------------------------------------------- chrome */
  function renderChrome() {
    document.documentElement.lang = state.lang;
    $('#brand-sub').textContent = FIO.t('brandSub');
    $('#search-btn-label').textContent = FIO.t('search');
    $('#search-input').placeholder = FIO.t('searchPlaceholder');
    $('#lang-current').textContent = FIO.LANG_SHORT[state.lang];
    $('#theme-btn').setAttribute('aria-label', FIO.t('theme'));
    const list = $('#lang-list');
    list.innerHTML = FIO.LANGS.map((l) => '<li><button type="button" role="option" data-lang="' + l + '" aria-selected="' + (l === state.lang) + '">' + esc(FIO.LANG_NAMES[l]) + '<small>' + l + '</small></button></li>').join('');
    $$('button', list).forEach((b) => b.addEventListener('click', () => { closeLang(); setLang(b.dataset.lang); }));
    renderNav();
  }
  function closeLang() { $('#lang-list').hidden = true; $('#lang-btn').setAttribute('aria-expanded', 'false'); }

  function setLang(l) {
    if (!FIO.LANGS.includes(l) || l === state.lang) return;
    state.lang = l;
    try { localStorage.setItem('fio.lang', l); } catch (e) {}
    renderChrome();
    const y = window.scrollY;
    renderPage(state.page, state.anchor, { keepScroll: y });
  }
  FIO.setLang = setLang;

  function setTheme(t) {
    state.theme = t;
    document.documentElement.setAttribute('data-theme', t);
    try { localStorage.setItem('fio.theme', t); } catch (e) {}
    remountWidgets();
  }

  /* --------------------------------------------------------------- router */
  function parseHash() {
    const h = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
    const parts = h.split('/').filter(Boolean);
    let page = parts[0] || 'overview';
    let anchor = parts.slice(1).join('/') || null;
    if (!findPage(page)) {
      /* legacy plain anchors: #some-id on the current page */
      if (state.page && h && !h.includes('/')) return { page: state.page, anchor: h };
      page = 'overview';
      anchor = null;
    }
    return { page, anchor };
  }
  function onHash() {
    const { page, anchor } = parseHash();
    if (page === state.page && $('#doc-body').dataset.ready === state.lang + ':' + page) {
      state.anchor = anchor;
      scrollToAnchor(anchor, true);
      return;
    }
    renderPage(page, anchor);
  }
  FIO.go = function (page, anchor) {
    location.hash = '#/' + page + (anchor ? '/' + anchor : '');
  };

  /* ---------------------------------------------------------- page render */
  let renderSeq = 0;
  function renderPage(id, anchor, opts) {
    opts = opts || {};
    const seq = ++renderSeq;
    state.page = id;
    state.anchor = anchor;
    document.body.classList.remove('nav-open');
    markNav();
    const body = $('#doc-body');
    body.dataset.ready = '';
    unmountWidgets();
    const have = FIO.pages[state.lang] && FIO.pages[state.lang][id];
    if (!have) {
      body.innerHTML = '<div class="skeleton"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>';
      progress(30);
    }
    const tryLang = (l) => loadScript('pages/' + l + '/' + id + '.js').then(() => FIO.pages[l] && FIO.pages[l][id]);
    (have ? Promise.resolve(have) : tryLang(state.lang).catch(() => null))
      .then((def) => def || (state.lang !== 'en' ? tryLang('en').catch(() => null) : null))
      .then((def) => {
        if (seq !== renderSeq) return;
        progress(100);
        draw(id, def, anchor, opts);
      });
  }

  function draw(id, def, anchor, opts) {
    const f = findPage(id);
    const doc = $('#doc');
    doc.classList.toggle('home', id === 'overview');
    const secTitle = f ? FIO.tr(f.sec.title) : '';
    const partId = (f && f.sec.part) || 'guide';
    const partHome = partId === 'dev' ? 'cdp-intro' : 'quickstart';
    $('#crumbs').innerHTML = f
      ? '<a href="#/overview">fast_io</a><span class="sep">/</span><a href="#/' + partHome + '">' + esc(FIO.t('part.' + partId)) + '</a><span class="sep">/</span><span>' + esc(secTitle) + '</span>'
      : '';
    const body = $('#doc-body');
    if (!def) {
      $('#doc-title').textContent = f ? FIO.tr(f.page.title) : id;
      $('#doc-lead').textContent = '';
      $('#doc-meta').innerHTML = '';
      body.innerHTML = '<div class="callout warn"><p class="callout-title">' + esc(FIO.t('missingTitle')) + '</p><p>' + esc(FIO.t('missingBody')) + '</p></div>';
    } else {
      $('#doc-title').textContent = def.title || (f ? FIO.tr(f.page.title) : id);
      $('#doc-lead').innerHTML = def.lead || '';
      const meta = [];
      const activeLayer = f && (f.page.layer || f.sec.layer);
      if (activeLayer) meta.push('<span class="badge layer-badge layer-' + activeLayer + '">' + esc(FIO.t('layer.' + activeLayer)) + '</span>');
      if (def.badges) for (const b of def.badges) meta.push('<span class="badge ' + esc(b.kind || '') + '">' + esc(b.text) + '</span>');
      if (def.readingMinutes || def.html) {
        const n = def.readingMinutes || Math.max(1, Math.round(textLen(def.html) / (/zh|ja/.test(state.lang) ? 500 : 1100)));
        meta.push('<span class="badge info">' + esc(FIO.t('readTime').replace('{n}', n)) + '</span>');
      }
      $('#doc-meta').innerHTML = meta.join('');
      body.innerHTML = def.html || '';
      enhance(body);
    }
    document.title = ($('#doc-title').textContent || 'fast_io') + ' · fast_io';
    body.dataset.ready = state.lang + ':' + id;
    buildToc();
    buildPager(id);
    buildFooter(id);
    mountWidgets(body);
    if (opts.keepScroll != null) window.scrollTo(0, opts.keepScroll);
    else if (anchor) requestAnimationFrame(() => scrollToAnchor(anchor, false));
    else window.scrollTo(0, 0);
  }
  function textLen(html) { return String(html).replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').length; }

  function scrollToAnchor(a, smooth) {
    if (!a) return;
    const el = document.getElementById(a);
    if (el) {
      el.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
      el.classList.add('flash');
      setTimeout(() => el.classList.remove('flash'), 1600);
    }
  }

  /* ---------------------------------------------------- content enhance */
  function enhance(root) {
    /* code blocks */
    $$('script[type="text/x-code"]', root).forEach((s) => {
      const blk = codeBlock(s.textContent, s.dataset.lang || 'cpp', { title: s.dataset.title, hl: s.dataset.hl, noLn: s.dataset.ln === 'false' });
      s.replaceWith(blk);
    });
    /* pre without x-code */
    $$('pre:not(.code pre)', root).forEach((p) => {
      if (p.closest('.fio-widget')) return;
      const lang = (p.className.match(/lang-(\w+)/) || [])[1] || p.dataset.lang || 'text';
      p.replaceWith(codeBlock(p.textContent, lang, { title: p.dataset.title }));
    });
    /* headings anchors */
    const used = new Set();
    $$('h2, h3, h4', root).forEach((h) => {
      if (h.closest('.fio-widget, .card, .tabs, details')) return;
      if (!h.id) h.id = slug(h.textContent, used);
      used.add(h.id);
      const a = document.createElement('a');
      a.className = 'anchor';
      a.href = '#/' + state.page + '/' + h.id;
      a.textContent = '#';
      a.setAttribute('aria-hidden', 'true');
      h.prepend(a);
    });
    /* tabs */
    $$('.tabs', root).forEach((t, ti) => {
      const tabs = $$(':scope > .tab', t);
      if (!tabs.length) return;
      const bar = document.createElement('div');
      bar.className = 'tabs-bar';
      bar.setAttribute('role', 'tablist');
      const key = 'fio.tab.' + tabs.map((x) => x.dataset.label).join('|');
      let pref = null;
      try { pref = localStorage.getItem(key); } catch (e) {}
      let sel = Math.max(0, tabs.findIndex((x) => x.dataset.label === pref));
      tabs.forEach((tab, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('role', 'tab');
        b.textContent = tab.dataset.label || String(i + 1);
        b.addEventListener('click', () => { select(i); try { localStorage.setItem(key, tab.dataset.label); } catch (e) {} });
        bar.appendChild(b);
      });
      t.prepend(bar);
      function select(i) {
        tabs.forEach((x, j) => (x.hidden = j !== i));
        $$('button', bar).forEach((b, j) => b.setAttribute('aria-selected', j === i));
        mountWidgets(tabs[i]);
      }
      select(sel);
    });
    /* tables */
    $$('table', root).forEach((tb) => {
      if (tb.closest('.table-wrap, .fio-widget')) return;
      const w = document.createElement('div');
      w.className = 'table-wrap';
      tb.parentNode.insertBefore(w, tb);
      w.appendChild(tb);
    });
    /* links */
    $$('a.src', root).forEach((a) => {
      const p = a.dataset.src;
      if (!p) return;
      a.href = FIO.REPO + p + (a.dataset.line ? '#L' + a.dataset.line : '');
      a.target = '_blank';
      a.rel = 'noopener';
      a.title = p + (a.dataset.line ? ':' + a.dataset.line : '');
    });
    $$('a.lean', root).forEach((a) => {
      a.href = 'javascript:void 0';
      a.addEventListener('click', (e) => { e.preventDefault(); openLean(a.dataset.thm); });
    });
    $$('a[href^="http"]', root).forEach((a) => { if (!a.target) { a.target = '_blank'; a.rel = 'noopener'; } });
  }
  FIO.enhance = enhance;

  function slug(t, used) {
    let s = String(t).toLowerCase().replace(/[^\w\u00c0-\uffff]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'sec';
    let r = s;
    let i = 2;
    while (used.has(r)) r = s + '-' + i++;
    return r;
  }

  /* -------------------------------------------------------------- TOC */
  function buildToc() {
    const toc = $('#toc');
    const hs = $$('#doc-body h2, #doc-body h3').filter((h) => !h.closest('.fio-widget, .card, .tabs, details'));
    if (state.spy) { state.spy.disconnect(); state.spy = null; }
    if (hs.length < 2) { toc.innerHTML = ''; return; }
    toc.innerHTML = '<div class="toc-title">' + esc(FIO.t('onThisPage')) + '</div><ul>' +
      hs.map((h) => '<li class="lv' + h.tagName[1] + '"><a href="#/' + state.page + '/' + h.id + '" data-id="' + h.id + '">' + esc(h.textContent.replace(/^#/, '')) + '</a></li>').join('') +
      '</ul><div class="toc-actions"><a href="javascript:void 0" id="toc-top">↑ ' + esc(FIO.t('backToTop')) + '</a></div>';
    $('#toc-top').addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
    const links = new Map($$('a', toc).map((a) => [a.dataset.id, a]));
    const visible = new Set();
    state.spy = new IntersectionObserver((ents) => {
      for (const e of ents) e.isIntersecting ? visible.add(e.target.id) : visible.delete(e.target.id);
      let cur = null;
      for (const h of hs) {
        if (h.getBoundingClientRect().top < 140) cur = h.id;
      }
      if (!cur && hs[0]) cur = hs[0].id;
      links.forEach((a, id) => a.classList.toggle('active', id === cur));
    }, { rootMargin: '-60px 0px -60% 0px', threshold: [0, 1] });
    hs.forEach((h) => state.spy.observe(h));
  }

  function buildPager(id) {
    const f = findPage(id);
    const part = f && f.sec.part;
    const all = flatPages().filter((x) => !part || x.sec.part === part);
    const i = all.findIndex((x) => x.page.id === id);
    const prev = all[i - 1];
    const next = all[i + 1];
    $('#pager').innerHTML =
      (prev ? '<a class="prev" href="#/' + prev.page.id + '"><small>← ' + esc(FIO.t('prev')) + '</small><b>' + esc(FIO.tr(prev.page.title)) + '</b></a>' : '<span></span>') +
      (next ? '<a class="next" href="#/' + next.page.id + '"><small>' + esc(FIO.t('next')) + ' →</small><b>' + esc(FIO.tr(next.page.title)) + '</b></a>' : '');
  }
  function buildFooter(id) {
    const langs = FIO.LANGS.filter((l) => l !== state.lang).map((l) => '<a href="javascript:void 0" data-l="' + l + '">' + esc(FIO.LANG_NAMES[l]) + '</a>').join(' · ');
    $('#doc-foot').innerHTML = '<span>' + esc(FIO.t('editHint')) + ' <a href="' + FIO.REPO + 'documents/web/pages/' + state.lang + '/' + id + '.js" target="_blank" rel="noopener"><code>pages/' + state.lang + '/' + id + '.js</code></a></span><span>' + langs + '</span>';
    $$('#doc-foot a[data-l]').forEach((a) => a.addEventListener('click', () => setLang(a.dataset.l)));
  }

  /* -------------------------------------------------------------- widgets */
  function widgetCtx(el) {
    return {
      lang: state.lang,
      theme: state.theme,
      reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      t: (dict) => Object.assign({}, dict.en || {}, dict[state.lang] || {}),
      tr: FIO.tr,
      ui: FIO.t,
      esc,
      highlight,
      codeBlock,
      go: FIO.go,
      require: FIO.require,
      openLean,
      cssVar: (n) => getComputedStyle(el).getPropertyValue(n).trim(),
      data: FIO.data
    };
  }
  function ensureWidget(name) {
    if (FIO.widgets[name]) return Promise.resolve(FIO.widgets[name]);
    return Promise.all([loadStyle('assets/css/w-' + name + '.css'), loadScript('assets/js/widgets/' + name + '.js')])
      .then(() => FIO.widgets[name]);
  }
  function mountOne(el) {
    if (el.dataset.mounted) return;
    el.dataset.mounted = '1';
    const name = el.dataset.widget;
    let config = {};
    try { config = el.dataset.config ? JSON.parse(el.dataset.config) : {}; } catch (e) { el.innerHTML = '<div class="w-error">bad data-config JSON: ' + esc(e.message) + '</div>'; return; }
    if (config.height) el.style.setProperty('--w-height', config.height + 'px');
    el.innerHTML = '<div class="w-loading"><span class="spinner"></span></div>';
    ensureWidget(name)
      .then((def) => {
        if (!def) throw new Error('widget "' + name + '" not registered');
        return FIO.require(def.deps || []).then(() => def);
      })
      .then((def) => {
        if (!el.isConnected) return;
        el.innerHTML = '';
        el.classList.add('w-' + name);
        const inst = def.mount(el, config, widgetCtx(el)) || {};
        state.mounted.push({ el, inst });
      })
      .catch((err) => {
        el.innerHTML = '<div class="w-missing">' + esc(FIO.t('widgetUnavailable')) + ' <code>' + esc(name) + '</code><br><small>' + esc(err.message) + '</small></div>';
        if (window.console) console.error(err);
      });
  }
  function mountWidgets(root) {
    const els = $$('.fio-widget[data-widget]', root).filter((e) => !e.dataset.mounted && !e.closest('[hidden]'));
    if (!els.length) return;
    if (!state.observer) {
      state.observer = new IntersectionObserver((ents) => {
        for (const e of ents) if (e.isIntersecting) { state.observer.unobserve(e.target); mountOne(e.target); }
      }, { rootMargin: '400px 0px' });
    }
    els.forEach((e) => state.observer.observe(e));
  }
  function unmountWidgets() {
    for (const m of state.mounted) { try { m.inst.destroy && m.inst.destroy(); } catch (e) { console.error(e); } }
    state.mounted = [];
    if (state.observer) { state.observer.disconnect(); state.observer = null; }
  }
  function remountWidgets() {
    const els = state.mounted.map((m) => m.el);
    unmountWidgets();
    els.forEach((el) => { delete el.dataset.mounted; });
    mountWidgets($('#doc-body'));
  }
  FIO.mountWidgets = mountWidgets;

  /* ------------------------------------------------------------ lean modal */
  function openLean(name) {
    const modal = $('#lean-modal');
    const show = () => {
      const L = FIO.data.lean;
      const thm = L && (L.theorems || []).find((t) => t.name === name || t.name.endsWith('.' + name) || t.short === name);
      $('#lean-modal-title').innerHTML = '<span class="badge violet">Lean 4</span> <code>' + esc(thm ? thm.name : name) + '</code>';
      const body = $('#lean-modal-body');
      body.innerHTML = '';
      if (!thm) { body.innerHTML = '<p>' + esc(FIO.t('leanNotFound')) + '</p>'; }
      else {
        const title = FIO.tr(thm.title);
        const ex = FIO.tr(thm.explain);
        if (title) body.insertAdjacentHTML('beforeend', '<h3 style="margin-top:0">' + esc(title) + '</h3>');
        if (ex) body.insertAdjacentHTML('beforeend', '<p>' + esc(ex) + '</p>');
        body.appendChild(codeBlock(thm.source || thm.statement || '', 'lean', { title: (thm.file || '') + (thm.line ? ':' + thm.line : '') }));
        if (thm.srcRefs && thm.srcRefs.length) body.insertAdjacentHTML('beforeend', '<p>' + thm.srcRefs.map((r) => '<a class="src" target="_blank" rel="noopener" href="' + FIO.REPO + esc(r) + '">' + esc(r) + '</a>').join(' ') + '</p>');
      }
      modal.hidden = false;
    };
    FIO.require('data/lean.js').then(show, show);
  }
  FIO.openLean = openLean;

  /* --------------------------------------------------------------- search */
  let searchSel = 0;
  function openSearch() {
    const m = $('#search-modal');
    m.hidden = false;
    const inp = $('#search-input');
    inp.value = '';
    $('#search-results').innerHTML = '<li class="empty">' + esc(FIO.t('searchLoading')) + '</li>';
    $('#search-foot').innerHTML = '<span><kbd>↑</kbd> <kbd>↓</kbd> ' + esc(FIO.t('searchNav')) + '</span><span><kbd>Enter</kbd> ' + esc(FIO.t('searchOpen')) + '</span>';
    setTimeout(() => inp.focus(), 20);
    FIO.require('data/search.js').then(() => runSearch(''), () => runSearch(''));
  }
  function norm(s) { return String(s).toLowerCase().normalize('NFKC'); }
  function runSearch(q) {
    const res = $('#search-results');
    const idx = (FIO.data.search && FIO.data.search[state.lang]) || [];
    q = norm(q.trim());
    let items;
    if (!q) {
      items = flatPages().slice(0, 12).map((x) => ({ page: x.page.id, part: x.sec.part || 'guide', title: FIO.tr(x.page.title), sec: FIO.tr(x.sec.title), snip: '' }));
    } else {
      const terms = q.split(/\s+/).filter(Boolean);
      const scored = [];
      const pool = idx.length ? idx : flatPages().map((x) => ({ page: x.page.id, part: x.sec.part || 'guide', title: FIO.tr(x.page.title), text: '' }));
      for (const e of pool) {
        const T = norm(e.title + ' ' + (e.heading || ''));
        const B = norm(e.text || '');
        let sc = 0;
        let ok = true;
        for (const t of terms) {
          const a = T.indexOf(t);
          const b = B.indexOf(t);
          if (a < 0 && b < 0) { ok = false; break; }
          sc += (a >= 0 ? 10 + (a === 0 ? 5 : 0) : 0) + (b >= 0 ? 2 : 0);
        }
        if (!ok) continue;
        if (!e.heading) sc += 3;
        const pos = B.indexOf(terms[0]);
        const snip = pos >= 0 ? (pos > 40 ? '…' : '') + (e.text || '').slice(Math.max(0, pos - 40), pos + 110) : (e.text || '').slice(0, 140);
        const f = findPage(e.page);
        const part = e.part || (f && f.sec.part) || 'guide';
        scored.push({ sc, page: e.page, part, anchor: e.anchor, title: e.heading ? e.heading : e.title, sec: (f ? FIO.tr(f.page.title) : '') , snip });
      }
      scored.sort((a, b) => b.sc - a.sc);
      items = scored.slice(0, 40);
    }
    searchSel = 0;
    if (!items.length) { res.innerHTML = '<li class="empty">' + esc(FIO.t('searchNone')) + '</li>'; return; }
    const mark = (s) => {
      let h = esc(s);
      if (!q) return h;
      for (const t of q.split(/\s+/).filter(Boolean)) {
        const re = new RegExp('(' + esc(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig');
        h = h.replace(re, '<mark>$1</mark>');
      }
      return h;
    };
    res.innerHTML = items.map((it, i) => '<li><a href="#/' + it.page + (it.anchor ? '/' + it.anchor : '') + '"' + (i === 0 ? ' class="sel"' : '') + '><span class="r-path"><span class="r-part r-part-' + esc(it.part || 'guide') + '">' + esc(FIO.t('part.' + (it.part || 'guide'))) + '</span><span class="sep">·</span><span>' + esc(it.sec) + '</span></span><div class="r-title">' + mark(it.title) + '</div>' + (it.snip ? '<span class="r-snip">' + mark(it.snip) + '</span>' : '') + '</a></li>').join('');
    $$('a', res).forEach((a) => a.addEventListener('click', closeModals));
  }
  function closeModals() { $$('.modal').forEach((m) => (m.hidden = true)); }

  /* ------------------------------------------------------------- progress */
  let progT = null;
  function progress(p) {
    const b = $('#progress');
    b.style.opacity = '1';
    b.style.width = p + '%';
    clearTimeout(progT);
    if (p >= 100) progT = setTimeout(() => { b.style.opacity = '0'; b.style.width = '0'; }, 300);
  }

  /* ---------------------------------------------------------------- start */
  FIO.start = function () {
    state.lang = detectLang();
    try { const sp = localStorage.getItem('fio.part'); if (sp === 'guide' || sp === 'dev') state.part = sp; } catch (e) {}
    renderChrome();
    $('#theme-btn').addEventListener('click', () => setTheme(state.theme === 'dark' ? 'light' : 'dark'));
    $('#lang-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      const l = $('#lang-list');
      l.hidden = !l.hidden;
      $('#lang-btn').setAttribute('aria-expanded', String(!l.hidden));
    });
    document.addEventListener('click', (e) => { if (!e.target.closest('.lang-menu')) closeLang(); });
    $('#menu-btn').addEventListener('click', () => document.body.classList.toggle('nav-open'));
    $('#scrim').addEventListener('click', () => document.body.classList.remove('nav-open'));
    $('#search-btn').addEventListener('click', openSearch);
    $('#search-input').addEventListener('input', (e) => runSearch(e.target.value));
    $('#search-input').addEventListener('keydown', (e) => {
      const as = $$('#search-results a');
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!as.length) return;
        searchSel = (searchSel + (e.key === 'ArrowDown' ? 1 : -1) + as.length) % as.length;
        as.forEach((a, i) => a.classList.toggle('sel', i === searchSel));
        as[searchSel].scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter' && as[searchSel]) { location.hash = as[searchSel].getAttribute('href'); closeModals(); }
    });
    $$('.modal [data-close]').forEach((x) => x.addEventListener('click', closeModals));
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openSearch(); }
      else if (e.key === '/' && !/input|textarea|select/i.test(document.activeElement.tagName) && !document.activeElement.isContentEditable) { e.preventDefault(); openSearch(); }
      else if (e.key === 'Escape') { closeModals(); closeLang(); document.body.classList.remove('nav-open'); }
    });
    const top = $('#to-top');
    top.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
    let ticking = false;
    window.addEventListener('scroll', () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        top.classList.toggle('show', window.scrollY > 700);
        ticking = false;
      });
    }, { passive: true });
    window.addEventListener('hashchange', onHash);
    try {
      matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
        if (!localStorage.getItem('fio.theme')) setTheme(e.matches ? 'dark' : 'light');
      });
    } catch (e) {}
    onHash();
  };
})();
