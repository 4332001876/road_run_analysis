// 用本机 Chrome（无头）给任意本地 HTML 截图，写到 tmp/screens。
//   node scripts/shot.mjs <html 路径> <输出名.png> [宽]
// 只写文件，不删东西。
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const OUT = path.join(ROOT, 'tmp', 'screens');
mkdirSync(OUT, { recursive: true });
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.SHOT_PORT || 9351);

const target = path.resolve(process.argv[2]);
const name = process.argv[3] || 'shot.png';
const width = Number(process.argv[4] || 1280);

const profile = path.join(ROOT, 'tmp', 'chrome-shot');
mkdirSync(profile, { recursive: true });
const proc = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', `--window-size=${width},900`, 'about:blank'], { stdio: 'ignore' });

let info = null;
for (let i = 0; i < 120 && !info; i++) {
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
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    const { res, rej } = pending.get(m.id);
    pending.delete(m.id);
    m.error ? rej(new Error(m.error.message)) : res(m.result);
  }
};
const send = (method, params = {}) =>
  new Promise((res, rej) => {
    const i = ++id;
    pending.set(i, { res, rej });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: pathToFileURL(target).href });
  for (let i = 0; i < 60; i++) {
    const r = await send('Runtime.evaluate', { expression: 'document.readyState', returnByValue: true });
    if (r.result.value === 'complete') break;
    await sleep(100);
  }
  await sleep(300);
  const m = await send('Page.getLayoutMetrics');
  const clip = { x: 0, y: 0, width: m.cssContentSize.width, height: Math.min(m.cssContentSize.height, 12000), scale: 1 };
  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip });
  writeFileSync(path.join(OUT, name), Buffer.from(shot.data, 'base64'));
  console.log(path.join(OUT, name));
} finally {
  try {
    await send('Browser.close');
  } catch {
    /* 已关闭 */
  }
  proc.kill();
}
