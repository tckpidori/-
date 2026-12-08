/** Враги карты «Истваан III». Каждый вид проверяет своё умение игрока. */

export type EnemyKind =
  | 'cultist' | 'bolter' | 'berserker' | 'kakophoni' | 'terminator' | 'eidolon' | 'lucius'
  | 'bomber' | 'horror' | 'horror_mid' | 'horror_small' | 'apostle' | 'alpharius' | 'decoy';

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
  /** Чья картинка рисуется, если своей нет. hero — картинка героя игрока. */
  art?: string;
  /** Оттенок картинки. */
  tint?: number;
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
    hp: 3400, armor: 8, speed: 125, radius: 36, xp: 220, cost: 0, warpRes: 0.25, elite: true, boss: true,
  },
  lucius: {
    kind: 'lucius', name: 'Люций, мечник Детей Императора', role: 'Капитан',
    hp: 3000, armor: 6, speed: 150, radius: 30, xp: 260, cost: 0, warpRes: 0.2, elite: true, boss: true,
  },
  // ── по мотивам «Балагана безумия»: смертник, делящаяся тварь, жрец с аурой, капитан-двойник
  bomber: {
    kind: 'bomber', name: 'Смертник с мелта-зарядом', role: 'Взрывается',
    hp: 70, armor: 0, speed: 215, radius: 17, xp: 7, cost: 2.5, warpRes: 0, art: 'cultist', tint: 0xffb060,
  },
  horror: {
    kind: 'horror', name: 'Отродье варпа', role: 'Делится надвое',
    hp: 260, armor: 0, speed: 95, radius: 27, xp: 8, cost: 5, warpRes: 0.4, art: 'psyorb', tint: 0xff6ad0,
  },
  horror_mid: {
    kind: 'horror_mid', name: 'Отродье варпа', role: 'Делится надвое',
    hp: 110, armor: 0, speed: 125, radius: 19, xp: 4, cost: 0, warpRes: 0.4, art: 'psyorb', tint: 0xff6ad0,
  },
  horror_small: {
    kind: 'horror_small', name: 'Осколок отродья', role: 'Толпа',
    hp: 40, armor: 0, speed: 170, radius: 13, xp: 2, cost: 0, warpRes: 0.4, art: 'psyorb', tint: 0xff6ad0,
  },
  apostle: {
    kind: 'apostle', name: 'Тёмный апостол', role: 'Ускоряет своих',
    hp: 190, armor: 3, speed: 115, radius: 20, xp: 14, cost: 4.5, warpRes: 0.35, art: 'kakophoni', tint: 0xff7070,
  },
  alpharius: {
    kind: 'alpharius', name: 'Оперативник Альфа-Легиона', role: 'Капитан',
    hp: 3200, armor: 6, speed: 145, radius: 30, xp: 280, cost: 0, warpRes: 0.25, elite: true, boss: true, art: 'hero', tint: 0x66e0d0,
  },
  decoy: {
    kind: 'decoy', name: 'Голова Гидры', role: 'Двойник',
    hp: 260, armor: 2, speed: 150, radius: 28, xp: 12, cost: 0, warpRes: 0.25, art: 'hero', tint: 0x66e0d0,
  },
};

/** Числа атак врагов. */
export const ATK = {
  cultist: { dmg: 15, range: 14, every: 1.25 },
  bolter: { dmg: 18, keepMin: 230, keepMax: 400, aim: 0.55, shots: 3, gap: 0.14, every: 2.8, speed: 430 },
  berserker: { touch: 18, dashDmg: 50, trigger: 320, windup: 0.6, dashSpeed: 620, dashTime: 0.55, rest: 0.9, every: 3.2 },
  kakophoni: { dmg: 65, range: 330, half: Math.PI / 6, windup: 0.85, every: 3.6, keep: 260 },
  terminator: {
    dmg: 140, radius: 135, windup: 0.95, every: 2.4, trigger: 95,
    // Комби-болтер: очередь, если герой держится на расстоянии.
    gunDmg: 13, gunShots: 4, gunGap: 0.12, gunEvery: 4.5, gunMin: 190, gunMax: 540, gunSpeed: 460, gunAim: 0.45,
  },
  eidolon: {
    swingDmg: 120, swingRadius: 125, swingWindup: 0.55,
    screamDmg: 110, screamRange: 480, screamHalf: Math.PI / 4, screamWindup: 0.9, screamPush: 520,
    dashDmg: 165, dashLen: 660, dashWidth: 46, dashWindup: 0.8, dashSpeed: 1050,
    slamDmg: 140, slamRadius: 170, slamWindup: 0.4,
    // Соник-залп: круги один за другим падают туда, где стоит герой.
    barrageDmg: 95, barrageRadius: 115, barrageFuse: 0.85, barrageGap: 0.38, barrageCount: 4,
    // Какофония: кольцо звуковых снарядов во все стороны.
    novaDmg: 42, novaShots: 14, novaSpeed: 330, novaWindup: 0.7,
    pause: 1.6, ragePause: 1.05, rageAt: 0.5,
  },
  lucius: {
    // Серия выпадов: каждый заново наводится на героя.
    lungeDmg: 85, lungeLen: 440, lungeWidth: 36, lungeWindup: 0.42, lungeSpeed: 1500, lungeCount: 3,
    // Кнут подтягивает героя, следом идёт «Танец клинков».
    whipDmg: 70, whipRange: 400, whipHalf: 0.5, whipWindup: 0.65, whipPull: 620,
    danceDmg: 100, danceRadius: 175, danceWindup: 0.55, dance2Dmg: 80, dance2Radius: 290, dance2Windup: 0.6,
    // Стойка: почти не получает урона, а на первый удар отвечает.
    guardTime: 1.6, guardCut: 0.8, guardEvery: 9, riposteDmg: 110, riposteRadius: 150, riposteWindup: 0.32,
    pause: 1.2, ragePause: 0.8, rageAt: 0.4,
  },
  // Смертник: добегает, замирает и взрывается. Взрыв бьёт и своих.
  bomber: { dmg: 70, radius: 135, windup: 0.75, trigger: 70, deathDmg: 140, deathRadius: 120 },
  horror: { dmg: 26, range: 14, every: 1.3 },
  horror_mid: { dmg: 16, range: 12, every: 1.2 },
  horror_small: { dmg: 9, range: 10, every: 1.1 },
  // Апостол: аура ускоряет соседей, литания падает кругом под героя.
  apostle: { aura: 260, haste: 1.35, keep: 320, dmg: 55, radius: 105, fuse: 0.95, every: 4.2, range: 620 },
  // Двойник повторяет приёмы героев: рывок, удар конусом, круговой удар, залп.
  alpharius: {
    spinDmg: 105, spinRadius: 150, spinWindup: 0.5,
    coneDmg: 120, coneRange: 330, coneHalf: 0.75, coneWindup: 0.7, conePush: 420,
    dashDmg: 135, dashLen: 560, dashWidth: 42, dashWindup: 0.6, dashSpeed: 1250,
    volleyDmg: 30, volleyShots: 7, volleySpread: 0.9, volleySpeed: 420, volleyWindup: 0.55,
    // Гидра: пока живы двойники, настоящий почти не получает урона.
    decoys: 2, decoyGuard: 0.6, decoyDmg: 45, decoyRadius: 120, decoyWindup: 0.7, decoyEvery: 2.6,
    pause: 1.3, ragePause: 0.85, rageAt: 0.4,
  },
} as const;
