import { attackTargets, isAircraft, tacticArea, unitDef, type Action, type GameState } from '../engine/game';
import { keyToCoord } from '../engine/map';
import type { Side } from '../engine/types';
import { art } from './art';
import { HIT_DELAY, type Point, type Shot } from './BattleFx';
import type { Fx } from './fx';
import { screenX, screenY } from './orient';

let nextShot = 1;

/**
  Удар для холста эффектов: кто, откуда и по какой клетке. Заодно задерживает вспышки и цифры потерь,
  чтобы они появились вместе со взрывом. Скрытые батареи и аэродромы не выдаём: огонь прилетает из-за края карты.
*/
export function shotOf(prev: GameState, next: GameState, action: Action | null, fresh: Fx[], viewer: Side, visible: Set<string>, flip: boolean): Shot | null {
  const a = action?.type === 'react' ? prev.pending?.action : action;
  const center = (key: string): Point => {
    const c = keyToCoord(key);
    return [screenX(flip, c.col) + 0.5, screenY(flip, c.row) + 0.5];
  };
  if (a?.type === 'play') return cardShot(prev, next, a, fresh, viewer, visible, flip, center);
  if (!a || (a.type !== 'attack' && a.type !== 'fire' && a.type !== 'sortie')) return null;
  const kind = a.type === 'sortie' ? 'air' : a.type;
  if (!fresh.some((f) => f.at === a.target && f.kind === kind)) return null;
  const units = a.unitIds.map((id) => prev.units.find((u) => u.id === id)).filter((u) => !!u);
  if (units.length === 0) return null;
  const to = center(a.target);
  const side = units[0].side;
  const down = (side === 'attacker') !== flip;
  const edge: Point = [to[0] + (to[0] < 4 ? 0.8 : -0.8), down ? 9 : -1];
  const seen = (key: string) => side === viewer || visible.has(key);
  const from = [...new Set(units.map((u) => u.at))].map((key) => (seen(key) ? center(key) : edge));
  for (const f of fresh) f.delay = HIT_DELAY[kind];
  const nation = prev.sides[side].nation;
  return {
    id: nextShot++,
    kind,
    from,
    to,
    heavy: units.some((u) => ['vehicle', 'gun'].includes(unitDef(prev, u).kind)),
    planes: kind === 'air' ? units.map((u) => art(`planes/${nation}_${u.role}.webp`)) : [],
    bombs: kind === 'air' && units.some((u) => ['attack', 'bomber'].includes(unitDef(prev, u).airRole ?? '')),
    strafe: kind === 'air' && units.some((u) => unitDef(prev, u).airRole === 'fighter'),
  };
}

/** Что карта делает на поле: снаряды из-за края, дым, земля из окопов, кольца у рот, которым вернули ход. */
function cardShot(
  prev: GameState,
  next: GameState,
  a: Extract<Action, { type: 'play' }>,
  fresh: Fx[],
  viewer: Side,
  visible: Set<string>,
  flip: boolean,
  center: (key: string) => Point,
): Shot | null {
  const side = prev.active;
  const cardId = prev.cards[side].hand.find((c) => c.uid === a.uid)?.cardId;
  if (!cardId) return null;
  const base = { id: nextShot++, heavy: true, planes: [], bombs: false };
  if (cardId === 'fireRaid' && a.target) {
    const to = center(a.target);
    const y = (side === 'attacker') !== flip ? 9 : -1;
    for (const f of fresh) f.delay = HIT_DELAY.fire;
    return { ...base, kind: 'fire', from: [-1.6, 0.4, 2.2].map((dx): Point => [to[0] + dx, y]), to };
  }
  const kind = ({ smoke: 'smoke', digIn: 'dig', minefield: 'dig', scouts: 'scan' } as Record<string, Shot['kind']>)[cardId] ?? 'rally';
  if (side !== viewer && cardId === 'minefield') return null;
  // Чужие карты не выдают то, чего игрок не видит.
  const tiles =
    kind !== 'rally'
      ? tacticArea(prev, cardId, a.target!)
      : a.target
        ? tacticArea(prev, cardId, a.target)
        : [...new Set(next.units.filter((u) => u.side === side && !u.acted && !isAircraft(next, u) && attackTargets(next, [u.id]).size > 0).map((u) => u.at))];
  const area = tiles.filter((k) => side === viewer || visible.has(k)).map(center);
  return area.length ? { ...base, kind, from: [], to: area[0], area } : null;
}
