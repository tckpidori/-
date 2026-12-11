import type { Tile } from '../engine/types';
import { TERRAIN } from '../data/terrain';
import { coordToKey } from '../engine/map';

const OWNER_NAMES = { attacker: 'Атакующий', defender: 'Оборона' } as const;

export function TilePanel({ tile }: { tile: Tile | null }) {
  return (
    <aside className="panel">
      {tile ? <TileInfo tile={tile} /> : <p className="panel__empty">Нажмите на клетку, чтобы узнать, что она даёт.</p>}
      <Legend />
    </aside>
  );
}

function TileInfo({ tile }: { tile: Tile }) {
  const def = TERRAIN[tile.terrain];
  return (
    <>
      <div className="panel__head">
        <div
          className="panel__thumb"
          style={{ backgroundImage: `url(/art/tiles/${tile.terrain}.webp)` }}
          aria-hidden="true"
        />
        <div>
          <p className="panel__coord">{coordToKey(tile.coord)}</p>
          <h2 className="panel__title">{def.name}</h2>
          <p className={`panel__owner panel__owner--${tile.owner ?? 'none'}`}>
            {tile.owner ? OWNER_NAMES[tile.owner] : 'Ничья'}
            {tile.keyPoint && ', ключевая точка'}
          </p>
        </div>
      </div>
      <p className="panel__note">{def.note}</p>
      <dl className="panel__facts">
        <div>
          <dt>Вместимость</dt>
          <dd>{def.capacity || '—'}</dd>
        </div>
        <div>
          <dt>Оборона</dt>
          <dd>{def.defenseBonus ? `+${def.defenseBonus}` : '0'}</dd>
        </div>
        <div>
          <dt>Укрытие</dt>
          <dd>{def.cover ? `−${def.cover}` : '0'}</dd>
        </div>
        <div>
          <dt>Скрывает</dt>
          <dd>{def.closed ? 'да' : 'нет'}</dd>
        </div>
      </dl>
      {def.income > 0 && <p className="panel__income">+{def.income} снабжения в ход</p>}
    </>
  );
}

function Legend() {
  return (
    <ul className="legend">
      <li>
        <span className="legend__swatch legend__swatch--attacker" />
        Атакующий
      </li>
      <li>
        <span className="legend__swatch legend__swatch--defender" />
        Оборона
      </li>
      <li>
        <span className="legend__objective" />
        Ключевая точка
      </li>
    </ul>
  );
}
