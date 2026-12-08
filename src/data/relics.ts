import type { AbilitySlot, HeroId } from './heroes';

/**
 * Реликвии героя — трофеи капитанов. Каждая меняет одну способность своего героя.
 * Дают выбор после победы над капитаном: одна из трёх.
 */

export type RelicId =
  | 'kharn_gorechild' | 'kharn_skull' | 'kharn_frenzy'
  | 'loken_fang' | 'loken_howl' | 'loken_oath'
  | 'tarvitz_sabre' | 'tarvitz_crescent' | 'tarvitz_phoenix'
  | 'ahriman_flame' | 'ahriman_hand' | 'ahriman_eye'
  | 'abaddon_crusher' | 'abaddon_tread' | 'abaddon_oath'
  | 'regulus_twin' | 'regulus_plasma' | 'regulus_core';

export interface RelicDef {
  id: RelicId;
  hero: HeroId;
  /** Какую способность меняет — её иконка и будет картинкой реликвии. */
  slot: AbilitySlot;
  name: string;
  text: string;
}

export const RELICS: Record<RelicId, RelicDef> = {
  kharn_gorechild: { id: 'kharn_gorechild', hero: 'kharn', slot: 'q', name: 'Дитя крови',
    text: 'Кровавый взмах шире на 35% и бьёт на 50% сильнее врагов, у которых меньше половины здоровья.' },
  kharn_skull: { id: 'kharn_skull', hero: 'kharn', slot: 'w', name: 'Череп с арены Деш\'еа',
    text: 'Прыжок в резню летит на 150 дальше. После приземления 3 с скорость атаки +40%.' },
  kharn_frenzy: { id: 'kharn_frenzy', hero: 'kharn', slot: 'r', name: 'Гвозди без предела',
    text: 'В Красном безумии бег +20%, а каждое убийство продлевает его на 0,3 с (до +5 с).' },

  loken_fang: { id: 'loken_fang', hero: 'loken', slot: 'q', name: 'Клык Лунного волка',
    text: 'Если Волчий рывок кого-то убил, его перезарядка сбрасывается.' },
  loken_howl: { id: 'loken_howl', hero: 'loken', slot: 'w', name: 'Рог Шестнадцатого',
    text: 'Боевой вой длится на 3 с дольше и сразу лечит 10% здоровья.' },
  loken_oath: { id: 'loken_oath', hero: 'loken', slot: 'r', name: 'Клятва Морнивала',
    text: 'Морнивал зовёт трёх призраков, а не двух, и они живут на 5 с дольше.' },

  tarvitz_sabre: { id: 'tarvitz_sabre', hero: 'tarvitz', slot: 'q', name: 'Сабля Шарнабаля',
    text: 'Каждый враг, задетый Выпадом, срезает с его перезарядки 1,5 с.' },
  tarvitz_crescent: { id: 'tarvitz_crescent', hero: 'tarvitz', slot: 'w', name: 'Лезвие полумесяца',
    text: 'Серп Хемоса бьёт по кругу и оглушает на 1,2 с.' },
  tarvitz_phoenix: { id: 'tarvitz_phoenix', hero: 'tarvitz', slot: 'r', name: 'Перо Феникса',
    text: 'Клинок Фениксийцев делает на 4 удара больше, каждый даёт +1 Совершенство.' },

  ahriman_flame: { id: 'ahriman_flame', hero: 'ahriman', slot: 'q', name: 'Пламя Просперо',
    text: 'Огонь Пирридов шире на 50% и оставляет на земле огонь на 3 с.' },
  ahriman_hand: { id: 'ahriman_hand', hero: 'ahriman', slot: 'w', name: 'Длань Раптора',
    text: 'Телекинез не отбрасывает, а стягивает врагов в кучу перед Ариманом и оглушает на 0,5 с дольше.' },
  ahriman_eye: { id: 'ahriman_eye', hero: 'ahriman', slot: 'e', name: 'Око Корвидов',
    text: 'Взгляд Корвидов шире на 40%. Отмеченные враги при смерти взрываются: 80 варп-урона вокруг.' },

  abaddon_crusher: { id: 'abaddon_crusher', hero: 'abaddon', slot: 'q', name: 'Сокрушитель',
    text: 'Удар кулака добивает врагов, у которых осталось меньше четверти здоровья. На капитанов не действует.' },
  abaddon_tread: { id: 'abaddon_tread', hero: 'abaddon', slot: 'w', name: 'Тяжёлая поступь',
    text: 'Натиск в конце оглушает в полтора раза шире и на 1 с дольше, а за собой оставляет горящую землю.' },
  abaddon_oath: { id: 'abaddon_oath', hero: 'abaddon', slot: 'e', name: 'Клятва Юстаэрина',
    text: 'Терминаторы дерутся на 6 с дольше. Пока они рядом, Абаддон восстанавливает 1,5% здоровья в секунду.' },

  regulus_twin: { id: 'regulus_twin', hero: 'regulus', slot: 'q', name: 'Спаренный лафет',
    text: 'Турели «Тарантул» стреляют на 40% чаще и живут на 5 с дольше.' },
  regulus_plasma: { id: 'regulus_plasma', hero: 'regulus', slot: 'w', name: 'Плазменные заряды',
    text: 'Мины взрываются на 40% шире и оглушают на 1 с.' },
  regulus_core: { id: 'regulus_core', hero: 'regulus', slot: 'r', name: 'Ядро Кастелакса',
    text: 'Кастелакс живёт на 15 с дольше, а в конце взрывается: 500% атаки Регула вокруг.' },
};

export const RELIC_IDS = Object.keys(RELICS) as RelicId[];

export function relicsOf(hero: HeroId): RelicId[] {
  return RELIC_IDS.filter((id) => RELICS[id].hero === hero);
}
