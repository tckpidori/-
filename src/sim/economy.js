// Рынки: цена зависит от профиля порта и текущего запаса. Покупка поднимает цену, продажа роняет.
import { GOODS, GOOD_LIST, LEGAL_GOODS } from '../data/goods.js';
import { PORTS, PORT_BY_ID } from '../data/ports.js';

// Глубина рынка: в столицах и вольных городах торгуют оптом, в деревнях — с лодки
const SIZE = { capital: 2.4, colony: 1.15, factory: 1.25, pirate: 1.1, free: 2.1, cove: 0.5, village: 0.6, mission: 0.4 };
const DEPTH = 1500;
const RECOVER = 0.1; // доля отклонения запаса, уходящая за сутки
const ZONE_PROD = 0.6, ZONE_NEED = 1.6, ELAST = 0.42, MARGIN = 0.12;

export const portGoods = (p) => (p.goods === 'all' ? LEGAL_GOODS : GOOD_LIST.filter((g) => p.goods.includes(g)));
export const portZone = (p, good) => (p.prod.includes(good) ? 'prod' : p.need.includes(good) ? 'need' : 'mid');

export class Economy {
  constructor(rng) {
    this.rng = rng;
    this.ports = {};
    this.news = [];
    for (const p of PORTS) {
      const st = { stock: {}, ev: null, seen: null };
      for (const g of portGoods(p)) st.stock[g] = Math.round(this.eq(p, g) * rng.range(0.75, 1.25));
      this.ports[p.id] = st;
    }
  }
  // Равновесный запас товара
  eq(p, g) {
    const T = (SIZE[p.kind] * DEPTH) / Math.pow(GOODS[g].base, 0.62), z = portZone(p, g);
    return T * (z === 'prod' ? 1.6 : z === 'need' ? 0.55 : 1);
  }
  mid(pid, g, stock) {
    const p = PORT_BY_ID[pid], st = this.ports[pid], z = portZone(p, g), eq = this.eq(p, g);
    let k = z === 'prod' ? ZONE_PROD : z === 'need' ? ZONE_NEED : 1;
    if (st.ev && st.ev.good === g) k *= st.ev.mul;
    return GOODS[g].base * k * Math.pow((eq * 1.15) / (Math.max(0, stock) + eq * 0.15), ELAST);
  }
  margin(trade) { return Math.max(0.006, MARGIN - trade); }
  buyPrice(pid, g, trade = 0) { return this.mid(pid, g, this.ports[pid].stock[g]) * (1 + this.margin(trade)); }
  sellPrice(pid, g, trade = 0) { return this.mid(pid, g, this.ports[pid].stock[g]) * (1 - this.margin(trade)); }
  // Стоимость партии с учётом движения цены
  buyCost(pid, g, n, trade = 0) {
    const s = this.ports[pid].stock[g]; let c = 0;
    for (let i = 0; i < n; i++) c += this.mid(pid, g, s - i - 0.5);
    return Math.ceil(c * (1 + this.margin(trade)));
  }
  sellGain(pid, g, n, trade = 0) {
    const s = this.ports[pid].stock[g]; let c = 0;
    for (let i = 0; i < n; i++) c += this.mid(pid, g, s + i + 0.5);
    return Math.floor(c * (1 - this.margin(trade)));
  }
  take(pid, g, n) { this.ports[pid].stock[g] -= n; }
  put(pid, g, n) { this.ports[pid].stock[g] += n; }

  // Возвращение запасов к равновесию
  step(days) {
    const k = 1 - Math.exp(-RECOVER * days);
    for (const p of PORTS) { const st = this.ports[p.id].stock; for (const g in st) st[g] += (this.eq(p, g) - st[g]) * k; }
  }
  dailyEvents(day) {
    const out = [];
    for (const p of PORTS) { const st = this.ports[p.id]; if (st.ev && st.ev.until <= day) st.ev = null; }
    const n = this.rng.chance(0.4) ? 1 : 0;
    for (let i = 0; i < n; i++) {
      const p = this.rng.pick(PORTS), st = this.ports[p.id];
      if (st.ev) continue;
      const g = this.rng.pick(portGoods(p)), up = this.rng.chance(0.62);
      st.ev = { good: g, mul: up ? this.rng.range(1.45, 1.9) : this.rng.range(0.5, 0.68), until: day + this.rng.int(9, 18) };
      out.push({ port: p.id, good: g, up, day, text: `${p.name}: ${up ? 'не хватает товара' : 'склады переполнены'} — ${GOODS[g].name.toLowerCase()}` });
    }
    this.news = [...out, ...this.news].slice(0, 8);
    return out;
  }
  // Запоминаем цены, увиденные игроком — по ним строятся подсказки «где продать»
  remember(pid, day) {
    const st = this.ports[pid], seen = { day, sell: {}, buy: {} };
    for (const g in st.stock) { seen.sell[g] = Math.round(this.sellPrice(pid, g)); seen.buy[g] = Math.round(this.buyPrice(pid, g)); }
    st.seen = seen;
  }
  bestKnownSale(good, exceptId) {
    let best = null;
    for (const p of PORTS) {
      const s = this.ports[p.id].seen;
      if (!s || p.id === exceptId || s.sell[good] == null) continue;
      if (!best || s.sell[good] > best.price) best = { port: p, price: s.sell[good], day: s.day };
    }
    return best;
  }
  serialize() {
    const o = {};
    // Вместе с запасами хранится всё, что игрок уже видел в порту: таверна, доска контрактов, подпольные лавки, осадное положение.
    // Иначе перезагрузка перетасовывала бы офицеров и заказы
    for (const id in this.ports) {
      const p = this.ports[id], s = {}; for (const g in p.stock) s[g] = Math.round(p.stock[g]);
      const rec = (o[id] = { stock: s, ev: p.ev, seen: p.seen });
      for (const k of ['closed', 'tav', 'board', 'blk', 'fen']) if (p[k]) rec[k] = p[k];
    }
    return { ports: o, news: this.news };
  }
  load(d) { for (const id in d.ports) if (this.ports[id]) Object.assign(this.ports[id], d.ports[id]); this.news = d.news || []; }
}
