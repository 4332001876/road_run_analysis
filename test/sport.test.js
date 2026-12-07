import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSport, isRunningSport, RUNNING, TRAIL_RUNNING, INDOOR_RUNNING } from '../src/core/sport.js';
import { classify } from '../src/core/features.js';

test('只说了“跑步”的写法都归到 Running：是路跑、越野还是室内，留给数据判断', () => {
  for (const s of ['Running', 'running', 'RUNNING', ' running ', 'Run', 'run', 'track_running', 'street_running', 'ultra_run', 'jogging', '跑步', '户外跑步', '路跑']) {
    assert.equal(normalizeSport(s), 'Running', s);
  }
  assert.equal(RUNNING, 'Running');
});

test('明说越野跑的归到 TrailRunning', () => {
  for (const s of ['trail_running', 'Trail Running', 'trail-run', 'TrailRun', 'TRAIL_RUNNING', ' trail_running ', 'trail_run', '越野跑', '越野跑步', '北京 越野跑']) {
    assert.equal(normalizeSport(s), TRAIL_RUNNING, s);
  }
  // 单写 trail 不算：可能是徒步，原样留着（分类时算“其它”）
  assert.equal(normalizeSport('trail'), 'trail');
  assert.equal(normalizeSport('trail_hiking'), 'trail_hiking');
  assert.equal(normalizeSport('越野'), '越野');
});

test('明说跑步机 / 室内 / 虚拟跑的归到 IndoorRunning', () => {
  for (const s of ['treadmill_running', 'Treadmill', 'treadmill', 'indoor_running', 'Indoor Run', 'IndoorRunning', 'virtual_run', 'VirtualRun', 'virtual-running', 'Virtual Run', '跑步机', '室内跑步', '室内跑', '虚拟跑']) {
    assert.equal(normalizeSport(s), INDOOR_RUNNING, s);
  }
  // indoor、virtual 要和“跑”连着才算，别的室内运动还是别的运动
  for (const s of ['indoor_cycling', 'virtual_ride', 'VirtualRide', 'indoor_rowing', '室内骑行']) assert.equal(normalizeSport(s), s, s);
});

test('纯数字的类型不认：不知道是哪一家的编码，一律当作没写', () => {
  // 同一个数字在各家软件里意思不一样，这里又不知道文件是谁写的，所以不把哪个数字说成“跑步”或“骑行”
  for (const s of ['9', '1', '0', '10', '37', '007', ' 9 ']) assert.equal(normalizeSport(s), '', s);
  assert.equal(normalizeSport(9), '');
  // 带字的不是纯数字，照字面判断
  assert.equal(normalizeSport('running 9'), 'Running');
  assert.equal(normalizeSport('type9'), 'type9');
});

test('没写就是空串；别的运动原样留着，分类时能看到写的是什么', () => {
  assert.equal(normalizeSport(''), '');
  assert.equal(normalizeSport('   '), '');
  assert.equal(normalizeSport(undefined), '');
  assert.equal(normalizeSport(null), '');
  for (const s of ['Biking', 'Other', 'cycling', 'hiking', 'walking', 'swimming', 'Brunch', 'rune', '徒步']) assert.equal(normalizeSport(s), s, s);
  assert.equal(normalizeSport(' cycling '), 'cycling');
});

test('isRunningSport：三种跑步都算，空串和别的运动不算', () => {
  for (const s of [RUNNING, TRAIL_RUNNING, INDOOR_RUNNING]) assert.equal(isRunningSport(s), true, s);
  for (const s of ['', 'Biking', 'cycling', 'trail', undefined]) assert.equal(isRunningSport(s), false, String(s));
});

// ── 和分类对上：声明优先，通用的“跑步”和没写的照旧看数据 ──

// 一次平路、GPS 齐全、步频正常的跑步：光看数据是路跑
const FLAT = { distance: 8000, runS: 2400, recS: 2500, gpsFrac: 1, upPerKm: 3, cadRun: 88, cadScale: 2 };
const kindOf = (type, summary = FLAT) => classify({ sport: normalizeSport(type), summary });

test('通用的 Running 和没写类型的：原来怎么分还怎么分', () => {
  for (const type of ['running', 'Running', 'Run', 'track_running', '跑步', '']) {
    assert.deepEqual([kindOf(type).kind, kindOf(type).why, !!kindOf(type).declared], ['road', '', false], type);
    assert.equal(kindOf(type, { ...FLAT, upPerKm: 45 }).kind, 'trail', `${type}：爬升大`);
    assert.match(kindOf(type, { ...FLAT, upPerKm: 45 }).why, /每公里爬升 45 m/);
    assert.equal(kindOf(type, { ...FLAT, gpsFrac: 0.1 }).kind, 'indoor', `${type}：没有 GPS`);
    assert.equal(kindOf(type, { ...FLAT, distance: 600 }).kind, 'other', `${type}：太短`);
    assert.equal(kindOf(type, { ...FLAT, cadRun: 55 }).kind, 'other', `${type}：步频像走路`);
    assert.equal(kindOf(type, { ...FLAT, runS: 400 }).kind, 'other', `${type}：大半在走`);
  }
});

test('文件明说是越野跑：爬升再小也是越野，不改判成路跑', () => {
  for (const type of ['trail_running', 'TrailRun', 'Trail Running', '越野跑']) {
    const k = kindOf(type); // 每公里只爬 3 米，光看数据是路跑
    assert.deepEqual([k.kind, k.declared], ['trail', true], type);
    assert.match(k.why, /标的是越野跑/);
    // 别的数据怎么样都不改：没有 GPS、很短、步频低，都还是越野（反正都不进路跑分析）
    for (const patch of [{ gpsFrac: 0 }, { distance: 500 }, { cadRun: 50 }, { upPerKm: 80 }, { runS: 300 }]) assert.equal(kindOf(type, { ...FLAT, ...patch }).kind, 'trail', `${type} ${JSON.stringify(patch)}`);
  }
});

test('文件明说是跑步机 / 室内 / 虚拟跑：带着模拟的 GPS 轨迹也是室内，不改判成路跑', () => {
  for (const type of ['treadmill_running', 'treadmill', 'indoor_running', 'virtual_run', 'VirtualRun', '跑步机', '室内跑步']) {
    const k = kindOf(type); // GPS 点 100%，平路：光看数据是路跑
    assert.deepEqual([k.kind, k.declared], ['indoor', true], type);
    assert.match(k.why, /跑步机 \/ 室内 \/ 虚拟跑/);
    // 模拟的路线带着爬升，也不改判成越野
    assert.equal(kindOf(type, { ...FLAT, upPerKm: 60 }).kind, 'indoor', `${type}：模拟的爬升`);
    assert.equal(kindOf(type, { ...FLAT, gpsFrac: 0 }).kind, 'indoor');
  }
});

test('声明只用来排除：没有哪种写法能跳过数据检查直接算路跑', () => {
  const hilly = { ...FLAT, upPerKm: 45 };
  const noGps = { ...FLAT, gpsFrac: 0 };
  for (const type of ['running', 'road_running', 'street_running', 'track_running', '路跑', '']) {
    assert.equal(kindOf(type, hilly).kind, 'trail', type);
    assert.equal(kindOf(type, noGps).kind, 'indoor', type);
  }
});

test('数字编码当作没写：是不是跑步由数据说了算，别的运动照旧直接排除', () => {
  // 像跑步的数据：进路跑。结论来自数据，不是来自“这个数字代表跑步”
  for (const code of ['9', '1', '7', '37']) assert.deepEqual([kindOf(code).kind, !!kindOf(code).declared], ['road', false], code);
  // 不像跑步的数据：同样的数字，照样被数据挡在外面
  for (const code of ['9', '1']) {
    assert.equal(kindOf(code, { ...FLAT, cadRun: 55 }).kind, 'other', `${code}：步频 110`);
    assert.equal(kindOf(code, { ...FLAT, runS: 500 }).kind, 'other', `${code}：跑动只占两成`);
    assert.equal(kindOf(code, { ...FLAT, upPerKm: 45 }).kind, 'trail', code);
  }
  const ride = kindOf('cycling');
  assert.deepEqual([ride.kind, ride.declared], ['other', true]);
  assert.match(ride.why, /cycling/);
  assert.equal(kindOf('trail').kind, 'other', '单写 trail 不知道是不是跑步，不进分析');
});
