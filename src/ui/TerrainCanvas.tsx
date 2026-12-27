import { useContext, useEffect, useRef } from 'react';
import type { Scar } from '../engine/game';
import type { GameMap } from '../engine/map';
import { coordToKey, MAP_SIZE } from '../engine/map';
import type { TerrainId } from '../engine/types';
import { art } from './art';
import { Flipped, screenX, screenY } from './orient';
import { paintScars } from './scars';

/*
  Местность одним полотном: клетки 8×8 с мягкими стыками, вокруг — окрестности,
  чтобы у карты не было пустых полей. Туман — отдельный маленький холст поверх.
*/

/** Сколько клеток окрестностей рисуем за краем карты с каждой стороны. */
export const PAD = 10;
const TILE_PX = 256;
const AROUND_PX = 64;
const FOG_PX = 24;
const SCAR_PX = 128;
/** Насколько картинка клетки заходит на соседей (доля клетки). */
const FEATHER = 0.12;

const FALLBACK: Partial<Record<TerrainId, string>> = {
  field: '#a7b56b',
  forest: '#4f6d34',
  swamp: '#5f7356',
  city: '#a5765a',
  ruins: '#8b8178',
  river: '#5e9bbf',
  bridge: '#5e9bbf',
  pontoon: '#5e9bbf',
};

const images = new Map<TerrainId, Promise<HTMLImageElement | null>>();
export function loadTile(id: TerrainId): Promise<HTMLImageElement | null> {
  let p = images.get(id);
  if (!p) {
    p = new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = art(`tiles/${id}.webp`);
    });
    images.set(id, p);
  }
  return p;
}

/** Постоянное «случайное» число 0…1 для клетки: рисунок окрестностей не меняется от кадра к кадру. */
function noise(col: number, row: number): number {
  const n = Math.sin(col * 127.1 + row * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

function around(map: GameMap, col: number, row: number): TerrainId {
  // Река не обрывается у края карты.
  const c = Math.min(MAP_SIZE - 1, Math.max(0, col));
  const r = Math.min(MAP_SIZE - 1, Math.max(0, row));
  if ((c === col || r === row) && map.tiles[r * MAP_SIZE + c].terrain === 'river') return 'river';
  // Крупные массивы леса и полей, а не шахматка.
  const n = noise(Math.floor(col / 3), Math.floor(row / 2)) * 0.7 + noise(col, row) * 0.3;
  return n < 0.55 ? 'forest' : n < 0.88 ? 'field' : 'swamp';
}

function canvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d')!];
}

/** Картинка клетки с прозрачными краями. */
function feathered(source: CanvasImageSource | string, px: number): HTMLCanvasElement {
  const size = Math.round(px * (1 + 2 * FEATHER));
  const [c, g] = canvas(size);
  g.imageSmoothingQuality = 'high';
  if (typeof source === 'string') {
    g.fillStyle = source;
    g.fillRect(0, 0, size, size);
  } else g.drawImage(source, 0, 0, size, size);
  g.globalCompositeOperation = 'destination-in';
  const edge = (2 * FEATHER) / (1 + 2 * FEATHER);
  for (const [x, y] of [
    [size, 0],
    [0, size],
  ]) {
    const grad = g.createLinearGradient(0, 0, x, y);
    grad.addColorStop(0, 'transparent');
    grad.addColorStop(edge, '#000');
    grad.addColorStop(1 - edge, '#000');
    grad.addColorStop(1, 'transparent');
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
  }
  return c;
}

export interface Cell {
  id: TerrainId;
  /** Место на холсте в клетках от левого верхнего угла. */
  x: number;
  y: number;
  flip: boolean;
  /** Река течёт сверху вниз: плитка нарисована для течения вбок. */
  turned?: boolean;
  /** Большая река вдоль края поля: вода во всю клетку, без берегов. */
  wide?: boolean;
}

/** Одна вода из середины плитки реки. */
function openWater(img: HTMLImageElement): HTMLCanvasElement {
  const [c, g] = canvas(img.width);
  const size = img.width * 0.24;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, img.width * 0.42, img.height * 0.375, size, size, 0, 0, c.width, c.height);
  return c;
}

const WATER: (TerrainId | null)[] = ['river', 'bridge', 'pontoon'];
/** Куда течёт река в клетке и большая ли она. at — местность, в том числе за краем поля. */
function flow(at: (col: number, row: number) => TerrainId | null, col: number, row: number): Pick<Cell, 'turned' | 'wide'> {
  const wet = (c: number, r: number) => WATER.includes(at(c, r));
  if (!wet(col, row)) return {};
  const turned = (wet(col, row - 1) || wet(col, row + 1)) && !(wet(col - 1, row) || wet(col + 1, row));
  return { turned, wide: at(col, row) === 'river' && [-1, 0, MAP_SIZE - 1, MAP_SIZE].includes(turned ? col : row) };
}

export function paint(target: HTMLCanvasElement, cells: Cell[], px: number, tiles: Map<TerrainId, HTMLImageElement | null>) {
  const g = target.getContext('2d')!;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, target.width, target.height);
  g.imageSmoothingQuality = 'high';
  const water = tiles.get('river');
  const open = water && cells.some((c) => c.wide) ? openWater(water) : null;
  const imageOf = (c: Cell) => (c.wide && open) || tiles.get(c.id);
  const draw = (img: CanvasImageSource, c: Cell, over: number) => {
    const size = px * (1 + 2 * over);
    if (c.turned) g.setTransform(0, 1, -1, 0, (c.x + 1) * px, c.y * px);
    else g.setTransform(c.flip ? -1 : 1, 0, 0, 1, (c.x + (c.flip ? 1 : 0)) * px, c.y * px);
    g.drawImage(img, -over * px, -over * px, size, size);
  };
  // Сначала сплошные клетки, затем они же с мягкими краями: стык без просветов.
  for (const c of cells) {
    const img = imageOf(c);
    if (img) draw(img, c, 0.02);
    else {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = FALLBACK[c.id] ?? '#8a9a5c';
      g.fillRect(c.x * px, c.y * px, px, px);
    }
  }
  const soft = new Map<CanvasImageSource, HTMLCanvasElement>();
  for (const c of cells) {
    const img = imageOf(c);
    if (!img) continue;
    if (!soft.has(img)) soft.set(img, feathered(img, px));
    draw(soft.get(img)!, c, FEATHER);
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
}

/** Местность, у которой нет верха и низа: её можно отражать, чтобы соседние клетки не повторялись. */
const FLIPPABLE: TerrainId[] = ['field', 'forest', 'swamp'];
export const flips = (id: TerrainId, col: number, row: number) => FLIPPABLE.includes(id) && noise(row + 40, col + 7) > 0.5;

export interface TerrainCanvasProps {
  map: GameMap;
  fogged?: Set<string>;
  /** Следы боя по клеткам. */
  scars?: Record<string, Scar>;
  /** Настоящая местность за краем поля; null — дальше ничего не известно, рисуем условные окрестности. */
  outside?: (col: number, row: number) => TerrainId | null;
}

export function TerrainCanvas({ map, fogged, scars, outside }: TerrainCanvasProps) {
  const flip = useContext(Flipped);
  const land = useRef<HTMLCanvasElement>(null);
  const outskirts = useRef<HTMLCanvasElement>(null);
  const fog = useRef<HTMLCanvasElement>(null);
  const marks = useRef<HTMLCanvasElement>(null);
  const signature = map.tiles.map((t) => t.terrain).join();

  useEffect(() => {
    let live = true;
    const at = (col: number, row: number): TerrainId | null =>
      col >= 0 && row >= 0 && col < MAP_SIZE && row < MAP_SIZE ? map.tiles[row * MAP_SIZE + col].terrain : (outside?.(col, row) ?? null);
    const board: Cell[] = map.tiles.map((t) => ({
      id: t.terrain,
      x: screenX(flip, t.coord.col),
      y: screenY(flip, t.coord.row),
      flip: flips(t.terrain, t.coord.col, t.coord.row),
      ...flow(at, t.coord.col, t.coord.row),
    }));
    const outer: Cell[] = [];
    for (let row = -PAD; row < MAP_SIZE + PAD; row++) {
      for (let col = -PAD; col < MAP_SIZE + PAD; col++) {
        const id = outside?.(col, row) ?? around(map, col, row);
        outer.push({ id, x: screenX(flip, col) + PAD, y: screenY(flip, row) + PAD, flip: flips(id, col, row), ...flow(at, col, row) });
      }
    }
    const need = [...new Set([...board, ...outer].map((c) => c.id))];
    void Promise.all(need.map(loadTile)).then((list) => {
      if (!live || !land.current || !outskirts.current) return;
      const tiles = new Map(need.map((id, i) => [id, list[i]]));
      paint(land.current, board, TILE_PX, tiles);
      paint(outskirts.current, outer, AROUND_PX, tiles);
      // Окрестности темнее карты и к краю сходят на нет: видно, где играют, а где просто местность.
      const g = outskirts.current.getContext('2d')!;
      const size = outskirts.current.width;
      g.fillStyle = 'rgb(13 20 16 / 0.6)';
      g.fillRect(0, 0, size, size);
      const grad = g.createRadialGradient(size / 2, size / 2, size * 0.24, size / 2, size / 2, size * 0.52);
      grad.addColorStop(0, 'rgb(13 20 16 / 0)');
      grad.addColorStop(1, 'rgb(13 20 16 / 0.9)');
      g.fillStyle = grad;
      g.fillRect(0, 0, size, size);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, flip]);

  useEffect(() => {
    const g = fog.current!.getContext('2d')!;
    g.clearRect(0, 0, MAP_SIZE * FOG_PX, MAP_SIZE * FOG_PX);
    if (!fogged) return;
    const veil = feathered('#0b1210', FOG_PX);
    for (const t of map.tiles) {
      if (!fogged.has(coordToKey(t.coord))) continue;
      g.drawImage(veil, (screenX(flip, t.coord.col) - FEATHER) * FOG_PX, (screenY(flip, t.coord.row) - FEATHER) * FOG_PX);
    }
  }, [map, fogged, flip]);

  useEffect(() => {
    const g = marks.current?.getContext('2d');
    if (!g || !scars) return;
    g.clearRect(0, 0, MAP_SIZE * SCAR_PX, MAP_SIZE * SCAR_PX);
    const cells = map.tiles
      .filter((t) => scars[coordToKey(t.coord)] && t.terrain !== 'river')
      .map((t) => ({ x: screenX(flip, t.coord.col), y: screenY(flip, t.coord.row), scar: scars[coordToKey(t.coord)] }));
    paintScars(g, cells, SCAR_PX);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scars, flip]);

  const outer = { left: `${-PAD * 12.5}%`, top: `${-PAD * 12.5}%`, width: `${(MAP_SIZE + 2 * PAD) * 12.5}%`, height: `${(MAP_SIZE + 2 * PAD) * 12.5}%` };
  return (
    <>
      <canvas
        ref={outskirts}
        className="land"
        style={outer}
        width={(MAP_SIZE + 2 * PAD) * AROUND_PX}
        height={(MAP_SIZE + 2 * PAD) * AROUND_PX}
        aria-hidden="true"
      />
      <canvas ref={land} className="land land--board" width={MAP_SIZE * TILE_PX} height={MAP_SIZE * TILE_PX} aria-hidden="true" />
      {scars && <canvas ref={marks} className="land land--scars" width={MAP_SIZE * SCAR_PX} height={MAP_SIZE * SCAR_PX} aria-hidden="true" />}
      <canvas ref={fog} className="land land--fog" width={MAP_SIZE * FOG_PX} height={MAP_SIZE * FOG_PX} aria-hidden="true" />
    </>
  );
}
