// Контракты, сюжет и обучение. Всё привязано к карте: сроки в сутках, цели — порты и эскадры.
import { STORY, ELITES } from '../data/story.js';
import { GOODS } from '../data/goods.js';
import { NATIONS, CROWNS, CAPTAIN_NAMES, SHIP_NAMES } from '../data/nations.js';
import { SHIPS } from '../data/ships.js';
import { servicesOf } from '../data/ports.js';
import { dist, clamp } from '../core/math.js';
import { portGoods } from './economy.js';
import { makeAI } from './ai.js';
import { pickClass } from './seamap.js';
import { WORLD_HALF } from './world.js';

const r10 = (v) => Math.round(v / 10) * 10;
const no = (msg) => ({ ok: false, msg });
export const MAX_CONTRACTS = 5;
export const BOARD_DAYS = 6; // как часто обновляется доска
const TUT_ORDER = ['steer', 'sails', 'buoy', 'target', 'loot', 'course', 'dock'];

export class Quests {
  constructor(g) { this.g = g; this.tut = null; this.mt = 0; }
  get p() { return this.g.profile; }
  get story() { return STORY[this.p.story]; }
  active() { return this.p.contracts; }
  daysLeft(q) { return q.deadline ? Math.max(0, Math.ceil(q.deadline - this.g.now - 1e-6)) : null; } // поправка на дробную арифметику: 30 дней не должны превратиться в 31

  // ————— Доска контрактов —————
  board(pid) {
    const g = this.g, st = g.eco.ports[pid];
    if (!st.board || g.now - st.board.day > BOARD_DAYS) st.board = { day: g.now, list: this.#generate(g.world.portById[pid]) };
    return st.board.list;
  }
  #generate(p) {
    const g = this.g, rng = g.rng, out = [], tier = g.threatTier(), sv = servicesOf(p);
    let kinds, n;
    if (p.kind === 'cove') { kinds = [['smuggle', 1]]; n = 2; }
    else if (!sv.governor) { kinds = [['deliver', 2], ['bring', 2], ['passenger', 0.7]]; n = 2; }
    else if (p.nation === 'pirates') { kinds = [['bring', 2], ['hunt', 2], ['passenger', 1.4], ['smuggle', 2.2], ['deliver', 1]]; n = 4; }
    else if (!CROWNS.includes(p.nation)) { kinds = [['deliver', 2.4], ['bring', 1.8], ['escort', 1.8], ['passenger', 1.6], ['survey', 1.2], ['bounty', 1.4]]; n = 5; }
    else {
      kinds = [['deliver', 2.4], ['bring', 1.7], ['bounty', 2.2], ['escort', 1.6], ['passenger', 1.5], ['hunt', 1.3], ['survey', 1]];
      if (CROWNS.some((c) => g.atWar(c, p.nation))) kinds.push(['siege', 1.5]);
      n = p.kind === 'capital' ? 5 : 4;
    }
    const used = {};
    for (let i = 0; i < n; i++) {
      const k = rng.weighted(kinds.map(([a, w]) => [a, w / (1 + 2.5 * (used[a] || 0))]));
      used[k] = (used[k] || 0) + 1;
      const c = this.#make(k, p, tier, rng);
      // Двух наград за одну и ту же голову на доске не бывает
      if (c && !(c.captain && [...out, ...this.p.contracts].some((q) => q.captain === c.captain))) out.push(c);
    }
    return out;
  }
  #make(type, p, tier, rng) {
    const g = this.g, W = g.world, id = `${type}-${Math.floor(rng.next() * 1e9).toString(36)}`;
    const base = { id, type, from: p.id, nation: p.nation, rep: rng.int(3, 5) };
    const route = (q) => { const path = g.map.portPath(p.id, q.id); return path ? W.pathLength(p.dockX, p.dockZ, path) : 0; };
    const pick = (list) => { const q = list.length ? rng.pick(list) : null, len = q ? route(q) : 0; return len ? { q, len } : null; };
    const dests = () => W.ports.filter((q) => q.id !== p.id && !q.hidden && q.kind !== 'mission' && g.portStatus(q) === 'open' && !g.atWar(p.nation, q.nation) && (q.nation !== 'pirates' || p.nation === 'pirates') && dist(p.x, p.z, q.x, q.z) < 1700);
    const legal = (x) => !GOODS[x].illegal;
    if (type === 'deliver') {
      const t = pick(dests()); if (!t) return null;
      const good = rng.pick(p.prod.concat(portGoods(p)).filter(legal)), cap = Math.max(20, g.squad.reduce((n, x) => n + x.stats.cargo, 0)), qty = clamp(Math.round((cap * rng.range(0.25, 0.55)) / 5) * 5, 10, 320);
      const rw = r10(t.len * 0.5 + qty * GOODS[good].base * 0.38 + 120);
      return { ...base, to: t.q.id, good, qty, reward: rw, xp: r10(rw * 0.16), days: Math.ceil(t.len / 110) + 3, title: `Доставить: ${GOODS[good].name.toLowerCase()}, ${qty}`, text: `Груз уже на причале. Отвезите его в порт ${t.q.name}. Место в трюме: ${qty}.` };
    }
    if (type === 'bring') {
      const pool = p.need.concat(p.need, portGoods(p)).filter((x) => !p.prod.includes(x) && legal(x)), good = rng.pick(pool), cap = Math.max(20, g.player.stats.cargo);
      const qty = clamp(Math.round((cap * rng.range(0.2, 0.5)) / 5) * 5, 10, 120), rw = r10(qty * GOODS[good].base * 1.95 + 150);
      return { ...base, good, qty, to: p.id, reward: rw, xp: r10(rw * 0.1), days: rng.int(18, 30), title: `Раздобыть: ${GOODS[good].name.toLowerCase()}, ${qty}`, text: `${p.name} платит вдвое против обычного. Где взять — ваше дело.` };
    }
    if (type === 'passenger') {
      const t = pick(dests()); if (!t) return null;
      const rw = r10(t.len * 0.8 + 260 + tier * 130);
      return { ...base, to: t.q.id, reward: rw, xp: r10(rw * 0.18), days: Math.ceil(t.len / 150) + 2, chase: rng.chance(0.5), title: 'Срочный пассажир', text: `Человек в дорожном плаще должен быть в порту ${t.q.name} как можно скорее. О причинах лучше не спрашивать.` };
    }
    if (type === 'bounty') {
      const top = Math.min(6, Math.max(...g.squad.map((s) => s.cls.tier)) + 1), tt = clamp(tier + rng.int(-1, 1), 1, top), cls = pickClass(rng, 'pirates', 'war', tt, top), c = SHIPS[cls];
      const w = W.openWater(rng, p.dockX + p.dx * 320, p.dockZ + p.dz * 320, 120, 560, 60); if (!w) return null;
      const rw = r10(320 * Math.pow(c.tier, 1.75) + 420), cap = rng.pick(CAPTAIN_NAMES.pirates), nm = rng.pick(SHIP_NAMES.pirates);
      return { ...base, rep: 5, cls, captain: cap, ship: nm, x: Math.round(w.x), z: Math.round(w.z), pack: c.tier >= 3 && rng.chance(0.5), reward: rw, xp: r10(rw * 0.2), days: 30, title: `Награда за голову: ${cap}`, text: `${c.name} «${nm}» разбойничает в этих водах. Потопить или взять на абордаж. Место отмечено на карте.` };
    }
    if (type === 'escort') {
      const t = pick(dests()); if (!t) return null;
      const cls = tier >= 4 ? 'galleon' : tier >= 2 ? 'flute' : 'pink', rw = r10(t.len * 0.9 + tier * 420 + 250);
      return { ...base, rep: 5, to: t.q.id, cls, ship: rng.pick(SHIP_NAMES.traders), reward: rw, xp: r10(rw * 0.22), days: Math.ceil(t.len / 85) + 4, title: `Конвой до порта ${t.q.name}`, text: `${SHIPS[cls].name} с ценным грузом пойдёт в вашем ордере. Эскадра идёт со скоростью самого медленного, а разбойники наверняка уже знают.` };
    }
    if (type === 'hunt') {
      const foes = p.nation === 'pirates' ? CROWNS : CROWNS.filter((n) => g.atWar(n, p.nation)).concat(['pirates']);
      const foe = rng.pick(foes), n = rng.int(2, 3), rw = r10(n * (260 * Math.pow(Math.max(1, tier - 0.5), 1.5) + 220));
      return { ...base, rep: 6, foe, n, done: 0, reward: rw, xp: r10(rw * 0.2), days: 45, title: foe === 'pirates' ? 'Очистить воды' : `Война: ${NATIONS[foe].name}`, text: `Потопить или захватить кораблей ${NATIONS[foe].gen}: ${n}.` };
    }
    if (type === 'survey') {
      const pts = [];
      for (let i = 0; i < 3; i++) { const w = W.openWater(rng, p.x, p.z, 260, 620); if (w) pts.push({ x: Math.round(w.x), z: Math.round(w.z), ok: false }); }
      if (pts.length < 3) return null;
      const rw = r10(560 + tier * 190);
      return { ...base, pts, reward: rw, xp: r10(rw * 0.24), days: 25, title: 'Промер глубин', text: 'Картографу нужны замеры в трёх точках. Вехи отмечены на карте: проложите курс к каждой.' };
    }
    if (type === 'smuggle') {
      const t = pick(W.ports.filter((q) => q.id !== p.id && q.svc && (q.svc.includes('fence') || q.svc.includes('black')) && g.portStatus(q) === 'open')); if (!t) return null;
      const qty = clamp(Math.round((g.player.stats.cargo * rng.range(0.15, 0.35)) / 5) * 5, 5, 80), rw = r10(t.len * 0.7 + qty * GOODS.contraband.base * 0.75 + 300);
      return { ...base, nation: 'pirates', rep: 4, to: t.q.id, good: 'contraband', qty, reward: rw, xp: r10(rw * 0.15), days: Math.ceil(t.len / 100) + 5, title: `Контрабанда: ящиков ${qty}`, text: `Ящики без клейма ждёт человек в порту ${t.q.name}. Патрули и таможня не должны их найти: потайной трюм пригодится.` };
    }
    if (type === 'siege') {
      const foes = CROWNS.filter((c) => g.atWar(c, p.nation)), targets = W.ports.filter((q) => foes.includes(q.nation) && q.fort > 0 && q.kind !== 'capital');
      if (!targets.length) return null;
      const q = rng.weighted(targets.map((t) => [t, 1 / (300 + dist(p.x, p.z, t.x, t.z))])), rw = r10(2500 + 2200 * q.fort + tier * 700);
      return { ...base, rep: 10, target: q.id, foe: q.nation, reward: rw, xp: r10(rw * 0.25), days: 45, title: `Подавить форт: ${q.name}`, text: `${NATIONS[q.nation].name} — враг короны. Разбейте батареи форта ${q.name}. Брать ли сам порт — на ваше усмотрение.` };
    }
    return null;
  }

  accept(c) {
    const g = this.g, p = this.p, f = g.map.fleet, W = g.world.portById;
    if (p.contracts.length >= MAX_CONTRACTS) return no(`Не больше ${MAX_CONTRACTS} контрактов сразу`);
    if (c.sealed || c.type === 'deliver' || c.type === 'smuggle') { if (g.squadFree() < c.qty) return no(`Нужно ${c.qty} мест в трюме, свободно ${Math.floor(g.squadFree())}`); }
    if (c.type === 'escort' && p.convoy.length) return no('Под вашей охраной уже идёт один купец');
    const q = { ...c, accepted: g.now, deadline: g.now + c.days };
    if (c.type === 'deliver' || c.type === 'smuggle') { g.loadCargo(c.good, c.qty); q.sealed = true; }
    // На доске груз «на причале», в журнале он уже в трюме
    if (c.type === 'deliver') q.text = `Груз в трюме под печатью: ${GOODS[c.good].name.toLowerCase()}, ${c.qty}. Отвезите его в порт ${W[c.to].name}. Продать опечатанное нельзя.`;
    if (c.to && c.to !== c.from) q.total = dist(f.x, f.z, W[c.to].dockX, W[c.to].dockZ);
    if (c.type === 'escort') { p.convoy.push({ cls: c.cls, name: c.ship, hp: 1, sp: 1, qid: q.id, nation: CROWNS.includes(c.nation) ? c.nation : 'traders' }); q.waves = 0; }
    if (c.type === 'bounty') this.#spawnBounty(q);
    p.contracts.push(q);
    const b = g.eco.ports[c.from].board; if (b) b.list = b.list.filter((x) => x.id !== c.id);
    p.tracked = q.id;
    g.emit('quest', 'accept', q);
    return { ok: true };
  }
  // lost — контракт сорван не по воле капитана (разгром)
  abandon(id, lost) {
    const q = this.p.contracts.find((c) => c.id === id);
    if (!q) return;
    if (lost) return this.#fail(q, 'Груз и люди потеряны');
    this.#drop(q);
    if (q.sealed) this.g.takeCargo(q.good, Math.min(q.qty, this.g.cargoCount(q.good)));
    this.g.addRep(q.nation, -3);
    this.g.emit('quest', 'abandon', q);
  }
  #drop(q) {
    const g = this.g, p = this.p;
    p.contracts = p.contracts.filter((c) => c !== q);
    if (p.tracked === q.id) p.tracked = p.contracts[0]?.id || 'story';
    if (q.type === 'bounty') { const t = g.map.tokens.find((x) => x.quest === q.id); if (t) this.#demote(t); }
    if (q.type === 'escort') { const i = p.convoy.findIndex((e) => e.qid === q.id); if (i >= 0) p.convoy.splice(i, 1); }
  }
  // Именная эскадра становится обычной пиратской
  #demote(t) { t.kind = 'pirate'; t.known = 0; t.quest = null; t.name = null; t.story = false; for (const e of t.ships) e.quest = null; }
  // Награда, выплаченная посреди боя, в итогах боя идёт отдельной строкой, а не в добыче
  #paid(n) { const b = this.g.battle; if (b && n > 0) b.sum.reward = (b.sum.reward || 0) + n; }
  #complete(q) {
    const g = this.g;
    this.#drop(q);
    g.addGold(q.reward); this.#paid(q.reward); g.addXp(q.xp); g.addRep(q.nation, q.rep); g.profile.stats.contracts++;
    g.crew.addMorale(2);
    g.emit('quest', 'done', q);
  }
  #fail(q, why, keepCargo) {
    const g = this.g;
    this.#drop(q);
    if (q.sealed && !keepCargo) g.takeCargo(q.good, Math.min(q.qty, g.cargoCount(q.good)));
    g.addRep(q.nation, -4);
    g.emit('quest', 'fail', { ...q, why });
  }

  // ————— События мира —————
  onArrive(pid) {
    const g = this.g, p = this.p;
    for (const q of [...p.contracts]) {
      if (q.sealed && q.to === pid) {
        if (g.cargoCount(q.good) >= q.qty) { g.takeCargo(q.good, q.qty); if (q.type === 'smuggle') p.stats.smuggled = (p.stats.smuggled || 0) + q.qty; this.#complete(q); } else this.#fail(q, 'Груз утрачен');
      } else if (q.type === 'bring' && q.to === pid && g.cargoCount(q.good) - g.sealedCount(q.good) >= q.qty) { g.takeCargo(q.good, q.qty); if (g.cargoCount(q.good) <= 0) delete p.costs[q.good]; this.#complete(q); }
      else if (q.type === 'passenger' && q.to === pid) this.#complete(q);
      else if (q.type === 'escort' && q.to === pid) { if (p.convoy.some((e) => e.qid === q.id)) this.#complete(q); else this.#fail(q, 'Купец не дошёл'); }
    }
    if (this.tut && (this.tut.step === 'dock' || this.tut.step === 'course')) { this.tut.step = 'dock'; this.#tutNext(); }
  }
  // Таможня или патруль отобрали запретный груз
  onConfiscated() {
    const g = this.g;
    for (const q of [...this.p.contracts].reverse()) if (q.sealed && q.good === 'contraband' && g.cargoCount('contraband') < g.sealedCount('contraband')) this.#fail(q, 'Груз конфискован', true);
  }
  onDefeated(s) { // потоплен или захвачен нами
    for (const q of [...this.p.contracts]) {
      if (q.type === 'bounty' && s.quest && s.quest.id === q.id) this.#complete(q);
      else if (q.type === 'hunt' && s.nation === q.foe && s.role !== 'dummy') { q.done++; if (q.done >= q.n) this.#complete(q); else this.g.emit('quest', 'progress', q); }
    }
    if (s.nation === 'pirates' && s.role !== 'dummy') this.storyEvent('pirate');
    if (s.elite) this.storyEvent(s.elite);
    if (this.tut && this.tut.step === 'target' && s.role === 'dummy') this.#tutNext();
  }
  onFortDown(f) { for (const q of [...this.p.contracts]) if (q.type === 'siege' && q.target === f.port) this.#complete(q); }
  // Подопечный купец погиб или мы сами открыли по нему огонь
  convoyLost(s, why) {
    const q = s.quest && this.p.contracts.find((c) => c.id === s.quest.id);
    if (q) this.#fail(q, why);
  }
  afterBattle(b) {
    for (const t of b.tokens) {
      if (t.gone || t.garrison) continue;
      if (t.kind === 'elite' && !t.ships.some((e) => e.elite)) this.#demote(t);
      else if (t.kind === 'bounty' && !t.ships.some((e) => e.quest)) this.#demote(t);
    }
    this.#ensure();
  }
  daily() { this.#ensure(); }
  storyEvent(type, v) {
    const p = this.p, st = this.story;
    if (!st || st.end) return;
    if (type === 'trade') p.storyN = (p.storyN || 0) + v;
    let ok = false;
    if (st.id === 'trade') ok = type === 'trade' && p.storyN >= st.need;
    else if (st.elite) ok = type === st.elite;
    else ok = st.id === type;
    if (ok) this.advance();
  }
  // Условие могло выполниться раньше, чем шаг стал активным
  recheck() {
    const g = this.g, st = this.story, p = this.p;
    if (!st || st.end || this.tut) return;
    if (st.id === 'upgrade' && g.squad.some((s) => Object.values(s.mods).some((v) => v > 0))) this.advance();
    else if (st.id === 'officer' && p.officers.length) this.advance();
    else if (st.id === 'bigger' && g.squad.some((s) => s.cls.tier >= 3)) this.advance();
    else if (st.elite && p.elites.includes(st.elite)) this.advance();
    else this.#ensure();
  }
  advance() {
    const g = this.g, st = this.story;
    this.p.story++; this.p.storyN = 0;
    g.addGold(st.gold || 0); this.#paid(st.gold || 0); g.addXp(st.xp || 0);
    if (st.elite && st.elite !== 'valet') for (const c of CROWNS) g.addRep(c, 2);
    g.emit('story', st, this.story);
    if (st.id === 'lair') { this.p.victory = true; g.emit('victory'); }
    this.recheck();
  }
  // Сюжетные эскадры должны быть на карте, пока их шаг активен
  #ensure() {
    const g = this.g, st = this.story, m = g.map;
    if (!st || this.tut || !g.ready) return;
    for (const t of m.tokens) if (t.story && st.id !== 'pirate') { this.#demote(t); t.cd = 0; t.slow = 1; }
    if (st.id === 'pirate' && !m.tokens.some((t) => t.story)) this.#spawnStoryPirate();
    if (st.elite && !this.p.elites.includes(st.elite) && !m.tokens.some((t) => t.ships.some((e) => e.elite === st.elite))) this.#spawnElite(ELITES[st.elite]);
  }
  #spawnStoryPirate() {
    const g = this.g, h = g.world.portById[this.p.home];
    const w = g.world.openWater(g.rng, h.dockX + h.dx * 330, h.dockZ + h.dz * 330, 40, 240, 80) || g.world.openWater(g.rng, h.dockX, h.dockZ, 200, 600, 200);
    if (!w) return;
    g.map.spawn('pirate', { nation: 'pirates', x: w.x, z: w.z, known: 1e9, story: true, quest: 'story', slow: 0.75, cd: 1e9, aggr: 0, name: 'Пират у торгового пути',
      ships: [{ cls: 'tartane', name: 'Гнилой зуб', cap: 'Кривой Билл', hp: 0.85, sp: 1, cr: 0.5, skill: 0.18, role: 'pirate', sail: 'black', hullc: 'dark', guns: { kind: 'cannon', cal: 6 } }] });
  }
  #spawnElite(e) {
    const g = this.g, rng = g.rng, w = g.world.openWater(rng, e.x, e.z, 0, 110, 120) || g.world.openWater(rng, e.x, e.z, 60, 400, 200) || { x: e.x, z: e.z };
    const ships = [{ cls: e.cls, name: e.name, cap: e.captain, hp: 1, sp: 1, cr: e.crew, skill: e.skill + g.difficulty.skill * 0.5, role: 'pirate', sail: e.color, hullc: e.hull || 'dark', elite: e.id, guns: e.guns, mods: e.mods, gold: e.gold,
      aggr: e.id === 'sancho' ? 0.35 : 0.72, rangeK: e.guns.kind === 'culverin' ? 0.62 : e.guns.kind === 'carronade' ? 0.4 : 0.45 }];
    for (const c of e.escorts) ships.push({ cls: c, name: rng.pick(SHIP_NAMES.pirates), cap: rng.pick(CAPTAIN_NAMES.pirates), hp: 1, sp: 1, cr: 0.75, skill: 0.48 + g.difficulty.skill, role: 'pirate', sail: e.color, hullc: 'dark' });
    g.map.spawn('elite', { nation: 'pirates', ships, x: w.x, z: w.z, known: 1e9, name: e.captain });
    g.emit('elite', e);
  }
  #spawnBounty(q) {
    const g = this.g, rng = g.rng, c = SHIPS[q.cls];
    const w = g.world.navOk(q.x, q.z) ? { x: q.x, z: q.z } : g.world.openWater(rng, q.x, q.z, 0, 200, 120) || { x: q.x, z: q.z };
    const ships = [{ cls: q.cls, name: q.ship, cap: q.captain, hp: 1, sp: 1, cr: 0.75, skill: 0.45 + c.tier * 0.05 + g.difficulty.skill, role: 'pirate', sail: 'black', hullc: 'dark', quest: { id: q.id } }];
    if (q.pack) ships.push({ cls: c.tier >= 5 ? 'brig' : 'sloop', name: rng.pick(SHIP_NAMES.pirates), cap: rng.pick(CAPTAIN_NAMES.pirates), hp: 1, sp: 1, cr: 0.7, skill: 0.4 + g.difficulty.skill, role: 'pirate', sail: 'black', hullc: 'dark' });
    g.map.spawn('bounty', { nation: 'pirates', ships, x: w.x, z: w.z, known: 1e9, quest: q.id, name: q.captain });
  }

  // Бой: здесь живёт только учебный полигон
  step(dt) { if (this.tut) this.#stepTutorial(dt); }
  // Карта: сроки, вехи, засады
  mapStep(dd) {
    const g = this.g, f = g.map.fleet, p = this.p;
    if (this.tut) { if (this.tut.step === 'course' && f.dest && f.dest.kind === 'port') this.#tutNext(); return; }
    for (const q of p.contracts) {
      if (q.type !== 'survey') continue;
      for (const a of q.pts) if (!a.ok && dist(f.x, f.z, a.x, a.z) < 26) { a.ok = true; g.emit('quest', 'progress', q); }
      if (q.pts.every((a) => a.ok)) { this.#complete(q); break; }
    }
    this.mt -= dd;
    if (this.mt > 0) return;
    this.mt = 0.1;
    for (const q of [...p.contracts]) {
      if (q.deadline && g.now > q.deadline) { this.#fail(q, 'Срок вышел'); continue; }
      if (q.type !== 'escort' && !(q.type === 'passenger' && q.chase)) continue;
      const d = g.world.portById[q.to], left = dist(f.x, f.z, d.dockX, d.dockZ), max = q.type === 'escort' && g.threatTier() >= 3 ? 2 : 1, n = q.waves || 0;
      if (n < max && left < q.total * (n ? 0.33 : 0.66) && left > 160 && !g.map.tokens.some((t) => t.hot)) {
        q.waves = n + 1;
        g.map.spawnHot('pirate', g.map.fleetOf('pirate', 'pirates', g.threatTier()), { name: q.type === 'escort' ? 'Засада на караван' : 'Погоня за пассажиром' });
        g.toast(q.type === 'escort' ? 'Засада! Пираты идут на перехват каравана' : 'За вашим пассажиром погоня!', 'bad');
      }
    }
  }

  // ————— Метки на карте —————
  marker(id = this.p.tracked) {
    const g = this.g, W = g.world.portById, f = g.map.fleet, m = g.map;
    const port = (p) => (p ? { x: p.dockX, z: p.dockZ, label: p.name, port: p.id } : null);
    if (this.tut) {
      const t = this.tut, pl = g.player;
      if (g.mode !== 'battle') return port(W[this.p.home]);
      if (t.step === 'buoy') return { x: t.x, z: t.z, label: 'Буй' };
      if (t.step === 'target' && t.dummy) return { x: t.dummy.x, z: t.dummy.z, label: 'Мишень' };
      if (t.step === 'loot') { const l = g.floats.filter((x) => x.type === 'loot').sort((a, b) => dist(a.x, a.z, pl.x, pl.z) - dist(b.x, b.z, pl.x, pl.z))[0]; return l ? { x: l.x, z: l.z, label: 'Бочки' } : null; }
      return null;
    }
    const q = this.p.contracts.find((c) => c.id === id);
    if (q) {
      if (q.type === 'bounty') { const t = m.tokens.find((x) => x.quest === q.id); return t ? { x: t.x, z: t.z, label: q.captain, token: t.id } : null; }
      if (q.type === 'survey') { const left = q.pts.filter((a) => !a.ok).sort((a, b) => dist(f.x, f.z, a.x, a.z) - dist(f.x, f.z, b.x, b.z)); return left.length ? { x: left[0].x, z: left[0].z, label: 'Веха', pts: left } : null; }
      if (q.type === 'siege') return port(W[q.target]);
      if (q.to) return port(W[q.to]);
      return null;
    }
    const st = this.story;
    if (!st) return null;
    if (st.elite) { const e = ELITES[st.elite], t = m.tokens.find((x) => x.ships.some((s) => s.elite === st.elite)); return t ? { x: t.x, z: t.z, label: e.captain, token: t.id } : { x: e.x, z: e.z, label: e.captain }; }
    if (st.id === 'pirate') { const t = m.tokens.find((x) => x.story); return t ? { x: t.x, z: t.z, label: 'Пират', token: t.id } : null; }
    if (['upgrade', 'officer', 'trade', 'bigger'].includes(st.id)) {
      const need = (p) => g.portStatus(p) === 'open' && g.profile.known[p.id] && (st.id === 'officer' ? servicesOf(p).tavern : st.id === 'bigger' ? p.yard >= 3 : st.id === 'upgrade' ? p.shop > 0 : true);
      // В торговом задании ведём к ближнему покупателю того, что лежит в трюме
      const p = st.id === 'trade' ? Object.keys(g.squadCargo()).map((c) => g.buyersOf(c, f.x, f.z)[0]).filter(Boolean).sort((a, b) => dist(a.dockX, a.dockZ, f.x, f.z) - dist(b.dockX, b.dockZ, f.x, f.z))[0] : g.world.nearestPort(f.x, f.z, need);
      return port(p);
    }
    return null;
  }
  // Все цели сразу — для карты
  markers() {
    const out = [], tr = this.p.tracked;
    if (this.tut) { const m = this.marker(); return m ? [{ ...m, id: 'story', tracked: true }] : out; }
    for (const q of this.p.contracts) { const m = this.marker(q.id); if (m) out.push({ ...m, id: q.id, tracked: q.id === tr }); }
    const s = this.marker('story'); if (s) out.push({ ...s, id: 'story', tracked: tr === 'story' });
    return out;
  }
  trackedInfo() {
    const q = this.p.contracts.find((c) => c.id === this.p.tracked);
    if (q) {
      const d = this.daysLeft(q), left = d == null ? '' : d <= 0 ? 'срок истекает' : `осталось ${d} дн.`;
      let sub = '';
      if (q.type === 'hunt') sub = `${q.done} из ${q.n}`;
      else if (q.type === 'survey') sub = `${q.pts.filter((a) => a.ok).length} из 3`;
      else if (q.type === 'bring') sub = `в трюме ${Math.min(q.qty, this.g.cargoCount(q.good) - this.g.sealedCount(q.good))} из ${q.qty}`;
      return { title: q.title, sub: [sub, left].filter(Boolean).join(' · '), id: q.id };
    }
    const st = this.story;
    if (!st) return null;
    return { title: st.goal, sub: st.id === 'trade' ? `${Math.max(0, Math.floor(this.p.storyN || 0))} из ${st.need}` : '', id: 'story' };
  }

  // ————— Обучение: сначала полигон в 3D, потом карта —————
  startTutorial() {
    const g = this.g, W = g.world, h = W.portById[this.p.home];
    // Полигон ставим на самой чистой воде около порта: первые минуты за штурвалом не должны кончаться на камнях
    let at = { x: h.dockX + h.dx * 300, z: h.dockZ + h.dz * 300 }, best = -Infinity;
    for (let r = 220; r <= 520; r += 50) for (let k = 0; k < 40; k++) {
      const a = h.dir + k * 0.157, x = h.dockX + Math.sin(a) * r, z = h.dockZ + Math.cos(a) * r;
      if (Math.abs(x) > WORLD_HALF - 260 || Math.abs(z) > WORLD_HALF - 260 || !W.navOk(x, z)) continue;
      let free = 0;
      for (let rr = 25; rr <= 225; rr += 25) {
        let ok = true;
        for (let i = 0; i < 18 && ok; i++) ok = W.depth(x + Math.sin(i * 0.349 + rr) * rr, z + Math.cos(i * 0.349 + rr) * rr) > 8;
        if (!ok) break;
        free = rr;
      }
      const score = free - Math.min(k, 40 - k) * 0.6 - r * 0.02;
      if (score > best) { best = score; at = { x, z }; }
    }
    g.enterBattle(at.x, at.z, { kind: 'sandbox', locked: true, yaw: h.dir, spread: 12 });
    this.tut = { step: 'steer', t: 0 };
    g.emit('tutorial', this.tut);
  }
  // Сохранение могло застать обучение уже на карте: бой заново не начинаем
  resumeTutorial(step) {
    if (step !== 'course' && step !== 'dock') return this.startTutorial();
    this.tut = { step, t: 0 }; this.g.emit('tutorial', this.tut);
  }
  skipTutorial() {
    const g = this.g;
    if (!this.tut) return;
    this.tut = null;
    if (g.mode === 'battle' && g.battle && g.battle.kind === 'sandbox') g.leaveBattle('tutorial');
    g.emit('tutorial', null);
    if (this.story.id === 'tut') this.advance();
  }
  #tutNext() {
    const g = this.g, t = this.tut, i = TUT_ORDER.indexOf(t.step), pl = g.player;
    if (i === TUT_ORDER.length - 1) { this.tut = null; g.emit('tutorial', null); this.advance(); return; }
    t.step = TUT_ORDER[i + 1]; t.t = 0;
    if (t.step === 'buoy') { const w = this.#ahead(110, 170); t.x = w.x; t.z = w.z; }
    else if (t.step === 'target') {
      const w = this.#ahead(95, 150);
      t.dummy = g.spawn('tartane', { nation: 'pirates', role: 'dummy', name: 'Мишень', x: w.x, z: w.z, yaw: pl.yaw + 1.2, crewCount: 1, hull: 80, sails: 5, guns: { kind: 'cannon', cal: 6 }, quest: { noSurrender: true } }, makeAI('idle'));
      g.target = t.dummy; g.emit('target', t.dummy);
    } else if (t.step === 'loot' && !g.floats.some((f) => f.type === 'loot')) g.spawnLoot(pl.x + Math.sin(pl.yaw) * 50, pl.z + Math.cos(pl.yaw) * 50, { gold: 60 });
    else if (t.step === 'course') { t.dummy = null; if (g.mode === 'battle') g.leaveBattle('tutorial'); }
    g.emit('tutorial', t);
  }
  // Точка впереди по курсу для буя и мишени. Из подходящих берём ту, вокруг которой больше чистой воды:
  // следующий шаг обучения начнётся от неё, и ему тоже нужно место
  #ahead(a, b) {
    const g = this.g, W = g.world, pl = g.player;
    let best = null, top = -Infinity;
    for (let i = 0; i < 40; i++) {
      const off = g.rng.range(-1, 1) * (0.3 + i * 0.07), y = pl.yaw + off, d = g.rng.range(a, b), x = pl.x + Math.sin(y) * d, z = pl.z + Math.cos(y) * d;
      if (!(W.depth(x, z) > 8 && W.navOk(x, z) && W.clearLine(pl.x, pl.z, x, z))) continue;
      let room = 0;
      for (let rr = 30; rr <= 150; rr += 30) {
        let ok = true;
        for (let k = 0; k < 12 && ok; k++) ok = W.depth(x + Math.sin(k * 0.5236) * rr, z + Math.cos(k * 0.5236) * rr) > 6;
        if (!ok) break;
        room = rr;
      }
      const score = room - Math.abs(off) * 40;
      if (score > top) { top = score; best = { x, z }; }
      if (room >= 150 && Math.abs(off) < 0.5) break;
    }
    return best || W.openWater(g.rng, pl.x, pl.z, 60, 200) || { x: pl.x + 80, z: pl.z };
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
  steer: { title: 'Штурвал', text: 'Это учебный выход: так выглядит бой. Ведите пальцем по левой части экрана туда, куда хотите плыть. Рулевой удержит курс, даже если убрать палец.', hl: 'stick' },
  sails: { title: 'Паруса', text: 'Рычаг у штурвала ставит паруса. Поднимите до полных. Стрелка на мини-карте показывает ветер: против него корабль еле ползёт.', hl: 'sails' },
  buoy: { title: 'Курс на буй', text: 'Дойдите до буя. Жёлтая метка у края экрана показывает направление.', hl: null },
  target: { title: 'К бою', text: 'Встаньте к мишени бортом, чтобы она попала в сектор обстрела, и жмите «Огонь». Если удержать кнопку, прицел сужается.', hl: 'fire' },
  loot: { title: 'Трофеи', text: 'От потопленных остаются бочки. Просто пройдите рядом, и команда выловит их.', hl: null },
  course: { title: 'Карта', text: 'Вне боя эскадра ходит по карте. Коснитесь своего порта и нажмите «Курс»: флот сам обогнёт острова.', hl: 'chart' },
  dock: { title: 'В пути', text: 'Время идёт, только пока флот в пути. Каждый день команда ест и получает жалованье: следите за провизией и казной вверху экрана. В порту ждут рынок, мастерская, таверна и контракты.', hl: 'chart' },
};
