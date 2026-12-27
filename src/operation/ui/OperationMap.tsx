import type { CSSProperties, ReactNode } from 'react';
import { UnitGlyph } from '../../ui/UnitGlyph';
import type { Division } from '../army';
import { divisionsAt, isScouted, NATION_NAME, strengthOf, suppliedSectors, type Operation } from '../operation';
import { SECTOR_BY_ID, SECTORS, sectorsBeside } from '../world';
import { Routes, useMapMotion } from './mapMotion';
import { WorldCanvas } from './WorldCanvas';

export const KIND_GLYPH: Record<Division['kind'], string> = { rifle: 'rifle', guards: 'assault', tank: 'mediumtank', army: 'howitzer' };

export interface OperationMapProps {
  op: Operation;
  selected: string | null;
  /** Выбранный участок или цель удара. */
  sector: string | null;
  marches: Set<string>;
  strikes: Set<string>;
  /** Участок, по которому готовится удар, и дивизии в нём. */
  target: string | null;
  chosen: string[];
  onSector: (id: string) => void;
  onDivision: (id: string) => void;
}

/** Место участка на карте. Север сверху за любую сторону. */
const place = (id: string): [number, number] => [SECTOR_BY_ID[id].col, SECTOR_BY_ID[id].row];

/** Линия фронта: край между участками разных хозяев, цветом каждой стороны — как в бою. */
function front(op: Operation): ReactNode[] {
  const out: ReactNode[] = [];
  for (const s of SECTORS)
    for (const n of sectorsBeside(s.id)) {
      const owner = op.sectors[s.id].owner;
      if (op.sectors[n].owner === owner) continue;
      const [x, y] = place(s.id);
      const [nx, ny] = place(n);
      const inset = 1.3;
      const d =
        ny < y
          ? `M${x * 100} ${y * 100 + inset} h100`
          : ny > y
            ? `M${x * 100} ${(y + 1) * 100 - inset} h100`
            : nx < x
              ? `M${x * 100 + inset} ${y * 100} v100`
              : `M${(x + 1) * 100 - inset} ${y * 100} v100`;
      out.push(<path key={`${s.id}${n}`} d={d} className={`opfront--${owner}`} />);
    }
  return out;
}

export function OperationMap({ op, selected, sector, marches, strikes, target, chosen, onSector, onDivision }: OperationMapProps) {
  const motion = useMapMotion(op);
  const supplied = suppliedSectors(op, op.player);
  const edges = front(op);
  return (
    <div className="opmap" ref={motion} role="group" aria-label="Карта операции">
      <WorldCanvas land={op.land} />
      <Routes op={op} selected={selected} target={target} chosen={chosen} marches={marches} strikes={strikes} place={place} />
      {SECTORS.map((s) => {
        const [x, y] = place(s.id);
        const st = op.sectors[s.id];
        const here = divisionsAt(op, s.id);
        const seen = isScouted(op, op.player, s.id);
        const style = { left: `${x * 25}%`, top: `${y * 25}%` } as CSSProperties;
        const cut = st.owner === op.player && here.length > 0 && !supplied.has(s.id);
        return (
          <div
            key={s.id}
            className={[
              'opsector',
              `opsector--${st.owner}`,
              seen ? '' : 'is-dark',
              cut ? 'is-cut' : '',
              sector === s.id ? 'is-selected' : '',
              marches.has(s.id) ? 'is-march' : '',
              strikes.has(s.id) ? 'is-strike' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            style={style}
          >
            <button
              type="button"
              className="opsector__hit"
              data-sector={s.id}
              onClick={() => onSector(s.id)}
              aria-label={`${s.name}, ${NATION_NAME[st.owner]}${s.key ? ', ключевой город' : ''}${s.hq ? ', штаб армии' : ''}${marches.has(s.id) ? ', можно перейти' : ''}${strikes.has(s.id) ? ', можно атаковать' : ''}`}
            />
            <span className={`opsector__name${s.key ? ' is-key' : ''}`}>
              {s.key && <i className="opsector__star" title="Ключевой город" />}
              {s.hq && (
                <i className="opsector__hq" title={`Штаб армии: ${NATION_NAME[s.hq]}`}>
                  Ш
                </i>
              )}
              {s.name}
            </span>
            {seen && st.dug > 0 && here.length > 0 && (
              <span className="opsector__dug" title={`Окопы: уровень ${st.dug} из 3`}>
                {Array.from({ length: st.dug }, (_, i) => (
                  <i key={i} />
                ))}
              </span>
            )}
            <span className="opsector__units">
              {seen
                ? here.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      data-division={d.id}
                      className={`opdiv opdiv--${d.nation}${d.acted && d.nation === op.player ? ' is-acted' : ''}${selected === d.id ? ' is-picked' : ''}`}
                      onClick={() => onDivision(d.id)}
                      title={`${d.name} · сила ${Math.round(strengthOf(d) * 100)}%${d.acted ? ' · приказ отдан' : ''}`}
                      aria-pressed={selected === d.id}
                    >
                      <UnitGlyph role={KIND_GLYPH[d.kind]} className="opdiv__glyph" />
                      <b>{d.short}</b>
                      <span className="opdiv__bar" aria-hidden="true">
                        <i style={{ width: `${Math.round(strengthOf(d) * 100)}%` }} />
                      </span>
                    </button>
                  ))
                : st.owner !== op.player && (
                    <span className="opdiv opdiv--unknown" title="Участок не разведан: подойдите ближе">
                      ?
                    </span>
                  )}
            </span>
          </div>
        );
      })}
      <svg className="opfront" viewBox="0 0 400 400" aria-hidden="true">
        <g className="opfront__grid">
          <path d="M100 0V400M200 0V400M300 0V400M0 100H400M0 200H400M0 300H400" />
        </g>
        <g className="opfront__halo">{edges}</g>
        <g className="opfront__line">{edges}</g>
        <text className="opfront__river" transform="translate(287 205) rotate(90)">
          Днепр
        </text>
      </svg>
    </div>
  );
}
