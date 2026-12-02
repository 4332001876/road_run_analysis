// 短距离最佳段落是不是真的：列出各距离前几名，看窗口里有没有“1 秒前进超过 8 米”或停表的秒。
//   node scripts/check_short_efforts.mjs
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTcx, dedupe } from '../src/core/load.js';
import { bestEfforts } from '../src/core/perf.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DIR = path.join(ROOT, 'tmp', 'tcx');
const acts = dedupe(readdirSync(DIR).filter((f) => f.endsWith('.tcx')).flatMap((f) => loadTcx(f, readFileSync(path.join(DIR, f), 'utf8'))));
const road = acts.filter((a) => a.kind === 'road');
const day = (ms) => new Date(ms + 8 * 3600e3).toISOString().slice(0, 10);
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

const rows = [];
for (const a of road) {
  for (const b of bestEfforts(a).byDistance) {
    if (b.m > 3000) continue;
    let maxStep = 0;
    let off = 0;
    let stepAt = -1;
    for (let i = b.startS + 1; i <= b.endS; i++) {
      const d = a.dist[i] - a.dist[i - 1];
      if (d > maxStep) (maxStep = d), (stepAt = i);
      if (!a.rec[i]) off++;
    }
    rows.push({ m: b.m, t: b.timeS, day: day(a.startMs), file: a.file.slice(0, 18), maxStep, off, stepAt, startS: b.startS, endS: b.endS });
  }
}
for (const m of [400, 800, 1000, 1500, 2000, 3000]) {
  console.log(`\n${m} m`);
  for (const r of rows.filter((x) => x.m === m).sort((x, y) => x.t - y.t).slice(0, 6)) {
    console.log(`  ${r.day} ${mmss(r.t).padStart(6)}  窗口 ${r.startS}~${r.endS}s  最大单秒 ${r.maxStep.toFixed(0)} m@${r.stepAt}  停表 ${r.off}s  ${r.file}${r.maxStep > 8 || r.off ? '   <<< 可疑' : ''}`);
  }
}
let n = 0;
for (const a of road) {
  for (let i = 1; i < a.n; i++) if (a.dist[i] - a.dist[i - 1] > 8) n++;
}
console.log(`\n全部路跑里单秒前进 > 8 m 的秒数：${n}`);
