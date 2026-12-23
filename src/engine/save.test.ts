import { describe, expect, it } from 'vitest';
import { botAction } from '../bot/bot';
import { applyAction, newGame, type GameState } from './game';
import { parseSave, serializeGame } from './save';
import { calmGame } from './testing';

function advance(s: GameState, n: number): GameState {
  for (let i = 0; i < n && !s.winner; i++) s = applyAction(s, botAction(s));
  return s;
}

describe('сохранение', () => {
  it('партия после загрузки продолжается точно так же', () => {
    const mid = advance(newGame({ seed: 11, setup: true }), 80);
    const loaded = parseSave(serializeGame(mid, { bots: 'any' }));
    expect(loaded.meta).toEqual({ bots: 'any' });
    expect(loaded.state).toEqual(mid);
    expect(advance(loaded.state, 60)).toEqual(advance(mid, 60));
  });

  it('понятные ошибки на чужих и битых файлах', () => {
    expect(() => parseSave('{oops')).toThrow('не JSON');
    expect(() => parseSave('{"a":1}')).toThrow('не сохранение');
    const good = JSON.parse(serializeGame(newGame(), null));
    expect(() => parseSave(JSON.stringify({ ...good, version: 99 }))).toThrow('более новой версией');
    expect(() => parseSave(JSON.stringify({ ...good, state: { ...good.state, scenario: 'x' } }))).toThrow('неизвестный сценарий');
    expect(() => parseSave(JSON.stringify({ ...good, state: { ...good.state, map: { tiles: [] } } }))).toThrow('карта не 8×8');
  });

  it('записи журнала знают свой раунд, ночная фаза — в ночи', () => {
    const s = advance(newGame({ seed: 4, setup: false }), 400);
    expect(s.log.every((e) => typeof e.round === 'number')).toBe(true);
    const weather = s.log.filter((e) => e.text.startsWith('Погода на сутки') && !e.text.startsWith('Погода на сутки 1:'));
    expect(weather.length).toBeGreaterThan(0);
    for (const e of weather) expect(e.round! % 3).toBe(0);
  });

  it('патруль над рядом или колонной из прежних версий становится зоной', () => {
    const s = calmGame();
    const fighters = s.units.filter((u) => u.role === 'rifle').slice(0, 3);
    fighters.forEach((u) => (u.role = 'fighter'));
    const [row, col, zone] = fighters as unknown as { patrol: unknown }[];
    row.patrol = { axis: 'row', index: 1 };
    col.patrol = { axis: 'col', index: 6 };
    zone.patrol = { at: 'B2' };
    const { units } = parseSave(serializeGame(s, {})).state;
    expect(fighters.map((f) => units.find((u) => u.id === f.id)!.patrol)).toEqual([{ at: 'D2' }, { at: 'G4' }, { at: 'B2' }]);
  });
});
