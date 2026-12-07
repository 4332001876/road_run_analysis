// 页面上的大数字，和字体的回退。
//
// 设计用的数字字体是 Bahnschrift（Windows 10 起自带的 DIN 风格字体），字重 600、字宽压到 82%。
// 别的系统上没有它，字体栈会依次去找各家自带的窄体无衬线字（见样式表里的 --num），最后落到普通的 Arial。
// 这些字体的数字宽窄差得很多：同一个“22:30”，Arial 比 Bahnschrift 宽四分之一，直接换上去会把栏撑破。
//
// 所以最大的那几个数字不交给浏览器自己排：画成一小块 SVG，用 textLength 把整串字的宽度钉死在
// “用设计字体排出来该有多宽”上（下面这张表是在浏览器里量出来的）。换了字体，浏览器会把字形横向压到这个宽度：
// 版面一个像素都不动，回退字体也被压成窄体的样子。用的就是设计字体时，宽度本来就对，等于什么都没做。
// 小一些的数字（表格里的成绩、刻度）直接用字体栈，它们右对齐、所在的栏有余量，宽一点不碍事。

/** 设计字体里每个字符的宽度（字号的倍数）：Bahnschrift，字重 600，字宽 82%。 */
const ADVANCE = { 0: 0.469, 1: 0.301, 2: 0.458, 3: 0.463, 4: 0.5, 5: 0.476, 6: 0.45, 7: 0.442, 8: 0.487, 9: 0.45, ':': 0.198, '.': 0.198, '%': 0.638, '-': 0.418, '–': 0.489, '+': 0.428, ' ': 0.2 };
/** 数字的高度（字号的倍数），几种字体都在 0.70 到 0.73 之间。 */
const CAP = 0.72;
const SIZE = 100;

/** 一串数字用设计字体排出来有多宽（字号的倍数）。表里没有的字符按 0.5 算。 */
export function numWidth(text) {
  let w = 0;
  for (const ch of String(text)) w += ADVANCE[ch] ?? 0.5;
  return w;
}

const escAttr = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/**
 * 一个大数字。它的高度由样式表给（.bignum 的 height），宽度跟着比例走；颜色用所在处的文字颜色。
 * text 只该是数字和 : . % 这些符号。
 */
export function bigNum(text, cls = '') {
  const s = String(text);
  const w = Math.round(numWidth(s) * SIZE * 10) / 10;
  const h = Math.round(CAP * SIZE) + 2;
  return `<svg class="bignum${cls ? ' ' + cls : ''}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${escAttr(s)}"><text x="0" y="${h - 1}" textLength="${w}" lengthAdjust="spacingAndGlyphs">${escAttr(s)}</text></svg>`;
}
