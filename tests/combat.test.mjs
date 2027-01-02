import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGame, run, arena, foe, quiet } from './helpers.mjs';
import { createShip } from '../src/sim/ship.js';
import { initBody } from '../src/sim/physics.js';
import { Boarding } from '../src/sim/boarding.js';
import { RNG } from '../src/core/rng.js';
import { AMMO, AMMO_LIST, GUN_KINDS } from '../src/data/ships.js';

// Каждая дуэль — со своим зерном: иначе все залпы в серии были бы копиями одного
let duels = 0;
function duel({ me = 'brig', cls = 'brig', guns, ...o } = {}) { const g = makeGame({ rng: 1 + duels++ * 31 }), s = arena(g, { me, guns }); const f = foe(g, cls, o); return { g, s, f }; }
const volley = (o, ammo) => { const { g, f } = duel(o); g.selectTarget(f); if (ammo) { g.profile.ammo[ammo] = 50; g.setAmmo(ammo); } const h = [f.hull, f.sails, f.crew]; const r = g.fire({ tight: 0.4 }); run(g, 5); return { r, hull: h[0] - f.hull, sails: h[1] - f.sails, crew: h[2] - f.crew, fire: f.fire > 0 }; };
const avg = (o, a, n = 5) => { const t = { hull: 0, sails: 0, crew: 0, fire: 0 }; for (let i = 0; i < n; i++) { const v = volley(o, a); for (const k in t) t[k] += v[k] / n; } return t; };

test('залп попадает, а каждый из шести снарядов делает своё дело', () => {
  const round = avg({}), chain = avg({}, 'chain'), grape = avg({ d: 30 }, 'grape'), r30 = avg({ d: 30 }), dbl = avg({ d: 30 }, 'double'), bomb = avg({}, 'bomb');
  assert.ok(round.hull > 40, `ядра ${round.hull}`); assert.ok(chain.sails > round.sails * 1.5, `книппели ${chain.sails} / ${round.sails}`); assert.ok(chain.hull < round.hull); assert.ok(grape.crew > r30.crew * 1.5, `картечь ${grape.crew} / ${r30.crew}`);
  assert.ok(dbl.hull > r30.hull * 1.25, `двойные ${dbl.hull} / ${r30.hull}`); assert.ok(bomb.hull > round.hull * 1.05, `бомбы ${bomb.hull} / ${round.hull}`);
  let fires = 0; for (let i = 0; i < 12; i++) if (volley({ d: 40 }, 'fire').fire) fires++; assert.ok(fires >= 2, `брандскугели подожгли ${fires} из 12`);
  assert.equal(AMMO_LIST.length, 6); for (const id of AMMO_LIST) assert.ok(AMMO[id].name && AMMO[id].desc, id);
});
test('двойные ядра не летят далеко, кулеврины бьют дальше карронад', () => {
  const { g, f } = duel({ d: 120 }); g.selectTarget(f); g.profile.ammo.double = 20; g.setAmmo('double'); assert.equal(g.fire({}), 'far'); g.setAmmo('round'); assert.equal(g.fire({}), 'fired');
  const reach = (kind) => { const o = duel({ guns: { kind, cal: 12 }, d: 150 }); o.g.selectTarget(o.f); return o.g.fire({}); };
  assert.equal(reach('culverin'), 'fired'); assert.equal(reach('carronade'), 'far'); for (const k in GUN_KINDS) assert.ok(GUN_KINDS[k].desc, k);
});
test('огонь отклоняется вне сектора, вне дальности и на перезарядке', () => {
  let o = duel({ ang: -Math.PI / 2 }); o.g.selectTarget(o.f); assert.equal(o.g.fire({}), 'arc'); o = duel({ d: 210 }); o.g.selectTarget(o.f); assert.equal(o.g.fire({}), 'far'); o = duel(); o.g.selectTarget(o.f); assert.equal(o.g.fire({}), 'fired'); assert.equal(o.g.fire({}), 'reload');
});
test('мирную цель надо подтвердить, и это портит отношения', () => { const { g, f } = duel({ nation: 'france' }); g.selectTarget(f); const r0 = g.profile.rep.france; assert.equal(g.fire({}), 'peaceful'); assert.equal(g.fire({ force: true }), 'fired'); run(g, 5); assert.ok(g.profile.rep.france < r0); });
test('особые снаряды кончаются и меняются на ядра', () => { const { g, s, f } = duel(); g.selectTarget(f); g.profile.ammo.chain = 1; g.setAmmo('chain'); g.fire({}); run(g, 12); g.fire({}); run(g, 0.5); assert.ok((g.profile.ammo.chain || 0) >= 0); assert.equal(s.ammo, 'round'); });
test('потопленный враг даёт опыт и обломки, корабль исчезает', () => { const { g, f } = duel({ cls: 'sloop', role: 'pirate' }); g.selectTarget(f); f.hull = 1; const x0 = g.profile.xp; let sunk = 0; g.on('sunk', () => sunk++); g.fire({ tight: 0.4 }); run(g, 30); assert.equal(sunk, 1); assert.ok(g.profile.xp > x0 || g.profile.level > 1); assert.ok(!g.ships.includes(f)); assert.equal(g.profile.stats.sunk, 1); assert.ok(g.floats.some((x) => x.type === 'loot') || g.profile.gold > 0); });
test('броня режет урон по корпусу, усиленные паруса — по парусам', () => {
  const hit = (mods, ammo) => { let t = 0; for (let i = 0; i < 6; i++) { const { g, f } = duel({ mods }); g.selectTarget(f); if (ammo) { g.profile.ammo[ammo] = 50; g.setAmmo(ammo); } const h = ammo === 'chain' ? f.sails : f.hull; g.fire({ tight: 0.3 }); run(g, 5); t += h - (ammo === 'chain' ? f.sails : f.hull); } return t / 6; };
  const bare = hit({}), arm = hit({ armor: 3 }); assert.ok(arm < bare * 0.95, `броня ${arm} / ${bare}`);
});
test('вертлюжные пушки сами косят команду тех, кто подошёл вплотную', () => {
  const { g, s, f } = duel({ d: 26 }); const c0 = f.crew; run(g, 12); assert.equal(f.crew, c0, 'без вертлюгов никто не стреляет');
  s.mods.swivels = 3; g.refreshCaptain(); assert.ok(s.stats.swivel > 0); let shots = 0; g.on('swivel', () => shots++); run(g, 14); assert.ok(shots > 1, `выстрелов ${shots}`); assert.ok(f.crew < c0, 'команда цела');
});
test('бомба рвётся и задевает соседа, бомбардирский кеч лучше всех ломает форты', () => {
  const g = makeGame(), s = arena(g, { me: 'brig' }), a = foe(g, 'sloop', { d: 60 }), b = foe(g, 'sloop', { d: 60, ang: 0.16 }); void b;
  let booms = 0; g.on('explosion', () => booms++); g.selectTarget(a); g.profile.ammo.bomb = 40; g.setAmmo('bomb'); g.fire({ tight: 0.3 }); run(g, 5); assert.ok(booms > 0, 'бомбы не рвутся'); void s;
  const dmg = (cls, ammo) => { const q = makeGame(); arena(q, { me: cls }); const f = q.forts[0], h = f.hp; q.hitFort(f, { x: f.x, y: f.y, z: f.z, dmg: 30, ammo, owner: q.player }); return h - f.hp; };
  assert.ok(dmg('brig', 'bomb') > dmg('brig', 'round') * 1.5); assert.ok(dmg('ketch', 'bomb') > dmg('brig', 'bomb') * 1.4); assert.ok(dmg('brig', 'grape') < dmg('brig', 'round') * 0.3);
});
test('гибель флагмана без эскадры — разгром: игрок жив, в порту, часть золота потеряна', () => {
  const { g } = duel(); let d = null; g.on('defeat', (x) => { d = x; }); g.profile.gold = 1000; g.loadCargo('rum', 5); g.player.hull = 1; g.sinkShip(g.player, null); run(g, 12);
  assert.ok(d, 'нет события разгрома'); assert.equal(g.mode, 'map'); assert.equal(g.player.state, 'ok'); assert.ok(g.player.hull > 0); assert.ok(g.profile.gold > 0 && g.profile.gold < 1000); assert.equal(g.cargoCount('rum'), 0); assert.equal(g.map.fleet.at, d.port.id); assert.equal(g.profile.stats.defeats, 1);
});
test('если есть эскадра, гибель флагмана передаёт штурвал', () => { const { g } = duel(); const s2 = createShip('sloop', { nation: 'england', role: 'player', capFx: g.captainFxRaw, crewCount: 20 }); g.addToSquad(s2); initBody(s2, g.player.x + 40, g.player.z, 0); const p = g.player; let d = 0; g.on('defeat', () => d++); g.sinkShip(p, null); run(g, 10); assert.equal(d, 0); assert.equal(g.player, s2); assert.equal(g.squad.length, 1); });
test('разгром эскадры называет погибшие корабли: игрок знает, что осталось', () => {
  const { g } = duel(); const s2 = createShip('sloop', { nation: 'england', role: 'player', capFx: g.captainFxRaw, crewCount: 20 }); g.addToSquad(s2); initBody(s2, g.player.x + 40, g.player.z, 0);
  const first = g.player; let d = null; g.on('defeat', (x) => { d = x; }); g.sinkShip(first, null); run(g, 2); assert.equal(g.player, s2); g.sinkShip(s2, null); run(g, 12);
  assert.ok(d, 'нет события разгрома'); assert.deepEqual(d.lostShips, [first.name]); assert.equal(d.ship, s2.name); assert.equal(g.squad.length, 1); assert.equal(g.player, s2);
});
test('абордаж всегда кончается, верный ответ выгоднее случайного', () => {
  const beat = { rush: 'guard', shoot: 'rush', guard: 'shoot' }; const rate = (smart) => { let w = 0; for (let i = 0; i < 300; i++) { const rng = new RNG(i + 1), me = createShip('brig', { nation: 'england', crewCount: 60 }), fo = createShip('brig', { nation: 'pirates', crewCount: 60 }); const b = new Boarding(rng, me, fo, {}); let n = 0; while (!b.done && n++ < 60) b.play(smart ? beat[b.hint] : ['rush', 'shoot', 'guard'][(i + n) % 3]); assert.ok(b.done, 'бесконечный бой'); assert.ok(b.a.crew >= 0 && b.b.crew >= 0); if (b.done === 'win') w++; } return w / 300; };
  const s = rate(true), r = rate(false); assert.ok(s > r + 0.2, `умный ${s}, случайный ${r}`); assert.ok(r > 0.25 && r < 0.7, `случайный ${r}`); assert.ok(s < 0.995, `умный ${s}`);
});
test('абордаж из боя: сдавшийся корабль отдаёт груз, приз продаётся, в эскадру берётся', () => {
  const { g, f } = duel({ cls: 'sloop', role: 'pirate', d: 11 }); f.cargo = { rum: 12 }; f.gold = 300; g.surrender(f, g.player); assert.equal(f.state, 'surrendered'); assert.equal(g.boardable(), f);
  const r = g.startBoarding(f); assert.ok(r.loot, 'сдавшегося не надо брать с боем'); const gold = g.profile.gold; g.takeLoot(r.loot, { rum: 12 }, 'squad'); assert.equal(g.cargoCount('rum'), 12); assert.ok(g.profile.gold >= gold + 300); assert.equal(g.squad.length, 2); assert.equal(g.profile.stats.captured, 1); assert.ok(g.squad[1].squad && g.squad[1].nation === 'england');
});
test('разбитый корабль эскадры выходит из боя, а целый дерётся', () => {
  const mk = (hull) => { const { g, f } = duel({ cls: 'brig' }); const a = createShip('brig', { nation: 'england', role: 'player', capFx: g.captainFxRaw, crewCount: 90, guns: { kind: 'cannon', cal: 12 } }); g.addToSquad(a); a.hull = a.stats.hull * hull;
    initBody(a, f.x - 90 * Math.cos(f.yaw), f.z + 90 * Math.sin(f.yaw), f.yaw); const said = []; g.on('toast', (m) => said.push(m)); g.selectTarget(f); const d0 = Math.hypot(a.x - f.x, a.z - f.z); run(g, 25); return { d0, d: Math.hypot(a.x - f.x, a.z - f.z), a, said }; };
  const hurt = mk(0.2), fit = mk(1);
  assert.ok(hurt.d > hurt.d0 + 40, `разбитый не отошёл: ${Math.round(hurt.d0)} → ${Math.round(hurt.d)}`); assert.ok(hurt.said.some((m) => /выходит из боя/.test(m)), 'игроку не сказали');
  assert.ok(fit.d < fit.d0 + 40, `целый ушёл от врага: ${Math.round(fit.d0)} → ${Math.round(fit.d)}`); assert.ok(!fit.said.some((m) => /выходит из боя/.test(m)));
});
test('эскадра в строю отстреливается сама', () => {
  const { g, f } = duel({ cls: 'brig' }); const a = createShip('brig', { nation: 'england', role: 'player', capFx: g.captainFxRaw, crewCount: 90, guns: { kind: 'cannon', cal: 12 } }); g.addToSquad(a); g.squadHold = true;
  initBody(a, f.x - 50 * Math.cos(f.yaw), f.z + 50 * Math.sin(f.yaw), f.yaw); let n = 0; g.on('muzzle', (x, y, z, m) => { if (m.s === a) n++; }); g.selectTarget(null); run(g, 12); assert.ok(n > 0, 'молчит');
});
test('ИИ: пират атакует, купец бежит и уходит из боя, патруль держит дистанцию', () => {
  const g = makeGame(); arena(g, { me: 'brig' }); g.battle.locked = false;
  const p = foe(g, 'sloop', { role: 'pirate', ai: 'hunt', d: 150, crew: 0.8, skill: 0.6 }); p.ai.target = g.player; let shots = 0; g.on('muzzle', (x, y, z, m) => { if (m.s === p) shots++; }); run(g, 50); assert.ok(shots > 0, 'пират не стреляет');
  const q = makeGame(); arena(q, { me: 'frigate' }); q.battle.locked = false; const m = foe(q, 'flute', { nation: 'france', role: 'merchant', ai: 'route', d: 120 }); m.mad = true; let esc = 0; q.on('escaped', () => esc++); const d0 = Math.hypot(m.x - q.player.x, m.z - q.player.z);
  run(q, 60); const d1 = Math.hypot(m.x - q.player.x, m.z - q.player.z); assert.ok(esc > 0 || d1 > d0 + 60, `купец не уходит: ${d0.toFixed(0)} → ${d1.toFixed(0)}`);
});
test('форт можно подавить и порт разграбить', () => { const g = makeGame(); quiet(g); const f = g.forts.find((x) => g.world.portById[x.port].nation === 'spain'), port = g.world.portById[f.port]; g.profile.rep.spain = -60; f.hp = 1; g.hitFort(f, { x: f.x, y: f.y, z: f.z, dmg: 50, ammo: 'round', owner: g.player }); assert.ok(f.hp <= 0); assert.equal(g.portStatus(port), 'raid'); const r = g.raidPort(port); assert.ok(r.gold > 0); assert.equal(g.portStatus(port), 'closed'); });

test('шальное ядро по мирному кораблю прощают с предупреждением, прицельный огонь и повторные попадания — нет', () => {
  const g = makeGame(); arena(g, { me: 'brig' }); const says = []; g.on('toast', (t) => says.push(t));
  const ally = foe(g, 'sloop', { nation: 'england', role: 'patrol', d: 80 }), bad = foe(g, 'sloop', { d: 120, ang: 0.6 }); g.selectTarget(bad);
  assert.equal(g.hostile(g.player, ally), false); const rep = g.profile.rep.england;
  g.combat.damage(ally, ally.stats.hull * 0.03, 0, 0, g.player);
  assert.equal(g.hostile(g.player, ally), false, 'одно шальное ядро сделало союзника врагом'); assert.equal(g.profile.rep.england, rep); assert.ok(says.some((t) => /Шальное ядро/.test(t)), 'игрока не предупредили');
  g.combat.damage(ally, ally.stats.hull * 0.03, 0, 0, g.player); assert.equal(g.hostile(g.player, ally), false); assert.equal(says.filter((t) => /Шальное ядро/.test(t)).length, 1, 'предупреждение повторяется');
  g.combat.damage(ally, ally.stats.hull * 0.04, 0, 0, g.player); assert.equal(g.hostile(g.player, ally), true, 'третье попадание должно считаться нападением'); assert.ok(g.profile.rep.england < rep);
  // Картечь по людям тоже в счёт: выкосить чужую команду «нечаянно» не выйдет
  const k = makeGame(); arena(k, { me: 'brig' }); const a3 = foe(k, 'sloop', { nation: 'england', role: 'patrol', d: 80 }), b3 = foe(k, 'sloop', { d: 120, ang: 0.6 }); k.selectTarget(b3);
  k.combat.damage(a3, 0, 0, a3.stats.crew * 0.05, k.player); assert.equal(k.hostile(k.player, a3), false); k.combat.damage(a3, 0, 0, a3.stats.crew * 0.06, k.player); assert.equal(k.hostile(k.player, a3), true, 'картечь по мирному сошла с рук');
  // Прицельный огонь не прощают с первого ядра
  const h = makeGame(); arena(h, { me: 'brig' }); const a2 = foe(h, 'sloop', { nation: 'england', role: 'patrol', d: 80 }); h.selectTarget(a2); h.combat.damage(a2, 5, 0, 0, h.player); assert.equal(h.hostile(h.player, a2), true);
});
test('перелёт по мирному форту прощают, обстрел — нет', () => {
  const g = makeGame(); quiet(g); const f = g.forts.find((x) => x.nation === 'england'), p = g.world.portById[f.port]; g.enterBattle(p.dockX, p.dockZ, { kind: 'attack', spread: 0 }); const rep = g.profile.rep.england, says = []; g.on('toast', (t) => says.push(t));
  const ball = (dmg) => g.hitFort(f, { x: f.x, y: f.y, z: f.z, dmg, ammo: 'round', owner: g.player });
  ball(f.hpMax * 0.01); assert.equal(g.fortHostile(f), false, 'один перелёт поссорил с фортом'); assert.equal(g.profile.rep.england, rep); assert.ok(says.some((t) => /Ядро легло в форт/.test(t)));
  for (let i = 0; i < 8; i++) ball(f.hpMax * 0.02); assert.equal(g.fortHostile(f), true, 'обстрел форта сошёл с рук'); assert.ok(g.profile.rep.england < rep);
});
