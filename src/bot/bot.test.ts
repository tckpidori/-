import { describe, expect, it } from 'vitest';
import { botAction } from './bot';
import { playGame } from './simulate';
import { applyAction, newGame, tileOf, type GameState } from '../engine/game';
import { getLegalActions } from '../engine/legal';
import { calmGame } from '../engine/testing';

/** Все действия из списка допустимых действительно проходят проверку движка. */
function allLegalApply(state: GameState) {
  const side = state.pending ? (state.active === 'attacker' ? 'defender' : 'attacker') : state.active;
  const legal = getLegalActions(state, side);
  expect(legal.length).toBeGreaterThan(0);
  for (const a of legal) expect(() => applyAction(state, a), JSON.stringify(a)).not.toThrow();
}

describe('допустимые действия', () => {
  it('на старте боя, после ходов бота и в подготовке все действия допустимы', () => {
    let s = newGame({ seed: 5, setup: true });
    allLegalApply(s);
    s = applyAction(applyAction(s, { type: 'ready' }), { type: 'ready' });
    expect(s.phase).toBe('prep');
    allLegalApply(s);
    s = applyAction(s, { type: 'ready' });
    for (let i = 0; i < 60 && !s.winner; i++) {
      if (i % 10 === 0) allLegalApply(s);
      s = applyAction(s, botAction(s));
    }
  });

  it('чужой ход — действий нет', () => {
    const s = newGame();
    expect(getLegalActions(s, 'defender')).toEqual([]);
  });
});

describe('бот', () => {
  it('доигрывает партию до победы без ошибок', () => {
    const r = playGame({ seed: 3, days: 15 });
    expect(r.error).toBeUndefined();
    expect(r.winner).not.toBeNull();
  });

  it('атакует при выгодном прогнозе', () => {
    const s = calmGame();
    s.units = [];
    for (const t of s.map.tiles) t.forts = [];
    const place = (side: 'attacker' | 'defender', role: string, at: string) =>
      s.units.push({
        id: `${role}${at}${s.units.length}`,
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
    place('attacker', 'mediumtank', 'E3');
    place('attacker', 'assault', 'E3');
    place('defender', 'recon', 'F3');
    tileOf(s, 'F3').terrain = 'field';
    const a = botAction(s);
    expect(a.type).toBe('attack');
  });

  it('Оборона играет реакцию, если она спасает клетку', () => {
    const s = calmGame();
    s.units = [];
    for (const t of s.map.tiles) t.forts = [];
    const place = (side: 'attacker' | 'defender', role: string, at: string) => {
      const id = `${role}${at}${s.units.length}`;
      s.units.push({
        id,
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
      return id;
    };
    const a = place('attacker', 'rifle', 'E3');
    const b = place('attacker', 'rifle', 'E3');
    // Оборона 2 + 2 + 2 + лес 1 = 7; атака 3 + 3 + фланг 2 = 8 — оборона сломлена, с «Ни шагу назад» 9 — отбита.
    place('defender', 'rifle', 'F3');
    place('defender', 'rifle', 'F3');
    place('defender', 'rifle', 'F3');
    s.cards.defender.hand.push({ uid: 'nsb', cardId: 'noStepBack' });
    s.cards.defender.hand.push({ uid: 'ca', cardId: 'counterattack' });
    const pending = applyAction(s, { type: 'attack', target: 'F3', unitIds: [a, b] });
    expect(pending.pending).not.toBeNull();
    const reply = botAction(pending);
    expect(reply).toMatchObject({ type: 'react', uid: expect.any(String) });
    expect(tileOf(applyAction(pending, { type: 'react', uid: null }), 'F3').owner).toBe('attacker');
    expect(tileOf(applyAction(pending, reply), 'F3').owner).toBe('defender');
  });
});
