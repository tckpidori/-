import { useLayoutEffect, useRef, type RefObject } from 'react';
import { divisionById, type Operation, type SectorState } from '../operation';

/* Движение на карте операции: дивизии доезжают до участка, взятый участок вспыхивает, стрелки показывают, куда можно идти. */

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

interface Placed {
  x: number;
  y: number;
  sector: string;
}

/** Сравнивает места дивизий до и после приказа и анимирует разницу. Возвращает ссылку для корня карты. */
export function useMapMotion(op: Operation): RefObject<HTMLDivElement | null> {
  const ref = useRef<HTMLDivElement>(null);
  const previous = useRef<{ places: Map<string, Placed>; width: number; player: string; sectors: Record<string, SectorState> } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const last = previous.current;
    const box = el.getBoundingClientRect();
    const buttons = [...el.querySelectorAll<HTMLElement>('button[data-division]')];
    // Места — относительно карты, а не экрана: её могли прокрутить или повернуть телефон.
    const places = new Map<string, Placed>();
    for (const b of buttons) {
      const r = b.getBoundingClientRect();
      const sector = b.closest('.opsector')!.querySelector<HTMLElement>('[data-sector]')!.dataset.sector!;
      places.set(b.dataset.division!, { x: r.left - box.left + r.width / 2, y: r.top - box.top + r.height / 2, sector });
    }
    previous.current = { places, width: box.width, player: op.player, sectors: op.sectors };
    if (!last || !last.width || last.player !== op.player || still()) return;

    const scale = box.width / last.width;
    const tracks = new Map<string, [number, number, number, number]>();
    for (const b of buttons) {
      const now = places.get(b.dataset.division!)!;
      const old = last.places.get(b.dataset.division!);
      if (!old) {
        // Появилась из резерва или из тумана.
        b.animate(
          [
            { opacity: 0, transform: 'scale(.55)' },
            { opacity: 1, transform: 'scale(1.08)', offset: 0.75 },
            { opacity: 1, transform: 'none' },
          ],
          { duration: 480 },
        );
        continue;
      }
      const dx = old.x * scale - now.x;
      const dy = old.y * scale - now.y;
      if (Math.abs(dx) + Math.abs(dy) < 2) continue;
      const moved = old.sector !== now.sector;
      const drive = b.animate(
        [
          { transform: `translate(${dx}px, ${dy}px)` },
          {
            transform: `translate(${dx * 0.53}px, ${dy * 0.53 - box.width * 0.021}px) scale(${moved ? 1.105 : 1})`,
            offset: 0.44,
            filter: 'brightness(1.24)',
            boxShadow: '0 11px 16px #10120ed1',
          },
          { transform: 'none' },
        ],
        { duration: moved ? 840 : 370, easing: 'cubic-bezier(.33, 0, .22, 1)' },
      );
      if (!moved) continue;
      const sector = b.closest<HTMLElement>('.opsector')!;
      sector.style.zIndex = '5';
      b.style.zIndex = '4';
      drive.onfinish = drive.oncancel = () => {
        b.style.zIndex = '';
        sector.style.zIndex = '';
      };
      tracks.set(`${old.sector}/${now.sector}`, [now.x + dx, now.y + dy, now.x, now.y]);
    }

    if (tracks.size) {
      const layer = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      layer.classList.add('optracks');
      layer.setAttribute('viewBox', `0 0 ${box.width} ${box.width}`);
      layer.setAttribute('aria-hidden', 'true');
      for (const [x1, y1, x2, y2] of tracks.values()) {
        const path = document.createElementNS(layer.namespaceURI, 'path') as SVGPathElement;
        path.setAttribute('d', `M ${x1} ${y1} Q ${(x1 + x2) / 2} ${(y1 + y2) / 2 - box.width * 0.043} ${x2} ${y2}`);
        path.setAttribute('pathLength', '100');
        layer.append(path);
        path.animate([{ strokeDashoffset: 100 }, { strokeDashoffset: 0 }], { duration: 810, easing: 'ease-out', fill: 'both' });
      }
      el.append(layer);
      const fade = layer.animate([{ opacity: 0.9 }, { opacity: 0.82, offset: 0.62 }, { opacity: 0 }], { duration: 1350, fill: 'both' });
      fade.onfinish = () => layer.remove();
    }

    for (const n of el.querySelectorAll<HTMLElement>('[data-sector]')) {
      const id = n.dataset.sector!;
      if (last.sectors[id]?.owner === op.sectors[id]?.owner) continue;
      n.animate(
        [
          { boxShadow: 'inset 0 0 0 0 #fee59900' },
          { boxShadow: 'inset 0 0 0 5px #ffdb74, inset 0 0 50px #ffce6080', offset: 0.36 },
          { boxShadow: 'inset 0 0 0 0 #ffda7700' },
        ],
        { duration: 1270 },
      );
    }
  }, [op]);
  return ref;
}

export interface RoutesProps {
  op: Operation;
  selected: string | null;
  /** Участок, по которому готовится удар, и дивизии, которые в нём участвуют. */
  target: string | null;
  chosen: string[];
  marches: Set<string>;
  strikes: Set<string>;
  place: (sector: string) => [number, number];
}

/** Стрелки приказов: жёлтые — перейти, красные — ударить, оранжевые — удар уже выбран. */
export function Routes({ op, selected, target, chosen, marches, strikes, place }: RoutesProps) {
  if (!selected) return null;
  const arrow = (from: string | null, to: string, tone: 'march' | 'attack' | 'ready') => {
    if (!from || from === to) return null;
    const [x1, y1] = place(from);
    const [x2, y2] = place(to);
    // Жетоны стоят в нижней половине участка: вниз стрелка начинается уже под ними, а остриё не доходит до чужих номеров.
    const down = y2 > y1;
    const head = down ? 44 : 22;
    const len = Math.hypot(x2 - x1, y2 - y1) * 100 - (down ? 36 : 42);
    const turn = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
    return (
      <g key={`${from}-${to}`} className={`oproute oproute--${tone}`} transform={`translate(${x1 * 100 + 50} ${y1 * 100 + 47}) rotate(${turn})`}>
        <path className="oproute__under" d={`M${head} 0H${len}`} />
        <path className="oproute__flow" d={`M${head} 0H${len}`} />
        <path className="oproute__tip" d={`M${len} 0l-13 -8 2 8-2 8Z`} />
      </g>
    );
  };
  const from = divisionById(op, selected)?.sector ?? null;
  return (
    <svg className="oproutes" viewBox="0 0 400 400" aria-hidden="true">
      {target ? (
        [...new Set(chosen.map((id) => divisionById(op, id)?.sector ?? null))].map((s) => arrow(s, target, 'ready'))
      ) : (
        <>
          {[...marches].map((to) => arrow(from, to, 'march'))}
          {[...strikes].map((to) => arrow(from, to, 'attack'))}
        </>
      )}
    </svg>
  );
}
