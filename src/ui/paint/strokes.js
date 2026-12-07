// 长卷的油画：把 scrollModel 的几何变成一笔一笔的颜料。
// 画法学莫奈在阿让特伊、韦特伊那几年：
//   · 分三遍画。先用大笔把每块地方的颜色铺满（铺底），再用中笔把颜色打碎——并排摆上几种相近又不同的颜色，
//     站远了自己混成一片——最后用小笔在受光的地方点几下亮色。大笔压在下面，小笔浮在上面，画面才有厚度。
//   · 笔触跟着东西的走向：天是横的，山顺着坡，远处的草横扫、近处的草竖挑，水是横的短线。
//   · 山不画到底：山脚化在雾里。数据不足的那几周，整座山都在雾里；有数据的那一段两头各带一截山肩，斜着落进雾里
//     （山肩上没有墨线——那里没有数据）。
//   · 山顶的轮廓是手画的：围着数据那条线上下错开几个单位，有山头、有棱角。准确的线另由墨线给。
//   · 山分两截：林线以下是林子（秋天转金黄，冬天发灰），以上是裸露的山岩，受光的一面是暖的奶白和粉，背光的一面是蓝紫。
//   · 河岸不沿着岸线排一排草。岸是有明有暗的：晒着的地方露出一线浅色的泥沙，背阴的地方是深色的；
//     草只在挑出来的几处长成丛，有高有矮，每一丛朝光的一侧黄绿、背光的一侧蓝绿，在水里留一小片倒影；丛与丛之间是长长的空岸。
//   · 花不画成圆球：像罂粟那样两三瓣颜料拢成一只浅杯，底下一根细茎。
// 这个文件只出“笔触清单”（纯函数，按种子可复现，可在 Node 里测）；真正落到 canvas 上在 brush.js。
//
// 一笔 = [x, y, 方向（弧度）, 长, 宽, r, g, b]。
// 一层 = { name, clip（要裁在里面的多边形，没有就不裁）, strokes }。山和河裁在准确的轮廓里，所以颜料的边正好在墨线底下。

import { rng, clamp } from '../art/kit.js';

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const pal = (list) => list.map(hex);
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** 画布的底色：暖的浅赭，笔触之间会露出来一点。 */
export const GROUND = '#eadfc6';

const SKY = { zenithCold: hex('#93b0d6'), zenithWarm: hex('#6fa6e4'), lowCold: hex('#dcdfec'), lowWarm: hex('#f4e6c8'), cloud: hex('#fbf4e2'), cloudShade: hex('#c9cfe6'), accents: pal(['#f6eedb', '#c7c9ea', '#b9dbe6']), glow: hex('#f8dcc0') };
const HAZE = hex('#e6e2ee');
const ROCK = { lit: hex('#f3dfcc'), mid: hex('#bdb0d8'), shade: hex('#7d86c6'), accents: pal(['#dcc4dc', '#a3b5de', '#ecd2c2']) };
const WOOD = { gold: hex('#efc84e'), goldShade: hex('#d6a040'), bare: hex('#978fa6') };
const BANK = { sand: hex('#e6d39a'), earth: hex('#8a7a56'), dark: hex('#33655a'), lit: pal(['#c9d65e', '#a9c754', '#dcd97a']), mid: pal(['#6da24a', '#5a9a5c', '#7fae4e']), shade: pal(['#2f6f5c', '#356a86', '#2a5c58']), tip: hex('#7a5630'), dry: hex('#c4ad62'), shadow: hex('#2c5f6e') };
const FRONT = { top: hex('#2f8a84'), mid: hex('#62aa8c'), lit: hex('#bcd27a'), shade: hex('#3a6c9c'), accents: pal(['#4f9f6c', '#6f7fc0', '#8ec7a0', '#d6d98a']) };
const FIELD = { far: hex('#d2dea6'), mid: hex('#a8cb68'), near: hex('#78ae44'), sun: hex('#ecdf8e'), cool: hex('#4f9d74'), accents: pal(['#f1e6a0', '#5fa860', '#c9b4e2', '#9fd07a']) };
const RIVER = { far: hex('#9cc4ec'), near: hex('#5b92da'), deep: hex('#356f8e'), refl: pal(['#f6ecd4', '#eecfd0', '#cfdcf4']) };
const MIST = pal(['#efeae0', '#e6e3ef', '#f4efe4', '#e2e8ee']);
const COOL = hex('#3558d2');
const MID = hex('#a652c6');
const HOT = hex('#e8391a');
/**
 * 没有心率的花：藤黄，像田里的毛茛。黄是蓝—紫—红那把尺上没有的颜色（还正好是紫的对色），
 * 一眼看得出“这是另一种花”，不会被读成某个强度；又是实打实的颜料色，不像灰白那样看着像枯了、褪了色。
 */
export const FLOWER_NEUTRAL = hex('#f2bc1b');
/** 毛茛的花心偏赭，罂粟那几种的花心偏紫：前面托着的那一瓣往这个颜色里压一点。 */
const HEART = { hr: [70, 26, 70], none: [150, 78, 12] };

/** 花的颜色：心率从低到高，矢车菊蓝 → 紫 → 罂粟红。heat 不是数（这次跑步没有心率，或只记了一截）时是藤黄。 */
export function flowerColor(heat) {
  if (!Number.isFinite(heat)) return FLOWER_NEUTRAL.slice();
  const t = clamp(heat, 0, 1);
  return t < 0.5 ? lerp(COOL, MID, t * 2) : lerp(MID, HOT, t * 2 - 1);
}

/** 平滑的二维噪声（0…1），云气、田里的明暗、颜色成片地变都靠它。 */
function noise2(seed) {
  const h = (i, j) => {
    let n = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(seed, 1442695041)) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const s = (t) => t * t * (3 - 2 * t);
  return (x, y) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const u = s(x - i);
    const v = s(y - j);
    return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v;
  };
}

/**
 * 画布的底：上色之前先用大笔薄薄刷一遍暖色。笔与笔深浅略有不同，所以空画布不是一块平涂的颜色，
 * 后面的笔触之间露出来的也是它。用自己的一串随机数，不影响别处。
 */
export function groundStrokes(F, seed = 7) {
  const R = rng(seed * 13 + 101);
  const g = hex(GROUND);
  const out = [];
  for (let y = F.y - 8; y <= F.y + F.h + 18; y += 22) {
    for (let x = F.x - 16; x <= F.x + F.w + 40; x += 44) {
      // 深浅只差一点点、方向散开：是薄薄刷了一层底，不是一道道厚颜料
      const d = (R() - 0.5) * 7;
      out.push([x + (R() - 0.5) * 40, y + (R() - 0.5) * 20, -0.35 + (R() - 0.5) * 1.5, 70 + R() * 50, 26 + R() * 12, Math.round(g[0] + d), Math.round(g[1] + d), Math.round(g[2] + d * 1.25)]);
    }
  }
  return out;
}

/** 只刷了底色的空画布（首页用）。和 paintPlan 的第一层是同样的笔触，所以读入以后画是接着这张底往上画的。 */
export function blankPlan(F, seed = 7) {
  return { ground: GROUND, frame: F, layers: [{ name: 'ground', clip: null, strokes: groundStrokes(F, seed) }], bristleSeed: seed * 31 + 5 };
}

/** 把几段折线插到每一列像素上：返回 { y(x), slope(x) }，折线没盖到的列是 NaN。 */
export function columns(lines, left, right) {
  const n = Math.round(right - left) + 1;
  const ys = new Float32Array(n).fill(NaN);
  const sl = new Float32Array(n).fill(0);
  for (const line of lines) {
    for (let k = 0; k + 1 < line.length; k++) {
      const [x0, y0] = line[k];
      const [x1, y1] = line[k + 1];
      if (!(x1 > x0)) continue;
      const s = (y1 - y0) / (x1 - x0);
      for (let i = Math.max(0, Math.ceil(x0 - left)); i <= Math.min(n - 1, Math.floor(x1 - left)); i++) {
        ys[i] = y0 + s * (left + i - x0);
        sl[i] = s;
      }
    }
  }
  const at = (arr) => (x) => arr[clamp(Math.round(x - left), 0, n - 1)];
  return { y: at(ys), slope: at(sl) };
}

/** 画出来的山顶离数据那条线最多错开多少（画面单位）：大的起伏、小的棱角。合起来不超过 CRAG。 */
export const CRAG_BIG = 5;
export const CRAG_FINE = 2;
export const CRAG = CRAG_BIG + CRAG_FINE;

/**
 * 三遍：铺底、打碎、提亮。cell 是撒点的格子，len/wid 是笔的长宽范围，cover 是这一遍盖多少，
 * jitter 是每笔颜色的随机深浅。各处再乘上自己的尺寸系数（草比天碎，水更扁）。
 */
export const PASSES = [
  { cell: [26, 13], len: [34, 56], wid: [13, 19], cover: 1, jitter: 3 },
  { cell: [12, 7], len: [16, 30], wid: [6, 10], cover: 0.78, jitter: 7 },
  { cell: [10, 6.5], len: [7, 14], wid: [2.6, 4.6], cover: 0.2, jitter: 9 },
];

/**
 * 整幅画的笔触。m 是 scrollModel 的结果。返回 { ground, frame, layers, bristleSeed }，层按从后到前的顺序。
 */
export function paintPlan(m, seed = 7) {
  const R = rng(seed);
  const { left, right, top, bottom, fieldTop } = m;
  const cx = (x) => clamp(x, left, right);
  const bk = columns([m.bank], left, right);
  const cloud = noise2(seed + 11);
  const tone = noise2(seed + 29);
  const patch = noise2(seed + 47);
  const base = fieldTop + 8;
  const jit = (c, a) => {
    const d = (R() - 0.5) * 2 * a;
    return [clamp(c[0] + d, 0, 255), clamp(c[1] + d, 0, 255), clamp(c[2] + d * 0.9, 0, 255)];
  };
  const lift = (c, a) => [c[0] + a, c[1] + a, c[2] + a * 0.85];

  /**
   * 给一块地方画三遍。box = [x0, x1, y0, y1]；at(x, y, pass) 返回 { c, ang, spread?, k? } 或 null（不在这块里）。
   * k 是这一处笔的尺寸系数，flat 把笔压扁拉长（水）。一遍之内的笔按随机次序落，免得看出一行一行的格子。
   */
  const fill = (box, at, { size = 1, flat = 1, passes = PASSES } = {}) => {
    const out = [];
    passes.forEach((P, pi) => {
      const sx = P.cell[0] * size * flat;
      const sy = (P.cell[1] * size) / Math.sqrt(flat);
      const list = [];
      for (let y = box[2]; y <= box[3] + sy; y += sy) {
        for (let x = box[0]; x <= box[1] + sx; x += sx) {
          if (R() > P.cover) continue;
          const px = x + (R() - 0.5) * sx * 1.5;
          const py = y + (R() - 0.5) * sy * 1.5;
          const s = at(px, py, pi);
          if (!s) continue;
          // 铺底那一遍不缩小：底色要铺满，不露画布；后两遍才按各处的系数变碎
          const k = size * (pi === 0 ? Math.max(1, s.k ?? 1) : (s.k ?? 1));
          const len = (P.len[0] + R() * (P.len[1] - P.len[0])) * k * flat;
          const wid = ((P.wid[0] + R() * (P.wid[1] - P.wid[0])) * k) / flat;
          const c = jit(s.c, P.jitter);
          list.push([px, py, s.ang + (R() - 0.5) * (s.spread ?? 0.5), len, wid, Math.round(c[0]), Math.round(c[1]), Math.round(c[2])]);
        }
      }
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(R() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
      }
      // 再按横向 52 个单位一段排好（段内还是乱序）：这样一遍是从左往右画过去的，读入以后看得见画是怎么画出来的
      list.sort((p, q) => Math.floor(p[0] / 52) - Math.floor(q[0] / 52));
      out.push(...list);
    });
    return out;
  };

  // ── 天：上冷下暖，夏天整体更暖更亮；大片的云气是奶白的，背光的云底带一点灰紫 ──
  const skyS = fill([left - 10, right + 10, top - 8, base + 4], (x, y, pass) => {
    const w = m.warmth(cx(x));
    const t = clamp((y - top) / (base - top), 0, 1) ** 0.8;
    let c = lerp(lerp(SKY.zenithCold, SKY.zenithWarm, w), lerp(SKY.lowCold, SKY.lowWarm, w), t);
    // 地平线上方一抹暖色（夏天更明显）
    c = lerp(c, SKY.glow, smooth(0.62, 1, t) * 0.3 * (0.4 + 0.6 * w));
    const n = cloud(x / 170, y / 52) * 0.72 + cloud(x / 60 + 9, y / 22 + 4) * 0.28;
    const cl = smooth(0.5, 0.72, n) * (1 - t * 0.35);
    if (cl > 0) c = lerp(c, lerp(SKY.cloud, SKY.cloudShade, smooth(0.45, 0.9, cloud(x / 170, (y - 9) / 52)) * 0.5), cl * 0.9);
    if (pass === 1) {
      // 打碎：成片地偏向几种邻近的颜色，而不是每一笔随机换色
      const p = patch(x / 46, y / 18);
      if (p > 0.6) c = lerp(c, SKY.accents[Math.floor(patch(x / 120 + 3, y / 50) * SKY.accents.length) % SKY.accents.length], (p - 0.6) * 1.2);
    } else if (pass === 2) {
      // 提亮：只在云上点奶白
      if (cl < 0.45) return null;
      c = lift(lerp(c, SKY.cloud, 0.7), 6);
    }
    return { c, ang: (tone(x / 200, y / 80) - 0.5) * 0.5, spread: 0.55 + cl * 0.5 };
  });

  const add = (list, x, y, ang, len, wid, c) => list.push([x, y, ang, len, wid, Math.round(c[0]), Math.round(c[1]), Math.round(c[2])]);

  // ── 山：一段折线一座，山顶的轮廓是当前能力。两头各接一截山肩，斜着落下去，不是一刀切的悬崖 ──
  const shoulder = (line) => {
    const [x0, y0] = line[0];
    const [x1, y1] = line[line.length - 1];
    const l0 = clamp((base - y0) * 0.6, 14, 52);
    const l1 = clamp((base - y1) * 0.6, 14, 52);
    return [[x0 - l0, base + 8], [x0 - l0 * 0.42, y0 + (base - y0) * 0.46], ...line, [x1 + l1 * 0.42, y1 + (base - y1) * 0.46], [x1 + l1, base + 8]];
  };
  // 画出来的山顶不照着数据那条折线一丝不差地走：每隔四个单位取一个点，上下错开一点——
  // 大的起伏（三十来个单位一个，最多 ±CRAG_BIG）是山头，小的（七八个单位一个，最多 ±CRAG_FINE）是岩石的棱角。
  // 所以数据是平的那几周，画出来也不是一张桌面。准确的那条线由读数层的墨线给，墨线不动。
  // 山脚的两个点不动，错开的幅度从山脚往上渐渐放开。
  const cragBig = noise2(seed + 83);
  const cragFine = noise2(seed + 97);
  const crag = (x, k) => (cragBig(x / 30, k * 7.3 + 0.5) - 0.5) * 2 * CRAG_BIG + (cragFine(x / 7.5, k * 3.1 + 0.5) - 0.5) * 2 * CRAG_FINE;
  const roughen = (shape, k) => {
    const last = shape.length - 2;
    const out = [];
    for (let i = 0; i <= last; i++) {
      const [x0, y0] = shape[i];
      const [x1, y1] = shape[i + 1];
      const n = Math.max(1, Math.round((x1 - x0) / 4));
      for (let j = 0; j < n; j++) {
        const t = j / n;
        const w = i === 0 ? t : i === last ? 1 - t : 1;
        const x = x0 + (x1 - x0) * t;
        out.push([x, y0 + (y1 - y0) * t + crag(x, k) * w]);
      }
    }
    out.push(shape[shape.length - 1]);
    return out;
  };
  const smoothShapes = m.skyline.map(shoulder);
  const shapes = smoothShapes.map(roughen);
  // 颜料画到哪里看错开以后的轮廓；坡朝哪边（受光还是背阴、笔往哪边拖）看原来那条平顺的线，不跟着小棱角乱翻
  const top0 = columns(shapes, left - 60, right + 60);
  const lay = columns(smoothShapes, left - 60, right + 60);
  const wood = columns(m.front, left, right);
  // 林线在哪些横向范围里有数据。山上没有林线的地方不画林子：林线是心率推算出来的，没有它就没有林子的高度可言，
  // 画一片出来等于凭空造了一条林线（只有实测成绩撑着的山、心率不够标定的数据都是这样）
  const wooded = m.front.map((run) => [run[0][0], run[run.length - 1][0]]);
  const hasWood = (x) => wooded.some(([a, b]) => x >= a - 1 && x <= b + 1);
  const mountain = (shape, k) => {
    const data = m.skyline[k];
    const d0 = data[0][0];
    const d1 = data[data.length - 1][0];
    const xa = shape[0][0];
    const xb = shape[shape.length - 1][0];
    const ix = (x) => clamp(x, xa, xb);
    let ymin = Infinity;
    for (const [, y] of shape) ymin = Math.min(ymin, y);
    const strokes = fill([xa - 6, xb + 6, ymin - 4, base + 6], (x, y, pass) => {
      const ry = top0.y(ix(x));
      if (!(y >= ry - 2)) return null;
      // 林线：没有数据的山肩上，林子离山顶的距离照着最近的那一头
      const xw = clamp(x, d0, d1);
      const wy = wood.y(xw);
      const ridgeAtEnd = lay.y(xw);
      const line = Number.isFinite(wy) ? ry + Math.max(0, wy - ridgeAtEnd) : ry + 16;
      // 林子的上沿是毛的（几个像素），准确的林线由墨线给
      const forest = hasWood(xw) && y > line + (patch(x / 13, 3.3) - 0.5) * 6;
      const d = clamp((y - ry) / Math.max(30, base - ry), 0, 1);
      const s = lay.slope(ix(x));
      // 山岩一块面一块面地受光：大的明暗跟着坡向（往右升的受光），小的明暗是岩面自己的起伏
      const facet = tone(x / 36, y / 24);
      const lit = clamp(-s * 1.8, -1, 1) * 0.6 + (0.5 - facet) * 1.5 + (forest ? 0 : smooth(26, 0, y - ry) * 0.35);
      let c;
      if (forest) {
        const leaf = m.leaf(cx(x));
        c = lerp(FRONT.top, FRONT.mid, smooth(0, 0.7, d));
        c = lit > 0 ? lerp(c, FRONT.lit, clamp(lit, 0, 1) * 0.75) : lerp(c, FRONT.shade, clamp(-lit, 0, 1) * 0.7);
        // 秋色不是整片一起黄的：一棵一棵地转，先是零星几处，到十一月才连成一片
        const turn = smooth(0.15, 0.6, leaf.gold * 1.5 - patch(x / 22 + 3, y / 16 + 8) * 0.9 + 0.2);
        c = lerp(c, lit > 0 ? WOOD.gold : WOOD.goldShade, turn * 0.85);
        c = lerp(c, WOOD.bare, leaf.bare * 0.5);
        if (pass === 1) {
          const p = patch(x / 30, y / 18);
          if (p > 0.62) c = lerp(c, FRONT.accents[Math.floor(patch(x / 90 + 5, y / 60) * FRONT.accents.length) % FRONT.accents.length], (p - 0.62) * 1.5 * (1 - leaf.gold));
        } else if (pass === 2) {
          if (lit < 0.2) return null;
          c = lift(lerp(c, leaf.gold > 0.5 ? WOOD.gold : FRONT.lit, 0.55), 10);
        }
      } else {
        c = lit > 0 ? lerp(ROCK.mid, ROCK.lit, clamp(lit, 0, 1) * 0.9) : lerp(ROCK.mid, ROCK.shade, clamp(-lit, 0, 1) * 0.85);
        if (pass === 1) {
          const p = patch(x / 30, y / 18);
          if (p > 0.62) c = lerp(c, ROCK.accents[Math.floor(patch(x / 90 + 5, y / 60) * ROCK.accents.length) % ROCK.accents.length], (p - 0.62) * 1.5);
        } else if (pass === 2) {
          if (lit < 0.3) return null;
          c = lift(lerp(c, ROCK.lit, 0.6), 8);
        }
      }
      // 山脚化进雾里
      c = lerp(c, HAZE, smooth(0.62, 1, d) * 0.9);
      // 远山上的笔都顺着岩面斜着拖；林子的笔短一些、碎一些。不往上挑——一挑就成了近处的一排树
      return forest ? { c, ang: Math.atan(s) * 0.4 + 0.95 + (facet - 0.5) * 1.1, spread: 0.6, k: 0.58 } : { c, ang: Math.atan(s) * 0.6 + 0.75 + (facet - 0.5) * 0.8, spread: 0.45, k: 0.85 };
    });
    return { name: 'hill', clip: shape, strokes };
  };
  const hillLayers = shapes.map(mountain);

  // ── 雾：数据不足的那几周，山在雾里。雾在两座山之间最浓，挨着山肩的地方薄，所以山肩还隐约看得见；
  //    有数据的那一段，只在两头有几缕伸进去。横着的长笔，颜色很浅 ──
  const fogTop = top + (base - top) * 0.34;
  const edges = m.skyline.flatMap((line) => [line[0][0], line[line.length - 1][0]]);
  const fogS = fill(
    [left - 10, right + 10, fogTop - 10, base + 2],
    (x, y, pass) => {
      if (pass === 2) return null;
      const inGap = m.fog.some(([a, b]) => x >= a && x <= b);
      const nearEdge = edges.reduce((best, e) => Math.min(best, Math.abs(x - e)), Infinity);
      const depth = smooth(fogTop - 6, fogTop + 46, y + (tone(x / 70, 3) - 0.5) * 30);
      const amount = inGap ? depth * (0.3 + 0.7 * smooth(4, 46, nearEdge)) : smooth(8 + 22 * tone(x / 400 + 5, y / 9), 0, nearEdge) * depth * 0.6;
      if (R() > amount) return null;
      return { c: MIST[Math.floor(patch(x / 80, y / 26) * MIST.length) % MIST.length], ang: 0, spread: 0.2, k: 1.05 };
    },
    { flat: 1.35 },
  );

  // ── 田野：远处淡而平，近处浓而碎；有成片的日光（麦黄）和成片的阴凉（蓝绿） ──
  const fieldS = fill(
    [left - 8, right + 8, fieldTop - 4, bottom + 4],
    (x, y, pass) => {
      const by = bk.y(cx(x));
      if (Number.isFinite(by) && y > by + 4) return null;
      // 和山脚接的地方不齐：草往上蹿一点
      if (y < fieldTop + 6 && R() < 0.5) return null;
      const d = clamp((y - fieldTop) / (bottom - fieldTop), 0, 1);
      let c = d < 0.45 ? lerp(FIELD.far, FIELD.mid, d / 0.45) : lerp(FIELD.mid, FIELD.near, (d - 0.45) / 0.55);
      const n = tone(x / 130, y / 30) * 0.7 + tone(x / 40 + 7, y / 14) * 0.3;
      c = n > 0.5 ? lerp(c, FIELD.sun, smooth(0.5, 0.8, n) * 0.6) : lerp(c, FIELD.cool, smooth(0.5, 0.2, n) * 0.5);
      // 挨着河的那一带是湿地：草深一些、凉一些
      const wet = Number.isFinite(by) ? smooth(20, 2, by - y) : 0;
      c = lerp(c, FIELD.cool, wet * 0.55);
      if (pass === 1) {
        const p = patch(x / 26, y / 12);
        if (p > 0.64) c = lerp(c, FIELD.accents[Math.floor(patch(x / 70 + 2, y / 30) * FIELD.accents.length) % FIELD.accents.length], (p - 0.64) * 1.8);
      } else if (pass === 2) {
        c = lift(lerp(c, n > 0.5 ? FIELD.accents[0] : FIELD.accents[3], 0.55), 8);
      }
      // 远处横扫，近处竖挑
      const up = Math.max(smooth(0.15, 0.75, d), wet);
      return { c, ang: -(Math.PI / 2) * up * (0.75 + 0.25 * tone(x / 50, y / 50)), spread: 0.5 + up * 0.5, k: 0.5 + 0.5 * d };
    },
    { size: 0.8 },
  );

  // ── 河：横着的短笔，蓝里夹着天的倒影；贴着远岸是一道深色 ──
  const riverS = fill(
    [left - 10, right + 10, bottom - m.riverH - 6, bottom + 4],
    (x, y, pass) => {
      const by = bk.y(cx(x));
      if (!Number.isFinite(by) || y < by - 2) return null;
      const d = clamp((y - by) / Math.max(12, bottom - by), 0, 1);
      let c = lerp(RIVER.far, RIVER.near, d);
      if (y - by < 5) c = lerp(c, RIVER.deep, 0.75);
      else if (pass === 1) {
        const p = patch(x / 40, y / 7);
        if (p > 0.6) c = lerp(c, RIVER.refl[Math.floor(patch(x / 100 + 1, y / 16) * RIVER.refl.length) % RIVER.refl.length], (p - 0.6) * (1.2 + m.warmth(cx(x))));
      } else if (pass === 2) {
        if (y - by < 7) return null;
        c = lift(lerp(c, RIVER.refl[0], 0.7), 6);
      }
      return { c, ang: 0, spread: 0.12 };
    },
    { size: 0.62, flat: 1.9 },
  );
  const riverClip = m.bank.length ? [...m.bank.map(([x, y]) => [x, y]), [right + 2, bottom + 2], [left - 2, bottom + 2]] : null;

  // ── 河岸。光从左上来；sunAt(x) 是岸上这一处晒不晒得着（和田里成片的明暗是同一张图，所以岸和田的光是连着的） ──
  const bankS = [];
  const clumps = [];
  if (m.bank.length) {
    const sunAt = (x) => tone(x / 130, (bk.y(cx(x)) - 6) / 30) * 0.7 + tone(x / 40 + 7, (bk.y(cx(x)) - 6) / 14) * 0.3;
    // 岸沿：晒着的地方露出一线泥沙，背阴的地方压一道深色；都是断断续续的短横笔
    for (let x = left + 2; x < right; x += 7 + R() * 9) {
      const by = bk.y(x);
      const sun = sunAt(x);
      if (sun > 0.54 && R() < 0.75) add(bankS, x, by - 1.6, Math.atan(bk.slope(x)) + (R() - 0.5) * 0.15, 9 + R() * 9, 2.2 + R() * 1.2, jit(lerp(BANK.earth, BANK.sand, smooth(0.54, 0.75, sun)), 6));
      else if (sun < 0.44 && R() < 0.6) add(bankS, x, by - 1.2, Math.atan(bk.slope(x)) + (R() - 0.5) * 0.15, 8 + R() * 8, 2.4 + R() * 1.4, jit(BANK.dark, 5));
    }
    // 草的边：岸上的草垂到水面上，把岸线那一刀遮掉。成段地有、成段地没有；颜色跟着田里那一处的明暗走
    for (let x = left + 1; x < right; x += 1.6 + R() * 2.2) {
      const dense = tone(x / 60, 21.5) * 0.65 + tone(x / 17, 4.2) * 0.35;
      if (dense < 0.42 || R() > (dense - 0.42) * 3.4) continue;
      const by = bk.y(x);
      const sun = sunAt(x);
      const h = 5 + R() * 6 + dense * 4;
      const lean = (R() - 0.5) * 0.9 + 0.12;
      const c = sun > 0.5 ? lerp(FIELD.near, FIELD.sun, smooth(0.5, 0.8, sun) * 0.6) : lerp(FIELD.near, FIELD.cool, smooth(0.5, 0.2, sun) * 0.7);
      // 笔的中心在岸线上方一点：三分之一探到水面上
      add(bankS, x + Math.sin(lean) * h * 0.18, by - Math.cos(lean) * h * 0.18, -Math.PI / 2 + lean, h, 1.8 + R() * 1.4, jit(c, 8));
    }
    // 草丛：三两成群——一丛高的带一两丛矮的，群与群之间是长长的空岸
    for (let x = left + 24 + R() * 70; x < right - 24; ) {
      const big = 20 + R() * 16;
      clumps.push({ x, size: big });
      const pick = R();
      if (pick > 0.25) clumps.push({ x: x - (big * 0.42 + 5 + R() * 7), size: big * (0.3 + R() * 0.25) });
      if (pick > 0.6) clumps.push({ x: x + (big * 0.45 + 6 + R() * 10), size: big * (0.38 + R() * 0.3) });
      x += big + 46 + R() * R() * 280;
    }
    clumps.sort((p, q) => p.x - q.x);
    for (const cl of clumps) {
      if (!(cl.x > left + 3 && cl.x < right - 3)) continue;
      const sun = sunAt(cl.x);
      const lit = smooth(0.36, 0.6, sun); // 这一丛晒不晒得着
      const w = cl.size * 0.5 + 4;
      const by0 = bk.y(cl.x);
      const wind = (tone(cl.x / 300, 7.7) - 0.5) * 0.5; // 一阵风里，挨着的几丛往一边倒
      const dark = lerp(BANK.shade[0], BANK.shade[2], R());
      // 底：丛里照不到光的那一团，压在岸线上，略微探到水面
      for (let i = 0; i < 2 + Math.round(cl.size / 12); i++) add(bankS, cl.x + (R() - 0.35) * w * 0.7, by0 - cl.size * (0.1 + R() * 0.18), (R() - 0.5) * 0.5, w * (0.7 + R() * 0.4), cl.size * 0.2 + 2, jit(dark, 5));
      // 身：一把宽叶往上扇开。背光的先画，朝光的压在上面
      const body = [];
      const blades = Math.round(5 + cl.size * 0.5);
      for (let i = 0; i < blades; i++) {
        const u = (i / (blades - 1)) * 2 - 1 + (R() - 0.5) * 0.3; // −1 左（朝光）… 1 右（背光）
        const bx = clamp(cl.x + u * w * 0.5, left, right);
        const by = bk.y(bx);
        const h = cl.size * (1 - 0.55 * u * u) * (0.62 + R() * 0.46);
        const lean = u * 0.5 + wind + (R() - 0.5) * 0.2;
        const g = clamp(u * 0.5 + 0.5 + (R() - 0.5) * 0.4, 0, 1);
        let c = g < 0.45 ? lerp(BANK.lit[Math.floor(R() * 3)], BANK.mid[Math.floor(R() * 3)], g / 0.45) : lerp(BANK.mid[Math.floor(R() * 3)], BANK.shade[Math.floor(R() * 3)], (g - 0.45) / 0.55);
        c = lerp(c, dark, (1 - lit) * 0.5); // 背阴处整丛暗一档
        body.push([u, [bx + Math.sin(lean) * h * 0.5, by - Math.cos(lean) * h * 0.5, -Math.PI / 2 + lean, h, 2.3 + R() * 1.8 + cl.size * 0.04, ...jit(c, 7).map(Math.round)]]);
      }
      body.sort((p, q) => q[0] - p[0]);
      for (const [, st] of body) bankS.push(st);
      // 亮顶：晒着的丛，朝光一侧靠上的地方点几笔暖的黄绿
      if (lit > 0.3) for (let j = 0; j < 2 + Math.round(cl.size / 9); j++) add(bankS, cl.x - w * 0.22 + (R() - 0.5) * w * 0.5, by0 - cl.size * (0.42 + R() * 0.36), -Math.PI / 2 - 0.3 + (R() - 0.5) * 0.5, 5 + R() * 4, 2.2 + R() * 1.2, jit(lift(lerp(BANK.lit[Math.floor(R() * 3)], FIELD.sun, 0.45), 6), 6));
      // 高的丛里挑出几根长叶，有的顶着蒲棒
      if (cl.size > 18) {
        for (let j = 0; j < 2 + Math.floor(R() * 3); j++) {
          const u = R() * 1.4 - 0.7;
          const bx = clamp(cl.x + u * w * 0.35, left, right);
          const h = cl.size * (1.12 + R() * 0.36);
          const lean = u * 0.34 + wind + (R() - 0.5) * 0.1;
          add(bankS, bx + Math.sin(lean) * h * 0.5, bk.y(bx) - Math.cos(lean) * h * 0.5, -Math.PI / 2 + lean, h, 1.3 + R() * 0.5, jit(R() < 0.25 ? BANK.dry : BANK.mid[Math.floor(R() * 3)], 7));
          if (R() < 0.4) add(bankS, bx + Math.sin(lean) * (h - 2.5), bk.y(bx) - Math.cos(lean) * (h - 2.5), -Math.PI / 2 + lean, 5.5, 2.6, jit(BANK.tip, 5));
        }
      }
      // 倒影：整丛在水里的一片暗影，偏在右下（光从左上来）；几笔断续的竖笔
      for (let j = 0; j < 2 + Math.round(cl.size / 7); j++) {
        const rx = clamp(cl.x + (R() - 0.3) * w * 0.8 + cl.size * 0.1, left, right);
        add(riverS, rx, bk.y(rx) + 3 + R() * cl.size * 0.3, Math.PI / 2 - 0.15 + (R() - 0.5) * 0.3, cl.size * (0.2 + R() * 0.2), 2.4 + R() * 1.8, jit(lerp(dark, RIVER.deep, 0.5), 6));
      }
    }
  }

  // ── 花：每次路跑一朵。像田里的罂粟：左右两瓣往外张，前面一瓣横着托住，拢成一只浅杯；底下一根细茎。
  //    不画成圆球，也不点高光——那样像一颗颗眼珠。整朵花宽约 2r，花心在数据给的位置上 ──
  const flowerS = [];
  for (const f of m.flowers.slice().sort((a, b) => a.y - b.y)) {
    const c = flowerColor(f.heat);
    const r = f.r;
    const sway = (R() - 0.5) * 0.5;
    // 茎：从花心往下，略弯
    add(flowerS, f.x + sway * r * 0.9, f.y + r * 1.25, Math.PI / 2 - sway * 0.8, r * 1.9, 1.5, jit(lerp(FIELD.cool, [40, 90, 60], 0.45), 6));
    const tilt = (R() - 0.5) * 0.3;
    // 左瓣朝光，亮一点；右瓣本色；前瓣在下面，暗一点
    add(flowerS, f.x - r * 0.42, f.y - r * 0.16, -Math.PI / 2 - 0.55 + tilt + (R() - 0.5) * 0.2, r * 1.25, r * 0.86, jit(lerp(c, [255, 238, 214], 0.18), 6));
    add(flowerS, f.x + r * 0.42, f.y - r * 0.16, -Math.PI / 2 + 0.55 + tilt + (R() - 0.5) * 0.2, r * 1.25, r * 0.86, jit(c, 6));
    add(flowerS, f.x + (R() - 0.5) * r * 0.1, f.y + r * 0.24, tilt + (R() - 0.5) * 0.2, r * 1.5, r * 0.78, jit(lerp(c, Number.isFinite(f.heat) ? HEART.hr : HEART.none, Number.isFinite(f.heat) ? 0.2 : 0.3), 6));
  }

  return {
    ground: GROUND,
    frame: m.F,
    layers: [
      { name: 'ground', clip: null, strokes: groundStrokes(m.F, seed) },
      { name: 'sky', clip: null, strokes: skyS },
      ...hillLayers,
      { name: 'fog', clip: null, strokes: fogS },
      { name: 'field', clip: null, strokes: fieldS },
      { name: 'river', clip: riverClip, strokes: riverS },
      { name: 'bank', clip: null, strokes: bankS },
      { name: 'flowers', clip: null, strokes: flowerS },
    ],
    // 落笔时每根笔毛的随机数从这里起，和上面排笔触用的是两条独立的序列
    bristleSeed: seed * 31 + 5,
    // 河岸上草丛的位置和大小（给测试看：间隔要不匀，大小要有别）
    clumps,
  };
}
