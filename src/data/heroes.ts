/** Данные героев. Баланс меняется здесь, код боя эти числа только читает. */

export type DamageType = 'phys' | 'warp' | 'pure';
export const DAMAGE_NAME: Record<DamageType, string> = { phys: 'Физический', warp: 'Варп', pure: 'Чистый' };
export const DAMAGE_NOTE: Record<DamageType, string> = {
  phys: 'режется бронёй',
  warp: 'режется сопротивлением варпу',
  pure: 'ничем не режется',
};

export type AbilitySlot = 'q' | 'w' | 'e' | 'r';
export const ABILITY_SLOTS: readonly AbilitySlot[] = ['q', 'w', 'e', 'r'];
export type HeroId = 'loken' | 'kharn' | 'tarvitz' | 'ahriman' | 'abaddon' | 'regulus';

export interface AbilityDef {
  name: string;
  /** Перезарядка на 1-м уровне, секунды. */
  cooldown: number;
  maxLevel: number;
  /** Вид урона. none — способность сама не бьёт. */
  type: DamageType | 'none';
  /** dir — тянется в сторону, point — в точку. Без поля — срабатывает вокруг героя. */
  aim?: 'dir' | 'point';
  /** Дальность для прицела. */
  range?: number;
  /** Для прицела: радиус в точке приземления или половина ширины дорожки. */
  area?: number;
  /** Для прицела: половина угла конуса. */
  cone?: number;
  /** Прицел всегда на полную дальность (не зависит от того, как далеко потянули). */
  full?: boolean;
  /** Номер картинки на листе иконок способностей. */
  icon: number;
  /** Лист иконок, если не основной. */
  sheet?: string;
  /** Описание. `{v}` заменяется числами по уровням. */
  text: string;
  values: string[];
}

export interface TalentDef {
  id: string;
  name: string;
  text: string;
}

export interface HeroDef {
  id: HeroId;
  name: string;
  title: string;
  legion: string;
  role: string;
  difficulty: string;
  /** Герой ещё не готов: виден в выборе, но не играется. */
  locked?: boolean;
  /** Псайкер: Арсенал предлагает ему вещи для способностей. */
  caster?: boolean;
  /** Номер портрета на листе. */
  portrait: number;
  hp: number;
  hpPerLevel: number;
  armor: number;
  armorPerLevel: number;
  /** Сопротивление варпу, доля. */
  warpRes: number;
  damage: number;
  damagePerLevel: number;
  /** Секунд между атаками при 100% скорости атаки. */
  attackInterval: number;
  attackRange: number;
  /** Половина угла дуги удара, радианы. Для стрелков не нужна. */
  attackArc: number;
  attackType: DamageType;
  /** Скорость снаряда. Есть — герой стреляет, нет — бьёт вблизи. */
  shotSpeed?: number;
  /** Сколько врагов снаряд пробивает насквозь. */
  shotPierce?: number;
  /** Залп: по скольким врагам сразу летит атака. Каждые 7 уровней героя — ещё одна цель. */
  shotCount?: number;
  attackName: string;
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

/** Класс героя решает, какие вещи и пассивки ему предлагают. */
export type HeroClass = 'melee' | 'ranged' | 'caster';
export const CLASS_NAME: Record<HeroClass, string> = { melee: 'ближний бой', ranged: 'стрелок', caster: 'псайкер' };

export function heroClasses(def: HeroDef): HeroClass[] {
  const out: HeroClass[] = [def.shotSpeed ? 'ranged' : 'melee'];
  if (def.caster) out.push('caster');
  return out;
}

const ULT = [6, 12, 18];

export const HEROES: Record<HeroId, HeroDef> = {
  loken: {
    id: 'loken', name: 'Гарвель Локен', title: 'Последний Лунный Волк', legion: 'Лунные Волки',
    role: 'Ближний бой. Чем гуще толпа, тем он крепче', difficulty: 'Лёгкий', portrait: 0,
    hp: 850, hpPerLevel: 42, armor: 5, armorPerLevel: 0.35, warpRes: 0.15,
    damage: 48, damagePerLevel: 3, attackInterval: 1.1, attackRange: 130, attackArc: Math.PI / 3,
    attackType: 'phys', attackName: 'Цепной меч', speed: 300, regen: 2, critChance: 0.05, critMult: 2, radius: 24,
    innate: { name: 'Одинокий волк', text: 'За каждого врага в радиусе 300: +2% урона и +1 броня, до 15 врагов.' },
    abilities: {
      q: { name: 'Волчий рывок', cooldown: 8, maxLevel: 4, type: 'phys', aim: 'dir', range: 400, area: 58, icon: 0,
        text: 'Рывок на 400 сквозь врагов: {v} атаки каждому. Следующая атака — крит.', values: ['150%', '190%', '230%', '270%'] },
      w: { name: 'Боевой вой', cooldown: 14, maxLevel: 4, type: 'none', icon: 1,
        text: 'Враги в радиусе 350 теряют броню на 6 с, Локен бьёт быстрее. {v}.', values: ['−6, +30%', '−8, +40%', '−10, +50%', '−12, +60%'] },
      e: { name: 'Стойка Хтонии', cooldown: 18, maxLevel: 4, type: 'phys', icon: 2,
        text: '3 с: броня +50%, на каждый удар по нему — ответ на {v} атаки.', values: ['100%', '130%', '160%', '190%'] },
      r: { name: 'Морнивал', cooldown: 75, maxLevel: 3, type: 'phys', icon: 3,
        text: 'Призраки Торгаддона и Аксиманда дерутся 15 с. Их урон — {v} урона Локена.', values: ['50%', '65%', '80%'] },
    },
    ultLevels: ULT,
    talents: [{ level: 10, options: [
      { id: 'loken_dash', name: 'Стая', text: 'Волчий рывок перезаряжается на 3 с быстрее.' },
      { id: 'loken_howl', name: 'Вой Хтонии', text: 'Боевой вой ещё и пугает врагов на 1 с.' },
    ] }],
  },
  kharn: {
    id: 'kharn', name: 'Кхарн', title: 'Восьмой капитан', legion: 'Пожиратели Миров',
    role: 'Берсерк. Чем меньше здоровья, тем сильнее', difficulty: 'Лёгкий', portrait: 1,
    hp: 950, hpPerLevel: 45, armor: 3, armorPerLevel: 0.3, warpRes: 0.15,
    damage: 50, damagePerLevel: 3, attackInterval: 1.2, attackRange: 130, attackArc: Math.PI / 3,
    attackType: 'phys', attackName: 'Цепной топор «Дитя крови»', speed: 310, regen: 2, critChance: 0.05, critMult: 2, radius: 24,
    innate: { name: 'Гвозди Мясника', text: 'Чем меньше здоровья, тем быстрее атака: до +100% при 10% ОЗ. Любое лечение слабее на 25%.' },
    abilities: {
      q: { name: 'Кровавый взмах', cooldown: 7, maxLevel: 4, type: 'phys', icon: 4,
        text: 'Круговой удар на {v} атаки. Лечит на 15% нанесённого урона.', values: ['180%', '220%', '260%', '300%'] },
      w: { name: 'Прыжок в резню', cooldown: 12, maxLevel: 4, type: 'phys', aim: 'point', range: 500, area: 155, icon: 5,
        text: 'Прыжок до 500. При приземлении {v} атаки и замедление 40% на 2 с.', values: ['120%', '160%', '200%', '240%'] },
      e: { name: 'Рёв Нуцерии', cooldown: 20, maxLevel: 4, type: 'none', icon: 6,
        text: 'Враги в радиусе 400 бегут в страхе. По бегущим урон выше. {v}.', values: ['1,5 с, +40%', '1,8 с, +50%', '2,1 с, +60%', '2,4 с, +70%'] },
      r: { name: 'Красное безумие', cooldown: 70, maxLevel: 3, type: 'none', icon: 7,
        text: 'ОЗ не падают ниже 1. Каждые потерянные 10% ОЗ дают урон. В конце лечит от нанесённого. {v}.', values: ['10 с, +10%, 8%', '12 с, +12%, 10%', '14 с, +14%, 12%'] },
    },
    ultLevels: ULT,
    talents: [{ level: 10, options: [
      { id: 'q_heal', name: 'Жажда крови', text: 'Кровавый взмах лечит вдвое сильнее.' },
      { id: 'w_pool', name: 'Кровавая лужа', text: 'Прыжок оставляет лужу крови: 5 с замедляет на 50% и ранит.' },
    ] }],
  },
  tarvitz: {
    id: 'tarvitz', name: 'Саул Тарвиц', title: 'Мечник Детей Императора', legion: 'Дети Императора',
    role: 'Фехтовальщик. Криты, широкие взмахи, не стоит под ударами', difficulty: 'Средний', portrait: 2,
    hp: 880, hpPerLevel: 42, armor: 5, armorPerLevel: 0.3, warpRes: 0.15,
    damage: 42, damagePerLevel: 2.7, attackInterval: 0.75, attackRange: 135, attackArc: Math.PI / 3,
    attackType: 'phys', attackName: 'Силовой меч', speed: 330, regen: 2, critChance: 0.08, critMult: 2, radius: 23,
    innate: { name: 'Совершенство', text: 'Каждая атака, пока по нему не попали, даёт +2% шанса крита, до +40%. Пропущенный удар отнимает половину.' },
    abilities: {
      q: { name: 'Выпад', cooldown: 6, maxLevel: 4, type: 'phys', aim: 'dir', range: 300, area: 57, icon: 8,
        text: 'Выпад на 300 сквозь врагов, всегда крит: {v} атаки. Попал — +1 Совершенство.', values: ['130%', '160%', '190%', '220%'] },
      w: { name: 'Серп Хемоса', cooldown: 9, maxLevel: 4, type: 'phys', aim: 'dir', range: 300, cone: 1.05, full: true, icon: 15, sheet: 'icons3',
        text: 'Широкий взмах перед собой на 300: {v} атаки каждому, может критовать. Отбрасывает и оглушает на 0,6 с. Каждый задетый — +1 Совершенство (до 3 за взмах).', values: ['200%', '250%', '300%', '350%'] },
      e: { name: 'Рубеж Истваана III', cooldown: 20, maxLevel: 4, type: 'none', icon: 10,
        text: 'Знамя на 8 с. Рядом с ним урон выше и 25% уклонения. {v}.', values: ['+30%', '+40%', '+50%', '+60%'] },
      r: { name: 'Клинок Фениксийцев', cooldown: 70, maxLevel: 3, type: 'phys', icon: 11,
        text: 'Серия молниеносных критов по врагам в радиусе 600. Во время серии неуязвим. {v}.', values: ['8 ударов', '10 ударов', '12 ударов'] },
    },
    ultLevels: ULT,
    talents: [{ level: 10, options: [
      { id: 'tarvitz_keep', name: 'Выдержка', text: 'Пропущенный удар отнимает четверть Совершенства, а не половину.' },
      { id: 'tarvitz_lunge', name: 'Двойной выпад', text: 'Выпад лечит на 2% ОЗ за каждого задетого врага.' },
    ] }],
  },
  ahriman: {
    id: 'ahriman', name: 'Ариман', title: 'Главный библиарий Тысячи Сынов', legion: 'Тысяча Сынов',
    role: 'Псайкер. Каждая атака — залп по нескольким врагам. Слаб вблизи', difficulty: 'Средний', portrait: 3,
    hp: 650, hpPerLevel: 34, armor: 2, armorPerLevel: 0.2, warpRes: 0.35,
    damage: 48, damagePerLevel: 2.8, attackInterval: 1.05, attackRange: 500, attackArc: 0,
    caster: true,
    attackType: 'warp', shotSpeed: 900, shotPierce: 1, shotCount: 3, attackName: 'Пси-залп по трём врагам', speed: 300, regen: 2, critChance: 0.05, critMult: 2, radius: 23,
    innate: { name: 'Пять культов', text: 'Каждая способность даёт заряд. На 3 зарядах следующая способность срабатывает дважды, второй раз с 60% силы.' },
    abilities: {
      q: { name: 'Огонь Пирридов', cooldown: 8, maxLevel: 4, type: 'warp', aim: 'dir', range: 700, area: 46, full: true, icon: 12,
        text: 'Огненная дорожка на 700: {v} урона и поджог на 3 с.', values: ['150', '210', '270', '330'] },
      w: { name: 'Телекинез Раптора', cooldown: 14, maxLevel: 4, type: 'warp', aim: 'dir', range: 320, cone: 0.7, full: true, icon: 13,
        text: 'Отбрасывает врагов в конусе на 300, ранит и оглушает. {v}.', values: ['60, 1 с', '90, 1,2 с', '120, 1,4 с', '150, 1,6 с'] },
      e: { name: 'Взгляд Корвидов', cooldown: 18, maxLevel: 4, type: 'none', icon: 14,
        text: 'Враги в радиусе 450 двигаются и бьют вдвое медленнее. По ним урон выше. {v}.', values: ['4 с, +15%', '4,5 с, +20%', '5 с, +25%', '5,5 с, +30%'] },
      r: { name: 'Рубрика', cooldown: 90, maxLevel: 3, type: 'pure', icon: 15,
        text: 'Вспышка радиусом 500: {v} урона. Убитые встают Рубрикантами и 20 с дерутся за Аримана.', values: ['400', '550', '700'] },
    },
    ultLevels: ULT,
    talents: [{ level: 10, options: [
      { id: 'ahriman_fire', name: 'Пирриды', text: 'Огонь Пирридов горит вдвое дольше.' },
      { id: 'ahriman_cult', name: 'Шестой культ', text: 'Двойное срабатывание нужно уже на 2 зарядах.' },
    ] }],
  },
  abaddon: {
    id: 'abaddon', name: 'Эзекиль Абаддон', title: 'Первый капитан', legion: 'Сыны Хоруса',
    role: 'Тяжёлый боец. Медленный и неостановимый, водит за собой терминаторов', difficulty: 'Средний', portrait: 4,
    hp: 1100, hpPerLevel: 55, armor: 7, armorPerLevel: 0.4, warpRes: 0.15,
    damage: 70, damagePerLevel: 4, attackInterval: 1.6, attackRange: 125, attackArc: Math.PI / 3,
    attackType: 'phys', attackName: 'Силовой кулак', speed: 275, regen: 2, critChance: 0.05, critMult: 2, radius: 27,
    innate: { name: 'Неостановимый', text: 'Его нельзя оттолкнуть. Каждый пропущенный удар даёт +1 брони на 4 с, до +8.' },
    abilities: {
      q: { name: 'Удар кулака', cooldown: 9, maxLevel: 4, type: 'phys', aim: 'dir', range: 230, cone: 0.8, full: true, icon: 12, sheet: 'icons4',
        text: 'Удар силовым кулаком по конусу: {v} атаки. Отбрасывает и оглушает на 0,5 с.', values: ['250%', '300%', '350%', '400%'] },
      w: { name: 'Натиск терминатора', cooldown: 16, maxLevel: 4, type: 'phys', aim: 'dir', range: 600, area: 70, full: true, icon: 10, sheet: 'icons3',
        text: 'Разбег на 600 сносит всех на пути: {v} атаки. В конце оглушает врагов вокруг на 1,2 с.', values: ['120%', '150%', '180%', '210%'] },
      e: { name: 'Юстаэрин', cooldown: 25, maxLevel: 4, type: 'phys', icon: 14, sheet: 'passives',
        text: 'Три терминатора телепортируются и дерутся рядом 12 с. Удар каждого — {v} атаки Абаддона.', values: ['35%', '45%', '55%', '65%'] },
      r: { name: 'Приговор Первого капитана', cooldown: 60, maxLevel: 3, type: 'pure', aim: 'point', range: 520, area: 150, icon: 9, sheet: 'icons3',
        text: 'Бросок к цели и удар по области: {v} атаки. По элите и капитанам — в полтора раза сильнее.', values: ['600%', '800%', '1000%'] },
    },
    ultLevels: ULT,
    talents: [{ level: 10, options: [
      { id: 'abaddon_fist', name: 'Тяжёлая рука', text: 'Удар кулака перезаряжается на 3 с быстрее.' },
      { id: 'abaddon_guard', name: 'Полная свита', text: 'Юстаэрин приводит четырёх терминаторов, а не трёх.' },
    ] }],
  },
  regulus: {
    id: 'regulus', name: 'Адепт Регул', title: 'Посланник Марса', legion: 'Механикум',
    role: 'Строитель. Турели, мины и боевой автомат. Сам бьёт слабо', difficulty: 'Сложный', portrait: 5,
    hp: 700, hpPerLevel: 36, armor: 4, armorPerLevel: 0.3, warpRes: 0.15,
    damage: 44, damagePerLevel: 2.6, attackInterval: 1.0, attackRange: 550, attackArc: 0,
    attackType: 'phys', shotSpeed: 1000, shotCount: 2, attackName: 'Радиевый карабин, залп по двум врагам', speed: 290, regen: 2, critChance: 0.05, critMult: 2, radius: 23,
    innate: { name: 'Ноосфера', text: 'Каждая постройка на поле (турель, мина, автомат) даёт +4% урона, до +40%.' },
    abilities: {
      q: { name: 'Турель «Тарантул»', cooldown: 10, maxLevel: 4, type: 'phys', aim: 'point', range: 300, area: 40, icon: 15, sheet: 'passives',
        text: 'Ставит турель на 15 с, до 3 сразу. Выстрел турели — {v} атаки Регула.', values: ['45%', '55%', '65%', '75%'] },
      w: { name: 'Мелта-мины', cooldown: 12, maxLevel: 4, type: 'phys', aim: 'point', range: 450, area: 150, icon: 9, sheet: 'icons4',
        text: 'Бросает 3 мины. Враг наступил — взрыв: {v} атаки по области и поджог на 3 с.', values: ['250%', '300%', '350%', '400%'] },
      e: { name: 'Импульс ноосферы', cooldown: 18, maxLevel: 4, type: 'none', icon: 12, sheet: 'items',
        text: 'Оглушает врагов в радиусе 380. Постройки живут на 4 с дольше и 5 с стреляют быстрее. {v}.', values: ['1 с, +40%', '1,2 с, +50%', '1,4 с, +60%', '1,6 с, +70%'] },
      r: { name: 'Кастелакс', cooldown: 90, maxLevel: 3, type: 'phys', icon: 0, sheet: 'passives',
        text: 'Боевой автомат на 30 с: бьёт кулаком по области и поджигает. Удар — {v} атаки Регула.', values: ['150%', '200%', '250%'] },
    },
    ultLevels: ULT,
    talents: [{ level: 10, options: [
      { id: 'regulus_turret', name: 'Четвёртый лафет', text: 'Можно держать сразу 4 турели.' },
      { id: 'regulus_mines', name: 'Плотное минирование', text: 'Мелта-мины бросают 5 мин, а не 3.' },
    ] }],
  },
};

export const HERO_ORDER: HeroId[] = ['loken', 'kharn', 'tarvitz', 'ahriman', 'abaddon', 'regulus'];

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
