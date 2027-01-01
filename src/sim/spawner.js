// Живое море: вокруг игрока поддерживается поток торговцев, патрулей и пиратов.
import { SHIPS } from '../data/ships.js';
import { CROWNS } from '../data/nations.js';
import { GOODS } from '../data/goods.js';
import { clamp, dist } from '../core/math.js';
import { makeAI } from './ai.js';
import { portGoods } from './economy.js';

const MERCHANTS = { 1: ['sloop', 'tartane'], 2: ['sloop', 'lugger'], 3: ['flute', 'brig'], 4: ['flute', 'galleon'], 5: ['galleon', 'indiaman'], 6: ['indiaman'] };
const NAVY = { 1: ['sloop'], 2: ['sloop', 'lugger'], 3: ['brig'], 4: ['corvette'], 5: ['frigate'], 6: ['lineship'], 7: ['manowar'] };
const PIRATE = { 1: ['tartane', 'sloop'], 2: ['sloop', 'lugger'], 3: ['brig', 'xebec'], 4: ['xebec', 'corvette'], 5: ['frigate', 'corvette'], 6: ['frigate', 'galleon'] };
const PSAIL = ['black', 'black', 'red', 'ecru', 'ochre'];

export class Spawner {
  constructor(g) { this.g = g; this.t = 1.5; this.evT = 75; this.max = 11; }

  step(dt) {
    const g = this.g, pl = g.player;
    this.t -= dt;
    if (this.t > 0) return;
    this.t = 1.6;
    // Уборка далёких судов
    for (const s of [...g.ships]) {
      if (s.squad || s.quest || s.elite || s.keep) continue;
      if (dist(s.x, s.z, pl.x, pl.z) > 820) g.removeShip(s);
    }
    if (g.profile.story === 0) return; // во время обучения море пустое
    let n = 0, pir = 0, navy = 0;
    for (const s of g.ships) { if (s.squad || s.state !== 'ok') continue; n++; if (s.nation === 'pirates') pir++; if (s.role === 'patrol') navy++; }
    if (n < this.max && g.ships.length < 24) this.#spawnOne(pir, navy);
    // Случайные встречи
    this.evT -= 1.6;
    if (this.evT <= 0 && !g.inCombat && !g.floats.some((f) => f.type === 'event')) {
      this.evT = g.rng.range(110, 190);
      const a = pl.yaw + g.rng.range(-0.8, 0.8), d = g.rng.range(150, 230), x = pl.x + Math.sin(a) * d, z = pl.z + Math.cos(a) * d;
      if (g.world.depth(x, z) > 7) g.floats.push({ type: 'event', kind: g.rng.pick(['castaway', 'wreck', 'trader', 'bottle', 'whales']), x, z, y: 0, t: 0, life: 140 });
    }
  }

  #tier(rng, mid) { return clamp(Math.round(mid + rng.gauss() * 0.85), 1, 7); }

  #spawnOne(pir, navy) {
    const g = this.g, rng = g.rng, pl = g.player, w = g.world.openWater(rng, pl.x, pl.z, 360, 620);
    if (!w) return;
    for (const s of g.ships) if (dist(s.x, s.z, w.x, w.z) < 70) return;
    const near = g.world.nearestPort(w.x, w.z), dPort = dist(w.x, w.z, near.dockX, near.dockZ), tier = g.threatTier();
    const safe = near.nation !== 'pirates' && near.nation !== 'traders' ? clamp(1 - dPort / 520, 0, 1) : 0;
    const kind = rng.weighted([['merchant', 4], ['pirate', pir >= 4 ? 0 : (near.nation === 'pirates' ? 3.2 : 2) * (1 - safe * 0.85)], ['navy', navy >= 3 ? 0 : 0.8 + safe * 2]]);
    const yaw = rng.range(-3, 3);
    if (kind === 'merchant') {
      const nation = rng.chance(0.3) ? 'traders' : near.nation === 'pirates' || near.nation === 'traders' ? rng.pick(CROWNS) : near.nation;
      const cls = rng.pick(MERCHANTS[clamp(this.#tier(rng, tier + 0.3), 1, 6)]), c = SHIPS[cls];
      const s = g.spawn(cls, { nation, role: 'merchant', x: w.x, z: w.z, yaw, skill: rng.range(0.15, 0.4) + g.difficulty.skill, crew: rng.range(0.4, 0.6) }, makeAI('route', { aggr: 0.3 }));
      this.fillCargo(s, rng.range(0.45, 0.85), near);
      if (c.tier >= 3 && rng.chance(0.4)) g.spawnPack(s, [rng.pick(NAVY[clamp(c.tier - 1, 1, 4)])]);
    } else if (kind === 'navy') {
      const nation = CROWNS.includes(near.nation) ? near.nation : rng.pick(CROWNS);
      const cls = rng.pick(NAVY[clamp(this.#tier(rng, tier + 0.5), 1, 7)]);
      g.spawn(cls, { nation, role: 'patrol', x: w.x, z: w.z, yaw, skill: rng.range(0.4, 0.65) + g.difficulty.skill, crew: rng.range(0.65, 0.9) }, makeAI('patrol', { aggr: rng.range(0.4, 0.8), rangeK: rng.range(0.4, 0.6) }));
    } else {
      const best = Math.max(...g.squad.map((x) => x.cls.tier)), t = clamp(this.#tier(rng, tier - 0.2), 1, Math.min(6, tier + 1, best + 1)), cls = rng.pick(PIRATE[t]);
      const s = g.spawn(cls, { nation: 'pirates', role: 'pirate', x: w.x, z: w.z, yaw, skill: rng.range(0.25, 0.55) + g.difficulty.skill, crew: rng.range(0.55, 0.85), sailColor: rng.pick(PSAIL), hullColor: rng.chance(0.5) ? 'dark' : 'oak', guns: { kind: rng.weighted([['cannon', 5], ['carronade', 2], ['culverin', 1]]), cal: this.cal(cls) } }, makeAI('hunt', { aggr: rng.range(0.35, 0.9), rangeK: rng.range(0.32, 0.55) }));
      this.fillCargo(s, rng.range(0.1, 0.35), near);
      if (tier >= 2 && rng.chance(0.28)) g.spawnPack(s, [rng.pick(PIRATE[clamp(t - 1, 1, 4)])]);
    }
  }
  cal(cls) { const m = SHIPS[cls].maxCal; return m; }
  fillCargo(s, k, port) {
    const g = this.g, rng = g.rng, pool = s.nation === 'pirates' ? ['rum', 'powder', 'weapons', 'sugar', 'tobacco', 'cloth'] : port.prod.concat(portGoods(port));
    let left = Math.round(s.stats.cargo * k);
    for (let i = 0; i < 3 && left > 0; i++) {
      const good = rng.pick(pool), cap = Math.round(5200 / GOODS[good].base), q = Math.min(left, cap, Math.ceil(left * rng.range(0.4, 0.8)));
      s.cargo[good] = (s.cargo[good] || 0) + q; left -= q;
    }
    s.cargoUsed = Object.values(s.cargo).reduce((a, b) => a + b, 0);
    s.load = Math.min(1, s.cargoUsed / s.stats.cargo);
  }
}
