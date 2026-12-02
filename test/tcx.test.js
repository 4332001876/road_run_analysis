import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTcx } from '../src/core/tcx.js';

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
