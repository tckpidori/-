import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGame } from './helpers.mjs';
import { PORTS, servicesOf } from '../src/data/ports.js';
import { GOOD_LIST, GOODS } from '../src/data/goods.js';
import { SHIPS } from '../src/data/ships.js';
import { MODULE_LIST, MODULES } from '../src/data/upgrades.js';

const rich = (gold = 9e5) => { const g = makeGame(); g.profile.gold = gold; return g; };
test('покупка и немедленная продажа в одном порту всегда убыточна, даже с максимумом скидок', () => {
  const g = rich(), e = g.eco;
  for (const trade of [0, 0.05, 0.09, 0.12]) for (const p of PORTS) for (const good of Object.keys(e.ports[p.id].stock)) for (const n of [1, 5, 30]) {
    if (e.ports[p.id].stock[good] < n) continue; const c = e.buyCost(p.id, good, n, trade); e.take(p.id, good, n); const s = e.sellGain(p.id, good, n, trade); e.put(p.id, good, n); assert.ok(s <= c, `${p.id}/${good}×${n}: ${c} → ${s}`); assert.ok(c > 0 && s > 0);
  }
});
test('между портами есть выгодные рейсы, но не безумные', () => {
  const g = rich(); let best = 0, ok = 0;
  for (const a of PORTS) { let b0 = 0; for (const b of PORTS) if (a !== b) for (const good of Object.keys(g.eco.ports[a.id].stock)) if (g.eco.ports[b.id].stock[good] != null) { const c = g.eco.buyCost(a.id, good, 30), v = g.eco.sellGain(b.id, good, 30); b0 = Math.max(b0, v / c - 1); } best = Math.max(best, b0); if (b0 > 0.2) ok++; }
  assert.ok(ok >= PORTS.length * 0.9, `выгодных портов ${ok}`); assert.ok(best < 4.5, `наценка ${best}`);
});
test('покупка ограничена золотом, складом и трюмом', () => {
  const g = rich(120), p = g.world.ports[0].id; for (const r of g.port.market(p)) { const n = g.port.maxBuy(p, r.good); assert.ok(n >= 0 && n <= r.stock && n <= g.squadFree()); assert.ok(g.eco.buyCost(p, r.good, n, g.port.trade) <= 120 || n === 0); assert.equal(g.port.buy(p, r.good, n + 500).ok === true && g.profile.gold < 0, false); }
  assert.ok(g.profile.gold >= 0);
});
test('корабль нельзя перепродать с прибылью, модули тоже', () => {
  const g = rich(), p = PORTS.find((x) => x.yard >= 6 && x.nation === 'england').id; g.profile.rep.england = 100;
  for (const cls of ['sloop', 'brig', 'frigate']) { const g0 = g.profile.gold, r = g.port.buyShip(p, cls, 'squad'); assert.ok(r.ok, `${cls}: ${r.msg}`); const s = g.squad[g.squad.length - 1]; for (const m of MODULE_LIST.slice(0, 4)) assert.ok(g.port.upgrade(p, s, m).ok, m); g.port.sellShip(s); assert.ok(g.profile.gold < g0, `${cls}: +${g.profile.gold - g0}`); }
});
test('каждый модуль растёт до предела и меняет корабль', () => {
  const g = rich(9e7), p = PORTS.find((x) => x.yard >= 6 && x.nation === 'england').id; g.profile.rep.england = 100; assert.ok(g.port.buyShip(p, 'frigate', 'trade').ok); const s = g.player;
  for (const m of MODULE_LIST) { const before = JSON.stringify(s.stats); let n = 0; while (g.port.moduleCost(p, s, m)) { const r = g.port.upgrade(p, s, m); assert.ok(r.ok, `${m}: ${r.msg}`); if (++n > 9) break; } assert.equal(n, MODULES[m].max, m); if (m !== 'chasers') assert.notEqual(JSON.stringify(s.stats), before, `${m} ничего не меняет`); }
});
test('фактория копит товар, склад ограничен, забирается в трюм', () => {
  const g = rich(), f = PORTS.find((p) => p.own); assert.ok(g.port.factoryBuy(f.id).ok); const d0 = g.profile.factories[f.id].stock; for (let i = 0; i < 40; i++) g.advanceDay ? g.advanceDay() : g.eco.step(1); const st = g.profile.factories[f.id]; assert.ok(st.stock >= d0 && st.stock <= g.port.factoryCap(f.id) + 1e-6); st.stock = 12; const r = g.port.factoryCollect(f.id); assert.ok(r.ok && r.n > 0); assert.equal(g.cargoCount(f.own.good), r.n);
});
test('во всех портах известные услуги и товары', () => {
  for (const p of PORTS) { const s = servicesOf(p); assert.ok(typeof s.workshop === 'boolean' || s.workshop === undefined || s.workshop); for (const x of [...p.prod, ...p.need]) assert.ok(GOODS[x], x); } assert.equal(GOOD_LIST.length, 16); assert.ok(Object.values(SHIPS).every((c) => c.price > 0));
});
test('на каждый товар родного порта есть известный покупатель', () => {
  for (const nation of ['england', 'france', 'spain', 'holland']) {
    const g = makeGame({ nation }), h = g.world.portById[g.profile.home];
    for (const good of h.prod) assert.ok(g.buyersOf(good, h.dockX, h.dockZ, h.id).length, `${nation}: некому продать ${good}`);
  }
});
test('тонущий корабль не может спрятаться в порту', () => {
  const g = makeGame(), h = g.world.portById[g.profile.home]; g.player.x = h.dockX; g.player.z = h.dockZ;
  assert.equal(g.dockable(), h); g.player.state = 'sinking'; assert.equal(g.dockable(), null);
});
