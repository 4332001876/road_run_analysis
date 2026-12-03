// 长卷：画里的每样东西都按数据摆。这里只查几何和笔触清单，不开浏览器。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scrollModel, scrollSvg, warmth, leafTone } from '../src/ui/paint/scroll.js';
import { paintPlan, columns, flowerColor, GROUND } from '../src/ui/paint/strokes.js';
import { paint, stroke } from '../src/ui/paint/brush.js';
import { rng } from '../src/ui/art/kit.js';
import { createApp } from '../src/ui/main.js';
import { fakePage } from './helpers/page.js';
import { makeZip } from './helpers/zip.js';
import { syntheticExport } from './helpers/synth.js';

const DAY = 86400e3;
const T0 = Date.UTC(2026, 0, 5);
const near = (x, want, tol, msg) => assert.ok(Math.abs(x - want) <= tol, `${msg || ''} ${x} vs ${want}`);

/** 一份手写的分析结果：20 周，第 8–11 周数据不足。 */
function fakeRes() {
  const timeline = [];
  for (let w = 1; w <= 20; w++) {
    const ok = w < 8 || w > 11;
    const aerobic = 44 + w * 0.3;
    timeline.push({ endMs: T0 + w * 7 * DAY, ok, vdot: ok ? aerobic + (w % 4 === 0 ? 2 : 0) : NaN, vdotAerobic: ok ? aerobic : NaN, volume: { weeklyKm: 10 + w } });
  }
  const roads = [];
  for (let d = 0; d < 140; d += 5) {
    const fast = d % 15 === 0;
    roads.push({ id: `r${d}`, startMs: T0 + d * DAY, summary: { distance: fast ? 5000 : 12000, vRun: fast ? 4 : 3, hrRun: fast ? 172 : 140, recS: 1800 } });
  }
  return { opts: { tzOffsetMin: 480, stepDays: 7 }, hrMax: 185, hrRest: 55, timeline, roads };
}

test('长卷的几何：时间、能力、配速、跑量各有一把线性的尺', () => {
  const res = fakeRes();
  const m = scrollModel(res);
  // 时间：线性
  near(m.X(T0 + 70 * DAY) - m.X(T0), (m.X(T0 + 140 * DAY) - m.X(T0)) / 2, 1e-9);
  assert.ok(m.X(m.t0) === m.left && Math.abs(m.X(m.t1) - m.right) < 1e-9);
  // 当前能力的连线：两段（中间四周是雾），纵向和 VDOT 成正比，高的在上
  assert.equal(m.skyline.length, 2);
  assert.equal(m.skyline[0].length, 7);
  assert.equal(m.skyline[1].length, 9);
  const p = res.timeline[3]; // 第 4 周：实测比有氧估计高 2
  const [sx, sy] = m.skyline[0][3];
  near(sx, m.X(p.endMs), 1e-9);
  near(sy, m.vdot.y(p.vdot), 1e-9);
  near(m.vdot.y(50) - m.vdot.y(48), 2 * (m.vdot.y(49) - m.vdot.y(48)), 1e-9);
  assert.ok(m.vdot.y(50) < m.vdot.y(45));
  // 林线（有氧估计）总在山顶之下（或重合）：当前能力取的是两者里高的那个
  m.front.forEach((run, i) => run.forEach(([x, y], k) => assert.ok(y >= m.skyline[i][k][1] - 1e-9 && x === m.skyline[i][k][0])));
  near(m.front[0][3][1] - m.skyline[0][3][1], m.vdot.y(p.vdotAerobic) - m.vdot.y(p.vdot), 1e-9, '林线比山顶低 2 个 VDOT');
  assert.equal(m.trees, undefined, '不再有白杨');
  // 山都在上半幅，花在田里，河在最下面，互不侵占
  for (const run of m.skyline) for (const [, y] of run) assert.ok(y > m.top + 20 && y < m.fieldTop);
  for (const f of m.flowers) assert.ok(f.y > m.fieldTop && f.y < m.bottom - m.riverH - 2, `花 ${f.y}`);
  for (const [, y] of m.bank) assert.ok(y >= m.bottom - m.riverH - 1e-9 && y <= m.bottom);
  // 雾：正好是天际线断开的那一段，外加开头（第一周之前没有估计）
  const gap = m.fog.find(([a]) => a > m.left + 50);
  near(gap[0], m.X(res.timeline[6].endMs), 1e-9);
  near(gap[1], m.X(res.timeline[11].endMs), 1e-9);
  // 河：远岸的高度和周跑量成正比，近岸是画框底边
  assert.equal(m.km.max, 30);
  near(m.bottom - m.km.y(15), (m.bottom - m.km.y(30)) / 2, 1e-9);
  near(m.bank[5][1], m.km.y(res.timeline[4].volume.weeklyKm), 1e-9);
  // 花：快的在上，远的大，心率高的偏红
  const fast = m.flowers.find((f) => f.id === 'r15');
  const slow = m.flowers.find((f) => f.id === 'r20');
  assert.ok(fast.y < slow.y);
  assert.ok(slow.r > fast.r);
  assert.ok(fast.heat > slow.heat);
  near(fast.x, m.X(T0 + 15 * DAY), 1e-9);
  near(slow.y, m.pace.y(1000 / 3), 1e-9);
  near(slow.r, 2.6 + 1.9 * Math.sqrt(12), 1e-9);
  assert.match(slow.title, /12\.0 km.*配速 5:33\/km.*平均心率 140/);
  const hot = flowerColor(1);
  const cool = flowerColor(0);
  assert.ok(hot[0] > 200 && hot[2] < 80 && cool[2] > 180 && cool[0] < 90);
  // 读数：这份数据里最后一周就是最高，所以只有“现在”，没有另外的“最高”
  assert.equal(m.best, null);
  assert.equal(m.last.v, 52);
  near(m.last.y, m.vdot.y(52), 1e-9);
  // 游标能停的周：16 个给得出估计的周，带着时间线上的下标和日期
  assert.equal(m.weeks.length, 16);
  assert.deepEqual([m.weeks[0].i, m.weeks[6].i, m.weeks[7].i, m.weeks.at(-1).i], [0, 6, 11, 19]);
  assert.equal(m.weeks[0].day, '2026-01-12');
  near(m.weeks[3].x, m.X(p.endMs), 1e-9);
  near(m.weeks[3].y, m.vdot.y(p.vdot), 1e-9);
  assert.equal(scrollModel({ roads: [], timeline: [] }), null);
});

test('林子的颜色跟着日期走：十一月初最黄，一月最秃，夏天是绿的', () => {
  assert.ok(leafTone(Date.UTC(2026, 10, 4), 0).gold > 0.95);
  assert.equal(leafTone(Date.UTC(2026, 6, 4), 0).gold, 0);
  assert.equal(leafTone(Date.UTC(2026, 6, 4), 0).bare, 0);
  assert.ok(leafTone(Date.UTC(2026, 0, 15), 0).bare > 0.95);
  assert.ok(leafTone(Date.UTC(2026, 11, 28), 0).bare > 0.6);
});

test('天色跟着日期走：七月最暖，一月最冷', () => {
  assert.ok(warmth(Date.UTC(2026, 6, 20), 0) > 0.99);
  assert.ok(warmth(Date.UTC(2026, 0, 18), 0) < 0.01);
  near(warmth(Date.UTC(2026, 3, 20), 0), 0.5, 0.03);
});

test('读数层：墨线就是模型里的那几条线，刻度、月份、可点的花都在', () => {
  const m = scrollModel(fakeRes());
  const svg = scrollSvg(m);
  assert.ok(!/filter=/.test(svg) && !/NaN/.test(svg));
  // 两条墨线：山顶的轮廓（当前能力）和林线（有氧估计），坐标就是模型里的
  for (const [cls, src] of [['skyline', m.skyline], ['front', m.front]]) {
    const g = svg.match(new RegExp(`<g class="ridge ${cls}">(.*?)</g>`, 's'))[1];
    const lines = [...g.matchAll(/points="([^"]+)"/g)].map((x) => x[1].split(' ').map((q) => q.split(',').map(Number)));
    assert.equal(lines.length, 2);
    lines.forEach((line, i) => line.forEach(([x, y], k) => (near(x, src[i][k][0], 0.051), near(y, src[i][k][1], 0.051))));
  }
  assert.ok(!svg.includes('trunks'));
  // 游标：不传就只标“现在”——一根群青的竖线，从画框顶到底，山顶上一个点和读数
  assert.match(svg, /<g class="cursors"><line x1="([\d.]+)" x2="\1" y1="10" y2="472" stroke="#2350ba"\/><circle class="markdot"[^>]*\/><text class="marktext"[^>]*>现在 52\.0<\/text><\/g>/);
  const two = scrollSvg(m, [
    { x: 900, y: 60, color: '#2350ba', label: '现在 52.0' },
    { x: 300, y: 80, color: '#d23c1c', label: '2026-02-09 46.1' },
  ]);
  assert.equal(two.match(/<g class="cursors">.*?<\/g>/s)[0].match(/<line /g).length, 2);
  assert.match(two, /<line x1="300" x2="300" y1="10" y2="472" stroke="#d23c1c"\/>/);
  assert.match(two, />2026-02-09 46\.1<\/text>/);
  // 每一周一条可点的竖条：盖着自己那一周，互不重叠，带着时间线上的下标
  const cols = [...svg.matchAll(/<rect x="([\d.]+)" y="10" width="([\d.]+)" height="462" data-act="cursor" data-i="(\d+)"><title>截至 (\d{4}-\d\d-\d\d) 的这一周/g)].map((x) => [+x[1], +x[2], +x[3], x[4]]);
  assert.equal(cols.length, m.weeks.length);
  cols.forEach(([x, w, i, day], k) => {
    assert.equal(i, m.weeks[k].i);
    assert.equal(day, m.weeks[k].day);
    assert.ok(x <= m.weeks[k].x && x + w >= m.weeks[k].x && w <= 14.01);
    if (k) assert.ok(x >= cols[k - 1][0] + cols[k - 1][1] - 0.11, '相邻两周的竖条不重叠');
  });
  // 竖条在花的下面：花仍然点得到
  assert.ok(svg.indexOf('<g class="weeks">') < svg.indexOf('<g class="hits">'));
  assert.equal((svg.match(/data-act="detail"/g) || []).length, m.flowers.length);
  assert.match(svg, /<text class="fogtext"[^>]*>数据不足<\/text>/);
  assert.match(svg, />VDOT<\/text>/);
  assert.match(svg, />30 km<\/text>/);
  assert.match(svg, />5:00<\/text>/);
  assert.match(svg, />3月<\/text>/);
  // 刻度的字互不重叠（同在左边一列，按 y 排）
  const ys = [...svg.matchAll(/<text x="42" y="([\d.]+)" text-anchor="end">/g)].map((x) => +x[1]).sort((a, b) => a - b);
  assert.ok(ys.length >= 6);
  for (let k = 1; k < ys.length; k++) assert.ok(ys[k] - ys[k - 1] >= 12, `刻度字间隔 ${ys[k] - ys[k - 1]}`);
});

test('笔触清单：可复现，颜料落在该落的地方，山和河裁在准确的轮廓里', () => {
  const m = scrollModel(fakeRes());
  const a = paintPlan(m, 7);
  assert.deepEqual(a, paintPlan(m, 7));
  assert.notDeepEqual(a.layers[0].strokes[0], paintPlan(m, 8).layers[0].strokes[0]);
  assert.equal(a.ground, GROUND);
  const by = (name) => a.layers.filter((l) => l.name === name);
  assert.deepEqual(a.layers.map((l) => l.name), ['sky', 'hill', 'hill', 'fog', 'field', 'river', 'bank', 'flowers']);
  const total = a.layers.reduce((s, l) => s + l.strokes.length, 0);
  assert.ok(total > 6000 && total < 20000, `${total} 笔`);
  for (const l of a.layers) for (const s of l.strokes) {
    assert.equal(s.length, 8);
    assert.ok(s.every(Number.isFinite));
    assert.ok(s[5] >= 0 && s[5] <= 255 && s[6] >= 0 && s[6] <= 255 && s[7] >= 0 && s[7] <= 255);
  }
  // 山：裁切的多边形 = 山顶的轮廓，两头各接一截落到山脚的山肩（山肩上没有数据，也没有墨线）
  const base = m.fieldTop + 16;
  by('hill').forEach((l, i) => {
    const line = m.skyline[i];
    assert.deepEqual(l.clip.slice(2, 2 + line.length), line);
    assert.equal(l.clip.length, line.length + 4);
    const [a, b] = [l.clip[0], l.clip[1]];
    const [c, d] = [l.clip[l.clip.length - 2], l.clip[l.clip.length - 1]];
    assert.ok(a[0] < b[0] && b[0] < line[0][0] && a[1] === base && b[1] > line[0][1] && b[1] < base, '左山肩一路往下');
    assert.ok(d[0] > c[0] && c[0] > line[line.length - 1][0] && d[1] === base && c[1] > line[line.length - 1][1] && c[1] < base, '右山肩一路往下');
    assert.ok(line[0][0] - a[0] >= 14 && line[0][0] - a[0] <= 52);
  });
  const sky = columns(m.skyline, m.left, m.right);
  const wood = columns(m.front, m.left, m.right);
  const green = (s) => s[6] - (s[5] + s[7]) / 2;
  const rock = [];
  const forest = [];
  by('hill').forEach((l, i) => {
    const line = m.skyline[i];
    for (const s of l.strokes) {
      if (s[0] < line[0][0] || s[0] > line[line.length - 1][0]) continue;
      assert.ok(s[1] >= sky.y(s[0]) - 2.01, '山的笔触不落在山顶的轮廓以上');
      // 林线上下各让开几个像素（林子的上沿是毛的），只看靠上的那一截（山脚化进雾里，颜色发白）
      if (s[1] < wood.y(s[0]) - 4) rock.push(green(s));
      else if (i === 1 && s[1] > wood.y(s[0]) + 4 && s[1] < wood.y(s[0]) + 50) forest.push(green(s));
    }
  });
  const meanOf = (v) => v.reduce((x, y) => x + y, 0) / v.length;
  assert.ok(rock.length > 8 && forest.length > 100, `山岩 ${rock.length} 笔，林子 ${forest.length} 笔`);
  assert.ok(meanOf(rock) < 0, '林线以上是山岩（偏粉紫，不绿）');
  assert.ok(meanOf(forest) > 20, '林线以下是林子（绿）');
  // 河：裁在远岸以下；田野的笔触不落进河里
  const river = by('river')[0];
  assert.deepEqual(river.clip.slice(0, m.bank.length), m.bank);
  const bank = columns([m.bank], m.left, m.right);
  for (const s of by('field')[0].strokes) assert.ok(s[1] <= bank.y(Math.min(m.right, Math.max(m.left, s[0]))) + 4.01);
  for (const s of river.strokes) assert.ok(s[1] >= bank.y(Math.min(m.right, Math.max(m.left, s[0]))) - 2.01);
  // 雾只落在起雾的区间里，和每座山两头三十个像素以内（几缕雾伸进山里）
  const ends = m.skyline.flatMap((line) => [line[0][0], line[line.length - 1][0]]);
  const fogS = by('fog')[0].strokes;
  assert.ok(fogS.length > 100);
  for (const s of fogS) assert.ok(m.fog.some(([x0, x1]) => s[0] >= x0 - 0.01 && s[0] <= x1 + 0.01) || ends.some((e) => Math.abs(s[0] - e) <= 30.01));
  // 花：每次路跑一朵——一根细茎加三瓣（左、右、前），三瓣围着花心，整朵宽约 2r，不是一个圆球
  const fl = by('flowers')[0].strokes;
  assert.equal(fl.length, m.flowers.length * 4);
  const petals = fl.filter((s) => s[4] > 2);
  assert.equal(petals.length, m.flowers.length * 3);
  for (const s of petals) assert.ok(m.flowers.some((f) => Math.hypot(s[0] - f.x, s[1] - f.y) <= f.r * 0.5 + 1e-6 && s[3] <= f.r * 1.5 + 1e-6 && s[4] <= f.r * 0.86 + 1e-6));
  const one = m.flowers[0];
  const mine = petals.filter((s) => Math.hypot(s[0] - one.x, s[1] - one.y) <= one.r * 0.5 + 1e-6 && Math.abs(s[3] / one.r - 1.25) < 1e-6);
  assert.ok(mine.length >= 2 && Math.abs(mine[0][2] - mine[1][2]) > 0.5, '左右两瓣朝两边张开');
  // 河岸的笔都在岸边：要么贴着岸线（垂到水面的草边、泥沙、暗影），要么在某一丛草的范围里
  const bankL = by('bank')[0].strokes;
  const cl = a.clumps;
  const inside = (x) => Math.min(m.right, Math.max(m.left, x));
  const inClump = (r) => cl.some((c) => Math.abs(r[0] - c.x) <= c.size * 0.75 + 8 && r[1] <= bank.y(inside(c.x)) + 14 && r[1] >= bank.y(inside(c.x)) - c.size * 1.6 - 12);
  assert.ok(bankL.length > 150, `${bankL.length} 笔`);
  for (const r of bankL) assert.ok(Math.abs(r[1] - bank.y(inside(r[0]))) <= 12 || inClump(r), '河岸的笔 ' + r[0].toFixed(0) + ',' + r[1].toFixed(0));
  // 草的边是成段的：有的地方密，有的地方一根没有
  const edge = bankL.filter((r) => !inClump(r) && Math.abs(Math.sin(r[2])) > 0.6).map((r) => r[0]).sort((p, q) => p - q);
  assert.ok(edge.length > 40);
  assert.ok(Math.max(...edge.slice(1).map((x, k) => x - edge[k])) > 25, '有成段的空岸');
  // 草丛是挑着长的：三两成群，群与群之间是长长的空岸；高矮差得多
  assert.ok(cl.length >= 5 && cl.length <= 40, cl.length + ' 丛');
  const gaps = cl.slice(1).map((c, k) => c.x - cl[k].x);
  assert.ok(Math.min(...gaps) > 0, '按位置排好了');
  assert.ok(Math.max(...gaps) > 4 * Math.min(...gaps), '间隔 ' + Math.min(...gaps).toFixed(0) + '…' + Math.max(...gaps).toFixed(0));
  assert.ok(Math.max(...gaps) > 70, '有长长的空岸');
  const sizes = cl.map((c) => c.size);
  assert.ok(Math.max(...sizes) > 2.5 * Math.min(...sizes), '高矮差得多');
  assert.ok(sizes.filter((z) => z >= 20).length >= 2 && sizes.filter((z) => z < 14).length >= 2, '有高的苇丛，也有矮的');
  // 光从左上来：往左倒的宽叶（丛的朝光一侧）比往右倒的亮
  const meanLum = (v) => v.reduce((x, y) => x + y, 0) / v.length;
  const lum = (r) => (r[5] + r[6] + r[7]) / 3;
  const blades = bankL.filter((r) => inClump(r) && Math.abs(Math.sin(r[2])) > 0.6 && r[3] > 8 && r[4] >= 2.3);
  const leftLean = blades.filter((r) => r[2] < -Math.PI / 2 - 0.25).map(lum);
  const rightLean = blades.filter((r) => r[2] > -Math.PI / 2 + 0.25).map(lum);
  assert.ok(leftLean.length > 8 && rightLean.length > 8);
  assert.ok(meanLum(leftLean) > meanLum(rightLean) + 8, '朝光的一侧亮');
  // 每一丛在水里有倒影：岸线以下有几笔竖着的暗色
  const refl = river.strokes.filter((r) => Math.abs(Math.sin(r[2])) > 0.9);
  assert.ok(refl.length >= cl.length * 2);
  // 三遍：大笔铺底在先，小笔提亮在后
  const skyW = by('sky')[0].strokes.map((s) => s[4]);
  const third = Math.floor(skyW.length / 3);
  const avg = (v) => v.reduce((x, y) => x + y, 0) / v.length;
  assert.ok(avg(skyW.slice(0, 40)) > 12 && avg(skyW.slice(-40)) < 5, '天：先大笔后小笔');
  assert.ok(third > 100);
  // 朝阳的坡（往右升）比背阴的坡亮
  const lit = [];
  const dark = [];
  by('hill').forEach((l, i) => {
    const line = m.skyline[i];
    for (const s of l.strokes) if (s[0] > line[0][0] && s[0] < line[line.length - 1][0] && s[1] < sky.y(s[0]) + 60) (sky.slope(s[0]) < -0.05 ? lit : dark).push((s[5] + s[6] + s[7]) / 3);
  });
  const mean = (v) => v.reduce((x, y) => x + y, 0) / v.length;
  assert.ok(lit.length > 50);
  if (dark.length > 50) assert.ok(mean(lit) > mean(dark));
});

/** 记账的假画布：只数调用，检查参数都是数。 */
function fakeCtx() {
  const calls = {};
  const bad = [];
  const fn = (name) => (...args) => {
    calls[name] = (calls[name] || 0) + 1;
    if (args.some((a) => typeof a === 'number' && !Number.isFinite(a))) bad.push(name);
  };
  const ctx = { calls, bad };
  for (const k of ['save', 'restore', 'scale', 'beginPath', 'closePath', 'moveTo', 'lineTo', 'quadraticCurveTo', 'stroke', 'fill', 'arc', 'clip', 'fillRect']) ctx[k] = fn(k);
  return ctx;
}

test('落笔：一笔是一把笔毛；整幅画只用基本的绘图调用，裁切和恢复成对', () => {
  const one = fakeCtx();
  stroke(one, [100, 100, 0.3, 20, 8, 120, 160, 90], rng(3));
  assert.ok(one.calls.stroke >= 5, `${one.calls.stroke} 根笔毛`);
  assert.match(one.strokeStyle, /^rgb\(\d+,\d+,\d+\)$/);
  const m = scrollModel(fakeRes());
  const plan = paintPlan(m);
  const ctx = fakeCtx();
  paint(ctx, plan, 2);
  assert.deepEqual(ctx.bad, []);
  assert.equal(ctx.calls.save, ctx.calls.restore);
  assert.equal(ctx.calls.scale, 1);
  // 画框一次，两座山、河各一次
  assert.equal(ctx.calls.clip, 1 + 2 + 1);
  assert.ok(ctx.calls.stroke > 15000);
  assert.equal(ctx.globalAlpha, 1);
});

test('报告页最上面是长卷；数据没变时重画页面不重画油画', async () => {
  const files = syntheticExport(9);
  const zip = new File([makeZip(files.map((f) => ({ name: `export/${f.name}`, data: Buffer.from(f.text) })))], 'x.zip');
  const page = fakePage();
  // 给假页面配一张记账的 canvas：能认出“换回旧的”还是“画新的”
  const made = [];
  page.root.querySelector = function (sel) {
    if (sel !== 'canvas.scroll-paint') return null;
    const k = this.innerHTML.match(/<canvas class="scroll-paint" data-key="(\d+)"/);
    if (!k) return null;
    if (this.kept && this.kept.dataset.key === k[1] && this.swapped) return this.kept;
    const ctx = fakeCtx();
    const c = { dataset: { key: k[1] }, getContext: () => ctx, ctx, parentNode: { replaceChild: (old) => ((this.kept = old), (this.swapped = true)) } };
    made.push(c);
    return c;
  };
  const app = createApp(page);
  await app.load([zip]);
  assert.equal(app.state.phase, 'ready');
  const html = page.root.innerHTML;
  assert.match(html, /<main class="report">\s*<figure class="handscroll">/);
  assert.match(html, /<svg class="scroll-ink"/);
  assert.match(html, /山顶的轮廓<\/b>是当前能力/);
  assert.ok(!html.includes('<svg class="vista"'), '报告页不再放温室的卷首图');
  const first = made.filter((c) => c.ctx.calls.stroke > 0);
  assert.equal(first.length, 1, '读入后画了一次');
  assert.ok(first[0].width === 1040 && first[0].height === 506);
  app.draw();
  assert.equal(made.filter((c) => c.ctx.calls.stroke > 0).length, 1, '数据没变：把画好的那张换回去，不重画');
  assert.ok(page.root.swapped);
  // 首页还留着温室
  const landing = fakePage();
  createApp(landing);
  assert.match(landing.root.innerHTML, /<svg class="vista"/);
});
