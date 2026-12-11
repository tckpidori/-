import type { GameState, Unit } from '../engine/game';
import { unitDef } from '../engine/game';

/** Мини-карточка роты на клетке карты. */
export function UnitToken({ game, unit, picked }: { game: GameState; unit: Unit; picked: boolean }) {
  const def = unitDef(game, unit);
  const nation = game.sides[unit.side].nation;
  return (
    <span
      className={`token token--${unit.side}${unit.acted ? ' is-acted' : ''}${picked ? ' is-picked' : ''}`}
      style={{ backgroundImage: `url(/art/cards/${nation}_${unit.role}.webp)` }}
      title={def.title}
    >
      <span className="token__hp">
        {Array.from({ length: def.hp }, (_, i) => (
          <i key={i} className={i < unit.hp ? '' : 'is-lost'} />
        ))}
      </span>
      <span className="token__label">{def.title}</span>
    </span>
  );
}
