// 页面入口：管状态、接事件、调用核心分析，再整页重新渲染。

import { loadInputs } from '../core/files.js';
import { analyze } from '../core/analysis.js';
import { buildReport, latestPoint } from '../core/report.js';
import { render } from './view.js';
import { frontispiece } from './ornaments.js';
import { scrollModel } from './paint/scroll.js';
import { paintPlan } from './paint/strokes.js';
import { paint } from './paint/brush.js';

const later = (fn) => new Promise((resolve, reject) => setTimeout(() => Promise.resolve().then(fn).then(resolve, reject), 0));

export function createApp({ window, document }) {
  const root = document.getElementById('app');
  const state = {
    phase: 'idle',
    progress: null,
    error: '',
    note: '',
    acts: [],
    all: [],
    skipped: [],
    res: null,
    report: null,
    settings: { hrMax: '', hrRest: 55, windowDays: 42, excludeEfforts: [] },
    // 游标停在时间线的哪一周、和哪一周对照。null 都表示“现在”（最近一个能给出预测的周）
    cursor: null,
    ref: null,
    // 哪些折叠着的部分是打开的
    open: { strips: false, back: false },
    scroll: null,
    scrollKey: 0,
    detailId: null,
    filter: 'road',
  };

  const draw = () => {
    const html = render(state);
    // 卷首图有几十万个字符，而且永远是同一张：页面上已经有一张的话就把那个节点留下来，
    // 新 HTML 里先放一个空壳再换回去。这样每次点击不必重新解析它，上面的动画也不会从头开始。
    const kept = root.querySelector('svg.vista');
    // 长卷的油画也一样：数据没变就把画好的那张 canvas 留下，不重画
    const painted = root.querySelector('canvas.scroll-paint');
    const art = frontispiece();
    if (kept && html.includes(art)) {
      root.innerHTML = html.replace(art, '<svg class="vista"></svg>');
      const shell = root.querySelector('svg.vista');
      if (shell && shell.parentNode) shell.parentNode.replaceChild(kept, shell);
    } else {
      root.innerHTML = html;
    }
    const canvas = root.querySelector('canvas.scroll-paint');
    if (canvas && state.scroll) {
      if (painted && painted.dataset && painted.dataset.key === canvas.dataset.key && canvas.parentNode) canvas.parentNode.replaceChild(painted, canvas);
      else paintScroll(canvas);
    }
  };

  /** 在一张空 canvas 上把长卷画出来。画布的像素数按屏幕的像素比放大（最多 2 倍），线才不糊。 */
  function paintScroll(canvas) {
    const ctx = canvas.getContext && canvas.getContext('2d');
    if (!ctx) return;
    const m = state.scroll;
    const scale = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    canvas.width = Math.round(m.W * scale);
    canvas.height = Math.round(m.H * scale);
    paint(ctx, paintPlan(m), scale);
  }

  function analysisOptions() {
    const s = state.settings;
    const hrMax = Number(s.hrMax);
    return {
      hrMax: s.hrMax !== '' && Number.isFinite(hrMax) && hrMax > 0 ? hrMax : NaN,
      hrRest: Number(s.hrRest) || 55,
      windowDays: Number(s.windowDays) || 42,
      excludeEfforts: s.excludeEfforts,
    };
  }

  function rebuild() {
    // 去重后的活动，加上读不了的那些（让用户知道有文件没读进来）
    const shown = state.acts.concat(state.all.filter((a) => !a.ok));
    const li = latestPoint(state.res.timeline);
    const cur = state.cursor ?? li;
    const ref = state.ref ?? li;
    state.report = buildReport(shown, state.res, li < 0 ? {} : { selected: ref === cur ? [cur] : [ref, cur], at: cur });
  }

  async function runAnalysis() {
    state.progress = { stage: 'analyze', done: 0, total: 0 };
    if (!state.res) {
      state.phase = 'loading';
      draw();
    } else {
      state.note = '正在重新计算……';
      draw();
    }
    await later(() => {
      state.res = analyze(state.acts, analysisOptions());
      state.scroll = scrollModel(state.res);
      state.scrollKey++;
      // 重新算过以后时间线变了，游标和对照都回到现在
      state.cursor = null;
      state.ref = null;
      rebuild();
    });
    state.phase = 'ready';
    state.note = state.res.roads.length ? '' : '没有找到路跑活动。';
    draw();
  }

  async function load(files) {
    const list = Array.from(files || []);
    if (!list.length) return;
    state.phase = 'loading';
    state.error = '';
    state.progress = { done: 0, total: 0, name: '' };
    state.res = null;
    state.detailId = null;
    draw();
    try {
      let last = 0;
      const out = await loadInputs(list, (done, total, name) => {
        state.progress = { done, total, name };
        const now = Date.now();
        if (now - last > 80 || done === total) {
          last = now;
          draw();
        }
      });
      if (!out.all.length) throw new Error('没有找到 TCX 文件。请选高驰导出的 zip，或者 .tcx 文件。');
      state.acts = out.acts;
      state.all = out.all;
      state.skipped = out.skipped;
      await runAnalysis();
    } catch (e) {
      state.phase = 'error';
      state.error = e && e.message ? e.message : String(e);
      draw();
    }
  }

  function readSettings() {
    const form = root.querySelector('[data-form="settings"]');
    if (!form) return;
    for (const name of ['hrMax', 'hrRest', 'windowDays']) {
      const el = form.querySelector(`[name="${name}"]`);
      if (el) state.settings[name] = el.value;
    }
  }

  const usable = (i) => {
    const p = state.res && state.res.timeline[i];
    return !!(p && p.ok && Number.isFinite(p.vdot));
  };
  function moveCursor(i) {
    if (!usable(i)) return;
    state.cursor = i === latestPoint(state.res.timeline) ? null : i;
    rebuild();
    draw();
  }

  const actions = {
    pick: () => root.querySelector('#file-input')?.click(),
    'pick-dir': () => root.querySelector('#dir-input')?.click(),
    recompute: () => {
      readSettings();
      return runAnalysis();
    },
    // 游标挪到时间线上的第 i 周（只能停在给得出预测的周）；挪到“现在”就记成 null
    cursor: (data) => moveCursor(Number(data.i)),
    step: (data) => {
      const tl = state.res.timeline;
      const d = Number(data.d) < 0 ? -1 : 1;
      for (let i = state.report.cursorIndex + d; i >= 0 && i < tl.length; i += d) if (usable(i)) return moveCursor(i);
    },
    now: () => moveCursor(latestPoint(state.res.timeline)),
    // 把游标所在的这一周定为对照，之后挪游标就是和它比
    pin: () => {
      const li = latestPoint(state.res.timeline);
      state.ref = state.report.cursorIndex === li ? null : state.report.cursorIndex;
      rebuild();
      draw();
    },
    unpin: () => {
      state.ref = null;
      rebuild();
      draw();
    },
    toggle: (data) => {
      state.open[data.k] = !state.open[data.k];
      draw();
    },
    exclude: (data) => {
      if (!state.settings.excludeEfforts.includes(data.key)) state.settings.excludeEfforts.push(data.key);
      return runAnalysis();
    },
    unexclude: (data) => {
      state.settings.excludeEfforts = state.settings.excludeEfforts.filter((k) => k !== data.key);
      return runAnalysis();
    },
    detail: (data) => {
      state.detailId = state.detailId === data.id ? null : data.id;
      draw();
      const el = root.querySelector('.detail');
      if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
    },
    'close-detail': () => {
      state.detailId = null;
      draw();
    },
    filter: (data) => {
      state.filter = data.v;
      draw();
    },
  };

  root.addEventListener('click', (ev) => {
    const el = ev.target && ev.target.closest ? ev.target.closest('[data-act]') : null;
    if (!el || el.disabled) return;
    const fn = actions[el.dataset.act];
    if (fn) fn(el.dataset);
  });
  root.addEventListener('change', (ev) => {
    const t = ev.target;
    if (t && (t.id === 'file-input' || t.id === 'dir-input')) load(t.files);
  });
  root.addEventListener('dragover', (ev) => {
    ev.preventDefault();
  });
  root.addEventListener('drop', (ev) => {
    ev.preventDefault();
    if (ev.dataTransfer && ev.dataTransfer.files) load(ev.dataTransfer.files);
  });

  draw();
  const app = { state, load, actions, draw };
  window.__roadrun = app;
  return app;
}

if (typeof document !== 'undefined' && typeof window !== 'undefined' && document.getElementById('app')) {
  createApp({ window, document });
}
