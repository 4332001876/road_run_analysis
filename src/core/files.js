// 读入用户选的文件：高驰导出的 zip，或者一个/多个 TCX（也可以是整个文件夹）。
// inputs 是类 File 对象：{ name, arrayBuffer() }。浏览器的 File 和 Node 的 File/Blob 都行。

import { listZip, readZipText } from './zip.js';
import { loadTcx, dedupe } from './load.js';

const isTcx = (name) => /\.tcx$/i.test(name);
const isZip = (name) => /\.zip$/i.test(name);
const baseName = (name) => name.split(/[\\/]/).pop();

/** 让出主线程，好让页面刷新进度。 */
const yieldNow = () => new Promise((r) => setTimeout(r, 0));

/**
 * 载入全部输入，返回 { acts（已去重排序）, all（含失败的，原始顺序）, skipped（非 TCX 文件名） }。
 * onProgress(done, total, name) 每处理一个 TCX 调用一次。
 */
export async function loadInputs(inputs, onProgress = () => {}) {
  const jobs = []; // { name, text: () => Promise<string> }
  const skipped = [];
  for (const f of inputs) {
    if (isZip(f.name)) {
      const buf = new Uint8Array(await f.arrayBuffer());
      for (const e of listZip(buf)) {
        if (isTcx(e.name)) jobs.push({ name: baseName(e.name), text: () => readZipText(buf, e) });
        else skipped.push(e.name);
      }
    } else if (isTcx(f.name)) {
      jobs.push({ name: baseName(f.name), text: async () => new TextDecoder('utf-8').decode(await f.arrayBuffer()) });
    } else skipped.push(f.name);
  }
  const all = [];
  for (let i = 0; i < jobs.length; i++) {
    const j = jobs[i];
    let acts;
    try {
      acts = loadTcx(j.name, await j.text());
    } catch (e) {
      acts = [{ id: j.name, file: j.name, ok: false, why: `读取失败：${e.message}` }];
    }
    all.push(...acts);
    onProgress(i + 1, jobs.length, j.name);
    if (i % 4 === 3) await yieldNow();
  }
  return { acts: dedupe(all), all, skipped };
}
