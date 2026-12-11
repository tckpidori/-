import type { CSSProperties, ReactNode } from 'react';
import type { GameMap } from '../engine/map';
import { coordToKey, inBounds, MAP_SIZE, neighbors, tileAt } from '../engine/map';
import type { Side, Tile } from '../engine/types';
import { TERRAIN } from '../data/terrain';
import './map.css';

const COLS = 'ABCDEFGH';
const STEP = 100; // шаг клетки в координатах оверлея (поле 800×800)
const SIDE_COLOR: Record<Side, string> = { attacker: 'var(--side-attacker)', defender: 'var(--side-defender)' };

/**
  Передний край. Край клетки рисуется, если по ту сторону — противник,
  или река, за которой сразу противник (линия идёт по своему берегу).
*/
function frontEdges(map: GameMap): ReactNode[] {
  const lines: ReactNode[] = [];
  const inset = 6;
  for (const t of map.tiles) {
    if (!t.owner) continue;
    const enemy: Side = t.owner === 'attacker' ? 'defender' : 'attacker';
    for (const n of neighbors(t.coord)) {
      const nt = tileAt(map, n);
      const dc = n.col - t.coord.col;
      const dr = n.row - t.coord.row;
      let faces = nt.owner === enemy;
      if (!faces && nt.terrain === 'river') {
        const beyond = { col: n.col + dc, row: n.row + dr };
        faces = inBounds(beyond) && tileAt(map, beyond).owner === enemy;
      }
      if (!faces) continue;
      const x = t.coord.col * STEP;
      const y = (MAP_SIZE - 1 - t.coord.row) * STEP;
      let d: string;
      if (dr === 1) d = `M${x} ${y + inset} H${x + STEP}`;
      else if (dr === -1) d = `M${x} ${y + STEP - inset} H${x + STEP}`;
      else if (dc === 1) d = `M${x + STEP - inset} ${y} V${y + STEP}`;
      else d = `M${x + inset} ${y} V${y + STEP}`;
      lines.push(<path key={`${coordToKey(t.coord)}${dc}${dr}`} d={d} stroke={SIDE_COLOR[t.owner]} />);
    }
  }
  return lines;
}

export interface MapBoardProps {
  map: GameMap;
  selected?: string | null;
  onSelect?: (tile: Tile) => void;
  /** Клетки, куда можно пойти или выложить юнит. */
  targets?: Set<string>;
  /** Клетки противника, которые можно атаковать. */
  attackTargets?: Set<string>;
  /** Клетки, куда достают выбранные батареи. */
  fireTargets?: Set<string>;
  /** Клетки, куда долетят выбранные самолёты. */
  airTargets?: Set<string>;
  /** Клетки без снабжения (оверлей котлов). */
  hatched?: Set<string>;
  /** Клетки вне обзора. */
  fogged?: Set<string>;
  /** Что нарисовать поверх клетки (юниты). */
  renderContent?: (key: string) => ReactNode;
}

export function MapBoard({ map, selected, onSelect, targets, attackTargets, fireTargets, airTargets, hatched, fogged, renderContent }: MapBoardProps) {
  const edges = frontEdges(map);
  return (
    <div className="board-frame">
      <div className="field" role="grid" aria-label="Карта боя">
        {map.tiles.map((t) => {
          const key = coordToKey(t.coord);
          const def = TERRAIN[t.terrain];
          const style = {
            left: `${t.coord.col * 12.5}%`,
            top: `${(MAP_SIZE - 1 - t.coord.row) * 12.5}%`,
            // Своей иллюстрации у понтона нет — берём мост, а клетку помечает значок.
            '--tile-art': `url(/art/tiles/${t.terrain === 'pontoon' ? 'bridge' : t.terrain}.webp)`,
          } as CSSProperties;
          return (
            <button
              key={key}
              type="button"
              role="gridcell"
              className={[
                'tile',
                `tile--${t.terrain}`,
                t.owner ? `tile--${t.owner}` : '',
                selected === key ? 'is-selected' : '',
                targets?.has(key) ? 'is-target' : '',
                attackTargets?.has(key) ? 'is-attack' : fireTargets?.has(key) ? 'is-fire' : airTargets?.has(key) ? 'is-air' : '',
                fogged?.has(key) ? 'is-fogged' : '',
                hatched?.has(key) ? 'is-unsupplied' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              style={style}
              onClick={() => onSelect?.(t)}
              aria-label={`${key}, ${def.name}${t.keyPoint ? ', ключевая точка' : ''}`}
              aria-pressed={selected === key}
            >
              {t.keyPoint && <span className="tile__objective" title="Ключевая точка" />}
              {renderContent?.(key)}
            </button>
          );
        })}

        <svg className="field__front" viewBox="0 0 800 800" aria-hidden="true">
          <g className="front-halo">{edges}</g>
          <g className="front-line">{edges}</g>
        </svg>

        {Array.from({ length: MAP_SIZE }, (_, i) => (
          <span key={`c${i}`} className="coord coord--col" style={{ left: `${i * 12.5 + 6.25}%` }}>
            {COLS[i]}
          </span>
        ))}
        {Array.from({ length: MAP_SIZE }, (_, i) => (
          <span key={`r${i}`} className="coord coord--row" style={{ top: `${(MAP_SIZE - 1 - i) * 12.5 + 6.25}%` }}>
            {i + 1}
          </span>
        ))}
      </div>
    </div>
  );
}
