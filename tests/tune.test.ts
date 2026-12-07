import { it } from 'vitest';
import { World } from '../src/sim/World';
import { botStep } from './bot';

/** Прогон для настройки баланса: VITE_TUNE=1 npx vitest run tests/tune.test.ts --reporter=verbose */
const DT = 1 / 60;
it.skipIf(!import.meta.env.VITE_TUNE)('баланс: сводка по раундам', () => {
for (const lazy of [false, true]) {
  for (const seed of [1, 2, 3]) {
    const w = new World(seed);
    const rounds: string[] = [];
    let minHp = 1;
    let sumHp = 0;
    let n = 0;
    let xp = 0;
    w.events.on('pickup', (p) => (xp += p.xp));
    w.events.on('round', ({ index }) => {
      rounds.push(`R${index + 1}@${w.time.toFixed(0)}s L${w.hero.level} min${Math.round(minHp * 100)}% avg${Math.round((sumHp / Math.max(1, n)) * 100)}% xp${xp}`);
      minHp = 1; sumHp = 0; n = 0;
    });
    for (let i = 0; i < 600 * 60 && w.phase !== 'over'; i++) {
      let input = botStep(w);
      if (lazy) {
        // Ленивый игрок: не уходит из зон, просто идёт к врагу и бьёт.
        const t = w.nearestEnemy(w.hero.x, w.hero.y, 5000);
        if (t) {
          const dx = t.x - w.hero.x, dy = t.y - w.hero.y, d = Math.hypot(dx, dy) || 1;
          input = d - t.r <= w.hero.def.attackRange - 15 ? { mx: 0, my: 0 } : { mx: dx / d, my: dy / d };
        }
      }
      w.step(DT, input);
      const f = w.hero.hp / w.hero.maxHp;
      minHp = Math.min(minHp, f); sumHp += f; n++;
    }
    console.log(`${lazy ? 'lazy' : 'good'} seed${seed}: ${w.time.toFixed(0)}s ${w.hero.dead ? 'DEAD' : 'alive'} L${w.hero.level} kills ${w.stats.kills} taken ${Math.round(w.stats.taken)} healed ${Math.round(w.stats.healed)} | ${rounds.join(' · ')} | last min${Math.round(minHp * 100)}% avg${Math.round((sumHp / Math.max(1, n)) * 100)}%`);
  }
}
}, 120000);
