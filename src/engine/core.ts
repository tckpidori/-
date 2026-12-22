import { RULES } from '../data/rules';
import { nationalUnit, type NationId } from '../data/nations';
import { keyToCoord, tileAt, type GameMap } from './map';
import type { ScenarioDef } from '../data/scenarios/standard';
import type { FortId, Side, Tile, UnitDef } from './types';

/* Состояние партии и простые запросы к нему. Правила — в game.ts, туман — в vision.ts. */

export interface Unit {
  id: string;
  role: string;
  side: Side;
  /** Клетка, например "D5". */
  at: string;
  hp: number;
  /** Уже действовал в этот ход (движение, атака, выстрел…). */
  acted: boolean;
  /** Двигался в этот ход (артиллерия после движения не стреляет). */
  moved: boolean;
  battered: boolean;
  /** Вскрыт противнику до конца этого хода (номер хода, включительно). */
  revealedUntil: number;
  /** Артиллерия: ход последнего выстрела, ход последней поддержки, перезарядка РСЗО (до хода включительно). */
  firedTurn: number;
  supportedTurn: number;
  reloadUntil: number;
  /** Истребитель: линия патруля (ряд или колонна целиком). */
  patrol?: Patrol | null;
  /** Операция: какая это рота дивизии и где она стояла в начале боя. */
  company?: string;
  home?: string;
  /** Операция: ветераны — +1 к атаке. */
  veteran?: boolean;
}

/** Следы боя на клетке: воронки, пожарище и подбитые машины. */
export interface Scar {
  craters: number;
  burnt: number;
  wrecks: Side[];
}

/** Линия патруля истребителя: весь ряд (index 0 — ряд 1) или вся колонна (index 0 — A). */
export interface Patrol {
  axis: 'row' | 'col';
  index: number;
}

export function onPatrolLine(p: Patrol, key: string): boolean {
  const c = keyToCoord(key);
  return p.axis === 'row' ? c.row === p.index : c.col === p.index;
}

export function patrolName(p: Patrol): string {
  return p.axis === 'row' ? `ряд ${p.index + 1}` : `колонна ${'ABCDEFGH'[p.index]}`;
}

export interface SideState {
  nation: NationId;
  supply: number;
  orders: number;
}

export interface LogEntry {
  text: string;
  /** Раунд, к которому относится запись; 0 — подготовка к бою. В старых сохранениях может не быть. */
  round?: number;
  /** Видно только этой стороне (выкладка и манёвры не раскрываются противнику). */
  only?: Side;
}

export type WeatherId = 'clear' | 'cloudy' | 'rain' | 'fog';

/** Карта в руке или колоде. Карты эшелона бесплатны и после розыгрыша не идут в сброс. */
export interface CardInst {
  uid: string;
  cardId: string;
  free?: boolean;
}

export interface SideCards {
  hand: CardInst[];
  /** Колоды — id карт, верх колоды в конце массива. */
  deck: string[];
  reserve: string[];
  discard: string[];
}

/** Действующие эффекты тактик (номер хода, до которого включительно). */
export interface Effects {
  nightAttack: Record<Side, number>;
  /** Дополнительные приказы «Обходного манёвра» на этот ход (только столбцы A, B, G, H). */
  flankOrders: number;
  /** «Смена огневой позиции»: ход, в который можно сдвинуть одну батарею после выстрела. */
  scoot: { turn: number; side: Side } | null;
  /** Дымовая завеса: клетка → сторона и ход, до которого включительно. */
  smoke: Record<string, { side: Side; until: number }>;
  /** Сколько рот выложено из руки в этот ход. */
  deploys?: number;
}

/** Атака ждёт ответа Обороны: сыграть реакцию или нет. */
export interface PendingAttack {
  action: AttackAction;
}

/**
  Фазы партии: setup — расстановка (сначала Оборона, затем Атакующий),
  prep — артподготовка Атакующего, play — бой, over — партия окончена.
*/
export type Phase = 'setup' | 'prep' | 'play' | 'over';

export interface Winner {
  side: Side;
  reason: string;
}

export interface GameState {
  scenario: string;
  /** Бой операции: сценарий собран на лету и хранится прямо в партии. */
  custom?: ScenarioDef;
  /** Следы боя по клеткам; ведутся, только если поле задано при создании боя. */
  scars?: Record<string, Scar>;
  seed: number;
  /** Текущее состояние генератора случайных чисел. */
  rng: number;
  phase: Phase;
  winner: Winner | null;
  /** Длительность в сутках; null — без лимита. */
  days: number | null;
  weather: WeatherId;
  morale: Record<Side, number>;
  /** Захваты Атакующего за текущие сутки (для «наступление выдыхается»). */
  capturesToday: number;
  cards: Record<Side, SideCards>;
  nextCard: number;
  effects: Effects;
  pending: PendingAttack | null;
  /** Счётчики для симуляции: потери сторон (без макетов) и гибель в котле. */
  stats: { lost: Record<Side, number>; cauldron: number };
  map: GameMap;
  units: Unit[];
  nextUnit: number;
  sides: Record<Side, SideState>;
  /** Раунд с 1: ход Атакующего + ход Обороны. */
  round: number;
  /** Сквозной номер хода с 1 (каждый ход любой стороны). */
  turn: number;
  active: Side;
  airfields: AirfieldState[];
  /** Квадраты, открытые самолётами-разведчиками. */
  recon: ReconSquare[];
  /** Подавленные клетки: клетка → номер хода, до которого включительно действует подавление. */
  suppressed: Record<string, number>;
  log: LogEntry[];
}

export interface AttackAction {
  type: 'attack';
  target: string;
  unitIds: string[];
  /** Занять клетку после победы (по умолчанию да). */
  occupy?: boolean;
}

export interface AirfieldState {
  at: string;
  kind: 'main' | 'city' | 'field';
  capacity: number;
  cityTiles?: string[];
}

export interface ReconSquare {
  side: Side;
  tiles: string[];
  /** До конца этого хода включительно. */
  until: number;
}

export interface SortieAction {
  type: 'sortie';
  /** Ударные самолёты и разведчики одного аэродрома (истребители не летают в налёт — они патрулируют). */
  unitIds: string[];
  target: string;
}

export interface FireAction {
  type: 'fire';
  target: string;
  /** Батареи одной клетки. */
  unitIds: string[];
}

export type Action =
  | { type: 'move'; unitIds: string[]; to: string }
  | FireAction
  | SortieAction
  | { type: 'rebase'; unitIds: string[]; to: string }
  /** Истребитель встаёт на патруль над рядом или колонной. Приказов не стоит. */
  | { type: 'patrol'; unitId: string; axis: 'row' | 'col'; index: number }
  | { type: 'deploy'; uid: string; at: string }
  | AttackAction
  /** Тактика из руки; target — клетка для дыма и «Окопаться». */
  | { type: 'play'; uid: string; target?: string }
  /** Ответ Обороны на атаку: реакция из руки или null. */
  | { type: 'react'; uid: string | null }
  /** «Смена огневой позиции»: батарея после выстрела сдвигается на 1. */
  | { type: 'scoot'; unitId: string; to: string }
  | { type: 'discard'; uid: string }
  /** Инженерный приказ сапёров (8): задача и клетка — своя или соседняя. */
  | { type: 'engineer'; unitId: string; task: EngineerTask; at: string }
  /* Подготовка к бою. */
  | { type: 'relocate'; unitId: string; to: string }
  | { type: 'fortify'; at: string; fort: FortId }
  | { type: 'unfortify'; at: string; fort: FortId }
  | { type: 'autoSetup' }
  | { type: 'ready' }
  | { type: 'endTurn' };

export type EngineerTask = 'trench' | 'mines' | 'clear' | 'blowBridge' | 'pontoon' | 'repair' | 'fieldAirfield';

export const SIDE_NAMES: Record<Side, string> = { attacker: 'Атакующий', defender: 'Оборона' };

export function enemyOf(side: Side): Side {
  return side === 'attacker' ? 'defender' : 'attacker';
}

export function unitDef(state: Pick<GameState, 'sides'>, unit: Pick<Unit, 'side' | 'role'>): UnitDef & { title: string } {
  return nationalUnit(state.sides[unit.side].nation, unit.role);
}

export function unitsAt<U extends { at: string }>(state: { units: U[] }, key: string): U[] {
  return state.units.filter((u) => u.at === key);
}

export function tileOf(state: Pick<GameState, 'map'>, key: string): Tile {
  return tileAt(state.map, keyToCoord(key));
}

/** Время: сутки с 1, часть суток 0 — утро, 1 — день, 2 — ночь. */
export function timeOf(state: Pick<GameState, 'round'>): { day: number; part: number } {
  return { day: Math.floor((state.round - 1) / RULES.roundsPerDay) + 1, part: (state.round - 1) % RULES.roundsPerDay };
}

export function isNight(state: Pick<GameState, 'round'>): boolean {
  return timeOf(state).part === 2;
}

/** Штраф к урону авиаудара: ночь −1, дождь −1. Летать можно всегда. */
export function airPenalty(state: Pick<GameState, 'round' | 'weather'>): number {
  return (isNight(state) ? 1 : 0) + (state.weather === 'rain' ? 1 : 0);
}

/** Клетка под дымовой завесой стороны. */
export function isSmoked(state: Pick<GameState, 'effects' | 'turn'>, key: string): boolean {
  const s = state.effects.smoke[key];
  return !!s && s.until >= state.turn;
}

/** Столбцы «Обходного манёвра». */
export function isFlankTile(key: string): boolean {
  return 'ABGH'.includes(key[0]);
}

/** Номер следующего хода стороны (включительно — до его конца). */
export function nextTurnOf(state: Pick<GameState, 'turn' | 'active'>, side: Side): number {
  return side === state.active ? state.turn + 2 : state.turn + 1;
}

export function isSuppressed(state: Pick<GameState, 'suppressed' | 'turn'>, key: string): boolean {
  return (state.suppressed[key] ?? 0) >= state.turn;
}

export function isRevealed(state: Pick<GameState, 'turn'>, unit: Pick<Unit, 'revealedUntil'>): boolean {
  return unit.revealedUntil >= state.turn;
}

/** Оборона роты: каждая потерянная единица прочности — −1 (потрёпанная рота держится хуже). */
export function unitDefense(state: Pick<GameState, 'sides'>, unit: Pick<Unit, 'side' | 'role'> & { hp?: number | null }): number {
  const def = unitDef(state, unit);
  const lost = unit.hp == null ? 0 : Math.max(0, def.hp - unit.hp);
  return Math.max(0, def.defense - lost * RULES.combat.wounded);
}

/** Танки давят пехоту: бонус к атаке за каждую машину, если на клетке нет ПТ-пушек и техники и это не город. */
export function overrunBonus(
  state: Pick<GameState, 'sides'>,
  attackers: Pick<Unit, 'side' | 'role'>[],
  defenders: Pick<Unit, 'side' | 'role'>[],
  target: Pick<Tile, 'terrain'>,
): number {
  if (target.terrain === 'city' || target.terrain === 'ruins') return 0;
  const stops = defenders.some((d) => {
    const def = unitDef(state, d);
    return def.kind === 'vehicle' || !!def.traits?.includes('antitank');
  });
  if (stops) return 0;
  return attackers.filter((u) => unitDef(state, u).kind === 'vehicle').length * RULES.combat.overrun;
}

export type Angle = 'front' | 'flank' | 'rear';

/**
  Откуда бьют по клетке стороны defenderSide. Оборона стоит на севере и смотрит на юг, Атакующий — наоборот:
  в лоб — со стороны своих тылов, с фланга — сбоку (тот же ряд), с тыла — со стороны тылов защитника.
*/
export function attackAngle(defenderSide: Side, from: string, target: string): Angle {
  const f = keyToCoord(from);
  const t = keyToCoord(target);
  if (f.row === t.row) return 'flank';
  const fromSouth = f.row < t.row;
  return (defenderSide === 'defender') === fromSouth ? 'front' : 'rear';
}

export interface AngleBonus {
  flank: number;
  rear: number;
  /** Сколько добавить к атаке. */
  attack: number;
  /** Сколько добавить к обороне (удар только в лоб). */
  defense: number;
}

/** Бонусы за направление удара: sources — клетка каждой атакующей роты. */
export function angleBonus(defenderSide: Side, sources: string[], target: string): AngleBonus {
  const angles = sources.map((from) => attackAngle(defenderSide, from, target));
  const flank = angles.filter((a) => a === 'flank').length;
  const rear = angles.filter((a) => a === 'rear').length;
  return {
    flank,
    rear,
    attack: flank * RULES.combat.flank + rear * RULES.combat.rear,
    defense: sources.length > 0 && flank + rear === 0 ? RULES.combat.frontal : 0,
  };
}
