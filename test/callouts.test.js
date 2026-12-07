import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutCallouts, calloutsSvg, calloutSentence, calloutAnchors, calloutObstacles, wrapCallout, CALLOUT_TEXT, CALLOUT_SIZES, BAND } from '../src/ui/paint/callouts.js';
import { textW } from '../src/ui/charts.js';
import { bigNum, numWidth } from '../src/ui/type.js';

const model = (W = 1040) => {
  const xs = Array.from({ length: 24 }, (_, i) => Math.round(50 + i / 23 * (W - 66)));
  const top = xs.map((x, i) => [x, 110 - Math.cos(i / 3) * 40]);
  return { W, H: 506, left: 50, right: W - 12, top: 10, bottom: 472, fieldTop: 241, months: [],
    skyline: [top], front: [top.map(([x,y])=>[x,y+25])], bank: xs.map((x,i)=>[x,420+i]),
    fog: [[150,245]], flowers: xs.map((x,i)=>({x,y:280+i%3*22,r:7+i%4})), last: null, best: null };
};
const SIZES = ['sm', 'lg'];
/** 标注那一层 SVG 里每一条的样子：引线的两头、小圈、每一行字的位置。 */
const drawn = (svg) => [...svg.matchAll(/<g class="tip" data-key="(\w+)">(.*?)<\/g>/gs)].map(([, key, body]) => {
  const lead = body.match(/<path class="lead" d="M([\d.-]+) ([\d.-]+)V([\d.-]+)"\/><circle class="ring" cx="([\d.-]+)" cy="([\d.-]+)" r="([\d.-]+)"\/>/);
  const lines = [...body.matchAll(/<tspan x="([\d.-]+)" y="([\d.-]+)">/g)].map((x) => ({ x: +x[1], y: +x[2] }));
  return { key, x: +lead[1], outer: +lead[2], inner: +lead[3], cx: +lead[4], cy: +lead[5], r: +lead[6], anchor: body.match(/<text text-anchor="(\w+)">/)[1], lines };
});

test('两档字号：小字那档和原来一样（12.5，最多三行），大字那档 15.5、最多两行，留白都放得下', () => {
  assert.deepEqual([CALLOUT_SIZES.sm.fs, CALLOUT_SIZES.sm.lh, CALLOUT_SIZES.sm.lines], [12.5, 17, 3]);
  assert.deepEqual([CALLOUT_SIZES.lg.fs, CALLOUT_SIZES.lg.lh, CALLOUT_SIZES.lg.lines], [15.5, 19.5, 2]);
  for (const size of SIZES) {
    const S = CALLOUT_SIZES[size];
    // 字贴着画框排：第一行离画框 9，最多 lines 行，整块不超出留白
    assert.ok(9 + (S.lines - 1) * S.lh + S.fs <= BAND, `${size}：${S.lines} 行放得进 ${BAND} 高的留白`);
    assert.ok(S.gap >= 14 && S.pad >= 8);
  }
  assert.ok(9 + 2 * CALLOUT_SIZES.lg.lh + CALLOUT_SIZES.lg.fs > BAND, '大字排三行放不下，所以只许两行');
  // 画里的字跟着放大的那一档，引线要让开的地方也大一圈
  const m = model();
  m.last = { x: 500, y: 90, v: 45 };
  m.months = [{ x: 300, label: '12月' }];
  const [a, b] = SIZES.map((size) => calloutObstacles(m, size));
  assert.equal(a.length, b.length);
  a.forEach((r, k) => assert.ok(b[k][0] <= r[0] && b[k][1] >= r[1] && b[k][2] <= r[2] && b[k][3] >= r[3] && b[k][1] - b[k][0] > r[1] - r[0], '大字那档的每一块都盖住小字那档的'));
});

test('引线指向原始数据点，同边注释不相交、不出画面；视图窄到放不下就退回图例——两档字号都一样', () => {
  for (const size of SIZES) {
    const S = CALLOUT_SIZES[size];
    for (const w of [1040, 500, 200]) {
      const m = model(w);
      for (const mode of ['plain','oil']) {
        const result = layoutCallouts(m,mode,[],size);
        assert.equal(layoutCallouts(m,mode,[],size), result, '同一份数据、同一种模式、同一档只算一次');
        const seen = new Set();
        for (const p of result.picks) {
          const source = {hill:m.skyline.flat(), wood:m.front.flat(), run:m.flowers.map(f=>[f.x,f.y]), river:m.bank}[p.key];
          if(source) assert.ok(source.some(([x,y])=>x===p.x && y===p.y));
          assert.ok(calloutAnchors(m,size)[p.key].some((a)=>a.x===p.x && a.y===p.y), `${size} ${p.key}：指的是挑出来的落点`);
          assert.ok(!seen.has(p.key) && p.x0>=0 && p.x1<=w); seen.add(p.key);
          assert.equal(p.lines.join(''),calloutSentence(CALLOUT_TEXT[mode][p.key]).join(''));
          assert.ok(p.lines.length>=1 && p.lines.length<=S.lines, `${size}：最多 ${S.lines} 行`);
          // 字真有这么宽：占的范围容得下最宽的一行（按这一档的字号量）
          assert.ok(p.x1-p.x0 >= Math.max(...p.lines.map((s)=>textW(s,S.fs))) + S.pad - 1e-9, `${size} ${p.key}：留的地方不比字窄`);
          for (const q of result.picks) if(q!==p && q.band===p.band) assert.ok(p.x1+S.gap-0.1<=q.x0 || q.x1+S.gap-0.1<=p.x0, `${size}：${p.key} 和 ${q.key} 互相不压`);
        }
        assert.ok(w>200 || result.dropped.length>0);
        for(const k of result.dropped) assert.ok(!seen.has(k));
        // 画出来：类名里写着是哪一档；引线从留白里的字旁边一直落到锚点的小圈上；每一行字都在留白里、不出画面
        const svg = calloutsSvg(m,mode,result,size);
        assert.match(svg, new RegExp(`^<svg class="scroll-tips ${size}" viewBox="0 ${-BAND} ${w} ${506 + 2 * BAND}"`));
        const tips = drawn(svg);
        assert.deepEqual(tips.map((t)=>t.key), result.picks.map((p)=>p.key));
        tips.forEach((t,k) => {
          const p = result.picks[k];
          const near = (x,y) => Math.abs(x-y) <= 0.051;
          assert.ok(near(t.x,p.x) && near(t.cx,p.x) && near(t.cy,p.y) && near(t.r,p.ring), `${size} ${p.key}：小圈圈着锚点`);
          const top = p.band==='top';
          assert.ok(near(t.inner, top ? p.y-p.ring : p.y+p.ring), `${size} ${p.key}：引线落在小圈上`);
          assert.ok(top ? t.outer<0 && t.outer>=-BAND : t.outer>506 && t.outer<=506+BAND, `${size} ${p.key}：引线的另一头在留白里`);
          assert.equal(t.lines.length, p.lines.length);
          for (const [i,l] of t.lines.entries()) {
            assert.ok(top ? l.y-S.fs>=-BAND && l.y<=-8 : l.y-S.fs>=506+2 && l.y+S.fs*0.3<=506+BAND, `${size} ${p.key}：第 ${i+1} 行字在留白里（y=${l.y}）`);
            if (i) assert.ok(near(l.y-t.lines[i-1].y, S.lh), '行距');
            assert.ok(near(l.x, p.side==='r' ? p.x+S.pad : p.x-S.pad) && t.anchor===(p.side==='r'?'start':'end'), '字挨着引线，在它说好的那一边');
          }
        });
      }
    }
  }
  // 两档各排各的：同一份数据，大字那档占的地方更宽
  const m = model();
  const sm = layoutCallouts(m,'oil',[],'sm'), lg = layoutCallouts(m,'oil',[],'lg');
  assert.notEqual(sm, lg);
  assert.equal(layoutCallouts(m), sm, '不写哪一档就是小字那档');
  assert.equal(layoutCallouts(m,'oil',[],'sm'), sm, '排过大字那档以后，小字那档的结果还在（缓存按 模式+字号 分开）');
  for (const p of lg.picks) {
    const q = sm.picks.find((x)=>x.key===p.key);
    if (q && q.lines.length===p.lines.length) assert.ok(p.x1-p.x0 > q.x1-q.x0, `${p.key}：字大了，占得更宽`);
  }
  assert.ok(lg.picks.length >= 3, `大字那档在 1040 宽的画面里摆下了 ${lg.picks.length} 条`);
});

test('换周：日期优先，其余标注保持原处；没有数据的林线不引线——两档字号都一样', () => {
  for (const size of SIZES) {
    const m = model(); m.front=[];
    const base = layoutCallouts(m,'oil',[],size);
    assert.ok(!base.picks.some(p=>p.key==='wood'));
    assert.ok(!base.dropped.includes('wood'), '根本没有可指的地方，不算摆不下');
    const at=base.picks.find(p=>p.key==='hill'); assert.ok(at);
    const placed=layoutCallouts(m,'oil',[{x:at.x, y:at.y, label:'2026-10-28 43.4'}],size);
    assert.ok(placed.dropped.includes(at.key)); assert.ok(placed.picks.every(p=>base.picks.includes(p)), `${size}：没让路的标注一动不动`);
    assert.ok(placed.picks.length >= base.picks.length - 2 && placed.picks.length < base.picks.length);
    assert.ok(!calloutsSvg(m,'oil',placed,size).includes('data-key="hill"'));
    assert.equal(layoutCallouts(m,'oil',[],size),base);
    // 游标的读数写在点的右边，占着一块地方：引线从上面穿过这块地方的标注也要让开，读数底下的不用
    // （太靠右的读数会翻到左边去写，这里只看不翻的）
    const top = base.picks.filter((p)=>p.band==='top' && p.x < m.right - 200);
    assert.ok(top.length >= 1);
    for (const p of top) {
      const hit = layoutCallouts(m,'oil',[{x:p.x-30, y:p.y+2, label:'2026-10-28 43.4'}],size);
      assert.ok(hit.dropped.includes(p.key), `${size}：读数压着 ${p.key} 的引线，${p.key} 让到图例里`);
      const miss = layoutCallouts(m,'oil',[{x:p.x-30, y:p.y+60, label:'2026-10-28 43.4'}],size);
      assert.ok(miss.picks.includes(p), `${size}：读数在 ${p.key} 的落点下面老远，不碍事`);
    }
  }
});

test('正文按短语换行；回退字体只影响字形，不改大数的版宽', () => {
  assert.deepEqual(wrapCallout('山', '越高，|跑力越强', 2).lines,['山越高，','跑力越强']);
  // 字号大了，同样的折法更宽；折在哪儿不变
  const a = wrapCallout('山顶', '越高，|那一周的|跑力越强', 2), b = wrapCallout('山顶', '越高，|那一周的|跑力越强', 2, CALLOUT_SIZES.lg.fs);
  assert.deepEqual(a.lines, b.lines);
  assert.ok(Math.abs(b.w / a.w - CALLOUT_SIZES.lg.fs / CALLOUT_SIZES.sm.fs) < 1e-9);
  for(const s of ['22:30','1:44:44','5.4%','92%']) {
    const svg=bigNum(s), w=Math.round(numWidth(s)*1000)/10;
    assert.ok(svg.includes(`viewBox="0 0 ${w} `) && svg.includes(`textLength="${w}"`) && svg.includes(`aria-label="${s}"`));
  }
});
