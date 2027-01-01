// Контракты губернаторов, сюжет и обучение.
import { STORY, ELITES } from '../data/story.js';
import { GOODS } from '../data/goods.js';
import { PORTS, PORT_BY_ID } from '../data/ports.js';
import { NATIONS, CROWNS, CAPTAIN_NAMES, SHIP_NAMES } from '../data/nations.js';
import { SHIPS } from '../data/ships.js';
import { dist, clamp } from '../core/math.js';
import { portGoods } from './economy.js';
import { makeAI } from './ai.js';

const r10 = (v) => Math.round(v / 10) * 10;
export const MAX_CONTRACTS = 4;
const TIER_CLS = { 1: ['sloop'], 2: ['lugger', 'sloop'], 3: ['brig', 'xebec'], 4: ['corvette', 'xebec'], 5: ['frigate', 'galleon'], 6: ['frigate', 'lineship'] };

export class Quests {
  constructor(g) { this.g = g; this.live = {}; this.tut = null; }
  get p() { return this.g.profile; }
  get story() { return STORY[this.p.story]; }
  active() { return this.p.contracts; }

  // ————— Доска контрактов —————
  board(pid) {
    const st = this.g.eco.ports[pid];
    if (!st.board || this.g.now - st.board.day > 1.2) st.board = { day: this.g.now, list: this.#generate(PORT_BY_ID[pid]) };
    return st.board.list;
  }
  #generate(p) {
    const g = this.g, rng = g.rng, out = [], n = p.kind === 'capital' ? 5 : 4, tier = g.threatTier();
    const kinds = p.nation === 'pirates'
      ? [['bring', 2], ['hunt', 2], ['passenger', 1.6], ['deliver', 1.5]]
      : [['deliver', 2.4], ['bring', 1.7], ['bounty', 2.4], ['escort', 1.6], ['passenger', 1.5], ['hunt', 1.3], ['survey', 1]];
    const used = {};
    for (let i = 0; i < n; i++) {
      const k = rng.weighted(kinds.map(([a, w]) => [a, w / (1 + 2.5 * (used[a] || 0))]));
      used[k] = (used[k] || 0) + 1;
      const c = this.#make(k, p, tier, rng);
      if (c) out.push(c);
    }
    return out;
  }
  #make(type, p, tier, rng) {
    const g = this.g, id = `${type}-${Math.floor(rng.next() * 1e9).toString(36)}`;
    const far = PORTS.filter((q) => q.id !== p.id && !g.nationHostile(q.nation) && dist(p.x, p.z, q.x, q.z) < 1500 && (q.nation !== 'pirates' || p.nation === 'pirates'));
    const q = rng.pick(far.length ? far : PORTS.filter((z) => z.id !== p.id)), d = dist(p.x, p.z, q.x, q.z);
    const base = { id, type, from: p.id, nation: p.nation, rep: rng.int(3, 5) };
    if (type === 'deliver') {
      const good = rng.pick(p.prod.concat(portGoods(p))), cap = Math.max(20, g.player.stats.cargo), qty = clamp(Math.round(cap * rng.range(0.25, 0.55) / 5) * 5, 10, 160);
      const rw = r10(d * 0.55 + qty * GOODS[good].base * 0.38 + 120);
      return { ...base, to: q.id, good, qty, reward: rw, xp: r10(rw * 0.16), days: Math.ceil(d / 380) + 2, title: `Доставить: ${GOODS[good].name.toLowerCase()}, ${qty}`, text: `Груз уже на причале. Отвезите его в порт ${q.name}. Место в трюме: ${qty}.` };
    }
    if (type === 'bring') {
      const pool = p.need.concat(p.need, portGoods(p)).filter((x) => !p.prod.includes(x)), good = rng.pick(pool), cap = Math.max(20, g.player.stats.cargo);
      const qty = clamp(Math.round(cap * rng.range(0.2, 0.5) / 5) * 5, 10, 120), rw = r10(qty * GOODS[good].base * 1.95 + 150);
      return { ...base, good, qty, to: p.id, reward: rw, xp: r10(rw * 0.1), days: rng.int(5, 8), title: `Раздобыть: ${GOODS[good].name.toLowerCase()}, ${qty}`, text: `${p.name} платит вдвое против обычного. Где взять — ваше дело.` };
    }
    if (type === 'passenger') {
      const t = d / 9.5 + 45, rw = r10(d * 0.85 + 260 + tier * 130);
      return { ...base, to: q.id, reward: rw, xp: r10(rw * 0.18), seconds: Math.round(t), title: 'Срочный пассажир', text: `Человек в дорожном плаще должен быть в порту ${q.name} как можно скорее. О причинах лучше не спрашивать.`, chase: rng.chance(0.55) };
    }
    if (type === 'bounty') {
      const tt = clamp(tier + rng.int(-1, 1), 1, 6), cls = rng.pick(TIER_CLS[tt]), c = SHIPS[cls], w = g.world.openWater(rng, p.x, p.z, 380, 800) || { x: p.x + 400, z: p.z };
      const rw = r10(320 * Math.pow(c.tier, 1.75) + d * 0.1 + 250), cap = rng.pick(CAPTAIN_NAMES.pirates), nm = rng.pick(SHIP_NAMES.pirates);
      return { ...base, rep: 5, cls, captain: cap, ship: nm, x: Math.round(w.x), z: Math.round(w.z), reward: rw, xp: r10(rw * 0.2), days: 8, title: `Награда за голову: ${cap}`, text: `${c.name} «${nm}» замечен в этих водах. Потопить или взять на абордаж.` };
    }
    if (type === 'escort') {
      const w = g.world.portById[p.id], path = g.world.findPath(w.dockX, w.dockZ, g.world.portById[q.id].dockX, g.world.portById[q.id].dockZ);
      if (!path) return null;
      const len = g.world.pathLength(w.dockX, w.dockZ, path), cls = tier >= 4 ? 'galleon' : tier >= 2 ? 'flute' : 'sloop', rw = r10(len * 0.9 + tier * 420 + 250);
      return { ...base, rep: 5, to: q.id, cls, ship: rng.pick(SHIP_NAMES.traders), reward: rw, xp: r10(rw * 0.22), title: `Конвой до порта ${q.name}`, text: `${SHIPS[cls].name} с ценным грузом выходит вместе с вами. Разбойники наверняка уже знают.` };
    }
    if (type === 'hunt') {
      const foes = p.nation === 'pirates' ? CROWNS : CROWNS.filter((n) => g.atWar(n, p.nation)).concat(['pirates']);
      const foe = rng.pick(foes), n = rng.int(2, 3), rw = r10(n * (260 * Math.pow(Math.max(1, tier - 0.5), 1.5) + 220));
      return { ...base, rep: 6, foe, n, done: 0, reward: rw, xp: r10(rw * 0.2), days: 12, title: foe === 'pirates' ? 'Очистить воды' : `Война: ${NATIONS[foe].name}`, text: `Потопить или захватить кораблей ${NATIONS[foe].gen}: ${n}.` };
    }
    if (type === 'survey') {
      const pts = [];
      for (let i = 0; i < 3; i++) { const w = g.world.openWater(rng, p.x, p.z, 260, 620); if (w) { pts.push({ x: Math.round(w.x), z: Math.round(w.z), ok: false }); } }
      if (pts.length < 3) return null;
      const rw = r10(560 + tier * 190);
      return { ...base, pts, reward: rw, xp: r10(rw * 0.24), days: 8, title: 'Промер глубин', text: 'Картографу нужны замеры в трёх точках. Подойдите к каждой вехе.' };
    }
    return null;
  }

  accept(c) {
    const g = this.g, p = this.p;
    if (p.contracts.length >= MAX_CONTRACTS) return { ok: false, msg: `Не больше ${MAX_CONTRACTS} контрактов сразу` };
    if (c.type === 'deliver' && g.squadFree() < c.qty) return { ok: false, msg: `Нужно ${c.qty} мест в трюме, свободно ${g.squadFree()}` };
    const q = { ...c, accepted: g.now };
    if (c.days) q.deadline = g.now + c.days;
    if (c.type === 'passenger') q.left = c.seconds;
    if (c.type === 'deliver') g.loadCargo(c.good, c.qty, 0);
    if (c.type === 'deliver') q.sealed = true;
    p.contracts.push(q);
    const b = g.eco.ports[c.from].board; if (b) b.list = b.list.filter((x) => x.id !== c.id);
    p.tracked = q.id;
    g.emit('quest', 'accept', q);
    return { ok: true };
  }
  abandon(id) {
    const q = this.p.contracts.find((c) => c.id === id);
    if (!q) return;
    this.#drop(q);
    if (q.type === 'deliver') this.g.takeCargo(q.good, q.qty);
    this.g.addRep(q.nation, -3);
    this.g.emit('quest', 'abandon', q);
  }
  #drop(q) {
    const p = this.p; p.contracts = p.contracts.filter((c) => c !== q);
    if (p.tracked === q.id) p.tracked = p.contracts[0]?.id || 'story';
    const s = this.live[q.id];
    if (s && s.state === 'ok' && q.type === 'escort') s.ai = makeAI('route', {});
    delete this.live[q.id];
  }
  #complete(q) {
    const g = this.g;
    this.#drop(q);
    g.addGold(q.reward); g.addXp(q.xp); g.addRep(q.nation, q.rep); g.profile.stats.contracts++;
    g.emit('quest', 'done', q);
  }
  #fail(q, why) {
    this.#drop(q);
    if (q.type === 'deliver') this.g.takeCargo(q.good, q.qty);
    this.g.addRep(q.nation, -4);
    this.g.emit('quest', 'fail', { ...q, why });
  }

  // ————— События мира —————
  onArrive(pid) {
    const g = this.g;
    for (const q of [...this.p.contracts]) {
      if (q.type === 'deliver' && q.to === pid) {
        if (g.cargoCount(q.good) >= q.qty) { g.takeCargo(q.good, q.qty); this.#complete(q); } else this.#fail(q, 'Груз утрачен');
      } else if (q.type === 'bring' && q.to === pid && g.cargoCount(q.good) >= q.qty) { g.takeCargo(q.good, q.qty); this.#complete(q); }
      else if (q.type === 'passenger' && q.to === pid) this.#complete(q);
    }
    if (this.tut && this.tut.step === 'dock') this.#tutNext();
  }
  onDefeated(s) { // потоплен или захвачен нами
    for (const q of [...this.p.contracts]) {
      if (q.type === 'bounty' && s.quest?.id === q.id) this.#complete(q);
      else if (q.type === 'hunt' && s.nation === q.foe && s.role !== 'dummy') { q.done++; if (q.done >= q.n) this.#complete(q); else this.g.emit('quest', 'progress', q); }
    }
    if (s.nation === 'pirates' && s.role !== 'dummy') this.storyEvent('pirate');
    if (s.elite) this.storyEvent(s.elite);
    if (this.tut && this.tut.step === 'target' && s.role === 'dummy') this.#tutNext();
  }
  storyEvent(type, v) {
    const p = this.p, st = this.story;
    if (!st || st.end) return;
    if (type === 'trade') { p.storyN = (p.storyN || 0) + v; }
    let ok = false;
    if (st.id === 'trade') ok = type === 'trade' && p.storyN >= st.need;
    else if (st.elite) ok = type === st.elite;
    else ok = st.id === type;
    if (ok) this.advance();
  }
  // Условие могло выполниться раньше, чем шаг стал активным
  recheck() {
    const g = this.g, st = this.story, p = this.p;
    if (!st || st.end) return;
    if (st.id === 'upgrade' && g.squad.some((s) => Object.values(s.mods).some((v) => v > 0))) this.advance();
    else if (st.id === 'officer' && Object.keys(p.officers).length) this.advance();
    else if (st.id === 'bigger' && g.squad.some((s) => s.cls.tier >= 3)) this.advance();
    else if (st.elite && p.elites.includes(st.elite)) this.advance();
  }
  advance() {
    const g = this.g, st = this.story;
    this.p.story++; this.p.storyN = 0;
    g.addGold(st.gold || 0); g.addXp(st.xp || 0);
    if (st.elite && st.elite !== 'valet') g.addRep('england', 2), g.addRep('france', 2), g.addRep('spain', 2), g.addRep('holland', 2);
    g.emit('story', st, this.story);
    if (st.id === 'lair') g.emit('victory');
    this.recheck();
  }

  step(dt) {
    const g = this.g, pl = g.player;
    if (this.tut) this.#stepTutorial(dt);
    this.t = (this.t || 0) - dt;
    for (const q of this.p.contracts) if (q.type === 'passenger') { q.left -= dt; if (q.left <= 0) { this.#fail(q, 'Пассажир опоздал'); break; } }
    if (this.t > 0) return;
    this.t = 0.5;
    for (const q of [...this.p.contracts]) {
      if (q.deadline && g.now > q.deadline) { this.#fail(q, 'Срок вышел'); continue; }
      const s = this.live[q.id];
      if (q.type === 'bounty') {
        if (!s || s.state === 'gone') { if (dist(pl.x, pl.z, q.x, q.z) < 480) this.#spawnBounty(q); }
        else { q.x = Math.round(s.x); q.z = Math.round(s.z); if (dist(pl.x, pl.z, s.x, s.z) > 760) { g.removeShip(s); delete this.live[q.id]; } }
      } else if (q.type === 'escort') {
        if (!s) this.#spawnEscort(q);
        else if (s.state !== 'ok') this.#fail(q, 'Купец погиб');
        else {
          const left = dist(s.x, s.z, g.world.portById[q.to].dockX, g.world.portById[q.to].dockZ);
          q.total ||= left;
          const away = dist(pl.x, pl.z, s.x, s.z);
          // Без охраны купец сбавляет ход и ждёт
          s.boost = away > 230 ? 0.35 : 1;
          q.waves ||= 0;
          if (q.waves < (g.threatTier() >= 3 ? 2 : 1) && left < q.total * (q.waves ? 0.32 : 0.64) && away < 220) { q.waves++; this.#ambush(s); }
        }
      } else if (q.type === 'survey') {
        for (const a of q.pts) if (!a.ok && dist(pl.x, pl.z, a.x, a.z) < 26) { a.ok = true; g.emit('quest', 'progress', q); }
        if (q.pts.every((a) => a.ok)) this.#complete(q);
      } else if (q.type === 'passenger' && q.chase && !q.chased && q.left < q.seconds * 0.72) {
        q.chased = true; this.#ambush(pl, 1);
      }
    }
    // Легендарные капитаны ждут в своих водах
    const el = this.story?.elite && ELITES[this.story.elite];
    if (el) {
      const s = this.live.elite;
      if ((!s || s.state === 'gone') && dist(pl.x, pl.z, el.x, el.z) < 430) this.#spawnElite(el);
      else if (s && s.state === 'ok' && dist(pl.x, pl.z, s.x, s.z) > 900) { for (const e of s.pack || []) g.removeShip(e); g.removeShip(s); delete this.live.elite; }
    }
  }
  escortArrived(s) {
    const q = this.p.contracts.find((c) => this.live[c.id] === s);
    if (q) { delete this.live[q.id]; this.#complete(q); return true; }
    return false;
  }
  #spawnBounty(q) {
    const g = this.g, w = g.world.openWater(g.rng, q.x, q.z, 0, 60) || g.world.openWater(g.rng, q.x, q.z, 20, 200);
    if (!w) return;
    const t = SHIPS[q.cls].tier;
    this.live[q.id] = g.spawn(q.cls, { nation: 'pirates', role: 'pirate', name: q.ship, captain: q.captain, x: w.x, z: w.z, yaw: g.rng.range(-3, 3), skill: 0.45 + t * 0.05 + g.difficulty.skill, quest: { id: q.id }, sailColor: 'black', crew: 0.75 }, makeAI('hunt', { home: { x: w.x, z: w.z }, aggr: 0.6, rangeK: 0.45 }));
    if (t >= 3 && g.rng.chance(0.55)) g.spawnPack(this.live[q.id], [t >= 5 ? 'brig' : 'sloop']);
  }
  #spawnEscort(q) {
    const g = this.g, a = g.world.portById[q.from], b = g.world.portById[q.to];
    const w = g.world.openWater(g.rng, g.player.x, g.player.z, 45, 110, 80) || { x: g.player.x + 40, z: g.player.z };
    const path = g.world.findPath(w.x, w.z, b.dockX, b.dockZ);
    const s = g.spawn(q.cls, { nation: q.nation === 'pirates' ? 'traders' : q.nation, role: 'merchant', name: q.ship, x: w.x, z: w.z, yaw: a.dir, skill: 0.45, quest: { id: q.id, noSurrender: true, ally: true }, crew: 0.6 }, makeAI('follow', { path, pi: 0 }));
    this.live[q.id] = s;
  }
  #ambush(around, n = 0) {
    const g = this.g, tier = g.threatTier(), w = g.world.openWater(g.rng, around.x, around.z, 190, 260, 80);
    if (!w) return;
    const cls = g.rng.pick(TIER_CLS[clamp(tier, 1, 5)]);
    const s = g.spawn(cls, { nation: 'pirates', role: 'pirate', x: w.x, z: w.z, yaw: Math.atan2(around.x - w.x, around.z - w.z), skill: 0.42 + g.difficulty.skill, crew: 0.7 }, makeAI('hunt', { target: around, mem: 12, aggr: 0.6, rangeK: 0.45 }));
    if (!n && tier >= 2 && g.rng.chance(0.5)) g.spawnPack(s, ['sloop']);
    g.toast('Засада! Пираты идут на перехват', 'bad');
  }
  #spawnElite(e) {
    const g = this.g, w = g.world.openWater(g.rng, e.x, e.z, 0, 110, 120) || { x: e.x, z: e.z };
    const s = g.spawn(e.cls, { nation: 'pirates', role: 'pirate', name: e.name, captain: e.captain, x: w.x, z: w.z, yaw: 0, skill: e.skill + g.difficulty.skill * 0.5, elite: e.id, guns: e.guns, mods: e.mods, sailColor: e.color, hullColor: e.hull || 'dark', crew: e.crew, gold: e.gold },
      makeAI('hunt', { home: { x: w.x, z: w.z }, aggr: e.id === 'sancho' ? 0.35 : 0.72, rangeK: e.guns.kind === 'culverin' ? 0.62 : e.guns.kind === 'carronade' ? 0.4 : 0.45 }));
    s.pack = g.spawnPack(s, e.escorts);
    this.live.elite = s;
    g.emit('elite', s);
  }

  // ————— Метки на карте —————
  marker(id = this.p.tracked) {
    const g = this.g, W = g.world.portById;
    if (this.tut) {
      const t = this.tut;
      if (t.step === 'buoy') return { x: t.x, z: t.z, label: 'Буй' };
      if (t.step === 'target' && t.dummy) return { x: t.dummy.x, z: t.dummy.z, label: 'Мишень' };
      if (t.step === 'loot') { const f = g.floats.filter((x) => x.type === 'loot').sort((a, b) => dist(a.x, a.z, g.player.x, g.player.z) - dist(b.x, b.z, g.player.x, g.player.z))[0]; return f ? { x: f.x, z: f.z, label: 'Бочки' } : null; }
      if (t.step === 'dock') { const h = W[this.p.home]; return { x: h.dockX, z: h.dockZ, label: h.name }; }
      return null;
    }
    const q = this.p.contracts.find((c) => c.id === id);
    if (q) {
      if (q.type === 'bounty') return { x: q.x, z: q.z, label: q.captain, r: this.live[q.id] ? 0 : 90 };
      if (q.type === 'survey') { const a = q.pts.filter((p) => !p.ok).sort((m, n) => dist(g.player.x, g.player.z, m.x, m.z) - dist(g.player.x, g.player.z, n.x, n.z))[0]; return a ? { x: a.x, z: a.z, label: 'Веха' } : null; }
      if (q.to) return { x: W[q.to].dockX, z: W[q.to].dockZ, label: W[q.to].name };
      return null;
    }
    const st = this.story;
    if (st?.elite) { const e = ELITES[st.elite], s = this.live.elite; return s && s.state === 'ok' ? { x: s.x, z: s.z, label: e.captain } : { x: e.x, z: e.z, label: e.captain, r: 110 }; }
    if (st && ['upgrade', 'officer', 'trade', 'bigger'].includes(st.id)) {
      const need = (p) => !g.nationHostile(p.nation) && g.profile.known[p.id] && (st.id === 'officer' ? p.kind !== 'factory' : st.id === 'bigger' ? p.yard >= 3 : st.id === 'upgrade' ? p.kind !== 'factory' : true);
      // В торговом задании ведём к ближнему покупателю того, что лежит в трюме
      const p = st.id === 'trade' ? Object.keys(g.squadCargo()).map((c) => g.buyersOf(c, g.player.x, g.player.z)[0]).filter(Boolean).sort((a, b) => dist(a.dockX, a.dockZ, g.player.x, g.player.z) - dist(b.dockX, b.dockZ, g.player.x, g.player.z))[0] : g.world.nearestPort(g.player.x, g.player.z, need);
      return p ? { x: p.dockX, z: p.dockZ, label: p.name } : null;
    }
    return null;
  }
  trackedInfo() {
    const q = this.p.contracts.find((c) => c.id === this.p.tracked);
    if (q) {
      let sub = '';
      if (q.type === 'passenger') sub = `осталось ${Math.floor(q.left / 60)}:${String(Math.floor(q.left % 60)).padStart(2, '0')}`;
      else if (q.type === 'hunt') sub = `${q.done} из ${q.n}`;
      else if (q.type === 'survey') sub = `${q.pts.filter((a) => a.ok).length} из 3`;
      else if (q.type === 'bring') sub = `в трюме ${Math.min(q.qty, this.g.cargoCount(q.good))} из ${q.qty}`;
      return { title: q.title, sub, id: q.id };
    }
    const st = this.story;
    if (!st) return null;
    return { title: st.goal, sub: st.id === 'trade' ? `${Math.max(0, Math.floor(this.p.storyN || 0))} из ${st.need}` : '', id: 'story' };
  }

  // ————— Обучение —————
  startTutorial() { this.tut = { step: 'steer', t: 0, yaw0: this.g.player.yaw }; this.g.emit('tutorial', this.tut); }
  skipTutorial() {
    if (!this.tut) return;
    if (this.tut.dummy) this.g.removeShip(this.tut.dummy);
    this.tut = null; this.g.emit('tutorial', null);
    if (this.story.id === 'tut') this.advance();
  }
  #tutNext() {
    const g = this.g, t = this.tut, order = ['steer', 'sails', 'buoy', 'target', 'loot', 'dock'], i = order.indexOf(t.step);
    if (i === order.length - 1) { this.tut = null; g.emit('tutorial', null); this.advance(); return; }
    t.step = order[i + 1]; t.t = 0;
    const pl = g.player;
    if (t.step === 'buoy') {
      const w = this.#ahead(110, 170); t.x = w.x; t.z = w.z;
    } else if (t.step === 'target') {
      const w = this.#ahead(95, 150);
      t.dummy = g.spawn('tartane', { nation: 'pirates', role: 'dummy', name: 'Мишень', x: w.x, z: w.z, yaw: pl.yaw + 1.2, crewCount: 1, hull: 80, sails: 5, guns: { kind: 'cannon', cal: 6 }, quest: { noSurrender: true } }, makeAI('idle'));
      g.target = t.dummy;
    } else if (t.step === 'loot' && !g.floats.some((f) => f.type === 'loot')) g.spawnLoot(pl.x + Math.sin(pl.yaw) * 50, pl.z + Math.cos(pl.yaw) * 50, { gold: 60 });
    g.emit('tutorial', t);
  }
  #ahead(a, b) {
    const g = this.g, pl = g.player;
    for (let i = 0; i < 60; i++) {
      const y = pl.yaw + g.rng.range(-1, 1) * (0.3 + i * 0.05), d = g.rng.range(a, b), x = pl.x + Math.sin(y) * d, z = pl.z + Math.cos(y) * d;
      if (g.world.depth(x, z) > 8 && g.world.navOk(x, z) && g.world.clearLine(pl.x, pl.z, x, z)) return { x, z };
    }
    return g.world.openWater(g.rng, pl.x, pl.z, 60, 200) || { x: pl.x + 80, z: pl.z };
  }
  #stepTutorial(dt) {
    const g = this.g, t = this.tut, pl = g.player;
    t.t += dt;
    if (t.step === 'steer' && g.steered > 0.35 && t.t > 1) this.#tutNext();
    else if (t.step === 'sails' && pl.sailTarget >= 0.99) this.#tutNext();
    else if (t.step === 'buoy' && dist(pl.x, pl.z, t.x, t.z) < 24) this.#tutNext();
    else if (t.step === 'target' && (!t.dummy || t.dummy.state === 'gone' || t.dummy.state === 'sinking')) this.#tutNext();
    else if (t.step === 'loot' && !g.floats.some((f) => f.type === 'loot')) this.#tutNext();
  }
}
export const TUTORIAL_TEXT = {
  steer: { title: 'Штурвал', text: 'Ведите пальцем по левой части экрана туда, куда хотите плыть. Рулевой удержит курс, даже если убрать палец.', hl: 'stick' },
  sails: { title: 'Паруса', text: 'Рычаг у штурвала ставит паруса. Поднимите до полных. Стрелка на мини-карте показывает ветер: против него корабль еле ползёт.', hl: 'sails' },
  buoy: { title: 'Курс на буй', text: 'Дойдите до буя. Жёлтая метка у края экрана показывает направление.', hl: null },
  target: { title: 'К бою', text: 'Встаньте к мишени бортом, чтобы она попала в сектор обстрела, и жмите «Огонь». Если удержать кнопку, прицел сужается.', hl: 'fire' },
  loot: { title: 'Трофеи', text: 'От потопленных остаются бочки. Просто пройдите рядом, и команда выловит их.', hl: null },
  dock: { title: 'В порт', text: 'Подойдите к причалу у метки и нажмите «В порт». Там рынок, мастерская, таверна и новые контракты.', hl: 'dock' },
};
