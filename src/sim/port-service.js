// Услуги портов: рынок и пошлины, снабжение, мастерская, верфь, таверна, губернатор, банк и прочие заведения, фактории.
// Каждый метод возвращает { ok, msg? } — интерфейс только показывает результат.
// Флаг над портом может смениться, поэтому держава берётся из мира (g.world), а не из статичных данных.
import { SHIP_LIST, CALIBERS, CALIBER_LIST, GUN_KINDS, AMMO, AMMO_LIST, builtBy } from '../data/ships.js';
import { MODULES, SHOP_MAX, FIGURES, figurePrice, TECH, TECH_LIST, ITEMS, SAIL_COLORS, HULL_COLORS } from '../data/upgrades.js';
import { GOODS } from '../data/goods.js';
import { OFFICER_LIST } from '../data/captain.js';
import { rankFor, RANKS, NATIONS, NATION_TRAITS, CROWNS, HOSTILE_REP, SHIP_NAMES } from '../data/nations.js';
import { servicesOf } from '../data/ports.js';
import { createShip, serializeShip, deserializeShip, refreshShip, restat } from './ship.js';
import { portGoods, portZone } from './economy.js';
import { MAX_OFFICERS } from './crew.js';
import { BOARD_DAYS } from './quests.js';
import { dist, clamp } from '../core/math.js';

const no = (msg) => ({ ok: false, msg });
const yes = (msg) => ({ ok: true, msg });
const r10 = (v) => Math.round(v / 10) * 10;
const r50 = (v) => Math.round(v / 50) * 50;
export const FACTORY_RATE = 0.22;  // доля own.rate, которую фактория даёт за сутки
export const LETTER_DAYS = 30;

export class PortService {
  constructor(g) { this.g = g; }
  get p() { return this.g.profile; }
  get trade() { return this.g.captain.trade; }
  port(pid) { return this.g.world.portById[pid]; }
  svc(pid) { return servicesOf(this.port(pid)); }
  disc(pid, k) { const d = this.port(pid).disc; return (d && d[k]) || 0; }
  rank(pid) { return rankFor(this.p.rep[this.port(pid).nation] ?? 0); }
  // Скидка верфи и мастерской; cat — особая скидка порта (hull, sails, guns, ships, repair)
  yardK(pid, cat) { return Math.max(0.4, 1 - this.g.captain.yard - this.rank(pid).discount - (cat ? this.disc(pid, cat) : 0)); }
  #pay(n) { if (this.p.gold < n) return false; this.g.addGold(-n); return true; }
  // Запись о заведении, которая обновляется раз в несколько суток
  #state(pid, key, make) {
    const st = this.g.eco.ports[pid];
    if (!st[key] || this.g.now - st[key].day > BOARD_DAYS) st[key] = { day: this.g.now, ...make() };
    return st[key];
  }
  #free(good) { return this.g.cargoCount(good) - this.g.sealedCount(good); }

  // ————— Рынок —————
  // Пошлина с продаж: своим вдвое меньше, врагам вдвое больше, с лицензией и в вольном городе — ноль
  tariff(pid) {
    const g = this.g, n = this.port(pid).nation, me = this.p.nation;
    if (this.disc(pid, 'tariff') || g.hasLicense(n)) return 0;
    let t = NATION_TRAITS[n].tariff;
    if (n === me) t *= 0.5; else if (CROWNS.includes(n) && g.atWar(me, n)) t *= 2;
    return t * (1 - Math.min(0.8, this.rank(pid).discount * 5));
  }
  market(pid) {
    const g = this.g, e = g.eco, p = this.port(pid), st = e.ports[pid], k = 1 - this.tariff(pid);
    return portGoods(p).map((good) => {
      const have = this.#free(good);
      return { good, name: GOODS[good].name, stock: Math.floor(st.stock[good]), have, buy: Math.ceil(e.buyPrice(pid, good, this.trade)), sell: Math.floor(e.sellPrice(pid, good, this.trade) * k),
        base: GOODS[good].base, lvl: e.mid(pid, good, st.stock[good]) / GOODS[good].base, zone: portZone(p, good), illegal: !!GOODS[good].illegal, ev: st.ev && st.ev.good === good ? st.ev : null, cost: have > 0 ? this.p.costs[good] || 0 : 0 };
    });
  }
  maxBuy(pid, good) {
    const g = this.g, lim = Math.min(Math.floor(g.eco.ports[pid].stock[good]), Math.floor(g.squadFree()));
    let lo = 0, hi = Math.max(0, lim);
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (g.eco.buyCost(pid, good, m, this.trade) <= this.p.gold) lo = m; else hi = m - 1; }
    return lo;
  }
  buy(pid, good, n) {
    const g = this.g;
    n = Math.min(Math.floor(n), this.maxBuy(pid, good));
    if (!(n > 0)) return no(g.squadFree() < 1 ? 'Трюм полон' : 'Не хватает денег');
    const c = g.eco.buyCost(pid, good, n, this.trade), had = this.#free(good);
    if (!this.#pay(c)) return no('Не хватает денег');
    g.eco.take(pid, good, n);
    this.p.costs[good] = ((this.p.costs[good] || 0) * had + c) / (had + n);
    g.loadCargo(good, n);
    return { ok: true, n, gold: c };
  }
  sell(pid, good, n) {
    const g = this.g;
    if (g.eco.ports[pid].stock[good] == null) return no('Здесь этим не торгуют');
    n = Math.min(Math.floor(n), this.#free(good));
    if (!(n > 0)) return no('Продавать нечего');
    const gross = g.eco.sellGain(pid, good, n, this.trade), v = Math.floor(gross * (1 - this.tariff(pid))), profit = v - (this.p.costs[good] || 0) * n;
    g.takeCargo(good, n); g.eco.put(pid, good, n); g.addGold(v);
    this.#profit(profit);
    if (g.cargoCount(good) <= 0) delete this.p.costs[good];
    return { ok: true, n, gold: v, profit: Math.round(profit), tax: gross - v };
  }
  #profit(profit) {
    const g = this.g;
    this.p.stats.profit += Math.round(profit);
    if (profit > 0) { g.addXp(Math.round(profit * 0.06)); g.quests.storyEvent('trade', profit); }
  }

  // ————— Снабжение —————
  // Провизия: одна мера кормит сорок человек в сутки
  foodPrice(pid) {
    const g = this.g, p = this.port(pid), st = g.eco.ports[pid];
    const base = st.stock.food != null ? g.eco.buyPrice(pid, 'food', this.trade) : GOODS.food.base * 1.5;
    return Math.max(3, Math.round(base * (p.kind === 'village' ? 0.5 : 1)));
  }
  foodInfo(pid) { const c = this.g.crew; return { price: this.foodPrice(pid), have: this.p.food, cap: c.foodCap(), perDay: c.foodPerDay(), days: c.foodDays() }; }
  // Докупить провизии на days суток (сколько влезет и на сколько хватит денег)
  buyFood(pid, days) {
    const g = this.g, c = g.crew, price = this.foodPrice(pid);
    const n = Math.min(Math.ceil(c.foodPerDay() * days), Math.floor(c.foodCap() - this.p.food + 1e-6), Math.floor(this.p.gold / price));
    if (!(n > 0)) return no(this.p.food > c.foodCap() - 1 ? 'Кладовые полны' : 'Не хватает денег');
    this.#pay(n * price); this.p.food += n; g.emit('crew');
    return { ok: true, n, gold: n * price };
  }
  repairCost(pid, s) {
    const c = s.cls, k = this.yardK(pid, 'repair');
    return Math.ceil(((1 - s.hull / s.stats.hull) * c.price * 0.13 + (1 - s.sails / s.stats.sails) * c.price * 0.05) * k);
  }
  repair(pid, s) {
    const c = this.repairCost(pid, s);
    if (c <= 0) return no('Корабль и так цел');
    if (this.p.gold >= c) { this.#pay(c); s.hull = s.stats.hull; s.sails = s.stats.sails; s.fire = 0; refreshShip(s); this.g.emit('repaired', s); return yes('Корабль как новый'); }
    if (this.p.gold < 5) return no('Не хватает денег');
    const f = this.p.gold / c; this.#pay(this.p.gold);
    s.hull += (s.stats.hull - s.hull) * f; s.sails += (s.stats.sails - s.sails) * f;
    this.g.emit('repaired', s);
    return yes('Починили, на сколько хватило денег');
  }
  repairAllCost(pid) { return this.g.squad.reduce((a, s) => a + this.repairCost(pid, s), 0); }
  repairAll(pid) {
    if (this.repairAllCost(pid) <= 0) return no('Эскадра в полном порядке');
    let any = false;
    for (const s of this.g.squad) if (this.repairCost(pid, s) > 0 && this.repair(pid, s).ok) any = true;
    return any ? yes(this.repairAllCost(pid) > 0 ? 'Починили, на сколько хватило денег' : 'Ремонт закончен') : no('Не хватает денег');
  }
  buyItem(id, n = 1) {
    const it = ITEMS[id], have = this.p.items[id] || 0;
    if (!it) return no('Такого в лавке нет');
    n = Math.min(Math.floor(n), it.max - have);
    if (!(n > 0)) return no('Больше не унести');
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
  // Особые снаряды: что продают здесь, почём и сколько влезет в погреба эскадры
  ammoList(pid) {
    const p = this.port(pid), sv = servicesOf(p), cap = this.g.ammoCap(), k = 1 - this.disc(pid, 'ammo');
    return AMMO_LIST.filter((id) => id !== 'round').map((id) => ({ id, a: AMMO[id], price: Math.max(1, Math.round(AMMO[id].price * k)), have: this.p.ammo[id] || 0, cap,
      locked: id === 'bomb' && !(sv.arsenal || p.shop >= 3) ? 'Бомбы снаряжают только в арсеналах и больших мастерских' : id === 'fire' && p.shop < 2 && !sv.black ? 'Нужна мастерская 2-го уровня' : null }));
  }
  buyAmmo(pid, id, n = 10) {
    const a = this.ammoList(pid).find((x) => x.id === id);
    if (!a || a.locked) return no(a ? a.locked : '');
    n = Math.min(Math.floor(n), a.cap - a.have, Math.floor(this.p.gold / a.price));
    if (!(n > 0)) return no(a.have >= a.cap ? 'Погреб полон' : 'Не хватает денег');
    this.#pay(a.price * n); this.p.ammo[id] = a.have + n; this.g.emit('items');
    return { ok: true, n, gold: a.price * n };
  }
  hasMats(m) { for (const k in m) if (this.#free(k) < m[k]) return false; return true; }

  // ————— Мастерская —————
  moduleCost(pid, s, id) {
    const m = MODULES[id], lv = s.mods[id] || 0;
    if (lv >= m.max) return null;
    const size = Math.max(1, Math.round(Math.pow(s.cls.L / 15, 1.5))), mats = {};
    for (const k in m.mats) mats[k] = Math.round(m.mats[k] * size * (1 + lv * 0.5));
    return { gold: r10(s.cls.price * m.cost[lv] * this.yardK(pid, m.cat)), mats, lv };
  }
  // Что мешает поставить улучшение в этой мастерской (null — ничего)
  moduleLock(pid, s, id) {
    const m = MODULES[id], lv = s.mods[id] || 0, shop = this.port(pid).shop || 0;
    if (lv >= m.max) return 'Лучше уже некуда';
    if (shop <= 0) return 'Здесь нет мастерской';
    if ((m.shop || 1) > shop) return `Нужна мастерская ${m.shop}-го уровня`;
    if (lv >= SHOP_MAX[shop]) return `Здешние мастера ставят только до ${SHOP_MAX[shop]}-го уровня`;
    return null;
  }
  // Недостающие материалы можно докупить на месте с наценкой
  matsPrice(mats) { let c = 0; for (const k in mats) { const miss = mats[k] - Math.max(0, this.#free(k)); if (miss > 0) c += Math.ceil(miss * GOODS[k].base * 1.8); } return c; }
  upgrade(pid, s, id) {
    const g = this.g, lock = this.moduleLock(pid, s, id);
    if (lock) return no(lock);
    const c = this.moduleCost(pid, s, id), extra = this.matsPrice(c.mats);
    if (!this.#pay(c.gold + extra)) return no('Не хватает денег');
    for (const k in c.mats) g.takeCargo(k, Math.min(c.mats[k], Math.max(0, this.#free(k))));
    s.mods[id] = (s.mods[id] || 0) + 1;
    restat(s, g.captainFxRaw);
    if (id === 'hull') s.hull = Math.min(s.stats.hull, s.hull + s.cls.hull * 0.11);
    g.addXp(60 * s.cls.tier); g.quests.storyEvent('upgrade'); g.emit('shipChanged', s);
    return yes(`${MODULES[id].name}: уровень ${s.mods[id]}`);
  }
  gunLock(pid, kind) {
    const shop = this.port(pid).shop || 0;
    if (shop <= 0) return 'Здесь нет мастерской';
    if (kind === 'bombard' && shop < 3 && !this.svc(pid).arsenal) return 'Бомбарды ставят только в больших мастерских';
    if (kind !== 'cannon' && shop < 2) return 'Нужна мастерская 2-го уровня';
    return null;
  }
  gunsCost(pid, s, kind, cal) {
    const worth = (gk, c) => s.cls.guns * 2 * CALIBERS[c].price * GUN_KINDS[gk].price;
    return Math.max(0, r10((worth(kind, cal) - worth(s.guns.kind, s.guns.cal) * 0.6) * this.yardK(pid, 'guns')));
  }
  setGuns(pid, s, kind, cal) {
    const lock = this.gunLock(pid, kind);
    if (lock) return no(lock);
    if (cal > s.cls.maxCal) return no('Такой калибр корпус не выдержит');
    if (kind === s.guns.kind && cal === s.guns.cal) return no('Эти орудия уже стоят');
    if (!this.#pay(this.gunsCost(pid, s, kind, cal))) return no('Не хватает денег');
    s.guns = { kind, cal }; restat(s, this.g.captainFxRaw); this.g.quests.storyEvent('upgrade'); this.g.emit('shipChanged', s);
    return yes(`${GUN_KINDS[kind].name}, ${cal} фунтов`);
  }
  paint(s, what, id) {
    const list = what === 'sail' ? SAIL_COLORS : HULL_COLORS, c = list.find((x) => x.id === id);
    if (!c || !s) return no('Такой краски нет');
    if (!this.#pay(c.price)) return no('Не хватает денег');
    if (what === 'sail') s.sailColor = id; else s.hullColor = id;
    this.g.emit('shipChanged', s); return yes();
  }
  figureCost(pid, s) { return r50(figurePrice(s.cls) * this.yardK(pid)); }
  setFigure(pid, s, id) {
    if ((this.port(pid).shop || 0) < 2) return no('Резчики по дереву есть только в мастерских 2-го уровня');
    if (!FIGURES[id] || s.figure === id) return no('Эта фигура уже на форштевне');
    if (!this.#pay(this.figureCost(pid, s))) return no('Не хватает денег');
    s.figure = id; this.g.refreshCaptain(); this.g.emit('shipChanged', s);
    return yes(`На форштевне теперь ${FIGURES[id].name.toLowerCase()}`);
  }
  // Арсенал: порох и ядра для всей эскадры
  techList(pid) {
    const k = 1 - this.rank(pid).discount;
    return TECH_LIST.map((id) => { const t = TECH[id], lv = this.p.tech[id] || 0; return { id, t, lv, cost: lv < t.max ? r50(t.cost[lv] * k) : null }; });
  }
  buyTech(pid, id) {
    if (!this.svc(pid).arsenal) return no('Здесь нет арсенала');
    const t = this.techList(pid).find((x) => x.id === id);
    if (!t || t.cost == null) return no('Лучше уже некуда');
    if (!this.#pay(t.cost)) return no('Не хватает денег');
    this.p.tech[id] = t.lv + 1; this.g.refreshCaptain(); this.g.emit('items');
    return yes(`${t.t.name}: ступень ${t.lv + 1}`);
  }

  // ————— Верфь —————
  // Верфи строят только корабли своей державы; вольный город — любые до своего класса
  yardStock(pid) {
    const p = this.port(pid), r = this.p.rep[p.nation] ?? 0;
    return SHIP_LIST.filter((c) => c.tier <= p.yard && (p.yardAll || builtBy(c, p.nation)))
      .map((c) => { const needRep = c.rep ?? (c.tier >= 5 ? 20 : -100); return { cls: c, price: Math.round((c.price * this.yardK(pid, 'ships')) / 100) * 100, needRep, locked: r < needRep }; });
  }
  shipValue(s) {
    let v = s.cls.price * 0.5;
    for (const m in s.mods) for (let i = 0; i < s.mods[m]; i++) v += s.cls.price * MODULES[m].cost[i] * 0.35;
    v += s.cls.guns * 2 * CALIBERS[s.guns.cal].price * GUN_KINDS[s.guns.kind].price * 0.3;
    if (s.figure) v += figurePrice(s.cls) * 0.3;
    return r10(v * (0.35 + 0.65 * (s.hull / s.stats.hull)));
  }
  // mode: 'trade' — в обмен на флагман, 'squad' — в эскадру, 'dock' — в док
  buyShip(pid, clsId, mode, name) {
    const g = this.g, o = this.yardStock(pid).find((x) => x.cls.id === clsId);
    if (!o || o.locked) return no('Верфь не продаст вам такой корабль');
    const old = g.player, credit = mode === 'trade' ? this.shipValue(old) : 0;
    if (mode === 'squad' && g.squad.length >= g.squadMax) return no(`В эскадре не больше ${g.squadMax} кораблей`);
    const sizes = CALIBER_LIST.filter((c) => c <= o.cls.maxCal), cal = sizes[Math.max(0, sizes.length - 2)];
    const s = createShip(clsId, { nation: this.p.nation, role: 'player', name: name || this.#freshName(), guns: { kind: 'cannon', cal }, crewCount: 1, capFx: g.captainFxRaw });
    if (mode === 'trade') {
      const need = g.squad.reduce((a, x) => a + x.cargoUsed, 0), cap = g.squad.reduce((a, x) => a + x.stats.cargo, 0) - old.stats.cargo + s.stats.cargo;
      if (need > cap) return no('Груз не поместится в новый трюм. Сначала продайте лишнее');
    }
    if (this.p.gold + credit < o.price) return no('Не хватает денег');
    g.addGold(credit - o.price);
    if (mode === 'dock') { s.crew = Math.min(Math.ceil(s.stats.crewMin), 10); this.p.docked.push(serializeShip(s)); return yes(`«${s.name}» ждёт вас в доке`); }
    if (mode === 'trade') {
      const cargo = { ...old.cargo };
      s.crew = Math.min(s.stats.crew, Math.max(old.crew, Math.ceil(s.stats.crewMin)));
      if (name || old.name !== 'Старая калоша') s.name = name || old.name;
      s.sailColor = old.sailColor; s.ammo = old.ammo;
      g.replaceShip(old, s);
      for (const k in cargo) g.loadCargo(k, cargo[k]);
    } else { s.crew = Math.ceil(s.stats.crewMin); g.crew.recruits(s.crew); g.addToSquad(s); }
    g.quests.recheck(); g.refreshCaptain();
    // Новый корабль приходит с перегонной командой: подсказываем, что людей надо добрать
    const thin = s.crew < s.stats.crewOpt ? `. На борту ${Math.round(s.crew)} из ${s.stats.crewOpt} нужных моряков: доберите людей в таверне` : '';
    return yes(`«${s.name}» — ваш. ${o.cls.name}, класс ${o.cls.tier}${thin}`);
  }
  #freshName() {
    const g = this.g, all = SHIP_NAMES[this.p.nation], used = new Set([...g.squad.map((s) => s.name), ...this.p.docked.map((d) => d.name)]), free = all.filter((n) => !used.has(n));
    return g.rng.pick(free.length ? free : all);
  }
  #canSpare(s) {
    const g = this.g;
    if (g.squad.length < 2) return 'Нельзя остаться без корабля';
    const rest = g.squad.filter((x) => x !== s).reduce((a, x) => a + x.stats.cargo - x.cargoUsed, 0);
    return rest < s.cargoUsed ? 'Остальным не увезти его груз' : null;
  }
  sellShip(s) {
    const g = this.g, why = this.#canSpare(s);
    if (why) return no(why);
    const v = this.shipValue(s), cargo = { ...s.cargo }, men = Math.round(s.crew);
    g.removeFromSquad(s); for (const k in cargo) g.loadCargo(k, cargo[k]);
    this.#berth(men);
    g.addGold(v); g.refreshCaptain(); return yes(`Продан за ${v}`);
  }
  toDock(s) {
    const g = this.g, why = this.#canSpare(s);
    if (why) return no(why);
    const cargo = { ...s.cargo }; s.cargo = {};
    this.p.docked.push(serializeShip(s)); g.removeFromSquad(s);
    for (const k in cargo) g.loadCargo(k, cargo[k]);
    g.refreshCaptain();
    return yes(`«${s.name}» поставлен в док`);
  }
  fromDock(i) {
    const g = this.g;
    if (g.squad.length >= g.squadMax) return no(`В эскадре не больше ${g.squadMax} кораблей`);
    if (!this.p.docked[i]) return no('В доке нет такого корабля');
    const s = deserializeShip(this.p.docked[i], g.captainFxRaw); this.p.docked.splice(i, 1);
    g.addToSquad(s); g.quests.recheck(); g.refreshCaptain(); return yes(`«${s.name}» снова в строю`);
  }
  // Люди с проданного корабля расходятся по остальным, кому хватит места
  #berth(n) { for (const s of this.g.squad) { const k = Math.min(n, Math.floor(s.stats.crew - s.crew)); if (k > 0) { s.crew += k; n -= k; refreshShip(s); } } }
  // Перевести матросов между кораблями эскадры
  moveCrew(from, to, n) {
    n = Math.min(Math.floor(n), Math.round(from.crew) - 1, Math.floor(to.stats.crew - to.crew));
    if (!(n > 0)) return no(from.crew <= 1 ? 'Некого переводить' : 'В кубриках нет мест');
    from.crew -= n; to.crew += n; refreshShip(from); refreshShip(to); this.g.emit('crew');
    return { ok: true, n };
  }

  // ————— Таверна —————
  tavern(pid) {
    const g = this.g, p = this.port(pid);
    return this.#state(pid, 'tav', () => {
      const rng = g.rng, sv = servicesOf(p), off = [], small = p.kind === 'village' || p.kind === 'cove';
      const n = sv.academy ? 4 : p.kind === 'capital' || p.kind === 'free' ? 3 : small ? 1 : 2, roles = rng.shuffle([...OFFICER_LIST]);
      for (let i = 0; i < n; i++) {
        const lv = rng.weighted([[1, 6], [2, 2 + g.threatTier()], [3, g.profile.level >= 7 ? 2.2 : 0]]) + (sv.academy && rng.chance(0.6) ? 1 : 0);
        off.push(g.crew.genOfficer(rng, { role: roles[i % roles.length], level: lv }));
      }
      const many = this.disc(pid, 'crew') > 0 && !small ? 2 : 1;
      return { officers: off, crew: Math.round(rng.int(18, 40) * (p.kind === 'capital' ? 3 : small ? 1 : 2) * many), map: rng.chance(0.55) ? { cost: 300 + g.threatTier() * 240 } : null, rumor: true, sailor: rng.int(14, 24), feast: false, school: false, dice: 0 };
    });
  }
  crewPrice(pid) { return Math.max(3, Math.round(this.tavern(pid).sailor * (1 - this.rank(pid).discount) * (1 - this.disc(pid, 'crew')))); }
  hireCrew(pid, s, n) {
    const t = this.tavern(pid), pr = this.crewPrice(pid);
    n = Math.min(Math.floor(n), Math.floor(s.stats.crew - s.crew), t.crew, Math.floor(this.p.gold / pr));
    if (!(n > 0)) return no(s.crew >= s.stats.crew - 0.5 ? 'Кубрики полны' : t.crew <= 0 ? 'Желающих больше нет' : 'Не хватает денег');
    this.#pay(n * pr); s.crew = Math.round(s.crew) + n; t.crew -= n; refreshShip(s); this.g.crew.recruits(n); this.g.refreshCaptain(); this.g.emit('crew');
    return { ok: true, n, gold: n * pr };
  }
  hireOfficer(pid, i) {
    const t = this.tavern(pid), o = t.officers[i];
    if (!o) return no('');
    if (this.p.officers.length >= MAX_OFFICERS) return no(`Больше ${MAX_OFFICERS} офицеров на флоте не уживутся`);
    if (this.p.gold < o.cost) return no('Не хватает денег');
    const r = this.g.crew.hire(o);
    if (!r.ok) return r;
    this.#pay(o.cost); t.officers.splice(i, 1);
    this.g.quests.storyEvent('officer');
    return yes(`${o.name} теперь в вашей команде`);
  }
  buyMap(pid) {
    const t = this.tavern(pid), g = this.g;
    if (!t.map) return no('');
    if (g.profile.maps.length >= 3) return no('Сначала разберитесь с теми картами, что есть');
    if (this.p.gold < t.map.cost) return no('Не хватает денег');
    if (!g.addTreasureMap()) return no('Старик путается в показаниях. Приходите позже');
    this.#pay(t.map.cost); t.map = null; return yes('Крестик на карте указывает остров');
  }
  // Слух: открывает неизвестный порт или рассказывает о ценах
  rumor(pid) {
    const t = this.tavern(pid), g = this.g, p = this.port(pid);
    if (!t.rumor) return no('Сегодня больше никто не разговорчив');
    if (!this.#pay(40)) return no('Кружка стоит 40');
    t.rumor = false;
    const hid = g.world.ports.filter((q) => !g.profile.known[q.id]).sort((a, b) => dist(a.x, a.z, p.x, p.z) - dist(b.x, b.z, p.x, p.z));
    if (hid.length && g.rng.chance(0.65)) { g.discover(hid[0].id, true); return yes(`«${hid[0].name}? Знаю, ходил туда». ${hid[0].hidden ? 'Бухта' : 'Порт'} теперь на вашей карте.`); }
    const q = g.rng.pick(g.world.ports.filter((x) => x.id !== pid && !x.hidden)); g.eco.remember(q.id, g.day);
    g.discover(q.id, true);
    return yes(q.need.length ? `Моряк припомнил цены в порту ${q.name}: там нужны ${q.need.map((x) => GOODS[x].name.toLowerCase()).join(', ')}.` : `Моряк долго рассказывает про ${q.name}. Цены записаны в журнал.`);
  }
  feast(pid) { return this.g.crew.feast(this.tavern(pid)); }
  drillSchool(pid) { return this.svc(pid).drill ? this.g.crew.drillSchool(this.tavern(pid)) : no('Здесь нет школы'); }
  diceMax() { return Math.max(0, Math.min(this.p.gold, 200 + 150 * this.p.level)); }
  // Кости: две против двух, при равенстве забирает заведение
  dice(pid, stake) {
    const g = this.g, t = this.tavern(pid), rng = g.rng;
    stake = Math.min(Math.floor(stake), this.diceMax());
    if (t.dice >= 6) return no('Игроки расходятся: на сегодня хватит');
    if (!(stake > 0)) return no('Не на что играть');
    const you = [rng.int(1, 6), rng.int(1, 6)], house = [rng.int(1, 6), rng.int(1, 6)], win = you[0] + you[1] > house[0] + house[1];
    t.dice++; g.addGold(win ? stake : -stake);
    return { ok: true, you, house, win, gold: win ? stake : -stake };
  }

  // ————— Губернатор —————
  pardonCost(nation) { return r50(Math.max(0, -5 - this.p.rep[nation]) * 75 * (1 + this.p.level * 0.25)); }
  pardon(nation) {
    const c = this.pardonCost(nation);
    if (c <= 0) return no('К вам и так нет претензий');
    if (!this.#pay(c)) return no('Не хватает денег');
    this.p.rep[nation] = -5; this.g.emit('rep', nation, 0); return yes(`${NATIONS[nation].name} закрывает глаза на прошлое`);
  }
  bribeCost(pid) { return r50(250 + (HOSTILE_REP - (this.p.rep[this.port(pid).nation] ?? 0)) * 18 + this.p.level * 60); }
  // Взятка коменданту: разовый заход во враждебный порт
  bribeEntry(pid) {
    if (!this.#pay(this.bribeCost(pid))) return no('Не хватает денег');
    this.g.enterPort(this.port(pid)); return yes();
  }
  letterCost() { return r50(600 + 350 * this.p.level); }
  licenseCost() { return r50(250 + 120 * this.p.level); }
  governor(pid) {
    const g = this.g, n = this.port(pid).nation, rep = this.p.rep[n] ?? 0, crown = CROWNS.includes(n);
    const foes = crown ? CROWNS.filter((c) => c !== n && g.atWar(c, n)) : [];
    return { nation: n, rep, rank: rankFor(rep), next: RANKS.find((r) => r.rep > rep) || null, pardon: this.pardonCost(n), tariff: this.tariff(pid),
      letters: foes.map((f) => ({ foe: f, cost: this.letterCost(), until: this.p.letters[f] || 0, active: g.hasLetter(f), locked: f === this.p.nation ? 'Против своего флага патент не дают' : rep < 15 ? 'Патент доверяют только друзьям короны' : null })),
      license: crown ? { cost: this.licenseCost(), until: this.p.license[n] || 0, active: g.hasLicense(n) } : null };
  }
  // Каперский патент: корабли державы foe становятся законной добычей
  buyLetter(pid, foe) {
    const o = this.governor(pid).letters.find((x) => x.foe === foe);
    if (!o) return no('Такого патента здесь не выдают');
    if (o.locked) return no(o.locked);
    if (!this.#pay(o.cost)) return no('Не хватает денег');
    this.p.letters[foe] = Math.max(this.g.day, o.until) + LETTER_DAYS;
    return yes(`Патент против ${NATIONS[foe].gen} действует ${LETTER_DAYS} дней`);
  }
  buyLicense(pid) {
    const gv = this.governor(pid), n = gv.nation;
    if (!gv.license) return no('Здесь лицензий не выдают');
    if (!this.#pay(gv.license.cost)) return no('Не хватает денег');
    this.p.license[n] = Math.max(this.g.day, gv.license.until) + LETTER_DAYS;
    return yes(`Пошлины ${NATIONS[n].gen} с вас не берут ${LETTER_DAYS} дней`);
  }

  // ————— Банк —————
  bankRate(pid) { return 0.0015 * (1 + 2 * this.disc(pid, 'bank')); }
  depositMax() { return 20000 + 15000 * this.p.level; }
  loanMax() { return 2000 + 1500 * this.p.level; }
  bank(pid) { const p = this.p; return { deposit: p.deposit ? Math.floor(p.deposit.sum) : 0, depositMax: this.depositMax(), rate: this.bankRate(pid), loan: p.loan, loanMax: this.loanMax() }; }
  deposit(pid, n) {
    const have = this.p.deposit ? this.p.deposit.sum : 0;
    n = Math.min(Math.floor(n), this.p.gold, Math.floor(this.depositMax() - have));
    if (!(n > 0)) return no(have >= this.depositMax() - 1 ? 'Банк не берёт на хранение больше' : 'Нечего класть');
    this.#pay(n); this.p.deposit = { sum: have + n, rate: this.bankRate(pid) };
    return yes(`На счёте ${Math.floor(have + n)}`);
  }
  withdraw(pid, n) {
    const d = this.p.deposit; n = Math.min(Math.floor(n), d ? Math.floor(d.sum) : 0);
    if (!(n > 0)) return no('На счёте пусто');
    d.sum -= n; this.g.addGold(n); if (d.sum < 1) this.p.deposit = null;
    return yes(`Выдано ${n}`);
  }
  takeLoan(pid, n) {
    if (this.p.loan) return no('Сначала верните прежний заём');
    n = clamp(Math.floor(n), 0, this.loanMax());
    if (!(n >= 100)) return no('Меньше сотни банк не ссужает');
    this.p.loan = { sum: Math.round(n * 1.2), due: this.g.day + 30 }; this.g.addGold(n);
    return yes(`Вернуть ${Math.round(n * 1.2)} за 30 дней`);
  }
  repayLoan() {
    const l = this.p.loan;
    if (!l) return no('Вы ничего не должны');
    const n = Math.min(l.sum, this.p.gold);
    if (!(n > 0)) return no('Не хватает денег');
    this.#pay(n); l.sum -= n; if (l.sum <= 0) this.p.loan = null;
    return yes(this.p.loan ? `Осталось вернуть ${l.sum}` : 'Долг погашен');
  }

  // ————— Прочие заведения —————
  train(pid, id) { return this.svc(pid).academy ? this.g.crew.train(id) : no('Здесь нет академии'); }
  hospital(pid) { return this.svc(pid).hospital ? this.g.crew.hospital() : no('Здесь нет госпиталя'); }
  blessCost() { return 150; }
  bless(pid) { return this.svc(pid).chapel ? this.g.crew.bless(this.blessCost()) : no('Здесь нет часовни'); }
  chartsCost() { return 400; }
  // Лоции: ближайшие неизвестные гавани и берега вокруг них
  buyCharts(pid) {
    const g = this.g, p = this.port(pid);
    if (!this.svc(pid).charts) return no('Здесь не торгуют картами');
    const un = g.world.ports.filter((q) => !this.p.known[q.id]).sort((a, b) => dist(a.x, a.z, p.x, p.z) - dist(b.x, b.z, p.x, p.z)).slice(0, 3);
    if (!un.length && !this.p.explored.includes('0')) return no('Ваши карты полнее монастырских');
    if (!this.#pay(this.chartsCost())) return no('Не хватает денег');
    for (const q of un) { g.discover(q.id, true); g.reveal(q.dockX, q.dockZ, 260); }
    if (!un.length) g.reveal(0, 0, 4000);
    return yes(un.length ? `На карту нанесены: ${un.map((q) => q.name).join(', ')}` : 'Монахи дорисовали на вашей карте все берега');
  }
  exchangeCost() { return 150; }
  // Биржа: свежие цены во всех известных портах
  exchange(pid) {
    const g = this.g;
    if (!this.svc(pid).exchange) return no('Здесь нет биржи');
    if (!this.#pay(this.exchangeCost())) return no('Не хватает денег');
    for (const q of g.world.ports) if (this.p.known[q.id]) g.eco.remember(q.id, g.day);
    return yes('Сегодняшние цены во всех известных портах записаны в журнал');
  }
  // Чёрный рынок в пиратских гаванях (в бухтах контрабанда лежит прямо на прилавке)
  black(pid) {
    const p = this.port(pid);
    if (!servicesOf(p).black || portGoods(p).includes('contraband')) return null;
    return this.#state(pid, 'blk', () => ({ stock: this.g.rng.int(20, 45), buy: Math.round(GOODS.contraband.base * 0.9), sell: Math.round(GOODS.contraband.base * 0.8) }));
  }
  blackBuy(pid, n) {
    const g = this.g, b = this.black(pid);
    if (!b) return no('');
    n = Math.min(Math.floor(n), b.stock, Math.floor(g.squadFree()), Math.floor(this.p.gold / b.buy));
    if (!(n > 0)) return no(b.stock <= 0 ? 'Товар разобрали' : g.squadFree() < 1 ? 'Трюм полон' : 'Не хватает денег');
    const had = this.#free('contraband');
    this.#pay(n * b.buy); b.stock -= n;
    this.p.costs.contraband = ((this.p.costs.contraband || 0) * had + n * b.buy) / (had + n);
    g.loadCargo('contraband', n);
    return { ok: true, n, gold: n * b.buy };
  }
  blackSell(pid, n) {
    const g = this.g, b = this.black(pid);
    if (!b) return no('');
    n = Math.min(Math.floor(n), this.#free('contraband'));
    if (!(n > 0)) return no('Продавать нечего');
    const v = n * b.sell;
    this.#profit(v - (this.p.costs.contraband || 0) * n);
    g.takeCargo('contraband', n); g.addGold(v); b.stock += n;
    if (g.cargoCount('contraband') <= 0) delete this.p.costs.contraband;
    return { ok: true, n, gold: v };
  }
  // Скупщик в колониях берёт контрабанду втридорога, но понемногу
  fence(pid) { return this.svc(pid).fence ? this.#state(pid, 'fen', () => ({ left: 40, sold: 0 })) : null; }
  fencePrice(pid, i = 0) { const f = this.fence(pid); return Math.round(GOODS.contraband.base * 2 * Math.max(0.5, 1 - 0.012 * (f.sold + i))); }
  fenceSell(pid, n) {
    const g = this.g, f = this.fence(pid);
    if (!f) return no('');
    const have = this.#free('contraband');
    n = Math.min(Math.floor(n), have, f.left);
    if (!(n > 0)) return no(have <= 0 ? 'Продавать нечего' : 'Скупщик больше не берёт: загляните через неделю');
    let v = 0; for (let i = 0; i < n; i++) v += this.fencePrice(pid, i);
    this.#profit(v - (this.p.costs.contraband || 0) * n);
    g.takeCargo('contraband', n); g.addGold(v); f.left -= n; f.sold += n;
    this.p.stats.smuggled = (this.p.stats.smuggled || 0) + n;
    if (g.cargoCount('contraband') <= 0) delete this.p.costs.contraband;
    return { ok: true, n, gold: v };
  }

  // ————— Фактории —————
  factory(pid) { return this.p.factories[pid] || null; }
  factoryCost(pid) {
    const own = this.port(pid).own, f = this.factory(pid), k = 1 - this.g.captain.factoryCost;
    if (!own) return null; // свои фактории открывают только в вольных торговых поселениях
    return !f ? r50(own.cost * k) : f.lvl >= 3 ? null : r50(own.cost * (f.lvl === 1 ? 1.4 : 2.4) * k);
  }
  // Единиц товара в сутки
  factoryRate(pid) { const own = this.port(pid).own, f = this.factory(pid); return own.rate * FACTORY_RATE * [0, 1, 2, 3.4][f ? f.lvl : 1] * (1 + this.g.captain.factory); }
  factoryCap(pid) { const own = this.port(pid).own, f = this.factory(pid); return Math.round(own.rate * [0, 4, 8, 14][f ? f.lvl : 1]); }
  factoryBuy(pid) {
    const c = this.factoryCost(pid), g = this.g;
    if (!this.port(pid).own) return no('Здесь нет места под факторию');
    if (c == null) return no('Фактория уже на пределе');
    if (!this.#pay(c)) return no('Не хватает денег');
    const f = (this.p.factories[pid] ||= { lvl: 0, stock: 0 });
    f.lvl++; g.addXp(Math.round(c * 0.03)); g.emit('factory', pid);
    return yes(f.lvl === 1 ? 'Фактория открыта. Товар будет копиться на складе, пока вы в море' : `Фактория расширена до уровня ${f.lvl}`);
  }
  factoryCollect(pid) {
    const f = this.factory(pid), own = this.port(pid).own, n = clamp(Math.floor(f ? f.stock : 0), 0, Math.floor(this.g.squadFree()));
    if (!(n > 0)) return no(f && f.stock >= 1 ? 'Трюм полон' : 'Склад пока пуст');
    const had = this.#free(own.good);
    f.stock -= n; this.p.costs[own.good] = ((this.p.costs[own.good] || 0) * had) / (had + n);
    this.g.loadCargo(own.good, n); return { ok: true, n };
  }
  factoriesStep(dd) {
    for (const pid in this.p.factories) { const f = this.p.factories[pid]; if (!this.port(pid) || !this.port(pid).own) continue; f.stock = Math.min(this.factoryCap(pid), f.stock + this.factoryRate(pid) * dd); }
  }
}
