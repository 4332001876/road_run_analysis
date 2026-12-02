// 整体分析检查：打印时间线（各层 VDOT、几个心率下的配速、各距离预测）和标定锚点。
//   node scripts/check_analysis.mjs [hrRest=55] [hrMax=185] [slope=3000] [a=300] [walk=1]
// walk=1：再做一次严格的逐次回测（每个目标只用它之前的活动重新分析一遍，慢）
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTcx, dedupe } from '../src/core/load.js';
import { analyze, backtest } from '../src/core/analysis.js';
import { speedAtHr } from '../src/core/hrmodel.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DIR = path.join(ROOT, 'tmp', 'tcx');
const args = Object.fromEntries(process.argv.slice(2).map((s) => s.split('=')).map(([k, v]) => [k, Number(v)]));

let t0 = Date.now();
const acts = dedupe(readdirSync(DIR).filter((f) => f.endsWith('.tcx')).flatMap((f) => loadTcx(f, readFileSync(path.join(DIR, f), 'utf8'))));
console.log(`载入 ${Date.now() - t0} ms`);
t0 = Date.now();
const { slope, a: aPrior, walk, ...rest } = args;
if (slope || aPrior) rest.priorStrength = { a: aPrior || 300, slope: slope || 3000, drift: slope || 3000 };
const res = analyze(acts, rest);
console.log(`分析 ${Date.now() - t0} ms，HRmax ${res.hrMax}，HRrest ${res.hrRest}，τ ${res.tau}s，时间线 ${res.timeline.length} 点`);
const a = res.anchor;
const cs = res.timeline.filter((p) => p.cs).map((p) => `${p.day.slice(2)} CS ${Math.floor(1000 / p.cs.cs / 60)}:${String(Math.round((1000 / p.cs.cs) % 60)).padStart(2, '0')}/km D′${p.cs.dPrime.toFixed(0)}m r²${p.cs.r2.toFixed(3)}`);
console.log('临界速度（每 8 周一个）：' + cs.filter((_, i) => i % 8 === 0).join(' | '));
if (a) console.log(`标定 k=${a.k.toFixed(3)}（${a.n} 个时期）：` + a.points.map((p) => `${p.day.slice(2)} ${p.ratio.toFixed(2)}`).join(' '));
const o = res.overall;
if (o) console.log(`全部数据：a=${o.a.toFixed(1)} b=${o.b.toFixed(1)} c=[${o.c.map((x) => x.toFixed(1))}] d=${o.d.toFixed(1)} rmse=${o.rmse.toFixed(1)}`);

const pace = (v) => (v > 0 ? `${Math.floor(1000 / v / 60)}:${String(Math.round((1000 / v) % 60)).padStart(2, '0')}` : '—');
const hms = (s) => {
  if (!Number.isFinite(s)) return '—';
  s = Math.round(s);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
};
const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : '—');
for (const q of [0.25, 0.5, 0.75]) {
  const bt = backtest(res, { q });
  const errs = bt.map((b) => b.errPct);
  const mae = errs.reduce((s, x) => s + Math.abs(x), 0) / (errs.length || 1);
  const bias = errs.reduce((s, x) => s + x, 0) / (errs.length || 1);
  console.log(`\n回测 q=${q}：${bt.length} 个段落，平均绝对误差 ${mae.toFixed(1)}%，平均偏差 ${bias.toFixed(1)}%（负=预测偏快）`);
  if (q === 0.5) for (const b of bt) console.log(`  ${b.day} ${String(b.effort.m).padStart(7)}m 实际 ${hms(b.actual).padEnd(8)} 预测 ${hms(b.predicted).padEnd(8)} ${b.errPct.toFixed(1).padStart(5)}%  k=${b.k.toFixed(3)} 有氧V${f1(b.vdotAerobic)} 实测V${f1(b.vdotPerf)}`);
}
console.log('\n日期        跑 小时  心率V 有氧V 实测V 当前V | 150   160   170  | 漂移 | 周跑量 最长 | 5k     10k     半马     全马(区间)');
for (const p of res.timeline) {
  const m = p.model;
  const at = m ? [150, 160, 170].map((h) => pace(speedAtHr(m, h)).padEnd(5)).join(' ') : '—'.padEnd(17);
  const pr = p.predictions || {};
  const P = (k) => (pr[k] ? hms(pr[k].time) : '—');
  console.log(
    `${p.day} ${String(p.nRuns).padStart(2)} ${p.runHours.toFixed(1).padStart(4)}  ${f1(p.vdotHr).padStart(5)} ${f1(p.vdotAerobic).padStart(5)} ${f1(p.vdotPerf).padStart(5)} ${f1(p.vdot).padStart(5)} | ${at} | ${f1(p.drift).padStart(4)} | ${p.volume.weeklyKm.toFixed(0).padStart(4)} ${p.volume.longestKm.toFixed(0).padStart(4)} | ${P('5k').padEnd(6)} ${P('10k').padEnd(7)} ${P('hm').padEnd(8)} ${P('fm')}${pr.fm ? ` (${hms(pr.fm.lo)}~${hms(pr.fm.hi)})` : ''}${p.ok ? '' : '  ' + p.why}`,
  );
}

if (walk) {
  console.log('\n严格逐次回测（只用目标之前的活动重新分析）：');
  const errs = [];
  for (const b of backtest(res)) {
    const prior = acts.filter((x) => x.startMs < b.effort.startMs);
    const r = analyze(prior, rest);
    const p = r.timeline[r.timeline.length - 1];
    const key = { 3000: '3k', 5000: '5k', 10000: '10k', 21097.5: 'hm' }[b.effort.m];
    const pred = p && p.predictions[key];
    if (!pred) {
      console.log(`  ${b.day} ${b.effort.m}m 无预测`);
      continue;
    }
    const e = (pred.time / b.actual - 1) * 100;
    errs.push(e);
    console.log(`  ${b.day} ${String(b.effort.m).padStart(7)}m 实际 ${hms(b.actual).padEnd(8)} 预测 ${hms(pred.time).padEnd(8)} ${e.toFixed(1).padStart(5)}%  (快速回测 ${b.errPct.toFixed(1)}%)  HRmax ${r.hrMax} k=${r.anchor ? r.anchor.k.toFixed(3) : '—'}`);
  }
  console.log(`  平均绝对误差 ${(errs.reduce((s, x) => s + Math.abs(x), 0) / errs.length).toFixed(1)}%，平均偏差 ${(errs.reduce((s, x) => s + x, 0) / errs.length).toFixed(1)}%`);
}