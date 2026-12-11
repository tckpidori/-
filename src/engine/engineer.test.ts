import { describe, expect, it } from 'vitest';
import { calmGame } from './testing';
import { airfieldAt, applyAction, engineerOptions, tileOf, type Action, type GameState } from './game';
import { getLegalActions } from './legal';
import { getPlayerView } from './vision';
import type { Side } from './types';

function empty(): GameState {
  const s = calmGame();
  s.units = [];
  for (const t of s.map.tiles) t.forts = [];
  s.sides.attacker.orders = 6;
  return s;
}

let n = 0;
function place(state: GameState, side: Side, role: string, at: string) {
  const id = `e${n++}`;
  state.units.push({ id, role, side, at, hp: 2, acted: false, moved: false, battered: false, revealedUntil: 0, firedTurn: 0, supportedTurn: 0, reloadUntil: 0 });
  return id;
}

/** Через ход противника — снова свой ход. */
function nextOwnTurn(s: GameState): GameState {
  return applyAction(applyAction(s, { type: 'endTurn' }), { type: 'endTurn' });
}

const work = (s: GameState, unitId: string, task: Extract<Action, { type: 'engineer' }>['task'], at: string) =>
  applyAction(s, { type: 'engineer', unitId, task, at });

describe('сапёры', () => {
  it('окоп и мины на своей клетке; мины противник не видит; 1 приказ и одно действие за ход', () => {
    let s = empty();
    const a = place(s, 'attacker', 'sapper', 'D3');
    const b = place(s, 'attacker', 'sapper', 'D3');
    place(s, 'defender', 'rifle', 'D5');
    s = work(s, a, 'trench', 'D3');
    expect(s.sides.attacker.orders).toBe(5);
    expect(() => work(s, a, 'mines', 'D3')).toThrow('уже действовали');
    s = work(s, b, 'mines', 'D3');
    expect(tileOf(s, 'D3').forts).toEqual(['trench', 'mines']);
    expect(getPlayerView(s, 'defender').map.tiles.find((t) => t.coord.col === 3 && t.coord.row === 2)!.forts).toEqual(['trench']);
    expect(s.log.find((e) => e.text.includes('заминировали'))?.only).toBe('attacker');
  });

  it('понтон за 2 приказа в разные ходы: река становится переправой построившего', () => {
    let s = empty();
    const a = place(s, 'attacker', 'sapper', 'D3');
    s = work(s, a, 'pontoon', 'D4');
    expect(tileOf(s, 'D4').terrain).toBe('river');
    expect(tileOf(s, 'D4').build).toEqual({ what: 'pontoon', side: 'attacker', done: 1 });
    s = nextOwnTurn(s);
    expect(engineerOptions(s, a).find((o) => o.task === 'pontoon' && o.at === 'D4')?.label).toContain('шаг 2 из 2');
    s = work(s, a, 'pontoon', 'D4');
    expect(tileOf(s, 'D4').terrain).toBe('pontoon');
    expect(tileOf(s, 'D4').owner).toBe('attacker');
    expect(tileOf(s, 'D4').build).toBeUndefined();
  });

  it('разминирование соседней чужой клетки снимает мины и заграждение; пустая проверка видна только себе', () => {
    let s = empty();
    const a = place(s, 'attacker', 'sapper', 'C3');
    const b = place(s, 'attacker', 'sapper', 'E3');
    tileOf(s, 'B3').forts = ['obstacle', 'mines'];
    s = work(s, a, 'clear', 'B3');
    expect(tileOf(s, 'B3').forts).toEqual([]);
    expect(s.log.at(-1)?.text).toContain('заграждение и мины');
    s = work(s, b, 'clear', 'F3');
    expect(s.log.at(-1)).toMatchObject({ text: 'Сапёры проверили F3: мин нет.', only: 'attacker' });
  });

  it('Оборона взрывает пустой мост, потом восстанавливает его', () => {
    let s = empty();
    s = applyAction(s, { type: 'endTurn' }); // ход Обороны
    const d = place(s, 'defender', 'sapper', 'B3');
    expect(engineerOptions(s, d).some((o) => o.task === 'blowBridge' && o.at === 'B4')).toBe(true);
    s = work(s, d, 'blowBridge', 'B4');
    expect(tileOf(s, 'B4')).toMatchObject({ terrain: 'river', owner: null, blownBridge: true });
    s = nextOwnTurn(s);
    s = work(s, d, 'repair', 'B4');
    expect(tileOf(s, 'B4')).toMatchObject({ terrain: 'bridge', owner: 'defender', blownBridge: false });
  });

  it('мост с ротой на нём сапёры не взрывают', () => {
    let s = empty();
    s = applyAction(s, { type: 'endTurn' });
    const d = place(s, 'defender', 'sapper', 'B3');
    place(s, 'defender', 'rifle', 'B4');
    expect(engineerOptions(s, d).some((o) => o.task === 'blowBridge')).toBe(false);
  });

  it('ремонт разрушенного КП на своей или соседней клетке', () => {
    let s = empty();
    const a = place(s, 'attacker', 'sapper', 'C3');
    tileOf(s, 'C2').damaged = true;
    s = work(s, a, 'repair', 'C2');
    expect(tileOf(s, 'C2').damaged).toBe(false);
  });

  it('полевой аэродром: 4 ⛽ и 2 шага, не больше одного на сторону', () => {
    let s = empty();
    s.sides.attacker.supply = 6;
    const a = place(s, 'attacker', 'sapper', 'E2');
    expect(engineerOptions(s, a).filter((o) => o.task === 'fieldAirfield').map((o) => o.at)).toContain('E3');
    s = work(s, a, 'fieldAirfield', 'E3');
    expect(s.sides.attacker.supply).toBe(2);
    s = nextOwnTurn(s);
    const supply = s.sides.attacker.supply;
    s = work(s, a, 'fieldAirfield', 'E3');
    expect(s.sides.attacker.supply).toBe(supply); // второй шаг бесплатный
    expect(tileOf(s, 'E3').terrain).toBe('airfield');
    expect(airfieldAt(s, 'E3')).toMatchObject({ kind: 'field', capacity: 2 });
    s = nextOwnTurn(s);
    s.sides.attacker.supply = 15;
    const b = place(s, 'attacker', 'sapper', 'C3');
    expect(engineerOptions(s, b).some((o) => o.task === 'fieldAirfield')).toBe(false);
  });

  it('инженерные действия есть среди допустимых, и все они проходят', () => {
    const s = empty();
    place(s, 'attacker', 'sapper', 'D3');
    const legal = getLegalActions(s, 'attacker').filter((x) => x.type === 'engineer');
    expect(legal.length).toBeGreaterThan(3);
    for (const x of legal) expect(() => applyAction(s, x), JSON.stringify(x)).not.toThrow();
  });
});
