/* =========================================================================
   fast_io shared animation kit (offline file:// compatible)
   Provides deterministic step timelines, transport controls, byte-grid views,
   code-line highlighters, swim-lane diagrams, SVG helpers, and rAF tweens.
   ========================================================================= */
(function () {
  'use strict';
  const FIO = (window.FIO = window.FIO || {});
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const I18N = {
    'zh-CN': { play: '播放', pause: '暂停', step: '单步', back: '上一步', reset: '重置', speed: '速度', stepOf: '步骤' },
    'zh-TW': { play: '播放', pause: '暫停', step: '單步', back: '上一步', reset: '重設', speed: '速度', stepOf: '步驟' },
    en: { play: 'Play', pause: 'Pause', step: 'Step', back: 'Back', reset: 'Reset', speed: 'Speed', stepOf: 'Step' },
    ja: { play: '再生', pause: '一時停止', step: 'ステップ', back: '戻る', reset: 'リセット', speed: '速度', stepOf: 'ステップ' },
    de: { play: 'Start', pause: 'Pause', step: 'Schritt', back: 'Zurück', reset: 'Reset', speed: 'Tempo', stepOf: 'Schritt' }
  };

  function svg(tag, attrs, children) {
    const el = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v != null) el.setAttribute(k, String(v));
      }
    }
    if (children != null) {
      if (typeof children === 'string') el.textContent = children;
      else if (Array.isArray(children)) for (const c of children) if (c) el.appendChild(c);
    }
    return el;
  }

  function tween(fn, ms) {
    if (typeof requestAnimationFrame === 'undefined' || ms <= 0) {
      fn(1);
      return () => {};
    }
    let raf = 0;
    let cancelled = false;
    const t0 = performance.now();
    function frame(now) {
      if (cancelled) return;
      const p = Math.min(1, (now - t0) / ms);
      const eased = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
      fn(eased);
      if (p < 1) raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);
    return () => { cancelled = true; if (raf) cancelAnimationFrame(raf); };
  }

  function timeline(steps, opts) {
    opts = opts || {};
    let idx = 0;
    let playing = false;
    let speed = opts.speed || 1;
    let timer = null;
    const listeners = new Set();
    if (typeof opts.onStep === 'function') listeners.add(opts.onStep);
    const baseMs = opts.intervalMs || 950;
    const reduced = !!opts.reducedMotion;

    function current() { return steps[idx] || null; }
    function notify() {
      const s = current();
      for (const fn of listeners) fn(s, idx, steps.length, playing);
    }
    function stopTimer() {
      if (timer) { clearTimeout(timer); timer = null; }
    }
    function schedule() {
      stopTimer();
      if (!playing) return;
      if (idx >= steps.length - 1) { playing = false; notify(); return; }
      const delay = reduced ? 120 : Math.max(120, Math.round(baseMs / speed));
      timer = setTimeout(() => {
        if (!playing) return;
        if (idx < steps.length - 1) { idx++; notify(); schedule(); }
        else { playing = false; notify(); }
      }, delay);
    }

    const tl = {
      get index() { return idx; },
      get length() { return steps.length; },
      get playing() { return playing; },
      get speed() { return speed; },
      setSteps(newSteps, keepIdx) {
        steps = newSteps || [];
        idx = keepIdx ? Math.min(idx, Math.max(0, steps.length - 1)) : 0;
        if (!steps.length) playing = false;
        notify();
        if (playing) schedule();
      },
      play() {
        if (!steps.length) return;
        if (idx >= steps.length - 1) idx = 0;
        playing = true;
        notify();
        schedule();
      },
      pause() {
        playing = false;
        stopTimer();
        notify();
      },
      toggle() { if (playing) tl.pause(); else tl.play(); },
      step() {
        tl.pause();
        if (idx < steps.length - 1) { idx++; notify(); }
      },
      back() {
        tl.pause();
        if (idx > 0) { idx--; notify(); }
      },
      seek(i) {
        tl.pause();
        if (!steps.length) return;
        idx = Math.max(0, Math.min(steps.length - 1, i | 0));
        notify();
      },
      reset() {
        tl.pause();
        idx = 0;
        notify();
      },
      setSpeed(s) {
        speed = Number(s) || 1;
        if (playing) schedule();
        notify();
      },
      on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
      destroy() { stopTimer(); playing = false; listeners.clear(); }
    };
    return tl;
  }

  function controls(el, tl, ctx) {
    const t = ctx && ctx.t ? ctx.t(I18N) : I18N.en;
    const bar = document.createElement('div');
    bar.className = 'anim-controls';
    bar.innerHTML =
      '<div class="anim-ctrl-btns">' +
      '<button type="button" class="w-btn anim-reset" title="' + FIO.esc(t.reset) + '" aria-label="' + FIO.esc(t.reset) + '">⏮</button>' +
      '<button type="button" class="w-btn anim-back" title="' + FIO.esc(t.back) + '" aria-label="' + FIO.esc(t.back) + '">◀</button>' +
      '<button type="button" class="w-btn primary anim-play" aria-label="' + FIO.esc(t.play) + '">▶ ' + FIO.esc(t.play) + '</button>' +
      '<button type="button" class="w-btn anim-step" title="' + FIO.esc(t.step) + '" aria-label="' + FIO.esc(t.step) + '">▶|</button>' +
      '</div>' +
      '<input type="range" class="w-range anim-scrubber" min="0" max="' + Math.max(0, tl.length - 1) + '" value="' + tl.index + '" aria-label="' + FIO.esc(t.stepOf) + '">' +
      '<span class="anim-counter w-mono">1 / ' + Math.max(1, tl.length) + '</span>' +
      '<label class="anim-speed-wrap"><span>' + FIO.esc(t.speed) + '</span>' +
      '<select class="w-select anim-speed">' +
      '<option value="0.5">0.5×</option><option value="1" selected>1×</option><option value="1.5">1.5×</option><option value="2">2×</option>' +
      '</select></label>';
    el.appendChild(bar);

    const bReset = bar.querySelector('.anim-reset');
    const bBack = bar.querySelector('.anim-back');
    const bPlay = bar.querySelector('.anim-play');
    const bStep = bar.querySelector('.anim-step');
    const scrub = bar.querySelector('.anim-scrubber');
    const counter = bar.querySelector('.anim-counter');
    const selSpeed = bar.querySelector('.anim-speed');

    bReset.addEventListener('click', () => tl.reset());
    bBack.addEventListener('click', () => tl.back());
    bPlay.addEventListener('click', () => tl.toggle());
    bStep.addEventListener('click', () => tl.step());
    scrub.addEventListener('input', () => tl.seek(Number(scrub.value)));
    selSpeed.addEventListener('change', () => tl.setSpeed(Number(selSpeed.value)));

    function sync(step, idx, len, playing) {
      scrub.max = String(Math.max(0, len - 1));
      scrub.value = String(idx);
      counter.textContent = (len ? idx + 1 : 0) + ' / ' + len;
      bPlay.innerHTML = playing ? '❚❚ ' + FIO.esc(t.pause) : '▶ ' + FIO.esc(t.play);
      bBack.disabled = idx <= 0;
      bStep.disabled = idx >= len - 1;
    }
    const off = tl.on(sync);
    sync(null, tl.index, tl.length, tl.playing);
    return { el: bar, destroy() { off(); bar.remove(); } };
  }

  function byteGrid(el, opts) {
    opts = opts || {};
    const count = opts.cells || 32;
    const cols = opts.cols || 16;
    const baseOffset = opts.baseOffset || 0;
    const grid = document.createElement('div');
    grid.className = 'anim-bytegrid';
    grid.style.setProperty('--bg-cols', String(cols));
    const cells = [];
    for (let i = 0; i < count; i++) {
      const cell = document.createElement('div');
      cell.className = 'anim-byte';
      cell.dataset.idx = String(i);
      cell.innerHTML = '<span class="ab-off">' + (baseOffset + i).toString(16).padStart(2, '0') + '</span>' +
        '<span class="ab-ch">·</span><span class="ab-hex">00</span>';
      grid.appendChild(cell);
      cells.push(cell);
    }
    el.innerHTML = '';
    el.appendChild(grid);

    function setByte(i, ch, color) {
      const c = cells[i];
      if (!c) return;
      let code = 0;
      let disp = '·';
      if (typeof ch === 'number') {
        code = ch & 0xff;
        disp = code >= 0x20 && code < 0x7f ? String.fromCharCode(code) : '·';
      } else if (typeof ch === 'string' && ch.length) {
        code = ch.charCodeAt(0) & 0xff;
        disp = code >= 0x20 && code < 0x7f ? ch[0] : (ch === '\n' ? '↵' : '·');
      }
      c.querySelector('.ab-ch').textContent = disp;
      c.querySelector('.ab-hex').textContent = code.toString(16).toUpperCase().padStart(2, '0');
      if (color) {
        c.style.setProperty('--cell-c', color);
        c.classList.add('filled');
      } else {
        c.style.removeProperty('--cell-c');
        c.classList.remove('filled');
      }
    }
    function writeStr(start, str, color) {
      for (let k = 0; k < str.length; k++) setByte(start + k, str[k], color);
    }
    function highlight(range, cls) {
      cls = cls || 'hl';
      const [a, b] = range || [-1, -1];
      for (let i = 0; i < cells.length; i++) {
        cells[i].classList.toggle(cls, i >= a && i < b);
      }
    }
    function clear(fillCh) {
      for (let i = 0; i < cells.length; i++) {
        setByte(i, fillCh || 0, null);
        cells[i].classList.remove('hl', 'err');
      }
    }
    return { el: grid, cells, setByte, writeStr, highlight, clear };
  }

  function codePanel(el, code, lang, opts) {
    opts = opts || {};
    el.innerHTML = '';
    const blk = FIO.codeBlock(code, lang || 'cpp', Object.assign({ compact: true }, opts));
    el.appendChild(blk);
    const lns = Array.from(blk.querySelectorAll('.ln'));
    function setLine(n) {
      const set = new Set(Array.isArray(n) ? n : (n != null ? [n] : []));
      lns.forEach((ln, i) => ln.classList.toggle('hl', set.has(i + 1)));
      if (set.size) {
        const first = lns[[...set][0] - 1];
        if (first && first.scrollIntoView) first.scrollIntoView({ block: 'nearest' });
      }
    }
    return { el: blk, setLine, update(newCode, newLang) { return codePanel(el, newCode, newLang || lang, opts); } };
  }

  function lanes(el, names) {
    el.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.className = 'anim-lanes';
    const rows = {};
    for (const item of names) {
      const id = typeof item === 'string' ? item : item.id;
      const label = typeof item === 'string' ? item : item.label;
      const row = document.createElement('div');
      row.className = 'anim-lane';
      row.dataset.lane = id;
      row.innerHTML = '<div class="anim-lane-lbl">' + FIO.esc(label) + '</div><div class="anim-lane-track"></div>';
      wrap.appendChild(row);
      rows[id] = row.querySelector('.anim-lane-track');
    }
    el.appendChild(wrap);
    return {
      el: wrap,
      track(id) { return rows[id]; },
      clear() { for (const k of Object.keys(rows)) rows[k].innerHTML = ''; },
      addEvent(id, text, cls, active) {
        const tr = rows[id];
        if (!tr) return null;
        const ev = document.createElement('span');
        ev.className = 'anim-lane-ev ' + (cls || '') + (active ? ' active' : '');
        ev.textContent = text;
        tr.appendChild(ev);
        return ev;
      }
    };
  }

  FIO.anim = { svg, tween, timeline, controls, byteGrid, codePanel, lanes };
})();
