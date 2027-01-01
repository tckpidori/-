// Общая математика. Соглашение о координатах:
//   x — восток, z — юг, y — вверх. Курс yaw: нос смотрит в (sin yaw, cos yaw).
//   Левый борт (port) = (cos yaw, -sin yaw). Положительная угловая скорость — поворот влево.
export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, v) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
// Экспоненциальное сглаживание, не зависящее от частоты кадров.
export const damp = (a, b, rate, dt) => b + (a - b) * Math.exp(-rate * dt);
export const wrapAngle = (a) => {
  a %= TAU;
  if (a > Math.PI) a -= TAU;
  else if (a < -Math.PI) a += TAU;
  return a;
};
export const angleDiff = (to, from) => wrapAngle(to - from);
export const lerpAngle = (a, b, t) => a + wrapAngle(b - a) * t;
export const dampAngle = (a, b, rate, dt) => b - wrapAngle(b - a) * Math.exp(-rate * dt);
export const dist2 = (ax, az, bx, bz) => (ax - bx) ** 2 + (az - bz) ** 2;
export const dist = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
export const approach = (v, target, step) => (v < target ? Math.min(target, v + step) : Math.max(target, v - step));
export const round = (v, step = 1) => Math.round(v / step) * step;

// Ближайшие точки двух отрезков на плоскости (для столкновений корпусов-капсул).
export function closestSegments(ax, az, bx, bz, cx, cz, dx, dz, out) {
  const ux = bx - ax, uz = bz - az, vx = dx - cx, vz = dz - cz, wx = ax - cx, wz = az - cz;
  const a = ux * ux + uz * uz, b = ux * vx + uz * vz, c = vx * vx + vz * vz;
  const d = ux * wx + uz * wz, e = vx * wx + vz * wz, D = a * c - b * b;
  let s = D > 1e-6 ? clamp01((b * e - c * d) / D) : 0.5;
  let t = c > 1e-6 ? (b * s + e) / c : 0;
  if (t < 0 || t > 1) {
    t = clamp01(t);
    s = a > 1e-6 ? clamp01((b * t - d) / a) : 0;
  }
  out.ax = ax + ux * s; out.az = az + uz * s;
  out.bx = cx + vx * t; out.bz = cz + vz * t;
  return out;
}
