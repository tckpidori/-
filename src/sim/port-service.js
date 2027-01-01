// Услуги портов: рынок, верфь, мастерская, таверна, губернатор, фактории.
// Каждый метод возвращает { ok, msg? } — интерфейс только показывает результат.
import { SHIPS, SHIP_LIST, CALIBERS, CALIBER_LIST, GUN_KINDS, AMMO } from '../data/ships.js';
import { MODULES, ITEMS, SAIL_COLORS, HULL_COLORS } from '../data/upgrades.js';
import { GOODS } from '../data/goods.js';
import { OFFICER_LIST, OFFICER_COST, OFFICER_NAMES } from '../data/captain.js';
import { rankFor, NATIONS, HOSTILE_REP, SHIP_NAMES } from '../data/nations.js';
import { PORT_BY_ID } from '../data/ports.js';
import { createShip, serializeShip, deserializeShip, refreshShip, restat } from './ship.js';
import { RNG } from '../core/rng.js';
import { portGoods } from './economy.js';
import { dist, clamp } from '../core/math.js';

const no = (msg) => ({ ok: false, msg });
const yes = (msg) => ({ ok: true, msg });
export const MAX_AMMO = 120;

export class PortService {
  constructor(g) { this.g = g; }
  get p() { return this.g.profile; }
  get trade() { return this.g.captain.trade; }
  rank(pid) { return rankFor(this.p.rep[PORT_BY_ID[pid].nation] ?? 0); }
  // Скидка верфи и мастерской
  yardK(pid) { return Math.max(0.5, 1 - this.g.captain.yard - this.rank(pid).discount); }
  #pay(n) { if (this.p.gold < n) return false; this.g.addGold(-n); return true; }

  // ————— Рынок —————
  market(pid) {
    const g = this.g, e = g.eco;
    return portGoods(PORT_BY_ID[pid]).map((good) => {
      const have = g.cargoCount(good) - g.sealedCount(good), st = e.ports[pid];
      return { good, name: GOODS[good].name, stock: Math.floor(st.stock[good]), have, buy: Math.ceil(e.buyPrice(pid, good, this.trade)), sell: Math.floor(e.sellPrice(pid, good, this.trade)),
        base: GOODS[good].base, ev: st.ev && st.ev.good === good ? st.ev : null, cost: have > 0 ? this.p.costs[good] || 0 : 0 };
    });
  }
  maxBuy(pid, good) {
    const g = this.g, lim = Math.min(Math.floor(g.eco.ports[pid].stock[good]), g.squadFree());
    let lo = 0, hi = Math.max(0, lim);
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (g.eco.buyCost(pid, good, m, this.trade) <= this.p.gold) lo = m; else hi = m - 1; }
    return lo;
  }
  buy(pid, good, n) {
    const g = this.g;
    n = Math.min(n, this.maxBuy(pid, good));
    if (n <= 0) return no(g.squadFree() <= 0 ? 'Трюм полон' : 'Не хватает денег');
    const c = g.eco.buyCost(pid, good, n, this.trade), had = g.cargoCount(good) - g.sealedCount(good);
    if (!this.#pay(c)) return no('Не хватает денег');
    g.eco.take(pid, good, n);
    this.p.costs[good] = ((this.p.costs[good] || 0) * had + c) / (had + n);
    g.loadCargo(good, n);
    return { ok: true, n, gold: c };
  }
  sell(pid, good, n) {
    const g = this.g;
    n = Math.min(n, g.cargoCount(good) - g.sealedCount(good));
    if (n <= 0) return no('Продавать нечего');
    const v = g.eco.sellGain(pid, good, n, this.trade), profit = v - (this.p.costs[good] || 0) * n;
    g.takeCargo(good, n); g.eco.put(pid, good, n); g.addGold(v);
    this.p.stats.profit += Math.round(profit);
    if (profit > 0) { g.addXp(Math.round(profit * 0.06)); g.quests.storyEvent('trade', profit); }
    if (g.cargoCount(good) <= 0) delete this.p.costs[good];
    return { ok: true, n, gold: v, profit: Math.round(profit) };
  }

  // ————— Ремонт и снабжение —————
  repairCost(pid, s) {
    const c = s.cls, k = this.yardK(pid);
    return Math.ceil(((1 - s.hull / s.stats.hull) * c.price * 0.13 + (1 - s.sails / s.stats.sails) * c.price * 0.05) * k);
  }
  repair(pid, s) {
    const c = this.repairCost(pid, s);
    if (c <= 0) return no('Корабль и так цел');
    if (this.p.gold >= c) { this.#pay(c); s.hull = s.stats.hull; s.sails = s.stats.sails; s.fire = 0; refreshShip(s); this.g.emit('repaired', s); return yes('Корабль как новый'); }
    if (this.p.gold < 5) return no('Не хватает денег');
    const f = this.p.gold / c; this.#pay(this.p.gold);
    s.hull += (s.stats.hull - s.hull) * f; s.sails += (s.stats.sails - s.sails) * f;
    return yes('Починили, на сколько хватило денег');
  }
  buyItem(id, n = 1) {
    const it = ITEMS[id], have = this.p.items[id] || 0;
    n = Math.min(n, it.max - have);
    if (n <= 0) return no('Больше не унести');
    if (!this.#pay(it.price * n)) return no('Не хватает денег');
    this.p.items[id] = have + n; this.g.emit('items'); return yes();
  }
  craftItem(id) {
    const it = ITEMS[id], g = this.g;
    if ((this.p.items[id] || 0) >= it.max) return no('Больше не унести');
    if (!this.hasMats(it.mats)) return no('Не хватает материалов');
    for (const m in it.mats) g.takeCargo(m, it.mats[m]);
    this.p.items[id] = (this.p.items[id] || 0) + 1; g.emit('items'); return yes();
  }
  buyAmmo(id, n = 10) {
    const have = this.p.ammo[id] || 0; n = Math.min(n, MAX_AMMO - have);
    if (n <= 0) return no('Погреб полон');
    if (!this.#pay(AMMO[id].price * n)) return no('Не хватает денег');
    this.p.ammo[id] = have + n; this.g.emit('items'); return yes();
  }
  hasMats(m) { for (const k in m) if (this.g.cargoCount(k) - this.g.sealedCount(k) < m[k]) return false; return true; }

  // ————— Мастерская —————
  moduleCost(pid, s, id) {
    const m = MODULES[id], lv = s.mods[id] || 0;
    if (lv >= m.max) return null;
    const size = Math.max(1, Math.round(Math.pow(s.cls.L / 15, 1.5))), mats = {};
    for (const k in m.mats) mats[k] = Math.round(m.mats[k] * size * (1 + lv * 0.5));
    return { gold: Math.round((s.cls.price * m.cost[lv] * this.yardK(pid)) / 10) * 10, mats, lv };
  }
  // Недостающие материалы можно докупить на месте с наценкой
  matsPrice(mats) { let c = 0; for (const k in mats) { const miss = mats[k] - Math.max(0, this.g.cargoCount(k) - this.g.sealedCount(k)); if (miss > 0) c += Math.ceil(miss * GOODS[k].base * 1.8); } return c; }
  upgrade(pid, s, id) {
    const c = this.moduleCost(pid, s, id), g = this.g;
    if (!c) return no('Лучше уже некуда');
    const extra = this.matsPrice(c.mats);
    if (!this.#pay(c.gold + extra)) return no('Не хватает денег');
    for (const k in c.mats) g.takeCargo(k, Math.min(c.mats[k], Math.max(0, g.cargoCount(k) - g.sealedCount(k))));
    s.mods[id] = (s.mods[id] || 0) + 1;
    restat(s, g.captainFxRaw);
    if (id === 'hull') s.hull = Math.min(s.stats.hull, s.hull + s.cls.hull * 0.11);
    g.addXp(60 * s.cls.tier); g.quests.storyEvent('upgrade'); g.emit('shipChanged', s);
    return yes(`${MODULES[id].name}: уровень ${s.mods[id]}`);
  }
  gunsCost(pid, s, kind, cal) {
    const worth = (gk, c) => s.cls.guns * 2 * CALIBERS[c].price * GUN_KINDS[gk].price;
    return Math.max(0, Math.round(((worth(kind, cal) - worth(s.guns.kind, s.guns.cal) * 0.6) * this.yardK(pid)) / 10) * 10);
  }
  setGuns(pid, s, kind, cal) {
    if (cal > s.cls.maxCal) return no('Такой калибр корпус не выдержит');
    if (kind === s.guns.kind && cal === s.guns.cal) return no('Эти орудия уже стоят');
    if (!this.#pay(this.gunsCost(pid, s, kind, cal))) return no('Не хватает денег');
    s.guns = { kind, cal }; restat(s, this.g.captainFxRaw); this.g.quests.storyEvent('upgrade'); this.g.emit('shipChanged', s);
    return yes(`${GUN_KINDS[kind].name}, ${cal} фунтов`);
  }
  paint(s, what, id) {
    const list = what === 'sail' ? SAIL_COLORS : HULL_COLORS, c = list.find((x) => x.id === id);
    if (!this.#pay(c.price)) return no('Не хватает денег');
    if (what === 'sail') s.sailColor = id; else s.hullColor = id;
    this.g.emit('shipChanged', s); return yes();
  }

  // ————— Верфь —————
  yardStock(pid) {
    const p = PORT_BY_ID[pid], r = this.p.rep[p.nation] ?? 0;
    return SHIP_LIST.filter((c) => c.tier <= p.yard && !(p.nation === 'pirates' ? ['indiaman', 'flute'] : []).includes(c.id))
      .map((c) => ({ cls: c, price: Math.round((c.price * this.yardK(pid)) / 100) * 100, needRep: c.tier >= 7 ? 70 : c.tier >= 6 ? 50 : c.tier >= 5 ? 20 : -100 }))
      .map((o) => ({ ...o, locked: r < o.needRep }));
  }
  shipValue(s) {
    let v = s.cls.price * 0.5;
    for (const m in s.mods) for (let i = 0; i < s.mods[m]; i++) v += s.cls.price * MODULES[m].cost[i] * 0.35;
    v += s.cls.guns * 2 * CALIBERS[s.guns.cal].price * GUN_KINDS[s.guns.kind].price * 0.3;
    return Math.round((v * (0.35 + 0.65 * (s.hull / s.stats.hull))) / 10) * 10;
  }
  // mode: 'trade' — в обмен на флагман, 'squad' — в эскадру, 'dock' — в док
  buyShip(pid, clsId, mode, name) {
    const g = this.g, o = this.yardStock(pid).find((x) => x.cls.id === clsId);
    if (!o || o.locked) return no('Верфь не продаст вам такой корабль');
    const old = g.player, credit = mode === 'trade' ? this.shipValue(old) : 0;
    if (mode === 'squad' && g.squad.length >= g.squadMax) return no(`В эскадре не больше ${g.squadMax} кораблей`);
    const sizes = CALIBER_LIST.filter((c) => c <= o.cls.maxCal), cal = sizes[Math.max(0, sizes.length - 2)];
    const s = createShip(clsId, { nation: this.p.nation, role: 'player', name: name || g.rng.pick(SHIP_NAMES[this.p.nation]), guns: { kind: 'cannon', cal }, crewCount: 1, capFx: g.captainFxRaw });
    if (mode === 'trade') {
      const need = g.squad.reduce((a, x) => a + x.cargoUsed, 0), cap = g.squad.reduce((a, x) => a + x.stats.cargo, 0) - old.stats.cargo + s.stats.cargo;
      if (need > cap) return no('Груз не поместится в новый трюм. Сначала продайте лишнее');
    }
    if (this.p.gold + credit < o.price) return no('Не хватает денег');
    g.addGold(credit - o.price);
    if (mode === 'dock') { s.crew = Math.min(s.stats.crewMin, 10); this.p.docked.push(serializeShip(s)); return yes(`«${s.name}» ждёт вас в доке`); }
    if (mode === 'trade') {
      const cargo = { ...old.cargo };
      s.crew = Math.min(s.stats.crew, Math.max(old.crew, Math.ceil(s.stats.crewMin)));
      s.name = name || old.name; s.sailColor = old.sailColor;
      g.replaceShip(old, s);
      for (const k in cargo) g.loadCargo(k, cargo[k]);
    } else { s.crew = s.stats.crewMin; g.addToSquad(s); }
    g.quests.storyEvent('none'); g.quests.recheck(); g.refreshCaptain();
    return yes(`«${s.name}» — ваш. ${o.cls.name}, класс ${o.cls.tier}`);
  }
  sellShip(s) {
    const g = this.g;
    if (g.squad.length < 2) return no('Это ваш единственный корабль');
    const rest = g.squad.filter((x) => x !== s).reduce((a, x) => a + x.stats.cargo - x.cargoUsed, 0);
    if (rest < s.cargoUsed) return no('Остальным не увезти его груз');
    const v = this.shipValue(s), cargo = { ...s.cargo };
    g.removeFromSquad(s); for (const k in cargo) g.loadCargo(k, cargo[k]);
    g.addGold(v); return yes(`Продан за ${v}`);
  }
  toDock(s) {
    const g = this.g;
    if (g.squad.length < 2) return no('Нельзя остаться без корабля');
    const rest = g.squad.filter((x) => x !== s).reduce((a, x) => a + x.stats.cargo - x.cargoUsed, 0);
    if (rest < s.cargoUsed) return no('Остальным не увезти его груз');
    const cargo = { ...s.cargo }; s.cargo = {};
    this.p.docked.push(serializeShip(s)); g.removeFromSquad(s);
    for (const k in cargo) g.loadCargo(k, cargo[k]);
    return yes(`«${s.name}» поставлен в док`);
  }
  fromDock(i) {
    const g = this.g;
    if (g.squad.length >= g.squadMax) return no(`В эскадре не больше ${g.squadMax} кораблей`);
    const s = deserializeShip(this.p.docked[i], g.captainFxRaw); this.p.docked.splice(i, 1);
    g.addToSquad(s); g.quests.recheck(); return yes(`«${s.name}» снова в строю`);
  }

  // ————— Таверна —————
  tavern(pid) {
    const g = this.g, st = g.eco.ports[pid], p = PORT_BY_ID[pid];
    if (!st.tav || g.now - st.tav.day > 1.1) {
      const rng = new RNG((g.rng.next() * 1e9) | 0), off = [], roles = rng.shuffle([...OFFICER_LIST]).slice(0, p.kind === 'capital' ? 3 : 2);
      for (const r of roles) { const lv = rng.weighted([[1, 6], [2, 2 + g.threatTier()], [3, g.profile.level >= 7 ? 2.2 : 0]]); off.push({ role: r, level: lv, name: rng.pick(OFFICER_NAMES), cost: Math.round((OFFICER_COST[lv] * rng.range(0.85, 1.2)) / 50) * 50 }); }
      st.tav = { day: g.now, officers: off, crew: rng.int(18, 40) * (p.kind === 'capital' ? 3 : 2), map: rng.chance(0.55) ? { cost: 300 + g.threatTier() * 240 } : null, rumor: rng.chance(0.75), sailor: rng.int(14, 24) };
    }
    return st.tav;
  }
  crewPrice(pid) { return Math.round(this.tavern(pid).sailor * (1 - this.rank(pid).discount)); }
  hireCrew(pid, s, n) {
    const t = this.tavern(pid), pr = this.crewPrice(pid);
    n = Math.min(n, Math.floor(s.stats.crew - s.crew), t.crew, Math.floor(this.p.gold / pr));
    if (n <= 0) return no(s.crew >= s.stats.crew - 0.5 ? 'Кубрики полны' : t.crew <= 0 ? 'Желающих больше нет' : 'Не хватает денег');
    this.#pay(n * pr); s.crew = Math.round(s.crew) + n; t.crew -= n; refreshShip(s); return { ok: true, n, gold: n * pr };
  }
  hireOfficer(pid, i) {
    const t = this.tavern(pid), o = t.officers[i];
    if (!o) return no('');
    if (!this.#pay(o.cost)) return no('Не хватает денег');
    t.officers.splice(i, 1); this.p.officers[o.role] = { level: o.level, name: o.name };
    this.g.refreshCaptain(); this.g.quests.storyEvent('officer'); return yes(`${o.name} теперь в вашей команде`);
  }
  buyMap(pid) {
    const t = this.tavern(pid), g = this.g;
    if (!t.map) return no('');
    if (g.profile.maps.length >= 3) return no('Сначала разберитесь с теми картами, что есть');
    if (!this.#pay(t.map.cost)) return no('Не хватает денег');
    t.map = null; g.addTreasureMap(); return yes('Крестик на карте указывает остров');
  }
  // Слух: открывает неизвестный порт или рассказывает о ценах
  rumor(pid) {
    const t = this.tavern(pid), g = this.g, p = PORT_BY_ID[pid];
    if (!t.rumor) return no('Сегодня больше никто не разговорчив');
    if (!this.#pay(40)) return no('Кружка стоит 40');
    t.rumor = false;
    const hid = g.world.ports.filter((q) => !g.profile.known[q.id]).sort((a, b) => dist(a.x, a.z, p.x, p.z) - dist(b.x, b.z, p.x, p.z));
    if (hid.length && g.rng.chance(0.65)) { g.discover(hid[0].id, true); return yes(`«${hid[0].name}? Знаю, ходил туда». Порт отмечен на карте.`); }
    const q = g.rng.pick(g.world.ports.filter((x) => x.id !== pid)); g.eco.remember(q.id, g.day);
    g.discover(q.id, true);
    return yes(`Моряк припомнил цены в порту ${q.name}: нужны ${q.need.map((x) => GOODS[x].name.toLowerCase()).join(', ')}.`);
  }

  // ————— Губернатор —————
  pardonCost(nation) { return Math.round((Math.max(0, -5 - this.p.rep[nation]) * 75 * (1 + this.p.level * 0.25)) / 50) * 50; }
  pardon(nation) {
    const c = this.pardonCost(nation);
    if (c <= 0) return no('К вам и так нет претензий');
    if (!this.#pay(c)) return no('Не хватает денег');
    this.p.rep[nation] = -5; this.g.emit('rep', nation, 0); return yes(`${NATIONS[nation].name} закрывает глаза на прошлое`);
  }
  bribeCost(pid) { return 250 + Math.round((HOSTILE_REP - (this.p.rep[PORT_BY_ID[pid].nation] ?? 0)) * 18) + this.p.level * 60; }

  // ————— Фактории —————
  factory(pid) { return this.p.factories[pid] || null; }
  factoryCost(pid) {
    const own = PORT_BY_ID[pid].own, f = this.factory(pid);
    return !f ? own.cost : f.lvl >= 3 ? null : Math.round(own.cost * (f.lvl === 1 ? 1.4 : 2.4));
  }
  factoryRate(pid) { const own = PORT_BY_ID[pid].own, f = this.factory(pid); return own.rate * [0, 1, 2, 3.4][f ? f.lvl : 1] * (1 + this.g.captain.factory); }
  factoryCap(pid) { const own = PORT_BY_ID[pid].own, f = this.factory(pid); return Math.round(own.rate * [0, 6, 12, 20][f ? f.lvl : 1]); }
  factoryBuy(pid) {
    const c = this.factoryCost(pid), g = this.g;
    if (c == null) return no('Фактория уже на пределе');
    if (!this.#pay(c)) return no('Не хватает денег');
    const f = (this.p.factories[pid] ||= { lvl: 0, stock: 0 });
    f.lvl++; g.addXp(Math.round(c * 0.03)); g.emit('factory', pid);
    return yes(f.lvl === 1 ? 'Представительство открыто. Товар будет копиться на складе' : `Фактория расширена до уровня ${f.lvl}`);
  }
  factoryCollect(pid) {
    const f = this.factory(pid), own = PORT_BY_ID[pid].own, n = clamp(Math.floor(f ? f.stock : 0), 0, this.g.squadFree());
    if (n <= 0) return no(f && f.stock >= 1 ? 'Трюм полон' : 'Склад пока пуст');
    const had = this.g.cargoCount(own.good) - this.g.sealedCount(own.good);
    f.stock -= n; this.p.costs[own.good] = ((this.p.costs[own.good] || 0) * had) / (had + n);
    this.g.loadCargo(own.good, n); return { ok: true, n };
  }
}
