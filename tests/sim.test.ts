import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/World';
import { botStep } from './bot';

const DT = 1 / 60;

function run(seed: number, seconds: number) {
  const w = new World(seed);
  const marks: string[] = [];
  w.events.on('round', ({ index }) => marks.push(`R${index + 1}@${w.time.toFixed(0)}s lvl${w.hero.level} hp${Math.round((w.hero.hp / w.hero.maxHp) * 100)}%`));
  let maxAlive = 0;
  for (let i = 0; i < seconds * 60 && w.phase !== 'over'; i++) {
    w.step(DT, botStep(w));
    if (i % 30 === 0) maxAlive = Math.max(maxAlive, w.aliveCount());
  }
  return { w, marks, maxAlive };
}

describe('симуляция боя', () => {
  it('идёт 10 минут без поломок', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const { w, marks, maxAlive } = run(seed, 600);
      const h = w.hero;
      console.log(
        `seed ${seed}: ${w.time.toFixed(0)}s, ${h.dead ? 'погиб' : 'жив'}, ур. ${h.level}, убийств ${w.stats.kills}, макс. врагов ${maxAlive}, ` +
          `капитан ${w.stats.captainKilled ? 'убит' : 'нет'} | ${marks.join(' · ')}`,
      );
      for (const v of [h.x, h.y, h.hp, h.xp]) expect(Number.isFinite(v)).toBe(true);
      for (const e of w.enemies) expect(Number.isFinite(e.x + e.y + e.hp)).toBe(true);
      expect(w.time).toBeGreaterThan(60);
      expect(h.level).toBeGreaterThanOrEqual(4);
    }
  });

  it('детерминирована: один seed — один результат', () => {
    const a = run(7, 90).w;
    const b = run(7, 90).w;
    expect(a.stats.kills).toBe(b.stats.kills);
    expect(a.hero.hp).toBe(b.hero.hp);
  });

  it('«Гвозди Мясника» ускоряют атаку при низком здоровье', () => {
    const w = new World(1);
    const full = w.attackInterval();
    w.hero.hp = w.hero.maxHp * 0.1;
    expect(w.attackInterval()).toBeCloseTo(full / 2, 5);
  });

  it('«Красное безумие» не даёт умереть', () => {
    const w = new World(1);
    w.hero.level = 6;
    w.hero.points = 1;
    expect(w.levelAbility('r')).toBe(true);
    expect(w.cast('r')).toBe(true);
    w.damageHero(99999, 'pure', 0, 0);
    expect(w.hero.dead).toBe(false);
    expect(w.hero.hp).toBe(1);
  });

  it('ульту нельзя взять раньше 6-го уровня', () => {
    const w = new World(1);
    expect(w.canLevel('r')).toBe(false);
    expect(w.canLevel('q')).toBe(true);
  });
});
