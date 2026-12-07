import { it } from 'vitest';
import { World } from '../src/sim/World';
import { PASSIVES } from '../src/data/passives';
import type { HeroId } from '../src/data/heroes';
import { botStep } from './bot';

/** Прогон для настройки баланса: VITE_TUNE=1 npx vitest run tests/tune.test.ts --reporter=verbose */
const DT = 1 / 60;
it.skipIf(!import.meta.env.VITE_TUNE)('баланс: сводка по героям и пассивкам', () => {
  for (const hero of ['kharn', 'loken', 'tarvitz', 'ahriman'] as HeroId[]) {
    for (const seed of [1, 2, 3]) {
      const w = new World(seed, hero);
      const first = PASSIVES[w.passiveOffer[seed % 3]].name;
      const rounds: string[] = [];
      let minHp = 1;
      w.events.on('round', ({ index }) => {
        rounds.push(`R${index + 1}@${w.time.toFixed(0)}s L${w.hero.level} min${Math.round(minHp * 100)}%`);
        minHp = 1;
      });
      for (let i = 0; i < 720 * 60 && w.phase !== 'over'; i++) {
        w.step(DT, botStep(w, seed));
        minHp = Math.min(minHp, w.hero.hp / w.hero.maxHp);
      }
      const t = w.stats.byType;
      console.log(
        `${hero} seed${seed} [${first}]: ${w.time.toFixed(0)}s ${w.hero.dead ? 'DEAD' : 'alive'} L${w.hero.level} kills ${w.stats.kills} ` +
          `dmg phys ${Math.round(t.phys / 1000)}k warp ${Math.round(t.warp / 1000)}k pure ${Math.round(t.pure / 1000)}k ` +
          `items ${w.hero.items.length} passives ${w.hero.passives.map((p) => PASSIVES[p.id].name + (p.level > 1 ? ' II' : '')).join(', ')} | ${rounds.join(' · ')}`,
      );
    }
  }
}, 240000);
