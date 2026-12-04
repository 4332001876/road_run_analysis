// 植物：叶、枝、蕨、花。所有“零件”函数画出的东西根都在原点，向上（-y）生长，
// 这样既能单独成图，也能放进远景里绕着根部摆动。
//
// 一片叶子是这样一层层画出来的（模仿手工上色的铜版画）：
//   1. 纸色的底：不透明，前面的叶子因此能挡住后面的，不会透出重影；
//   2. 一笔淡彩：和墨线套不准，边缘抖、有积色，齿尖常常留白，凹处常常溢出；
//   3. 背光半边再罩两层深色，受光面留一块浅斑，叶尖偶尔带一点赭色或红色；
//   4. 排线、叶脉，最后是墨线轮廓——墨线永远在颜色上面。
// 叶脉的终点由叶形函数算出来，保证落在轮廓里面；整个过程不用带 id 的裁切或图案。

import { PAPER, INK, STEM, LEAF_A, LEAF_B, LEAF_C, LEAF_DEEP, RED, GOLD, f, clamp, rad, rng, tint, mix, poly, smooth, bez, hatch, wash, svg } from '../../src/ui/art/kit.js';

/**
 * 一片叶子的几何。叶基在 (0, -pet)，叶尖在 (curve·L, -pet-L)。
 *   teeth  每侧锯齿数，0 是全缘      toothH 齿高（相对 W）
 *   curve  叶尖的侧向偏移（相对 L）  asym   左半边相对右半边的宽度
 *   shape  叶形指数：小于 1 基部宽（卵形），大于 1 上部宽（倒卵形）
 */
export function leafGeom({ L, W, teeth = 6, toothH = 0.16, curve = 0, asym = 1, shape = 0.75, pet = 0, veins = 5 }) {
  const spine = (t) => [curve * L * t * t, -pet - L * t];
  const env = (t) => Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(clamp(t, 0, 1), shape))), 0.9) * (1 - 0.15 * t);
  const half = (t, side) => W * env(t) * (side < 0 ? asym : 1);
  const N = teeth > 0 ? teeth * 4 : 14;
  const right = [];
  const left = [];
  const mid = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const [sx, sy] = spine(t);
    // 锯齿朝叶尖：沿叶缘慢慢向外，到齿尖突然收回。相位用整数下标算，免得浮点误差在齿根多出一根刺
    const saw = teeth > 0 ? toothH * W * ((i % 4) / 4) * Math.min(1, t * 5) * Math.min(1, (1 - t) * 3.5) : 0;
    right.push([sx + half(t, 1) + saw, sy]);
    left.push([sx - half(t, -1) - saw, sy]);
    mid.push([sx, sy]);
  }
  const outline = [...right, ...left.slice(1, N).reverse()];
  const list = [];
  for (let i = 0; i < veins; i++) {
    const t = 0.12 + (0.62 * i) / Math.max(1, veins - 1);
    const te = t + 0.17;
    const a = spine(t);
    const c = spine(t + 0.06);
    const e = spine(te);
    for (const s of [-1, 1]) list.push([a, [c[0] + s * half(t + 0.06, s) * 0.5, c[1]], [e[0] + s * half(te, s) * 0.84, e[1]]]);
  }
  return { N, spine, half, right, left, mid, outline, veins: list };
}

/** 背光的是哪半边：光从左上来，叶子转了 rot 度以后，朝右下的那半边在暗处。 */
const shadeSide = (rot) => (-Math.cos(rad(rot)) - Math.sin(rad(rot)) > 0 ? -1 : 1);

/** 每片叶的颜色略有出入：有的偏黄，有的偏蓝绿，像一碟颜料蘸了几次。 */
function vary(color, R) {
  const k = R();
  if (k < 0.4) return mix(LEAF_C, color, 0.4 * R());
  if (k < 0.75) return mix(LEAF_DEEP, color, 0.24 * R());
  return color;
}

const veinPath = (list) => list.map(([a, c, e]) => `M${f(a[0])} ${f(a[1])}Q${f(c[0])} ${f(c[1])} ${f(e[0])} ${f(e[1])}`).join('');
const inkLine = (d, ink) => `<path d="${d}" fill="none" stroke="${INK}" stroke-width=".5" stroke-opacity="${ink}" stroke-linejoin="round"/>`;
const petiole = (pet, L) => (pet > 0 ? `<path d="M0 0L0 ${f(-pet)}" fill="none" stroke="${STEM}" stroke-width="${f(Math.max(0.5, L * 0.025))}" stroke-linecap="round"/>` : '');

/**
 * 画一片叶子，返回 SVG 片段（不带外壳）。
 *   fore   透视：1 是正对画面，越小越朝向观者（变短、变宽）
 *   tone   淡彩的浓度      shade  背光的半边（-1 左，1 右）
 *   wash   'tight' 时颜色严丝合缝地填满轮廓（蕨的小羽片用，省笔墨）
 */
export function leaf(o) {
  const fore = o.fore ?? 1;
  const L = o.L * (0.55 + 0.45 * fore);
  const W = o.W * (1 + 0.3 * (1 - fore));
  const g = leafGeom({ ...o, L, W });
  const teeth = o.teeth ?? 6;
  const toothH = o.toothH ?? 0.16;
  const s = o.shade ?? -1;
  const ink = o.ink ?? 0.62;
  const color = o.color || LEAF_A;
  const tone = o.tone ?? 0.62;
  const seed = o.seed ?? Math.round(L * 131 + W * 17 + 7);
  const R = rng(seed);
  const edge = s < 0 ? g.left : g.right;
  const bandAt = (k) => [...g.mid.map((p, i) => [p[0] + s * g.half(i / g.N, s) * k, p[1]]), ...edge.slice().reverse()];
  const outline = teeth > 0 ? poly(g.outline, true) : smooth(g.right) + smooth(g.left.slice().reverse()).replace(/^M/, 'L') + 'Z';
  const rib = smooth([[0, 0], ...[0.02, 0.25, 0.5, 0.75, 0.96].map((t) => g.spine(t))]);
  const detail = o.detail ?? L >= 14;

  let out = petiole(o.pet, L);
  if (o.wash === 'tight') {
    out += `<path class="lf" d="${outline}" fill="${tint(color, tone)}"/>`;
  } else {
    out += `<path class="lf" d="${outline}" fill="${PAPER}"/>`;
    // 淡彩涂到齿高的一半：齿尖留白，齿间的凹处溢出一点
    const bonus = (t) => (teeth > 0 ? 0.45 * toothH * W * Math.min(1, t * 5) * Math.min(1, (1 - t) * 3.5) : 0);
    const M = 7;
    const ring = [];
    for (let i = 0; i <= M; i++) {
      const t = 0.03 + (0.93 * i) / M;
      const p = g.spine(t);
      ring.push([p[0] + g.half(t, 1) * (0.95 + 0.1 * R()) + bonus(t), p[1]]);
    }
    for (let i = M; i >= 0; i--) {
      const t = 0.03 + (0.93 * i) / M;
      const p = g.spine(t);
      ring.push([p[0] - g.half(t, -1) * (0.95 + 0.1 * R()) - bonus(t), p[1]]);
    }
    out += wash(ring, color, { dx: (R() - 0.5) * L * 0.05, dy: (R() - 0.5) * L * 0.04, amp: L * 0.01, pull: 0, seed: seed + 1, tone });
  }
  // 背光半边罩两层，一层宽一层窄，叠出深浅
  out += `<path d="${poly(bandAt(0.42), true)}" fill="${LEAF_DEEP}" fill-opacity=".15"/>`;
  if (detail) {
    out += `<path d="${poly(bandAt(0.7), true)}" fill="${LEAF_DEEP}" fill-opacity=".14"/>`;
    // 受光面一块没涂匀的浅斑
    const c = g.spine(0.45);
    const hx = g.half(0.45, -s);
    out += `<ellipse cx="${f(c[0] - s * hx * 0.42)}" cy="${f(c[1])}" rx="${f(hx * 0.3)}" ry="${f(L * 0.15)}" fill="${PAPER}" fill-opacity=".22"/>`;
    // 叶尖带一点赭色或红色
    if (o.tinge ?? R() < 0.4) {
      const k = Math.round(g.N * 0.7);
      out += `<path d="${poly([...g.right.slice(k), ...g.left.slice(k, g.N).reverse()], true)}" fill="${R() < 0.6 ? GOLD : RED}" fill-opacity=".2"/>`;
    }
    out += `<path d="${hatch(bandAt(0.42), s < 0 ? 35 : -35, clamp(L / 16, 1.2, 2.4))}" fill="none" stroke="${INK}" stroke-width=".3" stroke-opacity=".4"/>`;
  }
  out += `<path d="${rib}${veinPath(g.veins)}" fill="none" stroke="${INK}" stroke-width=".35" stroke-opacity="${f(ink * 0.9)}" stroke-linecap="round"/>`;
  return out + inkLine(outline, ink);
}

/* ── 掌状裂叶（醋栗、槭那一类） ──────────────────────────────────── */

const POLAR_FROM = -150;
const POLAR_STEP = 2.5;
const POLAR_N = 121;
const aim = (deg) => [Math.sin(rad(deg)), -Math.cos(rad(deg))];

/**
 * 掌状裂叶的几何：几枚裂片从叶基向外辐射，叶的外缘是它们的并集。
 * 并集用极坐标算：从叶基朝每个方向打一条射线，取各裂片上最远的交点。
 * 这样得到的形状对叶基是“星形”的——同一方向上半径更小的点一定在叶子里面，叶脉就按这个放。
 */
export function palmateGeom({ L, lobes = 5, pet = 0, seed = 1 }) {
  const R = rng(seed);
  const spec = lobes >= 5 ? [[-94, 0.5], [-48, 0.8], [0, 1], [48, 0.8], [94, 0.5]] : [[-54, 0.74], [0, 1], [54, 0.74]];
  const base = [0, -pet];
  const shapes = spec.map(([a0, k]) => {
    const a = a0 + (R() - 0.5) * 8;
    const len = L * k * (0.94 + 0.12 * R());
    const g = leafGeom({ L: len, W: len * 0.36, teeth: 0, shape: 0.82, veins: 0 });
    const ca = Math.cos(rad(a));
    const sa = Math.sin(rad(a));
    return { a, pts: g.outline.map(([x, y]) => [x * ca - y * sa, x * sa + y * ca - pet]) };
  });
  const raw = [];
  for (let i = 0; i < POLAR_N; i++) {
    const d = aim(POLAR_FROM + i * POLAR_STEP);
    let best = 0;
    for (const sh of shapes) {
      for (let j = 0; j < sh.pts.length; j++) {
        const p = sh.pts[j];
        const q = sh.pts[(j + 1) % sh.pts.length];
        const ex = q[0] - p[0];
        const ey = q[1] - p[1];
        const den = d[0] * ey - d[1] * ex;
        if (Math.abs(den) < 1e-12) continue;
        const wx = p[0] - base[0];
        const wy = p[1] - base[1];
        const r = (wx * ey - wy * ex) / den;
        const u = (wx * d[1] - wy * d[0]) / den;
        if (r > best && u >= 0 && u <= 1) best = r;
      }
    }
    raw.push(best);
  }
  // 叶缘的小圆齿：半径按下标做锯齿状的起伏，只往外加
  const radius = raw.map((r, i) => r * (1 + 0.05 * ((i % 3) / 3)));
  const at = (i, k = 1) => {
    const d = aim(POLAR_FROM + i * POLAR_STEP);
    return [base[0] + d[0] * radius[i] * k, base[1] + d[1] * radius[i] * k];
  };
  const rAt = (deg) => raw[clamp(Math.round((deg - POLAR_FROM) / POLAR_STEP), 0, POLAR_N - 1)];
  const to = (deg, r) => [base[0] + aim(deg)[0] * r, base[1] + aim(deg)[1] * r];
  const outline = [base];
  for (let i = 0; i < POLAR_N; i++) if (radius[i] > 0) outline.push(at(i));
  const veins = [];
  for (const sh of shapes) {
    const ra = rAt(sh.a);
    veins.push([base, to(sh.a + 2, ra * 0.5), to(sh.a, ra * 0.9)]);
    for (const [fr, spread] of [[0.34, 17], [0.58, 11]]) {
      for (const sgn of [-1, 1]) {
        const m = to(sh.a, ra * fr);
        const e = to(sh.a + sgn * spread, Math.min(0.8 * rAt(sh.a + sgn * spread), ra * (fr + 0.32)));
        veins.push([m, [(m[0] + e[0]) / 2, (m[1] + e[1]) / 2], e]);
      }
    }
  }
  return { base, radius, raw, at, outline, veins };
}

/** 画一片掌状裂叶。参数和 leaf 类似：L 是中裂片的长度。 */
export function palmate(o) {
  const L = o.L;
  const seed = o.seed ?? Math.round(L * 113 + 5);
  const g = palmateGeom({ L, lobes: o.lobes ?? 5, pet: o.pet ?? 0, seed });
  const R = rng(seed + 9);
  const s = o.shade ?? -1;
  const ink = o.ink ?? 0.62;
  const color = o.color || LEAF_A;
  const midI = (POLAR_N - 1) / 2;
  const span = [];
  for (let i = s < 0 ? 0 : midI; i <= (s < 0 ? midI : POLAR_N - 1); i++) if (g.radius[i] > 0) span.push(i);
  const band = [...span.map((i) => g.at(i)), ...span.map((i) => g.at(i, 0.58)).reverse()];
  const ring = [g.base];
  for (let i = 0; i < POLAR_N; i += 4) if (g.radius[i] > 0) ring.push(g.at(i, 0.93 + 0.08 * R()));
  const outline = poly(g.outline, true);
  let out = petiole(o.pet, L);
  out += `<path class="lf" d="${outline}" fill="${PAPER}"/>`;
  out += wash(ring, color, { dx: (R() - 0.5) * L * 0.05, dy: (R() - 0.5) * L * 0.04, amp: L * 0.012, pull: 0, seed: seed + 1, tone: o.tone ?? 0.62 });
  if (band.length > 4) {
    out += `<path d="${poly(band, true)}" fill="${LEAF_DEEP}" fill-opacity=".17"/>`;
    out += `<path d="${hatch(band, s < 0 ? 35 : -35, clamp(L / 14, 1.3, 2.6))}" fill="none" stroke="${INK}" stroke-width=".3" stroke-opacity=".38"/>`;
  }
  out += `<path d="${veinPath(g.veins)}" fill="none" stroke="${INK}" stroke-width=".35" stroke-opacity="${f(ink * 0.9)}" stroke-linecap="round"/>`;
  return out + inkLine(outline, ink);
}

/* ── 茎、果 ───────────────────────────────────────────────────────── */

/** 由粗到细的茎。 */
function stem(p0, p1, p2, p3, w0, w1) {
  const N = 16;
  const a = [];
  const b = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const [x, y, ang] = bez(p0, p1, p2, p3, t);
    const w = (w0 + (w1 - w0) * t) / 2;
    const nx = Math.cos(rad(ang + 90));
    const ny = Math.sin(rad(ang + 90));
    a.push([x + nx * w, y + ny * w]);
    b.push([x - nx * w, y - ny * w]);
  }
  const d = smooth(a) + smooth(b.reverse()).replace(/^M/, 'L') + 'Z';
  return `<path d="${d}" fill="${tint(STEM, 0.78)}" stroke="${INK}" stroke-width=".4" stroke-opacity=".7" stroke-linejoin="round"/>`;
}

/** 一颗浆果：纸底、略微套歪的一团果色、右下的暗弧、左上的高光、底下的萼痕，最后是墨圈。 */
export function berry(x, y, r, color = RED) {
  return (
    `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${PAPER}"/>` +
    `<circle cx="${f(x + r * 0.12)}" cy="${f(y + r * 0.1)}" r="${f(r * 0.93)}" fill="${tint(color, 0.84)}" stroke="${mix(color, INK, 0.35)}" stroke-width=".6" stroke-opacity=".5"/>` +
    `<path d="M${f(x - r * 0.5)} ${f(y + r * 0.45)}A${f(r * 0.72)} ${f(r * 0.72)} 0 0 0 ${f(x + r * 0.62)} ${f(y + r * 0.2)}" fill="none" stroke="${mix(color, INK, 0.45)}" stroke-width=".5" stroke-opacity=".7"/>` +
    `<circle cx="${f(x - r * 0.32)}" cy="${f(y - r * 0.36)}" r="${f(r * 0.26)}" fill="${PAPER}" fill-opacity=".8"/>` +
    `<circle cx="${f(x + r * 0.1)}" cy="${f(y + r * 0.86)}" r="${f(Math.max(0.3, r * 0.14))}" fill="${INK}" fill-opacity=".7"/>` +
    `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="none" stroke="${INK}" stroke-width=".45" stroke-opacity=".8"/>`
  );
}

/**
 * 一串醋栗：从叶腋伸出一小段，然后受重力垂直挂下来；果子互生在果轴两侧，
 * 靠近基部的大，越往下越小，最末一颗挂在轴的尽头。返回 { markup, berries: [[x, y, r]], axis: [[x, y]] }。
 */
export function raceme(x, y, dir, u, seed) {
  const R = rng(seed);
  const m = 6 + Math.floor(R() * 3);
  const phase = R() * 3;
  const axis = [[x, y], [x + dir * u * 3.5, y + u * 1.5]];
  for (let j = 0; j < m; j++) axis.push([x + dir * u * (5.5 + 0.8 * Math.sin(j * 0.9 + phase)), y + u * (5 + j * 4.4)]);
  let markup = `<path d="${smooth(axis)}" fill="none" stroke="${STEM}" stroke-width=".55" stroke-linecap="round"/>`;
  const berries = [];
  for (let j = m - 1; j >= 0; j--) {
    const q = axis[j + 2];
    const last = j === m - 1;
    const r = Math.max(u * 1.6, u * (3.5 - 0.2 * j) * (0.9 + 0.2 * R()));
    const bx = last ? q[0] : q[0] + (j % 2 ? 1 : -1) * u * (3.6 - 0.12 * j);
    const by = last ? q[1] + r : q[1] + u * 1.4;
    berries.push([bx, by, r]);
    if (!last) markup += `<path d="M${f(q[0])} ${f(q[1])}L${f(bx)} ${f(by)}" fill="none" stroke="${STEM}" stroke-width=".45"/>`;
    markup += berry(bx, by, r);
  }
  return { markup, berries, axis };
}

/* ── 枝条 ─────────────────────────────────────────────────────────── */

/**
 * 一根带叶的枝条，根在原点。返回 { markup, nodes, racemes }（后两个给测试用）。
 *   h 高度  spread 叶子能伸多宽  leaves 叶片数  lean 向一侧倾斜（-1~1）
 *   teeth 锯齿数（0 是月桂那样的全缘叶）  palmate 掌状裂叶
 *   fruit: 'currant' 时从下部的叶腋挂出几串红果
 */
export function sprigBuild({ seed = 1, h = 100, spread = 90, leaves = 8, lean = 0, teeth = 6, color = LEAF_A, fruit = '', shape = 0.75, palmate: lobed = false } = {}) {
  const R = rng(seed);
  const bend = (R() - 0.5) * spread * 0.4 + lean * spread * 0.25;
  const p0 = [0, 0];
  const p1 = [-bend * 0.3, -h * 0.38];
  const p2 = [bend * 0.8, -h * 0.66];
  const p3 = [bend, -h * 0.9];
  const maxL = Math.min(h * 0.3, spread * 0.46) * (lobed ? 0.82 : 1);
  const back = [];
  const front = [];
  const nodes = [];
  const n = Math.max(3, leaves);
  for (let i = 0; i < n; i++) {
    const t = (fruit ? 0.3 : 0.12) + ((fruit ? 0.62 : 0.8) * i) / (n - 1);
    const [x, y, ang] = bez(p0, p1, p2, p3, t);
    const side = i % 2 ? 1 : -1;
    const fore = 1 - 0.5 * R() * R();
    const taper = (0.55 + 0.45 * Math.sin(Math.PI * (0.15 + 0.6 * t))) * (1 - 0.45 * t * t);
    const L = maxL * taper * (0.85 + 0.3 * R());
    const rot = ang + 90 - side * (44 + 28 * R());
    const up = R() < 0.22 ? -0.5 : 1; // 多数叶尖向上翘，少数下垂
    const tone = 0.5 + 0.18 * fore;
    const hue = vary(i % 3 === 1 ? LEAF_B : color, R);
    const width = L * (0.32 + 0.1 * R());
    const body = lobed
      ? palmate({ L: L * (0.6 + 0.4 * fore), lobes: L < 15 ? 3 : 5, pet: L * 0.34, color: hue, tone, shade: shadeSide(rot), seed: seed * 31 + i })
      : leaf({ L, W: width, teeth, toothH: 0.14 + 0.08 * R(), curve: side * up * (0.05 + 0.18 * R()), asym: 0.85 + 0.3 * R(), shape, pet: L * 0.12, color: hue, tone, shade: shadeSide(rot), fore, seed: seed * 31 + i });
    nodes.push({ x, y, side });
    (fore < 0.8 ? back : front).push(`<g transform="translate(${f(x)} ${f(y)}) rotate(${f(rot)})">${body}</g>`);
  }
  const tip = bez(p0, p1, p2, p3, 1);
  const bud = `<g transform="translate(${f(tip[0])} ${f(tip[1])}) rotate(${f(tip[2] + 90)})">${leaf({ L: maxL * 0.42, W: maxL * 0.1, teeth: teeth ? 4 : 0, curve: 0.1, color: LEAF_A, tone: 0.5, detail: false, veins: 2, seed: seed + 77 })}</g>`;

  // 果串挂在下部的叶腋，画在茎的后面、前排叶子的后面：垂下来的部分露在叶子下方
  const racemes = [];
  if (fruit === 'currant') {
    for (const i of [0, 1, 3]) {
      if (i >= n - 1) continue;
      const nd = nodes[i];
      racemes.push(raceme(nd.x, nd.y, -nd.side, h / 120, seed * 53 + i));
    }
  }
  const markup = back.join('') + racemes.map((r) => r.markup).join('') + stem(p0, p1, p2, p3, Math.max(1.2, h * 0.022), 0.6) + front.join('') + bud;
  return { markup, nodes, racemes };
}

export const sprigParts = (o) => sprigBuild(o).markup;

/** 蕨的一枚羽叶，根在原点：主轴两侧互生的小羽片，顶端是还没展开的拳卷。 */
export function fernParts({ seed = 7, h = 100, spread = 80, pairs = 12 } = {}) {
  const R = rng(seed);
  const sway = (R() - 0.5) * spread * 0.5;
  const p0 = [0, 0];
  const p1 = [sway * 0.1, -h * 0.34];
  const p2 = [sway * 0.6, -h * 0.7];
  const p3 = [sway, -h * 0.95];
  const maxL = spread * 0.42;
  const out = [];
  for (let i = 0; i < pairs; i++) {
    for (const side of [-1, 1]) {
      const t = 0.07 + (0.88 * (i + (side > 0 ? 0.5 : 0))) / pairs;
      const [x, y, ang] = bez(p0, p1, p2, p3, t);
      const size = maxL * (t < 0.25 ? 0.62 + 1.5 * t : 1 - (t - 0.25) * 1.12) * (0.92 + 0.16 * R());
      const rot = ang + 90 - side * (68 - 22 * t + 6 * R());
      out.push(
        `<g transform="translate(${f(x)} ${f(y)}) rotate(${f(rot)})">` +
          leaf({ L: size, W: size * 0.15, teeth: 5, toothH: 0.34, curve: side * 0.16, shape: 0.6, color: vary(i % 3 ? LEAF_B : LEAF_A, R), tone: 0.6, shade: shadeSide(rot), veins: 0, detail: false, wash: 'tight', ink: 0.55, seed: seed * 17 + i * 2 + (side > 0 ? 1 : 0) }) +
          `</g>`,
      );
    }
  }
  const tip = bez(p0, p1, p2, p3, 1);
  const r0 = spread * 0.05;
  const curl = [];
  for (let k = 0; k <= 30; k++) {
    const th = k * 0.45;
    const r = r0 * (1 - k / 34);
    curl.push([tip[0] + Math.cos(th) * r - r0, tip[1] - Math.sin(th) * r]);
  }
  return stem(p0, p1, p2, p3, Math.max(1.1, h * 0.018), 0.6) + out.join('') + `<path d="${smooth(curl)}" fill="none" stroke="${STEM}" stroke-width=".8" stroke-linecap="round"/>`;
}

/** 一朵花，根在原点：茎、两片叶、一个花苞、一圈花瓣。 */
export function bloomParts({ seed = 3, h = 100, color = GOLD, petals = 0 } = {}) {
  const R = rng(seed);
  const lean = (R() - 0.5) * h * 0.16;
  const p0 = [0, 0];
  const p1 = [h * 0.05, -h * 0.24];
  const p2 = [lean - h * 0.04, -h * 0.46];
  const p3 = [lean, -h * 0.66];
  const n = petals || 5 + Math.floor(R() * 3);
  const PL = h * 0.24;
  const edge = mix(color, INK, 0.4);
  const ring = [];
  for (let i = 0; i < n; i++) {
    const a = (360 / n) * i + R() * 14 - 7;
    const L = PL * (0.88 + 0.22 * R());
    const W = L * (0.34 + 0.08 * R());
    const g = leafGeom({ L, W, teeth: 0, shape: 1.5, curve: (R() - 0.5) * 0.12, veins: 0 });
    const d = smooth(g.right) + smooth(g.left.slice().reverse()).replace(/^M/, 'L') + 'Z';
    const area = [];
    for (let k = 1; k < g.N; k += 2) area.push(g.right[k]);
    for (let k = g.N - 1; k > 0; k -= 2) area.push(g.left[k]);
    ring.push(
      `<g transform="translate(${f(p3[0])} ${f(p3[1])}) rotate(${f(a)})">` +
        `<path d="${d}" fill="${PAPER}"/>` +
        wash(area, color, { dx: (R() - 0.5) * L * 0.07, dy: (R() - 0.5) * L * 0.06, amp: L * 0.012, pull: 0.02, seed: seed * 19 + i, tone: 0.4 + 0.14 * R(), rim: 0.5 }) +
        // 花瓣基部颜色深一些
        `<ellipse cx="0" cy="${f(-L * 0.2)}" rx="${f(W * 0.3)}" ry="${f(L * 0.16)}" fill="${color}" fill-opacity=".22"/>` +
        `<path d="M0 ${f(-L * 0.12)}L0 ${f(-L * 0.8)}M0 ${f(-L * 0.2)}Q${f(W * 0.3)} ${f(-L * 0.5)} ${f(W * 0.42)} ${f(-L * 0.74)}M0 ${f(-L * 0.2)}Q${f(-W * 0.3)} ${f(-L * 0.5)} ${f(-W * 0.42)} ${f(-L * 0.74)}" fill="none" stroke="${edge}" stroke-width=".3" stroke-opacity=".7"/>` +
        `<path d="${d}" fill="none" stroke="${edge}" stroke-width=".5" stroke-linejoin="round"/>` +
        `</g>`,
    );
  }
  const r = PL * 0.2;
  let eye =
    `<circle cx="${f(p3[0])}" cy="${f(p3[1])}" r="${f(r)}" fill="${PAPER}"/>` +
    `<circle cx="${f(p3[0] + r * 0.1)}" cy="${f(p3[1] + r * 0.08)}" r="${f(r * 0.94)}" fill="${tint(GOLD, 0.8)}" stroke="${mix(GOLD, INK, 0.35)}" stroke-width=".5" stroke-opacity=".5"/>` +
    `<circle cx="${f(p3[0])}" cy="${f(p3[1])}" r="${f(r)}" fill="none" stroke="${INK}" stroke-width=".4" stroke-opacity=".7"/>`;
  for (let k = 0; k < 8; k++) eye += `<circle cx="${f(p3[0] + Math.cos(k * 0.785 + 0.3) * r * 0.58)}" cy="${f(p3[1] + Math.sin(k * 0.785 + 0.3) * r * 0.58)}" r="${f(Math.max(0.3, r * 0.14))}" fill="${INK}" fill-opacity=".6"/>`;

  const a1 = bez(p0, p1, p2, p3, 0.24);
  const a2 = bez(p0, p1, p2, p3, 0.46);
  const a3 = bez(p0, p1, p2, p3, 0.62);
  const leafAt = (p, side, L, sd) =>
    `<g transform="translate(${f(p[0])} ${f(p[1])}) rotate(${f(p[2] + 90 - side * 56)})">${leaf({ L, W: L * 0.3, teeth: 6, curve: side * 0.14, color: side > 0 ? LEAF_A : LEAF_B, shade: shadeSide(p[2] + 90 - side * 56), pet: L * 0.08, veins: 4, seed: sd })}</g>`;
  const budRot = a3[2] + 90 + 26;
  const budStalk = `<path d="M${f(a3[0])} ${f(a3[1])}q${f(h * 0.05)} ${f(-h * 0.02)} ${f(h * 0.085)} ${f(-h * 0.085)}" fill="none" stroke="${STEM}" stroke-width=".7" stroke-linecap="round"/>`;
  const bud =
    `<g transform="translate(${f(a3[0] + h * 0.085)} ${f(a3[1] - h * 0.085)}) rotate(${f(budRot)})">` +
    leaf({ L: h * 0.13, W: h * 0.036, teeth: 0, shape: 0.9, color, tone: 0.5, veins: 0, detail: false, seed: seed + 5 }) +
    leaf({ L: h * 0.06, W: h * 0.03, teeth: 0, shape: 0.7, color: LEAF_B, tone: 0.66, veins: 0, detail: false, seed: seed + 6 }) +
    `</g>`;
  return stem(p0, p1, p2, p3, Math.max(1.1, h * 0.02), 0.7) + leafAt(a1, -1, h * 0.26, seed + 1) + leafAt(a2, 1, h * 0.22, seed + 2) + budStalk + bud + ring.join('') + eye;
}

/* 单独成图：根在底边正中 */

export const sprig = (o = {}) => svg('vignette', [-50, -100, 100, 102], sprigParts({ h: 96, spread: 84, ...o }));
export const fern = (o = {}) => svg('vignette', [-50, -100, 100, 102], fernParts({ h: 96, spread: 76, ...o }));
export const bloom = (o = {}) => svg('vignette', [-50, -100, 100, 102], bloomParts({ h: 96, ...o }));
