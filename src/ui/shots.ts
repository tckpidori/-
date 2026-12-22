import { unitDef, type Action, type GameState } from '../engine/game';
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
export function shotOf(prev: GameState, action: Action | null, fresh: Fx[], viewer: Side, visible: Set<string>, flip: boolean): Shot | null {
  const a = action?.type === 'react' ? prev.pending?.action : action;
  if (!a || (a.type !== 'attack' && a.type !== 'fire' && a.type !== 'sortie')) return null;
  const kind = a.type === 'sortie' ? 'air' : a.type;
  if (!fresh.some((f) => f.at === a.target && f.kind === kind)) return null;
  const center = (key: string): Point => {
    const c = keyToCoord(key);
    return [screenX(flip, c.col) + 0.5, screenY(flip, c.row) + 0.5];
  };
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
    bombs: kind === 'air' && units.some((u) => (unitDef(prev, u).strike ?? 0) > 0),
  };
}
