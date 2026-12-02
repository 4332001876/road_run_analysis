// 清洗效果检查：清洗后的距离、时长和每圈汇总对不对得上。写到 tmp/explore/clean.tsv。
//   node scripts/check_clean.mjs
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTcx } from '../src/core/tcx.js';
import { cleanActivity } from '../src/core/clean.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DIR = path.join(ROOT, 'tmp', 'tcx');
const OUT = path.join(ROOT, 'tmp', 'explore');
mkdirSync(OUT, { recursive: true });

const rows = [];
for (const name of readdirSync(DIR).filter((f) => f.endsWith('.tcx'))) {
  for (const raw of parseTcx(readFileSync(path.join(DIR, name), 'utf8'))) {
    const c = cleanActivity(raw);
    const lapT = raw.laps.reduce((s, l) => s + (Number.isFinite(l.totalTimeS) ? l.totalTimeS : 0), 0);
    const lapD = raw.laps.reduce((s, l) => s + (Number.isFinite(l.distanceM) ? l.distanceM : 0), 0);
    if (!c.ok) {
      rows.push({ file: name.slice(0, 18), start: '', ok: c.why });
      continue;
    }
    let recS = 0;
    for (let i = 0; i < c.n; i++) recS += c.rec[i];
    let hrN = 0;
    let hrMax = 0;
    for (let i = 0; i < c.n; i++) if (Number.isFinite(c.hr[i])) (hrN++, (hrMax = Math.max(hrMax, c.hr[i])));
    const dist = c.dist[c.n - 1];
    rows.push({
      file: name.slice(0, 18),
      start: new Date(c.startMs + 8 * 3600e3).toISOString().slice(0, 16).replace('T', ' '),
      ok: 'ok',
      sport: c.sport,
      spanMin: +(c.n / 60).toFixed(1),
      recMin: +(recS / 60).toFixed(1),
      lapMin: +(lapT / 60).toFixed(1),
      distKm: +(dist / 1000).toFixed(2),
      lapKm: +(lapD / 1000).toFixed(2),
      dErr: lapD ? +((dist / lapD - 1) * 100).toFixed(1) : '',
      gps: +c.gpsFrac.toFixed(2),
      hrMax,
      hrCov: +(hrN / c.n).toFixed(2),
      fixT: c.repairs.time,
      fixHr: c.repairs.hr,
      fixD: c.repairs.dist,
      fixAlt: c.repairs.alt,
    });
  }
}
rows.sort((a, b) => (a.start < b.start ? -1 : 1));
const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))];
const tsv = [keys.join('\t'), ...rows.map((r) => keys.map((k) => r[k] ?? '').join('\t'))].join('\n');
writeFileSync(path.join(OUT, 'clean.tsv'), tsv, 'utf8');
console.log(tsv);
