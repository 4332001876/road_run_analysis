// 园树：水彩画家画树的办法——不画一片片叶子，而是画一团团叶簇，每团分三层颜色：
//   暗部（整团）→ 中间色（向受光方向挪一点、缩一点）→ 亮部（再挪、再缩，只在受光的一侧）。
// 三层都不透明，前面的盖住后面的；最后在背光一侧的边上点几笔墨线的“叶触”。
// 越远的树颜色越淡、越偏灰蓝（空气透视），细节也越少。影子按太阳方向投到地上，是真正的透视形状。

import { INK, PAPER, LEAF_A, LEAF_B, LEAF_C, LEAF_DEEP, f, rng, mix, blob, poly } from '../../src/ui/art/kit.js';
import { SUN, shadowOf, hull } from './space.js';

/** 远处的空气：越远的东西越接近这个颜色。 */
export const HAZE = '#c6d3d3';
export const haze = (color, far) => mix(HAZE, color, far);

const TRUNK = '#7b6a55';
/** 屏幕上“朝向光”的方向：光从左上来。 */
const TL = [-0.62, -0.78];

/** 一团叶簇的轮廓：一圈略有起伏的点，绕向固定（多团合在一条路径里时彼此是并集，不会抠洞）。 */
function clumpPts(c, R, k, shift) {
  const m = 8;
  const ph = R() * 6.28;
  const sq = c.sq ?? 1;
  const ox = c.x + TL[0] * shift * c.r;
  const oy = c.y + TL[1] * shift * c.r * sq;
  const pts = [];
  for (let i = 0; i < m; i++) {
    const a = ph + (6.2832 * i) / m;
    const rr = c.r * k * (0.86 + 0.2 * R()) * (i % 2 ? 1.06 : 0.94);
    pts.push([ox + Math.cos(a) * rr, oy + Math.sin(a) * rr * sq]);
  }
  // 小叶簇用整数坐标就够了，字符串短一半
  if (c.r * k < 9) for (const p of pts) {
    p[0] = Math.round(p[0]);
    p[1] = Math.round(p[1]);
  }
  return pts;
}

/**
 * 一组叶簇上色。clumps: [{ x, y, r, sq }]（屏幕坐标），center/size 是整个树冠的中心和大小，
 * 用来判断哪些叶簇在背光的一面。返回 SVG 片段。
 */
export function canopy(clumps, { dark, mid, light, center, size, seed = 1, touch = true, ink = 0.42 }) {
  const R = rng(seed);
  const side = (c) => ((c.x - center[0]) * TL[0] + (c.y - center[1]) * TL[1]) / (size || 1);
  let d1 = '';
  let d2 = '';
  let d3 = '';
  let marks = '';
  for (const c of clumps) d1 += blob(clumpPts(c, R, 1, 0));
  for (const c of clumps) {
    const s = side(c);
    d2 += blob(clumpPts(c, R, s < -0.25 ? 0.62 : 0.8, s < -0.25 ? 0.3 : 0.17));
  }
  for (const c of clumps) if (side(c) > -0.15) d3 += blob(clumpPts(c, R, 0.44, 0.38));
  if (touch) {
    // 背光一侧的叶触：沿着叶簇右下的边，一串向外鼓的小弧
    for (const c of clumps) {
      if (side(c) > 0.35 || c.r < 2.2) continue;
      const sq = c.sq ?? 1;
      const a0 = -0.3 + R() * 0.3;
      const n = 5;
      let p = [c.x + Math.cos(a0) * c.r * 0.97, c.y + Math.sin(a0) * c.r * 0.97 * sq];
      marks += `M${f(p[0])} ${f(p[1])}`;
      for (let i = 1; i <= n; i++) {
        const a = a0 + (2.6 * i) / n;
        const am = a - 1.3 / n;
        const q = [c.x + Math.cos(a) * c.r * 0.97, c.y + Math.sin(a) * c.r * 0.97 * sq];
        marks += `Q${f(c.x + Math.cos(am) * c.r * 1.12)} ${f(c.y + Math.sin(am) * c.r * 1.12 * sq)} ${f(q[0])} ${f(q[1])}`;
        p = q;
      }
    }
  }
  return (
    `<path d="${d1}" fill="${dark}" stroke="${mix(dark, INK, 0.5)}" stroke-width=".6" stroke-opacity=".3"/>` +
    `<path d="${d2}" fill="${mid}"/>` +
    (d3 ? `<path d="${d3}" fill="${light}"/>` : '') +
    (marks ? `<path d="${marks}" fill="none" stroke="${INK}" stroke-width=".4" stroke-opacity="${ink}" stroke-linecap="round"/>` : '')
  );
}

/** 一棵树的配色：基本色、偏黄或偏蓝的变化、远近。 */
export function palette(far, warm = 0) {
  const base = warm > 0 ? mix(LEAF_C, LEAF_B, warm) : mix(LEAF_DEEP, LEAF_B, -warm);
  return {
    dark: haze(mix(LEAF_DEEP, INK, 0.72), far * 0.85),
    mid: haze(mix(base, LEAF_DEEP, 0.78), far * 0.85),
    light: haze(mix(mix(LEAF_C, PAPER, 0.8), base, 0.5), far * 0.85),
  };
}

/** 树冠的形状（以米计，相对树根）：中心高度、半宽、半高。 */
const CROWN = {
  round: { cy: 0.6, rx: 0.34, ry: 0.33 },
  poplar: { cy: 0.56, rx: 0.11, ry: 0.42 },
  cedar: { cy: 0.56, rx: 0.42, ry: 0.3 },
  bush: { cy: 0.45, rx: 0.55, ry: 0.42 },
};

/**
 * 一棵树。cam 是相机，(x, z) 是树根在地面上的位置，h 是树高（米）。
 * kind: round | poplar | cedar | bush；far 0~1 是空气透视的程度；warm 让颜色偏黄（正）或偏蓝绿（负）。
 * 返回 { markup, shadow（地面上的影子，屏幕坐标的多边形）, depth, base, clumps }。
 */
export function tree(cam, { x, z, h, kind = 'round', seed = 1, far = 0, warm = 0 }) {
  const R = rng(seed);
  const [sx, sy, depth] = cam.project([x, 0, z]);
  const k = cam.scale(z);
  const H = h * k;
  const cr = CROWN[kind];
  const lean = (R() - 0.5) * 0.08 * H;
  const cx = sx + lean;
  const cy = sy - cr.cy * H;
  const clumps = [];
  if (kind === 'poplar') {
    const N = far > 0.5 ? 9 : 14;
    for (let i = 0; i < N; i++) {
      const t = i / (N - 1);
      const w = Math.pow(Math.sin(Math.PI * (0.12 + 0.84 * t)), 0.8) * cr.rx * H;
      clumps.push({ x: cx + (R() - 0.5) * w * 1.1, y: sy - (0.17 + 0.78 * t) * H, r: w * (0.7 + 0.35 * R()) + 0.02 * H });
    }
  } else if (kind === 'cedar') {
    // 雪松：一层层平伸、厚实的枝叶，层与层之间露出树干
    const tiers = 5;
    for (let i = 0; i < tiers; i++) {
      const y = sy - (0.26 + 0.15 * i) * H;
      const W = (0.5 - 0.085 * i) * H * (0.85 + 0.3 * R());
      const off = (R() - 0.5) * 0.12 * H;
      const n = 6 + (i < 2 ? 2 : 0);
      for (let j = 0; j < n; j++) {
        const t = j / (n - 1) - 0.5;
        clumps.push({ x: cx + off + t * 2 * W * 0.85 + (R() - 0.5) * 0.04 * H, y: y + (R() - 0.5) * 0.03 * H - Math.cos(t * 3) * 0.02 * H, r: (0.085 + 0.04 * R()) * H * (1 - Math.abs(t) * 0.45), sq: 0.62 });
      }
    }
    clumps.push({ x: cx + (R() - 0.5) * 0.05 * H, y: sy - 0.95 * H, r: 0.06 * H, sq: 0.7 });
  } else {
    const N = kind === 'bush' ? 7 : far > 0.5 ? 9 : 16;
    const rx = cr.rx * H;
    const ry = cr.ry * H;
    for (let i = 0; i < N; i++) {
      const a = R() * 6.2832;
      const rho = 0.3 + 0.7 * Math.sqrt(R());
      const r = (kind === 'bush' ? 0.26 : 0.13 + 0.07 * R()) * H;
      clumps.push({ x: cx + Math.cos(a) * rho * (rx - r * 0.55), y: cy + Math.sin(a) * rho * (ry - r * 0.55), r });
    }
    // 顶上补一两团，树冠的轮廓才是鼓起的
    clumps.push({ x: cx - 0.08 * H, y: cy - ry * 0.7, r: (kind === 'bush' ? 0.24 : 0.14) * H });
    clumps.sort((p, q) => p.y - q.y);
  }

  // 树干：下粗上细，向光的左半边浅，右半边深
  let trunk = '';
  if (kind !== 'bush') {
    const top = sy - (kind === 'poplar' ? 0.5 : kind === 'cedar' ? 0.9 : 0.62) * H;
    const bw = Math.max(0.8, (kind === 'cedar' ? 0.06 : 0.05) * H);
    const tw = Math.max(0.4, 0.018 * H);
    const col = haze(TRUNK, far * 0.85);
    const pts = [[sx - bw, sy], [cx - tw, top], [cx + tw, top], [sx + bw, sy]];
    trunk = `<path d="${poly(pts, true)}" fill="${mix(col, INK, 0.75)}" stroke="${INK}" stroke-width=".4" stroke-opacity="${f(0.6 * (1 - far))}"/>`;
    trunk += `<path d="${poly([[sx - bw, sy], [cx - tw, top], [cx - tw * 0.1, top], [sx - bw * 0.15, sy]], true)}" fill="${mix(col, PAPER, 0.7)}"/>`;
    if (kind === 'cedar') {
      // 平伸的枝：从树干伸到每一层
      let limbs = '';
      for (const c of clumps) if (Math.abs(c.x - cx) > 0.12 * H) limbs += `M${f(cx + lean * ((sy - c.y) / H - 0.5))} ${f(c.y + 0.02 * H)}Q${f((cx + c.x) / 2)} ${f(c.y + 0.03 * H)} ${f(c.x)} ${f(c.y)}`;
      trunk += `<path d="${limbs}" fill="none" stroke="${mix(col, INK, 0.7)}" stroke-width="${f(Math.max(0.5, tw * 0.9))}" stroke-linecap="round"/>`;
    }
  }

  const pal = palette(far, warm);
  const markup = trunk + canopy(clumps, { ...pal, center: [cx, cy], size: Math.max(cr.rx, cr.ry) * H, seed: seed + 3, touch: far < 0.5, ink: 0.42 * (1 - far) });

  // 地上的影子：把树冠当成一个椭球，取一圈点沿光线投到地面，再取凸包
  const crown = [];
  const mx = cr.rx * h;
  const my = cr.ry * h;
  const ch = cr.cy * h;
  for (let i = 0; i < 16; i++) {
    const a = (6.2832 * i) / 16;
    crown.push([x + Math.cos(a) * mx, ch, z + Math.sin(a) * mx]);
  }
  crown.push([x, ch + my, z], [x, Math.max(0.1, ch - my), z], [x - 0.3, 0, z], [x + 0.3, 0, z]);
  const flat = hull(crown.map((p) => {
    const s = shadowOf(p, SUN);
    return [s[0], s[2]];
  }));
  const shadow = flat.map(([gx, gz]) => cam.project([gx, 0, gz]));
  return { markup, shadow, depth, base: [sx, sy], clumps };
}

/**
 * 棕榈（温室里的）：弯弯的干，顶上一蓬垂下来的羽叶。屏幕坐标，根在 (sx, sy)，k 是一米几像素。
 */
export function palm(sx, sy, k, h, seed, { dark, mid }) {
  const R = rng(seed);
  const H = h * k;
  const lean = (R() - 0.5) * 0.25 * H;
  const top = [sx + lean, sy - H];
  const w = Math.max(0.5, 0.35 * k);
  let fronds = ['', ''];
  const n = 11;
  for (let i = 0; i < n; i++) {
    const a = -Math.PI + (Math.PI * (i + 0.5)) / n + (R() - 0.5) * 0.2;
    const L = (0.34 + 0.14 * R()) * H;
    const ex = top[0] + Math.cos(a) * L;
    const ey = top[1] + Math.sin(a) * L * 0.55 + L * 0.42;
    const c1 = [top[0] + Math.cos(a) * L * 0.55, top[1] + Math.sin(a) * L * 0.75 - L * 0.08];
    // 一片羽叶：沿着曲线两侧加宽，中间最宽
    const left = [];
    const right = [];
    for (let j = 0; j <= 8; j++) {
      const t = j / 8;
      const u = 1 - t;
      const px = u * u * top[0] + 2 * u * t * c1[0] + t * t * ex;
      const py = u * u * top[1] + 2 * u * t * c1[1] + t * t * ey;
      const tx = 2 * u * (c1[0] - top[0]) + 2 * t * (ex - c1[0]);
      const ty = 2 * u * (c1[1] - top[1]) + 2 * t * (ey - c1[1]);
      const tl = Math.hypot(tx, ty) || 1;
      const ww = 0.055 * H * Math.sin(Math.PI * Math.min(1, t * 1.15));
      left.push([px - (ty / tl) * ww, py + (tx / tl) * ww]);
      right.push([px + (ty / tl) * ww, py - (tx / tl) * ww]);
    }
    fronds[i % 2] += poly([...left, ...right.reverse()], true);
  }
  return (
    `<path d="M${f(sx)} ${f(sy)}Q${f(sx + lean * 0.2)} ${f(sy - H * 0.55)} ${f(top[0])} ${f(top[1])}" fill="none" stroke="${mix(TRUNK, INK, 0.5)}" stroke-width="${f(w)}" stroke-linecap="round"/>` +
    `<path d="${fronds[0]}" fill="${dark}"/><path d="${fronds[1]}" fill="${mid}"/>`
  );
}
