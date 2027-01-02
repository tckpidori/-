// Физика корабля. Три горизонтальные степени свободы (ход, дрейф, рыскание) и три
// вертикальные (всплытие, дифферент, крен) от плавучести в 10 точках корпуса.
import { clamp, clamp01, angleDiff, approach, closestSegments } from '../core/math.js';
import { polar } from '../data/ships.js';
import { WORLD_HALF } from './world.js';

export const G = 9.81;
const STATIONS = [-0.44, -0.22, 0, 0.22, 0.44];
const _w = { h: 0, v: 0 }, _g = { x: 0, z: 0 }, _seg = {};

export function initBody(s, x, z, yaw) {
  s.x = x; s.z = z; s.y = 0; s.yaw = yaw; s.pitch = 0; s.roll = 0;
  s.vx = 0; s.vz = 0; s.vy = 0; s.r = 0; s.vp = 0; s.vr = 0;
  s.sailSet = 0; s.sailTarget = 0; s.rudder = 0; s.rudderCmd = 0; s.heading = yaw;
  s.flood = 0; s.list = 0; s.trim = 0; s.ground = 0; s.sinkT = 0; s.speed = 0; s.drift = 0; s.windAngle = 0;
  s.px = x; s.pz = z; s.py = 0; s.pyaw = yaw; s.ppitch = 0; s.proll = 0;
}

// Рулевой: держит заданный курс ПД-регулятором.
export function helmsman(s) {
  const e = angleDiff(s.heading, s.yaw);
  s.rudderCmd = clamp(e * 2.4 - s.r * 1.5, -1, 1);
}

export function stepShip(s, env, world, waves, dt) {
  s.px = s.x; s.py = s.y; s.pz = s.z; s.pyaw = s.yaw; s.ppitch = s.pitch; s.proll = s.roll;
  const c = s.cls, st = s.stats;
  const sinking = s.state === 'sinking';

  // — Управление: парусами и рулём работает команда, мгновенно ничего не происходит —
  const rig = (0.34 + 0.5 * s.crewEff) * st.rig * (c.L < 24 ? 1.35 : 1);
  s.sailSet = approach(s.sailSet, sinking ? 0 : s.sailTarget, rig * dt);
  s.rudder = approach(s.rudder, sinking ? 0 : s.rudderCmd, (c.L < 30 ? 3.2 : 2.1) * dt);

  const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw), lx = fz, lz = -fx; // нос и левый борт
  let u = s.vx * fx + s.vz * fz, w = s.vx * lx + s.vz * lz;

  // — Ветер —
  const cosA = clamp(-(env.wx * fx + env.wz * fz), -1, 1);
  const ang = Math.acos(cosA);
  s.windAngle = ang;
  const wp = env.wx * lx + env.wz * lz; // доля ветра к левому борту
  const sailHp = 0.28 + 0.72 * clamp01(s.sails / st.sails);
  const windF = clamp(0.55 + 0.45 * env.wind * env.gust(s.x, s.z), 0.5, 1.3);
  const upw = 1 + st.upwind * clamp01((cosA + 0.15) / 1.15);
  const pol = polar(c.rig, ang) * upw;
  const power = pol * windF * sailHp * (s.sailSet <= 0 ? 0 : Math.pow(s.sailSet, 0.72));
  const load = clamp01(s.load);
  const vm = st.vmax * (1 - 0.16 * load) * (1 - 0.55 * s.flood) * (s.boost || 1);

  // Тяга и сопротивление нормированы так, что на прямой установившаяся скорость = vm·power
  const mass = 1 + 0.35 * load + 0.5 * s.flood;
  const a0 = st.vmax / c.tau / mass;
  const n = u / vm;
  const thrust = a0 * (0.3 * power + 0.7 * power * power) * (vm / st.vmax);
  const drag = a0 * (0.3 * n + 0.7 * n * Math.abs(n)) * (vm / st.vmax);
  let au = thrust - drag;
  if (n > 1.15) au -= (n - 1.15) * a0 * 4; // волновой барьер корпуса

  // Дрейф: боковое сопротивление на порядок больше продольного
  let aw = -w * c.grip * (1 + 0.09 * Math.abs(w));
  aw += wp * s.sailSet * sailHp * env.wind * 1.1 * Math.sin(ang);

  // Рыскание: модель Номото первого порядка
  const steer = clamp(0.2 + (0.8 * Math.abs(u)) / (0.5 * st.vmax), 0, 1.06) * (u < -0.6 ? -1 : 1);
  const rT = s.rudder * st.turn * steer * (1 - 0.35 * s.flood) * (s.ground > 0 ? 0.55 : 1);
  s.r += ((rT - s.r) * dt) / (0.24 + c.tau * 0.13);

  // — Вертикальная динамика: плавучесть в 10 точках —
  const D = c.D, W = c.B * 0.42, kp = 0.27 * c.L, kr = W;
  let ay = 0, ap = 0, ar = 0, bow = 0;
  const weight = 1 + 0.22 * load + 0.75 * s.flood;
  const buoy = sinking ? Math.max(0, 1 - s.sinkT * 0.3) : 1;
  const damping = 1.6 + 0.9 * (G / D / 7);
  for (let i = 0; i < 5; i++) {
    const a = STATIONS[i] * c.L;
    for (let j = -1; j <= 1; j += 2) {
      const b = j * W;
      waves.sample(s.x + fx * a + lx * b, s.z + fz * a + lz * b, _w);
      const y = s.y + a * s.pitch + b * s.roll;
      const vy = s.vy + a * s.vp + b * s.vr;
      const sub = clamp(D + _w.h - y, 0, 2.3 * D);
      const f = (G * buoy * (sub / D) - (sub > 0 ? damping * (vy - _w.v * 0.8) : 0)) / 10;
      ay += f; ap += f * a; ar += f * b;
      if (i === 4) bow += _w.h - y;
    }
  }
  s.bowDip = bow * 0.5; // насколько нос зарылся — для брызг
  s.vy += (ay - G * weight * (sinking ? 1.05 : 1)) * dt;
  ap /= kp * kp; ar /= kr * kr;
  const wr = G / D;
  // Кренящие моменты: парус, циркуляция, повреждения
  let heel = -wp * s.sailSet * sailHp * env.wind * st.tender + clamp(u * s.r * 0.03, -0.24, 0.24);
  heel = 0.5 * Math.tanh(heel / 0.5); // в шторм под всеми парусами кренит сильно, но мачты в воду не кладёт
  heel += s.list * (0.1 + 0.5 * s.flood);
  let tr = -thrust * 0.006 + s.trim * s.flood * 0.3;
  s.vp += (ap + wr * tr - s.vp * 0.7) * dt;
  s.vr += (ar + wr * heel - s.vr * (0.55 + Math.max(0, 1.8 - D) * 0.9)) * dt; // плоскодонки гасят качку быстрее
  if (sinking) { s.vr += s.list * 0.35 * Math.min(1, s.sinkT * 0.4) * dt; s.vp += s.trim * 0.12 * dt; }

  // — Мели и берег —
  let gnd = 0;
  for (let i = 0; i < 3; i++) {
    const a = (i - 1) * 0.43 * c.L, gx = s.x + fx * a, gz = s.z + fz * a;
    const h = world.height(gx, gz), need = D * 0.92 - (-h);
    if (need <= 0) continue;
    gnd = Math.max(gnd, need);
    world.gradient(gx, gz, _g);
    const gl = Math.hypot(_g.x, _g.z) || 1, nx = -_g.x / gl, nz = -_g.z / gl;
    const into = -(s.vx * nx + s.vz * nz);
    if (into > 2.2 && s.onGround) s.onGround(into);
    const push = Math.min(26, need * 7) + Math.max(0, into) * 5;
    u += (nx * fx + nz * fz) * push * dt; w += (nx * lx + nz * lz) * push * dt;
    s.r += ((nx * lx + nz * lz) * push * (i - 1) * 0.35 * dt) / (c.L * 0.25);
    s.vy += Math.min(6, need * 3) * dt;
    if (h > -D * 0.35) { s.x += nx * 9 * dt; s.z += nz * 9 * dt; } // жёсткий выталкиватель с суши
  }
  s.ground = gnd;
  if (gnd > 0) { const k = Math.exp(-Math.min(3, gnd * 1.2) * dt); u *= k; w *= k; }

  // — Интегрирование —
  u += au * dt; w += aw * dt;
  s.vx = fx * u + lx * w; s.vz = fz * u + lz * w;
  s.x += s.vx * dt; s.z += s.vz * dt; s.y += s.vy * dt;
  s.yaw += s.r * dt; s.pitch += s.vp * dt; s.roll += s.vr * dt;
  s.pitch = clamp(s.pitch, -1.1, 1.1); s.roll = clamp(s.roll, -1.5, 1.5);
  if (s.yaw > Math.PI) { s.yaw -= Math.PI * 2; s.pyaw -= Math.PI * 2; } else if (s.yaw < -Math.PI) { s.yaw += Math.PI * 2; s.pyaw += Math.PI * 2; }

  // Край света: встречное течение мягко разворачивает
  const lim = WORLD_HALF - 40;
  if (Math.abs(s.x) > lim) s.vx -= Math.sign(s.x) * (Math.abs(s.x) - lim) * 1.4 * dt;
  if (Math.abs(s.z) > lim) s.vz -= Math.sign(s.z) * (Math.abs(s.z) - lim) * 1.4 * dt;
  s.speed = u; s.drift = w;
}

// Корпуса — капсулы. Возвращает относительную скорость удара или 0.
export function collideShips(a, b) {
  const ra = a.cls.B * 0.5, rb = b.cls.B * 0.5, ha = a.cls.L * 0.5 - ra, hb = b.cls.L * 0.5 - rb;
  const dx = b.x - a.x, dz = b.z - a.z, reach = a.cls.L * 0.5 + b.cls.L * 0.5;
  if (dx * dx + dz * dz > reach * reach) return 0;
  const afx = Math.sin(a.yaw), afz = Math.cos(a.yaw), bfx = Math.sin(b.yaw), bfz = Math.cos(b.yaw);
  const p = closestSegments(a.x - afx * ha, a.z - afz * ha, a.x + afx * ha, a.z + afz * ha, b.x - bfx * hb, b.z - bfz * hb, b.x + bfx * hb, b.z + bfz * hb, _seg);
  let nx = p.bx - p.ax, nz = p.bz - p.az, d = Math.hypot(nx, nz);
  const R = ra + rb;
  if (d >= R) return 0;
  if (d < 1e-3) { const k = Math.hypot(dx, dz) || 1; nx = dx / k; nz = dz / k; d = 0; } else { nx /= d; nz /= d; }
  const pen = R - d, ma = a.mass, mb = b.mass, im = 1 / ma + 1 / mb;
  // Разводим корпуса
  const k = (pen * 0.5) / im;
  a.x -= (nx * k) / ma; a.z -= (nz * k) / ma; b.x += (nx * k) / mb; b.z += (nz * k) / mb;
  // Точка контакта и плечи
  const cx = p.ax + nx * ra, cz = p.az + nz * ra, rax = cx - a.x, raz = cz - a.z, rbx = cx - b.x, rbz = cz - b.z;
  // v точки = v + r × плечо; при вращении r вокруг y: (r·z, −r·x)
  const vax = a.vx + a.r * raz, vaz = a.vz - a.r * rax, vbx = b.vx + b.r * rbz, vbz = b.vz - b.r * rbx;
  const rel = (vax - vbx) * nx + (vaz - vbz) * nz;
  if (rel <= 0) return 0;
  const Ia = ma * a.cls.L * a.cls.L * 0.09, Ib = mb * b.cls.L * b.cls.L * 0.09;
  const ca = nx * raz - nz * rax, cb = nx * rbz - nz * rbx;
  const J = (1.15 * rel) / (im + (ca * ca) / Ia + (cb * cb) / Ib);
  a.vx -= (nx * J) / ma; a.vz -= (nz * J) / ma; b.vx += (nx * J) / mb; b.vz += (nz * J) / mb;
  a.r = clamp(a.r - (ca * J) / Ia, -1.2, 1.2); b.r = clamp(b.r + (cb * J) / Ib, -1.2, 1.2);
  a.vr += clamp((nx * Math.cos(a.yaw) - nz * Math.sin(a.yaw)) * rel * 0.05, -0.5, 0.5);
  b.vr -= clamp((nx * Math.cos(b.yaw) - nz * Math.sin(b.yaw)) * rel * 0.05, -0.5, 0.5);
  _seg.cx = cx; _seg.cz = cz; _seg.nx = nx; _seg.nz = nz;
  return rel;
}
export const lastContact = _seg;
