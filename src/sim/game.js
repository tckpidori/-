// Ядро симуляции. Не знает ни о DOM, ни о three.js — его можно гонять в Node.
import { Emitter } from '../core/emitter.js';
import { RNG } from '../core/rng.js';
import { clamp, clamp01, dist, angleDiff, wrapAngle } from '../core/math.js';
import { World, WORLD_HALF } from './world.js';
import { WaveField } from './waves.js';
import { Env, DAY_LEN } from './env.js';
import { stepShip, helmsman, collideShips, lastContact, initBody } from './physics.js';
import { Combat, sideFor, sideNormal, SIDE_ARC } from './combat.js';
import { createShip, captainFx, restat, refreshShip, serializeShip, deserializeShip, cargoFree, shipPower } from './ship.js';
import { stepAI, makeAI, followPath } from './ai.js';
import { Economy } from './economy.js';
import { Quests } from './quests.js';
import { Spawner } from './spawner.js';
import { PortService } from './port-service.js';
import { Boarding } from './boarding.js';
import { NATIONS, CROWNS, HOSTILE_REP, SHIP_NAMES, CAPTAIN_NAMES } from '../data/nations.js';
import { SHIPS, AMMO } from '../data/ships.js';
import { GOODS } from '../data/goods.js';
import { PORTS, PORT_BY_ID } from '../data/ports.js';
import { SEA_EVENTS, ELITES } from '../data/story.js';
import { MAX_LEVEL, xpForLevel, PERK_BY_ID, PERKS, RELICS, RELIC_TREASURE } from '../data/captain.js';

export const STEP = 1 / 60;
export const EXPLORE = 80; // размер клетки «разведанной» карты
export const EXN = Math.ceil((WORLD_HALF * 2) / EXPLORE);
const DIFF = {
  easy: { taken: 0.55, skill: -0.14, name: 'Юнга' },
  normal: { taken: 0.8, skill: 0, name: 'Капитан' },
  hard: { taken: 1.1, skill: 0.15, name: 'Морской волк' },
};
export const DIFFICULTIES = DIFF;

export function newProfile(o = {}) {
  const nation = o.nation || 'england', rep = { england: 0, france: 0, spain: 0, holland: 0, pirates: -20, traders: 0 };
  rep[nation] = 20;
  const home = PORTS.find((p) => p.nation === nation && p.kind === 'capital');
  const known = {};
  for (const p of PORTS) if (p.nation === nation) known[p.id] = true;
  PORTS.filter((p) => p.kind === 'factory').sort((a, b) => dist(a.x, a.z, home.x, home.z) - dist(b.x, b.z, home.x, home.z)).slice(0, 2).forEach((p) => { known[p.id] = true; });
  const foe = { england: 'spain', spain: 'england', france: 'holland', holland: 'france' };
  // На каждый товар родного порта капитан с первого дня знает хотя бы одного покупателя
  for (const good of home.prod) {
    const buyers = PORTS.filter((p) => p.need.includes(good) && p.nation !== foe[nation] && p.nation !== 'pirates').sort((a, b) => dist(a.x, a.z, home.x, home.z) - dist(b.x, b.z, home.x, home.z));
    if (buyers.length && !buyers.some((p) => known[p.id])) known[buyers[0].id] = true;
  }
  return {
    v: 1, name: o.name || 'Капитан', nation, home: home.id, difficulty: o.difficulty || 'normal', gold: 900, xp: 0, level: 1, points: 0,
    perks: [], officers: {}, relics: [], relicsOn: [], rep, items: { repair: 2, keg: 1 }, ammo: { chain: 20, grape: 20, fire: 0 },
    story: 0, storyN: 0, contracts: [], tracked: 'story', maps: [], known, factories: {}, docked: [], costs: {}, elites: [], victory: false,
    wars: [[nation, foe[nation]].sort().join('|')], explored: '0'.repeat(EXN * EXN), lastPort: home.id,
    stats: { sunk: 0, captured: 0, profit: 0, dist: 0, treasure: 0, contracts: 0, defeats: 0, time: 0 },
  };
}

export class Game extends Emitter {
  constructor(seed = 1717) {
    super();
    this.world = new World(seed);
    this.ready = false;
  }
  #boot(profile) {
    this.profile = profile;
    this.rng = new RNG((Date.now() ^ 0x5bd1e995) >>> 0);
    this.waves = new WaveField(this.world);
    this.env = new Env(this.world, this.waves, this.rng);
    this.eco = new Economy(this.rng);
    this.combat = new Combat(this);
    this.quests = new Quests(this);
    this.spawner = new Spawner(this);
    this.port = new PortService(this);
    this.ships = []; this.squad = []; this.floats = []; this.forts = [];
    this.player = null; this.target = null; this.fortTarget = null; this.targetManual = false;
    this.autopilot = null; this.docked = null; this.steered = 0; this.squadHold = false;
    this.inCombat = false; this.combatT = 0; this.grapple = null; this.repairT = 0; this.repairCd = 0; this.defeatT = 0; this.acc = 0; this.warp = 1; this.exploreT = 0; this.stormWarn = 0;
    this.difficulty = DIFF[profile.difficulty] || DIFF.normal;
    this.refreshCaptain();
    for (const p of this.world.ports) if (p.fort > 0) {
      const hp = 900 * Math.pow(p.fort, 1.5);
      this.forts.push({ id: `fort-${p.id}`, port: p.id, nation: p.nation, x: p.fortX, z: p.fortZ, y: this.world.height(p.fortX, p.fortZ), hp, hpMax: hp, guns: 2 + p.fort * 2, cal: [0, 12, 18, 24][p.fort], t: this.rng.range(0, 4), range: 175 + p.fort * 8, mad: false, vx: 0, vz: 0, yaw: 0 });
    }
  }
  newGame(opts = {}) {
    this.#boot(newProfile(opts));
    const p = this.profile, home = this.world.portById[p.home];
    const at = this.world.openWater(this.rng, home.dockX + home.dx * 130, home.dockZ + home.dz * 130, 0, 70, 200) || { x: home.dockX + home.dx * 60, z: home.dockZ + home.dz * 60 };
    const s = createShip('tartane', { nation: p.nation, role: 'player', name: opts.shipName || 'Старая калоша', guns: { kind: 'cannon', cal: 6 }, crewCount: 18, x: at.x, z: at.z, yaw: wrapAngle(home.dir + 0.6), capFx: this.captainFxRaw });
    this.addToSquad(s); this.takeHelm(0, true);
    this.env.windDir = this.env.windTo = s.yaw + 1.9;
    this.env.step(0, s.x, s.z);
    this.#explore();
    this.ready = true;
    this.quests.startTutorial();
    this.emit('start');
  }

  // ————— Капитан —————
  get now() { return this.env.day + this.env.clock; }
  get day() { return this.env.day; }
  get squadMax() { return 3 + this.captain.squad; }
  refreshCaptain() {
    const fx = (this.captainFxRaw = captainFx(this.profile)), g = (k) => fx[k] || 0;
    this.captain = { trade: g('trade'), yard: g('yard'), factory: g('factory'), fear: g('fear'), squad: g('squad'), sight: g('sight') };
    for (const s of this.squad || []) restat(s, fx);
    this.emit('captain');
  }
  addGold(n) { this.profile.gold = Math.max(0, Math.round(this.profile.gold + n)); this.emit('gold', this.profile.gold, n); }
  addXp(n) {
    const p = this.profile;
    p.xp += Math.round(n);
    while (p.level < MAX_LEVEL && p.xp >= xpForLevel(p.level)) { p.xp -= xpForLevel(p.level); p.level++; p.points++; this.emit('levelUp', p.level); }
    this.emit('xp');
  }
  addRep(nation, n) {
    const r = this.profile.rep;
    if (r[nation] == null) return;
    const was = r[nation];
    r[nation] = clamp(was + n, -100, 100);
    if (was >= HOSTILE_REP && r[nation] < HOSTILE_REP) this.toast(`${NATIONS[nation].name} объявила вас врагом`, 'bad');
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
    if (a.nation === b.nation) return false;
    if (a.nation === 'pirates' || b.nation === 'pirates') return true;
    return this.atWar(a.nation, b.nation) && (a.role === 'patrol' || b.role === 'patrol' || a.role === 'escort' || b.role === 'escort');
  }

  // ————— Флот игрока —————
  addToSquad(s) {
    s.squad = true; s.role = 'player'; s.nation = this.profile.nation;
    if (this.player && s !== this.player) {
      const L = this.player; initBody(s, L.x - Math.sin(L.yaw) * 40 + 20, L.z - Math.cos(L.yaw) * 40, L.yaw);
    }
    this.squad.push(s);
    if (!this.ships.includes(s)) this.ships.push(s);
    restat(s, this.captainFxRaw);
    this.#wire(s); this.#reslot(); this.emit('squad');
  }
  removeFromSquad(s) {
    const i = this.squad.indexOf(s);
    if (i < 0) return;
    this.squad.splice(i, 1); this.removeShip(s); s.squad = false;
    if (s === this.player && this.squad.length) this.takeHelm(0, true); else this.#reslot();
    this.emit('squad');
  }
  replaceShip(old, s) {
    const i = this.squad.indexOf(old), was = old === this.player;
    s.squad = true; s.role = 'player'; s.nation = this.profile.nation;
    initBody(s, old.x, old.z, old.yaw); this.#wire(s);
    this.squad[i] = s; this.removeShip(old); this.ships.push(s); old.squad = false;
    if (was) this.takeHelm(i, true); else this.#reslot();
    this.emit('squad');
  }
  #reslot() {
    let k = 1;
    for (const s of this.squad) {
      if (s === this.player) { s.ai = null; s.player = true; s.boost = 1; continue; }
      s.player = false;
      s.ai = makeAI('squad', { leader: this.player, slot: k++, aggr: 0.55, rangeK: 0.48 }); s.skill = 0.62;
    }
  }
  takeHelm(i, silent) {
    const s = this.squad[i];
    if (!s || s.state !== 'ok') return false;
    this.player = s; this.autopilot = null; this.grapple = null;
    s.heading = s.yaw; this.#reslot();
    this.emit('helm', s, silent); return true;
  }
  #wire(s) {
    s.onGround = (v) => {
      if (this.env.time - (s.groundT ?? -9) < 0.9) return;
      s.groundT = this.env.time;
      const d = s.stats.hull * 0.0021 * v * v * 0.55 * s.stats.ground;
      this.combat.damage(s, Math.min(d, s.stats.hull * 0.16), 0, 0, null);
      this.emit('ground', s, v);
    };
  }
  squadFree() { return this.squad.reduce((a, s) => a + cargoFree(s), 0); }
  squadCargo() { const o = {}; for (const s of this.squad) for (const k in s.cargo) if (s.cargo[k] > 0) o[k] = (o[k] || 0) + s.cargo[k]; return o; }
  cargoCount(g) { let n = 0; for (const s of this.squad) n += s.cargo[g] || 0; return n; }
  sealedCount(g) { let n = 0; for (const q of this.profile.contracts) if (q.type === 'deliver' && q.good === g) n += q.qty; return n; }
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

  // ————— Чужие корабли —————
  spawn(cls, o, ai) {
    o.name ||= this.rng.pick(SHIP_NAMES[o.nation] || SHIP_NAMES.traders);
    o.captain ||= this.rng.pick(CAPTAIN_NAMES[o.nation] || CAPTAIN_NAMES.traders);
    o.skill = clamp(o.skill ?? 0.4, 0.05, 1);
    const s = createShip(cls, o);
    s.ai = ai; s.sailSet = s.sailTarget = ai.mode === 'idle' ? 0 : 0.8;
    if (o.role === 'dummy') s.mad = true;
    if (!s.gold) s.gold = Math.round(Math.pow(s.cls.tier, 1.75) * 130 * this.rng.range(0.6, 1.4) * (o.role === 'merchant' ? 1.3 : 1));
    this.#wire(s); this.ships.push(s); this.emit('spawn', s);
    return s;
  }
  spawnPack(leader, list) {
    return list.map((c, i) => {
      const sg = i % 2 ? 1 : -1, x = leader.x + Math.cos(leader.yaw) * 38 * sg, z = leader.z - Math.sin(leader.yaw) * 38 * sg;
      return this.spawn(c, { nation: leader.nation, role: leader.nation === 'pirates' ? 'pirate' : 'escort', x, z, yaw: leader.yaw, skill: Math.max(0.3, leader.skill - 0.12), crew: 0.7, sailColor: leader.nation === 'pirates' ? leader.sailColor : 'ecru' }, makeAI('escort', { leader, slot: i + 1, aggr: 0.6, rangeK: 0.45 }));
    });
  }
  removeShip(s) {
    const i = this.ships.indexOf(s);
    if (i >= 0) this.ships.splice(i, 1);
    if (s.state !== 'gone' && !s.squad) s.state = 'gone';
    if (this.target === s) { this.target = null; this.targetManual = false; }
    for (const o of this.ships) if (o.ai && o.ai.target === s) o.ai.target = null;
    this.emit('despawn', s);
  }
  newRoute(s) {
    const near = this.world.ports.filter((p) => { const d = dist(s.x, s.z, p.dockX, p.dockZ); return d > 260 && d < 1500 && (s.nation === 'pirates' ? true : p.nation !== 'pirates'); });
    const p = this.rng.pick(near.length ? near : this.world.ports);
    s.ai.path = this.world.findPath(s.x, s.z, p.dockX, p.dockZ); s.ai.pi = 1; s.ai.dest = p.id;
    if (!s.ai.path) this.removeShip(s);
  }
  arrived(s) {
    if (s.quest && this.quests.escortArrived(s)) { s.quest = null; }
    if (dist(s.x, s.z, this.player.x, this.player.z) > 230) this.removeShip(s);
    else { s.ai = makeAI('route', {}); this.newRoute(s); }
  }

  // ————— События боя —————
  onAttack(by, s, dmg) {
    if (by.squad && !s.squad) {
      s.hurtBy = (s.hurtBy || 0) + dmg;
      if (!this.hostile(by, s) && s.state === 'ok') {
        s.mad = true;
        for (const o of this.ships) if (!o.squad && o.nation === s.nation && o.role !== 'merchant' && dist(o.x, o.z, s.x, s.z) < 320) o.mad = true;
        for (const f of this.forts) if (f.nation === s.nation && dist(f.x, f.z, s.x, s.z) < 260) f.mad = true;
        if (s.nation !== 'pirates') { this.addRep(s.nation, -7); this.toast(`Вы напали на корабль ${NATIONS[s.nation].gen}`, 'bad'); this.emit('crime', s); }
      }
      if (s.ai && s.ai.mode !== 'follow') s.ai.target ||= by;
    }
    if (s.squad || by.squad) this.combatT = 9;
  }
  hitFort(f, b) {
    const a = AMMO[b.ammo];
    if (b.owner.squad) {
      if (!f.mad && !this.nationHostile(f.nation)) { f.mad = true; this.addRep(f.nation, -12); this.toast(`Вы обстреляли форт ${NATIONS[f.nation].gen}`, 'bad'); }
      f.mad = true; this.combatT = 9;
    }
    f.hp = Math.max(0, f.hp - b.dmg * a.hull * 0.8);
    this.emit('hit', b.x, b.y, b.z, { s: f, zone: 'fort', dmg: b.dmg * a.hull * 0.8, ammo: b.ammo, by: b.owner });
    if (f.hp <= 0) {
      f.downUntil = this.now + 1.5; this.emit('fortDown', f); this.emit('explosion', f.x, f.y + 4, f.z, 16);
      if (b.owner.squad) { this.addXp(250 * PORT_BY_ID[f.port].fort); this.toast('Форт подавлен! Войдите в порт, чтобы взять добычу', 'good'); }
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
      if (ours) this.#reward(s, false);
      this.#wreckLoot(s);
    } else if (s === this.player) {
      const alive = this.squad.findIndex((x) => x !== s && x.state === 'ok');
      if (alive >= 0) { this.toast(`«${s.name}» тонет! Вы перебрались на другой корабль`, 'bad'); this.#loseShip(s, this.squad[alive]); } else this.defeatT = 4.5;
    } else { this.toast(`Мы потеряли «${s.name}»`, 'bad'); this.#loseShip(s, this.player); }
  }
  #loseShip(s, next) {
    const sealed = this.profile.contracts.filter((q) => q.type === 'deliver').length;
    this.squad.splice(this.squad.indexOf(s), 1); s.squad = false; s.lost = true; s.ai = null; s.player = false;
    this.takeHelm(this.squad.indexOf(next), false); this.emit('squad');
    if (sealed) this.emit('cargo');
  }
  #reward(s, captured) {
    const p = this.profile, t = s.cls.tier;
    if (s.role === 'dummy') { this.quests.onDefeated(s); return; }
    p.stats[captured ? 'captured' : 'sunk']++;
    this.addXp(Math.round(42 * Math.pow(t, 1.65) * (s.elite ? 3 : 1)));
    if (s.nation === 'pirates') {
      const near = this.world.nearestPort(s.x, s.z, (q) => CROWNS.includes(q.nation) && !this.nationHostile(q.nation));
      if (near) this.addRep(near.nation, 2);
      this.addRep('pirates', -1);
      const prize = Math.round((85 * Math.pow(t, 1.5)) / 10) * 10; this.addGold(prize); this.emit('prize', s, prize);
    } else {
      this.addRep(s.nation, s.nation === 'traders' ? -4 : -6);
      this.addRep('pirates', 2);
      for (const n of CROWNS) if (n !== s.nation && this.atWar(n, s.nation)) this.addRep(n, 3);
    }
    if (s.elite) { p.elites.push(s.elite); this.giveRelic(ELITES[s.elite].relic); }
    this.quests.onDefeated(s);
  }
  #wreckLoot(s) {
    if (s.role === 'dummy') { this.spawnLoot(s.x + 4, s.z, { gold: 40 }); return; }
    this.spawnLoot(s.x, s.z, { gold: Math.round(s.gold * 0.55) });
    const goods = Object.entries(s.cargo).filter(([, n]) => n > 0);
    let n = clamp(s.cls.tier + 1, 2, 6);
    for (const [g, q] of goods) { const k = Math.max(1, Math.round((q * 0.4) / 2)); for (let i = 0; i < 2 && n > 0; i++, n--) this.spawnLoot(s.x, s.z, { good: g, n: k }); }
    if (this.rng.chance(0.2)) this.spawnLoot(s.x, s.z, { item: this.rng.pick(['repair', 'keg']) });
  }
  spawnLoot(x, z, what) {
    const a = this.rng.range(0, 6.28), d = this.rng.range(4, 20);
    this.floats.push({ type: 'loot', x: x + Math.sin(a) * d, z: z + Math.cos(a) * d, y: 0, t: 0, life: 110, ...what });
  }

  // ————— Управление игрока —————
  steer(heading) {
    const s = this.player;
    if (!s) return;
    this.steered += Math.abs(angleDiff(heading, s.heading)) * 0.5 + 0.004;
    s.heading = heading;
    if (this.autopilot) { this.autopilot = null; this.warp = 1; this.emit('autopilot', null); }
  }
  setSails(v) { if (this.player) { this.player.sailTarget = clamp01(v); if (v === 0 && this.autopilot) { this.autopilot = null; this.warp = 1; this.emit('autopilot', null); } this.emit('sails', v); } }
  sailTo(x, z, port = null) {
    const s = this.player, path = this.world.findPath(s.x, s.z, x, z);
    if (!path) { this.toast('Туда не пройти', 'bad'); return false; }
    this.autopilot = { path, pi: Math.min(1, path.length - 1), dest: port, x, z };
    s.sailTarget = Math.max(s.sailTarget, 1); this.emit('autopilot', this.autopilot); return true;
  }
  selectTarget(t) { this.target = t; this.targetManual = !!t; this.fortTarget = t && t.port ? t : null; this.emit('target', t); }
  setAmmo(id) {
    if (id !== 'round' && (this.profile.ammo[id] || 0) <= 0) { this.toast('Этих снарядов нет. Купите в мастерской', 'bad'); return false; }
    for (const s of this.squad) if (s === this.player) s.ammo = id;
    this.emit('ammo', id); return true;
  }
  // Возвращает причину отказа или 'fired'
  fire({ tight = 1, dx = 0, dz = 0, force = false } = {}) {
    const s = this.player, t = this.target;
    if (!s || s.state !== 'ok') return 'no';
    const R = this.combat.maxRange(s);
    if (t && (t.hp > 0 || t.state === 'ok')) {
      const friendly = t.cls ? !this.hostile(s, t) : !(t.mad || this.nationHostile(t.nation));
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
    if (this.repairT > 0 || this.repairCd > 0) return 'wait';
    if (!it.repair) return 'none';
    if (s.hull >= s.stats.hull * 0.995 && s.sails >= s.stats.sails * 0.995 && s.fire <= 0) return 'full';
    it.repair--; this.repairT = 5; this.repairCd = 18; s.fire = 0; this.emit('items'); this.emit('repair', s); return 'ok';
  }
  useKeg() {
    const it = this.profile.items;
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
    if (!s || s.state !== 'ok') return null;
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
    const s = this.player;
    this.grapple = null;
    if (foe.state === 'surrendered') return { loot: this.lootOf(foe) };
    const bosun = this.profile.officers.bosun?.level || 0;
    return { fight: new Boarding(this.rng, s, foe, { meBoard: s.stats.board, foeBoard: 0.78 + foe.skill * 0.42 + (foe.elite ? 0.12 : 0), crewSave: s.stats.crewSave, defending, readBonus: bosun * 0.07 }) };
  }
  finishBoarding(b) {
    const s = this.player, foe = b.foe;
    s.crew = Math.max(1, Math.round(b.a.crew)); foe.crew = Math.max(0, Math.round(b.b.crew));
    refreshShip(s); refreshShip(foe);
    this.combatT = 6;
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
  takeLoot(l, take, fate) {
    const s = l.ship, c = s.cls;
    this.addGold(l.gold); s.gold = 0;
    for (const g in take) { const n = Math.min(take[g], s.cargo[g] || 0); if (n > 0) { const k = this.loadCargo(g, n); const have = this.cargoCount(g); this.profile.costs[g] = ((this.profile.costs[g] || 0) * (have - k)) / Math.max(1, have); } }
    if (l.recruits > 0) { this.player.crew += l.recruits; refreshShip(this.player); }
    this.#reward(s, true);
    if (fate === 'squad' && this.squad.length < this.squadMax) {
      const need = Math.min(c.crewMin, Math.max(3, Math.floor(this.player.crew * 0.4)));
      this.player.crew -= need; refreshShip(this.player);
      const n = createShip(c.id, { name: s.name, mods: s.mods, guns: s.guns, sailColor: s.sailColor, hullColor: s.hullColor, crewCount: need, capFx: this.captainFxRaw });
      n.hull = Math.max(n.stats.hull * 0.25, (s.hull / s.stats.hull) * n.stats.hull); n.sails = Math.max(n.stats.sails * 0.3, (s.sails / s.stats.sails) * n.stats.sails);
      const at = { x: s.x, z: s.z, yaw: s.yaw };
      this.removeShip(s); this.addToSquad(n); initBody(n, at.x, at.z, at.yaw); refreshShip(n);
      this.quests.recheck();
    } else if (fate === 'prize') { const v = this.prizeValue(s); this.addGold(v); this.removeShip(s); this.toast(`Призовая команда увела «${s.name}»: +${v}`, 'good'); }
    else if (fate === 'free') { s.state = 'ok'; s.mad = false; s.ai = makeAI('route', {}); s.quest = null; s.freed = true; if (s.nation !== 'pirates') this.addRep(s.nation, 4); s.hurtBy = 0; }
    else { s.state = 'sinking'; s.sinkT = 0; s.list = 1; s.trim = 0.5; s.flood = 0.4; this.emit('scuttle', s); }
    this.emit('squad');
  }
  prizeValue(s) { return Math.round((s.cls.price * 0.16 * (0.4 + 0.6 * (s.hull / s.stats.hull))) / 10) * 10; }

  defeat(text) {
    const p = this.profile, s = this.player;
    this.defeatT = 0; p.stats.defeats++;
    const lost = Math.round(p.gold * 0.15);
    this.addGold(-lost);
    for (const q of [...p.contracts]) if (['deliver', 'passenger', 'escort'].includes(q.type)) this.quests.abandon(q.id);
    for (const x of this.squad) { x.cargo = {}; x.fire = 0; refreshShip(x); }
    p.costs = {};
    const port = this.world.nearestPort(s.x, s.z, (q) => !this.nationHostile(q.nation) && p.known[q.id]) || this.world.portById[p.home];
    for (const x of [...this.ships]) if (!x.squad) this.removeShip(x);
    this.combat.clear(); this.floats.length = 0; this.quests.live = {};
    if (!this.ships.includes(s)) this.ships.push(s);
    if (!this.squad.includes(s)) this.squad.push(s);
    s.squad = true; s.state = 'ok'; s.hull = s.stats.hull * 0.45; s.sails = s.stats.sails * 0.6; s.crew = Math.max(Math.ceil(s.stats.crewMin), Math.round(s.stats.crew * 0.25), 5); s.flood = 0; refreshShip(s);
    initBody(s, port.dockX + port.dx * 20, port.dockZ + port.dz * 20, port.dir);
    this.takeHelm(this.squad.indexOf(s), true); this.target = null; this.combatT = 0;
    this.env.clock = (this.env.clock + 0.3) % 1;
    this.emit('defeat', { text: text || 'Корабль ушёл под воду. Вас подобрали рыбаки, а остов подняли на буксир.', port, gold: lost });
  }

  // ————— Порт —————
  dockable() {
    const s = this.player; if (s.state !== 'ok') return null;
    for (const p of this.world.ports) {
      const d = dist(s.x, s.z, p.dockX, p.dockZ);
      if (d < 52 + s.cls.L * 0.3) return p;
    }
    return null;
  }
  portStatus(p) {
    const f = this.forts.find((x) => x.port === p.id), st = this.eco.ports[p.id];
    if (f && f.hp <= 0) return 'raid';
    if (st.closed && st.closed > this.now) return 'closed';
    if (p.nation !== 'pirates' && this.nationHostile(p.nation)) return 'hostile';
    if (f && f.mad) return 'angry';
    return 'open';
  }
  enterPort(p) {
    this.docked = p; this.autopilot = null; this.warp = 1; this.profile.lastPort = p.id; this.combatT = 0; this.grapple = null; this.target = null; this.targetManual = false;
    for (const s of this.squad) { s.sailTarget = 0; s.fire = 0; }
    this.discover(p.id); this.env.clock += 0.02; if (this.env.clock >= 1) this.#newDay(true);
    this.quests.onArrive(p.id);
    this.eco.remember(p.id, this.day);
    this.quests.recheck();
    this.emit('port', p);
  }
  leavePort() {
    const p = this.docked; if (!p) return;
    this.eco.remember(p.id, this.day);
    this.docked = null;
    this.squad.forEach((s, i) => {
      const k = s === this.player ? 0 : i || 1;
      initBody(s, p.dockX + p.dx * (22 + k * 4) + p.dz * k * 26 * (i % 2 ? 1 : -1), p.dockZ + p.dz * (22 + k * 4) - p.dx * k * 26 * (i % 2 ? 1 : -1), p.dir);
      s.reload = [0, 0];
    });
    this.player.sailTarget = 0.5; this.player.heading = this.player.yaw;
    for (const o of [...this.ships]) if (!o.squad && !o.quest && dist(o.x, o.z, p.dockX, p.dockZ) < 120) this.removeShip(o);
    this.emit('sails', 0.5); this.emit('leavePort', p);
  }
  raidPort(p) {
    const loot = Math.round(({ capital: 9000, colony: 4200, pirate: 3600 }[p.kind] || 1500) * (0.7 + 0.2 * this.threatTier()) * this.rng.range(0.85, 1.2)), st = this.eco.ports[p.id];
    this.addGold(loot); const crew = this.player.crew; this.player.crew = Math.max(1, Math.round(crew * 0.82)); refreshShip(this.player);
    const got = {}; for (const g of p.prod) { const n = this.loadCargo(g, Math.min(40, Math.floor(st.stock[g] * 0.4))); if (n) { got[g] = n; st.stock[g] -= n; } }
    this.addRep(p.nation, -30); if (p.nation !== 'pirates') this.addRep('pirates', 10); for (const n of CROWNS) if (this.atWar(n, p.nation)) this.addRep(n, 8);
    st.closed = this.now + 4; this.addXp(900 * p.fort);
    const f = this.forts.find((x) => x.port === p.id); if (f) { f.hp = f.hpMax * 0.35; f.mad = true; f.t = 25; }
    return { gold: loot, goods: got, crew: Math.round(crew - this.player.crew) };
  }
  // Кому из известных портов нужен товар: ближние первыми
  buyersOf(good, x, z, exceptId) {
    return this.world.ports.filter((p) => p.id !== exceptId && p.need.includes(good) && this.profile.known[p.id] && !this.nationHostile(p.nation)).sort((a, b) => dist(a.dockX, a.dockZ, x, z) - dist(b.dockX, b.dockZ, x, z));
  }
  discover(pid, silent) {
    const p = this.profile;
    if (p.known[pid]) return;
    p.known[pid] = true; this.addXp(60);
    if (!silent) this.toast(`Открыт порт: ${PORT_BY_ID[pid].name}`, 'good');
    this.emit('discover', pid);
  }

  // ————— Клады —————
  addTreasureMap() {
    const taken = new Set(this.profile.maps.map((m) => m.island)), s = this.player;
    const near = this.world.wild.filter((i) => !taken.has(i.id)).sort((a, b) => dist(a.x, a.z, s.x, s.z) - dist(b.x, b.z, s.x, s.z));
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
  diggable() { const s = this.player; if (s.state !== 'ok') return null; return this.profile.maps.find((m) => dist(s.x, s.z, m.x, m.z) < 34) || null; }
  dig(m) {
    const p = this.profile, rng = this.rng, out = { gold: Math.round((700 + 520 * Math.pow(m.tier, 1.6)) * rng.range(0.8, 1.35)), goods: {}, relic: null };
    p.maps = p.maps.filter((x) => x !== m); p.stats.treasure++;
    this.addGold(out.gold); this.addXp(150 + 90 * m.tier);
    const g = rng.pick(['silver', 'silk', 'spice', 'weapons']), n = this.loadCargo(g, rng.int(4, 8 + m.tier * 3)); if (n) out.goods[g] = n;
    const rel = RELIC_TREASURE.filter((r) => !p.relics.includes(r));
    if (rel.length && rng.chance(0.38 + 0.12 * p.stats.treasure)) { out.relic = rng.pick(rel); this.giveRelic(out.relic); }
    if (rng.chance(0.35)) {
      const w = this.world.openWater(rng, m.x, m.z, 170, 250);
      if (w) { const c = this.threatTier() >= 3 ? 'brig' : 'sloop'; this.spawn(c, { nation: 'pirates', role: 'pirate', x: w.x, z: w.z, yaw: 0, skill: 0.4 + this.difficulty.skill, sailColor: 'black' }, makeAI('hunt', { target: this.player, mem: 15, aggr: 0.7 })).mad = true; out.ambush = true; }
    }
    return out;
  }
  // Исход случайной встречи
  resolveEvent(kind, opt) {
    const rng = this.rng, t = this.threatTier(), s = this.player, p = this.profile;
    const ev = SEA_EVENTS[kind].options.find((o) => o.id === opt);
    if (ev.cost) { if (p.gold < ev.cost) return 'Не хватает денег.'; this.addGold(-ev.cost); }
    const gold = (a, b) => { const g = Math.round(rng.range(a, b) * (0.7 + 0.4 * t)); this.addGold(g); return g; };
    if (kind === 'castaway') {
      if (opt === 'save') { if (s.crew < s.stats.crew) { s.crew += 1; refreshShip(s); } this.addXp(40); const near = this.world.nearestPort(s.x, s.z, (q) => CROWNS.includes(q.nation)); this.addRep(near.nation, 3); return `Моряк остаётся в команде. ${NATIONS[near.nation].name} благодарна (+3 к отношению).`; }
      this.spawnLoot(s.x + Math.sin(s.yaw) * 60, s.z + Math.cos(s.yaw) * 60, { good: rng.pick(['rum', 'sugar', 'coffee', 'cloth']), n: rng.int(6, 14) });
      this.spawnLoot(s.x + Math.sin(s.yaw) * 70, s.z + Math.cos(s.yaw) * 70, { gold: Math.round(rng.range(80, 220) * t) });
      return 'Он показывает рукой вперёд: бочки ещё на плаву. Вы подбираете и его самого, разумеется.';
    }
    if (kind === 'wreck') {
      if (opt === 'search') { if (rng.chance(0.68)) return `В каюте капитана — сундучок. Монет в нём: ${gold(150, 420)}.`; const d = Math.round(s.stats.hull * 0.08); this.combat.damage(s, d, 0, 2, null); return `Тлевший фитиль дошёл до пороха. Корпус −${d}.`; }
      if (opt === 'crew') { const n = Math.min(rng.int(3, 9), Math.floor(s.stats.crew - s.crew)); if (n <= 0) { this.addXp(50); return 'Выжившие есть, но места нет. Вы оставляете им шлюпку и воду.'; } s.crew += n; refreshShip(s); return `Из трюма выбираются моряки: +${n} к команде.`; }
      return 'Огонёк гаснет за кормой.';
    }
    if (kind === 'trader') {
      if (opt === 'kits') { p.items.repair = Math.min(12, p.items.repair + 3); this.emit('items'); return 'Доски сухие, гвозди ровные. Честная сделка.'; }
      if (opt === 'ammo') { p.ammo.chain = Math.min(120, p.ammo.chain + 20); p.ammo.grape = Math.min(120, p.ammo.grape + 20); this.emit('items'); return 'Погреб заметно потяжелел.'; }
      return 'Купец машет шляпой и отстаёт.';
    }
    if (kind === 'bottle') { if (p.maps.length < 3 && rng.chance(0.6)) { this.addTreasureMap(); return 'Это карта клада! Крестик появился на вашей карте.'; } return `«…прощай, Марта, деньги в бутылке». И правда, монет там ${gold(60, 160)}.`; }
    if (kind === 'whales') {
      if (opt === 'watch') { this.addXp(70 + 20 * t); s.boostT = 25; return 'Команда молчит и улыбается. Киты идут рядом, и корабль будто легче скользит: +15% хода на время.'; }
      if (rng.chance(0.45)) return `Удача: ворвань ушла за ${gold(260, 520)} монет.`;
      const d = Math.round(s.stats.hull * 0.12); this.combat.damage(s, d, 0, 3, null); s.vr += 1.1; return `Хвост размером с грот бьёт в борт. Корпус −${d}.`;
    }
    return '';
  }

  // ————— Шаг симуляции —————
  // Копит реальное время и выполняет целое число фиксированных шагов. Возвращает долю для интерполяции.
  update(dtReal) {
    this.acc += Math.min(0.1, dtReal) * this.warp;
    let n = 0;
    while (this.acc >= STEP && n < 14) { this.step(STEP); this.acc -= STEP; n++; if (this.docked) { this.acc = 0; break; } }
    if (n >= 14) this.acc = 0;
    return this.acc / STEP;
  }

  step(dt) {
    const pl = this.player;
    if (this.env.step(dt, pl.x, pl.z)) this.#newDay();
    this.eco.step(dt / DAY_LEN);
    for (const id in this.profile.factories) { const f = this.profile.factories[id]; f.stock = Math.min(this.port.factoryCap(id), f.stock + (this.port.factoryRate(id) * dt) / DAY_LEN); }

    // Игрок: рулевой или автопилот
    if (pl.state === 'ok') {
      if (this.autopilot) this.#autopilot();
      if (pl.manualRudder != null) { pl.rudderCmd = pl.manualRudder; pl.heading = pl.yaw + pl.r * 0.5; } else helmsman(pl);
      pl.boost = pl.boostT > 0 ? ((pl.boostT -= dt), 1.15) : 1;
    }
    const ships = this.ships;
    for (let i = ships.length - 1; i >= 0; i--) if (ships[i].ai) stepAI(this, ships[i], dt);

    for (let i = ships.length - 1; i >= 0; i--) {
      const s = ships[i];
      if (!s) continue;
      // Течь: зависит от пробоин, помпы сдерживают
      if (s.state === 'ok' || s.state === 'surrendered') {
        const want = clamp01((0.5 - s.hull / s.stats.hull) / 0.5) * 0.42 / s.stats.repair;
        s.flood += (want - s.flood) * dt * 0.25;
        if (this.env.storm > 0.45 && s.sailSet > 0.72 && !s.stats.storm && s.squad) s.sails = Math.max(s.stats.sails * 0.12, s.sails - s.stats.sails * 0.006 * dt * this.env.storm);
        if (s.squad) {
          if (s.stats.regen && this.env.time - s.lastHit > 7) { const cap = 0.55 + 0.15 * s.stats.regen; if (s.hull < s.stats.hull * cap) s.hull += s.stats.hull * 0.0022 * s.stats.regen * dt; if (s.sails < s.stats.sails * cap) s.sails += s.stats.sails * 0.004 * s.stats.regen * dt; }
        }
      } else if (s.state === 'sinking') {
        s.sinkT += dt; s.flood = Math.min(1, s.flood + dt * 0.16);
        if (s.sinkT > 13 || s.y < -s.cls.L * 0.9 - 6) { if (s !== pl) { s.state = 'gone'; this.removeShip(s); continue; } }
      }
      stepShip(s, this.env, this.world, this.waves, dt);
    }
    for (let i = 0; i < ships.length; i++) for (let j = i + 1; j < ships.length; j++) {
      const a = ships[i], b = ships[j];
      if (a.state === 'sinking' && a.sinkT > 2.5) continue;
      if (b.state === 'sinking' && b.sinkT > 2.5) continue;
      const v = collideShips(a, b);
      if (v > 2.4) this.#crash(a, b, v);
    }
    this.combat.step(dt);
    this.#stepForts(dt);
    this.#stepFloats(dt);
    this.#stepPlayer(dt);
    this.quests.step(dt);
    this.spawner.step(dt);
  }

  #crash(a, b, v) {
    const t = this.env.time;
    if (t - (a.crashT ?? -9) < 1.1 && a.crashW === b.id) return;
    a.crashT = b.crashT = t; a.crashW = b.id; b.crashW = a.id;
    const E = v * v * 0.5, c = lastContact, im = (a.mass * b.mass) / (a.mass + b.mass);
    const bow = (s) => ((c.cx - s.x) * Math.sin(s.yaw) + (c.cz - s.z) * Math.cos(s.yaw)) / s.cls.L > 0.3;
    const k = E * Math.pow(im, 0.75) * 0.5, ra = bow(a) ? a.stats.ram : 1, rb = bow(b) ? b.stats.ram : 1;
    const both = a.squad && b.squad ? 0.1 : 1;
    this.combat.damage(b, (k * ra * both) / Math.sqrt(rb), 0, 0, this.hostile(a, b) ? a : null);
    this.combat.damage(a, (k * rb * both) / Math.sqrt(ra), 0, 0, this.hostile(a, b) ? b : null);
    this.emit('crash', c.cx, c.cz, v, a, b);
  }

  #autopilot() {
    const s = this.player, ap = this.autopilot;
    if (this.steerT > 0) { this.steerT--; return; }
    this.steerT = 10;
    const save = s.sailTarget;
    const done = followPath(this, s, ap, ap.dest ? 30 : 18);
    if (save < 0.9) s.sailTarget = Math.min(s.sailTarget, save);
    if (done) { this.autopilot = null; this.warp = 1; s.sailTarget = ap.dest ? 0 : 0.35; this.emit('sails', s.sailTarget); this.emit('autopilot', null, true); }
  }

  #stepForts(dt) {
    for (const f of this.forts) {
      if (f.hp <= 0) { if (this.now > f.downUntil) f.hp = f.hpMax * 0.5; continue; }
      f.t -= dt;
      if (f.t > 0) continue;
      f.t = 1;
      let best = null, bd = f.range;
      for (const s of this.ships) {
        if (s.state !== 'ok' || s.role === 'dummy') continue;
        const foe = s.squad ? f.mad || (f.nation !== 'pirates' && this.nationHostile(f.nation)) : f.nation === 'pirates' ? false : s.nation === 'pirates';
        if (!foe) continue;
        const d = dist(s.x, s.z, f.x, f.z);
        if (d < bd) { bd = d; best = s; }
      }
      if (best) { f.t = 8.5; this.combat.fortFire(f, best); if (best.squad) this.combatT = 9; }
      else if (f.hp < f.hpMax) f.hp = Math.min(f.hpMax, f.hp + f.hpMax * 0.002);
    }
  }

  #stepFloats(dt) {
    const fl = this.floats;
    for (let i = fl.length - 1; i >= 0; i--) {
      const f = fl[i];
      f.t += dt; f.y = this.waves.height(f.x, f.z);
      if (f.type === 'loot' || f.type === 'event') { f.x += this.env.wx * 0.35 * dt; f.z += this.env.wz * 0.35 * dt; }
      if (this.world.depth(f.x, f.z) < 1.5) { f.x -= this.env.wx * 0.5 * dt; f.z -= this.env.wz * 0.5 * dt; }
      let gone = f.t > f.life;
      if (!gone) for (const s of this.squad) {
        if (s.state !== 'ok') continue;
        const d = dist(f.x, f.z, s.x, s.z), R = s.cls.L * 0.5 + 6;
        if (f.type === 'loot') {
          if (d < R + 16 && f.t > 1.2) { const k = (dt * 15) / Math.max(1, d); f.x += (s.x - f.x) * k; f.z += (s.z - f.z) * k; }
          if (d < R && f.t > 1.2) { this.#pickup(f); gone = true; break; }
        } else if (f.type === 'event' && s === this.player && d < R + 12) { gone = true; this.emit('seaEvent', f.kind); break; }
      }
      if (gone) { fl[i] = fl[fl.length - 1]; fl.pop(); }
    }
  }
  #pickup(f) {
    let text = '';
    if (f.gold) { this.addGold(f.gold); text = `+${f.gold}`; }
    else if (f.good) {
      const had = this.cargoCount(f.good) - this.sealedCount(f.good), n = this.loadCargo(f.good, f.n);
      if (n > 0) { this.profile.costs[f.good] = ((this.profile.costs[f.good] || 0) * had) / (had + n); text = `${GOODS[f.good].name} +${n}`; } else text = 'Трюм полон';
    } else if (f.item) { const it = this.profile.items; it[f.item] = Math.min(12, (it[f.item] || 0) + 1); this.emit('items'); text = f.item === 'repair' ? 'Ремкомплект +1' : 'Пороховая бочка +1'; }
    this.emit('pickup', f, text);
  }

  #stepPlayer(dt) {
    const s = this.player, p = this.profile;
    p.stats.time += dt; p.stats.dist += Math.hypot(s.vx, s.vz) * dt;
    if (this.kegCd > 0) this.kegCd -= dt;
    if (this.repairCd > 0) this.repairCd -= dt;
    if (this.grappleCd > 0) this.grappleCd -= dt;
    if (this.repairT > 0) { const k = (dt / 5) * s.stats.repair; this.repairT -= dt; if (s.state === 'ok') { s.hull = Math.min(s.stats.hull, s.hull + s.stats.hull * 0.22 * k); s.sails = Math.min(s.stats.sails, s.sails + s.stats.sails * 0.3 * k); } }
    if (this.defeatT > 0) { this.defeatT -= dt; if (this.defeatT <= 0) { this.defeat(); return; } }
    this.scanT = (this.scanT || 0) - dt;
    if (this.combatT > 0) this.combatT -= dt;
    if (this.scanT <= 0) {
      this.scanT = 0.25;
      let near = null, bd = 230;
      for (const o of this.ships) { if (o.squad || o.state !== 'ok' || !this.hostile(s, o)) continue; const d = dist(s.x, s.z, o.x, o.z); if (d < bd) { bd = d; near = o; } }
      this.nearFoe = near; this.nearFoeD = near ? bd : Infinity;
      const was = this.inCombat;
      this.inCombat = this.combatT > 0 || (!!near && bd < 200 && near.role !== 'dummy');
      if (was !== this.inCombat) this.emit('combat', this.inCombat);
      if (this.inCombat && this.warp > 1) { this.warp = 1; this.emit('warp', 1); }
      if (this.autopilot && near && bd < 190 && near.role !== 'dummy' && near.ai && near.ai.target && near.ai.target.squad) { this.autopilot = null; this.emit('autopilot', null); this.toast('Враг рядом! Берите штурвал', 'bad'); }
      const t = this.target;
      if (t && ((t.cls && (t.state === 'gone' || t.state === 'sinking')) || (!t.cls && t.hp <= 0) || dist(s.x, s.z, t.x, t.z) > (this.targetManual ? 330 : 250))) { this.target = null; this.targetManual = false; this.fortTarget = null; this.emit('target', null); }
      if (!this.target && near && s.state === 'ok') { this.target = near; this.targetManual = false; this.emit('target', near); }
      // Цепкие пираты: пытаются взять нас на абордаж
      let g = null;
      if (!(this.grappleCd > 0) && s.state === 'ok') for (const o of this.ships) if (!o.squad && o.state === 'ok' && o.nation === 'pirates' && o.role !== 'dummy' && this.hostile(o, s) && o.crew > s.crew * 1.2 && o.ai && o.ai.target === s && this.hullGap(s, o) < 7 && Math.hypot(s.vx - o.vx, s.vz - o.vz) < 7) g = o;
      if (g) { if (!this.grapple || this.grapple.s !== g) { this.grapple = { s: g, t: 0 }; this.emit('grapple', g); } this.grapple.t += 0.25; if (this.grapple.t >= 5) { this.grapple = null; this.emit('boarded', g); } }
      else if (this.grapple) { this.grapple.t -= 0.4; if (this.grapple.t <= 0) { this.grapple = null; this.emit('grapple', null); } }
      if (this.env.storm > 0.45 && s.sailSet > 0.72 && !s.stats.storm && this.env.time > this.stormWarn) { this.stormWarn = this.env.time + 40; this.toast('Шторм рвёт паруса! Убавьте парусность', 'bad'); }
    }
    this.exploreT -= dt;
    if (this.exploreT <= 0) { this.exploreT = 0.7; this.#explore(); }
  }
  #explore() {
    const s = this.player, R = this.captain.sight ? 330 : 210, p = this.profile;
    for (const q of this.world.ports) if (!p.known[q.id] && dist(s.x, s.z, q.x, q.z) < R + 90) this.discover(q.id);
    const c = (v) => Math.floor((v + WORLD_HALF) / EXPLORE), n = Math.ceil(R / EXPLORE), cx = c(s.x), cz = c(s.z);
    let a = null;
    for (let z = cz - n; z <= cz + n; z++) for (let x = cx - n; x <= cx + n; x++) {
      if (x < 0 || z < 0 || x >= EXN || z >= EXN) continue;
      const k = z * EXN + x;
      if ((a || p.explored)[k] === '1' || dist(s.x, s.z, (x + 0.5) * EXPLORE - WORLD_HALF, (z + 0.5) * EXPLORE - WORLD_HALF) > R) continue;
      a ||= [...p.explored]; a[k] = '1';
    }
    if (a) { p.explored = a.join(''); this.emit('explored'); }
  }

  #newDay(manual) {
    if (manual) { this.env.clock -= 1; this.env.day++; }
    this.eco.dailyEvents(this.day);
    // Войны вспыхивают и гаснут
    if (this.day % 5 === 0) {
      const pairs = []; for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) pairs.push([CROWNS[i], CROWNS[j]].sort().join('|'));
      const w = this.profile.wars, k = this.rng.pick(pairs), [a, b] = k.split('|');
      if (w.includes(k)) { if (w.length > 1) { this.profile.wars = w.filter((x) => x !== k); this.toast(`Мир: ${NATIONS[a].name} и ${NATIONS[b].name}`); } }
      else if (w.length < 3) { w.push(k); this.toast(`Война: ${NATIONS[a].name} против ${NATIONS[b].name}`); }
    }
    for (const f of this.forts) if (!this.nationHostile(f.nation)) f.mad = false;
    this.emit('newDay', this.day);
  }

  // ————— Сохранение —————
  save() {
    const p = this.profile, afloat = this.squad.filter((s) => s.state === 'ok');
    return JSON.stringify({ v: 1, profile: p, squad: afloat.map(serializeShip), active: Math.max(0, afloat.indexOf(this.player)), day: this.env.day, clock: +this.env.clock.toFixed(4), wind: +this.env.windDir.toFixed(2), eco: this.eco.serialize(), docked: this.docked ? this.docked.id : null });
  }
  load(json) {
    const d = typeof json === 'string' ? JSON.parse(json) : json;
    if (!d || d.v !== 1 || !d.squad || !d.squad.length) throw new Error('Неизвестный формат сохранения');
    const base = newProfile({ nation: d.profile.nation });
    this.#boot({ ...base, ...d.profile, stats: { ...base.stats, ...d.profile.stats }, perks: d.profile.perks.filter((x) => PERK_BY_ID[x]) });
    this.eco.load(d.eco);
    this.env.day = d.day; this.env.clock = d.clock; this.env.windDir = this.env.windTo = d.wind;
    for (const q of d.squad) { if (!SHIPS[q.cls]) continue; const s = deserializeShip(q, this.captainFxRaw); s.squad = true; this.addToSquad(s); initBody(s, q.x, q.z, q.yaw); }
    this.takeHelm(Math.min(d.active, this.squad.length - 1), true);
    const pl = this.player;
    if (this.world.depth(pl.x, pl.z) < pl.cls.D + 1) { const h = this.world.portById[this.profile.lastPort]; initBody(pl, h.dockX + h.dx * 20, h.dockZ + h.dz * 20, h.dir); }
    this.env.step(0, pl.x, pl.z);
    // Контракты с живыми участниками пересоздаются сами; конвой начинается заново рядом
    if (this.profile.story === 0) this.quests.startTutorial();
    this.ready = true; this.emit('start');
    if (d.docked && this.world.portById[d.docked]) { this.docked = this.world.portById[d.docked]; this.emit('port', this.docked); }
  }
  powerRatio(s) { return shipPower(s) / Math.max(1, shipPower(this.player)); }
}
export { sideNormal };
