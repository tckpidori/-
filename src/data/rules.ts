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
    /** ПТ-пушка против атаки с техникой (в ТЗ +3; +2 — после жалобы «танки слабые», см. DECISIONS). */
    antitank: 2,
    /** Поддержка батарей в одном бою — не больше стольких очков с каждой стороны. */
    supportCap: 3,
    /** Батареи сами поддерживают только атаку; оборону — лишь по карте «Заградительный огонь». */
    defenseSupport: false,
    /** Танки давят пехоту: + столько к атаке каждой машины, если на клетке нет ПТ-пушек и техники (не в городе). */
    overrun: 2,
    /** Подавленная огнём или налётом клетка: оборона ниже на столько (артиллерия готовит штурм). */
    suppressed: 2,
    /** Роты с подавленной клетки атакуют с таким штрафом каждая. */
    pinned: 1,
    /** Потрёпанная рота: −столько к обороне за каждую потерянную прочность. */
    wounded: 1,
    /** Отбитая атака: атакующие теряют 1 HP на каждые столько рот. */
    repelledPer: 2,
  },
  /** Огонь батарей и авиаудары не очищают клетку: последняя рота на ней остаётся хотя бы с 1 HP — добивает только штурм. */
  fireKeepsLast: true,
  /** Сколько рот можно выложить из руки за ход (эшелон не в счёт). */
  deployPerTurn: { attacker: 1, defender: 2 } as Record<'attacker' | 'defender', number>,
  observation: {
    base: 2,
    night: 1,
    fog: 1,
    heightBonus: 1,
    reconBonus: 1,
  },
  /** Сапёры (8, 7.6): шаги стройки по 1 инженерному приказу. */
  engineer: {
    pontoonSteps: 2,
    fieldAirfieldSteps: 2,
    fieldAirfieldCost: 4,
    fieldAirfieldCapacity: 2,
  },
  /** Батарея после выстрела пропускает столько своих ходов (реактивная — на 1 больше). Артподготовка не в счёт. */
  fireReload: 1,
  /** Очки укреплений Обороны (в ТЗ 5 — 12; 14 — после появления сапёров, см. DECISIONS). */
  fortificationPoints: 14,
  fortificationCost: { trench: 1, mines: 2, bunker: 3, obstacle: 1 },
  weather: [
    { id: 'clear', name: 'Ясно', chance: 0.4 },
    { id: 'cloudy', name: 'Облачно', chance: 0.25 },
    { id: 'rain', name: 'Дождь', chance: 0.2 },
    { id: 'fog', name: 'Туман', chance: 0.15 },
  ],
} as const;

export const PHASE_NAMES = ['Утро', 'День', 'Ночь'] as const;
