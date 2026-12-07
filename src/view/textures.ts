import type Phaser from 'phaser';

/**
 * Вся графика прототипа рисуется кодом: ни одного чужого файла.
 * Юниты нарисованы видом сверху и смотрят вправо (угол 0), экран их поворачивает.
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

function shade(c: Ctx, x: number, y: number, r: number, base: string, light: string, dark: string): CanvasGradient {
  const g = c.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
  g.addColorStop(0, light);
  g.addColorStop(0.55, base);
  g.addColorStop(1, dark);
  return g;
}

interface MarineLook {
  r: number;
  armor: [string, string, string];
  pauldron: [string, string, string];
  trim: string;
  helm: [string, string, string];
  eyes: string;
  pack?: string;
  /** Насколько наплечники шире тела. */
  bulk?: number;
}

/** Космодесантник сверху: ранец, два наплечника, шлем с линзами. */
function marine(c: Ctx, cx: number, cy: number, m: MarineLook): void {
  const r = m.r;
  const bulk = m.bulk ?? 1;
  // Ранец.
  c.fillStyle = m.pack ?? '#1c1c20';
  c.beginPath();
  c.roundRect(cx - r * 1.02, cy - r * 0.5, r * 0.62, r, r * 0.18);
  c.fill();
  c.fillStyle = 'rgba(255,255,255,0.08)';
  c.fillRect(cx - r * 0.98, cy - r * 0.42, r * 0.16, r * 0.84);
  // Корпус.
  c.fillStyle = shade(c, cx, cy, r * 0.82, m.armor[0], m.armor[1], m.armor[2]);
  c.beginPath();
  c.ellipse(cx - r * 0.05, cy, r * 0.7, r * 0.84, 0, 0, Math.PI * 2);
  c.fill();
  // Наплечники.
  for (const side of [-1, 1]) {
    const px = cx - r * 0.02;
    const py = cy + side * r * 0.74 * bulk;
    const pr = r * 0.52 * bulk;
    c.fillStyle = m.trim;
    circle(c, px, py, pr);
    c.fill();
    c.fillStyle = shade(c, px, py, pr * 0.8, m.pauldron[0], m.pauldron[1], m.pauldron[2]);
    circle(c, px, py, pr * 0.8);
    c.fill();
  }
  // Шлем.
  const hx = cx + r * 0.16;
  c.fillStyle = 'rgba(0,0,0,0.35)';
  circle(c, hx - r * 0.04, cy, r * 0.46);
  c.fill();
  c.fillStyle = shade(c, hx, cy, r * 0.4, m.helm[0], m.helm[1], m.helm[2]);
  circle(c, hx, cy, r * 0.4);
  c.fill();
  // Линзы.
  c.fillStyle = m.eyes;
  c.shadowColor = m.eyes;
  c.shadowBlur = 4;
  for (const side of [-1, 1]) {
    c.beginPath();
    c.ellipse(hx + r * 0.27, cy + side * r * 0.15, r * 0.09, r * 0.065, 0, 0, Math.PI * 2);
    c.fill();
  }
  c.shadowBlur = 0;
}

function axeBlade(c: Ctx, x: number, y: number, len: number, w: number, steel: string, edge: string): void {
  c.fillStyle = steel;
  c.beginPath();
  c.moveTo(x, y - w * 0.3);
  c.lineTo(x + len, y - w);
  c.quadraticCurveTo(x + len * 1.35, y, x + len, y + w);
  c.lineTo(x, y + w * 0.3);
  c.closePath();
  c.fill();
  c.strokeStyle = edge;
  c.lineWidth = 1.5;
  c.beginPath();
  c.moveTo(x + len, y - w);
  c.quadraticCurveTo(x + len * 1.35, y, x + len, y + w);
  c.stroke();
}

export function buildTextures(scene: Phaser.Scene): void {
  // ── Герой: Кхарн. Белая броня Пожирателей Миров, синие наплечники, кровь, алый гребень.
  make(scene, 'hero', 80, 80, (c) => {
    marine(c, 40, 40, {
      r: 27,
      armor: ['#d8d0bd', '#fbf6e8', '#8d8573'],
      pauldron: ['#2b4a9e', '#5d83e0', '#152654'],
      trim: '#c79a3a',
      helm: ['#b3261e', '#f0564a', '#5e0d09'],
      eyes: '#7dff9c',
      pack: '#3a342c',
    });
    // Гребень шлема.
    c.fillStyle = '#e02a20';
    c.beginPath();
    c.roundRect(40 - 6, 40 - 3, 22, 6, 3);
    c.fill();
    // Брызги крови на броне.
    c.fillStyle = 'rgba(150,12,12,0.85)';
    for (const [x, y, r] of [[30, 26, 3.2], [36, 54, 2.6], [26, 46, 2], [44, 20, 2.2], [33, 61, 1.8]] as const) {
      circle(c, x, y, r);
      c.fill();
    }
  });

  // ── Цепной топор «Дитя крови». Рисуется отдельно, чтобы им можно было махать.
  make(scene, 'axe', 84, 40, (c) => {
    // Рукоять от (6,20) вправо.
    c.lineCap = 'round';
    c.strokeStyle = '#0c0a09';
    c.lineWidth = 10;
    c.beginPath();
    c.moveTo(7, 20);
    c.lineTo(58, 20);
    c.stroke();
    c.strokeStyle = '#8b8f99';
    c.lineWidth = 6;
    c.beginPath();
    c.moveTo(7, 20);
    c.lineTo(58, 20);
    c.stroke();
    c.strokeStyle = '#c9ced8';
    c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(8, 18.4);
    c.lineTo(56, 18.4);
    c.stroke();
    // Латунные кольца на рукояти.
    c.lineCap = 'butt';
    c.strokeStyle = '#c79a3a';
    c.lineWidth = 7;
    for (const x of [12, 24, 36]) {
      c.beginPath();
      c.moveTo(x, 20);
      c.lineTo(x + 4, 20);
      c.stroke();
    }
    // Тёмная обводка корпуса, чтобы пила читалась на любом фоне.
    c.fillStyle = '#0c0a09';
    c.beginPath();
    c.roundRect(44, 4, 34, 32, 7);
    c.fill();
    // Корпус пилы.
    c.fillStyle = '#4a4d55';
    c.beginPath();
    c.roundRect(46, 6, 30, 28, 6);
    c.fill();
    c.fillStyle = '#8f1512';
    c.beginPath();
    c.roundRect(50, 11, 16, 18, 3);
    c.fill();
    // Зубья.
    c.fillStyle = '#d9dde6';
    for (let i = 0; i < 6; i++) {
      const y = 6 + i * 5;
      c.beginPath();
      c.moveTo(74, y);
      c.lineTo(82, y + 2.5);
      c.lineTo(74, y + 5);
      c.closePath();
      c.fill();
    }
    for (let i = 0; i < 5; i++) {
      const x = 48 + i * 6;
      c.beginPath();
      c.moveTo(x, 6);
      c.lineTo(x + 3, 0.5);
      c.lineTo(x + 6, 6);
      c.closePath();
      c.fill();
      c.beginPath();
      c.moveTo(x, 34);
      c.lineTo(x + 3, 39.5);
      c.lineTo(x + 6, 34);
      c.closePath();
      c.fill();
    }
  });

  // ── Культист: балахон с капюшоном и нож.
  make(scene, 'cultist', 44, 44, (c) => {
    c.fillStyle = shade(c, 22, 22, 15, '#5a2b25', '#8a4a3a', '#2a120f');
    circle(c, 22, 22, 15);
    c.fill();
    c.fillStyle = '#1d0d0b';
    circle(c, 25, 22, 8.5);
    c.fill();
    c.fillStyle = '#e8c9a0';
    circle(c, 27, 22, 5);
    c.fill();
    c.fillStyle = '#c8322a';
    circle(c, 29.5, 20, 1.2);
    c.fill();
    circle(c, 29.5, 24, 1.2);
    c.fill();
    c.strokeStyle = '#cfd3da';
    c.lineWidth = 2.4;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(30, 33);
    c.lineTo(41, 30);
    c.stroke();
  });

  // ── Легионер Сынов Хоруса с болтером.
  make(scene, 'bolter', 60, 56, (c) => {
    c.fillStyle = '#17181b';
    c.beginPath();
    c.roundRect(34, 34, 24, 8, 2);
    c.fill();
    c.fillStyle = '#3a3d44';
    c.fillRect(40, 41, 7, 6);
    marine(c, 26, 28, {
      r: 20,
      armor: ['#3f6f66', '#6aa398', '#1e3a35'],
      pauldron: ['#2f5850', '#5c9186', '#14302b'],
      trim: '#15171a',
      helm: ['#3f6f66', '#74b0a4', '#1c3632'],
      eyes: '#ff4a3a',
    });
  });

  // ── Берсерк Пожирателей Миров: два топора.
  make(scene, 'berserker', 64, 64, (c) => {
    axeBlade(c, 40, 12, 14, 8, '#b9bec9', '#ffffff');
    axeBlade(c, 40, 52, 14, 8, '#b9bec9', '#ffffff');
    c.strokeStyle = '#2a2420';
    c.lineWidth = 4;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(30, 12);
    c.lineTo(42, 12);
    c.moveTo(30, 52);
    c.lineTo(42, 52);
    c.stroke();
    marine(c, 30, 32, {
      r: 20,
      armor: ['#cfcabb', '#f2eee0', '#827c6c'],
      pauldron: ['#2b4a9e', '#5d83e0', '#152654'],
      trim: '#8f1512',
      helm: ['#8f1512', '#d6362c', '#470a08'],
      eyes: '#ffe14a',
    });
  });

  // ── Какофон Детей Императора: звуковая пушка с раструбом.
  make(scene, 'kakophoni', 64, 56, (c) => {
    c.fillStyle = '#2a1238';
    c.fillRect(34, 23, 14, 10);
    const g = c.createLinearGradient(46, 0, 62, 0);
    g.addColorStop(0, '#d9b24a');
    g.addColorStop(1, '#ff7ad9');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(46, 23);
    c.lineTo(62, 12);
    c.lineTo(62, 44);
    c.lineTo(46, 33);
    c.closePath();
    c.fill();
    c.fillStyle = '#3d0f4a';
    c.beginPath();
    c.ellipse(60.5, 28, 2.5, 13, 0, 0, Math.PI * 2);
    c.fill();
    marine(c, 26, 28, {
      r: 20,
      armor: ['#6d2f91', '#a45fcb', '#34134a'],
      pauldron: ['#7b37a3', '#b574dd', '#3a1652'],
      trim: '#d9b24a',
      helm: ['#6d2f91', '#b06bd8', '#34134a'],
      eyes: '#6df2ff',
    });
  });

  // ── Юстаэринец: терминатор в чёрной броне с силовым кулаком.
  make(scene, 'terminator', 84, 84, (c) => {
    c.fillStyle = '#23262c';
    c.beginPath();
    c.roundRect(48, 54, 24, 18, 6);
    c.fill();
    c.fillStyle = '#7fe0ff';
    c.shadowColor = '#7fe0ff';
    c.shadowBlur = 8;
    for (let i = 0; i < 3; i++) c.fillRect(68, 57 + i * 5, 7, 2.5);
    c.shadowBlur = 0;
    c.fillStyle = '#17181b';
    c.beginPath();
    c.roundRect(48, 14, 26, 9, 2);
    c.fill();
    marine(c, 38, 42, {
      r: 29,
      armor: ['#24262c', '#4b4f59', '#0c0d10'],
      pauldron: ['#1c1e23', '#444852', '#08090b'],
      trim: '#3f6f66',
      helm: ['#2a2c33', '#565b66', '#0e0f12'],
      eyes: '#ff4a3a',
      pack: '#101114',
      bulk: 1.08,
    });
    c.fillStyle = '#c79a3a';
    circle(c, 36, 20, 3.5);
    c.fill();
    circle(c, 36, 64, 3.5);
    c.fill();
  });

  // ── Лорд-командор Эйдолон: золото, пурпур и громовой молот.
  make(scene, 'eidolon', 120, 104, (c) => {
    // Плащ.
    c.fillStyle = '#4a1466';
    c.beginPath();
    c.moveTo(34, 22);
    c.quadraticCurveTo(2, 52, 34, 82);
    c.lineTo(48, 70);
    c.lineTo(48, 34);
    c.closePath();
    c.fill();
    // Молот.
    c.strokeStyle = '#2a2420';
    c.lineWidth = 6;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(56, 82);
    c.lineTo(104, 82);
    c.stroke();
    c.fillStyle = '#d9b24a';
    c.beginPath();
    c.roundRect(92, 66, 22, 32, 4);
    c.fill();
    c.fillStyle = '#7fe0ff';
    c.shadowColor = '#7fe0ff';
    c.shadowBlur = 10;
    c.fillRect(96, 78, 14, 8);
    c.shadowBlur = 0;
    marine(c, 54, 52, {
      r: 37,
      armor: ['#7b37a3', '#c084e8', '#35124a'],
      pauldron: ['#d9b24a', '#ffe9a0', '#7d5f17'],
      trim: '#fff1c2',
      helm: ['#d9b24a', '#fff0b0', '#7d5f17'],
      eyes: '#ff7ad9',
      pack: '#2a1238',
      bulk: 1.05,
    });
    c.fillStyle = '#f4f0ff';
    c.beginPath();
    c.roundRect(46, 49, 26, 6, 3);
    c.fill();
  });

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

  // ── Колонна-руина сверху.
  make(scene, 'pillar', 200, 200, (c) => {
    const g = c.createRadialGradient(84, 80, 10, 100, 100, 96);
    g.addColorStop(0, '#8a8478');
    g.addColorStop(0.7, '#5b564d');
    g.addColorStop(1, '#2f2c27');
    c.fillStyle = g;
    circle(c, 100, 100, 94);
    c.fill();
    c.strokeStyle = 'rgba(0,0,0,0.45)';
    c.lineWidth = 3;
    circle(c, 100, 100, 70);
    c.stroke();
    circle(c, 100, 100, 40);
    c.stroke();
    c.lineWidth = 2;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      c.beginPath();
      c.moveTo(100 + Math.cos(a) * 70, 100 + Math.sin(a) * 70);
      c.lineTo(100 + Math.cos(a) * 94, 100 + Math.sin(a) * 94);
      c.stroke();
    }
    // Сколы.
    c.fillStyle = '#26231f';
    c.beginPath();
    c.moveTo(150, 30);
    c.lineTo(182, 66);
    c.lineTo(160, 70);
    c.closePath();
    c.fill();
    c.beginPath();
    c.moveTo(20, 130);
    c.lineTo(44, 150);
    c.lineTo(30, 166);
    c.closePath();
    c.fill();
  });

  // ── Плитка земли: каменные плиты разрушенного города. Повторяется без швов.
  make(scene, 'ground', 512, 512, (c, w, h) => {
    c.fillStyle = '#262320';
    c.fillRect(0, 0, w, h);
    let seed = 4242;
    const rnd = (): number => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    // Плиты разного размера и тона: ряды со сдвигом, как старая кладка.
    const rows = [0, 118, 214, 342, 428, 512];
    for (let r = 0; r < rows.length - 1; r++) {
      const y0 = rows[r];
      const y1 = rows[r + 1];
      let x = -rnd() * 120;
      const start = x;
      while (x < w) {
        const span = 110 + rnd() * 120;
        const tone = 36 + Math.floor(rnd() * 9);
        for (const ox of [0, w]) {
          c.fillStyle = `rgb(${tone + 5},${tone + 2},${tone - 2})`;
          c.fillRect(x + ox + 1.5, y0 + 1.5, Math.min(span, w - start - x + ox) - 3, y1 - y0 - 3);
        }
        x += span;
      }
    }
    // Пыль и крошка.
    for (let i = 0; i < 1500; i++) {
      const x = rnd() * w;
      const y = rnd() * h;
      const light = rnd() > 0.55;
      c.fillStyle = light ? `rgba(255,240,210,${0.015 + rnd() * 0.04})` : `rgba(0,0,0,${0.04 + rnd() * 0.1})`;
      c.fillRect(x, y, 1 + rnd() * 2.5, 1 + rnd() * 2.5);
    }
    // Тёмные пятна копоти.
    for (let i = 0; i < 7; i++) {
      const x = rnd() * w;
      const y = rnd() * h;
      const rad = 40 + rnd() * 70;
      for (const ox of [-w, 0, w]) {
        for (const oy of [-h, 0, h]) {
          const g = c.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, rad);
          g.addColorStop(0, 'rgba(0,0,0,0.22)');
          g.addColorStop(1, 'rgba(0,0,0,0)');
          c.fillStyle = g;
          c.fillRect(x + ox - rad, y + oy - rad, rad * 2, rad * 2);
        }
      }
    }
    // Редкие трещины. Рисуем со сдвигами, чтобы узор сходился на краях плитки.
    c.strokeStyle = 'rgba(0,0,0,0.38)';
    c.lineWidth = 1.3;
    c.lineJoin = 'round';
    for (let i = 0; i < 5; i++) {
      let x = rnd() * w;
      let y = rnd() * h;
      let dir = rnd() * Math.PI * 2;
      const pts: [number, number][] = [[x, y]];
      const segs = 4 + Math.floor(rnd() * 5);
      for (let k = 0; k < segs; k++) {
        dir += (rnd() - 0.5) * 1.3;
        const len = 14 + rnd() * 34;
        x += Math.cos(dir) * len;
        y += Math.sin(dir) * len;
        pts.push([x, y]);
      }
      for (const ox of [-w, 0, w]) {
        for (const oy of [-h, 0, h]) {
          c.beginPath();
          c.moveTo(pts[0][0] + ox, pts[0][1] + oy);
          for (const [px, py] of pts) c.lineTo(px + ox, py + oy);
          c.stroke();
        }
      }
    }
  });
}

/** Радиус, под который нарисован спрайт врага, — чтобы масштабировать тень и полоску здоровья. */
export const SPRITE_KEY: Record<string, string> = {
  cultist: 'cultist',
  bolter: 'bolter',
  berserker: 'berserker',
  kakophoni: 'kakophoni',
  terminator: 'terminator',
  eidolon: 'eidolon',
};
