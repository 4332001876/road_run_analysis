// TCX 和 GPX 两个解析器共用的 XML 小工具。
//
// 不是通用的 XML 解析器：轨迹文件就那么几种元素，一层套一层、同名元素不嵌套，顺着字符串扫一遍就够了
// （不用 DOMParser 的原因见 tcx.js 开头）。这里要对付的是各家手表和 App 写法上的出入：
// 命名空间前缀、元素上带属性、单引号、注释、CDATA、自闭合的空元素，以及文件被截断。

/** 元素名前面可有可无的命名空间前缀（tcx:、ns3:、gpxtpx:、gpxdata: …）。 */
export const NS = '(?:[\\w.\\-]+:)?';
/** 元素名后面必须跟空白、/ 或 >，这样找 trk 不会碰到 trkseg，找 Lap 不会碰到 LapExtension。 */
const END = '(?=[\\s/>])';

/** 文本 → 数。空的、不是数的都是 NaN（Number('') 是 0，不能当成读数）。 */
export function NUM(s) {
  if (s === undefined || s === null) return NaN;
  const t = s.trim();
  if (t === '') return NaN;
  const v = Number(t);
  if (Number.isFinite(v)) return v;
  // 个别软件按系统区域设置把小数点写成逗号
  return /^[+-]?\d+,\d+$/.test(t) ? Number(t.replace(',', '.')) : NaN;
}

const TIME_CANON = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/;
const TIME_RE = /^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d)(:\d\d)?(?:[.,](\d+))?\s*(Z|[+-]\d\d(?::?\d\d)?)?$/i;

/**
 * 时间戳 → UTC 毫秒，认不出来返回 NaN。
 * 规范要求写成 2025-10-01T00:43:52Z。实际还会遇到：没写时区（按规范当 UTC，不能让浏览器当成本地时间）、
 * 日期和时间之间是空格、+0800 不带冒号、小数秒。别的写法一律不认：Date.parse 对不规范的字符串
 * 各个浏览器结果不一样，认错了比认不出来更糟（认不出来的点 clean.js 会按前后点补时间）。
 */
export function parseTime(s) {
  if (!s) return NaN;
  // 绝大多数时间戳就是规范写法，直接交给 Date.parse（一个文件上万个点，省得每个都拆开再拼）
  if (TIME_CANON.test(s)) return Date.parse(s);
  const m = TIME_RE.exec(s.trim());
  if (!m) return NaN;
  let tz = 'Z';
  if (m[5] && m[5].toUpperCase() !== 'Z') {
    const d = m[5].replace(':', '');
    tz = `${d.slice(0, 3)}:${d.length > 3 ? d.slice(3) : '00'}`;
  }
  const frac = m[4] ? `.${m[4].slice(0, 3)}` : '';
  const ms = Date.parse(`${m[1]}T${m[2]}${m[3] || ':00'}${frac}${tz}`);
  return Number.isFinite(ms) ? ms : NaN;
}

/** 把元素里的文字还原：XML 实体换回字符，去掉首尾空白。 */
export function decodeXml(s) {
  if (!s) return '';
  return s
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();
}

/**
 * 解析前的整理：去掉开头的 BOM 和全部注释（被注释掉的轨迹点不能读进来），把 CDATA 拆成普通文字
 * （里面的 < 和 & 转成实体，免得被当成标签）。绝大多数文件两样都没有，那就原样返回，不复制。
 */
export function stripNoise(text) {
  let t = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  if (t.includes('<!--') || t.includes('<![CDATA[')) {
    t = t.replace(/<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, cdata) => (cdata === undefined ? '' : cdata.replace(/&/g, '&amp;').replace(/</g, '&lt;')));
  }
  return t;
}

const tagRes = new Map();
const isNameChar = (c) => (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 45 || c === 46; // \w . -

/**
 * 逐个找出名为 tag 的开始/结束标签，交给 visit(closing, at, attrs, end)：at 是 "<" 的位置，end 是 ">" 后一位。
 * 几兆的文件里要找上万个轨迹点，带前缀又不分大小写的正则一遍下来比解析本身还慢，所以先用 indexOf
 * 找标签名（照规范的大小写），再看它前后是不是真的构成一个标签；一个都没找到时才退回正则（大小写写得不规范的文件）。
 */
function scanTags(text, tag, from, to, visit) {
  const len = tag.length;
  let found = false;
  for (let p = text.indexOf(tag, from); p >= 0 && p < to; p = text.indexOf(tag, p + len)) {
    const after = text.charCodeAt(p + len);
    if (!(after === 62 || after === 47 || after === 32 || after === 10 || after === 13 || after === 9)) continue; // > / 空白
    let q = p - 1;
    if (text.charCodeAt(q) === 58) {
      // 前缀
      q--;
      while (q >= 0 && isNameChar(text.charCodeAt(q))) q--;
      if (q === p - 2) continue; // 冒号前面没有名字
    }
    const closing = text.charCodeAt(q) === 47;
    if (closing) q--;
    if (text.charCodeAt(q) !== 60 || q < from) continue;
    const gt = text.indexOf('>', p + len);
    if (gt < 0) break;
    found = true;
    visit(closing, q, text.slice(p + len, gt), gt + 1);
  }
  if (found) return;
  let re = tagRes.get(tag);
  if (!re) tagRes.set(tag, (re = new RegExp(`<(/?)${NS}${tag}${END}([^>]*)>`, 'gi')));
  re.lastIndex = from;
  let m;
  while ((m = re.exec(text)) && m.index < to) visit(m[1] !== '', m.index, m[2], re.lastIndex);
}

/**
 * 找出 text 的 [from, to) 里所有名为 tag 的元素（前缀随意），按出现顺序返回
 *   [{ attrs, start, bodyStart, bodyEnd, closed }]
 * attrs 是开始标签里的属性原文，[bodyStart, bodyEnd) 是内容。自闭合的元素内容为空。
 * 同名元素不嵌套，所以没等到结束标签就又遇到开始标签（或者到头了）说明文件坏了或被截断：
 * 前一个元素的内容就到那里为止，closed 记 false，里面已有的东西照样能读。
 */
export function elements(text, tag, from = 0, to = text.length) {
  const out = [];
  let open = null;
  scanTags(text, tag, from, to, (closing, at, attrs, end) => {
    if (closing) {
      if (open) {
        open.bodyEnd = at;
        open.closed = true;
        open = null;
      }
      return;
    }
    if (open) open.bodyEnd = at;
    const el = { attrs, start: at, bodyStart: end, bodyEnd: end, closed: false };
    out.push(el);
    if (attrs.endsWith('/')) {
      el.closed = true;
      open = null;
    } else open = el;
  });
  if (open) open.bodyEnd = to;
  return out;
}

const attrRes = new Map();

/** 从开始标签的属性原文里取一个属性的值（单引号、双引号都认），没有返回 undefined。 */
export function attr(attrs, name) {
  let re = attrRes.get(name);
  if (!re) attrRes.set(name, (re = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i')));
  const m = re.exec(attrs);
  return m ? (m[1] !== undefined ? m[1] : m[2]) : undefined;
}

/**
 * 造一个取 <名字 …>文字</名字> 的正则，[1] 是文字。names 可以是用 | 隔开的几个候选名。
 * 要求有结束标签：掉了结束标签的字段是坏的，不读。
 */
export function fieldRe(names) {
  return new RegExp(`<${NS}(?:${names})(?:\\s[^>]*)?>([^<]+)</${NS}(?:${names})\\s*>`, 'i');
}

/** 元素开始标签的正则（只用来找位置）。 */
export function openRe(names) {
  return new RegExp(`<${NS}(?:${names})${END}`, 'i');
}

/** 取字段的数值，找不到或不是数返回 NaN。 */
export function pick(re, s) {
  const m = re.exec(s);
  return m ? NUM(m[1]) : NaN;
}

/** 取字段的文字，找不到返回 undefined。 */
export function pickText(re, s) {
  const m = re.exec(s);
  return m ? m[1].trim() : undefined;
}

const RE_TCX_ROOT = openRe('TrainingCenterDatabase');
const RE_GPX_ROOT = openRe('gpx');
const RE_TCX_POINT = openRe('Trackpoint');
const RE_GPX_POINT = openRe('trkpt|rtept|trkseg|trk|rte');

/**
 * 按内容判断是哪种文件：'tcx'、'gpx'，都不像返回 ''。不看扩展名——有人把 GPX 存成 .tcx，也有反过来的。
 * 先看根元素；根元素没了（文件开头被截掉）就看里面有没有各自的轨迹点。
 */
export function sniffFormat(text) {
  const head = text.slice(0, 4000);
  if (RE_TCX_ROOT.test(head)) return 'tcx';
  if (RE_GPX_ROOT.test(head)) return 'gpx';
  const a = text.search(RE_TCX_ROOT);
  const b = text.search(RE_GPX_ROOT);
  if (a >= 0 || b >= 0) return b < 0 || (a >= 0 && a < b) ? 'tcx' : 'gpx';
  if (RE_TCX_POINT.test(text)) return 'tcx';
  if (RE_GPX_POINT.test(text)) return 'gpx';
  return '';
}

/**
 * 文件的字节 → 文本。认 UTF-8（带不带 BOM 都行）、UTF-16（有 BOM，或者没有 BOM 但一看就是双字节的 "<"），
 * 以及 XML 声明里写明的其它单字节/国标编码（encoding="GBK" 之类，浏览器认识的才行，不认识就按 UTF-8）。
 * 返回的文本不带 BOM。
 */
export function decodeText(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let enc = 'utf-8';
  if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe) enc = 'utf-16le';
  else if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) enc = 'utf-16be';
  else if (b.length >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) enc = 'utf-8';
  else if (b.length >= 4 && b[0] === 0x3c && b[1] === 0 && b[3] === 0) enc = 'utf-16le';
  else if (b.length >= 4 && b[0] === 0 && b[1] === 0x3c && b[2] === 0) enc = 'utf-16be';
  else {
    let head = '';
    for (let i = 0; i < Math.min(b.length, 200); i++) head += String.fromCharCode(b[i]);
    const m = /<\?xml[^>]*\sencoding\s*=\s*["']([\w.\-]+)["']/i.exec(head);
    if (m && !/^utf-?(8|16)/i.test(m[1])) enc = m[1];
  }
  let text;
  if (enc === 'utf-16be') {
    // 不是每个运行环境都有 utf-16be 的解码器：两两交换字节后按小端解
    const even = b.length - (b.length % 2);
    const swapped = new Uint8Array(even);
    for (let i = 0; i < even; i += 2) {
      swapped[i] = b[i + 1];
      swapped[i + 1] = b[i];
    }
    text = new TextDecoder('utf-16le').decode(swapped);
  } else {
    let dec;
    try {
      dec = new TextDecoder(enc);
    } catch {
      dec = new TextDecoder('utf-8');
    }
    text = dec.decode(b);
  }
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}
