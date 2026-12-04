// 卷首远景：一座铁与玻璃的温室立在园子里，从左前方的一个高处看过去。
//
// 这一版照着 19 世纪的园林版画来画，而不是图案：
//   · 两点透视：温室是真的立体，近端大、远端小，地面、小径、花坛都按透视收向地平线；
//   · 空气透视：越远越淡、越偏灰蓝，远山几乎和天色化在一起，远处的树只剩剪影；
//   · 光从左前上方来：每团树叶左上亮、右下暗，影子按太阳方向真的投到地上；
//   · 天是一层由深到浅、到地平线泛暖的渲染，云近大远小、上亮下灰，不画太阳的圆盘和光芒；
//   · 小径上有散步的人，给出尺度；右边一棵近树压住画面的边，把人的眼睛引进园子。
// 前景两角的植物标本和蝴蝶是画框外的装饰，不在这个空间里。
//
// 遮挡靠画的先后：先天、远山、远林，再画地面上平铺的东西（草地、小径、花坛、影子），
// 然后是温室后面的树、温室、温室前面的东西（从远到近）。所有不透明，所以不会透出重影；
// 半透明的只有天上的笔触和云、地上的影子、温室的玻璃（玻璃后面是它自己的室内）。
// 这张图在页面上只出现一次，所以可以用带 id 的渐变和裁切，id 都以 vz- 开头。

import { PAPER, INK, LEAF_B, LEAF_C, RED, BLUE, GOLD, VIOLET, f, rng, mix, poly, blob, daub, svg } from '../../src/ui/art/kit.js';
import { camera, SUN, shadowOf, hull } from './space.js';
import { glasshouse } from './glasshouse.js';
import { tree, canopy, palette } from './foliage.js';
import { person } from './figures.js';
import { sprigParts, fernParts, bloomParts } from './plants.js';
import { butterflyParts } from './cabinet.js';

const W = 1200;
const H = 400;
const IN = [13, 13, W - 13, H - 13];

/** 场景的布置（世界坐标，米）。导出给测试用。 */
export function layout() {
  const cam = camera({ x: 0, y: 11, z: 0, focal: 780, cx: 600, cy: 236 });
  const house = { x: 30, z: 150, yaw: 22 };
  const c = Math.cos((house.yaw * Math.PI) / 180);
  const s = Math.sin((house.yaw * Math.PI) / 180);
  /** 温室的局部坐标（u 沿长轴，w 负的是正面）→ 世界坐标 */
  const local = (u, w) => [house.x + u * c - w * s, 0, house.z + u * s + w * c];
  // 门廊前的主路：先直着出来，过了横路以后向左前方拐出画面
  const walk = [local(0, -22.2), local(0, -38), local(-20, -60), local(-70, -95)];
  // 天竺葵的猩红配奶白；天芥菜的紫配蒲包花的黄
  const beds = [{ at: local(17, -45), r: 5.5, ring: ['#c4503c', '#efe4c4'] }, { at: local(-27, -43), r: 4.6, ring: ['#7d5b98', '#dcaa40'] }];
  const behind = [[-46, 32, 21, 'round', 0.35], [-30, 40, 27, 'poplar', 0.4], [-8, 36, 24, 'round', 0.4], [34, 34, 22, 'round', 0.45], [72, 26, 19, 'round', 0.5], [88, 14, 26, 'poplar', 0.5]].map(([u, w, h, kind, far], i) => ({ at: local(u, w), h, kind, far, seed: 300 + i * 7, warm: i % 2 ? 0.4 : -0.3 }));
  const front = [
    { at: [-58, 0, 108], h: 21, kind: 'cedar', far: 0.12, seed: 41, warm: -0.6 },
    { at: [-96, 0, 150], h: 17, kind: 'round', far: 0.3, seed: 43, warm: 0.5 },
    { at: [-122, 0, 128], h: 23, kind: 'poplar', far: 0.25, seed: 47, warm: 0 },
    { at: [44, 0, 62], h: 25, kind: 'round', far: 0, seed: 53, warm: 0.15 },
    ...[[-50, -14], [-36, -14], [30, -14], [47, -14]].map(([u, w], i) => ({ at: local(u, w), h: 3.2, kind: 'bush', far: 0.15, seed: 61 + i, warm: i % 2 ? 0.5 : -0.2 })),
  ];
  const people = [
    { at: bezier(walk, 0.5), dx: -0.7, kind: 'lady', dress: mix(VIOLET, PAPER, 0.8), parasol: mix(RED, PAPER, 0.45), seed: 1 },
    { at: bezier(walk, 0.5), dx: 0.8, kind: 'gent', dress: '#3f4954', flip: true, seed: 2 },
    { at: local(-52, -30), dx: 0, kind: 'lady', dress: mix(BLUE, PAPER, 0.7), parasol: '#f3ead2', flip: true, seed: 3 },
    { at: local(46, -31), dx: 0, kind: 'gent', dress: '#5a4a3c', seed: 4 },
    { at: bezier(walk, 0.82), dx: 0.5, kind: 'lady', dress: mix(RED, PAPER, 0.75), parasol: '', seed: 5 },
  ];
  return { cam, house, local, walk, beds, behind, front, people };
}

function bezier([p0, p1, p2, p3], t) {
  const u = 1 - t;
  const k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return [0, 1, 2].map((i) => k[0] * p0[i] + k[1] * p1[i] + k[2] * p2[i] + k[3] * p3[i]);
}

/** 地面上一条有宽度的带子（小径），中心线是世界坐标的折线。返回屏幕上的左右两边。 */
function ribbon(cam, centre, width) {
  const left = [];
  const right = [];
  for (let i = 0; i < centre.length; i++) {
    const a = centre[Math.max(0, i - 1)];
    const b = centre[Math.min(centre.length - 1, i + 1)];
    const tx = b[0] - a[0];
    const tz = b[2] - a[2];
    const l = Math.hypot(tx, tz) || 1;
    const nx = -tz / l;
    const nz = tx / l;
    const p = centre[i];
    left.push(cam.project([p[0] + (nx * width) / 2, 0, p[2] + (nz * width) / 2]));
    right.push(cam.project([p[0] - (nx * width) / 2, 0, p[2] - (nz * width) / 2]));
  }
  return { left, right };
}

/** 天：由深到浅的渲染、左上的一片亮光、排笔的笔触、近大远小的云、几只飞鸟。 */
function sky(R) {
  let o = `<rect x="${IN[0]}" y="${IN[1]}" width="${IN[2] - IN[0]}" height="${236 - IN[1] + 2}" fill="url(#vz-sky)"/>`;
  o += `<ellipse cx="300" cy="150" rx="340" ry="170" fill="url(#vz-glow)"/>`;
  // 上半天的几笔排笔：只在上面，越往下越淡
  for (let r = 0; r < 5; r++) {
    const y = 30 + r * 26 + (R() - 0.5) * 8;
    let x = 14 + R() * 60;
    while (x < W - 120) {
      const x1 = Math.min(W - 16, x + 300 + R() * 420);
      if (!(x < 520 && y > 90)) o += daub(x, x1, y, 22 + R() * 12, '#7f9fb6', { seed: 900 + r * 17 + Math.round(x), op: 0.16 - r * 0.025, rim: 0.06 });
      x = x1 + 30 + R() * 140;
    }
  }
  // 云（x、云底、宽、高）：上层大而高，越近地平线越小、越扁，排得也越密
  const clouds = [
    [760, 112, 250, 64, 0],
    [1030, 86, 160, 40, -14],
    [500, 78, 160, 34, -27],
    [215, 194, 140, 19, -8],
    [900, 186, 180, 21, -20],
    [430, 209, 110, 11, -3],
    [1100, 206, 100, 10, -11],
    [690, 217, 150, 8, -31],
    [80, 214, 90, 8, -17],
  ];
  for (const [x, y, w, h, delay] of clouds) o += cloud(x, y, w, h, R, delay);
  // 远处的几只鸟
  let birds = '';
  for (const [bx, by, bs] of [[392, 118, 3.2], [408, 109, 2.6], [380, 104, 2.2], [1106, 140, 2], [1118, 134, 1.6]]) {
    birds += `M${f(bx - bs)} ${f(by - bs * 0.3)}Q${f(bx - bs * 0.5)} ${f(by - bs * 0.8)} ${f(bx)} ${f(by)}Q${f(bx + bs * 0.5)} ${f(by - bs * 0.8)} ${f(bx + bs)} ${f(by - bs * 0.3)}`;
  }
  o += `<path d="${birds}" fill="none" stroke="${INK}" stroke-width=".55" stroke-opacity=".6" stroke-linecap="round"/>`;
  // 铜版的天空排线：很淡，只在上半天
  let lines = '';
  for (let i = 0; i < 16; i++) lines += `M${IN[0]} ${f(20 + i * 5.2)}H${IN[2]}`;
  o += `<path d="${lines}" fill="none" stroke="${INK}" stroke-width=".35" stroke-opacity=".07"/>`;
  return o;
}

/**
 * 一朵积云：底是平的（云底那一层的高度一样），上面一团团鼓起来。
 * 先铺一层灰蓝（整朵云），再在上半部向光的一侧盖一层白——不画圆，每一团都是抖过的。
 * y 是云底，w 宽，h 高。
 */
function cloud(x, y, w, h, R, delay) {
  // 低处的云远，只剩扁扁的几抹；高处的近，一团团鼓起来，团与团大面积重叠成一整块
  const low = h < 15;
  const sq = low ? 0.42 : 0.92;
  const puffs = [];
  const n = low ? 3 + Math.round(R() * 2) : Math.max(4, Math.round(w / (h * 0.75)));
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const dome = Math.sin(Math.PI * t);
    const r = (low ? w / n : h) * (low ? 0.75 + 0.3 * R() : 0.4 + 0.36 * dome) * (0.85 + 0.3 * R());
    puffs.push([x - w / 2 + w * t + ((R() - 0.5) * w) / n / 2, y - r * sq * 0.6 - (low ? 0 : dome * h * 0.18 * R()), r]);
  }
  if (!low) for (let i = 0; i < 2; i++) puffs.push([x - w * 0.2 + w * 0.4 * R(), y - h * (0.62 + 0.2 * R()), h * (0.3 + 0.12 * R())]);
  const mass = (dx, dy) =>
    puffs
      .map(([cx, cy, r]) => {
        const pts = [];
        const ph = R() * 6.28;
        for (let i = 0; i < 9; i++) {
          const a = ph + (6.2832 * i) / 9;
          const rr = r * (0.92 + 0.14 * R());
          // 云底压平
          pts.push([cx + dx + Math.cos(a) * rr, Math.min(y + dy + h * 0.03, cy + dy + Math.sin(a) * rr * sq)]);
        }
        return blob(pts);
      })
      .join('');
  // 整块白往左上挪一点：灰只露在背光的下沿和右边
  return (
    `<g class="v-cloud" style="animation-delay:${delay}s">` +
    `<path d="${mass(0, 0)}" fill="#a9b6bf" fill-opacity="${low ? '.35' : '.5'}"/>` +
    `<path d="${mass(-h * 0.1, -h * (low ? 0.22 : 0.16))}" fill="#fdfaf3" fill-opacity="${low ? '.75' : '.9'}"/>` +
    `</g>`
  );
}

/** 远山：两层，几乎化在天色里。 */
function hills(R) {
  let o = '';
  for (const [base, amp, ph, color, op] of [[226, 22, 0.6, '#b9c8cb', 1], [233, 12, 2.2, '#aebfba', 1]]) {
    const pts = [];
    for (let i = 0; i <= 40; i++) {
      const x = IN[0] + ((IN[2] - IN[0]) * i) / 40;
      pts.push([x, base - amp * (0.5 + 0.5 * Math.sin(x * 0.006 + ph)) - amp * 0.35 * Math.sin(x * 0.019 + ph * 3) - R() * 1.5]);
    }
    o += `<path d="${poly(pts)}L${IN[2]} 238L${IN[0]} 238Z" fill="${color}" fill-opacity="${op}" stroke="${mix(color, INK, 0.7)}" stroke-width=".5" stroke-opacity=".25"/>`;
  }
  return o;
}

/** 地平线上的远林：一长串只剩剪影的树冠。 */
function belt(cam, R) {
  const clumps = [];
  for (let x = -300; x < 560; x += 6 + R() * 6) {
    const z = 420 + R() * 160;
    const p = cam.project([x, 0, z]);
    const k = cam.scale(z);
    const h = (11 + R() * 9) * (R() < 0.12 ? 1.5 : 1);
    const tall = h > 17;
    clumps.push({ x: p[0], y: p[1] - h * k * (tall ? 0.55 : 0.48), r: h * k * (tall ? 0.26 : 0.4), sq: tall ? 1.6 : 0.85 });
  }
  const pal = palette(0.82, 0);
  return canopy(clumps, { ...pal, center: [600, 200], size: 400, seed: 77, touch: false });
}

/** 草地：从地平线到近处由灰绿到黄绿；按透视排的几行笔触，近疏远密的淡排线。 */
function lawn(cam, R) {
  let o = `<rect x="${IN[0]}" y="234" width="${IN[2] - IN[0]}" height="${IN[3] - 234}" fill="url(#vz-lawn)"/>`;
  for (let z = 300; z > 50; z /= 1.16) {
    const y = cam.project([0, 0, z])[1];
    const th = Math.max(2, cam.scale(z) * 2.2);
    if (y + th / 2 > IN[3] - 2) break;
    let x = IN[0] + R() * 80;
    while (x < IN[2] - 40) {
      const x1 = Math.min(IN[2], x + 120 + R() * 320);
      o += daub(x, x1, y, th, R() < 0.5 ? LEAF_B : LEAF_C, { seed: Math.round(z * 13 + x), op: 0.1 + 0.08 * R(), rim: 0.06 });
      x = x1 + 20 + R() * 160;
    }
  }
  let lines = '';
  for (let z = 400; z > 52; z /= 1.07) {
    const y = cam.project([0, 0, z])[1];
    let x = IN[0] + R() * 40;
    while (x < IN[2]) {
      const len = 30 + R() * 160;
      lines += `M${f(x)} ${f(y)}H${f(Math.min(IN[2], x + len))}`;
      x += len + 10 + R() * 70;
    }
  }
  o += `<path d="${lines}" fill="none" stroke="${INK}" stroke-width=".35" stroke-opacity=".1"/>`;
  return o;
}

/** 砾石路：一条带子，铺色、几笔深浅、两边的墨线和草边。 */
function path(cam, centre, width, seed) {
  const R = rng(seed);
  const { left, right } = ribbon(cam, centre, width);
  const d = poly([...left, ...right.slice().reverse()], true);
  let o = `<path d="${d}" fill="#e9dcb9"/>`;
  // 车辙一样的两道浅色和几笔深色，顺着路走
  const mid = (t) => left.map((p, i) => [p[0] + (right[i][0] - p[0]) * t, p[1] + (right[i][1] - p[1]) * t]);
  o += `<path d="${poly(mid(0.3))}${poly(mid(0.68))}" fill="none" stroke="#d6c294" stroke-width="1.2" stroke-opacity=".5" stroke-linecap="round"/>`;
  o += `<path d="${poly(left)}${poly(right)}" fill="none" stroke="${INK}" stroke-width=".5" stroke-opacity=".55"/>`;
  // 草边：路边上一排短短的草
  let tufts = '';
  for (const edge of [left, right]) {
    for (let i = 0; i + 1 < edge.length; i++) {
      const [x0, y0] = edge[i];
      const [x1, y1] = edge[i + 1];
      const len = Math.hypot(x1 - x0, y1 - y0);
      const k = Math.max(0.6, (y0 - 236) / 22);
      for (let t = 0; t < len; t += 3 + R() * 4) {
        const x = x0 + ((x1 - x0) * t) / len;
        const y = y0 + ((y1 - y0) * t) / len;
        tufts += `M${f(x)} ${f(y)}l${f((R() - 0.5) * k)} ${f(-k * (0.8 + R()))}`;
      }
    }
  }
  o += `<path d="${tufts}" fill="none" stroke="${mix(LEAF_B, INK, 0.6)}" stroke-width=".45" stroke-opacity=".7"/>`;
  return o;
}

/**
 * 圆花坛（维多利亚式的毯式花坛）：中间微微隆起的一丘深绿，黄杨的矮边，
 * 中间一种花、外圈一种花，花一粒粒按透视排开，向光的一侧点一点亮。
 */
function bed(cam, { at, r, ring }, seed) {
  const R = rng(seed);
  const ellipse = (rad, v) => {
    const pts = [];
    for (let i = 0; i < 36; i++) {
      const a = (Math.PI * 2 * i) / 36;
      pts.push(cam.project([at[0] + Math.cos(a) * rad, v, at[2] + Math.sin(a) * rad]));
    }
    return pts;
  };
  const leaf = mix(LEAF_B, INK, 0.62);
  let o =
    `<path d="${poly(ellipse(r, 0), true)}" fill="${leaf}" stroke="${mix(LEAF_B, INK, 0.4)}" stroke-width="1.3" stroke-linejoin="round"/>` +
    `<path d="${poly(ellipse(r * 0.72, 0.35), true)}" fill="${mix(LEAF_B, INK, 0.75)}"/>`;
  const dots = [];
  for (let i = 0; i < 110; i++) {
    const a = R() * Math.PI * 2;
    const rr = r * Math.sqrt(R()) * 0.9;
    const p = [at[0] + Math.cos(a) * rr, 0.35 * (1 - (rr / r) ** 2) + 0.2, at[2] + Math.sin(a) * rr];
    const q = cam.project(p);
    dots.push({ q, c: rr > r * 0.6 ? ring[1] : ring[0], s: cam.scale(p[2]) * 0.38 });
  }
  dots.sort((a, b) => b.q[2] - a.q[2]);
  // 一朵花是一个零长度、圆头的笔画；按颜色和粗细归成几条路径。受光的那些再点一粒浅的
  const by = new Map();
  const add = (c, w, d) => {
    const key = c + '|' + f(Math.max(0.9, w));
    by.set(key, (by.get(key) || '') + d);
  };
  for (const { q, c, s } of dots) {
    add(c, s, `M${f(q[0])} ${f(q[1])}h.1`);
    if (R() < 0.45) add(mix(c, PAPER, 0.45), s * 0.5, `M${f(q[0] - s * 0.2)} ${f(q[1] - s * 0.22)}h.1`);
  }
  for (const [key, d] of by) {
    const [c, w] = key.split('|');
    o += `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`;
  }
  return o;
}

/** 草地上几片云影：很大、很淡，让草地有明有暗。 */
function cloudShadows(cam) {
  let o = '';
  for (const [x, z, rx, rz] of [[-60, 210, 70, 30], [120, 300, 110, 50], [-10, 95, 26, 9]]) {
    const pts = [];
    for (let i = 0; i < 14; i++) {
      const a = (Math.PI * 2 * i) / 14;
      pts.push(cam.project([x + Math.cos(a) * rx * (0.85 + 0.3 * Math.sin(i * 2.3)), 0, z + Math.sin(a) * rz]));
    }
    o += blob(pts);
  }
  return `<path d="${o}" fill="${mix(LEAF_B, INK, 0.7)}" fill-opacity=".12"/>`;
}

/** 近处的草：画面下沿一丛丛草叶，越往下越高。 */
function grass(R) {
  let d = '';
  for (let i = 0; i < 140; i++) {
    const x = IN[0] + R() * (IN[2] - IN[0]);
    const y = 352 + Math.pow(R(), 0.7) * 34;
    const k = (y - 340) / 16;
    for (let j = 0; j < 3; j++) d += `M${f(x + j * 1.3)} ${f(y)}q${f((R() - 0.3) * 2 * k)} ${f(-2.5 * k)} ${f((R() - 0.2) * 3 * k)} ${f(-(3 + 3 * R()) * k)}`;
  }
  return `<path d="${d}" fill="none" stroke="${mix(LEAF_B, INK, 0.55)}" stroke-width=".5" stroke-opacity=".6" stroke-linecap="round"/>`;
}

const planted = (x, y, rot, delay, parts) => `<g transform="translate(${x} ${y}) rotate(${rot})"><g class="sway" style="animation-delay:${delay}s">${parts}</g></g>`;
const flying = (x, y, rot, k, delay, kind) =>
  `<g transform="translate(${x} ${y})"><g class="flit" style="animation-delay:${delay}s"><g transform="rotate(${rot}) scale(${k})">${butterflyParts({ kind })}</g></g></g>`;

/** 卷首远景。 */
export function vista({ seed = 9 } = {}) {
  const R = rng(seed);
  const L = layout();
  const { cam } = L;

  const defs =
    `<linearGradient id="vz-sky" gradientUnits="userSpaceOnUse" x1="0" y1="${IN[1]}" x2="0" y2="238">` +
    `<stop offset="0" stop-color="#9fb8c8"/><stop offset=".55" stop-color="#cbd9db"/><stop offset=".86" stop-color="#e9e6d6"/><stop offset="1" stop-color="#f1e6cc"/></linearGradient>` +
    `<radialGradient id="vz-glow"><stop offset="0" stop-color="#fffaf0" stop-opacity=".75"/><stop offset=".6" stop-color="#fbf3df" stop-opacity=".25"/><stop offset="1" stop-color="#fbf3df" stop-opacity="0"/></radialGradient>` +
    `<linearGradient id="vz-lawn" gradientUnits="userSpaceOnUse" x1="0" y1="234" x2="0" y2="${IN[3]}">` +
    `<stop offset="0" stop-color="#c3cdac"/><stop offset=".3" stop-color="#b2c38d"/><stop offset="1" stop-color="#a1b878"/></linearGradient>` +
    `<clipPath id="vz-frame"><rect x="${IN[0]}" y="${IN[1]}" width="${IN[2] - IN[0]}" height="${IN[3] - IN[1]}"/></clipPath>`;

  // —— 天和远处
  const skyLayer = sky(R);
  const far = hills(R) + belt(cam, R);

  // —— 地面上平铺的东西
  const walkLine = [];
  for (let i = 0; i <= 28; i++) walkLine.push(bezier(L.walk, i / 28));
  const terrace = [];
  for (let u = -150; u <= 120; u += 10) terrace.push(L.local(u, -30));
  let ground = lawn(cam, R) + cloudShadows(cam) + grass(R) + path(cam, terrace, 5, 31) + path(cam, walkLine, 4.4, 37);
  L.beds.forEach((b, i) => (ground += bed(cam, b, 50 + i)));

  // —— 立着的东西
  const gh = glasshouse(cam, { ...L.house, seed: 5 });
  const behind = L.behind.map((t) => tree(cam, { x: t.at[0], z: t.at[2], h: t.h, kind: t.kind, seed: t.seed, far: t.far, warm: t.warm }));
  const fronts = L.front.map((t) => tree(cam, { x: t.at[0], z: t.at[2], h: t.h, kind: t.kind, seed: t.seed, far: t.far, warm: t.warm }));
  const people = L.people.map((p) => {
    const c = Math.cos(0.4);
    const pos = [p.at[0] + p.dx * c, 0, p.at[2] + p.dx * 0.3];
    const [sx, sy, depth] = cam.project(pos);
    const k = cam.scale(pos[2]);
    const tall = p.kind === 'lady' ? 1.6 : 1.8;
    const top = shadowOf([pos[0], tall, pos[2]], SUN);
    const sh = hull([[pos[0] - 0.3, pos[2]], [pos[0] + 0.3, pos[2]], [top[0] - 0.25, top[2]], [top[0] + 0.25, top[2]]]).map(([gx, gz]) => cam.project([gx, 0, gz]));
    return { markup: person(sx, sy, k, p), shadow: sh, depth };
  });

  // 影子：树和人的深一些，温室的玻璃透光，淡一些
  const shade = (list) => list.map((pts) => blob(pts)).join('');
  ground += `<path d="${shade(gh.shadows)}" fill="#55705e" fill-opacity=".16"/>`;
  ground += `<path d="${shade([...fronts, ...people].map((t) => t.shadow))}" fill="#4a6352" fill-opacity=".3"/>`;

  const near = [...fronts, ...people].sort((a, b) => b.depth - a.depth).map((t) => t.markup).join('');
  const back = behind.sort((a, b) => b.depth - a.depth).map((t) => t.markup).join('');

  // —— 画框和画框外的装饰
  let corners = '';
  for (const [qx, qy, ax, ay] of [[13, 13, 1, 1], [W - 13, 13, -1, 1], [13, H - 13, 1, -1], [W - 13, H - 13, -1, -1]]) corners += `M${qx + ax * 20} ${qy + ay * 5}H${qx + ax * 5}V${qy + ay * 20}`;
  const frame =
    `<rect x="7" y="7" width="${W - 14}" height="${H - 14}" fill="none" stroke="${INK}" stroke-width="1.1" stroke-opacity=".75"/>` +
    `<rect x="13" y="13" width="${W - 26}" height="${H - 26}" fill="none" stroke="${INK}" stroke-width=".4" stroke-opacity=".55"/>` +
    `<path d="${corners}" fill="none" stroke="${INK}" stroke-width=".7" stroke-opacity=".7"/>`;
  const plants =
    planted(190, 392, -13, -2.4, fernParts({ seed: seed + 11, h: 150, spread: 104 })) +
    planted(84, 393, -4, 0, sprigParts({ seed: seed + 3, h: 200, spread: 150, leaves: 7, fruit: 'currant', palmate: true })) +
    planted(264, 391, 6, -4.1, bloomParts({ seed: seed + 15, h: 104, color: GOLD })) +
    planted(1014, 392, 12, -1.2, fernParts({ seed: seed + 21, h: 142, spread: 98 })) +
    planted(1122, 393, 6, -3.3, sprigParts({ seed: seed + 8, h: 184, spread: 140, leaves: 10, teeth: 0, color: LEAF_B, shape: 0.95 })) +
    planted(942, 391, -6, -5.2, bloomParts({ seed: seed + 17, h: 112, color: BLUE }));
  const fly = flying(338, 318, -20, 0.36, 0, 0) + flying(892, 300, 16, 0.32, -7, 1) + flying(560, 352, -8, 0.28, -3.5, 2);

  return svg(
    'vista',
    [0, 0, W, H],
    `<defs>${defs}${gh.defs}</defs>` +
      `<g clip-path="url(#vz-frame)">` +
      `<g class="v-sky">${skyLayer}</g>` +
      `<g class="v-far">${far}${back}</g>` +
      `<g class="v-ground">${ground}</g>` +
      `<g class="v-house">${gh.markup}</g>` +
      `<g class="v-near">${near}</g>` +
      `</g>` +
      frame +
      `<g class="v-plants">${plants}</g><g class="v-fly">${fly}</g>`,
    '园中的铁与玻璃温室，透视远景，前景是植物标本和蝴蝶',
  );
}

