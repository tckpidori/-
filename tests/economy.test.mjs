import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGame, quiet } from './helpers.mjs';
import { PORTS, servicesOf } from '../src/data/ports.js';
import { GOOD_LIST, GOODS } from '../src/data/goods.js';
import { SHIPS, builtBy, AMMO_LIST } from '../src/data/ships.js';
import { MODULE_LIST, MODULES, MODULE_CATS, SHOP_MAX, FIGURES, TECH_LIST, TECH } from '../src/data/upgrades.js';
import { NATION_TRAITS, CROWNS } from '../src/data/nations.js';

const rich = (gold = 9e5, o) => { const g = makeGame(o); quiet(g); g.profile.gold = gold; return g; };
const portOf = (f) => PORTS.find(f).id;

test('покупка и немедленная продажа в одном порту всегда убыточна, даже с максимумом скидок', () => {
  const g = rich(), e = g.eco;
  for (const trade of [0, 0.05, 0.09, 0.12]) for (const p of PORTS) for (const good of Object.keys(e.ports[p.id].stock)) for (const n of [1, 5, 30]) {
    if (e.ports[p.id].stock[good] < n) continue; const c = e.buyCost(p.id, good, n, trade); e.take(p.id, good, n); const s = e.sellGain(p.id, good, n, trade); e.put(p.id, good, n); assert.ok(s <= c, `${p.id}/${good}×${n}: ${c} → ${s}`); assert.ok(c > 0 && s > 0);
  }
});
test('между портами есть выгодные рейсы, но не безумные', () => {
  const g = rich(); let best = 0, ok = 0; const P = PORTS.filter((p) => Object.keys(g.eco.ports[p.id].stock).length > 2);
  for (const a of P) { let b0 = 0; for (const b of P) if (a !== b) for (const good of Object.keys(g.eco.ports[a.id].stock)) if (g.eco.ports[b.id].stock[good] != null && !GOODS[good].illegal) { const c = g.eco.buyCost(a.id, good, 30), v = g.eco.sellGain(b.id, good, 30); b0 = Math.max(b0, v / c - 1); } best = Math.max(best, b0); if (b0 > 0.2) ok++; }
  assert.ok(ok >= P.length * 0.9, `выгодных портов ${ok} из ${P.length}`); assert.ok(best < 4.5, `наценка ${best}`);
});
test('покупка ограничена золотом, складом и трюмом', () => {
  const g = rich(120), p = g.profile.home; for (const r of g.port.market(p)) { const n = g.port.maxBuy(p, r.good); assert.ok(n >= 0 && n <= r.stock && n <= g.squadFree()); assert.ok(g.eco.buyCost(p, r.good, n, g.port.trade) <= 120 || n === 0); g.port.buy(p, r.good, n + 500); assert.ok(g.profile.gold >= 0); }
});
test('пошлина: чужим дороже, своим дешевле, с лицензией и в вольном городе — ноль', () => {
  const g = rich(9e5, { nation: 'england' }), own = portOf((p) => p.nation === 'england' && p.kind === 'colony'), fr = portOf((p) => p.nation === 'france' && p.kind === 'colony'), sp = portOf((p) => p.nation === 'spain' && p.kind === 'colony');
  g.profile.wars = []; const t = (id) => g.port.tariff(id);
  assert.ok(t(own) > 0 && t(own) < t(fr), `своя ${t(own)}, чужая ${t(fr)}`); assert.ok(Math.abs(t(fr) - NATION_TRAITS.france.tariff) < 1e-9); assert.ok(t(sp) > t(fr), 'Испания берёт больше'); assert.equal(t('portofranco'), 0);
  g.profile.wars = ['england|france']; assert.ok(Math.abs(t(fr) - NATION_TRAITS.france.tariff * 2) < 1e-9, 'во время войны вдвое');
  const good = g.port.market(fr).sort((x, y) => y.sell - x.sell)[0].good; g.loadCargo(good, 10); const a = g.port.market(fr).find((r) => r.good === good).sell;
  assert.ok(g.port.buyLicense(fr).ok); assert.equal(t(fr), 0); const b = g.port.market(fr).find((r) => r.good === good).sell; assert.ok(b > a, `с лицензией ${b}, без ${a}`);
  const r = g.port.sell(fr, good, 10); assert.ok(r.ok && r.tax === 0);
});
test('корабль нельзя перепродать с прибылью, модули тоже', () => {
  const g = rich(), p = portOf((x) => x.kind === 'capital' && x.nation === 'england'); g.profile.rep.england = 100;
  for (const o of g.port.yardStock(p).filter((x) => !x.locked).slice(0, 8)) { const g0 = g.profile.gold, r = g.port.buyShip(p, o.cls.id, 'squad'); assert.ok(r.ok, `${o.cls.id}: ${r.msg}`); const s = g.squad[g.squad.length - 1]; for (const m of MODULE_LIST.slice(0, 4)) assert.ok(g.port.upgrade(p, s, m).ok, m); assert.ok(g.port.sellShip(s).ok); assert.ok(g.profile.gold < g0, `${o.cls.id}: +${g.profile.gold - g0}`); }
});
test('верфи строят только корабли своей державы, вольный город — любые до своего класса', () => {
  const g = rich(); for (const n of CROWNS) g.profile.rep[n] = 100;
  for (const p of PORTS.filter((x) => x.yard > 0)) { const list = g.port.yardStock(p.id); assert.ok(list.length > 0, `${p.id}: пустая верфь`); for (const o of list) { assert.ok(o.cls.tier <= p.yard, `${p.id}: ${o.cls.id}`); assert.ok(p.yardAll || builtBy(o.cls, p.nation), `${p.id}: чужой ${o.cls.id}`); } }
  const eng = g.port.yardStock(portOf((x) => x.kind === 'capital' && x.nation === 'england')).map((o) => o.cls.id), sp = g.port.yardStock(portOf((x) => x.kind === 'capital' && x.nation === 'spain')).map((o) => o.cls.id);
  assert.ok(eng.includes('cutter') && !sp.includes('cutter')); assert.ok(sp.includes('galleon') && !eng.includes('galleon'), 'галеоны строит Испания');
  const all = new Set(); for (const p of PORTS.filter((x) => x.yard > 0)) for (const o of g.port.yardStock(p.id)) all.add(o.cls.id); assert.equal(all.size, 30, `в продаже ${all.size} из 30`);
  g.profile.rep.england = 0; assert.ok(g.port.yardStock(portOf((x) => x.kind === 'capital' && x.nation === 'england')).some((o) => o.locked), 'большие корабли — только друзьям короны');
});
test('каждый из модулей растёт до предела в столичной мастерской и меняет корабль', () => {
  const g = rich(9e7), p = portOf((x) => x.kind === 'capital' && x.nation === 'england'); g.profile.rep.england = 100; assert.ok(g.port.buyShip(p, 'frigate', 'trade').ok); const s = g.player;
  assert.ok(MODULE_LIST.length >= 26, `модулей ${MODULE_LIST.length}`); for (const [cat] of MODULE_CATS) assert.ok(MODULE_LIST.filter((m) => MODULES[m].cat === cat).length >= 3, `раздел ${cat}`);
  for (const m of MODULE_LIST) { const before = JSON.stringify(s.stats); let n = 0; while (g.port.moduleCost(p, s, m)) { const r = g.port.upgrade(p, s, m); assert.ok(r.ok, `${m}: ${r.msg}`); if (++n > 9) break; } assert.equal(n, MODULES[m].max, m); assert.notEqual(JSON.stringify(s.stats), before, `${m} ничего не меняет`); assert.ok(MODULES[m].text && MODULES[m].name, m); }
});
test('мастерские: маленькая ставит только начальные уровни, сложное — только в больших', () => {
  const g = rich(9e7), small = PORTS.find((x) => x.shop === 1), s = g.player;
  assert.ok(small, 'нет мастерской 1-го уровня'); const hard = MODULE_LIST.find((m) => (MODULES[m].shop || 1) > 1), easy = MODULE_LIST.find((m) => !MODULES[m].shop && MODULES[m].max > SHOP_MAX[1]);
  assert.ok(!g.port.upgrade(small.id, s, hard).ok, `${hard} поставили в сарае`); for (let i = 0; i < SHOP_MAX[1]; i++) assert.ok(g.port.upgrade(small.id, s, easy).ok); const r = g.port.upgrade(small.id, s, easy); assert.ok(!r.ok && /уровн/.test(r.msg), r.msg);
  const none = PORTS.find((x) => !x.shop); assert.ok(!g.port.upgrade(none.id, s, easy).ok); assert.ok(g.port.gunLock(small.id, 'bombard')); assert.equal(g.port.gunLock(portOf((x) => x.kind === 'capital'), 'bombard'), null);
});
test('особенности портов дают скидки', () => {
  const g = rich(), s = g.player; g.profile.rep = Object.fromEntries(Object.keys(g.profile.rep).map((k) => [k, 0]));
  const hull = PORTS.find((p) => p.disc && p.disc.hull), plain = PORTS.find((p) => p.nation === hull.nation && p.shop >= hull.shop && !(p.disc && p.disc.hull) && p.kind !== 'capital') || PORTS.find((p) => p.shop >= 2 && !(p.disc && p.disc.hull));
  assert.ok(g.port.moduleCost(hull.id, s, 'hull').gold < g.port.moduleCost(plain.id, s, 'hull').gold, 'скидка на корпус'); assert.equal(g.port.moduleCost(hull.id, s, 'sails').gold, g.port.moduleCost(plain.id, s, 'sails').gold);
  const am = PORTS.find((p) => p.disc && p.disc.ammo), a0 = g.port.ammoList(plain.id).find((x) => x.id === 'chain').price, a1 = g.port.ammoList(am.id).find((x) => x.id === 'chain').price; assert.ok(a1 < a0, `книппели ${a1} / ${a0}`);
  const cr = PORTS.find((p) => p.disc && p.disc.crew && p.kind === 'colony'); g.eco.ports[cr.id].tav = null; assert.ok(g.port.crewPrice(cr.id) > 0);
});
test('снабжение: провизия, снаряды шести видов, бомбы только в арсеналах', () => {
  const g = rich(), cap = portOf((x) => x.kind === 'capital' && x.nation === 'england'), vil = PORTS.find((x) => x.kind === 'village'); g.profile.food = 0;
  const r = g.port.buyFood(cap, 10); assert.ok(r.ok && r.n > 0); assert.ok(g.crew.foodDays() >= 9.5, `дней ${g.crew.foodDays()}`); g.port.buyFood(cap, 999); assert.ok(g.profile.food <= g.crew.foodCap()); assert.ok(!g.port.buyFood(cap, 5).ok, 'кладовые не резиновые');
  assert.ok(g.port.foodPrice(vil.id) < g.port.foodPrice(cap), 'в деревне провизия дешевле');
  const list = g.port.ammoList(cap); assert.equal(list.length, AMMO_LIST.length - 1); for (const a of list) { assert.equal(a.locked, null, a.id); const q = g.port.buyAmmo(cap, a.id, 1000); assert.ok(q.ok, a.id); assert.equal(g.profile.ammo[a.id], g.ammoCap()); }
  const small = PORTS.find((x) => x.shop === 1 && !(x.svc || []).includes('arsenal') && !(x.svc || []).includes('black')); assert.ok(g.port.ammoList(small.id).find((a) => a.id === 'bomb').locked); g.profile.ammo.bomb = 0; assert.ok(!g.port.buyAmmo(small.id, 'bomb', 5).ok);
  const c0 = g.ammoCap(); g.player.mods.magazine = 2; g.refreshCaptain(); assert.equal(g.ammoCap(), c0 + 80);
});
test('ремонт на последние деньги честно говорит, что починили не всё', () => {
  const g = rich(40), pid = g.profile.home, s = g.player; s.hull = s.stats.hull * 0.3; const full = g.port.repairAllCost(pid); assert.ok(full > 40, 'ремонт слишком дёшев для проверки');
  const r = g.port.repairAll(pid); assert.ok(r.ok); assert.match(r.msg, /на сколько хватило/); assert.equal(g.profile.gold, 0); assert.ok(s.hull > s.stats.hull * 0.3 && s.hull < s.stats.hull); assert.equal(g.port.repairAll(pid).ok, false, 'без денег ремонт не идёт');
  g.profile.gold = 9e5; const r2 = g.port.repairAll(pid); assert.ok(r2.ok); assert.match(r2.msg, /Ремонт закончен/); assert.equal(Math.round(s.hull), Math.round(s.stats.hull));
});
test('арсенал: порох и ядра улучшают всю эскадру', () => {
  const g = rich(), p = portOf((x) => (x.svc || []).includes('arsenal')), none = portOf((x) => !(x.svc || []).includes('arsenal') && x.shop > 0); assert.ok(TECH_LIST.length >= 4);
  for (const id of TECH_LIST) { assert.ok(!g.port.buyTech(none, id).ok); const before = JSON.stringify([g.player.stats, g.captainFxRaw]); let n = 0; while (g.port.buyTech(p, id).ok) n++; assert.equal(n, TECH[id].max, id); assert.notEqual(JSON.stringify([g.player.stats, g.captainFxRaw]), before, `${id} ничего не меняет`); }
});
test('носовая фигура ставится в мастерской и меняет корабль', () => {
  const g = rich(), p = portOf((x) => x.shop >= 2), s = g.player;
  for (const id of Object.keys(FIGURES)) { const before = JSON.stringify([s.stats, g.captain]); assert.ok(g.port.setFigure(p, s, id).ok, id); assert.equal(s.figure, id); assert.notEqual(JSON.stringify([s.stats, g.captain]), before, `${id} ничего не меняет`); assert.ok(!g.port.setFigure(p, s, id).ok); }
  const d = JSON.parse(g.save()); assert.equal(d.squad[0].figure, s.figure);
});
test('фактория копит товар по дням, склад ограничен, забирается в трюм', () => {
  const g = rich(), f = PORTS.find((p) => p.own); assert.ok(g.port.factoryBuy(f.id).ok); assert.equal(g.profile.factories[f.id].stock, 0);
  g.port.factoriesStep(2); const one = g.profile.factories[f.id].stock; assert.ok(one > 0, 'за двое суток ничего не накопилось'); g.port.factoriesStep(400); const st = g.profile.factories[f.id]; assert.ok(Math.abs(st.stock - g.port.factoryCap(f.id)) < 1e-6);
  assert.ok(g.port.factoryBuy(f.id).ok); assert.ok(g.port.factoryRate(f.id) > one / 2 * 1.5, 'расширение не ускорило');
  st.stock = 12; const r = g.port.factoryCollect(f.id); assert.ok(r.ok && r.n > 0); assert.equal(g.cargoCount(f.own.good), r.n);
});
test('банк: вклад растёт, заём надо вернуть с процентом, просрочка дорожает', () => {
  const g = rich(10000), p = portOf((x) => (x.svc || []).includes('bank') && x.nation === 'england'), es = 'esteban';
  assert.ok(g.port.deposit(p, 5000).ok); assert.equal(g.profile.gold, 5000); const d0 = g.profile.deposit.sum; for (let i = 0; i < 20; i++) g.newDay(); assert.ok(g.profile.deposit.sum > d0 * 1.02, `вклад ${g.profile.deposit.sum}`);
  assert.ok(g.port.bankRate(es) > g.port.bankRate(p) * 1.5, 'в Сан-Эстебане процент выше');
  const w = g.port.withdraw(p, 1e9); assert.ok(w.ok); assert.equal(g.profile.deposit, null);
  const gold = g.profile.gold; assert.ok(g.port.takeLoan(p, 2000).ok); assert.equal(g.profile.gold, gold + 2000); assert.equal(g.profile.loan.sum, 2400); assert.ok(!g.port.takeLoan(p, 500).ok);
  const due = g.profile.loan.due; g.env.day = due + 3; g.newDay(); assert.ok(g.profile.loan.sum > 2400, 'просрочка бесплатна'); assert.ok(g.port.repayLoan().ok); assert.equal(g.profile.loan, null);
});
test('контрабанда: в бухте дёшево, у скупщика дорого, таможня отбирает, тайник прячет', () => {
  const g = rich(50000), cove = PORTS.find((p) => p.kind === 'cove'), fence = PORTS.find((p) => (p.svc || []).includes('fence') && CROWNS.includes(p.nation)), cap = g.world.portById[portOf((p) => p.kind === 'capital' && p.nation === 'spain')];
  assert.ok(g.port.market(cove.id).some((r) => r.good === 'contraband' && r.illegal), 'в бухте нет контрабанды'); const b = g.port.buy(cove.id, 'contraband', 20); assert.ok(b.ok && b.n === 20);
  assert.ok(!g.port.market(fence.id).some((r) => r.good === 'contraband'), 'контрабанда на обычном рынке'); const price = g.port.fencePrice(fence.id); assert.ok(price > b.gold / b.n * 1.5, `скупщик ${price}, закупка ${b.gold / b.n}`);
  const s = g.port.fenceSell(fence.id, 5); assert.ok(s.ok && s.n === 5 && s.gold > 0); assert.equal(g.profile.stats.smuggled, 5); assert.ok(g.port.fencePrice(fence.id) < price, 'цена не падает'); assert.equal(g.port.fence(fence.id).left, 35);
  assert.equal(g.contrabandSeen(), g.cargoCount('contraband')); g.player.mods.secret = 2; g.refreshCaptain(); assert.ok(g.hiddenCap() > 0 && g.contrabandSeen() < g.cargoCount('contraband'), 'тайник не работает');
  g.player.mods.secret = 0; g.refreshCaptain(); g.rng.chance = () => true; const n = g.cargoCount('contraband'), gold = g.profile.gold, rep = g.profile.rep.spain; let cu = null; g.on('port', (p, c) => { cu = c; }); g.enterPort(cap);
  assert.ok(cu && cu.found && cu.n === n, JSON.stringify(cu)); assert.equal(g.cargoCount('contraband'), 0); assert.ok(g.profile.gold < gold && g.profile.rep.spain < rep);
  const black = PORTS.find((p) => (p.svc || []).includes('black') && p.kind === 'pirate'); const bm = g.port.black(black.id); assert.ok(bm && bm.stock > 0); assert.ok(g.port.blackBuy(black.id, 3).ok); assert.ok(g.port.blackSell(black.id, 3).ok);
});
test('губернатор: помилование, каперский патент делает вражеские корабли законной добычей', () => {
  const g = rich(90000, { nation: 'england' }), p = portOf((x) => x.kind === 'capital' && x.nation === 'england'); g.profile.wars = ['england|spain']; g.profile.rep.england = 30;
  const gv = g.port.governor(p); assert.equal(gv.nation, 'england'); assert.ok(gv.letters.some((l) => l.foe === 'spain' && !l.locked)); assert.ok(g.port.buyLetter(p, 'spain').ok); assert.ok(g.hasLetter('spain')); assert.ok(!g.port.buyLetter(p, 'france').ok, 'патент без войны');
  const day = g.day; g.env.day = day + 31; assert.ok(!g.hasLetter('spain'), 'патент вечный'); g.env.day = day;
  g.profile.rep.france = -60; const c = g.port.pardonCost('france'); assert.ok(c > 0); assert.ok(g.port.pardon('france').ok); assert.equal(g.profile.rep.france, -5); g.profile.rep.england = 0; assert.ok(g.port.governor(p).letters.every((l) => l.locked), 'патент дают кому попало');
});
test('прочие заведения: биржа, лоции, кости, таверна', () => {
  const g = rich(50000), ex = portOf((x) => (x.svc || []).includes('exchange')), ch = portOf((x) => (x.svc || []).includes('charts')), dice = portOf((x) => (x.svc || []).includes('dice'));
  assert.ok(g.port.exchange(ex).ok); for (const id in g.profile.known) if (g.world.portById[id]) assert.ok(g.eco.ports[id].seen, id);
  const k0 = Object.keys(g.profile.known).length, e0 = [...g.profile.explored].filter((c) => c === '1').length; assert.ok(g.port.buyCharts(ch).ok); assert.ok(Object.keys(g.profile.known).length > k0); assert.ok([...g.profile.explored].filter((c) => c === '1').length > e0);
  let n = 0, sum = 0; for (let i = 0; i < 6; i++) { const r = g.port.dice(dice, 100); assert.ok(r.ok && r.you.length === 2); n++; sum += r.gold; } assert.ok(!g.port.dice(dice, 100).ok, 'играть можно без конца'); assert.ok(Math.abs(sum) <= 600 && n === 6);
  const t = g.port.tavern(g.profile.home); assert.ok(t.officers.length >= 2 && t.crew > 0); for (const o of t.officers) assert.ok(o.name && o.cost > 0 && o.role && o.trait, JSON.stringify(o)); assert.ok(g.port.rumor(g.profile.home).ok);
  const s = g.player, c0 = s.crew; s.crew = 6; assert.ok(g.port.hireCrew(g.profile.home, s, 5).ok); assert.equal(s.crew, 11); void c0;
});
test('во всех портах известные услуги и товары', () => {
  for (const p of PORTS) { const s = servicesOf(p); assert.equal(typeof s.market, 'boolean'); for (const x of [...p.prod, ...p.need]) assert.ok(GOODS[x], x); } assert.equal(GOOD_LIST.length, 17); assert.ok(Object.values(SHIPS).every((c) => c.price > 0));
});
test('на каждый товар родного порта есть известный покупатель', () => {
  for (const nation of ['england', 'france', 'spain', 'holland']) {
    const g = makeGame({ nation }), h = g.world.portById[g.profile.home];
    for (const good of h.prod) assert.ok(g.buyersOf(good, h.dockX, h.dockZ, h.id).length, `${nation}: некому продать ${good}`);
  }
});
