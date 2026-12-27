import type { AirfieldDef, FortId, Side } from '../../engine/types';

export interface ScenarioDef {
  id: string;
  name: string;
  /** Ряды сверху вниз: ряд 8 → ряд 1. Символы через пробел, `*` — ключевая точка. */
  terrain: string[];
  /** Владельцы, ряды сверху вниз. A — Атакующий, D — Оборона, - — никто. */
  owners: string[];
  airfields: (AirfieldDef & { owner: Side })[];
  days: number;
  income: Record<Side, number>;
  startSupply: Record<Side, number>;
  startForces: Record<Side, { ground: Record<string, number>; air: Record<string, Record<string, number>> }>;
  /** Стартовая расстановка наземных сил: клетка → роли. Должна совпадать со startForces. */
  startLayout: Record<Side, Record<string, string[]>>;
  /** Стартовые укрепления Обороны по умолчанию (12 очков) — для авто-расстановки; остаток бот достраивает сам. */
  fortifications: Record<string, FortId[]>;
  echelons: { day: number; side: Side; units: Record<string, number> }[];
  /** Цель Атакующего (10.2): держать cityNeed клеток города и хотя бы одну высоту. */
  objectives: { city: string[]; cityNeed: number; heights: string[] };
  /* — Ниже — только для боёв операции; в обычных сценариях не заданы. — */
  /** Стартовый боевой дух сторон (по умолчанию — RULES.startMorale). */
  morale?: Record<Side, number>;
  /** Сколько потерянных рот стоят 1 боевого духа, можно по сторонам (по умолчанию — RULES.unitsPerMoralePoint). */
  unitsPerMoralePoint?: number | Record<Side, number>;
  /** Очки укреплений Обороны (по умолчанию — RULES.fortificationPoints). */
  fortPoints?: number;
  /** Сколько карт в ход (по умолчанию — RULES.drawPerTurn). */
  draw?: number;
  /** Свои колоды сторон: тактики и роты резерва. */
  decks?: Record<Side, Record<string, number>>;
}

export const STANDARD: ScenarioDef = {
  id: 'standard',
  name: 'Стандартный',
  terrain: [
    'Л П Ж Ш П А Л П', // 8
    'Д Л П К П Л Д Б', // 7
    'П В* Л Г* Г* Аг К Л', // 6
    'Б П Д Г* Г* П В* П', // 5
    'Р М Р Р Р Р М Р', // 4
    'Б Л П Д П Л Д П', // 3
    'Л П К П Л К Б Д', // 2
    'П Ж П Ш А Л П Л', // 1
  ],
  owners: [
    'DDDDDDDD', // 8
    'DDDDDDDD', // 7
    'DDDDDDDD', // 6
    'DDDDDDDD', // 5
    '-D----D-', // 4
    'DDAAADDD', // 3
    'AAAAAAAA', // 2
    'AAAAAAAA', // 1
  ],
  airfields: [
    { at: 'E1', kind: 'main', capacity: 4, owner: 'attacker' },
    { at: 'F8', kind: 'main', capacity: 3, owner: 'defender' },
    { at: 'F6', kind: 'city', capacity: 2, owner: 'defender', cityTiles: ['D5', 'E5', 'D6', 'E6'] },
  ],
  days: 15,
  income: { attacker: 7, defender: 3 },
  startSupply: { attacker: 6, defender: 4 },
  startForces: {
    attacker: {
      ground: { rifle: 4, assault: 2, sapper: 2, recon: 1, mediumtank: 2, lighttank: 1, mortar: 2, divgun: 1 },
      air: { E1: { fighter: 2, attackplane: 1 } },
    },
    defender: {
      ground: { rifle: 7, atgun: 2, aagun: 1, sapper: 1, recon: 1, mediumtank: 1, mortar: 1, divgun: 2 },
      air: { F8: { fighter: 1 }, F6: { attackplane: 1 } },
    },
  },
  startLayout: {
    attacker: {
      C3: ['rifle', 'assault', 'mediumtank'],
      D3: ['rifle', 'sapper'],
      E3: ['assault', 'mediumtank', 'recon'],
      B2: ['rifle', 'lighttank'],
      F2: ['rifle', 'sapper'],
      C2: ['mortar', 'mortar'],
      D2: ['divgun'],
    },
    defender: {
      B4: ['rifle'],
      G4: ['rifle'],
      B3: ['rifle', 'atgun'],
      F3: ['rifle', 'recon'],
      G3: ['rifle', 'sapper'],
      B5: ['mortar'],
      C5: ['rifle', 'atgun'],
      D5: ['rifle', 'mediumtank'],
      E5: ['aagun'],
      E6: ['divgun'],
      G5: ['divgun'],
    },
  },
  // 12 очков: окопы 4 × 1, ДОТ 3, мины 2 × 2, заграждение 1
  fortifications: {
    B3: ['trench'],
    C5: ['trench'],
    F3: ['trench'],
    G3: ['trench'],
    D5: ['bunker'],
    A3: ['mines'],
    H3: ['mines'],
    B5: ['obstacle'],
  },
  echelons: [
    { day: 4, side: 'attacker', units: { mediumtank: 2, howitzer: 1, rifle: 2 } },
    { day: 6, side: 'defender', units: { mediumtank: 1, rifle: 2, atgun: 1, attackplane: 1 } },
    { day: 9, side: 'attacker', units: { bomber: 2, assault: 2, heavytank: 1 } },
    { day: 11, side: 'defender', units: { rifle: 3, divgun: 1, heavytank: 1, fighter: 1 } },
  ],
  objectives: { city: ['D5', 'E5', 'D6', 'E6'], cityNeed: 3, heights: ['B6', 'G5'] },
};

/** Та же местность без реки: вместо неё поля, лес и две деревни на месте мостов. Фронт открыт по всей ширине. */
export const OPEN: ScenarioDef = {
  ...STANDARD,
  id: 'open',
  name: 'Открытая местность',
  terrain: STANDARD.terrain.map((row, i) => (i === 4 ? 'П Д Л П П Л Д П' : row)),
  owners: STANDARD.owners.map((row, i) => (i === 4 ? 'DDDDDDDD' : row)),
};

export const SCENARIOS: Record<string, ScenarioDef> = { standard: STANDARD, open: OPEN };
