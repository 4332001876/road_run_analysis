// 页面渲染：state → HTML 字符串。纯函数，不碰 DOM，测试里直接对字符串断言。

import { lineChart, extent, monthTicks, paceTicks, esc, inkOf, swatch, COLORS, INK, LEAF, MADDER, GLASS, OCHRE, VIOLET, TEAL } from './charts.js';
import { abilityChart, strideStrip } from './plots.js';
import { pace, duration, fixed, distance, effortName } from '../core/format.js';
import { HR_GRID, hrPaceCurve, runDetail, KIND_LABEL } from '../core/report.js';
import { BAND } from '../core/analysis.js';
import { frontispiece, withPlates } from './ornaments.js';

/** 卷首图。进场动画由外层的 .enter 决定，只有首页带：报告页每次操作都整页重画，进场动画会反复播放。 */
const frontis = (caption) => `<figure class="frontis">${frontispiece()}<figcaption>${caption}</figcaption></figure>`;

const DAY = 86400e3;
const paceFmt = (s) => {
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.round(s - m * 60)).padStart(2, '0')}`;
};
const secPerKm = (v) => 1000 / v;

export function render(state) {
  if (state.phase === 'idle' || state.phase === 'error') return renderLanding(state);
  if (state.phase === 'loading') return renderLoading(state);
  return renderReport(state);
}

const fileInputs = () =>
  '<input type="file" id="file-input" accept=".zip,.tcx" multiple hidden>' + '<input type="file" id="dir-input" webkitdirectory multiple hidden>';

function renderLanding(state) {
  return `<main class="landing enter">
  ${frontis('卷首 · 温室、园圃与标本')}
  <h1>路跑能力分析</h1>
  <p>读入手表导出的 TCX（高驰导出的 zip 包可以直接用），分析不同时期各心率能跑多快，并预测各距离的成绩。数据只在本机浏览器里处理，不上传。</p>
  <div class="drop" data-act="pick">
    <p><strong>把 zip 或 TCX 文件拖到这里</strong></p>
    <p><button type="button" data-act="pick">选择 zip / TCX 文件</button> <button type="button" data-act="pick-dir">选择文件夹</button></p>
  </div>
  ${state.error ? `<p class="error">${esc(state.error)}</p>` : ''}
  ${fileInputs()}
  <section class="about">${methodsHtml()}</section>
</main>`;
}

function renderLoading(state) {
  const p = state.progress || { done: 0, total: 0, name: '' };
  const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
  return `<main class="landing"><h1>路跑能力分析</h1>
  <p>${p.stage === 'analyze' ? '正在拟合心率模型、计算各时期指标……' : `正在读取 ${p.done} / ${p.total}：${esc(p.name || '')}`}</p>
  <div class="progress"><div style="width:${pct}%"></div></div></main>`;
}

function renderReport(state) {
  const rep = state.report;
  const res = state.res;
  return `<header class="top">
  <h1>路跑能力分析</h1>
  <form class="settings" data-form="settings" onsubmit="return false">
    <label>最大心率 <input name="hrMax" type="number" min="140" max="230" placeholder="${res.hrMax}" value="${esc(state.settings.hrMax ?? '')}"></label>
    <label>静息心率 <input name="hrRest" type="number" min="30" max="100" value="${esc(state.settings.hrRest)}"></label>
    <label>时期长度 <select name="windowDays">${[28, 42, 56, 84].map((d) => `<option value="${d}"${+state.settings.windowDays === d ? ' selected' : ''}>${d / 7} 周</option>`).join('')}</select></label>
    <button type="button" data-act="recompute">重新计算</button>
    <button type="button" data-act="pick" class="secondary">换数据</button>
  </form>
  ${fileInputs()}
</header>
<main class="report">
${frontis('卷首 · 温室、园圃与标本')}
${state.note ? `<p class="note">${esc(state.note)}</p>` : ''}
${overviewHtml(rep, state)}
${withPlates(
  [currentHtml(rep, res), trendHtml(rep, res), periodsHtml(rep, res), enduranceHtml(rep, res), formHtml(rep, res), pbHtml(rep, state), backtestHtml(rep), activitiesHtml(rep, state)].join('\n'),
)}
<section class="about">${methodsHtml()}</section>
</main>`;
}

function overviewHtml(rep, state) {
  const o = rep.overview;
  const kinds = Object.entries(o.byKind)
    .map(([k, n]) => `${KIND_LABEL[k] || k} ${n}`)
    .join('，');
  return `<section class="overview">
  <div class="cards">
    <div class="card"><b>${o.byKind.road || 0}</b><span>次路跑（${esc(o.from)} ~ ${esc(o.to)}）</span></div>
    <div class="card"><b>${o.hrMax}</b><span>最大心率${o.hrMaxEstimated ? '（从数据估计，可在上面改）' : ''}</span></div>
    <div class="card"><b>${o.tau} 秒</b><span>心率响应时间常数 τ</span></div>
    <div class="card"><b>${fixed(o.k, 2)}</b><span>心率推算 → 实测的标定系数（${o.calibrationPoints} 个时期）</span></div>
  </div>
  <p class="muted">共 ${o.total} 个活动：${esc(kinds)}${o.failed ? `，${o.failed} 个读不了` : ''}。只有路跑进入分析。清洗时修掉了 ${o.repaired.toLocaleString()} 个坏点（共 ${o.points.toLocaleString()} 个轨迹点）。${state.skipped && state.skipped.length ? `跳过了 ${state.skipped.length} 个非 TCX 文件。` : ''}</p>
</section>`;
}

function currentHtml(rep, res) {
  const p = rep.latest;
  if (!p) return '<section><h2>当前能力</h2><p>最近的数据不足以拟合心率模型（需要 6 周内至少 3 次路跑、1.5 小时跑动）。</p></section>';
  const rows = rep.distances
    .map((d) => {
      const pr = p.predictions[d.key];
      if (!pr) return '';
      return `<tr${pr.caveat ? ' class="caveat"' : ''}><td>${esc(d.label)}</td><td class="num big">${duration(pr.time)}</td><td class="num">${duration(pr.lo)} ~ ${duration(pr.hi)}</td><td class="num">${pace(d.m / pr.time)}</td><td>${esc(pr.method)}${pr.caveat ? `<br><small class="warn">${esc(pr.caveat)}</small>` : ''}</td></tr>`;
    })
    .join('');
  const pe = p.perfEffort;
  const vol = p.volume;
  const thin = p.nRuns < 6 || p.runHours < 4;
  return `<section class="current">
  <h2>当前能力（截至 ${esc(p.day)}）</h2>
  <p class="${thin ? 'note' : 'muted'}">依据此前 ${res.opts.windowDays / 7} 周的 ${p.nRuns} 次路跑、${fixed(p.runHours)} 小时跑动数据。${thin ? '数据偏少，心率模型主要靠全部历史数据的形状撑着，结果只能粗看。' : ''}</p>
  <div class="layers">
    <div><b>${fixed(p.vdotAerobic)}</b><span>有氧估计<br><small>心率模型推算 × 标定</small></span></div>
    <div><b>${fixed(p.vdotPerf)}</b><span>近 12 周实测<br><small>${pe ? `${esc(pe.day)} ${esc(effortName(pe.m))} ${duration(pe.timeS)}` : '无 3 km 以上段落'}</small></span></div>
    <div><b>${fixed(p.vdotShort)}</b><span>速度储备<br><small>1–2 km 最佳段落</small></span></div>
    <div><b>${fixed(vol.weeklyKm, 0)} km</b><span>近 8 周周跑量<br><small>最长一次 ${fixed(vol.longestKm, 1)} km</small></span></div>
  </div>
  <table class="pred"><thead><tr><th>距离</th><th>预测</th><th>区间</th><th>配速</th><th>依据</th></tr></thead><tbody>${rows}</tbody></table>
  ${rep.ability ? abilityChart(rep.ability) + `<p class="muted">上图把预测和实际跑出过的段落放在同一根配速轴上。点在线的下方，是训练里那一段比预测的比赛配速慢——训练不是比赛，这很正常；点贴着线或在线的上方，说明这个配速已经做到过。点一下圆点可以看那次跑步。</p>` : ''}
  <p class="muted">数字是 VDOT（Daniels 的跑步能力指数）。预测取“有氧估计”和“实测”中较高的那个为基础；10 km 以上再按跑量和训练配速（Tanda 公式）放慢，3 km 以下按速度储备加快。区间至少 ±${Math.round(BAND * 100)}%，这是回测的平均误差。没有校正气温：主要在热天训练的时期，预测偏保守。</p>
</section>`;
}

function trendHtml(rep, res) {
  const tl = rep.timeline.filter((p) => p.ok);
  if (!tl.length) return '';
  const tz = res.opts.tzOffsetMin;
  const x = { min: tl[0].endMs - 7 * DAY, max: tl[tl.length - 1].endMs + 7 * DAY };
  x.ticks = monthTicks(x.min, x.max, tz);
  const vals = tl.flatMap((p) => [p.vdotAerobic, p.vdotPerf, p.vdot]);
  const [ymin, ymax] = extent(vals, 0.08);
  const sel = new Map(rep.selected.map((i, k) => [i, COLORS[k % COLORS.length]]));
  const gap = 10 * DAY;
  const vdotChart = lineChart({
    id: 'vdot',
    height: 340,
    x,
    y: { min: ymin, max: ymax, label: 'VDOT', format: (v) => v.toFixed(0) },
    series: [
      { label: '有氧估计', color: LEAF, width: 1.5, points: tl.map((p) => [p.endMs, p.vdotAerobic]), gapX: gap },
      { label: '近 12 周实测', color: MADDER, points: tl.map((p) => [p.endMs, p.vdotPerf]), gapX: gap, step: true, width: 1.5, dash: '5 3' },
      { label: '当前能力', color: INK, points: tl.map((p) => [p.endMs, p.vdot]), gapX: gap, width: 2.4 },
    ],
    vlines: rep.selected.map((i) => ({ x: rep.timeline[i].endMs, color: sel.get(i) })),
    dots: tl.map((p) => {
      const i = rep.timeline.indexOf(p);
      return {
        x: p.endMs,
        y: p.vdot,
        r: sel.has(i) ? 6.5 : 3.6,
        color: sel.get(i) || INK,
        act: 'period',
        data: { i },
        title: `${p.day}：当前 ${fixed(p.vdot)}，有氧 ${fixed(p.vdotAerobic)}，实测 ${fixed(p.vdotPerf)}；${p.nRuns} 次路跑 ${fixed(p.runHours)} 小时（点击加入/移出对比）`,
      };
    }),
    endLabels: true,
  });
  const keys = [
    ['5k', '5 km', 5000],
    ['10k', '10 km', 10000],
    ['hm', '半马', 21097.5],
    ['fm', '全马', 42195],
  ];
  // 全马的预测区间也要算进纵轴范围，不然色带会被图框裁掉
  const paces = tl.flatMap((p) => [...keys.map(([k, , m]) => (p.predictions[k] ? p.predictions[k].time / (m / 1000) : NaN)), ...(p.predictions.fm ? [p.predictions.fm.lo / 42.195, p.predictions.fm.hi / 42.195] : [])]);
  const [pmin, pmax] = extent(paces, 0.06);
  const paceChart = lineChart({
    id: 'racepace',
    height: 320,
    x,
    y: { min: pmin, max: pmax, invert: true, label: '预测比赛配速 /km（越往上越快）', format: paceFmt, ticks: paceTicks(pmin, pmax, 6) },
    series: keys.map(([k, label, m], j) => ({
      label,
      color: COLORS[j],
      points: tl.map((p) => [p.endMs, p.predictions[k] ? p.predictions[k].time / (m / 1000) : NaN]),
      band: k === 'fm' ? tl.filter((p) => p.predictions.fm).map((p) => [p.endMs, p.predictions.fm.lo / 42.195, p.predictions.fm.hi / 42.195]) : null,
      gapX: gap,
    })),
    endLabels: true,
  });
  return `<section class="trend">
  <h2>各时期能力</h2>
  <p class="muted">每周算一次，每次只用此前 ${res.opts.windowDays / 7} 周的路跑（越近权重越大），所以图上每个点是一个“时期”。带颜色的大点和竖虚线是正在对比的几个时期：后面“不同时期：各心率能跑多快”和“步频与步幅”两章里，同一颜色的曲线和表格列就是它们。<b>点任意一个点</b>把那个时期加进去，再点一次移出。${rep.selected.length ? `<button type="button" class="link" data-act="reset-periods">恢复默认对比</button>` : ''}</p>
  ${vdotChart}
  ${paceChart}
  <p class="muted">全马那道宽的色带是预测区间。数据不足的周（断开处）不给预测。</p>
</section>`;
}

function periodsHtml(rep, res) {
  if (!rep.periods.length) return '';
  const curves = rep.periods.map((p) => p.curve);
  const allV = curves.flat().map(([, v]) => secPerKm(v));
  const [pmin, pmax] = extent(allV, 0.05);
  const hrs = curves.flat().map(([h]) => h);
  const [hmin, hmax] = [Math.min(...hrs, 140) - 2, Math.max(...hrs, 175) + 2];
  const latest = rep.periods[rep.periods.length - 1];
  const late = res.timeline[latest.index].model ? hrPaceCurve(res.timeline[latest.index].model, 1) : [];
  const chart = lineChart({
    id: 'hrpace',
    height: 390,
    x: { min: hmin, max: hmax, label: '心率', format: (v) => `${v}` },
    y: { min: pmin, max: pmax, invert: true, label: '稳态配速 /km（平地、刚开始跑）', format: paceFmt, ticks: paceTicks(pmin, pmax, 6) },
    series: [
      ...rep.periods.map((p, k) => ({ label: `${p.fromDay.slice(2)}~${p.day.slice(2)}`, color: COLORS[k % COLORS.length], points: p.curve.map(([h, v]) => [h, secPerKm(v)]) })),
      { label: '最近时期·跑 1 小时后', color: COLORS[(rep.periods.length - 1) % COLORS.length], dash: '5 4', width: 1.5, points: late.map(([h, v]) => [h, secPerKm(v)]) },
    ],
    // 各条线的末端都挤在右上角，逐条标注会牵出一把交叉的线；右下角是空的，按时间先后列在那里
    key: 'se',
  });
  const head = rep.periods.map((p, k) => `<th style="color:${inkOf(COLORS[k % COLORS.length])}">${esc(p.fromDay.slice(5))}~${esc(p.day.slice(5))}<br><small>${p.nRuns} 次 ${fixed(p.runHours)} 小时</small></th>`).join('');
  const body = HR_GRID.map((hr, r) => {
    const cells = rep.periods.map((p) => {
      const c = p.rows[r];
      if (!c || !Number.isFinite(c.v)) return '<td class="num">—</td>';
      return `<td class="num${c.inRange ? '' : ' faint'}" title="${c.inRange ? '' : '超出这个时期的训练速度范围，是外推的'}">${pace(c.v)}</td>`;
    });
    return `<tr><th>${hr}</th>${cells.join('')}</tr>`;
  }).join('');
  const extra = rep.periods.map((p) => `<td class="num">${fixed(p.drift)}</td>`).join('');
  const vd = rep.periods.map((p) => `<td class="num">${fixed(p.vdot)}</td>`).join('');
  return `<section class="periods">
  <h2>不同时期：各心率能跑多快</h2>
  <p class="muted">这是从心率动力学模型里取出的“稳态”关系：已经扣除心率滞后（时间常数 ${res.tau} 秒）、坡度（换算成平地等效配速）、当天状态，并按刚开始跑（漂移为 0）计算。灰色是超出该时期训练速度范围的外推值。乳酸阈以上心率不再稳定，那一段（通常是最高的几档）只作参考。</p>
  ${chart}
  <table class="grid-table"><thead><tr><th>心率</th>${head}</tr></thead><tbody>${body}
  <tr class="sep"><th>漂移 bpm/时</th>${extra}</tr><tr><th>当前 VDOT</th>${vd}</tr></tbody></table>
</section>`;
}

function enduranceHtml(rep, res) {
  const tl = rep.timeline.filter((p) => p.ok);
  if (!tl.length) return '';
  const tz = res.opts.tzOffsetMin;
  const x = { min: tl[0].endMs - 7 * DAY, max: tl[tl.length - 1].endMs + 7 * DAY };
  x.ticks = monthTicks(x.min, x.max, tz);
  const gap = 10 * DAY;
  const drift = lineChart({
    id: 'drift',
    width: 330,
    height: 236,
    x,
    y: { min: Math.min(-2, ...tl.map((p) => p.drift)), max: Math.max(8, ...tl.map((p) => p.drift)), label: '心率漂移 bpm/小时' },
    series: [{ color: OCHRE, points: tl.map((p) => [p.endMs, p.drift]), gapX: gap }],
    hlines: [{ y: 0 }],
  });
  const dc = rep.decouplings;
  const dec = lineChart({
    id: 'decouple',
    width: 330,
    height: 236,
    x,
    y: { min: Math.min(-2, ...dc.map((d) => d.pct)), max: Math.max(10, ...dc.map((d) => d.pct)), label: '有氧解耦 %（匀速跑 ≥ 40 分钟）' },
    hlines: [{ y: 5, color: LEAF }],
    dots: dc.map((d) => ({ x: d.startMs, y: d.pct, color: d.pct < 5 ? LEAF : MADDER, act: 'detail', data: { id: d.id }, title: `${d.day}：${fixed(d.pct)}%，${fixed(d.minutes, 0)} 分钟` })),
  });
  const vol = lineChart({
    id: 'volume',
    width: 330,
    height: 236,
    x,
    y: { min: 0, max: Math.max(10, ...rep.timeline.map((p) => p.volume.weeklyKm)) * 1.1, label: '近 8 周平均周跑量 km（只算路跑）' },
    series: [{ color: TEAL, points: rep.timeline.map((p) => [p.endMs, p.volume.weeklyKm]) }],
  });
  return `<section class="endurance">
  <h2>耐力</h2>
  <p class="muted">漂移是模型里“每跑 1 小时，同配速心率升高多少”，越小说明长时间维持配速的能力越好（也受气温影响）。有氧解耦是 Friel 的 Pa:HR：匀速跑后半程的“配速/心率”比前半程差多少，低于 5%（绿线）一般认为有氧耐力撑得住这个时长。点圆点可以看那次跑步。</p>
  <div class="trio">${drift}${dec}${vol}</div>
</section>`;
}

/** 速度轴（m/s，慢在左快在右），刻度标成整 30 秒的配速。 */
function speedAxis(vs) {
  const min = Math.min(...vs) - 0.08;
  const max = Math.max(...vs) + 0.08;
  const ticks = [];
  for (let s = 150; s <= 540; s += 30) if (1000 / s >= min && 1000 / s <= max) ticks.push({ v: 1000 / s, label: paceFmt(s) });
  return { min, max, ticks };
}

/** 落脚点图画几秒。 */
const STRIDE_SECONDS = 3;

/** 步频与步幅。 */
export function formHtml(rep, res) {
  const f = rep.form;
  if (!f || !f.curve.length) return '<section class="form"><h2>步频与步幅</h2><p class="muted">步频数据不足（需要至少半小时带步频读数的平路跑动）。</p></section>';
  const names = rep.periods.map((p) => `${p.fromDay.slice(2)}~${p.day.slice(2)}`);
  const pts = [f.curve, ...f.periods.map((p) => p.curve)].flat();
  const x = speedAxis(pts.map((p) => p.v));
  const series = (key) => [
    { label: '全部数据', color: INK, width: 2.4, points: f.curve.map((p) => [p.v, p[key]]) },
    ...f.periods.map((p, k) => ({ label: names[k], color: COLORS[k % COLORS.length], width: 1.4, dots: 2.7, wash: false, points: p.curve.map((q) => [q.v, q[key]]) })),
  ];
  const [smin, smax] = extent(pts.map((p) => p.spm), 0.1);
  const [lmin, lmax] = extent(pts.map((p) => p.stride), 0.08);
  const cadChart = lineChart({ id: 'cad', width: 480, height: 290, x: { ...x, label: '配速' }, y: { min: smin, max: smax, label: '步频 步/分', format: (v) => v.toFixed(0) }, series: series('spm') });
  const strideChart = lineChart({ id: 'stride', width: 480, height: 290, x: { ...x, label: '配速' }, y: { min: lmin, max: lmax, label: '步幅 米/步', format: (v) => v.toFixed(2) }, series: series('stride') });
  const legend = [{ label: '全部数据', color: INK }, ...names.map((n, k) => ({ label: n, color: COLORS[k % COLORS.length] }))]
    .map((it) => `<span>${swatch(it.color)}${esc(it.label)}</span>`)
    .join('');

  const runs = f.perRun;
  const tx = { min: runs[0].startMs - 7 * DAY, max: runs[runs.length - 1].startMs + 7 * DAY };
  tx.ticks = monthTicks(tx.min, tx.max, res.opts.tzOffsetMin);
  const band = (b) => `${pace(b.lo)}~${pace(b.hi)}`;
  const EASY = GLASS;
  const FAST = MADDER;
  const [bmin, bmax] = extent(runs.flatMap((r) => [r.easy, r.fast]), 0.1);
  const bandDots = (key, color, name) =>
    runs.filter((r) => Number.isFinite(r[key])).map((r) => ({ x: r.startMs, y: r[key], r: 3.2, cls: 'soft', color, act: 'detail', data: { id: r.id }, title: `${r.day}：${name} ${fixed(r[key], 0)} 步/分` }));
  const trend = lineChart({
    id: 'cadtrend',
    width: 480,
    height: 270,
    x: tx,
    y: { min: bmin, max: bmax, label: '每次跑步在固定配速档的步频 步/分', format: (v) => v.toFixed(0) },
    series: [{ label: `慢跑档 ${band(f.bands.easy)}`, color: EASY, points: [] }, ...(f.bands.fast ? [{ label: `快跑档 ${band(f.bands.fast)}`, color: FAST, points: [] }] : [])],
    dots: [...bandDots('easy', EASY, '慢跑档'), ...bandDots('fast', FAST, '快跑档')],
    legend: true,
  });
  const lates = runs.filter((r) => r.late);
  const ds = lates.map((r) => r.late.d);
  const late = lates.length
    ? lineChart({
        id: 'cadlate',
        width: 480,
        height: 270,
        x: tx,
        y: { min: Math.min(-5, ...ds) - 0.5, max: Math.max(5, ...ds) + 0.5, label: '长跑后段步频变化 步/分（≥ 50 分钟，折算到同配速）' },
        hlines: [{ y: 0 }, { y: -2, color: FAST }],
        series: [{ label: '后 1/3 比前 1/3；红线以下算明显下降', color: LEAF, points: [] }],
        dots: lates.map((r) => ({
          x: r.startMs,
          y: r.late.d,
          color: r.late.d < -2 ? FAST : LEAF,
          act: 'detail',
          data: { id: r.id },
          title: `${r.day}：${r.late.d >= 0 ? '+' : ''}${fixed(r.late.d)} 步/分，同时心率 ${r.late.dHr >= 0 ? '+' : ''}${fixed(r.late.dHr, 0)}；可用 ${fixed(r.late.minutes, 0)} 分钟`,
        })),
        legend: true,
      })
    : '';

  const cell = (c) => (Number.isFinite(c.spm) ? `${fixed(c.spm, 0)} <small>${fixed(c.minutes, 0)} 分钟</small>` : '—');
  const rows = f.periods
    .map((p, k) => `<tr><th style="color:${inkOf(COLORS[k % COLORS.length])}">${esc(names[k])}</th><td class="num">${cell(p.easy)}</td><td class="num">${cell(p.fast)}</td><td class="num">${fixed(p.minutes / 60)} 小时</td></tr>`)
    .join('');
  // 落脚点图：两个速度档各一排
  const strideRows = [];
  if (Number.isFinite(f.overall.easy.spm)) strideRows.push({ key: 'e', name: `慢跑档 ${pace(f.bands.easy.center)}/km`, v: f.bands.easy.center, spm: f.overall.easy.spm, color: EASY });
  if (f.bands.fast && Number.isFinite(f.overall.fast.spm)) strideRows.push({ key: 'f', name: `快跑档 ${pace(f.bands.fast.center)}/km`, v: f.bands.fast.center, spm: f.overall.fast.spm, color: FAST });
  const strides = strideRows.length ? strideStrip(strideRows, { seconds: STRIDE_SECONDS }) : '';
  const sh = f.share;
  const facts = [
    `速度每快 1 m/s（相当于从 5:33 提到 4:10），步频涨 ${fixed(f.slope)} 步/分。`,
    sh ? `从 ${pace(sh.from)} 提到 ${pace(sh.to)}，提速里步频贡献约 ${Math.round(sh.cadence * 100)}%，步幅贡献约 ${Math.round(sh.stride * 100)}%。` : '',
    f.late.n ? `${f.late.n} 次 50 分钟以上的跑步里，后段步频变化的中位数是 ${f.late.median >= 0 ? '+' : ''}${fixed(f.late.median)} 步/分，下降超过 2 步/分的有 ${f.late.drops} 次。` : '还没有 50 分钟以上的跑步，看不了后段步频。',
  ];
  return `<section class="form">
  <h2>步频与步幅</h2>
  <p class="muted">TCX 里和跑姿有关的只有步频；步幅由“速度 ÷ 步频”算出。用了 ${f.runs} 次路跑里 ${fixed(f.hours)} 小时的平路跑动（坡度 3% 以内，10 秒一块）。触地时间、垂直振幅、左右平衡、落地方式这些，TCX 里没有，这里看不出来。步频因人而异，这里只看它怎么变，不评判高低。</p>
  <ul class="facts">${facts.filter(Boolean).map((s) => `<li>${s}</li>`).join('')}</ul>
  ${strides ? strides + `<p class="muted">上图：从上往下看，用两个速度档各跑 ${STRIDE_SECONDS} 秒留下的脚印（左右脚分在两侧）。脚印的间距就是步幅（该档的中心速度 ÷ 该档步频的中位数），两排共用底下的米尺，脚印大小也按比例画。提速主要靠步子变大还是步子变快，数一数、量一量就看得出来。</p>` : ''}
  <div class="legend-row">${legend}</div>
  <div class="duo">${cadChart}${strideChart}</div>
  <table class="grid-table"><thead><tr><th>时期</th><th>慢跑档 ${esc(band(f.bands.easy))} 的步频</th><th>${f.bands.fast ? `快跑档 ${esc(band(f.bands.fast))} 的步频` : '快跑档（没有足够快的数据）'}</th><th>可用数据</th></tr></thead><tbody>${rows}
  <tr class="sep"><th>全部数据</th><td class="num">${cell(f.overall.easy)}</td><td class="num">${cell(f.overall.fast)}</td><td class="num">${fixed(f.hours)} 小时</td></tr></tbody></table>
  <div class="duo">${trend}${late}</div>
  <p class="muted">同一配速下步频变了，可能是刻意调整、换鞋，也可能只是状态不同，数据分不出原因。后段步频下降通常和疲劳有关；点圆点可以看那次跑步。</p>
</section>`;
}

function pbHtml(rep, state) {
  const excluded = new Set(state.settings.excludeEfforts || []);
  const rows = rep.pbs
    .map((b) => {
      const list = b.top
        .map((e) => {
          const key = `${e.id}|${e.m}`;
          return `<span class="effort">${esc(e.day)} <b>${duration(e.timeS)}</b> <small>${pace(e.m / e.timeS)}/km，心率 ${fixed(e.avgHr, 0)}→${fixed(e.lastHr, 0)}，VDOT ${fixed(e.vdot)}</small> <button type="button" class="link" data-act="exclude" data-key="${esc(key)}" title="GPS 漂移等原因导致的假成绩可以排除">排除</button></span>`;
        })
        .join('');
      return `<tr><th>${esc(effortName(b.m))}</th><td>${list}</td></tr>`;
    })
    .join('');
  const ex = [...excluded].map((k) => `<span class="chip">${esc(k.split('|')[0].slice(0, 18))} ${esc(effortName(+k.split('|')[1]))} <button type="button" class="link" data-act="unexclude" data-key="${esc(k)}">恢复</button></span>`).join(' ');
  return `<section class="pbs">
  <h2>训练里的最佳段落</h2>
  <p class="muted">从每次路跑里找出各距离的最快一段（按钟表时间，停表也算在内）。这些不一定是全力跑，但“做到过”，所以是能力的下限。心率“a→b”是整段平均和最后 20% 的平均，最后接近最大心率说明是全力。</p>
  <table class="pb"><tbody>${rows}</tbody></table>
  ${ex ? `<p>已排除：${ex}</p>` : ''}
</section>`;
}

function backtestHtml(rep) {
  const bt = rep.backtest;
  if (!bt.length) return '';
  const mae = bt.reduce((s, b) => s + Math.abs(b.errPct), 0) / bt.length;
  const rows = bt
    .map((b) => `<tr><td>${esc(b.day)}</td><td>${esc(effortName(b.effort.m))}</td><td class="num">${duration(b.actual)}</td><td class="num">${duration(b.predicted)}</td><td class="num ${Math.abs(b.errPct) > 5 ? 'bad' : ''}">${b.errPct > 0 ? '+' : ''}${fixed(b.errPct)}%</td></tr>`)
    .join('');
  return `<section class="backtest">
  <h2>回测</h2>
  <p class="muted">挑出看起来是全力的段落（前后 6 周内最快的），只用它之前的数据预测，再和实际比。平均绝对误差 ${fixed(mae)}%。正数表示预测偏慢（实际跑得比预测快）。</p>
  <table><thead><tr><th>日期</th><th>距离</th><th>实际</th><th>预测</th><th>误差</th></tr></thead><tbody>${rows}</tbody></table>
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
<td>${esc(a.day)} ${esc(a.time)}</td><td>${esc(a.kindLabel)}${a.kindWhy ? ` <small>${esc(a.kindWhy)}</small>` : ''}</td><td class="num">${fixed(a.km, 2)}</td><td class="num">${duration(a.recS)}</td><td class="num">${pace(a.vRun)}</td><td class="num">${fixed(a.hrRun, 0)}</td><td class="num">${fixed(a.decoupling)}${Number.isFinite(a.decoupling) ? '%' : ''}</td><td class="num">${a.repairs}</td></tr>`;
    })
    .join('');
  const detail = state.detailId ? detailHtml(state) : '';
  return `<section class="activities">
  <h2>活动</h2>
  <p><label><input type="radio" name="filter" data-act="filter" data-v="road"${filter === 'road' ? ' checked' : ''}> 只看路跑</label>
     <label><input type="radio" name="filter" data-act="filter" data-v="all"${filter === 'all' ? ' checked' : ''}> 全部（含越野、室内、走路）</label>
     <span class="muted">点一行可以看心率模型在那次跑步上的拟合。</span></p>
  ${detail}
  <div class="scroll"><table class="acts"><thead><tr><th>开始</th><th>类型</th><th>km</th><th>用时</th><th>跑动配速</th><th>心率</th><th>解耦</th><th>修复点</th></tr></thead><tbody>${rows}</tbody></table></div>
</section>`;
}

/** 单次跑步的检查图。 */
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
  const hrChart = lineChart({
    id: 'dhr',
    width: 940,
    height: 250,
    x,
    y: { min: hmin, max: hmax, label: '心率' },
    series: [
      { label: '实测', color: MADDER, width: 1.5, points: hrPts, gapX: step * 3 / 60 + 0.01 },
      { label: `模型（${d.period} 时期，当天偏移 ${fixed(d.u)}）`, color: GLASS, width: 1.5, wash: false, points: modelPts, gapX: step * 3 / 60 + 0.01 },
    ],
    legend: true,
  });
  const ps = pacePts.map(([, p]) => p).filter((p) => p >= 150 && p <= 600);
  const [pmin, pmax] = ps.length ? extent(ps, 0.05) : [180, 480];
  const paceChart = lineChart({
    id: 'dpace',
    width: 940,
    height: 180,
    x,
    y: { min: pmin, max: pmax, invert: true, label: '等效平地配速 /km', format: paceFmt, ticks: paceTicks(pmin, pmax, 4) },
    series: [{ color: INK, width: 1.3, wash: false, points: pacePts.map(([t, p]) => [t, p >= 150 && p <= 600 ? p : NaN]), gapX: step * 3 / 60 + 0.01 }],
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
  const cadChart =
    cads.length > 10
      ? lineChart({ id: 'dcad', width: 940, height: 160, x, y: { min: cmin, max: cmax, label: '步频 步/分', format: (v) => v.toFixed(0) }, series: [{ color: VIOLET, width: 1.3, wash: false, points: cadPts, gapX: (step * 3) / 60 + 0.01 }] })
      : '';
  const s = act.summary;
  return `<div class="detail">
  <p><b>${esc(act.file)}</b>：${distance(s.distance)}，${duration(s.recS)}，爬升 ${fixed(s.up, 0)} m。
  <button type="button" class="link" data-act="close-detail">关闭</button></p>
  ${hrChart}${paceChart}${cadChart}
  <p class="muted">蓝线是用这个时期的模型、只给它这次的配速算出来的心率。和红线（实测）差得多的地方，要么是心率带失锁，要么是模型没覆盖的情况（很热、很累、乳酸阈以上）。</p>
</div>`;
}

export function methodsHtml() {
  return `<details><summary><h2>方法和依据</h2></summary>
<h3>数据清洗</h3>
<p>高驰批量导出的 TCX 里，每个字段都有约 0.5% 的点是坏的：数字掉位（心率 157 变 15、距离 225 变 22）、空标签、别的字段的值串进来（纬度里写着经度）、时间戳跳到另一天。时间和累计距离本该不减，用“最长不减子序列”挑出可信点，其余按前后补；心率、海拔用滑动中位数去掉孤立尖刺。速度不用导出文件里的速度字段（单位是 km/h，而且也有损坏），而是由累计距离差分得到。</p>
<h3>活动分类</h3>
<p>只分析路跑。无 GPS 的（跑步机、室内）距离来自加速度计，配速不可靠；每公里爬升超过 20 米的当越野；跑动时步频低于 140 步/分或跑动时间不到三成的当走路/徒步。</p>
<h3>心率–配速模型</h3>
<p>心率对强度变化不是立刻响应的，近似一阶系统：实际心率以时间常数 τ 追赶“稳态心率”。稳态心率 = 时期水平 + 当天偏移 + f(等效平地速度) + 漂移 × 已跑小时数。f 是分段线性的。坡度用 Minetti 等（2002）的跑步能耗公式换算成平地等效速度。给定 τ 时模型是线性的，直接解最小二乘，τ 在网格上搜索。当天偏移吸收气温、疲劳、睡眠、佩戴松紧等当天因素，并向 0 收缩。各时期的斜率和漂移向全部数据的拟合收缩，避免数据少的时期曲线乱弯。</p>
<p>心率漂移（同配速下心率随时间缓慢上升）主要来自体温升高、出汗导致的血浆量下降和每搏输出量下降（Coyle 与 González-Alonso，2001）。气温影响很大（Ely 等，2007），但 TCX 里没有温度，季节性的热会算进“时期水平”，所以夏天的时期看起来偏弱。</p>
<h3>从心率到成绩</h3>
<p>有氧估计：%储备心率 ≈ %储备摄氧量（Swain 与 Leutholtz，1997），用模型在 60%–92% 储备心率范围内的配速，借 Daniels 的跑步耗氧公式反推“跑步 VO2max”，口径和 VDOT 一致。这个换算受最大心率、静息心率和个人差异影响，所以再用实测段落标定一个系数（数据充足时期的“实测 VDOT / 心率推算 VDOT”的中位数）。</p>
<p>当前能力取有氧估计和近 12 周 3 km 以上最佳段落中的较高者，再用 Daniels 与 Gilbert（1979）的 VDOT 公式换成各距离的成绩。长距离还取决于耐力（Joyner 与 Coyle 2008 的三要素之外，近年称为“耐久性”）：10 km 以上按 Tanda（2011）用近 8 周跑量和平均训练配速预测的全马成绩放慢。Riegel 公式（指数 1.06）对周跑量少的业余跑者全马偏乐观（Vickers 与 Vertosick，2016），这里不直接用。</p>
<h3>步频与步幅</h3>
<p>把每次路跑切成 10 秒一块，只留平路（坡度 3% 以内）、在跑、步频读数正常的块。步幅 = 速度 ÷ 步频。比较“同配速”时用两个固定的速度档：慢跑档围着全部数据速度的 30 百分位，快跑档围着 90 百分位。看跑久了步频掉不掉时，先按“速度每快 1 m/s 步频涨多少”把步频折算到同一配速，再比较前 1/3 和后 1/3。手表步频的分辨率是 2 步/分，一两步的差别不必当真。</p>
<h3>局限</h3>
<ul><li>没有校正气温和海拔。</li><li>“肌肉耐力”没法从心率和配速直接测，只能用漂移、解耦、跑量这些代理指标。</li><li>预测的前提是按目标比赛专门训练、比赛日状态正常；数据少的时期（断开处）不给预测。</li><li>腕式光电心率在间歇、冬天、出汗少时容易失锁，单次检查图里能看到。</li></ul>
<h3>参考文献</h3>
<ol class="refs">
<li>Minetti AE, Moia C, Roi GS, Susta D, Ferretti G. Energy cost of walking and running at extreme uphill and downhill slopes. J Appl Physiol. 2002;93(3):1039–1046. doi:10.1152/japplphysiol.01177.2001</li>
<li>Coyle EF, González-Alonso J. Cardiovascular drift during prolonged exercise: new perspectives. Exerc Sport Sci Rev. 2001. doi:10.1249/00003677-200104000-00009</li>
<li>Ely MR, Cheuvront SN, Roberts WO, Montain SJ. Impact of weather on marathon-running performance. Med Sci Sports Exerc. 2007. doi:10.1249/mss.0b013e31802d3aba</li>
<li>Tanda G. Prediction of marathon performance time on the basis of training indices. J Hum Sport Exerc. 2011;6(3):511–520. doi:10.4100/jhse.2011.63.05</li>
<li>Joyner MJ, Coyle EF. Endurance exercise performance: the physiology of champions. J Physiol. 2008;586:35–44. doi:10.1113/jphysiol.2007.143834</li>
<li>Vickers AJ, Vertosick EA. An empirical study of race times in recreational endurance runners. BMC Sports Sci Med Rehabil. 2016;8. doi:10.1186/s13102-016-0052-y</li>
<li>Swain DP, Leutholtz BC. Heart rate reserve is equivalent to %VO2 reserve, not to %VO2max. Med Sci Sports Exerc. 1997.（未能联网核对）</li>
<li>Daniels J, Gilbert J. Oxygen Power: Performance Tables for Distance Runners. 1979.（未能联网核对；公式算出的成绩和 Daniels 的 VDOT 表对得上，见测试）</li>
<li>Riegel PS. Athletic records and human endurance. American Scientist. 1981.（未能联网核对）</li>
</ol>
<p class="muted">前 6 条的题名、期刊、年份用 Crossref 核对过。Minetti 的多项式系数和 Tanda 的公式系数是凭记忆写的，没有对照原文。</p>
</details>`;
}
