// 步频与步幅。TCX 里和跑姿沾边的只有步频；加上速度可以算出步幅（速度 ÷ 步频）。
// 触地时间、垂直振幅、左右平衡这些真正的跑姿指标不在 TCX 里，这里什么也说不了。
//
// 做法：把每次路跑切成 10 秒一块，只留“平路、在跑、步频读数正常”的块，然后看三件事：
//   1) 步频、步幅随配速怎么变      2) 不同时期同配速下的步频      3) 跑久了以后同配速的步频掉不掉

import { fitLine } from './linalg.js';

const DAY = 86400e3;
export const BLOCK_S = 10;
export const FORM_LIMITS = { vMin: 2.2, vMax: 5.8, spmMin: 140, spmMax: 220, maxGrade: 0.03 };
/** “跑久了”的门槛：可用的块加起来至少这么多分钟。 */
export const LATE_MIN_MINUTES = 50;
/** 比前后段心率时，每一段里带心率的块至少占这么多。 */
export const LATE_HR_COVER = 0.8;

function median(arr) {
  const s = arr.filter(Number.isFinite).sort((x, y) => x - y);
  if (!s.length) return NaN;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
const mean = (arr) => (arr.length ? arr.reduce((x, y) => x + y, 0) / arr.length : NaN);

/**
 * 这次活动的步频读数乘几才是“步/分”。高驰（和 Garmin）的 TCX 记的是单脚的步数（88），
 * 也有设备直接记双脚（176）。判断在 features.js 里按跑动时的中位数做；没有步频读数返回 NaN。
 */
export function cadenceFactor(c) {
  const s = c.summary;
  return s && Number.isFinite(s.cadRun) ? s.cadScale : NaN;
}

/**
 * 把一次活动切成 10 秒的块，返回可用的块 [{ t（起始秒）, v（m/s）, spm（步/分）, hr }]。
 * 一块里只要有一秒停表、太慢/太快、坡度超过 3%、步频读数不在 140–220 之间，整块不要。
 */
export function cadenceBlocks(c) {
  const out = [];
  const f = cadenceFactor(c);
  if (!Number.isFinite(f)) return out;
  const L = FORM_LIMITS;
  for (let i = 0; i + BLOCK_S <= c.n; i += BLOCK_S) {
    let v = 0;
    let s = 0;
    let h = 0;
    let hn = 0;
    let ok = true;
    for (let k = i; k < i + BLOCK_S; k++) {
      const spm = c.cad[k] * f;
      if (!c.rec[k] || !(c.v[k] >= L.vMin && c.v[k] <= L.vMax) || !(spm >= L.spmMin && spm <= L.spmMax) || Math.abs(c.g[k]) > L.maxGrade) {
        ok = false;
        break;
      }
      v += c.v[k];
      s += spm;
      if (Number.isFinite(c.hr[k])) (h += c.hr[k]), hn++;
    }
    if (ok) out.push({ t: i, v: v / BLOCK_S, spm: s / BLOCK_S, hr: hn ? h / hn : NaN });
  }
  return out;
}

/**
 * 步频–配速曲线：按速度每 0.25 m/s 一档取中位数。数据不到 minBlocks 块的档不要。
 * 返回 [{ v, spm, stride（米/步）, minutes }]，按速度从慢到快。
 */
export function cadenceCurve(blocks, minBlocks = 30) {
  const bins = new Map();
  for (const b of blocks) {
    const k = Math.floor(b.v * 4);
    if (!bins.has(k)) bins.set(k, []);
    bins.get(k).push(b);
  }
  return [...bins.entries()]
    .sort((x, y) => x[0] - y[0])
    .filter(([, bs]) => bs.length >= minBlocks)
    .map(([, bs]) => {
      const v = median(bs.map((b) => b.v));
      const spm = median(bs.map((b) => b.spm));
      return { v, spm, stride: (v * 60) / spm, minutes: (bs.length * BLOCK_S) / 60 };
    });
}

/**
 * 用来比“同配速”的两个速度档：慢跑档围着全部数据速度的 30 百分位，快跑档围着 90 百分位，各 ±6%。
 * 两档挨得太近（一直一个配速）时没有快跑档。数据太少返回 null。
 */
export function paceBands(blocks) {
  if (blocks.length < 60) return null;
  const vs = blocks.map((b) => b.v).sort((x, y) => x - y);
  const q = (p) => vs[Math.floor(p * (vs.length - 1))];
  const mk = (center) => ({ center, lo: center * 0.94, hi: center * 1.06 });
  const easy = mk(q(0.3));
  const fast = mk(q(0.9));
  return { easy, fast: fast.lo > easy.hi ? fast : null };
}

/** 一组块在某个速度档里的步频中位数；不到 minBlocks 块返回 NaN。 */
export function bandCadence(blocks, band, minBlocks = 12) {
  if (!band) return { spm: NaN, minutes: 0 };
  const x = blocks.filter((b) => b.v >= band.lo && b.v < band.hi);
  return { spm: x.length >= minBlocks ? median(x.map((b) => b.spm)) : NaN, minutes: (x.length * BLOCK_S) / 60 };
}

/**
 * 跑久了步频掉不掉：把步频按 slope（步/分 每 m/s）折到同一配速，比较前 1/3 和后 1/3 的块。
 * 可用的块不到 LATE_MIN_MINUTES 分钟返回 null。返回 { d（步/分，负数是掉了）, dHr, minutes }。
 * dHr 是同时心率变了多少；前后两段里只要有一段带心率的块不到 LATE_HR_COVER，就是 NaN
 * （心率只记了一截时，拿那一截去和另一段比，差出来的数是错的）。步频的变化不受影响。
 */
export function lateChange(blocks, slope) {
  if ((blocks.length * BLOCK_S) / 60 < LATE_MIN_MINUTES) return null;
  const k = Math.floor(blocks.length / 3);
  const adj = (b) => b.spm - slope * (b.v - 3);
  const first = blocks.slice(0, k);
  const last = blocks.slice(-k);
  const hr = (bs) => {
    const h = bs.map((b) => b.hr).filter(Number.isFinite);
    return h.length >= LATE_HR_COVER * bs.length ? mean(h) : NaN;
  };
  return { d: mean(last.map(adj)) - mean(first.map(adj)), dHr: hr(last) - hr(first), minutes: (blocks.length * BLOCK_S) / 60 };
}

/**
 * 步频部分的全部数据。roads 为路跑活动（带特征），periods 为要对比的时期 [{ fromMs, endMs }]。
 * 块会缓存在活动对象上（cadBlocks），反复调用不重算。数据不到半小时返回 null。
 * 返回：
 *   hours, runs          用上了多少数据
 *   curve                全部数据的步频–配速曲线
 *   slope                速度每快 1 m/s 步频涨多少（步/分）
 *   bands                { easy, fast } 两个速度档
 *   share                { from, to, spmFrom, spmTo, cadence, stride }：从慢跑档提到快跑档，提速里步频、步幅各占多少
 *   perRun               [{ id, startMs, easy, fast, late }] 每次跑步在两个速度档的步频、后段变化
 *   late                 { n, median, drops }：后段变化的汇总（drops 是下降超过 2 步/分的次数）
 *   overall              { easy, fast }：全部数据在两个速度档的步频 { spm, minutes }
 *   periods              [{ curve, easy, fast, minutes }] 和入参 periods 一一对应
 */
export function formReport(roads, periods = []) {
  const runs = [];
  for (const a of roads) {
    if (!a.cadBlocks) a.cadBlocks = cadenceBlocks(a);
    if (a.cadBlocks.length >= 30) runs.push({ id: a.id, startMs: a.startMs, blocks: a.cadBlocks });
  }
  const all = runs.flatMap((r) => r.blocks);
  if (all.length < 180) return null;
  const line = fitLine(
    all.map((b) => b.v),
    all.map((b) => b.spm),
  );
  const slope = line ? line.b : 0;
  const bands = paceBands(all);
  let share = null;
  if (line && bands && bands.fast) {
    const from = bands.easy.center;
    const to = bands.fast.center;
    const spmFrom = line.a + line.b * from;
    const spmTo = line.a + line.b * to;
    const cadence = Math.log(spmTo / spmFrom) / Math.log(to / from);
    share = { from, to, spmFrom, spmTo, cadence, stride: 1 - cadence };
  }
  const perRun = runs.map((r) => ({
    id: r.id,
    startMs: r.startMs,
    easy: bands ? bandCadence(r.blocks, bands.easy).spm : NaN,
    fast: bands ? bandCadence(r.blocks, bands.fast).spm : NaN,
    late: lateChange(r.blocks, slope),
  }));
  const lates = perRun.filter((r) => r.late).map((r) => r.late.d);
  return {
    hours: (all.length * BLOCK_S) / 3600,
    runs: runs.length,
    curve: cadenceCurve(all),
    slope,
    bands,
    share,
    perRun,
    late: { n: lates.length, median: median(lates), drops: lates.filter((d) => d < -2).length },
    overall: { easy: bandCadence(all, bands.easy), fast: bandCadence(all, bands.fast) },
    periods: periods.map((p) => {
      const bs = runs.filter((r) => r.startMs > p.fromMs && r.startMs <= p.endMs).flatMap((r) => r.blocks);
      return {
        curve: cadenceCurve(bs, 18),
        easy: bands ? bandCadence(bs, bands.easy, 18) : { spm: NaN, minutes: 0 },
        fast: bands ? bandCadence(bs, bands.fast, 18) : { spm: NaN, minutes: 0 },
        minutes: (bs.length * BLOCK_S) / 60,
      };
    }),
  };
}

/**
 * 以速度 v（m/s）、步频 spm（步/分）跑 seconds 秒，脚落在哪里。给“落脚点”图用。
 * 返回 { step（每步多少米）, dt（两步隔多少秒）, footfalls（各次落脚离起点多少米，第一步在 0）, distance（一共跑出多少米）, steps（迈了几步，可以不是整数） }。
 */
export function stridePlan(v, spm, seconds = 3) {
  if (!(v > 0) || !(spm > 0) || !(seconds > 0)) return null;
  const step = (v * 60) / spm;
  const dt = 60 / spm;
  const footfalls = [];
  for (let i = 0; i * dt < seconds - 1e-9; i++) footfalls.push(i * step);
  return { step, dt, footfalls, distance: v * seconds, steps: seconds / dt };
}

/** 时期的起止毫秒（给 formReport 用）：endMs 往前 windowDays 天。 */
export function periodRange(endMs, windowDays) {
  return { fromMs: endMs - windowDays * DAY, endMs };
}
