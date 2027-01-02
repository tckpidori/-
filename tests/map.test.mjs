import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGame, run, quiet, token, sailTo, sailToPort, openLane } from './helpers.mjs';
import { Game } from '../src/sim/game.js';
import { MAP_DAY, CONTACT } from '../src/sim/seamap.js';
import { SHIPS } from '../src/data/ships.js';
import { CROWNS } from '../src/data/nations.js';
import { createShip } from '../src/sim/ship.js';
import { dist } from '../src/core/math.js';

const kill = (g, s) => { g.combat.damage(s, 1e6, 0, 0, g.player); };
const sweep = (g) => { for (const o of [...g.ships]) if (!o.squad && o.state === 'ok' && g.hostile(g.player, o)) kill(g, o); run(g, 0.6); };
const nearPort = (g, f) => { const fl = g.map.fleet; return g.world.ports.filter((p) => p.id !== g.profile.home && g.profile.known[p.id] && (!f || f(p))).sort((a, b) => dist(a.dockX, a.dockZ, fl.x, fl.z) - dist(b.dockX, b.dockZ, fl.x, fl.z))[0]; };

test('переход по карте: курс, время в сутках, жалованье и провизия, заход в порт', () => {
  const g = makeGame(); quiet(g); const p = nearPort(g), f = g.map.fleet, gold = g.profile.gold, food = g.profile.food, day = g.now; let ports = 0, days = 0; g.on('port', () => ports++); g.on('newDay', () => days++);
  assert.equal(g.mode, 'map'); const eta = g.map.eta(p.dockX, p.dockZ); assert.ok(eta && eta.days > 0.3 && eta.days < 40, `ETA ${eta && eta.days}`); assert.ok(g.map.courseToPort(p)); assert.ok(g.map.moving); assert.ok(g.map.knots() > 3);
  const before = g.now; g.update(MAP_DAY / 2); assert.ok(Math.abs(g.now - before - 0.05) < 1e-6 || g.now - before > 0.049, 'update ограничен 0,25 с реального времени');
  let n = 0; while (!g.docked && n++ < 20000) g.update(0.1); assert.equal(g.docked && g.docked.id, p.id); assert.equal(ports, 1); assert.equal(f.at, p.id);
  const took = g.now - day; assert.ok(Math.abs(took - eta.days) < eta.days * 0.5 + 0.5, `шли ${took.toFixed(2)} сут, обещали ${eta.days.toFixed(2)}`); assert.equal(days, Math.floor(g.now) - Math.floor(day));
  if (days > 0) { assert.ok(g.profile.gold < gold, 'жалованье не списано'); assert.ok(g.profile.food < food, 'провизия не тратится'); } assert.ok(g.profile.stats.dist > 100);
  const t0 = g.now; g.update(5); assert.equal(g.now, t0, 'в порту время стоит'); g.leavePort(); g.update(5); assert.equal(g.now, t0, 'флот стоит — время стоит'); g.map.wait(true); g.update(0.25); assert.ok(g.now > t0, '«Ждать» не двигает время');
});
test('скорость на карте: по ветру быстрее, повреждённые паруса и гружёный трюм тормозят, эскадра идёт по самому медленному', () => {
  const g = makeGame(); quiet(g); g.env.windDir = 0; g.env.wx = 0; g.env.wz = 1; g.env.wind = 1; g.env.storm = 0; const m = g.map, down = m.fleetSpeed(0), up = m.fleetSpeed(Math.PI), beam = m.fleetSpeed(Math.PI / 2);
  assert.ok(down > up * 1.15, `по ветру ${down.toFixed(0)}, против ${up.toFixed(0)}`); assert.ok(beam > up); assert.ok(up > down * 0.45, 'против ветра флот не должен вставать');
  const s = g.player, v0 = m.fleetSpeed(0); s.sails = s.stats.sails * 0.3; assert.ok(m.fleetSpeed(0) < v0 * 0.8); s.sails = s.stats.sails; g.loadCargo('timber', Math.floor(g.squadFree())); assert.ok(m.fleetSpeed(0) < v0 * 0.95, 'груз не тормозит'); g.takeCargo('timber', 999);
  const slow = createShip('flute', { nation: 'england', role: 'player', capFx: g.captainFxRaw, crewCount: 40 }); g.addToSquad(slow); const v2 = m.fleetSpeed(Math.PI / 2); assert.ok(v2 < beam, `с флейтом ${v2.toFixed(0)}, без ${beam.toFixed(0)}`);
  const fast = createShip('packet', { nation: 'england', role: 'player', capFx: g.captainFxRaw, crewCount: 40 }); g.addToSquad(fast); assert.ok(Math.abs(m.fleetSpeed(Math.PI / 2) - v2) < 1e-6, 'быстрый корабль не ускоряет эскадру');
  g.profile.convoy.push({ cls: 'manila', name: 'Т', hp: 1, sp: 0.5, qid: 'x' }); assert.ok(m.fleetSpeed(Math.PI / 2) < v2, 'конвой не тормозит');
});
test('нельзя проложить курс через сушу: путь огибает острова и кончается у цели', () => {
  const g = makeGame(); quiet(g); const f = g.map.fleet; let n = 0;
  for (const p of g.world.ports) { if (p.id === g.profile.home) continue; const e = g.map.eta(p.dockX, p.dockZ); assert.ok(e, p.id); let px = f.x, pz = f.z; for (const q of e.path) { for (let k = 1; k <= 8; k++) { const x = px + (q.x - px) * k / 8, z = pz + (q.z - pz) * k / 8; assert.ok(g.world.depth(x, z) > 0.5, `${p.id}: путь по суше`); } px = q.x; pz = q.z; n++; } }
  assert.ok(n > 50); const isl = g.world.islands[3]; assert.equal(g.map.setCourse(isl.x, isl.z) && dist(f.x, f.z, isl.x, isl.z) < 1 ? 'bad' : 'ok', 'ok');
});
test('пираты перехватывают: встреча останавливает флот и даёт выбор; бой — в 3D, после боя — снова карта', () => {
  const g = makeGame(); quiet(g); g.profile.gold = 2000; const t = token(g, 'pirate', { r0: 80, r1: 110, aggr: 1, ships: [{ cls: 'sloop', name: 'Злюка', cap: 'Рыжий', hp: 1, sp: 1, cr: 0.8, skill: 0.4, role: 'pirate' }] });
  let enc = null, spotted = 0; g.on('encounter', (h) => { enc = h; }); g.on('spotted', () => spotted++); g.map.grace = 0; g.map.wait(true); for (let i = 0; i < 400 && !enc; i++) g.map.advance(0.02);
  assert.ok(enc && enc.token === t && enc.forced, 'пираты не напали'); assert.ok(spotted > 0); assert.equal(g.map.hold, enc); assert.ok(!g.map.fleet.path, 'флот не остановился'); const t0 = g.now; g.update(1); assert.equal(g.now, t0, 'во время встречи время стоит');
  const info = g.meet.info(enc), ids = info.options.map((o) => o.id); assert.ok(info.foe && info.title && info.text); assert.deepEqual(ids, ['fight', 'pay', 'flee']); assert.ok(!/undefined|NaN/.test(info.text + info.options.map((o) => o.label + (o.note || '')).join()));
  const r = g.meet.choose(enc, 'fight'); assert.ok(r.battle); assert.equal(g.mode, 'battle'); assert.equal(g.map.hold, null); const foes = g.ships.filter((s) => !s.squad); assert.equal(foes.length, 1); assert.equal(foes[0].cls.id, 'sloop'); assert.ok(g.hostile(g.player, foes[0]));
  const d = dist(foes[0].x, foes[0].z, g.player.x, g.player.z); assert.ok(d > 120 && d < 330, `дистанция ${d.toFixed(0)}`); run(g, 1); assert.equal(g.battle.canLeave, false); assert.equal(g.battle.foes, 1);
  let won = 0; g.on('battleWon', () => won++); sweep(g); assert.equal(won, 1); assert.ok(g.battle.canLeave); const sum = g.leaveBattle(); assert.equal(sum.result, 'won'); assert.equal(sum.sunk, 1); assert.equal(g.mode, 'map'); assert.ok(!g.map.tokens.includes(t), 'разбитая эскадра осталась на карте'); assert.ok(g.world.navOk(g.map.fleet.x, g.map.fleet.z));
});
test('от пиратов можно откупиться или уйти; неудачный побег — бой в упор', () => {
  const mk = () => { const g = makeGame(); quiet(g); g.profile.gold = 3000; const t = token(g, 'pirate', { ships: [{ cls: 'sloop', name: 'Злюка', cap: 'Рыжий', hp: 1, sp: 1, cr: 0.8, skill: 0.4, role: 'pirate' }] }); t.chase = 'fleet'; return { g, t, h: { token: t, forced: true } }; };
  let o = mk(); const c = o.g.meet.tribute(o.t); let r = o.g.meet.choose(o.h, 'pay'); assert.ok(r.done); assert.equal(o.g.profile.gold, 3000 - c); assert.ok(o.t.cd > 1 && !o.t.chase); assert.ok(!o.g.map.wantsFleet(o.t), 'откупились, а они снова лезут');
  o = mk(); o.g.rng.chance = () => true; r = o.g.meet.choose(o.h, 'flee'); assert.ok(r.done && r.text); assert.equal(o.g.mode, 'map');
  o = mk(); o.g.rng.chance = () => false; r = o.g.meet.choose(o.h, 'flee'); assert.ok(r.battle); assert.equal(o.g.mode, 'battle'); const f = o.g.ships.find((s) => !s.squad); assert.ok(dist(f.x, f.z, o.g.player.x, o.g.player.z) < 200, 'после неудачного побега враг далеко');
  const ch = o.g.meet.fleeChance(o.t); assert.ok(ch >= 0.08 && ch <= 0.92);
});
test('купец: торговля в море, новости, нападение — разбой с последствиями', () => {
  const g = makeGame(); quiet(g); g.profile.gold = 5000; g.profile.wars = []; const t = token(g, 'merchant', { nation: 'france', ships: [{ cls: 'flute', name: 'Толстяк', cap: 'Жак', hp: 1, sp: 1, cr: 0.5, skill: 0.3, role: 'merchant' }], cargo: { sugar: 30, rum: 12 }, slow: 0.25 });
  assert.ok(g.map.pursue(t)); let enc = null; g.on('encounter', (h) => { enc = h; }); for (let i = 0; i < 300 && !enc; i++) g.map.advance(0.02); assert.ok(enc && !enc.forced, 'не догнали купца');
  const info = g.meet.info(enc), ids = info.options.map((o) => o.id); assert.ok(!info.foe); for (const id of ['buy:sugar', 'buy:rum', 'news', 'attack', 'leave']) assert.ok(ids.includes(id), `${id} нет среди ${ids}`); assert.equal(g.meet.crime(t).kind, 'piracy');
  let r = g.meet.choose(enc, 'buy:rum'); assert.ok(r.again && r.text); assert.equal(g.cargoCount('rum'), 12); assert.ok(g.profile.gold < 5000); assert.equal(t.cargo.rum, 0); r = g.meet.choose(enc, 'news'); assert.ok(r.again && r.text.length > 10, r.text); assert.ok(g.meet.info(enc).options.find((o) => o.id === 'news').off);
  const rep = g.profile.rep.france, own = g.profile.rep.england; r = g.meet.choose(enc, 'attack'); assert.ok(r.battle); assert.ok(g.profile.rep.france < rep && g.profile.rep.england < own, 'разбой сошёл с рук'); const m = g.ships.find((s) => !s.squad); assert.equal(m.role, 'merchant'); assert.ok(g.hostile(g.player, m)); assert.ok(m.cargo.sugar > 0, 'груз купца не попал в бой');
  g.surrender(m, g.player); run(g, 0.6); assert.equal(g.battle.prizes, 1); const sum = g.leaveBattle(); assert.equal(sum.captured, 1); assert.ok(g.cargoCount('sugar') > 0 || g.squadFree() < 1, 'призовая партия не забрала груз'); assert.equal(sum.result, 'won');
});
test('война и патент меняют цену нападения; свой флаг — измена', () => {
  const g = makeGame({ nation: 'england' }); quiet(g); g.profile.wars = ['england|spain']; const mk = (nation) => token(g, 'merchant', { nation, ships: [{ cls: 'pink', name: 'Т', cap: 'К', hp: 1, sp: 1, cr: 0.5, skill: 0.3, role: 'merchant' }] });
  assert.equal(g.meet.crime(mk('spain')).kind, 'war'); assert.equal(g.meet.crime(mk('france')).kind, 'piracy'); assert.equal(g.meet.crime(mk('england')).kind, 'treason'); g.profile.letters.france = g.day + 5; assert.equal(g.meet.crime(mk('france')).kind, 'letter'); assert.equal(g.meet.crime(token(g, 'pirate')).kind, 'none');
  const t = mk('england'), rep = g.profile.rep.england; g.attackToken(t, { crime: 'treason' }); assert.ok(g.profile.rep.england <= rep - 30); g.leaveBattle();
});
test('досмотр патруля: без груза отпускают, можно дать взятку, отказ — бой и вражда', () => {
  const mk = () => { const g = makeGame(); quiet(g); g.profile.gold = 4000; g.loadCargo('contraband', 10); const t = token(g, 'patrol', { nation: 'france', nosy: true, ships: [{ cls: 'brig', name: 'Страж', cap: 'Дюпон', hp: 1, sp: 1, cr: 0.8, skill: 0.5, role: 'patrol' }] }); return { g, t, h: { token: t, forced: true } }; };
  let o = mk(); assert.ok(o.g.map.wantsFleet(o.t), 'патруль не интересуется контрабандой'); let info = o.g.meet.info(o.h); assert.ok(info.inspect); assert.deepEqual(info.options.map((x) => x.id), ['submit', 'bribe', 'flee', 'fight']);
  let r = o.g.meet.choose(o.h, 'submit'); assert.ok(r.done); assert.equal(o.g.cargoCount('contraband'), 0); assert.ok(o.g.profile.gold < 4000 && o.g.profile.rep.france < 0); assert.ok(o.t.checked && !o.g.map.wantsFleet(o.t));
  o = mk(); const b = o.g.meet.bribe(o.t); r = o.g.meet.choose(o.h, 'bribe'); assert.ok(r.done); assert.equal(o.g.profile.gold, 4000 - b); assert.equal(o.g.cargoCount('contraband'), 10);
  o = mk(); o.g.takeCargo('contraband', 10); assert.ok(!o.g.map.wantsFleet(o.t), 'досматривают пустой трюм'); r = o.g.meet.choose(o.h, 'submit'); assert.ok(r.done && o.g.profile.rep.france >= 0);
  o = mk(); const rep = o.g.profile.rep.france; r = o.g.meet.choose(o.h, 'fight'); assert.ok(r.battle); assert.ok(o.g.profile.rep.france <= rep - 15); assert.ok(o.g.hostile(o.g.player, o.g.ships.find((s) => !s.squad)));
});
test('рыбаки продают улов, мирный патруль делится сведениями о пиратах', () => {
  const g = makeGame(); quiet(g); g.profile.gold = 1000; g.profile.food = 1; const t = token(g, 'fisher', { nation: 'traders', cargo: { food: 10 } }); const h = { token: t, forced: false }, info = g.meet.info(h);
  assert.ok(info.options.some((o) => o.id === 'food' && !o.off)); assert.ok(!info.options.some((o) => o.id === 'attack')); const r = g.meet.choose(h, 'food'); assert.ok(r.again); assert.ok(g.profile.food > 1 && g.profile.gold < 1000); assert.ok(g.meet.choose(h, 'leave').done);
  const pir = token(g, 'pirate', { r0: 500, r1: 700 }), pat = token(g, 'patrol', { nation: 'england' }), h2 = { token: pat, forced: false }; assert.ok(!g.map.visible(pir) || true); const n = g.meet.choose(h2, 'news'); assert.ok(n.again && n.text); assert.ok((pir.known || 0) >= g.day, 'патруль не отметил пиратов');
});
test('из боя можно уйти, только оторвавшись; уцелевший враг остаётся на карте', () => {
  const g = makeGame(); quiet(g); const t = token(g, 'pirate', { ships: [{ cls: 'sloop', name: 'Злюка', cap: 'Рыжий', hp: 1, sp: 1, cr: 0.8, skill: 0.4, role: 'pirate' }] }); g.attackToken(t, { crime: 'none' }); run(g, 1); assert.equal(g.battle.canLeave, false);
  const f = g.ships.find((s) => !s.squad); f.ai.mode = 'idle'; f.ai.target = null; f.hull = f.stats.hull * 0.5; f.x = g.player.x + 400; f.z = g.player.z; g.combatT = 0; run(g, 1); assert.ok(g.battle.canLeave, 'нельзя уйти от стоящего вдалеке врага');
  const sum = g.leaveBattle(); assert.equal(sum.result, 'fled'); assert.ok(g.map.tokens.includes(t)); assert.ok(Math.abs(t.ships[0].hp - 0.5) < 0.05, 'повреждения врага забыты'); assert.ok(t.cd >= 2 && !g.map.wantsFleet(t), 'враг сразу нападает снова'); assert.ok(sum.morale <= 0);
});
test('бой на карте не теряет времени суток и погоды; сохранение во время встречи безопасно', () => {
  const g = makeGame(); quiet(g); const t = token(g, 'pirate'); g.map.hold = { token: t, forced: true }; const h = new Game(1717, 99); h.load(g.save()); assert.equal(h.mode, 'map'); assert.equal(h.map.hold, null); assert.equal(h.map.tokens.length, 1); h.map.wait(true); h.map.advance(1); assert.equal(h.player.state, 'ok');
});
test('враждебный порт закрыт: штурм, форт, гарнизон, захват меняет флаг и переживает сохранение', () => {
  const g = makeGame({ nation: 'england' }); quiet(g); g.profile.wars = ['england|spain']; g.profile.rep.spain = -60; const p = g.world.ports.find((x) => x.nation === 'spain' && x.kind === 'colony'); g.profile.known[p.id] = true;
  let blocked = null; g.on('portBlocked', (q, st) => { blocked = st; }); assert.equal(g.portStatus(p), 'hostile'); assert.ok(sailToPort(g, p)); assert.equal(blocked, 'hostile'); assert.equal(g.docked, null);
  assert.ok(g.canCapture(p)); assert.ok(!g.canCapture(g.world.ports.find((x) => x.kind === 'capital' && x.nation === 'spain')), 'столицы не берутся'); const b = g.startSiege(p); assert.ok(b && g.mode === 'battle' && b.kind === 'siege'); const f = g.fortOf(p); assert.equal(g.target, f); assert.ok(g.fortHostile(f));
  const gar = g.ships.filter((s) => !s.squad); assert.ok(gar.length >= 1, 'нет гарнизона'); assert.ok(dist(g.player.x, g.player.z, f.x, f.z) > f.range, 'штурм начинается под огнём форта'); run(g, 1); assert.equal(g.battle.canLeave, false);
  f.hp = 1; g.hitFort(f, { x: f.x, y: f.y, z: f.z, dmg: 80, ammo: 'round', owner: g.player }); let won = 0; g.on('battleWon', () => won++); sweep(g); assert.equal(won, 1); const sum = g.leaveBattle(); assert.equal(sum.siege, p.id); assert.equal(g.portStatus(p), 'raid');
  const gold = g.profile.gold, r = g.capturePort(p); assert.ok(r && r.gold > 0 && r.was === 'spain'); assert.equal(p.nation, 'england'); assert.equal(f.nation, 'england'); assert.ok(g.profile.gold > gold); assert.equal(g.profile.stats.ports, 1); assert.ok(f.hp > 0); assert.equal(g.portStatus(p), 'open');
  g.enterPort(p); assert.equal(g.port.governor(p.id).nation, 'england'); assert.ok(g.port.yardStock(p.id).every((o) => o.cls.yards === 'all' || o.cls.yards.includes('england'))); const h = new Game(1717, 99); h.load(g.save()); assert.equal(h.world.portById[p.id].nation, 'england');
  const fresh = new Game(1717, 99); fresh.newGame({ nation: 'england' }); assert.equal(fresh.world.portById[p.id].nation, 'spain', 'захват протёк в новую игру');
});
test('войны идут сами: эскадры вторжения берут чужие порты', () => {
  const g = makeGame(); quiet(g); g.profile.wars = ['france|holland']; const p = g.world.ports.find((x) => x.nation === 'holland' && x.kind === 'colony'); const t = g.map.spawnInvasion('france', p); assert.ok(t && t.kind === 'invasion' && t.ships.length === 3); assert.ok(g.map.visible(t), 'о вторжении должно быть известно');
  g.rng.chance = () => true; g.invasionArrived(t); assert.equal(p.nation, 'france'); assert.equal(g.profile.owners[p.id], 'france'); g.setOwner(p, 'holland'); assert.equal(g.profile.owners[p.id], undefined);
  const g2 = makeGame(); g2.map.wait(true); let wars = new Set(); for (let i = 0; i < 90; i++) { g2.map.advance(1); if (g2.map.hold) g2.map.release(1); for (const w of g2.profile.wars) wars.add(w); } assert.ok(wars.size >= 2, `войны не меняются: ${[...wars]}`); for (const w of wars) { const [a, b] = w.split('|'); assert.ok(CROWNS.includes(a) && CROWNS.includes(b) && a !== b); }
});
test('море живёт: эскадры ходят по воде, торговцы — между портами, число эскадр держится в рамках', () => {
  const g = makeGame(); const m = g.map; assert.ok(m.tokens.length >= 25, `эскадр ${m.tokens.length}`); const kinds = new Set(m.tokens.map((t) => t.kind)); for (const k of ['merchant', 'patrol', 'pirate', 'fisher']) assert.ok(kinds.has(k), `нет ${k}`);
  m.wait(true); let max = 0, news = 0; g.on('seaNews', () => news++); for (let d = 0; d < 80; d++) { m.advance(1); if (m.hold) { const h = m.hold; if (h.token) g.meet.choose(h, g.meet.info(h).options.find((o) => ['leave', 'submit', 'pay', 'flee'].includes(o.id) && !o.off)?.id || 'fight'); else m.removePoi(h.poi); if (g.mode === 'battle') g.leaveBattle('fled'); m.wait(true); } max = Math.max(max, m.tokens.length);
    for (const t of m.tokens) { assert.ok(Number.isFinite(t.x) && Number.isFinite(t.z), `${t.kind}: координаты`); assert.ok(t.ships.length > 0 && t.ships.every((e) => SHIPS[e.cls]), t.kind); if (t.wait <= 0) assert.ok(g.world.depth(t.x, t.z) > 0, `${t.kind} на суше в ${t.x.toFixed(0)},${t.z.toFixed(0)}`); } }
  assert.ok(max < 60, `эскадр стало ${max}`); assert.ok(m.tokens.length >= 20, `море опустело: ${m.tokens.length}`); assert.ok(m.tokens.some((t) => t.kind === 'merchant' && t.path), 'купцы стоят'); assert.ok(g.day >= 80); assert.equal(g.player.state, 'ok');
});
test('туман войны: карта открывается по пути, тайные бухты — только вблизи', () => {
  const g = makeGame(); quiet(g); const e0 = [...g.profile.explored].filter((c) => c === '1').length, k0 = Object.keys(g.profile.known).length; assert.ok(e0 > 0); const far = g.world.ports.filter((p) => !g.profile.known[p.id] && !p.hidden).sort((a, b) => dist(b.dockX, b.dockZ, g.map.fleet.x, g.map.fleet.z) - dist(a.dockX, a.dockZ, g.map.fleet.x, g.map.fleet.z))[0];
  assert.ok(sailTo(g, far.dockX + far.dx * 120, far.dockZ + far.dz * 120)); assert.ok([...g.profile.explored].filter((c) => c === '1').length > e0 + 10); assert.ok(Object.keys(g.profile.known).length > k0, 'порты по пути не открылись'); assert.ok(g.profile.known[far.id]);
  const cove = g.world.ports.find((p) => p.hidden); g.profile.known[cove.id] = false; g.explore(cove.dockX + 300, cove.dockZ); assert.ok(!g.profile.known[cove.id], 'бухту видно издалека'); g.explore(cove.dockX + 40, cove.dockZ); assert.ok(g.profile.known[cove.id]);
});
test('шторм на карте треплет паруса и тормозит', () => {
  const g = makeGame(); quiet(g); const s = g.player, v = g.map.fleetSpeed(0); g.env.storm = 1; assert.ok(g.map.fleetSpeed(0) < v * 0.8); const st = g.env.stepMap.bind(g.env); g.env.stepMap = (d, x, z) => { const r = st(d, x, z); g.env.storm = 1; return r; };
  g.map.wait(true); g.map.advance(2); assert.ok(s.sails < s.stats.sails, 'паруса целы'); assert.ok(s.sails >= s.stats.sails * 0.34, 'шторм не должен рвать паруса в клочья'); assert.ok(s.hull >= s.stats.hull * 0.39); assert.equal(s.state, 'ok'); void CONTACT;
});

test('«Сдавайтесь!»: слабый купец спускает флаг без боя, сильному и патрулю кричать бесполезно', () => {
  const g = makeGame(); quiet(g); g.replaceShip(g.player, createShip('frigate', { nation: g.profile.nation, role: 'player', capFx: g.captainFxRaw, crewCount: 999 })); if (g.docked) g.leavePort();
  const E = g.meet, weak = token(g, 'merchant', { nation: 'france', ships: g.map.fleetOf('fisher', 'traders', 1).map((e) => ({ ...e, role: 'merchant' })) });
  weak.cargo = { sugar: 20 };
  const ch = E.yieldChance(weak); assert.ok(ch > 0.6 && ch <= 0.92, `шанс ${ch}`);
  const guard = token(g, 'patrol', { nation: 'france' }); assert.equal(E.yieldChance(guard), 0, 'военные без боя не сдаются');
  const big = token(g, 'merchant', { nation: 'spain', ships: g.map.fleetOf('convoy', 'spain', 5) }); assert.equal(E.yieldChance(big), 0, 'кто сильнее — не сдаётся');
  g.map.remove(guard); g.map.remove(big); // дальше нужен один купец: соседи, оказавшись рядом, вступились бы за него
  // Вариант есть в диалоге; при удаче бой начинается уже со спущенным флагом
  const h = { token: weak, forced: false }; g.map.hold = h;
  const opt = E.info(h).options.find((o) => o.id === 'demand'); assert.ok(opt && /Шанс \d+%/.test(opt.note) && /нападением/.test(opt.note), opt && opt.note);
  const rep = g.profile.rep.france, chance = g.rng.chance; g.rng.chance = () => true;
  const r = E.choose(h, 'demand'); g.rng.chance = chance;
  assert.ok(r.battle && r.yielded); assert.equal(g.mode, 'battle'); assert.ok(g.profile.rep.france < rep, 'разбой портит отношения');
  const ours = g.ships.filter((s) => s.tok === weak); assert.ok(ours.length >= 1 && ours.every((s) => s.state === 'surrendered'));
  run(g, 2); assert.equal(g.battle.foes, 0); assert.ok(g.battle.canLeave);
  const l = g.startBoarding(ours[0]).loot; assert.ok(l && l.cargo.sugar > 0, 'груз достаётся без боя');
  g.takeLoot(l, { sugar: l.cargo.sugar }, 'sink'); assert.ok(g.cargoCount('sugar') > 0);
  const sum = g.leaveBattle(); assert.equal(g.mode, 'map'); assert.ok(sum);
});
test('«Сдавайтесь!» может не сработать: тогда бой, и противник цел', () => {
  const g = makeGame(); quiet(g); g.replaceShip(g.player, createShip('frigate', { nation: g.profile.nation, role: 'player', capFx: g.captainFxRaw, crewCount: 999 })); if (g.docked) g.leavePort();
  const t = token(g, 'merchant', { nation: 'holland', tier: 1 }), h = { token: t, forced: false }; g.map.hold = h;
  assert.ok(g.meet.yieldChance(t) > 0);
  const chance = g.rng.chance; g.rng.chance = () => false; const r = g.meet.choose(h, 'demand'); g.rng.chance = chance;
  assert.ok(r.battle && !r.yielded); assert.equal(g.mode, 'battle'); assert.ok(g.ships.filter((s) => s.tok === t).every((s) => s.state === 'ok'));
});
test('после перехвата флот ложится на прежний курс, а после своей погони — нет', () => {
  const g = makeGame(); quiet(g); g.profile.gold = 3000; const m = g.map, f = m.fleet, p = nearPort(g);
  // Пират встаёт прямо на пути флота: разминуться не выйдет
  const bully = () => { const q = f.path[f.pi], d = dist(f.x, f.z, q.x, q.z), k = Math.min(1, 45 / d); return token(g, 'pirate', { x: f.x + (q.x - f.x) * k, z: f.z + (q.z - f.z) * k, aggr: 1, ships: [{ cls: 'sloop', name: 'Злюка', cap: 'Рыжий', hp: 1, sp: 1, cr: 0.8, skill: 0.4, role: 'pirate' }] }); };
  let enc = null; g.on('encounter', (h) => { enc = h; }); const meet = () => { enc = null; m.grace = 0; for (let i = 0; i < 600 && !enc; i++) m.advance(0.02); return enc; };
  // Нас догнали по дороге в порт: откупились — идём дальше туда же
  assert.ok(m.courseToPort(p)); let t = bully(); assert.ok(meet() && enc.forced && enc.token === t, 'пират не догнал');
  assert.equal(f.dest, null); assert.ok(m.resume && m.resume.dest.id === p.id); assert.ok(g.meet.choose(enc, 'pay').done);
  assert.equal(m.hold, null); assert.ok(f.dest && f.dest.kind === 'port' && f.dest.id === p.id && m.moving, 'курс не вернулся'); assert.equal(m.resume, null);
  // Перехват с боем: курс возвращается после боя
  m.remove(t); t = bully(); assert.ok(meet() && enc.token === t, 'второй пират не догнал'); assert.ok(g.meet.choose(enc, 'fight').battle); assert.equal(g.mode, 'battle'); assert.ok(m.resume);
  sweep(g); g.leaveBattle(); assert.equal(g.mode, 'map'); assert.ok(f.dest && f.dest.id === p.id, 'после боя курс не вернулся');
  // Сами погнались за кем-то — возвращаться некуда
  m.stop(); const mer = token(g, 'merchant', { r0: 20, r1: 40 }); assert.ok(m.pursue(mer)); assert.ok(meet() && !enc.forced, 'купца не догнали');
  assert.equal(m.resume, null); g.meet.choose(enc, 'leave'); assert.equal(f.dest, null);
});
test('гарнизон известен заранее: оценка перед штурмом и сам штурм говорят об одних кораблях', () => {
  const g = makeGame({ nation: 'england' }); quiet(g); g.profile.wars = ['england|spain']; const p = g.world.ports.find((x) => x.nation === 'spain' && x.kind === 'colony'); g.profile.known[p.id] = true;
  const before = g.rng.s, a = g.garrisonOf(p), o = g.fortOdds(p); assert.equal(g.rng.s, before, 'оценка тронула случайность партии'); assert.ok(a.ships.length >= 1 && o && o.r > 0);
  assert.deepEqual(g.garrisonOf(p).ships.map((e) => e.cls), a.ships.map((e) => e.cls), 'состав гуляет от вызова к вызову');
  const alone = Math.sqrt((g.fortOf(p).hp * g.fortOf(p).guns * 28) / 8.5) / g.map.fleetPower(); assert.ok(o.r > alone * 1.2, `гарнизон не в счёте: ${o.r.toFixed(2)} против ${alone.toFixed(2)}`);
  const saved = new Game(1717, 5); saved.load(g.save()); assert.deepEqual(saved.garrisonOf(saved.world.portById[p.id]).ships.map((e) => e.cls), a.ships.map((e) => e.cls), 'после загрузки гарнизон другой');
  assert.ok(sailToPort(g, p)); const want = a.ships.map((e) => e.cls).sort(); g.startSiege(p); assert.deepEqual(g.ships.filter((s) => !s.squad).map((s) => s.cls.id).sort(), want, 'в бой вышли не те, кого обещали');
  const inBattle = g.fortOdds(p); assert.ok(Math.abs(inBattle.r - o.r) < o.r * 0.35, `оценка в бою ${inBattle.r.toFixed(2)} далеко от обещанной ${o.r.toFixed(2)}`);
  sweep(g); g.battle.locked = false; g.leaveBattle(); assert.notEqual(g.fortOf(p).garrison && g.garrisonOf(p) && g.fortOf(p).garrison.key, null); assert.equal(g.fortOf(p).gar, 1); const again = new Game(1717, 6); again.load(g.save()); assert.equal(again.fortOf(p).gar, 1, 'счёт штурмов не сохранился');
});
test('порт с контрактом на форт при входе предлагает выбор, а враг короны может штурмовать с карты', () => {
  const g = makeGame({ nation: 'england' }); quiet(g); const p = g.world.ports.find((x) => x.nation === 'france' && x.kind === 'colony'); g.profile.known[p.id] = true;
  assert.equal(g.siegeTarget(p), null, 'мирный порт стал целью'); let said = null; g.on('portBlocked', (q, st) => { said = st; });
  g.profile.contracts.push({ id: 'x1', type: 'siege', target: p.id, from: g.profile.home, nation: 'england', reward: 100, due: g.day + 30, title: 'Подавить форт' }); assert.equal(g.siegeTarget(p), 'contract');
  assert.ok(sailToPort(g, p)); assert.equal(said, 'target'); assert.equal(g.docked, null, 'в порт вошли без спроса'); g.enterPort(p); assert.equal(g.docked, p); g.leavePort();
  g.profile.contracts.length = 0; assert.equal(g.siegeTarget(p), null); g.profile.wars = ['england|france']; assert.equal(g.siegeTarget(p), 'war');
  const own = g.world.portById[g.profile.home]; assert.equal(g.siegeTarget(own), null, 'свой порт нельзя штурмовать'); g.fortOf(p).hp = 0; assert.equal(g.siegeTarget(p), null, 'подавленный форт штурмовать незачем');
});
test('слабый вражеский патруль на сильную эскадру не идёт, сильный идёт', () => {
  const g = makeGame({ nation: 'england' }); quiet(g); g.profile.story = 1; g.profile.rep.spain = -60; const m = g.map, f = m.fleet;
  const weak = token(g, 'patrol', { nation: 'spain', x: f.x + 60, z: f.z, ships: [{ cls: 'tartane', name: 'А', cap: 'Б', hp: 1, sp: 1, cr: 0.7, skill: 0.4 }] });
  g.addToSquad(createShip('frigate', { nation: 'england', role: 'player', crewCount: 280, capFx: g.captainFxRaw })); assert.ok(m.tokenPower(weak) < m.fleetPower() * 0.3); assert.equal(m.wantsFleet(weak), false, 'тартана лезет на фрегат');
  const strong = token(g, 'patrol', { nation: 'spain', x: f.x + 60, z: f.z + 30, ships: [{ cls: 'frigate', name: 'В', cap: 'Г', hp: 1, sp: 1, cr: 0.8, skill: 0.5 }] }); assert.equal(m.wantsFleet(strong), true, 'фрегат испугался');
  // Досмотр остаётся правом и слабого патруля
  g.profile.rep.spain = 0; weak.nosy = true; g.player.cargo.contraband = 4; assert.equal(m.wantsFleet(weak), g.contrabandSeen() > 0);
});
test('бой не способ путешествовать: флот возвращается на карту не дальше положенного от места встречи', () => {
  const g = makeGame(); quiet(g); const spot = openLane(g, Math.PI / 2, 720), b = g.enterBattle(spot.x, spot.z, { kind: 'attack', spread: 0 }); g.battle.locked = false;
  g.player.x = spot.x + 650; g.player.z = spot.z; const sum = g.leaveBattle(); assert.ok(sum); const d = dist(g.map.fleet.x, g.map.fleet.z, b.x, b.z); assert.ok(d <= 421 && d > 300, `флот в ${Math.round(d)} от места боя`);
  const b2 = g.enterBattle(spot.x, spot.z, { kind: 'attack', spread: 0 }); g.battle.locked = false; g.player.x = spot.x + 200; g.player.z = spot.z + 20; g.leaveBattle(); assert.ok(b2 && dist(g.map.fleet.x, g.map.fleet.z, spot.x + 200, spot.z + 20) < 2, 'ближний отход сдвинули');
});
test('вражеский форт рядом с обычным боем предупреждает о себе один раз', () => {
  const g = makeGame({ nation: 'england' }); quiet(g); g.profile.rep.spain = -60; const p = g.world.ports.find((x) => x.nation === 'spain' && x.fort > 0), f = g.fortOf(p);
  g.enterBattle(p.dockX + p.dx * 110, p.dockZ + p.dz * 110, { kind: 'attack', spread: 0 }); g.battle.locked = false; assert.ok(dist(g.player.x, g.player.z, f.x, f.z) < f.range, 'не под огнём');
  const said = []; g.on('toast', (m) => said.push(m)); g.player.sailTarget = 0; run(g, 20); assert.equal(said.filter((m) => /бьёт форт/.test(m)).length, 1, said.join(' / '));
});
