import type { CardDef, Side } from '../engine/types';
import { UNITS } from './units';

const tactics: CardDef[] = [
  {
    id: 'nightAttack',
    type: 'tactic',
    name: 'Внезапная атака',
    cost: 2,
    short: '+1 каждой роте, без ответа',
    text: 'До конца хода каждая ваша атакующая рота получает +1, ночного штрафа нет, а противник не может ответить картой.',
  },
  {
    id: 'flank',
    type: 'tactic',
    name: 'Обходной манёвр',
    cost: 2,
    short: '+2 приказа',
    text: 'Сразу +2 приказа. До конца хода каждая рота, бьющая с фланга или с тыла, получает ещё +1 к атаке.',
  },
  {
    id: 'breakthrough',
    type: 'tactic',
    name: 'Развить успех',
    cost: 2,
    short: 'роты ходят ещё раз',
    text: 'Все роты на выбранной клетке, которые уже действовали, снова готовы: могут идти и атаковать в этот же ход.',
  },
  {
    id: 'fireRaid',
    type: 'tactic',
    name: 'Артналёт',
    cost: 2,
    short: '−2 прочности врагу',
    text: 'Удар по видимой клетке противника: −2 прочности, укрытия не спасают. За каждую потерянную прочность оборона роты ниже на 1.',
  },
  {
    id: 'shootAndScoot',
    type: 'tactic',
    name: 'Смена огневой позиции',
    cost: 1,
    short: 'батарея стреляет ещё раз',
    text: 'Батареи на выбранной клетке снова готовы: могут выстрелить второй раз или уехать в этот же ход.',
  },
  {
    id: 'scouts',
    type: 'tactic',
    name: 'Разведгруппа',
    cost: 1,
    short: 'вскрыть квадрат 3×3',
    text: 'Открывает квадрат 3×3 до конца следующего хода противника. Все его роты там вскрыты: прогноз атаки станет точным.',
  },
  {
    id: 'smoke',
    type: 'tactic',
    name: 'Дымовая завеса',
    cost: 1,
    short: 'скрыть клетку и соседние',
    text: 'Дым накрывает вашу клетку и соседние с ней свои. До вашего следующего хода роты в дыму скрыты, по ним нельзя стрелять и бить с воздуха.',
  },
  {
    id: 'digIn',
    type: 'tactic',
    name: 'Окопаться',
    cost: 1,
    short: 'окопы здесь и рядом',
    text: 'Окоп на выбранной клетке и на соседних своих, где стоит пехота: оборона +1, урон от огня −1, но не ниже 1.',
  },
  {
    id: 'reserves',
    type: 'tactic',
    name: 'Подход резервов',
    cost: 0,
    short: '2 роты и +3 снабжения',
    text: 'Возьмите из колоды две роты и +3 снабжения. В этот ход можно выложить на одну роту больше. Карта уходит из игры.',
  },
  {
    id: 'double',
    type: 'tactic',
    name: 'Сводная рота',
    cost: 3,
    short: 'дубль роты на карте',
    text: 'Рядом с самой сильной ротой клетки встаёт такая же — с той же прочностью. Действует со следующего хода и до конца боя. Батареи не дублируются. Карта уходит из игры.',
  },
  {
    id: 'hospital',
    type: 'tactic',
    name: 'Полевой госпиталь',
    cost: 1,
    short: 'лечит роты здесь и рядом',
    text: 'Пехота, орудия и батареи на выбранной клетке и на соседних своих снова целые. Потрёпанные приходят в порядок.',
  },
  {
    id: 'repair',
    type: 'tactic',
    name: 'Ремонтная бригада',
    cost: 1,
    short: 'танкам +2 прочности',
    text: 'Танки на выбранной клетке и на соседних своих: +2 прочности каждой роте. Потрёпанные приходят в порядок.',
  },
  {
    id: 'march',
    type: 'tactic',
    name: 'Форсированный марш',
    cost: 1,
    short: 'все роты ходят на 1 дальше',
    text: 'До конца хода каждая ваша рота проходит на одну клетку дальше. Сразу +1 приказ.',
  },
  {
    id: 'secondSortie',
    type: 'tactic',
    name: 'Второй вылет',
    cost: 1,
    short: 'самолёты летят ещё раз',
    text: 'Все самолёты, которые уже летали в этот ход, снова готовы. Сразу +1 приказ. Одну роту дважды за ход авиация не бьёт: выбирайте новую цель.',
  },
  {
    id: 'sabotage',
    type: 'tactic',
    name: 'Диверсия в тылу',
    cost: 2,
    short: 'врагу −2 приказа и −2 ⛽',
    text: 'В свой следующий ход противник получит на 2 приказа и на 2 снабжения меньше.',
  },
  {
    id: 'minefield',
    type: 'tactic',
    name: 'Минное поле',
    cost: 1,
    short: 'мины здесь и рядом',
    text: 'Мины на выбранной клетке и на соседних своих: каждая рота противника, которая войдёт, теряет 1 прочность. Свои роты ходят свободно.',
  },
];

/** Реакции бесплатны: иначе они молча не срабатывали бы, стоит потратить снабжение в свой ход. */
const reactions: CardDef[] = [
  {
    id: 'noStepBack',
    type: 'reaction',
    name: 'Ни шагу назад',
    cost: 0,
    short: '+2 к обороне, не отступать',
    text: '+2 к обороне. Защитники не отступают, а урон по ним вдвое меньше: клетку возьмут, только если все они погибнут.',
  },
  {
    id: 'counterattack',
    type: 'reaction',
    name: 'Контратака',
    cost: 0,
    short: '−2 прочности до боя',
    text: 'Защитники бьют первыми: атакующие теряют 2 прочности ещё до боя, погибшие в атаке не участвуют. +1 к обороне.',
  },
  {
    id: 'barrage',
    type: 'reaction',
    name: 'Заградительный огонь',
    cost: 0,
    short: '+3 к обороне',
    text: '+3 к обороне. Нужна своя батарея, которая достаёт до клетки и ещё не поддерживала бой.',
  },
  {
    id: 'fallBack',
    type: 'reaction',
    name: 'Отход на запасные позиции',
    cost: 0,
    short: 'уйти целыми, оставить мины',
    text: 'Защитники уходят до боя без потерь и минируют клетку: каждая вошедшая рота теряет 1 прочность.',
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

/**
  Основные колоды — по 40 карт (раздел 4.4), у каждой стороны своя.
  Атакующему реакции почти не нужны (атакуют редко его), поэтому у него больше тактик наступления;
  у Обороны — больше реакций и окопов. Выложенная рота из игры уходит: подкрепления конечны.
*/
export const MAIN_DECK: Record<Side, Record<string, number>> = {
  attacker: {
    rifle: 4,
    assault: 3,
    recon: 1,
    sapper: 1,
    lighttank: 1,
    mediumtank: 3,
    mortar: 1,
    divgun: 1,
    fighter: 1,
    attackplane: 1,
    reconplane: 1,
    decoy: 2,
    nightAttack: 2,
    breakthrough: 2,
    fireRaid: 2,
    scouts: 2,
    smoke: 1,
    digIn: 1,
    flank: 2,
    shootAndScoot: 2,
    reserves: 2,
    noStepBack: 2,
    barrage: 2,
  },
  defender: {
    rifle: 8,
    assault: 1,
    recon: 1,
    sapper: 1,
    atgun: 2,
    aagun: 1,
    mediumtank: 2,
    mortar: 1,
    divgun: 1,
    attackplane: 1,
    reconplane: 1,
    decoy: 2,
    smoke: 2,
    digIn: 2,
    shootAndScoot: 1,
    fireRaid: 1,
    scouts: 1,
    breakthrough: 1,
    nightAttack: 1,
    noStepBack: 2,
    counterattack: 2,
    barrage: 3,
    fallBack: 2,
  },
};

/** Колоды резерва — по 15 карт, тянутся только ночью. */
export const RESERVE_DECK: Record<Side, Record<string, number>> = {
  attacker: {
    howitzer: 2,
    rocket: 1,
    heavytank: 1,
    mediumtank: 2,
    bomber: 1,
    attackplane: 1,
    assault: 1,
    reserves: 2,
    nightAttack: 2,
    flank: 2,
  },
  defender: {
    howitzer: 1,
    rocket: 1,
    heavytank: 1,
    divgun: 1,
    atgun: 1,
    rifle: 2,
    mediumtank: 1,
    bomber: 1,
    reserves: 2,
    digIn: 1,
    barrage: 2,
    noStepBack: 1,
  },
};

export function deckSize(deck: Record<string, number>): number {
  return Object.values(deck).reduce((a, b) => a + b, 0);
}

/** Разворачивает состав колоды в список id карт. */
export function expandDeck(deck: Record<string, number>): string[] {
  return Object.entries(deck).flatMap(([id, n]) => Array.from({ length: n }, () => id));
}
