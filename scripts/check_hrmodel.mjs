// 心率模型检查：按时期拟合，打印参数、各心率对应配速、按（滤波后）速度分档的残差。
// 残差一定要按速度分档看：按实测心率分档会因为“回归到均值”自动出现低档负、高档正的假象。
//   node scripts/check_hrmodel.mjs [linear] [lambda=600]
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTcx, dedupe } from '../src/core/load.js';
import { runSegments, fitHrModel, speedAtHr, hrAtSpeed, simulateRun, supportedRange, KNOTS } from '../src/core/hrmodel.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DIR = path.join(ROOT, 'tmp', 'tcx');
const args = Object.fromEntries(process.argv.slice(2).map((s) => (s.includes('=') ? s.split('=') : [s, true])));
const knots = args.linear ? [] : KNOTS;
const lambda = args.lambda ? Number(args.lambda) : 600;

const acts = dedupe(readdirSync(DIR).filter((f) => f.endsWith('.tcx')).flatMap((f) => loadTcx(f, readFileSync(path.join(DIR, f), 'utf8'))));
const road = acts.filter((a) => a.kind === 'road');
console.log(`活动 ${acts.length}，路跑 ${road.length}，折点 [${knots}]，lambda ${lambda}`);

const pace = (v) => (v > 0 ? `${Math.floor(1000 / v / 60)}:${String(Math.round((1000 / v) % 60)).padStart(2, '0')}` : '—');
const day = (ms) => new Date(ms + 8 * 3600e3).toISOString().slice(0, 10);

const runs = road.map((a) => runSegments(a, a.id));
const periods = [
  ['2025-05-01', '2025-08-31'],
  ['2025-09-01', '2025-10-31'],
  ['2025-11-01', '2025-12-31'],
  ['2026-01-01', '2026-03-31'],
  ['2026-04-01', '2026-05-31'],
  ['2026-06-01', '2026-11-30'],
  ['2025-05-01', '2026-11-30'],
];
for (const [from, to] of periods) {
  const t0 = Date.now();
  const w = runs.map((r) => (day(r.startMs) >= from && day(r.startMs) <= to ? 1 : 0));
  const m = fitHrModel(runs, w, { knots, lambda });
  if (!m) {
    console.log(`${from}~${to}: 无法拟合`);
    continue;
  }
  const [lo, hi] = supportedRange(m);
  const at = [140, 150, 160, 170, 180].map((h) => `${h}:${pace(speedAtHr(m, h))}`).join('  ');
  console.log(`\n${from}~${to} 跑步${m.runs} 样本${m.samples}  τ=${m.tau}s d=${m.d.toFixed(1)}bpm/h rmse=${m.rmse.toFixed(1)}  有数据 ${pace(lo)}~${pace(hi)}  (${Date.now() - t0}ms)`);
  console.log('   心率→配速 ' + at);
  console.log('   配速→心率 ' + [2.5, 3, 3.5, 4, 4.5, 5].map((v) => `${pace(v)}:${hrAtSpeed(m, v).toFixed(0)}`).join('  '));
  const bins = {};
  runs.forEach((run, r) => {
    if (!w[r]) return;
    const sim = simulateRun(m, run);
    run.segs.forEach((s, si) => {
      for (let k = 3 * m.tau; k < s.hr.length; k++) {
        if (!Number.isFinite(s.hr[k])) continue;
        const b = (Math.floor(sim.fv[si][k] * 4) / 4).toFixed(2);
        (bins[b] ||= []).push(s.hr[k] - sim.hr[si][k]);
      }
    });
  });
  console.log(
    '   残差@速度 ' +
      Object.entries(bins)
        .sort((x, y) => x[0] - y[0])
        .filter(([, es]) => es.length >= 100)
        .map(([b, es]) => `${pace(Number(b) + 0.125)}:${(es.reduce((x, y) => x + y, 0) / es.length).toFixed(1)}(${es.length})`)
        .join(' '),
  );
}
