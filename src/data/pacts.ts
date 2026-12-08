/**
 * Сделки Вольного торговца. Он иногда заходит в лагерь и предлагает три сделки:
 * у каждой есть выгода и цена, взять можно одну. Денег он не берёт.
 */

export type PactId = 'glass' | 'giant' | 'stims' | 'whisper' | 'overclock' | 'writ' | 'blood' | 'dice';

export interface PactDef {
  id: PactId;
  name: string;
  /** Номер картинки на листе icons4. */
  icon: number;
  good: string;
  bad: string;
  /** Срабатывает один раз и не остаётся у героя. */
  instant?: boolean;
}

export const PACTS: Record<PactId, PactDef> = {
  glass: { id: 'glass', name: 'Стеклянный клинок', icon: 14, good: 'Весь урон +30%.', bad: 'Здоровье −20%.' },
  giant: { id: 'giant', name: 'Геносемя гиганта', icon: 14, good: 'Здоровье +30%, дальность атаки +12%.', bad: 'Бег −8%.' },
  stims: { id: 'stims', name: 'Боевые стимуляторы', icon: 14, good: 'Бег +12%, скорость атаки +15%.', bad: 'Броня −3.' },
  whisper: { id: 'whisper', name: 'Шёпот варпа', icon: 14, good: 'Сила способностей +30%.', bad: 'Сопротивление варпу −20%.' },
  overclock: { id: 'overclock', name: 'Разгон когитатора', icon: 14, good: 'Способности перезаряжаются на 20% быстрее.', bad: 'Любое лечение слабее на 25%.' },
  writ: { id: 'writ', name: 'Вексель апотекария', icon: 10, good: 'Ещё одна жизнь.', bad: 'Весь урон −10%.' },
  blood: { id: 'blood', name: 'Кровь за реквизиции', icon: 13, good: '+350 реквизиций сразу.', bad: 'Одна жизнь уходит торговцу.', instant: true },
  dice: { id: 'dice', name: 'Кости торговца', icon: 15, good: 'Повезёт — +300 реквизиций.', bad: 'Не повезёт — −150. Шансы равны.', instant: true },
};

export const PACT_IDS = Object.keys(PACTS) as PactId[];

export const PACT_NUM = {
  glass: { dmg: 0.3, hp: 0.2 },
  giant: { hp: 0.3, range: 0.12, speed: 0.08 },
  stims: { speed: 0.12, haste: 0.15, armor: 3 },
  whisper: { power: 0.3, warpRes: 0.2 },
  overclock: { cdr: 0.2, heal: 0.25 },
  writ: { dmg: 0.1 },
  blood: { gold: 350 },
  dice: { win: 300, lose: 150 },
} as const;
