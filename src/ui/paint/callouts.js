// 画框外的标注：图例的每一条写在画框上下的留白里，各用一根竖线引到画里它说的那个地方。
// 读画的人不用在图和图例之间来回对。
//
// 难处是数据一换，山顶、林线、雾、花的位置全都变了，标注不能写死。这里的做法：
//   1. 每条标注先从数据里挑出若干个“可以指的地方”（候选落点），各带一个代价：越能说明问题的地方代价越低；
//   2. 每个落点有几种摆法：字在引线的左边或右边，排成两行（宽）或三行（窄）；
//   3. 同一条留白里的标注互相不能叠，引线不能压住画上已有的字（“最高”“现在”“数据不足”、月份）；
//   4. 在满足 3 的摆法里找总代价最小的一组。
// 这是地图学里的“边界标注”问题（标注排在图框外，用引线连到点上；Bekos 等 2007）加上候选落点可选。
// 点标注的一般问题是 NP 难的（Formann 与 Wagner 1991；Marks 与 Shieber 1991），大图要靠模拟退火之类的办法
// （Christensen、Marks 与 Shieber 1995）。这里一条留白里最多四条标注、每条几十种摆法，直接带剪枝地搜完，
// 得到的就是最优解，而且每次结果都一样。实在摆不下时，从最不要紧的那条开始放弃，放弃的仍会出现在画下面的图例里。
//
// 全部按画面单位（1040 × 506）算，字也随画一起缩放，所以排好的位置在任何宽度的屏幕上都成立。不碰 DOM。
//
// 字号有两档（CALLOUT_SIZES）：画宽的时候用小的那档（sm）；画只有七八百像素宽时，小字缩下来不到 10 像素，
// 换成大的那档（lg）——字大了，一行放得少，留白的高度不变，所以最多折两行，摆不下的条目也会多一些。
// 两档各排各的，页面两份都输出，由样式表按画的宽度挑一份显示。

import { textW, esc } from '../charts.js';
import { labelFlips } from './scroll.js';

/** 画框上、下各留出的一条留白的高度（画面单位）。 */
export const BAND = 62;
const EDGE = 4; // 标注不出画面左右这么多

/**
 * 两档字号。fs 字号，lh 行高，lines 最多折几行，pad 字和引线之间的空，gap 相邻两条标注之间至少隔这么多，
 * one 只排一行时最宽多少；ink 是这一档下画里的字（“最高”“现在”、月份、雾里的字）放大的倍数——
 * 样式表在中等宽度时把它们一起放大，引线要让开的地方也跟着变大。
 */
export const CALLOUT_SIZES = {
  sm: { fs: 12.5, lh: 17, lines: 3, pad: 8, gap: 14, one: 150, ink: 1 },
  lg: { fs: 15.5, lh: 19.5, lines: 2, pad: 9, gap: 16, one: 186, ink: 1.2 },
};
const sizeOf = (size) => CALLOUT_SIZES[size] || CALLOUT_SIZES.sm;

/**
 * 每条标注的话：[加粗的名字, 后面的说明]。oil 是油画模式，plain 是传统图表模式（没有天色这一条）。
 * 说明里的“|”是可以换行的地方（一个词、一个短语的边上）：折行只在这些地方折，不会把词拆开。显示时去掉。
 */
export const CALLOUT_TEXT = {
  oil: {
    hill: ['山顶', '是那一周的 |VDOT 跑力，|越高越强'],
    wood: ['林线', '是心率推算跑力；|露出的山岩|是实跑跑力|高出的部分'],
    fog: ['起雾', '表示这一段|缺少记录，|估不出 |VDOT 跑力'],
    sky: ['天色', '跟着季节走：|夏天暖，|冬天冷'],
    run: ['一朵花', '是一次路跑：|开得越高|跑得越快，|越大|跑得越远，|越红|心率越高'],
    river: ['河', '越宽，|周跑量|（近 8 周平均）|越多'],
  },
  plain: {
    hill: ['粗线', '是那一周的 |VDOT 跑力，|越高越强'],
    wood: ['绿线', '是心率推算跑力；|线上方的色带|是实跑跑力|高出的部分'],
    fog: ['灰底', '表示这一段|缺少记录，|估不出 |VDOT 跑力'],
    run: ['一个圆点', '是一次路跑：|越高|跑得越快，|越大|跑得越远，|越红|心率越高'],
    river: ['蓝色的面积', '越高，|周跑量|（近 8 周平均）|越多'],
  },
};

/** 一条标注连起来的整句话（去掉换行记号），给画下面的图例用。 */
export const calloutSentence = ([term, text]) => [term, text.replace(/\|/g, '')];

/** 两条留白里各放哪几条，按要紧的程度排（摆不下时从后往前放弃）。 */
const ORDER = { top: ['hill', 'wood', 'fog', 'sky'], bottom: ['run', 'river'] };

/**
 * 把“名字 + 说明”折成 n 行：只在说明里标了“|”的地方折，挑最宽的一行最窄的那种折法（几行尽量一样长）。
 * 返回 { lines: [整行的字…], w: 最宽一行的宽度 }；可折的地方不够 n − 1 处时返回 null。
 * 第一行开头的名字由画的时候加粗。fs 是字号。
 */
export function wrapCallout(term, text, n, fs = CALLOUT_SIZES.sm.fs) {
  const parts = text.split('|');
  parts[0] = term + parts[0];
  if (parts.length < n) return null;
  // 加粗的字略宽，给第一行留一点余量
  const width = (s, first) => textW(s, fs) + (first ? (term.length * 0.6 * fs) / CALLOUT_SIZES.sm.fs : 0);
  let best = null;
  const cuts = [];
  const go = (from) => {
    if (cuts.length === n - 1) {
      const at = [0, ...cuts, parts.length];
      const lines = at.slice(1).map((b, k) => parts.slice(at[k], b).join(''));
      const w = Math.max(...lines.map((s, k) => width(s, k === 0)));
      if (!best || w < best.w - 1e-9) best = { lines, w };
      return;
    }
    for (let c = from; c < parts.length; c++) {
      cuts.push(c);
      go(c + 1);
      cuts.pop();
    }
  };
  go(1);
  return best;
}

/** 一条标注的几种排法：两行（宽）、三行（窄，只有小字那档排得下）；话很短时也可以只排一行。行数多的略吃亏。 */
function shapes(term, text, S) {
  const out = [];
  for (let n = 1; n <= S.lines; n++) {
    const s = wrapCallout(term, text, n, S.fs);
    if (!s || (n === 1 && s.w > S.one)) continue;
    out.push({ ...s, cost: n === 3 ? 0.4 : 0 });
  }
  return out;
}

/** 候选落点太密时只留代价低的，彼此至少隔 minGap，最多 max 个。 */
function thin(cands, minGap = 26, max = 8) {
  const kept = [];
  for (const c of cands.slice().sort((a, b) => a.cost - b.cost || a.x - b.x)) {
    if (kept.length >= max) break;
    if (kept.every((k) => Math.abs(k.x - c.x) >= minGap)) kept.push(c);
  }
  return kept;
}

/** 画上已经写着字、引线不能压过去的地方：[x0, x1, y0, y1]。字的大小跟着标注的那一档走（见 CALLOUT_SIZES 的 ink）。 */
export function calloutObstacles(m, size = 'sm') {
  const k = sizeOf(size).ink;
  const rects = [];
  const label = (p, text) => {
    if (!p) return;
    const w = textW(text, 12.5 * k) + 4;
    const end = labelFlips(m, p.x, text);
    const y0 = p.y - 8 - 14 * k;
    rects.push(end ? [p.x - 9 - w, p.x + 6, y0, p.y + 6] : [p.x - 6, p.x + 9 + w, y0, p.y + 6]);
  };
  label(m.best, '最高 00.0');
  label(m.last, '现在 00.0');
  for (const [a, b] of m.fog) if (b - a > 64) rects.push([(a + b) / 2 - 36 * k, (a + b) / 2 + 36 * k, m.fieldTop - 34 - 12 * k, m.fieldTop - 28]);
  for (const t of m.months) {
    const w = t.label.length * 9 * k;
    rects.push([t.x - w / 2 - 2, t.x + w / 2 + 2, m.bottom + 18 - 13 * k, m.bottom + 22]);
  }
  return rects;
}

/**
 * 每条标注在这份数据里可以指的地方：{ key: [{ x, y, ring, cost }] }。没有可指的地方就是空数组。
 * 两档字号指的是同一批地方，只有雾例外：它指在雾里那行字的上面，字大了要再往上让一点。
 */
export function calloutAnchors(m, size = 'sm') {
  const ink = sizeOf(size).ink;
  const inX = (x, pad) => x >= m.left + pad && x <= m.right - pad;
  const sky = m.skyline.flatMap((run) => {
    const top = run.reduce((v, p) => Math.min(v, p[1]), Infinity);
    return run.map(([x, y], k) => ({ x, y, top, len: run.length, end: k === 0 || k === run.length - 1 }));
  });
  const heights = new Map(sky.map((p) => [p.x, p.y]));

  // 山顶：每一段山里最高的地方最好，矮一点的也行；太短的山、贴着画框边的不要
  const hill = sky.filter((p) => inX(p.x, 30)).map((p) => ({ x: p.x, y: p.y, ring: 3.4, cost: (p.y - p.top) / 12 + (p.len < 4 ? 2 : 0) + (p.end ? 1 : 0) }));

  // 林线：挑林线比山顶矮一截的地方（露出的山岩看得清，约 30 个单位最好）；到处都贴着山顶时随便指一处。
  // 每一段山的两头不指：那里山是斜着收进雾里的，林线也跟着塌下去，不代表什么
  const wood = m.front
    .flatMap((run) => run.map(([x, y], k) => ({ x, y, end: k === 0 || k === run.length - 1 })))
    .filter((p) => inX(p.x, 30))
    .map((p) => {
      const gap = p.y - heights.get(p.x);
      return { x: p.x, y: p.y, ring: 3.4, cost: (Number.isFinite(gap) ? Math.min(5, Math.abs(gap - 30) / 6) : 5) + (p.end ? 3 : 0) };
    });

  // 雾：写着“数据不足”的那几段，越宽越好；指在那行字的上面
  const fogs = m.fog.filter(([a, b]) => b - a > 64).sort((p, q) => q[1] - q[0] - (p[1] - p[0]));
  const fog = fogs.map(([a, b], k) => ({ x: (a + b) / 2, y: m.fieldTop - 34 - 14 * ink, ring: 3.4, cost: k }));

  // 天色：天上随便哪儿都行，偏好最暖或最冷的地方（颜色最说明问题）
  const skyPts = [];
  for (let x = m.left + 14; x <= m.right - 14; x += 24) {
    const warm = m.warmth ? m.warmth(x) : 0.5;
    skyPts.push({ x, y: m.top + 22, ring: 3.4, cost: 1 + 2 * (1 - Math.abs(2 * warm - 1)) });
  }

  // 花：大的、周围不挤的、引线往下不穿过别的花的
  const fs = m.flowers.filter((f) => !f.clipped && inX(f.x, 20));
  const rMax = Math.max(0, ...fs.map((f) => f.r));
  // 再长的训练史也只比较最多 128 个实际花位；不为选一条注释做全量两两比较。
  const stride = Math.max(1, Math.ceil(fs.length / 128));
  const run = fs.filter((_, i) => i % stride === 0).map((f) => {
    let crowd = 0;
    let crossed = 0;
    for (const g of m.flowers) {
      if (g === f) continue;
      if (Math.hypot(g.x - f.x, g.y - f.y) < f.r + g.r + 3) crowd++;
      else if (g.y > f.y && Math.abs(g.x - f.x) < g.r + 1.5) crossed++;
    }
    return { x: f.x, y: f.y, ring: f.r + 3, cost: (rMax - f.r) / 2.5 + crowd * 1.5 + crossed * 1.2 };
  });

  // 河：河面宽的地方
  const bank = m.bank.slice(1, -1).filter(([x, y]) => inX(x, 30) && m.bottom - y >= 8);
  const wMax = Math.max(0, ...bank.map(([, y]) => m.bottom - y));
  const river = bank.map(([x, y]) => ({ x, y, ring: 3.4, cost: (wMax - (m.bottom - y)) / 8 }));

  return { hill: thin(hill), wood: thin(wood), fog: thin(fog, 1), sky: thin(skyPts, 40, 12), run: thin(run), river: thin(river) };
}

/** 在一条留白里摆一组标注：带剪枝地搜完所有摆法，返回总代价最小的一组（摆不下返回 null）。 */
function solve(items, gap) {
  let best = null;
  const chosen = [];
  const go = (k, cost) => {
    if (best && cost >= best.cost) return;
    if (k === items.length) {
      best = { cost, picks: chosen.slice() };
      return;
    }
    for (const c of items[k]) {
      if (best && cost + c.cost >= best.cost) break; // 候选按代价排过序，后面的只会更差
      if (chosen.some((o) => c.x0 < o.x1 + gap && o.x0 < c.x1 + gap)) continue;
      chosen.push(c);
      go(k + 1, cost + c.cost);
      chosen.pop();
    }
  };
  go(0, 0);
  return best;
}

const memo = new WeakMap();

/**
 * 排好全部标注。返回 { picks: [{ key, band, x, y, ring, side, x0, x1, lines, term }], dropped: [key] }。
 *   band  'top' | 'bottom'；x、y 是引线指到的那个点；ring 是那里画的小圈的半径；
 *   side  'l' | 'r'，字在引线的哪一边；x0…x1 是字占的横向范围；lines 是折好的每一行。
 * size 是字号的那一档（'sm' / 'lg'）。同一份数据、同一种模式、同一档只算一次。
 */
export function layoutCallouts(m, mode = 'oil', marks = [], size = 'sm') {
  if (!m) return { picks: [], dropped: [] };
  const S = sizeOf(size);
  // 拖到另一周时不要让整幅画的引线来回跳。只把和此刻读数冲突的标注移到图例里。
  if (marks.length) {
    const base = layoutCallouts(m, mode, [], size);
    const dropped = base.dropped.slice();
    const picks = base.picks.filter((p) => {
      const conflict = marks.some((mark) => {
        if (Math.abs(p.x - mark.x) < p.ring + 4) return true;
        const w = textW(mark.label, 13 * S.ink) + 10;
        const end = labelFlips(m, mark.x, mark.label);
        const right = end ? mark.x : mark.x + w + 7;
        const left = end ? mark.x - w - 7 : mark.x;
        return p.x + p.ring >= left && p.x - p.ring <= right && (p.band === 'top' ? p.y + p.ring > mark.y - 8 - 17 * S.ink : p.y - p.ring < mark.y + 4);
      });
      if (conflict) dropped.push(p.key);
      return !conflict;
    });
    return { picks, dropped };
  }
  const cache = memo.get(m) || {};
  const slot = `${mode}/${S === CALLOUT_SIZES.lg ? 'lg' : 'sm'}`;
  if (cache[slot]) return cache[slot];
  const texts = CALLOUT_TEXT[mode] || CALLOUT_TEXT.oil;
  const anchors = calloutAnchors(m, size);
  const blocks = calloutObstacles(m, size);
  const picks = [];
  const dropped = [];
  for (const band of ['top', 'bottom']) {
    const isTop = band === 'top';
    let keys = ORDER[band].filter((k) => texts[k]);
    const options = (key) => {
      const [term, text] = texts[key];
      const out = [];
      const variants = shapes(term, text, S);
      for (const a of anchors[key] || []) {
        // 引线在画里走的那一段，不能压住已有的字
        const y0 = isTop ? 0 : a.y + a.ring;
        const y1 = isTop ? a.y - a.ring : m.H;
        if (blocks.some(([bx0, bx1, by0, by1]) => a.x > bx0 - 2 && a.x < bx1 + 2 && y1 > by0 && y0 < by1)) continue;
        for (const s of variants) {
          for (const side of ['r', 'l']) {
            const x0 = side === 'r' ? a.x : a.x - S.pad - s.w;
            const x1 = side === 'r' ? a.x + S.pad + s.w : a.x;
            if (x0 < EDGE || x1 > m.W - EDGE) continue;
            out.push({ key, band, x: a.x, y: a.y, ring: a.ring, side, x0, x1, lines: s.lines, term, cost: a.cost + s.cost });
          }
        }
      }
      return out.sort((p, q) => p.cost - q.cost || p.x - q.x);
    };
    // 这份数据里根本没有可指的地方的（比如从不起雾），不算放弃，直接不要
    keys = keys.filter((k) => (anchors[k] || []).length);
    // 有可指的地方、但每一处都被画上的字挡住或者放不进画面的，放弃
    const opts = new Map(keys.map((k) => [k, options(k)]));
    for (const k of keys) if (!opts.get(k).length) dropped.push(k);
    keys = keys.filter((k) => opts.get(k).length);
    let got = null;
    while (keys.length && !(got = solve(keys.map((k) => opts.get(k)), S.gap))) dropped.push(keys.pop());
    if (got) picks.push(...got.picks.sort((p, q) => p.x - q.x));
  }
  const out = { picks, dropped };
  cache[slot] = out;
  memo.set(m, cache);
  return out;
}

const r1 = (v) => Math.round(v * 10) / 10;

/**
 * 标注那一层 SVG。它比画高出上下各一条留白（viewBox 从 −BAND 开始），页面上要给画的上下各留出同样比例的空。
 * size 是字号的那一档，写在类名里（scroll-tips sm / scroll-tips lg），样式表靠它挑一份显示；placed 得是同一档排出来的。
 */
export function calloutsSvg(m, mode = 'oil', placed, size = 'sm') {
  const S = sizeOf(size);
  const { fs: FS, lh: LH, pad: PAD } = S;
  const { picks } = placed || layoutCallouts(m, mode, [], size);
  const o = [`<svg class="scroll-tips ${S === CALLOUT_SIZES.lg ? 'lg' : 'sm'}" viewBox="0 ${-BAND} ${m.W} ${m.H + 2 * BAND}" width="100%" preserveAspectRatio="xMidYMid meet" aria-hidden="true">`];
  for (const p of picks) {
    const top = p.band === 'top';
    const n = p.lines.length;
    // 字：上面那条留白里贴着画框往上排，下面那条贴着画框往下排
    const first = top ? -9 - (n - 1) * LH : m.H + 9 + FS * 0.86;
    const outer = top ? first - FS : first + (n - 1) * LH + 5; // 引线在留白里的那一头
    const inner = top ? p.y - p.ring : p.y + p.ring; // 引线在画里的那一头
    const edge = top ? 0 : m.H;
    const tx = p.side === 'r' ? p.x + PAD : p.x - PAD;
    const anchor = p.side === 'r' ? 'start' : 'end';
    const x = r1(p.x);
    o.push(`<g class="tip" data-key="${p.key}">`);
    o.push(`<path class="halo" d="M${x} ${edge}V${r1(inner)}"/><circle class="halo" cx="${x}" cy="${r1(p.y)}" r="${r1(p.ring)}"/>`);
    o.push(`<path class="lead" d="M${x} ${r1(outer)}V${r1(inner)}"/><circle class="ring" cx="${x}" cy="${r1(p.y)}" r="${r1(p.ring)}"/>`);
    o.push(`<text text-anchor="${anchor}">`);
    p.lines.forEach((line, k) => {
      const body = k === 0 ? `<tspan class="term">${esc(p.term)}</tspan>${esc(line.slice(p.term.length))}` : esc(line);
      o.push(`<tspan x="${r1(tx)}" y="${r1(first + k * LH)}">${body}</tspan>`);
    });
    o.push('</text></g>');
  }
  o.push('</svg>');
  return o.join('');
}
