import { NATIONS, ROSTERS } from '../data/nations';
import { PHASE_NAMES } from '../data/rules';
import { TERRAIN } from '../data/terrain';
import {
  canAttack,
  deployTargets,
  fireDamage,
  isSuppressed,
  supportUnits,
  outcomeOf,
  OUTCOME_NAMES,
  SIDE_NAMES,
  timeOf,
  unitDef,
  type GameState,
} from '../engine/game';
import { keyToCoord, neighbors, coordToKey } from '../engine/map';
import type { FortId } from '../engine/types';
import { previewCombat, type PlayerView, type ViewUnit } from '../engine/vision';
import { UnitCard, type UnitStatus } from './UnitCard';

export const FORT_NAMES: Record<FortId, string> = {
  trench: 'Окоп',
  bunker: 'ДОТ',
  mines: 'Мины',
  obstacle: 'Заграждение',
};

export interface GamePanelProps {
  game: GameState;
  view: PlayerView;
  tileKey: string | null;
  unsupplied: Set<string>;
  picked: string[];
  moveCount: number;
  attackCount: number;
  deployRole: string | null;
  attackTarget: string | null;
  attackIds: string[];
  fireTarget: string | null;
  fireIds: string[];
  /** По цели атаки можно и стрелять выбранными батареями. */
  canFireAtAttack: boolean;
  showSupply: boolean;
  error: string | null;
  onToggleUnit: (unit: ViewUnit) => void;
  onToggleAttacker: (unit: ViewUnit) => void;
  onAttack: () => void;
  onCancelAttack: () => void;
  onFire: () => void;
  onSwitchToFire: () => void;
  onDeployRole: (role: string | null) => void;
  onToggleSupply: () => void;
  onEndTurn: () => void;
}

export function GamePanel(props: GamePanelProps) {
  const { view, tileKey } = props;
  const side = view.active;
  const s = view.sides[side];
  const { day, part } = timeOf(view);

  return (
    <aside className="panel gpanel">
      <div className={`gpanel__turn gpanel__turn--${side}`}>
        <p className="gpanel__time">
          Сутки {day} · {PHASE_NAMES[part].toLowerCase()}
          {part === 2 && ' · атаки −1, обзор 1'}
        </p>
        <p className="gpanel__side">
          Ходит {SIDE_NAMES[side]} <span>({NATIONS[s.nation].name})</span>
        </p>
        <div className="gpanel__res">
          <span title="Снабжение: тратится на выкладку юнитов">
            <b>{s.supply}</b> ⛽
          </span>
          <span title="Приказы: движение, атака">
            <b>{s.orders}</b> приказ.
          </span>
        </div>
        <button className="gpanel__end" onClick={props.onEndTurn}>
          Завершить ход
        </button>
      </div>

      {props.error && <p className="gpanel__error">{props.error}</p>}

      {props.fireTarget ? (
        <FireBlock {...props} target={props.fireTarget} />
      ) : props.attackTarget ? (
        <AttackBlock {...props} target={props.attackTarget} />
      ) : (
        <>
          <label className="gpanel__toggle">
            <input type="checkbox" checked={props.showSupply} onChange={props.onToggleSupply} />
            Показать клетки без снабжения
          </label>
          {tileKey ? (
            <TileBlock {...props} tileKey={tileKey} />
          ) : (
            <p className="panel__empty">Нажмите на клетку со своими ротами, чтобы отдать приказ.</p>
          )}
          <DeployBlock {...props} />
        </>
      )}

      <ol className="gpanel__log">
        {view.log
          .slice(-7)
          .reverse()
          .map((e, i) => (
            <li key={view.log.length - i}>{e.text}</li>
          ))}
      </ol>
    </aside>
  );
}

function statusesOf(unit: ViewUnit, supplied: boolean): UnitStatus[] {
  const out: UnitStatus[] = [];
  if (unit.battered) out.push('battered');
  if (!supplied) out.push('unsupplied');
  if (unit.revealed) out.push('revealed');
  if (unit.moved) out.push('moved');
  return out;
}

function UnitRow({
  view,
  unit,
  picked,
  disabled,
  note,
  onClick,
}: {
  view: PlayerView;
  unit: ViewUnit;
  picked: boolean;
  disabled: boolean;
  note: string;
  onClick: () => void;
}) {
  if (!unit.role) {
    return (
      <button className={`urow urow--${unit.side}`} disabled>
        <span className="urow__thumb urow__thumb--back" />
        <span className="urow__name">
          Неизвестная рота
          <small>скрыта местностью</small>
        </span>
      </button>
    );
  }
  const def = unitDef(view, { side: unit.side, role: unit.role });
  return (
    <button className={`urow urow--${unit.side}${picked ? ' is-picked' : ''}`} disabled={disabled} onClick={onClick}>
      <span className="urow__thumb" style={{ backgroundImage: `url(/art/cards/${view.sides[unit.side].nation}_${unit.role}.webp)` }} />
      <span className="urow__name">
        {def.title}
        <small>{note}</small>
      </span>
      <span className="urow__hp">
        {unit.hp}/{def.hp}
      </span>
    </button>
  );
}

function TileBlock({ view, tileKey, unsupplied, picked, moveCount, attackCount, onToggleUnit }: GamePanelProps & { tileKey: string }) {
  const { row, col } = keyToCoord(tileKey);
  const tile = view.map.tiles[row * 8 + col];
  const def = TERRAIN[tile.terrain];
  const units = view.units.filter((u) => u.at === tileKey);
  const isSupplied = !unsupplied.has(tileKey);
  const suppressed = isSuppressed(view, tileKey);
  const single = picked.length === 1 ? units.find((u) => u.id === picked[0]) : undefined;
  const fogged = !view.visible.has(tileKey) && tile.owner !== view.viewer;

  return (
    <section className="gpanel__tile">
      <div className="panel__head">
        <div className="panel__thumb" style={{ backgroundImage: `url(/art/tiles/${tile.terrain}.webp)` }} aria-hidden="true" />
        <div>
          <p className="panel__coord">{tileKey}</p>
          <h2 className="panel__title">{def.name}</h2>
          <p className={`panel__owner panel__owner--${tile.owner ?? 'none'}`}>
            {tile.owner ? SIDE_NAMES[tile.owner] : 'Ничья'}
            {tile.owner && !isSupplied && ' · без снабжения'}
          </p>
        </div>
      </div>
      <p className="gpanel__facts">
        Вместимость {def.capacity} · оборона {def.defenseBonus ? `+${def.defenseBonus}` : '0'}
        {def.closed && ' · скрывает роты'}
        {def.income > 0 && ` · +${def.income} ⛽`}
      </p>
      {tile.forts.length > 0 && <p className="gpanel__forts">{tile.forts.map((f) => FORT_NAMES[f]).join(' · ')}</p>}
      {suppressed && <p className="gpanel__warn">Клетка подавлена: роты на ней в этот ход не действуют.</p>}
      {fogged && <p className="gpanel__warn gpanel__warn--fog">Вне обзора: что здесь стоит, неизвестно.</p>}

      {units.length > 0 && (
        <ul className="gpanel__units">
          {units.map((u) => {
            const own = u.side === view.active;
            const ud = u.role ? unitDef(view, { side: u.side, role: u.role }) : null;
            const note = !own ? 'противник' + (u.revealed ? ' · вскрыт' : '') : u.acted ? 'уже действовал' : `ход ${ud?.move}` + (u.battered ? ' · потрёпан' : '');
            return (
              <li key={u.id}>
                <UnitRow view={view} unit={u} picked={picked.includes(u.id)} disabled={!own || u.acted || suppressed} note={note} onClick={() => onToggleUnit(u)} />
              </li>
            );
          })}
        </ul>
      )}
      {picked.length > 0 && (
        <p className="gpanel__hint">
          {view.sides[view.active].orders === 0
            ? 'Приказы закончились — завершите ход.'
            : moveCount + attackCount > 0
              ? 'Жёлтые клетки — куда можно пойти (1 приказ), красные — кого атаковать, оранжевые — куда достанут батареи.'
              : 'Выбранной группе некуда пойти: снимите часть рот (по клику) или освободите место рядом.'}
        </p>
      )}
      {single?.role && (
        <div className="gpanel__card">
          <UnitCard
            nation={view.sides[single.side].nation}
            role={single.role}
            width={230}
            state={{ hp: single.hp ?? undefined, statuses: statusesOf(single, isSupplied) }}
          />
        </div>
      )}
    </section>
  );
}

function AttackBlock({
  game,
  view,
  target,
  attackIds,
  canFireAtAttack,
  onToggleAttacker,
  onAttack,
  onCancelAttack,
  onSwitchToFire,
}: GamePanelProps & { target: string }) {
  const side = view.active;
  const adj = new Set(neighbors(keyToCoord(target)).map(coordToKey));
  const candidates = view.units.filter(
    (u) => u.side === side && u.role && adj.has(u.at) && !u.acted && !isSuppressed(view, u.at) && canAttack(game, { side, role: u.role }),
  );
  const defenders = view.units.filter((u) => u.at === target && u.side !== side);
  const support = supportUnits(game, side, target);
  const ownSupport = support.reduce((sum, b) => sum + (unitDef(game, b).support ?? 0), 0);
  const p = attackIds.length > 0 ? previewCombat(view, attackIds, target, ownSupport) : null;
  const sources = new Set(candidates.filter((u) => attackIds.includes(u.id)).map((u) => u.at)).size;
  const best = p ? outcomeOf(p.attack - p.defenseMin) : null;
  const worst = p ? outcomeOf(p.attack - p.defenseMax) : null;
  const { row, col } = keyToCoord(target);
  const tile = view.map.tiles[row * 8 + col];

  return (
    <section className="gpanel__attack">
      <h2 className="panel__title">Атака на {target}</h2>
      <p className="gpanel__facts">
        {TERRAIN[tile.terrain].name}
        {tile.forts.length > 0 && ` · ${tile.forts.map((f) => FORT_NAMES[f]).join(', ')}`}
      </p>

      <h3>Защитники</h3>
      <ul className="gpanel__units">
        {defenders.map((u) => (
          <li key={u.id}>
            <UnitRow view={view} unit={u} picked={false} disabled note={u.revealed ? 'вскрыт' : 'противник'} onClick={() => {}} />
          </li>
        ))}
      </ul>

      <h3>Кто атакует</h3>
      <ul className="gpanel__units">
        {candidates.map((u) => (
          <li key={u.id}>
            <UnitRow view={view} unit={u} picked={attackIds.includes(u.id)} disabled={false} note={`с ${u.at}` + (u.battered ? ' · потрёпан' : '')} onClick={() => onToggleAttacker(u)} />
          </li>
        ))}
      </ul>

      {p && (
        <div className={`forecast forecast--${worst}`}>
          <div className="forecast__nums">
            <span>
              <b>{p.attack}</b> атака
            </span>
            <span className="forecast__vs">против</span>
            <span>
              <b>{p.defenseMin === p.defenseMax ? p.defenseMax : `${p.defenseMin}–${p.defenseMax}`}</b> оборона
            </span>
          </div>
          <p className="forecast__result">
            {best === worst ? OUTCOME_NAMES[best!] : `от «${OUTCOME_NAMES[worst!]}» до «${OUTCOME_NAMES[best!]}»`}
          </p>
          {p.attackSupport > 0 && (
            <p className="forecast__note">
              В атаке поддержка своих батарей: +{p.attackSupport} ({support.map((b) => unitDef(game, b).title).join(', ')}).
            </p>
          )}
          {p.enemySupportMax > 0 && <p className="forecast__note">Видимые батареи противника могут добавить обороне до +{p.enemySupportMax}.</p>}
          {p.unknown > 0 && <p className="forecast__note">Скрытых рот: {p.unknown}. Это может быть и макет, и Pak 40.</p>}
        </div>
      )}

      <div className="gpanel__actions">
        <button className="btn btn--attack" disabled={attackIds.length === 0} onClick={onAttack}>
          Атаковать · {sources} приказ.
        </button>
        <button className="btn" onClick={onCancelAttack}>
          Отмена
        </button>
      </div>
      {canFireAtAttack && (
        <button className="btn btn--link" onClick={onSwitchToFire}>
          Вместо атаки — огонь выбранными батареями
        </button>
      )}
    </section>
  );
}

function FireBlock({ game, view, target, fireIds, onFire, onCancelAttack }: GamePanelProps & { target: string }) {
  const { row, col } = keyToCoord(target);
  const tile = view.map.tiles[row * 8 + col];
  const terrain = TERRAIN[tile.terrain];
  const batteries = game.units.filter((u) => fireIds.includes(u.id));
  const total = batteries.reduce((sum, b) => sum + fireDamage(game, b, tile), 0);
  const heavy = batteries.some((b) => unitDef(game, b).heavy);
  const rocket = batteries.some((b) => unitDef(game, b).rocket);
  const enemies = view.units.filter((u) => u.at === target && u.side !== view.active);
  const effects: string[] = [];
  if (tile.owner) effects.push('клетка подавлена на следующий ход противника');
  if (heavy) {
    if (tile.terrain === 'city') effects.push('город станет руинами (навсегда)');
    if (tile.terrain === 'bridge') effects.push('мост будет взорван');
    if (['command', 'station', 'airfield'].includes(tile.terrain) && !tile.damaged) effects.push(`${terrain.name.toLowerCase()} будет разрушен`);
    const fort = (['bunker', 'trench', 'obstacle'] as FortId[]).find((f) => tile.forts.includes(f));
    if (fort) effects.push(`снимет укрепление: ${FORT_NAMES[fort]}`);
  }
  if (rocket) effects.push('+1 урона соседним клеткам противника; батарея пропустит следующий ход');
  effects.push('батарея будет вскрыта до конца следующего хода противника');

  return (
    <section className="gpanel__attack">
      <h2 className="panel__title">Огонь по {target}</h2>
      <p className="gpanel__facts">
        {terrain.name}
        {terrain.cover > 0 && ` · укрытие −${terrain.cover}`}
        {tile.forts.length > 0 && ` · ${tile.forts.map((f) => FORT_NAMES[f]).join(', ')}`}
      </p>
      <h3>Батареи</h3>
      <ul className="gpanel__units">
        {batteries.map((b) => (
          <li key={b.id}>
            <UnitRow
              view={view}
              unit={view.units.find((v) => v.id === b.id)!}
              picked
              disabled
              note={`огонь ${unitDef(game, b).fire}, дальность ${unitDef(game, b).range}`}
              onClick={() => {}}
            />
          </li>
        ))}
      </ul>
      <div className="forecast forecast--fire">
        <div className="forecast__nums">
          <span>
            <b>{total}</b> урона
          </span>
          <span className="forecast__vs">
            {enemies.length > 0 ? `по ${enemies.length} рот${enemies.length === 1 ? 'е' : 'ам'}, сначала по самой дорогой` : 'на клетке не видно противника'}
          </span>
        </div>
        <ul className="forecast__effects">
          {effects.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      </div>
      <div className="gpanel__actions">
        <button className="btn btn--attack" onClick={onFire}>
          Огонь · 1 приказ
        </button>
        <button className="btn" onClick={onCancelAttack}>
          Отмена
        </button>
      </div>
    </section>
  );
}

function DeployBlock({ game, view, deployRole, onDeployRole }: GamePanelProps) {
  const side = view.active;
  const nation = view.sides[side].nation;
  const roles = Object.keys(ROSTERS[nation]).filter((role) => unitDef(view, { side, role }).kind !== 'aircraft');
  return (
    <section className="gpanel__deploy">
      <h3>Резерв</h3>
      <div className="gpanel__deploy-grid">
        {roles.map((role) => {
          const def = unitDef(view, { side, role });
          const affordable = view.sides[side].supply >= def.cost && deployTargets(game, side, role).size > 0;
          return (
            <button
              key={role}
              className={`dbtn${deployRole === role ? ' is-active' : ''}`}
              disabled={!affordable}
              onClick={() => onDeployRole(deployRole === role ? null : role)}
              title={def.text}
            >
              <span className="dbtn__cost">{def.cost}</span>
              {def.title}
            </button>
          );
        })}
      </div>
      {deployRole && (
        <p className="gpanel__hint">
          {deployRole === 'decoy'
            ? 'Макет ставится только на закрытую местность: лес, деревню, город.'
            : 'Выберите подсвеченную клетку: тыл, КП, станция или клетка без соседства с противником.'}
        </p>
      )}
    </section>
  );
}
