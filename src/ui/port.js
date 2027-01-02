// Порт: причал, рынок, снабжение, мастерская, верфь, таверна, губернатор, городские заведения, фактория.
import { $, esc, num, plural, coins } from './dom.js';
import { icon, goodIcon, AMMO_ICON } from './icons.js';
import { flag, bar, pips, gold, days, dec, mil, sut, statGrid, withBroad, contractCard, shipSil } from './widgets.js';
import { NATIONS, CROWNS, NATION_TRAITS } from '../data/nations.js';
import { GOODS } from '../data/goods.js';
import { SHIPS, CALIBER_LIST, GUN_KINDS, RIG_NAMES } from '../data/ships.js';
import { MODULES, MODULE_LIST, MODULE_CATS, SHOP_MAX, FIGURES, ITEMS, SAIL_COLORS, HULL_COLORS } from '../data/upgrades.js';
import { OFFICERS, OFFICER_MAX, OFFICER_WAGE, TRAITS } from '../data/captain.js';
import { KIND_NAMES, servicesOf } from '../data/ports.js';
import { createShip, staffOfficer } from '../sim/ship.js';
import { LETTER_DAYS } from '../sim/port-service.js';
import { MAX_CONTRACTS } from '../sim/quests.js';
import { FOOD_DAYS_MAX } from '../sim/crew.js';
import { clamp, dist } from '../core/math.js';

const DISC = { crew: 'наём матросов', guns: 'орудия', hull: 'корпус', sails: 'паруса', ammo: 'снаряды', ships: 'корабли', repair: 'ремонт' };
const DIE = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
// Кнопка ремонта. Когда на весь ремонт денег нет, она честно предлагает подлатать на все, а не прячет это за полной ценой
const fixBtn = (gold, cost, full, part, a = 'fix', more = '') => {
  const all = gold >= cost, some = !all && gold >= 5;
  return `<button class="btn ${all ? '' : some ? 'alt' : 'no'}" data-a="${a}" ${more}>${some ? `${part}: ${num(gold)}` : `${full ? `${full}: ` : ''}${num(cost)}`}</button>`;
};
const hireBtn = (n, price) => `<button class="btn ${n ? '' : 'no'}" data-a="hire">${n ? `Нанять ${n}: ${num(n * price)}` : 'Сколько нанять?'}</button>`;
const matsLine = (g, mats) => Object.keys(mats).map((k) => { const hv = Math.max(0, g.cargoCount(k) - g.sealedCount(k)); return `<span class="${hv >= mats[k] ? 'good' : ''}">${GOODS[k].name.toLowerCase()} ${Math.min(hv, mats[k])}/${mats[k]}</span>`; }).join(', ');

export const portScreens = {
  openPort(p, customs) {
    const g = this.g, P = g.port, sv = servicesOf(p), tabs = [], town = sv.bank || sv.arsenal || sv.academy || sv.exchange || sv.hospital || sv.chapel || sv.charts;
    this.closeAll();
    tabs.push({ id: 'hub', name: 'Причал', icon: 'anchor', ...this.tabHub(p, customs) });
    tabs.push({ id: 'market', name: 'Рынок', icon: 'scale', ...this.tabMarket(p) });
    tabs.push({ id: 'supply', name: 'Снабжение', icon: 'crate', ...this.tabSupply(p) });
    if (p.own) tabs.push({ id: 'factory', name: 'Фактория', icon: 'house', ...this.tabFactory(p) });
    if (sv.workshop) tabs.push({ id: 'shop', name: 'Мастерская', icon: 'hammer', ...this.tabWorkshop(p) });
    if (sv.shipyard) tabs.push({ id: 'yard', name: 'Верфь', icon: 'ship', ...this.tabYard(p) });
    if (sv.tavern) tabs.push({ id: 'tavern', name: 'Таверна', icon: 'mug', ...this.tabTavern(p) });
    tabs.push({ id: 'gov', name: !sv.governor ? 'Заказы' : p.nation === 'pirates' ? 'Совет' : 'Губернатор', icon: sv.governor ? 'hall' : 'scroll', ...this.tabGov(p) });
    if (town) tabs.push({ id: 'town', name: 'Город', icon: 'town', ...this.tabTown(p) });
    const s = this.sheet({ title: p.name, sub: () => `${KIND_NAMES[p.kind]} · ${NATIONS[p.nation].name}${CROWNS.includes(p.nation) ? ` · ${P.rank(p.id).name}` : ''}`, tabs, closeLabel: 'Выйти в море', onClose: () => g.leavePort() });
    if (customs && customs.found) this.dialog({ title: 'Таможня', text: `<p>Досмотр нашёл запретный груз: ${customs.n} ${plural(customs.n, 'ящик', 'ящика', 'ящиков')} контрабанды. Всё конфисковано.</p><p>Штраф: ${gold(customs.fine)} ${coins(customs.fine)}. ${NATIONS[p.nation].name} запомнит это (−6).</p><p class="sub" style="margin-top:8px">Потайные трюмы из мастерской прячут часть груза. В вольных гаванях, деревнях и бухтах не досматривают вовсе.</p>`, opts: [{ label: 'Досадно', cls: 'btn' }] });
    else if (customs) this.toast('Таможня заглянула в трюм и ничего не нашла', 'good');
    return s;
  },

  tabHub(p, customs) {
    const g = this.g, P = g.port, C = g.crew, sv = servicesOf(p);
    const crewNeed = () => g.squad.reduce((a, x) => a + Math.max(0, x.stats.crewOpt - Math.round(x.crew)), 0);
    return { draw: () => {
      const rc = P.repairAllCost(p.id), fi = P.foodInfo(p.id), ev = g.eco.ports[p.id].ev, news = g.eco.news.slice(0, 4), t = [], cn = sv.tavern ? Math.min(crewNeed(), P.tavern(p.id).crew) : 0, board = g.quests.board(p.id).length;
      const fdays = Math.min(FOOD_DAYS_MAX, 14), fneed = Math.max(0, Math.min(Math.ceil(fi.perDay * fdays - fi.have), Math.floor(fi.cap - fi.have)));
      const disc = p.disc ? Object.keys(p.disc).filter((k) => DISC[k]).map((k) => `${DISC[k]} −${Math.round(p.disc[k] * 100)}%`) : [], tar = P.tariff(p.id);
      t.push(['market', 'scale', 'Рынок', p.prod.length ? `Дёшево: ${p.prod.map((x) => GOODS[x].name.toLowerCase()).join(', ')}` : 'Всего понемногу']);
      t.push(['supply', 'crate', 'Снабжение', `Провизии на ${Math.floor(fi.days)} ${days(Math.floor(fi.days))}`]);
      if (p.own) { const f = P.factory(p.id); t.push(['factory', 'house', 'Фактория', f ? `На складе ${Math.floor(f.stock)}` : 'Открыть своё дело']); }
      if (sv.workshop) t.push(['shop', 'hammer', 'Мастерская', `${p.shop}-й уровень: улучшения до ${SHOP_MAX[p.shop]}-го`]);
      if (sv.shipyard) t.push(['yard', 'ship', 'Верфь', `Корабли до ${p.yard}-го класса`]);
      if (sv.tavern) t.push(['tavern', 'mug', 'Таверна', `Моряков ${P.tavern(p.id).crew}, офицеров ${P.tavern(p.id).officers.length}`]);
      t.push(['gov', sv.governor ? 'hall' : 'scroll', !sv.governor ? 'Доска заказов' : p.nation === 'pirates' ? 'Совет братства' : 'Губернатор', board ? `Контрактов: ${board}` : 'Пока тихо']);
      if (sv.bank || sv.arsenal || sv.academy || sv.exchange || sv.hospital || sv.chapel || sv.charts) t.push(['town', 'town', 'Город', (p.svc || []).filter((k) => !['black', 'fence', 'dice', 'drill'].includes(k)).map((k) => ({ bank: 'банк', arsenal: 'арсенал', academy: 'академия', exchange: 'биржа', hospital: 'госпиталь', chapel: 'часовня', charts: 'лоции' })[k]).join(', ')]);
      return `<p class="lead">${p.desc}</p>
      ${p.feat ? `<div class="card rowx" style="margin-bottom:10px"><span class="ic">${icon('star')}</span><div class="grow"><b>${p.feat.name}</b><small>${p.feat.text}</small></div></div>` : ''}
      <p class="sub" style="margin-bottom:10px">${flag(p.nation)} ${NATIONS[p.nation].name}${p.nation === g.profile.nation ? ', ваш флаг' : ''} · ${tar > 0 ? `пошлина с продаж ${dec(tar * 100)}%` : 'без пошлин'}${disc.length ? ` · ${disc.join(', ')}` : ''}${customs && !customs.found ? ' · таможня ничего не нашла' : ''}</p>
      ${rc > 0 || fneed > 0 || cn > 0 ? `<div class="btns" style="margin:0 auto 12px">${rc > 0 ? fixBtn(g.profile.gold, rc, `${icon('hammer')}Починить всё`, `${icon('hammer')}Подлатать на все деньги`) : ''}${fneed > 0 ? `<button class="btn ${fi.days < 5 ? '' : 'alt'}" data-a="food">${icon('bread')}Провизия на две недели: ${num(fneed * fi.price)}</button>` : ''}${cn > 0 ? ((can) => `<button class="btn alt ${can ? '' : 'no'}" data-a="crew">${icon('crew')}Добрать команду: ${can && can < cn ? `${can} из ${cn}` : cn} чел., ${num((can || cn) * P.crewPrice(p.id))}</button>`)(Math.min(cn, Math.floor(g.profile.gold / P.crewPrice(p.id)))) : ''}</div>` : ''}
      <div class="grid">${t.map((x) => `<button class="tile" data-a="tab:${x[0]}">${icon(x[1])}<span>${x[2]}<small>${x[3]}</small></span></button>`).join('')}</div>
      ${ev ? `<h3>Новость порта</h3><p class="${ev.mul > 1 ? 'au' : 'good'}">${GOODS[ev.good].name}: ${ev.mul > 1 ? 'острая нехватка, платят втридорога' : 'склады ломятся, отдают за бесценок'}</p>` : ''}
      ${news.length ? `<h3>Слухи с моря</h3><div class="list">${news.map((x) => `<p class="sub">${esc(x.text)}</p>`).join('')}</div>` : ''}
      <button class="btn wide" data-a="close" style="margin-top:20px">${icon('sail')}Выйти в море</button>`;
    }, act: (a) => {
      if (a === 'fix') return P.repairAll(p.id);
      if (a === 'food') { const fi = P.foodInfo(p.id), r = P.buyFood(p.id, Math.max(0, 14 - fi.days)); if (r.ok) r.msg = `Погружено провизии: ${r.n}, −${num(r.gold)}`; return r; }
      if (a === 'crew') { let n = 0, c = 0, last = null; for (const x of g.squad) { const need = x.stats.crewOpt - Math.round(x.crew); if (need > 0) { last = P.hireCrew(p.id, x, need); if (last.ok) { n += last.n; c += last.gold; } } } return n ? { ok: true, msg: `Нанято ${n} за ${num(c)}` } : last; }
    } };
  },

  tabMarket(p) {
    const g = this.g, P = g.port;
    const calc = (s) => { const { good, mode, n } = s.state; return mode === 'sell' ? Math.floor(g.eco.sellGain(p.id, good, n, P.trade) * (1 - P.tariff(p.id))) : g.eco.buyCost(p.id, good, n, P.trade); };
    const lim = (s) => { const { good, mode } = s.state; return mode === 'sell' ? g.cargoCount(good) - g.sealedCount(good) : P.maxBuy(p.id, good); };
    const label = (s) => {
      const { mode, n, good } = s.state, v = calc(s), c = g.profile.costs[good];
      // Ползунок по умолчанию стоит на «сколько влезет»: говорим, сколько останется, и предупреждаем, если на дорогу не хватит
      const left = g.profile.gold - v, need = g.crew.wages() * 7 + Math.ceil(g.crew.foodPerDay() * 7) * GOODS.food.base;
      const rest = mode === 'buy' && n ? `<small class="${left < need ? 'au' : ''}" style="display:block;margin-top:6px;text-align:center">Останется ${num(left)} ${coins(left)}${left < need ? ': на неделю жалованья и провизии нужно около ' + num(need) : ''}</small>` : '';
      return `<button class="btn wide ${n ? '' : 'no'}" data-a="deal">${mode === 'sell' ? 'Продать' : 'Купить'} ${n} за ${num(v)}${mode === 'sell' && c ? ` (${v - c * n >= 0 ? '+' : '−'}${num(Math.abs(v - c * n))})` : ''}</button>${rest}`;
    };
    return { draw: (s) => {
      const rows = P.market(p.id).sort((a, b) => (b.have > 0) - (a.have > 0) || (b.zone === 'prod') - (a.zone === 'prod') || b.base - a.base), used = g.squad.reduce((a, x) => a + x.cargoUsed, 0), cap = g.squad.reduce((a, x) => a + x.stats.cargo, 0), q = s.state, tar = P.tariff(p.id); q.mode ||= 'buy';
      // Слово говорит, каков здесь товар по цене, цвет — выгодно ли это для колонки: дёшево хорошо покупать, дорого хорошо продавать
      const mark = (k, sell) => (k < 0.87 ? `<small class="${sell ? 'au' : 'good'}">дёшево</small>` : k > 1.15 ? `<small class="${sell ? 'good' : 'au'}">дорого</small>` : '<small>обычно</small>');
      const blk = P.black(p.id), fen = P.fence(p.id), cb = g.cargoCount('contraband') - g.sealedCount('contraband'), hid = g.hiddenCap();
      return `<div class="rowx" style="margin-bottom:6px"><small>Трюм ${used} из ${cap}</small><div class="grow">${bar(used / cap, '#67b6dd').replace('margin-top', 'x')}</div></div><p class="sub" style="margin-bottom:10px">${tar > 0 ? `Пошлина с продаж ${dec(tar * 100)}% уже учтена в цене.${g.hasLicense(p.nation) ? '' : CROWNS.includes(p.nation) ? ' Лицензия губернатора отменяет её.' : ''}` : g.hasLicense(p.nation) ? 'У вас торговая лицензия: пошлин нет.' : 'Пошлин здесь не берут.'}</p>
      <div class="mk" style="padding:0 12px 4px"><span></span><small>Товар</small><small style="text-align:right">Купить</small><small style="text-align:right">Продать</small></div><div class="list">${rows.map((r) => {
        const on = q.good === r.good, best = on && g.eco.bestKnownSale(r.good, p.id), who = on && q.mode === 'buy' ? g.buyersOf(r.good, p.dockX, p.dockZ, p.id).slice(0, 3) : null;
        let t = ''; if (on) { const m = lim(s); q.n = clamp(q.n ?? m, 0, m); t = `<div class="trade"><div class="seg"><button data-a="mode:buy" class="${q.mode === 'buy' ? 'on' : ''}">Купить</button><button data-a="mode:sell" class="${q.mode === 'sell' ? 'on' : ''}">Продать</button></div>${m > 0 ? `<div class="qty"><button class="btn alt" data-a="q:-1" aria-label="Меньше">${icon('minus')}</button><input type="range" min="0" max="${m}" value="${q.n}" aria-label="Количество"><button class="btn alt" data-a="q:1" aria-label="Больше">${icon('plus')}</button></div><div class="lb" style="margin-top:6px">${label(s)}</div>` : `<p class="sub">${q.mode === 'sell' ? (r.have ? 'Этот груз опечатан по контракту' : 'У вас этого нет') : g.squadFree() < 1 ? 'Трюм полон' : r.stock <= 0 ? 'Товар разобрали' : 'Не хватает денег'}</p>`}${r.illegal ? `<p class="sub bad" style="margin-top:8px">Запретный товар: таможня колоний и патрули его конфискуют. ${hid ? `Потайные трюмы прячут ${hid}.` : 'Потайной трюм из мастерской спрячет часть.'} Сбывают его скупщики в колониях и чёрные рынки.</p>` : ''}${who ? `<p class="sub" style="margin-top:8px">${who.length ? `Нужно в портах: ${who.map((x) => { const d = g.map.etaPort(x.id); return `<b>${x.name}</b>, ${d != null ? sut(d) : mil(dist(x.dockX, x.dockZ, p.dockX, p.dockZ))}`; }).join('; ')}` : 'Кому это нужно, пока неизвестно. Спросите в таверне или откройте новые порты.'}</p>` : ''}${best ? `<p class="sub" style="margin-top:8px">${best.price > r.sell ? `Лучшая известная цена продажи: <b class="au">${best.price}</b>, ${best.port.name}${g.day > best.day ? ` (${g.day - best.day} ${days(g.day - best.day)} назад)` : ''}` : 'Дороже, чем здесь, в известных вам портах не продать.'}</p>` : ''}</div>`; }
        return `<div class="card ${on ? 'sel' : ''}"><button class="mk" style="width:100%;text-align:left" data-a="g:${r.good}"><span class="ic">${goodIcon(r.good)}</span><span><b>${r.name}</b><small>${r.have ? `<span class="au">в трюме ${r.have}${r.cost ? ` по ${Math.round(r.cost)}` : ''}</span> · ` : ''}${r.illegal ? '<span class="bad">запретный</span> · ' : ''}${r.ev ? (r.ev.mul > 1 ? '<span class="au">дефицит</span> · ' : '<span class="good">избыток</span> · ') : ''}склад ${r.stock}</small></span><span class="pr">${r.buy}${mark(r.lvl, false)}</span><span class="pr">${r.sell}${mark(r.lvl, true)}</span></button>${t}</div>`; }).join('')}</div>
      ${blk ? `<h3>Чёрный рынок</h3><div class="card"><div class="rowx"><span class="ic">${goodIcon('contraband')}</span><div class="grow"><b>Контрабанда</b><small>у барыги ${blk.stock} · у вас ${cb} · купить по ${blk.buy}, продать по ${blk.sell}</small></div></div><div class="btns"><button class="btn ${blk.stock > 0 ? '' : 'no'}" data-a="bb:10">Купить 10</button><button class="btn alt ${cb > 0 ? '' : 'no'}" data-a="bs:10">Продать 10</button><button class="btn alt ${cb > 0 ? '' : 'no'}" data-a="bs:999">Продать всё</button></div><p class="sub" style="margin-top:8px">В колониях за ящик дают вдвое больше, если найти скупщика и не попасться таможне.</p></div>` : ''}
      ${fen ? `<h3>Скупщик</h3><div class="card"><div class="rowx"><span class="ic">${icon('lock')}</span><div class="grow"><b>Человек у чёрного хода</b><small>${fen.left > 0 ? `Берёт контрабанду по ${P.fencePrice(p.id)} за ящик, с каждой партией дешевле. Возьмёт ещё ${fen.left}` : 'Склад забит. Загляните через неделю'} · у вас ${cb}</small></div></div><div class="btns"><button class="btn ${cb > 0 && fen.left > 0 ? '' : 'no'}" data-a="fs:10">Сбыть 10</button><button class="btn alt ${cb > 0 && fen.left > 0 ? '' : 'no'}" data-a="fs:999">Сбыть всё</button></div></div>` : ''}`;
    }, act: (a, r, s) => {
      const q = s.state;
      if (a === 'g') { s.reveal = true; if (q.good === r[0]) q.good = null; else { q.good = r[0]; q.mode = g.cargoCount(r[0]) - g.sealedCount(r[0]) > 0 && !p.prod.includes(r[0]) ? 'sell' : 'buy'; q.n = null; } }
      else if (a === 'mode') { q.mode = r[0]; q.n = null; } else if (a === 'q') q.n = clamp((q.n || 0) + +r[0], 0, lim(s));
      else if (a === 'deal' && q.n > 0) { const x = q.mode === 'sell' ? P.sell(p.id, q.good, q.n) : P.buy(p.id, q.good, q.n); if (x.ok) { x.msg = q.mode === 'sell' ? `+${num(x.gold)}${x.profit > 0 ? `, прибыль ${num(x.profit)}` : ''}${x.tax > 0 ? `, пошлина ${num(x.tax)}` : ''}` : `Куплено: ${GOODS[q.good].name.toLowerCase()}, ${x.n}`; q.n = null; if (q.mode === 'sell' && !(g.cargoCount(q.good) - g.sealedCount(q.good))) q.good = null; } return x; }
      else if (a === 'bb') { const x = P.blackBuy(p.id, +r[0]); if (x.ok) x.msg = `Контрабанда: ${x.n} за ${num(x.gold)}`; return x; }
      else if (a === 'bs') { const x = P.blackSell(p.id, +r[0]); if (x.ok) x.msg = `Продано ${x.n}: +${num(x.gold)}`; return x; }
      else if (a === 'fs') { const x = P.fenceSell(p.id, +r[0]); if (x.ok) x.msg = `Скупщик берёт ${x.n}: +${num(x.gold)}`; return x; }
    }, input: (t, s, body) => { s.state.n = +t.value; $('.lb', body).innerHTML = label(s); } };
  },

  tabSupply(p) {
    const g = this.g, P = g.port, pr = g.profile;
    return { draw: () => {
      const fi = P.foodInfo(p.id), room = Math.max(0, Math.floor(fi.cap - fi.have)), ammo = P.ammoList(p.id), dmg = g.squad.filter((x) => P.repairCost(p.id, x) > 0);
      // Кнопка серая, если на неё не хватает денег. «Доверху» при тощей казне честно становится «На все деньги»
      const food = (d) => {
        const want = d >= 99 ? room : Math.max(0, Math.min(Math.ceil(fi.perDay * d), room)), n = Math.min(want, Math.floor(pr.gold / fi.price)), short = n < want, off = !(n > 0) || (short && d < 99);
        return `<button class="btn ${off ? 'no' : d === 7 ? '' : 'alt'}" data-a="food:${d}">${d >= 99 ? (short && n > 0 ? 'На все деньги' : 'Доверху') : `+${d} ${days(d)}`}: ${num((off ? want : n) * fi.price)}</button>`;
      };
      const shot = (a, k) => {
        const room = Math.max(0, a.cap - a.have), n = Math.min(k, room), can = Math.min(n, Math.floor(pr.gold / a.price)), on = can > (k > 10 ? Math.min(10, room) : 0), m = on ? can : n || k;
        return `<button class="btn ${k > 10 ? 'alt' : ''} ${on ? '' : 'no'}" data-a="am:${a.id}:${k}">+${m}<br>${num(a.price * m)}</button>`;
      };
      return `<div class="card"><div class="rowx"><span class="ic">${icon('bread')}</span><div class="grow"><b>Провизия: на ${Math.floor(fi.days)} ${days(Math.floor(fi.days))}</b><small>В кладовых ${dec(Math.floor(fi.have * 10) / 10).replace(',0', '')} из ${fi.cap} мер · команда съедает ${dec(fi.perDay, fi.perDay < 1 ? 2 : 1)} в сутки · мера стоит ${fi.price}</small></div></div>${bar(fi.have / Math.max(1, fi.cap), fi.days < 4 ? '#e9573a' : '#f4c04a')}${room > 0 ? `<div class="btns">${food(3)}${food(7)}${food(99)}</div>` : '<p class="good" style="margin-top:10px">Кладовые полны: больше эскадра не увезёт.</p>'}<p class="sub" style="margin-top:8px">Без еды команда голодает, гибнет и бунтует. В рыбацких деревнях провизия вдвое дешевле.</p></div>
      <h3>Ремонт</h3>${dmg.length ? `<div class="list">${dmg.map((x) => `<div class="card rowx"><span class="ic">${icon('hammer')}</span><div class="grow"><b>«${esc(x.name)}»</b><small>Корпус ${Math.round((x.hull / x.stats.hull) * 100)}%, паруса ${Math.round((x.sails / x.stats.sails) * 100)}%</small></div>${fixBtn(pr.gold, P.repairCost(p.id, x), '', 'На все', `rep:${g.squad.indexOf(x)}`)}</div>`).join('')}</div>${dmg.length > 1 ? fixBtn(pr.gold, P.repairAllCost(p.id), 'Починить всё', 'Подлатать на все деньги', 'fix', 'style="width:100%;margin-top:8px"') : ''}` : '<p class="sub">Эскадра в полном порядке.</p>'}
      <h3>Особые снаряды</h3><p class="sub" style="margin-bottom:8px">Ядра бесплатны и не кончаются. В погреба эскадры входит по ${g.ammoCap()} снарядов каждого вида.</p><div class="list">${ammo.map((a) => `<div class="card rowx"><span class="ic">${icon(AMMO_ICON[a.id])}</span><div class="grow"><b>${a.a.name}: ${a.have}</b><small>${a.locked || a.a.desc}</small></div>${a.locked ? '' : shot(a, 10) + shot(a, 50)}</div>`).join('')}</div>
      <h3>Расходники</h3><div class="list">${Object.values(ITEMS).map((i) => `<div class="card"><div class="rowx"><span class="ic">${icon(i.icon)}</span><div class="grow"><b>${i.name}: ${pr.items[i.id] || 0} из ${i.max}</b><small>${i.desc}</small></div></div><div class="btns"><button class="btn ${pr.gold >= i.price && (pr.items[i.id] || 0) < i.max ? '' : 'no'}" data-a="it:${i.id}">Купить за ${num(i.price)}</button><button class="btn ${P.hasMats(i.mats) ? 'alt' : 'no'}" data-a="cr:${i.id}">Собрать: ${Object.keys(i.mats).map((k) => `${GOODS[k].name.toLowerCase()} ${i.mats[k]}`).join(', ')}</button></div></div>`).join('')}</div>`;
    }, act: (a, r) => {
      if (a === 'food') {
        const fi = P.foodInfo(p.id), d = +r[0], want = Math.min(Math.ceil(fi.perDay * d), Math.max(0, Math.floor(fi.cap - fi.have)));
        if (d < 99 && want > 0 && pr.gold < want * fi.price) return { ok: false, msg: 'Не хватает денег' };
        const x = P.buyFood(p.id, d >= 99 ? 1e6 : d); if (x.ok) x.msg = `Погружено провизии: ${x.n}, −${num(x.gold)}`; return x;
      }
      if (a === 'rep') return P.repair(p.id, g.squad[+r[0]]); if (a === 'fix') return P.repairAll(p.id);
      if (a === 'am') { const x = P.buyAmmo(p.id, r[0], +r[1]); if (x.ok) x.msg = `+${x.n}: −${num(x.gold)}`; return x; }
      if (a === 'it') return P.buyItem(r[0]); if (a === 'cr') return P.craftItem(r[0]);
    } };
  },

  tabFactory(p) {
    const g = this.g, P = g.port, o = p.own;
    return { draw: () => {
      const f = P.factory(p.id), c = P.factoryCost(p.id), r = P.factoryRate(p.id), cap = P.factoryCap(p.id), K = [0, 1, 2, 3.4], lv = f ? f.lvl : 0, gain = lv < 3 ? (r / K[lv || 1]) * (K[lv + 1] - K[lv]) : 0, pay = c != null ? Math.ceil(c / Math.max(0.01, gain * GOODS[o.good].base)) : 0;
      return `<p class="lead">Своя фактория производит ${GOODS[o.good].name.toLowerCase()}, пока вы в море. Забирайте бесплатно и продавайте там, где дорого.</p><div class="card"><div class="rowx"><span class="ic">${goodIcon(o.good)}</span><div class="grow"><b>${GOODS[o.good].name}: ${f ? `уровень ${f.lvl}` : 'не открыто'}</b><small>${dec(r)} в сутки, склад на ${cap}</small></div>${f ? pips(f.lvl, 3) : ''}</div>${f ? `<p style="margin-top:10px">На складе ${Math.floor(f.stock)} из ${cap}</p>${bar(f.stock / cap, '#f4c04a')}` : ''}<div class="btns">${f ? `<button class="btn ${f.stock >= 1 ? '' : 'no'}" data-a="take">Забрать товар</button>` : ''}${c != null ? `<button class="btn ${f ? 'alt' : ''}" data-a="up">${f ? 'Расширить' : 'Открыть'}: ${num(c)}</button>` : ''}</div></div><p class="sub" style="margin-top:10px">${c == null ? 'Фактория расширена до предела.' : `${f ? 'Расширение окупится' : 'Первый уровень окупается'} примерно за ${pay} ${days(pay)}.`} Фактории отмечены на карте золотой точкой.</p>`;
    }, act: (a) => { if (a === 'up') return P.factoryBuy(p.id); if (a === 'take') { const r = P.factoryCollect(p.id); if (r.ok) r.msg = `Погружено: ${r.n}`; return r; } } };
  },

  tabWorkshop(p) {
    const g = this.g, P = g.port, SECS = [...MODULE_CATS, ['gun', 'Калибр'], ['look', 'Облик']];
    return { draw: (s) => {
      const chips = this.shipChips(s), x = g.squad[s.state.i], q = s.state, sec = q.sec || 'hull', kind = q.kind || x.guns.kind, cal = Math.min(q.cal || x.guns.cal, x.cls.maxCal), same = kind === x.guns.kind && cal === x.guns.cal;
      const nav = `<div class="chips">${SECS.map(([k, t]) => `<button data-a="sec:${k}" class="${sec === k ? 'on' : ''}">${t}</button>`).join('')}</div>`;
      let h = '';
      if (sec === 'gun') {
        const t = createShip(x.cls.id, { mods: x.mods, guns: { kind, cal }, figure: x.figure, capFx: g.captainFxRaw, extraFx: x.extraFx }), c = P.gunsCost(p.id, x, kind, cal), lock = P.gunLock(p.id, kind);
        const cmp = [['Залп борта', t.stats.guns * t.stats.dmg, x.stats.guns * x.stats.dmg, 1], ['Дальность', t.stats.range, x.stats.range, 1, ' м'], ['Перезарядка', t.stats.reload, x.stats.reload, -1, ' с'], ['Разброс', t.stats.spread * 57.3, x.stats.spread * 57.3, -1, '°']];
        h = `<div class="list">${Object.values(GUN_KINDS).map((k) => { const l = P.gunLock(p.id, k.id); return `<button class="card ${kind === k.id ? 'sel' : ''}" data-a="kind:${k.id}" style="${l ? 'opacity:.6' : ''}"><b>${k.name}${x.guns.kind === k.id ? ' (стоят сейчас)' : ''}</b><small>${k.desc}${l ? ` <span class="bad">${l}.</span>` : ''}</small></button>`; }).join('')}</div>
          <h3>Калибр, фунтов</h3><div class="seg">${CALIBER_LIST.filter((c2) => c2 <= x.cls.maxCal).map((c2) => `<button data-a="cal:${c2}" class="${cal === c2 ? 'on' : ''}">${c2}</button>`).join('')}</div>
          <div class="card"><div class="stats" style="margin:0">${cmp.map(([n, a, b, d, u = '']) => `<div class="stat">${n}<b class="${Math.abs(a - b) < 0.05 ? '' : (a - b) * d > 0 ? 'good' : 'bad'}">${a < 20 ? dec(a) : num(a)}${u}</b></div>`).join('')}</div><button class="btn wide ${same || lock || g.profile.gold < c ? 'no' : ''}" data-a="guns" style="margin-top:12px">${same ? 'Уже установлены' : lock || `Поставить за ${num(c)}`}</button></div>
          <p class="sub" style="margin-top:8px">«${esc(x.name)}» несёт ${x.cls.guns * 2} ${plural(x.cls.guns * 2, 'орудие', 'орудия', 'орудий')} калибром до ${x.cls.maxCal} фунтов. Старые пушки идут в зачёт за 60% цены.</p>`;
      } else if (sec === 'look') {
        const fc = P.figureCost(p.id, x);
        h = `<h3>Носовая фигура</h3>${p.shop >= 2 ? `<div class="list">${Object.values(FIGURES).map((f) => `<button class="card rowx ${x.figure === f.id ? 'sel' : ''}" data-a="fig:${f.id}"><span class="ic">${icon('medal')}</span><span class="grow"><b>${f.name}</b><small>${f.text}</small></span><span class="au">${x.figure === f.id ? 'стоит' : num(fc)}</span></button>`).join('')}</div>` : '<p class="sub">Резчики по дереву есть только в мастерских 2-го уровня и выше.</p>'}
          <h3>Паруса</h3><div class="list">${SAIL_COLORS.map((c) => `<button class="card rowx ${x.sailColor === c.id ? 'sel' : ''}" data-a="ps:${c.id}"><span class="sw" style="background:${c.hex}"></span><b class="grow">${c.name}</b><span class="au">${c.price ? num(c.price) : 'даром'}</span></button>`).join('')}</div>
          <h3>Борта</h3><div class="list">${HULL_COLORS.map((c) => `<button class="card rowx ${x.hullColor === c.id ? 'sel' : ''}" data-a="ph:${c.id}"><span class="sw" style="background:linear-gradient(${c.hex} 40%,${c.stripe} 40% 62%,${c.hex} 62%)"></span><b class="grow">${c.name}</b><span class="au">${c.price ? num(c.price) : 'даром'}</span></button>`).join('')}</div>`;
      } else {
        const d = P.disc(p.id, sec);
        h = `<p class="sub" style="margin-bottom:8px">Мастерская ${p.shop}-го уровня ставит улучшения до ${SHOP_MAX[p.shop]}-го. Материалы берём из вашего трюма, недостающее докупаем с наценкой.${d ? ` <span class="good">Здесь этот раздел на ${Math.round(d * 100)}% дешевле.</span>` : ''}</p><div class="list">${MODULE_LIST.filter((id) => MODULES[id].cat === sec).map((id) => {
          const m = MODULES[id], lv = x.mods[id] || 0, c = P.moduleCost(p.id, x, id), lock = c && P.moduleLock(p.id, x, id), ex = c ? P.matsPrice(c.mats) : 0;
          return `<div class="card"><div class="rowx"><span class="ic">${icon(m.icon)}</span><div class="grow"><b>${m.name}</b><small>${m.text}${m.max > 1 ? ' за уровень' : ''}</small></div>${pips(lv, m.max)}</div>${!c ? '<p class="sub good" style="margin-top:6px">Предел</p>' : lock ? `<p class="sub bad" style="margin-top:6px">${lock}</p>` : `<div class="rowx" style="margin-top:9px"><small class="grow">${matsLine(g, c.mats)}${ex ? `<br>докупка: ${num(ex)}` : ''}</small><button class="btn ${g.profile.gold >= c.gold + ex ? '' : 'no'}" data-a="mod:${id}">${num(c.gold + ex)}</button></div>`}</div>`; }).join('')}</div>`;
      }
      return chips + nav + h;
    }, act: (a, r, s) => {
      const x = g.squad[s.state.i], q = s.state;
      if (a === 'i') { q.i = +r[0]; q.kind = q.cal = null; } else if (a === 'sec') q.sec = r[0]; else if (a === 'kind') q.kind = r[0]; else if (a === 'cal') q.cal = +r[0];
      else if (a === 'mod') return P.upgrade(p.id, x, r[0]);
      else if (a === 'guns') { const k = q.kind || x.guns.kind, c = Math.min(q.cal || x.guns.cal, x.cls.maxCal); return P.setGuns(p.id, x, k, c); }
      else if (a === 'fig') return P.setFigure(p.id, x, r[0]);
      else if (a === 'ps' && x.sailColor !== r[0]) return P.paint(x, 'sail', r[0]); else if (a === 'ph' && x.hullColor !== r[0]) return P.paint(x, 'hull', r[0]);
    } };
  },

  tabYard(p) {
    const g = this.g, P = g.port;
    return { draw: (s) => {
      const sec = s.state.sec || 'buy', cur = withBroad(g.player.stats), nav = `<div class="seg"><button data-a="sec:buy" class="${sec === 'buy' ? 'on' : ''}">Купить</button><button data-a="sec:my" class="${sec === 'my' ? 'on' : ''}">Мои корабли: ${g.squad.length + g.profile.docked.length}</button></div>`;
      if (sec === 'my') return `${nav}<p class="sub" style="margin-bottom:8px">В эскадре до ${g.squadMax} кораблей: больше дают таланты «Адмиральский вымпел» и «Флагман». Док общий для всех верфей.</p><div class="list">${g.squad.map((x, i) => `<div class="card"><div class="rowx"><span class="silbox">${shipSil(x.cls)}</span><div class="grow"><b>«${esc(x.name)}»${x === g.player ? ' — флагман' : ''}</b><small>${x.cls.name}, класс ${x.cls.tier} · корпус ${Math.round((x.hull / x.stats.hull) * 100)}% · команда ${x.crew < x.stats.crewOpt ? `<span class="bad">${Math.round(x.crew)} из ${x.stats.crewOpt} нужных</span>` : Math.round(x.crew)} · груз ${x.cargoUsed}</small></div></div><div class="btns">${x === g.player ? '' : `<button class="btn alt" data-a="flag:${i}">Сделать флагманом</button>`}<button class="btn alt" data-a="dock:${i}">В док</button><button class="btn alt" data-a="sell:${i}">Продать за ${num(P.shipValue(x))}</button></div></div>`).join('')}${g.profile.docked.map((d, i) => `<div class="card rowx"><span class="silbox">${shipSil(SHIPS[d.cls])}</span><div class="grow"><b>«${esc(d.name)}» — в доке</b><small>${SHIPS[d.cls].name}, класс ${SHIPS[d.cls].tier} · команда ${d.crew}</small></div><button class="btn" data-a="out:${i}">Вывести</button></div>`).join('')}</div>`;
      const val = P.shipValue(g.player), sel = s.state.cls, stock = P.yardStock(p.id);
      return `${nav}<p class="sub" style="margin-bottom:8px">${p.yardAll ? 'Вольная верфь строит корабли всех держав.' : `Верфь строит корабли под флагом ${NATIONS[p.nation].gen}.`} Полоски сравнивают с вашим флагманом; его примут в зачёт за ${num(val)}.</p><div class="list">${stock.map((o) => {
        const c = o.cls, on = sel === c.id; let more = '';
        if (on) { const t = createShip(c.id, { guns: { kind: 'cannon', cal: CALIBER_LIST.filter((k) => k <= c.maxCal).slice(-2)[0] }, capFx: g.captainFxRaw }); more = `<p class="sub" style="margin-top:8px">${c.desc}${c.special ? ` <span class="au">${c.special}.</span>` : ''}</p>${statGrid(withBroad(t.stats), cur)}<div class="stats"><div class="stat">Пушек<b>${c.guns * 2}, до ${c.maxCal} ф.</b></div><div class="stat">Команда для хода<b>${t.stats.crewOpt}</b></div><div class="stat">Мачт<b>${c.masts}</b></div></div>${o.locked ? `<p class="bad" style="margin-top:10px">Такие корабли продают только друзьям короны: нужно отношение ${o.needRep} и выше.</p>` : `<div class="btns"><button class="btn ${g.profile.gold + val >= o.price ? '' : 'no'}" data-a="buy:trade">Обменять флагман: ${num(Math.max(0, o.price - val))}</button><button class="btn alt ${g.profile.gold >= o.price ? '' : 'no'}" data-a="buy:squad">В эскадру</button><button class="btn alt ${g.profile.gold >= o.price ? '' : 'no'}" data-a="buy:dock">В док</button></div>`}`; }
        return `<div class="card ${on ? 'sel' : ''}"><button class="rowx" style="width:100%;text-align:left" data-a="cls:${c.id}"><span class="silbox ${o.locked ? 'lk' : ''}">${shipSil(c)}${o.locked ? icon('lock') : ''}</span><span class="grow"><b>${c.name}</b><small>Класс ${c.tier} · ${RIG_NAMES[c.rig]} · ${c.guns * 2} ${plural(c.guns * 2, 'пушка', 'пушки', 'пушек')} · трюм ${c.cargo}</small></span><b class="au">${num(o.price)}</b></button>${more}</div>`; }).join('') || '<p class="lead">Стапели пусты.</p>'}</div>`;
    }, act: (a, r, s) => {
      const q = s.state;
      if (a === 'sec') q.sec = r[0]; else if (a === 'cls') { s.reveal = true; q.cls = q.cls === r[0] ? null : r[0]; }
      else if (a === 'buy') { const x = P.buyShip(p.id, q.cls, r[0]); if (x.ok) q.cls = null; return x; }
      else if (a === 'flag') { if (!g.takeHelm(+r[0], true)) return { ok: false, msg: 'Этот корабль не на ходу' }; const o = g.crew.captainOf(g.player); if (o) g.crew.assign(o.id, 'staff'); return { ok: true, msg: 'Флаг перенесён' }; }
      else if (a === 'dock') return P.toDock(g.squad[+r[0]]);
      else if (a === 'sell') { const x = g.squad[+r[0]]; if (g.squad.length < 2) return P.sellShip(x); this.dialog({ title: 'Продать корабль?', text: `«${esc(x.name)}» уйдёт за ${gold(P.shipValue(x))} ${coins(P.shipValue(x))} вместе с улучшениями. Команда перейдёт на другие корабли, кому хватит места.`, opts: [{ label: 'Продать', cls: 'btn red', fn: () => { this.say(P.sellShip(x)); } }, { label: 'Оставить' }] }); }
      else if (a === 'out') return P.fromDock(+r[0]);
    } };
  },

  tabTavern(p) {
    const g = this.g, P = g.port, C = g.crew, sv = servicesOf(p), pr = g.profile;
    return { draw: (s) => {
      const t = P.tavern(p.id), chips = this.shipChips(s), x = g.squad[s.state.i], cp = P.crewPrice(p.id), m = Math.max(0, Math.min(Math.floor(x.stats.crew - x.crew), t.crew, Math.floor(pr.gold / cp))), q = s.state;
      q.n = clamp(q.n ?? Math.min(m, Math.max(0, x.stats.crewOpt - Math.round(x.crew))), 0, m);
      const off = (o, i) => {
        const O = OFFICERS[o.role], tr = TRAITS[o.trait] || TRAITS.steady, mine = staffOfficer(pr, o.role), e = o.level * tr.k, better = mine && mine.level * (TRAITS[mine.trait] || TRAITS.steady).k >= e;
        return `<div class="card"><div class="rowx"><span class="ic">${icon(O.icon)}</span><div class="grow"><b>${esc(o.name)}, ${O.name.toLowerCase()}</b><small>${O.text(e)}</small></div>${pips(o.level, OFFICER_MAX)}</div><p class="sub" style="margin-top:6px">${tr.name}: ${tr.text.toLowerCase()}. Жалованье ${Math.round(OFFICER_WAGE[o.level] * tr.wage)} в сутки.${mine ? ` В штабе уже служит ${esc(mine.name)}${better ? ': он не слабее, этого можно поставить капитаном на другой корабль' : ', этот сильнее'}.` : ''}</p><div class="rowx" style="margin-top:8px"><span class="grow"></span><button class="btn ${pr.gold >= o.cost ? (better ? 'alt' : '') : 'no'}" data-a="off:${i}">Нанять: ${num(o.cost)}</button></div></div>`;
      };
      const fc = C.feastCost(), dc = C.drillCost(), dm = P.diceMax(), d = q.dice, stakes = [...new Set([50, 200, 1000, dm].filter((v) => v > 0 && v <= dm))];
      return `${chips}<div class="card"><div class="rowx"><span class="ic">${icon('crew')}</span><div class="grow"><b>Моряки на «${esc(x.name)}»: ${Math.round(x.crew)} из ${x.stats.crew}</b><small>Для парусов и пушек нужно ${x.stats.crewOpt}. На берегу ищут работу ${t.crew}, по ${cp} ${coins(cp)} · жалованье 0,3 в сутки на человека</small></div></div>${m > 0 ? `<div class="qty" style="margin-top:8px"><input type="range" min="0" max="${m}" value="${q.n}" aria-label="Сколько нанять"><div class="lb">${hireBtn(q.n, cp)}</div></div>` : `<p class="sub" style="margin-top:8px">${x.stats.crew - x.crew < 1 ? 'Кубрики полны' : t.crew ? 'Не хватает денег' : 'Все, кто мог, уже нанялись'}</p>`}<p class="sub" style="margin-top:6px">Новички разбавляют выучку. Сейчас в кубриках ${C.drillName()}.</p></div>
      <h3>Офицеры без места</h3><div class="list">${t.officers.map(off).join('') || '<p class="sub">Сегодня никого. Загляните через неделю.</p>'}</div>
      <h3>За соседним столом</h3><div class="list">
        <div class="card rowx"><span class="ic">${icon('mug')}</span><div class="grow"><b>Угостить команду</b><small>${t.feast ? 'Команда ещё не проспалась после прошлого раза' : `Настрой заметно вырастет. Сейчас команда ${C.moraleName()}`}</small></div><button class="btn ${t.feast || pr.gold < fc ? 'no' : ''}" data-a="feast">${num(fc)}</button></div>
        ${sv.drill ? `<div class="card rowx"><span class="ic">${icon('sabre')}</span><div class="grow"><b>Абордажная школа</b><small>${t.school ? 'Инструкторы заняты до следующей недели' : `Неделя муштры заметно поднимет выучку. Сейчас в кубриках ${C.drillName()}`}</small></div><button class="btn ${t.school || pr.gold < dc ? 'no' : ''}" data-a="drill">${num(dc)}</button></div>` : ''}
        ${t.map ? `<div class="card rowx"><span class="ic">${icon('map')}</span><div class="grow"><b>Карта с крестиком</b><small>Продавец божится, что копал сам. И не докопал</small></div><button class="btn ${pr.gold < t.map.cost ? 'no' : ''}" data-a="map">${num(t.map.cost)}</button></div>` : ''}
        <div class="card rowx"><span class="ic">${icon('eye')}</span><div class="grow"><b>Угостить старого лоцмана</b><small>${t.rumor ? 'Расскажет о дальних портах, бухтах и ценах' : 'Лоцман уже всё рассказал и спит'}</small></div><button class="btn ${t.rumor ? '' : 'no'}" data-a="rum">40</button></div>
      </div>
      ${sv.dice ? `<h3>Кости</h3><div class="card"><p class="sub">Две кости против двух. Больше сумма — забираете ставку, при равенстве выигрывает заведение. Игр за вечер: ${Math.max(0, 6 - t.dice)}.</p>${d ? `<div class="tell" style="margin:10px 0">${DIE[d.you[0]]}${DIE[d.you[1]]} ${d.you[0] + d.you[1]} против ${d.house[0] + d.house[1]} ${DIE[d.house[0]]}${DIE[d.house[1]]} — ${d.win ? `выигрыш +${num(d.gold)}` : `проигрыш −${num(-d.gold)}`}</div>` : ''}<div class="btns">${stakes.map((v) => `<button class="btn ${t.dice >= 6 ? 'no' : v === dm && stakes.length > 1 ? 'red' : ''}" data-a="dice:${v}">${v === dm && stakes.length > 1 ? 'Ва-банк: ' : ''}${num(v)}</button>`).join('') || '<p class="sub">Не на что играть.</p>'}</div></div>` : ''}`;
    }, input: (t, s, body) => { s.state.n = +t.value; $('.lb', body).innerHTML = hireBtn(s.state.n, P.crewPrice(p.id)); },
    act: (a, r, s) => {
      const x = g.squad[s.state.i], q = s.state;
      if (a === 'i') { q.i = +r[0]; q.n = null; } else if (a === 'hire') { const o = P.hireCrew(p.id, x, q.n); q.n = null; if (o.ok) o.msg = `Нанято: ${o.n}`; return o; }
      else if (a === 'off') return P.hireOfficer(p.id, +r[0]); else if (a === 'map') return P.buyMap(p.id); else if (a === 'rum') return P.rumor(p.id);
      else if (a === 'feast') return P.feast(p.id); else if (a === 'drill') return P.drillSchool(p.id);
      else if (a === 'dice') { const o = P.dice(p.id, +r[0]); if (!o.ok) return o; q.dice = o; this.audio.ui(o.win ? 'coin' : 'deny'); }
    } };
  },

  tabGov(p) {
    const g = this.g, P = g.port, sv = servicesOf(p), pr = g.profile;
    return { draw: () => {
      const list = g.quests.board(p.id), jobs = `<h3>${sv.governor ? 'Контракты' : 'Доска заказов'}: у вас ${pr.contracts.length} из ${MAX_CONTRACTS}</h3><div class="list">${list.map((q) => contractCard(g, q, `<button class="btn wide" style="margin-top:10px" data-a="take:${q.id}">Взять</button>`)).join('') || '<p class="lead">Всё разобрали. Новые появятся через несколько дней.</p>'}</div>`;
      if (!sv.governor) return `<p class="lead">Здесь нет ни губернатора, ни совета: только доска у причала, на которую вешают заказы.</p>${jobs}`;
      const gv = P.governor(p.id), v = gv.rep, crown = CROWNS.includes(p.nation), T = NATION_TRAITS[p.nation], until = (d) => `до дня ${d}`;
      const head = `<div class="card"><div class="rowx">${flag(p.nation)}<div class="grow"><b>${p.nation === 'pirates' ? 'Совет береговых капитанов' : crown ? `Губернатор, ${NATIONS[p.nation].name}` : 'Городской совет'}</b><small>${p.nation === 'pirates' ? (v >= 20 ? 'Вы здесь свой' : 'Свой — это с отношением 20') : `Ваше звание: ${gv.rank.name}${gv.rank.discount ? `, скидка ${Math.round(gv.rank.discount * 100)}%` : ''}${gv.next ? ` · до «${gv.next.name}» ещё ${Math.ceil(gv.next.rep - v)}` : ''}`}</small></div><span style="text-align:right"><b class="${v < 0 ? 'bad' : 'good'}">${v > 0 ? '+' : ''}${Math.round(v)}</b><small style="display:block">отношение</small></span></div><p class="sub" style="margin-top:8px">${T.lore} Пошлина с ваших продаж: ${gv.tariff > 0 ? `${dec(gv.tariff * 100)}%` : 'нет'}.</p>${gv.pardon > 0 ? `<div class="btns"><button class="btn ${pr.gold >= gv.pardon ? '' : 'no'}" data-a="pardon">Купить прощение: ${num(gv.pardon)}</button></div>` : ''}</div>`;
      const lic = gv.license ? `<div class="card rowx"><span class="ic">${icon('tag')}</span><div class="grow"><b>Торговая лицензия</b><small>${gv.license.active ? `Действует ${until(gv.license.until)}: пошлин с вас не берут` : `${LETTER_DAYS} дней без пошлин во всех портах ${NATIONS[p.nation].gen}`}</small></div><button class="btn ${gv.license.active ? 'alt' : ''} ${pr.gold >= gv.license.cost ? '' : 'no'}" data-a="lic">${gv.license.active ? 'Продлить' : 'Купить'}: ${num(gv.license.cost)}</button></div>` : '';
      const let_ = crown ? (gv.letters.length ? gv.letters.map((l) => `<div class="card rowx">${flag(l.foe)}<div class="grow"><b>Каперский патент: ${NATIONS[l.foe].name}</b><small>${l.active ? `Действует ${until(l.until)}. ` : ''}${l.locked ? `<span class="bad">${l.locked}</span>` : `Корабли и порты ${NATIONS[l.foe].gen} — законная добыча: ${NATIONS[p.nation].name} не осудит, а наградит`}</small></div>${l.locked ? '' : `<button class="btn ${l.active ? 'alt' : ''} ${pr.gold >= l.cost ? '' : 'no'}" data-a="let:${l.foe}">${l.active ? 'Продлить' : 'Купить'}: ${num(l.cost)}</button>`}</div>`).join('') : `<p class="sub">${NATIONS[p.nation].name} сейчас ни с кем не воюет: каперских патентов не выдают.</p>`) : '';
      return `${head}${crown ? `<h3>Бумаги</h3><div class="list">${lic}${let_}</div>` : ''}${jobs}`;
    }, act: (a, r) => {
      if (a === 'pardon') return P.pardon(p.nation); if (a === 'lic') return P.buyLicense(p.id); if (a === 'let') return P.buyLetter(p.id, r[0]);
      if (a === 'take') { const c = g.quests.board(p.id).find((q) => q.id === r[0]); return c && g.quests.accept(c); }
    } };
  },

  tabTown(p) {
    const g = this.g, P = g.port, C = g.crew, sv = servicesOf(p), pr = g.profile;
    return { draw: () => {
      let h = '';
      if (sv.bank) {
        const b = P.bank(p.id), room = b.depositMax - b.deposit, put = (n) => `<button class="btn ${pr.gold > 0 && room > 0 ? (n ? 'alt' : '') : 'no'}" data-a="dep:${n}">Положить ${n ? num(n) : 'всё'}</button>`, get = (n) => `<button class="btn alt ${b.deposit > 0 ? '' : 'no'}" data-a="wd:${n}">Снять ${n ? num(n) : 'всё'}</button>`;
        h += `<h3>Банк</h3><div class="card"><div class="rowx"><span class="ic">${icon('bank')}</span><div class="grow"><b>На счёте: ${num(b.deposit)}</b><small>${dec(b.rate * 100, 2)}% в сутки · не больше ${num(b.depositMax)} · вклад доступен в любом банке и не пропадёт при крушении</small></div></div><div class="btns">${put(1000)}${put(0)}${get(1000)}${get(0)}</div></div>
          <div class="card" style="margin-top:6px"><div class="rowx"><span class="ic">${icon('scroll')}</span><div class="grow"><b>${b.loan ? `Долг: ${num(b.loan.sum)}` : 'Заём'}</b><small>${b.loan ? (g.day > b.loan.due ? '<span class="bad">Срок вышел: долг растёт на 2% в сутки</span>' : `Вернуть до дня ${b.loan.due}, потом долг начнёт расти`) : `До ${num(b.loanMax)} на 30 дней, вернуть на пятую часть больше`}</small></div></div><div class="btns">${b.loan ? `<button class="btn ${pr.gold > 0 ? '' : 'no'}" data-a="repay">Вернуть ${num(Math.min(b.loan.sum, pr.gold))}</button>` : `<button class="btn alt" data-a="loan:${Math.round(b.loanMax / 2)}">Взять ${num(b.loanMax / 2)}</button><button class="btn" data-a="loan:${b.loanMax}">Взять ${num(b.loanMax)}</button>`}</div></div>`;
      }
      if (sv.arsenal) h += `<h3>Арсенал</h3><p class="sub" style="margin-bottom:8px">Порох и ядра для всей эскадры, навсегда.</p><div class="list">${P.techList(p.id).map((t) => `<div class="card rowx"><span class="ic">${icon(t.t.icon)}</span><div class="grow"><b>${t.t.name}</b><small>${t.t.text} за ступень</small>${pips(t.lv, t.t.max)}</div>${t.cost == null ? '<span class="good">предел</span>' : `<button class="btn ${pr.gold >= t.cost ? '' : 'no'}" data-a="tech:${t.id}">${num(t.cost)}</button>`}</div>`).join('')}</div>`;
      if (sv.academy) h += `<h3>Морская академия</h3><p class="sub" style="margin-bottom:8px">Офицера можно выучить на следующий ранг, не дожидаясь, пока он наберётся опыта сам.</p><div class="list">${pr.officers.map((o) => { const c = C.trainCost(o); return `<div class="card rowx"><span class="ic">${icon(OFFICERS[o.role].icon)}</span><div class="grow"><b>${esc(o.name)}</b><small>${OFFICERS[o.role].name}, ${o.level}-й ранг</small>${pips(o.level, OFFICER_MAX)}</div>${c == null ? '<span class="good">высший ранг</span>' : `<button class="btn ${pr.gold >= c ? '' : 'no'}" data-a="train:${o.id}">${num(c)}</button>`}</div>`; }).join('') || '<p class="sub">Учить некого: офицеров нанимают в тавернах.</p>'}</div>`;
      if (sv.exchange) h += `<h3>Биржа</h3><div class="card rowx"><span class="ic">${icon('book')}</span><div class="grow"><b>Сводка цен</b><small>Сегодняшние цены во всех известных вам портах. Журнал подскажет, где продать груз дороже</small></div><button class="btn ${pr.gold >= P.exchangeCost() ? '' : 'no'}" data-a="exch">${num(P.exchangeCost())}</button></div>`;
      if (sv.hospital) h += `<h3>Госпиталь</h3><div class="card rowx"><span class="ic">${icon('heart')}</span><div class="grow"><b>Раненых: ${pr.wounded || 0}</b><small>${pr.wounded ? 'Поставят на ноги за день, по три монеты за человека' : 'Лечить некого, и слава богу'}</small></div>${pr.wounded ? `<button class="btn ${pr.gold >= C.hospitalCost() ? '' : 'no'}" data-a="heal">${num(C.hospitalCost())}</button>` : ''}</div>`;
      if (sv.chapel) h += `<h3>Часовня</h3><div class="card rowx"><span class="ic">${icon('bell')}</span><div class="grow"><b>Благословить команду</b><small>${(pr.blessDay ?? -99) > g.day - 10 ? 'Благословение ещё в силе' : 'Настрой вырастет. Не чаще раза в десять дней'}</small></div><button class="btn ${(pr.blessDay ?? -99) > g.day - 10 || pr.gold < P.blessCost() ? 'no' : ''}" data-a="bless">${num(P.blessCost())}</button></div>`;
      if (sv.charts) h += `<h3>Лоции</h3><div class="card rowx"><span class="ic">${icon('map')}</span><div class="grow"><b>Монастырские карты</b><small>Три ближайшие неизвестные гавани и берега вокруг них</small></div><button class="btn ${pr.gold >= P.chartsCost() ? '' : 'no'}" data-a="charts">${num(P.chartsCost())}</button></div>`;
      return h;
    }, act: (a, r) => {
      if (a === 'dep') return P.deposit(p.id, +r[0] || pr.gold); if (a === 'wd') return P.withdraw(p.id, +r[0] || 1e9); if (a === 'loan') return P.takeLoan(p.id, +r[0]); if (a === 'repay') return P.repayLoan();
      if (a === 'tech') return P.buyTech(p.id, r[0]); if (a === 'train') return P.train(p.id, +r[0]); if (a === 'exch') return P.exchange(p.id);
      if (a === 'heal') return P.hospital(p.id); if (a === 'bless') return P.bless(p.id); if (a === 'charts') return P.buyCharts(p.id);
    } };
  },
};
