// Хаос-капитан: случайные действия через те же методы, что зовёт интерфейс, в произвольном порядке и с произвольными аргументами.
// Разумный бот из career.test так не делает; здесь ловим исключения и испорченное состояние (NaN, отрицательные запасы, флот за краем карты).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, STEP } from '../src/sim/game.js';
import { Bot } from './bot.mjs';
import { GOOD_LIST } from '../src/data/goods.js';
import { SHIP_LIST, AMMO_LIST, CALIBER_LIST, GUN_KINDS } from '../src/data/ships.js';
import { MODULE_LIST, FIGURES, TECH_LIST, ITEMS, HULL_COLORS, SAIL_COLORS } from '../src/data/upgrades.js';
import { PERK_BY_ID, RELICS } from '../src/data/captain.js';
import { CROWNS } from '../src/data/nations.js';

// Свой генератор, чтобы хаос не зависел от бросков самой игры
let sd = 7, HOSTILE = false;
const rnd = () => { sd = (sd * 48271) % 2147483647; return sd / 2147483647; };
const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1)), pick = (a) => a[Math.floor(rnd() * a.length)], chance = (p) => rnd() < p;
// «Количество» для вызовов: обычно разумное, в злом режиме иногда дикое
const amt = (max = 40) => { if (HOSTILE && chance(0.12)) return pick([-5, -1, 0, 0.5, 1e9, NaN, undefined, null, '7', Infinity]); return chance(0.1) ? 0 : ri(1, max); };

class Chaos extends Bot {
  constructor(g) { super(g, { style: 'fighter' }); this.trail = []; this.cnt = {}; }
  note(s) { this.trail.push(`д${this.g.day} ${s}`); if (this.trail.length > 30) this.trail.shift(); const k = s.split(' ')[0]; this.cnt[k] = (this.cnt[k] || 0) + 1; }
  meet(h) {
    const g = this.g; this.n.meets++;
    for (let guard = 0; guard < 8 && g.map.hold === h && g.mode === 'map'; guard++) {
      const info = g.meet.info(h), all = info.options.map((o) => o.id), ok = info.options.filter((o) => !o.off).map((o) => o.id);
      const id = chance(0.15) ? pick(all) : chance(0.03) ? 'нет-такого' : pick(ok.length ? ok : all);
      this.note(`встреча:${h.token.kind}:${id}`);
      const r = g.meet.choose(h, id) || {};
      if (r.battle || g.mode === 'battle') { this.battle(); return; }
      if (r.done) return;
    }
    if (g.map.hold === h) g.meet.choose(h, 'leave');
    if (g.map.hold === h) g.map.release(0.5);
  }
  battle() {
    const g = this.g; this.note(`бой:${g.battle && g.battle.kind}`);
    // Перед обычным ведением боя — немного хаоса
    for (let i = 0; i < ri(0, 400) && g.mode === 'battle'; i++) {
      if (i % 30 === 0) {
        const a = ri(0, 11), s = g.player;
        if (a === 0) g.steer(rnd() * 6.28); else if (a === 1) g.setSails(rnd()); else if (a === 2) g.setAmmo(pick(AMMO_LIST)); else if (a === 3) g.fire({ tight: rnd(), force: chance(0.3) });
        else if (a === 4) g.useRepair(); else if (a === 5) g.useKeg(); else if (a === 6) g.selectTarget(pick(g.ships)); else if (a === 7) g.selectTarget(null);
        else if (a === 8 && g.squad.length > 1) g.takeHelm(ri(0, g.squad.length)); else if (a === 9 && chance(0.1) && g.battle.canLeave) { g.leaveBattle(); break; }
        else if (a === 10) { const b = g.boardable(); if (b) { this.board(b); } } else if (a === 11 && chance(0.05)) { const f = g.ships.find((x) => !x.squad && x.state === 'ok'); if (f) { this.board(f, true); } }
        if (s && chance(0.02)) { s.hull = 1; }
      }
      if (g.mode === 'battle') g.step(STEP);
    }
    if (g.mode === 'battle') super.battle(200);
  }
  service(p) {
    const g = this.g, P = g.port, pr = g.profile; this.n.ports++;
    const acts = [
      () => ['buy', P.buy(p.id, pick(GOOD_LIST), amt(60))], () => ['sell', P.sell(p.id, pick(GOOD_LIST), amt(60))], () => ['sell', P.sell(p.id, pick(Object.keys(g.squadCargo()).concat('food')), amt(200))],
      () => ['food', P.buyFood(p.id, amt(30))], () => ['repair', P.repairAll(p.id)], () => ['repair1', P.repair(p.id, pick(g.squad))], () => ['item', P.buyItem(pick(Object.keys(ITEMS)), amt(3))], () => ['craft', P.craftItem(pick(Object.keys(ITEMS)))],
      () => ['ammo', P.buyAmmo(p.id, pick(AMMO_LIST), amt(50))], () => ['mod', P.upgrade(p.id, pick(g.squad), pick(MODULE_LIST))], () => ['mod', P.upgrade(p.id, pick(g.squad), pick(MODULE_LIST))],
      () => ['guns', P.setGuns(p.id, pick(g.squad), pick(Object.keys(GUN_KINDS)), pick(CALIBER_LIST))], () => ['paint', P.paint(pick(g.squad), pick(['sail', 'hull']), pick(chance(0.5) ? SAIL_COLORS : HULL_COLORS).id)],
      () => ['figure', P.setFigure(p.id, pick(g.squad), pick(Object.keys(FIGURES)))], () => ['tech', P.buyTech(p.id, pick(TECH_LIST))],
      () => ['ship', P.buyShip(p.id, pick(SHIP_LIST).id, pick(['trade', 'squad', 'dock']))], () => ['ship', P.buyShip(p.id, (pick(P.yardStock(p.id)) || { cls: pick(SHIP_LIST) }).cls.id, pick(['trade', 'squad', 'dock']))],
      () => ['sellShip', g.squad.length > 1 ? P.sellShip(pick(g.squad)) : P.sellShip(g.squad[0])], () => ['toDock', P.toDock(pick(g.squad))], () => ['fromDock', P.fromDock(ri(0, 2))],
      () => ['moveCrew', P.moveCrew(pick(g.squad), pick(g.squad), amt(30))], () => ['hire', P.hireCrew(p.id, pick(g.squad), amt(60))], () => ['officer', P.hireOfficer(p.id, ri(0, 3))],
      () => ['map', P.buyMap(p.id)], () => ['rumor', P.rumor(p.id)], () => ['feast', P.feast(p.id)], () => ['drill', P.drillSchool(p.id)], () => ['dice', P.dice(p.id, amt(500))],
      () => ['pardon', P.pardon(pick(CROWNS.concat('pirates')))], () => ['letter', P.buyLetter(p.id, pick(CROWNS))], () => ['license', P.buyLicense(p.id)], () => ['bribe', P.bribeEntry(p.id)],
      () => ['deposit', P.deposit(p.id, amt(5000))], () => ['withdraw', P.withdraw(p.id, amt(5000))], () => ['loan', P.takeLoan(p.id, amt(3000))], () => ['repay', P.repayLoan()],
      () => ['train', pr.officers.length ? P.train(p.id, pick(pr.officers).id) : P.train(p.id, 'нет')], () => ['hospital', P.hospital(p.id)], () => ['bless', P.bless(p.id)], () => ['charts', P.buyCharts(p.id)], () => ['exchange', P.exchange(p.id)],
      () => ['blackBuy', P.blackBuy(p.id, amt(30))], () => ['blackSell', P.blackSell(p.id, amt(30))], () => ['fence', P.fenceSell(p.id, amt(30))], () => ['factoryBuy', P.factoryBuy(p.id)], () => ['factoryCollect', P.factoryCollect(p.id)],
      () => { const b = g.quests.board(p.id); return ['accept', b.length ? g.quests.accept(pick(b)) : null]; }, () => ['abandon', pr.contracts.length ? g.quests.abandon(pick(pr.contracts).id) : null],
      () => ['assign', pr.officers.length ? g.crew.assign(pick(pr.officers).id, chance(0.5) ? 'staff' : pick(g.squad).uid) : null], () => ['dismiss', pr.officers.length && chance(0.3) ? g.crew.dismiss(pick(pr.officers).id) : null],
      () => ['helm', g.takeHelm(ri(0, g.squad.length))], () => ['perk', g.takePerk(pick(Object.keys(PERK_BY_ID)))], () => ['relic', g.toggleRelic(pick(Object.keys(RELICS)))], () => ['rum', g.crew.issueRum()],
      () => ['dump', g.dumpCargo(pick(GOOD_LIST), amt(20))], () => ['markets', [P.market(p.id).length, P.tavern(p.id) && 1, P.governor(p.id) && 1, P.bank(p.id) && 1, P.techList(p.id).length, P.ammoList(p.id).length, P.foodInfo(p.id).days]],
      () => ['raid', chance(0.02) ? g.raidPort(p) : null], () => ['capture', chance(0.02) && g.canCapture(p) ? g.capturePort(p) : null],
    ];
    const n = ri(2, 26);
    for (let i = 0; i < n && g.docked === p && g.mode === 'map'; i++) { const a = pick(acts); let r; try { r = a(); } catch (e) { this.note(`ИСКЛЮЧЕНИЕ в действии порта ${a.toString().slice(6, 60)}`); throw e; } this.note(`порт:${r[0]}${r[1] && r[1].ok === false ? '✗' : ''}`); try { sane(g, 'порт'); } catch (e) { e.message += ` | после действия ${a.toString().slice(6, 110)} → ${JSON.stringify(r[1])}`; throw e; } }
  }
  depart(p) {
    const g = this.g, m = g.map; if (g.docked !== p) return;
    g.leavePort(); const a = ri(0, 9);
    if (a < 5) { const q = pick(g.world.ports); this.goal = q; this.note(`курс:${q.id}:${m.courseToPort(q) ? 'да' : 'нет'}`); }
    else if (a < 7) { const x = (rnd() - 0.5) * 3600, z = (rnd() - 0.5) * 3600; this.goal = null; this.note(`курс:точка:${m.setCourse(x, z) ? 'да' : 'нет'}`); }
    else if (a < 9) { const t = pick(m.tokens); this.goal = null; if (t) this.note(`погоня:${t.kind}:${m.pursue(t) ? 'да' : 'нет'}`); }
    else { this.goal = null; m.wait(true); this.note('дрейф'); }
  }
  detour() {
    const g = this.g, m = g.map, a = ri(0, 14);
    if (a === 0) { const t = pick(m.tokens); if (t) this.note(`погоня:${t.kind}:${m.pursue(t) ? 'да' : 'нет'}`); }
    else if (a === 1) { const q = pick(m.pois); if (q) m.setCourse(q.x, q.z, { kind: 'poi', id: q.id, x: q.x, z: q.z }); }
    else if (a === 2) m.stop(); else if (a === 3) { const t = pick(m.tokens.filter((t) => m.visible(t))); if (t && chance(0.5)) { this.note(`атака:${t.kind}`); g.attackToken(t, { crime: true, near: chance(0.5) }); } }
    else if (a === 4) { const q = pick(g.world.ports); if (chance(0.15)) { this.note(`осада:${q.id}`); try { g.startSiege(q); } catch (e) { this.note('ИСКЛЮЧЕНИЕ осада'); throw e; } } }
    else if (a === 5 && g.profile.maps.length) { const t = pick(g.profile.maps); m.setCourse(t.x, t.z, { kind: 'dig', x: t.x, z: t.z }); }
    else if (a === 6) g.crew.issueRum(); else if (a === 7 && g.squad.length > 1) g.takeHelm(ri(0, g.squad.length - 1));
    else if (a === 8 && g.profile.officers.length) g.crew.assign(pick(g.profile.officers).id, chance(0.5) ? 'staff' : pick(g.squad).uid);
    else if (a === 9) g.dumpCargo(pick(GOOD_LIST), amt(10));
  }
}

function sane(g, where) {
  const p = g.profile, bad = [];
  const walk = (o, path, depth) => { if (depth > 7 || o == null) return; for (const k in o) { const v = o[k]; if (typeof v === 'number') { if (!Number.isFinite(v)) bad.push(`${path}.${k} = ${v}`); } else if (typeof v === 'object') walk(v, `${path}.${k}`, depth + 1); } };
  walk({ profile: p, squad: g.squad.map((x) => ({ hull: x.hull, sails: x.sails, crew: x.crew, cargo: x.cargo, stats: x.stats, x: x.x, z: x.z })), map: g.map.serialize(), eco: g.eco.serialize() }, 'state', 0);
  const chk = (c, msg) => { if (!c) bad.push(msg); };
  chk(p.gold >= 0, `золото ${p.gold}`); chk(p.food >= -1e-6, `провизия ${p.food}`); chk(p.morale >= 0 && p.morale <= 100, `настрой ${p.morale}`); chk(p.drill >= 0 && p.drill <= 100, `выучка ${p.drill}`);
  chk(Number.isInteger(p.gold), `золото дробное ${p.gold}`); chk(g.squad.length >= 1 && g.squad.length <= Math.max(g.squadMax, 1) + 0, `эскадра ${g.squad.length}/${g.squadMax}`); chk(g.squad.includes(g.player), 'флагман не в эскадре');
  for (const s of g.squad) { chk(s.hull > 0 && s.hull <= s.stats.hull + 1e-6, `корпус ${s.cls.id} ${s.hull}/${s.stats.hull}`); chk(s.crew >= 0.99 && s.crew <= s.stats.crew + 1e-6, `экипаж ${s.cls.id} ${s.crew}/${s.stats.crew}`); chk(s.cargoUsed <= s.stats.cargo + 1e-6, `трюм ${s.cls.id} ${s.cargoUsed}/${s.stats.cargo}`); for (const k in s.cargo) chk(s.cargo[k] >= 0, `груз ${k} ${s.cargo[k]}`); chk(s.sails >= 0 && s.sails <= s.stats.sails + 1e-6, `паруса ${s.sails}/${s.stats.sails}`); }
  for (const k in p.ammo) chk(p.ammo[k] >= 0 && Number.isInteger(p.ammo[k]), `снаряды ${k} ${p.ammo[k]}`); for (const k in p.items) chk(p.items[k] >= 0 && Number.isInteger(p.items[k]), `припас ${k} ${p.items[k]}`);
  for (const k in p.rep) chk(p.rep[k] >= -100 && p.rep[k] <= 100, `репутация ${k} ${p.rep[k]}`);
  chk((p.bank || 0) >= 0, `вклад ${p.bank}`); if (p.loan) chk(p.loan.sum > 0, `долг ${p.loan.sum}`);
  for (const o of p.officers) chk(o.post === 'staff' || g.squad.some((s) => s.uid === o.post) || (p.dock || []).some((d) => d.uid === o.post), `офицер ${o.name} на несуществующем корабле ${o.post}`);
  for (const c of p.contracts) chk(c.id && c.type, 'контракт без типа');
  const f = g.map.fleet; chk(Math.abs(f.x) <= 1725 && Math.abs(f.z) <= 1725, `флот за краем ${f.x},${f.z}`);
  for (const t of g.map.tokens) { chk(t.ships && t.ships.length > 0, `пустая фишка ${t.kind}`); chk(Math.abs(t.x) < 1800 && Math.abs(t.z) < 1800, `фишка за краем ${t.kind}`); }
  if (bad.length) { throw new Error(`испорчено (${where}): ${bad.slice(0, 6).join('; ')}`); }
}

// Прожить столько суток; rich — подкармливать золотом, чтобы дошло до эскадр, доков и улучшений
function chaos(seed, days, { hostile = false, rich = false } = {}) {
  sd = (seed * 2654435761) % 2147483647 || 7; HOSTILE = hostile;
  let g = new Game(1717, seed); g.newGame({ nation: pick(CROWNS), difficulty: pick(['easy', 'normal', 'hard']) }); g.quests.skipTutorial(); g.addGold(ri(0, 40000));
  let bot = new Chaos(g), loads = 0; const end = g.now + days;
  try {
    for (let guard = 0; g.now < end && guard < 200000; guard++) {
      if (g.mode === 'battle') bot.battle();
      else if (g.docked) { const p = g.docked; bot.service(p); if (g.mode === 'map' && g.docked === p) bot.depart(p); }
      else if (g.map.hold) { const h = g.map.hold; if (h.token) bot.meet(h); else g.map.release(0.2); }
      else { if (!g.map.fleet.path) { if (chance(0.3)) bot.plan(); else g.map.courseToPort(pick(g.world.ports)) || g.map.wait(true); } else if (chance(0.2)) bot.detour(); if (g.mode === 'map' && !g.docked && !g.map.hold) g.map.advance(pick([0.05, 0.1, 0.1, 0.3, 1])); }
      if (guard % 7 === 0) sane(g, 'шаг');
      if (guard % (rich ? 40 : 400) === 39) g.addGold(ri(0, rich ? 90000 : 30000));
      // Сохранение посреди похода: игра продолжается уже на загруженной копии
      if (guard % 150 === 149 && g.mode === 'map') { const j = g.save(), h = new Game(1717, seed + guard); h.load(j); sane(h, 'после загрузки'); const a = JSON.parse(j).profile, b = JSON.parse(h.save()).profile; for (const k of ['gold', 'food', 'morale', 'level', 'points', 'rep', 'ammo', 'items']) assert.deepEqual(b[k], a[k], `после загрузки разошлось ${k}`); assert.equal(h.squad.length, g.squad.length); g = h; bot = new Chaos(g); loads++; }
    }
    sane(g, 'конец');
  } catch (e) { e.message += `\n  зерно ${seed}, день ${g.day}, режим ${g.mode}\n  след: ${bot.trail.slice(-14).join(' → ')}`; throw e; }
  return { g, loads };
}

test('хаос-капитан: два месяца случайных действий не ломают игру', () => {
  for (const seed of [3, 9]) { const { g, loads } = chaos(seed, 60); assert.ok(g.day >= 60); assert.ok(loads >= 1, 'сохранение и загрузка по дороге'); }
});
test('хаос-капитан при деньгах: эскадры, доки, улучшения, офицеры', () => {
  const { g } = chaos(49, 60, { rich: true }); assert.ok(g.day >= 60);
});
test('хаос-капитан с дикими аргументами: NaN, минус, бесконечность и строки не портят состояние', () => {
  const { g } = chaos(64, 50, { hostile: true }); assert.ok(g.day >= 50);
});
