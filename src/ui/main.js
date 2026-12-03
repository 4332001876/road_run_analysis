// 页面入口：管状态、接事件、调用核心分析，再整页重新渲染。

import { loadInputs } from '../core/files.js';
import { analyze } from '../core/analysis.js';
import { buildReport } from '../core/report.js';
import { render } from './view.js';
import { frontispiece } from './ornaments.js';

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
    selected: null,
    detailId: null,
    filter: 'road',
  };

  const draw = () => {
    const html = render(state);
    // 卷首图有几十万个字符，而且永远是同一张：页面上已经有一张的话就把那个节点留下来，
    // 新 HTML 里先放一个空壳再换回去。这样每次点击不必重新解析它，上面的动画也不会从头开始。
    const kept = root.querySelector('svg.vista');
    const art = frontispiece();
    if (kept && html.includes(art)) {
      root.innerHTML = html.replace(art, '<svg class="vista"></svg>');
      const shell = root.querySelector('svg.vista');
      if (shell && shell.parentNode) shell.parentNode.replaceChild(kept, shell);
    } else {
      root.innerHTML = html;
    }
  };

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
    state.report = buildReport(shown, state.res, { selected: state.selected });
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
      state.selected = null;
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

  const actions = {
    pick: () => root.querySelector('#file-input')?.click(),
    'pick-dir': () => root.querySelector('#dir-input')?.click(),
    recompute: () => {
      readSettings();
      return runAnalysis();
    },
    period: (data) => {
      const i = Number(data.i);
      const cur = state.selected || state.report.selected.slice();
      const at = cur.indexOf(i);
      if (at >= 0) cur.splice(at, 1);
      else cur.push(i);
      cur.sort((a, b) => a - b);
      state.selected = cur.length ? cur : null;
      rebuild();
      draw();
    },
    'reset-periods': () => {
      state.selected = null;
      rebuild();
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
