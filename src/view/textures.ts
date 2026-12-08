import type Phaser from 'phaser';

/**
 * Эффекты рисуются кодом: тени, свечения, следы ударов, кровь.
 * Юниты, земля и иконки — готовые картинки из src/art (см. art.ts).
 */

/** Во сколько раз текстура крупнее игрового размера — чтобы на экранах 2x–3x не было мыла. */
export const SS = 2;

type Ctx = CanvasRenderingContext2D;

function make(scene: Phaser.Scene, key: string, w: number, h: number, draw: (c: Ctx, w: number, h: number) => void): void {
  if (scene.textures.exists(key)) return;
  const tex = scene.textures.createCanvas(key, Math.ceil(w * SS), Math.ceil(h * SS));
  if (!tex) return;
  const c = tex.getContext();
  c.save();
  c.scale(SS, SS);
  draw(c, w, h);
  c.restore();
  tex.refresh();
}

function circle(c: Ctx, x: number, y: number, r: number): void {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
}


export function buildTextures(scene: Phaser.Scene): void {
  // ── Мягкая тень под юнитом.
  make(scene, 'shadow', 64, 64, (c) => {
    const g = c.createRadialGradient(32, 32, 4, 32, 32, 32);
    g.addColorStop(0, 'rgba(0,0,0,0.55)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
  });

  // ── Кольцо под героем: чтобы не терять его в толпе.
  make(scene, 'heroRing', 96, 96, (c) => {
    c.strokeStyle = 'rgba(255,214,110,0.9)';
    c.lineWidth = 3;
    circle(c, 48, 48, 40);
    c.stroke();
    c.strokeStyle = 'rgba(255,214,110,0.25)';
    c.lineWidth = 8;
    circle(c, 48, 48, 40);
    c.stroke();
  });

  // ── Мягкое свечение (частицы, аура, сферы опыта).
  make(scene, 'glow', 64, 64, (c) => {
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.45)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
  });

  make(scene, 'dot', 16, 16, (c) => {
    c.fillStyle = '#ffffff';
    circle(c, 8, 8, 6);
    c.fill();
  });

  // ── След удара: серп, направленный вправо.
  make(scene, 'slash', 160, 240, (c) => {
    const g = c.createRadialGradient(20, 120, 60, 20, 120, 132);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.72, 'rgba(255,255,255,0.15)');
    g.addColorStop(0.94, 'rgba(255,255,255,1)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(20, 120);
    c.arc(20, 120, 134, -Math.PI / 3, Math.PI / 3);
    c.closePath();
    c.fill();
  });

  // ── Кольцо ударной волны.
  make(scene, 'wave', 256, 256, (c) => {
    const g = c.createRadialGradient(128, 128, 92, 128, 128, 126);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.8, 'rgba(255,255,255,0.9)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 256, 256);
  });

  // ── Болт: вытянутая светящаяся капля.
  make(scene, 'bolt', 36, 12, (c) => {
    const g = c.createLinearGradient(0, 0, 36, 0);
    g.addColorStop(0, 'rgba(255,150,40,0)');
    g.addColorStop(0.7, 'rgba(255,200,90,1)');
    g.addColorStop(1, 'rgba(255,255,230,1)');
    c.fillStyle = g;
    c.beginPath();
    c.ellipse(20, 6, 16, 4, 0, 0, Math.PI * 2);
    c.fill();
  });

  // ── Пятна крови на земле.
  for (let v = 0; v < 3; v++) {
    make(scene, `blood${v}`, 96, 96, (c) => {
      let seed = 11 + v * 97;
      const rnd = (): number => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
      };
      c.fillStyle = 'rgba(96,8,8,0.9)';
      for (let i = 0; i < 9; i++) {
        const a = rnd() * Math.PI * 2;
        const d = rnd() * 26;
        circle(c, 48 + Math.cos(a) * d, 48 + Math.sin(a) * d, 5 + rnd() * 13);
        c.fill();
      }
      c.fillStyle = 'rgba(60,4,4,0.9)';
      for (let i = 0; i < 12; i++) {
        const a = rnd() * Math.PI * 2;
        const d = 22 + rnd() * 22;
        circle(c, 48 + Math.cos(a) * d, 48 + Math.sin(a) * d, 1.5 + rnd() * 3);
        c.fill();
      }
    });
  }
  // ── Белый вытянутый снаряд: красится в цвет урона.
  make(scene, 'streak', 48, 14, (c) => {
    const g = c.createLinearGradient(0, 0, 48, 0);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.75, 'rgba(255,255,255,0.9)');
    g.addColorStop(1, 'rgba(255,255,255,1)');
    c.fillStyle = g;
    c.beginPath();
    c.ellipse(27, 7, 21, 5, 0, 0, Math.PI * 2);
    c.fill();
  });

  // ── Сапог видом сверху, носком вправо. Серый — красится в цвет доспеха.
  make(scene, 'foot', 30, 20, (c) => {
    const capsule = (w: number, style: string | CanvasGradient): void => {
      c.lineCap = 'round';
      c.strokeStyle = style;
      c.lineWidth = w;
      c.beginPath();
      c.moveTo(9.5, 10);
      c.lineTo(20.5, 10);
      c.stroke();
    };
    capsule(18, 'rgba(8,6,6,0.95)');
    const g = c.createLinearGradient(0, 0, 30, 0);
    g.addColorStop(0, '#5e5e5e');
    g.addColorStop(0.55, '#b0b0b0');
    g.addColorStop(1, '#e6e6e6');
    capsule(13.5, g);
    // Свет сверху-слева: блик по одному борту, тень по другому.
    c.lineWidth = 2.6;
    c.strokeStyle = 'rgba(255,255,255,0.4)';
    c.beginPath();
    c.moveTo(10, 6.4);
    c.lineTo(20, 6.4);
    c.stroke();
    c.strokeStyle = 'rgba(0,0,0,0.3)';
    c.beginPath();
    c.moveTo(10, 13.8);
    c.lineTo(20, 13.8);
    c.stroke();
    // Щель голеностопа и накладка на носке.
    c.lineCap = 'butt';
    c.strokeStyle = 'rgba(0,0,0,0.55)';
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(12, 4);
    c.lineTo(12, 16);
    c.stroke();
    c.beginPath();
    c.arc(18.5, 10, 6, -1.1, 1.1);
    c.stroke();
  });

  // ── Дульная вспышка: язык пламени вправо и два боковых луча.
  make(scene, 'flash', 72, 48, (c) => {
    const g = c.createRadialGradient(14, 24, 0, 14, 24, 22);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.4)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 72, 48);
    c.fillStyle = 'rgba(255,255,255,0.95)';
    c.beginPath();
    c.moveTo(8, 18);
    c.quadraticCurveTo(40, 20, 70, 24);
    c.quadraticCurveTo(40, 28, 8, 30);
    c.closePath();
    c.fill();
    c.beginPath();
    c.moveTo(10, 22);
    c.lineTo(27, 4);
    c.lineTo(19, 24);
    c.lineTo(27, 44);
    c.lineTo(10, 26);
    c.closePath();
    c.fill();
  });

  // ── Сплошной мягкий круг: зоны на земле.
  make(scene, 'disc', 128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 20, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,0.75)');
    g.addColorStop(0.8, 'rgba(255,255,255,0.5)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
}
