import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseGpx } from '../src/core/gpx.js';
import { parseTcx } from '../src/core/tcx.js';
import { cleanActivity } from '../src/core/clean.js';
import { loadActivities, findDuplicates } from '../src/core/load.js';
import { simulate, toTcx, toGpx } from './helpers/synth.js';

const T0 = Date.UTC(2025, 9, 1, 0, 43, 52);
const stamp = (i) => new Date(T0 + i * 1000).toISOString().replace('.000Z', 'Z');
const gpx11 = (inner, attrs = 'version="1.1" creator="Test Watch" xmlns="http://www.topografix.com/GPX/1/1"') => `<?xml version="1.0" encoding="UTF-8"?>\n<gpx ${attrs}>${inner}</gpx>`;

test('高驰（ClueTrust gpxdata）：心率、步频、手表距离、速度', () => {
  const xml = gpx11(
    `<metadata><link href="https://www.coros.com"><text>COROS</text></link><time>${stamp(-4)}</time></metadata>
 <trk><name>北京市 越野跑</name><type>running</type><trkseg>
  <trkpt lat="39.9974999" lon="116.1878968"><ele>139</ele><time>${stamp(0)}</time><extensions><gpxdata:hr>129</gpxdata:hr><gpxdata:distance>0.00</gpxdata:distance><gpxdata:cadence>82</gpxdata:cadence></extensions></trkpt>
  <trkpt lat="39.9974946" lon="116.1878999"><ele>140</ele><time>${stamp(1)}</time><extensions><gpxdata:hr>130</gpxdata:hr><gpxdata:distance>1.50</gpxdata:distance><gpxdata:cadence>83</gpxdata:cadence><gpxdata:speed>2.717</gpxdata:speed></extensions></trkpt>
 </trkseg></trk>`,
    'xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxdata="http://www.cluetrust.com/XML/GPXDATA/1/0" creator="COROS Wearables" version="1.1"',
  );
  const acts = parseGpx(xml);
  assert.equal(acts.length, 1);
  const a = acts[0];
  assert.equal(a.format, 'gpx');
  assert.equal(a.sport, 'Running');
  assert.equal(a.creator, 'COROS Wearables');
  assert.equal(a.name, '北京市 越野跑');
  assert.equal(a.startMs, T0, '开始时刻取第一个轨迹点，不是文件头上的时间');
  assert.equal(a.n, 2);
  assert.deepEqual(Array.from(a.ms), [T0, T0 + 1000]);
  assert.deepEqual(Array.from(a.lat), [39.9974999, 39.9974946]);
  assert.deepEqual(Array.from(a.lon), [116.1878968, 116.1878999]);
  assert.deepEqual(Array.from(a.alt), [139, 140]);
  assert.deepEqual(Array.from(a.hr), [129, 130]);
  assert.deepEqual(Array.from(a.cad), [82, 83]);
  assert.deepEqual(Array.from(a.dist), [0, 1.5]);
  assert.ok(Number.isNaN(a.speed[0]));
  assert.ok(Math.abs(a.speed[1] - 2.717) < 1e-6);
  assert.ok(Number.isNaN(a.watts[0]));
  assert.equal(a.problem, '');
  assert.deepEqual([a.laps.length, a.laps[0].firstIndex, a.laps[0].count], [1, 0, 2]);
});

test('佳明 TrackPointExtension v1 / v2：gpxtpx 前缀和 ns3 前缀', () => {
  const pt = (i, pre, extra = '') =>
    `<trkpt lat="30.${i}" lon="120.${i}"><ele>5.4</ele><time>${stamp(i)}.000Z</time><extensions><${pre}:TrackPointExtension><${pre}:atemp>21.0</${pre}:atemp><${pre}:hr>${140 + i}</${pre}:hr><${pre}:cad>${85 + i}</${pre}:cad>${extra}</${pre}:TrackPointExtension></extensions></trkpt>`;
  const fix = (s) => s.replace(/Z\.000Z/g, '.000Z');
  const v1 = parseGpx(fix(gpx11(`<trk><name>Morning Run</name><type>running</type><trkseg>${pt(1, 'gpxtpx')}${pt(2, 'gpxtpx')}</trkseg></trk>`)))[0];
  assert.deepEqual(Array.from(v1.hr), [141, 142]);
  assert.deepEqual(Array.from(v1.cad), [86, 87]);
  assert.deepEqual(Array.from(v1.ms), [T0 + 1000, T0 + 2000]);
  assert.ok(Number.isNaN(v1.dist[0]), '佳明的 GPX 没有手表距离');
  const v2 = parseGpx(fix(gpx11(`<trk><type>trail_running</type><trkseg>${pt(1, 'ns3', '<ns3:speed>3.1</ns3:speed>')}${pt(2, 'ns3', '<ns3:speed>3.2</ns3:speed>')}</trkseg></trk>`)))[0];
  assert.deepEqual(Array.from(v2.hr), [141, 142]);
  assert.deepEqual(Array.from(v2.cad), [86, 87]);
  assert.ok(Math.abs(v2.speed[1] - 3.2) < 1e-6);
  assert.equal(v2.sport, 'TrailRunning', '文件明说是越野跑，记下来：分类时以它为准，不靠爬升改判');
});

test('不带前缀的扩展字段，功率，别的名字的心率和步频', () => {
  const xml = gpx11(`<trk><trkseg>
  <trkpt lat="30" lon="120"><ele>1</ele><time>${stamp(0)}</time><extensions><hr>150</hr><cad>90</cad><power>260</power></extensions></trkpt>
  <trkpt lat="30" lon="120"><time>${stamp(1)}</time><extensions><heartrate>151</heartrate><cadence>91</cadence><distance>3</distance></extensions></trkpt>
  <trkpt lat="30" lon="120"><time>${stamp(2)}</time><extensions><x:heart_rate>152</x:heart_rate><x:run_cadence>92</x:run_cadence><pwr:PowerInWatts>270</pwr:PowerInWatts></extensions></trkpt>
 </trkseg></trk>`);
  const a = parseGpx(xml)[0];
  assert.deepEqual(Array.from(a.hr), [150, 151, 152]);
  assert.deepEqual(Array.from(a.cad), [90, 91, 92]);
  assert.equal(a.watts[0], 260);
  assert.equal(a.watts[2], 270);
  assert.equal(a.dist[1], 3);
  assert.ok(Number.isNaN(a.alt[1]), '没写海拔');
  assert.equal(a.sport, '', '没有 <type> 就是“文件没说”');
});

test('GPX 1.0：字段直接写在轨迹点下面，时间在 <gpx> 下面', () => {
  const xml = `<?xml version="1.0"?>
<gpx version="1.0" creator="Old Logger" xmlns="http://www.topografix.com/GPX/1/0">
 <time>${stamp(-10)}</time>
 <trk><name>Track 1</name><number>1</number><trkseg>
  <trkpt lat="30.0001" lon="120.0001"><ele>10.5</ele><time>${stamp(0)}</time><course>12.3</course><speed>3.1</speed><hr>140</hr><cad>88</cad><fix>3d</fix><sat>9</sat></trkpt>
  <trkpt lat="30.0002" lon="120.0002"><ele>10.6</ele><time>${stamp(1)}</time><course>12.4</course><speed>3.2</speed><hr>141</hr><cad>89</cad></trkpt>
 </trkseg></trk>
</gpx>`;
  const a = parseGpx(xml)[0];
  assert.equal(a.creator, 'Old Logger');
  assert.equal(a.name, 'Track 1');
  assert.equal(a.n, 2);
  assert.deepEqual(Array.from(a.hr), [140, 141]);
  assert.deepEqual(Array.from(a.cad), [88, 89]);
  assert.ok(Math.abs(a.speed[1] - 3.2) < 1e-6);
  assert.ok(Math.abs(a.alt[0] - 10.5) < 1e-6);
  assert.equal(a.startMs, T0);
});

test('核心元素带前缀、属性用单引号、自闭合的轨迹点、注释和 CDATA', () => {
  const xml = `<?xml version='1.0' encoding='UTF-8'?>
<gpx:gpx version='1.1' creator='A &amp; B' xmlns:gpx='http://www.topografix.com/GPX/1/1'>
 <gpx:trk><gpx:name><![CDATA[河边 <5 km>]]></gpx:name><gpx:type>Running</gpx:type><gpx:trkseg>
  <gpx:trkpt lon='120.5' lat='30.5'><gpx:ele>3</gpx:ele><gpx:time>${stamp(0)}</gpx:time></gpx:trkpt>
  <!-- <gpx:trkpt lat='0' lon='0'><gpx:time>${stamp(1)}</gpx:time></gpx:trkpt> -->
  <gpx:trkpt lat='30.6' lon='120.6'/>
  <gpx:trkpt lat = "30.7" lon = "120.7" ><gpx:time>${stamp(3)}</gpx:time><gpx:ele/></gpx:trkpt>
 </gpx:trkseg></gpx:trk>
</gpx:gpx>`;
  const a = parseGpx(xml)[0];
  assert.equal(a.creator, 'A & B');
  assert.equal(a.name, '河边 <5 km>');
  assert.equal(a.sport, 'Running');
  assert.equal(a.n, 3, '注释掉的点不读，自闭合的点读');
  assert.deepEqual(Array.from(a.lat), [30.5, 30.6, 30.7]);
  assert.deepEqual(Array.from(a.lon), [120.5, 120.6, 120.7]);
  assert.ok(Number.isNaN(a.ms[1]), '自闭合的点没有时间');
  assert.deepEqual([a.ms[0], a.ms[2]], [T0, T0 + 3000]);
  assert.ok(Number.isNaN(a.alt[2]), '<ele/> 是没有读数');
});

test('一个文件几条 <trk> 各是一个活动；一条里几段 <trkseg> 接起来，每段记一圈', () => {
  const pt = (i) => `<trkpt lat="${30 + i * 1e-5}" lon="120"><time>${stamp(i)}</time></trkpt>`;
  const xml = gpx11(
    `<wpt lat="30" lon="120"><name>起点</name><time>${stamp(-500)}</time></wpt>
     <trk><name>上午</name><type>running</type><trkseg>${pt(0)}${pt(1)}${pt(2)}</trkseg><trkseg></trkseg><trkseg>${pt(100)}${pt(101)}</trkseg></trk>
     <trk><name>下午</name><type>cycling</type><trkseg>${pt(5000)}${pt(5001)}</trkseg></trk>
     <trk><name>空的</name><trkseg></trkseg></trk>`,
  );
  const acts = parseGpx(xml);
  assert.equal(acts.length, 2, '没有点的 <trk> 不算');
  const [a, b] = acts;
  assert.equal(a.name, '上午');
  assert.equal(a.n, 5);
  assert.deepEqual(Array.from(a.ms, (m) => (m - T0) / 1000), [0, 1, 2, 100, 101], '两段之间的空档原样留着，就是停表');
  assert.deepEqual(a.laps.map((l) => [l.firstIndex, l.count]), [[0, 3], [3, 2]]);
  assert.equal(a.laps[1].startMs, T0 + 100e3);
  assert.equal(b.name, '下午');
  assert.equal(b.sport, 'cycling');
  assert.equal(b.startMs, T0 + 5000e3);
  assert.equal(b.n, 2);
});

test('<link> 里的 <type> 不是运动类型', () => {
  // 取错了的话，读到的会是 text/html（link 的 MIME 类型）
  const xml = (type) => gpx11(`<trk><name>x</name><link href="http://a"><text>t</text><type>text/html</type></link><type>${type}</type><trkseg><trkpt lat="1" lon="2"><time>${stamp(0)}</time></trkpt></trkseg></trk>`);
  assert.equal(parseGpx(xml('running'))[0].sport, 'Running');
  assert.equal(parseGpx(xml('cycling'))[0].sport, 'cycling');
  // 纯数字不认是哪一家的编码，当作没写（见 sport.js）
  assert.equal(parseGpx(xml('9'))[0].sport, '');
});

test('坏的经纬度记成 NaN，点留着；截断的文件读到断的地方', () => {
  const xml = gpx11(`<trk><trkseg>
   <trkpt lat="30.1" lon="120.1"><time>${stamp(0)}</time><extensions><gpxdata:hr>140</gpxdata:hr></extensions></trkpt>
   <trkpt lat="120.1" lon="120.1"><time>${stamp(1)}</time><extensions><gpxdata:hr>141</gpxdata:hr></extensions></trkpt>
   <trkpt lat="abc" lon="120.1"><time>${stamp(2)}</time><extensions><gpxdata:hr>142</gpxdata:hr></extensions></trkpt>
   <trkpt lon="120.1"><time>${stamp(3)}</time></trkpt>
   <trkpt lat="30.2" lon="120.2"><time>${stamp(4)}</time><extensions><gpxdata:hr>144</gpxdata:hr><gpxdata:cadence>88</gpxdata:cadence></extensions></trkpt>
   <trkpt lat="30.3" lon="120.3"><time>${stamp(5)}</time><extensions><gpxdata:hr>145</gpxdata:hr><gpxdata:cadence>89</gpxdata:cadence></extensions></trkpt>`);
  const a = parseGpx(xml)[0];
  assert.equal(a.n, 6);
  assert.deepEqual(Array.from(a.lat, (v) => (Number.isNaN(v) ? null : v)), [30.1, null, null, null, 30.2, 30.3]);
  assert.deepEqual(Array.from(a.hr, (v) => (Number.isNaN(v) ? null : v)), [140, 141, 142, null, 144, 145]);
  // 断在最后一个点的心率数字后面：心率读得出来，步频没了
  const cut = parseGpx(xml.slice(0, xml.lastIndexOf('<gpxdata:hr>145') + 15))[0];
  assert.equal(cut.n, 6);
  assert.equal(cut.hr[5], 145);
  assert.ok(Number.isNaN(cut.cad[5]));
  // 断在最后一个点的属性里：这个点没有了
  assert.equal(parseGpx(xml.slice(0, xml.lastIndexOf('<trkpt') + 12))[0].n, 5);
  // 断在最后一个点的时间之前：连时间都没有，不要
  assert.equal(parseGpx(xml.slice(0, xml.lastIndexOf('<time>') + 3))[0].n, 5);
  // 开头被截掉，没有 <gpx> 也没有 <trk>
  const tail = parseGpx(xml.slice(xml.indexOf('<trkpt')));
  assert.equal(tail.length, 1);
  assert.equal(tail[0].n, 6);
});

test('没有时间的轨迹和 <rte> 路线：带着原因返回，不崩也不悄悄丢掉', () => {
  const pts = Array.from({ length: 50 }, (_, i) => `<trkpt lat="${30 + i * 1e-4}" lon="120"><ele>5</ele></trkpt>`).join('');
  const noTime = parseGpx(gpx11(`<metadata><time>${stamp(0)}</time></metadata><trk><name>别人分享的路线</name><trkseg>${pts}</trkseg></trk>`));
  assert.equal(noTime.length, 1);
  assert.match(noTime[0].problem, /没有时间/);
  assert.equal(noTime[0].n, 50);
  const c = cleanActivity(noTime[0]);
  assert.equal(c.ok, false);
  assert.match(c.why, /没有时间/);

  const sameTime = parseGpx(gpx11(`<trk><trkseg>${pts.replace(/<ele>5<\/ele>/g, `<time>${stamp(0)}</time>`)}</trkseg></trk>`));
  assert.match(sameTime[0].problem, /时间全都一样/);

  const rte = Array.from({ length: 50 }, (_, i) => `<rtept lat="${30 + i * 1e-4}" lon="120"><name>P${i}</name></rtept>`).join('');
  const route = parseGpx(gpx11(`<rte><name>规划的 10 公里</name>${rte}</rte>`));
  assert.equal(route.length, 1);
  assert.match(route[0].problem, /规划/);
  assert.equal(cleanActivity(route[0]).ok, false);
  // 既有记录又有路线：只要记录
  const both = parseGpx(gpx11(`<rte>${rte}</rte><trk><trkseg><trkpt lat="1" lon="2"><time>${stamp(0)}</time></trkpt><trkpt lat="1" lon="2"><time>${stamp(1)}</time></trkpt></trkseg></trk>`));
  assert.equal(both.length, 1);
  assert.equal(both[0].problem, '');
  // 只有航点
  assert.deepEqual(parseGpx(gpx11('<wpt lat="1" lon="2"><name>家</name></wpt>')), []);

  const viaLoader = loadActivities('route.gpx', gpx11(`<rte>${rte}</rte>`));
  assert.equal(viaLoader.length, 1);
  assert.equal(viaLoader[0].ok, false);
  assert.match(viaLoader[0].why, /规划/);
  assert.equal(viaLoader[0].format, 'gpx');
  const empty = loadActivities('wpt.gpx', gpx11('<wpt lat="1" lon="2"/>'));
  assert.equal(empty[0].ok, false);
  assert.match(empty[0].why, /没有轨迹/);
});

// ---- 同一次合成的跑步走两种格式 ----

const SIM = simulate([{ v: 3.2, s: 1500 }], { a: 150, b: 10, tau: 40, hr0: 100 });
const START = Date.UTC(2025, 5, 1, 12);

test('同一次跑步写成 TCX 和各种 GPX，解析出来的点一样', () => {
  const t = parseTcx(toTcx(SIM, { startMs: START }))[0];
  for (const flavor of ['gpxdata', 'gpxtpx', 'plain', 'gpx10']) {
    const g = parseGpx(toGpx(SIM, { startMs: START, flavor }))[0];
    assert.equal(g.n, t.n, flavor);
    assert.equal(g.sport, 'Running', flavor);
    assert.equal(g.startMs, t.startMs, flavor);
    for (const k of ['ms', 'lat', 'lon', 'alt', 'hr', 'cad']) assert.deepEqual(Array.from(g[k]), Array.from(t[k]), `${flavor} ${k}`);
    if (flavor === 'gpxdata') for (let i = 0; i < t.n; i++) assert.ok(Math.abs(g.dist[i] - t.dist[i]) <= 0.51, `手表距离 ${i}`);
    else assert.ok(g.dist.every(Number.isNaN), `${flavor} 没有手表距离`);
  }
  const bare = parseGpx(toGpx(SIM, { startMs: START, flavor: 'bare', type: null }))[0];
  assert.equal(bare.sport, '');
  assert.ok(bare.hr.every(Number.isNaN), '没有心率就是 NaN');
  assert.ok(bare.cad.every(Number.isNaN));
});

test('同一次跑步走两种格式：清洗、特征、分类的结果对得上', () => {
  const t = loadActivities('a.tcx', toTcx(SIM, { startMs: START }))[0];
  assert.equal(t.distSource, 'device');
  for (const flavor of ['gpxdata', 'gpxtpx', 'gpx10']) {
    const g = loadActivities(`a_${flavor}.gpx`, toGpx(SIM, { startMs: START, flavor }))[0];
    assert.ok(g.ok, flavor);
    assert.equal(g.format, 'gpx');
    assert.equal(g.distSource, flavor === 'gpxdata' ? 'device' : 'gps', flavor);
    assert.equal(g.startMs, t.startMs, flavor);
    assert.equal(g.n, t.n, flavor);
    assert.equal(g.kind, 'road', `${flavor} ${g.kindWhy}`);
    assert.ok(Math.abs(g.summary.distance / t.summary.distance - 1) < 0.005, `${flavor} 距离 ${g.summary.distance} vs ${t.summary.distance}`);
    assert.equal(g.summary.recS, t.summary.recS, flavor);
    assert.ok(Math.abs(g.summary.vRun - t.summary.vRun) < 0.05, `${flavor} 速度 ${g.summary.vRun} vs ${t.summary.vRun}`);
    assert.equal(g.summary.hrRun, t.summary.hrRun, flavor);
    assert.equal(g.summary.cadRun, t.summary.cadRun, flavor);
    let worst = 0;
    for (let i = 30; i < g.n - 30; i++) worst = Math.max(worst, Math.abs(g.v[i] - t.v[i]));
    assert.ok(worst < 0.25, `${flavor} 每秒速度最多差 ${worst}`);
  }
});

test('没有心率的 GPX：能读能分类，心率就是 NaN', () => {
  const g = loadActivities('bare.gpx', toGpx(SIM, { startMs: START, flavor: 'bare', type: null }))[0];
  assert.ok(g.ok);
  assert.equal(g.sport, '');
  assert.equal(g.distSource, 'gps');
  assert.ok(g.hr.every(Number.isNaN));
  assert.ok(Number.isNaN(g.summary.hrRun));
  assert.ok(Number.isNaN(g.summary.cadRun));
  assert.equal(g.kind, 'road');
  assert.ok(Math.abs(g.summary.distance - 4800) < 30, `距离 ${g.summary.distance}`);
});

test('GPX 里写的运动类型：跑步进分析，别的运动不进，没写的看数据', () => {
  const kind = (type) => loadActivities('x.gpx', toGpx(SIM, { startMs: START, type }))[0];
  for (const type of ['running', 'Running', 'Run', 'track_running', '跑步']) {
    assert.equal(kind(type).sport, 'Running', type);
    assert.equal(kind(type).kind, 'road', type);
  }
  const ride = kind('cycling');
  assert.equal(ride.kind, 'other');
  assert.match(ride.kindWhy, /cycling/);
  assert.equal(kind('hiking').kind, 'other');
  assert.equal(kind(null).kind, 'road');
});

test('GPX 里明说了越野跑、跑步机 / 室内 / 虚拟跑：以它为准，平路和模拟的 GPS 不能把它改判成路跑', () => {
  // 同一份合成数据：平路、每个点都有坐标、步频正常 —— 光看数据就是一次路跑
  const load = (type) => loadActivities('x.gpx', toGpx(SIM, { startMs: START, type }))[0];
  const plain = load('running');
  assert.equal(plain.kind, 'road');
  assert.ok(plain.summary.upPerKm < 5 && plain.summary.gpsFrac === 1, '这份数据没有爬升，GPS 齐全');

  for (const type of ['trail_running', 'TrailRun', 'Trail Running', '越野跑']) {
    const a = load(type);
    assert.ok(a.ok, type);
    assert.equal(a.sport, 'TrailRunning', type);
    assert.equal(a.kind, 'trail', `${type}：爬升 ${a.summary.upPerKm} m/km 也还是越野`);
    assert.match(a.kindWhy, /标的是越野跑/);
    // 数据本身和写 running 的那份一模一样，变的只有类型
    assert.deepEqual([a.summary.distance, a.summary.upPerKm, a.summary.gpsFrac, a.n], [plain.summary.distance, plain.summary.upPerKm, plain.summary.gpsFrac, plain.n], type);
  }
  for (const type of ['treadmill_running', 'indoor_running', 'virtual_run', 'VirtualRun', '跑步机']) {
    const a = load(type);
    assert.ok(a.ok, type);
    assert.equal(a.sport, 'IndoorRunning', type);
    assert.equal(a.kind, 'indoor', `${type}：GPS 点 ${a.summary.gpsFrac * 100}% 也还是室内`);
    assert.match(a.kindWhy, /跑步机 \/ 室内 \/ 虚拟跑/);
    assert.equal(a.summary.gpsFrac, 1, '轨迹是有的（模拟的），只是不能当真');
  }
});

test('GPX 的类型是纯数字：不认成哪一家的跑步或骑行，当作没写，交给数据', () => {
  const load = (type, sim = SIM) => loadActivities('x.gpx', toGpx(sim, { startMs: START, type }))[0];
  // 跑步的数据，不管写的是哪个数字，都按数据进路跑；sport 是空串（文件没说），不是 Running
  for (const code of ['9', '1', '37', '0']) {
    const a = load(code);
    assert.equal(a.sport, '', `${code}：不知道是谁家的编码`);
    assert.equal(a.kind, 'road', code);
  }
  // 走路的数据（1.2 m/s），写着同样的数字，照样被数据挡在外面：数字没有给它开后门
  const walk = simulate([{ v: 1.2, s: 2400 }], { noise: 1, seed: 3 });
  for (const code of ['9', '1']) {
    const a = load(code, walk);
    assert.ok(a.ok);
    assert.equal(a.sport, '');
    assert.equal(a.kind, 'other', `${code}：${a.kindWhy}`);
  }
});

// ---- 真实文件（只读；兄弟项目的数据不在时跳过） ----

const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'trail_run_analysis', 'data');
const REAL_GPX = path.join(DATA, '北京市_FUGA香山越野跑20261115082817(1).gpx');
const REAL_TCX = path.join(DATA, '北京市_香山FUGA_越野跑20261115082817(1).tcx');
const haveReal = existsSync(REAL_GPX) && existsSync(REAL_TCX);
const skip = haveReal ? false : '没有 ../trail_run_analysis/data 里的真实文件';

test('真实文件：同一场比赛的 GPX 和 TCX，两个解析器读出来对得上', { skip }, () => {
  const g = loadActivities('fuga.gpx', readFileSync(REAL_GPX, 'utf8'));
  const t = loadActivities('fuga.tcx', readFileSync(REAL_TCX, 'utf8'));
  assert.equal(g.length, 1);
  assert.equal(t.length, 1);
  const [a] = g;
  const [b] = t;
  assert.ok(a.ok && b.ok);
  assert.deepEqual([a.format, b.format], ['gpx', 'tcx']);
  assert.equal(a.name, '北京市 越野跑');
  assert.equal(a.sport, 'Running');
  assert.equal(a.startMs, Date.parse('2026-11-15T00:28:17Z'));
  assert.ok(Math.abs(a.startMs - b.startMs) <= 5000, `开始时刻差 ${(a.startMs - b.startMs) / 1000} 秒`);
  assert.ok(Math.abs(a.n - b.n) <= 5, `时长 ${a.n} vs ${b.n}`);
  assert.ok(a.n > 3.5 * 3600 && a.n < 4 * 3600);
  // 两份都带手表距离
  assert.deepEqual([a.distSource, b.distSource], ['device', 'device']);
  assert.ok(Math.abs(a.summary.distance / b.summary.distance - 1) < 0.01, `距离 ${a.summary.distance} vs ${b.summary.distance}`);
  assert.ok(Math.abs(a.summary.distance - 19226) < 50);
  assert.ok(Math.abs(a.summary.hrRun - b.summary.hrRun) <= 2, `跑动心率 ${a.summary.hrRun} vs ${b.summary.hrRun}`);
  // 逐秒比心率：两份里都有读数的秒应当几乎一样
  let both = 0;
  let off = 0;
  for (let i = 0; i < Math.min(a.n, b.n); i++) {
    if (!Number.isFinite(a.hr[i]) || !Number.isFinite(b.hr[i])) continue;
    both++;
    if (Math.abs(a.hr[i] - b.hr[i]) > 3) off++;
  }
  assert.ok(both > 10000, `两份都有心率的秒数 ${both}`);
  assert.ok(off / both < 0.01, `心率对不上的秒占 ${((off / both) * 100).toFixed(2)}%`);
  assert.ok(Math.abs(a.summary.up - b.summary.up) < 20, `爬升 ${a.summary.up} vs ${b.summary.up}`);
  assert.equal(a.summary.cadRun, b.summary.cadRun);
  // 越野赛，两份都分到越野
  assert.deepEqual([a.kind, b.kind], ['trail', 'trail']);
  // 去重只留一份，留下的是点更多的 TCX
  const d = findDuplicates([a, b]);
  assert.equal(d.acts.length, 1);
  assert.equal(d.acts[0].id, 'fuga.tcx');
  assert.deepEqual(d.dupes.map((x) => [x.dropped.id, x.kept.id]), [['fuga.gpx', 'fuga.tcx']]);
});

test('真实文件：把 GPX 的手表距离拿掉，按坐标算出来的差不了几个百分点', { skip }, () => {
  const raw = parseGpx(readFileSync(REAL_GPX, 'utf8'))[0];
  assert.ok(raw.n > 11000);
  assert.equal(raw.creator, 'COROS Wearables');
  const device = cleanActivity(raw);
  const gps = cleanActivity({ ...raw, dist: new Float32Array(raw.n).fill(NaN) });
  assert.equal(device.distSource, 'device');
  assert.equal(gps.distSource, 'gps');
  const ratio = gps.dist[gps.n - 1] / device.dist[device.n - 1];
  // 山路上手表里程比坐标连线长 2~5%（trail_run_analysis 的 README 里也是这个数）
  assert.ok(ratio > 0.94 && ratio < 1.01, `坐标距离 / 手表距离 = ${ratio.toFixed(4)}`);
  for (let i = 1; i < gps.n; i++) assert.ok(gps.dist[i] >= gps.dist[i - 1]);
});

test('真实文件：文件夹里别的轨迹文件读起来都不出错', { skip }, () => {
  const names = readdirSync(DATA).filter((f) => /\.(gpx|tcx)$/i.test(f));
  assert.ok(names.length >= 2);
  for (const f of names) {
    const acts = loadActivities(f, readFileSync(path.join(DATA, f), 'utf8'));
    assert.ok(acts.length >= 1, f);
    for (const a of acts) {
      if (a.ok) assert.ok(a.summary.distance > 0 && a.n > 0 && ['device', 'gps'].includes(a.distSource), f);
      else assert.ok(a.why, `${f} 读不了时要给出原因`);
    }
  }
});
