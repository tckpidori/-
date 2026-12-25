import { RULES } from '../data/rules';
import { ROSTERS } from '../data/nations';
import { TERRAIN } from '../data/terrain';
import {
  enemyOf,
  isNight,
  isRevealed,
  isSmoked,
  tileOf,
  angleBonus,
  overrunBonus,
  unitDef,
  unitDefense,
  type AngleBonus,
  type CardInst,
  type GameState,
  type LogEntry,
  type Patrol,
  type Phase,
  type Unit,
  type WeatherId,
  type Winner,
} from './core';
import { coordToKey, distance, keyToCoord, neighbors, type GameMap } from './map';
import type { Side, Tile } from './types';

/* Туман войны (6.7). Движок хранит всё; UI и бот получают только getPlayerView. */

/** Дальность обзора юнита. */
export function sightOf(state: GameState, unit: Unit): number {
  const dim = isNight(state) || state.weather === 'fog';
  let r = dim ? (isNight(state) ? RULES.observation.night : RULES.observation.fog) : RULES.observation.base;
  if (tileOf(state, unit.at).terrain === 'height') r += RULES.observation.heightBonus;
  if (unitDef(state, unit).traits?.includes('recon')) r += RULES.observation.reconBonus;
  return r;
}

/** Клетки в обзоре стороны. */
export function visibleTiles(state: GameState, side: Side): Set<string> {
  const out = new Set<string>();
  const eyes = state.units.filter((u) => u.side === side && !['decoy', 'aircraft'].includes(unitDef(state, u).kind));
  for (const t of state.map.tiles) {
    const key = coordToKey(t.coord);
    if (eyes.some((u) => distance(keyToCoord(u.at), t.coord) <= sightOf(state, u))) out.add(key);
  }
  for (const k of reconTiles(state, side)) out.add(k);
  return out;
}

/** Клетки, открытые своими самолётами-разведчиками. */
export function reconTiles(state: Pick<GameState, 'recon' | 'turn'>, side: Side): Set<string> {
  return new Set(state.recon.filter((r) => r.side === side && r.until >= state.turn).flatMap((r) => r.tiles));
}

/** Закрытая клетка вскрыта для стороны: рядом её разведка или её юнит на соседней высоте. */
function tileExposed(state: GameState, key: string, by: Side): boolean {
  if (reconTiles(state, by).has(key)) return true;
  const c = keyToCoord(key);
  const adjacent = new Set(neighbors(c).map(coordToKey));
  return state.units.some((u) => {
    if (u.side !== by) return false;
    if (adjacent.has(u.at) && unitDef(state, u).traits?.includes('recon')) return true;
    return tileOf(state, u.at).terrain === 'height' && distance(keyToCoord(u.at), c) === 1;
  });
}

export type Visibility = 'full' | 'back' | 'none';

export function visibilityOf(state: GameState, unit: Unit, by: Side, visible = visibleTiles(state, by)): Visibility {
  if (unit.side === by) return 'full';
  if (!visible.has(unit.at)) return 'none';
  // Дымовая завеса прячет юнитов на клетке до хода её владельца.
  if (isSmoked(state, unit.at) && state.effects.smoke[unit.at].side === unit.side) return 'back';
  if (!TERRAIN[tileOf(state, unit.at).terrain].closed) return 'full';
  if (isRevealed(state, unit) || tileExposed(state, unit.at, by)) return 'full';
  return 'back';
}

export function seesFully(state: GameState, unit: Unit, by: Side): boolean {
  return visibilityOf(state, unit, by) === 'full';
}

/** Юнит, каким его видит сторона. У рубашки неизвестны тип и сила. */
export interface ViewUnit {
  id: string;
  side: Side;
  at: string;
  role: string | null;
  hp: number | null;
  acted: boolean;
  moved: boolean;
  battered: boolean;
  revealed: boolean;
  /** Батарея на перезарядке. */
  reloading: boolean;
  /** Зона патруля истребителя (видна обеим сторонам). */
  patrol: Patrol | null;
  /** Истребитель на штурмовке: в свою зону вернётся к следующему своему ходу. */
  away?: boolean;
  /** В этот ход по роте уже попали с воздуха: авиация с неё больше ничего не снимет. */
  bombed?: boolean;
  /** Операция: ветераны, +1 к атаке. */
  veteran?: boolean;
}

export interface PlayerView {
  viewer: Side;
  active: Side;
  phase: Phase;
  winner: Winner | null;
  days: number | null;
  weather: WeatherId;
  morale: Record<Side, number>;
  /** Своя рука; у противника видно только число карт. */
  hand: CardInst[];
  cardCounts: Record<Side, { hand: number; deck: number; reserve: number; discard: number }>;
  /** Своя «Внезапная атака» и «Обходной манёвр» в этот ход. */
  nightAttack: boolean;
  flankAttack: boolean;
  smoke: GameState['effects']['smoke'];
  /** Атака ждёт реакции (цель и атакующие видны обеим сторонам). */
  pending: GameState['pending'];
  round: number;
  turn: number;
  sides: GameState['sides'];
  airfields: GameState['airfields'];
  map: GameMap;
  units: ViewUnit[];
  visible: Set<string>;
  log: LogEntry[];
}

export function getPlayerView(state: GameState, viewer: Side): PlayerView {
  const visible = visibleTiles(state, viewer);
  const units: ViewUnit[] = [];
  for (const u of state.units) {
    const v = visibilityOf(state, u, viewer, visible);
    if (v === 'none') continue;
    units.push(
      v === 'full'
        ? {
            id: u.id,
            side: u.side,
            at: u.at,
            role: u.role,
            hp: u.hp,
            // Чужие приказы противнику не показываем.
            acted: u.side === viewer && u.acted,
            moved: u.side === viewer && u.moved,
            battered: u.battered,
            revealed: isRevealed(state, u),
            reloading: u.reloadUntil >= state.turn,
            patrol: u.patrol ?? null,
            ...((u.awayUntil ?? 0) >= state.turn ? { away: true } : {}),
            ...(u.airHit === state.turn ? { bombed: true } : {}),
            ...(u.veteran ? { veteran: true } : {}),
          }
        : {
            id: u.id,
            side: u.side,
            at: u.at,
            role: null,
            hp: null,
            acted: false,
            moved: false,
            battered: false,
            revealed: false,
            reloading: false,
            patrol: null,
          },
    );
  }
  const map: GameMap = {
    tiles: state.map.tiles.map((t) => ({
      ...t,
      forts: t.owner === viewer ? [...t.forts] : t.forts.filter((f) => f !== 'mines'),
    })),
  };
  const counts = (side: Side) => {
    const c = state.cards[side];
    return { hand: c.hand.length, deck: c.deck.length, reserve: c.reserve.length, discard: c.discard.length };
  };
  return {
    viewer,
    active: state.active,
    phase: state.phase,
    winner: state.winner,
    days: state.days,
    weather: state.weather,
    morale: { ...state.morale },
    hand: structuredClone(state.cards[viewer].hand),
    cardCounts: { attacker: counts('attacker'), defender: counts('defender') },
    nightAttack: state.effects.nightAttack[viewer] === state.turn,
    flankAttack: state.effects.flank?.side === viewer && state.effects.flank.turn === state.turn,
    smoke: Object.fromEntries(Object.entries(state.effects.smoke).filter(([, v]) => v.until >= state.turn)),
    pending: structuredClone(state.pending),
    round: state.round,
    turn: state.turn,
    sides: structuredClone(state.sides),
    airfields: structuredClone(state.airfields),
    map,
    units,
    visible,
    log: state.log.filter((e) => !e.only || e.only === viewer),
  };
}

/* — Прогноз боя по известной информации — */

/** Слагаемое прогноза; value нет — рота под рубашкой, её вклад неизвестен. */
export interface CombatPart {
  label: string;
  value: number | null;
  /** Это рота (а не бонус). */
  unit?: boolean;
  /** Почему у роты столько: местность, ночь, потери. */
  note?: string;
}

export interface CombatPreview {
  /** Из чего сложились атака и оборона: роты и бонусы. */
  attackParts: CombatPart[];
  defenseParts: CombatPart[];
  attack: number;
  /** Поддержка своей артиллерии (уже в attack). */
  attackSupport: number;
  /** Видимые батареи противника в дальности: могут добавить до стольких очков (уже в defenseMax). */
  enemySupportMax: number;
  defenseMin: number;
  defenseMax: number;
  /** Сколько защитников скрыто рубашкой. */
  unknown: number;
  /** Скрытые батареи противника могут добавить обороне до стольких очков (уже в defenseMax, если задан pool). */
  hiddenSupportMax: number;
  /** «Танки давят пехоту», уже учтённое в атаке (все защитники вскрыты, ПТ-пушек и техники нет). */
  overrun: number;
  /** Сколько добавится к атаке, если под рубашками не окажется ПТ-пушек и техники. */
  overrunPossible: number;
  /** Бонусы за направление удара (уже учтены в атаке и обороне). */
  angle: AngleBonus;
  /** Что добавили сыгранные карты: «Внезапная атака» и «Обходной манёвр» (уже в атаке). */
  cards: { surprise: number; flank: number };
  /** Под рубашкой может оказаться противотанковая пушка, а в атаке идёт техника (+RULES.combat.antitank обороне). */
  antitankRisk: boolean;
}

/**
  Кто из наземных рот противника скрыт от игрока — по одной записи на роту.
  Это состав, а не расстановка: где какая рота стоит, отсюда не узнать.
*/
export function hiddenRoles(state: GameState, view: PlayerView): string[] {
  const enemy = enemyOf(view.viewer);
  const seen = new Map(view.units.map((u) => [u.id, u]));
  return state.units.filter((u) => u.side === enemy && u.hp > 0 && unitDef(state, u).kind !== 'aircraft' && !seen.get(u.id)?.role).map((u) => u.role);
}

/** Поддержка снабжения стороны по карте вида (владельцы клеток известны обеим сторонам). */
function suppliedByMap(map: GameMap, side: Side): Set<string> {
  const isSource = (t: Tile) => t.owner === side && (t.terrain === 'hq' || t.coord.row === (side === 'attacker' ? 0 : 7));
  const out = new Set<string>();
  const queue = map.tiles.filter(isSource);
  for (const t of queue) out.add(coordToKey(t.coord));
  while (queue.length) {
    const t = queue.shift()!;
    for (const n of neighbors(t.coord)) {
      const nt = map.tiles[n.row * 8 + n.col];
      const k = coordToKey(n);
      if (nt.owner === side && !out.has(k)) {
        out.add(k);
        queue.push(nt);
      }
    }
  }
  return out;
}

export function previewCombat(view: PlayerView, unitIds: string[], target: string, ownSupport = 0, pool?: string[]): CombatPreview {
  const side = view.viewer;
  const enemy = enemyOf(side);
  const targetTile = view.map.tiles[keyToCoord(target).row * 8 + keyToCoord(target).col];
  const terrain = TERRAIN[targetTile.terrain];
  const ownSupply = suppliedByMap(view.map, side);
  const attackers = view.units.filter((u) => unitIds.includes(u.id) && u.role);
  const vehicles = attackers.some((u) => unitDef(view, { side, role: u.role! }).kind === 'vehicle');

  let attack = 0;
  const attackParts: CombatPart[] = [];
  const defenseParts: CombatPart[] = [];
  for (const u of attackers) {
    const def = unitDef(view, { side, role: u.role! });
    // Поправки называем по именам: игрок должен видеть, почему у роты именно столько.
    const mods: [string, number][] = [];
    const mod = (name: string, value: number) => value && mods.push([name, value]);
    if (def.kind === 'vehicle')
      mod(
        terrain.name.toLowerCase(),
        view.weather === 'rain' && targetTile.terrain === 'field' ? Math.min(0, terrain.vehicleAttackMod) : terrain.vehicleAttackMod,
      );
    if (def.traits?.includes('assault') && ['city', 'ruins', 'village'].includes(targetTile.terrain)) mod(terrain.name.toLowerCase(), 2);
    if (u.veteran) mod('ветераны', 1);
    if (u.battered) mod('потрёпана', -1);
    if (!ownSupply.has(u.at)) mod('нет снабжения', -1);
    if (isNight(view) && !view.nightAttack) mod('ночь', -1);
    const v = mods.reduce((sum, [, value]) => sum + value, def.attack ?? 0);
    attack += Math.max(0, v);
    attackParts.push({
      label: def.title,
      value: Math.max(0, v),
      unit: true,
      note: mods.map(([name, value]) => `${name} ${value > 0 ? '+' : '−'}${Math.abs(value)}`).join(', '),
    });
  }

  const defenders = view.units.filter(
    (u) => u.at === target && u.side === enemy && !(u.role && unitDef(view, { side: enemy, role: u.role }).kind === 'aircraft'),
  );
  let known = 0;
  let holds = false;
  let unknown = 0;
  for (const d of defenders) {
    if (!d.role) {
      unknown += 1;
      continue;
    }
    const def = unitDef(view, { side: enemy, role: d.role });
    const gun = vehicles && def.traits?.includes('antitank') ? RULES.combat.antitank : 0;
    const own = unitDefense(view, { side: enemy, role: d.role, hp: d.hp });
    known += own + gun;
    defenseParts.push({ label: def.title, value: own, unit: true, note: own < def.defense ? `потери −${def.defense - own}` : '' });
    if (gun) defenseParts.push({ label: 'пушка против танков', value: gun });
    if (def.kind === 'infantry' || def.kind === 'gun') holds = true;
  }
  const roster = Object.keys(ROSTERS[view.sides[enemy].nation])
    .map((role) => unitDef(view, { side: enemy, role }))
    .filter((d) => d.kind !== 'aircraft');
  const worst = Math.max(...roster.map((d) => d.defense + (vehicles && d.traits?.includes('antitank') ? RULES.combat.antitank : 0)));
  let fort = 0;
  if (targetTile.forts.includes('trench')) fort += 1;
  if (targetTile.forts.includes('bunker')) fort += 2;
  const malus = suppliedByMap(view.map, enemy).has(target) ? 0 : 1;
  attack += Math.min(RULES.combat.supportCap, ownSupport);
  let enemySupportMax = 0;
  for (const u of view.units) {
    if (!RULES.combat.defenseSupport) break;
    if (u.side !== enemy || !u.role || u.at === target) continue;
    const def = unitDef(view, { side: enemy, role: u.role });
    if (def.kind === 'artillery' && def.support && distance(keyToCoord(u.at), keyToCoord(target)) <= (def.range ?? 0)) {
      enemySupportMax += def.support;
    }
  }
  // Направление удара: с фланга и с тыла — бонус к атаке, только в лоб — бонус обороне.
  const angle = angleBonus(
    enemy,
    attackers.map((u) => u.at),
    target,
  );
  attack += angle.attack;
  const cards = {
    surprise: view.nightAttack ? attackers.length : 0,
    flank: view.flankAttack ? angle.flank + angle.rear : 0,
  };
  attack += cards.surprise + cards.flank;
  const min = known + (holds ? terrain.defenseBonus : 0) + fort - malus + angle.defense;
  // pool — кто у противника ещё не вскрыт: худший случай — самые сильные из них, плюс скрытые батареи.
  const hidden = (pool ?? []).map((role) => unitDef(view, { side: enemy, role }));
  const strongest = pool
    ? hidden
        .map((d) => d.defense + (vehicles && d.traits?.includes('antitank') ? RULES.combat.antitank : 0))
        .sort((x, y) => y - x)
        .slice(0, unknown)
        .reduce((sum, v) => sum + v, 0)
    : unknown * worst;
  const hiddenSupportMax = RULES.combat.defenseSupport ? hidden.reduce((sum, d) => sum + (d.kind === 'artillery' ? (d.support ?? 0) : 0), 0) : 0;
  // Танки давят пехоту — считаем, только когда все защитники вскрыты: иначе под рубашкой может быть ПТ-пушка.
  const tanks = attackers.filter((u) => unitDef(view, { side, role: u.role! }).kind === 'vehicle');
  const overrunPossible = overrunBonus(
    view,
    tanks.map((u) => ({ side, role: u.role! })),
    [],
    targetTile,
  );
  const overrun =
    unknown === 0
      ? overrunBonus(
          view,
          tanks.map((u) => ({ side, role: u.role! })),
          defenders.map((d) => ({ side: enemy, role: d.role! })),
          targetTile,
        )
      : 0;
  attack += overrun;
  const max =
    known +
    strongest +
    (holds || unknown > 0 ? terrain.defenseBonus : 0) +
    fort -
    malus +
    angle.defense +
    Math.min(RULES.combat.supportCap, enemySupportMax + hiddenSupportMax);
  const add = (list: CombatPart[], label: string, value: number) => value && list.push({ label, value });
  add(attackParts, 'батареи', Math.min(RULES.combat.supportCap, ownSupport));
  add(attackParts, 'танки давят пехоту', overrun);
  add(attackParts, 'с фланга', angle.flank * RULES.combat.flank);
  add(attackParts, 'с тыла', angle.rear * RULES.combat.rear);
  add(attackParts, '«Внезапная атака»', cards.surprise);
  add(attackParts, '«Обходной манёвр»', cards.flank);
  for (let i = 0; i < unknown; i++) defenseParts.push({ label: 'скрытая рота', value: null, unit: true });
  if (holds || unknown > 0) add(defenseParts, terrain.name.toLowerCase(), terrain.defenseBonus);
  add(defenseParts, 'окоп', targetTile.forts.includes('trench') ? 1 : 0);
  add(defenseParts, 'ДОТ', targetTile.forts.includes('bunker') ? 2 : 0);
  add(defenseParts, 'удар в лоб', angle.defense);
  add(defenseParts, 'нет снабжения', -malus);
  const antitankRisk = vehicles && unknown > 0 && (pool ? hidden.some((d) => d.traits?.includes('antitank')) : true);
  return {
    attackParts,
    defenseParts,
    attack,
    attackSupport: Math.min(RULES.combat.supportCap, ownSupport),
    enemySupportMax,
    hiddenSupportMax,
    overrun,
    overrunPossible: unknown > 0 ? overrunPossible : 0,
    angle,
    cards,
    antitankRisk,
    defenseMin: Math.max(0, min),
    defenseMax: Math.max(0, max),
    unknown,
  };
}
