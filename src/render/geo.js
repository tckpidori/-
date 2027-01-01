// Построитель простых моделей: копит треугольники с плоскими нормалями и цветом вершин.
import * as T from '../../vendor/three.module.min.js';

const _c = new T.Color();
export const rgb = (hex) => { _c.set(hex); return [_c.r, _c.g, _c.b]; };
export const shade = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

export class Geo {
  constructor() { this.p = []; this.n = []; this.c = []; this.m = null; }
  // Локальная система: смещение и поворот вокруг y для последующих фигур
  at(x = 0, y = 0, z = 0, yaw = 0) { this.m = [x, y, z, Math.cos(yaw), Math.sin(yaw)]; return this; }
  reset() { this.m = null; return this; }
  #v(v) {
    const m = this.m;
    if (!m) return v;
    return [m[0] + v[0] * m[3] + v[2] * m[4], m[1] + v[1], m[2] - v[0] * m[4] + v[2] * m[3]];
  }
  tri(a, b, c, col) {
    a = this.#v(a); b = this.#v(b); c = this.#v(c);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    this.p.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) { this.n.push(nx, ny, nz); this.c.push(col[0], col[1], col[2]); }
    return this;
  }
  quad(a, b, c, d, col) { this.tri(a, b, c, col); this.tri(a, c, d, col); return this; }
  box(cx, cy, cz, sx, sy, sz, col, top = col) {
    const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2;
    this.quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], top);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], col);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], col);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], col);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], col);
    return this;
  }
  // Двускатная крыша
  gable(cx, y, cz, sx, h, sz, col) {
    const x0 = cx - sx / 2, x1 = cx + sx / 2, z0 = cz - sz / 2, z1 = cz + sz / 2;
    this.quad([x0, y, z1], [x1, y, z1], [x1, y + h, cz], [x0, y + h, cz], col);
    this.quad([x1, y, z0], [x0, y, z0], [x0, y + h, cz], [x1, y + h, cz], shade(col, 0.86));
    this.tri([x1, y, z1], [x1, y, z0], [x1, y + h, cz], shade(col, 0.72));
    this.tri([x0, y, z0], [x0, y, z1], [x0, y + h, cz], shade(col, 0.72));
    return this;
  }
  // Усечённый конус между двумя точками
  rod(a, b, r0, r1, seg, col, cap = true) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d) || 1;
    const u = [d[0] / l, d[1] / l, d[2] / l], h = Math.abs(u[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let s = [u[1] * h[2] - u[2] * h[1], u[2] * h[0] - u[0] * h[2], u[0] * h[1] - u[1] * h[0]];
    const sl = Math.hypot(...s); s = s.map((v) => v / sl);
    const t = [u[1] * s[2] - u[2] * s[1], u[2] * s[0] - u[0] * s[2], u[0] * s[1] - u[1] * s[0]];
    const ring = (o, r, k) => { const q = (k / seg) * Math.PI * 2, c = Math.cos(q) * r, n = Math.sin(q) * r; return [o[0] + s[0] * c + t[0] * n, o[1] + s[1] * c + t[1] * n, o[2] + s[2] * c + t[2] * n]; };
    for (let i = 0; i < seg; i++) {
      const p0 = ring(a, r0, i), p1 = ring(a, r0, i + 1), q0 = ring(b, r1, i), q1 = ring(b, r1, i + 1);
      if (r1 > 0.001) this.quad(p0, p1, q1, q0, col); else this.tri(p0, p1, b, col);
      if (cap && r1 > 0.001) this.tri(q0, q1, b, col);
    }
    return this;
  }
  build() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3));
    g.computeBoundingSphere();
    return g;
  }
}
