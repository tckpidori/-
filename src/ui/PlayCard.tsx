import type { CSSProperties } from 'react';
import { CARDS } from '../data/cards';
import { art } from './art';
import './unit-card.css';

/** Карта тактики или реакции: та же железная рамка, что у рот, и крупно — что она делает. */
export function PlayCard({ cardId, cost = CARDS[cardId].cost, width, full = false }: { cardId: string; cost?: number; width?: number; full?: boolean }) {
  const def = CARDS[cardId];
  return (
    <article
      className={`ucard ucard--play ucard--${def.type}`}
      style={width ? ({ '--card-w': `${width}px` } as CSSProperties) : undefined}
      aria-label={`${def.name}: ${def.short}`}
    >
      <div className="ucard__art">
        <img src={art(`cards/tac_${cardId}.webp`)} alt="" draggable={false} />
      </div>
      <div className="ucard__shade" />
      <header className="ucard__head">
        <span className="ucard__cost" title={cost ? `Цена: ${cost} снабжения` : 'Бесплатно'}>
          {cost}
        </span>
        <div className="ucard__titles">
          <h3 className="ucard__title">{def.name}</h3>
          <p className="ucard__subtitle">{def.type === 'reaction' ? 'Ответ на атаку' : 'Тактика'}</p>
        </div>
      </header>
      <footer className="ucard__foot">
        <p className="ucard__effect">{def.short}</p>
        {full && <p className="ucard__text">{def.text}</p>}
      </footer>
    </article>
  );
}
