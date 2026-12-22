// Всё случайное, что влияет на забег, идёт через сид: сохранению не нужно помнить состояние генератора.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const hash = (...n) =>
  n.reduce((h, x) => Math.imul(h ^ (h >>> 15) ^ x, 0x9e3779b1), 0x811c9dc5) >>> 0;

export const pick = (r, a) => a[Math.floor(r() * a.length)];

export function shuffle(r, a) {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

export function weighted(r, pairs) {
  let x = r() * pairs.reduce((s, p) => s + p[1], 0);
  for (const [v, w] of pairs) if ((x -= w) < 0) return v;
  return pairs[pairs.length - 1][0];
}
