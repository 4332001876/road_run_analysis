// 备用的版画：卷首的远景和章节标题旁的小标本。页面现在不用它们（不进成品），留在这里随时可以用回来。
// 图是程序画的（src/ui/art/），同样的参数每次结果一样，所以这里把字符串记下来，整页重画时不必重算。

import { LEAF_B, GOLD, BLUE, RED } from '../src/ui/art/kit.js';
import { sprig, fern, bloom } from './art/plants.js';
import { butterfly, crystal } from './art/cabinet.js';
import { vista } from './art/scene.js';

const cache = new Map();
const once = (key, make) => {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key);
};

/** 章节小图的轮换顺序：植物、昆虫、矿物交替出现。 */
export const PLATES = [
  { name: '醋栗', make: () => sprig({ seed: 131, leaves: 6, fruit: 'currant', palmate: true }) },
  { name: '蛱蝶', make: () => butterfly({ kind: 0, tilt: -14 }) },
  { name: '晶体', make: () => crystal({ kind: 0 }) },
  { name: '蕨', make: () => fern({ seed: 212 }) },
  { name: '金盏', make: () => bloom({ seed: 305, color: GOLD }) },
  { name: '蓝蝶', make: () => butterfly({ kind: 1, tilt: 10 }) },
  { name: '月桂', make: () => sprig({ seed: 417, leaves: 9, teeth: 0, color: LEAF_B, shape: 0.95 }) },
  { name: '晶簇', make: () => crystal({ kind: 1 }) },
  { name: '蓝花', make: () => bloom({ seed: 523, color: BLUE }) },
  { name: '红花', make: () => bloom({ seed: 611, color: RED, petals: 6 }) },
];

/** 卷首的远景图。 */
export function frontispiece() {
  return once('vista', () => vista({ seed: 9 }));
}

/** 第 i 个章节的小图（循环使用）。 */
export function plate(i) {
  const k = ((i % PLATES.length) + PLATES.length) % PLATES.length;
  return once('plate' + k, () => `<span class="plate" title="${PLATES[k].name}">${PLATES[k].make()}</span>`);
}

/** 给每个章节的标题挂上小图：只认“<section …> 紧跟着 <h2>”的写法，折叠块里的标题不动。 */
export function withPlates(html) {
  let i = 0;
  return html.replace(/(<section[^>]*>\s*<h2>)([\s\S]*?)(<\/h2>)/g, (m, open, text, close) => `${open}${text}${plate(i++)}${close}`);
}
