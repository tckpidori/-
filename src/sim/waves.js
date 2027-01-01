// Волновое поле. Сумма направленных волн с заострёнными гребнями:
//   h_i = A_i · 2·(exp(sin θ_i − 1) − 0.4658),   θ_i = k_i·(r − focus) + φ_i
// Фазы φ_i интегрируются относительно точки фокуса (игрока): направления волн могут
// плавно следовать за ветром, а координаты в шейдере остаются маленькими.
// ВАЖНО: GLSL-версия в render/water.js обязана совпадать с этой формулой.
import { TAU, clamp01 } from '../core/math.js';

export const WAVES = [
  // длина, амплитуда при sea=1, отклонение от ветра, степень роста с волнением
  { len: 78, amp: 1.35, off: 0.05, pow: 1.9 },
  { len: 53, amp: 0.95, off: -0.42, pow: 1.6 },
  { len: 36, amp: 0.62, off: 0.5, pow: 1.25 },
  { len: 25, amp: 0.36, off: -0.85, pow: 1.0 },
  { len: 17.5, amp: 0.2, off: 0.95, pow: 0.8 },
  { len: 12, amp: 0.1, off: -0.2, pow: 0.7 },
];
export const WN = WAVES.length;
const MEAN = 0.4658;

export class WaveField {
  constructor(world) {
    this.world = world;
    this.fx = 0; this.fz = 0;       // фокус
    this.sea = 0.35;                // волнение 0..1
    this.dir = 0;                   // направление, КУДА идут волны
    this.kx = new Float64Array(WN); this.kz = new Float64Array(WN);
    this.amp = new Float64Array(WN); this.phase = new Float64Array(WN); this.omega = new Float64Array(WN);
    WAVES.forEach((w, i) => { this.phase[i] = i * 1.7; this.omega[i] = Math.sqrt((9.81 * TAU) / w.len) * 0.92; });
    this.refresh();
  }
  refresh() {
    for (let i = 0; i < WN; i++) {
      const w = WAVES[i], k = TAU / w.len, a = this.dir + w.off;
      this.kx[i] = Math.sin(a) * k; this.kz[i] = Math.cos(a) * k;
      this.amp[i] = w.amp * Math.pow(Math.max(0.02, this.sea), w.pow);
    }
  }
  setFocus(x, z) {
    const dx = x - this.fx, dz = z - this.fz;
    for (let i = 0; i < WN; i++) this.phase[i] = (this.phase[i] + this.kx[i] * dx + this.kz[i] * dz) % TAU;
    this.fx = x; this.fz = z;
  }
  step(dt) {
    for (let i = 0; i < WN; i++) this.phase[i] = (this.phase[i] - this.omega[i] * dt) % TAU;
  }
  height(x, z) {
    const rx = x - this.fx, rz = z - this.fz;
    let h = 0;
    for (let i = 0; i < WN; i++) h += this.amp[i] * (Math.exp(Math.sin(this.kx[i] * rx + this.kz[i] * rz + this.phase[i]) - 1) - MEAN);
    return 2 * h * this.world.shoal(x, z);
  }
  // Высота и вертикальная скорость поверхности
  sample(x, z, out) {
    const rx = x - this.fx, rz = z - this.fz;
    let h = 0, v = 0;
    for (let i = 0; i < WN; i++) {
      const t = this.kx[i] * rx + this.kz[i] * rz + this.phase[i];
      const e = Math.exp(Math.sin(t) - 1) * this.amp[i];
      h += e - MEAN * this.amp[i];
      v -= e * Math.cos(t) * this.omega[i];
    }
    const s = 2 * this.world.shoal(x, z);
    out.h = h * s; out.v = v * s;
    return out;
  }
  normalTilt(x, z, out) {
    const e = 1.5;
    out.x = (this.height(x + e, z) - this.height(x - e, z)) / (2 * e);
    out.z = (this.height(x, z + e) - this.height(x, z - e)) / (2 * e);
    return out;
  }
}
export const seaName = (s) => (s < 0.16 ? 'штиль' : s < 0.34 ? 'лёгкая зыбь' : s < 0.52 ? 'свежий ветер' : s < 0.72 ? 'волнение' : 'шторм');
export const windKnots = (w) => Math.round(4 + clamp01(w / 1.6) * 34);
