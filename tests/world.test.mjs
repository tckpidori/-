import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGame } from './helpers.mjs';
import { dist } from '../src/core/math.js';
import { PORTS, servicesOf, KIND_NAMES } from '../src/data/ports.js';
import { SHIPS, SHIP_LIST, builtBy, polar, RIG_NAMES } from '../src/data/ships.js';
import { NATIONS, CROWNS, NATION_TRAITS } from '../src/data/nations.js';
import { GOODS } from '../src/data/goods.js';

test('до каждого порта можно дойти из любого другого', () => {
  const g = makeGame(), P = g.world.ports; let n = 0;
  for (const a of P) for (const b of P) { if (a === b) continue; const r = g.world.findPath(a.dockX, a.dockZ, b.dockX, b.dockZ); assert.ok(r && r.length, `${a.id} → ${b.id}`); const e = r[r.length - 1]; assert.ok(dist(e.x, e.z, b.dockX, b.dockZ) < 45, `${a.id} → ${b.id}: конец в стороне`); n++; }
  assert.equal(n, P.length * (P.length - 1));
});
test('причалы на глубокой воде, порты на суше', () => { const g = makeGame(); for (const p of g.world.ports) { assert.ok(g.world.depth(p.dockX, p.dockZ) > 3, `${p.id}: мелко ${g.world.depth(p.dockX, p.dockZ)}`); assert.ok(g.world.height(p.x, p.z) > -4, p.id); } });
test('мир одинаков при одинаковом зерне', () => { const a = makeGame().world, b = makeGame().world; assert.equal(a.islands.length, b.islands.length); assert.deepEqual(a.ports.map((p) => [p.x, p.z]), b.ports.map((p) => [p.x, p.z])); });
test('тридцать разных кораблей: у каждого верфь, цена и осмысленные числа', () => {
  assert.equal(SHIP_LIST.length, 30); const names = new Set(SHIP_LIST.map((c) => c.name)); assert.equal(names.size, 30);
  for (const c of SHIP_LIST) {
    assert.ok(c.tier >= 1 && c.tier <= 7 && c.price > 0 && c.hull > 0 && c.guns > 0 && c.cargo > 0 && c.crewMax > c.crewMin, c.id); assert.ok(RIG_NAMES[c.rig], `${c.id}: оснастка ${c.rig}`); assert.ok(c.desc && c.desc.length > 20, c.id);
    assert.ok(polar(c.rig, Math.PI) > polar(c.rig, 0.2), `${c.id}: поляра`);
    const yards = PORTS.filter((p) => p.yard >= c.tier && (p.yardAll || builtBy(c, p.nation))); assert.ok(yards.length, `${c.id}: негде купить`);
  }
  for (let t = 1; t <= 7; t++) assert.ok(SHIP_LIST.some((c) => c.tier === t), `нет кораблей класса ${t}`);
  for (const n of CROWNS) assert.ok(SHIP_LIST.filter((c) => builtBy(c, n)).length >= 12, `${n}: мало своих кораблей`);
});
test('порты: услуги, товары и державы согласованы', () => {
  assert.ok(PORTS.length >= 28);
  for (const p of PORTS) { const s = servicesOf(p); assert.ok(NATIONS[p.nation] && KIND_NAMES[p.kind], p.id); assert.ok(NATION_TRAITS[p.nation], `${p.id}: нет черт державы`); for (const x of [...p.prod, ...p.need]) assert.ok(GOODS[x], `${p.id}: ${x}`); assert.equal(typeof s.market, 'boolean'); assert.ok(p.desc, p.id); }
  for (const n of CROWNS) { assert.ok(PORTS.some((p) => p.nation === n && p.kind === 'capital'), n); assert.ok(PORTS.filter((p) => p.nation === n).length >= 3, n); }
  assert.ok(PORTS.some((p) => p.hidden)); assert.ok(PORTS.filter((p) => p.own).length >= 8);
});
test('встречные эскадры собраны из настоящих кораблей, пираты не сильнее игрока больше чем на класс', () => {
  for (const level of [1, 8, 20]) {
    const g = makeGame(); g.profile.level = level; const best = g.player.cls.tier;
    for (const kind of ['merchant', 'patrol', 'pirate', 'hunter', 'smuggler', 'fisher', 'convoy', 'invasion']) for (let i = 0; i < 60; i++) {
      const nation = kind === 'pirate' || kind === 'hunter' || kind === 'smuggler' ? 'pirates' : kind === 'convoy' ? 'spain' : g.rng.pick(CROWNS), list = g.map.fleetOf(kind, nation, g.threatTier());
      assert.ok(list.length >= 1 && list.length <= 4, kind); for (const e of list) { assert.ok(SHIPS[e.cls], `${kind}: ${e.cls}`); assert.ok(e.name && e.cap && e.hp === 1, kind); if (kind === 'pirate') assert.ok(SHIPS[e.cls].tier <= best + 1, `${e.cls} против ${g.player.cls.id}`); }
    }
  }
});
