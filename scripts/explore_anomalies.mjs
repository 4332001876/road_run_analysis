// 摸底脚本：把各类异常点（时间跳变、离谱的速度/心率/海拔/距离）连同前后原文打出来看。
//   node scripts/explore_anomalies.mjs [每类最多几例]
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DIR = path.join(ROOT, 'tmp', 'tcx');
const OUT = path.join(ROOT, 'tmp', 'explore');
mkdirSync(OUT, { recursive: true });
const LIMIT = Number(process.argv[2] || 3);

const flat = (s) => s.replace(/\s+/g, ' ').replace(/> </g, '><').trim();
const seen = {};
const counts = {};
const lines = [];
const note = (kind, file, ctx) => {
  counts[kind] = (counts[kind] || 0) + 1;
  seen[kind] = (seen[kind] || 0) + 1;
  if (seen[kind] > LIMIT) return;
  lines.push(`\n### ${kind}  @ ${file}`);
  for (const c of ctx) lines.push('  ' + c);
};

for (const name of readdirSync(DIR).filter((f) => f.endsWith('.tcx'))) {
  const xml = readFileSync(path.join(DIR, name), 'utf8');
  const tps = xml.match(/<Trackpoint>[\s\S]*?<\/Trackpoint>/g) || [];
  let prevMs = NaN;
  let prevDist = NaN;
  for (let i = 0; i < tps.length; i++) {
    const p = tps[i];
    const ctx = () => [i - 2, i - 1, i, i + 1, i + 2].filter((k) => k >= 0 && k < tps.length).map((k) => `${k === i ? '>>' : '  '} ${flat(tps[k])}`);
    const g = (re) => {
      const m = re.exec(p);
      return m ? m[1] : undefined;
    };
    const time = g(/<Time>([^<]+)</);
    const ms = Date.parse(time);
    const hr = Number(g(/<HeartRateBpm>\s*<Value>([^<]+)</));
    const alt = Number(g(/<AltitudeMeters>([^<]+)</));
    const spd = Number(g(/<Speed>([^<]+)</));
    const dist = Number(g(/<DistanceMeters>([^<]+)</));
    const lat = Number(g(/<LatitudeDegrees>([^<]+)</));
    const lon = Number(g(/<LongitudeDegrees>([^<]+)</));
    if (Number.isFinite(prevMs) && (ms - prevMs > 3600e3 || ms - prevMs < 0)) note(ms < prevMs ? '时间倒退' : '时间跳>1h', name, ctx());
    else if (Number.isFinite(prevMs) && ms - prevMs > 5000) note('时间间隔5s~1h', name, ctx());
    if (hr > 230 || hr < 30) note('心率离谱', name, ctx());
    if (alt > 3000 || alt < -100) note('海拔离谱', name, ctx());
    if (spd > 9) note(spd > 1000 ? '速度离谱(>1000)' : '速度离谱(9~1000)', name, ctx());
    if (Number.isFinite(dist) && Number.isFinite(prevDist) && (dist - prevDist > 50 || dist < prevDist)) note(dist < prevDist ? '距离倒退' : '距离跳变>50m', name, ctx());
    if ((Number.isFinite(lat) && (lat < 3 || lat > 54)) || (Number.isFinite(lon) && (lon < 73 || lon > 136))) note('经纬度离谱', name, ctx());
    if (!/^<Trackpoint>\s*<Time>/.test(p)) note('结构异常', name, ctx());
    if (Number.isFinite(ms)) prevMs = ms;
    if (Number.isFinite(dist)) prevDist = dist;
  }
}
const head = Object.entries(counts).map(([k, v]) => `${k}: ${v}`).join('\n');
const text = head + '\n' + lines.join('\n');
writeFileSync(path.join(OUT, 'anomalies.txt'), text, 'utf8');
console.log(text);
