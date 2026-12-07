import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeZip } from './helpers/zip.js';
import { loadInputs } from '../src/core/files.js';
import { simulate, toTcx, toGpx } from './helpers/synth.js';

// 类 File 对象：浏览器的 File 也就是 name + arrayBuffer()
const file = (name, data) => {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);
  return { name, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
};
const utf16 = (s, bigEndian) => {
  const out = new Uint8Array(2 + s.length * 2);
  out[0] = bigEndian ? 0xfe : 0xff;
  out[1] = bigEndian ? 0xff : 0xfe;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    out[2 + i * 2 + (bigEndian ? 1 : 0)] = c & 0xff;
    out[2 + i * 2 + (bigEndian ? 0 : 1)] = c >> 8;
  }
  return out;
};
const withBom = (s) => Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(s)]);

const DAY = 86400e3;
const T0 = Date.UTC(2025, 5, 1, 12);
const SIM = simulate([{ v: 3.2, s: 1500 }], { a: 150, b: 10, tau: 40, hr0: 100 });
const tcxAt = (d) => toTcx(SIM, { startMs: T0 + d * DAY });
const gpxAt = (d, opts = {}) => toGpx(SIM, { startMs: T0 + d * DAY, flavor: 'gpxtpx', ...opts });

test('zip 里混着 .tcx 和 .gpx：都读，别的文件记到 skipped', async () => {
  const zip = makeZip([
    { name: '导出/a.tcx', data: Buffer.from(tcxAt(0)) },
    { name: '导出/b.gpx', data: Buffer.from(gpxAt(1)) },
    { name: '导出/C.GPX', data: Buffer.from(gpxAt(2, { flavor: 'gpxdata' })), store: true },
    { name: '导出/d.fit', data: Buffer.from([1, 2, 3]) },
    { name: 'readme.txt', data: Buffer.from('说明') },
  ]);
  const seen = [];
  const out = await loadInputs([file('高驰手表数据.zip', zip)], (done, total, name) => seen.push([done, total, name]));
  assert.deepEqual(out.all.map((a) => [a.id, a.format, a.ok]), [['a.tcx', 'tcx', true], ['b.gpx', 'gpx', true], ['C.GPX', 'gpx', true]]);
  assert.deepEqual(out.acts.map((a) => a.id), ['a.tcx', 'b.gpx', 'C.GPX']);
  assert.deepEqual(out.acts.map((a) => a.distSource), ['device', 'gps', 'device']);
  assert.deepEqual(out.acts.map((a) => a.kind), ['road', 'road', 'road']);
  assert.deepEqual(out.skipped, ['导出/d.fit', 'readme.txt']);
  assert.deepEqual(out.dupes, []);
  assert.deepEqual(seen, [[1, 3, 'a.tcx'], [2, 3, 'b.gpx'], [3, 3, 'C.GPX']]);
});

test('散着选的文件：.tcx、.gpx 和 zip 可以混着来，带路径的名字只留文件名', async () => {
  const zip = makeZip([{ name: 'z.gpx', data: Buffer.from(gpxAt(3)) }]);
  const out = await loadInputs([file('子文件夹/a.gpx', gpxAt(0)), file('b.tcx', tcxAt(1)), file('照片.jpg', 'x'), file('更多.zip', zip)]);
  assert.deepEqual(out.all.map((a) => a.id), ['a.gpx', 'b.tcx', 'z.gpx']);
  assert.deepEqual(out.acts.map((a) => a.format), ['gpx', 'tcx', 'gpx']);
  assert.deepEqual(out.skipped, ['照片.jpg']);
});

test('编码：UTF-8 带 BOM、UTF-16 两种字节序，散文件和 zip 里的都行', async () => {
  const zip = makeZip([
    { name: 'bom.gpx', data: withBom(gpxAt(3)) },
    { name: 'u16.tcx', data: Buffer.from(utf16(tcxAt(4), false)) },
  ]);
  const out = await loadInputs([file('bom.tcx', withBom(tcxAt(0))), file('le.gpx', utf16(gpxAt(1), false)), file('be.gpx', utf16(gpxAt(2), true)), file('包.zip', zip)]);
  assert.deepEqual(out.all.map((a) => [a.id, a.ok, a.why]), [['bom.tcx', true, undefined], ['le.gpx', true, undefined], ['be.gpx', true, undefined], ['bom.gpx', true, undefined], ['u16.tcx', true, undefined]]);
  assert.deepEqual(out.acts.map((a) => (a.startMs - T0) / DAY), [0, 1, 2, 3, 4]);
  assert.equal(out.acts[1].name, '晨跑', 'UTF-16 里的中文名字没坏');
  assert.ok(out.acts.every((a) => Math.abs(a.summary.distance - 4800) < 30));
});

test('扩展名和内容不一致：按内容来', async () => {
  const out = await loadInputs([file('a.tcx', gpxAt(0)), file('b.gpx', tcxAt(1)), file('c.gpx', '这不是轨迹文件')]);
  assert.deepEqual(out.all.map((a) => [a.id, a.format, a.ok]), [['a.tcx', 'gpx', true], ['b.gpx', 'tcx', true], ['c.gpx', '', false]]);
  assert.match(out.all[2].why, /不是 TCX 也不是 GPX/);
  assert.equal(out.acts.length, 2);
});

test('同一次跑步导出了 TCX 和 GPX 两份：只算一次，dupes 里说明去掉了谁、留了谁', async () => {
  const zip = makeZip([
    { name: '20250601.gpx', data: Buffer.from(gpxAt(0)) }, // 没有手表距离，按坐标算
    { name: '20250601.tcx', data: Buffer.from(tcxAt(0)) },
    { name: '20250603.tcx', data: Buffer.from(tcxAt(2)) },
    { name: '20250603(1).tcx', data: Buffer.from(tcxAt(2)) }, // 同一个文件传了两遍
    { name: '20250605.gpx', data: Buffer.from(gpxAt(4)) },
    { name: 'route.gpx', data: Buffer.from('<gpx version="1.1"><rte><rtept lat="1" lon="2"/></rte></gpx>') },
  ]);
  const out = await loadInputs([file('all.zip', zip)]);
  assert.equal(out.all.length, 6);
  assert.deepEqual(out.acts.map((a) => a.id), ['20250601.tcx', '20250603.tcx', '20250605.gpx']);
  assert.deepEqual(out.dupes, [
    { id: '20250601.gpx', file: '20250601.gpx', format: 'gpx', keptId: '20250601.tcx', keptFile: '20250601.tcx', keptFormat: 'tcx' },
    { id: '20250603(1).tcx', file: '20250603(1).tcx', format: 'tcx', keptId: '20250603.tcx', keptFile: '20250603.tcx', keptFormat: 'tcx' },
  ]);
  const failed = out.all.filter((a) => !a.ok);
  assert.deepEqual(failed.map((a) => a.id), ['route.gpx']);
  assert.match(failed[0].why, /规划/);
});

test('坏掉的 zip 条目只影响它自己', async () => {
  const zip = Buffer.from(makeZip([
    { name: 'good.gpx', data: Buffer.from(gpxAt(0)) },
    { name: 'broken.gpx', data: Buffer.from(gpxAt(1)) },
  ]));
  // 把第二个条目的压缩数据中间抹成 0xFF
  const at = zip.indexOf(Buffer.from('broken.gpx')) + 'broken.gpx'.length + 200;
  zip.fill(0xff, at, at + 400);
  const out = await loadInputs([file('x.zip', zip)]);
  assert.equal(out.all.length, 2);
  assert.equal(out.all[0].ok, true);
  assert.equal(out.all[1].ok, false);
  assert.ok(out.all[1].why, '要有原因');
  assert.deepEqual(out.acts.map((a) => a.id), ['good.gpx']);
});

// ---- 真实文件（只读；兄弟项目的数据不在时跳过） ----

const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'trail_run_analysis', 'data');
const REAL_GPX = path.join(DATA, '北京市_FUGA香山越野跑20261115082817(1).gpx');
const REAL_TCX = path.join(DATA, '北京市_香山FUGA_越野跑20261115082817(1).tcx');
const skip = existsSync(REAL_GPX) && existsSync(REAL_TCX) ? false : '没有 ../trail_run_analysis/data 里的真实文件';

test('真实文件：同一场比赛的 GPX 和 TCX 一起载入，只留一份', { skip }, async () => {
  const out = await loadInputs([file(path.basename(REAL_GPX), readFileSync(REAL_GPX)), file(path.basename(REAL_TCX), readFileSync(REAL_TCX))]);
  assert.equal(out.all.length, 2);
  assert.ok(out.all.every((a) => a.ok));
  assert.equal(out.acts.length, 1);
  assert.equal(out.acts[0].kind, 'trail');
  assert.equal(out.dupes.length, 1);
  assert.deepEqual([out.dupes[0].format, out.dupes[0].keptFormat], ['gpx', 'tcx']);
  assert.equal(out.dupes[0].keptId, out.acts[0].id);
});
