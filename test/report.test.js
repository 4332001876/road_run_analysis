import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../src/core/analysis.js';
import { buildReport, defaultPeriods, hrPaceRow, runDetail, latestPoint } from '../src/core/report.js';
import { addFeatures, classify } from '../src/core/features.js';
import { simulate, cleanedActivity, plans } from './helpers/synth.js';
import { pace, duration, effortName, fixed } from '../src/core/format.js';

const DAY = 86400e3;

function acts(weeks = 12) {
  const out = [];
  const t0 = Date.UTC(2025, 0, 6, 12);
  for (let w = 0; w < weeks; w++) {
    [plans.easy(50, 2.9), plans.tempo(3.9), plans.intervals(5, 4.5), w % 4 === 3 ? plans.race5k(4.3) : plans.long(80, 3.0)].forEach((plan, i) => {
      const c = addFeatures(cleanedActivity(simulate(plan, { a: 152 - w * 0.3, noise: 2, seed: w * 7 + i }), { id: `w${w}r${i}`, startMs: t0 + (w * 7 + i * 2) * DAY }));
      c.kind = classify(c).kind;
      out.push(c);
    });
  }
  out.push({ id: 'broken.tcx', file: 'broken.tcx', ok: false, why: '解析失败' });
  return out;
}

test('格式化', () => {
  assert.equal(pace(1000 / 245), '4:05');
  assert.equal(pace(NaN), '—');
  assert.equal(duration(3725.4), '1:02:05');
  assert.equal(duration(65), '1:05');
  assert.equal(effortName(21097.5), '半马');
  assert.equal(effortName(800), '800 m');
  assert.equal(fixed(NaN), '—');
});

test('默认对比时期：间隔够大，最后一个总在里面', () => {
  const tl = Array.from({ length: 30 }, (_, i) => ({ endMs: i * 7 * DAY, ok: true, nRuns: 8, runHours: 6 }));
  const sel = defaultPeriods(tl);
  assert.equal(sel[sel.length - 1], 29);
  for (let i = 1; i < sel.length; i++) assert.ok(sel[i] - sel[i - 1] >= 4);
  assert.ok(sel.length <= 5);
  assert.deepEqual(defaultPeriods([{ ok: false }]), []);
});

test('报告：概况、对比时期、心率配速表、活动列表、单次检查', () => {
  const all = acts();
  const res = analyze(all.filter((a) => a.ok), { hrMax: 192, hrRest: 55 });
  const rep = buildReport(all, res);
  assert.equal(rep.overview.total, all.length);
  assert.equal(rep.overview.failed, 1);
  assert.equal(rep.overview.byKind.road, 48);
  assert.equal(rep.latestIndex, latestPoint(res.timeline));
  assert.ok(rep.periods.length >= 1);
  const p = rep.periods[rep.periods.length - 1];
  const inRange = p.rows.filter((r) => r.inRange);
  assert.ok(inRange.length >= 4, '至少有几档心率在数据范围内');
  for (let i = 1; i < inRange.length; i++) assert.ok(inRange[i].v > inRange[i - 1].v, '心率越高配速越快');
  // 跑了一小时后同心率更慢（漂移为正）
  const late = hrPaceRow(res.timeline[rep.latestIndex].model, 1);
  const r160 = p.rows.find((r) => r.hr === 160);
  const l160 = late.find((r) => r.hr === 160);
  assert.ok(l160.v < r160.v);
  assert.ok(rep.pbs.find((b) => b.m === 5000));
  assert.equal(rep.activities.length, all.length);
  assert.equal(rep.activities.at(-1).ok, false);
  // 活动列表带着文件格式和距离的来历（按坐标算的距离页面上可以标出来）
  const tagged = buildReport([{ ...all[0], format: 'gpx', distSource: 'gps' }, { ...all.at(-1), format: 'tcx' }], res).activities;
  assert.deepEqual([tagged[0].format, tagged[0].distSource], ['gpx', 'gps']);
  assert.deepEqual([tagged[1].ok, tagged[1].format], [false, 'tcx']);
  assert.deepEqual([rep.activities[0].format, rep.activities[0].distSource], ['', 'device'], '没标的按手表距离算');
  const road = res.roads[10];
  const d = runDetail(res, road);
  let se = 0;
  let n = 0;
  for (let i = 0; i < d.n; i++) if (Number.isFinite(d.model[i])) (se += (d.model[i] - d.hr[i]) ** 2), n++;
  assert.ok(n > road.n * 0.8);
  assert.ok(Math.sqrt(se / n) < 4, `单次检查 rmse ${Math.sqrt(se / n)}`);
});

test('报告可以指定对比时期', () => {
  const all = acts(8);
  const res = analyze(all.filter((a) => a.ok), { hrMax: 192 });
  const ok = res.timeline.map((p, i) => [p, i]).filter(([p]) => p.ok).map(([, i]) => i);
  const rep = buildReport(all, res, { selected: [ok[0], ok.at(-1)] });
  assert.deepEqual(rep.periods.map((p) => p.index), [ok[0], ok.at(-1)]);
});
