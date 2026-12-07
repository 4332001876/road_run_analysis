// 手写的 SVG 折线图。输出字符串，页面用 innerHTML 放进去；不依赖任何图表库，也能在 Node 里测。
//
// 画法学的是 Playfair 那批手工上色的铜版统计图：每条数据线是一道细而实的线（读数靠它，位置不动），
// 底下垫一道同色的淡彩色带（认颜色靠它，边缘是洇开的）。色带有一点抖和颗粒，线没有。

// 数据用的颜料：石绿、朱砂、群青、藤黄、苯胺紫、墨、玫瑰茜红；另有一个孔雀石青单独给跑量用。
// 比装饰画用的颜色更浓，色相和明度都拉开，缩小或并列时也分得清。
export const COLORS = ['#0e7d5a', '#d23c1c', '#2350ba', '#dc9800', '#8b3aa8', '#2b2823', '#dd5f8c'];
export const INK = '#2b2823';
export const LEAF = '#0e7d5a';
export const MADDER = '#d23c1c';
export const GLASS = '#2350ba';
export const OCHRE = '#dc9800';
export const VIOLET = '#8b3aa8';
export const TEAL = '#0d93a4';
export const FAINT = '#a79b85';

export function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

const hex2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
const rgbOf = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

/** 同一种颜料调深一档（往墨色里靠 t）：色块边上积的那道深色、写在纸上的字都用它。 */
export function shade(color, t = 0.35) {
  const c = rgbOf(color);
  const k = rgbOf(INK);
  return '#' + [0, 1, 2].map((i) => hex2(c[i] * (1 - t) + k[i] * t)).join('');
}

const PAPER = '#fbf8f1';
const luminance = (h) => {
  const [r, g, b] = rgbOf(h).map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** 两个颜色的对比度（WCAG 的算法，1 到 21）。 */
export function contrast(a, b = PAPER) {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
/** 把颜料一点点调深，直到在纸上的对比度够 min。本来就够的原样返回。 */
function deepen(color, min) {
  for (let t = 0; t <= 0.9; t += 0.05) if (contrast(shade(color, t)) >= min) return shade(color, t);
  return INK;
}
const memo = new Map();
const once = (key, make) => {
  if (!memo.has(key)) memo.set(key, make());
  return memo.get(key);
};
/** 线用的颜色：在纸上的对比度至少 3（图形够看清的下限）。藤黄这种浅颜料要调深一点才能当线，色带仍用原色。 */
export const lineOf = (color) => once('l' + color, () => deepen(color, 3));
/** 标注用的字色：对比度至少 4.6（小字够读的下限）。 */
export const inkOf = (color) => once('t' + color, () => deepen(color, 4.6));

/** 估一段文字的宽度（图里的单位）：中日韩文字按一个字号宽，其余按 0.55 个。排标注、让位用。 */
export function textW(s, size = 11.5) {
  let w = 0;
  for (const ch of String(s)) w += ch.codePointAt(0) > 0x2e7f ? size : size * 0.55;
  return w;
}

/**
 * 把一组想放在 want 处的标注上下错开，相邻至少隔 gap，整体不出 [lo, hi]，挪动尽量少。
 * 返回和 want 一一对应的新位置。做法是保序回归：挤在一起的标注合成一组，围着它们的平均位置排开。
 */
export function spread(want, gap, lo = -Infinity, hi = Infinity) {
  const idx = want.map((_, i) => i).sort((a, b) => want[a] - want[b]);
  const blocks = [];
  idx.forEach((id, k) => {
    blocks.push({ sum: want[id] - k * gap, n: 1 });
    while (blocks.length > 1 && blocks[blocks.length - 2].sum / blocks[blocks.length - 2].n > blocks[blocks.length - 1].sum / blocks[blocks.length - 1].n) {
      const b = blocks.pop();
      blocks[blocks.length - 1].sum += b.sum;
      blocks[blocks.length - 1].n += b.n;
    }
  });
  const pos = [];
  for (const b of blocks) for (let j = 0; j < b.n; j++) pos.push(b.sum / b.n + pos.length * gap);
  for (let k = pos.length - 1; k >= 0; k--) pos[k] = Math.min(pos[k], k === pos.length - 1 ? hi : pos[k + 1] - gap);
  for (let k = 0; k < pos.length; k++) pos[k] = Math.max(pos[k], k === 0 ? lo : pos[k - 1] + gap);
  const out = new Array(want.length);
  idx.forEach((id, k) => (out[id] = pos[k]));
  return out;
}

/** “好看”的刻度：大约 count 个，步长取 1/2/5×10^k。 */
export function niceTicks(min, max, count = 5) {
  if (!(max > min)) return [min];
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((k) => k * mag).find((s) => s >= raw);
  const out = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) out.push(+v.toFixed(10));
  return out;
}

/** 日期刻度：按月。 */
export function monthTicks(minMs, maxMs, tzOffsetMin = 480) {
  const out = [];
  const d = new Date(minMs + tzOffsetMin * 60e3);
  let y = d.getUTCFullYear();
  let m = d.getUTCMonth() + 1;
  const span = (maxMs - minMs) / 86400e3;
  const every = span > 500 ? 3 : span > 200 ? 2 : 1;
  for (;;) {
    if (m > 11) {
      m -= 12;
      y++;
    }
    const ms = Date.UTC(y, m, 1) - tzOffsetMin * 60e3;
    if (ms > maxMs) break;
    if (ms >= minMs && m % every === 0) out.push({ v: ms, label: m === 0 ? `${y}` : `${m + 1}月` });
    m++;
  }
  return out;
}

const r1 = (x) => Math.round(x * 10) / 10;

/**
 * 淡彩用的滤镜：只加在色带和色块上（数据线本身不过滤镜，位置一丝不动）。三件事：
 *   · 边缘按一张缓慢起伏的噪声抖一两个像素——颜料洇开的边；
 *   · 浓淡跟着同一张噪声缓慢起伏——一笔里颜料有厚有薄；
 *   · 再撒一层细颗粒——颜料沉在纸纹里。
 * 浓淡只落在有颜料的地方，纸不受影响（整张图上压一层柔光的做法会把纸也弄花）。
 */
export function pigmentFilter(id, W, H) {
  return (
    `<filter id="${id}" filterUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}" color-interpolation-filters="sRGB">` +
    '<feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="2" seed="3" result="n"/>' +
    '<feDisplacementMap in="SourceGraphic" in2="n" scale="3.2" xChannelSelector="R" yChannelSelector="G" result="d"/>' +
    '<feColorMatrix in="n" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1.5 0 0.28" result="na"/>' +
    '<feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="8" result="g"/>' +
    '<feColorMatrix in="g" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -1.5 1.52" result="ga"/>' +
    '<feComposite in="ga" in2="na" operator="in" result="m"/>' +
    '<feComposite in="d" in2="m" operator="in"/>' +
    '</filter>'
  );
}

/** 图例里的一小段线样。 */
export function swatch(color, dash) {
  return `<svg width="22" height="10" aria-hidden="true"><line x1="1" x2="21" y1="5" y2="5" stroke="${color}" stroke-width="5" stroke-opacity=".3" stroke-linecap="round"/><line x1="1" x2="21" y1="5" y2="5" stroke="${lineOf(color)}" stroke-width="1.8"${dash ? ` stroke-dasharray="${dash}"` : ''}/></svg>`;
}

/** 一个数据点：外面一圈纸色（挨在一起的点各自分明），里面是颜料，边上积一道深色。 */
export function dotMark(cx, cy, r, color, { cls = '', act = '', data = {}, title = '', hollow = false } = {}) {
  const attrs = Object.entries(data).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('');
  return (
    `<circle class="halo" cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(r + 1.3)}"/>` +
    `<circle class="dot${act ? ' clickable' : ''}${cls ? ' ' + cls : ''}" cx="${r1(cx)}" cy="${r1(cy)}" r="${r}" fill="${hollow ? 'none' : color}" stroke="${hollow ? color : shade(color, 0.42)}"${hollow ? ' stroke-width="1.5"' : ''}${act ? ` data-act="${act}"` : ''}${attrs}>${title ? `<title>${esc(title)}</title>` : ''}</circle>`
  );
}

/**
 * 折线图。
 *   width, height, margin
 *   x: { min, max, ticks: [{ v, label }] | number[], format }
 *   y: { min, max, ticks, format, invert（大值在下，给配速用）, label }
 *   series: [{ points: [[x, y]], color, width, dash, label, dots, band: [[x, lo, hi]], gapX（相邻点 x 差超过它就断开）, step,
 *              wash: false（不垫色带，给只当参照的线） }]
 *   vlines: [{ x, color, label }]   hlines: [{ y, color, label, dash }]
 *   dots: [{ x, y, r, color, title, act, data: {} }]  可点击的点（带 data-act）
 *   endLabels: true   把名字直接写在每条线的末端（右边留白里），不用图例来回对
 *   key: 'se'|'sw'|'ne'|'nw'  线的末端挤在一处时改用图框里的小图例，放在指定的一角
 *   legend: true      图例（放在图上方）
 *   caption           图下的一行说明
 */
export function lineChart(o) {
  const W = o.width ?? 960;
  const H = o.height ?? 320;
  const M = { top: 22, right: 16, bottom: 28, left: 46, ...(o.margin || {}) };
  const named = (o.series || []).map((s, si) => ({ ...s, color: s.color || COLORS[si % COLORS.length] }));
  if (o.endLabels) M.right = Math.max(M.right, 20 + Math.max(0, ...named.filter((s) => s.label).map((s) => textW(s.label, 12))));
  const iw = W - M.left - M.right;
  const ih = H - M.top - M.bottom;
  const xs = (x) => M.left + ((x - o.x.min) / (o.x.max - o.x.min || 1)) * iw;
  const yr = (y) => (y - o.y.min) / (o.y.max - o.y.min || 1);
  const ys = (y) => (o.y.invert ? M.top + yr(y) * ih : M.top + ih - yr(y) * ih);
  const fx = o.x.format || ((v) => String(v));
  const fy = o.y.format || ((v) => String(v));
  const xt = (Array.isArray(o.x.ticks) ? o.x.ticks : niceTicks(o.x.min, o.x.max, o.x.ticks || 6)).map((t) => (typeof t === 'object' ? t : { v: t, label: fx(t) }));
  const yt = (Array.isArray(o.y.ticks) ? o.y.ticks : niceTicks(o.y.min, o.y.max, o.y.ticks || 5)).map((t) => (typeof t === 'object' ? t : { v: t, label: fy(t) }));
  const id = o.id || '';
  const parts = [`<svg class="chart" viewBox="0 0 ${W} ${H}" width="100%" preserveAspectRatio="xMidYMid meet" role="img"${o.title ? ` aria-label="${esc(o.title)}"` : ''}>`];
  parts.push(`<defs><clipPath id="clip${id}"><rect x="${M.left}" y="${M.top}" width="${iw}" height="${ih}"/></clipPath>${pigmentFilter('pg' + id, W, H)}</defs>`);
  parts.push('<g class="grid">');
  // 只留横向的极淡细线，纵向不画：像手工描的坐标纸，不要表格感
  for (const t of yt) if (t.v >= Math.min(o.y.min, o.y.max) && t.v <= Math.max(o.y.min, o.y.max)) parts.push(`<line x1="${M.left}" x2="${M.left + iw}" y1="${r1(ys(t.v))}" y2="${r1(ys(t.v))}"/>`);
  parts.push(`<line class="baseline" x1="${M.left}" x2="${M.left + iw}" y1="${M.top + ih}" y2="${M.top + ih}"/>`);
  parts.push('</g><g class="axis">');
  for (const t of yt) if (t.v >= Math.min(o.y.min, o.y.max) && t.v <= Math.max(o.y.min, o.y.max)) parts.push(`<text x="${M.left - 8}" y="${r1(ys(t.v) + 4)}" text-anchor="end">${esc(t.label)}</text>`);
  // 横轴的刻度字挤在一起时隔一个跳一个，宁可少标也不叠（刻度可能是从右往左给的，先按位置排好）。
  // 横轴有名字时，名字写在左下角（紧挨着图框左端的外面）：离左端太近的刻度字会和它粘在一起，不标
  let free = o.x.label ? M.left + 4 : -Infinity;
  for (const t of xt.filter((t) => t.v >= o.x.min && t.v <= o.x.max).sort((a, b) => a.v - b.v)) {
    const half = textW(t.label) / 2 + 3;
    const cx = xs(t.v);
    if (cx - half < free) continue;
    free = cx + half;
    parts.push(`<text x="${r1(cx)}" y="${H - 9}" text-anchor="middle">${esc(t.label)}</text>`);
  }
  if (o.y.label) parts.push(`<text x="${M.left}" y="${M.top - 9}" text-anchor="start" class="unit">${esc(o.y.label)}</text>`);
  // 横轴量的名字（两三个字）放在左下角的空格里：纵轴刻度的下面、横轴刻度的左边
  if (o.x.label) parts.push(`<text x="${M.left - 8}" y="${H - 9}" text-anchor="end" class="unit">${esc(o.x.label)}</text>`);
  parts.push('</g>');
  parts.push(`<g clip-path="url(#clip${id})">`);
  for (const h of o.hlines || []) parts.push(`<line class="ref" x1="${M.left}" x2="${M.left + iw}" y1="${r1(ys(h.y))}" y2="${r1(ys(h.y))}" stroke="${h.color || FAINT}"${h.dash !== false ? ' stroke-dasharray="3 4"' : ''}/>`);
  for (const v of o.vlines || []) parts.push(`<line class="ref" y1="${M.top}" y2="${M.top + ih}" x1="${r1(xs(v.x))}" x2="${r1(xs(v.x))}" stroke="${v.color || FAINT}" stroke-dasharray="2 4"/>`);
  // 先铺所有的淡彩（色块、线底下的色带），再画所有的线：后一条的色带不会盖到前一条的线上
  const washes = [];
  const lines = [];
  const tags = [];
  for (const s of named) {
    const color = s.color;
    const w = s.width ?? 1.7;
    if (s.band && s.band.length) {
      for (const run of splitRuns(s.band, s.gapX)) {
        const top = run.map(([x, lo]) => `${r1(xs(x))},${r1(ys(lo))}`);
        const bottom = run.map(([x, , hi]) => `${r1(xs(x))},${r1(ys(hi))}`).reverse();
        washes.push(`<polygon class="band" points="${[...top, ...bottom].join(' ')}" fill="${color}" stroke="${shade(color, 0.2)}"/>`);
      }
    }
    const pts = (s.points || []).filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
    for (const run of splitRuns(pts, s.gapX)) {
      if (run.length === 1) {
        lines.push(`<circle cx="${r1(xs(run[0][0]))}" cy="${r1(ys(run[0][1]))}" r="${r1(w + 0.9)}" fill="${lineOf(color)}"/>`);
        continue;
      }
      const coords = [];
      run.forEach(([x, y], k) => {
        if (s.step && k > 0) coords.push(`${r1(xs(x))},${r1(ys(run[k - 1][1]))}`);
        coords.push(`${r1(xs(x))},${r1(ys(y))}`);
      });
      const at = coords.join(' ');
      if (!s.dash && s.wash !== false) washes.push(`<polyline stroke="${color}" stroke-width="${r1(w + 4.2)}" points="${at}"/>`);
      lines.push(`<polyline fill="none" stroke="${lineOf(color)}" stroke-width="${w}" stroke-opacity="${s.opacity ?? 0.96}"${s.dash ? ` stroke-dasharray="${s.dash}"` : ''} points="${at}"/>`);
    }
    if (s.dots) for (const [x, y] of pts) lines.push(`<circle cx="${r1(xs(x))}" cy="${r1(ys(y))}" r="${s.dots}" fill="${lineOf(color)}"/>`);
    if (o.endLabels && s.label && pts.length) {
      const [x, y] = pts[pts.length - 1];
      tags.push({ label: s.label, color, dash: s.dash, ax: xs(x), ay: ys(y) });
    }
  }
  if (washes.length) parts.push(`<g class="wash" filter="url(#pg${id})">${washes.join('')}</g>`);
  parts.push(lines.join(''), '</g>');
  for (const d of o.dots || []) {
    if (!Number.isFinite(d.x) || !Number.isFinite(d.y)) continue;
    parts.push(dotMark(xs(d.x), ys(d.y), d.r ?? 3.4, d.color || INK, d));
  }
  if (tags.length) {
    // 名字写在线的末端。末端挤在一起的，名字上下错开，再用一根细线牵回去
    const at = spread(tags.map((t) => t.ay), 14.5, M.top + 4, M.top + ih - 2);
    const lx = M.left + iw + 11;
    parts.push('<g class="tags">');
    tags.forEach((t, k) => {
      const y = at[k];
      if (t.ax < lx - 16 || Math.abs(y - t.ay) > 2.5) parts.push(`<line x1="${r1(t.ax + 4)}" y1="${r1(t.ay)}" x2="${r1(lx - 4)}" y2="${r1(y)}" stroke="${lineOf(t.color)}"${t.dash ? ' stroke-dasharray="2 3"' : ''}/>`);
      parts.push(`<text class="endlabel" x="${r1(lx)}" y="${r1(y + 4)}" fill="${inkOf(t.color)}">${esc(t.label)}</text>`);
    });
    parts.push('</g>');
  }
  if (o.key) {
    // 图里的小图例：线的末端挤在一处、没法逐条标注时用。放在图框里空着的一角，按 series 的顺序从上往下排
    const items = named.filter((s) => s.label);
    const kw = 34 + Math.max(0, ...items.map((s) => textW(s.label, 12)));
    const kh = items.length * 17 + 6;
    const kx = o.key.includes('w') ? M.left + 12 : M.left + iw - kw - 6;
    const ky = o.key.includes('n') ? M.top + 6 : M.top + ih - kh - 8;
    parts.push(`<g class="key"><rect x="${r1(kx - 6)}" y="${r1(ky - 3)}" width="${r1(kw + 10)}" height="${kh + 4}"/>`);
    items.forEach((s, k) => {
      const y = ky + 11 + k * 17;
      if (!s.dash && s.wash !== false) parts.push(`<line class="kw" x1="${r1(kx)}" x2="${r1(kx + 24)}" y1="${y}" y2="${y}" stroke="${s.color}"/>`);
      parts.push(`<line x1="${r1(kx)}" x2="${r1(kx + 24)}" y1="${y}" y2="${y}" stroke="${lineOf(s.color)}" stroke-width="${s.width ?? 1.7}"${s.dash ? ` stroke-dasharray="${s.dash}"` : ''}/>`);
      parts.push(`<text class="endlabel" x="${r1(kx + 31)}" y="${y + 4}" fill="${inkOf(s.color)}">${esc(s.label)}</text>`);
    });
    parts.push('</g>');
  }
  parts.push('</svg>');
  // 图例放在 SVG 外面用 HTML 排，标签长短不一时能自动换行
  let legend = '';
  if (o.legend) {
    const items = named.filter((s) => s.label);
    legend = `<figcaption class="legend">${items.map((it) => `<span>${swatch(it.color, it.dash)}${esc(it.label)}</span>`).join('')}</figcaption>`;
  }
  return `<figure class="chart-wrap${W > 700 ? ' wide' : ''}">${legend}${parts.join('')}${o.caption ? `<p class="caption">${esc(o.caption)}</p>` : ''}</figure>`;
}

/** 配速轴（秒/公里）的刻度：步长取 10/15/20/30 秒或 1/2/5 分钟，大约 count 个。 */
export function paceTicks(min, max, count = 5) {
  const step = [10, 15, 20, 30, 60, 120, 300].find((s) => (max - min) / s <= count) || 600;
  const out = [];
  for (let v = Math.ceil(min / step) * step; v <= max; v += step) out.push(v);
  return out;
}

/** 按 x 间隔把点序列切成连续的几段。 */
function splitRuns(pts, gapX) {
  if (!gapX) return pts.length ? [pts] : [];
  const out = [];
  let cur = [];
  for (const p of pts) {
    if (cur.length && p[0] - cur[cur.length - 1][0] > gapX) {
      out.push(cur);
      cur = [];
    }
    cur.push(p);
  }
  if (cur.length) out.push(cur);
  return out;
}

/** 取一组数的 [min, max]，留一点边距。 */
export function extent(values, pad = 0.05) {
  const v = values.filter(Number.isFinite);
  if (!v.length) return [0, 1];
  let lo = Math.min(...v);
  let hi = Math.max(...v);
  if (lo === hi) (lo -= 1), (hi += 1);
  const d = (hi - lo) * pad;
  return [lo - d, hi + d];
}
