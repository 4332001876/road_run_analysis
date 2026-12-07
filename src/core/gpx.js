// GPX 1.0 / 1.1 → 和 parseTcx 一样形状的原始活动（形状见 tcx.js 里 parseTcx 的说明），
// 这样清洗和后面的分析不用管文件原来是什么格式。
//
// GPX 1.0 和 1.1 的元素名相同，区别在厂商字段放哪：1.1 放在 <extensions> 里，1.0 直接写在轨迹点下面。
// 这里按“元素名”在整个轨迹点里找，不看它套在第几层、带什么前缀，所以这些写法都能读：
//   - 佳明 TrackPointExtension v1/v2：<gpxtpx:hr>、<gpxtpx:cad>、<gpxtpx:speed>（前缀也可能是 ns3:）
//   - ClueTrust gpxdata（高驰用的）：<gpxdata:hr>、<gpxdata:cadence>、<gpxdata:distance>、<gpxdata:speed>
//   - 不带前缀的 <hr>、<cad>；GPX 1.0 直接写在点下面的 <speed>
//   - 核心元素带前缀（<gpx:trkpt>）、自闭合的 <trkpt lat=".." lon=".."/>、属性用单引号
// 一个 <trk> 是一个活动；里面的几个 <trkseg> 首尾相接，段与段之间的空档就是停表。
// 没有时间的轨迹（规划路线、抹掉时间的分享文件）和 <rte> 没法分析配速，带着 problem 返回，不悄悄丢掉。

import { NUM, NS, parseTime, decodeXml, stripNoise, elements, attr, openRe } from './xml.js';
import { normalizeSport } from './sport.js';
import { makeRaw } from './tcx.js';

// 取 <名字 …>文字 的开头一段。不要求有结束标签，宽一点能多读出截断的那个点；
// 读进来的坏值（高驰的 GPX 和 TCX 一样有坏点）由 clean.js 按前后点剔掉
const field = (names) => new RegExp(`<${NS}(?:${names})(?=[\\s/>])[^>]*>([^<]*)`, 'i');

const F_ELE = field('ele');
const F_TIME = field('time');
const F_HR = field('hr|heartrate|heart_rate');
const F_CAD = field('cad|cadence|runcadence|run_cadence');
const F_DIST = field('distance');
const F_SPEED = field('speed');
const F_WATTS = field('power|watts|PowerInWatts');
const F_NAME = field('name');
const F_TYPE = field('type');
const RE_ROOT = new RegExp(`<${NS}gpx(?=[\\s/>])([^>]*)>`, 'i');
const RE_FIRST_POINT = openRe('trkseg|trkpt');
const RE_BODY = openRe('trk|rte|wpt|trkpt');
const RE_TRKPT = openRe('trkpt');
const RE_ROUTE = openRe('rte|rtept');
const RE_LINK = new RegExp(`<${NS}link(?=[\\s/>])[^>]*(?:/>|>[\\s\\S]*?</${NS}link\\s*>)`, 'gi');

const num = (re, s) => {
  const m = re.exec(s);
  return m ? NUM(m[1]) : NaN;
};
const text1 = (re, s) => {
  const m = re.exec(s);
  return m ? decodeXml(m[1]) : '';
};
const newCols = () => ({ t: [], lat: [], lon: [], alt: [], dist: [], hr: [], cad: [], speed: [], watts: [] });

/** 读一条轨迹（一个 <trk>，或者没有 <trk> 时的整个文件）。里面没有点返回 null。 */
function readTrack(text, b0, b1, meta) {
  const points = elements(text, 'trkpt', b0, b1);
  if (!points.length) return null;
  const head = text.slice(b0, points[0].start);
  const cut = head.search(RE_FIRST_POINT);
  // <link> 里也有个 <type>（写的是 text/html 这类），先去掉，免得被当成运动类型
  const top = (cut >= 0 ? head.slice(0, cut) : head).replace(RE_LINK, '');
  const name = text1(F_NAME, top);
  const sport = normalizeSport(text1(F_TYPE, top));

  const cols = newCols();
  const segs = elements(text, 'trkseg', b0, b1);
  const laps = [];
  let si = -1;
  let lap = null;
  let lo = Infinity;
  let hi = -Infinity;
  for (const el of points) {
    const body = text.slice(el.bodyStart, el.bodyEnd);
    const ms = parseTime(text1(F_TIME, body));
    // 截断在半截的最后一个点，连时间都没有就不要了
    if (!el.closed && !Number.isFinite(ms)) continue;
    // GPX 没有“圈”，一段 <trkseg> 记成一圈（只有起止，没有圈的统计）
    let moved = false;
    while (si + 1 < segs.length && segs[si + 1].start <= el.start) {
      si++;
      moved = true;
    }
    if (!lap || moved) {
      lap = { startMs: ms, totalTimeS: NaN, distanceM: NaN, intensity: '', trigger: '', avgHr: NaN, maxHr: NaN, calories: NaN, firstIndex: cols.t.length, count: 0 };
      laps.push(lap);
    }
    lap.count++;
    // 经纬度写坏了（不是数、出了范围）的点留着，位置记成 NaN：它的时间和心率还是有用的
    const lat = NUM(attr(el.attrs, 'lat'));
    const lon = NUM(attr(el.attrs, 'lon'));
    const okPos = Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
    cols.t.push(ms);
    cols.lat.push(okPos ? lat : NaN);
    cols.lon.push(okPos ? lon : NaN);
    cols.alt.push(num(F_ELE, body));
    cols.dist.push(num(F_DIST, body));
    cols.hr.push(num(F_HR, body));
    cols.cad.push(num(F_CAD, body));
    cols.speed.push(num(F_SPEED, body));
    cols.watts.push(num(F_WATTS, body));
    if (Number.isFinite(ms)) {
      if (ms < lo) lo = ms;
      if (ms > hi) hi = ms;
    }
  }
  if (!cols.t.length) return null;
  let problem = '';
  if (!Number.isFinite(lo)) problem = '轨迹点没有时间（多半是规划路线，或者分享时抹掉了时间），没法算配速';
  else if (!(hi > lo) && cols.t.length >= 30) problem = '轨迹点的时间全都一样，不是实际的记录';
  const first = cols.t.find(Number.isFinite);
  return makeRaw({ sport, startMs: first !== undefined ? first : meta.timeMs, creator: meta.creator, laps, format: 'gpx', name, problem }, cols);
}

/**
 * 解析一段 GPX 文本，返回其中的全部活动：每个 <trk> 一个，形状和 parseTcx 的一样。
 * 没法分析的（没有时间的轨迹；只有 <rte> 路线的文件）也返回一条，problem 里写着原因。
 * 没有轨迹也没有路线（比如只有航点）时返回空数组。
 */
export function parseGpx(xml) {
  const text = stripNoise(xml);
  const root = RE_ROOT.exec(text);
  const bodyAt = text.search(RE_BODY);
  // 文件头上的时间：1.1 在 <metadata><time>，1.0 直接在 <gpx> 下面。只在轨迹点自己没有时间时用来当开始时刻
  const meta = {
    creator: root ? decodeXml(attr(root[1], 'creator') || '') : '',
    timeMs: parseTime(text1(F_TIME, bodyAt >= 0 ? text.slice(0, bodyAt) : text.slice(0, 4000))),
  };
  const out = [];
  const trks = elements(text, 'trk');
  for (const trk of trks) {
    const raw = readTrack(text, trk.bodyStart, trk.bodyEnd, meta);
    if (raw) out.push(raw);
  }
  // 没有 <trk> 但有轨迹点：文件开头被截掉了，把能找到的点当成一条
  if (!trks.length && RE_TRKPT.test(text)) {
    const raw = readTrack(text, 0, text.length, meta);
    if (raw) out.push(raw);
  }
  if (!out.length && RE_ROUTE.test(text)) {
    out.push(makeRaw({ format: 'gpx', startMs: meta.timeMs, creator: meta.creator, problem: '这是规划好的路线（GPX 的 rte），不是跑步记录' }, newCols()));
  }
  return out;
}
