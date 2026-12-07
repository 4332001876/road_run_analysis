// 页面渲染：state → HTML 字符串。纯函数，不碰 DOM，测试里直接对字符串断言。
//
// 页面的骨架（一幅画，一根游标，四个问题）：
//   · 第一屏是一张图版：左边是画（全部历史），画框上下的留白里是读画的办法，各用一根线引到画里；
//     画往右走到“现在”，紧挨着的右栏就是答案——游标停在哪一周，这里写的就是哪一周能跑多快。
//   · 游标不在“对照”的那一周时，两个时刻并排比（只有两种颜色：对照是群青，游标是朱砂）。对照默认是现在。
//   · 往下一行回答一个问题（rows.js）。右缘是一排拇指索引，一个标签一个问题。
//   · 新来的人最先卡住的是“文件从哪儿来”：首页右栏就是各家手表、App 的导出办法（guide.js），报告页顶上也能再翻出来。

import { lineChart, extent, monthTicks, paceTicks, esc, inkOf, COLORS, INK, LEAF, MADDER, GLASS, OCHRE, VIOLET } from './charts.js';
import { pace, duration, fixed } from '../core/format.js';
import { scrollSvg, frame, SIZE } from './paint/scroll.js';
import { plainSvg } from './paint/plain.js';
import { calloutsSvg, layoutCallouts, calloutAnchors, calloutSentence, CALLOUT_TEXT, BAND } from './paint/callouts.js';
import { bigNum } from './type.js';
import { roles, paceFmt, fold, isOpen, missingEstimate, nb, DAY, REF, CUR } from './shared.js';
import { paceRow, hrRow, formRow, trustRow, detailHtml, methodsHtml, thinVolume } from './rows.js';
import { guideHtml } from './guide.js';

export function render(state) {
  if (state.phase === 'idle' || state.phase === 'error') return renderLanding(state);
  if (state.phase === 'loading') return renderLoading(state);
  return renderReport(state);
}

const fileInputs = () =>
  '<input type="file" id="file-input" accept=".zip,.tcx,.gpx" multiple hidden>' + '<input type="file" id="dir-input" webkitdirectory multiple hidden>';

/** 画框上下各留一条标注用的空，高度是画宽的这么多（和 callouts.js 的 BAND 是同一个比例）。 */
const bandPad = `${((BAND / SIZE.W) * 100).toFixed(3)}%`;

/**
 * 首页和读取中：一张只刷了底色的空画布，和报告里的画在同一个位置、一样大——读入以后，画就在原地画出来。
 * inner 是叠在画布正中的那几行字；pick 为真时整张画布都能点（选文件）。拖文件上来在整个页面上都接得住。
 */
function blankStage(inner, pick) {
  const F = frame();
  return `<figure class="handscroll blank">
  <div class="tipwrap" style="--band:${bandPad}"><div class="scroll-stage"${pick ? ' data-act="pick"' : ''}><canvas class="scroll-paint" data-key="blank" width="${SIZE.W}" height="${SIZE.H}"></canvas><svg class="scroll-ink" viewBox="0 0 ${SIZE.W} ${SIZE.H}" width="100%" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><rect class="frame" x="${F.x}" y="${F.y}" width="${F.w}" height="${F.h}"/></svg><div class="invite">${inner}</div></div></div>
</figure>`;
}

const band = (inner = '') => `<header class="band"><h1>路跑能力分析</h1>${inner}</header>`;

function renderLanding(state) {
  // enter：只有打开页面的第一次渲染带着（main.js 管），邀请的字浮上来一次。之后首页每次重画（换一家的导出办法、
  // 拖文件经过、选错文件回到首页）都不带，不然动画从透明重新播一遍，字会闪一下
  return `<div class="shell">
${band('<span class="sub">把你跑过的每一步，画成一幅画</span>')}
<main class="page landing${state.enter ? ' enter' : ''}">
<section class="plate">
  <div class="plate-main">
  ${blankStage(
    `${state.error ? `<p class="error">${esc(state.error)}</p>` : ''}<p class="ask">把手表导出的跑步记录拖到这里</p>
    <p><button type="button" data-act="pick">选文件</button> <button type="button" data-act="pick-dir">选文件夹</button></p>
    <p class="hint">zip 压缩包、TCX、GPX 都行，也可以直接拖整个文件夹。</p>`,
    true,
  )}
  </div>
  <aside class="answer howto">
    <div class="when"><b>怎么导出跑步记录</b></div>
    ${guideHtml(state.brand)}
    <p>文件只在你这台电脑的浏览器里算，不会传到任何地方。</p>
  </aside>
</section>
${fileInputs()}
<section class="about">${methodsHtml()}</section>
</main>
</div>`;
}

function renderLoading(state) {
  const p = state.progress || { done: 0, total: 0, name: '' };
  const pct = p.stage === 'analyze' ? 100 : p.total ? Math.round((p.done / p.total) * 100) : 0;
  return `<div class="shell">
${band()}
<main class="page landing">
<section class="plate">
  <div class="plate-main">
  ${blankStage(
    `<p class="ask">${p.stage === 'analyze' ? '正在整理距离、配速和心率……' : `正在读第 ${p.done} / ${p.total} 个文件`}</p>
    <div class="progress"><div style="width:${pct}%"></div></div>
    <p class="hint">${p.stage === 'analyze' ? '算完就开始画。' : esc(p.name || '')}</p>`,
    false,
  )}
  </div>
  <aside class="answer howto"></aside>
</section>
</main>
</div>`;
}


// ── 报告 ────────────────────────────────────────────────────────────

const PICT = {
  hill: '<path d="M2 18L8 8L12 12L17 4L22 18Z"/>',
  watch: '<circle cx="12" cy="13" r="7.5"/><path d="M12 13V8M10 3h4"/>',
  heart: '<path d="M12 20C4 14 3 9.5 5.5 7C8 4.5 11 6 12 8.5C13 6 16 4.5 18.5 7C21 9.5 20 14 12 20Z"/>',
  foot: '<ellipse cx="9" cy="8" rx="3.4" ry="5"/><ellipse cx="15.5" cy="16" rx="3.4" ry="5"/>',
  seal: '<rect x="4" y="4" width="16" height="16"/><path d="M8.5 9h7M8.5 12h7M8.5 15h4"/>',
};
/** 右缘的拇指索引：一个标签一个问题。滚到哪一节，哪个标签变黑（main.js 管）。 */
const THUMB = [
  ['plate', '00', '全景', 'hill'],
  ['q1', '01', '能跑多快', 'watch'],
  ['q2', '02', '心率', 'heart'],
  ['q3', '03', '步子', 'foot'],
  ['q4', '04', '靠谱吗', 'seal'],
];
const thumbHtml = () =>
  `<nav class="thumb" aria-label="跳到某一节">${THUMB.map(([id, no, name, icon], k) => `<a href="#${id}"${k === 0 ? ' class="on"' : ''}><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">${PICT[icon]}</svg><em>${no}</em><span>${name}</span></a>`).join('')}</nav>`;

function renderReport(state) {
  const rep = state.report;
  const res = state.res;
  const m = state.scroll;
  const plain = state.plain === true;
  const guide = isOpen(state, 'guide');
  const tools = `<span class="sub">${m ? `${m.runs} 次路跑 · ${esc(m.from)} 到 ${esc(m.to)} · 左边是过去，右边是现在` : ''}</span>
  <span class="tools">
    <button type="button" class="link" data-act="toggle" data-k="guide" aria-expanded="${guide}">怎么导出跑步记录</button>
    <label class="switch" title="同样的数据，不画成风景，画成普通的图表：VDOT 跑力是粗线，心率推算跑力是绿线，每次路跑是圆点，周跑量（近 8 周平均）是面积"><input type="checkbox" data-act="plain"${plain ? ' checked' : ''}><i></i>传统图表</label>${plain ? '' : `<label class="switch" title="墨线是压在画上的准确读数：山顶、林线、河岸、游标。关掉只看画"><input type="checkbox" data-act="ink"${state.ink === false ? '' : ' checked'}><i></i>墨线</label>`}
    <button type="button" data-act="pick" class="secondary">换一份数据</button>
  </span>
  ${fileInputs()}`;
  return `<div class="shell rep">
${thumbHtml()}
${band(tools)}
<main class="page report">
${guide ? `<section class="guide-panel"><h3>怎么导出跑步记录</h3><button type="button" class="link" data-act="toggle" data-k="guide">收起</button>${guideHtml(state.brand)}</section>` : ''}
<section class="plate" id="plate">
  <div class="plate-main">
  ${scrollHtml(state)}
  ${state.note ? `<p class="note">${esc(state.note)}</p>` : ''}
  ${state.detailId ? detailHtml(state) : ''}
  ${stripsHtml(rep, res, state)}
  </div>
  ${answerHtml(state)}
</section>
${paceRow(rep, res)}
${hrRow(rep, res)}
${formRow(rep, res)}
${trustRow(rep, state)}
</main>
</div>`;
}

/** 画下面的图例里，每一条前面的小图样。 */
const chip = (inner) => `<svg width="30" height="16" aria-hidden="true">${inner}</svg>`;
const CHIPS = {
  oil: {
    hill: chip('<path d="M1 15L8 5L17 7L29 2V15Z" fill="#c3b4d8"/><path d="M1 15L8 5L17 7L29 2" fill="none" stroke="#3a3560" stroke-width="1.5"/>'),
    wood: chip('<path d="M1 15L8 5L17 7L29 2V15Z" fill="#c3b4d8"/><path d="M1 15L8 10L17 11L29 8V15Z" fill="#5fa67c"/><path d="M1 15L8 10L17 11L29 8" fill="none" stroke="#1f4d3d" stroke-width="1"/>'),
    fog: chip('<rect x="1" y="3" width="28" height="10" rx="5" fill="#ebe7df"/>'),
    sky: chip('<rect x="1" y="2" width="13" height="12" fill="#f6e8c6"/><rect x="16" y="2" width="13" height="12" fill="#dfe1ee"/>'),
    run: chip('<circle cx="6" cy="9" r="3.4" fill="#3558d2"/><circle cx="15" cy="7" r="4.4" fill="#a652c6"/><circle cx="25" cy="9" r="3" fill="#e8391a"/>'),
    river: chip('<path d="M1 9Q8 4 15 8T29 6V15H1Z" fill="#6f9fdc"/><path d="M1 9Q8 4 15 8T29 6" fill="none" stroke="#1f4a66" stroke-width="1.2"/>'),
  },
  plain: {
    hill: chip(`<path d="M1 12L9 6L17 8L29 3" fill="none" stroke="${INK}" stroke-width="2.3"/>`),
    wood: chip(`<path d="M1 6L9 4L17 5L29 2L29 9L17 11L9 10L1 13Z" fill="${VIOLET}" fill-opacity=".24"/><path d="M1 13L9 10L17 11L29 9" fill="none" stroke="${LEAF}" stroke-width="1.5"/>`),
    fog: chip('<rect x="1" y="2" width="28" height="12" fill="#f4efe2"/>'),
    run: chip('<circle cx="6" cy="9" r="2.6" fill="#3558d2"/><circle cx="15" cy="7" r="4" fill="#a652c6"/><circle cx="25" cy="9" r="3" fill="#e8391a"/>'),
    river: chip(`<path d="M1 9Q8 4 15 8T29 6V15H1Z" fill="${GLASS}" fill-opacity=".27"/><path d="M1 9Q8 4 15 8T29 6" fill="none" stroke="${GLASS}" stroke-width="1.6"/>`),
  },
};

/**
 * 画：油画画在 canvas 上（main.js 负责落笔），读数用的墨线、刻度、游标叠在上面，再上面一层是画框外的标注。
 * 标注有两档字号（callouts.js 的 sm / lg），两份都输出，样式表按画的宽度挑一份显示：宽的时候用小字那档，
 * 中等宽度用大字那档，窄到大字也看不清才都收起来。
 * 画下面还有一份同样内容的图例：标注收起来时整份显示；标注显示着的时候，只显示那一档里摆不下的几条
 * （drop-sm / drop-lg），和从来不进标注的几条（always）。
 * 图例和标注都只讲这份数据里真有的东西：没有心率的数据画里没有山，就不解释山顶和林线。
 */
function scrollHtml(state) {
  const m = state.scroll;
  if (!m) return '';
  const rep = state.report;
  const marks = roles(rep).map((r) => {
    const p = rep.timeline[r.p.index];
    return { x: m.X(p.endMs), y: m.vdot.y(p.vdot), color: r.color, label: `${r.name} ${fixed(p.vdot)}` };
  });
  const plain = state.plain === true;
  const mode = plain ? 'plain' : 'oil';
  const tipsOff = !plain && state.ink === false;
  const placed = { sm: layoutCallouts(m, mode, marks, 'sm'), lg: layoutCallouts(m, mode, marks, 'lg') };
  const texts = CALLOUT_TEXT[mode];
  const anchors = calloutAnchors(m);
  const items = Object.keys(texts)
    .filter((k) => (anchors[k] || []).length)
    .map((k) => {
      const [term, text] = calloutSentence(texts[k]);
      const cls = tipsOff ? 'always' : ['sm', 'lg'].filter((size) => placed[size].dropped.includes(k)).map((size) => `drop-${size}`).join(' ');
      return `<li${cls ? ` class="${cls}"` : ''}>${CHIPS[mode][k]}<span><b>${term}</b>${text}</span></li>`;
    });
  if (rep.hr.level === 'mixed' || rep.hr.level === 'none') {
    const what = plain ? '黄色的圆点' : '黄色的花';
    items.push(`<li class="always">${chip('<circle cx="15" cy="8" r="5" fill="#f2bc1b" stroke="#9a6a08" stroke-width="1"/>')}<span><b>${what}</b>${rep.hr.level === 'none' ? '是没记心率的路跑，颜色不代表心率高低。' : '是心率没记全的那几次，颜色不代表心率高低。'}</span></li>`);
  }
  // 竖线（游标）从来不进画框外的标注，所以和黄色的花一样，图例里一直显示着；估不出 VDOT 跑力时画上没有游标，就不讲
  if (marks.length) items.push(`<li class="always">${chip(`<path d="M15 1V15" stroke="${REF}" stroke-width="1.6"/><circle cx="15" cy="6" r="3" fill="#fbf8f1" stroke="${REF}" stroke-width="1.5"/>`)}<span><b>竖线</b>是游标：它停在哪一周，整页就是哪一周的。按住左右拖，就能和对照周并排比。</span></li>`);
  const tips = tipsOff ? '' : calloutsSvg(m, mode, placed.sm, 'sm') + calloutsSvg(m, mode, placed.lg, 'lg');
  return `<figure class="handscroll">
  <div class="tipwrap" style="--band:${bandPad}"><div class="scroll-stage${plain ? ' plain' : state.ink === false ? ' no-ink' : ''}"><canvas class="scroll-paint" data-key="${esc(state.scrollKey ?? '')}" width="${m.W}" height="${m.H}"></canvas>${plain ? plainSvg(m) : ''}${scrollSvg(m, marks)}</div>${tips}</div>
  <figcaption><ul class="scroll-key">${items.join('')}</ul></figcaption>
</figure>`;
}

/**
 * 答案栏：游标所在的那一周大概能跑多快。画往右走到现在，它就挨在画的右边。
 * 游标不在对照那一周时，这里写的是游标那一周，并和对照比。
 */
function answerHtml(state) {
  const rep = state.report;
  const res = state.res;
  const tl = rep.timeline;
  const rs = roles(rep);
  const at = rep.cursorIndex;
  if (!rs.length || at < 0) {
    return `<aside class="answer empty">
    <div class="when"><b>还估不出来</b></div>
    <p>${missingEstimate(rep, res)}</p>
  </aside>`;
  }
  const cur = rs[rs.length - 1];
  const ref = rs.length === 2 ? rs[0] : null;
  const p = tl[cur.p.index];
  const q = ref ? tl[ref.p.index] : null;
  const isNow = cur.p.index === rep.latestIndex;
  const pinned = rs[0].p.index !== rep.latestIndex;
  const usable = (i) => tl[i] && tl[i].ok && Number.isFinite(tl[i].vdot);
  const has = (d) => tl.some((_, i) => usable(i) && (d < 0 ? i < at : i > at));
  const five = (x) => (x && x.predictions['5k'] ? x.predictions['5k'].time : NaN);
  const delta = (a, b) => Math.round(a) === Math.round(b) ? '用时相同' : `${a < b ? '快' : '慢'}了 ${duration(Math.abs(a - b))}`;
  const role = ref ? CUR : REF;
  const lead = p.predictions['5k'];
  let theory = false;
  const others = [
    ['10k', '10 公里'],
    ['hm', '半马'],
    ['fm', '全马'],
  ]
    .filter(([k]) => p.predictions[k])
    .map(([k, name]) => {
      const pr = p.predictions[k];
      if (pr.caveat) theory = true;
      return `<div${pr.caveat ? ' class="theory"' : ''}><dt>${name}</dt><dd>${duration(pr.time)}${pr.caveat ? '<sup>†</sup>' : ''}</dd></div>`;
    })
    .join('');

  // 和别的时候比：有对照就和对照比；没有就和三个月前、和最好的时候比
  let versus = '';
  let past = '';
  if (q) {
    if (Number.isFinite(five(p)) && Number.isFinite(five(q))) versus = `<p class="delta">比<span style="color:${inkOf(ref.color)}">${esc(ref.name)}</span> <b>${delta(five(p), five(q))}</b><small>${esc(ref.name)}是 ${duration(five(q))}</small></p>`;
  } else {
    const ok = tl.filter((x) => x.ok && Number.isFinite(x.vdot));
    const target = p.endMs - 84 * DAY;
    const old = ok.filter((x) => Math.abs(x.endMs - target) <= 35 * DAY).reduce((b, x) => (!b || Math.abs(x.endMs - target) < Math.abs(b.endMs - target) ? x : b), null);
    const best = ok.reduce((b, x) => (!b || x.vdot > b.vdot ? x : b), null);
    if (old && Number.isFinite(five(old)) && Number.isFinite(five(p))) versus = `<p class="delta">比 ${Math.round((p.endMs - old.endMs) / (7 * DAY))} 周前 <b>${delta(five(p), five(old))}</b></p>`;
    if (best && best !== p && Number.isFinite(five(best))) past = `<p>最好的时候是 ${esc(best.day)} 那一周，5 公里能跑 <b>${duration(five(best))}</b>。</p>`;
  }
  // “现在”其实停在多久以前：最近几周跑得太少、估不出来时，要说出来
  const lastRun = res.roads.length ? res.roads[res.roads.length - 1].startMs : NaN;
  const staleWeeks = isNow && Number.isFinite(lastRun) ? Math.floor((lastRun - p.endMs) / (7 * DAY)) : 0;
  const stale = isNow && rep.hr.staleWeeks ? `<p class="warn">这之后${staleWeeks > 0 ? `的 ${staleWeeks} 周左右` : ''}${rep.hr.staleWhy === 'nohr' ? '没有心率记录' : '跑得太少'}，估不出来。上面是当时的水平，不一定是今天的。</p>` : '';
  const thin = p.nRuns < 6 || p.runHours < 4;
  const basis = `<p>这是用统计窗口（往前 ${nb(`${res.opts.windowDays / 7} 周`)}）里 ${p.nRuns} 次带心率的路跑算的，一共 ${nb(`${fixed(p.runHours)} 小时`)}。${thin ? '<b>次数不多，当个参考。</b>' : ''}${!Number.isFinite(p.vdotAerobic) ? '心率推算跑力还没法校准，这一周先只按实跑跑力算。' : ''}</p>`;
  const links = [
    isNow ? '' : '<button type="button" class="link" data-act="now">回到现在</button>',
    ref ? '<button type="button" class="link" data-act="pin" title="把这一周定成对照，再去挑别的周和它比">拿这一周当对照</button>' : '',
    pinned ? '<button type="button" class="link" data-act="unpin">对照改回现在</button>' : '',
  ].join('');
  return `<aside class="answer" style="--role:${role};--role-ink:${inkOf(role)}">
  <div class="when"><b>${isNow ? rep.hr.staleWeeks ? '最近可估的一周' : '现在' : '那一周'}</b><span>到 ${esc(p.day)} 为止</span><span class="steps"><button type="button" class="step" data-act="step" data-d="-1"${has(-1) ? '' : ' disabled'} title="往前一周">◀</button><button type="button" class="step" data-act="step" data-d="1"${has(1) ? '' : ' disabled'} title="往后一周">▶</button></span></div>
  ${links ? `<div class="links">${links}</div>` : ''}
  ${lead ? `<div class="lead"><span class="k">5 公里大概能跑</span>${bigNum(duration(lead.time))}<span class="r">参考范围 ${duration(lead.lo)}–${duration(lead.hi)}</span></div>` : ''}
  ${versus}
  <dl class="others">${others}</dl>
  ${theory ? `<p>† ${thinVolume(p.volume)}</p>` : ''}
  ${stale}${past}${basis}
  <p class="hint">想和另一周比？在画上左右拖动，或用日期旁的箭头换周。</p>
</aside>`;
}

/**
 * 画里放不下的几条随时间变化的曲线：和画用同一根时间轴（左右边距一样，上下对得齐），游标的竖线也画在上面。默认合着。
 */
function stripsHtml(rep, res, state) {
  const m = state.scroll;
  if (!m) return '';
  const open = isOpen(state, 'strips');
  const head = fold('strips', open, '更多随时间变的曲线：预测配速、心率漂移、后程掉速（有氧解耦）、步频');
  if (!open) return `<div class="strips">${head}</div>`;
  const tl = rep.timeline.filter((p) => p.ok);
  const x = { min: m.t0, max: m.t1, ticks: monthTicks(m.t0, m.t1, res.opts.tzOffsetMin) };
  const rs = roles(rep);
  const base = { width: m.W, x, margin: { left: m.left, right: m.W - m.right }, vlines: rs.map((r) => ({ x: rep.timeline[r.p.index].endMs, color: r.color })) };
  // 每张图上竖着的虚线是什么，说一句
  const vnote = !rs.length
    ? ''
    : rs.length === 1
      ? '<p class="cap">每张图上那根竖着的虚线，是游标停着的那一周。</p>'
      : `<p class="cap">每张图上有两根竖着的虚线：<span style="color:${inkOf(rs[0].color)}">群青</span>的是对照（${esc(rs[0].name)}），<span style="color:${inkOf(rs[1].color)}">朱砂</span>的是游标停着的那一周（${esc(rs[1].name)}）。</p>`;
  const gap = 10 * DAY;
  const charts = [];
  if (tl.length) {
    const keys = [
      ['5k', '5 公里', 5000],
      ['10k', '10 公里', 10000],
      ['hm', '半马', 21097.5],
      ['fm', '全马', 42195],
    ];
    // 全马的预测区间也要算进纵轴范围，不然色带会被图框裁掉
    const paces = tl.flatMap((p) => [...keys.map(([k, , d]) => (p.predictions[k] ? p.predictions[k].time / (d / 1000) : NaN)), ...(p.predictions.fm ? [p.predictions.fm.lo / 42.195, p.predictions.fm.hi / 42.195] : [])]);
    const [pmin, pmax] = extent(paces, 0.06);
    charts.push(
      lineChart({
        ...base,
        id: 'racepace',
        height: 260,
        y: { min: pmin, max: pmax, invert: true, label: '预测的比赛配速 /km（越往上越快）', format: paceFmt, ticks: paceTicks(pmin, pmax, 6) },
        series: keys.map(([k, label, d], j) => ({
          label,
          color: COLORS[j],
          points: tl.map((p) => [p.endMs, p.predictions[k] ? p.predictions[k].time / (d / 1000) : NaN]),
          band: k === 'fm' ? tl.filter((p) => p.predictions.fm).map((p) => [p.endMs, p.predictions.fm.lo / 42.195, p.predictions.fm.hi / 42.195]) : null,
          gapX: gap,
        })),
        legend: true,
        caption: '全马那道宽宽的色带，是它的参考范围。线断开的地方，是那几周跑得太少，没法预测。',
      }),
    );
    const drifts = tl.filter((p) => Number.isFinite(p.drift));
    if (drifts.length) {
      charts.push(
        lineChart({
          ...base,
          id: 'drift',
          height: 180,
          y: { min: Math.min(-2, ...drifts.map((p) => p.drift)), max: Math.max(8, ...drifts.map((p) => p.drift)), label: '心率漂移：每多跑一小时，同配速心率高几次/分' },
          series: [{ color: OCHRE, points: tl.map((p) => [p.endMs, p.drift]), gapX: gap }],
          hlines: [{ y: 0 }],
          caption: '越小越耐跑。天热的时候它也会变大。',
        }),
      );
    }
  }
  const dc = rep.decouplings;
  if (dc.length) {
    charts.push(
      lineChart({
        ...base,
        id: 'decouple',
        height: 180,
        y: { min: Math.min(-2, ...dc.map((d) => d.pct)), max: Math.max(10, ...dc.map((d) => d.pct)), label: '后程掉速 %（匀速跑 40 分钟以上）' },
        hlines: [{ y: 5, color: LEAF }],
        dots: dc.map((d) => ({ x: d.startMs, y: d.pct, color: d.pct < 5 ? LEAF : MADDER, act: 'detail', data: { id: d.id }, title: `${d.day}：${fixed(d.pct)}%，${fixed(d.minutes, 0)} 分钟` })),
        caption: '后程掉速：匀速跑的后半程，同样的心率跑出的速度比前半程慢了百分之几。低于 5%（绿线），说明这个时长你撑得住。点圆点看那次跑步。',
      }),
    );
  }
  const f = rep.form;
  if (f && f.curve.length) {
    const runs = f.perRun;
    const bandOf = (b) => `${pace(b.lo)}~${pace(b.hi)}`;
    const [bmin, bmax] = extent(runs.flatMap((r) => [r.easy, r.fast]), 0.1);
    const bandDots = (key, color, name) =>
      runs.filter((r) => Number.isFinite(r[key])).map((r) => ({ x: r.startMs, y: r[key], r: 3.2, cls: 'soft', color, act: 'detail', data: { id: r.id }, title: `${r.day}：${name} ${fixed(r[key], 0)} 步/分` }));
    charts.push(
      lineChart({
        ...base,
        id: 'cadtrend',
        height: 200,
        y: { min: bmin, max: bmax, label: '每次跑步在固定配速档的步频 步/分', format: (v) => v.toFixed(0) },
        series: [{ label: `慢跑档 ${bandOf(f.bands.easy)}`, color: GLASS, points: [] }, ...(f.bands.fast ? [{ label: `快跑档 ${bandOf(f.bands.fast)}`, color: MADDER, points: [] }] : [])],
        dots: [...bandDots('easy', GLASS, '慢跑档'), ...bandDots('fast', MADDER, '快跑档')],
        legend: true,
        caption: '同一个配速下步频变了，可能是你有意调的、换了鞋，也可能只是那天状态不同，数据分不出来。',
      }),
    );
    const lates = runs.filter((r) => r.late);
    if (lates.length) {
      const ds = lates.map((r) => r.late.d);
      charts.push(
        lineChart({
          ...base,
          id: 'cadlate',
          height: 200,
          y: { min: Math.min(-5, ...ds) - 0.5, max: Math.max(5, ...ds) + 0.5, label: '长跑后段步频变了多少 步/分（50 分钟以上，折到同一个配速）' },
          hlines: [{ y: 0 }, { y: -2, color: MADDER }],
          dots: lates.map((r) => ({
            x: r.startMs,
            y: r.late.d,
            color: r.late.d < -2 ? MADDER : LEAF,
            act: 'detail',
            data: { id: r.id },
            title: `${r.day}：${r.late.d >= 0 ? '+' : ''}${fixed(r.late.d)} 步/分${Number.isFinite(r.late.dHr) ? `，同时心率 ${r.late.dHr >= 0 ? '+' : ''}${fixed(r.late.dHr, 0)}` : ''}；用了 ${fixed(r.late.minutes, 0)} 分钟的数据`,
          })),
          caption: '后三分之一比前三分之一。掉到红线以下算明显变慢，一般是累了。',
        }),
      );
    }
  }
  return `<div class="strips open">${head}${charts.length ? vnote : ''}${charts.join('')}</div>`;
}
