import { useEffect, useRef, useState } from 'react';
import { PHASE_NAMES, RULES } from '../data/rules';
import { UNITS } from '../data/units';
import { BATTERY_LIMIT } from '../operation/army';
import { fortPointsOf, fortPointsUsed, objectiveStatus, scenarioOf, timeOf, type GameState } from '../engine/game';
import { WEATHER_NAMES, WEATHER_NOTES } from '../engine/random';
import type { Side } from '../engine/types';
import { CARDS } from '../data/cards';
import type { PlayerView } from '../engine/vision';
import { CommanderRow } from './Commander';
import { IconSupply } from './icons';

export interface HudProps {
  game: GameState;
  view: PlayerView;
  /** Кто сейчас решает и как это назвать: «Ваш ход», «Ходит бот»… */
  who: string;
  actor: Side;
  onMenu: () => void;
}

/** Рот на поле и в резерве (карты рот в руке и колодах). */
export function forcesOf(game: GameState, side: Side) {
  const c = game.cards[side];
  const cards = [...c.hand.filter((x) => !x.free).map((x) => x.cardId), ...c.deck, ...c.discard, ...c.reserve].filter((id) => CARDS[id].type === 'unit');
  const field = game.units.filter((u) => u.side === side).map((u) => u.role);
  const reserve = [...(game.bench?.side === side ? game.bench.units.map((u) => u.role) : []), ...cards.map((id) => CARDS[id].unitId!)];
  const all = [...field, ...reserve];
  const count = (kind: string) => all.filter((role) => UNITS[role].kind === kind).length;
  return {
    field: field.length,
    reserve: reserve.length,
    infantry: count('infantry') + count('gun'),
    tanks: count('vehicle'),
    guns: count('artillery'),
    planes: count('aircraft'),
  };
}

/** Силы сторон: видно, что у противника нет ничего, чего нет в этой таблице. */
function ForcesTable({ game, side }: { game: GameState; side: Side }) {
  const enemy: Side = side === 'attacker' ? 'defender' : 'attacker';
  const own = forcesOf(game, side);
  const foe = forcesOf(game, enemy);
  const plan = scenarioOf(game);
  const deploys = (s: Side) => (s === 'defender' ? `${RULES.deployPerTurn}–${RULES.deployPerTurnDefenderEven}` : `${RULES.deployPerTurn}`);
  const rows: [string, number | string, number | string][] = [
    ['Рот на поле', own.field, foe.field],
    ['Рот в резерве', own.reserve, foe.reserve],
    ['Пехота и орудия', own.infantry, foe.infantry],
    ['Танки', own.tanks, foe.tanks],
    ['Батареи', own.guns, foe.guns],
    ['Самолёты', own.planes, foe.planes],
    ['Снабжение за ход', `+${plan.income[side]}`, `+${plan.income[enemy]}`],
    ['Карт за ход', plan.draw ?? RULES.drawPerTurn, plan.draw ?? RULES.drawPerTurn],
    ['Из резерва за ход', deploys(side), deploys(enemy)],
  ];
  const chiefs = ([side, enemy] as Side[]).flatMap((s, i) => {
    const { nation, commander } = game.sides[s];
    return commander ? [<CommanderRow key={s} nation={nation} trait={commander} note={i === 0 ? 'Наш командующий' : 'Командующий противника'} />] : [];
  });
  return (
    <>
      {chiefs}
      <table>
        <thead>
          <tr>
            <th scope="col">Силы сторон</th>
            <th scope="col">Мы</th>
            <th scope="col">Враг</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, a, b]) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              <td>{a}</td>
              <td>{b}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        Новые роты приходят только из резерва и со своего края карты. Кончится резерв — подкреплений больше не будет. Оборона по чётным суткам вводит до двух
        рот за ход. Батарей у каждой стороны в бою не больше {BATTERY_LIMIT}.
      </p>
    </>
  );
}

/** Подпись показателя: на узком экране — короче. */
const Label = ({ children, short }: { children: string; short: string }) => (
  <dt>
    <span className="long">{children}</span>
    <span className="short" aria-hidden="true">
      {short}
    </span>
  </dt>
);

/** Строка состояния: чей ход, время, ресурсы, цель. */
export function Hud({ game, view, who, actor, onMenu }: HudProps) {
  const side = view.viewer;
  const s = view.sides[side];
  const { day, part } = timeOf(view);
  const o = objectiveStatus(game);
  const setup = view.phase === 'setup';
  const prep = view.phase === 'prep';
  // Сыгранные карты действуют до конца хода — об этом напоминают плашки рядом с «Ваш ход».
  const active = [
    ...(view.nightAttack ? ['Внезапная атака: +1 роте'] : []),
    ...(view.flankAttack ? ['Обход: +1 с фланга и тыла'] : []),
    ...(side === view.active && game.effects.march?.turn === game.turn ? ['Марш: ход +1'] : []),
    ...(game.effects.sabotage?.side === side && game.effects.sabotage.turn === game.turn ? [`Диверсия: −${RULES.sabotage} приказа и ⛽`] : []),
    ...(side === view.active && game.effects.extraDeploys ? [`Резервы: +${game.effects.extraDeploys} выкладка`] : []),
  ];
  const custom = !!game.custom;
  const [sheet, setSheet] = useState(false);
  const own = custom ? forcesOf(game, side) : null;
  const foe = custom ? forcesOf(game, side === 'attacker' ? 'defender' : 'attacker') : null;

  return (
    <header className="hud">
      {sheet && custom && (
        <div className="forces" role="dialog" aria-label="Силы сторон">
          <button type="button" className="forces__close" onClick={() => setSheet(false)} aria-label="Закрыть">
            ×
          </button>
          <ForcesTable game={game} side={side} />
        </div>
      )}
      <div className="hud__lead">
        <span className={`hud__who hud__who--${actor}`}>{who}</span>
        <span className={`hud__weather hud__weather--${view.weather}`} title={WEATHER_NOTES[view.weather]}>
          {WEATHER_NAMES[view.weather]}
        </span>
        {own && foe && (
          <button
            type="button"
            className="hud__weather hud__forces"
            aria-expanded={sheet}
            onClick={() => setSheet(!sheet)}
            title="Рот на поле и в резерве: ваши — и противника. Нажмите, чтобы сравнить силы."
          >
            <small>роты</small>
            <b className={side === 'attacker' ? 'stat__att' : 'stat__def'}>
              {own.field}+{own.reserve}
            </b>
            <b className={side === 'attacker' ? 'stat__def' : 'stat__att'}>
              {foe.field}+{foe.reserve}
            </b>
          </button>
        )}
        {active.map((t) => (
          <span key={t} className="hud__effect">
            {t}
          </span>
        ))}
      </div>

      <dl className="hud__stats">
        <div
          className={`stat${part === 2 && !setup && !prep ? ' stat--night' : ''}`}
          title={part === 2 ? 'Ночь: атаки −1, обзор 1, налёты достают на роту меньше' : undefined}
        >
          <dd>
            {setup || prep ? (
              '—'
            ) : (
              <>
                {view.days !== null ? Math.min(day, view.days) : day}
                {view.days !== null && <small>/{view.days}</small>}
              </>
            )}
          </dd>
          <Label short={setup ? 'расст.' : prep ? 'арта' : PHASE_NAMES[part].toLowerCase()}>
            {setup ? 'расстановка' : prep ? 'артподготовка' : `сутки · ${PHASE_NAMES[part].toLowerCase()}`}
          </Label>
        </div>
        {setup ? (
          side === 'defender' && (
            <div className="stat" title="Очки укреплений: окопы, ДОТы, мины, заграждения">
              <dd>{fortPointsOf(game) - fortPointsUsed(game)}</dd>
              <Label short="укреп.">укрепления</Label>
            </div>
          )
        ) : prep ? (
          <div className="stat stat--wide">
            <dd>1</dd>
            <dt>выстрел на батарею</dt>
          </div>
        ) : (
          <>
            <div className="stat" title="Снабжение: тратится на карты из руки">
              <dd>
                <IconSupply className="stat__icon" />
                {s.supply}
              </dd>
              <Label short="снабж.">снабжение</Label>
            </div>
            <div className="stat" title="Приказы: движение, атака, огонь, вылет, инженерные работы">
              <dd>{s.orders}</dd>
              <dt>приказы</dt>
            </div>
          </>
        )}
        <div className="stat" title="Боевой дух Атакующего и Обороны: при 0 сторона проигрывает. Падает за разбитые роты и за потерянные точки">
          <dd>
            <span className="stat__att">{view.morale.attacker}</span>
            <small>:</small>
            <span className="stat__def">{view.morale.defender}</span>
          </dd>
          <Label short="дух">боевой дух</Label>
        </div>
        {custom ? (
          <div className="stat" title={`Атакующий побеждает, если в конце раунда держит ${o.cityNeed} опорных пункта из 3 — клетки с золотым жетоном`}>
            <dd>
              <span className={o.city >= o.cityNeed ? 'stat__done' : ''}>{o.city}</span>
              <small>/{o.cityNeed}</small>
            </dd>
            <dt>опорные</dt>
          </div>
        ) : (
          <div className="stat" title={`Атакующий побеждает, если в конце раунда держит ${o.cityNeed} из 4 клеток города и хотя бы одну высоту`}>
            <dd>
              <span className={o.city >= o.cityNeed ? 'stat__done' : ''}>
                {o.city}/{o.cityNeed}
              </span>
              <small>·</small>
              <span className={o.heights >= 1 ? 'stat__done' : ''}>{o.heights}/1</span>
            </dd>
            <dt>город · высота</dt>
          </div>
        )}
      </dl>

      <div className="hud__actions">
        <button className="btn hud__menu" onClick={onMenu} aria-label="Меню партии" title="Меню партии">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    </header>
  );
}

export interface TurnBarProps {
  view: PlayerView;
  /** Сейчас решает бот или партия окончена: ход завершить нельзя. */
  locked: boolean;
  over: boolean;
  /** Клетки с ротами, которым ещё можно отдать приказ. */
  ready: number;
  /** О чём переспросить перед большой кнопкой: «Точно? …»; null — нажимается сразу. */
  confirm: string | null;
  /** Сколько советов есть на этот ход. */
  tips: number;
  onNext: () => void;
  /** Без этого свойства кнопки советов нет: они и так на виду. */
  onAdvice?: () => void;
  /** Рука закрыта панелью: вернуть её. cards — сколько в ней карт. */
  onCards?: () => void;
  cards: number;
  /** Расстановка обороны: открыть укрепления; points — сколько очков осталось. */
  forts?: { points: number; open: boolean; onToggle: () => void };
  onEndTurn: () => void;
  /** Отменить последний приказ; null — отменять нечего. Без этого свойства кнопки нет. */
  onUndo?: (() => void) | null;
  /** Показать прошлый ход ещё раз; null — показывать нечего. Без этого свойства кнопки нет. */
  onReplay?: (() => void) | null;
}

/** Кнопки хода: отмена, повтор, советы, следующая готовая рота и конец хода. */
export function TurnBar({ view, locked, over, ready, confirm, tips, onNext, onAdvice, onCards, cards, forts, onEndTurn, onUndo, onReplay }: TurnBarProps) {
  const [armed, setArmed] = useState(false);
  const playing = view.phase === 'play';
  // Конец хода с готовыми ротами переспрашиваем: на сенсоре легко задеть кнопку.
  const risky = !locked && confirm !== null;
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  useEffect(() => setArmed(false), [view.active, view.phase, confirm]);

  const label = over ? 'Партия окончена' : locked ? 'Ход бота…' : view.phase === 'setup' ? 'Готово' : view.phase === 'prep' ? 'Начать бой' : 'Завершить ход';
  return (
    <div className="turnbar">
      {onUndo !== undefined && (
        <button type="button" className="iconbtn" onClick={() => onUndo?.()} disabled={!onUndo} aria-label="Отменить приказ" title="Отменить последний приказ">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M8 5L4 9l4 4M4 9h10a5.5 5.5 0 0 1 0 11H9" />
          </svg>
        </button>
      )}
      {onReplay !== undefined && (
        <button
          type="button"
          className="iconbtn"
          onClick={() => onReplay?.()}
          disabled={!onReplay}
          aria-label="Повтор хода"
          title="Посмотреть прошлый ход ещё раз"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 12a8 8 0 1 0 2.6-5.9M4 4v5h5M10.5 9v6l4.5-3z" />
          </svg>
        </button>
      )}
      {onCards ? (
        <button type="button" className="iconbtn" onClick={onCards} aria-label="К картам" title="Закрыть панель и вернуться к картам">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M8 7h10v13H8zM5 17V4h10" />
          </svg>
          {cards > 0 && <b>{cards}</b>}
        </button>
      ) : (
        onAdvice && (
          <button type="button" className="iconbtn" onClick={onAdvice} aria-label="Советы на этот ход" title="Советы на этот ход">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3z" />
            </svg>
            {tips > 0 && <b>{tips}</b>}
          </button>
        )
      )}
      {forts && (
        <button
          type="button"
          className={`iconbtn iconbtn--forts${forts.open ? ' is-active' : ''}`}
          onClick={forts.onToggle}
          aria-pressed={forts.open}
          title="Окопы, ДОТы, мины и заграждения"
        >
          Укрепления <b>{forts.points}</b>
        </button>
      )}
      {playing && !locked && (
        <button type="button" className="iconbtn iconbtn--next" onClick={onNext} disabled={ready === 0} title="Показать следующую готовую роту">
          <span>Готовы</span> <b>{ready}</b>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M9 5l7 7-7 7" />
          </svg>
        </button>
      )}
      <button
        type="button"
        className={`btn btn--primary turnbar__end${armed ? ' is-armed' : ''}`}
        disabled={locked}
        onClick={() => {
          if (risky && !armed) {
            setArmed(true);
            return;
          }
          setArmed(false);
          onEndTurn();
        }}
      >
        {armed && confirm ? confirm : label}
      </button>
    </div>
  );
}

export const SPEEDS = [
  { id: 'slow', label: 'Медленно', delay: 1600 },
  { id: 'normal', label: 'Обычно', delay: 900 },
  { id: 'fast', label: 'Быстро', delay: 250 },
] as const;
export type SpeedId = (typeof SPEEDS)[number]['id'];

export interface BattleMenuProps {
  game: GameState;
  /** Чьими глазами смотрим: журнал копируется без чужих тайн. */
  viewer: Side;
  /** Есть бот: показывать скорость и паузу. */
  withBot: boolean;
  speed: SpeedId;
  onSpeed: (id: SpeedId) => void;
  paused: boolean;
  /** Без этого свойства паузы нет: ход противника ставится на паузу в самом показе. */
  onPause?: () => void;
  hints: boolean;
  onHints: () => void;
  showSupply: boolean;
  onToggleSupply: () => void;
  /** Нет — партию в файл не сохранить (бой операции). */
  onSave?: () => void;
  onCards: () => void;
  onRules: () => void;
  onExit: () => void;
  exitLabel?: string;
  /** Доиграть бой без игрока. */
  onAuto?: () => void;
  /** Тот же бой с самого начала; спрашиваем второе нажатие. */
  onRestart?: () => void;
  sound?: boolean;
  onSound?: () => void;
  onClose: () => void;
}

/** Меню партии: всё, что не нужно каждую секунду. */
export function BattleMenu(p: BattleMenuProps) {
  const first = useRef<HTMLButtonElement>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [restarting, setRestarting] = useState(false);

  // Журнал партии текстом — чтобы переслать разбор боя; если буфер обмена недоступен, скачиваем файлом.
  async function copyLog() {
    const lines = p.game.log.filter((e) => !e.only || e.only === p.viewer).map((e) => e.text);
    const text = [`Линия фронта · сид ${p.game.seed} · сутки ${timeOf(p.game).day}`, ...lines].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(`Скопировано строк: ${lines.length}. Вставьте в сообщение.`);
    } catch {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
      a.download = `журнал-${p.game.seed}.txt`;
      a.click();
      URL.revokeObjectURL(a.href);
      setCopied('Буфер обмена недоступен — журнал скачан файлом.');
    }
  }
  useEffect(() => {
    first.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && p.onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title" onClick={(e) => e.target === e.currentTarget && p.onClose()}>
      <div className="sheet__box">
        <header className="sheet__head">
          <div>
            <h2 id="sheet-title">Меню партии</h2>
            <p>
              Сценарий «{scenarioOf(p.game).name}» · {p.game.days === null ? 'без лимита' : `${p.game.days} суток`} · сид {p.game.seed}
            </p>
          </div>
          <button ref={first} className="btn btn--primary" onClick={p.onClose}>
            К бою
          </button>
        </header>

        {p.game.custom && (
          <div className="sheet__forces">
            <ForcesTable game={p.game} side={p.viewer} />
          </div>
        )}

        {p.withBot && (
          <div className="sheet__row">
            <span>{p.onPause ? 'Скорость бота' : 'Скорость показа'}</span>
            <span className="seg" role="group" aria-label={p.onPause ? 'Скорость бота' : 'Скорость показа'}>
              {SPEEDS.map((x) => (
                <button key={x.id} className={p.speed === x.id ? 'is-active' : ''} onClick={() => p.onSpeed(x.id)} aria-pressed={p.speed === x.id}>
                  {x.label}
                </button>
              ))}
              {p.onPause && (
                <button className={p.paused ? 'is-active' : ''} onClick={p.onPause} aria-pressed={p.paused}>
                  Пауза
                </button>
              )}
            </span>
          </div>
        )}
        <label className="sheet__row">
          <span>
            Подсказки
            <small>Что делать сейчас и на что обратить внимание</small>
          </span>
          <input type="checkbox" className="switch" checked={p.hints} onChange={p.onHints} />
        </label>
        <label className="sheet__row">
          <span>
            Клетки без снабжения
            <small>Штриховка на карте: там −1 к бою и потери ночью</small>
          </span>
          <input type="checkbox" className="switch" checked={p.showSupply} onChange={p.onToggleSupply} />
        </label>

        {p.onSound && (
          <label className="sheet__row">
            <span>
              Звук
              <small>Выстрелы, взрывы, моторы</small>
            </span>
            <input type="checkbox" className="switch" checked={!!p.sound} onChange={p.onSound} />
          </label>
        )}

        <div className="sheet__links">
          <button className="btn" onClick={p.onRules}>
            Правила
          </button>
          <button className="btn" onClick={p.onCards}>
            Карточки отрядов
          </button>
          <button className="btn" onClick={copyLog} title="Скопировать журнал боя текстом">
            Скопировать журнал
          </button>
          {p.onSave && (
            <button className="btn" onClick={p.onSave} title="Скачать партию файлом JSON — её можно загрузить в главном меню">
              Сохранить в файл
            </button>
          )}
          {p.onAuto && (
            <button className="btn" onClick={p.onAuto}>
              Доиграть автобоем
            </button>
          )}
          {p.onRestart && (
            <button className={`btn${restarting ? ' is-armed' : ''}`} onClick={() => (restarting ? p.onRestart!() : setRestarting(true))}>
              {restarting ? 'Точно? Ходы пропадут' : 'Начать бой заново'}
            </button>
          )}
          <button className="btn" onClick={p.onExit}>
            {p.exitLabel ?? 'Выйти в главное меню'}
          </button>
        </div>
        {copied && (
          <p className="sheet__note" role="status">
            {copied}
          </p>
        )}
        <p className="sheet__note">Партия сохраняется сама после каждого действия: {p.onSave ? 'из главного меню' : 'с карты операции'} её можно продолжить.</p>
      </div>
    </div>
  );
}
