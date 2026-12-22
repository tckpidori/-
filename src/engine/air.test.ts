import { describe, expect, it } from 'vitest';
import { calmGame } from './testing';
import {
  airfieldAt,
  airfieldWorks,
  applyAction,
  deployTargets,
  interceptors,
  isSuppressed,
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

  it('бомбардировщик повреждает аэродром и бьёт самолёты на земле по 1', () => {
    let s = empty();
    s.active = 'defender';
    const bomber = place(s, 'defender', 'bomber', 'F6', 3); // с F8 до E1 — 7 клеток, вне радиуса
    const a = place(s, 'attacker', 'bomber', 'E1');
    const b = place(s, 'attacker', 'attackplane', 'E1', 2);
    s = applyAction(s, { type: 'sortie', unitIds: [bomber], target: 'E1' });
    expect(unit(s, a)!.hp).toBe(1);
    expect(unit(s, b)!.hp).toBe(1);
    expect(tileOf(s, 'E1').damaged).toBe(true);
    expect(airfieldWorks(s, airfieldAt(s, 'E1')!, 'attacker')).toBe(false);
  });

  it('артиллерия повреждает аэродром, но самолёты на земле не трогает', () => {
    let s = empty();
    tileOf(s, 'E2').owner = 'defender';
    const plane = place(s, 'attacker', 'attackplane', 'E1', 2);
    const how = place(s, 'defender', 'howitzer', 'E3');
    tileOf(s, 'E3').owner = 'defender';
    s.active = 'defender';
    s = applyAction(s, { type: 'fire', unitIds: [how], target: 'E1' });
    expect(unit(s, plane)!.hp).toBe(2);
    expect(tileOf(s, 'E1').damaged).toBe(true);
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

  it('при захвате самолёты перелетают на свободный аэродром', () => {
    const s = empty();
    const plane = place(s, 'defender', 'attackplane', 'F6');
    const rifle = place(s, 'attacker', 'rifle', 'F5');
    tileOf(s, 'F5').owner = 'attacker';
    const next = applyAction(s, { type: 'move', unitIds: [rifle], to: 'F6' });
    expect(unit(next, plane)!.at).toBe('F8');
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
  it('штурмовики: +2 по технике и урон сначала по ней; клетка подавлена; один вылет за ход', () => {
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
    // В этот ход второй раз не летит, к следующему своему ходу снова готов.
    expect(sortieTargets(s, [il2]).size).toBe(0);
    s = applyAction(applyAction(s, { type: 'endTurn' }), { type: 'endTurn' });
    expect(sortieTargets(s, [il2]).size).toBeGreaterThan(0);
  });

  it('патруль: истребитель на линии цели дерётся с прикрытием, ударный не тронут', () => {
    let s = empty();
    const il2 = place(s, 'attacker', 'attackplane', 'E1');
    const escort = place(s, 'attacker', 'fighter', 'E1');
    place(s, 'attacker', 'rifle', 'E3');
    const bf = place(s, 'defender', 'fighter', 'F8', 3, { patrol: { axis: 'col', index: 5 } }); // колонна F
    place(s, 'defender', 'rifle', 'F3');
    s = applyAction(s, { type: 'patrol', unitId: escort, axis: 'row', index: 2 }); // ряд 3
    expect(s.sides.attacker.orders).toBe(6); // патруль приказов не стоит
    s = applyAction(s, { type: 'sortie', unitIds: [il2], target: 'F3' });
    expect(unit(s, escort)).toBeUndefined(); // Bf 109 G бьёт на 3
    expect(unit(s, bf)!.hp).toBe(1); // Як-9 ответил на 2
    expect(unit(s, il2)!.hp).toBe(2); // ударный не тронут
  });

  it('патруль: вне линии истребитель не перехватывает', () => {
    let s = empty();
    const il2 = place(s, 'attacker', 'attackplane', 'E1');
    place(s, 'attacker', 'rifle', 'E3');
    place(s, 'defender', 'fighter', 'F8', 3, { patrol: { axis: 'col', index: 6 } }); // колонна G — мимо F3
    place(s, 'defender', 'rifle', 'F3');
    s = applyAction(s, { type: 'sortie', unitIds: [il2], target: 'F3' });
    expect(unit(s, il2)!.hp).toBe(2);
  });

  it('штурмовка: истребитель подавляет клетку, снимает 1 и до своего хода уходит с линии', () => {
    let s = empty();
    const yak = place(s, 'attacker', 'fighter', 'E1', 2, { patrol: { axis: 'row', index: 2 } });
    const a = place(s, 'defender', 'rifle', 'F3', 3);
    const b = place(s, 'defender', 'rifle', 'F3', 3);
    expect(interceptors(s, 'attacker', 'F3')).toHaveLength(1);
    s = applyAction(s, { type: 'sortie', unitIds: [yak], target: 'F3' });
    expect(unit(s, a)!.hp + unit(s, b)!.hp).toBe(5);
    expect(isSuppressed(s, 'F3')).toBe(true);
    expect(s.sides.attacker.orders).toBe(5);
    expect(interceptors(s, 'attacker', 'F3')).toHaveLength(0);
    s = applyAction(s, { type: 'endTurn' });
    expect(interceptors(s, 'attacker', 'F3')).toHaveLength(0); // ход противника — линия пуста
    s = applyAction(s, { type: 'endTurn' });
    expect(interceptors(s, 'attacker', 'F3')).toHaveLength(1);
  });

  it('истребитель в группе прикрывает её от перехвата, подавленная зенитка молчит', () => {
    let s = empty();
    const il2 = place(s, 'attacker', 'attackplane', 'E1');
    const yak = place(s, 'attacker', 'fighter', 'E1');
    const bf = place(s, 'defender', 'fighter', 'F8', 3, { patrol: { axis: 'col', index: 5 } });
    place(s, 'defender', 'aagun', 'G3');
    place(s, 'defender', 'rifle', 'F3');
    s.suppressed.G3 = s.turn;
    s = applyAction(s, { type: 'sortie', unitIds: [il2, yak], target: 'F3' });
    expect(unit(s, il2)!.hp).toBe(2);
    expect(unit(s, yak)).toBeUndefined(); // Bf 109 G бьёт на 3
    expect(unit(s, bf)!.hp).toBe(1);
  });

  it('патруль: без прикрытия перехватчик бьёт ударный самолёт и перехватывает каждый налёт', () => {
    let s = empty();
    const il2 = place(s, 'attacker', 'attackplane', 'E1', 4);
    const pe2 = place(s, 'attacker', 'bomber', 'E1', 4);
    place(s, 'attacker', 'rifle', 'E3');
    const bf = place(s, 'defender', 'fighter', 'F8', 3, { patrol: { axis: 'row', index: 2 } }); // ряд 3
    place(s, 'defender', 'rifle', 'F3');
    place(s, 'defender', 'rifle', 'F3');
    s = applyAction(s, { type: 'sortie', unitIds: [il2], target: 'F3' });
    expect(unit(s, il2)!.hp).toBe(1); // Bf 109 G бьёт на 3
    s = applyAction(s, { type: 'sortie', unitIds: [pe2], target: 'F3' });
    expect(unit(s, pe2)!.hp).toBe(1);
    expect(unit(s, bf)!.hp).toBe(3);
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

  it('ночью авиация летает, урон удара −1', () => {
    let s = empty();
    s.round = 3;
    const il2 = place(s, 'attacker', 'attackplane', 'E1');
    place(s, 'attacker', 'rifle', 'E3');
    const a = place(s, 'defender', 'rifle', 'E4', 3); // поле, без укрытия
    const b = place(s, 'defender', 'rifle', 'E4', 3);
    expect(sortieTargets(s, [il2]).has('E4')).toBe(true);
    s = applyAction(s, { type: 'sortie', unitIds: [il2], target: 'E4' });
    expect(unit(s, a)!.hp + unit(s, b)!.hp).toBe(6 - 2); // Ил-2: удар 3, ночью 2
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

  it('перебазирование: на свой работающий аэродром', () => {
    let s = empty();
    s.active = 'defender';
    const ju = place(s, 'defender', 'attackplane', 'F6');
    s = applyAction(s, { type: 'rebase', unitIds: [ju], to: 'F8' });
    expect(unit(s, ju)!.at).toBe('F8');
    expect(s.sides.defender.orders).toBe(5);
  });
});
