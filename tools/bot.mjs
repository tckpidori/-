// Простой бот: уклоняется, стреляет автоатакой, берёт случайные дары. Нужен для тестов и подбора баланса.
import { rng, hash, pick } from '../js/rng.js';
import { makeMap, reachable } from '../js/map.js';
import * as R from '../js/run.js';
import { createWorld, step } from '../js/world.js';
import { boxSolid, sees } from '../js/grid.js';

const DIRS = Array.from({ length: 16 }, (_, i) => [Math.cos((i * Math.PI) / 8), Math.sin((i * Math.PI) / 8)]);

export function think(w, skill) {
  const h = w.hero;
  // никого не видно: бродим, иначе бот вечно кружит с врагом вокруг одной колонны
  if (w.enemies.length && !w.enemies.some((e) => sees(w.grid, h.x, h.y, e.x, e.y)) && w.rand2() < 0.5) {
    const [x, y] = pick(w.rand2, DIRS);
    return { x, y, dash: false };
  }
  let best = [0, 0], bs = -Infinity, now = 0;
  for (const [x, y] of [[0, 0], ...DIRS]) {
    let s = 0;
    for (const k of [0.12, 0.3, 0.5]) {
      const px = h.x + x * w.st.speed * k, py = h.y + y * w.st.speed * k;
      if (boxSolid(w.grid, px, py, 4)) s -= 40;
      for (const b of w.bolts) {
        const d = Math.hypot(b.x + b.vx * k - px, b.y + b.vy * k - py);
        if (d < 16) s -= (16 - d) * 6;
      }
      for (const e of w.enemies) {
        const lead = e.s === 'leap' || e.s === 'charge' ? 200 : e.speed;
        const a = e.s === 'aim' || e.s === 'leap' || e.s === 'charge' ? e.ang : Math.atan2(h.y - e.y, h.x - e.x);
        const d = Math.hypot(e.x + Math.cos(a) * lead * k - px, e.y + Math.sin(a) * lead * k - py) - e.r;
        if (d < 34) s -= (34 - d) * 2.4;
        else if (d > 95) s -= (d - 95) * 0.06;
      }
      for (const z of w.zones) if (Math.hypot(z.x - px, z.y - py) < z.r + 6) s -= 60;
    }
    for (const d of w.drops) s -= Math.min(60, Math.hypot(d.x - h.x - x * 12, d.y - h.y - y * 12)) * 0.02;
    s -= Math.hypot(h.x + x * 20 - 120, h.y + y * 20 - 190) * 0.05;
    if (!x && !y) now = s;
    if (s > bs) { bs = s; best = [x, y]; }
  }
  return { x: best[0], y: best[1], dash: now < -90 && w.rand2() < skill };
}

export function playRoom(run, node, skill = 0.5) {
  const w = createWorld(run, node);
  w.rand2 = rng(hash(run.seed, node.row, 999));
  let inp = { x: 0, y: 0, dash: false };
  for (let i = 0; w.state !== 'dead' && w.state !== 'clear'; i++) {
    if (i > 60 * 600) throw new Error(`комната не кончается: seed ${run.seed} ряд ${node.row} ${node.type}`);
    if (i % 9 === 0) inp = think(w, skill); // реакция около 0,15 с, как у человека
    step(w, inp, 1 / 60);
    inp.dash = false;
    w.events.length = 0;
    if (!Number.isFinite(w.hero.x + w.hero.y)) throw new Error('герой потерялся');
  }
  return w;
}

export function playRun(seed, skill) {
  const run = R.newRun(seed), map = makeMap(run.seed), r = rng(hash(seed, 5)), log = [];
  for (;;) {
    const row = run.at ? run.at.row + 1 : 0, col = pick(r, reachable(map, run.at));
    const { type } = map[row][col];
    run.at = { row, col };
    if (type === 'fight' || type === 'elite' || type === 'boss') {
      const hp = run.hp, w = playRoom(run, { type, row, col }, skill);
      log.push({ row, type, t: w.t, lost: hp - run.hp });
      if (w.state === 'dead') return { win: false, run, log, killer: w.killer };
      if (type === 'boss') return { win: true, run, log };
      R.reward(run, type);
      const o = R.offer(run, type).filter((g) => R.canPay(run, g.price) && (!g.price || run.max > 4));
      if (o.length) R.takeGift(run, pick(r, o));
    } else if (type === 'rest') {
      if (run.hp < run.max - 1) R.heal(run, 3); else R.addCandle(run);
    } else if (type === 'shop') {
      for (const s of R.shopStock(run)) if (run.teeth >= s.cost) {
        if (s.id === 'fire') { if (run.hp < run.max) { run.teeth -= s.cost; R.heal(run, 2); } }
        else { run.teeth -= s.cost; R.takeGift(run, { id: s.id, price: 0 }); }
      }
    } else R.altarDeal(run, pick(r, run.hp > 3 ? ['feed', 'swap', 'rob', 'light'] : ['light', 'leave']));
  }
}
