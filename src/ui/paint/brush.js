// 把笔触清单（strokes.js）落到 canvas 上。只用最基本的 2D 绘图调用，所以测试里给一个记账的假 ctx 也能跑。
//
// 一笔颜料有三样东西：
//   · 笔身：一道厚而实的色带，略弯，盖得住下面的颜色；
//   · 笔毛留下的丝：几根细线，颜色比笔身深一点或浅一点，起止参差——所以笔触里有纹理，两头是毛的；
//   · 厚度：颜料是鼓起来的，朝光（左上）的一侧亮一线，背光的一侧暗一线。

import { rng } from '../art/kit.js';

/** 光从左上来。 */
const LX = -0.64;
const LY = -0.77;

const css = (r, g, b) => `rgb(${r < 0 ? 0 : r > 255 ? 255 : r | 0},${g < 0 ? 0 : g > 255 ? 255 : g | 0},${b < 0 ? 0 : b > 255 ? 255 : b | 0})`;

/** 画一笔。s = [x, y, 方向, 长, 宽, r, g, b]。 */
export function stroke(ctx, s, R) {
  const [x, y, a, len, wid, r, g, b] = s;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const nx = -sa;
  const ny = ca;
  // 笔身的中线：从 p0 到 p1，中间往一侧弯一点。长度要扣掉两头的圆帽
  const half = Math.max(0, (len - wid) / 2);
  const bend = (R() - 0.5) * len * 0.26;
  const curve = (o, s0, s1) => {
    ctx.beginPath();
    ctx.moveTo(x + ca * s0 + nx * o, y + sa * s0 + ny * o);
    ctx.quadraticCurveTo(x + nx * (o + bend), y + ny * (o + bend), x + ca * s1 + nx * o, y + sa * s1 + ny * o);
    ctx.stroke();
  };
  // 厚度：先在背光一侧垫一道暗的，再画笔身，最后在朝光一侧压一道亮的
  const off = Math.min(1.6, wid * 0.14);
  ctx.globalAlpha = 0.34;
  ctx.lineWidth = wid;
  ctx.strokeStyle = css(r * 0.74, g * 0.74, b * 0.8);
  ctx.beginPath();
  ctx.moveTo(x - ca * half - LX * off, y - sa * half - LY * off);
  ctx.quadraticCurveTo(x + nx * bend - LX * off, y + ny * bend - LY * off, x + ca * half - LX * off, y + sa * half - LY * off);
  ctx.stroke();
  ctx.globalAlpha = 0.93;
  ctx.strokeStyle = css(r, g, b);
  curve(0, -half, half);
  // 笔毛的丝
  const n = Math.max(2, Math.round(wid / 2.4));
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n - 0.5 + (R() - 0.5) * 0.12;
    const k = (R() - 0.5) * 30 + (nx * LX + ny * LY) * u * 26;
    ctx.strokeStyle = css(r + k, g + k, b + k * 0.9);
    ctx.globalAlpha = 0.3 + R() * 0.32;
    ctx.lineWidth = Math.max(0.7, wid * (0.1 + R() * 0.12));
    // 长笔的丝会拖出笔身一点（两头是毛的）；又短又圆的一团（花）不拖，免得长出一圈绒毛
    const round = len < wid * 1.6;
    const reach = round ? half + wid * 0.2 : len / 2 + wid * 0.1;
    const w = round ? 0.7 : 0.86;
    curve(u * wid * w, -reach * (0.6 + R() * (round ? 0.3 : 0.5)), reach * (0.6 + R() * (round ? 0.3 : 0.5)));
  }
  // 朝光一侧的亮边：只在笔够宽时才看得出来
  if (wid > 3) {
    ctx.globalAlpha = 0.3;
    ctx.lineWidth = Math.max(0.8, wid * 0.16);
    ctx.strokeStyle = css(r + 46, g + 44, b + 36);
    ctx.beginPath();
    const o = wid * 0.3;
    ctx.moveTo(x - ca * half * 0.8 + LX * o, y - sa * half * 0.8 + LY * o);
    ctx.quadraticCurveTo(x + nx * bend + LX * o, y + ny * bend + LY * o, x + ca * half * 0.8 + LX * o, y + sa * half * 0.8 + LY * o);
    ctx.stroke();
  }
}

function trace(ctx, polygon) {
  ctx.beginPath();
  polygon.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

/**
 * 一位画家：照着 plan 一笔一笔往 ctx 上画，可以分很多次画完。
 *   step(n)  再画 n 笔（不传就一口气画完），返回是否已经画完；
 *   total    一共多少笔；done 画完没有。
 * 每一笔自己的笔毛是按“第几笔”定的随机数，所以分几次画、每次画多少，画出来的都是同一幅。
 * plan 来自 paintPlan / blankPlan；scale 是画布像素和画面单位的比（屏幕的像素比）。
 * 颜料只落在画框里；山和河各自裁在准确的轮廓里。画布的纹理由样式表在上面压一层纸纹，这里不管。
 */
export function painter(ctx, plan, scale = 1) {
  const F = plan.frame;
  const layers = plan.layers.filter((l) => l.strokes.length);
  const total = layers.reduce((n, l) => n + l.strokes.length, 0);
  let li = 0; // 画到第几层
  let si = 0; // 这一层里画到第几笔
  let n = 0; // 一共画了几笔
  let open = false; // 这一层的裁切开着没有
  let started = false;
  let done = false;
  const step = (count = Infinity) => {
    if (done) return true;
    if (!started) {
      started = true;
      ctx.save();
      ctx.scale(scale, scale);
      ctx.lineCap = 'round';
      trace(ctx, [[F.x, F.y], [F.x + F.w, F.y], [F.x + F.w, F.y + F.h], [F.x, F.y + F.h]]);
      ctx.clip();
      ctx.globalAlpha = 1;
      ctx.fillStyle = plan.ground;
      ctx.fillRect(F.x, F.y, F.w, F.h);
    }
    let left = count;
    while (li < layers.length && left > 0) {
      const layer = layers[li];
      if (!open) {
        open = true;
        ctx.save();
        if (layer.clip) {
          trace(ctx, layer.clip);
          ctx.clip();
        }
      }
      for (; si < layer.strokes.length && left > 0; si++, n++, left--) stroke(ctx, layer.strokes[si], rng(plan.bristleSeed + n));
      if (si >= layer.strokes.length) {
        ctx.restore();
        open = false;
        li++;
        si = 0;
      }
    }
    if (li >= layers.length) {
      ctx.globalAlpha = 1;
      ctx.restore();
      done = true;
    }
    return done;
  };
  return {
    total,
    step,
    get done() {
      return done;
    },
    get painted() {
      return n;
    },
  };
}

/** 一口气画完整幅。 */
export function paint(ctx, plan, scale = 1) {
  painter(ctx, plan, scale).step();
}
