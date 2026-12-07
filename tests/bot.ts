import type { World, MoveInput } from '../src/sim/World';
import { dist2 } from '../src/core/math';

/** Простой бот: стоит и бьёт, уходит из красных зон, жмёт способности по ситуации. */
export function botStep(w: World): MoveInput {
  const h = w.hero;
  for (const slot of ['r', 'q', 'w', 'e'] as const) while (w.canLevel(slot)) w.levelAbility(slot);
  if (w.pendingTalent) w.chooseTalent(w.pendingTalent[0].id);

  let near = 0;
  let mid = 0;
  for (const e of w.enemies) {
    if (e.dead) continue;
    const d2 = dist2(e.x, e.y, h.x, h.y);
    if (d2 < 170 * 170) near++;
    if (d2 < 320 * 320) mid++;
  }
  const hpFrac = h.hp / h.maxHp;
  if (hpFrac < 0.45) w.cast('r');
  if (near >= 3 || (near >= 1 && hpFrac < 0.7)) w.cast('q');
  if (mid >= 6 || hpFrac < 0.4) w.cast('e');

  for (const t of w.teles) {
    // Линия рывка сама урона не несёт, но по ней сейчас пролетит враг.
    const dangerous = t.dmg > 0 || (t.shape === 'line' && t.half > 10);
    if (!dangerous || !w.heroInside(t)) continue;
    let dx = h.x - t.x;
    let dy = h.y - t.y;
    if (t.shape !== 'circle') {
      // Из конуса и линии выходим вбок.
      const side = -dx * Math.sin(t.angle) + dy * Math.cos(t.angle) >= 0 ? 1 : -1;
      dx = -Math.sin(t.angle) * side;
      dy = Math.cos(t.angle) * side;
    }
    const d = Math.hypot(dx, dy) || 1;
    return { mx: dx / d, my: dy / d };
  }

  const target = w.nearestEnemy(h.x, h.y, 5000);
  if (!target) return { mx: 0, my: 0 };
  const dx = target.x - h.x;
  const dy = target.y - h.y;
  const d = Math.hypot(dx, dy) || 1;
  if (d - target.r <= h.def.attackRange - 15) return { mx: 0, my: 0 };
  if (d > 260) w.cast('w');
  return { mx: dx / d, my: dy / d };
}
