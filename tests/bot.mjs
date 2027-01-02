// Бот-капитан: ходит по карте, торгует, берёт контракты, дерётся и чинится — теми же методами, что и интерфейс.
// Нужен для проверки баланса и устойчивости: несколько месяцев игры не должны ничего сломать.
import { fight, makeAI } from '../src/sim/ai.js';
import { dist } from '../src/core/math.js';
import { GOODS } from '../src/data/goods.js';
import { SHIPS } from '../src/data/ships.js';
import { MODULE_LIST } from '../src/data/upgrades.js';
import { SEA_EVENTS } from '../src/data/story.js';
import { PERKS } from '../src/data/captain.js';
import { servicesOf } from '../src/data/ports.js';
import { STEP } from '../src/sim/game.js';

export class Bot {
  // style: 'trader' сторонится драк, 'fighter' ищет их
  constructor(g, o = {}) {
    this.g = g; this.ai = makeAI('hunt', { rangeK: 0.45, aggr: 0.6 }); this.log = o.log || (() => {}); this.style = o.style || 'trader';
    this.skip = new Set(); this.tick = 0;
    this.n = { battles: 0, won: 0, fled: 0, defeats: 0, boardWin: 0, boardLose: 0, deals: 0, contracts: 0, done: 0, failed: 0, events: 0, digs: 0, meets: 0, ports: 0, ships: 0, mods: 0, officers: 0, mutiny: 0, customs: 0, factory: 0, letters: 0, maps: 0, chases: 0 };
    g.on('boarded', (s) => this.board(s, true));
    g.on('defeat', (d) => { this.n.defeats++; this.log(`день ${g.day}: ПОРАЖЕНИЕ, очнулись в порту ${d.port.name}`); });
    g.on('seaEvent', (kind, poi) => { this.n.events++; const opt = SEA_EVENTS[kind].options.find((x) => !x.cost || x.cost < g.profile.gold) || SEA_EVENTS[kind].options[0]; g.resolveEvent(kind, opt.id, poi); });
    g.on('digSite', (m) => { this.n.digs++; const r = g.dig(m); this.log(`день ${g.day}: клад, +${r.gold}${r.relic ? ', реликвия' : ''}`); });
    g.on('quest', (w) => { if (w === 'done') this.n.done++; else if (w === 'fail') this.n.failed++; });
    g.on('mutiny', () => this.n.mutiny++);
    g.on('port', (p, c) => { if (c && c.found) this.n.customs++; });
    g.on('levelUp', () => this.perks());
  }
  perks() { const g = this.g, order = this.style === 'fighter' ? ['war', 'lead', 'sea', 'gold'] : ['gold', 'sea', 'lead', 'war']; for (let guard = 0; g.profile.points > 0 && guard < 30; guard++) { const id = order.flatMap((k) => PERKS[k].list.map((x) => x.id)).find((x) => g.canTakePerk(x)); if (!id) break; g.takePerk(id); } }

  // ————— Бой —————
  board(foe, def) {
    const g = this.g, r = g.startBoarding(foe, def); let l = r.loot;
    if (r.fight) {
      const f = r.fight; let guard = 0;
      while (!f.done && guard++ < 60) f.play(['rush', 'shoot', 'guard'][guard % 3]);
      if (!f.done) f.retreat();
      const out = g.finishBoarding(f); this.n[f.done === 'win' ? 'boardWin' : 'boardLose']++; l = out.loot;
    }
    if (l) { const take = {}; let free = g.squadFree(); for (const k of Object.keys(l.cargo).sort((a, b) => GOODS[b].base - GOODS[a].base)) { take[k] = Math.min(Math.floor(free), l.cargo[k]); free -= take[k]; } g.takeLoot(l, take, g.squad.length < g.squadMax && this.style === 'fighter' && l.ship.cls.tier >= g.player.cls.tier - 1 ? 'squad' : 'prize'); }
  }
  battle(limit = 420) {
    const g = this.g, b = g.battle; this.n.battles++; let k = 0;
    const t0 = g.env.time, weak = () => g.player.hull < g.player.stats.hull * 0.3;
    for (let i = 0; i < limit / STEP && g.mode === 'battle'; i++) {
      const s = g.player;
      if (s && s.state === 'ok' && ++k % 12 === 0) {
        const foes = g.ships.filter((x) => !x.squad && x.state === 'ok' && g.hostile(s, x));
        const near = foes.sort((a, c) => dist(a.x, a.z, s.x, s.z) - dist(c.x, c.z, s.x, s.z))[0];
        const can = g.boardable();
        if (can && (can.state === 'surrendered' || (can.crew < s.crew * 0.6 && !can.elite))) { this.board(can); continue; }
        if (g.battle && g.battle.canLeave && (!near || weak())) { const sum = g.leaveBattle(); if (sum && sum.result === 'won') this.n.won++; else this.n.fled++; break; }
        if (near && weak()) { s.heading = Math.atan2(s.x - near.x, s.z - near.z); s.sailTarget = 1; if (s.hull < s.stats.hull * 0.5) g.useRepair(); }
        else if (near) { if (g.target !== near) g.selectTarget(near); fight(g, s, this.ai, near); if (s.hull < s.stats.hull * 0.55) g.useRepair(); }
        else { const sur = g.ships.find((x) => !x.squad && x.state === 'surrendered'); if (sur) { s.heading = Math.atan2(sur.x - s.x, sur.z - s.z); s.sailTarget = dist(sur.x, sur.z, s.x, s.z) < 50 ? 0.3 : 0.8; } else { const l = g.floats.find((f) => f.type === 'loot'); if (l) { s.heading = Math.atan2(l.x - s.x, l.z - s.z); s.sailTarget = 0.7; } } }
      }
      if (k % 20 === 0 && g.target && g.target.state === 'ok') g.fire({ tight: 0.7 });
      g.step(STEP);
    }
    if (g.mode === 'battle') { const sum = g.battle.canLeave ? g.leaveBattle() : null; if (!sum) { this.log(`день ${g.day}: бой затянулся (${Math.round(g.env.time - t0)} с), выходим силой`); g.battle.locked = false; g.battle.canLeave = true; g.leaveBattle('fled'); } this.n.fled++; }
    return b;
  }

  // ————— Встречи —————
  meet(h) {
    const g = this.g; this.n.meets++;
    for (let guard = 0; guard < 8 && g.map.hold === h && g.mode === 'map'; guard++) {
      const info = g.meet.info(h), ids = info.options.filter((o) => !o.off).map((o) => o.id), d = g.map.describe(h.token);
      let pick;
      if (info.inspect) pick = ids.includes('submit') ? 'submit' : ids[0];
      else if (info.foe) pick = (this.style === 'fighter' ? d.ratio < 1.5 : d.ratio < 0.75) ? 'fight' : ids.includes('flee') ? 'flee' : ids.includes('pay') ? 'pay' : ids.includes('leave') ? 'leave' : 'fight';
      else if (ids.includes('food') && g.crew.foodDays() < 8) pick = 'food';
      else if (ids.includes('news') && guard === 0) pick = 'news';
      else if (this.style === 'fighter' && ids.includes('attack') && h.token.nation === 'pirates' && d.ratio < 1.2) pick = 'attack';
      else pick = 'leave';
      const r = g.meet.choose(h, pick);
      if (r.battle) { this.battle(); return; }
      if (r.done) return;
    }
    if (g.map.hold === h) g.meet.choose(h, 'leave');
    if (g.map.hold === h) g.map.release(0.5);
  }

  // ————— Порт —————
  // Корзина под конкретный рейс: добавляем по 5 единиц того товара, чей следующий кусок выгоднее остальных
  basket(p, q, cap, budget) {
    const g = this.g, P = g.port, E = g.eco, take = {}; let free = Math.floor(cap), cost = 0, total = 0;
    const goods = P.market(p.id).filter((r) => !r.illegal && E.ports[q.id].stock[r.good] != null).map((r) => r.good);
    const profit = (k, n) => (n <= 0 ? 0 : E.sellGain(q.id, k, n, P.trade) * (1 - P.tariff(q.id)) - E.buyCost(p.id, k, n, P.trade));
    for (let guard = 0; guard < 400 && free > 0; guard++) {
      let best = null, bm = 0;
      for (const k of goods) { const n = take[k] || 0, add = Math.min(5, free, P.maxBuy(p.id, k) - n); if (add <= 0) continue; const extra = E.buyCost(p.id, k, n + add, P.trade) - E.buyCost(p.id, k, n, P.trade); if (cost + extra > budget) continue; const m = (profit(k, n + add) - profit(k, n)) / add; if (m > bm) { bm = m; best = [k, add, extra]; } }
      if (!best || bm < 1.5) break;
      take[best[0]] = (take[best[0]] || 0) + best[1]; free -= best[1]; cost += best[2];
    }
    for (const k in take) total += profit(k, take[k]);
    return { take, total, cost };
  }
  tripDays(p, q) { const g = this.g, path = g.map.portPath(p.id, q.id); return path ? g.world.pathLength(p.dockX, p.dockZ, path) / Math.max(60, g.map.fleetSpeed() || 150) + 0.5 : null; }
  targets(p) { const g = this.g; return g.world.ports.filter((q) => q.id !== p.id && g.profile.known[q.id] && g.portStatus(q) === 'open' && !(g.nationHostile(q.nation) && q.nation !== 'pirates')); }
  // Лучший рейс из порта: прибыль корзины плюс награды контрактов туда же, в пересчёте на сутки
  bestTrip(p) {
    const g = this.g, pr = g.profile, budget = Math.max(0, pr.gold - this.reserve()); let best = null;
    const board = g.quests.board(p.id).filter((c) => c.to && (c.type === 'deliver' || c.type === 'passenger'));
    for (const q of this.targets(p)) {
      const days = this.tripDays(p, q); if (days == null || days > 16) continue;
      const jobs = board.filter((c) => c.to === q.id && c.days > days * 1.25 + 1), held = pr.contracts.filter((c) => c.to === q.id);
      const room = g.squadFree() - jobs.reduce((a, c) => a + (c.qty || 0), 0);
      const b = this.basket(p, q, Math.max(0, room), budget), pay = jobs.reduce((a, c) => a + c.reward, 0) + held.reduce((a, c) => a + c.reward, 0);
      const urgent = held.some((c) => g.quests.daysLeft(c) < days * 1.6 + 2) ? 4 : 1;
      const v = ((b.total + pay) / days) * urgent;
      if (v > 0 && (!best || v > best.v)) best = { v, to: q, b, jobs, days };
    }
    return best;
  }
  reserve() { const g = this.g; return Math.round((g.crew.wages() + g.crew.foodPerDay() * 7) * 8 + 150); }
  service(p) {
    const g = this.g, P = g.port, pr = g.profile, sv = servicesOf(p); this.n.ports++;
    for (const good of Object.keys(g.squadCargo())) { const n = g.cargoCount(good) - g.sealedCount(good); if (n > 0 && GOODS[good] && !GOODS[good].illegal && g.eco.ports[p.id].stock[good] != null) { if (P.sell(p.id, good, n).ok) this.n.deals++; } }
    if (P.black(p.id)) P.blackSell(p.id, 999); if (P.fence(p.id)) P.fenceSell(p.id, 999);
    P.repairAll(p.id);
    if (pr.loan && pr.gold > pr.loan.sum * 2) P.repayLoan();
    P.buyFood(p.id, Math.max(0, 18 - P.foodInfo(p.id).days));
    if (sv.tavern) for (const s of g.squad) if (s.crew < s.stats.crewOpt) P.hireCrew(p.id, s, Math.ceil(s.stats.crewOpt - s.crew));
    if (sv.hospital && pr.wounded > 5) P.hospital(p.id);
    while ((pr.items.repair || 0) < 2 && pr.gold > 1500) if (!P.buyItem('repair').ok) break;
    if (sv.tavern && pr.gold > 300 && Object.keys(pr.known).length < g.world.ports.length) P.rumor(p.id);
    if (sv.charts && pr.gold > 2500) P.buyCharts(p.id);
    // Рост: корабль получше, потом улучшения и офицеры
    if (sv.shipyard) {
      const cur = g.player.cls, val = P.shipValue(g.player), want = this.style === 'fighter' ? ['war', 'mix'] : ['trade', 'mix'];
      const score = (c) => (this.style === 'fighter' ? c.guns * c.maxCal * 0.6 + c.hull * 0.05 + c.cargo * 0.3 : c.cargo + c.guns * 2) * (want.includes(c.use) ? 1 : 0.6);
      const opts = P.yardStock(p.id).filter((o) => !o.locked && score(o.cls) > score(cur) * 1.3 && o.price - val < pr.gold - this.reserve() * 2 - o.price * 0.25).sort((a, b) => score(b.cls) - score(a.cls));
      if (opts.length && g.squad.reduce((a, x) => a + x.cargoUsed, 0) <= 0) { const r = P.buyShip(p.id, opts[0].cls.id, 'trade'); if (r.ok) { this.n.ships++; this.log(`день ${g.day}: новый флагман — ${opts[0].cls.name} (${opts[0].price})`); for (const s of g.squad) if (sv.tavern && s.crew < s.stats.crewOpt) P.hireCrew(p.id, s, Math.ceil(s.stats.crewOpt - s.crew)); } }
    }
    const spare = () => pr.gold - this.reserve() * 3;
    if (sv.workshop) for (const id of MODULE_LIST) { const c = P.moduleCost(p.id, g.player, id); if (!c || P.moduleLock(p.id, g.player, id)) continue; if (c.gold + P.matsPrice(c.mats) < spare() * 0.1 && P.upgrade(p.id, g.player, id).ok) this.n.mods++; }
    if (sv.tavern) { const t = P.tavern(p.id); for (let i = t.officers.length - 1; i >= 0; i--) { const o = t.officers[i]; if (o.cost < spare() * 0.15 && !pr.officers.some((x) => x.role === o.role) && P.hireOfficer(p.id, i).ok) this.n.officers++; } if (pr.morale < 45 && !t.feast) P.feast(p.id); }
    // Всё остальное, чем богат порт: бот пробует каждую службу, чтобы в долгой игре ничего не падало
    if (p.own) { if (P.factory(p.id)) { const r = P.factoryCollect(p.id); if (r.ok) this.n.factory += r.n; } const c = P.factoryCost(p.id); if (c != null && c < spare() * 0.25 && P.factoryBuy(p.id).ok) this.log(`день ${g.day}: фактория в порту ${p.name}`); }
    if (sv.governor) { const gv = P.governor(p.id); if (gv.license && !gv.license.active && gv.license.cost < spare() * 0.05) P.buyLicense(p.id); if (this.style === 'fighter') for (const l of gv.letters) if (!l.locked && !l.active && l.cost < spare() * 0.35 && P.buyLetter(p.id, l.foe).ok) this.n.letters++; if (gv.pardon > 0 && gv.pardon < spare() * 0.1) P.pardon(gv.nation); }
    if (sv.tavern) { const t = P.tavern(p.id); if (t.map && t.map.cost < spare() * 0.15 && P.buyMap(p.id).ok) this.n.maps++; }
    if (sv.bank) { if (pr.loan && pr.gold > pr.loan.sum * 1.5) P.repayLoan(); if (pr.gold < 200 && !pr.loan) P.takeLoan(p.id, P.loanMax()); const b = P.bank(p.id); if (spare() > 30000 && b.deposit < b.depositMax) P.deposit(p.id, Math.min(Math.round(spare() * 0.3), b.depositMax - b.deposit)); }
    if (sv.academy) for (const o of pr.officers) if (spare() > 6000) P.train(p.id, o.id);
    if (sv.chapel && pr.morale < 55) P.bless(p.id);
    if (sv.drill && pr.drill < 50 && spare() > 3000) P.drillSchool(p.id);
    if (sv.arsenal) for (const t of P.techList(p.id)) if (t.cost != null && t.cost < spare() * 0.1) P.buyTech(p.id, t.id);
    if (this.style === 'fighter') { for (const a of P.ammoList(p.id)) if (!a.locked && a.have < 20 && spare() > 2000) P.buyAmmo(p.id, a.id, 20); while ((pr.items.keg || 0) < 2 && spare() > 3000) if (!P.buyItem('keg').ok) break; }
    if (this.style === 'fighter' && pr.contracts.length < 2) for (const c of g.quests.board(p.id)) if ((c.type === 'bounty' || c.type === 'hunt') && pr.contracts.length < 2 && g.quests.accept(c).ok) this.n.contracts++;
  }
  // Куда дальше: лучший рейс с контрактами, иначе просто соседний порт
  depart(p) {
    const g = this.g, P = g.port, pr = g.profile; let to = null;
    const t = this.bestTrip(p);
    if (t) {
      to = t.to;
      for (const c of t.jobs) if (pr.contracts.length < 4 && g.quests.accept(c).ok) this.n.contracts++;
      const b = this.basket(p, to, g.squadFree(), Math.max(0, pr.gold - this.reserve()));
      for (const k in b.take) if (P.buy(p.id, k, b.take[k]).ok) this.n.deals++;
    }
    if (!to) { const near = this.targets(p).sort((a, b) => dist(a.x, a.z, p.x, p.z) - dist(b.x, b.z, p.x, p.z)); to = near[Math.floor(g.rng.next() * Math.min(4, near.length))] || null; }
    g.leavePort();
    this.goal = to;
    if (to) g.map.courseToPort(to);
  }
  // По дороге: находка рядом, карта клада, а у бойца ещё и погоня за тем, кто слабее
  detour() {
    const g = this.g, m = g.map, f = m.fleet, pr = g.profile;
    if (f.dest && f.dest.kind !== 'port') return;
    const urgent = pr.contracts.some((c) => c.deadline && g.quests.daysLeft(c) < 6);
    const poi = m.pois.find((q) => dist(q.x, q.z, f.x, f.z) < 230 && !this.skip.has(q.id));
    if (poi) { this.skip.add(poi.id); if (m.setCourse(poi.x, poi.z, { kind: 'poi', id: poi.id, x: poi.x, z: poi.z })) return; }
    if (!urgent && pr.maps.length && g.squadFree() > 5) { const t = pr.maps.find((x) => dist(x.x, x.z, f.x, f.z) < 700 && !this.skip.has('m' + x.x)); if (t) { this.skip.add('m' + t.x); if (m.setCourse(t.x, t.z, { kind: 'dig', x: t.x, z: t.z })) return; } }
    if (this.style === 'fighter' && !urgent && g.player.hull > g.player.stats.hull * 0.7) {
      const prey = m.tokens.find((t) => !t.gone && m.visible(t) && dist(t.x, t.z, f.x, f.z) < 260 && !this.skip.has('t' + t.id) && (t.nation === 'pirates' || g.hasLetter(t.nation)) && m.describe(t).ratio < 1.1);
      if (prey) { this.skip.add('t' + prey.id); if (m.pursue(prey)) this.n.chases++; }
    }
  }
  plan() {
    const g = this.g, f = g.map.fleet, pr = g.profile;
    const m = g.diggable(); if (m) { g.emit('digSite', m); return; }
    let to = this.goal && g.portStatus(this.goal) === 'open' ? this.goal : null;
    if (!to) to = g.world.nearestPort(f.x, f.z, (x) => pr.known[x.id] && g.portStatus(x) === 'open') || g.world.portById[pr.home];
    this.goal = to;
    if (f.at === to.id) g.arriveAt(to); else if (!g.map.courseToPort(to)) { this.goal = null; g.map.wait(true); }
  }

  // Прожить столько суток
  run(days) {
    const g = this.g, end = g.now + days; let guard = 0;
    while (g.now < end && guard++ < 400000) {
      if (g.mode === 'battle') { this.battle(); continue; }
      if (g.docked) { const p = g.docked; this.service(p); this.depart(p); continue; }
      if (g.map.hold) { const h = g.map.hold; if (h.token) this.meet(h); else g.map.release(0.2); continue; }
      if (!g.map.fleet.path) { this.plan(); if (g.docked || g.mode !== 'map') continue; }
      else if (++this.tick % 5 === 0) this.detour();
      g.map.advance(0.1);
    }
    return this.n;
  }
}
