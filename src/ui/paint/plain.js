// 长卷的传统模式：同一份几何（scrollModel 的坐标、同一把把尺），不画成风景，画成三条上下排着的普通图表：
//   上：当前能力（墨色粗线）和有氧估计（绿线），两线之间的色带是实跑成绩高出来的部分；数据不足的那几周是一块灰底
//   中：每次路跑一个圆点——越高配速越快，越大跑得越远，从蓝到红心率从低到高
//   下：近 8 周平均周跑量（面积图）
// 这一层只管画；刻度、月份、游标、可点的周和可点的跑步，都还是 scroll.js 的读数层（叠在它上面），
// 所以两种模式下点哪里、拖哪里、读出来的数都一样。
// 画法和页面上别的图表一致：读数靠不过滤镜的实线，线底下垫一道同色的淡彩。

import { shade, lineOf, pigmentFilter, INK, LEAF, GLASS, VIOLET } from '../charts.js';
import { flowerColor } from './strokes.js';

const r1 = (x) => Math.round(x * 10) / 10;
const pts = (line) => line.map(([x, y]) => `${r1(x)},${r1(y)}`).join(' ');
const hexOf = (c) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

/** 圆点的半径：面积和距离成正比（半径和距离的平方根成正比），10 公里约 5 个单位。 */
export const dotRadius = (flowerR) => 1 + (flowerR - 2.6) * 0.68;

/** 传统模式的那一层 SVG。m 是 scrollModel 的结果。 */
export function plainSvg(m) {
  const { F, left, right, top, bottom, fieldTop } = m;
  const riverTop = bottom - m.riverH;
  const o = [`<svg class="scroll-plain" viewBox="0 0 ${m.W} ${m.H}" width="100%" preserveAspectRatio="xMidYMid meet" aria-hidden="true">`];
  o.push(`<defs>${pigmentFilter('pgplain', m.W, m.H)}<clipPath id="plainclip"><rect x="${F.x}" y="${F.y}" width="${F.w}" height="${F.h}"/></clipPath></defs>`);
  o.push(`<rect class="sheet" x="${F.x}" y="${F.y}" width="${F.w}" height="${F.h}"/>`);
  o.push('<g clip-path="url(#plainclip)">');
  // 数据不足的那几周：上面那条图里一块灰底（“数据不足”几个字在读数层里）
  for (const [a, b] of m.fog) if (b - a > 6) o.push(`<rect class="gap" x="${r1(a)}" y="${top}" width="${r1(b - a)}" height="${fieldTop + 4 - top}"/>`);
  // 网格：横线对着左边的刻度，竖的虚线对着月份；两道实线把三条图分开
  o.push('<g class="grid">');
  for (const v of m.vdot.ticks) o.push(`<line x1="${left}" x2="${right}" y1="${r1(m.vdot.y(v))}" y2="${r1(m.vdot.y(v))}"/>`);
  for (const p of m.pace.ticks) o.push(`<line x1="${left}" x2="${right}" y1="${r1(m.pace.y(p))}" y2="${r1(m.pace.y(p))}"/>`);
  for (const k of m.km.ticks) if (k < m.km.max) o.push(`<line x1="${left}" x2="${right}" y1="${r1(m.km.y(k))}" y2="${r1(m.km.y(k))}"/>`);
  for (const t of m.months) o.push(`<line class="month" x1="${r1(t.x)}" x2="${r1(t.x)}" y1="${top}" y2="${bottom}"/>`);
  o.push(`<line class="sep" x1="${left}" x2="${right}" y1="${fieldTop + 4}" y2="${fieldTop + 4}"/><line class="sep" x1="${left}" x2="${right}" y1="${riverTop - 6}" y2="${riverTop - 6}"/>`);
  o.push('</g>');

  // 淡彩：两条能力线之间的色带、周跑量的面积、每条线底下的色带
  const wash = [];
  m.skyline.forEach((run, i) => {
    const under = m.front[i];
    if (under && under.length === run.length) wash.push(`<polygon points="${pts([...run, ...under.slice().reverse()])}" fill="${VIOLET}"/>`);
  });
  if (m.bank.length) wash.push(`<polygon points="${pts([...m.bank, [right, bottom], [left, bottom]])}" fill="${GLASS}"/>`);
  for (const run of m.front) wash.push(`<polyline points="${pts(run)}" stroke="${LEAF}" stroke-width="5.4"/>`);
  for (const run of m.skyline) wash.push(`<polyline points="${pts(run)}" stroke="${INK}" stroke-width="6.4"/>`);
  if (m.bank.length) wash.push(`<polyline points="${pts(m.bank)}" stroke="${GLASS}" stroke-width="5.6"/>`);
  o.push(`<g class="wash" filter="url(#pgplain)">${wash.join('')}</g>`);

  // 线：周跑量、有氧估计、当前能力（最要紧的最后画，最粗）；每个给得出估计的周在当前能力线上有一个小点
  if (m.bank.length) o.push(`<polyline class="line km" points="${pts(m.bank)}" stroke="${lineOf(GLASS)}" stroke-width="1.6"/>`);
  o.push(`<g class="line aerobic" stroke="${lineOf(LEAF)}" stroke-width="1.5">`);
  for (const run of m.front) o.push(`<polyline points="${pts(run)}"/>`);
  o.push(`</g><g class="line ability" stroke="${INK}" stroke-width="2.3">`);
  for (const run of m.skyline) o.push(`<polyline points="${pts(run)}"/>`);
  o.push(`</g><g class="weekdots" fill="${INK}">`);
  for (const w of m.weeks) o.push(`<circle cx="${r1(w.x)}" cy="${r1(w.y)}" r="1.9"/>`);
  o.push('</g>');

  // 每次路跑一个圆点。大的先画，小的压在上面；慢到压在下沿的（超出配速尺）画成空心
  o.push('<g class="runs">');
  for (const f of m.flowers.slice().sort((a, b) => b.r - a.r)) {
    const c = hexOf(flowerColor(f.heat));
    const r = r1(dotRadius(f.r));
    o.push(f.clipped ? `<circle class="run slow" cx="${r1(f.x)}" cy="${r1(f.y)}" r="${r}" stroke="${c}"/>` : `<circle class="run" cx="${r1(f.x)}" cy="${r1(f.y)}" r="${r}" fill="${c}" stroke="${shade(c, 0.4)}"/>`);
  }
  o.push('</g></g></svg>');
  return o.join('');
}
