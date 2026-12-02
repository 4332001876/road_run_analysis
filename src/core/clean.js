// 清洗：把 parseTcx 给的原始轨迹点修成一条每秒一个值的干净序列。
//
// 高驰批量导出的 TCX 里，每个字段都有约 0.5% 的点是坏的：掉数字（157→15）、空标签、
// 别的字段的值串进来（纬度里出现经度）、时间戳跳到另一次活动的时刻。坏点基本是孤立的，
// 前后一两个点都正常，所以这里全部靠“和邻居对不对得上”来判断，不靠取值范围。

/** 最长不减子序列，返回入选的下标（升序）。NaN 不参与。 */
export function longestNonDecreasing(x) {
  const n = x.length;
  const tails = []; // tails[k] = 长度为 k+1 的子序列末尾元素的下标
  const prev = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    const v = x[i];
    if (!Number.isFinite(v)) continue;
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (x[tails[mid]] <= v) lo = mid + 1;
      else hi = mid;
    }
    prev[i] = lo > 0 ? tails[lo - 1] : -1;
    tails[lo] = i;
  }
  const out = [];
  for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = prev[i]) out.push(i);
  return out.reverse();
}

/**
 * 修时间轴。真实的时间戳是不减的，坏点要么倒退要么跳到很远的将来然后又回来，
 * 所以最长不减子序列里的点就是可信的；其余的按下标在前后可信点之间插值。
 * 返回 { sec: Float64Array（相对第一个可信点的秒数）, startMs, bad: 坏点数 }。
 */
export function repairTimes(ms) {
  const n = ms.length;
  let keep = longestNonDecreasing(ms);
  // 序列末尾的坏点如果是往将来跳的，会混进不减子序列。真实记录里不会有超过 6 小时的停顿，
  // 遇到就从那里切开，只留点数多的一边。
  const MAX_GAP_MS = 6 * 3600e3;
  for (;;) {
    let cut = -1;
    for (let k = 1; k < keep.length; k++) {
      if (ms[keep[k]] - ms[keep[k - 1]] > MAX_GAP_MS) {
        cut = k;
        break;
      }
    }
    if (cut < 0) break;
    keep = cut >= keep.length - cut ? keep.slice(0, cut) : keep.slice(cut);
  }
  // 开头（或末尾、停顿中间）的坏点，时间戳碰巧不违反“不减”，也会混进来，凭空多出几十分钟。
  // 真实的记录是一段一段连续的点；和前后都隔着半分钟以上、自己又不到 5 个点的小段，当成坏点。
  const MIN_RUN = 5;
  const runs = [];
  for (let k = 0; k < keep.length; k++) {
    const far = k > 0 && ms[keep[k]] - ms[keep[k - 1]] > 30e3 + (keep[k] - keep[k - 1]) * 2000;
    if (k === 0 || far) runs.push([]);
    runs[runs.length - 1].push(keep[k]);
  }
  if (runs.some((r) => r.length >= MIN_RUN)) keep = runs.filter((r) => r.length >= MIN_RUN).flat();
  const sec = new Float64Array(n).fill(NaN);
  if (!keep.length) return { sec, startMs: NaN, bad: n };
  const startMs = ms[keep[0]];
  for (const i of keep) sec[i] = (ms[i] - startMs) / 1000;
  // 不可信的点：按下标在两侧可信点之间线性插值；两头的按每点 1 秒外推
  let k = 0;
  for (let i = 0; i < n; i++) {
    if (Number.isFinite(sec[i])) continue;
    while (k < keep.length && keep[k] < i) k++;
    const a = k > 0 ? keep[k - 1] : -1;
    const b = k < keep.length ? keep[k] : -1;
    if (a >= 0 && b >= 0) {
      const span = sec[b] - sec[a];
      // 可信点之间隔着一段停顿时，坏点紧跟前一个点，不往停顿里摊
      const step = Math.min(1, span / (b - a));
      sec[i] = Math.min(sec[b], sec[a] + (i - a) * step);
    } else if (a >= 0) sec[i] = sec[a] + (i - a);
    else sec[i] = sec[b] - (b - i);
  }
  const first = sec[0];
  if (first !== 0) for (let i = 0; i < n; i++) sec[i] -= first;
  return { sec, startMs: startMs + first * 1000, bad: n - keep.length };
}

/**
 * 去毛刺：某个点和它前后各 half 个点的中位数差得比 tol 还多，就当它是坏的，置成 NaN。
 * 单调变化的序列里中间那个点自己就是中位数，所以正常的升降不会被误伤，只打局部的尖刺。
 * 超出 [min, max] 的直接算坏点。返回坏点数，原地修改 x。
 */
export function despike(x, { half = 3, tol, min = -Infinity, max = Infinity }) {
  const n = x.length;
  const src = Float64Array.from(x);
  const win = [];
  let bad = 0;
  for (let i = 0; i < n; i++) {
    const v = src[i];
    if (!Number.isFinite(v)) continue;
    if (v < min || v > max) {
      x[i] = NaN;
      bad++;
      continue;
    }
    win.length = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(n - 1, i + half); j++) {
      const w = src[j];
      if (Number.isFinite(w) && w >= min && w <= max) win.push(w);
    }
    if (win.length < 3) continue;
    win.sort((p, q) => p - q);
    const med = win.length % 2 ? win[(win.length - 1) / 2] : (win[win.length / 2 - 1] + win[win.length / 2]) / 2;
    if (Math.abs(v - med) > tol) {
      x[i] = NaN;
      bad++;
    }
  }
  return bad;
}

/**
 * 把不等间隔的 (sec, value) 落到每秒一格上。相邻两个有效点相隔不超过 maxGap 秒时线性插值，
 * 超过就留 NaN（hold=true 时用前值填，给累计距离用：手表暂停期间距离不变）。
 */
export function toGrid(sec, x, n, { maxGap = 10, hold = false } = {}) {
  const out = new Float32Array(n).fill(NaN);
  let pi = -1;
  for (let i = 0; i < sec.length; i++) {
    const v = x[i];
    if (!Number.isFinite(v)) continue;
    const s = sec[i];
    if (pi >= 0) {
      const s0 = sec[pi];
      const v0 = x[pi];
      const gap = s - s0;
      if (gap > 0) {
        const from = Math.max(0, Math.ceil(s0));
        const to = Math.min(n - 1, Math.floor(s));
        if (gap <= maxGap) for (let g = from; g <= to; g++) out[g] = v0 + ((v - v0) * (g - s0)) / gap;
        else if (hold) for (let g = from; g < to; g++) out[g] = v0;
      }
    }
    const g = Math.round(s);
    if (g >= 0 && g < n) out[g] = v;
    pi = i;
  }
  return out;
}

/**
 * 修累计距离。真实值不减，所以和时间一样用最长不减子序列挑可信点；坏点在这个文件里常常
 * 一连好几个（前跳到 4574、又跳回 1044），中位数窗口挡不住，必须用全局的办法。
 * 然后再查相邻可信点之间的“速度”：超过 maxSpeed 的那一步不可能是跑出来的，丢掉后面那个点重查。
 * 坏点原地改成 NaN，返回坏点数。
 */
export function repairDistance(dist, sec, { maxSpeed = 12, slack = 15 } = {}) {
  const n = dist.length;
  for (let i = 0; i < n; i++) if (!(dist[i] >= 0 && dist[i] < 1e6)) dist[i] = NaN;
  const keep = longestNonDecreasing(dist);
  const ok = new Uint8Array(n);
  for (const i of keep) ok[i] = 1;
  // 前跳的坏点后面若跟着更大的坏点，也可能混进子序列；按速度上限往前扫一遍剔掉
  let last = -1;
  for (let i = 0; i < n; i++) {
    if (!ok[i]) continue;
    if (last >= 0 && dist[i] - dist[last] > maxSpeed * Math.max(1, sec[i] - sec[last]) + slack) {
      // 是 last 往前跳了还是 i 往前跳了？看 i 和后面几个可信点是否连得上
      let j = i + 1;
      while (j < n && !ok[j]) j++;
      const iConsistent = j < n && dist[j] - dist[i] <= maxSpeed * Math.max(1, sec[j] - sec[i]) + slack && dist[j] >= dist[i];
      if (!iConsistent || i === n - 1) {
        ok[i] = 0;
        continue;
      }
    }
    last = i;
  }
  let bad = 0;
  for (let i = 0; i < n; i++) {
    if (!ok[i] && Number.isFinite(dist[i])) bad++;
    if (!ok[i]) dist[i] = NaN;
  }
  return bad;
}

const MAX_SECONDS = 36 * 3600;

/**
 * 清洗一个活动。返回：
 *   ok         false 表示没法用（点太少、时间轴修不出来）
 *   startMs    第一个轨迹点的时刻
 *   n          总秒数（含中途停表的时间）
 *   hr/alt/cad Float32Array[n]，没有读数的秒是 NaN
 *   dist       Float32Array[n]，累计米数，不减，全程有值
 *   rec        Uint8Array[n]，这一秒手表是否在记录（停表期间为 0）
 *   laps       [{ startS, endS }]
 *   gpsFrac    有经纬度的点占比
 *   repairs    各字段修掉的坏点数
 */
export function cleanActivity(raw) {
  const fail = (why) => ({ ok: false, why, sport: raw.sport, startMs: raw.startMs, n: 0 });
  if (raw.n < 30) return fail('轨迹点太少');
  const time = repairTimes(raw.ms);
  if (!Number.isFinite(time.startMs)) return fail('时间轴无法恢复');
  const sec = time.sec;
  const n = Math.round(sec[raw.n - 1]) + 1;
  if (n < 30 || n > MAX_SECONDS) return fail('时长不合理');

  const repairs = { time: time.bad };
  const hrRaw = Float64Array.from(raw.hr);
  repairs.hr = despike(hrRaw, { tol: 12, min: 35, max: 225 });
  const altRaw = Float64Array.from(raw.alt);
  repairs.alt = despike(altRaw, { tol: 8, min: -200, max: 6000 });
  const cadRaw = Float64Array.from(raw.cad);
  // 上限放到 260：多数设备记单脚步数（88），也有直接记双脚的（176），换算在 form.js 里做
  repairs.cad = despike(cadRaw, { tol: 20, min: 0, max: 260 });

  const distRaw = Float64Array.from(raw.dist);
  repairs.dist = repairDistance(distRaw, sec);

  const dist = toGrid(sec, distRaw, n, { maxGap: 10, hold: true });
  // 两头和个别空洞补齐，让 dist 全程可用
  let last = 0;
  for (let i = 0; i < n; i++) {
    if (Number.isFinite(dist[i])) last = Math.max(last, dist[i]);
    dist[i] = last;
  }

  // 手表是否在记录：某一秒前后 3 秒内有原始点就算
  const rec = new Uint8Array(n);
  for (let i = 0; i < raw.n; i++) {
    const g = Math.round(sec[i]);
    for (let k = Math.max(0, g - 2); k <= Math.min(n - 1, g + 2); k++) rec[k] = 1;
  }

  let gps = 0;
  for (let i = 0; i < raw.n; i++) if (Number.isFinite(raw.lat[i]) && Number.isFinite(raw.lon[i])) gps++;

  const laps = [];
  for (const lap of raw.laps) {
    if (!lap.count) continue;
    const startS = Math.round(sec[lap.firstIndex]);
    const endS = Math.round(sec[lap.firstIndex + lap.count - 1]);
    if (endS > startS) laps.push({ startS, endS });
  }

  return {
    ok: true,
    sport: raw.sport,
    startMs: time.startMs,
    n,
    points: raw.n,
    hr: toGrid(sec, hrRaw, n, { maxGap: 10 }),
    alt: toGrid(sec, altRaw, n, { maxGap: 30 }),
    cad: toGrid(sec, cadRaw, n, { maxGap: 5 }),
    dist,
    rec,
    laps,
    gpsFrac: gps / raw.n,
    repairs,
  };
}
