import type { Scar } from '../engine/game';

/* Следы боя на земле: воронки, гарь и сгоревшие машины. Рисуются кодом поверх плиток. */

export interface ScarCell {
  x: number;
  y: number;
  scar: Scar;
}

/** Случайные числа от зерна: одинаковое зерно рисует одинаково. */
export function random(seed: number) {
  let s = (seed * 2654435761) | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function crater(g: CanvasRenderingContext2D, x: number, y: number, r: number, rnd: () => number) {
  // Выброс земли вокруг.
  const dirt = g.createRadialGradient(x, y, r * 0.5, x, y, r * 2.1);
  dirt.addColorStop(0, 'rgb(38 27 18 / 0.75)');
  dirt.addColorStop(0.55, 'rgb(46 33 22 / 0.4)');
  dirt.addColorStop(1, 'rgb(46 33 22 / 0)');
  g.fillStyle = dirt;
  g.beginPath();
  g.ellipse(x, y, r * 2.1, r * 1.6, 0, 0, Math.PI * 2);
  g.fill();
  const lump = (scale: number, dx: number, dy: number, fill: string) => {
    g.beginPath();
    for (let i = 0; i <= 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const k = scale * (0.86 + (i % 10 === 0 ? 0.1 : rnd() * 0.26));
      g[i ? 'lineTo' : 'moveTo'](x + dx + Math.cos(a) * r * k, y + dy + Math.sin(a) * r * k * 0.72);
    }
    g.closePath();
    g.fillStyle = fill;
    g.fill();
  };
  lump(1.12, 0, -r * 0.06, 'rgb(132 103 72 / 0.85)');
  lump(0.96, 0, r * 0.05, 'rgb(48 35 25 / 0.95)');
  lump(0.62, 0, r * 0.14, 'rgb(18 14 12 / 0.95)');
}

function wreck(g: CanvasRenderingContext2D, x: number, y: number, r: number, rnd: () => number) {
  g.save();
  g.translate(x, y);
  g.rotate(rnd() * Math.PI * 2);
  const soot = g.createRadialGradient(0, 0, r * 0.3, 0, 0, r * 1.9);
  soot.addColorStop(0, 'rgb(8 7 6 / 0.85)');
  soot.addColorStop(1, 'rgb(8 7 6 / 0)');
  g.fillStyle = soot;
  g.fillRect(-r * 2, -r * 2, r * 4, r * 4);
  // Гусеницы, корпус в ржавчине, башня, съехавшая набок.
  g.fillStyle = '#15120f';
  g.fillRect(-r * 0.62, -r, r * 0.27, r * 2);
  g.fillRect(r * 0.35, -r, r * 0.27, r * 2);
  g.fillStyle = '#3b2a1f';
  g.fillRect(-r * 0.4, -r * 0.92, r * 0.8, r * 1.8);
  g.fillStyle = 'rgb(140 74 36 / 0.55)';
  g.fillRect(-r * 0.36, r * 0.15, r * 0.72, r * 0.55);
  g.rotate((rnd() - 0.5) * 1.7);
  g.fillStyle = '#241b15';
  g.beginPath();
  g.ellipse(r * 0.08, -r * 0.05, r * 0.36, r * 0.42, 0, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#4a3527';
  g.lineWidth = r * 0.06;
  g.stroke();
  g.fillStyle = '#1b1512';
  g.fillRect(r * 0.03, -r * 1.35, r * 0.11, r);
  g.restore();
}

/** px — сторона клетки на холсте. */
export function paintScars(g: CanvasRenderingContext2D, cells: ScarCell[], px: number) {
  for (const { x, y, scar } of cells) {
    const rnd = random(x * 97 + y * 389 + 11);
    const at = (spread: number) => [(x + 0.5 + (rnd() - 0.5) * spread) * px, (y + 0.5 + (rnd() - 0.5) * spread) * px] as const;
    for (let i = 0; i < Math.min(4, scar.burnt); i++) {
      const [cx, cy] = at(0.6);
      const r = px * (0.2 + rnd() * 0.16);
      const burn = g.createRadialGradient(cx, cy, 0, cx, cy, r);
      burn.addColorStop(0, 'rgb(12 10 8 / 0.6)');
      burn.addColorStop(0.6, 'rgb(16 12 9 / 0.35)');
      burn.addColorStop(1, 'rgb(16 12 9 / 0)');
      g.fillStyle = burn;
      g.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
    for (let i = 0; i < Math.min(9, scar.craters); i++) {
      const [cx, cy] = at(0.78);
      crater(g, cx, cy, px * (0.045 + rnd() * 0.05), rnd);
    }
    for (let i = 0; i < Math.min(3, scar.wrecks.length); i++) {
      const [cx, cy] = at(0.6);
      wreck(g, cx, cy, px * 0.13, rnd);
    }
  }
}
