import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeZip } from './helpers/zip.js';
import { listZip, readZipText, readZipEntry } from '../src/core/zip.js';
import { loadTcx, dedupe } from '../src/core/load.js';
import { simulate, toTcx } from './helpers/synth.js';

test('列出并解压 deflate 和 store 两种条目，中文文件名', async () => {
  const text = 'hello 跑步 '.repeat(500);
  const zip = makeZip([
    { name: '数据/a.tcx', data: Buffer.from(text) },
    { name: 'b.txt', data: Buffer.from('plain'), store: true },
  ]);
  const list = listZip(new Uint8Array(zip));
  assert.deepEqual(list.map((e) => e.name), ['数据/a.tcx', 'b.txt']);
  assert.equal(await readZipText(zip, list[0]), text);
  assert.equal(new TextDecoder().decode(await readZipEntry(zip, list[1])), 'plain');
});

test('不是 zip 时报错', () => {
  assert.throws(() => listZip(new Uint8Array(100)), /不是 zip/);
});

test('从 zip 一路载入：解析、清洗、分类、去重', async () => {
  const sim = simulate([{ v: 3.2, s: 1500 }]);
  const tcx = Buffer.from(toTcx(sim, { startMs: Date.UTC(2025, 5, 1, 12) }));
  const zip = makeZip([
    { name: '1_a.tcx', data: tcx },
    { name: '1_b.tcx', data: tcx }, // 同一次跑步导出了两份
    { name: 'bad.tcx', data: Buffer.from('<nope/>') },
  ]);
  const acts = [];
  for (const e of listZip(zip)) acts.push(...loadTcx(e.name, await readZipText(zip, e)));
  assert.equal(acts.length, 3);
  assert.equal(acts[2].ok, false);
  const kept = dedupe(acts);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].kind, 'road');
  assert.ok(Math.abs(kept[0].summary.distance - 4800) < 5);
});
