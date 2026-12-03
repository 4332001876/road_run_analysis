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
});

test('载入 zip → 分析 → 报告；点时期、看单次、排除段落、改设置', async () => {
  const page = fakePage();
  const app = createApp(page);
  assert.equal(page.window.__roadrun, app);
  await app.load([zipFile()]);
  assert.equal(app.state.phase, 'ready', app.state.error);
  let html = page.root.innerHTML;
  for (const s of ['当前能力', '各时期能力', '不同时期：各心率能跑多快', '耐力', '步频与步幅', '训练里的最佳段落', '活动']) assert.ok(html.includes(s), s);
  // 步频板块：合成数据的步频恒为 176 步/分
  const form = app.state.report.form;
  assert.ok(form && form.curve.length >= 2);
  assert.ok(Math.abs(form.overall.easy.spm - 176) < 0.01);
  assert.equal(form.periods.length, app.state.report.periods.length);
  assert.match(html, /慢跑档 \d:\d\d~\d:\d\d 的步频/);
  assert.match(html, /步频涨 -?\d+\.\d 步\/分/);
  assert.equal(app.state.acts.length, 27);
  assert.match(html, /<td class="num big">\d+:\d\d/, '有预测成绩');
  assert.match(html, /依据此前 6 周的 \d+ 次路跑/);
  assert.match(html, /<tr class="caveat"><td>全马<\/td>.*?只是理论值/s, '这份数据周跑量很小，全马预测要带提示');
  assert.ok((html.match(/<svg/g) || []).length >= 5);

  // 点时间线上的点：加入对比
  const before = app.state.report.periods.length;
  const dot = html.match(/<circle class="dot clickable[^"]*"[^>]*data-act="period" data-i="(\d+)"/);
  const i = Number(dot[1]);
  const wasSelected = app.state.report.selected.includes(i);
  page.click(new RegExp(`<circle[^>]*data-act="period" data-i="${i}"[^>]*>`));
  assert.equal(app.state.report.periods.length, before + (wasSelected ? -1 : 1));
  page.click(/<button[^>]*data-act="reset-periods"[^>]*>/);
  assert.equal(app.state.selected, null);

  // 单次检查
  page.click(/<tr class="clickable[^"]*" data-act="detail" data-id="[^"]+"[^>]*>/);
  html = page.root.innerHTML;
  assert.match(html, /class="detail"/);
  assert.match(html, /模型（/);
  assert.match(html, /步频 步\/分/, '单次检查里有步频曲线');
  page.click(/<button[^>]*data-act="close-detail"[^>]*>/);
  assert.equal(page.root.innerHTML.includes('class="detail"'), false);

  // 全部活动
  page.click(/<input[^>]*data-act="filter" data-v="all"[^>]*>/);
  assert.equal(app.state.filter, 'all');

  // 排除一个段落后重新分析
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
