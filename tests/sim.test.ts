import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/World';
import type { HeroId } from '../src/data/heroes';
import { PASSIVE_IDS } from '../src/data/passives';
import { ITEMS, ITEM_IDS } from '../src/data/items';
import { PASSIVES } from '../src/data/passives';
import { PACT_IDS } from '../src/data/pacts';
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
    for (const hero of ['kharn', 'loken', 'tarvitz', 'ahriman', 'abaddon', 'regulus'] as HeroId[]) {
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
  }, 60000);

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
    // Берём то, на что хватает золота: порядок товаров случайный.
    const pick = w.camp!.arsenal.findIndex((id) => id !== null && w.itemPrice(id) <= gold);
    expect(pick).toBeGreaterThanOrEqual(0);
    expect(w.buyItem(pick)).toBe(true);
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

  it('Арсенал и пассивки предлагают только то, что подходит герою', () => {
    const cases: Array<[HeroId, string[]]> = [
      ['kharn', ['melee']],
      ['tarvitz', ['melee']],
      ['loken', ['melee']],
      ['regulus', ['ranged']],
      ['ahriman', ['ranged', 'caster']],
    ];
    for (const [hero, classes] of cases) {
      const w = new World(5, hero);
      expect([...w.classes].sort()).toEqual([...classes].sort());
      const fits = (f?: string[]) => !f || f.some((c) => classes.includes(c));
      for (let i = 0; i < 60; i++) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const offer = (w as any).rollArsenal() as string[];
        expect(offer.length).toBe(5);
        for (const id of offer) expect(fits(ITEMS[id as keyof typeof ITEMS].for), `${hero}: ${id}`).toBe(true);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const pass = (w as any).rollPassives(3) as string[];
        for (const id of pass) expect(fits(PASSIVES[id as keyof typeof PASSIVES].for), `${hero}: ${id}`).toBe(true);
      }
    }
    // Мечнику никогда не предложат прицел, стрелку — эвисцератор.
    const k = new World(9, 'kharn');
    const l = new World(9, 'regulus');
    for (let i = 0; i < 60; i++) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect((k as any).rollArsenal()).not.toContain('scope');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect((l as any).rollArsenal()).not.toContain('eviscerator');
    }
  });

  it('«Серп Хемоса» бьёт широкой дугой перед собой, а не за спиной', () => {
    const w = new World(6, 'tarvitz');
    w.choosePassive(w.passiveOffer[0]);
    w.hero.points = 1;
    expect(w.levelAbility('w')).toBe(true);
    const h = w.hero;
    const front = w.spawnEnemy('terminator', h.x + 180, h.y + 60);
    const back = w.spawnEnemy('terminator', h.x - 180, h.y);
    front.hp = front.maxHp = back.hp = back.maxHp = 1e5;
    expect(w.cast('w', { dx: 1, dy: 0, power: 1 })).toBe(true);
    expect(front.hp).toBeLessThan(1e5);
    expect(back.hp).toBe(1e5);
    expect(front.stunUntil).toBeGreaterThan(w.time);
  });

  it('предметы: пустотный щит гасит удар, тессеракт сбрасывает способности', () => {
    const w = new World(7, 'kharn');
    w.choosePassive(w.passiveOffer[0]);
    w.hero.items.push('void_shield');
    w.recalc();
    const hp = w.hero.hp;
    w.damageHero(200, 'phys', w.hero.x + 50, w.hero.y);
    expect(w.hero.hp).toBe(hp);
    w.damageHero(200, 'phys', w.hero.x + 50, w.hero.y);
    expect(w.hero.hp).toBeLessThan(hp);

    const t = new World(8, 'kharn');
    t.choosePassive(t.passiveOffer[0]);
    t.hero.items.push('tesseract');
    t.recalc();
    t.hero.level = 6;
    t.hero.points = 2;
    t.levelAbility('q');
    t.levelAbility('r');
    t.spawnEnemy('cultist', t.hero.x + 60, t.hero.y);
    expect(t.cast('q')).toBe(true);
    expect(t.hero.abilities.q.cd).toBeGreaterThan(0);
    expect(t.cast('r')).toBe(true);
    expect(t.hero.abilities.q.cd).toBe(0);
  });
});

describe('по мотивам «Балагана безумия»', () => {
  /** Ставим мир в бой без ожидания: пассивка выбрана, первый раунд идёт. */
  function fight(hero: HeroId, seed = 5): World {
    const w = new World(seed, hero);
    w.choosePassive(w.passiveOffer[0]);
    while (w.phase !== 'fight') w.step(DT, { mx: 0, my: 0 });
    return w;
  }

  it('отродье варпа делится: большое → два средних → по два малых', () => {
    const w = fight('loken');
    const h = w.hero;
    const big = w.spawnEnemy('horror', h.x + 400, h.y);
    w.damageEnemy(big, 99999, 'pure');
    const mids = w.enemies.filter((e) => !e.dead && e.kind === 'horror_mid');
    expect(mids.length).toBe(2);
    for (const m of mids) w.damageEnemy(m, 99999, 'pure');
    expect(w.countKind('horror_small')).toBe(4);
  });

  it('смертник взрывается рядом с героем и ранит своих', () => {
    const w = fight('loken');
    const h = w.hero;
    for (const e of w.enemies) e.dead = true;
    const bomber = w.spawnEnemy('bomber', h.x + 70, h.y);
    const buddy = w.spawnEnemy('terminator', h.x + 130, h.y);
    const hp0 = h.hp;
    const buddyHp = buddy.hp;
    for (let i = 0; i < 90; i++) w.step(DT, { mx: 0, my: 0 });
    expect(bomber.dead).toBe(true);
    expect(buddy.hp).toBeLessThan(buddyHp);
    expect(h.hp).toBeLessThan(hp0);
  });

  it('апостол ускоряет соседей', () => {
    const w = fight('loken');
    const h = w.hero;
    const ap = w.spawnEnemy('apostle', h.x + 900, h.y);
    const c = w.spawnEnemy('cultist', h.x + 950, h.y + 40);
    for (let i = 0; i < 40; i++) w.step(DT, { mx: 0, my: 0 });
    expect(ap.dead).toBe(false);
    expect(c.hasteUntil).toBeGreaterThan(w.time);
  });

  it('капитан Альфа-Легиона зовёт двойников, а пока они живы — почти неуязвим', () => {
    const w = fight('tarvitz');
    const cap = w.spawnEnemy('alpharius', w.hero.x + 300, w.hero.y);
    w.captain = cap;
    w.damageEnemy(cap, cap.maxHp * 0.4, 'pure');
    w.step(DT, { mx: 0, my: 0 });
    expect(w.countKind('decoy')).toBe(2);
    const before = cap.hp;
    w.damageEnemy(cap, 100, 'pure');
    expect(before - cap.hp).toBeCloseTo(40, 0);
    for (const e of w.enemies) if (e.kind === 'decoy') w.damageEnemy(e, 99999, 'pure');
    const mid = cap.hp;
    w.damageEnemy(cap, 100, 'pure');
    expect(mid - cap.hp).toBeCloseTo(100, 0);
  });

  it('сделки торговца: выгода и цена действуют, взять можно одну', () => {
    const w = fight('kharn');
    const base = { hp: w.hero.maxHp };
    for (const id of PACT_IDS) {
      if (id === 'glass') {
        w.hero.pacts.push(id);
        w.recalc();
        expect(w.hero.maxHp).toBeLessThan(base.hp);
        expect(w.hero.dmgMult).toBeGreaterThan(1.2);
      }
    }
    // В лагере: одна сделка, вторая не проходит.
    (w as unknown as { phase: string }).phase = 'camp';
    w.camp = { arsenal: [], rerollPrice: 0, apothecary: null, upgrades: null, reward: 0, next: w.currentRound!, rewards: [],
      trader: { offers: ['writ', 'stims', 'dice'], taken: false } };
    const lives = w.hero.lives;
    expect(w.takePact(0)).toBe(true);
    expect(w.hero.lives).toBe(lives + 1);
    expect(w.takePact(1)).toBe(false);
  });

  it('Абаддон и Регул играются: способности бьют, постройки и терминаторы появляются', () => {
    for (const hero of ['abaddon', 'regulus'] as HeroId[]) {
      const w = fight(hero);
      const h = w.hero;
      h.points = 20;
      h.level = 12;
      for (const s of ['q', 'w', 'e', 'r'] as const) while (w.canLevel(s)) w.levelAbility(s);
      for (let i = 0; i < 6; i++) w.spawnEnemy('cultist', h.x + 90 + i * 12, h.y + (i % 2) * 30);
      const dealt = w.stats.dealt;
      for (const s of ['q', 'w', 'e', 'r'] as const) {
        expect(w.cast(s)).toBe(true);
        for (let i = 0; i < 40; i++) w.step(DT, { mx: 0, my: 0 });
      }
      expect(w.stats.dealt).toBeGreaterThan(dealt);
      const kinds = new Set(w.allies.filter((a) => !a.dead).map((a) => a.kind));
      if (hero === 'abaddon') expect(kinds.has('justaerin')).toBe(true);
      else {
        expect(kinds.has('tarantul')).toBe(true);
        expect(kinds.has('castellax')).toBe(true);
      }
    }
  });
});

describe('атака на ходу', () => {
  const run = (hero: 'kharn' | 'ahriman', mx: number): number => {
    const w = new World(5, hero);
    w.choosePassive(w.passiveOffer[0]);
    w.hero.passives.length = 0;
    w.recalc();
    let attacks = 0;
    w.events.on('heroAttack', () => attacks++);
    for (let i = 0; i < 180; i++) {
      // Враг всё время рядом и впереди: герой бежит, цель держится в досягаемости.
      if (w.enemies.filter((e) => !e.dead).length === 0) {
        const e = w.spawnEnemy('terminator', w.hero.x + 60, w.hero.y);
        e.hp = e.maxHp = 1e6;
      }
      for (const e of w.enemies) {
        e.x = w.hero.x + 60;
        e.y = w.hero.y;
      }
      w.hero.hp = w.hero.maxHp;
      w.step(DT, { mx, my: 0 });
    }
    return attacks;
  };

  it('боец ближнего боя бьёт и на бегу, и стоя', () => {
    expect(run('kharn', 1)).toBeGreaterThan(1);
    expect(run('kharn', 0)).toBeGreaterThan(1);
  });

  it('стрелок на бегу не стреляет, стоя — стреляет', () => {
    expect(run('ahriman', 1)).toBe(0);
    expect(run('ahriman', 0)).toBeGreaterThan(1);
  });
});
