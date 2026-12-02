import { test } from 'node:test';
import assert from 'node:assert/strict';
import { minettiCost, gradeFactor, speedSeries, smoothAltitude, gradeSeries, climb, addFeatures, classify } from '../src/core/features.js';
import { simulate, cleanedActivity } from './helpers/synth.js';

test('Minetti 能耗：平地 3.6 J/kg/m，上坡更贵，下坡收益封顶', () => {
  assert.ok(Math.abs(minettiCost(0) - 3.6) < 1e-9);
  assert.ok(minettiCost(0.1) > 5);
  assert.equal(gradeFactor(0), 1);
  assert.ok(gradeFactor(0.1) > 1.5 && gradeFactor(0.1) < 1.8, `10% 上坡 ${gradeFactor(0.1)}`);
  assert.equal(gradeFactor(-0.1), 0.8);
  assert.equal(gradeFactor(NaN), 1);
});

test('速度序列：整数米距离下也稳定，停表时为 NaN', () => {
  const c = cleanedActivity(simulate([{ v: 3.3, s: 300 }]));
  c.rec[150] = 0;
  const v = speedSeries(c);
  assert.ok(Number.isNaN(v[150]));
  for (let i = 10; i < 290; i++) if (i < 140 || i > 160) assert.ok(Math.abs(v[i] - 3.3) < 0.15, `${i}: ${v[i]}`);
});

test('坡度和爬升：匀速爬 5% 的坡', () => {
  const n = 600;
  const sim = simulate([{ v: 3, s: n }]);
  const alt = Array.from(sim.dist, (d) => 50 + d * 0.05);
  const c = cleanedActivity(sim, { alt });
  const altS = smoothAltitude(c.alt);
  const g = gradeSeries(c, altS);
  for (let i = 30; i < n - 30; i++) assert.ok(Math.abs(g[i] - 0.05) < 0.01, `${i}: ${g[i]}`);
  const { up, down } = climb(altS);
  assert.ok(Math.abs(up - 90) < 5, `爬升 ${up}`);
  assert.ok(down < 1);
});

test('分类：路跑、越野、无 GPS、走路', () => {
  const road = addFeatures(cleanedActivity(simulate([{ v: 3, s: 1800 }])));
  assert.equal(classify(road).kind, 'road');

  const sim = simulate([{ v: 2.5, s: 3600 }]);
  const hilly = addFeatures(cleanedActivity(sim, { alt: Array.from(sim.dist, (d) => 50 + 100 * Math.sin(d / 500)) }));
  assert.equal(classify(hilly).kind, 'trail');

  const indoor = cleanedActivity(simulate([{ v: 3, s: 1800 }]));
  indoor.gpsFrac = 0;
  assert.equal(classify(addFeatures(indoor)).kind, 'indoor');

  const walk = addFeatures(cleanedActivity(simulate([{ v: 1.4, s: 3600 }, { v: 3, s: 400 }])));
  assert.equal(classify(walk).kind, 'other');
});
