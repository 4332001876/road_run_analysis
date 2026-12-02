// 心率动力学模型：把“某个心率能跑多快”从延迟、漂移和当天状态里剥出来。
//
// 稳态心率   HRss(t) = a + u_r + f(veq(t)) + d·T(t)
//            f(v)    = b·(v − V0) + Σ_j c_j·max(0, v − κ_j)   分段线性，允许高速段变陡或变缓
//            u_r     每次跑步一个偏移，吸收当天的气温、疲劳、佩戴等（带岭惩罚收向 0）
//            veq     等效平地速度（m/s）
//            T(t)    这次跑步已经跑了多少小时，d 就是心率漂移（bpm/h）
// 实测心率   HR(t) 以时间常数 τ 一阶追赶 HRss：HR[k] = HR[k-1] + α·(HRss[k] − HR[k-1])，α = 1 − e^(−1/τ)
//
// 一阶滤波是线性的，所以给定 τ 时整个模型对 (a, b, c_j, d, u_r) 是线性的，可以直接解正规方程；
// τ 在一个网格上搜，取损失最小的。只用连续跑动的片段，片段起点的心率取实测值，
// 起步、间歇恢复后的心率上升过程正好用来确定 τ。

import { solveSPD } from './linalg.js';
import { RUN_SPEED } from './features.js';

export const TAU_GRID = [15, 20, 25, 30, 40, 50, 60, 75, 90, 120];
/** 分段线性的折点（m/s）：约 5:33、4:46、4:10、3:42 每公里 */
export const KNOTS = [3.0, 3.5, 4.0, 4.5];
const V0 = 3.0;

const MIN_SEGMENT_S = 120;
const SPEED_MAX = 7.5; // m/s，超过当作 GPS 跳点
const HUBER_K = 6; // bpm

/**
 * 把一次路跑切成连续跑动的片段，返回模型要用的紧凑数据：
 *   { id, startMs, segs: [{ v: Float32Array, hr: Float32Array, T: Float32Array }] }
 * 片段在停表、心率缺失、速度低于 RUN_SPEED 超过 3 秒的地方断开。
 */
export function runSegments(c, id) {
  const segs = [];
  let movingS = 0;
  let start = -1;
  let slow = 0;
  const T = new Float32Array(c.n);
  const flush = (end) => {
    if (start >= 0 && end - start >= MIN_SEGMENT_S) {
      const len = end - start;
      const v = new Float32Array(len);
      const hr = new Float32Array(len);
      const tt = new Float32Array(len);
      for (let k = 0; k < len; k++) {
        const i = start + k;
        v[k] = Number.isFinite(c.veq[i]) ? Math.min(SPEED_MAX, Math.max(RUN_SPEED * 0.7, c.veq[i])) : RUN_SPEED;
        hr[k] = c.hr[i];
        tt[k] = T[i];
      }
      segs.push({ start, v, hr, T: tt });
    }
    start = -1;
    slow = 0;
  };
  for (let i = 0; i < c.n; i++) {
    const running = c.rec[i] && c.veq[i] >= RUN_SPEED && c.veq[i] < SPEED_MAX;
    if (running) movingS++;
    T[i] = movingS / 3600;
    const usable = c.rec[i] && Number.isFinite(c.hr[i]) && Number.isFinite(c.veq[i]);
    if (!usable) {
      flush(i);
      continue;
    }
    if (!running) {
      slow++;
      if (slow > 3) {
        flush(i - slow + 1);
        continue;
      }
    } else slow = 0;
    if (start < 0 && running) start = i;
  }
  flush(c.n - slow);
  return { id, startMs: c.startMs, segs };
}

/** 速度基函数：[v − V0, max(0, v − κ_1), …] */
function basis(v, knots, out) {
  out[0] = v - V0;
  for (let j = 0; j < knots.length; j++) out[j + 1] = v > knots[j] ? v - knots[j] : 0;
  return out;
}

/**
 * 对一次跑步在给定 τ 下逐样本给出回归列（全部经过同一个一阶滤波）：
 *   y = HR − HR0·q^k           去掉初值衰减后的目标，q = 1 − α
 *   x = [E, F(φ_0), …, F(φ_m), F(T)]，E = 1 − q^k
 * 回调 each(y, x, segIndex, k, hr)。x 是复用的数组，回调里不要留着它。
 */
function forEachRow(run, tau, knots, each) {
  const alpha = 1 - Math.exp(-1 / tau);
  const q = 1 - alpha;
  const m = knots.length + 1;
  const phi = new Float64Array(m);
  const f = new Float64Array(m);
  const x = new Float64Array(m + 2);
  for (let s = 0; s < run.segs.length; s++) {
    const { v, hr, T } = run.segs[s];
    let hr0 = 0;
    let cnt = 0;
    for (let k = 0; k < Math.min(5, hr.length); k++) (hr0 += hr[k]), cnt++;
    hr0 /= cnt;
    let qk = 1;
    f.fill(0);
    let ft = 0;
    for (let k = 0; k < v.length; k++) {
      qk *= q;
      basis(v[k], knots, phi);
      for (let j = 0; j < m; j++) f[j] += alpha * (phi[j] - f[j]);
      ft += alpha * (T[k] - ft);
      x[0] = 1 - qk;
      for (let j = 0; j < m; j++) x[1 + j] = f[j];
      x[m + 1] = ft;
      each(hr[k] - hr0 * qk, x, s, k, hr[k]);
    }
  }
}

/**
 * 拟合一个时期。runs 为 runSegments 的结果，weights 为对应的权重（按日期远近给）。
 * 选项：
 *   lambda     u_r 的岭惩罚，单位相当于“多少个样本”。默认 600（约 10 分钟数据）
 *   knotRidge  折点系数 c_j 的岭惩罚（样本数），防止数据少的高速段乱弯。默认 2000
 *   knots      折点；传 [] 就是纯线性
 *   taus       τ 搜索网格
 *   robust     Huber 重加权的轮数
 *   prior      { beta: [a, b, c_1..c_m, d], strength: [...] } 把这几个全局参数收向 beta，
 *              strength 的单位也是样本数（乘以平均权重）
 * 返回 { tau, a, b, c: [], knots, d, u: Map(id→u_r), rmse, samples, runs, vRange } 或 null。
 */
export function fitHrModel(runs, weights, opts = {}) {
  const lambda = opts.lambda ?? 600;
  const knotRidge = opts.knotRidge ?? 2000;
  const knots = opts.knots ?? KNOTS;
  const taus = opts.taus ?? TAU_GRID;
  const robustRounds = opts.robust ?? 2;
  const prior = opts.prior ?? null;
  const R = runs.length;
  if (!R) return null;
  const G = knots.length + 3; // [a, b, c_1..c_m, d]
  const P = G + R;
  let sumW = 0;
  for (let r = 0; r < R; r++) if (weights[r] > 0) sumW += weights[r];
  if (!(sumW > 0)) return null;
  const meanW = sumW / R;

  const predict = (beta, ur, x) => {
    let p = beta[ur] * x[0];
    for (let j = 0; j < G; j++) p += beta[j] * x[j];
    return p;
  };
  const huber = (res) => {
    const ar = Math.abs(res);
    return ar <= HUBER_K ? 1 : HUBER_K / ar;
  };

  let best = null;
  for (const tau of taus) {
    let beta = null;
    let samples = 0;
    for (let round = 0; round <= robustRounds; round++) {
      const A = new Float64Array(P * P);
      const rhs = new Float64Array(P);
      samples = 0;
      const prev = beta;
      for (let r = 0; r < R; r++) {
        const wr = weights[r];
        if (!(wr > 0)) continue;
        const ur = G + r;
        forEachRow(runs[r], tau, knots, (y, x) => {
          if (!Number.isFinite(y)) return;
          let w = wr;
          if (prev) w *= huber(y - predict(prev, ur, x));
          samples++;
          for (let i = 0; i < G; i++) {
            const wx = w * x[i];
            for (let j = i; j < G; j++) A[i * P + j] += wx * x[j];
            A[i * P + ur] += wx * x[0];
            rhs[i] += wx * y;
          }
          A[ur * P + ur] += w * x[0] * x[0];
          rhs[ur] += w * x[0] * y;
        });
        A[ur * P + ur] += lambda * wr;
      }
      for (let j = 0; j < knots.length; j++) A[(2 + j) * P + (2 + j)] += knotRidge * meanW;
      if (prior) {
        // 向全部数据的拟合结果收缩：数据少的时期不至于拟合出离谱的曲线
        for (let j = 0; j < G; j++) {
          const s = prior.strength[j] * meanW;
          A[j * P + j] += s;
          rhs[j] += s * prior.beta[j];
        }
      }
      for (let i = 0; i < P; i++) for (let j = 0; j < i; j++) A[i * P + j] = A[j * P + i];
      for (let i = 0; i < P; i++) if (A[i * P + i] === 0) A[i * P + i] = 1; // 权重为 0 的跑步
      beta = solveSPD(A, rhs, P);
      if (!beta) break;
    }
    if (!beta || !samples) continue;
    // 用 Huber 损失比较不同 τ，免得几段光电心率失锁的数据左右 τ 的选择
    let loss = 0;
    let sse = 0;
    let sw = 0;
    for (let r = 0; r < R; r++) {
      const wr = weights[r];
      if (!(wr > 0)) continue;
      const ur = G + r;
      forEachRow(runs[r], tau, knots, (y, x) => {
        if (!Number.isFinite(y)) return;
        const res = y - predict(beta, ur, x);
        const ar = Math.abs(res);
        loss += wr * (ar <= HUBER_K ? 0.5 * res * res : HUBER_K * (ar - 0.5 * HUBER_K));
        sse += wr * res * res;
        sw += wr;
      });
    }
    if (!best || loss < best.loss) best = { tau, beta, rmse: Math.sqrt(sse / sw), loss, samples };
  }
  if (!best) return null;
  const { beta } = best;
  const u = new Map();
  for (let r = 0; r < R; r++) if (weights[r] > 0) u.set(runs[r].id, beta[G + r]);
  return {
    tau: best.tau,
    a: beta[0],
    b: beta[1],
    c: Array.from(beta.slice(2, 2 + knots.length)),
    knots: [...knots],
    d: beta[G - 1],
    u,
    rmse: best.rmse,
    samples: best.samples,
    runs: u.size,
    speedHist: speedHistogram(runs, weights),
  };
}

/** 模型的全局参数向量 [a, b, c_1..c_m, d]，给 prior 用。 */
export function modelBeta(m) {
  return [m.a, m.b, ...m.c, m.d];
}

/** 各速度档（0.25 m/s 一档）的加权秒数，用来判断模型在哪个速度范围有数据撑着。 */
function speedHistogram(runs, weights) {
  const h = new Map();
  runs.forEach((run, r) => {
    const w = weights[r];
    if (!(w > 0)) return;
    for (const s of run.segs) for (const v of s.v) {
      const k = Math.floor(v * 4) / 4;
      h.set(k, (h.get(k) || 0) + w);
    }
  });
  return h;
}

/** 有至少 minS 秒（加权）数据支撑的速度范围 [lo, hi]。 */
export function supportedRange(m, minS = 300) {
  const ks = [...m.speedHist.entries()].filter(([, s]) => s >= minS).map(([k]) => k);
  if (!ks.length) return [NaN, NaN];
  return [Math.min(...ks), Math.max(...ks) + 0.25];
}

/** 模型在速度 v 下的稳态心率（不含当天偏移），T 为已跑小时数。 */
export function hrAtSpeed(m, v, T = 0) {
  let h = m.a + m.b * (v - V0) + m.d * T;
  for (let j = 0; j < m.knots.length; j++) if (v > m.knots[j]) h += m.c[j] * (v - m.knots[j]);
  return h;
}

/**
 * 模型在心率 hr 下的稳态速度（m/s）。f 在 [lo, hi] 上不单调时取满足条件的最小速度；
 * 范围内达不到这个心率返回 NaN。
 */
export function speedAtHr(m, hr, T = 0, lo = 1.5, hi = 7) {
  let prevV = lo;
  let prevH = hrAtSpeed(m, lo, T);
  if (prevH >= hr) return NaN;
  for (let v = lo + 0.01; v <= hi + 1e-9; v += 0.01) {
    const h = hrAtSpeed(m, v, T);
    if (h >= hr) return prevV + ((hr - prevH) / (h - prevH)) * (v - prevV);
    prevV = v;
    prevH = h;
  }
  return NaN;
}

/**
 * 用拟合好的模型重放一次跑步，返回 { u, hr: 每个片段的预测心率, fv: 每个片段滤波后的速度 }。
 * u 不在模型里（这次跑步没参与拟合）时，用这次跑步自己的数据估一个偏移。
 */
export function simulateRun(m, run) {
  const G = m.knots.length + 3;
  const beta = [m.a, m.b, ...m.c, m.d];
  let ur = m.u.get(run.id);
  if (ur === undefined) {
    let num = 0;
    let den = 0;
    forEachRow(run, m.tau, m.knots, (y, x) => {
      if (!Number.isFinite(y)) return;
      let p = 0;
      for (let j = 0; j < G; j++) p += beta[j] * x[j];
      num += x[0] * (y - p);
      den += x[0] * x[0];
    });
    ur = den > 0 ? num / den : 0;
  }
  const hr = run.segs.map((s) => new Float32Array(s.v.length));
  const fv = run.segs.map((s) => new Float32Array(s.v.length));
  const hr0s = run.segs.map((s) => {
    let h = 0;
    let n = 0;
    for (let k = 0; k < Math.min(5, s.hr.length); k++) (h += s.hr[k]), n++;
    return h / n;
  });
  forEachRow(run, m.tau, m.knots, (y, x, s, k) => {
    let p = ur * x[0];
    for (let j = 0; j < G; j++) p += beta[j] * x[j];
    hr[s][k] = hr0s[s] * (1 - x[0]) + p;
    fv[s][k] = x[1] + V0 * x[0];
  });
  return { u: ur, hr, fv };
}
