// Бой в одной комнате. Без DOM: этот же код гоняет автотест баланса.
import { rng, hash, weighted, pick } from './rng.js';
import { stats, heal } from './run.js';
import { START_CANDLES } from './data.js';
import { T, GW, GH, makeGrid, solid, boxSolid, moveBody, sees, flowTo } from './grid.js';
import { ENEMIES, makeEnemy, stepEnemy, ringOf, freeSpot } from './enemies.js';

const DASH_TIME = 0.17;
const DASH_SPEED = 330;
const HURT_SAFE = 1.1;
const NEEDLE_RANGE = 128;

function makeWaves(type, row, rand) {
  if (type === 'boss') return [[{ type: 'abbot' }]];
  const pool = Object.entries(ENEMIES).filter(([, e]) => e.cost && e.row <= row);
  const n = row < 3 || type === 'elite' ? 3 : 4;
  const waves = [];
  for (let i = 0; i < n; i++) {
    const wave = [];
    let budget = 5 + row * 0.95 + i * 1.5;
    if (type === 'elite' && i === 1) {
      wave.push({ type: pick(rand, ['kostyak', 'plach', 'hound', 'psalm']), champion: true });
      budget *= 0.75;
    }
    while (budget > 0) {
      const t = weighted(rand, pool.map(([k, e]) => [k, e.w]));
      wave.push({ type: t });
      budget -= ENEMIES[t].cost;
    }
    waves.push(wave);
  }
  return waves;
}

export function createWorld(run, node) {
  const rand = rng(hash(run.seed, node.row, node.col, 0x77));
  const boss = node.type === 'boss';
  const w = {
    run, node, rand, st: stats(run), t: 0, state: 'fight', calm: 0, darkT: 0, wave: 0, waveT: 0,
    grid: makeGrid(rand, boss), waves: makeWaves(node.type, node.row, rand), field: null, fieldAt: -1,
    hero: { x: (GW * T) / 2, y: (GH - 3) * T, r: 4, face: 1, vx: 0, vy: 0, step: 0, inv: 1, dash: 0, dashCd: 0, dx: 0, dy: -1, shoot: 0.5, aim: -Math.PI / 2 },
    enemies: [], shots: [], bolts: [], drops: [], zones: [], fuses: [], fires: [], spawns: [], events: [],
    nova: null, raven: null, boneA: 0, dashId: 0, killer: null,
  };
  if (w.st.raven) w.raven = { x: w.hero.x - 14, y: w.hero.y - 16, shoot: 1, face: 1 };
  w.emit = (t, x, y, v) => w.events.push({ t, x, y, v });
  w.summon = (type, x, y, champion) => {
    const [px, py] = freeSpot(w, x, y);
    w.spawns.push({ type, x: px, y: py, t: 0.95, champion });
  };
  w.boss = () => w.enemies.find((e) => e.type === 'abbot');
  return w;
}

const power = (w) => w.st.dmg * (w.st.wrath ? 1 + 0.2 * Math.max(0, START_CANDLES - w.run.hp) : 1);

function nearest(w, x, y, range, skip) {
  let best = null, bd = range;
  for (const e of w.enemies) {
    if (skip?.includes(e)) continue;
    const d = Math.hypot(e.x - x, e.y - y) - e.r;
    if (d < bd && sees(w.grid, x, y, e.x, e.y)) { bd = d; best = e; }
  }
  return best;
}

function damage(w, e, amount, ang, push = 60) {
  if (e.dead) return;
  e.hp -= amount;
  e.flash = 0.09;
  if (ang !== undefined && e.type !== 'abbot') {
    const k = e.champion || e.type === 'bloat' ? 0.35 : 1;
    e.kx += Math.cos(ang) * push * k;
    e.ky += Math.sin(ang) * push * k;
  }
  w.emit('hit', e.x, e.y, ang);
}

function die(w, e) {
  e.dead = true;
  w.run.kills++;
  w.emit(e.type === 'abbot' ? 'bossdead' : 'kill', e.x, e.y, e);
  const n = ENEMIES[e.type].drops * (e.champion ? 4 : 1);
  for (let i = 0; i < n; i++) {
    const a = w.rand() * 7, v = 30 + w.rand() * 50;
    w.drops.push({ x: e.x, y: e.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0 });
  }
  if (e.type === 'bloat') w.fuses.push({ x: e.x, y: e.y, t: 0.55 });
  if (e.type === 'abbot') {
    w.darkT = 0;
    w.bolts.length = w.zones.length = w.spawns.length = 0;
    for (const o of w.enemies) if (!o.dead) o.hp = 0;
  }
  if (w.st.burst) {
    w.emit('burst', e.x, e.y, 30);
    for (const o of w.enemies)
      if (!o.dead && o !== e && Math.hypot(o.x - e.x, o.y - e.y) < 30 + o.r) damage(w, o, power(w) * 0.9, Math.atan2(o.y - e.y, o.x - e.x));
  }
}

function hurt(w, by) {
  const h = w.hero;
  if (h.inv > 0 || w.state !== 'fight') return false;
  w.run.hp--;
  h.inv = HURT_SAFE;
  w.emit('hurt', h.x, h.y);
  for (const e of w.enemies) {
    const d = Math.hypot(e.x - h.x, e.y - h.y);
    if (d < 40 && e.type !== 'abbot') { e.kx += ((e.x - h.x) / (d || 1)) * 170; e.ky += ((e.y - h.y) / (d || 1)) * 170; }
  }
  if (w.run.hp <= 0) { w.state = 'dead'; w.killer = by; w.emit('dead', h.x, h.y); }
  return true;
}

function stepHero(w, inp, dt) {
  const h = w.hero, st = w.st;
  h.inv = Math.max(0, h.inv - dt);
  h.dashCd = Math.max(0, h.dashCd - dt);
  const m = Math.hypot(inp.x, inp.y);
  if (m > 0.15) {
    h.dx = inp.x / m;
    h.dy = inp.y / m;
    if (Math.abs(h.dx) > 0.2) h.face = Math.sign(h.dx);
  }
  if (inp.dash && h.dashCd <= 0 && h.dash <= 0) {
    h.dash = DASH_TIME;
    h.dashCd = st.dashCd;
    h.inv = Math.max(h.inv, DASH_TIME + (st.veil ? 0.22 : 0.1));
    w.dashId++;
    w.emit('dash', h.x, h.y);
  }
  if (h.dash > 0) {
    h.dash -= dt;
    moveBody(w.grid, h, h.dx * DASH_SPEED * dt, h.dy * DASH_SPEED * dt);
    const last = w.fires[w.fires.length - 1];
    if (st.trail && (!last || last.id !== w.dashId || Math.hypot(last.x - h.x, last.y - h.y) > 9))
      w.fires.push({ x: h.x, y: h.y + 3, t: 1.8, id: w.dashId });
    if (st.veil) for (const e of w.enemies)
      if (e.cut !== w.dashId && Math.hypot(e.x - h.x, e.y - h.y) < e.r + 11) { e.cut = w.dashId; damage(w, e, power(w) * 3, undefined); }
  } else if (m > 0.15) {
    const v = st.speed * Math.min(1, m);
    moveBody(w.grid, h, h.dx * v * dt, h.dy * v * dt);
    h.step += v * dt;
  }
  h.moving = m > 0.15;

  h.shoot -= dt;
  if (h.shoot <= 0) {
    const e = nearest(w, h.x, h.y, NEEDLE_RANGE);
    if (e) {
      h.shoot = 1 / st.rate;
      h.aim = Math.atan2(e.y - h.y, e.x - h.x);
      h.face = Math.sign(Math.cos(h.aim)) || 1;
      fire(w, h.x, h.y - 3, h.aim, 1);
      if (st.triad) for (const s of [-0.24, 0.24]) fire(w, h.x, h.y - 3, h.aim + s, 0.6);
      w.emit('shoot', h.x, h.y);
    }
  }
}

function fire(w, x, y, ang, k, kind = 'needle') {
  w.shots.push({ x, y, vx: Math.cos(ang) * 200, vy: Math.sin(ang) * 200, dmg: power(w) * k, pierce: kind === 'needle' ? w.st.pierce : 0, bounce: kind === 'needle' ? w.st.bounce : 0, life: 0.8, hit: [], kind });
}

function stepPets(w, dt) {
  const h = w.hero, r = w.raven;
  if (r) {
    const tx = h.x - h.face * 15 + Math.sin(w.t * 2) * 5, ty = h.y - 17 + Math.cos(w.t * 3) * 3, k = 1 - Math.exp(-6 * dt);
    r.x += (tx - r.x) * k;
    r.y += (ty - r.y) * k;
    r.shoot -= dt;
    if (r.shoot <= 0) {
      const e = nearest(w, r.x, r.y, 130);
      if (e) {
        const a = Math.atan2(e.y - r.y, e.x - r.x);
        r.face = Math.sign(Math.cos(a)) || 1;
        r.shoot = 1.1 / w.st.raven;
        fire(w, r.x, r.y, a, 0.7, 'feather');
      }
    }
  }
  w.boneA += dt * 3.4;
  for (const b of bonesAt(w)) {
    for (const e of w.enemies)
      if (e.boneT <= 0 && Math.hypot(e.x - b.x, e.y - b.y) < e.r + 5) { e.boneT = 0.4; damage(w, e, power(w) * 0.7, Math.atan2(e.y - h.y, e.x - h.x)); }
    for (const p of w.bolts) if (Math.hypot(p.x - b.x, p.y - b.y) < 6 + p.r) { p.life = 0; w.emit('ping', p.x, p.y); }
  }
}

export function bonesAt(w) {
  return Array.from({ length: w.st.bones }, (_, i) => {
    const a = w.boneA + (i * Math.PI * 2) / w.st.bones;
    return { x: w.hero.x + Math.cos(a) * 23, y: w.hero.y - 2 + Math.sin(a) * 23, a };
  });
}

function stepShots(w, dt) {
  for (const s of w.shots) {
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.life -= dt;
    if (solid(w.grid, s.x, s.y + 3)) { s.life = 0; w.emit('wall', s.x, s.y); continue; }
    for (const e of w.enemies) {
      if (e.dead || s.hit.includes(e) || Math.hypot(e.x - s.x, e.y - 3 - s.y) > e.r + 3) continue;
      s.hit.push(e);
      damage(w, e, s.dmg, Math.atan2(s.vy, s.vx));
      if (w.st.bleed && s.kind === 'needle') { e.bleed = 2; e.bleedDps = (power(w) * w.st.bleed) / 2; }
      const next = s.bounce > 0 && nearest(w, s.x, s.y, 85, s.hit);
      if (next) {
        const a = Math.atan2(next.y - 3 - s.y, next.x - s.x);
        s.bounce--;
        s.vx = Math.cos(a) * 200;
        s.vy = Math.sin(a) * 200;
        s.life = 0.6;
      } else if (s.pierce > 0) s.pierce--;
      else { s.life = 0; break; }
    }
  }
  w.shots = w.shots.filter((s) => s.life > 0);
}

function stepHazards(w, dt) {
  const h = w.hero;
  for (const p of w.bolts) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt;
    if (solid(w.grid, p.x, p.y + 3)) p.life = 0;
    else if (h.dash <= 0 && Math.hypot(p.x - h.x, p.y - (h.y - 2)) < p.r + 3 && hurt(w, p.by)) p.life = 0;
  }
  w.bolts = w.bolts.filter((p) => p.life > 0);

  for (const z of w.zones) {
    z.t -= dt;
    if (z.t > 0) continue;
    w.emit('slam', z.x, z.y, z.r);
    if (Math.hypot(z.x - h.x, z.y - h.y) < z.r) hurt(w, 'abbot');
    w.actor = 'abbot';
    if (z.ring) ringOf(w, z.x, z.y, z.ring, 56, w.rand());
  }
  w.zones = w.zones.filter((z) => z.t > 0);

  for (const f of w.fuses) {
    f.t -= dt;
    if (f.t > 0) continue;
    w.actor = 'bloat';
    ringOf(w, f.x, f.y, 9, 66, w.rand());
    w.emit('burst', f.x, f.y, 20);
  }
  w.fuses = w.fuses.filter((f) => f.t > 0);

  for (const f of w.fires) {
    f.t -= dt;
    for (const e of w.enemies)
      if (e.fireT <= 0 && Math.hypot(e.x - f.x, e.y - f.y) < e.r + 7) { e.fireT = 0.3; damage(w, e, power(w) * 0.45 * w.st.trail, undefined); }
  }
  w.fires = w.fires.filter((f) => f.t > 0);
}

function stepDrops(w, dt) {
  const h = w.hero, run = w.run;
  for (const d of w.drops) {
    d.t += dt;
    const dx = h.x - d.x, dy = h.y - d.y, dd = Math.hypot(dx, dy) || 1;
    if (w.state === 'calm' || (d.t > 0.25 && dd < w.st.pull)) {
      const v = Math.min(60 + d.t * 130, 320, dd / dt); // не проскочить мимо героя
      d.vx = (dx / dd) * v;
      d.vy = (dy / dd) * v;
    } else { d.vx *= 0.92; d.vy *= 0.92; }
    const nx = d.x + d.vx * dt, ny = d.y + d.vy * dt;
    if (w.state === 'calm' || !solid(w.grid, nx, ny)) { d.x = nx; d.y = ny; }
    if (dd < 8) { d.got = true; run.cup++; w.emit('drop', h.x, h.y); }
  }
  w.drops = w.drops.filter((d) => !d.got);

  // в затишье чаша только копит: Жатва без врагов пропала бы зря
  if (run.cup >= w.st.need && w.state === 'fight' && w.enemies.length) {
    run.cup -= w.st.need;
    const R = w.st.novaR;
    w.nova = { x: h.x, y: h.y, r: R, t: 0 };
    w.emit('nova', h.x, h.y, R);
    for (const e of w.enemies) {
      if (Math.hypot(e.x - h.x, e.y - h.y) < R + e.r) damage(w, e, (w.st.novaDmg * power(w)) / 10, Math.atan2(e.y - h.y, e.x - h.x), 190);
    }
    w.bolts = w.bolts.filter((p) => Math.hypot(p.x - h.x, p.y - h.y) > R);
    if (w.st.communion && ++run.novas % 3 === 0 && run.hp < run.max) { heal(run, 1); w.emit('heal', h.x, h.y); }
  }
  if (w.nova && (w.nova.t += dt) > 0.4) w.nova = null;
}

function stepWaves(w, dt) {
  w.waveT += dt;
  for (const s of w.spawns) {
    s.t -= dt;
    if (s.t <= 0) { w.enemies.push(makeEnemy(w, s.type, s.x, s.y, s.champion)); w.emit('rise', s.x, s.y, s.type); }
  }
  w.spawns = w.spawns.filter((s) => s.t > 0);
  const left = w.enemies.length + w.spawns.length;
  if (w.wave < w.waves.length && (left === 0 || (w.wave > 0 && (left <= 1 || w.waveT > 17) && w.enemies.length < 18))) {
    for (const s of w.waves[w.wave]) {
      let x, y, i = 0;
      do {
        x = (1.5 + w.rand() * (GW - 3)) * T;
        y = (3 + w.rand() * (GH - 6)) * T;
      } while (++i < 60 && (boxSolid(w.grid, x, y, 8) || Math.hypot(x - w.hero.x, y - w.hero.y) < 78));
      if (s.type === 'abbot') { x = (GW * T) / 2; y = 6 * T; }
      w.summon(s.type, x, y, s.champion);
    }
    w.wave++;
    w.waveT = 0;
    w.emit('wave', 0, 0, w.wave);
  } else if (w.wave >= w.waves.length && !left && !w.fuses.length) {
    w.state = 'calm';
    w.calm = w.node.type === 'boss' ? 2.6 : 1.5;
    w.bolts.length = w.zones.length = 0;
    w.emit('clear', w.hero.x, w.hero.y);
  }
}

/** inp: {x, y} в пределах единичного круга и dash. */
export function step(w, inp, dt) {
  if (w.state === 'dead' || w.state === 'clear') return;
  w.t += dt;
  w.run.time += dt;
  w.darkT = Math.max(0, w.darkT - dt);
  const h = w.hero;
  stepHero(w, inp, dt);
  const at = Math.floor(h.y / T) * GW + Math.floor(h.x / T);
  if (at !== w.fieldAt) { w.fieldAt = at; w.field = flowTo(w.grid, h.x, h.y); }

  for (const e of w.enemies) {
    e.flash = Math.max(0, e.flash - dt);
    e.boneT -= dt;
    e.fireT -= dt;
    if (e.bleed > 0) { e.bleed -= dt; e.hp -= e.bleedDps * dt; }
    if (e.hp > 0) stepEnemy(w, e, dt);
    if (e.hp > 0 && h.dash <= 0 && Math.hypot(e.x - h.x, e.y - h.y) < e.r + h.r - 1) hurt(w, e.type);
  }
  for (let i = 0; i < w.enemies.length; i++)
    for (let j = i + 1; j < w.enemies.length; j++) {
      const a = w.enemies[i], b = w.enemies[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.1, over = a.r + b.r - 1 - d;
      if (over <= 0) continue;
      const k = Math.min(over, 2) * 0.25;
      if (a.type !== 'abbot') moveBody(w.grid, a, (-dx / d) * k, (-dy / d) * k);
      if (b.type !== 'abbot') moveBody(w.grid, b, (dx / d) * k, (dy / d) * k);
    }
  stepPets(w, dt);
  stepShots(w, dt);
  stepHazards(w, dt);
  stepDrops(w, dt);
  for (let i = 0; i < w.enemies.length; i++) if (w.enemies[i].hp <= 0 && !w.enemies[i].dead) die(w, w.enemies[i]);
  w.enemies = w.enemies.filter((e) => !e.dead);

  if (w.state === 'fight') stepWaves(w, dt);
  else if (w.state === 'calm' && (w.calm -= dt) <= 0 && !w.drops.length) w.state = 'clear';
}
