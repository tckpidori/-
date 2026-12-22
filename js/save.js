import { parseRun } from './run.js';
import { cloudGet, cloudSet } from './telegram.js';

const PREFIX = 'kostnitsa.';
const local = {
  get(k) { try { return localStorage.getItem(PREFIX + k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(PREFIX + k, v); } catch { /* приватный режим: останется облако */ } },
};

const put = (k, obj) => { const s = JSON.stringify(obj); local.set(k, s); cloudSet(k, s); };
const stamp = (s) => { try { return +JSON.parse(s).savedAt || 0; } catch { return 0; } };
const newest = (a, b) => (stamp(b) > stamp(a) ? b : a);

export function saveRun(run) {
  run.savedAt = Date.now();
  put('run', run);
}

/** Пустая запись со свежим временем: старый забег из облака другого устройства не воскреснет. */
export const clearRun = () => put('run', { v: 0, savedAt: Date.now() });

export const loadLocalRun = () => parseRun(local.get('run'));
export const loadRun = async () => parseRun(newest(local.get('run'), await cloudGet('run')));

const META = { runs: 0, wins: 0, best: 0, muted: false, taught: false, savedAt: 0 };
const readMeta = (s) => {
  let m = null;
  try { m = JSON.parse(s); } catch { /* ниже подставим значения по умолчанию */ }
  const n = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);
  return m && typeof m === 'object' ? { runs: n(m.runs), wins: n(m.wins), best: n(m.best), muted: !!m.muted, taught: !!m.taught, savedAt: n(m.savedAt) } : { ...META };
};
export const loadLocalMeta = () => readMeta(local.get('meta'));
export const loadMeta = async () => readMeta(newest(local.get('meta'), await cloudGet('meta')));
export function saveMeta(meta) {
  meta.savedAt = Date.now();
  put('meta', meta);
}
