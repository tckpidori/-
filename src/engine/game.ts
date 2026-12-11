import { RULES } from '../data/rules';
import { STANDARD, type ScenarioDef } from '../data/scenarios/standard';
import { TERRAIN } from '../data/terrain';
import { nationalUnit, type NationId } from '../data/nations';
import { coordToKey, distance, keyToCoord, neighbors, parseScenarioMap, tileAt } from './map';
import { rearRow, suppliedTiles } from './supply';
import type { Side, Tile, UnitDef } from './types';
import {
  enemyOf,
  isNight,
  isSuppressed,
  nextTurnOf,
  SIDE_NAMES,
  tileOf,
  timeOf,
  unitDef,
  type Action,
  type AttackAction,
  type AirfieldState,
  type FireAction,
  type SortieAction,
  type GameState,
  type Unit,
} from './core';
import { seesFully, visibleTiles as visibleTilesOf } from './vision';

export * from './core';

/** Вскрыть юнит до конца следующего хода его противника. */
function reveal(state: GameState, unit: Unit) {
  unit.revealedUntil = Math.max(unit.revealedUntil, nextTurnOf(state, enemyOf(unit.side)));
}

/** Наземные юниты на клетке (самолёты стоят на аэродроме отдельно и места не занимают). */
export function groundAt(state: Pick<GameState, 'units' | 'sides'>, key: string): Unit[] {
  return state.units.filter((u) => u.at === key && unitDef(state, u).kind !== 'aircraft');
}

export function isAircraft(state: Pick<GameState, 'sides'>, u: Pick<Unit, 'side' | 'role'>): boolean {
  return unitDef(state, u).kind === 'aircraft';
}

export function ordersFor(state: GameState, side: Side): number {
  const supplied = suppliedTiles(state.map, side);
  const posts = state.map.tiles.filter(
    (t) => t.owner === side && t.terrain === 'command' && !t.damaged && supplied.has(coordToKey(t.coord)),
  ).length;
  return RULES.baseOrders + posts * RULES.ordersPerCommandPost;
}

export function incomeFor(state: GameState, side: Side, scenario: ScenarioDef = STANDARD): number {
  const supplied = suppliedTiles(state.map, side);
  let income = scenario.income[side];
  for (const t of state.map.tiles) {
    if (t.owner === side && !t.damaged && supplied.has(coordToKey(t.coord))) income += TERRAIN[t.terrain].income;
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
    turn: 1,
    active: 'attacker',
    airfields: scenario.airfields.map(({ at, kind, capacity, cityTiles }) => ({ at, kind, capacity, cityTiles })),
    recon: [],
    suppressed: {},
    log: [],
  };
  for (const side of ['attacker', 'defender'] as Side[]) {
    for (const [at, roles] of Object.entries(scenario.startLayout[side])) {
      for (const role of roles) addUnit(state, side, role, at, false);
    }
    for (const [at, planes] of Object.entries(scenario.startForces[side].air)) {
      for (const [role, count] of Object.entries(planes)) {
        for (let i = 0; i < count; i++) addUnit(state, side, role, at, false);
      }
    }
  }
  for (const [at, forts] of Object.entries(scenario.fortifications)) tileOf(state, at).forts.push(...forts);
  startTurn(state, scenario);
  return state;
}

function addUnit(state: GameState, side: Side, role: string, at: string, acted: boolean): Unit {
  const def = nationalUnit(state.sides[side].nation, role);
  const unit: Unit = {
    id: `u${state.nextUnit++}`,
    role,
    side,
    at,
    hp: def.hp,
    acted,
    moved: false,
    battered: false,
    revealedUntil: 0,
    firedTurn: 0,
    supportedTurn: 0,
    reloadUntil: 0,
  };
  state.units.push(unit);
  return unit;
}

function log(state: GameState, text: string, only?: Side) {
  state.log.push(only ? { text, only } : { text });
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
  log(state, `Сутки ${day}, ${parts[part]}. Ходит ${SIDE_NAMES[side]}: +${income} ⛽, приказов ${s.orders}.`, side);
}

/**
  Ночная фаза (9.1), пункты 1–2: «потрёпан» снимается в спокойном тылу,
  юниты без снабжения теряют 1 HP. Боевой дух и погода — этап 6.
*/
function nightPhase(state: GameState) {
  const supplied = { attacker: suppliedTiles(state.map, 'attacker'), defender: suppliedTiles(state.map, 'defender') };
  for (const u of [...state.units]) {
    const ok = supplied[u.side].has(u.at);
    if (ok) {
      const quiet = neighbors(keyToCoord(u.at)).every((n) => tileAt(state.map, n).owner !== enemyOf(u.side));
      if (quiet) u.battered = false;
    } else {
      damage(state, u, 1);
    }
  }
  removeDead(state, 'без снабжения');
}

/* — Урон и потери — */

function damage(state: GameState, unit: Unit, amount: number) {
  // Макет убирается от любого урона.
  unit.hp = unitDef(state, unit).kind === 'decoy' ? 0 : unit.hp - amount;
}

function removeDead(state: GameState, reason: string) {
  const dead = state.units.filter((u) => u.hp <= 0);
  for (const u of dead) {
    const def = unitDef(state, u);
    log(state, def.kind === 'decoy' ? `Макет на ${u.at} раскрыт и убран.` : `Потеря: ${def.title} (${SIDE_NAMES[u.side]}) на ${u.at} — ${reason}.`);
  }
  state.units = state.units.filter((u) => u.hp > 0);
}

/* — Правила местности — */

function hasKind(state: GameState, units: Pick<Unit, 'side' | 'role'>[], kind: UnitDef['kind']): boolean {
  return units.some((u) => unitDef(state, u).kind === kind);
}

/** Может ли группа войти на клетку (без учёта владельца и вместимости). */
function canEnterTerrain(state: GameState, group: Pick<Unit, 'side' | 'role'>[], tile: Tile): boolean {
  const def = TERRAIN[tile.terrain];
  if (def.capacity === 0) return false;
  if (!hasKind(state, group, 'vehicle')) return true;
  if (def.vehicleAccess === 'no') return false;
  if (tile.forts.includes('obstacle') && tile.owner !== group[0].side) return false;
  if (def.vehicleAccess === 'withInfantry') {
    const present = groundAt(state, coordToKey(tile.coord)).filter((u) => u.side === group[0].side);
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
  return TERRAIN[tileOf(state, key).terrain].capacity - groundAt(state, key).length;
}

/* — Выбор юнитов — */

function findUnit(state: GameState, id: string): Unit {
  const u = state.units.find((x) => x.id === id);
  if (!u) throw new Error(`Нет юнита ${id}`);
  return u;
}

function checkReady(state: GameState, u: Unit) {
  if (u.side !== state.active) throw new Error('Это не ваши юниты');
  if (u.acted) throw new Error(`${unitDef(state, u).title} уже действовал в этот ход`);
  if (isSuppressed(state, u.at)) throw new Error(`Клетка ${u.at} подавлена: юниты на ней в этот ход не действуют`);
  if (u.reloadUntil >= state.turn) throw new Error(`${unitDef(state, u).title} перезаряжается и пропускает ход`);
}

function groupFor(state: GameState, unitIds: string[]): Unit[] {
  if (unitIds.length === 0) throw new Error('Не выбраны юниты');
  const group = unitIds.map((id) => findUnit(state, id));
  for (const u of group) {
    checkReady(state, u);
    if (u.at !== group[0].at) throw new Error('Вместе двигаются только юниты одной клетки');
  }
  return group;
}

/* — Движение — */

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
      if (!own && groundAt(state, nk).some((u) => u.side !== side)) continue;
      seen.set(nk, used + 1);
      if (freeCapacity(state, nk) >= group.length) reached.add(nk);
      if (own && !stopsGroup(state, group, tile)) queue.push(nk);
    }
  }
  return reached;
}

/** Захват клетки: мины срабатывают (сапёры снимают их без потерь), заграждение убирается. */
function enterEnemyTile(state: GameState, group: Unit[], key: string) {
  const tile = tileOf(state, key);
  const side = group[0].side;
  if (tile.forts.includes('mines')) {
    if (group.some((u) => unitDef(state, u).traits?.includes('engineer'))) {
      log(state, `Сапёры сняли мины на ${key}.`);
    } else {
      for (const u of group) damage(state, u, 1);
      log(state, `Мины на ${key}: каждый вошедший юнит −1 HP.`);
    }
  }
  tile.forts = tile.forts.filter((f) => f !== 'mines' && f !== 'obstacle');
  const loser = tile.owner;
  tile.owner = side;
  removeDead(state, 'подрыв на минах');
  if (loser && airfieldAt(state, key)) airfieldCaptured(state, key, loser);
}

/* — Выкладка (5.3) — */

export function deployTargets(state: GameState, side: Side, role: string): Set<string> {
  const def = nationalUnit(state.sides[side].nation, role);
  const out = new Set<string>();
  if (def.kind === 'aircraft') {
    for (const af of state.airfields) if (airfieldWorks(state, af, side) && airRoom(state, af) > 0) out.add(af.at);
    return out;
  }
  const supplied = suppliedTiles(state.map, side);
  const probe = [{ side, role }];
  for (const t of state.map.tiles) {
    const key = coordToKey(t.coord);
    if (t.owner !== side || !supplied.has(key)) continue;
    if (freeCapacity(state, key) < 1) continue;
    if (!canEnterTerrain(state, probe, t)) continue;
    // Макет — только на закрытую местность, рубашкой вверх.
    if (def.kind === 'decoy' && !TERRAIN[t.terrain].closed) continue;
    const rear = t.coord.row === rearRow(side) || t.terrain === 'hq' || t.terrain === 'station' || t.terrain === 'command';
    const quiet = neighbors(t.coord).every((n) => tileAt(state.map, n).owner !== enemyOf(side));
    if (rear || quiet) out.add(key);
  }
  return out;
}

/* — Наземный бой (6.3) — */

export type CombatOutcome = 'routedAttack' | 'repelled' | 'broken' | 'rout';

export const OUTCOME_NAMES: Record<CombatOutcome, string> = {
  routedAttack: 'атака разбита',
  repelled: 'атака отбита',
  broken: 'оборона сломлена',
  rout: 'разгром',
};

export function outcomeOf(diff: number): CombatOutcome {
  if (diff <= RULES.combat.routedAttackAt) return 'routedAttack';
  if (diff <= 0) return 'repelled';
  if (diff < RULES.combat.rout) return 'broken';
  return 'rout';
}

/** Может ли юнит идти в наземную атаку. */
export function canAttack(state: Pick<GameState, 'sides'>, unit: Pick<Unit, 'side' | 'role'>): boolean {
  const def = unitDef(state, unit);
  return def.attack !== null && (def.kind === 'infantry' || def.kind === 'vehicle');
}

/** Вклад одного атакующего юнита с модификаторами (минимум 0). */
export function unitAttackValue(
  state: Pick<GameState, 'sides' | 'round'>,
  unit: Pick<Unit, 'side' | 'role' | 'battered'>,
  target: Tile,
  supplied: boolean,
): number {
  const def = unitDef(state, unit);
  let v = def.attack ?? 0;
  const terrain = TERRAIN[target.terrain];
  if (def.kind === 'vehicle') v += terrain.vehicleAttackMod;
  if (def.traits?.includes('assault') && ['city', 'ruins', 'village'].includes(target.terrain)) v += 2;
  if (unit.battered) v -= 1;
  if (!supplied) v -= 1;
  if (isNight(state)) v -= 1;
  return Math.max(0, v);
}

/** Оборона клетки по известному составу защитников. */
export function defenseValue(
  state: Pick<GameState, 'sides'>,
  defenders: Pick<Unit, 'side' | 'role'>[],
  target: Tile,
  vehiclesAttack: boolean,
  supplied: boolean,
): number {
  let v = 0;
  let holds = false;
  for (const d of defenders) {
    const def = unitDef(state, d);
    v += def.defense;
    if (def.kind === 'infantry' || def.kind === 'gun') holds = true;
    if (vehiclesAttack && def.traits?.includes('antitank')) v += 3;
  }
  if (holds) v += TERRAIN[target.terrain].defenseBonus;
  if (target.forts.includes('trench')) v += 1;
  if (target.forts.includes('bunker')) v += 2;
  if (!supplied) v -= 1;
  return Math.max(0, v);
}

/** Проверка атаки; возвращает участников и клетки-источники. */
function attackGroup(state: GameState, action: AttackAction): { units: Unit[]; sources: string[]; target: Tile } {
  const target = tileOf(state, action.target);
  const side = state.active;
  if (target.owner === side) throw new Error('Нельзя атаковать свою клетку');
  if (!groundAt(state, action.target).some((u) => u.side !== side)) {
    throw new Error('На клетке нет противника — займите её движением');
  }
  if (action.unitIds.length === 0) throw new Error('Не выбраны юниты');
  const units = action.unitIds.map((id) => findUnit(state, id));
  const targetCoord = keyToCoord(action.target);
  for (const u of units) {
    checkReady(state, u);
    if (!canAttack(state, u)) throw new Error(`${unitDef(state, u).title} не ходит в атаку`);
    if (!neighbors(targetCoord).some((n) => coordToKey(n) === u.at)) {
      throw new Error(`${unitDef(state, u).title} не стоит рядом с ${action.target}`);
    }
  }
  if (target.terrain === 'city' || target.terrain === 'ruins') {
    if (hasKind(state, units, 'vehicle') && !hasKind(state, units, 'infantry')) {
      throw new Error('Техника атакует город только вместе с пехотой');
    }
  }
  const sources = [...new Set(units.map((u) => u.at))];
  if (state.sides[side].orders < sources.length) throw new Error(`Нужно приказов: ${sources.length}`);
  return { units, sources, target };
}

export interface CombatResult {
  attack: number;
  defense: number;
  attackSupport: number;
  defenseSupport: number;
  diff: number;
  outcome: CombatOutcome;
}

function resolveAttack(state: GameState, action: AttackAction) {
  const side = state.active;
  const enemy = enemyOf(side);
  const { units, sources, target } = attackGroup(state, action);
  const supplied = { [side]: suppliedTiles(state.map, side), [enemy]: suppliedTiles(state.map, enemy) } as Record<Side, Set<string>>;
  const defenders = groundAt(state, action.target).filter((u) => u.side === enemy);
  const vehicles = hasKind(state, units, 'vehicle');

  const ownSupport = supportUnits(state, side, action.target);
  const enemySupport = supportUnits(state, enemy, action.target);
  const supportSum = (list: Unit[]) => list.reduce((sum, b) => sum + (unitDef(state, b).support ?? 0), 0);
  const attack = units.reduce((sum, u) => sum + unitAttackValue(state, u, target, supplied[side].has(u.at)), 0) + supportSum(ownSupport);
  const defense = defenseValue(state, defenders, target, vehicles, supplied[enemy].has(action.target)) + supportSum(enemySupport);
  const diff = attack - defense;
  const outcome = defenders.every((d) => unitDef(state, d).kind === 'decoy') ? 'rout' : outcomeOf(diff);

  state.sides[side].orders -= sources.length;
  for (const b of [...ownSupport, ...enemySupport]) b.supportedTurn = state.turn;
  for (const u of [...units, ...defenders, ...ownSupport, ...enemySupport]) reveal(state, u);
  for (const u of units) {
    u.acted = true;
  }
  const names = units.map((u) => unitDef(state, u).title).join(', ');
  const supportNote = (list: Unit[]) => (list.length ? ` (поддержка ${supportSum(list)})` : '');
  log(
    state,
    `${names} атакуют ${action.target}: атака ${attack}${supportNote(ownSupport)} против ${defense}${supportNote(enemySupport)} — ${OUTCOME_NAMES[outcome]}.`,
  );

  if (outcome === 'routedAttack' || outcome === 'repelled') {
    const loss = outcome === 'routedAttack' ? 2 : 1;
    for (const u of units) {
      damage(state, u, loss);
      u.battered = true;
    }
    for (const s of sources) state.suppressed[s] = nextTurnOf(state, side);
    removeDead(state, 'атака отбита');
    return;
  }

  // Оборона сломлена или разгром.
  const loss = outcome === 'rout' ? 2 : 1;
  for (const d of defenders) {
    damage(state, d, loss);
    if (outcome === 'broken') d.battered = true;
  }
  removeDead(state, 'бой');
  for (const u of units) u.battered = true;
  retreat(state, defenders.filter((d) => d.hp > 0), action.target, supplied[enemy]);

  if (action.occupy === false) return;
  const entering: Unit[] = [];
  let room = freeCapacity(state, action.target);
  // Сначала пехота: без неё техника в город не войдёт.
  const order = [...units].sort((a, b) => Number(unitDef(state, a).kind === 'vehicle') - Number(unitDef(state, b).kind === 'vehicle'));
  for (const u of order) {
    if (room === 0 || u.hp <= 0) continue;
    if (!canEnterTerrain(state, [...entering, u], target)) continue;
    entering.push(u);
    room -= 1;
  }
  if (entering.length === 0) return;
  for (const u of entering) {
    u.at = action.target;
    u.moved = true;
  }
  enterEnemyTile(state, entering, action.target);
  log(state, `${SIDE_NAMES[side]} занимает ${action.target}.`);
}

/**
  Отступление (6.3): на соседнюю свою клетку со свободным местом,
  предпочтительно снабжённую; некуда — юнит уничтожен (котёл).
*/
function retreat(state: GameState, units: Unit[], from: string, supplied: Set<string>) {
  for (const u of units) {
    const options = neighbors(keyToCoord(from))
      .map(coordToKey)
      .filter((k) => {
        const t = tileOf(state, k);
        return t.owner === u.side && freeCapacity(state, k) > 0 && canEnterTerrain(state, [u], t);
      })
      .sort((a, b) => Number(supplied.has(b)) - Number(supplied.has(a)) || freeCapacity(state, b) - freeCapacity(state, a));
    if (options.length === 0) {
      u.hp = 0;
      continue;
    }
    u.at = options[0];
    log(state, `${unitDef(state, u).title} отступает на ${options[0]}.`, u.side);
  }
  removeDead(state, 'некуда отступить');
}

/** Расчёт боя по полной информации (для тестов и движка). */
export function computeCombat(state: GameState, action: AttackAction): CombatResult {
  const side = state.active;
  const enemy = enemyOf(side);
  const { units, target } = attackGroup(state, action);
  const ownSupply = suppliedTiles(state.map, side);
  const defenders = groundAt(state, action.target).filter((u) => u.side === enemy);
  const support = (list: Unit[]) => list.reduce((sum, b) => sum + (unitDef(state, b).support ?? 0), 0);
  const attackSupport = support(supportUnits(state, side, action.target));
  const defenseSupport = support(supportUnits(state, enemy, action.target));
  const attack = units.reduce((sum, u) => sum + unitAttackValue(state, u, target, ownSupply.has(u.at)), 0) + attackSupport;
  const defense =
    defenseValue(state, defenders, target, hasKind(state, units, 'vehicle'), suppliedTiles(state.map, enemy).has(action.target)) + defenseSupport;
  return { attack, defense, diff: attack - defense, outcome: outcomeOf(attack - defense), attackSupport, defenseSupport };
}

/** Клетки противника, которые выбранные юниты могут атаковать. */
export function attackTargets(state: GameState, unitIds: string[]): Set<string> {
  const out = new Set<string>();
  const units = unitIds.map((id) => state.units.find((u) => u.id === id)).filter((u): u is Unit => !!u);
  const ready = units.filter((u) => u.side === state.active && !u.acted && !isSuppressed(state, u.at) && canAttack(state, u));
  if (ready.length === 0 || state.sides[state.active].orders < 1) return out;
  for (const u of ready) {
    for (const n of neighbors(keyToCoord(u.at))) {
      const key = coordToKey(n);
      if (groundAt(state, key).some((x) => x.side !== state.active)) out.add(key);
    }
  }
  return out;
}


/* — Артиллерия (3.2, 6.4) — */

/** Объекты, положение которых известно всем: их можно обстреливать вне обзора. */
export const INFRASTRUCTURE: Tile['terrain'][] = ['airfield', 'bridge', 'command', 'station'];

function isBattery(state: Pick<GameState, 'sides'>, u: Pick<Unit, 'side' | 'role'>): boolean {
  return unitDef(state, u).kind === 'artillery';
}

/** Начало последнего хода стороны (включая текущий). */
function lastTurnStart(state: GameState, side: Side): number {
  return side === state.active ? state.turn : state.turn - 1;
}

/** Почему батарея не может стрелять (или null, если может). */
export function fireBlock(state: GameState, u: Unit): string | null {
  const title = unitDef(state, u).title;
  if (!isBattery(state, u)) return `${title} — не артиллерия`;
  if (u.side !== state.active) return 'Это не ваша батарея';
  if (u.moved) return `${title} двигалась в этот ход и не стреляет`;
  if (u.acted) return `${title} уже действовала в этот ход`;
  if (isSuppressed(state, u.at)) return `Клетка ${u.at} подавлена`;
  if (u.reloadUntil >= state.turn) return `${title} перезаряжается`;
  if (!suppliedTiles(state.map, u.side).has(u.at) && u.firedTurn > 0 && u.firedTurn === state.turn - 2) {
    return `${title} без снабжения: стреляет через ход`;
  }
  return null;
}

/** Клетки, по которым могут ударить выбранные батареи (все должны дотягиваться). */
export function fireTargets(state: GameState, unitIds: string[], visible?: Set<string>): Set<string> {
  const out = new Set<string>();
  const batteries = unitIds.map((id) => state.units.find((u) => u.id === id)).filter((u): u is Unit => !!u && isBattery(state, u));
  if (batteries.length === 0 || batteries.some((b) => fireBlock(state, b)) || state.sides[state.active].orders < 1) return out;
  if (new Set(batteries.map((b) => b.at)).size > 1) return out;
  const seen = visible ?? visibleTilesOf(state, state.active);
  const from = keyToCoord(batteries[0].at);
  const range = Math.min(...batteries.map((b) => unitDef(state, b).range ?? 0));
  for (const t of state.map.tiles) {
    const key = coordToKey(t.coord);
    if (t.owner === state.active || TERRAIN[t.terrain].capacity === 0) continue;
    if (distance(from, t.coord) > range) continue;
    if (seen.has(key) || INFRASTRUCTURE.includes(t.terrain)) out.add(key);
  }
  return out;
}

/** Урон одной батареи по клетке: огонь − укрытие (местность, окоп, ДОТ), минимум 1. */
export function fireDamage(state: Pick<GameState, 'sides'>, battery: Pick<Unit, 'side' | 'role'>, target: Tile): number {
  const fire = unitDef(state, battery).fire ?? 0;
  const cover = TERRAIN[target.terrain].cover + (target.forts.includes('trench') ? 1 : 0) + (target.forts.includes('bunker') ? 1 : 0);
  return Math.max(1, fire - cover);
}

/** Распределить урон по 1 очку по кругу, начиная с самого дорогого юнита. */
function distribute(state: GameState, units: Unit[], amount: number) {
  const order = [...units].sort((a, b) => unitDef(state, b).cost - unitDef(state, a).cost || a.id.localeCompare(b.id));
  let left = amount;
  while (left > 0 && order.some((u) => u.hp > 0)) {
    for (const u of order) {
      if (left === 0) break;
      if (u.hp <= 0) continue;
      damage(state, u, 1);
      left -= 1;
    }
  }
}

const FORT_REMOVAL_ORDER = ['bunker', 'trench', 'obstacle', 'mines'] as const;

/** Тяжёлый огонь по объекту и укреплениям (6.4, 7.5). */
function heavyHit(state: GameState, key: string) {
  const tile = tileOf(state, key);
  const fort = FORT_REMOVAL_ORDER.find((f) => tile.forts.includes(f));
  if (fort) {
    tile.forts = tile.forts.filter((f) => f !== fort);
    const names = { bunker: 'ДОТ', trench: 'окоп', obstacle: 'заграждение', mines: 'мины' };
    log(state, `На ${key} разрушено: ${names[fort]}.`);
  }
  if (tile.terrain === 'city') {
    tile.terrain = 'ruins';
    log(state, `Город ${key} превращён в руины.`);
  } else if (tile.terrain === 'bridge') {
    tile.terrain = 'river';
    tile.owner = null;
    for (const u of groundAt(state, key)) u.hp = 0;
    log(state, `Мост ${key} взорван.`);
    removeDead(state, 'мост взорван');
  } else if (airfieldAt(state, key)) {
    strikeAirfield(state, key);
  } else if (['command', 'station'].includes(tile.terrain) && !tile.damaged) {
    tile.damaged = true;
    log(state, `${TERRAIN[tile.terrain].name} ${key} разрушен.`);
  }
}

function resolveFire(state: GameState, action: FireAction) {
  const side = state.active;
  const batteries = action.unitIds.map((id) => findUnit(state, id));
  if (batteries.length === 0) throw new Error('Не выбраны батареи');
  for (const b of batteries) {
    const block = fireBlock(state, b);
    if (block) throw new Error(block);
  }
  if (!fireTargets(state, action.unitIds).has(action.target)) throw new Error(`Батареи не могут стрелять по ${action.target}`);

  const target = tileOf(state, action.target);
  const victims = groundAt(state, action.target).filter((u) => u.side !== side);
  let total = 0;
  for (const b of batteries) total += fireDamage(state, b, target);
  state.sides[side].orders -= 1;
  for (const b of batteries) {
    b.acted = true;
    b.firedTurn = state.turn;
    reveal(state, b);
    if (unitDef(state, b).rocket) b.reloadUntil = nextTurnOf(state, side);
  }
  const names = batteries.map((b) => unitDef(state, b).title).join(', ');
  log(state, `${names}: огонь по ${action.target}, урон ${total}.`);
  distribute(state, victims, total);
  if (target.owner) state.suppressed[action.target] = nextTurnOf(state, target.owner);

  if (batteries.some((b) => unitDef(state, b).heavy)) heavyHit(state, action.target);
  if (batteries.some((b) => unitDef(state, b).rocket)) {
    for (const n of neighbors(keyToCoord(action.target))) {
      const nk = coordToKey(n);
      if (tileOf(state, nk).owner !== enemyOf(side)) continue;
      const near = groundAt(state, nk).filter((u) => u.side !== side);
      if (near.length > 0) distribute(state, near, 1);
    }
  }
  removeDead(state, 'артогонь');
}

/** Батареи стороны, которые могут поддержать бой на клетке (6.3, шаг 3). */
export function supportUnits(state: GameState, side: Side, target: string): Unit[] {
  const t = keyToCoord(target);
  return state.units.filter((u) => {
    if (u.side !== side || !isBattery(state, u)) return false;
    const def = unitDef(state, u);
    if (!def.support) return false;
    if (u.moved || u.firedTurn === state.turn) return false;
    if (u.supportedTurn >= Math.max(1, lastTurnStart(state, side))) return false;
    if (isSuppressed(state, u.at) || u.reloadUntil >= state.turn) return false;
    return distance(keyToCoord(u.at), t) <= (def.range ?? 0);
  });
}


/* — Авиация и аэродромы (раздел 7) — */

export function airfieldAt(state: Pick<GameState, 'airfields'>, key: string): AirfieldState | undefined {
  return state.airfields.find((a) => a.at === key);
}

export function planesAt(state: Pick<GameState, 'units' | 'sides'>, key: string): Unit[] {
  return state.units.filter((u) => u.at === key && isAircraft(state, u));
}

export function airRoom(state: GameState, af: AirfieldState): number {
  return af.capacity - planesAt(state, af.at).length;
}

/** Самолёт готов: не на заправке и ещё не действовал. */
export function planeReady(state: Pick<GameState, 'turn'>, u: Unit): boolean {
  return !u.acted && u.reloadUntil < state.turn;
}

/**
  Работает ли аэродром у стороны (7.1): свой, снабжён, цел;
  городской — только пока сторона держит не меньше 3 из 4 клеток города.
*/
export function airfieldWorks(state: GameState, af: AirfieldState, side: Side): boolean {
  const tile = tileOf(state, af.at);
  if (tile.owner !== side || tile.damaged) return false;
  if (!suppliedTiles(state.map, side).has(af.at)) return false;
  if (af.kind === 'city') {
    const held = (af.cityTiles ?? []).filter((k) => tileOf(state, k).owner === side).length;
    if (held < 3) return false;
  }
  return true;
}

/** Почему аэродром не работает (для подсказок). */
export function airfieldProblem(state: GameState, af: AirfieldState, side: Side): string | null {
  const tile = tileOf(state, af.at);
  if (tile.owner !== side) return 'чужой';
  if (tile.damaged) return `повреждён, ремонт ещё ${tile.repair ?? 0} ход.`;
  if (!suppliedTiles(state.map, side).has(af.at)) return 'без снабжения';
  if (af.kind === 'city' && !airfieldWorks(state, af, side)) return 'город потерян: нужно держать 3 из 4 клеток';
  return null;
}

function damageAirfield(state: GameState, key: string) {
  const tile = tileOf(state, key);
  tile.damaged = true;
  tile.repair = 2;
}

/** Налёт на аэродром (бомбардировщики, тяжёлые гаубицы): повреждён, самолёты −1, на заправке −2. */
function strikeAirfield(state: GameState, key: string) {
  damageAirfield(state, key);
  for (const p of planesAt(state, key)) damage(state, p, p.reloadUntil >= state.turn ? 2 : 1);
  log(state, `Аэродром ${key} повреждён, самолёты на земле под ударом.`);
  removeDead(state, 'налёт на аэродром');
}

/** Захват аэродрома: самолёты прежнего владельца перебазируются, кому нет места — уничтожены. */
function airfieldCaptured(state: GameState, key: string, loser: Side) {
  damageAirfield(state, key);
  const planes = planesAt(state, key).sort((a, b) => unitDef(state, b).cost - unitDef(state, a).cost);
  for (const p of planes) {
    const dest = state.airfields.find((a) => a.at !== key && airfieldWorks(state, a, loser) && airRoom(state, a) > 0);
    if (dest) {
      p.at = dest.at;
      p.reloadUntil = nextTurnOf(state, loser);
      log(state, `${unitDef(state, p).title} перебазируется с захваченного ${key} на ${dest.at}.`);
    } else {
      p.hp = 0;
    }
  }
  log(state, `Аэродром ${key} захвачен.`);
  removeDead(state, 'аэродром захвачен, перелететь некуда');
}

/** Самостоятельный ремонт аэродромов в конце хода владельца. */
function repairAirfields(state: GameState, side: Side) {
  for (const af of state.airfields) {
    const tile = tileOf(state, af.at);
    if (tile.owner !== side || !tile.damaged) continue;
    tile.repair = (tile.repair ?? 2) - (isNight(state) ? 2 : 1);
    if (tile.repair <= 0) {
      tile.damaged = false;
      tile.repair = 0;
      log(state, `Аэродром ${af.at} отремонтирован.`, side);
    }
  }
}

function airGroup(state: GameState, unitIds: string[]): Unit[] {
  if (unitIds.length === 0) throw new Error('Не выбраны самолёты');
  const group = unitIds.map((id) => findUnit(state, id));
  for (const u of group) {
    if (!isAircraft(state, u)) throw new Error(`${unitDef(state, u).title} — не самолёт`);
    if (u.side !== state.active) throw new Error('Это не ваши самолёты');
    if (u.at !== group[0].at) throw new Error('Вылетают самолёты одного аэродрома');
    if (u.reloadUntil >= state.turn) throw new Error(`${unitDef(state, u).title} на заправке`);
    if (u.acted) throw new Error(`${unitDef(state, u).title} уже действовал в этот ход`);
  }
  return group;
}

/** Клетки, куда могут вылететь выбранные самолёты. */
export function sortieTargets(state: GameState, unitIds: string[], visible?: Set<string>): Set<string> {
  const out = new Set<string>();
  let group: Unit[];
  try {
    group = airGroup(state, unitIds);
  } catch {
    return out;
  }
  const side = state.active;
  if (isNight(state) || state.sides[side].orders < 1) return out;
  const af = airfieldAt(state, group[0].at);
  if (!af || !airfieldWorks(state, af, side)) return out;
  const roles = group.map((u) => unitDef(state, u).airRole);
  if (roles.every((r) => r === 'fighter')) return out;
  const seen = visible ?? visibleTilesOf(state, side);
  const from = keyToCoord(af.at);
  const radius = Math.min(...group.map((u) => unitDef(state, u).radius ?? 0));
  for (const t of state.map.tiles) {
    const key = coordToKey(t.coord);
    if (t.owner === side || distance(from, t.coord) > radius) continue;
    const ok =
      seen.has(key) ||
      roles.includes('recon') ||
      (roles.includes('bomber') && (INFRASTRUCTURE.includes(t.terrain) || !!airfieldAt(state, key)));
    if (ok) out.add(key);
  }
  return out;
}

/** Истребители противника, которые могут перехватить налёт на клетку. */
export function interceptors(state: GameState, side: Side, target: string): Unit[] {
  if (isNight(state)) return [];
  const t = keyToCoord(target);
  return state.units.filter((u) => {
    if (u.side !== side || !isAircraft(state, u) || unitDef(state, u).airRole !== 'fighter') return false;
    if (u.reloadUntil >= state.turn) return false;
    const af = airfieldAt(state, u.at);
    if (!af || !airfieldWorks(state, af, side)) return false;
    return distance(keyToCoord(af.at), t) <= (unitDef(state, u).radius ?? 0);
  });
}

function mostExpensive(state: GameState, list: Unit[]): Unit | undefined {
  return list.filter((u) => u.hp > 0).sort((a, b) => unitDef(state, b).cost - unitDef(state, a).cost)[0];
}

function resolveSortie(state: GameState, action: SortieAction) {
  const side = state.active;
  const enemy = enemyOf(side);
  if (isNight(state)) throw new Error('Ночью авиация не летает');
  const group = airGroup(state, action.unitIds);
  if (!sortieTargets(state, action.unitIds).has(action.target)) throw new Error(`Самолёты не могут лететь на ${action.target}`);
  state.sides[side].orders -= 1;

  const escorts = group.filter((u) => unitDef(state, u).airRole === 'fighter');
  const strikers = group.filter((u) => unitDef(state, u).airRole !== 'fighter');
  const names = group.map((u) => unitDef(state, u).title).join(', ');
  log(state, `Вылет: ${names} → ${action.target}.`);

  // 1. Перехват.
  const enemyFighters = interceptors(state, enemy, action.target);
  enemyFighters.forEach((f, i) => {
    f.reloadUntil = nextTurnOf(state, enemy);
    const escort = escorts[i];
    const power = unitDef(state, f).strike ?? 2;
    if (escort) {
      damage(state, f, unitDef(state, escort).strike ?? 2);
      damage(state, escort, power);
      log(state, `Воздушный бой над ${action.target}: ${unitDef(state, f).title} против ${unitDef(state, escort).title}.`);
    } else {
      const victim = mostExpensive(state, strikers);
      if (victim) {
        damage(state, victim, power);
        log(state, `${unitDef(state, f).title} перехватывает ${unitDef(state, victim).title}.`);
      }
    }
  });

  // 2. ПВО у цели и рядом.
  const near = new Set([action.target, ...neighbors(keyToCoord(action.target)).map(coordToKey)]);
  const flak = state.units.filter((u) => u.side === enemy && near.has(u.at) && unitDef(state, u).traits?.includes('antiair'));
  for (const _ of flak) for (const p of strikers) if (p.hp > 0) damage(state, p, 1);
  if (flak.length) log(state, `Зенитки бьют по самолётам: ${flak.length} × 1 урона каждому ударному.`);

  // 3. Удар выживших.
  const target = tileOf(state, action.target);
  const victims = groundAt(state, action.target).filter((u) => u.side === enemy);
  const cover = TERRAIN[target.terrain].cover + (target.forts.includes('trench') ? 1 : 0) + (target.forts.includes('bunker') ? 1 : 0);
  let struck = false;
  for (const p of strikers) {
    if (p.hp <= 0) continue;
    const def = unitDef(state, p);
    if (def.airRole === 'recon') {
      const c = keyToCoord(action.target);
      const square = [c, { col: c.col + 1, row: c.row }, { col: c.col, row: c.row + 1 }, { col: c.col + 1, row: c.row + 1 }]
        .filter((x) => x.col < 8 && x.row < 8)
        .map(coordToKey);
      state.recon.push({ side, tiles: square, until: nextTurnOf(state, enemy) });
      log(state, `Разведчик открыл ${square.join(', ')}.`, side);
      continue;
    }
    struck = true;
    if (def.airRole === 'bomber' && (INFRASTRUCTURE.includes(target.terrain) || airfieldAt(state, action.target))) {
      distribute(state, victims, Math.max(1, 2 - cover));
      heavyHit(state, action.target);
      continue;
    }
    const vehicles = victims.filter((u) => unitDef(state, u).kind === 'vehicle');
    const bonus = def.airRole === 'attack' && vehicles.length > 0 ? 2 : 0;
    const dmg = Math.max(1, (def.strike ?? 0) + bonus - cover);
    // Штурмовики бьют сначала по технике.
    if (def.airRole === 'attack' && vehicles.length > 0) {
      const rest = victims.filter((u) => !vehicles.includes(u));
      const left = Math.max(0, dmg - vehicles.reduce((sum, v) => sum + v.hp, 0));
      distribute(state, vehicles, dmg);
      if (left > 0) distribute(state, rest, left);
    } else {
      distribute(state, victims, dmg);
    }
  }
  if (struck && target.owner) state.suppressed[action.target] = nextTurnOf(state, target.owner);

  // 4. Все вылетавшие уходят на заправку.
  for (const p of group) {
    p.acted = true;
    p.reloadUntil = nextTurnOf(state, side);
  }
  removeDead(state, 'авиаудар и воздушный бой');
}

/** Куда можно перебазировать самолёты. */
export function rebaseTargets(state: GameState, unitIds: string[]): Set<string> {
  const out = new Set<string>();
  let group: Unit[];
  try {
    group = airGroup(state, unitIds);
  } catch {
    return out;
  }
  if (state.sides[state.active].orders < 1) return out;
  if (tileOf(state, group[0].at).damaged) return out;
  for (const af of state.airfields) {
    if (af.at === group[0].at) continue;
    if (airfieldWorks(state, af, state.active) && airRoom(state, af) >= group.length) out.add(af.at);
  }
  return out;
}

function resolveRebase(state: GameState, unitIds: string[], to: string) {
  const group = airGroup(state, unitIds);
  if (!rebaseTargets(state, unitIds).has(to)) throw new Error(`Нельзя перебазироваться на ${to}`);
  const from = group[0].at;
  for (const p of group) {
    p.at = to;
    p.acted = true;
    p.reloadUntil = nextTurnOf(state, state.active);
  }
  state.sides[state.active].orders -= 1;
  log(state, `Перебазирование ${from} → ${to}: ${group.map((p) => unitDef(state, p).title).join(', ')}.`, state.active);
}

/* — Макеты — */

/** Убирает макеты, которые противник видит открыто (вскрытие убирает макет). */
function purgeDecoys(state: GameState, seenBy: (unit: Unit) => boolean) {
  for (const u of state.units) {
    if (unitDef(state, u).kind === 'decoy' && seenBy(u)) u.hp = 0;
  }
  removeDead(state, 'раскрыт');
}

/* — Применение действий — */

export function applyAction(prev: GameState, action: Action): GameState {
  const state = structuredClone(prev);
  const side = state.active;
  const s = state.sides[side];

  switch (action.type) {
    case 'move': {
      if (s.orders < 1) throw new Error('Нет приказов');
      const group = groupFor(state, action.unitIds);
      if (!moveTargets(state, action.unitIds).has(action.to)) throw new Error(`Нельзя дойти до ${action.to}`);
      const from = group[0].at;
      const tile = tileOf(state, action.to);
      for (const u of group) {
        u.at = action.to;
        u.acted = true;
        u.moved = true;
      }
      s.orders -= 1;
      const names = group.map((u) => unitDef(state, u).title).join(', ');
      if (tile.owner !== side) {
        log(state, `${SIDE_NAMES[side]} занимает ${action.to}.`);
        log(state, `${names}: ${from} → ${action.to}.`, side);
        enterEnemyTile(state, group, action.to);
      } else {
        log(state, `${names}: ${from} → ${action.to}.`, side);
      }
      break;
    }

    case 'deploy': {
      const def = nationalUnit(s.nation, action.role);
      if (s.supply < def.cost) throw new Error(`Не хватает снабжения: нужно ${def.cost}`);
      if (!deployTargets(state, side, action.role).has(action.at)) {
        throw new Error(`Сюда нельзя выложить ${def.title}`);
      }
      s.supply -= def.cost;
      addUnit(state, side, action.role, action.at, true);
      log(state, `Выложен ${def.title} на ${action.at} (−${def.cost} ⛽).`, side);
      break;
    }

    case 'attack':
      resolveAttack(state, action);
      break;

    case 'fire':
      resolveFire(state, action);
      break;

    case 'sortie':
      resolveSortie(state, action);
      break;

    case 'rebase':
      resolveRebase(state, action.unitIds, action.to);
      break;

    case 'endTurn': {
      repairAirfields(state, side);
      const endsNight = side === 'defender' && isNight(state);
      if (side === 'defender') state.round += 1;
      if (endsNight) nightPhase(state);
      state.turn += 1;
      state.active = enemyOf(side);
      startTurn(state);
      break;
    }
  }

  purgeDecoys(state, (u) => seesFully(state, u, enemyOf(u.side)));
  return state;
}
