/* =========================================================================
   api-index widget: searchable, filterable index of all exported fast_io symbols
   ========================================================================= */
(function () {
  'use strict';
  const S = {
    'zh-CN': {
      search: '搜索 API 名称、命名空间或头文件…', kindAll: '全部类型', nsAll: '全部命名空间',
      kFunc: '函数', kManip: '操纵器/指示器', kConcept: '概念', kCpo: 'CPO 定制点', kType: '类型/模板', kAlias: '命名空间别名',
      colName: '符号', colNs: '命名空间', colKind: '类别', colDoc: '文档章节', colInc: '导出位置',
      showing: '显示 {a} / 共 {b} 项', showAll: '显示全部', undoc: '未关联', empty: '没有匹配的符号'
    },
    'zh-TW': {
      search: '搜尋 API 名稱、命名空間或標頭檔…', kindAll: '全部類型', nsAll: '全部命名空間',
      kFunc: '函式', kManip: '操縱器/指示器', kConcept: '概念', kCpo: 'CPO 客製點', kType: '型別/模板', kAlias: '命名空間別名',
      colName: '符號', colNs: '命名空間', colKind: '類別', colDoc: '文件章節', colInc: '匯出位置',
      showing: '顯示 {a} / 共 {b} 項', showAll: '顯示全部', undoc: '未關聯', empty: '沒有符合的符號'
    },
    en: {
      search: 'Filter by symbol name, namespace, or .inc…', kindAll: 'All kinds', nsAll: 'All namespaces',
      kFunc: 'Function', kManip: 'Manipulator', kConcept: 'Concept', kCpo: 'CPO Hook', kType: 'Type / Template', kAlias: 'Alias',
      colName: 'Symbol', colNs: 'Namespace', colKind: 'Kind', colDoc: 'Documentation Page', colInc: 'Module Export',
      showing: 'Showing {a} of {b}', showAll: 'Show all', undoc: 'undocumented', empty: 'No matching symbols'
    },
    ja: {
      search: 'シンボル名・名前空間・.inc で絞り込み…', kindAll: 'すべての種別', nsAll: 'すべての名前空間',
      kFunc: '関数', kManip: 'マニピュレータ', kConcept: 'コンセプト', kCpo: 'CPO フック', kType: '型 / テンプレート', kAlias: '別名',
      colName: 'シンボル', colNs: '名前空間', colKind: '種別', colDoc: 'ドキュメント', colInc: 'エクスポート',
      showing: '{b} 件中 {a} 件表示', showAll: 'すべて表示', undoc: '未関連', empty: '一致するシンボルがありません'
    },
    de: {
      search: 'Nach Symbol, Namensraum oder .inc filtern…', kindAll: 'Alle Arten', nsAll: 'Alle Namensräume',
      kFunc: 'Funktion', kManip: 'Manipulator', kConcept: 'Konzept', kCpo: 'CPO-Hook', kType: 'Typ / Template', kAlias: 'Alias',
      colName: 'Symbol', colNs: 'Namensraum', colKind: 'Art', colDoc: 'Dokumentationsseite', colInc: 'Export',
      showing: '{a} von {b} angezeigt', showAll: 'Alle zeigen', undoc: 'undokumentiert', empty: 'Keine passenden Symbole'
    }
  };

  FIO.widget('api-index', {
    deps: ['data/api.js'],
    mount(el, config, ctx) {
      const t = ctx.t(S);
      const data = (ctx.data.api && ctx.data.api.items) || [];
      const namespaces = [...new Set(data.map((x) => x.ns))].sort();
      let query = (config && config.q) || '';
      let kind = (config && config.kind) || 'all';
      let ns = (config && config.ns) || 'all';
      let limit = 180;

      const kindMap = {
        function: { lbl: t.kFunc, cls: 'info' },
        manip: { lbl: t.kManip, cls: 'warn' },
        concept: { lbl: t.kConcept, cls: '' },
        cpo: { lbl: t.kCpo, cls: 'violet' },
        type: { lbl: t.kType, cls: 'ok' },
        alias: { lbl: t.kAlias, cls: '' }
      };

      el.innerHTML =
        '<div class="w-toolbar w-api-bar">' +
        '<input type="search" class="w-input w-api-q" placeholder="' + ctx.esc(t.search) + '" value="' + ctx.esc(query) + '">' +
        '<select class="w-select w-api-kind">' +
        '<option value="all">' + ctx.esc(t.kindAll) + '</option>' +
        '<option value="function">' + ctx.esc(t.kFunc) + '</option>' +
        '<option value="manip">' + ctx.esc(t.kManip) + '</option>' +
        '<option value="concept">' + ctx.esc(t.kConcept) + '</option>' +
        '<option value="cpo">' + ctx.esc(t.kCpo) + '</option>' +
        '<option value="type">' + ctx.esc(t.kType) + '</option>' +
        '<option value="alias">' + ctx.esc(t.kAlias) + '</option>' +
        '</select>' +
        '<select class="w-select w-api-ns"><option value="all">' + ctx.esc(t.nsAll) + '</option>' +
        namespaces.map((x) => '<option value="' + ctx.esc(x) + '">' + ctx.esc(x) + '</option>').join('') +
        '</select>' +
        '<span class="w-api-count w-mono"></span>' +
        '</div>' +
        '<div class="w-api-body"><div class="table-wrap"><table class="w-api-tbl"><thead><tr>' +
        '<th>' + ctx.esc(t.colName) + '</th><th>' + ctx.esc(t.colNs) + '</th><th>' + ctx.esc(t.colKind) + '</th>' +
        '<th>' + ctx.esc(t.colDoc) + '</th><th>' + ctx.esc(t.colInc) + '</th></tr></thead><tbody></tbody></table></div>' +
        '<div class="w-api-more"></div></div>';

      const qEl = el.querySelector('.w-api-q');
      const kEl = el.querySelector('.w-api-kind');
      const nEl = el.querySelector('.w-api-ns');
      const cntEl = el.querySelector('.w-api-count');
      const tbody = el.querySelector('tbody');
      const moreEl = el.querySelector('.w-api-more');
      kEl.value = kind;
      nEl.value = ns;

      function render() {
        const ql = query.trim().toLowerCase();
        const filtered = data.filter((it) => {
          if (kind !== 'all' && it.k !== kind) return false;
          if (ns !== 'all' && it.ns !== ns) return false;
          if (!ql) return true;
          return it.n.toLowerCase().includes(ql) || it.ns.toLowerCase().includes(ql) || it.inc.toLowerCase().includes(ql);
        });
        const slice = filtered.slice(0, limit);
        cntEl.textContent = t.showing.replace('{a}', slice.length).replace('{b}', filtered.length);
        if (!slice.length) {
          tbody.innerHTML = '<tr><td colspan="5" class="w-api-empty">' + ctx.esc(t.empty) + '</td></tr>';
          moreEl.innerHTML = '';
          return;
        }
        tbody.innerHTML = slice.map((it) => {
          const km = kindMap[it.k] || { lbl: it.k, cls: '' };
          const docCell = it.p
            ? '<a href="#/' + ctx.esc(it.p) + '">' + ctx.esc(FIO.pageTitle ? FIO.pageTitle(it.p) : it.p) + '</a>'
            : '<span class="badge err">' + ctx.esc(t.undoc) + '</span>';
          return '<tr>' +
            '<td><code>' + ctx.esc(it.n) + '</code></td>' +
            '<td class="w-mono w-api-ns-cell">' + ctx.esc(it.ns) + '</td>' +
            '<td><span class="badge ' + km.cls + '">' + ctx.esc(km.lbl) + '</span></td>' +
            '<td>' + docCell + '</td>' +
            '<td class="w-mono">' + ctx.esc(it.inc) + ':' + it.ln + '</td>' +
            '</tr>';
        }).join('');

        if (filtered.length > limit) {
          moreEl.innerHTML = '<button type="button" class="w-btn">' + ctx.esc(t.showAll) + ' (' + filtered.length + ')</button>';
          moreEl.firstChild.addEventListener('click', () => { limit = filtered.length; render(); });
        } else {
          moreEl.innerHTML = '';
        }
      }

      qEl.addEventListener('input', () => { query = qEl.value; limit = 180; render(); });
      kEl.addEventListener('change', () => { kind = kEl.value; limit = 180; render(); });
      nEl.addEventListener('change', () => { ns = nEl.value; limit = 180; render(); });
      render();
      return { destroy() {} };
    }
  });
})();
