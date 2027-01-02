// Где живёт сохранение. Всегда — в браузере. Если страница открыта в просмотрщике Claude и тот даёт
// личное хранилище, копия уходит и туда: её видят другие устройства игрока, она переживает очистку браузера.
// Облако необязательно: без него всё молча работает на одном браузере.
//
// Правила, ради которых тут столько строк:
//  • пока облако не ответило наверняка, туда ничего не пишем: молчание не значит, что там пусто;
//  • чужую запись берём молча, только если здесь ничего не потеряется (игра не идёт, своих несохранённых
//    перемен нет, капитан тот же и ушёл не ближе); иначе спрашиваем игрока;
//  • пишем по одной записи за раз, не чаще заданной паузы и только когда сохранение изменилось.
import { store } from './dom.js';

const DOC_MAX = 240 * 1024; // у документа хранилища предел 256 КиБ
const GAP = 15000, GAP_MAX = 300000, SLOW = 10000;
const enc = typeof TextEncoder === 'function' ? new TextEncoder() : null;
const size = (s) => (enc ? enc.encode(s).length : s.length * 3);
const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };
const within = (p, ms) => new Promise((ok, no) => { const t = setTimeout(() => no({ code: 'timeout' }), ms); Promise.resolve(p).then((v) => { clearTimeout(t); ok(v); }, (e) => { clearTimeout(t); no(e); }); });
const newId = () => { try { const a = new Uint32Array(3); crypto.getRandomValues(a); return [...a].map((n) => n.toString(36)).join(''); } catch { return Math.random().toString(36).slice(2) + Date.now().toString(36); } };
const GONE = /revoked|not_granted|capability|permission|unauthenticated|invalid_argument/; // облако закрыто для нас насовсем

// Коротко о сохранении: чьё оно и как далеко зашло. null — строка не похожа на сохранение
export function saveInfo(json) {
  const d = typeof json === 'string' ? parse(json) : null;
  if (!d || !d.profile || !Array.isArray(d.squad) || !d.squad.length) return null;
  return { day: Math.max(0, Math.floor(+d.day || 0)), name: String(d.profile.name || 'Капитан').slice(0, 40), level: +d.profile.level || 1 };
}

export class Saves {
  constructor({ key, storage = store, now = Date.now, gap = GAP, slow = SLOW } = {}) {
    this.key = key; this.st = storage; this.now = now; this.gap0 = this.gap = gap; this.slowMs = slow;
    const json = storage.get(key), m = parse(storage.get(key + '-meta')) || {};
    this.json = json && saveInfo(json) ? json : null;
    this.t = this.json ? +m.t || 1 : 0;       // метка версии здешнего сохранения
    this.ack = +m.ack || 0;                   // последняя облачная версия, с которой это устройство уже разобралось
    this.synced = +m.synced || 0;             // какая здешняя версия уже лежит в облаке
    this.dev = newId();                       // отличает записи этой вкладки от чужих
    this.localOk = !!storage.ok;
    this.cloud = 'off';                       // off — облака нет, wait — ждём ответа, on — работает, fail — не принимает наши записи
    this.late = false;                        // облако молчит дольше, чем прилично ждать
    this.seen = -1;                           // метка записи, которая лежит в облаке сейчас (−1: не знаем)
    this.remote = null;                       // чужая копия, про которую надо спросить игрока
    this.live = false;                        // идёт игра: здешнее сохранение нельзя менять молча
    this.ref = null; this.unsub = null; this.busy = false; this.last = -1e12; this.tm = 0; this.at = 0; this.tries = 0; this.fails = 0;
    this.onChange = () => {}; this.onRemote = () => {}; this.onStatus = () => {};
  }
  get info() { return this.json ? saveInfo(this.json) : null; }
  // cloud — сохраняется и в облаке; wait — облако ещё не ответило; local — только этот браузер; none — сохранять некуда
  get status() { return this.cloud === 'on' && this.fails < 2 ? 'cloud' : this.cloud === 'wait' && !this.late ? 'wait' : this.localOk ? 'local' : 'none'; }
  #meta() { this.st.set(this.key + '-meta', JSON.stringify({ t: this.t, ack: this.ack, synced: this.synced })); }
  #state(s) { if (s === this.cloud) return; this.cloud = s; this.onStatus(); }
  #store(json) { const ok = !!this.st.set(this.key, json); this.#meta(); if (ok !== this.localOk) { this.localOk = ok; this.onStatus(); } }

  // Игра сохранилась. urgent — важный момент (порт, конец боя): в облако без долгой паузы
  write(json, urgent = false) {
    if (json === this.json) { if (urgent) this.#plan(true); return false; }
    this.json = json; this.t = Math.max(this.now(), this.t + 1, this.ack + 1);
    this.#store(json); this.#plan(urgent);
    return true;
  }
  // Снимок, переданный при обновлении страницы: берём, только если он новее здешнего
  offer(json, t = this.now()) {
    if (!saveInfo(json) || json === this.json || (this.json && t <= this.t)) return false;
    this.json = json; this.t = Math.max(t, this.ack + 1);
    this.#store(json); this.onChange(); this.#plan(true);
    return true;
  }
  // Игра началась: с этой минуты здешнее сохранение главное, а несохранённое пора отправить
  play() { this.live = true; this.#plan(true); }
  // Сохранение не загрузилось. Убираем его в сторону, но не выбрасываем, а облачную копию в этот раз не трогаем:
  // при следующем запуске про неё спросят игрока
  drop() {
    if (this.json) this.st.set(this.key + '-bad', this.json);
    this.st.del(this.key); this.json = null; this.t = 0; this.ack = -1; this.synced = 0; this.#meta();
    if (this.cloud !== 'off') this.#state('fail');
  }

  // Личное хранилище просмотрщика. Ничего не обещает: нет его — остаёмся на браузере
  async connect(claude = globalThis.claude) {
    if (this.ref || this.cloud !== 'off' || !claude || typeof claude.use !== 'function') return;
    this.#state('wait');
    setTimeout(() => { if (this.cloud === 'wait') { this.late = true; this.onStatus(); } }, this.slowMs);
    try {
      const [db, user] = await Promise.all([claude.use('db'), claude.use('user')]);
      const id = db && user ? await user.id() : null;
      // Гостю без права записи облако ни к чему: своего сохранения у него там быть не может
      const can = id && typeof user.can === 'function' ? await user.can('data.write') : true;
      if (!id || can === false) return this.#state('off');
      this.ref = db.doc(`data/users/${id}/save`); this.#listen();
    } catch { this.#state('off'); }
  }
  #listen() {
    this.tries++;
    try { this.unsub = this.ref.onSnapshot((s) => { try { this.#seen(s); } catch (e) { console.error(e); } }, (e) => this.#lost(e)); } catch (e) { this.#lost(e); }
  }
  #lost(e) {
    this.unsub = null;
    if (GONE.test((e && e.code) || '')) return this.#state('off');
    // Связь пропала: прежнему ответу больше не верим и пробуем снова, всё реже
    this.late = true; if (this.cloud === 'on') this.#state('wait');
    setTimeout(() => { if (this.ref && !this.unsub) this.#listen(); }, Math.min(GAP_MAX, 2 * this.gap0 * 2 ** Math.min(6, this.tries - 1)));
  }
  #seen(s) {
    const md = s.metadata || {};
    if (md.hasPendingWrites) return; // отражение нашей же записи, ещё не подтверждённой
    const sure = !md.fromCache, d = s.exists ? s.data() : null, t = d ? +d.t || 0 : 0;
    const info = d && typeof d.json === 'string' ? saveInfo(d.json) : null, mine = this.info;
    if (sure) this.seen = info ? t : 0;
    if (info && d.dev === this.dev) {
      // Наша запись дошла, даже если ответ на неё потерялся
      if (t !== this.ack) { this.ack = t; if (d.json === this.json) this.synced = this.t; this.#meta(); }
    } else if (info && t !== this.ack) {
      // С этой версией устройство ещё не разбиралось: её записали где-то ещё
      if (d.json === this.json) { this.ack = t; this.synced = this.t; this.remote = null; this.#meta(); }
      else if (!this.live && (!mine || (this.t <= this.synced && info.name === mine.name && info.day >= mine.day))) this.#adopt(d.json, t);
      else { const first = !this.remote; this.remote = { json: d.json, t, ...info }; clearTimeout(this.tm); this.tm = 0; if (first) this.onRemote(this.remote); }
    } else if (sure && !info && this.synced) { this.synced = 0; this.ack = 0; this.#meta(); } // облако опустело: отправим заново
    if (sure) { this.tries = 0; if (this.cloud !== 'fail') this.#state('on'); this.#plan(true); }
  }
  #adopt(json, t) { this.json = json; this.t = this.ack = this.synced = t; this.#store(json); this.onChange(); }
  // Игрок выбрал облачную копию: она становится здешней
  take() {
    const r = this.remote; if (!r) return null;
    this.remote = null; this.#adopt(r.json, r.t);
    if (this.seen !== r.t) { this.t = Math.max(this.now(), r.t + 1); this.synced = 0; this.#meta(); } // в облаке уже не она: вернём
    this.#plan(true);
    return r.json;
  }
  // Игрок оставил здешнюю игру: она заменит облачную
  keep() {
    const r = this.remote; if (!r) return;
    this.remote = null; this.ack = r.t; if (this.json) { this.t = Math.max(this.now(), this.t + 1, r.t + 1); this.synced = 0; }
    this.#meta(); this.#plan(true);
  }

  // Страница уходит с экрана: отправляем сразу, не дожидаясь паузы
  flush() { this.#plan(true, true); }
  #plan(urgent, now) {
    if (this.cloud !== 'on' || this.remote || !this.live || !this.ref || !this.json || this.t <= this.synced) return;
    if (now) { clearTimeout(this.tm); this.tm = 0; this.#push(); return; }
    const wait = Math.max(0, this.last + (urgent ? this.gap : this.gap * 8) - this.now());
    if (this.tm && this.at <= this.now() + wait) return; // уже запланировано не позже
    clearTimeout(this.tm); this.at = this.now() + wait; this.tm = setTimeout(() => { this.tm = 0; this.#push(); }, wait);
  }
  async #push() {
    if (this.busy || this.cloud !== 'on' || this.remote || !this.live || !this.json || this.t <= this.synced) return;
    const json = this.json, t = this.t, i = saveInfo(json);
    if (!i || size(json) > DOC_MAX) return this.#state('fail');
    this.busy = true; this.last = this.now();
    try {
      await within(this.ref.set({ v: 1, t, dev: this.dev, day: i.day, name: i.name, json }), 25000);
      this.ack = this.seen = t; this.synced = t; this.gap = this.gap0; this.#meta();
      if (this.fails) { this.fails = 0; this.onStatus(); }
    } catch (e) {
      const c = (e && e.code) || '';
      if (c === 'invalid_argument' || c === 'quota_exceeded') this.#state('fail');
      else if (GONE.test(c)) this.#state('off');
      else { this.gap = Math.min(this.gap * 2, GAP_MAX); if (++this.fails === 2) this.onStatus(); } // сеть: подождём и попробуем ещё
    } finally { this.busy = false; }
    this.#plan(true);
  }
}
