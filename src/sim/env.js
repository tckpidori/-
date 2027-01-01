// Ветер, шторма, туман, время суток.
import { damp, dampAngle, clamp, clamp01, dist, TAU, smoothstep } from '../core/math.js';
import { WORLD_HALF } from './world.js';
import { LAIR } from '../data/ports.js';

export const DAY_LEN = 300; // секунд реального времени в игровых сутках

export class Env {
  constructor(world, waves, rng) {
    this.world = world; this.waves = waves; this.rng = rng;
    this.time = 0;              // секунды игры
    this.day = 1; this.clock = 0.36; // доля суток, 0.5 — полдень
    this.windDir = rng.range(0, TAU); this.windTo = this.windDir; // куда дует
    this.wind = 0.95; this.windBase = 0.95; this.windTarget = 0.95;
    this.nextShift = 50;
    this.storms = []; this.storm = 0; this.fog = 0; this.fogTarget = 0; this.nextFog = 320;
    this.wx = 0; this.wz = 0;
    this.storms.push({ x: LAIR.x - 60, z: LAIR.z - 60, r: 430, vx: 0, vz: 0, life: Infinity, power: 0.72, fixed: true });
    this.#vec();
  }
  #vec() { this.wx = Math.sin(this.windDir); this.wz = Math.cos(this.windDir); }

  stormAt(x, z) {
    let s = 0;
    for (const c of this.storms) {
      const k = (1 - smoothstep(c.r * 0.45, c.r, dist(x, z, c.x, c.z))) * c.power * (c.fade ?? 1);
      if (k > s) s = k;
    }
    return s;
  }
  // Множитель тяги ветра: порывы зависят от места и времени
  gust(x, z) {
    const t = this.time;
    return 1 + 0.07 * Math.sin(t * 0.31 + x * 0.011) + 0.05 * Math.sin(t * 0.77 + z * 0.017);
  }

  step(dt, fx, fz) {
    this.time += dt;
    this.clock += dt / DAY_LEN;
    let newDay = false;
    if (this.clock >= 1) { this.clock -= 1; this.day++; newDay = true; }
    // Ветер
    this.nextShift -= dt;
    if (this.nextShift <= 0) {
      this.nextShift = this.rng.range(60, 140);
      this.windTo = this.windDir + this.rng.range(-1.15, 1.15);
      this.windTarget = this.rng.range(0.72, 1.28);
    }
    this.windDir = dampAngle(this.windDir, this.windTo, 0.03, dt);
    this.windBase = damp(this.windBase, this.windTarget, 0.05, dt);
    // Шторма бродят по карте
    for (let i = this.storms.length - 1; i >= 0; i--) {
      const c = this.storms[i];
      if (c.fixed) continue;
      c.x += c.vx * dt; c.z += c.vz * dt; c.life -= dt;
      c.fade = clamp01(c.life / 25) * clamp01((c.age = (c.age || 0) + dt) / 25);
      if (c.life <= 0) this.storms.splice(i, 1);
    }
    if (this.storms.length < 3 && this.rng.chance(dt / 90)) this.spawnStorm(fx, fz);
    this.storm = damp(this.storm, this.stormAt(fx, fz), 0.6, dt);
    // Туман
    this.nextFog -= dt;
    if (this.nextFog <= 0) {
      if (this.fogTarget > 0) { this.fogTarget = 0; this.nextFog = this.rng.range(300, 620); }
      else { this.fogTarget = this.rng.range(0.5, 1); this.nextFog = this.rng.range(50, 100); }
    }
    this.fog = damp(this.fog, this.fogTarget * (1 - this.storm), 0.08, dt);
    this.wind = this.windBase * (1 - 0.3 * this.fog) + this.storm * 0.55;
    this.#vec();
    const w = this.waves;
    w.sea = damp(w.sea, clamp(0.1 + 0.24 * this.windBase - 0.1 * this.fog + this.storm * 0.72, 0.08, 1), 0.35, dt);
    w.dir = dampAngle(w.dir, this.windDir, 0.035, dt);
    w.refresh(); w.setFocus(fx, fz); w.step(dt);
    return newDay;
  }
  spawnStorm(fx, fz, near) {
    const a = this.rng.range(0, TAU), d = near ? 260 : this.rng.range(700, 1300);
    const x = clamp(fx + Math.sin(a) * d, -WORLD_HALF, WORLD_HALF), z = clamp(fz + Math.cos(a) * d, -WORLD_HALF, WORLD_HALF);
    const v = this.rng.range(3, 6), va = a + Math.PI + this.rng.range(-0.7, 0.7);
    this.storms.push({ x, z, r: this.rng.range(240, 380), vx: Math.sin(va) * v, vz: Math.cos(va) * v, life: this.rng.range(160, 300), power: this.rng.range(0.6, 1), fade: 0 });
  }
  // 0 — глухая ночь, 1 — день
  get daylight() { const c = this.clock; return smoothstep(0.19, 0.3, c) * (1 - smoothstep(0.74, 0.86, c)); }
  get hour() { return Math.floor(this.clock * 24); }
}
