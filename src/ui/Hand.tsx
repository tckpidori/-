import { CARDS } from '../data/cards';
import { RULES } from '../data/rules';
import { nationalUnit } from '../data/nations';
import { cardCost, type CardInst } from '../engine/game';
import type { PlayerView } from '../engine/vision';
import { art } from './art';

const TYPE_NAMES = { unit: 'Юнит', tactic: 'Тактика', reaction: 'Реакция' } as const;

/** Заголовок, категория и текст карты для стороны. */
export function cardInfo(view: Pick<PlayerView, 'sides'>, side: PlayerView['viewer'], card: CardInst) {
  const def = CARDS[card.cardId];
  if (def.type === 'unit') {
    const u = nationalUnit(view.sides[side].nation, def.unitId!);
    return { title: u.title, sub: u.subtitle, text: u.text, category: u.kind, type: def.type, art: art(`cards/${view.sides[side].nation}_${def.unitId}.webp`) };
  }
  return { title: def.name, sub: TYPE_NAMES[def.type], text: def.text, category: def.type, type: def.type, art: null };
}

export interface HandProps {
  view: PlayerView;
  selected: string | null;
  /** Почему карту сейчас нельзя разыграть (или null). */
  blockOf: (card: CardInst) => string | null;
  onSelect: (uid: string | null) => void;
}

export function Hand({ view, selected, blockOf, onSelect }: HandProps) {
  const side = view.viewer;
  const counts = view.cardCounts[side];
  const limited = view.hand.filter((c) => !c.free).length;
  return (
    <section className="hand" aria-label="Рука">
      <header className="hand__head">
        <h2>Рука</h2>
        <p>
          {limited}/{RULES.handLimit}
          {limited > RULES.handLimit && <b> — лишние уйдут в сброс в конце хода</b>}
        </p>
        <p className="hand__decks">
          колода {counts.deck} · резерв {counts.reserve} · сброс {counts.discard}
        </p>
      </header>
      {view.hand.length === 0 ? (
        <p className="hand__empty">Карт нет. В начале хода добираются 2 карты, ночью — из колоды резерва.</p>
      ) : (
        <ul className="hand__cards">
          {view.hand.map((card) => {
            const info = cardInfo(view, side, card);
            const cost = cardCost(view, side, card);
            const block = blockOf(card);
            return (
              <li key={card.uid}>
                <button
                  className={`hcard hcard--${info.category}${selected === card.uid ? ' is-selected' : ''}${block ? ' is-blocked' : ''}${card.free ? ' is-free' : ''}`}
                  onClick={() => onSelect(selected === card.uid ? null : card.uid)}
                  title={block ? `${info.text}\n\n${block}` : info.text}
                  aria-pressed={selected === card.uid}
                >
                  <span className="hcard__cost">{cost}</span>
                  <span className="hcard__type">{card.free ? 'Эшелон' : info.sub}</span>
                  {info.art ? (
                    <span className="hcard__art" style={{ backgroundImage: `url(${info.art})` }} aria-hidden="true" />
                  ) : (
                    <span className="hcard__text">{info.text}</span>
                  )}
                  <span className="hcard__title">{info.title}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
