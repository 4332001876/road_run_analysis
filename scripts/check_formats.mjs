// 格式兼容的检查：给 tmp/tcx 里每个真实文件的解析结果、清洗结果和去重结果各打一行“指纹”。
// 改解析器前后各跑一次，两份输出应当逐字相同（只往标准输出打印，不写文件）：
//   node scripts/check_formats.mjs > tmp\formats\fingerprint_before.txt
//   node scripts/check_formats.mjs > tmp\formats\fingerprint_after.txt
//   node scripts/check_formats.mjs gps     → 另一种用法：对比“按坐标算的距离”和手表自己记的距离
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTcx } from '../src/core/tcx.js';
import { loadTcx, dedupe } from '../src/core/load.js';
import * as clean from '../src/core/clean.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DIR = path.join(ROOT, 'tmp', 'tcx');
const mode = process.argv[2] || 'fingerprint';

const hash = (arr) => createHash('sha1').update(new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength)).digest('hex').slice(0, 10);
const hashText = (s) => createHash('sha1').update(s).digest('hex').slice(0, 10);
const files = readdirSync(DIR).filter((f) => f.endsWith('.tcx')).sort();

if (mode === 'fingerprint') {
  const all = [];
  for (const f of files) {
    const text = readFileSync(path.join(DIR, f), 'utf8');
    const raws = parseTcx(text);
    raws.forEach((r, k) => {
      const cols = ['ms', 'lat', 'lon', 'alt', 'dist', 'hr', 'cad', 'speed', 'watts'].map((c) => `${c}:${hash(r[c])}`).join(' ');
      console.log(`RAW ${f}#${k} sport=${r.sport} start=${r.startMs} creator=${r.creator} n=${r.n} laps=${r.laps.length}:${hashText(JSON.stringify(r.laps))} ${cols}`);
    });
    const acts = loadTcx(f, text);
    for (const a of acts) {
      if (!a.ok) {
        console.log(`ACT ${a.id} ok=false why=${a.why}`);
        continue;
      }
      const series = ['hr', 'alt', 'cad', 'dist', 'rec', 'v', 'g', 'veq', 'altS'].map((c) => `${c}:${hash(a[c])}`).join(' ');
      console.log(
        `ACT ${a.id} kind=${a.kind} why=${a.kindWhy} sport=${a.sport} start=${a.startMs} n=${a.n} points=${a.points} gps=${a.gpsFrac} laps=${hashText(JSON.stringify(a.laps))} repairs=${JSON.stringify(a.repairs)} summary=${JSON.stringify(a.summary)} ${series}`,
      );
    }
    all.push(...acts);
  }
  const kept = dedupe(all);
  console.log(`DEDUPE ${all.length} → ${kept.length}`);
  for (const a of kept) console.log(`KEPT ${a.id}`);
} else if (mode === 'gps') {
  // 真实文件里手表距离和坐标都有，正好拿来检验“没有手表距离时按坐标算”的口径：比值应当接近 1
  if (typeof clean.gpsDistance !== 'function') throw new Error('clean.js 里还没有 gpsDistance');
  const ratios = [];
  const full = []; // 定位基本完整（≥ 90% 的点有坐标）的活动
  for (const f of files) {
    for (const raw of parseTcx(readFileSync(path.join(DIR, f), 'utf8'))) {
      const c = clean.cleanActivity(raw);
      if (!c.ok || c.gpsFrac < 0.5) continue;
      const device = c.dist[c.n - 1];
      if (!(device > 1000)) continue;
      const g = clean.cleanActivity({ ...raw, dist: new Float32Array(raw.n).fill(NaN) });
      const gps = g.dist[g.n - 1];
      ratios.push(gps / device);
      if (c.gpsFrac >= 0.9) full.push(gps / device);
      console.log(`${f.slice(0, 18)} 手表 ${(device / 1000).toFixed(2)} km  坐标 ${(gps / 1000).toFixed(2)} km  比值 ${(gps / device).toFixed(4)}  有坐标的点 ${Math.round(c.gpsFrac * 100)}%  来源 ${g.distSource}  坏坐标 ${g.repairs.gps || 0}`);
    }
  }
  const stat = (label, r) => {
    r.sort((a, b) => a - b);
    const q = (p) => r[Math.min(r.length - 1, Math.floor(p * r.length))];
    const off = r.reduce((s, x) => s + Math.abs(x - 1), 0) / r.length;
    console.log(`${label} ${r.length} 个。坐标距离 / 手表距离：最小 ${q(0).toFixed(4)}，10% ${q(0.1).toFixed(4)}，中位 ${q(0.5).toFixed(4)}，90% ${q(0.9).toFixed(4)}，最大 ${r[r.length - 1].toFixed(4)}，平均偏离 ${(off * 100).toFixed(2)}%`);
  };
  stat('有 GPS 的活动（一半以上的点有坐标）', ratios);
  stat('其中定位基本完整的（九成以上的点有坐标）', full);
} else {
  throw new Error(`不认识的用法：${mode}`);
}
