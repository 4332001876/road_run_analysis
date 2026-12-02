// TCX（Garmin TrainingCenterDatabase v2，高驰导出的也是这个格式）→ 列式的活动数据。
//
// 不用 DOMParser：一是 Node 里没有，核心逻辑要能脱离浏览器测；二是单个文件能到 10 MB，
// 顺着字符串扫一遍比建 DOM 树省得多。只认 TCX 实际会出现的那几种写法，不是通用 XML 解析器。

const NUM = (s) => {
  if (s === undefined || s === null) return NaN;
  if (s.trim() === '') return NaN; // 导出文件里有空标签；Number('') 是 0，不能当成读数
  const v = Number(s);
  return Number.isFinite(v) ? v : NaN;
};

/** 取 <tag>文本</tag>（允许 tag 带命名空间前缀），找不到返回 undefined。只取第一次出现。 */
function tagText(xml, tag, from = 0, to = xml.length) {
  const re = new RegExp(`<(?:\\w+:)?${tag}(?:\\s[^>]*)?>([^<]*)</(?:\\w+:)?${tag}>`, 'g');
  re.lastIndex = from;
  const m = re.exec(xml);
  if (!m || m.index >= to) return undefined;
  return m[1].trim();
}

/** 取 <tag><Value>数</Value></tag> 里的数。 */
function valueTag(xml, tag) {
  const m = xml.match(new RegExp(`<${tag}>\\s*<Value>([^<]*)</Value>`));
  return m ? NUM(m[1]) : NaN;
}

function parseTime(s) {
  if (!s) return NaN;
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? ms : NaN;
}

function parseLapHeader(head, startAttr) {
  return {
    startMs: parseTime(startAttr),
    totalTimeS: NUM(tagText(head, 'TotalTimeSeconds')),
    distanceM: NUM(tagText(head, 'DistanceMeters')),
    intensity: tagText(head, 'Intensity') || '',
    trigger: tagText(head, 'TriggerMethod') || '',
    avgHr: valueTag(head, 'AverageHeartRateBpm'),
    maxHr: valueTag(head, 'MaximumHeartRateBpm'),
    calories: NUM(tagText(head, 'Calories')),
  };
}

const TP_RE = /<Trackpoint>([\s\S]*?)<\/Trackpoint>/g;
const F_TIME = /<Time>([^<]+)<\/Time>/;
const F_LAT = /<LatitudeDegrees>([^<]+)<\/LatitudeDegrees>/;
const F_LON = /<LongitudeDegrees>([^<]+)<\/LongitudeDegrees>/;
const F_ALT = /<AltitudeMeters>([^<]+)<\/AltitudeMeters>/;
const F_DIST = /<DistanceMeters>([^<]+)<\/DistanceMeters>/;
const F_HR = /<HeartRateBpm[^>]*>\s*<Value>([^<]+)<\/Value>/;
const F_CAD = /<Cadence>([^<]+)<\/Cadence>/;
const F_RUNCAD = /<(?:\w+:)?RunCadence>([^<]+)<\/(?:\w+:)?RunCadence>/;
const F_SPEED = /<(?:\w+:)?Speed>([^<]+)<\/(?:\w+:)?Speed>/;
const F_WATTS = /<(?:\w+:)?Watts>([^<]+)<\/(?:\w+:)?Watts>/;

const pick = (re, s) => {
  const m = re.exec(s);
  return m ? NUM(m[1]) : NaN;
};

/**
 * 解析一段 TCX 文本，返回其中的全部活动（高驰一个文件一个活动，但格式允许多个）。
 *
 * 每个活动：
 *   sport      Activity 的 Sport 属性（Running / Biking / Other …）
 *   startMs    开始时刻（UTC 毫秒，取自 <Id>，可能是坏的，清洗后以轨迹点为准）
 *   creator    设备名
 *   laps       [{ startMs, totalTimeS, distanceM, intensity, trigger, avgHr, maxHr, firstIndex, count }]
 *   n          轨迹点数
 *   ms         Float64Array 每个点的时刻（UTC 毫秒），原样，没修过，坏的是 NaN
 *   lat/lon/alt/dist/hr/cad/speed/watts  Float32Array（lat/lon 是 Float64Array），缺的填 NaN
 */
export function parseTcx(xml) {
  const activities = [];
  const actRe = /<Activity\b([^>]*)>([\s\S]*?)<\/Activity>/g;
  let am;
  while ((am = actRe.exec(xml))) {
    const attrs = am[1];
    const body = am[2];
    const sport = (attrs.match(/Sport="([^"]*)"/) || [])[1] || '';
    const idText = tagText(body, 'Id', 0, body.indexOf('<Lap') >= 0 ? body.indexOf('<Lap') : body.length);
    const creatorBlock = body.match(/<Creator\b[^>]*>([\s\S]*?)<\/Creator>/);
    const creator = creatorBlock ? tagText(creatorBlock[1], 'Name') || '' : '';

    const cols = { t: [], lat: [], lon: [], alt: [], dist: [], hr: [], cad: [], speed: [], watts: [] };
    const laps = [];
    const lapRe = /<Lap\b([^>]*)>([\s\S]*?)<\/Lap>/g;
    let lm;
    while ((lm = lapRe.exec(body))) {
      const lapBody = lm[2];
      const trackAt = lapBody.indexOf('<Track>');
      const head = trackAt >= 0 ? lapBody.slice(0, trackAt) : lapBody;
      const lap = parseLapHeader(head, (lm[1].match(/StartTime="([^"]*)"/) || [])[1]);
      lap.firstIndex = cols.t.length;
      TP_RE.lastIndex = 0;
      let tm;
      while ((tm = TP_RE.exec(lapBody))) {
        const p = tm[1];
        const tmatch = F_TIME.exec(p);
        // 时间戳坏掉的点也留着（记成 NaN），别的字段多半还是好的，时间由 clean.js 按前后点补
        const ms = tmatch ? parseTime(tmatch[1]) : NaN;
        cols.t.push(ms);
        cols.lat.push(pick(F_LAT, p));
        cols.lon.push(pick(F_LON, p));
        cols.alt.push(pick(F_ALT, p));
        cols.dist.push(pick(F_DIST, p));
        cols.hr.push(pick(F_HR, p));
        let cad = pick(F_RUNCAD, p);
        if (Number.isNaN(cad)) cad = pick(F_CAD, p);
        cols.cad.push(cad);
        cols.speed.push(pick(F_SPEED, p));
        cols.watts.push(pick(F_WATTS, p));
      }
      lap.count = cols.t.length - lap.firstIndex;
      laps.push(lap);
    }

    const n = cols.t.length;
    let startMs = parseTime(idText);
    if (!Number.isFinite(startMs)) startMs = laps.length && Number.isFinite(laps[0].startMs) ? laps[0].startMs : n ? cols.t[0] : NaN;
    activities.push({
      sport,
      startMs,
      creator,
      laps,
      n,
      ms: Float64Array.from(cols.t),
      lat: Float64Array.from(cols.lat),
      lon: Float64Array.from(cols.lon),
      alt: Float32Array.from(cols.alt),
      dist: Float32Array.from(cols.dist),
      hr: Float32Array.from(cols.hr),
      cad: Float32Array.from(cols.cad),
      speed: Float32Array.from(cols.speed),
      watts: Float32Array.from(cols.watts),
    });
  }
  return activities;
}
