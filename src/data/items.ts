/**
 * Базовое снаряжение Арсенала. У каждого предмета есть своя механика,
 * цифра идёт к ней добавкой.
 */

export type ItemId =
  | 'chainblade' | 'bolts' | 'plate' | 'heart' | 'larraman' | 'servos' | 'auspex' | 'scope'
  | 'seal' | 'vox' | 'promethium' | 'psi_hood' | 'refractor' | 'frag' | 'skull' | 'rosary';

export interface ItemDef {
  id: ItemId;
  name: string;
  price: number;
  /** Номер картинки на листе иконок предметов. */
  icon: number;
  /** Простая прибавка. */
  stat: string;
  /** Своя механика. */
  text: string;
}

export const ITEMS: Record<ItemId, ItemDef> = {
  chainblade: { id: 'chainblade', name: 'Цепной клинок', price: 125, icon: 0, stat: '+8 урона',
    text: 'Каждая 4-я атака рвёт: кровотечение 60 урона за 3 с.' },
  bolts: { id: 'bolts', name: 'Масс-реактивные болты', price: 125, icon: 1, stat: '+10% скорости атаки',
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
  scope: { id: 'scope', name: 'Оптический прицел', price: 125, icon: 7, stat: '+8% крита',
    text: 'Крит метит цель: 3 с она получает на 10% больше урона от всего.' },
  seal: { id: 'seal', name: 'Печать чистоты', price: 125, icon: 8, stat: '+3 брони',
    text: 'Каждое убийство лечит 1,5% ОЗ.' },
  vox: { id: 'vox', name: 'Вокс-передатчик', price: 150, icon: 9, stat: '−8% перезарядки',
    text: 'После каждой способности +15% бега на 2 с.' },
  promethium: { id: 'promethium', name: 'Баллон прометия', price: 125, icon: 10, stat: '+15% урона огнём',
    text: 'Каждая 5-я атака поджигает цель. Горящие враги при смерти поджигают соседей.' },
  psi_hood: { id: 'psi_hood', name: 'Пси-капюшон', price: 150, icon: 11, stat: '+10% силы способностей',
    text: 'Раз в 20 с полностью гасит один варп-удар по тебе.' },
  refractor: { id: 'refractor', name: 'Рефракторное поле', price: 150, icon: 12, stat: '15% шанс заблокировать 40 урона',
    text: 'Каждый блок даёт +10% скорости атаки на 2 с.' },
  frag: { id: 'frag', name: 'Фраг-гранаты', price: 125, icon: 13, stat: '—',
    text: 'Каждые 10 с сами летят в самую густую толпу: 80 урона по области.' },
  skull: { id: 'skull', name: 'Сервочереп', price: 150, icon: 14, stat: '+10% радиуса подбора',
    text: 'Летает рядом и жжёт лазером ближайшего врага: 15 урона в секунду.' },
  rosary: { id: 'rosary', name: 'Чётки мученика', price: 175, icon: 15, stat: '+100 ОЗ',
    text: 'Раз за раунд смертельный удар оставляет 1 ОЗ и даёт щит на 200 урона.' },
};

export const ITEM_IDS = Object.keys(ITEMS) as ItemId[];
export const ITEM_SLOTS = 6;
export const REROLL_PRICE = 25;
export const STIM_PRICE = 60;
