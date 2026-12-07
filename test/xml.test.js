import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NUM, parseTime, decodeXml, stripNoise, elements, attr, fieldRe, pick, sniffFormat, decodeText } from '../src/core/xml.js';

test('时间戳：规范写法、没写时区、空格代替 T、不带冒号的时区、小数秒', () => {
  const want = Date.UTC(2025, 9, 1, 0, 43, 52);
  assert.equal(parseTime('2025-10-01T00:43:52Z'), want);
  assert.equal(parseTime('2025-10-01T00:43:52'), want, '没写时区按 UTC，不能按本机时区');
  assert.equal(parseTime('2025-10-01 00:43:52'), want);
  assert.equal(parseTime('2025-10-01 00:43:52Z'), want);
  assert.equal(parseTime(' 2025-10-01T00:43:52Z\n'), want, '前后的空白不碍事');
  assert.equal(parseTime('2025-10-01T08:43:52+08:00'), want);
  assert.equal(parseTime('2025-10-01T08:43:52+0800'), want);
  assert.equal(parseTime('2025-10-01T08:43:52 +08'), want);
  assert.equal(parseTime('2025-09-30T19:43:52-05:00'), want);
  assert.equal(parseTime('2025-10-01T00:43:52.500Z'), want + 500);
  assert.equal(parseTime('2025-10-01T00:43:52.1234567Z'), want + 123);
  assert.equal(parseTime('2025-10-01T00:43:52,5Z'), want + 500);
  assert.equal(parseTime('2025-10-01T00:43Z'), want - 52e3);
});

test('时间戳：坏的一律是 NaN，不去猜', () => {
  for (const s of ['', undefined, 'garbage', '2025-10-01', '2025-10-01T00:43:5Z', '225-10-01T00:43:52Z', '2025-13-01T00:00:00Z', '2025/10/01 00:43:52', '1759279432']) {
    assert.ok(Number.isNaN(parseTime(s)), `${s} 应当认不出来`);
  }
});

test('数：空的和不是数的是 NaN，小数逗号也认', () => {
  assert.ok(Number.isNaN(NUM('')));
  assert.ok(Number.isNaN(NUM('   ')));
  assert.ok(Number.isNaN(NUM(undefined)));
  assert.ok(Number.isNaN(NUM('12abc')));
  assert.equal(NUM(' 157 '), 157);
  assert.equal(NUM('-3.5'), -3.5);
  assert.equal(NUM('39,9975'), 39.9975);
  assert.ok(Number.isNaN(NUM('1,234,567')));
});

test('元素：带前缀、带属性、自闭合都找得到，名字只是前半截相同的不算', () => {
  const xml = '<a><trkseg><trkpt lat="1" lon="2"/><gpx:trkpt lat=\'3\' lon=\'4\'><ele>5</ele></gpx:trkpt><trkpt\n lat="6" lon="7"></trkpt ></trkseg><trk>x</trk><mytrkpt/><trkpt2/> trkpt </a>';
  const pts = elements(xml, 'trkpt');
  assert.equal(pts.length, 3);
  assert.deepEqual(pts.map((p) => p.closed), [true, true, true]);
  assert.equal(xml.slice(pts[0].bodyStart, pts[0].bodyEnd), '');
  assert.equal(xml.slice(pts[1].bodyStart, pts[1].bodyEnd), '<ele>5</ele>');
  assert.equal(xml.slice(pts[1].start, pts[1].start + 10), '<gpx:trkpt');
  assert.equal(attr(pts[0].attrs, 'lat'), '1');
  assert.equal(attr(pts[1].attrs, 'lon'), '4', '单引号的属性');
  assert.equal(attr(pts[2].attrs, 'lat'), '6', '标签名后面换行');
  assert.equal(attr(pts[1].attrs, 'missing'), undefined);
  const trk = elements(xml, 'trk');
  assert.equal(trk.length, 1, 'trkseg 和 trkpt 不是 trk');
  assert.equal(xml.slice(trk[0].bodyStart, trk[0].bodyEnd), 'x');
  // 大小写写得不规范的文件也认
  const upper = '<GPX><TRK><TRKPT LAT="1" LON="2"><ELE>5</ELE></TRKPT><TRKPT LAT="3" LON="4"/></TRK></GPX>';
  assert.equal(elements(upper, 'trkpt').length, 2);
  assert.equal(attr(elements(upper, 'trkpt')[1].attrs, 'lat'), '3');
  assert.equal(elements(upper, 'trk').length, 1);
});

test('元素：没有结束标签的（文件截断、标签损坏）内容到下一个同名元素或末尾为止', () => {
  const xml = '<Trackpoint><Time>a</Time><Trackpoint><Time>b</Time></Trackpoint><Trackpoint><Time>c</Ti';
  const pts = elements(xml, 'Trackpoint');
  assert.deepEqual(pts.map((p) => xml.slice(p.bodyStart, p.bodyEnd)), ['<Time>a</Time>', '<Time>b</Time>', '<Time>c</Ti']);
  assert.deepEqual(pts.map((p) => p.closed), [false, true, false]);
  // 只在给定的范围里找
  assert.equal(elements(xml, 'Trackpoint', pts[1].start).length, 2);
  assert.equal(elements(xml, 'Trackpoint', 0, pts[1].start).length, 1);
});

test('整理：去掉 BOM 和注释，CDATA 拆成普通文字', () => {
  assert.equal(stripNoise('\uFEFF<a/>'), '<a/>');
  assert.equal(stripNoise('<a><!-- <b>1</b> --><b>2</b></a>'), '<a><b>2</b></a>');
  const t = stripNoise('<name><![CDATA[5 km <轻松> & 放松]]></name>');
  assert.equal(t, '<name>5 km &lt;轻松> &amp; 放松</name>');
  assert.equal(decodeXml(t.slice(6, -7)), '5 km <轻松> & 放松');
  const plain = '<a>没有注释</a>';
  assert.equal(stripNoise(plain), plain);
});

test('字段：前缀和属性随意，空的和没有结束标签的不读', () => {
  const re = fieldRe('DistanceMeters');
  assert.equal(pick(re, '<DistanceMeters>12.5</DistanceMeters>'), 12.5);
  assert.equal(pick(re, '<tcx:DistanceMeters unit="m"> 12.5 </tcx:DistanceMeters >'), 12.5);
  assert.ok(Number.isNaN(pick(re, '<DistanceMeters></DistanceMeters>')));
  assert.ok(Number.isNaN(pick(re, '<DistanceMeters/>')));
  assert.ok(Number.isNaN(pick(re, '<DistanceMeters>12<HeartRateBpm>')));
  assert.ok(Number.isNaN(pick(fieldRe('Cadence'), '<ns3:RunCadence>80</ns3:RunCadence>')), 'RunCadence 不是 Cadence');
});

test('实体还原', () => {
  assert.equal(decodeXml(' Tom &amp; Jerry&apos;s &lt;5K&gt; &#36305;&#x6B65; '), "Tom & Jerry's <5K> 跑步");
  assert.equal(decodeXml(undefined), '');
});

test('按内容认格式，不看扩展名', () => {
  assert.equal(sniffFormat('<?xml version="1.0"?><TrainingCenterDatabase xmlns="x">'), 'tcx');
  assert.equal(sniffFormat('<?xml version="1.0"?>\n<tcx:TrainingCenterDatabase xmlns:tcx="x">'), 'tcx');
  assert.equal(sniffFormat('<?xml version="1.0"?><gpx version="1.1" creator="x">'), 'gpx');
  assert.equal(sniffFormat('<gpx:gpx xmlns:gpx="x">'), 'gpx');
  assert.equal(sniffFormat(`${' '.repeat(5000)}<gpx version="1.0">`), 'gpx', '根元素不在开头几千个字符里也能认');
  assert.equal(sniffFormat('<Trackpoint><Time>2025-01-01T00:00:00Z</Time></Trackpoint>'), 'tcx', '开头被截掉的 TCX');
  assert.equal(sniffFormat('<trkpt lat="1" lon="2"><time>2025-01-01T00:00:00Z</time></trkpt>'), 'gpx', '开头被截掉的 GPX');
  assert.equal(sniffFormat('<kml><Placemark/></kml>'), '');
  assert.equal(sniffFormat('不是 XML'), '');
});

const bytes = (...parts) => {
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
const utf16 = (s, bigEndian) => {
  const out = new Uint8Array(s.length * 2);
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    out[i * 2 + (bigEndian ? 1 : 0)] = c & 0xff;
    out[i * 2 + (bigEndian ? 0 : 1)] = c >> 8;
  }
  return out;
};

test('文件字节 → 文本：UTF-8 带不带 BOM、UTF-16 两种字节序、没有 BOM 的 UTF-16', () => {
  const text = '<?xml version="1.0"?><gpx creator="高驰"><trk><name>晨跑</name></trk></gpx>';
  const utf8 = new TextEncoder().encode(text);
  assert.equal(decodeText(utf8), text);
  assert.equal(decodeText(utf8.buffer), text, 'ArrayBuffer 也行');
  assert.equal(decodeText(bytes([0xef, 0xbb, 0xbf], utf8)), text, 'UTF-8 BOM 要去掉');
  assert.equal(decodeText(bytes([0xff, 0xfe], utf16(text, false))), text, 'UTF-16 小端');
  assert.equal(decodeText(bytes([0xfe, 0xff], utf16(text, true))), text, 'UTF-16 大端');
  assert.equal(decodeText(utf16(text, false)), text, '没有 BOM 的 UTF-16 小端');
  assert.equal(decodeText(utf16(text, true)), text, '没有 BOM 的 UTF-16 大端');
  assert.equal(decodeText(new Uint8Array(0)), '');
});

test('文件字节 → 文本：XML 声明里写了别的编码就照着解，不认识的编码按 UTF-8', () => {
  // “晨跑”的 GBK 编码
  const gbk = bytes(new TextEncoder().encode('<?xml version="1.0" encoding="GBK"?><name>'), [0xb3, 0xbf, 0xc5, 0xdc], new TextEncoder().encode('</name>'));
  assert.equal(decodeText(gbk), '<?xml version="1.0" encoding="GBK"?><name>晨跑</name>');
  const odd = new TextEncoder().encode('<?xml version="1.0" encoding="no-such-charset"?><name>晨跑</name>');
  assert.equal(decodeText(odd), '<?xml version="1.0" encoding="no-such-charset"?><name>晨跑</name>');
});
