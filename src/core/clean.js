// 清洗：把 parseTcx / parseGpx 给的原始轨迹点修成一条每秒一个值的干净序列。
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

/** 两个经纬度之间的球面距离（米）。 */
export function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const rad = Math.PI / 180;
  const p1 = lat1 * rad;
  const p2 = lat2 * rad;
  const dp = p2 - p1;
  const dl = (lon2 - lon1) * rad;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(Math.min(1, a)));
}

/**
 * 文件里没有手表自己累计的距离时（GPX 大多如此），按经纬度一段段加起来。
 * 返回 { dist: Float64Array（每个原始点的累计米数，定不下来的点是 NaN）, fixes: 用上的定位点数, bad: 剔掉的坏坐标数 }，
 * 和手表距离一样交给 toGrid 落到每秒网格上。几件要小心的事：
 *   - 坏坐标：孤立的（0,0、别的字段串进来）先按“和前后点的中位数差太远”剔掉；连着好几个的，
 *     表现为一步跨出去的速度不可能（> maxSpeed）。这一步的位移不计，从新位置接着算；
 *     一分钟内又跳回原来的位置附近，说明中间那一撮都是坏的，整段作废，按直线接上。
 *   - 停表：相邻两个原始点隔了 maxGap 秒以上，后面的流程把这段当停表（rec = 0，距离保持不变），
 *     所以停表期间挪动的位移也不计——否则会在恢复的那一秒凭空跳出一段，算出一个假的冲刺。
 *   - 原地不动时定位会飘：离上一个“落脚点”不到 minStep 米不算移动。跑起来以后每个点都是落脚点，
 *     不影响配速；站着等红灯时慢慢飘出去的那几米就不会一点点攒起来。
 *   - 有记录但没定位的点（TCX 进隧道时会有）：手表一直在记，按时间在前后两个定位点之间插值。
 * 几个默认值是拿高驰的 137 个真实文件试出来的（它们手表距离和坐标都有）：GPS 完整的 88 次活动里，
 * 这样算出的距离和手表距离之比中位数 0.999，平均偏离 0.8%，最大偏离 7%（scripts/check_formats.mjs gps）。
 */
export function gpsDistance(lat, lon, sec, { maxSpeed = 12, slack = 15, maxGap = 10, minStep = 3, spikeM = 25 } = {}) {
  const n = lat.length;
  const la = new Float64Array(n);
  const lo = new Float64Array(n);
  let have = 0;
  for (let i = 0; i < n; i++) {
    const ok = Math.abs(lat[i]) <= 90 && Math.abs(lon[i]) <= 180 && !(lat[i] === 0 && lon[i] === 0);
    la[i] = ok ? lat[i] : NaN;
    lo[i] = ok ? lon[i] : NaN;
    if (ok) have++;
  }
  // 孤立的坏点：和前后几个点的中位数差出 tolM 米以上。每秒一个点时是 25 米——跑步一秒挪不了这么远，
  // 定位自己的抖动也没这么大；几秒一个点的文件按间隔放宽，免得把拐弯处的正常点打掉
  const laS = Float64Array.from(la);
  const loS = Float64Array.from(lo);
  let mid = NaN;
  for (let i = 0; i < n && !Number.isFinite(mid); i++) mid = la[i];
  const tolM = Math.max(spikeM, 2 * maxSpeed * typicalStep(sec));
  const tolDeg = tolM / 111195;
  despike(laS, { tol: tolDeg });
  despike(loS, { tol: tolDeg / Math.max(0.2, Math.cos(((Number.isFinite(mid) ? mid : 0) * Math.PI) / 180)) });
  let fixes = 0;
  for (let i = 0; i < n; i++) {
    if (Number.isNaN(laS[i]) || Number.isNaN(loS[i])) la[i] = lo[i] = NaN;
    else fixes++;
  }
  let bad = have - fixes;

  const dist = new Float64Array(n).fill(NaN);
  const hop = (a, b) => haversine(la[a], lo[a], la[b], lo[b]);
  const tooFar = (a, b, d) => d > maxSpeed * Math.max(1, sec[b] - sec[a]) + slack;
  let cum = 0;
  let anchor = -1; // 上一个落脚点
  let tail = -1; // 落脚点之后最近的一个定位点，还没走出 minStep
  let paused = false; // 上一个落脚点之后停过表
  let before = -1; // 跳点之前的落脚点：过一会儿要是又跳回它附近，中间那一撮就是坏坐标
  let beforeCum = 0;
  let hops = 0; // 跳出去以后已经记了几个坏点（跳回来时整撮重新数，免得数两遍）
  // 从落脚点 a 走到 b，共 d 米；中间的点（没定位的、没走出 minStep 的）按时间摊开
  const link = (a, b, d) => {
    const span = sec[b] - sec[a];
    if (span > 0) for (let j = a + 1; j < b; j++) dist[j] = cum + (d * (sec[j] - sec[a])) / span;
    cum += d;
    dist[b] = cum;
    anchor = b;
    tail = -1;
  };
  for (let i = 0; i < n; i++) {
    if (i > 0 && sec[i] - sec[i - 1] > maxGap) {
      // 停表了：停之前还没走出 minStep 的那一小段先补上
      if (tail > anchor) link(anchor, tail, hop(anchor, tail));
      paused = true;
      before = -1;
    }
    if (Number.isNaN(la[i])) continue;
    if (anchor < 0 || paused) {
      // 第一个定位点，或者停表后的第一个定位点：从这里重新落脚，不计位移
      dist[i] = cum;
      anchor = i;
      tail = -1;
      paused = false;
      continue;
    }
    if (before >= 0 && sec[i] - sec[before] > 60) before = -1;
    const d = hop(anchor, i);
    if (tooFar(anchor, i, d)) {
      if (before >= 0 && !tooFar(before, i, hop(before, i))) {
        // 跳回来了：中间那一撮作废，从跳出去之前的位置接到这里
        for (let j = before + 1; j < i; j++) {
          if (!Number.isNaN(la[j])) bad++;
          dist[j] = NaN;
        }
        bad -= hops;
        cum = beforeCum;
        link(before, i, hop(before, i));
        before = -1;
        continue;
      }
      // 跳出去的这一步不计位移，从新位置接着算
      if (before < 0) {
        before = anchor;
        beforeCum = cum;
        hops = 0;
      }
      bad++;
      hops++;
      dist[i] = cum;
      anchor = i;
      tail = -1;
      continue;
    }
    if (d < minStep) tail = i;
    else link(anchor, i, d);
  }
  if (tail > anchor && !paused) link(anchor, tail, hop(anchor, tail));
  return { dist, fixes, bad };
}

/** 相邻原始点之间的典型间隔（秒）：正的时间差的中位数，算不出来返回 1。 */
function typicalStep(sec) {
  const d = [];
  for (let i = 1; i < sec.length; i++) {
    const s = sec[i] - sec[i - 1];
    if (s > 0) d.push(s);
  }
  if (!d.length) return 1;
  d.sort((p, q) => p - q);
  return d[d.length >> 1];
}

// 手表距离至少要盖住这么大比例的点才用它；不够（或者全是 0）就改用坐标
const MIN_DEVICE_DIST_FRAC = 0.5;
// 相邻两点隔得比这更久就是停表。和 toGrid 给距离、心率用的 maxGap 是同一个数
const PAUSE_GAP = 10;

/**
 * 清洗一个活动（parseTcx / parseGpx 给的原始活动）。返回：
 *   ok         false 表示没法用（点太少、时间轴修不出来，或者解析时就标了 problem）
 *   startMs    第一个轨迹点的时刻
 *   n          总秒数（含中途停表的时间）
 *   hr/alt/cad Float32Array[n]，没有读数的秒是 NaN
 *   dist       Float32Array[n]，累计米数，不减，全程有值
 *   distSource dist 是哪来的：'device' 手表自己累计的；'gps' 文件里没有（或基本没有）手表距离，按经纬度算的；
 *              'none' 两样都没有，dist 全是 0
 *   rec        Uint8Array[n]，这一秒手表是否在记录（停表期间为 0）
 *   laps       [{ startS, endS }]
 *   gpsFrac    有经纬度的点占比
 *   repairs    各字段修掉的坏点数（按坐标算距离时多一项 gps：剔掉的坏坐标）
 */
export function cleanActivity(raw) {
  const fail = (why) => ({ ok: false, why, sport: raw.sport, startMs: raw.startMs, n: 0 });
  if (raw.problem) return fail(raw.problem);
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

  let distRaw = Float64Array.from(raw.dist);
  repairs.dist = repairDistance(distRaw, sec);
  // 手表距离够不够用？GPX 多半根本没有这个字段；只有零星几个值时落到网格上是一级一级的台阶，也不能用
  let distSource = 'device';
  let haveDist = 0;
  let maxDist = 0;
  for (let i = 0; i < raw.n; i++) {
    if (!Number.isFinite(distRaw[i])) continue;
    haveDist++;
    if (distRaw[i] > maxDist) maxDist = distRaw[i];
  }
  if (haveDist < MIN_DEVICE_DIST_FRAC * raw.n || !(maxDist > 0)) {
    const g = gpsDistance(raw.lat, raw.lon, sec, { maxGap: PAUSE_GAP });
    if (g.fixes >= 2) {
      distRaw = g.dist;
      distSource = 'gps';
      repairs.gps = g.bad;
    } else if (!haveDist) distSource = 'none';
  }

  const dist = toGrid(sec, distRaw, n, { maxGap: PAUSE_GAP, hold: true });
  // 两头和个别空洞补齐，让 dist 全程可用
  let last = 0;
  for (let i = 0; i < n; i++) {
    if (Number.isFinite(dist[i])) last = Math.max(last, dist[i]);
    dist[i] = last;
  }

  // 手表是否在记录：某一秒前后 2 秒内有原始点就算
  const rec = new Uint8Array(n);
  for (let i = 0; i < raw.n; i++) {
    const g = Math.round(sec[i]);
    for (let k = Math.max(0, g - 2); k <= Math.min(n - 1, g + 2); k++) rec[k] = 1;
  }
  // 不是每秒一个点的设备（佳明的“智能记录”、手机 App，几秒一个点）：两点之间隔着六七秒是正常节奏，不是停表，
  // 只要不超过 PAUSE_GAP 就算一直在记。每秒一个点的文件不走这里，照上面的规则：隔了六秒以上没有点就是没在记。
  const sparse = typicalStep(sec) > 1.5;
  if (sparse) {
    for (let i = 1; i < raw.n; i++) {
      const gap = sec[i] - sec[i - 1];
      if (!(gap > 0 && gap <= PAUSE_GAP)) continue;
      const to = Math.min(n - 1, Math.round(sec[i]));
      for (let k = Math.max(0, Math.round(sec[i - 1])); k <= to; k++) rec[k] = 1;
    }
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
    // 步频变得快，每秒一个点时只在 5 秒以内的空当里插值；几秒一个点的文件放宽到和心率一样
    cad: toGrid(sec, cadRaw, n, { maxGap: sparse ? PAUSE_GAP : 5 }),
    dist,
    distSource,
    rec,
    laps,
    gpsFrac: gps / raw.n,
    repairs,
  };
}
