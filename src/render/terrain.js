// ЗАГЛУШКИ островов и портов: рельеф из той же функции высот, что и мели; дома и пальмы — примитивы.
import * as T from '../../vendor/three.module.min.js';
import { Geo, rgb, shade } from './geo.js';
import { RNG } from '../core/rng.js';
import { noise2 } from '../core/noise.js';
import { dist, clamp } from '../core/math.js';
import { NATIONS } from '../data/nations.js';

const mat = new T.MeshLambertMaterial({ vertexColors: true });
const SAND = rgb('#ecd9a0'), WET = rgb('#c9b178'), GRASS = rgb('#7fb04f'), GRASS2 = rgb('#5d9644'), ROCK = rgb('#9a8f82'), ROCK2 = rgb('#7b7168'), BED = rgb('#8fae8a');
const TRUNK = rgb('#8a6844'), PALM = rgb('#4f9a48'), PINE = rgb('#39754a'), WALL = rgb('#f0e3c6'), WALL2 = rgb('#dcc7a0'), PLANK = rgb('#9b7247'), STONE = rgb('#b9b1a3'), ASH = rgb('#4c474c'), ASH2 = rgb('#353137');
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function landColor(isl, h, slope, x, z) {
  const n = noise2(x * 0.05, z * 0.05, 3);
  if (isl.kind === 'rock') return mix(ROCK, ROCK2, n);
  if (h < -0.8) return mix(BED, WET, clamp((h + 5) / 4, 0, 1));
  if (h < 0.5) return WET;
  if (isl.kind === 'lair') return h < 2 ? mix(WET, ASH, 0.5) : mix(ASH, ASH2, n);
  if (h < 2.1) return SAND;
  if (slope > 1.15 || h > 27 + n * 16) return mix(ROCK, ROCK2, n);
  return mix(GRASS, GRASS2, clamp(n * 0.7 + h * 0.018, 0, 1));
}

function palm(g, x, y, z, s, rng) {
  const a = rng.range(0, 6.28), lx = Math.sin(a) * s * 0.9, lz = Math.cos(a) * s * 0.9, tx = x + lx, ty = y + s * 3.4, tz = z + lz;
  g.rod([x, y - 0.5, z], [tx, ty, tz], 0.26 * s, 0.16 * s, 4, TRUNK, false);
  for (let i = 0; i < 6; i++) {
    const q = a + (i / 6) * 6.28, dx = Math.sin(q), dz = Math.cos(q), r = s * 2.1, c = shade(PALM, 0.85 + 0.05 * i);
    const m1 = [tx + dx * r * 0.55 + dz * s * 0.5, ty + s * 0.35, tz + dz * r * 0.55 - dx * s * 0.5], m2 = [tx + dx * r * 0.55 - dz * s * 0.5, ty + s * 0.35, tz + dz * r * 0.55 + dx * s * 0.5], e = [tx + dx * r, ty - s * 0.7, tz + dz * r];
    g.tri([tx, ty, tz], m2, m1, c); g.tri(m2, e, m1, c);
  }
}
function pine(g, x, y, z, s, col = PINE) {
  g.rod([x, y - 0.5, z], [x, y + s, z], 0.24 * s, 0.2 * s, 4, TRUNK, false);
  g.rod([x, y + s * 0.8, z], [x, y + s * 2.6, z], 1.15 * s, 0, 6, col, false); g.rod([x, y + s * 2, z], [x, y + s * 3.7, z], 0.8 * s, 0, 6, shade(col, 1.12), false);
}
function house(g, x, y, z, yaw, w, d, h, roof, wall) {
  g.at(x, y, z, yaw); g.box(0, h / 2 - 1, 0, w, h + 2, d, wall); g.gable(0, h, 0, w * 1.14, d * 0.5, d * 1.18, roof);
  g.box(w * 0.18, h * 0.5, d / 2 + 0.03, w * 0.16, h * 0.34, 0.1, rgb('#5b4a3c')); g.box(-w * 0.2, h * 0.36, d / 2 + 0.03, w * 0.18, h * 0.72, 0.1, rgb('#6c4a30')); g.reset();
}

export class Terrain {
  constructor(world, scene) {
    this.world = world; this.group = new T.Group(); scene.add(this.group); this.items = [];
    for (const i of world.islands) this.items.push({ isl: i, mesh: null, r: i.r * 1.5 + 20 });
  }
  // Острова строятся лениво, по одному за кадр, когда игрок подплывает
  sync(x, z, all = false) {
    for (const it of this.items) {
      const d = dist(x, z, it.isl.x, it.isl.z) - it.r, vis = d < 420;
      if (it.mesh) it.mesh.visible = vis;
      else if (d < 380) { it.mesh = this.#build(it.isl); this.group.add(it.mesh); if (!all) return; }
    }
  }
  #build(isl) {
    const w = this.world, g = new Geo(), rng = new RNG(isl.seed), step = isl.kind === 'rock' ? 2.6 : isl.r > 100 ? 6.5 : 5.2, R = isl.r * 1.42 + 12, n = Math.ceil(R / step);
    const H = (x, z) => w.islandHeight(isl, x, z), pts = [], W = 2 * n + 1;
    for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
      // Сдвиг вершин убирает «сеточность»
      const jx = (noise2(i * 3.7, j * 2.9, isl.seed) - 0.5) * step * 0.55, jz = (noise2(i * 2.3, j * 4.1, isl.seed + 7) - 0.5) * step * 0.55;
      const x = isl.x + i * step + jx, z = isl.z + j * step + jz; pts.push([x, H(x, z), z]);
    }
    const face = (a, b, c) => {
      if (Math.max(a[1], b[1], c[1]) < -3.2) return;
      const h = (a[1] + b[1] + c[1]) / 3, sl = (Math.max(a[1], b[1], c[1]) - Math.min(a[1], b[1], c[1])) / step;
      g.tri(a, b, c, landColor(isl, h, sl, a[0], a[2]));
    };
    for (let j = 0; j < W - 1; j++) for (let i = 0; i < W - 1; i++) {
      const a = pts[j * W + i], b = pts[j * W + i + 1], c = pts[(j + 1) * W + i], d = pts[(j + 1) * W + i + 1];
      if ((i + j) & 1) { face(a, c, b); face(b, c, d); } else { face(a, c, d); face(a, d, b); }
    }
    const port = isl.port && w.portById[isl.port];
    const taken = [];
    if (port) this.#town(g, port, isl, rng, H, taken);
    if (isl.kind === 'lair') this.#lair(g, isl, rng, H);
    if (isl.kind !== 'rock') {
      const count = Math.round(isl.r * (isl.kind === 'lair' ? 0.3 : 0.75));
      for (let k = 0; k < count; k++) {
        const a = rng.range(0, 6.28), d = Math.sqrt(rng.next()) * isl.r * 0.95, x = isl.x + Math.sin(a) * d, z = isl.z + Math.cos(a) * d, h = H(x, z);
        if (h < 1.2 || h > 34 || taken.some((t) => dist(x, z, t[0], t[1]) < t[2])) continue;
        if (isl.kind === 'lair') g.rod([x, h - 0.5, z], [x + rng.range(-1, 1), h + rng.range(3, 6), z + rng.range(-1, 1)], 0.3, 0.05, 4, rgb('#2b2528'), false);
        else if (h < 7 && rng.chance(0.75)) palm(g, x, h, z, rng.range(1.2, 1.9), rng); else pine(g, x, h, z, rng.range(1.5, 2.6), isl.port === 'f_timber' ? shade(PINE, 0.85) : PINE);
      }
    }
    const m = new T.Mesh(g.build(), mat); m.matrixAutoUpdate = false; m.receiveShadow = true;
    return m;
  }
  #town(g, p, isl, rng, H, taken) {
    const nat = NATIONS[p.nation], roof = rgb(p.nation === 'pirates' ? '#5c4038' : p.nation === 'traders' ? '#3c8a77' : nat.color), roof2 = mix(roof, rgb('#b9683f'), 0.55);
    // Пирс от берега к точке швартовки
    const ex = p.dockX - p.dx * 15, ez = p.dockZ - p.dz * 15, sx = p.shoreX - p.dx * 6, sz = p.shoreZ - p.dz * 6, L = dist(sx, sz, ex, ez), yaw = Math.atan2(p.dx, p.dz);
    g.at(sx, 0, sz, yaw); g.box(0, 1.7, L / 2, 5, 0.5, L, PLANK, shade(PLANK, 1.15)); g.box(0, 1.7, L, 17, 0.5, 5, PLANK, shade(PLANK, 1.1));
    for (let k = 3; k < L; k += 7) for (const s of [-2.3, 2.3]) g.box(s, -1, k, 0.6, 7, 0.6, shade(PLANK, 0.7));
    for (const s of [-7.5, 7.5]) g.box(s, 0, L, 0.8, 6.5, 0.8, shade(PLANK, 0.7));
    g.box(5.5, 2.9, L, 1.9, 1.9, 1.9, WALL2); g.box(-5.2, 2.6, L + 0.6, 1.5, 1.5, 1.5, shade(PLANK, 0.9)); g.reset();
    taken.push([sx, sz, 9]);
    // Дома вдоль берега и на склоне
    const want = { capital: 30, colony: 18, factory: 9, pirate: 14 }[p.kind]; let made = 0;
    for (let k = 0; k < 500 && made < want; k++) {
      const a = p.dir + rng.gauss() * 0.42, d = dist(p.x, p.z, p.shoreX, p.shoreZ) * rng.range(0.42, 0.97), x = p.x + Math.sin(a) * d, z = p.z + Math.cos(a) * d, h = H(x, z);
      if (h < 1.5 || h > 17 || taken.some((t) => dist(x, z, t[0], t[1]) < t[2] + 3.4)) continue;
      const w = rng.range(5, 8), q = Math.abs(H(x + 3, z) - h) + Math.abs(H(x, z + 3) - h); if (q > 3.4) continue;
      house(g, x, h, z, yaw + rng.pick([0, 0, Math.PI / 2]) + rng.range(-0.15, 0.15), w, rng.range(4.5, 6), rng.range(3, p.kind === 'capital' ? 6.5 : 4.4), rng.chance(0.6) ? roof : roof2, rng.chance(0.6) ? WALL : WALL2);
      taken.push([x, z, w * 0.62]); made++;
    }
    // Ориентир: собор, маяк, вышка или склад
    const mark = (f) => { for (let k = 0; k < 200; k++) { const a = p.dir + rng.range(-0.75, 0.75), d = dist(p.x, p.z, p.shoreX, p.shoreZ) * rng.range(0.35, 0.9), x = p.x + Math.sin(a) * d, z = p.z + Math.cos(a) * d, h = H(x, z); if (h > 2 && h < 20 && !taken.some((t) => dist(x, z, t[0], t[1]) < t[2] + 5)) { taken.push([x, z, 7]); return f(x, h, z); } } };
    if (p.kind === 'capital') mark((x, h, z) => { house(g, x, h, z, yaw, 8, 15, 8, roof, WALL); g.at(x, h, z, yaw); g.box(0, 8, 8, 5, 18, 5, WALL); g.rod([0, 17, 8], [0, 25, 8], 3.6, 0, 4, roof, false); g.reset(); });
    if (p.kind === 'factory') mark((x, h, z) => { g.at(x, h, z, yaw); g.box(0, 2.6, 0, 16, 8, 9, WALL2); g.gable(0, 6.6, 0, 17.5, 4, 10.5, roof); g.box(-5, 7, -3, 1.8, 12, 1.8, rgb('#a65b43')); g.box(0, 2, 4.6, 4.5, 5, 0.2, rgb('#6c4a30')); g.reset(); });
    if (p.kind !== 'factory') mark((x, h, z) => { g.rod([x, h - 1, z], [x, h + 15, z], 2.7, 1.7, 8, WALL); g.rod([x, h + 6, z], [x, h + 9, z], 2.35, 2.15, 8, roof); g.box(x, h + 16, z, 2.6, 2.2, 2.6, rgb('#ffe09a')); g.rod([x, h + 17, z], [x, h + 19.5, z], 2.3, 0, 8, roof, false); });
    // Форт
    if (p.fort) {
      const y = H(p.fortX, p.fortZ), s = 6 + p.fort * 1.2, c = p.nation === 'pirates' ? shade(STONE, 0.62) : STONE; taken.push([p.fortX, p.fortZ, s + 2]);
      g.rod([p.fortX, y - 5, p.fortZ], [p.fortX, y + 5.5, p.fortZ], s + 1.2, s, 8, c);
      for (let k = 0; k < 8; k++) { const q = (k / 8) * 6.28 + 0.39; g.at(p.fortX + Math.sin(q) * (s - 0.6), y + 6.3, p.fortZ + Math.cos(q) * (s - 0.6), q); g.box(0, 0, 0, 2.6, 1.8, 1.2, c); g.rod([0, -0.4, 0.4], [0, -0.3, 2.6], 0.4, 0.34, 5, rgb('#2c2a2c')); g.reset(); }
      g.box(p.fortX, y + 8, p.fortZ, 4.5, 5.4, 4.5, shade(c, 0.92)); g.rod([p.fortX, y + 10, p.fortZ], [p.fortX, y + 19, p.fortZ], 0.22, 0.12, 5, TRUNK);
      const f = (o, k) => g.quad([p.fortX, y + 19 - o * 1.2, p.fortZ], [p.fortX + 5, y + 19 - o * 1.2, p.fortZ], [p.fortX + 5, y + 17.8 - o * 1.2, p.fortZ], [p.fortX, y + 17.8 - o * 1.2, p.fortZ], k);
      const c1 = rgb(nat.color), c2 = rgb(nat.color2); [c1, c2, c1].forEach((k, o) => { f(o, k); });
      for (const [o, k] of [[0, c1], [1, c2], [2, c1]]) g.quad([p.fortX + 5, y + 19 - o * 1.2, p.fortZ], [p.fortX, y + 19 - o * 1.2, p.fortZ], [p.fortX, y + 17.8 - o * 1.2, p.fortZ], [p.fortX + 5, y + 17.8 - o * 1.2, p.fortZ], k);
    }
    // Плантации вокруг факторий
    if (p.kind === 'factory' && p.own.good !== 'iron' && p.own.good !== 'silver') {
      const crop = { sugar: '#a9c95a', timber: '#4a7a48', coffee: '#5a7f3c', tobacco: '#8fae4a', cotton: '#f3f0e4', spice: '#c98a45' }[p.own.good];
      for (let k = 0, m = 0; k < 200 && m < 7; k++) { const a = rng.range(0, 6.28), d = rng.range(0.15, 0.7) * isl.r, x = p.x + Math.sin(a) * d, z = p.z + Math.cos(a) * d, h = H(x, z); if (h < 2.2 || taken.some((t) => dist(x, z, t[0], t[1]) < t[2] + 7)) continue; taken.push([x, z, 8]); m++; for (let r = -2; r <= 2; r++) for (let q = -2; q <= 2; q++) { const X = x + r * 2.6, Z = z + q * 2.6; g.box(X, H(X, Z) + 0.5, Z, 1.5, 1.4, 1.9, shade(rgb(crop), 0.9 + 0.05 * ((r + q) & 3))); } }
    }
  }
  #lair(g, isl, rng, H) {
    for (let k = 0; k < 16; k++) { const a = rng.range(0, 6.28), d = rng.range(0.3, 0.85) * isl.r, x = isl.x + Math.sin(a) * d, z = isl.z + Math.cos(a) * d, h = H(x, z); if (h > 1) g.rod([x, h - 2, z], [x + rng.range(-3, 3), h + rng.range(8, 24), z + rng.range(-3, 3)], rng.range(2.5, 5), 0.3, 5, rng.chance(0.5) ? ASH : ASH2, false); }
  }
}
