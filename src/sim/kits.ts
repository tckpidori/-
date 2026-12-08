import { TAU, angleDiff, clamp } from '../core/math';
import type { HeroId } from '../data/heroes';
import type { Aim, Enemy, Kit, World } from './World';

/**
 * Способности героев. Каждый набор — отдельный объект с числами рядом,
 * чтобы баланс героя читался в одном месте.
 * power < 1 — это повтор способности («Эхо варпа», заряды Аримана): урон слабее,
 * а перемещения героя заменяются ударом на месте.
 */

const lv = <T>(arr: readonly T[], lvl: number): T => arr[clamp(lvl, 1, arr.length) - 1];

function aimAngle(w: World, aim: Aim | undefined, reach: number): number {
  const a = w.aimDir(aim, reach);
  return Math.atan2(a.dy, a.dx);
}

// ───────────────────────── Кхарн ─────────────────────────

const K = {
  q: { mult: [1.8, 2.2, 2.6, 3.0], radius: 165, heal: 0.15 },
  w: { mult: [1.2, 1.6, 2.0, 2.4], range: 500, radius: 155, slow: 0.4, slowTime: 2, airTime: 0.42 },
  e: { fear: [1.5, 1.8, 2.1, 2.4], bonus: [0.4, 0.5, 0.6, 0.7], radius: 400 },
  r: { time: [10, 12, 14], perStep: [0.1, 0.12, 0.14], heal: [0.08, 0.1, 0.12] },
  nails: { maxBonus: 1, fullAt: 0.1, healPenalty: 0.25 },
  pool: { radius: 170, time: 5, slow: 0.5, dps: 18 },
} as const;

function nails(w: World): number {
  const h = w.hero;
  return clamp((1 - h.hp / h.maxHp) / (1 - K.nails.fullAt), 0, 1) * K.nails.maxBonus;
}

function kharnLand(w: World, lvl: number, power: number): void {
  const h = w.hero;
  for (const e of w.enemiesIn(h.x, h.y, K.w.radius)) {
    w.damageEnemy(e, h.damage * lv(K.w.mult, lvl) * power, 'phys');
    w.slow(e, K.w.slow, K.w.slowTime);
    w.push(e, h.x, h.y, 160);
  }
  if (h.talents.has('w_pool')) w.addZone('pool', h.x, h.y, K.pool.radius, K.pool.time, K.pool.dps, K.pool.slow);
  if (w.relic('kharn_skull')) h.v.skullUntil = w.time + 3;
  w.fx({ kind: 'land', x: h.x, y: h.y, r: K.w.radius });
}

const kharn: Kit = {
  label: (w) => `Гвозди +${Math.round(nails(w) * 100)}%`,
  stats(w, m) {
    m.haste += nails(w);
    m.heal *= 1 - K.nails.healPenalty;
    if (w.on('skullUntil')) m.haste += 0.4;
    if (w.raging && w.relic('kharn_frenzy')) m.speed *= 1.2;
  },
  canCast: (w, slot) => !(slot === 'r' && w.raging),
  cast(w, slot, lvl, aim, power) {
    const h = w.hero;
    if (slot === 'q') {
      const crit = w.rng.chance(h.critChance);
      const gore = w.relic('kharn_gorechild');
      const radius = K.q.radius * (gore ? 1.35 : 1);
      let dealt = 0;
      for (const e of w.enemiesIn(h.x, h.y, radius)) {
        const low = gore && e.hp < e.maxHp * 0.5 ? 1.5 : 1;
        dealt += w.damageEnemy(e, h.damage * lv(K.q.mult, lvl) * power * low, 'phys', 'ability', crit);
        w.push(e, h.x, h.y, 120);
      }
      const heal = w.healHero(dealt * K.q.heal * (h.talents.has('q_heal') ? 2 : 1));
      if (heal > 0) w.events.emit('heal', { amount: heal });
      w.fx({ kind: 'spin', x: h.x, y: h.y, r: radius });
    } else if (slot === 'w') {
      if (power < 1) {
        kharnLand(w, lvl, power);
        return;
      }
      const a = w.aimDir(aim, K.w.range + (w.relic('kharn_skull') ? 150 : 0));
      w.launch('leap', slot, h.x + a.dx * a.d, h.y + a.dy * a.d, K.w.airTime, lvl, power);
    } else if (slot === 'e') {
      for (const e of w.enemiesIn(h.x, h.y, K.e.radius)) w.fear(e, lv(K.e.fear, lvl) * power);
      w.fx({ kind: 'roar', x: h.x, y: h.y, r: K.e.radius });
    } else if (power >= 1) {
      h.v.rageLvl = lvl;
      h.v.rageUntil = w.time + lv(K.r.time, lvl);
      h.v.frenzyExt = 0;
      h.v.rageStart = h.v.dealtAcc ?? 0;
    }
  },
  leapEnd: (w, leap) => kharnLand(w, leap.level, leap.power),
  dmgMult(w, e) {
    const h = w.hero;
    let mult = 1;
    if (w.raging) {
      const steps = Math.floor((1 - h.hp / h.maxHp) * 10 + 1e-6);
      mult += steps * lv(K.r.perStep, h.v.rageLvl ?? 1);
    }
    if (w.time < e.fearUntil && h.abilities.e.level > 0) mult += lv(K.e.bonus, h.abilities.e.level);
    return mult;
  },
  lethal: (w) => w.raging,
  kill(w) {
    const h = w.hero;
    if (!w.raging || !w.relic('kharn_frenzy') || (h.v.frenzyExt ?? 0) >= 5) return;
    h.v.rageUntil += 0.3;
    h.v.frenzyExt = (h.v.frenzyExt ?? 0) + 0.3;
  },
  step(w) {
    const h = w.hero;
    if ((h.v.rageUntil ?? -1) > 0 && w.time >= h.v.rageUntil) {
      const dealt = (h.v.dealtAcc ?? 0) - (h.v.rageStart ?? 0);
      const healed = w.healHero(dealt * lv(K.r.heal, h.v.rageLvl ?? 1));
      h.v.rageUntil = -1;
      w.events.emit('rageEnd', { healed });
    }
  },
};

// ───────────────────────── Локен ─────────────────────────

const L = {
  wolf: { radius: 300, max: 15, dmg: 0.02, armor: 1 },
  q: { mult: [1.5, 1.9, 2.3, 2.7], range: 400, time: 0.2 },
  w: { shred: [6, 8, 10, 12], haste: [0.3, 0.4, 0.5, 0.6], radius: 350, time: 6 },
  e: { mult: [1.0, 1.3, 1.6, 1.9], time: 3, armor: 0.5 },
  r: { scale: [0.5, 0.65, 0.8], time: 15 },
} as const;

const loken: Kit = {
  label: (w) => `Волк ×${w.hero.v.pack ?? 0}`,
  stats(w, m) {
    const h = w.hero;
    const n = Math.min(L.wolf.max, w.enemiesIn(h.x, h.y, L.wolf.radius).length);
    h.v.pack = n;
    m.dmgMult *= 1 + n * L.wolf.dmg;
    m.armor += n * L.wolf.armor;
    if (w.on('howlUntil')) m.haste += h.v.howlAmt ?? 0;
    if (w.on('stanceUntil')) m.armorMult *= 1 + L.e.armor;
  },
  cast(w, slot, lvl, aim, power) {
    const h = w.hero;
    if (slot === 'q') {
      if (power < 1) {
        for (const e of w.enemiesIn(h.x, h.y, 150)) w.damageEnemy(e, h.damage * lv(L.q.mult, lvl) * power, 'phys');
        w.fx({ kind: 'spin', x: h.x, y: h.y, r: 150 });
        return;
      }
      const a = w.aimDir(aim, L.q.range);
      const d = aim ? L.q.range : Math.max(a.d + 90, 240);
      const sx = h.x;
      const sy = h.y;
      w.launch('dash', slot, h.x + a.dx * Math.min(d, L.q.range), h.y + a.dy * Math.min(d, L.q.range), L.q.time, lvl, power);
      w.fx({ kind: 'dash', x: sx, y: sy, x2: h.leap!.tx, y2: h.leap!.ty });
    } else if (slot === 'w') {
      const horn = w.relic('loken_howl');
      const time = L.w.time + (horn ? 3 : 0);
      for (const e of w.enemiesIn(h.x, h.y, L.w.radius)) {
        e.shredAmt = lv(L.w.shred, lvl) * power;
        e.shredUntil = w.time + time;
        if (h.talents.has('loken_howl')) w.fear(e, 1);
      }
      h.v.howlAmt = lv(L.w.haste, lvl) * power;
      h.v.howlUntil = w.time + time;
      if (horn) {
        const healed = w.healHero(h.maxHp * 0.1 * power);
        if (healed > 0) w.events.emit('heal', { amount: healed });
      }
      w.fx({ kind: 'howl', x: h.x, y: h.y, r: L.w.radius });
    } else if (slot === 'e') {
      h.v.stanceUntil = w.time + L.e.time * power;
      h.v.stanceMult = lv(L.e.mult, lvl);
    } else {
      const oath = w.relic('loken_oath');
      const n = (power < 1 ? 1 : 2) + (oath ? 1 : 0);
      for (let i = 0; i < n; i++) {
        const ang = h.facing + [1.6, -1.6, Math.PI][i];
        const g = w.addAlly('ghost', h.x + Math.cos(ang) * 70, h.y + Math.sin(ang) * 70, (L.r.time + (oath ? 5 : 0)) * power, lv(L.r.scale, lvl));
        w.fx({ kind: 'summon', x: g.x, y: g.y, r: 60 });
      }
    }
  },
  leapHit(w, e, leap) {
    w.damageEnemy(e, w.hero.damage * lv(L.q.mult, leap.level), 'phys');
    w.push(e, w.hero.x, w.hero.y, 110);
    if (e.dead && w.relic('loken_fang')) w.hero.v.fangReset = 1;
  },
  leapEnd(w) {
    const h = w.hero;
    h.v.nextCrit = 1;
    if (h.v.fangReset) {
      h.v.fangReset = 0;
      h.abilities.q.cd = 0;
      w.fx({ kind: 'refresh', x: h.x, y: h.y, r: 80 });
    }
  },
  hurt(w, fromX, fromY) {
    const h = w.hero;
    if (!w.on('stanceUntil')) return;
    const e = w.attackerAt(fromX, fromY);
    if (!e) return;
    w.fx({ kind: 'counter', x: h.x, y: h.y, x2: e.x, y2: e.y });
    w.damageEnemy(e, h.damage * (h.v.stanceMult ?? 1), 'phys');
    w.push(e, h.x, h.y, 140);
  },
};

// ───────────────────────── Тарвиц ─────────────────────────

const T = {
  perf: { max: 20, crit: 0.02 },
  q: { mult: [1.3, 1.6, 1.9, 2.2], range: 300, time: 0.16 },
  w: { mult: [2.0, 2.5, 3.0, 3.5], range: 300, half: 1.05, stun: 0.6, push: 260, perf: 3 },
  e: { dmg: [0.3, 0.4, 0.5, 0.6], evasion: 0.25, radius: 260, time: 8 },
  r: { strikes: [8, 10, 12], mult: 1.5, radius: 600, gap: 0.11 },
} as const;

const tarvitz: Kit = {
  label: (w) => `Совершенство ${w.hero.v.perf ?? 0}`,
  stats(w, m) {
    const h = w.hero;
    m.crit += (h.v.perf ?? 0) * T.perf.crit;
    if (w.on('bannerUntil')) {
      const dx = h.x - (h.v.bannerX ?? 0);
      const dy = h.y - (h.v.bannerY ?? 0);
      if (dx * dx + dy * dy <= T.e.radius * T.e.radius) {
        m.dmgMult *= 1 + (h.v.bannerAmt ?? 0);
        m.evasion += T.e.evasion;
      }
    }
  },
  canCast: (w, slot) => !(slot === 'r' && (w.hero.v.phoenixLeft ?? 0) > 0),
  cast(w, slot, lvl, aim, power) {
    const h = w.hero;
    if (slot === 'q') {
      if (power < 1) {
        for (const e of w.enemiesIn(h.x, h.y, 140)) w.damageEnemy(e, h.damage * lv(T.q.mult, lvl) * power, 'phys', 'ability', true);
        w.fx({ kind: 'spin', x: h.x, y: h.y, r: 140 });
        return;
      }
      const a = w.aimDir(aim, T.q.range);
      const d = aim ? T.q.range : clamp(a.d + 80, 200, T.q.range);
      const sx = h.x;
      const sy = h.y;
      w.launch('dash', slot, h.x + a.dx * d, h.y + a.dy * d, T.q.time, lvl, power);
      w.fx({ kind: 'dash', x: sx, y: sy, x2: h.leap!.tx, y2: h.leap!.ty });
    } else if (slot === 'w') {
      // Серп Хемоса: широкий взмах конусом, крит по шансу героя.
      const ang = aimAngle(w, aim, T.w.range);
      h.facing = ang;
      h.swingAngle = ang;
      const round = w.relic('tarvitz_crescent');
      let gained = 0;
      for (const e of w.enemiesIn(h.x, h.y, T.w.range)) {
        const close = Math.hypot(e.x - h.x, e.y - h.y) < h.r + e.r + 20;
        if (!round && !close && Math.abs(angleDiff(Math.atan2(e.y - h.y, e.x - h.x), ang)) > T.w.half) continue;
        const crit = w.rng.chance(h.critChance);
        w.damageEnemy(e, h.damage * lv(T.w.mult, lvl) * power, 'phys', 'ability', crit);
        w.push(e, h.x, h.y, T.w.push);
        w.stun(e, round ? 1.2 : T.w.stun);
        if (gained < T.w.perf) gained++;
      }
      h.v.perf = Math.min(T.perf.max, (h.v.perf ?? 0) + gained);
      w.fx({ kind: 'crescent', x: h.x, y: h.y, angle: ang, r: T.w.range });
      if (round) w.fx({ kind: 'whirl', x: h.x, y: h.y, r: T.w.range });
    } else if (slot === 'e') {
      h.v.bannerUntil = w.time + T.e.time * power;
      h.v.bannerX = h.x;
      h.v.bannerY = h.y;
      h.v.bannerAmt = lv(T.e.dmg, lvl);
      w.addZone('banner', h.x, h.y, T.e.radius, T.e.time * power, 0, 0);
      w.fx({ kind: 'banner', x: h.x, y: h.y, r: T.e.radius });
    } else {
      const n = Math.max(2, Math.round((lv(T.r.strikes, lvl) + (w.relic('tarvitz_phoenix') ? 4 : 0)) * power));
      h.v.phoenixLeft = n;
      h.v.phoenixT = 0;
      h.v.phoenixX = h.x;
      h.v.phoenixY = h.y;
      h.v.lockUntil = w.time + n * T.r.gap + 0.1;
      h.invulnUntil = Math.max(h.invulnUntil, w.time + n * T.r.gap + 0.35);
      h.swing = -1;
    }
  },
  leapHit(w, e, leap) {
    const h = w.hero;
    w.damageEnemy(e, h.damage * lv(T.q.mult, leap.level), 'phys', 'ability', true);
    if (h.talents.has('tarvitz_lunge')) w.healHero(h.maxHp * 0.02);
    if (w.relic('tarvitz_sabre')) h.abilities.q.cd = Math.max(0, h.abilities.q.cd - 1.5);
  },
  leapEnd(w, leap) {
    const h = w.hero;
    if (leap.hit.size > 0) h.v.perf = Math.min(T.perf.max, (h.v.perf ?? 0) + 1);
  },
  hurt(w) {
    const h = w.hero;
    h.v.perf = Math.floor((h.v.perf ?? 0) * (h.talents.has('tarvitz_keep') ? 0.75 : 0.5));
  },
  attackDone(w, hits) {
    const h = w.hero;
    if (hits > 0) h.v.perf = Math.min(T.perf.max, (h.v.perf ?? 0) + 1);
  },
  step(w, dt) {
    const h = w.hero;
    if (!((h.v.phoenixLeft ?? 0) > 0)) return;
    h.v.phoenixT -= dt;
    if (h.v.phoenixT > 0) return;
    h.v.phoenixT = T.r.gap;
    h.v.phoenixLeft--;
    // Каждый удар — по новому врагу, пока они есть.
    const pool = w.enemiesIn(h.v.phoenixX, h.v.phoenixY, T.r.radius);
    if (pool.length === 0) {
      h.v.phoenixLeft = 0;
      h.v.lockUntil = -1;
      return;
    }
    let target: Enemy = pool[0];
    let bestAt = Infinity;
    for (const e of pool) {
      const at = e.hitAt + w.rng.range(0, 0.05);
      if (at < bestAt) {
        bestAt = at;
        target = e;
      }
    }
    const ang = w.rng.range(0, TAU);
    const sx = h.x;
    const sy = h.y;
    const p = w.clampToArena(target.x + Math.cos(ang) * (target.r + h.r), target.y + Math.sin(ang) * (target.r + h.r), h.r);
    h.x = p.x;
    h.y = p.y;
    h.facing = Math.atan2(target.y - h.y, target.x - h.x);
    w.fx({ kind: 'blink', x: sx, y: sy, x2: target.x, y2: target.y });
    w.damageEnemy(target, h.damage * T.r.mult, 'phys', 'ability', true);
    if (w.relic('tarvitz_phoenix')) h.v.perf = Math.min(T.perf.max, (h.v.perf ?? 0) + 1);
  },
};

// ───────────────────────── Ариман ─────────────────────────

const A = {
  q: { dmg: [150, 210, 270, 330], len: 700, half: 46, burn: [20, 26, 32, 38], burnTime: 3 },
  w: { dmg: [60, 90, 120, 150], stun: [1, 1.2, 1.4, 1.6], range: 320, half: 0.7, push: 620 },
  e: { time: [4, 4.5, 5, 5.5], vuln: [0.15, 0.2, 0.25, 0.3], radius: 450 },
  r: { dmg: [400, 550, 700], radius: 500, time: 20, max: 6, scale: 0.45 },
} as const;


const ahriman: Kit = {
  kill(w, e) {
    // «Око Корвидов»: отмеченный враг взрывается.
    if (!w.relic('ahriman_eye') || w.time >= (e.corvid ?? -1)) return;
    e.corvid = -1;
    w.fx({ kind: 'rift', x: e.x, y: e.y, r: 120 });
    for (const o of w.enemiesIn(e.x, e.y, 120)) w.damageEnemy(o, 80, 'warp', 'item');
  },
  label: (w) => `Заряды ${w.hero.v.cults ?? 0}/${w.hero.talents.has('ahriman_cult') ? 2 : 3}`,
  afterCast(w, slot, lvl, aim) {
    const h = w.hero;
    const need = h.talents.has('ahriman_cult') ? 2 : 3;
    if ((h.v.cults ?? 0) >= need) {
      h.v.cults = 0;
      w.queueCast(0.35, slot, lvl, aim, 0.6);
    } else {
      h.v.cults = (h.v.cults ?? 0) + 1;
    }
  },
  cast(w, slot, lvl, aim, power) {
    const h = w.hero;
    if (slot === 'q') {
      const ang = aimAngle(w, aim, A.q.len);
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      h.facing = ang;
      const time = A.q.burnTime * (h.talents.has('ahriman_fire') ? 2 : 1);
      const flame = w.relic('ahriman_flame');
      const half = A.q.half * (flame ? 1.5 : 1);
      for (const e of w.enemies) {
        if (e.dead) continue;
        const dx = e.x - h.x;
        const dy = e.y - h.y;
        const along = dx * cos + dy * sin;
        if (along < -e.r || along > A.q.len + e.r || Math.abs(-dx * sin + dy * cos) > half + e.r) continue;
        w.damageEnemy(e, lv(A.q.dmg, lvl) * power, 'warp');
        w.burn(e, lv(A.q.burn, lvl) * power, time);
      }
      if (flame) {
        for (const k of [0.2, 0.5, 0.8]) {
          w.addZone('fire', h.x + cos * A.q.len * k, h.y + sin * A.q.len * k, 90, 3, lv(A.q.burn, lvl) * power, 0);
        }
      }
      w.fx({ kind: 'lane', x: h.x, y: h.y, angle: ang, r: A.q.len });
    } else if (slot === 'w') {
      const ang = aimAngle(w, aim, A.w.range);
      h.facing = ang;
      const hand = w.relic('ahriman_hand');
      // «Длань Раптора»: точка, куда стягиваются враги.
      const px = h.x + Math.cos(ang) * 170;
      const py = h.y + Math.sin(ang) * 170;
      for (const e of w.enemiesIn(h.x, h.y, A.w.range)) {
        const close = Math.hypot(e.x - h.x, e.y - h.y) < h.r + e.r + 20;
        if (!close && Math.abs(angleDiff(Math.atan2(e.y - h.y, e.x - h.x), ang)) > A.w.half) continue;
        w.damageEnemy(e, lv(A.w.dmg, lvl) * power, 'warp');
        if (hand) w.push(e, px, py, -Math.min(420, Math.hypot(e.x - px, e.y - py) * 2.4));
        else w.push(e, h.x, h.y, A.w.push);
        w.stun(e, (lv(A.w.stun, lvl) + (hand ? 0.5 : 0)) * power);
      }
      w.fx({ kind: 'cone', x: h.x, y: h.y, angle: ang, r: A.w.range });
    } else if (slot === 'e') {
      const eye = w.relic('ahriman_eye');
      const radius = A.e.radius * (eye ? 1.4 : 1);
      for (const e of w.enemiesIn(h.x, h.y, radius)) {
        e.dazeUntil = w.time + lv(A.e.time, lvl) * power;
        e.vulnUntil = e.dazeUntil;
        e.vulnAmt = lv(A.e.vuln, lvl);
        if (eye) e.corvid = e.dazeUntil;
      }
      w.fx({ kind: 'gaze', x: h.x, y: h.y, r: radius });
    } else {
      const pool = w.enemiesIn(h.x, h.y, A.r.radius);
      w.fx({ kind: 'rubric', x: h.x, y: h.y, r: A.r.radius });
      for (const e of pool) w.damageEnemy(e, lv(A.r.dmg, lvl) * power, 'pure');
      for (const e of pool) {
        if (!e.dead || e.def.boss || w.alliesOf('rubric') >= A.r.max) continue;
        w.addAlly('rubric', e.x, e.y, A.r.time, A.r.scale);
      }
    }
  },
};

// ───────────────────────── Абаддон ─────────────────────────

const B = {
  wall: { perHit: 1, max: 8, time: 4 },
  q: { mult: [2.5, 3.0, 3.5, 4.0], range: 230, half: 0.8, push: 420, stun: 0.5, execute: 0.25 },
  w: { mult: [1.2, 1.5, 1.8, 2.1], range: 600, time: 0.45, stunRadius: 200, stun: 1.2 },
  e: { scale: [0.35, 0.45, 0.55, 0.65], time: 12, count: 3 },
  r: { mult: [6, 8, 10], range: 520, radius: 150, airTime: 0.38, elite: 1.5 },
  oath: { time: 6, regen: 0.015 },
} as const;

/** Конец натиска: оглушение вокруг. */
function abaddonSlam(w: World, power: number): void {
  const h = w.hero;
  const tread = w.relic('abaddon_tread');
  const radius = B.w.stunRadius * (tread ? 1.5 : 1);
  for (const e of w.enemiesIn(h.x, h.y, radius)) w.stun(e, (B.w.stun + (tread ? 1 : 0)) * power);
  w.fx({ kind: 'land', x: h.x, y: h.y, r: radius });
}

function abaddonVerdict(w: World, lvl: number, power: number): void {
  const h = w.hero;
  for (const e of w.enemiesIn(h.x, h.y, B.r.radius)) {
    w.damageEnemy(e, h.damage * lv(B.r.mult, lvl) * power * (e.def.elite ? B.r.elite : 1), 'pure');
    w.push(e, h.x, h.y, 220);
  }
  w.fx({ kind: 'land', x: h.x, y: h.y, r: B.r.radius });
}

const abaddon: Kit = {
  label: (w) => `Броня +${w.on('wallUntil') ? w.hero.v.wallN ?? 0 : 0}`,
  stats(w, m) {
    if (w.on('wallUntil')) m.armor += (w.hero.v.wallN ?? 0) * B.wall.perHit;
  },
  cast(w, slot, lvl, aim, power) {
    const h = w.hero;
    if (slot === 'q') {
      const ang = aimAngle(w, aim, B.q.range);
      h.facing = ang;
      h.swingAngle = ang;
      const crusher = w.relic('abaddon_crusher');
      for (const e of w.enemiesIn(h.x, h.y, B.q.range)) {
        const close = Math.hypot(e.x - h.x, e.y - h.y) < h.r + e.r + 20;
        if (!close && Math.abs(angleDiff(Math.atan2(e.y - h.y, e.x - h.x), ang)) > B.q.half) continue;
        w.damageEnemy(e, h.damage * lv(B.q.mult, lvl) * power, 'phys');
        // «Сокрушитель»: добивает тех, кто едва стоит.
        if (crusher && !e.dead && !e.def.boss && e.hp < e.maxHp * B.q.execute) w.damageEnemy(e, e.maxHp, 'pure', 'item');
        w.push(e, h.x, h.y, B.q.push);
        w.stun(e, B.q.stun);
      }
      w.fx({ kind: 'fist', x: h.x, y: h.y, angle: ang, r: B.q.range });
    } else if (slot === 'w') {
      if (power < 1) {
        for (const e of w.enemiesIn(h.x, h.y, 170)) w.damageEnemy(e, h.damage * lv(B.w.mult, lvl) * power, 'phys');
        abaddonSlam(w, power);
        return;
      }
      const a = w.aimDir(aim, B.w.range);
      const d = aim ? B.w.range : clamp(a.d + 140, 320, B.w.range);
      const sx = h.x;
      const sy = h.y;
      w.launch('dash', slot, h.x + a.dx * d, h.y + a.dy * d, B.w.time, lvl, power);
      w.fx({ kind: 'dash', x: sx, y: sy, x2: h.leap!.tx, y2: h.leap!.ty });
    } else if (slot === 'e') {
      const full = B.e.count + (h.talents.has('abaddon_guard') ? 1 : 0);
      const n = power < 1 ? 1 : full;
      const time = (B.e.time + (w.relic('abaddon_oath') ? B.oath.time : 0)) * power;
      for (let i = 0; i < n; i++) {
        const ang = h.facing + Math.PI + (i - (n - 1) / 2) * 0.9;
        const g = w.addAlly('justaerin', h.x + Math.cos(ang) * 90, h.y + Math.sin(ang) * 90, time, lv(B.e.scale, lvl));
        w.fx({ kind: 'summon', x: g.x, y: g.y, r: 60 });
      }
    } else {
      if (power < 1) {
        abaddonVerdict(w, lvl, power);
        return;
      }
      const a = w.aimDir(aim, B.r.range);
      w.launch('leap', slot, h.x + a.dx * a.d, h.y + a.dy * a.d, B.r.airTime, lvl, power);
    }
  },
  leapHit(w, e, leap) {
    w.damageEnemy(e, w.hero.damage * lv(B.w.mult, leap.level), 'phys');
    w.push(e, w.hero.x, w.hero.y, 240);
  },
  leapEnd(w, leap) {
    if (leap.slot === 'r') {
      abaddonVerdict(w, leap.level, leap.power);
      return;
    }
    abaddonSlam(w, leap.power);
    if (w.relic('abaddon_tread')) {
      for (const k of [0.2, 0.4, 0.6, 0.8, 1]) {
        w.addZone('fire', leap.sx + (leap.tx - leap.sx) * k, leap.sy + (leap.ty - leap.sy) * k, 75, 4, w.hero.damage * 0.35, 0);
      }
    }
  },
  hurt(w) {
    const h = w.hero;
    h.v.wallN = Math.min(B.wall.max, (w.on('wallUntil') ? h.v.wallN ?? 0 : 0) + 1);
    h.v.wallUntil = w.time + B.wall.time;
  },
  step(w, dt) {
    const h = w.hero;
    // Неостановимый: толчки на него не действуют.
    h.kx = h.ky = 0;
    if (w.relic('abaddon_oath') && w.alliesOf('justaerin') > 0) w.healHero(h.maxHp * B.oath.regen * dt);
  },
};

// ───────────────────────── Регул ─────────────────────────

const R = {
  noo: { per: 0.04, max: 10 },
  q: { scale: [0.45, 0.55, 0.65, 0.75], time: 15, max: 3, range: 300 },
  w: { mult: [2.5, 3.0, 3.5, 4.0], range: 450, spread: 95, count: 3, trigger: 30, blast: 130, life: 25, arm: 0.5 },
  e: { stun: [1, 1.2, 1.4, 1.6], haste: [0.4, 0.5, 0.6, 0.7], radius: 380, extend: 4, time: 5 },
  r: { scale: [1.5, 2.0, 2.5], time: 30 },
  core: { time: 15, mult: 5, radius: 260 },
} as const;

const isConstruct = (kind: string): boolean => kind === 'tarantul' || kind === 'turret' || kind === 'castellax';

/** Сколько построек на поле: турели, автомат и мины. */
function constructs(w: World): number {
  let n = 0;
  for (const a of w.allies) if (!a.dead && isConstruct(a.kind)) n++;
  for (const z of w.zones) if (z.kind === 'mine' && w.time < z.until) n++;
  return Math.min(R.noo.max, n);
}

const regulus: Kit = {
  label: (w) => `Ноосфера +${Math.round(constructs(w) * R.noo.per * 100)}%`,
  stats(w, m) {
    m.dmgMult *= 1 + constructs(w) * R.noo.per;
  },
  allyHaste: (w, a) => (isConstruct(a.kind) && w.on('pulseUntil') ? 1 + (w.hero.v.pulseAmt ?? 0) : 1),
  cast(w, slot, lvl, aim, power) {
    const h = w.hero;
    if (slot === 'q') {
      const a = w.aimDir(aim, R.q.range);
      const max = R.q.max + (h.talents.has('regulus_turret') ? 1 : 0);
      const mine = w.allies.filter((x) => !x.dead && x.kind === 'tarantul' && x.until > w.time).sort((x, y) => x.bornAt - y.bornAt);
      // Лишняя турель — самая старая — складывается.
      while (mine.length >= max) mine.shift()!.until = w.time;
      const twin = w.relic('regulus_twin');
      const t = w.addAlly('tarantul', h.x + a.dx * a.d, h.y + a.dy * a.d, (R.q.time + (twin ? 5 : 0)) * power, lv(R.q.scale, lvl));
      if (twin) t.interval /= 1.4;
      w.fx({ kind: 'summon', x: t.x, y: t.y, r: 50 });
    } else if (slot === 'w') {
      const a = w.aimDir(aim, R.w.range);
      const cx = h.x + a.dx * a.d;
      const cy = h.y + a.dy * a.d;
      const full = h.talents.has('regulus_mines') ? 5 : R.w.count;
      const n = power < 1 ? Math.max(1, Math.round(full * power)) : full;
      const plasma = w.relic('regulus_plasma');
      const dmg = h.damage * lv(R.w.mult, lvl) * power;
      const turn = w.rng.range(0, TAU);
      for (let i = 0; i < n; i++) {
        const ang = turn + (i / n) * TAU;
        const spread = n === 1 ? 0 : R.w.spread;
        const p = w.clampToArena(cx + Math.cos(ang) * spread, cy + Math.sin(ang) * spread, 20);
        const z = w.addZone('mine', p.x, p.y, R.w.trigger, R.w.life, dmg, 0);
        z.tick = R.w.arm;
        z.blast = R.w.blast * (plasma ? 1.4 : 1);
        z.stun = plasma ? 1 : 0;
        w.fx({ kind: 'mine', x: p.x, y: p.y, x2: h.x, y2: h.y });
      }
    } else if (slot === 'e') {
      for (const e of w.enemiesIn(h.x, h.y, R.e.radius)) w.stun(e, lv(R.e.stun, lvl) * power);
      if (power >= 1) for (const a of w.allies) if (!a.dead && isConstruct(a.kind)) a.until += R.e.extend;
      h.v.pulseAmt = lv(R.e.haste, lvl);
      h.v.pulseUntil = w.time + R.e.time * power;
      w.fx({ kind: 'pulse', x: h.x, y: h.y, r: R.e.radius });
    } else {
      // Автомат один: новый сменяет старого.
      for (const a of w.allies) if (!a.dead && a.kind === 'castellax') a.until = w.time;
      const time = (R.r.time + (w.relic('regulus_core') ? R.core.time : 0)) * power;
      const g = w.addAlly('castellax', h.x + Math.cos(h.facing) * 90, h.y + Math.sin(h.facing) * 90, time, lv(R.r.scale, lvl));
      h.v.coreDone = 0;
      w.fx({ kind: 'summon', x: g.x, y: g.y, r: 90 });
    }
  },
  step(w) {
    // «Ядро Кастелакса»: автомат в конце взрывается.
    if (!w.relic('regulus_core')) return;
    const h = w.hero;
    for (const a of w.allies) {
      if (a.dead || a.kind !== 'castellax' || a.until - w.time > 0.05 || h.v.coreDone === a.id) continue;
      h.v.coreDone = a.id;
      w.fx({ kind: 'boom', x: a.x, y: a.y, r: R.core.radius });
      for (const e of w.enemiesIn(a.x, a.y, R.core.radius)) w.damageEnemy(e, h.damage * R.core.mult, 'phys');
    }
  },
};

export const KITS: Partial<Record<HeroId, Kit>> = { kharn, loken, tarvitz, ahriman, abaddon, regulus };
