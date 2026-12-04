// 透视。卷首图是一台视线水平的相机看到的园子：两点透视，竖直的线画出来仍然竖直
// （18、19 世纪的建筑版画都这么画），近大远小，地面越远越挤向地平线。
//
// 世界坐标：地面 y = 0，x 向右，z 向远处，y 向上，单位大约是米。

/** 光线前进的方向：从左前上方照过来，影子落向右后方。 */
export const SUN = norm([0.62, -0.7, 0.36]);

export function norm(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/** 多边形顶点的平均。 */
export function centroid(pts) {
  const c = [0, 0, 0];
  for (const p of pts) for (let k = 0; k < p.length; k++) c[k] += p[k] / pts.length;
  return pts[0].length === 2 ? [c[0], c[1]] : c;
}

/** 平面多边形的法向（Newell 法，对凹多边形、重复顶点都稳）。 */
export function normal(pts) {
  let nx = 0;
  let ny = 0;
  let nz = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    nx += (p[1] - q[1]) * (p[2] + q[2]);
    ny += (p[2] - q[2]) * (p[0] + q[0]);
    nz += (p[0] - q[0]) * (p[1] + q[1]);
  }
  return norm([nx, ny, nz]);
}

/**
 * 相机：位置 (x, y, z)，朝 +z 看，焦距 focal（像素），主点 (cx, cy)——cy 就是地平线。
 *   project(p) → [屏幕 x, 屏幕 y, 深度]
 *   ground(sx, sy) → 屏幕上这一点对应的地面位置（地平线以下才有）
 *   scale(z) → 深度 z 处一米有几个像素
 */
export function camera({ x = 0, y = 12, z = 0, focal = 760, cx = 600, cy = 232 } = {}) {
  const project = (p) => {
    const Z = p[2] - z;
    return [cx + (focal * (p[0] - x)) / Z, cy - (focal * (p[1] - y)) / Z, Z];
  };
  const ground = (sx, sy) => {
    const Z = (focal * y) / (sy - cy);
    return [x + ((sx - cx) * Z) / focal, 0, z + Z];
  };
  const scale = (wz) => focal / (wz - z);
  return { x, y, z, focal, cx, cy, pos: [x, y, z], project, ground, scale };
}

/** 沿光线把一点投到地面上。 */
export function shadowOf(p, L = SUN) {
  const t = p[1] / -L[1];
  return [p[0] + L[0] * t, 0, p[2] + L[2] * t];
}

/** 平面点集的凸包（单调链）。返回的顶点绕向一致，几块影子合在一条路径里也不会互相抠洞。 */
export function hull(points) {
  const pts = points.map((p) => [p[0], p[1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** 平面多边形的有向面积（屏幕坐标里正负号和绕向对应）。 */
export function area(poly) {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    s += p[0] * q[1] - q[0] * p[1];
  }
  return s / 2;
}
