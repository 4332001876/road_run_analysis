// 页面各处共用的几样小东西。

import { GLASS, MADDER } from './charts.js';

export const DAY = 86400e3;

/** 对照的时刻用群青，游标所在的时刻（和对照不是同一周时）用朱砂。全页只有这两种“角色色”。 */
export const REF = GLASS;
export const CUR = MADDER;

/** 秒/公里 → “5:37”。 */
export const paceFmt = (s) => {
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.round(s - m * 60)).padStart(2, '0')}`;
};
export const secPerKm = (v) => 1000 / v;

/**
 * 页面上正在看的一个或两个时刻：[{ p（报告里的时期）, color, name }]。
 * 只有一个时，游标就停在对照上；有两个时，第一个是对照，最后一个是游标。
 */
export function roles(rep) {
  const ps = rep.periods;
  if (!ps.length) return [];
  const name = (p) => (p.index === rep.latestIndex && !rep.hr?.staleWeeks ? '现在' : p.day);
  const ref = { p: ps[0], color: REF, name: name(ps[0]) };
  return ps.length === 1 ? [ref] : [ref, { p: ps[ps.length - 1], color: CUR, name: name(ps[ps.length - 1]) }];
}

/**
 * 为什么估不出来：'noroad' 没有路跑；'nohr' 路跑都没有心率；'patchy' 心率记得断断续续；'thin' 带心率的路跑还太少。
 * 手动设了最大心率不等于记录里有心率。
 */
export function missingWhy(rep, res) {
  if (!res.roads.length) return 'noroad';
  if (rep.hr.level === 'none') return 'nohr';
  if (rep.hr.weeks.nohr) return 'patchy';
  return 'thin';
}

/** 估不出来的原因，说全的那一段。只在答案栏里说一遍；下面几行各说一句短的（rows.js），不把这一段再抄一遍。 */
export function missingEstimate(rep, res) {
  const why = missingWhy(rep, res);
  if (why === 'noroad') return '这份数据里没有路跑。这里只分析路跑，越野、室内跑和走路不算在内；读进来了什么，到最下面的“全部活动”里选“全部”就能看到。';
  if (why === 'nohr') return '这些路跑都没有心率，所以不猜比赛成绩。跑了多远、多快，还有训练里最快的那几段，照样能看。';
  if (why === 'patchy') return '心率记得断断续续，暂时没法拿来预测。跑过的距离和用时都还在。';
  return `要预测成绩，统计窗口（往前 ${res.opts.windowDays / 7} 周）里至少要有 3 次带心率的路跑，加起来 1.5 小时以上。`;
}

/** 数字和它的单位、括号里的几个字不要从中间断开。 */
export const nb = (s) => `<span class="nb">${s}</span>`;

/** 一个可以展开、合上的标题。合着的时候里面的东西不渲染。 */
export const fold = (key, open, text) => `<button type="button" class="fold" data-act="toggle" data-k="${key}" aria-expanded="${open}"><span class="tri">${open ? '▾' : '▸'}</span>${text}</button>`;
export const isOpen = (state, key) => !!(state.open && state.open[key]);
