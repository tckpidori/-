import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMap, reachable, ROWS } from '../js/map.js';
import * as R from '../js/run.js';
import { GIFTS } from '../js/data.js';
import { createWorld, step } from '../js/world.js';
import { makeEnemy } from '../js/enemies.js';
import { playRun } from '../tools/bot.mjs';

test('карта: из любого узла есть путь к боссу, пути не пересекаются, один сид даёт одну карту', () => {
  for (let seed = 0; seed < 400; seed++) {
    const map = makeMap(seed);
    assert.equal(map.length, ROWS + 1);
    assert.ok(reachable(map, null).length >= 2);
    map.slice(0, ROWS).forEach((row, r) => row.forEach((n, c) => {
      if (!n) return;
      assert.ok(n.next.length, `тупик ${seed}/${r}/${c}`);
      for (const to of n.next) assert.ok(map[r + 1][to], `путь в пустоту ${seed}/${r}/${c}`);
      if (r < ROWS - 1) for (const to of n.next) if (to > c) assert.ok(!row[to]?.next.includes(c), 'пересечение');
    }));
    assert.ok(map[0].every((n) => !n || n.type === 'fight'));
    assert.ok(map[ROWS - 1].every((n) => !n || n.type === 'rest'));
  }
  assert.deepEqual(makeMap(7), makeMap(7));
});

test('дары: без повторов, не выше предела, цена снимает свечу, у элиты кровавый бесплатен', () => {
  for (let seed = 1; seed < 200; seed++) {
    const run = { ...R.newRun(seed), at: { row: 3, col: 1 }, gifts: { pull: 1, needle: 5 } };
    for (const type of ['fight', 'elite']) {
      const o = R.offer(run, type);
      assert.equal(new Set(o.map((x) => x.id)).size, 3);
      assert.ok(o.every((x) => x.id !== 'pull' && x.id !== 'needle'));
      assert.deepEqual(o, R.offer(run, type));
      if (type === 'elite') assert.ok(o.some((x) => GIFTS[x.id].blood) && o.every((x) => x.price === 0));
    }
  }
  const run = R.newRun(1);
  R.takeGift(run, { id: 'triad', price: 1 });
  assert.deepEqual([run.max, run.hp, run.gifts.triad], [5, 5, 1]);
  assert.equal(R.canPay({ max: 2 }, 1), false);
  assert.equal(R.canPay({ max: 2 }, 0), true);
});

test('сделки алтаря не убивают и не дают невозможного', () => {
  const run = { ...R.newRun(5), at: { row: 2, col: 0 }, hp: 2 };
  assert.equal(R.altarDeal(run, 'feed'), null);
  assert.equal(R.altarDeal(run, 'swap'), null);
  assert.equal(R.altarDeal({ ...run, hp: 1 }, 'rob'), null);
  assert.equal(run.hp, 2);
});

test('сохранение: верное читается, битое и подделанное отбрасывается', () => {
  const map = makeMap(9), col = reachable(map, null)[0];
  const good = { ...R.newRun(9), at: { row: 0, col }, path: [col], phase: 'node', gifts: { needle: 2 } };
  assert.deepEqual(R.parseRun(JSON.stringify(good)), good);
  const bad = [null, '', '{', '[]', 'null', '{"v":0}'].concat(
    [{ hp: 0 }, { hp: 99 }, { max: 50 }, { phase: 'win' }, { at: { row: 99, col: 0 } }, { at: null }, { gifts: { nope: 1 } }, { gifts: { needle: 99 } }, { gifts: null }, { teeth: -1 }, { v: 2 }]
      .map((x) => JSON.stringify({ ...good, ...x })));
  for (const s of bad) assert.equal(R.parseRun(s), null, String(s));
  assert.ok(JSON.stringify({ ...good, gifts: Object.fromEntries(Object.keys(GIFTS).map((k) => [k, 1])) }).length < 4096, 'предел CloudStorage');
});

const arena = (extra = {}) => {
  const run = { ...R.newRun(3), at: { row: 0, col: 0 }, ...extra };
  const w = createWorld(run, { type: 'fight', row: 0, col: 0 });
  w.waves = [[]]; w.wave = 1; w.hero.inv = 0;
  return w;
};
const idle = { x: 0, y: 0, dash: false };

test('удар гасит одну свечу и даёт передышку, рывок спасает', () => {
  const w = arena();
  const e = makeEnemy(w, 'kostyak', w.hero.x + 4, w.hero.y);
  e.hp = e.top = 1e6;
  w.enemies.push(e);
  step(w, idle, 1 / 60);
  assert.equal(w.run.hp, 5);
  for (let i = 0; i < 30; i++) step(w, idle, 1 / 60);
  assert.equal(w.run.hp, 5);

  const d = arena();
  d.bolts.push({ x: d.hero.x, y: d.hero.y - 2, vx: 0, vy: 0, r: 3, life: 1, by: 'plach' });
  d.enemies.push({ ...makeEnemy(d, 'kostyak', 40, 60), hp: 1e6 });
  step(d, { x: 0, y: -1, dash: true }, 1 / 60);
  assert.equal(d.run.hp, 6);
});

test('полная чаша бьёт вокруг и стирает снаряды, третья Жатва с Причастием лечит', () => {
  const w = arena({ cup: 16, hp: 3, novas: 2, gifts: { communion: 1 } });
  const e = makeEnemy(w, 'bloat', w.hero.x, w.hero.y - 50);
  w.enemies.push(e);
  w.bolts.push({ x: w.hero.x + 30, y: w.hero.y - 20, vx: 0, vy: 0, r: 3, life: 5 });
  const hp = e.hp;
  step(w, idle, 1 / 60);
  assert.ok(e.hp < hp);
  assert.equal(w.bolts.length, 0);
  assert.deepEqual([w.run.cup, w.run.hp], [0, 4]);
});

test('один сид и одни действия дают один и тот же забег', () => {
  const a = playRun(11, 0.5), b = playRun(11, 0.5);
  assert.deepEqual(a, b);
});

test('бот проходит 24 забега без зависаний, сложность в разумных пределах', () => {
  const res = Array.from({ length: 24 }, (_, i) => playRun(500 + i, 0.5));
  const wins = res.filter((r) => r.win).length;
  assert.ok(wins >= 6 && wins <= 22, `побед ${wins} из 24`);
  assert.ok(res.every((r) => r.win || r.log.at(-1).row > 1), 'смерть в первых двух рядах');
});
