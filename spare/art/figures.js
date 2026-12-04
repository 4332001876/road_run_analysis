// 园子里散步的人：撑阳伞的女士（宽裙）、戴高礼帽的先生。只有一二十个像素高，
// 但有了他们，温室和树才有了尺度，画面也就活了。
// 图形按分米写（站立点在原点，向上为负），外面用 scale 放到画面上。

import { INK, PAPER, f, rng, mix } from '../../src/ui/art/kit.js';

const SKIN = '#ecd3b5';

/**
 * 一个人。sx, sy 是脚底在画面上的位置，k 是一米几像素。
 *   kind: 'lady' | 'gent'；dress 衣服的颜色；flip 朝左还是朝右；parasol 阳伞的颜色（没有就不撑）
 */
export function person(sx, sy, k, { kind = 'lady', dress = '#7a5a86', parasol = '', flip = false, seed = 1 } = {}) {
  const R = rng(seed);
  const s = k / 10;
  const w = f(0.42 / s);
  const lit = mix(dress, PAPER, 0.6);
  const deep = mix(dress, INK, 0.7);
  let o = '';
  if (kind === 'lady') {
    const hem = 4 + R() * 0.6;
    o +=
      `<path d="M-1.1 -9.5C-1.8 -6 -3.1 -2.6 -${hem} 0L${hem} 0C3.1 -2.6 1.8 -6 1.1 -9.5Z" fill="${dress}"/>` +
      `<path d="M-1.1 -9.5C-1.8 -6 -3.1 -2.6 -${hem} 0L-1 0C-.6 -4 -.4 -7 0 -9.5Z" fill="${lit}"/>` +
      `<path d="M-${hem} 0L${hem} 0M-2.4 -3.6Q0 -3 2.4 -3.6" fill="none" stroke="${deep}" stroke-width="${w}"/>` +
      `<path d="M-1.1 -9.5L-1.4 -12.9Q0 -13.7 1.4 -12.9L1.1 -9.5Z" fill="${deep}"/>` +
      `<path d="M-1.4 -12.7Q-2.3 -11 -1.5 -9.6M1.4 -12.7L2 -11" fill="none" stroke="${deep}" stroke-width="${f(0.7)}" stroke-linecap="round"/>` +
      `<circle cx="0" cy="-14.3" r="1.05" fill="${SKIN}"/>` +
      `<path d="M-1.5 -14Q-1.6 -16.2 0 -16.3Q1.7 -16.2 1.5 -13.9Q.8 -15.2 0 -15.3Q-.9 -15.2 -1.5 -14Z" fill="${mix(dress, PAPER, 0.35)}"/>`;
    if (parasol) {
      o +=
        `<path d="M2 -11L3 -18.4" fill="none" stroke="${INK}" stroke-width="${w}"/>` +
        `<path d="M-2 -18.1Q3 -23 8 -18.1Q6.8 -18.8 5.5 -18.1Q4.2 -18.8 3 -18.1Q1.7 -18.8 .5 -18.1Q-.7 -18.8 -2 -18.1Z" fill="${parasol}" stroke="${mix(parasol, INK, 0.5)}" stroke-width="${w}"/>`;
    }
  } else {
    o +=
      `<path d="M-.95 0L-.75 -8.4L-.05 -8.4L-.15 0ZM.15 0L.05 -8.4L.75 -8.4L.95 0Z" fill="#6f6b62"/>` +
      `<path d="M-1.6 -14.4L-1.95 -7L1.95 -7L1.6 -14.4Q0 -15.2 -1.6 -14.4Z" fill="${dress}"/>` +
      `<path d="M-1.6 -14.4L-1.95 -7L-.6 -7L-.3 -14.8Z" fill="${lit}"/>` +
      `<circle cx="0" cy="-15.8" r="1" fill="${SKIN}"/>` +
      `<path d="M-.8 -16.4L-.8 -19.2L.8 -19.2L.8 -16.4ZM-1.4 -16.4L1.4 -16.4" fill="${INK}" stroke="${INK}" stroke-width="${w}"/>` +
      `<path d="M1.8 -9.4L2.6 0" fill="none" stroke="${INK}" stroke-width="${w}"/>`;
  }
  // 外轮廓的墨线淡淡描一遍，人就从草地上立起来了
  const edge = kind === 'lady' ? `M-${4} 0C-3.1 -2.6 -1.8 -6 -1.1 -9.5L-1.4 -12.9M4 0C3.1 -2.6 1.8 -6 1.1 -9.5L1.4 -12.9` : 'M-1.95 -7L-1.6 -14.4M1.95 -7L1.6 -14.4';
  o += `<path d="${edge}" fill="none" stroke="${INK}" stroke-width="${w}" stroke-opacity=".7"/>`;
  return `<g transform="translate(${f(sx)} ${f(sy)}) scale(${(flip ? -s : s).toFixed(3)} ${s.toFixed(3)})">${o}</g>`;
}
