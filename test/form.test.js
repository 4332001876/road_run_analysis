import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cadenceBlocks, cadenceCurve, cadenceFactor, paceBands, bandCadence, lateChange, formReport, periodRange } from '../src/core/form.js';
import { addFeatures } from '../src/core/features.js';
import { simulate, cleanedActivity } from './helpers/synth.js';

const DAY = 86400e3;
const mk = (plan, opts) => addFeatures(cleanedActivity(simulate(plan), opts));
const near = (x, want, tol, msg) => assert.ok(Math.abs(x - want) <= tol, `${msg || ''} ${x} vs ${want}`);

test('步频换算：单脚读数乘 2，双脚读数不动，没有读数就不算', () => {
  const single = mk([{ v: 3, s: 600 }]);
  assert.equal(cadenceFactor(single), 2);
  near(cadenceBlocks(single)[10].spm, 176, 0.01);
  const both = mk([{ v: 3, s: 600 }], { cadence: () => 176 });
  assert.equal(cadenceFactor(both), 1);
  near(cadenceBlocks(both)[10].spm, 176, 0.01);
  const none = mk([{ v: 3, s: 600 }], { cadence: () => NaN });
  assert.ok(Number.isNaN(cadenceFactor(none)));
  assert.deepEqual(cadenceBlocks(none), []);
});

test('切块：停表的、上坡的、走路的块不要', () => {
  const sim = simulate([{ v: 3, s: 600 }]);
  const c = cleanedActivity(sim);
  for (let i = 200; i < 210; i++) c.rec[i] = 0;
  const blocks = cadenceBlocks(addFeatures(c));
  assert.ok(blocks.length >= 57 && blocks.length <= 59, `${blocks.length} 块`);
  assert.equal(blocks.find((b) => b.t === 200), undefined);
  for (const b of blocks) near(b.v, 3, 0.15);

  const hill = addFeatures(cleanedActivity(sim, { alt: Array.from(sim.dist, (d) => 50 + d * 0.06) }));
  assert.equal(cadenceBlocks(hill).length, 0, '6% 的坡');

  const walk = mk([{ v: 3, s: 300 }, { v: 1.4, s: 600 }]);
  for (const b of cadenceBlocks(walk)) assert.ok(b.v > 2.2);
});

test('步频–配速曲线、斜率、步频和步幅各占多少', () => {
  // 单脚 80 + 4·(v − 3)，即 160 + 8·(v − 3) 步/分
  const c = mk(
    [2.6, 3.0, 3.4, 3.8, 4.2].map((v) => ({ v, s: 900 })),
    { cadence: (v) => 80 + 4 * (v - 3) },
  );
  const blocks = cadenceBlocks(c);
  const curve = cadenceCurve(blocks);
  assert.equal(curve.length, 5);
  for (const p of curve) {
    near(p.spm, 160 + 8 * (p.v - 3), 1.5, `v=${p.v.toFixed(2)}`);
    near(p.stride, (p.v * 60) / p.spm, 1e-9);
    assert.ok(p.minutes > 12);
  }
  const f = formReport([c]);
  near(f.slope, 8, 0.6, '斜率');
  near(f.hours, 1.25, 0.05);
  near(f.share.cadence + f.share.stride, 1, 1e-9);
  assert.ok(f.share.cadence > 0.05 && f.share.cadence < 0.25, `步频占 ${f.share.cadence}`);
  assert.ok(f.share.to > f.share.from);
});

test('速度档：慢跑档和快跑档；一直一个配速时没有快跑档', () => {
  const two = cadenceBlocks(mk([{ v: 2.9, s: 1500 }, { v: 4.0, s: 600 }]));
  const bands = paceBands(two);
  near(bands.easy.center, 2.9, 0.1);
  near(bands.fast.center, 4.0, 0.1);
  near(bandCadence(two, bands.easy).spm, 176, 0.01);
  assert.ok(Number.isNaN(bandCadence(two, bands.fast, 1000).spm), '块数不够');
  assert.equal(paceBands(cadenceBlocks(mk([{ v: 3, s: 1800 }]))).fast, null);
  assert.equal(paceBands(two.slice(0, 10)), null);
});

test('跑久了步频掉不掉：后 1/3 比前 1/3，按配速折算', () => {
  const drop = mk([{ v: 3, s: 4200 }], { cadence: (v, i, n) => (i > (n * 2) / 3 ? 86 : 88) });
  near(lateChange(cadenceBlocks(drop), 0).d, -4, 0.5, '后段掉 4 步/分');
  assert.equal(lateChange(cadenceBlocks(mk([{ v: 3, s: 2400 }])), 0), null, '不到 50 分钟不算');
  // 后段加速、步频按 4 步/分 每 m/s 跟着涨：折算后应当没变化
  const faster = cadenceBlocks(mk([{ v: 3, s: 2800 }, { v: 3.5, s: 1400 }], { cadence: (v) => 88 + 2 * (v - 3) }));
  near(lateChange(faster, 4).d, 0, 0.5, '折算后');
  near(lateChange(faster, 0).d, 2, 0.5, '不折算');
});

test('不同时期同配速的步频、每次跑步的数值、后段汇总', () => {
  const t0 = Date.UTC(2025, 0, 6, 12);
  const plan = [{ v: 2.9, s: 1500 }, { v: 4.0, s: 600 }];
  const roads = [];
  for (let k = 0; k < 4; k++) roads.push(mk(plan, { id: `a${k}`, startMs: t0 + k * 2 * DAY, cadence: () => 87 }));
  for (let k = 0; k < 4; k++) roads.push(mk(plan, { id: `b${k}`, startMs: t0 + (60 + k * 2) * DAY, cadence: () => 90 }));
  roads.push(mk([{ v: 2.9, s: 4200 }], { id: 'long', startMs: t0 + 70 * DAY, cadence: (v, i, n) => (i > (n * 2) / 3 ? 88 : 90) }));
  const f = formReport(roads, [periodRange(t0 + 10 * DAY, 42), periodRange(t0 + 69 * DAY, 42)]);
  assert.equal(f.runs, 9);
  near(f.periods[0].easy.spm, 174, 0.01);
  near(f.periods[0].fast.spm, 174, 0.01);
  near(f.periods[1].easy.spm, 180, 0.01);
  assert.ok(f.periods[1].easy.minutes > 60);
  assert.equal(f.periods[0].curve.length, 2);
  assert.equal(f.perRun.length, 9);
  near(f.perRun[0].easy, 174, 0.01);
  near(f.perRun[5].fast, 180, 0.01);
  assert.equal(f.perRun[0].late, null);
  assert.deepEqual([f.late.n, f.late.drops], [1, 1]);
  near(f.late.median, -4, 0.5);
  assert.ok(roads[0].cadBlocks, '块缓存在活动上');
});

test('数据太少时不出报告', () => {
  assert.equal(formReport([mk([{ v: 3, s: 900 }])]), null);
  assert.equal(formReport([]), null);
});
