import { TERRAIN_SYMBOLS } from '../data/terrain';
import type { ScenarioDef } from '../data/scenarios/standard';
import type { Coord, Side, Tile } from './types';

export const MAP_SIZE = 8;
const COLS = 'ABCDEFGH';

export function coordToKey(c: Coord): string {
  return `${COLS[c.col]}${c.row + 1}`;
}

export function keyToCoord(key: string): Coord {
  const col = COLS.indexOf(key[0].toUpperCase());
  const row = Number(key.slice(1)) - 1;
  if (col < 0 || !(row >= 0 && row < MAP_SIZE)) throw new Error(`Неверная клетка: ${key}`);
  return { col, row };
}

export function inBounds(c: Coord): boolean {
  return c.col >= 0 && c.col < MAP_SIZE && c.row >= 0 && c.row < MAP_SIZE;
}

/** Соседи по сторонам (движение, атака, снабжение, отступление). */
export function neighbors(c: Coord): Coord[] {
  return [
    { col: c.col, row: c.row + 1 },
    { col: c.col + 1, row: c.row },
    { col: c.col, row: c.row - 1 },
    { col: c.col - 1, row: c.row },
  ].filter(inBounds);
}

/** Дистанция Чебышёва: дальность огня, радиус авиации, обзор. */
export function distance(a: Coord, b: Coord): number {
  return Math.max(Math.abs(a.col - b.col), Math.abs(a.row - b.row));
}

export interface GameMap {
  tiles: Tile[]; // индекс = row * 8 + col
}

export function tileAt(map: GameMap, c: Coord): Tile {
  return map.tiles[c.row * MAP_SIZE + c.col];
}

const OWNER_SYMBOLS: Record<string, Side | null> = { A: 'attacker', D: 'defender', '-': null };

/** Разбирает карту сценария (ряды записаны сверху вниз: 8 → 1). */
export function parseScenarioMap(s: Pick<ScenarioDef, 'terrain' | 'owners'>): GameMap {
  if (s.terrain.length !== MAP_SIZE || s.owners.length !== MAP_SIZE) {
    throw new Error('Карта должна быть 8×8');
  }
  const tiles: Tile[] = new Array(MAP_SIZE * MAP_SIZE);
  s.terrain.forEach((line, i) => {
    const row = MAP_SIZE - 1 - i;
    const cells = line.trim().split(/\s+/);
    const owners = s.owners[i];
    if (cells.length !== MAP_SIZE || owners.length !== MAP_SIZE) {
      throw new Error(`Ряд ${row + 1}: нужно 8 клеток`);
    }
    cells.forEach((cell, col) => {
      const keyPoint = cell.endsWith('*');
      const symbol = keyPoint ? cell.slice(0, -1) : cell;
      const terrain = TERRAIN_SYMBOLS[symbol];
      if (!terrain) throw new Error(`Неизвестная местность «${symbol}» в ${COLS[col]}${row + 1}`);
      const ownerSymbol = owners[col];
      if (!(ownerSymbol in OWNER_SYMBOLS)) throw new Error(`Неизвестный владелец «${ownerSymbol}»`);
      tiles[row * MAP_SIZE + col] = {
        coord: { col, row },
        terrain,
        owner: OWNER_SYMBOLS[ownerSymbol],
        keyPoint,
        forts: [],
      };
    });
  });
  return { tiles };
}

export function countOwned(map: GameMap, side: Side): number {
  return map.tiles.filter((t) => t.owner === side).length;
}
