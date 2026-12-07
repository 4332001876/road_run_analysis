// 合成数据：已知参数的“跑步”，用来检验清洗和拟合能不能还原出来。

/** 可复现的伪随机数（mulberry32）。 */
export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 标准正态 */
export function gauss(rand) {
  const u = Math.max(1e-12, rand());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

/**
 * 按速度计划生成每秒序列。plan: [{ v (m/s), s (秒) }]，v = 0 表示站着不动。
 * 心率按 hrmodel.js 的模型：HRss = a + b·(v−3) + d·T + u，一阶追赶，时间常数 tau。
 * 返回 { n, v, dist, hr, T }（Float64Array）。
 */
export function simulate(plan, { a = 150, b = 12, d = 3, u = 0, tau = 45, hr0 = 95, noise = 0, seed = 1, hrRestStop = 100 } = {}) {
  const n = plan.reduce((s, p) => s + p.s, 0);
  const v = new Float64Array(n);
  let k = 0;
  for (const p of plan) for (let i = 0; i < p.s; i++) v[k++] = p.v;
  const dist = new Float64Array(n);
  const hr = new Float64Array(n);
  const T = new Float64Array(n);
  const alpha = 1 - Math.exp(-1 / tau);
  const rand = rng(seed);
  let h = hr0;
  let moving = 0;
  let dd = 0;
  for (let i = 0; i < n; i++) {
    if (v[i] >= 2) moving++;
    T[i] = moving / 3600;
    dd += v[i];
    dist[i] = dd;
    const ss = v[i] >= 2 ? a + u + b * (v[i] - 3) + d * T[i] : hrRestStop;
    h += alpha * (ss - h);
    hr[i] = h + (noise ? noise * gauss(rand) : 0);
  }
  return { n, v, dist, hr, T };
}

/**
 * 直接造一个“清洗后的活动”（跳过 TCX），给特征、模型、分析的测试用。
 * 距离按整数米取整，和高驰导出的一样。
 */
export function cleanedActivity(sim, { startMs = Date.UTC(2025, 0, 1, 12), id = 'x', alt = null, cadence = null } = {}) {
  const { n } = sim;
  const c = {
    ok: true,
    id,
    file: id,
    sport: 'Running',
    startMs,
    n,
    points: n,
    hr: Float32Array.from(sim.hr, (h) => Math.round(h)),
    alt: alt ? Float32Array.from(alt) : new Float32Array(n).fill(50),
    // cadence(v, i, n) 给出第 i 秒的步频读数（单脚，和高驰一样）；不传就是恒定 88
    cad: cadence ? Float32Array.from(sim.v, (v, i) => cadence(v, i, n)) : new Float32Array(n).fill(88),
    dist: Float32Array.from(sim.dist, (d) => Math.round(d)),
    rec: new Uint8Array(n).fill(1),
    laps: [{ startS: 0, endS: n - 1 }],
    gpsFrac: 1,
    repairs: {},
  };
  return c;
}

const iso = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z');

/**
 * 把模拟结果写成高驰风格的 TCX 文本（速度字段单位是 km/h，和真实导出一致）。
 * corrupt(i, fields) 可以在写出前改掉某个点的字段（模拟导出损坏）。
 */
export function toTcx(sim, { startMs = Date.UTC(2025, 0, 1, 12), lat0 = 30, lon0 = 120, corrupt = null } = {}) {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2">',
    ' <Activities>',
    '  <Activity Sport="Running">',
    `   <Id>${iso(startMs)}</Id>`,
    `   <Lap StartTime="${iso(startMs)}">`,
    `    <TotalTimeSeconds>${sim.n}</TotalTimeSeconds>`,
    `    <DistanceMeters>${Math.round(sim.dist[sim.n - 1])}</DistanceMeters>`,
    '    <Intensity>Active</Intensity>',
    '    <TriggerMethod>Manual</TriggerMethod>',
    '    <Track>',
  ];
  for (let i = 0; i < sim.n; i++) {
    const f = {
      time: iso(startMs + i * 1000),
      lat: (lat0 + sim.dist[i] / 111000).toFixed(7),
      lon: lon0.toFixed(7),
      alt: '50',
      dist: String(Math.round(sim.dist[i])),
      hr: String(Math.round(sim.hr[i])),
      cad: '88',
      speed: (sim.v[i] * 3.6).toFixed(6),
    };
    if (corrupt) corrupt(i, f);
    lines.push(
      `     <Trackpoint><Time>${f.time}</Time><Position><LatitudeDegrees>${f.lat}</LatitudeDegrees><LongitudeDegrees>${f.lon}</LongitudeDegrees></Position>` +
        `<AltitudeMeters>${f.alt}</AltitudeMeters><DistanceMeters>${f.dist}</DistanceMeters><HeartRateBpm><Value>${f.hr}</Value></HeartRateBpm>` +
        `<Cadence>${f.cad}</Cadence><Extensions><Speed>${f.speed}</Speed></Extensions></Trackpoint>`,
    );
  }
  lines.push('    </Track>', '   </Lap>', '   <Creator><Name>COROS Wearables</Name></Creator>', '  </Activity>', ' </Activities>', '</TrainingCenterDatabase>');
  return lines.join('\n');
}

/**
 * 把同一份模拟结果写成 GPX 文本，坐标和 toTcx 完全一样（一路向北），好让同一次跑步走两种格式对比。
 *   flavor   厂商字段的写法：
 *            'gpxdata'  高驰（ClueTrust）：<gpxdata:hr> <gpxdata:cadence> <gpxdata:distance> <gpxdata:speed>
 *            'gpxtpx'   佳明 TrackPointExtension：<gpxtpx:TrackPointExtension><gpxtpx:hr> <gpxtpx:cad>
 *            'plain'    不带前缀的 <hr> <cad>
 *            'gpx10'    GPX 1.0：字段直接写在 <trkpt> 下面，没有 <extensions>
 *            'bare'     只有位置、海拔和时间（Strava 导出别人的轨迹就是这样）
 *   distance 写不写手表距离，默认只有 'gpxdata' 写
 *   type     <trk><type>，默认 'running'；传 null 不写
 *   step     每隔几秒写一个点（佳明“智能记录”那样的稀疏文件）
 *   keep(i)  返回 false 的秒不写（模拟停表：GPX 里停表就是没有点）
 *   segments 在这些秒开始新的 <trkseg>
 *   corrupt(i, fields) 写出前改掉某个点的字段
 */
export function toGpx(sim, { startMs = Date.UTC(2025, 0, 1, 12), lat0 = 30, lon0 = 120, flavor = 'gpxdata', distance = flavor === 'gpxdata', type = 'running', step = 1, keep = null, segments = [], corrupt = null, name = '晨跑' } = {}) {
  const v10 = flavor === 'gpx10';
  const lines = ['<?xml version="1.0" encoding="UTF-8"?>'];
  if (v10) lines.push('<gpx version="1.0" creator="Old Logger" xmlns="http://www.topografix.com/GPX/1/0">', ` <time>${iso(startMs)}</time>`);
  else {
    lines.push(
      '<gpx xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxdata="http://www.cluetrust.com/XML/GPXDATA/1/0" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1" creator="COROS Wearables" version="1.1">',
      ` <metadata><time>${iso(startMs)}</time></metadata>`,
    );
  }
  lines.push(' <trk>', `  <name>${name}</name>`);
  if (type !== null) lines.push(`  <type>${type}</type>`);
  lines.push('  <trkseg>');
  for (let i = 0; i < sim.n; i += step) {
    if (keep && !keep(i)) continue;
    if (segments.includes(i)) lines.push('  </trkseg>', '  <trkseg>');
    const f = {
      time: iso(startMs + i * 1000),
      lat: (lat0 + sim.dist[i] / 111000).toFixed(7),
      lon: lon0.toFixed(7),
      alt: '50',
      dist: sim.dist[i].toFixed(2),
      hr: String(Math.round(sim.hr[i])),
      cad: '88',
      speed: sim.v[i].toFixed(3),
    };
    if (corrupt) corrupt(i, f);
    const d = distance ? `<gpxdata:distance>${f.dist}</gpxdata:distance>` : '';
    let ext = '';
    if (flavor === 'gpxdata') ext = `<extensions><gpxdata:hr>${f.hr}</gpxdata:hr>${d}<gpxdata:cadence>${f.cad}</gpxdata:cadence><gpxdata:speed>${f.speed}</gpxdata:speed></extensions>`;
    else if (flavor === 'gpxtpx') ext = `<extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${f.hr}</gpxtpx:hr><gpxtpx:cad>${f.cad}</gpxtpx:cad></gpxtpx:TrackPointExtension>${d}</extensions>`;
    else if (flavor === 'plain') ext = `<extensions><hr>${f.hr}</hr><cad>${f.cad}</cad>${d}</extensions>`;
    else if (v10) ext = `<speed>${f.speed}</speed><hr>${f.hr}</hr><cad>${f.cad}</cad>`;
    lines.push(`   <trkpt lat="${f.lat}" lon="${f.lon}"><ele>${f.alt}</ele><time>${f.time}</time>${ext}</trkpt>`);
  }
  lines.push('  </trkseg>', ' </trk>', '</gpx>');
  return lines.join('\n');
}

/** 常用训练计划 */
export const plans = {
  easy: (min = 50, v = 2.9) => [{ v, s: min * 60 }],
  tempo: (v = 4.0) => [
    { v: 2.9, s: 900 },
    { v, s: 1500 },
    { v: 2.8, s: 600 },
  ],
  intervals: (reps = 6, v = 4.6) => {
    const p = [{ v: 2.9, s: 900 }];
    for (let i = 0; i < reps; i++) p.push({ v, s: 220 }, { v: 2.4, s: 120 });
    p.push({ v: 2.8, s: 600 });
    return p;
  },
  long: (min = 100, v = 3.0) => [{ v, s: min * 60 }],
  race5k: (v = 4.2) => [
    { v: 2.8, s: 600 },
    { v: 0, s: 120 },
    { v, s: Math.round(5000 / v) + 5 },
    { v: 2.5, s: 300 },
  ],
};

/**
 * 一份“手表导出”：weeks 周，每周 3 次（轻松跑、节奏跑、间歇），体能每周略有提升，
 * 第 4、8… 周把间歇换成 5 km 比赛。返回 [{ name, text }]（TCX 文本）。
 * 时长压短了，免得测试太慢。
 */
export function syntheticExport(weeks = 6, { t0 = Date.UTC(2025, 2, 3, 12) } = {}) {
  const out = [];
  for (let w = 0; w < weeks; w++) {
    const a = 153 - w * 0.5;
    const week = [plans.easy(30, 2.9), plans.tempo(3.9), w % 4 === 3 ? plans.race5k(4.2 + w * 0.01) : plans.intervals(4, 4.5)];
    week.forEach((plan, i) => {
      const sim = simulate(plan, { a, b: 12, d: 3, tau: 45, u: ((w + i) % 3) - 1, noise: 2, seed: w * 10 + i });
      out.push({ name: `${String(w).padStart(2, '0')}_${i}.tcx`, text: toTcx(sim, { startMs: t0 + (w * 7 + i * 2) * 86400e3 }) });
    });
  }
  return out;
}