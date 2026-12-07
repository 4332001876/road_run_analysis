// 从清洗后的每秒序列算出分析要用的量：速度、坡度、等效平地速度、爬升，以及活动级的概况。

import { isRunningSport, TRAIL_RUNNING, INDOOR_RUNNING } from './sport.js';

/** Minetti 等 (2002) 跑步能量消耗，J/(kg·m)，i 为坡度（升高/水平距离，小数）。 */
export function minettiCost(i) {
  return 155.4 * i ** 5 - 30.4 * i ** 4 - 43.3 * i ** 3 + 46.3 * i ** 2 + 19.5 * i + 3.6;
}

const FLAT_COST = minettiCost(0);
// 多项式系数是这篇文章被广泛引用的拟合式，凭记忆写的，没有对照原文核对；路跑坡度很小，影响有限。
// 它在下坡 -20% 左右能量最省（约平地的一半），实际在路上跑时省不了那么多（步幅、制动），
// 这里把下坡的收益封顶在平地成本的 80%。
const MIN_COST_RATIO = 0.8;
const MAX_GRADE = 0.3;

/** 坡度 i 下实际速度相当于平地的倍数。 */
export function gradeFactor(i) {
  if (!Number.isFinite(i)) return 1;
  const g = Math.max(-MAX_GRADE, Math.min(MAX_GRADE, i));
  return Math.max(MIN_COST_RATIO, minettiCost(g) / FLAT_COST);
}

/**
 * 每秒速度（m/s），用前后 half 秒的距离差，停表的秒是 NaN。
 * 高驰导出的累计距离是整数米，1 秒差分噪声有 ±1 m/s，所以必须拉开窗口。
 */
export function speedSeries(c, half = 5) {
  const { n, dist, rec } = c;
  const v = new Float32Array(n).fill(NaN);
  for (let i = 0; i < n; i++) {
    if (!rec[i]) continue;
    let a = Math.max(0, i - half);
    let b = Math.min(n - 1, i + half);
    while (a < i && !rec[a]) a++;
    while (b > i && !rec[b]) b--;
    if (b - a < 2) continue;
    v[i] = (dist[b] - dist[a]) / (b - a);
  }
  return v;
}

/** 平滑海拔：先补洞，再做 ±half 秒滑动平均。 */
export function smoothAltitude(alt, half = 10) {
  const n = alt.length;
  const filled = new Float64Array(n);
  let last = NaN;
  for (let i = 0; i < n; i++) {
    if (Number.isFinite(alt[i])) last = alt[i];
    filled[i] = last;
  }
  let first = NaN;
  for (let i = n - 1; i >= 0; i--) {
    if (Number.isFinite(alt[i])) first = alt[i];
    if (!Number.isFinite(filled[i])) filled[i] = first;
  }
  if (!Number.isFinite(filled[0])) return new Float32Array(n).fill(NaN);
  const pre = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + filled[i];
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - half);
    const b = Math.min(n - 1, i + half);
    out[i] = (pre[b + 1] - pre[a]) / (b - a + 1);
  }
  return out;
}

/** 坡度：前后各取到水平距离至少 minRun 米的两点，用平滑海拔差 / 距离差。 */
export function gradeSeries(c, altS, minRun = 25) {
  const { n, dist } = c;
  const g = new Float32Array(n).fill(0);
  if (!Number.isFinite(altS[0])) return g;
  let a = 0;
  let b = 0;
  for (let i = 0; i < n; i++) {
    while (a < i && dist[i] - dist[a + 1] >= minRun / 2) a++;
    if (b < i) b = i;
    while (b < n - 1 && dist[b] - dist[i] < minRun / 2) b++;
    const run = dist[b] - dist[a];
    if (run >= minRun * 0.8) g[i] = Math.max(-MAX_GRADE, Math.min(MAX_GRADE, (altS[b] - altS[a]) / run));
  }
  return g;
}

/** 带回滞的累计爬升/下降（米）。 */
export function climb(altS, hysteresis = 3) {
  let up = 0;
  let down = 0;
  let ref = NaN;
  for (const h of altS) {
    if (!Number.isFinite(h)) continue;
    if (!Number.isFinite(ref)) {
      ref = h;
      continue;
    }
    if (h - ref >= hysteresis) {
      up += h - ref;
      ref = h;
    } else if (ref - h >= hysteresis) {
      down += ref - h;
      ref = h;
    }
  }
  return { up, down };
}

function median(arr) {
  const a = arr.filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return NaN;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

/** 跑动的判据：速度不低于这个值（m/s，约 8:20/km）。 */
export const RUN_SPEED = 2.0;

/**
 * 给清洗后的活动补上分析序列和概况，原地挂在 c 上并返回 c：
 *   v       实际速度   g  坡度   veq  等效平地速度   altS  平滑海拔
 *   summary { distance, recS, movingS, runS, up, down, upPerKm, cadRun, cadScale, vRun, hrRun, gpsFrac }
 */
export function addFeatures(c) {
  const v = speedSeries(c);
  const altS = smoothAltitude(c.alt);
  const g = gradeSeries(c, altS);
  const veq = new Float32Array(c.n).fill(NaN);
  for (let i = 0; i < c.n; i++) if (Number.isFinite(v[i])) veq[i] = v[i] * gradeFactor(g[i]);
  c.v = v;
  c.altS = altS;
  c.g = g;
  c.veq = veq;

  let recS = 0;
  let movingS = 0;
  let runS = 0;
  const cadRun = [];
  const vRun = [];
  const hrRun = [];
  for (let i = 0; i < c.n; i++) {
    if (!c.rec[i]) continue;
    recS++;
    if (v[i] > 0.5) movingS++;
    if (veq[i] >= RUN_SPEED) {
      runS++;
      if (i % 5 === 0) {
        cadRun.push(c.cad[i]);
        vRun.push(v[i]);
        hrRun.push(c.hr[i]);
      }
    }
  }
  const { up, down } = climb(altS);
  const distance = c.dist[c.n - 1];
  c.summary = {
    distance,
    recS,
    movingS,
    runS,
    up,
    down,
    upPerKm: distance > 100 ? up / (distance / 1000) : 0,
    cadRun: median(cadRun),
    // 步频读数乘几才是每分钟步数：高驰（和 Garmin）的 TCX 记单脚步数（88），也有设备直接记双脚（176）
    cadScale: median(cadRun) < 120 ? 2 : 1,
    vRun: median(vRun),
    hrRun: median(hrRun),
    gpsFrac: c.gpsFrac,
  };
  return c;
}

/**
 * 路跑 / 越野 / 其它 的判别。只有 road 进入心率-配速和成绩分析。
 *
 * 先看文件自己怎么说（c.sport，归一过，见 sport.js），再看数据：
 *   - 别的运动（Biking、cycling、hiking …）：其它
 *   - 文件明说是越野跑：越野。不管爬升多少 —— 越野赛里有平路，爬升不到门槛不等于是路跑
 *   - 文件明说是跑步机 / 室内 / 虚拟跑：室内。不管有没有 GPS 点 —— 这类文件常带一条模拟出来的轨迹，
 *     距离和配速不是在路上跑出来的
 *   - 只说了“跑步”（'Running'）或者什么都没说（''）：全看数据，就是下面这几条。
 *     高驰不管路跑越野都写 running，所以通用的“跑步”不能省掉这一步
 * 声明只用来排除：没有哪种写法能跳过数据检查直接算路跑。
 *
 * 看数据的阈值是按这份数据定的（见 README “活动分类”）：
 *   - 无 GPS（跑步机/室内）：距离来自加速度计，配速不可靠
 *   - 越野/爬山：每公里爬升 > 20 m
 *   - 非跑步（走路、徒步）：跑动时的步频中位数 < 140 步/分，或跑动时间不到记录时间的 30%
 *
 * 返回 { kind, why, declared }：declared 为真表示这个结论是照文件的声明给的，不是从数据里判出来的。
 */
export function classify(c) {
  const s = c.summary;
  if (c.sport && !isRunningSport(c.sport)) return { kind: 'other', why: `运动类型 ${c.sport}`, declared: true };
  if (c.sport === TRAIL_RUNNING) return { kind: 'trail', why: '文件里标的是越野跑', declared: true };
  if (c.sport === INDOOR_RUNNING) return { kind: 'indoor', why: '文件里标的是跑步机 / 室内 / 虚拟跑', declared: true };
  if (s.distance < 1000 || s.runS < 300) return { kind: 'other', why: '太短' };
  if (s.gpsFrac < 0.5) return { kind: 'indoor', why: `GPS 点只占 ${Math.round(s.gpsFrac * 100)}%` };
  if (s.upPerKm > 20) return { kind: 'trail', why: `每公里爬升 ${Math.round(s.upPerKm)} m` };
  if (Number.isFinite(s.cadRun) && s.cadRun * s.cadScale < 140) return { kind: 'other', why: `跑动步频 ${Math.round(s.cadRun * s.cadScale)} 步/分` };
  // 间歇课站着休息，跑动占比只有一半左右，不能因此排除；低于 30% 的才是走路为主
  if (s.runS < 0.3 * s.recS) return { kind: 'other', why: `跑动时间只占 ${Math.round((s.runS / s.recS) * 100)}%` };
  return { kind: 'road', why: '' };
}
