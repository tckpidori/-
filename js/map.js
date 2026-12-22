import { rng, hash, weighted, shuffle } from './rng.js';

export const ROWS = 9; // ряд с индексом ROWS — босс
export const COLS = 4;

function typeFor(r, row, parents) {
  if (row === 0) return 'fight';
  if (row === ROWS - 1) return 'rest';
  const w = [['fight', 52], ['altar', 15]];
  if (row >= 2) w.push(['shop', 14]);
  if (row >= 3) w.push(['elite', 17]);
  if (row >= 4 && row < ROWS - 2) w.push(['rest', 9]);
  // два одинаковых особых узла подряд скучны
  return weighted(r, w.filter(([t]) => t === 'fight' || !parents.includes(t)));
}

function tryMap(r) {
  const next = Array.from({ length: ROWS }, () => Array.from({ length: COLS }, () => new Set()));
  const starts = shuffle(r, [0, 1, 2, 3]);
  for (const start of [...starts.slice(0, 3), starts[Math.floor(r() * 4)]]) {
    let c = start;
    for (let row = 0; row < ROWS - 1; row++) {
      let to = Math.min(COLS - 1, Math.max(0, c + Math.floor(r() * 3) - 1));
      if (to !== c && next[row][to].has(c)) to = c; // пути не пересекаются
      next[row][c].add(to);
      c = to;
    }
    next[ROWS - 1][c].add(0);
  }
  const map = [];
  for (let row = 0; row < ROWS; row++) {
    map.push(next[row].map((set, c) => {
      if (!set.size) return null;
      const parents = row ? map[row - 1].filter((p) => p?.next.includes(c)).map((p) => p.type) : [];
      return { type: typeFor(r, row, parents), next: [...set].sort() };
    }));
  }
  map.push([{ type: 'boss', next: [] }]);
  return map;
}

export function makeMap(seed) {
  for (let i = 0; ; i++) {
    const map = tryMap(rng(hash(seed, i, 77)));
    const n = (t) => map.flat().filter((x) => x?.type === t).length;
    if (n('elite') >= 2 && n('shop') >= 1 && n('altar') >= 1) return map;
  }
}

/** Столбцы, куда можно пойти из текущей точки забега. */
export function reachable(map, at) {
  if (!at) return map[0].flatMap((n, c) => (n ? [c] : []));
  return map[at.row]?.[at.col]?.next ?? [];
}
