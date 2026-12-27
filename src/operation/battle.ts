import type { CommandTrait } from '../data/commanders';
import type { NationId } from '../data/nations';
import type { ScenarioDef } from '../data/scenarios/standard';
import { TERRAIN, TERRAIN_SYMBOLS } from '../data/terrain';
import { UNITS } from '../data/units';
import { newGame, type GameState, type NewGameOptions, type Unit } from '../engine/game';
import { coordToKey } from '../engine/map';
import type { Side, TerrainId } from '../engine/types';
import type { Company, Division } from './army';
import { fighters, isVeteran } from './army';
import { at, SECTOR, type Land, type SectorDef, type Turn } from './world';

/*
  Бой за участок: из куска карты операции и рот дивизий собирается обычная партия движка.
  Наступающий в движке всегда внизу, поэтому участок поворачивается той стороной, откуда идёт удар.
*/

/** Сколько рот выходит на поле сразу; остальные — картами резерва в колоде. */
export const FIELD_LIMIT: Record<Side, number> = { attacker: 14, defender: 11 };
export const BATTLE_DAYS = 3;

/** Клетка движка → клетка участка [столбец, ряд с севера]. */
export function toLocal(turn: Turn, col: number, row: number): [number, number] {
  const last = SECTOR - 1;
  return (
    [
      [col, last - row],
      [row, col],
      [last - col, row],
      [last - row, last - col],
    ] as [number, number][]
  )[turn];
}

/** Обратно: клетка участка → клетка движка. */
function toEngine(turn: Turn, x: number, y: number): { col: number; row: number } {
  const last = SECTOR - 1;
  const [col, row] = [
    [x, last - y],
    [y, x],
    [last - x, y],
    [last - y, last - x],
  ][turn];
  return { col, row };
}

const SYMBOL = Object.fromEntries(Object.entries(TERRAIN_SYMBOLS).map(([k, v]) => [v, k])) as Record<TerrainId, string>;
SYMBOL.airfield = 'А';

/** Тактики и реакции, которые получает каждая сторона в бою операции. */
const TACTICS: Record<Side, Record<string, number>> = {
  attacker: {
    ...{ nightAttack: 1, breakthrough: 2, flank: 1, fireRaid: 1, scouts: 1, shootAndScoot: 1, smoke: 1, digIn: 1, reserves: 1, counterattack: 1 },
    ...{ double: 1, hospital: 1, repair: 1, march: 1, secondSortie: 1, sabotage: 1 },
  },
  defender: {
    ...{ breakthrough: 1, fireRaid: 1, scouts: 1, smoke: 1, digIn: 1, reserves: 1, noStepBack: 1, counterattack: 2, barrage: 1, fallBack: 1 },
    ...{ double: 1, hospital: 1, repair: 1, march: 1, secondSortie: 1, sabotage: 1, minefield: 1 },
  },
};

/** Карт в ход: колода операции толще обычной, поэтому и берут больше. */
const DRAW = 3;

export interface BattleSetup {
  sector: SectorDef;
  /** С какой стороны наступают. */
  turn: Turn;
  land: Land;
  seed: number;
  attacker: NationId;
  /** Дивизии и армейские части сторон. */
  forces: Record<Side, Division[]>;
  /** Насколько закопался обороняющийся: 0…3. */
  dug: number;
  /** Есть ли у стороны снабжение в операции. */
  supplied: Record<Side, boolean>;
  /** Командующие армиями. */
  commanders?: Record<NationId, CommandTrait>;
  /** Эта сторона расставляет роты сама: они ждут на лавке, а не стоят на поле. */
  manual?: Side;
}

/** Сколько потерянных рот стоят 1 духа. Наступление ломается от потерь, а оборона держится, пока держит опорные пункты. */
export const MORALE_RATE: Record<Side, number> = { attacker: 1, defender: 2 };

export interface BuiltBattle {
  state: GameState;
  turn: Turn;
  /** Роты резерва (карты в колоде): по сторонам, номера рот. */
  reserve: Record<Side, string[]>;
  /** Роты, вышедшие на поле с начала: кого из них нет среди уцелевших — погиб. */
  fielded: string[];
}

type Placed = NonNullable<NewGameOptions['companies']>[number];

export function buildBattle(b: BattleSetup): BuiltBattle {
  const { turn } = b;
  const ox = b.sector.col * SECTOR;
  const oy = b.sector.row * SECTOR;
  const land: TerrainId[][] = Array.from({ length: SECTOR }, (_, row) =>
    Array.from({ length: SECTOR }, (_, col) => {
      const [x, y] = toLocal(turn, col, row);
      return b.land.terrain[at(ox + x, oy + y)];
    }),
  );
  // Днепр вдоль тылового края: свой берег. Штабу и аэродрому нужна земля, а плыть за край карты некуда.
  for (const row of [0, SECTOR - 1]) if (land[row].filter((t) => t === 'river').length > SECTOR / 2) land[row] = land[row].map(() => 'field');

  // Опорные пункты: два на флангах и один в глубине обороны — смотря откуда удар.
  const [west, east, north, south] = b.sector.points;
  const flags = [
    [west, east, north],
    [north, south, east],
    [west, east, south],
    [north, south, west],
  ][turn].map(([x, y]) => {
    const c = toEngine(turn, x, y);
    return { ...c, key: coordToKey(c) };
  });
  const isFlag = (col: number, row: number) => flags.some((f) => f.col === col && f.row === row);

  // Тылы сторон: штаб, полевой аэродром и командные пункты.
  const put = (row: number, wish: number[], id: TerrainId): string => {
    const free = (col: number) => !isFlag(col, row) && ['field', 'forest', 'swamp', 'village'].includes(land[row][col]);
    const col = wish.find((c) => land[row][c] === 'field' && free(c)) ?? wish.find(free);
    if (col === undefined) throw new Error(`Негде поставить ${id} в ряду ${row + 1}: ${b.sector.name}`);
    land[row][col] = id;
    return coordToKey({ col, row });
  };
  const any = [3, 4, 2, 5, 1, 6, 0, 7];
  const fields = {} as Record<Side, string>;
  for (const [side, rear, front] of [
    ['attacker', 0, 1],
    ['defender', 7, 6],
  ] as [Side, number, number][]) {
    put(rear, any, 'hq');
    fields[side] = put(rear, [5, 6, 2, 1, 4, 3, 7, 0], 'airfield');
    put(front, [2, 1, 3, 0, 4, 5, 6, 7], 'command');
    put(front, [5, 6, 4, 7, 3, 2, 1, 0], 'command');
  }

  const owner = (row: number): Side => (row <= 1 ? 'attacker' : 'defender');
  const companies: Placed[] = [];
  const reserve: Record<Side, string[]> = { attacker: [], defender: [] };
  const decks = { attacker: { ...TACTICS.attacker }, defender: { ...TACTICS.defender } } as Record<Side, Record<string, number>>;
  const total: Record<Side, number> = { attacker: 0, defender: 0 };
  for (const side of ['attacker', 'defender'] as Side[]) {
    const cells = new Map<string, { col: number; row: number; units: Placed[] }>();
    for (let row = 0; row < SECTOR; row++)
      for (let col = 0; col < SECTOR; col++)
        if (owner(row) === side && TERRAIN[land[row][col]].capacity > 0) cells.set(coordToKey({ col, row }), { col, row, units: [] });

    const all = fighters(b.forces[side]);
    total[side] = all.length;
    const ground = all.filter((c) => UNITS[c.role].kind !== 'aircraft');
    const { field, rest } = pickField(ground, FIELD_LIMIT[side]);
    // Кто не поместился: обычно — картами в колоду, при ручной расстановке — на лавку без подсказки, куда встать.
    const later: Placed[] = [];
    const spare = (c: Company) => {
      if (b.manual === side) later.push(entry(side, c, ''));
      else {
        reserve[side].push(c.id);
        decks[side][c.role] = (decks[side][c.role] ?? 0) + 1;
      }
    };
    for (const c of all.filter((x) => UNITS[x.role].kind === 'aircraft').slice(0, 4)) companies.push(entry(side, c, fields[side]));
    for (const c of field) {
      const kind = UNITS[c.role].kind;
      let best: { key: string; score: number } | null = null;
      for (const [key, cell] of cells) {
        const t = TERRAIN[land[cell.row][cell.col]];
        if (cell.units.length >= t.capacity) continue;
        if (kind === 'vehicle' && (t.vehicleAccess === 'no' || t.vehicleAccess === 'stop')) continue;
        const score = placeScore(side, c.role, cell, t.defenseBonus, flags);
        if (!best || score > best.score) best = { key, score };
      }
      if (!best) {
        spare(c);
        continue;
      }
      const unit = entry(side, c, best.key);
      cells.get(best.key)!.units.push(unit);
      companies.push(unit);
    }
    rest.forEach(spare);
    companies.push(...later);
  }

  const scenario: ScenarioDef = {
    id: `op-${b.sector.id}`,
    name: b.sector.name,
    terrain: [...land].reverse().map((line, i) => line.map((id, col) => SYMBOL[id] + (isFlag(col, SECTOR - 1 - i) ? '*' : '')).join(' ')),
    owners: [...land].reverse().map((line, i) => line.map((id) => (id === 'river' ? '-' : owner(SECTOR - 1 - i) === 'attacker' ? 'A' : 'D')).join('')),
    airfields: (['attacker', 'defender'] as Side[]).map((side) => ({ at: fields[side], kind: 'main', capacity: 4, owner: side })),
    days: BATTLE_DAYS,
    income: { attacker: b.supplied.attacker ? 6 : 3, defender: b.supplied.defender ? 3 : 1 },
    startSupply: { attacker: b.supplied.attacker ? 5 : 1, defender: b.supplied.defender ? 4 : 1 },
    startForces: { attacker: { ground: {}, air: {} }, defender: { ground: {}, air: {} } },
    startLayout: { attacker: {}, defender: {} },
    fortifications: {},
    echelons: [],
    objectives: { city: flags.map((f) => f.key), cityNeed: 2, heights: [] },
    morale: { attacker: 6 + Math.round(total.attacker * 0.7), defender: 6 + Math.round(total.defender * 0.7) },
    unitsPerMoralePoint: { ...MORALE_RATE },
    fortPoints: 4 + b.dug * 3 + (b.sector.key ? 2 : 0),
    draw: DRAW,
    decks,
  };
  const nations = { attacker: b.attacker, defender: b.attacker === 'su' ? 'de' : 'su' } as Record<Side, NationId>;
  return {
    state: newGame({
      scenario,
      custom: true,
      companies,
      setup: true,
      seed: b.seed,
      nations,
      ...(b.commanders ? { commanders: { attacker: b.commanders[nations.attacker], defender: b.commanders[nations.defender] } } : {}),
      ...(b.manual ? { bench: { side: b.manual, limit: FIELD_LIMIT[b.manual] } } : {}),
    }),
    turn,
    reserve,
    fielded: companies.map((c) => c.company!),
  };
}

function entry(side: Side, c: Company, key: string): Placed {
  return { side, role: c.role, at: key, hp: c.hp, company: c.id, ...(isVeteran(c) ? { veteran: true } : {}) };
}

/** Кто выходит на поле сразу: сначала разные рода войск, потрёпанные роты — раньше целых (целым быть в резерве). */
function pickField(all: Company[], limit: number): { field: Company[]; rest: Company[] } {
  const order = ['mediumtank', 'rifle', 'atgun', 'assault', 'divgun', 'mortar', 'howitzer', 'rocket', 'sapper', 'heavytank', 'lighttank', 'recon', 'aagun'];
  const queues = order.map((role) => all.filter((c) => c.role === role).sort((a, b) => a.hp - b.hp));
  const picked: Company[] = [];
  // Стрелков и танков берём по две за круг — это основа строя.
  while (picked.length < limit && queues.some((q) => q.length))
    for (const [i, q] of queues.entries()) for (let n = 0; n < (i < 2 ? 2 : 1) && q.length && picked.length < limit; n++) picked.push(q.shift()!);
  // Ставим сначала пехоту и танки: орудия и батареи встают к ним.
  const rank = (c: Company) => ['infantry', 'vehicle', 'gun', 'artillery'].indexOf(UNITS[c.role].kind);
  return { field: picked.sort((a, b) => rank(a) - rank(b)), rest: queues.flat() };
}

function placeScore(
  side: Side,
  role: string,
  cell: { col: number; row: number; units: Placed[] },
  cover: number,
  flags: { col: number; row: number }[],
): number {
  const kind = UNITS[role].kind;
  const crowd = cell.units.length;
  const near = Math.min(...flags.map((f) => Math.abs(f.col - cell.col)));
  const mates = cell.units.map((u) => UNITS[u.role].kind);
  // Чуть ближе к середине — чтобы одинаковые клетки выбирались ровно, а не с края.
  const mid = -Math.abs(cell.col - 3.5) * 0.05;
  if (side === 'attacker') {
    if (kind === 'artillery' || role === 'aagun') return (cell.row === 0 ? 5 : 0) - crowd * 1.5 + mid;
    const front = cell.row === 1 ? 5 : 0;
    // Танк с пехотой в одной клетке — ударный кулак; три роты в клетке — уже тесно.
    const pair = kind === 'vehicle' && mates.includes('infantry') ? 2.5 : 0;
    return front - near * 0.7 - crowd * (crowd > 1 ? 2 : 1) + pair + mid;
  }
  const flag = flags.some((f) => f.col === cell.col && f.row === cell.row);
  if (kind === 'artillery') return (cell.row === 5 || cell.row === 4 ? 5 : cell.row === 6 ? 3 : 0) - crowd * 3 - (flag ? 3 : 0) + mid;
  if (role === 'aagun') return (cell.row === 4 || cell.row === 5 ? 3 : 0) + (mates.includes('artillery') ? 2 : 0) - crowd + mid;
  if (kind === 'vehicle') return (cell.row === 4 ? 5 : cell.row === 3 ? 4 : 0) - crowd * 1.5 - near * 0.3 + mid;
  if (kind === 'gun') return (cell.row === 2 ? 4 : cell.row === 3 ? 3 : 0) + (flag ? 3 : 0) + (mates.includes('infantry') ? 2 : 0) - crowd - near * 0.3 + mid;
  return (cell.row === 2 ? 5 : cell.row === 3 ? 3 : cell.row === 4 ? 1.5 : 0) + (flag ? 5 : 0) + cover * 1.2 - crowd * 5 - near * 0.4 + mid;
}

/** Чем кончился бой для каждой роты: номер → оставшаяся прочность (0 — погибла). */
export function companyResults(state: GameState, reserve: Record<Side, string[]>, companies: Map<string, Company>): Map<string, number> {
  const out = new Map<string, number>();
  for (const u of state.units) if (u.company) out.set(u.company, Math.max(0, u.hp));
  for (const side of ['attacker', 'defender'] as Side[]) {
    const c = state.cards[side];
    const left: Record<string, number> = {};
    for (const id of [...c.hand.map((x) => x.cardId), ...c.deck, ...c.discard, ...c.reserve]) left[id] = (left[id] ?? 0) + 1;
    const fresh: Record<string, Unit[]> = {};
    for (const u of state.units) if (u.side === side && !u.company && !u.temp) (fresh[u.role] ??= []).push(u);
    for (const id of reserve[side]) {
      const comp = companies.get(id);
      if (!comp) continue;
      if ((left[comp.role] ?? 0) > 0) {
        left[comp.role] -= 1;
        out.set(id, comp.hp);
      } else {
        const u = fresh[comp.role]?.shift();
        out.set(id, u ? u.hp : 0);
      }
    }
  }
  return out;
}

/** Перенести на карту операции то, что бой сделал с местностью. */
export function scarLand(land: Land, sector: SectorDef, state: GameState, turn: Turn) {
  for (const t of state.map.tiles) {
    const [x, y] = toLocal(turn, t.coord.col, t.coord.row);
    const i = at(sector.col * SECTOR + x, sector.row * SECTOR + y);
    const was = land.terrain[i];
    if (was === 'city' && t.terrain === 'ruins') land.terrain[i] = 'ruins';
    // Взорванный мост к следующему бою восстанавливают понтоном.
    if (was === 'bridge' && t.terrain === 'river') land.terrain[i] = 'pontoon';
    const scar = state.scars?.[coordToKey(t.coord)];
    if (!scar) continue;
    const old = land.scars[i] ?? { craters: 0, burnt: 0, wrecks: [] };
    land.scars[i] = {
      craters: Math.min(9, old.craters + scar.craters),
      burnt: Math.min(6, old.burnt + scar.burnt),
      wrecks: [...old.wrecks, ...scar.wrecks].slice(-3),
    };
  }
}
