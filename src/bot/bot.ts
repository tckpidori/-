import { CARDS } from '../data/cards';
import { TERRAIN } from '../data/terrain';
import {
  airBattle,
  airDamage,
  doubleOf,
  REPAIR_HP,
  airPenalty,
  applyAction,
  canAttack,
  enemyOf,
  fortBlock,
  clashOf,
  FIRE_RAID_DAMAGE,
  flakOver,
  INFRASTRUCTURE,
  inPatrolZone,
  isAircraft,
  isNight,
  assaultDamage,
  outcomeOf,
  patrolRivals,
  patrolsOf,
  STRAFE_DAMAGE,
  supportUnits,
  tacticArea,
  tileOf,
  unitDef,
  volleyDamage,
  type Action,
  type AttackAction,
  type GameState,
  type Patrol,
  type Unit,
} from '../engine/game';
import { getLegalActions } from '../engine/legal';
import { coordToKey, distance, keyToCoord, neighbors } from '../engine/map';
import type { Side, Tile } from '../engine/types';
import { getPlayerView, previewCombat, type PlayerView, type ViewUnit } from '../engine/vision';

/*
  Утилитарный бот (11.5): перебирает допустимые действия, оценивает их по своему виду с туманом
  и делает лучшее, пока есть действие с положительной оценкой. Веса — в BOT_WEIGHTS.
*/

export const BOT_WEIGHTS = {
  /** Минимальная оценка, ради которой бот вообще что-то делает. */
  threshold: 0.6,
  /** Атаковать, если средний прогноз (атака − середина диапазона обороны) не меньше этого: Атакующему — смелее, Обороне — осторожнее. */
  attackMargin: { attacker: 1, defender: 2 },
  attackSure: 14,
  attackLikely: 7,
  tileValue: 3,
  capture: 6,
  /** За каждую прочность, которую снимет удачная атака. */
  assaultDamage: 0.8,
  advance: 1.4,
  reinforce: 1.2,
  holeAtFront: 5,
  fireDamage: 1.6,
  /** Ослабить клетку перед штурмом: за каждую снятую прочность. */
  soften: 1.5,
  deployBase: 3,
  /** Марш, после которого танки сразу ударят: доля от оценки удара (приказов уйдёт два). */
  dash: 0.6,
};

/** Ценность клетки как цели или как того, что надо удержать. */
function tileValue(t: Tile): number {
  let v = 1;
  if (t.keyPoint) v += 4;
  if (t.terrain === 'bridge') v += 3;
  if (t.terrain === 'city' || t.terrain === 'ruins') v += 2;
  if (t.terrain === 'height') v += 2;
  if (['airfield', 'command', 'station'].includes(t.terrain)) v += 2;
  if (t.terrain === 'hq') v += 20;
  if (t.terrain === 'village') v += 0.5;
  return v;
}

const tileAt = (view: PlayerView, key: string) => {
  const c = keyToCoord(key);
  return view.map.tiles[c.row * 8 + c.col];
};

/** Расстояние по проходимым клеткам от набора целей (реки обходятся по мостам). */
function distanceField(view: PlayerView, goals: string[]): Map<string, number> {
  const dist = new Map<string, number>();
  const queue = [...goals];
  for (const g of goals) dist.set(g, 0);
  while (queue.length) {
    const k = queue.shift()!;
    for (const n of neighbors(keyToCoord(k))) {
      const nk = coordToKey(n);
      if (dist.has(nk) || TERRAIN[tileAt(view, nk).terrain].capacity === 0) continue;
      dist.set(nk, dist.get(k)! + 1);
      queue.push(nk);
    }
  }
  return dist;
}

interface Ctx {
  state: GameState;
  view: PlayerView;
  side: Side;
  enemy: Side;
  goals: Map<string, number>;
  front: Map<string, number>;
  /** Нехватка обороны на своих клетках у линии фронта. */
  need: Map<string, number>;
  enemyBatteries: ViewUnit[];
  /** Свои наземные роты и их цена: что прикрывать истребителям. */
  guarded: { at: string; cost: number }[];
}

function groundOf(view: PlayerView, key: string, side: Side): ViewUnit[] {
  return view.units.filter((u) => u.at === key && u.side === side && !(u.role && unitDef(view, { side, role: u.role }).kind === 'aircraft'));
}

function isFront(view: PlayerView, key: string, side: Side): boolean {
  return neighbors(keyToCoord(key)).some((n) => tileAt(view, coordToKey(n)).owner === enemyOf(side));
}

/** Угроза своей клетке: видимые роты противника по соседству (рубашка — как средняя рота). */
function threatOf(ctx: Ctx, key: string): number {
  let threat = 0;
  for (const n of neighbors(keyToCoord(key))) {
    for (const u of groundOf(ctx.view, coordToKey(n), ctx.enemy)) {
      const def = u.role ? unitDef(ctx.view, { side: ctx.enemy, role: u.role }) : null;
      threat += def ? (def.attack ?? 0) : 2.5;
    }
  }
  return threat;
}

/** Опасность клетки: угроза атаки соседей плюс огонь видимых батарей противника, которые до неё достают. */
function dangerOf(ctx: Ctx, key: string): number {
  const c = keyToCoord(key);
  let fire = 0;
  for (const b of ctx.enemyBatteries) {
    const d = unitDef(ctx.view, { side: ctx.enemy, role: b.role! });
    if (distance(keyToCoord(b.at), c) <= (d.range ?? 0)) fire += (d.fire ?? 0) * 0.6;
  }
  return threatOf(ctx, key) + fire;
}

function defenseOf(ctx: Ctx, key: string, extra: ViewUnit[] = [], without: string[] = []): number {
  const t = tileAt(ctx.view, key);
  const units = [...groundOf(ctx.view, key, ctx.side).filter((u) => !without.includes(u.id)), ...extra];
  let v = 0;
  let holds = false;
  for (const u of units) {
    const def = unitDef(ctx.view, { side: ctx.side, role: u.role! });
    v += def.defense;
    if (def.kind === 'infantry' || def.kind === 'gun') holds = true;
  }
  if (holds) v += TERRAIN[t.terrain].defenseBonus;
  if (t.forts.includes('trench')) v += 1;
  if (t.forts.includes('bunker')) v += 2;
  return v;
}

function makeCtx(state: GameState, side: Side): Ctx {
  const view = getPlayerView(state, side);
  const enemy = enemyOf(side);
  const keys = view.map.tiles.map((t) => coordToKey(t.coord));
  // Атакующий идёт к мостам, городу, высотам; Оборона тянется к своей линии фронта.
  const goalKeys =
    side === 'attacker'
      ? keys.filter((k) => tileAt(view, k).owner !== side && tileValue(tileAt(view, k)) > 2)
      : keys.filter((k) => tileAt(view, k).owner === side && isFront(view, k, side));
  const frontKeys = keys.filter((k) => tileAt(view, k).owner === side && isFront(view, k, side));
  const ctx: Ctx = {
    state,
    view,
    side,
    enemy,
    goals: distanceField(view, goalKeys),
    front: distanceField(view, frontKeys),
    need: new Map(),
    enemyBatteries: view.units.filter((u) => u.side === enemy && u.role && unitDef(view, { side: enemy, role: u.role }).kind === 'artillery'),
    guarded: view.units.flatMap((u) => {
      const d = u.side === side && u.role ? unitDef(view, { side, role: u.role }) : null;
      return d && d.kind !== 'aircraft' && d.kind !== 'decoy' ? [{ at: u.at, cost: d.cost }] : [];
    }),
  };
  for (const k of frontKeys) {
    const value = tileValue(tileAt(view, k));
    ctx.need.set(k, threatOf(ctx, k) + (side === 'defender' ? value * 0.8 : 0) - defenseOf(ctx, k));
  }
  // Оборона: пустые клетки берега напротив противника — там Атакующий наведёт понтон. Рота на берегу стройку запрещает.
  if (side === 'defender') {
    for (const k of keys) {
      const t = tileAt(view, k);
      if (t.terrain !== 'river') continue;
      const around = neighbors(keyToCoord(k)).map(coordToKey);
      if (!around.some((n) => tileAt(view, n).owner === enemy)) continue;
      const building = t.build?.side === enemy;
      for (const n of around) {
        if (tileAt(view, n).owner !== side || groundOf(view, n, side).length > 0) continue;
        ctx.need.set(n, Math.max(ctx.need.get(n) ?? 0, building ? 6 : 1.5));
      }
    }
  }
  // Свой штаб: если противник в двух клетках — держать там гарнизон.
  const hq = keys.find((k) => tileAt(view, k).terrain === 'hq' && tileAt(view, k).owner === side);
  if (hq) {
    const gap = Math.min(...view.map.tiles.filter((t) => t.owner === enemy).map((t) => distance(t.coord, keyToCoord(hq))));
    if (gap <= 3) ctx.need.set(hq, Math.max(ctx.need.get(hq) ?? 0, (gap <= 2 ? 10 : 6) - defenseOf(ctx, hq)));
  }
  return ctx;
}

const unitById = (ctx: Ctx, id: string) => ctx.view.units.find((u) => u.id === id)!;
const defOf = (ctx: Ctx, u: ViewUnit) => unitDef(ctx.view, { side: u.side, role: u.role! });

function enemyTilesInRange(ctx: Ctx, key: string, range: number): number {
  const c = keyToCoord(key);
  return ctx.view.map.tiles.filter((t) => t.owner === ctx.enemy && distance(c, t.coord) <= range && distance(c, t.coord) > 0).length;
}

/* — Оценки действий — */

function scoreMove(ctx: Ctx, ids: string[], to: string): number {
  const w = BOT_WEIGHTS;
  const units = ids.map((id) => unitById(ctx, id));
  const from = units[0].at;
  const dest = tileAt(ctx.view, to);
  const defs = units.map((u) => defOf(ctx, u));
  const artillery = defs.every((d) => d.kind === 'artillery');
  let score = 0;

  if (artillery) {
    const range = Math.min(...defs.map((d) => d.range ?? 0));
    if (isFront(ctx.view, from, ctx.side) && !isFront(ctx.view, to, ctx.side)) score += 3;
    if (isFront(ctx.view, to, ctx.side) || dest.owner !== ctx.side) return -5;
    if (enemyTilesInRange(ctx, from, range) === 0 && enemyTilesInRange(ctx, to, range) > 0) score += 2.5;
    return score;
  }

  const power = defs.reduce((s, d) => s + (d.attack ?? 0), 0);
  if (dest.owner !== ctx.side) {
    // Оборона контратакует пустые клетки, только если это важная клетка.
    score += ctx.side === 'attacker' ? w.capture + tileValue(dest) * w.tileValue : tileValue(dest) >= 3 ? tileValue(dest) * 2 : -2;
  }

  if (ctx.side === 'attacker') {
    const before = ctx.goals.get(from) ?? 9;
    const after = ctx.goals.get(to) ?? 9;
    score += (before - after) * w.advance * Math.max(1, power / 3);
  } else {
    const needTo = ctx.need.get(to);
    if (ctx.need.has(from) && tileAt(ctx.view, from).terrain === 'hq') score -= 6;
    if (needTo !== undefined) {
      const added = defs.reduce((s, d) => s + d.defense, 0);
      score += Math.min(Math.max(needTo, 0), added) * w.reinforce;
    }
    const before = ctx.front.get(from) ?? 9;
    const after = ctx.front.get(to) ?? 9;
    if (before > 1) score += (before - after) * 0.8;
  }

  // Не оставлять дыр на передовой.
  if (isFront(ctx.view, from, ctx.side)) {
    const left = groundOf(ctx.view, from, ctx.side).filter((u) => !ids.includes(u.id));
    if (left.length === 0) score -= w.holeAtFront * (ctx.side === 'defender' ? 1 : 0.4) + tileValue(tileAt(ctx.view, from));
    else if (ctx.side === 'defender') {
      const needFrom = ctx.need.get(from) ?? 0;
      const after = needFrom + defs.reduce((s, d) => s + d.defense, 0);
      if (after > 0) score -= Math.min(after, 6) * 0.8;
    }
  }
  // Не лезть туда, где разобьют: соседние роты противника и его батареи в дальности.
  const danger = dangerOf(ctx, to);
  const def = defs.reduce((s, d) => s + d.defense, 0) + TERRAIN[dest.terrain].defenseBonus;
  const value = defs.reduce((s, d) => s + d.cost, 0) / 3;
  const slack = ctx.side === 'attacker' ? 3 : 1;
  if (danger > def + slack) score -= (danger - def - slack) * 0.5 * Math.max(1, value);
  return score;
}

/** Командующий-танкист: танки, доехав, бьют в тот же ход — марш стоит столько, сколько лучший удар с новой клетки. */
function dashValue(ctx: Ctx, ids: string[], to: string): number {
  const own = ctx.view.sides[ctx.side];
  if (own.commander !== 'tanks' || own.orders < 2) return 0;
  const tanks = ids.filter((id) => defOf(ctx, unitById(ctx, id)).kind === 'vehicle');
  if (tanks.length === 0) return 0;
  const there: Ctx = { ...ctx, view: { ...ctx.view, units: ctx.view.units.map((u) => (tanks.includes(u.id) ? { ...u, at: to } : u)) } };
  const prey = neighbors(keyToCoord(to))
    .map(coordToKey)
    .filter((k) => tileAt(ctx.view, k).terrain !== 'hq' && groundOf(ctx.view, k, ctx.enemy).length > 0);
  return Math.max(0, ...prey.map((target) => scoreAttack(there, { type: 'attack', target, unitIds: tanks }))) * BOT_WEIGHTS.dash;
}

function scoreAttack(ctx: Ctx, action: AttackAction): number {
  const w = BOT_WEIGHTS;
  const support = supportUnits(ctx.state, ctx.side, action.target).reduce((s, b) => s + (unitDef(ctx.state, b).support ?? 0), 0);
  const p = previewCombat(ctx.view, action.unitIds, action.target, support);
  const worst = p.attack - p.defenseMax;
  const mid = p.attack - (p.defenseMin + p.defenseMax) / 2;
  const t = tileAt(ctx.view, action.target);
  const sources = new Set(action.unitIds.map((id) => unitById(ctx, id).at)).size;
  const cost = sources * 1.2 + action.unitIds.length * 0.3;
  const hp = groundOf(ctx.view, action.target, ctx.enemy).reduce((sum, u) => sum + (u.hp ?? 2), 0);
  const hit = (diff: number) => Math.min(hp, assaultDamage(outcomeOf(diff), action.unitIds.length, p.angle.rear)) * w.assaultDamage;
  if (worst >= 1) return w.attackSure + tileValue(t) * w.tileValue + Math.min(worst, 4) + hit(worst) - cost;
  if (mid >= w.attackMargin[ctx.side]) return w.attackLikely + tileValue(t) * 2 + mid + hit(mid) - cost - p.unknown;
  return -10;
}

function victimsValue(ctx: Ctx, key: string): { value: number; count: number; vehicles: number } {
  let value = 0;
  let vehicles = 0;
  const list = groundOf(ctx.view, key, ctx.enemy);
  for (const u of list) {
    if (!u.role) {
      value += 2;
      continue;
    }
    const d = unitDef(ctx.view, { side: ctx.enemy, role: u.role });
    if (d.kind === 'decoy') continue;
    value += d.cost / Math.max(1, d.hp) + (u.revealed && d.kind === 'artillery' ? 2 : 0);
    if (d.kind === 'vehicle') vehicles += 1;
  }
  return { value, count: list.length, vehicles };
}

/** Сколько прочности огонь может снять на клетке: больше, чем там есть, не снимешь. */
function fireCapacity(ctx: Ctx, key: string): number {
  let cap = 0;
  for (const u of groundOf(ctx.view, key, ctx.enemy)) {
    const d = u.role ? unitDef(ctx.view, { side: ctx.enemy, role: u.role }) : null;
    if (d?.kind === 'decoy') {
      cap += 1;
      continue;
    }
    cap += u.hp ?? d?.hp ?? 2;
  }
  return cap;
}

/** Ценность огня перед штурмом: потерянная прочность снижает оборону клетки, а свои роты рядом ещё могут ударить. */
function softenValue(ctx: Ctx, key: string, dmg: number): number {
  const dealt = Math.min(dmg, fireCapacity(ctx, key));
  if (dealt <= 0) return 0;
  const ready = neighbors(keyToCoord(key))
    .map(coordToKey)
    .flatMap((k) =>
      ctx.view.units.filter((u) => u.at === k && u.side === ctx.side && !u.acted && u.role && canAttack(ctx.view, { side: ctx.side, role: u.role })),
    );
  if (ready.length === 0) return 0;
  return BOT_WEIGHTS.soften * dealt + tileValue(tileAt(ctx.view, key)) * 0.6 + Math.min(ready.length, 3) * 0.5;
}

function scoreFire(ctx: Ctx, ids: string[], target: string): number {
  const t = tileAt(ctx.view, target);
  const batteries = ids.map((id) => ctx.state.units.find((u) => u.id === id)!);
  const dmg = volleyDamage(ctx.state, batteries, tileOf(ctx.state, target));
  const heavy = batteries.some((b) => unitDef(ctx.state, b).heavy);
  const v = victimsValue(ctx, target);
  let score = 0;
  if (v.count > 0) score += Math.min(dmg, fireCapacity(ctx, target)) * BOT_WEIGHTS.fireDamage * Math.max(1, v.value / v.count / 1.5);
  score += softenValue(ctx, target, dmg);
  if (heavy && (INFRASTRUCTURE.includes(t.terrain) || t.forts.some((f) => f !== 'mines'))) score += 3;
  if (heavy && t.terrain === 'pontoon' && t.owner === ctx.enemy) score += 5;
  // Стройка противника (понтон, полевой аэродром): огонь сбрасывает прогресс.
  if (t.build && t.build.side === ctx.enemy) score += 3 + t.build.done * 2;
  if (v.count > 0 && neighbors(keyToCoord(target)).some((n) => tileAt(ctx.view, coordToKey(n)).owner === ctx.side)) score += 1;
  if (ctx.state.phase === 'prep') {
    // Артподготовка вслепую: по укреплениям и ключевым клеткам у линии фронта.
    score += 1 + t.forts.filter((f) => f !== 'mines').length * 1.5 + (t.keyPoint ? 1 : 0) + (isFront(ctx.view, target, ctx.enemy) ? 1 : 0);
  }
  return score;
}

function scoreSortie(ctx: Ctx, ids: string[], target: string): number {
  const planes = ids.map((id) => unitById(ctx, id));
  const t = tileAt(ctx.view, target);
  const tc = keyToCoord(target);
  const v = victimsValue(ctx, target);
  const cover = TERRAIN[t.terrain].cover + (t.forts.includes('trench') ? 1 : 0) + (t.forts.includes('bunker') ? 1 : 0);
  // Зоны патруля видны обеим сторонам: кого перехватят или свяжут боем, тот до цели не дойдёт.
  const battle = airBattle(
    ctx.state,
    ids.map((id) => ctx.state.units.find((u) => u.id === id)!),
    target,
  );
  const busy = new Set([...battle.duels.map((x) => x.escort.id), ...battle.turned.map((x) => x.plane.id)]);
  const strikers = planes.filter((p) => !busy.has(p.id)).map((p) => defOf(ctx, p));
  // Каждый самолёт снимает с роты не больше 1, но самолёты складываются — пока на клетке есть что снимать.
  const there = groundOf(ctx.view, target, ctx.enemy).length;
  let score = 0;
  let hits = 0;
  for (const d of strikers) {
    if (d.airRole === 'recon') {
      const square = [tc, { col: tc.col + 1, row: tc.row }, { col: tc.col, row: tc.row + 1 }, { col: tc.col + 1, row: tc.row + 1 }]
        .filter((c) => c.col < 8 && c.row < 8)
        .map(coordToKey);
      score += square.filter((k) => !ctx.view.visible.has(k) && tileAt(ctx.view, k).owner === ctx.enemy).length * 0.9;
    } else if (d.airRole === 'bomber' && !t.damaged && (INFRASTRUCTURE.includes(t.terrain) || t.terrain === 'airfield')) {
      score += 5 + v.value * 0.5;
    } else {
      hits += Math.min(there, d.airRole === 'fighter' ? STRAFE_DAMAGE : airDamage(d, v.vehicles > 0, cover, airPenalty(ctx.state)));
    }
  }
  hits = Math.min(hits, fireCapacity(ctx, target));
  if (hits > 0) score += hits * BOT_WEIGHTS.fireDamage * Math.max(1, v.value / v.count / 1.5) + softenValue(ctx, target, hits);
  if (score === 0) return 0;
  if (planes.some((p) => p.hp === 1 && p.role === 'fighter')) return 0;
  // Истребитель, улетев на штурмовку, до своего хода не прикрывает свою зону.
  for (const p of planes) if (p.patrol) score -= 1 + Math.min(3, patrolValue(ctx, p.patrol, p.id) * 0.1);
  const flak = flakOver(ctx.view, ctx.view.units, ctx.enemy, target).length;
  score -= battle.turned.length * 2.5 + battle.duels.reduce((sum, d) => sum + 0.5 + d.clash.ownLoss - d.clash.foeLoss, 0) + flak * strikers.length * 1.5;
  return score;
}

/** Ценность зоны патруля: сколько своих наземных рот она прикрывает от налётов. Кого уже прикрыл другой истребитель, почти не в счёт. */
function patrolValue(ctx: Ctx, p: Patrol, fighterId: string): number {
  const others = ctx.state.units.flatMap((o) => (o.id !== fighterId && o.side === ctx.side && o.patrol ? [o.patrol] : []));
  let value = 0;
  for (const u of ctx.guarded) {
    if (!inPatrolZone(p, u.at)) continue;
    // Чуть ценнее те, к кому точка ближе: так зона встаёт над серединой своих, а не с краю.
    const near = 1 - 0.03 * distance(keyToCoord(p.at), keyToCoord(u.at));
    value += u.cost * near * (others.some((o) => inPatrolZone(o, u.at)) ? 0.3 : 1);
  }
  return value;
}

function scorePatrol(ctx: Ctx, unitId: string, p: Patrol): number {
  const cur = ctx.state.units.find((u) => u.id === unitId)?.patrol;
  const now = cur ? patrolValue(ctx, cur, unitId) : 0;
  const gain = patrolValue(ctx, p, unitId) - now;
  const u = ctx.state.units.find((o) => o.id === unitId)!;
  // Подбитому лучше постоять на ремонте: следующий бой его собьёт.
  if (u.hp < 2) return 0;
  // В зоне чужой патруль — будет бой, и его исход известен заранее.
  const rival = patrolRivals(ctx.state, ctx.side, p.at)[0];
  if (rival) {
    const c = clashOf(ctx.state, u, rival);
    if (c.ownLoss > c.foeLoss) return 0;
    const ready = ctx.state.units.filter((o) => o.side === ctx.side && o.id !== u.id && isAircraft(ctx.state, o) && !o.acted);
    const fighter = (o: Unit) => unitDef(ctx.state, o).airRole === 'fighter';
    // Связанный боем или сбитый патруль в этот ход никого не перехватит: чистить небо надо до налёта.
    const cleared = rival.airFight === ctx.state.turn ? 0 : Math.min(2, ready.filter((o) => !fighter(o)).length) * 1.5;
    // Поровну — если второй истребитель сразу добьёт ослабленного или целый самолёт откроет дорогу налёту.
    if (c.ownLoss === c.foeLoss && !(cleared && u.hp > 2) && !ready.some((o) => fighter(o) && o.hp >= rival.hp)) return 0;
    const won = c.foeLoss > c.ownLoss ? 1 + c.foeLoss * 0.4 : 0;
    return 1.3 + won + (rival.hp <= c.foeLoss ? 1 : 0) + cleared + Math.max(-1, gain * 0.05);
  }
  // Переносить зону — только ради заметной прибавки, иначе истребитель мечется каждый ход.
  return gain > Math.max(2, now * 0.25) ? 0.7 + gain * 0.1 : 0;
}

function deployScore(ctx: Ctx, role: string, at: string, cost: number): number {
  const def = unitDef(ctx.view, { side: ctx.side, role });
  const supplyLeft = ctx.view.sides[ctx.side].supply - cost;
  const holdsReaction = ctx.view.hand.some((c) => CARDS[c.cardId].type === 'reaction');
  let score = BOT_WEIGHTS.deployBase + def.cost * 0.6;
  if (ctx.side === 'defender' && holdsReaction && supplyLeft < 2) score -= 2.5;
  if (def.kind === 'aircraft') return score;
  if (def.kind === 'decoy') return TERRAIN[tileAt(ctx.view, at).terrain].closed ? 1 : 0;
  const field = ctx.side === 'attacker' ? ctx.goals : ctx.front;
  const d = field.get(at) ?? 9;
  score -= d * 0.4;
  if (def.kind === 'artillery' && isFront(ctx.view, at, ctx.side)) score -= 3;
  score += Math.max(0, ctx.need.get(at) ?? 0) * (tileAt(ctx.view, at).terrain === 'hq' ? 0.8 : ctx.side === 'defender' ? 0.3 : 0);
  return score;
}

/** Лучшая атака, которой до верной победы не хватает не больше extra очков; 0 — такой нет. */
function almostWon(ctx: Ctx, legal: Action[], extra: (a: AttackAction) => number): number {
  let best = 0;
  for (const a of legal) {
    if (a.type !== 'attack') continue;
    const support = supportUnits(ctx.state, ctx.side, a.target).reduce((sum, b) => sum + (unitDef(ctx.state, b).support ?? 0), 0);
    const p = previewCombat(ctx.view, a.unitIds, a.target, support);
    const mid = p.attack - (p.defenseMin + p.defenseMax) / 2;
    const margin = BOT_WEIGHTS.attackMargin[ctx.side];
    if (mid < margin && mid + extra(a) >= margin) best = Math.max(best, 3 + tileValue(tileAt(ctx.view, a.target)));
  }
  return best;
}

function scoreTactic(ctx: Ctx, cardId: string, target: string | undefined, legal: Action[]): number {
  const orders = ctx.view.sides[ctx.side].orders;
  const area = target ? tacticArea(ctx.state, cardId, target) : [];
  switch (cardId) {
    case 'reserves':
      return 4;
    case 'nightAttack':
      return almostWon(ctx, legal, (a) => a.unitIds.length * (isNight(ctx.view) ? 2 : 1));
    case 'digIn':
      return area
        .filter((k) => isFront(ctx.view, k, ctx.side))
        .reduce((sum, k) => sum + 1.2 + Math.min(3, Math.max(0, threatOf(ctx, k) - defenseOf(ctx, k)) * 0.5), 0);
    case 'smoke':
      return area
        .filter((k) =>
          ctx.enemyBatteries.some((b) => distance(keyToCoord(b.at), keyToCoord(k)) <= (unitDef(ctx.view, { side: ctx.enemy, role: b.role! }).range ?? 0)),
        )
        .reduce((sum, k) => sum + groundOf(ctx.view, k, ctx.side).reduce((v, u) => v + defOf(ctx, u).cost, 0) * 0.15, 0);
    case 'flank':
      return orders <= 2 && legal.filter((a) => a.type === 'attack' || a.type === 'move').length > 0 ? 3 : 0;
    case 'shootAndScoot':
      if (orders === 0 || !target) return 0;
      return groundOf(ctx.view, target, ctx.side).some((u) => {
        const range = defOf(ctx, u).range ?? 0;
        return ctx.view.units.some((e) => e.side === ctx.enemy && ctx.view.visible.has(e.at) && distance(keyToCoord(e.at), keyToCoord(target)) <= range);
      })
        ? 3
        : 0;
    case 'breakthrough': {
      if (orders === 0 || !target) return 0;
      // Есть смысл, когда рядом есть кого бить или куда идти, и вернётся не одна рота.
      const back = groundOf(ctx.view, target, ctx.side).filter((u) => u.acted && canAttack(ctx.view, { side: ctx.side, role: u.role! }));
      return back.length >= 2 && isFront(ctx.view, target, ctx.side) ? 2 + back.length : 0;
    }
    case 'fireRaid': {
      if (!target) return 0;
      const v = victimsValue(ctx, target);
      if (v.count === 0) return 0;
      const dmg = Math.min(FIRE_RAID_DAMAGE, fireCapacity(ctx, target));
      return dmg * BOT_WEIGHTS.fireDamage * Math.max(1, v.value / v.count / 1.5) + softenValue(ctx, target, dmg);
    }
    case 'double': {
      const twin = target && isFront(ctx.view, target, ctx.side) ? doubleOf(ctx.state, target, ctx.side) : null;
      return twin ? 2 + (unitDef(ctx.state, twin.unit).cost * twin.unit.hp) / unitDef(ctx.state, twin.unit).hp / 2 : 0;
    }
    case 'hospital':
    case 'repair': {
      const missing = area
        .flatMap((k) => groundOf(ctx.view, k, ctx.side))
        .filter((u) => (defOf(ctx, u).kind === 'vehicle') === (cardId === 'repair'))
        .reduce((sum, u) => sum + Math.min(cardId === 'repair' ? REPAIR_HP : 9, defOf(ctx, u).hp - (u.hp ?? 0)), 0);
      return missing >= 2 ? missing * 1.5 : 0;
    }
    case 'march':
      return ctx.side === 'attacker' && orders >= 2 ? 1.5 : 0;
    case 'secondSortie': {
      const planes = ctx.state.units.filter((u) => u.side === ctx.side && u.acted && ['attack', 'bomber'].includes(unitDef(ctx.state, u).airRole ?? ''));
      const targets = ctx.view.units.filter((u) => u.side === ctx.enemy && ctx.view.visible.has(u.at)).length;
      return planes.length > 0 && targets >= 2 ? 2.5 : 0;
    }
    case 'sabotage':
      return 2.5;
    case 'minefield':
      return area.filter((k) => isFront(ctx.view, k, ctx.side)).length * 0.8;
    case 'scouts': {
      const hidden = ctx.view.units.filter((u) => u.side === ctx.enemy && !u.role && area.includes(u.at)).length;
      return orders > 1 ? hidden * 0.8 : 0;
    }
    default:
      return 0;
  }
}

/** Сапёры: Атакующий наводит понтоны и разбирает заграждения, Оборона минирует передовую и взрывает мосты под угрозой. */
function scoreEngineer(ctx: Ctx, a: Extract<Action, { type: 'engineer' }>): number {
  const t = tileAt(ctx.view, a.at);
  const near = neighbors(keyToCoord(a.at)).map((n) => tileAt(ctx.view, coordToKey(n)));
  const enemyNear = near.some((n) => n.owner === ctx.enemy);
  switch (a.task) {
    case 'repair':
      return 4;
    case 'trench':
      if (!isFront(ctx.view, a.at, ctx.side)) return 0;
      return 1.2 + Math.min(3, Math.max(0, threatOf(ctx, a.at) - defenseOf(ctx, a.at)) * 0.5);
    case 'mines':
      return ctx.side === 'defender' && isFront(ctx.view, a.at, ctx.side) ? 1 + tileValue(t) * 0.2 : 0;
    case 'clear':
      if (ctx.side !== 'attacker') return 0;
      if (t.forts.includes('obstacle')) return 2.5;
      return tileValue(t) >= 3 && (ctx.goals.get(a.at) ?? 9) <= 1 ? 0.8 : 0;
    case 'blowBridge':
      // Оборона рвёт мост, к которому вышел противник; Атакующему мосты нужны самому.
      if (ctx.side !== 'defender') return 0;
      return t.owner === ctx.enemy || enemyNear ? 5 : 0;
    case 'pontoon': {
      if (ctx.side !== 'attacker' || !enemyNear) return 0;
      const started = t.build?.what === 'pontoon' && t.build.side === ctx.side;
      return 2.2 + (started ? 2 : 0);
    }
    default:
      return 0;
  }
}

export function scoreAction(ctx: Ctx, action: Action, legal: Action[]): number {
  switch (action.type) {
    case 'move':
      return scoreMove(ctx, action.unitIds, action.to) + dashValue(ctx, action.unitIds, action.to);
    case 'attack':
      return scoreAttack(ctx, action);
    case 'fire':
      return scoreFire(ctx, action.unitIds, action.target);
    case 'sortie':
      return scoreSortie(ctx, action.unitIds, action.target);
    case 'patrol':
      return scorePatrol(ctx, action.unitId, { at: action.at });
    case 'land': {
      // Чужой патруль целее нашего: на земле наш недосягаем и к следующему раунду подлечится.
      const u = ctx.state.units.find((o) => o.id === action.unitId)!;
      return u.hp < 2 || patrolsOf(ctx.state, ctx.enemy).some((o) => o.hp > u.hp) ? 0.8 : 0;
    }
    case 'deploy': {
      const card = ctx.view.hand.find((c) => c.uid === action.uid)!;
      const role = CARDS[card.cardId].unitId!;
      return deployScore(ctx, role, action.at, card.free ? 0 : unitDef(ctx.view, { side: ctx.side, role }).cost);
    }
    case 'play': {
      const card = ctx.view.hand.find((c) => c.uid === action.uid)!;
      return scoreTactic(ctx, card.cardId, action.target, legal);
    }
    case 'engineer':
      return scoreEngineer(ctx, action);
    default:
      return 0;
  }
}

/* — Реакция — */

/**
  Атака объявлена: бой считается без случайностей, поэтому бот просто проверяет, чем он кончится с каждой картой и без неё.
  Карту тратит, только если с ней исход заметно лучше.
*/
function chooseReaction(state: GameState, legal: Action[]): Action {
  const target = state.pending!.action.target;
  const side = enemyOf(state.active);
  const worth = (s: GameState, of: Side) => s.units.reduce((sum, u) => (u.side === of ? sum + (unitDef(s, u).cost * u.hp) / unitDef(s, u).hp : sum), 0);
  const value = (a: Action) => {
    const next = applyAction(state, a);
    const held = tileOf(next, target).owner === side ? tileValue(tileOf(state, target)) * 1.5 : 0;
    return held + worth(next, side) - worth(next, state.active);
  };
  const pass: Action = { type: 'react', uid: null };
  let best = { action: pass, score: value(pass) + 1 };
  for (const a of legal) {
    if (a.type !== 'react' || !a.uid) continue;
    const score = value(a);
    if (score > best.score) best = { action: a, score };
  }
  return best.action;
}

/* — Подготовка: свободные очки укреплений — */

const FORT_PICK: { fort: 'bunker' | 'trench' | 'mines' | 'obstacle'; score: (t: Tile, front: boolean, nearFront: boolean) => number }[] = [
  { fort: 'bunker', score: (t, front) => (t.keyPoint ? 5 : 0) + (front ? 2 : 0) },
  { fort: 'trench', score: (t, front, near) => (front ? 4 : near ? 1.5 : 0) + (t.keyPoint ? 1 : 0) },
  { fort: 'mines', score: (t, front) => (front && TERRAIN[t.terrain].capacity > 0 ? 1 : 0) },
];

function setupAction(state: GameState): Action {
  if (state.bench?.side === state.active && !state.bench.filled) return { type: 'autoSetup' };
  if (state.active !== 'defender') return { type: 'ready' };
  const view = getPlayerView(state, 'defender');
  let best: { at: string; fort: (typeof FORT_PICK)[number]['fort']; score: number } | null = null;
  for (const t of view.map.tiles) {
    const at = coordToKey(t.coord);
    if (t.owner !== 'defender') continue;
    // «Передний край» до начала боя — клетки у реки и у позиций Атакующего.
    const front = isFront(view, at, 'defender') || neighbors(t.coord).some((n) => tileAt(view, coordToKey(n)).terrain === 'river');
    const near = !front && neighbors(t.coord).some((n) => isFront(view, coordToKey(n), 'defender'));
    for (const f of FORT_PICK) {
      if (fortBlock(state, at, f.fort)) continue;
      const score = f.score(t, front, near);
      if (score > 0 && (!best || score > best.score)) best = { at, fort: f.fort, score };
    }
  }
  return best ? { type: 'fortify', at: best.at, fort: best.fort } : { type: 'ready' };
}

/* — Выбор действия — */

/** Следующее действие бота за сторону, которой сейчас решать (ходящая или отвечающая на атаку). */
export function botAction(state: GameState): Action {
  const side: Side = state.pending ? enemyOf(state.active) : state.active;
  const legal = getLegalActions(state, side);
  if (state.pending) return chooseReaction(state, legal);
  if (state.phase === 'setup') return setupAction(state);

  const ctx = makeCtx(state, side);
  let best: Action | null = null;
  let bestScore = BOT_WEIGHTS.threshold;
  for (const a of legal) {
    if (a.type === 'endTurn' || a.type === 'ready' || a.type === 'rebase') continue;
    const s = scoreAction(ctx, a, legal);
    if (s > bestScore) {
      best = a;
      bestScore = s;
    }
  }
  if (best) return best;
  return state.phase === 'prep' ? { type: 'ready' } : { type: 'endTurn' };
}
