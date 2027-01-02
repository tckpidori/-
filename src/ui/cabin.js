// Каюта капитана: эскадра и трюм, команда и офицеры, таланты и реликвии, журнал, державы, справка.
import { esc, num, plural, coins } from './dom.js';
import { icon, goodIcon, AMMO_ICON } from './icons.js';
import { flag, bar, pips, gold, days, dec, mil, statGrid, withBroad, contractCard, shipSil } from './widgets.js';
import { NATIONS, CROWNS, NATION_TRAITS, rankFor, RANKS } from '../data/nations.js';
import { GOODS } from '../data/goods.js';
import { AMMO, AMMO_LIST, GUN_KINDS, RIG_NAMES } from '../data/ships.js';
import { MODULES, MODULE_CATS, FIGURES, ITEMS, TECH, TECH_LIST } from '../data/upgrades.js';
import { OFFICERS, OFFICER_MAX, TRAITS, PERKS, RELICS, xpForLevel, MAX_LEVEL } from '../data/captain.js';
import { STORY } from '../data/story.js';
import { MAX_CONTRACTS } from '../sim/quests.js';
import { MAX_OFFICERS } from '../sim/crew.js';
import { clamp, dist } from '../core/math.js';

const HELP = [
  ['Карта', 'Выберите порт, чужую эскадру или точку в море и нажмите «Курс». Время идёт, только пока флот в пути или лежит в дрейфе. Эскадра идёт со скоростью самого медленного корабля: против ветра медленно, в шторм ещё медленнее.'],
  ['Встречи', 'Красная точка на фишке значит, что при встрече на вас нападут. Пульсирующее кольцо — уже идут на перехват. От тихоходов можно уйти, быстрым лучше дать бой или откупиться. После перехвата флот сам ложится на прежний курс. Подойдя к купцу сами, можно поторговать, расспросить о новостях или ограбить. Слабому можно крикнуть «Сдавайтесь!»: чем вы сильнее, тем вернее он спустит флаг без боя.'],
  ['Команда', 'Каждые сутки команда ест и получает жалованье. Голод, долги и месяцы без берега роняют настрой: люди бегут в портах, а потом бунтуют. Поднимают его победы, ром, таверны, часовни и хорошие офицеры. Выучка растёт в походах и боях и ускоряет перезарядку.'],
  ['Офицеры', 'В штабе действует лучший по каждой специальности — на всю эскадру. Любого можно поставить капитаном другого корабля: там его умение работает вполсилы, зато корабль дерётся умнее.'],
  ['Ветер в бою', 'Быстрее всего идти, когда ветер дует в борт или в корму. Косые и латинские паруса терпимее к встречному ветру, прямые сильнее на попутном, галеры на вёслах почти не зависят от ветра.'],
  ['Бой', 'Пушки стоят по бортам, сектор подсвечен на воде. Удержание «Огня» сужает разброс, протяжка вносит поправку. Залп вдоль корпуса — в нос или корму — сильнее на треть. Чтобы уйти, оторвитесь от врага и нажмите «Уйти из боя». Шальное ядро по мирному кораблю или форту простят один раз, обстрел сочтут нападением.'],
  ['Эскадра в бою', 'Кнопка «Приказ» рядом с именами кораблей переключает: «В атаку» — бить вашу цель, «В строю» — идти за флагманом и только отстреливаться. Корабль с разбитым корпусом сам выходит из боя и держится в стороне. Нажмите на имя корабля, чтобы взять его штурвал.'],
  ['Снаряды', 'Ядра ломают корпус, двойные бьют в упор, книппели рвут паруса, картечь косит команду, брандскугели поджигают, бомбы рвутся и лучше всего ломают форты.'],
  ['Абордаж', 'Подойдите вплотную на малой скорости. Взятый корабль можно забрать в эскадру, продать призом, затопить или отпустить.'],
  ['Державы', 'Ниже −30 держава атакует вас и закрывает порты. Звание даёт скидки, лучшие корабли продают только своим. Каперский патент делает врагов короны законной добычей, лицензия отменяет пошлины. Форт врага короны можно штурмовать: подойдите к порту и выберите его на карте. Контрабанду ищет таможня и патрули: выручает потайной трюм.'],
  ['Клавиатура', 'На карте: пробел — пауза, 1–3 — скорость времени, W — дрейф, C — к эскадре, J — журнал. В бою: A и D — руль, W и S — паруса, пробел — огонь, 1–6 — снаряды, R — ремонт, Q — бочка, Tab — цель, E — действие, L — уйти из боя.'],
];

export const cabinScreens = {
  shipChips(s) {
    const g = this.g; s.state.i = clamp(s.state.i ?? g.squad.indexOf(g.player), 0, g.squad.length - 1);
    return g.squad.length > 1 ? `<div class="chips">${g.squad.map((q, k) => `<button data-a="i:${k}" class="${k === s.state.i ? 'on' : ''}">${q === g.player ? icon('helm') : ''}${esc(q.name)}</button>`).join('')}</div>` : '';
  },
  // Проложить курс к цели задания и закрыть экраны
  courseTo(m, s) {
    const g = this.g; if (!m) return { ok: false, msg: 'Точного места пока нет' };
    const t = m.token != null && g.map.token(m.token);
    const ok = m.port ? g.map.courseToPort(g.world.portById[m.port]) : t ? g.map.pursue(t) : g.map.setCourse(m.x, m.z, m.dig ? { kind: 'dig', x: m.x, z: m.z } : null);
    if (ok) { this.closeAllTo(s); if (this.chart) { this.chart.paused = false; this.chart.center(); } }
  },
  openCabin({ tab = 'ship' } = {}) {
    const g = this.g, p = g.profile, P = g.port, C = g.crew, sea = () => g.mode === 'map' && !g.docked, f = g.map.fleet;

    const ship = { id: 'ship', name: 'Эскадра', icon: 'ship', draw: (s) => {
      const chips = this.shipChips(s), x = g.squad[s.state.i], st = x.stats, cap = C.captainOf(x), all = g.squadCargo(), total = g.squad.reduce((a, q) => a + q.stats.cargo, 0), used = g.squad.reduce((a, q) => a + q.cargoUsed, 0), hid = g.hiddenCap();
      const extra = [['Дальность огня', `${Math.round(st.range)} м`], ['Перезарядка', `${dec(st.reload)} с`], ['Пушек на борт', st.guns + (st.chasers ? ` + ${st.chasers} погонных` : '')], ['Ход на карте', `до ${dec(st.vmax * st.cruise)} уз`], ['Сила абордажа', `×${dec(st.board, 2)}`], ['Нужно людей', `${st.crewOpt} чел.`]];
      const mods = MODULE_CATS.map(([c]) => Object.keys(x.mods).filter((m) => x.mods[m] && MODULES[m] && MODULES[m].cat === c)).flat();
      return `${chips}<div class="card"><div class="rowx"><span class="silbox">${shipSil(x.cls)}</span><div class="grow"><h3 style="margin:0">«${esc(x.name)}»</h3><small>${x.cls.name}, класс ${x.cls.tier} · ${RIG_NAMES[x.cls.rig]} · ${GUN_KINDS[x.guns.kind].name.toLowerCase()} ${x.guns.cal} ф.</small></div>${x !== g.player ? `<button class="btn alt" data-a="helm:${s.state.i}">${icon('helm')}Флагман</button>` : ''}</div>
      <p class="sub" style="margin-top:6px">${x === g.player ? 'Флагман: командуете лично, здесь работает весь штаб.' : cap ? `Капитан: ${esc(cap.name)}, ${OFFICERS[cap.role].name.toLowerCase()} ${cap.level}-го ранга.` : 'Без капитана: идёт за флагманом и дерётся как умеет. Капитана можно назначить во вкладке «Команда».'}${x.cls.special ? ` ${x.cls.special}.` : ''}</p>
      <div class="stats"><div class="stat">Корпус цел на<b>${Math.round((x.hull / st.hull) * 100)}%</b>${bar(x.hull / st.hull, '#5fc08a')}</div><div class="stat">Паруса целы на<b>${Math.round((x.sails / st.sails) * 100)}%</b>${bar(x.sails / st.sails, '#f7eeda')}</div><div class="stat">Людей<b>${Math.round(x.crew)} из ${st.crew}</b>${bar(x.crew / st.crew, '#f4c04a')}</div></div><h3 style="font-size:18px;margin:14px 0 0">Характеристики</h3>${statGrid(withBroad(st))}
      <div class="stats">${extra.map(([a, b]) => `<div class="stat">${a}<b>${b}</b></div>`).join('')}</div>
      ${mods.length || x.figure ? `<h3 style="font-size:18px;margin:14px 0 2px">Улучшения</h3><div class="stats" style="margin-top:4px">${mods.map((m) => `<div class="stat">${MODULES[m].name}<b style="padding-top:6px">${pips(x.mods[m], MODULES[m].max)}</b></div>`).join('')}${x.figure ? `<div class="stat">Носовая фигура<b>${FIGURES[x.figure].name}</b></div>` : ''}</div>` : '<p class="sub" style="margin-top:10px">Улучшений нет. Их ставят в мастерских портов.</p>'}</div>
      <h3>Трюм${g.squad.length > 1 ? ' эскадры' : ''}: ${used} из ${total}</h3>${bar(used / total, '#67b6dd')}${hid ? `<p class="sub" style="margin-top:6px">Потайные трюмы прячут от досмотра ${hid} ${plural(hid, 'ящик', 'ящика', 'ящиков')} контрабанды.</p>` : ''}
      <div class="list" style="margin-top:8px">${Object.keys(all).sort((a, b) => GOODS[b].base - GOODS[a].base).map((k) => { const sl = Math.min(all[k], g.sealedCount(k)), c = p.costs[k]; return `<div class="card rowx"><span class="ic">${goodIcon(k)}</span><div class="grow"><b>${GOODS[k].name}</b><small>${all[k]} шт.${sl ? `, из них ${sl} по контракту` : ''}${c && all[k] > sl ? ` · куплено по ${Math.round(c)}` : ''}</small></div>${all[k] > sl ? `<button class="btn alt" data-a="dump:${k}">За борт 10</button>` : ''}</div>`; }).join('') || '<p class="lead">Пусто. Самое время что-нибудь купить или отобрать.</p>'}</div>
      <h3>Припасы</h3><div class="stats">${Object.values(ITEMS).map((i) => `<div class="stat">${i.name}<b>${p.items[i.id] || 0} / ${i.max}</b></div>`).join('')}${AMMO_LIST.slice(1).map((a) => `<div class="stat">${AMMO[a].name}<b>${p.ammo[a] || 0}</b></div>`).join('')}<div class="stat">Погреб<b>по ${g.ammoCap()}</b></div></div>
      ${p.docked.length ? `<p class="sub" style="margin-top:12px">В доке ждёт кораблей: ${p.docked.length}. Вывести их можно на любой верфи.</p>` : ''}`;
    }, act: (a, r, s) => {
      if (a === 'i') s.state.i = +r[0]; else if (a === 'dump') { const n = g.dumpCargo(r[0], 10); if (!n) return; if (!g.cargoCount(r[0])) delete p.costs[r[0]]; return { ok: true, msg: `За борт: ${GOODS[r[0]].name.toLowerCase()}, ${n}` }; }
      else if (a === 'helm') { if (!g.takeHelm(+r[0], true)) return { ok: false, msg: 'Этот корабль не на ходу' }; const o = C.captainOf(g.player); if (o) C.assign(o.id, 'staff'); return { ok: true, msg: o ? `Флаг перенесён. ${o.name} возвращается в штаб` : 'Флаг перенесён' }; }
    } };

    const crew = { id: 'crew', name: 'Команда', icon: 'crew', draw: (s) => {
      const fd = C.foodDays(), rum = C.rumNeed(), rumHave = g.cargoCount('rum') - g.sealedCount('rum'), sel = s.state.off, mt = C.moraleTarget();
      const why = [p.unpaid ? 'жалованье не выплачено' : '', fd < 1 ? 'команда голодает' : '', (p.atSea || 0) > 25 ? 'слишком долго без берега' : ''].filter(Boolean); // раненые настрой не роняют, про них сказано в шапке
      const staff = p.officers.filter((o) => o.post === 'staff'), caps = p.officers.filter((o) => o.post !== 'staff');
      const card = (o) => {
        const O = OFFICERS[o.role], tr = TRAITS[o.trait] || TRAITS.steady, on = sel === o.id, at = g.squad.find((q) => q.uid === o.post), act = C.active(o), need = C.xpNeed(o);
        return `<div class="card ${on ? 'sel' : ''}"><button class="rowx" style="width:100%;text-align:left" data-a="off:${o.id}"><span class="ic" style="${act ? '' : 'opacity:.5'}">${icon(O.icon)}</span><span class="grow"><b>${esc(o.name)}</b><small>${O.name}${at ? ` · капитан «${esc(at.name)}»` : act ? ' · штаб' : ' · в запасе'} · ${tr.name.toLowerCase()}</small></span>${pips(o.level, OFFICER_MAX)}</button>
          <p class="sub" style="margin-top:6px">${act ? C.text(o) : 'В штабе служит специалист сильнее, этот ждёт своего часа. Поставьте его капитаном на другой корабль.'}${at ? ' Действует только на своём корабле.' : ''}</p>
          ${on ? `<p class="sub" style="margin-top:4px">${tr.text}. Жалованье ${C.wage(o)} в сутки${need ? ` · опыт ${Math.floor(o.xp)} из ${need}` : ' · высший ранг'}</p>${need ? bar(o.xp / need, '#f4c04a') : ''}<div class="btns">${o.post !== 'staff' ? `<button class="btn" data-a="post:${o.id}:staff">${icon('star')}В штаб</button>` : ''}${g.squad.filter((q) => q !== g.player && q.uid !== o.post).map((q) => `<button class="btn alt" data-a="post:${o.id}:${q.uid}">${icon('helm')}Капитаном на «${esc(q.name)}»</button>`).join('')}<button class="btn alt" data-a="fire:${o.id}">Уволить</button></div>` : ''}</div>`;
      };
      return `<div class="card"><div class="rowx"><span class="ic">${icon('crew')}</span><div class="grow"><b>Людей на флоте: ${C.men}</b><small>Свободных мест ${C.berths}${p.wounded ? ` · раненых ${p.wounded}` : ''} · в море ${p.atSea || 0} ${days(p.atSea || 0)}</small></div></div>
        <div class="stats"><div class="stat">Настрой<b class="${p.morale < 35 ? 'bad' : p.morale >= 80 ? 'good' : ''}">${C.moraleName()}</b>${bar(p.morale / 100, p.morale < 35 ? '#e9573a' : '#5fc08a', mt / 100).replace('class="bar"', 'class="bar aim"')}</div><div class="stat">Выучка<b>${C.drillName()}</b>${bar(p.drill / 100, '#67b6dd')}</div><div class="stat">Провизия<b class="${fd < 3 ? 'bad' : ''}">${fd >= 99 ? '—' : `на ${Math.floor(fd)} ${days(Math.floor(fd))}`}</b>${bar(p.food / Math.max(1, C.foodCap()), '#f4c04a')}</div></div>
        <div class="stats"><div class="stat">Жалованье в сутки<b>${num(C.wages())}</b></div><div class="stat">Едят в сутки<b>${dec(C.foodPerDay())}</b></div><div class="stat">Перезарядка<b title="За выучку команды">−${dec(p.drill * 0.1)}%</b></div></div>
        ${why.length ? `<p class="bad" style="margin-top:8px">Настрой падает: ${why.join(', ')}.</p>` : `<p class="sub" style="margin-top:8px">${p.morale >= 80 ? 'Команда рвётся в бой: быстрее заряжает и злее дерётся на абордаже.' : p.morale < 35 ? 'Команда ропщет: в портах люди бегут, паруса и пушки работают хуже.' : `Светлая метка на полоске показывает, к чему настрой стремится сам${Math.abs(mt - p.morale) < 3 ? '' : mt > p.morale ? ': он понемногу растёт' : ': он понемногу остывает'}.`}</p>`}
        <div class="btns"><button class="btn ${rumHave >= rum ? '' : 'no'}" data-a="rum">${icon('mug')}Двойная чарка: рома ${rum}</button>${g.squad.length > 1 ? `<button class="btn alt" data-a="bal">${icon('swap')}Развести людей по кораблям</button>` : ''}</div></div>
      ${g.squad.length > 1 ? `<div class="list" style="margin-top:6px">${g.squad.map((x, i) => `<div class="card rowx"><div class="grow"><b>«${esc(x.name)}»${x === g.player ? ' — флагман' : ''}</b><small class="${x.crew < x.stats.crewOpt ? 'bad' : ''}">${Math.round(x.crew)} из ${x.stats.crew}, нужно ${x.stats.crewOpt}</small>${bar(x.crew / x.stats.crew, '#f4c04a')}</div>${x === g.player ? '' : `<button class="btn alt" data-a="mv:${i}:-5" aria-label="Пять человек на флагман">−5</button><button class="btn alt" data-a="mv:${i}:5" aria-label="Пять человек с флагмана">+5</button>`}</div>`).join('')}</div>` : ''}
      <h3>Офицеры: ${p.officers.length} из ${MAX_OFFICERS}</h3>${p.officers.length ? `<p class="sub" style="margin-bottom:8px">В штабе действует лучший по каждой специальности. Нажмите на офицера, чтобы сменить ему должность.</p>` : ''}
      <div class="list">${staff.map(card).join('')}${caps.map(card).join('') || ''}${p.officers.length ? '' : '<p class="lead">Пока ни одного. Офицеров нанимают в тавернах: они ускоряют перезарядку, лечат, чинят, торгуются и держат команду в узде.</p>'}</div>`;
    }, act: (a, r, s) => {
      if (a === 'off') { s.state.off = s.state.off === +r[0] ? null : +r[0]; s.reveal = true; }
      else if (a === 'rum') return C.issueRum();
      else if (a === 'bal') { C.balance(); return { ok: true, msg: 'Людей развели по кораблям' }; }
      else if (a === 'mv') { const x = g.squad[+r[0]], n = +r[1]; return n > 0 ? P.moveCrew(g.player, x, n) : P.moveCrew(x, g.player, -n); }
      else if (a === 'post') return C.assign(+r[0], r[1] === 'staff' ? 'staff' : r[1]);
      else if (a === 'fire') { const o = C.officer(+r[0]); if (o) this.dialog({ title: 'Уволить офицера?', text: `${esc(o.name)}, ${OFFICERS[o.role].name.toLowerCase()} ${o.level}-го ранга, сойдёт на берег в ближайшем порту. Обратно не вернётся.`, opts: [{ label: 'Уволить', cls: 'btn red', fn: () => { this.say(C.dismiss(o.id)); s.state.off = null; } }, { label: 'Оставить' }] }); }
    } };

    const cap = { id: 'cap', name: 'Капитан', icon: 'star', draw: () => {
      const need = xpForLevel(p.level), top = p.level >= MAX_LEVEL, tr = NATION_TRAITS[p.nation], tech = TECH_LIST.filter((t) => p.tech[t]);
      const st = [['Потоплено', p.stats.sunk], ['Захвачено', p.stats.captured], ['Контрактов', p.stats.contracts], ['Кладов', p.stats.treasure], ['Торговая прибыль', p.stats.profit], ['Дней в пути', p.stats.days || 0], ['Выплачено жалованья', p.stats.wages || 0], ['Портов взято', p.stats.ports || 0], ['Контрабанды сбыто', p.stats.smuggled || 0], ['Крушений', p.stats.defeats]];
      return `<div class="card"><div class="rowx">${flag(p.nation)}<div class="grow"><h3 style="margin:0">${esc(p.name)}</h3><small>Уровень ${p.level}${top ? ', выше некуда' : ` · ${num(p.xp)} из ${num(need)} опыта`}</small></div>${p.points ? `<b class="au">${p.points} ${plural(p.points, 'талант', 'таланта', 'талантов')}</b>` : ''}</div>${bar(top ? 1 : p.xp / need, '#f4c04a')}<p class="sub" style="margin-top:8px">${NATIONS[p.nation].name}, «${tr.title.toLowerCase()}». ${tr.perk}. В эскадре до ${g.squadMax} кораблей.</p></div>
      <h3>Таланты</h3><div class="perk">${Object.values(PERKS).map((b) => `<div class="col"><h3>${b.name}</h3>${b.list.map((x) => `<button data-a="perk:${x.id}" class="${p.perks.includes(x.id) ? 'have' : g.canTakePerk(x.id) ? 'can' : ''}"><b>${x.name}</b>${x.text}</button>`).join('')}</div>`).join('')}</div>
      <h3>Реликвии</h3><p class="lead">Носить можно две. Их находят в кладах и снимают с легендарных капитанов.</p><div class="list">${p.relics.map((r) => `<button class="card rowx ${p.relicsOn.includes(r) ? 'sel' : ''}" data-a="relic:${r}"><span class="ic">${icon('chest')}</span><span class="grow"><b>${RELICS[r].name}</b><small>${RELICS[r].text}</small></span><small>${p.relicsOn.includes(r) ? 'Надета' : 'Надеть'}</small></button>`).join('') || '<p class="sub">Пока ни одной.</p>'}</div>
      ${tech.length ? `<h3>Порох и ядра</h3><div class="stats">${tech.map((t) => `<div class="stat">${TECH[t].name}<b style="padding-top:6px">${pips(p.tech[t], TECH[t].max)}</b></div>`).join('')}</div>` : ''}
      <h3>Послужной список</h3><div class="stats">${st.map(([a, b]) => `<div class="stat">${a}<b>${num(b)}</b></div>`).join('')}</div>`;
    }, act: (a, r) => { if (a === 'perk') { if (g.takePerk(r[0])) { this.audio.ui('level'); return { ok: true, msg: 'Талант изучен' }; } return { ok: false, msg: p.perks.includes(r[0]) ? 'Уже изучен' : p.points ? 'Сначала предыдущая ступень' : 'Нужен новый уровень' }; } if (a === 'relic') g.toggleRelic(r[0]); } };

    const journal = { id: 'journal', name: 'Журнал', icon: 'scroll', draw: () => {
      const st = g.quests.story, list = p.contracts, cargo = Object.keys(g.squadCargo()).filter((k) => g.cargoCount(k) > g.sealedCount(k)), news = g.eco.news.slice(0, 5);
      const track = (id) => `<button class="btn ${p.tracked === id ? 'alt' : ''}" data-a="tr:${id}">${p.tracked === id ? 'Отслеживается' : 'Отслеживать'}</button>${sea() && g.quests.marker(id) ? `<button class="btn alt" data-a="go:${id}">${icon('helm')}Курс</button>` : ''}`;
      return `<div class="card ${p.tracked === 'story' ? 'sel' : ''}"><h3 style="margin:0 0 4px">${st.title}</h3><p>${st.text}</p>${st.end ? '' : `<p class="au" style="margin-top:8px"><b>${st.goal}</b></p><div class="btns">${track('story')}</div>`}</div>
      <h3>Контракты: ${list.length} из ${MAX_CONTRACTS}</h3><div class="list">${list.map((q) => contractCard(g, q, `<div class="btns">${track(q.id)}<button class="btn alt" data-a="drop:${q.id}">Отказаться</button></div>`, p.tracked === q.id)).join('') || '<p class="lead">Ни одного. Загляните к губернатору или на доску заказов в любом порту.</p>'}</div>
      ${p.maps.length ? `<h3>Карты кладов</h3><div class="list">${p.maps.map((m, i) => `<div class="card rowx"><span class="ic">${icon('spade')}</span><div class="grow"><b>Остров под крестиком</b><small>${mil(dist(m.x, m.z, f.x, f.z))} отсюда</small></div>${sea() ? `<button class="btn alt" data-a="dig:${i}">${icon('helm')}Курс</button>` : ''}</div>`).join('')}</div>` : ''}
      ${cargo.length ? `<h3>Где продать груз</h3><div class="list">${cargo.map((k) => { const b = g.eco.bestKnownSale(k, g.docked ? g.docked.id : null), c = p.costs[k]; return `<div class="card rowx"><span class="ic">${goodIcon(k)}</span><div class="grow"><b>${GOODS[k].name}, ${g.cargoCount(k) - g.sealedCount(k)}</b><small>${b ? `${b.port.name}: ${b.price}${c ? ` (${b.price >= c ? '+' : '−'}${Math.abs(Math.round(b.price - c))} за штуку)` : ''}${g.day > b.day ? ` · цена ${g.day - b.day} ${days(g.day - b.day)} назад` : ''}` : 'Покупатели пока неизвестны'}</small></div></div>`; }).join('')}</div><p class="sub" style="margin-top:6px">Цены записываются при заходе в порт. Свежие сводки продают биржа и лоцманы в тавернах.</p>` : ''}
      ${news.length ? `<h3>Вести с рынков</h3><div class="list">${news.map((x) => `<p class="sub">${esc(x.text)}</p>`).join('')}</div>` : ''}
      <h3>Путь капитана</h3><div class="list">${STORY.slice(0, p.story + 1).reverse().slice(0, 12).map((x, i) => `<div class="rowx" style="color:${i ? 'var(--dim)' : 'inherit'}">${icon(i ? 'check' : 'flag')}<span>${x.title}</span></div>`).join('')}</div>`;
    }, act: (a, r, s) => {
      if (a === 'tr') p.tracked = r[0]; else if (a === 'drop') { const q = p.contracts.find((c) => c.id === r[0]); if (q) this.dialog({ title: 'Расторгнуть контракт?', text: `«${esc(q.title)}». ${NATIONS[q.nation].name} запомнит отказ (−3)${q.sealed ? ', а опечатанный груз придётся вернуть' : ''}.`, opts: [{ label: 'Расторгнуть', cls: 'btn red', fn: () => g.quests.abandon(q.id) }, { label: 'Оставить' }] }); }
      else if (a === 'go') { p.tracked = r[0]; return this.courseTo(g.quests.marker(r[0]), s); }
      else if (a === 'dig') { const m = p.maps[+r[0]]; return this.courseTo(m && { x: m.x, z: m.z, dig: true }, s); }
    } };

    const rep = { id: 'rep', name: 'Державы', icon: 'flag', draw: () => {
      const row = (n) => {
        const v = p.rep[n] ?? 0, T = NATION_TRAITS[n], crown = CROWNS.includes(n), r = n === 'pirates' ? { name: v >= 20 ? 'Свой человек' : v < -30 ? 'Добыча' : 'Чужак' } : rankFor(v), next = crown && RANKS.find((q) => q.rep > v);
        const ports = g.world.ports.filter((q) => q.nation === n && !q.hidden).length, wars = crown ? CROWNS.filter((c) => c !== n && g.atWar(c, n)) : [];
        const tags = [n === p.nation ? '<span class="au">ваш флаг</span>' : '', g.nationHostile(n) ? '<span class="bad">нападает при встрече</span>' : '', crown && n !== p.nation && g.atWar(p.nation, n) ? '<span class="bad">воюет с вашей короной</span>' : '', g.hasLetter(n) ? `<span class="good">патент против неё до дня ${p.letters[n] + 1}</span>` : '', g.hasLicense(n) ? `<span class="good">лицензия до дня ${p.license[n] + 1}</span>` : ''].filter(Boolean);
        return `<div class="card"><div class="rowx">${flag(n)}<div class="grow"><b>${NATIONS[n].name}</b><small>${r.name}${next ? ` · до звания «${next.name}» ${Math.ceil(next.rep - v)}` : ''}${r.discount ? ` · скидка ${Math.round(r.discount * 100)}%` : ''}</small></div><b class="${v < 0 ? 'bad' : 'good'}">${v > 0 ? '+' : ''}${Math.round(v)}</b></div><div class="repb"><i style="${v < 0 ? `right:50%;width:${-v / 2}%;background:var(--red)` : `left:50%;width:${v / 2}%;background:var(--green)`}"></i></div>
          <p class="sub" style="margin-top:7px">${tags.length ? `${tags.join(' · ')}<br>` : ''}${T.lore}${n === p.nation && T.perk ? ` <span class="au">${T.perk}.</span>` : ''}<br>Портов: ${ports}${crown || n === 'traders' ? ` · пошлина ${Math.round(T.tariff * 100)}%` : ''}${crown ? ` · таможня ${T.customs >= 1.3 ? 'строгая' : T.customs >= 0.9 ? 'обычная' : 'сквозь пальцы'}` : ''}${wars.length ? ` · воюет: ${wars.map((c) => NATIONS[c].name).join(', ')}` : ''}</p></div>`;
      };
      return `<p class="lead">Ниже −30 держава нападает на вас и закрывает порты. Звание даёт скидки на верфях и в мастерских, снижает пошлины и открывает лучшие корабли.</p><div class="list">${[...CROWNS, 'pirates', 'traders'].map(row).join('')}</div>
      <h3>Войны</h3><div class="list">${p.wars.map((w) => { const [a, b] = w.split('|'); return `<div class="card rowx">${flag(a)}<b class="grow" style="text-align:center">${NATIONS[a].name} против ${NATIONS[b].gen}</b>${flag(b)}</div>`; }).join('') || '<p class="sub">На архипелаге редкий мир. Надолго ли?</p>'}</div>
      <p class="sub" style="margin-top:8px">Потопив врага одной короны, вы понравитесь её противнику. Воюющие державы шлют эскадры на чужие порты, а губернаторы выдают каперские патенты и заказы на осаду фортов.</p>`;
    } };

    const sys = { id: 'sys', name: 'Ещё', icon: 'gear', draw: () => `<div class="list"><button class="btn alt wide" data-a="set">${icon('gear')}Настройки и сохранение</button></div><h3>Как играть</h3><div class="card">${HELP.map(([a, b]) => `<p><b>${a}.</b> ${b}</p>`).join('')}</div>`, act: (a) => { if (a === 'set') this.settings(); } };

    return this.sheet({ title: 'Каюта', sub: () => `День ${g.day} · ${esc(p.name)}`, tabs: [ship, crew, cap, journal, rep, sys], tab });
  },
};
