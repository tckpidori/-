import { describe, expect, it } from 'vitest';
import { calmGame } from './testing';
import { applyAction, computeCombat, tileOf, unitsAt, type GameState } from './game';
import { getPlayerView, previewCombat } from './vision';
import type { Side } from './types';

function empty(): GameState {
  const s = calmGame();
  s.units = [];
  for (const t of s.map.tiles) t.forts = [];
  s.sides.attacker.orders = 6;
  return s;
}

let n = 0;
function place(state: GameState, side: Side, role: string, at: string, hp?: number) {
  const id = `t${n++}`;
  state.units.push({
    id,
    role,
    side,
    at,
    hp: hp ?? 2,
    acted: false,
    moved: false,
    battered: false,
    revealedUntil: 0,
    firedTurn: 0,
    supportedTurn: 0,
    reloadUntil: 0,
  });
  return id;
}

const hpOf = (s: GameState, id: string) => s.units.find((u) => u.id === id)?.hp;
const at = (s: GameState, id: string) => s.units.find((u) => u.id === id)?.at;

// E3 (поле, Атакующий) → F3 (лес, Оборона): лес +1 к обороне клетки при пехоте.
// E3 и F3 в одном ряду — это удар с фланга: +1 к атаке за каждую роту.
describe('наземный бой: четыре исхода', () => {
  it('≤ −3: атака разбита — каждая рота −1 HP', () => {
    const s = empty();
    const a = place(s, 'attacker', 'recon', 'E3', 1); // атака 2
    place(s, 'defender', 'rifle', 'F3'); // 2 + лес 1 + окоп 1 + ДОТ 2 = 6
    tileOf(s, 'F3').forts = ['trench', 'bunker'];
    const r = computeCombat(s, { type: 'attack', target: 'F3', unitIds: [a] });
    expect(r.outcome).toBe('routedAttack');
    const next = applyAction(s, { type: 'attack', target: 'F3', unitIds: [a] });
    expect(hpOf(next, a)).toBeUndefined(); // 1 HP − 1 → уничтожена
  });

  it('−2…0: атака отбита — атакующие теряют 1 HP на каждые две роты и «потрёпаны»', () => {
    const s = empty();
    const a = place(s, 'attacker', 'rifle', 'E3'); // 3 + фланг 1
    const b = place(s, 'attacker', 'rifle', 'E3'); // 3 + фланг 1
    place(s, 'defender', 'rifle', 'F3'); // 2 + 2 + лес 1 + окоп 1 + ДОТ 2 = 8
    place(s, 'defender', 'rifle', 'F3');
    tileOf(s, 'F3').forts = ['trench', 'bunker'];
    const next = applyAction(s, { type: 'attack', target: 'F3', unitIds: [a, b] });
    expect(hpOf(next, a)).toBe(1);
    expect(next.units.find((u) => u.id === a)!.battered).toBe(true);
    expect(tileOf(next, 'F3').owner).toBe('defender');
    expect(hpOf(next, b)).toBe(2);
    // Отбитая атака не мешает ротам действовать дальше.
    let t = applyAction(next, { type: 'endTurn' });
    t = applyAction(t, { type: 'endTurn' });
    expect(() => applyAction(t, { type: 'move', unitIds: [a], to: 'E2' })).not.toThrow();
  });

  it('1…2: оборона сломлена — защитник −1 HP, отступает, клетка занята', () => {
    const s = empty();
    const a = place(s, 'attacker', 'assault', 'E3'); // 4 + фланг 1
    const b = place(s, 'attacker', 'rifle', 'E3'); // 3 + фланг 1
    const d = place(s, 'defender', 'rifle', 'F3'); // 2 + 2 + лес 1 + окоп 1 + ДОТ 2 = 8
    place(s, 'defender', 'rifle', 'F3');
    tileOf(s, 'F3').forts = ['trench', 'bunker'];
    expect(computeCombat(s, { type: 'attack', target: 'F3', unitIds: [a, b] }).diff).toBe(1);
    const next = applyAction(s, { type: 'attack', target: 'F3', unitIds: [a, b] });
    expect(hpOf(next, d)).toBe(1);
    expect(at(next, d)).toBe('G3'); // соседняя своя клетка (F2 — Атакующего)
    expect(tileOf(next, 'F3').owner).toBe('attacker');
    expect(
      unitsAt(next, 'F3')
        .map((u) => u.id)
        .sort(),
    ).toEqual([a, b].sort());
    expect(next.sides.attacker.orders).toBe(5); // одна клетка-источник
  });

  it('≥ 3: разгром — каждая атаковавшая рота снимает по 2 HP', () => {
    const s = empty();
    const a = place(s, 'attacker', 'mediumtank', 'H2', 3);
    const b = place(s, 'attacker', 'assault', 'H2');
    const d = place(s, 'defender', 'rifle', 'H3', 5);
    const r = computeCombat(s, { type: 'attack', target: 'H3', unitIds: [a, b] });
    expect(r.attack).toBe(6 + 2 + 2 + 4); // танк в поле +2, давит пехоту +2
    expect(r.outcome).toBe('rout');
    const next = applyAction(s, { type: 'attack', target: 'H3', unitIds: [a, b] });
    expect(hpOf(next, d)).toBe(1);
    expect(at(next, d)).toBe('G3');
  });
});

describe('урон зависит от числа атакующих рот', () => {
  it('один танк в лоб не пробивает два таких же, а с фланга снимает 1 прочность на двоих', () => {
    const s = empty();
    Object.assign(tileOf(s, 'H4'), { terrain: 'city', owner: 'defender' }); // в город техника отходит и без пехоты
    tileOf(s, 'G3').owner = 'attacker';
    const front = place(s, 'attacker', 'mediumtank', 'H2', 3);
    const flank = place(s, 'attacker', 'mediumtank', 'G3', 3);
    const a = place(s, 'defender', 'mediumtank', 'H3', 3);
    const b = place(s, 'defender', 'mediumtank', 'H3', 3);
    expect(computeCombat(s, { type: 'attack', target: 'H3', unitIds: [front] }).outcome).toBe('repelled');
    const next = applyAction(s, { type: 'attack', target: 'H3', unitIds: [flank] });
    expect((hpOf(next, a) ?? 0) + (hpOf(next, b) ?? 0)).toBe(5);
  });

  it('три роты выбивают пехоту из окопа, даже если оборона только сломлена', () => {
    const s = empty();
    const ids = ['E3', 'E3', 'E3'].map((k) => place(s, 'attacker', 'rifle', k));
    const d = place(s, 'defender', 'rifle', 'F3');
    place(s, 'defender', 'rifle', 'F3');
    place(s, 'defender', 'rifle', 'F3');
    tileOf(s, 'F3').forts = ['trench', 'bunker'];
    const r = computeCombat(s, { type: 'attack', target: 'F3', unitIds: ids });
    expect(r.outcome).toBe('broken');
    const next = applyAction(s, { type: 'attack', target: 'F3', unitIds: ids });
    expect(next.units.filter((u) => u.side === 'defender').reduce((sum, u) => sum + u.hp, 0)).toBe(3); // 6 − 3
    expect(hpOf(next, d)).toBe(1);
  });

  it('соседние свои клетки забиты — рота отходит дальше в тыл, а не гибнет', () => {
    const s = empty();
    const tank = place(s, 'attacker', 'mediumtank', 'H2', 3);
    const d = place(s, 'defender', 'mediumtank', 'H3', 3);
    for (const k of ['G3', 'H4', 'G4']) {
      if (tileOf(s, k).owner !== 'defender') continue;
      for (let i = 0; i < 3; i++) place(s, 'defender', 'rifle', k);
    }
    const next = applyAction(s, { type: 'attack', target: 'H3', unitIds: [tank] });
    expect(tileOf(next, 'H3').owner).toBe('attacker');
    expect(hpOf(next, d)).toBeGreaterThan(0);
    expect(tileOf(next, at(next, d)!).owner).toBe('defender');
    expect(['G3', 'H4', 'G4']).not.toContain(at(next, d));
  });
});

describe('котёл и ПТ-оборона', () => {
  it('некуда отступить — юнит уничтожен', () => {
    const s = empty();
    // A3 (болото) обороны окружена: A2 и B3 — Атакующего, A4 — река.
    tileOf(s, 'B3').owner = 'attacker';
    const a = place(s, 'attacker', 'assault', 'A2');
    const b = place(s, 'attacker', 'rifle', 'B3');
    const d = place(s, 'defender', 'rifle', 'A3');
    void b;
    // Штурмовая 4 против 2 + болото 1 = 3: оборона сломлена, а отступать некуда.
    const next = applyAction(s, { type: 'attack', target: 'A3', unitIds: [a] });
    expect(hpOf(next, d)).toBeUndefined();
    expect(next.log.some((e) => e.text.includes('некуда отступить'))).toBe(true);
  });

  it('ПТ-пушка даёт +2 к обороне, только если атакует техника', () => {
    const s = empty();
    const tank = place(s, 'attacker', 'mediumtank', 'E3', 3);
    const rifle = place(s, 'attacker', 'rifle', 'E3');
    place(s, 'defender', 'atgun', 'F3');
    const withTank = computeCombat(s, { type: 'attack', target: 'F3', unitIds: [tank] });
    const infantryOnly = computeCombat(s, { type: 'attack', target: 'F3', unitIds: [rifle] });
    // Pak 40: оборона 2, лес +1, против техники +2.
    expect(withTank.defense).toBe(2 + 1 + 2);
    expect(infantryOnly.defense).toBe(2 + 1);
  });

  it('окоп и ДОТ добавляют оборону, без снабжения −1', () => {
    const s = empty();
    const a = place(s, 'attacker', 'rifle', 'E3');
    place(s, 'defender', 'rifle', 'F3');
    tileOf(s, 'F3').forts = ['trench', 'bunker'];
    expect(computeCombat(s, { type: 'attack', target: 'F3', unitIds: [a] }).defense).toBe(2 + 1 + 1 + 2);
  });

  it('мины: вошедшие юниты −1 HP, сапёры снимают без потерь', () => {
    const s = empty();
    tileOf(s, 'H3').forts = ['mines'];
    const a = place(s, 'attacker', 'rifle', 'H2');
    const next = applyAction(s, { type: 'move', unitIds: [a], to: 'H3' });
    expect(hpOf(next, a)).toBe(1);
    expect(tileOf(next, 'H3').forts).toEqual([]);

    const s2 = empty();
    tileOf(s2, 'H3').forts = ['mines'];
    const b = place(s2, 'attacker', 'rifle', 'H2');
    const c = place(s2, 'attacker', 'sapper', 'H2');
    const next2 = applyAction(s2, { type: 'move', unitIds: [b, c], to: 'H3' });
    expect(hpOf(next2, b)).toBe(2);
  });
});

describe('туман войны', () => {
  it('скрытые юниты не попадают в вид противника', () => {
    const s = calmGame();
    s.units.find((u) => u.at === 'E6')!.at = 'E7'; // гаубица в глубоком тылу
    const view = getPlayerView(s, 'attacker');
    // Разведка на E3 видит на 3 клетки: E7 вне обзора — гаубицы не видно совсем.
    const far = s.units.find((u) => u.at === 'E7')!;
    expect(view.units.find((v) => v.id === far.id)).toBeUndefined();
    // F3 вскрыта соседней разведкой, а деревня G3 видна только рубашками.
    expect(view.units.filter((v) => v.at === 'F3').every((v) => v.role !== null)).toBe(true);
    const inForest = view.units.filter((v) => v.at === 'G3');
    expect(inForest.length).toBe(2);
    for (const v of inForest) expect(v.role).toBeNull();
    // Мины Обороны Атакующему не видны.
    expect(view.map.tiles.some((t) => t.forts.includes('mines'))).toBe(false);
    expect(getPlayerView(s, 'defender').map.tiles.some((t) => t.forts.includes('mines'))).toBe(true);
  });

  it('разведка рядом вскрывает закрытую клетку', () => {
    const s = empty();
    place(s, 'attacker', 'recon', 'E3');
    place(s, 'defender', 'rifle', 'F3');
    expect(getPlayerView(s, 'attacker').units.find((v) => v.at === 'F3')!.role).toBe('rifle');
  });

  it('после боя участники вскрыты; прогноз даёт диапазон для рубашек', () => {
    const s = empty();
    const a = place(s, 'attacker', 'rifle', 'D3');
    place(s, 'defender', 'rifle', 'C3'); // поле — видна
    tileOf(s, 'C3').owner = 'defender';
    place(s, 'defender', 'rifle', 'F3'); // лес — рубашка
    const r = place(s, 'attacker', 'rifle', 'E3');
    const view = getPlayerView(s, 'attacker');
    const p = previewCombat(view, [r], 'F3');
    expect(p.attack).toBe(3 + 1); // с фланга +1
    expect(p.unknown).toBe(1);
    expect(p.defenseMin).toBe(0); // вдруг это макет
    expect(p.defenseMax).toBeGreaterThanOrEqual(4);
    const known = previewCombat(view, [a], 'C3');
    expect([known.defenseMin, known.defenseMax]).toEqual([2, 2]);
  });

  it('макет убирается, когда противник его вскрывает', () => {
    const s = empty();
    s.active = 'defender';
    place(s, 'defender', 'decoy', 'F3', 1);
    const s2 = applyAction(s, { type: 'endTurn' }); // ход Атакующего; разведки нет — макет цел
    expect(s2.units.some((u) => u.role === 'decoy')).toBe(true);
    const id = place(s2, 'attacker', 'recon', 'E2');
    const s3 = applyAction(s2, { type: 'move', unitIds: [id], to: 'E3' });
    expect(s3.units.some((u) => u.role === 'decoy')).toBe(false);
  });
});
