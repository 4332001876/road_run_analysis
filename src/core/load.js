// 从 TCX 文本到可分析的活动列表：解析 → 清洗 → 特征 → 分类。

import { parseTcx } from './tcx.js';
import { cleanActivity } from './clean.js';
import { addFeatures, classify } from './features.js';

/**
 * 处理一个 TCX 文件，返回活动数组（通常一个）。每个活动：
 *   { id, file, ok, why, kind, kindWhy, startMs, n, ...清洗后的序列和特征 }
 * 解析失败的文件返回 [{ ok: false, why }]。
 */
export function loadTcx(file, text) {
  let raws;
  try {
    raws = parseTcx(text);
  } catch (e) {
    return [{ id: file, file, ok: false, why: `解析失败：${e.message}` }];
  }
  if (!raws.length) return [{ id: file, file, ok: false, why: '文件里没有活动' }];
  return raws.map((raw, k) => {
    const id = raws.length > 1 ? `${file}#${k}` : file;
    const c = cleanActivity(raw);
    c.id = id;
    c.file = file;
    if (!c.ok) return c;
    addFeatures(c);
    const cls = classify(c);
    c.kind = cls.kind;
    c.kindWhy = cls.why;
    return c;
  });
}

/** 同一次跑步被导出两次（同一开始时刻、同一距离）时只留一个。按开始时间排序返回。 */
export function dedupe(acts) {
  const seen = new Map();
  for (const a of acts) {
    if (!a.ok) continue;
    const key = `${Math.round(a.startMs / 60e3)}|${Math.round(a.summary.distance / 50)}`;
    if (!seen.has(key)) seen.set(key, a);
  }
  return [...seen.values()].sort((x, y) => x.startMs - y.startMs);
}
