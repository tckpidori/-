import { Game, STEP } from '../src/sim/game.js';
import { createShip } from '../src/sim/ship.js';
import { makeAI } from '../src/sim/ai.js';
import { initBody } from '../src/sim/physics.js';

export function makeGame(o = {}) {
  // rng — зерно случайностей партии; статистическим тестам нужны разные, остальным хватает одного
  const g = new Game(1717, (+process.env.SEED || 99) + (o.rng || 0));
  g.newGame({ nation: 'england', ...o });
  if (!o.tutorial) g.quests.skipTutorial();
  return g;
}
// Шаги боя. Останавливается, если бой кончился.
export const run = (g, sec, fn) => { const n = Math.round(sec / STEP); for (let i = 0; i < n; i++) { if (g.mode !== 'battle') return i * STEP; if (fn && fn(i * STEP) === true) return i * STEP; g.step(STEP); } return sec; };
// Пустое море: никого нет и никто не появится
export const quiet = (g) => { for (const t of [...g.map.tokens]) g.map.remove(t); g.map.pois.length = 0; g.map.popT = 1e9; g.map.hold = null; };
// Чистая вода: вокруг точки на r метров глубоко
const spots = new Map();
export function openSpot(g, r) {
  if (spots.has(r)) return spots.get(r);
  const lim = Math.floor((1720 - r - 160) / 50) * 50; // подальше от края карты
  for (let x = -lim; x <= lim; x += 50) for (let z = -lim; z <= lim; z += 50) { let ok = true; for (let a = 0; a < 24 && ok; a++) for (const k of [0.2, 0.4, 0.6, 0.8, 1]) if (g.world.depth(x + Math.sin(a * 0.2618) * r * k, z + Math.cos(a * 0.2618) * r * k) < 12) { ok = false; break; } if (ok) { spots.set(r, { x, z }); return { x, z }; } }
  throw new Error('нет чистой воды');
}
// Прямая полоса чистой воды длиной len по курсу yaw: для забегов на скорость
export function openLane(g, yaw, len, half = 60) {
  const key = `${yaw.toFixed(2)}:${len}:${half}`;
  if (spots.has(key)) return spots.get(key);
  const dx = Math.sin(yaw), dz = Math.cos(yaw);
  for (let x = -1400; x <= 1400; x += 50) for (let z = -1400; z <= 1400; z += 50) {
    let ok = true;
    for (let t = -40; t <= len && ok; t += 20) for (const o of [-half, -half / 2, 0, half / 2, half]) { const px = x + dx * t + dz * o, pz = z + dz * t - dx * o; if (Math.abs(px) > 1500 || Math.abs(pz) > 1500 || g.world.depth(px, pz) < 9) { ok = false; break; } }
    if (ok) { spots.set(key, { x, z }); return { x, z }; }
  }
  throw new Error(`нет полосы чистой воды ${len} м по курсу ${yaw.toFixed(2)}`);
}
export const calmWind = (g, wind = 0.8, dir = 0, storm = 0) => { g.env.step = (dt) => { g.env.time += dt; Object.assign(g.env, { windDir: dir, wind, wx: Math.sin(dir), wz: Math.cos(dir), storm, fog: 0 }); return false; }; g.env.step(0); };
// Учебный полигон в 3D на открытой воде: бой без противников и без выхода
export function arena(g, { me, crew = 999, yaw = 0, wind = 0.8, dir = 0, r = 200, lane = 0, guns } = {}) {
  quiet(g);
  if (me) { const s = createShip(me, { nation: g.profile.nation, role: 'player', capFx: g.captainFxRaw, crewCount: crew, guns }); g.replaceShip(g.player, s); }
  const at = lane ? openLane(g, yaw, lane) : openSpot(g, r);
  g.enterBattle(at.x, at.z, { kind: 'sandbox', locked: true, spread: 0, yaw });
  calmWind(g, wind, dir);
  initBody(g.player, at.x, at.z, yaw);
  g.setSails(0); g.player.sailSet = 0; g.player.heading = yaw;
  return g.player;
}
// Противник на траверзе флагмана (ang — поворот от траверза, d — дистанция)
export function foe(g, cls = 'brig', { nation = 'pirates', role, d = 55, ang = 0, yaw = 0, crew = 0.8, ai = 'idle', ...o } = {}) {
  const s = g.player, a = s.yaw + Math.PI / 2 + ang;
  return g.spawn(cls, { nation, role: role || (nation === 'pirates' ? 'dummy' : 'merchant'), x: s.x + Math.sin(a) * d, z: s.z + Math.cos(a) * d, yaw, crew, quest: { noSurrender: true }, ...o }, makeAI(ai));
}
// Эскадра на карте рядом с флотом
export function token(g, kind, o = {}) {
  const f = g.map.fleet, nation = o.nation || (kind === 'pirate' ? 'pirates' : 'france');
  const w = g.world.openWater(g.rng, f.x, f.z, o.r0 ?? 60, o.r1 ?? 120, 200);
  return g.map.spawn(kind, { nation, ships: o.ships || g.map.fleetOf(kind === 'bounty' ? 'pirate' : kind, nation, o.tier || 1), x: w.x, z: w.z, ...o });
}
// Проложить курс и идти, пока не придём (или пока что-нибудь не остановит)
export function sailTo(g, x, z, dest, max = 60) {
  if (!g.map.setCourse(x, z, dest)) return false;
  for (let d = 0; d < max && g.map.fleet.path && g.mode === 'map' && !g.docked && !g.map.hold; d += 0.1) g.map.advance(0.1);
  return !g.map.fleet.path;
}
export const sailToPort = (g, p, max) => sailTo(g, p.dockX, p.dockZ, { kind: 'port', id: p.id, x: p.dockX, z: p.dockZ }, max);
