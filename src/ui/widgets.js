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
  const bits = [left != null ? (left <= 0 ? '<span class="bad">срок истекает</span>' : `${left} ${days(left)}`) : '', a && b && a !== b ? `${miles(dist(a.x, a.z, b.x, b.z))} миль` : '', NATIONS[q.nation] ? NATIONS[q.nation].name : ''];
  return `<div class="card ${sel ? 'sel' : ''}"><div class="rowx"><span class="ic">${icon(Q_ICON[q.type] || 'scroll')}</span><div class="grow"><b>${esc(q.title)}</b><small>${bits.filter(Boolean).join(' · ')}</small></div><b class="au">${num(q.reward)}</b></div><p class="sub" style="margin-top:6px">${esc(q.text)}</p>${foot}</div>`;
}
export const goodsLine = (o) => Object.keys(o).filter((k) => o[k] > 0).map((k) => `${GOODS[k].name.toLowerCase()} ×${o[k]}`).join(', ');
