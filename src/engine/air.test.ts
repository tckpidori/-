import { describe, expect, it } from 'vitest';
import { calmGame } from './testing';
import { airfieldAt, airfieldWorks, applyAction, deployTargets, interceptors, patrolTargets, sortieTargets, tileOf, type GameState } from './game';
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
    id,
    role,
    side,
    at,
    hp,
    acted: false,
    moved: false,
    battered: false,
    revealedUntil: 0,
    firedTurn: 0,
    supportedTurn: 0,
    reloadUntil: 0,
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
  it('штурмовик: с роты только 1, при технике достаёт три, начиная с неё; один вылет за ход', () => {
    let s = empty();
    const il2 = place(s, 'attacker', 'attackplane', 'E1');
    place(s, 'attacker', 'rifle', 'H2'); // обзор
    const tank = place(s, 'defender', 'mediumtank', 'H3', 3);
    const rifle = place(s, 'defender', 'rifle', 'H3');
    const other = place(s, 'defender', 'rifle', 'H3');
    s = applyAction(s, { type: 'sortie', unitIds: [il2], target: 'H3' });
    expect(unit(s, tank)!.hp).toBe(2);
    expect(unit(s, rifle)!.hp + unit(s, other)!.hp).toBe(2);
    // В этот ход второй раз не летит, к следующему своему ходу снова готов.
    expect(sortieTargets(s, [il2]).size).toBe(0);
    s = applyAction(applyAction(s, { type: 'endTurn' }), { type: 'endTurn' });
    expect(sortieTargets(s, [il2]).size).toBeGreaterThan(0);
  });

  it('удары самолётов складываются: каждый снимает с роты по 1', () => {
    const s = empty();
    const planes = [1, 2].map(() => place(s, 'attacker', 'attackplane', 'E1'));
    const tank = place(s, 'defender', 'heavytank', 'F3', 4);
    const one = applyAction(s, { type: 'sortie', unitIds: planes.slice(0, 1), target: 'F3' });
    expect(unit(one, tank)!.hp).toBe(3);
    // Вместе или по очереди — одинаково.
    expect(unit(applyAction(s, { type: 'sortie', unitIds: planes, target: 'F3' }), tank)!.hp).toBe(2);
    expect(unit(applyAction(one, { type: 'sortie', unitIds: planes.slice(1), target: 'F3' }), tank)!.hp).toBe(2);
  });

  it('патруль: зона — 3 клетки вокруг точки, приказов не стоит, точку можно менять', () => {
    let s = empty();
    const yak = place(s, 'attacker', 'fighter', 'E1');
    s = applyAction(s, { type: 'patrol', unitId: yak, at: 'A8' });
    s = applyAction(s, { type: 'patrol', unitId: yak, at: 'D4' });
    expect(s.sides.attacker.orders).toBe(6);
    const covered = (key: string) => interceptors(s, 'attacker', key).length === 1;
    expect(['A1', 'G7', 'A7', 'D4'].every(covered)).toBe(true);
    expect(['H4', 'D8', 'H8'].some(covered)).toBe(false);
  });

  it('патруль: с повреждённого аэродрома зону не поставить', () => {
    const s = empty();
    const yak = place(s, 'attacker', 'fighter', 'E1');
    tileOf(s, 'E1').damaged = true;
    expect(patrolTargets(s, yak).size).toBe(0);
    expect(() => applyAction(s, { type: 'patrol', unitId: yak, at: 'D4' })).toThrow();
  });

  it('перехват: без прикрытия самолёт теряет 1 и бомб не сбрасывает', () => {
    let s = empty();
    const il2 = place(s, 'attacker', 'attackplane', 'E1');
    const pe2 = place(s, 'attacker', 'bomber', 'E1', 3);
    const bf = place(s, 'defender', 'fighter', 'F8', 3, { patrol: { at: 'F4' } });
    const rifle = place(s, 'defender', 'rifle', 'F3');
    s = applyAction(s, { type: 'sortie', unitIds: [pe2], target: 'F3' });
    expect(unit(s, pe2)!.hp).toBe(2);
    expect(unit(s, rifle)!.hp).toBe(2);
    expect(unit(s, bf)!.hp).toBe(3);
    // Второй налёт в тот же ход тот же истребитель уже не ловит.
    s = applyAction(s, { type: 'sortie', unitIds: [il2], target: 'F3' });
    expect(unit(s, il2)!.hp).toBe(2);
    expect(unit(s, rifle)!.hp).toBe(1);
    // На следующий ход он снова на месте.
    s = applyAction(applyAction(s, { type: 'endTurn' }), { type: 'endTurn' });
    expect(interceptors(s, 'defender', 'F3')).toHaveLength(1);
  });

  it('перехват: в группе заворачивают самый дорогой самолёт, остальные доходят', () => {
    let s = empty();
    const il2 = place(s, 'attacker', 'attackplane', 'E1');
    const pe2 = place(s, 'attacker', 'bomber', 'E1', 3);
    place(s, 'defender', 'fighter', 'F8', 3, { patrol: { at: 'F4' } });
    const a = place(s, 'defender', 'rifle', 'F3');
    const b = place(s, 'defender', 'rifle', 'F3');
    s = applyAction(s, { type: 'sortie', unitIds: [il2, pe2], target: 'F3' });
    expect(unit(s, pe2)!.hp).toBe(2);
    expect(unit(s, il2)!.hp).toBe(2);
    expect(unit(s, a)!.hp + unit(s, b)!.hp).toBe(3); // достал только Ил-2
  });

  it('прикрытие из зоны принимает бой, ударный самолёт доходит', () => {
    let s = empty();
    const il2 = place(s, 'attacker', 'attackplane', 'E1');
    const yak = place(s, 'attacker', 'fighter', 'E1', 3);
    const bf = place(s, 'defender', 'fighter', 'F8', 3, { patrol: { at: 'F5' } });
    const rifle = place(s, 'defender', 'rifle', 'F3');
    s = applyAction(s, { type: 'patrol', unitId: yak, at: 'E1' }); // чужой самолёт над F5 в эту зону не попал
    expect(s.dogfights).toBeUndefined();
    s = applyAction(s, { type: 'sortie', unitIds: [il2], target: 'F3' });
    // Силы равны: оба теряют по 1.
    expect(unit(s, yak)!.hp).toBe(2);
    expect(unit(s, bf)!.hp).toBe(2);
    expect(unit(s, il2)!.hp).toBe(2);
    expect(unit(s, rifle)!.hp).toBe(1);
    // Кто дрался, тот в этот ход занят: зону уже не перенести.
    expect(patrolTargets(s, yak).size).toBe(0);
  });

  it('воздушный бой: равные самолёты бьются на равных, кто бы ни взлетел первым', () => {
    // Чужих двое, они уже в небе и над своей землёй, наш взлетает один: раньше это было 3 против 5.
    const s = empty();
    const yak = place(s, 'attacker', 'fighter', 'E1', 3);
    const second = place(s, 'attacker', 'fighter', 'E1', 3);
    const bf = place(s, 'defender', 'fighter', 'F8', 3, { patrol: { at: 'F5' } });
    place(s, 'defender', 'fighter', 'F8', 3, { patrol: { at: 'H8' } });
    const tie = applyAction(s, { type: 'patrol', unitId: yak, at: 'E3' });
    expect(tie.dogfights).toEqual([{ own: yak, foe: bf, at: 'F5', clash: { own: 3, foe: 3, ownLoss: 1, foeLoss: 1 } }]);
    expect([unit(tie, yak)!.hp, unit(tie, bf)!.hp]).toEqual([2, 2]);
    expect([unit(tie, yak)!.patrol, unit(tie, bf)!.patrol]).toEqual([{ at: 'E3' }, { at: 'F5' }]);
    // Связанный боем налётов не перехватывает, а второй истребитель добивает ослабленного.
    expect(interceptors(tie, 'defender', 'F3')).toHaveLength(0);
    const won = applyAction(tie, { type: 'patrol', unitId: second, at: 'E3' });
    expect(won.dogfights![0].clash).toEqual({ own: 3, foe: 2, ownLoss: 0, foeLoss: 1 });
    expect([unit(won, second)!.hp, unit(won, bf)!.hp, unit(won, bf)!.patrol]).toEqual([3, 1, null]);
  });

  it('воздушный бой: слабый теряет разницу сил и садится, сильный остаётся в небе цел', () => {
    const s = empty();
    const yak = place(s, 'attacker', 'fighter', 'E1', 2);
    const bf = place(s, 'defender', 'fighter', 'F8', 3, { patrol: { at: 'F5' } });
    const lost = applyAction(s, { type: 'patrol', unitId: yak, at: 'E3' });
    expect([unit(lost, yak)!.hp, unit(lost, yak)!.patrol, unit(lost, bf)!.hp]).toEqual([1, null, 3]);
    expect(patrolTargets(lost, yak).size).toBe(0);
    // Победитель свободен: налёт в тот же ход он перехватит.
    expect(interceptors(lost, 'defender', 'F3')).toHaveLength(1);
    unit(s, bf)!.hp = 1;
    const won = applyAction(s, { type: 'patrol', unitId: yak, at: 'E3' });
    expect([unit(won, yak)!.hp, unit(won, yak)!.patrol, unit(won, bf)]).toEqual([2, { at: 'E3' }, undefined]);
    // Самолёт — не рота: дух за него не падает.
    expect([won.stats.lost.defender, won.morale.defender]).toEqual([1, s.morale.defender]);
  });

  it('патруль можно посадить: он чинится, но зону не держит и в этот ход уже не взлетит', () => {
    let s = empty();
    const yak = place(s, 'attacker', 'fighter', 'E1', 1, { patrol: { at: 'E3' } });
    s = applyAction(s, { type: 'land', unitId: yak });
    expect([unit(s, yak)!.patrol, patrolTargets(s, yak).size, interceptors(s, 'attacker', 'E3').length]).toEqual([null, 0, 0]);
    expect(() => applyAction(s, { type: 'land', unitId: yak })).toThrow();
    s = applyAction(applyAction(s, { type: 'endTurn' }), { type: 'endTurn' });
    expect(unit(s, yak)!.hp).toBe(2);
  });

  it('ремонт: +1 за раунд тем, кто стоит на аэродроме', () => {
    let s = empty();
    const down = place(s, 'attacker', 'fighter', 'E1', 1);
    const aloft = place(s, 'attacker', 'fighter', 'E1', 1, { patrol: { at: 'A1' } });
    const il2 = place(s, 'attacker', 'attackplane', 'E1', 1);
    const pe2 = place(s, 'attacker', 'bomber', 'E1', 1);
    place(s, 'defender', 'rifle', 'F3');
    s = applyAction(s, { type: 'sortie', unitIds: [il2], target: 'F3' });
    s = applyAction(applyAction(s, { type: 'endTurn' }), { type: 'endTurn' });
    expect([down, aloft, il2, pe2].map((id) => unit(s, id)!.hp)).toEqual([2, 1, 1, 2]);
  });

  it('зенитки бьют по самолётам в радиусе двух клеток и этим себя выдают', () => {
    const s = empty();
    const il2 = place(s, 'attacker', 'attackplane', 'E1');
    place(s, 'defender', 'rifle', 'F3');
    const flak = place(s, 'defender', 'aagun', 'H5');
    const near = applyAction(s, { type: 'sortie', unitIds: [il2], target: 'F3' });
    expect(unit(near, il2)!.hp).toBe(1);
    expect(unit(near, flak)!.revealedUntil).toBeGreaterThan(near.turn);
    unit(s, flak)!.at = 'H6';
    expect(unit(applyAction(s, { type: 'sortie', unitIds: [il2], target: 'F3' }), il2)!.hp).toBe(2);
  });

  it('вне зоны истребитель не перехватывает', () => {
    let s = empty();
    const il2 = place(s, 'attacker', 'attackplane', 'E1');
    place(s, 'defender', 'fighter', 'F8', 3, { patrol: { at: 'B6' } });
    const rifle = place(s, 'defender', 'rifle', 'F3');
    s = applyAction(s, { type: 'sortie', unitIds: [il2], target: 'F3' });
    expect(unit(s, il2)!.hp).toBe(2);
    expect(unit(s, rifle)!.hp).toBe(1);
  });

  it('штурмовка: истребитель снимает 1 и до своего хода оставляет зону', () => {
    let s = empty();
    const yak = place(s, 'attacker', 'fighter', 'E1', 2, { patrol: { at: 'E3' } });
    const a = place(s, 'defender', 'rifle', 'F3', 3);
    const b = place(s, 'defender', 'rifle', 'F3', 3);
    expect(interceptors(s, 'attacker', 'F3')).toHaveLength(1);
    s = applyAction(s, { type: 'sortie', unitIds: [yak], target: 'F3' });
    expect(unit(s, a)!.hp + unit(s, b)!.hp).toBe(5);
    expect(s.sides.attacker.orders).toBe(5);
    expect(interceptors(s, 'attacker', 'F3')).toHaveLength(0);
    s = applyAction(s, { type: 'endTurn' });
    expect(interceptors(s, 'attacker', 'F3')).toHaveLength(0); // ход противника — зона пуста
    s = applyAction(s, { type: 'endTurn' });
    expect(interceptors(s, 'attacker', 'F3')).toHaveLength(1);
  });

  it('истребитель в группе прикрывает её, но сам клетку не обстреливает', () => {
    let s = empty();
    const il2 = place(s, 'attacker', 'attackplane', 'E1');
    const yak = place(s, 'attacker', 'fighter', 'E1', 3);
    const bf = place(s, 'defender', 'fighter', 'F8', 3, { patrol: { at: 'F4' } });
    const a = place(s, 'defender', 'rifle', 'F3');
    const b = place(s, 'defender', 'rifle', 'F3');
    s = applyAction(s, { type: 'sortie', unitIds: [il2, yak], target: 'F3' });
    expect(unit(s, il2)!.hp).toBe(2);
    expect(unit(s, yak)!.hp).toBe(2);
    expect(unit(s, bf)!.hp).toBe(2);
    expect(unit(s, a)!.hp + unit(s, b)!.hp).toBe(3);
  });

  it('зенитки у цели бьют каждый самолёт по 1', () => {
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
    const pe2 = place(s, 'attacker', 'bomber', 'E1');
    place(s, 'attacker', 'rifle', 'E3');
    const a = place(s, 'defender', 'rifle', 'E4', 3); // поле, без укрытия
    const b = place(s, 'defender', 'rifle', 'E4', 3);
    const c = place(s, 'defender', 'rifle', 'E4', 3);
    expect(sortieTargets(s, [pe2]).has('E4')).toBe(true);
    s = applyAction(s, { type: 'sortie', unitIds: [pe2], target: 'E4' });
    expect(unit(s, a)!.hp + unit(s, b)!.hp + unit(s, c)!.hp).toBe(9 - 2); // бомбардировщик: удар 3, ночью 2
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

  it('мост взорван под ротами: они отходят к своим, а кому некуда — гибнут', () => {
    let s = empty();
    const pe2 = place(s, 'attacker', 'bomber', 'E1', 3);
    const a = place(s, 'defender', 'rifle', 'G4');
    const b = place(s, 'defender', 'rifle', 'G4');
    for (const k of ['F4', 'H4', 'G3']) if (tileOf(s, k).owner) tileOf(s, k).owner = 'attacker';
    tileOf(s, 'G4').owner = 'defender';
    tileOf(s, 'G5').owner = 'defender';
    s = applyAction(s, { type: 'sortie', unitIds: [pe2], target: 'G4' });
    expect(tileOf(s, 'G4').terrain).toBe('river');
    expect([unit(s, a)?.at, unit(s, b)?.at]).toEqual(['G5', 'G5']);
    expect(unit(s, a)!.hp + unit(s, b)!.hp).toBe(3);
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
