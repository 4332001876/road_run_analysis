import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createApp } from '../src/ui/main.js';
import { render } from '../src/ui/view.js';
import { BRANDS, guideHtml, unsupported } from '../src/ui/guide.js';
import { lineChart, niceTicks, monthTicks, esc } from '../src/ui/charts.js';
import { duration } from '../src/core/format.js';
import { fakePage, until } from './helpers/page.js';
import { makeZip } from './helpers/zip.js';
import { syntheticExport, simulate, plans, toTcx, toGpx } from './helpers/synth.js';

const DAY = 86400e3;
const exportFiles = syntheticExport(9);
/** 把 [{ name, text }] 打成一个 zip 文件。 */
const zipOf = (files, name = '高驰手表数据.zip') => new File([makeZip(files.map((f) => ({ name: f.name, data: Buffer.from(f.text) })))], name);
const zipFile = () => zipOf(exportFiles.map((f) => ({ name: `export/${f.name}`, text: f.text })));

/**
 * 和 syntheticExport(weeks) 同一批跑步，但把模拟结果留在手里，好挑着写成 TCX 或各种 GPX。
 * 返回 [{ base（不带扩展名的文件名）, sim, startMs }]。
 */
function syntheticRuns(weeks = 9, t0 = Date.UTC(2025, 2, 3, 12)) {
  const out = [];
  for (let w = 0; w < weeks; w++) {
    const a = 153 - w * 0.5;
    const week = [plans.easy(30, 2.9), plans.tempo(3.9), w % 4 === 3 ? plans.race5k(4.2 + w * 0.01) : plans.intervals(4, 4.5)];
    week.forEach((plan, i) => {
      const sim = simulate(plan, { a, b: 12, d: 3, tau: 45, u: ((w + i) % 3) - 1, noise: 2, seed: w * 10 + i });
      out.push({ base: `${String(w).padStart(2, '0')}_${i}`, sim, startMs: t0 + (w * 7 + i * 2) * DAY });
    });
  }
  return out;
}
const RUNS = syntheticRuns(9);
const asTcx = (r) => ({ name: `${r.base}.tcx`, text: toTcx(r.sim, { startMs: r.startMs }) });
const asGpx = (r, opts = {}) => ({ name: `${r.base}.gpx`, text: toGpx(r.sim, { startMs: r.startMs, flavor: 'gpxtpx', ...opts }) });

/** 页面上从 open 开始、到 close 为止（含）的那一块。找不到返回空串。 */
function part(html, open, close) {
  const a = html.indexOf(open);
  if (a < 0) return '';
  const b = html.indexOf(close, a + open.length);
  return b < 0 ? html.slice(a) : html.slice(a, b + close.length);
}
/** 右栏的答案。 */
const answerOf = (html) => part(html, '<aside class="answer', '</aside>');
/** 第几个问题的那一行（q1 … q4）。 */
function rowOf(html, id) {
  const a = html.indexOf(`<section class="row" id="${id}"`);
  if (a < 0) return '';
  const b = html.indexOf('<section class="row"', a + 1);
  return html.slice(a, b < 0 ? html.indexOf('</main>', a) : b);
}
/** 画下面那次跑步的检查图。 */
const detailOf = (html) => part(html, '<div class="detail">', '<div class="strips');
/** 点页面上的一个按钮：先确认它在，而且不是灰的。 */
function press(page, pattern) {
  const tag = page.root.innerHTML.match(pattern);
  assert.ok(tag, `页面上找不到 ${pattern}`);
  assert.ok(!/\sdisabled(?=[\s>])/.test(tag[0]), `这个按钮是灰的，点不了：${tag[0]}`);
  page.click(pattern);
}
/** 页面上不该出现算坏了的数。 */
const clean = (html, what) => assert.ok(!/NaN|undefined|Infinity/.test(html), `${what}里出现了 ${(html.match(/.{0,40}(?:NaN|undefined|Infinity).{0,30}/) || [''])[0]}`);
/**
 * 页面上的叫法统一：看得见的字（连同 title 提示）里，“跑力”前面总带着是哪一种（VDOT / 心率推算 / 实跑 / 短距离），
 * 旧的、会混的叫法一个都不再出现。画框左边那把尺的名字分两行写（“VDOT”“跑力”两个 text），去掉标签后中间没有空格。
 */
const OLD_TERMS = ['跑力（VDOT）', '光看心率', '心率估的', '心率估出', '有氧估计', '速度储备', '冲劲', '实际跑出的', '近 12 周实测', '当前能力', '时期', '每周跑量', '次/分 每小时', '预测区间', '上下范围', '标定', '一个时期'];
const terms = (html, what) => {
  const text = html.replace(/<[^>]*>/g, '') + '\n' + [...html.matchAll(/title="([^"]*)"/g)].map((m) => m[1]).join('\n');
  const bare = text.match(/.{0,16}(?<!VDOT ?|心率推算|实跑|短距离)跑力.{0,8}/);
  assert.ok(!bare, `${what}里有没说是哪一种的“跑力”：${bare && bare[0]}`);
  for (const old of OLD_TERMS) assert.ok(!text.includes(old), `${what}里还有旧叫法“${old}”`);
};
const fiveK = (app) => app.state.res.timeline[app.state.report.latestIndex].predictions['5k'].time;

test('图表：刻度、转义、配速轴倒置、可点击的点', () => {
  assert.deepEqual(niceTicks(0, 10, 5), [0, 2, 4, 6, 8, 10]);
  assert.deepEqual(monthTicks(Date.UTC(2025, 0, 10), Date.UTC(2025, 3, 10), 0).map((t) => t.label), ['2月', '3月', '4月']);
  assert.equal(esc('<a href="x">&'), '&lt;a href=&quot;x&quot;&gt;&amp;');
  const svg = lineChart({
    x: { min: 0, max: 10 },
    y: { min: 200, max: 400, invert: true },
    series: [{ label: '<b>', points: [[0, 200], [10, 400]] }],
    dots: [{ x: 5, y: 300, act: 'period', data: { i: 3 }, title: 'a<b' }],
    legend: true,
  });
  assert.match(svg, /^<figure class="chart-wrap wide"><figcaption class="legend">.*<svg class="chart"/s);
  assert.ok(svg.includes('&lt;b&gt;') && !svg.includes('<b>'));
  assert.match(svg, /data-act="period" data-i="3"/);
  // invert：小的配速值（更快）画在上面
  const pts = svg.match(/points="([^"]+)"/)[1].split(' ').map((p) => p.split(',').map(Number));
  assert.ok(pts[0][1] < pts[1][1]);
});

test('首页：拖放区、选文件和选文件夹的按钮、右栏是导出办法；读取中是进度', () => {
  const html = render({ phase: 'idle' });
  // 整张空画布都能点，上面还有两个按钮：选文件、选文件夹
  assert.match(html, /<div class="scroll-stage" data-act="pick">/);
  assert.match(html, /<button type="button" data-act="pick">[^<]+<\/button>/);
  assert.match(html, /<button type="button" data-act="pick-dir">[^<]+<\/button>/);
  // 文件框收 zip、TCX、GPX；文件夹框能选整个文件夹
  assert.match(html, /<input type="file" id="file-input" accept="\.zip,\.tcx,\.gpx" multiple hidden>/);
  assert.match(html, /<input type="file" id="dir-input" webkitdirectory multiple hidden>/);
  for (const s of ['zip', 'TCX', 'GPX', '文件夹']) assert.ok(part(html, '<div class="invite">', '</div>').includes(s), `画布上的提示里说了 ${s} 也行`);
  assert.match(html, /方法和依据/);
  assert.match(html, /<section class="about"><details><summary><h2>方法和依据<\/h2><\/summary>/, '首页底下那一份方法和依据是合着的');
  const howto = part(html, '<aside class="answer howto">', '</aside>');
  assert.ok(howto.includes(guideHtml(BRANDS[0].key)), '右栏是各家的导出办法，默认看第一家');
  assert.match(howto, /^<aside class="answer howto">\s*<div class="when"><b>怎么导出跑步记录<\/b><\/div>/, '右栏的标题');
  assert.ok(!html.includes('class="error"'));
  clean(html, '首页');
  terms(html, '首页（含方法和依据）');
  // 进场动画只给打开页面的第一次渲染（main.js 管 state.enter）：平时重画首页不带 enter，邀请的字不会从透明重新浮上来
  assert.match(html, /<main class="page landing">/);
  assert.match(render({ phase: 'idle', enter: true }), /<main class="page landing enter">/);
  // 读不出东西时，提示写在画布中间那几行邀请的字里，就在“拖到这里”那句的上面（转义过）
  const wrong = render({ phase: 'error', error: '没有找到 <TCX> 文件' });
  assert.match(wrong, /<div class="invite"><p class="error">没有找到 &lt;TCX&gt; 文件<\/p><p class="ask">[^<]*拖到这里<\/p>/);
  assert.equal((wrong.match(/class="error"/g) || []).length, 1, '只说一遍');
  // 读取中：同一张空画布，上面是进度；这时候画布不能点
  const loading = render({ phase: 'loading', progress: { done: 3, total: 27, name: '<a>.gpx' } });
  assert.match(part(loading, '<div class="invite">', '</div>'), /3 \/ 27/);
  assert.match(loading, /<div class="progress"><div style="width:11%"><\/div><\/div>/);
  assert.ok(loading.includes('&lt;a&gt;.gpx') && !loading.includes('<a>.gpx'), '正在读的文件名转义过');
  assert.ok(!loading.includes('data-act="pick"'));
  // 读完了，在算：进度条是满的
  assert.match(render({ phase: 'loading', progress: { stage: 'analyze', done: 0, total: 0 } }), /<div class="progress"><div style="width:100%"><\/div><\/div>/);
});

test('载入 zip → 分析 → 报告；挪游标、设对照、看单次、开四扇门、划掉假成绩、改设置', async () => {
  const page = fakePage();
  const app = createApp(page);
  assert.equal(page.window.__roadrun, app);
  await app.load([zipFile()]);
  assert.equal(app.state.phase, 'ready', app.state.error);
  let html = page.root.innerHTML;
  clean(html, '报告页');
  // 骨架：一幅画、右栏的答案、往下四个问题；其它曲线和四扇门默认合着
  for (const s of [
    '<section class="plate" id="plate">',
    '<figure class="handscroll">',
    '<aside class="answer"',
    '<div class="when"><b>现在</b>',
    '<div class="doors">',
    '<div class="strips"><button',
  ]) assert.ok(html.includes(s), s);
  // 四行各有编号、锚点和一个问题，右缘的拇指索引一个标签对一行
  ['plate', 'q1', 'q2', 'q3', 'q4'].forEach((id, k) => {
    assert.ok(html.includes(` id="${id}"`), `缺 #${id}`);
    assert.match(html, new RegExp(`<a href="#${id}"${k === 0 ? ' class="on"' : ''}>.*?<em>0${k}</em>`), `拇指索引里的 ${id}`);
    if (k) assert.match(rowOf(html, id), new RegExp(`<div class="no">0${k}</div><h2>[^<]+<br>[^<]+？</h2>`), `第 ${k} 行的编号和问题`);
  });
  assert.match(rowOf(html, 'q1'), /<h2>[^?？]*距离[^?？]*？<\/h2>/);
  assert.match(rowOf(html, 'q2'), /<h2>[^?？]*心率[^?？]*？<\/h2>/);
  assert.match(rowOf(html, 'q3'), /<h2>[^?？]*步频[^?？]*步幅[^?？]*？<\/h2>/);
  assert.ok(rowOf(html, 'q4').includes('<div class="doors">'), '四扇门在第四行');
  for (const s of ['<section class="panel', '<div class="panels">', '比赛配速 /km', 'name="hrMax"', 'data-act="exclude"', '<table class="acts">', '<div class="detail">']) assert.ok(!html.includes(s), `${s} 默认不显示`);
  assert.ok(!/<span class="plate"/.test(html), '报告页不再挂标本小图');
  assert.ok(!html.includes('class="guide-panel"'), '导出办法在报告页默认收着');
  // 第三行，步频板块：合成数据的步频恒为 176 步/分
  const form = app.state.report.form;
  assert.ok(form && form.curve.length >= 2);
  assert.ok(Math.abs(form.overall.easy.spm - 176) < 0.01);
  assert.equal(form.periods.length, app.state.report.periods.length);
  assert.match(rowOf(html, 'q3'), /慢跑档 \d:\d\d~\d:\d\d/, '写着慢跑档是哪一段配速');
  assert.match(rowOf(html, 'q3'), /-?\d+\.\d 步\/分/, '写着速度每快一档步频涨多少');
  assert.match(rowOf(html, 'q3'), /<td class="num">176 <small>[^<]*\d+ 分钟[^<]*<\/small><\/td>/, '表里是 176 步/分');
  assert.equal(app.state.acts.length, 27);
  // 右栏的答案：大字是 5 公里，下面是别的距离和依据；第一行的表里是同一组数
  let ans = answerOf(html);
  const now = app.state.res.timeline[app.state.report.latestIndex];
  const big = ans.match(/<div class="lead"><span class="k">5 公里[^<]*<\/span><svg class="bignum"[^>]*aria-label="(\d+:\d\d)">/);
  assert.ok(big, '答案里的大字');
  assert.equal(big[1], duration(now.predictions['5k'].time), '大字就是这一周 5 公里的预测');
  assert.match(ans, new RegExp(`<span class="r">参考范围 ${duration(now.predictions['5k'].lo)}–${duration(now.predictions['5k'].hi)}</span>`), '大字旁边写着参考范围');
  for (const old of ['预测区间', '上下范围', '冲劲', '冲刺', '步行']) assert.ok(!html.includes(old), `页面上的说法统一了，不该再出现“${old}”`);
  terms(html, '报告页');
  // 竖线（游标）不进画框外的标注，图例里那一条任何宽度都显示着
  assert.match(part(html, '<ul class="scroll-key">', '</ul>'), /<li class="always"><svg[^>]*>.*?<\/svg><span><b>竖线<\/b>是游标/);
  // VDOT 跑力是什么，在第一行那排数里解释一次（是一个指数，不是配速、不是成绩）；全页只解释这一次
  assert.match(rowOf(html, 'q1'), /<span>VDOT 跑力<span class="nb">（山顶）<\/span><br><small>Daniels 的跑步能力指数，越高越强[^<]*<\/small>/);
  assert.equal((html.match(/跑步能力指数/g) || []).length, 1, '只解释一次');
  for (const s of ['心率推算跑力', '实跑跑力', '短距离跑力', '周跑量']) assert.ok(rowOf(html, 'q1').includes(`<span>${s}`), `第一行那排数里有“${s}”`);
  assert.match(ans, new RegExp(`${now.nRuns} 次[^<，。]*路跑`), '写着是凭多少次路跑估的');
  assert.ok(ans.includes(`<div><dt>10 公里</dt><dd>${duration(now.predictions['10k'].time)}</dd></div>`));
  assert.ok(now.predictions.fm.caveat, '这份数据周跑量很小，全马只是理论值');
  assert.ok(ans.includes(`<div class="theory"><dt>全马</dt><dd>${duration(now.predictions.fm.time)}<sup>†</sup></dd></div>`), '全马要带记号');
  assert.match(ans, /<p>† [^<]*\d+ 公里[^<]*<\/p>/, '† 的意思写在下面：跑量撑不起这么长的距离');
  const q1 = rowOf(html, 'q1');
  assert.match(q1, /<td class="t">\d+:\d\d/, '有预测成绩');
  assert.equal(q1.match(/<tr class=" main"><th>5 km<\/th><td class="t">(\d+:\d\d)<\/td>/)[1], big[1], '表里的 5 公里和大字是同一个数');
  assert.match(q1, /<tr class="theory"><th>全马<\/th><td class="t">\d:\d\d:\d\d<sup>†<\/sup><\/td>/, '表里的全马也带记号');
  assert.match(q1, /<p>† [^<]*<\/p>/);
  assert.ok(!q1.includes('<td class="o">') && !/<thead><tr>.*?现在.*?<\/tr><\/thead>/.test(q1), '只看一个时刻时没有对照那一列');
  assert.ok(!rowOf(html, 'q2').includes('class="hrdiff"'));
  assert.ok((html.match(/<svg/g) || []).length >= 5);

  // 游标一开始停在现在，只有一个时刻
  const latest = app.state.report.latestIndex;
  assert.equal(app.state.report.cursorIndex, latest);
  assert.deepEqual(app.state.report.periods.map((p) => p.index), [latest]);
  assert.ok(ans.includes('<div class="when"><b>现在</b>') && part(ans, '<div class="when">', '</span>').includes(now.day), '答案栏写着是现在、截至哪一天');
  assert.match(ans, /data-act="step" data-d="1" disabled/, '已经在现在，往后没有了');
  assert.ok(!/data-act="step" data-d="-1" disabled/.test(ans));
  for (const act of ['now', 'pin', 'unpin']) assert.ok(!ans.includes(`data-act="${act}"`), `停在现在时没有“${act}”`);
  const weeks = [...html.matchAll(/<rect[^>]*data-act="cursor" data-i="(\d+)"/g)].map((m) => Number(m[1]));
  assert.ok(weeks.length >= 2 && weeks.at(-1) === latest, `${weeks.length} 个能停的周`);

  // 点画上最早的那一周：答案换成那一周，并和现在并排比
  const i = weeks[0];
  page.click(new RegExp(`<rect[^>]*data-act="cursor" data-i="${i}"[^>]*>`));
  assert.equal(app.state.cursor, i);
  assert.equal(app.state.report.cursorIndex, i);
  assert.deepEqual(app.state.report.periods.map((p) => p.index), [latest, i]);
  assert.equal(app.state.report.ability.preds[0].time, app.state.res.timeline[i].predictions[app.state.report.ability.preds[0].key].time, '能力曲线换成了那一周的');
  html = page.root.innerHTML;
  clean(html, '两个时刻并排比的页面');
  ans = answerOf(html);
  const tl = app.state.res.timeline;
  const then = tl[i];
  const when = part(ans, '<div class="when">', '</span>');
  assert.ok(!when.includes('<b>现在</b>') && when.includes(then.day), '答案栏换成了那一周，写着截至哪一天');
  assert.ok(ans.includes(`aria-label="${duration(then.predictions['5k'].time)}"`), '大字换成那一周的 5 公里');
  const gap = Math.abs(then.predictions['5k'].time - now.predictions['5k'].time);
  assert.ok(gap > 30, '这份数据里最早的一周和现在差得不少');
  const delta = ans.match(/<p class="delta">比<span[^>]*>现在<\/span> <b>([快慢])了 (\d+:\d\d)<\/b>(.*?)<\/p>/);
  assert.ok(delta, '和现在比');
  assert.equal(delta[1], then.predictions['5k'].time > now.predictions['5k'].time ? '慢' : '快', '快慢说对了');
  assert.equal(delta[2], duration(gap), '差多少也对');
  assert.ok(delta[3].includes(big[1]), '旁边写着现在是多少');
  assert.match(ans, /data-act="step" data-d="-1" disabled/, '最早的一周，往前没有了');
  const head = rowOf(html, 'q1').match(/<thead><tr>(.*?)<\/tr><\/thead>/);
  assert.ok(head, '预测表多出表头：两个时刻各一列');
  assert.match(head[1], new RegExp(`<th style="[^"]*">${then.day}</th><th style="[^"]*">现在</th>`), '先是游标那一周，再是对照（现在）');
  assert.ok(rowOf(html, 'q1').includes(`<tr class=" main"><th>5 km</th><td class="t">${duration(then.predictions['5k'].time)}</td><td class="o">${big[1]}</td>`), '5 公里那一行：那一周的成绩，旁边是现在的');
  const q2 = rowOf(html, 'q2');
  assert.match(q2, /<p class="say">心率漂移：每多跑一小时，同配速心率[高低] <span class="nb">\d+\.\d 次\/分<\/span>（现在是[高低] <span class="nb">\d+\.\d 次\/分<\/span>）。<\/p>/, '心率漂移的读法：每多跑一小时，同配速心率高几次/分；对照那一边也带单位');
  assert.match(q2, /<div class="hrdiff">/, '心率色带下面多出相差的那一排');
  assert.match(q2, /<div class="hrdiff">(?:<div[^>]*>[^<]*<\/div>)*?<div[^>]*>[快慢] \d+ 秒<\/div>/, '相差的那一排写着每公里快或慢多少秒');
  assert.match(q2, new RegExp(`<p class="cap">最下面一排是两个时候的差：同样的心率，${then.day} 比 现在 每公里快或慢几秒。灰字[^<]*推出来的。</p>`), '那一排是谁比谁、灰字是什么意思，写在下面');
  // 这时候展开其它曲线：每张图上两根竖着的虚线，说明里交代哪根是对照、哪根是游标
  app.actions.toggle({ k: 'strips' });
  const both = part(page.root.innerHTML, '<div class="strips open">', '<aside class="answer');
  assert.match(both, new RegExp(`<p class="cap">[^<]*两根竖着的虚线[^<]*<span[^>]*>群青</span>的是对照（现在），<span[^>]*>朱砂</span>的是游标[^<]*（${then.day}）。</p>`));
  assert.equal((both.match(/<line class="ref" y1[^>]*stroke-dasharray="2 4"\/>/g) || []).length, 2 * (both.match(/<svg class="chart"/g) || []).length, '每张图上两根');
  app.actions.toggle({ k: 'strips' });
  assert.equal((q2.match(/<div class="hrband">/g) || []).length, 2, '两个时刻各一条色带');
  assert.ok(q2.includes(`>${then.day}<small>`) && q2.includes('>现在<small>'), '两条色带各标着是哪个时刻');
  assert.equal(html.match(/<g class="cursors">.*?<\/g>/s)[0].match(/<line /g).length, 2, '画上两根游标');
  // 往后挪一周；把这一周设为对照；回到现在——变成“现在”对“那一周”
  press(page, /<button[^>]*data-act="step" data-d="1"[^>]*>/);
  assert.equal(app.state.report.cursorIndex, weeks[1]);
  if (weeks[1] !== latest) {
    press(page, /<button[^>]*data-act="pin"[^>]*>/);
    assert.equal(app.state.ref, weeks[1]);
    assert.deepEqual(app.state.report.periods.map((p) => p.index), [weeks[1]]);
    ans = answerOf(page.root.innerHTML);
    assert.ok(ans.includes('data-act="unpin"') && ans.includes('data-act="now"') && !ans.includes('data-act="pin"'), '对照就是游标这一周时：能改回现在，没有“拿这一周当对照”');
    press(page, /<button[^>]*data-act="now"[^>]*>/);
    assert.equal(app.state.cursor, null);
    assert.deepEqual(app.state.report.periods.map((p) => p.index), [weeks[1], latest]);
    ans = answerOf(page.root.innerHTML);
    assert.match(ans, /<div class="when"><b>现在<\/b>/);
    const pinned = tl[weeks[1]];
    const back = ans.match(/<p class="delta">比<span[^>]*>(\d{4}-\d\d-\d\d)<\/span> <b>([快慢])了 \d+:\d\d<\/b>(.*?)<\/p>/);
    assert.ok(back, '现在和定下的那一周比');
    assert.equal(back[1], pinned.day);
    assert.equal(back[2], now.predictions['5k'].time < pinned.predictions['5k'].time ? '快' : '慢');
    assert.ok(back[3].includes(duration(pinned.predictions['5k'].time)), '旁边写着那一周是多少');
    press(page, /<button[^>]*data-act="unpin"[^>]*>/);
  }
  assert.equal(app.state.ref, null);
  assert.deepEqual(app.state.report.periods.map((p) => p.index), [latest]);
  // 停不了的周（数据不足）点了没反应
  app.actions.cursor({ i: -1 });
  app.actions.cursor({ i: 99999 });
  assert.equal(app.state.cursor, null);

  // 点画上的一朵花：那次跑步的检查图出现在长卷下面
  page.click(/<circle[^>]*data-act="detail" data-id="[^"]+"[^>]*>/);
  html = page.root.innerHTML;
  assert.match(html, /<\/figure>\s*<div class="detail">/, '检查图紧跟在长卷后面');
  let det = detailOf(html);
  assert.ok(det.includes(`<b>${app.state.detailId}</b>`), '写着是哪个文件');
  assert.equal((det.match(/<svg class="chart"/g) || []).length, 3, '三张图：心率、配速、步频');
  assert.match(det, /心率/);
  assert.match(det, /模型/, '实际心率旁边是模型猜的心率');
  assert.match(det, /配速 \/km/);
  assert.match(det, /步频 步\/分/, '单次检查里有步频曲线');
  clean(det, '单次检查');
  press(page, /<button[^>]*data-act="close-detail"[^>]*>/);
  assert.equal(page.root.innerHTML.includes('class="detail"'), false);

  // 展开同一根时间轴上的其它曲线：预测配速、心率漂移、每次跑步的步频……
  const strips = (h) => part(h, '<div class="strips', '<aside class="answer');
  assert.match(strips(page.root.innerHTML), /^<div class="strips"><button[^>]*data-act="toggle" data-k="strips" aria-expanded="false">/);
  assert.ok(!strips(page.root.innerHTML).includes('<svg class="chart"'), '合着的时候里面的图不渲染');
  press(page, /<button[^>]*data-act="toggle" data-k="strips"[^>]*>/);
  html = page.root.innerHTML;
  assert.match(strips(html), /^<div class="strips open"><button[^>]*data-act="toggle" data-k="strips" aria-expanded="true">/);
  assert.ok((strips(html).match(/<svg class="chart"/g) || []).length >= 3, '至少三张：预测配速、心率漂移、步频');
  for (const s of ['比赛配速 /km', '心率漂移', '固定配速档的步频']) assert.ok(strips(html).includes(s), s);
  assert.match(strips(html), /^<div class="strips open"><button[^>]*>.*?<\/button><p class="cap">[^<]*那根竖着的虚线[^<]*游标[^<]*<\/p><figure/, '标题下面先交代图上竖着的虚线是什么');
  assert.ok(strips(html).includes('心率漂移：') && !strips(html).includes('次/分 每小时'), '心率漂移那张图的名字是一句通顺的话');
  assert.ok(strips(html).includes('心率漂移：每多跑一小时，同配速心率高几次/分'), '心率漂移的读法和第二行一样');
  assert.ok(strips(html).includes('后程掉速（有氧解耦）'), '后程掉速第一次出现时注明就是有氧解耦');
  terms(strips(html), '其它曲线');
  assert.ok(strips(html).includes('data-act="detail"'), '曲线上的点也能点开那次跑步');
  press(page, /<button[^>]*data-act="toggle" data-k="strips"[^>]*>/);
  assert.ok(!page.root.innerHTML.includes('比赛配速 /km'));

  // 第四行底下的四扇门：最好成绩、全部活动、设置、方法。一扇一扇打开，各管各的
  const doors = [
    ['pbs', '<section class="panel pbs">'],
    ['acts', '<section class="panel activities">'],
    ['settings', 'name="hrMax"'],
    ['methods', '<section class="panel about">'],
  ];
  const door = (k) => new RegExp(`<button type="button" class="door" data-act="toggle" data-k="${k}" aria-expanded="(true|false)">`);
  for (const [k, mark] of doors) {
    assert.equal(page.root.innerHTML.match(door(k))[1], 'false');
    assert.ok(!page.root.innerHTML.includes(mark));
    press(page, door(k));
    assert.equal(app.state.open[k], true);
    assert.equal(page.root.innerHTML.match(door(k))[1], 'true');
    assert.ok(page.root.innerHTML.includes(mark), `${k} 这扇门打开以后有 ${mark}`);
  }
  html = page.root.innerHTML;
  assert.match(rowOf(html, 'q4'), /<div class="panels"><section class="panel pbs">/, '门里的东西在第四行底下');
  for (const s of ['<summary><h2>方法和依据</h2></summary>', '参考文献', 'Minetti', 'GPX']) assert.ok(part(html, '<section class="panel about">', '</section>').includes(s), s);
  assert.match(html, /<section class="panel about"><details open><summary>/, '门里的方法和依据直接是展开的，不用再点一次');
  // 全部活动的表头：数值列和下面右对齐的数字对齐；最好成绩：一个距离后面的几个成绩各占一格
  assert.match(html, /<table class="acts"><thead><tr><th>开始<\/th><th>类型<\/th>(?:<th class="num"[^>]*>[^<]+<\/th>){6}<\/tr><\/thead>/);
  assert.match(part(html, '<section class="panel pbs">', '</section>'), /<tr><th>[^<]+<\/th><td><div class="efforts">(?:<span class="effort">.*?<\/span>)+<\/div><\/td><\/tr>/);
  // 数字和单位不从中间断开
  for (const s of ['次/分', '步/分', '（近 8 周平均）', '（林线）', '周的数据', 'VDOT 跑力 ']) assert.match(html, new RegExp(`<span class="nb">[^<]*${s}[^<]*</span>`), `“${s}”和它前面（后面）的数不断开`);
  assert.match(html, /<form class="settings" data-form="settings"[^>]*>.*?name="hrMax".*?name="hrRest".*?name="windowDays".*?data-act="recompute"/s, '设置：最大心率、静息心率、统计窗口、重新算');
  assert.match(html, /<label>统计窗口 <select name="windowDays">/, '设置里的叫法是“统计窗口”');
  assert.match(part(html, '<section class="panel activities">', '</section>'), /后程掉速（有氧解耦）[^<]*<\/span><\/p>\s*<div class="scroll"><table class="acts">/, '全部活动：表头前面先说后程掉速就是有氧解耦');
  terms(html, '四扇门都开着的报告页');
  // 再点一次合上，别的门不受影响
  press(page, door('methods'));
  html = page.root.innerHTML;
  assert.ok(!html.includes('<section class="panel about">') && html.includes('<section class="panel activities">') && html.includes('name="hrMax"'));
  // 全部活动：默认只看路跑，可以换成全部；点一行看那次跑步
  assert.match(html, /<input type="radio" name="filter" data-act="filter" data-v="road" checked>/);
  press(page, /<input[^>]*data-act="filter" data-v="all"[^>]*>/);
  assert.equal(app.state.filter, 'all');
  assert.match(page.root.innerHTML, /<input type="radio" name="filter" data-act="filter" data-v="all" checked>/);
  assert.equal((page.root.innerHTML.match(/<tr class="clickable" data-act="detail"/g) || []).length, 27, '27 次路跑各一行');
  page.click(/<tr class="clickable" data-act="detail" data-id="[^"]+">/);
  html = page.root.innerHTML;
  det = detailOf(html);
  assert.ok(det.includes(`<b>${app.state.detailId}</b>`), '点活动表里的一行，也是在画下面出检查图');
  assert.ok(html.includes(`<tr class="clickable active" data-act="detail" data-id="${app.state.detailId}">`), '那一行标出来了');
  press(page, /<button[^>]*data-act="close-detail"[^>]*>/);

  // 划掉一个假成绩后重新算（门还开着）；可以恢复
  const pbs = (h) => part(h, '<section class="panel pbs">', '</section>');
  assert.ok(!pbs(page.root.innerHTML).includes('data-act="unexclude"'));
  const key = pbs(page.root.innerHTML).match(/data-act="exclude" data-key="([^"]+)"/)[1];
  await app.actions.exclude({ key });
  assert.deepEqual(app.state.settings.excludeEfforts, [key]);
  assert.deepEqual(app.state.res.opts.excludeEfforts, [key], '重新算的时候真的没算它');
  html = page.root.innerHTML;
  assert.ok(pbs(html).includes(`data-act="unexclude" data-key="${key}"`), '划掉的列在下面，可以恢复');
  assert.ok(html.includes('<section class="panel pbs">') && html.includes('<section class="panel activities">'), '重新算过以后门还开着');
  await app.actions.exclude({ key });
  assert.deepEqual(app.state.settings.excludeEfforts, [key], '同一段划两次只记一次');
  await app.actions.unexclude({ key });
  assert.deepEqual(app.state.settings.excludeEfforts, []);
  assert.ok(!pbs(page.root.innerHTML).includes('data-act="unexclude"'));
  assert.ok(pbs(page.root.innerHTML).includes(`data-act="exclude" data-key="${key}"`));

  // 改最大心率：有氧估计随之变化
  const est = app.state.res.hrMax;
  assert.ok(app.state.report.overview.hrMaxEstimated && est > 150 && est < 200, '没填的时候是从数据里估的');
  assert.ok(rowOf(page.root.innerHTML, 'q4').includes(`最大心率 ${est}`));
  assert.match(page.root.innerHTML, new RegExp(`name="hrMax"[^>]*placeholder="${est}"[^>]*value=""`), '输入框空着，底下垫着估出来的数');
  const k0 = app.state.res.timeline.at(-1).vdotHr;
  app.state.settings.hrMax = '200';
  await app.actions.recompute();
  assert.equal(app.state.res.hrMax, 200);
  assert.equal(app.state.report.overview.hrMaxEstimated, false);
  assert.notEqual(app.state.res.timeline.at(-1).vdotHr, k0);
  html = page.root.innerHTML;
  assert.match(html, /name="hrMax"[^>]*value="200"/);
  assert.ok(rowOf(html, 'q4').includes('最大心率 200') && !rowOf(html, 'q4').includes(`最大心率 ${est}`), '第四行里说的最大心率跟着变');
  assert.match(html, /<button type="button" class="door" data-act="toggle" data-k="settings"[^>]*><b>[^<]*<\/b><span>[^<]*200[^<]*<\/span>/, '门上的小字也跟着变');
  clean(html, '改过设置的页面');
});

// ── 怎么导出跑步记录 ────────────────────────────────────────────────

test('怎么导出：先讲一次全导出来（标明这里读不读得了，读不了的可以发给作者），再讲只导几条', () => {
  assert.ok(BRANDS.length >= 5);
  assert.equal(new Set(BRANDS.map((b) => b.key)).size, BRANDS.length, '牌子的 key 不重复');
  for (const b of BRANDS) {
    const html = guideHtml(b.key);
    assert.ok(html.includes(`<button type="button" data-act="brand" data-k="${b.key}" aria-pressed="true">`), `${b.name} 选中了`);
    assert.equal((html.match(/aria-pressed="true"/g) || []).length, 1, '一次只选中一家');
    assert.equal((html.match(/data-act="brand"/g) || []).length, BRANDS.length, '每一家都有一个按钮');
    const lists = html.match(/<ol>.*?<\/ol>/gs) || [];
    for (const ol of lists) {
      const steps = (ol.match(/<li>/g) || []).length;
      assert.ok(steps >= 1 && steps <= 4, `${b.name} 的一套办法有 ${steps} 步`);
    }
    if (b.bulk) {
      // 批量在前，单次在后；批量的标题旁边标着这里读不读得了
      assert.equal(lists.length, 2, `${b.name}：两套办法`);
      const heads = [...html.matchAll(/<h4>([^<]+)(?:<span class="tag (\w+)">([^<]+)<\/span>)?<\/h4>/g)];
      assert.equal(heads.length, 2);
      assert.match(heads[0][1], /全/, '先讲一次全导出来');
      assert.equal(heads[0][2], b.bulk.reads, '标题旁边标着读不读得了');
      assert.equal(heads[1][2], undefined, '单次导出不用标');
      assert.ok(html.indexOf(lists[0]) < html.indexOf(lists[1]));
      if (b.bulk.reads === 'yes') assert.ok(!html.includes('class="gnote ask"'), '读得了的不用找作者');
      else {
        const ask = part(html, '<p class="gnote ask">', '</p>');
        assert.ok(ask.includes(b.bulk.why) && /发给[^<]*作者/.test(ask), `${b.name}：说了为什么读不了（或读不全），可以发给作者`);
        assert.ok(html.indexOf('<p class="gnote ask">') > html.indexOf(lists[0]) && html.indexOf('<p class="gnote ask">') < html.indexOf(lists[1]), '这句话紧跟在批量的步骤后面');
      }
      if (b.bulk.reads === 'no') assert.match(heads[0][3], /不支持/);
    } else {
      assert.equal(lists.length, 1, `${b.name}：只有通用的找法`);
      assert.match(html, /发给[^<]*作者/);
    }
    assert.ok(/TCX|GPX/.test(lists.join('')), `${b.name} 的步骤里说了导成什么格式`);
    for (const f of ['TCX', 'GPX', 'FIT']) assert.ok(html.includes(f), `${b.name}：交代了 ${f}`);
    assert.ok(!/https?:\/\//.test(html), '页面是离线的，不放链接');
    clean(html, `${b.name} 的导出办法`);
  }
  assert.equal(guideHtml('没有这一家'), guideHtml(BRANDS[0].key), '认不出来的牌子：看第一家');
  assert.equal(BRANDS[0].bulk.reads, 'yes', '默认看的那一家，批量导出来的包这里读得了');
  for (const r of ['yes', 'part', 'no']) assert.ok(BRANDS.some((b) => b.bulk && b.bulk.reads === r), `有 ${r} 的例子`);
});

test('读不了的格式：数得出是哪几种，不相干的文件不算；页面上说可以发给作者', async () => {
  assert.deepEqual(unsupported(['a.fit', 'b.FIT', 'c.fit.gz', 'd.tcx.gz', 'e.json', '里面/f.zip', '说明.txt', 'g.png']), { n: 6, kinds: ['FIT', '压成 .gz 的', 'JSON', '套在包里的 zip'] });
  assert.deepEqual(unsupported([]), { n: 0, kinds: [] });
  assert.deepEqual(unsupported(undefined), { n: 0, kinds: [] });
  // 只有 FIT：回到首页，说清楚是格式还不支持，可以发给作者
  const page = fakePage();
  const app = createApp(page);
  await app.load([new File(['FIT'], 'run1.fit'), new File(['FIT'], 'run2.fit')]);
  assert.equal(app.state.phase, 'error');
  assert.match(app.state.error, /这 2 个文件都是 FIT 格式[^。]*读不了。[^。]*把这些文件发给[^。]*作者/);
  await app.load([new File(['FIT'], 'run1.fit')]);
  assert.match(app.state.error, /^这个文件是 FIT 格式[^。]*读不了。[^。]*把它发给[^。]*作者/, '只有一个时说“它”，不说“它们”');
  assert.ok(!/它们/.test(app.state.error));
  assert.ok(page.root.innerHTML.includes('<aside class="answer howto">'), '导出办法就在旁边');
  // 不相干的文件：还是原来那句
  await app.load([new File(['x'], '说明.txt')]);
  assert.equal(app.state.phase, 'error');
  assert.ok(!/FIT|作者/.test(app.state.error) && /tcx/.test(app.state.error));
  // 能读的和读不了的混在一个包里：照常出报告，画下面交代跳过了几个
  const files = exportFiles.map((f) => ({ name: f.name, text: f.text })).concat([{ name: 'a.fit', text: 'FIT' }, { name: 'b.fit', text: 'FIT' }, { name: '说明.txt', text: '说明' }]);
  await app.load([zipOf(files)]);
  assert.equal(app.state.phase, 'ready', app.state.error);
  assert.match(part(page.root.innerHTML, '<p class="note">', '</p>'), /2 个文件是 FIT 格式[^。]*跳过了。[^。]*发给[^。]*作者/);
  await app.load([zipFile()]);
  assert.ok(!page.root.innerHTML.includes('<p class="note">'), '换一份干净的数据，这句话不留着');
});

test('怎么导出：首页点另一家步骤跟着换；报告页顶上能翻出来、收起来，读新数据时自己收起', async () => {
  const page = fakePage();
  const app = createApp(page);
  const howto = () => part(page.root.innerHTML, '<aside class="answer howto">', '</aside>');
  const panel = () => part(page.root.innerHTML, '<section class="guide-panel">', '</section>');
  const [first, second, third] = BRANDS.map((b) => b.key);
  assert.ok(howto().includes(guideHtml(first)));
  // 进场动画只有打开页面的第一次渲染带着；点一家牌子首页重画，不能再带（不然邀请的字会从透明重新浮上来）
  assert.ok(page.root.innerHTML.includes('<main class="page landing enter">'));
  press(page, new RegExp(`<button type="button" data-act="brand" data-k="${second}"[^>]*>`));
  assert.equal(app.state.brand, second);
  assert.ok(page.root.innerHTML.includes('<main class="page landing">') && !/class="[^"]*\benter\b/.test(page.root.innerHTML), '重画以后不带 enter');
  assert.ok(howto().includes(guideHtml(second)) && !howto().includes(guideHtml(first)), '首页右栏换成了第二家');
  // 读进数据：报告页上默认收着，顶上有一个入口
  await app.load([zipFile()]);
  assert.equal(app.state.phase, 'ready', app.state.error);
  assert.equal(panel(), '');
  press(page, /<button type="button" class="link" data-act="toggle" data-k="guide" aria-expanded="false">/);
  let html = page.root.innerHTML;
  assert.ok(panel().includes(guideHtml(second)), '摊开了，还记得刚才看的是哪一家');
  assert.ok(html.indexOf('<section class="guide-panel">') > 0 && html.indexOf('<section class="guide-panel">') < html.indexOf('<section class="plate" id="plate">'), '摊在画的上面');
  assert.match(html, /data-act="toggle" data-k="guide" aria-expanded="true"/);
  // 面板的标题和首页右栏的一样；“收起”紧跟在标题后面
  assert.match(panel(), /^<section class="guide-panel"><h3>怎么导出跑步记录<\/h3><button type="button" class="link" data-act="toggle" data-k="guide">收起<\/button><div class="guide">/);
  // “一次全导出来”和“只导几条”各包一层，面板里并排成两栏（样式表管），首页右栏里上下排
  const cols = [...guideHtml(second).matchAll(/<div class="gcol">(.*?)<\/div>(?=\s*(?:<div class="gcol">|<\/div>\s*<p class="gnote">))/gs)].map((x) => x[1]);
  assert.equal(cols.length, 2);
  assert.ok(/^<h4>一次全导出来/.test(cols[0]) && /^<h4>只导几条<\/h4><ol>/.test(cols[1]) && (cols[0].match(/<ol>/g) || []).length === 1 && (cols[1].match(/<ol>/g) || []).length === 1, '两部分各在一栏里');
  assert.equal((guideHtml(BRANDS.find((b) => !b.bulk).key).match(/<div class="gcol">/g) || []).length, 1, '没有批量办法的牌子只有一栏');
  press(page, new RegExp(`<button type="button" data-act="brand" data-k="${third}"[^>]*>`));
  assert.ok(panel().includes(guideHtml(third)));
  // 摊开着的时候页面照常能用：画、答案、四行都在
  html = page.root.innerHTML;
  assert.ok(html.includes('<figure class="handscroll">') && answerOf(html) && rowOf(html, 'q4'));
  clean(html, '摊开导出办法的报告页');
  // 收起
  press(page, /<section class="guide-panel"><h3>[^<]+<\/h3><button type="button" class="link" data-act="toggle" data-k="guide">/);
  assert.equal(panel(), '');
  // 摊开着去读新数据：读完以后是收着的
  app.actions.toggle({ k: 'guide' });
  assert.notEqual(panel(), '');
  await app.load([zipFile()]);
  assert.equal(app.state.phase, 'ready', app.state.error);
  assert.equal(panel(), '');
  assert.equal(app.state.brand, third, '看的是哪一家还记着');
});

// ── 各种文件一路读到页面上 ──────────────────────────────────────────

/** 画上可点的花（每次路跑一朵）。 */
const flowersOf = (html) => [...part(html, '<g class="hits">', '</g>').matchAll(/<circle[^>]*data-act="detail" data-id="([^"]+)"/g)].map((m) => m[1]);

test('合成数据的两种写法对得上：自己留着模拟结果写出的 TCX，和 syntheticExport 的逐字相同', () => {
  assert.deepEqual(RUNS.map(asTcx), exportFiles);
});

test('同一批跑步导出成 GPX：带手表距离的和 TCX 的结论一样；没有手表距离的按坐标算，差不到 1%', async () => {
  const load = async (files) => {
    const page = fakePage();
    const app = createApp(page);
    await app.load([zipOf(files, '导出.zip')]);
    assert.equal(app.state.phase, 'ready', app.state.error);
    return { page, app };
  };
  const tcx = await load(RUNS.map(asTcx));
  const want = fiveK(tcx.app);
  for (const [flavor, source, tol] of [
    ['gpxdata', 'device', 0.002],
    ['gpxtpx', 'gps', 0.01],
    ['gpx10', 'gps', 0.01],
  ]) {
    const { page, app } = await load(RUNS.map((r) => asGpx(r, { flavor })));
    assert.equal(app.state.acts.length, 27, flavor);
    assert.ok(app.state.acts.every((a) => a.format === 'gpx' && a.distSource === source && a.kind === 'road'), `${flavor}：都是 GPX，距离来自 ${source}`);
    assert.equal(app.state.res.roads.length, 27, flavor);
    assert.equal(app.state.res.hrMax, tcx.app.state.res.hrMax, `${flavor}：估出的最大心率一样`);
    assert.equal(app.state.report.latestIndex, tcx.app.state.report.latestIndex, flavor);
    assert.ok(Math.abs(fiveK(app) / want - 1) < tol, `${flavor}：5 公里预测 ${fiveK(app).toFixed(1)} 秒，TCX 是 ${want.toFixed(1)} 秒`);
    assert.equal(app.state.scroll.flowers.length, tcx.app.state.scroll.flowers.length, `${flavor}：画上的花一样多`);
    assert.equal(app.state.scroll.weeks.length, tcx.app.state.scroll.weeks.length, `${flavor}：能停游标的周一样多`);
    const html = page.root.innerHTML;
    clean(html, `${flavor} 的报告页`);
    assert.ok(answerOf(html).includes(`aria-label="${duration(fiveK(app))}"`), `${flavor}：答案栏的大字是 5 公里的预测`);
    const flowers = flowersOf(html);
    assert.equal(flowers.length, 27, `${flavor}：27 朵花`);
    assert.ok(flowers.every((id) => /^\d\d_\d\.gpx$/.test(id)), `${flavor}：每朵花点开是一个 .gpx`);
    // 点开一次：检查图照样有心率、配速、步频三张
    page.click(/<circle[^>]*data-act="detail" data-id="[^"]+"[^>]*>/);
    const det = detailOf(page.root.innerHTML);
    assert.ok(det.includes(`<b>${app.state.detailId}</b>`) && app.state.detailId.endsWith('.gpx'));
    assert.equal((det.match(/<svg class="chart"/g) || []).length, 3, `${flavor}：检查图里三张图`);
    clean(det, `${flavor} 的单次检查`);
  }
});

test('zip 里混着 TCX、GPX、重复的、读不了的、不认识的：读得进来，重复的只算一次，读不了的说得出原因', async () => {
  // 一半 TCX 一半 GPX（GPX 没有手表距离）
  const files = RUNS.map((r, k) => {
    const f = k % 2 ? asGpx(r) : asTcx(r);
    return { name: `导出/${f.name}`, text: f.text };
  });
  files.push({ name: '导出/again_00_0.gpx', text: asGpx(RUNS[0]).text }); // 00_0 又导了一份 GPX：留有手表距离的 TCX
  files.push({ name: '导出/again_00_1.tcx', text: asTcx(RUNS[1]).text }); // 00_1 原来是 GPX，又导了一份 TCX：留 TCX
  files.push({ name: '导出/route.gpx', text: '<gpx version="1.1"><rte><rtept lat="30" lon="120"/><rtept lat="30.1" lon="120"/></rte></gpx>' });
  files.push({ name: '导出/shared.gpx', text: `<gpx version="1.1"><trk><trkseg>${Array.from({ length: 40 }, (_, i) => `<trkpt lat="${30 + i * 1e-4}" lon="120"/>`).join('')}</trkseg></trk></gpx>` });
  files.push({ name: '导出/broken.tcx', text: '这不是 <XML' });
  files.push({ name: '导出/a.fit', text: 'FIT' });
  files.push({ name: '说明.txt', text: '说明' });
  const page = fakePage();
  const app = createApp(page);
  await app.load([zipOf(files)]);
  assert.equal(app.state.phase, 'ready', app.state.error);
  // 27 次跑步，一次不多一次不少
  assert.equal(app.state.acts.length, 27);
  assert.equal(app.state.all.length, 27 + 2 + 3, '全部读到的：27 次 + 2 份重复 + 3 个读不了');
  assert.deepEqual(app.state.skipped, ['导出/a.fit', '说明.txt']);
  const ids = app.state.acts.map((a) => a.id);
  assert.ok(ids.includes('00_0.tcx') && !ids.includes('again_00_0.gpx'), '同一次跑步的 TCX 和 GPX：留 TCX');
  assert.ok(ids.includes('again_00_1.tcx') && !ids.includes('00_1.gpx'), '后来补导的 TCX 有手表距离，换下原来的 GPX');
  assert.equal(app.state.acts.filter((a) => a.format === 'gpx').length, 12);
  assert.equal(app.state.acts.filter((a) => a.format === 'tcx').length, 15);
  assert.ok(app.state.acts.every((a) => a.distSource === (a.format === 'gpx' ? 'gps' : 'device')));
  assert.equal(app.state.res.roads.length, 27);
  const starts = app.state.acts.map((a) => a.startMs);
  assert.deepEqual(starts, starts.slice().sort((x, y) => x - y), '按时间排好了');
  // 结论和全是 TCX 时差不多
  const plain = createApp(fakePage());
  await plain.load([zipFile()]);
  assert.ok(Math.abs(fiveK(app) / fiveK(plain) - 1) < 0.01, `5 公里预测 ${fiveK(app).toFixed(1)} 对 ${fiveK(plain).toFixed(1)}`);
  let html = page.root.innerHTML;
  clean(html, '混合 zip 的报告页');
  assert.equal(flowersOf(html).length, 27, '画上 27 朵花');
  assert.deepEqual(flowersOf(html).slice().sort(), ids.slice().sort(), '花就是留下的那 27 次');
  // 有文件没读进来：画下面有一句交代，点得出是哪个文件
  const note = part(html, '<p class="note">', '</p>');
  assert.ok(note && /broken\.tcx|route\.gpx|shared\.gpx/.test(note), `有读不了的文件时页面上要说一声：${note}`);
  // 先说读不了的格式（只有 1 个 FIT：说“它”），再接着说读不出记录的 3 个（“还有”），读起来是两句顺着的话
  assert.match(note, /^<p class="note">有 1 个文件是 FIT 格式，这里还读不了，先跳过了。愿意的话，可以把它发给[^。]*作者[^。]*。 还有 3 个文件读不出跑步记录，比如 [^：]+：[^。]+。到最下面“全部活动”里选“全部”，能看到每一个的原因。<\/p>$/, note);
  assert.ok(!note.includes('它们'));
  // 概况里的数：一共多少（重复的不算）、几个读不了；跳过的文件有几个，设置那扇门里写着
  const o = app.state.report.overview;
  assert.deepEqual([o.total, o.failed, o.byKind.road], [30, 3, 27]);
  press(page, /<button[^>]*class="door" data-act="toggle" data-k="settings"[^>]*>/);
  const overview = part(page.root.innerHTML, '<section class="panel overview">', '</section>');
  assert.match(overview, /(?<!\d)30 [条个]/, '一共 30 条（重复的不算）');
  assert.match(overview, /3 个[^，。<]*读不了/);
  assert.match(overview, /2 个[^。<]*跳过/, '跳过了 2 个不认识的文件');
  assert.equal(app.state.dupes.length, 2);
  assert.deepEqual(app.state.dupes.map((d) => [d.id, d.keptId]).sort(), [['00_1.gpx', 'again_00_1.tcx'], ['again_00_0.gpx', '00_0.tcx']]);
  assert.match(overview, /2 [份个条][^。<]*重复/, '有 2 份重复的只算了一次，页面上说一声');
  // 全部活动里：读不了的各占一行，写着文件名和原因（默认只看路跑时不列）
  press(page, /<button[^>]*class="door" data-act="toggle" data-k="acts"[^>]*>/);
  assert.ok(!page.root.innerHTML.includes('<tr class="faint">'));
  press(page, /<input[^>]*data-act="filter" data-v="all"[^>]*>/);
  html = page.root.innerHTML;
  const failed = [...html.matchAll(/<tr class="faint"><td colspan="8">([^<]*)<\/td><\/tr>/g)].map((m) => m[1]).sort();
  assert.equal(failed.length, 3);
  assert.match(failed[0], /^broken\.tcx：不是 TCX 也不是 GPX/);
  assert.match(failed[1], /^route\.gpx：这是规划好的路线（GPX 的 rte），不是跑步记录$/);
  assert.match(failed[2], /^shared\.gpx：轨迹点没有时间/);
  assert.equal((html.match(/<tr class="clickable" data-act="detail"/g) || []).length, 27);
  assert.ok(!html.includes('data-id="again_00_0.gpx"') && !html.includes('data-id="00_1.gpx"'), '重复的那两份不列出来');
  // GPX 来的那些次也点得开
  page.click(/<tr class="clickable" data-act="detail" data-id="[^"]+\.gpx">/);
  assert.match(detailOf(page.root.innerHTML), /<b>\d\d_\d\.gpx<\/b>/);
});

test('不打包，直接选一堆 .gpx 和 .tcx：带 BOM 的、UTF-16 的、扩展名写错的都读得进来', async () => {
  const utf16 = (s) => {
    const out = new Uint8Array(2 + s.length * 2);
    out[0] = 0xff;
    out[1] = 0xfe;
    for (let i = 0; i < s.length; i++) {
      out[2 + i * 2] = s.charCodeAt(i) & 0xff;
      out[3 + i * 2] = s.charCodeAt(i) >> 8;
    }
    return out;
  };
  const files = RUNS.map((r, k) => {
    if (k === 0) return new File([utf16(asGpx(r).text)], `子文件夹/${r.base}.gpx`); // UTF-16
    if (k === 1) return new File([new Uint8Array([0xef, 0xbb, 0xbf]), asGpx(r).text], `${r.base}.gpx`); // UTF-8 带 BOM
    if (k === 2) return new File([asGpx(r).text], `${r.base}.tcx`); // 内容是 GPX，扩展名是 .tcx
    if (k === 3) return new File([asTcx(r).text], `${r.base}.gpx`); // 反过来
    return new File([(k % 3 ? asGpx(r) : asTcx(r)).text], k % 3 ? `${r.base}.gpx` : `${r.base}.tcx`);
  });
  files.push(new File(['x'], '照片.jpg'));
  const page = fakePage();
  const app = createApp(page);
  const loading = app.load(files);
  // 读的时候页面上是进度：第几个 / 一共 27 个（不认识的那个不算在里面）
  await until(() => app.state.phase !== 'loading' || (app.state.progress && app.state.progress.total > 0));
  if (app.state.phase === 'loading' && app.state.progress.stage !== 'analyze') {
    assert.equal(app.state.progress.total, 27);
    assert.match(part(page.root.innerHTML, '<div class="invite">', '</div>'), /\d+ \/ 27/);
  }
  await loading;
  assert.equal(app.state.phase, 'ready', app.state.error);
  assert.equal(app.state.acts.length, 27);
  assert.ok(app.state.all.every((a) => a.ok), app.state.all.filter((a) => !a.ok).map((a) => `${a.id}: ${a.why}`).join('；'));
  assert.deepEqual(app.state.skipped, ['照片.jpg']);
  const byId = Object.fromEntries(app.state.acts.map((a) => [a.id, a]));
  assert.equal(byId['00_0.gpx'].format, 'gpx', '带路径的名字只留文件名');
  assert.equal(byId['00_0.gpx'].name, '晨跑', 'UTF-16 里的中文没坏');
  assert.equal(byId['00_1.gpx'].startMs, RUNS[1].startMs, '带 BOM 的照常读');
  assert.equal(byId['00_2.tcx'].format, 'gpx', '按内容认，不按扩展名');
  assert.equal(byId['01_0.gpx'].format, 'tcx');
  const html = page.root.innerHTML;
  clean(html, '报告页');
  assert.ok(answerOf(html).includes(`aria-label="${duration(fiveK(app))}"`));
  assert.ok(!html.includes('class="note"'), '都读进来了，没有要交代的');
});

const bareGpx = () => zipOf(RUNS.map((r) => asGpx(r, { flavor: 'bare', type: null })));
/** 每公里爬 50 米的“越野跑”，有心率。 */
const trailGpx = () => zipOf(RUNS.slice(0, 6).map((r) => asGpx(r, { flavor: 'gpxdata', corrupt: (i, f) => (f.alt = (50 + r.sim.dist[i] * 0.05).toFixed(1)) })));

test('没有心率的 GPX：读得进来，画照样有（花和河），页面说明估不出实力是因为没有心率', async () => {
  const page = fakePage();
  const app = createApp(page);
  await app.load([bareGpx()]);
  assert.equal(app.state.phase, 'ready', app.state.error);
  assert.equal(app.state.acts.length, 27);
  assert.ok(app.state.acts.every((a) => a.kind === 'road' && a.hr.every(Number.isNaN)), '都是路跑，心率全是空的');
  assert.equal(app.state.res.roads.length, 27);
  assert.equal(app.state.report.latestIndex, -1, '给不出预测');
  const html = page.root.innerHTML;
  const ans = answerOf(html);
  assert.match(ans, /^<aside class="answer empty"/);
  assert.match(ans, /没有心率/, '答案栏说的是没有心率');
  assert.ok(!/没有路跑|近期数据不足/.test(ans), '不是没有路跑，也不是跑得少');
  assert.ok(!ans.includes('bignum') && !ans.includes('data-act="step"'), '没有预测，也没有游标可挪');
  // 第一行也要说对原因：27 次路跑摆在那儿，不能说“跑得太少”
  const q1 = rowOf(html, 'q1');
  assert.match(q1, /心率/, '第一行说的是缺心率');
  assert.ok(!/跑得太少|近期数据不足/.test(q1), '第一行不该说跑得太少');
  // 原因只在答案栏说全：第一行说一句短的并指回答案栏，第二行按真实原因说一句，都不把答案栏那一段再抄一遍
  const full = ans.match(/<p>([^<]+)<\/p>/)[1];
  assert.ok(full.length > 30 && /照样能看/.test(full), '答案栏里是说全的那一段');
  assert.equal(html.split(full).length - 1, 1, '说全的那一段全页只出现一次');
  assert.match(q1, /<p class="say">暂不预测比赛成绩。<\/p><div class="side"><p>因为这些路跑没有心率。[^<]*“还估不出来”[^<]*<\/p><\/div>/);
  const q2 = rowOf(html, 'q2');
  assert.match(q2, /<p class="say">这些路跑没有心率，画不出心率和配速的关系。<\/p>/, '第二行说的是没有心率，不是“还不够”');
  assert.ok(!/还不够|太少|没有路跑/.test(q2));
  // 画还在：每次跑步一朵花，点得开；标注里有花和河，没有山——两档字号的标注都一样
  assert.ok(html.includes('<figure class="handscroll">'));
  assert.equal(flowersOf(html).length, 27);
  assert.equal((html.match(/<g class="tip" data-key="run">/g) || []).length, 2);
  assert.equal((html.match(/<g class="tip" data-key="river">/g) || []).length, 2);
  assert.ok(!html.includes('<g class="tip" data-key="hill">'));
  // 图例只解释画里真有的东西：这幅画里没有山，就不讲山顶和林线；黄色的花有小图样和加粗的名字
  const key = part(html, '<ul class="scroll-key">', '</ul>');
  for (const term of ['山顶', '林线', '竖线']) assert.ok(!key.includes(`<b>${term}</b>`), `没有心率的画里没有山、也没有游标，图例不该讲“${term}”`);
  for (const term of ['一朵花', '河']) assert.ok(key.includes(`<b>${term}</b>`), `图例里有“${term}”`);
  assert.ok(!/>VDOT<\/text>|>跑力<\/text>/.test(html), '画里没有山，左边也就没有 VDOT 跑力那把尺');
  assert.match(key, /<li class="always"><svg width="30" height="16" aria-hidden="true"><circle [^>]*fill="#f2bc1b" stroke="#[0-9a-f]{6}" stroke-width="1"\/><\/svg><span><b>黄色的花<\/b>[^<]*心率[^<]*<\/span><\/li>/);
  for (const li of key.match(/<li[^>]*>.*?<\/li>/gs)) assert.match(li, /^<li[^>]*><svg [^>]*>.*?<\/svg><span><b>[^<]+<\/b>[^<]+<\/span><\/li>$/s, '图例的每一条都有小图样和加粗的名字');
  assert.equal((html.match(/<rect[^>]*data-act="cursor"/g) || []).length, 0);
  // 四行都在；四扇门和其它曲线打得开；点一朵花出那次跑步
  for (const id of ['q1', 'q2', 'q3', 'q4']) assert.match(rowOf(html, id), /<h2>[^<]+<br>[^<]+<\/h2>/, `${id} 还在`);
  for (const k of ['pbs', 'acts', 'settings', 'methods', 'strips']) app.actions.toggle({ k });
  const opened = page.root.innerHTML;
  for (const s of ['<section class="panel pbs">', '<section class="panel activities">', '<section class="panel overview">', '<section class="panel about">']) assert.ok(opened.includes(s), s);
  assert.equal((opened.match(/<tr class="clickable" data-act="detail"/g) || []).length, 27);
  page.click(/<circle[^>]*data-act="detail" data-id="[^"]+"[^>]*>/);
  const det = detailOf(page.root.innerHTML);
  assert.ok(det.includes(`<b>${app.state.detailId}</b>`), '单次检查打得开');
});

test('只有越野、没有路跑：说明没有路跑，全部活动里看得到读进来了什么', async () => {
  const page = fakePage();
  const app = createApp(page);
  await app.load([trailGpx()]);
  assert.equal(app.state.phase, 'ready', app.state.error);
  assert.deepEqual(app.state.acts.map((a) => a.kind), new Array(6).fill('trail'));
  assert.equal(app.state.res.roads.length, 0);
  assert.equal(app.state.scroll, null, '没有路跑就没有画');
  let html = page.root.innerHTML;
  assert.match(part(html, '<p class="note">', '</p>'), /没有路跑/);
  assert.ok(!html.includes('<figure class="handscroll"'));
  const ans = answerOf(html);
  assert.match(ans, /^<aside class="answer empty"/);
  assert.match(ans, /没有路跑/, '答案栏说的是没有路跑');
  // 原因只在答案栏说全；01 行一句短的并指回答案栏，02 行说的是没有路跑（不是“带心率的记录还不够”）
  const full = ans.match(/<p>([^<]+)<\/p>/)[1];
  assert.ok(/越野/.test(full) && /全部活动/.test(full));
  assert.equal(html.split(full).length - 1, 1, '说全的那一段全页只出现一次');
  assert.match(rowOf(html, 'q1'), /<p class="say">暂不预测比赛成绩。<\/p><div class="side"><p>因为没有路跑。[^<]*“还估不出来”[^<]*<\/p><\/div>/);
  assert.match(rowOf(html, 'q2'), /<p class="say">没有路跑，画不出心率和配速的关系。<\/p>/);
  assert.ok(!/心率的记录还不够|没有心率/.test(rowOf(html, 'q2')), '这些越野跑是有心率的，缺的是路跑');
  assert.match(rowOf(html, 'q3'), /步频数据不够/, '03 行照旧');
  const o = app.state.report.overview;
  assert.deepEqual([o.total, o.failed, o.byKind.road || 0, o.byKind.trail], [6, 0, 0, 6]);
  app.actions.toggle({ k: 'acts' });
  assert.ok(!page.root.innerHTML.includes('<tr class="faint">'), '默认只看路跑：一行也没有');
  app.actions.filter({ v: 'all' });
  html = page.root.innerHTML;
  assert.equal((html.match(/<tr class="faint">\s*<td>\d{4}-\d\d-\d\d \d\d:\d\d<\/td><td>越野[^<]*<small>每公里爬升 \d+ m<\/small><\/td>/g) || []).length, 6, '六次越野各一行，写着为什么不算路跑');
  assert.ok(!html.includes('data-act="detail"'), '不是路跑的点不开');
});

test('没有心率、没有路跑时，页面上不出现算坏了的数，原因也不张冠李戴', async () => {
  // 没有心率
  const noHr = fakePage();
  const a = createApp(noHr);
  await a.load([bareGpx()]);
  clean(noHr.root.innerHTML, '没有心率的报告页');
  for (const k of ['pbs', 'acts', 'settings', 'strips']) a.actions.toggle({ k });
  noHr.click(/<circle[^>]*data-act="detail" data-id="[^"]+"[^>]*>/);
  clean(noHr.root.innerHTML, '没有心率的报告页（四扇门和单次检查都开着）');
  // 没有路跑（这些越野跑是有心率的）
  const noRoad = fakePage();
  const b = createApp(noRoad);
  await b.load([trailGpx()]);
  assert.ok(b.state.acts.every((x) => x.kind === 'trail' && x.summary.hrRun > 100), '越野跑里是有心率的');
  clean(noRoad.root.innerHTML, '没有路跑的报告页');
  for (const k of ['pbs', 'acts', 'settings', 'strips']) b.actions.toggle({ k });
  b.actions.filter({ v: 'all' });
  const html = noRoad.root.innerHTML;
  clean(html, '没有路跑的报告页（四扇门都开着）');
  assert.ok(!/没有心率/.test(answerOf(html)), '这些记录里有心率，缺的是路跑，答案栏不该说“没有心率”');
  assert.ok(!/花和河/.test(answerOf(html)), '这时候页面上没有画，不该叫人去看画上的花和河');
});

test('选错文件：给出提示，回到首页；读不了的轨迹文件进报告，原因列在全部活动里', async () => {
  const page = fakePage();
  const app = createApp(page);
  await app.load([new File(['hello'], 'notes.txt')]);
  assert.equal(app.state.phase, 'error');
  let html = page.root.innerHTML;
  assert.match(html, /<p class="error">没有找到能读的跑步记录/);
  for (const s of ['zip', '.tcx', '.gpx']) assert.ok(part(html, '<p class="error">', '</p>').includes(s), `提示里说了可以选 ${s}`);
  assert.match(html, /<button type="button" data-act="pick">/, '回到首页，可以重选');
  // 什么都没选：不动
  await app.load([]);
  await app.load(null);
  assert.equal(app.state.phase, 'error');
  // 坏掉的 zip：说得出是 zip 的问题
  await app.load([new File([new Uint8Array(100)], '坏的.zip')]);
  assert.equal(app.state.phase, 'error');
  assert.match(page.root.innerHTML, /<p class="error">[^<]*zip/);
  // 扩展名对、内容不对：算“读不了的活动”，不是“没找到文件”
  await app.load([new File(['hello'], 'notes.gpx')]);
  assert.equal(app.state.phase, 'ready', app.state.error);
  assert.equal(app.state.acts.length, 0);
  html = page.root.innerHTML;
  assert.match(part(html, '<p class="note">', '</p>'), /没有路跑/);
  clean(html, '什么都没读进来的报告页');
  app.actions.toggle({ k: 'acts' });
  app.actions.filter({ v: 'all' });
  assert.match(page.root.innerHTML, /<tr class="faint"><td colspan="8">notes\.gpx：不是 TCX 也不是 GPX/);
  // 接着换一份好的数据：照常出报告，刚才的提示不留着
  await app.load([zipFile()]);
  assert.equal(app.state.phase, 'ready', app.state.error);
  assert.equal(app.state.acts.length, 27);
  assert.ok(!page.root.innerHTML.includes('class="note"') && !page.root.innerHTML.includes('class="error"'));
  await until(() => true);
});
