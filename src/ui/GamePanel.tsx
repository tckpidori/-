import { CARDS } from '../data/cards';
import { RULES } from '../data/rules';
import { TERRAIN } from '../data/terrain';
import {
  airBattle,
  airDamage,
  airfieldAt,
  airPenalty,
  assaultDamage,
  PATROL_RADIUS,
  patrolName,
  airfieldProblem,
  airfieldWorks,
  attackAngle,
  enemyOf,
  isAircraft,
  canAttack,
  canRetreatTo,
  cardCost,
  attackTargets,
  engineerOptions,
  fortPointsOf,
  fortPointsUsed,
  objectiveDone,
  objectiveStatus,
  rebaseTargets,
  airForce,
  clashOf,
  canLand,
  patrolRivals,
  sortieCost,
  volleyBonus,
  volleyDamage,
  fireTargets,
  flakOver,
  patrolsOf,
  stepsOf,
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
} from '../engine/game';
import { coordToKey, keyToCoord, neighbors } from '../engine/map';
import type { FortId, Side } from '../engine/types';
import { hiddenRoles, previewCombat, type CombatPart, type CombatPreview, type PlayerView, type ViewUnit } from '../engine/vision';
import { WEATHER_NAMES, WEATHER_NOTES } from '../engine/random';
import type { CardDrag } from './cardDrag';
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
  /** Карту можно понести на поле и прямо из панели. */
  drag: CardDrag;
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
  /** Клетка, где зона нашего истребителя заденет чужой патруль. */
  duelTarget: string | null;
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
  /** Посадить патруль на ремонт. */
  onLand: (unitId: string) => void;
  /** Выбранный истребитель: ставит зону патруля (false) или летит на штурмовку. */
  strafing: boolean;
  onStrafing: (on: boolean) => void;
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
    <section className="gpanel" aria-label="Приказы">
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
        ) : props.duelTarget ? (
          <DuelBlock {...props} target={props.duelTarget} />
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

/** Цена вылета словами: у командующего-лётчика он бесплатный. */
const airPrice = (game: GameState, side: Side, paid = '1 приказ', free = 'без приказа') => (sortieCost(game, side) > 0 ? paid : free);

/** Свои рабочие аэродромы, где ударные самолёты ещё не летали. */
function readyBases(game: GameState, side: Side): string[] {
  const planes = game.units.filter((u) => u.side === side && isAircraft(game, u) && !u.acted && unitDef(game, u).airRole !== 'fighter');
  return [...new Set(planes.map((u) => u.at))].filter((at) => {
    const af = airfieldAt(game, at);
    return af && airfieldWorks(game, af, side);
  });
}

/** Что делать сейчас и на что обратить внимание. */
export function adviceFor(game: GameState, view: PlayerView, unsupplied: Set<string>): { main: string; tips: string[] } {
  const side = view.active;
  const orders = view.sides[side].orders;
  const supply = view.sides[side].supply;
  const affordable = view.hand.filter((c) => CARDS[c.cardId].type !== 'reaction' && cardCost(game, side, c) <= supply).length;
  const { day, part } = timeOf(view);
  const o = objectiveStatus(game);

  const freeFlights = sortieCost(game, side) === 0 && readyBases(game, side).length > 0 ? ' Самолёты ещё могут лететь: вылет приказов не тратит.' : '';
  const main =
    orders > 0
      ? `Нажмите на роту, потом на цель. Приказов: ${orders}.`
      : affordable > 0
        ? `Приказы закончились. Можно сыграть карты за ⛽ — или завершить ход.${freeFlights}`
        : `Приказы закончились, карт по карману нет.${freeFlights || ' Завершайте ход.'}`;

  const tips: string[] = [];
  const planes = game.units.filter((u) => u.side === side && isAircraft(game, u) && !u.acted && unitDef(game, u).airRole !== 'fighter');
  const bases = readyBases(game, side);
  if (bases.length > 0) {
    const names = planes.filter((u) => bases.includes(u.at)).map((u) => unitDef(game, u).title);
    tips.push(
      `Авиация готова: ${names.join(', ')} на ${bases.join(', ')}. Нажмите на аэродром — и на голубую клетку: налёт ${airPrice(game, side, 'стоит 1 приказ', 'приказов не тратит')}.`,
    );
  }
  const cut = [...new Set(view.units.filter((u) => u.side === side && unsupplied.has(u.at)).map((u) => u.at))].sort();
  if (cut.length > 0) {
    tips.push(`Без снабжения: ${cut.join(', ')}. Там −1 к атаке и обороне, а ночью роты теряют по 1 HP — пробейте путь к своим или отходите.`);
  }
  const idle = game.units.filter((u) => u.side === side && unitDef(game, u).airRole === 'fighter' && !u.patrol);
  if (idle.length > 0 && view.phase === 'play') {
    tips.push(
      `Истребители без дела: ${idle.map((u) => unitDef(game, u).title).join(', ')}. Нажмите на аэродром, выберите истребитель и укажите на карте, что прикрыть: это бесплатно.`,
    );
  } else if (view.phase === 'play' && orders > 1 && game.units.some((u) => u.side === side && !u.acted && unitDef(game, u).airRole === 'fighter')) {
    tips.push('Крепкая оборона? Пошлите перед атакой истребитель на штурмовку: −1 прочности роте, и её оборона ниже на 1.');
  }
  if (part === 2) tips.push('Ночь: атаки −1, обзор 1, налёты достают на роту меньше. После хода Обороны — ночная фаза.');
  else if (view.weather === 'rain') tips.push('Дождь: налёты достают на роту меньше.');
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
  const { game, view, tileKey, unsupplied, picked, moveCount, attackCount, onToggleUnit, onRebase, onLand, strafing, onStrafing, onEngineer, onClear } = props;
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
  const rivals = fighter ? patrolsOf(game, enemyOf(fighter.side)) : [];
  // Танки, выбранные вместе с пехотой, дальше соседних клеток уходят без неё.
  const walkers = game.units.filter((u) => picked.includes(u.id) && !isAircraft(game, u));
  const slow = Math.min(...walkers.map((u) => stepsOf(game, [u])));
  const dashing = view.units.some((u) => picked.includes(u.id) && u.dash);
  const willDash =
    view.sides[view.active].commander === 'tanks' && view.sides[view.active].orders > 1 && walkers.some((u) => unitDef(game, u).kind === 'vehicle');
  const fast = [...new Set(walkers.filter((u) => stepsOf(game, [u]) > slow).map((u) => unitDef(game, u).title))];
  const recall = view.phase === 'setup' && props.onRecall && picked.length > 0 ? props.onRecall : null;
  const isSupplied = !unsupplied.has(tileKey);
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
                : u.dash
                  ? 'проехал, может ударить с хода'
                  : `ход ${ud?.move}` + (u.battered ? ' · потрёпан' : '');
            return (
              <li key={u.id}>
                <UnitRow view={view} unit={u} picked={picked.includes(u.id)} disabled={!own || u.acted} note={note} onClick={() => onToggleUnit(u)} />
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
            <>
              <div className="airmode" role="group" aria-label="Задача истребителя">
                <button type="button" className={strafing ? '' : 'is-active'} aria-pressed={!strafing} onClick={() => onStrafing(false)}>
                  Патруль
                  <small>бесплатно</small>
                </button>
                <button
                  type="button"
                  className={strafing ? 'is-active' : ''}
                  aria-pressed={strafing}
                  disabled={!strafing && sortieCost(game, view.active) > view.sides[view.active].orders}
                  onClick={() => onStrafing(true)}
                >
                  Штурмовка
                  <small>{airPrice(game, view.active)}</small>
                </button>
              </div>
              <p className="gpanel__do gpanel__do--air">
                {strafing ? (
                  <>
                    <b>Нажмите на голубую клетку.</b> Истребитель снимет {STRAFE_DAMAGE} прочности с одной роты. До вашего следующего хода его зона останется
                    без прикрытия.
                  </>
                ) : (
                  <>
                    <b>Нажмите на карту — туда встанет зона.</b> В {PATROL_RADIUS} клетках вокруг этой точки истребитель не пускает чужой самолёт к цели и
                    прикрывает ваши налёты.
                    {rivals.length > 0 && (
                      <>
                        {' '}
                        Заденет чужой патруль ({rivals.map((u) => `${unitDef(game, u).title} над ${u.patrol!.at}`).join(', ')}) — будет <b>воздушный бой</b>,
                        сначала покажем прогноз.
                      </>
                    )}
                  </>
                )}
              </p>
            </>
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
                const patrol = isFighterV(view, u)
                  ? u.away
                    ? 'на штурмовке'
                    : u.patrol
                      ? `патруль: ${patrolName(u.patrol)}`
                      : (u.hp ?? 0) < unitDef(view, { side: u.side, role: u.role! }).hp
                        ? 'на ремонте'
                        : 'зона не назначена'
                  : null;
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
          {fighter && canLand(game, fighter.id) && (
            <div className="gpanel__rebase">
              <button className="btn" onClick={() => onLand(fighter.id)}>
                {(fighter.hp ?? 0) < unitDef(game, { side: fighter.side, role: fighter.role! }).hp
                  ? 'Посадить на ремонт · +1 прочность за раунд'
                  : 'Посадить на аэродром'}
              </button>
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
        <p className="gpanel__hint">
          Голубые клетки — куда долетят выбранные самолёты. Нажмите на одну из них: налёт {airPrice(game, view.active, 'стоит 1 приказ', 'приказов не тратит')},
          один вылет за ход.
        </p>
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
            ? sortieCost(game, view.active) === 0 && readyBases(game, view.active).length > 0
              ? 'Приказы закончились, но самолёты ещё могут лететь: вылет приказов не тратит.'
              : 'Приказы закончились — завершите ход.'
            : dashing && attackCount > 0
              ? 'Танки проехали и могут ударить с хода: нажмите на красную клетку. Это ещё один приказ.'
              : moveCount + attackCount > 0
                ? `Жёлтые клетки — идти, красные — атаковать, оранжевые — обстрелять. Нажмите на клетку или тяните роту пальцем.${
                    fast.length > 0 ? ` На дальние клетки уйдут только ${fast.join(', ')}, остальные останутся здесь.` : ''
                  }${willDash ? ' Если рядом с новой клеткой окажется противник, танки смогут сразу ударить.' : ''}`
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
  const candidates = view.units.filter(
    (u) => u.side === side && u.role && adj.has(u.at) && !u.acted && canAttack(game, { side, role: u.role }) && attackTargets(game, [u.id]).has(target),
  );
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
  picked,
  spare,
}: {
  game: GamePanelProps['game'];
  view: PlayerView;
  target: string;
  p: CombatPreview;
  best: ReturnType<typeof outcomeOf>;
  worst: ReturnType<typeof outcomeOf>;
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
  // Урон зависит от числа рот: игрок должен видеть его до удара.
  const hits = [worst, best].map((o) => assaultDamage(o, picked.length, p.angle.rear)).filter((n) => n > 0);
  const foes = view.units.filter((u) => u.at === target && u.side !== side);
  // Чьи клетки вокруг — видно обеим сторонам: котёл можно показать заранее.
  const around = neighbors(keyToCoord(target)).map((n) => view.map.tiles[n.row * 8 + n.col]);
  const trapped = foes.every((u) => {
    const kind = u.role ? unitDef(view, { side: u.side, role: u.role }).kind : 'infantry';
    return !around.some((t) => t.owner === u.side && canRetreatTo(kind, t));
  });
  const foeHp = foes.every((u) => u.hp !== null) ? foes.reduce((sum, u) => sum + (u.hp ?? 0), 0) : null;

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
      <OutcomeScale from={p.attack - p.defenseMax} to={p.attack - p.defenseMin} />
      <div className="fparts">
        <Parts title="Атака" total={`${p.attack}`} parts={p.attackParts} />
        <Parts title="Оборона" total={p.defenseMin === p.defenseMax ? `${p.defenseMax}` : `${p.defenseMin}–${p.defenseMax}`} parts={p.defenseParts} />
      </div>
      {hits.length > 0 && (
        <p className="forecast__note">
          {canFail ? 'При удаче' : 'Удар'} снимет прочности: <b>{hits[0] === hits.at(-1) ? hits[0] : `${hits[0]}–${hits.at(-1)}`}</b>
          {foeHp !== null && hits[0] >= foeHp
            ? ' — погибнут все'
            : `${foeHp !== null ? ` из ${foeHp}` : ''}${trapped ? '; отойти им некуда — погибнут все' : ', уцелевшие отойдут'}`}
          .
        </p>
      )}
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
      {(p.overrunPossible > 0 || p.unknown > 0 || p.angle.defense > 0) && (
        <details className="forecast__more">
          <summary>Подробнее</summary>
          {p.angle.defense > 0 && (
            <p className="forecast__note">
              Все бьют в лоб: обороне +{p.angle.defense}. Зайдите сбоку (+{RULES.combat.flank} за роту) или с тыла (+{RULES.combat.rear} за роту).
            </p>
          )}
          {p.overrunPossible > 0 && (
            <p className="forecast__note">Если под рубашками нет ПТ-пушек и техники, танки задавят пехоту: ещё +{p.overrunPossible} к атаке.</p>
          )}
          {p.unknown > 0 && (
            <p className="forecast__note">Скрытых рот: {p.unknown}. Верхняя граница обороны — если там самые сильные из невскрытых рот противника.</p>
          )}
        </details>
      )}
    </div>
  );
}

/** Столбик прогноза: роты и бонусы, из которых сложилось число. */
function Parts({ title, total, parts }: { title: string; total: string; parts: CombatPart[] }) {
  return (
    <div>
      <p className="fparts__sum">
        {title} <b>{total}</b>
      </p>
      <ul>
        {parts.map((x, i) => (
          <li key={i} className={x.unit ? '' : 'is-bonus'}>
            <span>
              {x.label}
              {x.note && <small>{x.note}</small>}
            </span>
            <b>{x.value === null ? '?' : x.unit || x.value < 0 ? x.value : `+${x.value}`}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Шкала исходов: что будет при какой разнице атаки и обороны. Подсвечено то, что возможно сейчас. */
function OutcomeScale({ from, to }: { from: number; to: number }) {
  const c = RULES.combat;
  const zones: [ReturnType<typeof outcomeOf>, string, string, string][] = [
    ['routedAttack', `${c.routedAttackAt} и ниже`, 'Разбиты', 'каждый наш −1'],
    ['repelled', `от ${c.routedAttackAt + 1} до 0`, 'Отбиты', '−1 на двоих'],
    ['broken', `+1…+${c.rout - 1}`, 'Взяли', `каждый бьёт на ${c.brokenDamage}`],
    ['rout', `+${c.rout} и выше`, 'Разгром', `каждый бьёт на ${c.routDamage}`],
  ];
  const at = (d: number) => zones.findIndex(([id]) => id === outcomeOf(d));
  const sign = (d: number) => (d > 0 ? `+${d}` : `${d}`.replace('-', '−'));
  return (
    <div className="fscale">
      <p>
        Атака минус оборона: <b>{from === to ? sign(from) : `от ${sign(from)} до ${sign(to)}`}</b>
      </p>
      <ol>
        {zones.map(([id, range, name, effect], i) => (
          <li key={id} className={`fscale--${id}${i >= at(from) && i <= at(to) ? ' is-on' : ''}`}>
            <small>{range.replace('-', '−')}</small>
            <b>{name}</b>
            <span>{effect}</span>
          </li>
        ))}
      </ol>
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
  const total = volleyDamage(game, batteries, tile);
  const first = volleyBonus(game, view.active);
  const heavy = batteries.some((b) => unitDef(game, b).heavy);
  const rocket = batteries.some((b) => unitDef(game, b).rocket);
  const enemies = view.units.filter((u) => u.at === target && u.side !== view.active);
  // Макет снимается любым попаданием; если на клетке есть неизвестная рота, обещать ничего нельзя.
  const need = enemies.reduce((sum, u) => sum + (u.role && unitDef(view, { side: u.side, role: u.role }).kind === 'decoy' ? 1 : (u.hp ?? Infinity)), 0);
  const effects: string[] = [];
  if (first > 0) effects.push(`первый залп за ход: +${first} урона (командующий)`);
  if (enemies.length > 0)
    effects.push(
      total >= need
        ? 'выбьет всех: клетку можно будет занять без боя'
        : `за каждую снятую прочность оборона роты ниже на ${RULES.combat.wounded}: штурмовать легче`,
    );
  if (heavy) {
    if (tile.terrain === 'city') effects.push('город станет руинами (навсегда)');
    if (tile.terrain === 'bridge') effects.push('мост будет взорван');
    if (['command', 'station', 'airfield'].includes(tile.terrain) && !tile.damaged) effects.push(`${terrain.name.toLowerCase()} будет разрушен`);
    const fort = (['bunker', 'trench', 'obstacle'] as FortId[]).find((f) => tile.forts.includes(f));
    if (fort) effects.push(`снимет укрепление: ${FORT_NAMES[fort]}`);
  }
  if (rocket) effects.push(`+1 урона ещё ${RULES.rocketSplash} соседним клеткам противника; батарея пропустит следующий ход`);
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
            урон <b>{total}</b>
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

const CARD_AIM: Record<string, string> = {
  smoke: 'Выберите свою клетку с ротами.',
  digIn: 'Выберите свою клетку с пехотой.',
  shootAndScoot: 'Выберите клетку с батареей, которая уже стреляла.',
  breakthrough: 'Выберите клетку с ротами, которые уже действовали.',
  fireRaid: 'Выберите клетку противника.',
  scouts: 'Выберите середину квадрата 3×3.',
  double: 'Выберите клетку с ротой, которую повторить.',
  hospital: 'Выберите клетку: вылечит пехоту и расчёты на ней и рядом.',
  repair: 'Выберите клетку: починит танки на ней и рядом.',
  minefield: 'Выберите свою клетку: мины встанут на ней и рядом.',
};

function CardBlock({ game, view, uid, cardTarget, cardTargets, cardBlock, onPlayCard, onDiscardCard, onClear, drag }: GamePanelProps & { uid: string }) {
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
          : `Выберите подсвеченную клетку: резерв входит в ${RULES.arrivalRows} крайних рядах со своей стороны карты.`;
  } else if (aimed && !cardTarget) hint = `${CARD_AIM[card.cardId]} Подходящих: ${cardTargets}.`;
  const now = def.type === 'tactic' && !cardBlock ? cardNow(game, view, card.cardId, cardTarget) : [];

  return (
    <section className="gpanel__cardsel">
      <div className="cardsel">
        <div className="cardsel__card" {...(def.type === 'reaction' ? {} : drag.grip(card.uid, info, 'panel'))}>
          {def.type === 'unit' ? (
            <UnitCard nation={view.sides[side].nation} commander={view.sides[side].commander} role={def.unitId!} width={null} />
          ) : (
            <PlayCard cardId={card.cardId} cost={cost} />
          )}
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

/** Прогноз воздушного боя: из чего сложились силы и чем он кончится. */
function DuelBlock({ game, view, target, picked, onSortie, onCancelAttack }: GamePanelProps & { target: string }) {
  const own = game.units.find((u) => u.id === picked[0]);
  const foe = patrolRivals(game, view.active, target)[0];
  if (!own || !foe) return null;
  const at = foe.patrol!.at;
  const c = clashOf(game, own, foe);
  const [ours, theirs] = [unitDef(game, own).title, unitDef(game, foe).title];
  const [tone, verdict] =
    c.own > c.foe
      ? ['rout', foe.hp <= c.foeLoss ? `Победа: ${theirs} сбит` : `Победа: ${theirs} теряет ${c.foeLoss} и садится`]
      : c.own < c.foe
        ? ['repelled', own.hp <= c.ownLoss ? `Поражение: ${ours} сбит` : `Поражение: ${ours} теряет ${c.ownLoss} и садится`]
        : ['broken', 'Силы равны: оба теряют 1'];
  const parts = (u: typeof own) => airForce(game, u).map((p, i) => ({ ...p, unit: i === 0 }));
  return (
    <section className="gpanel__attack">
      <h2 className="panel__title">Воздушный бой над {at}</h2>
      <div className={`forecast forecast--${tone}`}>
        <p className="forecast__result">{verdict}</p>
        <div className="fparts">
          <Parts title={ours} total={`${c.own}`} parts={parts(own)} />
          <Parts title={theirs} total={`${c.foe}`} parts={parts(foe)} />
        </div>
        <p className="forecast__note">
          {c.own > c.foe
            ? `Наш останется цел, его зона встанет вокруг ${target}. Ваши налёты этот перехватчик уже не встретит.`
            : c.own === c.foe
              ? 'Оба останутся в небе, но в этот ход уже никого не перехватят: путь вашим налётам открыт, а второй истребитель может добить ослабленного.'
              : 'Проигравший теряет разницу сил, но не больше 2. Пошлите самолёт целее, а этот посадите на ремонт.'}
        </p>
      </div>
      <div className="gpanel__actions">
        <button className="btn btn--attack btn--air" onClick={onSortie}>
          В бой · бесплатно
        </button>
        <button className="btn" onClick={onCancelAttack}>
          Отмена
        </button>
      </div>
    </section>
  );
}

function SortieBlock({ game, view, target, picked, onSortie, onCancelAttack }: GamePanelProps & { target: string }) {
  const side = view.active;
  const enemy = side === 'attacker' ? 'defender' : 'attacker';
  const { row, col } = keyToCoord(target);
  const tile = view.map.tiles[row * 8 + col];
  const terrain = TERRAIN[tile.terrain];
  const planes = view.units.filter((u) => picked.includes(u.id));
  const roles = planes.map((p) => unitDef(view, { side, role: p.role! }));
  // Зоны патруля видны обеим сторонам: заранее известно, кого перехватят и кто примет бой на себя.
  const battle = airBattle(
    game,
    game.units.filter((u) => picked.includes(u.id)),
    target,
  );
  const duel = (id: string) => battle.duels.find((x) => x.escort.id === id);
  const turned = (id: string) => battle.turned.find((x) => x.plane.id === id);
  const onlyFighters = roles.every((r) => r.airRole === 'fighter');
  const strikes = roles.some((r) => r.airRole !== 'recon');
  const penalty = airPenalty(view);
  const strikers = planes.filter((p, i) => roles[i].airRole !== 'recon' && !duel(p.id) && !turned(p.id)).length;
  const flak = flakOver(view, view.units, enemy, target);
  const enemies = view.units.filter((u) => u.at === target && u.side === enemy && !isPlane(view, u));
  const cover = terrain.cover + (tile.forts.includes('trench') ? 1 : 0) + (tile.forts.includes('bunker') ? 1 : 0);
  const object = ['airfield', 'bridge', 'command', 'station'].includes(tile.terrain);
  const vehicles = enemies.some((u) => u.role && unitDef(view, { side: enemy, role: u.role }).kind === 'vehicle');
  // Каждый самолёт снимает по 1 с нескольких рот, и самолёты складываются. Прочность скрытой роты неизвестна: считаем целой пехотой.
  const left = enemies.map((u) => u.hp ?? 2);
  let loss = 0;
  const lines = planes.map((p, i) => {
    const r = roles[i];
    const foe = duel(p.id)?.foe ?? turned(p.id)?.foe;
    if (foe) return `${r.title}: ${duel(p.id) ? 'примет бой с' : 'до цели не дойдёт — перехватит'} ${unitDef(game, foe).title}`;
    if (r.airRole === 'recon') return `${r.title}: откроет квадрат 2×2 от ${target} вправо и вверх`;
    const hits = r.airRole === 'fighter' || (r.airRole === 'bomber' && object) ? STRAFE_DAMAGE : airDamage(r, vehicles, cover, penalty);
    let rest = hits;
    left.forEach((hp, k) => {
      if (hp < 1 || rest < 1) return;
      left[k] -= 1;
      rest -= 1;
      loss += 1;
    });
    const reach = Math.min(hits, enemies.length || hits);
    const what = `−1 прочности ${reach === 1 ? 'одной роте' : `${reach} ротам`}`;
    if (r.airRole === 'bomber' && object) return `${r.title}: разрушит объект (${terrain.name.toLowerCase()}), ${what}`;
    return `${r.title}: ${what}${r.airRole === 'attack' && vehicles && reach < enemies.length ? ', сначала технике' : ''}`;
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
          {strikes && enemies.length > 0 && (
            <li>
              {loss > 0 ? (
                <>
                  Снимет прочности: <b>{loss}</b>
                  {strikers > 1 && ' — удары самолётов складываются'}
                </>
              ) : (
                <b>До цели никто не дойдёт: урона не будет</b>
              )}
            </li>
          )}
          {lines.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
        {battle.turned.length > 0 ? (
          <p className="forecast__risk">
            Цель в зоне истребителей противника. Поставьте свой истребитель так, чтобы его зона тоже накрыла {target}: он примет бой, и самолёты дойдут.
          </p>
        ) : battle.duels.length > 0 ? (
          <p className="forecast__note">
            Над целью будет воздушный бой:{' '}
            {battle.duels
              .map(({ escort, foe, clash: c }) => {
                const [ours, theirs] = [unitDef(game, escort).title, unitDef(game, foe).title];
                const end =
                  c.own === c.foe ? 'оба теряют 1' : c.own > c.foe ? `${theirs} теряет ${c.foeLoss} и садится` : `${ours} теряет ${c.ownLoss} и садится`;
                return `${ours} ${c.own} против ${theirs} ${c.foe} — ${end}`;
              })
              .join('; ')}
            . Ударные самолёты дойдут.
          </p>
        ) : (
          <p className="forecast__note">Перехвата не будет: цель вне зон истребителей противника, или они уже дрались в этот ход.</p>
        )}
        {flak.length > 0 && (
          <p className="forecast__note">
            Цель под зенитками ({flak.map((u) => u.at).join(', ')}): каждый самолёт, который дойдёт, потеряет {flak.length} прочности.
          </p>
        )}
        {penalty > 0 && (
          <p className="forecast__note">
            {view.weather === 'rain' && part2(view) ? 'Ночь и дождь' : part2(view) ? 'Ночь' : 'Дождь'}: налёт достаёт на{' '}
            {penalty === 1 ? 'одну роту' : `${penalty} роты`} меньше, но хотя бы одну.
          </p>
        )}
        <p className="forecast__note">
          {planes.some((u) => u.patrol)
            ? 'До вашего следующего хода зона истребителя без прикрытия, потом он вернётся сам.'
            : 'Один вылет за ход: к вашему следующему ходу самолёты снова готовы.'}
        </p>
      </div>
      <div className="gpanel__actions">
        <button className="btn btn--attack btn--air" onClick={onSortie}>
          {onlyFighters ? 'Штурмовать' : 'Вылет'} · {airPrice(game, view.active)}
        </button>
        <button className="btn" onClick={onCancelAttack}>
          Отмена
        </button>
      </div>
    </section>
  );
}
