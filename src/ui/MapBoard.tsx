import { useContext, type CSSProperties, type ReactNode } from 'react';
import { PATROL_RADIUS, type Clash, type Patrol, type Scar } from '../engine/game';
import type { GameMap } from '../engine/map';
import { coordToKey, inBounds, keyToCoord, MAP_SIZE, neighbors, tileAt } from '../engine/map';
import type { Side, TerrainId, Tile } from '../engine/types';
import { RULES } from '../data/rules';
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

export interface PatrolZone extends Patrol {
  id: string;
  side: Side;
  /** Зона под курсором или пальцем: истребителю её ещё не назначили. */
  preview?: boolean;
  /** Картинка истребителя, который кружит над зоной. */
  plane?: string;
  /** Сила истребителя в бою там, где он кружит. */
  force?: number;
  /** Зона заденет чужой патруль: где будет бой и с какими силами. */
  clash?: Clash & { at: string };
}

/** Квадрат зоны, обрезанный краем поля. Соседние зоны чуть разведены, чтобы рамки не сливались. */
function zoneBox(z: { at: string }, flip: boolean, inset: number, radius: number = PATROL_RADIUS) {
  const c = keyToCoord(z.at);
  const span = (v: number) => {
    const from = Math.max(0, v - radius) * STEP + inset;
    return [from, (Math.min(MAP_SIZE - 1, v + radius) + 1) * STEP - inset - from];
  };
  const [x, width] = span(screenX(flip, c.col));
  const [y, height] = span(screenY(flip, c.row));
  return { x, y, width, height, rx: 14 };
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
  /** Зоны патруля истребителей. */
  patrols?: PatrolZone[];
  /** Зенитки, чей радиус сейчас важен: выбрана сама батарея или собирается вылет. */
  flak?: { id: string; side: Side; at: string }[];
  /** Зоны сейчас важны (выбран самолёт) — рисовать их ярче. */
  patrolsOn?: boolean;
  /** Мышь встала на клетку или ушла с поля. */
  onHover?: (key: string | null) => void;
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
  flak,
  patrolsOn,
  onHover,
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
    <div className="field" role="grid" aria-label="Карта боя" onPointerLeave={onHover && (() => onHover(null))}>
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
            onPointerEnter={onHover && ((e) => e.pointerType === 'mouse' && onHover(key))}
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
        <svg className={`field__front field__patrols${patrolsOn ? ' is-on' : ''}`} viewBox="0 0 800 800" aria-hidden="true">
          {patrols.map((z, i) => {
            const box = zoneBox(z, flip, 6 + (i % 4) * 7);
            const c = keyToCoord(z.at);
            return (
              <g key={z.id} className={`patrol${z.preview ? ' patrol--preview' : ''}${z.clash ? ' patrol--clash' : ''}`} style={{ color: SIDE_COLOR[z.side] }}>
                <rect className="patrol__area" {...box} />
                <rect className="patrol__halo" {...box} />
                <rect className="patrol__line" {...box} />
                {(z.preview || !z.plane) && (
                  <path className="patrol__center" d={`M${(screenX(flip, c.col) + 0.5) * STEP - 18} ${(screenY(flip, c.row) + 0.5) * STEP} h36 m-18 -18 v36`} />
                )}
              </g>
            );
          })}
        </svg>
      )}

      {flak && flak.length > 0 && (
        <svg className="field__front field__patrols is-on" viewBox="0 0 800 800" aria-hidden="true">
          {flak.map((z, i) => {
            const box = zoneBox(z, flip, 12 + (i % 3) * 7, RULES.flakRadius);
            return (
              <g key={z.id} className="patrol patrol--flak" style={{ color: SIDE_COLOR[z.side] }}>
                <rect className="patrol__area" {...box} />
                <rect className="patrol__halo" {...box} />
                <rect className="patrol__line" {...box} />
              </g>
            );
          })}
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
        (z, i) =>
          z.plane && (
            <span
              key={z.id}
              className="patrolplane"
              style={{
                left: `${(screenX(flip, keyToCoord(z.at).col) + 0.5) * 12.5}%`,
                top: `${(screenY(flip, keyToCoord(z.at).row) + 0.5) * 12.5}%`,
                animationDelay: `${-3.1 * i}s`,
              }}
              aria-hidden="true"
            >
              <img src={z.plane} alt="" />
            </span>
          ),
      )}
      {patrolsOn &&
        patrols?.map((z, i) => {
          const at = z.clash?.at ?? z.at;
          const text = z.clash ? `${z.clash.own} : ${z.clash.foe}` : z.preview ? null : z.force;
          // Над клеткой уже стоит счёт предстоящего боя — силу того же истребителя не повторяем.
          if (text == null || (!z.clash && patrols.some((o) => o.clash?.at === z.at))) return null;
          const same = patrols.slice(0, i).filter((o) => !o.preview && o.at === z.at).length;
          const tone = !z.clash ? z.side : z.clash.own > z.clash.foe ? 'win' : z.clash.own < z.clash.foe ? 'lose' : 'even';
          return (
            <span
              key={`f${z.id}`}
              className={`airforce airforce--${tone}`}
              style={{
                left: `${(screenX(flip, keyToCoord(at).col) + 0.5) * 12.5}%`,
                top: `${(screenY(flip, keyToCoord(at).row) + 0.5 - same * 0.36) * 12.5}%`,
              }}
              title={z.clash ? 'Силы в воздушном бою: наша и противника' : 'Сила истребителя в воздушном бою'}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 2.5l1.6 6.3 8 3.6v2l-8-1.7-.6 5 2.4 1.8v1.5L12 20l-3.4 1v-1.5l2.4-1.8-.6-5-8 1.7v-2l8-3.6z" />
              </svg>
              {text}
            </span>
          );
        })}
      {shots && <BattleFx shots={shots} />}
    </div>
  );
}
