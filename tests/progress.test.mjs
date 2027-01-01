import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGame, run, calm } from './helpers.mjs';
import { Game } from '../src/sim/game.js';
import { PERKS, RELICS, OFFICERS } from '../src/data/captain.js';
import { PORT_BY_ID } from '../src/data/ports.js';
import { STORY } from '../src/data/story.js';
import { MAX_CONTRACTS } from '../src/sim/quests.js';

test('сохранение переживает загрузку без потерь', () => {
  const g = makeGame({ nation: 'france', name: 'Проба' }); g.profile.gold = 50000; g.profile.rep.france = 60; const p = g.world.ports.find((x) => x.kind === 'capital' && x.nation === 'france'); g.enterPort(p); g.port.buyShip(p.id, 'brig', 'squad'); g.port.upgrade(p.id, g.player, 'hull'); const q = g.quests.board(p.id)[0]; g.quests.accept(q); g.port.buy(p.id, p.prod[0], 5); g.leavePort(); run(g, 3);
  const a = g.save(), h = new Game(1717); h.load(a); const b = h.save(), A = JSON.parse(a), B = JSON.parse(b); assert.deepEqual(B.profile, A.profile); assert.equal(B.squad.length, A.squad.length); assert.equal(h.player.name, g.player.name); assert.equal(h.cargoCount(p.prod[0]), g.cargoCount(p.prod[0])); run(h, 5); assert.equal(h.player.state, 'ok');
});
test('повреждённое сохранение бросает ошибку, а не портит игру молча', () => { const g = new Game(1717); assert.throws(() => g.load('{"v":1')); assert.throws(() => g.load('{}')); });
test('каждый талант, реликвия и офицер что-то меняет', () => {
  const snap = (g) => JSON.stringify([g.captainFxRaw, g.captain, g.player.stats, g.squadMax]);
  for (const b of Object.values(PERKS)) { const g = makeGame(); g.profile.points = 9; for (const x of b.list) { const s = snap(g); assert.ok(g.takePerk(x.id), x.id); assert.notEqual(snap(g), s, `${x.name} не действует`); } }
  for (const id of Object.keys(RELICS)) { const g = makeGame(), s = snap(g); g.giveRelic(id); if (!g.profile.relicsOn.includes(id)) g.toggleRelic(id); assert.notEqual(snap(g), s, `${RELICS[id].name} не действует`); }
  for (const id of Object.keys(OFFICERS)) { const g = makeGame(), s = snap(g); g.profile.officers[id] = { name: 'Тест', level: 3 }; g.refreshCaptain(); assert.notEqual(snap(g), s, `${OFFICERS[id].name} не действует`); }
});
test('контракты: лимит, доставка, срок', () => {
  const g = makeGame(); calm(g); g.profile.gold = 9000; let done = 0, fail = 0; g.on('quest', (w) => { if (w === 'done') done++; if (w === 'fail') fail++; });
  const all = []; for (const p of g.world.ports) for (const c of g.quests.board(p.id)) all.push(c); assert.ok(all.length > 30, `предложений ${all.length}`); const types = new Set(all.map((c) => c.type)); assert.ok(types.size >= 5, [...types].join());
  for (const c of all) { assert.ok(c.reward > 0 && c.title && c.text, JSON.stringify(c)); assert.ok(!/undefined|NaN/.test(c.title + c.text), c.title); }
  const d = all.find((c) => c.type === 'deliver' && c.qty <= g.squadFree()); const r = g.quests.accept(d); assert.ok(r.ok, r.msg); const gold = g.profile.gold; g.enterPort(PORT_BY_ID[d.to] ? g.world.portById[d.to] : null); assert.equal(done, 1); assert.ok(g.profile.gold > gold); g.leavePort();
  let n = 0; for (const c of all) { if (c === d || c.type === 'deliver' || c.type === 'escort') continue; if (g.quests.accept(c).ok) n++; } assert.ok(n <= MAX_CONTRACTS && g.profile.contracts.length <= MAX_CONTRACTS);
});
test('сюжет проходится до конца и нигде не обрывается', () => { const g = makeGame(); let v = 0; g.on('victory', () => v++); let i = 0; while (!g.quests.story.end && i++ < 30) { const t = g.quests.story; assert.ok(t.title && t.text && t.goal, t.id); g.quests.advance(); } assert.equal(g.profile.story, STORY.length - 1); g.quests.trackedInfo(); g.quests.marker(); });
test('обучение проходится целиком', () => {
  const g = makeGame({ tutorial: true }); g.spawner.step = () => {}; const seen = []; g.on('tutorial', (t) => t && seen.push(t.step)); const s = g.player;
  run(g, 260, (time) => { const t = g.quests.tut; if (!t) return true; if (t.step === 'steer') g.steer(s.yaw + 0.5); else if (t.step === 'sails') g.setSails(1); else if (t.step === 'buoy') g.steer(Math.atan2(t.x - s.x, t.z - s.z)); else if (t.step === 'target' && t.dummy) { g.selectTarget(t.dummy); const a = Math.atan2(t.dummy.x - s.x, t.dummy.z - s.z), d = Math.hypot(t.dummy.x - s.x, t.dummy.z - s.z); g.steer(d > 70 ? a : a + 1.5); if (Math.round(time * 60) % 30 === 0) g.fire({ tight: 0.5 }); } else if (t.step === 'loot') { const f = g.floats.find((q) => q.type === 'loot'); if (f) g.steer(Math.atan2(f.x - s.x, f.z - s.z)); } else if (t.step === 'dock') { const p = g.dockable(); if (p) g.enterPort(p); else if (!g.autopilot) { const m = g.quests.marker(); const q = g.world.ports.find((x) => x.kind === 'capital' && x.nation === 'england'); g.sailTo(m ? m.x : q.dockX, m ? m.z : q.dockZ, q); } } });
  assert.equal(g.quests.tut, null, `застряли на ${g.quests.tut && g.quests.tut.step}, прошли ${seen}`); assert.ok(g.profile.story >= 1);
});
test('клады: карта ведёт к месту, где можно копать', () => { const g = makeGame(); calm(g); for (let i = 0; i < 12; i++) { g.addTreasureMap(); const m = g.profile.maps[g.profile.maps.length - 1]; assert.ok(m); assert.ok(g.world.navOk(m.x, m.z), 'клад на берегу'); } const m = g.profile.maps[0]; g.player.x = m.x; g.player.z = m.z; assert.equal(g.diggable(), m); const r = g.dig(m); assert.ok(r.gold > 0); assert.ok(!g.profile.maps.includes(m)); });
test('карта клада находится всегда, пока есть свободные острова', () => {
  const g = makeGame(); calm(g); const n = g.world.wild.length;
  for (let r = 0; r < 12; r++) { g.profile.maps = []; for (let i = 0; i < Math.min(n, 30); i++) { const m = g.addTreasureMap(); assert.ok(m, `круг ${r}, карта ${i}`); const s = g.world.wild.find((w) => w.id === m.island); assert.ok(Math.hypot(m.x - s.x, m.z - s.z) < s.r * 2.5); } }
});
