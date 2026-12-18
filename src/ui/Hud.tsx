import { useEffect, useRef, useState } from 'react';
import { PHASE_NAMES, RULES } from '../data/rules';
import { STANDARD } from '../data/scenarios/standard';
import { fortPointsUsed, objectiveStatus, timeOf, type GameState } from '../engine/game';
import { WEATHER_NAMES, WEATHER_NOTES } from '../engine/random';
import type { Side } from '../engine/types';
import type { PlayerView } from '../engine/vision';
import { IconSupply } from './icons';

export interface HudProps {
  game: GameState;
  view: PlayerView;
  /** Кто сейчас решает и как это назвать: «Ваш ход», «Ходит бот»… */
  who: string;
  actor: Side;
  /** Сейчас решает бот: кнопка хода недоступна. */
  locked: boolean;
  onEndTurn: () => void;
  onMenu: () => void;
}

/** Строка состояния над картой: чей ход, время, ресурсы, цель и «Завершить ход». */
export function Hud({ game, view, who, actor, locked, onEndTurn, onMenu }: HudProps) {
  const side = view.viewer;
  const s = view.sides[side];
  const { day, part } = timeOf(view);
  const o = objectiveStatus(game);
  const setup = view.phase === 'setup';
  const prep = view.phase === 'prep';
  const endLabel = setup ? 'Готово' : prep ? 'Начать бой' : 'Завершить ход';
  const flank = side === view.active ? view.flankOrders : 0;

  return (
    <header className="hud">
      <div className="hud__lead">
        <span className={`hud__who hud__who--${actor}`}>{who}</span>
        <span className={`hud__weather hud__weather--${view.weather}`} title={WEATHER_NOTES[view.weather]}>
          {WEATHER_NAMES[view.weather]}
        </span>
      </div>

      <dl className="hud__stats">
        <div
          className={`stat${part === 2 && !setup && !prep ? ' stat--night' : ''}`}
          title={part === 2 ? 'Ночь: атаки −1, обзор 1, авиация не летает' : undefined}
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
          <dt>{setup ? 'расстановка' : prep ? 'артподготовка' : `сутки · ${PHASE_NAMES[part].toLowerCase()}`}</dt>
        </div>
        {setup ? (
          side === 'defender' && (
            <div className="stat" title="Очки укреплений: окопы, ДОТы, мины, заграждения">
              <dd>{RULES.fortificationPoints - fortPointsUsed(game)}</dd>
              <dt>укрепления</dt>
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
              <dt>снабжение</dt>
            </div>
            <div className="stat" title="Приказы: движение, атака, огонь, вылет, инженерные работы">
              <dd>
                {s.orders}
                {flank > 0 && <small>+{flank}</small>}
              </dd>
              <dt>приказы</dt>
            </div>
          </>
        )}
        <div className="stat" title="Боевой дух Атакующего и Обороны: при 0 сторона проигрывает">
          <dd>
            <span className="stat__att">{view.morale.attacker}</span>
            <small>:</small>
            <span className="stat__def">{view.morale.defender}</span>
          </dd>
          <dt>боевой дух</dt>
        </div>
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
      </dl>

      <div className="hud__actions">
        <button className="btn btn--primary hud__end" onClick={onEndTurn} disabled={locked}>
          {locked ? 'Ход бота…' : endLabel}
        </button>
        <button className="btn hud__menu" onClick={onMenu} aria-label="Меню партии" title="Меню партии">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    </header>
  );
}

export const SPEEDS = [
  { id: 'slow', label: 'Медленно', delay: 900 },
  { id: 'normal', label: 'Обычно', delay: 350 },
  { id: 'fast', label: 'Быстро', delay: 60 },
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
  onPause: () => void;
  hints: boolean;
  onHints: () => void;
  showSupply: boolean;
  onToggleSupply: () => void;
  onSave: () => void;
  onCards: () => void;
  onRules: () => void;
  onExit: () => void;
  onClose: () => void;
}

/** Меню партии: всё, что не нужно каждую секунду. */
export function BattleMenu(p: BattleMenuProps) {
  const first = useRef<HTMLButtonElement>(null);
  const [copied, setCopied] = useState<string | null>(null);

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
              Сценарий «{STANDARD.name}» · {p.game.days === null ? 'без лимита' : `${p.game.days} суток`} · сид {p.game.seed}
            </p>
          </div>
          <button ref={first} className="btn btn--primary" onClick={p.onClose}>
            К бою
          </button>
        </header>

        {p.withBot && (
          <div className="sheet__row">
            <span>Скорость бота</span>
            <span className="seg" role="group" aria-label="Скорость бота">
              {SPEEDS.map((x) => (
                <button key={x.id} className={p.speed === x.id ? 'is-active' : ''} onClick={() => p.onSpeed(x.id)} aria-pressed={p.speed === x.id}>
                  {x.label}
                </button>
              ))}
              <button className={p.paused ? 'is-active' : ''} onClick={p.onPause} aria-pressed={p.paused}>
                Пауза
              </button>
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
          <button className="btn" onClick={p.onSave} title="Скачать партию файлом JSON — её можно загрузить в главном меню">
            Сохранить в файл
          </button>
          <button className="btn" onClick={p.onExit}>
            Выйти в главное меню
          </button>
        </div>
        {copied && (
          <p className="sheet__note" role="status">
            {copied}
          </p>
        )}
        <p className="sheet__note">Партия сохраняется сама после каждого действия: из главного меню её можно продолжить.</p>
      </div>
    </div>
  );
}
