// Мелкие кирпичи интерфейса: флаг, полоски, точки уровней, сетка характеристик, карточка контракта.
import { esc, num, plural } from './dom.js';
import { icon } from './icons.js';
import { NATIONS } from '../data/nations.js';
import { GOODS } from '../data/goods.js';
import { PORT_BY_ID } from '../data/ports.js';
import { clamp01, dist } from '../core/math.js';
import { CRUISE } from '../sim/seamap.js';

export const flag = (n) => {
  const f = NATIONS[n], a = f.color, b = f.color2;
  const s = { cross: `<rect width="30" height="20" fill="${b}"/><path d="M12 0h6v20h-6zM0 7h30v6H0z" fill="${a}"/>`, 'tri-v': `<rect width="10" height="20" fill="${a}"/><rect x="10" width="10" height="20" fill="#f6f1e4"/><rect x="20" width="10" height="20" fill="#c8352e"/>`, 'band-h': `<rect width="30" height="20" fill="${b}"/><rect y="5" width="30" height="10" fill="${a}"/>`, 'tri-h': `<rect width="30" height="7" fill="${a}"/><rect y="7" width="30" height="6" fill="${b}"/><rect y="13" width="30" height="7" fill="#2c4f9e"/>`, skull: `<rect width="30" height="20" fill="${a}"/><circle cx="15" cy="9" r="5" fill="${b}"/><rect x="12" y="12" width="6" height="5" fill="${b}"/>`, plain: `<rect width="30" height="20" fill="${a}"/><rect y="7" width="30" height="6" fill="${b}"/>` }[f.flag];
  return `<svg class="fl" viewBox="0 0 30 20" role="img" aria-label="${f.name}">${s}</svg>`;
};
export const bar = (k, c, k2) => `<div class="bar" style="${c ? `--c:${c}` : ''}">${k2 != null ? `<u style="transform:scaleX(${clamp01(k2)})"></u>` : ''}<i style="transform:scaleX(${clamp01(k)})"></i></div>`;
export const pips = (n, m) => `<span class="pips">${Array.from({ length: m }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span>`;
export const gold = (n) => `<span class="au">${num(n)}</span>`;
export const days = (n) => plural(Math.round(n), 'день', 'дня', 'дней');
// «1,4 сут» — путь по карте меряем сутками
export const sut = (d) => (d < 0.095 ? 'меньше часа пути' : d < 0.95 ? `${Math.max(1, Math.round(d * 24))} ч` : `${d.toFixed(1).replace('.', ',')} сут`);
export const dec = (v, n = 1) => v.toFixed(n).replace('.', ',');
export const pct = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(Math.round(v * 100))}%`;
// Мили на карте: за сутки узел хода даёт 24 мили, на карте это CRUISE метров
export const miles = (m) => Math.max(1, Math.round((m * 24) / CRUISE));
// То же с правильным словом: 21 миля, 463 мили, 5 миль
export const mil = (m) => { const n = miles(m); return `${n} ${plural(n, 'миля', 'мили', 'миль')}`; };

const MAXS = { hull: 9000, vmax: 17, turn: 0.65, cargo: 480, crew: 700, broad: 2400 };
// Полоски характеристик; cmp — с чем сравнить
export function statGrid(s, cmp) {
  const f = (k, name, v, max, txt) => { const c = cmp ? cmp[k] : null, up = c != null && v > c * 1.005, dn = c != null && v < c * 0.995; return `<div class="stat">${name}<b class="${up ? 'good' : dn ? 'bad' : ''}">${txt ?? num(v)}</b>${bar(Math.sqrt(v / max), up ? '#5fc08a' : dn ? '#e9573a' : '')}</div>`; };
  return `<div class="stats">${f('hull', 'Корпус', s.hull, MAXS.hull)}${f('vmax', 'Скорость', s.vmax, MAXS.vmax, `${dec(s.vmax)} уз`)}${f('turn', 'Поворот', s.turn, MAXS.turn, `${Math.round(s.turn * 57.3)}°/с`)}${f('cargo', 'Трюм', s.cargo, MAXS.cargo)}${f('crew', 'Команда', s.crew, MAXS.crew)}${f('broad', 'Бортовой залп', s.broad, MAXS.broad)}</div>`;
}
export const withBroad = (st) => ({ ...st, broad: st.guns * st.dmg });

const Q_ICON = { deliver: 'crate', bring: 'scale', bounty: 'skull', escort: 'shield', passenger: 'hourglass', hunt: 'cannon', survey: 'compass', smuggle: 'lock', siege: 'flag' };
export function contractCard(g, q, foot = '', sel = false) {
  const left = q.deadline ? g.quests.daysLeft(q) : q.days, a = PORT_BY_ID[q.from], b = PORT_BY_ID[q.to || q.target];
  // Успеет ли нынешняя эскадра: путь до цели при нынешнем ветре против срока
  const goal = q.to || q.target, eta = goal && left != null && left > 0 && g.map.fleet.at !== goal ? g.map.etaPort(goal) : null;
  const way = eta == null || eta < 0.05 ? '' : eta > left ? `<span class="bad">путь ≈ ${sut(eta)}: не успеть</span>` : eta > left * 0.75 ? `<span class="au">путь ≈ ${sut(eta)}: впритык</span>` : `путь ≈ ${sut(eta)}`;
  // Штурм: сразу видно, по зубам ли форт нынешней эскадре
  const odds = q.type === 'siege' && b ? g.fortOdds(b) : null;
  const bits = [left != null ? (left <= 0 ? '<span class="bad">срок истекает</span>' : `${left} ${days(left)}`) : '', way || (a && b && a !== b ? mil(dist(a.x, a.z, b.x, b.z)) : ''), NATIONS[q.nation] ? NATIONS[q.nation].name : '', odds ? `<span class="${odds.cls}">форт с гарнизоном ${odds.text}</span>` : ''];
  return `<div class="card ${sel ? 'sel' : ''}"><div class="rowx"><span class="ic">${icon(Q_ICON[q.type] || 'scroll')}</span><div class="grow"><b>${esc(q.title)}</b><small>${bits.filter(Boolean).join(' · ')}</small></div><b class="au">${num(q.reward)}</b></div><p class="sub" style="margin-top:6px">${esc(q.text)}</p>${foot}</div>`;
}
export const goodsLine = (o) => Object.keys(o).filter((k) => o[k] > 0).map((k) => `${GOODS[k].name.toLowerCase()} ×${o[k]}`).join(', ');

// Силуэт корабля сбоку (нос вправо): заглушка, по которой класс узнаётся в списках верфи, каюты и встреч.
// Всё берётся из данных класса: длина и высота борта, число мачт, тип парусов, число пушек, вёсла.
const silCache = new Map();
export function shipSil(c) {
  let v = silCache.get(c.id); if (v) return v;
  const f = (n) => +n.toFixed(1), W = 76, Y = 40, len = 24 + (c.L - 15) * 0.95, x0 = (W - len) / 2 - 1, x1 = x0 + len, hh = 3 + c.H * 1.15, top = Y - hh;
  const castle = c.tier >= 4 || /galleon|manila|caravel|indiaman/.test(c.id) ? (/galleon|manila|caravel|indiaman/.test(c.id) ? 3.4 : 1.8) : c.tier >= 2 ? 0.9 : 0, fc = castle * 0.45;
  // Корпус: подзор на корме, погибь палубы, форштевень
  let s = `<path d="M${f(x0 - 1)} ${f(top - castle)}L${f(x0 + len * 0.2)} ${f(top - castle)}L${f(x0 + len * 0.22)} ${f(top)}L${f(x1 - len * 0.16)} ${f(top + 0.5)}L${f(x1 - len * 0.14)} ${f(top - fc)}L${f(x1 + 1.5)} ${f(top - fc - 0.6)}Q${f(x1 + 0.5)} ${f(Y - 1.5)} ${f(x1 - 4)} ${Y}L${f(x0 + 2.5)} ${Y}Q${f(x0 - 0.5)} ${f(Y - 1)} ${f(x0 - 1)} ${f(top - castle)}Z"/>`;
  // Бушприт
  s += `<path d="M${f(x1)} ${f(top - fc)}L${f(x1 + 4 + len * 0.08)} ${f(top - fc - 3.2)}" stroke="currentColor" stroke-width="0.9" fill="none"/>`;
  // Порты: пушек на борт — рядами по палубам
  const decks = c.guns > 24 ? 3 : c.guns > 12 ? 2 : 1, per = Math.ceil(c.guns / decks); let ports = '';
  for (let d = 0; d < decks; d++) for (let i = 0; i < per && d * per + i < c.guns; i++) ports += `<rect x="${f(x0 + len * 0.1 + ((i + 0.5 + (d % 2) * 0.5) / (per + 0.5)) * len * 0.78)}" y="${f(top + 1.4 + d * 2.5)}" width="1.1" height="1.1"/>`;
  s += `<g class="pt">${ports}</g>`;
  // Мачты: от кормы к носу
  const pos = c.masts === 1 ? [0.56] : c.masts === 2 ? [0.34, 0.68] : [0.2, 0.47, 0.76], mh = Math.min(top - 3.5, 15 + c.tier * 1.7 + (c.L - 15) * 0.1);
  const hs = c.masts === 1 ? [1] : c.masts === 2 ? (c.rig === 'fore' && c.id !== 'lugger' ? [0.72, 1] : c.rig === 'schooner' ? [1, 0.9] : [1, 0.88]) : [0.74, 1, 0.88];
  const gap = c.masts === 1 ? len * 0.5 : len * (pos[1] - pos[0]); let sails = '', spars = '';
  const square = (mx, t, k) => { const n = c.tier >= 4 ? 3 : 2, h = (top - 2.2 - t) / n; for (let i = 0; i < n; i++) { const w = gap * (0.52 - i * 0.09) * k, y = top - 2.2 - (i + 1) * h; sails += `<path d="M${f(mx - w * 0.5)} ${f(y + 0.6)}L${f(mx + w * 0.62)} ${f(y + 0.6)}Q${f(mx + w * 0.78)} ${f(y + h * 0.5)} ${f(mx + w * 0.66)} ${f(y + h - 0.5)}L${f(mx - w * 0.55)} ${f(y + h - 0.5)}Z"/>`; } };
  const gaff = (mx, t, k) => { const b = gap * 0.78 * k; sails += `<path d="M${f(mx - 0.4)} ${f(top - 2)}L${f(mx - 0.4)} ${f(t + 3.5)}L${f(mx - b * 0.62)} ${f(t + 1.2)}L${f(mx - b)} ${f(top - 2.6)}Z"/>`; };
  const jib = (mx, t, n) => { const e = x1 + 3 + len * 0.07; for (let i = 0; i < n; i++) sails += `<path d="M${f(mx + 0.8)} ${f(t + 2.5 + i * 4)}L${f(e - i * 4.5)} ${f(top - fc - 2.4 + i * 0.6)}L${f(mx + 1.2 + i)} ${f(top - 2.2)}Z"/>`; };
  const lateen = (mx, t, k) => { const a = gap * 0.8 * k; sails += `<path d="M${f(mx + a * 0.52)} ${f(top - 2.4)}L${f(mx - a * 0.5)} ${f(t - 0.5)}L${f(mx - a * 0.58)} ${f(top - 2.4)}Z"/>`; spars += `<path d="M${f(mx + a * 0.56)} ${f(top - 1.8)}L${f(mx - a * 0.54)} ${f(t - 1.2)}"/>`; };
  pos.forEach((q, i) => {
    const mx = x0 + len * q, t = top - mh * hs[i], fore = i === pos.length - 1, k = hs[i] < 0.8 ? 0.8 : 1;
    spars += `<path d="M${f(mx)} ${f(top)}L${f(mx)} ${f(t)}"/>`;
    if (c.rig === 'square') { if (c.masts === 3 && i === 0) { square(mx, t + (top - t) * 0.42, 0.8); gaff(mx, t + (top - t) * 0.5, 0.42); } else square(mx, t, k); }
    else if (c.rig === 'lateen' || c.rig === 'oar') lateen(mx, t, c.masts === 1 ? 0.9 : 1.1);
    else if (c.rig === 'mixed') { if (fore) square(mx, t, 1); else gaff(mx, t, c.masts === 3 ? 0.62 : 0.8); }
    else gaff(mx, t, c.masts === 1 ? 0.78 : 0.82); // косые и шхунные
    if (fore && c.rig !== 'lateen' && c.rig !== 'oar') jib(mx, t, c.rig === 'square' ? 1 : c.masts === 1 || c.rig === 'schooner' ? 2 : 1);
    if (i === (c.masts === 3 ? 1 : c.masts === 2 && hs[0] >= hs[1] ? 0 : pos.length - 1)) spars += `<path d="M${f(mx)} ${f(t)}L${f(mx - 3.4)} ${f(t + 0.9)}L${f(mx)} ${f(t + 1.8)}" fill="currentColor"/>`; // вымпел на грот-мачте
  });
  // Вёсла галеры
  if (c.rig === 'oar') for (let i = 0; i < 9; i++) spars += `<path d="M${f(x0 + len * (0.18 + i * 0.075))} ${f(top + 2.2)}l-2.6 ${f(hh + 1.2)}"/>`;
  v = `<svg class="sil" viewBox="0 0 ${W} 46" aria-hidden="true"><g class="sl">${sails}</g><g stroke="currentColor" stroke-width="0.8" fill="none" stroke-linecap="round">${spars}</g><g fill="currentColor">${s}</g><path d="M2 ${Y + 2.6}q3-1.6 6 0t6 0 6 0 6 0 6 0 6 0 6 0 6 0 6 0 6 0 6 0 6 0" fill="none" stroke="currentColor" stroke-width="0.8" opacity=".35"/></svg>`;
  silCache.set(c.id, v); return v;
}
