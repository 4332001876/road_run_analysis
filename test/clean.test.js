import { test } from 'node:test';
import assert from 'node:assert/strict';
import { longestNonDecreasing, repairTimes, despike, toGrid, repairDistance, cleanActivity, haversine, gpsDistance } from '../src/core/clean.js';
import { parseTcx } from '../src/core/tcx.js';
import { parseGpx } from '../src/core/gpx.js';
import { addFeatures } from '../src/core/features.js';
import { simulate, toTcx, toGpx, rng } from './helpers/synth.js';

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

// ---- 没有手表距离时按坐标算 ----

const M = 1 / 111195; // 纬度上 1 米是多少度
/** 一路向北、每秒一个点的轨迹：speeds[i] 是第 i 秒的速度。返回 { lat, lon, sec }。 */
function northTrack(speeds) {
  const lat = [];
  let y = 0;
  for (const v of speeds) {
    y += v;
    lat.push(30 + y * M);
  }
  return { lat, lon: lat.map(() => 120), sec: lat.map((_, i) => i) };
}
const lastFinite = (x) => {
  let v = NaN;
  for (const d of x) if (Number.isFinite(d)) v = d;
  return v;
};

test('球面距离', () => {
  assert.ok(Math.abs(haversine(30, 120, 30 + 1000 * M, 120) - 1000) < 0.01);
  assert.ok(Math.abs(haversine(0, 0, 0, 1) - 111195) < 1);
  assert.ok(Math.abs(haversine(60, 0, 60, 1) - 111195 / 2) < 10, '纬度 60° 上一度经度只有一半长');
  assert.equal(haversine(30, 120, 30, 120), 0);
});

test('按坐标算距离：匀速直线，逐点都对', () => {
  const t = northTrack(new Array(600).fill(3));
  const g = gpsDistance(t.lat, t.lon, t.sec);
  assert.equal(g.bad, 0);
  assert.equal(g.fixes, 600);
  for (let i = 0; i < 600; i += 37) assert.ok(Math.abs(g.dist[i] - i * 3) < 0.01, `第 ${i} 点 ${g.dist[i]}`);
});

test('按坐标算距离：孤立的坏坐标、连着几个的坏坐标都不算进去', () => {
  const t = northTrack(new Array(600).fill(3));
  t.lat[100] = 0; // (0, 0)：没定上位时有的设备这么写
  t.lon[100] = 0;
  t.lat[200] = t.lon[200]; // 串字段，纬度 120
  t.lat[300] += 60 * M; // 掉了一位数字，偏出去 60 米
  for (let i = 400; i < 410; i++) t.lon[i] += 0.01; // 连着 10 个点飘到一公里外
  const g = gpsDistance(t.lat, t.lon, t.sec);
  const total = lastFinite(g.dist);
  assert.ok(Math.abs(total - 599 * 3) < 3, `总距离 ${total}`);
  assert.ok(g.bad >= 4, `剔掉的坏坐标 ${g.bad}`);
  for (const i of [100, 200, 300]) assert.ok(!Number.isFinite(g.dist[i]) || Math.abs(g.dist[i] - i * 3) < 1, `坏点 ${i} 不能带偏距离`);
  // 什么都不防的话，这几处会多出好几公里
  let naive = 0;
  for (let i = 1; i < 600; i++) if (Math.abs(t.lat[i]) <= 90 && Math.abs(t.lat[i - 1]) <= 90) naive += haversine(t.lat[i - 1], t.lon[i - 1], t.lat[i], t.lon[i]);
  assert.ok(naive > 599 * 3 + 2000, '对照：直接相加确实会错');
});

test('按坐标算距离：停表期间挪的位置不算，短空档照算', () => {
  // 跑 100 秒，停表 300 秒（期间走出去 200 米），再跑 100 秒
  const a = northTrack(new Array(100).fill(3));
  const b = northTrack(new Array(100).fill(3));
  const lat = [...a.lat, ...b.lat.map((v) => v + (300 + 200) * M)];
  const sec = [...a.sec, ...b.sec.map((s) => s + 400)];
  const g = gpsDistance(lat, lat.map(() => 120), sec);
  assert.ok(Math.abs(lastFinite(g.dist) - 198 * 3) < 1, `总距离 ${lastFinite(g.dist)}`);
  assert.equal(g.dist[100], g.dist[99], '恢复的那一点距离不跳');
  assert.equal(g.bad, 0, '停表不是坏坐标');
  // 只缺 6 秒（短暂丢星）：这段照算
  const c = northTrack(new Array(200).fill(3));
  const keep = c.sec.filter((s) => s < 100 || s > 105);
  const h = gpsDistance(keep.map((s) => c.lat[s]), keep.map(() => 120), keep);
  assert.ok(Math.abs(lastFinite(h.dist) - 199 * 3) < 1);
});

test('按坐标算距离：站着不动时定位慢慢飘，不攒距离', () => {
  const rand = rng(3);
  // 跑 200 秒，原地站 300 秒（位置在 2 米以内慢慢游走），再跑 200 秒
  const speeds = [...new Array(200).fill(3), ...new Array(300).fill(0), ...new Array(200).fill(3)];
  const t = northTrack(speeds);
  let dx = 0;
  let dy = 0;
  for (let i = 200; i < 500; i++) {
    dx = Math.max(-2, Math.min(2, dx + (rand() - 0.5) * 0.6));
    dy = Math.max(-2, Math.min(2, dy + (rand() - 0.5) * 0.6));
    t.lat[i] += dy * M;
    t.lon[i] += (dx * M) / Math.cos((30 * Math.PI) / 180);
  }
  let naive = 0;
  for (let i = 1; i < t.lat.length; i++) naive += haversine(t.lat[i - 1], t.lon[i - 1], t.lat[i], t.lon[i]);
  const g = gpsDistance(t.lat, t.lon, t.sec);
  const total = lastFinite(g.dist);
  assert.ok(naive - 1200 > 40, `对照：直接相加多出 ${(naive - 1200).toFixed(0)} 米`);
  assert.ok(Math.abs(total - 1200) < 10, `总距离 ${total}`);
  assert.ok(g.dist[499] - g.dist[201] < 12, `站着的 300 秒里只涨了 ${(g.dist[499] - g.dist[201]).toFixed(1)} 米`);
});

test('按坐标算距离：有记录但没定位的点（进隧道）按时间插值', () => {
  const t = northTrack(new Array(300).fill(3));
  for (let i = 100; i < 160; i++) t.lat[i] = t.lon[i] = NaN;
  const g = gpsDistance(t.lat, t.lon, t.sec);
  assert.ok(Math.abs(lastFinite(g.dist) - 299 * 3) < 1);
  assert.ok(Math.abs(g.dist[130] - 130 * 3) < 1, `隧道中间 ${g.dist[130]}`);
  assert.equal(g.fixes, 240);
});

/** 把解析结果里的手表距离抹掉（GPX 多半就是这样）。 */
const withoutDist = (raw) => ({ ...raw, dist: new Float32Array(raw.n).fill(NaN) });

test('清洗：有手表距离就用手表的，没有才用坐标；两样都没有距离是 0', () => {
  const sim = simulate([{ v: 3.3, s: 900 }]);
  const raw = parseTcx(toTcx(sim))[0];
  const dev = cleanActivity(raw);
  assert.equal(dev.distSource, 'device');
  assert.equal(dev.repairs.gps, undefined, '用手表距离时不碰坐标');
  const gps = cleanActivity(withoutDist(raw));
  assert.equal(gps.distSource, 'gps');
  assert.equal(gps.repairs.gps, 0);
  assert.ok(Math.abs(gps.dist[gps.n - 1] / dev.dist[dev.n - 1] - 1) < 0.004, `${gps.dist[gps.n - 1]} vs ${dev.dist[dev.n - 1]}`);
  for (let i = 1; i < gps.n; i++) assert.ok(gps.dist[i] >= gps.dist[i - 1]);
  // 手表距离全是 0（有的软件这么写）也算没有
  const zeros = cleanActivity({ ...raw, dist: new Float32Array(raw.n) });
  assert.equal(zeros.distSource, 'gps');
  // 只有零星几个点有手表距离：落到网格上是台阶，不用
  const sparse = Float32Array.from(raw.dist, (d, i) => (i % 100 === 0 ? d : NaN));
  assert.equal(cleanActivity({ ...raw, dist: sparse }).distSource, 'gps');
  // 个别点缺手表距离（真实文件里开头几个点、损坏的点）：还是用手表的
  const holes = Float32Array.from(raw.dist, (d, i) => (i % 10 === 0 ? NaN : d));
  assert.equal(cleanActivity({ ...raw, dist: holes }).distSource, 'device');
  // 既没有手表距离也没有坐标
  const none = cleanActivity({ ...withoutDist(raw), lat: new Float64Array(raw.n).fill(NaN), lon: new Float64Array(raw.n).fill(NaN) });
  assert.equal(none.ok, true);
  assert.equal(none.distSource, 'none');
  assert.equal(none.dist[none.n - 1], 0);
});

test('清洗：解析时标了 problem 的活动直接不可用，原因原样带出来', () => {
  const sim = simulate([{ v: 3, s: 100 }]);
  const raw = parseTcx(toTcx(sim))[0];
  const c = cleanActivity({ ...raw, problem: '这是规划好的路线' });
  assert.equal(c.ok, false);
  assert.equal(c.why, '这是规划好的路线');
});

test('清洗：按坐标算的距离遇到停表，速度不会冒出假的冲刺', () => {
  // 3 m/s 跑 10 分钟，停表 5 分钟（GPX 里就是没有点；期间往前走了 150 米），再跑 10 分钟
  const sim = simulate([{ v: 3, s: 600 }, { v: 0.5, s: 300 }, { v: 3, s: 600 }]);
  const raw = parseGpx(toGpx(sim, { flavor: 'gpxtpx', keep: (i) => i < 600 || i >= 900 }))[0];
  assert.ok(raw.dist.every(Number.isNaN));
  const c = cleanActivity(raw);
  assert.equal(c.distSource, 'gps');
  assert.equal(c.n, 1500);
  let recS = 0;
  for (let i = 0; i < c.n; i++) recS += c.rec[i];
  assert.ok(Math.abs(recS - 1200) <= 6, `记录时间 ${recS}`);
  assert.ok(Math.abs(c.dist[c.n - 1] - 3600) < 15, `距离 ${c.dist[c.n - 1]}，停表时走的 150 米不算`);
  addFeatures(c);
  let vMax = 0;
  for (let i = 0; i < c.n; i++) if (Number.isFinite(c.v[i])) vMax = Math.max(vMax, c.v[i]);
  assert.ok(vMax < 3.3, `最大速度 ${vMax}`);
});

test('清洗：几秒一个点的文件（智能记录），点之间不算停表', () => {
  const sim = simulate([{ v: 3, s: 1200 }], { a: 150, b: 10, tau: 40, hr0: 100 });
  // 点的间隔在 2~9 秒之间变
  const rand = rng(11);
  let next = 0;
  const keep = (i) => {
    if (i < next) return false;
    next = i + 2 + Math.floor(rand() * 8);
    return true;
  };
  const raw = parseGpx(toGpx(sim, { flavor: 'gpxtpx', keep }))[0];
  assert.ok(raw.n > 150 && raw.n < 400, `点数 ${raw.n}`);
  const c = cleanActivity(raw);
  assert.ok(c.ok);
  let recS = 0;
  for (let i = 0; i < c.n; i++) recS += c.rec[i];
  assert.ok(recS >= c.n - 2, `记录时间 ${recS} / ${c.n}`);
  assert.ok(Math.abs(c.dist[c.n - 1] / sim.dist[c.n - 1] - 1) < 0.005, `距离 ${c.dist[c.n - 1]}`);
  addFeatures(c);
  let bad = 0;
  for (let i = 10; i < c.n - 10; i++) if (!(Math.abs(c.v[i] - 3) < 0.2)) bad++;
  assert.equal(bad, 0, '速度全程连续');
  let hrSeconds = 0;
  for (let i = 0; i < c.n; i++) if (Number.isFinite(c.hr[i])) hrSeconds++;
  assert.ok(hrSeconds >= c.n - 2, '心率插值到每一秒');
  let cadSeconds = 0;
  for (let i = 0; i < c.n; i++) if (Number.isFinite(c.cad[i])) cadSeconds++;
  assert.ok(cadSeconds >= c.n - 2, '步频也是');
  // 每秒一个点的文件照旧：6~10 秒没有点就是停了
  const dense = cleanActivity(parseGpx(toGpx(sim, { flavor: 'gpxtpx', keep: (i) => i % 100 < 92 }))[0]);
  let denseRec = 0;
  for (let i = 0; i < dense.n; i++) denseRec += dense.rec[i];
  assert.ok(denseRec < dense.n - 30, `每秒一个点的文件里 8 秒的空档还是空档（${denseRec} / ${dense.n}）`);
});
