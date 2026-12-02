import { test } from 'node:test';
import assert from 'node:assert/strict';
import { longestNonDecreasing, repairTimes, despike, toGrid, repairDistance, cleanActivity } from '../src/core/clean.js';
import { parseTcx } from '../src/core/tcx.js';
import { simulate, toTcx, rng } from './helpers/synth.js';

test('最长不减子序列跳过倒退和远跳的点', () => {
  assert.deepEqual(longestNonDecreasing([1, 2, 3, 0, 4, 99, 5, 6]), [0, 1, 2, 4, 6, 7]);
  assert.deepEqual(longestNonDecreasing([NaN, 1, 1, 2]), [1, 2, 3]);
  assert.deepEqual(longestNonDecreasing([]), []);
});

test('修时间轴：倒退、跳到另一天的点按邻居补回', () => {
  const t0 = Date.UTC(2025, 4, 2, 14, 41);
  const ms = Array.from({ length: 20 }, (_, i) => t0 + i * 1000);
  ms[5] = t0 - 3000e3; // 倒退约 50 分钟（真实数据里见过）
  ms[9] = t0 + 20 * 3600e3; // 跳到第二天
  ms[12] = NaN;
  const r = repairTimes(Float64Array.from(ms));
  assert.equal(r.bad, 3);
  assert.equal(r.startMs, t0);
  for (let i = 0; i < 20; i++) assert.ok(Math.abs(r.sec[i] - i) < 1e-9, `第 ${i} 点应在 ${i}s，实际 ${r.sec[i]}`);
});

test('修时间轴：末尾的远跳点不会被当成真实的长停顿', () => {
  const t0 = Date.UTC(2025, 4, 2);
  const ms = Array.from({ length: 10 }, (_, i) => t0 + i * 1000);
  ms.push(t0 + 30 * 86400e3);
  const r = repairTimes(Float64Array.from(ms));
  assert.equal(r.bad, 1);
  assert.ok(r.sec[10] < 20);
});

test('修时间轴：开头、末尾孤零零的坏点不会凭空多出几十分钟', () => {
  // 真实数据里见过：第 2 个点倒退 42 分钟，和“不减”不矛盾，曾被当成起点
  const t0 = Date.UTC(2026, 9, 28, 12, 52, 11);
  const ms = Array.from({ length: 60 }, (_, i) => t0 + i * 1000);
  ms[1] = t0 - 2488e3;
  ms[59] = t0 + 3000e3;
  const r = repairTimes(Float64Array.from(ms));
  assert.equal(r.startMs, t0);
  // 坏点 2 个；被坏点顶掉的第 1 个点也算“不可信”，再按邻居补回，所以计数是 2 或 3
  assert.ok(r.bad >= 2 && r.bad <= 3, `bad ${r.bad}`);
  for (let i = 0; i < 60; i++) assert.ok(Math.abs(r.sec[i] - i) < 1e-9, `第 ${i} 点 ${r.sec[i]}`);
  // 停顿中间冒出来的一个坏点也不算数，停顿本身保留
  const paused = [0, 1, 2, 3, 4, 5, 300, 600, 601, 602, 603, 604, 605].map((s) => t0 + s * 1000);
  const p = repairTimes(Float64Array.from(paused));
  assert.equal(p.bad, 1);
  assert.equal(p.sec[7], 600);
  assert.ok(p.sec[6] <= 600 && p.sec[6] >= 5);
});

test('修时间轴：真实的停顿（暂停后继续）保留', () => {
  const t0 = Date.UTC(2025, 4, 2);
  const ms = [0, 1, 2, 3, 4, 5, 600, 601, 602, 603, 604, 605].map((s) => t0 + s * 1000);
  const r = repairTimes(Float64Array.from(ms));
  assert.equal(r.bad, 0);
  assert.equal(r.sec[6], 600);
});

test('去毛刺只打孤立尖刺，不伤正常的升降', () => {
  const x = Float64Array.from([150, 151, 152, 15, 153, 154, 155, 156, 157, 158, 159, 160, 101, 161]);
  const bad = despike(x, { tol: 12, min: 35, max: 225 });
  assert.equal(bad, 2);
  assert.ok(Number.isNaN(x[3]));
  assert.ok(Number.isNaN(x[12]));
  assert.equal(x[11], 160);
  const ramp = Float64Array.from({ length: 50 }, (_, i) => 100 + i * 2);
  assert.equal(despike(ramp, { tol: 8 }), 0);
});

test('累计距离：掉位、连续好几个的远跳都能剔掉', () => {
  // 1 秒 3 米。仿真实数据：225→22，1044→4574/4046/4585 连着几个坏点
  const n = 60;
  const sec = Float64Array.from({ length: n }, (_, i) => i);
  const d = Float64Array.from({ length: n }, (_, i) => i * 3);
  d[10] = 3; // 30 → 3
  d[20] = 600;
  d[21] = 640;
  d[22] = 1500; // 一串往前跳的
  d[40] = NaN;
  const bad = repairDistance(d, sec);
  assert.equal(bad, 4);
  for (const i of [10, 20, 21, 22, 40]) assert.ok(Number.isNaN(d[i]), `第 ${i} 点应被剔除`);
  assert.equal(d[30], 90);
});

test('落到每秒网格：短空洞插值，长空洞留空或保持', () => {
  const sec = [0, 1, 2, 5, 30, 31];
  const x = [10, 11, 12, 15, 40, 41];
  const g = toGrid(sec, x, 32, { maxGap: 10 });
  assert.equal(g[3], 13);
  assert.ok(Number.isNaN(g[10]));
  const h = toGrid(sec, x, 32, { maxGap: 10, hold: true });
  assert.equal(h[10], 15);
});

test('端到端：合成跑步 + 注入真实见过的各种损坏，清洗后距离、心率都对', () => {
  const sim = simulate([{ v: 3.3, s: 1800 }], { a: 150, b: 10, d: 2, tau: 40, hr0: 100 });
  const rand = rng(7);
  const startMs = Date.UTC(2025, 9, 13, 12, 50);
  let n = 0;
  const xml = toTcx(sim, {
    startMs,
    corrupt: (i, f) => {
      if (i < 5 || rand() > 0.02) return;
      n++;
      const kind = Math.floor(rand() * 6);
      if (kind === 0) f.hr = f.hr.slice(0, -1); // 掉一位
      else if (kind === 1) f.dist = f.dist.slice(0, -1);
      else if (kind === 2) f.lat = f.lon; // 串字段
      else if (kind === 3) f.speed = '';
      else if (kind === 4) f.time = new Date(startMs + 86400e3 * 3 + i * 1000).toISOString();
      else f.time = new Date(startMs - 3000e3).toISOString();
    },
  });
  assert.ok(n > 20, '确实注入了损坏');
  const raw = parseTcx(xml)[0];
  const c = cleanActivity(raw);
  assert.ok(c.ok);
  assert.equal(c.startMs, startMs);
  assert.ok(Math.abs(c.n - 1800) <= 1, `时长 ${c.n}`);
  const want = sim.dist[1799];
  assert.ok(Math.abs(c.dist[c.n - 1] - want) < 5, `距离 ${c.dist[c.n - 1]} vs ${want}`);
  let maxErr = 0;
  for (let i = 0; i < c.n; i++) if (Number.isFinite(c.hr[i])) maxErr = Math.max(maxErr, Math.abs(c.hr[i] - sim.hr[i]));
  assert.ok(maxErr < 4, `心率最大误差 ${maxErr}`);
  for (let i = 1; i < c.n; i++) assert.ok(c.dist[i] >= c.dist[i - 1]);
});

test('点太少的活动标记为不可用', () => {
  const sim = simulate([{ v: 3, s: 10 }]);
  const c = cleanActivity(parseTcx(toTcx(sim))[0]);
  assert.equal(c.ok, false);
});
