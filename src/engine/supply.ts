import { coordToKey, MAP_SIZE, neighbors, tileAt, type GameMap } from './map';
import type { Side, Tile } from './types';

/** Тыловой ряд стороны: источник снабжения и место выкладки. */
export function rearRow(side: Side): number {
  return side === 'attacker' ? 0 : MAP_SIZE - 1;
}

export function isSupplySource(tile: Tile, side: Side): boolean {
  return tile.owner === side && (tile.terrain === 'hq' || tile.coord.row === rearRow(side));
}

/**
  Снабжённые клетки стороны (6.5): от клетки по своим клеткам, соседство по сторонам,
  можно дойти до своего штаба или своей клетки тылового ряда.
*/
export function suppliedTiles(map: GameMap, side: Side): Set<string> {
  const supplied = new Set<string>();
  const queue = map.tiles.filter((t) => isSupplySource(t, side));
  for (const t of queue) supplied.add(coordToKey(t.coord));
  while (queue.length > 0) {
    const t = queue.shift()!;
    for (const n of neighbors(t.coord)) {
      const nt = tileAt(map, n);
      const key = coordToKey(n);
      if (nt.owner !== side || supplied.has(key)) continue;
      supplied.add(key);
      queue.push(nt);
    }
  }
  return supplied;
}
