// Рисованная карта архипелага: пергамент с берегами и туманом неразведанного.
import { WORLD_HALF } from '../sim/world.js';
import { EXPLORE, EXN } from '../sim/game.js';
import { NATIONS } from '../data/nations.js';
import { clamp01 } from '../core/math.js';

const INK = '#2a1a10';
export class MapArt {
  // res — пикселей картинки на клетку мира: берега на крупном плане выходят чище
  constructor(world, res = 2) {
    const n = (this.n = (world.n - 1) * res + 1), step = (WORLD_HALF * 2) / (n - 1), h = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) h[j * n + i] = world.height(i * step - WORLD_HALF, j * step - WORLD_HALF);
    const c = (this.base = document.createElement('canvas')); c.width = c.height = n;
    const x = c.getContext('2d'), im = x.createImageData(n, n), d = im.data;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const k = j * n + i, v = h[k], q = k * 4; let r, g, b;
      if (v > 0) { const e = i > 0 ? (v - h[k - 1]) * 5 * res : 0, s = Math.max(-26, Math.min(26, e)), t = clamp01(v / 34); r = 190 - t * 46 + s; g = 158 - t * 48 + s; b = 102 - t * 36 + s; }
      else { const t = clamp01(-v / 20), w = v > -3 ? 1 : 0; r = 176 + t * 36 - w * 8; g = 196 + t * 17 - w * 10; b = 172 + t * 18 - w * 14; }
      // Чернильный контур берега
      if (v > 0 && i > 0 && j > 0 && i < n - 1 && j < n - 1 && (h[k - 1] <= 0 || h[k + 1] <= 0 || h[k - n] <= 0 || h[k + n] <= 0)) { r = 72; g = 50; b = 34; }
      d[q] = r; d[q + 1] = g; d[q + 2] = b; d[q + 3] = 255;
    }
    x.putImageData(im, 0, 0);
    this.mask = document.createElement('canvas'); this.mask.width = this.mask.height = EXN;
  }
  // Неразведанное закрыто пергаментом
  updateMask(explored) {
    const x = this.mask.getContext('2d'), im = x.createImageData(EXN, EXN), d = im.data, a = new Float32Array(EXN * EXN);
    for (let i = 0; i < EXN * EXN; i++) a[i] = explored[i] === '1' ? 0 : 1;
    // Край тумана размыт по соседним клеткам: иначе разведанное выглядит лесенкой из квадратов
    for (let j = 0; j < EXN; j++) for (let i = 0; i < EXN; i++) {
      let sum = 0, n = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const ii = i + di, jj = j + dj, w = di && dj ? 1 : di || dj ? 2 : 4; sum += (ii < 0 || jj < 0 || ii >= EXN || jj >= EXN ? 1 : a[jj * EXN + ii]) * w; n += w; }
      const k = (j * EXN + i) * 4, v = sum / n; d[k] = 222; d[k + 1] = 203; d[k + 2] = 160; d[k + 3] = Math.round(255 * (a[j * EXN + i] ? 0.55 + 0.45 * v : v * 0.5));
    }
    x.putImageData(im, 0, 0);
  }
  // cx, cz — центр в мире; scale — пикселей на метр
  draw(c, w, h, cx, cz, scale, { mask = true } = {}) {
    const S = WORLD_HALF * 2 * scale, ox = w / 2 - (cx + WORLD_HALF) * scale, oy = h / 2 - (cz + WORLD_HALF) * scale;
    c.fillStyle = '#decba0'; c.fillRect(0, 0, w, h); c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
    c.drawImage(this.base, ox, oy, S, S);
    if (mask) {
      c.drawImage(this.mask, ox, oy, EXN * EXPLORE * scale, EXN * EXPLORE * scale);
      // Румбовые линии, чтобы пустой пергамент читался как карта
      c.save(); c.beginPath(); c.rect(ox, oy, S, S); c.clip(); c.strokeStyle = 'rgba(96,66,34,.16)'; c.lineWidth = 1; c.beginPath();
      for (const [rx, rz] of [[0.5, 0.5], [0.12, 0.2], [0.88, 0.8]]) for (let i = 0; i < 16; i++) { const a = (i * Math.PI) / 8, x = ox + S * rx, y = oy + S * rz; c.moveTo(x, y); c.lineTo(x + Math.sin(a) * S * 1.5, y + Math.cos(a) * S * 1.5); }
      c.stroke(); c.restore(); c.strokeStyle = 'rgba(96,66,34,.55)'; c.lineWidth = 3; c.strokeRect(ox, oy, S, S);
    }
  }
  // Фишка эскадры: клин по курсу
  static ship(c, x, y, yaw, r, col, line = INK) {
    c.save(); c.translate(x, y); c.rotate(Math.PI - yaw); c.beginPath(); c.moveTo(0, -r); c.lineTo(r * 0.62, r * 0.75); c.lineTo(0, r * 0.35); c.lineTo(-r * 0.62, r * 0.75); c.closePath(); c.fillStyle = col; c.strokeStyle = line; c.lineWidth = 2; c.lineJoin = 'round'; c.stroke(); c.fill(); c.restore();
  }
  // Значок порта: форма говорит о типе, цвет — о флаге
  static port(c, x, y, p, r) {
    const n = NATIONS[p.nation], k = p.kind; c.beginPath();
    if (k === 'factory') c.rect(x - r * 0.85, y - r * 0.85, r * 1.7, r * 1.7);
    else if (k === 'cove' || k === 'village') { c.moveTo(x, y - r); c.lineTo(x + r, y); c.lineTo(x, y + r); c.lineTo(x - r, y); c.closePath(); }
    else if (k === 'mission') { const a = r * 0.42; c.rect(x - a, y - r, a * 2, r * 2); c.rect(x - r, y - a, r * 2, a * 2); }
    else c.arc(x, y, r, 0, 7);
    c.fillStyle = n.color; c.strokeStyle = '#fff7e2'; c.lineWidth = 2.5; c.lineJoin = 'round'; c.stroke(); c.fill(); c.lineWidth = 1; c.strokeStyle = INK; c.stroke();
    if (k === 'capital' || k === 'free') { c.beginPath(); c.arc(x, y, r * 0.42, 0, 7); c.fillStyle = n.color2; c.fill(); }
  }
}
