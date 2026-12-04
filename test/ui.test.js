import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/ui/main.js';
import { render } from '../src/ui/view.js';
import { lineChart, niceTicks, monthTicks, esc } from '../src/ui/charts.js';
import { fakePage, until } from './helpers/page.js';
import { makeZip } from './helpers/zip.js';
import { syntheticExport } from './helpers/synth.js';

const exportFiles = syntheticExport(9);
const zipFile = () => new File([makeZip(exportFiles.map((f) => ({ name: `export/${f.name}`, data: Buffer.from(f.text) })))], '高驰手表数据.zip');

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

test('首页：拖放区和选择按钮', () => {
  const html = render({ phase: 'idle' });
  assert.match(html, /data-act="pick"/);
  assert.match(html, /id="file-input"/);
  assert.match(html, /方法和依据/);
  // 读不出东西时，提示写在画布下面（转义过）
  assert.match(render({ phase: 'error', error: '没有找到 <TCX> 文件' }), /<p class="error">没有找到 &lt;TCX&gt; 文件<\/p>/);
});

test('载入 zip → 分析 → 报告；挪游标、设对照、看单次、翻到背面排除段落、改设置', async () => {
  const page = fakePage();
  const app = createApp(page);
  assert.equal(page.window.__roadrun, app);
  await app.load([zipFile()]);
  assert.equal(app.state.phase, 'ready', app.state.error);
  let html = page.root.innerHTML;
  // 骨架：长卷、这一刻、两块切面；凭据和其它指标默认合着
  for (const s of ['<figure class="handscroll">', '<h2>现在</h2>', '各心率能跑多快', '步频与步幅', '画的背面', '同一根时间轴上的其它指标']) assert.ok(html.includes(s), s);
  for (const s of ['<h2>训练里的最佳段落</h2>', '<h2>活动</h2>', '预测比赛配速', 'name="hrMax"']) assert.ok(!html.includes(s), `${s} 默认不显示`);
  assert.ok(!html.includes('class="plate"'), '报告页不再挂标本小图');
  // 步频板块：合成数据的步频恒为 176 步/分
  const form = app.state.report.form;
  assert.ok(form && form.curve.length >= 2);
  assert.ok(Math.abs(form.overall.easy.spm - 176) < 0.01);
  assert.equal(form.periods.length, app.state.report.periods.length);
  assert.match(html, /慢跑档 \d:\d\d~\d:\d\d 的步频/);
  assert.match(html, /步频涨 -?\d+\.\d 步\/分/);
  assert.equal(app.state.acts.length, 27);
  // 三句白话和预测表
  assert.match(html, /现在大约能跑：5 公里 <b>\d+:\d\d<\/b>/);
  assert.match(html, /<td class="num big">\d+:\d\d/, '有预测成绩');
  assert.match(html, /依据此前 6 周的 \d+ 次路跑/);
  assert.match(html, /<tr class="caveat"><td>全马<\/td>.*?只是理论值/s, '这份数据周跑量很小，全马预测要带提示');
  assert.ok((html.match(/<svg/g) || []).length >= 5);

  // 游标一开始停在现在，只有一个时刻
  const latest = app.state.report.latestIndex;
  assert.equal(app.state.report.cursorIndex, latest);
  assert.deepEqual(app.state.report.periods.map((p) => p.index), [latest]);
  assert.match(html, /<span class="when"[^>]*>现在<small>截至 \d{4}-\d\d-\d\d<\/small><\/span>/);
  const weeks = [...html.matchAll(/<rect[^>]*data-act="cursor" data-i="(\d+)"/g)].map((m) => Number(m[1]));
  assert.ok(weeks.length >= 2 && weeks.at(-1) === latest, `${weeks.length} 个能停的周`);

  // 点画上最早的那一周：下面换成那一周，并和现在并排比
  const i = weeks[0];
  page.click(new RegExp(`<rect[^>]*data-act="cursor" data-i="${i}"[^>]*>`));
  assert.equal(app.state.cursor, i);
  assert.equal(app.state.report.cursorIndex, i);
  assert.deepEqual(app.state.report.periods.map((p) => p.index), [latest, i]);
  assert.equal(app.state.report.ability.preds[0].time, app.state.res.timeline[i].predictions[app.state.report.ability.preds[0].key].time, '能力曲线换成了那一周的');
  html = page.root.innerHTML;
  assert.match(html, /<h2>那时 · 截至 \d{4}-\d\d-\d\d<\/h2>/);
  assert.match(html, /比<span[^>]*>现在<\/span>：5 公里[快慢] \d+:\d\d（\d+:\d\d 对 \d+:\d\d）/);
  assert.match(html, /<th style="[^"]*">现在<\/th><th>区间<\/th>/, '预测表多出对照那一列');
  assert.match(html, /比现在<br><small>每公里<\/small><\/th>/, '心率表多出相差那一列');
  assert.equal(html.match(/<g class="cursors">.*?<\/g>/s)[0].match(/<line /g).length, 2, '画上两根游标');
  // 往后挪一周；把这一周设为对照；回到现在——变成“现在”对“那一周”
  page.click(/<button[^>]*data-act="step" data-d="1"[^>]*>/);
  assert.equal(app.state.report.cursorIndex, weeks[1]);
  if (weeks[1] !== latest) {
    page.click(/<button[^>]*data-act="pin"[^>]*>/);
    assert.equal(app.state.ref, weeks[1]);
    assert.deepEqual(app.state.report.periods.map((p) => p.index), [weeks[1]]);
    page.click(/<button[^>]*data-act="now"[^>]*>/);
    assert.equal(app.state.cursor, null);
    assert.deepEqual(app.state.report.periods.map((p) => p.index), [weeks[1], latest]);
    page.click(/<button[^>]*data-act="unpin"[^>]*>/);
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
  assert.match(html, /模型（/);
  assert.match(html, /步频 步\/分/, '单次检查里有步频曲线');
  page.click(/<button[^>]*data-act="close-detail"[^>]*>/);
  assert.equal(page.root.innerHTML.includes('class="detail"'), false);

  // 展开同一根时间轴上的其它指标
  page.click(/<button[^>]*data-act="toggle" data-k="strips"[^>]*>/);
  html = page.root.innerHTML;
  for (const s of ['预测比赛配速', '心率漂移 bpm/小时', '每次跑步在固定配速档的步频']) assert.ok(html.includes(s), s);
  page.click(/<button[^>]*data-act="toggle" data-k="strips"[^>]*>/);
  assert.ok(!page.root.innerHTML.includes('预测比赛配速'));

  // 翻到背面：最佳段落、活动、设置
  page.click(/<button[^>]*data-act="toggle" data-k="back"[^>]*>/);
  html = page.root.innerHTML;
  for (const s of ['<h2>训练里的最佳段落</h2>', '<h2>活动</h2>', 'name="hrMax"', '方法和依据']) assert.ok(html.includes(s), s);
  page.click(/<input[^>]*data-act="filter" data-v="all"[^>]*>/);
  assert.equal(app.state.filter, 'all');

  // 排除一个段落后重新分析（背面还开着）
  const key = page.root.innerHTML.match(/data-act="exclude" data-key="([^"]+)"/)[1];
  await app.actions.exclude({ key });
  assert.deepEqual(app.state.settings.excludeEfforts, [key]);
  assert.match(page.root.innerHTML, /已排除/);
  await app.actions.unexclude({ key });
  assert.deepEqual(app.state.settings.excludeEfforts, []);

  // 改最大心率：有氧估计随之变化
  const k0 = app.state.res.timeline.at(-1).vdotHr;
  app.state.settings.hrMax = '200';
  await app.actions.recompute();
  assert.equal(app.state.res.hrMax, 200);
  assert.notEqual(app.state.res.timeline.at(-1).vdotHr, k0);
  assert.match(page.root.innerHTML, /name="hrMax"[^>]*value="200"/);
});

test('选错文件：给出提示，回到首页', async () => {
  const page = fakePage();
  const app = createApp(page);
  await app.load([new File(['hello'], 'notes.txt')]);
  assert.equal(app.state.phase, 'error');
  assert.match(page.root.innerHTML, /没有找到 TCX 文件/);
  await until(() => true);
});
