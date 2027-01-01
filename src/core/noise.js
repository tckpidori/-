// Value-noise 2D + fbm. Детерминирован по seed.
function hash(ix, iz, seed) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
export function noise2(x, z, seed = 0) {
  const ix = Math.floor(x), iz = Math.floor(z);
  let fx = x - ix, fz = z - iz;
  fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz, seed), b = hash(ix + 1, iz, seed);
  const c = hash(ix, iz + 1, seed), d = hash(ix + 1, iz + 1, seed);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}
// Результат ~[-1, 1]
export function fbm(x, z, oct = 3, seed = 0) {
  let v = 0, amp = 0.5, sum = 0;
  for (let i = 0; i < oct; i++) {
    v += (noise2(x, z, seed + i * 17) * 2 - 1) * amp;
    sum += amp; amp *= 0.5; x *= 2.03; z *= 2.03;
  }
  return v / sum;
}
