import { describe, expect, it } from 'vitest';
import { calmGame } from './testing';
import {
  airfieldAt,
  airfieldWorks,
  applyAction,
  deployTargets,
  sortieTargets,
  tileOf,
  type GameState,
} from './game';
import { getPlayerView } from './vision';
import type { Side } from './types';

/** Пустая карта: без юнитов и укреплений. */
function empty(): GameState {
  const s = calmGame();
  s.units = [];
  for (const t of s.map.tiles) t.forts = [];
  s.sides.attacker.orders = 6;
  s.sides.defender.orders = 6;
  return s;
}

let n = 0;
function place(state: GameState, side: Side, role: string, at: string, hp = 2, extra: Partial<GameState['units'][number]> = {}) {
  const id = `p${n++}`;
  state.units.push({
    id, role, side, at, hp, acted: false, moved: false, battered: false, revealedUntil: 0, firedTurn: 0, supportedTurn: 0, reloadUntil: 0,
    ...extra,
  });
  return id;
}
const unit = (s: GameState, id: string) => s.units.find((u) => u.id === id);

describe('аэродромы', () => {
  it('городской аэродром выключается при потере 2 клеток города', () => {
    const s = empty();
    const af = airfieldAt(s, 'F6')!;
    expect(airfieldWorks(s, af, 'defender')).toBe(true);
    tileOf(s, 'D5').owner = 'attacker';
    expect(airfieldWorks(s, af, 'defender')).toBe(true); // 3 из 4
    tileOf(s, 'E5').owner = 'attacker';
    expect(airfieldWorks(s, af, 'defender')).toBe(false); // 2 из 4
    expect(airfieldWorks(s, airfieldAt(s, 'F8')!, 'defender')).toBe(true);
  });

  it('самолёты выкладываются только на работающий аэродром со свободным местом', () => {
    const s = empty();
    expect([...deployTargets(s, 'attacker', 'fighter')]).toEqual(['E1']);
    for (let i = 0; i < 4; i++) place(s, 'attacker', 'fighter', 'E1');
    expect(deployTargets(s, 'attacker', 'fighter').size).toBe(0);
  });

  it('самолёты на заправке получают двойной урон при налёте', () => {
    let s = empty();
    s.active = 'defender';
    const bomber = place(s, 'defender', 'bomber', 'F6', 3); // с F8 до E1 — 7 клеток, вне радиуса
    const ready = place(s, 'attacker', 'bomber', 'E1'); // не истребитель — на перехват не взлетит
    const fueling = place(s, 'attacker', 'attackplane', 'E1', 2, { reloadUntil: 3 });
    s = applyAction(s, { type: 'sortie', unitIds: [bomber], target: 'E1' });
    expect(unit(s, ready)!.hp).toBe(1);
    expect(unit(s, fueling)).toBeUndefined(); // 2 урона — уничтожен на земле
    expect(tileOf(s, 'E1').damaged).toBe(true);
    expect(airfieldWorks(s, airfieldAt(s, 'E1')!, 'attacker')).toBe(false);
  });

  it('захват аэродрома без места для перебазирования уничтожает самолёты', () => {
    const s = empty();
    const plane = place(s, 'defender', 'attackplane', 'F6');
    // Основной аэродром F8 заполнен.
    for (let i = 0; i < 3; i++) place(s, 'defender', 'fighter', 'F8');
    const rifle = place(s, 'attacker', 'rifle', 'F5');
    tileOf(s, 'F5').owner = 'attacker';
    const next = applyAction(s, { type: 'move', unitIds: [rifle], to: 'F6' });
    expect(unit(next, plane)).toBeUndefined();
    expect(tileOf(next, 'F6').owner).toBe('attacker');
    expect(tileOf(next, 'F6').damaged).toBe(true);
  });

  it('при захвате самолёты перелетают на свободный аэродром и уходят на заправку', () => {
    const s = empty();
    const plane = place(s, 'defender', 'attackplane', 'F6');
    const rifle = place(s, 'attacker', 'rifle', 'F5');
    tileOf(s, 'F5').owner = 'attacker';
    const next = applyAction(s, { type: 'move', unitIds: [rifle], to: 'F6' });
    expect(unit(next, plane)!.at).toBe('F8');
    expect(unit(next, plane)!.reloadUntil).toBeGreaterThanOrEqual(next.turn);
  });

  it('повреждённый аэродром чинится сам за 2 своих хода', () => {
    let s = empty();
    tileOf(s, 'E1').damaged = true;
    tileOf(s, 'E1').repair = 2;
    s = applyAction(s, { type: 'endTurn' }); // ход Атакующего (утро) — 1
    expect(tileOf(s, 'E1').damaged).toBe(true);
    s = applyAction(applyAction(s, { type: 'endTurn' }), { type: 'endTurn' }); // ещё один ход Атакующего
    expect(tileOf(s, 'E1').damaged).toBe(false);
  });
});

describe('вылеты', () => {
  it('штурмовики: +2 по технике и урон сначала по ней; клетка подавлена; заправка', () => {
    let s = empty();
    const il2 = place(s, 'attacker', 'attackplane', 'E1');
    place(s, 'attacker', 'rifle', 'H2'); // обзор
    const tank = place(s, 'defender', 'mediumtank', 'H3', 3);
    const rifle = place(s, 'defender', 'rifle', 'H3');
    // Ил-2: удар 3 +2 по технике, поле без укрытия → 5 урона: танк 3, пехота 2.
    s = applyAction(s, { type: 'sortie', unitIds: [il2], target: 'H3' });
    expect(unit(s, tank)).toBeUndefined();
    expect(unit(s, rifle)!.hp).toBe(1); // огонь не очищает клетку: последняя рота остаётся
    expect(s.suppressed['H3']).toBeGreaterThanOrEqual(s.turn);
    // На следующем своём ходу самолёт ещё на заправке.
    s = applyAction(applyAction(s, { type: 'endTurn' }), { type: 'endTurn' });
    expect(sortieTargets(s, [il2]).size).toBe(0);
  });

  it('перехват: истребитель сначала дерётся с сопровождением', () => {
    let s = empty();
    const il2 = place(s, 'attacker', 'attackplane', 'E1');
    const escort = place(s, 'attacker', 'fighter', 'E1');
    place(s, 'attacker', 'rifle', 'E3');
    const bf = place(s, 'defender', 'fighter', 'F8', 3);
    place(s, 'defender', 'rifle', 'F3');
    s = applyAction(s, { type: 'sortie', unitIds: [il2, escort], target: 'F3' });
    expect(unit(s, escort)).toBeUndefined(); // Bf 109 G бьёт на 3
    expect(unit(s, bf)!.hp).toBe(1); // Як-9 ответил на 2
    expect(unit(s, il2)!.hp).toBe(2); // ударный не тронут
    expect(unit(s, bf)!.reloadUntil).toBeGreaterThanOrEqual(s.turn + 1); // перехватчик на заправке
  });

  it('без сопровождения перехватчик бьёт ударный самолёт; ПВО бьёт по 1', () => {
    let s = empty();
    const il2 = place(s, 'attacker', 'attackplane', 'E1', 2);
    place(s, 'attacker', 'rifle', 'E3');
    place(s, 'defender', 'aagun', 'G3');
    place(s, 'defender', 'rifle', 'F3');
    s = applyAction(s, { type: 'sortie', unitIds: [il2], target: 'F3' });
    expect(unit(s, il2)!.hp).toBe(1);
  });

  it('ночью авиация не летает', () => {
    const s = empty();
    s.round = 3;
    const il2 = place(s, 'attacker', 'attackplane', 'E1');
    place(s, 'attacker', 'rifle', 'E3');
    place(s, 'defender', 'rifle', 'F3');
    expect(sortieTargets(s, [il2]).size).toBe(0);
    expect(() => applyAction(s, { type: 'sortie', unitIds: [il2], target: 'F3' })).toThrow(/Ночью/);
  });

  it('разведчик вскрывает квадрат 2×2 до конца следующего хода противника', () => {
    const s = empty();
    const po2 = place(s, 'attacker', 'reconplane', 'E1', 1);
    place(s, 'attacker', 'rifle', 'C3');
    const hidden = place(s, 'defender', 'rifle', 'E6'); // город, далеко
    expect(getPlayerView(s, 'attacker').units.find((u) => u.id === hidden)).toBeUndefined();
    let next = applyAction(s, { type: 'sortie', unitIds: [po2], target: 'D5' }); // D5, E5, D6, E6
    expect(getPlayerView(next, 'attacker').units.find((u) => u.id === hidden)!.role).toBe('rifle');
    next = applyAction(next, { type: 'endTurn' });
    expect(getPlayerView(next, 'attacker').units.find((u) => u.id === hidden)).toBeDefined();
    next = applyAction(next, { type: 'endTurn' });
    expect(getPlayerView(next, 'attacker').units.find((u) => u.id === hidden)).toBeUndefined();
  });

  it('бомбардировщик взрывает мост вне обзора', () => {
    let s = empty();
    const pe2 = place(s, 'attacker', 'bomber', 'E1', 3);
    s = applyAction(s, { type: 'sortie', unitIds: [pe2], target: 'G4' });
    expect(tileOf(s, 'G4').terrain).toBe('river');
  });

  it('перебазирование: на свой работающий аэродром, затем заправка', () => {
    let s = empty();
    s.active = 'defender';
    const ju = place(s, 'defender', 'attackplane', 'F6');
    s = applyAction(s, { type: 'rebase', unitIds: [ju], to: 'F8' });
    expect(unit(s, ju)!.at).toBe('F8');
    expect(s.sides.defender.orders).toBe(5);
  });
});
