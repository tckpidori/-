import type { EnemyKind } from './enemies';

export interface Squad {
  /** Секунда раунда, на которой выходит отряд. */
  at: number;
  units: Partial<Record<EnemyKind, number>>;
  label?: string;
}

export interface RoundDef {
  name: string;
  hint: string;
  /** Длительность в секундах. Infinity — пока герой жив. 0 — пока жив капитан. */
  duration: number;
  /** Очки угрозы в секунду в начале и в конце раунда. */
  rate: [number, number];
  /** Веса видов врагов. */
  weights: Partial<Record<EnemyKind, number>>;
  squads?: Squad[];
  captain?: EnemyKind;
  /** Множитель ОЗ и урона врагов. */
  power: number;
}

/** Раунды прототипа повторяют структуру карты: 75 / 75 / 90 секунд и капитан. */
export const ROUNDS: RoundDef[] = [
  {
    name: 'Раунд 1',
    hint: 'Руины Хорала. Стой на месте, чтобы бить',
    duration: 75,
    rate: [1.6, 3.0],
    weights: { cultist: 80, bolter: 14, berserker: 6 },
    power: 1,
  },
  {
    name: 'Раунд 2',
    hint: 'Дети Императора: уходи из красных зон',
    duration: 75,
    rate: [2.8, 4.4],
    weights: { cultist: 62, bolter: 14, berserker: 12, kakophoni: 12 },
    squads: [{ at: 40, units: { berserker: 3 }, label: 'Берсерки!' }],
    power: 1.25,
  },
  {
    name: 'Раунд 3',
    hint: 'Идёт отряд элиты',
    duration: 90,
    rate: [3.6, 5.6],
    weights: { cultist: 55, bolter: 13, berserker: 13, kakophoni: 11, terminator: 8 },
    squads: [
      { at: 30, units: { terminator: 1, bolter: 3 } },
      { at: 60, units: { terminator: 2, berserker: 3 }, label: 'Юстаэрин!' },
    ],
    power: 1.5,
  },
  {
    name: 'Капитан',
    hint: 'Лорд-командор Эйдолон',
    duration: 0,
    rate: [1.8, 2.6],
    weights: { cultist: 75, bolter: 15, kakophoni: 10 },
    captain: 'eidolon',
    power: 1.7,
  },
  {
    name: 'Бесконечный штурм',
    hint: 'Сколько продержишься?',
    duration: Infinity,
    rate: [5, 5],
    weights: { cultist: 50, bolter: 13, berserker: 14, kakophoni: 12, terminator: 11 },
    power: 1.9,
  },
];

/** В бесконечном раунде каждые 30 с угроза и сила врагов растут. */
export const ENDLESS = { rateGrowth: 0.8, powerGrowth: 0.2, step: 30 } as const;

export const ARENA = { width: 3400, height: 2200, wall: 60 } as const;

/** Колонны-руины: укрытие от стрелков. */
export const PILLARS: { x: number; y: number; r: number }[] = [
  { x: 900, y: 620, r: 70 },
  { x: 1700, y: 480, r: 90 },
  { x: 2500, y: 640, r: 70 },
  { x: 1250, y: 1100, r: 60 },
  { x: 2150, y: 1100, r: 60 },
  { x: 900, y: 1580, r: 70 },
  { x: 1700, y: 1720, r: 90 },
  { x: 2500, y: 1560, r: 70 },
  { x: 480, y: 1100, r: 55 },
  { x: 2920, y: 1100, r: 55 },
];

export const MAX_ALIVE = 150;
