import type { UnitDef } from '../engine/types';
import { UNITS } from './units';

export type NationId = 'su' | 'de';

export interface NationDef {
  id: NationId;
  name: string;
}

export const NATIONS: Record<NationId, NationDef> = {
  su: { id: 'su', name: 'СССР' },
  de: { id: 'de', name: 'Германия' },
};

/**
  Конкретная историческая модель для роли (роль = юнит из units.ts).
  Одна карточка — рота или батарея; у авиации — эскадрилья или звено.
*/
export interface NationUnit {
  role: string;
  title: string; // крупно на карте: модель или род войск
  subtitle: string; // подразделение и вооружение
  overrides?: Partial<Pick<UnitDef, 'cost' | 'attack' | 'defense' | 'hp' | 'move' | 'fire' | 'range' | 'support' | 'strike' | 'radius'>>;
  text?: string;
}

const su: NationUnit[] = [
  { role: 'rifle', title: 'Стрелковая рота', subtitle: 'Пехота, винтовки Мосина' },
  { role: 'assault', title: 'Штурмовая рота', subtitle: 'Штурмовой инженерно-сапёрный батальон, ППШ-41' },
  { role: 'recon', title: 'Разведрота', subtitle: 'Разведчики в маскхалатах' },
  { role: 'sapper', title: 'Сапёрная рота', subtitle: 'Инженерные войска' },
  { role: 'atgun', title: 'ЗиС-2', subtitle: 'Противотанковая батарея, 57 мм' },
  { role: 'aagun', title: '61-К', subtitle: 'Зенитная батарея, 37 мм' },
  { role: 'lighttank', title: 'Т-70', subtitle: 'Лёгкая танковая рота' },
  { role: 'mediumtank', title: 'Т-34-76', subtitle: 'Танковая рота' },
  { role: 'heavytank', title: 'КВ-1', subtitle: 'Тяжёлая танковая рота' },
  { role: 'decoy', title: 'Макет Т-34', subtitle: 'Дерево и брезент' },
  { role: 'mortar', title: 'БМ-37', subtitle: 'Миномётная батарея, 82 мм' },
  { role: 'divgun', title: 'ЗиС-3', subtitle: 'Артиллерийская батарея, 76 мм' },
  { role: 'howitzer', title: 'МЛ-20', subtitle: 'Гаубичная батарея, 152 мм' },
  { role: 'rocket', title: 'БМ-13 «Катюша»', subtitle: 'Батарея реактивной артиллерии', overrides: { fire: 4 } },
  { role: 'fighter', title: 'Як-9', subtitle: 'Истребительная эскадрилья' },
  { role: 'attackplane', title: 'Ил-2', subtitle: 'Штурмовая эскадрилья', overrides: { hp: 3 } },
  { role: 'bomber', title: 'Пе-2', subtitle: 'Бомбардировочная эскадрилья' },
  { role: 'reconplane', title: 'По-2', subtitle: 'Разведывательное звено' },
];

const de: NationUnit[] = [
  { role: 'rifle', title: 'Пехотная рота', subtitle: 'Вермахт, карабины Kar98k' },
  { role: 'assault', title: 'Штурмовые пионеры', subtitle: 'Штурмовая рота, MP 40' },
  { role: 'recon', title: 'Разведвзвод', subtitle: 'Разведка дивизии' },
  { role: 'sapper', title: 'Сапёрная рота', subtitle: 'Пионерные части' },
  { role: 'atgun', title: 'Pak 40', subtitle: 'Противотанковая батарея, 75 мм', overrides: { cost: 4, defense: 3 } },
  { role: 'aagun', title: 'Flak 38', subtitle: 'Зенитная батарея, 20 мм' },
  { role: 'lighttank', title: 'Pz.38(t)', subtitle: 'Лёгкая танковая рота' },
  { role: 'mediumtank', title: 'Pz.IV Ausf.G', subtitle: 'Танковая рота', overrides: { cost: 5, attack: 5 } },
  { role: 'heavytank', title: 'Tiger I', subtitle: 'Тяжёлая танковая рота', overrides: { cost: 8, attack: 6, defense: 6 } },
  { role: 'decoy', title: 'Макет Pz.IV', subtitle: 'Дерево и брезент' },
  { role: 'mortar', title: 'GrW 34', subtitle: 'Миномётная батарея, 81 мм' },
  { role: 'divgun', title: 'leFH 18', subtitle: 'Артиллерийская батарея, 105 мм' },
  { role: 'howitzer', title: 'sFH 18', subtitle: 'Гаубичная батарея, 150 мм' },
  { role: 'rocket', title: 'Nebelwerfer 41', subtitle: 'Батарея реактивных миномётов' },
  { role: 'fighter', title: 'Bf 109 G', subtitle: 'Истребительная эскадрилья', overrides: { strike: 3 } },
  { role: 'attackplane', title: 'Ju 87 «Штука»', subtitle: 'Эскадрилья пикировщиков' },
  { role: 'bomber', title: 'He 111', subtitle: 'Бомбардировочная эскадрилья' },
  { role: 'reconplane', title: 'Fw 189 «Рама»', subtitle: 'Разведывательное звено' },
];

export const ROSTERS: Record<NationId, Record<string, NationUnit>> = {
  su: Object.fromEntries(su.map((u) => [u.role, u])),
  de: Object.fromEntries(de.map((u) => [u.role, u])),
};

/** Характеристики роты с учётом национальных отличий. */
export function nationalUnit(nation: NationId, role: string): UnitDef & NationUnit {
  const base = UNITS[role];
  const n = ROSTERS[nation][role];
  if (!base || !n) throw new Error(`Нет юнита ${role} у ${nation}`);
  return { ...base, ...n.overrides, ...n, text: n.text ?? base.text };
}
