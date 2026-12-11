import { useState, type ReactNode } from 'react';
import type { CardDef, UnitDef } from '../engine/types';
import { UNITS, UNIT_KIND_NAMES } from '../data/units';
import {
  IconAttack,
  IconDefense,
  IconFire,
  IconHp,
  IconMove,
  IconRange,
  IconStrike,
  IconSupply,
  IconSupport,
} from './icons';
import './card.css';

const WHEN = {
  tactic: 'В свой ход',
  reaction: 'В ход противника, когда он атакует',
} as const;

interface Stat {
  icon: ReactNode;
  label: string;
  value: number | string;
}

function statsFor(u: UnitDef): Stat[] {
  const dash = '—';
  switch (u.kind) {
    case 'artillery':
      return [
        { icon: <IconFire />, label: 'огонь', value: u.fire ?? dash },
        { icon: <IconRange />, label: 'дальность', value: u.range ?? dash },
        { icon: <IconSupport />, label: 'поддержка', value: u.support ? `+${u.support}` : dash },
        { icon: <IconDefense />, label: 'оборона', value: u.defense },
        { icon: <IconHp />, label: 'сила', value: u.hp },
      ];
    case 'aircraft':
      return [
        { icon: <IconStrike />, label: 'удар', value: u.strike ?? dash },
        { icon: <IconRange />, label: 'радиус', value: u.radius ?? dash },
        { icon: <IconHp />, label: 'сила', value: u.hp },
      ];
    default:
      return [
        { icon: <IconAttack />, label: 'атака', value: u.attack ?? dash },
        { icon: <IconDefense />, label: 'оборона', value: u.defense },
        { icon: <IconHp />, label: 'сила', value: u.hp },
        { icon: <IconMove />, label: 'ход', value: u.move },
      ];
  }
}

export interface CardProps {
  card: CardDef;
  /** Подпись внизу: сколько копий в колодах. */
  count?: string;
  width?: number;
}

export function Card({ card, count, width = 230 }: CardProps) {
  const unit = card.unitId ? UNITS[card.unitId] : undefined;
  const category = unit ? unit.kind : card.type;
  const kindName = unit ? UNIT_KIND_NAMES[unit.kind] : card.type === 'tactic' ? 'тактика' : 'реакция';
  const [artFailed, setArtFailed] = useState(false);
  const style = { '--card-w': `${width}px` } as React.CSSProperties;

  return (
    <article className="card" data-cat={category} style={style} aria-label={card.name}>
      <div className="card__art">
        {!artFailed && (
          <img src={`/art/cards/${card.id}.webp`} alt="" loading="lazy" draggable={false} onError={() => setArtFailed(true)} />
        )}
      </div>

      <div className="card__cost" title={`Стоимость: ${card.cost} снабжения`}>
        <span className="card__cost-num">{card.cost}</span>
        <IconSupply className="card__cost-icon" />
      </div>

      <div className="card__banner">
        <h3 className="card__name">{card.name}</h3>
        <span className="card__kind">{kindName}</span>
      </div>

      <div className="card__body">
        {unit ? (
          <ul className="card__stats" data-count={statsFor(unit).length}>
            {statsFor(unit).map((s) => (
              <li key={s.label} title={s.label}>
                <span className="card__stat-icon">{s.icon}</span>
                <span className="card__stat-value">{s.value}</span>
                <span className="card__stat-label">{s.label}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="card__when">{WHEN[card.type as 'tactic' | 'reaction']}</p>
        )}
        <p className="card__text">{card.text}</p>
        {count && <footer className="card__foot">{count}</footer>}
      </div>
    </article>
  );
}

export function CardBack({ width = 230 }: { width?: number }) {
  const style = { '--card-w': `${width}px` } as React.CSSProperties;
  return (
    <div className="card card--back" style={style} aria-label="Рубашка карты">
      <div className="card-back__inner">
        <span className="card-back__title">Линия фронта</span>
      </div>
    </div>
  );
}
