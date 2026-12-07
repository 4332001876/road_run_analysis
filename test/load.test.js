import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadActivities, loadTcx, dedupe, findDuplicates } from '../src/core/load.js';
import { simulate, toTcx, toGpx } from './helpers/synth.js';

const START = Date.UTC(2025, 5, 1, 12);
const SIM = simulate([{ v: 3.2, s: 1500 }], { a: 150, b: 10, tau: 40, hr0: 100 });

test('按内容认格式：扩展名写错了也照样读', () => {
  const a = loadActivities('其实是gpx.tcx', toGpx(SIM, { startMs: START }))[0];
  assert.ok(a.ok);
  assert.equal(a.format, 'gpx');
  assert.equal(a.id, '其实是gpx.tcx');
  assert.equal(a.name, '晨跑');
  const b = loadActivities('其实是tcx.gpx', toTcx(SIM, { startMs: START }))[0];
  assert.ok(b.ok);
  assert.equal(b.format, 'tcx');
  assert.equal(b.name, '');
  assert.equal(loadTcx, loadActivities, 'loadTcx 是旧名字，同一个函数');
  // Node 里用 utf8 读文件不会去掉 BOM，带着 BOM 的文本也要能读
  const c = loadActivities('bom.gpx', `\uFEFF${toGpx(SIM, { startMs: START })}`)[0];
  assert.ok(c.ok);
  assert.equal(c.startMs, START);
});

test('读不了的文件：给出看得懂的原因', () => {
  const cases = [
    ['<nope/>', /不是 TCX 也不是 GPX/, ''],
    ['', /不是 TCX 也不是 GPX/, ''],
    ['<kml xmlns="http://www.opengis.net/kml/2.2"><Document/></kml>', /不是 TCX 也不是 GPX/, ''],
    ['<TrainingCenterDatabase><Activities></Activities></TrainingCenterDatabase>', /没有活动/, 'tcx'],
    ['<TrainingCenterDatabase><Courses><Course><Name>x</Name><Track><Trackpoint><Time>2025-01-01T00:00:00Z</Time></Trackpoint></Track></Course></Courses></TrainingCenterDatabase>', /规划/, 'tcx'],
    ['<gpx version="1.1"><wpt lat="1" lon="2"/></gpx>', /没有轨迹/, 'gpx'],
    ['<gpx version="1.1"><rte><rtept lat="1" lon="2"/><rtept lat="1.1" lon="2"/></rte></gpx>', /规划/, 'gpx'],
    ['<gpx version="1.1"><trk><trkseg><trkpt lat="1" lon="2"><time>2025-01-01T00:00:00Z</time></trkpt><trkpt lat="1" lon="2"><time>2025-01-01T00:00:05Z</time></trkpt></trkseg></trk></gpx>', /轨迹点太少/, 'gpx'],
  ];
  for (const [text, why, format] of cases) {
    const acts = loadActivities('x.dat', text);
    assert.equal(acts.length, 1, text);
    assert.equal(acts[0].ok, false, text);
    assert.match(acts[0].why, why, text);
    assert.equal(acts[0].format, format, text);
    assert.equal(acts[0].id, 'x.dat');
    assert.equal(acts[0].file, 'x.dat');
  }
});

test('一个文件几个活动：各有各的 id，读不了的那个不拖累别的', () => {
  const run = toGpx(SIM, { startMs: START });
  const trk = run.slice(run.indexOf('<trk>'), run.indexOf('</trk>') + 6);
  const noTime = '<trk><name>路线</name><trkseg><trkpt lat="30" lon="120"/><trkpt lat="30.001" lon="120"/></trkseg></trk>';
  const acts = loadActivities('two.gpx', run.replace('</gpx>', `${noTime}${trk.replace(/2025-06-01/g, '2025-06-02')}</gpx>`));
  assert.deepEqual(acts.map((a) => a.id), ['two.gpx#0', 'two.gpx#1', 'two.gpx#2']);
  assert.deepEqual(acts.map((a) => a.ok), [true, false, true]);
  assert.match(acts[1].why, /没有时间/);
  assert.equal(acts[2].startMs - acts[0].startMs, 86400e3);
  assert.equal(dedupe(acts).length, 2);
});

test('去重：同一次跑步的 TCX 和 GPX（距离按坐标算，差一点）只算一次', () => {
  const tcx = loadActivities('run.tcx', toTcx(SIM, { startMs: START }))[0];
  // 坐标连起来比手表里程长 3%（真实的 GPS 和手表计步常有这点出入）
  const stretch = (i, f) => {
    f.lat = (30 + (SIM.dist[i] * 1.03) / 111000).toFixed(7);
  };
  const gpx = loadActivities('run.gpx', toGpx(SIM, { startMs: START, flavor: 'gpxtpx', corrupt: stretch }))[0];
  assert.equal(gpx.distSource, 'gps');
  assert.ok(Math.abs(gpx.summary.distance / tcx.summary.distance - 1.03) < 0.005, `距离比 ${gpx.summary.distance / tcx.summary.distance}`);
  assert.notEqual(Math.round(gpx.summary.distance / 50), Math.round(tcx.summary.distance / 50), '两份的距离确实差出了 50 米一档，老办法（开始分钟 + 距离）认不出来');
  for (const order of [[tcx, gpx], [gpx, tcx]]) {
    const { acts, dupes } = findDuplicates(order);
    assert.equal(acts.length, 1);
    assert.equal(acts[0].id, 'run.tcx', '留有手表距离的那份');
    assert.deepEqual(dupes.map((d) => [d.dropped.id, d.kept.id]), [['run.gpx', 'run.tcx']]);
    assert.deepEqual(dedupe(order).map((a) => a.id), ['run.tcx']);
  }
});

test('去重：留更全的那份——先看心率，再看手表距离，再看步频、长短', () => {
  const full = loadActivities('full.gpx', toGpx(SIM, { startMs: START, flavor: 'gpxtpx' }))[0];
  const bare = loadActivities('bare.gpx', toGpx(SIM, { startMs: START, flavor: 'bare' }))[0];
  const noHrDevice = loadActivities('nohr.tcx', toTcx(SIM, { startMs: START }).replace(/<HeartRateBpm><Value>\d+<\/Value><\/HeartRateBpm>/g, ''))[0];
  assert.ok(noHrDevice.hr.every(Number.isNaN));
  assert.equal(noHrDevice.distSource, 'device');
  // 有心率（距离按坐标算）胜过 没心率（有手表距离）
  assert.equal(findDuplicates([noHrDevice, full]).acts[0].id, 'full.gpx');
  assert.equal(findDuplicates([bare, noHrDevice]).acts[0].id, 'nohr.tcx');
  assert.equal(findDuplicates([bare, full, noHrDevice]).acts[0].id, 'full.gpx');
  assert.equal(findDuplicates([bare, full, noHrDevice]).dupes.length, 2);
  // 一模一样的两份：留先读到的
  const again = loadActivities('full_copy.gpx', toGpx(SIM, { startMs: START, flavor: 'gpxtpx' }))[0];
  assert.equal(findDuplicates([full, again]).acts[0].id, 'full.gpx');
  assert.equal(findDuplicates([again, full]).acts[0].id, 'full_copy.gpx');
  // 其中一份是截断的（只有前 85%）：还是同一次，留长的
  const cut = loadActivities('cut.gpx', toGpx(SIM, { startMs: START, flavor: 'gpxtpx', keep: (i) => i < 1275 }))[0];
  assert.equal(findDuplicates([cut, full]).acts[0].id, 'full.gpx');
});

test('去重：开头少了一段（GPX 不写没定位的点）也认得出；真的是两次跑步不会被合并', () => {
  const tcx = loadActivities('run.tcx', toTcx(SIM, { startMs: START }))[0];
  // GPX 从第 90 秒才有点
  const late = loadActivities('late.gpx', toGpx(SIM, { startMs: START, flavor: 'gpxtpx', keep: (i) => i >= 90 }))[0];
  assert.equal(late.startMs, START + 90e3);
  assert.equal(findDuplicates([tcx, late]).acts.length, 1);
  // 同一天上午、下午各一次，距离时长一模一样
  const pm = loadActivities('pm.tcx', toTcx(SIM, { startMs: START + 6 * 3600e3 }))[0];
  // 紧接着的第二次（前一次结束后马上开始）
  const next = loadActivities('next.tcx', toTcx(SIM, { startMs: START + 1500e3 }))[0];
  // 前一次跑到一半时开始记的另一段（两块表先后按了开始，只重合一半）
  const half = loadActivities('half.tcx', toTcx(SIM, { startMs: START + 750e3 }))[0];
  const { acts, dupes } = findDuplicates([pm, half, next, tcx]);
  assert.deepEqual(acts.map((a) => a.id), ['run.tcx', 'half.tcx', 'next.tcx', 'pm.tcx'], '按开始时间排序');
  assert.deepEqual(dupes, []);
});

test('去重：读不了的活动不参与，也不出现在结果里', () => {
  const ok = loadActivities('a.tcx', toTcx(SIM, { startMs: START }))[0];
  const bad = loadActivities('b.tcx', '<nope/>')[0];
  const { acts, dupes } = findDuplicates([bad, ok, bad]);
  assert.deepEqual(acts.map((a) => a.id), ['a.tcx']);
  assert.deepEqual(dupes, []);
  assert.deepEqual(findDuplicates([]), { acts: [], dupes: [] });
});
