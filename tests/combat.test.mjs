import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGame, run, calm, openSpot } from './helpers.mjs';
import { createShip } from '../src/sim/ship.js';
import { initBody } from '../src/sim/physics.js';
import { makeAI } from '../src/sim/ai.js';
import { Boarding } from '../src/sim/boarding.js';
import { RNG } from '../src/core/rng.js';

function duel({ me = 'brig', foe = 'brig', nation = 'pirates', d = 55, ang = 0, yaw = 0 } = {}) {
  const g = makeGame(); calm(g); g.env.step = () => Object.assign(g.env, { windDir: 0, wind: 0.8, wx: 0, wz: 1, storm: 0, fog: 0 }); g.env.step(0);
  const s = createShip(me, { nation: 'england', role: 'player', capFx: g.captainFxRaw, crewCount: 999 }); g.replaceShip(g.player, s);
  const at = openSpot(g, 220);
  initBody(s, at.x, at.z, 0); s.heading = 0; const a = Math.PI / 2 + ang;
  const f = g.spawn(foe, { nation, role: nation === 'pirates' ? 'dummy' : 'merchant', x: at.x + Math.sin(a) * d, z: at.z + Math.cos(a) * d, yaw, crew: 0.8 }, makeAI('idle')); return { g, s, f };
}
const volley = (o, ammo) => { const { g, f } = duel(o); g.selectTarget(f); if (ammo) { g.profile.ammo[ammo] = 50; g.setAmmo(ammo); } const h = [f.hull, f.sails, f.crew]; const r = g.fire({ tight: 0.4 }); run(g, 5); return { r, hull: h[0] - f.hull, sails: h[1] - f.sails, crew: h[2] - f.crew }; };
const avg = (o, a) => { let t = { hull: 0, sails: 0, crew: 0 }; for (let i = 0; i < 5; i++) { const v = volley(o, a); for (const k in t) t[k] += v[k] / 5; } return t; };

test('залп попадает, а каждый снаряд делает своё дело', () => {
  const round = avg({}), chain = avg({}, 'chain'), grape = avg({ d: 30 }, 'grape'), r30 = avg({ d: 30 });
  assert.ok(round.hull > 40, `ядра ${round.hull}`); assert.ok(chain.sails > round.sails * 1.5, `книппели ${chain.sails} / ${round.sails}`); assert.ok(chain.hull < round.hull); assert.ok(grape.crew > r30.crew * 1.5, `картечь ${grape.crew} / ${r30.crew}`);
});
test('огонь отклоняется вне сектора, вне дальности и на перезарядке', () => {
  let o = duel({ ang: -Math.PI / 2 }); o.g.selectTarget(o.f); assert.equal(o.g.fire({}), 'arc'); o = duel({ d: 210 }); o.g.selectTarget(o.f); assert.equal(o.g.fire({}), 'far'); o = duel(); o.g.selectTarget(o.f); assert.equal(o.g.fire({}), 'fired'); assert.equal(o.g.fire({}), 'reload');
});
test('мирную цель надо подтвердить, и это портит отношения', () => { const { g, f } = duel({ nation: 'france' }); g.selectTarget(f); const r0 = g.profile.rep.france; assert.equal(g.fire({}), 'peaceful'); assert.equal(g.fire({ force: true }), 'fired'); run(g, 5); assert.ok(g.profile.rep.france < r0); });
test('особые снаряды кончаются и меняются на ядра', () => { const { g, s, f } = duel(); g.selectTarget(f); g.profile.ammo.chain = 1; g.setAmmo('chain'); g.fire({}); run(g, 12); g.fire({}); run(g, 0.5); assert.ok((g.profile.ammo.chain || 0) >= 0); assert.equal(s.ammo, 'round'); });
test('потопленный враг даёт опыт и обломки, корабль исчезает', () => { const { g, f } = duel({ foe: 'sloop' }); f.role = 'pirate'; g.selectTarget(f); f.hull = 1; const x0 = g.profile.xp; let sunk = 0; g.on('sunk', () => sunk++); g.fire({ tight: 0.4 }); run(g, 30); assert.equal(sunk, 1); assert.ok(g.profile.xp > x0 || g.profile.level > 1); assert.ok(!g.ships.includes(f)); assert.equal(g.profile.stats.sunk, 1); });
test('гибель игрока возвращает его в порт живым', () => { const { g } = duel(); let d = null; g.on('defeat', (x) => { d = x; }); g.profile.gold = 1000; g.player.hull = 1; g.sinkShip(g.player, null); run(g, 12); assert.ok(d); assert.equal(g.player.state, 'ok'); assert.ok(g.player.hull > 0); assert.ok(g.profile.gold > 0 && g.profile.gold < 1000); });
test('если есть эскадра, гибель флагмана передаёт штурвал', () => { const { g } = duel(); const s2 = createShip('sloop', { nation: 'england', role: 'player', capFx: g.captainFxRaw, crewCount: 20 }); s2.squad = true; g.addToSquad(s2); initBody(s2, g.player.x + 40, g.player.z, 0); const p = g.player; let d = 0; g.on('defeat', () => d++); g.sinkShip(p, null); run(g, 10); assert.equal(d, 0); assert.equal(g.player, s2); });
test('абордаж всегда кончается, верный ответ выгоднее случайного', () => {
  const beat = { rush: 'guard', shoot: 'rush', guard: 'shoot' }; const rate = (smart) => { let w = 0; for (let i = 0; i < 300; i++) { const rng = new RNG(i + 1), me = createShip('brig', { nation: 'england', crewCount: 60 }), fo = createShip('brig', { nation: 'pirates', crewCount: 60 }); const b = new Boarding(rng, me, fo, {}); let n = 0; while (!b.done && n++ < 60) b.play(smart ? beat[b.hint] : ['rush', 'shoot', 'guard'][(i + n) % 3]); assert.ok(b.done, 'бесконечный бой'); assert.ok(b.a.crew >= 0 && b.b.crew >= 0); if (b.done === 'win') w++; } return w / 300; };
  const s = rate(true), r = rate(false); assert.ok(s > r + 0.2, `умный ${s}, случайный ${r}`); assert.ok(r > 0.25 && r < 0.7, `случайный ${r}`); assert.ok(s < 0.995, `умный ${s}`);
});
test('форт можно подавить и порт разграбить', () => { const g = makeGame(); calm(g); const f = g.forts[0], port = g.world.portById[f.port]; g.profile.rep[port.nation] = -60; f.hp = 1; g.hitFort(f, { x: f.x, y: f.y, z: f.z, dmg: 50, ammo: 'round', owner: g.player }); assert.ok(f.hp <= 0); for (const q of g.forts) if (q.port === f.port) { q.hp = 0; q.downUntil = g.now + 1.5; } assert.equal(g.portStatus(port), 'raid'); const r = g.raidPort(port); assert.ok(r.gold > 0); assert.equal(g.portStatus(port), 'closed'); });
test('эскадра в строю отстреливается, а форт по приказу обстреливает', () => {
  const { g, s, f } = duel({ foe: 'brig' }); const a = createShip('brig', { nation: 'england', role: 'player', capFx: g.captainFxRaw, crewCount: 90, guns: { kind: 'cannon', cal: 12 } }); a.squad = true; g.addToSquad(a); g.squadHold = true;
  initBody(a, f.x - 50 * Math.cos(f.yaw), f.z + 50 * Math.sin(f.yaw), f.yaw); let n = 0; g.on('muzzle', (x, y, z, m) => { if (m.s === a) n++; }); g.selectTarget(null); run(g, 12); assert.ok(n > 0, 'молчит'); void s;
});
