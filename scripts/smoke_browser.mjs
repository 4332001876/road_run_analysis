// 浏览器冒烟：用本机 Chrome（无头）打开 dist 里的成品，喂真实的导出 zip，等分析完截几张图。
// 只往 tmp/screens 写截图和 Chrome 配置目录，不删东西。
//   node build.mjs && node scripts/smoke_browser.mjs [zip 路径]
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { OUT_FILE } from '../build.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const OUT = path.join(ROOT, 'tmp', 'screens');
mkdirSync(OUT, { recursive: true });
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9341;
const zip = process.argv[2] || path.join(ROOT, 'tmp', readdirSync(path.join(ROOT, 'tmp')).find((f) => f.endsWith('.zip')));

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
const shot = async (name, full = false) => {
  let clip;
  if (full) {
    const m = await send('Page.getLayoutMetrics');
    clip = { x: 0, y: 0, width: m.cssContentSize.width, height: Math.min(m.cssContentSize.height, 9000), scale: 1 };
  }
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: full, ...(clip ? { clip } : {}) });
  writeFileSync(path.join(OUT, name), Buffer.from(r.data, 'base64'));
  console.log('截图', path.join(OUT, name));
};

try {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('DOM.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: pathToFileURL(OUT_FILE).href });
  for (let i = 0; i < 50 && (await evaluate('document.readyState')) !== 'complete'; i++) await sleep(100);
  await sleep(4500); // 等首页的进场动画放完
  await shot('0_landing.png');
  const { root } = await send('DOM.getDocument');
  const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#file-input' });
  const t0 = Date.now();
  await send('DOM.setFileInputFiles', { nodeId, files: [zip] });
  for (let i = 0; i < 600; i++) {
    const phase = await evaluate('window.__roadrun.state.phase');
    if (phase === 'ready' || phase === 'error') break;
    await sleep(200);
  }
  const summary = await evaluate(`(() => { const s = window.__roadrun.state; return { phase: s.phase, error: s.error, acts: s.acts.length, roads: s.res && s.res.roads.length, hrMax: s.res && s.res.hrMax, periods: s.report && s.report.periods.length, svgs: document.querySelectorAll('svg.chart').length }; })()`);
  console.log(`载入+分析 ${((Date.now() - t0) / 1000).toFixed(1)} 秒`, summary);
  // 性能：整页重画一次要多久（卷首图的节点应当被留下来），卷首图在屏幕上时每秒能画几帧
  await evaluate('window.scrollTo(0, 0)');
  await sleep(300);
  const perf = await evaluate(`new Promise((done) => {
    const app = window.__roadrun;
    const before = document.querySelector('svg.vista');
    const times = [];
    for (let i = 0; i < 5; i++) { const t = performance.now(); app.draw(); document.body.offsetHeight; times.push(performance.now() - t); }
    const kept = document.querySelector('svg.vista') === before;
    let frames = 0;
    const t0 = performance.now();
    const tick = () => { frames++; if (performance.now() - t0 < 2000) requestAnimationFrame(tick); else done({ redrawMs: times.map((x) => Math.round(x)), keptVista: kept, fps: Math.round((frames * 1000) / (performance.now() - t0)) }); };
    requestAnimationFrame(tick);
  })`);
  console.log('性能', perf);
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
  const paintMs = await evaluate(`(() => { const c = document.createElement('canvas'); const app = window.__roadrun; const old = document.querySelector('canvas.scroll-paint'); const t = performance.now(); old.dataset.key = 'x'; app.draw(); const fresh = document.querySelector('canvas.scroll-paint'); fresh.getContext('2d').getImageData(0, 0, 1, 1); return Math.round(performance.now() - t); })()`);
  console.log('长卷在屏幕上静置时帧率', idleFps, '；整页重画并重新画一遍油画（毫秒）', paintMs);
  await shot('1_report_full.png', true);
  // 单张图按实际大小截（整页图缩小后看不清）；scale 是放大倍数
  const shotEl = async (sel, name, { scale = 1, part = null } = {}) => {
    const r = await evaluate(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height }; })()`);
    if (!r) return console.log('没找到', sel);
    if (part) (r.x += r.width * part[0]), (r.y += r.height * part[1]), (r.width *= part[2]), (r.height *= part[3]);
    const res = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { ...r, scale } });
    writeFileSync(path.join(OUT, name), Buffer.from(res.data, 'base64'));
    console.log('截图', path.join(OUT, name));
  };
  await shotEl('figure.handscroll', '13_scroll.png');
  await shotEl('.scroll-stage', '13_scroll_zoom_a.png', { scale: 2, part: [0.22, 0, 0.5, 1] });
  await shotEl('.scroll-stage', '13_scroll_zoom_b.png', { scale: 2, part: [0.55, 0, 0.45, 1] });
  await shotEl('.scroll-stage', '13_scroll_bank.png', { scale: 2.5, part: [0.05, 0.72, 0.5, 0.26] });
  await shotEl('section.moment', '7_moment.png');
  await shotEl('section.periods .chart-wrap', '8_hrpace.png');
  await shotEl('section.form svg.strides', '10_strides.png');
  await shotEl('section.form .duo', '11_form_curves.png');
  // 把游标挪到大约三分之一处的那一周：下面变成“那时”对“现在”
  const picked = await evaluate(`(() => { const w = document.querySelectorAll('.weeks rect'); const r = w[Math.floor(w.length / 3)]; r.dispatchEvent(new MouseEvent('click', { bubbles: true })); const s = window.__roadrun.state; return { cursor: s.cursor, periods: s.report.periods.length, canvas: !!document.querySelector('canvas.scroll-paint') }; })()`);
  console.log('挪游标后', picked);
  await evaluate('window.scrollTo(0, 0)');
  await sleep(200);
  await shot('14_compare_top.png');
  await shotEl('section.moment', '14_compare_moment.png');
  await shotEl('section.periods', '14_compare_hrpace.png');
  // 展开其它指标
  await evaluate(`document.querySelector('button[data-k="strips"]').click()`);
  await sleep(200);
  await shotEl('.strips', '15_strips.png');
  await evaluate(`document.querySelector('button[data-k="strips"]').click()`);
  await evaluate(`document.querySelector('button[data-act="now"]').click()`);
  await evaluate(`document.querySelector('button[data-k="back"]').click()`);
  await sleep(200);
  // 报告开头（卷首图 + 前两章）按实际大小截一张
  await evaluate('window.scrollTo(0, 0)');
  await sleep(200);
  await shot('5_top.png');
  await evaluate(`document.querySelector('.back').scrollIntoView()`);
  await sleep(200);
  await shot('6_back.png');
  // 打开一次跑步的检查图
  await evaluate(`document.querySelector('tr[data-act="detail"]').click()`);
  await sleep(300);
  await evaluate(`document.querySelector('.detail').scrollIntoView()`);
  await shot('2_detail.png');

  // 窄屏
  await send('Emulation.setDeviceMetricsOverride', { width: 420, height: 900, deviceScaleFactor: 1, mobile: true });
  await evaluate('window.scrollTo(0, 0)');
  await sleep(200);
  await shot('3_narrow.png');
} finally {
  if (logs.length) console.log(logs.join('\n'));
  try {
    await send('Browser.close');
  } catch {
    /* 已经关了 */
  }
  proc.kill();
}
