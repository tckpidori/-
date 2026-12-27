import type { CSSProperties, ReactNode } from 'react';
import { CARDS } from '../data/cards';
import { RULES } from '../data/rules';
import { commandedUnit } from '../data/commanders';
import { nationalUnit, type NationId } from '../data/nations';
import { cardCost, fieldCount, type CardInst, type GameState, type SideState, type Unit } from '../engine/game';
import type { PlayerView } from '../engine/vision';
import { art } from './art';
import type { CardDrag } from './cardDrag';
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
function CardNums({ army, role }: { army: SideState; role: string }) {
  const u = commandedUnit(army, role);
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

export interface HandProps {
  view: PlayerView;
  selected: string | null;
  /** Почему карту сейчас нельзя разыграть (или null). */
  blockOf: (card: CardInst) => string | null;
  onSelect: (uid: string | null) => void;
  drag: CardDrag;
}

/** Все карты видны сразу, без прокрутки: чем их больше, тем они уже. */
const grid = (n: number) => ({ className: `hand__cards${n > 8 ? ' is-many' : ''}`, style: { '--n': n } as CSSProperties });

/** Рука: нажатие показывает карту, а перетащив, её можно положить прямо на клетку. */
export function Hand({ view, selected, blockOf, onSelect, drag }: HandProps) {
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
        <ul {...grid(view.hand.length)}>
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
                  onClick={() => !drag.moved() && onSelect(selected === card.uid ? null : card.uid)}
                  {...drag.grip(card.uid, info)}
                  title={block ? `${info.text}\n\n${block}` : info.text}
                  aria-pressed={selected === card.uid}
                >
                  <span className="hcard__cost">{cardCost(view, side, card)}</span>
                  {reply && <span className="hcard__ribbon">в ход врага</span>}
                  <span className="hcard__foot">
                    <span className="hcard__title">{info.title}</span>
                    {def.type === 'unit' ? <CardNums army={view.sides[side]} role={def.unitId!} /> : <span className="hcard__short">{def.short}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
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
  drag: CardDrag;
  /** Поставить оставшихся за игрока. */
  onAuto: () => void;
  onRecallAll: () => void;
}

/** Что сейчас важно знать о расстановке. */
export function benchNote(game: GameState): string {
  const bench = game.bench!;
  const room = bench.limit - fieldCount(game, bench.side);
  if (bench.units.length === 0) return 'Все роты на поле. Любую можно перетащить на другую клетку.';
  if (room <= 0) return 'Поле заполнено. Остальные придут картами во время боя.';
  if (room === bench.limit) return 'Перетащите роту на жёлтую клетку. Можно и нажатиями: рота, потом клетка.';
  const spare = bench.units.length - room;
  return `Роты на поле тоже перетаскиваются: на другую клетку или в резерв.${spare > 0 ? ` Не поместятся: ${spare}, они придут картами.` : ''}`;
}

/** Роты дивизии перед боем: игрок сам ставит каждую на поле. */
export function BenchHand({ game, selected, onSelect, drag, onAuto, onRecallAll }: BenchHandProps) {
  const bench = game.bench!;
  const nation = game.sides[bench.side].nation;
  const placed = fieldCount(game, bench.side);
  const room = Math.max(0, bench.limit - placed);
  const groups = benchGroups(bench.units, nation);
  return (
    <section className="hand hand--bench" aria-label="Роты для расстановки">
      <header className="bench__head">
        <p className="bench__count">
          <span className="bench__word">На поле </span>
          <b>{placed}</b> из {bench.limit}
        </p>
        <div className="bench__actions">
          {room > 0 && bench.units.length > 0 && (
            <button type="button" className="btn btn--small" onClick={onAuto}>
              {placed === 0 ? 'Расставить' : 'Остальных'} за меня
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
        <ul {...grid(groups.length)}>
          {groups.map((g) => {
            const u = nationalUnit(nation, g.role);
            const one = g.units[0];
            const picture = art(`cards/${nation}_${g.role}.webp`);
            return (
              <li key={g.key}>
                <button
                  className={`hcard hcard--${u.kind}${selected === g.key ? ' is-selected' : ''}${room === 0 ? ' is-blocked' : ''}${g.units.length > 1 ? ' is-stack' : ''}`}
                  style={picture ? { backgroundImage: `url(${picture})` } : undefined}
                  onClick={() => !drag.moved() && onSelect(selected === g.key ? null : g.key)}
                  {...drag.grip(g.key, { title: u.title, art: picture, category: u.kind })}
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
                    <CardNums army={game.sides[bench.side]} role={g.role} />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
