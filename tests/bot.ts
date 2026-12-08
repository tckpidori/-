import type { World, MoveInput } from '../src/sim/World';
import { dist2 } from '../src/core/math';
import { ITEMS } from '../src/data/items';

/** Простой бот: бьёт, уходит из красных зон, жмёт способности по ситуации, закупается в лагере. */
export function botStep(w: World, pick = 0): MoveInput {
  const h = w.hero;
  if (w.phase === 'setup') {
    w.choosePassive(w.passiveOffer[pick % w.passiveOffer.length]);
    return { mx: 0, my: 0 };
  }
  if (w.phase === 'camp' && w.camp) {
    w.campHeal();
    const order = w.camp.arsenal.map((id, i) => ({ id, i })).filter((o) => o.id).sort((a, b) => ITEMS[a.id!].price - ITEMS[b.id!].price);
    for (const o of order.slice(0, 2)) w.buyItem(o.i);
    for (let i = 0; i < (w.camp.upgrades?.length ?? 0); i++) w.buyPassive(i);
    for (const o of order) w.buyItem(o.i);
    if (w.camp.trader && !w.camp.trader.taken) w.takePact(pick % w.camp.trader.offers.length);
    w.leaveCamp();
    return { mx: 0, my: 0 };
  }
  for (const slot of ['r', 'q', 'w', 'e'] as const) while (w.canLevel(slot)) w.levelAbility(slot);
  if (w.pendingTalent) w.chooseTalent(w.pendingTalent[0].id);

  let near = 0;
  let mid = 0;
  let cx = 0;
  let cy = 0;
  for (const e of w.enemies) {
    if (e.dead) continue;
    const d2 = dist2(e.x, e.y, h.x, h.y);
    if (d2 < 170 * 170) {
      near++;
      cx += e.x - h.x;
      cy += e.y - h.y;
    }
    if (d2 < 340 * 340) mid++;
  }
  const hpFrac = h.hp / h.maxHp;
  const target = w.nearestEnemy(h.x, h.y, 5000);
  const dist = target ? Math.hypot(target.x - h.x, target.y - h.y) : 9999;

  switch (h.def.id) {
    case 'kharn':
      if (hpFrac < 0.45) w.cast('r');
      if (near >= 3 || (near >= 1 && hpFrac < 0.7)) w.cast('q');
      if (mid >= 6 || hpFrac < 0.4) w.cast('e');
      break;
    case 'loken':
      if (mid >= 6 || hpFrac < 0.5) w.cast('r');
      if (near >= 2) w.cast('w');
      if (near >= 2 && hpFrac < 0.85) w.cast('e');
      if (target && dist < 380 && (near >= 2 || dist > 160)) w.cast('q');
      break;
    case 'tarvitz':
      if (mid >= 5 || hpFrac < 0.45) w.cast('r');
      if (near >= 2) w.cast('e');
      if (near >= 1 && hpFrac < 0.9) w.cast('w');
      if (target && dist < 280) w.cast('q');
      break;
    case 'abaddon':
      if (mid >= 3 || hpFrac < 0.7) w.cast('e');
      if (near >= 2) w.cast('q');
      if (target && dist < 480 && (target.def.elite || mid >= 6)) w.cast('r');
      if (target && dist > 220 && dist < 560) w.cast('w');
      break;
    case 'regulus':
      if (mid >= 5 || hpFrac < 0.6) w.cast('r');
      if (target && dist < 700) w.cast('q');
      if (target && dist < 520) w.cast('w');
      if (near >= 2) w.cast('e');
      break;
    default:
      if (mid >= 7 || hpFrac < 0.4) w.cast('r');
      if (mid >= 4) w.cast('e');
      if (near >= 2) w.cast('w');
      if (target && dist < 640) w.cast('q');
      break;
  }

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

  if (!target) return { mx: 0, my: 0 };
  const dx = target.x - h.x;
  const dy = target.y - h.y;
  const d = dist || 1;
  const runGun = w.passive('run_gun') > 0;
  if (h.def.shotSpeed) {
    // Стрелок держит дистанцию: отходит, когда враг подошёл вплотную.
    if (near >= 1) {
      // Уходим от кучи врагов, но не в угол: чем ближе стена, тем сильнее тянет к центру.
      const cd = Math.hypot(cx, cy) || 1;
      const ox = 1700 - h.x;
      const oy = 1100 - h.y;
      const edge = Math.max(Math.abs(ox) / 1700, Math.abs(oy) / 1100);
      const pull = Math.max(0, edge - 0.45) * 5;
      const od = Math.hypot(ox, oy) || 1;
      let fx = -cx / cd + (ox / od) * pull;
      let fy = -cy / cd + (oy / od) * pull;
      const fd = Math.hypot(fx, fy) || 1;
      fx /= fd;
      fy /= fd;
      return { mx: fx, my: fy };
    }
    if (d - target.r <= h.def.attackRange - 40) return runGun ? { mx: -dy / d, my: dx / d } : { mx: 0, my: 0 };
    return { mx: dx / d, my: dy / d };
  }
  if (d - target.r <= h.def.attackRange - 15) return runGun ? { mx: -dy / d, my: dx / d } : { mx: 0, my: 0 };
  if (d > 260 && h.def.id === 'kharn') w.cast('w');
  return { mx: dx / d, my: dy / d };
}
