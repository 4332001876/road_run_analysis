// 逐圈比对：清洗后的距离/时长 vs. 每圈汇总里写的。
//   node scripts/check_laps.mjs 文件名前缀...
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTcx } from '../src/core/tcx.js';
import { cleanActivity } from '../src/core/clean.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DIR = path.join(ROOT, 'tmp', 'tcx');
const want = process.argv.slice(2);

for (const name of readdirSync(DIR).filter((f) => want.some((w) => f.startsWith(w)))) {
  const raw = parseTcx(readFileSync(path.join(DIR, name), 'utf8'))[0];
  const c = cleanActivity(raw);
  console.log(`\n=== ${name}`);
  let k = 0;
  for (const lap of raw.laps) {
    const L = c.laps[k++];
    if (!L) continue;
    const d = c.dist[Math.min(c.n - 1, L.endS)] - c.dist[L.startS];
    const flag = Math.abs(d - lap.distanceM) > 30 ? '  <<<' : '';
    console.log(`  lap ${String(k).padStart(2)}  写的 ${String(lap.distanceM).padStart(5)}m ${String(lap.totalTimeS).padStart(5)}s   清洗后 ${d.toFixed(0).padStart(5)}m ${String(L.endS - L.startS).padStart(5)}s${flag}`);
  }
}
