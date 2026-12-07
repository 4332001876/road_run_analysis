// 浏览器冒烟：用本机 Chrome（无头）打开 dist 里的成品，喂真实的导出 zip，等分析完，把页面上的每样东西都真的点一遍，截图。
// 只往 tmp/screens 写截图、端到端用的测试文件和 Chrome 配置目录，不删东西。
//   node build.mjs && node scripts/smoke_browser.mjs [zip 路径]
//   node scripts/smoke_browser.mjs --fixtures     只生成端到端用的测试文件，不开浏览器
//
// 走的路线：
//   1. 首页 → 把 zip 拖到画布上 → 等读完算完
//   2. 怎么导出记录：首页右栏是各家的办法，点另一家步骤跟着换；报告页顶上也能翻出来、收起来
//   3. 画：一帧一帧画完要多久、重画和滚动的帧率；拖游标；传统图表；墨线开关
//   4. 往下四行、四扇门、单次检查、右缘的拇指索引；窄屏
//   5. 换数据（走文件选择框）：TCX 和 GPX 混装的 zip、散着的 GPX、没有心率的 GPX、只有越野的真实文件、选错的文件
// 每一步对不对都打一行 ✔ / ✖，最后有汇总；有 ✖ 时退出码是 1。
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { OUT_FILE } from '../build.mjs';
import { makeZip } from '../test/helpers/zip.js';
import { simulate, plans, toTcx, toGpx } from '../test/helpers/synth.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const OUT = path.join(ROOT, 'tmp', 'screens');
mkdirSync(OUT, { recursive: true });
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9341;
const args = process.argv.slice(2);
const fixturesOnly = args.includes('--fixtures');
const zipArg = args.find((a) => !a.startsWith('--'));

// ── 端到端用的测试文件 ──────────────────────────────────────────────
// 九周、每周三次的合成跑步（和 test/helpers/synth.js 的 syntheticExport 是同一批），写成各种格式。

function syntheticRuns(weeks = 9, t0 = Date.UTC(2025, 2, 3, 12)) {
  const out = [];
  for (let w = 0; w < weeks; w++) {
    const a = 153 - w * 0.5;
    const week = [plans.easy(30, 2.9), plans.tempo(3.9), w % 4 === 3 ? plans.race5k(4.2 + w * 0.01) : plans.intervals(4, 4.5)];
    week.forEach((plan, i) => {
      const sim = simulate(plan, { a, b: 12, d: 3, tau: 45, u: ((w + i) % 3) - 1, noise: 2, seed: w * 10 + i });
      out.push({ base: `${String(w).padStart(2, '0')}_${i}`, sim, startMs: t0 + (w * 7 + i * 2) * 86400e3 });
    });
  }
  return out;
}

/** 生成测试文件，返回它们的路径。 */
function makeFixtures() {
  const runs = syntheticRuns();
  const tcx = (r) => toTcx(r.sim, { startMs: r.startMs });
  const gpx = (r, opts = {}) => toGpx(r.sim, { startMs: r.startMs, flavor: 'gpxtpx', ...opts });
  const zip = (files) => makeZip(files.map((f) => ({ name: f.name, data: Buffer.from(f.text) })));
  // 混装：一半 TCX 一半 GPX（没有手表距离），外加重复的、读不了的、不认识的
  const mixed = runs.map((r, k) => (k % 2 ? { name: `导出/${r.base}.gpx`, text: gpx(r) } : { name: `导出/${r.base}.tcx`, text: tcx(r) }));
  mixed.push({ name: '导出/again_00_0.gpx', text: gpx(runs[0]) });
  mixed.push({ name: '导出/again_00_1.tcx', text: tcx(runs[1]) });
  mixed.push({ name: '导出/route.gpx', text: '<gpx version="1.1"><rte><rtept lat="30" lon="120"/><rtept lat="30.1" lon="120"/></rte></gpx>' });
  mixed.push({ name: '导出/shared.gpx', text: `<gpx version="1.1"><trk><trkseg>${Array.from({ length: 40 }, (_, i) => `<trkpt lat="${30 + i * 1e-4}" lon="120"/>`).join('')}</trkseg></trk></gpx>` });
  mixed.push({ name: '导出/broken.tcx', text: '这不是 <XML' });
  mixed.push({ name: '导出/a.fit', text: 'FIT' });
  mixed.push({ name: '说明.txt', text: '说明' });
  const out = { mixedZip: path.join(OUT, 'e2e_mixed.zip'), noHrZip: path.join(OUT, 'e2e_nohr_gpx.zip'), wrong: path.join(OUT, 'e2e_notes.txt'), loose: [] };
  writeFileSync(path.join(OUT, 'e2e_mixed.zip'), zip(mixed));
  // 没有心率、也没写运动类型的 GPX（Strava 导出别人的轨迹就是这样）
  writeFileSync(path.join(OUT, 'e2e_nohr_gpx.zip'), zip(runs.map((r) => ({ name: `${r.base}.gpx`, text: gpx(r, { flavor: 'bare', type: null }) }))));
  writeFileSync(path.join(OUT, 'e2e_notes.txt'), '这不是跑步记录');
  // 散着的 GPX：高驰的写法（带手表距离）；第一个存成 UTF-16，第二个带 BOM，第三个扩展名写成 .tcx
  mkdirSync(path.join(OUT, 'e2e_gpx'), { recursive: true });
  runs.forEach((r, k) => {
    const text = gpx(r, { flavor: 'gpxdata' });
    const name = k === 2 ? `${r.base}.tcx` : `${r.base}.gpx`;
    const data = k === 0 ? Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]) : k === 1 ? Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text)]) : Buffer.from(text);
    writeFileSync(path.join(OUT, 'e2e_gpx', name), data);
    out.loose.push(path.join(OUT, 'e2e_gpx', name));
  });
  return out;
}

const fixtures = makeFixtures();
console.log('端到端用的测试文件', { 混装: fixtures.mixedZip, 没有心率: fixtures.noHrZip, 散着的: `${fixtures.loose.length} 个，在 ${path.dirname(fixtures.loose[0])}` });
if (fixturesOnly) process.exit(0);

// 兄弟项目里同一场越野赛导出的 GPX 和 TCX（真实文件，只读；不在就跳过那一项）
const TRAIL = path.join(ROOT, '..', 'trail_run_analysis', 'data');
const trailPair = [path.join(TRAIL, '北京市_FUGA香山越野跑20261115082817(1).gpx'), path.join(TRAIL, '北京市_香山FUGA_越野跑20261115082817(1).tcx')];

const zip = zipArg || path.join(ROOT, 'tmp', readdirSync(path.join(ROOT, 'tmp')).find((f) => f.endsWith('.zip')));

const profile = path.join(ROOT, 'tmp', 'chrome-profile');
mkdirSync(profile, { recursive: true });
const proc = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--window-size=1280,900', 'about:blank'], { stdio: 'ignore' });

let info = null;
for (let i = 0; i < 100 && !info; i++) {
  await new Promise((r) => setTimeout(r, 200));
  try {
    info = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  } catch {
    info = null;
  }
}
if (!info) {
  proc.kill();
  throw new Error('Chrome 没有启动');
}
const ws = new WebSocket(info.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((res, rej) => ((ws.onopen = res), (ws.onerror = () => rej(new Error('ws')))));
let id = 0;
const pending = new Map();
const logs = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    const { res, rej } = pending.get(m.id);
    pending.delete(m.id);
    m.error ? rej(new Error(m.error.message)) : res(m.result);
  } else if (m.method === 'Runtime.exceptionThrown') logs.push('[异常] ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
  else if (m.method === 'Runtime.consoleAPICalled') logs.push(`[console.${m.params.type}] ` + m.params.args.map((a) => a.value ?? a.description).join(' '));
};
const send = (method, params = {}) =>
  new Promise((res, rej) => {
    const i = ++id;
    pending.set(i, { res, rej });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 一张截图最大这么多像素。超过的不存成一整张，改成滑动窗口：一窗一窗地截，相邻两窗重叠一点。
// 整页的长图缩小了看不清字，原样又大得没法看（看图的工具对单张图的边长有上限），所以一律切窗。
const WIN = { w: 1560, h: 1200, overlap: 120 };
const starts = (total, win, overlap) => {
  if (total <= win) return [0];
  const out = [];
  for (let at = 0; at + win < total; at += win - overlap) out.push(at);
  out.push(total - win);
  return out;
};
/** 截页面上的一块（clip 用页面坐标，scale 是放大倍数）。大的切成几窗，文件名是 名字_w1of3.png 这样。 */
const saveClip = async (name, clip) => {
  const scale = clip.scale || 1;
  const xs = starts(clip.width, WIN.w / scale, WIN.overlap / scale);
  const ys = starts(clip.height, WIN.h / scale, WIN.overlap / scale);
  const n = xs.length * ys.length;
  let k = 0;
  for (const y of ys) {
    for (const x of xs) {
      k++;
      const part = { x: clip.x + x, y: clip.y + y, width: Math.min(clip.width, WIN.w / scale), height: Math.min(clip.height, WIN.h / scale), scale };
      const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: part });
      const file = n === 1 ? name : name.replace(/\.png$/, `_w${k}of${n}.png`);
      writeFileSync(path.join(OUT, file), Buffer.from(r.data, 'base64'));
      console.log('截图', path.join(OUT, file), `${Math.round(part.width * scale)}×${Math.round(part.height * scale)}`);
    }
  }
};
const shot = async (name, full = false) => {
  if (full) {
    const m = await send('Page.getLayoutMetrics');
    return saveClip(name, { x: 0, y: 0, width: m.cssContentSize.width, height: Math.min(m.cssContentSize.height, 12000), scale: 1 });
  }
  const r = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(path.join(OUT, name), Buffer.from(r.data, 'base64'));
  console.log('截图', path.join(OUT, name));
};

// ── 一步一步的检查 ──────────────────────────────────────────────────

const checks = [];
/** 记一项检查：对就 ✔，不对就 ✖（脚本接着往下走，最后汇总）。 */
const check = (name, ok, detail) => {
  checks.push({ name, ok: !!ok });
  console.log(`${ok ? '✔' : '✖'} ${name}${detail === undefined ? '' : '  ' + (typeof detail === 'string' ? detail : JSON.stringify(detail))}`);
};
const Q = (sel) => JSON.stringify(sel);
const has = (sel) => evaluate(`!!document.querySelector(${Q(sel)})`);
const count = (sel) => evaluate(`document.querySelectorAll(${Q(sel)}).length`);
const st = (expr) => evaluate(`(() => { const s = window.__roadrun.state; return ${expr}; })()`);
/** 页面上看得见的字里有没有算坏了的数。 */
const garbled = () => evaluate(`(() => { const t = document.getElementById('app').innerText; const m = t.match(/.{0,24}(?:NaN|undefined|Infinity).{0,16}/); return m ? m[0] : ''; })()`);

/**
 * 画框外真正显示着的标注。页面上有两份（小字 sm、大字 lg），样式表按画的宽度挑一份显示；藏着的那份不算。
 * 返回 { size（显示的是哪一份）, tips（几条）, px（标注的字在屏幕上多大）, ink（画里刻度的字在屏幕上多大）, hidden（藏着的那份有几条）}。
 */
const shownTips = () =>
  evaluate(`(() => {
    const out = { size: '', tips: 0, px: 0, ink: 0, hidden: 0 };
    const r1 = (v) => Math.round(v * 10) / 10;
    for (const svg of document.querySelectorAll('svg.scroll-tips')) {
      const r = svg.getBoundingClientRect();
      const n = svg.querySelectorAll('g.tip').length;
      if (getComputedStyle(svg).display === 'none' || !(r.width > 0 && r.height > 0)) { out.hidden += n; continue; }
      out.size += (out.size ? '+' : '') + (svg.classList.contains('lg') ? 'lg' : 'sm');
      out.tips += n;
      const t = svg.querySelector('text');
      if (t) out.px = r1(parseFloat(getComputedStyle(t).fontSize) * r.width / svg.viewBox.baseVal.width);
    }
    const ink = document.querySelector('svg.scroll-ink');
    const tick = ink && ink.querySelector('.rule text:not(.unit)');
    if (tick) out.ink = r1(parseFloat(getComputedStyle(tick).fontSize) * ink.getBoundingClientRect().width / ink.viewBox.baseVal.width);
    return out;
  })()`);
/** 显示着的那份标注里，字互相压着的、伸出画面的（量的是屏幕上真实的文字框）。没有问题返回空数组。 */
const tipClash = () =>
  evaluate(`(() => {
    const svg = [...document.querySelectorAll('svg.scroll-tips')].find((s) => getComputedStyle(s).display !== 'none');
    if (!svg) return ['没有显示着的标注'];
    const wrap = document.querySelector('.tipwrap').getBoundingClientRect();
    const frame = document.querySelector('svg.scroll-ink rect.frame').getBoundingClientRect();
    const boxes = [...svg.querySelectorAll('g.tip')].map((g) => ({ key: g.dataset.key, r: g.querySelector('text').getBoundingClientRect() }));
    const bad = [];
    boxes.forEach((a, i) => {
      if (a.r.left < wrap.left - 1 || a.r.right > wrap.right + 1 || a.r.top < wrap.top - 1 || a.r.bottom > wrap.bottom + 1) bad.push(a.key + ' 的字出了画面');
      if (a.r.bottom > frame.top && a.r.top < frame.bottom) bad.push(a.key + ' 的字压进了画框');
      boxes.slice(i + 1).forEach((b) => { if (a.r.left < b.r.right && b.r.left < a.r.right && a.r.top < b.r.bottom && b.r.top < a.r.bottom) bad.push(a.key + ' 压着 ' + b.key); });
    });
    return bad;
  })()`);
/** 第一屏是不是两栏；答案栏顶上的色线和画框上沿各在哪儿（屏幕坐标）。 */
const lineUp = () =>
  evaluate(`(() => {
    const a = document.querySelector('.plate aside.answer'), f = document.querySelector('.plate svg.scroll-ink rect.frame'), main = document.querySelector('.plate-main');
    if (!a || !f || !main) return null;
    const ar = a.getBoundingClientRect(), fr = f.getBoundingClientRect(), mr = main.getBoundingClientRect();
    const r1 = (v) => Math.round(v * 10) / 10;
    return { twoCols: ar.left >= mr.right - 1, answerTop: r1(ar.top), frameTop: r1(fr.top), off: r1(ar.top - fr.top), main: Math.round(mr.width) };
  })()`);
/** 等画画完（长卷是一帧一帧画出来的，两秒多）。 */
const waitPainted = async () => {
  for (let i = 0; i < 100 && (await evaluate('window.__roadrun.painting()')); i++) await sleep(100);
  await sleep(100);
  return !(await evaluate('window.__roadrun.painting()'));
};

/**
 * 真的用鼠标点页面上的一个元素（先滚到看得见的地方，再在它的正中按下、松开）。
 * 返回 { found, hit, disabled }：hit 为假说明它被别的东西盖住了，点不到。
 */
const clickEl = async (sel) => {
  const p = await evaluate(`(() => {
    const e = document.querySelector(${Q(sel)});
    if (!e) return null;
    e.scrollIntoView({ block: 'center', inline: 'center' });
    const r = e.getBoundingClientRect();
    const x = r.x + r.width / 2, y = r.y + r.height / 2;
    const top = document.elementFromPoint(x, y);
    const act = e.closest('[data-act]');
    return { x, y, hit: !!top && (top === e || e.contains(top) || (!!act && top.closest('[data-act]') === act)), disabled: !!e.disabled };
  })()`);
  if (!p) return { found: false, hit: false, disabled: false };
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y, button: 'none', buttons: 0 });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', buttons: 1, clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(120);
  return { found: true, hit: p.hit, disabled: p.disabled };
};
const KEYS = { ArrowRight: 39, ArrowLeft: 37, Escape: 27 };
const press = async (key) => {
  const ev = { key, code: key, windowsVirtualKeyCode: KEYS[key], nativeVirtualKeyCode: KEYS[key] };
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...ev });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', ...ev });
  await sleep(120);
};
/** 等这一次读取和分析结束（phase 变成 ready 或 error）。 */
const waitDone = async () => {
  for (let i = 0; i < 600; i++) {
    const phase = await evaluate('window.__roadrun.state.phase');
    if (phase === 'ready' || phase === 'error') return phase;
    await sleep(200);
  }
  return 'timeout';
};
/** 走文件选择框换一份数据：files 是本机路径。等读完算完，返回 phase。 */
const pickFiles = async (files, selector = '#file-input') => {
  await evaluate('window.__smokeBefore = window.__roadrun.state.res || 0');
  const { root } = await send('DOM.getDocument');
  const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector });
  if (!nodeId) throw new Error(`页面上没有 ${selector}`);
  await send('DOM.setFileInputFiles', { nodeId, files });
  // 先等它真的开始读（上一份的结果被换掉），再等它结束
  for (let i = 0; i < 100; i++) {
    if (await evaluate('window.__roadrun.state.res !== window.__smokeBefore || window.__roadrun.state.phase === "loading" || window.__roadrun.state.phase === "error"')) break;
    await sleep(50);
  }
  return waitDone();
};
/** 做一件会让页面重新分析的事（划掉成绩、改设置），等它算完。算完的标志是长卷换了一幅（scrollKey 变了）。 */
const recomputed = async (act) => {
  const k0 = await evaluate('window.__roadrun.state.scrollKey');
  const r = await act();
  for (let i = 0; i < 200 && (await evaluate('window.__roadrun.state.scrollKey')) === k0; i++) await sleep(100);
  await sleep(200);
  return r;
};
/** 现在这份数据的概况。 */
const summaryOf = () =>
  st(`({ phase: s.phase, error: s.error, note: s.note, acts: s.acts.length, all: s.all.length, failed: s.all.filter((a) => !a.ok).length, gpx: s.acts.filter((a) => a.format === 'gpx').length, tcx: s.acts.filter((a) => a.format === 'tcx').length, byGps: s.acts.filter((a) => a.distSource === 'gps').length, dupes: (s.dupes || []).length, skipped: s.skipped.length, roads: s.res ? s.res.roads.length : 0, hrMax: s.res ? s.res.hrMax : null, five: s.report && s.report.latestIndex >= 0 ? s.res.timeline[s.report.latestIndex].predictions['5k'].time : null, flowers: s.scroll ? s.scroll.flowers.length : 0 })`);

try {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('DOM.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  // 这台机器的系统设置是“减少动态效果”，页面会跳过所有动画。这里要看的正是动画，所以让浏览器报告成没有这个要求
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await send('Page.navigate', { url: pathToFileURL(OUT_FILE).href });
  for (let i = 0; i < 50 && (await evaluate('document.readyState')) !== 'complete'; i++) await sleep(100);
  await sleep(1500); // 等首页的进场动画放完
  await shot('0_landing.png');
  check('首页：空画布、选文件和选文件夹的按钮、收 zip / TCX / GPX 的文件框', await evaluate(`!!document.querySelector('.landing .scroll-stage[data-act="pick"] canvas.scroll-paint') && !!document.querySelector('button[data-act="pick"]') && !!document.querySelector('button[data-act="pick-dir"]') && document.querySelector('#file-input').accept === '.zip,.tcx,.gpx' && document.querySelector('#dir-input').webkitdirectory === true`));
  // 进场动画：打开页面的第一次渲染带着 enter（邀请的字浮上来一次），这时候已经放完，字是不透明的
  const invite = () => evaluate(`(() => { const e = document.querySelector('.invite'); const cs = getComputedStyle(e); return { enter: !!document.querySelector('main.landing.enter'), opacity: cs.opacity, anim: cs.animationName, ask: e.querySelector('.ask').getBoundingClientRect().height > 0 }; })()`);
  const invite0 = await invite();
  check('首页：邀请的字在画布中间，进场动画放完以后是不透明的', invite0.enter && invite0.opacity === '1' && invite0.ask, invite0);
  // 答案栏（这里是导出办法）顶上的色线对着画框上沿
  const landingLine = await lineUp();
  check('首页：右栏顶上的色线对着画框上沿（差不到 2 像素），标题是“怎么导出跑步记录”', landingLine && landingLine.twoCols && Math.abs(landingLine.off) <= 2 && (await evaluate(`document.querySelector('.howto .when b').textContent`)) === '怎么导出跑步记录', landingLine);
  // 首页右栏：各家手表、App 的导出办法。真的点一家别的，步骤要跟着换
  const brands = await evaluate(`[...document.querySelectorAll('.howto .brands button[data-act="brand"]')].map((b) => ({ k: b.dataset.k, on: b.getAttribute('aria-pressed') === 'true' }))`);
  check('首页右栏是导出办法：一排牌子，选中一家，下面是它的步骤', brands.length >= 4 && brands.filter((b) => b.on).length === 1 && (await count('.howto .guide ol li')) >= 2, brands);
  const stepsBefore = await evaluate(`document.querySelector('.howto .guide ol').innerText`);
  const other = brands.find((b) => !b.on) || {};
  const hitBrand = await clickEl(`.howto .brands button[data-k="${other.k}"]`);
  // 点完首页整页重画了：邀请的字不能再从透明浮上来一遍（重画以后不带 enter，没有动画，立刻就是不透明的）
  const invite1 = await invite();
  check('首页重画以后（点了另一家）：邀请的字还在，不重新播进场动画', !invite1.enter && invite1.opacity === '1' && invite1.anim === 'none' && invite1.ask, invite1);
  const stepsAfter = await evaluate(`({ on: (document.querySelector('.howto .brands button[aria-pressed="true"]') || { dataset: {} }).dataset.k, text: document.querySelector('.howto .guide ol').innerText, overflow: document.documentElement.scrollWidth - innerWidth })`);
  check('首页：点另一家，步骤换成那一家的，页面不横向溢出', hitBrand.hit && stepsAfter.on === other.k && stepsAfter.text !== stepsBefore && stepsAfter.overflow <= 1, { 点到了: hitBrand.hit, 选中: stepsAfter.on, overflow: stepsAfter.overflow });
  const stacked = await evaluate(`(() => { const c = [...document.querySelectorAll('.howto .gcol')].map((e) => e.getBoundingClientRect()); return c.length === 2 && c[1].top >= c[0].bottom - 1 && Math.abs(c[0].left - c[1].left) < 1; })()`);
  check('首页右栏窄：“一次全导出来”和“只导几条”上下排', stacked);
  await shot('21_guide_landing.png');

  // ── 1. 真的拖一次：把 zip 拖到画布正中，经过时画布应当亮一圈，松手应当开始读。
  // 拖放事件发不出去、或者页面没反应，就退回文件选择框，并把情况报出来
  const t0 = Date.now();
  const mid = await evaluate(`(() => { const r = document.querySelector('.scroll-stage').getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
  const drag = { items: [], files: [zip], dragOperationsMask: 1 };
  let dropWorked = false;
  try {
    await send('Input.dispatchDragEvent', { type: 'dragEnter', ...mid, data: drag });
    await send('Input.dispatchDragEvent', { type: 'dragOver', ...mid, data: drag });
    const lit = await evaluate(`document.getElementById('app').classList.contains('dropping')`);
    // 亮的那一圈虚线框住的是画框本身（不是连左边刻度的留白一起框），四边离画框一样远
    const ring = await evaluate(`(() => {
      const stage = document.querySelector('.scroll-stage'), cs = getComputedStyle(stage, '::after');
      const s = stage.getBoundingClientRect(), f = document.querySelector('svg.scroll-ink rect.frame').getBoundingClientRect();
      const left = s.left + parseFloat(cs.left), top = s.top + parseFloat(cs.top);
      const r1 = (v) => Math.round(v * 10) / 10;
      return { display: cs.display, outline: cs.outlineStyle, offset: cs.outlineOffset, stageOutline: getComputedStyle(stage).outlineStyle, dLeft: r1(left - f.left), dTop: r1(top - f.top), dRight: r1(left + parseFloat(cs.width) - f.right), dBottom: r1(top + parseFloat(cs.height) - f.bottom) };
    })()`);
    check('拖文件经过：虚线框正好框住画框（四边各差不到 1.5 像素），不再画在连刻度留白的整块上', ring.display !== 'none' && ring.outline === 'dashed' && ring.stageOutline === 'none' && [ring.dLeft, ring.dTop, ring.dRight, ring.dBottom].every((d) => Math.abs(d) <= 1.5), ring);
    await shot('18_dropping.png');
    await send('Input.dispatchDragEvent', { type: 'drop', ...mid, data: drag });
    await sleep(150);
    const after = await evaluate(`({ phase: window.__roadrun.state.phase, lit: document.getElementById('app').classList.contains('dropping'), url: location.href.slice(-12) })`);
    dropWorked = after.phase !== 'idle';
    console.log('拖放文件', { 经过时亮了: lit, 松手后: after, 有反应: dropWorked });
    check('拖文件：经过时画布亮一圈，松手后不亮了，开始读', lit && !after.lit && dropWorked);
  } catch (e) {
    console.log('拖放事件发不出去：', e.message);
  }
  if (!dropWorked) {
    const { root } = await send('DOM.getDocument');
    const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#file-input' });
    await send('DOM.setFileInputFiles', { nodeId, files: [zip] });
  }
  await waitDone();
  const summary = await evaluate(`(() => { const s = window.__roadrun.state; return { phase: s.phase, error: s.error, acts: s.acts.length, roads: s.res && s.res.roads.length, hrMax: s.res && s.res.hrMax, periods: s.report && s.report.periods.length, svgs: document.querySelectorAll('svg.chart').length }; })()`);
  console.log(`载入+分析 ${((Date.now() - t0) / 1000).toFixed(1)} 秒`, summary);
  check('真实的导出 zip：读完算完，出了报告', summary.phase === 'ready' && summary.roads > 0, summary);
  check('报告的骨架：一幅画、右栏的答案、四行、四扇门、右缘的拇指索引', (await has('#plate figure.handscroll canvas.scroll-paint')) && (await has('#plate aside.answer')) && (await count('section.row')) === 4 && (await count('.doors button.door')) === 4 && (await count('.thumb a')) === 5);
  // 画框外的标注：只数真正显示着的那一份（页面上有小字、大字两份，藏着的不算）。1280 宽的窗口里画只有约 790 宽，
  // 显示的应当是大字那份，至少 3 条，字在屏幕上不小于 11 像素，互相不压、不出画面
  const tips1280 = await shownTips();
  const clash1280 = await tipClash();
  check('1280 宽：画框外显示着标注（至少 3 条，是大字那一份，字不小于 11 像素），画下面有图例', tips1280.tips >= 3 && tips1280.size === 'lg' && tips1280.px >= 11 && (await count('.scroll-key li')) >= 5, { ...tips1280, 图例: await count('.scroll-key li') });
  check('1280 宽：显示着的标注互相不压，不出画面，不压进画框', clash1280.length === 0, clash1280);
  check('1280 宽：画里刻度的字也跟着放大了（屏幕上不小于 10 像素）', tips1280.ink >= 10, tips1280.ink);
  const line1280 = await lineUp();
  check('1280 宽：画和答案栏并排，答案栏顶上的色线对着画框上沿（差不到 2 像素）', line1280 && line1280.twoCols && Math.abs(line1280.off) <= 2, line1280);
  // 图例里显示着的，正好是这一档标注里没摆下的，加上常显的那几条
  const keyShown = await evaluate(`[...document.querySelectorAll('.scroll-key li')].map((li) => ({ cls: li.className, shown: getComputedStyle(li).display !== 'none' && li.getBoundingClientRect().height > 0 }))`);
  check('1280 宽：图例里只显示大字那份标注没摆下的（drop-lg）和常显的，别的收着', keyShown.every((li) => li.shown === /\b(always|drop-lg)\b/.test(li.cls)), keyShown);

  // 长卷是一帧一帧画出来的：画到一半截一张，再量画完用了多久、中间最长的一帧卡了多久
  await sleep(700);
  await shot('16_painting.png');
  const painting = await evaluate(`new Promise((done) => {
    const app = window.__roadrun;
    const t0 = performance.now();
    let last = t0, worst = 0, frames = 0;
    const tick = () => { const now = performance.now(); worst = Math.max(worst, now - last); last = now; frames++; if (app.painting()) requestAnimationFrame(tick); else done({ restMs: Math.round(now - t0), frames, worstFrameMs: Math.round(worst) }); };
    requestAnimationFrame(tick);
  })`);
  console.log('读入后把画画完（从截图那一刻算起）', painting);

  // ── 2. 报告页顶上也能翻出“怎么导出记录” ──
  const gOpen = await clickEl('.band button[data-act="toggle"][data-k="guide"]');
  check('报告页：点顶上的“怎么导出记录”，导出办法摊开在画的上面', gOpen.hit && (await has('.guide-panel .guide ol li')) && (await count('.guide-panel .brands button')) >= 4, gOpen);
  const gp = await evaluate(`(() => {
    const h = document.querySelector('.guide-panel h3'), b = document.querySelector('.guide-panel > button[data-act="toggle"]');
    const hr = h.getBoundingClientRect(), br = b.getBoundingClientRect();
    const cols = [...document.querySelectorAll('.guide-panel .gcol')].map((e) => e.getBoundingClientRect());
    const panel = document.querySelector('.guide-panel').getBoundingClientRect();
    return { title: h.textContent, gap: Math.round(br.left - hr.right), sameRow: br.top < hr.bottom && br.bottom > hr.top, cols: cols.length, sideBySide: cols.length === 2 && cols[1].left >= cols[0].right && Math.abs(cols[0].top - cols[1].top) < 1, used: cols.length ? Math.round(((cols[cols.length - 1].right - cols[0].left) / panel.width) * 100) : 0 };
  })()`);
  check('报告页的导出办法：标题是“怎么导出跑步记录”，“收起”紧挨在标题右边（同一行，隔不到 40 像素）', gp.title === '怎么导出跑步记录' && gp.sameRow && gp.gap >= 0 && gp.gap <= 40, gp);
  check('报告页的导出办法：“一次全导出来”和“只导几条”并排成两栏，占满面板的宽度', gp.sideBySide && gp.used >= 95, gp);
  await shot('21_guide_report.png');
  const gClose = await clickEl('.guide-panel > button[data-act="toggle"][data-k="guide"]');
  check('报告页：点“收起”，导出办法收起来', gClose.hit && !(await has('.guide-panel')), gClose);

  // ── 3. 性能：整页重画一次要多久（画好的那张 canvas 应当被留下来），长卷在屏幕上时每秒能画几帧
  await evaluate('window.scrollTo(0, 0)');
  await sleep(300);
  const perf = await evaluate(`new Promise((done) => {
    const app = window.__roadrun;
    const before = document.querySelector('canvas.scroll-paint');
    const times = [];
    for (let i = 0; i < 5; i++) { const t = performance.now(); app.draw(); document.body.offsetHeight; times.push(performance.now() - t); }
    const kept = document.querySelector('canvas.scroll-paint') === before;
    let frames = 0;
    const t0 = performance.now();
    const tick = () => { frames++; if (performance.now() - t0 < 2000) requestAnimationFrame(tick); else done({ redrawMs: times.map((x) => Math.round(x)), keptCanvas: kept, fps: Math.round((frames * 1000) / (performance.now() - t0)) }); };
    requestAnimationFrame(tick);
  })`);
  console.log('性能', perf);
  check('整页重画：画好的那张 canvas 留着，不重画', perf.keptCanvas);
  // 连着往下滚两秒，看带滤镜的图表滚进来时每秒还能画几帧
  const scrollFps = await evaluate(`new Promise((done) => {
    let frames = 0;
    const t0 = performance.now();
    const tick = () => { frames++; window.scrollBy(0, 28); if (performance.now() - t0 < 2500) requestAnimationFrame(tick); else done(Math.round((frames * 1000) / (performance.now() - t0))); };
    requestAnimationFrame(tick);
  })`);
  console.log('滚动时帧率', scrollFps);
  // 回到顶上歇一秒再量一次：分清是刚重画完那一下慢，还是长卷在屏幕上时一直慢
  await evaluate('window.scrollTo(0, 0)');
  await sleep(1500);
  const idleFps = await evaluate(`new Promise((done) => {
    let frames = 0;
    const t0 = performance.now();
    const tick = () => { frames++; if (performance.now() - t0 < 2000) requestAnimationFrame(tick); else done(Math.round((frames * 1000) / (performance.now() - t0))); };
    requestAnimationFrame(tick);
  })`);
  // 强迫它把油画从头再画一遍（改掉旧 canvas 的 key），量整个过程：多久、多少帧、最长的一帧
  const repaint = await evaluate(`new Promise((done) => {
    const app = window.__roadrun;
    document.querySelector('canvas.scroll-paint').dataset.key = 'x';
    const t0 = performance.now();
    app.draw();
    let last = performance.now(), worst = last - t0, frames = 0;
    const tick = () => { const now = performance.now(); worst = Math.max(worst, now - last); last = now; frames++; if (app.painting()) requestAnimationFrame(tick); else done({ ms: Math.round(now - t0), frames, worstFrameMs: Math.round(worst) }); };
    requestAnimationFrame(tick);
  })`);
  console.log('长卷在屏幕上静置时帧率', idleFps, '；把油画从头再画一遍', repaint);
  await shot('1_report_full.png', true);
  // 单张图按实际大小截（整页图缩小后看不清）；scale 是放大倍数
  const shotEl = async (sel, name, { scale = 1, part = null } = {}) => {
    const r = await evaluate(`(() => { const e = document.querySelector(${Q(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height }; })()`);
    if (!r || !(r.width > 0 && r.height > 0)) return check(`截图 ${name}：页面上有 ${sel}`, false);
    if (part) (r.x += r.width * part[0]), (r.y += r.height * part[1]), (r.width *= part[2]), (r.height *= part[3]);
    await saveClip(name, { ...r, scale });
  };
  await shotEl('figure.handscroll', '13_scroll.png');
  await shotEl('.tipwrap', '13_scroll_callouts.png', { scale: 1.5 });
  await shotEl('.scroll-stage', '13_scroll_zoom_a.png', { scale: 2, part: [0.22, 0, 0.5, 1] });
  await shotEl('.scroll-stage', '13_scroll_zoom_b.png', { scale: 2, part: [0.55, 0, 0.45, 1] });
  await shotEl('.scroll-stage', '13_scroll_bank.png', { scale: 2.5, part: [0.05, 0.72, 0.5, 0.26] });
  // 真的拖一次游标：在画上按住，从靠右的地方一路拖到左边三分之一处，再松手
  await evaluate('window.scrollTo(0, 0)');
  await sleep(100);
  const stage = await evaluate(`(() => { const r = document.querySelector('svg.scroll-ink').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
  const py = Math.round(stage.y + stage.h * 0.3);
  const px = (f) => Math.round(stage.x + stage.w * f);
  const seen = [];
  const where = async () => seen.push(await evaluate('window.__roadrun.state.report.cursorIndex'));
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: px(0.9), y: py, button: 'none', buttons: 0 });
  await where();
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: px(0.9), y: py, button: 'left', buttons: 1, clickCount: 1 });
  await where();
  for (let f = 0.88; f > 0.32; f -= 0.02) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: px(f), y: py, button: 'left', buttons: 1 });
    await where();
  }
  await shot('19_dragging.png');
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: px(0.33), y: py, button: 'left', buttons: 0, clickCount: 1 });
  await where();
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: px(0.6), y: py, button: 'none', buttons: 0 });
  await where();
  const visited = seen.filter((v, k) => k === 0 || v !== seen[k - 1]);
  const selected = await evaluate('String(getSelection()).length');
  console.log('拖游标', { 按下前: seen[0], 按下后: seen[1], 一路经过的周: visited.length - 1, 松手时: seen.at(-2), 松手后再挪: seen.at(-1), 选中了字: selected });
  check('拖游标：按下就动，一路跟着走，松手以后再挪不动，没有选中页面上的字', visited.length - 1 >= 3 && seen.at(-1) === seen.at(-2) && selected === 0);
  const compare = await evaluate(`({ periods: window.__roadrun.state.report.periods.length, cursors: document.querySelectorAll('svg.scroll-ink .cursors line').length, now: !!document.querySelector('aside.answer button[data-act="now"]'), pin: !!document.querySelector('aside.answer button[data-act="pin"]'), delta: !!document.querySelector('aside.answer .delta'), other: document.querySelectorAll('#q1 td.o').length, diff: !!document.querySelector('#q2 .hrdiff') })`);
  check('游标不在现在：两个时刻并排比（画上两根游标，答案栏有“回到现在”，预测表多一列，心率色带多一排）', compare.periods === 2 && compare.cursors === 2 && compare.now && compare.pin && compare.delta && compare.other > 0 && compare.diff, compare);
  const backNow = await clickEl('aside.answer button[data-act="now"]');
  check('点“回到现在”：回到一个时刻', backNow.hit && (await st('s.cursor')) === null && (await st('s.report.periods.length')) === 1);
  // ◀ ▶
  const stepBack = await clickEl('aside.answer button[data-act="step"][data-d="-1"]');
  const afterStep = await st('({ cursor: s.report.cursorIndex, latest: s.report.latestIndex })');
  check('点 ◀：往前挪一周', stepBack.hit && afterStep.cursor < afterStep.latest, afterStep);
  await clickEl('aside.answer button[data-act="step"][data-d="1"]');
  check('点 ▶：又回到现在，▶ 变灰', (await st('s.report.cursorIndex === s.report.latestIndex')) && (await evaluate(`document.querySelector('aside.answer button[data-act="step"][data-d="1"]').disabled`)));

  // 传统图表模式
  await clickEl('label.switch:has(input[data-act="plain"])');
  await sleep(200);
  await shotEl('figure.handscroll', '20_plain.png');
  await shotEl('.scroll-stage', '20_plain_zoom.png', { scale: 2, part: [0.22, 0, 0.5, 1] });
  const plainInfo = await evaluate(`({ plain: window.__roadrun.state.plain, svg: !!document.querySelector('svg.scroll-plain'), canvasHidden: getComputedStyle(document.querySelector('canvas.scroll-paint')).visibility, inkSwitch: !!document.querySelector('input[data-act="ink"]'), tips: document.querySelectorAll('svg.scroll-tips g.tip').length })`);
  console.log('传统图表', plainInfo);
  check('传统图表：换成线、点、面积，油画藏起来（没重画），没有墨线开关，标注还在', plainInfo.plain === true && plainInfo.svg && plainInfo.canvasHidden === 'hidden' && !plainInfo.inkSwitch && plainInfo.tips >= 3, plainInfo);
  await clickEl('label.switch:has(input[data-act="plain"])');
  await sleep(150);
  check('再点一次回到油画', (await st('s.plain')) === false && !(await has('svg.scroll-plain')));
  // 关掉墨线：只看画
  await clickEl('label.switch:has(input[data-act="ink"])');
  await sleep(150);
  await shotEl('figure.handscroll', '17_no_ink.png');
  check('关掉墨线：山脊那几条线收起来，图例还看得到', (await st('s.ink')) === false && (await has('.scroll-stage.no-ink')) && (await evaluate(`getComputedStyle(document.querySelector('.scroll-stage .ridge')).display`)) === 'none' && (await evaluate(`[...document.querySelectorAll('.scroll-key li')].some((li) => li.getBoundingClientRect().height > 0)`)));
  await clickEl('label.switch:has(input[data-act="ink"])');
  await sleep(150);

  // ── 4. 答案栏和往下四行
  await shotEl('aside.answer', '7_answer.png');
  await shotEl('#q1', '8_q1.png');
  await shotEl('#q2 .chart-wrap', '8_hrpace.png');
  await shotEl('#q2', '9_q2.png');
  await shotEl('#q3 svg.strides', '10_strides.png');
  await shotEl('#q3 .duo', '11_form_curves.png');
  await shotEl('#q4', '12_q4.png');
  check('答案栏：5 公里的大字、别的距离', (await has('aside.answer .lead svg.bignum')) && (await count('aside.answer .others div')) >= 1);
  check('四行各有凭据：预测表和能力曲线、心率色带和曲线、脚印图和步频步幅曲线、回测', (await has('#q1 table.times')) && (await has('#q1 svg.chart.ability')) && (await has('#q2 .hrband')) && (await has('#q2 svg.chart')) && (await has('#q3 svg.chart.strides')) && (await count('#q3 .duo svg.chart')) === 2 && (await has('#q4 .doors')));
  // 把游标挪到大约三分之一处的那一周：答案栏和下面几行变成“那一周”对“现在”
  const picked = await evaluate(`(() => { const w = document.querySelectorAll('.weeks rect'); const r = w[Math.floor(w.length / 3)]; r.dispatchEvent(new MouseEvent('click', { bubbles: true })); const s = window.__roadrun.state; return { cursor: s.cursor, periods: s.report.periods.length, canvas: !!document.querySelector('canvas.scroll-paint') }; })()`);
  console.log('挪游标后', picked);
  await evaluate('window.scrollTo(0, 0)');
  await sleep(200);
  await shot('14_compare_top.png');
  await shotEl('aside.answer', '14_compare_answer.png');
  await shotEl('#q1', '14_compare_q1.png');
  await shotEl('#q2', '14_compare_hrpace.png');
  // 把这一周定成对照，再改回来
  const pin = await clickEl('aside.answer button[data-act="pin"]');
  const pinned = await st('({ ref: s.ref, cursor: s.cursor })');
  check('点“拿这一周当对照”：对照换成这一周', pin.hit && pinned.ref === picked.cursor, pinned);
  const unpin = await clickEl('aside.answer button[data-act="unpin"]');
  check('点“对照改回现在”', unpin.hit && (await st('s.ref')) === null);
  // 展开其它曲线
  const fold = await clickEl('.strips button[data-k="strips"]');
  await sleep(200);
  check('展开“更多随时间变的曲线”', fold.hit && (await count('.strips.open svg.chart')) >= 3, { 图: await count('.strips.open svg.chart') });
  await shotEl('.strips', '15_strips.png');
  await clickEl('.strips button[data-k="strips"]');
  check('再点一次合上', !(await has('.strips.open')) && (await count('.strips svg.chart')) === 0);
  await evaluate(`document.querySelector('button[data-act="now"]')?.click()`);
  await sleep(150);
  // 报告开头（画 + 答案栏）按实际大小截一张
  await evaluate('window.scrollTo(0, 0)');
  await sleep(200);
  await shot('5_top.png');

  // 第四行底下的四扇门：一扇一扇真的点开
  for (const [k, panel] of [
    ['pbs', '.panels section.panel.pbs'],
    ['acts', '.panels section.panel.activities'],
    ['settings', '.panels section.panel.overview'],
    ['methods', '.panels section.panel.about'],
  ]) {
    const c = await clickEl(`.doors button.door[data-k="${k}"]`);
    await sleep(150);
    const ok = c.hit && (await has(panel)) && (await evaluate(`document.querySelector('.doors button.door[data-k="${k}"]').getAttribute('aria-expanded')`)) === 'true';
    check(`门：${k} 点开了`, ok, c);
    await evaluate(`document.querySelector(${Q(panel)})?.scrollIntoView()`);
    await sleep(150);
    await shot(`6_door_${k}.png`);
  }
  check('四扇门都开着：最好成绩里有“不算”，活动表有行，设置里有三个输入和“重新算”', (await count('.panel.pbs button[data-act="exclude"]')) > 0 && (await count('table.acts tr[data-act="detail"]')) > 0 && (await has('form.settings input[name="hrMax"]')) && (await has('form.settings input[name="hrRest"]')) && (await has('form.settings select[name="windowDays"]')) && (await has('form.settings button[data-act="recompute"]')));
  const closeDoor = await clickEl('.doors button.door[data-k="methods"]');
  check('门：再点一次合上，别的门不受影响', closeDoor.hit && !(await has('.panel.about')) && (await has('.panel.activities')));
  // 活动表：换成“全部”
  const before = await count('table.acts tbody tr');
  await clickEl('.panel.activities input[data-act="filter"][data-v="all"]');
  check('活动表：点“全部”，越野、室内这些也列出来', (await st('s.filter')) === 'all' && (await count('table.acts tbody tr')) >= before, { 路跑: before, 全部: await count('table.acts tbody tr') });
  // 打开一次跑步的检查图（点活动表里的一行）
  const row = await clickEl('table.acts tr[data-act="detail"]');
  await sleep(300);
  check('点活动表里的一行：画下面出那次跑步的检查图', row.hit && (await has('.plate-main .detail svg.chart')) && (await has('table.acts tr.active')));
  await evaluate(`document.querySelector('.detail').scrollIntoView()`);
  await shot('2_detail.png');
  const closeDetail = await clickEl('.detail button[data-act="close-detail"]');
  check('点“关掉”：检查图收起来', closeDetail.hit && !(await has('.detail')));
  // 点画上的一朵花
  const flower = await evaluate(`(() => { const c = document.querySelector('svg.scroll-ink .hits circle'); if (!c) return null; c.dispatchEvent(new MouseEvent('click', { bubbles: true })); return { id: c.dataset.id, detail: window.__roadrun.state.detailId, shown: !!document.querySelector('.detail') }; })()`);
  check('点画上的一朵花：也出检查图', flower && flower.detail === flower.id && flower.shown, flower);
  await evaluate(`document.querySelector('.detail button[data-act="close-detail"]')?.click()`);
  // 划掉一个假成绩再恢复（会重新算两遍）
  const exKey = await evaluate(`(document.querySelector('.panel.pbs button[data-act="exclude"]') || { dataset: {} }).dataset.key || ''`);
  if (exKey) {
    await recomputed(() => clickEl('.panel.pbs button[data-act="exclude"]'));
    const ex = await st('({ excluded: s.settings.excludeEfforts, open: s.open.pbs })');
    check('最好成绩：点“不算”，重新算过，门还开着，可以恢复', ex.excluded.length === 1 && ex.excluded[0] === exKey && ex.open && (await has('.panel.pbs button[data-act="unexclude"]')), ex);
    await recomputed(() => clickEl('.panel.pbs button[data-act="unexclude"]'));
    check('最好成绩：点“恢复”', (await st('s.settings.excludeEfforts.length')) === 0 && !(await has('.panel.pbs button[data-act="unexclude"]')));
  }
  // 设置：改最大心率，重新算
  const hr0 = await st('s.res.hrMax');
  await evaluate(`document.querySelector('form.settings input[name="hrMax"]').value = '200'`);
  await recomputed(() => clickEl('form.settings button[data-act="recompute"]'));
  check('设置：最大心率填 200，点“重新算”', (await st('s.res.hrMax')) === 200 && (await evaluate(`document.querySelector('form.settings input[name="hrMax"]').value`)) === '200', { 原来: hr0 });
  await evaluate(`document.querySelector('form.settings input[name="hrMax"]').value = ''`);
  await recomputed(() => clickEl('form.settings button[data-act="recompute"]'));
  check('设置：清空再算，回到从数据里估的', (await st('s.res.hrMax')) === hr0);
  // 右缘的拇指索引：点一个标签跳到那一行，滚到哪一节哪个标签变黑
  const thumb = await clickEl('.thumb a[href="#q3"]');
  await sleep(1200);
  const jumped = await evaluate(`({ top: Math.round(document.querySelector('#q3').getBoundingClientRect().top), on: (document.querySelector('.thumb a.on') || { getAttribute: () => '' }).getAttribute('href') })`);
  check('拇指索引：点“步子”跳到第三行，那个标签变黑', thumb.hit && Math.abs(jumped.top) < 200 && jumped.on === '#q3', jumped);
  check('真实数据的整页：看得见的字里没有算坏了的数', !(await garbled()), await garbled());

  // 窄屏
  await send('Emulation.setDeviceMetricsOverride', { width: 420, height: 900, deviceScaleFactor: 1, mobile: true });
  await evaluate('window.scrollTo(0, 0)');
  await sleep(300);
  await shot('3_narrow.png');
  const narrow = await evaluate(`({ overflow: document.documentElement.scrollWidth - innerWidth, thumb: getComputedStyle(document.querySelector('.thumb')).display, figure: Math.round(document.querySelector('figure.handscroll').getBoundingClientRect().width) })`);
  console.log('窄屏', narrow);
  check('窄屏：页面不横向溢出', narrow.overflow <= 1, narrow);
  // 窄屏上的导出办法：从页面状态里打开（工具条在窄屏上可能收起来了），不能把页面撑宽
  await evaluate(`window.__roadrun.actions.toggle({ k: 'guide' })`);
  await sleep(300);
  await shot('3_narrow_guide.png');
  check('窄屏上的导出办法：摊得开，页面不横向溢出', (await has('.guide-panel .guide ol li')) && (await evaluate('document.documentElement.scrollWidth - innerWidth')) <= 1);
  await evaluate(`window.__roadrun.actions.toggle({ k: 'guide' })`);
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await evaluate('window.scrollTo(0, 0)');
  await sleep(300);

  // ── 5. 换数据：各种文件走一遍文件选择框 ──
  // 5a. TCX 和 GPX 混装的 zip，里面还有重复的、读不了的、不认识的
  let phase = await pickFiles([fixtures.mixedZip]);
  let s = await summaryOf();
  console.log('混装 zip', s);
  check('混装 zip：27 次跑步一次不多一次不少（15 个 TCX、12 个 GPX，GPX 的距离按坐标算）', phase === 'ready' && s.acts === 27 && s.tcx === 15 && s.gpx === 12 && s.byGps === 12 && s.roads === 27, s);
  check('混装 zip：2 份重复的只算一次，3 个读不了，2 个不认识的跳过', s.dupes === 2 && s.failed === 3 && s.skipped === 2, s);
  check('混装 zip：画上 27 朵花，答案栏有 5 公里的大字', s.flowers === 27 && (await count('svg.scroll-ink .hits circle')) === 27 && (await has('aside.answer .lead svg.bignum')));
  check('混装 zip：有文件没读进来，画下面有一句交代', await evaluate(`/broken\\.tcx|route\\.gpx|shared\\.gpx/.test((document.querySelector('.plate-main .note') || { textContent: '' }).textContent)`), await evaluate(`(document.querySelector('.plate-main .note') || { textContent: '' }).textContent`));
  check('混装 zip：页面上没有算坏了的数', !(await garbled()), await garbled());
  const fiveMixed = s.five;
  // 四扇门的开合是跟着页面走的（刚才开着“活动”和“设置”）：读不了的三个文件在“全部”里各占一行，写着原因
  const failedRows = await evaluate(`[...document.querySelectorAll('table.acts tr.faint td[colspan]')].map((td) => td.textContent)`);
  check('混装 zip：读不了的三个文件列在全部活动里，各写着原因', failedRows.length === 3 && failedRows.some((t) => /route\.gpx：这是规划好的路线/.test(t)) && failedRows.some((t) => /shared\.gpx：轨迹点没有时间/.test(t)) && failedRows.some((t) => /broken\.tcx：不是 TCX 也不是 GPX/.test(t)), failedRows);
  const gpxRow = await clickEl('table.acts tr[data-act="detail"][data-id$=".gpx"]');
  check('混装 zip：GPX 来的那次跑步也点得开', gpxRow.hit && /\.gpx$/.test((await st('s.detailId')) || '') && (await count('.detail svg.chart')) >= 2);
  await evaluate('window.scrollTo(0, 0)');
  await sleep(200);
  await waitPainted();
  await shot('22_e2e_mixed.png');

  // 5b. 散着选 27 个 GPX（高驰的写法，带手表距离；有 UTF-16 的、带 BOM 的、扩展名写错的）
  phase = await pickFiles(fixtures.loose);
  s = await summaryOf();
  console.log('散着的 GPX', s);
  check('散着的 GPX：27 个都读进来了（按内容认格式），距离用手表的', phase === 'ready' && s.acts === 27 && s.gpx === 27 && s.byGps === 0 && s.failed === 0 && s.dupes === 0, s);
  check('散着的 GPX：和混装那份是同一批跑步，5 公里的预测差不到 1%', s.five > 0 && fiveMixed > 0 && Math.abs(s.five / fiveMixed - 1) < 0.01, { 这一份: s.five, 混装: fiveMixed });
  check('散着的 GPX：没有要交代的，也没有上一份留下的检查图', !(await has('.plate-main .note')) && !(await has('.detail')));
  await waitPainted();
  await shot('22_e2e_gpx.png');

  // 5c. 没有心率的 GPX
  phase = await pickFiles([fixtures.noHrZip]);
  s = await summaryOf();
  console.log('没有心率的 GPX', s);
  const answerText = await evaluate(`(document.querySelector('aside.answer') || { innerText: '' }).innerText`);
  check('没有心率的 GPX：读得进来，27 次路跑，画上有花', phase === 'ready' && s.acts === 27 && s.roads === 27 && s.flowers === 27 && (await has('figure.handscroll canvas.scroll-paint')), s);
  check('没有心率的 GPX：答案栏说的是没有心率，不给预测', /没有心率/.test(answerText) && !/没有路跑/.test(answerText) && !(await has('aside.answer svg.bignum')), answerText.replace(/\s+/g, ' ').slice(0, 80));
  check('没有心率的 GPX：页面上没有算坏了的数', !(await garbled()), await garbled());
  const flower2 = await evaluate(`(() => { const c = document.querySelector('svg.scroll-ink .hits circle'); if (!c) return null; c.dispatchEvent(new MouseEvent('click', { bubbles: true })); return { shown: !!document.querySelector('.detail'), text: document.getElementById('app').innerText.match(/.{0,20}(?:NaN|undefined).{0,12}/) }; })()`);
  check('没有心率的 GPX：点一朵花，检查图打得开，里面也没有算坏了的数', flower2 && flower2.shown && !flower2.text, flower2);
  await evaluate(`document.querySelector('.detail button[data-act="close-detail"]')?.click()`);
  await evaluate('window.scrollTo(0, 0)');
  await sleep(200);
  await waitPainted();
  await shot('22_e2e_nohr.png');

  // 5d. 真实文件：同一场越野赛的 GPX 和 TCX（只算一次；越野不是路跑）
  if (trailPair.every((f) => existsSync(f))) {
    phase = await pickFiles(trailPair);
    s = await summaryOf();
    console.log('真实的越野 GPX + TCX', s);
    const text = await evaluate(`document.getElementById('app').innerText`);
    check('真实的越野 GPX + TCX：两个文件都读了，同一场比赛只算一次，不是路跑', phase === 'ready' && s.all === 2 && s.acts === 1 && s.dupes === 1 && s.roads === 0, s);
    check('真实的越野 GPX + TCX：页面说的是没有路跑（不是没有心率），没有算坏了的数', /没有路跑/.test(text) && !/没有心率/.test(await evaluate(`(document.querySelector('aside.answer') || { innerText: '' }).innerText`)) && !(await garbled()), await garbled());
    await waitPainted();
    await shot('22_e2e_trail.png');
  } else console.log('没有 ../trail_run_analysis/data 里的真实越野文件，跳过这一项');

  // 5e. 选错了文件：回到首页，说清楚；再选对的还能用
  phase = await pickFiles([fixtures.wrong]);
  const wrong = await evaluate(`({ phase: window.__roadrun.state.phase, error: (document.querySelector('.error') || { textContent: '' }).textContent, landing: !!document.querySelector('.landing .scroll-stage[data-act="pick"]') })`);
  check('选错了文件：回到首页，提示里说了该选什么', phase === 'error' && wrong.landing && /zip/.test(wrong.error) && /\.gpx/.test(wrong.error), wrong);
  await shot('22_e2e_wrong.png');
  phase = await pickFiles([fixtures.mixedZip]);
  check('接着选对的：照常出报告，刚才的提示不留着', phase === 'ready' && (await st('s.acts.length')) === 27 && !(await has('.error')));
} finally {
  if (logs.length) console.log(logs.join('\n'));
  const failed = checks.filter((c) => !c.ok);
  console.log(`\n检查 ${checks.length} 项，${checks.length - failed.length} 项对，${failed.length} 项不对${failed.length ? '：\n  ' + failed.map((c) => c.name).join('\n  ') : ''}`);
  if (failed.length || logs.some((l) => l.startsWith('[异常]'))) process.exitCode = 1;
  try {
    await send('Browser.close');
  } catch {
    /* 已经关了 */
  }
  proc.kill();
}
