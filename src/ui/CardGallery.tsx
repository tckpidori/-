import { UnitCard } from './UnitCard';

/** Проба стиля карточек: одна и та же рота свежей и в бою. */
export function CardGallery() {
  return (
    <div className="gallery">
      <section className="gallery__group">
        <div className="gallery__head">
          <h2>Средние танки</h2>
          <p>Слева свежая рота, справа та же рота в бою: урон, бонусы и штрафы видны прямо на карте.</p>
        </div>
        <div className="gallery__cards">
          <UnitCard nation="su" role="mediumtank" />
          <UnitCard nation="su" role="mediumtank" state={{ hp: 1, statuses: ['battered', 'unsupplied'] }} />
          <UnitCard nation="de" role="mediumtank" />
          <UnitCard nation="de" role="mediumtank" state={{ hp: 2, attackMod: 2, defenseMod: 1, statuses: ['revealed'] }} />
        </div>
      </section>
    </div>
  );
}
