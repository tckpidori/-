import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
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
  return { title: def.name, sub: TYPE_NAMES[def.type], text: def.text, category: def.type, type: def.type, art: art(`cards/tac_${card.cardId}.webp`) };
}

export interface HandProps {
  view: PlayerView;
  selected: string | null;
  /** Почему карту сейчас нельзя разыграть (или null). */
  blockOf: (card: CardInst) => string | null;
  onSelect: (uid: string | null) => void;
  /** Карту вытянули из руки и отпустили в этой точке экрана. */
  onDrop: (x: number, y: number) => void;
  /** Карту сейчас несут на поле. */
  onCarry: (on: boolean) => void;
}

/** Рука лежит поверх карты. Нажатие выбирает карту, а потянув вверх, её можно положить прямо на клетку. */
export function Hand({ view, selected, blockOf, onSelect, onDrop, onCarry }: HandProps) {
  const start = useRef<{ id: number; x: number; y: number; on: boolean } | null>(null);
  const swallow = useRef(false);
  const [ghost, setGhost] = useState<{ title: string; art: string | null; category: string; x: number; y: number } | null>(null);

  const drag = (card: CardInst, info: ReturnType<typeof cardInfo>, blocked: boolean) => ({
    onPointerDown: (e: ReactPointerEvent) => {
      if (blocked || (e.pointerType === 'mouse' && e.button !== 0)) return;
      start.current = { id: e.pointerId, x: e.clientX, y: e.clientY, on: false };
    },
    onPointerMove: (e: ReactPointerEvent) => {
      const s = start.current;
      if (!s || s.id !== e.pointerId) return;
      if (!s.on) {
        const up = s.y - e.clientY;
        // Вбок рука прокручивается, вверх — карта идёт за пальцем.
        if (up < 12 || up < Math.abs(e.clientX - s.x)) return;
        s.on = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        onSelect(card.uid);
        onCarry(true);
      }
      setGhost({ title: info.title, art: info.art, category: info.category, x: e.clientX, y: e.clientY });
    },
    onPointerUp: (e: ReactPointerEvent) => {
      const s = start.current;
      start.current = null;
      if (!s?.on) return;
      setGhost(null);
      onCarry(false);
      swallow.current = true;
      setTimeout(() => (swallow.current = false), 0);
      onDrop(e.clientX, e.clientY);
    },
    onPointerCancel: () => {
      start.current = null;
      setGhost(null);
      onCarry(false);
    },
  });

  const side = view.viewer;
  const counts = view.cardCounts[side];
  const limited = view.hand.filter((c) => !c.free).length;
  return (
    <section className="hand" aria-label="Рука">
      <header className="hand__head">
        <h2>Рука</h2>
        <p>
          <b className={limited > RULES.handLimit ? 'is-over' : ''}>
            {limited}/{RULES.handLimit}
          </b>
          {limited > RULES.handLimit && ' — лишние уйдут в сброс'}
          <span className="hand__decks">
            {' '}
            · колода {counts.deck} · резерв {counts.reserve}
          </span>
        </p>
      </header>
      {view.hand.length === 0 ? (
        <p className="hand__empty">Карт нет. В начале хода приходят 2 карты.</p>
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
                  style={info.art ? { backgroundImage: `url(${info.art})` } : undefined}
                  onClick={() => !swallow.current && onSelect(selected === card.uid ? null : card.uid)}
                  {...drag(card, info, !!block)}
                  title={block ? `${info.text}\n\n${block}` : info.text}
                  aria-pressed={selected === card.uid}
                >
                  <span className="hcard__cost">{cost}</span>
                  {!info.art && <span className="hcard__type">{info.sub}</span>}
                  <span className="hcard__title">{info.title}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {ghost && (
        <span
          className={`hcard hcard--ghost hcard--${ghost.category}`}
          style={{ left: ghost.x, top: ghost.y, ...(ghost.art ? { backgroundImage: `url(${ghost.art})` } : {}) }}
          aria-hidden="true"
        >
          <span className="hcard__title">{ghost.title}</span>
        </span>
      )}
    </section>
  );
}
