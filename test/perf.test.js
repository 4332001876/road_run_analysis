import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bestEfforts, vdotFromRace, raceTimeFromVdot, vVdot, fitCriticalSpeed, csRaceTime, riegel, tandaMarathon } from '../src/core/perf.js';
import { simulate, cleanedActivity, plans } from './helpers/synth.js';

test('VDOT 和 Daniels 表对得上', () => {
  // Daniels' Running Formula 的 VDOT 表：VDOT 50 → 5k 19:57、10k 41:21、半马 1:31:35、全马 3:10:49
  const near = (s, want, tol = 3) => assert.ok(Math.abs(s - want) <= tol, `${s.toFixed(0)} vs ${want}`);
  near(raceTimeFromVdot(50, 5000), 19 * 60 + 57);
  near(raceTimeFromVdot(50, 10000), 41 * 60 + 21);
  near(raceTimeFromVdot(50, 21097.5), 91 * 60 + 35, 8);
  near(raceTimeFromVdot(50, 42195), 190 * 60 + 49, 15);
  assert.ok(Math.abs(vdotFromRace(5000, raceTimeFromVdot(45, 5000)) - 45) < 1e-6);
  // 耗氧式 vo2Cost(v) = 50 解出的速度约 3:50/km（略快于 Daniels 表里 VDOT 50 的 I 配速 4:00）
  assert.ok(Math.abs(1000 / vVdot(50) - 230) < 2, `${1000 / vVdot(50)}`);
});

test('最佳段落：从热身-比赛-放松里找出 5k', () => {
  const plan = plans.race5k(4.2);
  const c = cleanedActivity(simulate(plan));
  const e = bestEfforts(c);
  const k5 = e.byDistance.find((b) => b.m === 5000);
  assert.ok(Math.abs(k5.timeS - 5000 / 4.2) < 3, `${k5.timeS}`);
  const k1 = e.byDistance.find((b) => b.m === 1000);
  assert.ok(Math.abs(k1.timeS - 1000 / 4.2) < 2);
  assert.ok(!e.byDistance.find((b) => b.m === 10000));
  const d10 = e.byDuration.find((b) => b.s === 600);
  assert.ok(Math.abs(d10.distM - 2520) < 5, `${d10.distM}`);
});

test('临界速度：还原 d = D′ + CS·t', () => {
  const pts = [180, 300, 600, 900].map((t) => ({ t, d: 200 + 4.1 * t }));
  const f = fitCriticalSpeed(pts);
  assert.ok(Math.abs(f.cs - 4.1) < 1e-9);
  assert.ok(Math.abs(f.dPrime - 200) < 1e-6);
  assert.ok(Math.abs(csRaceTime(f.cs, f.dPrime, 5000) - 4800 / 4.1) < 1e-6);
  assert.ok(Number.isNaN(csRaceTime(4, 300, 200)));
  assert.equal(fitCriticalSpeed([{ t: 1, d: 1 }]), null);
});

test('Riegel 和 Tanda', () => {
  assert.ok(Math.abs(riegel(1200, 5000, 10000) - 1200 * 2 ** 1.06) < 1e-9);
  // Tanda：周跑量 80 km、平均配速 5:00/km → 约 3:14
  const t = tandaMarathon(80, 300);
  assert.ok(Math.abs(t - (17.1 + 140 * Math.exp(-0.0053 * 80) + 165) * 42.195) < 1e-6);
  assert.ok(t > 3 * 3600 + 10 * 60 && t < 3 * 3600 + 20 * 60, `${t}`);
});
