import { useContext, type CSSProperties, type ReactNode } from 'react';
import type { Scar } from '../engine/game';
import type { GameMap } from '../engine/map';
import { coordToKey, inBounds, MAP_SIZE, neighbors, tileAt } from '../engine/map';
import type { Side, TerrainId, Tile } from '../engine/types';
import { TERRAIN } from '../data/terrain';
import './map.css';
import { TerrainCanvas } from './TerrainCanvas';
import { BattleFx, type Shot } from './BattleFx';
import type { Fx } from './fx';
import { Flipped, screenX, screenY } from './orient';

/** Прогноз атаки на клетку: возьмём наверняка, риск или не выйдет. */
export type Verdict = 'win' | 'risk' | 'lose';
const VERDICT_MARK: Record<Verdict, string> = { win: '✓', risk: '?', lose: '✕' };
const VERDICT_TITLE: Record<Verdict, string> = { win: 'Атака возьмёт клетку', risk: 'Рискованно: решают скрытые роты', lose: 'Атака не пройдёт' };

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

export interface PatrolLine {
  side: Side;
  axis: 'row' | 'col';
  index: number;
  preview?: boolean;
  /** Картинка истребителя, который ходит над линией. */
  plane?: string;
}

/** Линия патруля через всё поле: пунктир цвета стороны, свои и чужие линии чуть разведены. */
function patrolPath(p: PatrolLine, flip: boolean): string {
  // Выше середины клетки: там нет ни жетонов, ни значков укреплений.
  const shift = p.preview ? 0 : p.side === 'attacker' ? -16 : -5;
  if (p.axis === 'row') {
    const y = screenY(flip, p.index) * STEP + STEP / 2 + shift;
    return `M 4 ${y} H ${MAP_SIZE * STEP - 4}`;
  }
  const x = screenX(flip, p.index) * STEP + STEP / 2 + shift;
  return `M ${x} 4 V ${MAP_SIZE * STEP - 4}`;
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
  /** Что накроет выбранная карта: дым, окопы, разведка. */
  area?: Set<string>;
  /** Клетка под картой, которую сейчас несут. */
  drop?: string | null;
  /** Клетки без снабжения (оверлей котлов). */
  hatched?: Set<string>;
  /** Прогноз на клетках-целях атаки. */
  verdicts?: Map<string, Verdict>;
  /** Эффекты последнего действия: вспышки и потери. */
  effects?: Fx[];
  /** Клетки вне обзора. */
  fogged?: Set<string>;
  /** Линии патруля истребителей; preview — линия, на которую наводят в панели. */
  patrols?: PatrolLine[];
  /** Следы боя на земле. */
  scars?: Record<string, Scar>;
  /** Клетки, над которыми ещё дымит подбитая техника. */
  smolder?: string[];
  /** Настоящая местность за краем поля. */
  outside?: (col: number, row: number) => TerrainId | null;
  /** Удары для холста эффектов; без них эффекты — только вспышки на клетках. */
  shots?: Shot[];
  /** Что нарисовать поверх клетки (юниты). */
  renderContent?: (key: string) => ReactNode;
}

export function MapBoard({
  map,
  selected,
  onSelect,
  targets,
  attackTargets,
  fireTargets,
  airTargets,
  area,
  drop,
  hatched,
  fogged,
  patrols,
  verdicts,
  effects,
  scars,
  smolder,
  outside,
  shots,
  renderContent,
}: MapBoardProps) {
  const flip = useContext(Flipped);
  const edges = frontEdges(map);
  return (
    <div className="field" role="grid" aria-label="Карта боя">
      <TerrainCanvas map={map} fogged={fogged} scars={scars} outside={outside} />
      {map.tiles.map((t) => {
        const key = coordToKey(t.coord);
        const def = TERRAIN[t.terrain];
        const style = {
          left: `${screenX(flip, t.coord.col) * 12.5}%`,
          top: `${screenY(flip, t.coord.row) * 12.5}%`,
        } as CSSProperties;
        return (
          <button
            key={key}
            data-key={key}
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
              area?.has(key) ? 'is-area' : '',
              drop === key ? 'is-drop' : '',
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
            {verdicts?.has(key) && (
              <span className={`verdict verdict--${verdicts.get(key)}`} title={VERDICT_TITLE[verdicts.get(key)!]}>
                {VERDICT_MARK[verdicts.get(key)!]}
              </span>
            )}
            {effects
              ?.filter((f) => f.at === key)
              .map((f) => (
                <span
                  key={f.id}
                  className={`fx fx--${f.kind}`}
                  style={f.delay ? ({ '--delay': `${f.delay}ms` } as CSSProperties) : undefined}
                  aria-hidden="true"
                >
                  <span className="fx__burst" />
                  {f.blank && <span className="fx__dmg fx__dmg--none">без урона</span>}
                  {f.dmg > 0 && (
                    <span className="fx__dmg">
                      −{f.dmg}
                      {f.killed > 0 && <small>{f.killed === 1 ? 'рота' : `${f.killed} роты`}</small>}
                    </span>
                  )}
                </span>
              ))}
          </button>
        );
      })}

      {patrols && patrols.length > 0 && (
        <svg className="field__front field__patrols" viewBox="0 0 800 800" aria-hidden="true">
          {patrols.map((p, i) => (
            <g key={i} className={`patrol${p.preview ? ' patrol--preview' : ''}`} style={{ color: SIDE_COLOR[p.side] }}>
              <path className="patrol__halo" d={patrolPath(p, flip)} />
              <path className="patrol__line" d={patrolPath(p, flip)} />
            </g>
          ))}
        </svg>
      )}

      <svg className="field__front" viewBox="0 0 800 800" aria-hidden="true">
        <g transform={flip ? 'rotate(180 400 400)' : undefined}>
          <g className="front-halo">{edges}</g>
          <g className="front-line">{edges}</g>
        </g>
      </svg>

      {smolder?.map((key) => {
        const t = map.tiles.find((x) => coordToKey(x.coord) === key)!;
        return (
          <span
            key={key}
            className="smolder"
            style={{ left: `${(screenX(flip, t.coord.col) + 0.5) * 12.5}%`, top: `${(screenY(flip, t.coord.row) + 0.45) * 12.5}%` }}
            aria-hidden="true"
          >
            <i />
            <i />
            <i />
          </span>
        );
      })}
      {patrols?.map(
        (p, i) =>
          p.plane && (
            <img
              key={`plane${i}`}
              className={`patrolplane patrolplane--${p.axis}${(p.side === 'attacker') === flip ? ' is-back' : ''}`}
              src={p.plane}
              alt=""
              style={{
                [p.axis === 'row' ? 'top' : 'left']: `${((p.axis === 'row' ? screenY(flip, p.index) : screenX(flip, p.index)) + 0.4) * 12.5}%`,
                animationDelay: `${-2.3 * i}s`,
              }}
            />
          ),
      )}
      {shots && <BattleFx shots={shots} />}
    </div>
  );
}
