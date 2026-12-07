// 第一屏下面的四行。一行只回答一个问题：左栏是问题、大字的答案和旁注，右栏是凭据（图）。
//   01 各个距离能跑多快   02 同样的心率能跑多快   03 提速靠步频还是步幅   04 这些数靠得住吗
// 第四行底下有四扇门：最好成绩、全部活动、设置、方法，点开才渲染。
// 都是纯函数，输出字符串。

import { lineChart, extent, paceTicks, esc, inkOf, swatch, INK, LEAF, MADDER, GLASS, OCHRE, VIOLET } from './charts.js';
import { abilityChart, strideStrip } from './plots.js';
import { pace, duration, fixed, distance, effortName } from '../core/format.js';
import { HR_GRID, hrPaceCurve, runDetail, KIND_LABEL } from '../core/report.js';
import { BAND } from '../core/analysis.js';
import { flowerColor } from './paint/strokes.js';
import { bigNum } from './type.js';
import { roles, paceFmt, secPerKm, isOpen, missingWhy, nb } from './shared.js';

const row = (no, id, question, left, right, under = '') => `<section class="row" id="${id}">
  <div class="left"><div class="no">${no}</div><h2>${question}</h2>${left}</div>
  <div class="right">${right}</div>${under}
</section>`;

/** 周跑量撑不起长距离时的那句话。 */
export const thinVolume = (vol) => `周跑量（近 8 周平均）${fixed(vol.weeklyKm, 0)} 公里，这 8 周里最长的一次 ${fixed(vol.longestKm, 0)} 公里，撑不起更长的距离：带 † 的成绩只是理论值。`;

/**
 * 估不出来的时候，下面几行各说一句短的。原因说全的那一段只在答案栏里（shared.js 的 missingEstimate），这里不重复。
 * 01 行说缺的是什么，并指回答案栏；02 行说为什么画不出心率和配速的关系。
 */
const SHORT_WHY = {
  noroad: ['因为没有路跑。', '没有路跑，画不出心率和配速的关系。'],
  nohr: ['因为这些路跑没有心率。', '这些路跑没有心率，画不出心率和配速的关系。'],
  patchy: ['因为心率记得不全。', '心率记得不全，画不出心率和配速的关系。'],
  thin: ['因为带心率的路跑还太少。', '带心率的路跑还太少，画不出心率和配速的关系。'],
};

// ── 01 各个距离能跑多快 ─────────────────────────────────────────────

export function paceRow(rep, res) {
  const Q = '各个距离，<br>能跑多快？';
  const rs = roles(rep);
  if (!rs.length) {
    return row('01', 'q1', Q, `<p class="say">暂不预测比赛成绩。</p><div class="side"><p>${SHORT_WHY[missingWhy(rep, res)][0]}具体缺什么，写在页面最上面“还估不出来”那一栏里。</p></div>`, '');
  }
  const cur = rs[rs.length - 1];
  const ref = rs.length === 2 ? rs[0] : null;
  const p = rep.timeline[cur.p.index];
  const q = ref ? rep.timeline[ref.p.index] : null;
  let theory = false;
  const body = rep.distances
    .map((d) => {
      const pr = p.predictions[d.key];
      if (!pr) return '';
      if (pr.caveat) theory = true;
      const other = q && q.predictions[d.key];
      return `<tr class="${pr.caveat ? 'theory' : ''}${d.key === '5k' ? ' main' : ''}"><th>${esc(d.label)}</th><td class="t">${duration(pr.time)}${pr.caveat ? '<sup>†</sup>' : ''}</td>${q ? `<td class="o">${other ? duration(other.time) : '—'}</td>` : ''}<td class="pp">${pace(d.m / pr.time)}<i>/km</i></td><td class="rg">${duration(pr.lo)} – ${duration(pr.hi)}</td></tr>`;
    })
    .join('');
  const head = q ? `<thead><tr><th></th><th style="color:${inkOf(cur.color)}">${esc(cur.name)}</th><th style="color:${inkOf(ref.color)}">${esc(ref.name)}</th><th>配速</th><th>参考范围</th></tr></thead>` : '<thead><tr><th>距离</th><th>预测用时</th><th>配速</th><th>参考范围</th></tr></thead>';
  const left = `<div class="time-scroll"><table class="times" style="--role-ink:${inkOf(cur.color)}">${head}<tbody>${body}</tbody></table></div>
  <div class="side">
    ${theory ? `<p>† ${thinVolume(p.volume)}</p>` : ''}
    <p><b>怎么看右边的图</b>　线是预测，黄点是你训练里真跑出过的最快一段。黄点在线下面很正常，训练不是比赛；贴着线或者在线上面，说明这个速度你已经跑出来过。点一下圆点，能看那次跑步。</p>
    <p><b>数是怎么来的</b>　先取心率推算跑力和实跑跑力里高的那个，作为这一周的 VDOT 跑力，再换算成各个距离的成绩。10 公里以上按周跑量（近 8 周平均）往慢里调；3 公里以下，短距离跑力更高的话往快里调。参考范围上下至少各留 ${Math.round(BAND * 100)}%。没有考虑气温，夏天练出来的数会偏保守。</p>
  </div>`;
  const pe = p.perfEffort;
  const vol = p.volume;
  const cells = `<div class="cells">
    <div class="lead"><b>${fixed(p.vdot)}</b><span>VDOT 跑力${nb('（山顶）')}<br><small>Daniels 的跑步能力指数，越高越强；不是配速，也不是成绩</small></span></div>
    <div><b>${fixed(p.vdotAerobic)}</b><span>心率推算跑力${nb('（林线）')}<br><small>心率模型推出来，再用实跑成绩校准</small></span></div>
    <div><b>${fixed(p.vdotPerf)}</b><span>实跑跑力<br><small>${pe ? `近 12 周 3 公里以上最快的一段：${esc(pe.day)} ${esc(effortName(pe.m))} ${duration(pe.timeS)}` : '近 12 周没有 3 公里以上的快跑'}</small></span></div>
    <div><b>${fixed(p.vdotShort)}</b><span>短距离跑力<br><small>近 12 周 800 米到 2 公里最快的一段</small></span></div>
    <div><b>${fixed(vol.weeklyKm, 0)}<i> km</i></b><span>周跑量${nb('（近 8 周平均）')}<br><small>画里的河宽；近 8 周最长一次 ${nb(`${fixed(vol.longestKm, 1)} km`)}</small></span></div>
  </div>`;
  return row('01', 'q1', Q, left, (rep.ability ? abilityChart(rep.ability, { width: 940, height: 400, color: cur.color }) : '') + cells);
}

// ── 02 同样的心率能跑多快 ───────────────────────────────────────────

/** 心率对应的颜色：和画里的花是同一把尺（蓝 → 紫 → 红）。 */
export function heatColor(hr, res) {
  const span = res.hrMax - res.hrRest;
  const t = span > 0 ? Math.max(0, Math.min(1, ((hr - res.hrRest) / span - 0.55) / 0.35)) : 0.5;
  return `rgb(${flowerColor(t).map((v) => Math.round(v)).join(',')})`;
}

/** 一个时刻的心率色带：每个心率一格，格里写那个心率下稳下来的配速。 */
function hrBand(r, res) {
  const cells = HR_GRID.map((hr, k) => {
    const c = r.p.rows[k];
    const color = heatColor(hr, res);
    if (!c || !Number.isFinite(c.v) || !(c.v > 0)) return `<div class="none" style="--c:${color}"><span class="h">${hr}</span><span class="p">—</span></div>`;
    return `<div class="${c.inRange ? 'in' : 'x'}" style="--c:${color}"${c.inRange ? '' : ' title="统计窗口里没跑到过这个速度，是顺着趋势推出来的"'}><span class="h">${hr}</span><span class="p">${pace(c.v)}</span></div>`;
  });
  return `<div class="hrband">${cells.join('')}</div>`;
}

export function hrRow(rep, res) {
  const Q = '同样的心率，<br>能跑多快？';
  const rs = roles(rep).filter((r) => r.p.curve.length);
  if (!rs.length) return row('02', 'q2', Q, `<p class="say">${SHORT_WHY[missingWhy(rep, res)][1]}</p>`, '');
  const cur = rs[rs.length - 1];
  const ref = rs.length === 2 ? rs[0] : null;
  // 大字挑一个真跑到过的心率：有几档就取中间那档
  const real = cur.p.rows.filter((c) => c && c.inRange && c.v > 0);
  const any = cur.p.rows.filter((c) => c && c.v > 0);
  const star = real.length ? real[Math.floor(real.length / 2)] : any[Math.floor(any.length / 2)];
  const model = res.timeline[cur.p.index].model;
  const late = model ? hrPaceCurve(model, 1) : [];
  const curves = rs.map((r) => r.p.curve);
  const allV = [...curves.flat(), ...late].map(([, v]) => secPerKm(v));
  const [pmin, pmax] = extent(allV, 0.05);
  const hrs = [...curves.flat(), ...late].map(([h]) => h);
  const chart = lineChart({
    id: 'hrpace',
    width: 940,
    height: 320,
    x: { min: Math.min(...hrs, 140) - 2, max: Math.max(...hrs, 175) + 2, label: '心率', format: (v) => `${v}` },
    y: { min: pmin, max: pmax, invert: true, label: '稳下来以后的配速 /km（平路、刚开跑）', format: paceFmt, ticks: paceTicks(pmin, pmax, 6) },
    series: [...rs.map((r) => ({ label: r.name, color: r.color, width: 2, points: r.p.curve.map(([h, v]) => [h, secPerKm(v)]) })), { label: `${cur.name}，跑了 1 小时以后`, color: cur.color, dash: '5 4', width: 1.5, points: late.map(([h, v]) => [h, secPerKm(v)]) }],
    key: 'se',
  });
  const who = (r) => `<div class="who" style="color:${inkOf(r.color)}">${esc(r.name)}<small>${esc(r.p.fromDay.slice(5))} 到 ${esc(r.p.day.slice(5))}，${r.p.nRuns} 次 ${fixed(r.p.runHours)} 小时</small></div>`;
  let bands = ref ? who(cur) + hrBand(cur, res) + who(ref) + hrBand(ref, res) : hrBand(cur, res);
  if (ref) {
    // 两个时刻差多少：都推得出来的心率才比
    const diff = HR_GRID.map((hr, k) => {
      const a = ref.p.rows[k];
      const b = cur.p.rows[k];
      if (!(a && b && a.v > 0 && b.v > 0)) return '<div></div>';
      const d = Math.round(secPerKm(b.v)) - Math.round(secPerKm(a.v));
      return `<div class="${a.inRange && b.inRange ? '' : 'faint'}">${d === 0 ? '一样' : `${d < 0 ? '快' : '慢'} ${Math.abs(d)} 秒`}</div>`;
    });
    bands += `<div class="hrdiff">${diff.join('')}</div><p class="cap">最下面一排是两个时候的差：同样的心率，${esc(cur.name)} 比 ${esc(ref.name)} 每公里快或慢几秒。灰字表示其中一边在统计窗口里没真跑到过这个速度，是顺着趋势推出来的。</p>`;
  }
  const driftText = (d) => `${d >= 0 ? '高' : '低'} ${nb(`${fixed(Math.abs(d))} 次/分`)}`;
  const left = `${star ? `<div class="big">${bigNum(pace(star.v))}<small>每公里 · 心率 ${star.hr} 时</small></div>` : ''}
  <p class="say">心率漂移：每多跑一小时，同配速心率${driftText(cur.p.drift)}${ref ? `（${esc(ref.name)}是${driftText(ref.p.drift)}）` : ''}。</p>
  <div class="side">
    <p><b>这是稳下来以后的关系</b>　一加速，心率要过一会儿才跟得上；上坡时也比平路跳得快。这两样这里都已经扣掉了，比的是同样条件下的你。</p>
    <p><b>颜色</b>　和画里的花是同一把尺：越红，心率越高。</p>
    <p><b>格子</b>　上面的小字是心率，大字是那个心率下的配速。实心的是统计窗口里真跑到过的速度，斜纹的是顺着趋势推出来的，空着的是推不出来。接近极限时心率很难稳定，最高几档只作参考。</p>
  </div>`;
  return row('02', 'q2', Q, left, `<div class="band-scroll"><div class="band-sheet">${bands}</div></div>` + chart);
}

// ── 03 提速靠步频还是步幅 ───────────────────────────────────────────

/** 速度轴（m/s，慢在左快在右），刻度标成整 30 秒的配速。 */
function speedAxis(vs) {
  const min = Math.min(...vs) - 0.08;
  const max = Math.max(...vs) + 0.08;
  const ticks = [];
  for (let s = 150; s <= 540; s += 30) if (1000 / s >= min && 1000 / s <= max) ticks.push({ v: 1000 / s, label: paceFmt(s) });
  return { min, max, ticks };
}

/** 脚印图画几秒。 */
const STRIDE_SECONDS = 3;

export function formRow(rep, res) {
  const Q = '提速靠步频，<br>还是靠步幅？';
  const f = rep.form;
  if (!f || !f.curve.length) return row('03', 'q3', Q, '<p class="say">步频数据不够。</p><div class="side"><p>至少要有半小时带步频的平路跑步记录。</p></div>', '');
  const rs = roles(rep);
  // f.periods 和 rep.periods 一一对应；页面上只看第一个（对照）和最后一个（游标）
  const mine = rs.map((r) => ({ ...r, f: f.periods[rep.periods.indexOf(r.p)] })).filter((r) => r.f);
  const pts = [f.curve, ...mine.map((r) => r.f.curve)].flat();
  const x = speedAxis(pts.map((p) => p.v));
  const series = (key) => [
    { label: '全部数据', color: INK, width: 2.4, points: f.curve.map((p) => [p.v, p[key]]) },
    ...mine.map((r) => ({ label: r.name, color: r.color, width: 1.5, dots: 2.7, wash: false, points: r.f.curve.map((q) => [q.v, q[key]]) })),
  ];
  const [smin, smax] = extent(pts.map((p) => p.spm), 0.1);
  const [lmin, lmax] = extent(pts.map((p) => p.stride), 0.08);
  const cadChart = lineChart({ id: 'cad', width: 460, height: 280, x: { ...x, label: '配速' }, y: { min: smin, max: smax, label: '步频 步/分', format: (v) => v.toFixed(0) }, series: series('spm') });
  const strideChart = lineChart({ id: 'stride', width: 460, height: 280, x: { ...x, label: '配速' }, y: { min: lmin, max: lmax, label: '步幅 米/步', format: (v) => v.toFixed(2) }, series: series('stride') });
  const legend = [{ label: '全部数据', color: INK }, ...mine.map((r) => ({ label: `${r.name}（往前 ${res.opts.windowDays / 7} 周的统计窗口）`, color: r.color }))].map((it) => `<span>${swatch(it.color)}${esc(it.label)}</span>`).join('');
  const band = (b) => `${pace(b.lo)}~${pace(b.hi)}`;
  const cell = (c) => (c && Number.isFinite(c.spm) ? `${fixed(c.spm, 0)} <small>（${fixed(c.minutes, 0)} 分钟）</small>` : '—');
  const rows = mine.map((r) => `<tr><th style="color:${inkOf(r.color)}">${esc(r.name)}</th><td class="num">${cell(r.f.easy)}</td><td class="num">${cell(r.f.fast)}</td><td class="num">${fixed(r.f.minutes / 60)} 小时</td></tr>`).join('');
  // 脚印图：两个速度档各一排
  const strideRows = [];
  if (Number.isFinite(f.overall.easy.spm)) strideRows.push({ key: 'e', name: `慢跑档 ${pace(f.bands.easy.center)}/km`, v: f.bands.easy.center, spm: f.overall.easy.spm, color: GLASS });
  if (f.bands.fast && Number.isFinite(f.overall.fast.spm)) strideRows.push({ key: 'f', name: `快跑档 ${pace(f.bands.fast.center)}/km`, v: f.bands.fast.center, spm: f.overall.fast.spm, color: MADDER });
  const strides = strideRows.length ? strideStrip(strideRows, { seconds: STRIDE_SECONDS, width: 940 }) + `<p class="cap">慢跑和快跑各跑 ${STRIDE_SECONDS} 秒留下的脚印，左右脚分在两边。脚印隔多远，步子就有多大；两排用的是同一把尺。</p>` : '';
  const sh = f.share;
  const stridePct = sh ? 100 - Math.round(sh.cadence * 100) : NaN;
  const answer = sh
    ? `<div class="big">${bigNum(`${stridePct}%`)}<small>来自步幅</small></div>
  ${stridePct >= 0 && stridePct <= 100 ? `<div class="prop" aria-hidden="true"><div class="c" style="width:${100 - stridePct}%"></div><div class="s" style="width:${stridePct}%"></div></div>` : ''}
  <div class="proplab"><span>步频 ${100 - stridePct}%</span><em>从 ${pace(sh.from)} 提到 ${pace(sh.to)} 的这段提速里</em></div>`
    : '<p class="say">快跑的数据还不够，分不出提速靠的是哪一样。</p>';
  const facts = [
    `速度每快 1 米/秒（差不多从 5:33 提到 4:10），步频涨 ${nb(`${fixed(f.slope)} 步/分`)}。`,
    f.late.n ? `${f.late.n} 次 50 分钟以上的长跑里，跑到后段步频一般变化 ${nb(`${f.late.median >= 0 ? '+' : ''}${fixed(f.late.median)} 步/分`)}，明显掉下来（超过 2 步）的有 ${nb(`${f.late.drops} 次`)}。` : '还没有 50 分钟以上的长跑，看不出跑久了步频掉不掉。',
    `这里用的是 ${f.runs} 次路跑里 ${nb(`${fixed(f.hours)} 小时`)}的平路数据（坡度 3% 以内）。触地时间、上下起伏、左右平衡这些，导出的文件里没有。步频高低因人而异，这里只看它怎么变，不评好坏。`,
  ];
  const left = `${answer}
  <div class="side">${facts.map((s) => `<p>${s}</p>`).join('')}</div>`;
  const right = `${strides}
  <div class="legend-row">${legend}</div>
  <div class="duo">${cadChart}${strideChart}</div>
  <table class="grid-table"><thead><tr><th>什么时候</th><th>慢跑档 ${esc(band(f.bands.easy))} 的步频</th><th>${f.bands.fast ? `快跑档 ${esc(band(f.bands.fast))} 的步频` : '快跑档（还没有够快的数据）'}</th><th>用了多少数据</th></tr></thead><tbody>${rows}
  <tr class="sep"><th>全部数据</th><td class="num">${cell(f.overall.easy)}</td><td class="num">${cell(f.overall.fast)}</td><td class="num">${fixed(f.hours)} 小时</td></tr></tbody></table>`;
  return row('03', 'q3', Q, left, right);
}

// ── 04 这些数靠得住吗 ───────────────────────────────────────────────

/** 回测：每一次的误差是一根从中线往左或往右伸的色条。 */
function backtestBars(bt) {
  const scale = Math.max(10, Math.ceil(Math.max(...bt.map((b) => Math.abs(b.errPct)))));
  const rows = bt.map((b) => {
    const w = (Math.abs(b.errPct) / scale) * 50;
    const pos = `${b.errPct >= 0 ? 'left' : 'right'}:50%;width:${w.toFixed(2)}%`;
    return `<div class="btrow"><span class="lab"><b>${esc(effortName(b.effort.m))}</b> ${esc(b.day)}</span><span class="act">实际 ${duration(b.actual)} · 预测 ${duration(b.predicted)}</span><span class="track"><i class="${Math.abs(b.errPct) > 5 ? 'far' : 'near'}" style="${pos}"></i></span><span class="val">${b.errPct > 0 ? '+' : '−'}${fixed(Math.abs(b.errPct))}%</span></div>`;
  });
  return `<div class="bt">${rows.join('')}<div class="btrow axis"><span class="lab"></span><span class="act"></span><span class="track"><em class="l">猜快了</em><em class="c">0</em><em class="r">猜慢了</em></span><span class="val">±${scale}%</span></div></div>
<p class="cap">绿的是误差不超过 5%，红的是超过 5%。往左是预测比实际快，往右是比实际慢。</p>`;
}

const DOORS = [
  ['pbs', '训练里的最好成绩', (rep) => `${rep.pbs.length} 个距离，假成绩可以划掉`],
  ['acts', '全部活动', (rep) => `${rep.overview.total} 个，其中路跑 ${rep.overview.byKind.road || 0} 次`],
  ['settings', '设置', (rep) => Number.isFinite(rep.overview.hrMax) ? `最大心率 ${rep.overview.hrMax}${rep.overview.hrMaxEstimated ? '（估计）' : ''}，静息 ${rep.overview.hrRest}` : '心率设置、统计窗口和导入记录'],
  ['methods', '方法和依据', () => '这些数是怎么算的，参考了哪些研究'],
];

export function trustRow(rep, state) {
  const Q = '这些数，<br>靠得住吗？';
  const bt = rep.backtest;
  const o = rep.overview;
  const mae = bt.length ? bt.reduce((s, b) => s + Math.abs(b.errPct), 0) / bt.length : NaN;
  const answer = bt.length
    ? `<div class="big">${bigNum(`${fixed(mae)}%`)}<small>平均差这么多</small></div>
  <p class="say">挑出 ${bt.length} 次像是拼尽全力的跑步，只用它之前的数据去猜成绩，再和实际比。</p>`
    : '<p class="say">还没有合适的记录能把预测和实跑放在一起比较，暂不报误差。</p>';
  const left = `${answer}
  <div class="side">
    ${Number.isFinite(o.hrMax) ? `<p>${nb(`最大心率 ${o.hrMax} 次/分`)}，${o.hrMaxEstimated ? '是从你的记录里估的。知道自己的实测值的话，去“设置”里改一下会更准' : '是你自己填的'}。</p>` : '<p>这些记录里没有心率，估不出最大心率。自己填一个也不管用：要的是跑步时的心率。</p>'}
    ${Number.isFinite(o.k) ? `<p>心率模型直接推出来的数，要乘一个校准系数才对得上实跑成绩，乘完才是心率推算跑力。现在的校准系数是 ${fixed(o.k, 2)}，是拿 ${nb(`${o.calibrationPoints} 周的数据`)}对出来的。</p>` : ''}
  </div>`;
  const doors = `<div class="doors">${DOORS.map(([k, name, sub]) => `<button type="button" class="door" data-act="toggle" data-k="${k}" aria-expanded="${isOpen(state, k)}"><b>${name}</b><span>${esc(sub(rep))}</span></button>`).join('')}</div>`;
  const panels = [isOpen(state, 'pbs') ? pbHtml(rep, state) : '', isOpen(state, 'acts') ? activitiesHtml(rep, state) : '', isOpen(state, 'settings') ? settingsHtml(rep, state) : '', isOpen(state, 'methods') ? `<section class="panel about">${methodsHtml(true)}</section>` : ''].join('');
  return row('04', 'q4', Q, left, (bt.length ? backtestBars(bt) : '') + doors, panels ? `<div class="panels">${panels}</div>` : '');
}

function settingsHtml(rep, state) {
  const o = rep.overview;
  const res = state.res;
  const kinds = Object.entries(o.byKind)
    .map(([k, n]) => `${KIND_LABEL[k] || k} ${n}`)
    .join('，');
  return `<section class="panel overview">
  <h3>设置</h3>
  <form class="settings" data-form="settings" onsubmit="return false">
    <label>最大心率 <input name="hrMax" type="number" min="140" max="230" placeholder="${Number.isFinite(res.hrMax) ? res.hrMax : '未测得'}" value="${esc(state.settings.hrMax ?? '')}"></label>
    <label>静息心率 <input name="hrRest" type="number" min="30" max="100" value="${esc(state.settings.hrRest)}"></label>
    <label>统计窗口 <select name="windowDays">${[28, 42, 56, 84].map((d) => `<option value="${d}"${+state.settings.windowDays === d ? ' selected' : ''}>往前 ${d / 7} 周</option>`).join('')}</select></label>
    <button type="button" data-act="recompute">重新算</button>
  </form>
  <div class="cards">
    <div class="card"><b>${o.byKind.road || 0}</b><span>次路跑（${esc(o.from)} 到 ${esc(o.to)}）</span></div>
    <div class="card"><b>${fixed(o.hrMax, 0)}</b><span>最大心率${o.hrMaxEstimated && Number.isFinite(o.hrMax) ? nb('（根据记录估计）') : ''}</span></div>
    <div class="card"><b>${res.overall ? `${o.tau} 秒` : '—'}</b><span>加速以后，心率大约过这么久才跟上来</span></div>
    <div class="card"><b>${fixed(o.k, 2)}</b><span>校准系数${nb(`（拿 ${o.calibrationPoints} 周的数据对出来）`)}：心率模型推出的数乘上它，就是心率推算跑力</span></div>
  </div>
  <p class="muted">${state.dupes?.length ? `有 ${state.dupes.length} 份重复记录只算了一次。` : ''}共 ${o.total} 条记录：${esc(kinds)}${o.failed ? `，另有 ${o.failed} 个读不了` : ''}。只有路跑会拿来分析。读的时候修掉了 ${o.repaired.toLocaleString()} 个坏点（一共 ${o.points.toLocaleString()} 个轨迹点）。${state.skipped && state.skipped.length ? `还有 ${state.skipped.length} 个不认识的文件，跳过了。` : ''}“统计窗口”是从某一周往前数的那几周：估那一周的 VDOT 跑力时，只用这几周里的路跑，越近的越算数。</p>
</section>`;
}

function pbHtml(rep, state) {
  const excluded = new Set(state.settings.excludeEfforts || []);
  const rows = rep.pbs
    .map((b) => {
      const list = b.top
        .map((e) => {
          const key = `${e.id}|${e.m}`;
          return `<span class="effort">${esc(e.day)} <b>${duration(e.timeS)}</b> <small>${pace(e.m / e.timeS)}/km${Number.isFinite(e.avgHr) ? `，心率 ${fixed(e.avgHr, 0)}${Number.isFinite(e.lastHr) ? `→${fixed(e.lastHr, 0)}` : '（末段缺失）'}` : ''}，${nb(`VDOT 跑力 ${fixed(e.vdot)}`)}</small> <button type="button" class="link" data-act="exclude" data-key="${esc(key)}" title="GPS 飘了之类的假成绩，划掉以后，算实跑跑力和短距离跑力时就不用它了">不算</button></span>`;
        })
        .join('');
      return `<tr><th>${esc(effortName(b.m))}</th><td><div class="efforts">${list}</div></td></tr>`;
    })
    .join('');
  const ex = [...excluded].map((k) => `<span class="chip">${esc(k.split('|')[0].slice(0, 18))} ${esc(effortName(+k.split('|')[1]))} <button type="button" class="link" data-act="unexclude" data-key="${esc(k)}">恢复</button></span>`).join(' ');
  return `<section class="panel pbs">
  <h3>训练里的最好成绩</h3>
  <p class="muted">从每次路跑里找出各个距离最快的一段（按表上的时间算，中途停下也计时）。不一定是拼尽全力跑的，但确实跑出来过，所以你至少有这个水平。心率写成“a→b”：整段的平均，和最后五分之一的平均；后一个接近最大心率时，可能已接近全力。最后的 VDOT 跑力是按这一段的成绩折算的。</p>
  <table class="pb"><tbody>${rows}</tbody></table>
  ${ex ? `<p>划掉不算的：${ex}</p>` : ''}
</section>`;
}

function activitiesHtml(rep, state) {
  const filter = state.filter || 'road';
  const rows = rep.activities
    .filter((a) => filter === 'all' || (a.ok && a.kind === 'road'))
    .reverse()
    .map((a) => {
      if (!a.ok) return `<tr class="faint"><td colspan="8">${esc(a.file)}：${esc(a.why)}</td></tr>`;
      const isRoad = a.kind === 'road';
      return `<tr class="${isRoad ? 'clickable' : 'faint'}${state.detailId === a.id ? ' active' : ''}"${isRoad ? ` data-act="detail" data-id="${esc(a.id)}"` : ''}>
<td>${esc(a.day)} ${esc(a.time)}</td><td>${esc(a.kindLabel)}${a.kindWhy ? ` <small>${esc(a.kindWhy)}</small>` : ''}</td><td class="num">${fixed(a.km, 2)}${a.distSource === 'gps' ? '<small>（按坐标）</small>' : ''}</td><td class="num">${duration(a.recS)}</td><td class="num">${pace(a.vRun)}</td><td class="num">${fixed(a.hrRun, 0)}${a.hr === 'partial' ? '<small>（部分）</small>' : ''}</td><td class="num">${fixed(a.decoupling)}${Number.isFinite(a.decoupling) ? '%' : ''}</td><td class="num">${a.repairs}</td></tr>`;
    })
    .join('');
  return `<section class="panel activities">
  <h3>全部活动</h3>
  <p><label><input type="radio" name="filter" data-act="filter" data-v="road"${filter === 'road' ? ' checked' : ''}> 只看路跑</label>
     <label><input type="radio" name="filter" data-act="filter" data-v="all"${filter === 'all' ? ' checked' : ''}> 全部（越野、室内、走路也列出来）</label>
     <span class="muted">点一行，能看那次跑步的心率和模型对不对得上（图出现在画的下面）。“后程掉速（有氧解耦）”一列：匀速跑 40 分钟以上时，后半程同样的心率跑出的速度比前半程慢了百分之几。</span></p>
  <div class="scroll"><table class="acts"><thead><tr><th>开始</th><th>类型</th><th class="num">公里</th><th class="num">用时</th><th class="num">跑动配速</th><th class="num">心率</th><th class="num" title="有氧解耦：匀速跑的后半程，同样的心率跑出的速度比前半程慢了百分之几">后程掉速</th><th class="num">修过的点</th></tr></thead><tbody>${rows}</tbody></table></div>
</section>`;
}

// ── 单次跑步的检查图 ────────────────────────────────────────────────

export function detailHtml(state) {
  const act = state.acts.find((a) => a.id === state.detailId);
  if (!act) return '';
  const d = runDetail(state.res, act);
  const step = Math.max(1, Math.round(d.n / 600));
  const hrPts = [];
  const modelPts = [];
  const pacePts = [];
  for (let i = 0; i < d.n; i += step) {
    const t = i / 60;
    hrPts.push([t, d.hr[i]]);
    modelPts.push([t, d.model[i]]);
    pacePts.push([t, d.veq[i] > 1.5 ? secPerKm(d.veq[i]) : NaN]);
  }
  const x = { min: 0, max: d.n / 60, format: (v) => `${v}′` };
  const hrs = hrPts.map(([, h]) => h).concat(modelPts.map(([, h]) => h));
  const [hmin, hmax] = extent(hrs, 0.05);
  const gapX = (step * 3) / 60 + 0.01;
  const measured = hrPts.some(([, h]) => Number.isFinite(h));
  const modeled = modelPts.some(([, h]) => Number.isFinite(h));
  const hrChart = measured ? lineChart({
    id: 'dhr',
    width: 940,
    height: 250,
    x,
    y: { min: hmin, max: hmax, label: '心率' },
    series: [
      { label: '实际心率', color: MADDER, width: 1.5, points: hrPts, gapX },
      ...(modeled ? [{ label: `模型估计（${d.period}，当日偏差 ${fixed(d.u)}）`, color: GLASS, width: 1.5, wash: false, points: modelPts, gapX }] : []),
    ],
    legend: true,
  }) : '';
  const ps = pacePts.map(([, p]) => p).filter((p) => p >= 150 && p <= 600);
  const [pmin, pmax] = ps.length ? extent(ps, 0.05) : [180, 480];
  const paceChart = lineChart({
    id: 'dpace',
    width: 940,
    height: 180,
    x,
    y: { min: pmin, max: pmax, invert: true, label: '折成平路的配速 /km', format: paceFmt, ticks: paceTicks(pmin, pmax, 4) },
    series: [{ color: INK, width: 1.3, wash: false, points: pacePts.map(([t, p]) => [t, p >= 150 && p <= 600 ? p : NaN]), gapX }],
  });
  const cadPts = [];
  for (let i = 0; i < d.n; i += step) {
    let sum = 0;
    let cnt = 0;
    for (let k = i; k < Math.min(d.n, i + step); k++) {
      const spm = d.cad[k] * d.cadScale;
      if (spm >= 140 && spm <= 220) (sum += spm), cnt++;
    }
    cadPts.push([i / 60, cnt ? sum / cnt : NaN]);
  }
  const cads = cadPts.map(([, c]) => c).filter(Number.isFinite);
  const [cmin, cmax] = extent(cads, 0.1);
  const cadChart = cads.length > 10 ? lineChart({ id: 'dcad', width: 940, height: 160, x, y: { min: cmin, max: cmax, label: '步频 步/分', format: (v) => v.toFixed(0) }, series: [{ color: VIOLET, width: 1.3, wash: false, points: cadPts, gapX }] }) : '';
  const s = act.summary;
  return `<div class="detail">
  <p><b>${esc(act.file)}</b>　${distance(s.distance)}，${duration(s.recS)}，爬升 ${fixed(s.up, 0)} 米。
  <button type="button" class="link" data-act="close-detail">关掉</button></p>
  ${hrChart}${paceChart}${cadChart}
  <p class="muted">${modeled ? '红线是手表记下的心率，蓝线是照你的配速推出来的。两条线离得远的那天，可能是天热、累了，也可能是手表没测准。' : measured ? '只画手表实际记录到的心率；空白处没有读数。' : '这次跑步没有可画的心率读数，只显示配速和已有的步频。'}</p>
</div>`;
}

// ── 方法和依据 ──────────────────────────────────────────────────────

/** open 为真时直接展开着（第四行的那扇门里用：门已经点开了，不该再点一次）。首页底下那一份合着。 */
export function methodsHtml(open = false) {
  return `<details${open ? ' open' : ''}><summary><h2>方法和依据</h2></summary>
<h3>先把数据洗干净</h3>
<p>手表批量导出的文件并不干净。拿高驰的 TCX 来说，每个字段大约有 0.5% 的点是坏的：数字掉了一位（心率 157 变成 15）、标签是空的、别的字段的值串了进来（纬度里写着经度）、时间戳跳到另一天。时间和累计距离本来只会往前走，所以先挑出“最长的一串不往回走的点”当可信的，其余的按前后补上；心率和海拔用滑动中位数去掉孤零零的尖刺。速度不看文件里写的那个字段（单位不统一，也会坏），而是用累计距离一秒一秒减出来。文件里没有累计距离时（多数 GPX），就用经纬度算。</p>
<h3>哪些算路跑</h3>
<p>只分析路跑。没有 GPS 的（跑步机、室内）距离通常是手表根据手臂摆动估的，配速不可靠；每公里爬升超过 20 米的算越野；跑的时候步频不到 140 步/分，或者跑动时间不到三成的，算走路或徒步。</p>
<h3>心率和配速的关系</h3>
<p>你一加速，心率不会马上跟上，而是慢慢追上去。这里把它当成一个追赶的过程：实际心率以某个快慢（时间常数 τ）去追“稳下来该有的心率”。稳下来的心率 = 这个统计窗口的基本水平 + 当天的偏差 + 一条随速度上升的折线 + 心率漂移（每多跑一小时，同配速心率高几次/分）× 已经跑了几小时。统计窗口是从某一周往前数的几周（默认 6 周），每一周都用它自己的统计窗口里的路跑拟合一遍，越近的跑步分量越重。坡度先用 Minetti 等（2002）的跑步耗能公式折成平路上的速度。τ 定下来以后，其余的都是直线关系，直接用最小二乘解；τ 则是一格一格试出来的。“当天的偏差”装的是气温、疲劳、睡眠、表带松紧这些当天才有的东西，会被往 0 拉。每个统计窗口的斜率和心率漂移也会被往全部数据的结果上拉，免得数据少的那几周线乱弯。</p>
<p>跑久了同样的配速心率会慢慢升高，主要是体温上去了、出汗使血浆量减少，心脏每一下泵出的血也可能减少（Coyle 与 González-Alonso，2001）。气温的影响很大（Ely 等，2007），但这里没有用温度，夏天的热会被算进“这个统计窗口的基本水平”，所以夏天的你看起来会弱一点。</p>
<h3>从心率到成绩</h3>
<p>心率推算跑力：储备心率用了百分之几，储备摄氧量大致也用了百分之几（Swain 与 Leutholtz，1997）。取模型在 60% 到 92% 储备心率之间的配速，用 Daniels 的跑步耗氧公式倒推出“跑步的最大摄氧量”，和 VDOT 跑力是同一个口径。这一步很吃最大心率、静息心率和个人差异，所以还要乘一个校准系数：数据够的那些周里，“这几周实跑成绩折算的 VDOT 跑力 ÷ 心率模型直接推出的数”的中位数。</p>
<p>那一周的 VDOT 跑力，取心率推算跑力和实跑跑力（按最近 12 周 3 公里以上最快一段的成绩折算）里高的那个，再用 Daniels 与 Gilbert（1979）的公式换成各个距离的成绩。距离一长还要看耐力：10 公里以上，按 Tanda（2011）用周跑量（近 8 周平均）和平均训练配速估出的全马成绩往慢里调。3 公里以下，如果短距离跑力（按最近 12 周 800 米到 2 公里最快一段的成绩折算）更高，就往快里调。每个成绩的参考范围上下至少各留 ${Math.round(BAND * 100)}%。常见的 Riegel 公式（指数 1.06）对周跑量不大的业余跑者来说，全马会估得太乐观（Vickers 与 Vertosick，2016），这里不直接用。</p>
<h3>步频和步幅</h3>
<p>把每次路跑切成 10 秒一块，只留平路（坡度 3% 以内）、在跑、步频读数正常的块。步幅 = 速度 ÷ 步频。要比“同样的配速”时，用两个固定的速度档：慢跑档围着全部数据里偏慢的速度（第 30 百分位），快跑档围着偏快的（第 90 百分位）。看跑久了步频掉不掉时，先按“每快 1 米/秒步频涨多少”把步频折到同一个配速，再拿后三分之一和前三分之一比。手表的步频一格是 2 步/分，差一两步不必当真。</p>
<h3>哪些地方要打折扣</h3>
<ul><li>没有考虑气温和海拔。</li><li>肌肉耐不耐跑，没法从心率和配速直接量出来，只能看心率漂移、后程掉速（有氧解耦）、周跑量这些侧面的迹象。</li><li>预测的前提是：你为这个距离专门练过，比赛那天状态正常。数据太少的那几周（画上起雾的地方）不给预测。</li><li>手腕上的光电心率在间歇跑、冬天、出汗少的时候容易测不准，单次跑步的检查图里看得出来。</li></ul>
<h3>参考文献</h3>
<ol class="refs">
<li>Minetti AE, Moia C, Roi GS, Susta D, Ferretti G. Energy cost of walking and running at extreme uphill and downhill slopes. J Appl Physiol. 2002;93(3):1039–1046. doi:10.1152/japplphysiol.01177.2001</li>
<li>Coyle EF, González-Alonso J. Cardiovascular drift during prolonged exercise: new perspectives. Exerc Sport Sci Rev. 2001. doi:10.1249/00003677-200104000-00009</li>
<li>Ely MR, Cheuvront SN, Roberts WO, Montain SJ. Impact of weather on marathon-running performance. Med Sci Sports Exerc. 2007. doi:10.1249/mss.0b013e31802d3aba</li>
<li>Tanda G. Prediction of marathon performance time on the basis of training indices. J Hum Sport Exerc. 2011;6(3):511–520. doi:10.4100/jhse.2011.63.05</li>
<li>Joyner MJ, Coyle EF. Endurance exercise performance: the physiology of champions. J Physiol. 2008;586:35–44. doi:10.1113/jphysiol.2007.143834</li>
<li>Vickers AJ, Vertosick EA. An empirical study of race times in recreational endurance runners. BMC Sports Sci Med Rehabil. 2016;8. doi:10.1186/s13102-016-0052-y</li>
<li>Swain DP, Leutholtz BC. Heart rate reserve is equivalent to %VO2 reserve, not to %VO2max. Med Sci Sports Exerc. 1997.（没能联网核对）</li>
<li>Daniels J, Gilbert J. Oxygen Power: Performance Tables for Distance Runners. 1979.（没能联网核对；公式算出的成绩和 Daniels 的 VDOT 表对得上，见测试）</li>
<li>Riegel PS. Athletic records and human endurance. American Scientist. 1981.（没能联网核对）</li>
</ol>
<p class="muted">前 6 条的题名、期刊、年份用 Crossref 核对过。Minetti 的多项式系数和 Tanda 的公式系数是凭记忆写的，没有对照原文。</p>
</details>`;
}
