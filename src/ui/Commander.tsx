import { COMMANDERS, TRAIT_INFO, type CommandTrait } from '../data/commanders';
import type { NationId } from '../data/nations';
import { art } from './art';

export const portrait = (nation: NationId, trait: CommandTrait) => art(`commanders/${nation}_${trait}.webp`);

/** Строка командующего: лицо, имя и что он даёт. note — чей он. */
export function CommanderRow({ nation, trait, note }: { nation: NationId; trait: CommandTrait; note: string }) {
  const c = COMMANDERS[nation][trait];
  const info = TRAIT_INFO[trait];
  return (
    <div className={`cmdr cmdr--${nation}`}>
      <img src={portrait(nation, trait)} alt="" />
      <div>
        <small>{note}</small>
        <b>{c.name}</b>
        <span>
          <em>{info.title}.</em> {info.text}
        </span>
      </div>
    </div>
  );
}
