import { groundAt, OUTCOME_NAMES, type GameState } from '../engine/game';
import type { Side } from '../engine/types';

/** Что показать на карте после действия: вспышка на клетке, потери и плашка с итогом. */
export interface Fx {
  id: number;
  kind: 'attack' | 'fire' | 'air' | 'loss';
  at: string;
  /** Сколько прочности потеряно на клетке и сколько рот погибло. */
  dmg: number;
  killed: number;
  /** Огонь попал по видимым ротам, но ничего не снял: последнюю роту он не добивает. */
  blank?: boolean;
  /** Через сколько миллисекунд удар дойдёт до клетки. */
  delay?: number;
}

export interface FxBanner {
  id: number;
  text: string;
  detail?: string;
  /** Хорошо это для того, кто смотрит на экран, или плохо. */
  tone: 'good' | 'bad' | 'neutral';
}

let nextId = 1;

const OUTCOME_BY_NAME = Object.fromEntries(Object.entries(OUTCOME_NAMES).map(([k, v]) => [v, k]));

/**
  Эффекты по разнице двух состояний: новые записи журнала дают вид действия и клетку,
  сравнение прочности рот — потери. Потери показываются только там, где их видно смотрящему.
*/
export function diffFx(prev: GameState, next: GameState, viewer: Side, visible: Set<string>): { fx: Fx[]; banner: FxBanner | null } {
  const fresh = next.log.slice(prev.log.length).filter((e) => !e.only || e.only === viewer);
  const byTile = new Map<string, Fx>();
  const touch = (at: string, kind: Fx['kind']) => {
    const cur = byTile.get(at);
    if (cur) {
      if (cur.kind === 'loss') cur.kind = kind;
      return cur;
    }
    const fx: Fx = { id: nextId++, kind, at, dmg: 0, killed: 0 };
    byTile.set(at, fx);
    return fx;
  };

  let banner: FxBanner | null = null;
  const attackerSide = prev.active;
  for (const e of fresh) {
    const attack = e.text.match(/атакуют (\w+): атака (\d+).*? против (\d+).*— (.+)\.$/);
    if (attack) {
      const [, at, a, d, outcomeName] = attack;
      touch(at, 'attack');
      const outcome = OUTCOME_BY_NAME[outcomeName];
      const won = outcome === 'broken' || outcome === 'rout';
      const reaction = e.text.match(/«(.+?)»/)?.[1];
      banner = {
        id: nextId++,
        text: `${at}: ${outcomeName}`,
        detail: `атака ${a} против ${d}${reaction ? ` · реакция «${reaction}»` : ''}`,
        tone: won === (attackerSide === viewer) ? 'good' : 'bad',
      };
      continue;
    }
    if (/отходит на запасные позиции/.test(e.text)) {
      const at = e.text.match(/атакуют (\w+):/)?.[1];
      if (at) {
        touch(at, 'attack');
        banner = { id: nextId++, text: `${at}: оборона отошла без боя`, tone: attackerSide === viewer ? 'good' : 'bad' };
      }
      continue;
    }
    const foiled = e.text.match(/атакуют (\w+): атака сорвана контратакой/);
    if (foiled) {
      touch(foiled[1], 'attack');
      banner = {
        id: nextId++,
        text: `${foiled[1]}: атака сорвана`,
        detail: 'контратака выбила всех атакующих',
        tone: attackerSide === viewer ? 'bad' : 'good',
      };
      continue;
    }
    const raid = e.text.match(/^(Артналёт|Налёт) (?:по|на) (\w+): снято (\d+)\.$/);
    if (raid) {
      touch(raid[2], raid[1] === 'Артналёт' ? 'fire' : 'air');
      banner = {
        id: nextId++,
        text: `${raid[2]}: ${raid[1] === 'Артналёт' ? 'артналёт' : 'авиаудар'}`,
        detail: raid[3] === '0' ? 'потерь нет' : `снято прочности: ${raid[3]}`,
        tone: attackerSide === viewer ? 'good' : 'bad',
      };
      continue;
    }
    const fire = e.text.match(/огонь по (\w+), урон (\d+)/);
    if (fire) {
      touch(fire[1], 'fire');
      if (!banner) banner = { id: nextId++, text: `${fire[1]}: артогонь`, detail: `урон ${fire[2]}`, tone: attackerSide === viewer ? 'good' : 'bad' };
      continue;
    }
    const air = e.text.match(/^Вылет: .* → (\w+)\.$/);
    if (air) {
      touch(air[1], 'air');
      if (!banner) banner = { id: nextId++, text: `${air[1]}: авиаудар`, tone: attackerSide === viewer ? 'good' : 'bad' };
    }
  }

  // Потери по клеткам: где рота стояла до действия.
  const after = new Map(next.units.map((u) => [u.id, u]));
  const killed = { own: 0, enemy: 0 };
  for (const u of prev.units) {
    const n = after.get(u.id);
    const lost = u.hp - (n?.hp ?? 0);
    if (lost <= 0) continue;
    if (u.side !== viewer && !visible.has(u.at)) continue;
    const fx = touch(u.at, 'loss');
    fx.dmg += lost;
    if (!n) {
      fx.killed += 1;
      killed[u.side === viewer ? 'own' : 'enemy'] += 1;
    }
  }
  for (const f of byTile.values()) {
    if (f.kind !== 'fire' && f.kind !== 'air') continue;
    f.blank = f.dmg === 0 && groundAt(prev, f.at).some((u) => u.side !== attackerSide && (u.side === viewer || visible.has(f.at)));
  }
  if (banner && (killed.own || killed.enemy)) {
    const parts = [killed.enemy ? `уничтожено рот противника: ${killed.enemy}` : '', killed.own ? `ваши потери: ${killed.own}` : ''].filter(Boolean);
    banner.detail = [banner.detail, parts.join(', ')].filter(Boolean).join('\n');
  }
  return { fx: [...byTile.values()].filter((f) => f.kind !== 'loss' || f.dmg > 0), banner };
}
