import { describe, expect, it } from 'vitest';
import { calmGame } from './testing';
import { applyAction, computeCombat, fireTargets, isRevealed, supportUnits, tileOf, type GameState } from './game';
import type { Side } from './types';

function empty(): GameState {
  const s = calmGame();
  s.units = [];
  for (const t of s.map.tiles) t.forts = [];
  s.sides.attacker.orders = 6;
  return s;
}

let n = 0;
function place(state: GameState, side: Side, role: string, at: string, hp = 2) {
  const id = `a${n++}`;
  state.units.push({ id, role, side, at, hp, acted: false, moved: false, battered: false, revealedUntil: 0, firedTurn: 0, supportedTurn: 0, reloadUntil: 0 });
  return id;
}
const unit = (s: GameState, id: string) => s.units.find((u) => u.id === id);

describe('артиллерия: огонь', () => {
  it('урон = огонь − укрытие, минимум 1; распределение с самого дорогого', () => {
    const s = empty();
    const gun = place(s, 'attacker', 'howitzer', 'D2'); // огонь 2
    place(s, 'attacker', 'rifle', 'E3'); // глаза
    const tank = place(s, 'defender', 'mediumtank', 'F3', 3); // Pz.IV: дороже
    const rifle = place(s, 'defender', 'rifle', 'F3');
    const next = applyAction(s, { type: 'fire', target: 'F3', unitIds: [gun] });
    // Лес: укрытие 1 → урон 1, и достаётся он танку.
    expect(unit(next, tank)!.hp).toBe(2);
    expect(unit(next, rifle)!.hp).toBe(2);
    // В открытом поле гаубица снимает все 2.
    tileOf(s, 'F3').terrain = 'field';
    const open = applyAction(s, { type: 'fire', target: 'F3', unitIds: [gun] });
    expect(unit(open, tank)!.hp).toBe(2);
    expect(unit(open, rifle)!.hp).toBe(1);
    expect(isRevealed(next, unit(next, gun)!)).toBe(true);
    expect(next.sides.attacker.orders).toBe(5);
  });

  it('окоп и ДОТ снижают урон, но не ниже 1', () => {
    const s = empty();
    const mortar = place(s, 'attacker', 'mortar', 'E2'); // огонь 2
    place(s, 'attacker', 'rifle', 'E3');
    const r = place(s, 'defender', 'rifle', 'F3');
    tileOf(s, 'F3').forts = ['trench', 'bunker'];
    const next = applyAction(s, { type: 'fire', target: 'F3', unitIds: [mortar] });
    expect(unit(next, r)!.hp).toBe(1);
  });

  it('батарея, двигавшаяся в этот ход, не стреляет и не поддерживает', () => {
    let s = empty();
    const gun = place(s, 'attacker', 'divgun', 'D2');
    place(s, 'attacker', 'rifle', 'E3');
    place(s, 'defender', 'rifle', 'F3');
    expect(supportUnits(s, 'attacker', 'F3').map((u) => u.id)).toEqual([gun]);
    s = applyAction(s, { type: 'move', unitIds: [gun], to: 'E2' });
    expect(fireTargets(s, [gun]).size).toBe(0);
    expect(() => applyAction(s, { type: 'fire', target: 'F3', unitIds: [gun] })).toThrow(/двигалась/);
    expect(supportUnits(s, 'attacker', 'F3')).toHaveLength(0);
  });

  it('выстрелив, батарея больше не двигается в этот ход', () => {
    const s = empty();
    const gun = place(s, 'attacker', 'divgun', 'E2');
    place(s, 'attacker', 'rifle', 'E3');
    place(s, 'defender', 'rifle', 'F3');
    const next = applyAction(s, { type: 'fire', target: 'F3', unitIds: [gun] });
    expect(() => applyAction(next, { type: 'move', unitIds: [gun], to: 'D2' })).toThrow();
  });

  it('по объектам можно бить вне обзора, по прочим клеткам — нет', () => {
    const s = empty();
    const how = place(s, 'attacker', 'howitzer', 'F2'); // дальность 4
    const t = fireTargets(s, [how]);
    expect(t.has('F6')).toBe(true); // городской аэродром: объект
    expect(t.has('G6')).toBe(true); // КП — тоже объект
    expect(t.has('F5')).toBe(false); // поле вне обзора: гаубица видит только на 2
    expect(t.has('F4')).toBe(false); // река
  });
});

describe('тяжёлые гаубицы', () => {
  it('город → руины, снимают одно укрепление (сначала ДОТ)', () => {
    const s = empty();
    const how = place(s, 'attacker', 'howitzer', 'D2');
    place(s, 'attacker', 'recon', 'D3'); // видит D5 (дистанция 2)
    tileOf(s, 'D5').forts = ['trench', 'bunker'];
    const next = applyAction(s, { type: 'fire', target: 'D5', unitIds: [how] });
    expect(tileOf(next, 'D5').terrain).toBe('ruins');
    expect(tileOf(next, 'D5').keyPoint).toBe(true);
    expect(tileOf(next, 'D5').forts).toEqual(['trench']);
  });

  it('мост взрывается и становится рекой; КП разрушен — не даёт приказ', () => {
    const s = empty();
    const how = place(s, 'attacker', 'howitzer', 'C2');
    const a = applyAction(s, { type: 'fire', target: 'B4', unitIds: [how] });
    expect(tileOf(a, 'B4').terrain).toBe('river');
    expect(tileOf(a, 'B4').owner).toBeNull();

    const s2 = empty();
    s2.active = 'defender';
    s2.sides.defender.orders = 6;
    const how2 = place(s2, 'defender', 'howitzer', 'F6');
    const b = applyAction(s2, { type: 'fire', target: 'F2', unitIds: [how2] });
    expect(tileOf(b, 'F2').damaged).toBe(true);
    const c = applyAction(applyAction(b, { type: 'endTurn' }), { type: 'endTurn' });
    expect(c.sides.attacker.orders).toBe(5); // 4 + один целый КП (C2)
  });
});

describe('РСЗО и снабжение', () => {
  it('РСЗО: +1 урона по соседним вражеским клеткам и перезарядка на следующий ход', () => {
    let s = empty();
    const rocket = place(s, 'attacker', 'rocket', 'D2');
    place(s, 'attacker', 'recon', 'E3');
    const target = place(s, 'defender', 'rifle', 'F3');
    const near = place(s, 'defender', 'rifle', 'G3');
    s = applyAction(s, { type: 'fire', target: 'F3', unitIds: [rocket] });
    expect(unit(s, target)!.hp).toBe(1); // по цели 1 и по соседней клетке 1
    expect(unit(s, near)!.hp).toBe(1);
    s = applyAction(applyAction(s, { type: 'endTurn' }), { type: 'endTurn' });
    expect(() => applyAction(s, { type: 'fire', target: 'G3', unitIds: [rocket] })).toThrow(/перезаряжается/);
  });

  it('батарея после выстрела пропускает свой ход (без снабжения — тоже)', () => {
    let s = empty();
    // Отрезанная батарея: Оборона держит всё вокруг? Проще: Атакующий без снабжения на A3.
    tileOf(s, 'A3').owner = 'attacker';
    tileOf(s, 'A2').owner = 'defender';
    const mortar = place(s, 'attacker', 'mortar', 'A3');
    place(s, 'defender', 'rifle', 'B3');
    s = applyAction(s, { type: 'fire', target: 'B3', unitIds: [mortar] });
    s = applyAction(applyAction(s, { type: 'endTurn' }), { type: 'endTurn' });
    expect(() => applyAction(s, { type: 'fire', target: 'B3', unitIds: [mortar] })).toThrow(/перезаряжается|через ход/);
  });
});

describe('поддержка в бою', () => {
  it('батареи сами поддерживают только атаку; оборону — лишь «Заградительным огнём»', () => {
    const s = empty();
    const a = place(s, 'attacker', 'assault', 'E3');
    place(s, 'attacker', 'divgun', 'D2'); // F3 на дистанции 2 → +2
    place(s, 'defender', 'rifle', 'F3');
    place(s, 'defender', 'mortar', 'G5'); // в дальности, но сама оборону не поддерживает
    const r = computeCombat(s, { type: 'attack', target: 'F3', unitIds: [a] });
    expect(r.attackSupport).toBe(2);
    expect(r.defenseSupport).toBe(0);
    expect(r.attack).toBe(4 + 1 + 2); // штурмовая 4, с фланга +1, поддержка 2
    const next = applyAction(s, { type: 'attack', target: 'F3', unitIds: [a] });
    // Поддержавшая батарея больше не поддерживает в этот ход.
    expect(supportUnits(next, 'attacker', 'F3')).toHaveLength(0);
  });
});
