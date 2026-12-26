import { describe, expect, it } from 'vitest';
import { applyAction, attackTargets, moveOptions, moveTargets, newGame, nextTurnOf, tacticTargets, tileOf, unitDef, type GameState } from './game';
import { coordToKey } from './map';
import type { Side } from './types';

/** Чистое поле: свои ряды 1–3, у противника 4–8, без рот. */
function empty(): GameState {
  const s = newGame({ seed: 1 });
  s.units = [];
  s.weather = 'clear';
  s.cards.attacker.hand = [];
  s.sides.attacker.supply = 15;
  s.sides.attacker.orders = 4;
  for (const t of s.map.tiles) {
    t.terrain = 'field';
    t.forts = [];
    t.owner = t.coord.row <= 2 ? 'attacker' : 'defender';
  }
  tileOf(s, 'A1').terrain = 'hq';
  tileOf(s, 'A8').terrain = 'hq';
  return s;
}
let n = 0;
function place(s: GameState, side: Side, role: string, at: string, hp?: number): string {
  const id = `t${n++}`;
  const unit = { id, role, side, at, hp: 0, acted: false, moved: false, battered: false, revealedUntil: 0, firedTurn: 0, supportedTurn: 0, reloadUntil: 0 };
  unit.hp = hp ?? unitDef(s, unit).hp;
  s.units.push(unit);
  return id;
}
const unit = (s: GameState, id: string) => s.units.find((u) => u.id === id)!;
function play(s: GameState, cardId: string, target?: string): GameState {
  const uid = `x${n++}`;
  s.cards.attacker.hand.push({ uid, cardId });
  return applyAction(s, { type: 'play', uid, target });
}

describe('танки в движении', () => {
  it('занимают три пустые клетки противника за приказ, пехота — одну', () => {
    const s = empty();
    const tank = place(s, 'attacker', 'mediumtank', 'D3');
    const rifle = place(s, 'attacker', 'rifle', 'F3');
    for (const k of ['D4', 'D5', 'D6', 'D7']) tileOf(s, k).terrain = 'field';
    expect(moveTargets(s, [tank]).has('D6')).toBe(true);
    expect(moveTargets(s, [tank]).has('D7')).toBe(false);
    expect(moveTargets(s, [rifle]).has('F5')).toBe(false);
    const next = applyAction(s, { type: 'move', unitIds: [tank], to: 'D6' });
    expect(['D4', 'D5', 'D6'].map((k) => tileOf(next, k).owner)).toEqual(['attacker', 'attacker', 'attacker']);
    expect(unit(next, tank).at).toBe('D6');
  });

  it('с пехотой в одной клетке: рядом идут все, дальше — одни танки', () => {
    const s = empty();
    for (const k of ['D4', 'D5', 'D6']) tileOf(s, k).terrain = 'field';
    const tank = place(s, 'attacker', 'mediumtank', 'D3');
    const rifle = place(s, 'attacker', 'rifle', 'D3');
    const go = moveOptions(s, [tank, rifle]);
    expect(go.get('D4')).toEqual([tank, rifle]);
    expect(go.get('D6')).toEqual([tank]);
  });

  it('в тумане путь не выдаёт скрытую роту: группа останавливается перед ней', () => {
    const s = empty();
    s.weather = 'fog'; // обзор — одна клетка
    for (const k of ['D4', 'D5', 'D6']) tileOf(s, k).terrain = 'field';
    const tank = place(s, 'attacker', 'mediumtank', 'D3');
    const foe = place(s, 'defender', 'rifle', 'D5');
    expect(moveTargets(s, [tank]).has('D6')).toBe(true);
    const next = applyAction(s, { type: 'move', unitIds: [tank], to: 'D6' });
    expect(unit(next, tank).at).toBe('D4');
    expect(tileOf(next, 'D5').owner).toBe('defender');
    expect(unit(next, foe).revealedUntil).toBeGreaterThan(0);
  });

  it('город и руины штурмуют и занимают сами, без пехоты', () => {
    for (const terrain of ['city', 'ruins'] as const) {
      const s = empty();
      Object.assign(tileOf(s, 'D4'), { terrain, owner: 'defender' });
      s.cards.defender.hand = []; // без карт-ответов бой решается сразу
      const tanks = [1, 2].map(() => place(s, 'attacker', 'heavytank', 'D3'));
      expect(moveTargets(s, tanks).has('D4')).toBe(true);
      const foe = place(s, 'defender', 'mortar', 'D4');
      expect(attackTargets(s, tanks).has('D4')).toBe(true);
      const next = applyAction(s, { type: 'attack', unitIds: tanks, target: 'D4' });
      expect(unit(next, foe)).toBeUndefined();
      expect(tileOf(next, 'D4').owner).toBe('attacker');
      expect(unit(next, tanks[0]).at).toBe('D4');
    }
  });

  it('штаб с ходу не берут: только с соседней клетки', () => {
    const s = empty();
    const hq = s.map.tiles.find((t) => t.terrain === 'hq' && t.owner === 'defender')!;
    const key = (row: number) => coordToKey({ col: hq.coord.col, row });
    for (const row of [4, 5, 6]) Object.assign(tileOf(s, key(row)), { terrain: 'field', owner: 'attacker' });
    const far = place(s, 'attacker', 'mediumtank', key(5));
    const near = place(s, 'attacker', 'mediumtank', key(6));
    expect(moveTargets(s, [far]).has(key(7))).toBe(false);
    expect(moveTargets(s, [near]).has(key(7))).toBe(true);
  });

  it('через роту противника не проходят; мина на пути срабатывает', () => {
    const s = empty();
    const tank = place(s, 'attacker', 'mediumtank', 'D3', 3);
    for (const k of ['C4', 'E4']) place(s, 'defender', 'rifle', k);
    tileOf(s, 'D4').forts = ['mines'];
    const next = applyAction(s, { type: 'move', unitIds: [tank], to: 'D5' });
    expect(unit(next, tank).hp).toBe(2);
    place(s, 'defender', 'rifle', 'D4');
    expect(moveTargets(s, [tank]).has('D5')).toBe(false);
  });
});

describe('новые карты', () => {
  it('«Сводная рота» повторяет самую сильную роту клетки с той же прочностью; полная клетка — встаёт рядом', () => {
    const s = empty();
    place(s, 'attacker', 'rifle', 'D2');
    place(s, 'attacker', 'mediumtank', 'D2', 2);
    place(s, 'attacker', 'mortar', 'D2');
    place(s, 'attacker', 'divgun', 'G1');
    expect(tacticTargets(s, 'double').has('G1')).toBe(false); // батареи не дублируются
    const next = play(s, 'double', 'D2');
    const twin = next.units.find((u) => u.temp)!;
    expect(twin).toMatchObject({ role: 'mediumtank', hp: 2, acted: true });
    expect(twin.at).not.toBe('D2');
    expect(next.cards.attacker.discard).not.toContain('double');
  });

  it('госпиталь лечит пехоту и расчёты, ремонт — танки: на клетке и рядом', () => {
    const s = empty();
    const rifle = place(s, 'attacker', 'rifle', 'D2', 1);
    const gun = place(s, 'attacker', 'divgun', 'D1', 1);
    const tank = place(s, 'attacker', 'heavytank', 'E2', 1);
    const healed = play(s, 'hospital', 'D2');
    expect([unit(healed, rifle).hp, unit(healed, gun).hp, unit(healed, tank).hp]).toEqual([2, 2, 1]);
    const fixed = play(s, 'repair', 'D2');
    expect([unit(fixed, rifle).hp, unit(fixed, tank).hp]).toEqual([1, 3]);
  });

  it('марш удлиняет ход на этот ход; второй вылет поднимает самолёты и без них не играется', () => {
    const s = empty();
    const rifle = place(s, 'attacker', 'rifle', 'D1');
    expect(moveTargets(s, [rifle]).has('D3')).toBe(false);
    const marched = play(s, 'march');
    expect(moveTargets(marched, [rifle]).has('D3')).toBe(true);
    expect(marched.sides.attacker.orders).toBe(5);
    expect(() => play(s, 'secondSortie')).toThrow(/отправьте самолёты/);
    const plane = place(s, 'attacker', 'attackplane', 'B1');
    unit(s, plane).acted = true;
    expect(unit(play(s, 'secondSortie'), plane).acted).toBe(false);
  });

  it('диверсия режет приказы и снабжение противника один раз', () => {
    const s = empty();
    s.sides.defender.supply = 5;
    const plain = applyAction(s, { type: 'endTurn' });
    let cut = applyAction(play(s, 'sabotage'), { type: 'endTurn' });
    expect(cut.sides.defender.orders).toBe(plain.sides.defender.orders - 2);
    expect(cut.sides.defender.supply).toBe(plain.sides.defender.supply - 2);
    const orders = plain.sides.defender.orders;
    for (let i = 0; i < 2; i++) cut = applyAction(cut, { type: 'endTurn' });
    expect(cut.sides.defender.orders).toBe(orders);
    expect(nextTurnOf(cut, 'attacker')).toBeGreaterThan(cut.turn);
  });

  it('минное поле: мины здесь и на соседних своих, в журнале противника клетки нет', () => {
    const next = play(empty(), 'minefield', 'D3');
    expect(['D3', 'C3', 'E3', 'D2'].every((k) => tileOf(next, k).forts.includes('mines'))).toBe(true);
    expect(tileOf(next, 'D4').forts).toEqual([]);
    expect(next.log.filter((l) => l.only !== 'attacker').some((l) => l.text.includes('D3'))).toBe(false);
  });
});
