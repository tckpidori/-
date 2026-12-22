import { describe, expect, it } from 'vitest';
import { botAction } from '../bot/bot';
import { applyAction, fieldCount, relocateTargets, sortieTargets, type GameState } from '../engine/game';
import { coordToKey } from '../engine/map';
import type { NationId } from '../data/nations';
import {
  armyOf,
  divisionsAt,
  endDay,
  finishBattle,
  marchTargets,
  march,
  newOperation,
  other,
  strike,
  strikeTargets,
  strikers,
  suppliedSectors,
  type Operation,
} from './operation';
import { buildBattle } from './battle';
import { SECTORS, startTerrain, WORLD } from './world';

function autoplay(state: GameState): GameState {
  let s = state;
  for (let i = 0; i < 4000 && !s.winner; i++) s = applyAction(s, botAction(s));
  return s;
}

describe('карта операции', () => {
  it('32×32, и на каждом участке собирается бой в обе стороны', () => {
    expect(startTerrain()).toHaveLength(WORLD * WORLD);
    const op = newOperation('su', 7);
    for (const sector of SECTORS)
      for (const attacker of ['su', 'de'] as NationId[]) {
        const of = (n: NationId) => op.divisions.filter((d) => d.nation === n && d.kind !== 'army');
        const forces = {
          attacker: [...of(attacker).slice(1, 3), armyOf(op, attacker)],
          defender: [...of(other(attacker)).slice(1, 3), armyOf(op, other(attacker))],
        };
        const b = buildBattle({ sector, land: op.land, seed: 3, attacker, forces, dug: 3, supplied: { attacker: true, defender: true } });
        const total = forces.attacker.concat(forces.defender).reduce((n, d) => n + d.companies.length, 0);
        expect(b.state.units.length + b.reserve.attacker.length + b.reserve.defender.length).toBeLessThanOrEqual(total);
        // Все опорные пункты в начале у обороны.
        for (const k of b.state.custom!.objectives.city)
          expect(b.state.map.tiles.find((t) => t.keyPoint && t.owner === 'defender' && `${'ABCDEFGH'[t.coord.col]}${t.coord.row + 1}` === k)).toBeTruthy();
      }
  });
});

describe('сутки операции', () => {
  it('дивизия переходит на соседний участок и второй раз за сутки не ходит', () => {
    let op = newOperation('su', 1);
    const d = divisionsAt(op, 'dubki')[0];
    expect([...marchTargets(op, d.id)].sort()).toEqual(['sosnovka', 'uzlovaya'].sort());
    op = march(op, d.id, 'uzlovaya');
    expect(divisionsAt(op, 'uzlovaya')).toHaveLength(1);
    expect(marchTargets(op, d.id).size).toBe(0);
  });

  it('снабжение идёт от штаба по своим участкам', () => {
    const op = newOperation('su', 1);
    expect(suppliedSectors(op, 'su').size).toBe(8);
    op.sectors.uzlovaya.owner = 'de';
    expect(suppliedSectors(op, 'su').size).toBe(0);
  });

  it('бой до конца: потери остаются у дивизий, участок переходит победителю', () => {
    let op = newOperation('su', 5);
    const men = (o: Operation) => o.divisions.reduce((n, d) => n + d.companies.length, 0);
    const before = men(op);
    const ids = strikers(op, 'su', 'brody').map((d) => d.id);
    expect(strikeTargets(op, ids[0]).has('brody')).toBe(true);
    op = strike(op, ids.slice(0, 2), 'brody');
    const end = autoplay(op.battle!.state);
    expect(end.winner).toBeTruthy();
    op = finishBattle(op, end);
    const lost = op.report!.lost.su + op.report!.lost.de;
    expect(lost).toBeGreaterThan(0);
    expect(op.sectors.brody.owner).toBe(op.report!.winner);
    expect(men(op)).toBeLessThanOrEqual(before - lost);
    expect(Object.keys(op.land.scars).length).toBeGreaterThan(0);
    expect(strikers(op, 'su', 'brody').some((d) => ids.includes(d.id))).toBe(false);
  });

  it('операция доходит до конца, даже если игрок только держит оборону', () => {
    for (const player of ['su', 'de'] as NationId[]) {
      let op = newOperation(player, 11);
      for (let i = 0; i < 20 && op.phase !== 'over'; i++) {
        op = op.battle ? finishBattle(op, autoplay(op.battle.state)) : endDay(op);
      }
      expect(op.phase).toBe('over');
    }
  });

  it('роты игрока ждут на лавке: он ставит их сам, остальные уходят в резерв картами', () => {
    let op = newOperation('su', 5);
    op = strike(op, [strikers(op, 'su', 'brody')[0].id], 'brody');
    let s = op.battle!.state;
    expect(s.phase).toBe('setup');
    expect(s.active).toBe('attacker');
    const waiting = s.bench!.units.length;
    expect(waiting).toBeGreaterThan(5);
    expect(fieldCount(s, 'attacker')).toBe(0);
    expect(fieldCount(s, 'defender')).toBeGreaterThan(0);
    expect(() => applyAction(s, { type: 'ready' })).toThrow(/пустое/);
    // Ставим одну роту, убираем и ставим снова.
    const first = s.bench!.units[0];
    const to = [...relocateTargets(s, first.id)][0];
    s = applyAction(s, { type: 'place', unitId: first.id, to });
    expect(s.units.find((u) => u.id === first.id)!.at).toBe(to);
    s = applyAction(s, { type: 'recall', unitId: first.id });
    expect(s.bench!.units).toHaveLength(waiting);
    s = applyAction(s, { type: 'place', unitId: first.id, to });
    const begun = applyAction(s, { type: 'ready' });
    expect(begun.bench).toBeUndefined();
    expect(begun.reserved!.attacker).toHaveLength(waiting - 1);
    // Первая рота — не батарея: артподготовки нет, сразу первый ход и ещё 2 карты.
    expect(begun.cards.attacker.hand).toHaveLength(begun.phase === 'prep' ? 5 : 7);
    // Авто-расстановка не трогает то, что игрок поставил сам, и не выходит за предел поля.
    const limit = s.bench!.limit;
    s = applyAction(s, { type: 'autoSetup' });
    expect(s.units.find((u) => u.id === first.id)!.at).toBe(to);
    expect(fieldCount(s, 'attacker')).toBe(Math.min(limit, waiting));
    // Рота, которая так и осталась картой, после боя цела.
    const before = op.divisions.flatMap((d) => d.companies).length;
    op = finishBattle({ ...op, battle: { ...op.battle!, state: begun } }, autoplay(begun));
    const kept = new Set(op.divisions.flatMap((d) => d.companies).map((c) => c.id));
    expect(before - kept.size).toBe(op.report!.lost.su + op.report!.lost.de);
  });

  it('победитель собирает больше остатков, чем проигравший, и опыт копится', () => {
    let op = newOperation('su', 9);
    const ids = strikers(op, 'su', 'zareche').map((d) => d.id);
    op = strike(op, ids.slice(0, 2), 'zareche');
    op = finishBattle(op, autoplay(op.battle!.state));
    expect(op.report!.notes.some((n) => n.startsWith('Остатки'))).toBe(true);
    expect(op.divisions.flatMap((d) => d.companies).every((c) => c.hp > 0)).toBe(true);
    expect(op.divisions.some((d) => d.companies.some((c) => c.battles === 1))).toBe(true);
  });

  it('пустая река — не цель для бомб', () => {
    let op = newOperation('su', 5);
    op = strike(op, [strikers(op, 'su', 'brody')[0].id], 'brody');
    let s = op.battle!.state;
    while (s.phase !== 'play') s = applyAction(s, botAction(s));
    const il2 = s.units.find((u) => u.side === 'attacker' && u.role === 'attackplane')!;
    const rivers = s.map.tiles.filter((t) => t.terrain === 'river').map((t) => coordToKey(t.coord));
    expect(rivers.length).toBeGreaterThan(0);
    expect(rivers.some((k) => sortieTargets(s, [il2.id]).has(k))).toBe(false);
  });
});
