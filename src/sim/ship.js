// Экземпляр корабля и расчёт его характеристик.
import { SHIPS, CALIBERS, GUN_KINDS } from '../data/ships.js';
import { MODULES } from '../data/upgrades.js';
import { OFFICERS, PERK_BY_ID, RELICS } from '../data/captain.js';
import { initBody } from './physics.js';
import { clamp01 } from '../core/math.js';

let nextId = 1;
const addFx = (to, fx, k = 1) => { for (const key in fx) to[key] = (to[key] || 0) + fx[key] * k; };

// Суммарные бонусы капитана: офицеры + таланты + реликвии
export function captainFx(profile) {
  const fx = {};
  for (const r in profile.officers) { const o = profile.officers[r]; if (o) addFx(fx, OFFICERS[r].fx, o.level); }
  for (const p of profile.perks) addFx(fx, PERK_BY_ID[p].fx);
  for (const r of profile.relicsOn) if (RELICS[r]) addFx(fx, RELICS[r].fx);
  return fx;
}

export function computeStats(s, capFx) {
  const c = s.cls, fx = {};
  for (const m in s.mods) if (s.mods[m]) addFx(fx, MODULES[m].fx, s.mods[m]);
  if (capFx) addFx(fx, capFx);
  const g = (k) => fx[k] || 0;
  const kind = GUN_KINDS[s.guns.kind], cal = CALIBERS[s.guns.cal];
  const st = {
    hull: Math.round(c.hull * (1 + g('hull'))),
    sails: Math.round(c.sails * (1 + g('sails'))),
    crew: Math.round(c.crewMax * (1 + g('crew'))),
    crewMin: c.crewMin,
    crewOpt: Math.round(c.crewMin + (c.crewMax - c.crewMin) * 0.42),
    cargo: Math.round(c.cargo * (1 + g('cargo'))),
    vmax: c.vmax * (1 + g('vmax')),
    turn: ((c.turn * Math.PI) / 180) * (1 + g('turn')),
    rig: 1 + g('rig'),
    upwind: g('upwind'),
    tender: 0.2 * Math.min(1.3, 24 / c.L + 0.25),
    reload: c.reload * kind.reload * Math.max(0.4, 1 + g('reload')) * (1 + Math.max(0, s.guns.cal - c.maxCal * 0.75) * 0.006),
    spread: 0.042 * kind.spread * Math.max(0.3, 1 + g('spread')),
    dmg: cal.dmg * kind.dmg * (1 + g('dmg')),
    range: kind.range * (1 + g('range')),
    muzzle: kind.speed * Math.sqrt(1 + g('range')),
    guns: c.guns,
    ram: 1 + g('ram'), repair: 1 + g('repair'), fireproof: g('fireproof'), regen: g('regen'),
    board: 1 + g('board'), crewSave: Math.min(0.7, g('crewSave')), ground: Math.max(0.1, 1 + g('ground')),
    fear: g('fear'), storm: g('storm'),
  };
  return st;
}

export function shipMass(c) { return (c.L * c.B * c.D) / 10; }

// opts: nation, role, name, captain, mods, guns, sailColor, hullColor, crew (доля 0..1), skill
export function createShip(clsId, o = {}) {
  const cls = SHIPS[clsId];
  const s = {
    id: nextId++, cls, nation: o.nation || 'traders', role: o.role || 'merchant', name: o.name || cls.name, captain: o.captain || '',
    mods: { ...(o.mods || {}) }, guns: { ...(o.guns || { kind: 'cannon', cal: cls.maxCal }) },
    sailColor: o.sailColor || 'ecru', hullColor: o.hullColor || 'oak',
    cargo: { ...(o.cargo || {}) }, gold: o.gold || 0, skill: o.skill ?? 0.5, elite: o.elite || null, quest: o.quest || null,
    state: 'ok', player: false, squad: false, mass: shipMass(cls), stats: null, load: 0,
    reload: [0, 0], chaser: 0, ammo: 'round', fire: 0, boost: 1, hitFlash: 0, aggro: new Set(), lastHit: -99, ai: null, crewEff: 1,
  };
  s.stats = computeStats(s, o.capFx);
  s.hull = o.hull ?? s.stats.hull; s.sails = o.sails ?? s.stats.sails;
  s.crew = Math.max(1, Math.round(o.crewCount ?? s.stats.crew * (o.crew ?? 0.7)));
  initBody(s, o.x || 0, o.z || 0, o.yaw || 0);
  refreshShip(s);
  return s;
}

export function refreshShip(s) {
  let n = 0;
  for (const k in s.cargo) n += s.cargo[k];
  s.cargoUsed = n;
  s.load = clamp01(n / Math.max(1, s.stats.cargo));
  const st = s.stats;
  s.crewEff = s.crew >= st.crewOpt ? 1 : 0.25 + 0.75 * clamp01(s.crew / st.crewOpt);
}

export function restat(s, capFx) {
  const h = s.hull / s.stats.hull, w = s.sails / s.stats.sails;
  s.stats = computeStats(s, capFx);
  s.hull = Math.max(1, h * s.stats.hull); s.sails = w * s.stats.sails;
  s.crew = Math.min(s.crew, s.stats.crew);
  refreshShip(s);
}

// Условная боевая сила для оценки противника (ИИ и подпись цели у игрока)
export function shipPower(s, fresh = false) {
  const st = s.stats, dps = (st.guns * st.dmg) / st.reload;
  const hp = fresh ? st.hull : Math.max(1, s.hull);
  return Math.sqrt(hp * dps) * (0.55 + 0.45 * (fresh ? 1 : s.crewEff));
}
export const cargoFree = (s) => Math.max(0, s.stats.cargo - s.cargoUsed);

// Мачты: положение вдоль корпуса (доля L) и высота. Общие для попаданий и для модели.
export function mastLayout(c) {
  const h = c.L * (c.rig === 'square' ? 0.72 : 0.84) + 2.5;
  if (c.masts === 1) return [{ z: 0.06, h }];
  if (c.masts === 2) return [{ z: 0.22, h: h * 0.95 }, { z: -0.16, h }];
  return [{ z: 0.28, h: h * 0.9 }, { z: 0, h }, { z: -0.29, h: h * 0.76 }];
}

export function serializeShip(s) {
  return { cls: s.cls.id, name: s.name, mods: s.mods, guns: s.guns, sailColor: s.sailColor, hullColor: s.hullColor, cargo: s.cargo,
    hull: Math.round(s.hull), sails: Math.round(s.sails), crew: Math.round(s.crew), x: Math.round(s.x), z: Math.round(s.z), yaw: +s.yaw.toFixed(2), ammo: s.ammo };
}
export function deserializeShip(d, capFx) {
  const s = createShip(d.cls, { ...d, mods: d.mods, crewCount: d.crew, capFx });
  s.hull = Math.min(d.hull, s.stats.hull); s.sails = Math.min(d.sails, s.stats.sails);
  s.ammo = d.ammo || 'round';
  return s;
}
