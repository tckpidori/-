// Ветер, шторма, туман, время суток. В бою время идёт в секундах, на карте — в сутках.
import { damp, dampAngle, clamp, clamp01, dist, TAU, smoothstep } from '../core/math.js';
import { WORLD_HALF } from './world.js';
import { LAIR } from '../data/ports.js';

export const DAY_LEN = 600; // секунд боя в игровых сутках

export class Env {
  constructor(world, waves, rng) {
    this.world = world; this.waves = waves; this.rng = rng;
    this.time = 0;              // секунды боя
    this.day = 1; this.clock = 0.36; // доля суток, 0.5 — полдень
    this.windDir = rng.range(0, TAU); this.windTo = this.windDir; // куда дует
    this.wind = 0.95; this.windBase = 0.95; this.windTarget = 0.95;
    this.nextShift = 50; this.shiftD = 1.2;
    this.storms = []; this.storm = 0; this.fog = 0; this.fogTarget = 0; this.fogD = 7;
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
  #apply() {
    this.wind = this.windBase * (1 - 0.3 * this.fog) + this.storm * 0.55;
    this.#vec();
  }
  #seaTarget() { return clamp(0.1 + 0.24 * this.windBase - 0.1 * this.fog + this.storm * 0.72, 0.08, 1); }

  // Бой: реальное время. Шторма стоят на месте, ветер гуляет понемногу.
  step(dt, fx, fz) {
    this.time += dt;
    this.clock += dt / DAY_LEN;
    let newDay = false;
    if (this.clock >= 1) { this.clock -= 1; this.day++; newDay = true; }
    this.nextShift -= dt;
    if (this.nextShift <= 0) {
      this.nextShift = this.rng.range(60, 140);
      this.windTo = this.windDir + this.rng.range(-0.6, 0.6);
      this.windTarget = clamp(this.windBase + this.rng.range(-0.18, 0.18), 0.72, 1.28);
    }
    this.windDir = dampAngle(this.windDir, this.windTo, 0.03, dt);
    this.windBase = damp(this.windBase, this.windTarget, 0.05, dt);
    this.storm = damp(this.storm, this.stormAt(fx, fz), 0.6, dt);
    this.fog = damp(this.fog, this.fogTarget * (1 - this.storm), 0.08, dt);
    this.#apply();
    const w = this.waves;
    w.sea = damp(w.sea, this.#seaTarget(), 0.35, dt);
    w.dir = dampAngle(w.dir, this.windDir, 0.035, dt);
    w.refresh(); w.setFocus(fx, fz); w.step(dt);
    return newDay;
  }
  // Карта: время в сутках. Возвращает true, если наступил новый день.
  stepMap(days, fx, fz) {
    this.clock += days;
    let newDay = false;
    if (this.clock >= 1) { this.clock -= 1; this.day++; newDay = true; }
    this.shiftD -= days;
    if (this.shiftD <= 0) {
      this.shiftD = this.rng.range(0.9, 2.8);
      this.windTo = this.windDir + this.rng.range(-1.15, 1.15);
      this.windTarget = this.rng.range(0.72, 1.28);
    }
    this.windDir = dampAngle(this.windDir, this.windTo, 2.2, days);
    this.windBase = damp(this.windBase, this.windTarget, 2.5, days);
    for (let i = this.storms.length - 1; i >= 0; i--) {
      const c = this.storms[i];
      if (c.fixed) continue;
      c.x += c.vx * days; c.z += c.vz * days; c.life -= days; c.age = (c.age || 0) + days;
      c.fade = clamp01(c.life / 0.9) * clamp01(c.age / 0.9);
      if (c.life <= 0) this.storms.splice(i, 1);
    }
    if (this.storms.length < 4 && this.rng.chance(days / 2.6)) this.spawnStorm(fx, fz);
    this.storm = this.stormAt(fx, fz);
    this.fogD -= days;
    if (this.fogD <= 0) {
      if (this.fogTarget > 0) { this.fogTarget = 0; this.fogD = this.rng.range(5, 12); }
      else { this.fogTarget = this.rng.range(0.5, 1); this.fogD = this.rng.range(0.6, 1.8); }
    }
    this.fog = damp(this.fog, this.fogTarget * (1 - this.storm), 5, days);
    this.#apply();
    return newDay;
  }
  // Перед боем: море сразу такое, каким должно быть в этой точке
  settle(fx, fz) {
    this.storm = this.stormAt(fx, fz);
    this.fog = this.fogTarget * (1 - this.storm);
    this.windTo = this.windDir; this.windTarget = this.windBase; this.nextShift = this.rng.range(40, 110);
    this.#apply();
    const w = this.waves;
    w.sea = this.#seaTarget(); w.dir = this.windDir;
    w.refresh(); w.setFocus(fx, fz); w.step(0);
  }
  // Скорость шторма — метров карты в сутки, жизнь — в сутках
  spawnStorm(fx, fz, near) {
    const a = this.rng.range(0, TAU), d = near ? 260 : this.rng.range(500, 1500);
    const x = clamp(fx + Math.sin(a) * d, -WORLD_HALF, WORLD_HALF), z = clamp(fz + Math.cos(a) * d, -WORLD_HALF, WORLD_HALF);
    const v = this.rng.range(45, 110), va = a + Math.PI + this.rng.range(-0.8, 0.8);
    const c = { x, z, r: this.rng.range(230, 370), vx: Math.sin(va) * v, vz: Math.cos(va) * v, life: this.rng.range(5, 11), power: this.rng.range(0.6, 1), fade: 0, age: 0 };
    this.storms.push(c); return c;
  }
  // 0 — глухая ночь, 1 — день
  get daylight() { const c = this.clock; return smoothstep(0.19, 0.3, c) * (1 - smoothstep(0.74, 0.86, c)); }
  get hour() { return Math.floor(this.clock * 24); }
}
