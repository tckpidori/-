import { RULES } from '../data/rules';
import { nationalUnit, type NationId } from '../data/nations';
import { keyToCoord, tileAt, type GameMap } from './map';
import type { Side, Tile, UnitDef } from './types';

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
}

export interface SideState {
  nation: NationId;
  supply: number;
  orders: number;
}

export interface LogEntry {
  text: string;
  /** Видно только этой стороне (выкладка и манёвры не раскрываются противнику). */
  only?: Side;
}

export interface GameState {
  scenario: string;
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
  /** Самолёты одного аэродрома: ударные и истребители сопровождения. */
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
  | { type: 'deploy'; role: string; at: string }
  | AttackAction
  | { type: 'endTurn' };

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

