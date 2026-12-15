import { CARDS } from '../data/cards';
import { NATIONS } from '../data/nations';
import { PHASE_NAMES, RULES } from '../data/rules';
import { TERRAIN } from '../data/terrain';
import {
  airfieldAt,
  airfieldProblem,
  canAttack,
  cardCost,
  engineerOptions,
  fortPointsUsed,
  noFlying,
  objectiveStatus,
  rebaseTargets,
  fireDamage,
  isSuppressed,
  supportUnits,
  outcomeOf,
  OUTCOME_NAMES,
  SIDE_NAMES,
  timeOf,
  unitDef,
  type EngineerOption,
  type GameState,
} from '../engine/game';
import { coordToKey, distance, keyToCoord, neighbors } from '../engine/map';
import type { FortId } from '../engine/types';
import { previewCombat, type PlayerView, type ViewUnit } from '../engine/vision';
import { UnitCard, type UnitStatus } from './UnitCard';
import { WEATHER_NAMES, WEATHER_NOTES } from '../engine/random';
import { cardInfo } from './Hand';
import { LogBlock } from './Log';
import { art } from './art';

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
  /** Выбранная карта руки и число клеток, куда её можно сыграть. */
  cardUid: string | null;
  cardTargets: number;
  cardBlock: string | null;
  onPlayCard: () => void;
  onDiscardCard: () => void;
  /** Подготовка: выбранный тип укрепления. */
  fortTool: FortId | null;
  onFortTool: (fort: FortId | null) => void;
  onAutoSetup: () => void;
  attackTarget: string | null;
  attackIds: string[];
  fireTarget: string | null;
  fireIds: string[];
  sortieTarget: string | null;
  /** По цели атаки можно и стрелять выбранными батареями. */
  canFireAtAttack: boolean;
  showSupply: boolean;
  error: string | null;
  onToggleUnit: (unit: ViewUnit) => void;
  onToggleAttacker: (unit: ViewUnit) => void;
  onAttack: () => void;
  onCancelAttack: () => void;
  onFire: () => void;
  onSortie: () => void;
  onRebase: (to: string) => void;
  /** Инженерный приказ выбранных сапёров. */
  onEngineer: (unitId: string, option: EngineerOption) => void;
  onSwitchToFire: () => void;
  onToggleSupply: () => void;
  onEndTurn: () => void;
  /** Сейчас решает бот: кнопки хода недоступны. */
  locked?: boolean;
}

export function GamePanel(props: GamePanelProps) {
  const { game, view, tileKey } = props;
  const side = view.active;
  const s = view.sides[side];
  const { day, part } = timeOf(view);
  const o = objectiveStatus(game);
  const setup = view.phase === 'setup' || view.phase === 'prep';
  const endLabel = view.phase === 'setup' ? 'Готово' : view.phase === 'prep' ? 'Начать бой' : 'Завершить ход';

  return (
    <aside className="panel gpanel">
      <div className={`gpanel__turn gpanel__turn--${side}`}>
        <p className="gpanel__time">
          {setup ? (
            'Подготовка к бою'
          ) : (
            <>
              Сутки {day}
              {view.days !== null && ` из ${view.days}`} · {PHASE_NAMES[part].toLowerCase()}
              {part === 2 && ' · атаки −1, обзор 1'}
            </>
          )}
        </p>
        <p className="gpanel__side">
          {view.phase === 'prep' ? 'Артподготовка' : setup ? 'Расставляет' : 'Ходит'} {SIDE_NAMES[side]} <span>({NATIONS[s.nation].name})</span>
        </p>
        <div className="gpanel__res">
          {view.phase === 'setup' ? (
            side === 'defender' && (
              <span title="Очки укреплений">
                <b>{RULES.fortificationPoints - fortPointsUsed(game)}</b> оч. укреплений
              </span>
            )
          ) : view.phase === 'prep' ? (
            <span>каждая батарея — 1 выстрел</span>
          ) : (
            <>
              <span title="Снабжение: тратится на карты">
                <b>{s.supply}</b> ⛽
              </span>
              <span title="Приказы: движение, атака, огонь, вылет">
                <b>{s.orders}</b> приказ.
                {view.flankOrders > 0 && <em className="gpanel__flank"> +{view.flankOrders} с флангов</em>}
              </span>
            </>
          )}
        </div>
        <button className="gpanel__end" onClick={props.onEndTurn} disabled={props.locked}>
          {props.locked ? 'Ход бота…' : endLabel}
        </button>
      </div>

      <div className="gpanel__status">
        <p className={`weather weather--${view.weather}`} title={WEATHER_NOTES[view.weather]}>
          <b>{WEATHER_NAMES[view.weather]}</b>
          <span>{WEATHER_NOTES[view.weather]}</span>
        </p>
        <div className="morale" title="Боевой дух: при 0 сторона проигрывает">
          <span className="morale__label">Боевой дух</span>
          <span className="morale__side morale__side--attacker">
            <b>{view.morale.attacker}</b> Атак.
          </span>
          <span className="morale__bar" aria-hidden="true">
            <i style={{ width: `${(100 * view.morale.attacker) / (view.morale.attacker + view.morale.defender || 1)}%` }} />
          </span>
          <span className="morale__side morale__side--defender">
            Обор. <b>{view.morale.defender}</b>
          </span>
        </div>
        <p className="goal" title="Атакующий побеждает, если в конце раунда держит 3 из 4 клеток города и хотя бы одну высоту">
          Цель Атакующего: город <b className={o.city >= o.cityNeed ? 'is-done' : ''}>{o.city}/4</b> (нужно {o.cityNeed}) · высоты{' '}
          <b className={o.heights >= 1 ? 'is-done' : ''}>{o.heights}/2</b> (нужна 1)
        </p>
      </div>

      {props.error && <p className="gpanel__error">{props.error}</p>}

      {view.phase === 'setup' ? (
        <>
          <SetupBlock {...props} />
          {tileKey && <TileBlock {...props} tileKey={tileKey} />}
        </>
      ) : props.sortieTarget ? (
        <SortieBlock {...props} target={props.sortieTarget} />
      ) : props.fireTarget ? (
        <FireBlock {...props} target={props.fireTarget} />
      ) : props.attackTarget ? (
        <AttackBlock {...props} target={props.attackTarget} />
      ) : (
        <>
          <label className="gpanel__toggle">
            <input type="checkbox" checked={props.showSupply} onChange={props.onToggleSupply} />
            Показать клетки без снабжения
          </label>
          {view.phase === 'prep' && (
            <p className="gpanel__hint gpanel__hint--box">
              Выберите клетку со своими батареями: оранжевым подсвечено всё, куда они достают, — обзор не нужен. Каждая батарея стреляет один раз,
              приказы не тратятся. Затем — «Начать бой».
            </p>
          )}
          {props.cardUid ? (
            <CardBlock {...props} uid={props.cardUid} />
          ) : tileKey ? (
            <TileBlock {...props} tileKey={tileKey} />
          ) : (
            view.phase === 'play' && !props.locked && <Advice {...props} />
          )}
        </>
      )}

      <LogBlock log={view.log} />
    </aside>
  );
}

/** Что делать сейчас и на что обратить внимание — когда ничего не выбрано. */
function Advice({ game, view, unsupplied }: GamePanelProps) {
  const side = view.active;
  const orders = view.sides[side].orders + view.flankOrders;
  const supply = view.sides[side].supply;
  const affordable = view.hand.filter((c) => CARDS[c.cardId].type !== 'reaction' && cardCost(game, side, c) <= supply).length;
  const { day, part } = timeOf(view);
  const o = objectiveStatus(game);

  const main =
    orders > 0
      ? `Нажмите на клетку со своими ротами, чтобы отдать приказ (осталось ${orders}), или выберите карту в руке внизу.`
      : affordable > 0
        ? 'Приказы закончились. Можно ещё сыграть карты из руки за ⛽ — или завершайте ход.'
        : 'Приказы закончились, карт по карману нет — завершайте ход.';

  const tips: string[] = [];
  const cut = [...new Set(view.units.filter((u) => u.side === side && unsupplied.has(u.at)).map((u) => u.at))].sort();
  if (cut.length > 0) {
    tips.push(`Без снабжения: ${cut.join(', ')}. Там −1 к атаке и обороне, а ночью роты теряют по 1 HP — пробейте путь к своим или отходите.`);
  }
  if (part === 2) tips.push('Ночь: атаки −1, обзор 1, авиация не летает. После хода Обороны — ночная фаза.');
  else if (noFlying(view)) tips.push(`${WEATHER_NAMES[view.weather]}: авиация сегодня не летает.`);
  if (side === 'attacker' && part >= 1 && game.capturesToday === 0) {
    tips.push('За эти сутки ещё ни одного захвата: если так и останется, ночью −1 боевого духа («наступление выдыхается»).');
  }
  if (view.days !== null) {
    const left = view.days - day + 1;
    const done = o.city >= o.cityNeed && o.heights >= 1;
    if (left <= 3 && !done) {
      tips.push(
        side === 'attacker'
          ? `Осталось суток: ${left}. Нужно держать ${o.cityNeed} клетки города (сейчас ${o.city}) и высоту (${o.heights}).`
          : `Осталось суток: ${left}. Удержите город — и победа ваша.`,
      );
    }
  }
  if (view.morale[side] <= 8) tips.push(`Боевой дух ${view.morale[side]}: при 0 — поражение. Берегите роты.`);
  if (view.hand.length > RULES.handLimit) tips.push(`В руке больше ${RULES.handLimit} карт — в конце хода старые лишние сбросятся.`);

  return (
    <div className="advice gpanel__hint">
      <p className="advice__main">{main}</p>
      {tips.slice(0, 3).map((t) => (
        <p key={t} className="advice__tip">
          {t}
        </p>
      ))}
    </div>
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
      <span className="urow__thumb" style={{ backgroundImage: `url(${art(`cards/${view.sides[unit.side].nation}_${unit.role}.webp`)})` }} />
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

function isPlane(view: PlayerView, u: ViewUnit): boolean {
  return !!u.role && unitDef(view, { side: u.side, role: u.role }).kind === 'aircraft';
}

function TileBlock(props: GamePanelProps & { tileKey: string }) {
  const { game, view, tileKey, unsupplied, picked, moveCount, attackCount, onToggleUnit, onRebase, onEngineer } = props;
  const { row, col } = keyToCoord(tileKey);
  const tile = view.map.tiles[row * 8 + col];
  const def = TERRAIN[tile.terrain];
  const all = view.units.filter((u) => u.at === tileKey);
  const units = all.filter((u) => !isPlane(view, u));
  const planes = all.filter((u) => isPlane(view, u));
  const af = airfieldAt(game, tileKey);
  const ownAf = af && tile.owner === view.active;
  const problem = ownAf ? airfieldProblem(game, af, view.active) : null;
  const pickedPlanes = picked.filter((id) => planes.some((p) => p.id === id));
  const rebase = pickedPlanes.length > 0 ? [...rebaseTargets(game, pickedPlanes)] : [];
  const isSupplied = !unsupplied.has(tileKey);
  const suppressed = isSuppressed(view, tileKey);
  const single = picked.length === 1 ? units.find((u) => u.id === picked[0]) : undefined;
  const fogged = !view.visible.has(tileKey) && tile.owner !== view.viewer;
  // Сапёры среди выбранных: их инженерные работы (первые готовые).
  const sapper = view.phase === 'play' ? picked.map((id) => ({ id, options: engineerOptions(game, id) })).find((x) => x.options.length > 0) : undefined;

  return (
    <section className="gpanel__tile">
      <div className="panel__head">
        <div className="panel__thumb" style={{ backgroundImage: `url(${art(`tiles/${tile.terrain}.webp`)})` }} aria-hidden="true" />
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
      {af && (
        <div className="gpanel__air">
          <h3>
            {af.kind === 'city' ? 'Городской аэродром' : 'Аэродром'} · самолётов {planes.length}/{af.capacity}
          </h3>
          {ownAf && <p className={problem ? 'gpanel__warn' : 'gpanel__ok'}>{problem ? `Не работает: ${problem}` : 'Работает: можно взлетать и выкладывать самолёты.'}</p>}
          {planes.length > 0 && (
            <ul className="gpanel__units">
              {planes.map((u) => {
                const own = u.side === view.active;
                const note = !own ? 'противник' : u.reloading ? 'на заправке' : u.acted ? 'уже действовал' : noFlying(view) ? 'сейчас не летает' : 'готов к вылету';
                return (
                  <li key={u.id}>
                    <UnitRow view={view} unit={u} picked={picked.includes(u.id)} disabled={!own || u.acted || u.reloading} note={note} onClick={() => onToggleUnit(u)} />
                  </li>
                );
              })}
            </ul>
          )}
          {rebase.length > 0 && (
            <div className="gpanel__rebase">
              {rebase.map((to) => (
                <button key={to} className="btn" onClick={() => onRebase(to)}>
                  Перебазировать на {to} · 1 приказ
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {pickedPlanes.length > 0 && (
        <p className="gpanel__hint">
          Голубые клетки — куда долетят выбранные самолёты. Истребители летят сопровождением вместе с ударными.
        </p>
      )}
      {picked.length > 0 && pickedPlanes.length === 0 && view.phase === 'setup' && (
        <p className="gpanel__hint">Жёлтые клетки — куда можно переставить выбранные роты.</p>
      )}
      {picked.length > 0 && pickedPlanes.length === 0 && view.phase === 'play' && (
        <p className="gpanel__hint">
          {view.sides[view.active].orders === 0
            ? 'Приказы закончились — завершите ход.'
            : moveCount + attackCount > 0
              ? 'Жёлтые клетки — куда можно пойти (1 приказ), красные — кого атаковать, оранжевые — куда достанут батареи.'
              : 'Выбранной группе некуда пойти: снимите часть рот (по клику) или освободите место рядом.'}
        </p>
      )}
      {tile.build && (
        <p className="gpanel__facts">
          Стройка: {tile.build.what === 'pontoon' ? 'понтон' : 'полевой аэродром'} {tile.build.done} из {tile.build.what === 'pontoon' ? RULES.engineer.pontoonSteps : RULES.engineer.fieldAirfieldSteps} · {SIDE_NAMES[tile.build.side]}
        </p>
      )}
      {sapper && (
        <div className="engineer">
          <h3>Инженерные работы · 1 приказ</h3>
          <div className="engineer__list">
            {sapper.options.map((o) => (
              <button key={o.task + o.at} className="btn btn--ghost-dark" onClick={() => onEngineer(sapper.id, o)}>
                {o.label}
              </button>
            ))}
          </div>
          <p className="gpanel__hint">Сапёры работают вместо движения или атаки. Понтон наводят на соседней клетке реки, если к ней не примыкают роты противника. Огонь по стройке сбрасывает её.</p>
        </div>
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
          Огонь · {view.phase === 'prep' ? 'бесплатно' : '1 приказ'}
        </button>
        <button className="btn" onClick={onCancelAttack}>
          Отмена
        </button>
      </div>
    </section>
  );
}

function CardBlock({ game, view, uid, cardTargets, cardBlock, onPlayCard, onDiscardCard }: GamePanelProps & { uid: string }) {
  const side = view.active;
  const card = view.hand.find((c) => c.uid === uid);
  if (!card) return null;
  const def = CARDS[card.cardId];
  const info = cardInfo(view, side, card);
  const cost = cardCost(game, side, card);
  const targeted = def.type === 'unit' || card.cardId === 'smoke' || card.cardId === 'digIn';
  let hint: string;
  if (def.type === 'reaction') hint = 'Реакцию играют в ход противника, когда он атакует вашу клетку: окно появится само.';
  else if (cardBlock) hint = cardBlock;
  else if (def.type === 'unit') {
    hint =
      card.cardId === 'decoy'
        ? 'Макет — только на закрытую местность: лес, деревню, город. Противник видит рубашку.'
        : info.category === 'aircraft'
          ? 'Самолёт — на свой работающий аэродром со свободным местом. В этот ход он не летает.'
          : 'Выберите подсвеченную клетку: тыл, КП, станция или клетка без соседства с противником.';
  } else if (targeted) hint = card.cardId === 'smoke' ? 'Выберите свою клетку с ротами.' : 'Выберите свою клетку с пехотой без окопа.';
  else hint = 'Тактика без цели: действует сразу, приказ не тратит.';

  return (
    <section className="gpanel__cardsel">
      <div className="gpanel__card">
        {def.type === 'unit' ? (
          <UnitCard nation={view.sides[side].nation} role={def.unitId!} width={230} />
        ) : (
          <div className={`tcard tcard--${def.type}`}>
            <span className="hcard__cost">{cost}</span>
            <p className="tcard__type">{def.type === 'tactic' ? 'Тактика' : 'Реакция'}</p>
            <h3>{def.name}</h3>
            <p>{def.text}</p>
          </div>
        )}
      </div>
      <p className="gpanel__facts">
        {card.free ? 'Карта эшелона: бесплатно, после выкладки не уходит в сброс.' : `Цена ${cost} ⛽ · у вас ${view.sides[side].supply} ⛽`}
      </p>
      <p className={cardBlock && def.type !== 'reaction' ? 'gpanel__warn' : 'gpanel__hint'}>
        {hint}
        {targeted && !cardBlock && def.type !== 'reaction' && ` Подходящих клеток: ${cardTargets}.`}
      </p>
      <div className="gpanel__actions">
        {!targeted && def.type === 'tactic' && (
          <button className="btn btn--attack" disabled={!!cardBlock} onClick={onPlayCard}>
            Разыграть · {cost} ⛽
          </button>
        )}
        <button className="btn" onClick={onDiscardCard} title="Сбросить карту, чтобы освободить руку">
          В сброс
        </button>
      </div>
    </section>
  );
}

const FORT_ORDER: FortId[] = ['trench', 'bunker', 'mines', 'obstacle'];
const FORT_NOTES: Record<FortId, string> = {
  trench: '+1 к обороне, −1 урона от огня',
  bunker: '+2 к обороне, −1 урона; снимает только тяжёлый огонь',
  mines: 'скрыты; вошедший юнит −1 HP',
  obstacle: 'технике вход запрещён',
};

function SetupBlock({ game, view, fortTool, onFortTool, onAutoSetup }: GamePanelProps) {
  const side = view.active;
  const left = RULES.fortificationPoints - fortPointsUsed(game);
  return (
    <section className="gpanel__setup">
      <p className="gpanel__hint gpanel__hint--box">
        {side === 'defender'
          ? 'Переставляйте роты: клик по своей клетке выбирает роты, жёлтая клетка — куда их поставить. Укрепления: выберите тип и нажимайте на свои клетки, повторный клик снимает. Атакующий вашей расстановки не видит.'
          : 'Переставляйте роты по своим клеткам: клик по клетке выбирает роты, жёлтая клетка — куда их поставить. Потом будет артподготовка.'}
      </p>
      {side === 'defender' && (
        <div className="forts">
          <h3>
            Укрепления · осталось {left} из {RULES.fortificationPoints}
          </h3>
          <div className="forts__grid">
            {FORT_ORDER.map((f) => (
              <button
                key={f}
                className={`dbtn${fortTool === f ? ' is-active' : ''}`}
                onClick={() => onFortTool(fortTool === f ? null : f)}
                title={FORT_NOTES[f]}
                aria-pressed={fortTool === f}
              >
                <span className="dbtn__cost">{RULES.fortificationCost[f]}</span>
                <span>
                  {FORT_NAMES[f]}
                  <small>{FORT_NOTES[f]}</small>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
      <button className="btn btn--ghost-dark" onClick={onAutoSetup}>
        Авто-расстановка
      </button>
    </section>
  );
}

function SortieBlock({ view, target, picked, onSortie, onCancelAttack }: GamePanelProps & { target: string }) {
  const side = view.active;
  const enemy = side === 'attacker' ? 'defender' : 'attacker';
  const { row, col } = keyToCoord(target);
  const tile = view.map.tiles[row * 8 + col];
  const terrain = TERRAIN[tile.terrain];
  const planes = view.units.filter((u) => picked.includes(u.id));
  const roles = planes.map((p) => unitDef(view, { side, role: p.role! }));
  const escorts = roles.filter((r) => r.airRole === 'fighter').length;
  const tc = keyToCoord(target);
  // Только то, что видно: истребители противника на видимых аэродромах в радиусе и зенитки рядом с целью.
  const enemyFighters = view.units.filter((u) => {
    if (u.side !== enemy || !u.role) return false;
    const d = unitDef(view, { side: enemy, role: u.role });
    return d.airRole === 'fighter' && distance(keyToCoord(u.at), tc) <= (d.radius ?? 0);
  });
  const near = new Set([target, ...neighbors(tc).map(coordToKey)]);
  const flak = view.units.filter((u) => u.side === enemy && u.role && near.has(u.at) && unitDef(view, { side: enemy, role: u.role }).traits?.includes('antiair'));
  const enemies = view.units.filter((u) => u.at === target && u.side === enemy && !isPlane(view, u));
  const cover = terrain.cover + (tile.forts.includes('trench') ? 1 : 0) + (tile.forts.includes('bunker') ? 1 : 0);
  const object = ['airfield', 'bridge', 'command', 'station'].includes(tile.terrain);
  const lines = roles.map((r) => {
    if (r.airRole === 'fighter') return `${r.title}: сопровождение, примет бой с перехватчиками`;
    if (r.airRole === 'recon') return `${r.title}: откроет квадрат 2×2 от ${target} вправо и вверх`;
    if (r.airRole === 'bomber' && object) return `${r.title}: разрушит объект (${terrain.name.toLowerCase()}) + 2 урона ротам`;
    const vehicles = enemies.some((u) => u.role && unitDef(view, { side: enemy, role: u.role }).kind === 'vehicle');
    const dmg = Math.max(1, (r.strike ?? 0) + (r.airRole === 'attack' && vehicles ? 2 : 0) - cover);
    return `${r.title}: ${dmg} урона${r.airRole === 'attack' && vehicles ? ', сначала по технике' : ''}`;
  });

  return (
    <section className="gpanel__attack">
      <h2 className="panel__title">Вылет на {target}</h2>
      <p className="gpanel__facts">
        {terrain.name}
        {cover > 0 && ` · укрытие −${cover}`}
      </p>
      <div className="forecast forecast--air">
        <ul className="forecast__effects forecast__effects--first">
          {lines.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
        <p className="forecast__note">
          {enemyFighters.length > 0
            ? `Видно истребителей противника в радиусе: ${enemyFighters.length}. Сопровождение: ${escorts}.`
            : 'Истребителей противника рядом не видно — но они могут стоять вне обзора.'}
        </p>
        {flak.length > 0 && <p className="forecast__note">Зенитки у цели: {flak.length} — каждая бьёт по 1 каждому ударному самолёту.</p>}
        <p className="forecast__note">После вылета все самолёты уходят на заправку и пропускают свой следующий ход.</p>
      </div>
      <div className="gpanel__actions">
        <button className="btn btn--attack btn--air" onClick={onSortie}>
          Вылет · 1 приказ
        </button>
        <button className="btn" onClick={onCancelAttack}>
          Отмена
        </button>
      </div>
    </section>
  );
}
