// Комната: сетка 15×22 по 16 пикселей. 0 пол, 1 стена, 2 колонна, 3 гробница.
export const T = 16;
export const GW = 15;
export const GH = 22;
export const RW = GW * T;
export const RH = GH * T;

const LAYOUTS = [
  [[3, 6, 2], [11, 6, 2], [3, 11, 2], [11, 11, 2], [3, 16, 2], [11, 16, 2]],
  [[6, 11, 3], [7, 11, 3], [8, 11, 3], [3, 6, 2], [11, 6, 2], [3, 16, 2], [11, 16, 2]],
  [[4, 7, 3], [5, 7, 3], [9, 7, 3], [10, 7, 3], [7, 12, 2], [3, 16, 2], [11, 16, 2]],
  [[5, 6, 2], [9, 6, 2], [3, 9, 2], [11, 9, 2], [3, 13, 2], [11, 13, 2], [5, 16, 2], [9, 16, 2]],
  [[4, 5, 3], [4, 6, 3], [10, 5, 3], [10, 6, 3], [7, 9, 2], [4, 14, 3], [4, 15, 3], [10, 14, 3], [10, 15, 3]],
  [[7, 6, 2], [4, 10, 3], [5, 10, 3], [9, 13, 3], [10, 13, 3], [3, 16, 2], [11, 7, 2]],
];
const BOSS = [[2, 5, 2], [12, 5, 2], [2, 11, 2], [12, 11, 2], [2, 17, 2], [12, 17, 2]];

export function makeGrid(rand, boss) {
  const g = new Uint8Array(GW * GH);
  for (let y = 0; y < GH; y++)
    for (let x = 0; x < GW; x++) if (x === 0 || y <= 1 || x === GW - 1 || y === GH - 1) g[y * GW + x] = 1;
  const list = boss ? BOSS : LAYOUTS[Math.floor(rand() * LAYOUTS.length)];
  const flip = rand() < 0.5;
  for (const [x, y, t] of list) g[y * GW + (flip ? GW - 1 - x : x)] = t;
  return g;
}

export const solid = (g, x, y) => {
  const tx = Math.floor(x / T), ty = Math.floor(y / T);
  return tx < 0 || ty < 0 || tx >= GW || ty >= GH || g[ty * GW + tx] > 0;
};

export const boxSolid = (g, x, y, r) =>
  solid(g, x - r, y - r) || solid(g, x + r, y - r) || solid(g, x - r, y + r) || solid(g, x + r, y + r);

/** Двигает тело по осям отдельно, чтобы оно скользило вдоль стен. true, если упёрлось. */
export function moveBody(g, e, dx, dy) {
  const r = Math.min(e.r, 6);
  let hit = false;
  if (!boxSolid(g, e.x + dx, e.y, r)) e.x += dx; else hit = true;
  if (!boxSolid(g, e.x, e.y + dy, r)) e.y += dy; else hit = true;
  return hit;
}

function ray(g, ax, ay, bx, by) {
  const n = Math.ceil(Math.hypot(bx - ax, by - ay) / 5);
  for (let i = 1; i < n; i++) if (solid(g, ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n)) return false;
  return true;
}

/** Прямая видимость; pad — полуширина тела, которое должно пройти. */
export function sees(g, ax, ay, bx, by, pad = 0) {
  if (!pad) return ray(g, ax, ay, bx, by);
  const d = Math.hypot(bx - ax, by - ay) || 1;
  const px = (-(by - ay) / d) * pad, py = ((bx - ax) / d) * pad;
  return ray(g, ax + px, ay + py, bx + px, by + py) && ray(g, ax - px, ay - py, bx - px, by - py);
}

/** Расстояния в клетках до точки: враги идут по ним в обход препятствий. */
export function flowTo(g, x, y) {
  const d = new Int16Array(GW * GH).fill(-1);
  const q = [Math.floor(y / T) * GW + Math.floor(x / T)];
  d[q[0]] = 0;
  for (let i = 0; i < q.length; i++) {
    const c = q[i];
    for (const n of [c - 1, c + 1, c - GW, c + GW]) if (g[n] === 0 && d[n] < 0) { d[n] = d[c] + 1; q.push(n); }
  }
  return d;
}
