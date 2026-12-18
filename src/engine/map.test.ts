import { describe, expect, it } from 'vitest';
import { STANDARD } from '../data/scenarios/standard';
import { deckSize, MAIN_DECK, RESERVE_DECK, CARDS } from '../data/cards';
import { countOwned, distance, keyToCoord, neighbors, parseScenarioMap, tileAt, coordToKey } from './map';

describe('карта сценария «Стандартный»', () => {
  const map = parseScenarioMap(STANDARD);

  it('делит территорию 19 / 39, реки ничьи', () => {
    expect(countOwned(map, 'attacker')).toBe(19);
    expect(countOwned(map, 'defender')).toBe(39);
    expect(map.tiles.filter((t) => t.owner === null).every((t) => t.terrain === 'river')).toBe(true);
  });

  it('ставит штабы, мосты и город на свои места', () => {
    expect(tileAt(map, keyToCoord('D1')).terrain).toBe('hq');
    expect(tileAt(map, keyToCoord('D8')).terrain).toBe('hq');
    expect(tileAt(map, keyToCoord('B4')).terrain).toBe('bridge');
    expect(tileAt(map, keyToCoord('G4')).terrain).toBe('bridge');
    for (const k of ['D5', 'E5', 'D6', 'E6']) {
      const t = tileAt(map, keyToCoord(k));
      expect(t.terrain).toBe('city');
      expect(t.keyPoint).toBe(true);
    }
    expect(
      map.tiles
        .filter((t) => t.keyPoint)
        .map((t) => coordToKey(t.coord))
        .sort(),
    ).toEqual(['B6', 'D5', 'D6', 'E5', 'E6', 'G5']);
  });

  it('считает соседей по сторонам и дистанцию Чебышёва', () => {
    expect(neighbors(keyToCoord('A1')).map(coordToKey).sort()).toEqual(['A2', 'B1']);
    expect(distance(keyToCoord('F2'), keyToCoord('F6'))).toBe(4);
    expect(distance(keyToCoord('F2'), keyToCoord('F8'))).toBe(6);
  });
});

describe('колоды', () => {
  it('основная — 40 карт, резерв — 15', () => {
    for (const side of ['attacker', 'defender'] as const) {
      expect(deckSize(MAIN_DECK[side])).toBe(40);
      expect(deckSize(RESERVE_DECK[side])).toBe(15);
    }
  });

  it('все карты колод существуют', () => {
    for (const id of [...Object.values(MAIN_DECK), ...Object.values(RESERVE_DECK)].flatMap((d) => Object.keys(d))) {
      expect(CARDS[id], id).toBeDefined();
    }
  });
});
