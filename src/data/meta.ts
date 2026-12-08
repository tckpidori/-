/**
 * Вечная прокачка между забегами: за каждый забег герой приносит Печати,
 * на них в Реликварии открываются узлы четырёх веток. Узлы ветки берутся по порядку.
 * И уровни сложности: чем выше, тем сильнее враги и больше Печатей.
 */

export type BranchId = 'might' | 'supply' | 'shop' | 'luck';

export interface MetaNode {
  name: string;
  text: string;
  cost: number;
}

export interface BranchDef {
  id: BranchId;
  name: string;
  nodes: MetaNode[];
}

export const BRANCHES: BranchDef[] = [
  {
    id: 'might',
    name: 'Мощь',
    nodes: [
      { name: 'Закалка', text: '+5% урона', cost: 3 },
      { name: 'Генное семя', text: '+8% здоровья', cost: 6 },
      { name: 'Оружейник', text: 'Забег начинается с добротной вещью под твой класс', cost: 10 },
      { name: 'Ярость легиона', text: '+10% урона', cost: 15 },
    ],
  },
  {
    id: 'supply',
    name: 'Ресурсы',
    nodes: [
      { name: 'Паёк', text: '+100 реквизиций на старте', cost: 3 },
      { name: 'Апотекарий', text: '+1 жизнь в забеге', cost: 6 },
      { name: 'Нартециум', text: 'Апотекарион лечит 75%, а не 50%', cost: 10 },
      { name: 'Второй апотекарий', text: 'Ещё +1 жизнь в забеге', cost: 15 },
    ],
  },
  {
    id: 'shop',
    name: 'Лавка',
    nodes: [
      { name: 'Знакомый интендант', text: 'Первое обновление Арсенала в лагере бесплатно', cost: 3 },
      { name: 'Полные склады', text: 'В Арсенале 6 товаров, а не 5', cost: 6 },
      { name: 'Тайные запасы', text: 'Редкие и легендарные вещи приходят на лагерь раньше и чаще', cost: 10 },
      { name: 'Свой человек', text: 'Скидка 10% на всё', cost: 15 },
    ],
  },
  {
    id: 'luck',
    name: 'Везение',
    nodes: [
      { name: 'Зоркий глаз', text: '+4% шанса крита', cost: 3 },
      { name: 'Широкий выбор', text: 'Первая пассивка — из четырёх, а не из трёх', cost: 6 },
      { name: 'Щедрые трофеи', text: 'Трофей капитана — из четырёх; награды за пленных +50%', cost: 10 },
      { name: 'Ветеран', text: '+15% опыта', cost: 15 },
    ],
  },
];

/** Сколько узлов взято в каждой ветке. */
export type MetaNodes = Record<BranchId, number>;

export interface MetaSave {
  seals: number;
  nodes: MetaNodes;
  /** Лучшая открытая сложность (индекс). */
  unlocked: number;
}

export function emptyMeta(): MetaSave {
  return { seals: 0, nodes: { might: 0, supply: 0, shop: 0, luck: 0 }, unlocked: 0 };
}

/** Числа, которые забег берёт из Реликвария. */
export interface MetaBonus {
  dmg: number;
  hp: number;
  starterItem: boolean;
  gold: number;
  lives: number;
  healFrac: number;
  freeReroll: boolean;
  shopSize: number;
  rareEarly: boolean;
  discount: number;
  crit: number;
  passiveChoice: number;
  trophyChoice: number;
  rescueMult: number;
  xp: number;
}

export function metaBonus(n: MetaNodes): MetaBonus {
  return {
    dmg: (n.might >= 1 ? 0.05 : 0) + (n.might >= 4 ? 0.1 : 0),
    hp: n.might >= 2 ? 0.08 : 0,
    starterItem: n.might >= 3,
    gold: n.supply >= 1 ? 100 : 0,
    lives: (n.supply >= 2 ? 1 : 0) + (n.supply >= 4 ? 1 : 0),
    healFrac: n.supply >= 3 ? 0.75 : 0.5,
    freeReroll: n.shop >= 1,
    shopSize: n.shop >= 2 ? 6 : 5,
    rareEarly: n.shop >= 3,
    discount: n.shop >= 4 ? 0.1 : 0,
    crit: n.luck >= 1 ? 0.04 : 0,
    passiveChoice: n.luck >= 2 ? 4 : 3,
    trophyChoice: n.luck >= 3 ? 4 : 3,
    rescueMult: n.luck >= 3 ? 1.5 : 1,
    xp: n.luck >= 4 ? 0.15 : 0,
  };
}

export const NO_META: MetaBonus = metaBonus(emptyMeta().nodes);

export interface Difficulty {
  name: string;
  text: string;
  /** Множитель здоровья и урона врагов. */
  power: number;
  /** Множитель Печатей. */
  seals: number;
  /** Капитан встаёт второй раз. */
  encore: boolean;
}

export const DIFFICULTIES: Difficulty[] = [
  { name: 'Новобранец', text: 'Обычные враги', power: 1, seals: 1, encore: false },
  { name: 'Легионер', text: 'Враги на 30% крепче. Капитан встаёт второй раз', power: 1.3, seals: 1.6, encore: true },
  { name: 'Примарх', text: 'Враги на 70% крепче. Капитан встаёт второй раз', power: 1.7, seals: 2.4, encore: true },
];

/** Стартовое число жизней: одна своя и одна от апотекария. */
export const BASE_LIVES = 2;
export const LIFE_PRICE = 400;
