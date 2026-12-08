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
  /** Реквизиции за раунд. */
  reward: number;
}

/**
 * Раунды прототипа повторяют структуру карты: 75 / 75 / 90 секунд и капитан.
 * Карта пока одна, поэтому наград втрое больше, чем будет в полном забеге.
 */
export const ROUNDS: RoundDef[] = [
  {
    name: 'Раунд 1',
    hint: 'Руины Хорала. Стой на месте, чтобы бить',
    duration: 75,
    rate: [1.6, 3.0],
    weights: { cultist: 80, bolter: 14, berserker: 6 },
    power: 1,
    reward: 150,
  },
  {
    name: 'Раунд 2',
    hint: 'Дети Императора: уходи из красных зон',
    duration: 75,
    rate: [2.8, 4.4],
    weights: { cultist: 60, bolter: 13, berserker: 11, kakophoni: 11, bomber: 5 },
    squads: [{ at: 40, units: { berserker: 3 }, label: 'Берсерки!' }],
    power: 1.25,
    reward: 175,
  },
  {
    name: 'Раунд 3',
    hint: 'Идёт отряд элиты',
    duration: 90,
    rate: [3.6, 5.6],
    weights: { cultist: 50, bolter: 12, berserker: 12, kakophoni: 10, terminator: 8, bomber: 4, horror: 4 },
    squads: [
      { at: 30, units: { terminator: 1, bolter: 3 } },
      { at: 60, units: { terminator: 2, berserker: 3 }, label: 'Юстаэрин!' },
    ],
    power: 1.5,
    reward: 200,
  },
  {
    name: 'Капитан',
    hint: 'Лорд-командор Эйдолон',
    duration: 0,
    rate: [1.8, 2.6],
    weights: { cultist: 75, bolter: 15, kakophoni: 10 },
    captain: 'eidolon',
    power: 1.7,
    reward: 300,
  },
];

/** Капитаны штурмов по кругу. */
const CAPTAIN_CYCLE: { kind: EnemyKind; hint: string }[] = [
  { kind: 'lucius', hint: 'Люций, мечник Детей Императора' },
  { kind: 'alpharius', hint: 'Оперативник Альфа-Легиона. Он дерётся как ты' },
  { kind: 'eidolon', hint: 'Эйдолон вернулся' },
];

/** После капитана идут штурмы: каждый сильнее прошлого, между ними лагерь. Каждый четвёртый — новый капитан. */
export function roundDef(index: number): RoundDef {
  if (index < ROUNDS.length) return ROUNDS[index];
  const k = index - ROUNDS.length;
  const power = 1.9 + k * 0.3;
  if ((k + 1) % 4 === 0) {
    const who = CAPTAIN_CYCLE[((k + 1) / 4 - 1) % CAPTAIN_CYCLE.length];
    return {
      name: 'Капитан',
      hint: who.hint,
      duration: 0,
      rate: [2.2 + k * 0.2, 3 + k * 0.2],
      weights: { cultist: 70, bolter: 15, kakophoni: 15 },
      captain: who.kind,
      power,
      reward: 300 + k * 25,
    };
  }
  return {
    name: `Штурм ${k + 1 - Math.floor((k + 1) / 4)}`,
    hint: 'Враг давит всё сильнее',
    duration: 75,
    rate: [4.6 + k * 0.8, 6 + k * 0.9],
    weights: { cultist: 44, bolter: 12, berserker: 12, kakophoni: 10, terminator: 10, bomber: 5, horror: 4, apostle: 3 },
    squads: [
      { at: 20, units: { bomber: 3 + Math.floor(k / 2) }, label: 'Смертники!' },
      { at: 35, units: { terminator: 1 + Math.floor(k / 2), berserker: 2 + k, apostle: 1 }, label: 'Элита!' },
    ],
    power,
    reward: 150 + k * 25,
  };
}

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
