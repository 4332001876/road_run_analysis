// 最佳段落检查：每次路跑的最快 1k/3k/5k/10k 和段落心率，各次跑步的心率峰值。
//   node scripts/check_efforts.mjs
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTcx, dedupe } from '../src/core/load.js';
import { bestEfforts, vdotFromRace } from '../src/core/perf.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DIR = path.join(ROOT, 'tmp', 'tcx');
const acts = dedupe(readdirSync(DIR).filter((f) => f.endsWith('.tcx')).flatMap((f) => loadTcx(f, readFileSync(path.join(DIR, f), 'utf8'))));
const road = acts.filter((a) => a.kind === 'road');

const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const day = (ms) => new Date(ms + 8 * 3600e3).toISOString().slice(0, 10);

/** 30 秒滑动平均心率的最大值 */
function peakHr(c, win = 30) {
  let best = 0;
  let s = 0;
  let n = 0;
  const q = [];
  for (let i = 0; i < c.n; i++) {
    const h = c.hr[i];
    q.push(h);
    if (Number.isFinite(h)) (s += h), n++;
    if (q.length > win) {
      const o = q.shift();
      if (Number.isFinite(o)) (s -= o), n--;
    }
    if (n >= win * 0.8) best = Math.max(best, s / n);
  }
  return best;
}

console.log('日期        距离   峰值HR(30s)  1k            3k            5k            10k');
for (const a of road) {
  const e = bestEfforts(a);
  const cell = (m) => {
    const x = e.byDistance.find((b) => b.m === m);
    return x ? `${mmss(x.timeS)} ${Math.round(x.avgHr)}/${Math.round(x.lastHr)} V${vdotFromRace(m, x.timeS).toFixed(0)}`.padEnd(18) : ''.padEnd(18);
  };
  console.log(`${day(a.startMs)}  ${(a.summary.distance / 1000).toFixed(1).padStart(5)}  ${peakHr(a).toFixed(0).padStart(4)}   ${cell(1000)}${cell(3000)}${cell(5000)}${cell(10000)}`);
}
const peaks = road.map((a) => [day(a.startMs), peakHr(a)]).sort((x, y) => y[1] - x[1]);
console.log('\n30 秒心率峰值前 10：', peaks.slice(0, 10).map(([d, p]) => `${d}:${p.toFixed(0)}`).join(' '));
