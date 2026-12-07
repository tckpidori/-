import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/World';
import type { HeroId } from '../src/data/heroes';
import { PASSIVE_IDS } from '../src/data/passives';
import { ITEM_IDS } from '../src/data/items';
import { botStep } from './bot';

const DT = 1 / 60;

function run(seed: number, seconds: number, hero: HeroId = 'kharn') {
  const w = new World(seed, hero);
  const marks: string[] = [];
  w.events.on('round', ({ index }) => marks.push(`R${index + 1}@${w.time.toFixed(0)}s lvl${w.hero.level} hp${Math.round((w.hero.hp / w.hero.maxHp) * 100)}%`));
  let maxAlive = 0;
  for (let i = 0; i < seconds * 60 && w.phase !== 'over'; i++) {
    w.step(DT, botStep(w, seed));
    if (i % 30 === 0) maxAlive = Math.max(maxAlive, w.aliveCount());
  }
  return { w, marks, maxAlive };
}

describe('симуляция боя', () => {
  it('каждый герой играет 10 минут без поломок', () => {
    for (const hero of ['kharn', 'loken', 'tarvitz', 'ahriman'] as HeroId[]) {
      for (const seed of [1, 2]) {
        const { w, marks, maxAlive } = run(seed, 600, hero);
        const h = w.hero;
        console.log(
          `${hero} seed ${seed}: ${w.time.toFixed(0)}s, ${h.dead ? 'погиб' : 'жив'}, ур. ${h.level}, убийств ${w.stats.kills}, макс. врагов ${maxAlive}, ` +
            `предметов ${h.items.length}, пассивок ${h.passives.length} | ${marks.join(' · ')}`,
        );
        for (const v of [h.x, h.y, h.hp, h.xp, h.damage, h.armor]) expect(Number.isFinite(v)).toBe(true);
        for (const e of w.enemies) expect(Number.isFinite(e.x + e.y + e.hp)).toBe(true);
        for (const a of w.allies) expect(Number.isFinite(a.x + a.y)).toBe(true);
        expect(w.time).toBeGreaterThan(60);
        expect(h.level).toBeGreaterThanOrEqual(4);
        expect(h.passives.length).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it('все пассивки и предметы сразу не ломают бой', () => {
    for (const hero of ['kharn', 'ahriman'] as HeroId[]) {
      const w = new World(3, hero);
      w.choosePassive(w.passiveOffer[0]);
      for (const id of PASSIVE_IDS) if (!w.passive(id)) w.hero.passives.push({ id, level: 2 });
      w.hero.items.push(...ITEM_IDS.filter((id) => !w.hero.items.includes(id)));
      for (let i = 0; i < 120 * 60 && w.phase !== 'over'; i++) w.step(DT, botStep(w));
      expect(Number.isFinite(w.hero.hp + w.hero.x + w.hero.damage + w.stats.dealt)).toBe(true);
      expect(w.stats.kills).toBeGreaterThan(20);
    }
  });

  it('детерминирована: один seed — один результат', () => {
    const a = run(7, 90).w;
    const b = run(7, 90).w;
    expect(a.stats.kills).toBe(b.stats.kills);
    expect(a.hero.hp).toBe(b.hero.hp);
  });

  it('«Гвозди Мясника» ускоряют атаку при низком здоровье', () => {
    const w = new World(1, 'kharn');
    w.recalc();
    const full = w.attackInterval();
    w.hero.hp = w.hero.maxHp * 0.1;
    w.recalc();
    expect(w.attackInterval()).toBeCloseTo(full / 2, 5);
  });

  it('«Красное безумие» не даёт умереть', () => {
    const w = new World(1, 'kharn');
    w.choosePassive(w.passiveOffer[0]);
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

  it('виды урона режутся по-разному', () => {
    const w = new World(1, 'ahriman');
    w.choosePassive(w.passiveOffer[0]);
    w.hero.passives.length = 0;
    w.recalc();
    const e = w.spawnEnemy('terminator', w.hero.x + 300, w.hero.y);
    e.hp = e.maxHp = 1e6;
    const phys = w.damageEnemy(e, 100, 'phys', 'dot');
    const warp = w.damageEnemy(e, 100, 'warp', 'dot');
    const pure = w.damageEnemy(e, 100, 'pure', 'dot');
    expect(pure).toBeCloseTo(100, 5);
    expect(warp).toBeCloseTo(70, 5);
    expect(phys).toBeLessThan(60);
  });

  it('лагерь: покупка, продажа и выход в бой', () => {
    const w = new World(2, 'loken');
    w.choosePassive(w.passiveOffer[0]);
    for (let i = 0; i < 200 * 60 && w.phase !== 'camp' && w.phase !== 'over'; i++) {
      w.hero.hp = w.hero.maxHp;
      w.step(DT, botStep(w));
    }
    expect(w.phase).toBe('camp');
    expect(w.hero.gold).toBeGreaterThanOrEqual(150);
    const gold = w.hero.gold;
    expect(w.buyItem(0)).toBe(true);
    expect(w.hero.items.length).toBe(1);
    expect(w.hero.gold).toBeLessThan(gold);
    expect(w.sellItem(0)).toBe(true);
    expect(w.hero.items.length).toBe(0);
    w.leaveCamp();
    expect(w.phase).toBe('break');
  });

  it('стрелок бьёт залпом по нескольким врагам', () => {
    const w = new World(3, 'ahriman');
    w.choosePassive(w.passiveOffer[0]);
    w.hero.passives.length = 0;
    w.recalc();
    for (let i = 0; i < 4; i++) w.spawnEnemy('terminator', w.hero.x + 260, w.hero.y - 150 + i * 100);
    let shots = 0;
    w.events.on('heroShot', () => shots++);
    let volleys = 0;
    w.events.on('heroAttack', () => volleys++);
    for (let i = 0; i < 4 * 60 && volleys === 0; i++) w.step(DT, { mx: 0, my: 0 });
    expect(volleys).toBe(1);
    expect(shots).toBe(3);
  });

  it('Люций: стойка режет урон и отвечает ударом, бой не ломается', () => {
    const w = new World(4, 'kharn');
    w.choosePassive(w.passiveOffer[0]);
    const e = w.spawnEnemy('lucius', w.hero.x + 200, w.hero.y);
    e.hp = e.maxHp = 1e6;
    const open = w.damageEnemy(e, 100, 'pure', 'attack');
    e.guardUntil = w.time + 1;
    const guarded = w.damageEnemy(e, 100, 'pure', 'attack');
    expect(guarded).toBeLessThan(open * 0.5);
    expect(e.guardUntil).toBeLessThan(w.time);
    expect(e.state).toBe('windup');
    for (let i = 0; i < 40 * 60 && w.phase !== 'over'; i++) {
      w.hero.hp = w.hero.maxHp;
      w.step(DT, botStep(w, 4));
    }
    expect(Number.isFinite(e.x + e.y + w.hero.x + w.hero.y)).toBe(true);
  });
});
