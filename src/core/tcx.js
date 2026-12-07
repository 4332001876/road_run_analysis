// TCX（Garmin TrainingCenterDatabase v2，高驰导出的也是这个格式）→ 列式的活动数据。
//
// 不用 DOMParser：一是 Node 里没有，核心逻辑要能脱离浏览器测；二是单个文件能到 10 MB，
// 顺着字符串扫一遍比建 DOM 树省得多。只认 TCX 实际会出现的那几种写法，不是通用 XML 解析器。
//
// 各家写出来的 TCX 不完全一样，这里都读：
//   - 任何元素都可能带命名空间前缀（<tcx:Trackpoint>、<ns3:RunCadence>）或属性（<HeartRateBpm xsi:type="…">）
//   - 属性用单引号；有注释、CDATA；空元素写成 <Cadence/>
//   - 时间不写时区（当 UTC）、日期和时间之间用空格
//   - 轨迹点没包在 <Lap> 里，甚至没有 <Activity>（文件被截断，或者是手工拼的片段）
//   - 步频在 <Cadence>，也可能在扩展里的 <RunCadence>；速度在扩展里的 <Speed>
//   - 一个文件好几个 <Activity>
// <Course> 是规划好的路线，不是跑步记录，不读它的轨迹点。

import { NS, NUM, parseTime, decodeXml, stripNoise, elements, attr, fieldRe, openRe, pick, pickText } from './xml.js';
import { normalizeSport } from './sport.js';

const F_ID = fieldRe('Id');
const F_NAME = fieldRe('Name');
const F_TOTAL = fieldRe('TotalTimeSeconds');
const F_INTENSITY = fieldRe('Intensity');
const F_TRIGGER = fieldRe('TriggerMethod');
const F_CALORIES = fieldRe('Calories');
const F_DIST = fieldRe('DistanceMeters');
// 圈的平均/最大心率：<AverageHeartRateBpm><Value>数</Value></AverageHeartRateBpm>
const valueRe = (tag) => new RegExp(`<${NS}${tag}(?:\\s[^>]*)?>\\s*<${NS}Value(?:\\s[^>]*)?>([^<]+)</${NS}Value\\s*>`, 'i');
const F_AVG_HR = valueRe('AverageHeartRateBpm');
const F_MAX_HR = valueRe('MaximumHeartRateBpm');
const RE_TRACK = openRe('Track|Trackpoint');
const RE_POINT = openRe('Trackpoint');

// 轨迹点里的字段一趟扫完：每次匹配一个 <名字 …>文字</，[1] 是名字（不含前缀），[2] 是文字。
// <HeartRateBpm><Value>数</Value> 这种套了一层 Value 的，名字算外面那层。空元素、自闭合的元素不会匹配，
// 掉了结束标签的字段（后面跟的不是 </）也不会——那是坏的，不读。
// （一个字段一个正则地找，要把每个点扫九遍，137 个真实文件多花两秒。）
const TOKEN = new RegExp(`<${NS}(\\w+)(?:\\s[^>]*)?>(?:\\s*<${NS}Value(?:\\s[^>]*)?>)?([^<]+)</`, 'g');
const FIELDS = { Time: 0, LatitudeDegrees: 1, LongitudeDegrees: 2, AltitudeMeters: 3, DistanceMeters: 4, HeartRateBpm: 5, Cadence: 6, RunCadence: 7, Speed: 8, Watts: 9 };
const FIELDS_LC = Object.fromEntries(Object.entries(FIELDS).map(([k, v]) => [k.toLowerCase(), v]));
const slots = new Array(10);

function parseLapHeader(head, startAttr) {
  return {
    startMs: parseTime(startAttr),
    totalTimeS: pick(F_TOTAL, head),
    distanceM: pick(F_DIST, head),
    intensity: pickText(F_INTENSITY, head) || '',
    trigger: pickText(F_TRIGGER, head) || '',
    avgHr: pick(F_AVG_HR, head),
    maxHr: pick(F_MAX_HR, head),
    calories: pick(F_CALORIES, head),
  };
}

const newCols = () => ({ t: [], lat: [], lon: [], alt: [], dist: [], hr: [], cad: [], speed: [], watts: [] });

/** 把一列列的普通数组装成原始活动（形状见 parseTcx 的说明）。gpx.js 也用它，保证两种格式出来的东西一样。 */
export function makeRaw(meta, cols) {
  return {
    sport: meta.sport || '',
    startMs: meta.startMs,
    creator: meta.creator || '',
    laps: meta.laps || [],
    n: cols.t.length,
    ms: Float64Array.from(cols.t),
    lat: Float64Array.from(cols.lat),
    lon: Float64Array.from(cols.lon),
    alt: Float32Array.from(cols.alt),
    dist: Float32Array.from(cols.dist),
    hr: Float32Array.from(cols.hr),
    cad: Float32Array.from(cols.cad),
    speed: Float32Array.from(cols.speed),
    watts: Float32Array.from(cols.watts),
    format: meta.format,
    name: meta.name || '',
    problem: meta.problem || '',
  };
}

/** 读一个轨迹点。截断在半截的最后一个点（没有结束标签）如果连时间都不完整就不要了，返回 false。 */
function addPoint(cols, text, el) {
  const p = text.slice(el.bodyStart, el.bodyEnd);
  slots.fill(undefined);
  TOKEN.lastIndex = 0;
  let m;
  while ((m = TOKEN.exec(p))) {
    let k = FIELDS[m[1]];
    if (k === undefined) k = FIELDS_LC[m[1].toLowerCase()];
    // 同名的字段只认第一个
    if (k !== undefined && slots[k] === undefined) slots[k] = m[2];
  }
  // 时间戳坏掉的点也留着（记成 NaN），别的字段多半还是好的，时间由 clean.js 按前后点补
  const ms = parseTime(slots[0]);
  if (!el.closed && !Number.isFinite(ms)) return false;
  cols.t.push(ms);
  cols.lat.push(NUM(slots[1]));
  cols.lon.push(NUM(slots[2]));
  cols.alt.push(NUM(slots[3]));
  cols.dist.push(NUM(slots[4]));
  cols.hr.push(NUM(slots[5]));
  // 跑步的步频：佳明写在扩展的 RunCadence 里，高驰写在 Cadence 里；两个都有时以 RunCadence 为准
  let cad = NUM(slots[7]);
  if (Number.isNaN(cad)) cad = NUM(slots[6]);
  cols.cad.push(cad);
  cols.speed.push(NUM(slots[8]));
  cols.watts.push(NUM(slots[9]));
  return true;
}

function readActivity(text, act) {
  const b0 = act.bodyStart;
  const b1 = act.bodyEnd;
  const lapEls = elements(text, 'Lap', b0, b1);
  const points = elements(text, 'Trackpoint', b0, b1);
  let headEnd = b1;
  if (lapEls.length) headEnd = Math.min(headEnd, lapEls[0].start);
  if (points.length) headEnd = Math.min(headEnd, points[0].start);
  const idText = pickText(F_ID, text.slice(b0, headEnd));
  const creatorEl = elements(text, 'Creator', b0, b1)[0];
  const creator = creatorEl ? decodeXml(pickText(F_NAME, text.slice(creatorEl.bodyStart, creatorEl.bodyEnd)) || '') : '';

  const cols = newCols();
  const laps = [];
  let pi = 0;
  for (const el of lapEls) {
    // 夹在两圈之间、没包在 <Lap> 里的点也按顺序收进来
    while (pi < points.length && points[pi].start < el.bodyStart) addPoint(cols, text, points[pi++]);
    const body = text.slice(el.bodyStart, el.bodyEnd);
    const trackAt = body.search(RE_TRACK);
    const lap = parseLapHeader(trackAt >= 0 ? body.slice(0, trackAt) : body, attr(el.attrs, 'StartTime'));
    lap.firstIndex = cols.t.length;
    while (pi < points.length && points[pi].start < el.bodyEnd) addPoint(cols, text, points[pi++]);
    lap.count = cols.t.length - lap.firstIndex;
    laps.push(lap);
  }
  // 没有 <Lap> 的活动（有的 App 直接把 <Track> 放在 <Activity> 下面），或者最后一圈之后的点
  while (pi < points.length) addPoint(cols, text, points[pi++]);

  const n = cols.t.length;
  let startMs = parseTime(idText);
  if (!Number.isFinite(startMs)) startMs = laps.length && Number.isFinite(laps[0].startMs) ? laps[0].startMs : n ? cols.t[0] : NaN;
  return makeRaw({ sport: normalizeSport(attr(act.attrs, 'Sport')), startMs, creator, laps, format: 'tcx' }, cols);
}

/**
 * 解析一段 TCX 文本，返回其中的全部活动（高驰一个文件一个活动，但格式允许多个）。
 *
 * 每个活动（parseGpx 返回的也是这个形状）：
 *   sport      运动类型，归一过（见 sport.js）：'Running'、''（文件没说）或别的运动的名字（Biking / Other / cycling …）
 *   startMs    开始时刻（UTC 毫秒，取自 <Id>，可能是坏的，清洗后以轨迹点为准）
 *   creator    设备名
 *   laps       [{ startMs, totalTimeS, distanceM, intensity, trigger, avgHr, maxHr, calories, firstIndex, count }]
 *              活动里没有 <Lap> 时是空数组
 *   n          轨迹点数
 *   ms         Float64Array 每个点的时刻（UTC 毫秒），原样，没修过，坏的是 NaN
 *   lat/lon/alt/dist/hr/cad/speed/watts  Float32Array（lat/lon 是 Float64Array），缺的填 NaN。
 *              dist 是设备自己累计的距离（米），文件里没有就全是 NaN，由 clean.js 改用坐标来算；
 *              speed 原样照抄，单位各家不同（佳明 m/s，高驰的 TCX 是 km/h），分析不用它
 *   format     'tcx' 或 'gpx'
 *   name       活动的名字（GPX 的 <trk><name>；TCX 没有，是空串）
 *   problem    不是空串时表示这一条没法分析（规划路线、没有时间的轨迹），内容是给用户看的原因；
 *              cleanActivity 见到它直接返回 ok: false
 */
export function parseTcx(xml) {
  const text = stripNoise(xml);
  const acts = elements(text, 'Activity');
  const courses = acts.length ? [] : elements(text, 'Course');
  // 连 <Activity> 都没有但有轨迹点：文件开头被截掉了，把能找到的点当成一个活动。有 <Course> 时不这么做，那些点是路线的
  if (!acts.length && !courses.length && RE_POINT.test(text)) acts.push({ attrs: '', bodyStart: 0, bodyEnd: text.length });
  const out = acts.map((act) => readActivity(text, act));
  if (!out.length && courses.length) {
    out.push(makeRaw({ format: 'tcx', startMs: NaN, problem: '这是规划好的路线（TCX 的 Course），不是跑步记录' }, newCols()));
  }
  return out;
}
