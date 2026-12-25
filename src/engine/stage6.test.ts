import { describe, expect, it } from 'vitest';
import { calmGame } from './testing';
import { CARDS } from '../data/cards';
import { applyAction, computeCombat, deployLimit, fortPointsUsed, moveTargets, newGame, sortieTargets, tacticTargets, tileOf, type GameState } from './game';
import { getPlayerView, visibleTiles } from './vision';
import { getLegalActions } from './legal';
import type { Side } from './types';

function empty(): GameState {
  const s = calmGame();
  s.units = [];
  for (const t of s.map.tiles) t.forts = [];
  s.sides.attacker.orders = 6;
  s.sides.attacker.supply = 10;
  s.sides.defender.supply = 10;
  return s;
}

let n = 0;
function place(state: GameState, side: Side, role: string, at: string, hp = 2) {
  const id = `s${n++}`;
  state.units.push({ id, role, side, at, hp, acted: false, moved: false, battered: false, revealedUntil: 0, firedTurn: 0, supportedTurn: 0, reloadUntil: 0 });
  return id;
}

function give(state: GameState, side: Side, cardId: string): string {
  const uid = `h${n++}`;
  state.cards[side].hand.push({ uid, cardId });
  return uid;
}

/** Пропустить ходы, ничего не делая. */
function pass(state: GameState, turns: number): GameState {
  let s = state;
  for (let i = 0; i < turns; i++) s = applyAction(s, { type: 'endTurn' });
  return s;
}

const hpOf = (s: GameState, id: string) => s.units.find((u) => u.id === id)?.hp;
const at = (s: GameState, id: string) => s.units.find((u) => u.id === id)?.at;

describe('время, эшелоны, боевой дух', () => {
  it('из руки — одна рота за ход, у Обороны по чётным суткам — две', () => {
    const deployed = (side: Side, round: number) => {
      const s = newGame({ seed: 7 });
      s.active = side;
      s.round = round;
      s.sides[side].orders = 6;
      s.sides[side].supply = 15;
      let cur = s;
      let done = 0;
      for (const id of ['rifle', 'rifle', 'rifle'].map((c) => give(s, side, c))) {
        const move = getLegalActions(cur, side).find((x) => x.type === 'deploy' && x.uid === id);
        if (!move) continue;
        cur = applyAction(cur, move);
        done += 1;
      }
      return done;
    };
    // Раунды 1–3 — первые сутки, 4–6 — вторые, 7 — третьи.
    expect([1, 3, 4, 6, 7].map((r) => deployed('defender', r))).toEqual([1, 1, 2, 2, 1]);
    expect([1, 4].map((r) => deployed('attacker', r))).toEqual([1, 1]);
  });

  it('эшелон Атакующего прибывает утром дня 4 картами с ценой 0', () => {
    let s = newGame({ seed: 7 });
    s = pass(s, 17); // сутки 1–3 и ход Обороны не трогаем
    expect(s.active).toBe('defender');
    expect(s.cards.attacker.hand.some((c) => c.free)).toBe(false);
    s = pass(s, 1);
    expect(s.round).toBe(10); // сутки 4, утро
    expect(s.active).toBe('attacker');
    const free = s.cards.attacker.hand
      .filter((c) => c.free)
      .map((c) => c.cardId)
      .sort();
    expect(free).toEqual(['howitzer', 'mediumtank', 'mediumtank', 'rifle', 'rifle']);
    // Бесплатная карта выкладывается без снабжения.
    s.sides.attacker.supply = 0;
    const tank = s.cards.attacker.hand.find((c) => c.cardId === 'mediumtank' && c.free)!;
    const next = applyAction(s, { type: 'deploy', uid: tank.uid, at: 'B1' });
    expect(next.units.some((u) => u.at === 'B1' && u.role === 'mediumtank')).toBe(true);
    expect(next.cards.attacker.discard.length).toBe(s.cards.attacker.discard.length);
  });

  it('«наступление выдыхается»: сутки без захватов стоят Атакующему 1 боевого духа', () => {
    let s = newGame();
    s = pass(s, 6);
    expect(s.morale.attacker).toBe(39);
    expect(s.morale.defender).toBe(40);
    expect(s.log.some((e) => e.text.includes('наступление выдыхается'))).toBe(true);
  });

  it('захват за сутки сохраняет боевой дух', () => {
    let s = empty();
    const r = place(s, 'attacker', 'rifle', 'E3');
    s = applyAction(s, { type: 'move', unitIds: [r], to: 'F3' });
    expect(s.capturesToday).toBe(1);
    s = pass(s, 6);
    expect(s.morale.attacker).toBe(40);
    expect(s.capturesToday).toBe(0);
  });

  it('ключевая точка: −2 потерявшему, +1 взявшему', () => {
    const s = empty();
    const b = place(s, 'attacker', 'rifle', 'D4');
    tileOf(s, 'D4').owner = 'attacker';
    tileOf(s, 'D4').terrain = 'field';
    const next = applyAction(s, { type: 'move', unitIds: [b], to: 'D5' });
    expect(tileOf(next, 'D5').keyPoint).toBe(true);
    expect(next.morale.defender).toBe(38);
    expect(next.morale.attacker).toBe(41);
  });

  it('каждые 2 потерянных юнита −1 боевого духа, макет не считается', () => {
    const s = empty();
    const a = place(s, 'attacker', 'mediumtank', 'E3');
    place(s, 'defender', 'decoy', 'F3', 1);
    const d = place(s, 'defender', 'recon', 'G3', 1);
    tileOf(s, 'G3').terrain = 'field';
    let next = applyAction(s, { type: 'attack', target: 'F3', unitIds: [a] });
    expect(next.stats.lost.defender).toBe(0);
    const b = place(next, 'attacker', 'mediumtank', 'G2');
    next = applyAction(next, { type: 'attack', target: 'G3', unitIds: [b] });
    expect(hpOf(next, d)).toBeUndefined();
    expect(next.stats.lost.defender).toBe(1);
    expect(next.morale.defender).toBe(40); // первая потеря — ещё без штрафа
    const e = place(next, 'defender', 'recon', 'H3', 1);
    tileOf(next, 'H3').terrain = 'field';
    const c = place(next, 'attacker', 'mediumtank', 'H2');
    next = applyAction(next, { type: 'attack', target: 'H3', unitIds: [c] });
    expect(hpOf(next, e)).toBeUndefined();
    expect(next.morale.defender).toBe(39);
  });
});

describe('условия победы', () => {
  it('Атакующий побеждает в конце раунда, держа 3 клетки города и высоту', () => {
    let s = calmGame();
    for (const k of ['D5', 'E5', 'D6', 'B6']) tileOf(s, k).owner = 'attacker';
    s = pass(s, 1);
    expect(s.winner).toBeNull(); // проверка — только в конце раунда
    s = pass(s, 1);
    expect(s.winner).toEqual({ side: 'attacker', reason: 'взяты город и высота' });
    expect(s.phase).toBe('over');
    expect(() => applyAction(s, { type: 'endTurn' })).toThrow(/окончена/);
  });

  it('без высоты город не засчитывается', () => {
    let s = calmGame();
    for (const k of ['D5', 'E5', 'D6', 'E6']) tileOf(s, k).owner = 'attacker';
    s = pass(s, 2);
    expect(s.winner).toBeNull();
  });

  it('Оборона побеждает по сроку', () => {
    let s = newGame({ days: 2 });
    s = pass(s, 11);
    expect(s.winner).toBeNull();
    s = pass(s, 1);
    expect(s.winner).toEqual({ side: 'defender', reason: 'Оборона продержалась до конца срока' });
  });

  it('без лимита партия идёт дальше 15 суток', () => {
    const s = pass(newGame({ days: null }), 92);
    expect(s.winner).toBeNull();
    expect(s.round).toBe(47);
  });

  it('захват штаба — мгновенная победа', () => {
    const s = empty();
    s.active = 'defender';
    s.sides.defender.orders = 6;
    const r = place(s, 'defender', 'rifle', 'D2');
    tileOf(s, 'D2').owner = 'defender';
    const next = applyAction(s, { type: 'move', unitIds: [r], to: 'D1' });
    expect(next.winner?.side).toBe('defender');
  });

  it('боевой дух ≤ 0 — поражение', () => {
    const s = empty();
    s.morale.defender = 1;
    s.stats.lost.defender = 1; // вторая потеря снимет очко
    const a = place(s, 'attacker', 'mediumtank', 'E3');
    place(s, 'defender', 'recon', 'F3', 1);
    tileOf(s, 'F3').terrain = 'field';
    const next = applyAction(s, { type: 'attack', target: 'F3', unitIds: [a] });
    expect(next.winner).toEqual({ side: 'attacker', reason: 'боевой дух противника сломлен' });
  });
});

describe('колоды и рука', () => {
  it('старт: 5 карт, Атакующий берёт ещё 2 в начале хода; партия воспроизводима по сиду', () => {
    const a = newGame({ seed: 42 });
    const b = newGame({ seed: 42 });
    expect(a.cards.attacker.hand.length).toBe(7);
    expect(a.cards.defender.hand.length).toBe(5);
    expect(a.cards.attacker.deck.length + 7).toBe(40);
    expect(a.cards).toEqual(b.cards);
    expect(a.weather).toBe(b.weather);
  });

  it('ночью добор из колоды резерва', () => {
    let s = newGame();
    s = pass(s, 4);
    expect(s.round).toBe(3);
    expect(s.cards.attacker.reserve.length).toBe(13);
  });

  it('лимит руки 8: лишнее сбрасывается в конце хода', () => {
    let s = calmGame();
    for (let i = 0; i < 10; i++) give(s, 'attacker', 'rifle');
    s.cards.attacker.hand.push({ uid: 'free', cardId: 'heavytank', free: true });
    s = pass(s, 1);
    expect(s.cards.attacker.hand.length).toBe(9); // 8 + карта эшелона вне лимита
    expect(s.cards.attacker.discard.length).toBe(2);
  });

  it('пустая колода — сброс замешивается обратно', () => {
    let s = calmGame();
    s.cards.defender.deck = [];
    s.cards.defender.discard = ['smoke', 'digIn', 'rifle'];
    s = pass(s, 1);
    expect(s.cards.defender.hand.length).toBe(2);
    expect(s.cards.defender.deck.length).toBe(1);
    expect(s.cards.defender.discard.length).toBe(0);
  });
});

describe('тактики', () => {
  it('«Внезапная атака»: нет ночного штрафа, +1 каждой роте, ответить картой нельзя', () => {
    const s = empty();
    s.round = 3;
    const a = place(s, 'attacker', 'rifle', 'E3');
    const b = place(s, 'attacker', 'rifle', 'E3');
    place(s, 'defender', 'recon', 'F3'); // 1 + лес 1 = 2
    give(s, 'defender', 'noStepBack');
    const uid = give(s, 'attacker', 'nightAttack');
    const lit = applyAction(s, { type: 'play', uid });
    expect(lit.sides.attacker.supply).toBe(8);
    const next = applyAction(lit, { type: 'attack', target: 'F3', unitIds: [a, b] });
    expect(next.pending).toBeNull();
    // 3 + 3 + фланг 2 + карта 2
    expect(next.log.some((e) => e.text.includes('атака 10 (с фланга +2, внезапная атака +2) против 2'))).toBe(true);
    expect(computeCombat(lit, { type: 'attack', target: 'F3', unitIds: [a, b] }).attack).toBe(10);
  });

  it('«Дымовая завеса»: юниты скрыты, по клетке нельзя стрелять', () => {
    const s = empty();
    place(s, 'defender', 'rifle', 'C5');
    const gun = place(s, 'attacker', 'divgun', 'C3');
    place(s, 'attacker', 'recon', 'C4');
    tileOf(s, 'C4').owner = 'attacker';
    tileOf(s, 'C5').terrain = 'field';
    s.active = 'defender';
    s.sides.defender.orders = 6;
    const uid = give(s, 'defender', 'smoke');
    let next = applyAction(s, { type: 'play', uid, target: 'C5' });
    next = applyAction(next, { type: 'endTurn' });
    const view = getPlayerView(next, 'attacker');
    expect(view.units.find((u) => u.at === 'C5')!.role).toBeNull();
    expect(() => applyAction(next, { type: 'fire', unitIds: [gun], target: 'C5' })).toThrow();
    // Дым держится до хода Обороны.
    next = applyAction(next, { type: 'endTurn' });
    expect(getPlayerView(next, 'attacker').smoke.C5).toBeUndefined();
  });

  it('«Окопаться»: окопы на клетке и на соседних своих с пехотой, без приказа', () => {
    const s = empty();
    place(s, 'attacker', 'rifle', 'C2');
    place(s, 'attacker', 'rifle', 'B2');
    const uid = give(s, 'attacker', 'digIn');
    expect(() => applyAction(s, { type: 'play', uid, target: 'B1' })).toThrow();
    const next = applyAction(s, { type: 'play', uid, target: 'C2' });
    expect(tileOf(next, 'C2').forts).toContain('trench');
    expect(tileOf(next, 'B2').forts).toContain('trench');
    expect(tileOf(next, 'C1').forts).not.toContain('trench');
    expect(next.sides.attacker.orders).toBe(6);
  });

  it('«Обходной манёвр»: +2 приказа и +1 каждой роте с фланга', () => {
    let s = empty();
    s.sides.attacker.orders = 0;
    const a = place(s, 'attacker', 'rifle', 'E3');
    const b = place(s, 'attacker', 'rifle', 'E3');
    place(s, 'defender', 'recon', 'F3');
    s = applyAction(s, { type: 'play', uid: give(s, 'attacker', 'flank') });
    expect(s.sides.attacker.orders).toBe(2);
    const next = applyAction(s, { type: 'attack', target: 'F3', unitIds: [a, b] });
    expect(next.log.some((e) => e.text.includes('с фланга +2, обходной манёвр +2'))).toBe(true);
  });

  it('«Смена огневой позиции»: батарея стреляет второй раз', () => {
    let s = empty();
    const gun = place(s, 'attacker', 'mortar', 'C2');
    place(s, 'defender', 'rifle', 'B3');
    const uid = give(s, 'attacker', 'shootAndScoot');
    expect(tacticTargets(s, 'shootAndScoot').size).toBe(0);
    s = applyAction(s, { type: 'fire', unitIds: [gun], target: 'B3' });
    s = applyAction(s, { type: 'play', uid, target: 'C2' });
    s = applyAction(s, { type: 'fire', unitIds: [gun], target: 'B3' });
    expect(s.sides.attacker.orders).toBe(4);
  });

  it('«Развить успех»: роты, которые уже действовали, идут ещё раз', () => {
    let s = empty();
    const a = place(s, 'attacker', 'rifle', 'B1');
    const uid = give(s, 'attacker', 'breakthrough');
    s = applyAction(s, { type: 'move', unitIds: [a], to: 'B2' });
    expect(moveTargets(s, [a]).size).toBe(0);
    s = applyAction(s, { type: 'play', uid, target: 'B2' });
    expect(moveTargets(s, [a]).size).toBeGreaterThan(0);
  });

  it('«Артналёт»: −2 прочности', () => {
    const s = empty();
    place(s, 'attacker', 'recon', 'E3');
    const d = place(s, 'defender', 'rifle', 'F3');
    const e = place(s, 'defender', 'rifle', 'F3');
    const uid = give(s, 'attacker', 'fireRaid');
    const next = applyAction(s, { type: 'play', uid, target: 'F3' });
    expect((hpOf(next, d) ?? 0) + (hpOf(next, e) ?? 0)).toBe((hpOf(s, d) ?? 0) + (hpOf(s, e) ?? 0) - 2);
    expect(next.sides.attacker.orders).toBe(6);
  });

  it('«Артналёт» добивает последнюю роту, и пустую клетку занимают без боя', () => {
    const s = empty();
    const a = place(s, 'attacker', 'rifle', 'E3');
    tileOf(s, 'E3').owner = 'attacker';
    tileOf(s, 'F3').owner = 'defender';
    const d = place(s, 'defender', 'rifle', 'F3');
    const hit = applyAction(s, { type: 'play', uid: give(s, 'attacker', 'fireRaid'), target: 'F3' });
    expect(hpOf(hit, d)).toBeUndefined();
    expect(moveTargets(hit, [a]).has('F3')).toBe(true);
    expect(tileOf(applyAction(hit, { type: 'move', unitIds: [a], to: 'F3' }), 'F3').owner).toBe('attacker');
  });

  it('«Разведгруппа» вскрывает роты в квадрате 3×3', () => {
    const s = empty();
    const d = place(s, 'defender', 'rifle', 'F6');
    tileOf(s, 'F6').terrain = 'forest';
    expect(getPlayerView(s, 'attacker').units.some((u) => u.id === d && u.role)).toBe(false);
    const next = applyAction(s, { type: 'play', uid: give(s, 'attacker', 'scouts'), target: 'E5' });
    expect(getPlayerView(next, 'attacker').units.find((u) => u.id === d)?.role).toBe('rifle');
  });

  it('«Подход резервов»: две роты из колоды, +3 ⛽ и ещё одна выкладка', () => {
    const s = empty();
    const next = applyAction(s, { type: 'play', uid: give(s, 'attacker', 'reserves') });
    expect(next.cards.attacker.hand.length).toBe(2);
    expect(next.cards.attacker.hand.every((c) => CARDS[c.cardId].type === 'unit')).toBe(true);
    expect(next.sides.attacker.supply).toBe(13);
    expect(deployLimit(next, 'attacker')).toBe(deployLimit(s, 'attacker') + 1);
  });
});

describe('реакции', () => {
  function attackSetup(reaction: string) {
    const s = empty();
    const a = place(s, 'attacker', 'rifle', 'E3');
    const b = place(s, 'attacker', 'rifle', 'E3');
    const d = place(s, 'defender', 'rifle', 'F3'); // 2 + лес 1 = 3; атака двух рот 3 + 3 = 6
    const uid = give(s, 'defender', reaction);
    return { s, a, b, d, uid };
  }

  it('атака ждёт ответа Обороны, пока у неё есть реакция', () => {
    const { s, a, b, d } = attackSetup('noStepBack');
    const waiting = applyAction(s, { type: 'attack', target: 'F3', unitIds: [a, b] });
    expect(waiting.pending).not.toBeNull();
    expect(hpOf(waiting, d)).toBe(2);
    expect(() => applyAction(waiting, { type: 'endTurn' })).toThrow(/ответа/);
    const done = applyAction(waiting, { type: 'react', uid: null });
    expect(done.pending).toBeNull();
    expect(done.log.some((e) => e.text.includes('атака 8 (с фланга +2) против 3'))).toBe(true);
  });

  it('реакция бесплатна: её предлагают и без снабжения', () => {
    const { s, a, b, uid } = attackSetup('noStepBack');
    s.sides.defender.supply = 0;
    const waiting = applyAction(s, { type: 'attack', target: 'F3', unitIds: [a, b] });
    expect(waiting.pending).not.toBeNull();
    expect(applyAction(waiting, { type: 'react', uid }).sides.defender.supply).toBe(0);
  });

  it('«Ни шагу назад»: +2 к обороне, защитники не отступают, урон вдвое меньше', () => {
    const { s, a, d, uid } = attackSetup('noStepBack');
    const tank = place(s, 'attacker', 'mediumtank', 'F2');
    tileOf(s, 'F3').terrain = 'field';
    s.units.find((u) => u.id === d)!.hp = 4;
    const waiting = applyAction(s, { type: 'attack', target: 'F3', unitIds: [a, tank] });
    const done = applyAction(waiting, { type: 'react', uid });
    // (3 + фланг 1) + (6 + 2 поле + 2 давит пехоту) = 14 против 2 + 2 = 4 → разгром, но защитник стоит
    expect(done.log.some((e) => e.text.includes('атака 14 (танки давят пехоту +2, с фланга +1) против 4'))).toBe(true);
    expect(at(done, d)).toBe('F3');
    expect(hpOf(done, d)).toBe(2);
    expect(tileOf(done, 'F3').owner).toBe('defender');
    expect(done.sides.defender.supply).toBe(10);
  });

  it('«Контратака»: атакующие теряют 2 прочности до боя, погибшие не участвуют', () => {
    const { s, a, b, uid } = attackSetup('counterattack');
    s.units.find((u) => u.id === a)!.hp = 1;
    const waiting = applyAction(s, { type: 'attack', target: 'F3', unitIds: [a, b] });
    const done = applyAction(waiting, { type: 'react', uid });
    expect(hpOf(done, a)).toBeUndefined();
    // Осталась одна рота: 3 + фланг 1 против 2 + лес 1 + реакция 1
    expect(done.log.some((e) => e.text.includes('атака 4 (с фланга +1) против 4'))).toBe(true);
    // Обе роты с 1 прочности погибли — атаки нет.
    s.units.find((u) => u.id === b)!.hp = 1;
    const none = applyAction(applyAction(s, { type: 'attack', target: 'F3', unitIds: [a, b] }), { type: 'react', uid });
    expect(none.log.some((e) => e.text.includes('атака сорвана контратакой'))).toBe(true);
    expect(tileOf(none, 'F3').owner).toBe('defender');
  });

  it('«Заградительный огонь»: +3, нужна своя батарея в дальности', () => {
    const { s, a, b, uid } = attackSetup('barrage');
    expect(applyAction(s, { type: 'attack', target: 'F3', unitIds: [a, b] }).pending).toBeNull();
    const s2 = attackSetup('barrage');
    place(s2.s, 'defender', 'mortar', 'F5');
    const done = applyAction(applyAction(s2.s, { type: 'attack', target: 'F3', unitIds: [s2.a, s2.b] }), { type: 'react', uid: s2.uid });
    // 2 + лес 1 + реакция 3
    expect(done.log.some((e) => e.text.includes('против 6'))).toBe(true);
    void uid;
  });

  it('«Отход на запасные позиции»: защитники уходят целыми, вошедшие подрываются на минах', () => {
    const { s, a, b, d, uid } = attackSetup('fallBack');
    const done = applyAction(applyAction(s, { type: 'attack', target: 'F3', unitIds: [a, b] }), { type: 'react', uid });
    expect(hpOf(done, d)).toBe(2);
    expect(at(done, d)).not.toBe('F3');
    expect(tileOf(done, 'F3').owner).toBe('attacker');
    expect(hpOf(done, a)).toBe(hpOf(s, a)! - 1);
  });
});

describe('погода', () => {
  it('дождь: авиация летает; туман: летает, радиус −1', () => {
    const s = calmGame();
    const planes = s.units.filter((u) => u.at === 'E1' && u.role === 'attackplane').map((u) => u.id);
    const clear = sortieTargets(s, planes).size;
    expect(clear).toBeGreaterThan(0);
    s.weather = 'rain';
    expect(sortieTargets(s, planes).size).toBe(clear);
    s.weather = 'fog';
    expect(sortieTargets(s, planes).size).toBeGreaterThan(0);
    expect(sortieTargets(s, planes).size).toBeLessThan(clear);
  });

  it('облачно: радиус авиации −1', () => {
    const s = calmGame();
    const planes = s.units.filter((u) => u.at === 'E1' && u.role === 'attackplane').map((u) => u.id);
    const clear = sortieTargets(s, planes).size;
    s.weather = 'cloudy';
    expect(sortieTargets(s, planes).size).toBeLessThan(clear);
  });

  it('дождь: техника вязнет в поле', () => {
    const s = empty();
    for (const k of ['A1', 'B1', 'C1']) tileOf(s, k).terrain = 'field';
    const tank = place(s, 'attacker', 'heavytank', 'C1');
    expect(moveTargets(s, [tank]).has('A1')).toBe(true);
    s.weather = 'rain'; // каждая клетка поля — два шага из трёх
    expect(moveTargets(s, [tank]).has('B1')).toBe(true);
    expect(moveTargets(s, [tank]).has('A1')).toBe(false);
  });

  it('туман: обзор 1', () => {
    const s = empty();
    place(s, 'attacker', 'rifle', 'C2');
    expect(visibleTiles(s, 'attacker').has('C4')).toBe(true);
    s.weather = 'fog';
    expect(visibleTiles(s, 'attacker').has('C4')).toBe(false);
  });
});

describe('подготовка к бою', () => {
  it('Оборона тратит не больше 14 очков укреплений; авто-расстановка возвращает схему', () => {
    let s = newGame({ setup: true });
    expect(s.phase).toBe('setup');
    expect(s.active).toBe('defender');
    expect(fortPointsUsed(s)).toBe(12);
    s = applyAction(s, { type: 'fortify', at: 'C6', fort: 'mines' });
    expect(fortPointsUsed(s)).toBe(14);
    expect(() => applyAction(s, { type: 'fortify', at: 'C7', fort: 'trench' })).toThrow(/очков/);
    s = applyAction(s, { type: 'unfortify', at: 'C6', fort: 'mines' });
    s = applyAction(s, { type: 'unfortify', at: 'D5', fort: 'bunker' });
    s = applyAction(s, { type: 'fortify', at: 'C6', fort: 'trench' });
    expect(fortPointsUsed(s)).toBe(10);
    const rifle = s.units.find((u) => u.side === 'defender' && u.at === 'B4')!.id;
    s = applyAction(s, { type: 'relocate', unitId: rifle, to: 'C7' });
    expect(at(s, rifle)).toBe('C7');
    s = applyAction(s, { type: 'autoSetup' });
    expect(tileOf(s, 'D5').forts).toEqual(['bunker']);
    expect(s.units.some((u) => u.side === 'defender' && u.at === 'B4')).toBe(true);
  });

  it('после расстановки — артподготовка без обзора и без приказов, затем раунд 1', () => {
    let s = newGame({ setup: true });
    s = applyAction(s, { type: 'ready' });
    expect(s.active).toBe('attacker');
    expect(() => applyAction(s, { type: 'fortify', at: 'C3', fort: 'trench' })).toThrow();
    s = applyAction(s, { type: 'ready' });
    expect(s.phase).toBe('prep');
    const gun = s.units.find((u) => u.side === 'attacker' && u.role === 'divgun')!;
    // Убираем глаза Атакующего: D5 вне обзора, но в дальности дивизионки с D2.
    s.units = s.units.filter((u) => u.side === 'defender' || u.id === gun.id || u.role === 'fighter' || u.role === 'attackplane');
    expect(visibleTiles(s, 'attacker').has('D5')).toBe(false);
    s = applyAction(s, { type: 'fire', unitIds: [gun.id], target: 'D5' });
    expect(() => applyAction(s, { type: 'fire', unitIds: [gun.id], target: 'C5' })).toThrow();
    s = applyAction(s, { type: 'ready' });
    expect(s.phase).toBe('play');
    expect(s.round).toBe(1);
    expect(s.sides.attacker.orders).toBe(6);
    expect(s.units.find((u) => u.id === gun.id)!.acted).toBe(false);
  });
});
