import { useEffect, useRef } from 'react';
import type { TerrainId } from '../../engine/types';
import { paintScars } from '../../ui/scars';
import { loadTile } from '../../ui/TerrainCanvas';
import { RIVERS, WORLD, type Land } from '../world';

/*
  Вся операция одним полотном из тех же плиток, что и поле боя, но крупнее: поля — большими кусками,
  леса и болота — сплошными массивами с мягким краем. Иначе тысяча мелких плиток рябит.
*/

const PX = 48;
const SCAR_PX = 40;
const PAD = 24;
const AROUND_PX = 18;

type Tiles = Map<TerrainId, HTMLImageElement | null>;
type At = (x: number, y: number) => TerrainId | null;

const noise = (x: number, y: number) => {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
};

function layer(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  return [c, g];
}

/** Плитка кусками по block клеток, соседние куски отражены по-разному. */
function carpet(g: CanvasRenderingContext2D, img: HTMLImageElement, cells: number, px: number, block: number) {
  const size = block * px;
  for (let y = 0; y < cells / block; y++)
    for (let x = 0; x < cells / block; x++) {
      const back = noise(x + 3, y + 9) > 0.5;
      g.setTransform(back ? -1 : 1, 0, 0, 1, (x + (back ? 1 : 0)) * size, y * size);
      g.drawImage(img, -1, -1, size + 2, size + 2);
    }
  g.setTransform(1, 0, 0, 1, 0, 0);
}

function blob(g: CanvasRenderingContext2D, x: number, y: number, r: number, solid: number) {
  const c = g.createRadialGradient(x, y, r * solid, x, y, r);
  c.addColorStop(0, '#000');
  c.addColorStop(1, 'transparent');
  g.fillStyle = c;
  g.fillRect(x - r, y - r, r * 2, r * 2);
}

/** origin — на сколько клеток начало карты отстоит от угла полотна. */
function paintWorld(g: CanvasRenderingContext2D, at: At, cells: number, px: number, tiles: Tiles, origin = 0) {
  const size = cells * px;
  const each = (ids: TerrainId[], fn: (x: number, y: number, id: TerrainId) => void) => {
    for (let y = 0; y < cells; y++)
      for (let x = 0; x < cells; x++) {
        const id = at(x, y);
        if (id && ids.includes(id)) fn(x, y, id);
      }
  };
  g.imageSmoothingQuality = 'high';
  const field = tiles.get('field');
  if (field) carpet(g, field, cells, px, 4);
  else {
    g.fillStyle = '#7d8450';
    g.fillRect(0, 0, size, size);
  }

  // Массивы: маска из мягких пятен, внутри — крупная плитка, под ней тень.
  const mass = (ids: TerrainId[], tile: TerrainId, block: number, radius: number, shade: number) => {
    const img = tiles.get(tile);
    if (!img) return;
    const [mask, m] = layer(size);
    each(ids, (x, y) => blob(m, (x + 0.5 + (noise(x, y) - 0.5) * 0.35) * px, (y + 0.5 + (noise(y, x) - 0.5) * 0.35) * px, radius * px, 0.62));
    const [paint, p] = layer(size);
    carpet(p, img, cells, px, block);
    p.globalCompositeOperation = 'destination-in';
    p.drawImage(mask, 0, 0);
    g.globalAlpha = shade;
    g.drawImage(mask, px * 0.12, px * 0.2);
    g.globalAlpha = 1;
    g.drawImage(paint, 0, 0);
  };
  mass(['swamp'], 'swamp', 3, 0.95, 0.15);

  mass(['forest'], 'forest', 2.6, 0.92, 0.5);
  // Реки — лентами по руслу, а не по клеткам.
  for (const { width, points } of RIVERS) {
    const water = points.map(([x, y]) => [(x + origin) * px, (y + origin) * px] as const);
    const line = (color: string, k: number) => {
      g.strokeStyle = color;
      g.lineWidth = width * k * px;
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.beginPath();
      g.moveTo(...water[0]);
      for (let i = 1; i < water.length; i++) g.quadraticCurveTo(...water[i - 1], (water[i][0] + water[i - 1][0]) / 2, (water[i][1] + water[i - 1][1]) / 2);
      g.lineTo(...water[water.length - 1]);
      g.stroke();
    };
    line('rgb(30 40 24 / 0.75)', 1.45);
    line('#24464f', 1);
    line('#4b8393', 0.76);
    line('rgb(190 220 222 / 0.28)', 0.18);
  }

  mass(['ruins'], 'ruins', 1.7, 0.85, 0.35);
  mass(['city'], 'city', 2, 1, 0.5);

  // Высоты и деревни — отдельными пятнами из своей плитки.
  each(['height', 'village', 'station'] as TerrainId[], (x, y, id) => {
    const img = tiles.get(id);
    if (!img) return;
    const s = Math.round((id === 'height' ? 2 : 1.55) * px);
    const [spot, p] = layer(s);
    p.drawImage(img, 0, 0, s, s);
    p.globalCompositeOperation = 'destination-in';
    blob(p, s / 2, s / 2, s / 2, 0.5);
    g.drawImage(spot, (x + 0.5) * px - s / 2, (y + 0.5) * px - s / 2);
  });
  const wet = (id: TerrainId | null) => id === 'river' || id === 'bridge' || id === 'pontoon';
  each(['bridge', 'pontoon'], (x, y) => {
    // Мост поперёк реки: вода слева и справа — значит, он идёт с севера на юг.
    const down = wet(at(x - 1, y)) && wet(at(x + 1, y));
    const plank = (long: number, wide: number, color: string) => {
      const [w, h] = down ? [wide, long] : [long, wide];
      g.fillStyle = color;
      g.fillRect((x + 0.5 - w / 2) * px, (y + 0.5 - h / 2) * px, w * px, h * px);
    };
    plank(1.5, 0.36, '#17130f');
    plank(1.5, 0.24, '#8d7551');
  });
}

const NEED: TerrainId[] = ['field', 'forest', 'swamp', 'city', 'ruins', 'height', 'village', 'station'] as TerrainId[];

export function WorldCanvas({ land }: { land: Land }) {
  const board = useRef<HTMLCanvasElement>(null);
  const marks = useRef<HTMLCanvasElement>(null);
  const around = useRef<HTMLCanvasElement>(null);
  const signature = land.terrain.join();

  useEffect(() => {
    let live = true;
    const here: At = (x, y) => land.terrain[y * WORLD + x];
    const outer: At = (x, y) => {
      const n = noise(Math.floor(x / 4), Math.floor(y / 3)) * 0.75 + noise(x, y) * 0.25;
      return n < 0.42 ? 'forest' : n > 0.93 ? 'swamp' : 'field';
    };
    void Promise.all(NEED.map(loadTile)).then((list) => {
      if (!live || !board.current || !around.current) return;
      const tiles: Tiles = new Map(NEED.map((id, i) => [id, list[i]]));
      const g = board.current.getContext('2d')!;
      paintWorld(g, here, WORLD, PX, tiles);
      // Сумерки: карта темнее, чтобы дивизии и линия фронта читались сразу.
      g.fillStyle = 'rgb(16 22 18 / 0.3)';
      g.fillRect(0, 0, WORLD * PX, WORLD * PX);
      const o = around.current.getContext('2d')!;
      paintWorld(o, outer, WORLD + PAD * 2, AROUND_PX, tiles, PAD);
      o.fillStyle = 'rgb(13 20 16 / 0.74)';
      o.fillRect(0, 0, around.current.width, around.current.height);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  useEffect(() => {
    const g = marks.current!.getContext('2d')!;
    g.clearRect(0, 0, WORLD * SCAR_PX, WORLD * SCAR_PX);

    paintScars(
      g,
      Object.entries(land.scars)
        .filter(([i]) => land.terrain[Number(i)] !== 'river')
        .map(([i, scar]) => ({ x: Number(i) % WORLD, y: Math.floor(Number(i) / WORLD), scar })),
      SCAR_PX,
    );
  }, [land]);

  const out = `${(-PAD / WORLD) * 100}%`;
  const size = `${((WORLD + PAD * 2) / WORLD) * 100}%`;
  return (
    <>
      <canvas
        ref={around}
        className="land"
        style={{ left: out, top: out, width: size, height: size }}
        width={(WORLD + PAD * 2) * AROUND_PX}
        height={(WORLD + PAD * 2) * AROUND_PX}
        aria-hidden="true"
      />
      <canvas ref={board} className="land land--board" width={WORLD * PX} height={WORLD * PX} aria-hidden="true" />
      <canvas ref={marks} className="land land--scars" width={WORLD * SCAR_PX} height={WORLD * SCAR_PX} aria-hidden="true" />
    </>
  );
}
