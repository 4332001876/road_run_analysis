// 从 TCX / GPX 文本到可分析的活动列表：认格式 → 解析 → 清洗 → 特征 → 分类。

import { sniffFormat } from './xml.js';
import { parseTcx } from './tcx.js';
import { parseGpx } from './gpx.js';
import { cleanActivity } from './clean.js';
import { addFeatures, classify } from './features.js';

/**
 * 处理一个轨迹文件的文本，返回活动数组（通常一个）。是 TCX 还是 GPX 看内容，不看文件名。每个活动：
 *   { id, file, format（'tcx' / 'gpx'）, name, ok, why, kind, kindWhy, startMs, n, ...清洗后的序列和特征 }
 * 读不了的文件返回 [{ id, file, format, ok: false, why }]；文件里个别没法分析的轨迹
 * （规划路线、没有时间的轨迹）也各占一条 ok: false，why 是给用户看的原因。
 */
export function loadActivities(file, text) {
  const format = sniffFormat(text);
  const bad = (why) => [{ id: file, file, format, ok: false, why }];
  if (!format) return bad('不是 TCX 也不是 GPX（没找到 TrainingCenterDatabase 或 gpx）');
  let raws;
  try {
    raws = format === 'gpx' ? parseGpx(text) : parseTcx(text);
  } catch (e) {
    return bad(`解析失败：${e.message}`);
  }
  if (!raws.length) return bad(format === 'gpx' ? '文件里没有轨迹（trk）' : '文件里没有活动（Activity）');
  return raws.map((raw, k) => {
    const id = raws.length > 1 ? `${file}#${k}` : file;
    const c = cleanActivity(raw);
    c.id = id;
    c.file = file;
    c.format = format;
    c.name = raw.name || '';
    if (!c.ok) return c;
    addFeatures(c);
    const cls = classify(c);
    c.kind = cls.kind;
    c.kindWhy = cls.why;
    return c;
  });
}

/** 原来只读 TCX 时的名字，scripts/ 里的检查脚本都用它；现在和 loadActivities 是同一个函数。 */
export const loadTcx = loadActivities;

// 两个活动的起止时间重合到这个程度（交集 / 并集）就是同一次跑步
const SAME_RUN_OVERLAP = 0.75;
const MAX_SPAN_MS = 36 * 3600e3;

/** 有读数的秒占记录时间的比例。 */
function coverage(a, series) {
  let rec = 0;
  let have = 0;
  for (let i = 0; i < a.n; i++) {
    if (!a.rec[i]) continue;
    rec++;
    if (Number.isFinite(series[i])) have++;
  }
  return rec ? have / rec : 0;
}

/** 同一次跑步的两份里留哪份：依次比 有心率、有手表距离、有步频、记录更长、点更多；都一样就留先读到的。 */
function richness(a) {
  return [coverage(a, a.hr) > 0.5 ? 1 : 0, a.distSource === 'device' ? 1 : 0, coverage(a, a.cad) > 0.5 ? 1 : 0, a.n, a.points || 0];
}

function richer(a, b) {
  const x = richness(a);
  const y = richness(b);
  for (let k = 0; k < x.length; k++) if (x[k] !== y[k]) return x[k] > y[k];
  return false;
}

/**
 * 找出重复的活动。同一次跑步常常被导出两遍：同一个文件传了两次，或者 TCX 和 GPX 各导了一份。
 * 两份的距离可以差出几个百分点（GPX 没有手表距离时是按坐标算的），开始时刻也可能差一点
 * （GPX 不写没定位的点，开头等卫星的那几秒就没了），所以不比距离，只看时间：
 * 一个人不可能同时跑两次，起止时间基本重合（交集 ≥ 并集的 75%）的就是同一次。
 * 返回 { acts: 去重后按开始时间排序的活动（只含 ok 的）, dupes: [{ dropped, kept }]（被去掉的和替它留下的那份） }。
 */
export function findDuplicates(acts) {
  const sorted = acts.filter((a) => a.ok).sort((x, y) => x.startMs - y.startMs);
  const end = (a) => a.startMs + (a.n - 1) * 1000;
  const groups = []; // { best, dropped: [] }，按 best 的开始时间大致有序
  for (const a of sorted) {
    let hit = null;
    for (let k = groups.length - 1; k >= 0 && !hit; k--) {
      const b = groups[k].best;
      if (a.startMs - b.startMs > MAX_SPAN_MS) break;
      const inter = Math.min(end(a), end(b)) - Math.max(a.startMs, b.startMs);
      const union = Math.max(end(a), end(b)) - Math.min(a.startMs, b.startMs);
      if (union > 0 && inter / union >= SAME_RUN_OVERLAP) hit = groups[k];
    }
    if (!hit) groups.push({ best: a, dropped: [] });
    else if (richer(a, hit.best)) {
      hit.dropped.push(hit.best);
      hit.best = a;
    } else hit.dropped.push(a);
  }
  const kept = groups.map((g) => g.best).sort((x, y) => x.startMs - y.startMs);
  const dupes = groups.flatMap((g) => g.dropped.map((dropped) => ({ dropped, kept: g.best })));
  return { acts: kept, dupes };
}

/** 同一次跑步被导出两次时只留一个（留哪个见 findDuplicates）。按开始时间排序返回。 */
export function dedupe(acts) {
  return findDuplicates(acts).acts;
}
