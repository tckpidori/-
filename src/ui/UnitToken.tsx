import { unitDef, type GameState } from '../engine/game';
import type { ViewUnit } from '../engine/vision';

/** Мини-карточка роты на клетке карты. Скрытая рота — рубашка. */
export function UnitToken({ sides, unit, picked }: { sides: GameState['sides']; unit: ViewUnit; picked: boolean }) {
  if (!unit.role) {
    return <span className={`token token--${unit.side} token--back`} title="Неизвестная рота" />;
  }
  const def = unitDef({ sides }, { side: unit.side, role: unit.role });
  const nation = sides[unit.side].nation;
  return (
    <span
      className={[
        'token',
        `token--${unit.side}`,
        unit.acted ? 'is-acted' : '',
        picked ? 'is-picked' : '',
        unit.battered ? 'is-battered' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={{ backgroundImage: `url(/art/cards/${nation}_${unit.role}.webp)` }}
      title={def.title + (unit.battered ? ' · потрёпан' : '') + (unit.revealed ? ' · вскрыт' : '')}
    >
      <span className="token__hp">
        {Array.from({ length: def.hp }, (_, i) => (
          <i key={i} className={i < (unit.hp ?? 0) ? '' : 'is-lost'} />
        ))}
      </span>
      <span className="token__label">{def.title}</span>
    </span>
  );
}
