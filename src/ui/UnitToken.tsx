import type React from 'react';
import { patrolName, unitDef, type GameState } from '../engine/game';
import type { ViewUnit } from '../engine/vision';
import { UnitGlyph } from './UnitGlyph';

/** Жетон роты на клетке: цвет стороны, значок рода войск, полоска силы. Скрытая рота — «?». */
/** Откуда жетон приехал на эту клетку (в клетках экрана): с этого смещения он плавно доезжает на место. */
export interface TokenMove {
  dx: number;
  dy: number;
}

export function UnitToken({
  sides,
  unit,
  picked,
  air = false,
  move,
}: {
  sides: GameState['sides'];
  unit: ViewUnit;
  picked: boolean;
  air?: boolean;
  move?: TokenMove;
}) {
  const moveStyle = move ? ({ '--dx': move.dx, '--dy': move.dy } as React.CSSProperties) : undefined;
  if (!unit.role) {
    return (
      <span data-unit={unit.id} className={`token token--${unit.side} token--back${move ? ' token--moving' : ''}`} style={moveStyle} title="Неизвестная рота">
        ?
      </span>
    );
  }
  const def = unitDef({ sides }, { side: unit.side, role: unit.role });
  return (
    <span
      data-unit={unit.id}
      className={[
        'token',
        `token--${unit.side}`,
        air ? 'token--air' : '',
        unit.acted || unit.reloading ? 'is-acted' : '',
        picked ? 'is-picked' : '',
        unit.battered ? 'is-battered' : '',
        move ? 'token--moving' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={moveStyle}
      title={
        `${def.title} · сила ${unit.hp ?? def.hp}/${def.hp}` +
        (unit.veteran ? ' · ветераны: атака +1' : '') +
        (unit.battered ? ' · потрёпан' : '') +
        (unit.revealed ? ' · вскрыт' : '') +
        (unit.reloading && !air ? ' · перезарядка' : '') +
        (unit.patrol ? ` · патруль: ${patrolName(unit.patrol)}` : '') +
        (unit.acted ? ' · уже действовал' : '')
      }
    >
      <UnitGlyph role={unit.role} className="token__glyph" />
      {unit.veteran && <span className="token__star" aria-hidden="true" />}
      <span className="token__hp" aria-hidden="true">
        {Array.from({ length: def.hp }, (_, i) => (
          <i key={i} className={i < (unit.hp ?? 0) ? '' : 'is-lost'} />
        ))}
      </span>
    </span>
  );
}
