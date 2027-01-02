// Встречи в море: что можно сказать и сделать, и чем это кончится.
// info(h) даёт текст и варианты для диалога, choose(h, id) исполняет выбор.
import { SHIPS } from '../data/ships.js';
import { NATIONS, NATION_TRAITS, CROWNS } from '../data/nations.js';
import { GOODS } from '../data/goods.js';
import { clamp, dist } from '../core/math.js';
import { CRUISE } from './seamap.js';

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const r10 = (v) => Math.max(10, Math.round(v / 10) * 10);
const DIRS = ['севере', 'северо-востоке', 'востоке', 'юго-востоке', 'юге', 'юго-западе', 'западе', 'северо-западе'];
export const compass = (dx, dz) => DIRS[((Math.round(Math.atan2(dx, -dz) / (Math.PI / 4)) % 8) + 8) % 8];

export class Meet {
  constructor(g) { this.g = g; }

  // Чем нападение на эту эскадру обернётся для репутации
  crime(t) {
    const g = this.g, p = g.profile, n = t.nation;
    if (n === 'pirates' || g.map.stance(t) === 'foe') return { kind: 'none', text: '' };
    if (n === p.nation) return { kind: 'treason', text: `Это измена: ${NATIONS[n].name} объявит вас врагом` };
    if ((p.letters[n] || 0) >= g.day) return { kind: 'letter', text: 'По каперскому патенту это законный приз' };
    if (CROWNS.includes(n) && g.atWar(p.nation, n)) return { kind: 'war', text: `Идёт война: ваш флаг это стерпит, но ${NATIONS[n].name} запомнит` };
    return { kind: 'piracy', text: `Это разбой: ${NATIONS[n].name} запомнит, а ваш губернатор не одобрит` };
  }
  fleeChance(t) {
    const g = this.g, m = g.map, mine = m.fleetSpeed() / CRUISE, his = m.tokenSpeed(t) / CRUISE;
    return clamp(0.5 + ((mine - his) / his) * 2.2 + g.env.fog * 0.2 + (1 - g.env.daylight) * 0.12, 0.08, 0.92);
  }
  // Слабый может спустить флаг без единого выстрела: купец охотно, пират скрепя сердце, при охране вдвое реже
  yieldChance(t) {
    const g = this.g, m = g.map;
    if (t.kind !== 'merchant' && t.kind !== 'smuggler' && t.kind !== 'pirate') return 0;
    const r = m.tokenPower(t) / Math.max(1, m.fleetPower());
    if (r > 0.8) return 0;
    const k = (t.kind === 'pirate' ? 0.55 : 1) * (t.ships.some((e) => e.role === 'escort') ? 0.5 : 1) * (1 + 0.5 * g.captain.fear);
    return clamp((0.95 - r) * 1.15 * k, 0.05, 0.92);
  }
  tribute(t) { const g = this.g; return Math.max(80, r10(g.profile.gold * 0.15 + 40 * SHIPS[t.ships[0].cls].tier)); }
  fine(t) { return r10(this.g.profile.gold * 0.25 + 100); }
  bribe(t) { return r10(120 + this.g.contrabandSeen() * GOODS.contraband.base * 0.25 + 40 * this.g.threatTier()); }
  // Купить у встречного часть груза: { good, n, price }
  lot(t, good) {
    const g = this.g, have = t.cargo[good] || 0, unit = Math.round(GOODS[good].base * (t.kind === 'smuggler' ? 0.75 : 0.85));
    const n = Math.min(have, Math.floor(g.squadFree()), Math.floor(g.profile.gold / unit));
    return { good, have, unit, n, price: n * unit };
  }
  catchOffer(t) {
    const g = this.g, c = g.crew, per = c.foodPerDay(), room = c.foodCap() - g.profile.food, n = Math.max(0, Math.min(t.cargo.food || 0, Math.ceil(per * 6), Math.floor(room)));
    return { n, days: per > 0 ? n / per : 0, price: r10(n * 9) };
  }

  info(h) {
    const g = this.g, m = g.map, t = h.token, d = m.describe(t), foe = m.stance(t) === 'foe', lead = t.ships[0], p = g.profile;
    const sub = `${d.ships}. ${cap(d.power)}.`, o = [];
    const inspect = !foe && h.forced && t.kind === 'patrol';
    const yc = this.yieldChance(t);
    let text;
    if (inspect) {
      const seen = g.contrabandSeen(), all = g.cargoCount('contraband');
      text = `С флагмана сигналят: «Лечь в дрейф, принять досмотровую партию». ${sub}`;
      o.push({ id: 'submit', label: 'Допустить досмотр', note: seen > 0 ? `Найдут ящиков: ${seen}${all > seen ? `, в тайнике уцелеет ${all - seen}` : ''}` : all > 0 ? 'Весь запретный груз в тайнике' : 'Вам нечего скрывать' });
      const b = this.bribe(t);
      o.push({ id: 'bribe', label: `Дать взятку: ${b}`, off: p.gold < b });
      o.push({ id: 'flee', label: 'Поднять все паруса', note: `Шанс уйти ${Math.round(this.fleeChance(t) * 100)}%` });
      o.push({ id: 'fight', label: 'К бою!', kind: 'danger', note: `${NATIONS[t.nation].name} объявит вас врагом` });
    } else if (foe) {
      if (t.kind === 'elite') text = `${lead.cap} на корабле «${lead.name}» разворачивается к вам бортом. ${sub}`;
      else if (t.kind === 'bounty') text = `${lead.cap} понял, за кем вы пришли. ${sub}`;
      else if (!h.forced) text = `Вы настигли противника. ${sub}`;
      else if (t.kind === 'pirate') text = `Чёрный флаг ползёт на мачту. «Кошелёк или жизнь!» — орут с бака. ${sub}`;
      else if (t.kind === 'hunter') text = `Вас выследили. ${sub}`;
      else text = `«Именем короны, спустить флаг!» ${sub}`;
      o.push({ id: 'fight', label: 'К бою!', kind: 'danger' });
      if (!h.forced && yc > 0) o.push({ id: 'demand', label: 'Потребовать сдачи', note: `Шанс ${Math.round(yc * 100)}%, что сдадутся без боя` });
      if (h.forced) {
        if (t.kind === 'pirate' && !t.hot) { const c = this.tribute(t); o.push({ id: 'pay', label: `Откупиться: ${c}`, off: p.gold < c }); }
        if ((t.kind === 'patrol' || t.kind === 'hunter') && CROWNS.includes(t.nation) && p.rep[t.nation] > -85) { const c = this.fine(t); o.push({ id: 'yield', label: `Сдаться властям: штраф ${c}`, note: 'Запретный груз отберут, но обвинения снимут', off: p.gold < c }); }
        if (t.kind !== 'elite') o.push({ id: 'flee', label: 'Уходить', note: `Шанс оторваться ${Math.round(this.fleeChance(t) * 100)}%` });
      } else o.push({ id: 'leave', label: 'Отвернуть' });
    } else {
      const c = this.crime(t);
      if (t.kind === 'fisher') {
        text = 'Рыбаки поднимают над головой связку макрели и показывают на ваш трюм.';
        const f = this.catchOffer(t);
        o.push({ id: 'food', label: f.n > 0 ? `Купить улов: провизия на ${Math.max(1, Math.round(f.days))} дн. за ${f.price}` : 'Купить улов', off: f.n <= 0 || p.gold < f.price, note: f.n <= 0 ? ((t.cargo.food || 0) <= 0 ? 'Улов уже продан' : 'Кладовые полны') : '' });
      } else if (t.kind === 'merchant' || t.kind === 'smuggler') {
        text = t.kind === 'smuggler' ? `Люггер без флага ложится в дрейф. «Товар есть, вопросов нет». ${sub}` : `«${lead.name}» убавляет паруса. Капитан ${lead.cap} машет шляпой с юта. ${sub}`;
        for (const good of Object.keys(t.cargo).filter((k) => t.cargo[k] > 0).slice(0, 2)) {
          const l = this.lot(t, good);
          // Подсказка, выгодно ли брать: с чем сравнить цену и куда везти
          const best = g.eco.bestKnownSale(good), why = l.n > 0 ? '' : p.gold < l.unit ? 'Не хватает денег. ' : g.squadFree() < 1 ? 'Трюм полон. ' : '';
          const note = GOODS[good].illegal ? `${l.unit} за ящик. Скупщики в колониях дают до ${GOODS[good].base * 2}, но патруль отберёт и оштрафует`
            : `${l.unit} за штуку, обычная цена ${GOODS[good].base}${best && best.price > l.unit ? `. В порту ${best.port.name} давали ${best.price}` : ''}`;
          o.push({ id: `buy:${good}`, label: `Купить: ${GOODS[good].name.toLowerCase()} ×${l.n || l.have} за ${l.n ? l.price : l.have * l.unit}`, note: why + note, off: l.n <= 0 });
        }
      } else if (t.kind === 'patrol') text = `Патрульный корабль «${lead.name}» проходит под ветром и приветствует вас флагом. ${sub}`;
      else if (t.kind === 'pirate') text = `«Свои!» — кричат с пирата и убирают абордажные крючья. ${sub}`;
      else if (t.kind === 'convoy') text = `Галеоны идут плотным строем, орудийные порты охраны открыты. В трюмах — серебро. ${sub}`;
      else text = `${d.title}. ${sub}`;
      if (t.kind !== 'convoy' && t.kind !== 'invasion') o.push({ id: 'news', label: t.kind === 'patrol' ? 'Спросить, спокойно ли в этих водах' : t.kind === 'pirate' ? 'Обменяться слухами' : 'Расспросить о новостях', off: !!t.told, note: t.told ? 'Всё уже рассказали' : '' });
      if (yc > 0) o.push({ id: 'demand', label: 'Потребовать сдачи', kind: 'danger', note: `Шанс ${Math.round(yc * 100)}%, что сдадутся без боя${c.kind === 'none' ? '' : '. Считается нападением'}` });
      if (t.kind !== 'fisher') o.push({ id: 'attack', label: 'Напасть', kind: 'danger', note: c.text });
      o.push({ id: 'leave', label: 'Идти своим курсом' });
    }
    return { title: d.title, nation: t.nation, text, options: o, inspect, foe };
  }

  // Возвращает { text?, battle?, again?, done? }: text — что показать, again — вернуться к вариантам
  choose(h, id) {
    const g = this.g, m = g.map, t = h.token, p = g.profile, rng = g.rng;
    const end = (text, grace = 0.4) => { m.release(grace); return { text, done: true }; };
    if (id === 'leave') { t.cd = Math.max(t.cd, 0.6); t.chase = null; return end('', 0.2); }
    if (id === 'fight' || id === 'attack') {
      const crime = id === 'attack' ? this.crime(t).kind : h.forced && m.stance(t) !== 'foe' ? 'resist' : 'none';
      g.attackToken(t, { crime, near: false });
      return { battle: true };
    }
    if (id === 'demand') {
      const crime = m.stance(t) === 'foe' ? 'none' : this.crime(t).kind, ok = rng.chance(this.yieldChance(t));
      g.attackToken(t, { crime, near: true, text: ok ? '' : 'Вместо ответа — залп. К бою!' });
      if (ok) for (const s of g.ships) if (s.tok === t && s.state === 'ok') g.surrender(s, g.player);
      return { battle: true, yielded: ok };
    }
    if (id === 'flee') {
      if (rng.chance(this.fleeChance(t))) { t.cd = 1.6; t.chase = null; t.path = null; if (t.nosy) t.checked = true; return end('Ветер на вашей стороне: преследователи отстают и ложатся на другой галс.', 0.8); }
      g.attackToken(t, { crime: m.stance(t) === 'foe' ? 'none' : 'resist', near: true, text: 'Уйти не удалось: противник у вас на траверзе!' });
      return { battle: true };
    }
    if (id === 'pay') { const c = this.tribute(t); if (p.gold < c) return { text: 'Столько у вас нет.', again: true }; g.addGold(-c); t.cd = 5; t.chase = null; g.crew.addMorale(-3); return end(`Мешок с монетами летит на чужую палубу. Пираты отваливают, команда отводит глаза. −${c}`, 1); }
    if (id === 'bribe') { const c = this.bribe(t); if (p.gold < c) return { text: 'Столько у вас нет.', again: true }; g.addGold(-c); t.checked = true; t.chase = null; t.cd = 3; return end(`Лейтенант прячет кошель за обшлаг и находит ваши бумаги безупречными. −${c}`, 0.6); }
    if (id === 'submit') {
      const seen = g.contrabandSeen();
      t.checked = true; t.chase = null; t.cd = 3;
      if (seen <= 0) { g.addRep(t.nation, 1); return end('Досмотровая партия простукивает переборки, пожимает плечами и желает попутного ветра.', 0.6); }
      const fine = Math.min(p.gold, r10(seen * GOODS.contraband.base * 0.5 * NATION_TRAITS[t.nation].customs));
      g.takeCargo('contraband', seen); g.addGold(-fine); g.addRep(t.nation, -6); g.quests.onConfiscated();
      return end(`Контрабанду нашли: ящиков ${seen}. Груз конфискован, штраф ${fine}. ${NATIONS[t.nation].name} берёт вас на заметку.`, 0.6);
    }
    if (id === 'yield') {
      const c = this.fine(t); if (p.gold < c) return { text: 'Столько у вас нет.', again: true };
      const n = g.cargoCount('contraband'); if (n) { g.takeCargo('contraband', n); g.quests.onConfiscated(); }
      g.addGold(-c); p.rep[t.nation] = Math.max(p.rep[t.nation], -22); g.emit('rep', t.nation, 0);
      for (const q of [...m.tokens]) if (q.kind === 'hunter' && q.nation === t.nation) m.remove(q);
      if (!t.gone) { t.cd = 6; t.chase = null; }
      g.crew.addMorale(-5);
      return end(`Вы спускаете флаг. Штраф ${c}${n ? ', запретный груз конфискован' : ''}. ${NATIONS[t.nation].name} закрывает ваше дело.`, 1);
    }
    if (id === 'food') {
      const f = this.catchOffer(t); if (f.n <= 0 || p.gold < f.price) return { text: 'Сделка не состоялась.', again: true };
      g.addGold(-f.price); p.food += f.n; t.cargo.food -= f.n; g.emit('crew');
      return { text: `Свежая рыба летит в корзинах через борт. Провизии прибавилось на ${Math.max(1, Math.round(f.days))} дн.`, again: true };
    }
    if (id.startsWith('buy:')) {
      const good = id.slice(4), l = this.lot(t, good);
      if (l.n <= 0) return { text: g.squadFree() < 1 ? 'Трюм полон.' : 'Не хватает денег.', again: true };
      const had = g.cargoCount(good) - g.sealedCount(good);
      g.addGold(-l.price); const k = g.loadCargo(good, l.n); t.cargo[good] -= k;
      p.costs[good] = ((p.costs[good] || 0) * had + l.price) / Math.max(1, had + k);
      return { text: `По рукам: ${GOODS[good].name.toLowerCase()} ×${k} за ${l.price}.`, again: true };
    }
    if (id === 'news') { t.told = true; return { text: this.#news(t), again: true }; }
    return end('');
  }

  #news(t) {
    const g = this.g, m = g.map, f = m.fleet, rng = g.rng, P = g.world.portById;
    const where = (q) => `на ${compass(q.x - f.x, q.z - f.z)}`;
    if (t.kind === 'patrol') {
      const ps = m.tokens.filter((q) => q.kind === 'pirate' && q.wait <= 0 && dist(q.x, q.z, f.x, f.z) < 800).sort((a, b) => dist(a.x, a.z, f.x, f.z) - dist(b.x, b.z, f.x, f.z)).slice(0, 2);
      if (!ps.length) return '«В этих водах тихо. Мы своё дело знаем».';
      for (const q of ps) q.known = g.day + 6;
      return `«Чёрные паруса видели ${where(ps[0])}${ps[1] ? ` и ${where(ps[1])}` : ''}. Отметил на вашей карте».`;
    }
    if (t.kind === 'pirate') {
      const ms = m.tokens.filter((q) => (q.kind === 'merchant' || q.kind === 'convoy') && q.wait <= 0).sort((a, b) => m.tokenPower(a) / (1 + Object.keys(a.cargo).length) - m.tokenPower(b) / (1 + Object.keys(b.cargo).length)).slice(0, 2);
      if (!ms.length) return '«Пусто в море, брат. Хоть сам на себя нападай».';
      for (const q of ms) q.known = g.day + 8;
      return `«Жирный купец ползёт ${where(ms[0])}. Мне не по зубам, а ты попробуй». Добыча отмечена на карте.`;
    }
    if (t.kind === 'smuggler') {
      const cove = g.world.ports.find((q) => q.kind === 'cove' && !g.profile.known[q.id]);
      if (cove) { g.discover(cove.id, true); return `«Ищешь, где взять товар без клейма? ${cove.name}, ${where({ x: cove.dockX, z: cove.dockZ })}». Бухта отмечена на карте.`; }
      const fence = rng.pick(g.world.ports.filter((q) => q.svc && q.svc.includes('fence')));
      g.discover(fence.id, true);
      return `«В порту ${fence.name} скупщик берёт, не торгуясь. Только таможне не попадись».`;
    }
    if (t.kind === 'fisher') {
      const hid = g.world.ports.filter((q) => !g.profile.known[q.id] && !q.hidden).sort((a, b) => dist(a.x, a.z, f.x, f.z) - dist(b.x, b.z, f.x, f.z))[0];
      if (hid && rng.chance(0.6)) { g.discover(hid.id, true); return `«${hid.name}? Это ${where({ x: hid.dockX, z: hid.dockZ })}, рукой подать». Порт отмечен на карте.`; }
      const w = g.world.openWater(rng, f.x, f.z, 120, 300, 20);
      if (w) { const q = m.addPoi(rng.pick(['wreck', 'flotsam', 'bottle']), w.x, w.z, 10); q.known = true; return `«Вон там, ${where(w)}, со вчерашнего что-то болтается на волне. Мы не трогали: не наше дело». Место отмечено на карте.`; }
      return '«Рыба ушла на глубину. К шторму, не иначе».';
    }
    // Купец: цены там, куда или откуда он идёт
    const q = P[t.dest] || P[t.at] || rng.pick(g.world.ports);
    g.discover(q.id, true); g.eco.remember(q.id, g.day);
    const need = q.need.slice(0, 3).map((x) => GOODS[x].name.toLowerCase()).join(', ');
    const war = g.profile.wars.length ? ` А ещё говорят, ${g.profile.wars.map((w) => w.split('|').map((n) => NATIONS[n].name).join(' воюет с: ')).slice(0, 1).join('')}.` : '';
    return `«Иду в порт ${q.name}. ${need ? `Там сейчас в цене ${need}` : 'Торговля там вялая'}».${war} Цены записаны в ваш журнал.`;
  }
}
