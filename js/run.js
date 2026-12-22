import { rng, hash, shuffle, pick } from './rng.js';
import { makeMap } from './map.js';
import { GIFTS, START_CANDLES, MAX_CANDLES } from './data.js';

export const VERSION = 1;

export function newRun(seed) {
  return {
    v: VERSION, seed: seed >>> 0, at: null, path: [], phase: 'map',
    hp: START_CANDLES, max: START_CANDLES, gifts: {}, teeth: 0, cup: 0, novas: 0,
    kills: 0, time: 0, bought: [], savedAt: 0,
  };
}

export const level = (run, id) => run.gifts[id] | 0;

export function stats(run) {
  const g = (id) => level(run, id);
  return {
    dmg: 10 * (1 + 0.3 * g('needle')),
    rate: 1.8 * (1 + 0.2 * g('pulse')),
    pierce: g('pierce'),
    bounce: g('ricochet'),
    bleed: 0.35 * g('bleed'),
    trail: g('trail'),
    dashCd: 1.5 * 0.75 ** g('haste'),
    need: Math.round(16 * 0.75 ** g('thirst')),
    novaR: 56 * (1 + 0.3 * g('harvest')),
    novaDmg: 34 * (1 + 0.5 * g('harvest')),
    pull: g('pull') ? 70 : 28,
    speed: 70 * (1 + 0.12 * g('step')),
    bones: 2 * g('bones'),
    triad: g('triad'),
    burst: g('burst'),
    wrath: g('wrath'),
    raven: g('raven'),
    communion: g('communion'),
    veil: g('veil'),
  };
}

const open = (run, blood) =>
  Object.keys(GIFTS).filter((id) => !!GIFTS[id].blood === blood && level(run, id) < GIFTS[id].max);

const nodeRand = (run, salt) => rng(hash(run.seed, run.at.row, run.at.col, salt));

/** Три дара на выбор. Элита: минимум один кровавый, и он бесплатный. */
export function offer(run, type) {
  const r = nodeRand(run, 11);
  const blood = shuffle(r, open(run, true));
  const plain = shuffle(r, open(run, false));
  const nBlood = type === 'elite' ? 2 : r() < 0.6 ? 1 : 0;
  const ids = [...plain.slice(0, 3 - nBlood), ...blood.slice(0, nBlood)];
  for (const id of [...plain, ...blood]) if (ids.length < 3 && !ids.includes(id)) ids.push(id);
  return ids.map((id) => ({ id, price: GIFTS[id].blood && type !== 'elite' ? 1 : 0 }));
}

export const canPay = (run, price) => run.max - price >= 2;

export function takeGift(run, { id, price }) {
  run.gifts[id] = level(run, id) + 1;
  run.max -= price;
  run.hp = Math.min(run.hp, run.max);
}

export function heal(run, n) {
  run.hp = Math.min(run.max, run.hp + n);
}

export function addCandle(run) {
  run.max = Math.min(MAX_CANDLES, run.max + 1);
  heal(run, 1);
}

export function reward(run, type) {
  const teeth = (type === 'elite' ? 22 : 9) + Math.floor(nodeRand(run, 23)() * 5);
  run.teeth += teeth;
  return teeth;
}

export function shopStock(run) {
  const r = nodeRand(run, 31);
  const plain = shuffle(r, open(run, false)).slice(0, 2).map((id) => ({ id, cost: 18 + Math.floor(r() * 7) }));
  const blood = shuffle(r, open(run, true)).slice(0, 1).map((id) => ({ id, cost: 32 + Math.floor(r() * 7) }));
  return [...plain, ...blood, { id: 'fire', cost: 14 }];
}

/** Возвращает строку о том, что случилось, или null, если сделка невозможна. */
export function altarDeal(run, choice) {
  const r = nodeRand(run, 41);
  if (choice === 'feed') {
    const ids = open(run, true);
    if (run.hp <= 2 || !ids.length) return null;
    run.hp -= 2;
    const id = pick(r, ids);
    takeGift(run, { id, price: 0 });
    return `Рот закрылся. Получен дар: ${GIFTS[id].name}.`;
  }
  if (choice === 'swap') {
    const own = Object.keys(run.gifts).filter((id) => level(run, id));
    if (!own.length) return null;
    const lost = pick(r, own);
    if (--run.gifts[lost] === 0) delete run.gifts[lost];
    const got = shuffle(r, open(run, false).filter((id) => id !== lost)).slice(0, 2);
    got.forEach((id) => takeGift(run, { id, price: 0 }));
    return `Отдано: ${GIFTS[lost].name}. Получено: ${got.map((id) => GIFTS[id].name).join(', ')}.`;
  }
  if (choice === 'rob') {
    if (run.hp <= 1) return null;
    run.hp -= 1;
    run.teeth += 25;
    return 'Зубы сухо стучат в кошеле. Одна свеча погасла.';
  }
  if (choice === 'light') {
    heal(run, 1);
    return 'Огарок прикипел к твоей ладони и горит.';
  }
  return '';
}

const isInt = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;

/** Сохранение приходит с устройства и из облака Telegram: битое лучше отбросить, чем падать посреди забега. */
export function parseRun(text) {
  try {
    const s = JSON.parse(text);
    const ok = s && s.v === VERSION && isInt(s.seed, 0, 2 ** 32 - 1) && isInt(s.max, 1, MAX_CANDLES)
      && isInt(s.hp, 1, s.max) && isInt(s.teeth, 0, 1e6) && isInt(s.cup, 0, 1000) && isInt(s.novas, 0, 1e6)
      && isInt(s.kills, 0, 1e6) && Number.isFinite(s.time) && Number.isFinite(s.savedAt)
      && Array.isArray(s.path) && Array.isArray(s.bought) && ['map', 'node', 'gift'].includes(s.phase)
      && (s.at === null ? s.phase === 'map' : makeMap(s.seed)[s.at.row]?.[s.at.col])
      && Object.entries(s.gifts).every(([id, n]) => GIFTS[id] && isInt(n, 1, GIFTS[id].max));
    return ok ? s : null;
  } catch {
    return null;
  }
}
