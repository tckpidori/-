// Долгая игра: бот-капитан живёт несколько недель теми же методами, что и интерфейс.
// Тест ловит падения и испорченное состояние, а не проверяет баланс по цифрам.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/sim/game.js';
import { Bot } from './bot.mjs';

const career = (style, nation, seed, days) => { const g = new Game(1717, seed); g.newGame({ nation }); g.quests.skipTutorial(); const bot = new Bot(g, { style }); bot.run(days); return { g, bot }; };
// В профиле и на кораблях не должно появиться ни NaN, ни отрицательных запасов
function sane(g) {
  const p = g.profile, bad = [];
  const walk = (o, path, depth) => { if (depth > 6 || o == null) return; for (const k in o) { const v = o[k]; if (typeof v === 'number') { if (!Number.isFinite(v)) bad.push(`${path}.${k} = ${v}`); } else if (typeof v === 'object') walk(v, `${path}.${k}`, depth + 1); } };
  // Сохранение — строка JSON, а в ней NaN молча превращается в null, поэтому смотрим живые объекты
  walk({ profile: p, squad: g.squad.map((x) => ({ hull: x.hull, sails: x.sails, crew: x.crew, cargo: x.cargo, stats: x.stats, x: x.x, z: x.z })), map: g.map.serialize(), eco: g.eco.serialize() }, 'state', 0);
  assert.deepEqual(bad, []);
  assert.ok(p.gold >= 0 && p.food >= 0 && p.morale >= 0 && p.morale <= 100 && p.drill >= 0 && p.drill <= 100, 'запасы и настрой в пределах');
  for (const s of g.squad) { assert.ok(s.hull > 0 && s.hull <= s.stats.hull + 1e-6, `корпус ${s.hull}/${s.stats.hull}`); assert.ok(s.crew >= 1 && s.crew <= s.stats.crew + 1e-6, `экипаж ${s.crew}/${s.stats.crew}`); assert.ok(s.cargoUsed <= s.stats.cargo + 1e-6, `трюм ${s.cargoUsed}/${s.stats.cargo}`); for (const k in s.cargo) assert.ok(s.cargo[k] > 0, `груз ${k}: ${s.cargo[k]}`); }
}

test('купец-бот торгует шесть недель: порты, сделки, контракты, и ничего не ломается', () => {
  const { g, bot } = career('trader', 'holland', 3, 45);
  assert.ok(g.day >= 45); assert.ok(bot.n.ports >= 5, `портов ${bot.n.ports}`); assert.ok(bot.n.deals >= 8, `сделок ${bot.n.deals}`); assert.ok(g.profile.stats.profit > 0, 'торговля в убыток');
  sane(g);
  const h = new Game(1717, 1); h.load(g.save()); assert.equal(h.profile.gold, g.profile.gold); assert.equal(h.squad.length, g.squad.length); h.map.advance(1); sane(h);
});
test('капер-бот воюет шесть недель: встречи, бои, призы, и состояние остаётся целым', () => {
  const { g, bot } = career('fighter', 'england', 8, 45);
  assert.ok(g.day >= 45); assert.ok(bot.n.ports >= 4, `портов ${bot.n.ports}`); assert.equal(g.mode, 'map');
  sane(g);
});
