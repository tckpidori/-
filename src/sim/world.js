// Архипелаг: рельеф, порты, навигационная сетка. Один и тот же seed даёт один и тот же мир.
import { RNG } from '../core/rng.js';
import { fbm, noise2 } from '../core/noise.js';
import { clamp, clamp01, smoothstep, dist, TAU } from '../core/math.js';
import { PORTS, LAIR } from '../data/ports.js';

export const WORLD_HALF = 1720;  // край карты
export const DEEP = -22;         // предельная глубина
const CELL = 8;
const NAV = 20;

export class World {
  constructor(seed = 1717) {
    this.seed = seed;
    this.n = Math.ceil((WORLD_HALF * 2) / CELL) + 1;
    this.grid = new Float32Array(this.n * this.n).fill(DEEP);
    this.islands = [];
    this.ports = [];
    this.#placeIslands();
    for (const i of this.islands) this.#raster(i);
    this.#placeHarbours();
    this.#buildNav();
  }

  #placeIslands() {
    const rng = new RNG(this.seed);
    const add = (o) => { o.id = this.islands.length; o.seed = (this.seed * 31 + o.id * 977) | 0; this.islands.push(o); return o; };
    for (const p of PORTS) add({ x: p.x, z: p.z, r: p.r, h: p.h, slope: 0.34, port: p.id, kind: 'port' });
    add({ x: LAIR.x, z: LAIR.z, r: LAIR.r, h: LAIR.h, slope: 0.34, kind: 'lair' });
    let guard = 0, made = 0;
    while (made < 30 && guard++ < 4000) {
      const r = rng.range(38, 100), x = rng.range(-1560, 1560), z = rng.range(-1560, 1560);
      if (this.islands.some((i) => dist(x, z, i.x, i.z) < (i.r + r) * 1.25 + (i.kind === 'port' ? 105 : 70))) continue;
      add({ x, z, r, h: rng.range(8, 20) + r * 0.25, slope: rng.range(0.24, 0.42), kind: 'wild' });
      made++;
    }
    guard = made = 0;
    while (made < 34 && guard++ < 4000) {
      const r = rng.range(8, 17), x = rng.range(-1600, 1600), z = rng.range(-1600, 1600);
      if (this.islands.some((i) => dist(x, z, i.x, i.z) < i.r * 1.2 + r + (i.kind === 'port' ? 150 : 45))) continue;
      add({ x, z, r, h: rng.range(4, 10), slope: 0.75, kind: 'rock' });
      made++;
    }
    this.wild = this.islands.filter((i) => i.kind === 'wild');
  }

  islandHeight(i, x, z) {
    const f = i.kind === 'rock' ? 0.06 : 1.1 / i.r;
    const warp = i.kind === 'rock' ? 0.25 : 0.42;
    const wx = fbm(x * f, z * f, 3, i.seed) * i.r * warp;
    const wz = fbm(x * f + 40, z * f - 17, 3, i.seed + 5) * i.r * warp;
    const d = Math.hypot(x - i.x + wx, z - i.z + wz) / i.r;
    if (d >= 1) return Math.max(DEEP, -(d - 1) * i.r * i.slope);
    const t = 1 - d;
    if (i.kind === 'rock') return 0.6 + t * i.h * (0.7 + 0.6 * noise2(x * 0.3, z * 0.3, i.seed));
    if (t < 0.13) return (t / 0.13) * 1.8;
    const hill = Math.pow(smoothstep(0.13, 0.95, t), 1.25);
    return 1.8 + hill * i.h * (0.72 + 0.5 * fbm(x * 0.028, z * 0.028, 3, i.seed + 9));
  }

  heightRaw(x, z) {
    let h = DEEP;
    for (const i of this.islands) {
      const reach = i.r * 1.5 + 22 / i.slope;
      if (Math.abs(x - i.x) > reach || Math.abs(z - i.z) > reach) continue;
      const v = this.islandHeight(i, x, z);
      if (v > h) h = v;
    }
    return h;
  }

  #raster(i) {
    const reach = i.r * 1.5 + 22 / i.slope, n = this.n;
    const a = (v) => clamp(Math.floor((v + WORLD_HALF) / CELL), 0, n - 1);
    for (let gz = a(i.z - reach); gz <= a(i.z + reach); gz++)
      for (let gx = a(i.x - reach); gx <= a(i.x + reach); gx++) {
        const v = this.islandHeight(i, gx * CELL - WORLD_HALF, gz * CELL - WORLD_HALF), k = gz * n + gx;
        if (v > this.grid[k]) this.grid[k] = v;
      }
  }

  // Высота дна/суши, билинейно по сетке. Суша > 0, вода < 0.
  height(x, z) {
    const n = this.n;
    const gx = clamp((x + WORLD_HALF) / CELL, 0, n - 1.001), gz = clamp((z + WORLD_HALF) / CELL, 0, n - 1.001);
    const ix = gx | 0, iz = gz | 0, fx = gx - ix, fz = gz - iz, g = this.grid, k = iz * n + ix;
    const a = g[k], b = g[k + 1], c = g[k + n], d = g[k + n + 1];
    return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
  }
  depth(x, z) { return -this.height(x, z); }
  // Градиент рельефа (направление подъёма)
  gradient(x, z, out) {
    const e = 5;
    out.x = (this.height(x + e, z) - this.height(x - e, z)) / (2 * e);
    out.z = (this.height(x, z + e) - this.height(x, z - e)) / (2 * e);
    return out;
  }
  // Ослабление волн на мелководье (та же формула в шейдере воды).
  shoal(x, z) { return 0.12 + 0.88 * clamp01(this.depth(x, z) / 9); }

  #placeHarbours() {
    for (const p of PORTS) {
      const isl = this.islands.find((i) => i.port === p.id);
      let best = null;
      for (let k = 0; k < 32; k++) {
        const a = (k / 32) * TAU, dx = Math.sin(a), dz = Math.cos(a);
        let shore = 0, deep = 0;
        for (let d = p.r * 0.4; d < p.r * 2.6; d += 3) {
          const h = this.height(p.x + dx * d, p.z + dz * d);
          if (h > 0.4) { shore = d; deep = 0; } else if (!deep && h < -7.2) deep = d;
        }
        if (!deep) continue;
        // Открытая вода перед гаванью
        let open = 0;
        for (let d = deep; d < deep + 260; d += 12) { if (this.height(p.x + dx * d, p.z + dz * d) < -7) open += 12; else break; }
        const cx = p.x + dx * (deep + 200), cz = p.z + dz * (deep + 200);
        const edge = Math.max(Math.abs(cx), Math.abs(cz)) > WORLD_HALF - 120 ? 400 : 0;
        // Порт смотрит к камере (на юг), чтобы город не закрывал причал
        const score = open * 1.2 - (deep - shore) * 2.2 - edge + dz * 70;
        if (!best || score > best.score) best = { score, a, dx, dz, shore, deep };
      }
      const d = best.deep + 12;
      this.ports.push({
        ...p, island: isl.id, dir: best.a, dx: best.dx, dz: best.dz,
        shoreX: p.x + best.dx * best.shore, shoreZ: p.z + best.dz * best.shore,
        dockX: p.x + best.dx * d, dockZ: p.z + best.dz * d,
        fortX: 0, fortZ: 0,
      });
      const q = this.ports[this.ports.length - 1];
      // Форт — на мысу сбоку от гавани
      let fb = null;
      for (const s of [-1, 1]) for (let da = 0.35; da < 1.1; da += 0.1) {
        const a = best.a + s * da;
        for (let r = p.r * 1.5; r > p.r * 0.4; r -= 4) {
          const x = p.x + Math.sin(a) * r, z = p.z + Math.cos(a) * r, h = this.height(x, z);
          if (h > 1.6) { const sc = -Math.abs(da - 0.6) * 20 + r * 0.3 + Math.cos(a) * 10; if (!fb || sc > fb.sc) fb = { sc, x, z }; break; }
        }
      }
      q.fortX = fb ? fb.x : q.shoreX; q.fortZ = fb ? fb.z : q.shoreZ;
    }
    this.portById = Object.fromEntries(this.ports.map((p) => [p.id, p]));
  }

  // ————— Навигация —————
  #buildNav() {
    const m = (this.navN = Math.floor((WORLD_HALF * 2) / NAV));
    this.nav = new Uint8Array(m * m); // 0 — нельзя, 1 — можно, 2 — глубоко и просторно
    for (let z = 0; z < m; z++) for (let x = 0; x < m; x++) {
      const wx = (x + 0.5) * NAV - WORLD_HALF, wz = (z + 0.5) * NAV - WORLD_HALF;
      if (Math.abs(wx) > WORLD_HALF - 50 || Math.abs(wz) > WORLD_HALF - 50) continue;
      let worst = 99, wide = 99;
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * TAU;
        worst = Math.min(worst, this.depth(wx + Math.sin(a) * 13, wz + Math.cos(a) * 13));
        wide = Math.min(wide, this.depth(wx + Math.sin(a) * 38, wz + Math.cos(a) * 38));
      }
      this.nav[z * m + x] = worst < 5.6 ? 0 : wide < 6 ? 1 : 2;
    }
  }
  navCell(x, z) {
    const m = this.navN;
    return [clamp(Math.floor((x + WORLD_HALF) / NAV), 0, m - 1), clamp(Math.floor((z + WORLD_HALF) / NAV), 0, m - 1)];
  }
  navOk(x, z) { const [a, b] = this.navCell(x, z); return this.nav[b * this.navN + a] > 0; }
  // Прямая видимость по воде
  clearLine(ax, az, bx, bz) {
    const d = dist(ax, az, bx, bz), n = Math.max(1, Math.ceil(d / 9));
    for (let i = 1; i < n; i++) { const t = i / n; if (!this.navOk(ax + (bx - ax) * t, az + (bz - az) * t)) return false; }
    return true;
  }
  #nearestNav(x, z) {
    const m = this.navN, [cx, cz] = this.navCell(x, z);
    for (let r = 0; r < 14; r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
      const a = cx + dx, b = cz + dz;
      if (a >= 0 && b >= 0 && a < m && b < m && this.nav[b * m + a]) return b * m + a;
    }
    return -1;
  }
  // A* по сетке 20 м + сглаживание. Возвращает список точек или null.
  findPath(ax, az, bx, bz) {
    const m = this.navN, nav = this.nav, s = this.#nearestNav(ax, az), t = this.#nearestNav(bx, bz);
    if (s < 0 || t < 0) return null;
    const N = m * m;
    if (!this._g) { this._g = new Float32Array(N); this._from = new Int32Array(N); this._mark = new Uint32Array(N); this._stamp = 0; }
    const g = this._g, from = this._from, mark = this._mark, st = ++this._stamp;
    const tx = t % m, tz = (t / m) | 0;
    const H = (k) => { const dx = Math.abs((k % m) - tx), dz = Math.abs(((k / m) | 0) - tz); return (dx + dz) - 0.5858 * Math.min(dx, dz); };
    const heap = [], key = [];
    const push = (k, f) => { let i = heap.length; heap.push(k); key.push(f); while (i) { const p = (i - 1) >> 1; if (key[p] <= key[i]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; [key[p], key[i]] = [key[i], key[p]]; i = p; } };
    const pop = () => {
      const r = heap[0], lk = heap.pop(), lf = key.pop();
      if (heap.length) { heap[0] = lk; key[0] = lf; let i = 0; for (;;) { let l = 2 * i + 1, c = i; if (l < heap.length && key[l] < key[c]) c = l; if (++l < heap.length && key[l] < key[c]) c = l; if (c === i) break; [heap[c], heap[i]] = [heap[i], heap[c]]; [key[c], key[i]] = [key[i], key[c]]; i = c; } }
      return r;
    };
    g[s] = 0; mark[s] = st; from[s] = -1; push(s, H(s));
    const closed = (this._closed ||= new Uint32Array(N));
    let found = false;
    while (heap.length) {
      const k = pop();
      if (k === t) { found = true; break; }
      if (closed[k] === st) continue;
      closed[k] = st;
      const x = k % m, z = (k / m) | 0;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const a = x + dx, b = z + dz;
        if (a < 0 || b < 0 || a >= m || b >= m) continue;
        const q = b * m + a, v = nav[q];
        if (!v || closed[q] === st) continue;
        const c = g[k] + (dx && dz ? 1.4142 : 1) * (v === 1 ? 2.4 : 1);
        if (mark[q] !== st || c < g[q]) { g[q] = c; mark[q] = st; from[q] = k; push(q, c + H(q)); }
      }
    }
    if (!found) return null;
    const raw = [];
    for (let k = t; k >= 0; k = from[k]) raw.push({ x: ((k % m) + 0.5) * NAV - WORLD_HALF, z: (((k / m) | 0) + 0.5) * NAV - WORLD_HALF });
    raw.reverse();
    const out = [raw[0]];
    let i = 0;
    while (i < raw.length - 1) {
      let j = Math.min(raw.length - 1, i + 60);
      while (j > i + 1 && !this.clearLine(raw[i].x, raw[i].z, raw[j].x, raw[j].z)) j--;
      out.push(raw[j]); i = j;
    }
    out[out.length - 1] = { x: bx, z: bz };
    return out;
  }
  pathLength(ax, az, path) {
    let d = 0, x = ax, z = az;
    for (const p of path) { d += dist(x, z, p.x, p.z); x = p.x; z = p.z; }
    return d;
  }
  nearestPort(x, z, filter) {
    let best = null, bd = Infinity;
    for (const p of this.ports) {
      if (filter && !filter(p)) continue;
      const d = dist(x, z, p.dockX, p.dockZ);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }
  // Случайная точка открытой воды в кольце вокруг (x, z)
  openWater(rng, x, z, r0, r1, tries = 40) {
    for (let i = 0; i < tries; i++) {
      const a = rng.range(0, TAU), r = rng.range(r0, r1), px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r;
      if (Math.abs(px) > WORLD_HALF - 90 || Math.abs(pz) > WORLD_HALF - 90) continue;
      const [cx, cz] = this.navCell(px, pz);
      if (this.nav[cz * this.navN + cx] === 2) return { x: px, z: pz };
    }
    return null;
  }
}
