// 长卷：画里的每样东西都按数据摆。这里只查几何和笔触清单，不开浏览器。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scrollModel, scrollSvg, warmth, leafTone, frame, SIZE, labelFlips } from '../src/ui/paint/scroll.js';
import { paintPlan, blankPlan, columns, flowerColor, GROUND, CRAG } from '../src/ui/paint/strokes.js';
import { paint, painter, stroke } from '../src/ui/paint/brush.js';
import { plainSvg, dotRadius } from '../src/ui/paint/plain.js';
import { CALLOUT_TEXT, calloutAnchors, BAND } from '../src/ui/paint/callouts.js';
import { rng } from '../src/ui/art/kit.js';
import { createApp } from '../src/ui/main.js';
import { render } from '../src/ui/view.js';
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
  assert.match(svg, /<g class="cursors"><path class="notch" d="M([\d.]+) 10l-4\.5 -7h9Z" fill="#2350ba"\/><line class="hair" x1="\1" x2="\1" y1="10" y2="472" stroke="#2350ba"\/><circle class="markdot hair"[^>]*\/><text class="marktext hair"[^>]*>现在 52\.0<\/text><\/g>/);
  // 画面和画框的尺寸是公开的：首页的空画布用的是同一个
  assert.deepEqual([SIZE.W, SIZE.H], [m.W, m.H]);
  assert.deepEqual(frame(), m.F);
  // 可以关掉的墨线都带着类名：山脊和林线、岸线、对读线、雾里的字；游标的竖线、点、读数带 hair
  for (const cls of ['<g class="guide">', '<g class="ridge front">', '<g class="ridge skyline">', '<polyline class="ridge bank"', '<text class="fogtext"']) assert.ok(svg.includes(cls), cls);
  const two = scrollSvg(m, [
    { x: 900, y: 60, color: '#2350ba', label: '现在 52.0' },
    { x: 300, y: 80, color: '#d23c1c', label: '2026-02-09 46.1' },
  ]);
  assert.equal(two.match(/<g class="cursors">.*?<\/g>/s)[0].match(/<line /g).length, 2);
  assert.match(two, /<line class="hair" x1="300" x2="300" y1="10" y2="472" stroke="#d23c1c"\/>/);
  assert.equal(two.match(/class="notch"/g).length, 2, '每根游标在画框上沿有一个小三角');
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
  // 页面上 VDOT 统一叫“VDOT 跑力”，画框左边那把尺的名字也是（左边只有 50 宽，分两行写）
  assert.match(svg, /<text class="unit"[^>]*>VDOT<\/text><text class="unit"[^>]*>跑力<\/text>/);
  assert.ok(!/跑力（VDOT）|VDOT（/.test(svg), '不再写成“跑力（VDOT）”');
  assert.match(svg, /<title>截至 [^<]*：VDOT 跑力 \d+\.\d。/, '每一周的提示里也是全称');
  assert.match(svg, /<text class="unit"[^>]*>配速<\/text>/);
  assert.match(svg, />30 km<\/text>/);
  assert.match(svg, />5:00<\/text>/);
  assert.match(svg, />3月<\/text>/);
  // 刻度的字互不重叠（同在左边一列，按 y 排）。中等宽度下这些字放大到 14，间隔也得够
  const ys = [...svg.matchAll(/<text x="42" y="([\d.]+)" text-anchor="end">/g)].map((x) => +x[1]).sort((a, b) => a - b);
  assert.ok(ys.length >= 6);
  for (let k = 1; k < ys.length; k++) assert.ok(ys[k] - ys[k - 1] >= 14, `刻度字间隔 ${ys[k] - ys[k - 1]}`);
  // 山顶上的读数平时写在点的右边，靠近画框右边写不下时翻到左边。带日期的读数长，要早一点翻：
  // 按放大以后的字（15）算，它有 124 宽，离右边不到 140 就得翻，不然伸到画框外面去
  const side = (x, label) => scrollSvg(m, [{ x, y: 80, color: '#d23c1c', label }]).match(new RegExp(`<text class="marktext hair" x="([\\d.]+)" y="72" text-anchor="(start|end)"[^>]*>${label}</text>`)).slice(1);
  assert.deepEqual(side(m.right - 97, '现在 52.0'), [String(m.right - 90), 'start'], '短的读数：离右边 96 以外写在右边');
  assert.deepEqual(side(m.right - 95, '现在 52.0'), [String(m.right - 102), 'end']);
  assert.deepEqual(side(m.right - 141, '2026-02-09 46.1'), [String(m.right - 134), 'start'], '带日期的读数：离右边 140 以外才写在右边');
  assert.deepEqual(side(m.right - 130, '2026-02-09 46.1'), [String(m.right - 137), 'end'], '再近就翻到左边，不伸出画框');
  assert.equal(labelFlips(m, m.right - 130, '2026-02-09 46.1'), true);
  assert.equal(labelFlips(m, 300, '2026-02-09 46.1'), false);
});

test('笔触清单：可复现，颜料落在该落的地方，山和河裁在准确的轮廓里', () => {
  const m = scrollModel(fakeRes());
  const a = paintPlan(m, 7);
  assert.deepEqual(a, paintPlan(m, 7));
  assert.notDeepEqual(a.layers[0].strokes[0], paintPlan(m, 8).layers[0].strokes[0]);
  assert.equal(a.ground, GROUND);
  const by = (name) => a.layers.filter((l) => l.name === name);
  assert.deepEqual(a.layers.map((l) => l.name), ['ground', 'sky', 'hill', 'hill', 'fog', 'field', 'river', 'bank', 'flowers']);
  const total = a.layers.reduce((s, l) => s + l.strokes.length, 0);
  assert.ok(total > 6000 && total < 20000, `${total} 笔`);
  for (const l of a.layers) for (const s of l.strokes) {
    assert.equal(s.length, 8);
    assert.ok(s.every(Number.isFinite));
    assert.ok(s[5] >= 0 && s[5] <= 255 && s[6] >= 0 && s[6] <= 255 && s[7] >= 0 && s[7] <= 255);
  }
  // 山：颜料裁在一条手画的轮廓里——围着数据那条线（山顶）上下错开，最多 CRAG 个单位；
  // 两头各接一截落到山脚的山肩（山肩上没有数据，也没有墨线）。数据那条线本身不动，墨线照它画
  const base = m.fieldTop + 16;
  const exact = JSON.stringify(m.skyline);
  assert.equal(CRAG, 7);
  /** 折线在 x 处的高度（线性插值）。 */
  const on = (line, x) => {
    for (let k = 0; k + 1 < line.length; k++) if (x >= line[k][0] && x <= line[k + 1][0]) return line[k][1] + ((line[k + 1][1] - line[k][1]) * (x - line[k][0])) / (line[k + 1][0] - line[k][0]);
    return NaN;
  };
  by('hill').forEach((l, i) => {
    const line = m.skyline[i];
    const a = l.clip[0];
    const d = l.clip[l.clip.length - 1];
    assert.ok(a[1] === base && d[1] === base, '山脚的两个点不动');
    assert.ok(line[0][0] - a[0] >= 14 && line[0][0] - a[0] <= 52 && d[0] - line[line.length - 1][0] >= 14 && d[0] - line[line.length - 1][0] <= 52, '山肩伸出去十几到五十个单位');
    for (let k = 1; k < l.clip.length; k++) assert.ok(l.clip[k][0] > l.clip[k - 1][0] && l.clip[k][0] - l.clip[k - 1][0] < 22, '从左到右，点排得密');
    // 有数据的那一段：每个点离数据那条线不超过 CRAG，但也不是照着描的
    const off = l.clip.filter(([x]) => x >= line[0][0] && x <= line[line.length - 1][0]).map(([x, y]) => y - on(line, x));
    assert.ok(off.length > line.length * 2.5, `${off.length} 个点`);
    for (const v of off) assert.ok(Math.abs(v) <= CRAG + 1e-9, `错开 ${v}`);
    const mean = off.reduce((s, v) => s + v, 0) / off.length;
    const spread = Math.sqrt(off.reduce((s, v) => s + (v - mean) ** 2, 0) / off.length);
    assert.ok(Math.max(...off) > 1.2 && Math.min(...off) < -1.2, '有的地方高出去，有的地方凹下来');
    assert.ok(spread > 0.8 && spread < 4, `起伏 ${spread.toFixed(2)}`);
    assert.ok(Math.abs(mean) < 2, `平均下来还是围着数据那条线 ${mean.toFixed(2)}`);
    // 山肩：一路往下落到山脚（错开以后也在数据线两头的下方）
    const leftSide = l.clip.filter(([x]) => x < line[0][0]);
    const rightSide = l.clip.filter(([x]) => x > line[line.length - 1][0]);
    assert.ok(leftSide.length >= 4 && rightSide.length >= 4);
    for (const [, y] of leftSide) assert.ok(y > line[0][1] - CRAG && y <= base);
    for (const [, y] of rightSide) assert.ok(y > line[line.length - 1][1] - CRAG && y <= base);
  });
  assert.equal(JSON.stringify(m.skyline), exact, '画的时候不改数据那条线');
  // 两座山的轮廓各有各的起伏（不是同一串数挪了个位置）
  const [h0, h1] = by('hill');
  assert.notDeepEqual(h0.clip.slice(3, 9).map((p, k) => (p[1] - on(m.skyline[0], p[0])).toFixed(2)), h1.clip.slice(3, 9).map((p) => (p[1] - on(m.skyline[1], p[0])).toFixed(2)));
  const sky = columns(m.skyline, m.left, m.right);
  const wood = columns(m.front, m.left, m.right);
  const green = (s) => s[6] - (s[5] + s[7]) / 2;
  const rock = [];
  const forest = [];
  by('hill').forEach((l, i) => {
    const line = m.skyline[i];
    for (const s of l.strokes) {
      if (s[0] < line[0][0] || s[0] > line[line.length - 1][0]) continue;
      // 高度按精确的插值比（按整数列查的话，数据段两头的那一列是空的）；颜料自己按整数列取轮廓，所以再让开半个单位
      assert.ok(s[1] >= on(line, s[0]) - CRAG - 2 - 0.5, `山的笔触不落到轮廓外面去：${s[0].toFixed(1)}, ${s[1].toFixed(1)}，线在 ${on(line, s[0]).toFixed(1)}`);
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

/** 记账的假画布：数调用，检查参数都是数，并把每一次 moveTo 的位置记下来（用来比较两次画的是不是同一幅）。 */
function fakeCtx() {
  const calls = {};
  const bad = [];
  const trail = [];
  const fn = (name) => (...args) => {
    calls[name] = (calls[name] || 0) + 1;
    if (args.some((a) => typeof a === 'number' && !Number.isFinite(a))) bad.push(name);
    if (name === 'moveTo') trail.push(args[0], args[1]);
  };
  const ctx = { calls, bad, trail };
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

test('分帧画：每次画几笔都是同一幅；空画布就是整幅画的第一层；一遍之内从左往右', () => {
  const m = scrollModel(fakeRes());
  const plan = paintPlan(m);
  const whole = fakeCtx();
  paint(whole, plan, 1);
  const parts = fakeCtx();
  const p = painter(parts, plan, 1);
  assert.equal(p.total, plan.layers.reduce((s, l) => s + l.strokes.length, 0));
  assert.equal(p.done, false);
  let steps = 1;
  while (!p.step(137)) steps++;
  assert.equal(steps, Math.ceil(p.total / 137));
  assert.ok(p.done && p.painted === p.total);
  assert.deepEqual(parts.calls, whole.calls);
  assert.deepEqual(parts.trail, whole.trail, '分 137 笔一次画，和一口气画完，落笔的位置一模一样');
  assert.equal(p.step(10), true, '画完以后再叫也没事');
  assert.deepEqual(parts.calls, whole.calls);
  // 空画布：只有底色那一层，和整幅画的第一层是同样的笔、同样的笔毛
  const blank = blankPlan(frame());
  assert.deepEqual(blank.frame, m.F);
  assert.deepEqual(blank.layers, [plan.layers[0]]);
  assert.equal(plan.layers[0].name, 'ground');
  assert.equal(blank.bristleSeed, plan.bristleSeed);
  const b = fakeCtx();
  paint(b, blank, 1);
  assert.ok(b.trail.length > 4000);
  assert.deepEqual(whole.trail.slice(0, b.trail.length), b.trail, '整幅画开头的那些笔，就是空画布上的那些笔');
  // 底色的笔够大够密：画框里每个 44×22 的格子里都落着一笔的中心附近
  for (const s of blank.layers[0].strokes) assert.ok(s[3] >= 70 && s[4] >= 26);
  assert.ok(blank.layers[0].strokes.length >= Math.floor(m.F.w / 44) * Math.floor(m.F.h / 22));
  // 天的第一遍（大笔）：按横向 52 个单位一段，从左到右
  const sky = plan.layers.find((l) => l.name === 'sky').strokes;
  const firstPass = sky.slice(0, sky.findIndex((s) => s[4] < 12)).map((s) => Math.floor(s[0] / 52));
  assert.ok(firstPass.length > 300);
  for (let k = 1; k < firstPass.length; k++) assert.ok(firstPass[k] >= firstPass[k - 1], '一遍之内不回头');
  assert.ok(firstPass.at(-1) - firstPass[0] >= 17, '从画框左边一直画到右边');
});

/**
 * 给假页面配上记账的 canvas。页面的 HTML 换过以后，查到的是一张新的空 canvas；
 * 被 replaceChild 留下的那张，下次查到的还是它。made 是先后造出来的全部 canvas。
 */
function canvasPage() {
  const page = fakePage();
  const made = [];
  let live = null;
  let liveHtml = null;
  page.root.querySelector = function (sel) {
    if (sel !== 'canvas.scroll-paint') return null;
    const k = this.innerHTML.match(/<canvas class="scroll-paint" data-key="(\w+)"/);
    if (!k) return (live = null);
    if (live && liveHtml === this.innerHTML) return live;
    const ctx = fakeCtx();
    const c = { dataset: { key: k[1] }, getContext: () => ctx, ctx, parentNode: { replaceChild: (keep) => (live = keep) } };
    made.push(c);
    live = c;
    liveHtml = this.innerHTML;
    return c;
  };
  return { page, made, live: () => live };
}
const exportZip = () => new File([makeZip(syntheticExport(9).map((f) => ({ name: `export/${f.name}`, data: Buffer.from(f.text) })))], 'x.zip');
const paintedOnes = (made, blank) => made.filter((c) => (c.dataset.key === 'blank') === blank && c.ctx.calls.stroke > 0);
/** 页面上从 open 开始、到 close 为止（含）的那一块。 */
const part = (html, open, close) => {
  const a = html.indexOf(open);
  if (a < 0) return '';
  const b = html.indexOf(close, a + open.length);
  return b < 0 ? html.slice(a) : html.slice(a, b + close.length);
};
/**
 * 画下面的图例：[{ term（加粗的名字）, cls（类名）}]。
 * 类名说的是它什么时候显示：always 一直显示；drop-sm / drop-lg 是小字、大字那一档的标注里摆不下它，那一档显示着的时候图例里要有；
 * 没有类名的，只在标注收起来（画很窄）时才显示。
 */
const legendOf = (html) => [...part(html, '<ul class="scroll-key">', '</ul>').matchAll(/<li(?: class="([^"]*)")?>(?:<svg.*?<\/svg>)?<span>(?:<b>([^<]+)<\/b>)?/g)].map((x) => ({ term: x[2] || '', cls: (x[1] || '').split(' ').filter(Boolean) }));
/** 画框外的标注（size 是字号的那一档，页面上两档各有一份）：[{ key, x, y, r }]，(x, y) 是引线指到的那个点。 */
const tipsOf = (html, size = 'sm') => [...part(html, `<svg class="scroll-tips ${size}"`, '</svg>').matchAll(/<g class="tip" data-key="(\w+)">.*?<circle class="ring" cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"\/>/g)].map((x) => ({ key: x[1], x: +x[2], y: +x[3], r: +x[4] }));
const SIZES = ['sm', 'lg'];

test('首页是一张只刷了底色的空画布，读取中还是那一张；读入后在原地画出长卷，之后不重画', async () => {
  const { page, made, live } = canvasPage();
  const app = createApp(page);
  // 首页：页眉下面就是那张图版，画在图版的左栏里
  let html = page.root.innerHTML;
  assert.match(html, /<header class="band"><h1>路跑能力分析<\/h1>.*?<\/header>\s*<main class="page landing enter">\s*<section class="plate">\s*<div class="plate-main">\s*<figure class="handscroll blank">/);
  assert.match(html, /<div class="scroll-stage" data-act="pick"><canvas class="scroll-paint" data-key="blank" width="1040" height="506">/);
  assert.match(html, /<div class="invite"><p class="ask">[^<]*拖到这里<\/p>/);
  assert.ok(!html.includes('vista') && !html.includes('frontis'), '首页不再放温室');
  assert.ok(!html.includes('scroll-tips') && !html.includes('scroll-key'), '空画布上没有标注和图例');
  assert.equal(made.length, 1);
  const blank = made[0];
  assert.ok(blank.width === 1040 && blank.height === 506);
  const ground = blankPlan(frame()).layers[0].strokes.length;
  assert.ok(blank.ctx.calls.stroke > ground * 5, '底色刷上了');
  const blankStrokes = blank.ctx.calls.stroke;

  await app.load([exportZip()]);
  assert.equal(app.state.phase, 'ready');
  // 读取中页面重画了很多次，空画布一直是最初那一张，没有重刷
  assert.ok(made.filter((c) => c.dataset.key === 'blank').length > 3, '读取中重画过好几次');
  assert.deepEqual(paintedOnes(made, true), [blank]);
  assert.equal(blank.ctx.calls.stroke, blankStrokes);
  // 报告：长卷在同一个位置（图版的左栏），画了一次
  html = page.root.innerHTML;
  assert.match(html, /<main class="page report">\s*<section class="plate" id="plate">\s*<div class="plate-main">\s*<figure class="handscroll">/);
  assert.match(html, /<svg class="scroll-ink"/);
  const done = paintedOnes(made, false);
  assert.equal(done.length, 1, '读入后画了一次');
  assert.equal(live(), done[0]);
  assert.ok(done[0].width === 1040 && done[0].height === 506);
  assert.deepEqual(done[0].ctx.trail.slice(0, blank.ctx.trail.length), blank.ctx.trail, '长卷是接着空画布的底色往上画的');
  assert.equal(app.painting(), false, '没有 requestAnimationFrame 的环境里一口气画完');

  // 读画的办法：画框外的标注各用一根线引到画里，指的就是数据在的地方；画下面还有一份同样内容的图例。
  // 标注有两档字号，各排各的，两份都在页面上（样式表按画的宽度挑一份显示）
  const m = app.state.scroll;
  assert.match(html, new RegExp(`<div class="tipwrap" style="--band:${((BAND / SIZE.W) * 100).toFixed(3)}%"><div class="scroll-stage"><canvas class="scroll-paint"[^>]*></canvas><svg class="scroll-ink"`));
  const box = `viewBox="0 ${-BAND} ${m.W} ${m.H + 2 * BAND}"`;
  assert.match(html, new RegExp(`</svg></div><svg class="scroll-tips sm" ${box}.*?</svg><svg class="scroll-tips lg" ${box}.*?</svg></div>\\s*<figcaption>`, 's'), '两份标注都比画高出上下各一条留白，叠在画的外面');
  assert.equal((html.match(/<svg class="scroll-tips /g) || []).length, 2);
  // 图例只讲这份数据里真有的东西（有地方可指的）；有的一条不少，次序和标注的一样
  const all = Object.keys(CALLOUT_TEXT.oil);
  const spots = calloutAnchors(m);
  const keys = all.filter((k) => spots[k].length);
  for (const k of ['hill', 'wood', 'sky', 'run', 'river']) assert.ok(keys.includes(k), `这份数据里有 ${k}`);
  const legend = legendOf(html);
  assert.deepEqual(legend.slice(0, keys.length).map((l) => l.term), keys.map((k) => CALLOUT_TEXT.oil[k][0]), '图例里有的一条不少，次序和标注的一样');
  assert.equal(legend.length, keys.length + 1, '除了这几条，只多一条游标');
  assert.match(part(html, '<ul class="scroll-key">', '</ul>'), /<b>山顶<\/b>[^<]*<\/span>/);
  assert.equal(legend.at(-1).term, '竖线', '最后一条讲游标');
  const on = (line, x) => {
    for (let k = 0; k + 1 < line.length; k++) if (x >= line[k][0] - 1e-6 && x <= line[k + 1][0] + 1e-6) return line[k][1] + ((line[k + 1][1] - line[k][1]) * (x - line[k][0])) / (line[k + 1][0] - line[k][0]);
    return NaN;
  };
  const tipsBy = {};
  for (const size of SIZES) {
    const tips = (tipsBy[size] = tipsOf(html, size));
    assert.ok(tips.length >= 4, `${size}：${tips.length} 条标注`);
    assert.equal(new Set(tips.map((t) => t.key)).size, tips.length, `${size}：一样东西只标一次`);
    const anchors = calloutAnchors(m, size);
    for (const t of tips) {
      assert.ok(keys.includes(t.key), t.key);
      assert.ok(anchors[t.key].some((a) => Math.abs(a.x - t.x) < 0.051 && Math.abs(a.y - t.y) < 0.051), `${size}：${t.key} 的引线指在数据挑出来的地方`);
      assert.ok(t.x >= m.left && t.x <= m.right && t.y >= m.top && t.y <= m.bottom, `${size}：${t.key} 指在画框里`);
    }
    const hill = tips.find((t) => t.key === 'hill');
    assert.ok(hill && m.skyline.some((run) => Math.abs(on(run, hill.x) - hill.y) < 0.06), `${size}：“山顶”指在山顶那条线上`);
    const run = tips.find((t) => t.key === 'run');
    assert.ok(run && m.flowers.some((f) => Math.abs(f.x - run.x) < 0.051 && Math.abs(f.y - run.y) < 0.051 && Math.abs(f.r + 3 - run.r) < 0.051), `${size}：“一朵花”圈着一朵真的花`);
    const river = tips.find((t) => t.key === 'river');
    assert.ok(river && Math.abs(on(m.bank, river.x) - river.y) < 0.06, `${size}：“河”指在河的远岸上`);
    // 这一档的标注里摆不下的那几条，这一档显示着的时候图例里要有；摆下了的不重复
    for (const k of keys) {
      const item = legend[keys.indexOf(k)];
      assert.ok(!item.cls.includes('always'), `${k}：标注开着的时候，图例里的显示跟着哪一档走，不是一直显示`);
      assert.equal(item.cls.includes(`drop-${size}`), !tips.some((t) => t.key === k), `${size}：${k} 标在画框外了就不在图例里重复，没标上就留在图例里`);
    }
  }
  const tips = tipsBy.sm;
  // 大字那一档字大、最多两行，摆得下的不会比小字那一档多；这份数据里它少摆了一条（进了图例）
  assert.ok(tipsBy.lg.length <= tips.length);
  assert.ok(legend.some((l) => l.cls.includes('drop-lg') && !l.cls.includes('drop-sm')), '有一条只在大字那一档摆不下');
  assert.deepEqual(legend.at(-1).cls, ['always'], '游标那一条从来不进画框外的标注，所以图例里一直显示着（不然画宽的时候竖线是什么，哪儿都没说）');

  app.draw();
  app.actions.toggle({ k: 'acts' });
  assert.equal(paintedOnes(made, false).length, 1, '数据没变：把画好的那张留下，不重画');
  assert.equal(live(), done[0]);
  app.actions.toggle({ k: 'acts' });

  // 墨线开关：关掉以后画上只剩画，不重画油画；再点一次开回来
  assert.match(html, /<label class="switch"[^>]*><input type="checkbox" data-act="ink" checked><i><\/i>墨线<\/label>/);
  assert.ok(html.includes('<div class="scroll-stage">'));
  page.click(/<input[^>]*data-act="ink"[^>]*>/);
  assert.equal(app.state.ink, false);
  html = page.root.innerHTML;
  assert.ok(html.includes('<div class="scroll-stage no-ink">'));
  assert.match(html, /<input type="checkbox" data-act="ink"><i>/);
  assert.equal(live(), done[0]);
  // 关了墨线，读画的办法不能跟着没了：两份标注都收起来，图例整份留在画下面（每一条都常显）
  assert.ok(!html.includes('scroll-tips'), '关掉墨线，标注也收起来');
  assert.ok(legendOf(html).slice(0, keys.length).every((l) => l.cls.length === 1 && l.cls[0] === 'always'), '关掉墨线以后还看得到图例');
  assert.equal(legendOf(html).length, legend.length);
  page.click(/<input[^>]*data-act="ink"[^>]*>/);
  assert.equal(app.state.ink, true);
  assert.ok(page.root.innerHTML.includes('<div class="scroll-stage">'));
  for (const size of SIZES) assert.deepEqual(tipsOf(page.root.innerHTML, size), tipsBy[size], `${size}：开回来，标注还在原来的地方`);
  assert.deepEqual(legendOf(page.root.innerHTML), legend);

  // 换数据：读取中又回到空画布（新刷一张）
  const loading = render({ ...app.state, phase: 'loading', progress: { done: 3, total: 27, name: 'a.tcx' } });
  assert.match(loading, /<main class="page landing">\s*<section class="plate">\s*<div class="plate-main">\s*<figure class="handscroll blank">\s*<div class="tipwrap"[^>]*><div class="scroll-stage"><canvas class="scroll-paint" data-key="blank"/);
  assert.match(part(loading, '<div class="invite">', '</div>'), /3 \/ 27/);
  assert.match(loading, /<div style="width:11%">/);
});

test('有 requestAnimationFrame 时长卷是一帧一帧画出来的；换了数据，上一幅就停下', async () => {
  const { page, made } = canvasPage();
  const queue = [];
  page.window.requestAnimationFrame = (fn) => queue.push(fn);
  const app = createApp(page);
  assert.equal(queue.length, 0, '首页的空画布是直接刷好的');
  await app.load([exportZip()]);
  const [c] = paintedOnes(made, false);
  const plan = paintPlan(app.state.scroll);
  const ground = fakeCtx();
  paint(ground, blankPlan(frame()), 1);
  // 刚读入：只有底色，和首页一样
  assert.deepEqual(c.ctx.trail, ground.trail);
  assert.equal(app.painting(), true);
  assert.equal(queue.length, 1);
  // 画上十帧：天开始出来了，还没画完；这期间重画页面，画的还是这一张
  for (let k = 0; k < 10; k++) queue.shift()();
  assert.ok(c.ctx.trail.length > ground.trail.length);
  app.draw();
  assert.equal(paintedOnes(made, false).length, 1);
  assert.equal(app.painting(), true);
  let frames = 10;
  while (queue.length) (queue.shift()(), frames++);
  assert.ok(frames >= 100 && frames <= 141, `${frames} 帧`);
  assert.equal(app.painting(), false);
  const whole = fakeCtx();
  paint(whole, plan, 1);
  assert.deepEqual(c.ctx.trail, whole.trail, '一帧一帧画完，和一口气画完是同一幅');
  assert.deepEqual(c.ctx.calls, whole.calls);

  // 重新计算：新的一幅开始画；把它停在半路再算一次，旧的那幅不再往下画
  app.state.settings.hrMax = '190';
  await app.actions.recompute();
  const second = paintedOnes(made, false).at(-1);
  assert.notEqual(second, c);
  for (let k = 0; k < 5; k++) queue.shift()();
  const sofar = second.ctx.calls.stroke;
  app.state.settings.hrMax = '195';
  await app.actions.recompute();
  const third = paintedOnes(made, false).at(-1);
  assert.notEqual(third, second);
  while (queue.length) queue.shift()();
  assert.equal(second.ctx.calls.stroke, sofar, '上一幅停下了');
  assert.equal(third.ctx.calls.save, third.ctx.calls.restore, '新的一幅画完了');
  assert.equal(app.painting(), false);

  // 用户要求减少动态效果：一口气画完
  const calm = canvasPage();
  const q2 = [];
  calm.page.window.requestAnimationFrame = (fn) => q2.push(fn);
  calm.page.window.matchMedia = (q) => ({ matches: q.includes('reduce') });
  const app2 = createApp(calm.page);
  await app2.load([exportZip()]);
  assert.equal(q2.length, 0);
  assert.equal(app2.painting(), false);
  const [c2] = paintedOnes(calm.made, false);
  assert.equal(c2.ctx.calls.save, c2.ctx.calls.restore);
});

test('传统图表：同一份坐标，画成线、点、面积；位置和油画模式的读数一模一样', () => {
  const m = scrollModel(fakeRes());
  const svg = plainSvg(m);
  assert.ok(!/NaN|undefined/.test(svg));
  assert.match(svg, /^<svg class="scroll-plain" viewBox="0 0 1040 506"/);
  const lines = (cls) => [...svg.match(new RegExp(`<g class="line ${cls}"[^>]*>(.*?)</g>`, 's'))[1].matchAll(/points="([^"]+)"/g)].map((x) => x[1].split(' ').map((q) => q.split(',').map(Number)));
  // 两条能力线就是模型里的山顶和林线；周跑量那条线就是河的远岸
  for (const [cls, src] of [['ability', m.skyline], ['aerobic', m.front]]) {
    const got = lines(cls);
    assert.equal(got.length, src.length);
    got.forEach((line, i) => line.forEach(([x, y], k) => (near(x, src[i][k][0], 0.051), near(y, src[i][k][1], 0.051))));
  }
  const km = svg.match(/<polyline class="line km" points="([^"]+)"/)[1].split(' ').map((q) => q.split(',').map(Number));
  km.forEach(([x, y], k) => (near(x, m.bank[k][0], 0.051), near(y, m.bank[k][1], 0.051)));
  // 线不过滤镜；垫在底下的淡彩才过，走的是同一组坐标
  const wash = svg.match(/<g class="wash" filter="url\(#pgplain\)">(.*?)<\/g>/s)[1];
  assert.ok(!/filter=/.test(svg.replace(/<g class="wash".*?<\/g>/s, '')));
  assert.equal((wash.match(/<polyline/g) || []).length, m.skyline.length + m.front.length + 1);
  assert.equal((wash.match(/<polygon/g) || []).length, m.skyline.length + 1, '两条线之间的色带各一块，周跑量的面积一块');
  // 每个给得出估计的周在能力线上有一个小点
  const wd = [...svg.match(/<g class="weekdots"[^>]*>(.*?)<\/g>/s)[1].matchAll(/cx="([\d.]+)" cy="([\d.]+)"/g)].map((x) => [+x[1], +x[2]]);
  assert.equal(wd.length, m.weeks.length);
  wd.forEach(([x, y], k) => (near(x, m.weeks[k].x, 0.051), near(y, m.weeks[k].y, 0.051)));
  // 每次路跑一个圆点：位置就是花的位置；面积跟着距离走；心率高的红、低的蓝
  const dots = [...svg.matchAll(/<circle class="run( slow)?" cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)" (?:fill|stroke)="(#[0-9a-f]{6})"/g)].map((x) => ({ slow: !!x[1], x: +x[2], y: +x[3], r: +x[4], c: x[5] }));
  assert.equal(dots.length, m.flowers.length);
  for (const f of m.flowers) {
    const d = dots.find((q) => Math.abs(q.x - f.x) < 0.051 && Math.abs(q.y - f.y) < 0.051);
    assert.ok(d, `找不到 ${f.id} 的圆点`);
    near(d.r, dotRadius(f.r), 0.051);
    assert.equal(d.slow, f.clipped);
  }
  near(dotRadius(2.6 + 1.9 * Math.sqrt(10)), 5.09, 0.01, '10 公里的点');
  near((dotRadius(2.6 + 1.9 * Math.sqrt(20)) - 1) ** 2 / (dotRadius(2.6 + 1.9 * Math.sqrt(5)) - 1) ** 2, 4, 1e-9, '距离 4 倍，面积 4 倍');
  const rgb = (h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
  const hot = rgb(dots.find((q) => Math.abs(q.x - m.flowers.find((f) => f.id === 'r15').x) < 0.051).c);
  const cool = rgb(dots.find((q) => Math.abs(q.x - m.flowers.find((f) => f.id === 'r20').x) < 0.051).c);
  assert.ok(hot[0] > cool[0] && hot[2] < cool[2], '心率高的偏红，低的偏蓝');
  // 数据不足的那几周：上面那条图里一块灰底，正好盖着起雾的区间
  const gaps = [...svg.matchAll(/<rect class="gap" x="([\d.]+)" y="10" width="([\d.]+)"/g)].map((x) => [+x[1], +x[1] + +x[2]]);
  assert.equal(gaps.length, m.fog.filter(([a, b]) => b - a > 6).length);
  const big = m.fog.find(([a]) => a > m.left + 50);
  assert.ok(gaps.some(([a, b]) => Math.abs(a - big[0]) < 0.11 && Math.abs(b - big[1]) < 0.11));
  // 网格对着左边的刻度；东西都裁在画框里；页面上 id 不撞
  for (const v of m.vdot.ticks) assert.ok(svg.includes(`y1="${Math.round(m.vdot.y(v) * 10) / 10}" y2="${Math.round(m.vdot.y(v) * 10) / 10}"`), `VDOT ${v} 的横线`);
  assert.match(svg, /<clipPath id="plainclip"><rect x="50" y="10" width="978" height="462"\/><\/clipPath>/);
  const ids = [...svg.matchAll(/ id="([^"]+)"/g)].map((x) => x[1]);
  assert.deepEqual(ids.sort(), ['pgplain', 'plainclip']);
});

test('“传统图表”开关：换成图表，油画留在原地不重画；游标、点选照旧；再点一次回到油画', async () => {
  const { page, made, live } = canvasPage();
  const app = createApp(page);
  await app.load([exportZip()]);
  let html = page.root.innerHTML;
  assert.match(html, /<label class="switch"[^>]*><input type="checkbox" data-act="plain"><i><\/i>传统图表<\/label><label class="switch"[^>]*><input type="checkbox" data-act="ink" checked>/);
  assert.ok(!html.includes('scroll-plain'));
  const canvas = live();
  const strokes = canvas.ctx.calls.stroke;

  page.click(/<input[^>]*data-act="plain"[^>]*>/);
  assert.equal(app.state.plain, true);
  html = page.root.innerHTML;
  assert.match(html, /<div class="scroll-stage plain"><canvas class="scroll-paint"[^>]*><\/canvas><svg class="scroll-plain"/);
  assert.match(html, /<\/svg><svg class="scroll-ink"/, '读数层叠在图表上面');
  assert.match(html, /<input type="checkbox" data-act="plain" checked><i>/);
  assert.ok(!html.includes('data-act="ink"'), '图表模式下没有墨线可关');
  // 读法换成图表的：图例和画框外的标注说的是线、点、面积，没有山、林子、天色
  const spots = calloutAnchors(app.state.scroll);
  const plainKeys = Object.keys(CALLOUT_TEXT.plain).filter((k) => spots[k].length);
  assert.ok(plainKeys.length >= 4);
  assert.deepEqual(legendOf(html).slice(0, plainKeys.length).map((l) => l.term), plainKeys.map((k) => CALLOUT_TEXT.plain[k][0]));
  assert.match(part(html, '<ul class="scroll-key">', '</ul>'), /<b>粗线<\/b>[^<]*<\/span>/);
  for (const term of ['山顶', '林子', '天色', '一朵花']) assert.ok(!html.includes(`<b>${term}</b>`) && !html.includes(`<tspan class="term">${term}</tspan>`), `图表模式里不该再讲“${term}”`);
  for (const size of SIZES) {
    const plainTips = tipsOf(html, size);
    assert.ok(plainTips.length >= 3 && plainTips.every((t) => plainKeys.includes(t.key)), `${size}：标注换成图表的那几条`);
    const at = calloutAnchors(app.state.scroll, size);
    for (const t of plainTips) assert.ok(at[t.key].some((a) => Math.abs(a.x - t.x) < 0.051 && Math.abs(a.y - t.y) < 0.051), `${size}：${t.key} 的引线还是指在数据上`);
  }
  assert.equal(live(), canvas, '还是那张画好的 canvas');
  assert.equal(canvas.ctx.calls.stroke, strokes, '没有重画');
  assert.equal(paintedOnes(made, false).length, 1);
  // 图表模式下点一周、点一次跑步，和油画模式一样
  const weeks = [...html.matchAll(/<rect[^>]*data-act="cursor" data-i="(\d+)"/g)].map((x) => Number(x[1]));
  page.click(new RegExp(`<rect[^>]*data-act="cursor" data-i="${weeks[0]}"[^>]*>`));
  assert.equal(app.state.report.cursorIndex, weeks[0]);
  assert.equal(page.root.innerHTML.match(/<g class="cursors">.*?<\/g>/s)[0].match(/<line /g).length, 2);
  page.click(/<circle[^>]*data-act="detail" data-id="[^"]+"[^>]*>/);
  assert.match(page.root.innerHTML, /<div class="detail">/);
  // 关了墨线再进图表模式：图表不受墨线开关影响；回到油画，墨线还是关着的
  page.click(/<input[^>]*data-act="plain"[^>]*>/);
  assert.equal(app.state.plain, false);
  page.click(/<input[^>]*data-act="ink"[^>]*>/);
  page.click(/<input[^>]*data-act="plain"[^>]*>/);
  assert.ok(page.root.innerHTML.includes('<div class="scroll-stage plain">'));
  page.click(/<input[^>]*data-act="plain"[^>]*>/);
  html = page.root.innerHTML;
  assert.ok(html.includes('<div class="scroll-stage no-ink">') && !html.includes('scroll-plain'));
  assert.equal(live(), canvas);
  assert.equal(canvas.ctx.calls.stroke, strokes, '来回切了几次，油画一笔没重画');
});
