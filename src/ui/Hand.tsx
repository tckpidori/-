import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { CARDS } from '../data/cards';
import { RULES } from '../data/rules';
import { nationalUnit, type NationId } from '../data/nations';
import { cardCost, fieldCount, fortPointsOf, fortPointsUsed, type CardInst, type GameState, type Unit } from '../engine/game';
import type { PlayerView } from '../engine/vision';
import { art } from './art';
import { IconAttack, IconDefense, IconFire, IconMove, IconRange, IconStrike } from './icons';

const TYPE_NAMES = { unit: 'Юнит', tactic: 'Тактика', reaction: 'Ответ на атаку' } as const;

/** Заголовок, категория и текст карты для стороны. */
export function cardInfo(view: Pick<PlayerView, 'sides'>, side: PlayerView['viewer'], card: CardInst) {
  const def = CARDS[card.cardId];
  if (def.type === 'unit') {
    const u = nationalUnit(view.sides[side].nation, def.unitId!);
    return { title: u.title, sub: u.subtitle, text: u.text, category: u.kind, type: def.type, art: art(`cards/${view.sides[side].nation}_${def.unitId}.webp`) };
  }
  return { title: def.name, sub: TYPE_NAMES[def.type], text: def.text, category: def.type, type: def.type, art: art(`cards/tac_${card.cardId}.webp`) };
}

/** Главные числа роты прямо на карте в руке. */
function CardNums({ nation, role }: { nation: NationId; role: string }) {
  const u = nationalUnit(nation, role);
  const items: [ReactNode, number | null | undefined, string][] =
    u.kind === 'artillery'
      ? [
          [<IconFire />, u.fire, 'огонь'],
          [<IconRange />, u.range, 'дальность'],
        ]
      : u.kind === 'aircraft'
        ? [
            [<IconStrike />, u.strike, 'удар'],
            [<IconRange />, u.radius, 'радиус'],
          ]
        : [
            [<IconAttack />, u.attack, 'атака'],
            [<IconDefense />, u.defense, 'оборона'],
            [<IconMove />, u.move, 'ход'],
          ];
  return (
    <span className="hcard__nums">
      {items.map(([icon, value, label]) => (
        <span key={label} title={label}>
          {icon}
          {value ?? '—'}
        </span>
      ))}
    </span>
  );
}

interface Ghost {
  title: string;
  art: string | null;
  category: string;
  x: number;
  y: number;
}

/** Вытянуть карту вверх из руки и отпустить над клеткой; вбок рука прокручивается. */
function useCardDrag(onSelect: (id: string) => void, onCarry: (on: boolean) => void, onDrop: (x: number, y: number) => void) {
  const start = useRef<{ id: number; x: number; y: number; on: boolean } | null>(null);
  const swallow = useRef(false);
  const [ghost, setGhost] = useState<Ghost | null>(null);

  const drag = (id: string, info: Pick<Ghost, 'title' | 'art' | 'category'>, blocked: boolean) => ({
    onPointerDown: (e: ReactPointerEvent) => {
      if (blocked || (e.pointerType === 'mouse' && e.button !== 0)) return;
      start.current = { id: e.pointerId, x: e.clientX, y: e.clientY, on: false };
    },
    onPointerMove: (e: ReactPointerEvent) => {
      const s = start.current;
      if (!s || s.id !== e.pointerId) return;
      if (!s.on) {
        const up = s.y - e.clientY;
        if (up < 12 || up < Math.abs(e.clientX - s.x)) return;
        s.on = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        onSelect(id);
        onCarry(true);
      }
      setGhost({ title: info.title, art: info.art, category: info.category, x: e.clientX, y: e.clientY });
    },
    onPointerUp: (e: ReactPointerEvent) => {
      const s = start.current;
      start.current = null;
      if (!s?.on) return;
      setGhost(null);
      onCarry(false);
      swallow.current = true;
      setTimeout(() => (swallow.current = false), 0);
      onDrop(e.clientX, e.clientY);
    },
    onPointerCancel: () => {
      start.current = null;
      setGhost(null);
      onCarry(false);
    },
  });

  const shown = ghost && (
    <span
      className={`hcard hcard--ghost hcard--${ghost.category}`}
      style={{ left: ghost.x, top: ghost.y, ...(ghost.art ? { backgroundImage: `url(${ghost.art})` } : {}) }}
      aria-hidden="true"
    >
      <span className="hcard__title">{ghost.title}</span>
    </span>
  );
  return { drag, swallow, ghost: shown };
}

export interface HandProps {
  view: PlayerView;
  selected: string | null;
  /** Почему карту сейчас нельзя разыграть (или null). */
  blockOf: (card: CardInst) => string | null;
  onSelect: (uid: string | null) => void;
  /** Карту вытянули из руки и отпустили в этой точке экрана. */
  onDrop: (x: number, y: number) => void;
  /** Карту сейчас несут на поле. */
  onCarry: (on: boolean) => void;
}

/** Рука лежит поверх карты. Нажатие выбирает карту, а потянув вверх, её можно положить прямо на клетку. */
export function Hand({ view, selected, blockOf, onSelect, onDrop, onCarry }: HandProps) {
  const { drag, swallow, ghost } = useCardDrag(onSelect, onCarry, onDrop);
  const side = view.viewer;
  const counts = view.cardCounts[side];
  const limited = view.hand.filter((c) => !c.free).length;
  return (
    <section className="hand" aria-label="Рука">
      <header className="hand__head">
        <h2>Рука</h2>
        <p>
          <b className={limited > RULES.handLimit ? 'is-over' : ''}>
            {limited}/{RULES.handLimit}
          </b>
          {limited > RULES.handLimit && ' — лишние уйдут в сброс'}
          <span className="hand__decks">
            {' '}
            · колода {counts.deck} · резерв {counts.reserve}
          </span>
        </p>
      </header>
      {view.hand.length === 0 ? (
        <p className="hand__empty">Карт нет. В начале хода приходят 2 карты.</p>
      ) : (
        <ul className="hand__cards">
          {view.hand.map((card) => {
            const info = cardInfo(view, side, card);
            const def = CARDS[card.cardId];
            const block = blockOf(card);
            // Реакция не «недоступна», а ждёт чужого хода: гасить её нельзя, иначе кажется сломанной.
            const reply = info.type === 'reaction';
            return (
              <li key={card.uid}>
                <button
                  className={`hcard hcard--${info.category}${selected === card.uid ? ' is-selected' : ''}${block && !reply ? ' is-blocked' : ''}${card.free ? ' is-free' : ''}`}
                  style={info.art ? { backgroundImage: `url(${info.art})` } : undefined}
                  onClick={() => !swallow.current && onSelect(selected === card.uid ? null : card.uid)}
                  {...drag(card.uid, info, !!block)}
                  title={block ? `${info.text}\n\n${block}` : info.text}
                  aria-pressed={selected === card.uid}
                >
                  <span className="hcard__cost">{cardCost(view, side, card)}</span>
                  {reply && <span className="hcard__ribbon">в ход врага</span>}
                  <span className="hcard__foot">
                    <span className="hcard__title">{info.title}</span>
                    {def.type === 'unit' ? <CardNums nation={view.sides[side].nation} role={def.unitId!} /> : <span className="hcard__short">{def.short}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {ghost}
    </section>
  );
}

/* — Расстановка: роты ждут внизу экрана — */

export interface BenchGroup {
  key: string;
  role: string;
  units: Unit[];
}

const KIND_ORDER = ['infantry', 'gun', 'vehicle', 'artillery', 'decoy', 'aircraft'];

/** Одинаковые роты лежат стопкой. */
export function benchGroups(units: Unit[], nation: NationId): BenchGroup[] {
  const out = new Map<string, BenchGroup>();
  for (const u of units) {
    const key = benchKeyOf(u);
    const g = out.get(key);
    if (g) g.units.push(u);
    else out.set(key, { key, role: u.role, units: [u] });
  }
  const place = (g: BenchGroup) => KIND_ORDER.indexOf(nationalUnit(nation, g.role).kind);
  return [...out.values()].sort((a, b) => place(a) - place(b) || a.role.localeCompare(b.role));
}

export const benchKeyOf = (u: Unit) => `${u.role}:${u.hp}:${u.veteran ? 'v' : ''}`;

export interface BenchHandProps {
  game: GameState;
  selected: string | null;
  onSelect: (key: string | null) => void;
  onDrop: (x: number, y: number) => void;
  onCarry: (on: boolean) => void;
  /** Поставить оставшихся за игрока. */
  onAuto: () => void;
  onRecallAll: () => void;
  /** Только у обороны: открыть укрепления. */
  onForts: (() => void) | null;
  fortsOpen: boolean;
}

/** Роты дивизии перед боем: игрок сам ставит каждую на поле. */
export function BenchHand({ game, selected, onSelect, onDrop, onCarry, onAuto, onRecallAll, onForts, fortsOpen }: BenchHandProps) {
  const { drag, swallow, ghost } = useCardDrag(onSelect, onCarry, onDrop);
  const bench = game.bench!;
  const nation = game.sides[bench.side].nation;
  const placed = fieldCount(game, bench.side);
  const room = Math.max(0, bench.limit - placed);
  const spare = Math.max(0, bench.units.length - room);
  const groups = benchGroups(bench.units, nation);
  return (
    <section className="hand hand--bench" aria-label="Роты для расстановки">
      <header className="bench__head">
        <p className="bench__count">
          На поле <b>{placed}</b> из {bench.limit}
        </p>
        <p className="bench__note">
          {room === 0
            ? bench.units.length > 0
              ? 'Поле заполнено. Остальные придут картами во время боя.'
              : 'Все роты на поле.'
            : placed === 0
              ? 'Нажмите на роту, потом на жёлтую клетку — или перетащите её на поле.'
              : spare > 0
                ? `Не поместятся: ${spare}, они придут картами.`
                : 'Кого не поставите — придут картами во время боя.'}
        </p>
        <div className="bench__actions">
          {onForts && (
            <button type="button" className={`btn btn--small${fortsOpen ? ' is-active' : ''}`} onClick={onForts} aria-pressed={fortsOpen}>
              Укрепления · {fortPointsOf(game) - fortPointsUsed(game)}
            </button>
          )}
          {room > 0 && bench.units.length > 0 && (
            <button type="button" className="btn btn--small" onClick={onAuto}>
              {placed === 0 ? 'Расставить за меня' : 'Остальных — за меня'}
            </button>
          )}
          {placed > 0 && (
            <button type="button" className="btn btn--small" onClick={onRecallAll}>
              Снять всех
            </button>
          )}
        </div>
      </header>
      {groups.length > 0 && (
        <ul className="hand__cards">
          {groups.map((g) => {
            const u = nationalUnit(nation, g.role);
            const one = g.units[0];
            const picture = art(`cards/${nation}_${g.role}.webp`);
            return (
              <li key={g.key}>
                <button
                  className={`hcard hcard--${u.kind}${selected === g.key ? ' is-selected' : ''}${room === 0 ? ' is-blocked' : ''}${g.units.length > 1 ? ' is-stack' : ''}`}
                  style={picture ? { backgroundImage: `url(${picture})` } : undefined}
                  onClick={() => !swallow.current && onSelect(selected === g.key ? null : g.key)}
                  {...drag(g.key, { title: u.title, art: picture, category: u.kind }, room === 0)}
                  title={`${u.title} · ${u.subtitle}\n${u.text}`}
                  aria-pressed={selected === g.key}
                  aria-label={`${u.title}, ${g.units.length} шт., прочность ${one.hp} из ${u.hp}`}
                >
                  {g.units.length > 1 && <span className="hcard__count">×{g.units.length}</span>}
                  {(one.hp < u.hp || one.veteran) && (
                    <span className="hcard__ribbon">
                      {one.veteran && 'ветераны'}
                      {one.veteran && one.hp < u.hp && ' · '}
                      {one.hp < u.hp && `${one.hp}/${u.hp}`}
                    </span>
                  )}
                  <span className="hcard__foot">
                    <span className="hcard__title">{u.title}</span>
                    <CardNums nation={nation} role={g.role} />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {ghost}
    </section>
  );
}
