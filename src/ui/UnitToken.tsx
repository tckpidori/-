import { unitDef, type GameState } from '../engine/game';
import type { ViewUnit } from '../engine/vision';
import { UnitGlyph } from './UnitGlyph';

/** Жетон роты на клетке: цвет стороны, значок рода войск, полоска силы. Скрытая рота — «?». */
export function UnitToken({ sides, unit, picked, air = false }: { sides: GameState['sides']; unit: ViewUnit; picked: boolean; air?: boolean }) {
  if (!unit.role) {
    return (
      <span className={`token token--${unit.side} token--back`} title="Неизвестная рота">
        ?
      </span>
    );
  }
  const def = unitDef({ sides }, { side: unit.side, role: unit.role });
  return (
    <span
      className={[
        'token',
        `token--${unit.side}`,
        air ? 'token--air' : '',
        unit.acted || unit.reloading ? 'is-acted' : '',
        picked ? 'is-picked' : '',
        unit.battered ? 'is-battered' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      title={
        `${def.title} · сила ${unit.hp ?? def.hp}/${def.hp}` +
        (unit.battered ? ' · потрёпан' : '') +
        (unit.revealed ? ' · вскрыт' : '') +
        (unit.reloading ? (air ? ' · на заправке' : ' · перезарядка') : '') +
        (unit.acted ? ' · уже действовал' : '')
      }
    >
      <UnitGlyph role={unit.role} className="token__glyph" />
      <span className="token__hp" aria-hidden="true">
        {Array.from({ length: def.hp }, (_, i) => (
          <i key={i} className={i < (unit.hp ?? 0) ? '' : 'is-lost'} />
        ))}
      </span>
    </span>
  );
}
