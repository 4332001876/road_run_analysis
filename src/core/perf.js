// 成绩相关：单次跑步里的最佳段落、Daniels VDOT、临界速度、Riegel、Tanda。

export const DISTANCES = [
  { key: '1k', m: 1000, label: '1 km' },
  { key: '1mi', m: 1609.344, label: '1 英里' },
  { key: '3k', m: 3000, label: '3 km' },
  { key: '5k', m: 5000, label: '5 km' },
  { key: '10k', m: 10000, label: '10 km' },
  { key: 'hm', m: 21097.5, label: '半马' },
  { key: 'fm', m: 42195, label: '全马' },
];

/** 最佳段落要算的距离（米），比预测的多几个短的，给临界速度模型用。 */
export const EFFORT_DISTANCES = [400, 800, 1000, 1500, 1609.344, 2000, 3000, 5000, 10000, 15000, 21097.5, 42195];
/** 最佳段落要算的时长（秒）。 */
export const EFFORT_DURATIONS = [60, 120, 180, 240, 300, 420, 600, 720, 900, 1200, 1800, 2400, 3600, 5400, 7200];

function meanOf(arr, a, b) {
  let s = 0;
  let n = 0;
  for (let i = a; i <= b; i++) if (Number.isFinite(arr[i])) (s += arr[i]), n++;
  return n ? s / n : NaN;
}

/**
 * 一次跑步里每个距离的最快用时、每个时长的最远距离。按钟表时间算（停表的时间也算在里面，
 * 这样偏保守，但不会把间歇课里两段快跑拼成一段）。
 * 返回 { byDistance: [{ m, timeS, startS, endS, avgHr, lastHr }], byDuration: [{ s, distM, startS, avgHr, lastHr }] }
 * lastHr 是段落最后 20% 的平均心率，用来判断是不是全力。
 */
export function bestEfforts(c) {
  const { n, dist, hr } = c;
  const total = dist[n - 1];
  const byDistance = [];
  for (const m of EFFORT_DISTANCES) {
    if (m > total + 1) break;
    let best = Infinity;
    let bi = -1;
    let bj = -1;
    let i = 0;
    for (let j = 0; j < n; j++) {
      // 最短的窗口 [i, j]，使得 dist[j] − dist[i] ≥ m
      while (i < j && dist[j] - dist[i + 1] >= m) i++;
      if (dist[j] - dist[i] < m) continue;
      // 线性插值出恰好跑满 m 的起点时刻，消除整秒取整
      const over = dist[j] - dist[i] - m;
      const step = i + 1 <= j ? dist[i + 1] - dist[i] : 0;
      const t = j - i - (step > 0 ? Math.min(1, over / step) : 0);
      if (t < best) {
        best = t;
        bi = i;
        bj = j;
      }
    }
    if (bi < 0) continue;
    const tail = Math.max(bi, Math.round(bj - (bj - bi) * 0.2));
    byDistance.push({ m, timeS: best, startS: bi, endS: bj, avgHr: meanOf(hr, bi, bj), lastHr: meanOf(hr, tail, bj) });
  }
  const byDuration = [];
  for (const s of EFFORT_DURATIONS) {
    if (s >= n) break;
    let best = -1;
    let bi = -1;
    for (let i = 0; i + s < n; i++) {
      const d = dist[i + s] - dist[i];
      if (d > best) {
        best = d;
        bi = i;
      }
    }
    if (bi < 0) continue;
    const tail = Math.round(bi + s * 0.8);
    byDuration.push({ s, distM: best, startS: bi, avgHr: meanOf(hr, bi, bi + s), lastHr: meanOf(hr, tail, bi + s) });
  }
  return { byDistance, byDuration };
}

// ---- Daniels & Gilbert (1979)，Daniels' Running Formula 里 VDOT 表的出处 ----

/** 以速度 v（m/min）跑步的摄氧量，ml/kg/min。 */
export function vo2Cost(vMpm) {
  return -4.6 + 0.182258 * vMpm + 0.000104 * vMpm * vMpm;
}

/** 能以 VO2max 的多大比例坚持 tMin 分钟。 */
export function vo2Fraction(tMin) {
  return 0.8 + 0.1894393 * Math.exp(-0.012778 * tMin) + 0.2989558 * Math.exp(-0.1932605 * tMin);
}

/** 用 timeS 跑完 m 米对应的 VDOT。 */
export function vdotFromRace(m, timeS) {
  const tMin = timeS / 60;
  return vo2Cost(m / tMin) / vo2Fraction(tMin);
}

/** 给定 VDOT 跑 m 米的预测用时（秒），二分求解。 */
export function raceTimeFromVdot(vdot, m) {
  let lo = m / 10; // 10 m/s，不可能更快
  let hi = m / 0.5;
  for (let k = 0; k < 80; k++) {
    const mid = (lo + hi) / 2;
    if (vdotFromRace(m, mid) > vdot) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** VDOT 对应的“VO2max 速度”（m/s）：vo2Cost(v) = VDOT。 */
export function vVdot(vdot) {
  const a = 0.000104;
  const b = 0.182258;
  const c = -4.6 - vdot;
  return (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a) / 60;
}

/** 速度 v（m/s）相当于 VDOT 的多少（vo2Cost(v)/VDOT）。 */
export function vdotFractionAtSpeed(vdot, v) {
  return vo2Cost(v * 60) / vdot;
}

// ---- 临界速度（Hill 1925；Monod & Scherrer 1965 的跑步版本；Jones 等 2010 的综述） ----

/**
 * 对若干 (t, d) 做 d = D′ + CS·t 的最小二乘。点应来自 2–20 分钟的全力段落。
 * 返回 { cs, dPrime, r2, n } 或 null。
 */
export function fitCriticalSpeed(points) {
  const n = points.length;
  if (n < 2) return null;
  let st = 0;
  let sd = 0;
  for (const p of points) (st += p.t), (sd += p.d);
  const mt = st / n;
  const md = sd / n;
  let stt = 0;
  let std = 0;
  let sdd = 0;
  for (const p of points) {
    stt += (p.t - mt) ** 2;
    std += (p.t - mt) * (p.d - md);
    sdd += (p.d - md) ** 2;
  }
  if (!(stt > 0)) return null;
  const cs = std / stt;
  const dPrime = md - cs * mt;
  const r2 = sdd > 0 ? (std * std) / (stt * sdd) : 1;
  return { cs, dPrime, r2, n };
}

/** 临界速度模型下跑 m 米的用时。m 不超过 D′ 时模型不适用，返回 NaN。 */
export function csRaceTime(cs, dPrime, m) {
  if (!(cs > 0) || m <= dPrime) return NaN;
  return (m - dPrime) / cs;
}

// ---- Riegel (1981) ----

export function riegel(t1, d1, d2, k = 1.06) {
  return t1 * (d2 / d1) ** k;
}

// ---- Tanda (2011)：用训练量和训练配速预测全马 ----

/**
 * Tanda G. Prediction of marathon performance time on the basis of training indices.
 * J Hum Sport Exerc 2011;6(3):511–520。原文用比赛前 8 周的训练：
 *   Pm (s/km) = 17.1 + 140.0·exp(−0.0053·K) + 0.55·P
 *   K = 平均每周跑量（km），P = 全部训练的平均配速（s/km）
 * 系数凭记忆写的，没有对照原文核对。原文样本是有系统训练的马拉松跑者（周跑量几十到上百公里），
 * 周跑量远低于这个范围时只能当参考，analysis.js 里会给这种情况加提示。
 */
export function tandaMarathon(weeklyKm, meanPaceSPerKm) {
  const pm = 17.1 + 140.0 * Math.exp(-0.0053 * weeklyKm) + 0.55 * meanPaceSPerKm;
  return pm * 42.195;
}
