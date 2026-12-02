// 摸底脚本：把 tmp/tcx 下每个文件的概况打成一张表，写到 tmp/explore/summary.tsv。
//   node scripts/explore.mjs
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTcx } from '../src/core/tcx.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DIR = path.join(ROOT, 'tmp', 'tcx');
const OUT = path.join(ROOT, 'tmp', 'explore');
mkdirSync(OUT, { recursive: true });

const finite = (a) => Array.from(a).filter(Number.isFinite);
const cnt = (a) => a.reduce((s, v) => s + (Number.isFinite(v) ? 1 : 0), 0);
const max = (a) => finite(a).reduce((m, v) => Math.max(m, v), -Infinity);
const min = (a) => finite(a).reduce((m, v) => Math.min(m, v), Infinity);
const mean = (a) => {
  const f = finite(a);
  return f.length ? f.reduce((s, v) => s + v, 0) / f.length : NaN;
};

const rows = [];
const t0 = Date.now();
for (const name of readdirSync(DIR).filter((f) => f.endsWith('.tcx'))) {
  const acts = parseTcx(readFileSync(path.join(DIR, name), 'utf8'));
  for (const a of acts) {
    const dts = [];
    for (let i = 1; i < a.n; i++) dts.push(a.t[i] - a.t[i - 1]);
    const dtHist = {};
    for (const d of dts) dtHist[d] = (dtHist[d] || 0) + 1;
    const top = Object.entries(dtHist).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([k, v]) => `${k}s×${v}`).join(' ');
    const dur = a.n ? a.t[a.n - 1] : 0;
    const dist = max(a.dist);
    rows.push({
      file: name.slice(0, 18),
      sport: a.sport,
      start: new Date(a.startMs + 8 * 3600e3).toISOString().slice(0, 16).replace('T', ' '),
      n: a.n,
      durMin: +(dur / 60).toFixed(1),
      lapSumMin: +(a.laps.reduce((s, l) => s + (l.totalTimeS || 0), 0) / 60).toFixed(1),
      distKm: +(dist / 1000).toFixed(2),
      lapDistKm: +(a.laps.reduce((s, l) => s + (l.distanceM || 0), 0) / 1000).toFixed(2),
      laps: a.laps.length,
      trig: [...new Set(a.laps.map((l) => l.trigger))].join('/'),
      hrN: cnt(a.hr),
      hrAvg: +mean(a.hr).toFixed(0),
      hrMax: max(a.hr),
      altN: cnt(a.alt),
      altMin: +min(a.alt).toFixed(0),
      altMax: +max(a.alt).toFixed(0),
      spdN: cnt(a.speed),
      spdMax: +max(a.speed).toFixed(2),
      cadN: cnt(a.cad),
      cadAvg: +mean(a.cad).toFixed(0),
      wattsN: cnt(a.watts),
      posN: cnt(a.lat),
      dt: top,
      maxGap: dts.length ? Math.max(...dts) : 0,
    });
  }
}
rows.sort((a, b) => (a.start < b.start ? -1 : 1));
const keys = Object.keys(rows[0]);
const tsv = [keys.join('\t'), ...rows.map((r) => keys.map((k) => r[k]).join('\t'))].join('\n');
writeFileSync(path.join(OUT, 'summary.tsv'), tsv, 'utf8');
console.log(tsv);
console.error(`\n${rows.length} 个活动，解析用时 ${Date.now() - t0} ms`);
