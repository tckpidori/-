// Абордаж и делёж добычи.
import { $, el, esc, num, plural, vibrate } from './dom.js';
import { icon, goodIcon } from './icons.js';
import { gold, shipSil } from './widgets.js';
import { GOODS } from '../data/goods.js';
import { RIG_NAMES } from '../data/ships.js';
import { STANCES } from '../sim/boarding.js';
import { clamp01 } from '../core/math.js';

export const fightScreens = {
  board(foe, defending = false) {
    const g = this.g; if (g.mode !== 'battle' || !foe || (foe.state !== 'ok' && foe.state !== 'surrendered')) return;
    const r = g.startBoarding(foe, defending); if (r.loot) return this.loot(r.loot);
    const b = r.fight, me = g.player; this.audio.ui('alarm');
    const side = (c) => `<div class="side ${c}"><div class="rw"><b></b><span class="n"></span></div><div class="ln"><small>команда</small><div class="bar cr" style="--c:#f4c04a"><u></u><i></i></div></div><div class="ln"><small>дух</small><div class="bar mo" style="--c:#5fc08a"><i></i></div></div></div>`;
    const node = el(`<div class="modal"><div class="dlg big brd"><h2>${defending ? 'Нас берут на абордаж!' : 'Абордаж!'}</h2><div class="vs">${side('me')}${side('fo')}</div><div class="tell"></div><div class="st3">${Object.values(STANCES).map((x) => `<button data-a="st:${x.id}">${icon(x.icon)}${x.name}<small>${x.text}</small></button>`).join('')}</div><div class="btns"><button class="btn alt" data-a="out">${defending ? 'Сбросить крючья и уйти' : 'Отступить'}</button></div></div></div>`);
    $('.me b', node).textContent = `«${me.name}»`; $('.fo b', node).textContent = foe.elite ? foe.captain : `«${foe.name}»`;
    let busy = false;
    const paint = () => { for (const [c, x] of [['.me', b.a], ['.fo', b.b]]) { const e = $(c, node); $('.n', e).textContent = Math.max(0, Math.round(x.crew)); $('.cr i', e).style.transform = $('.cr u', e).style.transform = `scaleX(${clamp01(x.crew / x.start)})`; $('.mo i', e).style.transform = `scaleX(${clamp01(x.morale / 100)})`; } };
    const finish = () => {
      busy = true; $('.tell', node).textContent = { win: 'Враг бросает оружие!', lose: 'Команда дрогнула и отступает…', retreat: 'Крючья сброшены, отходим' }[b.done];
      for (const x of node.querySelectorAll('.st3 button,.btns button')) x.disabled = true;
      setTimeout(() => { if (!this.stack.includes(s)) return; this.close(s); const f = g.finishBoarding(b); if (f.loot) { this.audio.ui('level'); this.loot(f.loot); } else if (f.lost) this.toast('Абордаж отбит: корпус повреждён', 'bad'); }, 1100);
    };
    const s = this.push({ node, modal: true, sticky: true, act: (a, r2) => {
      if (busy) return;
      if (a === 'out') { const l = b.retreat(); paint(); this.toast(`При отходе потеряно ${l}`, 'bad'); finish(); return; }
      const x = b.play(r2[0]); busy = true; this.audio.ui(r2[0] === 'shoot' ? 'volley' : 'steel'); vibrate(30); paint();
      const hurt = $(x.lossA > x.lossB ? '.me' : '.fo', node); hurt.classList.remove('hitf'); void hurt.offsetWidth; hurt.classList.add('hitf');
      $('.tell', node).textContent = `${STANCES[x.stance].name} против: ${STANCES[x.foe].name.toLowerCase()}. ${x.res > 0 ? 'Вы переиграли их!' : x.res < 0 ? 'Они угадали вас' : 'Стенка на стенку'} (−${x.lossA} / −${x.lossB})`;
      if (b.done) finish(); else setTimeout(() => { busy = false; $('.tell', node).textContent = b.tell; }, 1250);
    } });
    $('.tell', node).textContent = b.tell; paint();
  },
  loot(l) {
    const g = this.g, sh = l.ship, take = {}; let free = g.squadFree();
    const goods = Object.keys(l.cargo).filter((k) => l.cargo[k] > 0).sort((a, b) => GOODS[b].base - GOODS[a].base);
    for (const k of goods) { take[k] = Math.min(Math.floor(free), l.cargo[k]); free -= take[k]; }
    const full = g.squad.length >= g.squadMax, pv = g.prizeValue(sh), merchant = sh.nation !== 'pirates', taken = () => Object.values(take).reduce((a, b) => a + b, 0);
    const crewNeed = Math.min(sh.cls.crewMin, Math.max(3, Math.floor((g.player.crew + l.recruits) * 0.4)));
    const draw = () => `<h2>«${esc(sh.name)}» — ваш</h2><div class="in"><div class="cl"><div class="rowx"><span class="silbox">${shipSil(sh.cls)}</span><div class="grow"><b>${sh.cls.name}, класс ${sh.cls.tier}</b><small>${RIG_NAMES[sh.cls.rig]} · корпус ${Math.round((sh.hull / sh.stats.hull) * 100)}%</small></div></div><p style="margin:10px 0">Казна: ${gold(l.gold)}${l.recruits ? ` · к нам просятся ${l.recruits} ${plural(l.recruits, 'моряк', 'моряка', 'моряков')}` : ''}</p>${goods.length ? `<div class="list">${goods.map((k) => `<div class="card rowx"><span class="ic">${goodIcon(k)}</span><div class="grow"><b>${GOODS[k].name}</b><small>беру ${take[k]} из ${l.cargo[k]}</small></div><button class="btn alt" data-a="m:${k}" aria-label="Меньше">${icon('minus')}</button><button class="btn alt" data-a="p:${k}" aria-label="Больше">${icon('plus')}</button></div>`).join('')}</div><p class="sub" style="margin-top:6px">Свободно в трюме: ${Math.floor(g.squadFree()) - taken()}${full ? '' : `. Возьмёте корабль — в его трюм войдёт ещё ${sh.stats.cargo}`}</p>` : '<p class="sub">Трюм пуст.</p>'}</div><div class="cl"><h3>Что делать с кораблём?</h3><div class="btns" style="margin:0"><button class="btn ${full ? 'no' : ''}" data-a="f:squad">${full ? 'Эскадра полна' : `В эскадру (перейдут ${crewNeed} чел.)`}</button><button class="btn" data-a="f:prize">Продать приз: ${num(pv)}</button><button class="btn alt" data-a="f:sink">Затопить</button>${merchant ? '<button class="btn alt" data-a="f:free">Отпустить (+4)</button>' : ''}</div></div></div>`;
    const node = el('<div class="modal"><div class="dlg big two"></div></div>'), paint = () => { $('.dlg', node).innerHTML = draw(); };
    const s = this.push({ node, modal: true, sticky: true, act: (a, r) => {
      const k = r[0], room = Math.floor(g.squadFree()) - taken();
      if (a === 'm') take[k] = Math.max(0, take[k] - 5); else if (a === 'p') take[k] = Math.min(l.cargo[k], take[k] + Math.max(0, Math.min(5, room)));
      else if (a === 'f') { if (k === 'squad' && full) return this.toast(`В эскадре не больше ${g.squadMax} кораблей`, 'bad'); this.close(s); g.takeLoot(l, take, k); this.audio.ui('coin'); if (k === 'squad') this.toast(`«${sh.name}» идёт за вами`, 'good'); return; }
      paint();
    } });
    paint();
  },
};
