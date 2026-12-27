import { COMMANDERS, TRAIT_INFO, TRAITS, type CommandTrait } from '../data/commanders';
import type { NationId } from '../data/nations';
import { botAction } from '../bot/bot';
import { applyAction, type GameState, type Scar } from '../engine/game';
import { coordToKey } from '../engine/map';
import { nextRandom } from '../engine/random';
import type { Side } from '../engine/types';
import { companyPower, divisionPower, fighters, maxHp, replacementCost, TEMPLATES, type Company, type Division } from './army';
import { buildBattle, companyResults, scarLand, toLocal, type BuiltBattle } from './battle';
import { dateOf, SCENARIO, type Arrival, type Posting } from './scenario';
import { at, FROM, SECTOR, SECTOR_BY_ID, sectorNeighbors, SECTORS, sectorsBeside, startTerrain, turnOf, type Land, type Turn } from './world';

/* Операция: дивизии, участки, сутки. Состояние — обычный JSON: сохраняется и откатывается целиком. */

export const OP_DAYS = SCENARIO.days;
export const KEYS_NEED = 2;
/** Больше дивизий одной стороны на участке не помещается. */
export const STACK = 2;
export const MAX_DUG = 3;
/** Дивизия, в которой осталось меньше рот, отводится в резерв армии. */
const MIN_COMPANIES = 3;

export const other = (n: NationId): NationId => (n === 'su' ? 'de' : 'su');

export interface SectorState {
  owner: NationId;
  /** Насколько закопался гарнизон: растёт на 1 за спокойные сутки. */
  dug: number;
}

export interface Battle extends BuiltBattle {
  attacker: NationId;
  target: string;
  divisions: Record<Side, string[]>;
}

export interface Report {
  sector: string;
  winner: NationId;
  attacker: NationId;
  reason: string;
  /** Потеряно рот и сколько их было. */
  lost: Record<NationId, number>;
  had: Record<NationId, number>;
  notes: string[];
}

export interface Operation {
  /** 1 — операции на прежней карте: они не открываются. */
  v: 2;
  seed: number;
  rng: number;
  /** Черты командующих армиями. */
  commanders?: Record<NationId, CommandTrait>;
  player: NationId;
  day: number;
  /** orders — приказы игрока; battle — идёт бой; enemy — противник ещё не закончил сутки. */
  phase: 'orders' | 'battle' | 'over';
  sectors: Record<string, SectorState>;
  divisions: Division[];
  /** Подкрепления в пути. */
  due: Arrival[];
  /** Очки пополнения армии. */
  pool: Record<NationId, number>;
  /** Наступление в эти сутки уже было. */
  struck: Record<NationId, boolean>;
  land: Land;
  battle: Battle | null;
  /** После боя закончить сутки: наступал противник. */
  endAfterBattle: boolean;
  report: Report | null;
  log: { day: number; text: string }[];
  winner: { nation: NationId; reason: string } | null;
}

export const NATION_NAME: Record<NationId, string> = { su: 'СССР', de: 'Германия' };

/** Командующий армией: имя, звание и черта. */
export function commanderOf(op: Pick<Operation, 'commanders'>, nation: NationId) {
  const trait = op.commanders?.[nation];
  return trait ? { trait, nation, ...COMMANDERS[nation][trait] } : null;
}

const chief = (commanders: Record<NationId, CommandTrait>, n: NationId) => {
  const c = commanderOf({ commanders }, n)!;
  return `${c.name} («${TRAIT_INFO[c.trait].title}»)`;
};

/** Дивизия полного штата. */
function raise(id: string, { nation, name, short, kind, sector }: Omit<Posting, 'sector'> & { sector: string | null }): Division {
  const companies = Object.entries(TEMPLATES[nation][kind]).flatMap(([role, count]) =>
    Array.from({ length: count }, (_, i): Company => ({ id: `${id}-${role}${i}`, role, hp: maxHp(nation, role), battles: 0 })),
  );
  return { id, nation, name, short, kind, sector, companies, acted: false };
}

const KEY_NAMES = SECTORS.filter((s) => s.key)
  .map((s) => s.name)
  .join(', ');

/** commander — кого выбрал игрок; командующий противника выпадает случайно и известен с первых суток. */
export function newOperation(player: NationId, seed: number, commander?: CommandTrait): Operation {
  const enemy = other(player);
  const commanders = commander && ({ [player]: commander, [enemy]: TRAITS[seed % TRAITS.length] } as Record<NationId, CommandTrait>);
  const divisions = SCENARIO.lineup.map((d, i) => raise(`d${i}`, d));
  for (const nation of ['su', 'de'] as NationId[])
    divisions.push(raise(`army-${nation}`, { nation, name: 'Армейские части', short: 'Армия', kind: 'army', sector: null }));
  return {
    v: 2,
    ...(commanders ? { commanders } : {}),
    seed,
    rng: seed,
    player,
    day: 1,
    phase: 'orders',
    sectors: Object.fromEntries(
      SECTORS.map((s) => {
        const owner: NationId = SCENARIO.soviet.includes(s.id) ? 'su' : 'de';
        return [s.id, { owner, dug: SCENARIO.dug.at[s.id] ?? SCENARIO.dug[owner] }];
      }),
    ),
    divisions,
    due: SCENARIO.arrivals.map((a) => ({ ...a })),
    pool: { ...SCENARIO.pool },
    struck: { su: false, de: false },
    land: { terrain: startTerrain(), scars: {} },
    battle: null,
    endAfterBattle: false,
    report: null,
    log: [
      { day: 1, text: `${SCENARIO.opening} К исходу ${dateOf(OP_DAYS)} нужно держать два города из трёх: ${KEY_NAMES}.` },
      ...(commanders ? [{ day: 1, text: `${[player, enemy].map((n) => `${NATION_NAME[n]}: командует ${chief(commanders, n)}`).join('. ')}.` }] : []),
    ],
    winner: null,
  };
}

/* — Запросы — */

export const divisionsAt = (op: Pick<Operation, 'divisions'>, sector: string) => op.divisions.filter((d) => d.sector === sector);
export const divisionById = (op: Pick<Operation, 'divisions'>, id: string) => op.divisions.find((d) => d.id === id)!;
export const armyOf = (op: Pick<Operation, 'divisions'>, nation: NationId) => op.divisions.find((d) => d.nation === nation && d.kind === 'army')!;
export const keysHeld = (op: Pick<Operation, 'sectors'>, nation: NationId) => SECTORS.filter((s) => s.key && op.sectors[s.id].owner === nation).length;

/** Участки, которые связаны со штабом армии своими участками. */
export function suppliedSectors(op: Pick<Operation, 'sectors'>, nation: NationId): Set<string> {
  const start = SECTORS.find((s) => s.hq === nation)!.id;
  const out = new Set<string>();
  if (op.sectors[start].owner !== nation) return out;
  const queue = [start];
  out.add(start);
  while (queue.length)
    for (const n of sectorNeighbors(queue.shift()!))
      if (op.sectors[n].owner === nation && !out.has(n)) {
        out.add(n);
        queue.push(n);
      }
  return out;
}

/** Разведка видит дивизии противника на участках рядом со своими. */
export function isScouted(op: Pick<Operation, 'sectors'>, viewer: NationId, sector: string): boolean {
  return op.sectors[sector].owner === viewer || sectorsBeside(sector).some((n) => op.sectors[n].owner === viewer);
}

/** Куда дивизия может перейти: на свой участок рядом или на пустой участок противника. */
export function marchTargets(op: Operation, id: string): Set<string> {
  const d = divisionById(op, id);
  const out = new Set<string>();
  if (!d?.sector || d.acted || op.phase !== 'orders') return out;
  for (const n of sectorNeighbors(d.sector)) {
    const here = divisionsAt(op, n);
    if (op.sectors[n].owner === d.nation ? here.length < STACK : here.length === 0) out.add(n);
  }
  return out;
}

/** Участки, которые дивизия может атаковать. */
export function strikeTargets(op: Operation, id: string): Set<string> {
  const d = divisionById(op, id);
  const out = new Set<string>();
  if (!d?.sector || d.acted || op.phase !== 'orders' || op.struck[d.nation]) return out;
  for (const n of sectorNeighbors(d.sector)) if (op.sectors[n].owner !== d.nation && divisionsAt(op, n).length > 0) out.add(n);
  return out;
}

/** Все дивизии, которые могут участвовать в ударе по участку. */
export function strikers(op: Operation, nation: NationId, target: string): Division[] {
  return op.divisions.filter((d) => d.nation === nation && !d.acted && d.sector && sectorNeighbors(target).includes(d.sector));
}

export interface Odds {
  attack: number;
  defense: number;
  ratio: number;
  /** Сколько рот у сторон вместе с армейскими частями. */
  companies: Record<Side, number>;
}

/** Соотношение сил до боя: силы сторон с армейскими частями, оборона — с поправкой на окопы. */
export function odds(op: Operation, divisions: string[], target: string): Odds {
  const att = divisions.map((id) => divisionById(op, id));
  const nation = att[0]?.nation ?? op.player;
  const def = divisionsAt(op, target);
  const both = (list: Division[], n: NationId) => [...list, armyOf(op, n)].filter(Boolean);
  const power = (list: Division[], n: NationId) => fighters(list).reduce((sum, c) => sum + companyPower(n, c), 0);
  const attack = power(both(att, nation), nation);
  const defense = power(both(def, other(nation)), other(nation)) * (1 + 0.08 * op.sectors[target].dug);
  const count = (list: Division[]) => fighters(list).length;
  return {
    attack,
    defense,
    ratio: attack / Math.max(1, defense),
    companies: { attacker: count(both(att, nation)), defender: count(both(def, other(nation))) },
  };
}

/** Насколько удачен удар при таком соотношении — по пробным боям бота с ботом. */
export function chances(ratio: number, own: Side = 'attacker'): { label: string; tone: 'good' | 'even' | 'risk' | 'bad' } {
  if (own === 'defender') {
    if (ratio >= 1.2) return { label: 'Противник сильнее', tone: 'bad' };
    if (ratio >= 0.95) return { label: 'Силы равны', tone: 'risk' };
    if (ratio >= 0.75) return { label: 'Оборона крепче', tone: 'even' };
    return { label: 'Мы сильнее', tone: 'good' };
  }
  if (ratio >= 1.2) return { label: 'Перевес', tone: 'good' };
  if (ratio >= 0.95) return { label: 'Хорошие шансы', tone: 'even' };
  if (ratio >= 0.75) return { label: 'Рискованно', tone: 'risk' };
  return { label: 'Сил не хватает', tone: 'bad' };
}

/** Доля сил дивизии от полного штата. */
export function strengthOf(d: Division): number {
  const full = Object.entries(TEMPLATES[d.nation][d.kind]).reduce((sum, [role, n]) => sum + n * maxHp(d.nation, role), 0);
  return d.companies.reduce((sum, c) => sum + c.hp, 0) / full;
}

/** Ход дивизии можно взять назад, если он не открыл новых участков противника. */
export function canUndo(prev: Operation, next: Operation): boolean {
  const seen = (op: Operation) =>
    SECTORS.filter((s) => op.sectors[s.id].owner !== op.player && isScouted(op, op.player, s.id) && divisionsAt(op, s.id).length > 0).length;
  return next.phase === 'orders' && next.day === prev.day && !next.report && seen(next) <= seen(prev);
}

/* — Приказы. Каждая функция возвращает новое состояние. — */

const copy = (op: Operation): Operation => structuredClone(op);
const say = (op: Operation, text: string) => op.log.push({ day: op.day, text });

function take(op: Operation, sector: string, nation: NationId) {
  op.sectors[sector] = { owner: nation, dug: 0 };
}

export function march(prev: Operation, id: string, to: string): Operation {
  if (!marchTargets(prev, id).has(to)) throw new Error('Сюда дивизия не дойдёт');
  const op = copy(prev);
  moveDivision(op, divisionById(op, id), to);
  checkWinner(op);
  return op;
}

function moveDivision(op: Operation, d: Division, to: string) {
  const name = SECTOR_BY_ID[to].name;
  if (op.sectors[to].owner !== d.nation) {
    take(op, to, d.nation);
    say(op, `${d.name} без боя занимает участок ${name}.`);
  } else say(op, `${d.name} переходит на участок ${name}.`);
  d.sector = to;
  d.acted = true;
}

/** С какой стороны идёт удар: по первой дивизии. */
export const strikeTurn = (op: Operation, divisions: string[], target: string): Turn => turnOf(divisionById(op, divisions[0]).sector!, target);

/** Собрать бой по дивизиям на карте. Одни и те же дивизии, участок и число дают один и тот же бой. */
function muster(op: Operation, att: Division[], def: Division[], target: string, seed: number): Battle {
  const nation = att[0].nation;
  const enemy = other(nation);
  const built = buildBattle({
    sector: SECTOR_BY_ID[target],
    turn: strikeTurn(
      op,
      att.map((d) => d.id),
      target,
    ),
    land: op.land,
    seed,
    attacker: nation,
    forces: { attacker: [...att, armyOf(op, nation)], defender: [...def, armyOf(op, enemy)] },
    dug: op.sectors[target].dug,
    commanders: op.commanders,
    supplied: { attacker: att.some((d) => suppliedSectors(op, nation).has(d.sector!)), defender: suppliedSectors(op, enemy).has(target) },
    manual: nation === op.player ? 'attacker' : 'defender',
  });
  // Противник расставляет роты сразу: игрок видит уже готовую оборону.
  while (built.state.phase === 'setup' && (built.state.active === 'attacker') !== (nation === op.player))
    built.state = applyAction(built.state, botAction(built.state));
  return { ...built, attacker: nation, target, divisions: { attacker: att.map((d) => d.id), defender: def.map((d) => d.id) } };
}

/** Начать бой за участок. */
export function strike(prev: Operation, divisions: string[], target: string): Operation {
  const op = copy(prev);
  const att = divisions.map((id) => divisionById(op, id));
  if (att.length === 0 || att.length > STACK) throw new Error('В ударе участвуют одна или две дивизии');
  const nation = att[0].nation;
  if (op.struck[nation]) throw new Error('Наступление в эти сутки уже было');
  for (const d of att) if (!strikeTargets(op, d.id).has(target)) throw new Error(`${d.name} не достаёт до участка`);
  op.battle = muster(op, att, divisionsAt(op, target), target, 1 + Math.floor(nextRandom(op) * 900000));
  op.phase = 'battle';
  op.struck[nation] = true;
  for (const d of att) d.acted = true;
  say(op, `${att.map((d) => d.name).join(' и ')} — наступление на участок ${SECTOR_BY_ID[target].name} ${FROM[op.battle.turn]}.`);
  return op;
}

/** Тот же бой с начала. Пока бой не окончен, дивизии и карта не тронуты, поэтому он собирается точно таким же. */
export function restartBattle(prev: Operation): Operation {
  const op = copy(prev);
  const b = op.battle!;
  const list = (side: Side) => b.divisions[side].map((id) => divisionById(op, id));
  op.battle = muster(op, list('attacker'), list('defender'), b.target, b.state.seed);
  return op;
}

/** Игрок отводит дивизии без боя: участок потерян, роты целы. */
export function yieldSector(prev: Operation): Operation {
  const op = copy(prev);
  const b = op.battle!;
  settle(op, b.attacker, 'Гарнизон отошёл без боя', { su: 0, de: 0 }, []);
  return op;
}

/** Бой окончен: потери, следы на карте, отход проигравших. */
export function finishBattle(prev: Operation, state: GameState): Operation {
  const op = copy(prev);
  const b = op.battle!;
  const companies = new Map(op.divisions.flatMap((d) => d.companies.map((c) => [c.id, c] as const)));
  // Резерв той стороны, что расставлялась сама, известен только после расстановки.
  const results = companyResults(state, { ...b.reserve, ...state.reserved }, companies);
  const lost: Record<NationId, number> = { su: 0, de: 0 };
  const notes: string[] = [];
  const fought = [...b.divisions.attacker, ...b.divisions.defender, 'army-su', 'army-de'].map((id) => divisionById(op, id)).filter(Boolean);
  const winner = state.winner?.side === 'attacker' ? b.attacker : other(b.attacker);
  const back: Record<NationId, number> = { su: 0, de: 0 };
  for (const d of fought) {
    const fallen: Company[] = [];
    for (const c of d.companies) {
      c.hp = results.get(c.id) ?? (b.fielded.includes(c.id) ? 0 : c.hp);
      c.battles += 1;
      if (c.hp <= 0) fallen.push(c);
    }
    // Поле осталось за победителем: он собирает половину разбитых рот, проигравший — четверть.
    const saved = Math.round(fallen.length * (d.nation === winner ? 0.5 : 0.25));
    for (const c of fallen.slice(0, saved)) c.hp = 1;
    back[d.nation] += saved;
    lost[d.nation] += fallen.length - saved;
    d.companies = d.companies.filter((c) => c.hp > 0);
  }
  if (back.su || back.de) notes.push(`Остатки разбитых рот вернулись к своим: СССР ${back.su}, Германия ${back.de}.`);
  scarLand(op.land, SECTOR_BY_ID[b.target], state, b.turn);
  settle(op, winner, state.winner?.reason ?? '', lost, notes);
  return op;
}

function settle(op: Operation, winner: NationId, reason: string, lost: Record<NationId, number>, notes: string[]) {
  const b = op.battle!;
  const name = SECTOR_BY_ID[b.target].name;
  const loser = other(winner);
  const count = (n: NationId) =>
    [...b.divisions.attacker, ...b.divisions.defender, `army-${n}`]
      .map((id) => divisionById(op, id))
      .filter((d) => d?.nation === n)
      .reduce((sum, d) => sum + d.companies.length, 0) + lost[n];
  const had = { su: count('su'), de: count('de') };

  if (winner === b.attacker) {
    const beaten = b.divisions.defender.map((id) => divisionById(op, id));
    take(op, b.target, winner);
    for (const d of b.divisions.attacker.map((id) => divisionById(op, id))) d.sector = b.target;
    for (const d of beaten) {
      const back = refuge(op, b.target, loser);
      if (back) {
        d.sector = back;
        d.acted = true;
        notes.push(`${d.name} отходит на участок ${SECTOR_BY_ID[back].name}.`);
      } else {
        notes.push(`${d.name}: окружение, все роты потеряны.`);
        op.divisions = op.divisions.filter((x) => x.id !== d.id);
      }
    }
  }
  for (const d of [...op.divisions]) {
    if (d.kind === 'army' || d.companies.length >= MIN_COMPANIES) continue;
    op.pool[d.nation] += d.companies.reduce((sum, c) => sum + replacementCost(c.role), 0);
    op.divisions = op.divisions.filter((x) => x.id !== d.id);
    notes.push(`${d.name}: потери слишком велики, остатки отведены в резерв армии.`);
  }
  say(op, `Бой за участок ${name}: победа — ${NATION_NAME[winner]}. Потери рот: СССР ${lost.su}, Германия ${lost.de}.`);
  for (const n of notes) say(op, n);
  op.report = { sector: b.target, winner, attacker: b.attacker, reason, lost, had, notes };
  op.battle = null;
  op.phase = 'orders';
  checkWinner(op);
  if (op.endAfterBattle) {
    op.endAfterBattle = false;
    if (!op.winner) nightfall(op);
  }
}

/** Куда отойти разбитой дивизии: ближайший свой участок с местом; соседние заняты — дальше в тыл. Нет — окружена. */
function refuge(op: Operation, from: string, nation: NationId): string | undefined {
  const supplied = suppliedSectors(op, nation);
  const seen = new Set([from]);
  let edge = [from];
  while (edge.length > 0) {
    const next = [...new Set(edge.flatMap(sectorNeighbors))].filter((n) => !seen.has(n) && op.sectors[n].owner === nation);
    for (const n of next) seen.add(n);
    const room = next.filter((n) => divisionsAt(op, n).length < STACK);
    if (room.length > 0) return room.sort((x, y) => Number(supplied.has(y)) - Number(supplied.has(x)) || rearness(y, nation) - rearness(x, nation))[0];
    edge = next;
  }
  return undefined;
}

/** Насколько участок в тылу стороны: чем меньше переходов до штаба армии, тем глубже. */
function rearness(id: string, nation: NationId): number {
  let steps = 0;
  let reach = new Set([SECTORS.find((s) => s.hq === nation)!.id]);
  while (!reach.has(id)) {
    reach = new Set([...reach, ...[...reach].flatMap(sectorNeighbors)]);
    steps += 1;
  }
  return -steps;
}

function win(op: Operation, nation: NationId, reason: string) {
  op.winner = { nation, reason };
  op.phase = 'over';
  say(op, `Операция окончена: победа — ${NATION_NAME[nation]}, ${reason}.`);
}

function checkWinner(op: Operation) {
  if (op.winner) return;
  for (const nation of ['su', 'de'] as NationId[]) {
    const enemy = other(nation);
    if (op.sectors[SECTORS.find((s) => s.hq === enemy)!.id].owner === nation) return win(op, nation, 'взят штаб армии противника');
    if (!op.divisions.some((d) => d.nation === enemy && d.kind !== 'army')) return win(op, nation, 'у противника не осталось дивизий');
  }
}

/** Ночь: пополнение, окопы, новые сутки. */
function nightfall(op: Operation) {
  for (const nation of ['su', 'de'] as NationId[]) {
    const supplied = suppliedSectors(op, nation);
    op.pool[nation] += 2;
    for (const d of op.divisions.filter((x) => x.nation === nation)) {
      const army = d.kind === 'army';
      if (!army && !supplied.has(d.sector!)) {
        say(op, `${d.name}: отрезаны от штаба, пополнения нет.`);
        continue;
      }
      const rested = army || !d.acted;
      for (const c of d.companies) c.hp = Math.min(maxHp(nation, c.role), c.hp + (rested ? 9 : 1));
      if (rested) refit(op, d, army ? 1 : 3);
    }
  }
  for (const s of SECTORS) if (divisionsAt(op, s.id).length > 0) op.sectors[s.id].dug = Math.min(MAX_DUG, op.sectors[s.id].dug + 1);
  if (op.day >= OP_DAYS) {
    const su = keysHeld(op, 'su') >= KEYS_NEED;
    return win(op, su ? 'su' : 'de', `к исходу ${dateOf(OP_DAYS)} держит два города из трёх`);
  }
  op.day += 1;
  op.struck = { su: false, de: false };
  for (const d of op.divisions) d.acted = false;
  arrive(op);
}

/** Подкрепления приходят утром. Место занято или потеряно — выгружаются на ближайшем к нему своём участке. */
function arrive(op: Operation) {
  for (const a of op.due.filter((x) => x.day <= op.day)) {
    const free = op.sectors[a.sector].owner === a.nation && divisionsAt(op, a.sector).length < STACK;
    const sector = free ? a.sector : refuge(op, a.sector, a.nation);
    if (!sector) continue;
    op.due = op.due.filter((x) => x.short !== a.short);
    op.divisions.push(raise(`r${a.day}`, { ...a, sector }));
    say(op, `${NATION_NAME[a.nation]}: подошло подкрепление — ${a.name}, участок ${SECTOR_BY_ID[sector].name}.`);
  }
}

/** Доукомплектовать дивизию до штата, не больше limit рот за ночь. */
function refit(op: Operation, d: Division, limit: number) {
  let left = limit;
  const added: number[] = [];
  for (const [role, count] of Object.entries(TEMPLATES[d.nation][d.kind])) {
    let missing = count - d.companies.filter((c) => c.role === role).length;
    while (missing > 0 && left > 0 && op.pool[d.nation] >= replacementCost(role)) {
      op.pool[d.nation] -= replacementCost(role);
      d.companies.push({ id: `n${op.day}-${d.id}-${left}`, role, hp: maxHp(d.nation, role), battles: 0 });
      missing -= 1;
      left -= 1;
      added.push(1);
    }
  }
  if (added.length) say(op, `${d.name}: пополнение, рот +${added.length}.`);
}

/* — Конец суток: ходит противник — */

/** Противник двигает дивизии и, если есть перевес, наступает. После — ночь (или бой, и ночь после него). */
export function endDay(prev: Operation): Operation {
  let op = copy(prev);
  op.report = null;
  const ai = other(op.player);
  const plan = planStrike(op, ai);
  if (!plan || plan.empty) {
    if (plan) moveDivision(op, divisionById(op, plan.divisions[0]), plan.target);
    regroup(op, ai);
    checkWinner(op);
    if (!op.winner) nightfall(op);
    return op;
  }
  const busy = new Set(plan.divisions);
  regroup(op, ai, busy);
  op = strike(op, plan.divisions, plan.target);
  op.endAfterBattle = true;
  return op;
}

interface Plan {
  divisions: string[];
  target: string;
  empty: boolean;
}

const sectorValue = (id: string) => (SECTOR_BY_ID[id].hq ? 5 : SECTOR_BY_ID[id].key ? 4 : 1);

/** Сила противника на соседних участках. */
function threat(op: Operation, sector: string, nation: NationId): number {
  return sectorNeighbors(sector)
    .flatMap((n) => divisionsAt(op, n))
    .filter((d) => d.nation !== nation)
    .reduce((sum, d) => sum + divisionPower(d), 0);
}

function planStrike(op: Operation, nation: NationId): Plan | null {
  let best: { plan: Plan; score: number } | null = null;
  const consider = (plan: Plan, score: number) => {
    if (!best || score > best.score) best = { plan, score };
  };
  // Уходя, нельзя открывать противнику город или штаб.
  const exposes = (d: Division) => {
    if (!SECTOR_BY_ID[d.sector!].key && !SECTOR_BY_ID[d.sector!].hq) return 0;
    return divisionsAt(op, d.sector!).filter((x) => x.id !== d.id).length === 0 && threat(op, d.sector!, nation) > 0 ? 3 : 0;
  };
  const behind = keysHeld(op, nation) < KEYS_NEED;
  const needRatio = behind ? (op.day >= OP_DAYS - 2 ? 0.75 : 0.95) : 1.1;
  for (const s of SECTORS) {
    if (op.sectors[s.id].owner === nation) continue;
    const near = op.divisions.filter((d) => d.nation === nation && !d.acted && d.sector && sectorNeighbors(s.id).includes(d.sector));
    if (near.length === 0) continue;
    if (divisionsAt(op, s.id).length === 0) {
      const d = near.sort((a, b) => exposes(a) - exposes(b))[0];
      consider({ divisions: [d.id], target: s.id, empty: true }, 2 + sectorValue(s.id) * 2 - exposes(d) * 2);
      continue;
    }
    const groups = near.flatMap((a, i) => [[a], ...near.slice(i + 1).map((b) => [a, b])]);
    for (const g of groups) {
      const { ratio } = odds(
        op,
        g.map((d) => d.id),
        s.id,
      );
      if (ratio < needRatio) continue;
      consider(
        { divisions: g.map((d) => d.id), target: s.id, empty: false },
        Math.min(ratio, 2) * 2 + sectorValue(s.id) - g.reduce((sum, d) => sum + exposes(d), 0) - (g.length - 1) * 0.5,
      );
    }
  }
  const found = best as { plan: Plan; score: number } | null;
  return found && found.score > 1.5 ? found.plan : null;
}

/** Остальные дивизии: из тыла — туда, где тяжелее; потрёпанные на спокойном участке отдыхают. */
function regroup(op: Operation, nation: NationId, busy = new Set<string>()) {
  const need = (id: string) => {
    const own = divisionsAt(op, id).reduce((sum, d) => sum + divisionPower(d), 0);
    const t = threat(op, id, nation);
    // Тыл без противника рядом охранять незачем. Штаб — тоже, пока по соседству есть своя дивизия: она успеет подойти.
    const helped = sectorNeighbors(id).some((n) => divisionsAt(op, n).some((d) => d.nation === nation));
    if (t === 0 && (!SECTOR_BY_ID[id].hq || helped)) return -5;
    return t * 0.5 - own + sectorValue(id) * 3 + (divisionsAt(op, id).length === 0 ? 6 : 0);
  };
  for (const d of op.divisions.filter((x) => x.nation === nation && x.sector && !x.acted && !busy.has(x.id))) {
    const here = d.sector!;
    const power = divisionPower(d);
    // Сколько не хватит здесь, если дивизия уйдёт.
    const stay = need(here) + power;
    let best: { to: string; gain: number } | null = null;
    for (const n of sectorNeighbors(here)) {
      if (op.sectors[n].owner !== nation || divisionsAt(op, n).length >= STACK) continue;
      const gain =
        Math.max(
          need(n),
          ...sectorNeighbors(n)
            .filter((m) => op.sectors[m].owner === nation && m !== here && divisionsAt(op, m).length < STACK)
            .map((m) => need(m) - 4),
        ) - stay;
      if (gain > 2 && (!best || gain > best.gain)) best = { to: n, gain };
    }
    if (best) moveDivision(op, d, best.to);
  }
}

/* — Связь карты операции с полем боя — */

/** Следы прошлых боёв на участке — по клеткам поля боя. */
export function sectorScars(land: Land, sector: string, turn: Turn): Record<string, Scar> {
  const s = SECTOR_BY_ID[sector];
  const out: Record<string, Scar> = {};
  for (let row = 0; row < SECTOR; row++)
    for (let col = 0; col < SECTOR; col++) {
      const [x, y] = toLocal(turn, col, row);
      const scar = land.scars[at(s.col * SECTOR + x, s.row * SECTOR + y)];
      if (scar) out[coordToKey({ col, row })] = scar;
    }
  return out;
}
