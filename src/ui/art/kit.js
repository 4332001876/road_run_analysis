// 版画元素的公共工具：可复现的随机数、颜色混合、折线/平滑曲线、多边形内排线。
// 这里的东西都是纯函数，输出数字或 SVG 路径字符串，不带 id，也不引用任何外部资源。

export const PAPER = '#fbf8f1';
export const INK = '#4a463c';
export const STEM = '#5b6a4a';
export const LEAF_A = '#8fb07f';
export const LEAF_B = '#6f9a72';
export const LEAF_C = '#a9b872';
export const LEAF_DEEP = '#3f5f4b';
export const RED = '#b0522c';
export const BLUE = '#3a6ea5';
export const GOLD = '#c08a1e';
export const VIOLET = '#6b4f8f';
export const GLASS_A = '#d5e3e5';
export const GLASS_B = '#aec7ce';

/** 一位小数，够用了，也让生成的字符串短一半。 */
export const f = (x) => Math.round(x * 10) / 10;
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const rad = (deg) => (deg * Math.PI) / 180;

/** 可复现的伪随机数（mulberry32）。 */
export function rng(seed) {
  let a = (seed | 0) >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hex2 = (n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
const rgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

/** 把 color 以 alpha 的浓度盖在 base 上，得到一个不透明的颜色。 */
export function mix(color, base, alpha) {
  const c = rgb(color);
  const b = rgb(base);
  return '#' + [0, 1, 2].map((k) => hex2(c[k] * alpha + b[k] * (1 - alpha))).join('');
}

/** 纸上的一层淡彩：不透明，所以前面的东西能挡住后面的，不会透出重影。 */
export const tint = (color, alpha) => mix(color, PAPER, alpha);

/** 折线路径。 */
export function poly(points, close = false) {
  if (!points.length) return '';
  return 'M' + points.map((p) => `${f(p[0])} ${f(p[1])}`).join('L') + (close ? 'Z' : '');
}

/** 平滑曲线：相邻点的中点当锚点，原始点当控制点。首尾两点是尖的。 */
export function smooth(points, close = false) {
  if (points.length < 3) return poly(points, close);
  let d = `M${f(points[0][0])} ${f(points[0][1])}`;
  for (let i = 1; i < points.length - 1; i++) {
    const mx = (points[i][0] + points[i + 1][0]) / 2;
    const my = (points[i][1] + points[i + 1][1]) / 2;
    d += `Q${f(points[i][0])} ${f(points[i][1])} ${f(mx)} ${f(my)}`;
  }
  const last = points[points.length - 1];
  return d + `L${f(last[0])} ${f(last[1])}` + (close ? 'Z' : '');
}

/** 三次贝塞尔上的点和切线角（度）。 */
export function bez(p0, p1, p2, p3, t) {
  const u = 1 - t;
  const x = u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0];
  const y = u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1];
  const dx = 3 * u * u * (p1[0] - p0[0]) + 6 * u * t * (p2[0] - p1[0]) + 3 * t * t * (p3[0] - p2[0]);
  const dy = 3 * u * u * (p1[1] - p0[1]) + 6 * u * t * (p2[1] - p1[1]) + 3 * t * t * (p3[1] - p2[1]);
  return [x, y, (Math.atan2(dy, dx) * 180) / Math.PI];
}

/**
 * 多边形内的平行排线：返回若干线段 [[x1, y1], [x2, y2]]。
 * 每根线和多边形各边求交，交点沿线的方向排序后两两配对，所以凹多边形也对。
 */
export function hatchSegments(polygon, deg, gap) {
  const a = rad(deg);
  const dx = Math.cos(a);
  const dy = Math.sin(a);
  const nx = -dy;
  const ny = dx;
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of polygon) {
    const s = nx * p[0] + ny * p[1];
    if (s < lo) lo = s;
    if (s > hi) hi = s;
  }
  const out = [];
  if (!(gap > 0) || !(hi > lo)) return out;
  for (let c = lo + gap / 2; c < hi; c += gap) {
    const hits = [];
    for (let i = 0; i < polygon.length; i++) {
      const p = polygon[i];
      const q = polygon[(i + 1) % polygon.length];
      const sp = nx * p[0] + ny * p[1] - c;
      const sq = nx * q[0] + ny * q[1] - c;
      if (sp < 0 !== sq < 0) {
        const u = sp / (sp - sq);
        hits.push([p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u]);
      }
    }
    hits.sort((m, n) => m[0] * dx + m[1] * dy - (n[0] * dx + n[1] * dy));
    for (let k = 0; k + 1 < hits.length; k += 2) out.push([hits[k], hits[k + 1]]);
  }
  return out;
}

/** 排线的路径字符串。 */
export function hatch(polygon, deg, gap) {
  return hatchSegments(polygon, deg, gap)
    .map(([p, q]) => `M${f(p[0])} ${f(p[1])}L${f(q[0])} ${f(q[1])}`)
    .join('');
}

/** 点是否在多边形内（射线法）。 */
export function inside(pt, polygon) {
  let c = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (a[1] > pt[1] !== b[1] > pt[1] && pt[0] < ((b[0] - a[0]) * (pt[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}

/** 闭合的圆滑曲线：每个点都当控制点，曲线过相邻两点的中点。没有尖角，像一笔刷出来的色块。 */
export function blob(points) {
  const n = points.length;
  if (n < 3) return poly(points, true);
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const s = mid(points[n - 1], points[0]);
  let d = `M${f(s[0])} ${f(s[1])}`;
  for (let i = 0; i < n; i++) {
    const m = mid(points[i], points[(i + 1) % n]);
    d += `Q${f(points[i][0])} ${f(points[i][1])} ${f(m[0])} ${f(m[1])}`;
  }
  return d + 'Z';
}

/** 把闭合多边形的每条边按 step 细分。直边的色块要先细分，边缘才抖得起来。 */
export function subdivide(points, step) {
  const out = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const q = points[(i + 1) % points.length];
    const n = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / step));
    for (let k = 0; k < n; k++) out.push([p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n]);
  }
  return out;
}

/**
 * 手工上色的一笔淡彩：给出要涂的范围（一圈点），画出来的色块
 *   · 和墨线套不准（整体偏 dx、dy），边缘是抖的，角是圆的，所以一边溢出、一边留白；
 *   · 边上有一圈深色，是颜料干的时候积在边缘的那道印子；
 *   · 颜色不透明（在纸色上调出来的），盖得住后面的东西。
 * 墨线要画在它上面。
 */
export function wash(points, color, { dx = 0.6, dy = 0.45, amp = 0.5, pull = 0.03, seed = 1, tone = 0.6, rim = 0.42 } = {}) {
  const R = rng(seed);
  let cx = 0;
  let cy = 0;
  for (const p of points) {
    cx += p[0] / points.length;
    cy += p[1] / points.length;
  }
  const pts = points.map((p) => [p[0] + (cx - p[0]) * pull + dx + (R() - 0.5) * 2 * amp, p[1] + (cy - p[1]) * pull + dy + (R() - 0.5) * 2 * amp]);
  return `<path class="ws" d="${blob(pts)}" fill="${tint(color, tone)}" stroke="${mix(color, INK, 0.35)}" stroke-width=".8" stroke-opacity="${rim}"/>`;
}

/**
 * 横着的一笔：排笔蘸了稀颜料从左拖到右。两头收窄，上下缘是抖的，颜色半透明——
 * 笔和笔压着的地方深一道，那是一层盖一层的效果。
 * 只能用在后面没有别的东西的地方（天、草地），否则会透出重影；植物和蝴蝶不用它。
 */
export function daub(x0, x1, y, th, color, { seed = 1, op = 0.3, rim = 0.2 } = {}) {
  const R = rng(seed);
  const n = Math.max(4, Math.round((x1 - x0) / 52));
  const top = [];
  const bot = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = x0 + (x1 - x0) * t + (i && i < n ? (R() - 0.5) * 16 : 0);
    const half = (th / 2) * (0.2 + 0.8 * Math.sqrt(Math.sin(Math.PI * t)));
    const mid = y + (R() - 0.5) * th * 0.16;
    top.push([x, mid - half * (0.8 + 0.4 * R())]);
    bot.push([x, mid + half * (0.8 + 0.4 * R())]);
  }
  bot.reverse();
  return `<path class="db" d="${blob([...top, ...bot])}" fill="${color}" fill-opacity="${op.toFixed(2)}" stroke="${mix(color, INK, 0.3)}" stroke-width=".7" stroke-opacity="${rim}"/>`;
}

/**
 * 把一堆线段接成尽量长的折线，去掉重复的段和共线的中间点。
 * 窗棂、拱肋这种网格线，逐段写要两倍的坐标；接起来以后一根檩条只剩首尾两个点。
 */
export function chain(segs) {
  const key = (p) => `${f(p[0])},${f(p[1])}`;
  const uniq = new Map();
  for (const [p, q] of segs) {
    const a = key(p);
    const b = key(q);
    if (a === b) continue;
    const k = a < b ? a + ';' + b : b + ';' + a;
    if (!uniq.has(k)) uniq.set(k, [p, q, a, b]);
  }
  const list = [...uniq.values()];
  const at = new Map();
  list.forEach((s, i) => {
    for (const k of [s[2], s[3]]) {
      if (!at.has(k)) at.set(k, []);
      at.get(k).push(i);
    }
  });
  const used = new Uint8Array(list.length);
  const next = (k) => {
    for (const i of at.get(k)) if (!used[i]) return i;
    return -1;
  };
  let d = '';
  for (let i = 0; i < list.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const line = [list[i][0], list[i][1]];
    let endK = list[i][3];
    for (let j = next(endK); j >= 0; j = next(endK)) {
      used[j] = 1;
      const fw = list[j][2] === endK;
      line.push(fw ? list[j][1] : list[j][0]);
      endK = fw ? list[j][3] : list[j][2];
    }
    let startK = list[i][2];
    for (let j = next(startK); j >= 0; j = next(startK)) {
      used[j] = 1;
      const fw = list[j][3] === startK;
      line.unshift(fw ? list[j][0] : list[j][1]);
      startK = fw ? list[j][2] : list[j][3];
    }
    // 共线的中间点去掉
    const out = [line[0]];
    for (let k = 1; k < line.length - 1; k++) {
      const a = out[out.length - 1];
      const b = line[k];
      const c = line[k + 1];
      const ux = b[0] - a[0];
      const uy = b[1] - a[1];
      const vx = c[0] - b[0];
      const vy = c[1] - b[1];
      const cr = Math.abs(ux * vy - uy * vx);
      if (!(cr <= 0.004 * Math.hypot(ux, uy) * Math.hypot(vx, vy) && ux * vx + uy * vy > 0)) out.push(b);
    }
    out.push(line[line.length - 1]);
    d += poly(out);
  }
  return d;
}

/** 把一段 SVG 内容包成独立的图。viewBox 的原点可以是负的（植物的根在原点）。 */
export function svg(cls, box, body, label = '') {
  return `<svg class="${cls}" viewBox="${box.map(f).join(' ')}" ${label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'} focusable="false">${body}</svg>`;
}
