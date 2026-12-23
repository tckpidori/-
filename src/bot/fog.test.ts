import { describe, expect, it } from 'vitest';
import { botAction } from './bot';
import { applyAction, isAircraft, newGame, unitDef, type GameState } from '../engine/game';
import { TERRAIN } from '../data/terrain';
import { coordToKey, keyToCoord, neighbors } from '../engine/map';
import { visibilityOf, visibleTiles } from '../engine/vision';

/**
  Тот же бой, но всё, чего ходящая сторона не видит, подменено: скрытые роты — другие и потрёпанные,
  роты вне обзора стоят на других клетках, мины противника сняты, чужая рука и колода выложены в обратном порядке.
*/
function scramble(state: GameState): { state: GameState; hidden: number; moved: number } {
  const s = structuredClone(state);
  const side = s.active;
  const enemy = side === 'attacker' ? 'defender' : 'attacker';
  const visible = visibleTiles(state, side);
  const hidden = s.units.filter((u) => u.side === enemy && !isAircraft(s, u) && visibilityOf(state, u, side, visible) !== 'full');
  const roles = hidden.map((u) => u.role);
  hidden.forEach((u, i) => {
    u.role = roles[(i + 1) % roles.length];
    u.hp = Math.max(1, unitDef(s, u).hp - 1);
  });
  // Роты, которых не видно совсем, — на другие невидимые клетки той же стороны. Две вещи и бот, и игрок узнают
  // из самих правил, их не трогаем: понтон нельзя наводить рядом с чужой ротой, даже скрытой, а на соседнюю
  // со своими клетку, до которой ночью достаёт ход, но не взгляд, нельзя войти, если там кто-то есть.
  const bank = (k: string) => neighbors(keyToCoord(k)).some((n) => s.map.tiles[n.row * 8 + n.col].terrain === 'river');
  const beside = (k: string) => neighbors(keyToCoord(k)).some((n) => s.map.tiles[n.row * 8 + n.col].owner === side);
  const dark = s.map.tiles
    .filter((t) => t.owner === enemy && TERRAIN[t.terrain].capacity > 0 && !visible.has(coordToKey(t.coord)))
    .map((t) => coordToKey(t.coord))
    .filter((k) => !bank(k) && !beside(k));
  let moved = 0;
  for (const u of hidden.filter((x) => dark.includes(x.at))) {
    const to = dark[(dark.indexOf(u.at) + 3) % dark.length];
    if (to !== u.at) moved += 1;
    u.at = to;
  }
  for (const t of s.map.tiles) if (t.owner === enemy) t.forts = t.forts.filter((f) => f !== 'mines');
  s.cards[enemy].hand.reverse();
  s.cards[enemy].deck.reverse();
  return { state: s, hidden: hidden.length, moved };
}

describe('бот играет в тумане', () => {
  it('ходы не меняются, если подменить всё, чего он не видит', () => {
    let s = newGame({ seed: 11 });
    const peeks: string[] = [];
    let checked = 0;
    let hidden = 0;
    let moved = 0;
    for (let i = 0; i < 160 && !s.winner; i++) {
      const a = botAction(s);
      // Ответ на объявленную атаку не проверяем: чем кончится этот бой, в окне ответа видит и игрок.
      if (s.phase === 'play' && !s.pending) {
        const other = scramble(s);
        const b = botAction(other.state);
        checked += 1;
        hidden += other.hidden;
        moved += other.moved;
        if (JSON.stringify(a) !== JSON.stringify(b)) peeks.push(`${s.turn} ${s.active}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
      }
      s = applyAction(s, a);
    }
    expect(checked).toBeGreaterThan(80);
    // Подмена и правда что-то меняла: скрытые роты были почти на каждом ходу.
    expect(hidden).toBeGreaterThan(checked);
    expect(moved).toBeGreaterThan(checked);
    expect(peeks).toEqual([]);
  });
});
