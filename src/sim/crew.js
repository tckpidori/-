// Команда и офицеры: жалованье, провизия, настрой, выучка, раненые, штаб флагмана и капитаны кораблей.
import { OFFICERS, OFFICER_LIST, OFFICER_MAX, OFFICER_COST, OFFICER_WAGE, OFFICER_XP, TRAITS, TRAIT_WEIGHTS, OFFICER_NAMES } from '../data/captain.js';
import { MEN_PER_FOOD } from '../data/goods.js';
import { officerFx, staffOfficer, refreshShip } from './ship.js';
import { clamp } from '../core/math.js';

export const SAILOR_WAGE = 0.3;    // монет в сутки на матроса
export const FOOD_DAYS_MAX = 30;   // на сколько суток можно запастись
export const MAX_OFFICERS = 14;
const no = (msg) => ({ ok: false, msg });

export class Crew {
  constructor(g) { this.g = g; }
  get p() { return this.g.profile; }
  get men() { let n = 0; for (const s of this.g.squad) n += s.crew; return Math.round(n); }
  get berths() { let n = 0; for (const s of this.g.squad) n += Math.max(0, Math.floor(s.stats.crew - s.crew)); return n; }

  // ————— Жалованье и провизия —————
  wages() {
    const k = Math.max(0.4, 1 + (this.g.captainFxRaw.wage || 0));
    let w = this.men * SAILOR_WAGE * k;
    for (const o of this.p.officers) w += OFFICER_WAGE[o.level] * (TRAITS[o.trait] || TRAITS.steady).wage;
    return Math.round(w);
  }
  foodPerDay() { let n = 0; for (const s of this.g.squad) n += (s.crew / MEN_PER_FOOD) * s.stats.food; return n; }
  foodDays() { const d = this.foodPerDay(); return d > 0 ? this.p.food / d : 99; }
  foodCap() { let n = 0; for (const s of this.g.squad) n += Math.ceil((s.stats.crew / MEN_PER_FOOD) * FOOD_DAYS_MAX); return n; }
  lead() { let a = 0, n = 0; for (const s of this.g.squad) { a += s.stats.lead * s.crew; n += s.crew; } return n ? a / n : 0; }
  // К чему стремится настрой, если команда сыта и ей платят
  // К чему настрой тянется сам собой. Выше 92 его поднимают только победы, клады и пирушки
  moraleTarget() { const sea = this.p.atSea || 0; return clamp(58 + this.lead() * 10 - (sea > 25 ? (sea - 25) * 0.7 : 0), 20, 92); }
  moraleName(m = this.p.morale) { return m >= 80 ? 'рвётся в бой' : m >= 55 ? 'довольна' : m >= 35 ? 'ворчит' : m >= 15 ? 'ропщет' : 'на грани бунта'; }
  drillName(d = this.p.drill) { return d >= 80 ? 'морские волки' : d >= 55 ? 'бывалые' : d >= 30 ? 'обученные' : 'новички'; }
  addMorale(n) { const p = this.p, was = p.morale; p.morale = clamp(p.morale + n, 0, 100); if (this.#band(was) !== this.#band(p.morale)) this.g.refreshCaptain(); this.g.emit('crew'); }
  addDrill(n) { const p = this.p; p.drill = clamp(p.drill + n * (1 + (this.g.captainFxRaw.drillK || 0)), 0, 100); }
  #band(m) { return m >= 80 ? 3 : m < 15 ? 0 : m < 35 ? 1 : 2; }

  // Сутки в море
  daily() {
    const g = this.g, p = this.p, out = { unpaid: false, hungry: false, lost: 0 };
    const w = this.wages();
    if (p.gold >= w) { g.addGold(-w); p.stats.wages = (p.stats.wages || 0) + w; p.unpaid = 0; }
    else { p.stats.wages = (p.stats.wages || 0) + p.gold; g.addGold(-p.gold); p.unpaid = (p.unpaid || 0) + 1; out.unpaid = true; }
    const need = this.foodPerDay();
    // Кладовые пусты — кок пускает в дело провизию из трюма (кроме опечатанной)
    if (p.food < need) {
      const spare = Math.min(Math.ceil(need - p.food), g.cargoCount('food') - g.sealedCount('food'));
      if (spare > 0) { g.takeCargo('food', spare); p.food += spare; if (!p.fedCargo) g.toast('Кладовые пусты: команда ест товар из трюма', 'warn'); p.fedCargo = true; }
    } else p.fedCargo = false;
    if (p.food >= need) p.food -= need;
    else {
      p.food = 0; out.hungry = true;
      for (const s of g.squad) { const k = Math.min(Math.max(0, Math.floor(s.crew) - 1), Math.ceil(s.crew * 0.025)); s.crew -= k; out.lost += k; refreshShip(s); }
    }
    const was = p.morale;
    if (out.unpaid) p.morale -= 4;
    if (out.hungry) p.morale -= 7;
    if (!out.unpaid && !out.hungry) p.morale += (this.moraleTarget() - p.morale) * 0.07;
    p.morale = clamp(p.morale, 0, 100);
    p.atSea = (p.atSea || 0) + 1;
    this.addDrill(0.12);
    // Раненые встают на ноги
    if (p.wounded > 0) { const k = Math.min(0.6, 0.03 + (g.captainFxRaw.heal || 0)); this.heal(Math.max(1, Math.round(p.wounded * k))); }
    this.giveXp(2, true);
    if (p.hungryDay !== out.hungry || p.unpaidDay !== out.unpaid) {
      if (out.hungry && !p.hungryDay) g.toast('Провизия кончилась! Команда голодает', 'bad');
      if (out.unpaid && !p.unpaidDay) g.toast('Нечем платить жалованье. Команда недовольна', 'bad');
      p.hungryDay = out.hungry; p.unpaidDay = out.unpaid;
    }
    if (this.#band(was) !== this.#band(p.morale)) { if (p.morale < 35 && was >= 35) g.toast('Команда ропщет. Нужен отдых, ром или победа', 'bad'); }
    if (p.morale < 12 && g.rng.chance(0.3)) this.mutiny();
    g.refreshCaptain(); g.emit('crew');
    return out;
  }
  mutiny() {
    const g = this.g, p = this.p, mate = staffOfficer(p, 'mate'), k = mate ? Math.max(0.3, 1 - mate.level * 0.18) : 1;
    const gold = Math.round(p.gold * 0.2 * k); let men = 0;
    g.addGold(-gold);
    for (const s of g.squad) { const n = Math.min(Math.max(0, Math.floor(s.crew) - Math.ceil(s.stats.crewMin)), Math.round(s.crew * 0.15 * k)); s.crew -= n; men += n; refreshShip(s); }
    p.morale = 42; g.refreshCaptain();
    g.emit('mutiny', { gold, men, mate: mate ? mate.name : null });
  }
  heal(n) {
    const p = this.p; n = Math.min(n, p.wounded || 0); let back = 0;
    for (const s of this.g.squad) { const k = Math.min(n - back, Math.floor(s.stats.crew - s.crew)); if (k > 0) { s.crew += k; back += k; refreshShip(s); } if (back >= n) break; }
    p.wounded -= back; return back;
  }
  // Заход в порт: отдых, а при дурном настрое — побеги
  ashore(port, tavern) {
    const g = this.g, p = this.p; let fled = 0;
    if (p.morale < 35 && (p.atSea || 0) > 0) for (const s of g.squad) { const n = Math.min(Math.max(0, Math.floor(s.crew) - Math.ceil(s.stats.crewMin)), Math.round(s.crew * g.rng.range(0.03, 0.08))); s.crew -= n; fled += n; refreshShip(s); }
    if (tavern && (p.atSea || 0) >= 2) p.morale = clamp(p.morale + Math.min(8, 2 + p.atSea * 0.5), 0, Math.max(p.morale, 78));
    if (tavern && p.wounded > 0) this.heal(Math.ceil(p.wounded * 0.25));
    p.atSea = 0; g.refreshCaptain(); g.emit('crew');
    if (fled) g.toast(`В порту сбежали матросы: ${fled}. Команда недовольна`, 'bad');
    return fled;
  }
  // Итог боя: раненые, настрой, выучка, опыт офицеров
  afterBattle(sum) {
    const p = this.p; let lost = 0;
    // В бою потери считаются дробно; после боя в строю остаются целые люди
    for (const s of this.g.squad) { const now = Math.max(1, Math.round(s.crew)); if (s.crew0 != null) { lost += Math.max(0, s.crew0 - now); s.crew0 = null; } if (now !== s.crew) { s.crew = now; refreshShip(s); } }
    const w = Math.round(lost * 0.35); p.wounded = (p.wounded || 0) + w; sum.crewLost = lost; sum.wounded = w;
    const n = (sum.sunk || 0) + (sum.captured || 0);
    let m = 0;
    if (sum.result === 'defeat') m = -18; else if (n > 0) m = Math.min(10, 3 + 2 * n); else if (sum.result === 'fled') m = -3;
    if (sum.shipsLost) m -= 7 * sum.shipsLost;
    if ((sum.gold || 0) > this.wages() * 8) m += 3;
    if (sum.fought) this.addDrill(1.5 + n);
    if (sum.tiers) this.giveXp(16 * sum.tiers);
    sum.morale = m;
    this.addMorale(m); this.g.refreshCaptain();
  }

  // ————— Офицеры —————
  genOfficer(rng, o = {}) {
    const role = o.role || rng.pick(OFFICER_LIST), level = clamp(o.level || 1, 1, OFFICER_MAX), trait = o.trait || rng.weighted(TRAIT_WEIGHTS), tr = TRAITS[trait];
    const used = new Set(this.p.officers.map((x) => x.name)); let name = rng.pick(OFFICER_NAMES);
    for (let i = 0; i < 12 && used.has(name); i++) name = rng.pick(OFFICER_NAMES);
    const k = 1 - (this.g.captainFxRaw.officerK || 0);
    return { role, level, trait, name, cost: Math.round((OFFICER_COST[level] * tr.cost * rng.range(0.85, 1.15) * k) / 50) * 50 };
  }
  hire(o) {
    const p = this.p;
    if (p.officers.length >= MAX_OFFICERS) return no(`Больше ${MAX_OFFICERS} офицеров на флоте не уживутся`);
    const x = { id: p.offSeq++, name: o.name, role: o.role, level: o.level, xp: 0, trait: o.trait || 'steady', post: 'staff' };
    p.officers.push(x); this.g.refreshCaptain(); this.g.emit('officers');
    return { ok: true, officer: x };
  }
  officer(id) { return this.p.officers.find((o) => o.id === id) || null; }
  captainOf(s) { return this.p.officers.find((o) => o.post === s.uid) || null; }
  // Действует ли офицер штаба (или его перекрывает более умелый коллега)
  active(o) { return o.post !== 'staff' ? true : staffOfficer(this.p, o.role) === o; }
  effect(o) { return o.level * (TRAITS[o.trait] || TRAITS.steady).k * (o.post === 'staff' ? 1 : 0.5); }
  text(o) { return OFFICERS[o.role].text(this.effect(o)); }
  wage(o) { return Math.round(OFFICER_WAGE[o.level] * (TRAITS[o.trait] || TRAITS.steady).wage); }
  // post: 'staff' или uid корабля эскадры
  assign(id, post) {
    const g = this.g, o = this.officer(id);
    if (!o) return no('');
    if (post !== 'staff') {
      const s = g.squad.find((x) => x.uid === post);
      if (!s) return no('Такого корабля в эскадре нет');
      const was = this.captainOf(s); if (was && was !== o) was.post = 'staff';
    }
    o.post = post; g.refreshCaptain(); g.emit('officers');
    return { ok: true };
  }
  dismiss(id) {
    const p = this.p, i = p.officers.findIndex((o) => o.id === id);
    if (i < 0) return no('');
    const [o] = p.officers.splice(i, 1); this.g.refreshCaptain(); this.g.emit('officers');
    return { ok: true, msg: `${o.name} сходит на берег` };
  }
  // Корабль ушёл из эскадры: его капитан возвращается в штаб
  release(s) { const o = this.captainOf(s); if (o) { o.post = 'staff'; this.g.emit('officers'); } }
  shipFx(s) { const o = this.captainOf(s); return o ? officerFx(o, 0.5) : null; }
  shipSkill(s) { const o = this.captainOf(s); return o ? clamp(0.5 + 0.07 * o.level * (TRAITS[o.trait] || TRAITS.steady).k, 0.5, 0.92) : 0.44; }
  giveXp(n, quiet) {
    const g = this.g, k = 1 + (g.captainFxRaw.offXp || 0); let up = false;
    for (const o of this.p.officers) {
      if (o.level >= OFFICER_MAX) continue;
      o.xp += n * (TRAITS[o.trait] || TRAITS.steady).xp * k;
      while (o.level < OFFICER_MAX && o.xp >= OFFICER_XP[o.level]) { o.xp -= OFFICER_XP[o.level]; o.level++; up = true; g.toast(`${o.name}: ${OFFICERS[o.role].name.toLowerCase()} ${o.level}-го ранга`, 'good'); g.emit('officerUp', o); }
    }
    if (up) g.refreshCaptain();
    if (!quiet) g.emit('officers');
  }
  xpNeed(o) { return o.level >= OFFICER_MAX ? 0 : OFFICER_XP[o.level]; }
  trainCost(o) { return o.level >= OFFICER_MAX ? null : Math.round((OFFICER_COST[o.level + 1] * 0.45) / 50) * 50; }
  train(id) {
    const g = this.g, o = this.officer(id), c = o && this.trainCost(o);
    if (!o || c == null) return no('Учить больше нечему');
    if (g.profile.gold < c) return no('Не хватает денег');
    g.addGold(-c); o.level++; o.xp = 0; g.refreshCaptain(); g.emit('officers');
    return { ok: true, msg: `${o.name}: ${o.level}-й ранг` };
  }

  // ————— Забота о команде —————
  rumNeed() { return Math.max(1, Math.ceil(this.men / 60)); }
  issueRum() {
    const g = this.g, p = this.p, n = this.rumNeed();
    if ((p.rumDay ?? -99) > g.day - 4) return no('Ром уже выдавали. Слишком часто — и это уже не праздник');
    if (g.cargoCount('rum') - g.sealedCount('rum') < n) return no(`Нужно бочек рома: ${n}`);
    g.takeCargo('rum', n); p.rumDay = g.day; this.addMorale(9);
    return { ok: true, msg: 'Двойная чарка! Команда повеселела' };
  }
  feastCost() { return Math.max(40, Math.round((this.men * 2.2) / 10) * 10); }
  feast(st) {
    const g = this.g, c = this.feastCost();
    if (st.feast) return no('Команда ещё не проспалась после прошлого раза');
    if (g.profile.gold < c) return no('Не хватает денег');
    g.addGold(-c); st.feast = true; this.addMorale(16);
    return { ok: true, msg: 'Таверна гудит до утра. Команда вас обожает' };
  }
  drillCost() { return Math.max(150, Math.round((this.men * 5) / 50) * 50); }
  drillSchool(st) {
    const g = this.g, c = this.drillCost();
    if (st.school) return no('Инструкторы заняты до следующей недели');
    if (this.p.drill >= 99.5) return no('Вашу команду уже нечему учить');
    if (g.profile.gold < c) return no('Не хватает денег');
    g.addGold(-c); st.school = true; this.p.drill = clamp(this.p.drill + 14, 0, 100); g.refreshCaptain(); g.emit('crew');
    return { ok: true, msg: 'Неделя муштры пошла на пользу: выучка выросла' };
  }
  hospitalCost() { return (this.p.wounded || 0) * 3; }
  hospital() {
    const g = this.g, p = this.p, c = this.hospitalCost();
    if (!p.wounded) return no('Раненых нет');
    if (p.gold < c) return no('Не хватает денег');
    const n = this.heal(p.wounded);
    if (!n) return no('В кубриках нет мест');
    g.addGold(-n * 3); g.emit('crew');
    return { ok: true, msg: `В строй вернулись: ${n}` };
  }
  bless(cost = 200) {
    const g = this.g, p = this.p;
    if ((p.blessDay ?? -99) > g.day - 10) return no('Благословение ещё в силе');
    if (p.gold < cost) return no('Не хватает денег');
    g.addGold(-cost); p.blessDay = g.day; this.addMorale(12);
    return { ok: true, msg: 'Команда выходит из часовни притихшей и решительной' };
  }
  // Развести людей по кораблям так, чтобы каждому хватало на паруса и пушки
  balance() {
    const g = this.g, sq = g.squad, total = sq.reduce((a, s) => a + Math.round(s.crew), 0), need = sq.reduce((a, s) => a + s.stats.crewOpt, 0);
    if (sq.length < 2 || total < sq.length) return false;
    const want = sq.map((s) => clamp(Math.floor((total * s.stats.crewOpt) / need), 1, s.stats.crew));
    let left = total - want.reduce((a, b) => a + b, 0);
    const order = sq.map((_, i) => i).sort((a, b) => (sq[b] === g.player) - (sq[a] === g.player));
    for (let guard = 0; left !== 0 && guard < 4000; guard++) {
      const i = order[guard % order.length];
      if (left > 0 && want[i] < sq[i].stats.crew) { want[i]++; left--; } else if (left < 0 && want[i] > 1) { want[i]--; left++; }
    }
    sq.forEach((s, i) => { s.crew = want[i]; refreshShip(s); });
    g.emit('crew'); return true;
  }
  // Новобранцы разбавляют выучку
  recruits(n) { const p = this.p, m = this.men; if (m > 0 && n > 0) p.drill = clamp((p.drill * Math.max(0, m - n) + 12 * n) / m, 0, 100); }
}
