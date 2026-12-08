/*
 * Concept Tree Explorer Widget (`FIO.widget('concept-tree', ...)`)
 * Pure tree/filter/satisfaction helpers exported on `window.FIO_CONCEPT_TREE_PURE`.
 *
 * Edge orientation in FIO.data.concepts:
 *   refines:      [childIdx, parentIdx, 0]  (child refines parent)
 *   uses:         [userIdx, usedIdx, 1]
 *   requires_cpo: [conceptIdx, cpoIdx, 2]
 *   op_domain:    [hubOrOpIdx, targetIdx, 3]
 *   layer:        [layerHubIdx, targetIdx, 4]
 */
(function () {
  var HUB_LAYER = {
    'hub:V': 'value',
    'hub:S': 'stream',
    'hub:P': 'positioned',
    'hub:R': 'region'
  };

  var CORE_HUBS = ['hub:V', 'hub:S', 'hub:P', 'hub:R'];

  function normalizeRoot(root) {
    if (!root || root === 'all') return 'all';
    if (root === 'V' || root === 'S' || root === 'P' || root === 'R') return 'hub:' + root;
    return root;
  }

  function buildIndex(conceptsData) {
    var nodes = (conceptsData && conceptsData.nodes) || [];
    var edges = (conceptsData && conceptsData.edges) || [];
    var edgeTypes = (conceptsData && conceptsData.edgeTypes) || ['refines', 'uses', 'requires_cpo', 'op_domain', 'layer'];
    var files = (conceptsData && conceptsData.files) || [];
    var layers = (conceptsData && conceptsData.layers) || [];

    var byId = {};
    var i;
    for (i = 0; i < nodes.length; ++i) {
      byId[nodes[i].id] = i;
    }

    var parents = new Array(nodes.length);   // nodeIdx -> [parentConceptIdx...]
    var children = new Array(nodes.length);  // nodeIdx -> [childConceptIdx...]
    var cpos = new Array(nodes.length);      // nodeIdx -> [cpoIdx...]
    var uses = new Array(nodes.length);      // nodeIdx -> [usedIdx...]
    var layerRoots = {};                     // layerHubId -> Set-like map of targetIdx -> true
    var opDomainConcepts = {};               // conceptIdx -> true if attached from op:*

    for (i = 0; i < nodes.length; ++i) {
      parents[i] = [];
      children[i] = [];
      cpos[i] = [];
      uses[i] = [];
    }

    var ET_REFINES = edgeTypes.indexOf('refines');
    var ET_USES = edgeTypes.indexOf('uses');
    var ET_CPO = edgeTypes.indexOf('requires_cpo');
    var ET_OPDOM = edgeTypes.indexOf('op_domain');
    var ET_LAYER = edgeTypes.indexOf('layer');

    for (i = 0; i < edges.length; ++i) {
      var e = edges[i];
      var s = e[0], d = e[1], t = e[2];
      if (t === ET_REFINES) {
        parents[s].push(d);
        children[d].push(s);
      } else if (t === ET_USES) {
        uses[s].push(d);
      } else if (t === ET_CPO) {
        cpos[s].push(d);
      } else if (t === ET_OPDOM) {
        if (nodes[d] && nodes[d].k === 'concept') opDomainConcepts[d] = true;
      } else if (t === ET_LAYER) {
        if (nodes[s] && nodes[s].k === 'hub') {
          if (!layerRoots[nodes[s].id]) layerRoots[nodes[s].id] = {};
          layerRoots[nodes[s].id][d] = true;
        }
      }
    }

    // Collect remaining layer hubs in stable order
    var otherHubs = [];
    for (i = 0; i < nodes.length; ++i) {
      var n = nodes[i];
      if (n.k === 'hub' && n.id.indexOf('layer:') === 0) {
        var lname = n.id.slice(6);
        if (lname !== 'value' && lname !== 'stream' && lname !== 'positioned' && lname !== 'region') {
          otherHubs.push(n.id);
        }
      }
    }

    return {
      data: conceptsData,
      nodes: nodes,
      files: files,
      layers: layers,
      byId: byId,
      parents: parents,
      children: children,
      cpos: cpos,
      uses: uses,
      layerRoots: layerRoots,
      opDomainConcepts: opDomainConcepts,
      hubOrder: CORE_HUBS.concat(otherHubs)
    };
  }

  function buildSubtree(index, nodeIdx, publicOnly, layerFilter, ancestors, depth, maxTreeDepth) {
    var node = index.nodes[nodeIdx];
    if (!node) return null;
    if (node.k === 'concept') {
      if (publicOnly && node.v === 0) return null;
      if (layerFilter && layerFilter !== 'all' && node.l !== layerFilter) return null;
    }

    var childIndices = index.children[nodeIdx] || [];
    var childNodes = [];
    if (depth < maxTreeDepth) {
      var nextAnc = Object.create(ancestors);
      nextAnc[nodeIdx] = true;
      for (var i = 0; i < childIndices.length; ++i) {
        var ci = childIndices[i];
        if (nextAnc[ci]) continue;
        var cn = index.nodes[ci];
        if (!cn || cn.k !== 'concept') continue;
        if (publicOnly && cn.v === 0) continue;
        if (layerFilter && layerFilter !== 'all' && cn.l !== layerFilter) continue;
        var sub = buildSubtree(index, ci, publicOnly, layerFilter, nextAnc, depth + 1, maxTreeDepth);
        if (sub) childNodes.push(sub);
      }
      childNodes.sort(function (a, b) {
        if (b.descendants !== a.descendants) return b.descendants - a.descendants;
        return a.node.id < b.node.id ? -1 : a.node.id > b.node.id ? 1 : 0;
      });
    }

    var desc = childNodes.length;
    for (var j = 0; j < childNodes.length; ++j) desc += childNodes[j].descendants;

    return {
      key: node.id,
      idx: nodeIdx,
      node: node,
      isHub: node.k === 'hub',
      children: childNodes,
      descendants: desc
    };
  }

  function hubTopConcepts(index, hubId, publicOnly, layerFilter) {
    var layerName = HUB_LAYER[hubId] || (hubId.indexOf('layer:') === 0 ? hubId.slice(6) : null);
    var inLayer = {};
    var candidates = [];
    var i;

    for (i = 0; i < index.nodes.length; ++i) {
      var n = index.nodes[i];
      if (!n || n.k !== 'concept') continue;
      if (layerName && n.l !== layerName) continue;
      if (publicOnly && n.v === 0) continue;
      if (layerFilter && layerFilter !== 'all' && n.l !== layerFilter) continue;
      inLayer[i] = true;
      candidates.push(i);
    }

    var layerHubKey = layerName ? ('layer:' + layerName) : hubId;
    var explicitRoots = index.layerRoots[layerHubKey] || {};

    var roots = [];
    for (i = 0; i < candidates.length; ++i) {
      var ci = candidates[i];
      var pars = index.parents[ci];
      var hasVisibleInLayerParent = false;
      for (var p = 0; p < pars.length; ++p) {
        if (inLayer[pars[p]]) {
          hasVisibleInLayerParent = true;
          break;
        }
      }
      if (!hasVisibleInLayerParent) roots.push(ci);
    }

    var nodes = [];
    var anc = {};
    for (i = 0; i < roots.length; ++i) {
      var sub = buildSubtree(index, roots[i], publicOnly, layerFilter, anc, 1, 10);
      if (sub) {
        sub._priority = (index.opDomainConcepts[roots[i]] ? 4 : 0) +
                        (explicitRoots[roots[i]] ? 2 : 0) +
                        (sub.descendants > 0 ? 1 : 0);
        nodes.push(sub);
      }
    }

    nodes.sort(function (a, b) {
      if (b._priority !== a._priority) return b._priority - a._priority;
      if (b.descendants !== a.descendants) return b.descendants - a.descendants;
      return a.node.id < b.node.id ? -1 : a.node.id > b.node.id ? 1 : 0;
    });
    return nodes;
  }

  function buildHubForest(index, opts) {
    var o = opts || {};
    var root = normalizeRoot(o.root || 'all');
    var publicOnly = o.publicOnly !== false;
    var layerFilter = o.layer || 'all';

    // Direct concept root
    if (root !== 'all' && root.indexOf('hub:') !== 0 && root.indexOf('layer:') !== 0) {
      var cIdx = index.byId[root];
      if (typeof cIdx === 'number') {
        var single = buildSubtree(index, cIdx, false, 'all', {}, 0, 12);
        return single ? [single] : [];
      }
    }

    var hubIds = [];
    if (root === 'all') {
      hubIds = index.hubOrder.slice();
    } else if (typeof index.byId[root] === 'number') {
      hubIds = [root];
    } else {
      hubIds = CORE_HUBS.slice();
    }

    var forest = [];
    for (var i = 0; i < hubIds.length; ++i) {
      var hid = hubIds[i];
      var hIdx = index.byId[hid];
      if (typeof hIdx !== 'number') continue;
      var hNode = index.nodes[hIdx];
      if (layerFilter !== 'all' && hNode.l !== layerFilter) continue;
      var top = hubTopConcepts(index, hid, publicOnly, layerFilter);
      if (layerFilter !== 'all' && top.length === 0) continue;
      var desc = top.length;
      for (var j = 0; j < top.length; ++j) desc += top[j].descendants;
      forest.push({
        key: hNode.id,
        idx: hIdx,
        node: hNode,
        isHub: true,
        children: top,
        descendants: desc
      });
    }
    return forest;
  }

  function matchesQuery(node, q, lang) {
    if (!q) return true;
    var needle = q.toLowerCase();
    if (node.id && node.id.toLowerCase().indexOf(needle) !== -1) return true;
    if (node.n && node.n.toLowerCase().indexOf(needle) !== -1) return true;
    if (node.doc && node.doc.toLowerCase().indexOf(needle) !== -1) return true;
    if (node.b && node.b.toLowerCase().indexOf(needle) !== -1) return true;
    if (node.s && lang && node.s[lang] && String(node.s[lang]).toLowerCase().indexOf(needle) !== -1) return true;
    if (node.s && node.s.en && String(node.s.en).toLowerCase().indexOf(needle) !== -1) return true;
    return false;
  }

  function filterTree(treeNodes, query, lang) {
    var q = (query || '').trim();
    if (!q) return treeNodes;

    function visit(item) {
      var selfMatch = matchesQuery(item.node, q, lang);
      var keptKids = [];
      for (var i = 0; i < item.children.length; ++i) {
        var k = visit(item.children[i]);
        if (k) keptKids.push(k);
      }
      if (!selfMatch && keptKids.length === 0) return null;
      return {
        key: item.key,
        idx: item.idx,
        node: item.node,
        isHub: item.isHub,
        children: keptKids.length ? keptKids : (selfMatch ? item.children : []),
        descendants: item.descendants,
        matched: selfMatch
      };
    }

    var out = [];
    for (var i = 0; i < treeNodes.length; ++i) {
      var r = visit(treeNodes[i]);
      if (r) out.push(r);
    }
    return out;
  }

  function getSatisfactionForConcept(conceptId, satisfactionData) {
    if (!satisfactionData || !Array.isArray(satisfactionData.concepts)) {
      return { probed: false, satisfied: [], unsatisfied: [], compiler: '' };
    }
    var ci = satisfactionData.concepts.indexOf(conceptId);
    if (ci === -1) {
      return { probed: false, satisfied: [], unsatisfied: [], compiler: satisfactionData.compiler || '' };
    }
    var row = (satisfactionData.matrix && satisfactionData.matrix[ci]) || [];
    var types = satisfactionData.types || [];
    var satisfied = [];
    var unsatisfied = [];
    for (var ti = 0; ti < types.length; ++ti) {
      if (row[ti] === 1) satisfied.push(types[ti]);
      else unsatisfied.push(types[ti]);
    }
    return {
      probed: true,
      satisfied: satisfied,
      unsatisfied: unsatisfied,
      compiler: satisfactionData.compiler || ''
    };
  }

  var root = typeof window !== 'undefined' ? window : globalThis;
  root.FIO_CONCEPT_TREE_PURE = {
    HUB_LAYER: HUB_LAYER,
    CORE_HUBS: CORE_HUBS,
    normalizeRoot: normalizeRoot,
    buildIndex: buildIndex,
    buildHubForest: buildHubForest,
    filterTree: filterTree,
    getSatisfactionForConcept: getSatisfactionForConcept
  };

  if (typeof root.FIO === 'undefined' || !root.FIO.widget) return;

  var I18N = {
    en: {
      root: 'Root hub',
      allHubs: 'All hubs (V/S/P/R + layers)',
      layer: 'Layer',
      allLayers: 'All layers',
      search: 'Filter concepts, CPOs, requires...',
      depth: 'Depth',
      publicOnly: 'Public only',
      expandAll: 'Expand all',
      collapseAll: 'Collapse all',
      tabDef: 'Concept Definition',
      tabSat: 'Types satisfying this concept',
      noMatch: 'No concepts match the current filters.',
      selectHint: 'Select any concept or hub in the tree to inspect its definition and satisfied C++ types.',
      summary: 'Summary',
      doc: 'Documentation',
      templateParams: 'Template parameters',
      requiresBody: 'Requires constraint',
      cpos: 'Required CPOs',
      parents: 'Refines (parents)',
      children: 'Refined by (children)',
      source: 'Definition',
      satYes: 'Satisfied types',
      satNo: 'Unsatisfied probed types',
      notProbed: 'This concept is not in the 36-concept live C++26 probe matrix. Click a parent/child concept with a green matrix badge (e.g. stream_output_device, positioned_output_device, region_output_device, reserve_printable) to inspect compiler-checked types.',
      visibilityPublic: 'public API',
      visibilityInternal: 'internal detail',
      hubDesc: 'Architectural hub organizing related fast_io concepts. Expand nodes in the tree to inspect concrete C++20 concepts.',
      shownSuffix: 'visible'
    },
    'zh-CN': {
      root: '根枢纽',
      allHubs: '全部枢纽 (V/S/P/R + 层)',
      layer: '层级',
      allLayers: '全部层级',
      search: '搜索概念、CPO 或 requires 约束...',
      depth: '展开深度',
      publicOnly: '仅公开概念',
      expandAll: '全部展开',
      collapseAll: '全部折叠',
      tabDef: '概念定义',
      tabSat: '满足该概念的类型',
      noMatch: '没有符合当前筛选条件的概念。',
      selectHint: '在左侧树中选择任意概念或枢纽，查看其定义与实测满足类型。',
      summary: '摘要',
      doc: '文档注释',
      templateParams: '模板参数',
      requiresBody: 'requires 约束体',
      cpos: '依赖的 CPO',
      parents: '精化自（父概念）',
      children: '被以下概念精化（子概念）',
      source: '源码位置',
      satYes: '满足此概念的 C++ 类型',
      satNo: '不满足的探测类型',
      notProbed: '该概念不在 36 个 C++26 实测概念矩阵中。请选择带绿色矩阵标记的父/子概念（如 stream_output_device、positioned_output_device、region_output_device、reserve_printable）查看编译器实测结果。',
      visibilityPublic: '公开概念',
      visibilityInternal: '内部细节',
      hubDesc: '用于组织相关 fast_io 概念的架构枢纽，展开树节点即可查看具体 C++20 概念。',
      shownSuffix: '个节点'
    },
    'zh-TW': {
      root: '根樞紐',
      allHubs: '全部樞紐 (V/S/P/R + 層級)',
      layer: '層級',
      allLayers: '全部層級',
      search: '搜尋概念、CPO 或 requires 約束...',
      depth: '展開深度',
      publicOnly: '僅公開概念',
      expandAll: '全部展開',
      collapseAll: '全部摺疊',
      tabDef: '概念定義',
      tabSat: '滿足該概念的型別',
      noMatch: '沒有符合目前篩選條件的概念。',
      selectHint: '在左側樹狀圖中選擇任意概念或樞紐，檢視其定義與實測滿足型別。',
      summary: '摘要',
      doc: '文件註解',
      templateParams: '樣板參數',
      requiresBody: 'requires 約束主體',
      cpos: '依賴的 CPO',
      parents: '精化自（父概念）',
      children: '被以下概念精化（子概念）',
      source: '原始碼位置',
      satYes: '滿足此概念的 C++ 型別',
      satNo: '不滿足的探測型別',
      notProbed: '該概念未列入 36 個 C++26 實測概念矩陣。請點選帶有綠色矩陣標記的父／子概念（例如 stream_output_device、positioned_output_device、region_output_device、reserve_printable）檢視編譯器實測結果。',
      visibilityPublic: '公開概念',
      visibilityInternal: '內部細節',
      hubDesc: '組織相關 fast_io 概念的架構樞紐，展開樹狀節點即可檢視具體 C++20 概念。',
      shownSuffix: '個節點'
    },
    ja: {
      root: 'ルートハブ',
      allHubs: '全ハブ (V/S/P/R + レイヤー)',
      layer: 'レイヤー',
      allLayers: '全レイヤー',
      search: 'Concept・CPO・requires を検索...',
      depth: '展開深度',
      publicOnly: '公開のみ',
      expandAll: 'すべて展開',
      collapseAll: 'すべて折りたたむ',
      tabDef: 'Concept 定義',
      tabSat: 'この Concept を満たす型',
      noMatch: '現在の条件に一致する Concept がありません。',
      selectHint: '左のツリーから Concept またはハブを選択すると定義と実測型が表示されます。',
      summary: '概要',
      doc: 'ドキュメント',
      templateParams: 'テンプレート引数',
      requiresBody: 'requires 制約本体',
      cpos: '必要な CPO',
      parents: '親 Concept (refines)',
      children: '子 Concept (refined by)',
      source: '定義箇所',
      satYes: '充足する型',
      satNo: '非充足のプローブ型',
      notProbed: 'この Concept は 36 種類の C++26 実測マトリクス対象外です。緑バッジ付きの関連 Concept（stream_output_device, positioned_output_device, region_output_device, reserve_printable など）を選択してください。',
      visibilityPublic: '公開 API',
      visibilityInternal: '内部詳細',
      hubDesc: '関連する fast_io Concept 群のハブです。ツリーを展開して具体的な C++20 Concept を確認してください。',
      shownSuffix: '件'
    },
    de: {
      root: 'Wurzel-Hub',
      allHubs: 'Alle Hubs (V/S/P/R + Layer)',
      layer: 'Schicht',
      allLayers: 'Alle Schichten',
      search: 'Konzepte, CPOs, requires filtern...',
      depth: 'Tiefe',
      publicOnly: 'Nur öffentliche',
      expandAll: 'Alle ausklappen',
      collapseAll: 'Alle einklappen',
      tabDef: 'Konzept-Definition',
      tabSat: 'Typen, die dieses Konzept erfüllen',
      noMatch: 'Keine Konzepte entsprechen dem Filter.',
      selectHint: 'Wählen Sie links ein Konzept oder einen Hub, um Definition und getestete C++-Typen anzuzeigen.',
      summary: 'Zusammenfassung',
      doc: 'Dokumentation',
      templateParams: 'Template-Parameter',
      requiresBody: 'Requires-Bedingung',
      cpos: 'Benötigte CPOs',
      parents: 'Verfeinert (Eltern)',
      children: 'Verfeinert durch (Kinder)',
      source: 'Quellcode',
      satYes: 'Erfüllende Typen',
      satNo: 'Nicht erfüllende Typen',
      notProbed: 'Dieses Konzept ist nicht in der 36-Konzepte-C++26-Matrix enthalten. Wählen Sie ein grün markiertes Konzept (z. B. stream_output_device, positioned_output_device, region_output_device, reserve_printable).',
      visibilityPublic: 'Öffentliche API',
      visibilityInternal: 'Internes Detail',
      hubDesc: 'Architektur-Hub für zusammengehörige fast_io-Konzepte. Klappen Sie Knoten auf, um einzelne C++20-Konzepte zu prüfen.',
      shownSuffix: 'sichtbar'
    }
  };

  FIO.widget('concept-tree', {
    deps: ['data/concepts.js', 'data/satisfaction.js'],
    mount: function (el, config, ctx) {
      var lang = I18N[ctx.lang] ? ctx.lang : 'en';
      var L = I18N[lang];
      var esc = ctx.esc;

      var conceptsData = (root.FIO && root.FIO.data && root.FIO.data.concepts) || { nodes: [], edges: [], edgeTypes: [], files: [], layers: [] };
      var satData = (root.FIO && root.FIO.data && root.FIO.data.satisfaction) || null;
      var index = buildIndex(conceptsData);

      var state = {
        root: normalizeRoot((config && config.root) || 'hub:S'),
        layer: (config && config.layer) || 'all',
        expandDepth: typeof (config && config.expandDepth) === 'number' ? config.expandDepth : 2,
        publicOnly: (config && config.publicOnly) !== false,
        query: '',
        tab: 'def',
        selectedId: null,
        expanded: {},
        collapsed: {}
      };

      el.classList.add('wct-root');
      el.innerHTML =
        '<div class="wct-toolbar">' +
          '<label class="w-label">' + esc(L.root) + ' ' +
            '<select class="w-select" data-role="root-sel"></select>' +
          '</label>' +
          '<label class="w-label">' + esc(L.layer) + ' ' +
            '<select class="w-select" data-role="layer-sel"></select>' +
          '</label>' +
          '<input class="w-input wct-search" type="search" data-role="search" placeholder="' + esc(L.search) + '">' +
          '<label class="wct-depth-wrap">' + esc(L.depth) +
            '<input class="w-range" type="range" min="1" max="5" step="1" data-role="depth-range">' +
            '<span class="w-mono" data-role="depth-val"></span>' +
          '</label>' +
          '<label class="wct-toggle"><input type="checkbox" data-role="pub-chk"> ' + esc(L.publicOnly) + '</label>' +
          '<button type="button" class="w-btn" data-act="expand-all">' + esc(L.expandAll) + '</button>' +
          '<button type="button" class="w-btn" data-act="collapse-all">' + esc(L.collapseAll) + '</button>' +
          '<span class="wct-stats" data-role="stats"></span>' +
        '</div>' +
        '<div class="wct-split">' +
          '<div class="wct-tree-pane" data-role="tree-pane" role="tree"></div>' +
          '<div class="wct-detail-pane" data-role="detail-pane"></div>' +
        '</div>';

      var q = function (role) { return el.querySelector('[data-role="' + role + '"]'); };
      var rootSel = q('root-sel');
      var layerSel = q('layer-sel');
      var searchInput = q('search');
      var depthRange = q('depth-range');
      var depthVal = q('depth-val');
      var pubChk = q('pub-chk');
      var statsEl = q('stats');
      var treePane = q('tree-pane');
      var detailPane = q('detail-pane');

      // Populate selects
      var rootOptions = '<option value="all">' + esc(L.allHubs) + '</option>';
      for (var i = 0; i < index.hubOrder.length; ++i) {
        var hid = index.hubOrder[i];
        var hn = index.nodes[index.byId[hid]];
        var title = (hn && hn.title && (hn.title[ctx.lang] || hn.title.en)) || (hn && hn.n) || hid;
        rootOptions += '<option value="' + esc(hid) + '">' + esc(hid + ' — ' + title) + '</option>';
      }
      rootSel.innerHTML = rootOptions;

      var layerOptions = '<option value="all">' + esc(L.allLayers) + '</option>';
      for (i = 0; i < index.layers.length; ++i) {
        var lay = index.layers[i];
        var lid = typeof lay === 'string' ? lay : (lay && lay.id) || String(i);
        var ltitle = (lay && lay.title && (lay.title[ctx.lang] || lay.title.en)) || lid;
        layerOptions += '<option value="' + esc(lid) + '">' + esc(ltitle) + '</option>';
      }
      layerSel.innerHTML = layerOptions;

      function isOpen(item, level) {
        if (state.query.trim()) return true;
        if (state.collapsed[item.key]) return false;
        if (state.expanded[item.key]) return true;
        return level < state.expandDepth;
      }

      function countVisibleNodes(items) {
        var c = 0;
        for (var i = 0; i < items.length; ++i) {
          c += 1 + (items[i].children ? countVisibleNodes(items[i].children) : 0);
        }
        return c;
      }

      function firstConceptId(items) {
        for (var i = 0; i < items.length; ++i) {
          if (items[i].node.k === 'concept') return items[i].key;
          if (items[i].children.length) {
            var hit = firstConceptId(items[i].children);
            if (hit) return hit;
          }
        }
        return items.length ? items[0].key : null;
      }

      function collectKeys(items, into) {
        for (var i = 0; i < items.length; ++i) {
          into.push(items[i].key);
          if (items[i].children.length) collectKeys(items[i].children, into);
        }
      }

      function renderBranch(items, level) {
        var html = '<ul class="wct-tree-list" role="' + (level === 0 ? 'presentation' : 'group') + '">';
        for (var i = 0; i < items.length; ++i) {
          var item = items[i];
          var hasKids = item.children && item.children.length > 0;
          var open = hasKids && isOpen(item, level);
          var sel = item.key === state.selectedId;
          var n = item.node;
          var satInfo = getSatisfactionForConcept(n.id, satData);
          var displayName = item.isHub
            ? (((n.title && (n.title[ctx.lang] || n.title.en)) || n.n) + ' (' + n.id + ')')
            : n.id;

          html += '<li role="treeitem" aria-expanded="' + (hasKids ? String(open) : 'false') + '" aria-selected="' + String(sel) + '">' +
            '<div class="wct-row' + (sel ? ' selected' : '') + '" tabindex="0" data-sel="' + esc(item.key) + '">' +
              '<button type="button" class="wct-exp' + (hasKids ? '' : ' leaf') + '" data-exp="' + esc(item.key) + '" aria-label="Toggle">' +
                (hasKids ? (open ? '▾' : '▸') : '•') +
              '</button>' +
              '<span class="wct-name' + (item.isHub ? ' is-hub' : (n.v === 0 ? ' is-internal' : '')) + '">' + esc(displayName) + '</span>' +
              '<span class="wct-badges">' +
                (satInfo.probed ? '<span class="wct-mini-badge has-sat">' + satInfo.satisfied.length + ' types</span>' : '') +
                (n.l ? '<span class="wct-mini-badge">' + esc(n.l) + '</span>' : '') +
              '</span>' +
            '</div>';
          if (hasKids && open) {
            html += renderBranch(item.children, level + 1);
          }
          html += '</li>';
        }
        html += '</ul>';
        return html;
      }

      function renderDetail() {
        var nodeIdx = state.selectedId ? index.byId[state.selectedId] : undefined;
        var node = typeof nodeIdx === 'number' ? index.nodes[nodeIdx] : null;
        if (!node) {
          detailPane.innerHTML = '<div class="wct-empty">' + esc(L.selectHint) + '</div>';
          return;
        }

        var satInfo = getSatisfactionForConcept(node.id, satData);
        var filePath = (typeof node.f === 'number' && index.files[node.f]) ? index.files[node.f] : '';
        var visBadge = node.k === 'hub'
          ? '<span class="badge">' + esc(node.id) + '</span>'
          : '<span class="badge ' + (node.v === 1 ? 'ok' : '') + '">' + esc(node.v === 1 ? L.visibilityPublic : L.visibilityInternal) + '</span>';
        var layerBadge = node.l ? '<span class="badge layer-' + esc(node.l) + '">' + esc(node.l) + '</span>' : '';
        var srcBadge = filePath
          ? '<a class="src" href="../../' + esc(filePath) + '" data-src="' + esc(filePath) + '" data-line="' + esc(String(node.ln || 1)) + '">' +
              esc(filePath + ':' + (node.ln || 1)) + '</a>'
          : '';

        var tabsHtml =
          '<div class="wct-tabs" role="tablist">' +
            '<button type="button" class="wct-tab" role="tab" data-tab="def" aria-selected="' + String(state.tab === 'def') + '">' + esc(L.tabDef) + '</button>' +
            '<button type="button" class="wct-tab" role="tab" data-tab="sat" aria-selected="' + String(state.tab === 'sat') + '">' +
              esc(L.tabSat) + (satInfo.probed ? ' (' + satInfo.satisfied.length + '/' + (satInfo.satisfied.length + satInfo.unsatisfied.length) + ')' : '') +
            '</button>' +
          '</div>';

        var bodyHtml = '';
        if (state.tab === 'sat') {
          if (!satInfo.probed) {
            bodyHtml = '<div class="wct-empty">' + esc(L.notProbed) + '</div>';
          } else {
            bodyHtml =
              (satInfo.compiler ? '<div class="wct-sat-meta">' + esc(satInfo.compiler) + '</div>' : '') +
              '<div class="wct-sat-cols">' +
                '<div class="wct-sat-box yes"><h5>' + esc(L.satYes) + ' (' + satInfo.satisfied.length + ')</h5>' +
                  '<div class="wct-type-list">' +
                    satInfo.satisfied.map(function (t) {
                      return '<span class="wct-type-tag yes" title="' + esc(t.cpp) + '">' + esc(t.id) + '</span>';
                    }).join('') +
                  '</div>' +
                '</div>' +
                '<div class="wct-sat-box no"><h5>' + esc(L.satNo) + ' (' + satInfo.unsatisfied.length + ')</h5>' +
                  '<div class="wct-type-list">' +
                    satInfo.unsatisfied.map(function (t) {
                      return '<span class="wct-type-tag no" title="' + esc(t.cpp) + '">' + esc(t.id) + '</span>';
                    }).join('') +
                  '</div>' +
                '</div>' +
              '</div>';
          }
        } else {
          if (node.k === 'hub') {
            var hubTitle = (node.title && (node.title[ctx.lang] || node.title.en)) || node.n;
            bodyHtml =
              '<p class="wct-doc-box"><strong>' + esc(hubTitle) + '</strong> — ' + esc(L.hubDesc) + '</p>';
          } else {
            var langSummary = node.s && (node.s[ctx.lang] || node.s.en);
            if (langSummary) {
              bodyHtml += '<div class="wct-summary-box"><strong>' + esc(L.summary) + ':</strong> ' + esc(langSummary) + '</div>';
            }
            if (node.doc) {
              bodyHtml += '<div><div class="w-label" style="margin-bottom:4px">' + esc(L.doc) + '</div>' +
                '<p class="wct-doc-box">' + esc(node.doc) + '</p></div>';
            }
            if (node.tp) {
              bodyHtml += '<div><div class="w-label" style="margin-bottom:4px">' + esc(L.templateParams) + '</div>' +
                '<pre class="wct-pre">template ' + esc(node.tp) + '\nconcept ' + esc(node.n) + '</pre></div>';
            }
            if (node.b) {
              var bodyFormatted = ctx.highlight ? ctx.highlight(node.b, 'cpp') : esc(node.b);
              bodyHtml += '<div><div class="w-label" style="margin-bottom:4px">' + esc(L.requiresBody) + '</div>' +
                '<pre class="wct-pre">' + bodyFormatted + '</pre></div>';
            }
            var cpoList = (index.cpos[nodeIdx] || []).map(function (ci) { return index.nodes[ci]; }).filter(Boolean);
            if (cpoList.length) {
              bodyHtml += '<div><div class="w-label" style="margin-bottom:5px">' + esc(L.cpos) + '</div>' +
                '<div class="wct-link-row">' +
                  cpoList.map(function (c) { return '<span class="w-chip">' + esc(c.n) + '</span>'; }).join('') +
                '</div></div>';
            }
            var parList = (index.parents[nodeIdx] || []).map(function (pi) { return index.nodes[pi]; }).filter(Boolean);
            if (parList.length) {
              bodyHtml += '<div><div class="w-label" style="margin-bottom:5px">' + esc(L.parents) + '</div>' +
                '<div class="wct-link-row">' +
                  parList.map(function (p) {
                    return '<button type="button" class="wct-rel-btn" data-jump="' + esc(p.id) + '">' + esc(p.id) + '</button>';
                  }).join('') +
                '</div></div>';
            }
            var childList = (index.children[nodeIdx] || []).map(function (ci) { return index.nodes[ci]; }).filter(Boolean);
            if (childList.length) {
              bodyHtml += '<div><div class="w-label" style="margin-bottom:5px">' + esc(L.children) + '</div>' +
                '<div class="wct-link-row">' +
                  childList.slice(0, 24).map(function (c) {
                    return '<button type="button" class="wct-rel-btn" data-jump="' + esc(c.id) + '">' + esc(c.id) + '</button>';
                  }).join('') +
                '</div></div>';
            }
          }
        }

        detailPane.innerHTML =
          '<div class="wct-detail-head">' +
            '<div class="wct-detail-title-row">' +
              '<span class="wct-detail-id">' + esc(node.id) + '</span>' +
              '<span style="display:inline-flex;gap:6px;align-items:center">' + layerBadge + visBadge + '</span>' +
            '</div>' +
            (srcBadge ? '<div>' + srcBadge + '</div>' : '') +
          '</div>' +
          tabsHtml +
          '<div class="wct-detail-body">' + bodyHtml + '</div>';
      }

      var currentTree = [];
      function render() {
        rootSel.value = state.root;
        layerSel.value = state.layer;
        depthRange.value = String(state.expandDepth);
        depthVal.textContent = String(state.expandDepth);
        pubChk.checked = state.publicOnly;
        if (searchInput.value !== state.query) searchInput.value = state.query;

        var rawForest = buildHubForest(index, {
          root: state.root,
          layer: state.layer,
          publicOnly: state.publicOnly
        });
        currentTree = filterTree(rawForest, state.query, ctx.lang);

        if (!state.selectedId || typeof index.byId[state.selectedId] !== 'number') {
          state.selectedId = firstConceptId(currentTree);
        }

        var visibleCount = countVisibleNodes(currentTree);
        statsEl.textContent = visibleCount + ' ' + L.shownSuffix;

        if (!currentTree.length) {
          treePane.innerHTML = '<div class="wct-empty">' + esc(L.noMatch) + '</div>';
        } else {
          treePane.innerHTML = renderBranch(currentTree, 0);
        }
        renderDetail();
      }

      rootSel.addEventListener('change', function () {
        state.root = rootSel.value;
        state.selectedId = null;
        render();
      });
      layerSel.addEventListener('change', function () {
        state.layer = layerSel.value;
        state.selectedId = null;
        render();
      });
      searchInput.addEventListener('input', function () {
        state.query = searchInput.value;
        render();
      });
      depthRange.addEventListener('input', function () {
        state.expandDepth = parseInt(depthRange.value, 10) || 2;
        state.expanded = {};
        state.collapsed = {};
        render();
      });
      pubChk.addEventListener('change', function () {
        state.publicOnly = pubChk.checked;
        render();
      });

      function closestAttr(node, stopEl, attr) {
        var cur = node;
        while (cur && cur !== stopEl) {
          if (cur.getAttribute && cur.getAttribute(attr) !== null) return cur;
          cur = cur.parentNode;
        }
        return null;
      }

      el.addEventListener('click', function (ev) {
        var t = ev.target;
        var expBtn = closestAttr(t, el, 'data-exp');
        if (expBtn && (!expBtn.classList || !expBtn.classList.contains('leaf'))) {
          if (ev.stopPropagation) ev.stopPropagation();
          var k = expBtn.getAttribute('data-exp');
          var rowLi = closestAttr(expBtn, el, 'aria-expanded');
          var isCurrentlyOpen = rowLi && rowLi.getAttribute('aria-expanded') === 'true';
          if (isCurrentlyOpen) {
            delete state.expanded[k];
            state.collapsed[k] = true;
          } else {
            delete state.collapsed[k];
            state.expanded[k] = true;
          }
          render();
          return;
        }
        var row = closestAttr(t, el, 'data-sel');
        if (row) {
          state.selectedId = row.getAttribute('data-sel');
          render();
          return;
        }
        var tabBtn = closestAttr(t, el, 'data-tab');
        if (tabBtn) {
          state.tab = tabBtn.getAttribute('data-tab');
          renderDetail();
          return;
        }
        var jumpBtn = closestAttr(t, el, 'data-jump');
        if (jumpBtn) {
          var targetId = jumpBtn.getAttribute('data-jump');
          var tIdx = index.byId[targetId];
          if (typeof tIdx === 'number' && index.nodes[tIdx].v === 0) state.publicOnly = false;
          state.selectedId = targetId;
          state.expanded[targetId] = true;
          render();
          return;
        }
        var actBtn = closestAttr(t, el, 'data-act');
        if (actBtn) {
          var act = actBtn.getAttribute('data-act');
          var keys = [];
          collectKeys(currentTree, keys);
          state.expanded = {};
          state.collapsed = {};
          if (act === 'expand-all') {
            for (var i = 0; i < keys.length; ++i) state.expanded[keys[i]] = true;
          } else {
            for (var j = 0; j < keys.length; ++j) state.collapsed[keys[j]] = true;
          }
          render();
        }
      });

      treePane.addEventListener('keydown', function (ev) {
        var row = closestAttr(ev.target, treePane, 'data-sel');
        if (!row) return;
        var k = row.getAttribute('data-sel');
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          state.selectedId = k;
          render();
        } else if (ev.key === 'ArrowRight') {
          ev.preventDefault();
          delete state.collapsed[k];
          state.expanded[k] = true;
          render();
        } else if (ev.key === 'ArrowLeft') {
          ev.preventDefault();
          delete state.expanded[k];
          state.collapsed[k] = true;
          render();
        }
      });

      render();
    }
  });
})();
