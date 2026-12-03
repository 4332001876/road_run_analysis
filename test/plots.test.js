// 图表的可读性和准确性：标注不叠、线的位置不被“颜料质感”挪动、新加的两张图按数据画。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lineChart, spread, textW, shade, contrast, lineOf, inkOf, COLORS, INK } from '../src/ui/charts.js';
import { abilityChart, strideStrip } from '../src/ui/plots.js';
import { abilityCurve } from '../src/core/report.js';
import { stridePlan } from '../src/core/form.js';

const DAY = 86400e3;
const near = (x, want, tol, msg) => assert.ok(Math.abs(x - want) <= tol, `${msg || ''} ${x} vs ${want}`);

test('数据的颜色：线在纸上对比度至少 3，字至少 4.5，七种颜料两两分得开', () => {
  for (const c of COLORS) {
    assert.ok(contrast(lineOf(c)) >= 3, `${c} 当线 ${contrast(lineOf(c)).toFixed(2)}`);
    assert.ok(contrast(inkOf(c)) >= 4.5, `${c} 当字 ${contrast(inkOf(c)).toFixed(2)}`);
  }
  // 本来就够深的颜料不动，只有浅的（藤黄）被调深
  assert.equal(lineOf('#2350ba'), '#2350ba');
  assert.notEqual(lineOf('#dc9800'), '#dc9800');
  assert.equal(shade('#ffffff', 1), INK);
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  for (let i = 0; i < COLORS.length; i++)
    for (let j = i + 1; j < COLORS.length; j++) {
      const a = rgb(COLORS[i]);
      const b = rgb(COLORS[j]);
      assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 90, `${COLORS[i]} 和 ${COLORS[j]} 太像`);
    }
});

test('标注错开：相邻至少隔 gap，不出边界，上下次序不变，本来不挤的不动', () => {
  assert.deepEqual(spread([10, 50, 90], 14), [10, 50, 90]);
  const want = [100, 101, 103, 40, 99];
  const got = spread(want, 14, 0, 200);
  const order = want.map((_, i) => i).sort((a, b) => want[a] - want[b]);
  for (let k = 1; k < order.length; k++) assert.ok(got[order[k]] - got[order[k - 1]] >= 14 - 1e-9);
  assert.equal(got[3], 40, '离得远的不动');
  // 挤在一起的四个围着它们原来的平均位置排开，而不是一股脑往下推
  near((got[0] + got[1] + got[2] + got[4]) / 4, (100 + 101 + 103 + 99) / 4, 1e-9);
  const low = spread([195, 196, 197], 14, 0, 200);
  assert.ok(Math.max(...low) <= 200 && Math.min(...low) >= 0);
  assert.ok(textW('半马') > textW('10 km') * 0.6 && textW('心率', 10) === 20);
});

test('折线图：线的位置不过滤镜，色带单独一层；名字写在线末端，不再要图例', () => {
  const html = lineChart({
    id: 't',
    width: 960,
    height: 300,
    x: { min: 0, max: 10, label: '心率' },
    y: { min: 0, max: 100, label: '配速' },
    series: [
      { label: '甲', color: COLORS[0], points: [[0, 10], [10, 50]] },
      { label: '乙', color: COLORS[1], points: [[0, 20], [10, 51]] },
      { label: '丙（虚线）', color: COLORS[2], dash: '4 3', points: [[0, 30], [6, 52]] },
      { color: COLORS[3], wash: false, points: [[0, 5], [10, 5]], band: [[0, 2, 8], [10, 2, 8]] },
    ],
    endLabels: true,
  });
  assert.ok(!html.includes('class="legend"'));
  // 色带那一层过滤镜；线在滤镜层外面，坐标和色带的完全一样
  const wash = html.match(/<g class="wash" filter="url\(#pgt\)">(.*?)<\/g>/s)[1];
  assert.equal((wash.match(/<polyline/g) || []).length, 2, '虚线和 wash:false 的线不垫色带');
  assert.equal((wash.match(/<polygon class="band"/g) || []).length, 1);
  const rest = html.replace(/<g class="wash".*?<\/g>/s, '');
  assert.ok(!/filter=/.test(rest), '线、点、字都不过滤镜');
  const pts = (frag) => [...frag.matchAll(/<polyline[^>]*points="([^"]+)"/g)].map((m) => m[1]);
  const inked = pts(rest);
  assert.equal(inked.length, 4);
  for (const p of pts(wash)) assert.ok(inked.includes(p), '色带和线走的是同一组坐标');
  // 甲的末端：x=10 → 图框右沿，y=50 → 一半高
  const [lx, ly] = inked[0].split(' ').at(-1).split(',').map(Number);
  const m = { top: 22, bottom: 28, left: 46 };
  const right = 20 + textW('丙（虚线）', 12);
  near(lx, 960 - right, 0.06);
  near(ly, 22 + (300 - m.top - m.bottom) / 2, 0.06);
  // 末端标注：三个名字都在，互相不叠
  const tags = [...html.matchAll(/<text class="endlabel" x="([\d.]+)" y="([\d.]+)" fill="(#[0-9a-f]{6})">([^<]+)<\/text>/g)];
  assert.deepEqual(tags.map((t) => t[4]), ['甲', '乙', '丙（虚线）']);
  const ys = tags.map((t) => +t[2]).sort((a, b) => a - b);
  for (let k = 1; k < ys.length; k++) assert.ok(ys[k] - ys[k - 1] >= 14.4, `标注间隔 ${ys[k] - ys[k - 1]}`);
  for (const t of tags) assert.ok(contrast(t[3]) >= 4.5);
  assert.match(html, /<g class="tags"><line /, '挪开了的名字有细线牵回线的末端');
  assert.match(html, /class="unit">心率<\/text>/);
});

test('横轴刻度挤的时候跳着标，不叠字', () => {
  const html = lineChart({ width: 330, height: 200, x: { min: 0, max: 30, ticks: Array.from({ length: 31 }, (_, i) => ({ v: i, label: `${i + 1}月` })) }, y: { min: 0, max: 1 }, series: [] });
  const xs = [...html.matchAll(/<text x="([\d.]+)" y="191" text-anchor="middle">([^<]+)</g)].map((m) => [+m[1], textW(m[2])]);
  assert.ok(xs.length >= 4 && xs.length < 31);
  for (let k = 1; k < xs.length; k++) assert.ok(xs[k][0] - xs[k - 1][0] >= (xs[k][1] + xs[k - 1][1]) / 2, '相邻刻度字不重叠');
  assert.match(html, /^<figure class="chart-wrap">/, '窄图不带 wide');
});

test('能力曲线的数据：近期最快、历史最快，排除的和之后的不算', () => {
  const end = 400 * DAY;
  const e = (id, day, m, timeS) => ({ id, startMs: day * DAY, day: `d${day}`, m, timeS, avgHr: 160, lastHr: 170 });
  const res = {
    opts: { effortDays: 84, excludeEfforts: ['fake|5000'] },
    efforts: [e('old', 100, 5000, 1300), e('new', 390, 5000, 1400), e('fake', 395, 5000, 900), e('later', 420, 5000, 1000), e('k', 380, 1000, 240), e('ten', 200, 10000, 2900)],
  };
  const point = { endMs: end, predictions: { '5k': { time: 1350, lo: 1280, hi: 1420, method: 'VDOT', caveat: '' }, fm: { time: 13000, lo: 12000, hi: 14500, method: 'x', caveat: '只是理论值' } } };
  const a = abilityCurve(res, point);
  assert.deepEqual(a.preds.map((p) => p.key), ['5k', 'fm']);
  assert.equal(a.preds[0].m, 5000);
  assert.equal(a.weeks, 12);
  const five = a.efforts.find((x) => x.m === 5000);
  assert.equal(five.best.id, 'old');
  assert.equal(five.recent.id, 'new');
  const one = a.efforts.find((x) => x.m === 1000);
  assert.equal(one.recent, one.best, '近期最快就是历史最快时是同一个对象');
  assert.equal(a.efforts.find((x) => x.m === 10000).recent, null);
  assert.equal(abilityCurve(res, null), null);
  assert.equal(abilityCurve(res, { endMs: end, predictions: {} }), null);
});

test('能力曲线图：位置按数据来，成绩直接写在点上', () => {
  const end = 400 * DAY;
  const e = (id, day, m, timeS) => ({ id, startMs: day * DAY, day: `2026-0${day % 9 + 1}-01`, m, timeS, avgHr: 160, lastHr: 170 });
  const res = {
    opts: { effortDays: 84 },
    efforts: [e('a', 100, 5000, 1300), e('b', 390, 5000, 1400), e('c', 380, 1000, 240), e('d', 300, 400, 80)],
  };
  const pred = (time, caveat = '') => ({ time, lo: time * 0.95, hi: time * 1.05, method: 'VDOT', caveat });
  const point = { endMs: end, predictions: { '1k': pred(235), '5k': pred(1350), '10k': pred(2820), fm: pred(13200, '只是理论值') } };
  const html = abilityChart(abilityCurve(res, point));
  assert.match(html, /^<figure class="chart-wrap wide"><figcaption class="legend">/);
  // 预测点：title 里带距离名，按距离从左到右、配速从快到慢（从上到下）
  const dots = [...html.matchAll(/<circle class="dot" cx="([\d.]+)" cy="([\d.]+)" r="4" fill="([^"]+)"[^>]*><title>([^<]+) 预测 /g)].map((m) => ({ x: +m[1], y: +m[2], fill: m[3], name: m[4] }));
  assert.deepEqual(dots.map((d) => d.name), ['1 km', '5 km', '10 km', '全马']);
  for (let k = 1; k < dots.length; k++) assert.ok(dots[k].x > dots[k - 1].x && dots[k].y > dots[k - 1].y);
  // 横轴是对数的：1k→10k 的间距 = log(10)，5k→10k = log(2)
  near((dots[2].x - dots[1].x) / (dots[2].x - dots[0].x), Math.log(2) / Math.log(10), 0.002);
  // 纵轴是线性的配速：1k 235 秒/km、5k 270、10k 282
  near((dots[2].y - dots[1].y) / (dots[1].y - dots[0].y), (282 - 270) / (270 - 235), 0.01);
  assert.equal(dots[3].fill, 'none', '跑量不够的距离画成空心');
  for (const t of ['3:55', '22:30', '47:00', '3:40:00']) assert.ok(html.includes(`>${t}</text>`), `成绩 ${t} 写在图上`);
  assert.match(html, /class="value loose"[^>]*>3:40:00</);
  // 区间的竖线正好从 lo 到 hi
  const w = html.match(/<g class="whisker"[^>]*><path d="M([\d.]+) ([\d.]+)V([\d.]+)M/);
  near(+w[1], dots[0].x, 0.11);
  assert.ok(+w[2] < dots[0].y && +w[3] > dots[0].y);
  near(dots[0].y - +w[2], +w[3] - dots[0].y, 0.25, '±5% 的区间上下对称');
  // 实跑的段落：5 km 历史最快在近期最快的上面（更快），都能点开
  const eff = [...html.matchAll(/<circle class="dot clickable" cx="([\d.]+)" cy="([\d.]+)"[^>]*data-act="detail" data-id="(\w)"/g)].map((m) => ({ x: +m[1], y: +m[2], id: m[3] }));
  const by = Object.fromEntries(eff.map((d) => [d.id, d]));
  assert.deepEqual(Object.keys(by).sort(), ['a', 'b', 'c', 'd']);
  near(by.a.x, dots[1].x, 0.11);
  assert.ok(by.a.y < by.b.y);
  assert.ok(by.b.y > dots[1].y, '训练里的 5 km 比预测慢，在线的下面');
  assert.ok(by.d.x < by.c.x, '400 m 在 1 km 左边');
  assert.equal((html.match(/class="ring"/g) || []).length, 1, '1 km 近期最快就是历史最快：套一圈');
  assert.match(html, /两者是同一段/);
  assert.match(html, /只是理论值/);
  // 线和点都在滤镜层外面
  assert.ok(!/filter=/.test(html.replace(/<g class="wash".*?<\/g>/s, '')));
});

test('落脚点：步幅 = 速度 ÷ 步频，位置和个数按时间算', () => {
  const p = stridePlan(3, 180, 3);
  near(p.step, 1, 1e-12);
  near(p.dt, 1 / 3, 1e-12);
  assert.equal(p.footfalls.length, 9, '第 3 秒整的那一步不算在 3 秒内');
  near(p.distance, 9, 1e-12);
  near(p.steps, 9, 1e-12);
  const q = stridePlan(2.8, 172, 3);
  assert.equal(q.footfalls.length, 9);
  near(q.footfalls[8], 8 * ((2.8 * 60) / 172), 1e-12);
  assert.equal(stridePlan(0, 180), null);
  assert.equal(stridePlan(3, NaN), null);
});

test('落脚点图：两排共用一把尺，脚印的间距就是步幅；没有人形', () => {
  const rows = [
    { key: 'e', name: '慢跑档 5:57/km', v: 2.8, spm: 172, color: '#2350ba' },
    { key: 'f', name: '快跑档 4:03/km', v: 4.1, spm: 181, color: '#d23c1c' },
  ];
  const html = strideStrip(rows, { seconds: 3 });
  assert.ok(!html.includes('<use') && !html.includes('rs-'), '不画人');
  const all = [...html.matchAll(/<path class="print" transform="translate\(([\d.]+) ([\d.]+)\) scale\(([\d.]+) (-?[\d.]+)\)" d="[^"]+" fill="(#[0-9a-f]{6})"/g)].map((m) => ({ x: +m[1], y: +m[2], k: +m[3], ky: +m[4], fill: m[5] }));
  const e = all.filter((p) => p.fill === '#2350ba');
  const f = all.filter((p) => p.fill === '#d23c1c');
  assert.equal(e.length, stridePlan(2.8, 172).footfalls.length);
  assert.equal(f.length, stridePlan(4.1, 181).footfalls.length);
  assert.equal(e.length + f.length, all.length);
  assert.equal(e[0].x, f[0].x, '同一条起跑线');
  assert.ok(f[0].y > e[0].y + 60, '第二排在下面');
  const k = e[0].k * 100; // 一米几个单位
  near(k, (960 - 34 - 112) / (4.1 * 3), 0.01);
  for (const u of all) assert.equal(u.k, e[0].k, '所有脚印同一个比例');
  for (let n = 1; n < e.length; n++) near(e[n].x - e[n - 1].x, ((2.8 * 60) / 172) * k, 0.11, '慢跑档步幅');
  for (let n = 1; n < f.length; n++) near(f[n].x - f[n - 1].x, ((4.1 * 60) / 181) * k, 0.11, '快跑档步幅');
  // 左右脚交替：分在中线两侧，形状上下翻转
  e.forEach((u, n) => assert.equal(Math.sign(u.ky), n % 2 ? 1 : -1));
  near(e[1].y - e[0].y, 0.14 * k, 0.11, '两脚横向相隔 14 厘米');
  // 脚印过淡彩滤镜；准确的落脚位置是底线上的短竖线，不过滤镜，和脚印对齐
  assert.match(html, /<g class="prints" filter="url\(#pgstrides\)">/);
  const rest = html.replace(/<g class="prints".*?<\/g>/s, '');
  assert.ok(!/filter=/.test(rest));
  const ticks = [...rest.matchAll(/<path class="foot" d="M([\d.]+) /g)].map((m) => +m[1]);
  assert.deepEqual(ticks, all.map((p) => p.x));
  // 3 秒的标线在 v×3 米处；米尺的刻度一米一格
  const flags = [...html.matchAll(/<line class="flag" x1="([\d.]+)"/g)].map((m) => +m[1]);
  near(flags[0] - e[0].x, 2.8 * 3 * k, 0.11);
  near(flags[1] - f[0].x, 4.1 * 3 * k, 0.11);
  const ruler = [...html.matchAll(/<text x="([\d.]+)" y="\d+" text-anchor="middle">(\d+)( 米)?<\/text>/g)].map((m) => [+m[1], +m[2]]);
  assert.equal(ruler.length, 13);
  for (const [x, m] of ruler) near(x - e[0].x, m * k, 0.11);
  assert.match(html, /每步 0\.98 米，每分钟 172 步；3 秒迈 8\.6 步，跑出 8\.4 米/);
  assert.match(html, /每步 1\.36 米，每分钟 181 步；3 秒迈 9\.1 步，跑出 12\.3 米/);
  assert.match(html, />0\.98 米<\/text>/, '头一步的长度标在图上');
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(strideStrip([{ key: 'e', name: 'x', v: 3, spm: NaN, color: '#2350ba' }]), '');
});