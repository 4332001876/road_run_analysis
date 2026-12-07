// 怎么把跑步记录从手表、App 里导出来。新来的人最先卡住的就是这一步，所以它放在首页的右栏。
// 一家一套办法：先挑牌子，下面换成那一家的。
//   · 先讲“一次全导出来”（批量）：省事，而且看的就是全部历史。导出来的包这里读不读得了，标在标题旁边；
//     读不了的照样把步骤写出来——包可以发给本页的作者，帮着把那种格式加上。
//   · 再讲“只导几条”（单次），是备用的办法。
// 菜单名给中文的说法，括号里是英文界面上的原文，对着哪个都找得到。
//
// 各家的办法是从哪儿来的（写的时候是 2026 年底）：
//   高驰、Strava、Polar   照官方帮助文章写的（官方只有英文版，中文菜单名是照意思译的）
//   佳明、Apple Watch     照多年来的通行做法写的，没能打开官方页面逐字核对
//   其它牌子              没有核实过，只给通用的找法
// 批量包里是什么格式：高驰（TCX）、Polar（JSON）有出处；佳明（FIT）、Strava（原样的文件，FIT 居多）是通行的说法。
// 纯函数，输出字符串。页面是离线的，这里不放链接，只写网站的名字。

/** 本页的作者怎么称呼、怎么找（比如“群里的某某”）。留空就只说“本页的作者”。 */
export const AUTHOR = '';

/**
 * bulk.reads：'yes' 这里读得了；'part' 能读一部分；'no' 现在读不了。
 * bulk.why：读不了、读不全的原因（一句话）。没有批量办法的牌子不写 bulk。
 */
export const BRANDS = [
  {
    key: 'coros',
    name: '高驰',
    bulk: {
      reads: 'yes',
      steps: [
        '用电脑打开高驰的网页版 <b>Training Hub</b>（training.coros.com，国内账号是 trainingcn.coros.com），登录。',
        '进顶上的“活动列表”（Activity List），点右边的“导出数据”（Export Data）。',
        '格式选 <b>TCX</b>，填上邮箱。过一会儿邮箱里会收到一个 zip，不用解压，整个拖进来。',
      ],
    },
    single: ['在手机 App 里点开那次跑步，右上角“…”里有“导出数据”（Export Data）。', '格式别选 FIT。导出的文件传到电脑上，拖进来。'],
  },
  {
    key: 'garmin',
    name: '佳明',
    bulk: {
      reads: 'no',
      why: '包里的跑步记录是 FIT 文件。',
      steps: ['用电脑登录佳明账号，进“数据管理”（Data Management），点“导出您的数据”（Export Your Data）。', '过一阵邮箱里会收到下载链接，下载下来是一个 zip。'],
    },
    single: [
      '用电脑打开 <b>Garmin Connect</b> 网页版（connect.garmin.com，国内账号是 connect.garmin.cn），登录。',
      '进“活动”，点开要导出的那次跑步。',
      '点右上角的齿轮，选“导出为 TCX”（Export to TCX）。一次导一条，攒够了一起拖进来。',
    ],
  },
  {
    key: 'strava',
    name: 'Strava',
    bulk: {
      reads: 'part',
      why: '包里是当初上传时的原样文件：GPX、TCX 读得了，FIT 和压成 .gz 的读不了。',
      steps: [
        '在电脑的网页版上进“设置”（Settings）里的“我的账户”（My Account）。',
        '找到“下载账户数据”（Download your account），点“开始”（Get Started），再点“请求下载”（Request download）。',
        '等邮件（可能要几个小时），下载下来是一个 zip，整个拖进来试试。',
      ],
    },
    single: ['只能在电脑的网页版上导。点开要导出的那次活动。', '点“…”（More），选“导出 GPX”（Export GPX）。', '想要 TCX 也行：在这次活动的网址后面加上 <b>/export_tcx</b>，回车，文件就下载下来了。'],
  },
  {
    key: 'polar',
    name: 'Polar',
    bulk: {
      reads: 'no',
      why: '包里是 JSON 文件。',
      steps: ['用电脑登录 account.polar.com，点“下载你的数据”（Download your data）。', '等邮件，两周之内下载，得到一个 zip。'],
    },
    single: ['用电脑打开 <b>Polar Flow</b> 网页版（flow.polar.com），进“日记”（Diary），点开要导出的那次训练。', '点右上角的“导出”（Export），选 <b>TCX</b>。Polar 的 GPX 里只有路线，心率和步频都在 TCX 里。'],
  },
  {
    key: 'apple',
    name: 'Apple Watch',
    bulk: {
      reads: 'part',
      why: '这样导出的 GPX 只有路线，没有心率：能看距离和配速，估不了比赛成绩。',
      steps: ['在 iPhone 上打开“健康”，点右上角的头像。', '拉到最下面，点“导出所有健康数据”，把得到的压缩包传到电脑上，解压。', '里面有个 <b>workout-routes</b> 文件夹，装着一次次运动的 GPX，把它整个拖进来。'],
    },
    single: ['想带上心率，得用 RunGap、HealthFit 这类 App，把一次次跑步另存成 TCX，再拖进来。'],
  },
  {
    key: 'other',
    name: '别的牌子',
    single: [
      '在 App 或它的网页版里找“导出数据”“数据管理”这类入口，能一次导出全部最好；没有的话，点开一次跑步，找“导出”“分享”或者“…”菜单。',
      '有 TCX 就选 <b>TCX</b>，没有就选 GPX。',
      '找不到导出的地方？看看它能不能把记录同步到 Strava 或佳明，再从那边导。',
    ],
  },
];

const TAG = { yes: ['yes', '这里能读'], part: ['part', '能读一部分'], no: ['no', '暂不支持'] };
const who = () => `本页的作者${AUTHOR ? `（${AUTHOR}）` : ''}`;
/** 页面别处提到作者时用同一个说法。 */
export const author = who;

/**
 * 被跳过的文件里，像是别家导出的跑步记录、只是这里还读不了的：返回 { n, kinds: ['FIT', …] }。
 * 说明、图片这些不相干的文件不算。
 */
export function unsupported(skipped) {
  const KINDS = [
    [/\.fit(\.gz)?$/i, 'FIT'],
    [/\.(tcx|gpx)\.gz$/i, '压成 .gz 的'],
    [/\.json$/i, 'JSON'],
    [/\.zip$/i, '套在包里的 zip'],
  ];
  const kinds = [];
  let n = 0;
  for (const name of skipped || []) {
    const hit = KINDS.find(([re]) => re.test(name));
    if (!hit) continue;
    n++;
    if (!kinds.includes(hit[1])) kinds.push(hit[1]);
  }
  return { n, kinds };
}
const list = (steps) => `<ol>${steps.map((s) => `<li>${s}</li>`).join('')}</ol>`;

/**
 * 导出办法：一排牌子，下面是选中那一家的办法。brand 认不出来就看第一家。
 * “一次全导出来”和“只导几条”各包在一个 gcol 里：首页右栏窄，两块上下排；报告页摊开的面板宽，样式表把它们并排成两栏。
 */
export function guideHtml(brand) {
  const b = BRANDS.find((x) => x.key === brand) || BRANDS[0];
  const chips = BRANDS.map((x) => `<button type="button" data-act="brand" data-k="${x.key}" aria-pressed="${x === b}">${x.name}</button>`).join('');
  const cols = [];
  if (b.bulk) {
    const [cls, tag] = TAG[b.bulk.reads];
    const bulk = [`<h4>一次全导出来<span class="tag ${cls}">${tag}</span></h4>${list(b.bulk.steps)}`];
    if (b.bulk.reads === 'no') bulk.push(`<p class="gnote ask">${b.bulk.why}这种格式现在还读不了。愿意的话，把这个包发给${who()}，好把它加上；眼下先用“只导几条”的办法一条条导。</p>`);
    if (b.bulk.reads === 'part') bulk.push(`<p class="gnote ask">${b.bulk.why}想让它读全，可以把包发给${who()}。</p>`);
    cols.push(bulk.join('\n    '), `<h4>只导几条</h4>${list(b.single)}`);
  } else {
    cols.push(`<h4>通用的找法</h4>${list(b.single)}<p class="gnote ask">导出来的文件这里读不了？把它发给${who()}，好把这种格式加上。</p>`);
  }
  return `<div class="guide">
  <div class="brands" role="group" aria-label="你用的是哪一家">${chips}</div>
  <div class="gcols">${cols.map((c) => `<div class="gcol">${c}</div>`).join('\n  ')}</div>
  <p class="gnote"><b>选哪种格式</b>　TCX 最好，心率、步频都在里面；GPX 也行；FIT 现在读不了。</p>
  <p class="gnote">发给作者的包里有你的轨迹和心率，介意的话，挑几条不要紧的发。</p>
</div>`;
}
