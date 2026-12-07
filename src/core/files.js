// 读入用户选的文件：手表导出的 zip，或者一个/多个 TCX、GPX（也可以是整个文件夹）。
// inputs 是类 File 对象：{ name, arrayBuffer() }。浏览器的 File 和 Node 的 File/Blob 都行。
//
// 按扩展名挑文件（.tcx / .gpx，zip 里的也算），按内容认格式：扩展名写错了（GPX 存成 .tcx）照样能读。
// 文本编码看字节：UTF-8 带不带 BOM 都行，UTF-16 也行（见 xml.js 的 decodeText）。

import { listZip, readZipEntry } from './zip.js';
import { decodeText } from './xml.js';
import { loadActivities, findDuplicates } from './load.js';

const isTrack = (name) => /\.(tcx|gpx)$/i.test(name);
const isZip = (name) => /\.zip$/i.test(name);
const baseName = (name) => name.split(/[\\/]/).pop();

/** 让出主线程，好让页面刷新进度。 */
const yieldNow = () => new Promise((r) => setTimeout(r, 0));

/**
 * 载入全部输入，返回：
 *   acts     已去重、按开始时间排序的活动（只含 ok 的）
 *   all      全部活动，含读不了的和重复的，原始顺序。每个都有 format：'tcx' / 'gpx'（认不出格式的是 ''）
 *   skipped  扩展名不是 .tcx / .gpx 而被跳过的文件名
 *   dupes    因为和别的活动是同一次跑步而没进 acts 的：
 *            [{ id, file, format, keptId, keptFile, keptFormat }]（kept* 是替它留下的那一份）
 * onProgress(done, total, name) 每处理一个轨迹文件调用一次。
 */
export async function loadInputs(inputs, onProgress = () => {}) {
  const jobs = []; // { name, text: () => Promise<string> }
  const skipped = [];
  for (const f of inputs) {
    if (isZip(f.name)) {
      const buf = new Uint8Array(await f.arrayBuffer());
      for (const e of listZip(buf)) {
        if (isTrack(e.name)) jobs.push({ name: baseName(e.name), text: async () => decodeText(await readZipEntry(buf, e)) });
        else skipped.push(e.name);
      }
    } else if (isTrack(f.name)) {
      jobs.push({ name: baseName(f.name), text: async () => decodeText(await f.arrayBuffer()) });
    } else skipped.push(f.name);
  }
  const all = [];
  const ids = new Set();
  for (let i = 0; i < jobs.length; i++) {
    const j = jobs[i];
    let acts;
    try {
      acts = loadActivities(j.name, await j.text());
    } catch (e) {
      acts = [{ id: j.name, file: j.name, format: '', ok: false, why: `读取失败：${e.message}` }];
    }
    all.push(...acts);
    onProgress(i + 1, jobs.length, j.name);
    if (i % 4 === 3) await yieldNow();
  }
  const { acts, dupes } = findDuplicates(all);
  return {
    acts,
    all,
    skipped,
    dupes: dupes.map(({ dropped, kept }) => ({ id: dropped.id, file: dropped.file, format: dropped.format, keptId: kept.id, keptFile: kept.file, keptFormat: kept.format })),
  };
}
