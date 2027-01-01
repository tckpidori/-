// Рисованная карта архипелага: общая картинка для мини-карты и большой карты.
import { WORLD_HALF } from '../sim/world.js';
import { EXPLORE, EXN } from '../sim/game.js';
import { NATIONS } from '../data/nations.js';
import { clamp01 } from '../core/math.js';

export class MapArt {
  constructor(world) {
    const n = world.n, g = world.grid, c = (this.base = document.createElement('canvas')); c.width = c.height = n;
    const x = c.getContext('2d'), im = x.createImageData(n, n), d = im.data;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const k = j * n + i, h = g[k], q = k * 4; let r, gg, b;
      if (h > 0) { const e = i > 0 ? (h - g[k - 1]) * 5 : 0, s = Math.max(-26, Math.min(26, e)); const t = clamp01(h / 34); r = 190 - t * 46 + s; gg = 158 - t * 48 + s; b = 102 - t * 36 + s; } else { const t = clamp01(-h / 20), w = h > -3 ? 1 : 0; r = 176 + t * 54 - w * 8; gg = 196 + t * 19 - w * 10; b = 172 + t * 6 - w * 14; }
      // Чернильный контур берега
      if (i > 0 && j > 0 && i < n - 1 && j < n - 1) { const m = [g[k - 1], g[k + 1], g[k - n], g[k + n]]; if (h > 0 !== m.every((v) => v > 0) && h > 0) { r = 72; gg = 50; b = 34; } }
      d[q] = r; d[q + 1] = gg; d[q + 2] = b; d[q + 3] = 255;
    }
    x.putImageData(im, 0, 0);
    this.mask = document.createElement('canvas'); this.mask.width = this.mask.height = EXN;
  }
  // Неразведанное закрыто пергаментом
  updateMask(explored) {
    const x = this.mask.getContext('2d'), im = x.createImageData(EXN, EXN), d = im.data;
    for (let i = 0; i < EXN * EXN; i++) { d[i * 4] = 222; d[i * 4 + 1] = 203; d[i * 4 + 2] = 160; d[i * 4 + 3] = explored[i] === '1' ? 0 : 255; }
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
  static ship(c, x, y, yaw, r, col) {
    c.save(); c.translate(x, y); c.rotate(Math.PI - yaw); c.beginPath(); c.moveTo(0, -r); c.lineTo(r * 0.62, r * 0.75); c.lineTo(0, r * 0.35); c.lineTo(-r * 0.62, r * 0.75); c.closePath(); c.fillStyle = col; c.strokeStyle = '#2a1a10'; c.lineWidth = 2; c.stroke(); c.fill(); c.restore();
  }
  static port(c, x, y, p, r) {
    const n = NATIONS[p.nation]; c.beginPath(); if (p.kind === 'factory') c.rect(x - r * 0.85, y - r * 0.85, r * 1.7, r * 1.7); else c.arc(x, y, r, 0, 7); c.fillStyle = n.color; c.strokeStyle = '#fff7e2'; c.lineWidth = 2.5; c.fill(); c.stroke(); c.lineWidth = 1; c.strokeStyle = '#2a1a10'; c.stroke();
  }
}
