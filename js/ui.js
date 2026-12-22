import { GIFTS, NODES, DEATHS } from './data.js';
import { level, canPay } from './run.js';
import { iconUrl, PAL } from './sprites.js';
import { view } from './render.js';

const root = () => document.getElementById('ui');
let onAct = () => {};
let keyboard = false; // рамку фокуса показываем только тем, кто играет с клавиатуры

export function initUi(handler) {
  onAct = handler;
  addEventListener('keydown', () => { keyboard = true; }, true);
  addEventListener('pointerdown', () => { keyboard = false; }, true);
  root().addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (b && !b.disabled) onAct(b.dataset.act, b.dataset.v);
  });
}

/** Рамка окна рисуется под текущий размер пикселя, чтобы не мылилась. */
export function makeFrame() {
  const k = Math.max(1, Math.round(view.px * devicePixelRatio)), c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = c.height = 13 * k;
  const r = (x, y, w, h, col) => { g.fillStyle = col; g.fillRect(x * k, y * k, w * k, h * k); };
  r(0, 0, 13, 13, PAL.k); r(1, 1, 11, 11, PAL.b); r(2, 2, 9, 9, PAL.k); r(3, 3, 7, 7, '#17151f');
  for (const [x, y] of [[0, 0], [9, 0], [0, 9], [9, 9]]) { r(x, y, 4, 4, PAL.k); r(x + 1, y + 1, 2, 2, PAL.B); }
  const s = document.documentElement.style;
  s.setProperty('--frame', `url(${c.toDataURL()})`);
  s.setProperty('--slice', 5 * k);
  s.setProperty('--px', `${view.px}px`);
}

const icon = (name, cls = '') => `<img class="ic ${cls}" src="${iconUrl(name)}" alt="">`;
const btn = (act, label, { v = '', cls = '', off = false } = {}) => `<button data-act="${act}" data-v="${v}" class="${cls}" ${off ? 'disabled' : ''}>${label}</button>`;
const plural = (n, [a, b, c]) => { const d = n % 10, h = n % 100; return `${n} ${d === 1 && h !== 11 ? a : d >= 2 && d <= 4 && (h < 12 || h > 14) ? b : c}`; };
export const teeth = (n) => plural(n, ['зуб', 'зуба', 'зубов']);
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function show(name, html, focus = true) {
  const el = root();
  el.className = name;
  el.innerHTML = html;
  if (focus && keyboard) el.querySelector('button:not([disabled])')?.focus({ preventScroll: true });
}
export const hide = () => show('', '', false);

const purse = (run) => `<p class="purse"><span>${icon('hpOn')}<b>${run.hp}</b> из ${run.max}</span><span>${icon('tooth')}${teeth(run.teeth)}</span></p>`;

export function title({ run, meta, ready, sure }) {
  const best = meta.runs ? `<p class="dim">${meta.wins ? `Настоятель упокоен: ${plural(meta.wins, ['раз', 'раза', 'раз'])}` : `Глубже всего: ряд ${meta.best} из 10`}</p>` : '';
  show('title', `<h1 class="sr">Костница</h1><div class="menu">
    ${run ? btn('continue', `Продолжить, ряд ${run.at ? run.at.row + (run.phase === 'map' ? 2 : 1) : 1}`, { cls: 'hot' }) : ''}
    ${run && !sure ? btn('fresh', 'Новый забег') : btn('new', run ? 'Бросить старый и начать' : 'Новый забег', { cls: run ? '' : 'hot', off: !ready })}
    ${btn('mute', meta.muted ? 'Звук выключен' : 'Звук включён')}${best}</div>`);
}

export function map({ run, map: m, sel, open, pos }) {
  const gap = pos.gap;
  const nodes = m.flatMap((row, r) => row.map((n, c) => {
    if (!n) return '';
    const p = pos.at(r, c), can = open(r, c);
    return `<button class="node" data-act="node" data-v="${r},${c}" style="left:calc(${p.x - 15}*var(--px));top:calc(${p.y - gap / 2}*var(--px));height:calc(${gap}*var(--px))" aria-label="${NODES[n.type].name}, ряд ${r + 1}${can ? ', можно идти' : ''}" ${sel && sel.row === r && sel.col === c ? 'aria-pressed="true"' : ''}></button>`;
  })).join('');
  const n = sel && m[sel.row][sel.col], info = n && NODES[n.type], can = sel && open(sel.row, sel.col);
  show('map', `${purse(run)}${nodes}<section class="win foot">${info
    ? `<h2>${info.name}</h2><p>${info.text}</p>${can ? btn('enter', info.go, { cls: 'hot' }) : '<p class="dim">Отсюда сюда не попасть</p>'}`
    : '<h2>Куда идти</h2><p>Горящие узлы открыты. Нажми на любой, чтобы узнать, что там.</p>'}</section>`, false);
  if (keyboard) root().querySelector(info ? '[data-act=enter]' : '.node')?.focus({ preventScroll: true });
}

const giftCard = (run, id, side, act, v, off) => {
  const g = GIFTS[id], have = level(run, id);
  return `<button class="card ${g.blood ? 'blood' : ''}" data-act="${act}" data-v="${v}" ${off ? 'disabled' : ''}>${icon(id, 'big')}<span><b>${g.name}</b>${have ? `<i>есть ${have} из ${g.max}</i>` : ''}<span class="txt">${g.text}</span>${side}</span></button>`;
};

export function gifts({ run, offer, got }) {
  show('sheet', `<section class="win"><h2>Выбери дар</h2>${got ? `<p class="dim">Добыто: ${teeth(got)}</p>` : ''}
    ${offer.map((o, i) => giftCard(run, o.id, o.price ? `<em>${icon('hpOff')}Цена: одна свеча навсегда</em>` : '', 'gift', i, !canPay(run, o.price))).join('')}
    ${btn('skip', 'Не брать ничего')}</section>`);
}

export function shop({ run, stock }) {
  show('sheet place', `${purse(run)}<section class="win"><h2>Зубник</h2><p>«Свои не предлагай, я не зверь».</p>
    ${stock.map((s, i) => {
      const sold = run.bought.includes(i), cost = `<em>${icon('tooth')}${sold ? 'Продано' : teeth(s.cost)}</em>`, off = sold || run.teeth < s.cost;
      return s.id === 'fire'
        ? `<button class="card" data-act="buy" data-v="${i}" ${off || run.hp >= run.max ? 'disabled' : ''}>${icon('n_rest', 'big')}<span><b>Чужой огонь</b><span class="txt">Зажечь две свечи</span>${cost}</span></button>`
        : giftCard(run, s.id, cost, 'buy', i, off);
    }).join('')}${btn('done', 'Уйти')}</section>`);
}

export function altar({ run, deal, able }) {
  show('sheet place', `${purse(run)}<section class="win"><h2>${deal.name}</h2><p>${deal.text}</p>
    ${deal.choices.map((c) => btn('altar', `<b>${c.label}</b>${c.note ? `<span class="txt">${c.note}</span>` : ''}`, { v: c.id, off: !able(c.id), cls: 'wide' })).join('')}</section>`);
}

export function rest({ run }) {
  show('sheet place', `${purse(run)}<section class="win"><h2>Жаровня</h2><p>Угли ещё живы. Воск мягкий, руки почти не дрожат.</p>
    ${btn('rest', '<b>Зажечь три свечи</b>', { v: 'heal', off: run.hp >= run.max, cls: 'wide' })}
    ${btn('rest', '<b>Отлить новую свечу</b><span class="txt">Предел +1, и она сразу горит</span>', { v: 'add', off: run.max >= 8, cls: 'wide' })}
    ${run.hp >= run.max && run.max >= 8 ? btn('done', 'Дальше') : ''}</section>`);
}

export function note({ run, title: head, text }) {
  show('sheet place', `${purse(run)}<section class="win"><h2>${head}</h2><p>${text}</p>${btn('done', 'Дальше', { cls: 'hot' })}</section>`);
}

const giftRow = (run) => {
  const ids = Object.keys(run.gifts);
  return ids.length ? `<ul class="row">${ids.map((id) => `<li>${icon(id)}${GIFTS[id].name}${run.gifts[id] > 1 ? ` ×${run.gifts[id]}` : ''}</li>`).join('')}</ul>` : '<p class="dim">Даров пока нет</p>';
};

export function pause({ run, meta, sure }) {
  show('sheet mid', `<section class="win"><h2>Пауза</h2>${giftRow(run)}
    ${btn('resume', 'Продолжить', { cls: 'hot' })}${btn('mute', meta.muted ? 'Звук выключен' : 'Звук включён')}
    ${btn('home', 'В начало')}${sure ? btn('abandon', 'Точно бросить забег?', { cls: 'hot' }) : btn('sure', 'Бросить забег')}
    <p class="dim">Если выйти, эта комната начнётся заново.</p></section>`);
}

const totals = (run) => `<dl><dt>Ряд</dt><dd>${run.at.row + 1} из 10</dd><dt>Упокоено</dt><dd>${run.kills}</dd><dt>В бою</dt><dd>${clock(run.time)}</dd></dl>`;

export function death({ run, killer }) {
  show('sheet mid end', `<section class="win"><h2>Свечи погасли</h2><p>${DEATHS[killer] ?? 'Склеп забрал своё'}.</p>${totals(run)}${giftRow(run)}
    ${btn('new', 'Новый забег', { cls: 'hot' })}${btn('home', 'В начало')}</section>`);
}

export function victory({ run }) {
  show('sheet mid end', `<section class="win"><h2>Верхний склеп молчит</h2><p>Настоятель лёг туда, где отпевал других. За алтарём лестница вниз, но второй этаж пока закрыт.</p>${totals(run)}${giftRow(run)}
    ${btn('new', 'Новый забег', { cls: 'hot' })}${btn('home', 'В начало')}</section>`);
}

export function hint(text) {
  const el = document.getElementById('hint');
  if (el.textContent !== text) el.textContent = text;
}
