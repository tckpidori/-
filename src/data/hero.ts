/** Данные героя. Баланс меняется здесь, код боя эти числа только читает. */

export type AbilitySlot = 'q' | 'w' | 'e' | 'r';
export const ABILITY_SLOTS: readonly AbilitySlot[] = ['q', 'w', 'e', 'r'];

export interface AbilityDef {
  name: string;
  /** Перезарядка на 1-м уровне, секунды. */
  cooldown: number;
  maxLevel: number;
  /** Короткое описание для кнопки и паузы. `{v}` заменяется числами по уровням. */
  text: string;
  /** Числа по уровням, показываются в описании. */
  values: string[];
}

export interface TalentDef {
  id: string;
  name: string;
  text: string;
}

export interface HeroDef {
  id: string;
  name: string;
  title: string;
  hp: number;
  hpPerLevel: number;
  armor: number;
  armorPerLevel: number;
  damage: number;
  damagePerLevel: number;
  /** Секунд между атаками при 100% скорости атаки. */
  attackInterval: number;
  attackRange: number;
  /** Половина угла дуги удара, радианы. */
  attackArc: number;
  speed: number;
  regen: number;
  critChance: number;
  critMult: number;
  radius: number;
  innate: { name: string; text: string };
  abilities: Record<AbilitySlot, AbilityDef>;
  /** Уровни героя, на которых можно вложить очко в ульту. */
  ultLevels: number[];
  talents: { level: number; options: [TalentDef, TalentDef] }[];
}

export const KHARN: HeroDef = {
  id: 'kharn',
  name: 'Кхарн',
  title: 'Восьмой капитан',
  hp: 950,
  hpPerLevel: 45,
  armor: 3,
  armorPerLevel: 0.3,
  damage: 50,
  damagePerLevel: 3,
  attackInterval: 1.2,
  attackRange: 125,
  attackArc: Math.PI / 3,
  speed: 310,
  regen: 2,
  critChance: 0.05,
  critMult: 2,
  radius: 24,
  innate: {
    name: 'Гвозди Мясника',
    text: 'Чем меньше здоровья, тем быстрее атака: до +100% при 10% ОЗ. Любое лечение слабее на 25%.',
  },
  abilities: {
    q: {
      name: 'Кровавый взмах',
      cooldown: 7,
      maxLevel: 4,
      text: 'Круговой удар на {v} атаки. Лечит на 40% нанесённого урона.',
      values: ['180%', '220%', '260%', '300%'],
    },
    w: {
      name: 'Прыжок в резню',
      cooldown: 12,
      maxLevel: 4,
      text: 'Прыжок до 500. При приземлении {v} атаки и замедление 40% на 2 с.',
      values: ['120%', '160%', '200%', '240%'],
    },
    e: {
      name: 'Рёв Нуцерии',
      cooldown: 20,
      maxLevel: 4,
      text: 'Враги в радиусе 400 бегут в страхе. По бегущим урон выше. {v}.',
      values: ['1,5 с, +40%', '1,8 с, +50%', '2,1 с, +60%', '2,4 с, +70%'],
    },
    r: {
      name: 'Красное безумие',
      cooldown: 70,
      maxLevel: 3,
      text: 'ОЗ не падают ниже 1. Каждые потерянные 10% ОЗ дают урон. В конце лечит от нанесённого урона. {v}.',
      values: ['10 с, +10%, 25%', '12 с, +12%, 30%', '14 с, +14%, 35%'],
    },
  },
  ultLevels: [6, 12, 18],
  talents: [
    {
      level: 10,
      options: [
        { id: 'q_heal', name: 'Жажда крови', text: 'Кровавый взмах лечит вдвое сильнее.' },
        { id: 'w_pool', name: 'Кровавая лужа', text: 'Прыжок оставляет лужу крови: 5 с замедляет на 50% и ранит.' },
      ],
    },
  ],
};

/** Числа способностей Кхарна по уровням (индекс = уровень − 1). */
export const KHARN_NUM = {
  q: { mult: [1.8, 2.2, 2.6, 3.0], radius: 165, heal: 0.4 },
  w: { mult: [1.2, 1.6, 2.0, 2.4], range: 500, radius: 155, slow: 0.4, slowTime: 2, airTime: 0.42 },
  e: { fear: [1.5, 1.8, 2.1, 2.4], bonus: [0.4, 0.5, 0.6, 0.7], radius: 400 },
  r: { time: [10, 12, 14], perStep: [0.1, 0.12, 0.14], heal: [0.25, 0.3, 0.35] },
  nails: { maxBonus: 1, fullAt: 0.1, healPenalty: 0.25 },
  pool: { radius: 170, time: 5, slow: 0.5, dps: 18 },
} as const;

/** Каждый уровень способности сокращает перезарядку: всего −15% к максимальному уровню. */
export function cooldownAt(def: AbilityDef, level: number): number {
  if (level <= 1) return def.cooldown;
  const t = (level - 1) / (def.maxLevel - 1);
  return def.cooldown * (1 - 0.15 * t);
}

export const MAX_LEVEL = 20;

/** Опыт до следующего уровня. В прототипе уровни идут быстрее, чем будет в полном забеге. */
export function xpForLevel(level: number): number {
  const n = level - 1;
  return Math.round(40 + 30 * n + 3.5 * n * n);
}
