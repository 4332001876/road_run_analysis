// 把 analyze() 的结果整理成页面要显示的东西。纯数据，不碰 DOM，可以在 Node 里测。

import { speedAtHr, supportedRange, simulateRun, runSegments } from './hrmodel.js';
import { DISTANCES, EFFORT_DISTANCES } from './perf.js';
import { backtest, localDay, hrCoverage } from './analysis.js';
import { formReport, periodRange } from './form.js';

const DAY = 86400e3;
export const HR_GRID = [130, 135, 140, 145, 150, 155, 160, 165, 170, 175, 180];

/** 活动类型的中文名。 */
export const KIND_LABEL = { road: '路跑', trail: '越野/爬山', indoor: '室内/无 GPS', other: '其它' };

/** 时期的“心率→配速”表：只在模型有数据支撑的速度范围内给值，T 为已跑小时数。 */
export function hrPaceRow(model, T = 0) {
  const [lo, hi] = supportedRange(model);
  return HR_GRID.map((hr) => {
    const v = speedAtHr(model, hr, T, 1.5, 7);
    const inRange = Number.isFinite(v) && v >= lo - 0.05 && v <= hi + 0.05;
    return { hr, v, inRange };
  });
}

/** 曲线：在支撑范围内每隔 1 bpm 一个点 [hr, v]。 */
export function hrPaceCurve(model, T = 0) {
  const [lo, hi] = supportedRange(model);
  const out = [];
  for (let hr = 100; hr <= 200; hr++) {
    const v = speedAtHr(model, hr, T, 1.5, 7);
    if (Number.isFinite(v) && v >= lo && v <= hi) out.push([hr, v]);
  }
  return out;
}

/**
 * 默认对比的时期：数据充足的点里，每隔约 gapDays 天取一个，最后一个一定取。
 * 返回 timeline 下标。
 */
export function defaultPeriods(timeline, { gapDays = 56, minRuns = 6, minHours = 4, max = 5 } = {}) {
  const good = timeline.map((p, i) => [p, i]).filter(([p]) => p.ok && p.nRuns >= minRuns && p.runHours >= minHours);
  if (!good.length) {
    const any = timeline.map((p, i) => [p, i]).filter(([p]) => p.ok);
    return any.length ? [any[any.length - 1][1]] : [];
  }
  const picked = [];
  let lastMs = -Infinity;
  for (const [p, i] of good) {
    if (p.endMs - lastMs >= gapDays * DAY) {
      picked.push(i);
      lastMs = p.endMs;
    }
  }
  const lastGood = good[good.length - 1][1];
  if (picked[picked.length - 1] !== lastGood) {
    if (timeline[lastGood].endMs - timeline[picked[picked.length - 1]].endMs < (gapDays / 2) * DAY) picked.pop();
    picked.push(lastGood);
  }
  return picked.slice(-max);
}

/** 最近一个能给出预测的时间线点。 */
export function latestPoint(timeline) {
  for (let i = timeline.length - 1; i >= 0; i--) if (timeline[i].ok && Number.isFinite(timeline[i].vdot)) return i;
  return -1;
}

/** 各距离的历史最佳（训练里的段落，不一定是全力）。 */
export function personalBests(res) {
  const out = [];
  for (const m of EFFORT_DISTANCES) {
    const list = res.efforts.filter((e) => e.m === m).sort((a, b) => a.timeS - b.timeS);
    if (list.length) out.push({ m, best: list[0], top: list.slice(0, 3) });
  }
  return out;
}

/**
 * “能力曲线”图要的数据：截至 point 这个时期的各距离预测，和训练里实际跑出过的最快段落放在一起。
 *   preds   [{ key, m, label, time, lo, hi, method, caveat }]  按距离从短到长
 *   efforts [{ m, best, recent }]  每个距离历史最快的一段，和近 effortDays 天里最快的一段（没有就是 null；
 *           两者是同一段时 recent === best）。只算 point 之前的，排除掉的段落不算。
 * point 没有预测时返回 null。
 */
export function abilityCurve(res, point) {
  if (!point || !point.predictions) return null;
  const preds = DISTANCES.filter((d) => point.predictions[d.key]).map((d) => ({ ...d, ...point.predictions[d.key] }));
  if (!preds.length) return null;
  const excluded = new Set(res.opts.excludeEfforts || []);
  const from = point.endMs - res.opts.effortDays * DAY;
  const fastest = (list) => list.reduce((b, e) => (!b || e.timeS < b.timeS ? e : b), null);
  const efforts = [];
  for (const m of EFFORT_DISTANCES) {
    const list = res.efforts.filter((e) => e.m === m && e.startMs <= point.endMs && !excluded.has(`${e.id}|${e.m}`));
    if (!list.length) continue;
    efforts.push({ m, best: fastest(list), recent: fastest(list.filter((e) => e.startMs > from)) });
  }
  return { preds, efforts, weeks: Math.round(res.opts.effortDays / 7) };
}

/** 活动列表的行，按开始时间排序（读不了的放最后）。 */
export function activityRows(acts, tz) {
  const sorted = acts.slice().sort((x, y) => (x.ok && y.ok ? x.startMs - y.startMs : x.ok ? -1 : y.ok ? 1 : 0));
  return sorted.map((a) => {
    if (!a.ok) return { id: a.id, file: a.file, format: a.format || '', ok: false, why: a.why };
    const s = a.summary;
    // 心率齐不齐：路跑在 analyze 里已经算过，别的活动现算
    const cover = a.hrCover || (a.rec && a.veq && a.hr ? hrCoverage(a) : null);
    return {
      id: a.id,
      file: a.file,
      // 文件格式（'tcx' / 'gpx'）和距离的来历（'device' 手表累计，'gps' 按坐标算的，'none' 没有）
      format: a.format || '',
      distSource: a.distSource || 'device',
      ok: true,
      day: localDay(a.startMs, tz),
      time: new Date(a.startMs + tz * 60e3).toISOString().slice(11, 16),
      kind: a.kind,
      kindLabel: KIND_LABEL[a.kind] || a.kind,
      kindWhy: a.kindWhy,
      km: s.distance / 1000,
      recS: s.recS,
      vRun: s.vRun,
      // hrRun 是有读数的那些秒的中位数：hr 为 'partial' 时它只代表记到的那一截，'none' 时是 NaN
      hrRun: s.hrRun,
      hr: cover ? cover.level : '',
      hrFrac: cover ? cover.frac : NaN,
      up: s.up,
      decoupling: a.decoupling ? a.decoupling.pct : NaN,
      repairs: Object.values(a.repairs || {}).reduce((x, y) => x + y, 0),
    };
  });
}

/** 整体概况。 */
export function overview(acts, res) {
  const byKind = {};
  let repaired = 0;
  let points = 0;
  let failed = 0;
  for (const a of acts) {
    if (!a.ok) {
      failed++;
      continue;
    }
    byKind[a.kind] = (byKind[a.kind] || 0) + 1;
    points += a.points || 0;
    for (const v of Object.values(a.repairs || {})) repaired += v;
  }
  const roads = res.roads;
  return {
    total: acts.length,
    failed,
    byKind,
    points,
    repaired,
    from: roads.length ? localDay(roads[0].startMs, res.opts.tzOffsetMin) : '',
    to: roads.length ? localDay(roads[roads.length - 1].startMs, res.opts.tzOffsetMin) : '',
    hrMax: res.hrMax,
    hrMaxEstimated: !Number.isFinite(res.opts.hrMax),
    hrRest: res.hrRest,
    tau: res.tau,
    k: res.anchor ? res.anchor.k : NaN,
    calibrationPoints: res.anchor ? res.anchor.n : 0,
  };
}

/**
 * 心率够不够用：页面靠它决定哪些东西照常画、哪些要藏起来或者说明原因。res 是 analyze() 的结果。
 *   level        'full' 路跑都带心率；'mixed' 有的带、有的不带或只带一截；'none' 一次带心率的都没有；'' 没有路跑
 *   roads, full, partial, none   路跑总数，心率齐全 / 只有一部分 / 完全没有的各几次
 *   fitted       进了心率模型的路跑次数
 *   weeks        { total, ok, nohr, thin }  时间线上各种周的个数：给得出估计的、跑得够但心率不够的、跑得太少的
 *   staleWeeks   最近连着几周给不出估计（0 就是最后一周有估计）；staleWhy 是原因：'nohr' / 'thin' / ''
 *   hrMaxKnown   最大心率有没有数（一次带心率的路跑都没有、用户也没填时是 false）
 *   can          { ability, hrPace, decoupling, flowerColor }  这份数据里还给得出的：能力和预测（山、林线、预测表）、
 *                心率–配速曲线、有氧解耦、花的心率色。最佳段落、跑量、步频、活动列表不靠心率，一直都有
 */
export function hrStatus(res) {
  const h = res.hr || { roads: res.roads.length, full: res.roads.length, partial: 0, none: 0, fitted: res.roads.length };
  const tl = res.timeline;
  const li = latestPoint(tl);
  const count = (why) => tl.filter((p) => !p.ok && p.reason === why).length;
  const last = tl[tl.length - 1];
  return {
    level: !h.roads ? '' : h.full === h.roads ? 'full' : h.full + h.partial === 0 ? 'none' : 'mixed',
    ...h,
    weeks: { total: tl.length, ok: tl.filter((p) => p.ok).length, nohr: count('nohr'), thin: count('thin') },
    staleWeeks: tl.length - 1 - li,
    staleWhy: last && !last.ok ? last.reason || 'thin' : '',
    hrMaxKnown: Number.isFinite(res.hrMax),
    can: {
      ability: li >= 0,
      hrPace: tl.some((p) => p.ok && p.model),
      decoupling: res.roads.some((a) => a.decoupling),
      flowerColor: h.full > 0 && Number.isFinite(res.hrMax),
    },
  };
}

/**
 * 单次路跑的检查图数据：实测心率、模型心率、等效速度，按秒。模型取这次跑步所在时期的。
 * hasHr 为假（这次跑步切不出带心率的片段）时没有模型线，u 是 NaN：页面不该画心率图，更不该写“当天偏移 0”。
 * hrLevel / hrFrac 是这次跑步的心率覆盖（见 analysis.js 的 hrCoverage）。
 */
export function runDetail(res, act) {
  const point = res.timeline.find((p) => p.ok && p.endMs >= act.startMs + 1) || [...res.timeline].reverse().find((p) => p.ok);
  const n = act.n;
  const model = new Float32Array(n).fill(NaN);
  let u = NaN;
  const run = act.kind === 'road' ? runSegments(act, act.id) : null;
  const hasHr = !!(run && run.segs.length);
  if (point && hasHr) {
    const sim = simulateRun(point.model, run);
    u = sim.u;
    run.segs.forEach((s, si) => {
      for (let k = 0; k < s.v.length; k++) model[s.start + k] = sim.hr[si][k];
    });
  }
  const cover = act.hrCover || (act.rec && act.veq ? hrCoverage(act) : { level: '', frac: NaN });
  return { n, hr: act.hr, veq: act.veq, v: act.v, alt: act.altS, cad: act.cad, cadScale: act.summary.cadScale, model, u, period: point && hasHr ? point.day : '', tau: res.tau, hasHr, hrLevel: cover.level, hrFrac: cover.frac };
}

/** 步频部分：按选中的时期算，并给每次跑步补上本地日期。 */
function formWithDays(res, sel) {
  const form = formReport(
    res.roads,
    sel.map((i) => periodRange(res.timeline[i].endMs, res.opts.windowDays)),
  );
  if (form) for (const r of form.perRun) r.day = localDay(r.startMs, res.opts.tzOffsetMin);
  return form;
}

/**
 * 页面主体要的全部数据。selected 为要并排看的时间线下标（不传就用默认），at 是游标所在的下标（不传就是最近一个能给出预测的）。
 */
export function buildReport(acts, res, { selected, at } = {}) {
  const tl = res.timeline;
  const sel = selected && selected.length ? selected : defaultPeriods(tl);
  const li = latestPoint(tl);
  const ci = Number.isInteger(at) && tl[at] && tl[at].ok && Number.isFinite(tl[at].vdot) ? at : li;
  const latest = li >= 0 ? tl[li] : null;
  const periods = sel.map((i) => {
    const p = tl[i];
    return {
      index: i,
      day: p.day,
      fromDay: localDay(p.endMs - res.opts.windowDays * DAY, res.opts.tzOffsetMin),
      nRuns: p.nRuns,
      runHours: p.runHours,
      vdot: p.vdot,
      vdotAerobic: p.vdotAerobic,
      drift: p.drift,
      tau: res.tau,
      rows: p.model ? hrPaceRow(p.model) : [],
      rowsLate: p.model ? hrPaceRow(p.model, 1) : [],
      curve: p.model ? hrPaceCurve(p.model) : [],
      range: p.model ? supportedRange(p.model) : [NaN, NaN],
      predictions: p.predictions,
    };
  });
  return {
    overview: overview(acts, res),
    // 心率够不够用（见 hrStatus）：没有心率、只有一部分、混着来的数据，页面照它来藏东西、写说明
    hr: hrStatus(res),
    latestIndex: li,
    latest,
    distances: DISTANCES,
    periods,
    selected: sel,
    timeline: tl,
    cursorIndex: ci,
    ability: abilityCurve(res, ci >= 0 ? tl[ci] : null),
    pbs: personalBests(res),
    backtest: backtest(res),
    activities: activityRows(acts, res.opts.tzOffsetMin),
    decouplings: res.roads.filter((a) => a.decoupling).map((a) => ({ id: a.id, day: localDay(a.startMs, res.opts.tzOffsetMin), startMs: a.startMs, ...a.decoupling })),
    form: formWithDays(res, sel),
  };
}
