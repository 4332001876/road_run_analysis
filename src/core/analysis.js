// 把各部分串起来：按日期滚动拟合心率模型，算有氧 / 实测 / 无氧 / 耐力几层指标，给出各距离预测。

import { runSegments, fitHrModel, speedAtHr, hrAtSpeed, supportedRange, modelBeta, TAU_GRID, KNOTS } from './hrmodel.js';
import {
  bestEfforts,
  vdotFromRace,
  raceTimeFromVdot,
  vo2Cost,
  tandaMarathon,
  fitCriticalSpeed,
  DISTANCES,
} from './perf.js';
import { RUN_SPEED } from './features.js';

const DAY = 86400e3;

/**
 * 一段时间里有心率读数的秒至少占这么多，凭心率算的东西（解耦、花的颜色、“心率齐全”）才算数。
 * 手表导出的路跑里覆盖都在 98% 以上；低于这个数就是心率带中途掉了，或者文件里只带了一截。
 */
export const MIN_HR_COVER = 0.8;
/** 最佳段落的平均心率：这一段里有读数的秒不到一半，就不报（短段落里掉一二十秒读数是常事，所以比上面松）。 */
export const MIN_EFFORT_HR_COVER = 0.5;

/**
 * 一次活动的心率覆盖：跑动的秒里，有心率读数的占多少。没有心率的 GPX 是 0，心率中途断掉的在 0 和 1 之间。
 * 返回 { frac, runS（跑动秒数）, hrS（其中有心率的）, level }；
 * level：'full'（≥ MIN_HR_COVER）、'partial'（有，但不全）、'none'（一秒也没有）。
 */
export function hrCoverage(c) {
  let runS = 0;
  let hrS = 0;
  for (let i = 0; i < c.n; i++) {
    if (!c.rec[i] || !(c.veq[i] >= RUN_SPEED)) continue;
    runS++;
    if (Number.isFinite(c.hr[i])) hrS++;
  }
  const frac = runS ? hrS / runS : 0;
  return { frac, runS, hrS, level: hrS === 0 ? 'none' : frac >= MIN_HR_COVER ? 'full' : 'partial' };
}

/** [from, to] 这些秒里有心率读数的比例。 */
function hrShareIn(hr, from, to) {
  let have = 0;
  for (let i = from; i <= to; i++) if (Number.isFinite(hr[i])) have++;
  return to >= from ? have / (to - from + 1) : 0;
}

/**
 * 预测区间的基本宽度。严格逐次回测（每个目标只用它之前的数据）平均绝对误差约 5%，
 * 见 README“回测”。各方法自己的上下限再在这个基础上放宽。
 */
export const BAND = 0.05;

export const DEFAULTS = {
  windowDays: 42, // 心率模型的时期长度
  effortDays: 84, // “最近实测成绩”回看多久
  volumeDays: 56, // 跑量、Tanda 用多久（原文 8 周）
  stepDays: 7, // 时间线每隔几天算一次
  calibrationQuantile: 0.5,
  minRuns: 3, // 一个时期至少几次路跑
  minRunHours: 1.5, // 一个时期至少多少小时跑动数据
  // 一个时期的跑动时间里，有心率的至少占多少才拟合：只剩零星几次带心率时，模型说的是那几次，不是这个时期
  minHrShare: 0.5,
  hrRest: 55,
  // 各时期参数向全部数据的拟合收缩的强度（样本数，约等于多少秒的跑动数据）：
  // 截距 a 放得松，体能变化主要体现在它上面。斜率、折点、漂移收得紧（约 8 小时数据的分量）：
  // 一次跑步大多只有一个速度，6 周窗口里斜率和当天偏移分不开，放开拟合时曲线形状会乱变
  priorStrength: { a: 300, slope: 30000, drift: 30000 },
  hrMax: NaN, // NaN 表示从数据估
  tzOffsetMin: 480,
};

/** 本地日期字符串 YYYY-MM-DD。 */
export function localDay(ms, tzOffsetMin = DEFAULTS.tzOffsetMin) {
  return new Date(ms + tzOffsetMin * 60e3).toISOString().slice(0, 10);
}

/** 30 秒滑动平均心率的最大值。 */
export function peakHr(c, win = 30) {
  let best = NaN;
  let s = 0;
  let n = 0;
  for (let i = 0; i < c.n; i++) {
    const h = c.hr[i];
    if (Number.isFinite(h)) (s += h), n++;
    if (i >= win) {
      const o = c.hr[i - win];
      if (Number.isFinite(o)) (s -= o), n--;
    }
    if (n >= win * 0.8 && !(s / n <= best)) best = s / n;
  }
  return best;
}

/**
 * 最大心率估计：各次路跑 30 秒心率峰值里的第 3 高。最高的一两个常是光电心率的尖峰。
 */
export function estimateHrMax(roads) {
  // 不能写 roads.map(peakHr)：map 会把下标当第二个参数（窗口长度）传进去
  const peaks = roads.map((r) => peakHr(r)).filter(Number.isFinite).sort((a, b) => b - a);
  if (!peaks.length) return NaN;
  return Math.round(peaks[Math.min(2, peaks.length - 1)]);
}

/**
 * Swain 等 (1994, 1997)：%HRR ≈ %VO2R。用心率模型在若干心率上的速度，反推 VO2max：
 *   VO2max = 3.5 + (VO2(v) − 3.5) / ((HR − HRrest)/(HRmax − HRrest))
 * VO2(v) 用 Daniels 的跑步耗氧式，所以得到的是“跑步的有效 VO2max”，和 VDOT 同一口径。
 * 只在模型有数据支撑的速度范围内取心率，取中位数。
 */
export function vdotFromHrModel(m, hrRest, hrMax) {
  const [lo, hi] = supportedRange(m);
  if (!Number.isFinite(lo)) return NaN;
  const hLo = Math.max(hrAtSpeed(m, lo), hrRest + 0.6 * (hrMax - hrRest));
  const hHi = Math.min(hrAtSpeed(m, hi), hrRest + 0.92 * (hrMax - hrRest));
  const vals = [];
  for (let h = Math.ceil(hLo); h <= hHi; h++) {
    const v = speedAtHr(m, h, 0, lo, hi);
    if (!Number.isFinite(v)) continue;
    const frac = (h - hrRest) / (hrMax - hrRest);
    vals.push(3.5 + (vo2Cost(v * 60) - 3.5) / frac);
  }
  if (!vals.length) return NaN;
  vals.sort((a, b) => a - b);
  return vals[vals.length >> 1];
}

/** 某次跑步按本地日期分到第几周（周一开始），给跑量统计用。 */
function weekKey(ms, tz) {
  const d = new Date(ms + tz * 60e3);
  const dow = (d.getUTCDay() + 6) % 7;
  return Math.floor((ms + tz * 60e3 - dow * DAY) / DAY / 7);
}

/** 训练量：截至 endMs 的 days 天内的路跑。 */
function volume(roads, endMs, days) {
  const from = endMs - days * DAY;
  let km = 0;
  let sec = 0;
  let longest = 0;
  let n = 0;
  for (const r of roads) {
    if (r.startMs <= from || r.startMs > endMs) continue;
    const d = r.summary.distance / 1000;
    km += d;
    sec += r.summary.runS;
    longest = Math.max(longest, d);
    n++;
  }
  return { weeklyKm: (km / days) * 7, meanPaceS: km > 0 ? sec / km : NaN, longestKm: longest, runs: n, km };
}

/**
 * 主分析。acts 为 load.js 产出的活动（已去重、按时间排序）。返回：
 *   opts, hrMax, hrRest, roads, efforts, tau, timeline: [点], anchor, speedFactor,
 *   hr: { roads, full, partial, none, fitted }  路跑里心率齐全 / 只有一部分 / 完全没有的各几次，进了心率模型的几次
 * 每次路跑上挂 hrCover（见 hrCoverage）、efforts、decoupling。
 * 每个时间线点：
 *   { endMs, day, ok, why, reason, model, vdotHr, vdotAerobic, vdotPerf, perfEffort, vdotShort, cs,
 *     volume, drift, predictions: { key: { time, lo, hi, method } },
 *     nRuns / nHrRuns（窗口里进了心率模型的路跑）, runHours（它们的片段时长）,
 *     nRoadRuns（窗口里全部路跑）, movingHours（全部跑动时间）, hrShare（跑动时间里有心率的比例） }
 * ok 为假时 reason 说为什么：'thin' 跑得太少，'nohr' 跑得够、但心率不够，'fit' 拟合失败。
 *
 * 没有心率的路跑不进心率模型，也不影响它：心率模型（vdotHr、漂移、心率–配速曲线）只看带心率的那些，
 * 和把没有心率的文件拿掉以后拟合出来的一样。没有心率的周不给能力估计，也不给预测。
 * 最佳段落、跑量、步频不靠心率，照常算（时间线点上的 perfEffort、shortEffort、volume 每一周都有）；
 * 没有心率的跑步里跑出的段落照样是成绩，实测能力和标定都用它。
 */
export function analyze(acts, userOpts = {}) {
  const opts = { ...DEFAULTS, ...userOpts };
  const roads = acts.filter((a) => a.ok && a.kind === 'road');
  const hrMax = Number.isFinite(opts.hrMax) ? opts.hrMax : estimateHrMax(roads);
  const hrRest = opts.hrRest;
  // 只有切得出心率片段的路跑进模型。没有心率的不能占着名额：它们不带样本，却会被数进“几次路跑”、冲淡先验的权重
  const segs = roads.map((a) => runSegments(a, a.id)).filter((s) => s.segs.length);

  // 最佳段落
  const efforts = [];
  const hr = { roads: roads.length, full: 0, partial: 0, none: 0, fitted: segs.length };
  roads.forEach((a) => {
    a.hrCover = hrCoverage(a);
    hr[a.hrCover.level]++;
    const e = bestEfforts(a);
    for (const b of e.byDistance) {
      // 段落里心率缺了一大半时，平均出来的不是这一段的心率，不报
      const tail = Math.max(b.startS, Math.round(b.endS - (b.endS - b.startS) * 0.2));
      efforts.push({
        id: a.id,
        startMs: a.startMs,
        day: localDay(a.startMs, opts.tzOffsetMin),
        m: b.m,
        timeS: b.timeS,
        startS: b.startS,
        avgHr: hrShareIn(a.hr, b.startS, b.endS) >= MIN_EFFORT_HR_COVER ? b.avgHr : NaN,
        lastHr: hrShareIn(a.hr, tail, b.endS) >= MIN_EFFORT_HR_COVER ? b.lastHr : NaN,
        vdot: vdotFromRace(b.m, b.timeS),
      });
    }
    a.efforts = e;
    a.decoupling = decoupling(a);
  });
  const excluded = new Set(opts.excludeEfforts || []);
  const effortKey = (e) => `${e.id}|${e.m}`;
  const usable = efforts.filter((e) => !excluded.has(effortKey(e)));

  // τ 用全部数据定一次（各时期单独定很不稳，而且慢）
  const all = fitHrModel(segs, segs.map(() => 1), { taus: TAU_GRID });
  const tau = all ? all.tau : 60;
  const ps = opts.priorStrength;
  const prior = all ? { beta: modelBeta(all), strength: [ps.a, ps.slope, ...KNOTS.map(() => ps.slope), ps.drift] } : null;

  const timeline = [];
  if (roads.length) {
    const first = roads[0].startMs;
    const last = roads[roads.length - 1].startMs;
    for (let end = first + opts.stepDays * DAY; end < last + opts.stepDays * DAY; end += opts.stepDays * DAY) {
      timeline.push(evaluateAt(Math.min(end, last + 1), { roads, segs, usable, hrMax, hrRest, tau, prior, opts }));
    }
    if (timeline.length && timeline[timeline.length - 1].endMs < last + 1) {
      timeline.push(evaluateAt(last + 1, { roads, segs, usable, hrMax, hrRest, tau, prior, opts }));
    }
  }

  // 标定：训练里的段落都不超过真实能力，所以“实测 VDOT / 心率推算 VDOT”的上包络就是两者的换算系数
  const anchor = calibrate(timeline, { q: opts.calibrationQuantile });
  for (const p of timeline) finishPoint(p, anchor ? anchor.k : NaN);

  return { opts, hrMax, hrRest, tau, roads, efforts, timeline, anchor, effortKey, overall: all, hr };
}

/**
 * 在 endMs 这一时刻（不含之后的数据）做一次评估。
 * ctx.segs 是进心率模型的路跑（runSegments 的结果，只含切得出片段的）；ctx.roads 是全部路跑。
 */
export function evaluateAt(endMs, ctx) {
  const { roads, segs, usable, hrMax, hrRest, tau, prior, opts } = ctx;
  const from = endMs - opts.windowDays * DAY;
  const weights = segs.map((s) => {
    if (s.startMs > endMs || s.startMs <= from || !s.segs.length) return 0;
    // 三角权重：越近越重，窗口最早一天 0.3
    return 0.3 + 0.7 * ((s.startMs - from) / (endMs - from));
  });
  let runHours = 0;
  let nRuns = 0;
  segs.forEach((s, i) => {
    if (!weights[i]) return;
    nRuns++;
    for (const g of s.segs) runHours += g.v.length / 3600;
  });
  // 窗口里全部路跑（不管有没有心率）：跑了几次、跑动多久、其中有心率的占多少
  let nRoadRuns = 0;
  let runS = 0;
  let hrS = 0;
  for (const r of roads) {
    if (r.startMs > endMs || r.startMs <= from) continue;
    const c = r.hrCover || hrCoverage(r);
    nRoadRuns++;
    runS += c.runS;
    hrS += c.hrS;
  }
  const point = { endMs, day: localDay(endMs - 1, opts.tzOffsetMin), nRuns, nHrRuns: nRuns, nRoadRuns, runHours, movingHours: runS / 3600, hrShare: runS ? hrS / runS : 0, ok: false };
  point.volume = volume(roads, endMs, opts.volumeDays);

  // 最近实测：effortDays 内 3 km 以上段落的最高 VDOT；1–2 km 段落单列（无氧/速度储备）
  const recent = usable.filter((e) => e.startMs <= endMs && e.startMs > endMs - opts.effortDays * DAY);
  const longE = recent.filter((e) => e.m >= 3000);
  const shortE = recent.filter((e) => e.m >= 800 && e.m <= 2000);
  point.perfEffort = longE.reduce((b, e) => (!b || e.vdot > b.vdot ? e : b), null);
  point.vdotPerf = point.perfEffort ? point.perfEffort.vdot : NaN;
  point.shortEffort = shortE.reduce((b, e) => (!b || e.vdot > b.vdot ? e : b), null);
  point.vdotShort = point.shortEffort ? point.shortEffort.vdot : NaN;

  // 临界速度：近期各时长的最远距离（2–20 分钟），取上包络
  const env = new Map();
  for (const r of roads) {
    if (r.startMs > endMs || r.startMs <= endMs - opts.effortDays * DAY) continue;
    for (const b of r.efforts.byDuration) {
      if (b.s < 120 || b.s > 1200) continue;
      if (!env.has(b.s) || env.get(b.s) < b.distM) env.set(b.s, b.distM);
    }
  }
  const cs = fitCriticalSpeed([...env.entries()].map(([t, d]) => ({ t, d })));
  point.cs = cs && cs.cs > 0 && cs.dPrime > 0 ? cs : null;

  // 带心率的跑步太少，或者这个时期的跑动大半没有心率：不拟合。后一种情况硬拟合出来的是“那几次带心率的跑步”的模型，
  // 多半还都挤在窗口的一头，拿它当这个时期的能力会差出好几个 VDOT
  const sparse = point.hrShare < opts.minHrShare;
  if (nRuns < opts.minRuns || runHours < opts.minRunHours || sparse) {
    // 跑得够、只是心率不够的，单独说明：这不是“练得太少”
    const ranEnough = nRoadRuns >= opts.minRuns && point.movingHours >= opts.minRunHours;
    point.reason = ranEnough && (sparse || nRuns < nRoadRuns || point.hrShare < MIN_HR_COVER) ? 'nohr' : 'thin';
    point.why =
      point.reason === 'nohr'
        ? `心率不足：${nRoadRuns} 次路跑里能进心率模型的 ${nRuns} 次、${runHours.toFixed(1)} 小时（跑动时间里有心率的占 ${Math.round(point.hrShare * 100)}%）`
        : `数据不足：${nRuns} 次路跑，${runHours.toFixed(1)} 小时`;
    return point;
  }
  const m = fitHrModel(segs, weights, { taus: [tau], prior });
  if (!m) {
    point.reason = 'fit';
    point.why = '拟合失败';
    return point;
  }
  point.ok = true;
  point.model = m;
  point.drift = m.d;
  point.vdotHr = vdotFromHrModel(m, hrRest, hrMax);
  // 同一时期窗口内（不是 effortDays）的最佳段落，给标定用
  const inWindow = longE.filter((e) => e.startMs > from);
  point.windowEffort = inWindow.reduce((b, e) => (!b || e.vdot > b.vdot ? e : b), null);
  return point;
}

/**
 * 标定系数 k = 实测 VDOT / 心率推算 VDOT。心率推算依赖 HRmax、HRrest 和 Swain 的线性假设，
 * 个人偏差可以有 ±10%，所以用实测段落来定一个系数。
 *
 * 训练里的段落一般不是全力，单个时期的比值偏低；而心率推算本身有 ±3 左右的噪声，取高百分位
 * 会专挑心率推算偏低的时期，标定后整体偏乐观（回测里 75 百分位比中位数差）。
 * 所以取数据充足的时期（≥ 6 次路跑、≥ 4 小时）里比值的中位数（q 可调）。
 * beforeMs：只用这个时刻以前的时期（回测用，避免用到未来数据）。
 * 返回 { k, n, points: [{ day, ratio, effort }] }，没有可用时期返回 null。
 */
export function calibrate(timeline, { beforeMs = Infinity, q = 0.5 } = {}) {
  const pts = [];
  for (const p of timeline) {
    if (p.endMs > beforeMs) continue;
    if (!p.ok || p.nRuns < 6 || p.runHours < 4 || !p.windowEffort || !Number.isFinite(p.vdotHr)) continue;
    pts.push({ day: p.day, ratio: p.windowEffort.vdot / p.vdotHr, effort: p.windowEffort, vdotHr: p.vdotHr });
  }
  if (!pts.length) return null;
  const rs = pts.map((p) => p.ratio).sort((a, b) => a - b);
  const pos = q * (rs.length - 1);
  const k = rs[Math.floor(pos)] + (rs[Math.ceil(pos)] - rs[Math.floor(pos)]) * (pos - Math.floor(pos));
  return { k, n: pts.length, points: pts };
}
/** 由耐力指标给出全马相对 Daniels 预测的放慢系数（≥1），以及 Tanda 预测。 */
function enduranceFactor(vdot, vol) {
  const daniels = raceTimeFromVdot(vdot, 42195);
  if (!(vol.weeklyKm > 0) || !Number.isFinite(vol.meanPaceS)) return { factor: 1, tanda: NaN, daniels };
  const tanda = tandaMarathon(vol.weeklyKm, vol.meanPaceS);
  return { factor: Math.max(1, tanda / daniels), tanda, daniels };
}

/**
 * 长距离预测的前提是练过相应的量。门槛是常见的训练经验值（不是文献结论）：
 * 半马：周跑量 ≥ 20 km 且最长一次 ≥ 14 km；全马：周跑量 ≥ 40 km 且最长一次 ≥ 25 km。
 * 不满足时返回一句提示，否则返回 ''。
 */
export function volumeCaveat(key, vol) {
  const need = { hm: [20, 14], fm: [40, 25] }[key];
  if (!need) return '';
  const short = [];
  if (!(vol.weeklyKm >= need[0])) short.push(`周跑量（近 8 周平均）${Math.round(vol.weeklyKm)} km`);
  if (!(vol.longestKm >= need[1])) short.push(`近 8 周最长一次 ${Math.round(vol.longestKm)} km`);
  return short.length ? `${short.join('、')}，撑不起这个距离，只是理论值` : '';
}

function finishPoint(p, k) {
  p.vdotAerobic = p.ok && Number.isFinite(k) ? p.vdotHr * k : NaN;
  p.predictions = {};
  // 心率模型没法拟合的时期（数据太少）不给预测：只剩几个月前的段落，说明不了现在
  if (!p.ok) {
    p.vdot = NaN;
    return;
  }
  // 当前能力：标定后的有氧估计和近期实测取高者（实测是做到过的，是下限）
  const candidates = [p.vdotAerobic, p.vdotPerf].filter(Number.isFinite);
  p.vdot = candidates.length ? Math.max(...candidates) : NaN;
  if (!Number.isFinite(p.vdot)) return;
  const end = enduranceFactor(p.vdot, p.volume);
  p.endurance = end;
  // 速度储备：近期 1–2 km 最佳相对当前 VDOT 高多少（<1 不算，说明短距离没认真跑过）
  const speedFactor = Number.isFinite(p.vdotShort) ? Math.max(1, p.vdotShort / p.vdot) : 1;
  p.speedFactor = speedFactor;
  const logFM = Math.log(42195 / 10000);
  for (const d of DISTANCES) {
    const base = raceTimeFromVdot(p.vdot, d.m);
    let lo = base;
    let hi = base;
    let time = base;
    let method = 'VDOT';
    if (d.m > 10000) {
      // 10 km 以上按距离的对数插值放慢，到全马时等于 Tanda / Daniels
      const share = Math.min(1, Math.log(d.m / 10000) / logFM);
      const slow = end.factor ** share;
      hi = base * slow;
      time = base * Math.sqrt(slow);
      method = 'VDOT×耐力';
    } else if (d.m < 5000 && speedFactor > 1) {
      lo = raceTimeFromVdot(p.vdot * speedFactor, d.m);
      time = Math.sqrt(lo * base);
      method = 'VDOT×速度储备';
    }
    p.predictions[d.key] = { time, lo: Math.min(lo, time * (1 - BAND)), hi: Math.max(hi, time * (1 + BAND)), method, caveat: volumeCaveat(d.key, p.volume) };
  }
}

/**
 * 回测：挑出“像是全力”的段落（3 km 以上，VDOT 不低于前后 6 周内最高值的 98%），
 * 用它之前的数据（时间线上它之前最近的一点、只用之前时期的标定）预测这个距离，和实际比。
 * 返回 [{ effort, predicted, actual, errPct, day }]。
 */
export function backtest(res, { q = res.opts.calibrationQuantile } = {}) {
  const win = 42 * DAY;
  const longE = res.efforts.filter((e) => e.m >= 3000 && e.m <= 21097.5 && [3000, 5000, 10000, 21097.5].includes(e.m));
  const targets = longE.filter((e) => {
    const near = longE.filter((o) => Math.abs(o.startMs - e.startMs) <= win);
    const top = Math.max(...near.map((o) => o.vdot));
    return e.vdot >= 0.98 * top;
  });
  const out = [];
  for (const e of targets) {
    // 只用目标之前的时间线点（含之前的标定），所以不会用到未来数据；但 HRmax 和 τ 用了全部数据，
    // 更严格的逐次重算见 scripts/check_analysis.mjs walk=1
    const before = res.timeline.filter((p) => p.endMs <= e.startMs);
    const p = before[before.length - 1];
    if (!p || !p.ok || e.startMs - p.endMs > 14 * DAY) continue;
    const cal = calibrate(before, { q });
    if (!cal) continue;
    const copy = { ...p };
    finishPoint(copy, cal.k);
    const key = DISTANCES.find((d) => Math.abs(d.m - e.m) < 1)?.key;
    const pred = key ? copy.predictions[key] : null;
    if (!pred) continue;
    out.push({ effort: e, day: e.day, predicted: pred.time, lo: pred.lo, hi: pred.hi, actual: e.timeS, errPct: (pred.time / e.timeS - 1) * 100, k: cal.k, vdot: copy.vdot, vdotAerobic: copy.vdotAerobic, vdotPerf: copy.vdotPerf });
  }
  return out;
}

/**
 * 有氧解耦 Pa:HR（Friel）：稳定配速跑里，后半程“速度/心率”比前半程下降多少（%）。
 * 低于 5% 一般认为有氧耐力够这个时长。只算：去掉前 10 分钟热身后连续跑动 ≥ 40 分钟，
 * 且每分钟平均等效速度的变异系数 < 8%（间歇课、变速跑不算）。不满足返回 null。
 * 这段跑动里有心率的秒不到 minCover 也返回 null：心率只记了前半程或后半程时，剩下那一截自己的前后半
 * 比出来的不是这次跑步的解耦（同一次跑步能从 −3% 变成 −11%）。
 * 返回 { pct, minutes, ef1, ef2 }。
 */
export function decoupling(c, { warmupS = 600, minS = 2400, maxCv = 0.08, minCover = MIN_HR_COVER } = {}) {
  const v = [];
  const h = [];
  let running = 0;
  for (let i = warmupS; i < c.n; i++) {
    if (!c.rec[i] || !(c.veq[i] >= 2)) continue;
    running++;
    if (!Number.isFinite(c.hr[i])) continue;
    v.push(c.veq[i]);
    h.push(c.hr[i]);
  }
  if (v.length < minS || v.length < minCover * running) return null;
  const mins = [];
  for (let k = 0; k + 60 <= v.length; k += 60) {
    let s = 0;
    for (let j = k; j < k + 60; j++) s += v[j];
    mins.push(s / 60);
  }
  const mean = mins.reduce((a, b) => a + b, 0) / mins.length;
  const sd = Math.sqrt(mins.reduce((a, b) => a + (b - mean) ** 2, 0) / mins.length);
  if (sd / mean > maxCv) return null;
  const half = v.length >> 1;
  const avg = (arr, a, b) => {
    let s = 0;
    for (let i = a; i < b; i++) s += arr[i];
    return s / (b - a);
  };
  const ef1 = avg(v, 0, half) / avg(h, 0, half);
  const ef2 = avg(v, half, v.length) / avg(h, half, v.length);
  return { pct: ((ef1 - ef2) / ef1) * 100, minutes: v.length / 60, ef1, ef2 };
}