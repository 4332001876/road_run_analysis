import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze, backtest, calibrate, estimateHrMax, peakHr, decoupling, vdotFromHrModel, volumeCaveat, localDay, BAND } from '../src/core/analysis.js';
import { addFeatures, classify } from '../src/core/features.js';
import { fitHrModel, runSegments } from '../src/core/hrmodel.js';
import { simulate, cleanedActivity, plans } from './helpers/synth.js';

const DAY = 86400e3;

/** 造 n 周训练，每周 4 次；aOf(week) 给出这一周的心率截距（体能），raceWeeks 那几周的第 1 次换成 5k 比赛。 */
function season(weeks, aOf, raceWeeks = []) {
  const acts = [];
  const t0 = Date.UTC(2025, 0, 6, 12);
  for (let w = 0; w < weeks; w++) {
    const a = aOf(w);
    const week = [plans.easy(50, 2.9), plans.tempo(3.9), plans.intervals(5, 4.5), plans.long(80, 3.0)];
    if (raceWeeks.includes(w)) week[0] = plans.race5k(4.15 + (150 - a) * 0.05);
    week.forEach((plan, i) => {
      const sim = simulate(plan, { a, b: 12, d: 3, tau: 45, u: ((w * 7 + i * 3) % 5) - 2, noise: 2, seed: w * 10 + i });
      const c = addFeatures(cleanedActivity(sim, { id: `w${w}r${i}`, startMs: t0 + (w * 7 + i * 2) * DAY }));
      const k = classify(c);
      c.kind = k.kind;
      acts.push(c);
    });
  }
  return acts;
}

test('本地日期按时区偏移算', () => {
  assert.equal(localDay(Date.UTC(2025, 0, 1, 17), 480), '2025-01-02');
  assert.equal(localDay(Date.UTC(2025, 0, 1, 15), 480), '2025-01-01');
});

test('最大心率估计取第 3 高的 30 秒峰值，排除尖峰', () => {
  const mk = (peak) => {
    const c = cleanedActivity(simulate([{ v: 3, s: 200 }]));
    c.hr.fill(140);
    for (let i = 100; i < 140; i++) c.hr[i] = peak;
    return c;
  };
  assert.equal(peakHr(mk(180)), 180);
  assert.equal(estimateHrMax([mk(230), mk(182), mk(181), mk(170)]), 181);
});

test('有氧解耦：匀速跑里心率漂移得多，解耦就大；间歇课不算', () => {
  const steady = addFeatures(cleanedActivity(simulate(plans.long(70, 3.0), { d: 6 })));
  const r = decoupling(steady);
  assert.ok(r && r.pct > 1.5 && r.pct < 5, `${r && r.pct}`);
  const flat = addFeatures(cleanedActivity(simulate(plans.long(70, 3.0), { d: 0 })));
  assert.ok(Math.abs(decoupling(flat).pct) < 0.5);
  assert.equal(decoupling(addFeatures(cleanedActivity(simulate(plans.intervals(8))))), null);
});

test('心率推算 VDOT：同心率跑得越快越高', () => {
  const mk = (a) => {
    const acts = season(3, () => a);
    const runs = acts.map((c) => runSegments(c, c.id));
    return fitHrModel(runs, runs.map(() => 1));
  };
  const lo = vdotFromHrModel(mk(152), 55, 190);
  const hi = vdotFromHrModel(mk(145), 55, 190);
  assert.ok(hi > lo + 1.5, `${lo} → ${hi}`);
  assert.ok(lo > 30 && hi < 70);
});

test('整体分析：体能提升在时间线上看得到，预测有区间、按距离单调', () => {
  const acts = season(20, (w) => 154 - w * 0.4, [6, 13, 19]);
  const res = analyze(acts, { hrRest: 55, hrMax: 192 });
  const ok = res.timeline.filter((p) => p.ok);
  assert.ok(ok.length >= 15);
  assert.ok(res.anchor && res.anchor.k > 0.7 && res.anchor.k < 1.5, `k ${res.anchor && res.anchor.k}`);
  const first = ok[2];
  const last = ok[ok.length - 1];
  assert.ok(last.vdotHr > first.vdotHr + 1, `心率推算 ${first.vdotHr} → ${last.vdotHr}`);
  const pr = last.predictions;
  const keys = ['1k', '3k', '5k', '10k', 'hm', 'fm'];
  for (let i = 1; i < keys.length; i++) assert.ok(pr[keys[i]].time > pr[keys[i - 1]].time);
  for (const k of keys) {
    assert.ok(pr[k].lo <= pr[k].time * (1 - BAND) + 1e-6);
    assert.ok(pr[k].hi >= pr[k].time * (1 + BAND) - 1e-6);
  }
  // 最近一场 5k 用的是实测（或有氧估计更高），预测不会比实测慢
  const race = res.efforts.filter((e) => e.m === 5000 && e.id.startsWith('w19r0'))[0];
  assert.ok(pr['5k'].time <= race.timeS + 1);
});

test('跑量不够时，半马和全马的预测带提示；短距离不带', () => {
  assert.equal(volumeCaveat('5k', { weeklyKm: 3, longestKm: 5 }), '');
  assert.equal(volumeCaveat('hm', { weeklyKm: 30, longestKm: 16 }), '');
  assert.match(volumeCaveat('hm', { weeklyKm: 12, longestKm: 16 }), /^周跑量（近 8 周平均）12 km，.*只是理论值$/);
  assert.equal(volumeCaveat('fm', { weeklyKm: 55, longestKm: 30 }), '');
  assert.match(volumeCaveat('fm', { weeklyKm: 55, longestKm: 18 }), /^近 8 周最长一次 18 km，/);
  assert.match(volumeCaveat('fm', { weeklyKm: 10, longestKm: 10 }), /^周跑量（近 8 周平均）10 km、近 8 周最长一次 10 km，/);
});

test('数据不足的时期不给预测', () => {
  const acts = season(1, () => 150);
  const res = analyze(acts, { hrMax: 190 });
  for (const p of res.timeline) {
    if (!p.ok) assert.deepEqual(p.predictions, {});
  }
});

test('标定：取数据充足时期比值的中位数，beforeMs 不用未来数据', () => {
  const tl = [1, 2, 3, 4, 5].map((i) => ({ endMs: i, ok: true, nRuns: 8, runHours: 6, vdotHr: 40, windowEffort: { vdot: 40 + i } }));
  tl.push({ endMs: 6, ok: true, nRuns: 2, runHours: 1, vdotHr: 40, windowEffort: { vdot: 80 } });
  assert.ok(Math.abs(calibrate(tl).k - 43 / 40) < 1e-9);
  assert.ok(Math.abs(calibrate(tl, { beforeMs: 2 }).k - 41.5 / 40) < 1e-9);
  assert.equal(calibrate([]), null);
});

test('回测：比赛周的 5k 被挑出来，预测误差在合理范围', () => {
  const acts = season(20, (w) => 154 - w * 0.4, [6, 13, 19]);
  const res = analyze(acts, { hrRest: 55, hrMax: 192 });
  const bt = backtest(res);
  const races = bt.filter((b) => b.effort.m === 5000);
  assert.ok(races.length >= 2, `${races.length}`);
  for (const b of races) assert.ok(Math.abs(b.errPct) < 8, `${b.day} ${b.errPct.toFixed(1)}%`);
});
