import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inside, chain } from '../src/ui/art/kit.js';
import { camera, hull, area, SUN, shadowOf } from '../src/ui/art/space.js';
import { vaultBlock, glasshouse } from '../src/ui/art/glasshouse.js';
import { tree } from '../src/ui/art/foliage.js';
import { person } from '../src/ui/art/figures.js';
import { layout } from '../src/ui/art/scene.js';
import { frontispiece } from '../src/ui/ornaments.js';
import { createApp } from '../src/ui/main.js';

// 卷首远景的透视、遮挡和布置。都是几何关系，不开浏览器。

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

test('相机：竖线仍然竖直，近大远小，无穷远的地面落在地平线上，ground 是 project 的逆', () => {
  const cam = camera({ x: 0, y: 11, z: 0, focal: 780, cx: 600, cy: 236 });
  const a = cam.project([5, 0, 100]);
  const b = cam.project([5, 30, 100]);
  assert.ok(near(a[0], b[0]), '两点透视：竖线不倾斜');
  assert.ok(b[1] < a[1]);
  assert.ok(cam.scale(50) > cam.scale(100) && near(cam.scale(100) * 2, cam.scale(50)));
  assert.ok(near(cam.project([0, 0, 1e9])[1], 236, 1e-3), '地平线');
  assert.ok(near(cam.project([0, 11, 300])[1], 236), '和相机一样高的点在地平线上');
  for (const p of [[-30, 0, 70], [12, 0, 150], [80, 0, 400]]) {
    const [sx, sy] = cam.project(p);
    const g = cam.ground(sx, sy);
    for (let k = 0; k < 3; k++) assert.ok(near(g[k], p[k], 1e-6));
  }
});

test('凸包、绕向一致；影子沿光线落到地上', () => {
  const h = hull([[0, 0], [4, 0], [4, 3], [0, 3], [2, 1], [1, 2], [4, 0]]);
  assert.equal(h.length, 4);
  const h2 = hull([[10, 10], [13, 11], [12, 15], [11, 12]]);
  assert.equal(Math.sign(area(h)), Math.sign(area(h2)), '所有凸包绕向相同，合在一条路径里是并集');
  const s = shadowOf([0, 10, 0], SUN);
  assert.equal(s[1], 0);
  assert.ok(s[0] > 0 && s[2] > 0, '光从左前方来，影子落向右后方');
});

test('线段接成折线：去重、首尾相接、共线的中间点去掉', () => {
  const d = chain([
    [[0, 0], [10, 0]],
    [[10, 0], [20, 0]],
    [[20, 0], [10, 0]],
    [[20, 0], [30, 0]],
    [[30, 0], [30, 10]],
  ]);
  assert.equal(d, 'M0 0L30 0L30 10');
  assert.equal(chain([[[1, 1], [1, 1]]]), '', '零长度的段丢掉');
});

test('温室的一段拱：凸的，块块都有面积，一头半穹顶', () => {
  const panes = vaultBlock({ a0: 0, a1: 20, r: 8, hw: 4, rv: 7, apse1: true });
  assert.ok(panes.length > 100);
  assert.ok(panes.some((p) => p.kind === 'stone') && panes.some((p) => p.kind === 'glass'));
  for (const p of panes) {
    assert.equal(p.major.length, p.pts.length);
    for (const [a, b, v] of p.pts) {
      assert.ok(v >= 0 && v <= 11 + 1e-9, '高度在地面和屋脊之间');
      assert.ok(Math.abs(b) <= 8 + 1e-9);
      assert.ok(a >= 0 - 1e-9 && a <= 28 + 1e-9, '半穹顶向外伸出一个半宽');
    }
  }
});

test('温室：朝前的玻璃在画面上互不重叠（所以不会叠出重影），影子落在右边的地上', () => {
  const L = layout();
  const g = glasshouse(L.cam, { ...L.house, seed: 5 });
  assert.deepEqual(g.parts.map((p) => p.name).sort(), ['hall', 'lantern', 'porch', 'wl', 'wr']);
  assert.equal(g.parts.at(-1).name, 'porch', '门廊离相机最近，最后画');
  assert.equal(g.parts[1].name, 'hall');
  for (const part of g.parts) {
    assert.ok(part.front > 10 && part.back > 10, part.name);
    const fronts = part.panes.filter((p) => p.front);
    const polys = fronts.map((p) => p.scr.map((q) => [q[0], q[1]]));
    for (let i = 0; i < polys.length; i++) {
      const a = area(polys[i]);
      if (Math.abs(a) < 2) continue; // 侧着看几乎成一条线的就不查了
      // 每块玻璃投影后取一个内点（对凸四边形，顶点平均就在里面）
      const c = polys[i].reduce((s, q) => [s[0] + q[0] / polys[i].length, s[1] + q[1] / polys[i].length], [0, 0]);
      assert.ok(inside(c, polys[i]), `${part.name}: 第 ${i} 块的中心不在它自己里面`);
      for (let j = 0; j < polys.length; j++) {
        if (j === i || Math.abs(area(polys[j])) < 2) continue;
        assert.equal(inside(c, polys[j]), false, `${part.name}: 第 ${i} 块和第 ${j} 块朝前的玻璃叠在一起了`);
      }
    }
  }
  const all = g.parts.flatMap((p) => p.panes.flatMap((q) => q.scr));
  const bx = all.reduce((s, q) => s + q[0], 0) / all.length;
  const sh = g.shadows.flat();
  assert.ok(sh.every((q) => q[1] > L.cam.cy), '影子都在地平线以下');
  assert.ok(sh.reduce((s, q) => s + q[0], 0) / sh.length > bx, '影子偏向右边');
  assert.ok(g.markup.length < 120000, `温室有 ${g.markup.length} 个字符`);
});

test('树：叶簇在树冠里，影子在树根右边，远处的树没有墨线叶触', () => {
  const cam = camera({ x: 0, y: 11, z: 0, focal: 780, cx: 600, cy: 236 });
  for (const kind of ['round', 'poplar', 'cedar', 'bush']) {
    const t = tree(cam, { x: -20, z: 120, h: 20, kind, seed: 4 });
    assert.equal(/NaN|undefined/.test(t.markup), false, kind);
    const H = 20 * cam.scale(120);
    for (const c of t.clumps) {
      assert.ok(c.y < t.base[1] && c.y > t.base[1] - H * 1.05, `${kind}: 叶簇的高度不对`);
      assert.ok(Math.abs(c.x - t.base[0]) < H * 0.62, `${kind}: 叶簇离树干太远`);
    }
    const sx = t.shadow.reduce((s, q) => s + q[0], 0) / t.shadow.length;
    assert.ok(sx > t.base[0], `${kind}: 影子应在右边`);
    assert.ok(t.shadow.every((q) => q[1] > cam.cy));
  }
  const farT = tree(cam, { x: 0, z: 400, h: 18, seed: 2, far: 0.8 });
  const nearT = tree(cam, { x: 0, z: 60, h: 18, seed: 2, far: 0 });
  const touches = (m) => (m.match(/stroke-linecap="round"\/>/g) || []).length;
  assert.equal(touches(farT.markup), 0);
  assert.ok(touches(nearT.markup) >= 1);
});

test('园子的布置：花坛不压路，人走在路上，后面的树在温室后面，前面的树不在温室里', () => {
  const L = layout();
  const c = Math.cos((L.house.yaw * Math.PI) / 180);
  const s = Math.sin((L.house.yaw * Math.PI) / 180);
  const toLocal = (p) => [(p[0] - L.house.x) * c + (p[2] - L.house.z) * s, -(p[0] - L.house.x) * s + (p[2] - L.house.z) * c];
  const curve = [];
  for (let i = 0; i <= 200; i++) {
    const t = i / 200;
    const u = 1 - t;
    const k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
    curve.push([0, 2].map((j) => k.reduce((acc, kk, n) => acc + kk * L.walk[n][j], 0)));
  }
  const toWalk = (p) => Math.min(...curve.map(([x, z]) => Math.hypot(p[0] - x, p[2] - z)));
  for (const b of L.beds) assert.ok(toWalk(b.at) > b.r + 2.2 + 1, '花坛压到了主路');
  for (const b of L.beds) assert.ok(Math.abs(toLocal(b.at)[1] + 30) > b.r + 2.5 + 1, '花坛压到了横路');
  for (const p of L.people) {
    const onWalk = toWalk(p.at) < 2.2;
    const onTerrace = Math.abs(toLocal(p.at)[1] + 30) < 2.5;
    assert.ok(onWalk || onTerrace, '人要走在路上');
  }
  for (const t of L.behind) {
    const [u, w] = toLocal(t.at);
    assert.ok(w > 16 + 4 || Math.abs(u) > 72, '后面的树要在温室背后（或者在两翼的尽头以外）');
  }
  for (const t of L.front) {
    const [u, w] = toLocal(t.at);
    assert.ok(w < -12 || Math.abs(u) > 72, '前面的树不能长在温室里');
  }
  assert.ok(L.front.every((t) => t.at[2] - L.cam.z > 40), '最近的树也在相机前 40 米以外');
});

test('人：按尺度缩放，可以朝左或朝右', () => {
  const a = person(100, 300, 8, { kind: 'lady', parasol: '#ffeedd' });
  const b = person(100, 300, 8, { kind: 'gent', flip: true });
  assert.match(a, /^<g transform="translate\(100 300\) scale\(0\.800 0\.800\)">/);
  assert.match(b, /scale\(-0\.800 0\.800\)/);
  assert.ok(a.includes('#ffeedd'));
});

test('整页重画时，卷首图的节点留着不动，不重新解析', () => {
  const swaps = [];
  const kept = { name: 'old' };
  const shell = { parentNode: { replaceChild: (n, o) => swaps.push([n, o]) } };
  const root = {
    innerHTML: '',
    addEventListener() {},
    querySelector(sel) {
      if (sel !== 'svg.vista') return null;
      if (this.innerHTML.includes('<svg class="vista"></svg>')) return shell;
      return this.innerHTML.includes('<svg class="vista"') ? kept : null;
    },
  };
  const app = createApp({ window: {}, document: { getElementById: () => root } });
  assert.ok(root.innerHTML.includes(frontispiece()), '第一次画是整张图');
  app.draw();
  assert.equal(root.innerHTML.includes(frontispiece()), false, '第二次只放一个空壳');
  assert.ok(root.innerHTML.includes('<svg class="vista"></svg>'));
  assert.deepEqual(swaps, [[kept, shell]], '再把原来的节点换回去');
});
