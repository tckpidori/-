// Карта архипелага: флот игрока и чужие эскадры — фишки на карте. Время здесь идёт в сутках.
// Бой начинается, когда фишки сходятся; сам бой — в sim/game.js (режим 'battle').
import { SHIPS, SHIP_LIST, polar, builtBy } from '../data/ships.js';
import { CROWNS, NATIONS, NATION_TRAITS, SHIP_NAMES, CAPTAIN_NAMES } from '../data/nations.js';
import { SEA_EVENT_LIST } from '../data/story.js';
import { clamp, clamp01, dist, wrapAngle, TAU } from '../core/math.js';
import { classPower, shipPower } from './ship.js';
import { portGoods } from './economy.js';
import { WORLD_HALF } from './world.js';

export const MAP_DAY = 5;      // секунд реального времени в сутках при ×1
export const CRUISE = 16;      // метров карты в сутки на узел хода
export const CONTACT = 24;     // на такой дистанции эскадры сходятся
export const SIGHT = 280;      // обзор флота, м
const TICK = 0.02;             // шаг карты, суток
const EDGE = WORLD_HALF - 40;  // дальше флот не ходит
const PSAIL = ['black', 'black', 'red', 'ecru', 'ochre'];

// Доля хода в зависимости от курса к ветру (на карте лавировку не рисуем, поэтому штраф мягче, чем в бою)
export function windK(env, rig, yaw, upwind = 0) {
  const from = Math.atan2(-env.wx, -env.wz), ang = Math.abs(wrapAngle(yaw - from));
  const pol = polar(rig, ang) * (1 + upwind * clamp01((Math.cos(ang) + 0.15) / 1.15));
  return (0.5 + 0.5 * Math.min(1.05, pol)) * (0.86 + 0.14 * clamp(env.wind, 0.6, 1.4));
}
// Подбор класса корабля для чужой эскадры
export function pickClass(rng, nation, use, tier, maxTier = 7) {
  const list = [];
  for (const c of SHIP_LIST) {
    if (c.tier > maxTier) continue;
    let w = nation === 'traders' ? (c.use === 'war' ? 0 : c.yards === 'all' || c.yards.includes('traders') ? 1 : 0.6)
      : nation === 'pirates' ? (builtBy(c, 'pirates') ? 1 : c.use !== 'trade' && c.tier <= 5 ? 0.3 : 0)
        : builtBy(c, nation) ? 1 : 0;
    w *= use === 'trade' ? (c.use === 'trade' ? 1 : c.use === 'mix' ? 0.45 : 0) : use === 'war' ? (c.use === 'war' ? 1 : c.use === 'mix' ? 0.55 : 0) : c.use === 'trade' ? 0.3 : 1;
    if (c.rep >= 70 && tier < 7) w = 0;
    w *= Math.exp(-1.3 * (c.tier - tier) ** 2);
    if (w > 0.002) list.push([c.id, w]);
  }
  return list.length ? rng.weighted(list) : 'sloop';
}

export class SeaMap {
  constructor(g) {
    this.g = g;
    this.fleet = { x: 0, z: 0, yaw: 0, path: null, pi: 0, dest: null, at: null, speed: 0 };
    this.tokens = []; this.pois = []; this.seq = 1;
    this.rate = 1; this.waiting = false; this.hold = null; this.grace = 0; this.resume = null;
    this.popT = 0; this.exT = 0; this.chaseT = 0; this.convoyDay = 18; this.hunterDay = {}; this.routes = new Map(); this.inStorm = false;
  }

  // ————— Флот игрока —————
  get moving() { return !!this.fleet.path || this.waiting; }
  place(x, z, yaw = this.fleet.yaw) { const f = this.fleet; f.x = x; f.z = z; f.yaw = yaw; f.path = null; f.dest = null; f.at = null; }
  placeAtPort(p) { this.place(p.dockX, p.dockZ, p.dir); this.fleet.at = p.id; }
  shipCruise(s, yaw) {
    const st = s.stats;
    return st.vmax * (1 - 0.16 * s.load) * (0.45 + 0.55 * clamp01(s.sails / st.sails)) * (0.6 + 0.4 * s.crewEff) * windK(this.g.env, s.cls.rig, yaw, st.upwind) * st.cruise;
  }
  // Метров карты в сутки на курсе yaw: эскадра идёт со скоростью самого медленного
  fleetSpeed(yaw = this.fleet.yaw) {
    const g = this.g; let v = Infinity;
    for (const s of g.squad) if (s.state === 'ok') v = Math.min(v, this.shipCruise(s, yaw));
    for (const e of g.profile.convoy) v = Math.min(v, SHIPS[e.cls].vmax * (0.45 + 0.55 * e.sp) * windK(g.env, SHIPS[e.cls].rig, yaw));
    if (!isFinite(v)) v = 8;
    // В погоне ставят все паруса до последнего лиселя
    const chase = this.fleet.dest && this.fleet.dest.kind === 'token' ? 1.08 : 1;
    return v * CRUISE * chase * (1 - 0.3 * g.env.storm) * ((g.profile.tail || 0) > g.now ? 1.15 : 1);
  }
  // Мирное судно ложится в дрейф, когда его окликает подошедший флот, если не ждёт от него беды
  hailed(t) {
    const f = this.fleet, d = f.dest;
    return !!d && d.kind === 'token' && d.id === t.id && !t.chase && this.stance(t) === 'calm' && (t.kind === 'smuggler' || t.kind === 'fisher' || !this.g.nationHostile(t.nation)) && dist(t.x, t.z, f.x, f.z) < 110;
  }
  knots() { return this.fleet.path ? this.fleetSpeed() / CRUISE : 0; }
  sight() {
    const g = this.g; let k = 1;
    for (const s of g.squad) k = Math.max(k, s.stats.sight);
    return SIGHT * k * (1 - 0.4 * g.env.fog) * (0.82 + 0.18 * g.env.daylight);
  }
  setCourse(x, z, dest = null) {
    const g = this.g, f = this.fleet;
    if (g.docked || g.mode !== 'map') return false;
    // Просто точка в море: только по воде и не дальше края карты
    const path = !dest && !(Math.abs(x) <= EDGE && Math.abs(z) <= EDGE && g.world.navOk(x, z)) ? null : g.world.findPath(f.x, f.z, x, z);
    if (!path) { g.toast('Туда не пройти', 'bad'); return false; }
    f.path = path; f.pi = Math.min(1, path.length - 1); f.dest = dest || { kind: 'point', x, z }; f.at = null; this.waiting = false;
    g.emit('course', f.dest); return true;
  }
  courseToPort(p) { return this.setCourse(p.dockX, p.dockZ, { kind: 'port', id: p.id, x: p.dockX, z: p.dockZ }); }
  pursue(t) {
    const f = this.fleet;
    if (this.g.docked || this.g.mode !== 'map' || !t || t.gone) return false;
    f.dest = { kind: 'token', id: t.id }; f.at = null; this.chaseT = 0; this.waiting = false; this.#chasePath(t);
    this.g.emit('course', f.dest); return !!f.path;
  }
  stop() { const f = this.fleet; if (!f.path && !this.waiting) return; f.path = null; f.dest = null; this.waiting = false; this.g.emit('course', null); }
  wait(on = !this.waiting) { this.waiting = on; if (on) { this.fleet.path = null; this.fleet.dest = null; } this.g.emit('course', null); }
  // Сколько суток идти до точки при нынешнем ветре
  eta(x, z) {
    const g = this.g, f = this.fleet, path = g.world.findPath(f.x, f.z, x, z);
    if (!path) return null;
    let d = 0, t = 0, px = f.x, pz = f.z;
    for (let i = Math.min(1, path.length - 1); i < path.length; i++) { const p = path[i], l = dist(px, pz, p.x, p.z); if (l > 0.01) { d += l; t += l / this.fleetSpeed(Math.atan2(p.x - px, p.z - pz)); } px = p.x; pz = p.z; }
    return { days: t, dist: d, path };
  }
  // Сколько суток идти до порта нынешней эскадрой при нынешнем ветре; от причала — по готовому маршруту
  etaPort(pid) {
    const g = this.g, f = this.fleet, q = g.world.portById[pid]; if (!q) return null;
    if (f.at === pid) return 0;
    const path = f.at && g.world.portById[f.at] ? this.portPath(f.at, pid) : g.world.findPath(f.x, f.z, q.dockX, q.dockZ);
    if (!path) return null;
    let t = 0, px = f.x, pz = f.z;
    for (const p of path) { const l = dist(px, pz, p.x, p.z); if (l > 0.01) t += l / this.fleetSpeed(Math.atan2(p.x - px, p.z - pz)); px = p.x; pz = p.z; }
    return t;
  }
  #chasePath(t) {
    const g = this.g, f = this.fleet;
    if (g.world.clearLine(f.x, f.z, t.x, t.z)) { f.path = [{ x: t.x, z: t.z }]; f.pi = 0; }
    else { const p = g.world.findPath(f.x, f.z, t.x, t.z); f.path = p; f.pi = p ? Math.min(1, p.length - 1) : 0; }
  }

  // ————— Время —————
  update(dtReal) {
    const g = this.g;
    if (g.mode !== 'map' || g.docked || this.hold || !this.moving) return;
    this.advance((dtReal / MAP_DAY) * this.rate);
  }
  // Продвигает карту на days суток (останавливается, если случилась встреча, бой или заход в порт)
  advance(days) {
    const g = this.g;
    while (days > 1e-9) {
      if (g.mode !== 'map' || g.docked || this.hold) break;
      const dd = Math.min(TICK, days); days -= dd;
      this.#tick(dd);
    }
  }
  #tick(dd) {
    const g = this.g, f = this.fleet, p = g.profile;
    if (g.env.stepMap(dd, f.x, f.z)) g.newDay();
    if (g.mode !== 'map') return;
    g.eco.step(dd); g.port.factoriesStep(dd);
    this.grace = Math.max(0, this.grace - dd);
    this.#moveFleet(dd);
    this.#stepTokens(dd);
    this.popT -= dd;
    if (this.popT <= 0) { this.popT = 0.25; this.#populate(); this.#stepPois(); }
    this.#weather(dd);
    this.exT -= dd;
    if (this.exT <= 0) { this.exT = 0.06; g.explore(f.x, f.z); }
    g.quests.mapStep(dd);
    this.#contacts();
    p.stats.days = (p.stats.days || 0) + dd;
  }
  #moveFleet(dd) {
    const g = this.g, f = this.fleet;
    if (f.dest && f.dest.kind === 'token') {
      const t = this.token(f.dest.id);
      if (!t || t.wait > 0 || !this.visible(t)) { const lost = t && t.wait <= 0; this.stop(); g.toast(lost ? 'Цель скрылась из виду' : 'Цель ушла', ''); return; }
      this.chaseT -= dd;
      if (this.chaseT <= 0 || !f.path) { this.chaseT = 0.1; this.#chasePath(t); }
      else if (f.path.length === 1) { f.path[0].x = t.x; f.path[0].z = t.z; }
    }
    if (!f.path) { f.speed = 0; return; }
    let t = dd, guard = 0;
    while (t > 1e-9 && f.path && guard++ < 50) {
      const p = f.path[f.pi];
      if (!p) { this.#arrived(); break; }
      const d = dist(f.x, f.z, p.x, p.z);
      if (d > 0.01) f.yaw = Math.atan2(p.x - f.x, p.z - f.z);
      const v = (f.speed = this.fleetSpeed(f.yaw)), need = d / v;
      if (need <= t) { f.x = p.x; f.z = p.z; t -= need; g.profile.stats.dist += d; f.pi++; if (f.pi >= f.path.length) { if (f.dest && f.dest.kind === 'token') { f.path = null; break; } this.#arrived(); break; } }
      else { f.x += ((p.x - f.x) / d) * v * t; f.z += ((p.z - f.z) / d) * v * t; g.profile.stats.dist += v * t; t = 0; }
    }
  }
  #arrived() {
    const g = this.g, f = this.fleet, d = f.dest;
    f.path = null; f.dest = null; f.speed = 0;
    g.emit('course', null);
    if (!d) return;
    if (d.kind === 'port') { const p = g.world.portById[d.id]; f.at = p.id; f.yaw = p.dir; g.arriveAt(p); }
    else if (d.kind === 'poi') { const q = this.pois.find((x) => x.id === d.id); if (q) { this.hold = { poi: q }; g.emit('seaEvent', q.kind, q); } }
    else if (d.kind === 'dig') { const m = g.diggable(); if (m) g.emit('digSite', m); }
  }
  #weather(dd) {
    const g = this.g, st = g.env.storm;
    if (st > 0.45) {
      if (!this.inStorm) { this.inStorm = true; g.toast('Шторм! Ход падает, паруса треплет', 'bad'); }
      for (const s of g.squad) {
        if (!s.stats.storm) s.sails = Math.max(Math.min(s.sails, s.stats.sails * 0.35), s.sails - s.stats.sails * 0.07 * st * dd);
        s.hull = Math.max(Math.min(s.hull, s.stats.hull * 0.4), s.hull - s.stats.hull * 0.02 * st * dd);
      }
    } else if (st < 0.25) this.inStorm = false;
  }

  // ————— Чужие эскадры —————
  token(id) { return this.tokens.find((t) => t.id === id) || null; }
  spawn(kind, o) {
    const t = { id: this.seq++, kind, nation: 'traders', ships: [], x: 0, z: 0, yaw: 0, path: null, pi: 0, dest: null, at: null, hx: o.x, hz: o.z, cd: 0, wait: 0, think: this.g.rng.next() * 0.1, cargo: {}, chase: null, prey: null, aggr: this.g.rng.next(), ...o };
    this.tokens.push(t); return t;
  }
  remove(t) {
    const i = this.tokens.indexOf(t);
    if (i >= 0) this.tokens.splice(i, 1);
    t.gone = true;
    if (this.fleet.dest && this.fleet.dest.kind === 'token' && this.fleet.dest.id === t.id) this.stop();
    if (this.hold && this.hold.token === t) this.hold = null;
    this.g.emit('tokenGone', t);
  }
  tokenSpeed(t, yaw = t.yaw) {
    let v = Infinity;
    for (const e of t.ships) { const c = SHIPS[e.cls]; v = Math.min(v, c.vmax * (0.45 + 0.55 * e.sp) * windK(this.g.env, c.rig, yaw, c.fx?.upwind || 0)); }
    return (isFinite(v) ? v : 8) * CRUISE * (t.kind === 'hunter' || t.hot ? 1.02 : 0.93) * (1 - 0.3 * this.g.env.stormAt(t.x, t.z));
  }
  tokenPower(t) { let p = 0; for (const e of t.ships) p += classPower(SHIPS[e.cls], e.hp, e.cr) * (e.elite ? 1.3 : 1) * (0.85 + 0.4 * (e.skill ?? 0.4)); return p; }
  fleetPower() { let p = 0; for (const s of this.g.squad) if (s.state === 'ok') p += shipPower(s); return p; }
  visible(t) {
    if (t.wait > 0 || t.gone) return false;
    const f = this.fleet, d = dist(t.x, t.z, f.x, f.z);
    return d < this.sight() || (t.known || 0) >= this.g.day || (t.chase === 'fleet' && d < this.sight() * 1.25);
  }
  // Кем эскадра приходится игроку: 'foe' — нападёт сама, 'prey' — бежит, 'calm'
  stance(t) {
    const g = this.g;
    if (t.hot) return 'foe';
    if (t.kind === 'pirate' || t.kind === 'bounty' || t.kind === 'elite' || t.kind === 'hunter') return g.nationHostile('pirates') || t.kind !== 'pirate' ? 'foe' : 'calm';
    if (t.kind === 'patrol' || t.kind === 'invasion') return g.nationHostile(t.nation) ? 'foe' : 'calm';
    return 'calm';
  }
  describe(t) {
    const g = this.g, n = NATIONS[t.nation], lead = t.ships[0], P = g.world.portById;
    const title = t.name || { merchant: t.nation === 'traders' ? 'Вольный купец' : `${n.adj} купец`, patrol: `Патруль ${n.gen}`, pirate: 'Пираты', hunter: 'Охотники за головами', smuggler: 'Контрабандист', fisher: 'Рыбаки', convoy: 'Серебряный караван', invasion: `Эскадра ${n.gen}`, elite: lead.cap, bounty: lead.cap }[t.kind];
    const cnt = {}; for (const e of t.ships) cnt[SHIPS[e.cls].name] = (cnt[SHIPS[e.cls].name] || 0) + 1;
    const ships = Object.entries(cnt).map(([k, v]) => (v > 1 ? `${k} ×${v}` : k)).join(', ');
    const r = this.tokenPower(t) / Math.max(1, this.fleetPower());
    const power = r < 0.45 ? 'намного слабее вас' : r < 0.8 ? 'слабее вас' : r < 1.25 ? 'вам ровня' : r < 2 ? 'сильнее вас' : 'намного сильнее вас';
    let doing = '';
    if (t.chase === 'fleet') doing = 'идёт на перехват!';
    else if (this.hailed(t)) doing = 'ложится в дрейф и ждёт вас';
    else if (t.kind === 'merchant' || t.kind === 'smuggler' || t.kind === 'convoy') doing = t.dest && P[t.dest] ? `идёт в порт ${P[t.dest].name}` : 'ложится на курс';
    else if (t.kind === 'invasion') doing = t.target && P[t.target] ? `идёт на штурм: ${P[t.target].name}` : '';
    else if (t.kind === 'patrol') doing = t.prey ? 'гонится за кем-то' : 'патрулирует';
    else if (t.kind === 'pirate') doing = t.prey ? 'гонится за добычей' : 'рыщет в поисках добычи';
    else if (t.kind === 'fisher') doing = 'ловят рыбу';
    else if (t.kind === 'hunter') doing = 'ищут вас';
    return { title, ships, power, ratio: r, doing, speed: this.tokenSpeed(t) / CRUISE };
  }
  #ship(cls, nation, o = {}) {
    const rng = this.g.rng;
    return { cls, name: rng.pick(SHIP_NAMES[nation] || SHIP_NAMES.traders), cap: rng.pick(CAPTAIN_NAMES[nation] || CAPTAIN_NAMES.traders), hp: 1, sp: 1, cr: rng.range(0.5, 0.8), skill: rng.range(0.25, 0.5) + this.g.difficulty.skill, ...o };
  }
  #tier(mid, max = 7) { return clamp(Math.round(mid + this.g.rng.gauss() * 0.8), 1, max); }
  // Состав эскадры по роду занятий
  fleetOf(kind, nation, tier) {
    const g = this.g, rng = g.rng, out = [], best = Math.max(...g.squad.map((s) => s.cls.tier));
    if (kind === 'merchant') {
      const t = this.#tier(tier + 0.3, 6), c = pickClass(rng, nation, 'trade', t, 6);
      out.push(this.#ship(c, nation, { role: 'merchant', cr: rng.range(0.4, 0.6), skill: rng.range(0.15, 0.4) + g.difficulty.skill }));
      if (SHIPS[c].tier >= 3 && rng.chance(0.3)) out.push(this.#ship(pickClass(rng, nation, 'trade', t - 1, 6), nation, { role: 'merchant', cr: 0.5 }));
      if (SHIPS[c].tier >= 3 && rng.chance(0.45)) out.push(this.#ship(pickClass(rng, nation === 'traders' ? rng.pick(CROWNS) : nation, 'war', clamp(SHIPS[c].tier - 1, 1, 4), 5), nation, { role: 'escort', cr: 0.7 }));
    } else if (kind === 'patrol') {
      const t = this.#tier(tier + 0.5, 7), c = pickClass(rng, nation, 'war', t, 7);
      out.push(this.#ship(c, nation, { role: 'patrol', cr: rng.range(0.65, 0.9), skill: rng.range(0.4, 0.65) + g.difficulty.skill }));
      if (SHIPS[c].tier >= 3 && rng.chance(0.5 * NATION_TRAITS[nation].navy)) out.push(this.#ship(pickClass(rng, nation, 'war', SHIPS[c].tier - 1, 6), nation, { role: 'patrol', cr: 0.75, skill: 0.45 + g.difficulty.skill }));
    } else if (kind === 'pirate' || kind === 'hunter') {
      const cap = Math.min(6, tier + 1, best + 1), t = this.#tier(tier + (kind === 'hunter' ? 0.6 : -0.2), cap), c = pickClass(rng, 'pirates', 'war', t, cap);
      const sail = rng.pick(PSAIL), o = { role: 'pirate', cr: rng.range(0.55, 0.85), sail, hullc: rng.chance(0.5) ? 'dark' : 'oak', kind: rng.weighted([['cannon', 5], ['carronade', 2], ['culverin', 1]]) };
      out.push(this.#ship(c, 'pirates', o));
      if (tier >= 2 && rng.chance(kind === 'hunter' ? 0.85 : 0.3)) out.push(this.#ship(pickClass(rng, 'pirates', 'war', clamp(SHIPS[c].tier - 1, 1, 4), Math.min(5, cap)), 'pirates', { ...o, cr: 0.7 }));
    } else if (kind === 'smuggler') out.push(this.#ship(pickClass(rng, 'pirates', 'mix', clamp(tier - 1, 1, 3), 3), 'pirates', { role: 'merchant', cr: 0.6, sail: 'ochre' }));
    else if (kind === 'fisher') out.push(this.#ship(rng.pick(['tartane', 'tartane', 'pink', 'felucca']), 'traders', { role: 'merchant', cr: 0.3, skill: 0.1, fisher: true }));
    else if (kind === 'convoy') {
      const t = clamp(tier + 1, 4, 6);
      out.push(this.#ship(t >= 6 ? 'manila' : 'galleon', 'spain', { role: 'merchant', cr: 0.7 }), this.#ship('galleon', 'spain', { role: 'merchant', cr: 0.7 }));
      out.push(this.#ship(pickClass(rng, 'spain', 'war', t, 6), 'spain', { role: 'escort', cr: 0.85, skill: 0.6 }), this.#ship(pickClass(rng, 'spain', 'war', t - 1, 6), 'spain', { role: 'escort', cr: 0.8, skill: 0.55 }));
    } else if (kind === 'invasion') {
      const t = clamp(tier + 1, 3, 6);
      for (let i = 0; i < 3; i++) out.push(this.#ship(pickClass(rng, nation, 'war', t - (i ? 1 : 0), 6), nation, { role: 'patrol', cr: 0.85, skill: 0.55 + g.difficulty.skill }));
    }
    return out;
  }
  cargoFor(t, port) {
    const g = this.g, rng = g.rng, out = {};
    let cap = 0; for (const e of t.ships) if (e.role === 'merchant') cap += SHIPS[e.cls].cargo;
    const pool = t.kind === 'smuggler' ? ['contraband', 'contraband', 'rum', 'weapons', 'tobacco'] : t.kind === 'convoy' ? ['silver', 'silver', 'cocoa', 'spice'] : t.kind === 'pirate' ? ['rum', 'powder', 'weapons', 'sugar', 'tobacco', 'cloth'] : t.ships[0].fisher ? ['food'] : port ? port.prod.concat(portGoods(port).filter((x) => x !== 'contraband')) : ['food', 'rum', 'sugar'];
    let left = Math.round(cap * (t.kind === 'pirate' ? rng.range(0.1, 0.3) : rng.range(0.45, 0.85)));
    for (let i = 0; i < 3 && left > 0; i++) { const good = rng.pick(pool), q = Math.min(left, Math.ceil(left * rng.range(0.4, 0.8))); out[good] = (out[good] || 0) + q; left -= q; }
    return out;
  }

  #stepTokens(dd) {
    const g = this.g;
    for (let i = this.tokens.length - 1; i >= 0; i--) {
      const t = this.tokens[i];
      if (t.cd > 0) t.cd -= dd;
      if (t.life != null && (t.life -= dd) <= 0 && t.chase !== 'fleet') { this.remove(t); continue; }
      if (t.wait > 0) { t.wait -= dd; if (t.wait <= 0) { t.cargo = this.cargoFor(t, g.world.portById[t.at]); t.robbed = false; for (const e of t.ships) { e.hp = Math.min(1, e.hp + 0.4); e.sp = 1; } } continue; }
      t.think -= dd;
      if (t.think <= 0) { t.think = 0.09 + g.rng.next() * 0.03; this.#think(t); }
      this.#moveToken(t, dd);
      if (t.prey) { const q = this.token(t.prey); if (q && q.wait <= 0 && dist(t.x, t.z, q.x, q.z) < CONTACT * 0.8) this.#npcFight(t, q); }
    }
  }
  #moveToken(t, dd) {
    if (!t.path || this.hailed(t)) return;
    let left = dd, guard = 0;
    while (left > 1e-9 && t.path && guard++ < 50) {
      const p = t.path[t.pi];
      if (!p) { t.path = null; break; }
      const d = dist(t.x, t.z, p.x, p.z);
      if (d > 0.01) t.yaw = Math.atan2(p.x - t.x, p.z - t.z);
      const v = this.tokenSpeed(t, t.yaw) * (t.slow || 1), need = d / v;
      if (need <= left) { t.x = p.x; t.z = p.z; left -= need; t.pi++; if (t.pi >= t.path.length) { t.path = null; this.#tokenArrived(t); } }
      else { t.x += ((p.x - t.x) / d) * v * left; t.z += ((p.z - t.z) / d) * v * left; left = 0; }
    }
  }
  #tokenArrived(t) {
    const g = this.g;
    if (t.chase || t.prey) return;
    if (t.kind === 'merchant' || t.kind === 'smuggler') { if (t.dest) { t.at = t.dest; t.dest = null; t.wait = g.rng.range(0.8, 2.4); } }
    else if (t.kind === 'convoy') { if (t.leg >= 1) this.remove(t); else { t.leg = 1; t.at = t.dest; t.dest = null; t.wait = 1; } }
    else if (t.kind === 'invasion') { g.invasionArrived(t); this.remove(t); }
  }
  #steer(t, x, z) {
    const w = this.g.world;
    if (w.clearLine(t.x, t.z, x, z)) { t.path = [{ x, z }]; t.pi = 0; }
    else { const p = w.findPath(t.x, t.z, x, z); t.path = p; t.pi = p ? Math.min(1, p.length - 1) : 0; }
  }
  // Готова ли эскадра сама навязать игроку встречу
  wantsFleet(t) {
    const g = this.g;
    if (g.profile.story === 0 || t.cd > 0) return false;
    if (t.hot) return true;
    if (t.kind === 'pirate') return g.nationHostile('pirates') && this.tokenPower(t) > this.fleetPower() * (0.6 + 0.5 * (1 - t.aggr));
    // Патруль храбрее пиратов, но на эскадру вдвое сильнее себя не полезет. Досмотр — другое дело: там за ним закон
    if (t.kind === 'patrol' || t.kind === 'invasion') return (g.nationHostile(t.nation) && this.tokenPower(t) > this.fleetPower() * 0.45) || (!!t.nosy && t.kind === 'patrol' && !t.checked && g.contrabandSeen() > 0);
    if (t.kind === 'hunter' || t.kind === 'elite' || t.kind === 'bounty') return true;
    return false;
  }
  #think(t) {
    const g = this.g, f = this.fleet, dF = dist(t.x, t.z, f.x, f.z), free = !g.docked && this.grace <= 0;
    if (t.chase === 'fleet') {
      if (!free || dF > (t.kind === 'hunter' ? 900 : 380) || !this.wantsFleet(t)) { t.chase = null; t.path = null; }
      else { this.#steer(t, f.x, f.z); return; }
    } else if (free && dF < (t.kind === 'hunter' ? 700 : t.kind === 'elite' ? 120 : 180) * (1 - 0.35 * g.env.fog) && this.wantsFleet(t)) {
      t.chase = 'fleet'; t.prey = null; this.#steer(t, f.x, f.z);
      if (this.visible(t)) g.emit('spotted', t);
      return;
    }
    // Слабые пираты и вражеские патрули сторонятся сильного капитана
    if ((t.kind === 'pirate' ? g.nationHostile('pirates') : t.kind === 'patrol' && g.nationHostile(t.nation)) && !t.story && free && dF < 150 && this.tokenPower(t) < this.fleetPower() * (t.kind === 'pirate' ? 0.5 : 0.4) && !t.prey) {
      const a = Math.atan2(t.x - f.x, t.z - f.z) + g.rng.range(-0.5, 0.5), x = clamp(t.x + Math.sin(a) * 200, -WORLD_HALF + 90, WORLD_HALF - 90), z = clamp(t.z + Math.cos(a) * 200, -WORLD_HALF + 90, WORLD_HALF - 90);
      if (g.world.navOk(x, z)) { this.#steer(t, x, z); return; }
    }
    switch (t.kind) {
      case 'merchant': case 'smuggler': case 'convoy': case 'invasion':
        if (!t.path) this.#route(t);
        return;
      case 'patrol': case 'pirate': {
        if (t.prey) { const q = this.token(t.prey); if (!q || q.wait > 0 || dist(t.x, t.z, q.x, q.z) > 280) t.prey = null; else { this.#steer(t, q.x, q.z); return; } }
        if (t.cd <= 0) { const q = this.#findPrey(t); if (q) { t.prey = q.id; this.#steer(t, q.x, q.z); return; } }
        if (!t.path) this.#roam(t, t.kind === 'patrol' ? 330 : 280);
        return;
      }
      case 'hunter': if (!t.path) this.#roam(t, 300); return;
      case 'fisher': if (!t.path && g.rng.chance(0.3)) this.#roam(t, 75); return;
      case 'elite': case 'bounty': if (!t.path && g.rng.chance(0.4)) this.#roam(t, t.kind === 'elite' ? 60 : 130); return;
    }
  }
  #findPrey(t) {
    const g = this.g; let best = null, bd = 175;
    for (const q of this.tokens) {
      if (q === t || q.wait > 0 || q.cd > 0.5) continue;
      const ok = t.kind === 'pirate' ? (q.kind === 'merchant' || q.kind === 'fisher') && !q.robbed
        : q.kind === 'pirate' || q.kind === 'hunter' || (q.nation !== t.nation && CROWNS.includes(q.nation) && g.atWar(t.nation, q.nation) && (q.kind === 'patrol' || q.kind === 'invasion' || q.kind === 'merchant'));
      if (!ok || q.hot || q.quest) continue;
      const d = dist(t.x, t.z, q.x, q.z);
      if (d < bd && this.tokenPower(q) < this.tokenPower(t) * 1.25) { bd = d; best = q; }
    }
    return best;
  }
  #npcFight(a, b) {
    const g = this.g, rng = g.rng, pa = this.tokenPower(a) * rng.range(0.7, 1.3), pb = this.tokenPower(b) * rng.range(0.7, 1.3);
    const [win, lose] = pa >= pb ? [a, b] : [b, a], k = clamp(0.25 + 0.5 * (Math.min(pa, pb) / Math.max(pa, pb)), 0.2, 0.8);
    for (const e of win.ships) { e.hp = Math.max(0.3, e.hp - k * rng.range(0.2, 0.6)); e.sp = Math.max(0.4, e.sp - k * rng.range(0.1, 0.5)); }
    win.cd = 1.5; win.prey = null; win.path = null; a.prey = null; b.prey = null;
    const seen = this.visible(lose) || this.visible(win), x = lose.x, z = lose.z;
    const robbed = lose.kind === 'merchant' && win.kind === 'pirate' && rng.chance(0.55);
    if (robbed) { lose.cargo = {}; lose.cd = 2; lose.robbed = true; for (const e of lose.ships) e.hp = Math.max(0.35, e.hp - 0.3); }
    else { if (rng.chance(0.7)) this.addPoi('wreck', x, z, 7); this.remove(lose); }
    if (seen) g.emit('seaNews', { win: this.describe(win).title, lose: this.describe(lose).title, robbed, x, z });
  }
  // Маршрут порт → порт. Пути между портами считаются один раз.
  portPath(a, b) {
    const key = `${a}>${b}`;
    if (!this.routes.has(key)) {
      const P = this.g.world.portById, p = this.g.world.findPath(P[a].dockX, P[a].dockZ, P[b].dockX, P[b].dockZ);
      this.routes.set(key, p); this.routes.set(`${b}>${a}`, p ? [...p].reverse() : null);
    }
    return this.routes.get(key);
  }
  #route(t) {
    const g = this.g, rng = g.rng, W = g.world;
    let list;
    if (t.kind === 'invasion') list = [W.portById[t.target]];
    else if (t.kind === 'convoy') list = [W.portById[t.leg >= 1 ? 'esteban' : t.via]];
    else if (t.kind === 'smuggler') list = W.ports.filter((p) => p.nation === 'pirates' && p.id !== t.at);
    else list = W.ports.filter((p) => p.id !== t.at && p.kind !== 'cove' && p.kind !== 'mission' && p.nation !== 'pirates' && (t.nation === 'traders' || p.nation === t.nation || p.nation === 'traders' || !g.atWar(p.nation, t.nation)) && dist(t.x, t.z, p.dockX, p.dockZ) < 1700);
    list = list.filter(Boolean);
    if (!list.length) { this.remove(t); return; }
    const d = rng.weighted(list.map((p) => [p, 1 / (300 + dist(t.x, t.z, p.dockX, p.dockZ))]));
    let path = t.at && dist(t.x, t.z, W.portById[t.at].dockX, W.portById[t.at].dockZ) < 5 ? this.portPath(t.at, d.id) : W.findPath(t.x, t.z, d.dockX, d.dockZ);
    if (!path) { this.remove(t); return; }
    t.path = path; t.pi = Math.min(1, path.length - 1); t.dest = d.id;
  }
  #roam(t, r) {
    const g = this.g, w = g.world.openWater(g.rng, t.hx, t.hz, r * 0.2, r, 12);
    if (w) this.#steer(t, w.x, w.z);
  }

  // ————— Население моря —————
  seed() {
    for (let i = 0; i < 60; i++) this.#populate(true);
    for (const t of this.tokens) if (t.wait > 0 && (t.kind === 'merchant' || t.kind === 'smuggler')) {
      // Разбрасываем торговцев по маршрутам, чтобы море не было пустым в первый день
      t.wait = 0; t.cargo = this.cargoFor(t, this.g.world.portById[t.at]); this.#route(t);
      if (t.path) { let left = this.g.rng.next() * this.g.world.pathLength(t.x, t.z, t.path); while (left > 0 && t.path[t.pi]) { const p = t.path[t.pi], d = dist(t.x, t.z, p.x, p.z); if (d <= left) { t.x = p.x; t.z = p.z; left -= d; if (t.pi >= t.path.length - 1) break; t.pi++; } else { t.x += ((p.x - t.x) / d) * left; t.z += ((p.z - t.z) / d) * left; left = 0; } } }
    }
  }
  count(kind, nation) { let n = 0; for (const t of this.tokens) if (t.kind === kind && (!nation || t.nation === nation)) n++; return n; }
  #populate(init) {
    const g = this.g, rng = g.rng, W = g.world, f = this.fleet, tier = g.threatTier(), day = g.day;
    const far = (x, z, d = 330) => init || dist(x, z, f.x, f.z) > d;
    if (this.count('merchant') < 11) {
      const ports = W.ports.filter((p) => p.kind !== 'cove' && p.kind !== 'mission' && p.nation !== 'pirates' && far(p.dockX, p.dockZ, 120)), p = rng.pick(ports);
      if (p) { const nation = rng.chance(0.3) || !CROWNS.includes(p.nation) ? (rng.chance(0.5) ? 'traders' : rng.pick(CROWNS)) : p.nation; this.spawn('merchant', { nation, ships: this.fleetOf('merchant', nation, tier), x: p.dockX, z: p.dockZ, at: p.id, wait: rng.range(0.05, 1.2) }); }
      return;
    }
    for (const n of CROWNS) {
      const want = Math.round(2 * NATION_TRAITS[n].navy) + (g.profile.wars.some((w) => w.includes(n)) ? 1 : 0);
      if (this.count('patrol', n) >= want) continue;
      const home = rng.pick(W.ports.filter((p) => p.nation === n)), w = home && W.openWater(rng, home.dockX, home.dockZ, 90, 300, 20);
      if (w && far(w.x, w.z)) this.spawn('patrol', { nation: n, ships: this.fleetOf('patrol', n, tier), x: w.x, z: w.z, hx: home.dockX + home.dx * 150, hz: home.dockZ + home.dz * 150, home: home.id, nosy: rng.chance(0.55 * NATION_TRAITS[n].customs) });
      return;
    }
    if (this.count('pirate') < 5 + (g.profile.difficulty === 'hard' ? 2 : g.profile.difficulty === 'easy' ? -1 : 0)) {
      const lairs = W.ports.filter((p) => p.nation === 'pirates'), caps = W.ports.filter((p) => p.kind === 'capital');
      for (let k = 0; k < 8; k++) {
        const base = rng.chance(0.4) ? rng.pick(lairs) : null, w = base ? W.openWater(rng, base.dockX, base.dockZ, 120, 380, 20) : W.openWater(rng, rng.range(-1300, 1300), rng.range(-1300, 1300), 0, 200, 20);
        if (!w || !far(w.x, w.z, 420) || caps.some((c) => dist(w.x, w.z, c.dockX, c.dockZ) < 520)) continue;
        const t = this.spawn('pirate', { nation: 'pirates', ships: this.fleetOf('pirate', 'pirates', tier), x: w.x, z: w.z });
        t.cargo = this.cargoFor(t, null); break;
      }
      return;
    }
    if (this.count('smuggler') < 2) { const p = rng.pick(W.ports.filter((q) => q.nation === 'pirates')); if (far(p.dockX, p.dockZ, 120)) this.spawn('smuggler', { nation: 'pirates', ships: this.fleetOf('smuggler', 'pirates', tier), x: p.dockX, z: p.dockZ, at: p.id, wait: rng.range(0.05, 1) }); return; }
    if (this.count('fisher') < 5) {
      const spots = W.ports.filter((p) => p.kind === 'village' || p.kind === 'colony'), p = rng.pick(spots), w = W.openWater(rng, p.dockX + p.dx * 90, p.dockZ + p.dz * 90, 0, 90, 20);
      if (w && far(w.x, w.z, 200) && !this.tokens.some((t) => t.kind === 'fisher' && t.home === p.id)) { const t = this.spawn('fisher', { nation: 'traders', ships: this.fleetOf('fisher', 'traders', 1), x: w.x, z: w.z, home: p.id }); t.cargo = { food: rng.int(6, 14) }; }
      return;
    }
    if (!this.count('convoy') && day >= this.convoyDay && !init) {
      this.convoyDay = day + rng.int(24, 36);
      const a = W.portById.dorado, b = rng.pick(['esperanza', 'dorado']);
      if (a.nation === 'spain' && far(a.dockX, a.dockZ, 200)) { const t = this.spawn('convoy', { nation: 'spain', ships: this.fleetOf('convoy', 'spain', tier), x: a.dockX, z: a.dockZ, at: 'dorado', via: b === 'dorado' ? 'esperanza' : b, leg: 0, wait: 0.3 }); t.cargo = this.cargoFor(t, null); g.emit('rumor', 'Из Пуэрто-Дорадо вышел серебряный караван'); }
      return;
    }
    if (!init && g.profile.story > 0) for (const n of CROWNS) {
      if (g.profile.rep[n] >= -55 || this.tokens.some((t) => t.kind === 'hunter' && t.nation === n) || day < (this.hunterDay[n] || 0)) continue;
      this.hunterDay[n] = day + rng.int(12, 18);
      const home = W.nearestPort(f.x, f.z, (p) => p.nation === n), w = home && W.openWater(rng, home.dockX, home.dockZ, 60, 200, 20);
      if (w && far(w.x, w.z, 260)) { this.spawn('hunter', { nation: n, name: `Каратели ${NATIONS[n].gen}`, ships: this.fleetOf('patrol', n, tier + 1), x: w.x, z: w.z, life: 30 }); g.toast(`${NATIONS[n].name} выслала за вами карателей`, 'bad'); }
      return;
    }
  }
  spawnInvasion(nation, port) {
    const g = this.g, cap = g.world.ports.find((p) => p.kind === 'capital' && p.nation === nation);
    if (!cap) return null;
    return this.spawn('invasion', { nation, ships: this.fleetOf('invasion', nation, g.threatTier()), x: cap.dockX, z: cap.dockZ, at: cap.id, target: port.id, known: g.day + 40 });
  }
  // Засада или погоня: эскадра появляется рядом и сразу идёт на игрока
  spawnHot(kind, ships, o = {}) {
    const g = this.g, f = this.fleet, w = g.world.openWater(g.rng, f.x, f.z, o.r0 ?? 110, o.r1 ?? 170, 60) || { x: f.x + 100, z: f.z };
    const t = this.spawn(kind, { nation: 'pirates', ships, x: w.x, z: w.z, hot: true, chase: 'fleet', life: 6, ...o });
    this.#steer(t, f.x, f.z); return t;
  }

  // ————— Находки —————
  addPoi(kind, x, z, life = 8) { const q = { id: this.seq++, kind, x, z, life }; this.pois.push(q); return q; }
  removePoi(q) { const i = this.pois.indexOf(q); if (i >= 0) this.pois.splice(i, 1); if (this.hold && this.hold.poi === q) this.hold = null; }
  #stepPois() {
    const g = this.g, f = this.fleet;
    for (let i = this.pois.length - 1; i >= 0; i--) { const q = this.pois[i]; q.life -= 0.25; if (q.life <= 0 && !(f.dest && f.dest.id === q.id)) this.pois.splice(i, 1); }
    if (g.profile.story === 0 || this.pois.length >= 3 || !g.rng.chance(0.07)) return;
    const w = g.world.openWater(g.rng, f.x + Math.sin(f.yaw) * 160, f.z + Math.cos(f.yaw) * 160, 60, 260, 20);
    if (w && dist(w.x, w.z, f.x, f.z) > 90) this.addPoi(g.rng.pick(SEA_EVENT_LIST), w.x, w.z, g.rng.range(6, 12));
  }

  // ————— Встречи —————
  #contacts() {
    const g = this.g, f = this.fleet;
    if (g.docked || this.hold || g.mode !== 'map') return;
    if (f.dest && f.dest.kind === 'token') { const t = this.token(f.dest.id); if (t && t.wait <= 0 && dist(f.x, f.z, t.x, t.z) < CONTACT) return this.#meet(t, false); }
    for (const t of this.tokens) if (t.chase === 'fleet' && t.wait <= 0 && dist(f.x, f.z, t.x, t.z) < CONTACT) return this.#meet(t, true);
  }
  #meet(t, forced) {
    const f = this.fleet;
    // Нас перехватили по дороге: запоминаем, куда шли, чтобы после встречи лечь на прежний курс
    const last = f.path && f.path[f.path.length - 1];
    this.resume = forced && last && f.dest && f.dest.kind !== 'token' ? { x: last.x, z: last.z, dest: f.dest } : null;
    f.path = null; f.dest = null; f.speed = 0; this.waiting = false;
    this.hold = { token: t, forced };
    this.g.emit('course', null); this.g.emit('encounter', this.hold);
  }
  release(grace = 0) {
    this.hold = null; this.grace = Math.max(this.grace, grace);
    const r = this.resume, g = this.g, f = this.fleet; this.resume = null;
    if (r && g.mode === 'map' && !g.docked && !f.path && !this.waiting && g.world.findPath(f.x, f.z, r.x, r.z) && this.setCourse(r.x, r.z, r.dest)) g.toast('Ложимся на прежний курс');
  }

  // ————— Сохранение —————
  serialize() {
    const f = this.fleet, r = (v) => Math.round(v * 10) / 10;
    return { fleet: { x: r(f.x), z: r(f.z), yaw: +f.yaw.toFixed(2), at: f.at }, seq: this.seq, convoyDay: this.convoyDay, hunterDay: this.hunterDay,
      tokens: this.tokens.map((t) => { const o = { ...t, x: r(t.x), z: r(t.z), yaw: +t.yaw.toFixed(2), path: null, pi: 0, chase: null, prey: null }; delete o.gone; return o; }),
      pois: this.pois.map((q) => ({ ...q, x: r(q.x), z: r(q.z) })) };
  }
  load(d) {
    const f = this.fleet;
    Object.assign(f, { x: d.fleet.x, z: d.fleet.z, yaw: d.fleet.yaw || 0, at: d.fleet.at || null, path: null, dest: null });
    this.seq = d.seq || 1; this.convoyDay = d.convoyDay ?? 18; this.hunterDay = d.hunterDay || {};
    this.tokens = (d.tokens || []).filter((t) => t.ships && t.ships.length && t.ships.every((e) => SHIPS[e.cls]));
    this.pois = d.pois || [];
  }
}
