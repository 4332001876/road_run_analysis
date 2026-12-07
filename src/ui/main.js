// 页面入口：管状态、接事件、调用核心分析，再整页重新渲染。

import { loadInputs } from '../core/files.js';
import { analyze } from '../core/analysis.js';
import { buildReport, latestPoint } from '../core/report.js';
import { render } from './view.js';
import { unsupported, author } from './guide.js';
import { scrollModel, frame, SIZE, weekAt } from './paint/scroll.js';
import { droppedFiles } from './drop.js';
import { paintPlan, blankPlan } from './paint/strokes.js';
import { painter } from './paint/brush.js';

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
    // 哪些折叠着的部分是打开的：画下面的其它曲线，和第四行底下的四扇门
    open: { strips: false, pbs: false, acts: false, settings: false, methods: false, guide: false },
    // “怎么导出跑步记录”里正在看哪一家的办法
    brand: 'coros',
    // 长卷上的墨线（准确读数）开着没有
    ink: true,
    // 长卷是不是换成了传统图表（同样的数据、同样的坐标，画成线、点、面积）
    plain: false,
    scroll: null,
    scrollKey: 0,
    detailId: null,
    filter: 'road',
    // 是不是打开页面后的第一次渲染：只有这一次，首页上邀请的那几行字带进场动画
    enter: true,
  };

  // 正在一笔一笔画着的那幅画。换了一幅，就把上一幅停下
  let job = null;

  const draw = () => {
    const html = render(state);
    state.enter = false;
    // 画好的（或正在画的）那张 canvas：页面重画以后要的还是同一幅（data-key 相同），就把它留下，不重画
    const painted = root.querySelector('canvas.scroll-paint');
    root.innerHTML = html;
    const canvas = root.querySelector('canvas.scroll-paint');
    if (canvas) {
      if (painted && painted.dataset && painted.dataset.key === canvas.dataset.key && canvas.parentNode) canvas.parentNode.replaceChild(painted, canvas);
      else startPainting(canvas);
    }
    syncThumb();
  };

  // 右缘的拇指索引：滚到哪一节，哪个标签变黑。只改那几个标签的类名，不重画页面
  function syncThumb() {
    if (!root.querySelectorAll || !(window.innerHeight > 0)) return;
    const tabs = Array.from(root.querySelectorAll('.thumb a'));
    let on = 0;
    tabs.forEach((a, i) => {
      const el = root.querySelector(a.getAttribute('href'));
      if (el && el.getBoundingClientRect().top < window.innerHeight * 0.4) on = i;
    });
    tabs.forEach((a, i) => a.classList.toggle('on', i === on));
  }
  if (window.addEventListener) window.addEventListener('scroll', syncThumb, { passive: true });


  /**
   * 在一张空 canvas 上开始画。首页和读取中画的是只刷了底色的空画布；有了数据就画长卷。
   * 画布的像素数按屏幕的像素比放大（最多 2 倍），线才不糊。
   * 长卷是一帧一帧画出来的（约 140 帧，两秒多）：先刷底，然后天、山、雾、田、河、岸、花，每一遍从左往右。
   * 每帧画固定的笔数，不看时钟，所以快慢机器上画出来的是同一幅；也不会把页面卡住一整秒。
   * 用户要求“减少动态效果”，或者环境里没有 requestAnimationFrame（测试），就一口气画完。
   */
  function startPainting(canvas) {
    if (job) job.cancelled = true;
    job = null;
    const ctx = canvas.getContext && canvas.getContext('2d');
    if (!ctx) return;
    const m = state.phase === 'ready' ? state.scroll : null;
    const scale = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    canvas.width = Math.round((m ? m.W : SIZE.W) * scale);
    canvas.height = Math.round((m ? m.H : SIZE.H) * scale);
    const plan = m ? paintPlan(m) : blankPlan(frame());
    const p = painter(ctx, plan, scale);
    const calm = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (!m || calm || typeof window.requestAnimationFrame !== 'function') {
      p.step();
      return;
    }
    // 底色那一层马上刷好：和首页的空画布一模一样，所以看上去是在同一张画布上接着画
    p.step(plan.layers[0].strokes.length);
    const mine = (job = { cancelled: false, done: false });
    const per = Math.ceil(p.total / 140);
    const tick = () => {
      if (mine.cancelled) return;
      if (p.step(per)) mine.done = true;
      else window.requestAnimationFrame(tick);
    };
    window.requestAnimationFrame(tick);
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
      state.note = '正在重新算……';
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
    const failed = state.all.filter((a) => !a.ok);
    const odd = unsupported(state.skipped);
    // 画下面那句交代：先说读不了的格式（可以发给作者），再说打开了却读不出东西的文件。一个和几个分开说，不说“它们”指一个
    const them = (n) => (n > 1 ? '这些文件' : '它');
    const notes = [];
    if (!state.res.roads.length) notes.push('这些文件里没有路跑。');
    if (odd.n) notes.push(`有 ${odd.n} 个文件是 ${odd.kinds.join('、')} 格式，这里还读不了，先跳过了。愿意的话，可以把${them(odd.n)}发给${author()}，好把这种格式加上。`);
    if (failed.length) {
      const f = failed[0];
      const lead = `${notes.length ? '还有' : '有'} ${failed.length} 个文件读不出跑步记录`;
      notes.push(failed.length > 1 ? `${lead}，比如 ${f.file}：${f.why}。到最下面“全部活动”里选“全部”，能看到每一个的原因。` : `${lead}：${f.file}，${f.why}。`);
    }
    state.note = notes.join(' ');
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
    state.open.guide = false;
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
      if (!out.all.length) {
        const odd = unsupported(out.skipped);
        throw new Error(odd.n ? `${odd.n > 1 ? `这 ${odd.n} 个文件都是` : '这个文件是'} ${odd.kinds.join('、')} 格式，这里还读不了。愿意的话，可以把${odd.n > 1 ? '这些文件' : '它'}发给${author()}，好把这种格式加上；或者照右边的办法，重新导一份 TCX 或 GPX。` : '没有找到能读的跑步记录。请选手表导出的 zip，或者 .tcx、.gpx 文件。');
      }
      state.acts = out.acts;
      state.all = out.all;
      state.skipped = out.skipped;
      state.dupes = out.dupes;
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
    if (!usable(i) || i === state.report.cursorIndex) return;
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
    // 墨线开关：关掉只看画
    ink: () => {
      state.ink = !state.ink;
      draw();
    },
    // 传统图表开关。油画还留在原地（只是看不见），所以切回来不用重画
    plain: () => {
      state.plain = !state.plain;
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
    // “怎么导出跑步记录”：换一家看
    brand: (data) => {
      state.brand = data.k;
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

  // ── 拖文件进来 ──
  // 整个页面都接得住（样式表里 #app 至少有一屏高，所以页面空白处也算）。
  // 拖着文件经过页面时画布亮一圈，知道松手有用；文件夹也可以拖（droppedFiles 会走进去）。
  const carriesFiles = (ev) => {
    const types = ev.dataTransfer && ev.dataTransfer.types;
    return !types || Array.from(types).includes('Files');
  };
  const dropping = (on) => {
    if (root.classList) root.classList.toggle('dropping', on);
  };
  root.addEventListener('dragover', (ev) => {
    if (!carriesFiles(ev)) return;
    ev.preventDefault();
    if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'copy';
    dropping(true);
  });
  root.addEventListener('dragleave', (ev) => {
    // 只有拖出了窗口才算离开；在页面里的元素之间挪动不算
    if (!ev.relatedTarget) dropping(false);
  });
  root.addEventListener('drop', (ev) => {
    ev.preventDefault();
    dropping(false);
    if (!ev.dataTransfer) return;
    droppedFiles(ev.dataTransfer).then(load, (e) => {
      state.phase = state.res ? 'ready' : 'error';
      state.error = `读不出拖进来的东西：${e && e.message ? e.message : e}`;
      state.note = state.res ? state.error : '';
      draw();
    });
  });

  // ── 拖游标 ──
  // 在画上按住往左右拖，游标跟着走到指针底下最近的那一周。
  // 每挪一周整页都会重画，按下去的那个元素早就换掉了，所以不认元素，只看指针在画上的横向位置。
  let dragging = false;
  const weekUnder = (ev) => {
    const ink = root.querySelector('svg.scroll-ink');
    const box = ink && ink.getBoundingClientRect ? ink.getBoundingClientRect() : null;
    if (!box || !(box.width > 0) || !state.scroll) return -1;
    return weekAt(state.scroll, ((ev.clientX - box.left) / box.width) * state.scroll.W);
  };
  root.addEventListener('pointerdown', (ev) => {
    const el = ev.target && ev.target.closest ? ev.target.closest('[data-act="cursor"]') : null;
    if (!el || (ev.button !== undefined && ev.button !== 0)) return;
    dragging = true;
    if (ev.preventDefault) ev.preventDefault(); // 拖的时候不要选中页面上的字
    moveCursor(Number(el.dataset.i));
  });
  root.addEventListener('pointermove', (ev) => {
    if (!dragging) return;
    // 在页面外面松了手，回来时已经没有按着了
    if (ev.buttons === 0) {
      dragging = false;
      return;
    }
    const i = weekUnder(ev);
    if (i >= 0) moveCursor(i);
  });
  const stopDragging = () => {
    dragging = false;
  };
  root.addEventListener('pointerup', stopDragging);
  root.addEventListener('pointercancel', stopDragging);

  draw();
  const app = { state, load, actions, draw, painting: () => !!(job && !job.done && !job.cancelled) };
  window.__roadrun = app;
  return app;
}

if (typeof document !== 'undefined' && typeof window !== 'undefined' && document.getElementById('app')) {
  createApp({ window, document });
}
