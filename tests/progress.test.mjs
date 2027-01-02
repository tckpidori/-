import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeGame, run, quiet, token, sailTo, sailToPort } from './helpers.mjs';
import { Game } from '../src/sim/game.js';
import { PERKS, RELICS, OFFICERS, OFFICER_LIST } from '../src/data/captain.js';
import { STORY, ELITES, SEA_EVENTS } from '../src/data/story.js';
import { MAX_CONTRACTS, TUTORIAL_TEXT } from '../src/sim/quests.js';
import { CROWNS } from '../src/data/nations.js';

const capital = (g, n = g.profile.nation) => g.world.ports.find((x) => x.kind === 'capital' && x.nation === n);
const offers = (g, f) => { const all = []; for (const p of g.world.ports) { g.eco.ports[p.id].board = null; for (const c of g.quests.board(p.id)) if (!f || f(c, p)) all.push(c); } return all; };

test('сохранение переживает загрузку без потерь', () => {
  const g = makeGame({ nation: 'france', name: 'Проба' }); quiet(g); g.profile.gold = 90000; g.profile.rep.france = 60; const p = capital(g); g.enterPort(p);
  assert.ok(g.port.buyShip(p.id, 'brig', 'squad').ok); assert.ok(g.port.upgrade(p.id, g.player, 'hull').ok); assert.ok(g.port.hireOfficer(p.id, 0).ok); assert.ok(g.port.hireOfficer(p.id, 0).ok);
  const o = g.profile.officers[1]; assert.ok(g.crew.assign(o.id, g.squad[1].uid).ok); const q = g.quests.board(p.id).find((c) => c.type !== 'escort'); assert.ok(g.quests.accept(q).ok); assert.ok(g.port.buy(p.id, p.prod[0], 5).ok); assert.ok(g.port.deposit(p.id, 1000).ok); g.port.buyTech(p.id, 'powder');
  g.leavePort(); token(g, 'merchant'); token(g, 'pirate'); const other = g.world.ports.find((x) => x.nation === 'spain' && x.kind === 'colony'); g.setOwner(other, 'france'); g.map.advance(1.3);
  const a = g.save(), h = new Game(1717, 99); h.load(a); const b = h.save(), A = JSON.parse(a), B = JSON.parse(b);
  assert.deepEqual(B.profile, A.profile); assert.equal(B.squad.length, A.squad.length); assert.equal(h.player.name, g.player.name); assert.equal(h.cargoCount(p.prod[0]), g.cargoCount(p.prod[0])); assert.deepEqual(B.map.fleet, A.map.fleet); assert.equal(B.map.tokens.length, A.map.tokens.length);
  assert.equal(h.world.portById[other.id].nation, 'france', 'захваченный порт вернулся прежнему хозяину'); assert.equal(h.fortOf(other).nation, 'france'); assert.equal(h.crew.captainOf(h.squad[1]).id, o.id); assert.equal(h.mode, 'map'); assert.equal(h.day, g.day);
  assert.deepEqual(h.squad.map((s) => Math.round(s.stats.hull)), g.squad.map((s) => Math.round(s.stats.hull))); h.map.advance(2); assert.equal(h.player.state, 'ok');
});
test('перезагрузка не перетасовывает порт: те же офицеры в таверне, те же контракты, та же осада', () => {
  const g = makeGame(); quiet(g); const p = capital(g); g.enterPort(p);
  const tav = g.port.tavern(p.id), board = g.quests.board(p.id); assert.ok(tav.officers.length && board.length); g.port.rumor(p.id);
  const other = g.world.ports.find((x) => x.kind === 'colony' && x.nation === 'spain'); g.eco.ports[other.id].closed = g.now + 9;
  const h = new Game(1717, 5); h.load(g.save());
  assert.deepEqual(h.port.tavern(p.id).officers.map((o) => o.name + o.role + o.level), tav.officers.map((o) => o.name + o.role + o.level));
  assert.equal(h.port.tavern(p.id).rumor, false, 'слух можно купить заново');
  assert.deepEqual(h.quests.board(p.id).map((c) => c.id), board.map((c) => c.id));
  assert.equal(h.portStatus(other), 'closed');
});
test('сохранение в порту возвращает в порт', () => { const g = makeGame(); quiet(g); const p = capital(g); g.enterPort(p); const h = new Game(1717, 99); let port = null; h.on('port', (x) => { port = x; }); h.load(g.save()); assert.equal(h.docked.id, p.id); assert.equal(port.id, p.id); });
test('повреждённое сохранение бросает ошибку, а не портит игру молча', () => { const g = new Game(1717, 99); assert.throws(() => g.load('{"v":2')); assert.throws(() => g.load('{}')); assert.throws(() => g.load('{"v":7,"squad":[{}],"profile":{}}')); });
test('сохранение первой версии загружается: корабли, деньги, сюжет, офицеры и груз на месте', () => {
  const raw = fs.readFileSync(new URL('./fixtures/save-v1.json', import.meta.url), 'utf8'), d = JSON.parse(raw), g = new Game(1717, 99); g.load(raw); const p = g.profile;
  assert.equal(p.v, 2); assert.equal(g.mode, 'map'); assert.ok(p.gold >= d.profile.gold); assert.ok(p.story >= d.profile.story); assert.deepEqual(g.squad.map((s) => s.cls.id), d.squad.map((s) => s.cls)); assert.equal(g.player.mods.hull, 1);
  assert.ok(Array.isArray(p.officers) && p.officers.length === Object.keys(d.profile.officers).length); for (const o of p.officers) { assert.ok(OFFICERS[o.role] && o.id && o.post === 'staff' && o.trait, JSON.stringify(o)); }
  assert.ok(p.contracts.every((q) => ['deliver', 'bring', 'hunt'].includes(q.type) && q.deadline > g.now)); assert.ok(p.food > 0 && p.morale > 0 && Array.isArray(p.convoy) && p.tech && p.letters);
  const f = g.map.fleet; assert.ok(g.world.depth(f.x, f.z) > 3, 'флот на мели'); assert.ok(g.map.tokens.length > 10, 'море пустое'); assert.equal(g.cargoCount(Object.keys(d.squad[0].cargo)[0]), Object.values(d.squad[0].cargo)[0]);
  const home = g.world.portById[p.home]; quiet(g); assert.ok(sailToPort(g, home), 'курс домой не проложить'); assert.equal(g.docked && g.docked.id, home.id, 'не дошли до дома'); JSON.parse(g.save());
});
test('каждый талант, реликвия и офицер что-то меняет', () => {
  const snap = (g) => JSON.stringify([g.captainFxRaw, g.captain, g.player.stats, g.squadMax, g.crew.wages(), g.crew.moraleTarget()]);
  for (const b of Object.values(PERKS)) { const g = makeGame(); g.profile.points = 9; for (const x of b.list) { const s = snap(g); assert.ok(g.takePerk(x.id), x.id); assert.notEqual(snap(g), s, `${x.name} не действует`); } }
  for (const id of Object.keys(RELICS)) { const g = makeGame(), s = snap(g); g.giveRelic(id); if (!g.profile.relicsOn.includes(id)) g.toggleRelic(id); assert.notEqual(snap(g), s, `${RELICS[id].name} не действует`); }
  for (const id of OFFICER_LIST) { const g = makeGame(), s = JSON.stringify([g.captainFxRaw, g.player.stats]); assert.ok(g.crew.hire({ name: 'Тест', role: id, level: 3, trait: 'steady' }).ok); assert.notEqual(JSON.stringify([g.captainFxRaw, g.player.stats]), s, `${OFFICERS[id].name} не действует`); assert.ok(g.crew.text(g.profile.officers[0]).length > 5); }
});
test('доска контрактов: все девять видов, вменяемые тексты, лимит', () => {
  const g = makeGame(); quiet(g); g.profile.gold = 9000; g.profile.wars = ['england|spain']; const all = offers(g);
  assert.ok(all.length > 40, `предложений ${all.length}`); const types = new Set(all.map((c) => c.type)); for (let i = 0; i < 6 && types.size < 9; i++) for (const c of offers(g)) { types.add(c.type); all.push(c); } for (const t of ['deliver', 'bring', 'passenger', 'bounty', 'escort', 'hunt', 'survey', 'smuggle', 'siege']) assert.ok(types.has(t), `нет контрактов вида ${t}: ${[...types]}`);
  for (const c of all) { assert.ok(c.reward > 0 && c.xp > 0 && c.days > 0 && c.title && c.text, JSON.stringify(c)); assert.ok(!/undefined|NaN|null/.test(c.title + c.text), c.title); if (c.to) assert.ok(g.world.portById[c.to], c.to); }
  for (const c of all.filter((x) => x.type === 'smuggle')) { const s = g.world.portById[c.to].svc || []; assert.ok(s.includes('fence') || s.includes('black'), c.to); assert.equal(c.good, 'contraband'); }
  let n = 0; for (const c of all) { if (c.type === 'deliver' || c.type === 'escort' || c.type === 'smuggle') continue; if (g.quests.accept(c).ok) n++; } assert.equal(n, MAX_CONTRACTS); assert.equal(g.profile.contracts.length, MAX_CONTRACTS);
  for (const q of g.profile.contracts) { const i = g.quests.trackedInfo(); assert.ok(i && i.title); g.profile.tracked = q.id; assert.ok(g.quests.trackedInfo().title === q.title); g.quests.marker(q.id); } assert.ok(Array.isArray(g.quests.markers()));
});
test('доставка: опечатанный груз, награда в порту назначения, срок в сутках', () => {
  const g = makeGame(); quiet(g); let done = 0, fail = 0; g.on('quest', (w) => { if (w === 'done') done++; if (w === 'fail') fail++; });
  const d = offers(g, (c) => c.type === 'deliver' && c.qty <= g.squadFree())[0]; assert.ok(d, 'нет доставки'); const r = g.quests.accept(d); assert.ok(r.ok, r.msg); assert.equal(g.cargoCount(d.good), d.qty); assert.equal(g.sealedCount(d.good), d.qty);
  assert.equal(g.port.market(d.from).find((x) => x.good === d.good)?.have ?? 0, 0, 'опечатанный груз попал на рынок'); const gold = g.profile.gold; g.enterPort(g.world.portById[d.to]); assert.equal(done, 1); assert.ok(g.profile.gold > gold); assert.equal(g.cargoCount(d.good), 0); g.leavePort();
  const d2 = offers(g, (c) => c.type === 'deliver' && c.qty <= g.squadFree())[0]; g.quests.accept(d2); const q = g.profile.contracts[0]; assert.ok(g.quests.daysLeft(q) >= d2.days - 1);
  g.map.wait(true); g.map.advance(d2.days + 1.5); assert.equal(fail, 1, 'срок не сгорел'); assert.equal(g.profile.contracts.length, 0); assert.equal(g.cargoCount(d2.good), 0);
});
test('награда за голову: эскадра отмечена на карте, после победы контракт закрыт', () => {
  const g = makeGame(); quiet(g); let done = 0; g.on('quest', (w) => { if (w === 'done') done++; }); const c = offers(g, (x) => x.type === 'bounty')[0]; assert.ok(c); assert.ok(g.quests.accept(c).ok);
  const t = g.map.tokens.find((x) => x.quest === c.id); assert.ok(t && t.kind === 'bounty', 'цель не появилась'); assert.ok(g.map.visible(t), 'цель не видна на карте'); const m = g.quests.marker(c.id); assert.ok(m && m.token === t.id);
  const b = g.attackToken(t, { crime: 'none' }); assert.equal(g.mode, 'battle'); const s = g.ships.find((x) => x.quest && x.quest.id === c.id); assert.ok(s, 'в бою нет цели'); g.combat.damage(s, 1e6, 0, 0, g.player); run(g, 1); assert.equal(done, 1); void b;
  for (const o of [...g.ships]) if (!o.squad && o.state === 'ok') g.combat.damage(o, 1e6, 0, 0, g.player); run(g, 1); const sum = g.leaveBattle(); assert.equal(sum.result, 'won'); assert.ok(!g.map.tokens.includes(t));
});
test('конвой: купец идёт в ордере, замедляет флот, в порту платят; гибель купца — провал', () => {
  const g = makeGame(); quiet(g); let done = 0, fail = 0; g.on('quest', (w) => { if (w === 'done') done++; if (w === 'fail') fail++; });
  const c = offers(g, (x) => x.type === 'escort')[0]; assert.ok(c); assert.ok(g.quests.accept(c).ok); assert.equal(g.profile.convoy.length, 1); assert.ok(!g.quests.accept(offers(g, (x) => x.type === 'escort')[0]).ok, 'два конвоя сразу');
  g.enterBattle(g.map.fleet.x, g.map.fleet.z, { kind: 'attack' }); g.startBattle({ tokens: [] }); const ally = g.ships.find((s) => s.quest && s.quest.ally); assert.ok(ally, 'купца нет в бою'); assert.ok(!g.hostile(g.player, ally)); run(g, 3); g.leaveBattle(); assert.equal(g.profile.convoy.length, 1);
  g.enterPort(g.world.portById[c.to]); assert.equal(done, 1); assert.equal(g.profile.convoy.length, 0); g.leavePort();
  const c2 = offers(g, (x) => x.type === 'escort')[0]; assert.ok(g.quests.accept(c2).ok); g.startBattle({ tokens: [] }); const a2 = g.ships.find((s) => s.quest && s.quest.ally); g.combat.damage(a2, 1e6, 0, 0, null); run(g, 1); assert.equal(fail, 1); assert.equal(g.profile.convoy.length, 0);
});
test('промер глубин, охота и осада закрываются по делу', () => {
  const g = makeGame(); quiet(g); g.profile.wars = ['england|spain']; let done = 0; g.on('quest', (w) => { if (w === 'done') done++; });
  const sv = offers(g, (x) => x.type === 'survey')[0]; assert.ok(g.quests.accept(sv).ok); const q = g.profile.contracts[0];
  for (const a of q.pts) assert.ok(sailTo(g, a.x, a.z), 'до вехи не дойти'); assert.equal(done, 1, 'промер не засчитан');
  const sg = offers(g, (x) => x.type === 'siege')[0]; assert.ok(sg, 'нет осады'); assert.ok(g.quests.accept(sg).ok); const f = g.forts.find((x) => x.port === sg.target); f.hp = 1; g.hitFort(f, { x: f.x, y: f.y, z: f.z, dmg: 50, ammo: 'round', owner: g.player }); assert.equal(done, 2, 'осада не засчитана');
  const h = offers(g, (x) => x.type === 'hunt' && x.foe === 'pirates')[0]; if (h) { assert.ok(g.quests.accept(h).ok); for (let i = 0; i < h.n; i++) g.quests.onDefeated({ nation: 'pirates', role: 'pirate' }); assert.equal(done, 3); }
});
test('контрабандный контракт: груз опечатан, досмотр проваливает дело', () => {
  const g = makeGame(); quiet(g); let fail = 0, done = 0; g.on('quest', (w) => { if (w === 'fail') fail++; if (w === 'done') done++; }); g.player.mods.hold = 3; g.refreshCaptain();
  const c = offers(g, (x) => x.type === 'smuggle' && x.qty <= g.squadFree())[0]; assert.ok(c, 'нет контрабандных контрактов'); assert.ok(g.quests.accept(c).ok); assert.equal(g.cargoCount('contraband'), c.qty);
  const t = token(g, 'patrol', { nation: 'spain', nosy: true }); const h = { token: t, forced: true }, info = g.meet.info(h); assert.ok(info.inspect); const r = g.meet.choose(h, 'submit'); assert.ok(r.done && /конфиск/i.test(r.text), r.text); assert.equal(fail, 1); assert.equal(g.cargoCount('contraband'), 0);
  const c2 = offers(g, (x) => x.type === 'smuggle' && x.qty <= g.squadFree())[0]; assert.ok(g.quests.accept(c2).ok); g.rng.chance = () => false; /* таможня в этот раз смотрит в другую сторону */ g.enterPort(g.world.portById[c2.to]); assert.equal(done, 1); assert.ok(g.profile.stats.smuggled >= c2.qty);
});
test('сюжет проходится до конца и нигде не обрывается, именные враги появляются на карте', () => {
  const g = makeGame(); quiet(g); let v = 0; g.on('victory', () => v++); let i = 0;
  while (!g.quests.story.end && i++ < 30) {
    const t = g.quests.story; assert.ok(t.title && t.text && t.goal, t.id); g.quests.trackedInfo();
    if (t.id === 'pirate') { const tk = g.map.tokens.find((x) => x.story); assert.ok(tk, 'сюжетный пират не появился'); assert.ok(g.map.visible(tk)); const m = g.quests.marker('story'); assert.ok(m && m.token === tk.id); }
    if (t.elite) { const tk = g.map.tokens.find((x) => x.ships.some((e) => e.elite === t.elite)); assert.ok(tk, `${t.elite} не появился`); assert.equal(tk.kind, 'elite'); assert.equal(tk.ships.length, 1 + ELITES[t.elite].escorts.length); assert.ok(g.map.visible(tk)); assert.ok(g.world.navOk(tk.x, tk.z)); }
    g.quests.advance();
  }
  assert.equal(g.profile.story, STORY.length - 1); assert.equal(v, 1); assert.ok(!g.map.tokens.some((x) => x.story)); g.quests.trackedInfo(); g.quests.marker(); g.quests.markers();
});
test('срок контракта на доске и в журнале один и тот же, а доставка в журнале говорит про трюм', () => {
  const g = makeGame(); quiet(g); g.env.day = 5; let extra = 0;
  for (let i = 0; i < 400; i++) { g.env.clock = (i * 0.61803) % 1; for (const d of [8, 30, 45]) if (g.quests.daysLeft({ deadline: g.now + d }) !== d) extra++; }
  assert.equal(extra, 0, 'дробные сутки добавили лишний день'); g.env.clock = 0.307491677895254;
  const c = offers(g, (x) => x.type === 'bounty')[0]; assert.ok(c); assert.ok(g.quests.accept(c).ok); assert.equal(g.quests.daysLeft(g.profile.contracts[0]), c.days);
  const d = offers(g, (x) => x.type === 'deliver' && x.qty <= g.squadFree())[0]; assert.ok(d); assert.match(d.text, /на причале/); assert.ok(g.quests.accept(d).ok);
  const q = g.profile.contracts.find((x) => x.id === d.id); assert.match(q.text, /в трюме под печатью/); assert.ok(q.text.includes(g.world.portById[d.to].name)); assert.equal(g.quests.daysLeft(q), d.days);
});
test('награды за задания в итогах боя идут отдельно от добычи', () => {
  const g = makeGame(); quiet(g); const c = offers(g, (x) => x.type === 'bounty')[0]; assert.ok(g.quests.accept(c).ok); const t = g.map.tokens.find((x) => x.quest === c.id);
  g.attackToken(t, { crime: 'none' }); const s = g.ships.find((x) => x.quest && x.quest.id === c.id); g.combat.damage(s, 1e6, 0, 0, g.player); run(g, 1);
  for (const o of [...g.ships]) if (!o.squad && o.state === 'ok') g.combat.damage(o, 1e6, 0, 0, g.player); run(g, 1); const sum = g.leaveBattle();
  assert.equal(sum.reward, c.reward, 'награда не записана в итоги'); assert.ok(sum.gold >= sum.reward, 'в общий приход награда тоже входит');
});
test('сюжетный пират: бой с ним двигает сюжет', () => {
  const g = makeGame(); quiet(g); while (g.quests.story.id !== 'pirate') g.quests.advance(); const t = g.map.tokens.find((x) => x.story); assert.ok(t);
  assert.ok(g.map.pursue(t)); let enc = null; g.on('encounter', (h) => { enc = h; }); g.map.advance(12); assert.ok(enc && enc.token === t, 'не догнали'); const info = g.meet.info(enc); assert.ok(info.options.some((o) => o.id === 'fight'));
  assert.ok(g.meet.choose(enc, 'fight').battle); assert.equal(g.mode, 'battle'); const s = g.ships.find((x) => !x.squad); assert.equal(s.cls.id, 'tartane'); g.combat.damage(s, 1e6, 0, 0, g.player); run(g, 1); assert.equal(g.quests.story.id, 'officer'); g.leaveBattle(); assert.equal(g.mode, 'map');
});
test('обучение проходится целиком: бой, потом карта', () => {
  const g = makeGame({ tutorial: true }); const seen = []; g.on('tutorial', (t) => t && seen.push(t.step)); assert.equal(g.mode, 'battle'); assert.equal(g.quests.tut.step, 'steer'); for (const k in TUTORIAL_TEXT) assert.ok(TUTORIAL_TEXT[k].title && TUTORIAL_TEXT[k].text, k);
  run(g, 260, (time) => { const t = g.quests.tut, s = g.player; if (!t || t.step === 'course') return true; if (t.step === 'steer') g.steer(s.yaw + 0.5); else if (t.step === 'sails') g.setSails(1); else if (t.step === 'buoy') g.steer(Math.atan2(t.x - s.x, t.z - s.z)); else if (t.step === 'target' && t.dummy) { g.selectTarget(t.dummy); const a = Math.atan2(t.dummy.x - s.x, t.dummy.z - s.z), d = Math.hypot(t.dummy.x - s.x, t.dummy.z - s.z); g.steer(d > 70 ? a : a + 1.5); if (Math.round(time * 60) % 30 === 0) g.fire({ tight: 0.5 }); } else if (t.step === 'loot') { const f = g.floats.find((q) => q.type === 'loot'); if (f) g.steer(Math.atan2(f.x - s.x, f.z - s.z)); } });
  assert.equal(g.quests.tut && g.quests.tut.step, 'course', `застряли на ${g.quests.tut && g.quests.tut.step}, прошли ${seen}`); assert.equal(g.mode, 'map');
  const home = g.world.portById[g.profile.home], m = g.quests.marker(); assert.equal(m.port, home.id); assert.ok(g.map.courseToPort(home)); g.map.advance(0.05); assert.equal(g.quests.tut.step, 'dock'); g.map.advance(20);
  assert.equal(g.quests.tut, null, `застряли на ${g.quests.tut && g.quests.tut.step}`); assert.equal(g.docked.id, home.id); assert.ok(g.profile.story >= 1); assert.deepEqual(seen, ['sails', 'buoy', 'target', 'loot', 'course', 'dock']);
});
test('учебный полигон стоит на чистой воде, а мель на обучении не портит корпус', () => {
  for (const nation of CROWNS) for (const rng of [0, 1]) {
    const g = makeGame({ tutorial: true, nation, rng }), W = g.world, s = g.player; assert.equal(g.battle.kind, 'sandbox');
    let free = 0; for (let r = 20; r <= 300; r += 20) { let ok = true; for (let i = 0; i < 24 && ok; i++) ok = W.depth(s.x + Math.sin(i * 0.2618) * r, s.z + Math.cos(i * 0.2618) * r) > 6; if (!ok) break; free = r; }
    assert.ok(free >= 120, `${nation}: вокруг старта всего ${free} м чистой воды`);
    // Буй и мишень тоже не жмутся к берегу
    g.steered = 1; run(g, 1.5); g.setSails(1); run(g, 0.2); const t = g.quests.tut; assert.equal(t.step, 'buoy'); assert.ok(W.depth(t.x, t.z) > 8 && W.clearLine(s.x, s.z, t.x, t.z), `${nation}: буй за берегом`);
  }
  const g = makeGame({ tutorial: true }), s = g.player; let hits = 0; g.on('ground', () => hits++);
  s.onGround(12); assert.equal(hits, 1); assert.equal(s.hull, s.stats.hull, 'мель на обучении ранит');
  g.quests.skipTutorial(); g.enterBattle(s.x, s.z, { kind: 'attack' }); g.env.time += 5; g.player.onGround(12); assert.ok(g.player.hull < g.player.stats.hull, 'вне обучения мель должна ранить');
});
test('учебную мишень тараном не взять: урок про залп засчитывает только залп', () => {
  const g = makeGame({ tutorial: true }), s = g.player, t = g.quests.tut; g.steered = 1; run(g, 1.5); g.setSails(1); run(g, 0.2); assert.equal(t.step, 'buoy');
  s.x = t.x; s.z = t.z; run(g, 0.5); assert.equal(t.step, 'target'); const d = t.dummy; assert.ok(d && d.role === 'dummy');
  // Идём в мишень полным ходом
  const hull = s.hull; let crashes = 0; g.on('crash', () => crashes++);
  for (let i = 0; i < 3; i++) { const a = Math.atan2(d.x - s.x, d.z - s.z); s.x = d.x - Math.sin(a) * 26; s.z = d.z - Math.cos(a) * 26; s.yaw = a; s.vx = Math.sin(a) * 11; s.vz = Math.cos(a) * 11; s.heading = a; run(g, 2.5); }
  assert.ok(crashes > 0, 'тарана не было'); assert.equal(t.step, 'target', 'таран засчитан за выстрел'); assert.equal(d.state, 'ok'); assert.equal(d.hull, d.stats.hull > 80 ? 80 : d.hull); assert.equal(s.hull, hull, 'таран мишени ранит новичка');
  g.combat.damage(d, 1e5, 0, 0, s); run(g, 1); assert.notEqual(t.step, 'target', 'после попадания урок не закрылся');
});
test('клады: карта ведёт к месту, где можно копать', () => {
  const g = makeGame(); quiet(g); for (let i = 0; i < 3; i++) { const m = g.addTreasureMap(); assert.ok(m); assert.ok(g.world.navOk(m.x, m.z), 'клад на берегу'); } const m = g.profile.maps[0];
  let site = null; g.on('digSite', (x) => { site = x; }); assert.ok(sailTo(g, m.x, m.z, { kind: 'dig', x: m.x, z: m.z })); assert.equal(site, m, 'не дошли до клада'); assert.equal(g.diggable(), m); const r = g.dig(m); assert.ok(r.gold > 0); assert.ok(!g.profile.maps.includes(m)); assert.equal(g.profile.stats.treasure, 1);
});
test('карта клада находится всегда, пока есть свободные острова', () => {
  const g = makeGame(); quiet(g); const n = g.world.wild.length;
  for (let r = 0; r < 6; r++) { g.profile.maps = []; for (let i = 0; i < Math.min(n, 30); i++) { const m = g.addTreasureMap(); assert.ok(m, `круг ${r}, карта ${i}`); const s = g.world.wild.find((w) => w.id === m.island); assert.ok(Math.hypot(m.x - s.x, m.z - s.z) < s.r * 2.5); } }
});
test('находки в море: каждый вариант даёт внятный исход', () => {
  for (const kind of Object.keys(SEA_EVENTS)) for (const o of SEA_EVENTS[kind].options) for (let i = 0; i < 4; i++) {
    const g = makeGame(); quiet(g); g.profile.gold = 5000; const f = g.map.fleet, q = g.map.addPoi(kind, f.x + 30, f.z, 5); g.map.hold = { poi: q };
    const text = g.resolveEvent(kind, o.id, q); assert.ok(typeof text === 'string' && text.length > 8, `${kind}/${o.id}: «${text}»`); assert.ok(!/undefined|NaN/.test(text), text); assert.equal(g.map.hold, null); assert.ok(!g.map.pois.includes(q)); assert.ok(g.player.crew <= g.player.stats.crew); assert.ok(g.profile.gold >= 0);
  }
  assert.ok(Object.keys(SEA_EVENTS).length >= 7); void CROWNS;
});
