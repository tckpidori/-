import { CARDS } from '../data/cards';
import { RULES } from '../data/rules';
import {
  applyAction,
  attackTargets,
  cardCost,
  dashed,
  doubleOf,
  enemyOf,
  FIRE_RAID_DAMAGE,
  groundAt,
  hpAfterHit,
  interceptors,
  isAircraft,
  isNight,
  outcomeOf,
  REPAIR_HP,
  sortieTargets,
  STRAFE_DAMAGE,
  tacticArea,
  tacticTargets,
  tileOf,
  unitDef,
  type Action,
  type GameState,
} from '../engine/game';
import { previewCombat, type CombatPreview, type PlayerView } from '../engine/vision';
import { art } from './art';
import type { Verdict } from './MapBoard';

const companies = (n: number) =>
  `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'рота' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'роты' : 'рот'}`;

/** Почему тактику с целью сейчас некуда сыграть. */
export const NO_TARGET: Record<string, string> = {
  smoke: 'Нет ни одной своей роты на поле',
  digIn: 'Вся пехота уже в окопах',
  shootAndScoot: 'Сначала выстрелите: карта возвращает ход батарее, которая уже стреляла',
  breakthrough: 'Сначала сходите: карта возвращает ход ротам, которые уже действовали',
  fireRaid: 'Не видно ни одной клетки противника',
  scouts: 'Разведывать нечего',
  double: 'Нет роты, рядом с которой есть место',
  hospital: 'Вся пехота и все расчёты целы',
  repair: 'Все танки целы',
  minefield: 'Мины уже стоят на всех своих клетках',
};

/** Свои роты, которым карта вернёт ход, по клеткам. */
function spentAt(game: GameState, cardId: string): string[] {
  const guns = cardId === 'shootAndScoot';
  return [...tacticTargets(game, cardId)].map((k) => {
    const n = groundAt(game, k).filter((u) => (u.acted || dashed(game, u)) && (unitDef(game, u).kind === 'artillery') === guns).length;
    return `${k} (${companies(n)})`;
  });
}

/** Что карта даст прямо сейчас — числами, а не общими словами. С выбранной клеткой — про эту клетку. */
export function cardNow(game: GameState, view: PlayerView, cardId: string, target: string | null): string[] {
  const side = view.active;
  const own = view.sides[side];
  const area = target ? tacticArea(game, cardId, target) : [];
  switch (cardId) {
    case 'nightAttack': {
      const ready = game.units.filter((u) => u.side === side && !u.acted && !isAircraft(game, u) && attackTargets(game, [u.id]).size > 0).length;
      return [
        ready > 0 ? `Ударить сейчас могут ${companies(ready)}: каждая получит +1.` : 'Сейчас ударить некому: рядом с противником нет готовых рот.',
        ...(isNight(view) ? ['Ночной штраф −1 тоже пропадёт.'] : []),
      ];
    }
    case 'flank':
      return [`Приказов станет ${own.orders + 2} вместо ${own.orders}.`];
    case 'breakthrough':
    case 'shootAndScoot': {
      const lines = target
        ? [
            `Снова готовы: ${groundAt(game, target)
              .filter((u) => (u.acted || dashed(game, u)) && (unitDef(game, u).kind === 'artillery') === (cardId === 'shootAndScoot'))
              .map((u) => unitDef(game, u).title)
              .join(', ')}.`,
          ]
        : [`Можно вернуть ход: ${spentAt(game, cardId).join(', ') || 'пока некому'}.`];
      if (own.orders === 0) lines.push('Приказов не осталось: роты будут готовы, но ходить им нечем.');
      return lines;
    }
    case 'fireRaid': {
      if (!target) return [];
      const foes = view.units.filter((u) => u.at === target && u.side !== side && !(u.role && isAircraft(game, { side: u.side, role: u.role })));
      const known = foes.every((u) => u.hp !== null) ? foes.reduce((n, u) => n + (u.hp ?? 0), 0) : Infinity;
      const dmg = Math.min(FIRE_RAID_DAMAGE, known);
      return [
        foes.length === 0 ? 'Рот противника на клетке не видно.' : `На клетке ${companies(foes.length)}: снимет ${dmg} прочности, сначала с самой дорогой.`,
        foes.length === 0 ? '' : dmg === known ? 'Выбьет всех: клетку можно будет занять без боя.' : 'За каждую снятую прочность оборона роты ниже на 1.',
      ].filter(Boolean);
    }
    case 'scouts': {
      if (!target) return [];
      const hidden = view.units.filter((u) => u.side !== side && !u.role && area.includes(u.at)).length;
      const dark = area.filter((k) => !view.visible.has(k)).length;
      return [
        hidden > 0 ? `Вскроет рот под рубашкой: ${hidden}.` : '',
        dark > 0 ? `Откроет клеток, которых сейчас не видно: ${dark}. Кто там стоит, пока неизвестно.` : '',
        hidden + dark === 0 ? 'Здесь и так всё видно — выберите другую клетку.' : '',
      ].filter(Boolean);
    }
    case 'smoke':
      if (!target) return [];
      return [`Дым накроет ${area.join(', ')}: в нём ${companies(area.reduce((n, k) => n + groundAt(game, k).length, 0))}.`];
    case 'digIn':
      return target ? [`Окопы появятся на ${area.join(', ')}: оборона +1, урон от огня −1.`] : [];
    case 'double': {
      const twin = target ? doubleOf(game, target, side) : null;
      if (!twin) return [];
      const def = unitDef(game, twin.unit);
      return [`${def.title} (прочность ${twin.unit.hp} из ${def.hp}) появится на ${twin.at} и сможет действовать со следующего хода.`];
    }
    case 'hospital':
    case 'repair': {
      if (!target) return [];
      const hurt = area
        .flatMap((k) => groundAt(game, k))
        .filter((u) => u.side === side && (unitDef(game, u).kind === 'vehicle') === (cardId === 'repair'))
        .map((u) => {
          const def = unitDef(game, u);
          return { title: def.title, from: u.hp, to: cardId === 'hospital' ? def.hp : Math.min(def.hp, u.hp + REPAIR_HP), battered: u.battered };
        })
        .filter((u) => u.to > u.from || u.battered);
      return hurt.map((u) => (u.to > u.from ? `${u.title}: прочность ${u.from} → ${u.to}.` : `${u.title}: снова в порядке, штраф −1 снят.`));
    }
    case 'march':
      return [`Приказов станет ${own.orders + 1} вместо ${own.orders}, каждая рота пройдёт на клетку дальше.`];
    case 'secondSortie': {
      const planes = game.units.filter((u) => u.side === side && u.acted && isAircraft(game, u)).map((u) => unitDef(game, u).title);
      return [`Снова полетят: ${planes.join(', ')}.`];
    }
    case 'sabotage':
      return ['В свой следующий ход противник сделает на 2 приказа меньше и получит на 2 ⛽ меньше.'];
    case 'minefield':
      return target ? [`Мины появятся на ${area.join(', ')}. Противник их не увидит.`] : [];
    case 'reserves': {
      const deck = game.cards[side].deck.filter((id) => CARDS[id].type === 'unit').length;
      return [`Рот в колоде: ${deck}. Снабжения станет ${Math.min(RULES.supplyCap, own.supply + 3)} вместо ${own.supply}.`];
    }
    default:
      return [];
  }
}

export function verdictOf(p: CombatPreview): Verdict {
  const wins = (d: number) => ['broken', 'rout'].includes(outcomeOf(p.attack - d));
  return wins(p.defenseMax) ? 'win' : wins(p.defenseMin) ? 'risk' : 'lose';
}

/** Чем усилить уже выбранную атаку: карта из руки или штурмовка истребителем. */
export interface Boost {
  key: string;
  title: string;
  /** Цена словами: «2 ⛽», «1 приказ». */
  price: string;
  /** Что изменится в прогнозе. */
  gain: string;
  verdict: Verdict;
  art?: string;
  action: Action;
}

const range = (a: number, b: number) => (a === b ? `${a}` : `${a}–${b}`);

/**
  Прогноз с каждым усилением считается по тому, что игрок видит: прикидка на настоящем состоянии
  выдала бы скрытые роты.
*/
export function attackBoosts(
  game: GameState,
  view: PlayerView,
  target: string,
  p: CombatPreview,
  again: (view: PlayerView) => ReturnType<typeof previewCombat>,
  sources: number,
): Boost[] {
  const side = view.active;
  const own = view.sides[side];
  const out: Boost[] = [];
  // Скрытая рота на клетке: кому достанется урон, неизвестно, поэтому прогноз не трогаем.
  const hit = (amount: number, air = false): PlayerView | null => {
    if (p.unknown > 0) return null;
    const hp = hpAfterHit(game, target, amount, air);
    return { ...view, units: view.units.map((u) => (hp.has(u.id) ? { ...u, hp: hp.get(u.id)! } : u)).filter((u) => u.hp !== 0) };
  };
  /** Удар никого не оставит: атаковать будет некого, клетку занимают обычным движением. */
  const cleared = (v: PlayerView | null) =>
    !!v && !v.units.some((u) => u.at === target && u.side !== side && !(u.role && isAircraft(game, { side: u.side, role: u.role })));
  const CLEARED = 'выбьет всех: клетку можно занять без боя';
  const gain = (q: CombatPreview) =>
    [
      q.attack !== p.attack ? `атака ${p.attack} → ${q.attack}` : '',
      q.defenseMax !== p.defenseMax || q.defenseMin !== p.defenseMin
        ? `оборона ${range(p.defenseMin, p.defenseMax)} → ${range(q.defenseMin, q.defenseMax)}`
        : '',
    ]
      .filter(Boolean)
      .join(', ');

  const seen = new Set<string>();
  for (const c of view.hand) {
    if (seen.has(c.cardId) || CARDS[c.cardId].type !== 'tactic') continue;
    const cost = cardCost(game, side, c);
    if (cost > own.supply) continue;
    let after: PlayerView | null = null;
    let at: string | undefined;
    if (c.cardId === 'nightAttack' && !view.nightAttack) after = { ...view, nightAttack: true };
    if (c.cardId === 'flank' && !view.flankAttack && p.angle.flank + p.angle.rear > 0) after = { ...view, flankAttack: true };
    if (c.cardId === 'fireRaid' && tacticTargets(game, 'fireRaid', view.visible).has(target)) {
      after = hit(FIRE_RAID_DAMAGE) ?? view;
      at = target;
    }
    const scouting = c.cardId === 'scouts' && p.unknown > 0;
    if (!after && !scouting) continue;
    const empty = cleared(after);
    const q = after && !empty ? again(after) : p;
    const change = empty
      ? CLEARED
      : scouting
        ? 'вскроет скрытые роты: прогноз станет точным'
        : gain(q) || (at && p.unknown > 0 ? `снимет до ${FIRE_RAID_DAMAGE} прочности` : '');
    if (!change) continue;
    seen.add(c.cardId);
    out.push({
      key: c.uid,
      title: CARDS[c.cardId].name,
      price: `${cost} ⛽`,
      gain: change,
      verdict: empty ? 'win' : verdictOf(q),
      art: art(`cards/tac_${c.cardId}.webp`),
      action: { type: 'play', uid: c.uid, ...(at || scouting ? { target } : {}) },
    });
  }

  // Под чужим патрулём истребитель примет бой и до клетки может не дойти — точного прогноза нет.
  if (own.orders > sources && interceptors(game, enemyOf(side), target).length === 0) {
    const fighter = game.units.find(
      (u) => u.side === side && !u.acted && unitDef(game, u).airRole === 'fighter' && sortieTargets(game, [u.id], view.visible).has(target),
    );
    const after = hit(STRAFE_DAMAGE, true);
    const empty = cleared(after);
    const q = empty ? p : again(after ?? view);
    const change = (empty && CLEARED) || gain(q) || (p.unknown > 0 ? `снимет ${STRAFE_DAMAGE} прочности` : '');
    if (fighter && change) {
      out.push({
        key: fighter.id,
        title: `Штурмовка: ${unitDef(game, fighter).title}`,
        price: '1 приказ',
        gain: change,
        verdict: empty ? 'win' : verdictOf(q),
        art: art(`cards/${own.nation}_fighter.webp`),
        action: { type: 'sortie', unitIds: [fighter.id], target },
      });
    }
  }
  return out;
}

export interface ReplyForecast {
  /** Останется ли клетка за защитником. */
  held: boolean;
  /** «атака 8 против 6»; пусто, если до боя не дошло. */
  numbers: string;
  /** Потерянная прочность и погибшие роты: свои и противника. */
  own: { hp: number; dead: number };
  foe: { hp: number; dead: number };
}

/** Бой без кубиков, поэтому исход каждого ответа можно показать точно ещё до выбора. */
export function replyForecast(game: GameState, uid: string | null): ReplyForecast {
  const target = game.pending!.action.target;
  const side = enemyOf(game.active);
  const next = applyAction(game, { type: 'react', uid });
  const after = new Map(next.units.map((u) => [u.id, u.hp]));
  const lost = { own: { hp: 0, dead: 0 }, foe: { hp: 0, dead: 0 } };
  for (const u of game.units) {
    const hp = Math.max(0, after.get(u.id) ?? 0);
    if (hp >= u.hp) continue;
    const l = u.side === side ? lost.own : lost.foe;
    l.hp += u.hp - hp;
    if (hp === 0) l.dead += 1;
  }
  const nums = next.log
    .slice(game.log.length)
    .map((e) => e.text.match(/атака (\d+).*? против (\d+)/))
    .find(Boolean);
  return { held: tileOf(next, target).owner === side, numbers: nums ? `атака ${nums[1]} против ${nums[2]}` : '', ...lost };
}
