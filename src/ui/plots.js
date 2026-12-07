// 两张专门的图：
//   abilityChart  各距离的预测配速和训练里实际跑出过的最快段落，画在同一根配速轴上；
//   strideStrip   几秒钟里脚落在哪里——慢跑和快跑各一串脚印，间距按步幅画。
// 都输出字符串，不碰 DOM。

import { esc, shade, inkOf, lineOf, textW, paceTicks, extent, pigmentFilter, dotMark, swatch, INK, OCHRE, GLASS } from './charts.js';
import { pace, duration, effortName, fixed } from '../core/format.js';
import { stridePlan } from '../core/form.js';
import { blob } from './art/kit.js';

const r1 = (x) => Math.round(x * 10) / 10;
const paceFmt = (s) => {
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.round(s - m * 60)).padStart(2, '0')}`;
};

/** 横轴上的距离名：整公里不带小数（“15 km”，不是“15.0 km”）。 */
const tickName = (m) => ({ 1609.344: '1 英里', 21097.5: '半马', 42195: '全马' })[m] || (m >= 1000 ? `${+(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`);

/**
 * 能力曲线。data 来自 core/report.js 的 abilityCurve。
 * 横轴是距离（对数，刻度只标在真有数据的距离上），纵轴是配速（快的在上）。
 * 预测：一条线、一道区间色带，每个距离上再立一根区间的竖线并写出预测成绩——读数不用回表里找。
 * 实跑：近几周最快的一段是实心点（藤黄），更早的历史最快是空心圈，都能点开那次跑步。
 */
export function abilityChart(data, { width: W = 960, height: H = 380, color = GLASS } = {}) {
  const { preds, efforts, weeks } = data;
  const M = { top: 30, right: 24, bottom: 30, left: 46 };
  const iw = W - M.left - M.right;
  const ih = H - M.top - M.bottom;
  const sk = (m, t) => t / (m / 1000);
  const ms = [...preds.map((p) => p.m), ...efforts.map((e) => e.m)];
  const l0 = Math.log(Math.min(...ms)) - 0.14;
  const l1 = Math.log(Math.max(...ms)) + 0.14;
  const xs = (m) => M.left + ((Math.log(m) - l0) / (l1 - l0)) * iw;
  const vals = [...preds.flatMap((p) => [sk(p.m, p.lo), sk(p.m, p.hi)]), ...efforts.flatMap((e) => [sk(e.m, e.best.timeS), e.recent ? sk(e.m, e.recent.timeS) : NaN])];
  let [pmin, pmax] = extent(vals, 0.06);
  pmin -= (pmax - pmin) * 0.05; // 最快的那个预测上面还要写成绩
  const ys = (p) => M.top + ((p - pmin) / (pmax - pmin)) * ih;
  // 预测的颜色跟着这一刻在页面上的颜色走（对照是群青，游标是朱砂）；实跑的段落用藤黄，和哪一种都分得开
  const C = color;
  const out = [`<svg class="chart ability" viewBox="0 0 ${W} ${H}" width="100%" preserveAspectRatio="xMidYMid meet" role="img" aria-label="各距离的预测配速和训练里的最快段落">`];
  out.push(`<defs>${pigmentFilter('pgability', W, H)}</defs>`);

  // 坐标：横线对配速，竖线对距离（只在有名字的距离上画）
  const ticks = paceTicks(pmin, pmax, 7).filter((v) => v > pmin + 4);
  const named = new Map();
  for (const p of preds) named.set(p.m, p.label);
  for (const e of efforts) if (!named.has(e.m)) named.set(e.m, tickName(e.m));
  const order = [...preds.map((p) => p.m), ...efforts.map((e) => e.m).filter((m) => !preds.some((p) => p.m === m))];
  const taken = [];
  const labels = [];
  for (const m of order) {
    const half = textW(named.get(m)) / 2 + 4;
    const cx = xs(m);
    if (taken.some(([a, b]) => cx + half > a && cx - half < b)) continue;
    taken.push([cx - half, cx + half]);
    labels.push(m);
  }
  out.push('<g class="grid">');
  for (const v of ticks) out.push(`<line x1="${M.left}" x2="${M.left + iw}" y1="${r1(ys(v))}" y2="${r1(ys(v))}"/>`);
  for (const m of named.keys()) out.push(`<line x1="${r1(xs(m))}" x2="${r1(xs(m))}" y1="${M.top}" y2="${M.top + ih + (labels.includes(m) ? 4 : 0)}"/>`);
  out.push(`<line class="baseline" x1="${M.left}" x2="${M.left + iw}" y1="${M.top + ih}" y2="${M.top + ih}"/></g><g class="axis">`);
  for (const v of ticks) out.push(`<text x="${M.left - 8}" y="${r1(ys(v) + 4)}" text-anchor="end">${paceFmt(v)}</text>`);
  for (const m of labels) out.push(`<text x="${r1(xs(m))}" y="${H - 9}" text-anchor="middle">${esc(named.get(m))}</text>`);
  out.push(`<text x="${M.left}" y="${M.top - 13}" class="unit">配速 /km（越往上越快）</text></g>`);

  // 预测：区间色带 + 线底下的色带（都过淡彩滤镜），再是线本身
  const at = (p, t) => `${r1(xs(p.m))},${r1(ys(sk(p.m, t)))}`;
  const band = [...preds.map((p) => at(p, p.lo)), ...preds.map((p) => at(p, p.hi)).reverse()].join(' ');
  const line = preds.map((p) => at(p, p.time));
  // 跑量不够支撑的距离（只会在长的那头）：线改成虚的，点画成空心
  const firm = preds.filter((p) => !p.caveat).length;
  const solid = line.slice(0, Math.max(firm, 1)).join(' ');
  const loose = firm < preds.length ? line.slice(Math.max(firm - 1, 0)).join(' ') : '';
  out.push(`<g class="wash" filter="url(#pgability)"><polygon class="band" points="${band}" fill="${C}" stroke="${shade(C, 0.2)}"/>${firm > 1 ? `<polyline stroke="${C}" stroke-width="6.4" points="${solid}"/>` : ''}</g>`);
  if (firm > 1) out.push(`<polyline fill="none" stroke="${lineOf(C)}" stroke-width="2.2" points="${solid}"/>`);
  if (loose) out.push(`<polyline fill="none" stroke="${C}" stroke-width="1.6" stroke-dasharray="5 4" points="${loose}"/>`);
  out.push(`<g class="whisker" stroke="${shade(C, 0.25)}">`);
  for (const p of preds) {
    const x = r1(xs(p.m));
    const a = r1(ys(sk(p.m, p.lo)));
    const b = r1(ys(sk(p.m, p.hi)));
    out.push(`<path d="M${x} ${a}V${b}M${x - 4} ${a}h8M${x - 4} ${b}h8"/>`);
  }
  out.push('</g>');

  // 实跑的段落。先画历史最快（空心），再画近期最快（实心）；同一段的话是实心外面套一圈
  const tip = (e, what) => `${what}：${e.day} ${effortName(e.m)} ${duration(e.timeS)}（${pace(e.m / e.timeS)}/km），心率 ${fixed(e.avgHr, 0)}→${fixed(e.lastHr, 0)}。点开看这次跑步`;
  for (const e of efforts) {
    const same = e.recent && e.recent === e.best;
    if (!same) out.push(dotMark(xs(e.m), ys(sk(e.m, e.best.timeS)), 4.2, INK, { hollow: true, act: 'detail', data: { id: e.best.id }, title: tip(e.best, '历史最快') }));
  }
  for (const e of efforts) {
    if (!e.recent) continue;
    const same = e.recent === e.best;
    const cx = xs(e.m);
    const cy = ys(sk(e.m, e.recent.timeS));
    if (same) out.push(`<circle class="ring" cx="${r1(cx)}" cy="${r1(cy)}" r="7.4" stroke="${INK}"/>`);
    out.push(dotMark(cx, cy, 4.4, OCHRE, { act: 'detail', data: { id: e.recent.id }, title: tip(e.recent, same ? `近 ${weeks} 周最快，也是历史最快` : `近 ${weeks} 周最快`) }));
  }

  // 预测点和成绩
  for (const p of preds) {
    const cx = xs(p.m);
    out.push(dotMark(cx, ys(sk(p.m, p.time)), 4, C, { hollow: !!p.caveat, title: `${p.label} 预测 ${duration(p.time)}（参考范围 ${duration(p.lo)}–${duration(p.hi)}），${pace(p.m / p.time)}/km${p.caveat ? '。' + p.caveat : ''}` }));
    out.push(`<text class="value${p.caveat ? ' loose' : ''}" x="${r1(cx)}" y="${r1(ys(sk(p.m, p.lo)) - 7)}" text-anchor="middle">${duration(p.time)}</text>`);
  }
  out.push('</svg>');

  const key = (svg, text) => `<span>${svg}${text}</span>`;
  const mark = (inner) => `<svg width="18" height="16" aria-hidden="true">${inner}</svg>`;
  const legend = [
    key(swatch(C), '预测配速；色带和竖线是参考范围，上面的数字是预测成绩'),
    key(mark(`<circle cx="9" cy="8" r="4.4" fill="${OCHRE}" stroke="${shade(OCHRE, 0.42)}"/>`), `近 ${weeks} 周训练里最快的一段`),
    key(mark(`<circle cx="9" cy="8" r="4.2" fill="none" stroke="${INK}" stroke-width="1.5"/>`), '更早的历史最快'),
    efforts.some((e) => e.recent && e.recent === e.best) ? key(mark(`<circle cx="9" cy="8" r="6.6" fill="none" stroke="${INK}" stroke-width="1"/><circle cx="9" cy="8" r="3.6" fill="${OCHRE}"/>`), '两者是同一段') : '',
    firm < preds.length ? key(mark(`<circle cx="9" cy="8" r="4" fill="none" stroke="${C}" stroke-width="1.5"/>`), '周跑量撑不起的距离，只是理论值') : '',
  ].join('');
  return `<figure class="chart-wrap wide"><figcaption class="legend">${legend}</figcaption>${out.join('')}</figure>`;
}

/** 一只鞋印的轮廓（厘米，朝右，鞋底中心在原点）：后跟、腰窝、前掌。左右脚是上下翻过来的同一个形状。 */
const SOLE = blob([
  [-14.5, 0.4],
  [-12.5, -3.9],
  [-4, -3.1],
  [5, -5.2],
  [12.5, -3.8],
  [14.8, 0.6],
  [12, 4.2],
  [4, 4.6],
  [-5, 2.6],
  [-12.5, 3.6],
]);

/**
 * 落脚点图。rows: [{ key, name, v（m/s）, spm（步/分）, color }]，各画一排：同一个起点、同一把米尺。
 * 这是从上往下看的一串脚印（左右脚分在中线两侧），每个脚印是一次落脚，脚印的间距就是步幅；
 * seconds 秒跑到哪里用一根虚线标出来。脚印的大小也按比例画（29 厘米长），位置按数据算（core/form.js 的 stridePlan）。
 * 脚印是盖上去的颜料（过淡彩滤镜），它下面那根短竖线才是准确的落脚位置，不过滤镜。
 */
export function strideStrip(rows, { seconds = 3, width: W = 960 } = {}) {
  const plans = rows.map((r) => ({ ...r, plan: stridePlan(r.v, r.spm, seconds) })).filter((r) => r.plan);
  if (!plans.length) return '';
  const padL = 34;
  const padR = 112;
  const maxD = Math.max(...plans.map((r) => r.plan.distance));
  const k = (W - padL - padR) / maxD; // 一米几个单位
  const rowH = 96;
  const H = plans.length * rowH + 24;
  const X = (m) => padL + m * k;
  const out = [`<svg class="chart strides" viewBox="0 0 ${W} ${H}" width="100%" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${seconds} 秒内的落脚点">`];
  out.push(`<defs>${pigmentFilter('pgstrides', W, H)}</defs>`);

  // 共用的米尺：每排的底线下面都有一段竖的细线对着整米，最底下标米数
  out.push('<g class="grid">');
  plans.forEach((r, i) => {
    const base = i * rowH + 56;
    const to = i === plans.length - 1 ? H - 20 : (i + 1) * rowH;
    for (let m = 0; m <= Math.floor(maxD); m++) out.push(`<line x1="${r1(X(m))}" x2="${r1(X(m))}" y1="${base}" y2="${to}"/>`);
  });
  out.push('</g><g class="axis">');
  for (let m = 0; m <= Math.floor(maxD); m++) out.push(`<text x="${r1(X(m))}" y="${H - 6}" text-anchor="middle">${m}${m === Math.floor(maxD) ? ' 米' : ''}</text>`);
  out.push('</g>');

  const prints = [];
  plans.forEach((r, i) => {
    const p = r.plan;
    const top = i * rowH;
    const cy = top + 39; // 这一排脚印的中线
    const base = top + 56; // 底线：落脚位置的刻度立在它上面
    const ink = inkOf(r.color);
    const end = X(p.distance);
    out.push(`<text x="4" y="${top + 15}"><tspan class="rowname" fill="${ink}">${esc(r.name)}</tspan><tspan class="rowfacts" dx="14">每步 ${p.step.toFixed(2)} 米，每分钟 ${fixed(r.spm, 0)} 步；${seconds} 秒迈 ${fixed(p.steps)} 步，跑出 ${fixed(p.distance)} 米</tspan></text>`);
    out.push(`<line class="ground" x1="${r1(X(0) - 12)}" x2="${r1(end + 6)}" y1="${base}" y2="${base}"/>`);
    // 脚印：左脚在中线上面，右脚在下面，离中线 7 厘米
    p.footfalls.forEach((x, n) => {
      const side = n % 2 ? 1 : -1;
      prints.push(`<path class="print" transform="translate(${r1(X(x))} ${r1(cy + side * 0.07 * k)}) scale(${(k / 100).toFixed(4)} ${((side * k) / 100).toFixed(4)})" d="${SOLE}" fill="${r.color}" stroke="${shade(r.color, 0.3)}"/>`);
      out.push(`<path class="foot" d="M${r1(X(x))} ${base}v-6" stroke="${lineOf(r.color)}"/>`);
    });
    // seconds 秒时到了哪里
    out.push(`<line class="flag" x1="${r1(end)}" x2="${r1(end)}" y1="${top + 22}" y2="${base + 5}" stroke="${lineOf(r.color)}"/>`);
    out.push(`<text class="flagtext" x="${r1(end + 8)}" y="${cy + 4}" fill="${ink}">${seconds} 秒 · ${fixed(p.distance)} 米</text>`);
    // 头一步的长度标出来
    if (p.footfalls.length > 1) {
      const a = r1(X(p.footfalls[0]));
      const b = r1(X(p.footfalls[1]));
      const y = base + 11;
      out.push(`<path class="dim" d="M${a} ${y}H${b}M${a} ${y - 3}v6M${b} ${y - 3}v6" stroke="${ink}"/>`);
      out.push(`<text class="dimtext" x="${r1((a + b) / 2)}" y="${y + 14}" text-anchor="middle" fill="${ink}">${p.step.toFixed(2)} 米</text>`);
    }
  });
  out.push(`<g class="prints" filter="url(#pgstrides)">${prints.join('')}</g>`);
  out.push('</svg>');
  return `<figure class="chart-wrap wide">${out.join('')}</figure>`;
}