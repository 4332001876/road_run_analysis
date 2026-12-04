// 版画元素的样张：把 spare/art/ 里备用的东西摊在一页上，套用页面的样式，方便看效果。
// 只写 tmp/explore/ornaments.html，不碰 dist，也不删东西。
//   node scripts/preview_ornaments.mjs
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sprig, fern, bloom } from '../spare/art/plants.js';
import { butterfly, crystal } from '../spare/art/cabinet.js';
import { frontispiece, plate, PLATES } from '../spare/ornaments.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const OUT = path.join(ROOT, 'tmp', 'explore');
mkdirSync(OUT, { recursive: true });
const css = readFileSync(path.join(ROOT, 'src', 'ui', 'style.css'), 'utf8') + readFileSync(path.join(ROOT, 'spare', 'ornaments.css'), 'utf8');

const fig = (svg, name) => `<figure class="cell">${svg}<figcaption>${name}</figcaption></figure>`;
const row = (items) => `<div class="row">${items.join('')}</div>`;

const vista = frontispiece();
const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>版画元素样张</title>
<style>${css}
  .row { display: flex; flex-wrap: wrap; gap: 18px 26px; align-items: flex-end; margin: 10px 0 26px; }
  .cell { margin: 0; text-align: center; }
  .cell svg { width: 170px; height: 174px; display: block; overflow: visible; }
  .cell figcaption { font-size: 11px; color: #9d9482; letter-spacing: .1em; }
  .small .cell svg { width: 84px; height: 86px; }
  .small .plate { display: block; margin: 0; }
</style></head><body>
<main class="report">
<figure class="frontis">${vista}<figcaption>卷首 · 温室、园圃与标本（${Math.round(vista.length / 1024)} KB）</figcaption></figure>
<section><h2>枝${plate(0)}</h2>${row([1, 2, 3, 4].map((s) => fig(sprig({ seed: s, ...(s % 2 ? { fruit: 'currant', palmate: true, leaves: 6 } : {}) }), s % 2 ? `醋栗 ${s}` : `枝 ${s}`)).concat([5, 6].map((s) => fig(sprig({ seed: s, teeth: 0, shape: 0.95, leaves: 10 }), `全缘 ${s}`))))}</section>
<section><h2>蕨与花${plate(3)}</h2>${row([11, 12].map((s) => fig(fern({ seed: s }), `蕨 ${s}`)).concat([21, 22, 23].map((s, i) => fig(bloom({ seed: s, color: ['#c08a1e', '#3a6ea5', '#b0522c'][i] }), `花 ${s}`))))}</section>
<section><h2>蝶与晶体${plate(1)}</h2>${row([0, 1, 2, 3].map((k) => fig(butterfly({ kind: k }), `蝶 ${k}`)).concat([0, 1].map((k) => fig(crystal({ kind: k }), `晶体 ${k}`))))}</section>
<section><h2>章节小图（实际大小）${plate(2)}</h2><div class="small">${row(PLATES.map((p, i) => fig(plate(i), p.name)))}</div></section>
</main>
</body></html>`;

writeFileSync(path.join(OUT, 'ornaments.html'), html, 'utf8');
console.log(path.join(OUT, 'ornaments.html'), `${Math.round(html.length / 1024)} KB`);
