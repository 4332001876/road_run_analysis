// 小规模稠密线性代数：解对称正定方程组（正规方程），最多几十维。

/** 解 A x = b，A 为 n×n 对称正定（行优先 Float64Array）。失败返回 null。不修改入参。 */
export function solveSPD(A, b, n) {
  const L = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = A[i * n + j];
      for (let k = 0; k < j; k++) s -= L[i * n + k] * L[j * n + k];
      if (i === j) {
        if (!(s > 1e-12)) return null;
        L[i * n + i] = Math.sqrt(s);
      } else L[i * n + j] = s / L[j * n + j];
    }
  }
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = b[i];
    for (let k = 0; k < i; k++) s -= L[i * n + k] * y[k];
    y[i] = s / L[i * n + i];
  }
  const x = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let s = y[i];
    for (let k = i + 1; k < n; k++) s -= L[k * n + i] * x[k];
    x[i] = s / L[i * n + i];
  }
  return x;
}

/** 加权最小二乘直线 y = a + b x，返回 { a, b, n }；点不够返回 null。 */
export function fitLine(xs, ys, ws) {
  let sw = 0;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  let n = 0;
  for (let i = 0; i < xs.length; i++) {
    const w = ws ? ws[i] : 1;
    if (!(w > 0) || !Number.isFinite(xs[i]) || !Number.isFinite(ys[i])) continue;
    n++;
    sw += w;
    sx += w * xs[i];
    sy += w * ys[i];
    sxx += w * xs[i] * xs[i];
    sxy += w * xs[i] * ys[i];
  }
  const den = sw * sxx - sx * sx;
  if (n < 2 || !(Math.abs(den) > 1e-12)) return null;
  const b = (sw * sxy - sx * sy) / den;
  return { a: (sy - b * sx) / sw, b, n };
}
