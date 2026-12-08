/* =========================================================================
   concept-network widget: interactive Canvas2D Explorer for the complete
   fast_io Concept / CPO / SRP / Layer dependency graph (all nodes & edges).
   Offline file:// compatible, Barnes-Hut quadtree force layout, spatial grid
   hit-testing, pan/zoom/keyboard nav, k-hop focus & inspector panel.
   ========================================================================= */
(function () {
  'use strict';

  const root = typeof window !== 'undefined' ? window : globalThis;
  const FIO = (root.FIO = root.FIO || {});
  FIO.widgets = FIO.widgets || {};
  if (typeof FIO.widget !== 'function') {
    FIO.widget = function (name, def) { FIO.widgets[name] = def; };
  }

  const S = {
    en: {
      searchPh: 'Search concept, CPO, or hub…',
      publicOnly: 'Public only',
      detailsShow: 'Show details',
      isolateHood: 'Scope: k-hop',
      fullGraph: 'Scope: All',
      hops: 'Hops k',
      layers: 'Layers',
      allLayers: 'All',
      noneLayers: 'None',
      kinds: 'Kinds',
      edges: 'Edges',
      kindHub: 'Hub',
      kindOp: 'Op',
      kindConcept: 'Concept',
      kindCpo: 'CPO',
      edgeRefines: 'refines',
      edgeUses: 'uses',
      edgeCpo: 'requires_cpo',
      edgeDomain: 'op_domain',
      edgeLayer: 'layer',
      zoomIn: 'Zoom in (+)',
      zoomOut: 'Zoom out (-)',
      fitView: 'Fit view (0)',
      relayout: 'Re-layout',
      clearSel: 'Clear',
      statsFmt: '{vis} / {tot} nodes · {edges} edges',
      settled: 'Settled',
      settling: 'Layout…',
      cached: 'Cached',
      inspectEmpty: 'Click any node on the canvas or pick from search to inspect its definition, C++ requires clause, source location, and k-hop neighbors.',
      kindLbl: 'Kind',
      layerLbl: 'Layer',
      visLbl: 'Visibility',
      visPublic: 'Public',
      visDetails: 'Details (internal)',
      cpoKindLbl: 'CPO Kind',
      defsCountLbl: 'Definitions',
      tparamsLbl: 'Template Parameters',
      requiresLbl: 'Requires Expression',
      summaryLbl: 'Summary',
      docLbl: 'Header Doc',
      sourceLbl: 'Source',
      outgoingLbl: 'Outgoing Dependencies',
      incomingLbl: 'Incoming Dependents',
      noNeighbors: 'None in active edge filters',
      navHint: 'Drag: pan · Wheel: zoom · Arrows: pan · +/-/0: zoom/fit · Esc: clear'
    },
    'zh-CN': {
      searchPh: '搜索概念、CPO 或中心节点…',
      publicOnly: '仅显示公开节点',
      detailsShow: '显示 details',
      isolateHood: '范围：k-hop 邻域',
      fullGraph: '范围：全图',
      hops: '跳数 k',
      layers: '概念层',
      allLayers: '全选',
      noneLayers: '清空',
      kinds: '节点类型',
      edges: '边类型',
      kindHub: '中心 Hub',
      kindOp: '操作 Op',
      kindConcept: '概念 Concept',
      kindCpo: '定制点 CPO',
      edgeRefines: 'refines 精化',
      edgeUses: 'uses 引用',
      edgeCpo: 'requires_cpo 依赖',
      edgeDomain: 'op_domain 域',
      edgeLayer: 'layer 分层',
      zoomIn: '放大 (+)',
      zoomOut: '缩小 (-)',
      fitView: '适配视图 (0)',
      relayout: '重新布局',
      clearSel: '清除选中',
      statsFmt: '{vis} / {tot} 节点 · {edges} 条边',
      settled: '已收敛',
      settling: '布局计算中…',
      cached: '已缓存',
      inspectEmpty: '点击画布中任意节点或通过搜索框选择，即可查看其 C++ 定义、requires 约束、源码位置及 k-hop 邻接关系。',
      kindLbl: '类型',
      layerLbl: '分层',
      visLbl: '可见性',
      visPublic: '公开 (public)',
      visDetails: '内部细节 (details)',
      cpoKindLbl: 'CPO 种类',
      defsCountLbl: '定义数',
      tparamsLbl: '模板参数',
      requiresLbl: 'Requires 约束表达式',
      summaryLbl: '摘要说明',
      docLbl: '头文件注释',
      sourceLbl: '源码位置',
      outgoingLbl: '出边（依赖项）',
      incomingLbl: '入边（被依赖项）',
      noNeighbors: '当前边过滤条件下无邻接节点',
      navHint: '拖拽平移 · 滚轮缩放 · 方向键平移 · +/-/0 缩放 · Esc 清除选中'
    },
    'zh-TW': {
      searchPh: '搜尋概念、CPO 或中心節點…',
      publicOnly: '僅顯示公開節點',
      detailsShow: '顯示 details',
      isolateHood: '範圍：k-hop 鄰域',
      fullGraph: '範圍：全圖',
      hops: '跳數 k',
      layers: '概念層',
      allLayers: '全選',
      noneLayers: '清空',
      kinds: '節點型別',
      edges: '邊型別',
      kindHub: '中心 Hub',
      kindOp: '操作 Op',
      kindConcept: '概念 Concept',
      kindCpo: '客製點 CPO',
      edgeRefines: 'refines 精化',
      edgeUses: 'uses 引用',
      edgeCpo: 'requires_cpo 相依',
      edgeDomain: 'op_domain 域',
      edgeLayer: 'layer 分層',
      zoomIn: '放大 (+)',
      zoomOut: '縮小 (-)',
      fitView: '適配檢視 (0)',
      relayout: '重新版面配置',
      clearSel: '清除選取',
      statsFmt: '{vis} / {tot} 節點 · {edges} 條邊',
      settled: '已收斂',
      settling: '版面計算中…',
      cached: '已快取',
      inspectEmpty: '點擊畫布中任意節點或透過搜尋框選取，即可檢視其 C++ 定義、requires 約束、原始碼位置與 k-hop 鄰接關係。',
      kindLbl: '型別',
      layerLbl: '分層',
      visLbl: '可見性',
      visPublic: '公開 (public)',
      visDetails: '內部細節 (details)',
      cpoKindLbl: 'CPO 種類',
      defsCountLbl: '定義數',
      tparamsLbl: '樣板參數',
      requiresLbl: 'Requires 約束運算式',
      summaryLbl: '摘要說明',
      docLbl: '標頭檔註解',
      sourceLbl: '原始碼位置',
      outgoingLbl: '出邊（相依項目）',
      incomingLbl: '入邊（被相依項目）',
      noNeighbors: '目前邊篩選條件下無鄰接節點',
      navHint: '拖曳平移 · 滾輪縮放 · 方向鍵平移 · +/-/0 縮放 · Esc 清除選取'
    },
    ja: {
      searchPh: 'コンセプト・CPO・ハブを検索…',
      publicOnly: '公開のみ',
      detailsShow: 'details を表示',
      isolateHood: '範囲: k-hop',
      fullGraph: '範囲: 全体',
      hops: 'ホップ数 k',
      layers: 'レイヤ',
      allLayers: 'すべて',
      noneLayers: '解除',
      kinds: 'ノード種別',
      edges: 'エッジ種別',
      kindHub: 'ハブ Hub',
      kindOp: '操作 Op',
      kindConcept: 'コンセプト',
      kindCpo: 'CPO',
      edgeRefines: 'refines',
      edgeUses: 'uses',
      edgeCpo: 'requires_cpo',
      edgeDomain: 'op_domain',
      edgeLayer: 'layer',
      zoomIn: '拡大 (+)',
      zoomOut: '縮小 (-)',
      fitView: '全体表示 (0)',
      relayout: '再配置',
      clearSel: '選択解除',
      statsFmt: '{vis} / {tot} ノード · {edges} エッジ',
      settled: '収束済',
      settling: '計算中…',
      cached: 'キャッシュ',
      inspectEmpty: 'キャンバス上のノードをクリックするか検索から選択すると、定義・requires 式・ソース位置・k-hop 隣接一覧を表示します。',
      kindLbl: '種別',
      layerLbl: 'レイヤ',
      visLbl: '公開範囲',
      visPublic: '公開 (public)',
      visDetails: '内部詳細 (details)',
      cpoKindLbl: 'CPO 種別',
      defsCountLbl: '定義数',
      tparamsLbl: 'テンプレート引数',
      requiresLbl: 'Requires 式',
      summaryLbl: '概要',
      docLbl: 'ヘッダコメント',
      sourceLbl: 'ソース',
      outgoingLbl: '依存先 (Outgoing)',
      incomingLbl: '被依存 (Incoming)',
      noNeighbors: '有効なエッジ条件では隣接ノードなし',
      navHint: 'ドラッグ: 移動 · ホイール: ズーム · 矢印: 移動 · +/-/0: ズーム · Esc: 解除'
    },
    de: {
      searchPh: 'Konzept, CPO oder Hub suchen…',
      publicOnly: 'Nur öffentlich',
      detailsShow: 'Details zeigen',
      isolateHood: 'Bereich: k-hop',
      fullGraph: 'Bereich: Alle',
      hops: 'Hops k',
      layers: 'Schichten',
      allLayers: 'Alle',
      noneLayers: 'Keine',
      kinds: 'Knotenarten',
      edges: 'Kantentypen',
      kindHub: 'Hub',
      kindOp: 'Op',
      kindConcept: 'Konzept',
      kindCpo: 'CPO',
      edgeRefines: 'refines',
      edgeUses: 'uses',
      edgeCpo: 'requires_cpo',
      edgeDomain: 'op_domain',
      edgeLayer: 'layer',
      zoomIn: 'Vergrößern (+)',
      zoomOut: 'Verkleinern (-)',
      fitView: 'Einpassen (0)',
      relayout: 'Neu anordnen',
      clearSel: 'Leeren',
      statsFmt: '{vis} / {tot} Knoten · {edges} Kanten',
      settled: 'Stabil',
      settling: 'Layout…',
      cached: 'Zwischengespeichert',
      inspectEmpty: 'Klicken Sie auf einen Knoten oder wählen Sie über die Suche, um Definition, requires-Klausel, Quelle und k-hop-Nachbarn anzuzeigen.',
      kindLbl: 'Art',
      layerLbl: 'Schicht',
      visLbl: 'Sichtbarkeit',
      visPublic: 'Öffentlich',
      visDetails: 'Intern (details)',
      cpoKindLbl: 'CPO-Art',
      defsCountLbl: 'Definitionen',
      tparamsLbl: 'Template-Parameter',
      requiresLbl: 'Requires-Ausdruck',
      summaryLbl: 'Zusammenfassung',
      docLbl: 'Header-Doku',
      sourceLbl: 'Quelle',
      outgoingLbl: 'Ausgehende Abhängigkeiten',
      incomingLbl: 'Eingehende Abhängige',
      noNeighbors: 'Keine Nachbarn unter aktiven Kantenfiltern',
      navHint: 'Ziehen: Verschieben · Rad: Zoom · Pfeile: Verschieben · +/-/0: Zoom · Esc: Leeren'
    }
  };

  const LAYER_ORDER = [
    'value', 'stream', 'positioned', 'region', 'tx', 'parallel', 'async',
    'transcode', 'format', 'alloc', 'dsal', 'platform', 'other'
  ];

  const LAYER_FALLBACK_COLORS = {
    value: '#4f46e5',
    stream: '#2563eb',
    positioned: '#0891b2',
    region: '#0d9488',
    tx: '#dc2626',
    parallel: '#d97706',
    async: '#9333ea',
    transcode: '#db2777',
    format: '#0284c7',
    alloc: '#65a30d',
    dsal: '#059669',
    platform: '#475569',
    other: '#78716c',
    cpo: '#ea580c'
  };

  const EDGE_TYPES = ['refines', 'uses', 'requires_cpo', 'op_domain', 'layer'];
  const KIND_ORDER = ['hub', 'op', 'concept', 'cpo'];

  /* Deterministic Mulberry32 PRNG */
  function makeRng(seed) {
    let s = (seed >>> 0) || 0x6d2b79f5;
    return function () {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* -------------------------------------------------------------------------
     Pure graph model & algorithms (exported on window.FIO_CONCEPT_NETWORK_PURE)
     ------------------------------------------------------------------------- */
  function buildGraph(data) {
    if (!data || !Array.isArray(data.nodes) || !Array.isArray(data.edges)) {
      throw new Error('concept-network: invalid concepts data');
    }
    const N = data.nodes.length;
    const M = data.edges.length;
    const edgeTypes = Array.isArray(data.edgeTypes) && data.edgeTypes.length ? data.edgeTypes.slice() : EDGE_TYPES.slice();
    const layers = Array.isArray(data.layers) ? data.layers.slice() : LAYER_ORDER.map((id) => ({ id, title: { en: id } }));
    const files = Array.isArray(data.files) ? data.files.slice() : [];

    const byId = new Map();
    const byName = new Map();
    const adjOut = new Array(N);
    const adjIn = new Array(N);
    const degree = new Uint16Array(N);
    for (let i = 0; i < N; i++) {
      adjOut[i] = [];
      adjIn[i] = [];
    }

    const nodes = data.nodes.map((raw, idx) => {
      const n = {
        idx,
        id: raw.id,
        k: raw.k || 'concept',
        n: raw.n || raw.id,
        l: raw.l || (raw.k === 'cpo' ? 'cpo' : 'other'),
        rawLayer: raw.l || null,
        v: raw.v === 0 ? 0 : 1,
        isDetails: raw.v === 0,
        f: raw.f,
        ln: raw.ln || 1,
        ns: raw.ns || '',
        q: raw.q || raw.n || raw.id,
        tp: raw.tp || '',
        b: raw.b || '',
        d: raw.d || 0,
        doc: raw.doc || '',
        ck: raw.ck || '',
        nd: raw.nd || 0,
        ds: raw.ds || [],
        title: raw.title || null,
        sig: raw.sig || '',
        s: raw.s || null,
        alt: raw.alt || null,
        raw
      };
      byId.set(n.id, idx);
      if (!byName.has(n.n)) byName.set(n.n, []);
      byName.get(n.n).push(idx);
      return n;
    });

    const edges = new Array(M);
    for (let ei = 0; ei < M; ei++) {
      const e = data.edges[ei];
      const a = e[0];
      const b = e[1];
      const t = e[2];
      const tName = edgeTypes[t] || 'uses';
      edges[ei] = { idx: ei, a, b, t, type: tName };
      if (a >= 0 && a < N && b >= 0 && b < N) {
        adjOut[a].push({ to: b, ei, t, type: tName });
        adjIn[b].push({ from: a, ei, t, type: tName });
        degree[a]++;
        degree[b]++;
      }
    }

    /* Infer effective display layer for CPOs lacking rawLayer from incoming concepts */
    for (let i = 0; i < N; i++) {
      const nd = nodes[i];
      if (!nd.rawLayer && nd.k === 'cpo') {
        const counts = Object.create(null);
        for (const inc of adjIn[i]) {
          const srcL = nodes[inc.from].rawLayer;
          if (srcL) counts[srcL] = (counts[srcL] || 0) + 1;
        }
        let bestL = 'stream';
        let bestC = -1;
        for (const k of Object.keys(counts)) {
          if (counts[k] > bestC) { bestC = counts[k]; bestL = k; }
        }
        nd.inferredLayer = bestL;
      } else {
        nd.inferredLayer = nd.rawLayer || 'other';
      }
      nd.degree = degree[i];
    }

    const stats = data.stats || {};
    const signature = String(data.generated || '') + ':' + N + ':' + M;

    return {
      nodes,
      edges,
      byId,
      byName,
      adjOut,
      adjIn,
      degree,
      layers,
      edgeTypes,
      files,
      stats,
      signature
    };
  }

  function resolveNodeIndex(graph, ref) {
    if (ref == null) return -1;
    if (typeof ref === 'number') return ref >= 0 && ref < graph.nodes.length ? ref : -1;
    const str = String(ref).trim();
    if (!str) return -1;
    if (graph.byId.has(str)) return graph.byId.get(str);
    const opId = 'op:' + str;
    if (graph.byId.has(opId)) return graph.byId.get(opId);
    const hubId = 'hub:' + str;
    if (graph.byId.has(hubId)) return graph.byId.get(hubId);
    const layerId = 'layer:' + str;
    if (graph.byId.has(layerId)) return graph.byId.get(layerId);
    const cpoId = 'cpo:' + str;
    if (graph.byId.has(cpoId)) return graph.byId.get(cpoId);
    const list = graph.byName.get(str);
    if (list && list.length) {
      const pri = { op: 0, hub: 1, concept: 2, cpo: 3 };
      const sorted = list.slice().sort((a, b) => {
        const na = graph.nodes[a];
        const nb = graph.nodes[b];
        if (na.v !== nb.v) return nb.v - na.v;
        const pa = pri[na.k] ?? 9;
        const pb = pri[nb.k] ?? 9;
        if (pa !== pb) return pa - pb;
        return nb.degree - na.degree;
      });
      return sorted[0];
    }
    const lower = str.toLowerCase();
    for (const nd of graph.nodes) {
      if (nd.q.toLowerCase() === lower || nd.n.toLowerCase() === lower) return nd.idx;
    }
    return -1;
  }

  function neighbors(graph, idOrIdx, k, edgeTypes) {
    const startIdx = resolveNodeIndex(graph, idOrIdx);
    const hops = Math.max(1, Math.min(3, Number(k) || 1));
    const allowed = edgeTypes
      ? (edgeTypes instanceof Set ? edgeTypes : new Set(edgeTypes))
      : new Set(graph.edgeTypes);

    const nodeSet = new Set();
    const distMap = new Map();
    const edgeIndices = [];

    if (startIdx < 0) {
      return { centerIdx: -1, nodeSet, distMap, edgeIndices, incomingByType: {}, outgoingByType: {} };
    }

    const q = [startIdx];
    nodeSet.add(startIdx);
    distMap.set(startIdx, 0);

    let head = 0;
    while (head < q.length) {
      const u = q[head++];
      const du = distMap.get(u);
      if (du >= hops) continue;
      for (const e of graph.adjOut[u]) {
        if (!allowed.has(e.type)) continue;
        if (!nodeSet.has(e.to)) {
          nodeSet.add(e.to);
          distMap.set(e.to, du + 1);
          q.push(e.to);
        }
      }
      for (const e of graph.adjIn[u]) {
        if (!allowed.has(e.type)) continue;
        if (!nodeSet.has(e.from)) {
          nodeSet.add(e.from);
          distMap.set(e.from, du + 1);
          q.push(e.from);
        }
      }
    }

    for (let ei = 0; ei < graph.edges.length; ei++) {
      const e = graph.edges[ei];
      if (!allowed.has(e.type)) continue;
      if (nodeSet.has(e.a) && nodeSet.has(e.b)) edgeIndices.push(ei);
    }

    const incomingByType = Object.create(null);
    const outgoingByType = Object.create(null);
    for (const e of graph.adjOut[startIdx]) {
      if (!allowed.has(e.type)) continue;
      (outgoingByType[e.type] = outgoingByType[e.type] || []).push(e.to);
    }
    for (const e of graph.adjIn[startIdx]) {
      if (!allowed.has(e.type)) continue;
      (incomingByType[e.type] = incomingByType[e.type] || []).push(e.from);
    }

    return { centerIdx: startIdx, nodeSet, distMap, edgeIndices, incomingByType, outgoingByType };
  }

  function filterNodes(graph, opts) {
    opts = opts || {};
    const N = graph.nodes.length;
    const mask = new Uint8Array(N);
    const layerSet = opts.layers && opts.layers.length
      ? (opts.layers instanceof Set ? opts.layers : new Set(opts.layers))
      : null;
    const kindSet = opts.kinds && opts.kinds.length
      ? (opts.kinds instanceof Set ? opts.kinds : new Set(opts.kinds))
      : null;
    const publicOnly = !!opts.publicOnly;
    const q = opts.query ? String(opts.query).trim().toLowerCase() : '';
    const scopeSet = opts.scopeSet instanceof Set ? opts.scopeSet : null;

    let visibleCount = 0;
    const matchedIndices = [];
    for (let i = 0; i < N; i++) {
      const nd = graph.nodes[i];
      if (scopeSet && !scopeSet.has(i)) continue;
      if (publicOnly && nd.v === 0) continue;
      if (kindSet && !kindSet.has(nd.k)) continue;
      if (layerSet) {
        const effL = nd.k === 'cpo' ? (nd.rawLayer || nd.inferredLayer) : nd.l;
        if (!layerSet.has(effL)) continue;
      }
      if (q) {
        const hay = (nd.n + ' ' + nd.q + ' ' + nd.id).toLowerCase();
        if (!hay.includes(q)) continue;
      }
      mask[i] = 1;
      visibleCount++;
      matchedIndices.push(i);
    }
    return { mask, visibleCount, matchedIndices };
  }

  /* -------------------------------------------------------------------------
     Barnes-Hut Quadtree + deterministic force layout
     ------------------------------------------------------------------------- */
  function createLayoutState(graph, opts) {
    opts = opts || {};
    const N = graph.nodes.length;
    const x = new Float64Array(N);
    const y = new Float64Array(N);
    const vx = new Float64Array(N);
    const vy = new Float64Array(N);
    const mass = new Float64Array(N);

    const layerAngle = new Map();
    const L = LAYER_ORDER.length;
    for (let li = 0; li < L; li++) {
      layerAngle.set(LAYER_ORDER[li], (li / L) * Math.PI * 2 - Math.PI / 2);
    }

    const rng = makeRng(opts.seed || 0x9e3779b9);
    for (let i = 0; i < N; i++) {
      const nd = graph.nodes[i];
      const ang = layerAngle.has(nd.inferredLayer) ? layerAngle.get(nd.inferredLayer) : 0;
      let r;
      let jitterA;
      let jitterR;
      if (nd.k === 'op') {
        r = 65;
        jitterA = (rng() - 0.5) * 0.7;
        jitterR = (rng() - 0.5) * 24;
        mass[i] = 3.2;
      } else if (nd.k === 'hub') {
        r = nd.id.startsWith('hub:') ? 120 : 255;
        jitterA = (rng() - 0.5) * 0.12;
        jitterR = (rng() - 0.5) * 20;
        mass[i] = 3.6;
      } else if (nd.k === 'concept') {
        r = nd.v === 1 ? 305 + (nd.d || 0) * 18 : 420 + (nd.d || 0) * 14;
        jitterA = (rng() - 0.5) * 0.42;
        jitterR = (rng() - 0.5) * 110;
        mass[i] = nd.v === 1 ? 1.25 : 0.85;
      } else {
        /* CPO */
        r = 490;
        jitterA = (rng() - 0.5) * 0.48;
        jitterR = (rng() - 0.5) * 120;
        mass[i] = 0.75;
      }
      const a = ang + jitterA;
      const rr = Math.max(18, r + jitterR);
      x[i] = Math.cos(a) * rr;
      y[i] = Math.sin(a) * rr;
    }

    return {
      N,
      x,
      y,
      vx,
      vy,
      mass,
      layerAngle,
      alpha: 1.0,
      stepCount: 0,
      converged: false
    };
  }

  function makeQuadNode(cx, cy, half) {
    return {
      cx, cy, half,
      mass: 0,
      mx: 0,
      my: 0,
      body: -1,
      nw: null, ne: null, sw: null, se: null
    };
  }

  function insertBody(node, idx, bx, by, bm, depth) {
    if (node.mass === 0) {
      node.mass = bm;
      node.mx = bx;
      node.my = by;
      node.body = idx;
      return;
    }
    const totM = node.mass + bm;
    node.mx = (node.mx * node.mass + bx * bm) / totM;
    node.my = (node.my * node.mass + by * bm) / totM;
    node.mass = totM;

    if (depth >= 20 || node.half < 0.05) {
      /* Coincident or ultra-dense cell: aggregate mass without deeper split */
      return;
    }

    if (node.body >= 0) {
      const oldIdx = node.body;
      node.body = -1;
      const qx = node._oldx;
      const qy = node._oldy;
      const qm = node._oldm;
      pushToChild(node, oldIdx, qx, qy, qm, depth);
    }
    pushToChild(node, idx, bx, by, bm, depth);
  }

  function pushToChild(node, idx, bx, by, bm, depth) {
    const h2 = node.half * 0.5;
    const east = bx >= node.cx;
    const south = by >= node.cy;
    let child;
    if (!east && !south) {
      if (!node.nw) node.nw = makeQuadNode(node.cx - h2, node.cy - h2, h2);
      child = node.nw;
    } else if (east && !south) {
      if (!node.ne) node.ne = makeQuadNode(node.cx + h2, node.cy - h2, h2);
      child = node.ne;
    } else if (!east && south) {
      if (!node.sw) node.sw = makeQuadNode(node.cx - h2, node.cy + h2, h2);
      child = node.sw;
    } else {
      if (!node.se) node.se = makeQuadNode(node.cx + h2, node.cy + h2, h2);
      child = node.se;
    }
    if (child.mass === 0) {
      child._oldx = bx;
      child._oldy = by;
      child._oldm = bm;
    }
    insertBody(child, idx, bx, by, bm, depth + 1);
  }

  function buildQuadtree(x, y, mass, N) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < N; i++) {
      const xi = x[i], yi = y[i];
      if (xi < minX) minX = xi;
      if (yi < minY) minY = yi;
      if (xi > maxX) maxX = xi;
      if (yi > maxY) maxY = yi;
    }
    if (!Number.isFinite(minX)) {
      return makeQuadNode(0, 0, 500);
    }
    const span = Math.max(maxX - minX, maxY - minY, 64);
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const rootNode = makeQuadNode(cx, cy, span * 0.55);
    for (let i = 0; i < N; i++) {
      if (i === 0) {
        rootNode._oldx = x[0];
        rootNode._oldy = y[0];
        rootNode._oldm = mass[0];
      }
      insertBody(rootNode, i, x[i], y[i], mass[i], 0);
    }
    return rootNode;
  }

  function applyRepulsion(qt, idx, bx, by, theta, repStrength, fxOut, fyOut) {
    const stack = [qt];
    let fx = 0, fy = 0;
    const thetaSq = theta * theta;
    while (stack.length > 0) {
      const node = stack.pop();
      if (!node || node.mass === 0) continue;
      if (node.body === idx) continue;
      const dx = bx - node.mx;
      const dy = by - node.my;
      const distSq = dx * dx + dy * dy + 16.0;
      const size = node.half * 2.0;
      if (node.body >= 0 || (size * size) < thetaSq * distSq) {
        const inv = 1.0 / distSq;
        const f = repStrength * node.mass * inv;
        fx += dx * f;
        fy += dy * f;
      } else {
        if (node.nw) stack.push(node.nw);
        if (node.ne) stack.push(node.ne);
        if (node.sw) stack.push(node.sw);
        if (node.se) stack.push(node.se);
      }
    }
    fxOut[idx] += fx;
    fyOut[idx] += fy;
  }

  function layoutStep(state, graph, opts) {
    opts = opts || {};
    const N = state.N;
    if (!N) return { alpha: 0, maxDisp: 0, converged: true };

    const alpha = state.alpha;
    const theta = opts.theta || 0.85;
    const repStrength = (opts.repulsion || 320.0) * alpha;
    const springBase = opts.spring || 0.045;
    const gravity = opts.gravity || 0.012;
    const sectorPull = opts.sectorPull || 0.018;
    const damping = opts.damping || 0.72;
    const maxVel = opts.maxVel || 28.0;

    const fx = new Float64Array(N);
    const fy = new Float64Array(N);

    /* 1. Barnes-Hut O(n log n) repulsion */
    const qt = buildQuadtree(state.x, state.y, state.mass, N);
    for (let i = 0; i < N; i++) {
      applyRepulsion(qt, i, state.x[i], state.y[i], theta, repStrength, fx, fy);
    }

    /* 2. Edge springs (Hooke attraction) */
    const edges = graph.edges;
    for (let ei = 0; ei < edges.length; ei++) {
      const e = edges[ei];
      const a = e.a, b = e.b;
      if (a < 0 || a >= N || b < 0 || b >= N) continue;
      const dx = state.x[b] - state.x[a];
      const dy = state.y[b] - state.y[a];
      const dist = Math.sqrt(dx * dx + dy * dy) || 1e-4;
      const ideal = e.type === 'layer' ? 78 : (e.type === 'refines' ? 52 : (e.type === 'op_domain' ? 95 : 64));
      const w = e.type === 'refines' ? 1.3 : (e.type === 'layer' ? 0.65 : (e.type === 'requires_cpo' ? 0.85 : 0.75));
      const k = springBase * w * alpha;
      const f = k * (dist - ideal);
      const ux = dx / dist;
      const uy = dy / dist;
      fx[a] += ux * f;
      fy[a] += uy * f;
      fx[b] -= ux * f;
      fy[b] -= uy * f;
    }

    /* 3. Center pull + gentle layer sector cohesion */
    for (let i = 0; i < N; i++) {
      const xi = state.x[i];
      const yi = state.y[i];
      fx[i] -= xi * gravity * alpha;
      fy[i] -= yi * gravity * alpha;
      const nd = graph.nodes[i];
      const ang = state.layerAngle.get(nd.inferredLayer);
      if (ang !== undefined) {
        const targetR = nd.k === 'op' ? 75 : (nd.k === 'hub' ? 230 : (nd.k === 'concept' ? 340 : 450));
        const tx = Math.cos(ang) * targetR;
        const ty = Math.sin(ang) * targetR;
        fx[i] += (tx - xi) * sectorPull * alpha;
        fy[i] += (ty - yi) * sectorPull * alpha;
      }
    }

    /* 4. Velocity integration with clamping */
    let maxDisp = 0;
    for (let i = 0; i < N; i++) {
      let nvx = (state.vx[i] + fx[i]) * damping;
      let nvy = (state.vy[i] + fy[i]) * damping;
      const spSq = nvx * nvx + nvy * nvy;
      if (spSq > maxVel * maxVel) {
        const sc = maxVel / Math.sqrt(spSq);
        nvx *= sc;
        nvy *= sc;
      }
      state.vx[i] = nvx;
      state.vy[i] = nvy;
      state.x[i] += nvx;
      state.y[i] += nvy;
      const disp = Math.sqrt(nvx * nvx + nvy * nvy);
      if (disp > maxDisp) maxDisp = disp;
    }

    state.stepCount++;
    state.alpha = Math.max(0.005, state.alpha * (opts.decay || 0.972));
    state.converged = state.alpha <= 0.015 || (state.stepCount > 30 && maxDisp < 0.12);
    return { alpha: state.alpha, maxDisp, converged: state.converged, stepCount: state.stepCount };
  }

  /* -------------------------------------------------------------------------
     Spatial grid index for O(1) hover / click hit-testing
     ------------------------------------------------------------------------- */
  function buildSpatialGrid(x, y, N, cellSize) {
    const cs = cellSize || 34;
    const buckets = new Map();
    for (let i = 0; i < N; i++) {
      const gx = Math.floor(x[i] / cs);
      const gy = Math.floor(y[i] / cs);
      const key = gx + ',' + gy;
      let arr = buckets.get(key);
      if (!arr) { arr = []; buckets.set(key, arr); }
      arr.push(i);
    }
    return { cs, buckets };
  }

  function hitTestGrid(grid, x, y, mask, graph, wx, wy, worldRadiusScale) {
    if (!grid) return -1;
    const cs = grid.cs;
    const gx = Math.floor(wx / cs);
    const gy = Math.floor(wy / cs);
    let best = -1;
    let bestScore = Infinity;
    const scale = worldRadiusScale || 1;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const arr = grid.buckets.get((gx + dx) + ',' + (gy + dy));
        if (!arr) continue;
        for (let k = 0; k < arr.length; k++) {
          const i = arr[k];
          if (mask && !mask[i]) continue;
          const nd = graph.nodes[i];
          const baseR = nd.k === 'hub' ? 14 : (nd.k === 'op' ? 12 : (nd.k === 'concept' ? 6.5 : 5));
          const hitR = (baseR + 5) / scale;
          const ddx = x[i] - wx;
          const ddy = y[i] - wy;
          const d2 = ddx * ddx + ddy * ddy;
          if (d2 <= hitR * hitR && d2 < bestScore) {
            bestScore = d2;
            best = i;
          }
        }
      }
    }
    return best;
  }

  root.FIO_CONCEPT_NETWORK_PURE = {
    buildGraph,
    neighbors,
    filterNodes,
    createLayoutState,
    buildQuadtree,
    layoutStep,
    resolveNodeIndex,
    buildSpatialGrid,
    hitTestGrid
  };

  /* -------------------------------------------------------------------------
     Widget mount
     ------------------------------------------------------------------------- */
  FIO.widget('concept-network', {
    deps: ['data/concepts.js'],
    mount(el, config, ctx) {
      const t = ctx.t(S);
      const data = (ctx.data && ctx.data.concepts) || (FIO.data && FIO.data.concepts);
      if (!data) {
        el.innerHTML = '<div class="w-error">concept-network: missing FIO.data.concepts</div>';
        return { destroy() {} };
      }

      const graph = buildGraph(data);
      const N = graph.nodes.length;
      const heightPx = Number(config && config.height) > 260 ? Number(config.height) : 540;
      el.style.setProperty('--w-cn-height', heightPx + 'px');

      /* Layer palette using CSS vars when available, with theme-safe fallbacks */
      const layerColors = {
        value: ctx.cssVar('--k-concept') || LAYER_FALLBACK_COLORS.value,
        stream: ctx.cssVar('--l-stream') || LAYER_FALLBACK_COLORS.stream,
        positioned: ctx.cssVar('--l-positioned') || LAYER_FALLBACK_COLORS.positioned,
        region: ctx.cssVar('--l-region') || LAYER_FALLBACK_COLORS.region,
        tx: ctx.cssVar('--l-tx') || LAYER_FALLBACK_COLORS.tx,
        parallel: ctx.cssVar('--l-parallel') || LAYER_FALLBACK_COLORS.parallel,
        async: ctx.cssVar('--l-async') || LAYER_FALLBACK_COLORS.async,
        transcode: ctx.cssVar('--k-op') || LAYER_FALLBACK_COLORS.transcode,
        format: ctx.cssVar('--info') || LAYER_FALLBACK_COLORS.format,
        alloc: ctx.cssVar('--ok') || LAYER_FALLBACK_COLORS.alloc,
        dsal: ctx.cssVar('--k-domain') || LAYER_FALLBACK_COLORS.dsal,
        platform: ctx.cssVar('--fg-muted') || LAYER_FALLBACK_COLORS.platform,
        other: ctx.cssVar('--fg-subtle') || LAYER_FALLBACK_COLORS.other,
        cpo: ctx.cssVar('--k-cpo') || LAYER_FALLBACK_COLORS.cpo
      };

      const uiState = {
        layers: new Set(
          Array.isArray(config && config.layers) && config.layers.length
            ? config.layers
            : LAYER_ORDER.concat(['cpo'])
        ),
        kinds: new Set(
          Array.isArray(config && config.kinds) && config.kinds.length
            ? config.kinds
            : KIND_ORDER
        ),
        edgeTypes: new Set(EDGE_TYPES),
        publicOnly: !!(config && config.publicOnly),
        isolateScope: Boolean(config && (config.isolateScope !== undefined ? config.isolateScope : config.focus)),
        hops: Math.max(1, Math.min(3, Number(config && config.hops) || 2)),
        query: '',
        selectedIdx: resolveNodeIndex(graph, config && config.focus),
        hoveredIdx: -1,
        camX: 0,
        camY: 0,
        scale: 0.72,
        dragging: false,
        dragStartX: 0,
        dragStartY: 0,
        dragMoved: false
      };

      const layout = createLayoutState(graph, { seed: 0x20260401 });
      const cacheKey = 'fio.cn.pos.' + graph.signature;
      let loadedFromCache = false;
      try {
        if (typeof localStorage !== 'undefined') {
          const rawCache = localStorage.getItem(cacheKey);
          if (rawCache) {
            const parsed = JSON.parse(rawCache);
            if (Array.isArray(parsed) && parsed.length === N * 2) {
              for (let i = 0; i < N; i++) {
                const px = Number(parsed[i * 2]);
                const py = Number(parsed[i * 2 + 1]);
                if (Number.isFinite(px) && Number.isFinite(py)) {
                  layout.x[i] = px;
                  layout.y[i] = py;
                }
              }
              layout.alpha = 0;
              layout.converged = true;
              loadedFromCache = true;
            }
          }
        }
      } catch (e) {}

      if (!loadedFromCache) {
        const warmSteps = ctx.reducedMotion ? 95 : 28;
        for (let s = 0; s < warmSteps; s++) {
          layoutStep(layout, graph);
        }
        if (ctx.reducedMotion) {
          layout.converged = true;
          layout.alpha = 0;
        }
      }

      /* Build UI shell */
      const layerChipsHtml = graph.layers.map((l) => {
        const lbl = (l.title && (l.title[ctx.lang] || l.title.en)) || l.id;
        const on = uiState.layers.has(l.id);
        return '<button type="button" class="w-cn-chip" data-layer="' + ctx.esc(l.id) + '" aria-pressed="' + on + '">' +
          '<i class="w-cn-dot" style="background:' + ctx.esc(layerColors[l.id] || '#888') + '"></i>' +
          '<span>' + ctx.esc(l.id) + '</span>' +
          '<span class="w-cn-chip-tip">' + ctx.esc(lbl) + '</span></button>';
      }).join('');

      const kindLabels = { hub: t.kindHub, op: t.kindOp, concept: t.kindConcept, cpo: t.kindCpo };
      const kindBtnsHtml = KIND_ORDER.map((k) => {
        const on = uiState.kinds.has(k);
        return '<button type="button" class="w-cn-chip" data-kind="' + k + '" aria-pressed="' + on + '">' +
          '<span class="w-cn-shape w-cn-shape-' + k + '"></span>' +
          ctx.esc(kindLabels[k] || k) + '</button>';
      }).join('');

      const edgeLabels = {
        refines: t.edgeRefines,
        uses: t.edgeUses,
        requires_cpo: t.edgeCpo,
        op_domain: t.edgeDomain,
        layer: t.edgeLayer
      };
      const edgeChecksHtml = EDGE_TYPES.map((et) => {
        const on = uiState.edgeTypes.has(et);
        return '<label class="w-cn-edge-chk" data-etype="' + et + '">' +
          '<input type="checkbox" value="' + et + '"' + (on ? ' checked' : '') + '>' +
          '<span class="w-cn-edge-sw w-cn-edge-' + et + '"></span>' +
          '<span>' + ctx.esc(edgeLabels[et] || et) + '</span></label>';
      }).join('');

      el.innerHTML =
        '<div class="w-cn-root">' +
          '<div class="w-toolbar w-cn-topbar">' +
            '<div class="w-cn-search-wrap">' +
              '<input type="search" class="w-input w-cn-search" placeholder="' + ctx.esc(t.searchPh) + '" aria-label="' + ctx.esc(t.searchPh) + '" autocomplete="off">' +
              '<ul class="w-cn-ac" hidden role="listbox"></ul>' +
            '</div>' +
            '<div class="w-cn-kind-row">' + kindBtnsHtml + '</div>' +
            '<label class="w-cn-toggle">' +
              '<input type="checkbox" class="w-cn-pub"' + (uiState.publicOnly ? ' checked' : '') + '>' +
              '<span>' + ctx.esc(t.publicOnly) + '</span>' +
            '</label>' +
            '<div class="w-cn-hops-wrap">' +
              '<label><span>' + ctx.esc(t.hops) + '</span>' +
              '<input type="range" class="w-range w-cn-hops" min="1" max="3" step="1" value="' + uiState.hops + '">' +
              '<b class="w-mono w-cn-hops-val">' + uiState.hops + '</b></label>' +
            '</div>' +
            '<button type="button" class="w-btn w-cn-scope" aria-pressed="false" hidden>' + ctx.esc(t.fullGraph) + '</button>' +
            '<div class="w-cn-zoom-btns">' +
              '<button type="button" class="w-btn w-cn-zin" title="' + ctx.esc(t.zoomIn) + '" aria-label="' + ctx.esc(t.zoomIn) + '">+</button>' +
              '<button type="button" class="w-btn w-cn-zout" title="' + ctx.esc(t.zoomOut) + '" aria-label="' + ctx.esc(t.zoomOut) + '">−</button>' +
              '<button type="button" class="w-btn w-cn-fit" title="' + ctx.esc(t.fitView) + '">' + ctx.esc(t.fitView) + '</button>' +
              '<button type="button" class="w-btn w-cn-relayout">' + ctx.esc(t.relayout) + '</button>' +
            '</div>' +
          '</div>' +
          '<div class="w-cn-subbar">' +
            '<div class="w-cn-layers-wrap">' +
              '<span class="w-label">' + ctx.esc(t.layers) + '</span>' +
              '<button type="button" class="w-cn-mini w-cn-lall">' + ctx.esc(t.allLayers) + '</button>' +
              '<button type="button" class="w-cn-mini w-cn-lnone">' + ctx.esc(t.noneLayers) + '</button>' +
              '<div class="w-cn-layer-chips">' + layerChipsHtml + '</div>' +
            '</div>' +
            '<div class="w-cn-edges-wrap">' +
              '<span class="w-label">' + ctx.esc(t.edges) + '</span>' +
              edgeChecksHtml +
            '</div>' +
          '</div>' +
          '<div class="w-cn-main">' +
            '<div class="w-cn-stage" tabindex="0" aria-label="Concept network canvas">' +
              '<canvas class="w-cn-canvas"></canvas>' +
              '<div class="w-cn-hud">' +
                '<span class="w-cn-stats w-mono"></span>' +
                '<span class="w-cn-phase badge info"></span>' +
              '</div>' +
              '<div class="w-cn-tooltip" hidden></div>' +
            '</div>' +
            '<aside class="w-cn-inspector">' +
              '<div class="w-cn-insp-body"></div>' +
            '</aside>' +
          '</div>' +
          '<div class="w-cn-hint">' + ctx.esc(t.navHint) + '</div>' +
        '</div>';

      const canvas = el.querySelector('.w-cn-canvas');
      const stage = el.querySelector('.w-cn-stage');
      const statsEl = el.querySelector('.w-cn-stats');
      const phaseEl = el.querySelector('.w-cn-phase');
      const tooltipEl = el.querySelector('.w-cn-tooltip');
      const inspBody = el.querySelector('.w-cn-insp-body');
      const searchInput = el.querySelector('.w-cn-search');
      const acList = el.querySelector('.w-cn-ac');
      const pubChk = el.querySelector('.w-cn-pub');
      const hopsRange = el.querySelector('.w-cn-hops');
      const hopsVal = el.querySelector('.w-cn-hops-val');
      const scopeBtn = el.querySelector('.w-cn-scope');

      let spatialGrid = buildSpatialGrid(layout.x, layout.y, N, 34);
      let activeHood = uiState.selectedIdx >= 0 ? neighbors(graph, uiState.selectedIdx, uiState.hops, uiState.edgeTypes) : null;
      let activeFilter = null;
      let rafId = 0;
      let drawScheduled = false;
      let destroyed = false;
      let acMatches = [];
      let acIdx = 0;

      function recomputeFilter() {
        const scopeSet = (uiState.isolateScope && activeHood && activeHood.centerIdx >= 0) ? activeHood.nodeSet : null;
        activeFilter = filterNodes(graph, {
          layers: uiState.layers,
          kinds: uiState.kinds,
          publicOnly: uiState.publicOnly,
          query: uiState.query,
          scopeSet
        });
        /* Always keep selected node & its 1..k-hop neighbors visible when focus is active unless isolated out */
        if (activeHood && activeHood.centerIdx >= 0 && !uiState.isolateScope) {
          if (!activeFilter.mask[activeHood.centerIdx]) {
            activeFilter.mask[activeHood.centerIdx] = 1;
            activeFilter.visibleCount++;
          }
        }
      }

      function saveCache() {
        try {
          if (typeof localStorage === 'undefined') return;
          const flat = new Array(N * 2);
          for (let i = 0; i < N; i++) {
            flat[i * 2] = Math.round(layout.x[i] * 10) / 10;
            flat[i * 2 + 1] = Math.round(layout.y[i] * 10) / 10;
          }
          localStorage.setItem(cacheKey, JSON.stringify(flat));
        } catch (e) {}
      }

      function stageDims() {
        const r = stage.getBoundingClientRect ? stage.getBoundingClientRect() : { width: 680, height: heightPx };
        return {
          w: Math.max(320, Math.round(r.width || 680)),
          h: Math.max(260, Math.round(r.height || heightPx))
        };
      }

      function fitView(nodeIndices) {
        const { w, h } = stageDims();
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        let count = 0;
        if (nodeIndices && nodeIndices.length) {
          for (const i of nodeIndices) {
            if (layout.x[i] < minX) minX = layout.x[i];
            if (layout.y[i] < minY) minY = layout.y[i];
            if (layout.x[i] > maxX) maxX = layout.x[i];
            if (layout.y[i] > maxY) maxY = layout.y[i];
            count++;
          }
        } else {
          for (let i = 0; i < N; i++) {
            if (activeFilter && !activeFilter.mask[i]) continue;
            if (layout.x[i] < minX) minX = layout.x[i];
            if (layout.y[i] < minY) minY = layout.y[i];
            if (layout.x[i] > maxX) maxX = layout.x[i];
            if (layout.y[i] > maxY) maxY = layout.y[i];
            count++;
          }
        }
        if (!count || !Number.isFinite(minX)) {
          uiState.camX = 0;
          uiState.camY = 0;
          uiState.scale = 0.65;
          return;
        }
        const bw = Math.max(180, maxX - minX + 280);
        const bh = Math.max(150, maxY - minY + 200);
        const nextScale = Math.max(0.14, Math.min(2.2, Math.min((w * 0.72) / bw, (h * 0.72) / bh)));
        uiState.camX = (minX + maxX) * 0.5;
        uiState.camY = (minY + maxY) * 0.5 - 16 / nextScale;
        uiState.scale = nextScale;
      }

      function draw() {
        drawScheduled = false;
        if (destroyed) return;
        const { w, h } = stageDims();
        const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
        if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
          canvas.width = Math.round(w * dpr);
          canvas.height = Math.round(h * dpr);
          if (canvas.style) {
            canvas.style.width = w + 'px';
            canvas.style.height = h + 'px';
          }
        }

        const c2d = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
        if (!c2d) {
          updateHud();
          return;
        }

        c2d.save();
        c2d.setTransform(dpr, 0, 0, dpr, 0, 0);
        c2d.clearRect(0, 0, w, h);

        const fgColor = ctx.cssVar('--fg') || '#0f172a';
        const fgMuted = ctx.cssVar('--fg-muted') || '#475569';
        const borderCol = ctx.cssVar('--border-strong') || '#94a3b8';
        const accentCol = ctx.cssVar('--accent') || '#4f46e5';
        const bgElev = ctx.cssVar('--bg-elev') || '#ffffff';

        const cx = w * 0.5;
        const cy = h * 0.5;
        const sc = uiState.scale;
        const camX = uiState.camX;
        const camY = uiState.camY;
        const mask = activeFilter ? activeFilter.mask : null;

        const hasFocus = !!(activeHood && activeHood.centerIdx >= 0);
        const hoodSet = hasFocus ? activeHood.nodeSet : null;

        /* 1. Draw edges batched by type for <16ms rendering */
        const edgeColors = {
          refines: accentCol,
          uses: borderCol,
          requires_cpo: layerColors.cpo,
          op_domain: layerColors.transcode,
          layer: fgMuted
        };

        let visibleEdges = 0;
        const focusBuckets = Object.create(null);
        const bgBuckets = Object.create(null);
        for (const et of EDGE_TYPES) {
          focusBuckets[et] = [];
          bgBuckets[et] = [];
        }

        for (let ei = 0; ei < graph.edges.length; ei++) {
          const e = graph.edges[ei];
          if (!uiState.edgeTypes.has(e.type)) continue;
          if (mask && (!mask[e.a] || !mask[e.b])) continue;
          visibleEdges++;
          if (hasFocus && hoodSet.has(e.a) && hoodSet.has(e.b)) {
            focusBuckets[e.type].push(e);
          } else {
            bgBuckets[e.type].push(e);
          }
        }

        c2d.save();
        c2d.translate(cx, cy);
        c2d.scale(sc, sc);
        c2d.translate(-camX, -camY);

        /* Background edges */
        for (const et of EDGE_TYPES) {
          const list = bgBuckets[et];
          if (!list.length) continue;
          c2d.beginPath();
          c2d.strokeStyle = edgeColors[et] || borderCol;
          c2d.lineWidth = (et === 'refines' ? 1.15 : 0.85) / sc;
          c2d.globalAlpha = hasFocus ? 0.08 : (et === 'layer' ? 0.22 : (et === 'uses' ? 0.24 : 0.34));
          if (et === 'requires_cpo' && c2d.setLineDash) c2d.setLineDash([4 / sc, 3 / sc]);
          else if (c2d.setLineDash) c2d.setLineDash([]);
          for (let i = 0; i < list.length; i++) {
            const e = list[i];
            c2d.moveTo(layout.x[e.a], layout.y[e.a]);
            c2d.lineTo(layout.x[e.b], layout.y[e.b]);
          }
          c2d.stroke();
        }

        /* Focused k-hop edges */
        if (hasFocus) {
          for (const et of EDGE_TYPES) {
            const list = focusBuckets[et];
            if (!list.length) continue;
            c2d.beginPath();
            c2d.strokeStyle = edgeColors[et] || accentCol;
            c2d.lineWidth = (et === 'refines' ? 2.1 : 1.5) / sc;
            c2d.globalAlpha = 0.85;
            if (et === 'requires_cpo' && c2d.setLineDash) c2d.setLineDash([5 / sc, 3 / sc]);
            else if (c2d.setLineDash) c2d.setLineDash([]);
            for (let i = 0; i < list.length; i++) {
              const e = list[i];
              c2d.moveTo(layout.x[e.a], layout.y[e.a]);
              c2d.lineTo(layout.x[e.b], layout.y[e.b]);
            }
            c2d.stroke();
          }
        }
        if (c2d.setLineDash) c2d.setLineDash([]);

        /* 2. Draw nodes */
        const labelsToDraw = [];
        for (let i = 0; i < N; i++) {
          if (mask && !mask[i]) continue;
          const nd = graph.nodes[i];
          const nx = layout.x[i];
          const ny = layout.y[i];

          const isSel = i === uiState.selectedIdx;
          const isHov = i === uiState.hoveredIdx;
          const inHood = hasFocus && hoodSet.has(i);
          const col = layerColors[nd.inferredLayer] || layerColors.other;

          let alpha = nd.v === 0 ? 0.34 : 0.92;
          if (hasFocus && !inHood) alpha = nd.v === 0 ? 0.08 : 0.16;
          if (isSel || isHov) alpha = 1.0;

          const baseR = nd.k === 'hub' ? 12.5 : (nd.k === 'op' ? 10.5 : (nd.k === 'concept' ? (nd.v === 1 ? 5.2 : 3.8) : 3.6));
          const r = (baseR + Math.min(3, Math.sqrt(nd.degree) * 0.45)) / Math.pow(sc, 0.35);

          c2d.globalAlpha = alpha;
          c2d.fillStyle = col;
          c2d.strokeStyle = (isSel || isHov) ? fgColor : bgElev;
          c2d.lineWidth = ((isSel || isHov) ? 2.4 : 1.0) / sc;

          c2d.beginPath();
          if (nd.k === 'hub') {
            /* Hexagon */
            for (let s = 0; s < 6; s++) {
              const a = (s * Math.PI) / 3;
              const px = nx + Math.cos(a) * r;
              const py = ny + Math.sin(a) * r;
              if (s === 0) c2d.moveTo(px, py);
              else c2d.lineTo(px, py);
            }
            c2d.closePath();
          } else if (nd.k === 'op') {
            /* Diamond */
            c2d.moveTo(nx, ny - r * 1.15);
            c2d.lineTo(nx + r * 1.15, ny);
            c2d.lineTo(nx, ny + r * 1.15);
            c2d.lineTo(nx - r * 1.15, ny);
            c2d.closePath();
          } else if (nd.k === 'cpo') {
            /* Small triangle */
            c2d.moveTo(nx, ny - r * 1.1);
            c2d.lineTo(nx + r * 0.95, ny + r * 0.75);
            c2d.lineTo(nx - r * 0.95, ny + r * 0.75);
            c2d.closePath();
          } else {
            /* Concept circle */
            c2d.arc(nx, ny, r, 0, Math.PI * 2);
          }
          c2d.fill();
          if (nd.k === 'hub' || nd.k === 'op' || isSel || isHov || inHood) c2d.stroke();

          if (isSel) {
            c2d.beginPath();
            c2d.arc(nx, ny, r + 4 / sc, 0, Math.PI * 2);
            c2d.strokeStyle = accentCol;
            c2d.lineWidth = 2 / sc;
            c2d.stroke();
          }

          const showLabel = isSel || isHov || nd.k === 'hub' || nd.k === 'op' ||
            (inHood && activeHood.distMap.get(i) <= 1) ||
            (inHood && sc >= 0.75) ||
            (sc >= 1.4 && nd.v === 1);
          if (showLabel) {
            labelsToDraw.push({ i, nd, nx, ny, r, isSel, isHov, inHood });
          }
        }

        /* 3. Draw crisp labels */
        c2d.textAlign = 'center';
        c2d.textBaseline = 'top';
        for (let k = 0; k < labelsToDraw.length; k++) {
          const item = labelsToDraw[k];
          const nd = item.nd;
          const fontPx = (nd.k === 'hub' || nd.k === 'op' || item.isSel) ? 12 : 10.5;
          c2d.font = (nd.k === 'hub' || nd.k === 'op' || item.isSel ? '600 ' : '500 ') + (fontPx / sc) + 'px sans-serif';
          c2d.globalAlpha = item.isSel || item.isHov || item.inHood ? 0.98 : (nd.v === 0 ? 0.45 : 0.85);
          c2d.fillStyle = fgColor;
          c2d.fillText(nd.n, item.nx, item.ny + item.r + 2.5 / sc);
        }

        c2d.restore();
        c2d.restore();

        updateHud(visibleEdges);
      }

      function updateHud(visibleEdges) {
        const vis = activeFilter ? activeFilter.visibleCount : N;
        const ec = visibleEdges != null ? visibleEdges : graph.edges.length;
        statsEl.textContent = t.statsFmt
          .replace('{vis}', String(vis))
          .replace('{tot}', String(N))
          .replace('{edges}', String(ec));
        phaseEl.textContent = layout.converged ? (loadedFromCache ? t.cached : t.settled) : t.settling;
        phaseEl.className = 'w-cn-phase badge ' + (layout.converged ? 'ok' : 'info');
      }

      function scheduleDraw() {
        if (drawScheduled || destroyed) return;
        drawScheduled = true;
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(draw);
        } else {
          draw();
        }
      }

      function tickLayout() {
        if (destroyed || layout.converged) return;
        const batch = 3;
        for (let i = 0; i < batch && !layout.converged; i++) {
          layoutStep(layout, graph);
        }
        spatialGrid = buildSpatialGrid(layout.x, layout.y, N, 34);
        draw();
        if (layout.converged) {
          saveCache();
        } else if (typeof requestAnimationFrame === 'function') {
          rafId = requestAnimationFrame(tickLayout);
        }
      }

      function renderInspector() {
        const idx = uiState.selectedIdx;
        if (idx < 0 || idx >= N) {
          scopeBtn.hidden = true;
          inspBody.innerHTML = '<p class="w-cn-empty">' + ctx.esc(t.inspectEmpty) + '</p>';
          return;
        }
        scopeBtn.hidden = false;
        scopeBtn.setAttribute('aria-pressed', String(uiState.isolateScope));
        scopeBtn.textContent = uiState.isolateScope ? t.isolateHood : t.fullGraph;

        const nd = graph.nodes[idx];
        const layerObj = graph.layers.find((x) => x.id === nd.inferredLayer);
        const layerTitle = (layerObj && layerObj.title && (layerObj.title[ctx.lang] || layerObj.title.en)) || nd.inferredLayer;
        const sum = nd.s ? (nd.s[ctx.lang] || nd.s.en || '') : '';
        const srcPath = nd.f != null && graph.files[nd.f] ? graph.files[nd.f] : '';
        const srcUrl = srcPath ? (FIO.REPO || '') + srcPath + (nd.ln ? '#L' + nd.ln : '') : '';
        const titleText = nd.title ? (nd.title[ctx.lang] || nd.title.en || nd.n) : '';

        let html =
          '<div class="w-cn-insp-head">' +
            '<div>' +
              '<h3 class="w-cn-insp-name"><code>' + ctx.esc(nd.n) + '</code></h3>' +
              (nd.q && nd.q !== nd.n ? '<div class="w-cn-insp-qual w-mono">' + ctx.esc(nd.q) + '</div>' : '') +
              (titleText && titleText !== nd.n ? '<div class="w-cn-insp-title">' + ctx.esc(titleText) + '</div>' : '') +
            '</div>' +
            '<button type="button" class="w-btn w-cn-clear-sel">' + ctx.esc(t.clearSel) + '</button>' +
          '</div>' +
          '<div class="w-cn-badges">' +
            '<span class="badge info">' + ctx.esc(nd.k.toUpperCase()) + '</span>' +
            '<span class="badge" style="--c:' + ctx.esc(layerColors[nd.inferredLayer] || '#888') + '">' + ctx.esc(layerTitle) + '</span>' +
            '<span class="badge ' + (nd.v === 1 ? 'ok' : 'warn') + '">' + ctx.esc(nd.v === 1 ? t.visPublic : t.visDetails) + '</span>' +
            (nd.ck ? '<span class="badge violet">' + ctx.esc(t.cpoKindLbl + ': ' + nd.ck + ' (' + nd.nd + ')') + '</span>' : '') +
          '</div>';

        if (sum) {
          html += '<div class="w-cn-sec"><div class="w-label">' + ctx.esc(t.summaryLbl) + '</div><p class="w-cn-sum">' + ctx.esc(sum) + '</p></div>';
        }
        if (nd.doc && nd.doc !== nd.n) {
          html += '<div class="w-cn-sec"><div class="w-label">' + ctx.esc(t.docLbl) + '</div><p class="w-cn-doc">' + ctx.esc(nd.doc) + '</p></div>';
        }
        if (nd.sig) {
          html += '<div class="w-cn-sec"><div class="w-label">Signature</div><pre class="w-cn-pre"><code>' + ctx.highlight(nd.sig, 'cpp') + '</code></pre></div>';
        }
        if (nd.tp) {
          html += '<div class="w-cn-sec"><div class="w-label">' + ctx.esc(t.tparamsLbl) + '</div><pre class="w-cn-pre"><code>' + ctx.highlight('template ' + nd.tp, 'cpp') + '</code></pre></div>';
        }
        if (nd.b) {
          html += '<div class="w-cn-sec"><div class="w-label">' + ctx.esc(t.requiresLbl) + '</div><pre class="w-cn-pre"><code>' + ctx.highlight(nd.b, 'cpp') + '</code></pre></div>';
        }
        if (srcPath) {
          html += '<div class="w-cn-sec"><div class="w-label">' + ctx.esc(t.sourceLbl) + '</div>' +
            '<a class="src" data-src="' + ctx.esc(srcPath) + '" data-line="' + ctx.esc(String(nd.ln)) + '" href="' + ctx.esc(srcUrl) + '" target="_blank" rel="noopener">' +
            ctx.esc(srcPath + ':' + nd.ln) + '</a></div>';
        }

        const renderGroup = (title, mapByType) => {
          const keys = EDGE_TYPES.filter((et) => mapByType[et] && mapByType[et].length);
          let out = '<div class="w-cn-sec"><div class="w-label">' + ctx.esc(title) + '</div>';
          if (!keys.length) {
            out += '<div class="w-cn-none">' + ctx.esc(t.noNeighbors) + '</div></div>';
            return out;
          }
          for (const et of keys) {
            const list = mapByType[et];
            out += '<div class="w-cn-nb-group"><span class="w-cn-nb-et">' + ctx.esc(et) + ' (' + list.length + ')</span><div class="w-cn-nb-list">';
            for (const targetIdx of list.slice(0, 40)) {
              const target = graph.nodes[targetIdx];
              out += '<button type="button" class="w-cn-nb-btn" data-nidx="' + targetIdx + '">' + ctx.esc(target.n) + '</button>';
            }
            if (list.length > 40) out += '<span class="w-cn-none">+' + (list.length - 40) + '</span>';
            out += '</div></div>';
          }
          out += '</div>';
          return out;
        };

        if (activeHood) {
          html += renderGroup(t.outgoingLbl, activeHood.outgoingByType);
          html += renderGroup(t.incomingLbl, activeHood.incomingByType);
        }

        inspBody.innerHTML = html;

        const clrBtn = inspBody.querySelector('.w-cn-clear-sel');
        if (clrBtn) {
          clrBtn.addEventListener('click', () => selectNode(-1, false));
        }
        inspBody.querySelectorAll('.w-cn-nb-btn').forEach((b) => {
          b.addEventListener('click', () => {
            const targetIdx = Number(b.dataset.nidx);
            selectNode(targetIdx, true);
          });
        });
      }

      function selectNode(idx, panTo) {
        uiState.selectedIdx = idx;
        if (idx >= 0) {
          activeHood = neighbors(graph, idx, uiState.hops, uiState.edgeTypes);
          if (panTo) {
            uiState.camX = layout.x[idx];
            uiState.camY = layout.y[idx];
            if (uiState.scale < 0.9) uiState.scale = 1.05;
          }
        } else {
          activeHood = null;
          uiState.isolateScope = false;
        }
        recomputeFilter();
        renderInspector();
        scheduleDraw();
      }

      function screenToWorld(clientX, clientY) {
        const rect = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : { left: 0, top: 0, width: 680, height: heightPx };
        const sx = clientX - rect.left - rect.width * 0.5;
        const sy = clientY - rect.top - rect.height * 0.5;
        return {
          wx: uiState.camX + sx / uiState.scale,
          wy: uiState.camY + sy / uiState.scale
        };
      }

      /* Interactions: mouse / pointer pan & hit-test */
      function onPointerDown(ev) {
        if (ev.button !== undefined && ev.button !== 0) return;
        uiState.dragging = true;
        uiState.dragMoved = false;
        uiState.dragStartX = ev.clientX;
        uiState.dragStartY = ev.clientY;
        uiState.origCamX = uiState.camX;
        uiState.origCamY = uiState.camY;
      }
      function onPointerMove(ev) {
        if (uiState.dragging) {
          const dx = ev.clientX - uiState.dragStartX;
          const dy = ev.clientY - uiState.dragStartY;
          if (Math.abs(dx) > 3 || Math.abs(dy) > 3) uiState.dragMoved = true;
          uiState.camX = uiState.origCamX - dx / uiState.scale;
          uiState.camY = uiState.origCamY - dy / uiState.scale;
          scheduleDraw();
          return;
        }
        const { wx, wy } = screenToWorld(ev.clientX, ev.clientY);
        const hit = hitTestGrid(spatialGrid, layout.x, layout.y, activeFilter ? activeFilter.mask : null, graph, wx, wy, uiState.scale);
        if (hit !== uiState.hoveredIdx) {
          uiState.hoveredIdx = hit;
          if (hit >= 0) {
            const nd = graph.nodes[hit];
            tooltipEl.hidden = false;
            tooltipEl.innerHTML = '<strong>' + ctx.esc(nd.n) + '</strong> <small>' + ctx.esc(nd.k + ' · ' + nd.inferredLayer) + '</small>';
          } else {
            tooltipEl.hidden = true;
          }
          scheduleDraw();
        }
      }
      function onPointerUp(ev) {
        if (!uiState.dragging) return;
        const moved = uiState.dragMoved;
        uiState.dragging = false;
        if (!moved) {
          const { wx, wy } = screenToWorld(ev.clientX, ev.clientY);
          const hit = hitTestGrid(spatialGrid, layout.x, layout.y, activeFilter ? activeFilter.mask : null, graph, wx, wy, uiState.scale);
          selectNode(hit, false);
        }
      }
      function onWheel(ev) {
        ev.preventDefault();
        const factor = ev.deltaY < 0 ? 1.14 : 1 / 1.14;
        const before = screenToWorld(ev.clientX, ev.clientY);
        uiState.scale = Math.max(0.14, Math.min(4.0, uiState.scale * factor));
        const after = screenToWorld(ev.clientX, ev.clientY);
        uiState.camX += before.wx - after.wx;
        uiState.camY += before.wy - after.wy;
        scheduleDraw();
      }
      function onKeyDown(ev) {
        if (ev.target && (ev.target.tagName === 'INPUT' || ev.target.tagName === 'SELECT')) return;
        const step = 45 / uiState.scale;
        if (ev.key === 'ArrowLeft') { ev.preventDefault(); uiState.camX -= step; scheduleDraw(); }
        else if (ev.key === 'ArrowRight') { ev.preventDefault(); uiState.camX += step; scheduleDraw(); }
        else if (ev.key === 'ArrowUp') { ev.preventDefault(); uiState.camY -= step; scheduleDraw(); }
        else if (ev.key === 'ArrowDown') { ev.preventDefault(); uiState.camY += step; scheduleDraw(); }
        else if (ev.key === '+' || ev.key === '=') { ev.preventDefault(); uiState.scale = Math.min(4, uiState.scale * 1.2); scheduleDraw(); }
        else if (ev.key === '-' || ev.key === '_') { ev.preventDefault(); uiState.scale = Math.max(0.14, uiState.scale / 1.2); scheduleDraw(); }
        else if (ev.key === '0') { ev.preventDefault(); fitView(activeHood ? [...activeHood.nodeSet] : null); scheduleDraw(); }
        else if (ev.key === 'Escape') { selectNode(-1, false); }
      }

      canvas.addEventListener('pointerdown', onPointerDown);
      canvas.addEventListener('pointermove', onPointerMove);
      canvas.addEventListener('pointerup', onPointerUp);
      canvas.addEventListener('wheel', onWheel, { passive: false });
      stage.addEventListener('keydown', onKeyDown);

      /* Filter & toolbar controls */
      el.querySelectorAll('.w-cn-chip[data-layer]').forEach((b) => {
        b.addEventListener('click', () => {
          const l = b.dataset.layer;
          if (uiState.layers.has(l)) uiState.layers.delete(l);
          else uiState.layers.add(l);
          b.setAttribute('aria-pressed', String(uiState.layers.has(l)));
          recomputeFilter();
          scheduleDraw();
        });
      });
      el.querySelector('.w-cn-lall').addEventListener('click', () => {
        uiState.layers = new Set(LAYER_ORDER.concat(['cpo']));
        el.querySelectorAll('.w-cn-chip[data-layer]').forEach((b) => b.setAttribute('aria-pressed', 'true'));
        recomputeFilter();
        scheduleDraw();
      });
      el.querySelector('.w-cn-lnone').addEventListener('click', () => {
        uiState.layers.clear();
        el.querySelectorAll('.w-cn-chip[data-layer]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
        recomputeFilter();
        scheduleDraw();
      });
      el.querySelectorAll('.w-cn-chip[data-kind]').forEach((b) => {
        b.addEventListener('click', () => {
          const k = b.dataset.kind;
          if (uiState.kinds.has(k)) uiState.kinds.delete(k);
          else uiState.kinds.add(k);
          b.setAttribute('aria-pressed', String(uiState.kinds.has(k)));
          recomputeFilter();
          scheduleDraw();
        });
      });
      el.querySelectorAll('.w-cn-edge-chk input').forEach((chk) => {
        chk.addEventListener('change', () => {
          if (chk.checked) uiState.edgeTypes.add(chk.value);
          else uiState.edgeTypes.delete(chk.value);
          if (uiState.selectedIdx >= 0) {
            activeHood = neighbors(graph, uiState.selectedIdx, uiState.hops, uiState.edgeTypes);
          }
          recomputeFilter();
          renderInspector();
          scheduleDraw();
        });
      });
      pubChk.addEventListener('change', () => {
        uiState.publicOnly = pubChk.checked;
        recomputeFilter();
        scheduleDraw();
      });
      hopsRange.addEventListener('input', () => {
        uiState.hops = Number(hopsRange.value) || 2;
        hopsVal.textContent = String(uiState.hops);
        if (uiState.selectedIdx >= 0) {
          activeHood = neighbors(graph, uiState.selectedIdx, uiState.hops, uiState.edgeTypes);
          recomputeFilter();
          renderInspector();
          scheduleDraw();
        }
      });
      scopeBtn.addEventListener('click', () => {
        uiState.isolateScope = !uiState.isolateScope;
        recomputeFilter();
        renderInspector();
        if (uiState.isolateScope && activeHood) fitView([...activeHood.nodeSet]);
        else fitView(null);
        scheduleDraw();
      });
      el.querySelector('.w-cn-zin').addEventListener('click', () => { uiState.scale = Math.min(4, uiState.scale * 1.25); scheduleDraw(); });
      el.querySelector('.w-cn-zout').addEventListener('click', () => { uiState.scale = Math.max(0.14, uiState.scale / 1.25); scheduleDraw(); });
      el.querySelector('.w-cn-fit').addEventListener('click', () => {
        fitView(uiState.isolateScope && activeHood ? [...activeHood.nodeSet] : null);
        scheduleDraw();
      });
      el.querySelector('.w-cn-relayout').addEventListener('click', () => {
        if (rafId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
        const fresh = createLayoutState(graph, { seed: Date.now() & 0xffffffff });
        layout.x.set(fresh.x);
        layout.y.set(fresh.y);
        layout.vx.fill(0);
        layout.vy.fill(0);
        layout.alpha = 1.0;
        layout.stepCount = 0;
        layout.converged = false;
        loadedFromCache = false;
        if (ctx.reducedMotion) {
          for (let s = 0; s < 90; s++) layoutStep(layout, graph);
          layout.converged = true;
          layout.alpha = 0;
          spatialGrid = buildSpatialGrid(layout.x, layout.y, N, 34);
          saveCache();
          draw();
        } else {
          for (let s = 0; s < 16; s++) layoutStep(layout, graph);
          spatialGrid = buildSpatialGrid(layout.x, layout.y, N, 34);
          draw();
          if (typeof requestAnimationFrame === 'function') rafId = requestAnimationFrame(tickLayout);
        }
      });

      /* Search + autocomplete */
      function updateAutocomplete() {
        const q = searchInput.value.trim().toLowerCase();
        uiState.query = q;
        recomputeFilter();
        scheduleDraw();
        if (!q) {
          acList.hidden = true;
          acMatches = [];
          return;
        }
        const scored = [];
        for (let i = 0; i < N; i++) {
          const nd = graph.nodes[i];
          const nl = nd.n.toLowerCase();
          const ql = nd.q.toLowerCase();
          if (!nl.includes(q) && !ql.includes(q)) continue;
          let sc = 0;
          if (nl === q) sc += 100;
          else if (nl.startsWith(q)) sc += 50;
          else sc += 10;
          if (nd.k === 'op' || nd.k === 'hub') sc += 25;
          if (nd.v === 1) sc += 10;
          sc += Math.min(20, nd.degree);
          scored.push({ i, nd, sc });
        }
        scored.sort((a, b) => b.sc - a.sc);
        acMatches = scored.slice(0, 12);
        acIdx = 0;
        if (!acMatches.length) {
          acList.hidden = true;
          return;
        }
        acList.hidden = false;
        acList.innerHTML = acMatches.map((m, k) =>
          '<li><button type="button" role="option" data-nidx="' + m.i + '" class="' + (k === 0 ? 'active' : '') + '">' +
            '<b>' + ctx.esc(m.nd.n) + '</b>' +
            '<small>' + ctx.esc(m.nd.k + ' · ' + m.nd.inferredLayer) + '</small>' +
          '</button></li>'
        ).join('');
        acList.querySelectorAll('button').forEach((b) => {
          b.addEventListener('click', () => {
            const idx = Number(b.dataset.nidx);
            acList.hidden = true;
            uiState.query = '';
            selectNode(idx, true);
          });
        });
      }
      searchInput.addEventListener('input', updateAutocomplete);
      searchInput.addEventListener('keydown', (ev) => {
        if (acList.hidden || !acMatches.length) return;
        if (ev.key === 'ArrowDown') {
          ev.preventDefault();
          acIdx = (acIdx + 1) % acMatches.length;
        } else if (ev.key === 'ArrowUp') {
          ev.preventDefault();
          acIdx = (acIdx - 1 + acMatches.length) % acMatches.length;
        } else if (ev.key === 'Enter') {
          ev.preventDefault();
          const pick = acMatches[acIdx];
          if (pick) {
            acList.hidden = true;
            uiState.query = '';
            selectNode(pick.i, true);
          }
          return;
        } else if (ev.key === 'Escape') {
          acList.hidden = true;
          return;
        } else {
          return;
        }
        acList.querySelectorAll('button').forEach((b, k) => b.classList.toggle('active', k === acIdx));
      });

      /* Initial mount */
      recomputeFilter();
      renderInspector();
      if (activeHood && activeHood.centerIdx >= 0) {
        fitView([...activeHood.nodeSet]);
      } else {
        fitView(null);
      }
      draw();
      if (!layout.converged && typeof requestAnimationFrame === 'function') {
        rafId = requestAnimationFrame(tickLayout);
      } else if (layout.converged && !loadedFromCache) {
        saveCache();
      }

      return {
        destroy() {
          destroyed = true;
          if (rafId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
          canvas.removeEventListener('pointerdown', onPointerDown);
          canvas.removeEventListener('pointermove', onPointerMove);
          canvas.removeEventListener('pointerup', onPointerUp);
          canvas.removeEventListener('wheel', onWheel);
          stage.removeEventListener('keydown', onKeyDown);
        }
      };
    }
  });
})();
