import { CARDS } from '../data/cards';
import {
  attackTargets,
  canAttack,
  cardCost,
  computeCombat,
  dashed,
  dashStops,
  deploysSpent,
  deployTargets,
  engineerOptions,
  isEngineer,
  fireBlock,
  fireTargets,
  isAircraft,
  moveTargets,
  ordersAvailable,
  planeReady,
  reactionOptions,
  rebaseTargets,
  patrolTargets,
  canLand,
  sortieTargets,
  tacticBlock,
  tacticTargets,
  TARGETED_TACTICS,
  unitDef,
  type Action,
  type GameState,
  type Unit,
} from './game';
import { coordToKey, keyToCoord, neighbors } from './map';
import type { Side } from './types';
import { visibleTiles } from './vision';

/**
  Допустимые действия стороны (11.2). Группы для движения и атаки перечисляются не все сочетания,
  а разумные: вся клетка, каждый юнит отдельно, для атаки — все соседи цели и каждая клетка-источник.
*/
export function getLegalActions(state: GameState, side: Side): Action[] {
  if (state.phase === 'over') return [];
  if (state.pending) {
    if (side === state.active) return [];
    return [
      { type: 'react', uid: null },
      ...reactionOptions(state)
        .filter((o) => !o.block)
        .map((o) => ({ type: 'react' as const, uid: o.card.uid })),
    ];
  }
  if (side !== state.active) return [];
  if (state.phase === 'setup') return [{ type: 'ready' }, { type: 'autoSetup' }];

  const out: Action[] = [];
  const visible = visibleTiles(state, side);
  const own = state.units.filter((u) => u.side === side);
  const ready = own.filter((u) => !u.acted && u.reloadUntil < state.turn);
  const byTile = new Map<string, Unit[]>();
  for (const u of ready) {
    if (isAircraft(state, u)) continue;
    byTile.set(u.at, [...(byTile.get(u.at) ?? []), u]);
  }

  // Огонь: все готовые батареи клетки по одной цели (в артподготовку — тоже).
  for (const units of byTile.values()) {
    const batteries = units.filter((u) => unitDef(state, u).kind === 'artillery' && fireBlock(state, u) === null).map((u) => u.id);
    if (batteries.length === 0) continue;
    for (const target of fireTargets(state, batteries, visible)) out.push({ type: 'fire', unitIds: batteries, target });
  }
  if (state.phase === 'prep') return [{ type: 'ready' }, ...out];

  out.push({ type: 'endTurn' });

  for (const all of byTile.values()) {
    const units = all.filter((u) => !dashed(state, u));
    const groups = new Map<string, string[]>();
    const add = (ids: string[]) => ids.length > 0 && groups.set([...ids].sort().join(','), ids);
    add(units.map((u) => u.id));
    add(units.filter((u) => unitDef(state, u).kind !== 'artillery').map((u) => u.id));
    for (const u of units) add([u.id]);
    for (const ids of groups.values()) {
      for (const to of moveTargets(state, ids)) out.push({ type: 'move', unitIds: ids, to });
    }
  }

  // Атаки: по каждой цели — все соседние готовые роты и роты каждой клетки-источника.
  const attackers = [...byTile.values()].flat().filter((u) => canAttack(state, u));
  for (const target of attackTargets(
    state,
    attackers.map((u) => u.id),
  )) {
    const adj = new Set(neighbors(keyToCoord(target)).map(coordToKey));
    const near = attackers.filter((u) => adj.has(u.at) && !dashStops(state, u, target));
    const sets = new Map<string, string[]>();
    sets.set(
      'all',
      near.map((u) => u.id),
    );
    for (const src of new Set(near.map((u) => u.at)))
      sets.set(
        src,
        near.filter((u) => u.at === src).map((u) => u.id),
      );
    for (const ids of sets.values()) {
      const action = { type: 'attack' as const, target, unitIds: ids };
      // Проверка правил атаки (приказы, соседство) — той же функцией, что и в бою.
      try {
        computeCombat(state, action);
        out.push(action);
      } catch {
        /* недопустимый состав */
      }
    }
  }

  // Авиация: все готовые ударные самолёты аэродрома вместе; истребители — на патруль зоны или по одному на штурмовку.
  const fields = new Map<string, string[]>();
  const strike = new Map<string, string[]>();
  for (const u of own) {
    if (!isAircraft(state, u) || !planeReady(state, u)) continue;
    fields.set(u.at, [...(fields.get(u.at) ?? []), u.id]);
    if (unitDef(state, u).airRole === 'fighter') {
      for (const at of patrolTargets(state, u.id)) if (at !== u.patrol?.at) out.push({ type: 'patrol', unitId: u.id, at });
      if (u.hp < unitDef(state, u).hp && canLand(state, u.id)) out.push({ type: 'land', unitId: u.id });
      for (const target of sortieTargets(state, [u.id], visible)) out.push({ type: 'sortie', unitIds: [u.id], target });
    } else {
      strike.set(u.at, [...(strike.get(u.at) ?? []), u.id]);
    }
  }
  for (const ids of strike.values()) {
    for (const target of sortieTargets(state, ids, visible)) out.push({ type: 'sortie', unitIds: ids, target });
  }
  for (const ids of fields.values()) {
    for (const to of rebaseTargets(state, ids)) out.push({ type: 'rebase', unitIds: ids, to });
  }

  // Инженерные приказы сапёров.
  for (const u of ready) {
    if (!isEngineer(state, u)) continue;
    for (const o of engineerOptions(state, u.id)) out.push({ type: 'engineer', unitId: u.id, task: o.task, at: o.at });
  }

  // Карты.
  const supply = state.sides[side].supply;
  for (const card of state.cards[side].hand) {
    const def = CARDS[card.cardId];
    if (def.type === 'reaction' || cardCost(state, side, card) > supply) continue;
    if (def.type === 'unit') {
      for (const at of deployTargets(state, side, def.unitId!))
        if (card.free || (ordersAvailable(state, [at]) && !deploysSpent(state, side))) out.push({ type: 'deploy', uid: card.uid, at });
    } else if (TARGETED_TACTICS.includes(card.cardId)) {
      for (const target of tacticTargets(state, card.cardId, visible)) out.push({ type: 'play', uid: card.uid, target });
    } else if (!tacticBlock(state, card.cardId)) {
      out.push({ type: 'play', uid: card.uid });
    }
  }
  return out;
}
