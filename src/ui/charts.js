// 手写的 SVG 折线图。输出字符串，页面用 innerHTML 放进去；不依赖任何图表库，也能在 Node 里测。

// 手工上色的矿物/植物颜料：松绿、赭红、普鲁士蓝、藤黄、紫罗兰、墨褐、橄榄。
// 色相和明度都拉开，缩小或并列时也分得清。
export const COLORS = ['#2f5d50', '#b0522c', '#3a6ea5', '#c08a1e', '#6b4f8f', '#3b3833', '#8a9a4b'];
export const INK = '#332f28';
export const LEAF = '#2f5d50';
export const MADDER = '#b0522c';
export const GLASS = '#3a6ea5';
export const OCHRE = '#c08a1e';
export const VIOLET = '#6b4f8f';
export const SAGE = '#8a9a4b';
export const FAINT = '#b3a894';

export function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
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
 * 折线图。
 *   width, height, margin
 *   x: { min, max, ticks: [{ v, label }] | number[], format }
 *   y: { min, max, ticks, format, invert（大值在下，给配速用）, label }
 *   series: [{ points: [[x, y]], color, width, dash, label, dots, band: [[x, lo, hi]], gapX（相邻点 x 差超过它就断开）, step }]
 *   vlines: [{ x, color, label }]   hlines: [{ y, color, label, dash }]
 *   dots: [{ x, y, r, color, title, act, data: {} }]  可点击的点（带 data-act）
 *   legend: true
 */
export function lineChart(o) {
  const W = o.width ?? 720;
  const H = o.height ?? 260;
  const M = { top: 14, right: 16, bottom: 28, left: 48, ...(o.margin || {}) };
  const iw = W - M.left - M.right;
  const ih = H - M.top - M.bottom;
  const xs = (x) => M.left + ((x - o.x.min) / (o.x.max - o.x.min || 1)) * iw;
  const yr = (y) => (y - o.y.min) / (o.y.max - o.y.min || 1);
  const ys = (y) => (o.y.invert ? M.top + yr(y) * ih : M.top + ih - yr(y) * ih);
  const fx = o.x.format || ((v) => String(v));
  const fy = o.y.format || ((v) => String(v));
  const xt = (Array.isArray(o.x.ticks) ? o.x.ticks : niceTicks(o.x.min, o.x.max, o.x.ticks || 6)).map((t) => (typeof t === 'object' ? t : { v: t, label: fx(t) }));
  const yt = (Array.isArray(o.y.ticks) ? o.y.ticks : niceTicks(o.y.min, o.y.max, o.y.ticks || 5)).map((t) => (typeof t === 'object' ? t : { v: t, label: fy(t) }));
  const parts = [`<svg class="chart" viewBox="0 0 ${W} ${H}" width="100%" preserveAspectRatio="xMidYMid meet" role="img"${o.title ? ` aria-label="${esc(o.title)}"` : ''}>`];
  parts.push(`<defs><clipPath id="clip${o.id || ''}"><rect x="${M.left}" y="${M.top}" width="${iw}" height="${ih}"/></clipPath></defs>`);
  parts.push('<g class="grid">');
  // 只留横向的极淡细线，纵向不画：像手工描的坐标纸，不要表格感
  for (const t of yt) if (t.v >= Math.min(o.y.min, o.y.max) && t.v <= Math.max(o.y.min, o.y.max)) parts.push(`<line x1="${M.left}" x2="${M.left + iw}" y1="${r1(ys(t.v))}" y2="${r1(ys(t.v))}"/>`);
  parts.push(`<line class="baseline" x1="${M.left}" x2="${M.left + iw}" y1="${M.top + ih}" y2="${M.top + ih}"/>`);
  parts.push('</g><g class="axis">');
  for (const t of yt) if (t.v >= Math.min(o.y.min, o.y.max) && t.v <= Math.max(o.y.min, o.y.max)) parts.push(`<text x="${M.left - 8}" y="${r1(ys(t.v) + 4)}" text-anchor="end">${esc(t.label)}</text>`);
  for (const t of xt) if (t.v >= o.x.min && t.v <= o.x.max) parts.push(`<text x="${r1(xs(t.v))}" y="${H - 10}" text-anchor="middle">${esc(t.label)}</text>`);
  if (o.y.label) parts.push(`<text x="${M.left}" y="${M.top - 6}" text-anchor="start" class="unit">${esc(o.y.label)}</text>`);
  parts.push('</g>');
  parts.push(`<g clip-path="url(#clip${o.id || ''})">`);
  for (const h of o.hlines || []) parts.push(`<line class="ref" x1="${M.left}" x2="${M.left + iw}" y1="${r1(ys(h.y))}" y2="${r1(ys(h.y))}" stroke="${h.color || FAINT}"${h.dash !== false ? ' stroke-dasharray="3 4"' : ''}/>`);
  for (const v of o.vlines || []) parts.push(`<line class="ref" y1="${M.top}" y2="${M.top + ih}" x1="${r1(xs(v.x))}" x2="${r1(xs(v.x))}" stroke="${v.color || FAINT}" stroke-dasharray="2 4"/>`);
  (o.series || []).forEach((s, si) => {
    const color = s.color || COLORS[si % COLORS.length];
    if (s.band && s.band.length) {
      for (const run of splitRuns(s.band, s.gapX)) {
        const top = run.map(([x, lo]) => `${r1(xs(x))},${r1(ys(lo))}`);
        const bottom = run.map(([x, , hi]) => `${r1(xs(x))},${r1(ys(hi))}`).reverse();
        parts.push(`<polygon class="band" points="${[...top, ...bottom].join(' ')}" fill="${color}"/>`);
      }
    }
    const pts = (s.points || []).filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
    for (const run of splitRuns(pts, s.gapX)) {
      if (run.length === 1) {
        parts.push(`<circle cx="${r1(xs(run[0][0]))}" cy="${r1(ys(run[0][1]))}" r="2.2" fill="${color}"/>`);
        continue;
      }
      const coords = [];
      run.forEach(([x, y], k) => {
        if (s.step && k > 0) coords.push(`${r1(xs(x))},${r1(ys(run[k - 1][1]))}`);
        coords.push(`${r1(xs(x))},${r1(ys(y))}`);
      });
      parts.push(`<polyline fill="none" stroke="${color}" stroke-width="${s.width ?? 1.4}" stroke-opacity="${s.opacity ?? 0.9}"${s.dash ? ` stroke-dasharray="${s.dash}"` : ''} points="${coords.join(' ')}"/>`);
    }
    if (s.dots) for (const [x, y] of pts) parts.push(`<circle cx="${r1(xs(x))}" cy="${r1(ys(y))}" r="${s.dots}" fill="${color}"/>`);
  });
  parts.push('</g>');
  for (const d of o.dots || []) {
    if (!Number.isFinite(d.x) || !Number.isFinite(d.y)) continue;
    const data = Object.entries(d.data || {}).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('');
    parts.push(
      `<circle class="dot${d.act ? ' clickable' : ''}${d.cls ? ' ' + d.cls : ''}" cx="${r1(xs(d.x))}" cy="${r1(ys(d.y))}" r="${d.r ?? 3.4}" fill="${d.color || INK}" fill-opacity="0.85"${d.act ? ` data-act="${d.act}"` : ''}${data}>${d.title ? `<title>${esc(d.title)}</title>` : ''}</circle>`,
    );
  }
  parts.push('</svg>');
  if (!o.legend) return parts.join('');
  // 图例放在 SVG 外面用 HTML 排，标签长短不一时能自动换行
  const items = (o.series || []).map((s, si) => ({ label: s.label, color: s.color || COLORS[si % COLORS.length], dash: s.dash })).filter((s) => s.label);
  const legend = items
    .map((it) => `<span><svg width="18" height="8"><line x1="0" x2="18" y1="4" y2="4" stroke="${it.color}" stroke-width="1.6"${it.dash ? ` stroke-dasharray="${it.dash}"` : ''}/></svg>${esc(it.label)}</span>`)
    .join('');
  return `<figure class="chart-wrap"><figcaption class="legend">${legend}</figcaption>${parts.join('')}</figure>`;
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
