// 拖进来的文件和文件夹；在画上拖游标。都用假的事件和假的条目来测，不开浏览器。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { droppedFiles } from '../src/ui/drop.js';
import { weekAt } from '../src/ui/paint/scroll.js';
import { createApp } from '../src/ui/main.js';
import { fakePage } from './helpers/page.js';
import { makeZip } from './helpers/zip.js';
import { syntheticExport, simulate, plans, toTcx, toGpx } from './helpers/synth.js';

const fileEntry = (name) => ({ isFile: true, isDirectory: false, name, file: (ok) => ok({ name }) });
/** 假的文件夹条目：像浏览器那样分批给（每批 batch 个），读完了给一个空的。 */
function dirEntry(name, children, batch = 2) {
  return {
    isFile: false,
    isDirectory: true,
    name,
    createReader() {
      let at = 0;
      return { readEntries: (ok) => (ok(children.slice(at, at + batch)), (at += batch)) };
    },
  };
}
const item = (entry) => ({ kind: 'file', webkitGetAsEntry: () => entry });

test('拖进来的是文件：就是 dataTransfer.files', async () => {
  const a = { name: 'a.zip' };
  const b = { name: 'b.tcx' };
  assert.deepEqual(await droppedFiles({ files: [a, b], items: [item(fileEntry('a.zip')), item(fileEntry('b.tcx'))] }), [a, b]);
  // 浏览器不给条目（或者根本没有 items）也行
  assert.deepEqual(await droppedFiles({ files: [a] }), [a]);
  assert.deepEqual(await droppedFiles({ files: [a], items: [{ kind: 'file' }, { kind: 'string', webkitGetAsEntry: () => null }] }), [a]);
  assert.deepEqual(await droppedFiles({ files: [], items: [] }), []);
  assert.deepEqual(await droppedFiles(null), []);
});

test('拖进来的是文件夹：一层层走进去，分批读的也读全', async () => {
  const inner = dirEntry('2026', [fileEntry('c.tcx'), fileEntry('d.tcx'), fileEntry('e.tcx')]);
  const top = dirEntry('导出', [fileEntry('a.tcx'), fileEntry('说明.txt'), inner, fileEntry('b.tcx')]);
  // 这时 dataTransfer.files 里只有一个读不出内容的“文件夹文件”，不能用它
  const got = await droppedFiles({ files: [{ name: '导出' }], items: [item(top), item(fileEntry('另一个.zip'))] });
  assert.deepEqual(got.map((f) => f.name), ['a.tcx', '说明.txt', 'c.tcx', 'd.tcx', 'e.tcx', 'b.tcx', '另一个.zip']);
  // 读文件夹出错：把错误交出去，不吞掉
  const broken = { isFile: false, isDirectory: true, createReader: () => ({ readEntries: (ok, fail) => fail(new Error('拒绝访问')) }) };
  await assert.rejects(droppedFiles({ files: [], items: [item(broken)] }), /拒绝访问/);
});

test('最近的那一周', () => {
  const m = { weeks: [{ i: 3, x: 100 }, { i: 4, x: 120 }, { i: 9, x: 300 }] };
  assert.equal(weekAt(m, 0), 3);
  assert.equal(weekAt(m, 109), 3);
  assert.equal(weekAt(m, 111), 4);
  assert.equal(weekAt(m, 209), 4, '雾里（没有可停的周）靠到近的那一头');
  assert.equal(weekAt(m, 211), 9);
  assert.equal(weekAt(m, 5000), 9);
  assert.equal(weekAt({ weeks: [] }, 10), -1);
});

const exportZip = () => new File([makeZip(syntheticExport(9).map((f) => ({ name: `export/${f.name}`, data: Buffer.from(f.text) })))], 'x.zip');
/** 假页面再配上 classList 和一个能量出位置的长卷：画面 1040 宽，在屏幕上从 left 起、占 width 宽。 */
function draggablePage(left = 200, width = 520) {
  const page = fakePage();
  const classes = new Set();
  page.root.classList = { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)), contains: (c) => classes.has(c) };
  page.root.querySelector = function (sel) {
    return sel === 'svg.scroll-ink' && this.innerHTML.includes('<svg class="scroll-ink"') ? { getBoundingClientRect: () => ({ left, width }) } : null;
  };
  return page;
}
const settled = async (app) => {
  for (let k = 0; k < 4000 && app.state.phase !== 'ready' && app.state.phase !== 'error'; k++) await new Promise((r) => setTimeout(r, 5));
};

test('把文件拖到页面上：经过时画布亮一圈，松手就读；拖的不是文件就不理', async () => {
  const page = draggablePage();
  const app = createApp(page);
  const L = page.listeners;
  let prevented = 0;
  const ev = (extra) => ({ preventDefault: () => prevented++, ...extra });
  // 拖的是页面上的一段字：不拦，也不亮
  L.dragover(ev({ dataTransfer: { types: ['text/plain'] } }));
  assert.equal(prevented, 0);
  assert.equal(page.root.classList.contains('dropping'), false);
  // 拖的是文件
  const dt = { types: ['Files'], files: [exportZip()], items: [] };
  L.dragover(ev({ dataTransfer: dt }));
  assert.equal(prevented, 1, '要拦下来，不然浏览器不让放');
  assert.equal(dt.dropEffect, 'copy');
  assert.equal(page.root.classList.contains('dropping'), true);
  // 在页面里的元素之间挪：不算离开；拖出窗口才算
  L.dragleave({ relatedTarget: {} });
  assert.equal(page.root.classList.contains('dropping'), true);
  L.dragleave({ relatedTarget: null });
  assert.equal(page.root.classList.contains('dropping'), false);
  L.dragover(ev({ dataTransfer: dt }));
  // 松手
  L.drop(ev({ dataTransfer: dt }));
  assert.equal(prevented, 3, '松手也要拦下来，不然浏览器会去打开那个文件');
  assert.equal(page.root.classList.contains('dropping'), false);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(app.state.phase, 'loading');
  await settled(app);
  assert.equal(app.state.phase, 'ready', app.state.error);
  assert.equal(app.state.acts.length, 27);

  // 拖进来一个文件夹（里面是 zip）：也读得出来
  const page2 = draggablePage();
  const app2 = createApp(page2);
  const zip = exportZip();
  const folder = { isFile: false, isDirectory: true, createReader: () => { let done = false; return { readEntries: (ok) => (ok(done ? [] : [{ isFile: true, isDirectory: false, file: (ok2) => ok2(zip) }]), (done = true)) }; } };
  page2.listeners.drop(ev({ dataTransfer: { types: ['Files'], files: [{ name: '文件夹', arrayBuffer: async () => new ArrayBuffer(0) }], items: [item(folder)] } }));
  await new Promise((r) => setTimeout(r, 20));
  await settled(app2);
  assert.equal(app2.state.phase, 'ready', app2.state.error);
  assert.equal(app2.state.acts.length, 27);

  // 拖进来的东西里没有能用的：说清楚
  const page3 = draggablePage();
  const app3 = createApp(page3);
  page3.listeners.drop(ev({ dataTransfer: { types: ['Files'], files: [new File(['x'], '照片.jpg')], items: [] } }));
  await new Promise((r) => setTimeout(r, 20));
  await settled(app3);
  assert.equal(app3.state.phase, 'error');
  const hint = page3.root.innerHTML.match(/<p class="error">([^<]*)<\/p>/);
  assert.ok(hint, '提示写在画布下面');
  assert.match(hint[1], /没有找到能读的跑步记录/);
  for (const s of ['zip', '.tcx', '.gpx']) assert.ok(hint[1].includes(s), `提示里说了可以拖 ${s}`);
  assert.match(page3.root.innerHTML, /<div class="scroll-stage" data-act="pick">/, '回到首页的空画布，可以再拖');

  // 读文件夹出错：页面上说出来，不是悄悄没反应
  const page4 = draggablePage();
  const app4 = createApp(page4);
  const broken = { isFile: false, isDirectory: true, createReader: () => ({ readEntries: (ok, fail) => fail(new Error('拒绝访问')) }) };
  page4.listeners.drop(ev({ dataTransfer: { types: ['Files'], files: [], items: [item(broken)] } }));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(app4.state.phase, 'error');
  assert.match(page4.root.innerHTML, /<p class="error">[^<]*拒绝访问[^<]*<\/p>/);
});

test('拖进来的是 GPX：散着的文件、文件夹里的、和 TCX 混着的，都读得出来；同一次跑步的两种格式只算一次', async () => {
  const runs = [];
  const t0 = Date.UTC(2025, 2, 3, 12);
  for (let w = 0; w < 9; w++) {
    [plans.easy(30, 2.9), plans.tempo(3.9), plans.intervals(4, 4.5)].forEach((plan, i) => {
      runs.push({ base: `${w}_${i}`, sim: simulate(plan, { a: 153 - w * 0.5, noise: 2, seed: w * 10 + i }), startMs: t0 + (w * 7 + i * 2) * 86400e3 });
    });
  }
  const gpx = (r) => new File([toGpx(r.sim, { startMs: r.startMs, flavor: 'gpxtpx' })], `${r.base}.gpx`);
  const tcx = (r) => new File([toTcx(r.sim, { startMs: r.startMs })], `${r.base}.tcx`);
  const ev = (extra) => ({ preventDefault: () => {}, ...extra });

  // 散着拖 27 个 .gpx
  const page = draggablePage();
  const app = createApp(page);
  page.listeners.drop(ev({ dataTransfer: { types: ['Files'], files: runs.map(gpx), items: [] } }));
  await new Promise((r) => setTimeout(r, 20));
  await settled(app);
  assert.equal(app.state.phase, 'ready', app.state.error);
  assert.equal(app.state.acts.length, 27);
  assert.ok(app.state.acts.every((a) => a.format === 'gpx' && a.distSource === 'gps' && a.kind === 'road'));
  assert.ok(app.state.scroll.weeks.length >= 4, '估得出实力，游标有地方停');

  // 拖一个文件夹：里面一层是 .tcx，子文件夹里是同一批跑步的 .gpx，还有不相干的文件
  const entry = (file) => ({ isFile: true, isDirectory: false, name: file.name, file: (ok) => ok(file) });
  const sub = dirEntry('gpx', [...runs.map((r) => entry(gpx(r))), entry(new File(['x'], '说明.txt'))], 5);
  const top = dirEntry('导出', [...runs.slice(0, 20).map((r) => entry(tcx(r))), sub], 7);
  const page2 = draggablePage();
  const app2 = createApp(page2);
  page2.listeners.drop(ev({ dataTransfer: { types: ['Files'], files: [{ name: '导出' }], items: [item(top)] } }));
  await new Promise((r) => setTimeout(r, 20));
  await settled(app2);
  assert.equal(app2.state.phase, 'ready', app2.state.error);
  assert.equal(app2.state.all.length, 47, '20 个 TCX + 27 个 GPX 都读了');
  assert.equal(app2.state.acts.length, 27, '同一次跑步的两种格式只算一次');
  assert.equal(app2.state.acts.filter((a) => a.format === 'tcx').length, 20, '两种都有的留 TCX（有手表距离）');
  assert.equal(app2.state.acts.filter((a) => a.format === 'gpx').length, 7);
  assert.deepEqual(app2.state.skipped, ['说明.txt']);
  // 画上的游标照样能拖
  const weeks = app2.state.scroll.weeks;
  const on = { closest: (sel) => (sel === '[data-act="cursor"]' ? { dataset: { act: 'cursor', i: String(weeks[0].i) } } : null) };
  page2.listeners.pointerdown({ target: on, clientX: 200 + weeks[0].x / 2, button: 0, preventDefault: () => {} });
  assert.equal(app2.state.report.cursorIndex, weeks[0].i);
  page2.listeners.pointermove({ clientX: 200 + weeks[1].x / 2, buttons: 1 });
  assert.equal(app2.state.report.cursorIndex, weeks[1].i);
  page2.listeners.pointerup({});
});

test('在画上按住左右拖：游标跟到指针底下最近的那一周；松手就停', async () => {
  const page = draggablePage(200, 520); // 画面上的 1 个单位 = 屏幕上的半个像素
  const app = createApp(page);
  await app.load([exportZip()]);
  const L = page.listeners;
  const m = app.state.scroll;
  const latest = app.state.report.latestIndex;
  const weeks = m.weeks;
  assert.ok(weeks.length >= 4, `${weeks.length} 个能停的周`);
  const screenX = (w) => 200 + w.x / 2;
  const on = (dataset) => ({ closest: (sel) => (dataset && sel === '[data-act="cursor"]' ? { dataset } : null) });
  let prevented = 0;
  const down = (w, extra = {}) => L.pointerdown({ target: on({ act: 'cursor', i: String(w.i) }), clientX: screenX(w), button: 0, preventDefault: () => prevented++, ...extra });
  const move = (x, buttons = 1) => L.pointermove({ clientX: x, buttons });

  // 没按下的时候，指针在画上挪来挪去不动游标
  move(screenX(weeks[0]));
  assert.equal(app.state.report.cursorIndex, latest);
  // 按在花上（不是周的竖条）、或者按的是右键：不算拖
  L.pointerdown({ target: on(null), clientX: screenX(weeks[0]), button: 0 });
  move(screenX(weeks[0]));
  down(weeks[0], { button: 2 });
  move(screenX(weeks[0]));
  assert.equal(app.state.report.cursorIndex, latest);
  assert.equal(prevented, 0);

  // 按在倒数第二周上：游标马上过去
  const a = weeks.at(-2);
  down(a);
  assert.equal(prevented, 1, '按下时拦掉默认动作，拖的时候不会选中页面上的字');
  assert.equal(app.state.report.cursorIndex, a.i);
  assert.deepEqual(app.state.report.periods.map((p) => p.index), [latest, a.i]);
  // 往左拖：每到一周就换；拖到两周中间偏哪边就停哪边
  const b = weeks[1];
  const c = weeks[0];
  move(screenX(b) + 1);
  assert.equal(app.state.report.cursorIndex, b.i);
  move((screenX(b) + screenX(c)) / 2 - 0.5);
  assert.equal(app.state.report.cursorIndex, c.i);
  // 拖出画的左边：停在最早的那一周；拖出右边：回到现在
  move(-500);
  assert.equal(app.state.report.cursorIndex, c.i);
  move(99999);
  assert.equal(app.state.report.cursorIndex, latest);
  assert.equal(app.state.cursor, null);
  move(screenX(b));
  // 松手以后再挪，游标不动
  L.pointerup({});
  move(screenX(c));
  assert.equal(app.state.report.cursorIndex, b.i);
  // 在页面外面松了手：回来时没按着，也停
  down(a);
  move(screenX(c), 0);
  move(screenX(c));
  assert.equal(app.state.report.cursorIndex, a.i);
  // 触摸被系统打断
  down(b);
  L.pointercancel({});
  move(screenX(c));
  assert.equal(app.state.report.cursorIndex, b.i);
});
