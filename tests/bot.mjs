// Бот-капитан: плавает между портами, торгует и воюет теми же методами, что и интерфейс.
import { fight, makeAI } from '../src/sim/ai.js';
import { dist } from '../src/core/math.js';
import { PORTS } from '../src/data/ports.js';
import { GOODS } from '../src/data/goods.js';
import { run } from './helpers.mjs';

export class Bot {
  constructor(g, o = {}) {
    this.g = g; this.ai = makeAI('hunt', { rangeK: 0.45, aggr: 0.6 }); this.log = o.log || (() => {}); this.boardings = { win: 0, lose: 0 };
    g.on('boarded', (s) => this.board(s, true));
    g.on('seaEvent', () => {}); g.on('defeat', (d) => { this.defeats = (this.defeats || 0) + 1; this.log(`ПОРАЖЕНИЕ у ${d.port.name}`); });
  }
  board(foe, def) {
    const g = this.g, r = g.startBoarding(foe, def);
    let l = r.loot;
    if (r.fight) { while (!r.fight.done) { const h = r.fight.hint; r.fight.play(h === 'rush' ? 'guard' : h === 'guard' ? 'shoot' : 'rush'); } const f = g.finishBoarding(r.fight); this.boardings[r.fight.done === 'win' ? 'win' : 'lose']++; l = f.loot; }
    if (l) g.takeLoot(l, { ...l.cargo }, 'prize');
  }
  step() {
    const g = this.g, s = g.player;
    if (s.state !== 'ok') return;
    const t = g.target;
    const b = g.boardable();
    if (b && (b.state === 'surrendered' || (b.crew < s.crew * 0.7 && !b.elite))) { this.board(b); return; }
    if (t && t.cls && g.hostile(s, t) && t.state === 'ok') {
      if ((this.k = (this.k || 0) + 1) % 12 === 0) fight(g, s, this.ai, t);
      if (this.k % 20 === 0) g.fire({ tight: 0.7 });
      if (s.hull < s.stats.hull * 0.6) g.useRepair();
      this.fighting = true; return;
    }
    const sur = g.ships.find((o) => o.state === 'surrendered' && dist(o.x, o.z, s.x, s.z) < 200);
    if (sur) { if ((this.k = (this.k || 0) + 1) % 12 === 0) { s.heading = Math.atan2(sur.x - s.x, sur.z - s.z); s.sailTarget = dist(sur.x, sur.z, s.x, s.z) < 50 ? 0.3 : 0.8; } this.fighting = true; return; }
    if (this.fighting) { this.fighting = false; g.autopilot = null; }
    if (this.goal && !g.autopilot) { const p = g.world.portById[this.goal]; if (!g.dockable() || g.dockable().id !== this.goal) g.sailTo(p.dockX, p.dockZ, p); }
  }
  // Плывёт в порт; возвращает секунды или -1
  go(id, limit = 260) {
    const g = this.g; this.goal = id; g.autopilot = null;
    let ok = false;
    const t = run(g, limit, () => { this.step(); if (g.player.state === 'ok' && g.dockable()?.id === id && !g.inCombat) { ok = true; return true; } });
    return ok ? t : -1;
  }
  // Лучшая сделка из текущего порта
  bestTrade(pid) {
    const g = this.g, p = PORTS.find((x) => x.id === pid), free = g.squadFree(); let best = null;
    for (const q of PORTS) {
      if (q.id === pid || g.nationHostile(q.nation) && q.nation !== 'pirates') continue;
      const d = dist(p.x, p.z, q.x, q.z); if (d > 900) continue;
      for (const r of g.port.market(pid)) {
        if (g.eco.ports[q.id].stock[r.good] == null) continue;
        const n = Math.min(g.port.maxBuy(pid, r.good), free); if (n < 3) continue;
        const pr = g.eco.sellGain(q.id, r.good, n, g.port.trade) - g.eco.buyCost(pid, r.good, n, g.port.trade), v = pr / (d / 10 + 25);
        if (!best || v > best.v) best = { v, pr, to: q.id, good: r.good, n };
      }
    }
    return best;
  }
  service(pid) {
    const g = this.g, P = g.port;
    for (const good of Object.keys(g.squadCargo())) if (g.eco.ports[pid].stock[good] != null && GOODS[good]) P.sell(pid, good, 9999);
    for (const s of g.squad) if (s.hull < s.stats.hull * 0.85) P.repair(pid, s);
    if (PORTS.find((x) => x.id === pid).kind !== 'factory') { const s = g.player; if (s.crew < s.stats.crewOpt) P.hireCrew(pid, s, 99); while ((g.profile.items.repair || 0) < 3 && g.profile.gold > 1500) if (!P.buyItem('repair').ok) break; }
  }
}
