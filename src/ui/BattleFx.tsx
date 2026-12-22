import { useEffect, useRef } from 'react';
import { MAP_SIZE } from '../engine/map';
import { play } from './sound';

/*
  Бой на карте: трассы, снаряды, взрывы, дым и пролёты самолётов на одном холсте.
  Каждая частица — функция от своего времени, поэтому холст рисуется только пока что-то летит.
*/

export type Point = [number, number];

/** Один удар: откуда, куда и чем. Координаты — в клетках экрана (середина клетки = +0.5). */
export interface Shot {
  id: number;
  kind: 'attack' | 'fire' | 'air' | 'smoke' | 'dig' | 'scan' | 'rally';
  from: Point[];
  to: Point;
  /** Среди атакующих есть машины или орудия: бьют прямой наводкой. */
  heavy: boolean;
  /** Картинки самолётов. */
  planes: string[];
  /** Сбрасывают ли бомбы (разведчик и истребитель — нет). */
  bombs: boolean;
  /** Истребители бьют из пулемётов на пролёте. */
  strafe?: boolean;
  /** Клетки, на которых сработала карта. */
  area?: Point[];
}

/** Через сколько миллисекунд удар доходит до цели: к этому времени привязаны цифры потерь. */
export const HIT_DELAY: Record<Shot['kind'], number> = { attack: 260, fire: 640, air: 900, smoke: 0, dig: 0, scan: 0, rally: 0 };

const MARGIN = 2;
const PX = 96;
const SIZE = (MAP_SIZE + MARGIN * 2) * PX;

interface Particle {
  at: number;
  life: number;
  draw: (g: CanvasRenderingContext2D, k: number) => void;
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const rand = (spread: number) => (Math.random() - 0.5) * spread;
const sprites = new Map<string, HTMLImageElement>();
export function sprite(url: string): HTMLImageElement {
  let img = sprites.get(url);
  if (!img) {
    img = new Image();
    img.src = url;
    sprites.set(url, img);
  }
  return img;
}

/** Силуэт самолёта для тени на земле. */
const shadows = new Map<HTMLImageElement, HTMLCanvasElement>();
export function shadowOf(img: HTMLImageElement): HTMLCanvasElement {
  let c = shadows.get(img);
  if (!c) {
    c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillRect(0, 0, c.width, c.height);
    shadows.set(img, c);
  }
  return c;
}

function puff(x: number, y: number, at: number, size: number, tone: number, life: number): Particle {
  const dx = rand(0.35);
  const rise = 0.25 + Math.random() * 0.4;
  return {
    at,
    life,
    draw: (g, k) => {
      const r = size * (0.45 + k * 0.9);
      const cx = x + dx * k;
      const cy = y - rise * k;
      const c = g.createRadialGradient(cx, cy, 0, cx, cy, r);
      const alpha = 0.55 * (1 - k) * Math.min(1, k * 6);
      c.addColorStop(0, `rgb(${tone} ${tone} ${tone - 4} / ${alpha})`);
      c.addColorStop(1, `rgb(${tone} ${tone} ${tone - 4} / 0)`);
      g.fillStyle = c;
      g.fillRect(cx - r, cy - r, r * 2, r * 2);
    },
  };
}

function flash(x: number, y: number, at: number, size: number): Particle {
  return {
    at,
    life: 190,
    draw: (g, k) => {
      const r = size * (0.5 + k * 0.7);
      const c = g.createRadialGradient(x, y, 0, x, y, r);
      c.addColorStop(0, `rgb(255 244 205 / ${1 - k})`);
      c.addColorStop(0.35, `rgb(255 176 74 / ${0.85 * (1 - k)})`);
      c.addColorStop(1, 'rgb(220 70 20 / 0)');
      g.globalCompositeOperation = 'lighter';
      g.fillStyle = c;
      g.fillRect(x - r, y - r, r * 2, r * 2);
      g.globalCompositeOperation = 'source-over';
    },
  };
}

function explosion(x: number, y: number, at: number, size: number): Particle[] {
  const out: Particle[] = [flash(x, y, at, size)];
  for (let i = 0; i < 12; i++) {
    // Комья земли летят вверх и падают.
    const vx = rand(1.5) * size;
    const vy = -(0.8 + Math.random() * 1.6) * size;
    const r = (0.018 + Math.random() * 0.03) * (0.6 + size);
    const hot = i % 4 === 0;
    out.push({
      at,
      life: 520 + Math.random() * 320,
      draw: (g, k) => {
        g.globalAlpha = 1 - k * k;
        g.fillStyle = hot ? '#ffb347' : '#3a291c';
        g.beginPath();
        g.arc(x + vx * k, y + vy * k + 2.1 * size * k * k, r, 0, Math.PI * 2);
        g.fill();
        g.globalAlpha = 1;
      },
    });
  }
  for (let i = 0; i < 4; i++)
    out.push(puff(x + rand(0.3) * size, y + rand(0.2) * size, at + 60 + i * 50, size * (0.45 + Math.random() * 0.25), 34 + i * 10, 1100 + Math.random() * 700));
  return out;
}

function tracer(a: Point, b: Point, at: number, heavy: boolean): Particle {
  const from: Point = [a[0] + rand(0.4), a[1] + rand(0.4)];
  const to: Point = [b[0] + rand(0.5), b[1] + rand(0.5)];
  return {
    at,
    life: heavy ? 170 : 200,
    draw: (g, k) => {
      const tail = Math.max(0, k - 0.3);
      g.globalCompositeOperation = 'lighter';
      g.strokeStyle = heavy ? `rgb(255 214 140 / ${1 - k * 0.4})` : `rgb(255 190 96 / ${0.95 - k * 0.5})`;
      g.lineWidth = heavy ? 0.055 : 0.026;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(lerp(from[0], to[0], tail), lerp(from[1], to[1], tail));
      g.lineTo(lerp(from[0], to[0], k), lerp(from[1], to[1], k));
      g.stroke();
      g.globalCompositeOperation = 'source-over';
    },
  };
}

/** Навесной снаряд: дуга, тень и дымный след. */
function shell(a: Point, b: Point, at: number, life: number): Particle {
  const high = 0.5 + Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.22;
  return {
    at,
    life,
    draw: (g, k) => {
      for (let i = 5; i >= 0; i--) {
        const q = k - i * 0.03;
        if (q < 0) continue;
        const x = lerp(a[0], b[0], q);
        const y = lerp(a[1], b[1], q) - Math.sin(q * Math.PI) * high;
        g.globalAlpha = i ? 0.28 - i * 0.04 : 1;
        g.fillStyle = i ? '#cfc7b4' : '#ffe2a0';
        g.beginPath();
        g.arc(x, y, i ? 0.035 : 0.05, 0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = 0.3;
      g.fillStyle = '#000';
      g.beginPath();
      g.ellipse(lerp(a[0], b[0], k), lerp(a[1], b[1], k), 0.06, 0.035, 0, 0, Math.PI * 2);
      g.fill();
      g.globalAlpha = 1;
    },
  };
}

function flight(img: HTMLImageElement, a: Point, over: Point, at: number, life: number): Particle {
  const dx = over[0] - a[0];
  const dy = over[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  // Середина пути — над целью, дальше самолёт уходит за край карты.
  const reach = Math.max(len, 5);
  const from: Point = [over[0] - (dx / len) * reach, over[1] - (dy / len) * reach];
  const to: Point = [over[0] + (dx / len) * reach, over[1] + (dy / len) * reach];
  const turn = Math.atan2(dy, dx) + Math.PI / 2;
  const w = 1.25;
  return {
    at,
    life,
    draw: (g, k) => {
      if (!img.complete || !img.naturalWidth) return;
      const x = lerp(from[0], to[0], k);
      const y = lerp(from[1], to[1], k);
      const alpha = Math.min(1, k * 8, (1 - k) * 8);
      for (const shadow of [true, false]) {
        g.save();
        g.translate(x + (shadow ? 0.3 : 0), y + (shadow ? 0.42 : 0));
        g.rotate(turn);
        g.globalAlpha = alpha * (shadow ? 0.32 : 1);
        g.drawImage(shadow ? shadowOf(img) : img, -w / 2, -w / 2, w, w);
        g.restore();
      }
    },
  };
}

/** Кольцо, которое расходится от клетки: золотое — роты снова в деле, голубое — разведка. */
function ring(x: number, y: number, at: number, color: string): Particle {
  return {
    at,
    life: 760,
    draw: (g, k) => {
      g.globalAlpha = 1 - k;
      g.strokeStyle = color;
      g.lineWidth = 0.09 * (1 - k * 0.6);
      g.beginPath();
      g.arc(x, y, 0.15 + k * 0.5, 0, Math.PI * 2);
      g.stroke();
      g.globalAlpha = 1;
    },
  };
}

function particles(shot: Shot, now: number): Particle[] {
  const out: Particle[] = [];
  const { to } = shot;
  if (shot.area) {
    shot.area.forEach(([x, y], i) => {
      const at = now + i * 90;
      if (shot.kind === 'smoke')
        for (let n = 0; n < 9; n++) out.push(puff(x + rand(0.8), y + rand(0.7) + 0.2, at + n * 70, 0.42, 190, 1700 + Math.random() * 700));
      else if (shot.kind === 'dig') {
        for (let n = 0; n < 3; n++) out.push(...explosion(x + rand(0.6), y + rand(0.4), at + n * 150, 0.34).slice(1));
      } else for (let n = 0; n < 2; n++) out.push(ring(x, y, at + n * 200, shot.kind === 'scan' ? '#8fd6ff' : '#ffd76a'));
    });
    play(shot.kind === 'smoke' || shot.kind === 'dig' ? 'move' : 'tap', 120);
    return out;
  }
  if (shot.kind === 'fire') {
    const fly = HIT_DELAY.fire - 60;
    shot.from.forEach((from, i) => {
      for (let n = 0; n < 3; n++) {
        const at = now + i * 110 + n * 130;
        const hit: Point = [to[0] + rand(0.7), to[1] + rand(0.6)];
        out.push(
          flash(from[0], from[1] - 0.15, at, 0.3),
          puff(from[0], from[1] - 0.2, at, 0.3, 120, 700),
          shell(from, hit, at, fly),
          ...explosion(hit[0], hit[1], at + fly, 0.62),
        );
        play('gun', at - now);
        play('boom', at - now + fly);
      }
    });
  } else if (shot.kind === 'attack') {
    for (const from of shot.from) {
      for (let n = 0; n < 9; n++) out.push(tracer(from, to, now + n * 60 + Math.random() * 40, false));
      for (let n = 0; n < 6; n++) out.push(tracer(to, from, now + 90 + n * 80, false));
      for (let n = 0; n < 3; n++) out.push(flash(from[0] + rand(0.5), from[1] + rand(0.4), now + n * 120, 0.14));
      if (shot.heavy) {
        const hit: Point = [to[0] + rand(0.5), to[1] + rand(0.5)];
        out.push(flash(from[0], from[1], now + 80, 0.32), tracer(from, hit, now + 80, true), ...explosion(hit[0], hit[1], now + 250, 0.55));
      }
    }
    for (let n = 0; n < 3; n++) out.push(puff(to[0] + rand(0.6), to[1] + rand(0.5), now + 200 + n * 120, 0.4, 70, 1300));
    play('rifles');
    if (shot.heavy) {
      play('gun', 80);
      play('boom', 250);
    }
  } else {
    const life = HIT_DELAY.air * 2;
    shot.planes.forEach((url, i) => {
      const side = (i - (shot.planes.length - 1) / 2) * 0.9;
      const a: Point = [shot.from[0][0] + side, shot.from[0][1]];
      out.push(flight(sprite(url), a, [to[0] + side, to[1]], now + i * 90, life));
    });
    play('plane');
    if (shot.strafe) {
      // Очередь ложится строчкой вдоль пролёта, а не в одну точку.
      const from = shot.from[0];
      const len = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
      const ux = (to[0] - from[0]) / len;
      const uy = (to[1] - from[1]) / len;
      for (let n = 0; n < 16; n++) {
        const k = n / 15 - 0.5;
        const at = now + HIT_DELAY.air - 330 + n * 38;
        const hit: Point = [to[0] + ux * k * 0.9 + rand(0.18), to[1] + uy * k * 0.9 + rand(0.18)];
        out.push(
          tracer([hit[0] - ux * 1.5, hit[1] - uy * 1.5], hit, at, false),
          flash(hit[0], hit[1], at + 170, 0.16),
          puff(hit[0], hit[1], at + 180, 0.2, 150, 620),
        );
      }
      play('rifles', HIT_DELAY.air - 330);
    }
    if (shot.bombs)
      for (let n = 0; n < 4; n++) {
        const at = HIT_DELAY.air + n * 90;
        out.push(...explosion(to[0] + rand(0.6), to[1] + rand(0.6), now + at, 0.7));
        play('boom', at);
      }
  }
  return out;
}

export function BattleFx({ shots }: { shots: Shot[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const live = useRef<Particle[]>([]);
  const frame = useRef(0);
  const seen = useRef(0);

  useEffect(() => {
    const fresh = shots.filter((s) => s.id > seen.current);
    if (fresh.length === 0) return;
    seen.current = fresh[fresh.length - 1].id;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const now = performance.now();
    live.current.push(...fresh.flatMap((s) => particles(s, now)));
    if (frame.current) return;
    const tick = (t: number) => {
      const g = ref.current?.getContext('2d');
      if (!g) {
        frame.current = 0;
        return;
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, SIZE, SIZE);
      g.setTransform(PX, 0, 0, PX, MARGIN * PX, MARGIN * PX);
      live.current = live.current.filter((p) => t < p.at + p.life);
      for (const p of live.current) if (t >= p.at) p.draw(g, (t - p.at) / p.life);
      frame.current = live.current.length ? requestAnimationFrame(tick) : 0;
    };
    frame.current = requestAnimationFrame(tick);
  }, [shots]);

  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    },
    [],
  );

  return <canvas ref={ref} className="battlefx" width={SIZE} height={SIZE} aria-hidden="true" />;
}
