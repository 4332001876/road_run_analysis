import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSegments, fitHrModel, speedAtHr, hrAtSpeed, simulateRun, supportedRange, modelBeta } from '../src/core/hrmodel.js';
import { addFeatures } from '../src/core/features.js';
import { simulate, cleanedActivity, plans } from './helpers/synth.js';

const TRUE = { a: 150, b: 12, d: 3, tau: 45 };

/** 一组不同配速、不同类型的训练，每次一个当天偏移 u。 */
function block({ noise = 2, seedBase = 1, ...p } = {}) {
  const P = { ...TRUE, ...p };
  const sessions = [plans.easy(50, 2.8), plans.tempo(3.9), plans.intervals(6, 4.5), plans.long(90, 3.0), plans.easy(40, 3.2), plans.tempo(4.1), plans.intervals(5, 4.8), plans.easy(60, 2.9)];
  const us = [2, -3, 1, 0, -1, 3, -2, 0];
  return sessions.map((plan, i) => {
    const sim = simulate(plan, { ...P, u: us[i], noise, seed: seedBase + i });
    const c = addFeatures(cleanedActivity(sim, { id: `r${i}`, startMs: Date.UTC(2025, 0, 1 + 2 * i, 12) }));
    return runSegments(c, c.id);
  });
}

test('片段切分：站着休息的地方断开，热身-间歇-放松各成段', () => {
  const sim = simulate([{ v: 3, s: 600 }, { v: 0, s: 60 }, { v: 3.5, s: 300 }]);
  const c = addFeatures(cleanedActivity(sim));
  const r = runSegments(c, 'x');
  assert.equal(r.segs.length, 2);
  assert.ok(Math.abs(r.segs[0].v.length - 600) < 10);
  assert.ok(r.segs[1].T[0] > 590 / 3600, '跑动小时数跨片段累计');
});

test('拟合还原已知参数：τ、斜率、漂移、各速度下的心率', () => {
  const runs = block();
  const m = fitHrModel(runs, runs.map(() => 1), { knots: [] });
  assert.ok(Math.abs(m.tau - TRUE.tau) <= 10, `τ ${m.tau}`);
  assert.ok(Math.abs(m.b - TRUE.b) < 1, `b ${m.b}`);
  assert.ok(Math.abs(m.d - TRUE.d) < 1.5, `d ${m.d}`);
  for (const v of [2.8, 3.5, 4.5]) {
    const want = TRUE.a + TRUE.b * (v - 3);
    assert.ok(Math.abs(hrAtSpeed(m, v) - want) < 1.5, `v=${v}: ${hrAtSpeed(m, v)} vs ${want}`);
  }
  assert.ok(m.rmse < 3, `rmse ${m.rmse}`);
});

test('分段线性的模型在线性数据上不乱弯', () => {
  const runs = block({ seedBase: 20 });
  const m = fitHrModel(runs, runs.map(() => 1));
  for (const v of [2.8, 3.2, 3.8, 4.4, 4.8]) {
    const want = TRUE.a + TRUE.b * (v - 3);
    assert.ok(Math.abs(hrAtSpeed(m, v) - want) < 2, `v=${v}: ${hrAtSpeed(m, v).toFixed(1)} vs ${want}`);
  }
});

test('体能变好（同心率更快）能被看出来', () => {
  const runs = [...block({ seedBase: 40 }), ...block({ seedBase: 60, a: 144 })];
  const early = runs.map((_, i) => (i < 8 ? 1 : 0));
  const late = runs.map((_, i) => (i >= 8 ? 1 : 0));
  const m1 = fitHrModel(runs, early);
  const m2 = fitHrModel(runs, late);
  const v1 = speedAtHr(m1, 160);
  const v2 = speedAtHr(m2, 160);
  // 截距降 6 bpm、斜率 12 → 同心率快 0.5 m/s
  assert.ok(Math.abs(v2 - v1 - 0.5) < 0.15, `${v1.toFixed(2)} → ${v2.toFixed(2)}`);
});

test('权重为 0 的跑步不参与，prior 能把参数拉回去', () => {
  const runs = block({ seedBase: 80 });
  const w = runs.map((_, i) => (i < 2 ? 1 : 0));
  const m = fitHrModel(runs, w);
  assert.equal(m.runs, 2);
  const ref = fitHrModel(runs, runs.map(() => 1));
  const strong = fitHrModel(runs, w, { prior: { beta: modelBeta(ref), strength: modelBeta(ref).map(() => 1e7) } });
  for (const [x, y] of modelBeta(strong).map((v, i) => [v, modelBeta(ref)[i]])) assert.ok(Math.abs(x - y) < 0.05);
});

test('speedAtHr 是 hrAtSpeed 的反函数；范围外返回 NaN', () => {
  const runs = block({ seedBase: 100 });
  const m = fitHrModel(runs, runs.map(() => 1));
  for (const v of [2.5, 3.3, 4.2]) assert.ok(Math.abs(speedAtHr(m, hrAtSpeed(m, v)) - v) < 0.02);
  assert.ok(Number.isNaN(speedAtHr(m, 300)));
  assert.ok(Number.isNaN(speedAtHr(m, 50)));
  const [lo, hi] = supportedRange(m);
  assert.ok(lo <= 2.5 && hi >= 4.75, `${lo}~${hi}`);
});

test('重放：模型心率贴着实测，没参与拟合的跑步也能估偏移', () => {
  const runs = block({ seedBase: 120, noise: 0 });
  const m = fitHrModel(runs, runs.map((_, i) => (i === 7 ? 0 : 1)));
  for (const r of [runs[0], runs[7]]) {
    const sim = simulateRun(m, r);
    let se = 0;
    let n = 0;
    r.segs.forEach((s, si) => {
      for (let k = 0; k < s.hr.length; k++) (se += (s.hr[k] - sim.hr[si][k]) ** 2), n++;
    });
    assert.ok(Math.sqrt(se / n) < 1.5, `${r.id} rmse ${Math.sqrt(se / n)}`);
  }
});
