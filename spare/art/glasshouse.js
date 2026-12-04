// 铁与玻璃的温室（照着邱园棕榈温室的样子）：高大的中厅，顶上一圈采光亭，两翼低一些，
// 两翼的外端是半个穹顶，正面伸出一个门廊。
//
// 每一部分都是一个凸的立体（石基 + 立墙 + 筒形拱，两头是平的或半穹顶），切成一块块玻璃。
// 画的时候：
//   1. 背面的玻璃（离开相机的那些）先画成不透明的室内暗色——它们合起来正好是这一部分的剪影，
//      能把后面的东西挡干净；
//   2. 室内的棕榈和灌木，裁在剪影里面；
//   3. 朝向相机的玻璃半透明地盖上去，每块的颜色看它朝哪儿：朝天的反着天光，朝太阳的亮，立着的透出里面的绿；
//   4. 窗棂细线，主要的拱肋、檐口、屋脊粗线。
// 凸立体朝前的面在画面上互不重叠，所以不会有两层玻璃、两层窗棂叠出来的重影。
// 各部分按离相机的远近从远到近画。

import { INK, PAPER, RED, f, rng, rad, mix, poly, clamp, chain } from '../../src/ui/art/kit.js';
import { SUN, normal, dot, sub, centroid, shadowOf, hull } from './space.js';
import { canopy, palm } from './foliage.js';

const GLASS_HI = '#eef3f0';
const GLASS_LO = '#8eaaae';
const GLASS_GREEN = '#9db39a';
const INTERIOR = '#80998e';
const STONE = '#ddd1b6';

/**
 * 一段筒形拱的玻璃块，局部坐标 (a, b, v)：a 沿长轴，b 横过去（负的是正面），v 向上。
 *   a0, a1 拱身的两端；r 半宽；hb 石基高；hw 檐口高；rv 拱的矢高；bay 窗格宽；rows 拱面分几排
 *   apse0 / apse1 这一头是不是半穹顶（向外再伸出 r）
 * 返回 [{ kind: 'glass' | 'stone', pts: [[a, b, v]], major: [每条边是不是主要的线] }]
 */
export function vaultBlock({ a0, a1, r, hb = 0.9, hw, rv, bay = 2.6, rows = 7, apse0 = false, apse1 = false }) {
  // 正面的半个剖面：从地面沿立墙上到檐口，再沿拱上到屋脊。第三个数标出主要的线（石基顶、檐口、屋脊）
  const half = [[-r, 0, 1], [-r, hb, 1], [-r, (hb + hw) / 2, 0], [-r, hw, 1]];
  for (let k = 1; k <= rows; k++) {
    const phi = (Math.PI / 2) * (k / rows);
    half.push([-r * Math.cos(phi), hw + rv * Math.sin(phi), k === rows ? 1 : 0]);
  }
  const full = half.concat(half.slice(0, -1).reverse().map(([b, v, m]) => [-b, v, m]));
  const panes = [];
  const n = Math.max(1, Math.round((a1 - a0) / bay));
  const A = (i) => a0 + ((a1 - a0) * i) / n;
  const rib = (i) => (i === 0 || i === n || i % 4 === 0 ? 1 : 0);
  for (let s = 0; s + 1 < full.length; s++) {
    const kind = s === 0 || s === full.length - 2 ? 'stone' : 'glass';
    const p = full[s];
    const q = full[s + 1];
    for (let i = 0; i < n; i++) {
      panes.push({ kind, pts: [[A(i), p[0], p[1]], [A(i + 1), p[0], p[1]], [A(i + 1), q[0], q[1]], [A(i), q[0], q[1]]], major: [p[2], rib(i + 1), q[2], rib(i)] });
    }
  }
  const top = (b) => hw + rv * Math.sqrt(Math.max(0, 1 - (b / r) ** 2));
  const end = (ae, sgn, apse) => {
    if (apse) {
      // 半穹顶：把半个剖面绕着端点的竖轴转半圈
      const m = 8;
      const P = (pt, be) => [ae + sgn * -pt[0] * Math.sin(be), pt[0] * Math.cos(be), pt[1]];
      for (let s = 0; s + 1 < half.length; s++) {
        const p = half[s];
        const q = half[s + 1];
        for (let j = 0; j < m; j++) {
          const b0 = (Math.PI * j) / m;
          const b1 = (Math.PI * (j + 1)) / m;
          panes.push({ kind: s === 0 ? 'stone' : 'glass', pts: [P(p, b0), P(p, b1), P(q, b1), P(q, b0)], major: [p[2], (j + 1) % 2 ? 0 : 1, q[2], j % 2 ? 0 : 1] });
        }
      }
      return;
    }
    // 平的山墙：竖着切成一条条，上沿顺着拱
    const m = Math.max(2, Math.round((2 * r) / bay));
    const E = (b, v) => [ae, b, v];
    for (let j = 0; j < m; j++) {
      const b0 = -r + (2 * r * j) / m;
      const b1 = -r + (2 * r * (j + 1)) / m;
      panes.push({ kind: 'stone', pts: [E(b0, 0), E(b1, 0), E(b1, hb), E(b0, hb)], major: [1, 0, 1, 0] });
      panes.push({ kind: 'glass', pts: [E(b0, hb), E(b1, hb), E(b1, hw), E(b0, hw)], major: [1, 0, 0, 0] });
      const pts = [E(b0, hw), E(b1, hw)];
      for (let t = 1; t >= 0; t -= 0.25) pts.push(E(b0 + (b1 - b0) * t, top(b0 + (b1 - b0) * t)));
      panes.push({ kind: 'glass', pts, major: pts.map((_, e) => (e >= 2 && e <= 5 ? 1 : 0)) });
    }
  };
  end(a0, -1, apse0);
  end(a1, 1, apse1);
  return panes;
}

const seg = (p, q) => `M${f(p[0])} ${f(p[1])}L${f(q[0])} ${f(q[1])}`;

/** 准备一个部分：算法向（朝外）、是否朝向相机、投影。 */
function prepare(panes, cam) {
  const cen = centroid(panes.flatMap((p) => p.pts));
  for (const p of panes) {
    let n = normal(p.pts);
    p.c = centroid(p.pts);
    if (dot(n, sub(p.c, cen)) < 0) n = [-n[0], -n[1], -n[2]];
    p.n = n;
    p.front = Math.hypot(n[0], n[1], n[2]) > 0.5 && dot(n, sub(cam.pos, p.c)) > 1e-6;
    p.scr = p.pts.map((q) => cam.project(q));
  }
  return cen;
}

/** 一块玻璃的颜色：朝天的反着天光，朝太阳的亮，立着的透出室内的绿；偶尔一块闪亮。 */
function paneColor(p, R) {
  const lit = Math.max(0, -dot(p.n, SUN));
  if (p.kind === 'stone') {
    const q = Math.round((0.35 + 0.65 * lit) * 5) / 5;
    return mix(STONE, mix(STONE, INK, 0.7), q);
  }
  if (R() < 0.07) return mix(GLASS_HI, PAPER, 0.4);
  const sky = (p.n[1] + 1) / 2;
  const v = clamp(0.2 + 0.36 * lit + 0.46 * sky + (R() - 0.5) * 0.26, 0, 1);
  const q = Math.round(v * 6) / 6;
  const green = Math.abs(p.n[1]) < 0.35 ? 0.4 : 0.12;
  return mix(mix(GLASS_HI, GLASS_LO, q), GLASS_GREEN, 1 - green);
}

/**
 * 温室。cam 相机；(x, z) 中厅中心在地面的位置；yaw 长轴转过的角度（正的是右端更远）。
 * 返回 { markup, defs, shadows: [屏幕多边形], parts: [{ name, front, back, panes }], depth }。
 */
export function glasshouse(cam, { x, z, yaw = 22, seed = 5 }) {
  const c = Math.cos(rad(yaw));
  const s = Math.sin(rad(yaw));
  const W = ([u, w, v]) => [x + u * c - w * s, v, z + u * s + w * c];
  const hall = { r: 16, hw: 5.8, rv: 15 };
  const lift = hall.hw + hall.rv * Math.sqrt(1 - (6 / hall.r) ** 2);
  const spec = {
    wl: { block: { a0: -60, a1: -21, r: 10, hw: 4.4, rv: 8.6, apse0: true }, place: (p) => W(p), inside: 'shrub', crest: 1 },
    wr: { block: { a0: 21, a1: 60, r: 10, hw: 4.4, rv: 8.6, apse1: true }, place: (p) => W(p), inside: 'shrub', crest: 1 },
    hall: { block: { a0: -21, a1: 21, ...hall, bay: 2.8 }, place: (p) => W(p), inside: 'palm', crest: 1, draw: true },
    lantern: { block: { a0: -10, a1: 10, r: 6, hb: 0.5, hw: 2.4, rv: 4.6, apse0: true, apse1: true, bay: 2.2, rows: 5 }, place: ([a, b, v]) => W([a, b, v + lift]), crest: 1 },
    porch: { block: { a0: 0, a1: 7, r: 4.2, hw: 3.6, rv: 3.4, bay: 1.8, rows: 5 }, place: ([a, b, v]) => W([b, -15.2 - a, v]) },
  };
  const parts = {};
  for (const [name, sp] of Object.entries(spec)) {
    // 两套网格：粗的上颜色（块数少），细的画窗棂（只画线，接成长折线）
    const coarse = vaultBlock({ ...sp.block, bay: (sp.block.bay ?? 2.6) * 2 }).map((p) => ({ ...p, pts: p.pts.map(sp.place) }));
    const fine = vaultBlock(sp.block).map((p) => ({ ...p, pts: p.pts.map(sp.place) }));
    parts[name] = { name, sp, panes: coarse, fine, cen: prepare(coarse, cam) };
    prepare(fine, cam);
  }
  const dist = (pt) => Math.hypot(pt.cen[0] - cam.x, pt.cen[2] - cam.z);
  const [nearW, farW] = dist(parts.wl) < dist(parts.wr) ? [parts.wl, parts.wr] : [parts.wr, parts.wl];
  const order = [farW, parts.hall, parts.lantern, nearW, parts.porch];

  const R = rng(seed);
  let markup = '';
  let defs = '';
  const shadows = [];
  for (const part of order) {
    const { name, sp, panes, fine } = part;
    const front = panes.filter((p) => p.front);
    // 凸立体在画面上的剪影就是所有顶点投影的凸包
    const silhouette = poly(hull(panes.flatMap((p) => p.scr)), true);
    part.silhouette = silhouette;
    let o = '';
    // 1. 室内的暗色，不透明，盖住后面的一切
    o += `<path d="${silhouette}" fill="${INTERIOR}"/>`;
    const backRibs = [];
    for (const p of fine) if (!p.front) p.major.forEach((m, e) => m && backRibs.push([p.scr[e], p.scr[(e + 1) % p.scr.length]]));
    o += `<path d="${chain(backRibs)}" fill="none" stroke="${INK}" stroke-width=".3" stroke-opacity=".2"/>`;
    // 2. 室内的植物，裁在剪影里
    if (sp.inside) {
      const id = `vz-in-${name}`;
      defs += `<clipPath id="${id}"><path d="${silhouette}"/></clipPath>`;
      o += `<g clip-path="url(#${id})">${interior(cam, sp, W, R)}</g>`;
    }
    // 3. 朝前的玻璃，按颜色归成几条路径
    const groups = new Map();
    for (const p of front) {
      const col = paneColor(p, R);
      const key = (p.kind === 'stone' ? 's' : 'g') + col;
      groups.set(key, (groups.get(key) || '') + poly(p.scr, true));
    }
    for (const [key, d] of groups) o += `<path d="${d}" fill="${key.slice(1)}"${key[0] === 'g' ? ' fill-opacity=".66"' : ''}/>`;
    // 4. 窗棂和主线
    const bars = [];
    const major = [];
    for (const p of fine) {
      if (!p.front) continue;
      for (let e = 0; e < p.scr.length; e++) (p.major[e] ? major : bars).push([p.scr[e], p.scr[(e + 1) % p.scr.length]]);
    }
    o += `<path d="${chain(bars)}" fill="none" stroke="${INK}" stroke-width=".3" stroke-opacity=".38" stroke-linejoin="round"/>`;
    o += `<path${sp.draw ? ' class="draw" pathLength="1"' : ''} d="${chain(major)}" fill="none" stroke="${INK}" stroke-width=".75" stroke-opacity=".78" stroke-linejoin="round" stroke-linecap="round"/>`;
    if (sp.crest) o += cresting(cam, sp, part.sp.place);
    if (name === 'porch') o += door(cam, sp.place);
    if (name === 'lantern') o += flag(cam, sp);
    markup += `<g class="gh-${name}">${o}</g>`;
    // 影子：所有顶点沿光线投到地上，取凸包
    const flat = hull(panes.flatMap((p) => p.pts.map((q) => {
      const sh = shadowOf(q, SUN);
      return [sh[0], sh[2]];
    })));
    shadows.push(flat.map(([gx, gz]) => cam.project([gx, 0, gz])));
  }
  const parts2 = order.map((p) => ({ name: p.name, panes: p.panes, silhouette: p.silhouette, front: p.panes.filter((q) => q.front).length, back: p.panes.filter((q) => !q.front).length }));
  return { markup, defs, shadows, parts: parts2, depth: z - cam.z };
}

/** 屋脊上的铸铁花饰：一排小立柱，顶上一颗圆珠；两头一根尖顶。 */
function cresting(cam, sp, place) {
  const { a0, a1, hw, rv } = sp.block;
  const ridge = hw + rv;
  let d = '';
  let balls = '';
  const n = Math.round((a1 - a0) / 1.4);
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    const p = cam.project(place([a, 0, ridge]));
    const q = cam.project(place([a, 0, ridge + 0.9]));
    d += seg(p, q);
    if (i % 2 === 0) balls += `M${f(q[0] - 0.7)} ${f(q[1])}a.7 .7 0 1 0 1.4 0a.7 .7 0 1 0 -1.4 0`;
  }
  // 屋脊上的一道横栏，两头各一根尖顶
  d += seg(cam.project(place([a0, 0, ridge + 0.45])), cam.project(place([a1, 0, ridge + 0.45])));
  for (const a of [a0, a1]) d += seg(cam.project(place([a, 0, ridge])), cam.project(place([a, 0, ridge + 2.6])));
  return `<path d="${d}" fill="none" stroke="${INK}" stroke-width=".45" stroke-opacity=".7"/><path d="${balls}" fill="${INK}" fill-opacity=".6"/>`;
}

/** 门廊正面的拱门：深色的门洞，扇形的气窗。 */
function door(cam, place) {
  const pts = [];
  const a = 7.02;
  pts.push([a, -1.5, 0]);
  for (let k = 0; k <= 10; k++) {
    const t = Math.PI * (k / 10);
    pts.push([a, -1.5 * Math.cos(t), 2.9 + 1.5 * Math.sin(t)]);
  }
  pts.push([a, 1.5, 0]);
  const scr = pts.map((p) => cam.project(place(p)));
  let fan = '';
  const hub = cam.project(place([a, 0, 2.9]));
  for (let k = 1; k < 5; k++) {
    const t = Math.PI * (k / 5);
    fan += seg(hub, cam.project(place([a, -1.5 * Math.cos(t), 2.9 + 1.5 * Math.sin(t)])));
  }
  fan += seg(cam.project(place([a, -1.5, 2.9])), cam.project(place([a, 1.5, 2.9]))) + seg(cam.project(place([a, 0, 0])), hub);
  return `<path d="${poly(scr, true)}" fill="#56645b" stroke="${INK}" stroke-width=".6"/><path d="${fan}" fill="none" stroke="${GLASS_HI}" stroke-width=".4" stroke-opacity=".8"/>`;
}

/** 采光亭顶上的旗杆和一面小红旗（旗子在屏幕上画，随风向右飘）。 */
function flag(cam, sp) {
  const { hw, rv } = sp.block;
  const p = cam.project(sp.place([0, 0, hw + rv]));
  const q = cam.project(sp.place([0, 0, hw + rv + 7]));
  const k = cam.scale(sp.place([0, 0, 0])[2]);
  const L = 3.4 * k;
  const h = 1.3 * k;
  const d = `M${f(q[0])} ${f(q[1])}C${f(q[0] + L * 0.35)} ${f(q[1] - h * 0.2)} ${f(q[0] + L * 0.65)} ${f(q[1] + h * 0.5)} ${f(q[0] + L)} ${f(q[1] + h * 0.45)}C${f(q[0] + L * 0.6)} ${f(q[1] + h * 0.9)} ${f(q[0] + L * 0.3)} ${f(q[1] + h * 0.6)} ${f(q[0])} ${f(q[1] + h)}Z`;
  return `<path d="${seg(p, q)}" fill="none" stroke="${INK}" stroke-width=".7"/><path class="v-flag" d="${d}" fill="${mix(RED, PAPER, 0.85)}" stroke="${INK}" stroke-width=".4" stroke-opacity=".8"/>`;
}

/** 室内的植物：中厅是几株高棕榈和下面的灌丛，两翼是一排灌丛。 */
function interior(cam, sp, W, R) {
  const { a0, a1 } = sp.block;
  const clumps = [];
  const shrub = (u, w, hgt) => {
    const g = W([u, w, 0]);
    const p = cam.project([g[0], hgt * 0.6, g[2]]);
    const k = cam.scale(g[2]);
    clumps.push({ x: p[0], y: p[1], r: hgt * 0.42 * k });
  };
  for (let u = a0 + 2; u < a1 - 1; u += 3.2 + R() * 1.5) shrub(u, -4 + R() * 6, 2.6 + R() * 2.4);
  if (sp.block.apse0) for (let k = 0; k < 3; k++) shrub(a0 - 2 - R() * 5, -4 + R() * 8, 2.5 + R() * 2);
  if (sp.block.apse1) for (let k = 0; k < 3; k++) shrub(a1 + 2 + R() * 5, -4 + R() * 8, 2.5 + R() * 2);
  let o = '';
  const pal = { dark: '#4f6a5b', mid: '#6c8a70', light: '#97ad8a' };
  if (sp.inside === 'palm') {
    for (const [u, w, h] of [[-14, 2, 13], [-5, -3, 16.5], [5, 4, 14], [13.5, -2, 11]]) {
      const g = W([u, w, 0]);
      const b = cam.project(g);
      o += palm(b[0], b[1], cam.scale(g[2]), h, Math.round(u * 7 + 100), pal);
    }
  }
  const cx = clumps.reduce((s, c) => s + c.x, 0) / (clumps.length || 1);
  const cy = clumps.reduce((s, c) => s + c.y, 0) / (clumps.length || 1);
  return o + canopy(clumps, { ...pal, center: [cx, cy - 40], size: 80, seed: Math.round(a0 * 3 + 500), touch: false });
}
