// 清洗后距离仍然对不上的活动：列出每秒前进超过 12 米的地方，连同前后原始点。
//   node scripts/check_dist.mjs 文件名前缀...
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTcx } from '../src/core/tcx.js';
import { cleanActivity, repairTimes } from '../src/core/clean.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DIR = path.join(ROOT, 'tmp', 'tcx');
const want = process.argv.slice(2);

for (const name of readdirSync(DIR).filter((f) => want.some((w) => f.startsWith(w)))) {
  const raw = parseTcx(readFileSync(path.join(DIR, name), 'utf8'))[0];
  const c = cleanActivity(raw);
  const { sec } = repairTimes(raw.ms);
  console.log(`\n=== ${name}  laps: ${raw.laps.map((l) => `${l.distanceM}m/${l.totalTimeS}s`).join(' ')}`);
  let shown = 0;
  for (let s = 1; s < c.n && shown < 6; s++) {
    const d = c.dist[s] - c.dist[s - 1];
    if (d <= 12) continue;
    shown++;
    console.log(`  @${s}s  +${d.toFixed(0)}m  (dist ${c.dist[s - 1].toFixed(0)} → ${c.dist[s].toFixed(0)})`);
    let i0 = 0;
    while (i0 < raw.n && sec[i0] < s - 4) i0++;
    for (let i = i0; i < raw.n && sec[i] <= s + 4; i++) {
      console.log(`     ${sec[i].toFixed(0).padStart(6)}s raw t=${new Date(raw.ms[i]).toISOString().slice(5, 19)} d=${raw.dist[i]} hr=${raw.hr[i]} v=${raw.speed[i]} lat=${raw.lat[i]}`);
    }
  }
}
