import { CARDS } from '../data/cards';
import { RULES } from '../data/rules';
import { TERRAIN } from '../data/terrain';
import {
  airfieldAt,
  airPenalty,
  interceptors,
  patrolName,
  airfieldProblem,
  airfieldWorks,
  attackAngle,
  enemyOf,
  isAircraft,
  canAttack,
  cardCost,
  engineerOptions,
  fortPointsOf,
  fortPointsUsed,
  objectiveDone,
  objectiveStatus,
  rebaseTargets,
  fireDamage,
  fireTargets,
  isSuppressed,
  supportUnits,
  outcomeOf,
  OUTCOME_NAMES,
  SIDE_NAMES,
  timeOf,
  unitDef,
  STRAFE_DAMAGE,
  TARGETED_TACTICS,
  type Action,
  type EngineerOption,
  type GameState,
  type Patrol,
} from '../engine/game';
import { coordToKey, keyToCoord, neighbors } from '../engine/map';
import type { FortId } from '../engine/types';
import { hiddenRoles, previewCombat, type CombatPreview, type PlayerView, type ViewUnit } from '../engine/vision';
import { WEATHER_NAMES, WEATHER_NOTES } from '../engine/random';
import { cardInfo } from './Hand';
import { LogList } from './Log';
import { art } from './art';
import { IconAttack, IconDefense, IconFire, IconMove, IconRange, IconStrike } from './icons';
import { UnitGlyph } from './UnitGlyph';
import { attackBoosts, cardNow, verdictOf } from './cardPlay';
import { PlayCard } from './PlayCard';
import { UnitCard } from './UnitCard';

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
  /** Открыт журнал или советы вместо приказов. */
  drawer: 'log' | 'advice' | null;
  unsupplied: Set<string>;
  picked: string[];
  moveCount: number;
  attackCount: number;
  /** Выбранная карта руки, число клеток, куда её можно сыграть, и клетка, на которую уже нацелились. */
  cardUid: string | null;
  cardTarget: string | null;
  cardTargets: number;
  cardBlock: string | null;
  onPlayCard: () => void;
  onDiscardCard: () => void;
  /** Ручная расстановка: вернуть выбранные роты на лавку; null — такой расстановки нет. */
  onRecall: (() => void) | null;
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
  onToggleUnit: (unit: ViewUnit) => void;
  onToggleAttacker: (unit: ViewUnit) => void;
  onAttack: () => void;
  onCancelAttack: () => void;
  onFire: () => void;
  onSortie: () => void;
  onRebase: (to: string) => void;
  /** Назначить истребителю линию патруля; onPatrolHover подсвечивает линию на карте. */
  onPatrol: (unitId: string, patrol: Patrol) => void;
  onPatrolHover: (patrol: Patrol | null) => void;
  /** Инженерный приказ выбранных сапёров. */
  onEngineer: (unitId: string, option: EngineerOption) => void;
  onSwitchToFire: () => void;
  /** Усилить выбранную атаку картой или штурмовкой, не закрывая прогноз. */
  onBoost: (action: Action) => void;
  onToggleSupply: () => void;
  /** Снять выбор клетки и рот. */
  onClear: () => void;
  /** Сейчас решает бот: кнопки хода недоступны. */
  locked?: boolean;
}

/** Панель приказов: появляется, только когда есть что показать. */
export function GamePanel(props: GamePanelProps) {
  const { view, tileKey } = props;
  return (
    <section className="gpanel" aria-label="Приказы" data-inset="panel">
      <div className="gpanel__body">
        {props.drawer === 'log' ? (
          <DrawerBlock title="Журнал" onClose={props.onClear}>
            <LogList log={view.log} />
          </DrawerBlock>
        ) : props.drawer === 'advice' ? (
          <DrawerBlock title="Советы на этот ход" onClose={props.onClear}>
            <AdviceList advice={adviceFor(props.game, view, props.unsupplied)} />
          </DrawerBlock>
        ) : view.phase === 'setup' ? (
          <>
            {(!props.onRecall || !tileKey) && <SetupBlock {...props} />}
            {tileKey && <TileBlock {...props} tileKey={tileKey} />}
          </>
        ) : props.sortieTarget ? (
          <SortieBlock {...props} target={props.sortieTarget} />
        ) : props.fireTarget ? (
          <FireBlock {...props} target={props.fireTarget} />
        ) : props.attackTarget ? (
          <AttackBlock {...props} target={props.attackTarget} />
        ) : props.cardUid ? (
          <CardBlock {...props} uid={props.cardUid} />
        ) : (
          tileKey && <TileBlock {...props} tileKey={tileKey} />
        )}
      </div>
    </section>
  );
}

function CloseButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button className="gpanel__close" onClick={onClick} aria-label={label} title={label}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      </svg>
    </button>
  );
}

function DrawerBlock({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <section>
      <div className="tilehead tilehead--sticky">
        <h2 className="tilehead__text">{title}</h2>
        <CloseButton label="Закрыть" onClick={onClose} />
      </div>
      {children}
    </section>
  );
}

function AdviceList({ advice }: { advice: { main: string; tips: string[] } }) {
  return (
    <div className="advice">
      <p className="advice__main">{advice.main}</p>
      {advice.tips.map((t) => (
        <p key={t} className="advice__tip">
          {t}
        </p>
      ))}
    </div>
  );
}

/** Что делать сейчас и на что обратить внимание. */
export function adviceFor(game: GameState, view: PlayerView, unsupplied: Set<string>): { main: string; tips: string[] } {
  const side = view.active;
  const orders = view.sides[side].orders;
  const supply = view.sides[side].supply;
  const affordable = view.hand.filter((c) => CARDS[c.cardId].type !== 'reaction' && cardCost(game, side, c) <= supply).length;
  const { day, part } = timeOf(view);
  const o = objectiveStatus(game);

  const main =
    orders > 0
      ? `Нажмите на роту, потом на цель. Приказов: ${orders}.`
      : affordable > 0
        ? 'Приказы закончились. Можно сыграть карты за ⛽ — или завершить ход.'
        : 'Приказы закончились, карт по карману нет — завершайте ход.';

  const tips: string[] = [];
  const planes = game.units.filter((u) => u.side === side && isAircraft(game, u) && !u.acted && unitDef(game, u).airRole !== 'fighter');
  const bases = [...new Set(planes.map((u) => u.at))].filter((at) => {
    const af = airfieldAt(game, at);
    return af && airfieldWorks(game, af, side);
  });
  if (bases.length > 0) {
    const names = planes.filter((u) => bases.includes(u.at)).map((u) => unitDef(game, u).title);
    tips.push(`Авиация готова: ${names.join(', ')} на ${bases.join(', ')}. Нажмите на аэродром — и на голубую клетку: налёт стоит 1 приказ.`);
  }
  const cut = [...new Set(view.units.filter((u) => u.side === side && unsupplied.has(u.at)).map((u) => u.at))].sort();
  if (cut.length > 0) {
    tips.push(`Без снабжения: ${cut.join(', ')}. Там −1 к атаке и обороне, а ночью роты теряют по 1 HP — пробейте путь к своим или отходите.`);
  }
  const idle = game.units.filter((u) => u.side === side && unitDef(game, u).airRole === 'fighter' && !u.patrol);
  if (idle.length > 0 && view.phase === 'play') {
    tips.push(
      `Истребители без дела: ${idle.map((u) => unitDef(game, u).title).join(', ')}. Нажмите на аэродром и назначьте истребителю ряд или колонну — или отправьте на штурмовку.`,
    );
  } else if (view.phase === 'play' && orders > 1 && game.units.some((u) => u.side === side && !u.acted && unitDef(game, u).airRole === 'fighter')) {
    tips.push('Крепкая оборона? Истребитель подавит клетку перед атакой: её оборона −2, батареи и зенитки молчат.');
  }
  if (part === 2) tips.push('Ночь: атаки −1, обзор 1, авиаудары −1 урона. После хода Обороны — ночная фаза.');
  else if (view.weather === 'rain') tips.push('Дождь: авиаудары −1 урона.');
  if (side === 'attacker' && part >= 1 && game.capturesToday === 0) {
    tips.push('За эти сутки ещё ни одного захвата: если так и останется, ночью −1 боевого духа («наступление выдыхается»).');
  }
  if (view.days !== null) {
    const left = view.days - day + 1;
    const done = objectiveDone(game);
    if (left <= (game.custom ? 1 : 3) && !done) {
      tips.push(
        side === 'attacker'
          ? game.custom
            ? `Последние сутки. Нужно держать ${o.cityNeed} опорных пункта из 3 (сейчас ${o.city}).`
            : `Осталось суток: ${left}. Нужно держать ${o.cityNeed} клетки города (сейчас ${o.city}) и высоту (${o.heights}).`
          : game.custom
            ? 'Последние сутки. Удержите два опорных пункта — и участок ваш.'
            : `Осталось суток: ${left}. Удержите город — и победа ваша.`,
      );
    }
  }
  if (view.morale[side] <= 8) tips.push(`Боевой дух ${view.morale[side]}: при 0 — поражение. Берегите роты.`);
  if (view.hand.length > RULES.handLimit) tips.push(`В руке больше ${RULES.handLimit} карт — в конце хода старые лишние сбросятся.`);

  tips.push(`${WEATHER_NAMES[view.weather]}: ${WEATHER_NOTES[view.weather].replace(/\.$/, '').toLowerCase()}.`);
  return { main, tips };
}

/** Характеристики роты одной строкой: значок и число. */
function UnitNums({ view, unit }: { view: PlayerView; unit: ViewUnit }) {
  const d = unitDef(view, { side: unit.side, role: unit.role! });
  const items: [React.ReactNode, number | null | undefined, string][] =
    d.kind === 'artillery'
      ? [
          [<IconFire />, d.fire, 'огонь'],
          [<IconRange />, d.range, 'дальность'],
          [<IconDefense />, d.defense, 'оборона'],
        ]
      : d.kind === 'aircraft'
        ? [
            [<IconStrike />, d.strike, 'удар'],
            [<IconRange />, d.radius, 'радиус'],
          ]
        : [
            [<IconAttack />, d.attack, 'атака'],
            [<IconDefense />, d.defense, 'оборона'],
            [<IconMove />, d.move, 'ход'],
          ];
  return (
    <span className="unums">
      {items.map(([icon, value, label]) => (
        <span key={label} title={label}>
          {icon}
          {value ?? '—'}
        </span>
      ))}
    </span>
  );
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
        <span className={`urow__token urow__token--${unit.side} urow__token--back`}>?</span>
        <span className="urow__name">
          Неизвестная рота
          <small>скрыта местностью</small>
        </span>
      </button>
    );
  }
  const def = unitDef(view, { side: unit.side, role: unit.role });
  return (
    <button className={`urow urow--${unit.side}${picked ? ' is-picked' : ''}`} disabled={disabled} onClick={onClick} aria-pressed={picked} title={def.text}>
      <span className={`urow__token urow__token--${unit.side}`}>
        <UnitGlyph role={unit.role} />
      </span>
      <span className="urow__name">
        {def.title}
        <small>{note}</small>
      </span>
      <UnitNums view={view} unit={unit} />
      <span className="urow__hp" title="Сила: сколько урона выдержит">
        {unit.hp}/{def.hp}
      </span>
    </button>
  );
}

function isFighterV(view: PlayerView, u: ViewUnit): boolean {
  return !!u.role && unitDef(view, { side: u.side, role: u.role }).airRole === 'fighter';
}

function isPlane(view: PlayerView, u: ViewUnit): boolean {
  return !!u.role && unitDef(view, { side: u.side, role: u.role }).kind === 'aircraft';
}

function TileBlock(props: GamePanelProps & { tileKey: string }) {
  const { game, view, tileKey, unsupplied, picked, moveCount, attackCount, onToggleUnit, onRebase, onPatrol, onPatrolHover, onEngineer, onClear } = props;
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
  const fighter = view.phase === 'play' && pickedPlanes.length === 1 ? planes.find((u) => u.id === pickedPlanes[0] && isFighterV(view, u)) : undefined;
  const pickedStrikers = pickedPlanes.length > 0 && !fighter;
  const recall = view.phase === 'setup' && props.onRecall && picked.length > 0 ? props.onRecall : null;
  const isSupplied = !unsupplied.has(tileKey);
  const suppressed = isSuppressed(view, tileKey);
  const single = picked.length === 1 ? units.find((u) => u.id === picked[0]) : undefined;
  const fogged = !view.visible.has(tileKey) && tile.owner !== view.viewer;
  // Сапёры среди выбранных: их инженерные работы (первые готовые).
  const sapper = view.phase === 'play' ? picked.map((id) => ({ id, options: engineerOptions(game, id) })).find((x) => x.options.length > 0) : undefined;

  return (
    <section className="gpanel__tile">
      <div className="tilehead">
        <span className="tilehead__thumb" style={{ backgroundImage: `url(${art(`tiles/${tile.terrain}.webp`)})` }} aria-hidden="true" />
        <div className="tilehead__text">
          <h2>
            {tileKey} · {def.name}
          </h2>
          <p>
            <span className={`owner owner--${tile.owner ?? 'none'}`}>{tile.owner ? SIDE_NAMES[tile.owner] : 'Ничья'}</span>
            {tile.owner && !isSupplied && ' · без снабжения'} · мест {def.capacity} · оборона {def.defenseBonus ? `+${def.defenseBonus}` : '0'}
            {def.closed && ' · скрывает роты'}
            {def.income > 0 && ` · +${def.income} ⛽`}
          </p>
        </div>
        <button className="gpanel__close" onClick={onClear} aria-label="Снять выбор" title="Снять выбор">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
        </button>
      </div>
      {tile.forts.length > 0 && <p className="gpanel__forts">{tile.forts.map((f) => FORT_NAMES[f]).join(' · ')}</p>}
      {suppressed && <p className="gpanel__warn">Клетка подавлена огнём: оборона −2, атака отсюда −1 на роту, батареи и сапёры не работают.</p>}
      {fogged && <p className="gpanel__warn gpanel__warn--fog">Вне обзора: что здесь стоит, неизвестно.</p>}

      {units.length > 0 && (
        <ul className="gpanel__units">
          {units.map((u) => {
            const own = u.side === view.active;
            const ud = u.role ? unitDef(view, { side: u.side, role: u.role }) : null;
            const note = !own
              ? 'противник' + (u.revealed ? ' · вскрыт' : '')
              : u.acted
                ? 'уже действовал'
                : `ход ${ud?.move}` + (u.battered ? ' · потрёпан' : '');
            return (
              <li key={u.id}>
                <UnitRow
                  view={view}
                  unit={u}
                  picked={picked.includes(u.id)}
                  disabled={!own || u.acted || suppressed}
                  note={note}
                  onClick={() => onToggleUnit(u)}
                />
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
          {/* Выбран истребитель — вместо состояния аэродрома сразу видно, что им можно сделать: на телефоне ниже списка это не прочитать. */}
          {fighter && !problem ? (
            <p className="gpanel__do gpanel__do--air">
              <b>Штурмовка · 1 приказ.</b> Нажмите на голубую клетку: оборона там −{RULES.combat.suppressed}, батареи и зенитки замолчат, снято {STRAFE_DAMAGE}{' '}
              прочности. Или выберите линию патруля ниже.
            </p>
          ) : (
            ownAf && (
              <p className={problem ? 'gpanel__warn' : 'gpanel__ok'}>
                {problem ? `Не работает: ${problem}` : 'Работает: можно взлетать и выкладывать самолёты.'}
              </p>
            )
          )}
          {planes.length > 0 && (
            <ul className="gpanel__units">
              {planes.map((u) => {
                const own = u.side === view.active;
                const patrol = isFighterV(view, u) ? (u.away ? 'на штурмовке' : u.patrol ? `патруль: ${patrolName(u.patrol)}` : 'без линии патруля') : null;
                const note = !own
                  ? (patrol ?? 'противник')
                  : patrol
                    ? patrol + (u.acted ? ' · свободен в следующий ход' : '')
                    : u.acted
                      ? 'уже летал в этот ход'
                      : 'готов к вылету';
                return (
                  <li key={u.id}>
                    <UnitRow view={view} unit={u} picked={picked.includes(u.id)} disabled={!own || u.acted} note={note} onClick={() => onToggleUnit(u)} />
                  </li>
                );
              })}
            </ul>
          )}
          {fighter && (
            <div className="patrolpick" onMouseLeave={() => onPatrolHover(null)}>
              {(['row', 'col'] as const).map((axis) => (
                <div key={axis} className="patrolpick__row">
                  <span>{axis === 'row' ? 'Патруль: ряд' : 'или колонна'}</span>
                  {Array.from({ length: 8 }, (_, index) => {
                    const on = fighter.patrol?.axis === axis && fighter.patrol.index === index;
                    return (
                      <button
                        key={index}
                        className={on ? 'is-active' : ''}
                        aria-pressed={on}
                        aria-label={`Патруль: ${patrolName({ axis, index })}`}
                        onMouseEnter={() => onPatrolHover({ axis, index })}
                        onFocus={() => onPatrolHover({ axis, index })}
                        onBlur={() => onPatrolHover(null)}
                        onClick={() => !on && onPatrol(fighter.id, { axis, index })}
                      >
                        {axis === 'row' ? index + 1 : 'ABCDEFGH'[index]}
                      </button>
                    );
                  })}
                </div>
              ))}
              <p className="gpanel__hint">
                <b>Патруль — бесплатно.</b> Над всей линией истребитель перехватывает чужие самолёты и прикрывает ваши налёты. За ход — либо патруль, либо
                штурмовка: улетев, он вернётся на линию к вашему следующему ходу.
              </p>
            </div>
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
      {pickedStrikers && (
        <p className="gpanel__hint">Голубые клетки — куда долетят выбранные самолёты. Нажмите на одну из них: налёт стоит 1 приказ, один вылет за ход.</p>
      )}
      {picked.length > 0 && pickedPlanes.length === 0 && view.phase === 'setup' && (
        <p className="gpanel__hint">Жёлтые клетки — куда можно переставить выбранные роты.</p>
      )}
      {recall && (
        <div className="gpanel__actions">
          <button className="btn" onClick={recall}>
            Убрать с поля{picked.length > 1 ? ` · ${picked.length}` : ''}
          </button>
        </div>
      )}
      {picked.length > 0 && pickedPlanes.length === 0 && view.phase === 'play' && (
        <p className="gpanel__hint">
          {view.sides[view.active].orders === 0
            ? 'Приказы закончились — завершите ход.'
            : moveCount + attackCount > 0
              ? 'Жёлтые клетки — идти, красные — атаковать, оранжевые — обстрелять. Нажмите на клетку или тяните роту пальцем.'
              : 'Выбранной группе некуда пойти: снимите часть рот (по клику) или освободите место рядом.'}
        </p>
      )}
      {tile.build && (
        <p className="gpanel__facts">
          Стройка: {tile.build.what === 'pontoon' ? 'понтон' : 'полевой аэродром'} {tile.build.done} из{' '}
          {tile.build.what === 'pontoon' ? RULES.engineer.pontoonSteps : RULES.engineer.fieldAirfieldSteps} · {SIDE_NAMES[tile.build.side]}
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
          <p className="gpanel__hint">
            Сапёры работают вместо движения или атаки. Понтон наводят на соседней клетке реки, если к ней не примыкают роты противника. Огонь по стройке
            сбрасывает её.
          </p>
        </div>
      )}
      {single?.role && (
        <p className="gpanel__rule">
          <b>{unitDef(view, { side: single.side, role: single.role }).title}.</b> {unitDef(view, { side: single.side, role: single.role }).text}
        </p>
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
  onBoost,
}: GamePanelProps & { target: string }) {
  const side = view.active;
  const adj = new Set(neighbors(keyToCoord(target)).map(coordToKey));
  const candidates = view.units.filter((u) => u.side === side && u.role && adj.has(u.at) && !u.acted && canAttack(game, { side, role: u.role }));
  const defenders = view.units.filter((u) => u.at === target && u.side !== side);
  const support = supportUnits(game, side, target);
  const ownSupport = support.reduce((sum, b) => sum + (unitDef(game, b).support ?? 0), 0);
  const pool = hiddenRoles(game, view);
  const p = attackIds.length > 0 ? previewCombat(view, attackIds, target, ownSupport, pool) : null;
  const sources = new Set(candidates.filter((u) => attackIds.includes(u.id)).map((u) => u.at)).size;
  const best = p ? outcomeOf(p.attack - p.defenseMin) : null;
  const worst = p ? outcomeOf(p.attack - p.defenseMax) : null;
  const { row, col } = keyToCoord(target);
  const tile = view.map.tiles[row * 8 + col];
  // Атака ещё не верная — сразу под прогнозом то, чем её можно усилить.
  const boosts = p && verdictOf(p) !== 'win' ? attackBoosts(game, view, target, p, (v) => previewCombat(v, attackIds, target, ownSupport, pool), sources) : [];

  return (
    <section className="gpanel__attack">
      <h2 className="panel__title">Атака на {target}</h2>
      <p className="gpanel__facts">
        {TERRAIN[tile.terrain].name}
        {tile.forts.length > 0 && ` · ${tile.forts.map((f) => FORT_NAMES[f]).join(', ')}`}
      </p>

      {p && (
        <AttackForecast
          game={game}
          view={view}
          target={target}
          p={p}
          best={best!}
          worst={worst!}
          support={support.map((b) => unitDef(game, b).title)}
          picked={candidates.filter((u) => attackIds.includes(u.id))}
          spare={candidates.filter((u) => !attackIds.includes(u.id))}
        />
      )}

      {boosts.length > 0 && (
        <div className="boosts">
          <h3>Усилить атаку</h3>
          {boosts.map((b) => (
            <button key={b.key} type="button" className={`boost boost--${b.verdict}`} onClick={() => onBoost(b.action)}>
              <span className="boost__art" style={{ backgroundImage: `url(${b.art})` }} aria-hidden="true" />
              <span className="boost__text">
                <b>{b.title}</b>
                <small>{b.gain}</small>
              </span>
              <span className="boost__price">{b.price}</span>
              <span className={`boost__mark boost__mark--${b.verdict}`} title={VERDICT_TEXT[b.verdict]}>
                {VERDICT_SIGN[b.verdict]}
              </span>
            </button>
          ))}
        </div>
      )}

      <h3>Кто атакует</h3>
      <ul className="gpanel__units">
        {candidates.map((u) => (
          <li key={u.id}>
            <UnitRow
              view={view}
              unit={u}
              picked={attackIds.includes(u.id)}
              disabled={false}
              note={`с ${u.at} · ${ANGLE_NOTES[attackAngle(enemyOf(side), u.at, target)]}` + (u.battered ? ' · потрёпан' : '')}
              onClick={() => onToggleAttacker(u)}
            />
          </li>
        ))}
      </ul>

      {defenders.some((u) => u.role) && (
        <>
          <h3>Защитники</h3>
          <ul className="gpanel__units">
            {defenders.map((u) => (
              <li key={u.id}>
                <UnitRow view={view} unit={u} picked={false} disabled note={u.revealed ? 'вскрыт' : 'противник'} onClick={() => {}} />
              </li>
            ))}
          </ul>
        </>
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

const VERDICT_SIGN = { win: '✓', risk: '?', lose: '✕' } as const;
const VERDICT_TEXT = { win: 'Тогда атака возьмёт клетку', risk: 'Тогда всё решат скрытые роты', lose: 'Этого одного не хватит' } as const;

/** Прогноз атаки: шанс взять клетку, цена неудачи и как поднять шансы. */
function AttackForecast({
  game,
  view,
  target,
  p,
  best,
  worst,
  support,
  picked,
  spare,
}: {
  game: GamePanelProps['game'];
  view: PlayerView;
  target: string;
  p: CombatPreview;
  best: ReturnType<typeof outcomeOf>;
  worst: ReturnType<typeof outcomeOf>;
  support: string[];
  picked: ViewUnit[];
  spare: ViewUnit[];
}) {
  const side = view.active;
  const sure = best === worst;
  const title = (u: ViewUnit) => unitDef(view, { side, role: u.role! }).title;
  // Кто не переживёт неудачу: «отбита» снимает по 1 прочности на каждые две роты (с самых дорогих), «разбита» — по 1 с каждой.
  const repelledLoss = Math.ceil(picked.length / RULES.combat.repelledPer);
  const byCost = [...picked].sort((a, b) => unitDef(view, { side, role: b.role! }).cost - unitDef(view, { side, role: a.role! }).cost);
  const dieRepelled = byCost
    .slice(0, repelledLoss)
    .filter((u) => (u.hp ?? 0) <= 1)
    .map(title);
  const dieRouted = picked.filter((u) => (u.hp ?? 0) <= 1).map(title);
  const canFail = worst === 'routedAttack' || worst === 'repelled';
  const canRout = worst === 'routedAttack';
  const verdict = sure
    ? canFail
      ? `Не выйдет: ${OUTCOME_NAMES[worst]}`
      : `Клетка ваша: ${OUTCOME_NAMES[worst]}`
    : best === 'routedAttack' || best === 'repelled'
      ? `Не выйдет: от «${OUTCOME_NAMES[worst]}» до «${OUTCOME_NAMES[best]}»`
      : canRout && dieRouted.length > 0
        ? 'Рискованно: при неудаче потеряете роты'
        : 'Рискованно: всё решают скрытые роты';
  const need = p.defenseMax + 1 - p.attack;

  const tips: string[] = [];
  if (canFail) {
    const own = game.units.filter((u) => u.side === side && unitDef(game, u).kind === 'artillery');
    const fireFrom = [...new Set(own.map((u) => u.at))].filter((at) =>
      fireTargets(
        game,
        own.filter((u) => u.at === at).map((u) => u.id),
        view.visible,
      ).has(target),
    );
    if (p.unknown > 0)
      tips.push(
        'Разведайте клетку: разведрота на соседней клетке, своя рота на соседней высоте или самолёт-разведчик вскроют защитников — и прогноз станет точным.',
      );
    if (fireFrom.length > 0) {
      tips.push(
        `Обстреляйте ${target} батареями с ${fireFrom.join(', ')}: каждая бьёт по защитникам, погибшие уже не держат клетку. Выстрелившая батарея в этот ход не поддерживает атаку.`,
      );
    }
    if (spare.length > 0) tips.push(`Добавьте роты с ${[...new Set(spare.map((u) => u.at))].join(', ')} — каждая клетка-источник стоит приказ.`);
    if (p.antitankRisk)
      tips.push(
        `Под рубашкой может быть противотанковая пушка: против техники она даёт обороне +${RULES.combat.antitank}. Атака без техники этот бонус снимает.`,
      );
  }

  return (
    <div
      className={`forecast forecast--${sure ? worst : best === 'routedAttack' || best === 'repelled' || (canRout && dieRouted.length > 0) ? 'repelled' : 'broken'}`}
    >
      <p className="forecast__result">{verdict}</p>
      <div className="forecast__nums">
        <span>
          атака <b>{p.attack}</b>
        </span>
        <span className="forecast__vs">против</span>
        <span>
          оборона <b>{p.defenseMin === p.defenseMax ? p.defenseMax : `${p.defenseMin}–${p.defenseMax}`}</b>
        </span>
      </div>
      {!sure && need > 0 && (
        <p className="forecast__note">
          Наверняка — при атаке {p.defenseMax + 1}: не хватает {need}. Ничья — в пользу обороны.
        </p>
      )}
      {canFail && (
        <p className="forecast__risk">
          Если отобьют — {repelledLoss} прочности на всех (с самых дорогих рот){canRout ? ', если разобьют — каждая рота −1' : ''}.
          {canRout && dieRouted.length > 0 && ` При разгроме погибнут: ${dieRouted.join(', ')}.`}
          {!canRout && dieRepelled.length > 0 && ` Погибнут: ${dieRepelled.join(', ')}.`}
        </p>
      )}
      {tips.length > 0 && (
        <details className="forecast__more">
          <summary>Как поднять шансы</summary>
          <ul className="forecast__tips">
            {tips.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </details>
      )}
      <details className="forecast__more">
        <summary>Как посчитано</summary>
        {support.length > 0 && (
          <p className="forecast__note">
            В атаке поддержка батарей: +{p.attackSupport} ({support.join(', ')}).
          </p>
        )}
        {p.angle.attack > 0 && (
          <p className="forecast__note">
            Направление удара:{' '}
            {[p.angle.flank ? `с фланга +${p.angle.flank * RULES.combat.flank}` : '', p.angle.rear ? `с тыла +${p.angle.rear * RULES.combat.rear}` : '']
              .filter(Boolean)
              .join(', ')}{' '}
            к атаке
            {p.angle.rear > 0 && `; при успехе защитники теряют ещё ${RULES.combat.rearDamage} прочности`}.
          </p>
        )}
        {p.angle.defense > 0 && (
          <p className="forecast__note">
            Удар только в лоб: оборона +{p.angle.defense}. Зайдите сбоку (+{RULES.combat.flank} за роту) или с тыла (+{RULES.combat.rear} за роту).
          </p>
        )}
        {p.cards.surprise > 0 && <p className="forecast__note">«Внезапная атака»: +{p.cards.surprise} к атаке, картой противник не ответит.</p>}
        {p.cards.flank > 0 && <p className="forecast__note">«Обходной манёвр»: +{p.cards.flank} к атаке за удары с фланга и с тыла.</p>}
        {p.overrun > 0 && <p className="forecast__note">Танки давят пехоту: +{p.overrun} к атаке — на клетке нет ни ПТ-пушек, ни техники.</p>}
        {p.overrunPossible > 0 && (
          <p className="forecast__note">Если под рубашками нет ПТ-пушек и техники, танки задавят пехоту: ещё +{p.overrunPossible} к атаке.</p>
        )}
        {p.enemySupportMax + p.hiddenSupportMax > 0 && (
          <p className="forecast__note">
            Батареи противника могут добавить обороне до +{p.enemySupportMax + p.hiddenSupportMax}
            {p.hiddenSupportMax > 0 ? `, из них скрытые — до +${p.hiddenSupportMax}` : ''} (учтено в верхней границе).
          </p>
        )}
        {p.unknown > 0 && (
          <p className="forecast__note">Скрытых рот: {p.unknown}. Верхняя граница — если под рубашками самые сильные из невскрытых рот противника.</p>
        )}
      </details>
    </div>
  );
}

/** Подпись направления удара в списке атакующих. */
const ANGLE_NOTES = {
  front: 'в лоб',
  flank: `с фланга +${RULES.combat.flank}`,
  rear: `с тыла +${RULES.combat.rear}`,
} as const;

function FireBlock({ game, view, target, fireIds, onFire, onCancelAttack }: GamePanelProps & { target: string }) {
  const { row, col } = keyToCoord(target);
  const tile = view.map.tiles[row * 8 + col];
  const terrain = TERRAIN[tile.terrain];
  const batteries = game.units.filter((u) => fireIds.includes(u.id));
  const total = batteries.reduce((sum, b) => sum + fireDamage(game, b, tile), 0);
  const heavy = batteries.some((b) => unitDef(game, b).heavy);
  const rocket = batteries.some((b) => unitDef(game, b).rocket);
  const enemies = view.units.filter((u) => u.at === target && u.side !== view.active);
  // Сколько прочности огонь реально снимет: последнюю роту на клетке он не добивает.
  const real = enemies.filter((u) => !u.role || unitDef(view, { side: u.side, role: u.role }).kind !== 'decoy');
  const hpSum = real.reduce((sum, u) => sum + (u.hp ?? 2), 0);
  const removable = Math.max(0, hpSum - (RULES.fireKeepsLast && real.length > 0 ? 1 : 0));
  const wasted = real.length > 0 && real.every((u) => u.hp !== null) && total > removable;
  const effects: string[] = [];
  if (tile.owner) effects.push(`клетка будет подавлена: оборона −${RULES.combat.suppressed}, штурмовать легче`);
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
        {wasted && (
          <p className="forecast__risk">
            {removable === 0
              ? 'Урона не будет: на клетке осталась последняя рота с 1 прочности, огонь её не добивает. Выстрел только подавит клетку — берите её штурмом.'
              : `Снимет только ${removable} из ${total}: последнюю роту огонь не добивает — её берут штурмом.`}
          </p>
        )}
        {!wasted && RULES.fireKeepsLast && real.some((u) => u.hp === null) && (
          <p className="forecast__note">Последнюю роту на клетке огонь не добивает: у неё останется 1 прочности, лишний урон пропадёт. Добивать — штурмом.</p>
        )}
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

const CARD_AIM: Record<string, string> = {
  smoke: 'Выберите свою клетку с ротами.',
  digIn: 'Выберите свою клетку с пехотой.',
  shootAndScoot: 'Выберите клетку с батареей, которая уже стреляла.',
  breakthrough: 'Выберите клетку с ротами, которые уже действовали.',
  fireRaid: 'Выберите клетку противника.',
  scouts: 'Выберите середину квадрата 3×3.',
};

function CardBlock({ game, view, uid, cardTarget, cardTargets, cardBlock, onPlayCard, onDiscardCard, onClear }: GamePanelProps & { uid: string }) {
  const side = view.active;
  const card = view.hand.find((c) => c.uid === uid);
  if (!card) return null;
  const def = CARDS[card.cardId];
  const info = cardInfo(view, side, card);
  const cost = cardCost(game, side, card);
  const aimed = TARGETED_TACTICS.includes(card.cardId);
  let hint: string | null = null;
  if (def.type === 'reaction') hint = 'Сама появится в окне, когда противник атакует вашу клетку. Там же будет точный исход боя с ней и без неё.';
  else if (cardBlock) hint = cardBlock;
  else if (def.type === 'unit') {
    hint =
      card.cardId === 'decoy'
        ? 'Макет — только на закрытую местность: лес, деревню, город. Противник видит рубашку.'
        : info.category === 'aircraft'
          ? 'Самолёт — на свой работающий аэродром со свободным местом. В этот ход он не летает.'
          : 'Выберите подсвеченную клетку: тыл, КП, станция или клетка без соседства с противником.';
  } else if (aimed && !cardTarget) hint = `${CARD_AIM[card.cardId]} Подходящих: ${cardTargets}.`;
  const now = def.type === 'tactic' && !cardBlock ? cardNow(game, view, card.cardId, cardTarget) : [];

  return (
    <section className="gpanel__cardsel">
      <div className="cardsel">
        <div className="cardsel__card">
          {def.type === 'unit' ? <UnitCard nation={view.sides[side].nation} role={def.unitId!} width={null} /> : <PlayCard cardId={card.cardId} cost={cost} />}
        </div>
        <div className="cardsel__text">
          <CloseButton label="Отложить карту" onClick={onClear} />
          <h2>{info.title}</h2>
          <p className="cardsel__sub">
            {info.sub} · {card.free ? 'эшелон, бесплатно' : cost === 0 ? 'бесплатно' : `${cost} ⛽ из ${view.sides[side].supply}`}
          </p>
          <p className="gpanel__rule">{info.text}</p>
        </div>
      </div>
      {now.length > 0 && (
        <div className="cardsel__now">
          <h3>{cardTarget ? `Если сыграть на ${cardTarget}` : 'Сейчас'}</h3>
          {now.map((l) => (
            <p key={l}>{l}</p>
          ))}
        </div>
      )}
      {hint && <p className={cardBlock && def.type !== 'reaction' ? 'gpanel__warn' : 'gpanel__do'}>{hint}</p>}
      <div className="gpanel__actions">
        {def.type === 'tactic' && (!aimed || cardTarget) && (
          <button className="btn btn--attack" disabled={!!cardBlock} onClick={onPlayCard}>
            Разыграть{cardTarget ? ` на ${cardTarget}` : ''} · {cost} ⛽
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

function SetupBlock({ game, view, fortTool, onFortTool, onAutoSetup, onRecall, onClear }: GamePanelProps) {
  const side = view.active;
  const left = fortPointsOf(game) - fortPointsUsed(game);
  return (
    <section className="gpanel__setup">
      {side === 'defender' && (
        <div className="forts">
          {onRecall && <CloseButton label="Вернуться к ротам" onClick={onClear} />}
          <h3>
            Укрепления · осталось {left} из {fortPointsOf(game)}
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
      <p className="gpanel__hint">
        {onRecall
          ? 'Выберите укрепление и нажмите на свою клетку; второе нажатие снимает. Противник вашей расстановки не видит.'
          : side === 'defender'
            ? 'Роты: нажмите на свою клетку, затем на жёлтую — куда поставить. Укрепления: выберите тип и нажмите на свою клетку, второе нажатие снимает. Атакующий вашей расстановки не видит.'
            : 'Нажмите на свою клетку, чтобы выбрать роты, затем на жёлтую — куда их поставить. После расстановки будет артподготовка.'}
      </p>
      {!onRecall && (
        <button className="btn btn--ghost-dark" onClick={onAutoSetup}>
          Авто-расстановка
        </button>
      )}
    </section>
  );
}

function part2(view: PlayerView): boolean {
  return timeOf(view).part === 2;
}

function SortieBlock({ game, view, target, picked, onSortie, onCancelAttack }: GamePanelProps & { target: string }) {
  const side = view.active;
  const enemy = side === 'attacker' ? 'defender' : 'attacker';
  const { row, col } = keyToCoord(target);
  const tile = view.map.tiles[row * 8 + col];
  const terrain = TERRAIN[tile.terrain];
  const planes = view.units.filter((u) => picked.includes(u.id));
  const roles = planes.map((p) => unitDef(view, { side, role: p.role! }));
  const tc = keyToCoord(target);
  // Линии патруля видны обеим сторонам: чужие истребители над целью перехватят, свои — прикроют.
  const enemyFighters = interceptors(game, enemy, target);
  const escorts = [...planes.filter((u) => isFighterV(view, u)), ...interceptors(game, side, target).filter((u) => !picked.includes(u.id))];
  const onlyFighters = roles.every((r) => r.airRole === 'fighter');
  const strikes = roles.some((r) => r.airRole !== 'recon');
  const penalty = airPenalty(view);
  const near = new Set([target, ...neighbors(tc).map(coordToKey)]);
  const flak = view.units.filter(
    (u) =>
      u.side === enemy && u.role && near.has(u.at) && !isSuppressed(view, u.at) && unitDef(view, { side: enemy, role: u.role }).traits?.includes('antiair'),
  );
  const enemies = view.units.filter((u) => u.at === target && u.side === enemy && !isPlane(view, u));
  const cover = terrain.cover + (tile.forts.includes('trench') ? 1 : 0) + (tile.forts.includes('bunker') ? 1 : 0);
  const object = ['airfield', 'bridge', 'command', 'station'].includes(tile.terrain);
  const lines = roles.map((r) => {
    if (r.airRole === 'recon') return `${r.title}: откроет квадрат 2×2 от ${target} вправо и вверх`;
    if (r.airRole === 'bomber' && object)
      return `${r.title}: разрушит объект (${terrain.name.toLowerCase()}) + ${Math.max(1, 2 - cover - penalty)} урона ротам`;
    if (r.airRole === 'fighter') return `${r.title}: прочешет клетку из пулемётов, −${STRAFE_DAMAGE} прочности`;
    const vehicles = enemies.some((u) => u.role && unitDef(view, { side: enemy, role: u.role }).kind === 'vehicle');
    const dmg = Math.max(1, (r.strike ?? 0) + (r.airRole === 'attack' && vehicles ? 2 : 0) - cover - penalty);
    return `${r.title}: ${dmg} урона${r.airRole === 'attack' && vehicles ? ', сначала по технике' : ''}`;
  });

  return (
    <section className="gpanel__attack">
      <h2 className="panel__title">
        {onlyFighters ? 'Штурмовка' : 'Вылет на'} {target}
      </h2>
      <p className="gpanel__facts">
        {terrain.name}
        {cover > 0 && ` · укрытие −${cover}`}
      </p>
      <div className="forecast forecast--air">
        <ul className="forecast__effects forecast__effects--first">
          {strikes && (
            <li>
              <b>Клетка будет подавлена: оборона −{RULES.combat.suppressed}</b>, батареи и зенитки там замолчат до конца следующего хода противника
            </li>
          )}
          {lines.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
        {enemyFighters.length > 0 ? (
          <p className={enemyFighters.length > escorts.length ? 'forecast__risk' : 'forecast__note'}>
            Над целью патруль противника: {enemyFighters.map((f) => unitDef(game, f).title).join(', ')}.{' '}
            {escorts.length >= enemyFighters.length
              ? `Ваши истребители (${escorts.length}) примут бой на себя: обе стороны получат урон.`
              : escorts.length > 0
                ? `Ваших истребителей ${escorts.length} — остальные перехватчики ударят по самолётам.`
                : 'Прикрытия нет — перехватчик ударит по самому дорогому самолёту. Поставьте свой истребитель на эту линию или выберите цель вне патруля.'}
          </p>
        ) : (
          <p className="forecast__note">Над целью нет патруля противника — перехвата не будет.</p>
        )}
        {flak.length > 0 && <p className="forecast__note">Зенитки у цели: {flak.length} — каждая бьёт по 1 каждому самолёту.</p>}
        {penalty > 0 && (
          <p className="forecast__note">
            {view.weather === 'rain' && part2(view) ? 'Ночь и дождь' : part2(view) ? 'Ночь' : 'Дождь'}: урон авиаудара −{penalty}.
          </p>
        )}
        <p className="forecast__note">
          {planes.some((u) => u.patrol)
            ? 'До вашего следующего хода истребитель не прикрывает свою линию патруля, потом вернётся сам.'
            : 'Один вылет за ход: к вашему следующему ходу самолёты снова готовы.'}
        </p>
      </div>
      <div className="gpanel__actions">
        <button className="btn btn--attack btn--air" onClick={onSortie}>
          {onlyFighters ? 'Штурмовать' : 'Вылет'} · 1 приказ
        </button>
        <button className="btn" onClick={onCancelAttack}>
          Отмена
        </button>
      </div>
    </section>
  );
}
