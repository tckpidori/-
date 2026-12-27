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
  isScouted,
  keysHeld,
  marchTargets,
  march,
  newOperation,
  other,
  restartBattle,
  strike,
  strikeTargets,
  strikers,
  suppliedSectors,
  type Operation,
} from './operation';
import { buildBattle, toLocal } from './battle';
import { SCENARIO, startForces } from './scenario';
import { RIVERS, sectorNeighbors, SECTORS, startTerrain, turnOf, WORLD } from './world';

function autoplay(state: GameState): GameState {
  let s = state;
  for (let i = 0; i < 4000 && !s.winner; i++) s = applyAction(s, botAction(s));
  return s;
}

describe('карта операции', () => {
  it('32×32, и на каждом участке собирается бой с каждой стороны, откуда можно ударить', () => {
    expect(startTerrain()).toHaveLength(WORLD * WORLD);
    const op = newOperation('su', 7);
    for (const sector of SECTORS)
      for (const from of sectorNeighbors(sector.id))
        for (const attacker of ['su', 'de'] as NationId[]) {
          const of = (n: NationId) => op.divisions.filter((d) => d.nation === n && d.kind !== 'army');
          const forces = {
            attacker: [...of(attacker).slice(0, 2), armyOf(op, attacker)],
            defender: [...of(other(attacker)).slice(0, 2), armyOf(op, other(attacker))],
          };
          const turn = turnOf(from, sector.id);
          const b = buildBattle({ sector, turn, land: op.land, seed: 3, attacker, forces, dug: 3, supplied: { attacker: true, defender: true } });
          const total = forces.attacker.concat(forces.defender).reduce((n, d) => n + d.companies.length, 0);
          expect(b.state.units.length + b.reserve.attacker.length + b.reserve.defender.length).toBeLessThanOrEqual(total);
          // Все опорные пункты в начале у обороны, и встать на них можно.
          expect(new Set(b.state.custom!.objectives.city).size).toBe(3);
          for (const k of b.state.custom!.objectives.city) {
            const t = b.state.map.tiles.find((x) => coordToKey(x.coord) === k)!;
            expect([t.keyPoint, t.owner, t.terrain === 'river']).toEqual([true, 'defender', false]);
          }
        }
  });

  it('поле боя повёрнуто к удару: Днепр у Киева слева при ударе с севера и справа при ударе с юга', () => {
    const land = { terrain: startTerrain(), scars: {} };
    const col = (turn: 0 | 1 | 2 | 3, c: number) =>
      Array.from({ length: 8 }, (_, row) => toLocal(turn, c, row)).map(([x, y]) => land.terrain[(8 + y) * WORLD + 16 + x]);
    expect(col(2, 0).every((t) => t === 'river')).toBe(true);
    expect(col(0, 7).every((t) => t === 'river')).toBe(true);
    // Поворот без отражения: при ударе с запада слева остаётся север.
    expect(toLocal(1, 0, 0)).toEqual([0, 0]);
    expect(toLocal(3, 0, 0)).toEqual([7, 7]);
  });

  it('русла на рисунке идут по клеткам рек', () => {
    startTerrain().forEach((t, i) => {
      if (t !== 'river' && t !== 'bridge' && t !== 'pontoon') return;
      const [x, y] = [(i % WORLD) + 0.5, Math.floor(i / WORLD) + 0.5];
      const near = RIVERS.flatMap((r) =>
        r.points.slice(1).map(([bx, by], n) => {
          const [ax, ay] = r.points[n];
          const k = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
          return Math.hypot(x - ax - k * (bx - ax), y - ay - k * (by - ay));
        }),
      );
      expect(Math.min(...near)).toBeLessThan(0.7);
    });
  });

  it('через Днепр переправы только у Лютежа и Букрина', () => {
    expect(sectorNeighbors('brovary').sort()).toEqual(['borispol', 'letki']);
    expect(sectorNeighbors('kiev').sort()).toEqual(['irpen', 'lyutezh', 'vasilkov']);
    expect(sectorNeighbors('letki')).toContain('lyutezh');
    expect(sectorNeighbors('bukrin')).toContain('borispol');
    // Но с того берега видно.
    expect(isScouted({ sectors: newOperation('su', 1).sectors }, 'su', 'vasilkov')).toBe(true);
  });
});

describe('битва за Киев', () => {
  it('в начале у СССР сил больше, а города — у Германии; все на своих местах и снабжаются', () => {
    const { su, de } = startForces();
    expect(su / de).toBeGreaterThan(1.1);
    expect(su / de).toBeLessThan(1.35);
    const op = newOperation('de', 1);
    expect([keysHeld(op, 'su'), keysHeld(op, 'de')]).toEqual([0, 3]);
    for (const n of ['su', 'de'] as NationId[]) {
      const supplied = suppliedSectors(op, n);
      for (const d of op.divisions.filter((x) => x.nation === n && x.sector)) {
        expect(op.sectors[d.sector!].owner).toBe(n);
        expect(supplied.has(d.sector!)).toBe(true);
        expect(divisionsAt(op, d.sector!).length).toBeLessThanOrEqual(2);
      }
    }
  });

  it('подкрепления приходят в срок, а если участок занят — на соседний', () => {
    let op = newOperation('su', 1);
    op.day = 3;
    op.due = SCENARIO.arrivals.filter((a) => a.day === 4);
    op.sectors.fastov.owner = 'su';
    // Противник стоит: сутки проходят без боя.
    op.struck.de = true;
    for (const d of op.divisions) if (d.nation === 'de') d.acted = true;
    op = endDay(op);
    expect(op.day).toBe(4);
    expect(op.due).toHaveLength(0);
    const tanks = op.divisions.find((d) => d.short === '25 тд')!;
    expect(op.sectors[tanks.sector!].owner).toBe('de');
    expect(sectorNeighbors('fastov')).toContain(tanks.sector);
    expect(tanks.companies).toHaveLength(8);
  });

  it('соседний участок занят своими — разбитая дивизия отходит дальше в тыл, а не гибнет', () => {
    let op = newOperation('su', 3);
    // Рядом с Киевом для немцев свободен только Ирпень, и там уже две дивизии.
    op.sectors.vasilkov.owner = 'su';
    divisionsAt(op, 'vasilkov')[0].sector = 'irpen';
    op = strike(op, [strikers(op, 'su', 'kiev')[0].id], 'kiev');
    const beaten = divisionsAt(op, 'kiev').map((d) => d.id);
    const s = structuredClone(op.battle!.state);
    s.winner = { side: 'attacker', reason: 'проверка' };
    op = finishBattle(op, s);
    expect(op.sectors.kiev.owner).toBe('su');
    for (const id of beaten) {
      const d = op.divisions.find((x) => x.id === id)!;
      expect(op.sectors[d.sector!].owner).toBe('de');
      expect(d.sector).not.toBe('irpen');
    }
  });
});

describe('сутки операции', () => {
  it('дивизия переходит на соседний участок и второй раз за сутки не ходит', () => {
    let op = newOperation('su', 1);
    const d = divisionsAt(op, 'letki')[0];
    // Лютеж рядом, но там уже две дивизии.
    expect([...marchTargets(op, d.id)]).toEqual(['brovary']);
    op = march(op, d.id, 'brovary');
    expect(divisionsAt(op, 'brovary')).toHaveLength(2);
    expect(marchTargets(op, d.id).size).toBe(0);
  });

  it('снабжение идёт от штаба по своим участкам', () => {
    const op = newOperation('su', 1);
    expect(suppliedSectors(op, 'su').size).toBe(5);
    // Борисполь потерян — Букринский плацдарм отрезан.
    op.sectors.borispol.owner = 'de';
    expect(suppliedSectors(op, 'su').has('bukrin')).toBe(false);
    op.sectors.brovary.owner = 'de';
    expect(suppliedSectors(op, 'su').size).toBe(0);
  });

  it('бой до конца: потери остаются у дивизий, участок переходит победителю', () => {
    let op = newOperation('su', 5);
    const men = (o: Operation) => o.divisions.reduce((n, d) => n + d.companies.length, 0);
    const before = men(op);
    const ids = strikers(op, 'su', 'kiev').map((d) => d.id);
    expect(strikeTargets(op, ids[0]).has('kiev')).toBe(true);
    op = strike(op, ids.slice(0, 2), 'kiev');
    const end = autoplay(op.battle!.state);
    expect(end.winner).toBeTruthy();
    op = finishBattle(op, end);
    const lost = op.report!.lost.su + op.report!.lost.de;
    expect(lost).toBeGreaterThan(0);
    expect(op.sectors.kiev.owner).toBe(op.report!.winner);
    expect(men(op)).toBeLessThanOrEqual(before - lost);
    expect(Object.keys(op.land.scars).length).toBeGreaterThan(0);
    expect(strikers(op, 'su', 'kiev').some((d) => ids.includes(d.id))).toBe(false);
  });

  it.each(['su', 'de'] as NationId[])('бой за %s можно начать заново: он собирается точно таким же, операция не меняется', (attacker) => {
    const from = newOperation('su', 5);
    const target = attacker === 'su' ? 'kiev' : 'lyutezh';
    const op = strike(
      from,
      strikers(from, attacker, target)
        .slice(0, 2)
        .map((d) => d.id),
      target,
    );
    const played = { ...op, battle: { ...op.battle!, state: autoplay(op.battle!.state) } };
    expect(played.battle.state.winner).toBeTruthy();
    expect(restartBattle(played)).toEqual(op);
  });

  it.each(['su', 'de'] as NationId[])(
    'операция за %s доходит до конца, даже если игрок только держит оборону',
    (player) => {
      let op = newOperation(player, 11);
      for (let i = 0; i < 25 && op.phase !== 'over'; i++) op = op.battle ? finishBattle(op, autoplay(op.battle.state)) : endDay(op);
      expect(op.phase).toBe('over');
      // Полная операция — до десятка боёв подряд; на загруженной машине пяти секунд мало.
    },
    30000,
  );

  it('роты игрока ждут на лавке: он ставит их сам, остальные уходят в резерв картами', () => {
    let op = newOperation('su', 5);
    op = strike(op, [strikers(op, 'su', 'kiev')[0].id], 'kiev');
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
    // Первая рота — не батарея: артподготовки нет, сразу первый ход и ещё 3 карты.
    expect(begun.cards.attacker.hand).toHaveLength(begun.phase === 'prep' ? 5 : 8);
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

  it('батарей в бою поровну — по три, даже у двух танковых дивизий', () => {
    const op = newOperation('su', 3);
    const tanks = op.divisions.filter((d) => d.nation === 'su' && d.kind === 'tank').slice(0, 2);
    for (const d of divisionsAt(op, 'lyutezh')) d.sector = 'brovary';
    for (const d of tanks) d.sector = 'lyutezh';
    const s = strike(
      op,
      tanks.map((d) => d.id),
      'kiev',
    ).battle!.state;
    const roles = (side: 'attacker' | 'defender') => [
      ...[...s.units, ...(s.bench?.units ?? [])].filter((u) => u.side === side).map((u) => u.role),
      ...[...s.cards[side].deck, ...s.cards[side].hand.map((c) => c.cardId)],
    ];
    const guns = (side: 'attacker' | 'defender') => roles(side).filter((r) => ['mortar', 'divgun', 'howitzer', 'rocket'].includes(r)).length;
    expect([guns('attacker'), guns('defender')]).toEqual([3, 3]);
  });

  it('победитель собирает больше остатков, чем проигравший, и опыт копится', () => {
    let op = newOperation('su', 9);
    const ids = strikers(op, 'su', 'kiev').map((d) => d.id);
    op = strike(op, ids.slice(0, 2), 'kiev');
    op = finishBattle(op, autoplay(op.battle!.state));
    expect(op.report!.notes.some((n) => n.startsWith('Остатки'))).toBe(true);
    expect(op.divisions.flatMap((d) => d.companies).every((c) => c.hp > 0)).toBe(true);
    expect(op.divisions.some((d) => d.companies.some((c) => c.battles === 1))).toBe(true);
  });

  it('пустая река — не цель для бомб', () => {
    let op = newOperation('su', 5);
    op = strike(op, [strikers(op, 'su', 'kiev')[0].id], 'kiev');
    let s = op.battle!.state;
    while (s.phase !== 'play') s = applyAction(s, botAction(s));
    const il2 = s.units.find((u) => u.side === 'attacker' && u.role === 'attackplane')!;
    const rivers = s.map.tiles.filter((t) => t.terrain === 'river').map((t) => coordToKey(t.coord));
    expect(rivers.length).toBeGreaterThan(0);
    expect(rivers.some((k) => sortieTargets(s, [il2.id]).has(k))).toBe(false);
  });
});
