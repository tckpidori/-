import type { HeroClass, HeroId } from './heroes';

/**
 * Пассивки. Каждая меняет то, как играть, а не только цифру.
 * II уровень: правило то же, числа в полтора раза сильнее.
 */

export type PassiveId =
  | 'run_gun' | 'trench' | 'black_rage' | 'echo' | 'chain' | 'fire_trail' | 'blood_feast' | 'ricochet'
  | 'executioner' | 'wolves' | 'ascetic' | 'harvest' | 'bloodletting' | 'armor_weapon' | 'builder'
  | 'whirl' | 'momentum' | 'explosive' | 'barrage' | 'rift' | 'orbs';

export interface PassiveDef {
  id: PassiveId;
  name: string;
  /** Номер картинки на листе иконок пассивок. */
  icon: number;
  /** Лист иконок, если не основной. */
  sheet?: string;
  /** Каким классам предлагать. Пусто — всем. */
  for?: HeroClass[];
  /** Описание; {a} и {b} — числа уровня. */
  text: string;
  a: [number, number];
  b?: [number, number];
  /** Цена, которую платит игрок за силу пассивки. */
  cost?: string;
  /** Кому подходит лучше всего; пусто — всем. */
  best?: HeroId[];
  /** Кому не предлагать. */
  skip?: HeroId[];
}

export const PASSIVES: Record<PassiveId, PassiveDef> = {
  run_gun: { id: 'run_gun', name: 'Огонь с хода', icon: 0, a: [60, 90], b: [35, 50],
    text: 'Атакуешь только на бегу. Скорость атаки +{a}%. Каждая атака — ещё и очередь по 3 ближайшим врагам: {b}% урона.', cost: 'Стоя не атакуешь', best: ['tarvitz', 'ahriman'] },
  trench: { id: 'trench', name: 'Окоп Дорна', icon: 1, a: [50, 75], b: [40, 60],
    text: 'Простоял 1 с — окопался: броня +{a}%, урон атаки +{b}%.', cost: 'Первый шаг снимает', best: ['loken', 'ahriman'] },
  black_rage: { id: 'black_rage', name: 'Чёрная ярость', icon: 2, a: [60, 90], for: ['melee'],
    text: 'Ниже 50% ОЗ весь урон +{a}%.', cost: 'Лечение на тебя −50%', best: ['kharn', 'loken'] },
  echo: { id: 'echo', name: 'Эхо варпа', icon: 3, a: [50, 75],
    text: 'Каждая способность повторяется через 1,5 с с {a}% силы.', cost: 'Перезарядки +25%', best: ['ahriman', 'kharn'] },
  chain: { id: 'chain', name: 'Цепная молния', icon: 4, a: [70, 105], for: ['caster', 'melee'],
    text: 'Каждая способность выпускает молнию по 5 целям: {a} варп-урона и +10 за уровень героя.', best: ['ahriman'] },
  fire_trail: { id: 'fire_trail', name: 'Прометиевый след', icon: 6, a: [30, 45],
    text: 'За бегущим героем горит прометий: {a}% скорости бега в секунду.', best: ['tarvitz'] },
  blood_feast: { id: 'blood_feast', name: 'Кровавый пир', icon: 7, a: [3, 4.5],
    text: 'Каждое убийство лечит {a}% ОЗ.', cost: 'ОЗ тают на 1% в секунду', best: ['kharn'] },
  ricochet: { id: 'ricochet', name: 'Рикошет', icon: 8, a: [50, 75], for: ['ranged'],
    text: 'Атаки отскакивают ещё на 4 цели с {a}% урона.', best: ['ahriman', 'tarvitz'] },
  executioner: { id: 'executioner', name: 'Удар палача', icon: 9, a: [300, 450], for: ['melee'],
    text: 'Каждая атака бьёт на {a}% и оглушает на 0,4 с.', cost: 'Атакуешь вдвое реже', best: ['loken', 'kharn'] },
  wolves: { id: 'wolves', name: 'Стая Фенриса', icon: 10, a: [60, 90],
    text: 'Рядом всегда два волка, каждый бьёт на {a}% твоей атаки.', cost: 'Твой урон атаки −20%', best: ['loken'] },
  ascetic: { id: 'ascetic', name: 'Аскет', icon: 11, a: [12, 18], b: [6, 9],
    text: 'Каждый пустой слот предмета даёт +{a}% урона и +{b}% бега.', cost: 'Предметы ослабляют' },
  harvest: { id: 'harvest', name: 'Жатва', icon: 12, a: [30, 45],
    text: 'Подобранный опыт взрывается: {a} урона по области и +3 за уровень героя.' },
  bloodletting: { id: 'bloodletting', name: 'Кровопускание', icon: 13, a: [50, 60],
    text: 'Способности перезаряжаются на {a}% быстрее.', cost: 'Каждая стоит 5% ОЗ', best: ['kharn', 'ahriman'] },
  armor_weapon: { id: 'armor_weapon', name: 'Броня как оружие', icon: 14, a: [3, 4.5], for: ['melee'],
    text: 'Каждая единица брони даёт +{a}% урона атаки.', cost: 'ОЗ −25%', best: ['loken'], skip: ['ahriman'] },
  builder: { id: 'builder', name: 'Мастер построек', icon: 15, a: [6, 9],
    text: 'Каждая способность ставит малую турель на {a} с.', best: ['ahriman'] },

  // ── ближний бой
  whirl: { id: 'whirl', name: 'Вихрь резни', icon: 9, sheet: 'icons3', a: [70, 105], for: ['melee'],
    text: 'Каждая 3-я атака — круговой удар по всем в радиусе 200 на {a}% урона.', best: ['kharn', 'loken'] },
  momentum: { id: 'momentum', name: 'Натиск', icon: 10, sheet: 'icons3', a: [150, 225], for: ['melee'],
    text: 'После 1 с бега первая атака бьёт на {a}% и отбрасывает.', best: ['tarvitz', 'kharn'] },
  // ── стрелки
  explosive: { id: 'explosive', name: 'Разрывные снаряды', icon: 11, sheet: 'icons3', a: [45, 65], for: ['ranged'],
    text: 'Снаряды атаки взрываются при попадании: {a}% урона по области 90.', best: ['ahriman'] },
  barrage: { id: 'barrage', name: 'Шквал', icon: 12, sheet: 'icons3', a: [60, 90], for: ['ranged'],
    text: 'Каждый 3-й залп сразу повторяется с {a}% урона.', best: ['ahriman'] },
  // ── псайкеры
  rift: { id: 'rift', name: 'Варп-разлом', icon: 13, sheet: 'icons3', a: [45, 65], for: ['caster'],
    text: 'Каждая способность открывает разлом в самой густой толпе: {a} варп-урона в секунду 4 с, затягивает врагов.', best: ['ahriman'] },
  orbs: { id: 'orbs', name: 'Кольцо Тзинча', icon: 14, sheet: 'icons3', a: [35, 50], for: ['caster'],
    text: 'Вокруг героя кружат 3 пси-сферы: каждая бьёт врага на {a} и +3 за уровень героя.', best: ['ahriman'] },
};

export const PASSIVE_IDS = Object.keys(PASSIVES) as PassiveId[];
export const PASSIVE_SLOTS = 4;
export const PASSIVE_PRICE = { fresh: 150, upgrade: 200 };

export function passiveText(def: PassiveDef, level: number): string {
  const i = level >= 2 ? 1 : 0;
  const num = (v: number): string => String(v).replace('.', ',');
  return def.text.replace('{a}', num(def.a[i])).replace('{b}', def.b ? num(def.b[i]) : '');
}
