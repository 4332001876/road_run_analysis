// 分类检查：每个活动的分类依据和结果。写到 tmp/explore/classify.tsv。
//   node scripts/check_classify.mjs
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTcx } from '../src/core/tcx.js';
import { cleanActivity } from '../src/core/clean.js';
import { addFeatures, classify } from '../src/core/features.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DIR = path.join(ROOT, 'tmp', 'tcx');
const OUT = path.join(ROOT, 'tmp', 'explore');
mkdirSync(OUT, { recursive: true });

const pace = (v) => (v > 0 ? `${Math.floor(1000 / v / 60)}:${String(Math.round((1000 / v) % 60)).padStart(2, '0')}` : '');
const rows = [];
for (const name of readdirSync(DIR).filter((f) => f.endsWith('.tcx'))) {
  for (const raw of parseTcx(readFileSync(path.join(DIR, name), 'utf8'))) {
    const c = cleanActivity(raw);
    if (!c.ok) continue;
    addFeatures(c);
    const k = classify(c);
    const s = c.summary;
    rows.push({
      start: new Date(c.startMs + 8 * 3600e3).toISOString().slice(0, 16).replace('T', ' '),
      kind: k.kind,
      km: +(s.distance / 1000).toFixed(2),
      recMin: +(s.recS / 60).toFixed(0),
      runFrac: +(s.runS / s.recS).toFixed(2),
      upKm: +s.upPerKm.toFixed(1),
      cad: s.cadRun * s.cadScale,
      pace: pace(s.vRun),
      hr: s.hrRun,
      gps: +s.gpsFrac.toFixed(2),
      why: k.why,
      file: name.slice(0, 18),
    });
  }
}
rows.sort((a, b) => (a.start < b.start ? -1 : 1));
const keys = Object.keys(rows[0]);
const tsv = [keys.join('\t'), ...rows.map((r) => keys.map((k) => r[k]).join('\t'))].join('\n');
writeFileSync(path.join(OUT, 'classify.tsv'), tsv, 'utf8');
console.log(tsv);
const by = {};
for (const r of rows) by[r.kind] = (by[r.kind] || 0) + 1;
console.log(by);
