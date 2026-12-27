import type { UnitDef } from '../engine/types';
import { nationalUnit, type NationId, type NationUnit } from './nations';

/*
  Командующие армией. У каждого одна сильная черта, у сторон они одинаковы: выбор меняет стиль игры, а не силу стороны.
  Имена и лица вымышленные. Правила черт — в движке, по SideState.commander.
*/

export type CommandTrait = 'tanks' | 'guns' | 'air';

export const TRAITS: CommandTrait[] = ['tanks', 'guns', 'air'];

export const TRAIT_INFO: Record<CommandTrait, { title: string; text: string; tip: string }> = {
  tanks: {
    title: 'Удар с хода',
    text: 'Танки, проехав, могут атаковать в тот же ход. Атака стоит приказ, как обычно. Штаб с хода не берут.',
    tip: 'Для прорыва: один приказ на марш, второй на удар.',
  },
  guns: {
    title: 'Дальний огонь',
    text: 'Батареи достают на клетку дальше. Первый залп за ход снимает на 1 прочность больше.',
    tip: 'Для осады: разбивайте оборону издалека, потом занимайте пустое.',
  },
  air: {
    title: 'Хозяин неба',
    text: 'Вылеты не тратят приказов. В воздушном бою истребитель снимает с чужого истребителя 2 прочности, а не 1.',
    tip: 'Для налётов: все самолёты летают каждый ход, а приказы остаются пехоте и танкам.',
  },
};

export interface Commander {
  name: string;
  rank: string;
}

export const COMMANDERS: Record<NationId, Record<CommandTrait, Commander>> = {
  su: {
    tanks: { name: 'Степан Гордеев', rank: 'генерал-майор танковых войск' },
    guns: { name: 'Матвей Калитин', rank: 'генерал-лейтенант артиллерии' },
    air: { name: 'Анна Ветрова', rank: 'полковник авиации' },
  },
  de: {
    tanks: { name: 'Отто Хартвиг', rank: 'генерал-майор танковых войск' },
    guns: { name: 'Конрад Фельзен', rank: 'генерал артиллерии' },
    air: { name: 'Юрген Штольц', rank: 'полковник авиации' },
  },
};

/** На сколько клеток дальше бьют батареи командующего-артиллериста. */
export const LONG_FIRE = 1;
/** На сколько прочности больше снимает его первый залп за ход. */
export const FIRST_VOLLEY = 1;
/** На сколько больше снимают в воздушном бою истребители командующего-лётчика. */
export const ACE_BLOW = 1;

/** Рота с учётом страны и командующего. */
export function commandedUnit(army: { nation: NationId; commander?: CommandTrait }, role: string): UnitDef & NationUnit {
  const def = nationalUnit(army.nation, role);
  return army.commander === 'guns' && def.kind === 'artillery' ? { ...def, range: (def.range ?? 0) + LONG_FIRE } : def;
}
