import { useState, type ReactNode } from 'react';
import { commandedUnit, type CommandTrait } from '../data/commanders';
import { NATIONS, type NationId } from '../data/nations';
import { IconAttack, IconDefense, IconFire, IconMove, IconRange, IconStrike, IconSupport } from './icons';
import './unit-card.css';
import { art } from './art';

export type UnitStatus = 'battered' | 'unsupplied' | 'revealed' | 'moved';

const STATUS_NAMES: Record<UnitStatus, string> = {
  battered: 'Потрёпан',
  unsupplied: 'Без снабжения',
  revealed: 'Вскрыт',
  moved: 'Двигался',
};

/** Состояние роты в бою — карточка показывает его поверх базовых характеристик. */
export interface UnitCardState {
  hp?: number;
  attackMod?: number;
  defenseMod?: number;
  statuses?: UnitStatus[];
}

interface StatProps {
  kind: string;
  icon: ReactNode;
  label: string;
  base: number | null | undefined;
  mod?: number;
  prefix?: string;
}

function Stat({ kind, icon, label, base, mod = 0, prefix = '' }: StatProps) {
  if (base === null || base === undefined) {
    return (
      <div className={`ucard__stat ucard__stat--${kind} is-empty`} title={`${label}: нет`}>
        <span className="ucard__stat-icon">{icon}</span>
        <span className="ucard__stat-num">—</span>
        <span className="ucard__stat-label">{label}</span>
      </div>
    );
  }
  const value = Math.max(0, base + mod);
  const trend = mod > 0 ? 'up' : mod < 0 ? 'down' : '';
  return (
    <div className={`ucard__stat ucard__stat--${kind} ${trend}`} title={mod ? `${label}: ${base} ${mod > 0 ? '+' : '−'} ${Math.abs(mod)}` : label}>
      <span className="ucard__stat-icon">{icon}</span>
      <span className="ucard__stat-num">
        {prefix}
        {value}
      </span>
      <span className="ucard__stat-label">{label}</span>
    </div>
  );
}

export interface UnitCardProps {
  nation: NationId;
  commander?: CommandTrait;
  role: string;
  state?: UnitCardState;
  /** Ширина в пикселях; null — её задаёт место, где лежит карточка (--card-w). */
  width?: number | null;
}

export function UnitCard({ nation, commander, role, state = {}, width = 250 }: UnitCardProps) {
  const u = commandedUnit({ nation, commander }, role);
  const [artFailed, setArtFailed] = useState(false);
  const hp = state.hp ?? u.hp;
  const style = (width === null ? {} : { '--card-w': `${width}px` }) as React.CSSProperties;

  // Штрафы от статусов показываем прямо в цифрах
  const statuses = state.statuses ?? [];
  const statusAttack = (statuses.includes('battered') ? -1 : 0) + (statuses.includes('unsupplied') ? -1 : 0);
  const attackMod = (state.attackMod ?? 0) + statusAttack;
  const defenseMod = state.defenseMod ?? 0;

  let stats: ReactNode;
  if (u.kind === 'artillery') {
    stats = (
      <>
        <Stat kind="attack" icon={<IconFire />} label="огонь" base={u.fire} mod={attackMod} />
        <Stat kind="range" icon={<IconRange />} label="дальность" base={u.range} />
        <Stat kind="support" icon={<IconSupport />} label="поддержка" base={u.support || null} prefix="+" />
        <Stat kind="defense" icon={<IconDefense />} label="оборона" base={u.defense} mod={defenseMod} />
      </>
    );
  } else if (u.kind === 'aircraft') {
    stats = (
      <>
        <Stat kind="attack" icon={<IconStrike />} label="удар" base={u.strike} mod={attackMod} />
        <Stat kind="range" icon={<IconRange />} label="радиус" base={u.radius} />
      </>
    );
  } else {
    stats = (
      <>
        <Stat kind="attack" icon={<IconAttack />} label="атака" base={u.attack} mod={attackMod} />
        <Stat kind="defense" icon={<IconDefense />} label="оборона" base={u.defense} mod={defenseMod} />
        <Stat kind="move" icon={<IconMove />} label="ход" base={u.move} />
      </>
    );
  }

  return (
    <article
      className={`ucard ucard--${nation}${hp <= 0 ? ' is-destroyed' : ''}`}
      style={style}
      aria-label={`${u.title}, ${u.subtitle}`}
    >
      <div className="ucard__art">
        {!artFailed && (
          <img src={art(`cards/${nation}_${role}.webp`)} alt="" draggable={false} onError={() => setArtFailed(true)} />
        )}
      </div>
      <div className="ucard__shade" />

      <header className="ucard__head">
        <span className="ucard__cost" title={`Стоимость: ${u.cost} снабжения`}>
          {u.cost}
        </span>
        <div className="ucard__titles">
          <h3 className="ucard__title">{u.title}</h3>
          <p className="ucard__subtitle">{u.subtitle}</p>
        </div>
        <span className="ucard__nation">{NATIONS[nation].name}</span>
      </header>

      <footer className="ucard__foot">
        {statuses.length > 0 && (
          <ul className="ucard__statuses">
            {statuses.map((s) => (
              <li key={s} className={`ucard__status ucard__status--${s}`}>
                {STATUS_NAMES[s]}
              </li>
            ))}
          </ul>
        )}
        <div className="ucard__stats">{stats}</div>
        <div className="ucard__hp" title={`Сила: ${hp} из ${u.hp}`}>
          <span className="ucard__hp-label">сила</span>
          {Array.from({ length: u.hp }, (_, i) => (
            <span key={i} className={`ucard__pip${i < hp ? ' is-full' : ''}`} />
          ))}
        </div>
        <p className="ucard__text">{u.text}</p>
      </footer>
    </article>
  );
}
