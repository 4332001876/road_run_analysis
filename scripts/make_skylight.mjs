// 生成 --skylight 那一行（天窗的光），写到 tmp/explore/skylight.txt，不碰源码，也不删东西。
// 天窗的光现在是备用的（spare/skylight.css，页面上没有用）：试过以后觉得太晃眼。要用回来、想调得柔和些，就改下面的数再生成。
//   node scripts/make_skylight.mjs   → 把 tmp/explore/skylight.txt 里的那一行贴到 spare/skylight.css（或 src/ui/style.css 的 :root）里
// 整片是很淡的蓝灰色影子，挖掉一排排斜着的窗格（晒着的地方）。窗格铺满整个宽度，所以页面上大部分是亮的，
// 影子只剩窗棂那几道细的（每三列一道粗一点的拱肋），边缘是虚的；越往下越淡，到底就没有了。
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const OUT = path.join(ROOT, 'tmp', 'explore');
mkdirSync(OUT, { recursive: true });

/** 影子的浓淡、半影的宽度、窗格的大小和斜度：要调光就改这里。 */
const SHADE = { color: '%2356688f', alpha: 0.15, blur: 6 };
const PANE = { w: 172, h: 260, gapX: 14, gapY: 14, rib: 20, cols: 12, rows: 6, place: 'translate(-40 -160) skewX(-24) rotate(7)' };

const panes = [];
for (let r = 0; r < PANE.rows; r++) {
  for (let c = 0; c < PANE.cols; c++) panes.push(`%3Crect x='${c * (PANE.w + PANE.gapX) + Math.floor(c / 3) * PANE.rib}' y='${r * (PANE.h + PANE.gapY)}' width='${PANE.w}' height='${PANE.h}'/%3E`);
}
const svg =
  `%3Csvg xmlns='http://www.w3.org/2000/svg' width='1800' height='1500' viewBox='0 0 1800 1500'%3E%3Cdefs%3E` +
  `%3Cfilter id='b' x='-10%25' y='-10%25' width='120%25' height='120%25'%3E%3CfeGaussianBlur stdDeviation='${SHADE.blur}'/%3E%3C/filter%3E` +
  `%3ClinearGradient id='g' x1='0' y1='0' x2='0' y2='1'%3E%3Cstop offset='0' stop-color='%23fff'/%3E%3Cstop offset='.45' stop-color='%23fff' stop-opacity='.8'/%3E%3Cstop offset='1' stop-color='%23fff' stop-opacity='0'/%3E%3C/linearGradient%3E` +
  `%3Cmask id='m'%3E%3Crect width='1800' height='1500' fill='url(%23g)'/%3E%3Cg filter='url(%23b)' fill='%23000' transform='${PANE.place}'%3E${panes.join('')}%3C/g%3E%3C/mask%3E` +
  `%3C/defs%3E%3Crect width='1800' height='1500' fill='${SHADE.color}' fill-opacity='${SHADE.alpha}' mask='url(%23m)'/%3E%3C/svg%3E`;
const line = `  --skylight: url("data:image/svg+xml,${svg}");`;
writeFileSync(path.join(OUT, 'skylight.txt'), line + '\n', 'utf8');
console.log(path.join(OUT, 'skylight.txt'), line.length, '字符');
