import { NATIONS, ROSTERS } from '../data/nations';
import { PHASE_NAMES } from '../data/rules';
import { TERRAIN } from '../data/terrain';
import { deployTargets, SIDE_NAMES, timeOf, unitDef, unitsAt, type GameState, type Unit } from '../engine/game';
import { keyToCoord, tileAt } from '../engine/map';
import { UnitCard, type UnitStatus } from './UnitCard';

export interface GamePanelProps {
  game: GameState;
  tileKey: string | null;
  unsupplied: Set<string>;
  picked: string[];
  moveCount: number;
  deployRole: string | null;
  showSupply: boolean;
  error: string | null;
  onToggleUnit: (unit: Unit) => void;
  onDeployRole: (role: string | null) => void;
  onToggleSupply: () => void;
  onEndTurn: () => void;
}

export function GamePanel(props: GamePanelProps) {
  const { game, tileKey } = props;
  const side = game.active;
  const s = game.sides[side];
  const { day, part } = timeOf(game);

  return (
    <aside className="panel gpanel">
      <div className={`gpanel__turn gpanel__turn--${side}`}>
        <p className="gpanel__time">
          Сутки {day} · {PHASE_NAMES[part].toLowerCase()}
        </p>
        <p className="gpanel__side">
          Ходит {SIDE_NAMES[side]} <span>({NATIONS[s.nation].name})</span>
        </p>
        <div className="gpanel__res">
          <span title="Снабжение: тратится на выкладку юнитов">
            <b>{s.supply}</b> ⛽
          </span>
          <span title="Приказы: движение, атака, огонь">
            <b>{s.orders}</b> приказ.
          </span>
        </div>
        <button className="gpanel__end" onClick={props.onEndTurn}>
          Завершить ход
        </button>
      </div>

      {props.error && <p className="gpanel__error">{props.error}</p>}

      <label className="gpanel__toggle">
        <input type="checkbox" checked={props.showSupply} onChange={props.onToggleSupply} />
        Показать клетки без снабжения
      </label>

      {tileKey ? <TileBlock {...props} tileKey={tileKey} /> : <p className="panel__empty">Нажмите на клетку со своими ротами, чтобы отдать приказ.</p>}

      <DeployBlock {...props} />

      <ol className="gpanel__log" reversed>
        {game.log
          .slice(-6)
          .reverse()
          .map((line, i) => (
            <li key={game.log.length - i}>{line}</li>
          ))}
      </ol>
    </aside>
  );
}

function statusesOf(unit: Unit, supplied: boolean): UnitStatus[] {
  const out: UnitStatus[] = [];
  if (unit.battered) out.push('battered');
  if (!supplied) out.push('unsupplied');
  if (unit.moved) out.push('moved');
  return out;
}

function TileBlock({ game, tileKey, unsupplied, picked, moveCount, onToggleUnit }: GamePanelProps & { tileKey: string }) {
  const tile = tileAt(game.map, keyToCoord(tileKey));
  const def = TERRAIN[tile.terrain];
  const units = unitsAt(game, tileKey);
  const isSupplied = !unsupplied.has(tileKey);
  const single = picked.length === 1 ? units.find((u) => u.id === picked[0]) : undefined;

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
        Вместимость {units.length}/{def.capacity} · оборона {def.defenseBonus ? `+${def.defenseBonus}` : '0'}
        {def.income > 0 && ` · +${def.income} ⛽`}
      </p>

      {units.length > 0 && (
        <ul className="gpanel__units">
          {units.map((u) => {
            const ud = unitDef(game, u);
            const own = u.side === game.active;
            const isPicked = picked.includes(u.id);
            return (
              <li key={u.id}>
                <button
                  className={`urow urow--${u.side}${isPicked ? ' is-picked' : ''}`}
                  disabled={!own || u.acted}
                  onClick={() => onToggleUnit(u)}
                >
                  <span
                    className="urow__thumb"
                    style={{ backgroundImage: `url(/art/cards/${game.sides[u.side].nation}_${u.role}.webp)` }}
                  />
                  <span className="urow__name">
                    {ud.title}
                    <small>{u.acted ? 'уже действовал' : own ? `ход ${ud.move}` : 'противник'}</small>
                  </span>
                  <span className="urow__hp">
                    {u.hp}/{ud.hp}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {picked.length > 0 && (
        <p className="gpanel__hint">
          {game.sides[game.active].orders === 0
            ? 'Приказы закончились — завершите ход.'
            : moveCount > 0
              ? 'Подсвеченные клетки — куда может пойти выбранная группа (1 приказ). Группа идёт по самому медленному.'
              : 'Выбранной группе некуда пойти: снимите часть рот (по клику) или освободите место рядом.'}
        </p>
      )}
      {single && (
        <div className="gpanel__card">
          <UnitCard
            nation={game.sides[single.side].nation}
            role={single.role}
            width={230}
            state={{ hp: single.hp, statuses: statusesOf(single, isSupplied) }}
          />
        </div>
      )}
    </section>
  );
}

function DeployBlock({ game, deployRole, onDeployRole }: GamePanelProps) {
  const side = game.active;
  const nation = game.sides[side].nation;
  const roles = Object.keys(ROSTERS[nation]).filter((role) => unitDef(game, { side, role }).kind !== 'aircraft');
  return (
    <section className="gpanel__deploy">
      <h3>Резерв</h3>
      <div className="gpanel__deploy-grid">
        {roles.map((role) => {
          const def = unitDef(game, { side, role });
          const affordable = game.sides[side].supply >= def.cost && deployTargets(game, side, role).size > 0;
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
      {deployRole && <p className="gpanel__hint">Выберите подсвеченную клетку: тыл, КП, станция или клетка без соседства с противником.</p>}
    </section>
  );
}
