import type { NationId } from '../data/nations';
import { TEMPLATES, unitPower, type DivisionKind } from './army';

/*
  Битва за Киев, 3–12 ноября 1943 года. Номера дивизий настоящие, силы условные: дивизия здесь — восемь-девять рот.
  Части СС в игру не входят, на их местах — соседние дивизии вермахта.
*/

export interface Posting {
  nation: NationId;
  name: string;
  short: string;
  kind: DivisionKind;
  sector: string;
}

/** Подкрепление: приходит утром этих суток. Срок и место известны обеим сторонам заранее. */
export interface Arrival extends Posting {
  day: number;
}

export const SCENARIO: {
  name: string;
  about: string;
  /** Задача стороны — на экране выбора. */
  tasks: Record<NationId, string>;
  days: number;
  /** Участки, которые в начале держит СССР; остальные — у Германии. */
  soviet: string[];
  /** Насколько закопались в начале: по участкам, иначе — по стороне. */
  dug: Record<NationId, number> & { at: Record<string, number> };
  lineup: Posting[];
  arrivals: Arrival[];
  /** Очки пополнения в начале. */
  pool: Record<NationId, number>;
  opening: string;
} = {
  name: 'Битва за Киев',
  about: 'Ноябрь 1943 года. СССР держит за Днепром два плацдарма: Лютежский у самого Киева и Букринский на юге.',
  tasks: {
    su: 'Наступать с плацдармов. Взять Киев и ещё один город, пока к противнику не подошли танки.',
    de: 'Удержать два города из трёх. Сил меньше, но окопы глубже, а на 4-е и 7-е сутки придут танковые дивизии.',
  },
  days: 10,
  soviet: ['lyutezh', 'letki', 'brovary', 'borispol', 'bukrin'],
  dug: { su: 1, de: 1, at: { kagarlyk: 3, bukrin: 2 } },
  lineup: [
    { nation: 'su', name: '5-й гвардейский танковый корпус', short: '5 гтк', kind: 'tank', sector: 'lyutezh' },
    { nation: 'su', name: '167-я стрелковая дивизия', short: '167', kind: 'rifle', sector: 'lyutezh' },
    { nation: 'su', name: '7-й гвардейский танковый корпус', short: '7 гтк', kind: 'tank', sector: 'letki' },
    { nation: 'su', name: '240-я стрелковая дивизия', short: '240', kind: 'rifle', sector: 'letki' },
    { nation: 'su', name: '136-я стрелковая дивизия', short: '136', kind: 'rifle', sector: 'brovary' },
    { nation: 'su', name: '309-я стрелковая дивизия', short: '309', kind: 'rifle', sector: 'borispol' },
    { nation: 'su', name: '42-я гвардейская стрелковая дивизия', short: '42 гв', kind: 'guards', sector: 'bukrin' },
    { nation: 'su', name: '10-й танковый корпус', short: '10 тк', kind: 'tank', sector: 'bukrin' },
    { nation: 'de', name: '88-я пехотная дивизия', short: '88', kind: 'rifle', sector: 'kiev' },
    { nation: 'de', name: '75-я пехотная дивизия', short: '75', kind: 'rifle', sector: 'kiev' },
    { nation: 'de', name: '7-я танковая дивизия', short: '7 тд', kind: 'tank', sector: 'vasilkov' },
    { nation: 'de', name: '68-я пехотная дивизия', short: '68', kind: 'rifle', sector: 'irpen' },
    { nation: 'de', name: '208-я пехотная дивизия', short: '208', kind: 'rifle', sector: 'borodyanka' },
    { nation: 'de', name: '34-я пехотная дивизия', short: '34', kind: 'rifle', sector: 'kagarlyk' },
    { nation: 'de', name: '10-я моторизованная дивизия', short: '10 мд', kind: 'guards', sector: 'kagarlyk' },
  ],
  arrivals: [
    { day: 3, nation: 'su', name: '6-й гвардейский танковый корпус', short: '6 гтк', kind: 'tank', sector: 'letki' },
    { day: 4, nation: 'de', name: '25-я танковая дивизия', short: '25 тд', kind: 'tank', sector: 'fastov' },
    { day: 7, nation: 'de', name: '1-я танковая дивизия', short: '1 тд', kind: 'tank', sector: 'berdichev' },
  ],
  pool: { su: 12, de: 10 },
  opening: '1-й Украинский фронт начинает наступление с Лютежского плацдарма.',
};

/** Первые сутки операции — 3 ноября. */
export const dateOf = (day: number) => `${day + 2} ноября`;

/** Силы сторон в начале вместе с армейскими частями, в очках рот. */
export function startForces(): Record<NationId, number> {
  const of = (nation: NationId) =>
    [...SCENARIO.lineup.filter((d) => d.nation === nation).map((d) => d.kind), 'army' as const]
      .flatMap((kind) => Object.entries(TEMPLATES[nation][kind]))
      .reduce((sum, [role, count]) => sum + unitPower(nation, role) * count, 0);
  return { su: of('su'), de: of('de') };
}
