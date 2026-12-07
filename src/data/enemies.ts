/** Враги карты «Истваан III». Каждый вид проверяет своё умение игрока. */

export type EnemyKind = 'cultist' | 'bolter' | 'berserker' | 'kakophoni' | 'terminator' | 'eidolon';

export interface EnemyDef {
  kind: EnemyKind;
  name: string;
  /** Роль из раздела «Роли врагов» документа. */
  role: string;
  hp: number;
  armor: number;
  speed: number;
  radius: number;
  xp: number;
  /** Сколько «очков угрозы» стоит враг при наборе волны. */
  cost: number;
  /** Сопротивление варпу, доля. */
  warpRes: number;
  /** Элита: по ней работает Ауспик. */
  elite?: boolean;
  /** Капитаны не боятся и хуже замедляются. */
  boss?: boolean;
}

export const ENEMIES: Record<EnemyKind, EnemyDef> = {
  cultist: {
    kind: 'cultist', name: 'Культист', role: 'Толпа',
    hp: 55, armor: 0, speed: 165, radius: 15, xp: 4, cost: 1, warpRes: 0,
  },
  bolter: {
    kind: 'bolter', name: 'Легионер Сынов Хоруса', role: 'Стрелок',
    hp: 110, armor: 4, speed: 120, radius: 19, xp: 8, cost: 2.5, warpRes: 0.1,
  },
  berserker: {
    kind: 'berserker', name: 'Берсерк Пожирателей Миров', role: 'Рывковый',
    hp: 150, armor: 3, speed: 150, radius: 20, xp: 10, cost: 3, warpRes: 0.1,
  },
  kakophoni: {
    kind: 'kakophoni', name: 'Какофон Детей Императора', role: 'Звуковой конус',
    hp: 130, armor: 3, speed: 110, radius: 19, xp: 11, cost: 3.5, warpRes: 0.25,
  },
  terminator: {
    kind: 'terminator', name: 'Юстаэринец', role: 'Тяжёлый',
    hp: 620, armor: 14, speed: 78, radius: 28, xp: 26, cost: 8, warpRes: 0.3, elite: true,
  },
  eidolon: {
    kind: 'eidolon', name: 'Лорд-командор Эйдолон', role: 'Капитан',
    hp: 2600, armor: 8, speed: 125, radius: 36, xp: 220, cost: 0, warpRes: 0.25, elite: true, boss: true,
  },
};

/** Числа атак врагов. */
export const ATK = {
  cultist: { dmg: 15, range: 14, every: 1.25 },
  bolter: { dmg: 18, keepMin: 230, keepMax: 400, aim: 0.55, shots: 3, gap: 0.14, every: 2.8, speed: 430 },
  berserker: { touch: 18, dashDmg: 50, trigger: 320, windup: 0.6, dashSpeed: 620, dashTime: 0.55, rest: 0.9, every: 3.2 },
  kakophoni: { dmg: 65, range: 330, half: Math.PI / 6, windup: 0.85, every: 3.6, keep: 260 },
  terminator: { dmg: 120, radius: 135, windup: 0.95, every: 2.4, trigger: 95 },
  eidolon: {
    swingDmg: 90, swingRadius: 120, swingWindup: 0.55,
    screamDmg: 85, screamRange: 470, screamHalf: Math.PI / 4, screamWindup: 0.95, screamPush: 520,
    dashDmg: 130, dashLen: 640, dashWidth: 46, dashWindup: 0.85, dashSpeed: 1000,
    slamDmg: 110, slamRadius: 160, slamWindup: 0.4,
    pause: 1.8,
  },
} as const;
