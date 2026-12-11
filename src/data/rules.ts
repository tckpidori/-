/** Общие константы правил (раздел 11.3). Баланс крутить здесь. */
export const RULES = {
  baseOrders: 4,
  ordersPerCommandPost: 1,
  handLimit: 8,
  startHand: 5,
  drawPerTurn: 2,
  supplyCap: 15,
  startMorale: 40,
  /** Сколько потерянных юнитов стоят 1 боевого духа (в ТЗ 10.1 — 1; 2 — по итогам симуляции, см. DECISIONS). */
  unitsPerMoralePoint: 2,
  roundsPerDay: 3,
  /** Пороги исхода наземного боя по разнице атака − оборона. */
  combat: {
    routedAttackAt: -3, // ≤ −3: атака разбита
    rout: 3, // ≥ 3: разгром обороны
  },
  observation: {
    base: 2,
    night: 1,
    fog: 1,
    heightBonus: 1,
    reconBonus: 1,
  },
  fortificationPoints: 12,
  fortificationCost: { trench: 1, mines: 2, bunker: 3, obstacle: 1 },
  weather: [
    { id: 'clear', name: 'Ясно', chance: 0.4 },
    { id: 'cloudy', name: 'Облачно', chance: 0.25 },
    { id: 'rain', name: 'Дождь', chance: 0.2 },
    { id: 'fog', name: 'Туман', chance: 0.15 },
  ],
} as const;

export const PHASE_NAMES = ['Утро', 'День', 'Ночь'] as const;
