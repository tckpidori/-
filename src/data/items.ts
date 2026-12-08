import type { HeroClass } from './heroes';

/**
 * Снаряжение Арсенала. У каждого предмета есть своя механика, цифра идёт к ней добавкой.
 * Как в Доте: есть вещи для ближнего боя, для стрелков и для псайкеров.
 * Арсенал предлагает герою только то, что ему подходит.
 */

export type ItemId =
  // базовые
  | 'chainblade' | 'bolts' | 'plate' | 'heart' | 'larraman' | 'servos' | 'auspex' | 'scope'
  | 'seal' | 'vox' | 'promethium' | 'psi_hood' | 'refractor' | 'frag' | 'skull' | 'rosary'
  // ближний бой
  | 'eviscerator' | 'thunder_hammer' | 'chalice' | 'storm_shield' | 'spiked_armor' | 'twin_blades' | 'jump_pack' | 'crucible'
  // стрелки
  | 'long_barrel' | 'arc_rifle' | 'kraken' | 'cryo' | 'autoloader' | 'camo_cloak'
  // псайкеры
  | 'grimoire' | 'warp_core' | 'idol' | 'spear' | 'bloodstone'
  // всем
  | 'tesseract' | 'iron_halo' | 'greaves' | 'standard' | 'void_shield' | 'tithe'
  // сборки из двух вещей
  | 'exec_axe' | 'bastion' | 'thunder_pack' | 'exitus' | 'hellfire' | 'stasis_arc'
  | 'prospero' | 'eye_tzeentch' | 'aegis' | 'inferno';

export interface ItemDef {
  id: ItemId;
  name: string;
  price: number;
  /** Номер картинки на листе иконок. */
  icon: number;
  /** Лист иконок, если не основной. */
  sheet?: string;
  /** Кому продаётся. Пусто — всем. */
  for?: HeroClass[];
  /** Простая прибавка. */
  stat: string;
  /** Своя механика. */
  text: string;
  /** Сборка: из каких двух вещей собирается. Такие вещи не продаются, их собирают в лагере. */
  recipe?: [ItemId, ItemId];
}

/** Редкость: 1 обычная, 2 добротная, 3 редкая, 4 легендарная. */
export type ItemTier = 1 | 2 | 3 | 4;
export const TIER_NAME: Record<ItemTier, string> = { 1: 'обычная', 2: 'добротная', 3: 'редкая', 4: 'легендарная' };

const MELEE: HeroClass[] = ['melee'];
const RANGED: HeroClass[] = ['ranged'];
const CASTER: HeroClass[] = ['caster'];

export const ITEMS: Record<ItemId, ItemDef> = {
  // ── базовые
  chainblade: { id: 'chainblade', name: 'Цепной клинок', price: 125, icon: 0, for: MELEE, stat: '+8 урона',
    text: 'Каждая 4-я атака рвёт: кровотечение 60 урона за 3 с.' },
  bolts: { id: 'bolts', name: 'Масс-реактивные болты', price: 125, icon: 1, for: RANGED, stat: '+10% скорости атаки',
    text: 'Атака взрывается через 0,5 с: 40% урона по малой области.' },
  plate: { id: 'plate', name: 'Керамитовая пластина', price: 100, icon: 2, stat: '+4 брони',
    text: 'Первый удар каждые 6 с режется вдвое.' },
  heart: { id: 'heart', name: 'Второе сердце', price: 125, icon: 3, stat: '+150 ОЗ',
    text: 'Ниже 30% ОЗ — рывок лечения: +10 ОЗ/с на 5 с, раз в 30 с.' },
  larraman: { id: 'larraman', name: 'Ларраманов орган', price: 100, icon: 4, stat: '+2 ОЗ/с',
    text: '3 с без урона — регенерация втрое быстрее.' },
  servos: { id: 'servos', name: 'Сервоприводы', price: 100, icon: 5, stat: '+10% бега',
    text: 'После 2 с бега без остановки следующая атака +50% урона.' },
  auspex: { id: 'auspex', name: 'Ауспик', price: 100, icon: 6, stat: '+25% радиуса подбора',
    text: '+15% урона по элите и капитанам.' },
  scope: { id: 'scope', name: 'Оптический прицел', price: 125, icon: 7, for: RANGED, stat: '+8% крита',
    text: 'Крит метит цель: 3 с она получает на 10% больше урона от всего.' },
  seal: { id: 'seal', name: 'Печать чистоты', price: 125, icon: 8, stat: '+3 брони',
    text: 'Каждое убийство лечит 1,5% ОЗ.' },
  vox: { id: 'vox', name: 'Вокс-передатчик', price: 150, icon: 9, stat: '−8% перезарядки',
    text: 'После каждой способности +15% бега на 2 с.' },
  promethium: { id: 'promethium', name: 'Баллон прометия', price: 125, icon: 10, stat: '+15% урона огнём',
    text: 'Каждая 5-я атака поджигает цель. Горящие враги при смерти поджигают соседей.' },
  psi_hood: { id: 'psi_hood', name: 'Пси-капюшон', price: 150, icon: 11, for: CASTER, stat: '+10% силы способностей',
    text: 'Раз в 20 с полностью гасит один варп-удар по тебе.' },
  refractor: { id: 'refractor', name: 'Рефракторное поле', price: 150, icon: 12, stat: '15% шанс заблокировать 40 урона',
    text: 'Каждый блок даёт +10% скорости атаки на 2 с.' },
  frag: { id: 'frag', name: 'Фраг-гранаты', price: 125, icon: 13, stat: '—',
    text: 'Каждые 10 с сами летят в самую густую толпу: 80 урона по области.' },
  skull: { id: 'skull', name: 'Сервочереп', price: 150, icon: 14, stat: '+10% радиуса подбора',
    text: 'Летает рядом и жжёт лазером ближайшего врага: 15 урона в секунду.' },
  rosary: { id: 'rosary', name: 'Чётки мученика', price: 175, icon: 15, stat: '+100 ОЗ',
    text: 'Раз за раунд смертельный удар оставляет 1 ОЗ и даёт щит на 200 урона.' },

  // ── ближний бой
  eviscerator: { id: 'eviscerator', name: 'Эвисцератор', price: 275, icon: 0, sheet: 'items2', for: MELEE, stat: '+12 урона',
    text: 'Рассечение: каждая атака задевает всех вокруг героя на 40% урона.' },
  thunder_hammer: { id: 'thunder_hammer', name: 'Громовой молот', price: 300, icon: 1, sheet: 'items2', for: MELEE, stat: '+10 урона',
    text: '20% шанс: удар молнией +90 урона и оглушение на 0,8 с.' },
  chalice: { id: 'chalice', name: 'Кровавый потир', price: 250, icon: 2, sheet: 'items2', for: MELEE, stat: '+6 урона',
    text: 'Атаки лечат на 10% урона. Ниже 35% ОЗ — на 25%.' },
  storm_shield: { id: 'storm_shield', name: 'Штормовой щит', price: 250, icon: 3, sheet: 'items2', for: MELEE, stat: '+200 ОЗ',
    text: 'Каждый удар по тебе слабее на 18.' },
  spiked_armor: { id: 'spiked_armor', name: 'Шипастый доспех', price: 225, icon: 4, sheet: 'items2', for: MELEE, stat: '+3 брони',
    text: '35% полученного урона возвращается ударившему.' },
  twin_blades: { id: 'twin_blades', name: 'Парные клинки', price: 225, icon: 5, sheet: 'items2', for: MELEE, stat: '+12% скорости атаки',
    text: 'Раз в 3 с атака бьёт дважды и замедляет на 40% на 1,5 с.' },
  jump_pack: { id: 'jump_pack', name: 'Прыжковый ранец', price: 300, icon: 6, sheet: 'items2', for: MELEE, stat: '+8% бега',
    text: 'Раз в 7 с, если враг дальше 220, сам прыгаешь к нему: 100% атаки по области и замедление.' },
  crucible: { id: 'crucible', name: 'Горнило', price: 325, icon: 7, sheet: 'items2', for: MELEE, stat: '+150 ОЗ',
    text: 'Враги ближе 240 горят: 24 урона огнём в секунду.' },

  // ── стрелки
  long_barrel: { id: 'long_barrel', name: 'Длинный ствол', price: 200, icon: 8, sheet: 'items2', for: RANGED, stat: '+10 урона',
    text: '+120 к дальности атаки.' },
  arc_rifle: { id: 'arc_rifle', name: 'Дуговое ружьё', price: 275, icon: 9, sheet: 'items2', for: RANGED, stat: '+8% скорости атаки',
    text: 'Каждая 4-я атака пускает молнию по 4 врагам: 70 урона и +6 за уровень героя.' },
  kraken: { id: 'kraken', name: 'Болты «Кракен»', price: 250, icon: 10, sheet: 'items2', for: RANGED, stat: '+8 урона',
    text: 'Снаряды атаки пробивают ещё 2 врагов, броня режет их урон вдвое слабее.' },
  cryo: { id: 'cryo', name: 'Криоснаряды', price: 225, icon: 11, sheet: 'items2', for: RANGED, stat: '+150 ОЗ',
    text: 'Атаки замедляют врага на 30% на 2 с.' },
  autoloader: { id: 'autoloader', name: 'Автозагрузчик', price: 300, icon: 12, sheet: 'items2', for: RANGED, stat: '+10% скорости атаки',
    text: 'Залп бьёт ещё по одному врагу.' },
  camo_cloak: { id: 'camo_cloak', name: 'Маскировочный плащ', price: 250, icon: 13, sheet: 'items2', for: RANGED, stat: '+12% скорости атаки',
    text: '20% шанс увернуться от удара.' },

  // ── псайкеры
  grimoire: { id: 'grimoire', name: 'Гримуар Магнуса', price: 275, icon: 14, sheet: 'items2', for: CASTER, stat: '+15% силы способностей',
    text: 'Урон способностей лечит на 8%.' },
  warp_core: { id: 'warp_core', name: 'Варп-ядро', price: 350, icon: 15, sheet: 'items2', for: CASTER, stat: '+100 ОЗ',
    text: 'Перезарядка способностей −20%.' },
  idol: { id: 'idol', name: 'Проклятый идол', price: 225, icon: 1, sheet: 'icons3', for: CASTER, stat: '+5% силы способностей',
    text: 'Враги, задетые способностью, 4 с получают на 15% больше урона от всего.' },
  spear: { id: 'spear', name: 'Копьё Тзинча', price: 325, icon: 2, sheet: 'icons3', for: CASTER, stat: '+5% силы способностей',
    text: 'Каждые 7 с пси-копьё бьёт самого крепкого врага ближе 650: 220 варп-урона и +10 за уровень героя.' },
  bloodstone: { id: 'bloodstone', name: 'Камень крови', price: 275, icon: 3, sheet: 'icons3', for: CASTER, stat: '+250 ОЗ',
    text: 'Каждая способность лечит 4% ОЗ.' },

  // ── всем
  tesseract: { id: 'tesseract', name: 'Тессеракт', price: 400, icon: 0, sheet: 'icons3', stat: '−10% перезарядки',
    text: 'Ульта сразу перезаряжает остальные способности.' },
  iron_halo: { id: 'iron_halo', name: 'Железный ореол', price: 325, icon: 4, sheet: 'icons3', stat: '+3 брони',
    text: 'Ниже 50% ОЗ: 4 с урон по тебе вдвое слабее и тебя не отбросить. Раз в 30 с.' },
  greaves: { id: 'greaves', name: 'Силовые поножи', price: 150, icon: 5, sheet: 'icons3', stat: '+12% бега',
    text: '+5 урона.' },
  standard: { id: 'standard', name: 'Штандарт легиона', price: 250, icon: 6, sheet: 'icons3', stat: '+10% урона',
    text: 'Союзники (волки, призраки, турели, Рубрика) бьют на 50% сильнее. Атаки лечат на 5%.' },
  void_shield: { id: 'void_shield', name: 'Пустотный щит', price: 200, icon: 7, sheet: 'icons3', stat: '—',
    text: 'Раз в 12 с полностью гасит один удар.' },
  tithe: { id: 'tithe', name: 'Сборщик десятины', price: 150, icon: 8, sheet: 'icons3', stat: '—',
    text: '+40% реквизиций за каждый раунд.' },

  // ── сборки: обе вещи + своя сила сверху. Цена — доплата за сборку.
  exec_axe: { id: 'exec_axe', name: 'Топор палача', price: 200, icon: 0, sheet: 'icons4', for: MELEE, recipe: ['chainblade', 'eviscerator'],
    stat: '+10 урона', text: 'Всё от Цепного клинка и Эвисцератора. Убил атакой — следующая атака бьёт вдвое.' },
  bastion: { id: 'bastion', name: 'Бастион', price: 200, icon: 1, sheet: 'icons4', for: MELEE, recipe: ['storm_shield', 'spiked_armor'],
    stat: '+4 брони, +150 ОЗ', text: 'Всё от Штормового щита и Шипастого доспеха. Ударивший тебя враг оглушён на 0,4 с.' },
  thunder_pack: { id: 'thunder_pack', name: 'Громовой ранец', price: 225, icon: 2, sheet: 'icons4', for: MELEE, recipe: ['thunder_hammer', 'jump_pack'],
    stat: '+10 урона', text: 'Всё от Громового молота и Прыжкового ранца. Прыжок раз в 4 с, приземление оглушает всех рядом на 1 с.' },
  exitus: { id: 'exitus', name: 'Винтовка «Экзитус»', price: 200, icon: 3, sheet: 'icons4', for: RANGED, recipe: ['long_barrel', 'scope'],
    stat: '+10 урона', text: 'Всё от Длинного ствола и Прицела. Криты атакой бьют ещё на 50% сильнее.' },
  hellfire: { id: 'hellfire', name: 'Адские болты', price: 200, icon: 4, sheet: 'icons4', for: RANGED, recipe: ['bolts', 'kraken'],
    stat: '+15% скорости атаки', text: 'Всё от Масс-реактивных болтов и «Кракенов». Взрыв болта вдвое сильнее и шире.' },
  stasis_arc: { id: 'stasis_arc', name: 'Стазисная дуга', price: 200, icon: 5, sheet: 'icons4', for: RANGED, recipe: ['arc_rifle', 'cryo'],
    stat: '+100 ОЗ', text: 'Всё от Дугового ружья и Криоснарядов. Молния каждую 3-ю атаку и оглушает на 0,5 с.' },
  prospero: { id: 'prospero', name: 'Венец Просперо', price: 225, icon: 6, sheet: 'icons4', for: CASTER, recipe: ['psi_hood', 'grimoire'],
    stat: '+20% силы способностей', text: 'Всё от Пси-капюшона и Гримуара. Перезарядка способностей −10%.' },
  eye_tzeentch: { id: 'eye_tzeentch', name: 'Око Тзинча', price: 225, icon: 7, sheet: 'icons4', for: CASTER, recipe: ['spear', 'idol'],
    stat: '+10% силы способностей', text: 'Всё от Копья и Идола. Копьё летит раз в 4 с в трёх самых крепких врагов.' },
  aegis: { id: 'aegis', name: 'Нерушимый ореол', price: 200, icon: 8, sheet: 'icons4', recipe: ['void_shield', 'iron_halo'],
    stat: '+2 брони', text: 'Всё от Пустотного щита и Железного ореола. Щит гасит удар раз в 6 с.' },
  inferno: { id: 'inferno', name: 'Пожарище', price: 175, icon: 9, sheet: 'icons4', recipe: ['frag', 'promethium'],
    stat: '+15% урона огнём', text: 'Всё от Фраг-гранат и Баллона прометия. Граната раз в 6 с и оставляет огонь на 3 с.' },
};

/** Редкость вещи: по цене, сборки — всегда легендарные. */
export function itemTier(id: ItemId): ItemTier {
  const it = ITEMS[id];
  if (it.recipe || it.price >= 350) return 4;
  if (it.price >= 275) return 3;
  if (it.price >= 175) return 2;
  return 1;
}

/** Все сборки, в которые входит вещь. */
export function recipesWith(id: ItemId): ItemId[] {
  return ITEM_IDS.filter((r) => ITEMS[r].recipe?.includes(id));
}

export const ITEM_IDS = Object.keys(ITEMS) as ItemId[];
/** Что можно купить в Арсенале (без сборок). */
export const SHOP_IDS = ITEM_IDS.filter((id) => !ITEMS[id].recipe);
export const ITEM_SLOTS = 6;
export const REROLL_PRICE = 25;
export const STIM_PRICE = 60;

/** Подходит ли вещь герою с такими классами. */
export function itemFits(id: ItemId, classes: readonly HeroClass[]): boolean {
  const f = ITEMS[id].for;
  return !f || f.some((c) => classes.includes(c));
}
