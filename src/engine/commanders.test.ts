import { describe, expect, it } from 'vitest';
import { botAction } from '../bot/bot';
import type { CommandTrait } from '../data/commanders';
import { newOperation, strike, strikers } from '../operation/operation';
import {
  applyAction,
  attackTargets,
  fireTargets,
  moveOptions,
  moveTargets,
  newGame,
  sortieTargets,
  tileOf,
  unitDef,
  volleyDamage,
  type GameState,
} from './game';
import type { Side } from './types';

/** Чистое поле: свои ряды 1–3, у противника 4–8, аэродромы в тылу, без рот и карт. */
function field(own?: CommandTrait, foe?: CommandTrait): GameState {
  const s = newGame({ seed: 1, commanders: { ...(own ? { attacker: own } : {}), ...(foe ? { defender: foe } : {}) } });
  s.units = [];
  s.weather = 'clear';
  for (const side of ['attacker', 'defender'] as Side[]) {
    s.cards[side] = { hand: [], deck: [], reserve: [], discard: [] };
    s.sides[side].supply = 15;
    s.sides[side].orders = 4;
  }
  for (const t of s.map.tiles) {
    t.terrain = 'field';
    t.forts = [];
    t.owner = t.coord.row <= 2 ? 'attacker' : 'defender';
  }
  tileOf(s, 'A1').terrain = 'hq';
  tileOf(s, 'A8').terrain = 'hq';
  s.airfields = [];
  for (const at of ['E1', 'E8']) {
    tileOf(s, at).terrain = 'airfield';
    s.airfields.push({ at, kind: 'main', capacity: 4 });
  }
  return s;
}

let n = 0;
function place(s: GameState, side: Side, role: string, at: string, extra: Partial<GameState['units'][number]> = {}): string {
  const id = `m${n++}`;
  const base = { id, role, side, at, hp: 0, acted: false, moved: false, battered: false, revealedUntil: 0, firedTurn: 0, supportedTurn: 0, reloadUntil: 0 };
  s.units.push({ ...base, hp: unitDef(s, base).hp, ...extra });
  return id;
}
const unit = (s: GameState, id: string) => s.units.find((u) => u.id === id);

describe('командующий-танкист: удар с хода', () => {
  it('танк едет и бьёт в тот же ход, это два приказа; второй раз уже не едет', () => {
    const s = field('tanks');
    const tank = place(s, 'attacker', 'heavytank', 'D3');
    const foe = place(s, 'defender', 'mortar', 'D6');
    const near = applyAction(s, { type: 'move', unitIds: [tank], to: 'D5' });
    expect(unit(near, tank)!.acted).toBe(false);
    expect(moveTargets(near, [tank]).size).toBe(0);
    expect(attackTargets(near, [tank]).has('D6')).toBe(true);
    const hit = applyAction(near, { type: 'attack', unitIds: [tank], target: 'D6' });
    expect(unit(hit, foe)).toBeUndefined();
    expect(unit(hit, tank)!.acted).toBe(true);
    expect(hit.sides.attacker.orders).toBe(2);
  });

  it('без танкиста и у пехоты — как раньше: проехал, значит отходил', () => {
    const plain = field('guns');
    const tank = place(plain, 'attacker', 'heavytank', 'D3');
    place(plain, 'defender', 'mortar', 'D6');
    expect(unit(applyAction(plain, { type: 'move', unitIds: [tank], to: 'D5' }), tank)!.acted).toBe(true);
    const s = field('tanks');
    const rifle = place(s, 'attacker', 'rifle', 'D3');
    place(s, 'defender', 'mortar', 'D5');
    expect(unit(applyAction(s, { type: 'move', unitIds: [rifle], to: 'D4' }), rifle)!.acted).toBe(true);
  });

  it('рядом никого — танк отходил; проехавший танк не держит пехоту на клетке', () => {
    const s = field('tanks');
    const tank = place(s, 'attacker', 'mediumtank', 'D2');
    const rifle = place(s, 'attacker', 'rifle', 'D3');
    expect(unit(applyAction(s, { type: 'move', unitIds: [tank], to: 'C2' }), tank)!.acted).toBe(true);
    place(s, 'defender', 'rifle', 'D4');
    const next = applyAction(s, { type: 'move', unitIds: [tank], to: 'D3' });
    expect(moveOptions(next, [tank, rifle]).get('C3')).toEqual([rifle]);
  });

  it('штаб с хода не берут, даже если в нём гарнизон', () => {
    const s = field('tanks');
    const tank = place(s, 'attacker', 'lighttank', 'A4');
    tileOf(s, 'A4').owner = 'attacker';
    place(s, 'defender', 'mortar', 'A8');
    const next = applyAction(s, { type: 'move', unitIds: [tank], to: 'A7' });
    expect(attackTargets(next, [tank]).size).toBe(0);
    expect(() => applyAction(next, { type: 'attack', unitIds: [tank], target: 'A8' })).toThrow();
  });

  it('бот подъезжает и сразу бьёт', () => {
    let s = field('tanks');
    const tank = place(s, 'attacker', 'heavytank', 'D3');
    place(s, 'defender', 'mortar', 'D6');
    const done: string[] = [];
    while (s.active === 'attacker' && !s.winner) {
      const a = botAction(s);
      if ('unitIds' in a && a.unitIds.includes(tank)) done.push(a.type);
      s = applyAction(s, a);
      if (s.pending) s = applyAction(s, { type: 'react', uid: null });
    }
    expect(done).toEqual(['move', 'attack']);
  });
});

describe('командующий-артиллерист: дальний огонь', () => {
  it('батареи достают на клетку дальше, первый залп за ход сильнее на 1', () => {
    const all = new Set(field().map.tiles.map((t) => `${'ABCDEFGH'[t.coord.col]}${t.coord.row + 1}`));
    const reach = (trait?: CommandTrait) => {
      const s = field(trait);
      return fireTargets(s, [place(s, 'attacker', 'mortar', 'D3')], all);
    };
    expect([reach().has('D5'), reach().has('D6')]).toEqual([true, false]);
    expect([reach('guns').has('D6'), reach('guns').has('D7')]).toEqual([true, false]);

    const s = field('guns');
    const guns = [place(s, 'attacker', 'mortar', 'D3'), place(s, 'attacker', 'mortar', 'E3')];
    const near = place(s, 'defender', 'heavytank', 'D5');
    const first = applyAction(s, { type: 'fire', unitIds: [guns[0]], target: 'D5' });
    expect(unit(first, near)!.hp).toBe(2);
    expect(volleyDamage(first, [unit(first, guns[1])!], tileOf(first, 'D5'))).toBe(1);
    // К следующему своему ходу прибавка возвращается.
    const later = applyAction(applyAction(first, { type: 'endTurn' }), { type: 'endTurn' });
    expect(volleyDamage(later, [unit(later, guns[1])!], tileOf(later, 'D5'))).toBe(2);
  });
});

describe('командующий-лётчик: хозяин неба', () => {
  it('вылет не тратит приказ и возможен без приказов', () => {
    for (const [own, left] of [
      ['air', 0],
      ['guns', null],
    ] as const) {
      const s = field(own);
      const plane = place(s, 'attacker', 'attackplane', 'E1');
      place(s, 'defender', 'rifle', 'E5');
      s.sides.attacker.orders = 0;
      expect(sortieTargets(s, [plane]).has('E5')).toBe(left !== null);
      if (left !== null) expect(applyAction(s, { type: 'sortie', unitIds: [plane], target: 'E5' }).sides.attacker.orders).toBe(left);
    }
  });

  it('в воздушном бою снимает 2, теряет 1 — и нападая, и обороняясь', () => {
    const s = field('air');
    const own = place(s, 'attacker', 'fighter', 'E1');
    const foe = place(s, 'defender', 'fighter', 'E8', { patrol: { at: 'E5' } });
    const next = applyAction(s, { type: 'patrol', unitId: own, at: 'E4' });
    expect([unit(next, own)!.hp, unit(next, foe)!.hp]).toEqual([2, 1]);
    const back = field(undefined, 'air');
    const mine = place(back, 'attacker', 'fighter', 'E1');
    const his = place(back, 'defender', 'fighter', 'E8', { patrol: { at: 'E5' } });
    const after = applyAction(back, { type: 'patrol', unitId: mine, at: 'E4' });
    expect([unit(after, mine)!.hp, unit(after, his)!.hp]).toEqual([1, 2]);
  });
});

describe('командующие в операции', () => {
  it('выбор игрока и командующий противника доходят до боя', () => {
    const op = newOperation('su', 4, 'offensive', 'air');
    expect(op.commanders).toEqual({ su: 'air', de: 'guns' });
    const target = ['brody', 'zareche'].find((t) => strikers(op, 'su', t).length > 0)!;
    const { sides } = strike(op, [strikers(op, 'su', target)[0].id], target).battle!.state;
    expect([sides.attacker.commander, sides.defender.commander]).toEqual(['air', 'guns']);
  });

  it('операция без выбора — без командующих, как в старых сохранениях', () => {
    const op = newOperation('su', 4);
    expect(op.commanders).toBeUndefined();
    const target = ['brody', 'zareche'].find((t) => strikers(op, 'su', t).length > 0)!;
    expect(strike(op, [strikers(op, 'su', target)[0].id], target).battle!.state.sides.attacker.commander).toBeUndefined();
  });
});
