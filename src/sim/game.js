// Ядро симуляции. Не знает ни о DOM, ни о three.js — его можно гонять в Node.
// Два режима: 'map' — флот идёт фишкой по карте, время в сутках (sim/seamap.js);
// 'battle' — корабли в 3D с честной физикой, время в секундах.
import { Emitter } from '../core/emitter.js';
import { RNG } from '../core/rng.js';
import { clamp, clamp01, dist, angleDiff, wrapAngle } from '../core/math.js';
import { World, WORLD_HALF } from './world.js';
import { WaveField } from './waves.js';
import { Env } from './env.js';
import { stepShip, helmsman, collideShips, lastContact, initBody } from './physics.js';
import { Combat, sideFor, sideNormal, SIDE_ARC } from './combat.js';
import { createShip, captainFx, restat, refreshShip, serializeShip, deserializeShip, cargoFree, shipPower, classPower, staffOfficer } from './ship.js';
import { stepAI, makeAI } from './ai.js';
import { Economy } from './economy.js';
import { Quests } from './quests.js';
import { PortService } from './port-service.js';
import { Boarding } from './boarding.js';
import { Crew } from './crew.js';
import { SeaMap } from './seamap.js';
import { Meet } from './encounter.js';
import { NATIONS, NATION_TRAITS, CROWNS, HOSTILE_REP, SHIP_NAMES, CAPTAIN_NAMES } from '../data/nations.js';
import { SHIPS, AMMO, CALIBERS } from '../data/ships.js';
import { GOODS } from '../data/goods.js';
import { PORTS, PORT_BY_ID, servicesOf } from '../data/ports.js';
import { SEA_EVENTS, ELITES } from '../data/story.js';
import { MAX_LEVEL, xpForLevel, PERK_BY_ID, PERKS, RELICS, RELIC_TREASURE, OFFICERS, OFFICER_MAX } from '../data/captain.js';

export const STEP = 1 / 60;
export const EXPLORE = 80; // размер клетки «разведанной» карты
export const EXN = Math.ceil((WORLD_HALF * 2) / EXPLORE);
const ESCAPE = 600;        // дальше этого чужой корабль выходит из боя
const STRAY_SHIP = 0.08;   // такую долю корпуса (или команды) мирному кораблю прощают, если целились не в него
const STRAY_FORT = 0.04;   // и такую долю прочности мирному форту
const r10 = (v) => Math.round(v / 10) * 10;
const DIFF = {
  easy: { taken: 0.55, skill: -0.14, name: 'Юнга' },
  normal: { taken: 0.8, skill: 0, name: 'Капитан' },
  hard: { taken: 1.1, skill: 0.15, name: 'Морской волк' },
};
export const DIFFICULTIES = DIFF;

export function newProfile(o = {}) {
  const nation = CROWNS.includes(o.nation) ? o.nation : 'england', rep = { england: 0, france: 0, spain: 0, holland: 0, pirates: -20, traders: 0 };
  rep[nation] = 20;
  const home = PORTS.find((p) => p.nation === nation && p.kind === 'capital');
  const known = { portofranco: true };
  for (const p of PORTS) if (p.nation === nation) known[p.id] = true;
  PORTS.filter((p) => p.kind === 'factory').sort((a, b) => dist(a.x, a.z, home.x, home.z) - dist(b.x, b.z, home.x, home.z)).slice(0, 2).forEach((p) => { known[p.id] = true; });
  const foe = { england: 'spain', spain: 'england', france: 'holland', holland: 'france' };
  // На каждый товар родного порта капитан с первого дня знает хотя бы одного покупателя
  for (const good of home.prod) {
    const buyers = PORTS.filter((p) => p.need.includes(good) && p.nation !== foe[nation] && p.nation !== 'pirates' && !p.hidden).sort((a, b) => dist(a.x, a.z, home.x, home.z) - dist(b.x, b.z, home.x, home.z));
    if (buyers.length && !buyers.some((p) => known[p.id])) known[buyers[0].id] = true;
  }
  return {
    v: 2, name: o.name || 'Капитан', nation, home: home.id, difficulty: o.difficulty || 'normal', gold: 900, xp: 0, level: 1, points: 0,
    perks: [], officers: [], offSeq: 1, relics: [], relicsOn: [], rep, items: { repair: 2, keg: 1 }, ammo: { double: 0, chain: 20, grape: 20, fire: 0, bomb: 0 }, tech: {},
    food: 8, morale: 70, drill: 10, atSea: 0, wounded: 0, unpaid: 0, letters: {}, license: {}, loan: null, deposit: null, owners: {}, convoy: [],
    story: 0, storyN: 0, contracts: [], tracked: 'story', maps: [], known, factories: {}, docked: [], costs: {}, elites: [], victory: false,
    wars: [[nation, foe[nation]].sort().join('|')], explored: '0'.repeat(EXN * EXN), lastPort: home.id,
    stats: { sunk: 0, captured: 0, profit: 0, dist: 0, treasure: 0, contracts: 0, defeats: 0, time: 0, days: 0, wages: 0, ports: 0, smuggled: 0 },
  };
}

export class Game extends Emitter {
  // seed задаёт архипелаг; rngSeed — случайности партии (без него берётся время, а тестам нужна повторяемость)
  constructor(seed = 1717, rngSeed) {
    super();
    this.rngSeed = rngSeed;
    this.world = new World(seed);
    this.ready = false;
  }
  #boot(profile) {
    this.profile = profile;
    this.rng = new RNG(this.rngSeed ?? ((Date.now() ^ 0x5bd1e995) >>> 0));
    this.waves = new WaveField(this.world);
    this.env = new Env(this.world, this.waves, this.rng);
    this.eco = new Economy(this.rng);
    this.combat = new Combat(this);
    this.quests = new Quests(this);
    this.port = new PortService(this);
    this.crew = new Crew(this);
    this.map = new SeaMap(this);
    this.meet = new Meet(this);
    this.ships = []; this.squad = []; this.floats = []; this.forts = [];
    this.player = null; this.target = null; this.fortTarget = null; this.targetManual = false;
    this.mode = 'map'; this.battle = null; this.docked = null; this.steered = 0; this.squadHold = false;
    this.inCombat = false; this.combatT = 0; this.grapple = null; this.grappleCd = 0; this.repairT = 0; this.repairCd = 0; this.kegCd = 0; this.defeatT = 0; this.acc = 0; this.scanT = 0; this.stormWarn = 0; this.nearFoe = null; this.nearFoeD = Infinity;
    this.difficulty = DIFF[profile.difficulty] || DIFF.normal;
    // Порты могли сменить флаг
    for (const p of this.world.ports) p.nation = PORT_BY_ID[p.id].nation;
    for (const id in profile.owners) if (this.world.portById[id] && NATIONS[profile.owners[id]]) this.world.portById[id].nation = profile.owners[id];
    this.refreshCaptain();
    for (const p of this.world.ports) if (p.fort > 0) {
      const hp = 900 * Math.pow(p.fort, 1.5);
      this.forts.push({ id: `fort-${p.id}`, port: p.id, nation: p.nation, level: p.fort, x: p.fortX, z: p.fortZ, y: this.world.height(p.fortX, p.fortZ), hp, hpMax: hp, guns: 2 + p.fort * 2, cal: [0, 12, 18, 24][p.fort], t: this.rng.range(0, 4), range: 175 + p.fort * 8, mad: false, downUntil: 0, vx: 0, vz: 0, yaw: 0 });
    }
  }
  newGame(opts = {}) {
    this.#boot(newProfile(opts));
    const p = this.profile, home = this.world.portById[p.home];
    const s = createShip('tartane', { nation: p.nation, role: 'player', name: opts.shipName || 'Старая калоша', guns: { kind: 'cannon', cal: 6 }, crewCount: 18, capFx: this.captainFxRaw });
    this.addToSquad(s); this.takeHelm(0, true);
    p.food = Math.ceil(this.crew.foodPerDay() * 14);
    this.map.placeAtPort(home);
    this.env.windDir = this.env.windTo = wrapAngle(home.dir + 2.2);
    this.env.stepMap(0, home.dockX, home.dockZ);
    this.map.seed();
    this.explore(home.dockX, home.dockZ);
    this.ready = true;
    this.quests.startTutorial();
    this.emit('start');
  }

  // ————— Капитан —————
  get now() { return this.env.day + this.env.clock; }
  get day() { return this.env.day; }
  get squadMax() { return 3 + this.captain.squad; }
  get fleet() { return this.map.fleet; }
  refreshCaptain() {
    const fx = (this.captainFxRaw = captainFx(this.profile)), g = (k) => fx[k] || 0;
    this.captain = { trade: g('trade'), yard: g('yard'), factory: g('factory'), factoryCost: g('factoryCost'), fear: g('fear'), squad: g('squad'), prize: g('prize'), officerK: g('officerK') };
    for (const s of this.squad || []) { s.extraFx = this.crew.shipFx(s); restat(s, fx); if (!s.player) s.skill = this.crew.shipSkill(s); }
    this.emit('captain');
  }
  addGold(n) { this.profile.gold = Math.max(0, Math.round(this.profile.gold + n)); this.emit('gold', this.profile.gold, n); }
  addXp(n) {
    const p = this.profile;
    n = Math.round(n); p.xp += n;
    if (this.battle) this.battle.sum.xp += n;
    while (p.level < MAX_LEVEL && p.xp >= xpForLevel(p.level)) { p.xp -= xpForLevel(p.level); p.level++; p.points++; this.emit('levelUp', p.level); }
    this.emit('xp');
  }
  addRep(nation, n) {
    const r = this.profile.rep;
    if (r[nation] == null || !n) return;
    const was = r[nation];
    r[nation] = clamp(was + n, -100, 100);
    if (was >= HOSTILE_REP && r[nation] < HOSTILE_REP) this.toast(`${NATIONS[nation].name}: вы объявлены врагом`, 'bad');
    this.emit('rep', nation, n);
  }
  canTakePerk(id) {
    const p = this.profile;
    if (p.points <= 0 || p.perks.includes(id)) return false;
    for (const b of Object.values(PERKS)) { const i = b.list.findIndex((x) => x.id === id); if (i >= 0) return b.list.slice(0, i).every((x) => p.perks.includes(x.id)); }
    return false;
  }
  takePerk(id) { if (!this.canTakePerk(id)) return false; this.profile.points--; this.profile.perks.push(id); this.refreshCaptain(); return true; }
  giveRelic(id) {
    const p = this.profile;
    if (p.relics.includes(id)) return false;
    p.relics.push(id);
    if (p.relicsOn.length < 2) p.relicsOn.push(id);
    this.refreshCaptain(); this.emit('relic', RELICS[id]); return true;
  }
  toggleRelic(id) {
    const p = this.profile, i = p.relicsOn.indexOf(id);
    if (!p.relics.includes(id)) return; // надеть можно только найденное
    if (i >= 0) p.relicsOn.splice(i, 1);
    else { if (p.relicsOn.length >= 2) p.relicsOn.shift(); p.relicsOn.push(id); }
    this.refreshCaptain();
  }
  // Сложность мира подстраивается под уровень и флагман
  threatTier() {
    const t = Math.max(...this.squad.map((s) => s.cls.tier));
    // Опыт капитана поднимает ставки, но не больше чем на класс выше его лучшего корабля
    return clamp(Math.round(t * 0.62 + this.profile.level * 0.24 + 0.1), 1, Math.min(6, t + 1));
  }
  toast(text, kind = '') { this.emit('toast', text, kind); }

  // ————— Отношения —————
  atWar(a, b) { return this.profile.wars.includes([a, b].sort().join('|')); }
  nationHostile(n) { return n === 'pirates' ? this.profile.rep.pirates < 20 : (this.profile.rep[n] ?? 0) < HOSTILE_REP; }
  hostile(a, b) {
    if (a.state === 'surrendered' || b.state === 'surrendered') return false;
    if (a.squad || b.squad) {
      if (a.squad && b.squad) return false;
      const o = a.squad ? b : a;
      if (o.quest && o.quest.ally) return false;
      return !!o.mad || this.nationHostile(o.nation);
    }
    if (a.role === 'dummy' || b.role === 'dummy') return false;
    // Подопечный купец заодно с нами: ему враг тот, кто враг нам
    const other = a.quest && a.quest.ally ? b : b.quest && b.quest.ally ? a : null;
    if (other) return !!other.mad || this.nationHostile(other.nation);
    if (a.nation === b.nation) return false;
    if (a.nation === 'pirates' || b.nation === 'pirates') return true;
    return this.atWar(a.nation, b.nation) && (a.role === 'patrol' || b.role === 'patrol' || a.role === 'escort' || b.role === 'escort');
  }
  // Каперский патент против державы n ещё в силе
  hasLetter(n) { return (this.profile.letters[n] || 0) >= this.day; }
  hasLicense(n) { return (this.profile.license[n] || 0) >= this.day; }

  // ————— Флот игрока —————
  addToSquad(s) {
    s.squad = true; s.role = 'player'; s.nation = this.profile.nation; s.tok = null; s.ent = null; s.mad = false;
    if (this.mode === 'battle' && this.player && s !== this.player) {
      const L = this.player; initBody(s, L.x - Math.sin(L.yaw) * 40 + 20, L.z - Math.cos(L.yaw) * 40, L.yaw);
    }
    this.squad.push(s);
    if (!this.ships.includes(s)) this.ships.push(s);
    s.extraFx = this.crew.shipFx(s);
    restat(s, this.captainFxRaw);
    this.#wire(s); this.#reslot(); this.emit('squad');
  }
  removeFromSquad(s) {
    const i = this.squad.indexOf(s);
    if (i < 0) return;
    this.crew.release(s);
    this.squad.splice(i, 1); this.removeShip(s); s.squad = false;
    if (s === this.player && this.squad.length) this.takeHelm(0, true); else this.#reslot();
    this.emit('squad');
  }
  replaceShip(old, s) {
    const i = this.squad.indexOf(old), was = old === this.player, cap = this.crew.captainOf(old);
    s.squad = true; s.role = 'player'; s.nation = this.profile.nation;
    initBody(s, old.x, old.z, old.yaw); this.#wire(s);
    if (cap) cap.post = s.uid;
    this.squad[i] = s; this.removeShip(old); this.ships.push(s); old.squad = false;
    if (was) this.takeHelm(i, true); else this.#reslot();
    this.refreshCaptain(); this.emit('squad');
  }
  #reslot() {
    let k = 1;
    for (const s of this.squad) {
      if (s === this.player) { s.ai = null; s.player = true; s.boost = 1; continue; }
      s.player = false;
      s.ai = makeAI('squad', { leader: this.player, slot: k++, aggr: 0.55, rangeK: 0.48 }); s.skill = this.crew.shipSkill(s);
    }
  }
  takeHelm(i, silent) {
    const s = this.squad[i];
    if (!s || s.state !== 'ok') return false;
    this.player = s; this.grapple = null;
    s.heading = s.yaw; this.#reslot();
    this.emit('helm', s, silent); return true;
  }
  #wire(s) {
    s.onGround = (v) => {
      if (this.env.time - (s.groundT ?? -9) < 0.9) return;
      s.groundT = this.env.time;
      const d = s.stats.hull * 0.0021 * v * v * 0.55 * s.stats.ground;
      // На учебном выходе мель только тормозит: новичок не должен разбить корабль, пока учится рулить
      if (!this.quests.tut) this.combat.damage(s, Math.min(d, s.stats.hull * 0.16), 0, 0, null);
      this.emit('ground', s, v);
    };
  }
  squadFree() { return this.squad.reduce((a, s) => a + cargoFree(s), 0); }
  squadCargo() { const o = {}; for (const s of this.squad) for (const k in s.cargo) if (s.cargo[k] > 0) o[k] = (o[k] || 0) + s.cargo[k]; return o; }
  cargoCount(g) { let n = 0; for (const s of this.squad) n += s.cargo[g] || 0; return n; }
  sealedCount(g) { let n = 0; for (const q of this.profile.contracts) if (q.sealed && q.good === g) n += q.qty; return n; }
  loadCargo(good, n) {
    let left = Math.floor(n);
    const order = [this.player, ...this.squad.filter((s) => s !== this.player)];
    for (const s of order) { const k = Math.min(left, Math.floor(cargoFree(s))); if (k > 0) { s.cargo[good] = (s.cargo[good] || 0) + k; left -= k; refreshShip(s); } if (left <= 0) break; }
    this.emit('cargo'); return Math.floor(n) - left;
  }
  takeCargo(good, n) {
    let left = n;
    for (const s of this.squad) { const k = Math.min(left, s.cargo[good] || 0); if (k > 0) { s.cargo[good] -= k; if (s.cargo[good] <= 0) delete s.cargo[good]; left -= k; refreshShip(s); } }
    this.emit('cargo'); return n - left;
  }
  dumpCargo(good, n) { const f = this.cargoCount(good) - this.sealedCount(good), k = Math.min(n, f); if (k > 0) this.takeCargo(good, k); return k; }
  // Контрабанда: потайные трюмы прячут часть груза от досмотра
  hiddenCap() { let n = 0; for (const s of this.squad) n += Math.floor(s.stats.cargo * s.stats.hidden); return n; }
  contrabandSeen() { return Math.max(0, this.cargoCount('contraband') - this.hiddenCap()); }

  // ————— Чужие корабли (только в бою) —————
  spawn(cls, o, ai) {
    o.name ||= this.rng.pick(SHIP_NAMES[o.nation] || SHIP_NAMES.traders);
    o.captain ||= this.rng.pick(CAPTAIN_NAMES[o.nation] || CAPTAIN_NAMES.traders);
    o.skill = clamp(o.skill ?? 0.4, 0.05, 1);
    const s = createShip(cls, o);
    s.ai = ai; s.sailSet = s.sailTarget = ai.mode === 'idle' ? 0 : 0.8;
    if (o.role === 'dummy') s.mad = true;
    if (o.gold == null) s.gold = Math.round(Math.pow(s.cls.tier, 1.75) * 130 * this.rng.range(0.6, 1.4) * (o.role === 'merchant' ? 1.3 : 1));
    this.#wire(s); this.ships.push(s); this.emit('spawn', s);
    return s;
  }
  removeShip(s) {
    const i = this.ships.indexOf(s);
    if (i >= 0) this.ships.splice(i, 1);
    if (s.state !== 'gone' && !s.squad) s.state = 'gone';
    if (this.target === s) { this.target = null; this.targetManual = false; }
    for (const o of this.ships) if (o.ai && o.ai.target === s) o.ai.target = null;
    this.emit('despawn', s);
  }
  // Куда идти тому, кому в бою делать нечего: торговцы — прочь от нас, военные кружат на месте
  newRoute(s) {
    const b = this.battle, pl = this.player, w = this.world;
    if (!b) return;
    if (s.ai.mode === 'route') {
      const a = Math.atan2(s.x - pl.x, s.z - pl.z);
      for (let i = 0; i < 12; i++) {
        const h = a + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.35, x = clamp(s.x + Math.sin(h) * 700, -WORLD_HALF + 100, WORLD_HALF - 100), z = clamp(s.z + Math.cos(h) * 700, -WORLD_HALF + 100, WORLD_HALF - 100);
        if (!w.navOk(x, z)) continue;
        const path = w.findPath(s.x, s.z, x, z);
        if (path) { s.ai.path = path; s.ai.pi = Math.min(1, path.length - 1); return; }
      }
      s.ai.path = [{ x: s.x + Math.sin(a) * 300, z: s.z + Math.cos(a) * 300 }]; s.ai.pi = 0; return;
    }
    const q = w.openWater(this.rng, b.x, b.z, 40, 170, 30);
    s.ai.path = q ? [{ x: q.x, z: q.z }] : null; s.ai.pi = 0;
  }
  arrived(s) { if (s.ai.mode === 'route' && !(this.battle && this.battle.locked)) this.#escape(s); else s.ai.path = null; }
  // Корабль вышел из боя живым: его эскадра остаётся на карте
  #escape(s) {
    const t = s.tok, b = this.battle;
    if (t) { this.#syncEntry(s); (t.left ||= []).push(s.ent); t.cargoLeft ||= {}; for (const k in s.cargo) t.cargoLeft[k] = (t.cargoLeft[k] || 0) + s.cargo[k]; }
    if (s.conv) { s.conv.hp = clamp(s.hull / s.stats.hull, 0.05, 1); s.conv.sp = clamp01(s.sails / s.stats.sails); }
    if (b && this.hostile(this.player, s)) b.sum.escaped++;
    this.emit('escaped', s);
    this.removeShip(s);
  }
  #syncEntry(s) { const e = s.ent; e.hp = clamp(s.hull / s.stats.hull, 0.05, 1); e.sp = clamp01(s.sails / s.stats.sails); e.cr = clamp(s.crew / s.stats.crew, 0.05, 1); }

  // ————— Бой —————
  // Переносит эскадру в 3D возле точки карты. Противников добавляет startBattle.
  enterBattle(x, z, o = {}) {
    const w = this.world, rng = this.rng;
    const at = w.openWater(rng, x, z, 0, o.spread ?? 50, 80) || w.openWater(rng, x, z, 30, 240, 300) || { x, z };
    const yaw = o.yaw ?? this.map.fleet.yaw;
    for (const s of [...this.ships]) if (!s.squad) this.removeShip(s);
    this.mode = 'battle'; this.docked = null;
    this.battle = { kind: o.kind || 'attack', x: at.x, z: at.z, tokens: o.tokens || [], port: o.port || null, locked: !!o.locked, t: 0, foes: 0, prizes: 0, nearD: Infinity, fort: false, canLeave: false, had: false, won: false,
      gold0: this.profile.gold, sum: { kind: o.kind || 'attack', sunk: 0, captured: 0, gold: 0, goods: {}, xp: 0, shipsLost: 0, tiers: 0, fought: false, escaped: 0, names: [] } };
    this.combat.clear(); this.floats.length = 0;
    this.target = null; this.fortTarget = null; this.targetManual = false; this.grapple = null; this.grappleCd = 0; this.repairT = 0; this.repairCd = 0; this.kegCd = 0;
    this.defeatT = 0; this.combatT = 0; this.inCombat = false; this.acc = 0; this.scanT = 0; this.nearFoe = null; this.nearFoeD = Infinity; this.steered = 0;
    this.#placeSquad(at.x, at.z, yaw);
    this.env.settle(at.x, at.z);
    for (const f of this.forts) { f.mad = false; f.stray = 0; f.strayTold = false; f.t = rng.range(2, 5); }
    this.emit('battleStart', this.battle);
    return this.battle;
  }
  #placeSquad(x, z, yaw) {
    const w = this.world, pl = this.player;
    initBody(pl, x, z, yaw);
    let k = 1;
    for (const s of this.squad) {
      if (s === pl) continue;
      const sg = k % 2 ? 1 : -1, row = Math.ceil(k / 2), gap = (pl.cls.L + s.cls.L) * 0.55 + 14;
      let px = x - Math.sin(yaw) * gap * 1.1 * row + Math.cos(yaw) * gap * 0.9 * row * sg, pz = z - Math.cos(yaw) * gap * 1.1 * row - Math.sin(yaw) * gap * 0.9 * row * sg;
      if (w.depth(px, pz) < s.cls.D + 2.5) { const q = w.openWater(this.rng, x, z, 25, 100, 80); if (q) { px = q.x; pz = q.z; } }
      initBody(s, px, pz, yaw); k++;
    }
    for (const s of this.squad) {
      s.reload = [0, 0]; s.chaser = 0; s.swivelT = 0; s.fire = 0; s.state = 'ok'; s.sailSet = s.sailTarget = 0.55; s.heading = yaw; s.manualRudder = null;
      s.crew0 = Math.round(s.crew); s.aggro.clear(); s.lastHit = -99; s.hurtBy = 0; s.boost = 1; refreshShip(s);
    }
    this.emit('sails', 0.55);
  }
  // Начинает бой с эскадрами карты. tokens[0] — главный противник, остальные подошли на шум.
  startBattle({ tokens = [], kind = 'attack', port = null, near = false, text = '', at = null } = {}) {
    const f = this.map.fleet, rng = this.rng;
    this.emit('autosave');
    this.map.hold = null; this.map.stop();
    const b = this.enterBattle(at ? at.x : f.x, at ? at.z : f.z, { kind, tokens, port, yaw: at ? at.yaw : undefined });
    const D = near ? 135 : 235;
    tokens.forEach((t, i) => {
      if (t.spot) return this.#spawnToken(t, t.spot.x, t.spot.z);
      const ang = dist(t.x, t.z, f.x, f.z) > 3 ? Math.atan2(t.x - f.x, t.z - f.z) : rng.range(0, 6.28), d = i ? D + 50 + 35 * i : D;
      this.#spawnToken(t, b.x + Math.sin(ang) * d, b.z + Math.cos(ang) * d);
    });
    this.profile.convoy.forEach((e, i) => this.#spawnConvoy(e, i));
    b.had = this.ships.some((s) => !s.squad && s.state === 'ok' && this.hostile(this.player, s));
    b.foes = this.ships.filter((s) => !s.squad && s.state === 'ok' && s.role !== 'dummy' && this.hostile(this.player, s)).length; // до первого осмотра моря, чтобы плашка боя не врала
    if (text) this.toast(text, 'bad');
    return b;
  }
  #spawnToken(t, cx, cz) {
    const w = this.world, rng = this.rng, pl = this.player;
    const at = w.openWater(rng, cx, cz, 0, 40, 60) || w.openWater(rng, cx, cz, 30, 150, 150) || { x: cx, z: cz };
    const foe = !!t.mad || this.map.stance(t) === 'foe', face = Math.atan2(pl.x - at.x, pl.z - at.z), n = t.ships.length;
    const hasWar = t.ships.some((e) => e.role !== 'merchant'), hold = (e) => SHIPS[e.cls].cargo;
    const traders = t.ships.filter((e) => e.role === 'merchant'), carriers = traders.length ? traders : t.ships, cap = carriers.reduce((a, e) => a + hold(e), 0) || 1;
    const made = [];
    let k = 0;
    delete t.left; delete t.cargoLeft;
    for (const e of t.ships) {
      const c = SHIPS[e.cls], merchant = e.role === 'merchant';
      const off = (k - (n - 1) / 2) * 46, back = merchant && hasWar ? 42 : 0;
      let x = at.x + Math.cos(face) * off - Math.sin(face) * back, z = at.z - Math.sin(face) * off - Math.cos(face) * back;
      if (w.depth(x, z) < c.D + 2.5) { x = at.x + rng.range(-14, 14); z = at.z + rng.range(-14, 14); }
      const yaw = !foe ? t.yaw || 0 : merchant ? face + Math.PI + rng.range(-0.5, 0.5) : face;
      const s = this.spawn(e.cls, { nation: t.nation, role: e.role || (t.nation === 'pirates' ? 'pirate' : 'patrol'), name: e.name, captain: e.cap, x, z, yaw, skill: e.skill, crew: e.cr, guns: e.guns || { kind: e.kind || 'cannon', cal: c.maxCal },
        mods: e.mods, sailColor: e.sail || (t.nation === 'pirates' ? 'black' : 'ecru'), hullColor: e.hullc, elite: e.elite, quest: e.quest ? { ...e.quest } : null, gold: e.gold }, makeAI('route', { aggr: 0.3 }));
      s.hull = Math.max(1, s.stats.hull * e.hp); s.sails = s.stats.sails * e.sp; s.tok = t; s.ent = e; s.mad = foe;
      if (carriers.includes(e)) { for (const good in t.cargo) { const q = Math.round((t.cargo[good] * hold(e)) / cap); if (q > 0) s.cargo[good] = q; } refreshShip(s); }
      made.push(s); k++;
    }
    // Роли в бою: купцы бегут, охрана держится при них; у военных первый ведёт, остальные в строю за ним
    const ward = made.find((s) => s.role === 'merchant'), war = made.filter((s) => s.role !== 'merchant');
    war.forEach((s, i) => {
      const e = s.ent;
      if (ward) s.ai = makeAI('escort', { leader: ward, slot: i + 1, aggr: 0.6, rangeK: 0.45 });
      else if (i === 0) { s.ai = makeAI(t.nation === 'pirates' ? 'hunt' : 'patrol', { aggr: e.aggr ?? rng.range(0.4, 0.85), rangeK: e.rangeK ?? rng.range(0.36, 0.58), mem: 40 }); if (foe && (t.chase === 'fleet' || t.hot || t.kind === 'elite' || t.kind === 'bounty')) s.ai.target = pl; }
      else s.ai = makeAI('escort', { leader: war[0], slot: i, aggr: 0.6, rangeK: 0.45 });
    });
  }
  #spawnConvoy(e, i) {
    const pl = this.player, a = pl.yaw, c = SHIPS[e.cls];
    let x = pl.x - Math.sin(a) * (80 + 44 * i), z = pl.z - Math.cos(a) * (80 + 44 * i);
    if (this.world.depth(x, z) < c.D + 3) { const q = this.world.openWater(this.rng, pl.x, pl.z, 40, 120, 80); if (q) { x = q.x; z = q.z; } }
    const s = this.spawn(e.cls, { nation: e.nation || 'traders', role: 'merchant', name: e.name, x, z, yaw: a, skill: 0.45, crew: 0.6, gold: 0, quest: { id: e.qid, ally: true, noSurrender: true } }, makeAI('follow', { idx: i }));
    s.hull = Math.max(1, s.stats.hull * e.hp); s.sails = s.stats.sails * e.sp; s.conv = e;
  }
  // Нападение на эскадру карты. crime: none | piracy | war | letter | treason | resist
  attackToken(t, o = {}) {
    const p = this.profile, n = t.nation, m = this.map, crime = o.crime || 'none';
    if (crime === 'piracy') { this.addRep(n, -8); this.addRep(p.nation, -4); }
    else if (crime === 'war' || crime === 'letter') this.addRep(n, -5);
    else if (crime === 'treason') this.addRep(n, -35);
    else if (crime === 'resist') this.addRep(n, -18);
    if (crime !== 'none') { t.mad = true; this.emit('crime', t, crime); }
    const list = [t];
    for (const q of m.tokens) {
      if (q === t || q.wait > 0 || list.length >= 3 || dist(q.x, q.z, t.x, t.z) > 75) continue;
      const foe = m.stance(q) === 'foe', navy = q.kind === 'patrol' || q.kind === 'invasion' || q.kind === 'hunter';
      // Свои не бросают своих, враги сбегаются на шум, патруль встревает против пиратов
      if (crime !== 'none' && q.nation === n && navy) { q.mad = true; list.push(q); }
      else if (foe && (navy || q.kind === 'pirate')) list.push(q);
      else if (n === 'pirates' && !foe && q.kind === 'patrol') list.push(q);
    }
    return this.startBattle({ tokens: list, kind: o.near ? 'ambush' : 'attack', near: o.near, text: o.text });
  }
  // Штурм порта: форт и гарнизон
  startSiege(p) {
    const f = this.fortOf(p), m = this.map, me = this.profile.nation;
    if (!f || f.hp <= 0 || this.mode !== 'map') return null;
    const legit = p.nation === 'pirates' || this.nationHostile(p.nation) || (CROWNS.includes(p.nation) && (this.atWar(me, p.nation) || this.hasLetter(p.nation)));
    if (!this.nationHostile(p.nation) || p.nation === 'pirates') this.addRep(p.nation, p.nation === 'pirates' ? -25 : -40);
    if (!legit) this.addRep(me, -8);
    const { navy, ships: gar } = this.garrisonOf(p), tokens = [];
    f.gar = (f.gar || 0) + 1;
    if (navy) {
      const ships = gar.map((e) => ({ ...e }));
      tokens.push({ id: -1, kind: navy, nation: p.nation, ships, x: p.dockX, z: p.dockZ, yaw: p.dir, cargo: {}, mad: true, hot: true, cd: 0, wait: 0, garrison: true, spot: { x: p.dockX + p.dx * 70, z: p.dockZ + p.dz * 70 } });
    }
    this.docked = null;
    const b = this.startBattle({ tokens, kind: 'siege', port: p, at: { x: p.dockX + p.dx * 290, z: p.dockZ + p.dz * 290, yaw: wrapAngle(p.dir + Math.PI) } });
    f.mad = true; b.had = true; this.selectTarget(f);
    this.toast(`Штурм: ${p.name}. Подавите форт и гарнизон`, 'bad');
    return b;
  }
  // Завершает бой и возвращает флот на карту. Возвращает итог.
  leaveBattle(result) {
    const b = this.battle;
    if (!b) return null;
    const pl = this.player, sum = b.sum, clean = b.foes === 0 && !b.locked;
    if (clean) {
      // Призовые партии сами доделывают начатое
      for (const s of [...this.ships]) if (!s.squad && s.state === 'surrendered') { const l = this.lootOf(s); this.takeLoot(l, l.cargo, 'prize', true); }
      for (const f of this.floats) if (f.type === 'loot') this.#pickup(f, true);
    }
    this.#syncTokens();
    for (const s of [...this.ships]) if (!s.squad) this.removeShip(s);
    this.combat.clear(); this.floats.length = 0;
    sum.result = result || (sum.sunk + sum.captured > 0 && clean ? 'won' : clean || !b.had ? 'left' : 'fled');
    sum.gold = this.profile.gold - b.gold0;
    const f = b.port && this.fortOf(b.port);
    if (b.kind === 'siege' && f && f.hp <= 0 && clean) sum.siege = b.port.id;
    let x = pl.x, z = pl.z;
    // Бой не способ путешествовать: дальше этого от места встречи флот на карту не возвращается
    const far = dist(x, z, b.x, b.z), lim = 420;
    if (far > lim) { x = b.x + ((x - b.x) * lim) / far; z = b.z + ((z - b.z) * lim) / far; }
    if (!this.world.navOk(x, z)) { x = b.x; z = b.z; }
    this.map.place(x, z, pl.yaw);
    this.mode = 'map'; this.battle = null; this.explore(x, z);
    this.target = null; this.fortTarget = null; this.targetManual = false; this.grapple = null; this.inCombat = false; this.combatT = 0; this.repairT = 0; this.defeatT = 0; this.nearFoe = null; this.acc = 0;
    for (const s of this.squad) { s.fire = 0; s.flood = 0; s.sailTarget = 0; s.manualRudder = null; refreshShip(s); }
    for (const q of this.forts) q.mad = false;
    if (!b.locked) this.crew.afterBattle(sum);
    this.map.release(0.5);
    this.quests.afterBattle(b, sum);
    this.emit('combat', false);
    this.emit('battleEnd', sum, b);
    this.emit('autosave');
    return sum;
  }
  #syncTokens() {
    const b = this.battle, m = this.map;
    for (const t of b.tokens) {
      const keep = [...(t.left || [])], cargo = { ...(t.cargoLeft || {}) };
      for (const s of this.ships) if (s.tok === t && (s.state === 'ok' || s.state === 'surrendered')) { this.#syncEntry(s); keep.push(s.ent); for (const k in s.cargo) cargo[k] = (cargo[k] || 0) + s.cargo[k]; }
      delete t.left; delete t.cargoLeft;
      t.ships = keep; t.cargo = cargo;
      if (t.garrison) continue;
      if (!keep.length) { if (!t.gone) m.remove(t); }
      else { t.cd = Math.max(t.cd || 0, 2.5); t.chase = null; t.prey = null; t.path = null; t.hot = false; if (t.kind === 'merchant' || t.kind === 'smuggler' || t.kind === 'fisher') t.robbed = true; }
    }
    for (const s of this.ships) if (s.conv && s.state === 'ok') { s.conv.hp = clamp(s.hull / s.stats.hull, 0.05, 1); s.conv.sp = clamp01(s.sails / s.stats.sails); }
  }

  // ————— События боя —————
  onAttack(by, s, dmg, men = 0) {
    if (by.squad && !s.squad) {
      s.hurtBy = (s.hurtBy || 0) + dmg;
      if (this.battle) this.battle.sum.fought = true;
      let stray = false;
      if (!this.hostile(by, s) && s.state === 'ok') {
        // Шальное ядро в свалке — ещё не нападение: пока целились в другого и задели несильно, обходится предупреждением
        const aimed = by === this.player ? this.target === s : !!(by.ai && by.ai.target === s);
        s.stray = (s.stray || 0) + dmg / s.stats.hull + men / Math.max(1, s.stats.crew); stray = !aimed && s.stray < STRAY_SHIP; // картечь считается по людям
        if (stray) { if (!s.strayTold) { s.strayTold = true; this.toast(`Шальное ядро задело «${s.name}». Ещё пара попаданий, и это сочтут нападением`, 'bad'); } }
        else {
          s.mad = true;
          if (s.tok) s.tok.mad = true;
          for (const o of this.ships) if (!o.squad && o.nation === s.nation && o.role !== 'merchant' && dist(o.x, o.z, s.x, s.z) < 320) o.mad = true;
          for (const f of this.forts) if (f.nation === s.nation && dist(f.x, f.z, s.x, s.z) < 260) f.mad = true;
          if (s.quest && s.quest.ally) { s.quest.ally = false; this.quests.convoyLost(s, 'Вы открыли огонь по подопечному'); }
          else if (s.nation !== 'pirates') { this.addRep(s.nation, -7); this.toast(`Вы напали на корабль ${NATIONS[s.nation].gen}`, 'bad'); this.emit('crime', s, 'piracy'); }
          if (this.battle) this.battle.had = true;
        }
      }
      if (!stray && s.ai && s.ai.mode !== 'follow') s.ai.target ||= by;
    }
    if (s.squad && by.cls && this.battle) this.battle.sum.fought = true;
    if (s.squad || by.squad) this.combatT = 9;
  }
  hitFort(f, b) {
    const a = AMMO[b.ammo], own = b.owner, dmg = b.dmg * (a.fort ?? 1) * 0.8 * (own.stats ? own.stats.fortDmg : 1);
    if (own.squad) {
      // Перелёт по мирному форту прощают так же, как шальное ядро по кораблю: немного и не прицельно
      let stray = false;
      if (!f.mad && !this.nationHostile(f.nation)) {
        f.stray = (f.stray || 0) + dmg; stray = this.fortTarget !== f && f.stray < f.hpMax * STRAY_FORT;
        if (stray) { if (!f.strayTold) { f.strayTold = true; this.toast(`Ядро легло в форт ${NATIONS[f.nation].gen}. Ещё пара, и гарнизон ответит`, 'bad'); } }
        else { this.addRep(f.nation, -12); this.toast(`Вы обстреляли форт ${NATIONS[f.nation].gen}`, 'bad'); }
      }
      this.combatT = 9;
      if (!stray) { f.mad = true; if (this.battle) { this.battle.sum.fought = true; this.battle.had = true; } }
    }
    f.hp = Math.max(0, f.hp - dmg);
    this.emit('hit', b.x, b.y, b.z, { s: f, zone: 'fort', dmg, ammo: b.ammo, by: own });
    if (f.hp <= 0) {
      f.downUntil = this.now + 8; this.emit('fortDown', f); this.emit('explosion', f.x, f.y + 4, f.z, 16);
      if (this.fortTarget === f) this.fortTarget = null;
      if (this.target === f) { this.target = null; this.targetManual = false; this.emit('target', null); }
      if (own.squad) { this.addXp(250 * f.level); this.quests.onFortDown(f); this.toast('Форт подавлен! Добейте гарнизон — и порт ваш', 'good'); }
    }
  }
  surrender(s, to) {
    s.state = 'surrendered'; s.sailTarget = 0; s.fire = 0; s.surrenderT = this.env.time;
    if (this.target === s) this.targetManual = false;
    if (to.squad) { this.toast(`«${s.name}» спускает флаг! Подойдите вплотную за добычей`, 'good'); this.emit('surrender', s); }
    else this.combat.damage(s, s.hull + 1, 0, 0, to);
  }
  sinkShip(s, by) {
    s.state = 'sinking'; s.sinkT = 0; s.sailTarget = 0; s.flood = Math.max(s.flood, 0.3);
    s.list = this.rng.chance(0.5) ? 1 : -1; s.trim = this.rng.range(-1, 1);
    const ours = !s.squad && ((by && by.squad) || (s.hurtBy || 0) > s.stats.hull * 0.3);
    this.emit('sunk', s, by, ours);
    if (this.rng.chance(0.25)) this.combat.explode(s.x, s.y + 2, s.z, 12, 40, null);
    if (this.target === s) { this.target = null; this.targetManual = false; }
    if (!s.squad) {
      if (s.conv) { const i = this.profile.convoy.indexOf(s.conv); if (i >= 0) this.profile.convoy.splice(i, 1); this.quests.convoyLost(s, 'Подопечный корабль погиб'); }
      else if (ours) this.#reward(s, false);
      this.#wreckLoot(s);
    } else if (s === this.player) {
      const alive = this.squad.findIndex((x) => x !== s && x.state === 'ok');
      if (alive >= 0) { this.toast(`«${s.name}» тонет! Вы перебрались на другой корабль`, 'bad'); this.#loseShip(s, this.squad[alive]); } else this.defeatT = 4.5;
    } else { this.toast(`Мы потеряли «${s.name}»`, 'bad'); this.#loseShip(s, this.player); }
  }
  #loseShip(s, next) {
    const sealed = this.profile.contracts.some((q) => q.sealed);
    this.crew.release(s);
    this.squad.splice(this.squad.indexOf(s), 1); s.squad = false; s.lost = true; s.ai = null; s.player = false;
    if (this.battle) { this.battle.sum.shipsLost++; (this.battle.sum.lostNames ||= []).push(s.name); }
    this.takeHelm(this.squad.indexOf(next), false); this.refreshCaptain(); this.emit('squad');
    if (sealed) this.emit('cargo');
  }
  #reward(s, captured) {
    const p = this.profile, t = s.cls.tier, n = s.nation, b = this.battle, prizeK = 1 + this.captain.prize;
    if (s.role === 'dummy') { this.quests.onDefeated(s); return; }
    p.stats[captured ? 'captured' : 'sunk']++;
    if (b) { b.sum[captured ? 'captured' : 'sunk']++; b.sum.tiers += t; b.sum.names.push(s.name); }
    this.addXp(Math.round(42 * Math.pow(t, 1.65) * (s.elite ? 3 : 1)));
    if (n === 'pirates') {
      const near = this.world.nearestPort(s.x, s.z, (q) => CROWNS.includes(q.nation) && !this.nationHostile(q.nation));
      if (near) this.addRep(near.nation, 2);
      if (!near || near.nation !== p.nation) this.addRep(p.nation, 1);
      this.addRep('pirates', -1);
      const prize = r10(85 * Math.pow(t, 1.5) * prizeK); this.addGold(prize); this.emit('prize', s, prize);
    } else {
      this.addRep(n, n === 'traders' ? -4 : -6);
      this.addRep('pirates', 2);
      for (const c of CROWNS) if (c !== n && this.atWar(c, n)) this.addRep(c, c === p.nation ? 4 : 2);
      // Во время войны корона платит за вражеские вымпелы
      if (CROWNS.includes(n) && (this.atWar(p.nation, n) || this.hasLetter(n))) { const prize = r10(60 * Math.pow(t, 1.5) * prizeK); this.addGold(prize); this.emit('prize', s, prize); }
    }
    if (s.elite && !p.elites.includes(s.elite)) { p.elites.push(s.elite); this.giveRelic(ELITES[s.elite].relic); }
    this.quests.onDefeated(s);
  }
  #wreckLoot(s) {
    if (s.role === 'dummy') { this.spawnLoot(s.x + 4, s.z, { gold: 40 }); return; }
    if (s.gold > 0) this.spawnLoot(s.x, s.z, { gold: Math.round(s.gold * 0.55) });
    const goods = Object.entries(s.cargo).filter(([, n]) => n > 0);
    let n = clamp(s.cls.tier + 1, 2, 6);
    for (const [g, q] of goods) { const k = Math.max(1, Math.round((q * 0.4) / 2)); for (let i = 0; i < 2 && n > 0; i++, n--) this.spawnLoot(s.x, s.z, { good: g, n: k }); }
    if (this.rng.chance(0.2)) this.spawnLoot(s.x, s.z, { item: this.rng.pick(['repair', 'keg']) });
  }
  spawnLoot(x, z, what) {
    const a = this.rng.range(0, 6.28), d = this.rng.range(4, 20);
    this.floats.push({ type: 'loot', x: x + Math.sin(a) * d, z: z + Math.cos(a) * d, y: 0, t: 0, life: 150, ...what });
  }

  // ————— Управление в бою —————
  steer(heading) {
    const s = this.player;
    if (!s || this.mode !== 'battle') return;
    this.steered += Math.abs(angleDiff(heading, s.heading)) * 0.5 + 0.004;
    s.heading = heading;
  }
  setSails(v) { if (this.player && this.mode === 'battle') { this.player.sailTarget = clamp01(v); this.emit('sails', v); } }
  selectTarget(t) { this.target = t; this.targetManual = !!t; this.fortTarget = t && t.port ? t : null; this.emit('target', t); }
  ammoCap() { let n = 120; for (const s of this.squad) n += s.stats.ammoCap; return n; }
  setAmmo(id) {
    if (id !== 'round' && (this.profile.ammo[id] || 0) <= 0) { this.toast('Этих снарядов нет. Купите в порту', 'bad'); return false; }
    this.player.ammo = id;
    this.emit('ammo', id); return true;
  }
  // Возвращает причину отказа или 'fired'
  fire({ tight = 1, dx = 0, dz = 0, force = false } = {}) {
    const s = this.player, t = this.target;
    if (!s || s.state !== 'ok' || this.mode !== 'battle') return 'no';
    const R = this.combat.maxRange(s);
    if (t && (t.hp > 0 || t.state === 'ok')) {
      const friendly = t.cls ? !this.hostile(s, t) : !this.fortHostile(t);
      if (friendly && !force) return 'peaceful';
      const { side, off } = sideFor(s, t.x + dx, t.z + dz), d = dist(s.x, s.z, t.x, t.z);
      if (off > SIDE_ARC + 0.12) return 'arc';
      if (d > R * 1.12) return 'far';
      if (s.reload[side] > 0) return 'reload';
      this.combat.fireSide(s, side, { target: t, dx, dz }, tight);
      this.#spendAmmo(s);
      return 'fired';
    }
    let any = false;
    if (dx || dz) { // ручное наведение без цели
      const x = s.x + dx, z = s.z + dz, { side } = sideFor(s, x, z);
      if (s.reload[side] > 0) return 'reload';
      this.combat.fireSide(s, side, { x, z }, tight); this.#spendAmmo(s); return 'fired';
    }
    for (let k = 0; k < 2; k++) if (s.reload[k] <= 0) { any = this.combat.fireSide(s, k, null, tight) || any; this.#spendAmmo(s); }
    return any ? 'fired' : 'reload';
  }
  #spendAmmo(s) {
    if (s.ammo === 'round') return;
    const n = Math.ceil(s.stats.guns / 4), a = this.profile.ammo;
    a[s.ammo] = Math.max(0, (a[s.ammo] || 0) - n);
    if (a[s.ammo] <= 0) { this.toast(`${AMMO[s.ammo].name}: запас вышел`, 'bad'); s.ammo = 'round'; this.emit('ammo', 'round'); }
    this.emit('items');
  }
  useRepair() {
    const s = this.player, it = this.profile.items;
    if (this.mode !== 'battle') return 'no';
    if (this.repairT > 0 || this.repairCd > 0) return 'wait';
    if (!it.repair) return 'none';
    if (s.hull >= s.stats.hull * 0.995 && s.sails >= s.stats.sails * 0.995 && s.fire <= 0) return 'full';
    it.repair--; this.repairT = 5; this.repairCd = 18; s.fire = 0; this.emit('items'); this.emit('repair', s); return 'ok';
  }
  useKeg() {
    const it = this.profile.items;
    if (this.mode !== 'battle') return 'no';
    if (!it.keg) return 'none';
    if (this.kegCd > 0) return 'wait';
    it.keg--; this.kegCd = 1.5; this.combat.dropKeg(this.player); this.emit('items'); return 'ok';
  }

  // ————— Абордаж —————
  hullGap(a, b) {
    const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || 1;
    const ext = (s) => { const c = Math.abs((dx * Math.sin(s.yaw) + dz * Math.cos(s.yaw)) / d); return s.cls.L * 0.5 * c + s.cls.B * 0.5 * Math.sqrt(1 - c * c); };
    return d - ext(a) - ext(b);
  }
  boardable() {
    const s = this.player;
    if (!s || s.state !== 'ok' || this.mode !== 'battle') return null;
    let best = null, bd = 9;
    for (const o of this.ships) {
      if (o.squad || o.role === 'dummy' || (o.state !== 'ok' && o.state !== 'surrendered')) continue;
      if (o.state === 'ok' && !this.hostile(s, o)) continue;
      const gap = this.hullGap(s, o);
      if (gap < bd && Math.hypot(s.vx - o.vx, s.vz - o.vz) < 8.5) { bd = gap; best = o; }
    }
    return best;
  }
  startBoarding(foe, defending = false) {
    const s = this.player, bosun = staffOfficer(this.profile, 'bosun');
    this.grapple = null;
    if (foe.state === 'surrendered') return { loot: this.lootOf(foe) };
    const foeK = (0.78 + foe.skill * 0.42 + (foe.elite ? 0.12 : 0)) * (1 - s.stats.boardDef);
    return { fight: new Boarding(this.rng, s, foe, { meBoard: s.stats.board * (1 - foe.stats.boardDef), foeBoard: foeK, crewSave: s.stats.crewSave, defending, readBonus: (bosun ? bosun.level : 0) * 0.05 }) };
  }
  finishBoarding(b) {
    const s = this.player, foe = b.foe;
    s.crew = Math.max(1, Math.round(b.a.crew)); foe.crew = Math.max(0, Math.round(b.b.crew));
    refreshShip(s); refreshShip(foe);
    this.combatT = 6;
    if (this.battle) this.battle.sum.fought = true;
    if (b.done === 'win') { foe.state = 'surrendered'; foe.sailTarget = 0; foe.fire = 0; return { loot: this.lootOf(foe) }; }
    if (b.done === 'lose') {
      if (b.defending) { this.defeat('Команда сложила оружие. Корабль разграблен.'); return { defeat: true }; }
      s.hull *= 0.8; this.#shove(s, foe); return { lost: true };
    }
    this.#shove(s, foe); return { retreat: true };
  }
  #shove(a, b) { const d = dist(a.x, a.z, b.x, b.z) || 1, nx = (a.x - b.x) / d, nz = (a.z - b.z) / d; a.vx += nx * 7; a.vz += nz * 7; b.vx -= nx * 4; b.vz -= nz * 4; this.grappleCd = 12; }
  lootOf(s) { return { ship: s, gold: Math.round(s.gold), cargo: { ...s.cargo }, recruits: Math.min(Math.round(s.crew * 0.35), Math.max(0, Math.floor(this.player.stats.crew - this.player.crew))) }; }
  // fate: 'sink' | 'prize' | 'squad' | 'free'
  takeLoot(l, take, fate, quiet) {
    const s = l.ship, c = s.cls, sum = this.battle && this.battle.sum;
    this.addGold(l.gold); s.gold = 0;
    for (const g in take) {
      const n = Math.min(take[g], s.cargo[g] || 0);
      if (n <= 0) continue;
      const k = this.loadCargo(g, n), have = this.cargoCount(g);
      this.profile.costs[g] = ((this.profile.costs[g] || 0) * (have - k)) / Math.max(1, have);
      s.cargo[g] -= k; if (sum && k) sum.goods[g] = (sum.goods[g] || 0) + k;
    }
    const pl = this.player;
    if (l.recruits > 0) { pl.crew += l.recruits; if (pl.crew0 != null) pl.crew0 += l.recruits; this.crew.recruits(l.recruits); refreshShip(pl); }
    this.#reward(s, true);
    if (fate === 'squad' && this.squad.length < this.squadMax) {
      const need = Math.min(c.crewMin, Math.max(3, Math.floor(this.player.crew * 0.4)));
      pl.crew -= need; if (pl.crew0 != null) pl.crew0 -= need; refreshShip(pl);
      const n = createShip(c.id, { name: s.name, mods: s.mods, guns: s.guns, sailColor: s.sailColor, hullColor: s.hullColor, crewCount: need, capFx: this.captainFxRaw });
      n.hull = Math.max(n.stats.hull * 0.25, (s.hull / s.stats.hull) * n.stats.hull); n.sails = Math.max(n.stats.sails * 0.3, (s.sails / s.stats.sails) * n.stats.sails);
      const at = { x: s.x, z: s.z, yaw: s.yaw };
      this.removeShip(s); this.addToSquad(n); initBody(n, at.x, at.z, at.yaw); n.crew0 = need; refreshShip(n);
      this.quests.recheck();
    } else if (fate === 'prize' || fate === 'squad') { const v = this.prizeValue(s); this.addGold(v); this.removeShip(s); if (!quiet) this.toast(`Призовая команда увела «${s.name}»: +${v}`, 'good'); }
    else if (fate === 'free') { s.state = 'ok'; s.mad = false; s.ai = makeAI('route', {}); s.quest = null; s.freed = true; s.sailTarget = 0.8; if (s.nation !== 'pirates') this.addRep(s.nation, 4); s.hurtBy = 0; }
    else { s.state = 'sinking'; s.sinkT = 0; s.list = 1; s.trim = 0.5; s.flood = 0.4; this.emit('scuttle', s); }
    this.emit('squad');
  }
  prizeValue(s) { return r10(s.cls.price * 0.16 * (0.4 + 0.6 * (s.hull / s.stats.hull)) * (1 + this.captain.prize)); }

  defeat(text) {
    const p = this.profile, s = this.player, b = this.battle;
    this.defeatT = 0; p.stats.defeats++;
    const lost = Math.round(p.gold * 0.15);
    this.addGold(-lost);
    for (const q of [...p.contracts]) if (['deliver', 'passenger', 'escort', 'smuggle'].includes(q.type)) this.quests.abandon(q.id, true);
    p.convoy = [];
    for (const x of this.squad) { x.cargo = {}; x.fire = 0; refreshShip(x); }
    p.costs = {};
    const port = this.world.nearestPort(s.x, s.z, (q) => this.portStatus(q) === 'open' && p.known[q.id]) || this.world.portById[p.home];
    if (b) this.#syncTokens();
    for (const x of [...this.ships]) if (!x.squad) this.removeShip(x);
    this.combat.clear(); this.floats.length = 0;
    if (!this.ships.includes(s)) this.ships.push(s);
    if (!this.squad.includes(s)) this.squad.push(s);
    s.squad = true; s.lost = false; s.state = 'ok'; s.hull = s.stats.hull * 0.45; s.sails = s.stats.sails * 0.6; s.crew = Math.max(Math.ceil(s.stats.crewMin), Math.round(s.stats.crew * 0.25), 5); s.flood = 0; s.sinkT = 0; s.list = 0; s.trim = 0;
    initBody(s, port.dockX, port.dockZ, port.dir); refreshShip(s);
    this.takeHelm(this.squad.indexOf(s), true);
    this.mode = 'map'; this.battle = null; this.target = null; this.fortTarget = null; this.combatT = 0; this.inCombat = false; this.grapple = null; this.repairT = 0;
    for (const f of this.forts) f.mad = false;
    this.map.resume = null; this.map.placeAtPort(port); this.map.release(1.5);
    for (const t of this.map.tokens) { t.chase = null; if (t.kind === 'hunter') t.cd = Math.max(t.cd, 6); }
    this.env.clock = Math.min(0.98, this.env.clock + 0.3); // время не идёт вспять: сутки здесь не перелистываем
    const sum = { result: 'defeat', sunk: b ? b.sum.sunk : 0, captured: b ? b.sum.captured : 0, shipsLost: b ? b.sum.shipsLost + 1 : 1, fought: true, tiers: 0, gold: -lost };
    p.food = Math.max(p.food, Math.ceil(this.crew.foodPerDay() * 3));
    this.crew.afterBattle(sum);
    this.refreshCaptain();
    this.emit('combat', false);
    this.emit('defeat', { text: text || 'Корабль ушёл под воду. Вас подобрали рыбаки, а остов подняли на буксир.', port, gold: lost, ship: s.name, lostShips: (b && b.sum.lostNames) || [] });
    this.emit('autosave');
  }

  // ————— Порты —————
  fortOf(p) { return this.forts.find((x) => x.port === p.id) || null; }
  // Гарнизонная эскадра известна заранее, чтобы оценка перед штурмом и сам штурм говорили об одних и тех же кораблях.
  // Состав зависит от порта, державы, силы капитана и счёта штурмов: после каждого штурма гарнизон сменяется
  garrisonOf(p) {
    const navy = p.nation === 'pirates' ? 'pirate' : CROWNS.includes(p.nation) ? 'patrol' : null, f = this.fortOf(p);
    if (!navy || !f) return { navy: null, ships: [] };
    const tier = this.threatTier() + (p.kind === 'capital' ? 1 : 0), key = `${p.id}|${p.nation}|${tier}|${Math.max(...this.squad.map((s) => s.cls.tier))}|${f.gar || 0}`;
    if (!f.garrison || f.garrison.key !== key) {
      const keep = this.rng; let h = 2166136261;
      for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
      this.rng = new RNG(h >>> 0);
      try { f.garrison = { key, ships: this.map.fleetOf(navy, p.nation, tier) }; } finally { this.rng = keep; }
    }
    return { navy, ships: f.garrison.ships };
  }
  // Форт с гарнизоном против нынешней эскадры, в тех же единицах, что и сила кораблей на карте
  fortOdds(p) {
    const f = this.fortOf(p); if (!f || f.hp <= 0) return null;
    let ships = 0;
    if (this.mode === 'battle') { for (const s of this.ships) if (!s.squad && s.state === 'ok' && this.hostile(this.player, s)) ships += shipPower(s); }
    else ships = this.map.tokenPower(this.garrisonOf(p));
    const r = (Math.sqrt((f.hp * f.guns * CALIBERS[f.cal].dmg) / 8.5) + ships) / Math.max(1, this.map.fleetPower());
    return { r, text: r < 0.45 ? 'намного слабее вас' : r < 0.8 ? 'слабее вас' : r < 1.25 ? 'вам ровня' : r < 2 ? 'сильнее вас' : 'намного сильнее вас', cls: r < 0.8 ? 'good' : r < 1.25 ? 'au' : 'bad' };
  }
  portStatus(p) {
    const f = this.fortOf(p), st = this.eco.ports[p.id];
    if (f && f.hp <= 0) return 'raid';
    if (st.closed && st.closed > this.now) return 'closed';
    if (p.nation !== 'pirates' && this.nationHostile(p.nation)) return 'hostile';
    return 'open';
  }
  // Флот подошёл к причалу. В открытый порт заходим сразу, остальное решает игрок.
  arriveAt(p) {
    const st = this.portStatus(p);
    this.discover(p.id);
    // Порт открыт, но у нас контракт на его форт: пусть капитан сам решит, с чем пришёл
    if (st === 'open' && this.siegeTarget(p) === 'contract') return this.emit('portBlocked', p, 'target');
    if (st === 'open') this.enterPort(p); else this.emit('portBlocked', p, st);
  }
  // Можно ли штурмовать этот порт, не становясь разбойником: контракт, война с нашей державой или каперский патент
  siegeTarget(p) {
    const f = this.fortOf(p), me = this.profile.nation;
    if (!f || f.hp <= 0 || p.nation === me) return null;
    if (this.profile.contracts.some((q) => q.type === 'siege' && q.target === p.id)) return 'contract';
    return CROWNS.includes(p.nation) && (this.atWar(me, p.nation) || this.hasLetter(p.nation)) ? 'war' : null;
  }
  enterPort(p) {
    const pr = this.profile, svc = servicesOf(p);
    this.docked = p; pr.lastPort = p.id;
    this.map.placeAtPort(p); this.map.hold = null; this.map.resume = null;
    this.discover(p.id);
    const customs = this.#customs(p);
    this.crew.ashore(p, svc.tavern);
    this.quests.onArrive(p.id);
    this.eco.remember(p.id, this.day);
    this.quests.recheck();
    this.emit('port', p, customs);
    this.emit('autosave');
  }
  // Таможня в колониях и столицах ищет запретный груз
  #customs(p) {
    const seen = this.contrabandSeen();
    if (!seen || !CROWNS.includes(p.nation) || (p.kind !== 'capital' && p.kind !== 'colony')) return null;
    const strict = NATION_TRAITS[p.nation].customs;
    if (!this.rng.chance(clamp(0.22 * strict * (p.kind === 'capital' ? 1.4 : 1), 0, 0.75))) return { found: false };
    const fine = Math.min(this.profile.gold, r10(seen * GOODS.contraband.base * 0.5 * strict));
    this.takeCargo('contraband', seen); this.addGold(-fine); this.addRep(p.nation, -6);
    this.quests.onConfiscated();
    return { found: true, n: seen, fine };
  }
  leavePort() {
    const p = this.docked; if (!p) return;
    this.eco.remember(p.id, this.day);
    this.docked = null; this.map.release(0.35);
    this.emit('leavePort', p); this.emit('autosave');
  }
  raidPort(p) {
    const loot = Math.round(({ capital: 9000, colony: 4200, pirate: 3600, free: 6000 }[p.kind] || 1500) * (0.7 + 0.2 * this.threatTier()) * this.rng.range(0.85, 1.2) * (1 + this.captain.prize)), st = this.eco.ports[p.id];
    this.addGold(loot); const crew = this.player.crew; this.player.crew = Math.max(1, Math.round(crew * 0.88)); refreshShip(this.player);
    const got = {}; for (const g of p.prod) { if (st.stock[g] == null) continue; const n = this.loadCargo(g, Math.min(40, Math.floor(st.stock[g] * 0.4))); if (n) { got[g] = n; st.stock[g] -= n; } }
    this.addRep(p.nation, -30); if (p.nation !== 'pirates') this.addRep('pirates', 10); for (const n of CROWNS) if (n !== p.nation && this.atWar(n, p.nation)) this.addRep(n, 8);
    st.closed = this.now + 15; this.addXp(900 * p.fort); this.crew.addMorale(8);
    const f = this.fortOf(p); if (f) { f.hp = f.hpMax * 0.35; f.mad = false; }
    this.emit('raid', p); this.emit('autosave');
    return { gold: loot, goods: got, crew: Math.round(crew - this.player.crew) };
  }
  // Поднять свой флаг можно над колонией врага или над пиратским гнездом
  canCapture(p) {
    const me = this.profile.nation;
    return p.kind !== 'capital' && p.kind !== 'free' && p.nation !== me && (p.nation === 'pirates' || (CROWNS.includes(p.nation) && this.atWar(me, p.nation)));
  }
  capturePort(p) {
    if (!this.canCapture(p)) return null;
    const was = p.nation, me = this.profile.nation, crew = this.player.crew;
    this.player.crew = Math.max(1, Math.round(crew * 0.9)); refreshShip(this.player);
    const gold = r10(({ colony: 6000, pirate: 5000 }[p.kind] || 2500) * (0.7 + 0.2 * this.threatTier()) * (1 + this.captain.prize));
    this.setOwner(p, me);
    this.addGold(gold); this.addRep(me, 15); this.addRep(was, -25); this.addXp(1200 * p.fort); this.crew.addMorale(12);
    this.profile.stats.ports = (this.profile.stats.ports || 0) + 1;
    const f = this.fortOf(p); if (f) { f.hp = f.hpMax * 0.6; f.mad = false; }
    this.eco.ports[p.id].closed = 0;
    this.quests.recheck();
    this.emit('autosave');
    return { gold, crew: Math.round(crew - this.player.crew), was };
  }
  setOwner(p, nation) {
    const was = p.nation;
    p.nation = nation;
    if (PORT_BY_ID[p.id].nation === nation) delete this.profile.owners[p.id]; else this.profile.owners[p.id] = nation;
    const f = this.fortOf(p); if (f) f.nation = nation;
    this.emit('owner', p, was);
  }
  // Чужая эскадра дошла до порта, который шла брать
  invasionArrived(t) {
    const p = this.world.portById[t.target];
    if (!p || p.nation === t.nation || p.kind === 'capital' || !this.atWar(t.nation, p.nation)) return;
    const pw = t.ships.reduce((a, e) => a + e.hp, 0), was = p.nation;
    if (this.rng.chance(clamp(0.25 + 0.16 * pw - 0.1 * p.fort, 0.1, 0.8))) {
      this.setOwner(p, t.nation); this.eco.ports[p.id].closed = this.now + 3;
      this.toast(`${NATIONS[t.nation].name} берёт ${p.name}! Над фортом новый флаг`, was === this.profile.nation ? 'bad' : '');
      this.emit('news', `${NATIONS[t.nation].name} отбила у ${NATIONS[was].gen} порт ${p.name}`);
    } else this.toast(`${p.name} отбился: эскадра ${NATIONS[t.nation].gen} разбита у стен форта`);
  }
  // Кому из известных портов нужен товар: ближние первыми
  buyersOf(good, x, z, exceptId) {
    return this.world.ports.filter((p) => p.id !== exceptId && p.need.includes(good) && this.profile.known[p.id] && this.portStatus(p) === 'open').sort((a, b) => dist(a.dockX, a.dockZ, x, z) - dist(b.dockX, b.dockZ, x, z));
  }
  discover(pid, silent) {
    const p = this.profile;
    if (p.known[pid]) return;
    p.known[pid] = true; this.addXp(60);
    if (!silent) this.toast(`Открыто на карте: ${PORT_BY_ID[pid].name}`, 'good');
    this.emit('discover', pid);
  }

  // ————— Клады —————
  addTreasureMap() {
    const taken = new Set(this.profile.maps.map((m) => m.island)), f = this.map.fleet;
    const near = this.world.wild.filter((i) => !taken.has(i.id)).sort((a, b) => dist(a.x, a.z, f.x, f.z) - dist(b.x, b.z, f.x, f.z));
    let spot = null, isl = null;
    // Сначала случайный из ближних островов; если к нему не подойти, берём следующий
    for (let pool = near.slice(0, 14), rest = near.slice(14); !spot && (pool.length || rest.length);) {
      if (!pool.length) pool = rest.splice(0, 14);
      isl = pool.splice(this.rng.int(0, pool.length - 1), 1)[0];
      const a0 = this.rng.range(0, 6.28);
      for (let k = 0; k < 24 && !spot; k++) {
        const a = a0 + k * 0.2618;
        for (let d = isl.r * 0.5; d < isl.r * 2.5; d += 4) { const x = isl.x + Math.sin(a) * d, z = isl.z + Math.cos(a) * d; if (this.world.depth(x, z) > 6.5 && this.world.navOk(x, z)) { spot = { x, z }; break; } }
      }
    }
    if (!spot) return null;
    const m = { island: isl.id, x: spot.x, z: spot.z, tier: this.threatTier() };
    this.profile.maps.push(m); this.emit('map', m); return m;
  }
  diggable() { const f = this.map.fleet; return this.profile.maps.find((m) => dist(f.x, f.z, m.x, m.z) < 34) || null; }
  dig(m) {
    const p = this.profile, rng = this.rng, out = { gold: Math.round((700 + 520 * Math.pow(m.tier, 1.6)) * rng.range(0.8, 1.35) * (1 + this.captain.prize)), goods: {}, relic: null };
    p.maps = p.maps.filter((x) => x !== m); p.stats.treasure++;
    this.addGold(out.gold); this.addXp(150 + 90 * m.tier); this.crew.addMorale(6);
    const g = rng.pick(['silver', 'silk', 'spice', 'weapons']), n = this.loadCargo(g, rng.int(4, 8 + m.tier * 3)); if (n) out.goods[g] = n;
    const rel = RELIC_TREASURE.filter((r) => !p.relics.includes(r));
    if (rel.length && rng.chance(0.38 + 0.12 * p.stats.treasure)) { out.relic = rng.pick(rel); this.giveRelic(out.relic); }
    if (rng.chance(0.35)) { this.map.spawnHot('pirate', this.map.fleetOf('pirate', 'pirates', this.threatTier()), { name: 'Охотники за кладом', r0: 90, r1: 150 }); out.ambush = true; }
    this.emit('autosave');
    return out;
  }
  // Исход находки в море
  resolveEvent(kind, opt, poi) {
    const rng = this.rng, t = this.threatTier(), s = this.player, p = this.profile, f = this.map.fleet, c = this.crew;
    const ev = SEA_EVENTS[kind].options.find((o) => o.id === opt);
    if (ev.cost) { if (p.gold < ev.cost) return 'Не хватает денег.'; this.addGold(-ev.cost); }
    if (poi) this.map.removePoi(poi);
    this.map.release(0.1);
    const gold = (a, b) => { const g = Math.round(rng.range(a, b) * (0.7 + 0.4 * t)); this.addGold(g); return g; };
    const goods = (list, a, b) => { const g = rng.pick(list), n = this.loadCargo(g, rng.int(a, b)); if (n) p.costs[g] = ((p.costs[g] || 0) * (this.cargoCount(g) - n)) / Math.max(1, this.cargoCount(g)); return n ? `${GOODS[g].name.toLowerCase()} ×${n}` : ''; };
    const hire = (a, b) => { const n = Math.min(rng.int(a, b), Math.floor(s.stats.crew - s.crew)); if (n > 0) { s.crew += n; c.recruits(n); refreshShip(s); this.emit('crew'); } return Math.max(0, n); };
    if (kind === 'castaway') {
      if (opt === 'save') { hire(1, 1); this.addXp(40); c.addMorale(2); const near = this.world.nearestPort(f.x, f.z, (q) => CROWNS.includes(q.nation)); this.addRep(near.nation, 3); return `Моряк остаётся в команде. ${NATIONS[near.nation].name} благодарна (+3 к отношению).`; }
      const got = goods(['rum', 'sugar', 'coffee', 'cloth'], 6, 14), g = gold(80, 220);
      return `Он показывает рукой: бочки ещё на плаву. Вы вылавливаете ${got || 'пару пустых бочек'} и кошель, в нём монет: ${g}. Моряка, разумеется, подбираете тоже.`;
    }
    if (kind === 'wreck') {
      if (opt === 'search') { if (rng.chance(0.68)) return `В каюте капитана — сундучок. Монет в нём: ${gold(150, 420)}.`; const d = Math.round(s.stats.hull * 0.08); s.hull = Math.max(1, s.hull - d); return `Тлевший фитиль дошёл до пороха. Корпус флагмана −${d}.`; }
      if (opt === 'crew') { const n = hire(3, 9); if (n <= 0) { this.addXp(50); return 'Выжившие есть, но места в кубриках нет. Вы оставляете им шлюпку и воду.'; } return `Из трюма выбираются моряки: +${n} к команде.`; }
      return 'Огонёк гаснет за кормой.';
    }
    if (kind === 'trader') {
      if (opt === 'kits') { p.items.repair = Math.min(12, p.items.repair + 3); this.emit('items'); return 'Доски сухие, гвозди ровные. Честная сделка.'; }
      if (opt === 'ammo') { const cap = this.ammoCap(); p.ammo.chain = Math.min(cap, p.ammo.chain + 20); p.ammo.grape = Math.min(cap, p.ammo.grape + 20); this.emit('items'); return 'Погреб заметно потяжелел.'; }
      if (opt === 'food') { p.food = Math.min(c.foodCap(), p.food + Math.ceil(c.foodPerDay() * 7)); this.emit('crew'); return 'Бочки с солониной перекатывают на ваш борт. Неделю можно не думать о еде.'; }
      return 'Купец машет шляпой и отстаёт.';
    }
    if (kind === 'bottle') { if (p.maps.length < 3 && rng.chance(0.6) && this.addTreasureMap()) return 'Это карта клада! Крестик появился на вашей карте.'; return `«…прощай, Марта, деньги в бутылке». И правда, монет там ${gold(60, 160)}.`; }
    if (kind === 'whales') {
      if (opt === 'watch') { this.addXp(70 + 20 * t); p.tail = this.now + 2; c.addMorale(3); return 'Команда молчит и улыбается. Киты идут рядом, и эскадра будто легче скользит: +15% хода на двое суток.'; }
      if (rng.chance(0.45)) return `Удача: за ворвань выручено монет: ${gold(260, 520)}.`;
      const d = Math.round(s.stats.hull * 0.12); s.hull = Math.max(1, s.hull - d); return `Хвост размером с грот бьёт в борт. Корпус флагмана −${d}.`;
    }
    if (kind === 'flotsam') {
      if (opt !== 'take') return 'Пусть достанется чайкам.';
      if (rng.chance(0.16) && p.story > 0) { this.map.spawnHot('pirate', this.map.fleetOf('pirate', 'pirates', t), { r0: 70, r1: 120 }); return 'Бочки пусты и связаны линём. Это приманка! Из-за мыса выходят паруса.'; }
      const a = goods(['rum', 'sugar', 'tobacco', 'cotton', 'cloth', 'timber'], 5, 12 + t * 3), b = goods(['food', 'powder', 'coffee', 'tools'], 3, 8 + t * 2);
      return a || b ? `Команда работает баграми до темноты: ${[a, b].filter(Boolean).join(', ')}.` : 'Трюм полон: поднять нечего.';
    }
    if (kind === 'drifters') {
      if (opt === 'help') { p.food = Math.max(0, p.food - 1); this.addRep('traders', 4); const near = this.world.nearestPort(f.x, f.z, (q) => CROWNS.includes(q.nation)); this.addRep(near.nation, 2); c.addMorale(4); this.addXp(60); return 'Вы доводите баркас до ближнего берега. Рыбаки суют вам вяленую рыбу и обещают молиться. Команда довольна своим капитаном.'; }
      if (opt === 'hire') { const n = hire(4, 6); return n > 0 ? `Шестеро переглядываются и лезут на борт: +${n} к команде.` : 'Места в кубриках нет. Вы оставляете им бочонок воды.'; }
      c.addMorale(-3); return 'Команда провожает баркас глазами и молчит.';
    }
    return '';
  }

  // ————— Шаг симуляции —————
  // На карте двигает флот; в бою копит время и выполняет целое число фиксированных шагов. Возвращает долю для интерполяции.
  update(dtReal) {
    this.profile.stats.time += Math.min(0.25, dtReal);
    if (this.mode !== 'battle') { this.map.update(Math.min(0.25, dtReal)); return 1; }
    this.acc += Math.min(0.1, dtReal);
    let n = 0;
    while (this.acc >= STEP && n < 14) { this.step(STEP); this.acc -= STEP; n++; if (this.mode !== 'battle') { this.acc = 0; break; } }
    if (n >= 14) this.acc = 0;
    return this.acc / STEP;
  }

  step(dt) {
    const pl = this.player, b = this.battle;
    if (this.env.step(dt, pl.x, pl.z)) this.newDay();
    if (b) b.t += dt;
    if (pl.state === 'ok') {
      if (pl.manualRudder != null) { pl.rudderCmd = pl.manualRudder; pl.heading = pl.yaw + pl.r * 0.5; } else helmsman(pl);
    }
    const ships = this.ships;
    for (let i = ships.length - 1; i >= 0; i--) if (ships[i] && ships[i].ai) stepAI(this, ships[i], dt);

    for (let i = ships.length - 1; i >= 0; i--) {
      const s = ships[i];
      if (!s) continue;
      // Течь: зависит от пробоин, помпы и переборки сдерживают
      if (s.state === 'ok' || s.state === 'surrendered') {
        const want = (clamp01((0.5 - s.hull / s.stats.hull) / 0.5) * 0.42 * s.stats.flood) / s.stats.repair;
        s.flood += (want - s.flood) * dt * 0.25;
        if (this.env.storm > 0.45 && s.sailSet > 0.72 && !s.stats.storm && s.squad) s.sails = Math.max(s.stats.sails * 0.12, s.sails - s.stats.sails * 0.006 * dt * this.env.storm);
        if (s.squad && s.stats.regen && this.env.time - s.lastHit > 7) { const cap = Math.min(0.95, 0.55 + 0.15 * s.stats.regen), hm = s.stats.hull * cap, sm = s.stats.sails * cap; if (s.hull < hm) s.hull = Math.min(hm, s.hull + s.stats.hull * 0.0022 * s.stats.regen * dt); if (s.sails < sm) s.sails = Math.min(sm, s.sails + s.stats.sails * 0.004 * s.stats.regen * dt); }
      } else if (s.state === 'sinking') {
        s.sinkT += dt; s.flood = Math.min(1, s.flood + dt * 0.16);
        if (s.sinkT > 13 || s.y < -s.cls.L * 0.9 - 6) { if (s !== pl) { s.state = 'gone'; this.removeShip(s); continue; } }
      }
      stepShip(s, this.env, this.world, this.waves, dt);
    }
    for (let i = 0; i < ships.length; i++) for (let j = i + 1; j < ships.length; j++) {
      const a = ships[i], c = ships[j];
      if (a.state === 'sinking' && a.sinkT > 2.5) continue;
      if (c.state === 'sinking' && c.sinkT > 2.5) continue;
      const v = collideShips(a, c);
      if (v > 2.4) this.#crash(a, c, v);
    }
    this.combat.step(dt);
    this.#stepForts(dt);
    this.#stepFloats(dt);
    this.#stepPlayer(dt);
    if (this.mode === 'battle') this.quests.step(dt);
  }

  #crash(a, b, v) {
    const t = this.env.time;
    if (t - (a.crashT ?? -9) < 1.1 && a.crashW === b.id) return;
    a.crashT = b.crashT = t; a.crashW = b.id; b.crashW = a.id;
    const E = v * v * 0.5, c = lastContact, im = (a.mass * b.mass) / (a.mass + b.mass);
    const bow = (s) => ((c.cx - s.x) * Math.sin(s.yaw) + (c.cz - s.z) * Math.cos(s.yaw)) / s.cls.L > 0.3;
    const k = E * Math.pow(im, 0.75) * 0.5, ra = bow(a) ? a.stats.ram : 1, rb = bow(b) ? b.stats.ram : 1;
    // Учебную мишень тараном не взять: урок про залп, и случайный удар о бочку не должен его засчитать
    const both = a.role === 'dummy' || b.role === 'dummy' ? 0 : a.squad && b.squad ? 0.1 : 1;
    if (both > 0) {
      this.combat.damage(b, (k * ra * both) / Math.sqrt(rb), 0, 0, this.hostile(a, b) ? a : null);
      this.combat.damage(a, (k * rb * both) / Math.sqrt(ra), 0, 0, this.hostile(a, b) ? b : null);
    }
    this.emit('crash', c.cx, c.cz, v, a, b);
  }

  fortHostile(f) { return f.mad || (f.nation !== 'pirates' && this.nationHostile(f.nation)); }
  #stepForts(dt) {
    for (const f of this.forts) {
      if (f.hp <= 0) continue;
      f.t -= dt;
      if (f.t > 0) continue;
      f.t = 1;
      let best = null, bd = f.range;
      for (const s of this.ships) {
        if (s.state !== 'ok' || s.role === 'dummy') continue;
        const foe = s.squad || (s.quest && s.quest.ally) ? this.fortHostile(f) : f.nation === 'pirates' ? false : s.nation === 'pirates';
        if (!foe) continue;
        const d = dist(s.x, s.z, f.x, f.z);
        if (d < bd) { bd = d; best = s; }
      }
      if (best) {
        f.t = 8.5; this.combat.fortFire(f, best);
        if (best.squad) {
          this.combatT = 9;
          // Вне штурма о батарее легко не догадаться: говорим один раз за бой
          if (this.battle && this.battle.kind !== 'siege' && !this.battle.fortSaid) { this.battle.fortSaid = true; const p = this.world.portById[f.port]; this.toast(`По вам бьёт форт${p ? ` порта ${p.name}` : ''}. Уходите из красного круга на карте боя`, 'bad'); }
        }
      }
    }
  }

  #stepFloats(dt) {
    const fl = this.floats;
    for (let i = fl.length - 1; i >= 0; i--) {
      const f = fl[i];
      f.t += dt; f.y = this.waves.height(f.x, f.z);
      f.x += this.env.wx * 0.35 * dt; f.z += this.env.wz * 0.35 * dt;
      if (this.world.depth(f.x, f.z) < 1.5) { f.x -= this.env.wx * 0.5 * dt; f.z -= this.env.wz * 0.5 * dt; }
      let gone = f.t > f.life;
      if (!gone) for (const s of this.squad) {
        if (s.state !== 'ok') continue;
        const d = dist(f.x, f.z, s.x, s.z), R = s.cls.L * 0.5 + 6;
        if (d < R + 16 && f.t > 1.2) { const k = (dt * 15) / Math.max(1, d); f.x += (s.x - f.x) * k; f.z += (s.z - f.z) * k; }
        if (d < R && f.t > 1.2) { this.#pickup(f); gone = true; break; }
      }
      if (gone) { fl[i] = fl[fl.length - 1]; fl.pop(); }
    }
  }
  #pickup(f, quiet) {
    const sum = this.battle && this.battle.sum;
    let text = '';
    if (f.gold) { this.addGold(f.gold); text = `+${f.gold}`; }
    else if (f.good) {
      const had = this.cargoCount(f.good) - this.sealedCount(f.good), n = this.loadCargo(f.good, f.n);
      if (n > 0) { this.profile.costs[f.good] = ((this.profile.costs[f.good] || 0) * had) / (had + n); text = `${GOODS[f.good].name} +${n}`; if (sum) sum.goods[f.good] = (sum.goods[f.good] || 0) + n; } else text = 'Трюм полон';
    } else if (f.item) { const it = this.profile.items; it[f.item] = Math.min(12, (it[f.item] || 0) + 1); this.emit('items'); text = f.item === 'repair' ? 'Ремкомплект +1' : 'Пороховая бочка +1'; }
    if (!quiet) this.emit('pickup', f, text);
  }

  #stepPlayer(dt) {
    const s = this.player, b = this.battle;
    if (this.kegCd > 0) this.kegCd -= dt;
    if (this.repairCd > 0) this.repairCd -= dt;
    if (this.grappleCd > 0) this.grappleCd -= dt;
    if (this.repairT > 0) { const k = (dt / 5) * s.stats.repair; this.repairT -= dt; if (s.state === 'ok') { s.hull = Math.min(s.stats.hull, s.hull + s.stats.hull * 0.22 * k); s.sails = Math.min(s.stats.sails, s.sails + s.stats.sails * 0.3 * k); } }
    if (this.defeatT > 0) { this.defeatT -= dt; if (this.defeatT <= 0) { this.defeat(); return; } }
    this.scanT -= dt;
    if (this.combatT > 0) this.combatT -= dt;
    if (this.scanT > 0) return;
    this.scanT = 0.25;
    // Засевший на мели корабль просто стоит: без слов игрок не поймёт, почему нет хода
    this.stuckT = s.state === 'ok' && s.ground > 0.05 && s.speed < 2 ? (this.stuckT || 0) + 0.25 : 0;
    if (this.stuckT >= 1.5 && this.env.time - (this.stuckSaid ?? -99) > 25) { this.stuckSaid = this.env.time; this.toast('Корабль на мели. Прибавьте парусов и отворачивайте от берега на глубину', 'bad'); }
    let near = null, bd = Infinity, foes = 0, prizes = 0;
    for (const o of [...this.ships]) {
      if (o.squad) continue;
      if (o.state === 'surrendered') { prizes++; continue; }
      if (o.state !== 'ok') continue;
      const d = dist(s.x, s.z, o.x, o.z), foe = this.hostile(s, o);
      if (d > ESCAPE && o.role !== 'dummy' && b && !b.locked) { this.#escape(o); continue; }
      if (!foe) continue;
      if (o.role !== 'dummy') foes++;
      if (d < bd) { bd = d; near = o; }
    }
    this.nearFoe = near; this.nearFoeD = bd;
    const was = this.inCombat;
    this.inCombat = this.combatT > 0 || (!!near && bd < 260 && near.role !== 'dummy');
    if (was !== this.inCombat) this.emit('combat', this.inCombat);
    if (b) {
      const fort = this.forts.some((f) => f.hp > 0 && this.fortHostile(f) && dist(s.x, s.z, f.x, f.z) < f.range + 30);
      b.foes = foes; b.prizes = prizes; b.nearD = bd; b.fort = fort;
      if (foes) b.had = true;
      const can = !b.locked && s.state === 'ok' && this.defeatT <= 0 && !fort && (foes === 0 || (bd > 330 && this.combatT <= 0));
      if (can !== b.canLeave) { b.canLeave = can; this.emit('battleState', b); }
      const f = b.kind === 'siege' && b.port ? this.fortOf(b.port) : null;
      if (!b.won && b.had && foes === 0 && !b.locked && (!f || f.hp <= 0)) { b.won = true; this.emit('battleWon', b); }
    }
    const t = this.target;
    if (t && ((t.cls && (t.state === 'gone' || t.state === 'sinking')) || (!t.cls && t.hp <= 0) || dist(s.x, s.z, t.x, t.z) > (this.targetManual ? 420 : 300))) { this.target = null; this.targetManual = false; this.fortTarget = null; this.emit('target', null); }
    if (!this.target && near && bd < 300 && s.state === 'ok') { this.target = near; this.targetManual = false; this.emit('target', near); }
    // Цепкие пираты: пытаются взять нас на абордаж
    let g = null;
    if (!(this.grappleCd > 0) && s.state === 'ok') for (const o of this.ships) if (!o.squad && o.state === 'ok' && o.nation === 'pirates' && o.role !== 'dummy' && this.hostile(o, s) && o.crew > s.crew * 1.2 && o.ai && o.ai.target === s && this.hullGap(s, o) < 7 && Math.hypot(s.vx - o.vx, s.vz - o.vz) < 7) g = o;
    if (g) { if (!this.grapple || this.grapple.s !== g) { this.grapple = { s: g, t: 0 }; this.emit('grapple', g); } this.grapple.t += 0.25; if (this.grapple.t >= 5) { this.grapple = null; this.emit('boarded', g); } }
    else if (this.grapple) { this.grapple.t -= 0.4; if (this.grapple.t <= 0) { this.grapple = null; this.emit('grapple', null); } }
    if (this.env.storm > 0.45 && s.sailSet > 0.72 && !s.stats.storm && this.env.time > this.stormWarn) { this.stormWarn = this.env.time + 40; this.toast('Шторм рвёт паруса! Убавьте парусность', 'bad'); }
  }
  // Открывает карту вокруг точки: туман войны и порты
  explore(x, z) {
    const R = this.map.sight(), p = this.profile;
    for (const q of this.world.ports) if (!p.known[q.id] && dist(x, z, q.dockX, q.dockZ) < (q.hidden ? 95 : R * 0.8 + 60)) this.discover(q.id);
    const c = (v) => Math.floor((v + WORLD_HALF) / EXPLORE), n = Math.ceil(R / EXPLORE), cx = c(x), cz = c(z);
    let a = null;
    for (let j = cz - n; j <= cz + n; j++) for (let i = cx - n; i <= cx + n; i++) {
      if (i < 0 || j < 0 || i >= EXN || j >= EXN) continue;
      const k = j * EXN + i;
      if ((a || p.explored)[k] === '1' || dist(x, z, (i + 0.5) * EXPLORE - WORLD_HALF, (j + 0.5) * EXPLORE - WORLD_HALF) > R) continue;
      a ||= [...p.explored]; a[k] = '1';
    }
    if (a) { p.explored = a.join(''); this.emit('explored'); }
  }
  // Открыть на карте круг (лоции)
  reveal(x, z, R) {
    const p = this.profile, a = [...p.explored], c = (v) => Math.floor((v + WORLD_HALF) / EXPLORE), n = Math.ceil(R / EXPLORE), cx = c(x), cz = c(z);
    for (let j = cz - n; j <= cz + n; j++) for (let i = cx - n; i <= cx + n; i++) if (i >= 0 && j >= 0 && i < EXN && j < EXN && dist(x, z, (i + 0.5) * EXPLORE - WORLD_HALF, (j + 0.5) * EXPLORE - WORLD_HALF) <= R) a[j * EXN + i] = '1';
    p.explored = a.join(''); this.emit('explored');
  }

  // Наступили новые сутки (на карте или посреди боя)
  newDay() {
    const p = this.profile, day = this.day, rng = this.rng;
    this.eco.dailyEvents(day);
    const paid = p.gold; this.crew.daily();
    if (this.battle) this.battle.gold0 += p.gold - paid; // жалованье — не боевые потери
    // Плотник чинит на ходу
    for (const s of this.squad) {
      const r = s.stats.regen;
      if (!r || s.state !== 'ok' || this.mode === 'battle') continue;
      const cap = Math.min(0.95, 0.55 + 0.15 * r);
      if (s.hull < s.stats.hull * cap) s.hull = Math.min(s.stats.hull * cap, s.hull + s.stats.hull * 0.035 * r);
      if (s.sails < s.stats.sails * cap) s.sails = Math.min(s.stats.sails * cap, s.sails + s.stats.sails * 0.06 * r);
    }
    for (const f of this.forts) {
      if (f.hp <= 0) { if (this.now > f.downUntil) f.hp = f.hpMax * 0.5; }
      else if (f.hp < f.hpMax && this.mode === 'map') f.hp = Math.min(f.hpMax, f.hp + f.hpMax * 0.2);
    }
    // Войны вспыхивают и гаснут
    if (day % 20 === 0) {
      const pairs = []; for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) pairs.push([CROWNS[i], CROWNS[j]].sort().join('|'));
      const w = p.wars, k = rng.pick(pairs), [a, b] = k.split('|');
      if (w.includes(k)) { if (w.length > 1) { p.wars = w.filter((x) => x !== k); this.toast(`Мир: ${NATIONS[a].name} и ${NATIONS[b].name}`); this.emit('news', `${NATIONS[a].name} и ${NATIONS[b].name} заключили мир`); } }
      else if (w.length < 3) { w.push(k); this.toast(`Война: ${NATIONS[a].name} против ${NATIONS[b].gen}`); this.emit('news', `${NATIONS[a].name} объявила войну ${NATIONS[b].gen}`); }
    }
    // Эскадры вторжения
    if (p.wars.length && p.story > 0 && !this.map.count('invasion') && rng.chance(0.06)) {
      const pair = rng.pick(p.wars).split('|'), [a, b] = rng.chance(0.5) ? pair : pair.reverse();
      const targets = this.world.ports.filter((q) => q.nation === b && q.kind !== 'capital' && q.fort > 0);
      if (targets.length) { const q = rng.pick(targets); if (this.map.spawnInvasion(a, q)) this.toast(`${NATIONS[a].name} снарядила эскадру на ${q.name}`); }
    }
    // Банк
    if (p.deposit && p.deposit.sum > 0) p.deposit.sum *= 1 + p.deposit.rate;
    if (p.loan && day > p.loan.due) { p.loan.sum = Math.round(p.loan.sum * 1.02); if (!p.loan.late) { p.loan.late = true; this.toast('Срок займа вышел: долг растёт на 2% в сутки', 'bad'); } }
    for (const n in p.letters) if (p.letters[n] < day) { delete p.letters[n]; this.toast(`Каперский патент против ${NATIONS[n].gen} истёк`); }
    for (const n in p.license) if (p.license[n] < day) { delete p.license[n]; this.toast(`Торговая лицензия ${NATIONS[n].gen} истекла`); }
    this.quests.daily();
    this.emit('newDay', day);
  }

  // ————— Сохранение —————
  save() {
    const p = this.profile, afloat = this.squad.filter((s) => s.state === 'ok'), forts = {};
    for (const f of this.forts) if (f.hp < f.hpMax || f.gar) forts[f.port] = { hp: Math.round(f.hp), down: +(f.downUntil || 0).toFixed(2), gar: f.gar || 0 };
    return JSON.stringify({ v: 2, profile: p, squad: afloat.map(serializeShip), active: Math.max(0, afloat.indexOf(this.player)), day: this.env.day, clock: +this.env.clock.toFixed(4), wind: +this.env.windDir.toFixed(2),
      eco: this.eco.serialize(), docked: this.docked ? this.docked.id : null, map: this.map.serialize(), forts, tut: this.quests.tut ? this.quests.tut.step : null });
  }
  load(json) {
    const d = typeof json === 'string' ? JSON.parse(json) : json;
    if (!d || (d.v !== 1 && d.v !== 2) || !d.squad || !d.squad.length || !d.profile) throw new Error('Неизвестный формат сохранения');
    const base = newProfile({ nation: d.profile.nation }), old = d.v === 1, src = d.profile;
    const prof = { ...base, ...src, v: 2, stats: { ...base.stats, ...src.stats }, ammo: { ...base.ammo, ...src.ammo }, items: { ...base.items, ...src.items }, rep: { ...base.rep, ...src.rep }, known: { ...src.known, portofranco: true },
      perks: (src.perks || []).filter((x) => PERK_BY_ID[x]), relics: (src.relics || []).filter((x) => RELICS[x]), relicsOn: (src.relicsOn || []).filter((x) => RELICS[x]) };
    if (!Array.isArray(prof.officers)) { // первая версия: по одному офицеру на должность
      let id = 1;
      prof.officers = Object.entries(prof.officers || {}).filter(([r]) => OFFICERS[r]).map(([role, o]) => ({ id: id++, name: o.name || OFFICERS[role].name, role, level: clamp(o.level || 1, 1, OFFICER_MAX), xp: 0, trait: 'steady', post: 'staff' }));
      prof.offSeq = id;
    }
    if (old) { // срочные контракты старого мира закрываем без штрафа
      prof.contracts = (prof.contracts || []).filter((q) => ['deliver', 'bring', 'hunt'].includes(q.type)).map((q) => ({ ...q, sealed: q.type === 'deliver', deadline: d.day + d.clock + 30 }));
      if (!prof.contracts.some((q) => q.id === prof.tracked)) prof.tracked = 'story';
    }
    this.#boot(prof);
    this.eco.load(d.eco);
    this.env.day = d.day; this.env.clock = d.clock; this.env.windDir = this.env.windTo = d.wind;
    for (const q of d.squad) { if (!SHIPS[q.cls]) continue; const s = deserializeShip(q, this.captainFxRaw); this.addToSquad(s); }
    if (!this.squad.length) throw new Error('В сохранении нет кораблей');
    this.takeHelm(clamp(d.active || 0, 0, this.squad.length - 1), true);
    prof.docked = (prof.docked || []).filter((q) => SHIPS[q.cls]);
    for (const o of prof.officers) if (o.post !== 'staff' && !this.squad.some((s) => s.uid === o.post)) o.post = 'staff';
    this.refreshCaptain();
    if (old || prof.food == null) prof.food = Math.ceil(this.crew.foodPerDay() * 14);
    const last = this.world.portById[prof.lastPort] || this.world.portById[prof.home];
    if (d.map) this.map.load(d.map);
    else { const q = d.squad[clamp(d.active || 0, 0, d.squad.length - 1)]; if (q && isFinite(q.x) && isFinite(q.z)) this.map.place(q.x, q.z, q.yaw || 0); else this.map.placeAtPort(last); }
    const f = this.map.fleet;
    if (!isFinite(f.x) || !isFinite(f.z) || this.world.depth(f.x, f.z) < 3 || !this.world.findPath(f.x, f.z, last.dockX, last.dockZ)) this.map.placeAtPort(last);
    if (!this.map.tokens.length) this.map.seed();
    for (const q of this.forts) { const o = d.forts && d.forts[q.port]; if (o) { q.hp = Math.min(q.hpMax, o.hp); q.downUntil = o.down || 0; q.gar = o.gar || 0; } }
    this.env.stepMap(0, f.x, f.z);
    this.explore(f.x, f.z);
    this.ready = true;
    if (prof.story === 0) this.quests.resumeTutorial(d.tut); else this.quests.recheck();
    this.emit('start');
    if (d.docked && this.world.portById[d.docked] && this.mode === 'map') { this.docked = this.world.portById[d.docked]; this.map.placeAtPort(this.docked); this.emit('port', this.docked, null); }
  }
  powerRatio(s) { return shipPower(s) / Math.max(1, shipPower(this.player)); }
}
export { sideNormal };
