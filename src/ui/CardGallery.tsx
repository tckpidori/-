import { useState } from 'react';
import { NATIONS, ROSTERS, type NationId } from '../data/nations';
import { UNITS } from '../data/units';
import type { UnitDef } from '../engine/types';
import { UnitCard } from './UnitCard';
import { CARDS } from '../data/cards';
import { PlayCard } from './PlayCard';

const GROUPS: { title: string; kinds: UnitDef['kind'][] }[] = [
  { title: 'Пехота', kinds: ['infantry'] },
  { title: 'Орудия', kinds: ['gun'] },
  { title: 'Техника', kinds: ['vehicle', 'decoy'] },
  { title: 'Артиллерия', kinds: ['artillery'] },
  { title: 'Авиация', kinds: ['aircraft'] },
];

/** Колода одной стороны по родам войск и пример роты в бою. */
export function CardGallery() {
  const [nation, setNation] = useState<NationId>('su');
  const roles = Object.keys(ROSTERS[nation]);

  return (
    <div className="gallery">
      <nav className="tabs gallery__nations" aria-label="Сторона">
        {(Object.keys(NATIONS) as NationId[]).map((id) => (
          <button key={id} className={id === nation ? 'is-active' : ''} onClick={() => setNation(id)}>
            {NATIONS[id].name}
          </button>
        ))}
      </nav>

      <section className="gallery__group">
        <div className="gallery__head">
          <h2>В бою</h2>
          <p>Карточка показывает текущее состояние роты: потери, бонусы и штрафы.</p>
        </div>
        <div className="gallery__cards">
          <UnitCard nation={nation} role="mediumtank" />
          <UnitCard nation={nation} role="mediumtank" state={{ hp: 1, statuses: ['battered', 'unsupplied'] }} />
          <UnitCard nation={nation} role="rifle" state={{ hp: 2, defenseMod: 2, statuses: ['moved'] }} />
          <UnitCard nation={nation} role="howitzer" state={{ attackMod: 1, statuses: ['revealed'] }} />
        </div>
      </section>

      {GROUPS.map((group) => {
        const list = roles.filter((role) => group.kinds.includes(UNITS[role].kind));
        if (list.length === 0) return null;
        return (
          <section key={group.title} className="gallery__group">
            <div className="gallery__head">
              <h2>{group.title}</h2>
            </div>
            <div className="gallery__cards">
              {list.map((role) => (
                <UnitCard key={role} nation={nation} role={role} />
              ))}
            </div>
          </section>
        );
      })}

      {(['tactic', 'reaction'] as const).map((type) => (
        <section key={type} className="gallery__group">
          <div className="gallery__head">
            <h2>{type === 'tactic' ? 'Тактики' : 'Ответы на атаку'}</h2>
            <p>
              {type === 'tactic'
                ? 'Играются в свой ход и приказов не тратят.'
                : 'Бесплатны. Выбираются в окне, которое появляется, когда атакуют вашу клетку: там сразу виден точный исход боя.'}
            </p>
          </div>
          <div className="gallery__cards">
            {Object.values(CARDS)
              .filter((c) => c.type === type)
              .map((c) => (
                <PlayCard key={c.id} cardId={c.id} width={250} full />
              ))}
          </div>
        </section>
      ))}
    </div>
  );
}
