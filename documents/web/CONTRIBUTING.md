# fast_io interactive documentation — authoring contract

This site is a **static, offline, dependency-free** documentation app. It must work when
`documents/web/index.html` is opened directly from disk (`file://`), so:

* **No `fetch()` / XHR / ES modules / CDN.** Everything is loaded with classic `<script>` tags
  (pages are lazy-loaded by injecting `<script src>`; that works on `file://`).
* No external fonts, no frameworks, no npm runtime deps. Vanilla JS (ES2020), SVG, Canvas, CSS.
* Five languages, always complete and equivalent:
  `zh-CN` (简体中文), `zh-TW` (繁體中文, use Taiwan/HK traditional terms, not mechanically converted),
  `en`, `ja`, `de`. Never ship "translation pending" placeholders.

## Directory layout

```
documents/web/
  index.html                  shell (owned by coordinator)
  assets/css/docs.css         design system + content styles (coordinator)
  assets/css/widgets.css      shared widget styles; each widget may also add a section here
                              ONLY via its own file assets/css/w-<widget>.css (listed in index.html)
  assets/js/fio.js            core runtime: i18n, router, page loader, highlighter, widget registry
  assets/js/ui-strings.js     chrome strings (sidebar, buttons) in 5 languages
  assets/js/widgets/<name>.js one file per widget (self-contained, registers itself)
  data/<name>.js              data globals (FIO.data.<name> = {...})
  pages/manifest.js           navigation tree: sections, page ids, titles in 5 languages
  pages/<lang>/<page-id>.js   page content, one file per (language, page)
  tools/check.mjs             node validator: `node documents/web/tools/check.mjs`
  tools/build.mjs             regenerates generated data (search index, lean, bench)
```

## Page files

`pages/<lang>/<page-id>.js` (lang ∈ `zh-CN zh-TW en ja de`, page-id from `pages/manifest.js`):

```js
FIO.page('en', 'print-dispatch', {
  title: 'How the CPO network picks the optimal print',   // shown as H1
  lead: 'One-paragraph summary shown under the title.',
  html: String.raw`
<h2 id="why">Why dispatch matters</h2>
<p>Text with <code>print_reserve_size</code> … escape &lt; &gt; &amp; in normal HTML.</p>

<script type="text/x-code" data-lang="cpp" data-title="example.cc">
#include <fast_io.h>
int main() {
    ::fast_io::io::println("Hello\n", 42);   // raw text: no escaping needed here
}
</script>

<div class="fio-widget" data-widget="print-dispatch" data-config='{"preset":"int"}'></div>
`
});
```

Rules:
* Content is a `String.raw` template literal: backslashes are literal (C++ `"\n"` is fine).
  **Never** put a raw backtick or `${` inside — write `&#96;` and `&#36;{` instead.
* **Code blocks** use `<script type="text/x-code" data-lang="cpp|lean|sh|cmake|js|json|text" data-title="optional">…</script>`.
  The content is raw text (no HTML escaping needed). Must not contain `</script`.
  Optional attributes: `data-hl="3,5-7"` highlighted lines, `data-run="false"`.
* Headings: start at `<h2>`, `<h3>`, `<h4>`; give every h2/h3 a stable ASCII `id` (same id in all
  languages so cross-language anchors work). The right-hand TOC is built from h2/h3.
* Cross-links: `<a href="#/print-dispatch">` or with anchor `<a href="#/print-dispatch/why">`.
  The router keeps the current language. Only link to page ids that exist in the manifest.
* Source links: `<a class="src" data-src="include/fast_io_concept.h" data-line="60">fast_io_concept.h</a>`
  (resolved to the GitHub repo + local relative path).
* Lean references: `<a class="lean" data-thm="FastIo.Cdp.unique_minimal_dispatch">…</a>` opens the theorem.

### Content components (styled by docs.css)

| Markup | Purpose |
|---|---|
| `<p class="lead">` | intro paragraph |
| `<div class="callout note">` / `tip` / `warn` / `danger` / `theorem` | admonitions; optional first child `<p class="callout-title">` |
| `<div class="tabs"><div class="tab" data-label="GCC">…</div><div class="tab" data-label="MSVC">…</div></div>` | tab set |
| `<div class="grid-2">` / `grid-3` containing `<div class="card">` | card grids (`<h4>` + `<p>` inside) |
| `<ol class="steps">` | numbered step list with connectors |
| `<table>` | auto-styled; wrap wide tables in `<div class="table-wrap">` |
| `<details><summary>…</summary>…</details>` | collapsible |
| `<figure class="diagram">…inline SVG…<figcaption>` | static diagram (use CSS vars for colors) |
| `<div class="api"><script type="text/x-code" data-lang="cpp">signature</script><div class="api-body">…</div></div>` | API reference entry; inside `.api-body`, use `<table class="params">` for parameters, `<div class="returns">`, `<div class="throws">` |
| `<span class="badge">`, `badge ok|warn|err|info`, `badge layer-stream|positioned|region|async|parallel|tx` | tags |
| `<div class="grid-3"><div class="card layer-card stream|positioned|region|async|parallel|tx">` | layer summary cards |
| `<kbd>` | keys |
| `<dl class="defs"><dt>term</dt><dd>…</dd></dl>` | definition list |
| `<div class="fio-widget" data-widget="NAME" data-config='JSON'>` | interactive widget |

Widgets planned: `spr-matrix`, `async-anim`, `parallel-anim`, `tx-anim`, `combo-anim`, `concept-network`, `concept-tree`, `decay-flow`, `print-dispatch`, `memory-anim`, `lean-browser`, `bench-chart`, `api-index`. Interactive animation widgets load `assets/js/anim-kit.js` (`FIO.anim`).

## Widgets

```js
// assets/js/widgets/concept-tree.js
(function () {
  const S = { en: { search: 'Search…' }, 'zh-CN': { search: '搜索…' }, 'zh-TW': {...}, ja: {...}, de: {...} };
  FIO.widget('concept-tree', {
    mount(el, config, ctx) {
      // ctx.lang, ctx.theme ('light'|'dark'), ctx.reducedMotion,
      // ctx.t(S) -> merged dictionary for current language (en fallback),
      // ctx.tr(obj) -> obj[lang] ?? obj.en, ctx.esc(str), ctx.highlight(code, lang) -> HTML,
      // ctx.codeBlock(code, lang, {title, hl, noLn, compact}) -> DOM element (styled code block),
      // ctx.go(pageId, anchor?), ctx.require(['data/x.js']) -> Promise, ctx.openLean(thmName),
      // ctx.cssVar('--accent') -> computed colour (use for canvas), ctx.data === FIO.data
      // Height hint: config.height is exposed as CSS var --w-height on el.
      el.innerHTML = '…';
      return { destroy() { /* remove listeners, cancel rAF/timers */ } };
    }
  });
})();
```

* **Lazy loading:** widgets are NOT listed in `index.html`. When a page contains
  `data-widget="NAME"`, the runtime loads `assets/css/w-NAME.css` and `assets/js/widgets/NAME.js`
  on demand, then loads the widget's declared data dependencies, then calls `mount`:
  `FIO.widget('NAME', { deps: ['data/concepts.js'], mount(el, config, ctx) {…} })`.
  `ctx.require('data/other.js')` returns a Promise for extra scripts. A widget file may register
  several widgets, but each NAME must have its own file (create thin alias files if needed).
* Widgets are mounted lazily when scrolled near the viewport.
* Widgets are re-mounted on language/theme change; always clean up timers/rAF in `destroy`.
* Use only CSS custom properties for colors so light/dark both work (see list below).
  Prefix all widget CSS classes with `w-<widget>-` to avoid collisions.
* Widget CSS goes into `assets/css/w-<widget>.css`.
* Must be responsive (≥ 360 px wide) and keyboard accessible (buttons are `<button>`).
* Animations: respect `prefers-reduced-motion` (`ctx.reducedMotion`).
* Data comes from `FIO.data.*` (loaded globally before widgets).

### CSS custom properties (defined in docs.css for both themes)

`--bg --bg-elev --bg-sunken --bg-hover --fg --fg-muted --fg-subtle --border --border-strong
--accent --accent-2 --accent-soft --accent-fg --ok --ok-soft --warn --warn-soft --err --err-soft
--info --info-soft --violet --violet-soft --code-bg --code-fg --radius --radius-sm --shadow
--shadow-lg --font-sans --font-mono`
Graph/category palette: `--k-domain --k-concept --k-cpo --k-protocol --k-type --k-leaf --k-op`.
Syntax: `--syn-kw --syn-type --syn-str --syn-num --syn-com --syn-fn --syn-pp --syn-op`.

## Data globals

* `FIO.data.concepts` — concept tree (`data/concepts.js`)
* `FIO.data.cpo` — CPO network & print dispatch model (`data/cpo.js`)
* `FIO.data.lean` — generated from `documents/formal` (theorem list + sources)
* `FIO.data.bench` — generated benchmark results for the current commit
Localized strings inside data use `{ 'zh-CN': …, 'zh-TW': …, en: …, ja: …, de: … }`.

## Validation

Run `node documents/web/tools/check.mjs` — it loads every page/widget/data file in a sandbox,
checks the manifest, required languages, heading ids, internal links, widget names and
`String.raw` pitfalls. It must report 0 errors.

## Ground rules for agents

* Accuracy over volume: every API name, concept, header path and number must come from the
  source tree in `include/`, `examples/`, `benchmark/`, `documents/`, or be measured.
* Do not run git commands that change state (no checkout/stash/reset/commit/clean). The working
  tree contains unrelated uncommitted user changes.
* Disk space is very tight (~3 GB free). Clean temporary build trees you create.
