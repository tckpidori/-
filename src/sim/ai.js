// Капитаны под управлением ИИ: конечный автомат + контекстный выбор курса
// (каждый кандидат оценивается по цели, ветру, глубинам и соседям).
import { clamp, clamp01, angleDiff, dist, TAU, wrapAngle } from '../core/math.js';
import { polar } from '../data/ships.js';
import { SIDE_ARC, bearingTo, sideNormal } from './combat.js';
import { shipPower } from './ship.js';

const N = 24;

// Выбирает безопасный курс, ближайший к желаемому. Используется ИИ и автопилотом игрока.
export function chooseHeading(g, s, want, { wind = 0.35, avoidShips = true, ignore = null } = {}) {
  const w = g.world, need = s.cls.D * 1.1 + 1, L = s.cls.L;
  const look = [L * 0.8 + 8, L * 1.2 + 26, L * 1.6 + 62], pen = [4, 1.9, 0.7];
  let best = -1e9, res = want;
  const wa = Math.atan2(-g.env.wx, -g.env.wz); // откуда дует
  for (let i = 0; i < N; i++) {
    const h = want + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (TAU / N);
    let sc = Math.cos(h - want) * 1.25 + polar(s.cls.rig, Math.abs(wrapAngle(h - wa))) * wind + Math.cos(h - s.yaw) * 0.16;
    const dx = Math.sin(h), dz = Math.cos(h);
    for (let k = 0; k < 3; k++) {
      const d = w.depth(s.x + dx * look[k], s.z + dz * look[k]);
      if (d < need) sc -= pen[k] * (1 + clamp01((need - d) / 4));
      else if (d < need + 1.5) sc -= pen[k] * 0.3;
    }
    if (avoidShips) for (const o of g.ships) {
      if (o === s || o === ignore || o.state === 'gone') continue;
      const ox = o.x + o.vx * 1.6 - s.x, oz = o.z + o.vz * 1.6 - s.z, od = Math.hypot(ox, oz), R = (o.cls.L + L) * 0.62 + 10;
      if (od > R * 2 || od < 0.1) continue;
      const along = (ox * dx + oz * dz) / od;
      if (along > 0.45) sc -= (along - 0.35) * 2.2 * clamp01((R * 2 - od) / R);
    }
    if (sc > best) { best = sc; res = h; }
  }
  return wrapAngle(res);
}

// Следование по маршруту. true — прибыли.
export function followPath(g, s, ai, arrive = 26, wind = 0.25) {
  const p = ai.path && ai.path[ai.pi];
  if (!p) return true;
  const last = ai.pi === ai.path.length - 1, d = dist(s.x, s.z, p.x, p.z);
  if (d < (last ? arrive : 42)) { ai.pi++; return ai.pi >= ai.path.length; }
  // Срезаем угол, если следующая точка уже видна
  if (!last && (ai.cut = (ai.cut || 0) + 1) % 8 === 0) {
    const q = ai.path[ai.pi + 1];
    if (g.world.clearLine(s.x, s.z, q.x, q.z)) ai.pi++;
  }
  const t = ai.path[ai.pi];
  s.heading = chooseHeading(g, s, bearingTo(s, t.x, t.z), { wind: last && d < 90 ? 0 : wind });
  s.sailTarget = last && d < 60 ? 0.45 : 1;
  return false;
}

// Капитаны думают не в один кадр: у каждого свой сдвиг
let stagger = 0;
export function makeAI(mode, o = {}) {
  return { mode, t: ((stagger = (stagger + 1) % 8) / 8) * 0.25, target: null, path: null, pi: 0, orbit: 0, wait: [0.5, 0.8], rangeK: 0.5, aggr: 0.5, mem: 0, ...o };
}

function nearestHostile(g, s, R, pred) {
  let best = null, bd = R;
  for (const o of g.ships) {
    if (o === s || o.state !== 'ok' || !g.hostile(s, o)) continue;
    if (pred && !pred(o)) continue;
    const d = dist(s.x, s.z, o.x, o.z);
    if (d < bd) { bd = d; best = o; }
  }
  return best;
}

export function fight(g, s, ai, t) {
  const d = dist(s.x, s.z, t.x, t.z), R = g.combat.maxRange(s, 'round'), to = bearingTo(s, t.x, t.z);
  const pref = Math.max((s.cls.L + t.cls.L) * 0.55, R * ai.rangeK);
  if (d > R * 0.92) {
    const k = Math.min(3, d / 16);
    s.heading = chooseHeading(g, s, Math.atan2(t.x + t.vx * k - s.x, t.z + t.vz * k - s.z), { wind: 0.2, ignore: t });
    s.sailTarget = 1;
    return;
  }
  // Встаём бортом: выбираем галс, где доворот короче и борт заряжен
  const cost = (sg) => Math.abs(angleDiff(to + (sg * Math.PI) / 2, s.yaw)) + Math.max(0, s.reload[sg > 0 ? 1 : 0]) * 0.12 - (ai.orbit === sg ? 0.55 : 0);
  ai.orbit = cost(1) < cost(-1) ? 1 : -1;
  const corr = clamp((d - pref) / pref, -0.75, 0.9) * 0.85;
  s.heading = chooseHeading(g, s, to + ai.orbit * (Math.PI / 2 - corr), { wind: 0.12, ignore: null });
  s.sailTarget = d > pref * 1.6 ? 1 : clamp(0.55 + ai.aggr * 0.3, 0.45, 1);
}

// Стрельба: вызывается каждый шаг, чтобы ловить момент, когда цель входит в сектор
export function gunnery(g, s, ai, dt) {
  const tgt = ai.target;
  for (let side = 0; side < 2; side++) {
    if (s.reload[side] > 0) { ai.wait[side] = g.rng.range(0.1, 1.5) * (1.5 - s.skill); continue; }
    ai.wait[side] -= dt;
    if (ai.wait[side] > 0) continue;
    const na = sideNormal(s, side);
    const can = (o) => o && o.state === 'ok' && dist(s.x, s.z, o.x, o.z) < g.combat.maxRange(s) * 0.96 && Math.abs(angleDiff(bearingTo(s, o.x, o.z), na)) < SIDE_ARC * 0.85;
    let t = can(tgt) ? tgt : null;
    if (!t) { for (const o of g.ships) if (o !== s && o !== tgt && g.hostile(s, o) && can(o)) { t = o; break; } }
    if (!t) {
      const f = s.squad && g.fortTarget;
      if (f && f.hp > 0 && dist(s.x, s.z, f.x, f.z) < g.combat.maxRange(s, 'round') && Math.abs(angleDiff(bearingTo(s, f.x, f.z), na)) < SIDE_ARC) { s.ammo = 'round'; g.combat.fireSide(s, side, { target: f }, 1.3); }
      continue;
    }
    // Не палим сквозь союзников
    let blocked = false;
    const b = bearingTo(s, t.x, t.z), dd = dist(s.x, s.z, t.x, t.z);
    for (const o of g.ships) {
      if (o === s || o === t || o.state !== 'ok' || g.hostile(s, o) || (s.squad && o.squad)) continue;
      const od = dist(s.x, s.z, o.x, o.z);
      if (od < dd && Math.abs(angleDiff(bearingTo(s, o.x, o.z), b)) < Math.atan2(o.cls.L * 0.55, od)) { blocked = true; break; }
    }
    if (blocked) { ai.wait[side] = 0.5; continue; }
    s.ammo = pickAmmo(g, s, t, dd);
    g.combat.fireSide(s, side, { target: t }, 2.35 - 1.3 * s.skill);
  }
}
function pickAmmo(g, s, t, d) {
  const r = g.rng.next();
  // Военные постарше вблизи заряжают по два ядра
  if (s.cls.tier >= 3 && s.role !== 'merchant' && r > 0.62 && d < g.combat.maxRange(s, 'double') * 0.8) return 'double';
  if (s.nation === 'pirates' || s.elite) {
    if (d < g.combat.maxRange(s, 'grape') * 0.9 && r < 0.2) return 'grape';
    if (t.sails / t.stats.sails > 0.6 && r > 0.82 && d < g.combat.maxRange(s, 'chain')) return 'chain';
    if (s.elite && r > 0.5 && r < 0.62) return 'fire';
  } else if (t.speed > s.speed + 2 && r < 0.35 && d < g.combat.maxRange(s, 'chain')) return 'chain';
  return 'round';
}

function flee(g, s, from) {
  const away = bearingTo(from, s.x, s.z);
  s.heading = chooseHeading(g, s, away, { wind: 0.95 });
  s.sailTarget = 1;
}

function formation(g, s, ai) {
  const L = ai.leader, k = ai.slot, sg = k % 2 ? 1 : -1, row = Math.ceil(k / 2);
  const gap = (L.cls.L + s.cls.L) * 0.55 + 10, fx = Math.sin(L.yaw), fz = Math.cos(L.yaw);
  const back = gap * 1.15 * row, out = gap * 0.85 * row * sg;
  const tx = L.x - fx * back + fz * out + L.vx * 1.2, tz = L.z - fz * back - fx * out + L.vz * 1.2;
  const d = dist(s.x, s.z, tx, tz), lead = dist(s.x, s.z, L.x, L.z);
  if (d > 26) {
    s.heading = chooseHeading(g, s, bearingTo(s, tx, tz), { wind: 0.05 });
    s.sailTarget = clamp(L.sailSet * 0.9 + (d - 14) / 70, 0.25, 1);
  } else { s.heading = L.yaw; s.sailTarget = clamp(L.sailSet * 0.95, 0, 1); }
  s.boost = lead > 130 ? 1.4 : d > 45 ? 1.18 : 1;
}

export function stepAI(g, s, dt) {
  const ai = s.ai;
  if (!ai) return;
  if (s.state !== 'ok') { s.sailTarget = 0; s.rudderCmd = 0; return; }
  ai.t -= dt;
  if (ai.t <= 0) { ai.t = 0.2 + g.rng.next() * 0.1; think(g, s, ai); }
  const e = angleDiff(s.heading, s.yaw);
  s.rudderCmd = clamp(e * 2.4 - s.r * 1.5, -1, 1);
  if (Math.abs(e) > 1.9 && s.speed > s.stats.vmax * 0.6 && s.cls.tier > 3) s.sailTarget = Math.min(s.sailTarget, 0.7);
  // Эскадра стреляет и без своей цели: в строю бьёт по тому, кто сам попал в сектор
  if (ai.target || s.squad) gunnery(g, s, ai, dt);
}

function think(g, s, ai) {
  const sight = 250;
  if (ai.target && (ai.target.state !== 'ok' || !g.hostile(s, ai.target) || dist(s.x, s.z, ai.target.x, ai.target.z) > 420)) ai.target = null;

  if (s.squad) { // корабль эскадры игрока
    const L = ai.leader, main = g.target && g.target.cls && g.target.state === 'ok' && g.hostile(s, g.target) ? g.target : null;
    const near = nearestHostile(g, s, 190);
    // Разбитый корабль эскадры не лезет под залпы: выходит из боя и держится в стороне, пока его не подлатают
    const hp = s.hull / s.stats.hull;
    if (hp < 0.3 && !ai.hurt && (near || g.fortTarget)) { ai.hurt = true; g.toast(`«${s.name}» выходит из боя: корпус разбит`, 'warn'); } else if (ai.hurt && hp > 0.45) ai.hurt = false;
    if (ai.hurt) {
      ai.target = null;
      const from = near || g.forts.find((f) => f.hp > 0 && g.fortHostile(f) && dist(s.x, s.z, f.x, f.z) < f.range + 40);
      if (from) { s.boost = 1; flee(g, s, from); } else formation(g, s, ai);
      return;
    }
    ai.target = g.squadHold ? null : main && dist(s.x, s.z, main.x, main.z) < 260 ? main : near;
    if (ai.target && dist(L.x, L.z, s.x, s.z) < 300) { s.boost = 1; fight(g, s, ai, ai.target); } else formation(g, s, ai);
    return;
  }

  const threat = nearestHostile(g, s, sight);
  ai.mem = Math.max(0, ai.mem - 0.25);
  const recentlyHit = g.env.time - s.lastHit < 12;
  const hp = s.hull / s.stats.hull;

  // Сдача
  if (threat && hp < 0.34 && !s.elite && !s.quest?.noSurrender) {
    const adv = shipPower(threat) / shipPower(s);
    let p = 0.012 * clamp(adv, 0.5, 3) * (s.role === 'merchant' ? 2.6 : s.nation === 'pirates' ? 0.8 : 1);
    if (threat.squad) p *= 1 + threat.stats.fear;
    if (dist(s.x, s.z, threat.x, threat.z) < 120 && g.rng.chance(p)) { g.surrender(s, threat); return; }
  }

  switch (ai.mode) {
    case 'route': { // торговцы и рыбаки
      if (threat && (recentlyHit || dist(s.x, s.z, threat.x, threat.z) < 165)) {
        const adv = shipPower(s) / shipPower(threat);
        if (adv > 1.15 || (recentlyHit && adv > 0.8 && hp > 0.45)) { ai.target = threat; fight(g, s, ai, threat); }
        else { ai.target = threat; flee(g, s, threat); }
        return;
      }
      ai.target = null;
      if (!ai.path) return g.newRoute(s);
      if (followPath(g, s, ai)) g.arrived(s);
      return;
    }
    case 'patrol': {
      if (threat && !ai.target) ai.target = threat;
      if (ai.target) {
        if (hp < 0.22 && shipPower(ai.target) > shipPower(s) * 1.4) return flee(g, s, ai.target);
        return fight(g, s, ai, ai.target);
      }
      if (!ai.path) return g.newRoute(s);
      if (followPath(g, s, ai)) ai.path = null;
      return;
    }
    case 'hunt': { // пираты
      const mine = shipPower(s);
      if (!ai.target || ai.mem <= 0) {
        ai.mem = 3;
        const prey = nearestHostile(g, s, s.elite ? 210 : sight, (o) => shipPower(o) < mine * (o.squad ? 1.9 : 1.35) || o.aggro.has(s.id) || s.aggro.has(o.id));
        if (prey) ai.target = prey;
      }
      if (ai.target) {
        const t = ai.target;
        if (!s.elite && hp < 0.3 && shipPower(t) > mine * 0.9) return flee(g, s, t);
        // Абордажники сближаются, если экипаж больше
        if (t.squad && s.crew > t.crew * 1.25 && hp > 0.4 && ai.aggr > 0.62 && dist(s.x, s.z, t.x, t.z) < 80) {
          s.heading = chooseHeading(g, s, bearingTo(s, t.x + t.vx, t.z + t.vz), { wind: 0, ignore: t }); s.sailTarget = 0.9; return;
        }
        return fight(g, s, ai, t);
      }
      const big = nearestHostile(g, s, 190);
      if (big && shipPower(big) > mine * 1.6) return flee(g, s, big);
      if (ai.home) {
        if (dist(s.x, s.z, ai.home.x, ai.home.z) > 90) { s.heading = chooseHeading(g, s, bearingTo(s, ai.home.x, ai.home.z)); s.sailTarget = 0.7; }
        else { s.heading = chooseHeading(g, s, s.yaw + 0.5); s.sailTarget = 0.4; }
        return;
      }
      if (!ai.path) return g.newRoute(s);
      if (followPath(g, s, ai)) ai.path = null;
      return;
    }
    case 'escort': { // охрана при ведущем
      const L = ai.leader;
      if (!L || L.state !== 'ok') { ai.mode = s.nation === 'pirates' ? 'hunt' : 'patrol'; ai.leader = null; return; }
      const t = threat && (dist(L.x, L.z, threat.x, threat.z) < 230 || recentlyHit) ? threat : L.ai && L.ai.target;
      if (t && t.state === 'ok' && g.hostile(s, t)) { ai.target = t; return fight(g, s, ai, t); }
      ai.target = null;
      return formation(g, s, ai);
    }
    case 'follow': { // купец под нашей охраной: держится за флагманом, от врагов уходит
      const L = g.player;
      ai.leader = L; ai.slot = g.squad.length + (ai.idx || 0);
      ai.target = threat && dist(s.x, s.z, threat.x, threat.z) < 150 ? threat : null;
      if (ai.target && dist(s.x, s.z, threat.x, threat.z) < 95 && dist(s.x, s.z, L.x, L.z) < 170) { s.boost = 1; return flee(g, s, threat); }
      return formation(g, s, ai);
    }
    case 'idle': s.sailTarget = 0; return;
  }
}
