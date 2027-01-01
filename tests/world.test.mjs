import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGame } from './helpers.mjs';
import { dist } from '../src/core/math.js';
test('до каждого порта можно дойти из любого другого', () => {
  const g = makeGame(), P = g.world.ports; let n = 0;
  for (const a of P) for (const b of P) { if (a === b) continue; const r = g.world.findPath(a.dockX, a.dockZ, b.dockX, b.dockZ); assert.ok(r && r.length, `${a.id} → ${b.id}`); const e = r[r.length - 1]; assert.ok(dist(e.x, e.z, b.dockX, b.dockZ) < 45, `${a.id} → ${b.id}: конец в стороне`); n++; }
  assert.equal(n, P.length * (P.length - 1));
});
test('причалы на глубокой воде, порты на суше', () => { const g = makeGame(); for (const p of g.world.ports) { assert.ok(g.world.depth(p.dockX, p.dockZ) > 3, `${p.id}: мелко ${g.world.depth(p.dockX, p.dockZ)}`); assert.ok(g.world.height(p.x, p.z) > -4, p.id); } });
test('мир одинаков при одинаковом зерне', () => { const a = makeGame().world, b = makeGame().world; assert.equal(a.islands.length, b.islands.length); assert.deepEqual(a.ports.map((p) => [p.x, p.z]), b.ports.map((p) => [p.x, p.z])); });
test('бродячие пираты не сильнее лучшего корабля игрока больше чем на класс', () => {
  for (const level of [1, 8, 20]) { const g = makeGame(); g.profile.level = level; const seen = []; g.on('spawn', (s) => { if (s.nation === 'pirates' && s.role === 'pirate') seen.push(s); }); const add = g.spawn.bind(g); g.spawn = (...a) => { const s = add(...a); if (s && s.nation === 'pirates') seen.push(s); return s; }; for (let i = 0; i < 400; i++) { g.spawner.t = 0; g.spawner.step(0.1); for (const s of [...g.ships]) if (!s.squad) g.removeShip(s); } assert.ok(seen.length > 20); for (const s of seen) assert.ok(s.cls.tier <= g.player.cls.tier + 1, `${s.cls.id} против ${g.player.cls.id} на уровне ${level}`); }
});
