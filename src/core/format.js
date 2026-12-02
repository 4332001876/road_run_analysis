// 显示用的格式化，页面和检查脚本共用。

/** 速度（m/s）→ 配速 "m:ss"（每公里）。 */
export function pace(v) {
  if (!(v > 0) || !Number.isFinite(v)) return '—';
  let s = Math.round(1000 / v);
  const m = Math.floor(s / 60);
  s -= m * 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** 秒 → "h:mm:ss" 或 "m:ss"。 */
export function duration(sec) {
  if (!Number.isFinite(sec)) return '—';
  let s = Math.round(sec);
  const h = Math.floor(s / 3600);
  s -= h * 3600;
  const m = Math.floor(s / 60);
  s -= m * 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

/** 固定小数位，非数显示 —。 */
export function fixed(x, digits = 1) {
  return Number.isFinite(x) ? x.toFixed(digits) : '—';
}

/** 距离（米）→ "12.3 km" 或 "800 m"。 */
export function distance(m) {
  if (!Number.isFinite(m)) return '—';
  return m >= 1000 ? `${(m / 1000).toFixed(m >= 10000 ? 1 : 2)} km` : `${Math.round(m)} m`;
}

/** 段落距离的显示名。 */
export function effortName(m) {
  const named = { 1609.344: '1 英里', 21097.5: '半马', 42195: '全马' };
  return named[m] || distance(m);
}
