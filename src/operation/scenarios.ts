import type { NationId } from '../data/nations';
import { LINEUP, unitPower, TEMPLATES, type DivisionKind } from './army';
import { SECTORS } from './world';

/* Сценарии операции: местность одна, расстановка, силы и роли сторон разные. */

export type ScenarioId = 'offensive' | 'counterstroke';

export interface Posting {
  nation: NationId;
  name: string;
  short: string;
  kind: DivisionKind;
  sector: string;
}

export interface OperationScenario {
  id: ScenarioId;
  name: string;
  about: string;
  /** Задача стороны — на экране выбора. */
  tasks: Record<NationId, string>;
  /** Участки, которые в начале держит СССР; остальные — у Германии. */
  soviet: string[];
  /** Насколько закопались в начале: по участкам, иначе — по стороне. */
  dug: Record<NationId, number> & { at?: Record<string, number> };
  lineup: Posting[];
  /** Очки пополнения в начале. */
  pool: Record<NationId, number>;
  opening: string;
}

const south = SECTORS.filter((s) => s.row >= 2).map((s) => s.id);

/** Кто где стоит перед контрударом; остальные — на своих обычных местах. */
const MOVED: Record<string, string> = { '307': 'zareche', '6 гв': 'zareche', '55': 'dubki', '292': 'vysokoe', '10 мд': 'vysokoe' };

export const SCENARIOS: OperationScenario[] = [
  {
    id: 'offensive',
    name: 'Наступление СССР',
    about: 'Германия закопалась и держит Броды и Заречье.',
    tasks: {
      su: 'Наступать с юга. Держите Красный Яр, нужно взять Броды или Заречье. Дивизий и пополнений больше.',
      de: 'Удержать Броды и Заречье. Окопы глубже, но сил меньше: берегите роты и бейте первыми.',
    },
    soviet: south,
    dug: { su: 1, de: 2 },
    lineup: LINEUP,
    pool: { su: 12, de: 8 },
    opening: 'Операция началась.',
  },
  {
    id: 'counterstroke',
    name: 'Контрудар Германии',
    about: 'СССР взял Заречье и стоит в выступе, Германия бьёт с трёх сторон.',
    tasks: {
      su: 'Удержать Заречье и Красный Яр. Противник сильнее: держите за выступом резерв.',
      de: 'Наступать с севера. Держите Броды, нужно взять Заречье или Красный Яр.',
    },
    soviet: [...south, 'zareche'],
    dug: { su: 1, de: 1, at: { sosnovka: 2, melnitsa: 2, brody: 2 } },
    lineup: [
      ...LINEUP.map((d) => ({ ...d, sector: MOVED[d.short] ?? d.sector })),
      { nation: 'de', name: '4-я танковая дивизия', short: '4 тд', kind: 'tank', sector: 'ozerki' },
    ],
    pool: { su: 10, de: 10 },
    opening: 'СССР с ходу взял Заречье, но выступ открыт с трёх сторон. Германия подтянула танки и готовит контрудар.',
  },
];

/** Старые сохранения сценария не помнят: тогда был только первый. */
export const scenarioOf = (op: { scenario?: ScenarioId }): OperationScenario => SCENARIOS.find((s) => s.id === op.scenario) ?? SCENARIOS[0];

/** Силы сторон в начале вместе с армейскими частями, в очках рот. */
export function startForces(s: OperationScenario): Record<NationId, number> {
  const of = (nation: NationId) =>
    [...s.lineup.filter((d) => d.nation === nation).map((d) => d.kind), 'army' as const]
      .flatMap((kind) => Object.entries(TEMPLATES[nation][kind]))
      .reduce((sum, [role, count]) => sum + unitPower(nation, role) * count, 0);
  return { su: of('su'), de: of('de') };
}
