// Экраны: каркас (стопка экранов, диалоги, всплывающие строки), титул, настройки и всё, что случается в море.
// Каюта, порт и абордаж живут в соседних файлах и подмешиваются в класс.
import { $, el, esc, num, plural, coins, vibrate } from './dom.js';
import { icon } from './icons.js';
import { flag, gold, goodsLine, days, shipSil } from './widgets.js';
import { SHIPS } from '../data/ships.js';
import { NATIONS, CROWNS, NATION_TRAITS } from '../data/nations.js';
import { SEA_EVENTS } from '../data/story.js';
import { TUTORIAL_TEXT } from '../sim/quests.js';
import { DIFFICULTIES } from '../sim/game.js';
import { cabinScreens } from './cabin.js';
import { portScreens } from './port.js';
import { fightScreens } from './fight.js';

export class UI {
  constructor({ game, view, overlay, audio, root, toasts, art }) {
    Object.assign(this, { game, view, overlay, audio, root, toasts, art }); this.stack = []; this.lastToast = {}; this.q = [];
    this.veilEl = $('#veil'); this.veilKey = ''; this.tutEl = $('#tut'); this.tutKey = '';
    root.addEventListener('click', (e) => { const b = e.target.closest('[data-a]'); if (!b || b.disabled) return; const top = this.stack[this.stack.length - 1]; const scr = b.closest('[data-scr]'); if (!top || !scr || scr !== top.node) return; this.audio.unlock(); this.audio.ui('click'); const [a, ...r] = b.dataset.a.split(':'); if (a === 'close') this.close(top); else top.act && top.act(a, r, b); });
    root.addEventListener('input', (e) => { const top = this.stack[this.stack.length - 1]; if (top && top.input) top.input(e.target); });
    this.tutEl.addEventListener('click', (e) => { if (e.target.closest('button')) { this.audio.ui('click'); this.game.quests.skipTutorial(); } });
    this.#wire();
  }
  get g() { return this.game; }
  #wire() {
    const g = this.game, on = (t, f) => g.on(t, f);
    on('toast', (s, k) => this.toast(s, k));
    on('port', (p, customs) => this.openPort(p, customs));
    on('portBlocked', (p, st) => this.portBlocked(p, st));
    on('encounter', (h) => { this.audio.ui(g.map.stance(h.token) === 'foe' ? 'alarm' : 'click'); this.encounter(h); });
    on('battleStart', (b) => { this.closeAll(); if (b.kind !== 'sandbox') this.audio.ui('alarm'); });
    on('battleWon', (b) => { this.toast(b.kind === 'siege' ? 'Форт подавлен, гарнизон разбит. Завершайте бой и решайте судьбу порта' : b.prizes ? 'Победа! Подойдите к сдавшемуся кораблю и заберите добычу' : 'Победа! Трофеи подберут шлюпки, можно завершать бой', 'good'); this.audio.ui('level'); });
    on('battleEnd', (sum, b) => { this.closeAll(); this.q = this.q.filter((f) => !f.battle); this.queue(() => this.battleSummary(sum, b)); });
    on('defeat', (d) => { this.closeAll(); this.dialog({ title: 'Крушение', text: `${esc(d.text)} Вы очнулись у причала: ${d.port.name}. Потеряны груз и ${num(d.gold)} ${coins(d.gold)}, команда пала духом.${d.lostShips && d.lostShips.length ? `<p class="bad" style="margin-top:8px">На дне ${d.lostShips.length > 1 ? 'остались' : 'остался'} ${esc(d.lostShips.map((n) => `«${n}»`).join(', '))}. С вами только «${esc(d.ship)}».</p>` : ''}`, opts: [{ label: 'Снова в море', cls: 'btn' }] }); });
    on('mutiny', (m) => this.queue(() => this.dialog({ title: 'Бунт на борту', text: `<p>${m.gold || m.men ? 'Команда взбунтовалась. Зачинщики ушли на шлюпках и прихватили часть казны.' : 'Команда взбунтовалась, но делить оказалось нечего: казна пуста, а уходить на шлюпках уже некому.'}</p><p>Потеряно: ${gold(m.gold)} ${coins(m.gold)}, людей: ${m.men}.${m.mate ? ` Старший помощник ${esc(m.mate)} удержал остальных.` : ' Старший помощник мог бы удержать людей, но его у вас нет.'}</p><p class="sub" style="margin-top:8px">Настрой падает от голода, невыплаченного жалованья и долгих переходов. Поднимают его победы, ром, таверны и часовни.</p>`, opts: [{ label: 'Навести порядок', cls: 'btn' }] })));
    on('levelUp', (l) => { this.toast(`Уровень ${l}: новый талант в каюте`, 'good'); this.audio.ui('level'); });
    on('relic', (r) => this.queue(() => this.dialog({ title: 'Реликвия', text: `<b class="au">${r.name}</b><br>${r.text}`, opts: [{ label: 'Забрать', cls: 'btn' }] })));
    on('story', (d, n) => this.queue(() => this.dialog({ title: d.id === 'tut' ? 'Команда готова' : `Готово: ${d.title}`, text: `${d.gold ? `<p>Награда: ${gold(d.gold)} ${coins(d.gold)}, ${d.xp} опыта.</p>` : ''}<p class="lead" style="margin:12px 0 4px"><b class="au">${n.title}</b></p><p>${n.text}</p>${n.end ? '' : `<p style="margin-top:8px"><b>${n.goal}</b></p>`}`, opts: [{ label: 'Вперёд', cls: 'btn' }] })));
    on('quest', (w, q) => { const m = { accept: ['Контракт принят', ''], done: [`${q.title}: выполнено, +${num(q.reward)}`, 'good'], fail: [`${q.title}: провал. ${q.why || ''}`, 'bad'], abandon: ['Контракт расторгнут', 'bad'], progress: [q.type === 'hunt' ? `${q.title}: ${q.done} из ${q.n}` : q.type === 'survey' ? `Веха отмечена: ${q.pts.filter((a) => a.ok).length} из ${q.pts.length}` : q.title, 'good'] }[w]; if (!m) return; this.toast(m[0], m[1]); if (w === 'done') this.audio.ui('coin'); });
    on('elite', (e) => { this.toast(`${e.captain} вышел в море. Он отмечен на карте`, 'bad'); this.audio.ui('alarm'); });
    on('spotted', (t) => { const d = g.map.describe(t); this.toast(`${d.title}: идут на перехват, ${d.power}`, 'bad', 'spot' + t.id); this.audio.ui('alarm'); vibrate([40, 40, 40]); if (this.chart) this.chart.rate = 1; });
    on('seaNews', (n) => this.toast(n.robbed ? `На горизонте грабёж. Добыча — ${n.lose}, охотник — ${n.win}` : `На горизонте бой. На дно — ${n.lose}, победитель — ${n.win}`, '', 'seanews')); // без глаголов: имена бывают и в единственном, и во множественном числе
    on('victory', () => this.queue(() => this.dialog({ title: 'Море свободно', text: 'Чёрный Валет пошёл ко дну вместе со своей «Мегерой». О вас сложат не меньше трёх песен, и только одна будет неприличной. Архипелаг остаётся вашим: торгуйте, воюйте, берите порты.', opts: [{ label: 'Продолжить плавание', cls: 'btn' }] })));
    on('seaEvent', (k, poi) => this.seaEvent(k, poi));
    on('digSite', (m) => this.dig(m));
    on('boarded', (s) => { this.toast(`«${s.name}» берёт вас на абордаж!`, 'bad'); this.board(s, true); });
    on('crime', () => vibrate(80));
    on('tutorial', (t) => this.drawTut(t));
    on('start', () => { this.tutKey = ''; this.drawTut(g.quests.tut); });
  }

  // ————— Каркас —————
  toast(text, kind = '', key = text) {
    if (this.demo) return;
    const now = performance.now(); if (now - (this.lastToast[key] || -9e9) < 1600) return; this.lastToast[key] = now;
    const t = el(`<div class="toast ${kind}"></div>`); t.textContent = text; t.born = now; this.toasts.append(t); while (this.toasts.children.length > 3) this.toasts.firstChild.remove();
    setTimeout(() => t.classList.add('out'), 2600 + text.length * 22); setTimeout(() => t.remove(), 3100 + text.length * 22);
  }
  // Диалоги не должны перекрывать бой или друг друга
  queue(f) { this.q.push(f); }
  pump() { if (!this.q.length || this.game.defeatT > 0) return; const top = this.stack[this.stack.length - 1]; if (top && top.modal) return; this.q.shift()(); }
  push(s) { const now = performance.now(); for (const t of [...this.toasts.children]) if (now - t.born > 500) t.remove(); s.node.dataset.scr = '1'; this.stack.push(s); this.root.append(s.node); document.body.classList.add('screen'); this.overlay.aim = null; s.node.tabIndex = -1; const ua = navigator.userActivation; if (!ua || ua.hasBeenActive) s.node.focus({ preventScroll: true }); return s; }
  #idle() { if (this.stack.length) return; document.body.classList.remove('screen'); if (this.hud) this.hud.refresh(); if (this.chart) { this.chart.dirty = true; this.chart.slow(); if (this.chart.sel) this.chart.card(); } }
  close(s) { const i = this.stack.indexOf(s); if (i < 0) return; this.stack.splice(i, 1); s.node.remove(); s.onClose && s.onClose(); const t = this.stack[this.stack.length - 1]; if (t && t.refresh) t.refresh(); this.#idle(); }
  back() { const t = this.stack[this.stack.length - 1]; if (t && !t.sticky) this.close(t); }
  closeAll() { while (this.stack.length) { const s = this.stack.pop(); s.node.remove(); s.onClose && s.onClose(); } this.#idle(); }
  closeAllTo(s) { while (this.stack.length && this.stack.includes(s)) this.close(this.stack[this.stack.length - 1]); }
  get paused() { return this.stack.length > 0; }
  open(what, o = {}) { if (what === 'cabin') this.openCabin(o); }

  // Экран с вкладками. tabs: [{id, name, icon, draw(), act?, input?}]
  sheet({ title, sub, tabs, tab, onClose, closeLabel = 'Закрыть' }) {
    const node = el(`<section class="scr ${tabs.length < 2 ? 'notabs' : ''}"><header><h2></h2><span class="money">${icon('coin')}<b></b></span><button class="x" data-a="close" aria-label="${closeLabel}">${icon('close')}</button></header>${tabs.length > 1 ? '<nav class="tabs"></nav>' : ''}<div class="body"></div></section>`);
    const s = { node, tab: tabs.some((t) => t.id === tab) ? tab : tabs[0].id, onClose, states: {}, get state() { return (this.states[this.tab] ||= {}); } }, body = $('.body', node);
    const cur = () => tabs.find((t) => t.id === s.tab) || tabs[0];
    // Края полосы вкладок тают, пока за ними есть ещё вкладки
    const fade = () => { const nav = $('.tabs', node); if (!nav) return; const max = nav.scrollWidth - nav.clientWidth; nav.classList.toggle('fl', nav.scrollLeft > 4); nav.classList.toggle('fr', max - nav.scrollLeft > 4); };
    if ($('.tabs', node)) { $('.tabs', node).addEventListener('scroll', fade, { passive: true }); if (typeof ResizeObserver === 'function') new ResizeObserver(fade).observe($('.tabs', node)); for (const ms of [60, 400, 1500]) setTimeout(fade, ms); }
    s.refresh = () => { $('h2', node).innerHTML = `${esc(typeof title === 'function' ? title() : title)}${sub ? `<small>${sub()}</small>` : ''}`; $('.money b', node).textContent = num(this.g.profile.gold); const nav = $('.tabs', node); if (nav) { nav.innerHTML = tabs.map((t) => `<button data-a="tab:${t.id}" class="${t.id === s.tab ? 'on' : ''}">${icon(t.icon)}${t.name}</button>`).join(''); fade(); } const y = body.scrollTop; body.innerHTML = cur().draw(s); body.scrollTop = y; const sel = s.reveal && $('.card.sel', body); s.reveal = false; if (sel) sel.scrollIntoView({ block: 'nearest' }); };
    s.go = (id) => { if (!tabs.some((t) => t.id === id)) return; s.tab = id; s.refresh(); body.scrollTop = 0; const on = $('.tabs .on', node); on && on.scrollIntoView({ inline: 'center', block: 'nearest' }); };
    s.act = (a, r, b) => { if (a === 'tab') return s.go(r[0]); const res = cur().act && cur().act(a, r, s, b); this.say(res); if (this.stack.includes(s)) s.refresh(); };
    s.input = (t) => cur().input && cur().input(t, s, body);
    this.push(s); s.refresh(); return s;
  }
  say(r) { if (!r) return; if (r.ok === false) { if (r.msg) this.toast(r.msg, 'bad'); this.audio.ui('deny'); } else if (r.ok) { if (r.msg) this.toast(r.msg, 'good'); this.audio.ui('coin'); } }
  // opts: [{label, cls, fn, off, note}]; col — кнопки столбиком
  dialog({ title, text, opts, big, onPick, sticky, col }) {
    const node = el(`<div class="modal"><div class="dlg ${big ? 'big' : ''}" role="dialog"><h2>${title}</h2><div>${text}</div><div class="btns ${col ? 'col' : ''}">${opts.map((o, i) => `<button class="${o.cls || 'btn alt'} ${o.off ? 'no' : ''}" data-a="o:${i}" ${o.off ? 'disabled' : ''}><span>${o.label}${o.note ? `<small>${o.note}</small>` : ''}</span></button>`).join('')}</div></div></div>`);
    const s = { node, modal: true, sticky: sticky ?? opts.length > 1, act: (a, r) => { const o = opts[+r[0]]; this.close(s); o.fn && o.fn(); onPick && onPick(o, +r[0]); } };
    return this.push(s);
  }
  veil(e) {
    const f = Math.round(e.fog * 20) / 20, s = Math.round(e.storm * 20) / 20, n = Math.round((1 - e.daylight) * 20) / 20, k = `${f}|${s}|${n}`; if (k === this.veilKey) return; this.veilKey = k;
    this.veilEl.style.background = [f > 0.05 ? `radial-gradient(ellipse 60% 52% at 50% 50%,rgba(203,219,220,${0.12 * f}),rgba(203,219,220,${0.94 * f}) 100%)` : '', s > 0.05 ? `radial-gradient(ellipse 75% 70% at 50% 50%,rgba(20,34,44,${0.1 * s}),rgba(14,24,34,${0.72 * s}) 100%)` : '', n > 0.05 ? `radial-gradient(ellipse 72% 66% at 50% 50%,rgba(8,16,44,${0.04 * n}),rgba(6,12,36,${0.55 * n}) 100%)` : ''].filter(Boolean).join(',');
  }
  // Подсказка обучения: общая для боя и карты
  drawTut(t) {
    const e = this.tutEl, g = this.game, show = !!t && !this.demo && g.ready, key = show ? `${t.step}|${g.mode}` : '';
    if (key === this.tutKey) return; this.tutKey = key;
    for (const x of document.querySelectorAll('#hud .hl')) x.classList.remove('hl');
    e.hidden = !show; if (!show) return;
    const x = TUTORIAL_TEXT[t.step]; e.innerHTML = `<h3>${x.title}</h3><p>${x.text}</p><button>Пропустить</button>`;
    const hl = { stick: '#stick', sails: '#sails', fire: '#fire' }[x.hl], n = hl && $(hl); if (n) n.classList.add('hl');
  }

  // ————— Титул и новая игра —————
  title({ onContinue, onNew }) {
    const sv = this.saves, node = el('<div id="title"><div><h1>Порох<br>и Соль</h1><p class="sub">Архипелаг, четыре короны и один пират, который мешает всем. Ведите эскадру по карте, торгуйте, нанимайте офицеров и принимайте бой под парусами.</p><p class="sub note" hidden></p></div><div class="acts"></div></div>');
    const note = $('.note', node), acts = $('.acts', node); let key = null;
    const s = { node, sticky: true, saves: true,
      // Сохранение может найтись в облаке уже после показа титула: кнопки перерисовываем, только если они изменились
      refresh: () => {
        const i = sv.info, st = sv.status, msg = st === 'none' ? 'Браузер не даёт сохранять игру. Код сохранения есть в настройках, скопируйте его перед выходом.' : st === 'wait' && !i ? 'Ищем ваше сохранение в облаке…' : '';
        const html = `${i ? `<button class="btn" data-a="cont"><span>Продолжить плавание<small>${esc(i.name)} · день ${i.day}</small></span></button><button class="btn alt" data-a="new">Новая игра</button>` : '<button class="btn" data-a="new">Выйти в море</button>'}<button class="btn alt" data-a="set">${icon('gear')}Настройки</button>`;
        if (html + msg === key) return; key = html + msg;
        acts.innerHTML = html; note.textContent = msg; note.hidden = !msg; note.classList.toggle('au', st === 'none');
      },
      act: (a) => { if (a === 'cont') { if (!sv.json) return s.refresh(); this.close(s); onContinue(); } else if (a === 'set') this.settings(); else this.newGame((o) => { this.close(s); onNew(o); }, !!sv.json); } };
    s.refresh(); this.push(s);
  }
  // Сохранение или его место изменились: обновляем экраны, которые об этом рассказывают
  savesChanged() { for (const s of this.stack) if (s.saves && s.refresh) s.refresh(); }
  // В облаке оказалась другая игра. Выбирает игрок: молча здесь ничего не заменяется
  cloudAsk({ remote, local, onTake, onKeep }) {
    const line = (i) => `<b>${esc(i.name)}</b>, день ${i.day}`;
    return this.dialog({ title: 'Два сохранения', text: `<p>В облаке лежит другая игра: ${line(remote)}. Её записали с другого устройства.</p>${local ? `<p>Здесь: ${line(local)}.</p>` : ''}<p class="sub">Выбранная заменит вторую.</p>`, sticky: true, col: true,
      opts: [{ label: 'Взять облачную', note: `День ${remote.day}`, cls: 'btn', fn: onTake }, { label: 'Оставить здешнюю', note: local ? `День ${local.day}` : '', cls: 'btn alt', fn: onKeep }] });
  }
  newGame(cb, hasSave) {
    const st = { nation: 'england', difficulty: 'normal', name: '' };
    const draw = () => `${hasSave ? '<p class="lead">Текущее сохранение будет заменено.</p>' : ''}<div class="cl"><label>Имя капитана<input type="text" id="cname" maxlength="18" placeholder="Капитан Соль" value="${esc(st.name)}" autocomplete="off"></label><h3>Сложность</h3><div class="seg">${Object.entries(DIFFICULTIES).map(([k, d]) => `<button data-a="d:${k}" class="${st.difficulty === k ? 'on' : ''}">${d.name}</button>`).join('')}</div></div><div class="cl"><h3>Флаг</h3><div class="nat">${CROWNS.map((n) => `<button data-a="n:${n}" class="${st.nation === n ? 'on' : ''}">${flag(n)}${NATIONS[n].name}</button>`).join('')}</div><p class="sub" style="margin-top:8px"><b>${NATION_TRAITS[st.nation].title}.</b> ${NATION_TRAITS[st.nation].perk}. ${NATION_TRAITS[st.nation].lore}</p><button class="btn wide" data-a="go">${icon('anchor')}Поднять якорь</button></div>`;
    const node = el('<div class="modal"><div class="dlg two"><h2>Новый капитан</h2><div class="in"></div></div></div>'), paint = () => { $('.in', node).innerHTML = draw(); };
    const s = { node, modal: true, act: (a, r) => { const i = $('#cname', node); if (i) st.name = i.value; if (a === 'n') st.nation = r[0]; else if (a === 'd') st.difficulty = r[0]; else if (a === 'go') { this.close(s); cb({ ...st, name: st.name.trim() || 'Капитан Соль' }); return; } paint(); } };
    node.addEventListener('click', (e) => { if (e.target === node) this.close(s); });
    paint(); this.push(s);
  }
  settings() {
    const o = this.opts, g = this.g, sv = this.saves, live = g.ready && !this.demo, row = (k, name, vals) => `<div><h3>${name}</h3><div class="seg">${vals.map(([v, t]) => `<button data-a="s:${k}:${v}" class="${String(o[k]) === String(v) ? 'on' : ''}">${t}</button>`).join('')}</div></div>`;
    const where = { cloud: 'Игра сохраняется в облаке и в этом браузере: продолжить можно на другом устройстве.', wait: 'Игра сохраняется в этом браузере. Ждём ответа облака…', local: 'Игра сохраняется только в этом браузере. Перенести её на другое устройство поможет код сохранения.', none: 'Браузер не даёт сохранять игру. Скопируйте код сохранения перед выходом.' };
    const draw = () => `${row('sound', 'Звук', [[0, 'Выкл'], [0.5, 'Тише'], [1, 'Громко']])}${row('music', 'Музыка', [[0, 'Выкл'], [0.5, 'Тише'], [1, 'Громко']])}${row('quality', 'Графика боя', [[0, 'Быстро'], [1, 'Обычно'], [2, 'С тенями']])}${row('shake', 'Тряска камеры', [[0, 'Выкл'], [1, 'Вкл']])}<p class="sub where ${sv.status === 'none' ? 'au' : ''}">${where[sv.status]}</p><div class="btns">${live ? '<button class="btn alt" data-a="exp">Код сохранения</button>' : ''}<button class="btn alt" data-a="imp">Загрузить код</button>${live ? '<button class="btn alt" data-a="menu">Сохранить и в меню</button>' : ''}<button class="btn done" data-a="close">Готово</button></div>`;
    // Кнопки просмотрщика живут вне перерисовываемой части: он сам показывает их, когда есть чем делиться
    const node = el('<div class="modal"><div class="dlg two"><div class="hd"><h2>Настройки</h2><claude-share hidden><button class="pl" type="button">Поделиться</button></claude-share><claude-comment hidden><button class="pl" type="button">Отзыв</button></claude-comment></div><div class="in"></div></div></div>'), paint = () => { $('.in', node).innerHTML = draw(); };
    const s = { node, modal: true, saves: true, refresh: paint, act: (a, r) => { if (a === 's') { o[r[0]] = +r[1]; this.applyOpts(r[0]); } else if (a === 'exp') this.exportSave(); else if (a === 'imp') this.importSave(); else if (a === 'menu') { if (g.mode !== 'map') return this.toast('Посреди боя не сохраниться. Сначала завершите его', 'bad'); this.save(true); this.saves.flush(); this.toMenu(); return; } paint(); } };
    paint(); this.push(s);
  }
  exportSave() {
    if (this.g.mode !== 'map') return this.toast('Посреди боя не сохраниться. Сначала завершите его', 'bad');
    const code = btoa(unescape(encodeURIComponent(this.g.save())));
    const node = el(`<div class="modal"><div class="dlg"><h2>Код сохранения</h2><p>Скопируйте и вставьте на другом устройстве.</p><textarea rows="5" readonly style="margin:10px 0"></textarea><div class="btns"><button class="btn" data-a="copy">Скопировать</button><button class="btn alt" data-a="close">Закрыть</button></div></div></div>`), ta = $('textarea', node); ta.value = code;
    this.push({ node, modal: true, act: async () => { try { await navigator.clipboard.writeText(code); this.toast('Скопировано', 'good'); } catch { ta.select(); this.toast('Выделено — скопируйте вручную'); } } });
  }
  importSave() {
    const node = el('<div class="modal"><div class="dlg"><h2>Загрузить код</h2><textarea rows="5" id="impcode" style="margin:10px 0" placeholder="Вставьте код сюда"></textarea><p class="sub au" hidden>Код не подходит. Скопируйте его целиком и вставьте ещё раз.</p><div class="btns"><button class="btn" data-a="go">Загрузить</button><button class="btn alt" data-a="close">Отмена</button></div></div></div>');
    // Ошибку пишем в самом окне: на титуле всплывающие строки молчат
    this.push({ node, modal: true, act: () => { try { const j = decodeURIComponent(escape(atob($('textarea', node).value.trim()))), d = JSON.parse(j); if (!d.squad || !d.squad.length || !d.profile) throw 0; this.noSave = true; this.saves.write(j, true); this.toMenu(); } catch { this.noSave = false; $('p', node).hidden = false; this.audio.ui('deny'); } } });
  }

  // ————— Встречи в море —————
  encounter(h, note = '') {
    const g = this.g; if (!h || !h.token || h.token.gone || g.map.hold !== h) return;
    const i = g.meet.info(h), t = h.token;
    const opts = i.options.map((o) => ({ label: esc(o.label), note: o.note ? esc(o.note) : '', off: o.off, cls: o.kind === 'danger' ? 'btn red' : o.id === 'leave' ? 'btn alt' : o.id === 'news' ? 'btn alt' : 'btn', fn: () => {
      const r = g.meet.choose(h, o.id);
      if (r.battle) return;
      if (r.again) return this.encounter(h, r.text || '');
      if (r.text) this.dialog({ title: esc(i.title), text: `<p>${esc(r.text)}</p>`, opts: [{ label: 'Дальше', cls: 'btn' }] });
    } }));
    this.dialog({ title: `<span class="rowx">${flag(i.nation)}<span>${esc(i.title)}</span></span>`, text: `${note ? `<p class="tell">${esc(note)}</p>` : ''}<div class="sils">${t.ships.slice(0, 5).map((q) => `<span class="silbox">${shipSil(SHIPS[q.cls])}</span>`).join('')}${t.ships.length > 5 ? `<b>+${t.ships.length - 5}</b>` : ''}</div><p>${esc(i.text)}</p>`, opts, sticky: true, col: true, big: opts.length > 3 });
  }
  battleSummary(sum, b) {
    const g = this.g, port = sum.siege && g.world.portById[sum.siege], next = () => { if (port) this.portBlocked(port, g.portStatus(port)); };
    const dull = !sum.fought && !sum.sunk && !sum.captured && !sum.shipsLost && !sum.gold && !Object.keys(sum.goods || {}).length;
    if (sum.result === 'tutorial' || dull) return next();
    const title = sum.result === 'won' ? (port ? 'Форт пал' : 'Победа') : sum.result === 'fled' ? 'Ушли от боя' : 'Бой окончен', rows = [];
    if (sum.sunk) rows.push(['Потоплено', sum.sunk]); if (sum.captured) rows.push(['Захвачено', sum.captured]); if (sum.escaped) rows.push(['Ушло за горизонт', sum.escaped]);
    const loot = sum.gold - (sum.reward || 0);
    if (loot) rows.push([loot > 0 ? 'Добыча, монет' : 'Потрачено, монет', `<span class="${loot > 0 ? 'au' : 'bad'}">${num(Math.abs(loot))}</span>`]);
    if (sum.reward) rows.push(['Награды за задания, монет', `<span class="au">${num(sum.reward)}</span>`]);
    if (sum.shipsLost) rows.push(['Потеряно кораблей', `<span class="bad">${sum.lostNames && sum.lostNames.length ? esc(sum.lostNames.map((n) => `«${n}»`).join(', ')) : sum.shipsLost}</span>`]);
    if (sum.crewLost) rows.push(['Выбыло из команды', `${sum.crewLost}${sum.wounded ? `, раненых ${sum.wounded}` : ''}`]);
    const gs = goodsLine(sum.goods || {}), mood = sum.morale > 0 ? '<span class="good">Команда воодушевлена</span>' : sum.morale < 0 ? '<span class="bad">Команда пала духом</span>' : '';
    this.audio.ui(sum.result === 'won' ? 'level' : 'click');
    this.dialog({ title, text: `${sum.names && sum.names.length ? `<p class="sub">${esc(sum.names.slice(0, 5).map((n) => `«${n}»`).join(', '))}</p>` : ''}<div class="stats one" style="margin:10px 0">${rows.map(([a, v]) => `<div class="stat">${a}<b>${v}</b></div>`).join('')}</div>${gs ? `<p>В трюм поднято: ${gs}.</p>` : ''}${mood ? `<p style="margin-top:6px">${mood}${sum.wounded ? '. Раненые вернутся в строй через несколько дней, быстрее — с врачом или в госпитале' : ''}.</p>` : ''}`, opts: [{ label: port ? 'К порту' : 'На карту', cls: 'btn', fn: next }] });
  }
  // Порт не пускает: враждебен, закрыт после набега или форт подавлен
  portBlocked(p, st) {
    const g = this.g, n = NATIONS[p.nation], fort = g.fortOf(p);
    if (st === 'open') return g.enterPort(p);
    if (st === 'target') return this.dialog({ title: p.name, sticky: true, col: true, text: `У вас контракт на форт этого порта. ${n.name} пока пускает вас в гавань: можно войти как обычно, а можно начать штурм.`, opts: [
      { label: 'Штурмовать форт', cls: 'btn red', fn: () => this.siege(p) }, { label: 'Войти в порт', cls: 'btn', fn: () => g.enterPort(p) }, { label: 'Уйти', cls: 'btn alt' }] });
    if (st === 'closed') return this.dialog({ title: p.name, text: `Порт закрыт: жители ещё не простили прошлый визит. Ворота откроют через ${Math.max(1, Math.round(g.eco.ports[p.id].closed - g.now))} дн.`, opts: [{ label: 'Понятно', cls: 'btn' }] });
    if (st === 'raid') {
      const cap = g.canCapture(p), me = NATIONS[g.profile.nation];
      return this.dialog({ title: p.name, sticky: true, col: true, text: `<p>Форт молчит, гарнизон бежал. Город в вашей власти.</p><p class="sub" style="margin-top:8px">${cap ? `Можно поднять над фортом флаг ${me.gen}: порт сменит хозяина, вам достанется его казна, а ${me.name} это оценит.` : p.kind === 'capital' || p.kind === 'free' ? 'Такой город не удержать: его можно только разграбить.' : `Забрать порт себе можно у пиратов или у державы, с которой воюет ${me.name}.`} Грабёж даёт больше золота и товары со складов, но ${n.name} этого не простит (−30), а порт закроется на пятнадцать дней.</p>`, opts: [
        ...(cap ? [{ label: `Поднять флаг ${me.gen}`, cls: 'btn', fn: () => { const r = g.capturePort(p); if (!r) return; this.audio.ui('level'); this.dialog({ title: 'Порт взят', text: `<p>Над фортом ваш флаг. ${p.name} теперь принадлежит ${me.gen}.</p><p>Казна порта: ${gold(r.gold)} ${coins(r.gold)}. Потери команды: ${r.crew}.</p>`, opts: [{ label: 'Войти в порт', cls: 'btn', fn: () => g.arriveAt(p) }, { label: 'На карту' }] }); } }] : []),
        { label: 'Разграбить город', cls: 'btn red', fn: () => { const r = g.raidPort(p), gs = goodsLine(r.goods); this.audio.ui('coin'); this.dialog({ title: 'Добыча', text: `<p>${gold(r.gold)} ${coins(r.gold)}${gs ? `, ${gs}` : ''}.</p><p>Потери команды: ${r.crew}.</p>`, opts: [{ label: 'Уходим', cls: 'btn' }] }); } },
        { label: 'Уйти', cls: 'btn alt' }] });
    }
    const c = g.port.bribeCost(p.id);
    this.dialog({ title: p.name, sticky: true, col: true, text: `${n.name} не пускает вас в гавань. Комендант готов смотреть в другую сторону за ${gold(c)} ${coins(c)}.`, opts: [
      { label: `Заплатить ${num(c)}`, cls: 'btn', off: g.profile.gold < c, fn: () => this.say(g.port.bribeEntry(p.id)) },
      ...(fort && fort.hp > 0 ? [{ label: 'Штурмовать форт', cls: 'btn red', fn: () => this.siege(p) }] : []),
      { label: 'Уйти', cls: 'btn alt' }] });
  }
  siege(p) {
    const g = this.g, f = g.fortOf(p), n = NATIONS[p.nation], me = g.profile.nation, odds = g.fortOdds(p); if (!f || f.hp <= 0) return;
    const gar = g.garrisonOf(p).ships;
    const hostile = g.nationHostile(p.nation), legit = p.nation === 'pirates' || hostile || (CROWNS.includes(p.nation) && (g.atWar(me, p.nation) || g.hasLetter(p.nation)));
    const cost = [!hostile || p.nation === 'pirates' ? `${n.name}: ${p.nation === 'pirates' ? '−25' : '−40'} к отношению` : '', legit ? '' : `${NATIONS[me].name} осудит нападение без войны и патента: −8`].filter(Boolean);
    this.dialog({ title: `Штурм: ${p.name}`, sticky: true, text: `<p>Форт ${f.level}-го уровня, орудий: ${f.guns}, калибр ${f.cal} фунтов. ${gar.length ? `Из гавани выйдет гарнизон: ${gar.map((e) => SHIPS[e.cls].name.toLowerCase()).join(', ')}.` : 'Кораблей в гавани нет.'}${odds ? ` ${gar.length ? 'Вместе они' : 'Форт'} <span class="${odds.cls}">${odds.text}</span>.` : ''}</p><p class="sub" style="margin-top:8px">Бомбы и тяжёлые пушки ломают стены быстрее. Подавите форт и корабли, тогда порт можно будет ${g.canCapture(p) ? 'взять под свой флаг или разграбить' : 'разграбить'}.${cost.length ? `<br><span class="bad">${cost.join('. ')}.</span>` : ''}</p>`, opts: [{ label: 'На штурм', cls: 'btn red', fn: () => g.startSiege(p) }, { label: 'Отставить' }] });
  }
  seaEvent(kind, poi) {
    const e = SEA_EVENTS[kind], g = this.g, done = () => { if (poi && g.map.hold && g.map.hold.poi === poi) g.map.release(0.1); };
    this.dialog({ title: e.title, text: `<p>${e.text}</p>`, sticky: true, col: true, opts: e.options.map((o, i) => ({ label: o.label, note: o.cost ? `${o.cost} ${coins(o.cost)}` : '', off: !!o.cost && g.profile.gold < o.cost, cls: i ? 'btn alt' : 'btn', fn: () => { const t = g.resolveEvent(kind, o.id, poi); done(); this.dialog({ title: e.title, text: `<p>${esc(t)}</p>`, opts: [{ label: 'Дальше', cls: 'btn' }] }); } })) });
  }
  dig(m) {
    const g = this.g; if (!g.profile.maps.includes(m)) return;
    const r = g.dig(m), gs = goodsLine(r.goods); this.audio.ui('coin');
    this.dialog({ title: 'Клад!', text: `<p>Лопата звякнула о крышку: ${gold(r.gold)} ${coins(r.gold)}${gs ? `, ${gs}` : ''}.</p>${r.ambush ? '<p class="bad" style="margin-top:8px">Но за вами следили: к острову идут чужие паруса.</p>' : ''}`, opts: [{ label: 'На борт', cls: 'btn' }] });
  }
}
Object.assign(UI.prototype, cabinScreens, portScreens, fightScreens);
export { flag, days, plural };
