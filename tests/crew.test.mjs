import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGame, run, quiet, arena, foe } from './helpers.mjs';
import { createShip } from '../src/sim/ship.js';
import { OFFICERS, OFFICER_LIST, OFFICER_MAX, TRAITS } from '../src/data/captain.js';
import { MAX_OFFICERS, SAILOR_WAGE } from '../src/sim/crew.js';
import { MEN_PER_FOOD } from '../src/data/goods.js';

const mk = (o) => { const g = makeGame(o); quiet(g); return g; };
const addShip = (g, cls, crew = 40) => { const s = createShip(cls, { nation: g.profile.nation, role: 'player', capFx: g.captainFxRaw, crewCount: crew }); g.addToSquad(s); return s; };

test('сутки в море: жалованье по числу людей и офицеров, провизия по едокам', () => {
  const g = mk(); g.profile.gold = 1000; g.profile.food = 10; const men = g.crew.men, w = g.crew.wages(), f = g.crew.foodPerDay();
  assert.equal(w, Math.round(men * SAILOR_WAGE)); assert.ok(Math.abs(f - men / MEN_PER_FOOD) < 1e-9); g.newDay(); assert.equal(g.profile.gold, 1000 - w); assert.ok(Math.abs(g.profile.food - (10 - f)) < 1e-9); assert.equal(g.profile.stats.wages, w);
  g.crew.hire({ name: 'А', role: 'gunner', level: 3, trait: 'steady' }); assert.ok(g.crew.wages() > w, 'офицер служит даром'); const w3 = g.crew.wages(); g.profile.officers[0].trait = 'thrifty'; assert.ok(g.crew.wages() < w3 || TRAITS.thrifty.wage >= 1);
  addShip(g, 'brig', 90); assert.ok(g.crew.wages() > w3 + 20 && g.crew.foodPerDay() > f * 3); assert.ok(g.crew.foodCap() > 60); assert.ok(g.crew.foodDays() < 10);
});
test('нет денег — команда ропщет, нет еды — люди гибнут; запас в трюме спасает', () => {
  const g = mk(); g.profile.gold = 0; g.profile.food = 100; const m0 = g.profile.morale; let toasts = 0; g.on('toast', () => toasts++); g.newDay(); assert.ok(g.profile.morale < m0); assert.equal(g.profile.unpaid, 1); assert.ok(toasts > 0);
  const h = mk(); h.profile.gold = 5000; h.profile.food = 0; const c0 = h.player.crew, m1 = h.profile.morale; h.newDay(); assert.ok(h.player.crew < c0, 'голод никого не убил'); assert.ok(h.profile.morale <= m1 - 6);
  const k = mk(); k.profile.gold = 5000; k.profile.food = 0; k.loadCargo('food', 6); const c1 = k.player.crew; k.newDay(); assert.equal(k.player.crew, c1, 'при еде в трюме люди не должны гибнуть'); assert.ok(k.cargoCount('food') < 6, 'еда из трюма не тратится');
});
test('настрой меняет корабль: довольная команда заряжает быстрее, бунтующая — медленнее', () => {
  const g = mk(), r = (m) => { g.profile.morale = m; g.refreshCaptain(); return g.player.stats.reload; }; const hi = r(90), mid = r(60), low = r(25), bad = r(5); assert.ok(hi < mid && mid < low && low < bad, `${hi} ${mid} ${low} ${bad}`);
  for (const m of [5, 25, 60, 90]) assert.ok(g.crew.moraleName(m).length > 3); g.profile.drill = 0; g.refreshCaptain(); const a = g.player.stats.reload; g.profile.drill = 100; g.refreshCaptain(); assert.ok(g.player.stats.reload < a * 0.95, 'выучка не ускоряет перезарядку'); assert.ok(g.crew.drillName(90) !== g.crew.drillName(5));
});
test('бунт: команда забирает часть казны и уходит; старпом смягчает', () => {
  const g = mk(); g.profile.gold = 10000; addShip(g, 'brig', 100); let ev = null; g.on('mutiny', (e) => { ev = e; }); const men = g.crew.men; g.profile.morale = 3; g.rng.chance = () => true; g.newDay();
  assert.ok(ev && ev.gold > 0 && ev.men > 0, 'бунта не случилось'); assert.ok(g.profile.gold < 10000 - ev.gold + 1); assert.ok(g.crew.men < men); assert.ok(g.profile.morale > 30, 'после бунта настрой должен выправиться'); for (const s of g.squad) assert.ok(s.crew >= s.stats.crewMin - 1, 'увели больше, чем можно');
  const h = mk(); h.profile.gold = 10000; addShip(h, 'brig', 100); h.crew.hire({ name: 'С', role: 'mate', level: 4, trait: 'steady' }); let e2 = null; h.on('mutiny', (e) => { e2 = e; }); h.crew.mutiny(); assert.ok(e2.gold < ev.gold, 'старпом не помог'); assert.ok(e2.mate);
});
test('офицеры: штаб флагмана, капитаны кораблей, дубли не складываются', () => {
  const g = mk(); const s2 = addShip(g, 'brig', 90); g.refreshCaptain(); const base = g.player.stats.reload, b2 = s2.stats.reload, sk = s2.skill;
  const a = g.crew.hire({ name: 'А', role: 'gunner', level: 2, trait: 'steady' }).officer; const one = g.player.stats.reload; assert.ok(one < base && s2.stats.reload < b2, 'штабной канонир должен помогать всей эскадре');
  const b = g.crew.hire({ name: 'Б', role: 'gunner', level: 4, trait: 'steady' }).officer; const two = g.player.stats.reload; assert.ok(two < one, 'лучший канонир не заменил худшего'); assert.ok(g.crew.active(b) && !g.crew.active(a), 'дубль в штабе должен простаивать');
  g.crew.dismiss(a.id); assert.equal(g.player.stats.reload, two, 'дубль всё-таки действовал'); assert.ok(g.crew.assign(b.id, s2.uid).ok); assert.equal(g.crew.captainOf(s2), b); assert.ok(g.player.stats.reload > two, 'ушёл на другой корабль, а бонус остался');
  assert.ok(s2.stats.reload < b2, 'капитан не помогает своему кораблю'); assert.ok(s2.skill > sk, 'с капитаном корабль должен стрелять лучше'); assert.ok(g.crew.effect(b) === 2, 'капитан корабля действует вполсилы'); assert.ok(g.crew.text(b).length > 5);
  const c = g.crew.hire({ name: 'В', role: 'bosun', level: 1, trait: 'steady' }).officer; g.crew.assign(c.id, s2.uid); assert.equal(b.post, 'staff', 'двух капитанов на корабле быть не может'); assert.ok(!g.crew.assign(c.id, 'nope').ok);
  g.port.toDock(s2); assert.equal(c.post, 'staff', 'корабль ушёл в док, капитан остался на нём'); for (let i = 0; i < 20; i++) g.crew.hire({ name: `Н${i}`, role: OFFICER_LIST[i % OFFICER_LIST.length], level: 1 }); assert.equal(g.profile.officers.length, MAX_OFFICERS);
  for (const id of OFFICER_LIST) assert.ok(OFFICERS[id].name && OFFICERS[id].icon, id); for (const t in TRAITS) assert.ok(TRAITS[t].name && TRAITS[t].text, t);
});
test('офицеры растут в боях и в академии', () => {
  const g = mk(); g.profile.gold = 90000; const o = g.crew.hire({ name: 'А', role: 'gunner', level: 1, trait: 'steady' }).officer; let ups = 0; g.on('officerUp', () => ups++); g.crew.giveXp(g.crew.xpNeed(o) + 1); assert.equal(o.level, 2); assert.equal(ups, 1);
  const ac = g.world.ports.find((p) => (p.svc || []).includes('academy')), no = g.world.ports.find((p) => !(p.svc || []).includes('academy')); assert.ok(!g.port.train(no.id, o.id).ok); const gold = g.profile.gold; assert.ok(g.port.train(ac.id, o.id).ok); assert.equal(o.level, 3); assert.ok(g.profile.gold < gold);
  while (o.level < OFFICER_MAX) assert.ok(g.port.train(ac.id, o.id).ok); assert.ok(!g.port.train(ac.id, o.id).ok); g.crew.giveXp(1e6); assert.equal(o.level, OFFICER_MAX);
  const gifted = g.crew.hire({ name: 'Б', role: 'bosun', level: 1, trait: 'gifted' }).officer, plain = g.crew.hire({ name: 'В', role: 'cook', level: 1, trait: 'steady' }).officer; g.crew.giveXp(30); assert.ok(gifted.xp > plain.xp || gifted.level > plain.level, 'способный должен учиться быстрее');
});
test('бой отражается на команде: победа поднимает дух и выучку, потери дают раненых, бегство злит', () => {
  const g = mk(); arena(g, { me: 'brig' }); g.battle.locked = false; const f = foe(g, 'sloop', { role: 'pirate' }); const o = g.crew.hire({ name: 'А', role: 'gunner', level: 1, trait: 'steady' }).officer;
  const m0 = g.profile.morale, d0 = g.profile.drill; g.player.crew -= 20; g.combat.damage(f, 1e6, 0, 0, g.player); run(g, 1); const sum = g.leaveBattle(); assert.equal(sum.result, 'won'); assert.ok(sum.morale > 0 && g.profile.morale > m0); assert.ok(g.profile.drill > d0, 'выучка не выросла');
  assert.equal(sum.crewLost, 20); assert.equal(g.profile.wounded, 7); assert.ok(o.xp > 0 || o.level > 1, 'офицер не получил опыта'); const c = g.player.crew; g.profile.gold = 1e5; g.profile.food = 1e4; for (let i = 0; i < 30; i++) g.newDay(); assert.ok(g.player.crew > c, 'раненые не возвращаются в строй'); assert.ok(g.profile.wounded < 7);
  const h = mk(); h.profile.wounded = 10; h.player.crew = 5; h.profile.gold = 500; const hosp = h.world.ports.find((p) => (p.svc || []).includes('hospital')); assert.ok(h.port.hospital(hosp.id).ok); assert.equal(h.profile.wounded, 0); assert.equal(h.player.crew, 15); assert.equal(h.profile.gold, 470);
});
test('берег лечит дух: таверна, пир, ром, часовня, школа муштры', () => {
  const g = mk(); g.profile.gold = 20000; g.profile.morale = 40; g.profile.atSea = 12; const home = g.world.portById[g.profile.home]; g.enterPort(home); assert.ok(g.profile.morale > 40, 'заход в порт не радует'); assert.equal(g.profile.atSea, 0);
  let m = g.profile.morale; assert.ok(g.port.feast(home.id).ok); assert.ok(g.profile.morale > m); assert.ok(!g.port.feast(home.id).ok, 'пир каждый день'); m = g.profile.morale;
  assert.ok(!g.crew.issueRum().ok, 'ром из воздуха'); g.loadCargo('rum', 3); g.profile.morale = 50; assert.ok(g.crew.issueRum().ok); assert.ok(g.profile.morale > 50); assert.ok(g.cargoCount('rum') < 3); assert.ok(!g.crew.issueRum().ok, 'ром каждый день');
  const ch = g.world.ports.find((p) => (p.svc || []).includes('chapel')); g.profile.morale = 50; assert.ok(g.port.bless(ch.id).ok); assert.ok(g.profile.morale > 50); assert.ok(!g.port.bless(ch.id).ok);
  const dr = g.world.ports.find((p) => (p.svc || []).includes('drill')); const d = g.profile.drill; assert.ok(g.port.drillSchool(dr.id).ok); assert.ok(g.profile.drill > d + 10); assert.ok(!g.port.drillSchool(dr.id).ok);
  g.profile.drill = 80; g.player.crew = 10; g.port.hireCrew(home.id, g.player, 10); assert.ok(g.profile.drill < 60, 'новобранцы не разбавляют выучку');
  g.profile.morale = 20; g.profile.atSea = 5; const s = addShip(g, 'brig', 100), c = s.crew; g.crew.ashore(home, true); assert.ok(s.crew < c, 'при дурном настрое в порту должны сбегать');
});
test('долгое плавание утомляет: без берега настрой падает, кок и старпом помогают', () => {
  const g = mk(); g.profile.gold = 1e6; g.profile.food = 1e5; g.profile.morale = 70; for (let i = 0; i < 70; i++) g.crew.daily(); const tired = g.profile.morale; assert.ok(tired < 45, `после 70 суток в море настрой ${tired.toFixed(0)}`);
  const h = mk(); h.profile.gold = 1e6; h.profile.food = 1e5; h.crew.hire({ name: 'С', role: 'mate', level: 5, trait: 'steady' }); h.crew.hire({ name: 'К', role: 'cook', level: 5, trait: 'steady' }); const f0 = mk().crew.foodPerDay(); assert.ok(h.crew.foodPerDay() < f0, 'кок не экономит провизию');
  for (let i = 0; i < 70; i++) h.crew.daily(); assert.ok(h.profile.morale > tired + 5, `со старпомом ${h.profile.morale.toFixed(0)}, без ${tired.toFixed(0)}`);
});
test('команду можно переводить между кораблями; продажа корабля не топит людей', () => {
  const g = mk(); g.profile.gold = 1e5; const a = g.player, b = addShip(g, 'brig', 30); a.crew = 20; const r = g.port.moveCrew(b, a, 50); assert.ok(r.ok && r.n === 6, JSON.stringify(r)); assert.equal(a.crew, 26); assert.equal(b.crew, 24);
  const men = g.crew.men; b.crew = 50; a.crew = 5; assert.ok(g.port.sellShip(b).ok); assert.equal(a.crew, 26, 'люди с проданного корабля должны занять свободные койки'); void men;
});
