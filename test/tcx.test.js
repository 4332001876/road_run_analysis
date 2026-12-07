import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTcx } from '../src/core/tcx.js';
import { simulate, toTcx } from './helpers/synth.js';

const TP = (t, extra) => `<Trackpoint><Time>${t}</Time>${extra}</Trackpoint>`;

const SAMPLE = `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2">
 <Activities>
  <Activity Sport="Running">
   <Id>2025-10-01T00:43:52Z</Id>
   <Lap StartTime="2025-10-01T00:43:52Z">
    <TotalTimeSeconds>584</TotalTimeSeconds>
    <DistanceMeters>1000</DistanceMeters>
    <MaximumHeartRateBpm><Value>157</Value></MaximumHeartRateBpm>
    <AverageHeartRateBpm><Value>129</Value></AverageHeartRateBpm>
    <Intensity>Active</Intensity>
    <TriggerMethod>Manual</TriggerMethod>
    <Track>
     ${TP('2025-10-01T00:43:52Z', '<DistanceMeters>0</DistanceMeters>')}
     ${TP('2025-10-01T00:43:53Z', '<Position><LatitudeDegrees>30.00</LatitudeDegrees><LongitudeDegrees>120.00</LongitudeDegrees></Position><AltitudeMeters>490</AltitudeMeters><DistanceMeters>3</DistanceMeters><HeartRateBpm><Value>91</Value></HeartRateBpm><Cadence>75</Cadence><Extensions><Speed>3.960000</Speed></Extensions>')}
     ${TP('2025-10-01T00:43:54Z', '<Position><LatitudeDegrees>30.00</LatitudeDegrees><LongitudeDegrees></LongitudeDegrees></Position><DistanceMeters>6</DistanceMeters><HeartRateBpm><Value>92</Value></HeartRateBpm><Extensions><ns3:TPX><ns3:Speed></ns3:Speed><ns3:RunCadence>80</ns3:RunCadence></ns3:TPX></Extensions>')}
     ${TP('garbage', '<DistanceMeters>9</DistanceMeters>')}
    </Track>
   </Lap>
   <Creator><Name>COROS Wearables</Name></Creator>
  </Activity>
  <Activity Sport="Biking">
   <Id>2025-10-02T00:00:00Z</Id>
   <Lap StartTime="2025-10-02T00:00:00Z"><TotalTimeSeconds>1</TotalTimeSeconds><Track>${TP('2025-10-02T00:00:00Z', '<HeartRateBpm><Value>100</Value></HeartRateBpm>')}</Track></Lap>
  </Activity>
 </Activities>
</TrainingCenterDatabase>`;

test('解析活动、圈和轨迹点的各个字段', () => {
  const acts = parseTcx(SAMPLE);
  assert.equal(acts.length, 2);
  const a = acts[0];
  assert.equal(a.sport, 'Running');
  assert.equal(a.creator, 'COROS Wearables');
  assert.equal(a.startMs, Date.parse('2025-10-01T00:43:52Z'));
  assert.equal(a.n, 4);
  assert.equal(a.laps.length, 1);
  assert.deepEqual([a.laps[0].totalTimeS, a.laps[0].distanceM, a.laps[0].avgHr, a.laps[0].maxHr], [584, 1000, 129, 157]);
  assert.equal(a.laps[0].firstIndex, 0);
  assert.equal(a.laps[0].count, 4);
  assert.equal(a.ms[1] - a.ms[0], 1000);
  assert.equal(a.alt[1], 490);
  assert.equal(a.hr[1], 91);
  assert.equal(a.cad[1], 75);
  assert.ok(Math.abs(a.speed[1] - 3.96) < 1e-6);
  assert.equal(acts[1].sport, 'Biking');
});

test('空标签和缺失字段是 NaN，不是 0', () => {
  const a = parseTcx(SAMPLE)[0];
  assert.ok(Number.isNaN(a.lon[2]), '空的经度');
  assert.ok(Number.isNaN(a.speed[2]), '空的速度');
  assert.ok(Number.isNaN(a.hr[0]), '没有心率');
  assert.ok(Number.isNaN(a.alt[0]));
  assert.equal(a.cad[2], 80, '扩展里的 RunCadence 优先');
});

test('时间戳坏掉的点保留下来，时刻记成 NaN', () => {
  const a = parseTcx(SAMPLE)[0];
  assert.ok(Number.isNaN(a.ms[3]));
  assert.equal(a.dist[3], 9);
});

test('没有活动的文本返回空数组', () => {
  assert.deepEqual(parseTcx('<TrainingCenterDatabase></TrainingCenterDatabase>'), []);
});

// ---- 各家的写法 ----

const T0 = Date.UTC(2025, 9, 1, 0, 43, 52);
const stamp = (i) => new Date(T0 + i * 1000).toISOString().replace('.000Z', 'Z');
const wrap = (inner, root = 'xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"') => `<?xml version="1.0" encoding="UTF-8"?>\n<TrainingCenterDatabase ${root}><Activities>${inner}</Activities></TrainingCenterDatabase>`;

test('佳明的写法：TPX 扩展里的 Speed 和 RunCadence，元素上带 xsi:type，一圈里几个 Track', () => {
  const tp = (i, hr) =>
    `<Trackpoint><Time>${stamp(i)}</Time><Position><LatitudeDegrees>30.1</LatitudeDegrees><LongitudeDegrees>120.2</LongitudeDegrees></Position><AltitudeMeters>12.4</AltitudeMeters><DistanceMeters>${i * 3}.5</DistanceMeters>` +
    `<HeartRateBpm xsi:type="HeartRateInBeatsPerMinute_t"><Value>${hr}</Value></HeartRateBpm><SensorState>Absent</SensorState>` +
    `<Extensions><ns3:TPX CadenceSensor="Footpod"><ns3:Speed>3.25</ns3:Speed><ns3:RunCadence>86</ns3:RunCadence><ns3:Watts>250</ns3:Watts></ns3:TPX></Extensions></Trackpoint>`;
  const xml = wrap(
    `<Activity Sport="Running"><Id>${stamp(0)}</Id><Lap StartTime="${stamp(0)}"><TotalTimeSeconds>3.0</TotalTimeSeconds><DistanceMeters>9.5</DistanceMeters><MaximumSpeed>3.4</MaximumSpeed><Calories>1</Calories>` +
      `<AverageHeartRateBpm xsi:type="HeartRateInBeatsPerMinute_t"><Value>141</Value></AverageHeartRateBpm><MaximumHeartRateBpm xsi:type="HeartRateInBeatsPerMinute_t"><Value>143</Value></MaximumHeartRateBpm>` +
      `<Intensity>Active</Intensity><TriggerMethod>Distance</TriggerMethod><Track>${tp(0, 140)}${tp(1, 141)}</Track><Track>${tp(2, 143)}</Track>` +
      `<Extensions><ns3:LX><ns3:AvgSpeed>3.2</ns3:AvgSpeed><ns3:AvgRunCadence>85</ns3:AvgRunCadence></ns3:LX></Extensions></Lap>` +
      `<Creator xsi:type="Device_t"><Name>Forerunner 245 &amp; HRM</Name><UnitId>1</UnitId></Creator></Activity>`,
    'xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"',
  );
  const a = parseTcx(xml)[0];
  assert.equal(a.n, 3, '两个 Track 里的点都要');
  assert.equal(a.format, 'tcx');
  assert.equal(a.creator, 'Forerunner 245 & HRM');
  assert.deepEqual(Array.from(a.hr), [140, 141, 143]);
  assert.deepEqual(Array.from(a.cad), [86, 86, 86]);
  assert.deepEqual(Array.from(a.speed), [3.25, 3.25, 3.25]);
  assert.deepEqual(Array.from(a.watts), [250, 250, 250]);
  assert.deepEqual(Array.from(a.dist), [0.5, 3.5, 6.5]);
  assert.ok(Math.abs(a.alt[0] - 12.4) < 1e-5);
  const lap = a.laps[0];
  assert.deepEqual([lap.totalTimeS, lap.distanceM, lap.avgHr, lap.maxHr, lap.calories, lap.trigger, lap.count], [3, 9.5, 141, 143, 1, 'Distance', 3]);
  assert.equal(lap.startMs, T0);
});

test('元素带命名空间前缀、属性用单引号、有注释和 CDATA、空元素自闭合', () => {
  const xml = `<?xml version='1.0' encoding='UTF-8'?>
<!-- 由某某 App 导出 -->
<tcx:TrainingCenterDatabase xmlns:tcx='http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2' xmlns:ax='http://www.garmin.com/xmlschemas/ActivityExtension/v2'>
 <tcx:Activities>
  <tcx:Activity Sport = 'Running'>
   <tcx:Id>${stamp(0)}</tcx:Id>
   <tcx:Lap StartTime='${stamp(0)}'>
    <tcx:TotalTimeSeconds>2</tcx:TotalTimeSeconds>
    <tcx:Track>
     <tcx:Trackpoint><tcx:Time>${stamp(0)}</tcx:Time><tcx:DistanceMeters>0</tcx:DistanceMeters><tcx:HeartRateBpm><tcx:Value>120</tcx:Value></tcx:HeartRateBpm><tcx:Cadence/></tcx:Trackpoint>
     <!-- <tcx:Trackpoint><tcx:Time>${stamp(1)}</tcx:Time><tcx:DistanceMeters>999</tcx:DistanceMeters></tcx:Trackpoint> -->
     <tcx:Trackpoint><tcx:Time><![CDATA[${stamp(2)}]]></tcx:Time><tcx:Position><tcx:LatitudeDegrees>30.5</tcx:LatitudeDegrees><tcx:LongitudeDegrees>120.5</tcx:LongitudeDegrees></tcx:Position>
      <tcx:DistanceMeters>6</tcx:DistanceMeters><tcx:HeartRateBpm><tcx:Value>121</tcx:Value></tcx:HeartRateBpm><tcx:Cadence>84</tcx:Cadence>
      <tcx:Extensions><ax:TPX><ax:Speed>3.0</ax:Speed></ax:TPX></tcx:Extensions></tcx:Trackpoint>
    </tcx:Track>
   </tcx:Lap>
   <tcx:Creator><tcx:Name><![CDATA[A&B <Watch>]]></tcx:Name></tcx:Creator>
  </tcx:Activity>
 </tcx:Activities>
</tcx:TrainingCenterDatabase>`;
  const acts = parseTcx(xml);
  assert.equal(acts.length, 1);
  const a = acts[0];
  assert.equal(a.sport, 'Running');
  assert.equal(a.startMs, T0);
  assert.equal(a.creator, 'A&B <Watch>');
  assert.equal(a.n, 2, '注释掉的轨迹点不读');
  assert.deepEqual(Array.from(a.ms), [T0, T0 + 2000]);
  assert.deepEqual(Array.from(a.dist), [0, 6]);
  assert.deepEqual(Array.from(a.hr), [120, 121]);
  assert.ok(Number.isNaN(a.cad[0]), '<Cadence/> 是没有读数');
  assert.equal(a.cad[1], 84);
  assert.equal(a.speed[1], 3);
  assert.equal(a.lat[1], 30.5);
  assert.equal(a.laps.length, 1);
  assert.equal(a.laps[0].startMs, T0);
  assert.equal(a.laps[0].count, 2);
});

test('时间不写时区按 UTC，日期和时间之间可以是空格', () => {
  const xml = wrap(
    `<Activity Sport="Running"><Id>2025-10-01T00:43:52</Id><Lap StartTime="2025-10-01 00:43:52"><Track>` +
      `<Trackpoint><Time>2025-10-01T00:43:52</Time></Trackpoint><Trackpoint><Time>2025-10-01 00:43:53</Time></Trackpoint>` +
      `<Trackpoint><Time>2025-10-01T08:43:54+08:00</Time></Trackpoint><Trackpoint><Time>2025-10-01T00:43:55.000Z</Time></Trackpoint></Track></Lap></Activity>`,
  );
  const a = parseTcx(xml)[0];
  assert.equal(a.startMs, T0);
  assert.equal(a.laps[0].startMs, T0);
  assert.deepEqual(Array.from(a.ms), [T0, T0 + 1000, T0 + 2000, T0 + 3000]);
});

test('轨迹点没包在 Lap 里也读；夹在圈外面的点按顺序收进来', () => {
  const p = (i) => `<Trackpoint><Time>${stamp(i)}</Time><DistanceMeters>${i * 3}</DistanceMeters></Trackpoint>`;
  const noLap = parseTcx(wrap(`<Activity Sport="Running"><Id>${stamp(0)}</Id><Track>${p(0)}${p(1)}${p(2)}</Track></Activity>`))[0];
  assert.equal(noLap.n, 3);
  assert.deepEqual(noLap.laps, []);
  assert.equal(noLap.startMs, T0);
  assert.deepEqual(Array.from(noLap.dist), [0, 3, 6]);
  // 没有 <Id> 也没有圈：开始时刻取第一个点
  const noId = parseTcx(wrap(`<Activity Sport="Running"><Track>${p(5)}${p(6)}</Track></Activity>`))[0];
  assert.equal(noId.startMs, T0 + 5000);
  const mixed = parseTcx(wrap(`<Activity Sport="Running"><Id>${stamp(0)}</Id><Track>${p(0)}</Track><Lap StartTime="${stamp(1)}"><Track>${p(1)}${p(2)}</Track></Lap><Track>${p(3)}</Track></Activity>`))[0];
  assert.deepEqual(Array.from(mixed.dist), [0, 3, 6, 9]);
  assert.deepEqual([mixed.laps[0].firstIndex, mixed.laps[0].count], [1, 2]);
});

test('截断的文件：已有的点都读出来，断在半截的最后一个点看时间全不全', () => {
  const p = (i) => `<Trackpoint><Time>${stamp(i)}</Time><DistanceMeters>${i * 3}</DistanceMeters><HeartRateBpm><Value>${120 + i}</Value></HeartRateBpm></Trackpoint>`;
  const full = wrap(`<Activity Sport="Running"><Id>${stamp(0)}</Id><Lap StartTime="${stamp(0)}"><TotalTimeSeconds>4</TotalTimeSeconds><Track>${p(0)}${p(1)}${p(2)}${p(3)}</Track></Lap></Activity>`);
  // 断在第 4 个点的心率中间：时间和距离是完整的，留下
  const a = parseTcx(full.slice(0, full.indexOf('<Value>123') + 9))[0];
  assert.equal(a.n, 4);
  assert.deepEqual(Array.from(a.dist), [0, 3, 6, 9]);
  assert.ok(Number.isNaN(a.hr[3]), '断掉的心率不读');
  assert.equal(a.hr[2], 122);
  assert.equal(a.sport, 'Running');
  assert.equal(a.laps[0].count, 4);
  // 断在第 4 个点的时间中间：这个点不要
  const b = parseTcx(full.slice(0, full.lastIndexOf('<Time>') + 12))[0];
  assert.equal(b.n, 3);
  // 开头被截掉，连 <Activity> 都没有：把找得到的点当成一个活动，运动类型未知
  const tail = parseTcx(full.slice(full.indexOf('<Trackpoint>') + 5));
  assert.equal(tail.length, 1);
  assert.equal(tail[0].n, 3);
  assert.equal(tail[0].sport, '');
  assert.equal(tail[0].startMs, T0 + 1000);
});

test('Course 是规划路线，不当成跑步；和活动在同一个文件里时只读活动', () => {
  const pts = Array.from({ length: 40 }, (_, i) => `<Trackpoint><Time>${stamp(i)}</Time><Position><LatitudeDegrees>${30 + i * 1e-4}</LatitudeDegrees><LongitudeDegrees>120</LongitudeDegrees></Position><DistanceMeters>${i * 11}</DistanceMeters></Trackpoint>`).join('');
  const course = `<Courses><Course><Name>周末长距离</Name><Lap><TotalTimeSeconds>40</TotalTimeSeconds></Lap><Track>${pts}</Track><CoursePoint><Name>补给</Name></CoursePoint></Course></Courses>`;
  const only = parseTcx(`<TrainingCenterDatabase>${course}</TrainingCenterDatabase>`);
  assert.equal(only.length, 1);
  assert.equal(only[0].n, 0, '路线的点不读');
  assert.match(only[0].problem, /规划/);
  const both = parseTcx(`<TrainingCenterDatabase><Activities><Activity Sport="Running"><Id>${stamp(0)}</Id><Lap StartTime="${stamp(0)}"><Track>${pts}</Track></Lap></Activity></Activities>${course}</TrainingCenterDatabase>`);
  assert.equal(both.length, 1);
  assert.equal(both[0].n, 40);
  assert.equal(both[0].problem, '');
});

test('运动类型归一：大小写不同的 Running 都算跑步，别的原样', () => {
  const one = (sport) => parseTcx(wrap(`<Activity Sport="${sport}"><Id>${stamp(0)}</Id></Activity>`))[0].sport;
  assert.equal(one('Running'), 'Running');
  assert.equal(one('running'), 'Running');
  assert.equal(one('Biking'), 'Biking');
  assert.equal(one('Other'), 'Other');
  assert.equal(parseTcx(wrap(`<Activity><Id>${stamp(0)}</Id></Activity>`))[0].sport, '');
});

test('同一次跑步换一种写法（前缀、属性、注释、不带时区），解析结果逐点相同', () => {
  const sim = simulate([{ v: 3.1, s: 300 }]);
  const plain = toTcx(sim);
  const fancy = plain
    .replace(/<(\/?)(TrainingCenterDatabase|Activities|Activity|Id|Lap|Track|Trackpoint|Time|Position|LatitudeDegrees|LongitudeDegrees|AltitudeMeters|DistanceMeters|HeartRateBpm|Value|Cadence|Extensions|Speed|Creator|Name|TotalTimeSeconds|Intensity|TriggerMethod)\b/g, '<$1t:$2')
    .replace(/<t:HeartRateBpm>/g, "<t:HeartRateBpm xsi:type='HeartRateInBeatsPerMinute_t'>")
    .replace(/Z<\/t:Time>/g, '</t:Time>')
    .replace(/Sport="Running"/, "Sport='Running'")
    .replace(/<t:Track>/, '<t:Track><!-- 第一圈 -->');
  assert.notEqual(fancy, plain);
  const a = parseTcx(plain)[0];
  const b = parseTcx(fancy)[0];
  assert.equal(b.n, 300);
  for (const k of ['ms', 'lat', 'lon', 'alt', 'dist', 'hr', 'cad', 'speed']) assert.deepEqual(Array.from(b[k]), Array.from(a[k]), k);
  assert.deepEqual(b.laps, a.laps);
  assert.equal(b.sport, a.sport);
  assert.equal(b.creator, a.creator);
});
