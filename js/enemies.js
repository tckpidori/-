import { T, GW, moveBody, sees, boxSolid, RW } from './grid.js';

// cost — цена в бюджете волны, row — с какого ряда карты появляется
export const ENEMIES = {
  kostyak: { hp: 24, speed: 33, r: 6, cost: 1, row: 0, w: 10, drops: 1 },
  plach: { hp: 20, speed: 27, r: 6, cost: 2, row: 0, w: 5, drops: 2 },
  hound: { hp: 22, speed: 46, r: 6, cost: 2, row: 1, w: 5, drops: 2 },
  bloat: { hp: 62, speed: 21, r: 8, cost: 3, row: 2, w: 3, drops: 3 },
  psalm: { hp: 44, speed: 20, r: 6, cost: 4, row: 4, w: 2, drops: 4 },
  abbot: { hp: 2500, speed: 30, r: 14, drops: 0 },
};

export function makeEnemy(w, type, x, y, champion = false) {
  const d = ENEMIES[type];
  const hp = d.hp * (type === 'abbot' ? 1 : 1 + 0.13 * w.node.row) * (champion ? 5.5 : 1);
  return {
    type, x, y, r: d.r, hp, top: hp, speed: d.speed * (champion ? 1.15 : 1), champion,
    s: 'walk', t: 0.6 + w.rand(), kx: 0, ky: 0, flash: 0, face: 1, bleed: 0, boneT: 0, fireT: 0,
    ring: 2.5, phase: 0, step: 0, ang: 0, n: 0,
  };
}

export function bolt(w, x, y, ang, speed, r = 3) {
  w.bolts.push({ x, y, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed, r, life: 6, by: w.actor });
}

export function ringOf(w, x, y, n, speed, from = 0) {
  for (let i = 0; i < n; i++) bolt(w, x, y, from + (i * Math.PI * 2) / n, speed);
}

const aim = (w, e) => Math.atan2(w.hero.y - e.y, w.hero.x - e.x);
const dist = (w, e) => Math.hypot(w.hero.x - e.x, w.hero.y - e.y);

function heading(w, e) {
  const h = w.hero;
  if (sees(w.grid, e.x, e.y, h.x, h.y, 7)) return aim(w, e);
  const tx = Math.floor(e.x / T), ty = Math.floor(e.y / T);
  let best = null, bd = Infinity;
  for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const d = w.field[(ty + oy) * GW + tx + ox];
    if (d >= 0 && d < bd) { bd = d; best = [tx + ox, ty + oy]; }
  }
  return best ? Math.atan2(best[1] * T + 8 - e.y, best[0] * T + 8 - e.x) : aim(w, e);
}

function go(w, e, ang, speed, dt) {
  const dx = Math.cos(ang) * speed * dt, dy = Math.sin(ang) * speed * dt;
  if (Math.abs(dx) > 0.05) e.face = Math.sign(dx);
  e.step += speed * dt;
  return moveBody(w.grid, e, dx, dy);
}

const AI = {
  kostyak(w, e, dt) {
    go(w, e, heading(w, e), e.speed, dt);
  },

  // держит дистанцию и плачет снарядами
  plach(w, e, dt) {
    const d = dist(w, e), see = sees(w.grid, e.x, e.y, w.hero.x, w.hero.y);
    e.t -= dt;
    if (e.s === 'cast') {
      if (e.t > 0) return;
      const a = aim(w, e), n = w.node.row >= 4 || e.champion ? 1 : 0;
      for (let i = -n; i <= n; i++) bolt(w, e.x, e.y - 4, a + i * 0.3, 74);
      w.emit('bolt', e.x, e.y);
      e.s = 'walk';
      e.t = 2.2 + w.rand() * 0.8;
      return;
    }
    if (e.t <= 0 && see && d < 170) { e.s = 'cast'; e.t = 0.5; return; }
    if (!see || d > 110) go(w, e, heading(w, e), e.speed, dt);
    else if (d < 62) go(w, e, aim(w, e) + Math.PI, e.speed * 1.1, dt);
    else go(w, e, aim(w, e) + Math.PI / 2, e.speed * 0.5, dt);
  },

  // подкрадывается, замирает и прыгает по прямой
  hound(w, e, dt) {
    e.t -= dt;
    if (e.s === 'aim') {
      if (e.t <= 0) { e.s = 'leap'; e.t = 0.42; w.emit('leap', e.x, e.y); }
    } else if (e.s === 'leap') {
      if (go(w, e, e.ang, 215, dt) || e.t <= 0) { e.s = 'walk'; e.t = 1.3 + w.rand() * 0.6; }
    } else if (e.t <= 0 && dist(w, e) < 88 && sees(w.grid, e.x, e.y, w.hero.x, w.hero.y, 4)) {
      e.s = 'aim';
      e.t = 0.55;
      e.ang = aim(w, e);
      e.face = Math.sign(Math.cos(e.ang)) || 1;
    } else go(w, e, heading(w, e), e.t > 0.9 ? e.speed * 0.45 : e.speed, dt);
  },

  bloat(w, e, dt) {
    if (dist(w, e) < 22) e.hp = 0;
    else go(w, e, heading(w, e), e.speed, dt);
  },

  // прячется и поднимает мёртвых
  psalm(w, e, dt) {
    e.t -= dt;
    if (e.s === 'cast') {
      if (e.t > 0) return;
      if (w.enemies.length < 11) for (const s of [-1, 1]) w.summon('kostyak', e.x + s * 18, e.y + 6);
      e.s = 'walk';
      e.t = 6.5;
      return;
    }
    if (e.t <= 0) { e.s = 'cast'; e.t = 1; w.emit('chant', e.x, e.y); return; }
    const d = dist(w, e);
    if (d < 85) go(w, e, aim(w, e) + Math.PI + 0.5, e.speed, dt);
    else if (d > 130) go(w, e, heading(w, e), e.speed, dt);
  },

  abbot(w, e, dt) {
    const h = w.hero, part = e.hp / e.top;
    const phase = part > 0.66 ? 0 : part > 0.33 ? 1 : 2;
    e.t -= dt;
    if (phase > e.phase) {
      e.phase = phase;
      e.s = 'roar';
      e.t = 1.3;
      w.darkT = 9;
      w.bolts.length = 0;
      w.emit('roar', e.x, e.y);
      return;
    }
    if (e.s === 'walk') {
      const d = dist(w, e);
      if (d > 70) go(w, e, aim(w, e), e.speed + phase * 6, dt);
      if (e.t > 0) return;
      const list = [['litany', 'staff', 'rise'], ['staff', 'litany', 'rush', 'rise'], ['rush', 'litany', 'staff', 'rush', 'rise']][phase];
      e.s = list[e.n++ % list.length];
      e.t = { litany: 2.6, staff: 1.5, rise: 0.9, rush: 0.75 }[e.s];
      e.tick = 0;
      e.ang = aim(w, e);
      w.emit('chant', e.x, e.y);
    } else if (e.s === 'roar') {
      if (e.t <= 0) { ringOf(w, e.x, e.y, 14, 62); rest(e); }
    } else if (e.s === 'litany') {
      e.tick -= dt;
      if (e.tick <= 0) {
        e.tick = 0.2 - phase * 0.02;
        e.ang += 0.31;
        for (let i = 0; i < 2 + phase; i++) bolt(w, e.x, e.y - 6, e.ang + (i * Math.PI * 2) / (2 + phase), 76);
        w.emit('bolt', e.x, e.y);
      }
      if (e.t <= 0) rest(e);
    } else if (e.s === 'staff') {
      e.tick -= dt;
      if (e.tick <= 0) {
        e.tick = 0.5;
        w.zones.push({ x: h.x, y: h.y, r: 24, t: 0.95, top: 0.95, ring: phase ? 6 : 0 });
      }
      if (e.t <= 0) rest(e);
    } else if (e.s === 'rise') {
      if (e.t > 0) return;
      const what = phase ? ['hound', 'kostyak', 'kostyak', 'plach'] : ['kostyak', 'kostyak', 'kostyak'];
      if (w.enemies.length < 7) what.forEach((type, i) => {
        const a = (i * Math.PI * 2) / what.length + 0.7;
        w.summon(type, e.x + Math.cos(a) * 42, e.y + Math.sin(a) * 42);
      });
      rest(e);
    } else if (e.s === 'rush') {
      if (e.t > 0) { if (e.t > 0.25) e.ang = aim(w, e); return; }
      e.s = 'charge';
      e.t = 0.75;
      w.emit('leap', e.x, e.y);
    } else if (e.s === 'charge') {
      if (go(w, e, e.ang, 235, dt) || e.t <= 0) {
        ringOf(w, e.x, e.y, 8 + phase * 2, 60, e.ang);
        w.emit('slam', e.x, e.y);
        rest(e);
      }
    }
  },
};

function rest(e) {
  e.s = 'walk';
  e.t = 1.15 - e.phase * 0.25;
}

export function stepEnemy(w, e, dt) {
  w.actor = e.type; // чьи снаряды: нужно для подписи на экране смерти
  AI[e.type](w, e, dt);
  if (e.champion) {
    e.ring -= dt;
    if (e.ring <= 0) { e.ring = 3.4; ringOf(w, e.x, e.y, 8, 58, w.rand()); w.emit('bolt', e.x, e.y); }
  }
  if (e.kx || e.ky) {
    moveBody(w.grid, e, e.kx * dt, e.ky * dt);
    const k = Math.exp(-9 * dt);
    e.kx = Math.abs(e.kx) < 2 ? 0 : e.kx * k;
    e.ky = Math.abs(e.ky) < 2 ? 0 : e.ky * k;
  }
}

/** Свободное место для призыва рядом с точкой. */
export function freeSpot(w, x, y) {
  for (let i = 0; i < 24; i++) {
    const a = i * 2.4, d = i * 3;
    const px = Math.min(RW - 24, Math.max(24, x + Math.cos(a) * d)), py = y + Math.sin(a) * d;
    if (!boxSolid(w.grid, px, py, 6)) return [px, py];
  }
  return [w.hero.x, w.hero.y - 60];
}
