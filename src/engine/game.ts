import { RULES } from '../data/rules';
import { STANDARD, type ScenarioDef } from '../data/scenarios/standard';
import { TERRAIN } from '../data/terrain';
import { nationalUnit, type NationId } from '../data/nations';
import { coordToKey, keyToCoord, neighbors, parseScenarioMap, tileAt, type GameMap } from './map';
import { rearRow, suppliedTiles } from './supply';
import type { Side, Tile, UnitDef } from './types';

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
}

export interface SideState {
  nation: NationId;
  supply: number;
  orders: number;
}

export interface GameState {
  scenario: string;
  map: GameMap;
  units: Unit[];
  nextUnit: number;
  sides: Record<Side, SideState>;
  /** Раунд с 1: ход Атакующего + ход Обороны. */
  round: number;
  active: Side;
  log: string[];
}

export type Action =
  | { type: 'move'; unitIds: string[]; to: string }
  | { type: 'deploy'; role: string; at: string }
  | { type: 'endTurn' };

export const SIDE_NAMES: Record<Side, string> = { attacker: 'Атакующий', defender: 'Оборона' };

export function enemyOf(side: Side): Side {
  return side === 'attacker' ? 'defender' : 'attacker';
}

export function unitDef(state: GameState, unit: Pick<Unit, 'side' | 'role'>): UnitDef & { title: string } {
  return nationalUnit(state.sides[unit.side].nation, unit.role);
}

export function unitsAt(state: GameState, key: string): Unit[] {
  return state.units.filter((u) => u.at === key);
}

/** Время: сутки с 1, часть суток 0 — утро, 1 — день, 2 — ночь. */
export function timeOf(state: Pick<GameState, 'round'>): { day: number; part: number } {
  return { day: Math.floor((state.round - 1) / RULES.roundsPerDay) + 1, part: (state.round - 1) % RULES.roundsPerDay };
}

export function ordersFor(state: GameState, side: Side): number {
  const supplied = suppliedTiles(state.map, side);
  const posts = state.map.tiles.filter(
    (t) => t.owner === side && t.terrain === 'command' && supplied.has(coordToKey(t.coord)),
  ).length;
  return RULES.baseOrders + posts * RULES.ordersPerCommandPost;
}

export function incomeFor(state: GameState, side: Side, scenario: ScenarioDef = STANDARD): number {
  const supplied = suppliedTiles(state.map, side);
  let income = scenario.income[side];
  for (const t of state.map.tiles) {
    if (t.owner === side && supplied.has(coordToKey(t.coord))) income += TERRAIN[t.terrain].income;
  }
  return income;
}

export interface NewGameOptions {
  scenario?: ScenarioDef;
  nations?: Record<Side, NationId>;
}

export function newGame(options: NewGameOptions = {}): GameState {
  const scenario = options.scenario ?? STANDARD;
  const nations = options.nations ?? { attacker: 'su', defender: 'de' };
  const state: GameState = {
    scenario: scenario.id,
    map: parseScenarioMap(scenario),
    units: [],
    nextUnit: 1,
    sides: {
      attacker: { nation: nations.attacker, supply: scenario.startSupply.attacker, orders: 0 },
      defender: { nation: nations.defender, supply: scenario.startSupply.defender, orders: 0 },
    },
    round: 1,
    active: 'attacker',
    log: [],
  };
  for (const side of ['attacker', 'defender'] as Side[]) {
    for (const [at, roles] of Object.entries(scenario.startLayout[side])) {
      for (const role of roles) addUnit(state, side, role, at, false);
    }
  }
  startTurn(state, scenario);
  return state;
}

function addUnit(state: GameState, side: Side, role: string, at: string, acted: boolean): Unit {
  const def = nationalUnit(state.sides[side].nation, role);
  const unit: Unit = { id: `u${state.nextUnit++}`, role, side, at, hp: def.hp, acted, moved: false, battered: false };
  state.units.push(unit);
  return unit;
}

function startTurn(state: GameState, scenario: ScenarioDef = STANDARD) {
  const side = state.active;
  for (const u of state.units) {
    if (u.side === side) {
      u.acted = false;
      u.moved = false;
    }
  }
  const s = state.sides[side];
  const income = incomeFor(state, side, scenario);
  s.supply = Math.min(RULES.supplyCap, s.supply + income);
  s.orders = ordersFor(state, side);
  const { day, part } = timeOf(state);
  const parts = ['утро', 'день', 'ночь'];
  state.log.push(`Сутки ${day}, ${parts[part]}. Ходит ${SIDE_NAMES[side]}: +${income} ⛽, приказов ${s.orders}.`);
}

/* — Правила местности для группы — */

function hasKind(state: GameState, units: Unit[], kind: UnitDef['kind']): boolean {
  return units.some((u) => unitDef(state, u).kind === kind);
}

/** Может ли группа войти на клетку (без учёта владельца и вместимости). */
function canEnterTerrain(state: GameState, group: Unit[], tile: Tile): boolean {
  const def = TERRAIN[tile.terrain];
  if (def.capacity === 0) return false;
  if (!hasKind(state, group, 'vehicle')) return true;
  if (def.vehicleAccess === 'no') return false;
  if (def.vehicleAccess === 'withInfantry') {
    const key = coordToKey(tile.coord);
    const present = unitsAt(state, key).filter((u) => u.side === group[0].side);
    return hasKind(state, group, 'infantry') || hasKind(state, present, 'infantry');
  }
  return true;
}

/** Техника, войдя в лес/деревню/город/руины, останавливается. */
function stopsGroup(state: GameState, group: Unit[], tile: Tile): boolean {
  const access = TERRAIN[tile.terrain].vehicleAccess;
  return (access === 'stop' || access === 'withInfantry') && hasKind(state, group, 'vehicle');
}

function freeCapacity(state: GameState, key: string): number {
  const tile = tileAt(state.map, keyToCoord(key));
  return TERRAIN[tile.terrain].capacity - unitsAt(state, key).length;
}

/* — Движение — */

function groupFor(state: GameState, unitIds: string[]): Unit[] {
  if (unitIds.length === 0) throw new Error('Не выбраны юниты');
  const group = unitIds.map((id) => {
    const u = state.units.find((x) => x.id === id);
    if (!u) throw new Error(`Нет юнита ${id}`);
    return u;
  });
  const side = group[0].side;
  const at = group[0].at;
  for (const u of group) {
    if (u.side !== state.active || u.side !== side) throw new Error('Это не ваши юниты');
    if (u.at !== at) throw new Error('Вместе двигаются только юниты одной клетки');
    if (u.acted) throw new Error(`${unitDef(state, u).title} уже действовал в этот ход`);
  }
  return group;
}

/**
  Клетки, куда группа может дойти за один приказ.
  Свои клетки проходит насквозь; вражескую или ничью пустую клетку захватывает и останавливается.
*/
export function moveTargets(state: GameState, unitIds: string[]): Set<string> {
  let group: Unit[];
  try {
    group = groupFor(state, unitIds);
  } catch {
    return new Set();
  }
  const side = group[0].side;
  const steps = Math.min(...group.map((u) => unitDef(state, u).move));
  const start = group[0].at;
  const reached = new Set<string>();
  const seen = new Map<string, number>([[start, 0]]);
  const queue: string[] = [start];
  while (queue.length > 0) {
    const key = queue.shift()!;
    const used = seen.get(key)!;
    if (used >= steps) continue;
    for (const n of neighbors(keyToCoord(key))) {
      const nk = coordToKey(n);
      if (seen.has(nk)) continue;
      const tile = tileAt(state.map, n);
      if (!canEnterTerrain(state, group, tile)) continue;
      const own = tile.owner === side;
      if (!own && unitsAt(state, nk).some((u) => u.side !== side)) continue;
      seen.set(nk, used + 1);
      if (freeCapacity(state, nk) >= group.length) reached.add(nk);
      if (own && !stopsGroup(state, group, tile)) queue.push(nk);
    }
  }
  return reached;
}

/* — Выкладка (5.3) — */

export function deployTargets(state: GameState, side: Side, role: string): Set<string> {
  const def = nationalUnit(state.sides[side].nation, role);
  const out = new Set<string>();
  if (def.kind === 'aircraft') return out;
  const supplied = suppliedTiles(state.map, side);
  const probe = [{ side, role } as Unit];
  for (const t of state.map.tiles) {
    const key = coordToKey(t.coord);
    if (t.owner !== side || !supplied.has(key)) continue;
    if (freeCapacity(state, key) < 1) continue;
    if (!canEnterTerrain(state, probe, t)) continue;
    const rear = t.coord.row === rearRow(side) || t.terrain === 'hq' || t.terrain === 'station' || t.terrain === 'command';
    const quiet = neighbors(t.coord).every((n) => tileAt(state.map, n).owner !== enemyOf(side));
    if (rear || quiet) out.add(key);
  }
  return out;
}

/* — Применение действий — */

export function applyAction(prev: GameState, action: Action): GameState {
  const state = structuredClone(prev);
  const side = state.active;
  const s = state.sides[side];

  switch (action.type) {
    case 'move': {
      if (s.orders < 1) throw new Error('Нет приказов');
      const targets = moveTargets(state, action.unitIds);
      if (!targets.has(action.to)) throw new Error(`Нельзя дойти до ${action.to}`);
      const group = groupFor(state, action.unitIds);
      const from = group[0].at;
      const tile = tileAt(state.map, keyToCoord(action.to));
      for (const u of group) {
        u.at = action.to;
        u.acted = true;
        u.moved = true;
      }
      s.orders -= 1;
      const names = group.map((u) => unitDef(state, u).title).join(', ');
      if (tile.owner !== side) {
        tile.owner = side;
        state.log.push(`${names}: ${from} → ${action.to}, клетка захвачена.`);
      } else {
        state.log.push(`${names}: ${from} → ${action.to}.`);
      }
      return state;
    }

    case 'deploy': {
      const def = nationalUnit(s.nation, action.role);
      if (s.supply < def.cost) throw new Error(`Не хватает снабжения: нужно ${def.cost}`);
      if (!deployTargets(state, side, action.role).has(action.at)) {
        throw new Error(`Сюда нельзя выложить ${def.title}`);
      }
      s.supply -= def.cost;
      addUnit(state, side, action.role, action.at, true);
      state.log.push(`${SIDE_NAMES[side]} выкладывает ${def.title} на ${action.at} (−${def.cost} ⛽).`);
      return state;
    }

    case 'endTurn': {
      if (side === 'defender') state.round += 1;
      state.active = enemyOf(side);
      startTurn(state);
      return state;
    }
  }
}
