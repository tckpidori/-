import { CARD_LIST, MAIN_DECK, RESERVE_DECK } from '../data/cards';
import { UNITS } from '../data/units';
import type { CardDef, UnitKind } from '../engine/types';
import { Card, CardBack } from './Card';

function countLabel(id: string): string {
  const parts: string[] = [];
  if (MAIN_DECK[id]) parts.push(`колода: ${MAIN_DECK[id]}`);
  if (RESERVE_DECK[id]) parts.push(`резерв: ${RESERVE_DECK[id]}`);
  const s = parts.join(', ');
  return s ? s[0].toUpperCase() + s.slice(1) : 'Только в эшелонах';
}

const GROUPS: { title: string; kinds?: UnitKind[]; type?: CardDef['type']; note: string }[] = [
  { title: 'Пехота и орудия', kinds: ['infantry', 'gun', 'decoy'], note: 'Держат и берут клетки. Орудия сами не атакуют.' },
  { title: 'Техника', kinds: ['vehicle'], note: 'Сильна в поле, вязнет в лесу и городе.' },
  { title: 'Артиллерия', kinds: ['artillery'], note: 'Бьёт через клетки. В ход, когда двигалась, не стреляет.' },
  { title: 'Авиация', kinds: ['aircraft'], note: 'Стоит на аэродроме, после вылета пропускает ход.' },
  { title: 'Тактики', type: 'tactic', note: 'Играются в свой ход и не тратят приказ.' },
  { title: 'Реакции', type: 'reaction', note: 'Играются в ход противника, в ответ на атаку.' },
];

export function CardGallery() {
  return (
    <div className="gallery">
      {GROUPS.map((g) => {
        const cards = CARD_LIST.filter((c) =>
          g.type ? c.type === g.type : c.unitId && g.kinds?.includes(UNITS[c.unitId].kind),
        );
        return (
          <section key={g.title} className="gallery__group">
            <div className="gallery__head">
              <h2>{g.title}</h2>
              <p>{g.note}</p>
            </div>
            <div className="gallery__cards">
              {cards.map((c) => (
                <Card key={c.id} card={c} count={countLabel(c.id)} />
              ))}
            </div>
          </section>
        );
      })}
      <section className="gallery__group">
        <div className="gallery__head">
          <h2>Рубашка</h2>
          <p>Так выглядят скрытые юниты противника на закрытой местности.</p>
        </div>
        <div className="gallery__cards">
          <CardBack />
        </div>
      </section>
    </div>
  );
}
