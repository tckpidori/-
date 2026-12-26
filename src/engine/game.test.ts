import { describe, expect, it } from 'vitest';
import { calmGame } from './testing';
import { STANDARD } from '../data/scenarios/standard';
import { applyAction, deployTargets, isAircraft, incomeFor, moveTargets, ordersFor, tileOf, unitsAt, type GameState } from './game';
import { keyToCoord, tileAt } from './map';
import { suppliedTiles } from './supply';
import type { Side } from './types';

function place(state: GameState, side: Side, role: string, at: string) {
  state.units.push({
    id: `t${state.units.length}`,
    role,
    side,
    at,
    hp: 2,
    acted: false,
    moved: false,
    battered: false,
    revealedUntil: 0,
    firedTurn: 0,
    supportedTurn: 0,
    reloadUntil: 0,
  });
  return state.units[state.units.length - 1].id;
}

function empty(): GameState {
  const s = calmGame();
  s.units = [];
  return s;
}

describe('стартовая расстановка', () => {
  it('совпадает со стартовыми силами сценария', () => {
    const s = calmGame();
    for (const side of ['attacker', 'defender'] as Side[]) {
      const counts: Record<string, number> = {};
      const air: Record<string, Record<string, number>> = {};
      for (const u of s.units.filter((x) => x.side === side)) {
        if (isAircraft(s, u)) {
          air[u.at] ??= {};
          air[u.at][u.role] = (air[u.at][u.role] ?? 0) + 1;
        } else counts[u.role] = (counts[u.role] ?? 0) + 1;
      }
      expect(counts).toEqual(STANDARD.startForces[side].ground);
      expect(air).toEqual(STANDARD.startForces[side].air);
    }
  });

  it('стоит на своих клетках и не превышает вместимость', () => {
    const s = calmGame();
    for (const u of s.units) expect(tileAt(s.map, keyToCoord(u.at)).owner).toBe(u.side);
    expect(moveTargets(s, []).size).toBe(0);
  });

  it('первый ход: доход и приказы Атакующего', () => {
    const s = calmGame();
    expect(incomeFor(s, 'attacker')).toBe(11);
    expect(incomeFor(s, 'defender')).toBe(9);
    expect(ordersFor(s, 'attacker')).toBe(6);
    expect(s.sides.attacker.supply).toBe(15); // 6 + 11, предел 15
    expect(s.sides.attacker.orders).toBe(6);
  });
});

describe('движение', () => {
  it('техника не входит в болото', () => {
    const s = empty();
    const tank = place(s, 'attacker', 'mediumtank', 'H2'); // соседи: G2 — болото
    expect(tileAt(s.map, keyToCoord('G2')).terrain).toBe('swamp');
    expect(moveTargets(s, [tank]).has('G2')).toBe(false);
    const rifle = place(s, 'attacker', 'rifle', 'H2');
    expect(moveTargets(s, [rifle]).has('G2')).toBe(true);
  });

  it('лес стоит технике двух шагов, в город она входит сама, но с остановкой', () => {
    const s = empty();
    const tank = place(s, 'attacker', 'mediumtank', 'D2');
    const t = moveTargets(s, [tank]);
    expect(t.has('E2')).toBe(true); // лес
    s.sides.attacker.nation = 'su';
    const heavy = place(s, 'attacker', 'heavytank', 'D2'); // ход 3: лес съедает два шага
    tileOf(s, 'F2').terrain = 'forest';
    expect(moveTargets(s, [heavy]).has('F2')).toBe(false);
    expect(moveTargets(s, [tank]).has('F2')).toBe(true);
    expect(t.has('E1')).toBe(true); // через штаб D1 на аэродром

    const panzer = place(s, 'defender', 'mediumtank', 'D7');
    s.active = 'defender';
    s.sides.defender.orders = 6;
    expect(moveTargets(s, [panzer]).has('D6')).toBe(true); // город, без пехоты
    expect(moveTargets(s, [panzer]).has('D5')).toBe(false); // сквозь город — нет
    const rifle = place(s, 'defender', 'rifle', 'D7');
    expect(moveTargets(s, [panzer, rifle]).has('D6')).toBe(true);
  });

  it('захват пустой клетки противника: движение заканчивается, клетка меняет владельца', () => {
    const s = empty();
    const rifle = place(s, 'attacker', 'rifle', 'E3');
    expect(tileAt(s.map, keyToCoord('F3')).owner).toBe('defender');
    const next = applyAction(s, { type: 'move', unitIds: [rifle], to: 'F3' });
    expect(tileAt(next.map, keyToCoord('F3')).owner).toBe('attacker');
    expect(unitsAt(next, 'F3')).toHaveLength(1);
    expect(next.sides.attacker.orders).toBe(s.sides.attacker.orders - 1);
    expect(() => applyAction(next, { type: 'move', unitIds: [rifle], to: 'E3' })).toThrow();
  });

  it('разведка за ход не проходит сквозь вражескую клетку', () => {
    const s = empty();
    const recon = place(s, 'attacker', 'recon', 'E3');
    const t = moveTargets(s, [recon]);
    expect(t.has('F3')).toBe(true);
    expect(t.has('G3')).toBe(false); // за F3, которая вражеская
    expect(t.has('E2')).toBe(true);
    expect(t.has('E1')).toBe(true); // два шага по своим
  });

  it('нельзя войти на клетку с вражескими юнитами', () => {
    const s = empty();
    const rifle = place(s, 'attacker', 'rifle', 'E3');
    place(s, 'defender', 'rifle', 'F3');
    expect(moveTargets(s, [rifle]).has('F3')).toBe(false);
  });

  it('учитывает вместимость клетки назначения', () => {
    const s = empty();
    const a = place(s, 'attacker', 'rifle', 'C2');
    place(s, 'attacker', 'rifle', 'D3');
    place(s, 'attacker', 'rifle', 'D3'); // деревня, вместимость 2
    expect(moveTargets(s, [a]).has('D3')).toBe(false);
  });
});

describe('снабжение', () => {
  it('на старте всё своё снабжено', () => {
    const s = calmGame();
    for (const side of ['attacker', 'defender'] as Side[]) {
      const own = s.map.tiles.filter((t) => t.owner === side).length;
      expect(suppliedTiles(s.map, side).size).toBe(own);
    }
  });

  it('клетки за отрезанным мостом без снабжения', () => {
    const s = empty();
    expect(suppliedTiles(s.map, 'defender').has('B3')).toBe(true);
    tileAt(s.map, keyToCoord('B4')).owner = 'attacker'; // мост B4 потерян
    const cut = suppliedTiles(s.map, 'defender');
    expect(cut.has('B3')).toBe(false);
    expect(cut.has('A3')).toBe(false);
    expect(cut.has('B5')).toBe(true);
    expect(cut.has('F3')).toBe(true); // восточный мост G4 ещё держится
  });
});

describe('выкладка', () => {
  it('резерв входит со своего края карты; списывает снабжение и приказ, карта уходит из игры', () => {
    const s = empty();
    const t = deployTargets(s, 'attacker', 'rifle');
    expect(t.has('A1')).toBe(true); // тыловой ряд
    expect(t.has('C2')).toBe(true); // КП
    expect(t.has('E3')).toBe(false); // третий ряд — уже не тыл
    expect([...deployTargets(s, 'defender', 'rifle')].every((k) => Number(k[1]) >= 7 || tileAt(s.map, keyToCoord(k)).terrain === 'station')).toBe(true);
    expect(deployTargets(s, 'attacker', 'mediumtank').has('B1')).toBe(true);
    s.cards.attacker.hand.push({ uid: 'tank', cardId: 'mediumtank' });
    const next = applyAction(s, { type: 'deploy', uid: 'tank', at: 'B1' });
    expect(next.sides.attacker.supply).toBe(s.sides.attacker.supply - 4);
    expect(next.sides.attacker.orders).toBe(s.sides.attacker.orders - 1);
    expect(unitsAt(next, 'B1')[0].acted).toBe(true);
    expect(next.cards.attacker.hand.some((c) => c.uid === 'tank')).toBe(false);
    expect(next.cards.attacker.discard).not.toContain('mediumtank');
  });

  it('не хватает снабжения — ошибка', () => {
    const s = empty();
    s.sides.attacker.supply = 3;
    s.cards.attacker.hand.push({ uid: 'tank', cardId: 'mediumtank' });
    expect(() => applyAction(s, { type: 'deploy', uid: 'tank', at: 'B1' })).toThrow(/снабжения/);
  });
});

describe('ходы', () => {
  it('после Обороны начинается новый раунд, юниты снова готовы', () => {
    let s = calmGame();
    const id = s.units.find((u) => u.at === 'D3')!.id;
    s = applyAction(s, { type: 'move', unitIds: [id], to: 'D2' });
    s = applyAction(s, { type: 'endTurn' });
    expect(s.active).toBe('defender');
    expect(s.round).toBe(1);
    s = applyAction(s, { type: 'endTurn' });
    expect(s.active).toBe('attacker');
    expect(s.round).toBe(2);
    expect(s.units.find((u) => u.id === id)!.acted).toBe(false);
  });
});
