import { useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { enemyOf, isAircraft, tileOf, unitDef } from '../engine/game';
import { keyToCoord, MAP_SIZE } from '../engine/map';
import { art } from './art';
import { shadowOf, sprite as image, type Point } from './BattleFx';
import { sceneTime, type CardScene, type DuelScene, type MarchScene, type Scene, type StrikeScene } from './film';
import { screenX, screenY } from './orient';
import { random } from './scars';
import { play, type Sound } from './sound';

/*
  Кино боя: эпизод фильма заранее раскладывается по времени — кто когда стреляет, куда летит, когда удар дошёл.
  Дальше одни часы ведут и холст, и жетоны, и звук, и полосу эпизода, поэтому пауза и скорость действуют на всё сразу.
  Рисунок — функция от времени: кадр не зависит от того, сколько их было до него. Партию кино не меняет.
  Координаты — в клетках экрана, середина клетки = +0.5.
*/

/** Поле холста вокруг карты, в клетках: оттуда заходят самолёты и летят снаряды дальней артиллерии. */
const MARGIN = 2;
const PX = 116;
export const CINEMA_SIZE = (MAP_SIZE + MARGIN * 2) * PX;

type Ctx = CanvasRenderingContext2D;
type Draw = (c: Ctx, k: number) => void;

interface Cue {
  t: number;
  len: number;
  /** Слой: больше — выше. */
  z: number;
  draw: Draw;
}

/** Жетон едет со старой клетки на новую. */
interface Motion {
  id: string;
  t: number;
  len: number;
  dx: number;
  dy: number;
}

/** Роты на клетке вздрагивают: отдача своего выстрела или попадание. */
interface Pulse {
  at: string;
  t: number;
  len: number;
  /** Куда толкает отдача; null — попадание, трясёт во все стороны. */
  kick: Point | null;
}

export interface Cinema {
  cues: Cue[];
  sounds: { t: number; name: Sound }[];
  motions: Motion[];
  pulses: Pulse[];
  titles: { t: number; text: string }[];
  /** Когда удар дошёл: с этой секунды видны потери. */
  hit: number;
  end: number;
}

const TAU = Math.PI * 2;
const clamp = (n: number, min = 0, max = 1) => Math.max(min, Math.min(max, n));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (x: number) => {
  const k = clamp(x);
  return k * k * (3 - 2 * k);
};
const along = (a: Point, b: Point, k: number): Point => [mix(a[0], b[0], k), mix(a[1], b[1], k)];
const plus = (p: Point, x: number, y: number): Point => [p[0] + x, p[1] + y];
const dist = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/* — Кисти — */

function disk(c: Ctx, p: Point, r: number, color: string, ry = r) {
  if (r <= 0 || ry <= 0) return;
  c.fillStyle = color;
  c.beginPath();
  c.ellipse(p[0], p[1], r, ry, 0, 0, TAU);
  c.fill();
}

function stroke(c: Ctx, a: Point, b: Point, w: number, color: string) {
  c.strokeStyle = color;
  c.lineWidth = w;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(a[0], a[1]);
  c.lineTo(b[0], b[1]);
  c.stroke();
}

function ring(c: Ctx, p: Point, r: number, w: number, color: string) {
  c.strokeStyle = color;
  c.lineWidth = w;
  c.beginPath();
  c.arc(p[0], p[1], r, 0, TAU);
  c.stroke();
}

/** Мягкие пятна огня, дыма и пыли. */
const GLOWS = {
  flame: ['#fffef7', '#ffeb90', '#ff992be8', '#ff531772', '#ec430000'],
  lamp: ['#fffad7', '#ffe995ca', '#ffc74e7a', '#ffbd383a', '#ffb23300'],
  dark: ['#191913eb', '#242225de', '#332d28a8', '#41393259', '#51473900'],
  dust: ['#d1b789df', '#b69c74cc', '#ae9463a1', '#9984644d', '#97805200'],
  pale: ['#f7f2dae8', '#ded9cecd', '#c9c4b799', '#c8c5c34a', '#c5c3bd00'],
} as const;
type Glow = keyof typeof GLOWS;

const stamps = new Map<Glow, HTMLCanvasElement>();
function stampOf(kind: Glow): HTMLCanvasElement {
  let im = stamps.get(kind);
  if (!im) {
    im = document.createElement('canvas');
    im.width = im.height = 128;
    const d = im.getContext('2d')!;
    const g = d.createRadialGradient(64, 64, 0, 64, 64, 64);
    GLOWS[kind].forEach((v, i) => g.addColorStop([0, 0.16, 0.42, 0.68, 1][i], v));
    d.fillStyle = g;
    d.fillRect(0, 0, 128, 128);
    stamps.set(kind, im);
  }
  return im;
}

function glow(c: Ctx, p: Point, r: number, kind: Glow, alpha = 1, squash = 1) {
  if (alpha <= 0 || r <= 0) return;
  const a = c.globalAlpha;
  c.globalAlpha *= clamp(alpha);
  c.drawImage(stampOf(kind), p[0] - r, p[1] - r * squash, 2 * r, 2 * r * squash);
  c.globalAlpha = a;
}

/* — Раскладка эпизода по времени — */

/** quick — свой удар посреди хода: прицеливание короче. */
export function planOf(s: Exclude<Scene, { type: 'summary' }>, flip: boolean, quick: boolean): Cinema {
  const out: Cinema = { cues: [], sounds: [], motions: [], pulses: [], titles: [], hit: 0, end: sceneTime(s) };
  const rand = random(7291 + s.step * 857);
  const rnd = (spread: number) => (rand() - 0.5) * spread;
  const start = quick ? 335 : 505;
  out.hit = start + 700;
  const at = (key: string): Point => {
    const c = keyToCoord(key);
    return [screenX(flip, c.col) + 0.5, screenY(flip, c.row) + 0.5];
  };
  const cue = (t: number, len: number, draw: Draw, z = 0) => out.cues.push({ t, len, draw, z });
  const sound = (t: number, name: Sound) => out.sounds.push({ t, name });
  const title = (t: number, text: string) => out.titles.push({ t, text });
  const nation = s.before.sides[s.side].nation;
  const color = nation === 'su' ? '#ff805e' : '#7acbff';
  /** Чья сторона внизу экрана: оттуда её самолёты и дальняя артиллерия. */
  const down = (s.side === 'attacker') !== flip;

  function puff(p: Point, t: number, r: number, kind: Glow = 'dark', life = 980, dy = 0.48, wind = 0.2) {
    const drift = 0.1 + rnd(0.24) + wind;
    const rise = dy * (1 + rnd(0.42));
    cue(t, life, (c, v) => glow(c, plus(p, drift * v, -rise * v), r * (0.31 + v * 0.93), kind, Math.min(1, v * 10) * (1 - v * v) * 0.88), 4);
  }

  function flash(p: Point, t: number, r: number) {
    cue(
      t,
      176,
      (c, v) => {
        c.globalCompositeOperation = 'lighter';
        glow(c, p, r * (0.7 + 0.45 * v), 'flame', 1 - v * v);
        for (let j = 0; j < 5; j++) {
          const k = (j * TAU) / 5 + v * 0.18;
          stroke(c, p, plus(p, Math.cos(k) * r * 0.88, Math.sin(k) * r * 0.88), 0.027 * (1 - v) + 0.003, '#ffcc6b99');
        }
      },
      7,
    );
  }

  /** dust — без огня: пехота ворвалась или роют окопы; air — взрыв в воздухе. */
  function blast(p: Point, t: number, size = 1, kind: 'earth' | 'air' | 'dust' = 'earth') {
    const dust = kind === 'dust';
    const z = size * (dust ? 0.65 : 1);
    if (kind !== 'air') cue(t, 900, (c, v) => glow(c, p, 0.53 * z, 'dark', 0.8 * (1 - v), 0.64));
    if (!dust) flash(p, t, 0.72 * z);
    cue(
      t,
      390,
      (c, v) => {
        c.globalAlpha = (1 - v) ** 2;
        ring(c, p, (0.13 + Math.sqrt(v) * 0.68) * z, (0.025 + 0.018 * (1 - v)) * z, dust ? '#ffe8a4' : '#fff5c7');
      },
      2,
    );
    // Комья земли и искры: вверх и вниз по дуге.
    for (let j = 0; j < (dust ? 7 : 17); j++) {
      const angle = rnd(TAU);
      const speed = (0.25 + rand() * 0.75) * z;
      const dx = Math.cos(angle) * speed;
      const dy = Math.sin(angle) * speed - 0.53 * z;
      const spark = !dust && j % 3 === 0;
      cue(
        t + rand() * 57,
        335 + rand() * 390,
        (c, v) => {
          const x = plus(p, dx * v, dy * v + 0.78 * z * v * v);
          c.globalAlpha = 1 - v * v;
          stroke(c, x, plus(x, -dx * 0.08, -(dy + 1.56 * z * v) * 0.08), (0.019 + 0.023 * (1 - v)) * Math.sqrt(z), spark ? '#ffcb65' : '#30271e');
        },
        6,
      );
    }
    for (let j = 0; j < (dust ? 3 : 6); j++) {
      const x = plus(p, rnd(0.52) * z, rnd(0.4) * z);
      const k = rand();
      if (!dust) cue(t + j * 24, 290 + k * 155, (c, v) => glow(c, plus(x, 0, -v * 0.31), (0.19 + 0.18 * k) * z * (0.75 + v), 'flame', (1 - v * v) * 0.92), 5);
      puff(x, t + 35 + 43 * j, (0.37 + k * 0.26) * z, dust || (kind !== 'air' && j < 2) ? 'dust' : 'dark', 850 + k * 600, (0.38 + 0.36 * k) * z);
    }
  }

  function spark(p: Point, t: number, r = 0.2) {
    flash(p, t, r);
    puff(p, t + 60, r * 1.14, 'dust', 510, 0.14, 0.05);
  }

  /** Трасса; reply — ответный огонь, он краснее. */
  function trace(a: Point, b: Point, t: number, len: number, thick: boolean, reply = false) {
    cue(
      t,
      len,
      (c, v) => {
        const p = along(a, b, v);
        const tail = along(a, b, Math.max(0, v - (thick ? 0.42 : 0.28)));
        stroke(c, tail, p, thick ? 0.095 : 0.05, '#331805aa');
        stroke(c, tail, p, thick ? 0.061 : 0.033, reply ? '#ff9469' : '#ffdc81');
        stroke(c, along(tail, p, 0.35), p, thick ? 0.032 : 0.019, '#ffffe5');
        glow(c, p, thick ? 0.14 : 0.074, 'lamp');
      },
      6,
    );
  }

  function recoil(key: string | null, from: Point, to: Point, t: number) {
    if (!key) return;
    const d = dist(from, to) || 1;
    out.pulses.push({ at: key, t, len: 225, kick: [(from[0] - to[0]) / d, (from[1] - to[1]) / d] });
  }
  const shake = (key: string, t: number) => out.pulses.push({ at: key, t, len: 320, kick: null });

  /** Навесной снаряд: дуга, тень на земле и дымный след. */
  function shell(a: Point, b: Point, t: number, len: number, rocket = false) {
    const height = Math.min(0.45 + dist(a, b) * 0.2, 1.6, Math.max(0.32, (a[1] + b[1]) * 0.48));
    const loc = (v: number): Point => [mix(a[0], b[0], v), mix(a[1], b[1], v) - 4 * height * v * (1 - v)];
    flash(a, t, 0.35);
    puff(a, t + 38, 0.38, 'pale', 735, 0.4);
    cue(
      t,
      len,
      (c, v) => {
        const p = loc(v);
        const tail = loc(Math.max(0, v - 0.082));
        disk(c, along(a, b, v), 0.071, '#211b17a1', 0.038);
        for (let j = 1; j <= 14; j++) {
          const k = v - j * 0.023;
          if (k > 0) glow(c, loc(k), (0.038 + j * 0.006) * (rocket ? 1.9 : 1), 'pale', (1 - j / 15) * 0.82);
        }
        stroke(c, tail, p, 0.095, '#18130ecc');
        stroke(c, tail, p, 0.056, rocket ? '#ff9b3a' : '#ffe196');
        glow(c, p, rocket ? 0.23 : 0.14, 'lamp');
        disk(c, p, 0.05, '#fffde5');
      },
      7,
    );
  }

  /** falling — с какой доли пути подбитый самолёт валится вниз. */
  function plane(url: string, t: number, len: number, track: (v: number) => Point, scale: number, falling = 0) {
    const im = image(url);
    cue(
      t,
      len,
      (c, v) => {
        const pos = track(v);
        const next = track(v + 0.001);
        const fall = falling ? smooth((v - falling) / (1 - falling)) : 0;
        const turn = Math.atan2(next[1] - pos[1], next[0] - pos[0]) + Math.PI / 2 + 2.8 * fall;
        const z = scale * (1 + 0.09 * Math.sin(v * Math.PI)) * (1 - 0.38 * fall);
        const fade = clamp(falling ? v * 10 : Math.min(v * 12, (1 - v) * 16));
        for (const shadow of [true, false]) {
          c.save();
          c.globalAlpha = fade * (shadow ? 0.4 : 1);
          c.translate(pos[0] + (shadow ? 0.24 * z : 0), pos[1] + (shadow ? 0.33 * z : 0));
          c.rotate(turn);
          // Лёгкий крен на вираже.
          c.scale(z * (1 - 0.16 * Math.sin(v * TAU) ** 2), z);
          if (im.complete && im.naturalWidth) c.drawImage(shadow ? shadowOf(im) : im, -0.5, -0.5, 1, 1);
          else {
            // Картинка ещё не загрузилась — простой силуэт.
            c.fillStyle = shadow ? '#151711' : '#dbd6b7';
            c.fillRect(-0.45, -0.065, 0.9, 0.13);
            c.fillRect(-0.069, -0.45, 0.14, 0.92);
            c.fillRect(-0.18, 0.31, 0.36, 0.08);
          }
          c.restore();
        }
      },
      9,
    );
  }

  /** Номер самолёта — тот же, что на его карточке в панели. */
  function badge(no: number, t: number, len: number, track: (v: number) => Point) {
    cue(
      t,
      len,
      (c, v) => {
        const [x, y] = plus(track(v), 0.32, 0.36);
        c.globalAlpha = clamp(Math.min(v * 10, (1 - v) * 12));
        c.fillStyle = nation === 'su' ? '#a63824' : '#2f5890';
        c.strokeStyle = '#ffefc4';
        c.lineWidth = 0.013;
        c.beginPath();
        c.arc(x, y, 0.126, 0, TAU);
        c.fill();
        c.stroke();
        c.fillStyle = '#fffbe4';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.font = 'bold 18px Arial';
        c.translate(x, y);
        c.scale(0.01, 0.01);
        c.fillText(String(no), 0, 0.5);
      },
      10,
    );
  }

  /** Вылет: заход, перехват и зенитки, удар, уход — или падение. */
  function air(s: StrikeScene) {
    const goal = at(s.at);
    const base = s.fog ? at(s.fog) : plus(goal, 0, 2);
    const intercept = /перехватывает|Воздушный бой/.test(s.caption);
    const flak = s.flak.map(at);
    const underFire = flak.length > 0 || /Зенитки/.test(s.caption);
    const gap = Math.min(110, 285 / Math.max(1, s.shooters.length - 1));
    const life = 2130;
    out.hit = start + 1230;
    out.end = Math.max(out.end, out.hit + 1550);
    title(0, 'Заход на цель');
    sound(start - 80, 'plane');
    if (intercept || underFire) title(start + 470, intercept ? 'Перехват' : 'Огонь ПВО');
    if (s.shooters.every((x) => x.dead || x.stopped)) title(out.hit - 200, 'Вылет сорван');
    const roles: string[] = [];
    s.shooters.forEach((g, i) => {
      const unit = s.before.units.find((x) => x.id === g.id);
      if (!unit) return;
      const mode = unitDef(s.before, unit).airRole;
      const from = g.from ? at(g.from) : base;
      const len = dist(from, goal);
      const [ux, uy] = len > 0.1 ? [(goal[0] - from[0]) / len, (goal[1] - from[1]) / len] : [0, down ? -1 : 1];
      const off = (i - (s.shooters.length - 1) / 2) * 0.75;
      const t0 = start + i * gap;
      // Чуть змейкой: над целью самолёт на 0.55 пути, дальше уходит вперёд.
      const route = (q: number): Point => {
        const f = q <= 0.55 ? mix(-Math.max(len + 0.84, 4), 0, q / 0.55) : (q - 0.55) * 10;
        const k = off + 0.44 * Math.cos(q * 5.2) + 0.44;
        return plus(goal, ux * f - uy * k, uy * f + ux * k);
      };
      const picture = art(`planes/${nation}_${unit.role}.webp`);
      const numbered = s.shooters.length > 1;
      if (g.stopped || (i === 0 && intercept && !s.shooters.some((x) => x.stopped))) {
        const meet = route(0.382);
        const foe = (q: number): Point => plus(meet, uy * (q - 0.5) * 8 - ux * (q - 0.5) * 3, -ux * (q - 0.5) * 8 - uy * (q - 0.5) * 3);
        plane(art(`planes/${s.before.sides[enemyOf(s.side)].nation}_fighter.webp`), t0 + 160, 1170, foe, 0.94);
        for (let j = 0; j < 5; j++) trace(foe(0.34 + j * 0.021), route(0.36 + j * 0.022), t0 + 565 + 46 * j, 159, false, true);
        if (/Воздушный бой/.test(s.caption) && !g.stopped) {
          // Перехватчика связало прикрытие: свой истребитель сидит у него на хвосте.
          plane(art(`planes/${nation}_fighter.webp`), t0 + 330, 1170, foe, 0.94);
          for (let j = 0; j < 5; j++) trace(foe(0.3 + j * 0.03), foe(0.45 + j * 0.03), t0 + 700 + 60 * j, 140, false, true);
        }
        sound(t0 + 570, 'rifles');
      }
      if (underFire) {
        for (let k = 0; k < 5; k++) {
          const t = t0 + 396 + k * 108;
          const u = route((t - t0 + 208) / life);
          const aim = plus(u, rnd(0.44), rnd(0.44));
          const gun = flak[k % flak.length];
          if (gun) {
            flash(gun, t, 0.21);
            trace(gun, aim, t, 208, false, true);
          }
          spark(aim, t + 208, 0.17);
          puff(aim, t + 240, 0.22, 'dark', 620, 0.19, 0.05);
        }
        if (i === 0) sound(t0 + 405, 'gun');
      }
      if (g.dead) {
        const death = 1000;
        const fall = (q: number): Point => plus(route(q * 0.447), 0, 0.42 * smooth((q - 0.72) / 0.28));
        if (numbered) badge(i + 1, t0, death, fall);
        plane(picture, t0, death, fall, 1.18, 0.72);
        for (let j = 0; j < 10; j++) puff(fall(0.68 + j * 0.032), t0 + 684 + j * 32, 0.23 + j * 0.012, 'dark', 770, 0.21);
        blast(fall(1), t0 + death, 0.95, 'air');
        sound(t0 + death, 'boom');
        return;
      }
      if (g.stopped) {
        // Не дошёл: отворачивает перед целью и уходит назад, бомб не бросает.
        const away = (q: number): Point => {
          if (q <= 0.42) return route(q);
          const v = (q - 0.42) / 0.58;
          const turn = Math.PI * Math.min(1, v * 1.7);
          const p = route(0.42);
          const back = Math.max(0, v - 0.59) * 11;
          return plus(
            p,
            uy * (1 - Math.cos(turn)) * 1.1 + ux * (Math.sin(turn) * 1.1 - back),
            -ux * (1 - Math.cos(turn)) * 1.1 + uy * (Math.sin(turn) * 1.1 - back),
          );
        };
        if (numbered) badge(i + 1, t0, life, away);
        plane(picture, t0, life, away, 1.28);
        return;
      }
      if (mode) roles.push(mode);
      if (numbered) badge(i + 1, t0, life, route);
      plane(picture, t0, life, route, 1.28);
      const drop = out.hit + i * gap;
      if (mode === 'recon') {
        cue(
          drop - 170,
          1080,
          (c, v) => {
            c.globalAlpha = 1 - v;
            ring(c, goal, 0.15 + 1.4 * v, 0.05, '#b4eeff');
          },
          6,
        );
        return;
      }
      if (mode === 'attack' || mode === 'fighter') {
        for (let j = 0; j < 9; j++) {
          const t = drop - 375 + j * 46;
          const p = plus(goal, rnd(0.44), rnd(0.45));
          trace(route((t - t0) / life), p, t, 170, false);
          spark(p, t + 170, 0.17);
        }
        if (i === 0) sound(drop - 375, 'rifles');
      }
      if (mode === 'bomber' || mode === 'attack') {
        for (let j = 0; j < (mode === 'bomber' ? 4 : 2); j++) {
          const t = drop + j * 100;
          const release = route((t - t0 - 365) / life);
          const p = plus(goal, rnd(0.64), rnd(0.5));
          cue(
            t - 365,
            365,
            (c, v) => {
              const b = along(release, p, v);
              b[1] -= 0.44 * v * (1 - v);
              disk(c, b, 0.058 * (1.42 - v * 0.7), '#341b0b');
              glow(c, plus(b, -ux * 0.083, -uy * 0.083), 0.094, 'lamp');
            },
            6,
          );
          blast(p, t, 0.69);
          if (j === 0 || j === 2) sound(t, 'boom');
        }
      }
    });
    if (roles.length === 0) return;
    title(out.hit - 310, roles.every((r) => r === 'recon') ? 'Разведка' : roles.every((r) => r === 'fighter') ? 'Обстрел' : 'Атака с воздуха');
    if (roles.some((r) => r !== 'recon')) shake(s.at, out.hit);
  }

  /** Огонь батарей, «Артналёт» и штурм. */
  function ground(s: StrikeScene) {
    const target = at(s.at);
    const assault = s.kind === 'attack';
    const raid = s.kind === 'raid';
    /** Контратака выбила атакующих до боя. */
    const broken = s.tag === 'Сорвана';
    const support = s.shooters.some((g) => g.label === 'поддержка');
    title(0, assault ? 'Сближение' : 'Наводка');
    out.hit = start + (assault && !support ? 545 : 885);
    if (s.tag === 'Отход') {
      title(start, 'Отход');
      out.hit = start + 440;
      return;
    }
    if (assault) title(start + (support ? 395 : 0), broken ? 'Контратака' : 'Штурм');
    if (!assault || support) title(start, support ? 'Артподдержка' : 'Залп');
    if (!assault) title(start + 390, 'В полёте');
    const { hit } = out;

    /** Навесной огонь одной батареи несколькими залпами. */
    const salvoGap = Math.min(116, 280 / Math.max(1, (raid ? 3 : s.shooters.length) - 1));
    let salvos = 0;
    const salvo = (source: Point, key: string | null, waves: number, rocket: boolean, power: number) => {
      const no = salvos++;
      const a = no * salvoGap;
      for (let j = 0; j < waves; j++) {
        const t = start + a + j * (rocket ? 79 : 148);
        const k = hit + a * 0.52 + j * (rocket ? 81 : 136);
        const p = plus(target, rnd(0.67), rnd(0.54));
        shell(source, p, t, k - t, rocket);
        if (j === 0) recoil(key, source, target, t);
        blast(p, k, power);
        if (no < 3 && j === 0) sound(t, 'gun');
        if (j < 2 && no < 2) sound(k, 'boom');
      }
    };

    if (raid) {
      // Дальняя артиллерия стреляет из-за края карты: на поле её нет.
      for (const dx of [-1.4, 0, 1.4]) salvo([target[0] + dx, down ? MAP_SIZE + 1.4 : -1.4], null, 2, false, 0.74);
      shake(s.at, hit);
      return;
    }

    let shots = false;
    let cannon = false;
    const defended = s.before.units.some((v) => v.side !== s.side && v.at === s.at);
    s.shooters.forEach((g, i) => {
      const u = s.before.units.find((v) => v.id === g.id);
      // Скрытая рота — просто пехота: чем она стреляет, до ответа не видно.
      const kind = u && g.art ? unitDef(s.before, u).kind : 'infantry';
      const rocket = !!g.art && u?.role === 'rocket';
      const source = g.from ? at(g.from) : s.fog ? at(s.fog) : plus(target, -1, 1);
      if (!assault || g.label === 'поддержка') {
        if (!broken) salvo(source, g.from, rocket ? 5 : kind === 'artillery' ? 3 : 2, rocket, rocket ? 0.63 : 0.84);
        return;
      }
      const heavy = kind === 'vehicle' || kind === 'gun';
      const begin = hit - 464 + Math.min(i * 69, 182);
      if (!broken) {
        if (heavy) {
          const t = hit - 282 + Math.min(i * 55, 195);
          const p = plus(target, rnd(0.21), rnd(0.17));
          flash(source, t, 0.45);
          recoil(g.from, source, target, t);
          puff(source, t + 70, 0.29, 'pale', 760, 0.19);
          trace(source, p, t, 282, true);
          blast(p, t + 282, 0.82);
          if (!cannon) {
            sound(t, 'gun');
            sound(t + 282, 'boom');
            cannon = true;
          }
        }
        for (let j = 0; j < (heavy ? 4 : 9); j++) {
          const t = begin + j * 69;
          const from = plus(source, rnd(0.26), rnd(0.14));
          const to = plus(target, rnd(0.61), rnd(0.51));
          flash(from, t, 0.13);
          trace(from, to, t, 155, false);
          spark(to, t + 155, 0.14);
        }
        if (!shots) {
          sound(begin, 'rifles');
          shots = true;
        }
      }
      if (defended) {
        for (let j = 0; j < 5; j++) {
          const t = begin + (broken ? 28 : 228) + j * 96;
          const from = plus(target, rnd(0.18), rnd(0.16));
          const to = plus(source, rnd(0.42), rnd(0.29));
          flash(from, t, 0.12);
          trace(from, to, t, 155, false, true);
          spark(to, t + 155, 0.105);
        }
        if (broken && i === 0) sound(begin, 'rifles');
      }
      if (g.lost > 0) {
        blast(source, hit + 100, g.dead ? 0.72 : 0.48);
        if (g.from) shake(g.from, hit + 100);
      }
    });
    if (!broken) shake(s.at, hit);
    if (assault && !broken && !cannon && salvos === 0) blast(target, hit, 0.63, 'dust');
    // Клетку взяли: по ней расходится кольцо цвета новой стороны.
    if (assault && tileOf(s.after, s.at).owner === s.side && tileOf(s.before, s.at).owner !== s.side)
      cue(hit + 220, 880, (c, v) => {
        c.globalAlpha = 1 - v;
        ring(c, target, 0.14 + 0.53 * smooth(v), 0.068, color);
      });
  }

  /** Бой патрулей: сходятся с двух сторон, кружат друг за другом и бьют по очереди. */
  function duel(s: DuelScene) {
    const goal = at(s.at);
    const life = 2700;
    out.hit = start + 1500;
    out.end = Math.max(out.end, start + life + 300);
    title(0, 'Патрули сходятся');
    title(start + 620, 'Воздушный бой');
    sound(start - 80, 'plane');
    const fighters = [s.own, s.foe].map((l, i) => {
      const phase = (down ? Math.PI / 2 : -Math.PI / 2) + i * Math.PI;
      // Заход издалека, круг друг против друга, затем в разные стороны.
      const track = (q: number): Point => {
        const r = 0.85 + 4.2 * (1 - smooth(q / 0.24)) + 5.5 * smooth((q - 0.76) / 0.3);
        const a = phase + TAU * 1.15 * smooth(q / 1.05);
        return plus(goal, Math.cos(a) * r, Math.sin(a) * r * 0.86);
      };
      return { l, track, picture: art(`planes/${s.before.sides[l.side].nation}_fighter.webp`) };
    });
    fighters.forEach(({ l, track, picture }, i) => {
      const foe = fighters[1 - i];
      const death = 0.72;
      if (l.after === 0) {
        const fall = (q: number): Point => plus(track(q * death), 0, 0.5 * smooth((q - 0.76) / 0.24));
        plane(picture, start, life * death, fall, 1.12, 0.76);
        for (let j = 0; j < 9; j++) puff(fall(0.76 + j * 0.026), start + life * death * (0.76 + j * 0.026), 0.24 + j * 0.012, 'dark', 760, 0.2);
        blast(fall(1), start + life * death, 0.95, 'air');
        sound(start + life * death, 'boom');
      } else plane(picture, start, life, track, 1.12);
      // Две очереди: пристрелка и попадание.
      for (const [from, count] of [
        [start + 780 + i * 170, 4],
        [out.hit - 330 + i * 60, 6],
      ])
        for (let j = 0; j < count; j++) {
          const t = from + j * 46;
          trace(track((t - start) / life), plus(foe.track((t + 150 - start) / life), rnd(0.2), rnd(0.2)), t, 150, false, i === 1);
        }
      // Победитель уходит цел: ни искр, ни дыма.
      if (l.after === l.before) return;
      const wound = track((out.hit - start) / life);
      spark(wound, out.hit, 0.26);
      for (let j = 0; j < 5; j++) puff(track((out.hit + j * 70 - start) / life), out.hit + j * 70, 0.2, 'dark', 640, 0.16, 0.05);
    });
    sound(start + 780, 'rifles');
    sound(out.hit - 330, 'rifles');
  }

  function march(s: MarchScene) {
    const paths = s.items.filter((g) => g.to || g.from);
    title(0, paths.length ? 'Манёвр' : 'Смена позиций');
    let arrival = 0;
    const seen = new Set<string>();
    paths.forEach((g, i) => {
      const a = g.from && at(g.from);
      const b = g.to && at(g.to);
      const t = start - 140 + Math.min(i * 85, 448);
      const len = a && b ? 480 + Math.min(580, dist(a, b) * 133) : 500;
      arrival = Math.max(arrival, t + len);
      if (!a || !b) {
        // Пришли из тумана или из резерва: путь не показываем, только место.
        if (b)
          cue(t + 240, 865, (c, v) => {
            c.globalAlpha = 1 - v;
            ring(c, b, 0.14 + 0.48 * smooth(v), 0.055, color);
          });
        return;
      }
      out.motions.push({ id: g.id, t, len, dx: b[0] - a[0], dy: b[1] - a[1] });
      const way = `${g.from}-${g.to}`;
      if (seen.has(way)) return;
      seen.add(way);
      for (let k = 0; k < 9; k++) puff(plus(along(a, b, k / 10), rnd(0.25), 0.19 + rnd(0.09)), t + (len * k) / 10, 0.21, 'dust', 530, 0.1, 0.05);
      cue(
        t,
        len + 180,
        (c, v) => {
          c.globalAlpha = Math.min(1, 5 * (1 - v));
          ring(c, plus(along(a, b, smooth((v * (len + 180)) / len)), 0, 0.2), 0.29, 0.033, '#ffefb3');
        },
        1,
      );
    });
    if (paths.length) sound(start - 120, 'move');
    out.hit = Math.max(start + 330, arrival);
    out.end = Math.max(out.end, out.hit + 895);
    for (const l of s.losses) {
      blast(at(l.at), out.hit, 0.53);
      shake(l.at, out.hit);
    }
    if (s.losses.length) sound(out.hit, 'boom');
  }

  function card(s: CardScene) {
    out.hit = start + 427;
    sound(start, 'card');
    s.cells.forEach((key, j) => {
      const p = at(key);
      const t = start + Math.min(j * 84, 290);
      if (s.cardId === 'smoke') for (let i = 0; i < 11; i++) puff(plus(p, rnd(0.85), 0.27 + rnd(0.53)), t + i * 64, 0.62, 'pale', 1770, 0.59);
      else if (s.cardId === 'digIn') blast(p, t, 0.68, 'dust');
      else
        cue(t, 1200, (c, v) => {
          c.globalAlpha = (1 - v) ** 0.65;
          if (s.cardId === 'scouts') {
            // Луч разведки обходит клетку по кругу.
            c.fillStyle = '#80e9ed66';
            c.beginPath();
            c.moveTo(p[0], p[1]);
            c.arc(p[0], p[1], 0.8, TAU * v - 0.82, TAU * v);
            c.closePath();
            c.fill();
          }
          ring(c, p, 0.11 + v * 0.62, 0.055, '#ffe895');
        });
    });
  }

  if (s.type === 'strike' && s.awaiting) {
    out.hit = 530;
    out.end = 1200;
    title(0, 'Ожидает ответа');
  } else if (s.type === 'march') march(s);
  else if (s.type === 'duel') duel(s);
  else if (s.type === 'card') card(s);
  else {
    if (s.kind === 'air') air(s);
    else ground(s);
    // Осколки и залп по площади задели соседние клетки.
    for (const l of s.losses) {
      if (l.at === s.at || l.side === s.side || s.before.units.some((u) => u.id === l.id && isAircraft(s.before, u))) continue;
      blast(at(l.at), out.hit + 64, 0.53);
      shake(l.at, out.hit + 64);
    }
  }
  out.cues.sort((a, b) => a.z - b.z);
  out.sounds.sort((a, b) => a.t - b.t);
  out.titles.sort((a, b) => a.t - b.t);
  out.end = Math.max(out.hit + 1100, out.end);
  return out;
}

/* — Один кадр — */

function paint(c: Ctx, cues: Cue[], time: number) {
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, c.canvas.width, c.canvas.height);
  c.setTransform(PX, 0, 0, PX, MARGIN * PX, MARGIN * PX);
  for (const e of cues) {
    const k = (time - e.t) / e.len;
    if (k < 0 || k > 1) continue;
    c.save();
    e.draw(c, k);
    c.restore();
  }
}

/** Жетоны на карте: переезд рот, отдача и попадания. */
function pose(root: HTMLElement, plan: Cinema, time: number, touched: Set<HTMLElement>) {
  if (time < plan.hit)
    for (const m of plan.motions) {
      if (time < m.t) continue;
      const el = root.querySelector<HTMLElement>(`[data-unit="${CSS.escape(m.id)}"]`);
      if (!el) continue;
      const q = clamp((time - m.t) / m.len);
      const f = smooth(q);
      el.style.transform = `translate(calc(var(--cell) * ${m.dx * f}), calc(var(--cell) * ${m.dy * f})) scale(${1 + 0.115 * Math.sin(q * Math.PI)})`;
      el.style.zIndex = '6';
      touched.add(el);
    }
  for (const p of plan.pulses) {
    const q = (time - p.t) / p.len;
    if (q < 0 || q > 1) continue;
    const el = root.querySelector<HTMLElement>(`[data-key="${CSS.escape(p.at)}"] .tile__units`);
    if (!el) continue;
    const k = Math.sin(Math.PI * q) * (1 - q);
    const [dx, dy] = p.kick ? [p.kick[0] * 14 * k, p.kick[1] * 14 * k] : [Math.sin(q * 20) * 12 * k, Math.cos(q * 22) * 9 * k];
    el.style.transform = `translate(${dx}%, ${dy}%)`;
    touched.add(el);
  }
}

function restore(touched: Set<HTMLElement>) {
  for (const el of touched) {
    el.style.removeProperty('transform');
    el.style.removeProperty('z-index');
  }
  touched.clear();
}

/* — Часы эпизода — */

export interface CinemaOptions {
  scene: Scene | null;
  /** Меняется с каждым показом: тот же эпизод можно сыграть заново. */
  id: string | null;
  flip: boolean;
  quick: boolean;
  running: boolean;
  rate: number;
  onHit: () => void;
  onEnd: () => void;
}

/** Ведёт эпизод и возвращает ссылку для холста внутри карты. */
export function useCinema({ scene, id, flip, quick, running, rate, onHit, onEnd }: CinemaOptions): RefObject<HTMLCanvasElement | null> {
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef({ rate, onHit, onEnd });
  live.current = { rate, onHit, onEnd };
  const clock = useRef({ time: 0, hit: false, done: false, sound: 0, touched: new Set<HTMLElement>() });
  // Эпизод определяется номером показа: само состояние партии внутри него не меняется.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const plan = useMemo(() => (!scene || scene.type === 'summary' ? null : planOf(scene, flip, quick)), [id, flip, quick]);

  useLayoutEffect(() => {
    if (!plan) return;
    const touched = new Set<HTMLElement>();
    clock.current = { time: 0, hit: false, done: false, sound: 0, touched };
    return () => restore(touched);
  }, [plan]);

  useLayoutEffect(() => {
    if (!plan || !running || clock.current.done) return;
    const state = clock.current;
    // Меньше движения — без холста и тряски, но эпизод, цифры и звук идут как обычно.
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let last = performance.now();
    let raf = 0;
    const frame = (now: number) => {
      // После свёрнутой вкладки кадр один и длинный: не перескакиваем через удар.
      state.time += clamp(now - last, 0, 88) * live.current.rate;
      last = now;
      const t = state.time;
      const root = canvas.current?.parentElement;
      const shell = root?.closest('.shell');
      const tick = shell?.querySelector<HTMLElement>('.tick.is-now b');
      if (tick) tick.style.transform = `scaleX(${clamp(t / plan.end)})`;
      const label = shell?.querySelector('.film__phase');
      const text = plan.titles.findLast((x) => x.t <= t)?.text ?? '';
      if (label && label.textContent !== text) label.textContent = text;
      while (state.sound < plan.sounds.length && t >= plan.sounds[state.sound].t) play(plan.sounds[state.sound++].name);
      if (!state.hit && t >= plan.hit) {
        state.hit = true;
        // Сразу, а не к следующему кадру: иначе доехавшие жетоны на миг прыгнут обратно.
        flushSync(live.current.onHit);
      }
      restore(state.touched);
      if (!still && root) {
        const c = canvas.current!.getContext('2d');
        if (c) paint(c, plan.cues, t);
        pose(root, plan, t, state.touched);
      }
      if (t >= plan.end) {
        state.done = true;
        restore(state.touched);
        live.current.onEnd();
        return;
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [plan, running]);

  return canvas;
}
