// Артиллерия: наведение с упреждением, залпы «бегущей волной», полёт ядер, урон, пожары, бочки.
import { AMMO, CALIBERS } from '../data/ships.js';
import { mastLayout } from './ship.js';
import { clamp, clamp01, angleDiff, dist } from '../core/math.js';

export const BALL_G = 22;         // гравитация для ядер — дуга читается на экране телефона
export const SIDE_ARC = 0.66;     // ±38° от перпендикуляра борта
const CHASE_ARC = 0.34;
const SWIVEL_R = 45;              // дальность вертлюжных пушек, от борта до борта
const SWIVEL_T = 2.6;

export const sideNormal = (s, side) => s.yaw + (side === 0 ? Math.PI / 2 : -Math.PI / 2); // 0 — левый борт, 1 — правый

// Точка упреждения: где будет цель, когда долетит ядро. Скорость стрелка складывается со скоростью ядра.
export function leadPoint(shooter, target, speed, out) {
  const vx = (target.vx || 0) - shooter.vx, vz = (target.vz || 0) - shooter.vz;
  let t = dist(shooter.x, shooter.z, target.x, target.z) / speed;
  for (let i = 0; i < 3; i++) t = dist(shooter.x, shooter.z, target.x + vx * t, target.z + vz * t) / (speed * 0.985);
  out.x = target.x + vx * t; out.z = target.z + vz * t; out.t = t;
  return out;
}
// Угол возвышения настильной траектории
export function elevation(speed, d, dy) {
  const v2 = speed * speed, disc = v2 * v2 - BALL_G * (BALL_G * d * d + 2 * dy * v2);
  if (disc < 0) return 0.5;
  return Math.atan((v2 - Math.sqrt(disc)) / (BALL_G * d));
}
export function bearingTo(s, x, z) { return Math.atan2(x - s.x, z - s.z); }

// С какого борта и насколько удобно стрелять по точке: {side, off} (off — угол от перпендикуляра)
export function sideFor(s, x, z) {
  const b = bearingTo(s, x, z), l = Math.abs(angleDiff(b, sideNormal(s, 0))), r = Math.abs(angleDiff(b, sideNormal(s, 1)));
  return l < r ? { side: 0, off: l } : { side: 1, off: r };
}

const _lead = { x: 0, z: 0, t: 0 };

export class Combat {
  constructor(game) {
    this.g = game;
    this.balls = []; this.pool = []; this.volleys = []; this.kegs = [];
  }
  clear() { this.pool.push(...this.balls); this.balls.length = 0; this.volleys.length = 0; this.kegs.length = 0; }

  reloadTime(s, ammo = s.ammo) { return (s.stats.reload * AMMO[ammo].reload) / (0.35 + 0.65 * s.crewEff); }
  maxRange(s, ammo = s.ammo) { return s.stats.range * AMMO[ammo].range; }

  // aim: { target } | { x, z } | null;  tight — множитель разброса
  fireSide(s, side, aim, tight = 1) {
    if (s.state !== 'ok' || s.reload[side] > 0) return false;
    let n = s.stats.guns;
    const a = AMMO[s.ammo];
    s.reload[side] = this.reloadTime(s) * (0.96 + this.g.rng.next() * 0.08);
    s.reloadMax ||= [1, 1]; s.reloadMax[side] = s.reload[side];
    this.volleys.push({ s, side, aim, n, i: 0, t: 0, gap: Math.min(0.075, 0.85 / n), ammo: s.ammo, tight, fwd: this.g.rng.chance(0.75) });
    // Отдача: крен и боковой толчок
    const kick = clamp((n * s.guns.cal) / (s.mass * 9), 0.05, 0.5) * a.hull;
    s.vr += (side === 0 ? 1 : -1) * (0.1 + kick * 0.5);
    const na = sideNormal(s, side), push = 0.5 + kick;
    s.vx -= Math.sin(na) * push; s.vz -= Math.cos(na) * push;
    this.g.emit('broadside', s, side, n);
    return true;
  }

  #shot(s, side, fi, v) {
    const g = this.g, rng = g.rng, am = AMMO[v.ammo], st = s.stats;
    const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw), lx = fz, lz = -fx;
    const along = fi * s.cls.L * 0.36, out = (side === 0 ? 1 : -1) * s.cls.B * 0.5;
    const mx = s.x + fx * along + lx * out, mz = s.z + fz * along + lz * out;
    const my = s.y + s.cls.H * 0.5 + along * s.pitch + out * s.roll;
    let tx, tz, ty, speed = st.muzzle;
    const range = this.maxRange(s, v.ammo);
    const t = v.aim && v.aim.target;
    if (t) {
      leadPoint(s, t, speed, _lead);
      const k = fi * 0.6;
      const tl = t.cls ? t.cls.L * 0.5 : 0, tfx = Math.sin(t.yaw || 0), tfz = Math.cos(t.yaw || 0);
      const sgn = tfx * fx + tfz * fz >= 0 ? 1 : -1;
      tx = _lead.x + tfx * tl * k * sgn; tz = _lead.z + tfz * tl * k * sgn;
      ty = t.cls ? t.y + (v.ammo === 'chain' ? t.cls.H + t.cls.L * 0.26 : v.ammo === 'grape' ? t.cls.H * 0.9 : t.cls.H * 0.42) : (t.y || 0) + 4;
      if (v.aim.dx) { tx += v.aim.dx; tz += v.aim.dz; }
    } else if (v.aim) { tx = v.aim.x + fx * along * 0.4; tz = v.aim.z + fz * along * 0.4; ty = 1; }
    else { const na = sideNormal(s, side); tx = mx + Math.sin(na) * range * 0.72; tz = mz + Math.cos(na) * range * 0.72; ty = 0; }
    const na = sideNormal(s, side);
    let dir = Math.atan2(tx - mx, tz - mz);
    dir = na + clamp(angleDiff(dir, na), -SIDE_ARC, SIDE_ARC);
    const d = Math.min(range * 1.06, Math.max(6, Math.hypot(tx - mx, tz - mz)));
    const sp = st.spread * v.tight * (1 + g.env.storm * 0.35);
    dir += rng.gauss() * sp;
    const roll = (side === 0 ? 1 : -1) * s.roll;
    const el = clamp(elevation(speed, d, ty - my) + rng.gauss() * sp * 0.5 + roll * 0.1, -0.35, 0.62);
    speed *= 1 + rng.gauss() * 0.012;
    const h = Math.cos(el) * speed;
    this.#ball(s, mx, my, mz, Math.sin(dir) * h + s.vx, Math.sin(el) * speed, Math.cos(dir) * h + s.vz, v.ammo, st.dmg);
    g.emit('muzzle', mx, my, mz, { dx: Math.sin(dir), dz: Math.cos(dir), cal: s.guns.cal, s });
  }

  #ball(owner, x, y, z, vx, vy, vz, ammo, dmg) {
    const b = this.pool.pop() || {};
    b.owner = owner; b.x = b.px = x; b.y = b.py = y; b.z = b.pz = z; b.vx = vx; b.vy = vy; b.vz = vz;
    b.ammo = ammo; b.dmg = dmg; b.t = 0; b.skip = 0; b.passed = null; b.dead = false;
    this.balls.push(b);
  }

  // Погонные орудия: сами ищут цель впереди по курсу
  #chasers(s, dt) {
    const lv = s.stats.chasers;
    if (!lv || s.state !== 'ok') return;
    s.chaser -= dt;
    if (s.chaser > 0) return;
    const R = s.stats.range * 1.05;
    let best = null, bd = R;
    for (const t of this.g.ships) {
      if (t === s || t.state !== 'ok' || !this.g.hostile(s, t)) continue;
      const d = dist(s.x, s.z, t.x, t.z);
      if (d < bd && Math.abs(angleDiff(bearingTo(s, t.x, t.z), s.yaw)) < CHASE_ARC) { bd = d; best = t; }
    }
    if (!best) { s.chaser = 0.4; return; }
    s.chaser = this.reloadTime(s, 'round') * 0.62;
    const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
    for (let i = 0; i < lv * 2; i++) {
      const o = (i - (lv * 2 - 1) / 2) * s.cls.B * 0.22, mx = s.x + fx * s.cls.L * 0.47 + fz * o, mz = s.z + fz * s.cls.L * 0.47 - fx * o, my = s.y + s.cls.H * 0.8;
      leadPoint(s, best, s.stats.muzzle, _lead);
      const sp = s.stats.spread * 0.8, dir = Math.atan2(_lead.x - mx, _lead.z - mz) + this.g.rng.gauss() * sp;
      const el = elevation(s.stats.muzzle, Math.hypot(_lead.x - mx, _lead.z - mz), best.y + best.cls.H * 0.6 - my) + this.g.rng.gauss() * sp * 0.4;
      const h = Math.cos(el) * s.stats.muzzle;
      this.#ball(s, mx, my, mz, Math.sin(dir) * h + s.vx, Math.sin(el) * s.stats.muzzle, Math.cos(dir) * h + s.vz, 'round', s.stats.dmg * 0.9);
      this.g.emit('muzzle', mx, my, mz, { dx: Math.sin(dir), dz: Math.cos(dir), cal: s.guns.cal, s });
    }
  }

  // Вертлюжные пушки: сами бьют картечью по палубам тех, кто подошёл вплотную
  #swivels(s, dt) {
    const g = this.g;
    s.swivelT -= dt;
    if (s.swivelT > 0) return;
    s.swivelT = SWIVEL_T * (0.85 + g.rng.next() * 0.3) / (0.4 + 0.6 * s.crewEff);
    let best = null, bd = SWIVEL_R;
    for (const t of g.ships) {
      if (t === s || t.state !== 'ok' || !g.hostile(s, t)) continue;
      const d = dist(s.x, s.z, t.x, t.z) - (s.cls.B + t.cls.B) * 0.5;
      if (d < bd) { bd = d; best = t; }
    }
    if (!best) { s.swivelT = 0.5; return; }
    const n = s.stats.swivel * (1.1 + s.cls.L * 0.035) * g.rng.range(0.7, 1.3) * (1 - (bd / SWIVEL_R) * 0.5);
    this.damage(best, 0, n * 0.6, n, s);
    const b = bearingTo(s, best.x, best.z);
    g.emit('swivel', s, best, { x: s.x + Math.sin(b) * s.cls.B * 0.5, y: s.y + s.cls.H + 1.2, z: s.z + Math.cos(b) * s.cls.B * 0.5, dx: Math.sin(b), dz: Math.cos(b) });
  }

  fortFire(f, target) {
    const g = this.g, rng = g.rng, speed = 92;
    f.vx = f.vz = 0;
    for (let i = 0; i < f.guns; i++) {
      leadPoint(f, target, speed, _lead);
      const sp = 0.03, mx = f.x + rng.range(-6, 6), mz = f.z + rng.range(-6, 6), my = f.y + 7;
      const dir = Math.atan2(_lead.x - mx, _lead.z - mz) + rng.gauss() * sp;
      const el = elevation(speed, Math.hypot(_lead.x - mx, _lead.z - mz), target.y + target.cls.H * 0.5 - my) + rng.gauss() * sp * 0.45;
      const h = Math.cos(el) * speed;
      this.#ball(f, mx, my, mz, Math.sin(dir) * h, Math.sin(el) * speed, Math.cos(dir) * h, 'round', CALIBERS[f.cal].dmg);
      g.emit('muzzle', mx, my, mz, { dx: Math.sin(dir), dz: Math.cos(dir), cal: f.cal, s: f });
    }
    g.emit('fortFire', f);
  }

  step(dt) {
    const g = this.g;
    for (const s of g.ships) {
      if (s.reload[0] > 0) s.reload[0] -= dt;
      if (s.reload[1] > 0) s.reload[1] -= dt;
      if (s.hitFlash > 0) s.hitFlash -= dt;
      this.#chasers(s, dt);
      if (s.stats.swivel > 0 && s.state === 'ok') this.#swivels(s, dt);
      if (s.fire > 0) this.#burn(s, dt);
    }
    for (let i = this.volleys.length - 1; i >= 0; i--) {
      const v = this.volleys[i];
      v.t -= dt;
      while (v.t <= 0 && v.i < v.n) {
        if (v.s.state !== 'ok') { v.i = v.n; break; }
        let fi = v.n > 1 ? (v.i / (v.n - 1)) * 2 - 1 : 0;
        if (v.fwd) fi = -fi;
        this.#shot(v.s, v.side, fi, v);
        v.i++; v.t += v.gap * (0.6 + g.rng.next() * 0.8);
      }
      if (v.i >= v.n) this.volleys.splice(i, 1);
    }
    this.#stepBalls(dt);
    this.#stepKegs(dt);
  }

  #stepBalls(dt) {
    const g = this.g, balls = this.balls;
    for (let i = balls.length - 1; i >= 0; i--) {
      const b = balls[i];
      b.px = b.x; b.py = b.y; b.pz = b.z;
      b.vy -= BALL_G * dt;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.t += dt;
      let dead = b.t > 7;
      if (!dead) for (const s of g.ships) {
        if (s === b.owner || s.state === 'gone') continue;
        const dx = b.x - s.x, dz = b.z - s.z, R = s.cls.L * 0.56;
        if (dx * dx + dz * dz > R * R) continue;
        if (b.owner.squad && s.squad) continue;
        if (this.#hitShip(b, s, dx, dz)) { dead = true; break; }
      }
      if (!dead) for (const f of g.forts) {
        if (f === b.owner || f.hp <= 0) continue;
        const dx = b.x - f.x, dz = b.z - f.z;
        if (dx * dx + dz * dz < 81 && b.y < f.y + 11) { g.hitFort(f, b); if (b.ammo === 'bomb') this.#burst(b, b.y, null); dead = true; break; }
      }
      if (!dead && b.y < 12) {
        const h = g.world.height(b.x, b.z);
        if (h > 0 && b.y < h) { if (b.ammo === 'bomb') this.#burst(b, h, null); else g.emit('dust', b.x, h, b.z); dead = true; }
        else if (b.y < 1.8) {
          const wh = g.waves.height(b.x, b.z);
          if (b.y < wh) {
            // Ядро под острым углом может срикошетить от воды
            const hs = Math.hypot(b.vx, b.vz);
            if (b.ammo === 'round' && b.skip < 2 && -b.vy < hs * 0.2 && g.rng.chance(0.5)) {
              b.vy = -b.vy * 0.45; b.vx *= 0.72; b.vz *= 0.72; b.dmg *= 0.65; b.y = wh + 0.1; b.skip++;
              g.emit('splash', b.x, wh, b.z, 0.5);
            } else { g.emit('splash', b.x, wh, b.z, 1); if (b.ammo === 'bomb') this.#burst(b, wh, null); dead = true; }
          }
        }
      }
      if (dead) { balls[i] = balls[balls.length - 1]; balls.pop(); this.pool.push(b); }
    }
  }

  // Разрыв бомбы: задевает всех рядом, кроме того, кто уже получил прямое попадание
  #burst(b, y, direct) {
    const own = b.owner, k = own.stats ? own.stats.blast : 1;
    this.explode(b.x, y, b.z, AMMO.bomb.blast * Math.sqrt(k), b.dmg * 0.6 * k, own, direct, 0.25);
  }

  #hitShip(b, s, dx, dz) {
    const c = s.cls, fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
    const lz = dx * fx + dz * fz, lx = dx * fz - dz * fx;       // вдоль и поперёк
    const ly = b.y - s.y - lz * s.pitch - lx * s.roll;
    const half = c.B * 0.5 * (Math.abs(lz) > c.L * 0.34 ? 0.72 : 1);
    if (Math.abs(lz) < c.L * 0.5 && Math.abs(lx) < half && ly > -c.D && ly < c.H) { this.#applyHit(b, s, 'hull', fx, fz); return true; }
    if (ly >= c.H && b.passed !== s) {
      for (const m of (s.mastBox ||= mastLayout(c))) {
        if (ly < m.h * 0.94 && Math.abs(lz - m.z * c.L) < c.L * 0.12 && Math.abs(lx) < c.B * 0.75) {
          b.passed = s; this.#applyHit(b, s, 'sail', fx, fz);
          if (b.ammo === 'chain') return true;
          b.vx *= 0.9; b.vz *= 0.9; return false;
        }
      }
    }
    return false;
  }

  #applyHit(b, s, zone, fx, fz) {
    const g = this.g, a = AMMO[b.ammo], rng = g.rng, hs = Math.hypot(b.vx, b.vz) || 1;
    const rake = Math.abs((b.vx * fx + b.vz * fz) / hs) > 0.8;
    const k = rng.range(0.86, 1.14) * (b.owner.dmgMul || 1);
    let hull = 0, sail = 0, crew = 0;
    if (zone === 'hull') {
      hull = b.dmg * a.hull * k * (rake ? 1.35 : 1);
      crew = b.dmg * a.crew * k * (rake ? 2 : 1);
    } else { sail = b.dmg * a.sail * k; crew = b.dmg * a.crew * 0.25 * k; }
    this.damage(s, hull, sail, crew, b.owner, rake && zone === 'hull');
    const heat = 1 + ((b.owner.stats && b.owner.stats.heat) || 0);
    if (b.ammo === 'fire' && s.state === 'ok' && rng.chance((zone === 'sail' ? 0.16 : 0.1) * heat * (1 - s.stats.fireproof))) this.ignite(s, b.owner);
    g.emit('hit', b.x, b.y, b.z, { s, zone, dmg: hull || sail, ammo: b.ammo, rake, by: b.owner });
    if (b.ammo === 'bomb' && zone === 'hull') this.#burst(b, b.y, s);
  }

  damage(s, hull, sail, crew, by, rake) {
    if (s.state === 'sinking' || s.state === 'gone') return;
    const g = this.g;
    if (s.squad) { const d = g.difficulty.taken; hull *= d; sail *= d; crew *= d; }
    hull *= 1 - s.stats.armor; sail *= 1 - s.stats.sailArmor;
    s.hull -= hull;
    s.sails = Math.max(0, s.sails - sail);
    s.crew = Math.max(1, s.crew - crew * (1 - s.stats.crewSave));
    s.lastHit = g.env.time; s.hitFlash = 0.16;
    const eff = s.crew / s.stats.crewOpt;
    s.crewEff = eff >= 1 ? 1 : 0.25 + 0.75 * clamp01(eff);
    if (by) g.onAttack(by, s, hull + sail, crew);
    if (s.hull <= 0) { s.hull = 0; g.sinkShip(s, by); }
  }
  ignite(s, by) {
    if (s.fire <= 0) this.g.emit('ignite', s);
    s.fire = Math.min(16, s.fire + 7); s.fireBy = by;
  }
  #burn(s, dt) {
    if (s.state !== 'ok' && s.state !== 'surrendered') { s.fire = Math.max(0, s.fire - dt); return; }
    s.fire -= dt * (0.55 + 0.6 * s.crewEff) * (1 + s.stats.fireproof * 2) * (1 + this.g.env.storm * 3);
    this.damage(s, s.stats.hull * 0.0075 * dt, s.stats.sails * 0.013 * dt, dt * 0.15, null);
    if (s.hull <= 0) return;
    if (s.fire <= 0) { s.fire = 0; this.g.emit('fireOut', s); }
  }

  dropKeg(s) {
    const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw), d = s.cls.L * 0.5 + 3;
    this.kegs.push({ x: s.x - fx * d, z: s.z - fz * d, vx: s.vx * 0.2, vz: s.vz * 0.2, owner: s, t: 0, dmg: (130 + 75 * s.cls.tier * s.cls.tier * 0.6) * s.stats.blast });
    this.g.emit('kegDrop', s);
  }
  #stepKegs(dt) {
    const g = this.g;
    for (let i = this.kegs.length - 1; i >= 0; i--) {
      const k = this.kegs[i];
      k.t += dt; k.vx *= 1 - dt; k.vz *= 1 - dt; k.x += k.vx * dt; k.z += k.vz * dt;
      k.y = g.waves.height(k.x, k.z);
      let boom = k.t > 45;
      if (k.t > 0.8) for (const s of g.ships) {
        if (s === k.owner || (s.squad && k.owner.squad) || s.state !== 'ok' || !g.hostile(k.owner, s)) continue;
        const dx = k.x - s.x, dz = k.z - s.z, fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
        if (Math.abs(dx * fx + dz * fz) < s.cls.L * 0.5 + 3 && Math.abs(dx * fz - dz * fx) < s.cls.B * 0.5 + 3.5) boom = true;
      }
      if (boom) { this.kegs.splice(i, 1); this.explode(k.x, k.y, k.z, 17, k.dmg, k.owner); }
    }
  }
  // skip — корабль, которому урон уже засчитан; push — сила толчка (у бочки 1)
  explode(x, y, z, r, dmg, by, skip = null, push = 1) {
    const g = this.g;
    g.emit('explosion', x, y, z, r);
    for (const s of g.ships) {
      if (s.state === 'gone' || s === skip || s === by || (by && by.squad && s.squad)) continue;
      const d = Math.max(0, dist(x, z, s.x, s.z) - s.cls.B * 0.5 - s.cls.L * 0.2);
      if (d > r) continue;
      const k = 1 - (d / r) * 0.7, n = dist(x, z, s.x, s.z) || 1;
      s.vx += ((s.x - x) / n) * k * 4 * push; s.vz += ((s.z - z) / n) * k * 4 * push; s.vy += k * 2.2 * push; s.vr += g.rng.range(-0.5, 0.5) * k * push;
      this.damage(s, dmg * k, dmg * k * 0.25, (dmg * k) / 60, by);
    }
  }
}
