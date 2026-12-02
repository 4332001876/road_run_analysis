// 跑姿相关的摸底：TCX 里只有步频，加上速度能算步幅。看三件事：
//   1) 步频、步幅随配速怎么变   2) 各月份同配速下的步频   3) 长一点的跑步里，后段同配速的步频掉不掉
// 只读数据、只往控制台打印。
//   node scripts/check_form.mjs
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTcx, dedupe } from '../src/core/load.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DIR = path.join(ROOT, 'tmp', 'tcx');
const acts = dedupe(readdirSync(DIR).filter((f) => f.endsWith('.tcx')).flatMap((f) => loadTcx(f, readFileSync(path.join(DIR, f), 'utf8'))));
const road = acts.filter((a) => a.kind === 'road');

const pace = (v) => `${Math.floor(1000 / v / 60)}:${String(Math.round((1000 / v) % 60)).padStart(2, '0')}`;
const day = (ms) => new Date(ms + 8 * 3600e3).toISOString().slice(0, 10);
const median = (a) => {
  const s = a.filter(Number.isFinite).sort((x, y) => x - y);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN;
};
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const sd = (a) => {
  const m = mean(a);
  return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length);
};

/** 一次跑步切成 10 秒一块：平路、在跑、步频读数正常。返回 [{ t（秒）, v, spm, hr }] */
function blocks(a) {
  const out = [];
  for (let i = 0; i + 10 <= a.n; i += 10) {
    let v = 0;
    let c = 0;
    let h = 0;
    let ok = true;
    for (let k = i; k < i + 10; k++) {
      const cad = a.cad[k];
      if (!a.rec[k] || !(a.v[k] >= 2.2 && a.v[k] <= 5.8) || !(cad >= 70 && cad <= 110) || Math.abs(a.g[k]) > 0.03) {
        ok = false;
        break;
      }
      v += a.v[k];
      c += cad;
      h += a.hr[k];
    }
    if (ok) out.push({ t: i, v: v / 10, spm: (c / 10) * 2, hr: h / 10 });
  }
  return out;
}

const runs = road.map((a) => ({ a, day: day(a.startMs), b: blocks(a) })).filter((r) => r.b.length >= 30);
const all = runs.flatMap((r) => r.b);
console.log(`路跑 ${road.length} 次，可用 ${runs.length} 次，共 ${(all.length / 360).toFixed(1)} 小时的 10 秒块\n`);

console.log('1) 步频、步幅随配速');
console.log('   配速     时长(分)  步频(步/分)  步幅(m)');
for (let v0 = 2.5; v0 < 5.5; v0 += 0.25) {
  const bs = all.filter((b) => b.v >= v0 && b.v < v0 + 0.25);
  if (bs.length < 30) continue;
  const spm = median(bs.map((b) => b.spm));
  const vm = median(bs.map((b) => b.v));
  console.log(`   ${pace(v0 + 0.125).padEnd(6)} ${(bs.length / 6).toFixed(0).padStart(8)}  ${spm.toFixed(0).padStart(8)}  ${((vm * 60) / spm).toFixed(2).padStart(9)}`);
}
// 速度每快 1 m/s，步频、步幅各涨多少
{
  const n = all.length;
  const mv = mean(all.map((b) => b.v));
  const ms = mean(all.map((b) => b.spm));
  let sxy = 0;
  let sxx = 0;
  for (const b of all) (sxy += (b.v - mv) * (b.spm - ms)), (sxx += (b.v - mv) ** 2);
  const slope = sxy / sxx;
  const at = (v) => ms + slope * (v - mv);
  const share = Math.log(at(4.17) / at(2.78)) / Math.log(4.17 / 2.78);
  console.log(`   速度每快 1 m/s 步频 +${slope.toFixed(1)} 步/分；6:00→4:00 提速里，步频贡献 ${(share * 100).toFixed(0)}%，步幅贡献 ${(100 - share * 100).toFixed(0)}%（n=${n}）`);
  globalThis.SLOPE = slope;
}

console.log('\n2) 各月份同配速下的步频（中位数；括号里是分钟数）');
console.log('   月份      6:15~5:35      5:20~4:50      4:25~3:55');
const months = [...new Set(runs.map((r) => r.day.slice(0, 7)))].sort();
const bands = [
  [2.67, 2.99],
  [3.12, 3.45],
  [3.77, 4.26],
];
for (const m of months) {
  const bs = runs.filter((r) => r.day.startsWith(m)).flatMap((r) => r.b);
  const cells = bands.map(([lo, hi]) => {
    const x = bs.filter((b) => b.v >= lo && b.v < hi);
    return x.length >= 18 ? `${median(x.map((b) => b.spm)).toFixed(0)} (${(x.length / 6).toFixed(0)})`.padEnd(14) : '—'.padEnd(14);
  });
  console.log(`   ${m}   ${cells.join(' ')}`);
}

console.log('\n3) 后段步频掉不掉：≥ 50 分钟的跑步，按全局斜率把步频折到同一配速，比较前 1/3 和后 1/3');
console.log('   日期        分钟  配速   前段   后段   变化   心率变化');
const drops = [];
for (const r of runs) {
  if (r.b.length < 300) continue;
  const adj = r.b.map((b) => ({ ...b, s: b.spm - globalThis.SLOPE * (b.v - 3) }));
  const k = Math.floor(adj.length / 3);
  const first = adj.slice(0, k);
  const last = adj.slice(-k);
  const d = mean(last.map((b) => b.s)) - mean(first.map((b) => b.s));
  const dh = mean(last.map((b) => b.hr).filter(Number.isFinite)) - mean(first.map((b) => b.hr).filter(Number.isFinite));
  drops.push(d);
  console.log(`   ${r.day}  ${(r.b.length / 6).toFixed(0).padStart(4)}  ${pace(median(r.b.map((b) => b.v)))}  ${mean(first.map((b) => b.s)).toFixed(1)}  ${mean(last.map((b) => b.s)).toFixed(1)}  ${(d >= 0 ? '+' : '') + d.toFixed(1)}   ${(dh >= 0 ? '+' : '') + dh.toFixed(0)}`);
}
console.log(`   ${drops.length} 次，变化的中位数 ${median(drops).toFixed(1)} 步/分，下降超过 2 步/分的 ${drops.filter((d) => d < -2).length} 次`);

console.log('\n4) 节奏稳不稳：匀速段里 10 秒步频的波动（折到同一配速后的标准差，按月取中位数）');
for (const m of months) {
  const x = runs.filter((r) => r.day.startsWith(m) && r.b.length >= 120).map((r) => sd(r.b.map((b) => b.spm - globalThis.SLOPE * (b.v - 3))));
  if (x.length) console.log(`   ${m}  ${median(x).toFixed(1)} 步/分（${x.length} 次）`);
}
