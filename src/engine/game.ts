import { RULES } from '../data/rules';
import { SCENARIOS, STANDARD, type ScenarioDef } from '../data/scenarios/standard';
import { TERRAIN } from '../data/terrain';
import { ACE_FORCE, FIRST_VOLLEY, type CommandTrait } from '../data/commanders';
import { nationalUnit, type NationId } from '../data/nations';
import { CARDS, MAIN_DECK, RESERVE_DECK, expandDeck } from '../data/cards';
import { rollWeather, shuffle, WEATHER_NAMES } from './random';
import { coordToKey, distance, keyToCoord, neighbors, parseScenarioMap, tileAt } from './map';
import { rearRow, suppliedTiles } from './supply';
import type { FortId, Side, Tile, UnitDef } from './types';
import {
  enemyOf,
  isNight,
  isSmoked,
  airPenalty,
  inPatrolZone,
  patrolName,
  type Clash,
  nextTurnOf,
  SIDE_NAMES,
  tileOf,
  timeOf,
  unitDef,
  unitDefense,
  overrunBonus,
  angleBonus,
  cardAttackBonus,
  type Action,
  type AttackAction,
  type Bench,
  type AirfieldState,
  type CardInst,
  type EngineerTask,
  type FireAction,
  type SortieAction,
  type Scar,
  type GameState,
  type Unit,
} from './core';
import { seesFully, visibleTiles as visibleTilesOf, type ViewUnit } from './vision';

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
  const posts = state.map.tiles.filter((t) => t.owner === side && t.terrain === 'command' && !t.damaged && supplied.has(coordToKey(t.coord))).length;
  return RULES.baseOrders + posts * RULES.ordersPerCommandPost;
}

/** Сколько рот сторона может выложить из руки за этот ход: Оборона по чётным суткам — больше, «Подход резервов» — ещё на одну. */
export function deployLimit(state: Pick<GameState, 'round' | 'effects'>, side: Side): number {
  const base = side === 'defender' && timeOf(state).day % 2 === 0 ? RULES.deployPerTurnDefenderEven : RULES.deployPerTurn;
  return base + (state.effects.extraDeploys ?? 0);
}

/** Выложить из руки за этот ход больше нельзя. */
export function deploysSpent(state: Pick<GameState, 'round' | 'effects'>, side: Side): boolean {
  return (state.effects.deploys ?? 0) >= deployLimit(state, side);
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
  /** Операция: черты командующих. */
  commanders?: Partial<Record<Side, CommandTrait>>;
  seed?: number;
  /** Длительность в сутках; null — без лимита. По умолчанию — из сценария. */
  days?: number | null;
  /** Начать с подготовки к бою (расстановка, укрепления, артподготовка). Без неё — сразу раунд 1. */
  setup?: boolean;
  /** Бой операции: сценария нет в общем списке, он сохраняется вместе с партией. */
  custom?: boolean;
  /** Ручная расстановка: наземные роты этой стороны ждут на лавке, игрок ставит их сам — не больше limit. */
  bench?: Pick<Bench, 'side' | 'limit'>;
  /** Роты, которые выходят на поле с начала боя (вместо startLayout сценария). Пустая клетка — у роты нет подсказки, куда встать. */
  companies?: (Pick<Unit, 'side' | 'role' | 'at'> & Partial<Pick<Unit, 'hp' | 'company' | 'veteran'>>)[];
}

export function scenarioOf(state: Pick<GameState, 'scenario' | 'custom'>): ScenarioDef {
  return state.custom ?? SCENARIOS[state.scenario] ?? STANDARD;
}

export function newGame(options: NewGameOptions = {}): GameState {
  const scenario = options.scenario ?? STANDARD;
  const nations = options.nations ?? { attacker: 'su', defender: 'de' };
  const seed = options.seed ?? 1;
  const state: GameState = {
    scenario: scenario.id,
    seed,
    rng: seed,
    phase: options.setup ? 'setup' : 'play',
    winner: null,
    days: options.days === undefined ? scenario.days : options.days,
    weather: 'clear',
    morale: scenario.morale ? { ...scenario.morale } : { attacker: RULES.startMorale, defender: RULES.startMorale },
    capturesToday: 0,
    cards: {
      attacker: { hand: [], deck: [], reserve: [], discard: [] },
      defender: { hand: [], deck: [], reserve: [], discard: [] },
    },
    nextCard: 1,
    effects: { nightAttack: { attacker: 0, defender: 0 }, flank: null, smoke: {} },
    pending: null,
    stats: { lost: { attacker: 0, defender: 0 }, cauldron: 0, planes: { attacker: 0, defender: 0 } },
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
    log: [],
  };
  for (const side of ['attacker', 'defender'] as Side[]) {
    const commander = options.commanders?.[side];
    if (commander) state.sides[side].commander = commander;
  }
  if (options.custom) {
    state.custom = scenario;
    state.scars = {};
  }
  for (const side of ['attacker', 'defender'] as Side[]) {
    placeStartLayout(state, side);
    for (const [at, planes] of Object.entries(scenario.startForces[side].air)) {
      for (const [role, count] of Object.entries(planes)) {
        for (let i = 0; i < count; i++) addUnit(state, side, role, at, false);
      }
    }
  }
  if (options.bench) state.bench = { ...options.bench, units: [] };
  for (const c of options.companies ?? []) {
    const unit = addUnit(state, c.side, c.role, c.at, false);
    if (c.at) unit.home = c.at;
    if (state.bench?.side === c.side && !isAircraft(state, unit)) state.bench.units.push(state.units.pop()!);
    if (c.hp !== undefined) unit.hp = c.hp;
    if (c.company) unit.company = c.company;
    if (c.veteran) unit.veteran = true;
  }
  placeStartForts(state);
  state.weather = rollWeather(state);
  log(state, `Погода на сутки 1: ${WEATHER_NAMES[state.weather]}.`);
  for (const side of ['attacker', 'defender'] as Side[]) {
    const c = state.cards[side];
    c.deck = shuffle(state, expandDeck((scenario.decks ?? MAIN_DECK)[side]));
    c.reserve = scenario.decks ? [] : shuffle(state, expandDeck(RESERVE_DECK[side]));
    // Колода игрока соберётся, когда он решит, кто остаётся в резерве.
    if (state.bench?.side !== side) draw(state, side, RULES.startHand, 'main');
  }
  if (options.setup) {
    state.active = 'defender';
    log(state, 'Подготовка к бою: Оборона расставляет силы и укрепления.');
  } else {
    startTurn(state);
  }
  return state;
}

function placeStartLayout(state: GameState, side: Side) {
  for (const [at, roles] of Object.entries(scenarioOf(state).startLayout[side])) {
    for (const role of roles) addUnit(state, side, role, at, false);
  }
}

function placeStartForts(state: GameState) {
  for (const t of state.map.tiles) if (t.owner === 'defender') t.forts = [];
  for (const [at, forts] of Object.entries(scenarioOf(state).fortifications)) tileOf(state, at).forts.push(...forts);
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
  const round = state.phase === 'setup' || state.phase === 'prep' ? 0 : state.round;
  state.log.push(only ? { text, round, only } : { text, round });
}

function startTurn(state: GameState) {
  const side = state.active;
  for (const u of state.units) {
    if (u.side === side) {
      u.acted = false;
      u.moved = false;
    }
  }
  state.effects.deploys = 0;
  state.effects.extraDeploys = 0;
  delete state.effects.volley;
  const { day, part } = timeOf(state);
  const parts = ['утро', 'день', 'ночь'];
  if (part === 0) arriveEchelons(state, side, day);
  const s = state.sides[side];
  const income = incomeFor(state, side, scenarioOf(state));
  s.supply = Math.min(RULES.supplyCap, s.supply + income);
  s.orders = ordersFor(state, side);
  const cards = scenarioOf(state).draw ?? RULES.drawPerTurn;
  draw(state, side, cards, part === 2 ? 'reserve' : 'main');
  log(state, `Сутки ${day}, ${parts[part]}. Ходит ${SIDE_NAMES[side]}: +${income} ⛽, приказов ${s.orders}, +${cards} карты.`, side);
  const plot = state.effects.sabotage;
  if (plot?.side === side && plot.turn === 0) {
    plot.turn = state.turn;
    s.orders = Math.max(1, s.orders - RULES.sabotage);
    s.supply = Math.max(0, s.supply - RULES.sabotage);
    log(state, `Диверсия в тылу: ${SIDE_NAMES[side]} теряет ${RULES.sabotage} приказа и ${RULES.sabotage} снабжения.`);
  }
}

/* — Карты: колоды и рука (4.4) — */

/** Взять карты: из колоды резерва (ночью; пустая — из основной) или из основной; пустая основная — замешать сброс. */
function draw(state: GameState, side: Side, count: number, from: 'main' | 'reserve') {
  const c = state.cards[side];
  for (let i = 0; i < count; i++) {
    let id: string | undefined;
    if (from === 'reserve' && c.reserve.length > 0) {
      id = c.reserve.pop();
    } else {
      if (c.deck.length === 0 && c.discard.length > 0) {
        c.deck = shuffle(state, c.discard);
        c.discard = [];
        log(state, 'Сброс замешан в колоду.', side);
      }
      id = c.deck.pop();
    }
    if (!id) return;
    c.hand.push({ uid: `c${state.nextCard++}`, cardId: id });
  }
}

/** Карта из руки стороны. */
function handCard(state: GameState, side: Side, uid: string): CardInst {
  const card = state.cards[side].hand.find((c) => c.uid === uid);
  if (!card) throw new Error('Такой карты нет в руке');
  return card;
}

/**
  Убрать сыгранную карту из руки. Тактика и реакция уходят в сброс и вернутся в колоду;
  выложенная рота и карта эшелона уходят из игры — подкрепления конечны.
*/
function spendCard(state: GameState, side: Side, card: CardInst, deployed = false) {
  const c = state.cards[side];
  c.hand = c.hand.filter((x) => x.uid !== card.uid);
  if (!card.free && !deployed) c.discard.push(card.cardId);
}

/** Цена карты в ⛽ для стороны (юниты — по национальному профилю, эшелон — бесплатно). */
export function cardCost(state: Pick<GameState, 'sides'>, side: Side, card: CardInst): number {
  if (card.free) return 0;
  const def = CARDS[card.cardId];
  return def.type === 'unit' ? nationalUnit(state.sides[side].nation, def.unitId!).cost : def.cost;
}

/** Сброс до лимита руки в конце хода: первыми уходят самые старые карты; карты эшелона в лимит не считаются. */
function trimHand(state: GameState, side: Side) {
  const c = state.cards[side];
  let extra = c.hand.filter((x) => !x.free).length - RULES.handLimit;
  if (extra <= 0) return;
  const dropped: string[] = [];
  c.hand = c.hand.filter((x) => {
    if (extra > 0 && !x.free) {
      extra -= 1;
      c.discard.push(x.cardId);
      dropped.push(CARDS[x.cardId].name);
      return false;
    }
    return true;
  });
  log(state, `Лимит руки: сброшено ${dropped.join(', ')}.`, side);
}

/** Эшелон (9.3): прибывает утром своего дня картами в руку с ценой 0 — игрок сам выбирает, куда выложить. */
function arriveEchelons(state: GameState, side: Side, day: number) {
  for (const e of scenarioOf(state).echelons) {
    if (e.day !== day || e.side !== side) continue;
    const names: string[] = [];
    for (const [role, count] of Object.entries(e.units)) {
      for (let i = 0; i < count; i++) {
        state.cards[side].hand.push({ uid: `c${state.nextCard++}`, cardId: role, free: true });
        names.push(nationalUnit(state.sides[side].nation, role).title);
      }
    }
    log(state, `${SIDE_NAMES[side]}: прибыл эшелон.`);
    log(state, `Эшелон в руке (бесплатно): ${names.join(', ')}.`, side);
  }
}

/* — Приказы — */

/** Хватает ли приказов на активацию клеток (по одному на клетку). */
export function ordersAvailable(state: GameState, keys: string[]): boolean {
  if (state.phase === 'prep') return true;
  return state.sides[state.active].orders >= keys.length;
}

function spendOrders(state: GameState, keys: string[]) {
  if (state.phase === 'prep') return;
  if (!ordersAvailable(state, keys)) throw new Error(keys.length > 1 ? `Нужно приказов: ${keys.length}` : 'Нет приказов');
  state.sides[state.active].orders -= keys.length;
}

/* — Боевой дух и победа (10) — */

function changeMorale(state: GameState, side: Side, delta: number, why: string) {
  state.morale[side] += delta;
  log(state, `Боевой дух: ${SIDE_NAMES[side]} ${delta > 0 ? '+' : ''}${delta} — ${why} (${state.morale[side]}).`);
}

function win(state: GameState, side: Side, reason: string) {
  if (state.winner) return;
  state.winner = { side, reason };
  state.phase = 'over';
  state.pending = null;
  log(state, `Победа: ${SIDE_NAMES[side]} — ${reason}.`);
}

/** Мгновенная победа: штаб захвачен или боевой дух ≤ 0. */
function checkInstantVictory(state: GameState) {
  if (state.winner) return;
  for (const t of state.map.tiles) {
    if (t.terrain !== 'hq') continue;
    const home: Side = t.coord.row === rearRow('attacker') ? 'attacker' : 'defender';
    if (t.owner !== home) return win(state, enemyOf(home), 'захвачен штаб противника');
  }
  for (const side of ['attacker', 'defender'] as Side[]) {
    if (state.morale[side] <= 0) return win(state, enemyOf(side), 'боевой дух противника сломлен');
  }
}

/** Цель Атакующего выполнена: город и, если они есть в сценарии, хотя бы одна высота. */
export function objectiveDone(state: GameState): boolean {
  const o = objectiveStatus(state);
  return o.city >= o.cityNeed && (o.heights >= 1 || scenarioOf(state).objectives.heights.length === 0);
}

/** Цель Атакующего: ≥3 из 4 клеток города и хотя бы одна высота. */
export function objectiveStatus(state: GameState): { city: number; cityNeed: number; heights: number } {
  const o = scenarioOf(state).objectives;
  const held = (keys: string[]) => keys.filter((k) => tileOf(state, k).owner === 'attacker').length;
  return { city: held(o.city), cityNeed: o.cityNeed, heights: held(o.heights) };
}

/**
  Ночная фаза (9.1): «потрёпан» снимается в спокойном тылу, без снабжения −1 HP,
  боевой дух за неснабжённые клетки и «наступление выдыхается», новая погода.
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
  for (const side of ['attacker', 'defender'] as Side[]) {
    const cut = new Set(state.units.filter((u) => u.side === side && !isAircraft(state, u) && !supplied[side].has(u.at)).map((u) => u.at));
    if (cut.size > 0) changeMorale(state, side, -Math.min(3, cut.size), `неснабжённые клетки (${cut.size})`);
  }
  if (state.capturesToday === 0) changeMorale(state, 'attacker', -1, 'наступление выдыхается: сутки без захватов');
  state.capturesToday = 0;
  state.weather = rollWeather(state);
  log(state, `Погода на сутки ${timeOf(state).day}: ${WEATHER_NAMES[state.weather]}.`);
}

/* — Урон и потери — */

function damage(state: GameState, unit: Unit, amount: number) {
  // Макет убирается от любого урона.
  unit.hp = unitDef(state, unit).kind === 'decoy' ? 0 : unit.hp - amount;
}

/** Следы боя на клетке; null — в этой партии их не ведут. */
function scarAt(state: GameState, key: string): Scar | null {
  if (!state.scars) return null;
  return (state.scars[key] ??= { craters: 0, burnt: 0, wrecks: [] });
}

/** Причины гибели, которые считаются котлом. */
const CAULDRON_REASONS = ['некуда отступить', 'без снабжения'];

/** Сколько потерянных наземных рот стоят стороне 1 боевого духа. */
export function moraleRate(state: GameState, side: Side): number {
  const per = scenarioOf(state).unitsPerMoralePoint ?? RULES.unitsPerMoralePoint;
  return typeof per === 'number' ? per : per[side];
}

function removeDead(state: GameState, reason: string) {
  const dead = state.units.filter((u) => u.hp <= 0);
  for (const u of dead) {
    const def = unitDef(state, u);
    log(state, def.kind === 'decoy' ? `Макет на ${u.at} раскрыт и убран.` : `Потеря: ${def.title} (${SIDE_NAMES[u.side]}) на ${u.at} — ${reason}.`);
  }
  for (const u of dead) if (unitDef(state, u).kind === 'vehicle') scarAt(state, u.at)?.wrecks.push(u.side);
  state.units = state.units.filter((u) => u.hp > 0);
  for (const side of ['attacker', 'defender'] as Side[]) {
    const fallen = dead.filter((u) => u.side === side && unitDef(state, u).kind !== 'decoy');
    const lost = fallen.length;
    // Дух падает за наземные роты: сбитый самолёт в счёт потерь идёт, а строя не ломает.
    const shot = fallen.filter((u) => isAircraft(state, u)).length;
    const planes = (state.stats.planes ??= { attacker: 0, defender: 0 });
    const per = moraleRate(state, side);
    const ground = state.stats.lost[side] - planes[side];
    state.stats.lost[side] += lost;
    planes[side] += shot;
    state.morale[side] -= Math.floor((ground + lost - shot) / per) - Math.floor(ground / per);
    if (CAULDRON_REASONS.includes(reason)) state.stats.cauldron += lost;
  }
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
  return true;
}

/** Техника, войдя в город или руины, останавливается. */
function stopsGroup(state: GameState, group: Unit[], tile: Tile): boolean {
  return TERRAIN[tile.terrain].vehicleAccess === 'stop' && hasKind(state, group, 'vehicle');
}

/** Во сколько шагов обходится клетка: лес, деревня и раскисшее в дождь поле — технике дороже. */
function stepCost(state: GameState, group: Unit[], tile: Tile): number {
  const mud = state.weather === 'rain' && tile.terrain === 'field';
  return (TERRAIN[tile.terrain].vehicleAccess === 'rough' || mud) && hasKind(state, group, 'vehicle') ? RULES.roughSteps : 1;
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
  if (u.reloadUntil >= state.turn) throw new Error(`${unitDef(state, u).title} перезаряжается и пропускает ход`);
}

function groupFor(state: GameState, unitIds: string[]): Unit[] {
  if (unitIds.length === 0) throw new Error('Не выбраны юниты');
  const group = unitIds.map((id) => findUnit(state, id));
  for (const u of group) {
    checkReady(state, u);
    if (dashed(state, u)) throw new Error(`${unitDef(state, u).title} уже ехал в этот ход: теперь может только атаковать`);
    if (u.at !== group[0].at) throw new Error('Вместе двигаются только юниты одной клетки');
  }
  return group;
}

/* — Удар с хода (командующий-танкист) — */

/** Танк в этот ход уже проехал и ещё не ударил. */
export function dashed(state: Pick<GameState, 'turn'>, u: Pick<Unit, 'dash'>): boolean {
  return u.dash === state.turn;
}

/** Штаб с хода не берут — ни пустой, ни занятый: у противника должен быть ход на ответ. */
export function dashStops(state: Pick<GameState, 'turn' | 'map'>, u: Pick<Unit, 'dash'>, target: string): boolean {
  return dashed(state, u) && tileOf(state, target).terrain === 'hq';
}

/** После марша танки командующего-танкиста ещё могут ударить, если рядом есть кого. */
function readyToDash(state: GameState, group: Unit[]) {
  if (state.sides[state.active].commander !== 'tanks') return;
  for (const u of group) {
    if (u.hp <= 0 || unitDef(state, u).kind !== 'vehicle') continue;
    u.dash = state.turn;
    u.acted = !neighbors(keyToCoord(u.at)).some((n) => {
      const key = coordToKey(n);
      return !dashStops(state, u, key) && groundAt(state, key).some((x) => x.side !== u.side);
    });
  }
}

/* — Движение — */

/** На сколько клеток группа ходит в этот ход: по самой медленной роте, с «Форсированным маршем» — на одну дальше. */
export function stepsOf(state: Pick<GameState, 'sides' | 'effects' | 'turn'>, group: Pick<Unit, 'side' | 'role'>[]): number {
  const base = Math.min(...group.map((u) => unitDef(state, u).move));
  const march = state.effects.march;
  return base > 0 && march?.turn === state.turn && march.side === group[0].side ? base + 1 : base;
}

/**
  Пути группы за один приказ: клетка → все клетки дороги, вместе с последней. Чего сторона не видит, то пути не мешает:
  иначе по недоступным клеткам читались бы скрытые роты. Наткнувшись на такую, группа остановится перед ней (см. march).
  Свои клетки группа проходит насквозь; на пустой клетке противника останавливается, а одни танки идут дальше — до RULES.tankPush клеток.
*/
function movePaths(state: GameState, group: Unit[]): Map<string, string[]> {
  const side = group[0].side;
  const start = group[0].at;
  const steps = stepsOf(state, group);
  const push = group.every((u) => unitDef(state, u).kind === 'vehicle') ? RULES.tankPush : 1;
  const reached = new Map<string, string[]>();
  if (steps < 1) return reached;
  const seen = new Set<string>();
  // По клеткам идём в порядке потраченных шагов: первый путь до клетки — самый короткий.
  const queue: { key: string; path: string[]; taken: number }[][] = Array.from({ length: steps + 1 }, () => []);
  queue[0].push({ key: start, path: [], taken: 0 });
  let visible: Set<string> | null = null;
  const foes = (key: string) => groundAt(state, key).some((u) => u.side !== side);
  for (let used = 0; used <= steps; used++) {
    for (const { key, path, taken } of queue[used]) {
      const mark = `${key}|${taken}`;
      if (seen.has(mark)) continue;
      seen.add(mark);
      const here = tileOf(state, key);
      if (key !== start) {
        const room = foes(key) ? TERRAIN[here.terrain].capacity : freeCapacity(state, key);
        if (!reached.has(key) && room >= group.length) reached.set(key, path);
        if (stopsGroup(state, group, here) || (here.owner !== side && taken >= push)) continue;
      }
      for (const n of neighbors(keyToCoord(key))) {
        const nk = coordToKey(n);
        const tile = tileAt(state.map, n);
        if (!canEnterTerrain(state, group, tile)) continue;
        if (path.includes(nk)) continue;
        const own = tile.owner === side;
        if (!own && taken >= push) continue;
        // Штаб с ходу не берут: в него входят только с соседней клетки, чтобы у противника был ход на ответ.
        if (!own && used > 0 && tile.terrain === 'hq') continue;
        // Соседнюю клетку роты прощупывают сами, дальние — только если их видно.
        if (!own && foes(nk) && (used === 0 || (visible ??= visibleTilesOf(state, side)).has(nk))) continue;
        // Первый шаг возможен всегда, даже если на трудную клетку хода не хватает.
        const cost = used === 0 ? Math.min(steps, stepCost(state, group, tile)) : stepCost(state, group, tile);
        queue[used + cost]?.push({ key: nk, path: [...path, nk], taken: own ? taken : taken + 1 });
      }
    }
  }
  return reached;
}

/**
  Куда может пойти выбранная клетка и кто именно пойдёт: рядом — все вместе, дальше — только те, кому хватает хода.
  Иначе танки, стоящие с пехотой, ходили бы её шагом.
*/
export function moveOptions(state: GameState, unitIds: string[]): Map<string, string[]> {
  // Танки, которые уже проехали и ждут удара, остальных не держат.
  const units = state.units.filter((u) => unitIds.includes(u.id) && !dashed(state, u));
  const out = new Map<string, string[]>();
  const pace = (u: Unit) => stepsOf(state, [u]);
  for (const min of [...new Set(units.map(pace))].sort((a, b) => a - b)) {
    const ids = units.filter((u) => pace(u) >= min).map((u) => u.id);
    for (const key of moveTargets(state, ids)) if (!out.has(key)) out.set(key, ids);
  }
  return out;
}

/** Клетки, куда группа может дойти за один приказ. */
export function moveTargets(state: GameState, unitIds: string[]): Set<string> {
  let group: Unit[];
  try {
    group = groupFor(state, unitIds);
  } catch {
    return new Set();
  }
  if (!ordersAvailable(state, [group[0].at])) return new Set();
  return new Set(movePaths(state, group).keys());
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
  if (tile.build) delete tile.build;
  const loser = tile.owner;
  tile.owner = side;
  if (side === 'attacker') state.capturesToday += 1;
  removeDead(state, 'подрыв на минах');
  if (loser && tile.keyPoint) {
    changeMorale(state, loser, -2, `потеряна ключевая точка ${key}`);
    changeMorale(state, side, 1, `взята ключевая точка ${key}`);
  }
  if (loser && (airfieldAt(state, key) || tile.terrain === 'command')) {
    changeMorale(state, loser, -2, `захвачен ${airfieldAt(state, key) ? 'аэродром' : 'КП'} ${key}`);
  }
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
    // Резерв приходит со своего края карты или по железной дороге — а не сразу к линии боя.
    if (Math.abs(t.coord.row - rearRow(side)) < RULES.arrivalRows || t.terrain === 'station') out.add(key);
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

/**
  Сколько прочности удачная атака снимает со всей клетки: чем больше рот бьёт, тем больше урон.
  Отбитая и разбитая атаки считаются отдельно. halved — «Ни шагу назад».
*/
export function assaultDamage(outcome: CombatOutcome, companies: number, rear: number, halved = false): number {
  if (outcome === 'routedAttack' || outcome === 'repelled') return 0;
  const { brokenDamage, routDamage, rearDamage } = RULES.combat;
  const full = companies * (outcome === 'rout' ? routDamage : brokenDamage) + rear * rearDamage;
  return halved ? Math.ceil(full / 2) : full;
}

/** Вклад одного атакующего юнита с модификаторами (минимум 0). */
export function unitAttackValue(
  state: Pick<GameState, 'sides' | 'round' | 'weather'>,
  unit: Pick<Unit, 'side' | 'role' | 'battered' | 'veteran'>,
  target: Tile,
  supplied: boolean,
  nightAttack = false,
): number {
  const def = unitDef(state, unit);
  let v = def.attack ?? 0;
  if (def.kind === 'vehicle') v += vehicleMod(state, target);
  if (def.traits?.includes('assault') && ['city', 'ruins', 'village'].includes(target.terrain)) v += 2;
  if (unit.veteran) v += 1;
  if (unit.battered) v -= 1;
  if (!supplied) v -= 1;
  if (isNight(state) && !nightAttack) v -= 1;
  return Math.max(0, v);
}

/** Модификатор техники по местности; в дождь поле не даёт +2. */
export function vehicleMod(state: Pick<GameState, 'weather'>, target: Pick<Tile, 'terrain'>): number {
  const mod = TERRAIN[target.terrain].vehicleAttackMod;
  return state.weather === 'rain' && target.terrain === 'field' ? Math.min(0, mod) : mod;
}

/** Действует ли «Ночная атака» стороны в этот ход. */
export function hasNightAttack(state: Pick<GameState, 'effects' | 'turn'>, side: Side): boolean {
  return state.effects.nightAttack[side] === state.turn;
}

/** Оборона клетки по известному составу защитников. */
export function defenseValue(
  state: Pick<GameState, 'sides'>,
  defenders: (Pick<Unit, 'side' | 'role'> & { hp?: number | null })[],
  target: Tile,
  vehiclesAttack: boolean,
  supplied: boolean,
): number {
  let v = 0;
  let holds = false;
  for (const d of defenders) {
    const def = unitDef(state, d);
    v += unitDefense(state, d);
    if (def.kind === 'infantry' || def.kind === 'gun') holds = true;
    if (vehiclesAttack && def.traits?.includes('antitank')) v += RULES.combat.antitank;
  }
  if (holds) v += TERRAIN[target.terrain].defenseBonus;
  if (target.forts.includes('trench')) v += 1;
  if (target.forts.includes('bunker')) v += 2;
  if (!supplied) v -= 1;
  return Math.max(0, v);
}

/** Из чего сложилась оборона — для журнала после боя. */
function defenseParts(
  state: GameState,
  defenders: Unit[],
  target: Tile,
  vehiclesAttack: boolean,
  supplied: boolean,
  support: Unit[],
  reactionBonus: number,
): string[] {
  const parts = defenders.map((d) => {
    const def = unitDef(state, d);
    const own = unitDefense(state, d);
    return `${def.title} ${own}${own < def.defense ? ` (потрёпана, ${d.hp}/${def.hp})` : ''}${vehiclesAttack && def.traits?.includes('antitank') ? ` +${RULES.combat.antitank} против техники` : ''}`;
  });
  const holds = defenders.some((d) => ['infantry', 'gun'].includes(unitDef(state, d).kind));
  const bonus = TERRAIN[target.terrain].defenseBonus;
  if (holds && bonus) parts.push(`${TERRAIN[target.terrain].name.toLowerCase()} +${bonus}`);
  if (target.forts.includes('trench')) parts.push('окоп +1');
  if (target.forts.includes('bunker')) parts.push('ДОТ +2');
  if (!supplied) parts.push('без снабжения −1');
  for (const b of support) parts.push(`${unitDef(state, b).title} с ${b.at} +${unitDef(state, b).support ?? 0}`);
  if (reactionBonus) parts.push(`реакция +${reactionBonus}`);
  return parts;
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
    if (dashStops(state, u, action.target)) throw new Error('Штаб с хода не берут: атаковать его можно в следующий ход');
    if (!neighbors(targetCoord).some((n) => coordToKey(n) === u.at)) {
      throw new Error(`${unitDef(state, u).title} не стоит рядом с ${action.target}`);
    }
  }
  const sources = [...new Set(units.map((u) => u.at))];
  if (!ordersAvailable(state, sources)) throw new Error(`Нужно приказов: ${sources.length}`);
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

function resolveAttack(state: GameState, action: AttackAction, reaction: string | null) {
  const side = state.active;
  const enemy = enemyOf(side);
  const { units: group, sources, target } = attackGroup(state, action);
  let units = group;
  const supplied = { [side]: suppliedTiles(state.map, side), [enemy]: suppliedTiles(state.map, enemy) } as Record<Side, Set<string>>;
  const defenders = groundAt(state, action.target).filter((u) => u.side === enemy);
  const names = units.map((u) => unitDef(state, u).title).join(', ');

  spendOrders(state, sources);
  for (const u of units) u.acted = true;

  // «Отход на запасные позиции»: защитники уходят до боя без потерь и оставляют за собой мины.
  if (reaction === 'fallBack') {
    for (const u of units) reveal(state, u);
    log(state, `${names} атакуют ${action.target}: Оборона отходит на запасные позиции.`);
    retreat(state, defenders, action.target, supplied[enemy]);
    if (!target.forts.includes('mines')) target.forts.push('mines');
    if (action.occupy !== false) occupy(state, units, target);
    return;
  }

  // «Контратака»: защитники бьют первыми, погибшие в атаке уже не участвуют.
  if (reaction === 'counterattack') {
    for (const u of units) reveal(state, u);
    distribute(state, units, COUNTERATTACK_DAMAGE);
    log(state, `Контратака на ${action.target}: атакующие теряют ${COUNTERATTACK_DAMAGE} прочности ещё до боя.`);
    units = units.filter((u) => u.hp > 0);
    removeDead(state, 'контратака');
    if (units.length === 0) {
      log(state, `${names} атакуют ${action.target}: атака сорвана контратакой.`);
      return;
    }
  }

  const vehicles = hasKind(state, units, 'vehicle');
  const night = hasNightAttack(state, side);
  const ownSupport = supportUnits(state, side, action.target);
  const enemySupport = RULES.combat.defenseSupport ? supportUnits(state, enemy, action.target) : [];
  const overrun = overrunBonus(state, units, defenders, target);
  const angle = angleBonus(
    enemy,
    units.map((u) => u.at),
    action.target,
  );
  const cards = cardAttackBonus(state, side, units.length, angle);
  const supportSum = (list: Unit[]) =>
    Math.min(
      RULES.combat.supportCap,
      list.reduce((sum, b) => sum + (unitDef(state, b).support ?? 0), 0),
    );
  const attack =
    units.reduce((sum, u) => sum + unitAttackValue(state, u, target, supplied[side].has(u.at), night), 0) +
    supportSum(ownSupport) +
    overrun +
    angle.attack +
    cards.surprise +
    cards.flank;
  const reactionBonus = reaction ? (REACTION_DEFENSE[reaction] ?? 0) : 0;
  const defense =
    defenseValue(state, defenders, target, vehicles, supplied[enemy].has(action.target)) + supportSum(enemySupport) + angle.defense + reactionBonus;
  const diff = attack - defense;
  const outcome = defenders.every((d) => unitDef(state, d).kind === 'decoy') ? 'rout' : outcomeOf(diff);

  const scar = scarAt(state, action.target);
  if (scar) scar.burnt += 1;
  for (const b of [...ownSupport, ...enemySupport]) b.supportedTurn = state.turn;
  for (const u of [...units, ...defenders, ...ownSupport, ...enemySupport]) reveal(state, u);
  const supportNote = (list: Unit[]) => (list.length ? ` (поддержка ${supportSum(list)})` : '');
  const reactionNote = reaction ? `, «${CARDS[reaction].name}»` : '';
  const attackNotes = [
    ownSupport.length ? `поддержка ${supportSum(ownSupport)}` : '',
    overrun ? `танки давят пехоту +${overrun}` : '',
    angle.flank ? `с фланга +${angle.flank * RULES.combat.flank}` : '',
    angle.rear ? `с тыла +${angle.rear * RULES.combat.rear}` : '',
    cards.surprise ? `внезапная атака +${cards.surprise}` : '',
    cards.flank ? `обходной манёвр +${cards.flank}` : '',
  ].filter(Boolean);
  const attackNote = attackNotes.length ? ` (${attackNotes.join(', ')})` : '';
  log(
    state,
    `${names} атакуют ${action.target}: атака ${attack}${attackNote} против ${defense}${supportNote(enemySupport)}${reactionNote} — ${OUTCOME_NAMES[outcome]}.`,
  );
  log(
    state,
    `Оборона ${action.target}: ${[...defenseParts(state, defenders, target, vehicles, supplied[enemy].has(action.target), enemySupport, reactionBonus), ...(angle.defense ? [`удар в лоб +${angle.defense}`] : [])].join(', ')}.`,
  );

  if (outcome === 'routedAttack' || outcome === 'repelled') {
    // Разбитая атака — каждая рота −1; отбитая — на всех вместе по 1 HP на каждые две роты.
    if (outcome === 'routedAttack') for (const u of units) damage(state, u, 1);
    else distribute(state, units, Math.ceil(units.length / RULES.combat.repelledPer));
    for (const u of units) u.battered = true;
    // Отбитая атака всё равно бьёт по обороне: 1 урона самой ценной роте.
    if (outcome === 'repelled') distribute(state, defenders, 1);
    removeDead(state, OUTCOME_NAMES[outcome]);
    return;
  }

  // Оборона сломлена или разгром.
  // Урон идёт на всю клетку, а не каждой роте: одна рота не выбьет сразу две. Макеты рассыпаются сами.
  const real = defenders.filter((d) => unitDef(state, d).kind !== 'decoy');
  for (const d of defenders) if (!real.includes(d)) damage(state, d, d.hp);
  distribute(state, real, assaultDamage(outcome, units.length, angle.rear, reaction === 'noStepBack'));
  if (outcome === 'broken') for (const d of real) d.battered = true;
  removeDead(state, 'бой');
  for (const u of units) u.battered = true;
  // «Ни шагу назад»: защитники не отступают, клетку берут, только если все они погибли.
  if (reaction === 'noStepBack') {
    if (defenders.some((d) => d.hp > 0)) {
      log(state, `Защитники ${action.target} стоят насмерть.`);
      return;
    }
  } else {
    retreat(
      state,
      defenders.filter((d) => d.hp > 0),
      action.target,
      supplied[enemy],
    );
  }
  if (action.occupy === false) return;
  occupy(state, units, target);
}

/** Победители входят на взятую клетку: сначала пехота, без неё техника в город не войдёт. */
function occupy(state: GameState, units: Unit[], target: Tile) {
  const key = coordToKey(target.coord);
  const entering: Unit[] = [];
  let room = freeCapacity(state, key);
  const order = [...units].sort((a, b) => Number(unitDef(state, a).kind === 'vehicle') - Number(unitDef(state, b).kind === 'vehicle'));
  for (const u of order) {
    if (room === 0 || u.hp <= 0) continue;
    if (!canEnterTerrain(state, [...entering, u], target)) continue;
    entering.push(u);
    room -= 1;
  }
  if (entering.length === 0) return;
  for (const u of entering) {
    u.at = key;
    u.moved = true;
  }
  log(state, `${SIDE_NAMES[entering[0].side]} занимает ${key}.`);
  enterEnemyTile(state, entering, key);
}

/* — Реакции (4.3) — */

/** Сколько реакция добавляет к обороне. */
export const REACTION_DEFENSE: Record<string, number> = { noStepBack: 2, barrage: 3, counterattack: 1 };
/** Сколько прочности «Контратака» снимает с атакующих до боя. */
export const COUNTERATTACK_DAMAGE = 2;

/** Почему Оборона не может сыграть реакцию на эту атаку (или null). */
export function reactionBlock(state: GameState, card: CardInst, action: AttackAction): string | null {
  const side = enemyOf(state.active);
  const def = CARDS[card.cardId];
  if (def.type !== 'reaction') return 'Это не реакция';
  if (hasNightAttack(state, state.active)) return 'Внезапная атака: ответить нельзя';
  if (cardCost(state, side, card) > state.sides[side].supply) return 'Не хватает снабжения';
  if (card.cardId === 'barrage' && supportUnits(state, side, action.target).length === 0) {
    return 'Нет своей батареи в дальности со свободной поддержкой';
  }
  if (card.cardId === 'fallBack') {
    const defenders = groundAt(state, action.target).filter((u) => u.side === side);
    const probe = structuredClone(state);
    retreat(
      probe,
      probe.units.filter((u) => defenders.some((d) => d.id === u.id)),
      action.target,
      new Set(),
    );
    if (probe.units.length < state.units.length) return 'Некуда отходить';
  }
  return null;
}

/** Реакции в руке Обороны на ожидающую атаку. */
export function reactionOptions(state: GameState): { card: CardInst; block: string | null }[] {
  if (!state.pending) return [];
  const side = enemyOf(state.active);
  return state.cards[side].hand
    .filter((c) => CARDS[c.cardId].type === 'reaction')
    .map((card) => ({ card, block: reactionBlock(state, card, state.pending!.action) }));
}

/**
  Куда рота может отойти: ближайшие свои клетки со свободным местом. Соседние забиты — отходит дальше
  в тыл сквозь своих; пусто — рота в котле.
*/
function retreatCells(state: GameState, u: Unit, from: string): string[] {
  const seen = new Set([from]);
  let edge = [from];
  while (edge.length > 0) {
    const next: string[] = [];
    for (const at of edge) {
      for (const k of neighbors(keyToCoord(at)).map(coordToKey)) {
        const t = tileOf(state, k);
        if (seen.has(k) || t.owner !== u.side || !canRetreatTo(unitDef(state, u).kind, t)) continue;
        seen.add(k);
        next.push(k);
      }
    }
    const free = next.filter((k) => freeCapacity(state, k) > 0);
    if (free.length > 0) return free;
    edge = next;
  }
  return [];
}

/** Пройдёт ли рота через клетку, отступая: техника не идёт только в болото и реку. */
export function canRetreatTo(kind: UnitDef['kind'], tile: Tile): boolean {
  const def = TERRAIN[tile.terrain];
  return def.capacity > 0 && (kind !== 'vehicle' || def.vehicleAccess !== 'no');
}

/** Отступление (6.3): предпочтительно на снабжённую клетку; некуда — юнит уничтожен (котёл). */
function retreat(state: GameState, units: Unit[], from: string, supplied: Set<string>) {
  for (const u of units) {
    const options = retreatCells(state, u, from).sort(
      (a, b) => Number(supplied.has(b)) - Number(supplied.has(a)) || freeCapacity(state, b) - freeCapacity(state, a),
    );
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
  const support = (list: Unit[]) =>
    Math.min(
      RULES.combat.supportCap,
      list.reduce((sum, b) => sum + (unitDef(state, b).support ?? 0), 0),
    );
  const attackSupport = support(supportUnits(state, side, action.target));
  const defenseSupport = RULES.combat.defenseSupport ? support(supportUnits(state, enemy, action.target)) : 0;
  const night = hasNightAttack(state, side);
  const angle = angleBonus(
    enemy,
    units.map((u) => u.at),
    action.target,
  );
  const cards = cardAttackBonus(state, side, units.length, angle);
  const attack =
    units.reduce((sum, u) => sum + unitAttackValue(state, u, target, ownSupply.has(u.at), night), 0) +
    attackSupport +
    overrunBonus(state, units, defenders, target) +
    angle.attack +
    cards.surprise +
    cards.flank;
  const defense =
    defenseValue(state, defenders, target, hasKind(state, units, 'vehicle'), suppliedTiles(state.map, enemy).has(action.target)) +
    defenseSupport +
    angle.defense;
  return { attack, defense, diff: attack - defense, outcome: outcomeOf(attack - defense), attackSupport, defenseSupport };
}

/** Клетки противника, которые выбранные юниты могут атаковать. */
export function attackTargets(state: GameState, unitIds: string[]): Set<string> {
  const out = new Set<string>();
  const units = unitIds.map((id) => state.units.find((u) => u.id === id)).filter((u): u is Unit => !!u);
  const ready = units.filter((u) => u.side === state.active && !u.acted && canAttack(state, u) && ordersAvailable(state, [u.at]));
  for (const u of ready) {
    for (const n of neighbors(keyToCoord(u.at))) {
      const key = coordToKey(n);
      if (!dashStops(state, u, key) && groundAt(state, key).some((x) => x.side !== state.active)) out.add(key);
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
  if (u.reloadUntil >= state.turn) return `${title} перезаряжается`;
  if (state.phase === 'prep') return null;
  if (!suppliedTiles(state.map, u.side).has(u.at) && u.firedTurn > 0 && u.firedTurn === state.turn - 2) {
    return `${title} без снабжения: стреляет через ход`;
  }
  return null;
}

/** Клетки, по которым могут ударить выбранные батареи (все должны дотягиваться). */
export function fireTargets(state: GameState, unitIds: string[], visible?: Set<string>): Set<string> {
  const out = new Set<string>();
  const batteries = unitIds.map((id) => state.units.find((u) => u.id === id)).filter((u): u is Unit => !!u && isBattery(state, u));
  if (batteries.length === 0 || batteries.some((b) => fireBlock(state, b))) return out;
  if (new Set(batteries.map((b) => b.at)).size > 1 || !ordersAvailable(state, [batteries[0].at])) return out;
  // Артподготовка бьёт без требования обзора.
  const prep = state.phase === 'prep';
  const seen = visible ?? visibleTilesOf(state, state.active);
  const from = keyToCoord(batteries[0].at);
  const range = Math.min(...batteries.map((b) => unitDef(state, b).range ?? 0));
  for (const t of state.map.tiles) {
    const key = coordToKey(t.coord);
    // Река — цель, только если на ней чужая стройка понтона.
    const enemyBuild = !!t.build && t.build.side !== state.active;
    if (t.owner === state.active || (TERRAIN[t.terrain].capacity === 0 && !enemyBuild)) continue;
    if (distance(from, t.coord) > range || isSmoked(state, key)) continue;
    if (prep || seen.has(key) || INFRASTRUCTURE.includes(t.terrain)) out.add(key);
  }
  return out;
}

/** Урон одной батареи по клетке: огонь − укрытие (местность, окоп, ДОТ), минимум 1. */
export function fireDamage(state: Pick<GameState, 'sides'>, battery: Pick<Unit, 'side' | 'role'>, target: Tile): number {
  const fire = unitDef(state, battery).fire ?? 0;
  const cover = TERRAIN[target.terrain].cover + (target.forts.includes('trench') ? 1 : 0) + (target.forts.includes('bunker') ? 1 : 0);
  return Math.max(1, fire - cover);
}

/** Командующий-артиллерист: на сколько больше снимет следующий залп стороны. */
export function volleyBonus(state: Pick<GameState, 'sides' | 'effects'>, side: Side): number {
  return state.sides[side].commander === 'guns' && !state.effects.volley ? FIRST_VOLLEY : 0;
}

/** Урон всего залпа: батареи одной клетки по одной цели. */
export function volleyDamage(state: Pick<GameState, 'sides' | 'effects'>, batteries: Pick<Unit, 'side' | 'role'>[], target: Tile): number {
  if (batteries.length === 0) return 0;
  return batteries.reduce((sum, b) => sum + fireDamage(state, b, target), volleyBonus(state, batteries[0].side));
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

/**
  Удар одного самолёта: по 1 прочности со стольких рот, начиная с самой дорогой. Следующий самолёт бьёт заново,
  поэтому эскадрилья снимает с роты столько, сколько самолётов до неё дошло. Возвращает, сколько снято.
*/
function distributeAir(state: GameState, units: Unit[], amount: number): number {
  const order = units
    .filter((u) => u.hp > 0)
    .sort((a, b) => unitDef(state, b).cost - unitDef(state, a).cost || a.id.localeCompare(b.id))
    .slice(0, amount);
  for (const u of order) damage(state, u, 1);
  return order.length;
}

/** Прочность рот на клетке после такого урона — для прогноза, состояние не меняется. */
export function hpAfterHit(state: GameState, key: string, amount: number, air = false): Map<string, number> {
  const copy = structuredClone(state);
  const units = groundAt(copy, key);
  if (air) distributeAir(copy, units, amount);
  else distribute(copy, units, amount);
  return new Map(units.map((u) => [u.id, Math.max(0, u.hp)]));
}

/** Мост или понтон → река; кто стоял на переправе — отходит к своим, а если некуда — гибнет. Взорванный мост сапёры могут восстановить. */
function destroyCrossing(state: GameState, key: string) {
  const tile = tileOf(state, key);
  const bridge = tile.terrain === 'bridge';
  tile.terrain = 'river';
  tile.owner = null;
  tile.forts = [];
  tile.blownBridge = bridge;
  log(state, `${bridge ? 'Мост' : 'Переправа'} ${key} взорван${bridge ? '' : 'а'}.`);
  removeDead(state, 'удар по переправе');
  const stranded = groundAt(state, key);
  if (stranded.length > 0) retreat(state, stranded, key, suppliedTiles(state.map, stranded[0].side));
}

/** Огонь по стройке сапёров противника сбрасывает её прогресс. */
function stopBuild(state: GameState, key: string) {
  const tile = tileOf(state, key);
  if (!tile.build || tile.build.side === state.active) return;
  log(state, `Огонь сорвал стройку на ${key}: ${tile.build.what === 'pontoon' ? 'понтон' : 'полевой аэродром'} придётся начинать заново.`);
  delete tile.build;
}

const FORT_REMOVAL_ORDER = ['bunker', 'trench', 'obstacle', 'mines'] as const;

/** Тяжёлый огонь по объекту и укреплениям (6.4, 7.5). */
function heavyHit(state: GameState, key: string, fromAir = false) {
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
  } else if (tile.terrain === 'bridge' || tile.terrain === 'pontoon') {
    destroyCrossing(state, key);
  } else if (airfieldAt(state, key)) {
    strikeAirfield(state, key, fromAir);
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
  const total = volleyDamage(state, batteries, target);
  state.effects.volley = true;
  const prep = state.phase === 'prep';
  spendOrders(state, [batteries[0].at]);
  for (const b of batteries) {
    b.acted = true;
    // Выстрел в артподготовку не мешает поддержке в первом ходу.
    if (!prep) b.firedTurn = state.turn;
    reveal(state, b);
    // Перезарядка: батарея пропускает свои следующие ходы (реактивная — на один больше).
    if (!prep) b.reloadUntil = nextTurnOf(state, side) + 2 * (RULES.fireReload - 1 + (unitDef(state, b).rocket ? 1 : 0));
  }
  const scar = scarAt(state, action.target);
  if (scar) scar.craters += batteries.reduce((sum, b) => sum + (unitDef(state, b).fire ?? 1), 0);
  const names = batteries.map((b) => unitDef(state, b).title).join(', ');
  distribute(state, victims, total);
  log(state, `${prep ? 'Артподготовка. ' : ''}${names}: огонь по ${action.target}, урон ${total}.`);
  stopBuild(state, action.target);

  if (batteries.some((b) => unitDef(state, b).heavy)) heavyHit(state, action.target);
  if (batteries.some((b) => unitDef(state, b).rocket)) {
    const near = neighbors(keyToCoord(action.target))
      .map((n) => groundAt(state, coordToKey(n)).filter((u) => u.side !== side))
      .filter((list) => list.length > 0)
      .sort((a, b) => b.length - a.length)
      .slice(0, RULES.rocketSplash);
    for (const list of near) distribute(state, list, 1);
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
    if (u.reloadUntil >= state.turn) return false;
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

/** Самолёт готов: в этот ход ещё не действовал. */
export function planeReady(_state: Pick<GameState, 'turn'>, u: Unit): boolean {
  return !u.acted;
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

/** Удар по аэродрому: он повреждён. Самолёты на земле бьют только бомбардировщики (−1), артиллерия их не трогает. */
function strikeAirfield(state: GameState, key: string, fromAir: boolean) {
  damageAirfield(state, key);
  if (!fromAir) {
    log(state, `Аэродром ${key} повреждён.`);
    return;
  }
  distributeAir(state, planesAt(state, key), Infinity);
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
    if (u.acted) throw new Error(`${unitDef(state, u).title} уже действовал в этот ход`);
  }
  return group;
}

/** Сколько приказов стоит вылет: у командующего-лётчика — ни одного. */
export function sortieCost(state: Pick<GameState, 'sides'>, side: Side): number {
  return state.sides[side].commander === 'air' ? 0 : 1;
}

/** Сила истребителя в воздушном бою. Кто взлетел раньше и над чьей землёй бой, не важно: иначе выигрывает тот, кто первым поднял патруль. */
export function airForce(state: GameState, u: Unit): { label: string; value: number }[] {
  return [
    { label: 'прочность', value: u.hp },
    ...(state.sides[u.side].commander === 'air' && u.side === state.active ? [{ label: 'командующий', value: ACE_FORCE }] : []),
  ];
}

/** Больше этого истребитель за один бой не теряет. */
const MAX_AIR_LOSS = 2;

/** Воздушный бой: слабый теряет разницу сил и садится, сильный остаётся в небе цел. Поровну — оба теряют по 1. */
export function clashOf(state: GameState, own: Unit, foe: Unit): Clash {
  const force = (u: Unit) => airForce(state, u).reduce((sum, p) => sum + p.value, 0);
  const [a, b] = [force(own), force(foe)];
  const loss = (gap: number) => (gap === 0 ? 1 : Math.max(0, Math.min(MAX_AIR_LOSS, gap)));
  return { own: a, foe: b, ownLoss: loss(b - a), foeLoss: loss(a - b) };
}

/** Нанести потери воздушного боя: проигравший садится и до нового взлёта никого не прикрывает. */
function resolveClash(state: GameState, own: Unit, foe: Unit, at: string, c: Clash) {
  const title = (u: Unit) => unitDef(state, u).title;
  damage(state, own, c.ownLoss);
  damage(state, foe, c.foeLoss);
  const [loser, loss] = c.own < c.foe ? [own, c.ownLoss] : [foe, c.foeLoss];
  const end =
    c.own === c.foe ? 'силы равны, оба теряют 1' : loser.hp <= 0 ? `${title(loser)} сбит` : `${title(loser)} теряет ${loss} и садится, прочность ${loser.hp}`;
  if (c.own !== c.foe) loser.patrol = null;
  log(state, `Воздушный бой над ${at}: ${title(own)} ${c.own} против ${title(foe)} ${c.foe} — ${end}.`);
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
  if (sortieCost(state, side) > 0 && !ordersAvailable(state, [group[0].at])) return out;
  const af = airfieldAt(state, group[0].at);
  if (!af || !airfieldWorks(state, af, side)) return out;
  const roles = group.map((u) => unitDef(state, u).airRole);
  const seen = visible ?? visibleTilesOf(state, side);
  const from = keyToCoord(af.at);
  const radius = Math.min(...group.map((u) => airRadius(state, u)));
  for (const t of state.map.tiles) {
    const key = coordToKey(t.coord);
    if (t.owner === side || distance(from, t.coord) > radius || isSmoked(state, key)) continue;
    // Пустую реку бомбить незачем: цель на ней — только чужая стройка понтона. Разведчик летит куда угодно.
    const empty = !t.build && groundAt(state, key).length === 0;
    if (TERRAIN[t.terrain].capacity === 0 && empty && !roles.includes('recon')) continue;
    // Лётчики ищут цель сами: бить можно по любой вражеской клетке в радиусе, не только по видимой с земли.
    if (t.owner || seen.has(key) || roles.includes('recon')) out.add(key);
  }
  return out;
}

/** Радиус самолёта с учётом облачности. */
export function airRadius(state: GameState, u: Unit): number {
  return (unitDef(state, u).radius ?? 0) - (state.weather === 'cloudy' || state.weather === 'fog' ? 1 : 0);
}

/** Истребители стороны, которые сейчас в воздухе: зона назначена, аэродром работает, на штурмовку не улетали. */
export function patrolsOf(state: GameState, side: Side): Unit[] {
  return state.units.filter((u) => {
    if (u.side !== side || !u.patrol || u.hp <= 0 || (u.awayUntil ?? 0) >= state.turn || unitDef(state, u).airRole !== 'fighter') return false;
    const af = airfieldAt(state, u.at);
    return !!af && airfieldWorks(state, af, side);
  });
}

/** Зенитки стороны, которые достают до самолётов над этой клеткой. */
export function flakOver<T extends Pick<ViewUnit, 'side' | 'role' | 'at'>>(state: Pick<GameState, 'sides'>, units: T[], side: Side, target: string): T[] {
  return units.filter(
    (u) =>
      u.side === side &&
      !!u.role &&
      !!unitDef(state, { side, role: u.role }).traits?.includes('antiair') &&
      distance(keyToCoord(u.at), keyToCoord(target)) <= RULES.flakRadius,
  );
}

/** Чужие патрули, чей самолёт кружит внутри зоны с центром в этой точке: с ближайшим из них и будет бой. */
export function patrolRivals(state: GameState, side: Side, at: string): Unit[] {
  const far = (u: Unit) => distance(keyToCoord(u.patrol!.at), keyToCoord(at));
  return patrolsOf(state, enemyOf(side))
    .filter((u) => inPatrolZone({ at }, u.patrol!.at))
    .sort((a, b) => far(a) - far(b) || b.hp - a.hp);
}

/** Истребитель занял зону, где уже кружит чужой: воздушный бой. */
function dogfight(state: GameState, own: Unit, foe: Unit) {
  const at = foe.patrol!.at;
  const c = clashOf(state, own, foe);
  (state.dogfights ??= []).push({ own: own.id, foe: foe.id, at, clash: c });
  resolveClash(state, own, foe, at, c);
  own.acted = true;
  // Поровну: оба связаны боем и налётов в этот ход уже не перехватят. Победитель свободен.
  if (c.own === c.foe) own.airFight = foe.airFight = state.turn;
  removeDead(state, 'воздушный бой');
}

/** Начало раунда: самолёты, которые стоят на земле, чинятся. Патруль в небе и те, кто летал на удар, — нет. */
function repairPlanes(state: GameState) {
  for (const u of state.units) {
    if (!isAircraft(state, u)) continue;
    const def = unitDef(state, u);
    const af = airfieldAt(state, u.at);
    const flying = def.airRole === 'fighter' ? !!u.patrol : u.acted;
    if (flying || u.hp >= def.hp || !af || !airfieldWorks(state, af, u.side)) continue;
    u.hp += 1;
    log(state, `${def.title} на ${u.at}: ремонт, прочность ${u.hp} из ${def.hp}.`, u.side);
  }
}

/** Истребители стороны, чья зона накрывает клетку: чужие налёты перехватывают, свои — прикрывают. Кто уже дрался в этот ход, второй раз не дерётся. */
export function interceptors(state: GameState, side: Side, target: string): Unit[] {
  return patrolsOf(state, side).filter((u) => u.airFight !== state.turn && inPatrolZone(u.patrol!, target));
}

/** Куда можно поставить центр зоны: любая клетка в радиусе полёта от рабочего аэродрома. */
export function patrolTargets(state: GameState, unitId: string): Set<string> {
  const out = new Set<string>();
  const u = state.units.find((x) => x.id === unitId);
  if (!u || u.side !== state.active || u.acted || unitDef(state, u).airRole !== 'fighter') return out;
  const af = airfieldAt(state, u.at);
  if (!af || !airfieldWorks(state, af, u.side)) return out;
  for (const t of state.map.tiles) if (distance(keyToCoord(u.at), t.coord) <= airRadius(state, u)) out.add(coordToKey(t.coord));
  return out;
}

/** Можно ли сейчас посадить патруль: на земле истребитель чинится, но до следующего взлёта никого не прикрывает. */
export function canLand(state: GameState, unitId: string): boolean {
  const u = state.units.find((x) => x.id === unitId);
  return !!u && !!u.patrol && !u.acted && u.side === state.active && patrolsOf(state, u.side).includes(u);
}

function resolveLand(state: GameState, unitId: string) {
  if (!canLand(state, unitId)) throw new Error('Этот истребитель сейчас не посадить');
  const u = findUnit(state, unitId);
  u.patrol = null;
  u.acted = true;
  log(state, `${unitDef(state, u).title} сел на ${u.at}.`, u.side);
}

function resolvePatrol(state: GameState, unitId: string, at: string) {
  const u = findUnit(state, unitId);
  if (u.side !== state.active) throw new Error('Это не ваш самолёт');
  if (unitDef(state, u).airRole !== 'fighter') throw new Error('Патрулируют только истребители');
  if (u.acted) throw new Error(`${unitDef(state, u).title} уже действовал в этот ход`);
  if (!patrolTargets(state, unitId).has(at)) throw new Error(`До ${at} истребителю отсюда не долететь`);
  const foe = patrolRivals(state, u.side, at)[0];
  u.patrol = { at };
  log(state, `${unitDef(state, u).title} патрулирует: ${patrolName(u.patrol)}.`);
  if (foe) dogfight(state, u, foe);
}

export interface AirBattle {
  /** Перехватчик и тот, кто принял бой на себя. */
  duels: { foe: Unit; escort: Unit; clash: Clash }[];
  /** Перехватчик и самолёт, который он не пустил к цели. */
  turned: { foe: Unit; plane: Unit }[];
}

/** Кто с кем встретится над целью: сначала перехватчиков связывает прикрытие, остальные заворачивают самые дорогие ударные самолёты. */
export function airBattle(state: GameState, group: Unit[], target: string): AirBattle {
  const side = group[0].side;
  const strong = (a: Unit, b: Unit) => b.hp - a.hp;
  const foes = interceptors(state, enemyOf(side), target).sort(strong);
  const fighter = (u: Unit) => unitDef(state, u).airRole === 'fighter';
  const escorts = [...interceptors(state, side, target).filter((u) => !group.some((g) => g.id === u.id)), ...group.filter(fighter)].sort(strong);
  const prey = group.filter((u) => !fighter(u)).sort((a, b) => unitDef(state, b).cost - unitDef(state, a).cost);
  return {
    duels: foes.slice(0, escorts.length).map((foe, i) => ({ foe, escort: escorts[i], clash: clashOf(state, escorts[i], foe) })),
    turned: foes.slice(escorts.length, escorts.length + prey.length).map((foe, i) => ({ foe, plane: prey[i] })),
  };
}

function resolveSortie(state: GameState, action: SortieAction) {
  const side = state.active;
  const enemy = enemyOf(side);
  const group = airGroup(state, action.unitIds);
  if (!sortieTargets(state, action.unitIds).has(action.target)) throw new Error(`Самолёты не могут лететь на ${action.target}`);
  if (sortieCost(state, side) > 0) spendOrders(state, [group[0].at]);

  const fighters = group.filter((u) => unitDef(state, u).airRole === 'fighter');
  const names = group.map((u) => unitDef(state, u).title).join(', ');
  log(state, `Вылет: ${names} → ${action.target}.`);

  // 1. Перехват. Кто дрался в воздухе или повернул назад, до цели не доходит.
  const battle = airBattle(state, group, action.target);
  const busy = new Set<string>();
  for (const { foe, escort, clash } of battle.duels) {
    resolveClash(state, escort, foe, action.target, clash);
    foe.airFight = escort.airFight = state.turn;
    escort.acted = true;
    busy.add(escort.id);
  }
  for (const { foe, plane } of battle.turned) {
    damage(state, plane, unitDef(state, foe).strike ?? 1);
    foe.airFight = state.turn;
    busy.add(plane.id);
    log(state, `${unitDef(state, foe).title} перехватывает ${unitDef(state, plane).title}: до цели не дошёл.`);
  }

  // 2. ПВО, чей радиус накрывает цель, — по тем, кто дошёл.
  const strikers = group.filter((u) => !busy.has(u.id));
  const flak = strikers.length ? flakOver(state, state.units, enemy, action.target) : [];
  for (const gun of flak) {
    for (const p of strikers) if (p.hp > 0) damage(state, p, 1);
    // Огонь зениток видно издалека: дальше их место известно.
    reveal(state, gun);
  }
  if (flak.length) log(state, `Зенитки бьют по самолётам: ${flak.length} × 1 урона каждому.`);

  // 3. Удар выживших.
  const target = tileOf(state, action.target);
  const victims = groundAt(state, action.target).filter((u) => u.side === enemy);
  const hpBefore = victims.reduce((sum, u) => sum + Math.max(0, u.hp), 0);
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
    // Истребитель прочёсывает клетку из пулемётов: укрытие не спасает, но урон малый.
    if (def.airRole === 'fighter') {
      distributeAir(state, victims, STRAFE_DAMAGE);
      continue;
    }
    if (def.airRole === 'bomber' && (INFRASTRUCTURE.includes(target.terrain) || airfieldAt(state, action.target))) {
      distributeAir(state, victims, STRAFE_DAMAGE);
      heavyHit(state, action.target, true);
      continue;
    }
    // Штурмовики бьют сначала по технике, на пехоту остаётся обычный удар.
    const vehicles = victims.filter((u) => def.airRole === 'attack' && u.hp > 0 && unitDef(state, u).kind === 'vehicle');
    const dmg = airDamage(def, vehicles.length > 0, cover, airPenalty(state));
    const left = Math.min(dmg - distributeAir(state, vehicles, dmg), airDamage(def, false, cover, airPenalty(state)));
    const rest = victims.filter((u) => !vehicles.includes(u));
    distributeAir(state, rest, left);
  }
  if (struck && target.owner) {
    const dealt = hpBefore - victims.reduce((sum, u) => sum + Math.max(0, u.hp), 0);
    log(state, `Налёт на ${action.target}: снято ${dealt}.`);
  }
  const scar = struck ? scarAt(state, action.target) : null;
  if (scar) scar.craters += fighters.length === group.length ? 1 : 3;

  // 4. Один вылет за ход: к следующему своему ходу самолёты снова готовы. Зона истребителя до тех пор без прикрытия.
  for (const p of group) p.acted = true;
  for (const p of fighters) p.awayUntil = state.turn + 1;
  removeDead(state, 'авиаудар и воздушный бой');
}

/** Сколько прочности снимает штурмовка истребителя (укрытия её не уменьшают) и бомбардировщик, занятый объектом. */
export const STRAFE_DAMAGE = 1;

/** Удар одного штурмовика или бомбардировщика: со скольких рот на клетке он снимет по 1 прочности. Штурмовик сильнее бьёт по технике. */
export function airDamage(def: UnitDef, vehicles: boolean, cover: number, penalty: number): number {
  return Math.max(1, (def.strike ?? 0) + (def.airRole === 'attack' && vehicles ? 1 : 0) - cover - penalty);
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
  if (!ordersAvailable(state, [group[0].at])) return out;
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
  }
  spendOrders(state, [from]);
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

/* — Тактики (4.2) — */

/** Тактики, которым нужна клетка-цель. */
export const TARGETED_TACTICS = ['smoke', 'digIn', 'shootAndScoot', 'breakthrough', 'fireRaid', 'scouts', 'double', 'hospital', 'repair', 'minefield'];

/** Сколько прочности возвращает танкам «Ремонтная бригада». */
export const REPAIR_HP = 2;

/** Почему карту без цели сейчас играть незачем (null — можно). */
export function tacticBlock(state: GameState, cardId: string): string | null {
  if (cardId === 'secondSortie' && !state.units.some((u) => u.side === state.active && u.acted && isAircraft(state, u)))
    return 'Сначала отправьте самолёты: карта возвращает тех, кто уже летал';
  return null;
}

/** Самая сильная рота клетки, которую повторит «Сводная рота» (кроме батарей), и место для неё. */
export function doubleOf(state: GameState, key: string, side: Side): { unit: Unit; at: string } | null {
  const unit = groundAt(state, key)
    .filter((u) => u.side === side && ['infantry', 'vehicle', 'gun'].includes(unitDef(state, u).kind))
    .sort((a, b) => unitDef(state, b).cost - unitDef(state, a).cost || b.hp - a.hp || a.id.localeCompare(b.id))[0];
  if (!unit) return null;
  const at = around(key).find((k) => tileOf(state, k).owner === side && freeCapacity(state, k) > 0 && canEnterTerrain(state, [unit], tileOf(state, k)));
  return at ? { unit, at } : null;
}

/** Кому поможет лечение на клетке: госпиталь — пехоте и расчётам, ремонт — танкам. */
function woundedAt(state: GameState, cardId: string, key: string, side: Side): Unit[] {
  return groundAt(state, key).filter((u) => {
    const def = unitDef(state, u);
    if (u.side !== side || def.kind === 'decoy' || (def.kind === 'vehicle') !== (cardId === 'repair')) return false;
    return u.hp < def.hp || u.battered;
  });
}

const canMine = (state: GameState, key: string, side: Side) => {
  const t = tileOf(state, key);
  return t.owner === side && !t.forts.includes('mines') && TERRAIN[t.terrain].capacity > 0;
};

/** Сколько прочности снимает «Артналёт» — укрытия не спасают. */
export const FIRE_RAID_DAMAGE = 2;

/** Клетка и её соседи. */
const around = (key: string) => [key, ...neighbors(keyToCoord(key)).map(coordToKey)];

/** Клетка и всё вокруг неё: квадрат 3×3 в пределах карты. */
function square(key: string): string[] {
  const c = keyToCoord(key);
  const out: string[] = [];
  for (let row = c.row - 1; row <= c.row + 1; row++)
    for (let col = c.col - 1; col <= c.col + 1; col++) if (row >= 0 && col >= 0 && row < 8 && col < 8) out.push(coordToKey({ col, row }));
  return out;
}

/** Батарея, которой «Смена огневой позиции» вернёт ход. */
const spentBattery = (state: GameState, u: Unit) => isBattery(state, u) && (u.acted || u.moved || u.reloadUntil >= state.turn);
/** Рота, которой «Развить успех» вернёт ход. */
const spentCompany = (state: GameState, u: Unit) => (u.acted || dashed(state, u)) && ['infantry', 'vehicle', 'gun'].includes(unitDef(state, u).kind);

/** Клетки-цели тактики; пустое множество — играть некуда (или карта без цели). */
export function tacticTargets(state: GameState, cardId: string, visible?: Set<string>): Set<string> {
  const side = state.active;
  const out = new Set<string>();
  const seen = cardId === 'fireRaid' ? (visible ?? visibleTilesOf(state, side)) : null;
  for (const t of state.map.tiles) {
    const key = coordToKey(t.coord);
    if (cardId === 'scouts') {
      if (t.owner !== side) out.add(key);
      continue;
    }
    if (cardId === 'fireRaid') {
      // Только туда, где видно противника: по пустому полю карту тратить незачем.
      if (!isSmoked(state, key) && seen!.has(key) && groundAt(state, key).some((u) => u.side !== side)) out.add(key);
      continue;
    }
    if (t.owner !== side) continue;
    if (cardId === 'double' && doubleOf(state, key, side)) out.add(key);
    if ((cardId === 'hospital' || cardId === 'repair') && around(key).some((k) => woundedAt(state, cardId, k, side).length > 0)) out.add(key);
    if (cardId === 'minefield' && canMine(state, key, side)) out.add(key);
    const own = groundAt(state, key).filter((u) => u.side === side);
    if (cardId === 'smoke' && own.length > 0) out.add(key);
    if (cardId === 'digIn' && canDigIn(state, key, side)) out.add(key);
    if (cardId === 'shootAndScoot' && own.some((u) => spentBattery(state, u))) out.add(key);
    if (cardId === 'breakthrough' && own.some((u) => spentCompany(state, u))) out.add(key);
  }
  return out;
}

function canDigIn(state: GameState, key: string, side: Side): boolean {
  const t = tileOf(state, key);
  if (t.owner !== side || t.forts.includes('trench') || ['bridge', 'pontoon'].includes(t.terrain)) return false;
  return groundAt(state, key).some((u) => u.side === side && unitDef(state, u).kind === 'infantry');
}

/** Какие клетки накроет тактика, если сыграть её на target: для подсветки и для самого розыгрыша. */
export function tacticArea(state: GameState, cardId: string, target: string): string[] {
  const side = state.active;
  if (cardId === 'smoke') return around(target).filter((k) => tileOf(state, k).owner === side);
  if (cardId === 'digIn') return around(target).filter((k) => canDigIn(state, k, side));
  if (cardId === 'scouts') return square(target);
  if (cardId === 'hospital' || cardId === 'repair') return around(target).filter((k) => woundedAt(state, cardId, k, side).length > 0);
  if (cardId === 'minefield') return around(target).filter((k) => canMine(state, k, side));
  return [target];
}

function playTactic(state: GameState, uid: string, target?: string) {
  const side = state.active;
  const s = state.sides[side];
  const card = handCard(state, side, uid);
  const def = CARDS[card.cardId];
  if (def.type !== 'tactic') throw new Error(def.type === 'reaction' ? 'Реакцию играют в ответ на атаку противника' : 'Юнит выкладывают на карту');
  const cost = cardCost(state, side, card);
  if (s.supply < cost) throw new Error(`Не хватает снабжения: нужно ${cost}`);
  if (TARGETED_TACTICS.includes(card.cardId)) {
    if (!target || !tacticTargets(state, card.cardId).has(target)) throw new Error(`«${def.name}»: выберите подходящую клетку`);
  }
  const block = tacticBlock(state, card.cardId);
  if (block) throw new Error(block);
  s.supply -= cost;
  // «Подход резервов» и «Сводная рота» уходят из игры: иначе роты прибывали бы по кругу.
  spendCard(state, side, card, card.cardId === 'reserves' || card.cardId === 'double');
  // Где мины и где встала сводная рота, противнику не говорим.
  const secret = card.cardId === 'minefield' || card.cardId === 'double';
  log(state, `${SIDE_NAMES[side]} разыгрывает «${def.name}»${target && !secret ? ` на ${target}` : ''}.`);
  const area = target ? tacticArea(state, card.cardId, target) : [];
  switch (card.cardId) {
    case 'nightAttack':
      state.effects.nightAttack[side] = state.turn;
      break;
    case 'smoke':
      // До начала своего следующего хода.
      for (const k of area) state.effects.smoke[k] = { side, until: state.turn + 1 };
      break;
    case 'digIn':
      for (const k of area) tileOf(state, k).forts.push('trench');
      log(state, `Окопы вырыты: ${area.join(', ')}.`);
      break;
    case 'flank':
      s.orders += 2;
      state.effects.flank = { turn: state.turn, side };
      break;
    case 'shootAndScoot':
      for (const u of groundAt(state, target!).filter((x) => spentBattery(state, x))) {
        u.acted = false;
        u.moved = false;
        u.reloadUntil = 0;
        u.firedTurn = 0;
        log(state, `${unitDef(state, u).title} на ${target} снова готова.`, side);
      }
      break;
    case 'breakthrough':
      for (const u of groundAt(state, target!).filter((x) => spentCompany(state, x))) {
        u.acted = false;
        u.moved = false;
        delete u.dash;
        log(state, `${unitDef(state, u).title} на ${target} снова в деле.`, side);
      }
      break;
    case 'double': {
      const { unit, at } = doubleOf(state, target!, side)!;
      const twin = addUnit(state, side, unit.role, at, true);
      twin.hp = unit.hp;
      twin.temp = true;
      if (unit.veteran) twin.veteran = true;
      log(state, `Сводная рота: ${unitDef(state, twin).title} на ${at}.`, side);
      break;
    }
    case 'hospital':
    case 'repair': {
      let healed = 0;
      for (const u of area.flatMap((k) => woundedAt(state, card.cardId, k, side))) {
        const full = unitDef(state, u).hp;
        const hp = card.cardId === 'hospital' ? full : Math.min(full, u.hp + REPAIR_HP);
        healed += Math.max(0, hp - u.hp);
        u.hp = Math.max(u.hp, hp);
        u.battered = false;
      }
      log(state, `${def.name}: возвращено прочности ${healed}.`, side);
      break;
    }
    case 'march':
      s.orders += 1;
      state.effects.march = { turn: state.turn, side };
      break;
    case 'secondSortie':
      s.orders += 1;
      for (const u of state.units) if (u.side === side && isAircraft(state, u)) u.acted = false;
      break;
    case 'sabotage':
      state.effects.sabotage = { side: enemyOf(side), turn: 0 };
      break;
    case 'minefield':
      for (const k of area) tileOf(state, k).forts.push('mines');
      log(state, `Мины поставлены: ${area.join(', ')}.`, side);
      break;
    case 'fireRaid': {
      const victims = groundAt(state, target!).filter((u) => u.side !== side);
      const before = victims.reduce((sum, u) => sum + Math.max(0, u.hp), 0);
      distribute(state, victims, FIRE_RAID_DAMAGE);
      const dealt = before - victims.reduce((sum, u) => sum + Math.max(0, u.hp), 0);
      log(state, `Артналёт по ${target}: снято ${dealt}.`);
      stopBuild(state, target!);
      const scar = scarAt(state, target!);
      if (scar) scar.craters += 4;
      removeDead(state, 'артналёт');
      break;
    }
    case 'scouts': {
      const found = state.units.filter((u) => u.side !== side && area.includes(u.at));
      const fresh = found.filter((u) => !seesFully(state, u, side)).length;
      state.recon.push({ side, tiles: area, until: nextTurnOf(state, enemyOf(side)) });
      for (const u of found) reveal(state, u);
      log(state, `Разведка у ${target}: ` + (found.length ? `рот противника ${found.length}, из них вскрыто сейчас ${fresh}.` : 'противника нет.'), side);
      break;
    }
    case 'reserves': {
      // Сначала из колоды приходят роты, и только если их нет — любые карты.
      const deck = state.cards[side].deck;
      for (let i = 0; i < 2; i++) {
        const at = deck.findLastIndex((id) => CARDS[id].type === 'unit' && id !== 'decoy');
        if (at >= 0) deck.push(...deck.splice(at, 1));
        draw(state, side, 1, 'main');
      }
      s.supply = Math.min(RULES.supplyCap, s.supply + 3);
      state.effects.extraDeploys = (state.effects.extraDeploys ?? 0) + 1;
      break;
    }
  }
}

/* — Сапёры: инженерные приказы (8, 7.6) — */

export interface EngineerOption {
  task: EngineerTask;
  at: string;
  label: string;
}

export const ENGINEER_TASK_NAMES: Record<EngineerTask, string> = {
  trench: 'Окоп',
  mines: 'Мины',
  clear: 'Разминирование',
  blowBridge: 'Взорвать переправу',
  pontoon: 'Понтон',
  repair: 'Ремонт',
  fieldAirfield: 'Полевой аэродром',
};

const REPAIRABLE: Tile['terrain'][] = ['command', 'station', 'airfield'];

export function isEngineer(state: Pick<GameState, 'sides'>, u: Pick<Unit, 'side' | 'role'>): boolean {
  return !!unitDef(state, u).traits?.includes('engineer');
}

/** Почему сапёры не могут работать (null — могут). */
export function engineerBlock(state: GameState, u: Unit): string | null {
  if (state.phase !== 'play') return 'Инженерные работы — только в бою';
  if (u.side !== state.active) return 'Это не ваши сапёры';
  if (!isEngineer(state, u)) return `${unitDef(state, u).title} — не сапёры`;
  if (u.acted) return 'Сапёры уже действовали в этот ход';
  if (!ordersAvailable(state, [u.at])) return 'Нет приказов';
  return null;
}

function steps(tile: Tile, what: 'pontoon' | 'airfield', side: Side): number {
  return tile.build && tile.build.what === what && tile.build.side === side ? tile.build.done : 0;
}

/** Есть ли у стороны полевой аэродром — готовый или в стройке на другой клетке. */
function hasFieldAirfield(state: GameState, side: Side, except: string): boolean {
  if (state.airfields.some((a) => a.kind === 'field' && tileOf(state, a.at).owner === side)) return true;
  return state.map.tiles.some((t) => t.build?.what === 'airfield' && t.build.side === side && coordToKey(t.coord) !== except);
}

/** Что могут сделать эти сапёры сейчас: задача, клетка и подпись для кнопки. */
export function engineerOptions(state: GameState, unitId: string): EngineerOption[] {
  const u = state.units.find((x) => x.id === unitId);
  if (!u || engineerBlock(state, u)) return [];
  const side = u.side;
  const out: EngineerOption[] = [];
  const here = u.at;
  const near = neighbors(keyToCoord(here)).map(coordToKey);
  const tile = tileOf(state, here);
  const E = RULES.engineer;

  if (!['bridge', 'pontoon'].includes(tile.terrain)) {
    if (!tile.forts.includes('trench')) out.push({ task: 'trench', at: here, label: `Окоп на ${here}` });
    if (!tile.forts.includes('mines')) out.push({ task: 'mines', at: here, label: `Мины на ${here} — противник их не видит` });
  }

  for (const k of [here, ...near]) {
    const t = tileOf(state, k);
    const adjacent = k !== here;
    // Разминирование: чужие соседние клетки. Мин противника не видно — проверить можно любую.
    if (adjacent && t.owner !== side && TERRAIN[t.terrain].capacity > 0) {
      const obstacle = t.forts.includes('obstacle');
      out.push({ task: 'clear', at: k, label: obstacle ? `Разобрать заграждение на ${k} (и снять мины, если есть)` : `Разминировать ${k}` });
    }
    if (adjacent && (t.terrain === 'bridge' || t.terrain === 'pontoon') && groundAt(state, k).length === 0) {
      out.push({ task: 'blowBridge', at: k, label: `Взорвать ${t.terrain === 'bridge' ? 'мост' : 'переправу'} ${k}` });
    }
    if (adjacent && t.terrain === 'river') {
      const done = steps(t, 'pontoon', side);
      // Под носом у противника понтон не навести: рядом с рекой не должно быть его рот.
      const contested = neighbors(keyToCoord(k)).some((c) => groundAt(state, coordToKey(c)).some((x) => x.side !== side));
      if (!contested) out.push({ task: 'pontoon', at: k, label: `Навести понтон на ${k} · шаг ${done + 1} из ${E.pontoonSteps}` });
      if (t.blownBridge) out.push({ task: 'repair', at: k, label: `Восстановить мост ${k}` });
    }
    if (t.owner === side && t.damaged && REPAIRABLE.includes(t.terrain)) {
      out.push({ task: 'repair', at: k, label: `Починить: ${TERRAIN[t.terrain].name.toLowerCase()} ${k}` });
    }
    if (
      t.owner === side &&
      t.terrain === 'field' &&
      groundAt(state, k).length <= TERRAIN.airfield.capacity &&
      !hasFieldAirfield(state, side, k) &&
      suppliedTiles(state.map, side).has(k)
    ) {
      const done = steps(t, 'airfield', side);
      if (done > 0 || state.sides[side].supply >= E.fieldAirfieldCost) {
        out.push({
          task: 'fieldAirfield',
          at: k,
          label: `Полевой аэродром на ${k} · шаг ${done + 1} из ${E.fieldAirfieldSteps}${done === 0 ? ` · ${E.fieldAirfieldCost} ⛽` : ''}`,
        });
      }
    }
  }
  return out;
}

function resolveEngineer(state: GameState, action: { unitId: string; task: EngineerTask; at: string }) {
  const u = findUnit(state, action.unitId);
  const block = engineerBlock(state, u);
  if (block) throw new Error(block);
  if (!engineerOptions(state, u.id).some((o) => o.task === action.task && o.at === action.at)) {
    throw new Error(`Сапёры не могут: ${ENGINEER_TASK_NAMES[action.task].toLowerCase()} на ${action.at}`);
  }
  const side = u.side;
  const key = action.at;
  const tile = tileOf(state, key);
  const E = RULES.engineer;
  spendOrders(state, [u.at]);
  u.acted = true;

  switch (action.task) {
    case 'trench':
      tile.forts.push('trench');
      log(state, `Сапёры вырыли окоп на ${key}.`);
      break;
    case 'mines':
      tile.forts.push('mines');
      log(state, `Сапёры заминировали ${key}.`, side);
      break;
    case 'clear': {
      const found = (['obstacle', 'mines'] as const).filter((f) => tile.forts.includes(f));
      tile.forts = tile.forts.filter((f) => f !== 'obstacle' && f !== 'mines');
      if (found.length === 0) log(state, `Сапёры проверили ${key}: мин нет.`, side);
      else log(state, `Сапёры сняли на ${key}: ${found.map((f) => (f === 'mines' ? 'мины' : 'заграждение')).join(' и ')}.`);
      break;
    }
    case 'blowBridge':
      destroyCrossing(state, key);
      break;
    case 'pontoon': {
      const done = steps(tile, 'pontoon', side) + 1;
      if (done >= E.pontoonSteps) {
        delete tile.build;
        tile.terrain = 'pontoon';
        tile.owner = side;
        tile.blownBridge = false;
        log(state, `${SIDE_NAMES[side]} навёл переправу на ${key}.`);
      } else {
        tile.build = { what: 'pontoon', side, done };
        log(state, `Сапёры наводят понтон на ${key}: ${done} из ${E.pontoonSteps}.`);
      }
      break;
    }
    case 'repair':
      if (tile.terrain === 'river') {
        tile.terrain = 'bridge';
        tile.owner = side;
        tile.blownBridge = false;
        delete tile.build;
        log(state, `Сапёры восстановили мост ${key}.`);
      } else {
        tile.damaged = false;
        tile.repair = 0;
        log(state, `Сапёры починили: ${TERRAIN[tile.terrain].name.toLowerCase()} ${key}.`);
      }
      break;
    case 'fieldAirfield': {
      const done = steps(tile, 'airfield', side) + 1;
      if (done === 1) state.sides[side].supply -= E.fieldAirfieldCost;
      if (done >= E.fieldAirfieldSteps) {
        delete tile.build;
        tile.terrain = 'airfield';
        state.airfields.push({ at: key, kind: 'field', capacity: E.fieldAirfieldCapacity });
        log(state, `${SIDE_NAMES[side]} построил полевой аэродром на ${key}.`);
      } else {
        tile.build = { what: 'airfield', side, done };
        log(state, `Сапёры строят полевой аэродром на ${key}: ${done} из ${E.fieldAirfieldSteps}${done === 1 ? ` (−${E.fieldAirfieldCost} ⛽)` : ''}.`, side);
      }
      break;
    }
  }
}

/* — Подготовка к бою (5) — */

export function fortPointsUsed(state: GameState): number {
  let used = 0;
  for (const t of state.map.tiles) if (t.owner === 'defender') for (const f of t.forts) used += RULES.fortificationCost[f];
  return used;
}

/** Сколько очков укреплений у Обороны в этой партии. */
export function fortPointsOf(state: Pick<GameState, 'scenario' | 'custom'>): number {
  return scenarioOf(state).fortPoints ?? RULES.fortificationPoints;
}

/** Сколько наземных рот стороны уже на поле. */
export function fieldCount(state: Pick<GameState, 'units' | 'sides'>, side: Side): number {
  return state.units.filter((u) => u.side === side && !isAircraft(state, u)).length;
}

/** Куда в расстановке можно поставить роту с лавки или переставить ту, что уже на поле. */
export function relocateTargets(state: GameState, unitId: string): Set<string> {
  const out = new Set<string>();
  const benched = state.bench?.units.find((x) => x.id === unitId);
  const u = benched ?? state.units.find((x) => x.id === unitId);
  if (state.phase !== 'setup' || !u || u.side !== state.active || isAircraft(state, u)) return out;
  if (benched && fieldCount(state, u.side) >= state.bench!.limit) return out;
  for (const t of state.map.tiles) {
    const k = coordToKey(t.coord);
    if ((!benched && k === u.at) || t.owner !== u.side || freeCapacity(state, k) < 1) continue;
    if (canEnterTerrain(state, [u], t)) out.add(k);
  }
  return out;
}

/** Можно ли поставить укрепление на клетку в расстановке. */
export function fortBlock(state: GameState, at: string, fort: FortId): string | null {
  const t = tileOf(state, at);
  if (state.phase !== 'setup' || state.active !== 'defender') return 'Укрепления ставит Оборона при подготовке';
  if (t.owner !== 'defender' || TERRAIN[t.terrain].capacity === 0) return 'Только на свою клетку';
  if (t.forts.includes(fort)) return 'Такое укрепление здесь уже есть';
  if (fortPointsUsed(state) + RULES.fortificationCost[fort] > fortPointsOf(state)) return 'Не хватает очков укреплений';
  return null;
}

/** Снять роту с лавки и поставить на клетку. */
function placeFromBench(state: GameState, unit: Unit, to: string) {
  const bench = state.bench!;
  bench.units = bench.units.filter((u) => u !== unit);
  unit.at = to;
  state.units.push(unit);
}

/** Добрать поле до предела: роты встают по подсказке, а если там занято — на ближайшую свободную клетку. */
function fillFromBench(state: GameState) {
  const bench = state.bench!;
  for (const u of [...bench.units]) {
    const free = relocateTargets(state, u.id);
    if (free.size === 0) continue;
    const near = (k: string) => (u.home ? distance(keyToCoord(k), keyToCoord(u.home)) : 0) + groundAt(state, k).length * 1.5;
    placeFromBench(state, u, u.home && free.has(u.home) ? u.home : [...free].sort((a, b) => near(a) - near(b))[0]);
  }
  bench.filled = true;
}

/** Расстановка окончена: кто остался на лавке, уходит картами в колоду. */
function closeBench(state: GameState) {
  const bench = state.bench!;
  const side = bench.side;
  if (fieldCount(state, side) === 0) throw new Error('Поле пустое: выставьте хотя бы одну роту');
  const c = state.cards[side];
  c.deck = shuffle(state, [...c.deck, ...bench.units.map((u) => u.role)]);
  state.reserved = { ...state.reserved, [side]: bench.units.map((u) => u.company!) };
  delete state.bench;
  draw(state, side, RULES.startHand, 'main');
}

function setupAction(state: GameState, action: Action) {
  const side = state.active;
  switch (action.type) {
    case 'place': {
      if (!relocateTargets(state, action.unitId).has(action.to)) throw new Error('Сюда эту роту не поставить');
      const unit = state.bench?.units.find((u) => u.id === action.unitId);
      if (!unit) throw new Error('Этой роты нет среди ожидающих');
      placeFromBench(state, unit, action.to);
      break;
    }
    case 'recall': {
      const unit = findUnit(state, action.unitId);
      if (state.bench?.side !== side || unit.side !== side || isAircraft(state, unit)) throw new Error('Эту роту убрать нельзя');
      state.units = state.units.filter((u) => u !== unit);
      state.bench.units.push(unit);
      break;
    }
    case 'relocate': {
      if (!relocateTargets(state, action.unitId).has(action.to)) throw new Error(`Сюда нельзя поставить юнит`);
      findUnit(state, action.unitId).at = action.to;
      break;
    }
    case 'fortify': {
      const block = fortBlock(state, action.at, action.fort);
      if (block) throw new Error(block);
      tileOf(state, action.at).forts.push(action.fort);
      break;
    }
    case 'unfortify': {
      if (side !== 'defender') throw new Error('Укрепления ставит Оборона');
      const t = tileOf(state, action.at);
      if (!t.forts.includes(action.fort)) throw new Error('Здесь нет такого укрепления');
      t.forts = t.forts.filter((f) => f !== action.fort);
      break;
    }
    case 'autoSetup': {
      if (state.bench?.side === side) {
        fillFromBench(state);
        break;
      }
      if (state.custom) {
        for (const u of state.units) if (u.side === side && u.home) u.at = u.home;
      } else {
        state.units = state.units.filter((u) => u.side !== side || isAircraft(state, u));
        placeStartLayout(state, side);
      }
      if (side === 'defender') placeStartForts(state);
      break;
    }
    case 'ready': {
      if (state.bench?.side === side) closeBench(state);
      if (side === 'defender') {
        state.active = 'attacker';
        log(state, 'Оборона готова. Атакующий расставляет силы.');
      } else if (state.units.some((u) => u.side === 'attacker' && isBattery(state, u))) {
        state.phase = 'prep';
        log(state, 'Артподготовка: каждая батарея Атакующего стреляет один раз, без приказов и без обзора.');
      } else {
        beginBattle(state);
      }
      break;
    }
    default:
      throw new Error('Идёт подготовка к бою');
  }
}

function beginBattle(state: GameState) {
  state.phase = 'play';
  state.active = 'attacker';
  for (const u of state.units) u.acted = false;
  log(state, 'Бой начался.');
  startTurn(state);
}

/* — Применение действий — */

export function applyAction(prev: GameState, action: Action): GameState {
  const state = structuredClone(prev);
  const side = state.active;
  const s = state.sides[side];

  if (state.phase === 'over') throw new Error('Партия окончена');
  if (state.phase === 'setup') {
    setupAction(state, action);
    return state;
  }
  if (state.phase === 'prep') {
    if (action.type === 'fire') resolveFire(state, action);
    else if (action.type === 'ready') beginBattle(state);
    else throw new Error('Идёт артподготовка');
    checkInstantVictory(state);
    return state;
  }
  if (state.pending && action.type !== 'react') throw new Error('Ждём ответа Обороны на атаку');
  delete state.dogfights;

  switch (action.type) {
    case 'move': {
      const group = groupFor(state, action.unitIds);
      const from = group[0].at;
      if (!ordersAvailable(state, [from])) throw new Error('Нет приказов');
      if (!moveTargets(state, action.unitIds).has(action.to)) throw new Error(`Нельзя дойти до ${action.to}`);
      const path = movePaths(state, group).get(action.to) ?? [action.to];
      spendOrders(state, [from]);
      for (const u of group) {
        u.acted = true;
        u.moved = true;
      }
      const names = group.map((u) => unitDef(state, u).title).join(', ');
      log(state, `${names}: ${from} → ${action.to}.`, side);
      // Танки занимают и те клетки противника, через которые прошли; на минах группа может до конца и не дойти.
      let halt = from;
      for (const key of path) {
        const alive = group.filter((u) => u.hp > 0);
        if (alive.length === 0) break;
        const ambush = groundAt(state, key).filter((u) => u.side !== side);
        if (ambush.length > 0) {
          for (const u of ambush) reveal(state, u);
          for (const u of alive) u.at = halt;
          log(state, `${names}: на ${key} противник, остановка на ${halt}.`, side);
          break;
        }
        for (const u of alive) u.at = key;
        if (tileOf(state, key).owner === side) {
          // Встать можно только там, где есть место: свои роты на этой же клетке уже посчитаны.
          if (groundAt(state, key).length <= TERRAIN[tileOf(state, key).terrain].capacity) halt = key;
          continue;
        }
        halt = key;
        log(state, `${SIDE_NAMES[side]} занимает ${key}.`);
        enterEnemyTile(state, alive, key);
      }
      readyToDash(state, group);
      break;
    }

    case 'deploy': {
      const card = handCard(state, side, action.uid);
      const cdef = CARDS[card.cardId];
      if (cdef.type !== 'unit') throw new Error('Это не карта юнита');
      const def = nationalUnit(s.nation, cdef.unitId!);
      const cost = cardCost(state, side, card);
      if (s.supply < cost) throw new Error(`Не хватает снабжения: нужно ${cost}`);
      if (!deployTargets(state, side, cdef.unitId!).has(action.at)) {
        throw new Error(`Сюда нельзя выложить ${def.title}`);
      }
      if (!card.free && deploysSpent(state, side)) {
        throw new Error(`Лимит выкладки на этот ход исчерпан: ${deployLimit(state, side)}`);
      }
      if (!card.free) state.effects.deploys = (state.effects.deploys ?? 0) + 1;
      // Выложить роту — приказ (кроме эшелона): подкрепления спорят за приказы с атакой и огнём.
      if (!card.free) spendOrders(state, [action.at]);
      s.supply -= cost;
      spendCard(state, side, card, true);
      addUnit(state, side, cdef.unitId!, action.at, true);
      log(state, `Выложен ${def.title} на ${action.at}${cost ? ` (−${cost} ⛽)` : ' (эшелон)'}.`, side);
      log(state, `${SIDE_NAMES[side]} вводит роту из резерва.`, enemyOf(side));
      break;
    }

    case 'play':
      playTactic(state, action.uid, action.target);
      break;

    case 'discard': {
      const card = handCard(state, side, action.uid);
      spendCard(state, side, card);
      log(state, `Сброшена карта «${CARDS[card.cardId].name}».`, side);
      break;
    }

    case 'attack': {
      attackGroup(state, action);
      state.pending = { action };
      // Реакцию предлагаем, только если Обороне есть что сыграть.
      if (!reactionOptions(state).some((o) => !o.block)) {
        state.pending = null;
        resolveAttack(state, action, null);
      }
      break;
    }

    case 'react': {
      if (!state.pending) throw new Error('Нет атаки, на которую можно ответить');
      const defender = enemyOf(side);
      const pendingAction = state.pending.action;
      let reaction: string | null = null;
      if (action.uid) {
        const card = handCard(state, defender, action.uid);
        const block = reactionBlock(state, card, pendingAction);
        if (block) throw new Error(block);
        state.sides[defender].supply -= cardCost(state, defender, card);
        spendCard(state, defender, card);
        reaction = card.cardId;
      }
      state.pending = null;
      resolveAttack(state, pendingAction, reaction);
      break;
    }

    case 'engineer':
      resolveEngineer(state, action);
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

    case 'patrol':
      resolvePatrol(state, action.unitId, action.at);
      break;

    case 'land':
      resolveLand(state, action.unitId);
      break;

    case 'endTurn': {
      repairAirfields(state, side);
      trimHand(state, side);
      const endsNight = side === 'defender' && isNight(state);
      if (side === 'defender') {
        if (objectiveDone(state)) win(state, 'attacker', state.custom ? 'взяты ключевые точки' : 'взяты город и высота');
        state.round += 1;
      }
      if (endsNight && !state.winner) {
        // Ночная фаза идёт после ночного раунда — её записи относятся к ночи, а не к новому утру.
        const from = state.log.length;
        nightPhase(state);
        for (const e of state.log.slice(from)) e.round = state.round - 1;
      }
      if (side === 'defender' && !state.winner) repairPlanes(state);
      checkInstantVictory(state);
      if (side === 'defender' && state.days !== null && state.round > state.days * RULES.roundsPerDay) {
        win(state, 'defender', 'Оборона продержалась до конца срока');
      }
      if (state.winner) break;
      state.turn += 1;
      state.active = enemyOf(side);
      startTurn(state);
      break;
    }

    default:
      throw new Error('Это действие — только при подготовке к бою');
  }

  purgeDecoys(state, (u) => seesFully(state, u, enemyOf(u.side)));
  checkInstantVictory(state);
  return state;
}
