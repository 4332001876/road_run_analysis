import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rng, mix, hatchSegments, inside, daub } from '../src/ui/art/kit.js';
import { leafGeom, leaf, palmateGeom, palmate, sprigBuild, sprig, fern, bloom } from '../src/ui/art/plants.js';
import { butterfly, crystal, solid } from '../src/ui/art/cabinet.js';
import { vista } from '../src/ui/art/scene.js';
import { frontispiece, plate, withPlates, PLATES } from '../src/ui/ornaments.js';
import { render } from '../src/ui/view.js';

// 版画是程序画的，这里不开浏览器，用结构和几何来钉住“画对了”：
// 标签配平、没有算坏的数、叶子不透明、叶脉不出叶缘、排线不出多边形、晶体的前后面数对。

/** 标签要配平，里面不能有算坏了的数。 */
function wellFormed(s, what) {
  assert.equal(/NaN|undefined|Infinity|null/.test(s), false, `${what}: 输出里有算坏的值`);
  const stack = [];
  for (const m of s.matchAll(/<(\/?)([a-zA-Z]+)([^>]*?)(\/?)>/g)) {
    if (m[4]) continue;
    if (m[1]) assert.equal(stack.pop(), m[2], `${what}: </${m[2]}> 配不上`);
    else stack.push(m[2]);
  }
  assert.deepEqual(stack, [], `${what}: 有没关上的标签`);
}

test('随机数可复现；颜色混合得到不透明的十六进制色', () => {
  const a = rng(42);
  const b = rng(42);
  const xs = [a(), a(), a()];
  assert.deepEqual(xs, [b(), b(), b()]);
  assert.ok(xs.every((x) => x >= 0 && x < 1));
  assert.notDeepEqual(xs, [rng(43)(), rng(43)(), rng(43)()]);
  assert.equal(mix('#000000', '#ffffff', 0.5), '#808080');
  assert.equal(mix('#336699', '#ffffff', 1), '#336699');
});

test('排线：每根都落在多边形里面，凹多边形也一样', () => {
  const square = [[0, 0], [10, 0], [10, 10], [0, 10]];
  const rows = hatchSegments(square, 0, 2);
  assert.equal(rows.length, 5);
  for (const [p, q] of rows) assert.ok(Math.abs(Math.abs(q[0] - p[0]) - 10) < 1e-9 && Math.abs(q[1] - p[1]) < 1e-9);
  // 一个 L 形：斜着排线时有的线会被缺口切成两段
  const ell = [[0, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10]];
  const segs = hatchSegments(ell, 45, 0.7);
  assert.ok(segs.length > 12);
  for (const [p, q] of segs) {
    for (const u of [0.1, 0.5, 0.9]) assert.ok(inside([p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u], ell), '排线伸出了多边形');
  }
  assert.deepEqual(hatchSegments(square, 30, 0), []);
});

test('叶子：叶脉的终点和控制点都在叶缘以内（上一版的毛刺就是叶脉画出了叶子）', () => {
  const R = rng(7);
  for (let k = 0; k < 300; k++) {
    const L = 8 + R() * 70;
    const g = leafGeom({
      L,
      W: L * (0.14 + R() * 0.3),
      teeth: k % 4 === 0 ? 0 : 3 + Math.floor(R() * 8),
      toothH: 0.1 + R() * 0.26,
      curve: (R() - 0.5) * 0.5,
      asym: 0.8 + R() * 0.4,
      shape: 0.55 + R() * 1,
      pet: R() * 6,
      veins: 2 + Math.floor(R() * 5),
    });
    assert.ok(g.veins.length >= 4);
    for (const [, c, e] of g.veins) {
      assert.ok(inside(c, g.outline), `第 ${k} 片：侧脉的控制点在叶子外面`);
      assert.ok(inside(e, g.outline), `第 ${k} 片：侧脉的终点在叶子外面`);
    }
    // 叶尖和叶基两侧收到同一点上，锯齿在两端收干净
    for (const i of [0, g.N]) assert.ok(Math.hypot(g.right[i][0] - g.left[i][0], g.right[i][1] - g.left[i][1]) < 1e-6);
  }
});

test('叶子：纸底和淡彩都不透明，墨线在最上面，不用带 id 的裁切或图案（上一版的重影来源）', () => {
  const one = leaf({ L: 40, W: 13, teeth: 7, pet: 4 });
  wellFormed(one, '叶');
  assert.match(one, /<path class="lf" d="M[^"]+Z" fill="#fbf8f1"\/>/, '先铺纸色的底');
  assert.match(one, /<path class="ws" d="M[^"]+Z" fill="#[0-9a-f]{6}" stroke="#[0-9a-f]{6}" stroke-width=".8" stroke-opacity=/, '一笔淡彩，边上有积色');
  assert.match(one, /fill="none" stroke="#4a463c" stroke-width=".5" stroke-opacity="0.62" stroke-linejoin="round"\/>$/, '最后一笔是墨线轮廓');
  assert.ok(one.indexOf('class="lf"') < one.indexOf('class="ws"'));
  // 淡彩和墨线套不准：色块的路径不等于轮廓的路径
  const paths = [...one.matchAll(/ d="([^"]+)"/g)].map((m) => m[1]);
  assert.notEqual(one.match(/class="ws" d="([^"]+)"/)[1], paths[1]);
  for (const [name, art] of [['枝', sprig({ seed: 3 })], ['醋栗', sprig({ seed: 3, fruit: 'currant', palmate: true })], ['蕨', fern({ seed: 4 })], ['花', bloom({ seed: 5 })]]) {
    wellFormed(art, name);
    const bodies = art.match(/<path class="(?:lf|ws)"[^>]*>/g) || [];
    assert.ok(bodies.length >= 3, `${name}: 应当有若干片叶`);
    for (const b of bodies) assert.equal(/fill-opacity/.test(b), false, `${name}: 叶片的底和淡彩必须不透明`);
    assert.equal(/url\(#|clip-path| id="/.test(art), false, `${name}: 不应依赖 id`);
  }
});

test('掌状裂叶：外缘对叶基是星形的，叶脉都在叶子里面', () => {
  for (const [seed, lobes] of [[1, 5], [2, 5], [3, 3], [4, 3], [5, 5]]) {
    const g = palmateGeom({ L: 30 + seed * 4, lobes, pet: 6, seed });
    assert.ok(g.outline.length > 60, '裂片合起来有一圈外缘');
    assert.ok(g.radius.every((r, i) => r >= g.raw[i] && Number.isFinite(r)));
    // 正上方是中裂片，最长；两侧的缺刻比裂片尖短得多
    const top = g.raw[60];
    assert.ok(top > 0.8 * (30 + seed * 4) && Math.max(...g.raw) <= top * 1.3);
    assert.ok(Math.min(...g.raw.slice(46, 75)) < top * 0.85, '裂片之间有缺刻');
    assert.equal(g.veins.length, lobes * 5);
    for (const [, c, e] of g.veins) {
      assert.ok(inside(c, g.outline), `种子 ${seed}: 叶脉的中段在叶子外面`);
      assert.ok(inside(e, g.outline), `种子 ${seed}: 叶脉的终点在叶子外面`);
    }
  }
  wellFormed(palmate({ L: 36, pet: 8, seed: 3 }), '掌状叶');
});

test('醋栗的果串：从叶腋出来，垂直挂在叶腋下方，上大下小', () => {
  for (const seed of [3, 12, 131]) {
    const h = 120;
    const { nodes, racemes } = sprigBuild({ seed, h, fruit: 'currant', palmate: true, leaves: 7 });
    assert.ok(racemes.length >= 2, '至少两串');
    for (const r of racemes) {
      const node = nodes.find((n) => n.x === r.axis[0][0] && n.y === r.axis[0][1]);
      assert.ok(node, '果轴的起点是一个叶腋');
      assert.ok(r.berries.length >= 6);
      for (const [bx, by] of r.berries) {
        assert.ok(by > node.y, '果子都在叶腋下方');
        assert.ok(Math.abs(bx - node.x) < 11, '果串是垂下来的，不向旁边撇');
      }
      // 果轴离开叶腋后几乎是一条竖线，一路向下
      const hang = r.axis.slice(2);
      for (let k = 1; k < hang.length; k++) assert.ok(hang[k][1] > hang[k - 1][1]);
      assert.ok(Math.max(...hang.map((p) => p[0])) - Math.min(...hang.map((p) => p[0])) < 2);
      // berries 是从下往上记的：最上面那颗比最下面那颗大
      assert.ok(r.berries.at(-1)[2] > r.berries[0][2]);
      assert.ok(r.berries[0][1] > r.berries.at(-1)[1]);
    }
  }
  assert.equal(sprigBuild({ seed: 3 }).racemes.length, 0);
});

test('同样的参数画出同样的图，换种子就不一样', () => {
  assert.equal(sprig({ seed: 11 }), sprig({ seed: 11 }));
  assert.notEqual(sprig({ seed: 11 }), sprig({ seed: 12 }));
  assert.equal(fern({ seed: 2 }), fern({ seed: 2 }));
  assert.match(sprig({ seed: 1 }), /^<svg class="vignette" viewBox="-50 -100 100 102" aria-hidden="true"/);
});

test('晶体：朝前的面和背后的面各占一半，背面的棱是虚线', () => {
  for (const [name, total] of [['cube', 6], ['octahedron', 8], ['quartz', 18], ['rhombic', 12]]) {
    const s = solid(name, { yaw: 27, pitch: 19, s: 10 });
    assert.equal(s.front + s.back, total, name);
    assert.equal(s.front, total / 2, `${name}: 中心对称的凸多面体，一半的面朝前`);
    assert.equal((s.markup.match(/stroke-dasharray/g) || []).length, s.back, name);
    wellFormed(s.markup, name);
  }
  wellFormed(crystal({ kind: 0 }), '晶体图版');
  wellFormed(crystal({ kind: 1 }), '晶簇图版');
});

test('蝴蝶：左右两扇翅膀是同一份图形的镜像', () => {
  const b = butterfly({ kind: 1 });
  wellFormed(b, '蝴蝶');
  const wings = b.match(/<g class="flap">.*?<\/g>/g);
  assert.equal(wings.length, 2);
  assert.equal(wings[0], wings[1]);
  assert.match(b, /<g transform="scale\(-1 1\)"><g class="flap">/);
});

test('卷首远景：各层齐全，只有一笔是“画”出来的，体积可控', () => {
  const v = vista({ seed: 9 });
  wellFormed(v, '远景');
  assert.equal(v, vista({ seed: 9 }));
  for (const layer of ['v-sky', 'v-far', 'v-ground', 'v-house', 'v-near', 'v-plants', 'v-fly', 'v-cloud']) assert.ok(v.includes(`class="${layer}"`), layer);
  assert.equal(v.includes('v-rays'), false, '不再画太阳的圆盘和光芒');
  assert.equal((v.match(/class="draw" pathLength="1"/g) || []).length, 1);
  assert.equal((v.match(/class="sway"/g) || []).length, 6, '六株前景标本');
  assert.equal((v.match(/class="flit"/g) || []).length, 3, '三只蝴蝶');
  // 这张图在页面上只出现一次，可以用 id；但 id 必须带 vz- 前缀、不重复，引用的都有定义
  const ids = [...v.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(ids.length >= 4);
  assert.ok(ids.every((id) => id.startsWith('vz-')), ids.join(' '));
  assert.equal(new Set(ids).size, ids.length);
  for (const m of v.matchAll(/url\(#([^)]+)\)/g)) assert.ok(ids.includes(m[1]), `引用了没有定义的 ${m[1]}`);
  // 园景整个裁在画框里，画框外只有标本和蝴蝶
  assert.match(v, /<g clip-path="url\(#vz-frame\)"><g class="v-sky">/);
  assert.ok(v.length < 700000, `远景有 ${v.length} 个字符，太大了`);
  assert.equal(frontispiece(), v);
});

test('排笔的笔触：半透明，只用在天和草地上，不出画框', () => {
  const one = daub(100, 400, 50, 30, '#8bacc2', { seed: 3, op: 0.3 });
  assert.equal(one, daub(100, 400, 50, 30, '#8bacc2', { seed: 3, op: 0.3 }));
  assert.match(one, /^<path class="db" d="M[^"]+Z" fill="#8bacc2" fill-opacity="0.30" stroke="#[0-9a-f]{6}" stroke-width=".7" stroke-opacity="0.2"\/>$/);
  const coords = (d) => {
    const n = d.match(/-?\d+(?:\.\d+)?/g).map(Number);
    return n.flatMap((x, i) => (i % 2 ? [] : [[x, n[i + 1]]]));
  };
  for (const [x, y] of coords(one.match(/ d="([^"]+)"/)[1])) {
    assert.ok(x >= 100 - 8 && x <= 400 + 8, '笔触不超出起止点太多');
    assert.ok(Math.abs(y - 50) <= 30 * 0.7, '笔触的厚度有限');
  }

  const v = vista({ seed: 9 });
  const at = (cls) => v.indexOf(`<g class="${cls}">`);
  // 半透明的笔触叠在别的东西上会透出重影：只能在天和草地这两层
  assert.equal(v.slice(at('v-far'), at('v-ground')).includes('class="db"'), false, '远山远林不用');
  assert.equal(v.slice(at('v-house')).includes('class="db"'), false, '温室、近景、标本、蝴蝶不用');
  const strokes = [...v.slice(0, at('v-house')).matchAll(/class="db" d="([^"]+)"/g)].map((m) => coords(m[1]));
  assert.ok(strokes.length >= 20, `天和草地一共 ${strokes.length} 笔`);
  for (const pts of strokes) for (const [x, y] of pts) assert.ok(x >= 13 - 9 && x <= 1187 + 9 && y >= 13 - 20 && y <= 387 + 20, `笔触离画框太远: ${x}, ${y}`);
});

test('章节小图：循环取用，只挂在章节标题上', () => {
  assert.ok(PLATES.length >= 8);
  for (let i = 0; i < PLATES.length; i++) wellFormed(plate(i), PLATES[i].name);
  assert.equal(plate(0), plate(PLATES.length));
  assert.notEqual(plate(0), plate(1));
  const html = withPlates('<section class="a">\n  <h2>甲</h2><p>x</p></section><section class="about"><details><summary><h2>乙</h2></summary></details></section><section><h2>丙</h2></section>');
  assert.equal((html.match(/class="plate"/g) || []).length, 2);
  assert.ok(html.includes('<summary><h2>乙</h2></summary>'));
  assert.match(html, /<h2>甲<span class="plate"/);
});

test('首页带卷首图和进场动画的标记', () => {
  const html = render({ phase: 'idle' });
  assert.match(html, /<main class="landing enter">/);
  assert.equal((html.match(/<svg class="vista"/g) || []).length, 1);
  wellFormed(html.replace(/<input[^>]*>/g, '').replace(/<br>/g, ''), '首页');
});
