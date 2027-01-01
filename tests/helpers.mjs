import { Game, STEP } from '../src/sim/game.js';
export function makeGame(o = {}) {
  const g = new Game(1717);
  g.newGame({ nation: 'england', ...o });
  if (!o.tutorial) { g.quests.skipTutorial(); }
  return g;
}
export const run = (g, sec, fn) => { const n = Math.round(sec / STEP); for (let i = 0; i < n; i++) { if (fn && fn(i * STEP) === true) return i * STEP; g.step(STEP); } return sec; };
export const calm = (g) => { g.spawner.step = () => {}; for (const s of [...g.ships]) if (!s.squad) g.removeShip(s); };
// Чистая вода: вокруг точки на r метров глубоко
export function openSpot(g, r) {
  for (let x = -1500; x <= 1500; x += 50) for (let z = -1500; z <= 1500; z += 50) { let ok = true; for (let a = 0; a < 24 && ok; a++) for (const k of [0.33, 0.66, 1]) if (g.world.depth(x + Math.sin(a * 0.2618) * r * k, z + Math.cos(a * 0.2618) * r * k) < 12) { ok = false; break; } if (ok) return { x, z }; }
  throw new Error('нет чистой воды');
}
