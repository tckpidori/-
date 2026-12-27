import type { NationId } from '../data/nations';
import { nationalUnit } from '../data/nations';
import { UNITS } from '../data/units';

/** Рота дивизии: живёт всю операцию, потери и опыт не сбрасываются между боями. */
export interface Company {
  id: string;
  role: string;
  hp: number;
  /** Сколько боёв пережила; с двух — ветераны, +1 к атаке. */
  battles: number;
}

export type DivisionKind = 'rifle' | 'tank' | 'guards' | 'army';

export interface Division {
  id: string;
  nation: NationId;
  name: string;
  short: string;
  kind: DivisionKind;
  /** Участок; у армейских частей — нет: они поддерживают каждый бой. */
  sector: string | null;
  companies: Company[];
  /** Приказ на эти сутки уже отдан. */
  acted: boolean;
}

/** Штат дивизии: до него её пополняют. */
export const TEMPLATES: Record<NationId, Record<DivisionKind, Record<string, number>>> = {
  su: {
    rifle: { rifle: 4, assault: 1, sapper: 1, atgun: 1, mortar: 1, divgun: 1 },
    guards: { rifle: 3, assault: 2, recon: 1, mediumtank: 1, mortar: 1, divgun: 1 },
    tank: { mediumtank: 3, heavytank: 1, assault: 2, rifle: 1, recon: 1, divgun: 1 },
    army: { fighter: 2, attackplane: 2, reconplane: 1, howitzer: 1, rocket: 1, aagun: 1 },
  },
  de: {
    rifle: { rifle: 4, atgun: 2, sapper: 1, mortar: 1, divgun: 1 },
    guards: { rifle: 3, assault: 2, atgun: 1, lighttank: 1, mortar: 1, divgun: 1 },
    tank: { mediumtank: 3, heavytank: 1, assault: 1, rifle: 1, recon: 1, divgun: 1 },
    army: { fighter: 2, attackplane: 1, bomber: 1, howitzer: 1, rocket: 1, aagun: 1 },
  },
};

/** Во что обходится пополнение: рота роли стоит столько очков резерва армии. */
export const REPLACEMENT_COST: Record<string, number> = {
  mediumtank: 2,
  heavytank: 3,
  lighttank: 2,
  howitzer: 2,
  rocket: 2,
  fighter: 2,
  attackplane: 2,
  bomber: 2,
};
export const replacementCost = (role: string) => REPLACEMENT_COST[role] ?? 1;

/** Столько батарей каждая сторона вводит в один бой; остальные стоят в тылу и в нём не участвуют. */
export const BATTERY_LIMIT = 3;

/** Роты, которые выйдут в бой: все живые, а батарей — не больше предела, сначала самые мощные. */
export function fighters(divisions: Division[]): Company[] {
  const all = divisions.flatMap((d) => d.companies.filter((c) => c.hp > 0));
  const guns = all.filter((c) => UNITS[c.role].kind === 'artillery').sort((a, b) => UNITS[b.role].cost - UNITS[a.role].cost || b.hp - a.hp);
  const spare = new Set(guns.slice(BATTERY_LIMIT));
  return all.filter((c) => !spare.has(c));
}

export const maxHp = (nation: NationId, role: string) => nationalUnit(nation, role).hp;
export const isVeteran = (c: Company) => c.battles >= 2;

/** Сила целой роты в очках. */
export const unitPower = (nation: NationId, role: string) => nationalUnit(nation, role).cost;

/** Сила дивизии: очки рот с учётом потерь — ими меряем перевес до боя. */
export function companyPower(nation: NationId, c: Pick<Company, 'role' | 'hp'>): number {
  const u = nationalUnit(nation, c.role);
  return (u.cost * c.hp) / u.hp;
}
export const divisionPower = (d: Pick<Division, 'nation' | 'companies'>) => d.companies.reduce((sum, c) => sum + companyPower(d.nation, c), 0);
