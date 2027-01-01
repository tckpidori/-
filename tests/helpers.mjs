import { Game, STEP } from '../src/sim/game.js';
export function makeGame(o = {}) {
  const g = new Game(1717);
  g.newGame({ nation: 'england', ...o });
  if (!o.tutorial) { g.quests.skipTutorial(); }
  return g;
}
export const run = (g, sec, fn) => { const n = Math.round(sec / STEP); for (let i = 0; i < n; i++) { if (fn && fn(i * STEP) === true) return i * STEP; g.step(STEP); } return sec; };
export const calm = (g) => { g.spawner.step = () => {}; for (const s of [...g.ships]) if (!s.squad) g.removeShip(s); };
