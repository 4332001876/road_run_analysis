// 没有心率、只有一部分心率、有的带有的不带：分析和长卷怎么退。
// 原则是保守的：不从配速猜心率，不给没有心率的周估能力；该空的空着并说明原因，不靠心率的照常给。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze, decoupling, hrCoverage, MIN_HR_COVER, DEFAULTS } from '../src/core/analysis.js';
import { buildReport, hrStatus, runDetail } from '../src/core/report.js';
import { addFeatures, classify } from '../src/core/features.js';
import { cadenceBlocks, lateChange } from '../src/core/form.js';
import { scrollModel, scrollSvg } from '../src/ui/paint/scroll.js';
import { paintPlan, flowerColor, FLOWER_NEUTRAL } from '../src/ui/paint/strokes.js';
import { plainSvg } from '../src/ui/paint/plain.js';
import { simulate, cleanedActivity, plans } from './helpers/synth.js';

const DAY = 86400e3;
const fin = Number.isFinite;

/**
 * 造 weeks 周训练，每周 4 次（轻松跑、节奏跑、间歇、长跑），第 3、7、11… 周的第 1 次换成 5 公里比赛。
 * hrOf(w, i, hr) 可以在算特征之前改掉第 w 周第 i 次的心率序列（抹成 NaN 就是“文件里没有心率”）。
 */
function season(weeks, hrOf = null) {
  const acts = [];
  const t0 = Date.UTC(2025, 0, 6, 12);
  for (let w = 0; w < weeks; w++) {
    const a = 152 - w * 0.3;
    const week = [plans.easy(50, 2.9), plans.tempo(3.9), plans.intervals(5, 4.5), plans.long(80, 3.0)];
    if (w % 4 === 3) week[0] = plans.race5k(4.2);
    week.forEach((plan, i) => {
      const sim = simulate(plan, { a, b: 12, d: 3, tau: 45, u: ((w * 7 + i * 3) % 5) - 2, noise: 2, seed: w * 10 + i });
      const c = cleanedActivity(sim, { id: `w${w}r${i}`, startMs: t0 + (w * 7 + i * 2) * DAY });
      if (hrOf) hrOf(w, i, c.hr);
      addFeatures(c);
      c.kind = classify(c).kind;
      acts.push(c);
    });
  }
  return acts;
}
const blank = (hr) => hr.fill(NaN);

test('心率齐全时：新加的计数和原来的一致，没有哪一周是因为心率给不出估计', () => {
  const acts = season(10);
  const res = analyze(acts);
  assert.deepEqual(res.hr, { roads: 40, full: 40, partial: 0, none: 0, fitted: 40 });
  for (const p of res.timeline) {
    assert.equal(p.nRuns, p.nRoadRuns, '窗口里的路跑都进了模型');
    assert.equal(p.nHrRuns, p.nRuns);
    assert.ok(p.hrShare > 0.99 && p.movingHours >= p.runHours - 1e-9);
    if (!p.ok) assert.equal(p.reason, 'thin');
    else assert.equal(p.reason, undefined);
  }
  const st = hrStatus(res);
  assert.equal(st.level, 'full');
  assert.deepEqual([st.weeks.nohr, st.staleWeeks, st.staleWhy, st.hrMaxKnown], [0, 0, '', true]);
  assert.deepEqual(st.can, { ability: true, hrPace: true, decoupling: true, flowerColor: true });
  const m = scrollModel(res);
  assert.ok(m.flowers.every((f) => f.hr === 'full' && fin(f.heat) && /平均心率 \d+/.test(f.title)));
  assert.ok(m.fogWhy.every((w) => w === 'thin'));
});

test('全部没有心率：不估能力、不给预测、不出模型；段落、跑量、步频照常', () => {
  const acts = season(10, (w, i, hr) => blank(hr));
  const res = analyze(acts);
  assert.equal(res.roads.length, 40, '分类不看心率，路跑一次不少');
  assert.deepEqual(res.hr, { roads: 40, full: 0, partial: 0, none: 40, fitted: 0 });
  assert.ok(!fin(res.hrMax) && res.overall === null && res.anchor === null);
  for (const p of res.timeline) {
    assert.equal(p.ok, false);
    assert.ok(!fin(p.vdot) && !fin(p.vdotAerobic) && !p.model && Object.keys(p.predictions).length === 0, '没有心率的周不给能力估计，也不给预测');
    assert.deepEqual([p.nRuns, p.nHrRuns, p.runHours, p.hrShare], [0, 0, 0, 0]);
    assert.ok(p.nRoadRuns > 0 && p.movingHours > 0);
    // 跑得够的周，原因是“心率不够”，不是“练得太少”
    if (p.nRoadRuns >= DEFAULTS.minRuns && p.movingHours >= DEFAULTS.minRunHours) {
      assert.equal(p.reason, 'nohr');
      assert.match(p.why, /^心率不足/);
    }
    // 不靠心率的东西每一周都在
    assert.ok(p.volume.weeklyKm > 0);
  }
  assert.ok(res.timeline.filter((p) => p.reason === 'nohr').length >= 8);
  const lastP = res.timeline.at(-1);
  assert.ok(lastP.perfEffort && fin(lastP.vdotPerf) && lastP.perfEffort.m >= 3000, '实际跑出的最好段落照常找得到');
  assert.ok(res.efforts.length > 100 && res.efforts.every((e) => !fin(e.avgHr) && !fin(e.lastHr) && e.timeS > 0 && fin(e.vdot)));
  assert.ok(res.roads.every((a) => a.decoupling === null && a.hrCover.level === 'none'));

  const rep = buildReport(acts, res);
  assert.equal(rep.hr.level, 'none');
  assert.deepEqual(rep.hr.can, { ability: false, hrPace: false, decoupling: false, flowerColor: false });
  assert.deepEqual([rep.hr.hrMaxKnown, rep.hr.staleWhy, rep.hr.staleWeeks], [false, 'nohr', res.timeline.length]);
  assert.deepEqual([rep.latestIndex, rep.cursorIndex, rep.periods.length, rep.ability, rep.backtest.length, rep.decouplings.length], [-1, -1, 0, null, 0, 0]);
  assert.ok(rep.pbs.find((b) => b.m === 5000), '最佳段落');
  assert.ok(rep.form && rep.form.curve.length > 0 && rep.form.late.n > 0, '步频、步幅');
  assert.ok(rep.form.perRun.filter((r) => r.late).every((r) => fin(r.late.d) && !fin(r.late.dHr)));
  assert.ok(rep.activities.every((a) => a.hr === 'none' && a.hrFrac === 0 && !fin(a.hrRun) && !fin(a.decoupling) && a.km > 0));
  const d = runDetail(res, acts[5]);
  assert.deepEqual([d.hasHr, d.hrLevel, d.period], [false, 'none', '']);
  assert.ok(!fin(d.u), '没有模型就没有“当天偏移”，不能写成 0');

  // 长卷：没有山、没有林线，整幅是雾，雾里写的是“没有心率”；花和河照常，花是藤黄
  const m = scrollModel(res);
  assert.deepEqual([m.skyline.length, m.front.length, m.weeks.length, m.last], [0, 0, 0, null]);
  assert.deepEqual(m.fogWhy, ['nohr']);
  assert.equal(m.flowers.length, 40);
  for (const f of m.flowers) {
    assert.ok(Number.isNaN(f.heat) && f.hr === 'none');
    assert.ok(f.title.includes('没有心率记录') && !f.title.includes('平均心率') && !f.title.includes('—'), f.title);
  }
  assert.ok(m.bank.length > 2);
  const svg = scrollSvg(m);
  assert.ok(svg.includes('>没有心率</text>') && !svg.includes('数据不足') && !/NaN/.test(svg));
  const plan = paintPlan(m);
  assert.ok(!plan.layers.some((l) => l.name === 'hill'));
  const flowers = plan.layers.find((l) => l.name === 'flowers').strokes;
  assert.ok(flowers.length >= 160 && flowers.every((s) => s.every(fin)));
  const plain = plainSvg(m);
  assert.equal((plain.match(/class="run nohr"/g) || []).length + (plain.match(/class="run slow nohr"/g) || []).length, 40);
  assert.ok(!/NaN/.test(plain) && !plain.includes('<polygon points="" '));
});

test('没有心率的花是藤黄：不在蓝—紫—红那把尺上，也不是哪个强度的近似', () => {
  const n = flowerColor(NaN);
  assert.deepEqual(n, FLOWER_NEUTRAL);
  assert.notEqual(n, FLOWER_NEUTRAL, '给的是副本，调用的人改了也不坏事');
  assert.deepEqual(flowerColor(undefined), FLOWER_NEUTRAL);
  // 和尺上任何一处都差得远（中间的紫是 #a652c6）
  for (let t = 0; t <= 1; t += 0.05) {
    const c = flowerColor(t);
    assert.ok(Math.hypot(c[0] - n[0], c[1] - n[1], c[2] - n[2]) > 110, `t=${t}`);
  }
  // 是一个饱满的黄（红绿都高、蓝低），不是灰白那种看着像褪了色的颜色
  assert.ok(n[0] > 200 && n[1] > 150 && n[2] < 80, `藤黄：${n}`);
});

test('有的带心率、有的不带：不带的不进模型，也不改变带心率那部分的结果', () => {
  // 中间抹掉每周的轻松跑（头尾两周不动，时间线的起止才一样；比赛那几周的第 1 次是比赛，不抹）
  const skip = (w, i) => w > 0 && w < 13 && i === 0 && w % 4 !== 3;
  const mixed = season(14, (w, i, hr) => skip(w, i) && blank(hr));
  const subset = season(14).filter((c) => {
    const [, w, i] = c.id.match(/w(\d+)r(\d+)/).map(Number);
    return !skip(w, i);
  });
  const a = analyze(mixed);
  const b = analyze(subset);
  assert.deepEqual(a.hr, { roads: 56, full: 47, partial: 0, none: 9, fitted: 47 });
  assert.deepEqual([a.hrMax, a.tau], [b.hrMax, b.tau]);
  assert.equal(a.timeline.length, b.timeline.length);
  let compared = 0;
  a.timeline.forEach((p, k) => {
    const q = b.timeline[k];
    assert.equal(p.endMs, q.endMs);
    assert.equal(p.ok, q.ok);
    // 进模型的次数只数带心率的；全部路跑另记
    assert.deepEqual([p.nRuns, p.nHrRuns, p.runHours], [q.nRuns, q.nRuns, q.runHours]);
    assert.ok(p.nRoadRuns >= p.nRuns);
    if (!p.ok) return;
    compared++;
    assert.ok(p.nRoadRuns >= p.nRuns && p.hrShare >= DEFAULTS.minHrShare);
    if (k > 2) assert.ok(p.nRoadRuns > p.nRuns && p.hrShare < 0.95, '窗口里有没带心率的跑步');
    assert.deepEqual([p.vdotHr, p.drift, p.model.a, p.model.b], [q.vdotHr, q.drift, q.model.a, q.model.b], `${p.day}：心率模型和把没有心率的文件拿掉以后一样`);
    assert.equal(p.vdotAerobic, q.vdotAerobic);
  });
  assert.ok(compared >= 10);
  assert.deepEqual([a.anchor.k, a.anchor.n], [b.anchor.k, b.anchor.n], '标定也一样');

  // 页面要的：哪些跑步没有心率
  const rep = buildReport(mixed, a);
  assert.equal(rep.hr.level, 'mixed');
  assert.deepEqual([rep.hr.none, rep.hr.full, rep.hr.fitted, rep.hr.weeks.nohr, rep.hr.staleWeeks], [9, 47, 47, 0, 0]);
  assert.equal(rep.activities.filter((x) => x.hr === 'none').length, 9);
  const m = scrollModel(a);
  assert.equal(m.flowers.filter((f) => Number.isNaN(f.heat)).length, 9);
  assert.equal(m.flowers.filter((f) => fin(f.heat)).length, 47);
  // 没有心率的那次点开：没有模型线，也没有偏移；带心率的照旧
  const none = runDetail(a, mixed.find((c) => c.id === 'w5r0'));
  assert.ok(!none.hasHr && !fin(none.u) && none.model.every((x) => Number.isNaN(x)));
  const full = runDetail(a, mixed.find((c) => c.id === 'w5r3'));
  assert.ok(full.hasHr && fin(full.u) && full.period !== '');
});

test('没有心率的比赛照样是成绩：实测能力和标定都用它，只是它自己不进心率模型', () => {
  const race = (w, i) => w === 7 && i === 0;
  const withHr = analyze(season(12));
  const noHr = analyze(season(12, (w, i, hr) => race(w, i) && blank(hr)));
  assert.deepEqual([noHr.hr.none, noHr.hr.fitted], [1, 47]);
  const e = (res) => res.efforts.find((x) => x.id === 'w7r0' && x.m === 5000);
  assert.deepEqual([e(noHr).timeS, e(noHr).vdot], [e(withHr).timeS, e(withHr).vdot]);
  assert.ok(fin(e(withHr).avgHr) && Number.isNaN(e(noHr).avgHr));
  noHr.timeline.forEach((p, k) => {
    const q = withHr.timeline[k];
    assert.equal(p.vdotPerf, q.vdotPerf, `${p.day}：实测能力不看这次比赛有没有心率`);
    assert.equal(p.ok, q.ok);
    if (p.windowEffort || q.windowEffort) assert.equal(p.windowEffort.id, q.windowEffort.id);
  });
  // 比赛后的那一周：照常拟合，窗口里的路跑比进模型的多一次（就是这场比赛）
  const raceMs = Date.UTC(2025, 0, 6, 12) + 7 * 7 * DAY;
  const after = noHr.timeline.find((p) => p.endMs > raceMs);
  assert.ok(after.ok && fin(after.vdot) && after.nRoadRuns === after.nRuns + 1);
});

test('最近几周没有心率：这几周不拟合（不拿窗口另一头那几次带心率的跑步充数），并说明原因', () => {
  const WEEKS = 14;
  const acts = season(WEEKS, (w, i, hr) => w >= WEEKS - 5 && blank(hr));
  const res = analyze(acts);
  const tl = res.timeline;
  const lastP = tl.at(-1);
  // 最后一周的 6 周窗口里还有 1 周带心率的跑步（4 次、约 3 小时），够原来的门槛，但只占跑动时间的一小半
  assert.ok(lastP.nRuns >= DEFAULTS.minRuns && lastP.runHours >= DEFAULTS.minRunHours, `${lastP.nRuns} 次 ${lastP.runHours} 小时`);
  assert.ok(lastP.nRoadRuns > 3 * lastP.nRuns && lastP.hrShare < DEFAULTS.minHrShare);
  assert.deepEqual([lastP.ok, lastP.reason], [false, 'nohr']);
  assert.ok(!lastP.model && !fin(lastP.vdot) && Object.keys(lastP.predictions).length === 0);
  assert.match(lastP.why, /心率不足：\d+ 次路跑里能进心率模型的 \d+ 次/);
  // 心率占到一半以上的周照常
  const ok = tl.filter((p) => p.ok);
  assert.ok(ok.length >= 8 && ok.every((p) => p.hrShare >= DEFAULTS.minHrShare));
  const li = tl.findLastIndex((p) => p.ok && fin(p.vdot));
  const rep = buildReport(acts, res);
  assert.equal(rep.latestIndex, li);
  assert.deepEqual([rep.hr.staleWeeks, rep.hr.staleWhy], [tl.length - 1 - li, 'nohr']);
  assert.ok(rep.hr.staleWeeks >= 2 && rep.hr.weeks.nohr === rep.hr.staleWeeks);
  // 画上：最右边那段雾是“没有心率”
  const m = scrollModel(res);
  assert.equal(m.fogWhy.at(-1), 'nohr');
  const texts = [...scrollSvg(m).matchAll(/class="fogtext"[^>]*>([^<]+)</g)].map((x) => x[1]);
  assert.ok(texts.includes('没有心率'));
  // 这几周的段落、跑量还在
  assert.ok(fin(lastP.vdotPerf) && lastP.volume.weeklyKm > 20);
});

test('一次跑步里心率只有一截：覆盖算得出，解耦、段落心率、后段心率变化不拿残缺的数充数', () => {
  const mk = (cut) => {
    const c = cleanedActivity(simulate(plans.long(100, 3.0), { d: 6, noise: 1 }), { id: 'long' });
    if (cut) cut(c.hr, c.n);
    return addFeatures(c);
  };
  const full = mk(null);
  const firstHalf = mk((hr, n) => hr.fill(NaN, n >> 1));
  const secondHalf = mk((hr, n) => hr.fill(NaN, 0, n >> 1));
  const most = mk((hr, n) => hr.fill(NaN, Math.floor(n * 0.9))); // 最后 10% 没有
  const none = mk((hr) => hr.fill(NaN));

  assert.deepEqual([hrCoverage(full).level, hrCoverage(firstHalf).level, hrCoverage(most).level, hrCoverage(none).level], ['full', 'partial', 'full', 'none']);
  assert.ok(Math.abs(hrCoverage(firstHalf).frac - 0.5) < 0.01 && hrCoverage(most).frac >= MIN_HR_COVER);
  assert.equal(hrCoverage(none).frac, 0);

  // 解耦：心率齐全时有；只有前半程或后半程时没有（剩下那一截自己的前后半比不出这次跑步的解耦）；缺一小段不碍事
  const d = decoupling(full);
  assert.ok(d && d.pct > 1);
  assert.equal(decoupling(firstHalf), null);
  assert.equal(decoupling(secondHalf), null);
  assert.ok(decoupling(most));
  assert.equal(decoupling(none), null);
  // 门槛可以调：放开以后算出来的就是原来那种“只看有心率的一截”的数
  assert.ok(decoupling(secondHalf, { minCover: 0 }));

  // 后段步频变化：步频照算，心率的变化只在前后两段都带心率时才给
  const late = (c) => lateChange(cadenceBlocks(c), 8);
  assert.ok(fin(late(full).d) && fin(late(full).dHr) && late(full).dHr > 2);
  for (const c of [firstHalf, secondHalf, none]) {
    assert.ok(fin(late(c).d), '步频的变化不受影响');
    assert.ok(Number.isNaN(late(c).dHr), '缺了心率的那一段不能拿去比');
  }

  // 段落：整段里有心率的不到一半就不报平均心率；末 20% 单独看
  const run = (c) => {
    c.kind = 'road';
    return analyze([c]);
  };
  const eFull = run(mk(null)).efforts;
  assert.ok(eFull.every((e) => fin(e.avgHr) && fin(e.lastHr)));
  const eHalf = run(mk((hr, n) => hr.fill(NaN, n >> 1))).efforts;
  const longest = eHalf.find((e) => e.m === 15000); // 15 公里约 83 分钟，心率只盖住前 50 分钟：过半，报；末段没有，不报
  assert.ok(fin(longest.avgHr) && Number.isNaN(longest.lastHr));
  const eMost = run(mk((hr, n) => hr.fill(NaN, 600))).efforts; // 只有前 10 分钟有心率
  const e10k = eMost.find((e) => e.m === 10000);
  assert.ok(Number.isNaN(e10k.avgHr) && Number.isNaN(e10k.lastHr) && e10k.timeS > 0 && fin(e10k.vdot), '成绩还在，只是不报心率');

  // 画上：只记了一截的不上心率色，提示里说清楚
  const res = run(mk((hr, n) => hr.fill(NaN, n >> 1)));
  res.timeline.length || res.timeline.push({ endMs: res.roads[0].startMs + DAY, ok: false, reason: 'thin', volume: { weeklyKm: 5 } });
  const m = scrollModel(res);
  assert.equal(m.flowers[0].hr, 'partial');
  assert.ok(Number.isNaN(m.flowers[0].heat));
  assert.match(m.flowers[0].title, /心率只记了 50%（那一截平均 \d+）/);
});

test('一个时期里心率只盖住小半：不拟合；断断续续凑不出两分钟连续片段的也一样', () => {
  // 每次只有前 10 分钟有心率
  const short = analyze(season(8, (w, i, hr) => hr.fill(NaN, 600)));
  assert.ok(short.hr.partial >= 30 && short.hr.fitted === 32);
  assert.ok(short.timeline.every((p) => !p.ok && p.hrShare < 0.4));
  assert.ok(short.timeline.filter((p) => p.reason === 'nohr').length >= 6);
  assert.ok(short.timeline.every((p) => Object.keys(p.predictions).length === 0));
  // 每 150 秒丢 60 秒：心率还有六成，但没有一段连续 120 秒，一次也进不了模型
  const choppy = analyze(
    season(8, (w, i, hr) => {
      for (let k = 90; k < hr.length; k += 150) hr.fill(NaN, k, Math.min(hr.length, k + 60));
    }),
  );
  assert.deepEqual([choppy.hr.fitted, choppy.hr.none], [0, 0]);
  assert.ok(choppy.timeline.every((p) => !p.ok && p.nRuns === 0 && p.hrShare > 0.5));
  assert.ok(choppy.timeline.at(-1).reason === 'nohr');
  const st = hrStatus(choppy);
  assert.deepEqual([st.level, st.can.ability, st.can.flowerColor], ['mixed', false, false]);
});

// ── 画：没有林线的山不长林子，色带不配错 ──

const T0 = Date.UTC(2026, 4, 4); // 五月起，夏天：林子是绿的，好认
/** 两座山（第 1–6 周、第 9–14 周），aerobicOn(w) 决定哪些周有有氧估计。 */
function twoHills(aerobicOn) {
  const timeline = [];
  for (let w = 1; w <= 14; w++) {
    const ok = w <= 6 || w >= 9;
    timeline.push({ endMs: T0 + w * 7 * DAY, ok, vdot: ok ? 50 + (w % 3) : NaN, vdotAerobic: ok && aerobicOn(w) ? 46 + (w % 2) : NaN, volume: { weeklyKm: 30 } });
  }
  const roads = [];
  for (let d = 0; d < 100; d += 4) roads.push({ id: `r${d}`, startMs: T0 + d * DAY, summary: { distance: 8000, vRun: 3.2, hrRun: 150, recS: 2500 } });
  return { opts: { tzOffsetMin: 480, stepDays: 7 }, hrMax: 185, hrRest: 55, timeline, roads };
}
/** 一笔是不是林子的绿：绿明显压过红和蓝（山岩是奶白、粉、蓝紫，都不是）。 */
const leafy = (s) => s[6] > s[5] + 14 && s[6] > s[7] + 6;
const leafShare = (layer) => layer.strokes.filter(leafy).length / layer.strokes.length;
// 长了林子的山，这样数出来的绿笔约占一两成（林子里也有背阴的蓝、受光的黄）；裸岩一笔也没有
const WOODED = 0.08;

test('油画：有林线的山才长林子；只有实测撑着的山是裸岩', () => {
  const hills = (res) => paintPlan(scrollModel(res)).layers.filter((l) => l.name === 'hill');
  const both = hills(twoHills(() => true));
  assert.equal(both.length, 2);
  assert.ok(leafShare(both[0]) > WOODED && leafShare(both[1]) > WOODED, `${leafShare(both[0])} ${leafShare(both[1])}`);
  // 左边那座山没有有氧估计（比如那段时间心率不够标定，能力只有实测撑着）
  const m = scrollModel(twoHills((w) => w >= 9));
  assert.deepEqual([m.skyline.length, m.front.length], [2, 1]);
  const right = hills(twoHills((w) => w >= 9));
  assert.equal(leafShare(right[0]), 0, '没有林线的山不该有林子');
  assert.ok(leafShare(right[1]) > WOODED);
  // 一条林线也没有：两座山都是裸岩
  const bare = hills(twoHills(() => false));
  assert.deepEqual([leafShare(bare[0]), leafShare(bare[1])], [0, 0]);
  // 一座山只有后半截有林线：没有林线的那半截不长林子
  const halfRes = twoHills((w) => w >= 4);
  const hm = scrollModel(halfRes);
  const split = (hm.X(T0 + 3 * 7 * DAY) + hm.X(T0 + 4 * 7 * DAY)) / 2;
  const leftHill = paintPlan(hm).layers.filter((l) => l.name === 'hill')[0].strokes;
  const west = leftHill.filter((s) => s[0] < split - 12);
  const east = leftHill.filter((s) => s[0] > split + 12);
  assert.ok(west.length > 20 && west.filter(leafy).length === 0, '没有林线的那半截');
  assert.ok(east.filter(leafy).length / east.length > WOODED, '有林线的那半截');
});

test('传统图表：色带只围在逐周对得上的那一截当前能力和有氧估计之间', () => {
  const polys = (res) => {
    const m = scrollModel(res);
    const wash = plainSvg(m).match(/<g class="wash"[^>]*>(.*?)<\/g>/s)[1];
    return { m, list: [...wash.matchAll(/<polygon points="([^"]+)" fill="#[0-9a-f]+"\/>/gi)].map((x) => x[1].split(' ').map((q) => q.split(',').map(Number))) };
  };
  // 两座山都有林线：两块色带（外加周跑量的面积）
  const a = polys(twoHills(() => true));
  assert.equal(a.list.length, 3);
  // 只有右边的山有林线：按“第几段”配会把左边的山顶和右边的林线连成一块（两段正好都是 6 个点）
  const b = polys(twoHills((w) => w >= 9));
  assert.equal(b.m.skyline[0].length, b.m.front[0].length, '这份数据就是会配错的那种');
  assert.equal(b.list.length, 2);
  const band = b.list.find((p) => p.length === 12);
  const x9 = b.m.X(T0 + 9 * 7 * DAY);
  assert.ok(band.every(([x]) => x >= x9 - 0.06), '色带整个在右边那座山底下');
  // 一条林线也没有：没有色带
  assert.equal(polys(twoHills(() => false)).list.length, 1);
  // 一座山里只有后半截有林线：色带只在那半截
  const c = polys(twoHills((w) => w >= 4));
  const leftBand = c.list.filter((p) => p.length === 6);
  assert.equal(leftBand.length, 1);
  assert.ok(leftBand[0].every(([x]) => x >= c.m.X(T0 + 4 * 7 * DAY) - 0.06 && x <= c.m.X(T0 + 6 * 7 * DAY) + 0.06));
});
