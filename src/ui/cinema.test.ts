import { beforeAll, describe, expect, it, vi } from 'vitest';
import { botAction } from '../bot/bot';
import { applyAction, newGame } from '../engine/game';
import { demoClips } from '../operation/ui/BattleDemo';
import { planOf, type Cinema } from './cinema';
import { scenesOf, type Scene, type Step } from './film';

beforeAll(() => {
  (globalThis as { document?: unknown }).document ??= { baseURI: 'http://localhost/', createElement: () => ({ getContext: () => brush }) };
  vi.stubGlobal('Image', class {});
});

/** Холст, который принимает любые вызовы, но не числа-ошибки. */
const brush: CanvasRenderingContext2D = new Proxy({ globalAlpha: 1 } as Record<string, unknown>, {
  get: (t, k: string) =>
    k in t
      ? t[k]
      : (...args: unknown[]) => {
          for (const a of args) if (typeof a === 'number' && !Number.isFinite(a)) throw new Error(`${k}: не число`);
          return { addColorStop: () => {} };
        },
  set: (t, k: string, v) => {
    if (typeof v === 'number' && !Number.isFinite(v)) throw new Error(`${k}: не число`);
    t[k] = v;
    return true;
  },
}) as unknown as CanvasRenderingContext2D;

type Shown = Exclude<Scene, { type: 'summary' }>;

function check(p: Cinema) {
  expect(p.hit).toBeGreaterThan(0);
  expect(p.end).toBeGreaterThanOrEqual(p.hit + 1100);
  expect(p.end).toBeLessThan(9000);
  for (const c of p.cues) {
    expect(c.len).toBeGreaterThan(0);
    for (const k of [0, 0.37, 0.999, 1]) c.draw(brush, k);
  }
}

describe('кино боя', () => {
  const steps: Step[] = [];
  let s = newGame({ seed: 7 });
  while (!s.winner && s.turn < 8) {
    const action = botAction(s);
    const next = applyAction(s, action);
    steps.push({ action, prev: s, next });
    s = next;
  }

  it('каждый эпизод рисуется целиком, а удар приходится на середину показа', () => {
    const kinds = new Set<string>();
    for (const viewer of ['attacker', 'defender'] as const)
      for (const scene of scenesOf(steps, viewer, false) as Shown[]) {
        kinds.add(scene.type === 'strike' ? scene.kind : scene.type);
        check(planOf(scene, viewer === 'defender', scene.side === viewer));
      }
    expect([...kinds]).toEqual(expect.arrayContaining(['attack', 'fire', 'air', 'march']));
  });

  it('жетон едет, только если игрок видел и старую, и новую клетку', () => {
    for (const scene of scenesOf(steps, 'attacker', false)) {
      if (scene.type !== 'march') continue;
      const seen = scene.items.filter((i) => i.from && i.to).map((i) => i.id);
      expect(planOf(scene, false, false).motions.map((m) => m.id)).toEqual(seen);
    }
  });

  it('ролик из меню: шесть разных эпизодов, и каждый рисуется', () => {
    const clips = demoClips();
    expect(clips.map((c) => c.title)).toEqual(['Артиллерия', 'Авианалёт', 'Марш', 'Артналёт', 'Штурм', 'Воздушный бой']);
    for (const c of clips) check(planOf(c.scene, false, false));
  });
});
