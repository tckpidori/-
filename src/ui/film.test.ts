import { beforeAll, describe, expect, it } from 'vitest';
import { botAction } from '../bot/bot';
import { applyAction, newGame, type GameState } from '../engine/game';
import type { Side } from '../engine/types';
import { getPlayerView } from '../engine/vision';
import { scenesOf, type Scene, type Step } from './film';

beforeAll(() => {
  // Адреса картинок считаются от страницы.
  (globalThis as { document?: unknown }).document ??= { baseURI: 'http://localhost/' };
});

/** Два хода ботов подряд — один круг записи. */
function rounds(seed: number, count: number): Step[][] {
  let s: GameState = newGame({ seed });
  const out: Step[][] = [];
  for (let r = 0; r < count && !s.winner; r++) {
    const steps: Step[] = [];
    const until = s.turn + 2;
    while (!s.winner && s.turn < until) {
      const action = botAction(s);
      const next = applyAction(s, action);
      steps.push({ action, prev: s, next });
      s = next;
    }
    out.push(steps);
  }
  return out;
}

const lossOf = (steps: Step[], side: Side) =>
  steps.reduce((sum, { prev, next }) => {
    const hp = new Map(next.units.map((u) => [u.id, Math.max(0, u.hp)]));
    return sum + prev.units.filter((u) => u.side === side).reduce((n, u) => n + Math.max(0, u.hp - (hp.get(u.id) ?? 0)), 0);
  }, 0);

describe('показ хода', () => {
  const all = rounds(7, 5);

  it('в итогах — все свои потери и ни одного эпизода без состояния до и после', () => {
    for (const viewer of ['attacker', 'defender'] as const)
      for (const steps of all) {
        const scenes = scenesOf(steps, viewer, true);
        const end = scenes[scenes.length - 1];
        expect(end.type).toBe('summary');
        expect(end.losses.filter((l) => l.side === viewer).reduce((n, l) => n + l.before - l.after, 0)).toBe(lossOf(steps, viewer));
        expect(scenes.filter((s) => s.type === 'summary')).toHaveLength(1);
        // Эпизоды идут по порядку шагов: по этому номеру показ находит, с какого места продолжать.
        expect(scenes.map((s) => s.step)).toEqual([...scenes.map((s) => s.step)].sort((a, b) => a - b));
      }
  });

  it('чужие клетки и роты показаны, только если игрок их видел', () => {
    const viewer: Side = 'attacker';
    const kinds = new Set<Scene['type']>();
    const notes = new Set<string>();
    for (const steps of all)
      for (const s of scenesOf(steps, viewer, true)) {
        kinds.add(s.type);
        if (s.type === 'summary' || s.side === viewer) continue;
        const chain = steps.slice(s.step, steps.findIndex((x) => x.next === s.after) + 1);
        const views = chain.flatMap((x) => [getPlayerView(x.prev, viewer), getPlayerView(x.next, viewer)]);
        const seen = new Set(views.flatMap((v) => [...v.visible]));
        const cells = s.type === 'strike' ? s.shooters.map((x) => x.from) : s.type === 'march' ? s.items.flatMap((x) => [x.from, x.to]) : s.cells;
        for (const c of cells) if (c) expect(seen.has(c), `${s.type} ${c}`).toBe(true);
        for (const l of s.losses) if (l.side !== viewer) expect(seen.has(l.at)).toBe(true);
        if (s.type === 'strike' && s.fogNote) {
          // Наводчик назван по клетке — значит, игрок его видел.
          notes.add(s.fogNote.split(' ')[0]);
          const spotter = s.fogNote.match(/^Навела .* с (\w\d)\. /)?.[1];
          if (spotter) expect(views[0].units.some((u) => u.at === spotter && u.side === s.side && u.role)).toBe(true);
        }
        if (s.type !== 'march') continue;
        for (const i of s.items) {
          if (i.title === 'Скрытая рота' || i.id.startsWith('work')) continue;
          expect(views.some((v) => v.units.some((u) => u.id === i.id && u.role)) || i.text.startsWith('патруль'), i.title).toBe(true);
        }
      }
    expect(kinds).toEqual(new Set(['strike', 'march', 'card', 'summary']));
    expect(notes.has('Навела')).toBe(true);
  });

  it('атака с ответом — один эпизод; до ответа он ждёт игрока', () => {
    let found = false;
    for (const steps of all) {
      const i = steps.findIndex((s) => s.action.type === 'react');
      if (i < 0) continue;
      found = true;
      const viewer = steps[i].prev.active === 'attacker' ? 'defender' : 'attacker';
      const before = scenesOf(steps.slice(0, i), viewer, false);
      const after = scenesOf(steps.slice(0, i + 1), viewer, false);
      expect(before.length).toBe(after.length);
      expect(before[before.length - 1]).toMatchObject({ type: 'strike', awaiting: true });
      expect(after[after.length - 1]).toMatchObject({ type: 'strike', awaiting: false });
    }
    expect(found).toBe(true);
  });

  it('сбитый чужой самолёт не числится целым', () => {
    let downed = 0;
    for (const viewer of ['attacker', 'defender'] as const)
      for (const steps of all)
        for (const s of scenesOf(steps, viewer, true)) {
          if (s.type !== 'strike' || s.kind !== 'air') continue;
          for (const x of s.shooters) {
            const lost = !s.after.units.some((u) => u.id === x.id);
            expect(x.dead).toBe(lost);
            expect(x.value === 'сбит').toBe(lost);
            if (lost && s.side !== viewer) downed += 1;
          }
        }
    expect(downed).toBeGreaterThan(0);
  });
});
