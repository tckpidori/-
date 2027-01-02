// ЗАГЛУШКИ моделей кораблей. Единственная точка замены на настоящие модели:
// верните из createShipView объект с теми же методами — остальной игре всё равно, что внутри.
//   root    — THREE.Object3D; нос смотрит в +Z, ватерлиния в y = 0, размеры из data/ships.js
//   sync(s) — s.sailSet 0..1, s.sails/s.stats.sails, ветер; вызывается каждый кадр
import * as T from '../../vendor/three.module.min.js';
import { Geo, rgb, shade } from './geo.js';
import { mastLayout } from '../sim/ship.js';
import { SAIL_COLORS, HULL_COLORS } from '../data/upgrades.js';
import { NATIONS } from '../data/nations.js';
import { wrapAngle, clamp } from '../core/math.js';

const hullMat = new T.MeshLambertMaterial({ vertexColors: true });
const DECK = rgb('#c79f68'), WOOD = rgb('#7a5535'), MAST = rgb('#a87c4c'), DARK = rgb('#241c1a'), BELOW = rgb('#3d2c26'), GLASS = rgb('#ffd98a');
const cache = new Map();

const halfW = (c, t) => (c.B / 2) * (t < 0 ? 1 - 0.26 * t * t : Math.max(0.03, 1 - Math.pow(t, 2.5)));
const sheer = (c, t) => c.H * (1 + 0.16 * t * t + (t > 0.55 ? (t - 0.55) * 0.5 : 0) + (t < -0.5 && c.tier > 2 ? 0.34 : 0));

function hullGeo(c, colorId, mods) {
  const key = `${c.id}|${colorId}|${mods.ram || 0}|${mods.chasers ? 1 : 0}|${mods.copper ? 1 : 0}`;
  if (cache.has(key)) return cache.get(key);
  const g = new Geo(), hc = HULL_COLORS.find((h) => h.id === colorId) || HULL_COLORS[0];
  const main = rgb(hc.hex), stripe = rgb(hc.stripe), N = 12, L2 = c.L / 2, below = mods.copper ? rgb('#8a5a3c') : BELOW;
  const ring = (t) => {
    const w = halfW(c, t), h = sheer(c, t), k = 1 - 0.55 * Math.pow(Math.abs(t), 4);
    return { z: t * L2 * (t > 0 ? 1 : 0.98), y: [h, h * 0.72, h * 0.34, 0, -c.D * 0.55 * k, -c.D * k], x: [w * 0.95, w, w * 1.02, w * 0.97, w * 0.66, 0.02] };
  };
  const cols = [main, stripe, main, shade(main, 0.75), below];
  for (let i = 0; i < N; i++) {
    const a = ring((i / N) * 2 - 1), b = ring(((i + 1) / N) * 2 - 1);
    for (let j = 0; j < 5; j++) for (const s of [1, -1]) {
      const p = [s * a.x[j], a.y[j], a.z], q = [s * b.x[j], b.y[j], b.z], r = [s * b.x[j + 1], b.y[j + 1], b.z], o = [s * a.x[j + 1], a.y[j + 1], a.z];
      if (s < 0) g.quad(o, r, q, p, cols[j]); else g.quad(p, q, r, o, cols[j]);
    }
    const ya = a.y[0] - c.H * 0.2, yb = b.y[0] - c.H * 0.2;
    g.quad([a.x[0] * 0.94, ya, a.z], [-a.x[0] * 0.94, ya, a.z], [-b.x[0] * 0.94, yb, b.z], [b.x[0] * 0.94, yb, b.z], i % 2 ? DECK : shade(DECK, 0.95));
  }
  // Корма
  const s0 = ring(-1);
  for (let j = 0; j < 5; j++) g.quad([-s0.x[j], s0.y[j], s0.z], [s0.x[j], s0.y[j], s0.z], [s0.x[j + 1], s0.y[j + 1], s0.z], [-s0.x[j + 1], s0.y[j + 1], s0.z], j === 1 ? stripe : shade(main, 0.9));
  if (c.tier > 2) for (let k = 0; k < 3; k++) g.box((k - 1) * c.B * 0.22, c.H * 1.12, -L2 * 0.98 - 0.05, c.B * 0.13, c.H * 0.2, 0.1, GLASS);
  // Надстройки
  if (c.tier > 2) g.box(0, c.H * 1.42, -L2 * 0.76, halfW(c, -0.76) * 1.75, c.H * 0.34, c.L * 0.2, main, DECK);
  if (c.tier > 3) g.box(0, c.H * 1.14, L2 * 0.6, halfW(c, 0.6) * 1.5, c.H * 0.3, c.L * 0.12, main, DECK);
  if (c.tier <= 2) g.box(0, c.H * 1.0, -L2 * 0.55, c.B * 0.4, c.H * 0.45, c.L * 0.14, WOOD, DECK);
  g.box(0, c.H * 0.9, L2 * 0.06, c.B * 0.3, 0.3, c.L * 0.1, DARK);
  // Пушечные порты
  const rows = c.guns > 30 ? 3 : c.guns > 20 ? 2 : 1, per = Math.ceil(c.guns / rows);
  for (let r = 0; r < rows; r++) for (let i = 0; i < per; i++) {
    const t = per > 1 ? (i / (per - 1)) * 2 - 1 : 0, z = t * c.L * 0.36, w = halfW(c, (z / L2)) * 1.01, y = c.H * (rows === 1 ? 0.55 : 0.26 + r * 0.27), sz = Math.min(0.9, 0.4 + c.H * 0.08);
    for (const s of [1, -1]) { g.box(s * w, y, z, 0.16, sz, sz, DARK); g.rod([s * w, y, z], [s * (w + 0.55 + c.H * 0.08), y, z], 0.15 + c.H * 0.02, 0.13 + c.H * 0.02, 5, DARK); }
  }
  // Вёсла галеры
  if (c.rig === 'oar') { const n = Math.floor(c.L / 2.4); for (let i = 0; i < n; i++) { const t = (i / (n - 1)) * 1.2 - 0.62, z = t * L2, w = halfW(c, t); for (const sd of [1, -1]) g.rod([sd * w, c.H * 0.5, z], [sd * (w + c.B * 0.95), -0.25, z - 0.9], 0.1, 0.16, 4, MAST); } }
  // Рангоут: мачты и бушприт
  for (const m of mastLayout(c)) g.rod([0, c.H * 0.6, m.z * c.L], [0, m.h, m.z * c.L - m.h * 0.02], 0.014 * c.L + 0.08, 0.06, 6, MAST);
  const by = sheer(c, 0.95);
  g.rod([0, by, L2 * 0.9], [0, by + c.L * 0.1, L2 + c.L * 0.2], 0.1 + c.L * 0.006, 0.07, 5, MAST);
  if (mods.ram) g.rod([0, 0.1, L2 * 0.9], [0, -0.1, L2 + 1.2 + c.L * 0.05], 0.4 + c.H * 0.08, 0, 5, rgb('#565a60'));
  if (mods.chasers) for (const s of [1, -1]) g.rod([s * c.B * 0.14, by, L2 * 0.72], [s * c.B * 0.1, by + 0.1, L2 * 0.98], 0.2, 0.17, 5, DARK);
  // Фонарь
  g.box(0, sheer(c, -1) + c.H * 0.55, -L2 * 0.97, 0.35, 0.5, 0.35, GLASS);
  const geo = g.build(); cache.set(key, geo);
  return geo;
}

// Паруса, реи и флаг живут в одной сетке; поворот, наполнение и уборка — в вершинном шейдере.
// aR: [пивот z, верх y, тип, вес «пуза»];  тип: 0 рей прямой, 1 прямой парус, 2 гик, 3 косой парус, 4 флаг
class Rig {
  constructor() { this.p = []; this.c = []; this.r = []; this.uv = []; }
  v(p, col, r, uv) { this.p.push(...p); this.c.push(...col); this.r.push(...r); this.uv.push(...uv); }
  // Двойной лист (без толщины, материал двусторонний): сетка nx×ny, f(u,v) → точка, bil(u,v)
  sheet(nx, ny, f, bil, col, pz, top, type, seed) {
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const P = (a, b) => { const u = a / nx, v = b / ny, c = typeof col === 'function' ? col((i + 0.5) / nx, (j + 0.5) / ny) : shade(col, 0.94 + 0.06 * ((j + i) % 2)); this.v(f(u, v), c, [pz, top, type, bil(u, v)], [u + seed, v]); };
      P(i, j); P(i + 1, j); P(i + 1, j + 1); P(i, j); P(i + 1, j + 1); P(i, j + 1);
    }
  }
  rod(a, b, r, col, pz, type) {
    const g = new Geo(); g.rod(a, b, r, r * 0.7, 5, col);
    for (let i = 0; i < g.p.length; i += 3) this.v([g.p[i], g.p[i + 1], g.p[i + 2]], col, [pz, 0, type, 0], [0, 0]);
  }
  build() {
    const g = new T.BufferGeometry(), F = T.Float32BufferAttribute;
    g.setAttribute('position', new F(this.p, 3)); g.setAttribute('color', new F(this.c, 3)); g.setAttribute('aR', new F(this.r, 4)); g.setAttribute('uv', new F(this.uv, 2));
    g.setAttribute('normal', new F(new Float32Array(this.p.length).fill(0.577), 3));
    g.computeBoundingSphere(); g.boundingSphere.radius *= 1.25;
    return g;
  }
}
const flagColor = (n) => {
  const a = rgb(n.color), b = rgb(n.color2), w = [0.95, 0.94, 0.9];
  return (u, v) => {
    switch (n.flag) {
      case 'cross': return Math.abs(u - 0.5) < 0.13 || Math.abs(v - 0.5) < 0.17 ? a : b;
      case 'tri-v': return u < 0.34 ? a : u < 0.67 ? w : rgb('#c8352e');
      case 'band-h': return v > 0.3 && v < 0.7 ? a : b;
      case 'tri-h': return v < 0.34 ? a : v < 0.67 ? b : rgb('#2c4f9e');
      case 'skull': return Math.abs(u - 0.5) < 0.2 && Math.abs(v - 0.5) < 0.28 ? b : a;
      default: return v > 0.35 && v < 0.65 ? b : a;
    }
  };
};
function rigGeo(c, sailId, nation) {
  const key = `rig|${c.id}|${sailId}|${nation}`;
  if (cache.has(key)) return cache.get(key);
  const R = new Rig(), col = rgb((SAIL_COLORS.find((s) => s.id === sailId) || SAIL_COLORS[0]).hex), masts = mastLayout(c), L2 = c.L / 2;
  let seed = 0;
  const square = (z, y0, y1, w0, w1, o = 0) => { // нижняя кромка y0 шириной w0, верх y1 шириной w1
    R.rod([-w1 * 0.56, y1, z + 0.25], [w1 * 0.56, y1, z + 0.25], 0.09 + c.L * 0.003, MAST, z, 0);
    R.sheet(5, 4, (u, v) => { const w = w1 + (w0 - w1) * v; return [(u - 0.5) * w, y1 + (y0 - y1) * v + 0.06 * w * Math.sin(u * Math.PI) * v, z + 0.4]; }, (u, v) => Math.sin(u * Math.PI) * Math.sin(Math.min(1, v * 0.85 + 0.1) * Math.PI) * w0 * 0.17, col, z, y1, 1, ++seed * 7);
  };
  const tri = (a, b, d, pz, type, k) => R.sheet(3, 4, (u, v) => { // a — верх, b–d — нижняя кромка
    const x = [b[0] + (d[0] - b[0]) * u, b[1] + (d[1] - b[1]) * u, b[2] + (d[2] - b[2]) * u]; return [a[0] + (x[0] - a[0]) * v, a[1] + (x[1] - a[1]) * v, a[2] + (x[2] - a[2]) * v]; }, (u, v) => Math.sin(u * Math.PI) * v * (1.3 - v) * k, col, pz, a[1], type, ++seed * 7);
  const b0 = c.H + 1.6, wide = (m) => c.B * 1.75 * (m.h / masts[Math.min(1, masts.length - 1)].h), last = masts[masts.length - 1];
  // Мачта с прямыми парусами; low — вместо нижнего паруса стоит бизань на гафеле
  const squareMast = (m, low) => {
    const z = m.z * c.L, h = m.h, w = wide(m);
    if (low) gaff(z, b0, h * 0.62, c.L * 0.19); else square(z, b0, b0 + (h - b0) * 0.36, w * 1.02, w * 0.94);
    square(z, b0 + (h - b0) * 0.4, b0 + (h - b0) * 0.69, w * 0.92, w * 0.74);
    square(z, b0 + (h - b0) * 0.72, b0 + (h - b0) * 0.93, w * 0.7, w * 0.5);
  };
  const topsail = (m, k = 1) => square(m.z * c.L, b0 + (m.h - b0) * 0.72, b0 + (m.h - b0) * 0.94, wide(m) * 0.62 * k, wide(m) * 0.44 * k);
  const lateen = (m) => {
    const z = m.z * c.L, h = m.h, len = c.L * 0.2 * (h / masts[0].h);
    R.rod([0, c.H + 1.2, z + len * 1.05], [0, h * 1.04, z - len * 0.75], 0.16, MAST, z, 2);
    tri([0, h * 1.02, z - len * 0.7], [0, c.H + 1.3, z + len], [0, c.H + 1.5, z - len * 1.15], z, 3, len * 0.42);
  };
  if (c.rig === 'square') for (const m of masts) squareMast(m, masts.length === 3 && m === last);
  // Смешанное: прямые паруса впереди, косой грот с марселем над ним
  else if (c.rig === 'mixed') for (const m of masts) { if (m !== last) squareMast(m, false); else { gaff(m.z * c.L, c.H + 1.1, m.h * 0.68, c.L * 0.27); topsail(m); } }
  else if (c.rig === 'lateen' || c.rig === 'oar') for (const m of masts) lateen(m);
  // Шхуна: гафельные паруса на всех мачтах и марсель на фок-мачте
  else if (c.rig === 'schooner') masts.forEach((m, i) => { gaff(m.z * c.L, c.H + 1.1, m.h * (i ? 0.86 : 0.7), c.L * 0.27); if (!i) topsail(m, 1.1); });
  else for (const m of masts) gaff(m.z * c.L, c.H + 1.1, m.h * 0.86, c.L * (masts.length === 1 ? 0.42 : 0.28));
  function gaff(z, y0, y1, len) {
    R.rod([0, y0, z], [0, y0 + 0.2, z - len], 0.13, MAST, z, 2); R.rod([0, y1 * 0.9, z], [0, y1, z - len * 0.66], 0.1, MAST, z, 2);
    R.sheet(4, 4, (u, v) => [0, (y1 * 0.9 + (y1 - y1 * 0.9) * u) * (1 - v) + (y0 + 0.25) * v, z - 0.15 - u * (len * 0.66 + (len * 0.3) * v)], (u, v) => Math.sin(u * Math.PI) * Math.sin(v * Math.PI) * len * 0.2, col, z, y1, 3, ++seed * 7);
  }
  // Кливера
  const f = masts[0], by = sheer(c, 0.95), jz = f.z * c.L;
  tri([0, f.h * 0.82, jz + 0.5], [0, by + c.L * 0.085, L2 + c.L * 0.16], [0, c.H + 1.6, jz + c.L * 0.06], L2 + c.L * 0.16, 5, c.L * 0.06);
  // Флаг на гроте и кормовой флаг
  const M = masts.reduce((a, b) => (b.h > a.h ? b : a)), fs = 1.5 + c.L * 0.055, n = NATIONS[nation] || NATIONS.traders, fc = flagColor(n);
  const flag = (y, z, s) => R.sheet(6, 3, (u, v) => [0, y - v * s * 0.64, z + u * s], (u) => u, fc, z, y, 4, 0);
  flag(M.h + fs * 0.1, M.z * c.L - M.h * 0.02, fs); flag(sheer(c, -1) + c.H * 0.9 + fs * 0.7, -L2 * 0.97, fs * 0.9);
  const g = R.build(); cache.set(key, g);
  return g;
}

function rigMaterial() {
  const u = { uSet: { value: 1 }, uSq: { value: 0 }, uFa: { value: 0 }, uSide: { value: 1 }, uFill: { value: 1 }, uFlag: { value: 0 }, uT: { value: 0 }, uDmg: { value: 0 } };
  const m = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide, flatShading: true });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      attribute vec4 aR; uniform float uSet, uSq, uFa, uSide, uFill, uFlag, uT; varying vec2 vS; varying float vK;
      vec2 rotY(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(p.x * c + p.y * s, -p.x * s + p.y * c); }`)
      .replace('#include <begin_vertex>', `vec3 transformed = position; vS = uv; vK = aR.z;
      float k = aR.z; vec2 q = vec2(position.x, position.z - aR.x);
      float flap = sin(uT * 7.0 + position.y * 0.9 + aR.x) * (1.0 - uFill) * 0.25;
      if (k > 0.5 && k < 1.5) { transformed.y = mix(aR.y - 0.35 + (position.y - aR.y) * 0.06, position.y, uSet); q.y += aR.w * (uFill + flap) * uSet; }
      if (k > 2.5 && k < 3.5) { transformed.y = mix(aR.y * 0.45 + position.y * 0.55, position.y, uSet); q.y *= mix(0.16, 1.0, uSet); q.x += aR.w * uSide * (uFill + flap) * uSet; }
      if (k > 4.5) { q *= 1.0; q.x += aR.w * uSide * (uFill + flap) * uSet; float s = mix(0.12, 1.0, uSet); q.y *= s; transformed.y = mix(aR.y * 0.25 + position.y * 0.3, position.y, uSet); }
      if (k < 1.5) q = rotY(q, uSq); else if (k < 3.5) q = rotY(q, uFa);
      else if (k < 4.5) { q.x += sin(aR.w * 7.0 - uT * 9.0) * 0.16 * aR.w * (1.0 + aR.w); q = rotY(q, uFlag); }
      transformed.xz = vec2(q.x, q.y + aR.x);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      uniform float uDmg, uSet; varying vec2 vS; varying float vK;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      if (uDmg > 0.04 && (vK > 0.5 && vK < 1.5 || vK > 2.5 && vK < 3.5 || vK > 4.5)) {
        vec2 cell = floor(vS * vec2(5.0, 6.0)); float h = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
        vec2 f = fract(vS * vec2(5.0, 6.0)) - 0.5; if (h < uDmg && length(f) < 0.18 + 0.4 * (uDmg - h) + 0.1 * h) discard; }`);
  };
  m.customProgramCacheKey = () => 'rig-v1';
  return { m, u };
}

export function createShipView(s) {
  const root = new T.Group(); root.rotation.order = 'YXZ';
  const hull = new T.Mesh(hullGeo(s.cls, s.hullColor, s.mods), hullMat);
  const { m, u } = rigMaterial(), rig = new T.Mesh(rigGeo(s.cls, s.sailColor, s.role === 'dummy' ? 'traders' : s.nation), m);
  hull.castShadow = rig.castShadow = true;
  root.add(hull, rig);
  let white = null;
  const look = () => `${s.sailColor}|${s.hullColor}|${s.nation}|${s.mods.ram || 0}|${s.mods.chasers || 0}|${s.mods.copper || 0}|${s.state === 'surrendered'}`;
  let was = look();
  return {
    root,
    sync(env, time, dt) {
      if (look() !== was) {
        was = look(); hull.geometry = hullGeo(s.cls, s.hullColor, s.mods); rig.geometry = rigGeo(s.cls, s.sailColor, s.nation);
        if (s.state === 'surrendered' && !white) { const M = mastLayout(s.cls)[0], g = new Geo(); g.quad([0, M.h + 1, M.z * s.cls.L], [0, M.h + 1, M.z * s.cls.L - 5], [0, M.h - 2.4, M.z * s.cls.L - 5], [0, M.h - 2.4, M.z * s.cls.L], [1, 1, 1]); white = new T.Mesh(g.build(), new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide })); root.add(white); }
        if (white) white.visible = s.state === 'surrendered';
      }
      const d = wrapAngle(env.windDir - s.yaw), lat = Math.sin(d), run = (Math.cos(d) + 1) / 2, k = 1 - Math.exp(-dt * 3);
      u.uSet.value = s.sailSet; u.uT.value = time + s.id;
      u.uSq.value += (clamp(d * 0.5, -0.95, 0.95) - u.uSq.value) * k;
      u.uSide.value += ((lat > 0 ? 1 : -1) - u.uSide.value) * k;
      u.uFa.value += (-(lat > 0 ? 1 : -1) * (0.2 + 1.05 * run) - u.uFa.value) * k;
      u.uFill.value += (clamp(0.35 + run * 0.9, 0.3, 1.1) * clamp(env.wind, 0.5, 1.3) - u.uFill.value) * k;
      u.uFlag.value = d; u.uDmg.value = 1 - s.sails / s.stats.sails;
    },
    dispose() { m.dispose(); if (white) { white.geometry.dispose(); white.material.dispose(); } },
  };
}
