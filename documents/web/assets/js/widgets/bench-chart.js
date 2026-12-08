/* =========================================================================
   bench-chart widget: SVG horizontal bar chart + p25-p75 whisker intervals
   + linear/log toggle + accessible HTML table for FIO.data.bench
   ========================================================================= */
(function () {
  'use strict';

  const root = typeof window !== 'undefined' ? window : globalThis;
  const FIO = (root.FIO = root.FIO || {});
  FIO.data = FIO.data || {};
  FIO.widgets = FIO.widgets || {};
  if (typeof FIO.widget !== 'function') {
    FIO.widget = function (name, def) { FIO.widgets[name] = def; };
  }

  const I18N = {
    'zh-CN': {
      scale: '刻度',
      linear: '线性',
      log: '对数',
      lowerBetter: '越低越好',
      higherBetter: '越高越好',
      colImpl: '实现',
      colLib: '库',
      colP25: 'p25',
      colMedian: '中位数',
      colP75: 'p75',
      colRatioTime: '× vs fast_io',
      colRatioSpeed: '× vs fast_io',
      commitLbl: '提交',
      roundsLbl: '轮次',
      warmupLbl: '预热',
      whiskerNote: '柱长 = 中位数，须线 = p25–p75 区间',
      loading: '正在加载基准测试数据…',
      noData: '基准测试快照数据暂未生成。'
    },
    'zh-TW': {
      scale: '尺度',
      linear: '線性',
      log: '對數',
      lowerBetter: '越低效能越好',
      higherBetter: '越高效能越好',
      colImpl: '實作項目',
      colLib: '函式庫',
      colP25: 'p25',
      colMedian: '中位數',
      colP75: 'p75',
      colRatioTime: '× vs fast_io',
      colRatioSpeed: '× vs fast_io',
      commitLbl: '提交',
      roundsLbl: '輪次',
      warmupLbl: '暖身',
      whiskerNote: '長條 = 中位數，誤差線 = p25–p75 四分位距',
      loading: '正在載入基準測試資料…',
      noData: '基準測試快照資料尚未載入。'
    },
    en: {
      scale: 'Scale',
      linear: 'Linear',
      log: 'Log',
      lowerBetter: 'Lower is better',
      higherBetter: 'Higher is better',
      colImpl: 'Implementation',
      colLib: 'Library',
      colP25: 'p25',
      colMedian: 'Median',
      colP75: 'p75',
      colRatioTime: '× vs fast_io',
      colRatioSpeed: '× vs fast_io',
      commitLbl: 'commit',
      roundsLbl: 'rounds',
      warmupLbl: 'warmup',
      whiskerNote: 'Bar = median, whiskers = p25–p75 IQR',
      loading: 'Loading benchmark snapshot…',
      noData: 'Benchmark snapshot data is not available.'
    },
    ja: {
      scale: 'スケール',
      linear: '線形',
      log: '対数',
      lowerBetter: '低いほど高速',
      higherBetter: '高いほど高速',
      colImpl: '実装',
      colLib: 'ライブラリ',
      colP25: 'p25',
      colMedian: '中央値',
      colP75: 'p75',
      colRatioTime: '× vs fast_io',
      colRatioSpeed: '× vs fast_io',
      commitLbl: 'コミット',
      roundsLbl: '計測回数',
      warmupLbl: 'ウォームアップ',
      whiskerNote: '棒 = 中央値、ひげ = p25–p75 四分位範囲',
      loading: 'ベンチマークデータを読み込み中…',
      noData: 'ベンチマークスナップショットが利用できません。'
    },
    de: {
      scale: 'Skala',
      linear: 'Linear',
      log: 'Log',
      lowerBetter: 'Niedriger ist besser',
      higherBetter: 'Höher ist besser',
      colImpl: 'Implementierung',
      colLib: 'Bibliothek',
      colP25: 'p25',
      colMedian: 'Median',
      colP75: 'p75',
      colRatioTime: '× vs fast_io',
      colRatioSpeed: '× vs fast_io',
      commitLbl: 'Commit',
      roundsLbl: 'Runden',
      warmupLbl: 'Aufwärmen',
      whiskerNote: 'Balken = Median, Fehlerbalken = p25–p75 IQR',
      loading: 'Benchmark-Daten werden geladen…',
      noData: 'Benchmark-Schnappschuss ist nicht verfügbar.'
    }
  };

  function pickFastIoBaseline(cases, lowerIsBetter) {
    const fio = (cases || []).filter((c) => c && c.lib === 'fast_io' && Number.isFinite(c.median) && c.median > 0);
    if (!fio.length) return null;
    let best = fio[0];
    for (let i = 1; i < fio.length; i++) {
      if (lowerIsBetter ? fio[i].median < best.median : fio[i].median > best.median) {
        best = fio[i];
      }
    }
    return best;
  }

  function computeRatio(value, baselineMedian, lowerIsBetter) {
    if (!Number.isFinite(value) || !Number.isFinite(baselineMedian) || baselineMedian <= 0) return null;
    return lowerIsBetter ? value / baselineMedian : value / baselineMedian;
  }

  function formatMetric(v) {
    if (!Number.isFinite(v)) return '—';
    if (v >= 100) return v.toFixed(1);
    return v.toFixed(2);
  }

  function formatRatio(r) {
    if (!Number.isFinite(r)) return '—';
    return r.toFixed(2) + '×';
  }

  function computeScale(cases, mode) {
    const vals = [];
    for (const c of cases || []) {
      if (Number.isFinite(c.p25) && c.p25 > 0) vals.push(c.p25);
      if (Number.isFinite(c.median) && c.median > 0) vals.push(c.median);
      if (Number.isFinite(c.p75) && c.p75 > 0) vals.push(c.p75);
    }
    const maxVal = vals.length ? Math.max(...vals) : 1;
    const minPos = vals.length ? Math.min(...vals) : 1;

    if (mode === 'log') {
      const loExp = Math.floor(Math.log10(Math.max(1e-6, minPos * 0.75)));
      const hiExp = Math.ceil(Math.log10(Math.max(minPos * 1.5, maxVal * 1.15)));
      const dMin = Math.pow(10, loExp);
      const dMax = Math.pow(10, Math.max(loExp + 1, hiExp));
      const logMin = Math.log10(dMin);
      const logSpan = Math.log10(dMax) - logMin;
      const ticks = [];
      for (let e = loExp; e <= Math.max(loExp + 1, hiExp); e++) {
        ticks.push(Math.pow(10, e));
      }
      return {
        mode: 'log',
        dMin,
        dMax,
        ticks,
        frac(v) {
          if (!Number.isFinite(v) || v <= 0) return 0;
          const f = (Math.log10(v) - logMin) / logSpan;
          return Math.max(0, Math.min(1, f));
        }
      };
    }

    const rawMax = maxVal * 1.14;
    const mag = Math.pow(10, Math.floor(Math.log10(Math.max(1e-6, rawMax))));
    const norm = rawMax / mag;
    let step;
    if (norm <= 1.5) step = 0.25 * mag;
    else if (norm <= 3) step = 0.5 * mag;
    else if (norm <= 6) step = 1 * mag;
    else step = 2 * mag;
    const dMax = Math.max(step, Math.ceil(rawMax / step) * step);
    const ticks = [];
    for (let t = 0; t <= dMax + step * 1e-6; t += step) {
      ticks.push(Number(t.toPrecision(6)));
    }
    return {
      mode: 'linear',
      dMin: 0,
      dMax,
      ticks,
      frac(v) {
        if (!Number.isFinite(v) || v <= 0) return 0;
        return Math.max(0, Math.min(1, v / dMax));
      }
    };
  }

  function formatTick(v) {
    if (v === 0) return '0';
    if (v >= 1000) return String(Math.round(v));
    if (v >= 1) return Number(v.toFixed(2)).toString();
    return Number(v.toPrecision(2)).toString();
  }

  function buildSvgChart(group, scaleMode, t, esc) {
    const cases = group.cases || [];
    const scale = computeScale(cases, scaleMode);
    const baseline = pickFastIoBaseline(cases, group.lowerIsBetter);
    const baseMedian = baseline ? baseline.median : null;

    const svgW = 760;
    const leftPad = 248;
    const rightPad = 158;
    const plotW = svgW - leftPad - rightPad;
    const topPad = 14;
    const rowH = 40;
    const barH = 22;
    const bottomPad = 34;
    const svgH = topPad + cases.length * rowH + bottomPad;

    const xAt = (v) => leftPad + scale.frac(v) * plotW;

    let gridSvg = '';
    for (const tk of scale.ticks) {
      const tx = xAt(tk);
      gridSvg += '<line class="w-bench-chart-grid" x1="' + tx.toFixed(1) + '" y1="' + topPad + '" x2="' + tx.toFixed(1) + '" y2="' + (svgH - bottomPad) + '"/>';
      gridSvg += '<text class="w-bench-chart-tick" x="' + tx.toFixed(1) + '" y="' + (svgH - bottomPad + 16) + '" text-anchor="middle">' + esc(formatTick(tk)) + '</text>';
    }
    gridSvg += '<line class="w-bench-chart-axis" x1="' + leftPad + '" y1="' + (svgH - bottomPad) + '" x2="' + (leftPad + plotW) + '" y2="' + (svgH - bottomPad) + '"/>';
    gridSvg += '<text class="w-bench-chart-tick" x="' + (leftPad + plotW) + '" y="' + (svgH - 4) + '" text-anchor="end">' + esc(group.unit || '') + ' (' + esc(scaleMode === 'log' ? t.log : t.linear) + ')</text>';

    let rowsSvg = '';
    for (let i = 0; i < cases.length; i++) {
      const c = cases[i];
      const isFio = c.lib === 'fast_io';
      const cls = isFio ? ' is-fastio' : '';
      const yc = topPad + i * rowH + rowH / 2;
      const yb = yc - barH / 2;
      const xMed = xAt(c.median);
      const barW = Math.max(2, xMed - leftPad);
      const x25 = xAt(c.p25);
      const x75 = xAt(c.p75);
      const ratio = computeRatio(c.median, baseMedian, group.lowerIsBetter);
      const valText = formatMetric(c.median) + ' ' + (group.unit || '') + (ratio != null ? ' (' + formatRatio(ratio) + ')' : '');
      const xVal = Math.max(xMed, x75) + 8;

      rowsSvg += '<g class="w-bench-chart-row' + cls + '">' +
        '<text class="w-bench-chart-lbl' + cls + '" x="' + (leftPad - 10) + '" y="' + (yc + 4).toFixed(1) + '" text-anchor="end">' + esc(c.label) + '</text>' +
        '<rect class="w-bench-chart-bar' + cls + '" x="' + leftPad + '" y="' + yb.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + barH + '" rx="4">' +
          '<title>' + esc(c.label + ': ' + formatMetric(c.median) + ' ' + (group.unit || '') + ' [p25=' + formatMetric(c.p25) + ', p75=' + formatMetric(c.p75) + ']') + '</title>' +
        '</rect>' +
        '<line class="w-bench-chart-whisker" x1="' + x25.toFixed(1) + '" y1="' + yc.toFixed(1) + '" x2="' + x75.toFixed(1) + '" y2="' + yc.toFixed(1) + '"/>' +
        '<line class="w-bench-chart-whisker" x1="' + x25.toFixed(1) + '" y1="' + (yc - 5).toFixed(1) + '" x2="' + x25.toFixed(1) + '" y2="' + (yc + 5).toFixed(1) + '"/>' +
        '<line class="w-bench-chart-whisker" x1="' + x75.toFixed(1) + '" y1="' + (yc - 5).toFixed(1) + '" x2="' + x75.toFixed(1) + '" y2="' + (yc + 5).toFixed(1) + '"/>' +
        '<text class="w-bench-chart-val' + cls + '" x="' + xVal.toFixed(1) + '" y="' + (yc + 4).toFixed(1) + '">' + esc(valText) + '</text>' +
      '</g>';
    }

    return '<svg class="w-bench-chart-svg" viewBox="0 0 ' + svgW + ' ' + svgH + '" role="img" aria-label="' + esc(group.id) + '">' +
      gridSvg + rowsSvg + '</svg>';
  }

  root.FIO_BENCH_CHART_PURE = {
    I18N,
    pickFastIoBaseline,
    computeRatio,
    computeScale,
    formatMetric,
    formatRatio,
    buildSvgChart
  };

  const activeCleanups = new WeakMap();

  FIO.widget('bench-chart', {
    mount(el, cfg, ctx) {
      const prior = activeCleanups.get(el);
      if (typeof prior === 'function') {
        try { prior(); } catch {}
      }

      const config = cfg || {};
      const lang = (ctx && ctx.lang) || FIO.lang || (FIO.state && FIO.state.lang) || 'en';
      const t = Object.assign({}, I18N.en, I18N[lang] || {});
      const esc = (ctx && ctx.esc) || FIO.esc || ((s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
      const tr = (ctx && ctx.tr) || FIO.tr || ((obj) => {
        if (obj == null) return '';
        if (typeof obj === 'string') return obj;
        return obj[lang] != null ? obj[lang] : obj.en != null ? obj.en : obj['zh-CN'] != null ? obj['zh-CN'] : '';
      });
      const uiText = (key) => {
        if (ctx && typeof ctx.ui === 'function') return ctx.ui(key);
        if (typeof FIO.t === 'function') return FIO.t(key);
        return key;
      };

      let destroyed = false;
      let scaleMode = config.scale === 'log' ? 'log' : 'linear';
      let activeGroupId = config.group || '*';
      const listeners = [];

      function listen(node, type, fn) {
        if (!node || typeof node.addEventListener !== 'function') return;
        node.addEventListener(type, fn);
        listeners.push(() => {
          try { node.removeEventListener(type, fn); } catch {}
        });
      }

      function clearListeners() {
        while (listeners.length) {
          const fn = listeners.pop();
          try { fn(); } catch {}
        }
      }

      function cleanup() {
        if (destroyed) return;
        destroyed = true;
        clearListeners();
        if (el) el.innerHTML = '';
        activeCleanups.delete(el);
      }
      activeCleanups.set(el, cleanup);

      function renderUnavailable() {
        if (destroyed) return;
        clearListeners();
        const prefix = uiText('widgetUnavailable');
        const msg = prefix && prefix !== 'widgetUnavailable' ? prefix : t.noData;
        el.innerHTML =
          '<div class="w-bench-chart-wrap">' +
            '<div class="w-bench-chart-empty" data-role="unavailable">' +
              esc(msg) + (prefix && prefix !== 'widgetUnavailable' ? ' <code>bench-chart</code> — ' + esc(t.noData) : '') +
            '</div>' +
          '</div>';
      }

      function renderBench(bench) {
        if (destroyed) return;
        clearListeners();
        if (!bench || !Array.isArray(bench.groups) || !bench.groups.length) {
          renderUnavailable();
          return;
        }

        const showTabs = !config.group || config.group === '*';
        let group = null;
        if (showTabs) {
          group = bench.groups.find((g) => g.id === activeGroupId) || bench.groups[0];
          activeGroupId = group.id;
        } else {
          group = bench.groups.find((g) => g.id === config.group) || null;
        }

        if (!group) {
          renderUnavailable();
          return;
        }

        const dirLabel = group.lowerIsBetter ? t.lowerBetter : t.higherBetter;
        const dirBadgeCls = group.lowerIsBetter ? 'badge info' : 'badge ok';
        const baseline = pickFastIoBaseline(group.cases, group.lowerIsBetter);
        const baseMedian = baseline ? baseline.median : null;
        const shortCommit = bench.commit ? String(bench.commit).slice(0, 8) + (bench.dirty ? '+dirty' : '') : '';

        const tabsHtml = showTabs
          ? '<div class="w-bench-chart-tabs" role="tablist">' +
              bench.groups.map((g) =>
                '<button type="button" class="w-bench-chart-tab" role="tab" data-group="' + esc(g.id) + '" aria-selected="' + String(g.id === group.id) + '">' +
                  esc(g.id) +
                '</button>'
              ).join('') +
            '</div>'
          : '';

        const host = bench.host || {};
        const method = bench.method || {};
        const captionParts = [];
        if (shortCommit) captionParts.push(t.commitLbl + ': ' + shortCommit);
        if (host.cpu) captionParts.push(host.cpu);
        if (host.compiler) captionParts.push(host.compiler);
        if (method.rounds) captionParts.push(method.rounds + ' ' + t.roundsLbl + (method.warmup != null ? ' (+' + method.warmup + ' ' + t.warmupLbl + ')' : ''));
        if (method.pin && method.pin !== 'none') captionParts.push(method.pin);
        if (bench.date) captionParts.push(bench.date);
        captionParts.push(t.whiskerNote);

        const rowsHtml = (group.cases || []).map((c) => {
          const isFio = c.lib === 'fast_io';
          const ratio = computeRatio(c.median, baseMedian, group.lowerIsBetter);
          return '<tr class="' + (isFio ? 'is-fastio' : '') + '">' +
            '<td><code>' + esc(c.label) + '</code></td>' +
            '<td>' + esc(c.lib) + '</td>' +
            '<td class="num">' + esc(formatMetric(c.p25)) + ' ' + esc(group.unit) + '</td>' +
            '<td class="num">' + esc(formatMetric(c.median)) + ' ' + esc(group.unit) + '</td>' +
            '<td class="num">' + esc(formatMetric(c.p75)) + ' ' + esc(group.unit) + '</td>' +
            '<td class="num">' + esc(formatRatio(ratio)) + '</td>' +
          '</tr>';
        }).join('');

        el.innerHTML =
          '<div class="w-bench-chart-wrap">' +
            '<div class="w-bench-chart-head">' +
              '<div class="w-bench-chart-title-block">' +
                '<h4 class="w-bench-chart-title">' + esc(tr(group.title) || group.id) + '</h4>' +
                '<span class="w-bench-chart-dir ' + dirBadgeCls + '">' + esc(dirLabel) + ' (' + esc(group.unit) + ')</span>' +
              '</div>' +
              '<div class="w-seg" role="group" aria-label="' + esc(t.scale) + '">' +
                '<button type="button" data-scale="linear" aria-pressed="' + String(scaleMode === 'linear') + '">' + esc(t.linear) + '</button>' +
                '<button type="button" data-scale="log" aria-pressed="' + String(scaleMode === 'log') + '">' + esc(t.log) + '</button>' +
              '</div>' +
            '</div>' +
            tabsHtml +
            (group.workload ? '<p class="w-bench-chart-workload">' + esc(tr(group.workload)) + '</p>' : '') +
            '<div class="w-bench-chart-plot">' + buildSvgChart(group, scaleMode, t, esc) + '</div>' +
            '<p class="w-bench-chart-caption">' + captionParts.map((p) => '<span>' + esc(p) + '</span>').join('') + '</p>' +
            '<div class="w-bench-chart-table-wrap">' +
              '<table class="w-bench-chart-table">' +
                '<thead><tr>' +
                  '<th>' + esc(t.colImpl) + '</th>' +
                  '<th>' + esc(t.colLib) + '</th>' +
                  '<th class="num">' + esc(t.colP25) + '</th>' +
                  '<th class="num">' + esc(t.colMedian) + '</th>' +
                  '<th class="num">' + esc(t.colP75) + '</th>' +
                  '<th class="num">' + esc(group.lowerIsBetter ? t.colRatioTime : t.colRatioSpeed) + '</th>' +
                '</tr></thead>' +
                '<tbody>' + rowsHtml + '</tbody>' +
              '</table>' +
            '</div>' +
          '</div>';

        el.querySelectorAll('[data-scale]').forEach((btn) => {
          listen(btn, 'click', () => {
            const next = btn.getAttribute('data-scale') || btn.dataset.scale;
            if (next === 'linear' || next === 'log') {
              scaleMode = next;
              renderBench(bench);
            }
          });
        });

        el.querySelectorAll('.w-bench-chart-tab').forEach((btn) => {
          listen(btn, 'click', () => {
            const gid = btn.getAttribute('data-group') || btn.dataset.group;
            if (gid && gid !== activeGroupId) {
              activeGroupId = gid;
              renderBench(bench);
            }
          });
        });
      }

      const currentBench = (ctx && ctx.data && ctx.data.bench) || (FIO.data && FIO.data.bench);
      if (currentBench && Array.isArray(currentBench.groups) && currentBench.groups.length) {
        renderBench(currentBench);
      } else {
        const req = (ctx && typeof ctx.require === 'function' ? ctx.require : null) ||
                    (typeof FIO.require === 'function' ? FIO.require : null);
        if (!req) {
          renderUnavailable();
        } else {
          el.innerHTML = '<div class="w-bench-chart-loading">' + esc(t.loading) + '</div>';
          Promise.resolve(req('data/bench.js'))
            .then(() => {
              if (destroyed) return;
              const loadedBench = (ctx && ctx.data && ctx.data.bench) || (FIO.data && FIO.data.bench);
              if (loadedBench && Array.isArray(loadedBench.groups) && loadedBench.groups.length) {
                renderBench(loadedBench);
              } else {
                renderUnavailable();
              }
            })
            .catch(() => {
              renderUnavailable();
            });
        }
      }

      return {
        destroy: cleanup,
        unmount: cleanup
      };
    },

    unmount(el) {
      const fn = activeCleanups.get(el);
      if (typeof fn === 'function') fn();
      else if (el) el.innerHTML = '';
    }
  });
})();
