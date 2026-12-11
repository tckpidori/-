import type { CardDef } from '../engine/types';
import { UNITS } from './units';

const tactics: CardDef[] = [
  {
    id: 'nightAttack',
    type: 'tactic',
    name: 'Ночная атака',
    cost: 1,
    text: 'В этот ход нет ночного штрафа к атаке, и все твои атаки получают +1.',
    scheme: 'nightAttack',
  },
  {
    id: 'smoke',
    type: 'tactic',
    name: 'Дымовая завеса',
    cost: 1,
    text: 'Своя клетка до твоего следующего хода: юниты скрыты, по ней нельзя стрелять и наносить авиаудары.',
    scheme: 'smoke',
  },
  {
    id: 'digIn',
    type: 'tactic',
    name: 'Окопаться',
    cost: 1,
    text: 'Положи окоп на свою клетку с пехотой. Приказ не тратится.',
    scheme: 'digIn',
  },
  {
    id: 'flank',
    type: 'tactic',
    name: 'Обходной манёвр',
    cost: 2,
    text: '+2 приказа в этот ход, но только для клеток в столбцах A, B, G и H.',
    scheme: 'flank',
  },
  {
    id: 'shootAndScoot',
    type: 'tactic',
    name: 'Смена огневой позиции',
    cost: 1,
    text: 'Одна батарея в этот ход может сдвинуться на 1 клетку после выстрела.',
    scheme: 'shootAndScoot',
  },
  {
    id: 'reserves',
    type: 'tactic',
    name: 'Подход резервов',
    cost: 0,
    text: 'Возьми 2 карты из основной колоды и получи +2 снабжения.',
    scheme: 'reserves',
  },
];

const reactions: CardDef[] = [
  {
    id: 'noStepBack',
    type: 'reaction',
    name: 'Ни шагу назад',
    cost: 1,
    text: '+2 к обороне. Защитники не отступают: клетку берут, только если все они уничтожены.',
    scheme: 'noStepBack',
  },
  {
    id: 'counterattack',
    type: 'reaction',
    name: 'Контратака',
    cost: 2,
    text: 'Если атака отбита, каждый атаковавший юнит получает ещё 1 урон.',
    scheme: 'counterattack',
  },
  {
    id: 'barrage',
    type: 'reaction',
    name: 'Заградительный огонь',
    cost: 1,
    text: '+3 к обороне. Нужна своя батарея, которая достаёт до клетки и ещё не поддерживала бой.',
    scheme: 'barrage',
  },
  {
    id: 'fallBack',
    type: 'reaction',
    name: 'Отход на запасные позиции',
    cost: 1,
    text: 'До боя защитники отходят без потерь. Противник занимает клетку.',
    scheme: 'fallBack',
  },
];

const unitCards: CardDef[] = Object.values(UNITS).map((u) => ({
  id: u.id,
  type: 'unit',
  name: u.name,
  cost: u.cost,
  text: u.text,
  unitId: u.id,
}));

export const CARD_LIST: CardDef[] = [...unitCards, ...tactics, ...reactions];
export const CARDS: Record<string, CardDef> = Object.fromEntries(CARD_LIST.map((c) => [c.id, c]));

/** Основная колода — 40 карт (раздел 4.4). */
export const MAIN_DECK: Record<string, number> = {
  rifle: 5,
  assault: 3,
  recon: 2,
  sapper: 2,
  atgun: 2,
  aagun: 1,
  lighttank: 2,
  mediumtank: 2,
  mortar: 2,
  divgun: 1,
  fighter: 1,
  attackplane: 1,
  reconplane: 1,
  nightAttack: 1,
  smoke: 2,
  digIn: 2,
  flank: 1,
  shootAndScoot: 1,
  decoy: 2,
  noStepBack: 1,
  counterattack: 2,
  barrage: 2,
  fallBack: 1,
};

/** Колода резерва — 15 карт, тянется только ночью. */
export const RESERVE_DECK: Record<string, number> = {
  howitzer: 2,
  rocket: 1,
  heavytank: 1,
  mediumtank: 2,
  bomber: 2,
  attackplane: 1,
  fighter: 1,
  divgun: 1,
  assault: 2,
  sapper: 1,
  reserves: 1,
};

export function deckSize(deck: Record<string, number>): number {
  return Object.values(deck).reduce((a, b) => a + b, 0);
}

/** Разворачивает состав колоды в список id карт. */
export function expandDeck(deck: Record<string, number>): string[] {
  return Object.entries(deck).flatMap(([id, n]) => Array.from({ length: n }, () => id));
}
