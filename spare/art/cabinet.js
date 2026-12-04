// 博物柜里的另外两样：鳞翅目标本和矿物晶体的线描。
// 晶体是真的三维多面体：旋转、正投影，背面的棱画虚线，朝前的面按受光多少加排线。

import { PAPER, INK, RED, BLUE, GOLD, VIOLET, f, tint, mix, poly, smooth, hatch, rad, svg } from '../../src/ui/art/kit.js';

/* ── 蝴蝶 ─────────────────────────────────────────────────────────── */

const FORE = [[1.5, -3.5], [10, -12], [22, -19.5], [30, -22], [33.5, -18.5], [31, -9], [26, -2], [14, 0.8], [2, 0.8]];
const HIND = [[1.5, 0.5], [13, 1.2], [24, 1.5], [28.5, 7.5], [26, 16], [18.5, 22], [10.5, 21], [4.5, 13], [1.5, 6]];
const toward = (base, p, k) => [base[0] + (p[0] - base[0]) * k, base[1] + (p[1] - base[1]) * k];

const SCHEMES = [
  { panel: '#cf6a2a', spot: '#f1dba0', eye: BLUE },
  { panel: BLUE, spot: '#e9eef0', eye: GOLD },
  { panel: '#d3a21f', spot: '#fbf3d6', eye: RED },
  { panel: VIOLET, spot: '#f0e1c4', eye: GOLD },
];

/** 一只翅膀（右侧）：深色的外缘、彩色的内区、放射状翅脉、外缘一排斑点。 */
function wing(pts, scheme, eyeSpot) {
  const base = pts[0];
  const inner = pts.map((p) => toward(base, p, 0.76));
  let out = `<path d="${smooth(pts, true)}" fill="${tint(INK, 0.82)}" stroke="${INK}" stroke-width=".5" stroke-linejoin="round"/>`;
  // 彩色的内区是后涂的一笔：略微套歪，边上有积色，靠近翅基处再罩深一层
  out += `<path d="${smooth(inner, true)}" fill="${tint(scheme.panel, 0.86)}" stroke="${mix(scheme.panel, INK, 0.4)}" stroke-width=".8" stroke-opacity=".5" transform="translate(.5 .4)"/>`;
  out += `<path d="${smooth(pts.map((p) => toward(base, p, 0.38)), true)}" fill="${mix(scheme.panel, INK, 0.3)}" fill-opacity=".3"/>`;
  let veins = '';
  for (let i = 2; i < pts.length - 1; i++) {
    const e = toward(base, pts[i], 0.93);
    veins += `M${f(base[0])} ${f(base[1])}L${f(e[0])} ${f(e[1])}`;
  }
  out += `<path d="${veins}" fill="none" stroke="${INK}" stroke-width=".3" stroke-opacity=".55"/>`;
  for (let i = 3; i <= 6; i++) {
    const a = toward(base, pts[i], 0.88);
    const b = toward(base, pts[i + 1] || pts[i], 0.88);
    out += `<circle cx="${f((a[0] + b[0]) / 2)}" cy="${f((a[1] + b[1]) / 2)}" r="1" fill="${scheme.spot}"/>`;
  }
  if (eyeSpot) {
    out +=
      `<circle cx="17" cy="10.5" r="3.4" fill="${scheme.spot}" stroke="${INK}" stroke-width=".4"/>` +
      `<circle cx="17" cy="10.5" r="1.9" fill="${tint(scheme.eye, 0.9)}"/>` +
      `<circle cx="16.4" cy="9.9" r=".6" fill="${PAPER}"/>`;
  }
  return out;
}

/**
 * 一只展翅的蝴蝶，身体中心在原点，翼展约 67。
 * 两侧的翅膀各包在 class="flap" 的组里，远景里用它做扇翅的动画。
 */
export function butterflyParts({ kind = 0 } = {}) {
  const s = SCHEMES[((kind % SCHEMES.length) + SCHEMES.length) % SCHEMES.length];
  const side = wing(HIND, s, true) + wing(FORE, s, false);
  const dark = tint(INK, 0.9);
  let body =
    `<ellipse cx="0" cy="7.5" rx="1.7" ry="8.5" fill="${dark}" stroke="${INK}" stroke-width=".4"/>` +
    `<ellipse cx="0" cy="-3" rx="2.2" ry="4.2" fill="${dark}" stroke="${INK}" stroke-width=".4"/>` +
    `<circle cx="0" cy="-8.3" r="1.7" fill="${dark}" stroke="${INK}" stroke-width=".4"/>`;
  let rings = '';
  for (let k = 0; k < 5; k++) rings += `M-1.5 ${f(2.5 + k * 2.6)}L1.5 ${f(2.5 + k * 2.6)}`;
  body += `<path d="${rings}" fill="none" stroke="${PAPER}" stroke-width=".35" stroke-opacity=".6"/>`;
  body +=
    `<path d="M-.6 -9.6Q-4 -17 -8.5 -20.5M.6 -9.6Q4 -17 8.5 -20.5" fill="none" stroke="${INK}" stroke-width=".45" stroke-linecap="round"/>` +
    `<circle cx="-8.7" cy="-20.7" r=".9" fill="${INK}"/><circle cx="8.7" cy="-20.7" r=".9" fill="${INK}"/>`;
  return `<g class="flap">${side}</g><g transform="scale(-1 1)"><g class="flap">${side}</g></g>${body}`;
}

export const butterfly = (o = {}) => svg('vignette', [-50, -100, 100, 102], `<g transform="translate(0 -50) rotate(${f(o.tilt ?? -12)}) scale(1.25)">${butterflyParts(o)}</g>`);

/* ── 晶体 ─────────────────────────────────────────────────────────── */

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const LIGHT = [-0.41, 0.6, 0.69];

function octahedron() {
  const v = [[1, 0, 0], [-1, 0, 0], [0, 1.35, 0], [0, -1.35, 0], [0, 0, 1], [0, 0, -1]];
  const faces = [];
  for (const x of [0, 1]) for (const y of [2, 3]) for (const z of [4, 5]) faces.push([x, y, z]);
  return { v, faces };
}

function cube() {
  const v = [];
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) v.push([x, y, z]);
  // 下标 = 4·(x>0) + 2·(y>0) + (z>0)
  const faces = [[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]];
  return { v, faces };
}

/** 石英那样的六方柱加两端的六方锥。 */
function quartz() {
  const v = [];
  const hgt = 1.15;
  for (const y of [hgt, -hgt]) for (let k = 0; k < 6; k++) v.push([Math.cos(rad(k * 60)), y, Math.sin(rad(k * 60))]);
  v.push([0, hgt + 0.9, 0], [0, -hgt - 0.9, 0]);
  const faces = [];
  for (let k = 0; k < 6; k++) {
    const n = (k + 1) % 6;
    faces.push([k, n, 6 + n, 6 + k], [12, k, n], [13, 6 + k, 6 + n]);
  }
  return { v, faces };
}

/** 菱形十二面体（石榴石的晶形）：立方体的 8 个顶点加 6 个轴上的顶点，12 个菱形面。 */
function rhombic() {
  const v = [];
  const faces = [];
  const at = (p) => v.push(p) - 1;
  const unit = (i, s) => [0, 1, 2].map((k) => (k === i ? s : 0));
  for (let i = 0; i < 3; i++) {
    for (let j = i + 1; j < 3; j++) {
      const k = 3 - i - j;
      for (const si of [-1, 1]) {
        for (const sj of [-1, 1]) {
          const a = unit(i, 2 * si);
          const b = unit(j, 2 * sj);
          const c1 = [0, 0, 0];
          c1[i] = si;
          c1[j] = sj;
          c1[k] = 1;
          const c2 = [c1[0], c1[1], c1[2]];
          c2[k] = -1;
          faces.push([at(a), at(c1), at(b), at(c2)]);
        }
      }
    }
  }
  return { v, faces };
}

const SOLIDS = { octahedron, cube, quartz, rhombic };

/**
 * 把一个凸多面体画成线描。面的朝向用“法线和面心同侧”来定，不依赖顶点的绕向。
 * 返回 { markup, front, back }（后两个是面数，测试用）。
 */
export function solid(name, { yaw = 30, pitch = 20, s = 10, cx = 0, cy = 0 } = {}) {
  const { v, faces } = SOLIDS[name]();
  const cyaw = Math.cos(rad(yaw));
  const syaw = Math.sin(rad(yaw));
  const cp = Math.cos(rad(pitch));
  const sp = Math.sin(rad(pitch));
  const P = v.map(([x, y, z]) => {
    const x1 = x * cyaw + z * syaw;
    const z1 = -x * syaw + z * cyaw;
    return [x1, y * cp - z1 * sp, y * sp + z1 * cp];
  });
  const screen = (p) => [cx + p[0] * s, cy - p[1] * s];
  let back = '';
  let front = '';
  let nf = 0;
  let nb = 0;
  for (const face of faces) {
    const pts = face.map((i) => P[i]);
    let n = cross(sub(pts[1], pts[0]), sub(pts[2], pts[0]));
    const c = pts.reduce((a, p) => [a[0] + p[0], a[1] + p[1], a[2] + p[2]], [0, 0, 0]);
    if (dot(n, c) < 0) n = [-n[0], -n[1], -n[2]];
    const len = Math.hypot(n[0], n[1], n[2]) || 1;
    const poly2 = pts.map(screen);
    if (n[2] <= 1e-9) {
      nb++;
      back += `<path d="${poly(poly2, true)}" fill="none" stroke="${INK}" stroke-width=".35" stroke-opacity=".5" stroke-dasharray="1.6 1.6"/>`;
      continue;
    }
    nf++;
    const lit = Math.max(0, dot(n, LIGHT) / len);
    front += `<path d="${poly(poly2, true)}" fill="${tint(INK, 0.02 + 0.2 * (1 - lit))}" stroke="${INK}" stroke-width=".6" stroke-linejoin="round"/>`;
    if (lit < 0.62) front += `<path d="${hatch(poly2, 52, 1.3 + 2.8 * lit)}" fill="none" stroke="${INK}" stroke-width=".3" stroke-opacity=".55"/>`;
  }
  return { markup: back + front, front: nf, back: nb };
}

const num = (x, y, n) => `<text x="${f(x)}" y="${f(y)}" font-size="6" font-style="italic" text-anchor="middle" fill="${INK}" fill-opacity=".65">${n}</text>`;

/** 一版晶体：三个晶形，各带一个小编号。原点在底边正中。 */
export function crystalParts({ kind = 0 } = {}) {
  const sets = [
    [['quartz', { yaw: 18, pitch: 14, s: 14, cx: -22, cy: -52 }], ['rhombic', { yaw: 28, pitch: 24, s: 8.5, cx: 24, cy: -66 }], ['octahedron', { yaw: 34, pitch: 18, s: 11, cx: 26, cy: -24 }]],
    [['rhombic', { yaw: 12, pitch: 30, s: 10.5, cx: -22, cy: -66 }], ['cube', { yaw: 32, pitch: 24, s: 10, cx: 24, cy: -62 }], ['quartz', { yaw: 40, pitch: 8, s: 9.5, cx: -18, cy: -22 }], ['octahedron', { yaw: 20, pitch: 22, s: 9, cx: 26, cy: -22 }]],
  ];
  const set = sets[((kind % sets.length) + sets.length) % sets.length];
  return set.map(([name, o], i) => solid(name, o).markup + num(o.cx + (name === 'quartz' ? o.s * 1.5 : o.s * 2.1), o.cy + o.s * 1.2, i + 1)).join('');
}

export const crystal = (o = {}) => svg('vignette', [-50, -100, 100, 102], crystalParts(o));
