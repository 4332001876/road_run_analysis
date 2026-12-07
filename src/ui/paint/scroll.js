// 长卷：把全部路跑按时间从左到右画成一幅风景。画里的每样东西都是数据（括号里是页面上的叫法）：
//   山顶的轮廓      当前能力 VDOT（“VDOT 跑力”；页面上最要紧的一个数，所以给了画里最显眼的一条线）
//   山上的林线      有氧估计（“心率推算跑力”：心率模型推算 × 校准系数）：林子长到这个高度为止，再往上是裸露的山岩。
//                   当前能力 = 有氧估计和近期实测（“实跑跑力”）里高的那个，所以林线不会高过山顶；林子一直长到山顶的地方，两者相等
//   田野里的花      每次路跑：越高配速越快，越大跑得越远，越红心率越高
//   河              近 8 周平均周跑量（“周跑量（近 8 周平均）”），河面越宽跑得越多（近岸在画框底边，远岸的位置就是读数）
//   天色            季节（按日期算，夏暖冬冷；默认北半球）
//   雾              数据不足、给不出能力估计的那几周
// 这个文件只算几何（纯函数，可在 Node 里测）：scrollModel 给出各条线和各朵花在画面上的位置，
// scrollSvg 把读数用的东西（墨线、刻度、月份、可点的花）画成一层 SVG，叠在油画（paint/strokes.js、brush.js）上面。
// 油画和 SVG 用的是同一份坐标，所以墨线正好压在山脊上。

import { pace, fixed, duration } from '../../core/format.js';
import { esc, monthTicks, paceTicks, niceTicks, textW } from '../charts.js';

const DAY = 86400e3;
const r1 = (x) => Math.round(x * 10) / 10;

/** 把时间线上有值的点按间隔切成几段连续的折线 [[ms, v], …]。孤零零一个点的，向两边各伸半周，成一小段平顶。 */
function runsOf(points, gapMs) {
  const out = [];
  let cur = [];
  for (const p of points) {
    if (cur.length && p[0] - cur[cur.length - 1][0] > gapMs) {
      out.push(cur);
      cur = [];
    }
    cur.push(p);
  }
  if (cur.length) out.push(cur);
  return out.map((run) => (run.length === 1 ? [[run[0][0] - 3.5 * DAY, run[0][1]], [run[0][0] + 3.5 * DAY, run[0][1]]] : run));
}

/** 画面的大小，和画框在里面的位置（油画只画在框里，框外是刻度）。首页的空画布也用它。 */
export const SIZE = { W: 1040, H: 506 };
export function frame(W = SIZE.W, H = SIZE.H) {
  return { x: 50, y: 10, w: W - 62, h: H - 44 };
}

/** 这一天有多“暖”（0 冬 … 1 夏），只看日期：七月下旬最暖。 */
export function warmth(ms, tzOffsetMin = 480) {
  const d = new Date(ms + tzOffsetMin * 60e3);
  const doy = (Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 1)) / DAY;
  return 0.5 + 0.5 * Math.cos((2 * Math.PI * (doy - 201)) / 365.25);
}

/** 这一天山上林子的样子：gold 是秋色（十月下旬到十一月最浓），bare 是落叶（十二月中到二月）。都是 0…1。 */
export function leafTone(ms, tzOffsetMin = 480) {
  const d = new Date(ms + tzOffsetMin * 60e3);
  const doy = (Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 1)) / DAY;
  const tri = (c, w) => Math.max(0, 1 - Math.abs(doy - c) / w);
  return { gold: tri(308, 42), bare: Math.max(tri(380, 50), tri(15, 50)) };
}

/**
 * 长卷的几何。res 是 analyze() 的结果。没有路跑时返回 null。
 * 返回的坐标都在 W×H 的画面里；F 是画框（油画只画在框里，框外是刻度）。
 *   X(ms)                    时间 → 横坐标
 *   vdot / pace / km         三把尺：{ min, max, y(值), ticks }，各管一段高度
 *   skyline, front           [[ [x, y], … ], …] 几段折线：当前能力（山顶的轮廓）、有氧估计（林线）
 *   bank                     [[x, y], …] 河的远岸
 *   fog                      [[x0, x1], …] 起雾的区间；fogWhy 和它一一对应：'nohr'（里面的周多半是跑得够、心率不够）或 'thin'（跑得太少）
 *   flowers                  [{ id, x, y, r, heat, hr, title, clipped }]
 *                            hr 是这次跑步的心率覆盖（'full' / 'partial' / 'none'）；只有 'full' 的 heat 是数（0…1），
 *                            其余是 NaN，画成藤黄（strokes.js 的 flowerColor 认 NaN）
 */
export function scrollModel(res, { W = SIZE.W, H = SIZE.H } = {}) {
  const roads = (res && res.roads) || [];
  const tl = (res && res.timeline) || [];
  if (!roads.length || !tl.length) return null;
  const tz = res.opts.tzOffsetMin;
  const F = frame(W, H);
  const top = F.y;
  const bottom = F.y + F.h;
  const left = F.x;
  const right = F.x + F.w;
  const t0 = Math.min(roads[0].startMs, tl[0].endMs) - 10 * DAY;
  const t1 = Math.max(roads[roads.length - 1].startMs, tl[tl.length - 1].endMs) + 10 * DAY;
  const X = (ms) => left + ((ms - t0) / (t1 - t0)) * F.w;

  // 上半幅：天和山，纵向是 VDOT
  const fieldTop = top + Math.round(F.h * 0.5);
  const ok = tl.filter((p) => p.ok && Number.isFinite(p.vdot));
  const vs = ok.flatMap((p) => [p.vdot, p.vdotAerobic]).filter(Number.isFinite);
  const vmin = vs.length ? Math.floor(Math.min(...vs) - 1.5) : 30;
  const vmax = vs.length ? Math.ceil(Math.max(...vs) + 1) : 60;
  const vY = (v) => fieldTop - 8 - ((v - vmin) / (vmax - vmin)) * (fieldTop - 8 - (top + 34));
  const gap = (res.opts.stepDays + 3) * DAY;
  const line = (key) => runsOf(ok.filter((p) => Number.isFinite(p[key])).map((p) => [p.endMs, p[key]]), gap).map((run) => run.map(([ms, v]) => [X(ms), vY(v)]));
  const skyline = line('vdot');
  const front = line('vdotAerobic');
  // 起雾的区间：当前能力断开的地方（两头也算）
  const fog = [];
  let at = left;
  for (const run of skyline) {
    if (run[0][0] - at > 6) fog.push([at, run[0][0]]);
    at = run[run.length - 1][0];
  }
  if (right - at > 6) fog.push([at, right]);
  // 每段雾主要是怎么来的：里面给不出估计的那几周，至少一半是“跑得够、心率不够”时是 'nohr'，否则是 'thin'（跑得太少，或者说不清）
  const fogWhy = fog.map(([a, b]) => {
    const inside = tl.filter((p) => !(p.ok && Number.isFinite(p.vdot)) && X(p.endMs) > a + 1e-6 && X(p.endMs) < b - 1e-6);
    const nohr = inside.filter((p) => p.reason === 'nohr').length;
    return nohr > 0 && nohr * 2 >= inside.length ? 'nohr' : 'thin';
  });

  // 最下面：河。近岸是画框底边，远岸的高度 = 周跑量
  const riverH = Math.round(F.h * 0.17);
  const kms = tl.map((p) => p.volume.weeklyKm).filter(Number.isFinite);
  const kmMax = Math.max(10, Math.ceil(Math.max(0, ...kms) / 10) * 10);
  const kY = (k) => bottom - (k / kmMax) * riverH;
  const bank = tl.filter((p) => Number.isFinite(p.volume.weeklyKm)).map((p) => [X(p.endMs), kY(p.volume.weeklyKm)]);
  if (bank.length) {
    bank.unshift([left, bank[0][1]]);
    bank.push([right, bank[bank.length - 1][1]]);
  }

  // 中间：田野，纵向是配速（快的在上）。个别特别慢的压在下沿，不让它们把整把尺拉长
  const runs = roads.filter((a) => a.summary && a.summary.vRun > 0).map((a) => ({ a, p: 1000 / a.summary.vRun }));
  const ps = runs.map((r) => r.p).sort((x, y) => x - y);
  const q = (f) => ps[Math.min(ps.length - 1, Math.floor(f * (ps.length - 1)))];
  const pmin = Math.floor((ps[0] - 8) / 10) * 10;
  const pmax = Math.ceil(Math.min(ps[ps.length - 1], q(0.95) + 40) / 10) * 10 + 5;
  const pTop = fieldTop + 16;
  const pBottom = bottom - riverH - 12;
  const pY = (p) => pTop + ((p - pmin) / (pmax - pmin)) * (pBottom - pTop);
  const span = res.hrMax - res.hrRest;
  const flowers = runs.map(({ a, p }) => {
    const s = a.summary;
    const km = s.distance / 1000;
    // 心率齐全的才上心率色。没有心率、只记了一截的，heat 是 NaN，画成藤黄的花——
    // 不能塞一个中间值：那样画出来是“中等强度”的紫色，和真的中等强度分不开
    const cover = a.hrCover || null;
    const hr = cover ? cover.level : Number.isFinite(s.hrRun) ? 'full' : 'none';
    const hrr = span > 0 && hr === 'full' && Number.isFinite(s.hrRun) ? (s.hrRun - res.hrRest) / span : NaN;
    const day = new Date(a.startMs + tz * 60e3).toISOString().slice(0, 10);
    const hrText = hr === 'none' || !Number.isFinite(s.hrRun) ? '没有心率记录' : hr === 'partial' ? `心率只记了 ${Math.round(cover.frac * 100)}%（那一截平均 ${fixed(s.hrRun, 0)}）` : `平均心率 ${fixed(s.hrRun, 0)}`;
    return {
      id: a.id,
      x: X(a.startMs),
      y: pY(Math.min(p, pmax)),
      r: 2.6 + 1.9 * Math.sqrt(Math.max(km, 0)),
      heat: Number.isFinite(hrr) ? Math.max(0, Math.min(1, (hrr - 0.55) / 0.35)) : NaN,
      hr,
      clipped: p > pmax,
      title: `${day}：${fixed(km, 1)} km，${duration(s.recS)}，配速 ${pace(s.vRun)}/km，${hrText}。点开看这次跑步`,
    };
  });

  const last = ok[ok.length - 1] || null;
  const best = ok.reduce((b, p) => (!b || p.vdot > b.vdot ? p : b), null);
  return {
    W,
    H,
    F,
    top,
    bottom,
    left,
    right,
    fieldTop,
    riverH,
    t0,
    t1,
    tz,
    X,
    warmth: (x) => warmth(t0 + ((x - left) / F.w) * (t1 - t0), tz),
    leaf: (x) => leafTone(t0 + ((x - left) / F.w) * (t1 - t0), tz),
    vdot: { min: vmin, max: vmax, y: vY, ticks: niceTicks(vmin, vmax, 4).filter((v) => v > vmin && v < vmax) },
    pace: { min: pmin, max: pmax, y: pY, ticks: paceTicks(pmin, pmax, 4).filter((v) => v > pmin + 5 && v < pmax - 5) },
    km: { max: kmMax, y: kY, ticks: [kmMax / 2, kmMax] },
    skyline,
    front,
    bank,
    fog,
    fogWhy,
    flowers,
    // 能给出估计的每一周：游标可以停在这些地方。i 是时间线上的下标
    weeks: ok.map((p) => ({ i: tl.indexOf(p), x: X(p.endMs), y: vY(p.vdot), v: p.vdot, day: new Date(p.endMs - 1 + tz * 60e3).toISOString().slice(0, 10) })),
    last: last ? { x: X(last.endMs), y: vY(last.vdot), v: last.vdot } : null,
    best: best && best !== last ? { x: X(best.endMs), y: vY(best.vdot), v: best.vdot } : null,
    months: monthTicks(t0, t1, tz).map((t) => ({ x: X(t.v), label: t.label })),
    runs: roads.length,
    from: new Date(roads[0].startMs + tz * 60e3).toISOString().slice(0, 7),
    to: new Date(roads[roads.length - 1].startMs + tz * 60e3).toISOString().slice(0, 7),
  };
}

/** 画面横坐标 x 最近的那一周（返回时间线上的下标）；一周也没有就返回 −1。拖游标时用。 */
export function weekAt(m, x) {
  let best = -1;
  let dist = Infinity;
  for (const w of m.weeks) {
    const d = Math.abs(w.x - x);
    if (d < dist) {
      dist = d;
      best = w.i;
    }
  }
  return best;
}

const pts = (line) => line.map(([x, y]) => `${r1(x)},${r1(y)}`).join(' ');

/**
 * 山顶上的读数（“现在 43.2”“2026-10-28 43.4”）平时写在点的右边；太靠画框右边、写不下时改写到左边。
 * 宽度按中等宽度下放大了的字（15）算：带日期的读数比较长，要早一点翻过去，不然会伸到画框外面。
 * 画框外的标注（callouts.js）让路时用的是同一条规矩。
 */
export const labelFlips = (m, x, text) => x > m.right - Math.max(96, textW(text, 15) + 16);

/**
 * 读数用的那一层：墨线压在山脊和河岸上，左边三把尺，底下是月份，每朵花上有一个看不见的可点的圆。
 * 这一层不带任何颜料质感——位置以它为准。
 * marks 是游标：[{ x, y, color, label }]，每个画一根竖线、山顶上一个点和一个读数，画框上沿还有一个小三角。不传就只标“现在”。
 * 页面上可以把墨线关掉（样式表里按类名收起来）：山脊、林线、岸线、对读线、雾里的字、“最高”、游标的竖线（带 hair 类的）。
 * 小三角、画框外的刻度、可点的区域不受影响。
 * 画上每一周有一条看不见的竖条（data-act="cursor"），点它就把游标挪到那一周。
 */
export function scrollSvg(m, marks) {
  const { F, left, right, top, bottom } = m;
  const cursors = marks || (m.last ? [{ x: m.last.x, y: m.last.y, color: '#2350ba', label: `现在 ${fixed(m.last.v)}` }] : []);
  const o = [`<svg class="scroll-ink" viewBox="0 0 ${m.W} ${m.H}" width="100%" preserveAspectRatio="xMidYMid meet" role="img" aria-label="长卷：${m.runs} 次路跑，${m.from} 到 ${m.to}">`];
  // 横向的对读线：很淡，只为了把左边的刻度引到画里
  o.push('<g class="guide">');
  if (m.skyline.length) for (const v of m.vdot.ticks) o.push(`<line x1="${left}" x2="${right}" y1="${r1(m.vdot.y(v))}" y2="${r1(m.vdot.y(v))}"/>`);
  for (const p of m.pace.ticks) o.push(`<line x1="${left}" x2="${right}" y1="${r1(m.pace.y(p))}" y2="${r1(m.pace.y(p))}"/>`);
  o.push('</g>');
  // 墨线：林线（有氧估计，细）、山顶的轮廓（当前能力，粗）、河的远岸（周跑量）
  o.push('<g class="ridge front">');
  for (const run of m.front) o.push(`<polyline points="${pts(run)}"/>`);
  o.push('</g><g class="ridge skyline">');
  for (const run of m.skyline) o.push(`<polyline points="${pts(run)}"/>`);
  o.push('</g>');
  if (m.bank.length) o.push(`<polyline class="ridge bank" points="${pts(m.bank)}"/>`);
  // 雾里写一句，免得被当成“能力掉到了零”。跑得够、只是没有心率的那几段写明白，别让人以为是练少了
  m.fog.forEach(([a, b], i) => {
    if (b - a > 64) o.push(`<text class="fogtext" x="${r1((a + b) / 2)}" y="${r1(m.fieldTop - 34)}" text-anchor="middle">${m.fogWhy && m.fogWhy[i] === 'nohr' ? '没有心率' : '数据不足'}</text>`);
  });
  // 山顶上的读数：历史最高（墨色），和每根游标处的值
  const label = (x, y, text, color) => {
    const end = labelFlips(m, x, text);
    return `<text class="marktext${color ? ' hair' : ''}" x="${r1(x + (end ? -7 : 7))}" y="${r1(y - 8)}" text-anchor="${end ? 'end' : 'start'}"${color ? ` style="fill:${color}"` : ''}>${esc(text)}</text>`;
  };
  if (m.best && !cursors.some((c) => Math.abs(c.x - m.best.x) < 1)) o.push(`<g class="best"><circle class="markdot" cx="${r1(m.best.x)}" cy="${r1(m.best.y)}" r="3.2"/>${label(m.best.x, m.best.y, `最高 ${fixed(m.best.v)}`)}</g>`);
  o.push('<g class="cursors">');
  for (const c of cursors) {
    o.push(
      `<path class="notch" d="M${r1(c.x)} ${top}l-4.5 -7h9Z" fill="${c.color}"/>` +
        `<line class="hair" x1="${r1(c.x)}" x2="${r1(c.x)}" y1="${top}" y2="${bottom}" stroke="${c.color}"/><circle class="markdot hair" cx="${r1(c.x)}" cy="${r1(c.y)}" r="3.6" style="stroke:${c.color}"/>${label(c.x, c.y, c.label, c.color)}`,
    );
  }
  o.push('</g>');
  // 画框
  o.push(`<rect class="frame" x="${F.x}" y="${F.y}" width="${F.w}" height="${F.h}"/>`);
  // 三把尺
  o.push('<g class="rule">');
  const tick = (y, label) => `<line x1="${left - 5}" x2="${left}" y1="${r1(y)}" y2="${r1(y)}"/><text x="${left - 8}" y="${r1(y + 4)}" text-anchor="end">${esc(label)}</text>`;
  // 贴着上沿的刻度会顶到尺的名字（“VDOT 跑力”两行），不标。一周也估不出来（比如全没有心率）时画里没有山，这把尺整个不要
  const hills = m.skyline.length > 0;
  if (hills) for (const v of m.vdot.ticks) if (m.vdot.y(v) > top + 37) o.push(tick(m.vdot.y(v), v));
  // 最下面的配速刻度如果挨着河的刻度，就不标了，免得字叠在一起
  for (const p of m.pace.ticks) if (m.pace.y(p) < m.km.y(m.km.max) - 15) o.push(tick(m.pace.y(p), `${Math.floor(p / 60)}:${String(Math.round(p % 60)).padStart(2, '0')}`));
  for (const k of m.km.ticks) o.push(tick(m.km.y(k), k === m.km.max ? `${k} km` : k));
  // 尺的名字写在刻度上面的那一小块空里：VDOT 跑力分两行（画框左边只有 50 宽，一行放不下）
  if (hills) o.push(`<text class="unit" x="${left - 8}" y="${top + 11}" text-anchor="end">VDOT</text><text class="unit" x="${left - 8}" y="${top + 25}" text-anchor="end">跑力</text>`);
  o.push(`<text class="unit" x="${left - 8}" y="${m.fieldTop + 8}" text-anchor="end">配速</text>`);
  // 月份。字挤的时候隔着标；让位按中等宽度下放大了的字（14）算，放大以后也不叠
  let free = -Infinity;
  for (const t of m.months) {
    const w = Math.max(t.label.length * 9, textW(t.label, 14) + 2);
    o.push(`<line x1="${r1(t.x)}" x2="${r1(t.x)}" y1="${bottom}" y2="${bottom + 4}"/>`);
    if (t.x - w / 2 < free) continue;
    free = t.x + w / 2 + 4;
    o.push(`<text x="${r1(t.x)}" y="${bottom + 18}" text-anchor="middle">${esc(t.label)}</text>`);
  }
  o.push('</g>');
  // 每一周一条可点的竖条（透明，最宽 14）：点它，游标就到那一周。画在花的下面，花仍然点得到
  o.push('<g class="weeks">');
  m.weeks.forEach((w, k) => {
    const x0 = Math.max(left, w.x - 7, k ? (m.weeks[k - 1].x + w.x) / 2 : -Infinity);
    const x1 = Math.min(right, w.x + 7, k + 1 < m.weeks.length ? (w.x + m.weeks[k + 1].x) / 2 : Infinity);
    o.push(`<rect x="${r1(x0)}" y="${top}" width="${r1(x1 - x0)}" height="${bottom - top}" data-act="cursor" data-i="${w.i}"><title>截至 ${w.day} 的这一周：VDOT 跑力 ${fixed(w.v)}。点一下或拖过来，下面换成这一周</title></rect>`);
  });
  o.push('</g>');
  // 每朵花一个可点的圆（透明），悬停出数，点开看那次跑步
  o.push('<g class="hits">');
  for (const f of m.flowers) o.push(`<circle cx="${r1(f.x)}" cy="${r1(f.y)}" r="${r1(Math.max(f.r, 6))}" data-act="detail" data-id="${esc(f.id)}"><title>${esc(f.title)}</title></circle>`);
  o.push('</g></svg>');
  return o.join('');
}
