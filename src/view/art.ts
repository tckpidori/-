import unitsJson from '../art/units.json';

/**
 * Готовые картинки (сделаны в Scenario): юниты видом сверху, иконки, портреты, фон.
 * Юниты нарисованы лицом вправо; круг тела на картинке — BODY пикселей.
 */

const urls = import.meta.glob('../art/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

/** Имя файла без расширения → адрес. */
export const ART: Record<string, string> = {};
for (const [path, url] of Object.entries(urls)) {
  const name = path.slice(path.lastIndexOf('/') + 1).replace('.webp', '');
  ART[name] = url;
}

export interface UnitArt {
  w: number;
  h: number;
  /** Центр тела в долях картинки. */
  ox: number;
  oy: number;
  /** Кончик оружия (самая дальняя точка впереди) — в пикселях картинки от центра тела. */
  tx?: number;
  ty?: number;
  /** У оружия отдельным слоем: точка опоры — хват, tx/ty — кончик от хвата, bx — где начинается лезвие. */
  bx?: number;
}

export const BODY: number = unitsJson.body;
export const UNITS = unitsJson.units as Record<string, UnitArt>;

/** Картинки, которые нужны самой сцене (не интерфейсу). */
const SCENE_ART = Object.keys(ART).filter((k) => k.startsWith('u_') || k === 'ground');

let loaded: Promise<Record<string, HTMLImageElement>> | null = null;

/** Грузим картинки сами, обычными <img>: так это работает и из одного файла, и с сервера. */
export function loadArt(): Promise<Record<string, HTMLImageElement>> {
  loaded ??= Promise.all(
    SCENE_ART.map(
      (key) =>
        new Promise<[string, HTMLImageElement]>((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve([key, img]);
          img.onerror = () => reject(new Error(`не загрузилась картинка ${key}`));
          img.src = ART[key];
        }),
    ),
  ).then((list) => Object.fromEntries(list));
  return loaded;
}

/** Стиль иконки с листа: лист cols×rows, номер считается слева направо, сверху вниз. */
export function sheetIcon(sheet: string, index: number, cols = 4, rows = 4): string {
  const x = cols > 1 ? ((index % cols) / (cols - 1)) * 100 : 0;
  const y = rows > 1 ? (Math.floor(index / cols) / (rows - 1)) * 100 : 0;
  return `background-image:url('${ART[sheet]}');background-size:${cols * 100}% ${rows * 100}%;background-position:${x.toFixed(2)}% ${y.toFixed(2)}%`;
}
